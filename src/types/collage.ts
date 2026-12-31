export type BlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'soft-light';

export type SlotShape = 'rect' | 'rounded' | 'circle' | 'arch' | 'pill' | 'hexagon';

export interface PhotoAdjustments {
  filterPresetId: string;
  exposure: number; // -100 to 100
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  highlights: number; // -100 to 100
  shadows: number; // -100 to 100
  whites: number; // -100 to 100
  blacks: number; // -100 to 100
  temperature: number; // -100 to 100
  tint: number; // -100 to 100
  vibrance: number; // -100 to 100
  saturation: number; // -100 to 100
  hue: number; // -180 to 180
  clarity: number; // -100 to 100
  sharpen: number; // 0 to 100
  blur: number; // 0 to 20
  vignette: number; // -100 to 100
  grain: number; // 0 to 100
  fade: number; // 0 to 100
  splitHighlightHue: number; // 0 to 360
  splitHighlightSat: number; // 0 to 100
  splitShadowHue: number; // 0 to 360
  splitShadowSat: number; // 0 to 100
}

export interface PhotoTransform {
  scale: number; // 0.2 to 5
  offsetX: number; // -100 to 100 (% of slot width)
  offsetY: number; // -100 to 100 (% of slot height)
  rotation: number; // -180 to 180 deg
  flipX: boolean;
  flipY: boolean;
  fit: 'cover' | 'contain';
}

export interface SlotPhoto {
  assetId: string;
  src: string;
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  transform: PhotoTransform;
  adjustments: PhotoAdjustments;
}

export interface MediaAsset {
  id: string;
  name: string;
  src: string;
  thumbnailSrc: string;
  naturalWidth: number;
  naturalHeight: number;
  addedAt: number;
}

export interface LayerBase {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number; // 0 to 1
  visible: boolean;
  locked: boolean;
  blendMode: BlendMode;
  sourceMeta?: {
    origin: 'psd' | 'pdf' | 'manual' | 'builtin';
    originalLayerName?: string;
    hasMask?: boolean;
  };
}

export interface SlotLayer extends LayerBase {
  type: 'slot';
  shape: SlotShape;
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowOpacity: number;
  placeholderColor: string;
  placeholderLabel: string;
  maskDataUrl?: string;
  originalImageDataUrl?: string;
  photo?: SlotPhoto;
}

export interface OverlayImageLayer extends LayerBase {
  type: 'image';
  src: string;
  borderRadius: number;
  fit: 'fill' | 'contain' | 'cover';
}

export interface TextLayer extends LayerBase {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
  color: string;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  backgroundColor: string;
  backgroundPadding: number;
  shadowBlur: number;
  shadowColor: string;
}

export type CollageLayer = SlotLayer | OverlayImageLayer | TextLayer;

export interface BackgroundGradient {
  enabled: boolean;
  color1: string;
  color2: string;
  angle: number;
}

export interface CollageDocument {
  id: string;
  name: string;
  category: string;
  description: string;
  width: number;
  height: number;
  dpi: number;
  bleedMm: number;
  showCropMarks: boolean;
  backgroundColor: string;
  backgroundGradient?: BackgroundGradient;
  layers: CollageLayer[];
  sourceFormat: 'builtin' | 'psd' | 'pdf' | 'custom';
  createdAt: string;
  updatedAt: string;
}

export interface TemplatePreset {
  id: string;
  name: string;
  category: string;
  description: string;
  builtIn: boolean;
  sourceFormat: 'builtin' | 'psd' | 'pdf' | 'custom';
  thumbnailDataUrl: string;
  slotCount: number;
  width: number;
  height: number;
  dpi: number;
  document: CollageDocument;
  createdAt: string;
  updatedAt: string;
}

export type ImportLayerRole = 'slot' | 'image' | 'text' | 'ignore';

export interface ImportedCandidateLayer {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  visible: boolean;
  blendMode: BlendMode;
  suggestedRole: ImportLayerRole;
  role: ImportLayerRole;
  reason: string;
  previewDataUrl?: string;
  maskDataUrl?: string;
  textContent?: string;
  textStyle?: Partial<TextLayer>;
}

