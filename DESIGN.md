# Kordora — Style Reference (`v0.0.0`)

> **Aesthetic:** *Precision Music Tool* — terinspirasi kerapian fungsional `guitar-chordex` dan efisiensi latihan *hands-free* `U-FRET`, tanpa dekorasi *UI slop*.

---

## Tokens — Colors (OKLCH Perceptually Uniform)

Semua warna memakai ruang warna `oklch(L C H)` agar tingkat keterbacaan (*perceptual lightness*) konsisten dan bebas *hue drift*. Mode gelap diturunkan dengan membalik `L` sembari mempertahankan sudut *Hue* (`85°` netral hangat, `258°` biru kobalt, `32°` terakota).

| Role | Light Mode (*Warm Studio Paper*) | Dark Mode (*Midnight Amp*) | Usage |
| :--- | :--- | :--- | :--- |
| `--c-canvas` | `oklch(0.985 0.004 85)` | `oklch(0.160 0.010 85)` | Latar utama viewport |
| `--c-panel` | `oklch(0.958 0.006 85)` | `oklch(0.200 0.010 85)` | Sidebar, bar kontrol, kartu info |
| `--c-surface` | `oklch(0.995 0.002 85)` | `oklch(0.225 0.010 85)` | Kartu interaktif & popover |
| `--c-border` | `oklch(0.890 0.008 85)` | `oklch(0.280 0.010 85)` | Garis struktural `1px` |
| `--c-line` | `oklch(0.930 0.005 85)` | `oklch(0.240 0.008 85)` | Pembatas baris tipis |
| `--c-ink` | `oklch(0.210 0.010 85)` | `oklch(0.920 0.006 85)` | Teks utama & lirik (APCA ≥ 75) |
| `--c-muted` | `oklch(0.480 0.010 85)` | `oklch(0.650 0.008 85)` | Label sekunder, nomor fret |
| `--c-faint` | `oklch(0.630 0.008 85)` | `oklch(0.500 0.008 85)` | Hint, garis senar/fret halus |
| `--c-accent` | `oklch(0.500 0.190 258)` | `oklch(0.680 0.160 258)` | Elemen aktif, chord sedang bunyi, tombol utama |
| `--c-accent-soft` | `oklch(0.500 0.190 258 / 0.12)` | `oklch(0.680 0.160 258 / 0.18)` | Highlight blok chord / item aktif |
| `--c-root` | `oklch(0.580 0.170 32)` | `oklch(0.720 0.150 32)` | Penanda *Root Note* pada fretboard |
| `--c-root-soft` | `oklch(0.580 0.170 32 / 0.14)` | `oklch(0.720 0.150 32 / 0.20)` | Latar halus penanda root |
| `--c-warn` | `oklch(0.620 0.160 75)` | `oklch(0.750 0.140 75)` | Indikator *low-confidence* AI (`< 0.55`) |
| `--c-danger` | `oklch(0.550 0.200 25)` | `oklch(0.680 0.180 25)` | Aksi hapus / error |
| `--g0` .. `--g4` | `oklch(0.93 0.005 85)` → `oklch(0.48 0.14 145)` | `oklch(0.24 0.008 85)` → `oklch(0.70 0.16 145)` | Skala *Practice Grass Heatmap* |

---

## Tokens — Typography

- **UI & Lyrics (`--f-sans`):** `'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif`
- **Chords, Frets, BPM, Timestamps (`--f-mono`):** `'JetBrains Mono', ui-monospace, 'Cascadia Mono', monospace` dengan `font-variant-numeric: tabular-nums`.
- **Type Scale:**
  - `--t-xs`: `11px` / `1.4` (eyebrow, badge, finger numbers)
  - `--t-sm`: `13px` / `1.45` (controls, metadata, table rows)
  - `--t-base`: `15px` / `1.6` (body & lyric lines)
  - `--t-chord`: `14px` / `1.2` bold mono (chord tokens above lyrics)
  - `--t-lg`: `18px` / `1.35` (section titles)
  - `--t-xl`: `24px` / `1.2` (page title, chord detail title)

---

## Tokens — Spacing & Shapes

- **Spacing:** `4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`, `48px`
- **Radii:**
  - `--r-sm`: `6px` (buttons, chord chips, inputs)
  - `--r-md`: `8px` (cards, toolbars, popovers)
  - `--r-lg`: `12px` (featured panels, modal)
  - `--r-pill`: `9999px` (tuner/capo badges, status pills)
- **Borders & Shadows:** Gunakan `1px solid var(--c-border)` alih-alih drop-shadow. Shadow hanya dipakai ringan pada *floating chord popover* (`0 8px 24px oklch(0 0 0 / 0.08)`).

---

## Components & States

- **Buttons:** Primary (`--c-accent` bg, putih teks), Secondary (`--c-surface` bg + `1px` border), Quiet/Ghost (transparan, hover `--c-panel`). Semua interaktif minimal tinggi `32px–36px` dengan `:focus-visible` ring `2px solid var(--c-accent)`.
- **Chord Diagram (SVG):** Presisi matematis; mendukung orientasi **Right-Handed & Left-Handed** serta **Custom Tuning** sebagai warga kelas satu.
- **Empty / Loading / Error States:** Setiap view wajib memiliki state kosong yang informatif dan aksi pemulihan yang jelas (tidak ada layar kosong atau *spinner* tanpa konteks).

---

## Layout

- **Desktop App Shell:** Collapsible Sidebar (`220px` default, `56px` collapsed, atau tersembunyi di **Focus Mode**) + Main Column (`Header 56px` + scrollable Viewport).
- **Focus Mode:** Satu klik (atau shortcut `F`) menyembunyikan sidebar agar layar lega untuk membaca lirik & chord saat bermain gitar.

---

## Do's and Don'ts

- **Do:** Gunakan warna dari `tokens.css` (`oklch`), `1px` border rapi, `tabular-nums` untuk angka/BPM, dan ikon vektor crisp (`lucide-react`).
- **Don't:** Jangan gunakan gradient dekoratif, glassmorphism, glow neon, emoji sebagai ikon UI, atau nilai warna hex/rgb mentah di komponen baru.
