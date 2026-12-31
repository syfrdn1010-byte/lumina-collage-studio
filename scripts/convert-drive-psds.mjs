import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { initializeCanvas, readPsd } from 'ag-psd';

// Enable pure-JS ImageData parsing in Node without native node-canvas
initializeCanvas(undefined, (w, h) => ({
  width: w,
  height: h,
  data: new Uint8ClampedArray(w * h * 4),
}));

const PROJECT_ROOT = process.cwd();
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const TEMPLATES_OUT_DIR = path.join(PUBLIC_DIR, 'drive-templates');
const MANIFEST_OUT_PATH = path.join(PROJECT_ROOT, 'src', 'data', 'driveTemplatesManifest.json');
const TEMP_DIR = '/tmp/drive-psd-batch';
const INDEX_PATH = '/tmp/drive-psd-index.json';
const HELPER_PY = path.join(PROJECT_ROOT, 'scripts', 'render_webp_helper.py');

fs.mkdirSync(TEMPLATES_OUT_DIR, { recursive: true });
fs.mkdirSync(TEMP_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function slugify(str) {
  return str
    .toLowerCase()
    .replace(/\.psd$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function rgbToHex(color) {
  if (!color) return '#FFFFFF';
  const r = Math.max(0, Math.min(255, Math.round(color.r ?? 255)));
  const g = Math.max(0, Math.min(255, Math.round(color.g ?? 255)));
  const b = Math.max(0, Math.min(255, Math.round(color.b ?? 255)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`.toUpperCase();
}

function mapBlendMode(mode) {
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

function mapFontFamily(psdFontName) {
  const f = (psdFontName || '').toLowerCase();
  if (/playfair|bodoni|didot|cinzel|cormorant|serif|georgia|garamond|times|baskerville/.test(f)) {
    return 'Georgia, "Times New Roman", serif';
  }
  if (/script|greatvibes|allura|alex|brush|pacifico|sacramento|parisienne|italic/.test(f)) {
    return 'Georgia, "Times New Roman", serif';
  }
  if (/mono|courier|code/.test(f)) {
    return 'ui-monospace, "SF Mono", Menlo, monospace';
  }
  return '-apple-system, BlinkMacSystemFont, Inter, sans-serif';
}

function sampleOpaqueRatio(imgData) {
  const { width, height, data } = imgData;
  const totalPx = width * height;
  if (totalPx === 0) return 0;
  const step = Math.max(1, Math.floor(totalPx / 8000));
  let total = 0;
  let opaque = 0;
  for (let i = 0; i < totalPx; i += step) {
    total++;
    if (data[i * 4 + 3] > 220) opaque++;
  }
  return total > 0 ? opaque / total : 0;
}

function sampleMaskFillRatio(maskImgData) {
  const { width, height, data } = maskImgData;
  const totalPx = width * height;
  if (totalPx === 0) return 1;
  const step = Math.max(1, Math.floor(totalPx / 6000));
  let total = 0;
  let white = 0;
  for (let i = 0; i < totalPx; i += step) {
    total++;
    if (data[i * 4] > 128) white++;
  }
  return total > 0 ? white / total : 1;
}

function saveImageDataWebp(imgData, outPath, maxDim = 1620, quality = 84) {
  const rawPath = path.join(TEMP_DIR, `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.raw`);
  fs.writeFileSync(rawPath, Buffer.from(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength));
  try {
    execFileSync('python3', [HELPER_PY, 'webp', rawPath, String(imgData.width), String(imgData.height), outPath, String(maxDim), String(quality)]);
  } finally {
    if (fs.existsSync(rawPath)) fs.unlinkSync(rawPath);
  }
}

function saveMaskWebp(maskImgData, outPath, maxDim = 1024) {
  const rawPath = path.join(TEMP_DIR, `mask-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.raw`);
  fs.writeFileSync(rawPath, Buffer.from(maskImgData.data.buffer, maskImgData.data.byteOffset, maskImgData.data.byteLength));
  try {
    execFileSync('python3', [HELPER_PY, 'mask', rawPath, String(maskImgData.width), String(maskImgData.height), outPath, String(maxDim)]);
  } finally {
    if (fs.existsSync(rawPath)) fs.unlinkSync(rawPath);
  }
}

function createSolidColorImageData(w, h, color, maskData) {
  const data = new Uint8ClampedArray(w * h * 4);
  const r = Math.max(0, Math.min(255, Math.round(color?.r ?? 255)));
  const g = Math.max(0, Math.min(255, Math.round(color?.g ?? 255)));
  const b = Math.max(0, Math.min(255, Math.round(color?.b ?? 255)));
  const hasMask = maskData && maskData.width === w && maskData.height === h;
  for (let i = 0; i < w * h; i++) {
    const off = i * 4;
    data[off] = r;
    data[off + 1] = g;
    data[off + 2] = b;
    data[off + 3] = hasMask ? maskData.data[off] : 255;
  }
  return { width: w, height: h, data };
}

function clampRect(x, y, w, h, docW, docH) {
  const nx = Math.max(0, Math.round(x));
  const ny = Math.max(0, Math.round(y));
  const x2 = Math.min(docW, Math.round(x + w));
  const y2 = Math.min(docH, Math.round(y + h));
  return { x: nx, y: ny, width: Math.max(12, x2 - nx), height: Math.max(12, y2 - ny) };
}

function prettyCategory(cat) {
  const map = {
    '1 / 1': 'Koleksi 1A',
    '1 / 2': 'Koleksi 1B',
    'Koleksi Utama': 'Koleksi Utama',
    'ANGGI PRATAMA': 'Anggi Pratama',
    'Blue Luxuryy': 'Blue Luxury',
    Green: 'Green Editorial',
    JAKARTA: 'Jakarta Series',
    'Luxury Blue': 'Luxury Blue',
    'RED LUXURY': 'Red Luxury',
  };
  return map[cat] || cat;
}

function convertPsdToPreset(psdBuffer, entry, indexNum) {
  const psd = readPsd(psdBuffer, {
    useImageData: true,
    skipCompositeImageData: true,
    skipThumbnail: true,
  });

  const docW = Math.max(1, psd.width);
  const docH = Math.max(1, psd.height);
  const docArea = docW * docH;
  const rawDpi = psd.imageResources?.resolutionInfo?.horizontalResolution;
  const dpi = rawDpi && rawDpi >= 72 && rawDpi <= 600 ? Math.round(rawDpi) : 144;

  const category = prettyCategory(entry.category);
  const baseName = entry.name.replace(/\.psd$/i, '').trim();
  const displayName = `${category} #${baseName}`;
  const slug = `${slugify(category)}-${slugify(baseName)}-${String(indexNum).padStart(3, '0')}`;
  const templateDir = path.join(TEMPLATES_OUT_DIR, slug);
  fs.mkdirSync(templateDir, { recursive: true });

  let backgroundColor = '#FFFFFF';
  const rawItems = [];

  // Pass 1: traverse PSD tree, recognizing Mask groups, Text layers, VectorFill layers, and Bitmaps
  function traverse(children, parentOpacity = 1, parentVisible = true) {
    if (!children) return;
    for (let i = 0; i < children.length; i++) {
      const layer = children[i];
      const opacity = parentOpacity * (layer.opacity !== undefined ? layer.opacity : 1);
      const visible = parentVisible && !layer.hidden;
      if (!visible) continue;

      // Case A: Group with a Mask (Canva / Photoshop photo frame container!)
      if (layer.children && layer.children.length > 0) {
        const hasMaskBounds =
          layer.mask &&
          layer.mask.right !== undefined &&
          layer.mask.left !== undefined &&
          layer.mask.right - layer.mask.left > 20 &&
          layer.mask.bottom - layer.mask.top > 20;

        // Check if this masked group holds a Bitmap/placed photo (single photo slot container)
        const flatLeafs = [];
        const collectLeafs = (arr) => {
          for (const c of arr || []) {
            if (c.hidden) continue;
            if (c.children && c.children.length > 0) collectLeafs(c.children);
            else flatLeafs.push(c);
          }
        };
        collectLeafs(layer.children);

        const hasPhotoChild = flatLeafs.some((c) => c.placedLayer || c.imageData);
        const hasTextChild = flatLeafs.some((c) => c.text?.text);

        if (hasMaskBounds && hasPhotoChild && !hasTextChild && flatLeafs.length <= 2) {
          const mx = layer.mask.left ?? 0;
          const my = layer.mask.top ?? 0;
          const mw = (layer.mask.right ?? 0) - mx;
          const mh = (layer.mask.bottom ?? 0) - my;
          const clamped = clampRect(mx, my, mw, mh, docW, docH);
          rawItems.push({
            kind: 'masked-slot',
            name: layer.name || 'Slot Foto',
            x: clamped.x,
            y: clamped.y,
            width: clamped.width,
            height: clamped.height,
            opacity,
            blendMode: mapBlendMode(layer.blendMode),
            maskImgData: layer.mask.imageData,
          });
          continue;
        }

        // Otherwise descend into regular group (e.g., "Page 1")
        traverse(layer.children, opacity, visible);
        continue;
      }

      // Case B: Editable Text Layer
      if (layer.text && layer.text.text && layer.text.text.trim().length > 0) {
        const left = layer.left ?? 0;
        const top = layer.top ?? 0;
        const w = Math.max(40, (layer.right ?? left + 200) - left);
        const h = Math.max(24, (layer.bottom ?? top + 40) - top);
        const style = layer.text.style || {};
        const paraStyle = layer.text.paragraphStyle || {};
        const fontSize = Math.max(12, Math.round(style.fontSize || Math.min(docW, docH) * 0.032));
        const fontName = style.font?.name || '';
        const isItalic = /italic|oblique|script/i.test(fontName);
        const isBold = /bold|black|heavy|semibold/i.test(fontName);
        const align =
          paraStyle.justification === 'left'
            ? 'left'
            : paraStyle.justification === 'right'
              ? 'right'
              : 'center';

        rawItems.push({
          kind: 'text',
          name: layer.name || 'Teks',
          x: Math.round(left),
          y: Math.round(top),
          width: Math.round(w),
          height: Math.round(h),
          opacity,
          blendMode: mapBlendMode(layer.blendMode),
          text: layer.text.text.replace(/\r/g, '\n').trim(),
          fontSize,
          fontFamily: mapFontFamily(fontName),
          fontWeight: isBold ? 700 : 500,
          fontStyle: isItalic ? 'italic' : 'normal',
          color: rgbToHex(style.fillColor),
          align,
        });
        continue;
      }

      // Case C: Vector Fill Layer (Path 1 / Path 2 / Accent Color Box)
      if (layer.vectorFill && layer.vectorFill.type === 'color') {
        const mx = layer.mask?.left ?? layer.left ?? 0;
        const my = layer.mask?.top ?? layer.top ?? 0;
        const mw = (layer.mask?.right ?? layer.right ?? docW) - mx;
        const mh = (layer.mask?.bottom ?? layer.bottom ?? docH) - my;
        const areaRatio = (mw * mh) / docArea;
        const hex = rgbToHex(layer.vectorFill.color);

        if (areaRatio >= 0.94 && rawItems.length <= 2) {
          backgroundColor = hex;
          continue;
        }
        // Keep non-background decorative vector color blocks (ribbons, cards, arches, dividers)
        if (mw >= 12 && mh >= 12 && areaRatio < 0.94) {
          const clamped = clampRect(mx, my, mw, mh, docW, docH);
          const solidImg = createSolidColorImageData(
            layer.mask?.imageData?.width || clamped.width,
            layer.mask?.imageData?.height || clamped.height,
            layer.vectorFill.color,
            layer.mask?.imageData,
          );
          rawItems.push({
            kind: 'overlay-image',
            name: layer.name || 'Bentuk Dekorasi',
            x: clamped.x,
            y: clamped.y,
            width: clamped.width,
            height: clamped.height,
            opacity,
            blendMode: mapBlendMode(layer.blendMode),
            imageData: solidImg,
          });
        }
        continue;
      }

      // Case D: Raster / Placed Bitmap Layer
      if (layer.imageData && layer.imageData.width > 4 && layer.imageData.height > 4) {
        const left = layer.left ?? 0;
        const top = layer.top ?? 0;
        const w = layer.imageData.width;
        const h = layer.imageData.height;
        const opaqueRatio = sampleOpaqueRatio(layer.imageData);

        const exactFullCanvas =
          Math.abs(left) <= 6 &&
          Math.abs(top) <= 6 &&
          Math.abs(w - docW) <= 12 &&
          Math.abs(h - docH) <= 12;

        const overflowsCanvas = w > docW * 1.12 || h > docH * 1.12 || left < -24 || top < -24;

        rawItems.push({
          kind: 'bitmap',
          name: layer.name || 'Bitmap',
          rawX: left,
          rawY: top,
          rawW: w,
          rawH: h,
          ...clampRect(left, top, w, h, docW, docH),
          opacity,
          blendMode: mapBlendMode(layer.blendMode),
          opaqueRatio,
          exactFullCanvas,
          overflowsCanvas,
          isPlaced: Boolean(layer.placedLayer),
          imageData: layer.imageData,
          maskImgData: layer.mask?.imageData,
        });
      }
    }
  }

  traverse(psd.children);

  // Pass 2: Classify bitmaps intelligently now that we know how many masked slots & inset photos exist
  const hasExplicitSlots =
    rawItems.some((it) => it.kind === 'masked-slot') ||
    rawItems.some(
      (it) =>
        it.kind === 'bitmap' &&
        it.opaqueRatio >= 0.985 &&
        !it.exactFullCanvas &&
        (it.width * it.height) / docArea >= 0.03,
    );

  const finalLayers = [];
  let slotNum = 0;
  let imgNum = 0;

  for (const item of rawItems) {
    if (item.kind === 'masked-slot') {
      slotNum++;
      let maskRelUrl;
      if (item.maskImgData) {
        const fillRatio = sampleMaskFillRatio(item.maskImgData);
        // Save custom Photoshop alpha mask whenever it is non-rectangular (rounded, arch, oval, brush, etc.)
        if (fillRatio < 0.992 && fillRatio > 0.05) {
          const maskFile = `mask-${slotNum}.webp`;
          saveMaskWebp(item.maskImgData, path.join(templateDir, maskFile));
          maskRelUrl = `./drive-templates/${slug}/${maskFile}`;
        }
      }
      finalLayers.push({
        id: `${slug}-slot-${slotNum}`,
        type: 'slot',
        name: `Slot Foto ${slotNum}`,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        rotation: 0,
        opacity: Number(item.opacity.toFixed(3)),
        visible: true,
        locked: false,
        blendMode: item.blendMode,
        shape: 'rect',
        borderRadius: 0,
        borderWidth: 0,
        borderColor: '#FFFFFF',
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        shadowOpacity: 0,
        placeholderColor: '#292A30',
        placeholderLabel: `Foto ${slotNum}`,
        ...(maskRelUrl ? { maskDataUrl: maskRelUrl } : {}),
        sourceMeta: { origin: 'psd', originalLayerName: item.name, hasMask: Boolean(maskRelUrl) },
      });
    } else if (item.kind === 'text') {
      finalLayers.push({
        id: `${slug}-text-${finalLayers.length + 1}`,
        type: 'text',
        name: item.name.slice(0, 32),
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        rotation: 0,
        opacity: Number(item.opacity.toFixed(3)),
        visible: true,
        locked: false,
        blendMode: item.blendMode,
        text: item.text,
        fontFamily: item.fontFamily,
        fontSize: item.fontSize,
        fontWeight: item.fontWeight,
        fontStyle: item.fontStyle,
        color: item.color,
        align: item.align,
        letterSpacing: 1,
        lineHeight: 1.2,
        backgroundColor: 'transparent',
        backgroundPadding: 0,
        shadowBlur: 0,
        shadowColor: 'rgba(0,0,0,0.35)',
        sourceMeta: { origin: 'psd', originalLayerName: item.name },
      });
    } else if (item.kind === 'overlay-image') {
      imgNum++;
      const imgFile = `overlay-${imgNum}.webp`;
      saveImageDataWebp(item.imageData, path.join(templateDir, imgFile), 1620, 84);
      finalLayers.push({
        id: `${slug}-img-${imgNum}`,
        type: 'image',
        name: item.name || `Dekorasi ${imgNum}`,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        rotation: 0,
        opacity: Number(item.opacity.toFixed(3)),
        visible: true,
        locked: false,
        blendMode: item.blendMode,
        src: `./drive-templates/${slug}/${imgFile}`,
        borderRadius: 0,
        fit: 'fill',
        sourceMeta: { origin: 'psd', originalLayerName: item.name },
      });
    } else if (item.kind === 'bitmap') {
      const areaRatio = (item.width * item.height) / docArea;
      const isTransparentOverlay = item.opaqueRatio < 0.985;
      const isBackgroundArtwork = item.exactFullCanvas && hasExplicitSlots;
      const isTooTiny = areaRatio < 0.025;

      if (isTransparentOverlay || isBackgroundArtwork || isTooTiny) {
        imgNum++;
        const imgFile = `overlay-${imgNum}.webp`;
        saveImageDataWebp(item.imageData, path.join(templateDir, imgFile), 1620, 84);
        finalLayers.push({
          id: `${slug}-img-${imgNum}`,
          type: 'image',
          name: isBackgroundArtwork ? 'Latar & Bingkai Template' : `Overlay ${imgNum}`,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          rotation: 0,
          opacity: Number(item.opacity.toFixed(3)),
          visible: true,
          locked: false,
          blendMode: item.blendMode,
          src: `./drive-templates/${slug}/${imgFile}`,
          borderRadius: 0,
          fit: 'fill',
          sourceMeta: { origin: 'psd', originalLayerName: item.name },
        });
      } else {
        // Opaque inset photo or overflowing full-bleed background photo => Editable Photo Slot!
        slotNum++;
        let maskRelUrl;
        if (item.maskImgData) {
          const fillRatio = sampleMaskFillRatio(item.maskImgData);
          if (fillRatio < 0.992 && fillRatio > 0.05) {
            const maskFile = `mask-${slotNum}.webp`;
            saveMaskWebp(item.maskImgData, path.join(templateDir, maskFile));
            maskRelUrl = `./drive-templates/${slug}/${maskFile}`;
          }
        }
        finalLayers.push({
          id: `${slug}-slot-${slotNum}`,
          type: 'slot',
          name: item.overflowsCanvas ? `Slot Foto Latar ${slotNum}` : `Slot Foto ${slotNum}`,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          rotation: 0,
          opacity: Number(item.opacity.toFixed(3)),
          visible: true,
          locked: false,
          blendMode: item.blendMode,
          shape: 'rect',
          borderRadius: 0,
          borderWidth: 0,
          borderColor: '#FFFFFF',
          shadowBlur: 0,
          shadowOffsetX: 0,
          shadowOffsetY: 0,
          shadowOpacity: 0,
          placeholderColor: '#292A30',
          placeholderLabel: `Foto ${slotNum}`,
          ...(maskRelUrl ? { maskDataUrl: maskRelUrl } : {}),
          sourceMeta: { origin: 'psd', originalLayerName: item.name, hasMask: Boolean(maskRelUrl) },
        });
      }
    }
  }

  // Fallback safeguard: ensure every template has at least 1 editable photo slot
  if (slotNum === 0) {
    slotNum = 1;
    const padX = Math.round(docW * 0.1);
    const padY = Math.round(docH * 0.12);
    finalLayers.push({
      id: `${slug}-slot-1`,
      type: 'slot',
      name: 'Slot Foto 1',
      x: padX,
      y: padY,
      width: docW - padX * 2,
      height: docH - padY * 2,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: 'source-over',
      shape: 'rect',
      borderRadius: 0,
      borderWidth: 0,
      borderColor: '#FFFFFF',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      shadowOpacity: 0,
      placeholderColor: '#292A30',
      placeholderLabel: 'Foto 1',
      sourceMeta: { origin: 'psd' },
    });
  }

  const nowIso = '2026-12-31T00:00:00.000Z';
  const doc = {
    id: `doc-${slug}`,
    name: displayName,
    category,
    description: `Template PSD dari koleksi ${category} (${entry.name}) — ${slotNum} slot foto, ${imgNum} overlay`,
    width: docW,
    height: docH,
    dpi,
    bleedMm: 3,
    showCropMarks: false,
    backgroundColor,
    layers: finalLayers,
    sourceFormat: 'psd',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // Render crisp blueprint thumbnail showing background, overlays, slots & text
  const specPath = path.join(TEMP_DIR, `${slug}-spec.json`);
  const thumbFile = 'thumb.webp';
  fs.writeFileSync(specPath, JSON.stringify(doc));
  try {
    execFileSync('python3', [HELPER_PY, 'thumb', specPath, PUBLIC_DIR, path.join(templateDir, thumbFile)]);
  } finally {
    if (fs.existsSync(specPath)) fs.unlinkSync(specPath);
  }

  return {
    id: `drive-${slug}`,
    name: displayName,
    category,
    description: doc.description,
    builtIn: true,
    sourceFormat: 'psd',
    thumbnailDataUrl: `./drive-templates/${slug}/${thumbFile}`,
    slotCount: slotNum,
    width: docW,
    height: docH,
    dpi,
    document: doc,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

async function downloadWithRetry(fileId, outPath) {
  for (let attempt = 1; attempt <= 7; attempt++) {
    try {
      execFileSync('gdrive', ['readonly', 'download', fileId, '--out', outPath], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return;
    } catch (err) {
      const waitMs = Math.min(25000, attempt * 4000);
      console.error(`  [retry ${attempt}/7] download ${fileId} failed, sleeping ${waitMs}ms...`);
      await sleep(waitMs);
    }
  }
  throw new Error(`Failed downloading ${fileId} after 7 attempts`);
}

async function main() {
  const index = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
  // Resume support: load existing converted presets if interrupted
  let presets = [];
  const doneIds = new Set();
  if (fs.existsSync(MANIFEST_OUT_PATH)) {
    try {
      presets = JSON.parse(fs.readFileSync(MANIFEST_OUT_PATH, 'utf8'));
      for (const p of presets) {
        if (p._driveFileId) doneIds.add(p._driveFileId);
      }
      console.log(`Resuming: ${doneIds.size} already converted.`);
    } catch {
      presets = [];
    }
  }

  // Sort deterministically by category then natural filename
  index.sort((a, b) => {
    const c = a.category.localeCompare(b.category);
    if (c !== 0) return c;
    return a.name.localeCompare(b.name, undefined, { numeric: true });
  });

  let okCount = doneIds.size;
  let errCount = 0;

  for (let i = 0; i < index.length; i++) {
    const entry = index[i];
    if (doneIds.has(entry.id)) continue;

    const tmpPsd = path.join(TEMP_DIR, `work-${i}.psd`);
    try {
      await downloadWithRetry(entry.id, tmpPsd);
      const buf = fs.readFileSync(tmpPsd);
      const preset = convertPsdToPreset(buf, entry, i + 1);
      preset._driveFileId = entry.id;
      presets.push(preset);
      okCount++;

      // Save incremental manifest every 5 templates for crash-safe progress
      if (okCount % 5 === 0 || i === index.length - 1) {
        fs.writeFileSync(MANIFEST_OUT_PATH, JSON.stringify(presets, null, 2));
      }

      const ovCount = preset.document.layers.filter((l) => l.type === 'image').length;
      const txtCount = preset.document.layers.filter((l) => l.type === 'text').length;
      console.log(
        `[${okCount}/${index.length}] OK: ${preset.name} (${preset.width}x${preset.height}) -> ${preset.slotCount} slots, ${ovCount} overlays, ${txtCount} texts`,
      );
    } catch (err) {
      errCount++;
      console.error(`[FAIL ${i + 1}/${index.length}] ${entry.category}/${entry.name}:`, err.message);
    } finally {
      if (fs.existsSync(tmpPsd)) fs.unlinkSync(tmpPsd);
    }
    // Gentle pacing so we never trip Google Drive API rate limits
    await sleep(350);
  }

  // Strip internal _driveFileId field in final clean manifest
  const cleanManifest = presets.map(({ _driveFileId, ...rest }) => rest);
  fs.writeFileSync(MANIFEST_OUT_PATH, JSON.stringify(cleanManifest, null, 2));
  console.log(`\nDONE! Converted: ${okCount}, Failed: ${errCount}`);
}

await main();
