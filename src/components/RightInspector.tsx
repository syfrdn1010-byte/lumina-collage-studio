import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  ClipboardPaste,
  FlipHorizontal2,
  FlipVertical2,
  Frame,
  Image as ImageIcon,
  Palette,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Type,
  Upload,
} from 'lucide-react';
import {
  BlendMode,
  CANVAS_SIZE_PRESETS,
  CollageDocument,
  CollageLayer,
  DEFAULT_PHOTO_ADJUSTMENTS,
  DEFAULT_PHOTO_TRANSFORM,
  HistogramData,
  PhotoAdjustments,
  PhotoTransform,
  SlotLayer,
  SlotShape,
  TextLayer,
} from '../types/collage';
import { applyFilterPreset, PHOTO_FILTER_PRESETS } from '../data/photoFilterPresets';
import { computeHistogram, getProcessedPhotoCanvas } from '../engine/photoProcessor';
import { loadImageCached } from '../engine/canvasRenderer';
import { HistogramChart } from './HistogramChart';

export type InspectorTab = 'photo' | 'frame' | 'canvas' | 'text';

interface RightInspectorProps {
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  doc: CollageDocument;
  selectedLayer: CollageLayer | null;
  copiedAdjustments: PhotoAdjustments | null;
  onUpdatePhotoAdjustments: (slotId: string, patch: Partial<PhotoAdjustments>, commit?: boolean) => void;
  onReplacePhotoAdjustments: (slotId: string, adj: PhotoAdjustments) => void;
  onUpdatePhotoTransform: (slotId: string, patch: Partial<PhotoTransform>, commit?: boolean) => void;
  onCopyPhotoAdjustments: (adj: PhotoAdjustments) => void;
  onApplyAdjustmentsToAllSlots: (adj: PhotoAdjustments) => void;
  onClearSlotPhoto: (slotId: string) => void;
  onTriggerSlotPhotoUpload: (slotId: string) => void;
  onUpdateLayer: (layerId: string, patch: Partial<CollageLayer>, commit?: boolean) => void;
  onConvertLayerType: (layerId: string) => void;
  onUpdateDocument: (patch: Partial<CollageDocument>, commit?: boolean) => void;
}

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  suffix?: string;
  onChange: (v: number) => void;
  onCommit?: () => void;
}

const SliderControl: React.FC<SliderControlProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue = 0,
  suffix = '',
  onChange,
  onCommit,
}) => {
  const modified = Math.abs(value - defaultValue) > 0.001;
  return (
    <div className="slider-row">
      <div className="slider-head">
        <span
          className="slider-name"
          onDoubleClick={() => {
            onChange(defaultValue);
            onCommit?.();
          }}
          title="Klik ganda untuk reset ke nilai awal"
        >
          {label}
        </span>
        <span className={`slider-val ${modified ? 'modified' : ''}`}>
          {step < 1 ? value.toFixed(2) : Math.round(value)}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        className="studio-range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onPointerUp={() => onCommit?.()}
      />
    </div>
  );
};

interface CollapsibleSectionProps {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  title,
  defaultOpen = true,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="inspector-section">
      <button className="section-header" onClick={() => setOpen((o) => !o)}>
        <span>{title}</span>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
};

const SHAPES: { id: SlotShape; label: string }[] = [
  { id: 'rect', label: 'Persegi' },
  { id: 'rounded', label: 'Bulat' },
  { id: 'circle', label: 'Lingkar' },
  { id: 'arch', label: 'Arch' },
  { id: 'pill', label: 'Pill' },
  { id: 'hexagon', label: 'Heksagon' },
];

const BLEND_MODES: { id: BlendMode; label: string }[] = [
  { id: 'source-over', label: 'Normal' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'soft-light', label: 'Soft Light' },
  { id: 'darken', label: 'Darken' },
  { id: 'lighten', label: 'Lighten' },
];

