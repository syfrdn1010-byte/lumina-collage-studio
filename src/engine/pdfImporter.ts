import * as pdfjsLib from 'pdfjs-dist';
// @ts-expect-error pdf.worker.min.mjs has no .d.ts; importing registers globalThis.pdfjsWorker for zero-fetch offline PDF parsing
import * as pdfWorkerModule from 'pdfjs-dist/build/pdf.worker.min.mjs';
import { ImportedCandidateLayer, ImportedTemplateDraft } from '../types/collage';
import {
  DetectedRect,
  detectTransparentCutouts,
  detectUniformPlaceholderBoxes,
  sortAndDedupeRects,
} from './cutoutDetector';

// Register bundled WorkerMessageHandler globally so PDF.js works offline in both Vite and Electron file://
if (typeof globalThis !== 'undefined' && !(globalThis as Record<string, unknown>).pdfjsWorker) {
  (globalThis as Record<string, unknown>).pdfjsWorker = pdfWorkerModule;
}

type Mat2D = [number, number, number, number, number, number];

function multiplyMat(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMat(m: Mat2D, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function transformRect(m: Mat2D, x: number, y: number, w: number, h: number) {
  const pts = [
    applyMat(m, x, y),
    applyMat(m, x + w, y),
    applyMat(m, x, y + h),
    applyMat(m, x + w, y + h),
  ];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Inspects PDF drawing operators to locate embedded image boxes and vector frame rectangles
 * in page viewport coordinates.
 */
async function detectPdfOperatorRects(
  page: pdfjsLib.PDFPageProxy,
  viewport: pdfjsLib.PageViewport,
): Promise<DetectedRect[]> {
  const opList = await page.getOperatorList();
  const OPS = pdfjsLib.OPS;
  const pageArea = viewport.width * viewport.height;

  const baseMat = viewport.transform as unknown as Mat2D;
  let ctm: Mat2D = [...baseMat];
  const stack: Mat2D[] = [];
  const found: DetectedRect[] = [];

  const maybeAddRect = (
    rect: { x: number; y: number; width: number; height: number },
    confidence: number,
    reason: string,
  ) => {
    const cx = Math.max(0, Math.round(rect.x));
    const cy = Math.max(0, Math.round(rect.y));
    const cw = Math.min(Math.round(viewport.width) - cx, Math.round(rect.width));
    const ch = Math.min(Math.round(viewport.height) - cy, Math.round(rect.height));
    const areaRatio = (cw * ch) / pageArea;

    // Exclude tiny decorations (<2.5%) and full-page background frames (>88%)
    if (cw >= 40 && ch >= 40 && areaRatio >= 0.025 && areaRatio <= 0.88) {
      found.push({ x: cx, y: cy, width: cw, height: ch, confidence, reason });
    }
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === OPS.save) {
      stack.push([...ctm]);
    } else if (fn === OPS.restore) {
      ctm = stack.pop() ?? [...baseMat];
    } else if (fn === OPS.transform && Array.isArray(args) && args.length === 6) {
      ctm = multiplyMat(ctm, args as Mat2D);
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintImageXObjectRepeat
    ) {
      // In PDF space, images are painted into the unit square [0,0,1,1] transformed by CTM
      const rect = transformRect(ctm, 0, 0, 1, 1);
      maybeAddRect(rect, 0.96, 'Objek gambar/bingkai pada PDF terdeteksi sebagai slot foto');
    } else if (fn === OPS.rectangle && Array.isArray(args) && args.length >= 4) {
      const rect = transformRect(ctm, args[0], args[1], args[2], args[3]);
      maybeAddRect(rect, 0.85, 'Bingkai vektor persegi panjang PDF terdeteksi sebagai slot foto');
    } else if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 2) {
      const ops = args[0] as number[];
      const coords = args[1] as number[];
      if (Array.isArray(ops) && Array.isArray(coords)) {
        let ci = 0;
        for (const op of ops) {
          if (op === OPS.rectangle && ci + 3 < coords.length) {
            const rect = transformRect(ctm, coords[ci], coords[ci + 1], coords[ci + 2], coords[ci + 3]);
            maybeAddRect(rect, 0.86, 'Path kotak vektor PDF terdeteksi sebagai slot foto');
            ci += 4;
          } else if (op === OPS.moveTo || op === OPS.lineTo) {
            ci += 2;
          } else if (op === OPS.curveTo) {
            ci += 6;
          } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
            ci += 4;
          }
        }
      }
    }
  }

  return sortAndDedupeRects(found);
}

