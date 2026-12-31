import {
  CollageDocument,
  CollageLayer,
  ImportedTemplateDraft,
  OverlayImageLayer,
  SlotLayer,
  TextLayer,
} from '../types/collage';

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function buildDocumentFromImportDraft(
  draft: ImportedTemplateDraft,
  meta?: { name?: string; category?: string; description?: string },
): CollageDocument {
  const now = new Date().toISOString();
  let slotIndex = 0;

  const layers: CollageLayer[] = [];

  for (const candidate of draft.layers) {
    if (candidate.role === 'ignore') continue;

    if (candidate.role === 'slot') {
      slotIndex++;
      const slotLayer: SlotLayer = {
        id: uid('slot'),
        type: 'slot',
        name: candidate.name || `Slot Foto ${slotIndex}`,
        x: Math.round(candidate.x),
        y: Math.round(candidate.y),
        width: Math.max(24, Math.round(candidate.width)),
        height: Math.max(24, Math.round(candidate.height)),
        rotation: 0,
        opacity: candidate.opacity,
        visible: candidate.visible,
        locked: false,
        blendMode: candidate.blendMode,
        shape: 'rect',
        borderRadius: 0,
        borderWidth: 0,
        borderColor: '#FFFFFF',
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        shadowOpacity: 0,
        placeholderColor: '#2A2B30',
        placeholderLabel: `Foto ${slotIndex}`,
        maskDataUrl: candidate.maskDataUrl,
        originalImageDataUrl: candidate.previewDataUrl,
        sourceMeta: {
          origin: draft.sourceFormat,
          originalLayerName: candidate.name,
          hasMask: Boolean(candidate.maskDataUrl),
        },
      };
      layers.push(slotLayer);
    } else if (candidate.role === 'text') {
      const textLayer: TextLayer = {
        id: uid('text'),
        type: 'text',
        name: candidate.name || 'Layer Teks',
        x: Math.round(candidate.x),
        y: Math.round(candidate.y),
        width: Math.max(60, Math.round(candidate.width)),
        height: Math.max(30, Math.round(candidate.height)),
        rotation: 0,
        opacity: candidate.opacity,
        visible: candidate.visible,
        locked: false,
        blendMode: candidate.blendMode,
        text: candidate.textContent || candidate.name || 'Teks Baru',
        fontFamily: candidate.textStyle?.fontFamily || 'Inter, -apple-system, sans-serif',
        fontSize: candidate.textStyle?.fontSize || Math.max(24, Math.round(draft.height * 0.035)),
        fontWeight: 600,
        fontStyle: 'normal',
        color: candidate.textStyle?.color || '#111114',
        align: 'center',
        letterSpacing: 0,
        lineHeight: 1.2,
        backgroundColor: 'transparent',
        backgroundPadding: 0,
        shadowBlur: 0,
        shadowColor: 'rgba(0,0,0,0.35)',
        sourceMeta: {
          origin: draft.sourceFormat,
          originalLayerName: candidate.name,
        },
      };
      layers.push(textLayer);
    } else if (candidate.role === 'image' && candidate.previewDataUrl) {
      const imageLayer: OverlayImageLayer = {
        id: uid('img'),
        type: 'image',
        name: candidate.name || 'Overlay Grafis',
        x: Math.round(candidate.x),
        y: Math.round(candidate.y),
        width: Math.max(10, Math.round(candidate.width)),
        height: Math.max(10, Math.round(candidate.height)),
        rotation: 0,
        opacity: candidate.opacity,
        visible: candidate.visible,
        locked: false,
        blendMode: candidate.blendMode,
        src: candidate.previewDataUrl,
        borderRadius: 0,
        fit: 'fill',
        sourceMeta: {
          origin: draft.sourceFormat,
          originalLayerName: candidate.name,
        },
      };
      layers.push(imageLayer);
    }
  }

  return {
    id: uid('doc'),
    name: meta?.name?.trim() || draft.sourceName || 'Template Impor',
    category: meta?.category || 'PSD / PDF Import',
    description:
      meta?.description ||
      `Diimpor dari file ${draft.sourceFormat.toUpperCase()} (${draft.width}×${draft.height}px @ ${draft.dpi} DPI)`,
    width: draft.width,
    height: draft.height,
    dpi: draft.dpi,
    bleedMm: 3,
    showCropMarks: false,
    backgroundColor: draft.backgroundColor || '#FFFFFF',
    layers,
    sourceFormat: draft.sourceFormat,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Converts an OverlayImageLayer into an editable SlotLayer (or restores a SlotLayer back to OverlayImageLayer).
 */
export function convertLayerBetweenSlotAndImage(layer: CollageLayer): CollageLayer {
  if (layer.type === 'image') {
    const slot: SlotLayer = {
      id: layer.id,
      type: 'slot',
      name: layer.name,
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      rotation: layer.rotation,
      opacity: layer.opacity,
      visible: layer.visible,
      locked: layer.locked,
      blendMode: layer.blendMode,
      shape: layer.borderRadius > 0 ? 'rounded' : 'rect',
      borderRadius: layer.borderRadius,
      borderWidth: 0,
      borderColor: '#FFFFFF',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      shadowOpacity: 0,
      placeholderColor: '#2A2B30',
      placeholderLabel: layer.name,
      originalImageDataUrl: layer.src,
      sourceMeta: layer.sourceMeta,
    };
    return slot;
  }

  if (layer.type === 'slot' && layer.originalImageDataUrl) {
    const img: OverlayImageLayer = {
      id: layer.id,
      type: 'image',
      name: layer.name,
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      rotation: layer.rotation,
      opacity: layer.opacity,
      visible: layer.visible,
      locked: layer.locked,
      blendMode: layer.blendMode,
      src: layer.originalImageDataUrl,
      borderRadius: layer.borderRadius,
      fit: 'fill',
      sourceMeta: layer.sourceMeta,
    };
    return img;
  }

  return layer;
}
