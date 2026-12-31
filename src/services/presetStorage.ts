import { CollageDocument, TemplatePreset } from '../types/collage';
import { BUILT_IN_PRESETS } from '../data/builtInPresets';
import { generatePresetThumbnail } from '../engine/canvasRenderer';
import { uid } from '../engine/templateConverter';

const DB_NAME = 'LuminaCollageStudioDB';
const DB_VERSION = 1;
const STORE_NAME = 'user_presets';

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbListPresets(): Promise<TemplatePreset[]> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as TemplatePreset[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbSavePreset(preset: TemplatePreset): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(preset);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDeletePreset(presetId: string): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(presetId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Strips assigned slot photos when saving a clean reusable template preset (optional keepPhotos).
 */
export function prepareDocumentForPreset(
  doc: CollageDocument,
  meta: { name: string; category: string; description: string; keepPhotos: boolean },
): CollageDocument {
  const now = new Date().toISOString();
  return {
    ...doc,
    name: meta.name,
    category: meta.category,
    description: meta.description,
    updatedAt: now,
    layers: doc.layers.map((layer) => {
      if (layer.type === 'slot' && !meta.keepPhotos) {
        const { photo: _removed, ...rest } = layer;
        return { ...rest };
      }
      return structuredClone(layer);
    }),
  };
}

export async function loadAllPresets(): Promise<TemplatePreset[]> {
  let userPresets: TemplatePreset[] = [];
  if (window.luminaDesktop) {
    try {
      userPresets = await window.luminaDesktop.listPresets();
    } catch {
      userPresets = [];
    }
  } else {
    try {
      userPresets = await idbListPresets();
    } catch {
      userPresets = [];
    }
  }

  // Sort user presets newest first
  userPresets.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  return [...userPresets, ...BUILT_IN_PRESETS];
}

export async function saveDocumentAsPreset(
  doc: CollageDocument,
  options: {
    id?: string;
    name: string;
    category: string;
    description: string;
    keepPhotos: boolean;
  },
): Promise<TemplatePreset> {
  const now = new Date().toISOString();
  const cleanDoc = prepareDocumentForPreset(doc, options);
  const thumbnailDataUrl = await generatePresetThumbnail(cleanDoc);
  const slotCount = cleanDoc.layers.filter((l) => l.type === 'slot').length;

  const preset: TemplatePreset = {
    id: options.id || uid('preset'),
    name: options.name.trim() || 'Preset Tanpa Nama',
    category: options.category || 'Custom',
    description: options.description || '',
    builtIn: false,
    sourceFormat: cleanDoc.sourceFormat,
    thumbnailDataUrl,
    slotCount,
    width: cleanDoc.width,
    height: cleanDoc.height,
    dpi: cleanDoc.dpi,
    document: cleanDoc,
    createdAt: now,
    updatedAt: now,
  };

  if (window.luminaDesktop) {
    await window.luminaDesktop.savePreset(preset);
  } else {
    await idbSavePreset(preset);
  }

  return preset;
}

export async function duplicatePreset(source: TemplatePreset): Promise<TemplatePreset> {
  const now = new Date().toISOString();
  const clonedDoc = structuredClone(source.document);
  clonedDoc.id = uid('doc');
  clonedDoc.name = `${source.name} (Salinan)`;
  clonedDoc.updatedAt = now;

  const copy: TemplatePreset = {
    ...structuredClone(source),
    id: uid('preset'),
    name: `${source.name} (Salinan)`,
    builtIn: false,
    document: clonedDoc,
    createdAt: now,
    updatedAt: now,
  };

  if (window.luminaDesktop) {
    await window.luminaDesktop.savePreset(copy);
  } else {
    await idbSavePreset(copy);
  }
  return copy;
}

export async function updatePresetMetadata(
  preset: TemplatePreset,
  patch: { name?: string; category?: string; description?: string },
): Promise<TemplatePreset> {
  const now = new Date().toISOString();
  const updated: TemplatePreset = {
    ...preset,
    name: patch.name !== undefined ? patch.name : preset.name,
    category: patch.category !== undefined ? patch.category : preset.category,
    description: patch.description !== undefined ? patch.description : preset.description,
    updatedAt: now,
    document: {
      ...preset.document,
      name: patch.name !== undefined ? patch.name : preset.document.name,
      category: patch.category !== undefined ? patch.category : preset.document.category,
      description: patch.description !== undefined ? patch.description : preset.document.description,
      updatedAt: now,
    },
  };

  if (window.luminaDesktop) {
    await window.luminaDesktop.savePreset(updated);
  } else {
    await idbSavePreset(updated);
  }
  return updated;
}

export async function removeUserPreset(presetId: string): Promise<void> {
  if (window.luminaDesktop) {
    await window.luminaDesktop.deletePreset(presetId);
  } else {
    await idbDeletePreset(presetId);
  }
}

export interface PresetPackEnvelope {
  format: 'lumina-collage-preset-pack';
  version: 1;
  exportedAt: string;
  presets: TemplatePreset[];
}

export function serializePresetPack(presets: TemplatePreset[]): string {
  const envelope: PresetPackEnvelope = {
    format: 'lumina-collage-preset-pack',
    version: 1,
    exportedAt: new Date().toISOString(),
    presets: presets.map((p) => ({ ...p, builtIn: false })),
  };
  return JSON.stringify(envelope, null, 2);
}

export function parsePresetPack(jsonText: string): TemplatePreset[] {
  const parsed = JSON.parse(jsonText) as Partial<PresetPackEnvelope> | TemplatePreset;
  let items: TemplatePreset[] = [];
  if (parsed && 'presets' in parsed && Array.isArray(parsed.presets)) {
    items = parsed.presets;
  } else if (parsed && 'document' in parsed && parsed.document) {
    items = [parsed as TemplatePreset];
  } else {
    throw new Error('Format file paket preset tidak valid.');
  }

  const now = new Date().toISOString();
  return items
    .filter((p) => p && p.document && Array.isArray(p.document.layers))
    .map((p) => ({
      ...p,
      id: uid('preset'),
      builtIn: false,
      createdAt: p.createdAt || now,
      updatedAt: now,
    }));
}

export async function importPresetsFromJson(jsonText: string): Promise<TemplatePreset[]> {
  const presets = parsePresetPack(jsonText);
  for (const preset of presets) {
    if (window.luminaDesktop) {
      await window.luminaDesktop.savePreset(preset);
    } else {
      await idbSavePreset(preset);
    }
  }
  return presets;
}
