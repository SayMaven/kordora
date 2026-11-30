# Kordora — Catatan Awal & Analisa Arsitektur

> **Status:** Draft Catatan Awal (Fase Eksplorasi & Bedah Konsep)  
> **Versi Awal:** `v0.0.0` (*Greenfield* — dibangun bersih dari nol di `f:\CODE\Repo\Kordora`, bukan *fork* langsung dari proyek lain)  
> **Tanggal:** 30 November 2026  
> **Referensi UI/Arsitektur:** `F:\CODE\forking\guitar-chordex`  
> **Referensi Konsep:** `https://www.ufret.jp/song.php?data=8139` (U-FRET)

---

## 1. Visi & Fitur yang Diinginkan

Kordora dirancang sebagai software musik (fokus utama gitar) yang menggabungkan:
1. **Alat Belajar & Latihan:** Memahami chord, skala, progresi, dan tracking kebiasaan latihan.
2. **Koleksi Chord & Lagu:** Tempat menyimpan chord, library lagu pribadi, dan setlist.
3. **Eksperimen Teori & Fretboard:** Ganti tangga nada (*scale*), eksplorasi fret, *transpose*, *virtual capo*, dan *voicing* alternatif.
4. **AI Chord Detection:** Deteksi chord lagu dari audio secara akurat menggunakan model AI.
5. **Integrasi Sumber Terpercaya:** Terhubung dengan sumber data musik/chord yang kredibel.
6. **YouTube Audio + Chord Extraction:** Mengunduh sumber audio dari YouTube sekaligus menghasilkan/menyinkronkan chord-nya.

---

## 2. Hasil Analisa Referensi Konsep: U-FRET (`ufret.jp/song.php?data=8139`)

Hasil inspeksi jaringan dan aset *client-side* menggunakan **REA (Reverse Engineering Anything)** menunjukkan bagaimana U-FRET membangun pengalaman pengguna:

### Mekanisme Inti yang Diamati
- **Parser & Penjajaran Lirik + Chord (`convert_chord_pro.js`)**:
  - Mengubah teks mentah *chord-over-lyric* menjadi baris chord dan baris lirik yang sejajar.
- **Transposisi & Multi-Instrumen (`uczighmauichopc.min.js`)**:
  - `keyChange()` melakukan transposisi berdasarkan 12 *pitch class* (array *sharp* `C, C#, D...` dan *flat* `C, D♭, D...`).
  - Mendukung pergantian tampilan instrumen secara dinamis: **Guitar** (`/chord_pc/`), **Ukulele** (`/chord_data_ukulele/`), **Piano** (`/chord_data_piano/`), **Bass** (`/chord_data_bass/`), dan **Power Chords** (`/chord_data_power/`).
- **Utilitas Latihan (`song-function.js`, `auto-scroll.js`, `bpm-scroll.js`, `metronome.js`)**:
  - **Auto-Scroll**: Tersedia mode kecepatan manual dan mode sinkronisasi **BPM** (`bgmScroll`).
  - **Metronome**: Menggunakan **Web Audio API** (`audioContext`, `nextNoteTime`, `timerWorker`) untuk ketepatan tempo.
  - **Kontrol Lagu**: Pengaturan **Capo**, **Transpose Key**, mode **Beginner/Easy**, *speed slider*, favorit, dan sinkronisasi **YouTube Video**.

### Kelebihan & Kekurangan U-FRET untuk Diadaptasi
- **Kelebihan (Ambil Konsepnya):** Alur *hands-free* saat bermain (auto-scroll + BPM + capo + transpose + YouTube sync) sangat ramah musisi.
- **Kekurangan (Jangan Ditiru):** Masih berbasis jQuery + PHP *server-rendered* dan menggunakan gambar PNG statis per diagram chord, sehingga kurang fleksibel untuk eksperimen fret/voicing interaktif.

---

## 3. Hasil Analisa Referensi Desain & Kode: `guitar-chordex`

Hasil inspeksi codebase `F:\CODE\forking\guitar-chordex`:

### Tech Stack & Arsitektur
- **Frontend:** React 18, TypeScript (`strict`), Vite 5, CSS Modules + Design Tokens (`src/styles/tokens.css`).
- **Testing:** Vitest 2 + Testing Library (fokus TDD pada logika domain).
- **Cross-Platform:** Capacitor 8 (Web + Android + iOS dari satu codebase).
- **Backend / Sync:** Supabase (Postgres, Auth, RLS, dan *offline-first sync queue*).

