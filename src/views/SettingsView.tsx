import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Download,
  FolderOpen,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { Button, EmptyState, Modal } from '../components/ui';
import { TUNING_PRESETS } from '../domain/constants';
import type { PaletteId } from '../App';
import {
  kordoraApi,
  type AppInfo,
  type MediaToolStatus,
  type RomanizationDictStatus,
  type StorageCacheInfo,
} from '../lib/kordoraApi';
import { GeneralSettingsTab } from './settings/GeneralSettingsTab';
import { AboutSettingsTab } from './settings/AboutSettingsTab';
import styles from './SettingsView.module.css';

export type ChordEngineOption = 'btc-transformer' | 'crema-onnx' | 'dsp-fallback';
export type BtcVocaOption = 'large' | 'small';
export type WhisperModelOption = 'tiny' | 'base' | 'small' | 'medium' | 'large-v3' | 'turbo';
export type AlignLanguageOption = 'auto' | 'id' | 'ja' | 'zh' | 'ko' | 'en';
type SettingsTab = 'general' | 'ai' | 'storage' | 'about';

interface SettingsViewProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  paletteId?: PaletteId;
  onChangePalette?: (palette: PaletteId) => void;
  useCoverAccent?: boolean;
  onToggleCoverAccent?: () => void;
  leftHanded: boolean;
  onToggleLeftHanded: () => void;
  tuningId: string;
  onChangeTuning: (presetId: string) => void;
  chordEngine: ChordEngineOption;
  onChangeChordEngine: (engine: ChordEngineOption) => void;
  btcVoca: BtcVocaOption;
  onChangeBtcVoca: (voca: BtcVocaOption) => void;
  defaultUseDemucs: boolean;
  onToggleDefaultDemucs: () => void;
  whisperModel: WhisperModelOption;
  onChangeWhisperModel: (model: WhisperModelOption) => void;
  alignLanguage: AlignLanguageOption;
  onChangeAlignLanguage: (lang: AlignLanguageOption) => void;
  whisperUseDemucs?: boolean;
  onToggleWhisperUseDemucs?: () => void;
  pinyinToneMarks?: boolean;
  onTogglePinyinToneMarks?: () => void;
  onMediaMigrated?: () => Promise<void>;
  onNotify: (msg: string) => void;
}

interface SelectOption<T extends string> {
  value: T;
  label: string;
  subtitle?: string;
  badge?: string;
  disabled?: boolean;
}

