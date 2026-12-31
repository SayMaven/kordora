import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  STARTER_CHORDPRO_SONGS,
  extractPlainLyrics,
  parseChordProToSong,
} from '../domain/songFormat';
import type {
  AnalysisStatus,
  KordoraSong,
  LyricsSyncType,
  SongSourceType,
  TimedLyricLine,
  UnisonCredit,
} from '../domain/types';

export interface AppInfo {
  name: string;
  version: string;
  storageMode: string;
  dbPath: string;
}

export interface SongSummary {
  id: string;
  title: string;
  artist: string;
  defaultKey: string;
  defaultBpm: number;
  defaultTimeSig: string;
  capo: number;
  durationMs: number;
  sourceType: SongSourceType;
  analysisStatus: AnalysisStatus;
  thumbnailPath?: string;
  updatedAt: string;
}

export interface SongRecord extends SongSummary {
  sourceUrl: string;
  audioPath: string;
  audioHash: string;
  stemsDir: string;
  lastAnalyzedAt: string | null;
  songJson: string;
  createdAt: string;
}

export interface YoutubePreviewInfo {
  title: string;
  author: string;
  thumbnailDataUrl: string;
}

export interface SaveSongInput {
  id: string;
  title: string;
  artist: string;
  defaultKey: string;
  defaultBpm: number;
  defaultTimeSig: string;
  capo: number;
  durationMs: number;
  sourceType: SongSourceType;
  sourceUrl: string;
  audioPath: string;
  audioHash: string;
  stemsDir: string;
  thumbnailPath?: string;
  analysisStatus: AnalysisStatus;
  lastAnalyzedAt: string | null;
  songJson: string;
  lyricsText: string;
}

export interface ChordCollectionItem {
  id: string;
  name: string;
  fretsJson: string;
  tuningJson: string;
  notes: string;
  createdAt: string;
}

export interface SaveChordCollectionInput {
  id: string;
  name: string;
  fretsJson: string;
  tuningJson: string;
  notes: string;
}

export interface PracticeLogRecord {
  id: string;
  dateStr: string;
  durationSec: number;
  songId: string | null;
  drillName: string;
  journalNote: string;
  createdAt: string;
}

export interface AddPracticeLogInput {
  id: string;
  dateStr: string;
  durationSec: number;
  songId: string | null;
  drillName: string;
  journalNote: string;
}

export interface AppSettingEntry {
  key: string;
  valueJson: string;
}

export interface MediaToolStatus {
  ytDlp: boolean;
  ffmpeg: boolean;
  ffprobe?: boolean;
  ffmpegSource?: string;
  ytDlpVersion: string;
  ytDlpSource: string;
  python: boolean;
  pythonVersion: string;
  pythonSource: string;
  aiLibsReady: boolean;
  uv: boolean;
}

export interface AiSetupProgressEvent {
  stage: string;
  percent: number;
  message: string;
}

export interface YoutubeProgressEvent {
  stage: string;
  percent: number;
  message: string;
}

export interface AnalysisProgressEvent {
  songId: string;
  stage: string;
  percent: number;
  message: string;
}

export interface LyricsFetchResult {
  source: string;
  syncedLrc: string | null;
  plainLyrics: string | null;
  matchedTitle: string | null;
  matchedArtist: string | null;
  syncType?: LyricsSyncType;
  timedLines?: TimedLyricLine[];
  unisonCredit?: UnisonCredit | null;
}

export interface LyricAlignmentResult {
  syncedLrc: string;
  lineCount: number;
  model: string;
  usedVocalStem: boolean;
  language: string;
  syncType?: 'word' | 'line';
  timedLines?: TimedLyricLine[];
}

export interface InstrumentalTrackResult {
  instrumentalPath: string;
  cached: boolean;
}

