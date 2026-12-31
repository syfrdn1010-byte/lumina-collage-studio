import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  FileUp,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Lock,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  CollageLayer,
  MediaAsset,
  PRESET_CATEGORIES,
  TemplatePreset,
} from '../types/collage';

export type LeftTab = 'presets' | 'layers' | 'photos';

interface LeftDockProps {
  activeTab: LeftTab;
  onChangeTab: (tab: LeftTab) => void;
  presets: TemplatePreset[];
  activePresetId: string | null;
  layers: CollageLayer[];
  selectedLayerId: string | null;
  photos: MediaAsset[];
  onApplyPreset: (preset: TemplatePreset) => void;
  onDuplicatePreset: (preset: TemplatePreset) => void;
  onDeletePreset: (preset: TemplatePreset) => void;
  onRenamePreset: (preset: TemplatePreset) => void;
  onExportPresetPack: (singlePreset?: TemplatePreset) => void;
  onImportPresetPack: () => void;
  onImportTemplateFile: () => void;
  onLoadSampleTemplate: (kind: 'psd' | 'pdf') => void;
  onSelectLayer: (id: string) => void;
  onToggleLayerVisibility: (id: string) => void;
  onToggleLayerLock: (id: string) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
  onConvertLayerType: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  onDuplicateLayer: (id: string) => void;
  onAddPhotosClick: () => void;
  onLoadSamplePhotos: () => void;
  onAutoFillPhotos: () => void;
  onAssignAssetToSelectedSlot: (asset: MediaAsset) => void;
  onRemoveAsset: (assetId: string) => void;
}

