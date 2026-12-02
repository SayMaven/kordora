import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  Moon,
  RefreshCw,
  Sliders,
  Sun,
  Trash2,
} from 'lucide-react';
import { TUNING_PRESETS } from '../domain/constants';
import {
  kordoraApi,
  type MediaToolStatus,
  type StorageCacheInfo,
} from '../lib/kordoraApi';
import styles from './SettingsView.module.css';

export type ChordEngineOption = 'btc-transformer' | 'crema-onnx' | 'dsp-fallback';
export type BtcVocaOption = 'large' | 'small';
export type WhisperModelOption = 'tiny' | 'base' | 'small' | 'medium' | 'large-v3' | 'turbo';
export type AlignLanguageOption = 'auto' | 'id' | 'ja' | 'en';
type SettingsTab = 'general' | 'models' | 'storage';

interface SettingsViewProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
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

const CHORD_ENGINE_OPTIONS: readonly SelectOption<ChordEngineOption>[] = [
  {
    value: 'btc-transformer',
    label: 'Analisis AI Presisi — BTC Transformer',
    subtitle: 'Urutan otomatis: BTC Transformer → CREMA ONNX → DSP Chroma.',
  },
  {
    value: 'crema-onnx',
    label: 'Mode Ringan Universal — CREMA ONNX',
    subtitle: 'Cepat di CPU tanpa PyTorch (fallback ke DSP Chroma).',
  },
  {
    value: 'dsp-fallback',
    label: 'Mode Cepat Offline — DSP Chroma',
    subtitle: 'DSP Chroma + Beat-Synced · Ringan & instan tanpa mengunduh model AI.',
  },
];

const BTC_VOCA_OPTIONS: readonly SelectOption<BtcVocaOption>[] = [
  {
    value: 'large',
    label: '170 Chord Lengkap (btc_model_large_voca)',
    subtitle: 'Mencakup major, minor, 7, maj7, m7, dim, aug, sus2, sus4, 6, m6.',
  },
  {
    value: 'small',
    label: '25 Chord Dasar — Major & Minor (btc_model)',
    subtitle: 'Sederhana untuk gitar pemula: hanya chord major & minor dasar tanpa 7th/dim.',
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
    label: 'Cepat — Whisper tiny (~39M)',
    size: '~75 MB',
    subtitle: 'stable-ts (tiny) · Paling ringan & cepat untuk vokal bersih tanpa musik ramai.',
  },
  {
    value: 'base',
    label: 'Ringan — Whisper base (~74M)',
    size: '~140 MB',
    subtitle: 'stable-ts (base) · Cepat dan cukup akurat untuk rekaman akustik sederhana.',
  },
  {
    value: 'small',
    label: 'Seimbang — Whisper small (~244M) · Rekomendasi',
    size: '~460 MB',
    subtitle: 'stable-ts (small) · Terbaik untuk lagu Indonesia, Jepang, maupun Inggris.',
  },
  {
    value: 'medium',
    label: 'Akurasi Tinggi — Whisper medium (~769M)',
    size: '~1.5 GB',
    subtitle: 'stable-ts (medium) · Lebih peka pada vokal cepat/ber-efek, butuh VRAM lebih.',
  },
  {
    value: 'large-v3',
    label: 'Maksimal — Whisper large-v3 (~1.55B)',
    size: '~3.0 GB',
    subtitle: 'stable-ts (large-v3) · Ketelitian tertinggi untuk lagu sulit, ukuran unduhan besar.',
  },
  {
    value: 'turbo',
    label: 'Cepat Akurat — Whisper turbo (~809M)',
    size: '~1.6 GB',
    subtitle: 'stable-ts (large-v3-turbo) · Mendekati akurasi maksimal dengan proses lebih cepat.',
  },
];