### Hal Penting yang Layak Diadopsi ke Kordora
1. **Pure Domain Layer (`src/domain/`):**
   - Seluruh logika musik terpisah dari UI React:
     - 58 *chord quality* (`types.ts`)
     - Geometri diagram SVG dinamis (`diagram.ts`)
     - Generator *voicing* CAGED/Open/Barre (`voicing.ts`, `voicing-shapes.ts`)
     - *Diatonic 7-chord* per key (`diatonic.ts`)
     - Visualisasi *scale fretboard* (`scale.ts`: major, minor, majpent, minpent, blues)
     - *Slash chords* (`slash.ts`), *chord search/parser* (`searchChords.ts`, `parseChordName.ts`), dan *measure-based sheet builder* (`sheet.ts`).
2. **Desain Minimalis & Bersih (`tokens.css`):**
   - Latar putih (`#fff`), panel abu hangat (`#f7f7f5`), aksen biru (`#0052cc`), font `Inter` + `JetBrains Mono`.
   - Tata letak: `Sidebar` + `Header` + `Viewport` (`Home`, `Dictionary`, `Scales`, `Practice`, `Builder`, `ChordDetail`).
3. **Gamifikasi Belajar:**
   - *Grass heatmap* (ala GitHub), *drill checklist*, dan *practice journal* untuk membangun kebiasaan latihan.

### Celah di `guitar-chordex` (Ruang Inovasi Kordora)
- Belum ada **Audio Playback / Strum Engine / Metronome**.
- Belum ada **Song Chord Sheet** lengkap (lirik + chord berjalan + capo + transpose + auto-scroll + sync audio/video).
- Masih terbatas pada gitar 6 senar dan antarmuka berbahasa Korea.

---

## 4. Analisa Mendalam & Pertimbangan per Fitur

### A. Alat Belajar, Koleksi Chord, & Eksperimen Tangga Nada/Fret
- **Kelayakan:** 100% bisa berjalan **client-side & offline-first**.
- **Rekomendasi Teknis:**
  - Gunakan **SVG Dinamis** (seperti `guitar-chordex`) agar mendukung *custom tuning*, *left-handed mode*, dan berbagai jumlah senar (gitar, bass, ukulele).
  - Tambahkan **Web Audio API / SoundFont** agar setiap chord, fret, atau skala bisa langsung dibunyikan (*strum* / *arpeggio*).
  - Tambahkan **Reverse Chord Finder** (klik nada di fretboard -> sistem mendeteksi nama chord-nya) untuk kebutuhan eksperimen.

### B. Deteksi Chord Lagu dengan Model AI
- **Realita Teknis:** Analisis chord di browser (JS) kurang akurat untuk audio multi-instrumen/distorsi. Akurasi tinggi membutuhkan **Python backend / local worker**.
- **Pipeline yang Disarankan:**
  1. **Audio Pre-processing / Source Separation (Opsional):** Menggunakan **Demucs** untuk memisahkan instrumen harmonik (gitar/piano/bass) dari vokal dan drum.
  2. **Beat & Tempo Tracking:** Menggunakan **Madmom** atau **Librosa** untuk memetakan *beat grid* dan BPM.
  3. **Chord Recognition:** Model *Audio-to-Chord* (misalnya **BTC / Bi-directional Transformer for Chord Recognition** atau **Chordino / NNLS Chroma**) untuk menghasilkan JSON berisi `(start_time, end_time, chord_label, confidence)`.
  4. **Human-in-the-loop Editor:** Sediakan UI agar pengguna bisa mengoreksi chord hasil AI jika ada bagian yang meleset.

### C. Integrasi dengan Sumber-Sumber Terpercaya
- **Risiko:** Sebagian besar situs chord populer (U-FRET, Ultimate Guitar, dll.) tidak menyediakan API publik, memblokir *scraping*, dan memiliki isu hak cipta/ToS.
- **Rekomendasi:**
  - Gunakan **Unified Internal Format** (misal standar **ChordPro** + **Timestamp Sync JSON**).
  - Prioritaskan sumber yang ramah API/legal untuk metadata & lirik: **MusicBrainz**, **Spotify API** (metadata/key/tempo), **Genius** (lirik), serta dukungan impor format standar (`.cho`, `.chordpro`, Guitar Pro `.gp*`, MusicXML).
  - Untuk referensi web eksternal, posisikan sebagai **User-initiated Importer** (pengguna memasukkan URL atau paste teks secara manual), bukan *crawling* massal di server.

