import { describe, expect, it } from 'vitest';
import { detectTransparentCutouts } from '../cutoutDetector';
import { processImageDataInPlace } from '../photoProcessor';
import { computeExportDimensions, injectJpegDpi, injectPngDpi } from '../exportEngine';
import { parsePresetPack, serializePresetPack } from '../../services/presetStorage';
import { BUILT_IN_PRESETS } from '../../data/builtInPresets';
import { DEFAULT_PHOTO_ADJUSTMENTS } from '../../types/collage';

describe('LuminaCollage Core Engines', () => {
  it('detects transparent cutout windows inside an overlay frame', () => {
    const w = 200;
    const h = 300;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // Fill opaque frame
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 240;
      rgba[i * 4 + 1] = 240;
      rgba[i * 4 + 2] = 240;
      rgba[i * 4 + 3] = 255;
    }
    // Cut two rectangular photo holes
    const holes = [
      { x: 20, y: 20, w: 160, h: 110 },
      { x: 20, y: 150, w: 160, h: 110 },
    ];
    for (const hole of holes) {
      for (let y = hole.y; y < hole.y + hole.h; y++) {
        for (let x = hole.x; x < hole.x + hole.w; x++) {
          rgba[(y * w + x) * 4 + 3] = 0;
        }
      }
    }

    const detected = detectTransparentCutouts(rgba, w, h);
    expect(detected.length).toBe(2);
    expect(detected[0].y).toBeLessThan(detected[1].y);
    expect(detected[0].width).toBeGreaterThanOrEqual(156);
    expect(detected[0].height).toBeGreaterThanOrEqual(106);
  });

  it('processes pixel exposure, warmth, and monochrome saturation accurately', () => {
    const rgba = new Uint8ClampedArray([100, 120, 140, 255, 80, 90, 100, 255]);
    processImageDataInPlace(rgba, 2, 1, {
      ...DEFAULT_PHOTO_ADJUSTMENTS,
      exposure: 30,
      saturation: -100,
    });
    // Monochrome => R == G == B, and brighter than original luminance
    expect(rgba[0]).toBe(rgba[1]);
    expect(rgba[1]).toBe(rgba[2]);
    expect(rgba[0]).toBeGreaterThan(120);
  });

  it('injects exact 300 DPI pHYs chunk into PNG bytes and JFIF DPI into JPEG bytes', () => {
    // Minimal 40-byte fake PNG with signature + 25-byte IHDR + 7 tail bytes
    const fakePng = new Uint8Array(40);
    fakePng.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const outPng = injectPngDpi(fakePng, 300);
    expect(outPng.length).toBe(fakePng.length + 21);
    // Check "pHYs" marker at byte 37..40
    expect(String.fromCharCode(outPng[37], outPng[38], outPng[39], outPng[40])).toBe('pHYs');
    const view = new DataView(outPng.buffer);
    const ppm = view.getUint32(41, false);
    expect(ppm).toBe(Math.round(300 / 0.0254)); // 11811 px/m

    // Minimal fake JPEG header with APP0 JFIF
    const fakeJpg = new Uint8Array(24);
    fakeJpg.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00], 0);
    const outJpg = injectJpegDpi(fakeJpg, 300);
    expect(outJpg[13]).toBe(1); // inches
    expect((outJpg[14] << 8) | outJpg[15]).toBe(300);
    expect((outJpg[16] << 8) | outJpg[17]).toBe(300);
  });

  it('computes 300 DPI export dimensions with bleed accurately', () => {
    const doc = BUILT_IN_PRESETS[0].document; // 4R: 1200x1800 @ 300 DPI
    const dims = computeExportDimensions(doc, {
      format: 'pdf',
      dpi: 300,
      jpegQuality: 0.95,
      bleedMm: 3,
      includeCropMarks: true,
      includeSlugInfo: true,
      filename: 'test-4r',
    });
    expect(dims.trimW).toBe(1200);
    expect(dims.trimH).toBe(1800);
    expect(dims.bleedPx).toBe(Math.round((3 / 25.4) * 300)); // 35 px per side
    expect(dims.totalW).toBe(1200 + dims.bleedPx * 2);
    expect(dims.physicalWidthMm).toBeCloseTo(101.6, 1);
    expect(dims.physicalHeightMm).toBeCloseTo(152.4, 1);
  });

  it('serializes and parses .lcollage.json preset packs cleanly', () => {
    const json = serializePresetPack([BUILT_IN_PRESETS[0], BUILT_IN_PRESETS[1]]);
    const restored = parsePresetPack(json);
    expect(restored.length).toBe(2);
    expect(restored[0].name).toBe(BUILT_IN_PRESETS[0].name);
    expect(restored[0].builtIn).toBe(false);
    expect(restored[1].document.layers.length).toBe(BUILT_IN_PRESETS[1].document.layers.length);
  });
});