export const LeftDock: React.FC<LeftDockProps> = ({
  activeTab,
  onChangeTab,
  presets,
  activePresetId,
  layers,
  selectedLayerId,
  photos,
  onApplyPreset,
  onDuplicatePreset,
  onDeletePreset,
  onRenamePreset,
  onExportPresetPack,
  onImportPresetPack,
  onImportTemplateFile,
  onLoadSampleTemplate,
  onSelectLayer,
  onToggleLayerVisibility,
  onToggleLayerLock,
  onMoveLayer,
  onConvertLayerType,
  onDeleteLayer,
  onDuplicateLayer,
  onAddPhotosClick,
  onLoadSamplePhotos,
  onAutoFillPhotos,
  onAssignAssetToSelectedSlot,
  onRemoveAsset,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');

  const categoryStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of presets) {
      counts.set(p.category, (counts.get(p.category) || 0) + 1);
    }
    const ordered: { name: string; count: number }[] = [{ name: 'Semua', count: presets.length }];
    const seen = new Set<string>(['Semua']);
    for (const cat of PRESET_CATEGORIES) {
      if (cat === 'Semua') continue;
      const c = counts.get(cat) || 0;
      if (c > 0) {
        ordered.push({ name: cat, count: c });
        seen.add(cat);
      }
    }
    for (const [cat, c] of counts.entries()) {
      if (!seen.has(cat) && c > 0) {
        ordered.push({ name: cat, count: c });
      }
    }
    return ordered;
  }, [presets]);

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return presets.filter((p) => {
      const catOk = selectedCategory === 'Semua' || p.category === selectedCategory;
      const qOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [presets, searchQuery, selectedCategory]);

  // Display layers top-to-bottom (topmost rendered layer first, like Photoshop/Pixelmator)
  const displayLayers = useMemo(() => [...layers].reverse(), [layers]);

  return (
    <aside className="dock-panel dock-left">
      <div className="segmented-tabs">
        <button
          id="tab-left-presets"
          className={`seg-tab ${activeTab === 'presets' ? 'active' : ''}`}
          onClick={() => onChangeTab('presets')}
        >
          <LayoutGrid size={13} />
          <span>Preset ({presets.length})</span>
        </button>
        <button
          id="tab-left-layers"
          className={`seg-tab ${activeTab === 'layers' ? 'active' : ''}`}
          onClick={() => onChangeTab('layers')}
        >
          <Layers size={13} />
          <span>Layer ({layers.length})</span>
        </button>
        <button
          id="tab-left-photos"
          className={`seg-tab ${activeTab === 'photos' ? 'active' : ''}`}
          onClick={() => onChangeTab('photos')}
        >
          <ImageIcon size={13} />
          <span>Foto ({photos.length})</span>
        </button>
      </div>

      {/* PRESETS TAB */}
      {activeTab === 'presets' && (
        <div className="dock-scroll">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              id="btn-dock-import-psd-pdf"
              className="tb-btn primary btn-full"
              onClick={onImportTemplateFile}
            >
              <FileUp size={14} />
              <span>Impor Template PSD / PDF</span>
            </button>
            <div className="grid-2">
              <button
                id="btn-try-sample-psd"
                className="tb-btn"
                style={{ justifyContent: 'center', fontSize: 11 }}
                onClick={() => onLoadSampleTemplate('psd')}
                title="Uji impor file Adobe Photoshop (.psd) berlapis dengan frame transparan"
              >
                <FileCode2 size={12} color="var(--amber)" />
                <span>Sampel PSD</span>
              </button>
              <button
                id="btn-try-sample-pdf"
                className="tb-btn"
                style={{ justifyContent: 'center', fontSize: 11 }}
                onClick={() => onLoadSampleTemplate('pdf')}
                title="Uji impor file template cetak (.pdf) dengan deteksi bingkai vektor"
              >
                <FileText size={12} color="var(--amber)" />
                <span>Sampel PDF</span>
              </button>
            </div>
          </div>

          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              style={{
                position: 'absolute',
                left: 9,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              id="input-search-presets"
              className="field-input"
              style={{ paddingLeft: 28 }}
              placeholder={`Cari dari ${presets.length} template kolase…`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="category-chips">
            {categoryStats.map((cat) => (
              <button
                key={cat.name}
                className={`cat-chip ${selectedCategory === cat.name ? 'active' : ''}`}
                onClick={() => setSelectedCategory(cat.name)}
              >
                {cat.name} ({cat.count})
              </button>
            ))}
          </div>

          {/* Preset Pack Import/Export Bar */}
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              id="btn-import-preset-pack"
              className="tb-btn"
              style={{ flex: 1, justifyContent: 'center', fontSize: 11 }}
              onClick={onImportPresetPack}
              title="Impor file paket preset .lcollage.json"
            >
              <FolderOpen size={12} />
              <span>Impor Paket</span>
            </button>
            <button
              id="btn-export-preset-pack"
              className="tb-btn"
              style={{ flex: 1, justifyContent: 'center', fontSize: 11 }}
              onClick={() => onExportPresetPack()}
              title="Ekspor semua preset kustom menjadi file .lcollage.json"
            >
              <Download size={12} />
              <span>Ekspor Paket</span>
            </button>
          </div>

          {filteredPresets.length === 0 ? (
            <div className="empty-hint">
              <LayoutGrid size={22} />
              <span>Tidak ada preset di kategori ini.</span>
            </div>
          ) : (
            <div className="preset-grid">
              {filteredPresets.map((preset) => (
                <div
                  key={preset.id}
                  className={`preset-card ${activePresetId === preset.id ? 'active' : ''}`}
                >
                  <div
                    className="preset-thumb"
                    onClick={() => onApplyPreset(preset)}
                    title={`Gunakan template "${preset.name}"`}
                  >
                    {preset.thumbnailDataUrl ? (
                      <img src={preset.thumbnailDataUrl} alt={preset.name} loading="lazy" />
                    ) : (
                      <div
                        style={{
                          width: '65%',
                          height: '85%',
                          background: preset.document.backgroundColor || '#2B2C32',
                          borderRadius: 4,
                          border: '1px solid rgba(255,255,255,0.12)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 10,
                          color: 'var(--text-muted)',
                        }}
                      >
                        {preset.slotCount} Slot
                      </div>
                    )}
                    <span className={`preset-source-tag ${preset.sourceFormat}`}>
                      {preset.sourceFormat === 'builtin' ? 'Bawaan' : preset.sourceFormat.toUpperCase()}
                    </span>
                  </div>
                  <div className="preset-meta">
                    <div className="preset-name" title={preset.name}>
                      {preset.name}
                    </div>
                    <div className="preset-sub">
                      <span>{preset.category}</span>
                      <span>{preset.slotCount} slot</span>
                    </div>
                  </div>
                  <div className="preset-actions">
                    <button onClick={() => onDuplicatePreset(preset)} title="Duplikat Preset">
                      <Copy size={11} />
                    </button>
                    {!preset.builtIn && (
                      <button onClick={() => onRenamePreset(preset)} title="Ubah Nama & Kategori">
                        <Pencil size={11} />
                      </button>
                    )}
                    <button
                      onClick={() => onExportPresetPack(preset)}
                      title="Ekspor Preset Ini (.lcollage.json)"
                    >
                      <Download size={11} />
                    </button>
                    {!preset.builtIn && (
                      <button
                        className="danger"
                        onClick={() => onDeletePreset(preset)}
                        title="Hapus Preset"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* LAYERS TAB */}
      {activeTab === 'layers' && (
        <div className="dock-scroll">
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            Urutan dari atas ke bawah. Layer overlay PSD/PDF dapat diubah menjadi <strong>Slot Foto</strong> atau sebaliknya kapan saja.
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {displayLayers.map((layer, revIdx) => {
              const isSelected = layer.id === selectedLayerId;
              const canConvert =
                layer.type === 'image' || (layer.type === 'slot' && Boolean(layer.originalImageDataUrl));

              return (
                <div
                  key={layer.id}
                  className={`layer-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectLayer(layer.id)}
                >
                  <span className={`layer-badge ${layer.type}`}>
                    {layer.type === 'slot' ? 'Slot' : layer.type === 'image' ? 'Img' : 'Teks'}
                  </span>
                  <span className="layer-name" title={layer.name}>
                    {layer.name}
                  </span>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 1 }} onClick={(e) => e.stopPropagation()}>
                    {canConvert && (
                      <button
                        className="layer-icon-btn"
                        onClick={() => onConvertLayerType(layer.id)}
                        title={
                          layer.type === 'image'
                            ? 'Konversi Layer Gambar menjadi Slot Foto'
                            : 'Kembalikan Slot menjadi Overlay Gambar'
                        }
                      >
                        <RefreshCw size={11} />
                      </button>
                    )}
                    <button
                      className="layer-icon-btn"
                      disabled={revIdx === 0}
                      onClick={() => onMoveLayer(layer.id, 'up')}
                      title="Naikkan Layer"
                    >
                      <ArrowUp size={11} />
                    </button>
                    <button
                      className="layer-icon-btn"
                      disabled={revIdx === displayLayers.length - 1}
                      onClick={() => onMoveLayer(layer.id, 'down')}
                      title="Turunkan Layer"
                    >
                      <ArrowDown size={11} />
                    </button>
                    <button
                      className="layer-icon-btn"
                      onClick={() => onToggleLayerVisibility(layer.id)}
                      title={layer.visible ? 'Sembunyikan' : 'Tampilkan'}
                    >
                      {layer.visible ? <Eye size={12} /> : <EyeOff size={12} color="var(--text-muted)" />}
                    </button>
                    <button
                      className="layer-icon-btn"
                      onClick={() => onToggleLayerLock(layer.id)}
                      title={layer.locked ? 'Buka Kunci' : 'Kunci Layer'}
                    >
                      {layer.locked ? <Lock size={11} color="var(--amber)" /> : <Unlock size={11} />}
                    </button>
                    <button
                      className="layer-icon-btn"
                      onClick={() => onDuplicateLayer(layer.id)}
                      title="Duplikat Layer"
                    >
                      <Copy size={11} />
                    </button>
                    <button
                      className="layer-icon-btn"
                      onClick={() => onDeleteLayer(layer.id)}
                      title="Hapus Layer"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PHOTOS TAB */}
      {activeTab === 'photos' && (
        <div className="dock-scroll">
          <div className="dropzone-box" onClick={onAddPhotosClick}>
            <Upload size={18} style={{ color: 'var(--accent)', marginBottom: 4 }} />
            <div style={{ fontWeight: 600, fontSize: 12 }}>Pilih Foto dari Finder / Disk</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              JPG, PNG, WebP — tarik langsung ke slot kolase
            </div>
          </div>

          <div className="grid-2">
            <button
              id="btn-load-sample-photos"
              className="tb-btn"
              style={{ justifyContent: 'center', fontSize: 11 }}
              onClick={onLoadSamplePhotos}
            >
              <ImageIcon size={12} />
              <span>Foto Sampel</span>
            </button>
            <button
              id="btn-dock-autofill"
              className="tb-btn primary"
              style={{ justifyContent: 'center', fontSize: 11 }}
              onClick={onAutoFillPhotos}
              disabled={photos.length === 0}
            >
              <Sparkles size={12} />
              <span>Isi Semua Slot</span>
            </button>
          </div>

          {photos.length === 0 ? (
            <div className="empty-hint">
              <ImageIcon size={22} />
              <span>Belum ada foto di galeri sesi ini. Klik tombol di atas untuk mengimpor foto atau memuat sampel studio.</span>
            </div>
          ) : (
            <div className="photo-bin-grid">
              {photos.map((asset) => (
                <div
                  key={asset.id}
                  className="photo-tile"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/lumina-asset-id', asset.id);
                  }}
                  onClick={() => onAssignAssetToSelectedSlot(asset)}
                  title={`Klik untuk masukkan "${asset.name}" ke slot terpilih, atau seret ke slot mana saja`}
                >
                  <img src={asset.thumbnailSrc} alt={asset.name} />
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveAsset(asset.id);
                    }}
                    title="Hapus dari Galeri"
                    style={{
                      position: 'absolute',
                      top: 5,
                      right: 5,
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      background: 'rgba(18,18,22,0.8)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Trash2 size={10} />
                  </button>
                  <div className="photo-tile-label">{asset.name}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
