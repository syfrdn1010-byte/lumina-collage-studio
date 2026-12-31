import {
  CollageDocument,
  CollageLayer,
  OverlayImageLayer,
  SlotLayer,
  SlotShape,
  TextLayer,
} from '../types/collage';
import { getProcessedPhotoCanvas } from './photoProcessor';

const imageCache = new Map<string, HTMLImageElement>();
const pendingLoads = new Map<string, Promise<HTMLImageElement>>();

export function loadImageCached(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  const existing = pendingLoads.get(src);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(src, img);
      pendingLoads.delete(src);
      resolve(img);
    };
    img.onerror = (err) => {
      pendingLoads.delete(src);
      reject(err);
    };
    img.src = src;
  });

  pendingLoads.set(src, promise);
  return promise;
}

export function getImageSync(src: string): HTMLImageElement | null {
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) return cached;
  return null;
}

export function traceSlotShapePath(
  ctx: CanvasRenderingContext2D,
  shape: SlotShape,
  w: number,
  h: number,
  radius: number,
): void {
  const hw = w / 2;
  const hh = h / 2;
  ctx.beginPath();

  if (shape === 'circle') {
    ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
  } else if (shape === 'pill') {
    const r = Math.min(hw, hh);
    ctx.roundRect(-hw, -hh, w, h, r);
  } else if (shape === 'arch') {
    const r = Math.min(hw, h * 0.48);
    ctx.moveTo(-hw, hh);
    ctx.lineTo(-hw, -hh + r);
    ctx.arc(0, -hh + r, hw, Math.PI, 0, false);
    ctx.lineTo(hw, hh);
    ctx.closePath();
  } else if (shape === 'hexagon') {
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i - Math.PI / 2;
      const px = Math.cos(angle) * hw;
      const py = Math.sin(angle) * hh;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (shape === 'rounded' || radius > 0) {
    const r = Math.min(radius || Math.min(w, h) * 0.08, hw, hh);
    ctx.roundRect(-hw, -hh, w, h, r);
  } else {
    ctx.rect(-hw, -hh, w, h);
  }
}

export interface RenderOptions {
  /** Scale factor applied from document coordinates to target canvas pixels */
  scale: number;
  /** Maximum photo processing dimension (0 = full original resolution for 300 DPI export) */
  maxPhotoProcessDim: number;
  /** Extra bleed margin in pixels (at output scale) around the trim canvas */
  bleedPx?: number;
  /** Draw vector crop marks in the bleed zone */
  drawCropMarks?: boolean;
  /** Draw empty slot placeholder hints (false for print export) */
  drawPlaceholders?: boolean;
  /** Optional slug text at bottom of print sheet */
  slugText?: string;
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  doc: CollageDocument,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  if (doc.backgroundGradient?.enabled) {
    const rad = ((doc.backgroundGradient.angle - 90) * Math.PI) / 180;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const len = Math.max(w, h) * 0.72;
    const grad = ctx.createLinearGradient(
      cx - Math.cos(rad) * len,
      cy - Math.sin(rad) * len,
      cx + Math.cos(rad) * len,
      cy + Math.sin(rad) * len,
    );
    grad.addColorStop(0, doc.backgroundGradient.color1);
    grad.addColorStop(1, doc.backgroundGradient.color2);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = doc.backgroundColor || '#FFFFFF';
  }
  ctx.fillRect(x, y, w, h);
}

async function drawSlotLayer(
  ctx: CanvasRenderingContext2D,
  layer: SlotLayer,
  opts: RenderOptions,
): Promise<void> {
  const w = layer.width;
  const h = layer.height;
  const cx = layer.x + w / 2;
  const cy = layer.y + h / 2;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.globalCompositeOperation = layer.blendMode;
  ctx.translate(cx, cy);
  if (layer.rotation) {
    ctx.rotate((layer.rotation * Math.PI) / 180);
  }

  // Drop shadow pass (drawn behind clipped photo)
  if (layer.shadowBlur > 0 && layer.shadowOpacity > 0) {
    ctx.save();
    ctx.shadowColor = `rgba(0, 0, 0, ${layer.shadowOpacity})`;
    ctx.shadowBlur = layer.shadowBlur;
    ctx.shadowOffsetX = layer.shadowOffsetX;
    ctx.shadowOffsetY = layer.shadowOffsetY;
    traceSlotShapePath(ctx, layer.shape, w, h, layer.borderRadius);
    ctx.fillStyle = layer.photo ? '#000000' : layer.placeholderColor;
    ctx.fill();
    ctx.restore();
  }

  // Clipped content pass (with optional custom Photoshop alpha mask via offscreen canvas)
  const maskImg = layer.maskDataUrl ? await loadImageCached(layer.maskDataUrl).catch(() => null) : null;

  const drawSlotInterior = async (targetCtx: CanvasRenderingContext2D) => {
    if (layer.photo) {
      const rawImg = await loadImageCached(layer.photo.src).catch(() => null);
      if (rawImg) {
        const processed = getProcessedPhotoCanvas(
          rawImg,
          layer.photo.assetId,
          layer.photo.adjustments,
          opts.maxPhotoProcessDim,
        );

        const pw = processed.width;
        const ph = processed.height;
        const baseScale =
          layer.photo.transform.fit === 'contain'
            ? Math.min(w / pw, h / ph)
            : Math.max(w / pw, h / ph);

        const finalScale = baseScale * layer.photo.transform.scale;
        const drawW = pw * finalScale;
        const drawH = ph * finalScale;
        const offsetX = (layer.photo.transform.offsetX / 100) * w;
        const offsetY = (layer.photo.transform.offsetY / 100) * h;

        targetCtx.save();
        targetCtx.translate(offsetX, offsetY);
        if (layer.photo.transform.rotation) {
          targetCtx.rotate((layer.photo.transform.rotation * Math.PI) / 180);
        }
        targetCtx.scale(layer.photo.transform.flipX ? -1 : 1, layer.photo.transform.flipY ? -1 : 1);
        targetCtx.imageSmoothingEnabled = true;
        targetCtx.imageSmoothingQuality = 'high';
        targetCtx.drawImage(processed, -drawW / 2, -drawH / 2, drawW, drawH);
        targetCtx.restore();
      }
    } else if (opts.drawPlaceholders !== false) {
      // Elegant minimal empty slot placeholder
      targetCtx.fillStyle = layer.placeholderColor || '#26272C';
      targetCtx.fillRect(-w / 2, -h / 2, w, h);

      // Subtle cross-hair lines
      targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      targetCtx.lineWidth = Math.max(1.5, Math.min(w, h) * 0.004);
      targetCtx.setLineDash([Math.max(6, Math.min(w, h) * 0.02), Math.max(6, Math.min(w, h) * 0.02)]);
      targetCtx.strokeRect(-w / 2 + 8, -h / 2 + 8, Math.max(1, w - 16), Math.max(1, h - 16));
      targetCtx.setLineDash([]);

      // Label
      const fontSize = Math.max(16, Math.min(44, Math.round(Math.min(w, h) * 0.095)));
      targetCtx.fillStyle = 'rgba(245, 245, 247, 0.65)';
      targetCtx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif`;
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';
      targetCtx.fillText(layer.placeholderLabel || layer.name, 0, -fontSize * 0.35);

      const subSize = Math.max(11, Math.round(fontSize * 0.52));
      targetCtx.fillStyle = 'rgba(245, 245, 247, 0.38)';
      targetCtx.font = `400 ${subSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, sans-serif`;
      targetCtx.fillText('Tarik foto ke sini', 0, fontSize * 0.62);
    }
  };

  if (maskImg) {
    const offW = Math.max(1, Math.round(w * opts.scale));
    const offH = Math.max(1, Math.round(h * opts.scale));
    const offCanvas = document.createElement('canvas');
    offCanvas.width = offW;
    offCanvas.height = offH;
    const offCtx = offCanvas.getContext('2d');
    if (offCtx) {
      offCtx.save();
      offCtx.scale(opts.scale, opts.scale);
      offCtx.translate(w / 2, h / 2);
      traceSlotShapePath(offCtx, layer.shape, w, h, layer.borderRadius);
      offCtx.clip();
      await drawSlotInterior(offCtx);
      offCtx.restore();

      offCtx.globalCompositeOperation = 'destination-in';
      offCtx.drawImage(maskImg, 0, 0, offW, offH);
      ctx.drawImage(offCanvas, -w / 2, -h / 2, w, h);
    }
  } else {
    ctx.save();
    traceSlotShapePath(ctx, layer.shape, w, h, layer.borderRadius);
    ctx.clip();
    await drawSlotInterior(ctx);
    ctx.restore();
  }

  // Optional stroke/border on slot frame
  if (layer.borderWidth > 0) {
    traceSlotShapePath(ctx, layer.shape, w, h, layer.borderRadius);
    ctx.lineWidth = layer.borderWidth;
    ctx.strokeStyle = layer.borderColor || '#FFFFFF';
    ctx.stroke();
  }

  ctx.restore();
}

async function drawOverlayImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: OverlayImageLayer,
): Promise<void> {
  const img = await loadImageCached(layer.src).catch(() => null);
  if (!img) return;

  const w = layer.width;
  const h = layer.height;
  const cx = layer.x + w / 2;
  const cy = layer.y + h / 2;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.globalCompositeOperation = layer.blendMode;
  ctx.translate(cx, cy);
  if (layer.rotation) {
    ctx.rotate((layer.rotation * Math.PI) / 180);
  }
  if (layer.borderRadius > 0) {
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, layer.borderRadius);
    ctx.clip();
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
}

function drawTextLayer(ctx: CanvasRenderingContext2D, layer: TextLayer): void {
  const w = layer.width;
  const h = layer.height;
  const cx = layer.x + w / 2;
  const cy = layer.y + h / 2;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.globalCompositeOperation = layer.blendMode;
  ctx.translate(cx, cy);
  if (layer.rotation) {
    ctx.rotate((layer.rotation * Math.PI) / 180);
  }

  if (layer.backgroundColor && layer.backgroundColor !== 'transparent') {
    ctx.fillStyle = layer.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(
      -w / 2 - layer.backgroundPadding,
      -h / 2 - layer.backgroundPadding,
      w + layer.backgroundPadding * 2,
      h + layer.backgroundPadding * 2,
      Math.min(18, layer.backgroundPadding + 8),
    );
    ctx.fill();
  }

  if (layer.shadowBlur > 0) {
    ctx.shadowColor = layer.shadowColor || 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = layer.shadowBlur;
    ctx.shadowOffsetY = Math.round(layer.shadowBlur * 0.25);
  }

  ctx.fillStyle = layer.color || '#111114';
  ctx.font = `${layer.fontStyle} ${layer.fontWeight} ${layer.fontSize}px ${layer.fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = layer.align;

  const lines = (layer.text || '').split('\n');
  const lh = layer.fontSize * (layer.lineHeight || 1.2);
  const startY = -((lines.length - 1) * lh) / 2;
  const anchorX = layer.align === 'left' ? -w / 2 : layer.align === 'right' ? w / 2 : 0;

  lines.forEach((line, idx) => {
    const y = startY + idx * lh;
    if (layer.letterSpacing && layer.letterSpacing !== 0) {
      drawSpacedText(ctx, line, anchorX, y, layer.letterSpacing, layer.align);
    } else {
      ctx.fillText(line, anchorX, y);
    }
  });

  ctx.restore();
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
  align: 'left' | 'center' | 'right',
): void {
  const chars = Array.from(text);
  const widths = chars.map((c) => ctx.measureText(c).width);
  const totalWidth = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);

  let curX = x;
  if (align === 'center') curX = x - totalWidth / 2;
  else if (align === 'right') curX = x - totalWidth;

  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, curX, y);
    curX += widths[idx] + spacing;
  });
  ctx.textAlign = prevAlign;
}

function drawPrintCropMarks(
  ctx: CanvasRenderingContext2D,
  trimX: number,
  trimY: number,
  trimW: number,
  trimH: number,
  bleedPx: number,
  slugText?: string,
): void {
  const markOffset = Math.max(6, Math.round(bleedPx * 0.35));
  const markLen = Math.max(18, Math.round(bleedPx * 0.85));

  ctx.save();
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = Math.max(1, Math.round(trimW / 1200));

  const corners = [
    { x: trimX, y: trimY, dx: -1, dy: -1 },
    { x: trimX + trimW, y: trimY, dx: 1, dy: -1 },
    { x: trimX, y: trimY + trimH, dx: -1, dy: 1 },
    { x: trimX + trimW, y: trimY + trimH, dx: 1, dy: 1 },
  ];

  for (const c of corners) {
    // Horizontal mark
    ctx.beginPath();
    ctx.moveTo(c.x + c.dx * markOffset, c.y);
    ctx.lineTo(c.x + c.dx * (markOffset + markLen), c.y);
    ctx.stroke();

    // Vertical mark
    ctx.beginPath();
    ctx.moveTo(c.x, c.y + c.dy * markOffset);
    ctx.lineTo(c.x, c.y + c.dy * (markOffset + markLen));
    ctx.stroke();
  }

  if (slugText && bleedPx >= 18) {
    ctx.fillStyle = '#333333';
    ctx.font = `500 ${Math.max(10, Math.round(bleedPx * 0.28))}px -apple-system, BlinkMacSystemFont, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(slugText, trimX, trimY + trimH + markOffset + 2);
  }

  ctx.restore();
}

export async function renderCollageToCanvas(
  canvas: HTMLCanvasElement,
  doc: CollageDocument,
  opts: RenderOptions,
): Promise<void> {
  const scale = opts.scale;
  const bleedPx = Math.max(0, Math.round(opts.bleedPx ?? 0));
  const trimW = Math.max(1, Math.round(doc.width * scale));
  const trimH = Math.max(1, Math.round(doc.height * scale));
  const totalW = trimW + bleedPx * 2;
  const totalH = trimH + bleedPx * 2;

  if (canvas.width !== totalW || canvas.height !== totalH) {
    canvas.width = totalW;
    canvas.height = totalH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, totalW, totalH);

  // Fill entire bleed + trim area with background color/gradient so print bleeds cleanly to edge
  drawBackground(ctx, doc, 0, 0, totalW, totalH);

  // Transform into document logical coordinate space inside trim area
  ctx.save();
  ctx.translate(bleedPx, bleedPx);
  ctx.scale(scale, scale);

  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    await renderSingleLayer(ctx, layer, opts);
  }

  ctx.restore();

  if (opts.drawCropMarks && bleedPx > 0) {
    drawPrintCropMarks(ctx, bleedPx, bleedPx, trimW, trimH, bleedPx, opts.slugText);
  }
}

async function renderSingleLayer(
  ctx: CanvasRenderingContext2D,
  layer: CollageLayer,
  opts: RenderOptions,
): Promise<void> {
  if (layer.type === 'slot') {
    await drawSlotLayer(ctx, layer, opts);
  } else if (layer.type === 'image') {
    await drawOverlayImageLayer(ctx, layer);
  } else if (layer.type === 'text') {
    drawTextLayer(ctx, layer);
  }
}

export async function generatePresetThumbnail(doc: CollageDocument): Promise<string> {
  const maxEdge = 340;
  const scale = Math.min(1, maxEdge / Math.max(doc.width, doc.height));
  const canvas = document.createElement('canvas');
  await renderCollageToCanvas(canvas, doc, {
    scale,
    maxPhotoProcessDim: 300,
    drawPlaceholders: true,
  });
  return canvas.toDataURL('image/png');
}