const FONT_FAMILIES = [
  { label: 'SF Pro / Inter', value: '-apple-system, BlinkMacSystemFont, Inter, sans-serif' },
  { label: 'Georgia Editorial', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Didot / Bodoni', value: 'Didot, "Bodoni MT", "Times New Roman", serif' },
  { label: 'Helvetica Neue', value: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { label: 'SF Mono / Code', value: 'ui-monospace, "SF Mono", Menlo, monospace' },
];

export const RightInspector: React.FC<RightInspectorProps> = ({
  activeTab,
  onChangeTab,
  doc,
  selectedLayer,
  copiedAdjustments,
  onUpdatePhotoAdjustments,
  onReplacePhotoAdjustments,
  onUpdatePhotoTransform,
  onCopyPhotoAdjustments,
  onApplyAdjustmentsToAllSlots,
  onClearSlotPhoto,
  onTriggerSlotPhotoUpload,
  onUpdateLayer,
  onConvertLayerType,
  onUpdateDocument,
}) => {
  const [histogram, setHistogram] = useState<HistogramData | null>(null);

  const selectedSlot: SlotLayer | null = selectedLayer?.type === 'slot' ? selectedLayer : null;
  const selectedText: TextLayer | null = selectedLayer?.type === 'text' ? selectedLayer : null;
  const photo = selectedSlot?.photo;

  // Compute live RGB histogram for selected slot's edited photo
  useEffect(() => {
    let cancelled = false;
    if (!photo) {
      setHistogram(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const img = await loadImageCached(photo.src);
        if (cancelled) return;
        const processed = getProcessedPhotoCanvas(img, photo.assetId, photo.adjustments, 360);
        if (cancelled) return;
        setHistogram(computeHistogram(processed));
      } catch {
        if (!cancelled) setHistogram(null);
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [photo]);

  const physWidthMm = ((doc.width / Math.max(72, doc.dpi)) * 25.4).toFixed(1);
  const physHeightMm = ((doc.height / Math.max(72, doc.dpi)) * 25.4).toFixed(1);

  return (
    <aside className="dock-panel dock-right">
      <div className="segmented-tabs">
        <button
          id="tab-right-photo"
          className={`seg-tab ${activeTab === 'photo' ? 'active' : ''}`}
          onClick={() => onChangeTab('photo')}
          title="Edit Foto (Cahaya, Warna, Filter, Detail)"
        >
          <Sliders size={12} />
          <span>Foto</span>
        </button>
        <button
          id="tab-right-frame"
          className={`seg-tab ${activeTab === 'frame' ? 'active' : ''}`}
          onClick={() => onChangeTab('frame')}
          title="Bingkai, Bentuk, & Geometri Layer"
        >
          <Frame size={12} />
          <span>Bingkai</span>
        </button>
        <button
          id="tab-right-text"
          className={`seg-tab ${activeTab === 'text' ? 'active' : ''}`}
          onClick={() => onChangeTab('text')}
          title="Tipografi Layer Teks"
        >
          <Type size={12} />
          <span>Teks</span>
        </button>
        <button
          id="tab-right-canvas"
          className={`seg-tab ${activeTab === 'canvas' ? 'active' : ''}`}
          onClick={() => onChangeTab('canvas')}
          title="Ukuran Kanvas, DPI, Latar, & Bleed"
        >
          <Palette size={12} />
          <span>Kanvas</span>
        </button>
      </div>

      {/* PHOTO EDITOR TAB */}
      {activeTab === 'photo' && (
        <div className="dock-scroll">
          {!selectedSlot ? (
            <div className="empty-hint">
              <Sliders size={22} />
              <span>Pilih salah satu <strong>Slot Foto</strong> di kanvas untuk mengedit warna, cahaya, filter, dan crop foto.</span>
            </div>
          ) : !photo ? (
            <div className="empty-hint">
              <ImageIcon size={24} />
              <span>Slot <strong>{selectedSlot.name}</strong> masih kosong.</span>
              <button
                className="tb-btn primary"
                onClick={() => onTriggerSlotPhotoUpload(selectedSlot.id)}
              >
                <Upload size={13} />
                <span>Pilih Foto untuk Slot Ini</span>
              </button>
            </div>
          ) : (
            <>
              <HistogramChart data={histogram} />

              {/* Quick Edit Clipboard & Reset */}
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  className="tb-btn"
                  style={{ flex: 1, justifyContent: 'center', fontSize: 11 }}
                  onClick={() => onCopyPhotoAdjustments(photo.adjustments)}
                  title="Salin semua setelan warna & cahaya foto ini"
                >
                  <ClipboardCopy size={12} />
                  <span>Salin</span>
                </button>
                <button
                  className="tb-btn"
                  style={{ flex: 1, justifyContent: 'center', fontSize: 11 }}
                  disabled={!copiedAdjustments}
                  onClick={() =>
                    copiedAdjustments && onReplacePhotoAdjustments(selectedSlot.id, { ...copiedAdjustments })
                  }
                  title="Tempel setelan edit foto"
                >
                  <ClipboardPaste size={12} />
                  <span>Tempel</span>
                </button>
                <button
                  className="tb-btn"
                  style={{ flex: 1, justifyContent: 'center', fontSize: 11 }}
                  onClick={() => onApplyAdjustmentsToAllSlots(photo.adjustments)}
                  title="Samakan tone warna ke seluruh foto di kolase"
                >
                  <Sparkles size={12} />
                  <span>Semua</span>
                </button>
                <button
                  className="tb-btn icon-only"
                  onClick={() =>
                    onReplacePhotoAdjustments(selectedSlot.id, { ...DEFAULT_PHOTO_ADJUSTMENTS })
                  }
                  title="Reset Semua Edit Foto"
                >
                  <RotateCcw size={12} />
                </button>
              </div>

              <CollapsibleSection title="Preset Warna & Film" defaultOpen={true}>
                <div className="filter-grid">
                  {PHOTO_FILTER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      id={`filter-${preset.id}`}
                      className={`filter-pill ${photo.adjustments.filterPresetId === preset.id ? 'active' : ''}`}
                      onClick={() =>
                        onReplacePhotoAdjustments(selectedSlot.id, applyFilterPreset(preset.id))
                      }
                    >
                      <span className="filter-dot" style={{ background: preset.accent }} />
                      <span>{preset.name}</span>
                    </button>
                  ))}
                </div>
              </CollapsibleSection>

              <CollapsibleSection title="Cahaya (Light)" defaultOpen={true}>
                <SliderControl
                  label="Exposure"
                  value={photo.adjustments.exposure}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { exposure: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Brightness"
                  value={photo.adjustments.brightness}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { brightness: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Contrast"
                  value={photo.adjustments.contrast}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { contrast: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Highlights"
                  value={photo.adjustments.highlights}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { highlights: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Shadows"
                  value={photo.adjustments.shadows}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { shadows: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Whites"
                  value={photo.adjustments.whites}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { whites: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Blacks"
                  value={photo.adjustments.blacks}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { blacks: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
              </CollapsibleSection>

              <CollapsibleSection title="Warna (Color)" defaultOpen={true}>
                <SliderControl
                  label="Temperature"
                  value={photo.adjustments.temperature}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { temperature: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Tint"
                  value={photo.adjustments.tint}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { tint: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Vibrance"
                  value={photo.adjustments.vibrance}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { vibrance: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Saturation"
                  value={photo.adjustments.saturation}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { saturation: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Hue Shift"
                  value={photo.adjustments.hue}
                  min={-180}
                  max={180}
                  suffix="°"
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { hue: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
              </CollapsibleSection>

              <CollapsibleSection title="Detail & Efek Film" defaultOpen={false}>
                <SliderControl
                  label="Clarity"
                  value={photo.adjustments.clarity}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { clarity: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Sharpen"
                  value={photo.adjustments.sharpen}
                  min={0}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { sharpen: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Blur"
                  value={photo.adjustments.blur}
                  min={0}
                  max={20}
                  step={0.5}
                  suffix="px"
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { blur: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Vignette"
                  value={photo.adjustments.vignette}
                  min={-100}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { vignette: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Film Grain"
                  value={photo.adjustments.grain}
                  min={0}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { grain: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Matte Fade"
                  value={photo.adjustments.fade}
                  min={0}
                  max={100}
                  onChange={(v) => onUpdatePhotoAdjustments(selectedSlot.id, { fade: v }, false)}
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
              </CollapsibleSection>

              <CollapsibleSection title="Split Toning" defaultOpen={false}>
                <SliderControl
                  label="Highlight Hue"
                  value={photo.adjustments.splitHighlightHue}
                  min={0}
                  max={360}
                  defaultValue={40}
                  suffix="°"
                  onChange={(v) =>
                    onUpdatePhotoAdjustments(selectedSlot.id, { splitHighlightHue: v }, false)
                  }
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Highlight Intensity"
                  value={photo.adjustments.splitHighlightSat}
                  min={0}
                  max={100}
                  onChange={(v) =>
                    onUpdatePhotoAdjustments(selectedSlot.id, { splitHighlightSat: v }, false)
                  }
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Shadow Hue"
                  value={photo.adjustments.splitShadowHue}
                  min={0}
                  max={360}
                  defaultValue={215}
                  suffix="°"
                  onChange={(v) =>
                    onUpdatePhotoAdjustments(selectedSlot.id, { splitShadowHue: v }, false)
                  }
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Shadow Intensity"
                  value={photo.adjustments.splitShadowSat}
                  min={0}
                  max={100}
                  onChange={(v) =>
                    onUpdatePhotoAdjustments(selectedSlot.id, { splitShadowSat: v }, false)
                  }
                  onCommit={() => onUpdatePhotoAdjustments(selectedSlot.id, {}, true)}
                />
              </CollapsibleSection>

              <CollapsibleSection title="Crop & Transformasi Foto" defaultOpen={false}>
                <SliderControl
                  label="Zoom Foto"
                  value={photo.transform.scale}
                  min={0.3}
                  max={4}
                  step={0.05}
                  defaultValue={1}
                  suffix="×"
                  onChange={(v) => onUpdatePhotoTransform(selectedSlot.id, { scale: v }, false)}
                  onCommit={() => onUpdatePhotoTransform(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Geser Horizontal (X)"
                  value={photo.transform.offsetX}
                  min={-100}
                  max={100}
                  suffix="%"
                  onChange={(v) => onUpdatePhotoTransform(selectedSlot.id, { offsetX: v }, false)}
                  onCommit={() => onUpdatePhotoTransform(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Geser Vertikal (Y)"
                  value={photo.transform.offsetY}
                  min={-100}
                  max={100}
                  suffix="%"
                  onChange={(v) => onUpdatePhotoTransform(selectedSlot.id, { offsetY: v }, false)}
                  onCommit={() => onUpdatePhotoTransform(selectedSlot.id, {}, true)}
                />
                <SliderControl
                  label="Putar Foto"
                  value={photo.transform.rotation}
                  min={-180}
                  max={180}
                  suffix="°"
                  onChange={(v) => onUpdatePhotoTransform(selectedSlot.id, { rotation: v }, false)}
                  onCommit={() => onUpdatePhotoTransform(selectedSlot.id, {}, true)}
                />

                <div className="grid-3">
                  <button
                    className={`tb-btn ${photo.transform.flipX ? 'active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 11 }}
                    onClick={() =>
                      onUpdatePhotoTransform(selectedSlot.id, { flipX: !photo.transform.flipX }, true)
                    }
                  >
                    <FlipHorizontal2 size={12} />
                    <span>Flip H</span>
                  </button>
                  <button
                    className={`tb-btn ${photo.transform.flipY ? 'active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 11 }}
                    onClick={() =>
                      onUpdatePhotoTransform(selectedSlot.id, { flipY: !photo.transform.flipY }, true)
                    }
                  >
                    <FlipVertical2 size={12} />
                    <span>Flip V</span>
                  </button>
                  <button
                    className="tb-btn"
                    style={{ justifyContent: 'center', fontSize: 11 }}
                    onClick={() =>
                      onUpdatePhotoTransform(selectedSlot.id, { ...DEFAULT_PHOTO_TRANSFORM }, true)
                    }
                  >
                    <RotateCcw size={11} />
                    <span>Reset</span>
                  </button>
                </div>

                <div className="grid-2">
                  <button
                    className={`tb-btn ${photo.transform.fit === 'cover' ? 'active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 11 }}
                    onClick={() => onUpdatePhotoTransform(selectedSlot.id, { fit: 'cover' }, true)}
                  >
                    Cover (Penuh)
                  </button>
                  <button
                    className={`tb-btn ${photo.transform.fit === 'contain' ? 'active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 11 }}
                    onClick={() => onUpdatePhotoTransform(selectedSlot.id, { fit: 'contain' }, true)}
                  >
                    Contain (Utuh)
                  </button>
                </div>

                <button
                  className="tb-btn btn-full"
                  style={{ color: '#ff6961' }}
                  onClick={() => onClearSlotPhoto(selectedSlot.id)}
                >
                  Kosongkan Foto dari Slot
                </button>
              </CollapsibleSection>
            </>
          )}
        </div>
      )}

      {/* FRAME / SLOT / LAYER GEOMETRY TAB */}
      {activeTab === 'frame' && (
        <div className="dock-scroll">
          {!selectedLayer ? (
            <div className="empty-hint">
              <Frame size={22} />
              <span>Pilih layer atau slot di kanvas untuk mengubah ukuran, bentuk bingkai, border, bayangan, atau blend mode.</span>
            </div>
          ) : (
            <>
              <CollapsibleSection title="Identitas & Geometri" defaultOpen={true}>
                <div>
                  <label className="field-label">Nama Layer</label>
                  <input
                    className="field-input"
                    value={selectedLayer.name}
                    onChange={(e) => onUpdateLayer(selectedLayer.id, { name: e.target.value }, true)}
                  />
                </div>

                <div className="grid-2">
                  <div>
                    <label className="field-label">Posisi X (px)</label>
                    <input
                      type="number"
                      className="field-input"
                      value={Math.round(selectedLayer.x)}
                      onChange={(e) =>
                        onUpdateLayer(selectedLayer.id, { x: Number(e.target.value) || 0 }, true)
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label">Posisi Y (px)</label>
                    <input
                      type="number"
                      className="field-input"
                      value={Math.round(selectedLayer.y)}
                      onChange={(e) =>
                        onUpdateLayer(selectedLayer.id, { y: Number(e.target.value) || 0 }, true)
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label">Lebar (px)</label>
                    <input
                      type="number"
                      className="field-input"
                      value={Math.round(selectedLayer.width)}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { width: Math.max(20, Number(e.target.value) || 20) },
                          true,
                        )
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label">Tinggi (px)</label>
                    <input
                      type="number"
                      className="field-input"
                      value={Math.round(selectedLayer.height)}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { height: Math.max(20, Number(e.target.value) || 20) },
                          true,
                        )
                      }
                    />
                  </div>
                </div>

                <SliderControl
                  label="Rotasi Layer"
                  value={selectedLayer.rotation}
                  min={-180}
                  max={180}
                  suffix="°"
                  onChange={(v) => onUpdateLayer(selectedLayer.id, { rotation: v }, false)}
                  onCommit={() => onUpdateLayer(selectedLayer.id, {}, true)}
                />

                <SliderControl
                  label="Opasitas"
                  value={Math.round(selectedLayer.opacity * 100)}
                  min={0}
                  max={100}
                  defaultValue={100}
                  suffix="%"
                  onChange={(v) => onUpdateLayer(selectedLayer.id, { opacity: v / 100 }, false)}
                  onCommit={() => onUpdateLayer(selectedLayer.id, {}, true)}
                />

                <div>
                  <label className="field-label">Blend Mode</label>
                  <select
                    className="field-select"
                    value={selectedLayer.blendMode}
                    onChange={(e) =>
                      onUpdateLayer(selectedLayer.id, { blendMode: e.target.value as BlendMode }, true)
                    }
                  >
                    {BLEND_MODES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                {(selectedLayer.type === 'image' ||
                  (selectedLayer.type === 'slot' && Boolean(selectedLayer.originalImageDataUrl))) && (
                  <button
                    className="tb-btn btn-full"
                    onClick={() => onConvertLayerType(selectedLayer.id)}
                  >
                    <RefreshCw size={13} />
                    <span>
                      {selectedLayer.type === 'image'
                        ? 'Ubah Layer Ini Menjadi Slot Foto'
                        : 'Kembalikan ke Overlay Gambar Asli'}
                    </span>
                  </button>
                )}
              </CollapsibleSection>

              {selectedSlot && (
                <>
                  <CollapsibleSection title="Bentuk Masker Slot" defaultOpen={true}>
                    <div className="shape-grid">
                      {SHAPES.map((s) => (
                        <button
                          key={s.id}
                          className={`shape-btn ${selectedSlot.shape === s.id ? 'active' : ''}`}
                          onClick={() =>
                            onUpdateLayer(
                              selectedSlot.id,
                              {
                                shape: s.id,
                                borderRadius:
                                  s.id === 'rounded' && selectedSlot.borderRadius === 0
                                    ? 24
                                    : selectedSlot.borderRadius,
                              } as Partial<SlotLayer>,
                              true,
                            )
                          }
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>

                    {(selectedSlot.shape === 'rect' || selectedSlot.shape === 'rounded') && (
                      <SliderControl
                        label="Radius Sudut"
                        value={selectedSlot.borderRadius}
                        min={0}
                        max={220}
                        suffix="px"
                        onChange={(v) =>
                          onUpdateLayer(
                            selectedSlot.id,
                            { borderRadius: v, shape: v > 0 ? 'rounded' : 'rect' } as Partial<SlotLayer>,
                            false,
                          )
                        }
                        onCommit={() => onUpdateLayer(selectedSlot.id, {}, true)}
                      />
                    )}
                  </CollapsibleSection>

                  <CollapsibleSection title="Garis Bingkai & Bayangan" defaultOpen={true}>
                    <SliderControl
                      label="Ketebalan Bingkai"
                      value={selectedSlot.borderWidth}
                      min={0}
                      max={60}
                      suffix="px"
                      onChange={(v) =>
                        onUpdateLayer(selectedSlot.id, { borderWidth: v } as Partial<SlotLayer>, false)
                      }
                      onCommit={() => onUpdateLayer(selectedSlot.id, {}, true)}
                    />
                    <div>
                      <label className="field-label">Warna Bingkai</label>
                      <div className="color-swatch-input">
                        <input
                          type="color"
                          value={selectedSlot.borderColor}
                          onChange={(e) =>
                            onUpdateLayer(
                              selectedSlot.id,
                              { borderColor: e.target.value } as Partial<SlotLayer>,
                              true,
                            )
                          }
                        />
                        <span>{selectedSlot.borderColor.toUpperCase()}</span>
                      </div>
                    </div>

                    <SliderControl
                      label="Shadow Blur"
                      value={selectedSlot.shadowBlur}
                      min={0}
                      max={80}
                      suffix="px"
                      onChange={(v) =>
                        onUpdateLayer(selectedSlot.id, { shadowBlur: v } as Partial<SlotLayer>, false)
                      }
                      onCommit={() => onUpdateLayer(selectedSlot.id, {}, true)}
                    />
                    <SliderControl
                      label="Shadow Opacity"
                      value={Math.round(selectedSlot.shadowOpacity * 100)}
                      min={0}
                      max={80}
                      suffix="%"
                      onChange={(v) =>
                        onUpdateLayer(
                          selectedSlot.id,
                          { shadowOpacity: v / 100 } as Partial<SlotLayer>,
                          false,
                        )
                      }
                      onCommit={() => onUpdateLayer(selectedSlot.id, {}, true)}
                    />
                    <SliderControl
                      label="Shadow Offset Y"
                      value={selectedSlot.shadowOffsetY}
                      min={-40}
                      max={40}
                      suffix="px"
                      onChange={(v) =>
                        onUpdateLayer(selectedSlot.id, { shadowOffsetY: v } as Partial<SlotLayer>, false)
                      }
                      onCommit={() => onUpdateLayer(selectedSlot.id, {}, true)}
                    />
                  </CollapsibleSection>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* TEXT TAB */}
      {activeTab === 'text' && (
        <div className="dock-scroll">
          {!selectedText ? (
            <div className="empty-hint">
              <Type size={22} />
              <span>Pilih layer teks pada kanvas, atau klik tombol <strong>Teks</strong> di toolbar untuk menambahkan tipografi baru.</span>
            </div>
          ) : (
            <CollapsibleSection title="Tipografi & Gaya Teks" defaultOpen={true}>
              <div>
                <label className="field-label">Isi Teks</label>
                <textarea
                  className="field-textarea"
                  value={selectedText.text}
                  onChange={(e) =>
                    onUpdateLayer(selectedText.id, { text: e.target.value } as Partial<TextLayer>, true)
                  }
                />
              </div>

              <div>
                <label className="field-label">Jenis Huruf</label>
                <select
                  className="field-select"
                  value={selectedText.fontFamily}
                  onChange={(e) =>
                    onUpdateLayer(
                      selectedText.id,
                      { fontFamily: e.target.value } as Partial<TextLayer>,
                      true,
                    )
                  }
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f.label} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <SliderControl
                label="Ukuran Font"
                value={selectedText.fontSize}
                min={12}
                max={200}
                defaultValue={42}
                suffix="px"
                onChange={(v) =>
                  onUpdateLayer(selectedText.id, { fontSize: v } as Partial<TextLayer>, false)
                }
                onCommit={() => onUpdateLayer(selectedText.id, {}, true)}
              />

              <SliderControl
                label="Letter Spacing"
                value={selectedText.letterSpacing}
                min={-4}
                max={30}
                suffix="px"
                onChange={(v) =>
                  onUpdateLayer(selectedText.id, { letterSpacing: v } as Partial<TextLayer>, false)
                }
                onCommit={() => onUpdateLayer(selectedText.id, {}, true)}
              />

              <div className="grid-2">
                <div>
                  <label className="field-label">Ketebalan</label>
                  <select
                    className="field-select"
                    value={selectedText.fontWeight}
                    onChange={(e) =>
                      onUpdateLayer(
                        selectedText.id,
                        { fontWeight: Number(e.target.value) } as Partial<TextLayer>,
                        true,
                      )
                    }
                  >
                    <option value={300}>Light (300)</option>
                    <option value={400}>Regular (400)</option>
                    <option value={500}>Medium (500)</option>
                    <option value={600}>Semibold (600)</option>
                    <option value={700}>Bold (700)</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Perataan</label>
                  <select
                    className="field-select"
                    value={selectedText.align}
                    onChange={(e) =>
                      onUpdateLayer(
                        selectedText.id,
                        { align: e.target.value as TextLayer['align'] } as Partial<TextLayer>,
                        true,
                      )
                    }
                  >
                    <option value="left">Kiri</option>
                    <option value="center">Tengah</option>
                    <option value="right">Kanan</option>
                  </select>
                </div>
              </div>

              <div className="grid-2">
                <div>
                  <label className="field-label">Warna Teks</label>
                  <div className="color-swatch-input">
                    <input
                      type="color"
                      value={selectedText.color}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedText.id,
                          { color: e.target.value } as Partial<TextLayer>,
                          true,
                        )
                      }
                    />
                    <span>{selectedText.color.toUpperCase()}</span>
                  </div>
                </div>
                <div>
                  <label className="field-label">Gaya Miring</label>
                  <button
                    className={`tb-btn btn-full ${selectedText.fontStyle === 'italic' ? 'active' : ''}`}
                    onClick={() =>
                      onUpdateLayer(
                        selectedText.id,
                        {
                          fontStyle: selectedText.fontStyle === 'italic' ? 'normal' : 'italic',
                        } as Partial<TextLayer>,
                        true,
                      )
                    }
                  >
                    Italic
                  </button>
                </div>
              </div>
            </CollapsibleSection>
          )}
        </div>
      )}

      {/* CANVAS & PRINT SPECS TAB */}
      {activeTab === 'canvas' && (
        <div className="dock-scroll">
          <CollapsibleSection title="Ukuran Cetak & Resolusi DPI" defaultOpen={true}>
            <div>
              <label className="field-label">Preset Ukuran Cetak</label>
              <select
                className="field-select"
                value=""
                onChange={(e) => {
                  const found = CANVAS_SIZE_PRESETS.find((p) => p.id === e.target.value);
                  if (!found) return;
                  const nextDpi = doc.dpi || 300;
                  onUpdateDocument(
                    {
                      width: Math.round(found.widthIn * nextDpi),
                      height: Math.round(found.heightIn * nextDpi),
                    },
                    true,
                  );
                }}
              >
                <option value="" disabled>
                  Pilih ukuran standar…
                </option>
                {CANVAS_SIZE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid-2">
              <div>
                <label className="field-label">Lebar (px)</label>
                <input
                  type="number"
                  className="field-input"
                  value={doc.width}
                  onChange={(e) =>
                    onUpdateDocument({ width: Math.max(200, Number(e.target.value) || 200) }, true)
                  }
                />
              </div>
              <div>
                <label className="field-label">Tinggi (px)</label>
                <input
                  type="number"
                  className="field-input"
                  value={doc.height}
                  onChange={(e) =>
                    onUpdateDocument({ height: Math.max(200, Number(e.target.value) || 200) }, true)
                  }
                />
              </div>
            </div>

            <div className="grid-2">
              <div>
                <label className="field-label">Resolusi Cetak (DPI)</label>
                <select
                  className="field-select"
                  value={doc.dpi}
                  onChange={(e) => onUpdateDocument({ dpi: Number(e.target.value) }, true)}
                >
                  <option value={72}>72 DPI (Screen)</option>
                  <option value={150}>150 DPI (Draft Print)</option>
                  <option value={300}>300 DPI (Pro Print)</option>
                </select>
              </div>
              <div>
                <label className="field-label">Bleed Cetak (mm)</label>
                <select
                  className="field-select"
                  value={doc.bleedMm}
                  onChange={(e) => onUpdateDocument({ bleedMm: Number(e.target.value) }, true)}
                >
                  <option value={0}>0 mm (Tanpa Bleed)</option>
                  <option value={2}>2 mm</option>
                  <option value={3}>3 mm (Standar Cetak)</option>
                  <option value={5}>5 mm</option>
                </select>
              </div>
            </div>

            <div
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 6,
                padding: '7px 9px',
                fontSize: 11,
                color: 'var(--text-secondary)',
                fontFamily: 'var(--font-mono)',
              }}
            >
              Ukuran Fisik: {physWidthMm} × {physHeightMm} mm
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Latar Belakang Kanvas" defaultOpen={true}>
            <div>
              <label className="field-label">Warna Latar Solid</label>
              <div className="color-swatch-input">
                <input
                  type="color"
                  value={doc.backgroundColor}
                  onChange={(e) =>
                    onUpdateDocument(
                      {
                        backgroundColor: e.target.value,
                        backgroundGradient: doc.backgroundGradient
                          ? { ...doc.backgroundGradient, enabled: false }
                          : undefined,
                      },
                      true,
                    )
                  }
                />
                <span>{doc.backgroundColor.toUpperCase()}</span>
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(doc.backgroundGradient?.enabled)}
                onChange={(e) =>
                  onUpdateDocument(
                    {
                      backgroundGradient: {
                        enabled: e.target.checked,
                        color1: doc.backgroundGradient?.color1 || '#F6F3ED',
                        color2: doc.backgroundGradient?.color2 || '#DFD6C7',
                        angle: doc.backgroundGradient?.angle ?? 145,
                      },
                    },
                    true,
                  )
                }
              />
              <span>Aktifkan Gradien Latar</span>
            </label>

            {doc.backgroundGradient?.enabled && (
              <>
                <div className="grid-2">
                  <div className="color-swatch-input">
                    <input
                      type="color"
                      value={doc.backgroundGradient.color1}
                      onChange={(e) =>
                        onUpdateDocument(
                          {
                            backgroundGradient: {
                              ...doc.backgroundGradient!,
                              color1: e.target.value,
                            },
                          },
                          true,
                        )
                      }
                    />
                    <span>{doc.backgroundGradient.color1}</span>
                  </div>
                  <div className="color-swatch-input">
                    <input
                      type="color"
                      value={doc.backgroundGradient.color2}
                      onChange={(e) =>
                        onUpdateDocument(
                          {
                            backgroundGradient: {
                              ...doc.backgroundGradient!,
                              color2: e.target.value,
                            },
                          },
                          true,
                        )
                      }
                    />
                    <span>{doc.backgroundGradient.color2}</span>
                  </div>
                </div>
                <SliderControl
                  label="Sudut Gradien"
                  value={doc.backgroundGradient.angle}
                  min={0}
                  max={360}
                  defaultValue={145}
                  suffix="°"
                  onChange={(v) =>
                    onUpdateDocument(
                      {
                        backgroundGradient: { ...doc.backgroundGradient!, angle: v },
                      },
                      false,
                    )
                  }
                  onCommit={() => onUpdateDocument({}, true)}
                />
              </>
            )}
          </CollapsibleSection>
        </div>
      )}
    </aside>
  );
};
