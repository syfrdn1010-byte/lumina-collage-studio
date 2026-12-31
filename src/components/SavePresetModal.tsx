import React, { useState } from 'react';
import { BookmarkPlus, X } from 'lucide-react';
import { PRESET_CATEGORIES } from '../types/collage';

interface SavePresetModalProps {
  mode: 'create' | 'edit';
  initialName: string;
  initialCategory: string;
  initialDescription: string;
  onSave: (payload: {
    name: string;
    category: string;
    description: string;
    keepPhotos: boolean;
  }) => void;
  onCancel: () => void;
}

export const SavePresetModal: React.FC<SavePresetModalProps> = ({
  mode,
  initialName,
  initialCategory,
  initialDescription,
  onSave,
  onCancel,
}) => {
  const editableCategories = PRESET_CATEGORIES.filter((c) => c !== 'Semua');
  const [name, setName] = useState(initialName || 'Preset Kolase Baru');
  const [category, setCategory] = useState(
    editableCategories.includes(initialCategory as (typeof editableCategories)[number])
      ? initialCategory
      : 'Custom',
  );
  const [description, setDescription] = useState(initialDescription || '');
  const [keepPhotos, setKeepPhotos] = useState(false);

  return (
    <div className="modal-backdrop">
      <div className="modal-card" id="modal-save-preset">
        <div className="modal-header">
          <h2>
            <BookmarkPlus size={16} color="var(--accent)" />
            <span>{mode === 'create' ? 'Simpan Template sebagai Preset Lokal' : 'Edit Info Preset'}</span>
          </h2>
          <button className="layer-icon-btn" onClick={onCancel} aria-label="Tutup">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div>
            <label className="field-label">Nama Preset</label>
            <input
              id="input-preset-name"
              className="field-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Wedding Arch 4R Kustom"
              autoFocus
            />
          </div>

          <div>
            <label className="field-label">Kategori</label>
            <select
              id="select-preset-category"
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

          <div>
            <label className="field-label">Deskripsi</label>
            <textarea
              className="field-textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Catatan ukuran cetak, jumlah slot, atau gaya bingkai…"
            />
          </div>

          {mode === 'create' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={keepPhotos}
                onChange={(e) => setKeepPhotos(e.target.checked)}
              />
              <span>Sertakan foto yang terpasang saat ini (kosongkan centang agar slot siap diisi ulang)</span>
            </label>
          )}
        </div>

        <div className="modal-footer">
          <button className="tb-btn" onClick={onCancel}>
            Batal
          </button>
          <button
            id="btn-confirm-save-preset"
            className="tb-btn primary"
            disabled={!name.trim()}
            onClick={() => onSave({ name: name.trim(), category, description, keepPhotos })}
          >
            Simpan Preset
          </button>
        </div>
      </div>
    </div>
  );
};
