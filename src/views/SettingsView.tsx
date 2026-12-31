import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Info,
  Moon,
  RefreshCw,
  Sliders,
  Sun,
  Trash2,
} from 'lucide-react';
import { TUNING_PRESETS } from '../domain/constants';
import type { PaletteId } from '../App';
import {
  kordoraApi,
  type AppInfo,
  type MediaToolStatus,
  type RomanizationDictStatus,
  type StorageCacheInfo,
} from '../lib/kordoraApi';
import styles from './SettingsView.module.css';

export type ChordEngineOption = 'btc-transformer' | 'crema-onnx' | 'dsp-fallback';
export type BtcVocaOption = 'large' | 'small';
export type WhisperModelOption = 'tiny' | 'base' | 'small' | 'medium' | 'large-v3' | 'turbo';
export type AlignLanguageOption = 'auto' | 'id' | 'ja' | 'en';
type SettingsTab = 'general' | 'models' | 'storage' | 'about';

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
  { value: 'auto', label: 'Auto-Detect', subtitle: 'Automatically detects Latin & Japanese lyrics' },
  { value: 'id', label: 'Indonesian', subtitle: 'Optimized for Indonesian vocals' },
  { value: 'ja', label: 'Japanese', subtitle: 'Optimized for Kanji / Hiragana / Katakana' },
  { value: 'en', label: 'English', subtitle: 'Optimized for English vocals' },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
  onMediaMigrated,
  onNotify,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('general');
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCacheInfo = async (forceRefresh = false) => {
    setLoadingCache(true);
    setErrorMsg(null);
    try {
      const [info, tools, appMeta, dict] = await Promise.all([
        kordoraApi.getStorageCacheInfo(forceRefresh),
        kordoraApi.checkMediaTools(forceRefresh),
        kordoraApi.getAppInfo(),
        kordoraApi.checkRomanizationDict().catch(() => null),
      ]);
      setCacheInfo(info);
      setMediaTools(tools);
      setAppInfo(appMeta);
      setRomaDict(dict);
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

  return (
    <div className={styles.page}>
      <div className={styles.layout}>
        {/* Left Navigation */}
        <nav className={styles.nav} aria-label="Settings Categories">
          <button
            type="button"
            className={`${styles.navItem} ${tab === 'general' ? styles.navItemActive : ''}`}
            onClick={() => setTab('general')}
          >
            <Sliders size={16} />
            Appearance &amp; Guitar
          </button>
          <button
            type="button"
            className={`${styles.navItem} ${tab === 'models' ? styles.navItemActive : ''}`}
            onClick={() => setTab('models')}
          >
            <Cpu size={16} />
            AI Engines &amp; Tools
          </button>
          <button
            type="button"
            className={`${styles.navItem} ${tab === 'storage' ? styles.navItemActive : ''}`}
            onClick={() => setTab('storage')}
          >
            <HardDrive size={16} />
            Storage &amp; Cache
          </button>
          <button
            type="button"
            className={`${styles.navItem} ${tab === 'about' ? styles.navItemActive : ''}`}
            onClick={() => setTab('about')}
          >
            <Info size={16} />
            About Kordora
          </button>
        </nav>

        {/* Right Panel */}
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

          {tab === 'general' && (
            <section className={styles.section}>
              <div className={styles.sectionHeader}>
                <div>
                  <h2 className={styles.sectionTitle}>Appearance &amp; Guitar Defaults</h2>
                  <p className={styles.sectionDesc}>
                    Customize theme mode, curated OKLCH accent palette, handedness, and default tuning.
                  </p>
                </div>
              </div>

              <div className={styles.rowList}>
                <div className={styles.settingRow}>
                  <div className={styles.settingInfo}>
                    <span className={styles.settingLabel}>Theme Mode</span>
                    <span className={styles.settingHint}>
                      Warm Studio Paper for bright rooms or Midnight Amp for low-light practice.
                    </span>
                  </div>
                  <div className={styles.segmented} role="group" aria-label="Theme Mode">
                    <button
                      type="button"
                      className={`${styles.segBtn} ${theme === 'light' ? styles.segBtnActive : ''}`}
                      onClick={() => theme !== 'light' && onToggleTheme()}
                    >
                      <Sun size={14} />
                      Light
                    </button>
                    <button
                      type="button"
                      className={`${styles.segBtn} ${theme === 'dark' ? styles.segBtnActive : ''}`}
                      onClick={() => theme !== 'dark' && onToggleTheme()}
                    >
                      <Moon size={14} />
                      Dark
                    </button>
                  </div>
                </div>

                {onChangePalette && (
                  <div className={styles.settingRowStack}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Studio Accent Palette</span>
                      <span className={styles.settingHint}>
                        Curated perceptual OKLCH accents calibrated for readable text and clear fretboard root markers.
                      </span>
                    </div>
                    <div className={styles.paletteGrid} role="radiogroup" aria-label="Studio Accent Palette">
                      {PALETTE_PRESETS.map((p) => {
                        const active = paletteId === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`${styles.paletteCard} ${active ? styles.paletteCardActive : ''}`}
                            onClick={() => onChangePalette(p.id)}
                          >
                            <span className={styles.paletteDots} aria-hidden="true">
                              <span
                                className={styles.paletteDot}
                                style={{ background: p.accentPreview }}
                              />
                              <span
                                className={styles.paletteDot}
                                style={{ background: p.rootPreview }}
                              />
                            </span>
                            <span>{p.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {onToggleCoverAccent && (
                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>From the Cover (Studio Accent)</span>
                      <span className={styles.settingHint}>
                        Extract a contrast-safe OKLCH accent color from each song&apos;s album cover inside Song Studio. Backgrounds and lyrics stay on your base theme.
                      </span>
                    </div>
                    <button
                      type="button"
                      className={`${styles.btn} ${useCoverAccent ? styles.btnPrimary : ''}`}
                      onClick={onToggleCoverAccent}
                      aria-pressed={useCoverAccent}
                    >
                      {useCoverAccent ? 'ON' : 'OFF'}
                    </button>
                  </div>
                )}

                <div className={styles.settingRow}>
                  <div className={styles.settingInfo}>
                    <span className={styles.settingLabel}>Left-Handed Diagrams</span>
                    <span className={styles.settingHint}>
                      Mirror chord diagrams and interactive fretboards for left-handed players.
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={leftHanded}
                    className={`${styles.switch} ${leftHanded ? styles.switchOn : ''}`}
                    onClick={onToggleLeftHanded}
                    title="Toggle left-handed mode"
                  >
                    <span className={styles.switchThumb} />
                  </button>
                </div>

                <div className={styles.settingRow}>
                  <div className={styles.settingInfo}>
                    <span className={styles.settingLabel}>Default Guitar Tuning</span>
                    <span className={styles.settingHint}>
                      Initial string tuning applied in Song Studio and Chord Lab.
                    </span>
                  </div>
                  <div className={styles.controlBox}>
                    <ThemedSelect
                      id="default-tuning-select"
                      value={tuningId}
                      options={tuningOptions}
                      onChange={onChangeTuning}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {tab === 'models' && (
            <>
              <section className={styles.section}>
                <div className={styles.sectionHeader}>
                  <div>
                    <h2 className={styles.sectionTitle}>Chord &amp; Lyrics Analysis Preferences</h2>
                    <p className={styles.sectionDesc}>
                      Balance recognition precision and CPU speed during audio transcription.
                    </p>
                  </div>
                </div>

                <div className={styles.rowList}>
                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Chord Recognition Engine</span>
                      <span className={styles.settingHint}>
                        Automatic fallback chain: BTC Transformer → CREMA ONNX → DSP Chroma.
                      </span>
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

                  {chordEngine === 'btc-transformer' && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>BTC Vocabulary Mode</span>
                        <span className={styles.settingHint}>
                          Choose between 170 extended chords or 25 basic major/minor triads.
                        </span>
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

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>
                        Default Stem Separation (Demucs)
                      </span>
                      <span className={styles.settingHint}>
                        Isolates vocals, drums, and bass before chord detection (higher accuracy, slower on CPU).
                      </span>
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

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>
                        Lyrics Alignment Model (Whisper)
                      </span>
                      <span className={styles.settingHint}>
                        Used when running AI Auto-Sync on plain lyrics without timestamps.
                      </span>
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

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Primary Lyrics Language</span>
                      <span className={styles.settingHint}>
                        Auto-detect supports Latin (Indonesian/English) and Japanese scripts.
                      </span>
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
                </div>
              </section>

              <section className={styles.section}>
                <div className={styles.sectionHeader}>
                  <div>
                    <h2 className={styles.sectionTitle}>Download &amp; Manage Components</h2>
                    <p className={styles.sectionDesc}>
                      Optional AI models &amp; media tools downloaded once for offline studio use.
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSm}`}
                    disabled={loadingCache || busyKey !== null}
                    onClick={() => void loadCacheInfo(true)}
                  >
                    <RefreshCw size={13} />
                    Refresh Status
                  </button>
                </div>

                {cacheInfo && (
                  <div className={styles.readinessGrid} aria-label="Setup readiness overview">
                    <div className={styles.readinessItem}>
                      <span>Chord AI / Offline</span>
                      <span
                        className={`${styles.badge} ${
                          cacheInfo.btcInstalled || cacheInfo.cremaInstalled
                            ? styles.badgeSuccess
                            : styles.badgeWarn
                        }`}
                      >
                        {cacheInfo.btcInstalled
                          ? 'BTC Ready'
                          : cacheInfo.cremaInstalled
                            ? 'ONNX Ready'
                            : 'DSP Fallback'}
                      </span>
                    </div>
                    <div className={styles.readinessItem}>
                      <span>Lyrics Auto-Sync</span>
                      <span
                        className={`${styles.badge} ${
                          selectedWhisperInstalled ? styles.badgeSuccess : styles.badgeWarn
                        }`}
                      >
                        {selectedWhisperInstalled ? `${whisperModel} Ready` : 'Not Downloaded'}
                      </span>
                    </div>
                    <div className={styles.readinessItem}>
                      <span>YouTube Import</span>
                      <span
                        className={`${styles.badge} ${
                          mediaTools?.ytDlp ? styles.badgeSuccess : styles.badgeWarn
                        }`}
                      >
                        {mediaTools?.ytDlp ? 'Ready' : 'Optional'}
                      </span>
                    </div>
                    <div className={styles.readinessItem}>
                      <span>Audio Decoder (FFmpeg)</span>
                      <span
                        className={`${styles.badge} ${
                          mediaTools?.ffmpeg ? styles.badgeSuccess : styles.badgeWarn
                        }`}
                      >
                        {mediaTools?.ffmpeg ? 'Installed' : 'Missing'}
                      </span>
                    </div>
                    <div className={styles.readinessItem}>
                      <span>Python &amp; AI Runtime</span>
                      <span
                        className={`${styles.badge} ${
                          mediaTools?.python && mediaTools?.aiLibsReady
                            ? styles.badgeSuccess
                            : styles.badgeWarn
                        }`}
                      >
                        {mediaTools?.python && mediaTools?.aiLibsReady
                          ? 'Ready'
                          : mediaTools?.python
                            ? 'Libs Missing'
                            : 'Not Installed'}
                      </span>
                    </div>
                  </div>
                )}

                {!cacheInfo ? (
                  <div className={styles.settingRowStack}>
                    <div className={styles.notice}>
                      Component downloads and local tool status are only available in the desktop app.
                    </div>
                  </div>
                ) : (
                  <div className={styles.rowList}>
                    {/* 1. BTC Chord */}
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          BTC Transformer (puar-playground/btc-chord)
                          {cacheInfo.btcInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Installed
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Not Downloaded · ~105 MB
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Primary Bi-Directional Transformer model for accurate chord transcription.
                        </span>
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
                            <Trash2 size={13} />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 2. CREMA ONNX */}
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          CREMA ONNX (crema_chords.onnx)
                          {cacheInfo.cremaInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Installed
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Not Downloaded · ~35 MB
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Lightweight ONNX Runtime chord recognizer (fast on CPU; automatic backup if BTC is missing).
                        </span>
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
                            <Trash2 size={13} />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 3. Demucs */}
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Demucs (htdemucs) — Stem Separator
                          {cacheInfo.demucsInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Installed
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Not Downloaded · ~85 MB
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Optional. Powers Vocals Off mode and cleaner stem-separated chord detection.
                        </span>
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
                            <Trash2 size={13} />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 4. Selected Whisper Model */}
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Whisper ({whisperModel}) — Lyrics Sync
                          {selectedWhisperInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Installed
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Not Downloaded · {selectedWhisperMeta.size}
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Forced alignment model used to generate synchronized timestamps for plain lyrics.
                        </span>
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
                            <Trash2 size={13} />
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {cacheInfo.downloadedWhisperModels.filter((m) => m !== whisperModel).length > 0 && (
                      <div className={styles.settingRowStack}>
                        <span className={styles.settingLabel}>Other Downloaded Lyrics Models</span>
                        <div className={styles.btnRow}>
                          {cacheInfo.downloadedWhisperModels
                            .filter((m) => m !== whisperModel)
                            .map((m) => (
                              <button
                                key={m}
                                type="button"
                                className={`${styles.btn} ${styles.btnSm}`}
                                disabled={busyKey !== null}
                                onClick={() => void handleDeleteModel(`whisper:${m}`, `Whisper (${m})`)}
                                title={`Remove model ${m}`}
                              >
                                <Trash2 size={12} />
                                Remove {m}
                              </button>
                            ))}
                        </div>
                      </div>
                    )}

                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Romanization Dictionary (IPADIC + UniDic)
                          {romaDict?.installed ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Installed · {(romaDict.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Optional
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Full Japanese morphological analyzer (IPADIC, ~10.5 MB zip) plus UniDic rare-kanji supplement (~0.6 MB). Japanese Kana &amp; Korean Hangul work offline without any download.
                        </span>
                        {busyKey === 'dl:unidic' && downloadProgress && (
                          <>
                            <span className={styles.settingHint}>
                              {downloadProgress.message} · {downloadProgress.percent}%
                            </span>
                            <div className={styles.progressBar} aria-hidden="true">
                              <div
                                className={styles.progressFill}
                                style={{
                                  width: `${Math.min(100, Math.max(4, downloadProgress.percent))}%`,
                                }}
                              />
                            </div>
                          </>
                        )}
                      </div>
                      <div className={styles.btnRow}>
                        <button
                          type="button"
                          className={`${styles.btn} ${romaDict?.installed ? styles.btnSm : styles.btnPrimary}`}
                          disabled={busyKey !== null}
                          onClick={() => void handleDownloadRomanizationDict()}
                        >
                          <Download size={14} />
                          {busyKey === 'dl:unidic' ? 'Downloading...' : 'Download Dictionary'}
                        </button>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnSm}`}
                          disabled={busyKey !== null || !romaDict?.installed}
                          onClick={() => void handleDeleteRomanizationDict()}
                        >
                          <Trash2 size={13} />
                          Delete
                        </button>
                      </div>
                    </div>

                    {/* 5. yt-dlp & ffmpeg Media Tools */}
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          yt-dlp (YouTube Audio Downloader)
                          {mediaTools?.ytDlp ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Installed · {mediaTools.ytDlpVersion}
                              {mediaTools.ytDlpSource === 'app' ? ' (App Bin)' : ' (PATH)'}
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Not Downloaded · ~15 MB
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Downloads YouTube audio streams directly into Kordora&apos;s bin folder to keep the installer small.
                        </span>
                      </div>
                      <div className={styles.btnRow}>
                        <button
                          type="button"
                          className={`${styles.btn} ${mediaTools?.ytDlp ? styles.btnSm : styles.btnPrimary}`}
                          disabled={busyKey !== null}
                          onClick={() => void handleDownloadYtDlp()}
                        >
                          <Download size={14} />
                          {busyKey === 'dl:yt-dlp'
                            ? 'Downloading...'
                            : mediaTools?.ytDlp
                              ? 'Update yt-dlp'
                              : 'Download yt-dlp'}
                        </button>
                      </div>
                    </div>

                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          FFmpeg (Audio Decoder &amp; Cover Art)
                          {mediaTools?.ffmpeg ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Installed
                              {mediaTools.ffmpegSource === 'app' ? ' (App Bin)' : ' (PATH)'}
                              {mediaTools.ffprobe ? ' · ffprobe ready' : ' · ffprobe missing'}
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Not Found
                              {mediaTools?.ffprobe === false ? ' · ffprobe missing' : ''}
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Required for MP3/FLAC/M4A/Opus decoding and cover extraction. Download FFmpeg and ffprobe into the app bin, or place them on PATH.
                        </span>
                      </div>
                      <div className={styles.btnRow}>
                        <button
                          type="button"
                          className={`${styles.btn} ${mediaTools?.ffmpeg ? styles.btnSm : styles.btnPrimary}`}
                          disabled={busyKey !== null}
                          onClick={() => void handleDownloadFfmpeg()}
                        >
                          <Download size={14} />
                          {busyKey === 'dl:ffmpeg'
                            ? 'Downloading...'
                            : mediaTools?.ffmpeg
                              ? 'Reinstall FFmpeg'
                              : 'Download FFmpeg'}
                        </button>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnSm}`}
                          onClick={() => void kordoraApi.openFolderPath(`${cacheInfo.appDataDir}/bin`)}
                        >
                          <FolderOpen size={13} />
                          Open bin Folder
                        </button>
                      </div>
                    </div>

                    {/* 6. Python & AI Runtime via uv */}
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Python &amp; AI Libraries (via uv)
                          {mediaTools?.python && mediaTools?.aiLibsReady ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              {mediaTools.pythonVersion || 'Python'} · Ready
                              {mediaTools.pythonSource === 'app-venv'
                                ? ' (App Venv)'
                                : mediaTools.pythonSource === 'dev-venv'
                                  ? ' (Dev Venv)'
                                  : ' (System)'}
                            </span>
                          ) : mediaTools?.python ? (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              {mediaTools.pythonVersion || 'Python'} · AI Libs Missing
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Not Installed
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Downloads uv (~15 MB) if needed, provisions an isolated Python 3.11 runtime, and installs numpy, torch, transformers, demucs, stable-ts, onnxruntime &amp; librosa.
                        </span>
                      </div>
                      <div className={styles.btnRow}>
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
                              ? 'Re-install / Update AI Libs'
                              : mediaTools?.uv
                                ? 'Setup Python & AI Libs'
                                : 'Download uv & Setup AI'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'storage' && (
            <section className={styles.section}>
              <div className={styles.sectionHeader}>
                <div>
                  <h2 className={styles.sectionTitle}>Storage &amp; Cache Management</h2>
                  <p className={styles.sectionDesc}>
                    Move your song media or AI model cache to another drive, or clean temporary files.
                  </p>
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

              {!cacheInfo ? (
                <div className={styles.settingRowStack}>
                  <div className={styles.notice}>
                    Storage management is only available in the desktop app.
                  </div>
                </div>
              ) : (
                <div className={styles.rowList}>
                  <div className={styles.settingRowStack}>
                    <div className={styles.storageGrid}>
                      <div className={styles.storageCard}>
                        <span className={styles.storageLabel}>AI Models</span>
                        <span className={styles.storageValue}>
                          {formatBytes(cacheInfo.modelCacheBytes)}
                        </span>
                        <span className={styles.storageSub}>
                          Whisper {formatBytes(cacheInfo.whisperBytes)} · BTC {formatBytes(cacheInfo.huggingfaceBytes)} · ONNX {formatBytes(cacheInfo.onnxBytes)}
                        </span>
                      </div>
                      <div className={styles.storageCard}>
                        <span className={styles.storageLabel}>Separated Audio Stems</span>
                        <span className={styles.storageValue}>{formatBytes(cacheInfo.stemsBytes)}</span>
                        <span className={styles.storageSub}>Safe to clear anytime</span>
                      </div>
                      <div className={styles.storageCard}>
                        <span className={styles.storageLabel}>Temporary Files</span>
                        <span className={styles.storageValue}>{formatBytes(cacheInfo.tmpBytes)}</span>
                        <span className={styles.storageSub}>Transient scratch files</span>
                      </div>
                      <div className={styles.storageCard}>
                        <span className={styles.storageLabel}>Songs &amp; Library Data</span>
                        <span className={styles.storageValue}>
                          {formatBytes(cacheInfo.mediaBytes - cacheInfo.stemsBytes + cacheInfo.dbBytes)}
                        </span>
                        <span className={styles.storageSub}>Audio files, covers &amp; chords</span>
                      </div>
                    </div>
                  </div>

                  <div className={styles.settingRowStack}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Media &amp; Stem Folder Location</span>
                      <span className={styles.settingHint}>
                        Moves imported audio, cover thumbnails, and instrumental stems to a custom drive and updates database paths automatically.
                      </span>
                    </div>
                    <div className={styles.btnRow}>
                      <input
                        id="media-cache-dir"
                        type="text"
                        className={styles.input}
                        value={mediaPathInput}
                        onChange={(e) => setMediaPathInput(e.target.value)}
                        placeholder="D:\Kordora\media"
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
                        <FolderOpen size={14} />
                        Open Folder
                      </button>
                    </div>
                    <div className={styles.btnRow}>
                      <span className={styles.settingHint}>Quick presets:</span>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm}`}
                        disabled={busyKey !== null}
                        onClick={() => void handleMigrateMedia('D:\\Kordora\\media')}
                      >
                        Drive D (D:\Kordora\media)
                      </button>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm}`}
                        disabled={busyKey !== null}
                        onClick={() => void handleMigrateMedia('E:\\Kordora\\media')}
                      >
                        Drive E (E:\Kordora\media)
                      </button>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm}`}
                        disabled={busyKey !== null}
                        onClick={() => void handleMigrateMedia(`${cacheInfo.appDataDir}\\media`)}
                      >
                        Default AppData
                      </button>
                    </div>
                  </div>

                  <div className={styles.settingRowStack}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>AI Model Folder Location</span>
                      <span className={styles.settingHint}>
                        Recommended to choose another drive if system storage is low. Automatically migrates downloaded models.
                      </span>
                    </div>
                    <div className={styles.btnRow}>
                      <input
                        id="model-cache-dir"
                        type="text"
                        className={styles.input}
                        value={cachePathInput}
                        onChange={(e) => setCachePathInput(e.target.value)}
                        placeholder="D:\Kordora\models"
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
                        <FolderOpen size={14} />
                        Open Folder
                      </button>
                    </div>
                    <div className={styles.btnRow}>
                      <span className={styles.settingHint}>Quick presets:</span>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm}`}
                        disabled={busyKey !== null}
                        onClick={() => void handleMigrateCache('D:\\Kordora\\models')}
                      >
                        Drive D (D:\Kordora\models)
                      </button>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm}`}
                        disabled={busyKey !== null}
                        onClick={() => void handleMigrateCache('E:\\Kordora\\models')}
                      >
                        Drive E (E:\Kordora\models)
                      </button>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm}`}
                        disabled={busyKey !== null}
                        onClick={() => void handleMigrateCache(`${cacheInfo.appDataDir}\\models`)}
                      >
                        Default AppData
                      </button>
                    </div>
                  </div>

                  <div className={styles.settingRowStack}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Remove Individual AI Models</span>
                      <span className={styles.settingHint}>
                        Delete only specific models you no longer use.
                      </span>
                    </div>
                    <div className={styles.btnRow}>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || !cacheInfo.btcInstalled}
                        onClick={() => void handleDeleteModel('btc', 'BTC Transformer')}
                      >
                        <Trash2 size={13} />
                        Remove BTC Transformer
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || !cacheInfo.cremaInstalled}
                        onClick={() => void handleDeleteModel('crema', 'CREMA ONNX')}
                      >
                        <Trash2 size={13} />
                        Remove CREMA ONNX ({formatBytes(cacheInfo.onnxBytes)})
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || !cacheInfo.demucsInstalled}
                        onClick={() => void handleDeleteModel('demucs', 'Demucs (htdemucs)')}
                      >
                        <Trash2 size={13} />
                        Remove Demucs
                      </button>
                      {cacheInfo.downloadedWhisperModels.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={styles.btn}
                          disabled={busyKey !== null}
                          onClick={() => void handleDeleteModel(`whisper:${m}`, `Whisper (${m})`)}
                        >
                          <Trash2 size={13} />
                          Remove Whisper {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={styles.settingRowStack}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Clean Cache Data</span>
                      <span className={styles.settingHint}>
                        Clears temporary files or downloaded caches. Your saved songs, lyrics, and chord edits remain untouched.
                      </span>
                    </div>
                    <div className={styles.btnRow}>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || cacheInfo.tmpBytes === 0}
                        onClick={() => void handleClearCache('tmp', 'Temporary files')}
                      >
                        <Trash2 size={14} />
                        Clear Temporary Files ({formatBytes(cacheInfo.tmpBytes)})
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || cacheInfo.stemsBytes === 0}
                        onClick={() => void handleClearCache('stems', 'Separated audio stem cache')}
                      >
                        <Trash2 size={14} />
                        Clear Stem Cache ({formatBytes(cacheInfo.stemsBytes)})
                      </button>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnDanger}`}
                        disabled={busyKey !== null || cacheInfo.modelCacheBytes === 0}
                        onClick={() => void handleClearCache('models', 'All AI models')}
                      >
                        <Trash2 size={14} />
                        Clear All AI Models ({formatBytes(cacheInfo.modelCacheBytes)})
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {tab === 'about' && (
            <>
              <section className={styles.section}>
                <div className={styles.sectionHeader}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <img
                      src="/kordora.svg"
                      alt="Kordora"
                      width={44}
                      height={44}
                      style={{ flexShrink: 0, display: 'block' }}
                    />
                    <div>
                      <h2 className={styles.sectionTitle}>
                        {appInfo?.name ?? 'Kordora'}{' '}
                        <span className={`${styles.badge} ${styles.badgeAccent}`} style={{ marginLeft: 6 }}>
                          v{appInfo?.version ?? '0.2.0'}
                        </span>
                      </h2>
                      <p className={styles.sectionSub}>
                        Local-First Desktop Guitar Studio, Chord Lab &amp; AI Transcription
                      </p>
                    </div>
                  </div>
                  <div className={styles.btnRow}>
                    <button
                      type="button"
                      className={styles.btn}
                      onClick={() =>
                        void kordoraApi.openExternalUrl('https://github.com/SayMaven/kordora')
                      }
                    >
                      <ExternalLink size={13} />
                      GitHub Repository
                    </button>
                  </div>
                </div>

                <div className={styles.rowList}>
                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Developer &amp; Maintainer</span>
                      <span className={styles.settingHint}>
                        Built and maintained by SayMaven &amp; Kordora contributors.
                      </span>
                    </div>
                    <span className={`${styles.badge} ${styles.badgeNeutral}`}>SayMaven</span>
                  </div>

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>License</span>
                      <span className={styles.settingHint}>
                        Open-source copyleft software licensed under GNU General Public License v3.0 (GPL-3.0-only).
                      </span>
                    </div>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSm}`}
                      onClick={() =>
                        void kordoraApi.openExternalUrl(
                          'https://github.com/SayMaven/kordora/blob/main/LICENSE',
                        )
                      }
                    >
                      <ExternalLink size={12} />
                      GPL-3.0
                    </button>
                  </div>

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Storage &amp; Database</span>
                      <span className={styles.settingHint}>
                        {appInfo?.dbPath ?? 'Local SQLite (WAL + FTS5)'}
                      </span>
                    </div>
                    <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                      {appInfo?.storageMode ?? 'local-only'}
                    </span>
                  </div>
                </div>
              </section>

              <section className={styles.section}>
                <div className={styles.sectionHeader}>
                  <div>
                    <h2 className={styles.sectionTitle}>Engines, Frameworks &amp; AI Models</h2>
                    <p className={styles.sectionSub}>
                      Core technologies and local inference models powering Kordora.
                    </p>
                  </div>
                </div>

                <div className={styles.rowList}>
                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Desktop Shell &amp; Backend</span>
                      <span className={styles.settingHint}>
                        Tauri v2 · Rust (2024 Edition) · SQLite (rusqlite, WAL + FTS5) · React 19 · TypeScript · OKLCH Design System
                      </span>
                    </div>
                  </div>

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Music Theory &amp; Audio Engine</span>
                      <span className={styles.settingHint}>
                        Dynamic fretboard voicing solver (58 chord qualities, 6 tunings + custom, 7 scales), ChordPro &amp; LRC parsers, Web Audio guitar synth &amp; real-time pitch tuner.
                      </span>
                    </div>
                  </div>

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Chord Recognition Models</span>
                      <span className={styles.settingHint}>
                        puar-playground/btc-chord (Bi-Directional Transformer) · crema_chords.onnx (CREMA ONNX) · ffmpeg + numpy Chroma DSP fallback.
                      </span>
                    </div>
                  </div>

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Stem Separation &amp; Lyrics Alignment</span>
                      <span className={styles.settingHint}>
                        Meta Demucs (htdemucs) for vocal/instrumental isolation · LRCLIB API + stable-whisper (stable-ts) &amp; silero-vad for lyric timestamp sync.
                      </span>
                    </div>
                  </div>

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Media &amp; Runtime Tooling</span>
                      <span className={styles.settingHint}>
                        yt-dlp (YouTube audio extraction) · FFmpeg (audio decoding &amp; artwork) · Astral uv (isolated Python 3.11 AI runtime).
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