### D. Unduh Source Audio YouTube + Chord-nya
- **Realita Teknis:** Sangat memungkinkan menggunakan `yt-dlp` + `ffmpeg` untuk ekstraksi audio lalu diteruskan ke pipeline AI Chord Detection.
- **Risiko Hukum & Operasional (PENTING):**
  - Menyediakan fitur download MP3 YouTube dari **server publik (SaaS)** berisiko melanggar **YouTube ToS**, terkena blokir IP server, dan melanggar **hak cipta** jika file audio disimpan/didistribusikan ulang.
- **Dua Opsi Aman:**
  - **Opsi 1 — Web App / SaaS (Paling Aman):** Putar video/audio langsung melalui **YouTube IFrame Player API** (seperti U-FRET). Server hanya menyimpan/menyajikan **JSON timestamp chord** (bukan file audio MP3-nya).
  - **Opsi 2 — Desktop App (Tauri / Electron) atau Local Companion:** Proses `yt-dlp` + `ffmpeg` + AI berjalan **secara lokal di perangkat pengguna sendiri** (*self-hosted / local-first*), sehingga tidak ada distribusi file berhak cipta melalui server pusat.

---

## 5. Keputusan Fondasi Teknologi & Arsitektur (Terkunci)

- **Target Platform Utama:** **Desktop-First (Windows, macOS, Linux)** menggunakan **Tauri v2 + Rust** (ringan, akses filesystem penuh, aman untuk eksekusi lokal `yt-dlp` & AI tanpa membebani server cloud).
- **Potensi Lintas Platform:** Codebase **React + TypeScript** (UI & *Music Domain Engine*) bersifat portabel dan dapat diperluas ke **Web / Mobile** (via Tauri v2 Mobile atau Capacitor) sebagai *companion app* yang sinkron via **Supabase** atau jaringan lokal.

### Pembagian Peran 3 Lapisan
1. **Frontend — React 18+ · TypeScript (strict) · Vite · CSS Modules (`tokens.css`):**
   - UI/UX mengadaptasi desain bersih `guitar-chordex` + *Song Player* ala U-FRET.
   - **Music Domain Engine (Pure TS):** Teori musik, 58+ *chord quality*, *voicing* CAGED, *scale fretboard*, *reverse chord finder*, transpose, *virtual capo*, parser ChordPro, dan rendering SVG dinamis.
   - **Audio Interaktif Ringan:** Web Audio API / Tone.js (*strum* chord, metronome, sinkronisasi timeline lagu).
2. **Native Core — Rust (Tauri v2):**
   - **Orkestrator Sidecar:** Menjalankan `yt-dlp`, `ffmpeg`, dan *Python AI Worker*, serta mengirim *progress* real-time ke UI via Tauri Events.
   - **Local Database (SQLite):** Menyimpan koleksi chord, lagu, hasil transkripsi AI, setlist, dan riwayat latihan (*offline-first*).
   - **File & Cache Manager:** Mengelola audio lokal dan *stem* hasil pemisahan instrumen.
   - **Ekspansi Masa Depan:** Native Audio/MIDI latensi rendah (`cpal`, `rodio`, `midir`) untuk *Guitar Tuner* atau deteksi input gitar langsung.
3. **AI & Audio Worker — Python 3.11+ (Sidecar / Local Service):**
   - **Pipeline AI:** `yt-dlp` + `ffmpeg` → *Beat/BPM Tracking* (Librosa/Madmom) → *Chord Recognition* (Transformer/BTC atau NNLS Chroma), opsional *Source Separation* (**Demucs**).
   - **Strategi Distribusi & Performa:**
     - Installer inti Kordora tetap kecil (~15–30 MB); *AI & Audio Engine* (`yt-dlp`, `ffmpeg`, runtime/model AI) diunduh **on-demand** dari dalam aplikasi.
     - Menyediakan **2 Mode Analisis**: **Fast Mode** (tanpa Demucs, cepat di CPU biasa) dan **High-Accuracy Mode** (dengan Demucs, lebih akurat untuk lagu band penuh).
     - *(Opsi jangka panjang)*: Export model ke ONNX untuk dijalankan langsung di Rust via `ort`.

```text
[Frontend: React + TypeScript + Vite]
    ├── Music Domain Engine (Pure TS: SVG Chord, Voicing, Scale, Transpose, Capo, ChordPro)
    ├── Audio & Sync Engine (Web Audio Strum/Metronome, Timeline Sync, Auto-Scroll BPM)
    └── UI Views (gaya guitar-chordex + konsep player U-FRET)
          ↕ (Tauri IPC Commands & Events)
[Native Core: Rust (Tauri v2)]
    ├── SQLite Local DB (Songs, Chords, Setlists, Practice Heatmap)
    ├── File & Audio Asset Manager
    └── Sidecar Orchestrator ──▶ [Python AI Worker + yt-dlp + ffmpeg]
```

