import { DEFAULT_PHOTO_ADJUSTMENTS, PhotoAdjustments } from '../types/collage';

export interface PhotoFilterPreset {
  id: string;
  name: string;
  accent: string;
  adjustments: Partial<PhotoAdjustments>;
}

export const PHOTO_FILTER_PRESETS: PhotoFilterPreset[] = [
  {
    id: 'original',
    name: 'Original',
    accent: '#8E8E93',
    adjustments: { ...DEFAULT_PHOTO_ADJUSTMENTS },
  },
  {
    id: 'vivid-studio',
    name: 'Vivid Studio',
    accent: '#0A84FF',
    adjustments: {
      exposure: 6,
      contrast: 16,
      highlights: -10,
      shadows: 14,
      vibrance: 28,
      saturation: 8,
      clarity: 18,
      sharpen: 15,
    },
  },
  {
    id: 'warm-film',
    name: 'Kodak Warm',
    accent: '#E09F3E',
    adjustments: {
      exposure: 4,
      contrast: 12,
      highlights: -14,
      shadows: 16,
      temperature: 22,
      tint: 6,
      vibrance: 12,
      saturation: -4,
      fade: 16,
      grain: 18,
      splitHighlightHue: 42,
      splitHighlightSat: 16,
      splitShadowHue: 205,
      splitShadowSat: 10,
    },
  },
  {
    id: 'fuji-classic',
    name: 'Fuji Chrome',
    accent: '#2A9D8F',
    adjustments: {
      contrast: 22,
      highlights: -18,
      shadows: -8,
      blacks: -12,
      temperature: -6,
      tint: -8,
      vibrance: 14,
      saturation: -12,
      clarity: 20,
      splitHighlightHue: 52,
      splitHighlightSat: 10,
      splitShadowHue: 192,
      splitShadowSat: 18,
    },
  },
  {
    id: 'portrait-soft',
    name: 'Portrait Soft',
    accent: '#D4A373',
    adjustments: {
      exposure: 10,
      contrast: -6,
      highlights: -16,
      shadows: 24,
      temperature: 10,
      tint: 4,
      vibrance: 10,
      clarity: -10,
      fade: 10,
      vignette: 12,
    },
  },
  {
    id: 'moody-matte',
    name: 'Moody Matte',
    accent: '#6C757D',
    adjustments: {
      exposure: -8,
      contrast: 18,
      highlights: -26,
      shadows: 18,
      blacks: -14,
      temperature: -8,
      saturation: -24,
      fade: 26,
      vignette: 32,
      grain: 16,
    },
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    accent: '#F4A261',
    adjustments: {
      exposure: 8,
      contrast: 10,
      highlights: -10,
      shadows: 20,
      temperature: 34,
      tint: 8,
      vibrance: 24,
      vignette: 16,
      splitHighlightHue: 36,
      splitHighlightSat: 24,
    },
  },
  {
    id: 'teal-amber',
    name: 'Cinema Teal',
    accent: '#1D7874',
    adjustments: {
      contrast: 24,
      highlights: -14,
      shadows: 8,
      temperature: 8,
      vibrance: 18,
      clarity: 22,
      splitHighlightHue: 35,
      splitHighlightSat: 26,
      splitShadowHue: 196,
      splitShadowSat: 32,
      vignette: 22,
    },
  },
  {
    id: 'bw-leica',
    name: 'Monochrome Pro',
    accent: '#E5E5EA',
    adjustments: {
      exposure: 4,
      contrast: 36,
      highlights: -12,
      shadows: 14,
      whites: 14,
      blacks: -18,
      saturation: -100,
      clarity: 28,
      sharpen: 22,
      grain: 14,
      vignette: 20,
    },
  },
  {
    id: 'bw-soft',
    name: 'Silver Matte',
    accent: '#AEAEB2',
    adjustments: {
      exposure: 6,
      contrast: 14,
      highlights: -20,
      shadows: 22,
      saturation: -100,
      fade: 28,
      grain: 22,
    },
  },
];

export function applyFilterPreset(presetId: string): PhotoAdjustments {
  const found = PHOTO_FILTER_PRESETS.find((p) => p.id === presetId);
  if (!found) return { ...DEFAULT_PHOTO_ADJUSTMENTS };
  return {
    ...DEFAULT_PHOTO_ADJUSTMENTS,
    ...found.adjustments,
    filterPresetId: found.id,
  };
}
