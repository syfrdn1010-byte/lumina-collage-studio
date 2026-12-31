import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CollageDocument,
  CollageLayer,
  DEFAULT_PHOTO_ADJUSTMENTS,
  DEFAULT_PHOTO_TRANSFORM,
  ExportOptions,
  ImportedTemplateDraft,
  ImportLayerRole,
  MediaAsset,
  PhotoAdjustments,
  PhotoTransform,
  SlotLayer,
  SlotPhoto,
  TemplatePreset,
  TextLayer,
} from './types/collage';
import { BUILT_IN_PRESETS } from './data/builtInPresets';
import { buildSamplePdfBytes, buildSamplePsdBytes } from './data/sampleTemplateGenerator';
import { parsePsdTemplate } from './engine/psdImporter';
import { parsePdfTemplate } from './engine/pdfImporter';
import {
  buildDocumentFromImportDraft,
  convertLayerBetweenSlotAndImage,
  uid,
} from './engine/templateConverter';
import { generatePresetThumbnail, loadImageCached } from './engine/canvasRenderer';
import { exportPrintArtifact, saveExportedBytes } from './engine/exportEngine';
import {
  duplicatePreset,
  importPresetsFromJson,
  loadAllPresets,
  removeUserPreset,
  saveDocumentAsPreset,
  serializePresetPack,
  updatePresetMetadata,
} from './services/presetStorage';
import { Toolbar } from './components/Toolbar';
import { LeftDock, LeftTab } from './components/LeftDock';
import { CanvasStage } from './components/CanvasStage';
import { InspectorTab, RightInspector } from './components/RightInspector';
import { ImportTemplateModal } from './components/ImportTemplateModal';
import { SavePresetModal } from './components/SavePresetModal';
import { ExportModal } from './components/ExportModal';

const MAX_HISTORY = 45;

const SAMPLE_PHOTO_DEFS = [
  { id: 'sample-wedding', name: 'Wedding Arch.jpg', url: './sample-photos/wedding-arch.jpg' },
  { id: 'sample-bali', name: 'Bali Cliffs.jpg', url: './sample-photos/bali-cliffs.jpg' },
  { id: 'sample-coffee', name: 'Artisan Coffee.jpg', url: './sample-photos/artisan-coffee.jpg' },
];

async function createMediaAssetFromUrl(id: string, name: string, url: string): Promise<MediaAsset> {
  const img = await loadImageCached(url);
  return {
    id,
    name,
    src: url,
    thumbnailSrc: url,
    naturalWidth: img.naturalWidth || 1200,
    naturalHeight: img.naturalHeight || 1600,
    addedAt: Date.now(),
  };
}

async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function makeSlotPhoto(asset: MediaAsset): SlotPhoto {
  return {
    assetId: asset.id,
    src: asset.src,
    name: asset.name,
    naturalWidth: asset.naturalWidth,
    naturalHeight: asset.naturalHeight,
    transform: { ...DEFAULT_PHOTO_TRANSFORM },
    adjustments: { ...DEFAULT_PHOTO_ADJUSTMENTS },
  };
}

