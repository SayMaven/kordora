# Kordora (`v0.0.0`)

Aplikasi desktop gitar & musik *local-first* berbasis **Tauri v2 + Rust + React + TypeScript + SQLite**, memadukan kerapian sistem desain `guitar-chordex` (dengan palet OKLCH *Warm Studio Paper* & *Midnight Amp*) dan alur latihan *hands-free* ala `U-FRET`.

## Fitur yang Sudah Tersedia di `v0.0.0` (Pondasi Inti)

- **Music Domain Engine (`src/domain/`):**
  - 58 *chord quality*, parsing & transposisi chord (termasuk *slash chords*), dan penyederhanaan *Easy Chords*.
  - Solver *voicing* dinamis untuk **Standard**, **Drop D**, **Half-Step Down**, **DADGAD**, **Open G**, dan **Open D**.
  - **Left-Handed Mode** & **Custom Tuning** sebagai warga kelas satu pada diagram SVG dan fretboard.
  - **Reverse Chord Finder**, peta tangga nada (**Scale Fretboard**), dan parser **`.kordora.json` v1.0 / ChordPro**.
- **Audio Engine (`src/audio/webAudioEngine.ts`):**
  - Web Audio *guitar strum* & *plucked note* synth, *metronome* presisi, dan **Real-Time Pitch Tuner** via mikrofon.
- **Native Core & SQLite (`src-tauri/`):**
  - SQLite lokal (mode **WAL** + **FTS5** *Full-Text Search*) untuk tabel `songs`, `songs_fts`, `chord_collections`, `setlists`, `setlist_items`, `practice_logs`, dan `app_settings`.
- **5 Ruang Studio (`src/views/`):**
  - **Library & Import**, **Song Studio** (Capo, Transpose, Auto-Scroll, Metronome, Editor ChordPro, Export `.cho`, Focus Mode), **Chord & Fretboard Lab**, **Collections**, dan **Practice & Insights** (*Grass Heatmap* OKLCH).

## Perintah Pengembangan

```bash
npm install        # Pasang dependensi frontend
npm test           # Jalankan unit & UI tests (Vitest)
npm run build      # Typecheck (tsc) + build produksi Vite
npm run tauri dev  # Jalankan aplikasi desktop Tauri v2
```

Untuk pengujian backend Rust:

```bash
cd src-tauri
cargo test
cargo clippy --all-targets -- -D warnings
```

## Dokumen Referensi Proyek
- [docs/INITIAL_NOTES.md](docs/INITIAL_NOTES.md) — Cetak biru arsitektur, pipeline AI, & roadmap (lokal).
- [DESIGN.md](DESIGN.md) — Panduan desain sistem warna OKLCH & komponen.