---

## 6. Keputusan UI/UX, Anti-UI-Slop & Sistem Warna OKLCH (Terkunci)

### Prinsip Visual & Ergonomi
- **Estetika "Precision Music Tool":** Garis batas `1px` tegas, permukaan datar yang bersih, bebas gradient/glassmorphism/shadow berlebihan (mengadaptasi ketenangan visual `guitar-chordex`).
- **Tipografi Fungsional:** `Inter` untuk UI & lirik; `JetBrains Mono` (*tabular-nums*) untuk simbol chord, nomor fret, BPM, dan timestamp agar sejajar presisi.
- **Focus Mode:** Sidebar ramping di sisi kiri dapat dilipat penuh saat bermain lagu.

### Sistem Warna OKLCH (Perceptual Uniformity)
Dirancang agar nyaman dipandang dalam sesi latihan panjang (tanpa `#fff` atau `#000` murni):

| Token Peran | Light Mode (*Warm Studio Paper*) | Dark Mode (*Midnight Amp*) |
| :--- | :--- | :--- |
| **Canvas (Latar Utama)** | `oklch(0.985 0.004 85)` | `oklch(0.160 0.010 85)` |
| **Panel / Sidebar** | `oklch(0.958 0.006 85)` | `oklch(0.200 0.010 85)` |
| **Border (`1px`)** | `oklch(0.890 0.008 85)` | `oklch(0.280 0.010 85)` |
| **Text Primary (Ink)** | `oklch(0.210 0.010 85)` | `oklch(0.920 0.006 85)` |
| **Text Muted** | `oklch(0.480 0.010 85)` | `oklch(0.650 0.008 85)` |
| **Primary Accent** | `oklch(0.500 0.190 258)` | `oklch(0.680 0.160 258)` |
| **Root / Highlight Nada** | `oklch(0.580 0.170 32)` | `oklch(0.720 0.150 32)` |
| **Active Chord Block** | `oklch(0.500 0.190 258 / 0.12)` | `oklch(0.680 0.160 258 / 0.18)` |

### 5 Ruang Utama Aplikasi
1. **Library & Import (Home):** Koleksi lagu, riwayat terakhir, dan *quick-drop* URL YouTube / file audio lokal.
2. **Song Studio *(U-FRET + AI Sync)*:**
   - *Top Sticky Bar:* Capo (`0..11`), Transpose (`-6..+6`), BPM & Metronome, Auto-Scroll, Easy Mode, dan Edit Mode.
   - *Main Canvas:* Lirik + chord sejajar presisi; klik chord → *popover* diagram SVG + bunyi *strum*.
   - *Bottom Docked Player:* Waveform + blok chord sejajar waktu, A-B Loop, *Time-Stretch* (`0.5x–1.25x`), dan *Stem Mixer* (Vokal/Gitar/Bass/Drum).
3. **Chord & Fretboard Lab *(guitar-chordex++)*:** Dictionary & *voicings* (CAGED/Open/Barre), *Scale & Fretboard Explorer* (multi-tuning), dan *Reverse Chord Finder*.
4. **Collections & Progressions:** Chord favorit, *progression/sheet builder*, dan *setlist*.
5. **Practice & Insights:** *Drill checklist*, catatan latihan, dan *Grass Heatmap* 1 tahun.

---

## 7. Keputusan Alur AI, YouTube, Sumber Metadata/Lirik & Unified Song Format (Terkunci)

### A. Unified Song Format (`.kordora.json` — Tahan Edge Case)
Setiap lagu menyatukan 3 lapisan data yang terpisah namun terhubung, termasuk penanganan *edge case* musikal:
- **`formatVersion`:** String versi skema (misal `"1.0"`) di root file untuk memudahkan migrasi data di masa depan.
- **`meta`:** `title`, `artist`, `defaultKey`, `defaultBpm`, `defaultTimeSig`, `capo`, `source` (`youtube` | `local_audio` | `chordpro` | `guitarpro` | `musicxml`), `audioPath`, `audioHash` (*sha256* untuk cache).
- **`tempoAndKeyMap[]`:** Menangani perubahan **time signature**, **BPM**, atau **modulasi key** di tengah lagu: `{ startTime, bpm, timeSig, key }`.
- **`timeline[]`:** Array objek `{ start, end, chord, beat, subBeat, confidence, isUserEdited }` hasil AI atau *tap-sync*. Mendukung *multiple chords* pada beat yang sama (via `subBeat` atau `start` yang lebih rapat) dan chord instrumental tanpa lirik.
- **`sections[]`:** Struktur blok lagu (`Intro`, `Verse`, `Chorus`, `Solo`, `Outro`).
  - Section instrumental (tanpa lirik) tetap valid dengan `lines: []` + `timelineRef: { start, end }` atau daftar *bar chords* langsung.
  - Baris ber-lirik berisi `{ start, tokens: [{ chord, lyric }] }`. `timeline[]` (basis waktu) dan `sections[]` (basis tampilan) dapat berdiri sendiri maupun saling terhubung.

