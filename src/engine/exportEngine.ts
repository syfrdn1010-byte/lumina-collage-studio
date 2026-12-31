import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { CollageDocument, ExportOptions } from '../types/collage';
import { renderCollageToCanvas } from './canvasRenderer';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Injects a genuine PNG pHYs chunk so print labs, Photoshop, and macOS Preview read exact DPI (e.g. 300 DPI).
 */
export function injectPngDpi(pngBytes: Uint8Array, dpi: number): Uint8Array {
  // PNG signature is 8 bytes, followed immediately by IHDR chunk (4 len + 4 type + 13 data + 4 crc = 25 bytes)
  if (pngBytes.length < 33) return pngBytes;
  const ppm = Math.round(dpi / 0.0254); // pixels per meter

  // Build pHYs chunk (length 9, type "pHYs", 9 bytes payload, 4 bytes CRC)
  const chunk = new Uint8Array(4 + 4 + 9 + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false);
  chunk[4] = 0x70; // 'p'
  chunk[5] = 0x48; // 'H'
  chunk[6] = 0x59; // 'Y'
  chunk[7] = 0x73; // 's'
  view.setUint32(8, ppm, false);
  view.setUint32(12, ppm, false);
  chunk[16] = 1; // Unit = meters

  const crc = crc32(chunk.subarray(4, 17));
  view.setUint32(17, crc, false);

  const insertPos = 33; // Immediately after IHDR
  const out = new Uint8Array(pngBytes.length + chunk.length);
  out.set(pngBytes.subarray(0, insertPos), 0);
  out.set(chunk, insertPos);
  out.set(pngBytes.subarray(insertPos), insertPos + chunk.length);
  return out;
}

/**
 * Patches or inserts a JFIF APP0 segment in JPEG bytes with exact DPI metadata.
 */
export function injectJpegDpi(jpegBytes: Uint8Array, dpi: number): Uint8Array {
  if (jpegBytes.length < 20 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return jpegBytes;
  }
  const out = jpegBytes.slice();
  // Standard browser canvas JPEG starts with FF D8 FF E0 [lenH lenL] "JFIF\0" ...
  if (
    out[2] === 0xff &&
    out[3] === 0xe0 &&
    out[6] === 0x4a &&
    out[7] === 0x46 &&
    out[8] === 0x49 &&
    out[9] === 0x46
  ) {
    out[13] = 1; // units: dots per inch
    out[14] = (dpi >> 8) & 0xff;
    out[15] = dpi & 0xff;
    out[16] = (dpi >> 8) & 0xff;
    out[17] = dpi & 0xff;
    return out;
  }
  return out;
}

async function canvasToUint8Array(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg',
  quality?: number,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Gagal mengonversi kanvas ke data gambar.'));
      },
      mimeType,
      quality,
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export interface ExportResult {
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  physicalWidthMm: number;
  physicalHeightMm: number;
  dpi: number;
  format: 'png' | 'jpeg' | 'pdf';
  filename: string;
}

export function computeExportDimensions(doc: CollageDocument, options: ExportOptions) {
  const physWidthIn = doc.width / Math.max(72, doc.dpi);
  const physHeightIn = doc.height / Math.max(72, doc.dpi);
  const scale = options.dpi / Math.max(72, doc.dpi);
  const trimW = Math.max(1, Math.round(doc.width * scale));
  const trimH = Math.max(1, Math.round(doc.height * scale));
  const bleedPx = options.bleedMm > 0 ? Math.round((options.bleedMm / 25.4) * options.dpi) : 0;
  return {
    scale,
    trimW,
    trimH,
    bleedPx,
    totalW: trimW + bleedPx * 2,
    totalH: trimH + bleedPx * 2,
    physicalWidthMm: Number((physWidthIn * 25.4).toFixed(1)),
    physicalHeightMm: Number((physHeightIn * 25.4).toFixed(1)),
    physWidthIn,
    physHeightIn,
  };
}

