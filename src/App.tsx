import { useCallback, useEffect, useState } from 'react';
import { Sidebar, type StudioRoute } from './components/Sidebar';
import { Button, Modal } from './components/ui';
import { TUNING_PRESETS } from './domain/constants';
import { parseChordProToSong } from './domain/songFormat';
import type { ChordVoicing, KordoraSong } from './domain/types';
import {
  buildSaveSongInput,
  kordoraApi,
  type ChordCollectionItem,
  type PracticeLogRecord,
  type SongRecord,
  type SongSummary,
} from './lib/kordoraApi';
import { ChordLabView } from './views/ChordLabView';
import { CollectionsView } from './views/CollectionsView';
import { LibraryView } from './views/LibraryView';
import { PracticeView } from './views/PracticeView';
import {
  SettingsView,
  type AlignLanguageOption,
  type BtcVocaOption,
  type ChordEngineOption,
  type WhisperModelOption,
} from './views/SettingsView';
import { SongStudioView } from './views/SongStudioView';
import styles from './App.module.css';

const ROUTE_TITLES: Record<StudioRoute, { title: string; subtitle: string }> = {
  library: {
    title: 'Library',
    subtitle: 'Your songs, ChordPro sheets, and audio imports',
  },
  studio: {
    title: 'Song Studio',
    subtitle: 'Player, synchronized chords, and lyrics workspace',
  },
  lab: {
    title: 'Chord & Fret Lab',
    subtitle: 'Voicings, scale explorer, reverse finder, and tuner',
  },
  collections: {
    title: 'Collections',
    subtitle: 'Saved chords and custom guitar voicings',
  },
  practice: {
    title: 'Practice',
    subtitle: 'Session timer, activity heatmap, and journal',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Appearance, guitar defaults, AI engines, and storage',
  },
};

export type PaletteId = 'cobalt' | 'sunburst' | 'emerald' | 'violet' | 'crimson';

