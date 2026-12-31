<div align="center">

<img src="src-tauri/icons/icon.png" alt="Kordora 应用图标" width="96" height="96" />

# Kordora

**本地优先的桌面吉他工作室、和弦实验室与 AI 扒谱工具**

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

[English](README.md) · [Bahasa Indonesia](README.id.md) · **简体中文**

</div>

---

## 什么是 Kordora？

**Kordora** 是一款专为吉他手与音乐人打造的桌面工作站，为你提供一个无干扰的一体化环境来**学歌练琴、解析音频和弦、探索指板并持续追踪练习进度**——所有曲库与数据均完全存储在你自己的电脑本地。

<div align="center">
  <img src="assets/screenshots/song-studio.png" alt="Kordora Song Studio（浅色主题）—— 同步和弦图、逐词扫掠、汉语拼音、实时 HUD 与编辑检查器" width="100%" />
</div>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/song-studio-dark.png" alt="Song Studio 深色主题 —— Midnight Amp、歌词与和弦偏移及和弦检查器" /><br />
      <sub><strong>Song Studio（Midnight Amp）</strong> — 变调夹、移调、歌词/和弦偏移与和弦检查器</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/library.png" alt="Kordora 曲库 —— 专辑封面网格、继续练习横幅与自定义筛选" /><br />
      <sub><strong>Library（曲库）</strong> — 专辑封面网格、全文搜索与自定义筛选</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="assets/screenshots/chord-lab.png" alt="和弦与指板实验室 —— 多调弦动态指法" /><br />
      <sub><strong>Chord &amp; Fret Lab</strong> — 覆盖 6+ 种调弦的动态指法求解器</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/screenshots/tuner.png" alt="实时吉他调音器" /><br />
      <sub><strong>Real-Time Tuner</strong> — 实时音高检测与参考音</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="assets/screenshots/settings-ai.png" alt="设置 AI & Audio 标签 —— 和弦引擎、Demucs、Whisper 与注音词典" width="70%" /><br />
      <sub><strong>Settings（AI &amp; Audio）</strong> — 管理 AI 引擎、Demucs、Whisper 与可选词典</sub>
    </td>
  </tr>
</table>

---

## 为什么要选择 Kordora？

平时练琴时，吉他手往往要在充斥广告的网页吉他谱（滚屏节奏不准、无法对齐音频）、单独打开的 YouTube 播放器、外部调音器以及零散文本之间反复切换。**Kordora 把这些分散的步骤整合进一个离线可用的原生桌面工作室。**

### 核心优势

- **100% 本地优先与隐私安全（无需账号、无广告、无订阅锁）**
  你的曲库、ChordPro 谱面、自定义和弦指法、本地音频、消音伴奏与练习日志全部保存在本地 SQLite 数据库（`kordora.db`）中，配置完成后可离线流畅使用。
- **真正跟随音乐节奏的免手动练琴体验**
  告别静态纯文本谱面——**Song Studio** 提供实时和弦 HUD（*当前 / 下一个 / 即将到来*）、紧贴歌词上方的节拍同步和弦图、**Auto-Follow** 自动滚屏、倍速调节、**A–B 循环段落**、**BPM 节拍器**以及零干扰的 **Focus Mode（专注模式）**。
- **内置本地 AI 扒谱、逐词歌词与伴奏分离管线**
  拖入本地音频或粘贴 YouTube 链接即可在本地运行和弦识别（**BTC Transformer**、**CREMA ONNX** 或快速 **Chroma DSP**），使用 **Demucs** 一键消人声生成吉他伴奏，通过 **Unison**、**NetEase** 与 **LRCLIB** 获取**逐词同步歌词**（支持卡拉 OK 进度扫掠与可选 **IPADIC + UniDic** 离线日语罗马音），或用 **Whisper**（`stable-whisper`）生成逐词时间戳——同时支持在时间轴检查器中逐拍微调与精确毫秒歌词偏移。
- **为真实指板设计的吉他乐理引擎（而非静态图片）**
  所有和弦图均按琴颈实时计算，覆盖 **58 种和弦性质**与 **6 种预设调弦**（*Standard*、*Drop D*、*Half-Step Down*、*DADGAD*、*Open G*、*Open D*）及自定义调弦。切换 **Capo（变调夹）**、**移调**、**Easy Chords（新手简化和弦）** 或 **左手模式（Left-Handed Mode）** 时，全谱指法都会即时准确重算。
- **护眼沉静的 OKLCH 工作室界面**
  在适合日间阅读谱面的浅色主题 *Warm Studio Paper* 与适合夜间/舞台练琴的深色主题 *Midnight Amp* 之间一键切换，并提供 **5 套精选 OKLCH 配色板**（*Cobalt*、*Sunburst*、*Emerald*、*Violet*、*Crimson*）以及可选的 **From the Cover** 封面取色强调。
- **原生桌面端轻量体验**
  基于 **Tauri v2 + Rust** 与系统内置 WebView 构建，无需打包独立浏览器内核，启动响应迅速、资源占用更低。

---

## 对比传统工具

| 使用场景 | 常见在线吉他谱站 / 工具 | Kordora |
| :--- | :--- | :--- |
| **边弹边看和弦** | 静态文本、广告干扰、滚屏速度靠猜 | 节拍同步指法图 + 实时 HUD + A–B 段落循环 |
| **原曲对照与伴奏** | 需额外切换 YouTube 或音乐软件 | 内置播放器 + 本地 Demucs 消人声伴奏切换 |
| **离线使用与数据掌控** | 依赖联网登录、付费订阅或云端锁定 | 100% 本地 SQLite（`WAL + FTS5`），支持 `.cho` 自由导出 |
| **左手吉他与特殊调弦** | 静态图片，通常仅限右手标准调弦 | 6+ 种调弦实时求解与原生左手模式支持 |
| **和弦错误或歌词偏移** | 只能将就社区上传的错误版本 | 内置时间轴段编辑、和弦替换与毫秒级歌词偏移校准 |