export interface ImportedTemplateDraft {
  sourceName: string;
  sourceFormat: 'psd' | 'pdf';
  width: number;
  height: number;
  dpi: number;
  pageCount?: number;
  selectedPage?: number;
  backgroundColor: string;
  compositePreviewUrl?: string;
  layers: ImportedCandidateLayer[];
}

export interface ExportOptions {
  format: 'png' | 'jpeg' | 'pdf';
  dpi: number;
  jpegQuality: number; // 0.6 to 1.0
  bleedMm: number;
  includeCropMarks: boolean;
  includeSlugInfo: boolean;
  filename: string;
}

export interface HistogramData {
  r: number[];
  g: number[];
  b: number[];
  l: number[];
}

export const DEFAULT_PHOTO_ADJUSTMENTS: PhotoAdjustments = {
  filterPresetId: 'original',
  exposure: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  temperature: 0,
  tint: 0,
  vibrance: 0,
  saturation: 0,
  hue: 0,
  clarity: 0,
  sharpen: 0,
  blur: 0,
  vignette: 0,
  grain: 0,
  fade: 0,
  splitHighlightHue: 40,
  splitHighlightSat: 0,
  splitShadowHue: 215,
  splitShadowSat: 0,
};

export const DEFAULT_PHOTO_TRANSFORM: PhotoTransform = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
  flipX: false,
  flipY: false,
  fit: 'cover',
};

export const PRESET_CATEGORIES = [
  'Semua',
  'Koleksi Utama',
  'Koleksi 1A',
  'Koleksi 1B',
  'Anggi Pratama',
  'Blue Luxury',
  'Green Editorial',
  'Jakarta Series',
  'Luxury Blue',
  'Red Luxury',
  'Wedding',
  'Photobooth',
  'Album',
  'Polaroid',
  'Editorial',
  'Social',
  'PSD / PDF Import',
  'Custom',
] as const;

export const CANVAS_SIZE_PRESETS = [
  { id: '4r', label: '4R (4 × 6 in)', widthIn: 4, heightIn: 6 },
  { id: '5r', label: '5R (5 × 7 in)', widthIn: 5, heightIn: 7 },
  { id: 'strip-2x6', label: 'Photobooth Strip (2 × 6 in)', widthIn: 2, heightIn: 6 },
  { id: 'a4-portrait', label: 'A4 Portrait (210 × 297 mm)', widthIn: 210 / 25.4, heightIn: 297 / 25.4 },
  { id: 'a4-landscape', label: 'A4 Landscape (297 × 210 mm)', widthIn: 297 / 25.4, heightIn: 210 / 25.4 },
  { id: 'a3-portrait', label: 'A3 Portrait (297 × 420 mm)', widthIn: 297 / 25.4, heightIn: 420 / 25.4 },
  { id: 'square-8x8', label: 'Album Square (8 × 8 in)', widthIn: 8, heightIn: 8 },
  { id: 'story-9x16', label: 'Story 9:16 (1080 × 1920 @72)', widthIn: 1080 / 300, heightIn: 1920 / 300 },
] as const;

export interface DesktopBridge {
  getAppInfo: () => Promise<{
    isElectron: boolean;
    platform: string;
    arch: string;
    presetsDir: string;
    version: string;
  }>;
  listPresets: () => Promise<TemplatePreset[]>;
  savePreset: (preset: TemplatePreset) => Promise<{ ok: boolean; filePath: string }>;
  deletePreset: (presetId: string) => Promise<{ ok: boolean }>;
  openPresetsFolder: () => Promise<{ ok: boolean }>;
  exportPresetPack: (payload: {
    defaultName: string;
    content: string;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  importPresetPack: () => Promise<{ canceled: boolean; content?: string; filePath?: string }>;
  openTemplateDialog: () => Promise<{
    canceled: boolean;
    name?: string;
    filePath?: string;
    bytes?: Uint8Array;
  }>;
  saveExportFile: (payload: {
    defaultName: string;
    format: 'png' | 'jpeg' | 'pdf';
    bytes: Uint8Array;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  onMenuAction: (callback: (action: string) => void) => () => void;
}

declare global {
  interface Window {
    luminaDesktop?: DesktopBridge;
  }
}