export function App() {
  const [route, setRoute] = useState<StudioRoute>('library');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [paletteId, setPaletteId] = useState<PaletteId>('cobalt');
  const [useCoverAccent, setUseCoverAccent] = useState(false);
  const [leftHanded, setLeftHanded] = useState(false);
  const [tuningId, setTuningId] = useState('standard');
  const [chordEngine, setChordEngine] = useState<ChordEngineOption>('btc-transformer');
  const [btcVoca, setBtcVoca] = useState<BtcVocaOption>('large');
  const [defaultUseDemucs, setDefaultUseDemucs] = useState(false);
  const [whisperModel, setWhisperModel] = useState<WhisperModelOption>('small');
  const [alignLanguage, setAlignLanguage] = useState<AlignLanguageOption>('auto');
  const [whisperUseDemucs, setWhisperUseDemucs] = useState(false);
  const [pinyinToneMarks, setPinyinToneMarks] = useState(true);

  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [loadingSongs, setLoadingSongs] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSongId, setActiveSongId] = useState<string | null>(null);
  const [activeSong, setActiveSong] = useState<KordoraSong | null>(null);
  const [collections, setCollections] = useState<ChordCollectionItem[]>([]);
  const [practiceLogs, setPracticeLogs] = useState<PracticeLogRecord[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [aiOnboardingOpen, setAiOnboardingOpen] = useState(false);
  const [aiSetupBusy, setAiSetupBusy] = useState(false);
  const [aiSetupProgress, setAiSetupProgress] = useState<{ percent: number; message: string } | null>(
    null,
  );
  const [aiSetupError, setAiSetupError] = useState<string | null>(null);
  const [missingPyDetails, setMissingPyDetails] = useState<{
    python: boolean;
    aiLibsReady: boolean;
  } | null>(null);

  const tuning = TUNING_PRESETS[tuningId] ?? TUNING_PRESETS.standard;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (paletteId === 'cobalt') {
      document.documentElement.removeAttribute('data-palette');
    } else {
      document.documentElement.setAttribute('data-palette', paletteId);
    }
  }, [paletteId]);

  // Initial load from SQLite (or browser fallback)
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [initialSongs, savedChords, logs, settings] = await Promise.all([
          kordoraApi.ensureStarterData(),
          kordoraApi.listChordCollections(),
          kordoraApi.listPracticeLogs(),
          kordoraApi.getSettings(),
        ]);
        if (!active) return;
        setSongs(initialSongs);
        setCollections(savedChords);
        setPracticeLogs(logs);

        let savedLastSongId: string | null = null;
        let aiSetupPromptDismissed = false;
        for (const entry of settings) {
          try {
            const val = JSON.parse(entry.valueJson);
            if (entry.key === 'aiSetupPromptDismissed' && typeof val === 'boolean') {
              aiSetupPromptDismissed = val;
            }
            if (entry.key === 'theme' && (val === 'light' || val === 'dark')) setTheme(val);
          if (entry.key === 'useCoverAccent' && typeof val === 'boolean') setUseCoverAccent(val);
            if (
              entry.key === 'paletteId' &&
              (val === 'cobalt' || val === 'sunburst' || val === 'emerald' || val === 'violet' || val === 'crimson')
            ) {
              setPaletteId(val);
            }
            if (entry.key === 'leftHanded' && typeof val === 'boolean') setLeftHanded(val);
            if (entry.key === 'tuningId' && typeof val === 'string' && TUNING_PRESETS[val]) {
              setTuningId(val);
            }
            if (entry.key === 'lastSongId' && typeof val === 'string') {
              savedLastSongId = val;
            }
            if (
              entry.key === 'chordEngine' &&
              (val === 'btc-transformer' || val === 'crema-onnx' || val === 'dsp-fallback')
            ) {
              setChordEngine(val);
            }
            if (entry.key === 'btcVoca' && (val === 'large' || val === 'small')) {
              setBtcVoca(val);
            }
            if (entry.key === 'defaultUseDemucs' && typeof val === 'boolean') {
              setDefaultUseDemucs(val);
            }
            if (
              entry.key === 'whisperModel' &&
              (val === 'tiny' ||
                val === 'base' ||
                val === 'small' ||
                val === 'medium' ||
                val === 'large-v3' ||
                val === 'turbo')
            ) {
              setWhisperModel(val);
            }
            if (
              entry.key === 'alignLanguage' &&
              (val === 'auto' ||
                val === 'id' ||
                val === 'ja' ||
                val === 'zh' ||
                val === 'ko' ||
                val === 'en')
            ) {
              setAlignLanguage(val);
            }
            if (entry.key === 'whisperUseDemucs' && typeof val === 'boolean') {
              setWhisperUseDemucs(val);
            }
            if (entry.key === 'pinyinToneMarks' && typeof val === 'boolean') {
              setPinyinToneMarks(val);
            }
          } catch {
            // Ignore malformed individual setting
          }
        }

        if (initialSongs.length > 0) {
          const targetId =
            savedLastSongId && initialSongs.some((s) => s.id === savedLastSongId)
              ? savedLastSongId
              : initialSongs[0].id;
          const first = await kordoraApi.getSong(targetId);
          if (!active) return;
          setActiveSongId(first.id);
          setActiveSong(JSON.parse(first.songJson) as KordoraSong);
        }

        if (kordoraApi.isDesktopApp() && !aiSetupPromptDismissed) {
          const tools = await kordoraApi.checkMediaTools();
          if (active && (!tools.python || !tools.aiLibsReady)) {
            setMissingPyDetails({ python: tools.python, aiLibsReady: tools.aiLibsReady });
            setAiOnboardingOpen(true);
          }
        }
      } catch (err) {
        console.error('Failed to bootstrap Kordora:', err);
      } finally {
        if (active) setLoadingSongs(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  // FTS5 search
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      const results = await kordoraApi.searchSongs(searchQuery);
      if (active) setSongs(results);
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const handleToggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    void kordoraApi.saveSetting('theme', next);
  };

  const handleChangePalette = (next: PaletteId) => {
    setPaletteId(next);
    void kordoraApi.saveSetting('paletteId', next);
  };

  const handleToggleCoverAccent = () => {
    const next = !useCoverAccent;
    setUseCoverAccent(next);
    void kordoraApi.saveSetting('useCoverAccent', next);
  };

  const handleToggleLeftHanded = () => {
    const next = !leftHanded;
    setLeftHanded(next);
    void kordoraApi.saveSetting('leftHanded', next);
    showToast(next ? 'Left-Handed mode enabled' : 'Right-Handed mode enabled');
  };

  const handleChangeTuning = (presetId: string) => {
    setTuningId(presetId);
    void kordoraApi.saveSetting('tuningId', presetId);
  };

  const handleChangeChordEngine = (engine: ChordEngineOption) => {
    setChordEngine(engine);
    void kordoraApi.saveSetting('chordEngine', engine);
    showToast(`Engine chord diatur ke ${engine}`);
  };

  const handleChangeBtcVoca = (voca: BtcVocaOption) => {
    setBtcVoca(voca);
    void kordoraApi.saveSetting('btcVoca', voca);
    showToast(
      voca === 'large'
        ? 'Sub-model BTC: 170 Chord Lengkap (large_voca)'
        : 'Sub-model BTC: 25 Chord Dasar (Major/Minor)',
    );
  };

  const handleToggleDefaultDemucs = () => {
    const next = !defaultUseDemucs;
    setDefaultUseDemucs(next);
    void kordoraApi.saveSetting('defaultUseDemucs', next);
    showToast(next ? 'Demucs stem separation diaktifkan default' : 'Demucs default dinonaktifkan');
  };

  const handleChangeWhisperModel = (model: WhisperModelOption) => {
    setWhisperModel(model);
    void kordoraApi.saveSetting('whisperModel', model);
    showToast(`Model Auto-Sync Lirik diatur ke ${model}`);
  };

  const handleChangeAlignLanguage = (lang: AlignLanguageOption) => {
    setAlignLanguage(lang);
    void kordoraApi.saveSetting('alignLanguage', lang);
  };

  const handleToggleWhisperUseDemucs = () => {
    const next = !whisperUseDemucs;
    setWhisperUseDemucs(next);
    void kordoraApi.saveSetting('whisperUseDemucs', next);
    showToast(
      next
        ? 'Whisper will isolate vocals with Demucs first when available'
        : 'Whisper will use existing vocal stem or full mix',
    );
  };

  const handleTogglePinyinToneMarks = () => {
    const next = !pinyinToneMarks;
    setPinyinToneMarks(next);
    void kordoraApi.saveSetting('pinyinToneMarks', next);
    showToast(next ? 'Pinyin tone marks enabled (píng guǒ)' : 'Pinyin tone marks hidden (ping guo)');
  };

  const handleOpenSong = async (songId: string) => {
    const rec = await kordoraApi.getSong(songId);
    setActiveSongId(rec.id);
    setActiveSong(JSON.parse(rec.songJson) as KordoraSong);
    setRoute('studio');
    void kordoraApi.saveSetting('lastSongId', rec.id);
  };

  const handleCreateSong = async (songId: string, rawChordPro: string) => {
    const parsed = parseChordProToSong(rawChordPro);
    await kordoraApi.saveSong(buildSaveSongInput(songId, parsed));
    const updatedList = await kordoraApi.searchSongs(searchQuery);
    setSongs(updatedList);
    setActiveSongId(songId);
    setActiveSong(parsed);
    setRoute('studio');
    void kordoraApi.saveSetting('lastSongId', songId);
    showToast(`"${parsed.meta.title}" tersimpan`);
  };

  const handleImportProjectJson = async (rawJson: string) => {
    const parsed = JSON.parse(rawJson) as {
      songId?: string;
      song?: KordoraSong;
      formatVersion?: string;
      meta?: KordoraSong['meta'];
      sections?: KordoraSong['sections'];
      timeline?: KordoraSong['timeline'];
    };
    const songObj: KordoraSong = parsed.song ?? (parsed as unknown as KordoraSong);
    if (!songObj?.meta?.title || !Array.isArray(songObj.sections)) {
      throw new Error('Format file .kordora.json tidak valid.');
    }
    const targetId = parsed.songId || `proj-${Date.now()}`;
    await kordoraApi.saveSong(buildSaveSongInput(targetId, songObj));
    const updatedList = await kordoraApi.searchSongs(searchQuery);
    setSongs(updatedList);
    setActiveSongId(targetId);
    setActiveSong(songObj);
    setRoute('studio');
    void kordoraApi.saveSetting('lastSongId', targetId);
    showToast(`Proyek "${songObj.meta.title}" dipulihkan`);
  };

  const handleYoutubeImported = async (record: SongRecord) => {
    const updatedList = await kordoraApi.searchSongs(searchQuery);
    setSongs(updatedList);
    setActiveSongId(record.id);
    setActiveSong(JSON.parse(record.songJson) as KordoraSong);
    setRoute('studio');
    void kordoraApi.saveSetting('lastSongId', record.id);
    showToast(`Audio "${record.title}" siap (${record.defaultKey}, ${Math.round(record.defaultBpm)} BPM)`);
  };

  const handleAnalyzeSong = async (songId: string, useDemucs = false) => {
    const updated = await kordoraApi.analyzeSongAudio(songId, useDemucs);
    setActiveSong(JSON.parse(updated.songJson) as KordoraSong);
    setSongs(await kordoraApi.searchSongs(searchQuery));
    showToast(
      `Analisis ${useDemucs ? 'Demucs ' : ''}selesai: Key ${updated.defaultKey}, ${Math.round(updated.defaultBpm)} BPM`,
    );
  };

  const handleFetchLyrics = async (songId: string) => {
    return kordoraApi.fetchSongLyrics(songId);
  };

  const handleSaveSongEdit = async (songId: string, updated: KordoraSong) => {
    await kordoraApi.saveSong(buildSaveSongInput(songId, updated));
    setActiveSong(updated);
    setSongs(await kordoraApi.searchSongs(searchQuery));
    showToast('Perubahan sheet tersimpan ke SQLite');
  };

  const handleDeleteSong = async (songId: string) => {
    await kordoraApi.deleteSong(songId);
    setSongs(await kordoraApi.searchSongs(searchQuery));
    if (activeSongId === songId) {
      setActiveSongId(null);
      setActiveSong(null);
    }
    showToast('Lagu dihapus');
  };

  const handleSaveChord = async (voicing: ChordVoicing) => {
    const id = `chord-${voicing.name}-${voicing.frets.join('-')}-${tuning.id}`;
    await kordoraApi.saveChordCollection({
      id,
      name: voicing.name,
      fretsJson: JSON.stringify(voicing.frets),
      tuningJson: JSON.stringify(tuning.midi),
      notes: `${tuning.name} • ${voicing.source}`,
    });
    setCollections(await kordoraApi.listChordCollections());
    showToast(`${voicing.name} disimpan ke Collections`);
  };

  const handleDeleteChord = async (id: string) => {
    await kordoraApi.deleteChordCollection(id);
    setCollections(await kordoraApi.listChordCollections());
    showToast('Chord dihapus dari Collections');
  };

  const handleAddPracticeLog = async (input: {
    dateStr: string;
    durationSec: number;
    drillName: string;
    journalNote: string;
  }) => {
    await kordoraApi.addPracticeLog({
      id: `log-${Date.now()}`,
      songId: activeSongId,
      ...input,
    });
    setPracticeLogs(await kordoraApi.listPracticeLogs());
    showToast('Sesi latihan dicatat (+1)');
  };

  const headerMeta = ROUTE_TITLES[route];
  const showGlobalHeader = !(route === 'studio' && activeSong !== null);

  const handleDismissAiOnboarding = () => {
    if (aiSetupBusy) return;
    setAiOnboardingOpen(false);
    void kordoraApi.saveSetting('aiSetupPromptDismissed', true);
  };

  const handleRunOnboardingAiSetup = async () => {
    setAiSetupBusy(true);
    setAiSetupError(null);
    setAiSetupProgress({ percent: 5, message: 'Downloading uv & preparing Python runtime...' });
    const unlisten = await kordoraApi.listenAiSetupProgress((evt) => {
      setAiSetupProgress({ percent: evt.percent, message: evt.message });
    });
    try {
      await kordoraApi.setupAiRuntime();
      await kordoraApi.saveSetting('aiSetupPromptDismissed', true);
      setAiOnboardingOpen(false);
      showToast('Python & AI libraries ready!');
    } catch (err) {
      setAiSetupError(err instanceof Error ? err.message : String(err));
    } finally {
      unlisten();
      setAiSetupBusy(false);
      setAiSetupProgress(null);
    }
  };

  return (
    <div className={styles.shell}>
      {!focusMode && (
        <Sidebar
          route={route}
          onSelectRoute={setRoute}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          leftHanded={leftHanded}
          onToggleLeftHanded={handleToggleLeftHanded}
          activeSongTitle={activeSong?.meta.title ?? null}
        />
      )}

      <main className={styles.main}>
        {showGlobalHeader && (
          <header className={styles.header}>
            <div className={styles.headerLeft}>
              <h1 className={styles.headerTitle}>{headerMeta.title}</h1>
              <span className={styles.headerSub}>{headerMeta.subtitle}</span>
            </div>

            <div className={styles.headerRight}>
              <span className={styles.pill}>{tuning.labels.join(' ')}</span>
              {leftHanded && <span className={`${styles.pill} ${styles.pillAccent}`}>Left-Handed</span>}
            </div>
          </header>
        )}

        <div className={styles.viewport}>
          {route === 'library' && (
            <LibraryView
              songs={songs}
              loading={loadingSongs}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              activeSongId={activeSongId}
              onOpenSong={handleOpenSong}
              onCreateSong={handleCreateSong}
              onImportProjectJson={handleImportProjectJson}
              onYoutubeImported={handleYoutubeImported}
              onDeleteSong={handleDeleteSong}
            />
          )}

          {route === 'studio' && (
            <SongStudioView
              songId={activeSongId}
              song={activeSong}
              tuning={tuning}
              leftHanded={leftHanded}
              theme={theme}
              useCoverAccent={useCoverAccent}
              focusMode={focusMode}
              whisperModel={whisperModel}
              alignLanguage={alignLanguage}
              whisperUseDemucs={whisperUseDemucs}
              pinyinToneMarks={pinyinToneMarks}
              onToggleFocusMode={() => setFocusMode((f) => !f)}
              onSaveSongEdit={handleSaveSongEdit}
              onAnalyzeAudio={handleAnalyzeSong}
              onFetchLyrics={handleFetchLyrics}
              onSaveChordToCollection={handleSaveChord}
              onGoToLibrary={() => setRoute('library')}
              onGoToSettings={() => setRoute('settings')}
            />
          )}

          {route === 'lab' && (
            <ChordLabView
              tuning={tuning}
              onChangeTuning={handleChangeTuning}
              leftHanded={leftHanded}
              onSaveChord={handleSaveChord}
            />
          )}

          {route === 'collections' && (
            <CollectionsView
              items={collections}
              leftHanded={leftHanded}
              onDelete={handleDeleteChord}
              onGoToLab={() => setRoute('lab')}
            />
          )}

          {route === 'practice' && (
            <PracticeView logs={practiceLogs} onAddLog={handleAddPracticeLog} />
          )}

          {route === 'settings' && (
            <SettingsView
              theme={theme}
              onToggleTheme={handleToggleTheme}
              paletteId={paletteId}
              onChangePalette={handleChangePalette}
              useCoverAccent={useCoverAccent}
              onToggleCoverAccent={handleToggleCoverAccent}
              leftHanded={leftHanded}
              onToggleLeftHanded={handleToggleLeftHanded}
              tuningId={tuningId}
              onChangeTuning={handleChangeTuning}
              chordEngine={chordEngine}
              onChangeChordEngine={handleChangeChordEngine}
              btcVoca={btcVoca}
              onChangeBtcVoca={handleChangeBtcVoca}
              defaultUseDemucs={defaultUseDemucs}
              onToggleDefaultDemucs={handleToggleDefaultDemucs}
              whisperModel={whisperModel}
              onChangeWhisperModel={handleChangeWhisperModel}
              alignLanguage={alignLanguage}
              onChangeAlignLanguage={handleChangeAlignLanguage}
              whisperUseDemucs={whisperUseDemucs}
              onToggleWhisperUseDemucs={handleToggleWhisperUseDemucs}
              pinyinToneMarks={pinyinToneMarks}
              onTogglePinyinToneMarks={handleTogglePinyinToneMarks}
              onMediaMigrated={async () => {
                const updatedList = await kordoraApi.listSongs();
                setSongs(updatedList);
                if (activeSongId) {
                  const fresh = await kordoraApi.getSong(activeSongId);
                  setActiveSong(JSON.parse(fresh.songJson) as KordoraSong);
                }
              }}
              onNotify={showToast}
            />
          )}
        </div>
      </main>

      {toast && (
        <div
          className={`${styles.toast} ${route === 'studio' ? styles.toastStudio : ''}`}
          role="status"
          aria-live="polite"
        >
          {toast}
        </div>
      )}

      <Modal
        open={aiOnboardingOpen}
        onClose={handleDismissAiOnboarding}
        title="Setup Python & AI Runtime"
        subtitle="Diperlukan hanya untuk fitur Transkripsi Chord AI, Karaoke Demucs, dan Auto-Sync Lirik"
        width={520}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
          <p style={{ margin: 0, color: 'var(--c-muted)', lineHeight: 1.55 }}>
            {missingPyDetails?.python
              ? 'Python terdeteksi di perangkat ini, tetapi library AI (torch, transformers, demucs, stable-ts) belum terpasang.'
              : 'Python belum terdeteksi di perangkat ini. Fitur dasar (ChordPro, Fretboard Lab, Synth, Tuner) tetap langsung bisa dipakai tanpa Python.'}
          </p>
          <p style={{ margin: 0, color: 'var(--c-muted)', lineHeight: 1.55 }}>
            Klik tombol di bawah untuk mengunduh <strong>uv</strong> (~15 MB) dan memasang Python 3.11 + library AI secara terisolasi di folder data Kordora.
          </p>

          {aiSetupProgress && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span>{aiSetupProgress.message}</span>
                <span className="mono">{aiSetupProgress.percent}%</span>
              </div>
              <div
                style={{
                  height: 7,
                  borderRadius: 999,
                  background: 'var(--c-panel)',
                  overflow: 'hidden',
                  border: '1px solid var(--c-border)',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.max(5, Math.min(100, aiSetupProgress.percent))}%`,
                    background: 'var(--c-accent)',
                    transition: 'width 200ms ease',
                  }}
                />
              </div>
            </div>
          )}

          {aiSetupError && (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>
              {aiSetupError}
            </p>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <Button
              variant="ghost"
              size="md"
              onClick={handleDismissAiOnboarding}
              disabled={aiSetupBusy}
            >
              Lewati Dulu
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => void handleRunOnboardingAiSetup()}
              disabled={aiSetupBusy}
            >
              {aiSetupBusy ? 'Memasang...' : 'Unduh uv & Pasang AI'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default App;
