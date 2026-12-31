import React from 'react';
import {
  BookmarkPlus,
  Crop,
  Download,
  FileUp,
  ImagePlus,
  PlusSquare,
  Redo2,
  Sparkles,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react';

interface ToolbarProps {
  isMacElectron: boolean;
  docName: string;
  dpi: number;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  showPrintGuides: boolean;
  onImportTemplate: () => void;
  onAddPhotos: () => void;
  onAutoFillPhotos: () => void;
  onAddSlot: () => void;
  onAddText: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
  onToggleGuides: () => void;
  onOpenSavePreset: () => void;
  onOpenExport: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  isMacElectron,
  docName,
  dpi,
  zoom,
  canUndo,
  canRedo,
  showPrintGuides,
  onImportTemplate,
  onAddPhotos,
  onAutoFillPhotos,
  onAddSlot,
  onAddText,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  onToggleGuides,
  onOpenSavePreset,
  onOpenExport,
}) => {
  return (
    <header className={`studio-toolbar ${isMacElectron ? 'is-mac-electron' : ''}`}>
      <div className="toolbar-group">
        <div className="brand-mark">
          <img src="./icon.png" alt="LuminaCollage" className="brand-icon" />
          <span className="brand-title">LuminaCollage</span>
          <span className="brand-badge">macOS Silicon</span>
        </div>

        <button
          id="btn-import-template"
          className="tb-btn"
          onClick={onImportTemplate}
          title="Impor Template PSD atau PDF (Cmd+I)"
        >
          <FileUp size={14} />
          <span>Impor PSD / PDF</span>
        </button>

        <button
          id="btn-add-photos"
          className="tb-btn ghost"
          onClick={onAddPhotos}
          title="Tambah Foto dari Disk (Cmd+O)"
        >
          <ImagePlus size={14} />
          <span>Tambah Foto</span>
        </button>

        <div className="tb-divider" />

        <button
          id="btn-add-slot"
          className="tb-btn ghost"
          onClick={onAddSlot}
          title="Tambah Slot Foto Baru"
        >
          <PlusSquare size={14} />
          <span>Slot</span>
        </button>

        <button
          id="btn-add-text"
          className="tb-btn ghost"
          onClick={onAddText}
          title="Tambah Layer Teks"
        >
          <Type size={14} />
          <span>Teks</span>
        </button>

        <button
          id="btn-autofill"
          className="tb-btn ghost"
          onClick={onAutoFillPhotos}
          title="Isi Otomatis Semua Slot dengan Foto Galeri"
        >
          <Sparkles size={14} />
          <span>Isi Cepat</span>
        </button>
      </div>

      <div className="toolbar-group">
        <button
          id="btn-undo"
          className="tb-btn ghost icon-only"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Cmd+Z)"
        >
          <Undo2 size={14} />
        </button>
        <button
          id="btn-redo"
          className="tb-btn ghost icon-only"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Cmd+Shift+Z)"
        >
          <Redo2 size={14} />
        </button>

        <div className="tb-divider" />

        <div className="zoom-pill">
          <button id="btn-zoom-out" onClick={onZoomOut} title="Zoom Out">
            <ZoomOut size={13} />
          </button>
          <button id="btn-zoom-fit" onClick={onZoomFit} title="Pas di Layar (Cmd+0)">
            {Math.round(zoom * 100)}%
          </button>
          <button id="btn-zoom-in" onClick={onZoomIn} title="Zoom In">
            <ZoomIn size={13} />
          </button>
          <button onClick={onZoomFit} title="Fit Canvas">
            <Maximize2 size={12} />
          </button>
        </div>

        <button
          id="btn-toggle-guides"
          className={`tb-btn ghost ${showPrintGuides ? 'active' : ''}`}
          onClick={onToggleGuides}
          title="Tampilkan Garis Bleed & Crop Marks"
        >
          <Crop size={14} />
          <span>Bleed</span>
        </button>

        <div className="tb-divider" />

        <button
          id="btn-save-preset"
          className="tb-btn"
          onClick={onOpenSavePreset}
          title={`Simpan "${docName}" sebagai Preset Lokal (Cmd+S)`}
        >
          <BookmarkPlus size={14} />
          <span>Simpan Preset</span>
        </button>

        <button
          id="btn-export-print"
          className="tb-btn primary"
          onClick={onOpenExport}
          title={`Ekspor Cetak Resolusi Tinggi (${dpi} DPI)`}
        >
          <Download size={14} />
          <span>Ekspor Cetak</span>
        </button>
      </div>
    </header>
  );
};