---

## 6 大核心工作区

1. **Library（曲库）** — 全文秒搜曲目、自定义筛选/排序下拉菜单，支持导入 `.cho` / `.chopro` / `.crd` / `.txt`（ChordPro）、`.kordora.json`、本地音频及 YouTube 链接，并提供清晰导入进度与删除确认弹窗。
2. **Song Studio（歌曲工作室）** — 含专辑封面标题栏、同步和弦图、逐词卡拉 OK 扫掠、可选日语罗马音、实时 HUD、**Capo 与移调**（显示实际发声调性）、**Easy Chords**、**Auto-Follow**、**Focus Mode** 与 **3 标签检查器**（**Play** · **AI & Sync** · **Edit**），支持精确毫秒歌词偏移与 **Demucs** 人声开关。
3. **Chord & Fret Lab（和弦与指板实验室）** — 统一分段导航，涵盖 **Chord & Voicings**（带收藏反馈）、**Scale Fretboard**（7 种音阶/调式与图例）、**Reverse Chord Finder**（点击结果直达全部指法）与 **实时调音器**。
4. **Collections（和弦收藏）** — 支持按调弦筛选、排序、试听扫弦与删除确认弹窗。
5. **Practice（练习记录）** — 统计练习次数、总时长、活跃天数与**连续天数（Current Streak）**，内置计时器、表单校验与可横向滚动的 26 周热力图。
6. **Settings（设置）** — 精简为 4 个横向标签（**General** · **AI & Audio** · **Storage** · **About**），配备搜索框、可点击状态卡片、独立 **Danger Zone**，支持下载 `yt-dlp`、**FFmpeg/ffprobe**、AI 模型与 **IPADIC + UniDic** 罗马音词典。

---

## 技术架构与开发者指南

### 技术栈

- **前端：** React 19、TypeScript、Vite、基于 OKLCH 设计令牌的 CSS Modules（`src/styles/tokens.css`）、Lucide 图标与 Web Audio API（`src/audio/webAudioEngine.ts`）。
- **桌面内核：** Tauri v2、Rust（2024 Edition）、`rusqlite`（内置 SQLite，启用 **WAL** 与 **FTS5** 全文检索）、`reqwest`（`rustls-tls`）、`tauri-plugin-opener`。
- **可选本地 AI 与媒体桥接层（`src-tauri/python/`）：**
  - 和弦识别（`analyze_audio.py`）：`puar-playground/btc-chord`、`crema_chords.onnx` 与 `ffmpeg` + `numpy` Chroma DSP 回退方案
  - 音轨分离（`separate_karaoke.py`）：`demucs`（`htdemucs`）
  - 歌词检索、罗马音与对齐（`align_lyrics.py`、`src-tauri/src/lyrics.rs`、`src-tauri/src/romanization.rs`）：Unison、NetEase 与 LRCLIB 逐词歌词源、`lindera` IPADIC + UniDic 离线日语罗马音、可选 **CC-CEDICT** 汉语拼音词典（支持声调开关），以及 `stable-whisper`（`stable-ts`）逐词对齐（自动识别日/中/韩/拉丁歌词）
  - 模型下载管理（`manage_models.py`）+ `yt-dlp` 与 `ffmpeg` 媒体管线

### 目录结构

```text
Kordora/
├── assets/screenshots/     # README 预览截图（不打包进桌面安装包）
├── public/                 # 静态 Web 资源（kordora.svg 图标与侧边栏标志）
├── src/
│   ├── audio/              # Web Audio 吉他合成器、节拍器与调音器
│   ├── components/         # 通用 UI 组件、侧边栏与 SVG 和弦/指板图
│   ├── domain/             # 乐理引擎、指法求解器、ChordPro 与 LRC 解析器
│   ├── lib/                # 强类型 Tauri IPC 桥接（kordoraApi）
│   ├── styles/             # 全局样式与 OKLCH 主题/配色令牌
│   └── views/              # 6 大桌面工作室视图
├── src-tauri/
│   ├── icons/              # 桌面应用图标（.ico、.icns、PNG 与 SVG 源文件）
│   ├── migrations/         # SQLite 建表脚本与 FTS5 索引配置
│   ├── python/             # 本地 AI 与音频处理脚本
│   └── src/                # Rust 命令层、数据库封装、AI 桥接与 YouTube 导入
├── index.html
└── package.json
```

### 环境要求与开发命令

- **基础要求：** Node.js + npm、Rust 工具链（`rustup` / `cargo`）与 Tauri v2 系统构建依赖（Windows 下需 WebView2 与 MSVC Build Tools）。可选（用于 AI 分析与 YouTube 导入）：`ffmpeg`/`ffprobe`、Python 虚拟环境 `.venv`（`numpy`、`transformers`、`torch`、`demucs`、`stable-ts`）、`yt-dlp` 与离线日语罗马音词典（均可直接在 **Settings** 中下载）。

```bash
# 安装前端依赖
npm install

# 运行前端单元测试与 UI 测试（Vitest）
npm test

# TypeScript 类型检查与前端构建
npm run build

# 以开发模式启动 Tauri 桌面应用
npm run tauri dev

# 打包发布桌面安装包
npm run tauri build
```

Rust 后端测试与静态检查：

```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

---

## 开源协议

本项目基于 **GNU General Public License v3.0 (GPL-3.0)** 协议开源 —— 详情请参阅 [LICENSE](LICENSE) 文件。
