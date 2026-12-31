export interface DetectedRect {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
  reason: string;
}

/**
 * Downsamples an RGBA buffer and locates rectangular transparent cutout windows
 * (common in photobooth and print frame templates) or uniform placeholder boxes.
 */
export function detectTransparentCutouts(
  rgba: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
): DetectedRect[] {
  if (imgWidth < 20 || imgHeight < 20) return [];

  const maxGrid = 240;
  const scale = Math.min(1, maxGrid / Math.max(imgWidth, imgHeight));
  const gw = Math.max(16, Math.round(imgWidth * scale));
  const gh = Math.max(16, Math.round(imgHeight * scale));

  // Build binary mask: 1 = transparent pixel (alpha < 40)
  const mask = new Uint8Array(gw * gh);
  let transparentCount = 0;

  for (let gy = 0; gy < gh; gy++) {
    const sy = Math.min(imgHeight - 1, Math.floor((gy + 0.5) / scale));
    for (let gx = 0; gx < gw; gx++) {
      const sx = Math.min(imgWidth - 1, Math.floor((gx + 0.5) / scale));
      const alpha = rgba[(sy * imgWidth + sx) * 4 + 3];
      if (alpha < 40) {
        mask[gy * gw + gx] = 1;
        transparentCount++;
      }
    }
  }

  const totalCells = gw * gh;
  // Must have both opaque frame pixels and meaningful transparent holes
  if (transparentCount < totalCells * 0.03 || transparentCount > totalCells * 0.92) {
    return [];
  }

  const visited = new Uint8Array(totalCells);
  const queue = new Int32Array(totalCells);
  const rects: DetectedRect[] = [];

  for (let i = 0; i < totalCells; i++) {
    if (mask[i] !== 1 || visited[i]) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    let minX = gw;
    let maxX = 0;
    let minY = gh;
    let maxY = 0;
    let count = 0;
    let touchesBorder = false;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % gw;
      const y = (idx - x) / gw;
      count++;

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x === 0 || y === 0 || x === gw - 1 || y === gh - 1) {
        touchesBorder = true;
      }

      // 4-connected neighbors
      if (x > 0 && mask[idx - 1] === 1 && !visited[idx - 1]) {
        visited[idx - 1] = 1;
        queue[tail++] = idx - 1;
      }
      if (x < gw - 1 && mask[idx + 1] === 1 && !visited[idx + 1]) {
        visited[idx + 1] = 1;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && mask[idx - gw] === 1 && !visited[idx - gw]) {
        visited[idx - gw] = 1;
        queue[tail++] = idx - gw;
      }
      if (y < gh - 1 && mask[idx + gw] === 1 && !visited[idx + gw]) {
        visited[idx + gw] = 1;
        queue[tail++] = idx + gw;
      }
    }

    // Ignore outer transparent margin that touches the canvas edge unless it's clearly a bounded cutout
    if (touchesBorder) continue;

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const bboxArea = bw * bh;
    const areaRatio = bboxArea / totalCells;
    const fillRatio = count / bboxArea;

    // A photo window should be reasonably large (>= 2.5% of canvas) and mostly filled (rect/rounded/circle/arch)
    if (areaRatio >= 0.025 && areaRatio <= 0.85 && fillRatio >= 0.65 && bw >= 8 && bh >= 8) {
      // Expand by 1-2px to tuck cleanly behind the overlay frame edge
      const padX = Math.round(2 / scale);
      const padY = Math.round(2 / scale);
      const rx = Math.max(0, Math.round(minX / scale) - padX);
      const ry = Math.max(0, Math.round(minY / scale) - padY);
      const rw = Math.min(imgWidth - rx, Math.round(bw / scale) + padX * 2);
      const rh = Math.min(imgHeight - ry, Math.round(bh / scale) + padY * 2);

      rects.push({
        x: rx,
        y: ry,
        width: rw,
        height: rh,
        confidence: fillRatio,
        reason: 'Area jendela transparan pada frame otomatis terdeteksi sebagai slot foto',
      });
    }
  }

  return sortAndDedupeRects(rects);
}

/**
 * Detects uniform light/gray rectangular placeholder boxes on an opaque canvas
 * (useful for flattened PDF print templates with empty white/gray photo frames).
 */
