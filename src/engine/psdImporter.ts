import { readPsd, Layer as PsdLayer } from 'ag-psd';
import {
  BlendMode,
  ImportedCandidateLayer,
  ImportedTemplateDraft,
  ImportLayerRole,
} from '../types/collage';
import { computeIoU, detectTransparentCutouts } from './cutoutDetector';

const SLOT_NAME_REGEX =
  /\b(foto|photo|slot|image|img|gambar|placeholder|insert|pic|picture|pose|box|mask|clip|smart|replace|put\s*here|your\s*photo|frame\s*\d+)\b|^(slot|foto|photo|pose|pic|img)[-_ ]?\d+/i;

const BACKGROUND_NAME_REGEX = /^(background|bg|latar|kanvas|canvas|base)$/i;

function mapPsdBlendMode(mode?: string): BlendMode {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    case 'darken':
      return 'darken';
    case 'lighten':
      return 'lighten';
    case 'soft light':
      return 'soft-light';
    default:
      return 'source-over';
  }
}

function rgbColorToHex(color?: { r?: number; g?: number; b?: number }): string {
  if (!color) return '#FFFFFF';
  const r = Math.max(0, Math.min(255, Math.round(color.r ?? 255)));
  const g = Math.max(0, Math.min(255, Math.round(color.g ?? 255)));
  const b = Math.max(0, Math.min(255, Math.round(color.b ?? 255)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`.toUpperCase();
}

function canvasToDataUrl(canvas: HTMLCanvasElement | undefined): string | undefined {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return undefined;
  try {
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

/**
 * Converts a grayscale Photoshop mask canvas into a white-with-alpha PNG data URL
 * suitable for Canvas 2D destination-in masking.
 */
function maskCanvasToAlphaUrl(maskCanvas: HTMLCanvasElement | undefined): {
  dataUrl?: string;
  fillRatio: number;
} {
  if (!maskCanvas || maskCanvas.width <= 0 || maskCanvas.height <= 0) {
    return { fillRatio: 1 };
  }
  const w = maskCanvas.width;
  const h = maskCanvas.height;
  const srcCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return { fillRatio: 1 };
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const step = Math.max(1, Math.floor((w * h) / 6000));
  let total = 0;
  let white = 0;
  for (let i = 0; i < w * h; i += step) {
    total++;
    if (srcData[i * 4] > 128) white++;
  }
  const fillRatio = total > 0 ? white / total : 1;
  if (fillRatio >= 0.992 || fillRatio <= 0.05) {
    return { fillRatio };
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return { fillRatio };
  const outImg = outCtx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const off = i * 4;
    outImg.data[off] = 255;
    outImg.data[off + 1] = 255;
    outImg.data[off + 2] = 255;
    outImg.data[off + 3] = srcData[off];
  }
  outCtx.putImageData(outImg, 0, 0);
  return { dataUrl: outCanvas.toDataURL('image/png'), fillRatio };
}

function analyzeCanvasAlphaStats(canvas: HTMLCanvasElement): {
  opaqueRatio: number;
  isSolidRect: boolean;
} {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { opaqueRatio: 1, isSolidRect: false };
  const w = canvas.width;
  const h = canvas.height;
  const data = ctx.getImageData(0, 0, w, h).data;
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 5000)));
  let total = 0;
  let opaque = 0;
  let firstR = -1;
  let firstG = -1;
  let firstB = -1;
  let colorMatches = 0;

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const off = (y * w + x) * 4;
      total++;
      if (data[off + 3] > 220) {
        opaque++;
        if (firstR === -1) {
          firstR = data[off];
          firstG = data[off + 1];
          firstB = data[off + 2];
        }
        const diff =
          Math.abs(data[off] - firstR) +
          Math.abs(data[off + 1] - firstG) +
          Math.abs(data[off + 2] - firstB);
        if (diff < 24) colorMatches++;
      }
    }
  }

  const opaqueRatio = total > 0 ? opaque / total : 0;
  const uniformRatio = opaque > 0 ? colorMatches / opaque : 0;
  return {
    opaqueRatio,
    isSolidRect: opaqueRatio > 0.96 && uniformRatio > 0.84,
  };
}

function clampRect(x: number, y: number, w: number, h: number, docW: number, docH: number) {
  const nx = Math.max(0, Math.round(x));
  const ny = Math.max(0, Math.round(y));
  const x2 = Math.min(docW, Math.round(x + w));
  const y2 = Math.min(docH, Math.round(y + h));
  return { x: nx, y: ny, width: Math.max(12, x2 - nx), height: Math.max(12, y2 - ny) };
}

interface FlattenedPsdItem {
  kind: 'masked-slot' | 'layer';
  layer: PsdLayer;
  fullName: string;
  effectiveOpacity: number;
  effectiveVisible: boolean;
  isClipBase: boolean;
  index: number;
}

function flattenPsdTree(
  children: PsdLayer[] | undefined,
  prefix = '',
  parentOpacity = 1,
  parentVisible = true,
  acc: FlattenedPsdItem[] = [],
): FlattenedPsdItem[] {
  if (!children) return acc;

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const name = child.name || `Layer ${acc.length + 1}`;
    const fullName = prefix ? `${prefix} / ${name}` : name;
    const opacity = parentOpacity * (child.opacity !== undefined ? child.opacity : 1);
    const visible = parentVisible && !child.hidden;

    if (child.children && child.children.length > 0) {
      // Recognize Canva / Photoshop masked photo slot groups (e.g., "Mask" group wrapping a Bitmap)
      const hasMaskBounds =
        child.mask &&
        child.mask.right !== undefined &&
        child.mask.left !== undefined &&
        child.mask.right - child.mask.left > 20 &&
        (child.mask.bottom ?? 0) - (child.mask.top ?? 0) > 20;

      const leafs: PsdLayer[] = [];
      const collect = (arr?: PsdLayer[]) => {
        for (const c of arr || []) {
          if (c.hidden) continue;
          if (c.children && c.children.length > 0) collect(c.children);
          else leafs.push(c);
        }
      };
      collect(child.children);

      const hasPhotoChild = leafs.some((c) => c.placedLayer || c.canvas);
      const hasTextChild = leafs.some((c) => c.text?.text);

      if (hasMaskBounds && hasPhotoChild && !hasTextChild && leafs.length <= 2) {
        acc.push({
          kind: 'masked-slot',
          layer: child,
          fullName,
          effectiveOpacity: Math.max(0, Math.min(1, opacity)),
          effectiveVisible: visible,
          isClipBase: false,
          index: acc.length,
        });
        continue;
      }

      flattenPsdTree(child.children, fullName, opacity, visible, acc);
    } else {
      const nextSibling = children[i + 1];
      const isClipBase = Boolean(nextSibling && nextSibling.clipping);
      acc.push({
        kind: 'layer',
        layer: child,
        fullName,
        effectiveOpacity: Math.max(0, Math.min(1, opacity)),
        effectiveVisible: visible,
        isClipBase,
        index: acc.length,
      });
    }
  }

  return acc;
}

export async function parsePsdTemplate(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
): Promise<ImportedTemplateDraft> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const psd = readPsd(bytes, {
    skipCompositeImageData: false,
    skipLayerImageData: false,
    skipThumbnail: true,
  });

  const docWidth = Math.max(1, psd.width);
  const docHeight = Math.max(1, psd.height);
  const docArea = docWidth * docHeight;
  const rawDpi = psd.imageResources?.resolutionInfo?.horizontalResolution;
  const dpi = rawDpi && rawDpi >= 72 && rawDpi <= 600 ? Math.round(rawDpi) : 300;

  let backgroundColor = '#FFFFFF';
  const flatItems = flattenPsdTree(psd.children);
  const hasMaskedOrInsetSlot = flatItems.some(
    (it) =>
      it.kind === 'masked-slot' ||
      (it.layer.placedLayer &&
        ((it.layer.right ?? 0) - (it.layer.left ?? 0)) * ((it.layer.bottom ?? 0) - (it.layer.top ?? 0)) <
          docArea * 0.9),
  );

  const candidates: ImportedCandidateLayer[] = [];

  for (const item of flatItems) {
    const { kind, layer, fullName, effectiveOpacity, effectiveVisible, isClipBase, index } = item;
    const blendMode = mapPsdBlendMode(layer.blendMode);

    if (kind === 'masked-slot' && layer.mask) {
      const mx = layer.mask.left ?? 0;
      const my = layer.mask.top ?? 0;
      const mw = (layer.mask.right ?? 0) - mx;
      const mh = (layer.mask.bottom ?? 0) - my;
      const clamped = clampRect(mx, my, mw, mh, docWidth, docHeight);
      const maskInfo = maskCanvasToAlphaUrl(layer.mask.canvas);

      candidates.push({
        id: `psd-mask-slot-${index}-${Date.now()}`,
        name: fullName,
        x: clamped.x,
        y: clamped.y,
        width: clamped.width,
        height: clamped.height,
        opacity: effectiveOpacity,
        visible: effectiveVisible,
        blendMode,
        suggestedRole: 'slot',
        role: 'slot',
        reason: 'Grup Mask PSD/Canva otomatis terdeteksi sebagai slot foto presisi',
        maskDataUrl: maskInfo.dataUrl,
      });
      continue;
    }

    // Handle vector fill background layers (Path 1 / Path 2 from Canva/Photoshop exports)
    if (layer.vectorFill && layer.vectorFill.type === 'color' && !layer.canvas && !layer.text?.text) {
      const mx = layer.mask?.left ?? layer.left ?? 0;
      const my = layer.mask?.top ?? layer.top ?? 0;
      const mw = (layer.mask?.right ?? layer.right ?? docWidth) - mx;
      const mh = (layer.mask?.bottom ?? layer.bottom ?? docHeight) - my;
      if ((mw * mh) / docArea >= 0.94) {
        backgroundColor = rgbColorToHex(
          layer.vectorFill.color as { r?: number; g?: number; b?: number },
        );
      }
      continue;
    }

    const left = layer.left ?? 0;
    const top = layer.top ?? 0;
    const right = layer.right ?? (layer.canvas ? left + layer.canvas.width : left);
    const bottom = layer.bottom ?? (layer.canvas ? top + layer.canvas.height : top);
    const rawWidth = Math.max(1, right - left);
    const rawHeight = Math.max(1, bottom - top);
    const clamped = clampRect(left, top, rawWidth, rawHeight, docWidth, docHeight);
    const areaRatio = (clamped.width * clamped.height) / docArea;

    if (!layer.canvas && !layer.text?.text && !layer.placedLayer) {
      continue;
    }

    const previewDataUrl = canvasToDataUrl(layer.canvas);
    const maskInfo = maskCanvasToAlphaUrl(layer.mask?.canvas);

    let suggestedRole: ImportLayerRole = 'image';
    let reason = 'Layer grafis / dekorasi overlay dari PSD';
    let textContent: string | undefined;
    let textStyle: ImportedCandidateLayer['textStyle'];

    const stats = layer.canvas ? analyzeCanvasAlphaStats(layer.canvas) : { opaqueRatio: 1, isSolidRect: false };
    const exactFullCanvas =
      Math.abs(left) <= 6 &&
      Math.abs(top) <= 6 &&
      Math.abs(rawWidth - docWidth) <= 12 &&
      Math.abs(rawHeight - docHeight) <= 12;

    if (layer.text?.text && layer.text.text.trim().length > 0) {
      suggestedRole = 'text';
      reason = 'Layer teks PSD terdeteksi (dapat diedit ulang)';
      textContent = layer.text.text.replace(/\r/g, '\n').trim();
      const style = layer.text.style;
      const fillColor = style?.fillColor as { r?: number; g?: number; b?: number } | undefined;
      textStyle = {
        fontSize: Math.max(14, Math.round(style?.fontSize ?? Math.min(docWidth, docHeight) * 0.045)),
        fontFamily: style?.font?.name || 'Inter, -apple-system, sans-serif',
        color: rgbColorToHex(fillColor),
      };
    } else if (BACKGROUND_NAME_REGEX.test(layer.name || '') && areaRatio > 0.85 && index === 0) {
      suggestedRole = 'image';
      reason = 'Layer latar belakang dokumen PSD';
    } else if (stats.opaqueRatio < 0.985 && !SLOT_NAME_REGEX.test(layer.name || '')) {
      suggestedRole = 'image';
      reason = 'Layer grafis/frame transparan dari PSD dipertahankan sebagai overlay';
    } else if (exactFullCanvas && hasMaskedOrInsetSlot && !SLOT_NAME_REGEX.test(layer.name || '')) {
      suggestedRole = 'image';
      reason = 'Latar belakang artwork penuh dari template PSD';
    } else if (SLOT_NAME_REGEX.test(layer.name || '') || SLOT_NAME_REGEX.test(fullName)) {
      suggestedRole = 'slot';
      reason = 'Nama layer cocok dengan pola slot foto (Foto / Slot / Frame)';
    } else if (layer.placedLayer && areaRatio >= 0.025) {
      suggestedRole = 'slot';
      reason = 'Smart Object foto PSD otomatis dijadikan slot foto';
    } else if (isClipBase && areaRatio >= 0.02 && areaRatio <= 0.85) {
      suggestedRole = 'slot';
      reason = 'Layer dasar Clipping Mask PSD terdeteksi sebagai slot foto';
    } else if (layer.canvas && areaRatio >= 0.025 && areaRatio <= 0.82 && stats.isSolidRect) {
      suggestedRole = 'slot';
      reason = 'Bidang solid berbentuk frame terdeteksi sebagai kandidat slot foto';
    }

    // If this is a large overlay frame with transparent cutout holes, synthesize photo slots behind it
    if (suggestedRole === 'image' && layer.canvas && areaRatio >= 0.65) {
      const ctx = layer.canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        const imgData = ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
        const cutouts = detectTransparentCutouts(imgData.data, layer.canvas.width, layer.canvas.height);
        const existingSlots = candidates.filter((c) => c.role === 'slot');
        cutouts.forEach((rect, cutoutIdx) => {
          const absRect = {
            x: left + rect.x,
            y: top + rect.y,
            width: rect.width,
            height: rect.height,
            confidence: rect.confidence,
            reason: rect.reason,
          };
          const alreadyCovered = existingSlots.some(
            (s) =>
              computeIoU(absRect, {
                x: s.x,
                y: s.y,
                width: s.width,
                height: s.height,
                confidence: 1,
                reason: '',
              }) > 0.55,
          );
          if (!alreadyCovered) {
            candidates.push({
              id: `psd-cutout-${index}-${cutoutIdx}-${Date.now()}`,
              name: `Slot Foto ${cutoutIdx + 1} (Cutout ${layer.name || 'Frame'})`,
              x: absRect.x,
              y: absRect.y,
              width: absRect.width,
              height: absRect.height,
              opacity: 1,
              visible: true,
              blendMode: 'source-over',
              suggestedRole: 'slot',
              role: 'slot',
              reason: rect.reason,
            });
          }
        });
      }
    }

    candidates.push({
      id: `psd-layer-${index}-${Date.now()}`,
      name: fullName,
      x: suggestedRole === 'slot' ? clamped.x : left,
      y: suggestedRole === 'slot' ? clamped.y : top,
      width: suggestedRole === 'slot' ? clamped.width : rawWidth,
      height: suggestedRole === 'slot' ? clamped.height : rawHeight,
      opacity: effectiveOpacity,
      visible: effectiveVisible,
      blendMode,
      suggestedRole,
      role: suggestedRole,
      reason,
      previewDataUrl,
      maskDataUrl: maskInfo.dataUrl,
      textContent,
      textStyle,
    });
  }

  // Fallback for flattened PSDs (no child layers, only composite image)
  const compositePreviewUrl = canvasToDataUrl(psd.canvas);
  if (candidates.length === 0 && psd.canvas) {
    const ctx = psd.canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      const imgData = ctx.getImageData(0, 0, psd.canvas.width, psd.canvas.height);
      const cutouts = detectTransparentCutouts(imgData.data, psd.canvas.width, psd.canvas.height);
      cutouts.forEach((rect, idx) => {
        candidates.push({
          id: `psd-flat-slot-${idx}-${Date.now()}`,
          name: `Slot Foto ${idx + 1}`,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          opacity: 1,
          visible: true,
          blendMode: 'source-over',
          suggestedRole: 'slot',
          role: 'slot',
          reason: rect.reason,
        });
      });
    }
    candidates.push({
      id: `psd-composite-${Date.now()}`,
      name: 'Frame PSD (Composite)',
      x: 0,
      y: 0,
      width: docWidth,
      height: docHeight,
      opacity: 1,
      visible: true,
      blendMode: 'source-over',
      suggestedRole: 'image',
      role: 'image',
      reason: 'Gambar utama PSD flattened',
      previewDataUrl: compositePreviewUrl,
    });
  }

  return {
    sourceName: fileName.replace(/\.psd$/i, ''),
    sourceFormat: 'psd',
    width: docWidth,
    height: docHeight,
    dpi,
    backgroundColor,
    compositePreviewUrl,
    layers: candidates,
  };
}
