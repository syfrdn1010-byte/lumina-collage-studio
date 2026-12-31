import { DEFAULT_PHOTO_ADJUSTMENTS, HistogramData, PhotoAdjustments } from '../types/collage';

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function hslToRgbUnit(hDeg: number, sUnit: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 60;
  const c = sUnit;
  const x = c * (1 - Math.abs((h % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 1) [r, g, b] = [c, x, 0];
  else if (h < 2) [r, g, b] = [x, c, 0];
  else if (h < 3) [r, g, b] = [0, c, x];
  else if (h < 4) [r, g, b] = [0, x, c];
  else if (h < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r, g, b];
}

export function isDefaultAdjustments(adj: PhotoAdjustments): boolean {
  const keys = Object.keys(DEFAULT_PHOTO_ADJUSTMENTS) as (keyof PhotoAdjustments)[];
  for (const k of keys) {
    if (k === 'filterPresetId') continue;
    if (adj[k] !== DEFAULT_PHOTO_ADJUSTMENTS[k]) return false;
  }
  return true;
}

export function getAdjustmentsHash(adj: PhotoAdjustments): string {
  return [
    adj.exposure,
    adj.brightness,
    adj.contrast,
    adj.highlights,
    adj.shadows,
    adj.whites,
    adj.blacks,
    adj.temperature,
    adj.tint,
    adj.vibrance,
    adj.saturation,
    adj.hue,
    adj.clarity,
    adj.sharpen,
    adj.blur,
    adj.vignette,
    adj.grain,
    adj.fade,
    adj.splitHighlightHue,
    adj.splitHighlightSat,
    adj.splitShadowHue,
    adj.splitShadowSat,
  ].join('|');
}

function applyConvolutionSharpen(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
): void {
  if (strength <= 0 || width < 3 || height < 3) return;
  const copy = new Uint8ClampedArray(data);
  const amount = strength * 0.9;

  for (let y = 1; y < height - 1; y++) {
    const rowOff = y * width * 4;
    for (let x = 1; x < width - 1; x++) {
      const i = rowOff + x * 4;
      const up = i - width * 4;
      const down = i + width * 4;
      const left = i - 4;
      const right = i + 4;

      for (let c = 0; c < 3; c++) {
        const center = copy[i + c];
        const blur = (copy[up + c] + copy[down + c] + copy[left + c] + copy[right + c]) * 0.25;
        const sharpened = center + (center - blur) * amount;
        data[i + c] = clamp255(sharpened);
      }
    }
  }
}

/**
 * Pure pixel-buffer photo adjustment processor (unit-testable and usable for both
 * real-time preview and full-resolution 300 DPI print export).
 */
export function processImageDataInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  adj: PhotoAdjustments,
): void {
  const exposureMult = Math.pow(2, adj.exposure / 55);
  const brightnessAdd = adj.brightness * 1.25;
  const contrastFactor = Math.pow((adj.contrast + 100) / 100, 1.45);
  const highlightsAmt = adj.highlights / 100;
  const shadowsAmt = adj.shadows / 100;
  const whitesAmt = adj.whites * 0.65;
  const blacksAmt = adj.blacks * 0.65;
  const tempR = adj.temperature * 0.55;
  const tempB = -adj.temperature * 0.55;
  const tintG = -adj.tint * 0.48;
  const satFactor = 1 + adj.saturation / 100;
  const vibranceAmt = adj.vibrance / 100;
  const fadeFloor = (adj.fade / 100) * 44;
  const clarityAmt = adj.clarity / 100;
  const vignetteAmt = adj.vignette / 100;
  const grainAmt = (adj.grain / 100) * 34;

  // Hue rotation matrix
  const hasHue = adj.hue !== 0;
  const hueRad = (adj.hue * Math.PI) / 180;
  const cosA = Math.cos(hueRad);
  const sinA = Math.sin(hueRad);
  const m00 = cosA + (1 - cosA) / 3;
  const m01 = (1 - cosA) / 3 - Math.sqrt(1 / 3) * sinA;
  const m02 = (1 - cosA) / 3 + Math.sqrt(1 / 3) * sinA;
  const m10 = (1 - cosA) / 3 + Math.sqrt(1 / 3) * sinA;
  const m11 = cosA + (1 - cosA) / 3;
  const m12 = (1 - cosA) / 3 - Math.sqrt(1 / 3) * sinA;
  const m20 = (1 - cosA) / 3 - Math.sqrt(1 / 3) * sinA;
  const m21 = (1 - cosA) / 3 + Math.sqrt(1 / 3) * sinA;
  const m22 = cosA + (1 - cosA) / 3;

  // Split toning RGB vectors
  const hasSplitH = adj.splitHighlightSat > 0;
  const hasSplitS = adj.splitShadowSat > 0;
  const [shR, shG, shB] = hasSplitH
    ? hslToRgbUnit(adj.splitHighlightHue, (adj.splitHighlightSat / 100) * 0.42)
    : [0, 0, 0];
  const [ssR, ssG, ssB] = hasSplitS
    ? hslToRgbUnit(adj.splitShadowHue, (adj.splitShadowSat / 100) * 0.42)
    : [0, 0, 0];

  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const invMaxDist = 1 / Math.sqrt(halfW * halfW + halfH * halfH || 1);

  for (let y = 0; y < height; y++) {
    const dy = y - halfH;
    const dy2 = dy * dy;
    const rowOff = y * width * 4;

    for (let x = 0; x < width; x++) {
      const i = rowOff + x * 4;
      if (data[i + 3] === 0) continue;

      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      // 1. Exposure + White Balance (Temperature & Tint)
      r = r * exposureMult + tempR;
      g = g * exposureMult + tintG;
      b = b * exposureMult + tempB;

      // 2. Brightness & Contrast
      r = (r - 128) * contrastFactor + 128 + brightnessAdd;
      g = (g - 128) * contrastFactor + 128 + brightnessAdd;
      b = (b - 128) * contrastFactor + 128 + brightnessAdd;

      // 3. Luminance-weighted Highlights, Shadows, Whites, Blacks, Clarity micro-contrast
      const lum = (0.299 * clamp255(r) + 0.587 * clamp255(g) + 0.114 * clamp255(b)) / 255;

      if (highlightsAmt !== 0 && lum > 0.45) {
        const w = ((lum - 0.45) / 0.55) ** 1.4;
        const delta = highlightsAmt * w * 76;
        r += delta;
        g += delta;
        b += delta;
      }

      if (shadowsAmt !== 0 && lum < 0.55) {
        const w = ((0.55 - lum) / 0.55) ** 1.4;
        const delta = shadowsAmt * w * 76;
        r += delta;
        g += delta;
        b += delta;
      }

      if (whitesAmt !== 0 && lum > 0.65) {
        const w = (lum - 0.65) / 0.35;
        r += whitesAmt * w;
        g += whitesAmt * w;
        b += whitesAmt * w;
      }

      if (blacksAmt !== 0 && lum < 0.35) {
        const w = (0.35 - lum) / 0.35;
        r += blacksAmt * w;
        g += blacksAmt * w;
        b += blacksAmt * w;
      }

      if (clarityAmt !== 0) {
        // S-curve midtone punch
        const midWeight = Math.sin(lum * Math.PI);
        const sDelta = (lum - 0.5) * clarityAmt * midWeight * 65;
        r += sDelta;
        g += sDelta;
        b += sDelta;
      }

      // 4. Hue Rotation
      if (hasHue) {
        const nr = r * m00 + g * m01 + b * m02;
        const ng = r * m10 + g * m11 + b * m12;
        const nb = r * m20 + g * m21 + b * m22;
        r = nr;
        g = ng;
        b = nb;
      }

      // 5. Saturation & Vibrance
      if (satFactor !== 1 || vibranceAmt !== 0) {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const currentSat = maxC > 0 ? (maxC - minC) / Math.max(1, maxC) : 0;
        const vibBoost = vibranceAmt * (1 - currentSat) * 0.85;
        const totalSat = Math.max(0, satFactor + vibBoost);
        r = gray + (r - gray) * totalSat;
        g = gray + (g - gray) * totalSat;
        b = gray + (b - gray) * totalSat;
      }

      // 6. Split Toning
      if (hasSplitH && lum > 0.4) {
        const w = (lum - 0.4) / 0.6;
        r += (shR * 255 - r * 0.15) * w * 0.45;
        g += (shG * 255 - g * 0.15) * w * 0.45;
        b += (shB * 255 - b * 0.15) * w * 0.45;
      }
      if (hasSplitS && lum < 0.6) {
        const w = (0.6 - lum) / 0.6;
        r += (ssR * 255 - r * 0.15) * w * 0.45;
        g += (ssG * 255 - g * 0.15) * w * 0.45;
        b += (ssB * 255 - b * 0.15) * w * 0.45;
      }

      // 7. Matte Fade
      if (fadeFloor > 0) {
        const scaleFade = (255 - fadeFloor) / 255;
        r = fadeFloor + clamp255(r) * scaleFade;
        g = fadeFloor + clamp255(g) * scaleFade;
        b = fadeFloor + clamp255(b) * scaleFade;
      }

      // 8. Vignette
      if (vignetteAmt !== 0) {
        const dx = x - halfW;
        const dist = Math.sqrt(dx * dx + dy2) * invMaxDist;
        const falloff = Math.max(0, (dist - 0.35) / 0.65);
        const vigFactor = 1 - vignetteAmt * falloff * falloff * 0.85;
        r *= vigFactor;
        g *= vigFactor;
        b *= vigFactor;
      }

      // 9. Deterministic Film Grain
      if (grainAmt > 0) {
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const noise = (hash - Math.floor(hash) - 0.5) * 2 * grainAmt;
        r += noise;
        g += noise;
        b += noise;
      }

      data[i] = clamp255(r);
      data[i + 1] = clamp255(g);
      data[i + 2] = clamp255(b);
    }
  }

  // 10. Sharpen + Positive Clarity edge enhancement
  const sharpenTotal = adj.sharpen / 100 + Math.max(0, adj.clarity) / 300;
  if (sharpenTotal > 0.02) {
    applyConvolutionSharpen(data, width, height, sharpenTotal);
  }
}

// LRU Cache for fast interactive canvas preview
const processedCache = new Map<string, HTMLCanvasElement>();
const MAX_CACHE_ENTRIES = 42;

export function getProcessedPhotoCanvas(
  sourceImg: HTMLImageElement,
  assetId: string,
  adj: PhotoAdjustments,
  maxDimension: number,
): HTMLCanvasElement {
  const nw = sourceImg.naturalWidth || sourceImg.width;
  const nh = sourceImg.naturalHeight || sourceImg.height;
  const scale = maxDimension > 0 ? Math.min(1, maxDimension / Math.max(nw, nh)) : 1;
  const targetW = Math.max(1, Math.round(nw * scale));
  const targetH = Math.max(1, Math.round(nh * scale));

  const hash = `${assetId}:${targetW}x${targetH}:${getAdjustmentsHash(adj)}`;
  const cached = processedCache.get(hash);
  if (cached) {
    // Refresh LRU position
    processedCache.delete(hash);
    processedCache.set(hash, cached);
    return cached;
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  if (adj.blur > 0) {
    const scaledBlur = Math.max(0.5, adj.blur * scale);
    ctx.filter = `blur(${scaledBlur.toFixed(1)}px)`;
  }
  ctx.drawImage(sourceImg, 0, 0, targetW, targetH);
  ctx.filter = 'none';

  if (!isDefaultAdjustments(adj)) {
    const imgData = ctx.getImageData(0, 0, targetW, targetH);
    processImageDataInPlace(imgData.data, targetW, targetH, adj);
    ctx.putImageData(imgData, 0, 0);
  }

  if (processedCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = processedCache.keys().next().value;
    if (oldestKey) processedCache.delete(oldestKey);
  }
  processedCache.set(hash, canvas);
  return canvas;
}

export function computeHistogram(canvas: HTMLCanvasElement): HistogramData {
  const bins = 64;
  const r = new Array<number>(bins).fill(0);
  const g = new Array<number>(bins).fill(0);
  const b = new Array<number>(bins).fill(0);
  const l = new Array<number>(bins).fill(0);

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) {
    return { r, g, b, l };
  }

  // Downsample to <= 160px for instant histogram updates
  const sampleCanvas = document.createElement('canvas');
  const scale = Math.min(1, 160 / Math.max(canvas.width, canvas.height));
  sampleCanvas.width = Math.max(1, Math.round(canvas.width * scale));
  sampleCanvas.height = Math.max(1, Math.round(canvas.height * scale));
  const sctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!sctx) return { r, g, b, l };

  sctx.drawImage(canvas, 0, 0, sampleCanvas.width, sampleCanvas.height);
  const data = sctx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 20) continue;
    const rv = data[i];
    const gv = data[i + 1];
    const bv = data[i + 2];
    const lv = Math.round(0.299 * rv + 0.587 * gv + 0.114 * bv);

    r[Math.min(bins - 1, rv >> 2)]++;
    g[Math.min(bins - 1, gv >> 2)]++;
    b[Math.min(bins - 1, bv >> 2)]++;
    l[Math.min(bins - 1, lv >> 2)]++;
  }

  const maxVal = Math.max(1, ...r, ...g, ...b, ...l);
  for (let i = 0; i < bins; i++) {
    r[i] /= maxVal;
    g[i] /= maxVal;
    b[i] /= maxVal;
    l[i] /= maxVal;
  }

  return { r, g, b, l };
}
