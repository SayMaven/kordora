<div align="center">

<img src="src-tauri/icons/icon.png" alt="Ikon Aplikasi Kordora" width="96" height="96" />

# Kordora

**Studio Gitar Desktop *Local-First*, Lab Chord & Transkripsi AI**

<p>
  <img src="https://img.shields.io/badge/Platform-Desktop-7B60F8?style=flat-square" alt="Platform Desktop" />
  <img src="https://img.shields.io/badge/Tauri-v2-24C8D8?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Rust-1B1B1D?style=flat-square&logo=rust&logoColor=white" alt="Rust" />
  <img src="https://img.shields.io/badge/SQLite-WAL%20%2B%20FTS5-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite WAL + FTS5" />
  <img src="https://img.shields.io/badge/Python-AI%20Pipeline-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python AI Pipeline" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPLv3-C41E3A?style=flat-square&logo=gnu&logoColor=white" alt="License: GPL v3" /></a>
</p>

[English](README.md) · **Bahasa Indonesia** · [简体中文](README.zh-CN.md)

</div>

---

## Apa Itu Kordora?

**Kordora** adalah aplikasi studio desktop yang dibuat khusus bagi gitaris dan musisi yang menginginkan satu tempat bebas gangguan untuk **mempelajari lagu, menganalisis chord dari audio, mengeksplorasi fretboard, dan berlatih secara konsisten**—dengan seluruh data tersimpan lokal di komputer Anda sendiri.

<div align="center">
  <img src="assets/screenshots/song-studio.png" alt="Kordora Song Studio — diagram chord tersinkronisasi dengan lirik, live chord HUD, capo/transpose, dan inspektor timeline" width="100%" />
</div>

---

## Kenapa Harus Menggunakan Kordora?

Selama ini banyak gitaris harus berpindah-pindah antara situs chord penuh iklan (dengan *auto-scroll* yang sering meleset dan tanpa sinkronisasi audio), tab YouTube terpisah, aplikasi tuner lain, dan catatan teks/PDF. **Kordora menyatukan semuanya dalam satu aplikasi desktop yang cepat, rapi, dan siap dipakai offline.**

### Kelebihan Utama

- **100% *Local-First* & Privat (Tanpa Akun, Tanpa Iklan, Tanpa Langganan)**
  Seluruh koleksi lagu, *sheet* ChordPro, *voicing* kustom, file audio, trek karaoke, dan riwayat latihan tersimpan di database SQLite lokal (`kordora.db`). Setelah lagu tersimpan, semuanya bisa dibuka kapan saja tanpa internet.
- **Latihan *Hands-Free* yang Mengikuti Tempo Lagu**
  Bukan sekadar teks chord statis—**Song Studio** menghadirkan **Live Chord HUD** (*Now / Next / Up Next*), diagram SVG chord yang sinkron langsung di atas lirik, **Auto-Follow** otomatis, pengatur kecepatan audio, **Loop A–B** untuk mengulang bagian sulit, **Metronom BPM**, dan **Focus Mode** tanpa distraksi.
- **Transkripsi Chord AI & Pembuat *Backing Track* Lokal**
  Masukkan file audio lokal atau tautan YouTube untuk mendeteksi chord otomatis (**BTC Transformer**, **CREMA ONNX**, atau mode cepat **Chroma DSP**), memisahkan vokal agar jadi *backing track* gitar (**Demucs**), mencari lirik (**LRCLIB**), atau menyelaraskan lirik polos ke audio (**Whisper + Silero VAD**)—lengkap dengan editor timeline untuk koreksi manual per segmen.
- **Mesin Teori Gitar Sungguhan (Bukan Gambar Chord Statis)**
  Setiap diagram dihitung dinamis untuk **58 kualitas chord** dan **6 preset tuning** (*Standard*, *Drop D*, *Half-Step Down*, *DADGAD*, *Open G*, *Open D*) + *custom tuning*. Ubah **Capo**, **Transpose**, **Easy Chords** (penyederhanaan untuk pemula), atau aktifkan **Left-Handed Mode**, dan seluruh diagram langsung menyesuaikan secara akurat.
- **Desain Studio Nyaman di Mata (Standar OKLCH)**
  Tersedia mode terang *Warm Studio Paper* (nyaman dibaca lama) dan mode gelap *Midnight Amp* (ideal untuk latihan malam/panggung), lengkap dengan **5 palet aksen OKLCH** (*Cobalt*, *Sunburst*, *Emerald*, *Violet*, *Crimson*).
- **Aplikasi Desktop Native yang Ringan**
  Dibangun di atas **Tauri v2 + Rust** memakai WebView bawaan OS tanpa membundel mesin browser terpisah, sehingga ringan dan responsif.

---

## Perbandingan Singkat

| Kebutuhan | Situs Chord / Aplikasi Umum | Kordora |
| :--- | :--- | :--- |
| **Membaca Chord Sambil Bermain** | Teks statis, penuh iklan, tebak kecepatan scroll | Diagram tersinkronisasi ketukan + Live Chord HUD + Loop A–B |
| **Audio & *Backing Track*** | Buka tab YouTube/player terpisah | Pemutar audio terintegrasi + hapus vokal lokal (Demucs) |
| **Akses Offline & Kepemilikan Data** | Wajib login/berlangganan, data di cloud | 100% SQLite lokal (`WAL + FTS5`), bebas ekspor `.cho` |
| **Gitaris Kidal & *Alt Tuning*** | Gambar statis (umumnya hanya *Standard* tangan kanan) | *Solver* SVG dinamis untuk 6+ tuning & **Left-Handed Mode** penuh |
| **Chord Salah / Lirik Tidak Pas** | Terpaksa ikut versi komunitas yang keliru | Editor timeline langsung, tukar chord, & geser *offset* ms lirik |