### B. Spesifikasi AI Chord Recognition (Konkret)
- **Fast Mode (Default Ringan / CPU-friendly):**
  - *Beat/Tempo:* `librosa` / `madmom` *beat tracker*.
  - *Chord Model:* **Chordino / NNLS Chroma** (ringan, cepat, ~24–60 kelas chord dasar `maj/min/7/m7/maj7/dim/aug/sus`) atau model ringan **AutoChord / ONNX**. Cocok untuk akustik/pop & preview cepat.
- **High-Accuracy Mode (GPU / Multi-Instrumen):**
  - *Source Separation:* **Demucs (`htdemucs`)** memisahkan `vocals`, `drums`, `bass`, `other` → deteksi chord dijalankan pada gabungan stem harmonik (`bass + other`) untuk menghilangkan gangguan drum/vokal.
  - *Chord Model:* **BTC (Bi-directional Transformer for Chord Recognition)** atau model Transformer ber-kosakata besar (*large-vocabulary chord recognition*) yang mendukung chord kompleks (`7`, `9`, `11`, `sus2/4`, `add9`, `dim7`, `m7b5`, dan *slash/bass inversion* dengan bantuan analisis nada terendah dari stem `bass`).
- **Threshold & Post-Processing:**
  - *Confidence Threshold:* Chord dengan `confidence < 0.55` ditandai di UI (*low-confidence indicator*) agar user tahu bagian mana yang perlu dicek di *Human-in-the-loop Editor*.
  - *Frame Smoothing:* Median filter / *Viterbi-HMM smoothing* antar frame (minimal durasi chord wajar mengikuti *beat grid*) agar chord tidak berkedip cepat karena *noise* sesaat.
  - *Key-Aware Bias (Opsional):* Toggle bagi user untuk memberi bobot prioritas ke chord diatonik dari `key` lagu yang terdeteksi (bisa dimatikan untuk lagu jazz/modulasi kompleks).
- **Ekspektasi Akurasi Realistis:**
  - Lagu akustik/pop bersih: akurasi *root + quality* umumnya tinggi (~80–90%), namun pada lagu band penuh berdistorsi/metal atau *voicing* jazz rapat, AI tetap berpotensi keliru pada ekstensi (`9/11/13`) atau *slash chord*—sehingga **Human-in-the-loop Editor** adalah bagian wajib dari alur kerja.

### C. Manajemen Resource & UX Saat AI Berjalan
- **Deteksi Hardware Otomatis:** Saat startup, Python worker mengecek ketersediaan GPU (**NVIDIA CUDA** / **Apple Silicon MPS** / **DirectML**) dan otomatis *fallback* ke CPU jika tidak tersedia.
- **Progress & Estimasi Waktu:** Rust membaca *stdout* terstruktur dari worker untuk menampilkan progress per tahap (`Downloading → Converting → Separating Stems → Detecting Chords → Post-processing`) beserta estimasi sisa waktu.
- **Pembatalan Aman (*Cancellation*):** Tombol *Cancel* di UI mengirim sinyal ke Rust untuk menghentikan proses `yt-dlp`/`ffmpeg`/Python secara bersih dan menghapus file sementara.
- **Cache Berbasis Hash (`audioHash`):** Jika audio/URL yang sama dianalisis ulang, hasil `timeline[]` dan *stems* diambil dari cache lokal (kecuali user memilih *Re-analyze*).

### D. Pipeline YouTube & Kebijakan Hak Cipta / Local-Only
1. **Alur:** `yt-dlp` (unduh audio + metadata) → `ffmpeg` (konversi `WAV 44.1kHz` untuk AI + `m4a` untuk playback) → Python AI Worker → *Waterfall Enrichment*.
2. **Sikap Hak Cipta & Disclaimer (Tegas di Dalam Aplikasi):**
   - Kordora beroperasi dalam **Mode Local-Only**: seluruh audio hasil unduhan/impor disimpan **hanya di perangkat pengguna**; aplikasi tidak menyimpan, mengunggah, atau mendistribusikan audio berhak cipta ke server mana pun.
   - Tampilkan disclaimer eksplisit saat fitur YouTube/Import digunakan bahwa **pengguna bertanggung jawab penuh** atas konten dan kepatuhan hak cipta/ToS dari sumber yang diunduh atau diimpor.

