import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { writePsdBuffer } from 'ag-psd';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

function createSolidRgba(width, height, r, g, b, a = 255) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const off = i * 4;
    data[off] = r;
    data[off + 1] = g;
    data[off + 2] = b;
    data[off + 3] = a;
  }
  return { width, height, data };
}

function createFrameOverlayRgba(width, height, cutouts, bgColor, borderColor) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const off = (y * width + x) * 4;
      let insideCutout = false;
      let onBorder = false;

      for (const c of cutouts) {
        if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) {
          insideCutout = true;
          break;
        }
        const pad = 6;
        if (x >= c.x - pad && x < c.x + c.w + pad && y >= c.y - pad && y < c.y + c.h + pad) {
          onBorder = true;
        }
      }

      if (insideCutout) {
        data[off] = 0;
        data[off + 1] = 0;
        data[off + 2] = 0;
        data[off + 3] = 0;
      } else if (onBorder) {
        data[off] = borderColor[0];
        data[off + 1] = borderColor[1];
        data[off + 2] = borderColor[2];
        data[off + 3] = 255;
      } else {
        data[off] = bgColor[0];
        data[off + 1] = bgColor[1];
        data[off + 2] = bgColor[2];
        data[off + 3] = 255;
      }
    }
  }
  return { width, height, data };
}

async function generateSamplePsd(outputDirs) {
  // 4R Photobooth Studio Template (1200 x 1800 @ 300 DPI)
  const width = 1200;
  const height = 1800;

  const psd = {
    width,
    height,
    channels: 4,
    bitsPerChannel: 8,
    colorMode: 3, // RGB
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
        imageData: createSolidRgba(width, height, 248, 245, 240, 255),
      },
      {
        name: 'Foto 1 - Utama',
        left: 72,
        top: 90,
        right: 1128,
        bottom: 900,
        imageData: createSolidRgba(1056, 810, 214, 216, 222, 255),
      },
      {
        name: 'Foto 2 - Kiri',
        left: 72,
        top: 948,
        right: 576,
        bottom: 1520,
        imageData: createSolidRgba(504, 572, 206, 210, 218, 255),
      },
      {
        name: 'Foto 3 - Kanan',
        left: 624,
        top: 948,
        right: 1128,
        bottom: 1520,
        imageData: createSolidRgba(504, 572, 206, 210, 218, 255),
      },
      {
        name: 'Frame Gold Accent',
        left: 0,
        top: 0,
        right: width,
        bottom: height,
        imageData: createFrameOverlayRgba(
          width,
          height,
          [
            { x: 72, y: 90, w: 1056, h: 810 },
            { x: 72, y: 948, w: 504, h: 572 },
            { x: 624, y: 948, w: 504, h: 572 },
          ],
          [247, 244, 238],
          [184, 152, 98],
        ),
      },
    ],
  };

  const buffer = writePsdBuffer(psd);
  for (const dir of outputDirs) {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'Studio-Wedding-4R-3Slot.psd'), buffer);
  }
  console.log('Generated Studio-Wedding-4R-3Slot.psd (' + buffer.length + ' bytes)');
}

async function generateSamplePdf(outputDirs) {
  // 5R Print Collage Template (5 x 7 in = 360 x 504 pt)
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([360, 504]);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Cream editorial paper background
  page.drawRectangle({
    x: 0,
    y: 0,
    width: 360,
    height: 504,
    color: rgb(0.97, 0.96, 0.94),
  });

  // Subtle decorative border
  page.drawRectangle({
    x: 12,
    y: 12,
    width: 336,
    height: 480,
    borderColor: rgb(0.75, 0.72, 0.66),
    borderWidth: 1,
  });

  // 4 Photo slot vector rectangles (PDF coordinate origin is bottom-left)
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
    font,
    color: rgb(0.16, 0.16, 0.18),
  });

  page.drawText('LUMINA PRINT COLLECTION  •  5R STUDIO EDITION', {
    x: 80,
    y: 26,
    size: 7.5,
    font: regular,
    color: rgb(0.45, 0.44, 0.42),
  });

  const pdfBytes = await pdfDoc.save();
  for (const dir of outputDirs) {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'Editorial-Grid-5R-4Slot.pdf'), pdfBytes);
  }
  console.log('Generated Editorial-Grid-5R-4Slot.pdf (' + pdfBytes.length + ' bytes)');
}

const dirs = [
  path.resolve(process.cwd(), 'sample-templates'),
  path.resolve(process.cwd(), 'public/demo-templates'),
];

await generateSamplePsd(dirs);
await generateSamplePdf(dirs);