export interface StorageCacheInfo {
  appDataDir: string;
  modelCacheDir: string;
  mediaCacheDir: string;
  huggingfaceBytes: number;
  torchBytes: number;
  whisperBytes: number;
  onnxBytes: number;
  modelCacheBytes: number;
  mediaBytes: number;
  stemsBytes: number;
  tmpBytes: number;
  dbBytes: number;
  btcInstalled: boolean;
  cremaInstalled: boolean;
  demucsInstalled: boolean;
  downloadedWhisperModels: string[];
}

export interface LyricsCandidate {
  source: string;
  trackName: string | null;
  artistName: string | null;
  albumName: string | null;
  duration: number | null;
  syncedLrc: string | null;
  plainLyrics: string | null;
  syncType?: LyricsSyncType;
  timedLines?: TimedLyricLine[];
  unisonCredit?: UnisonCredit | null;
}

export interface RomanizationDictStatus {
  installed: boolean;
  path: string;
  sizeBytes: number;
  entryCount: number;
}

export interface RomanizationProgressEvent {
  stage: string;
  percent: number;
  message: string;
}

export function resolveAudioSrc(audioPath?: string): string | null {
  if (!audioPath) return null;
  if (isTauriRuntime()) {
    return convertFileSrc(audioPath);
  }
  return audioPath;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

// LocalStorage fallback so UI tests and Vite web preview work cleanly alongside Tauri desktop.
const LS_PREFIX = 'kordora_v0_';

function readLs<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(LS_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLs<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in fallback mode
  }
}

let cachedMediaTools: MediaToolStatus | null = null;
let pendingMediaTools: Promise<MediaToolStatus> | null = null;
let cachedStorageInfo: StorageCacheInfo | null = null;
let pendingStorageInfo: Promise<StorageCacheInfo | null> | null = null;
const thumbnailCache = new Map<string, string | null>();

export function buildSaveSongInput(
  id: string,
  song: KordoraSong,
  extra?: Partial<Pick<SaveSongInput, 'durationMs' | 'stemsDir' | 'analysisStatus' | 'lastAnalyzedAt'>>,
): SaveSongInput {
  return {
    id,
    title: song.meta.title,
    artist: song.meta.artist,
    defaultKey: song.meta.defaultKey,
    defaultBpm: song.meta.defaultBpm,
    defaultTimeSig: song.meta.defaultTimeSig,
    capo: song.meta.capo,
    durationMs: extra?.durationMs ?? 0,
    sourceType: song.meta.source,
    sourceUrl: song.meta.sourceUrl ?? '',
    audioPath: song.meta.audioPath ?? '',
    audioHash: song.meta.audioHash ?? '',
    stemsDir: extra?.stemsDir ?? '',
    analysisStatus: extra?.analysisStatus ?? 'none',
    lastAnalyzedAt: extra?.lastAnalyzedAt ?? null,
    songJson: JSON.stringify(song),
    lyricsText: extractPlainLyrics(song),
  };
}