### E. Import & Export Format (Dengan Prioritas)
- **Prioritas Awal:** ChordPro (`.cho`, `.chopro`), Audio Lokal + `.lrc` (auto-pair jika nama file sama), dan **Smart Text/Tab Importer** (paste manual dari Ultimate Guitar / situs lain — *tanpa scraping otomatis*).
- **Prioritas Menengah:** **Guitar Pro (`.gp3/.gp4/.gp5/.gp7`)** dan **MusicXML**, serta **Export** ke ChordPro, **PDF (lengkap dengan diagram chord SVG)**, dan **MIDI**.

### F. Waterfall Urutan Pencarian Sumber Metadata & Lirik (Configurable Search Order)
Pencarian menggunakan pola *cascading waterfall* (berhenti saat sumber terbaik/tersinkron ditemukan; urutan dapat diatur pengguna), dibagi menjadi dua tier prioritas implementasi:

- **Tier 1 — Stabil & Legal (Prioritas Implementasi Awal):**
  1. **Local files** (`.lrc` / `.txt` / `.cho` di folder yang sama)
  2. **Metadata tags** (ID3 / Vorbis / MP4 embedded tags)
  3. **LRCLIB** (prioritas utama open-source *synced lyrics* `.lrc`)
  4. **MusicBrainz API** (normalisasi metadata artis/judul)
  5. **Genius.com** (via API resmi jika memungkinkan)

- **Tier 2 — Opsional / User-Configured (Diaktifkan sesuai kebutuhan; rawan geo-blocking, perubahan HTML, atau batasan ToS):**
  6. **QQ Music** (mendukung lirik tersinkron)
  7. **NetEase Online Music** (mendukung lirik tersinkron)
  8. **Lyricsify.com** (mendukung lirik tersinkron `.lrc`)
  9. **Bandcamp**
  10. **AZLyrics.com**
  11. **DarkLyrics.com**
  12. **letras.com**
  13. **LyricFind.com**
  14. **Metal-Archives.com**
  15. **SongLyrics.com**

---

## 8. Keputusan Penyimpanan & Skema Database Lokal (Terkunci)

### Strategi Penyimpanan: SQLite + Local Filesystem
- **Database Utama Lokal:** **SQLite** (dikelola oleh Rust via `sqlx` / `rusqlite` dengan mode **WAL** + **FTS5** *Full-Text Search* + dukungan **JSON1**).
- **Aturan Aset Media:** File audio (`.m4a`/`.wav`) dan hasil pemisahan stem **Demucs** **tidak** disimpan sebagai BLOB di SQLite, melainkan di filesystem lokal (`AppData/Kordora/media/<song_id>/`), sementara SQLite hanya menyimpan *path*, durasi, dan statusnya.
- **Jalur Ekspansi Cloud Sync:** Di masa depan, SQLite tetap menjadi sumber utama (*offline-first*), dan **Supabase (PostgreSQL)** dapat ditambahkan di atasnya sebagai *remote sync layer* untuk sinkronisasi lintas perangkat (PC ↔ Mobile).

### Skema 6 Tabel Inti SQLite
1. **`songs`:** `id`, `title`, `artist`, `default_key`, `default_bpm`, `default_time_sig`, `capo`, `duration_ms`, `source_type` (`youtube` | `local_audio` | `chordpro` | `guitarpro` | `musicxml`), `source_url`, `audio_path`, `audio_hash`, `stems_dir`, `analysis_status` (`none` | `pending` | `done` | `error` | `cancelled`), `last_analyzed_at`, `song_json` (`formatVersion`, `tempoAndKeyMap[]`, `timeline[]`, `sections[]`), `created_at`, `updated_at`.
2. **`songs_fts`:** Virtual Table **FTS5** untuk pencarian instan judul, artis, dan lirik.
3. **`chord_collections`:** Menyimpan chord favorit, *custom voicing*, dan progresi eksperimen (`id`, `name`, `frets`, `tuning`, `notes`, `created_at`).
4. **`setlists` & `setlist_items`:** Daftar lagu untuk latihan/manggung (`setlist_id`, `song_id`, `order_index`, `capo_override`, `transpose_override`).
5. **`practice_logs`:** Catatan latihan harian untuk **Grass Heatmap** & *streak* (`id`, `date_str`, `duration_sec`, `song_id`, `drill_name`, `journal_note`).
6. **`app_settings`:** Pengaturan lokal: tema OKLCH (`light`/`dark`), urutan *waterfall* sumber lirik (Tier 1 & Tier 2), *default tuning*, serta lokasi & status *Python AI Engine*.

