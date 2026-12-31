import { writePsd } from 'ag-psd';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

function makeSolidCanvas(w: number, h: number, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  return c;
}

function makeFrameOverlayCanvas(
  w: number,
  h: number,
  cutouts: { x: number; y: number; w: number; h: number }[],
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Warm cream studio frame background
  ctx.fillStyle = '#F7F4EE';
  ctx.fillRect(0, 0, w, h);

  // Subtle gold decorative outer hairline
  ctx.strokeStyle = '#C4A676';
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, w - 56, h - 56);

  // Punch transparent cutout windows and draw crisp gold frame borders around them
  for (const r of cutouts) {
    ctx.clearRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = '#B89862';
    ctx.lineWidth = 5;
    ctx.strokeRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
  }

  // Printed footer caption baked into overlay
  ctx.fillStyle = '#312B24';
  ctx.font = '600 40px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('LUMINA STUDIO EDITION', w / 2, h - 148);

  ctx.fillStyle = '#7A6E5F';
  ctx.font = '500 22px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
  ctx.fillText('4R PHOTOBOOTH TEMPLATE  •  300 DPI PSD', w / 2, h - 98);

  return c;
}

/**
 * Generates a genuine multi-layer Adobe Photoshop (.psd) binary buffer in memory
 * containing named photo slot layers + a transparent cutout gold frame overlay.
 */
export function buildSamplePsdBytes(): { name: string; bytes: Uint8Array } {
  const width = 1200;
  const height = 1800;

  const cutouts = [
    { x: 72, y: 88, w: 1056, h: 808 },
    { x: 72, y: 940, w: 504, h: 572 },
    { x: 624, y: 940, w: 504, h: 572 },
  ];

  const psdBuffer = writePsd({
    width,
    height,
    channels: 4,
    bitsPerChannel: 8,
    colorMode: 3,
    imageResources: {
      resolutionInfo: {
        horizontalResolution: 300,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: 300,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
    },
    children: [
      {
        name: 'Background',
        left: 0,
        top: 0,
        right: width,
        bottom: height,
        canvas: makeSolidCanvas(width, height, '#F8F5F0'),
      },
      {
        name: 'Foto 1 - Utama',
        left: cutouts[0].x,
        top: cutouts[0].y,
        right: cutouts[0].x + cutouts[0].w,
        bottom: cutouts[0].y + cutouts[0].h,
        canvas: makeSolidCanvas(cutouts[0].w, cutouts[0].h, '#D6D8DE'),
      },
      {
        name: 'Foto 2 - Kiri',
        left: cutouts[1].x,
        top: cutouts[1].y,
        right: cutouts[1].x + cutouts[1].w,
        bottom: cutouts[1].y + cutouts[1].h,
        canvas: makeSolidCanvas(cutouts[1].w, cutouts[1].h, '#CED2DA'),
      },
      {
        name: 'Foto 3 - Kanan',
        left: cutouts[2].x,
        top: cutouts[2].y,
        right: cutouts[2].x + cutouts[2].w,
        bottom: cutouts[2].y + cutouts[2].h,
        canvas: makeSolidCanvas(cutouts[2].w, cutouts[2].h, '#CED2DA'),
      },
      {
        name: 'Frame Gold Accent',
        left: 0,
        top: 0,
        right: width,
        bottom: height,
        canvas: makeFrameOverlayCanvas(width, height, cutouts),
      },
    ],
  });

  return {
    name: 'Studio-Wedding-4R-3Slot.psd',
    bytes: new Uint8Array(psdBuffer),
  };
}

/**
 * Generates a genuine 5R vector print collage PDF (.pdf) binary buffer in memory
 * with 4 rectangular frame slots and editorial typography.
 */
export async function buildSamplePdfBytes(): Promise<{ name: string; bytes: Uint8Array }> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([360, 504]); // 5 × 7 in @ 72pt/in
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

  page.drawRectangle({
    x: 0,
    y: 0,
    width: 360,
    height: 504,
    color: rgb(0.97, 0.96, 0.94),
  });

  page.drawRectangle({
    x: 12,
    y: 12,
    width: 336,
    height: 480,
    borderColor: rgb(0.75, 0.72, 0.66),
    borderWidth: 1,
  });

  const slots = [
    { x: 24, y: 274, w: 150, h: 196 },
    { x: 186, y: 274, w: 150, h: 196 },
    { x: 24, y: 84, w: 150, h: 178 },
    { x: 186, y: 84, w: 150, h: 178 },
  ];

  for (const s of slots) {
    page.drawRectangle({
      x: s.x,
      y: s.y,
      width: s.w,
      height: s.h,
      color: rgb(0.86, 0.87, 0.89),
      borderColor: rgb(0.78, 0.78, 0.8),
      borderWidth: 0.75,
    });
  }

  page.drawText('EDITORIAL ARCHIVE 2026', {
    x: 84,
    y: 44,
    size: 13,
    font: fontBold,
    color: rgb(0.16, 0.16, 0.18),
  });

  page.drawText('LUMINA PRINT COLLECTION  •  5R STUDIO EDITION', {
    x: 80,
    y: 26,
    size: 7.5,
    font: fontReg,
    color: rgb(0.45, 0.44, 0.42),
  });

  const bytes = await pdfDoc.save();
  return {
    name: 'Editorial-Grid-5R-4Slot.pdf',
    bytes: new Uint8Array(bytes),
  };
}
