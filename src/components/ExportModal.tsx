import React, { useMemo, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { CollageDocument, ExportOptions } from '../types/collage';
import { computeExportDimensions } from '../engine/exportEngine';

interface ExportModalProps {
  doc: CollageDocument;
  isExporting: boolean;
  onExport: (options: ExportOptions) => void;
  onCancel: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  doc,
  isExporting,
  onExport,
  onCancel,
}) => {
  const [format, setFormat] = useState<'png' | 'jpeg' | 'pdf'>('pdf');
  const [dpi, setDpi] = useState<number>(300);
  const [jpegQuality, setJpegQuality] = useState<number>(0.95);
  const [bleedMm, setBleedMm] = useState<number>(doc.bleedMm ?? 3);
  const [includeCropMarks, setIncludeCropMarks] = useState<boolean>(true);
  const [includeSlugInfo, setIncludeSlugInfo] = useState<boolean>(true);
  const [filename, setFilename] = useState<string>(
    doc.name.replace(/[^a-zA-Z0-9-_ ]/g, '').trim() || 'LuminaCollage-Print',
  );

  const options: ExportOptions = useMemo(
    () => ({
      format,
      dpi,
      jpegQuality,
      bleedMm,
      includeCropMarks,
      includeSlugInfo,
      filename,
    }),
    [format, dpi, jpegQuality, bleedMm, includeCropMarks, includeSlugInfo, filename],
  );

  const dims = useMemo(() => computeExportDimensions(doc, options), [doc, options]);

  return (
    <div className="modal-backdrop">
      <div className="modal-card" id="modal-export-print">
        <div className="modal-header">
          <h2>
            <Printer size={16} color="var(--accent)" />
            <span>Ekspor Cetak Resolusi Tinggi (Hingga 300 DPI)</span>
          </h2>
          <button className="layer-icon-btn" onClick={onCancel} aria-label="Tutup">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div>
            <label className="field-label">Nama File Keluaran</label>
            <input
              id="input-export-filename"
              className="field-input"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
            />
          </div>

          <div className="grid-3">
            {(['pdf', 'png', 'jpeg'] as const).map((fmt) => (
              <button
                key={fmt}
                id={`export-fmt-${fmt}`}
                className={`tb-btn ${format === fmt ? 'active' : ''}`}
                style={{ justifyContent: 'center', height: 36, flexDirection: 'column', gap: 1 }}
                onClick={() => setFormat(fmt)}
              >
                <span style={{ fontWeight: 700, textTransform: 'uppercase' }}>{fmt}</span>
                <span style={{ fontSize: 9.5, color: 'var(--text-secondary)' }}>
                  {fmt === 'pdf' ? 'Print Press' : fmt === 'png' ? 'Lossless DPI' : 'Lab Foto'}
                </span>
              </button>
            ))}
          </div>

          <div className="grid-2">
            <div>
              <label className="field-label">Resolusi Cetak (DPI)</label>
              <select
                id="select-export-dpi"
                className="field-select"
                value={dpi}
                onChange={(e) => setDpi(Number(e.target.value))}
              >
                <option value={72}>72 DPI (Preview / Web)</option>
                <option value={150}>150 DPI (Cetak Standar)</option>
                <option value={300}>300 DPI (Cetak Profesional)</option>
              </select>
            </div>
            <div>
              <label className="field-label">Area Bleed (mm)</label>
              <select
                id="select-export-bleed"
                className="field-select"
                value={bleedMm}
                onChange={(e) => setBleedMm(Number(e.target.value))}
              >
                <option value={0}>0 mm (Tanpa Bleed)</option>
                <option value={2}>2 mm</option>
                <option value={3}>3 mm (Standar Percetakan)</option>
                <option value={5}>5 mm</option>
              </select>
            </div>
          </div>

          {format === 'jpeg' && (
            <div className="slider-row">
              <div className="slider-head">
                <span className="slider-name">Kualitas JPEG</span>
                <span className="slider-val">{Math.round(jpegQuality * 100)}%</span>
              </div>
              <input
                type="range"
                className="studio-range"
                min={0.6}
                max={1}
                step={0.01}
                value={jpegQuality}
                onChange={(e) => setJpegQuality(parseFloat(e.target.value))}
              />
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
              <input
                id="chk-crop-marks"
                type="checkbox"
                checked={includeCropMarks}
                onChange={(e) => setIncludeCropMarks(e.target.checked)}
              />
              <span>Sertakan <strong>Crop Marks</strong> (tanda potong sudut presisi untuk percetakan)</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeSlugInfo}
                disabled={!includeCropMarks}
                onChange={(e) => setIncludeSlugInfo(e.target.checked)}
              />
              <span>Sertakan informasi slug cetak (nama file, dimensi mm, DPI, bleed)</span>
            </label>
          </div>

          {/* Technical Print Output Spec Sheet */}
          <div
            style={{
              background: 'var(--bg-input)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 8,
              padding: '10px 12px',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 8,
              fontSize: 11.5,
              fontFamily: 'var(--font-mono)',
            }}
          >
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 10 }}>RESOLUSI OUTPUT</div>
              <div>
                {dims.totalW} × {dims.totalH} px
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 10 }}>UKURAN POTONG (TRIM)</div>
              <div>
                {dims.physicalWidthMm} × {dims.physicalHeightMm} mm
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 10 }}>METADATA DPI</div>
              <div>{dpi} DPI ({format.toUpperCase()})</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 10 }}>BLEED + CROP MARKS</div>
              <div>
                {bleedMm} mm {includeCropMarks ? '• Crop Marks ON' : '• Off'}
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="tb-btn" onClick={onCancel} disabled={isExporting}>
            Batal
          </button>
          <button
            id="btn-confirm-export"
            className="tb-btn primary"
            disabled={isExporting || !filename.trim()}
            onClick={() => onExport(options)}
          >
            <Download size={14} />
            <span>{isExporting ? 'Merender Resolusi Penuh…' : `Ekspor ${format.toUpperCase()} (${dpi} DPI)`}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