const LANGUAGE_OPTIONS: readonly SelectOption<AlignLanguageOption>[] = [
  { value: 'auto', label: 'Deteksi Otomatis', subtitle: 'Otomatis mengenali lirik Latin & Jepang' },
  { value: 'id', label: 'Bahasa Indonesia', subtitle: 'Optimalkan untuk lagu berbahasa Indonesia' },
  { value: 'ja', label: 'Bahasa Jepang', subtitle: 'Optimalkan untuk Kanji / Hiragana / Katakana' },
  { value: 'en', label: 'Bahasa Inggris', subtitle: 'Optimalkan untuk lagu berbahasa Inggris' },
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
  const [cachePathInput, setCachePathInput] = useState('');
  const [mediaPathInput, setMediaPathInput] = useState('');
  const [loadingCache, setLoadingCache] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{ percent: number; message: string } | null>(
    null,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCacheInfo = async () => {
    setLoadingCache(true);
    setErrorMsg(null);
    try {
      const [info, tools] = await Promise.all([
        kordoraApi.getStorageCacheInfo(),
        kordoraApi.checkMediaTools(),
      ]);
      setCacheInfo(info);
      setMediaTools(tools);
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
    void loadCacheInfo();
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
    setDownloadProgress({ percent: 5, message: `Menyiapkan unduhan ${label}...` });
    setErrorMsg(null);
    try {
      const updated = await kordoraApi.downloadAiModel(modelKey);
      setCacheInfo(updated);
      onNotify(`${label} berhasil diunduh dan siap digunakan.`);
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
      onNotify(`${label} dihapus dari cache lokal.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadYtDlp = async () => {
    setBusyKey('dl:yt-dlp');
    setDownloadProgress({ percent: 35, message: 'Mengunduh yt-dlp resmi (~15 MB)...' });
    setErrorMsg(null);
    try {
      const updatedTools = await kordoraApi.downloadYtDlp();
      setMediaTools(updatedTools);
      onNotify(`yt-dlp ${updatedTools.ytDlpVersion} berhasil diunduh dan siap dipakai.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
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
      onNotify(`Lokasi folder model dipindahkan ke ${updated.modelCacheDir}`);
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
      onNotify(`Lokasi folder lagu & stem dipindahkan ke ${updated.mediaCacheDir}`);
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
      onNotify(`${label} berhasil dibersihkan.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const tuningOptions: SelectOption<string>[] = Object.values(TUNING_PRESETS).map((preset) => ({
    value: preset.id,
    label: preset.name,
    subtitle: `Senar terbuka: ${preset.labels.join(' · ')}`,
  }));

  const downloadedWhisperSet = new Set(cacheInfo?.downloadedWhisperModels ?? []);
  const selectedWhisperMeta =
    WHISPER_MODEL_OPTIONS.find((m) => m.value === whisperModel) ?? WHISPER_MODEL_OPTIONS[2];
  const selectedWhisperInstalled = downloadedWhisperSet.has(whisperModel);

  const whisperDropdownOptions: SelectOption<WhisperModelOption>[] = WHISPER_MODEL_OPTIONS.map(
    (m) => ({
      value: m.value,
      label: m.label,
      badge: downloadedWhisperSet.has(m.value) ? 'Terpasang' : m.size,
      subtitle: m.subtitle,
    }),
  );

  return (
    <div className={styles.page}>
      <div className={styles.layout}>
        {/* Left Navigation */}
        <nav className={styles.nav} aria-label="Kategori Pengaturan">
          <button
            type="button"
            className={`${styles.navItem} ${tab === 'general' ? styles.navItemActive : ''}`}
            onClick={() => setTab('general')}
          >
            <Sliders size={16} />
            Umum &amp; Gitar
          </button>
          <button
            type="button"
            className={`${styles.navItem} ${tab === 'models' ? styles.navItemActive : ''}`}
            onClick={() => setTab('models')}
          >
            <Cpu size={16} />
            Mesin AI &amp; Model
          </button>
          <button
            type="button"
            className={`${styles.navItem} ${tab === 'storage' ? styles.navItemActive : ''}`}
            onClick={() => setTab('storage')}
          >
            <HardDrive size={16} />
            Penyimpanan &amp; Cache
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
                  <h2 className={styles.sectionTitle}>Tampilan &amp; Preferensi Gitar</h2>
                  <p className={styles.sectionDesc}>
                    Atur tema aplikasi, posisi tangan pada diagram chord, dan tuning gitar standar.
                  </p>
                </div>
              </div>

              <div className={styles.rowList}>
                <div className={styles.settingRow}>
                  <div className={styles.settingInfo}>
                    <span className={styles.settingLabel}>Tema Aplikasi</span>
                    <span className={styles.settingHint}>
                      Pilih tampilan terang untuk ruangan cerah atau gelap untuk ruang latihan redup.
                    </span>
                  </div>
                  <div className={styles.segmented} role="group" aria-label="Tema Aplikasi">
                    <button
                      type="button"
                      className={`${styles.segBtn} ${theme === 'light' ? styles.segBtnActive : ''}`}
                      onClick={() => theme !== 'light' && onToggleTheme()}
                    >
                      <Sun size={14} />
                      Terang
                    </button>
                    <button
                      type="button"
                      className={`${styles.segBtn} ${theme === 'dark' ? styles.segBtnActive : ''}`}
                      onClick={() => theme !== 'dark' && onToggleTheme()}
                    >
                      <Moon size={14} />
                      Gelap
                    </button>
                  </div>
                </div>

                <div className={styles.settingRow}>
                  <div className={styles.settingInfo}>
                    <span className={styles.settingLabel}>Mode Pemain Kidal</span>
                    <span className={styles.settingHint}>
                      Cerminkan diagram chord dan fretboard gitar untuk pegangan tangan kiri.
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={leftHanded}
                    className={`${styles.switch} ${leftHanded ? styles.switchOn : ''}`}
                    onClick={onToggleLeftHanded}
                    title="Aktifkan atau matikan mode kidal"
                  >
                    <span className={styles.switchThumb} />
                  </button>
                </div>

                <div className={styles.settingRow}>
                  <div className={styles.settingInfo}>
                    <span className={styles.settingLabel}>Tuning Gitar Default</span>
                    <span className={styles.settingHint}>
                      Nada senar dasar yang dipakai saat membuka Studio atau Chord Lab.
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
                    <h2 className={styles.sectionTitle}>Pengaturan Pembacaan Chord &amp; Lirik</h2>
                    <p className={styles.sectionDesc}>
                      Pilih keseimbangan antara kecepatan dan ketelitian saat lagu dianalisis.
                    </p>
                  </div>
                </div>

                <div className={styles.rowList}>
                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>
                        Engine Deteksi Chord
                      </span>
                      <span className={styles.settingHint}>
                        Urutan otomatis: BTC Transformer → CREMA ONNX → DSP Chroma.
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
                        <span className={styles.settingLabel}>Sub-Model BTC Transformer</span>
                        <span className={styles.settingHint}>
                          Pilih antara kosakata 170 chord lengkap atau 25 chord dasar (major/minor).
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
                        Pemisah Instrumen &amp; Vokal (Demucs htdemucs)
                      </span>
                      <span className={styles.settingHint}>
                        Memisahkan stem drum, bass, dan vokal sebelum membaca chord (lebih akurat, proses lebih lama).
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={defaultUseDemucs}
                      className={`${styles.switch} ${defaultUseDemucs ? styles.switchOn : ''}`}
                      onClick={onToggleDefaultDemucs}
                      title="Aktifkan pemisahan instrumen Demucs default"
                    >
                      <span className={styles.switchThumb} />
                    </button>
                  </div>

                  <div className={styles.settingRow}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>
                        Model Sinkronisasi Lirik (stable-ts / Whisper)
                      </span>
                      <span className={styles.settingHint}>
                        Dipakai saat kamu menekan Auto-Sync AI pada lirik tanpa timestamp.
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
                      <span className={styles.settingLabel}>Bahasa Utama Lirik</span>
                      <span className={styles.settingHint}>
                        Deteksi otomatis sudah mendukung lirik berbahasa Indonesia, Inggris, dan Jepang.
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
                    <h2 className={styles.sectionTitle}>Unduh &amp; Kelola Komponen AI</h2>
                    <p className={styles.sectionDesc}>
                      Unduh model sekali saja agar fitur analisis chord dan sinkronisasi lirik siap dipakai offline.
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnSm}`}
                    disabled={loadingCache || busyKey !== null}
                    onClick={() => void loadCacheInfo()}
                  >
                    <RefreshCw size={13} />
                    Cek Status
                  </button>
                </div>

                {!cacheInfo ? (
                  <div className={styles.settingRowStack}>
                    <div className={styles.notice}>
                      Status unduhan model hanya tersedia saat menjalankan aplikasi desktop Kordora.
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
                              Terpasang
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Belum Diunduh · ~105 MB
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Model deteksi chord utama (Bi-Directional Transformer) untuk membaca progresi chord dari audio.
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
                            {busyKey === 'dl:btc' ? 'Mengunduh...' : 'Unduh'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDeleteModel('btc', 'Model BTC Transformer')}
                          >
                            <Trash2 size={13} />
                            Hapus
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
                              Terpasang
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Belum Diunduh · ~35 MB
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Model deteksi chord ringan berbasis ONNX Runtime (cepat di CPU, otomatis jadi cadangan jika BTC tidak tersedia).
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
                            {busyKey === 'dl:crema' ? 'Mengunduh...' : 'Unduh'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDeleteModel('crema', 'Model CREMA ONNX')}
                          >
                            <Trash2 size={13} />
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 3. Demucs */}
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          Demucs (htdemucs) — Pemisah Stem Audio
                          {cacheInfo.demucsInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Terpasang
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Belum Diunduh · ~85 MB
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Opsional. Memisahkan drum, bass, instrumen, dan vokal untuk analisis chord &amp; lirik lebih jernih.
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
                            {busyKey === 'dl:demucs' ? 'Mengunduh...' : 'Unduh'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() => void handleDeleteModel('demucs', 'Model Demucs (htdemucs)')}
                          >
                            <Trash2 size={13} />
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 3. Selected Whisper Model */}
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          stable-ts / Whisper ({whisperModel})
                          {selectedWhisperInstalled ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Terpasang
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Belum Diunduh · {selectedWhisperMeta.size}
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Model penyelarasan otomatis (Forced Alignment) untuk mengubah plain lyrics menjadi lirik bertimestamp.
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
                                `Model Lirik (${whisperModel})`,
                              )
                            }
                          >
                            <Download size={14} />
                            {busyKey === `dl:whisper:${whisperModel}` ? 'Mengunduh...' : 'Unduh'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnSm}`}
                            disabled={busyKey !== null}
                            onClick={() =>
                              void handleDeleteModel(
                                `whisper:${whisperModel}`,
                                `Model Lirik (${whisperModel})`,
                              )
                            }
                          >
                            <Trash2 size={13} />
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>

                    {cacheInfo.downloadedWhisperModels.filter((m) => m !== whisperModel).length > 0 && (
                      <div className={styles.settingRowStack}>
                        <span className={styles.settingLabel}>Model Lirik Lain yang Tersimpan</span>
                        <div className={styles.btnRow}>
                          {cacheInfo.downloadedWhisperModels
                            .filter((m) => m !== whisperModel)
                            .map((m) => (
                              <button
                                key={m}
                                type="button"
                                className={`${styles.btn} ${styles.btnSm}`}
                                disabled={busyKey !== null}
                                onClick={() => void handleDeleteModel(`whisper:${m}`, `Model Lirik (${m})`)}
                                title={`Hapus model ${m}`}
                              >
                                <Trash2 size={12} />
                                Hapus {m}
                              </button>
                            ))}
                        </div>
                      </div>
                    )}

                    {/* 5. yt-dlp & ffmpeg Media Tools */}
                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          yt-dlp (Unduh Audio YouTube)
                          {mediaTools?.ytDlp ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Terpasang · {mediaTools.ytDlpVersion}
                              {mediaTools.ytDlpSource === 'app' ? ' (Lokal App)' : ' (PATH)'}
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Belum Diunduh · ~15 MB
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Alat unduhan audio YouTube. Diunduh ke folder bin aplikasi agar installer Kordora tetap ringan.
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
                            ? 'Mengunduh...'
                            : mediaTools?.ytDlp
                              ? 'Perbarui yt-dlp'
                              : 'Unduh yt-dlp'}
                        </button>
                      </div>
                    </div>

                    <div className={styles.settingRow}>
                      <div className={styles.settingInfo}>
                        <span className={styles.settingLabel}>
                          FFmpeg (Dekoder &amp; Konverter Audio)
                          {mediaTools?.ffmpeg ? (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                              <CheckCircle2 size={11} />
                              Terpasang
                            </span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeWarn}`}>
                              Belum Ditemukan
                            </span>
                          )}
                        </span>
                        <span className={styles.settingHint}>
                          Wajib untuk membaca file MP3/FLAC/M4A/Opus. Letakkan di PATH sistem atau di {cacheInfo.appDataDir}\bin\ffmpeg.exe.
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm}`}
                        onClick={() => void kordoraApi.openFolderPath(`${cacheInfo.appDataDir}\\bin`)}
                      >
                        <FolderOpen size={13} />
                        Buka Folder bin
                      </button>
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
                  <h2 className={styles.sectionTitle}>Penyimpanan &amp; Pembersihan Cache</h2>
                  <p className={styles.sectionDesc}>
                    Pindahkan folder unduhan model AI ke drive yang lebih lega atau bersihkan file sementara.
                  </p>
                </div>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSm}`}
                  onClick={() => void loadCacheInfo()}
                  disabled={loadingCache || busyKey !== null}
                >
                  <RefreshCw size={13} />
                  {loadingCache ? 'Memuat...' : 'Perbarui'}
                </button>
              </div>

              {!cacheInfo ? (
                <div className={styles.settingRowStack}>
                  <div className={styles.notice}>
                    Manajemen folder penyimpanan hanya tersedia pada aplikasi desktop Kordora.
                  </div>
                </div>
              ) : (
                <div className={styles.rowList}>
                  <div className={styles.settingRowStack}>
                    <div className={styles.storageGrid}>
                      <div className={styles.storageCard}>
                        <span className={styles.storageLabel}>Model AI Terpasang</span>
                        <span className={styles.storageValue}>
                          {formatBytes(cacheInfo.modelCacheBytes)}
                        </span>
                        <span className={styles.storageSub}>
                          Whisper {formatBytes(cacheInfo.whisperBytes)} · BTC {formatBytes(cacheInfo.huggingfaceBytes)} · ONNX {formatBytes(cacheInfo.onnxBytes)}
                        </span>
                      </div>
                      <div className={styles.storageCard}>
                        <span className={styles.storageLabel}>Cache Pemisahan Audio</span>
                        <span className={styles.storageValue}>{formatBytes(cacheInfo.stemsBytes)}</span>
                        <span className={styles.storageSub}>Aman dihapus kapan saja</span>
                      </div>
                      <div className={styles.storageCard}>
                        <span className={styles.storageLabel}>File Sementara</span>
                        <span className={styles.storageValue}>{formatBytes(cacheInfo.tmpBytes)}</span>
                        <span className={styles.storageSub}>File kerja sementara</span>
                      </div>
                      <div className={styles.storageCard}>
                        <span className={styles.storageLabel}>Lagu &amp; Proyek Kamu</span>
                        <span className={styles.storageValue}>
                          {formatBytes(cacheInfo.mediaBytes - cacheInfo.stemsBytes + cacheInfo.dbBytes)}
                        </span>
                        <span className={styles.storageSub}>Audio lagu &amp; catatan chord kamu</span>
                      </div>
                    </div>
                  </div>

                  <div className={styles.settingRowStack}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Lokasi Penyimpanan Lagu, Audio &amp; Stem</span>
                      <span className={styles.settingHint}>
                        Memindahkan seluruh audio lagu dan cache stem Demucs (termasuk trek Tanpa Vokal) ke drive pilihanmu dan memperbarui database otomatis.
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
                        {busyKey === 'migrate-media' ? 'Memindahkan...' : 'Pindah & Simpan'}
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        onClick={() => void kordoraApi.openFolderPath(cacheInfo.mediaCacheDir)}
                      >
                        <FolderOpen size={14} />
                        Buka Folder
                      </button>
                    </div>
                    <div className={styles.btnRow}>
                      <span className={styles.settingHint}>Pilihan cepat:</span>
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
                        Bawaan AppData
                      </button>
                    </div>
                  </div>

                  <div className={styles.settingRowStack}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Lokasi Penyimpanan Model AI</span>
                      <span className={styles.settingHint}>
                        Disarankan memilih drive selain C apabila ruang sistem kamu hampir penuh. Memindahkan lokasi otomatis membawa semua model yang sudah diunduh.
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
                        {busyKey === 'migrate' ? 'Memindahkan...' : 'Pindah & Simpan'}
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        onClick={() => void kordoraApi.openFolderPath(cacheInfo.modelCacheDir)}
                      >
                        <FolderOpen size={14} />
                        Buka Folder
                      </button>
                    </div>
                    <div className={styles.btnRow}>
                      <span className={styles.settingHint}>Pilihan cepat:</span>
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
                        Bawaan AppData
                      </button>
                    </div>
                  </div>

                  <div className={styles.settingRowStack}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Hapus Model AI Terpisah</span>
                      <span className={styles.settingHint}>
                        Hapus hanya model tertentu yang tidak lagi kamu gunakan tanpa menyentuh model lainnya.
                      </span>
                    </div>
                    <div className={styles.btnRow}>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || !cacheInfo.btcInstalled}
                        onClick={() => void handleDeleteModel('btc', 'Model BTC Transformer')}
                      >
                        <Trash2 size={13} />
                        Hapus BTC Transformer
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || !cacheInfo.cremaInstalled}
                        onClick={() => void handleDeleteModel('crema', 'Model CREMA ONNX')}
                      >
                        <Trash2 size={13} />
                        Hapus CREMA ONNX ({formatBytes(cacheInfo.onnxBytes)})
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || !cacheInfo.demucsInstalled}
                        onClick={() => void handleDeleteModel('demucs', 'Model Demucs (htdemucs)')}
                      >
                        <Trash2 size={13} />
                        Hapus Demucs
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
                          Hapus Whisper {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={styles.settingRowStack}>
                    <div className={styles.settingInfo}>
                      <span className={styles.settingLabel}>Bersihkan Data Cache</span>
                      <span className={styles.settingHint}>
                        Membersihkan cache hanya menghapus file sementara atau model unduhan agar ruang penyimpanan lega. Semua lagu, lirik, dan chord editan kamu tetap aman.
                      </span>
                    </div>
                    <div className={styles.btnRow}>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || cacheInfo.tmpBytes === 0}
                        onClick={() => void handleClearCache('tmp', 'File sementara')}
                      >
                        <Trash2 size={14} />
                        Hapus File Sementara ({formatBytes(cacheInfo.tmpBytes)})
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={busyKey !== null || cacheInfo.stemsBytes === 0}
                        onClick={() => void handleClearCache('stems', 'Cache pemisahan audio')}
                      >
                        <Trash2 size={14} />
                        Hapus Cache Pemisahan Audio ({formatBytes(cacheInfo.stemsBytes)})
                      </button>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnDanger}`}
                        disabled={busyKey !== null || cacheInfo.modelCacheBytes === 0}
                        onClick={() => void handleClearCache('models', 'Semua model AI')}
                      >
                        <Trash2 size={14} />
                        Hapus Semua Model AI ({formatBytes(cacheInfo.modelCacheBytes)})
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
