<div align="center">

<img src="src-tauri/icons/icon.png" alt="Kordora App Icon" width="96" height="96" />

# Kordora

**Local-First Desktop Guitar Studio, Chord Lab & AI Transcription**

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

**English** · [Bahasa Indonesia](README.id.md) · [简体中文](README.zh-CN.md)

</div>

---

## What Is Kordora?

**Kordora** is a desktop workstation built specifically for guitarists and musicians who want one distraction-free place to **learn songs, analyze audio chords, explore fretboards, and practice consistently**—all stored locally on your own computer.

<div align="center">
  <img src="assets/screenshots/song-studio.png" alt="Kordora Song Studio (Light) — synchronized chord diagrams, karaoke sweep, Pinyin romanization, live chord HUD, and Edit inspector" width="100%" />
</div>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/song-studio-dark.png" alt="Song Studio Dark Mode — Midnight Amp theme, Play tab with Chord & Lyric Offset, and Chord Inspector" /><br />
      <sub><strong>Song Studio (Midnight Amp)</strong> — Capo, Transpose, Lyric &amp; Chord Offset, and Chord Inspector</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/library.png" alt="Kordora Library — 52-song grid with album art, Continue Practice banner, and filter dropdowns" /><br />
      <sub><strong>Library</strong> — Album-art grid, full-text search, and custom filters</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/chord-lab.png" alt="Chord & Fret Lab — dynamic voicings across tunings" /><br />
      <sub><strong>Chord &amp; Fret Lab</strong> — Dynamic voicing solver across 6+ tunings</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/tuner.png" alt="Real-Time Guitar Tuner" /><br />
      <sub><strong>Real-Time Tuner</strong> — Pitch detection &amp; reference tones</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="assets/screenshots/settings-ai.png" alt="Settings AI & Audio tab — chord engines, Demucs, Whisper, and romanization dictionaries" width="70%" /><br />
      <sub><strong>Settings (AI &amp; Audio)</strong> — Manage chord engines, Demucs, Whisper, and optional romanization dictionaries</sub>
    </td>
  </tr>
</table>

---

## Why Use Kordora?

Most guitarists bounce between clutter-filled chord websites (pop-up ads, wrong autoscroll speeds, no audio sync), separate YouTube tabs, basic tuner apps, and PDF/text files. **Kordora replaces that fragmented workflow with a single offline-ready desktop studio.**

### Key Advantages

- **100% Local-First & Private (No Accounts, No Ads, No Paywalls)**
  Your songs, ChordPro sheets, custom voicings, downloaded audio, karaoke stems, and practice logs live inside a local SQLite database (`kordora.db`) on your machine. Once set up, your entire library works offline.
- **Hands-Free Practice That Actually Follows the Music**
  Instead of fighting static text tabs, **Song Studio** pairs a **Live Chord HUD** (*Now / Next / Up Next*) with synchronized chord diagrams directly above the lyrics, **Auto-Follow** scrolling, playback speed control, **A–B loop** sections, **BPM metronome**, and a zero-clutter **Focus Mode**.
- **Built-In Local AI Transcription, Word-Sync Lyrics & Backing Tracks**
  Drop in a local audio file or YouTube link to automatically detect chords (**BTC Transformer**, **CREMA ONNX**, or fast **Chroma DSP**), strip vocals for backing-track/karaoke practice (**Demucs**), fetch **word-synced lyrics** (**Unison**, **NetEase**, **LRCLIB**) with karaoke sweep and offline Japanese **romanization** (optional **IPADIC + UniDic** dictionary), or auto-align plain lyrics to audio with **Whisper word-level timestamps** (`stable-whisper`) — with manual timeline editing and precise ms lyric offset.
- **Real Guitar Music Engine (Not Static Chord Images)**
  Every chord diagram is dynamically computed across **58 chord qualities** and **6 tunings** (*Standard*, *Drop D*, *Half-Step Down*, *DADGAD*, *Open G*, *Open D*) plus custom tunings. Flip **Capo**, **Transpose**, **Easy Chords** (beginner-friendly simplification), or **Left-Handed Mode**, and every diagram updates cleanly in real time.
- **Calm, Eye-Friendly Studio Design (OKLCH)**
  Switch effortlessly between *Warm Studio Paper* (glare-free light mode for daytime sheet reading) and *Midnight Amp* (dark mode for night/stage practice), with **5 curated OKLCH accent palettes** (*Cobalt*, *Sunburst*, *Emerald*, *Violet*, *Crimson*) plus optional **From the Cover** album-art accents.
- **Native Desktop Performance**
  Built with **Tauri v2 + Rust** using the OS WebView instead of bundling a separate browser runtime, keeping startup responsive and system overhead low.

---

## How It Compares

| Need | Typical Chord Websites / Apps | Kordora |
| :--- | :--- | :--- |
| **Reading Chords While Playing** | Static text, annoying ads, fixed scroll guess | Beat-synced chord diagrams + Live Chord HUD + A–B Loop |
| **Audio & Backing Tracks** | Separate YouTube/player tab | Integrated audio player + local Demucs vocal removal |
| **Offline Access & Ownership** | Account/subscription required, cloud-only | 100% local SQLite (`WAL + FTS5`), full `.cho` export |
| **Left-Handed & Alt Tunings** | Static PNG diagrams (often Standard right-hand only) | Dynamic SVG solver for 6+ tunings & first-class Left-Handed Mode |
| **Wrong Chords / Lyric Offset** | Stuck with community mistakes | Full inline timeline editor, chord swapper, & ms lyric offset |

