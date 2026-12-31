import React, { useMemo, useState } from 'react';
import { Check, FileCode2, FileText, Layers, X } from 'lucide-react';
import {
  ImportedTemplateDraft,
  ImportLayerRole,
  PRESET_CATEGORIES,
} from '../types/collage';

interface ImportTemplateModalProps {
  draft: ImportedTemplateDraft;
  onChangeLayerRole: (layerId: string, role: ImportLayerRole) => void;
  onSelectPdfPage?: (pageNumber: number) => void;
  onConfirm: (options: {
    name: string;
    category: string;
    description: string;
    saveAsPreset: boolean;
  }) => void;
  onCancel: () => void;
}

const ROLE_OPTIONS: { id: ImportLayerRole; label: string }[] = [
  { id: 'slot', label: 'Slot Foto' },
  { id: 'image', label: 'Overlay' },
  { id: 'text', label: 'Teks' },
  { id: 'ignore', label: 'Abaikan' },
];

export const ImportTemplateModal: React.FC<ImportTemplateModalProps> = ({
  draft,
  onChangeLayerRole,
  onSelectPdfPage,
  onConfirm,
  onCancel,
}) => {
  const [name, setName] = useState(draft.sourceName);
  const [category, setCategory] = useState<string>('PSD / PDF Import');
  const [description, setDescription] = useState(
    `Template ${draft.sourceFormat.toUpperCase()} (${draft.width}×${draft.height} px @ ${draft.dpi} DPI)`,
  );
  const [saveAsPreset, setSaveAsPreset] = useState(true);

  const summary = useMemo(() => {
    let slots = 0;
    let overlays = 0;
    let texts = 0;
    for (const l of draft.layers) {
      if (l.role === 'slot') slots++;
      else if (l.role === 'image') overlays++;
      else if (l.role === 'text') texts++;
    }
    return { slots, overlays, texts };
  }, [draft.layers]);

  // Fit preview artboard cleanly into the left preview pane
  const previewScale = Math.min(370 / Math.max(1, draft.width), 390 / Math.max(1, draft.height));
  const previewW = Math.round(draft.width * previewScale);
  const previewH = Math.round(draft.height * previewScale);

  const editableCategories = PRESET_CATEGORIES.filter((c) => c !== 'Semua');

  return (
    <div className="modal-backdrop">
      <div className="modal-card wide" id="modal-import-review">
        <div className="modal-header">
          <h2>
            {draft.sourceFormat === 'psd' ? (
              <FileCode2 size={16} color="var(--amber)" />
            ) : (
              <FileText size={16} color="var(--amber)" />
            )}
            <span>
              Review Deteksi Template {draft.sourceFormat.toUpperCase()} — {draft.sourceName}
            </span>
          </h2>
          <button className="layer-icon-btn" onClick={onCancel} aria-label="Tutup">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {/* Summary bar + optional PDF page selector */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              background: 'var(--bg-input)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 8,
              padding: '8px 12px',
              fontSize: 12,
            }}
          >
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <span>
                Dimensi: <strong>{draft.width} × {draft.height} px</strong> ({draft.dpi} DPI)
              </span>
              <span style={{ color: '#66b2ff' }}>
                <strong>{summary.slots}</strong> Slot Foto
              </span>
              <span style={{ color: 'var(--amber)' }}>
                <strong>{summary.overlays}</strong> Overlay
              </span>
              <span style={{ color: 'var(--green)' }}>
                <strong>{summary.texts}</strong> Teks
              </span>
            </div>

            {draft.sourceFormat === 'pdf' && draft.pageCount && draft.pageCount > 1 && onSelectPdfPage && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Halaman PDF:</span>
                <select
                  className="field-select"
                  style={{ width: 'auto', padding: '3px 8px' }}
                  value={draft.selectedPage || 1}
                  onChange={(e) => onSelectPdfPage(Number(e.target.value))}
                >
                  {Array.from({ length: draft.pageCount }, (_, i) => i + 1).map((p) => (
                    <option key={p} value={p}>
                      Halaman {p} / {draft.pageCount}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="import-split">
            {/* Left: Visual Box Detection Preview */}
            <div className="import-preview-pane">
              <div
                style={{
                  position: 'relative',
                  width: previewW,
                  height: previewH,
                  background: draft.backgroundColor || '#FFFFFF',
                  boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
                  overflow: 'hidden',
                }}
              >
                {draft.compositePreviewUrl && (
                  <img
                    src={draft.compositePreviewUrl}
                    alt="Pratinjau Template"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      opacity: 0.9,
                    }}
                  />
                )}
                {draft.layers.map((layer) => {
                  if (layer.role === 'ignore') return null;
                  const borderColor =
                    layer.role === 'slot'
                      ? '#0A84FF'
                      : layer.role === 'text'
                        ? '#32D74B'
                        : 'rgba(229,169,60,0.55)';
                  const bgColor =
                    layer.role === 'slot' ? 'rgba(10,132,255,0.22)' : 'transparent';

                  return (
                    <div
                      key={layer.id}
                      style={{
                        position: 'absolute',
                        left: layer.x * previewScale,
                        top: layer.y * previewScale,
                        width: Math.max(4, layer.width * previewScale),
                        height: Math.max(4, layer.height * previewScale),
                        border: layer.role === 'slot' ? `2px solid ${borderColor}` : `1px dashed ${borderColor}`,
                        background: bgColor,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        pointerEvents: 'none',
                      }}
                    >
                      {layer.role === 'slot' && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            background: 'rgba(10,132,255,0.9)',
                            color: '#fff',
                            padding: '1px 5px',
                            borderRadius: 3,
                            maxWidth: '92%',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {layer.name}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right: Per-Layer Role Controls */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                <Layers size={14} />
                <span>Layer Terdeteksi ({draft.layers.length})</span>
              </div>

              <div className="import-layer-list">
                {draft.layers.map((layer) => (
                  <div key={layer.id} className="import-layer-row">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: 12,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {layer.name}
                      </span>
                      <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                        {Math.round(layer.width)}×{Math.round(layer.height)}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{layer.reason}</div>
                    <div className="import-role-pills">
                      {ROLE_OPTIONS.map((opt) => {
                        // Text role only selectable if layer has text content or user wants text box
                        const isActive = layer.role === opt.id;
                        return (
                          <button
                            key={opt.id}
                            className={`role-pill ${isActive ? `active-${opt.id}` : ''}`}
                            onClick={() => onChangeLayerRole(layer.id, opt.id)}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Template Metadata & Auto-Save Preset */}
          <div
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 8,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div className="grid-2">
              <div>
                <label className="field-label">Nama Template</label>
                <input
                  id="input-import-template-name"
                  className="field-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Kategori Preset</label>
                <select
                  className="field-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {editableCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="field-label">Catatan / Deskripsi</label>
              <input
                className="field-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={saveAsPreset}
                onChange={(e) => setSaveAsPreset(e.target.checked)}
              />
              <span>Langsung simpan template ini ke perpustakaan <strong>Preset Lokal</strong> agar siap pakai ulang</span>
            </label>
          </div>
        </div>

        <div className="modal-footer">
          <button className="tb-btn" onClick={onCancel}>
            Batal
          </button>
          <button
            id="btn-confirm-import-template"
            className="tb-btn primary"
            onClick={() => onConfirm({ name, category, description, saveAsPreset })}
          >
            <Check size={14} />
            <span>Terapkan Template ke Kanvas</span>
          </button>
        </div>
      </div>
    </div>
  );
};