export async function parsePdfTemplate(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
  options?: { pageNumber?: number; targetDpi?: number },
): Promise<ImportedTemplateDraft> {
  const targetDpi = options?.targetDpi ?? 150;
  const pageNumber = Math.max(1, options?.pageNumber ?? 1);

  // Clone bytes because PDF.js transfers the underlying ArrayBuffer to its worker
  const rawBytes = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer).slice();
  const loadingTask = pdfjsLib.getDocument({ data: rawBytes });
  const pdfDoc = await loadingTask.promise;

  const safePage = Math.min(pageNumber, pdfDoc.numPages);
  const page = await pdfDoc.getPage(safePage);

  // PDF default unit is 72pt per inch. Compute scale for target DPI, capped at 3200px max edge for smooth editing.
  const baseViewport = page.getViewport({ scale: 1 });
  const desiredScale = targetDpi / 72;
  const maxDim = Math.max(baseViewport.width * desiredScale, baseViewport.height * desiredScale);
  const clampedScale = maxDim > 3200 ? desiredScale * (3200 / maxDim) : desiredScale;
  const effectiveDpi = Math.round(clampedScale * 72);

  const viewport = page.getViewport({ scale: clampedScale });
  const docWidth = Math.max(1, Math.round(viewport.width));
  const docHeight = Math.max(1, Math.round(viewport.height));

  const canvas = document.createElement('canvas');
  canvas.width = docWidth;
  canvas.height = docHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Gagal membuat konteks kanvas 2D untuk merender halaman PDF.');
  }

  await page.render({ canvasContext: ctx, viewport }).promise;
  const pagePreviewUrl = canvas.toDataURL('image/png');

  // Detect photo slots via PDF operators first, then pixel cutout / placeholder fallback
  let detectedRects = await detectPdfOperatorRects(page, viewport);
  const imgData = ctx.getImageData(0, 0, docWidth, docHeight);
  const transparentCutouts = detectTransparentCutouts(imgData.data, docWidth, docHeight);

  if (transparentCutouts.length > 0) {
    detectedRects = sortAndDedupeRects([...transparentCutouts, ...detectedRects]);
  } else if (detectedRects.length === 0) {
    detectedRects = detectUniformPlaceholderBoxes(imgData.data, docWidth, docHeight);
  }

  const candidates: ImportedCandidateLayer[] = [];

  // Base rendered PDF artwork layer
  candidates.push({
    id: `pdf-page-${safePage}-${Date.now()}`,
    name: `Artwork PDF (Halaman ${safePage})`,
    x: 0,
    y: 0,
    width: docWidth,
    height: docHeight,
    opacity: 1,
    visible: true,
    blendMode: 'source-over',
    suggestedRole: 'image',
    role: 'image',
    reason: 'Desain latar / bingkai halaman PDF asli',
    previewDataUrl: pagePreviewUrl,
  });

  // Add detected editable photo slots above the PDF page (or behind if transparent cutouts)
  const slotCandidates: ImportedCandidateLayer[] = detectedRects.map((rect, idx) => ({
    id: `pdf-slot-${safePage}-${idx}-${Date.now()}`,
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
  }));

  // If transparent cutouts exist, put slots BEHIND the PDF artwork so frame borders overlap cleanly
  const orderedLayers =
    transparentCutouts.length > 0 ? [...slotCandidates, ...candidates] : [...candidates, ...slotCandidates];

  // If no slot was detected automatically, provide one centered editable starter slot user can keep or adjust
  if (slotCandidates.length === 0) {
    const padX = Math.round(docWidth * 0.12);
    const padY = Math.round(docHeight * 0.15);
    orderedLayers.push({
      id: `pdf-default-slot-${Date.now()}`,
      name: 'Slot Foto 1 (Bisa Diatur)',
      x: padX,
      y: padY,
      width: docWidth - padX * 2,
      height: docHeight - padY * 2,
      opacity: 1,
      visible: true,
      blendMode: 'source-over',
      suggestedRole: 'slot',
      role: 'slot',
      reason: 'Slot awal otomatis (geser/ubah ukuran atau tambah slot baru di editor)',
    });
  }

  return {
    sourceName: fileName.replace(/\.pdf$/i, ''),
    sourceFormat: 'pdf',
    width: docWidth,
    height: docHeight,
    dpi: effectiveDpi,
    pageCount: pdfDoc.numPages,
    selectedPage: safePage,
    backgroundColor: '#FFFFFF',
    compositePreviewUrl: pagePreviewUrl,
    layers: orderedLayers,
  };
}