---

## Inside the 6 Workspaces

1. **Library** — Search songs instantly with full-text search, custom filter/sort dropdowns, import `.cho`/`.chopro`/`.crd`/`.txt` (ChordPro), `.kordora.json`, local audio files, or YouTube URLs with live import progress and delete confirmation.
2. **Song Studio** — Play along with album-cover header, synchronized chord diagrams, word-sync karaoke sweep, optional Japanese romanization, Live Chord HUD, **Capo & Transpose** (with sounding-key readout), **Easy Chords**, **Auto-Follow**, **Focus Mode**, and a **3-tab Inspector** (**Play** · **AI & Sync** · **Edit**) with editable ms lyric offset and **Demucs** vocal toggle.
3. **Chord & Fret Lab** — Unified tabbed workspace for **Chord & Voicings** (with save confirmation), **Scale Fretboard** (7 scales/modes + legend), **Reverse Chord Finder** (click matches to inspect voicings), and **Real-Time Pitch Tuner**.
4. **Collections** — Filter by tuning, sort saved chords, audition strums, and remove voicings safely with confirmation.
5. **Practice** — Track **Sessions**, **Total Time**, **Active Days**, and **Current Streak**, time live sessions, log validated entries, and review a 26-week activity heatmap.
6. **Settings** — 4 focused horizontal tabs (**General** · **AI & Audio** · **Storage** · **About**) with search, clickable readiness cards, downloadable `yt-dlp`, **FFmpeg/ffprobe**, AI models, and **IPADIC + UniDic** romanization dictionary, plus a separated **Danger Zone**.

---

## Architecture & Developer Guide

### Tech Stack

- **Frontend:** React 19, TypeScript, Vite, CSS Modules with OKLCH design tokens (`src/styles/tokens.css`), Lucide icons, Web Audio API (`src/audio/webAudioEngine.ts`).
- **Desktop Core:** Tauri v2, Rust (2024 edition), `rusqlite` (bundled SQLite with **WAL** mode and **FTS5** search), `reqwest` (`rustls-tls`), `tauri-plugin-opener`.
- **Optional Local AI & Media Bridge (`src-tauri/python/`):**
  - Chord recognition (`analyze_audio.py`): `puar-playground/btc-chord`, `crema_chords.onnx`, and `ffmpeg` + `numpy` Chroma DSP fallback
  - Stem separation (`separate_karaoke.py`): `demucs` (`htdemucs`)
  - Lyrics lookup, romanization & alignment (`align_lyrics.py`, `src-tauri/src/lyrics.rs`, `src-tauri/src/romanization.rs`): Unison, NetEase, and LRCLIB word-sync fetchers, `lindera` IPADIC + UniDic Japanese romanizer, optional **CC-CEDICT** Mandarin Pinyin dictionary (tone marks toggle), and `stable-whisper` (`stable-ts`) word-level alignment (auto-detects Japanese, Mandarin, Korean, and Latin lyrics)
  - Model cache downloader (`manage_models.py`) + `yt-dlp` & `ffmpeg` media pipeline

### Project Structure

```text
Kordora/
├── assets/screenshots/     # README previews (excluded from app bundle)
├── public/                 # Static web assets (kordora.svg favicon & sidebar mark)
├── src/
│   ├── audio/              # Web Audio guitar synth, metronome & pitch tuner
│   ├── components/         # Shared UI primitives, sidebar & SVG chord/fretboard diagrams
│   ├── domain/             # Music theory engine, voicing solver, ChordPro & LRC parsers
│   ├── lib/                # Typed Tauri IPC bridge (kordoraApi)
│   ├── styles/             # Global CSS & OKLCH theme/palette tokens
│   └── views/              # 6 studio workspaces (Library, Studio, Lab, Collections, Practice, Settings)
├── src-tauri/
│   ├── icons/              # Desktop app icons (.ico, .icns, PNGs & source SVGs)
│   ├── migrations/         # SQLite schema & FTS5 setup (songs, collections, setlists, practice_logs, settings)
│   ├── python/             # Local AI & audio scripts
│   └── src/                # Rust commands, SQLite layer, analyzer bridge & YouTube importer
├── index.html
└── package.json
```

### Prerequisites & Commands

- **Prerequisites:** Node.js + npm, Rust toolchain (`rustup` / `cargo`), and Tauri v2 OS build dependencies (WebView2 & MSVC Build Tools on Windows). Optional for AI & YouTube import: `ffmpeg`/`ffprobe`, Python `.venv` (`numpy`, `transformers`, `torch`, `demucs`, `stable-ts`), `yt-dlp`, and the offline Japanese romanization dictionary (all downloadable from **Settings**).

```bash
# Install frontend dependencies
npm install

# Run frontend unit & UI tests (Vitest)
npm test

# Type-check TypeScript and build frontend assets
npm run build

# Run the desktop app in development mode
npm run tauri dev

# Build distributable desktop bundle
npm run tauri build
```

Rust backend checks:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

---

## License

This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see the [LICENSE](LICENSE) file for full details.