export function detectUniformPlaceholderBoxes(
  rgba: Uint8ClampedArray,
  imgWidth: number,
  imgHeight: number,
): DetectedRect[] {
  if (imgWidth < 40 || imgHeight < 40) return [];

  const maxGrid = 200;
  const scale = Math.min(1, maxGrid / Math.max(imgWidth, imgHeight));
  const gw = Math.max(20, Math.round(imgWidth * scale));
  const gh = Math.max(20, Math.round(imgHeight * scale));

  // Sample average edge/background color from outer 2px border
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgSamples = 0;
  const samplePixel = (gx: number, gy: number) => {
    const sx = Math.min(imgWidth - 1, Math.floor((gx + 0.5) / scale));
    const sy = Math.min(imgHeight - 1, Math.floor((gy + 0.5) / scale));
    const off = (sy * imgWidth + sx) * 4;
    return [rgba[off], rgba[off + 1], rgba[off + 2], rgba[off + 3]] as const;
  };

  for (let gx = 0; gx < gw; gx++) {
    for (const gy of [0, gh - 1]) {
      const [r, g, b] = samplePixel(gx, gy);
      bgR += r;
      bgG += g;
      bgB += b;
      bgSamples++;
    }
  }
  bgR /= bgSamples;
  bgG /= bgSamples;
  bgB /= bgSamples;

  // Build mask of pixels that differ meaningfully from background AND have low local gradient (flat fill)
  const rGrid = new Uint8Array(gw * gh);
  const gGrid = new Uint8Array(gw * gh);
  const bGrid = new Uint8Array(gw * gh);

  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const [r, g, b] = samplePixel(gx, gy);
      const idx = gy * gw + gx;
      rGrid[idx] = r;
      gGrid[idx] = g;
      bGrid[idx] = b;
    }
  }

  const mask = new Uint8Array(gw * gh);
  for (let gy = 1; gy < gh - 1; gy++) {
    for (let gx = 1; gx < gw - 1; gx++) {
      const idx = gy * gw + gx;
      const distBg =
        Math.abs(rGrid[idx] - bgR) + Math.abs(gGrid[idx] - bgG) + Math.abs(bGrid[idx] - bgB);
      if (distBg < 24) continue;

      const gradX =
        Math.abs(rGrid[idx + 1] - rGrid[idx - 1]) +
        Math.abs(gGrid[idx + 1] - gGrid[idx - 1]) +
        Math.abs(bGrid[idx + 1] - bGrid[idx - 1]);
      const gradY =
        Math.abs(rGrid[idx + gw] - rGrid[idx - gw]) +
        Math.abs(gGrid[idx + gw] - gGrid[idx - gw]) +
        Math.abs(bGrid[idx + gw] - bGrid[idx - gw]);

      if (gradX < 18 && gradY < 18) {
        mask[idx] = 1;
      }
    }
  }

  const totalCells = gw * gh;
  const visited = new Uint8Array(totalCells);
  const queue = new Int32Array(totalCells);
  const rects: DetectedRect[] = [];

  for (let i = 0; i < totalCells; i++) {
    if (mask[i] !== 1 || visited[i]) continue;
    const baseR = rGrid[i];
    const baseG = gGrid[i];
    const baseB = bGrid[i];

    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    let minX = gw;
    let maxX = 0;
    let minY = gh;
    let maxY = 0;
    let count = 0;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % gw;
      const y = (idx - x) / gw;
      count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x < gw - 1 ? idx + 1 : -1,
        y > 0 ? idx - gw : -1,
        y < gh - 1 ? idx + gw : -1,
      ];
      for (const n of neighbors) {
        if (n < 0 || mask[n] !== 1 || visited[n]) continue;
        const cDiff =
          Math.abs(rGrid[n] - baseR) + Math.abs(gGrid[n] - baseG) + Math.abs(bGrid[n] - baseB);
        if (cDiff < 26) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const bboxArea = bw * bh;
    const areaRatio = bboxArea / totalCells;
    const fillRatio = count / bboxArea;

    if (areaRatio >= 0.035 && areaRatio <= 0.78 && fillRatio >= 0.82 && bw >= 10 && bh >= 10) {
      rects.push({
        x: Math.round(minX / scale),
        y: Math.round(minY / scale),
        width: Math.round(bw / scale),
        height: Math.round(bh / scale),
        confidence: fillRatio,
        reason: 'Kotak bidang seragam terdeteksi sebagai kandidat slot foto',
      });
    }
  }

  return sortAndDedupeRects(rects);
}

export function computeIoU(a: DetectedRect, b: DetectedRect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  const inter = (x2 - x1) * (y2 - y1);
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

export function sortAndDedupeRects(rects: DetectedRect[]): DetectedRect[] {
  const sortedByConf = [...rects].sort((a, b) => b.confidence - a.confidence);
  const kept: DetectedRect[] = [];
  for (const r of sortedByConf) {
    const duplicate = kept.some((k) => computeIoU(k, r) > 0.6);
    if (!duplicate) {
      kept.push(r);
    }
  }
  // Sort reading order: top-to-bottom (row tolerance 40px), then left-to-right
  return kept.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 40) return a.y - b.y;
    return a.x - b.x;
  });
}