function ThemedSelect<T extends string>({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (val: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className={styles.selectWrap}>
      <button
        id={id}
        type="button"
        className={`${styles.selectTrigger} ${open ? styles.selectTriggerOpen : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={styles.selectValueText}>{selected?.label}</span>
        <ChevronDown size={15} style={{ flexShrink: 0, opacity: 0.7 }} />
      </button>
      {open && (
        <div className={styles.selectMenu} role="listbox" aria-labelledby={id}>
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                disabled={opt.disabled}
                className={`${styles.selectOption} ${active ? styles.selectOptionActive : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className={styles.selectOptionMain}>
                  <span className={styles.selectOptionLabel}>
                    {opt.label}
                    {opt.badge ? ` · ${opt.badge}` : ''}
                  </span>
                  {opt.subtitle && <span className={styles.selectOptionSub}>{opt.subtitle}</span>}
                </span>
                {active && <Check size={14} style={{ color: 'var(--c-accent)', marginTop: 2, flexShrink: 0 }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const PALETTE_PRESETS: readonly {
  id: PaletteId;
  label: string;
  accentPreview: string;
  rootPreview: string;
}[] = [
  { id: 'cobalt', label: 'Cobalt Studio', accentPreview: 'oklch(0.55 0.19 258)', rootPreview: 'oklch(0.60 0.17 32)' },
  { id: 'sunburst', label: 'Vintage Sunburst', accentPreview: 'oklch(0.62 0.16 54)', rootPreview: 'oklch(0.56 0.17 255)' },
  { id: 'emerald', label: 'Acoustic Sage', accentPreview: 'oklch(0.55 0.15 158)', rootPreview: 'oklch(0.60 0.17 32)' },
  { id: 'violet', label: 'Stage Violet', accentPreview: 'oklch(0.56 0.19 292)', rootPreview: 'oklch(0.64 0.17 38)' },
  { id: 'crimson', label: 'Rosewood', accentPreview: 'oklch(0.56 0.19 18)', rootPreview: 'oklch(0.56 0.16 245)' },
];

const CHORD_ENGINE_OPTIONS: readonly SelectOption<ChordEngineOption>[] = [
  {
    value: 'btc-transformer',
    label: 'High Accuracy — BTC Transformer',
    subtitle: 'Cascade order: BTC Transformer → CREMA ONNX → DSP Chroma.',
  },
  {
    value: 'crema-onnx',
    label: 'Fast & Universal — CREMA ONNX',
    subtitle: 'Lightweight CPU inference without PyTorch (falls back to DSP Chroma).',
  },
  {
    value: 'dsp-fallback',
    label: 'Instant Offline — DSP Chroma',
    subtitle: 'Beat-synced harmonic chroma · Zero downloads required.',
  },
];

const BTC_VOCA_OPTIONS: readonly SelectOption<BtcVocaOption>[] = [
  {
    value: 'large',
    label: '170 Full Chords (btc_model_large_voca)',
    subtitle: 'Includes major, minor, 7, maj7, m7, dim, aug, sus2, sus4, 6, m6.',
  },
  {
    value: 'small',
    label: '25 Basic Chords — Major & Minor (btc_model)',
    subtitle: 'Beginner friendly: simplified major & minor triads without extensions.',
  },
];

const WHISPER_MODEL_OPTIONS: {
  value: WhisperModelOption;
  label: string;
  size: string;
  subtitle: string;
}[] = [
  {
    value: 'tiny',
    label: 'Fast — Whisper tiny (~39M)',
    size: '~75 MB',
    subtitle: 'Lightest & fastest alignment for clean solo vocals.',
  },
  {
    value: 'base',
    label: 'Light — Whisper base (~74M)',
    size: '~140 MB',
    subtitle: 'Quick and accurate for acoustic recordings.',
  },
  {
    value: 'small',
    label: 'Balanced — Whisper small (~244M) · Recommended',
    size: '~460 MB',
    subtitle: 'Best balance for Indonesian, Japanese, and English tracks.',
  },
  {
    value: 'medium',
    label: 'High Accuracy — Whisper medium (~769M)',
    size: '~1.5 GB',
    subtitle: 'Better on fast vocals and dense mixes; requires more RAM/VRAM.',
  },
  {
    value: 'large-v3',
    label: 'Maximum — Whisper large-v3 (~1.55B)',
    size: '~3.0 GB',
    subtitle: 'Highest transcription precision for difficult audio; large download.',
  },
  {
    value: 'turbo',
    label: 'Fast High — Whisper turbo (~809M)',
    size: '~1.6 GB',
    subtitle: 'Near large-v3 precision with significantly faster processing.',
  },
];

const LANGUAGE_OPTIONS: readonly SelectOption<AlignLanguageOption>[] = [
  { value: 'auto', label: 'Auto-Detect', subtitle: 'Automatically detects Japanese, Mandarin, Korean & Latin lyrics' },
  { value: 'id', label: 'Indonesian', subtitle: 'Optimized for Indonesian vocals' },
  { value: 'ja', label: 'Japanese', subtitle: 'Optimized for Kanji / Hiragana / Katakana' },
  { value: 'zh', label: 'Mandarin', subtitle: 'Optimized for Simplified & Traditional Chinese' },
  { value: 'ko', label: 'Korean', subtitle: 'Optimized for Hangul vocals' },
  { value: 'en', label: 'English', subtitle: 'Optimized for English vocals' },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function joinChildPath(base: string, child: string): string {
  const isWin = /^[A-Za-z]:\\/.test(base) || base.includes('\\');
  const sep = isWin ? '\\' : '/';
  const cleaned = base.replace(/[\\/]+$/, '');
  return `${cleaned}${sep}${child}`;
}

export function SettingsView({
  theme,
  onToggleTheme,
  paletteId = 'cobalt',
  onChangePalette,
  useCoverAccent = false,
  onToggleCoverAccent,
  leftHanded,
  onToggleLeftHanded,
  tuningId,
  onChangeTuning,
  chordEngine,
  onChangeChordEngine,
  btcVoca,
  onChangeBtcVoca,
  defaultUseDemucs,
  onToggleDefaultDemucs,
  whisperModel,
  onChangeWhisperModel,
  alignLanguage,
  onChangeAlignLanguage,
  whisperUseDemucs = false,
  onToggleWhisperUseDemucs,
  pinyinToneMarks = true,
  onTogglePinyinToneMarks,
  onMediaMigrated,
  onNotify,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingClear, setPendingClear] = useState<{
    target: 'models' | 'stems' | 'tmp' | 'all';
    label: string;
    sizeText: string;
  } | null>(null);
  const [cacheInfo, setCacheInfo] = useState<StorageCacheInfo | null>(null);
  const [mediaTools, setMediaTools] = useState<MediaToolStatus | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [cachePathInput, setCachePathInput] = useState('');
  const [mediaPathInput, setMediaPathInput] = useState('');
  const [loadingCache, setLoadingCache] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{ percent: number; message: string } | null>(
    null,
  );
  const [romaDict, setRomaDict] = useState<RomanizationDictStatus | null>(null);
  const [pinyinDict, setPinyinDict] = useState<RomanizationDictStatus | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCacheInfo = async (forceRefresh = false) => {
    setLoadingCache(true);
    setErrorMsg(null);
    try {
      const [info, tools, appMeta, dict, pyDict] = await Promise.all([
        kordoraApi.getStorageCacheInfo(forceRefresh),
        kordoraApi.checkMediaTools(forceRefresh),
        kordoraApi.getAppInfo(),
        kordoraApi.checkRomanizationDict().catch(() => null),
        kordoraApi.checkPinyinDict().catch(() => null),
      ]);
      setCacheInfo(info);
      setMediaTools(tools);
      setAppInfo(appMeta);
      setRomaDict(dict);
      setPinyinDict(pyDict);
      if (info) {
        setCachePathInput(info.modelCacheDir);
        setMediaPathInput(info.mediaCacheDir);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingCache(false);
    }
  };

  useEffect(() => {
    void loadCacheInfo(false);
    let unlisten: (() => void) | undefined;
    void kordoraApi
      .listenModelDownloadProgress((evt) => {
        setDownloadProgress({ percent: evt.percent, message: evt.message });
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const handleDownloadModel = async (modelKey: string, label: string) => {
    setBusyKey(`dl:${modelKey}`);
    setDownloadProgress({ percent: 5, message: `Preparing ${label} download...` });
    setErrorMsg(null);
    try {
      const updated = await kordoraApi.downloadAiModel(modelKey);
      setCacheInfo(updated);
      onNotify(`${label} downloaded and ready to use.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
      setDownloadProgress(null);
    }
  };

  const handleDeleteModel = async (modelKey: string, label: string) => {
    setBusyKey(`rm:${modelKey}`);
    setErrorMsg(null);
    try {
      const updated = await kordoraApi.deleteAiModel(modelKey);
      setCacheInfo(updated);
      onNotify(`${label} removed from local cache.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadRomanizationDict = async () => {
    setBusyKey('dl:unidic');
    setDownloadProgress({ percent: 5, message: 'Preparing IPADIC + UniDic download...' });
    setErrorMsg(null);
    const unlisten = await kordoraApi.listenRomanizationDownloadProgress((evt) => {
      setDownloadProgress({ percent: evt.percent, message: evt.message });
    });
    try {
      const status = await kordoraApi.downloadRomanizationDict();
      setRomaDict(status);
      onNotify(
        `Romanization dictionary installed · ${status.entryCount.toLocaleString()} entries.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      unlisten();
      setBusyKey(null);
      setDownloadProgress(null);
    }
  };

  const handleDeleteRomanizationDict = async () => {
    setBusyKey('rm:unidic');
    setErrorMsg(null);
    try {
      const status = await kordoraApi.deleteRomanizationDict();
      setRomaDict(status);
      onNotify('Romanization dictionary removed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadPinyinDict = async () => {
    setBusyKey('dl:pinyin');
    setDownloadProgress({ percent: 5, message: 'Preparing CC-CEDICT Pinyin download...' });
    setErrorMsg(null);
    const unlisten = await kordoraApi.listenPinyinDownloadProgress((evt) => {
      setDownloadProgress({ percent: evt.percent, message: evt.message });
    });
    try {
      const status = await kordoraApi.downloadPinyinDict();
      setPinyinDict(status);
      onNotify(
        `Pinyin dictionary (CC-CEDICT) installed · ${status.entryCount.toLocaleString()} entries.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      unlisten();
      setBusyKey(null);
      setDownloadProgress(null);
    }
  };

  const handleDeletePinyinDict = async () => {
    setBusyKey('rm:pinyin');
    setErrorMsg(null);
    try {
      const status = await kordoraApi.deletePinyinDict();
      setPinyinDict(status);
      onNotify('Pinyin dictionary removed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadYtDlp = async () => {
    setBusyKey('dl:yt-dlp');
    setDownloadProgress({ percent: 35, message: 'Downloading official yt-dlp (~15 MB)...' });
    setErrorMsg(null);
    try {
      const updatedTools = await kordoraApi.downloadYtDlp();
      setMediaTools(updatedTools);
      onNotify(`yt-dlp ${updatedTools.ytDlpVersion} installed and ready.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
      setDownloadProgress(null);
    }
  };

  const handleDownloadFfmpeg = async () => {
    setBusyKey('dl:ffmpeg');
    setDownloadProgress({ percent: 5, message: 'Preparing FFmpeg & ffprobe download...' });
    setErrorMsg(null);
    const unlisten = await kordoraApi.listenFfmpegDownloadProgress((evt) => {
      setDownloadProgress({ percent: evt.percent, message: evt.message });
    });
    try {
      const updatedTools = await kordoraApi.downloadFfmpeg();
      setMediaTools(updatedTools);
      onNotify(
        updatedTools.ffmpeg && updatedTools.ffprobe
          ? 'FFmpeg and ffprobe are installed and ready.'
          : updatedTools.ffmpeg
            ? 'FFmpeg is installed, but ffprobe was not detected.'
            : 'FFmpeg download finished, but the binaries were not detected.',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setErrorMsg(message);
      onNotify(message);
    } finally {
      unlisten();
      setBusyKey(null);
      setDownloadProgress(null);
    }
  };

  const handleSetupAiRuntime = async () => {
    setBusyKey('dl:ai-runtime');
    setDownloadProgress({ percent: 5, message: 'Preparing uv & Python AI runtime...' });
    setErrorMsg(null);
    const unlisten = await kordoraApi.listenAiSetupProgress((evt) => {
      setDownloadProgress({ percent: evt.percent, message: evt.message });
    });
    try {
      const updatedTools = await kordoraApi.setupAiRuntime();
      setMediaTools(updatedTools);
      onNotify('Python & AI libraries are installed and ready.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      unlisten();
      setBusyKey(null);
      setDownloadProgress(null);
    }
  };

  const handleMigrateCache = async (targetPath?: string) => {
    const dest = (targetPath ?? cachePathInput).trim();
    if (!dest) return;
    setBusyKey('migrate');
    setErrorMsg(null);
    try {
      const updated = await kordoraApi.migrateModelCache(dest);
      setCacheInfo(updated);
      setCachePathInput(updated.modelCacheDir);
      onNotify(`AI model folder moved to ${updated.modelCacheDir}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleMigrateMedia = async (targetPath?: string) => {
    const dest = (targetPath ?? mediaPathInput).trim();
    if (!dest) return;
    setBusyKey('migrate-media');
    setErrorMsg(null);
    try {
      const updated = await kordoraApi.migrateMediaCache(dest);
      setCacheInfo(updated);
      setMediaPathInput(updated.mediaCacheDir);
      if (onMediaMigrated) await onMediaMigrated();
      onNotify(`Song audio & stem cache moved to ${updated.mediaCacheDir}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleClearCache = async (target: 'models' | 'stems' | 'tmp' | 'all', label: string) => {
    setBusyKey(`clear:${target}`);
    setErrorMsg(null);
    try {
      const updated = await kordoraApi.clearCacheData(target);
      setCacheInfo(updated);
      onNotify(`${label} cleared.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const tuningOptions: SelectOption<string>[] = Object.values(TUNING_PRESETS).map((preset) => ({
    value: preset.id,
    label: preset.name,
    subtitle: `Open strings: ${preset.labels.join(' · ')}`,
  }));

  const downloadedWhisperSet = new Set(cacheInfo?.downloadedWhisperModels ?? []);
  const selectedWhisperMeta =
    WHISPER_MODEL_OPTIONS.find((m) => m.value === whisperModel) ?? WHISPER_MODEL_OPTIONS[2];
  const selectedWhisperInstalled = downloadedWhisperSet.has(whisperModel);

  const whisperDropdownOptions: SelectOption<WhisperModelOption>[] = WHISPER_MODEL_OPTIONS.map(
    (m) => ({
      value: m.value,
      label: m.label,
      badge: downloadedWhisperSet.has(m.value) ? 'Installed' : m.size,
      subtitle: m.subtitle,
    }),
  );

  const q = searchQuery.trim().toLowerCase();
  const isSearching = q.length > 0;
  const matchesQuery = (text: string) => !isSearching || text.toLowerCase().includes(q);
  const toolsMissing = Boolean(
    mediaTools && (!mediaTools.ffmpeg || !(mediaTools.python && mediaTools.aiLibsReady)),
  );

  const jumpToSection = (sectionId: string) => {
    setTab('ai');
    setSearchQuery('');
    window.setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  // Visibility flags for search + tab filtering
  const showChordEngine = matchesQuery('Chord Recognition Engine BTC Transformer CREMA ONNX DSP');
  const showBtcVoca =
    chordEngine === 'btc-transformer' &&
    matchesQuery('BTC Vocabulary Mode 170 extended 25 triads');
  const showBtcModel = matchesQuery('BTC Transformer puar-playground/btc-chord chord model download');
  const showCremaModel = matchesQuery('CREMA ONNX crema_chords.onnx chord model download');
  const showDemucsToggle = matchesQuery('Demucs stem separation vocal bass drums default');
  const showDemucsModel = matchesQuery('Demucs htdemucs stem separator download vocals off');
  const showChordSection =
    showChordEngine || showBtcVoca || showBtcModel || showCremaModel || showDemucsToggle || showDemucsModel;

  const showWhisperPref = matchesQuery('Whisper lyrics alignment model tiny base small medium large');
  const showWhisperModel = matchesQuery(`Whisper ${whisperModel} lyrics sync download`);
  const showLanguage = matchesQuery('Primary Lyrics Language auto detect Indonesian English Japanese Mandarin Chinese Korean');
  const showWhisperDemucs = matchesQuery('Separate Vocals Before Whisper Demucs isolate vocals clean stem alignment');
  const showRomajiDict = matchesQuery('Romanization Dictionary IPADIC UniDic Japanese kanji romaji');
  const showPinyinDict = matchesQuery('Mandarin Pinyin Dictionary CC-CEDICT Chinese Hanzi tone marks');
  const showLyricsSection = showWhisperPref || showWhisperModel || showLanguage || showWhisperDemucs || showRomajiDict || showPinyinDict;

  const showYtDlp = matchesQuery('yt-dlp YouTube audio downloader');
  const showFfmpeg = matchesQuery('FFmpeg ffprobe audio decoder cover art');
  const showPython = matchesQuery('Python AI libraries uv runtime torch transformers demucs');
  const showToolsSection = showYtDlp || showFfmpeg || showPython;

  const showStorageMedia = matchesQuery('Media Stem Folder Location Move Save Drive D E AppData');
  const showStorageModels = matchesQuery('AI Model Folder Location Move Save Drive D E AppData');
  const showStorageUsage = matchesQuery('AI Models Separated Stems Temporary Files Songs Library size');
  const showDangerZone = matchesQuery('Danger Zone Clear Temporary Stem Cache All AI Models delete');
  const showStorageAny = showStorageMedia || showStorageModels || showStorageUsage || showDangerZone;

  const showGeneralMatch = matchesQuery(
    'Theme Mode light dark Accent Palette Cobalt Sunburst Emerald Violet Crimson From the Cover Left-Handed Diagrams Default Tuning',
  );
  const showAboutMatch = matchesQuery('About Kordora version license GPL GitHub database engines stack');

  const noSearchHits =
    isSearching &&
    !showGeneralMatch &&
    !showChordSection &&
    !showLyricsSection &&
    !showToolsSection &&
    !showStorageAny &&
    !showAboutMatch;

  return (
    <div className={styles.page}>
      {/* Horizontal Top Bar: 4 Tabs + Lightweight Search (no double sidebar!) */}
      <div className={styles.topBar}>
        <div className={styles.tabBar} role="tablist" aria-label="Settings categories">
          {(
            [
              { id: 'general', label: 'General' },
              { id: 'ai', label: 'AI & Audio', warn: toolsMissing },
              { id: 'storage', label: 'Storage' },
              { id: 'about', label: 'About' },
            ] as const
          ).map((item) => {
            const active = !isSearching && tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.tabBtn} ${active ? styles.tabBtnActive : ''}`}
                onClick={() => {
                  setTab(item.id);
                  setSearchQuery('');
                }}
              >
                <span>{item.label}</span>
                {'warn' in item && item.warn && (
                  <span className={styles.tabWarnDot} aria-label="Tools need setup" />
                )}
              </button>
            );
          })}
        </div>

        <div className={styles.searchBox}>
          <Search size={14} className={styles.searchIcon} />
          <input
            type="search"
            className={styles.searchInput}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search settings..."
            aria-label="Search settings"
          />
        </div>
      </div>

      <div className={styles.content}>
        {errorMsg && <div className={`${styles.notice} ${styles.noticeError}`}>{errorMsg}</div>}

        {downloadProgress && (
          <div className={styles.progressBox}>
            <div className={styles.settingLabel} style={{ justifyContent: 'space-between' }}>
              <span>{downloadProgress.message}</span>
              <span className="mono">{downloadProgress.percent}%</span>
            </div>
            <div className={styles.progressBar}>
              <div
                className={styles.progressFill}
                style={{ width: `${Math.min(100, Math.max(4, downloadProgress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {noSearchHits && (
          <EmptyState
            icon={<Search size={20} />}
            title="No matching settings"
            description={`Nothing matched "${searchQuery.trim()}".`}
            action={
              <Button variant="secondary" size="sm" onClick={() => setSearchQuery('')}>
                Clear search
              </Button>
            }
          />
        )}

        {/* ── GENERAL ── */}
        {(isSearching || tab === 'general') && (
          <GeneralSettingsTab
            theme={theme}
            onToggleTheme={onToggleTheme}
            paletteId={paletteId}
            palettes={PALETTE_PRESETS}
            onChangePalette={onChangePalette}
            useCoverAccent={useCoverAccent}
            onToggleCoverAccent={onToggleCoverAccent}
            leftHanded={leftHanded}
            onToggleLeftHanded={onToggleLeftHanded}
            matchesQuery={matchesQuery}
            tuningControl={
              <ThemedSelect
                id="default-tuning-select"
                value={tuningId}
                options={tuningOptions}
                onChange={onChangeTuning}
              />
            }
          />
        )}

        {/* ── AI & AUDIO ── */}
        {(isSearching || tab === 'ai') && (
          <>
            {!isSearching && (
              <div className={styles.readinessGrid} aria-label="System readiness">
                <button
                  type="button"
                  className={styles.readinessCard}
                  onClick={() => jumpToSection('settings-tools')}
                >
                  <span className={styles.readinessHead}>
                    <span>YouTube</span>
                    {mediaTools?.ytDlp ? (
                      <CheckCircle2 size={14} className={styles.readinessOk} />
                    ) : (
                      <Circle size={13} className={styles.readinessMissing} />
                    )}
                  </span>
                  <span className={styles.readinessSub}>
                    {mediaTools?.ytDlp ? `yt-dlp ${mediaTools.ytDlpVersion}` : 'Not downloaded'}
                  </span>
                </button>

                <button
                  type="button"
                  className={styles.readinessCard}
                  onClick={() => jumpToSection('settings-tools')}
                >
                  <span className={styles.readinessHead}>
                    <span>FFmpeg</span>
                    {mediaTools?.ffmpeg ? (
                      <CheckCircle2 size={14} className={styles.readinessOk} />
                    ) : (
                      <Circle size={13} className={styles.readinessMissing} />
                    )}
                  </span>
                  <span className={styles.readinessSub}>
                    {mediaTools?.ffmpeg ? 'Decoder ready' : 'Missing'}
                  </span>
                </button>

                <button
                  type="button"
                  className={styles.readinessCard}
                  onClick={() => jumpToSection('settings-tools')}
                >
                  <span className={styles.readinessHead}>
                    <span>AI Runtime</span>
                    {mediaTools?.python && mediaTools?.aiLibsReady ? (
                      <CheckCircle2 size={14} className={styles.readinessOk} />
                    ) : (
                      <Circle size={13} className={styles.readinessMissing} />
                    )}
                  </span>
                  <span className={styles.readinessSub}>
                    {mediaTools?.python && mediaTools?.aiLibsReady ? 'Python ready' : 'Setup needed'}
                  </span>
                </button>

                <button
                  type="button"
                  className={styles.readinessCard}
                  onClick={() => jumpToSection('settings-lyrics')}
                >
                  <span className={styles.readinessHead}>
                    <span>Romaji Dict</span>
                    {romaDict?.installed ? (
                      <CheckCircle2 size={14} className={styles.readinessOk} />
                    ) : (
                      <Circle size={13} className={styles.readinessMissing} />
                    )}
                  </span>
                  <span className={styles.readinessSub}>
                    {romaDict?.installed && pinyinDict?.installed
                      ? 'JP + ZH ready'
                      : romaDict?.installed
                        ? 'IPADIC ready'
                        : pinyinDict?.installed
                          ? 'Pinyin ready'
                          : 'Optional'}
                  </span>
                </button>
              </div>
            )}

            {/* 1. Chord Detection */}
            {showChordSection && (
              <section id="settings-chords" className={styles.section}>
                <div className={styles.sectionHeader}>
                  <div>
                    <h2 className={styles.sectionTitle}>Chord Detection</h2>
                    <p className={styles.sectionDesc}>Engine, vocabulary, and chord/stem models.</p>
                  </div>
                </div>

                <div className={styles.rowList}>
                  {showChordEngine && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>Engine</span>
                        <span className={styles.settingHint}>Fallback order: BTC → CREMA → DSP Chroma.</span>
                      </div>
                      <div className={styles.controlBox}>
                        <ThemedSelect
                          id="chord-engine-select"
                          value={chordEngine}
                          options={CHORD_ENGINE_OPTIONS}
                          onChange={onChangeChordEngine}
                        />
                      </div>
                    </div>
                  )}

                  {showBtcVoca && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>Vocabulary</span>
                        <span className={styles.settingHint}>170 extended chords or 25 basic triads.</span>
                      </div>
                      <div className={styles.controlBox}>
                        <ThemedSelect
                          id="btc-voca-select"
                          value={btcVoca}
                          options={BTC_VOCA_OPTIONS}
                          onChange={onChangeBtcVoca}
                        />
                      </div>
                    </div>
                  )}

                  {cacheInfo && showBtcModel && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          BTC Transformer
                          {cacheInfo.btcInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} /> Installed
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>~105 MB</span>
                          )}
                        </span>
                        <span className={styles.settingHint}>Primary chord recognition model.</span>
                      </div>
                      <div className={styles.btnRow}>
                        {!cacheInfo.btcInstalled ? (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDownloadModel('btc', 'BTC Transformer')}
                          >
                            <Download size={14} />
                            {busyKey === 'dl:btc' ? 'Downloading...' : 'Download'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDeleteModel('btc', 'BTC Transformer')}
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {cacheInfo && showCremaModel && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          CREMA ONNX
                          {cacheInfo.cremaInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} /> Installed
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>~35 MB</span>
                          )}
                        </span>
                        <span className={styles.settingHint}>Fast CPU backup model.</span>
                      </div>
                      <div className={styles.btnRow}>
                        {!cacheInfo.cremaInstalled ? (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDownloadModel('crema', 'CREMA ONNX')}
                          >
                            <Download size={14} />
                            {busyKey === 'dl:crema' ? 'Downloading...' : 'Download'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDeleteModel('crema', 'CREMA ONNX')}
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {showDemucsToggle && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>Default Stem Separation (Demucs)</span>
                        <span className={styles.settingHint}>Isolates vocals/drums before detection (slower on CPU).</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={defaultUseDemucs}
                        className={`${styles.switch} ${defaultUseDemucs ? styles.switchOn : ''}`}
                        onClick={onToggleDefaultDemucs}
                        title="Toggle default Demucs stem separation"
                      >
                        <span className={styles.switchThumb} />
                      </button>
                    </div>
                  )}

                  {cacheInfo && showDemucsModel && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Demucs (htdemucs)
                          {cacheInfo.demucsInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} /> Installed
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>~85 MB</span>
                          )}
                        </span>
                        <span className={styles.settingHint}>Powers Vocals Off and stem-split analysis.</span>
                      </div>
                      <div className={styles.btnRow}>
                        {!cacheInfo.demucsInstalled ? (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDownloadModel('demucs', 'Demucs (htdemucs)')}
                          >
                            <Download size={14} />
                            {busyKey === 'dl:demucs' ? 'Downloading...' : 'Download'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDeleteModel('demucs', 'Demucs (htdemucs)')}
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 2. Lyrics & Romanization */}
            {showLyricsSection && (
              <section id="settings-lyrics" className={styles.section}>
                <div className={styles.sectionHeader}>
                  <div>
                    <h2 className={styles.sectionTitle}>Lyrics &amp; Romanization</h2>
                    <p className={styles.sectionDesc}>Whisper alignment and offline Japanese dictionary.</p>
                  </div>
                </div>

                <div className={styles.rowList}>
                  {showWhisperPref && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>Whisper Model</span>
                        <span className={styles.settingHint}>Used to align plain lyrics to vocals.</span>
                      </div>
                      <div className={styles.controlBox}>
                        <ThemedSelect
                          id="whisper-model-select"
                          value={whisperModel}
                          options={whisperDropdownOptions}
                          onChange={onChangeWhisperModel}
                        />
                      </div>
                    </div>
                  )}

                  {cacheInfo && showWhisperModel && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Selected: Whisper ({whisperModel})
                          {selectedWhisperInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} /> Installed
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              {selectedWhisperMeta.size}
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>Local forced-alignment model weights.</span>
                      </div>
                      <div className={styles.btnRow}>
                        {!selectedWhisperInstalled ? (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            disabled={busyKey !== null}
                            onClick={() =>
                              void handleDownloadModel(
                                `whisper:${whisperModel}`,
                                `Whisper (${whisperModel})`,
                              )
                            }
                          >
                            <Download size={14} />
                            {busyKey === `dl:whisper:${whisperModel}` ? 'Downloading...' : 'Download'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() =>
                              void handleDeleteModel(
                                `whisper:${whisperModel}`,
                                `Whisper (${whisperModel})`,
                              )
                            }
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {showLanguage && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>Primary Language</span>
                        <span className={styles.settingHint}>Default hint for Whisper alignment.</span>
                      </div>
                      <div className={styles.controlBox}>
                        <ThemedSelect
                          id="align-lang-select"
                          value={alignLanguage}
                          options={LANGUAGE_OPTIONS}
                          onChange={onChangeAlignLanguage}
                        />
                      </div>
                    </div>
                  )}

                  {showWhisperDemucs && onToggleWhisperUseDemucs && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>Separate Vocals Before Whisper</span>
                        <span className={styles.settingHint}>
                          Optional. Runs Demucs first when no vocal stem exists (slower, cleaner word timing).
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={whisperUseDemucs}
                        className={`${styles.switch} ${whisperUseDemucs ? styles.switchOn : ''}`}
                        onClick={onToggleWhisperUseDemucs}
                        title="Toggle automatic Demucs vocal separation before Whisper Align"
                      >
                        <span className={styles.switchThumb} />
                      </button>
                    </div>
                  )}

                  {showRomajiDict && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Japanese Dictionary (IPADIC + UniDic)
                          {romaDict?.installed ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} /> Installed ·{' '}
                              {(romaDict.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>Optional</span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Kanji readings offline. Kana &amp; Hangul work without downloading.
                        </span>
                      </div>
                      <div className={styles.btnRow}>
                        <button
                          type="button"
                          className={`${styles.btn} ${romaDict?.installed ? styles.btnSm : styles.btnPrimary}`}
                          disabled={busyKey !== null}
                          onClick={() => void handleDownloadRomanizationDict()}
                        >
                          <Download size={14} />
                          {busyKey === 'dl:unidic' ? 'Downloading...' : romaDict?.installed ? 'Update' : 'Download'}
                        </button>
                        {romaDict?.installed && (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDeleteRomanizationDict()}
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {showPinyinDict && (
                    <>
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Mandarin Pinyin Dictionary (CC-CEDICT)
                          {pinyinDict?.installed ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} /> Installed ·{' '}
                              {(pinyinDict.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>Optional</span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Phrase-aware Pinyin with tone marks for Simplified &amp; Traditional Chinese.
                        </span>
                      </div>
                      <div className={styles.btnRow}>
                        <button
                          type="button"
                          className={`${styles.btn} ${pinyinDict?.installed ? styles.btnSm : styles.btnPrimary}`}
                          disabled={busyKey !== null}
                          onClick={() => void handleDownloadPinyinDict()}
                        >
                          <Download size={14} />
                          {busyKey === 'dl:pinyin' ? 'Downloading...' : pinyinDict?.installed ? 'Update' : 'Download'}
                        </button>
                        {pinyinDict?.installed && (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDeletePinyinDict()}
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        )}
                      </div>
                    </div>

                    {onTogglePinyinToneMarks && (
                      <div className={styles.settingRow}>
                        <div className={styles.settingInfo}>
                          <span className={styles.settingLabel}>Pinyin Tone Marks</span>
                          <span className={styles.settingHint}>
                            {pinyinToneMarks
                              ? 'Showing tone marks (píng guǒ).'
                              : 'Showing plain Pinyin without tone marks (ping guo).'}
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={pinyinToneMarks}
                          className={`${styles.switch} ${pinyinToneMarks ? styles.switchOn : ''}`}
                          onClick={onTogglePinyinToneMarks}
                          title="Toggle Pinyin tone marks"
                        >
                          <span className={styles.switchThumb} />
                        </button>
                      </div>
                    )}
                    </>
                  )}
                </div>
              </section>
            )}

            {/* 3. Runtime & Media Tools */}
            {showToolsSection && (
              <section id="settings-tools" className={styles.section}>
                <div className={styles.sectionHeader}>
                  <div>
                    <h2 className={styles.sectionTitle}>Runtime &amp; Media Tools</h2>
                    <p className={styles.sectionDesc}>Core binaries for YouTube, decoding, and local AI.</p>
                  </div>
                </div>

                <div className={styles.rowList}>
                  {showYtDlp && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          yt-dlp
                          {mediaTools?.ytDlp ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} /> {mediaTools.ytDlpVersion}{' '}
                              {mediaTools.ytDlpSource === 'app' ? '(App Bin)' : '(PATH)'}
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>~15 MB</span>
                          )}
                        </span>
                        <span className={styles.settingHint}>Downloads YouTube audio streams.</span>
                      </div>
                      <button
                        type="button"
                        className={`${styles.btn} ${mediaTools?.ytDlp ? styles.btnSm : styles.btnPrimary}`}
                        disabled={busyKey !== null}
                        onClick={() => void handleDownloadYtDlp()}
                      >
                        <Download size={14} />
                        {busyKey === 'dl:yt-dlp' ? 'Downloading...' : mediaTools?.ytDlp ? 'Update' : 'Download'}
                      </button>
                    </div>
                  )}

                  {showFfmpeg && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          FFmpeg &amp; ffprobe
                          {mediaTools?.ffmpeg ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} /> Ready{' '}
                              {mediaTools.ffmpegSource === 'app' ? '(App Bin)' : '(PATH)'}
                              {mediaTools.ffprobe ? '' : ' · no ffprobe'}
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>Missing</span>
                          )}
                        </span>
                        <span className={styles.settingHint}>Required for audio decoding and cover art.</span>
                      </div>
                      <div className={styles.btnRow}>
                        <button
                          type="button"
                          className={`${styles.btn} ${mediaTools?.ffmpeg ? styles.btnSm : styles.btnPrimary}`}
                          disabled={busyKey !== null}
                          onClick={() => void handleDownloadFfmpeg()}
                        >
                          <Download size={14} />
                          {busyKey === 'dl:ffmpeg' ? 'Downloading...' : mediaTools?.ffmpeg ? 'Reinstall' : 'Download'}
                        </button>
                        {cacheInfo && (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            onClick={() => void kordoraApi.openFolderPath(`${cacheInfo.appDataDir}/bin`)}
                          >
                            <FolderOpen size={13} /> Open bin
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {showPython && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Python &amp; AI Libraries (uv)
                          {mediaTools?.python && mediaTools?.aiLibsReady ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} /> {mediaTools.pythonVersion || 'Python'} Ready
                            </span>
                          ) : mediaTools?.python ? (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>Libs Missing</span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>Not Installed</span>
                          )}
                        </span>
                        <span className={styles.settingHint}>Isolated Python 3.11 environment for BTC, Demucs &amp; Whisper.</span>
                      </div>
                      <button
                        type="button"
                        className={`${styles.btn} ${
                          mediaTools?.python && mediaTools?.aiLibsReady
                            ? styles.btnSm
                            : styles.btnPrimary
                        }`}
                        disabled={busyKey !== null}
                        onClick={() => void handleSetupAiRuntime()}
                      >
                        <Download size={14} />
                        {busyKey === 'dl:ai-runtime'
                          ? 'Setting up...'
                          : mediaTools?.python && mediaTools?.aiLibsReady
                            ? 'Update'
                            : mediaTools?.uv
                              ? 'Setup'
                              : 'Download & Setup'}
                      </button>
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        )}

        {/* ── STORAGE ── */}
        {(isSearching || tab === 'storage') && showStorageAny && (
          <>
            {!cacheInfo ? (
              <section className={styles.section}>
                <div className={styles.settingRowStack}>
                  <div className={styles.notice}>
                    Storage management is only available in the desktop app.
                  </div>
                </div>
              </section>
            ) : (
              <>
                {(showStorageMedia || showStorageModels) && (
                  <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                      <div>
                        <h2 className={styles.sectionTitle}>Cache Locations</h2>
                        <p className={styles.sectionDesc}>Move songs or AI models to another drive.</p>
                      </div>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm}`}
                        onClick={() => void loadCacheInfo(true)}
                        disabled={loadingCache || busyKey !== null}
                      >
                        <RefreshCw size={13} />
                        {loadingCache ? 'Loading...' : 'Refresh'}
                      </button>
                    </div>

                    <div className={styles.rowList}>
                      {showStorageMedia && (() => {
                        const isWinPath = /^[A-Za-z]:\\/.test(cacheInfo.appDataDir) || cacheInfo.appDataDir.includes('\\');
                        const defaultMediaDir = joinChildPath(cacheInfo.appDataDir, 'media');
                        return (
                        <div className={styles.settingRowStack}>
                          <div className={styles.settingInfo}>
                            <span className={styles.settingLabel}>Media &amp; Stem Location</span>
                            <span className={styles.settingHint}>Imported audio, covers, and instrumental stems.</span>
                          </div>
                          <div className={styles.btnRow}>
                            <input
                              id="media-cache-dir"
                              type="text"
                              className={styles.input}
                              value={mediaPathInput}
                              onChange={(e) => setMediaPathInput(e.target.value)}
                              placeholder={isWinPath ? 'D:\\Kordora\\media' : '~/Kordora/media'}
                            />
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.btnPrimary}`}
                              disabled={busyKey !== null || !mediaPathInput.trim()}
                              onClick={() => void handleMigrateMedia()}
                            >
                              {busyKey === 'migrate-media' ? 'Moving...' : 'Move & Save'}
                            </button>
                            <button
                              type="button"
                              className={styles.btn}
                              onClick={() => void kordoraApi.openFolderPath(cacheInfo.mediaCacheDir)}
                            >
                              <FolderOpen size={14} /> Open Folder
                            </button>
                          </div>
                          <div className={styles.btnRow}>
                            {isWinPath && (
                              <>
                                <button
                                  type="button"
                                  className={`${styles.btn} ${styles.btnSm}`}
                                  disabled={busyKey !== null}
                                  onClick={() => void handleMigrateMedia('D:\\Kordora\\media')}
                                >
                                  Drive D
                                </button>
                                <button
                                  type="button"
                                  className={`${styles.btn} ${styles.btnSm}`}
                                  disabled={busyKey !== null}
                                  onClick={() => void handleMigrateMedia('E:\\Kordora\\media')}
                                >
                                  Drive E
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.btnSm}`}
                              disabled={busyKey !== null}
                              onClick={() => void handleMigrateMedia(defaultMediaDir)}
                            >
                              Default AppData
                            </button>
                          </div>
                        </div>
                        );
                      })()}

                      {showStorageModels && (() => {
                        const isWinPath = /^[A-Za-z]:\\/.test(cacheInfo.appDataDir) || cacheInfo.appDataDir.includes('\\');
                        const defaultModelsDir = joinChildPath(cacheInfo.appDataDir, 'models');
                        return (
                        <div className={styles.settingRowStack}>
                          <div className={styles.settingInfo}>
                            <span className={styles.settingLabel}>AI Model Location</span>
                            <span className={styles.settingHint}>BTC, CREMA, Demucs, Whisper, and IPADIC dictionary.</span>
                          </div>
                          <div className={styles.btnRow}>
                            <input
                              id="model-cache-dir"
                              type="text"
                              className={styles.input}
                              value={cachePathInput}
                              onChange={(e) => setCachePathInput(e.target.value)}
                              placeholder={isWinPath ? 'D:\\Kordora\\models' : '~/Kordora/models'}
                            />
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.btnPrimary}`}
                              disabled={busyKey !== null || !cachePathInput.trim()}
                              onClick={() => void handleMigrateCache()}
                            >
                              {busyKey === 'migrate' ? 'Moving...' : 'Move & Save'}
                            </button>
                            <button
                              type="button"
                              className={styles.btn}
                              onClick={() => void kordoraApi.openFolderPath(cacheInfo.modelCacheDir)}
                            >
                              <FolderOpen size={14} /> Open Folder
                            </button>
                          </div>
                          <div className={styles.btnRow}>
                            {isWinPath && (
                              <>
                                <button
                                  type="button"
                                  className={`${styles.btn} ${styles.btnSm}`}
                                  disabled={busyKey !== null}
                                  onClick={() => void handleMigrateCache('D:\\Kordora\\models')}
                                >
                                  Drive D
                                </button>
                                <button
                                  type="button"
                                  className={`${styles.btn} ${styles.btnSm}`}
                                  disabled={busyKey !== null}
                                  onClick={() => void handleMigrateCache('E:\\Kordora\\models')}
                                >
                                  Drive E
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.btnSm}`}
                              disabled={busyKey !== null}
                              onClick={() => void handleMigrateCache(defaultModelsDir)}
                            >
                              Default AppData
                            </button>
                          </div>
                        </div>
                        );
                      })()}
                    </div>
                  </section>
                )}

                {showStorageUsage && (
                  <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                      <h2 className={styles.sectionTitle}>Disk Usage</h2>
                    </div>
                    <div className={styles.settingRowStack}>
                      <div className={styles.storageGrid}>
                        <div className={styles.storageCard}>
                          <span className={styles.storageLabel}>AI Models</span>
                          <span className={styles.storageValue}>
                            {formatBytes(cacheInfo.modelCacheBytes)}
                          </span>
                        </div>
                        <div className={styles.storageCard}>
                          <span className={styles.storageLabel}>Separated Stems</span>
                          <span className={styles.storageValue}>
                            {formatBytes(cacheInfo.stemsBytes)}
                          </span>
                        </div>
                        <div className={styles.storageCard}>
                          <span className={styles.storageLabel}>Temporary</span>
                          <span className={styles.storageValue}>
                            {formatBytes(cacheInfo.tmpBytes)}
                          </span>
                        </div>
                        <div className={styles.storageCard}>
                          <span className={styles.storageLabel}>Songs &amp; Library</span>
                          <span className={styles.storageValue}>
                            {formatBytes(cacheInfo.mediaBytes - cacheInfo.stemsBytes + cacheInfo.dbBytes)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {showDangerZone && (
                  <section className={styles.dangerSection} aria-label="Danger Zone">
                    <div className={styles.dangerHeader}>
                      <h2 className={styles.dangerTitle}>Danger Zone</h2>
                    </div>
                    <div className={styles.rowList}>
                      <div className={styles.settingRow}>
                        <div className={styles.settingInfo}>
                          <span className={styles.settingLabel}>Clear Temporary Files</span>
                          <span className={styles.settingHint}>Transient scratch data ({formatBytes(cacheInfo.tmpBytes)}).</span>
                        </div>
                        <button
                          type="button"
                          className={styles.btn}
                          disabled={busyKey !== null || cacheInfo.tmpBytes === 0}
                          onClick={() =>
                            setPendingClear({
                              target: 'tmp',
                              label: 'Temporary files',
                              sizeText: formatBytes(cacheInfo.tmpBytes),
                            })
                          }
                        >
                          <Trash2 size={13} /> Clear
                        </button>
                      </div>

                      <div className={styles.settingRow}>
                        <div className={styles.settingInfo}>
                          <span className={styles.settingLabel}>Clear Stem Cache</span>
                          <span className={styles.settingHint}>Separated instrumental tracks ({formatBytes(cacheInfo.stemsBytes)}).</span>
                        </div>
                        <button
                          type="button"
                          className={styles.btn}
                          disabled={busyKey !== null || cacheInfo.stemsBytes === 0}
                          onClick={() =>
                            setPendingClear({
                              target: 'stems',
                              label: 'Separated stem cache',
                              sizeText: formatBytes(cacheInfo.stemsBytes),
                            })
                          }
                        >
                          <Trash2 size={13} /> Clear
                        </button>
                      </div>

                      <div className={styles.settingRow}>
                        <div className={styles.settingInfo}>
                          <span className={styles.settingLabel}>Clear All AI Models</span>
                          <span className={styles.settingHint}>Removes downloaded weights ({formatBytes(cacheInfo.modelCacheBytes)}). Songs stay safe.</span>
                        </div>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnDanger}`}
                          disabled={busyKey !== null || cacheInfo.modelCacheBytes === 0}
                          onClick={() =>
                            setPendingClear({
                              target: 'models',
                              label: 'All AI models',
                              sizeText: formatBytes(cacheInfo.modelCacheBytes),
                            })
                          }
                        >
                          <Trash2 size={13} /> Clear All
                        </button>
                      </div>
                    </div>
                  </section>
                )}
              </>
            )}
          </>
        )}

        {/* ── ABOUT ── */}
        {(isSearching || tab === 'about') && showAboutMatch && (
          <AboutSettingsTab appInfo={appInfo} />
        )}
      </div>

      <Modal
        open={pendingClear !== null}
        onClose={() => {
          if (!busyKey) setPendingClear(null);
        }}
        title={pendingClear ? `Clear ${pendingClear.label}?` : 'Confirm'}
        subtitle="Your saved songs, lyrics, and chord edits will not be deleted."
      >
        {pendingClear && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--c-muted)' }}>
              This will permanently remove <strong>{pendingClear.sizeText}</strong> from local cache.
              You can re-download models anytime.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button variant="secondary" size="md" onClick={() => setPendingClear(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="md"
                onClick={() => {
                  const target = pendingClear;
                  setPendingClear(null);
                  void handleClearCache(target.target, target.label);
                }}
              >
                <Trash2 size={14} /> Clear Now
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