---

## 6 Ruang Kerja di Kordora

1. **Library** — Cari lagu instan dengan *full-text search*, impor `.cho`/`.chopro`/`.crd`/`.txt` (ChordPro), `.kordora.json`, file audio lokal, atau URL YouTube.
2. **Song Studio** — Latihan lagu dengan diagram chord tersinkronisasi, Live Chord HUD, **Capo & Transpose** (*sounding key*), **Easy Chords**, **Auto-Follow**, **Focus Mode**, tombol vokal karaoke **Demucs**, editor ChordPro, serta editor segmen timeline.
3. **Chord & Fret Lab** — Jelajahi variasi bentuk chord di sepanjang *neck*, peta **7 tangga nada/mode**, **Reverse Chord Finder** (klik fret untuk menebak nama chord), pratinjau audio petikan/genjrengan, dan **Real-Time Pitch Tuner**.
4. **Collections** — Simpan *voicing* favorit atau fingering kustom buatan sendiri ke dalam koleksi pribadi.
5. **Practice** — Catat durasi sesi latihan dengan timer bawaan, tulis catatan progres, dan pantau konsistensi harian lewat *heatmap* aktivitas.
6. **Settings** — Atur tema Terang/Gelap, 5 palet OKLCH, *tuning* bawaan & mode kidal, pilihan mesin AI chord/lirik, instalasi `yt-dlp`, serta pengelolaan cache penyimpanan lokal.

---

## Arsitektur & Panduan Pengembang

### Stack Teknologi

- **Frontend:** React 19, TypeScript, Vite, CSS Modules dengan token warna OKLCH (`src/styles/tokens.css`), ikon Lucide, Web Audio API (`src/audio/webAudioEngine.ts`).
- **Core Desktop:** Tauri v2, Rust (edisi 2024), `rusqlite` (SQLite terintegrasi mode **WAL** + indeks **FTS5**), `reqwest` (`rustls-tls`), `tauri-plugin-opener`.
- **Bridge AI & Media Lokal Opsional (`src-tauri/python/`):**
  - Deteksi chord (`analyze_audio.py`): `puar-playground/btc-chord`, `crema_chords.onnx`, serta *fallback* cepat Chroma DSP (`ffmpeg` + `numpy`)
  - Pemisah vokal/instrumen (`separate_karaoke.py`): `demucs` (`htdemucs`)
  - Pencarian & sinkronisasi lirik (`align_lyrics.py`, `src-tauri/src/lyrics.rs`): LRCLIB + `stable-whisper` (`stable-ts`) & `silero-vad`
  - Pengelola unduhan model (`manage_models.py`) + pipeline media `yt-dlp` & `ffmpeg`

### Struktur Proyek

```text
Kordora/
├── assets/screenshots/     # Pratinjau README (tidak ikut masuk bundle aplikasi)
├── public/                 # Aset web statis (favicon & logo sidebar kordora.svg)
├── src/
│   ├── audio/              # Synth gitar Web Audio, metronom & tuner real-time
│   ├── components/         # Komponen UI dasar, sidebar & diagram chord/fretboard SVG
│   ├── domain/             # Engine teori musik, solver voicing, parser ChordPro & LRC
│   ├── lib/                # Bridge IPC Tauri bertipe ketat (kordoraApi)
│   ├── styles/             # Gaya global & token tema/palet warna OKLCH
│   └── views/              # 6 ruang kerja studio desktop
├── src-tauri/
│   ├── icons/              # Ikon aplikasi desktop (.ico, .icns, PNG & sumber SVG)
│   ├── migrations/         # Skema SQLite & setup FTS5
│   ├── python/             # Skrip AI & pemrosesan audio lokal
│   └── src/                # Command Rust, lapisan DB, bridge analyzer & impor YouTube
├── index.html
└── package.json
```

### Prasyarat & Perintah Pengembangan

- **Prasyarat:** Node.js + npm, toolchain Rust (`rustup` / `cargo`), dan dependensi OS Tauri v2 (WebView2 & MSVC Build Tools di Windows). Opsional untuk analisis AI & impor YouTube: `ffmpeg`, Python `.venv` (`numpy`, `transformers`, `torch`, `demucs`, `stable-ts`), dan `yt-dlp` (bisa diunduh dari **Settings**).

```bash
# Pasang dependensi frontend
npm install

# Jalankan unit test & UI test (Vitest)
npm test

# Type-check TypeScript dan build aset frontend
npm run build

# Jalankan aplikasi desktop dalam mode pengembangan
npm run tauri dev

# Build paket installer desktop untuk distribusi
npm run tauri build
```

Pengujian backend Rust:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

---

## Lisensi

Proyek ini dilisensikan di bawah **GNU General Public License v3.0 (GPL-3.0)** — lihat file [LICENSE](LICENSE) untuk ketentuan lengkapnya.