---

## 9. Prioritas Fitur Tambahan & Mitigasi Risiko

### Prioritas Tinggi (Roadmap Awal–Menengah)
1. **Real-time Tuner:** Dimulai dari versi sederhana berbasis *pitch detection* (Web Audio API atau native Rust `cpal`).
2. **First-Class Left-Handed Mode & Custom Tuning:** Bukan fitur sampingan—harus tertanam langsung di *Music Domain Engine* (diagram SVG, fretboard, dan *voicing* otomatis menyesuaikan).
3. **Human-in-the-Loop Editor yang Nyaman:** UX cepat untuk mengoreksi chord hasil AI (*inline click-to-replace*, *confidence indicator*, geser boundary waktu, dan *tap-sync* lirik).
4. **Export Berkualitas:** Ekspor ke **ChordPro**, **PDF (lengkap dengan diagram chord SVG)**, dan **MIDI**.

### Prioritas Menengah
1. **Multi-Instrument Support:** Gitar, Ukulele, Bass, dan Piano (terinspirasi U-FRET, dirender dinamis via SVG).
2. **Practice Mode dengan Scoring Sederhana:** Umpan balik akurasi chord/tempo via input mikrofon atau *audio interface*.
3. **Progression Generator / Analyzer:** Input `key` + `mood` → saran progresi chord & *roman numeral analysis*.
4. **Adaptive Onboarding:** Jalur antarmuka/tips yang ramah bagi pemula vs *advanced user*.

### Prioritas Rendah / Jangka Panjang
1. **MIDI Input / Output:** Integrasi kontroler MIDI & instrumen eksternal.
2. **Plugin System:** Dukungan *custom scale*, *custom voicing*, atau *custom AI model*.
3. **Cloud Sync Lintas Perangkat:** Sinkronisasi via **Supabase** (Desktop ↔ Mobile).
4. **Ear Training Module:** Latihan tebak interval & chord berbasis audio.

### Risiko Utama yang Perlu Diwaspadai
- **Akurasi AI di Lagu Band Penuh:** Distorsi gitar & *layering* instrumen masih sulit bagi model AI → pemisahan **Fast Mode vs High-Accuracy Mode (Demucs)** adalah pendekatan realistis.
- **Ukuran Installer & On-Demand Engine:** Unduhan model AI/PyTorch/FFmpeg harus dikelola bertahap dengan UX yang transparan agar aplikasi inti tetap ringan.
- **Ketidaksempurnaan Sinkronisasi Lirik Waterfall:** Lirik dari LRCLIB/Genius/dll. sering memiliki jeda/offset berbeda dari audio YouTube → *Human-in-the-loop editor* dengan tombol *global lyric offset (+/- ms)* menjadi krusial.

---

## 10. Status Bedah Konsep Awal (Selesai)

- [x] **Langkah 1 — Fondasi Bahasa, Tech Stack & Lintas Platform:** Terkunci (**Tauri v2 + Rust + React/TS + Python AI Sidecar**).
- [x] **Langkah 2 — Struktur Fitur & Alur UI/UX:** Terkunci (Estetika *Precision Music Tool*, sistem warna **OKLCH**, dan 5 ruang utama).
- [x] **Langkah 3 — Alur AI + YouTube + Trusted Sources & Unified Song Format:** Terkunci (`.kordora.json` v1.0 tahan *edge case*, spesifikasi **Fast/High-Accuracy AI**, manajemen resource, disclaimer *local-only*, dan *waterfall* Tier 1 & Tier 2).
- [x] **Langkah 4 — Skema Database Lokal (SQLite) & Penyimpanan:** Terkunci (**SQLite WAL + FTS5** selaras dengan `.kordora.json` & **Local Filesystem** untuk audio/stems).
- [x] **Langkah 5 — Prioritas Fitur & Mitigasi Risiko:** Terkunci (Roadmap Prioritas Tinggi/Menengah/Rendah & manajemen risiko utama).

