# LuminaCollage Studio (macOS Apple Silicon)

Aplikasi desktop profesional untuk **edit foto & kolase** khusus **macOS Apple Silicon (`arm64`)** yang dibangun dengan **Electron + React + TypeScript**.

## Fitur Utama

1. **Impor Template PSD & PDF Otomatis**
   - Membaca file **Adobe Photoshop (`.psd`)** secara penuh (layer, grup layer, opasitas, blend mode, teks, dan masker) menggunakan `ag-psd`.
   - Mendeteksi otomatis kandidat **Slot Foto** (dari nama layer `Foto`/`Slot`/`Placeholder`, Smart Object, Clipping Mask, bidang solid, maupun jendela cutout transparan pada frame photobooth).
   - Membaca file **PDF (`.pdf`)** multi-halaman menggunakan `pdfjs-dist` serta mendeteksi otomatis kotak vektor/gambar menjadi slot foto yang dapat diedit ulang.
   - Modal review interaktif untuk mengubah peran setiap layer (`Slot Foto`, `Overlay`, `Teks`, `Abaikan`) dan langsung menyimpannya sebagai preset lokal.
   - Layer gambar & slot foto juga dapat dikonversi bolak-balik kapan saja di panel **Layer**.

2. **Editor Foto Lengkap (Non-Destruktif)**
   - **Live RGB & Luminance Histogram**.
   - **10 Preset Warna & Film** (*Vivid Studio, Kodak Warm, Fuji Chrome, Portrait Soft, Moody Matte, Golden Hour, Cinema Teal, Monochrome Pro, Silver Matte*).
   - **Cahaya**: Exposure, Brightness, Contrast, Highlights, Shadows, Whites, Blacks.
   - **Warna**: Temperature, Tint, Vibrance, Saturation, Hue Shift.
   - **Detail & Efek**: Clarity, Sharpen, Blur, Vignette, Film Grain, Matte Fade.
   - **Split Toning**: Highlight Hue/Intensity & Shadow Hue/Intensity.
   - **Crop & Transformasi dalam Slot**: Klik ganda slot untuk pan/zoom langsung, atau atur Zoom, Geser X/Y, Rotasi, Flip H/V, Cover/Contain, serta Salin/Tempel/Terapkan ke Semua Foto.

3. **Manajemen Preset Template Lokal**
   - Penyimpanan native di `~/Library/Application Support/LuminaCollage Studio/presets/` (dengan fallback IndexedDB pada mode web).
   - Filter kategori, pencarian, duplikat, ubah nama/kategori, hapus, serta **Ekspor / Impor Paket Preset (`.lcollage.json`)**.

4. **Ekspor Cetak Resolusi Tinggi (Hingga 300 DPI)**
   - **PDF Print-Ready**: Ukuran fisik akurat (mm/inci), `TrimBox` & `BleedBox`, **Crop Marks vektor**, dan informasi slug cetak.
   - **PNG & JPEG 300 DPI**: Dilengkapi injeksi metadata DPI asli (`pHYs` chunk untuk PNG, `JFIF APP0` untuk JPEG) + area bleed & crop marks opsional.

## Cara Menjalankan & Build untuk macOS Apple Silicon (`arm64`)

```bash
# 1. Instal dependensi
npm install

# 2. Jalankan aplikasi desktop Electron (mode development)
npm run dev:electron

# 3. Build installer DMG & ZIP khusus macOS Apple Silicon (arm64)
npm run package:mac:arm64
```

Hasil installer `.dmg` dan `.zip` akan tersimpan di folder `release/`.

## Sampel Template Bawaan

Folder `sample-templates/` sudah menyertakan file uji nyata:
- `Studio-Wedding-4R-3Slot.psd` — Template Photoshop 4R 300 DPI berlapis dengan frame cutout emas + 3 slot foto.
- `Editorial-Grid-5R-4Slot.pdf` — Template cetak PDF 5R dengan 4 bingkai vektor editorial.