export async function exportPrintArtifact(
  doc: CollageDocument,
  options: ExportOptions,
): Promise<ExportResult> {
  const dims = computeExportDimensions(doc, options);
  const slugText = options.includeSlugInfo
    ? `${doc.name} • ${dims.physicalWidthMm}×${dims.physicalHeightMm} mm • ${options.dpi} DPI • Bleed ${options.bleedMm} mm`
    : undefined;

  if (options.format === 'pdf') {
    // Render crisp high-resolution raster artwork (bleed included, crop marks drawn as true PDF vectors!)
    const rasterCanvas = document.createElement('canvas');
    await renderCollageToCanvas(rasterCanvas, doc, {
      scale: dims.scale,
      maxPhotoProcessDim: 0, // Full original resolution!
      bleedPx: dims.bleedPx,
      drawCropMarks: false,
      drawPlaceholders: false,
    });

    const pngBytes = await canvasToUint8Array(rasterCanvas, 'image/png');
    const pdfDoc = await PDFDocument.create();
    pdfDoc.setTitle(doc.name);
    pdfDoc.setCreator('LuminaCollage Studio (macOS Apple Silicon)');

    const trimWpt = dims.physWidthIn * 72;
    const trimHpt = dims.physHeightIn * 72;
    const bleedPt = (options.bleedMm / 25.4) * 72;
    const markMarginPt = options.includeCropMarks ? Math.max(24, bleedPt + 16) : bleedPt;

    const pageW = trimWpt + markMarginPt * 2;
    const pageH = trimHpt + markMarginPt * 2;
    const page = pdfDoc.addPage([pageW, pageH]);

    // Set PDF TrimBox and BleedBox for commercial print RIP software
    const trimX = markMarginPt;
    const trimY = markMarginPt;
    page.setTrimBox(trimX, trimY, trimWpt, trimHpt);
    page.setBleedBox(trimX - bleedPt, trimY - bleedPt, trimWpt + bleedPt * 2, trimHpt + bleedPt * 2);

    const embeddedImg = await pdfDoc.embedPng(pngBytes);
    page.drawImage(embeddedImg, {
      x: trimX - bleedPt,
      y: trimY - bleedPt,
      width: trimWpt + bleedPt * 2,
      height: trimHpt + bleedPt * 2,
    });

    // Draw razor-sharp vector crop marks outside the trim box
    if (options.includeCropMarks) {
      const offset = Math.max(6, bleedPt + 3);
      const len = 14;
      const stroke = { thickness: 0.5, color: rgb(0.08, 0.08, 0.08) };
      const corners = [
        { x: trimX, y: trimY, dx: -1, dy: -1 },
        { x: trimX + trimWpt, y: trimY, dx: 1, dy: -1 },
        { x: trimX, y: trimY + trimHpt, dx: -1, dy: 1 },
        { x: trimX + trimWpt, y: trimY + trimHpt, dx: 1, dy: 1 },
      ];
      for (const c of corners) {
        page.drawLine({
          start: { x: c.x + c.dx * offset, y: c.y },
          end: { x: c.x + c.dx * (offset + len), y: c.y },
          ...stroke,
        });
        page.drawLine({
          start: { x: c.x, y: c.y + c.dy * offset },
          end: { x: c.x, y: c.y + c.dy * (offset + len) },
          ...stroke,
        });
      }

      if (slugText) {
        const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
        page.drawText(slugText, {
          x: trimX,
          y: Math.max(6, trimY - offset - 8),
          size: 6.5,
          font,
          color: rgb(0.28, 0.28, 0.3),
        });
      }
    }

    const pdfBytes = await pdfDoc.save();
    return {
      bytes: pdfBytes,
      widthPx: dims.totalW,
      heightPx: dims.totalH,
      physicalWidthMm: dims.physicalWidthMm,
      physicalHeightMm: dims.physicalHeightMm,
      dpi: options.dpi,
      format: 'pdf',
      filename: options.filename.endsWith('.pdf') ? options.filename : `${options.filename}.pdf`,
    };
  }

  // PNG or JPEG export
  const exportCanvas = document.createElement('canvas');
  const effectiveBleed =
    options.includeCropMarks && dims.bleedPx < 28 ? Math.max(28, dims.bleedPx) : dims.bleedPx;

  await renderCollageToCanvas(exportCanvas, doc, {
    scale: dims.scale,
    maxPhotoProcessDim: 0, // Full original resolution!
    bleedPx: effectiveBleed,
    drawCropMarks: options.includeCropMarks,
    drawPlaceholders: false,
    slugText,
  });

  if (options.format === 'png') {
    const rawPng = await canvasToUint8Array(exportCanvas, 'image/png');
    const dpiPng = injectPngDpi(rawPng, options.dpi);
    return {
      bytes: dpiPng,
      widthPx: exportCanvas.width,
      heightPx: exportCanvas.height,
      physicalWidthMm: dims.physicalWidthMm,
      physicalHeightMm: dims.physicalHeightMm,
      dpi: options.dpi,
      format: 'png',
      filename: options.filename.endsWith('.png') ? options.filename : `${options.filename}.png`,
    };
  } else {
    const rawJpg = await canvasToUint8Array(exportCanvas, 'image/jpeg', options.jpegQuality);
    const dpiJpg = injectJpegDpi(rawJpg, options.dpi);
    return {
      bytes: dpiJpg,
      widthPx: exportCanvas.width,
      heightPx: exportCanvas.height,
      physicalWidthMm: dims.physicalWidthMm,
      physicalHeightMm: dims.physicalHeightMm,
      dpi: options.dpi,
      format: 'jpeg',
      filename:
        options.filename.endsWith('.jpg') || options.filename.endsWith('.jpeg')
          ? options.filename
          : `${options.filename}.jpg`,
    };
  }
}

export async function saveExportedBytes(result: ExportResult): Promise<{ canceled: boolean; filePath?: string }> {
  if (window.luminaDesktop) {
    return window.luminaDesktop.saveExportFile({
      defaultName: result.filename,
      format: result.format,
      bytes: result.bytes,
    });
  }

  const mimeMap = {
    png: 'image/png',
    jpeg: 'image/jpeg',
    pdf: 'application/pdf',
  };
  const copy = new Uint8Array(result.bytes.byteLength);
  copy.set(result.bytes);
  const blob = new Blob([copy.buffer], { type: mimeMap[result.format] });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = result.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { canceled: false, filePath: result.filename };
}