### Hal yang Belum Disentuh (Sengaja Ditunda untuk Tahap Berikutnya)
- **Strategi Testing:** Pengujian *Music Domain Engine* (Vitest), *Rust IPC/SQLite*, dan *benchmark/eval* akurasi pipeline AI.
- **Model Distribusi & Bisnis:** Open-source vs *freemium* vs *one-time purchase*.
- **Estimasi Ukuran On-Demand AI Engine:** Perhitungan konkret ukuran unduhan per target (CPU-only vs CUDA vs Apple Silicon MPS).

---

## 11. Pemetaan Skills yang Relevan untuk Eksekusi

Daftar *skills* terpasang yang dipetakan sesuai fase pengembangan Kordora (dimulai dari `v0.0.0`):

### 1. Perencanaan & Skema Data
- `tauri-app-planning` — arsitektur Tauri v2, pemisahan proses, dan daftar izin/plugin.
- `database-schema-designer` & `sql-database-assistant` — DDL SQLite, virtual table FTS5, dan skema migrasi.
- `writing-plans` / `openspec-propose` — memecah cetak biru menjadi task implementasi bertahap.

### 2. Native Core (Tauri v2 & Rust)
- `tauri`, `tauri-setup`, `tauri-scaffold`, `tauri-config` — inisialisasi proyek & konfigurasi Tauri v2.
- `tauri-ipc` — kontrak `tauri::command` dan *event streaming* progress AI/audio.
- `tauri-app-shell` — eksekusi & pembatalan *sidecar* (`yt-dlp`, `ffmpeg`, Python AI).
- `tauri-app-sql` & `tauri-app-file-system` — akses SQLite & folder media lokal yang aman.
- `tauri-security` & `tauri-framework-security` — *Capabilities*, *ACL*, dan *CSP*.
- `rust-best-practices`, `rust-async-patterns`, `rust-testing`, `rust-review` — kualitas kode & testing Rust.
- `tauri-build` — *packaging* dan rilis installer.

### 3. UI/UX, Desain Sistem & Frontend (React + TS)
- `oklch-skill` — palet *Warm Studio Paper* & *Midnight Amp* (APCA/WCAG, bebas *hue drift*).
- `no-ui-slop` — estetika *Precision Music Tool* dan kelengkapan *edge states*.
- `ui-design-system` / `design-md` & `ui-states` — dokumentasi token, tipografi, dan state interaktif.
- `vercel-react-best-practices` & `vercel-composition-patterns` — pola React 18+ berkinerja tinggi.
- `a11y-audit` — aksesibilitas keyboard & kontras layar.
- `performance-profiler` — optimasi rendering waveform, auto-scroll 60fps, dan memori.
- `i18n-localization` — dukungan multibahasa (Indonesia & Inggris) sejak awal.

### 4. Media, Backend Worker & AI Pipeline (Python + FFmpeg)
- `ffmpeg-skill` — konversi audio (`WAV 44.1kHz`), normalisasi, dan pemrosesan stem.
- `senior-ml-engineer` — pipeline Fast Mode vs High-Accuracy Mode (Demucs + Transformer), deteksi GPU/CPU, dan evaluasi akurasi.
- `senior-backend` — arsitektur antrian job Python AI worker, *cancellation*, cache hash, dan *waterfall* lirik.

### 5. Pengujian, Git & Penjaga Kualitas
- `vitest` & `test-driven-development` — pengujian ketat *Music Domain Engine* (chord, voicing, transpose, capo, `.kordora.json`).
- `verification-before-completion` & `code-reviewer` — verifikasi build, test, dan kualitas sebelum lanjut fase berikutnya.
- `commit-craft` & `ci-cd-pipeline-builder` — menjaga histori Git rapi sejak `v0.0.0` dan otomasi build Tauri lintas OS.

### Urutan Pemakaian Saat Mulai Eksekusi
1. **Setup (`v0.0.0`):** `tauri-setup` → `tauri-scaffold` → `oklch-skill` + `design-md` → `database-schema-designer`.
2. **Core Music Engine:** `test-driven-development` + `vitest`.
3. **UI Studio:** `no-ui-slop` + `vercel-react-best-practices` + `tauri-ipc` + `performance-profiler`.
4. **AI & Media:** `tauri-app-shell` + `ffmpeg-skill` + `senior-ml-engineer` + `senior-backend`.

*(Catatan: Tidak perlu instalasi skill tambahan dari marketplace. Domain khusus musik/Web Audio & ChordPro AST akan ditangani langsung lewat pola domain murni ala `guitar-chordex`, dan bisa dibungkus menjadi skill khusus Kordora dengan `write-a-skill` bila diperlukan).*