export const kordoraApi = {
  async getAppInfo(): Promise<AppInfo> {
    if (isTauriRuntime()) {
      return invoke<AppInfo>('get_app_info');
    }
    return {
      name: 'Kordora',
      version: '0.2.0',
      storageMode: 'browser-fallback',
      dbPath: 'localStorage',
    };
  },

  async listSongs(): Promise<SongSummary[]> {
    if (isTauriRuntime()) {
      return invoke<SongSummary[]>('list_songs');
    }
    return readLs<SongRecord[]>('songs', []);
  },

  async searchSongs(query: string): Promise<SongSummary[]> {
    if (isTauriRuntime()) {
      return invoke<SongSummary[]>('search_songs', { query });
    }
    const q = query.trim().toLowerCase();
    const all = readLs<SongRecord[]>('songs', []);
    if (!q) return all;
    return all.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        s.songJson.toLowerCase().includes(q),
    );
  },

  async getSong(id: string): Promise<SongRecord> {
    if (isTauriRuntime()) {
      return invoke<SongRecord>('get_song', { id });
    }
    const found = readLs<SongRecord[]>('songs', []).find((s) => s.id === id);
    if (!found) throw new Error(`Song '${id}' not found`);
    return found;
  },

  async saveSong(input: SaveSongInput): Promise<SongRecord> {
    if (isTauriRuntime()) {
      return invoke<SongRecord>('save_song', { input });
    }
    const now = new Date().toISOString();
    const record: SongRecord = {
      id: input.id,
      title: input.title,
      artist: input.artist,
      defaultKey: input.defaultKey,
      defaultBpm: input.defaultBpm,
      defaultTimeSig: input.defaultTimeSig,
      capo: input.capo,
      durationMs: input.durationMs,
      sourceType: input.sourceType,
      sourceUrl: input.sourceUrl,
      audioPath: input.audioPath,
      audioHash: input.audioHash,
      stemsDir: input.stemsDir,
      thumbnailPath: input.thumbnailPath ?? '',
      analysisStatus: input.analysisStatus,
      lastAnalyzedAt: input.lastAnalyzedAt,
      songJson: input.songJson,
      createdAt: now,
      updatedAt: now,
    };
    const songs = readLs<SongRecord[]>('songs', []).filter((s) => s.id !== input.id);
    songs.unshift(record);
    writeLs('songs', songs);
    return record;
  },

  async deleteSong(id: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_song', { id });
    }
    const songs = readLs<SongRecord[]>('songs', []).filter((s) => s.id !== id);
    writeLs('songs', songs);
  },

  async listChordCollections(): Promise<ChordCollectionItem[]> {
    if (isTauriRuntime()) {
      return invoke<ChordCollectionItem[]>('list_chord_collections');
    }
    return readLs<ChordCollectionItem[]>('chords', []);
  },

  async saveChordCollection(input: SaveChordCollectionInput): Promise<ChordCollectionItem> {
    if (isTauriRuntime()) {
      return invoke<ChordCollectionItem>('save_chord_collection', { input });
    }
    const item: ChordCollectionItem = {
      ...input,
      createdAt: new Date().toISOString(),
    };
    const all = readLs<ChordCollectionItem[]>('chords', []).filter((c) => c.id !== input.id);
    all.unshift(item);
    writeLs('chords', all);
    return item;
  },

  async deleteChordCollection(id: string): Promise<void> {
    if (isTauriRuntime()) {
      return invoke<void>('delete_chord_collection', { id });
    }
    writeLs(
      'chords',
      readLs<ChordCollectionItem[]>('chords', []).filter((c) => c.id !== id),
    );
  },

  async listPracticeLogs(): Promise<PracticeLogRecord[]> {
    if (isTauriRuntime()) {
      return invoke<PracticeLogRecord[]>('list_practice_logs');
    }
    return readLs<PracticeLogRecord[]>('practice', []);
  },

  async addPracticeLog(input: AddPracticeLogInput): Promise<PracticeLogRecord> {
    if (isTauriRuntime()) {
      return invoke<PracticeLogRecord>('add_practice_log', { input });
    }
    const rec: PracticeLogRecord = {
      ...input,
      createdAt: new Date().toISOString(),
    };
    const logs = readLs<PracticeLogRecord[]>('practice', []);
    logs.unshift(rec);
    writeLs('practice', logs);
    return rec;
  },

  async getSettings(): Promise<AppSettingEntry[]> {
    if (isTauriRuntime()) {
      return invoke<AppSettingEntry[]>('get_settings');
    }
    return readLs<AppSettingEntry[]>('settings', []);
  },

  async saveSetting(key: string, value: unknown): Promise<void> {
    const valueJson = JSON.stringify(value);
    if (isTauriRuntime()) {
      return invoke<void>('save_setting', { key, valueJson });
    }
    const all = readLs<AppSettingEntry[]>('settings', []).filter((s) => s.key !== key);
    all.push({ key, valueJson });
    writeLs('settings', all);
  },

  async ensureStarterData(): Promise<SongSummary[]> {
    const existing = await this.listSongs();
    if (existing.length > 0) return existing;

    for (const starter of STARTER_CHORDPRO_SONGS) {
      const parsed = parseChordProToSong(starter.raw);
      await this.saveSong(buildSaveSongInput(starter.id, parsed));
    }
    return this.listSongs();
  },

  isDesktopApp(): boolean {
    return isTauriRuntime();
  },

  async openExternalUrl(url: string): Promise<void> {
    if (isTauriRuntime()) {
      await openUrl(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  async checkMediaTools(forceRefresh = false): Promise<MediaToolStatus> {
    if (!isTauriRuntime()) {
      return {
        ytDlp: false,
        ffmpeg: false,
        ffprobe: false,
        ffmpegSource: 'missing',
        ytDlpVersion: '',
        ytDlpSource: 'missing',
        python: false,
        pythonVersion: '',
        pythonSource: 'missing',
        aiLibsReady: false,
        uv: false,
      };
    }
    if (!forceRefresh && cachedMediaTools) {
      return cachedMediaTools;
    }
    if (!forceRefresh && pendingMediaTools) {
      return pendingMediaTools;
    }
    pendingMediaTools = invoke<MediaToolStatus>('check_media_tools')
      .then((res) => {
        cachedMediaTools = res;
        return res;
      })
      .finally(() => {
        pendingMediaTools = null;
      });
    return pendingMediaTools;
  },

  async downloadYtDlp(): Promise<MediaToolStatus> {
    if (!isTauriRuntime()) {
      throw new Error('Unduhan yt-dlp hanya tersedia di aplikasi desktop Tauri.');
    }
    const res = await invoke<MediaToolStatus>('download_yt_dlp');
    cachedMediaTools = res;
    return res;
  },

  async downloadFfmpeg(): Promise<MediaToolStatus> {
    if (!isTauriRuntime()) {
      throw new Error('Unduhan FFmpeg hanya tersedia di aplikasi desktop Tauri.');
    }
    const res = await invoke<MediaToolStatus>('download_ffmpeg');
    cachedMediaTools = res;
    return res;
  },

  async setupAiRuntime(): Promise<MediaToolStatus> {
    if (!isTauriRuntime()) {
      throw new Error('Setup AI Runtime hanya tersedia di aplikasi desktop Tauri.');
    }
    const res = await invoke<MediaToolStatus>('setup_ai_runtime');
    cachedMediaTools = res;
    return res;
  },

  async importYoutubeSong(url: string): Promise<SongRecord> {
    if (!isTauriRuntime()) {
      throw new Error(
        'Ekstraksi audio YouTube lokal hanya tersedia saat dijalankan melalui aplikasi desktop Tauri (npm run tauri dev).',
      );
    }
    return invoke<SongRecord>('import_youtube_song', { url });
  },

  async cancelYoutubeImport(): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('cancel_youtube_import');
    }
    return false;
  },

  async analyzeSongAudio(songId: string, useDemucs = false): Promise<SongRecord> {
    if (!isTauriRuntime()) {
      throw new Error('Analisis audio hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<SongRecord>('analyze_song_audio', { songId, useDemucs });
  },

  async listenAnalysisProgress(
    handler: (evt: AnalysisProgressEvent) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<AnalysisProgressEvent>('analysis-progress', (event) => {
        handler(event.payload);
      });
    }
    return () => {};
  },

  async fetchSongLyrics(songId: string): Promise<LyricsFetchResult> {
    if (!isTauriRuntime()) {
      throw new Error('Pencarian lirik LRCLIB hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<LyricsFetchResult>('fetch_song_lyrics', { songId });
  },

  async searchSongLyrics(
    songId: string,
    trackName: string,
    artistName: string,
  ): Promise<LyricsCandidate[]> {
    if (!isTauriRuntime()) {
      throw new Error('Pencarian lirik LRCLIB hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<LyricsCandidate[]>('search_song_lyrics', {
      songId,
      trackName,
      artistName,
    });
  },

  async checkRomanizationDict(): Promise<RomanizationDictStatus> {
    if (!isTauriRuntime()) {
      return { installed: false, path: '', sizeBytes: 0, entryCount: 0 };
    }
    return invoke<RomanizationDictStatus>('check_romanization_dict');
  },

  async downloadRomanizationDict(): Promise<RomanizationDictStatus> {
    if (!isTauriRuntime()) {
      throw new Error('Unduhan kamus romanisasi hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<RomanizationDictStatus>('download_romanization_dict');
  },

  async deleteRomanizationDict(): Promise<RomanizationDictStatus> {
    if (!isTauriRuntime()) {
      throw new Error('Penghapusan kamus romanisasi hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<RomanizationDictStatus>('delete_romanization_dict');
  },

  async romanizeLyricLines(lines: string[]): Promise<string[]> {
    if (!isTauriRuntime()) {
      throw new Error('Romanisasi offline hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<string[]>('romanize_lyric_lines', { lines });
  },

  async romanizeTokenLines(lines: string[][]): Promise<string[][]> {
    if (!isTauriRuntime()) {
      return lines.map((tokens) => tokens.map(() => ''));
    }
    return invoke<string[][]>('romanize_token_lines', { lines });
  },

  async listenRomanizationDownloadProgress(
    handler: (evt: RomanizationProgressEvent) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<RomanizationProgressEvent>('romanization-download-progress', (event) => {
        handler(event.payload);
      });
    }
    return () => {};
  },

  async checkPinyinDict(): Promise<RomanizationDictStatus> {
    if (!isTauriRuntime()) {
      return { installed: false, path: '', sizeBytes: 0, entryCount: 0 };
    }
    return invoke<RomanizationDictStatus>('check_pinyin_dict');
  },

  async downloadPinyinDict(): Promise<RomanizationDictStatus> {
    if (!isTauriRuntime()) {
      throw new Error('Unduhan kamus Pinyin hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<RomanizationDictStatus>('download_pinyin_dict');
  },

  async deletePinyinDict(): Promise<RomanizationDictStatus> {
    if (!isTauriRuntime()) {
      throw new Error('Penghapusan kamus Pinyin hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<RomanizationDictStatus>('delete_pinyin_dict');
  },

  async listenPinyinDownloadProgress(
    handler: (evt: RomanizationProgressEvent) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<RomanizationProgressEvent>('pinyin-dict-progress', (event) => {
        handler(event.payload);
      });
    }
    return () => {};
  },

  async alignPlainLyrics(
    songId: string,
    plainLyrics: string,
    model = 'small',
    language?: string,
    autoSeparateVocals = false,
  ): Promise<LyricAlignmentResult> {
    if (!isTauriRuntime()) {
      throw new Error('Auto-sync lirik AI hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<LyricAlignmentResult>('align_plain_lyrics', {
      songId,
      plainLyrics,
      model,
      language,
      autoSeparateVocals,
    });
  },

  async exportChordProFile(filename: string, content: string): Promise<string | null> {
    if (isTauriRuntime()) {
      return invoke<string>('export_chordpro_file', { filename, content });
    }
    return null;
  },

  async importLocalAudio(
    filename: string,
    bytes: Uint8Array,
    title?: string,
    artist?: string,
  ): Promise<SongRecord> {
    if (!isTauriRuntime()) {
      throw new Error('Impor file audio lokal hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<SongRecord>('import_local_audio', bytes, {
      headers: {
        'x-filename': encodeURIComponent(filename),
        'x-title': encodeURIComponent(title ?? ''),
        'x-artist': encodeURIComponent(artist ?? ''),
      },
    });
  },

  async listenYoutubeProgress(
    handler: (evt: YoutubeProgressEvent) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<YoutubeProgressEvent>('youtube-progress', (event) => {
        handler(event.payload);
      });
    }
    return () => {};
  },

  async listenFfmpegDownloadProgress(
    handler: (evt: YoutubeProgressEvent) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<YoutubeProgressEvent>('ffmpeg-download-progress', (event) => {
        handler(event.payload);
      });
    }
    return () => {};
  },

  async listenAiSetupProgress(
    handler: (evt: AiSetupProgressEvent) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<AiSetupProgressEvent>('ai-setup-progress', (event) => {
        handler(event.payload);
      });
    }
    return () => {};
  },

  async readSongThumbnail(songId: string): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    if (thumbnailCache.has(songId)) {
      return thumbnailCache.get(songId) ?? null;
    }
    const val = await invoke<string | null>('read_song_thumbnail', { songId });
    thumbnailCache.set(songId, val);
    return val;
  },

  async previewYoutubeInfo(url: string): Promise<YoutubePreviewInfo | null> {
    if (!isTauriRuntime()) return null;
    return invoke<YoutubePreviewInfo>('preview_youtube_info', { url });
  },

  async getStorageCacheInfo(forceRefresh = false): Promise<StorageCacheInfo | null> {
    if (!isTauriRuntime()) return null;
    if (!forceRefresh && cachedStorageInfo) {
      return cachedStorageInfo;
    }
    if (!forceRefresh && pendingStorageInfo) {
      return pendingStorageInfo;
    }
    pendingStorageInfo = invoke<StorageCacheInfo>('get_storage_cache_info')
      .then((res) => {
        cachedStorageInfo = res;
        return res;
      })
      .finally(() => {
        pendingStorageInfo = null;
      });
    return pendingStorageInfo;
  },

  async migrateModelCache(newDir: string): Promise<StorageCacheInfo> {
    if (!isTauriRuntime()) {
      throw new Error('Pengelolaan cache hanya tersedia di aplikasi desktop Tauri.');
    }
    const res = await invoke<StorageCacheInfo>('migrate_model_cache', { newDir });
    cachedStorageInfo = res;
    return res;
  },

  async migrateMediaCache(newDir: string): Promise<StorageCacheInfo> {
    if (!isTauriRuntime()) {
      throw new Error('Pengelolaan folder lagu hanya tersedia di aplikasi desktop Tauri.');
    }
    const res = await invoke<StorageCacheInfo>('migrate_media_cache', { newDir });
    cachedStorageInfo = res;
    return res;
  },

  async clearCacheData(target: 'models' | 'stems' | 'tmp' | 'all'): Promise<StorageCacheInfo> {
    if (!isTauriRuntime()) {
      throw new Error('Pembersihan cache hanya tersedia di aplikasi desktop Tauri.');
    }
    const res = await invoke<StorageCacheInfo>('clear_cache_data', { target });
    cachedStorageInfo = res;
    return res;
  },

  async openFolderPath(path: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke<void>('open_folder_path', { path });
  },

  async downloadAiModel(modelKey: string): Promise<StorageCacheInfo> {
    if (!isTauriRuntime()) {
      throw new Error('Unduhan model AI hanya tersedia di aplikasi desktop Tauri.');
    }
    const res = await invoke<StorageCacheInfo>('download_ai_model', { modelKey });
    cachedStorageInfo = res;
    return res;
  },

  async deleteAiModel(modelKey: string): Promise<StorageCacheInfo> {
    if (!isTauriRuntime()) {
      throw new Error('Penghapusan model AI hanya tersedia di aplikasi desktop Tauri.');
    }
    const res = await invoke<StorageCacheInfo>('delete_ai_model', { modelKey });
    cachedStorageInfo = res;
    return res;
  },

  async listenModelDownloadProgress(
    handler: (evt: AnalysisProgressEvent) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<AnalysisProgressEvent>('model-download-progress', (event) => {
        handler(event.payload);
      });
    }
    return () => {};
  },

  async getCachedInstrumentalTrack(songId: string): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>('get_cached_instrumental_track', { songId });
  },

  async prepareInstrumentalTrack(songId: string): Promise<InstrumentalTrackResult> {
    if (!isTauriRuntime()) {
      throw new Error('Mode Tanpa Vokal hanya tersedia di aplikasi desktop Tauri.');
    }
    return invoke<InstrumentalTrackResult>('prepare_instrumental_track', { songId });
  },

  async listenKaraokeProgress(
    handler: (evt: AnalysisProgressEvent) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<AnalysisProgressEvent>('karaoke-progress', (event) => {
        handler(event.payload);
      });
    }
    return () => {};
  },
};