export const App: React.FC = () => {
  const [isMacElectron, setIsMacElectron] = useState(false);
  const [doc, setDoc] = useState<CollageDocument>(() => structuredClone(BUILT_IN_PRESETS[0].document));
  const [past, setPast] = useState<CollageDocument[]>([]);
  const [future, setFuture] = useState<CollageDocument[]>([]);

  const [presets, setPresets] = useState<TemplatePreset[]>(BUILT_IN_PRESETS);
  const [activePresetId, setActivePresetId] = useState<string | null>(BUILT_IN_PRESETS[0].id);

  const [photos, setPhotos] = useState<MediaAsset[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(
    BUILT_IN_PRESETS[0].document.layers[0]?.id ?? null,
  );
  const [cropModeSlotId, setCropModeSlotId] = useState<string | null>(null);
  const [copiedAdjustments, setCopiedAdjustments] = useState<PhotoAdjustments | null>(null);

  const [leftTab, setLeftTab] = useState<LeftTab>('presets');
  const [rightTab, setRightTab] = useState<InspectorTab>('photo');

  const [zoom, setZoom] = useState<number>(0.42);
  const viewportSizeRef = useRef<{ width: number; height: number }>({ width: 820, height: 740 });
  const [showPrintGuides, setShowPrintGuides] = useState<boolean>(false);

  // Active Modals
  const [importDraft, setImportDraft] = useState<ImportedTemplateDraft | null>(null);
  const pendingPdfBytesRef = useRef<{ bytes: Uint8Array; name: string } | null>(null);
  const [savePresetModal, setSavePresetModal] = useState<{
    mode: 'create' | 'edit';
    preset?: TemplatePreset;
  } | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Hidden file inputs for browser & quick local upload
  const templateFileInputRef = useRef<HTMLInputElement>(null);
  const photoFilesInputRef = useRef<HTMLInputElement>(null);
  const presetPackInputRef = useRef<HTMLInputElement>(null);
  const slotUploadTargetRef = useRef<string | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const fitZoomToDocument = useCallback((targetDoc: CollageDocument) => {
    const { width: vw, height: vh } = viewportSizeRef.current;
    const availW = Math.max(240, vw - 84);
    const availH = Math.max(240, vh - 84);
    const nextZoom = Math.min(1, Math.max(0.12, Math.min(availW / targetDoc.width, availH / targetDoc.height)));
    setZoom(Number(nextZoom.toFixed(3)));
  }, []);

  const commitDocument = useCallback((updater: (prev: CollageDocument) => CollageDocument) => {
    setDoc((prev) => {
      const next = updater(prev);
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), prev]);
      setFuture([]);
      return next;
    });
  }, []);

  const updateDocumentLive = useCallback(
    (updater: (prev: CollageDocument) => CollageDocument, commitHistory = true) => {
      if (commitHistory) {
        commitDocument(updater);
      } else {
        setDoc(updater);
      }
    },
    [commitDocument],
  );

  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      setFuture((f) => [docRef.current, ...f.slice(0, MAX_HISTORY - 1)]);
      setDoc(previous);
      return prevPast.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const next = prevFuture[0];
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), docRef.current]);
      setDoc(next);
      return prevFuture.slice(1);
    });
  }, []);

  // Load desktop environment info, presets, preset thumbnails, and studio sample photos on mount
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      if (window.luminaDesktop) {
        try {
          const info = await window.luminaDesktop.getAppInfo();
          if (!cancelled && info.isElectron && info.platform === 'darwin') {
            setIsMacElectron(true);
          }
        } catch {
          // Ignore
        }
      }

      const loadedPresets = await loadAllPresets();
      if (!cancelled) {
        setPresets(loadedPresets);
      }

      // Generate thumbnails for built-in presets that don't have one cached yet
      for (const preset of loadedPresets) {
        if (cancelled) break;
        if (!preset.thumbnailDataUrl) {
          try {
            const thumb = await generatePresetThumbnail(preset.document);
            if (!cancelled) {
              setPresets((prev) =>
                prev.map((p) => (p.id === preset.id ? { ...p, thumbnailDataUrl: thumb } : p)),
              );
            }
          } catch {
            // Skip thumbnail error
          }
        }
      }

      // Pre-load 3 curated sample studio photos & populate the initial template so first impression is vivid
      const loadedSamples: MediaAsset[] = [];
      for (const def of SAMPLE_PHOTO_DEFS) {
        try {
          const asset = await createMediaAssetFromUrl(def.id, def.name, def.url);
          loadedSamples.push(asset);
        } catch {
          // Sample missing in test environment
        }
      }
      if (!cancelled && loadedSamples.length > 0) {
        setPhotos(loadedSamples);
        setDoc((prev) => {
          let photoIdx = 0;
          return {
            ...prev,
            layers: prev.layers.map((layer) => {
              if (layer.type === 'slot' && !layer.photo && photoIdx < loadedSamples.length) {
                const assigned = makeSlotPhoto(loadedSamples[photoIdx++]);
                return { ...layer, photo: assigned };
              }
              return layer;
            }),
          };
        });
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-fit zoom once on initial measure
  const hasFittedOnceRef = useRef(false);
  const handleContainerMeasured = useCallback(
    (width: number, height: number) => {
      viewportSizeRef.current = { width, height };
      if (!hasFittedOnceRef.current && width > 100 && height > 100) {
        hasFittedOnceRef.current = true;
        fitZoomToDocument(docRef.current);
      }
    },
    [fitZoomToDocument],
  );

  // Selected layer object
  const selectedLayer = useMemo(
    () => doc.layers.find((l) => l.id === selectedLayerId) ?? null,
    [doc.layers, selectedLayerId],
  );

  const handleSelectLayer = useCallback(
    (id: string | null) => {
      setSelectedLayerId(id);
      if (id !== cropModeSlotId) setCropModeSlotId(null);
      if (!id) return;
      const found = docRef.current.layers.find((l) => l.id === id);
      if (!found) return;
      if (found.type === 'text') setRightTab('text');
      else if (found.type === 'slot' && found.photo) setRightTab('photo');
      else setRightTab('frame');
    },
    [cropModeSlotId],
  );

  // Template Import (PSD / PDF)
  const processTemplateBytes = useCallback(
    async (bytes: Uint8Array, fileName: string) => {
      try {
        showToast(`Menganalisis template ${fileName}…`);
        if (/\.psd$/i.test(fileName)) {
          pendingPdfBytesRef.current = null;
          const draft = await parsePsdTemplate(bytes, fileName);
          setImportDraft(draft);
        } else if (/\.pdf$/i.test(fileName)) {
          pendingPdfBytesRef.current = { bytes: bytes.slice(), name: fileName };
          const draft = await parsePdfTemplate(bytes, fileName, { pageNumber: 1, targetDpi: 150 });
          setImportDraft(draft);
        } else {
          showToast('Format tidak didukung. Pilih file .psd atau .pdf.');
        }
      } catch (err) {
        console.error('Import template failed:', err);
        showToast(`Gagal membaca file ${fileName}: ${err instanceof Error ? err.message : 'Error'}`);
      }
    },
    [showToast],
  );

  const handleImportTemplateClick = useCallback(async () => {
    if (window.luminaDesktop) {
      const res = await window.luminaDesktop.openTemplateDialog();
      if (!res.canceled && res.bytes && res.name) {
        await processTemplateBytes(res.bytes, res.name);
      }
      return;
    }
    templateFileInputRef.current?.click();
  }, [processTemplateBytes]);

  const handleLoadSampleTemplate = useCallback(
    async (kind: 'psd' | 'pdf') => {
      try {
        const sample = kind === 'psd' ? buildSamplePsdBytes() : await buildSamplePdfBytes();
        await processTemplateBytes(sample.bytes, sample.name);
      } catch (err) {
        showToast(`Gagal memuat sampel ${kind.toUpperCase()}: ${err instanceof Error ? err.message : 'Error'}`);
      }
    },
    [processTemplateBytes, showToast],
  );

  const handleChangeDraftLayerRole = useCallback((layerId: string, role: ImportLayerRole) => {
    setImportDraft((prev) =>
      prev
        ? {
            ...prev,
            layers: prev.layers.map((l) => (l.id === layerId ? { ...l, role } : l)),
          }
        : prev,
    );
  }, []);

  const handleSelectPdfPage = useCallback(
    async (pageNumber: number) => {
      const pending = pendingPdfBytesRef.current;
      if (!pending) return;
      try {
        const draft = await parsePdfTemplate(pending.bytes, pending.name, {
          pageNumber,
          targetDpi: 150,
        });
        setImportDraft(draft);
      } catch (err) {
        showToast(`Gagal merender halaman ${pageNumber}`);
      }
    },
    [showToast],
  );

  const handleConfirmImportDraft = useCallback(
    async (meta: { name: string; category: string; description: string; saveAsPreset: boolean }) => {
      if (!importDraft) return;
      const newDoc = buildDocumentFromImportDraft(importDraft, meta);
      setImportDraft(null);
      commitDocument(() => newDoc);
      fitZoomToDocument(newDoc);

      const firstSlot = newDoc.layers.find((l) => l.type === 'slot');
      setSelectedLayerId(firstSlot?.id ?? newDoc.layers[0]?.id ?? null);
      setLeftTab('layers');

      if (meta.saveAsPreset) {
        const saved = await saveDocumentAsPreset(newDoc, {
          name: meta.name,
          category: meta.category,
          description: meta.description,
          keepPhotos: false,
        });
        setPresets((prev) => [saved, ...prev]);
        setActivePresetId(saved.id);
        showToast(`Template "${saved.name}" diimpor & disimpan sebagai Preset Lokal.`);
      } else {
        setActivePresetId(null);
        showToast(`Template "${newDoc.name}" berhasil diterapkan ke kanvas.`);
      }
    },
    [importDraft, commitDocument, fitZoomToDocument, showToast],
  );

  // Photos management
  const ingestPhotoFiles = useCallback(
    async (fileList: FileList | File[], targetSlotId?: string | null) => {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) return;

      const newAssets: MediaAsset[] = [];
      for (const file of files) {
        try {
          const dataUrl = await readFileAsDataUrl(file);
          const asset = await createMediaAssetFromUrl(uid('photo'), file.name, dataUrl);
          newAssets.push(asset);
        } catch {
          // Skip invalid image
        }
      }

      if (newAssets.length === 0) return;
      setPhotos((prev) => [...newAssets, ...prev]);

      if (targetSlotId) {
        commitDocument((prev) => ({
          ...prev,
          layers: prev.layers.map((l) =>
            l.id === targetSlotId && l.type === 'slot'
              ? { ...l, photo: makeSlotPhoto(newAssets[0]) }
              : l,
          ),
        }));
        setSelectedLayerId(targetSlotId);
        setRightTab('photo');
        showToast(`Foto "${newAssets[0].name}" dipasang ke slot.`);
      } else {
        setLeftTab('photos');
        showToast(`${newAssets.length} foto ditambahkan ke galeri sesi.`);
      }
    },
    [commitDocument, showToast],
  );

  const handleLoadSamplePhotos = useCallback(async () => {
    const loaded: MediaAsset[] = [];
    for (const def of SAMPLE_PHOTO_DEFS) {
      try {
        loaded.push(await createMediaAssetFromUrl(def.id, def.name, def.url));
      } catch {
        // Ignore
      }
    }
    setPhotos((prev) => {
      const existingIds = new Set(prev.map((a) => a.id));
      const fresh = loaded.filter((a) => !existingIds.has(a.id));
      return [...fresh, ...prev];
    });
    showToast('Foto sampel studio siap digunakan.');
  }, [showToast]);

  const handleAutoFillPhotos = useCallback(() => {
    if (photos.length === 0) {
      showToast('Tambahkan foto ke galeri terlebih dahulu.');
      setLeftTab('photos');
      return;
    }
    commitDocument((prev) => {
      let idx = 0;
      return {
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.type !== 'slot') return layer;
          const asset = photos[idx % photos.length];
          idx++;
          return { ...layer, photo: makeSlotPhoto(asset) };
        }),
      };
    });
    showToast('Semua slot foto terisi otomatis.');
  }, [photos, commitDocument, showToast]);

  const assignAssetToSlot = useCallback(
    (slotId: string, asset: MediaAsset) => {
      commitDocument((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === slotId && l.type === 'slot' ? { ...l, photo: makeSlotPhoto(asset) } : l,
        ),
      }));
      setSelectedLayerId(slotId);
      setRightTab('photo');
    },
    [commitDocument],
  );

  // Layer actions
  const handleAddSlot = useCallback(() => {
    const w = Math.round(docRef.current.width * 0.36);
    const h = Math.round(docRef.current.height * 0.28);
    const slotCount = docRef.current.layers.filter((l) => l.type === 'slot').length + 1;
    const newSlot: SlotLayer = {
      id: uid('slot'),
      type: 'slot',
      name: `Slot Foto ${slotCount}`,
      x: Math.round((docRef.current.width - w) / 2),
      y: Math.round((docRef.current.height - h) / 2),
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: 'source-over',
      shape: 'rounded',
      borderRadius: 12,
      borderWidth: 0,
      borderColor: '#FFFFFF',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      shadowOpacity: 0,
      placeholderColor: '#28292F',
      placeholderLabel: `Foto ${slotCount}`,
    };
    commitDocument((prev) => ({ ...prev, layers: [...prev.layers, newSlot] }));
    setSelectedLayerId(newSlot.id);
    setRightTab('frame');
  }, [commitDocument]);

  const handleAddText = useCallback(() => {
    const w = Math.round(docRef.current.width * 0.65);
    const h = Math.max(80, Math.round(docRef.current.height * 0.08));
    const newText: TextLayer = {
      id: uid('text'),
      type: 'text',
      name: 'Teks Baru',
      x: Math.round((docRef.current.width - w) / 2),
      y: Math.round(docRef.current.height * 0.82),
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: 'source-over',
      text: 'STUDIO MOMENT 2026',
      fontFamily: 'Georgia, "Times New Roman", serif',
      fontSize: Math.max(28, Math.round(docRef.current.height * 0.032)),
      fontWeight: 500,
      fontStyle: 'normal',
      color: '#1A1A1E',
      align: 'center',
      letterSpacing: 4,
      lineHeight: 1.2,
      backgroundColor: 'transparent',
      backgroundPadding: 0,
      shadowBlur: 0,
      shadowColor: 'rgba(0,0,0,0.35)',
    };
    commitDocument((prev) => ({ ...prev, layers: [...prev.layers, newText] }));
    setSelectedLayerId(newText.id);
    setRightTab('text');
  }, [commitDocument]);

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      commitDocument((prev) => ({
        ...prev,
        layers: prev.layers.filter((l) => l.id !== layerId),
      }));
      if (selectedLayerId === layerId) setSelectedLayerId(null);
      if (cropModeSlotId === layerId) setCropModeSlotId(null);
    },
    [commitDocument, selectedLayerId, cropModeSlotId],
  );

  const handleDuplicateLayer = useCallback(
    (layerId: string) => {
      const target = docRef.current.layers.find((l) => l.id === layerId);
      if (!target) return;
      const copy: CollageLayer = {
        ...structuredClone(target),
        id: uid(target.type),
        name: `${target.name} (Salinan)`,
        x: target.x + 28,
        y: target.y + 28,
      };
      commitDocument((prev) => ({ ...prev, layers: [...prev.layers, copy] }));
      setSelectedLayerId(copy.id);
    },
    [commitDocument],
  );

  const handleMoveLayer = useCallback(
    (layerId: string, direction: 'up' | 'down') => {
      commitDocument((prev) => {
        const idx = prev.layers.findIndex((l) => l.id === layerId);
        if (idx < 0) return prev;
        // 'up' means higher z-index (towards end of array)
        const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
        if (targetIdx < 0 || targetIdx >= prev.layers.length) return prev;
        const copy = [...prev.layers];
        const [item] = copy.splice(idx, 1);
        copy.splice(targetIdx, 0, item);
        return { ...prev, layers: copy };
      });
    },
    [commitDocument],
  );

  const handleConvertLayerType = useCallback(
    (layerId: string) => {
      commitDocument((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? convertLayerBetweenSlotAndImage(l) : l)),
      }));
      showToast('Tipe layer berhasil dikonversi.');
    },
    [commitDocument, showToast],
  );

  const handleUpdateLayer = useCallback(
    (layerId: string, patch: Partial<CollageLayer>, commitHistory = true) => {
      updateDocumentLive(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => (l.id === layerId ? ({ ...l, ...patch } as CollageLayer) : l)),
        }),
        commitHistory,
      );
    },
    [updateDocumentLive],
  );

  const handleUpdatePhotoAdjustments = useCallback(
    (slotId: string, patch: Partial<PhotoAdjustments>, commitHistory = true) => {
      updateDocumentLive(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (l.id !== slotId || l.type !== 'slot' || !l.photo) return l;
            return {
              ...l,
              photo: {
                ...l.photo,
                adjustments: { ...l.photo.adjustments, ...patch },
              },
            };
          }),
        }),
        commitHistory,
      );
    },
    [updateDocumentLive],
  );

  const handleReplacePhotoAdjustments = useCallback(
    (slotId: string, adj: PhotoAdjustments) => {
      commitDocument((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== slotId || l.type !== 'slot' || !l.photo) return l;
          return { ...l, photo: { ...l.photo, adjustments: { ...adj } } };
        }),
      }));
    },
    [commitDocument],
  );

  const handleUpdatePhotoTransform = useCallback(
    (slotId: string, patch: Partial<PhotoTransform>, commitHistory = true) => {
      updateDocumentLive(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (l.id !== slotId || l.type !== 'slot' || !l.photo) return l;
            return {
              ...l,
              photo: {
                ...l.photo,
                transform: { ...l.photo.transform, ...patch },
              },
            };
          }),
        }),
        commitHistory,
      );
    },
    [updateDocumentLive],
  );

  const handleApplyAdjustmentsToAllSlots = useCallback(
    (adj: PhotoAdjustments) => {
      commitDocument((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.type === 'slot' && l.photo ? { ...l, photo: { ...l.photo, adjustments: { ...adj } } } : l,
        ),
      }));
      showToast('Tone warna diterapkan ke semua foto di kolase.');
    },
    [commitDocument, showToast],
  );

  // Preset CRUD & Pack Import/Export
  const handleApplyPreset = useCallback(
    (preset: TemplatePreset) => {
      const nextDoc = structuredClone(preset.document);
      nextDoc.id = uid('doc');
      // Preserve currently loaded photos into the new preset's slots for seamless layout switching
      if (photos.length > 0) {
        let pIdx = 0;
        nextDoc.layers = nextDoc.layers.map((l) => {
          if (l.type === 'slot' && !l.photo) {
            return { ...l, photo: makeSlotPhoto(photos[pIdx++ % photos.length]) };
          }
          return l;
        });
      }
      commitDocument(() => nextDoc);
      setActivePresetId(preset.id);
      const firstSlot = nextDoc.layers.find((l) => l.type === 'slot');
      setSelectedLayerId(firstSlot?.id ?? nextDoc.layers[0]?.id ?? null);
      fitZoomToDocument(nextDoc);
      showToast(`Preset "${preset.name}" diterapkan.`);
    },
    [photos, commitDocument, fitZoomToDocument, showToast],
  );

  const handleSavePresetConfirm = useCallback(
    async (payload: { name: string; category: string; description: string; keepPhotos: boolean }) => {
      if (savePresetModal?.mode === 'edit' && savePresetModal.preset) {
        const updated = await updatePresetMetadata(savePresetModal.preset, payload);
        setPresets((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        setSavePresetModal(null);
        showToast(`Preset "${updated.name}" diperbarui.`);
        return;
      }

      const saved = await saveDocumentAsPreset(docRef.current, payload);
      setPresets((prev) => [saved, ...prev]);
      setActivePresetId(saved.id);
      setDoc((prev) => ({ ...prev, name: payload.name, category: payload.category }));
      setSavePresetModal(null);
      setLeftTab('presets');
      showToast(`Preset "${saved.name}" tersimpan di penyimpanan lokal.`);
    },
    [savePresetModal, showToast],
  );

  const handleDuplicatePreset = useCallback(
    async (preset: TemplatePreset) => {
      const copy = await duplicatePreset(preset);
      setPresets((prev) => [copy, ...prev]);
      showToast(`Preset "${preset.name}" diduplikat.`);
    },
    [showToast],
  );

  const handleDeletePreset = useCallback(
    async (preset: TemplatePreset) => {
      if (preset.builtIn) return;
      await removeUserPreset(preset.id);
      setPresets((prev) => prev.filter((p) => p.id !== preset.id));
      if (activePresetId === preset.id) setActivePresetId(null);
      showToast(`Preset "${preset.name}" dihapus.`);
    },
    [activePresetId, showToast],
  );

  const handleExportPresetPack = useCallback(
    async (singlePreset?: TemplatePreset) => {
      const targets = singlePreset ? [singlePreset] : presets.filter((p) => !p.builtIn);
      const exportList = targets.length > 0 ? targets : presets;
      const content = serializePresetPack(exportList);
      const defaultName = singlePreset
        ? `${singlePreset.name.replace(/[^a-zA-Z0-9-_]/g, '_')}.lcollage.json`
        : 'LuminaCollage-Preset-Pack.lcollage.json';

      if (window.luminaDesktop) {
        const res = await window.luminaDesktop.exportPresetPack({ defaultName, content });
        if (!res.canceled) showToast(`Paket preset (${exportList.length} item) berhasil diekspor.`);
        return;
      }

      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = defaultName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`Paket preset (${exportList.length} item) diunduh.`);
    },
    [presets, showToast],
  );

  const handleImportPresetPack = useCallback(async () => {
    if (window.luminaDesktop) {
      const res = await window.luminaDesktop.importPresetPack();
      if (!res.canceled && res.content) {
        try {
          const imported = await importPresetsFromJson(res.content);
          setPresets((prev) => [...imported, ...prev]);
          showToast(`${imported.length} preset berhasil diimpor.`);
        } catch (err) {
          showToast(`Gagal mengimpor paket preset: ${err instanceof Error ? err.message : 'Error'}`);
        }
      }
      return;
    }
    presetPackInputRef.current?.click();
  }, [showToast]);

  // High-res Print Export
  const handleRunExport = useCallback(
    async (options: ExportOptions) => {
      setIsExporting(true);
      try {
        const result = await exportPrintArtifact(docRef.current, options);
        const saved = await saveExportedBytes(result);
        setExportModalOpen(false);
        if (!saved.canceled) {
          showToast(
            `Berhasil mengekspor ${result.filename} (${result.widthPx}×${result.heightPx} px @ ${result.dpi} DPI).`,
          );
        }
      } catch (err) {
        console.error(err);
        showToast(`Gagal mengekspor cetak: ${err instanceof Error ? err.message : 'Error'}`);
      } finally {
        setIsExporting(false);
      }
    },
    [showToast],
  );

  // Electron native menu & keyboard shortcuts
  useEffect(() => {
    const handleAction = (action: string) => {
      switch (action) {
        case 'import-template':
          void handleImportTemplateClick();
          break;
        case 'add-photos':
          slotUploadTargetRef.current = null;
          photoFilesInputRef.current?.click();
          break;
        case 'save-preset':
          setSavePresetModal({ mode: 'create' });
          break;
        case 'export-print':
          setExportModalOpen(true);
          break;
        case 'undo':
          handleUndo();
          break;
        case 'redo':
          handleRedo();
          break;
        case 'add-slot':
          handleAddSlot();
          break;
        case 'add-text':
          handleAddText();
          break;
        case 'delete-selected':
          if (selectedLayerId) handleDeleteLayer(selectedLayerId);
          break;
        case 'zoom-in':
          setZoom((z) => Math.min(2.5, Number((z * 1.18).toFixed(3))));
          break;
        case 'zoom-out':
          setZoom((z) => Math.max(0.1, Number((z / 1.18).toFixed(3))));
          break;
        case 'zoom-fit':
          fitZoomToDocument(docRef.current);
          break;
        case 'toggle-guides':
          setShowPrintGuides((g) => !g);
          break;
      }
    };

    const unsubDesktop = window.luminaDesktop?.onMenuAction(handleAction);

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setSavePresetModal({ mode: 'create' });
      } else if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setExportModalOpen(true);
      } else if (mod && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        void handleImportTemplateClick();
      } else if (mod && e.key === '0') {
        e.preventDefault();
        fitZoomToDocument(docRef.current);
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && selectedLayerId) {
        e.preventDefault();
        handleDeleteLayer(selectedLayerId);
      } else if (e.key === 'Escape') {
        setCropModeSlotId(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      unsubDesktop?.();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    handleImportTemplateClick,
    handleUndo,
    handleRedo,
    handleAddSlot,
    handleAddText,
    handleDeleteLayer,
    selectedLayerId,
    fitZoomToDocument,
  ]);

  return (
    <div className="studio-shell">
      <h1 style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}>
        LuminaCollage Studio — Aplikasi Edit Foto dan Kolase macOS Apple Silicon
      </h1>

      <Toolbar
        isMacElectron={isMacElectron}
        docName={doc.name}
        dpi={doc.dpi}
        zoom={zoom}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        showPrintGuides={showPrintGuides}
        onImportTemplate={() => void handleImportTemplateClick()}
        onAddPhotos={() => {
          slotUploadTargetRef.current = null;
          photoFilesInputRef.current?.click();
        }}
        onAutoFillPhotos={handleAutoFillPhotos}
        onAddSlot={handleAddSlot}
        onAddText={handleAddText}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onZoomIn={() => setZoom((z) => Math.min(2.5, Number((z * 1.18).toFixed(3))))}
        onZoomOut={() => setZoom((z) => Math.max(0.1, Number((z / 1.18).toFixed(3))))}
        onZoomFit={() => fitZoomToDocument(doc)}
        onToggleGuides={() => setShowPrintGuides((g) => !g)}
        onOpenSavePreset={() => setSavePresetModal({ mode: 'create' })}
        onOpenExport={() => setExportModalOpen(true)}
      />

      <div className="studio-body">
        <LeftDock
          activeTab={leftTab}
          onChangeTab={setLeftTab}
          presets={presets}
          activePresetId={activePresetId}
          layers={doc.layers}
          selectedLayerId={selectedLayerId}
          photos={photos}
          onApplyPreset={handleApplyPreset}
          onDuplicatePreset={(p) => void handleDuplicatePreset(p)}
          onDeletePreset={(p) => void handleDeletePreset(p)}
          onRenamePreset={(p) => setSavePresetModal({ mode: 'edit', preset: p })}
          onExportPresetPack={(p) => void handleExportPresetPack(p)}
          onImportPresetPack={() => void handleImportPresetPack()}
          onImportTemplateFile={() => void handleImportTemplateClick()}
          onLoadSampleTemplate={(k) => void handleLoadSampleTemplate(k)}
          onSelectLayer={handleSelectLayer}
          onToggleLayerVisibility={(id) => {
            const target = doc.layers.find((l) => l.id === id);
            if (target) handleUpdateLayer(id, { visible: !target.visible }, true);
          }}
          onToggleLayerLock={(id) => {
            const target = doc.layers.find((l) => l.id === id);
            if (target) handleUpdateLayer(id, { locked: !target.locked }, true);
          }}
          onMoveLayer={handleMoveLayer}
          onConvertLayerType={handleConvertLayerType}
          onDeleteLayer={handleDeleteLayer}
          onDuplicateLayer={handleDuplicateLayer}
          onAddPhotosClick={() => {
            slotUploadTargetRef.current = null;
            photoFilesInputRef.current?.click();
          }}
          onLoadSamplePhotos={() => void handleLoadSamplePhotos()}
          onAutoFillPhotos={handleAutoFillPhotos}
          onAssignAssetToSelectedSlot={(asset) => {
            if (selectedLayer?.type === 'slot') {
              assignAssetToSlot(selectedLayer.id, asset);
              return;
            }
            const firstEmpty = doc.layers.find((l) => l.type === 'slot' && !l.photo);
            const firstAny = doc.layers.find((l) => l.type === 'slot');
            const target = firstEmpty || firstAny;
            if (target) {
              assignAssetToSlot(target.id, asset);
            } else {
              showToast('Tambahkan Slot Foto terlebih dahulu.');
            }
          }}
          onRemoveAsset={(id) => setPhotos((prev) => prev.filter((a) => a.id !== id))}
        />

        <CanvasStage
          doc={doc}
          selectedLayerId={selectedLayerId}
          zoom={zoom}
          showPrintGuides={showPrintGuides}
          cropModeSlotId={cropModeSlotId}
          onSelectLayer={handleSelectLayer}
          onSetCropMode={setCropModeSlotId}
          onUpdateLayerGeometry={(id, patch, commit) => handleUpdateLayer(id, patch, commit)}
          onUpdatePhotoTransform={handleUpdatePhotoTransform}
          onDropAssetOnSlot={(slotId, assetId) => {
            const asset = photos.find((p) => p.id === assetId);
            if (asset) assignAssetToSlot(slotId, asset);
          }}
          onDropFilesOnSlot={(slotId, files) => void ingestPhotoFiles(files, slotId)}
          onDeleteLayer={handleDeleteLayer}
          onTriggerSlotPhotoUpload={(slotId) => {
            slotUploadTargetRef.current = slotId;
            photoFilesInputRef.current?.click();
          }}
          onContainerMeasured={handleContainerMeasured}
        />

        <RightInspector
          activeTab={rightTab}
          onChangeTab={setRightTab}
          doc={doc}
          selectedLayer={selectedLayer}
          copiedAdjustments={copiedAdjustments}
          onUpdatePhotoAdjustments={handleUpdatePhotoAdjustments}
          onReplacePhotoAdjustments={handleReplacePhotoAdjustments}
          onUpdatePhotoTransform={handleUpdatePhotoTransform}
          onCopyPhotoAdjustments={(adj) => {
            setCopiedAdjustments({ ...adj });
            showToast('Setelan edit foto disalin.');
          }}
          onApplyAdjustmentsToAllSlots={handleApplyAdjustmentsToAllSlots}
          onClearSlotPhoto={(slotId) => {
            commitDocument((prev) => ({
              ...prev,
              layers: prev.layers.map((l) => {
                if (l.id !== slotId || l.type !== 'slot') return l;
                const { photo: _removed, ...rest } = l;
                return { ...rest };
              }),
            }));
            setCropModeSlotId(null);
          }}
          onTriggerSlotPhotoUpload={(slotId) => {
            slotUploadTargetRef.current = slotId;
            photoFilesInputRef.current?.click();
          }}
          onUpdateLayer={handleUpdateLayer}
          onConvertLayerType={handleConvertLayerType}
          onUpdateDocument={(patch, commit) =>
            updateDocumentLive((prev) => ({ ...prev, ...patch, updatedAt: new Date().toISOString() }), commit)
          }
        />
      </div>

      {/* Hidden File Inputs */}
      <input
        ref={templateFileInputRef}
        type="file"
        accept=".psd,.pdf,application/pdf,image/vnd.adobe.photoshop"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const buf = await file.arrayBuffer();
          await processTemplateBytes(new Uint8Array(buf), file.name);
        }}
      />

      <input
        ref={photoFilesInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={async (e) => {
          const files = e.target.files;
          const targetSlot = slotUploadTargetRef.current;
          slotUploadTargetRef.current = null;
          if (files && files.length > 0) {
            await ingestPhotoFiles(files, targetSlot);
          }
          e.target.value = '';
        }}
      />

      <input
        ref={presetPackInputRef}
        type="file"
        accept=".json,.lcollage"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            const text = await file.text();
            const imported = await importPresetsFromJson(text);
            setPresets((prev) => [...imported, ...prev]);
            showToast(`${imported.length} preset berhasil diimpor dari ${file.name}.`);
          } catch (err) {
            showToast(`Gagal mengimpor preset: ${err instanceof Error ? err.message : 'Error'}`);
          }
        }}
      />

      {/* Modals */}
      {importDraft && (
        <ImportTemplateModal
          draft={importDraft}
          onChangeLayerRole={handleChangeDraftLayerRole}
          onSelectPdfPage={importDraft.sourceFormat === 'pdf' ? (p) => void handleSelectPdfPage(p) : undefined}
          onConfirm={(meta) => void handleConfirmImportDraft(meta)}
          onCancel={() => setImportDraft(null)}
        />
      )}

      {savePresetModal && (
        <SavePresetModal
          mode={savePresetModal.mode}
          initialName={savePresetModal.preset?.name ?? doc.name}
          initialCategory={savePresetModal.preset?.category ?? doc.category}
          initialDescription={savePresetModal.preset?.description ?? doc.description}
          onSave={(payload) => void handleSavePresetConfirm(payload)}
          onCancel={() => setSavePresetModal(null)}
        />
      )}

      {exportModalOpen && (
        <ExportModal
          doc={doc}
          isExporting={isExporting}
          onExport={(opts) => void handleRunExport(opts)}
          onCancel={() => setExportModalOpen(false)}
        />
      )}

      {toastMsg && <div className="studio-toast">{toastMsg}</div>}
    </div>
  );
};

export default App;
