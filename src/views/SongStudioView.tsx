import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  AudioWaveform,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  Eye,
  GitMerge,
  Grid,
  Languages,
  Layers,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  Play,
  Plus,
  Repeat,
  Save,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { playMetronomeClick, strumMidiNotes } from '../audio/webAudioEngine';
import { ChordDiagramSvg } from '../components/ChordDiagramSvg';
import { pairLyricsWithTimeline, parseLrc } from '../domain/lrcSync';
import {
  deleteTimelineChord,
  insertTimelineChordAfter,
  mergeTimelineChord,
  replaceTimelineChord,
  shiftTimelineChordStart,
} from '../domain/timelineEdit';
import {
  kordoraApi,
  type AnalysisProgressEvent,
  type LyricsCandidate,
} from '../lib/kordoraApi';
import {
  buildChord,
  findVoicings,
  mod12,
  parseChordSymbol,
  parseNote,
  simplifyChordSymbol,
  transposeChordSymbol,
} from '../domain/musicEngine';
import {
  collectSongChords,
  parseChordProToSong,
  songToChordPro,
  transposeSong,
} from '../domain/songFormat';
import type { ChordVoicing, KordoraSong, TuningPreset } from '../domain/types';
import { resolveAudioSrc, type LyricsFetchResult } from '../lib/kordoraApi';
import styles from './SongStudioView.module.css';

function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Prefer G (7), C (0), D (2), E (4), A (9) for major keys; Em (4), Am (9), Dm (2) for minor keys.
const EASY_OPEN_MAJOR_ORDER = [7, 0, 2, 4, 9];
const EASY_OPEN_MINOR_ORDER = [4, 9, 2];

function recommendBeginnerCapo(keyStr: string): number | null {
  const trimmed = keyStr.trim();
  const rootMatch = /^([A-Ga-g][#b]?)(.*)$/.exec(trimmed);
  if (!rootMatch) return null;
  const pc = parseNote(rootMatch[1]);
  if (pc === null) return null;
  const suffix = rootMatch[2].trim().toLowerCase();
  const isMinor = suffix.startsWith('m') && !suffix.startsWith('maj');
  const order = isMinor ? EASY_OPEN_MINOR_ORDER : EASY_OPEN_MAJOR_ORDER;
  if (order.includes(pc)) return null;

  for (const targetPc of order) {
    const capo = mod12(pc - targetPc);
    if (capo >= 1 && capo <= 7) {
      return capo;
    }
  }
  return null;
}

interface SongStudioViewProps {
  songId: string | null;
  song: KordoraSong | null;
  tuning: TuningPreset;
  leftHanded: boolean;
  focusMode: boolean;
  whisperModel?: string;
  alignLanguage?: string;
  onToggleFocusMode: () => void;
  onSaveSongEdit: (songId: string, updated: KordoraSong) => Promise<void>;
  onAnalyzeAudio?: (songId: string, useDemucs?: boolean) => Promise<void>;
  onFetchLyrics?: (songId: string) => Promise<LyricsFetchResult>;
  onSaveChordToCollection: (voicing: ChordVoicing) => Promise<void>;
  onGoToLibrary: () => void;
  onGoToSettings?: () => void;
}

export function SongStudioView({
  songId,
  song,
  tuning,
  leftHanded,
  focusMode,
  whisperModel = 'small',
  alignLanguage = 'auto',
  onToggleFocusMode,
  onSaveSongEdit,
  onAnalyzeAudio,
  onFetchLyrics,
  onSaveChordToCollection,
  onGoToLibrary,
  onGoToSettings,
}: SongStudioViewProps) {
  const formatFriendlyError = (err: unknown) => {
    const raw =
      err instanceof Error
        ? err.message
        : typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : String(err);
    return raw.startsWith('MODEL_MISSING:')
      ? raw.split('|').slice(1).join('|') || raw
      : raw;
  };

  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [transpose, setTranspose] = useState(0);
  const [capo, setCapo] = useState(song?.meta.capo ?? 0);
  const [bpm, setBpm] = useState(song?.meta.defaultBpm ?? 100);
  const [easyMode, setEasyMode] = useState(false);
  const [easyNotice, setEasyNotice] = useState<string | null>(null);
  const preEasyCapoRef = useRef<number | null>(null);
  const [showDiagrams, setShowDiagrams] = useState(true);
  const [showUsedStrip, setShowUsedStrip] = useState(true);
  const [autoFollow, setAutoFollow] = useState(true);
  const [chordsOnly, setChordsOnly] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [draftChordPro, setDraftChordPro] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzingMode, setAnalyzingMode] = useState<'fast' | 'demucs'>('fast');
  const [pendingReanalyzeMode, setPendingReanalyzeMode] = useState<'fast' | 'demucs' | null>(null);
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgressEvent | null>(null);
  const [analysisElapsedSec, setAnalysisElapsedSec] = useState(0);
  const [fetchingLyrics, setFetchingLyrics] = useState(false);
  const [aligningLyrics, setAligningLyrics] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [lyricsModalOpen, setLyricsModalOpen] = useState(false);
  const [lyricsModalTab, setLyricsModalTab] = useState<'search' | 'manual'>('search');
  const [lyricsTrackQuery, setLyricsTrackQuery] = useState('');
  const [lyricsArtistQuery, setLyricsArtistQuery] = useState('');
  const [lyricsSearching, setLyricsSearching] = useState(false);
  const [lyricsCandidates, setLyricsCandidates] = useState<LyricsCandidate[]>([]);
  const [lyricsSearchError, setLyricsSearchError] = useState<string | null>(null);
  const [manualLrcText, setManualLrcText] = useState('');
  const [lyricOffsetMs, setLyricOffsetMs] = useState(song?.meta.lyricOffsetMs ?? 0);
  const [viewLayout, setViewLayout] = useState<'sheet' | 'timeline'>(
    song?.meta.syncedLrc || (song?.timeline.length ?? 0) === 0 ? 'sheet' : 'timeline',
  );

  const [metronomeOn, setMetronomeOn] = useState(false);
  const [activeBeat, setActiveBeat] = useState<number>(-1);
  const [autoScrollOn, setAutoScrollOn] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState(3);
  const [selectedChord, setSelectedChord] = useState<string | null>(null);
  const [selectedTimelineIdx, setSelectedTimelineIdx] = useState<number | null>(null);
  const [quickEditChord, setQuickEditChord] = useState('');
  const [voicingIdx, setVoicingIdx] = useState(0);

  // Local audio playback state (dual-track for zero-gap vocal/instrumental crossfade)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const instAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeCardRef = useRef<HTMLButtonElement | null>(null);
  const crossfadeRafRef = useRef<number>(0);
  const pendingVocalSwitchRef = useRef(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [audioMuted, setAudioMuted] = useState(false);
  const [vocalRemoved, setVocalRemoved] = useState(false);
  const [instrumentalPath, setInstrumentalPath] = useState<string | null>(null);
  const [preparingInstrumental, setPreparingInstrumental] = useState(false);
  const [karaokeNotice, setKaraokeNotice] = useState<string | null>(null);
  const [songLoop, setSongLoop] = useState(false);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const hudProgressRef = useRef<HTMLDivElement | null>(null);
  const activeCardProgressRef = useRef<HTMLSpanElement | null>(null);
  const activeGlideOffsetRef = useRef<number>(0);
  const scrollAnimRef = useRef<number>(0);
  const userScrollingUntilRef = useRef<number>(0);
  const playbackSnapshotRef = useRef<{
    timeline: KordoraSong['timeline'];
    bpm: number;
    currentEvtStart: number;
    currentEvtEnd: number;
  }>({ timeline: [], bpm: 100, currentEvtStart: -1, currentEvtEnd: -1 });

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void kordoraApi
      .listenAnalysisProgress((evt) => {
        if (!active || evt.songId !== songId) return;
        setAnalysisProgress(evt);
        if (evt.stage === 'fallback' && evt.message) {
          setFallbackNotice(evt.message);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    let unlistenKaraoke: (() => void) | undefined;
    void kordoraApi
      .listenKaraokeProgress((evt) => {
        if (!active || evt.songId !== songId) return;
        setKaraokeNotice(evt.message || 'Memproses instrumental...');
      })
      .then((fn) => {
        unlistenKaraoke = fn;
      });
    return () => {
      active = false;
      unlisten?.();
      unlistenKaraoke?.();
    };
  }, [songId]);

  useEffect(() => {
    if (!analyzing) {
      setAnalysisElapsedSec(0);
      return;
    }
    const start = Date.now();
    const id = window.setInterval(() => {
      setAnalysisElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [analyzing]);

  useEffect(() => {
    setTranspose(0);
    setEditMode(false);
    setSelectedChord(null);
    setSelectedTimelineIdx(null);
    setMetronomeOn(false);
    setAutoScrollOn(false);
    setAudioPlaying(false);
    setAudioTime(0);
    setAudioDuration(0);
    setVocalRemoved(false);
    setInstrumentalPath(null);
    setPreparingInstrumental(false);
    setKaraokeNotice(null);
    setFallbackNotice(null);
    setEasyMode(false);
    setEasyNotice(null);
    preEasyCapoRef.current = null;
    if (crossfadeRafRef.current) {
      window.cancelAnimationFrame(crossfadeRafRef.current);
      crossfadeRafRef.current = 0;
    }
    pendingVocalSwitchRef.current = false;
    setSongLoop(false);
    setLoopA(null);
    setLoopB(null);
    if (songId) {
      void kordoraApi.getCachedInstrumentalTrack(songId).then((cachedPath) => {
        if (cachedPath) setInstrumentalPath(cachedPath);
      });
    }
    if (song) {
      setViewLayout(
        song.meta.syncedLrc || song.timeline.length === 0 ? 'sheet' : 'timeline',
      );
    }
  }, [songId]);

  useEffect(() => {
    if (!song) return;
    setCapo(song.meta.capo);
    setBpm(song.meta.defaultBpm || 100);
    setLyricOffsetMs(song.meta.lyricOffsetMs ?? 0);
  }, [songId]);

  useEffect(() => {
    if (!song) return;
    setDraftChordPro(songToChordPro(song));
  }, [song]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
      audioRef.current.muted = audioMuted;
    }
    if (instAudioRef.current) {
      instAudioRef.current.playbackRate = playbackRate;
      instAudioRef.current.muted = audioMuted;
    }
  }, [playbackRate, audioMuted]);

  useEffect(() => {
    if (!audioPlaying) return;
    let rafId = 0;
    let lastReactSyncMs = 0;
    let prevIdx = -2;
    let prevBeat = -2;
    let prevNextReady = false;

    const tick = (now: number) => {
      const orig = audioRef.current;
      const inst = instAudioRef.current;
      if (orig) {
        const t = orig.currentTime;
        const snap = playbackSnapshotRef.current;
        const beatDur = 60 / Math.max(40, snap.bpm);

        let evtStart = snap.currentEvtStart;
        let evtEnd = snap.currentEvtEnd;
        const idx = snap.timeline.findIndex((evt) => t >= evt.start && t < evt.end);
        if (idx >= 0) {
          evtStart = snap.timeline[idx].start;
          evtEnd = snap.timeline[idx].end;
        }

        let beat = -1;
        let nextReady = false;
        if (evtEnd > evtStart) {
          const dur = Math.max(0.1, evtEnd - evtStart);
          const progress = Math.min(1, Math.max(0, (t - evtStart) / dur));
          const tf = `scaleX(${progress.toFixed(4)})`;
          if (hudProgressRef.current) hudProgressRef.current.style.transform = tf;
          if (activeCardProgressRef.current) activeCardProgressRef.current.style.transform = tf;
          const beats = Math.min(8, Math.max(1, Math.round(dur / beatDur)));
          beat = Math.min(beats - 1, Math.floor(progress * beats));
          nextReady = idx >= 0 && idx + 1 < snap.timeline.length && (evtEnd - t) <= Math.min(0.65, beatDur);
        }

        if (
          idx !== prevIdx ||
          beat !== prevBeat ||
          nextReady !== prevNextReady ||
          now - lastReactSyncMs >= 140
        ) {
          prevIdx = idx;
          prevBeat = beat;
          prevNextReady = nextReady;
          lastReactSyncMs = now;
          setAudioTime(t);
        }

        if (inst && inst.readyState >= 2) {
          if (!orig.paused && inst.paused) {
            inst.currentTime = t;
            void inst.play().catch(() => {});
          } else if (Math.abs(inst.currentTime - t) > 0.08) {
            inst.currentTime = t;
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [audioPlaying]);

  useEffect(() => {
    return () => {
      if (crossfadeRafRef.current) {
        window.cancelAnimationFrame(crossfadeRafRef.current);
      }
    };
  }, []);

  const seekAllAudio = (targetSec: number) => {
    const safeSec = Math.max(0, targetSec);
    if (audioRef.current) {
      audioRef.current.currentTime = safeSec;
    }
    if (instAudioRef.current && instAudioRef.current.readyState >= 1) {
      instAudioRef.current.currentTime = safeSec;
    }
    setAudioTime(safeSec);
  };

  const playAllAudio = async () => {
    const orig = audioRef.current;
    const inst = instAudioRef.current;
    if (!orig) return;
    if (inst && inst.readyState >= 1) {
      inst.currentTime = orig.currentTime;
      inst.playbackRate = playbackRate;
      inst.muted = audioMuted;
      void inst.play().catch(() => {});
    }
    await orig.play();
  };

  const pauseAllAudio = () => {
    audioRef.current?.pause();
    instAudioRef.current?.pause();
  };

  const crossfadeVocalMode = (toVocalOff: boolean) => {
    if (crossfadeRafRef.current) {
      window.cancelAnimationFrame(crossfadeRafRef.current);
      crossfadeRafRef.current = 0;
    }
    const orig = audioRef.current;
    const inst = instAudioRef.current;
    if (!orig || !inst) {
      if (orig) orig.volume = 1;
      return;
    }
    inst.playbackRate = orig.playbackRate;
    inst.muted = audioMuted;
    if (inst.readyState >= 1 && Math.abs(inst.currentTime - orig.currentTime) > 0.04) {
      inst.currentTime = orig.currentTime;
    }
    if (!orig.paused && inst.paused) {
      void inst.play().catch(() => {});
    }

    const startOrig = orig.volume;
    const startInst = inst.volume;
    const targetOrig = toVocalOff ? 0 : 1;
    const targetInst = toVocalOff ? 1 : 0;
    const durationMs = 180;
    const startedAt = performance.now();

    const step = (now: number) => {
      const elapsed = Math.min(1, (now - startedAt) / durationMs);
      const eased = elapsed < 0.5
        ? 2 * elapsed * elapsed
        : 1 - Math.pow(-2 * elapsed + 2, 2) / 2;
      orig.volume = Math.max(0, Math.min(1, startOrig + (targetOrig - startOrig) * eased));
      inst.volume = Math.max(0, Math.min(1, startInst + (targetInst - startInst) * eased));
      if (elapsed < 1) {
        crossfadeRafRef.current = window.requestAnimationFrame(step);
      } else {
        crossfadeRafRef.current = 0;
      }
    };
    crossfadeRafRef.current = window.requestAnimationFrame(step);
  };

  // Metronome scheduler
  useEffect(() => {
    if (!metronomeOn) {
      setActiveBeat(-1);
      return;
    }
    const intervalMs = Math.max(180, Math.round((60 / Math.max(30, bpm)) * 1000));
    let beat = 0;
    const tick = () => {
      playMetronomeClick(beat === 0);
      setActiveBeat(beat);
      beat = (beat + 1) % 4;
    };
    tick();
    const id = window.setInterval(tick, intervalMs);
    return () => window.clearInterval(id);
  }, [metronomeOn, bpm]);

  // Smooth auto-scroll (U-FRET style for non-audio sheets)
  useEffect(() => {
    if (!autoScrollOn) return;
    let rafId = 0;
    let lastTs = performance.now();
    const step = (ts: number) => {
      const dt = (ts - lastTs) / 1000;
      lastTs = ts;
      if (canvasRef.current) {
        canvasRef.current.scrollTop += scrollSpeed * 14 * dt;
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [autoScrollOn, scrollSpeed]);

  const netShift = transpose - capo;
  const displayedSong = useMemo(() => {
    if (!song) return null;
    const transposed = transposeSong(song, netShift);
    if (transposed.meta.syncedLrc && transposed.timeline.length > 0) {
      const parsedLrc = parseLrc(transposed.meta.syncedLrc);
      if (parsedLrc.length > 0) {
        return {
          ...transposed,
          sections: pairLyricsWithTimeline(parsedLrc, transposed.timeline, lyricOffsetMs),
        };
      }
    }
    return transposed;
  }, [song, netShift, lyricOffsetMs]);

  const formatShownChord = (symbol: string) =>
    easyMode ? simplifyChordSymbol(symbol) : symbol;

  const activeTimelineIdx = useMemo(() => {
    if (!displayedSong || displayedSong.timeline.length === 0) return -1;
    return displayedSong.timeline.findIndex(
      (evt) => audioTime >= evt.start && audioTime < evt.end,
    );
  }, [displayedSong, audioTime]);

  const cancelAndCommitScrollGlide = () => {
    if (scrollAnimRef.current) {
      window.cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = 0;
    }
    const offset = activeGlideOffsetRef.current;
    if (offset !== 0) {
      activeGlideOffsetRef.current = 0;
      if (sheetRef.current) {
        sheetRef.current.style.transform = '';
        sheetRef.current.style.willChange = '';
      }
      if (canvasRef.current) {
        canvasRef.current.scrollTop -= offset;
      }
    }
  };

  useEffect(() => {
    if (!audioPlaying || !autoFollow || activeTimelineIdx < 0) return;
    if (performance.now() < userScrollingUntilRef.current) return;

    const rafId = window.requestAnimationFrame(() => {
      const el = activeCardRef.current;
      const container = canvasRef.current;
      const sheet = sheetRef.current;
      if (!el) return;
      if (container) {
        cancelAndCommitScrollGlide();
        const boxRect = container.getBoundingClientRect();
        if (boxRect.height > 0) {
          const elRect = el.getBoundingClientRect();
          const lyricRow = el.closest(`.${styles.lyricLine}`) as HTMLElement | null;
          const rowTop = lyricRow ? Math.min(elRect.top, lyricRow.getBoundingClientRect().top) : elRect.top;
          const rowBottom = lyricRow ? lyricRow.getBoundingClientRect().bottom : elRect.bottom;
          const upperBound = boxRect.top + Math.min(64, boxRect.height * 0.12);
          const lookAheadFloor = boxRect.top + Math.max(115, boxRect.height * 0.34);
          const minBottomRoom = 190;
          if (
            rowTop >= upperBound &&
            rowTop <= lookAheadFloor &&
            rowBottom <= boxRect.bottom - minBottomRoom
          ) {
            return;
          }
          const desiredOffsetTop = Math.max(60, Math.round(boxRect.height * 0.22));
          const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
          const startTop = container.scrollTop;
          const targetTop = Math.max(
            0,
            Math.min(maxScroll, startTop + (rowTop - boxRect.top) - desiredOffsetTop),
          );
          const delta = targetTop - startTop;
          if (Math.abs(delta) < 14) return;

          const durationMs = Math.min(720, Math.max(440, Math.round(Math.abs(delta) * 2.3)));
          const startedAt = performance.now();

          if (sheet) {
            // GPU-composited sub-pixel glide at full native monitor refresh rate (200Hz+)
            container.scrollTop = targetTop;
            activeGlideOffsetRef.current = delta;
            sheet.style.willChange = 'transform';
            sheet.style.transform = `translate3d(0, ${delta.toFixed(3)}px, 0)`;

            const stepGlide = (now: number) => {
              if (performance.now() < userScrollingUntilRef.current) {
                cancelAndCommitScrollGlide();
                return;
              }
              const t = Math.min(1, (now - startedAt) / durationMs);
              const eased = 1 - Math.pow(1 - t, 3);
              const rem = delta * (1 - eased);
              activeGlideOffsetRef.current = rem;
              sheet.style.transform = `translate3d(0, ${rem.toFixed(3)}px, 0)`;
              if (t < 1) {
                scrollAnimRef.current = window.requestAnimationFrame(stepGlide);
              } else {
                activeGlideOffsetRef.current = 0;
                sheet.style.transform = '';
                sheet.style.willChange = '';
                scrollAnimRef.current = 0;
              }
            };
            scrollAnimRef.current = window.requestAnimationFrame(stepGlide);
          } else {
            const stepScroll = (now: number) => {
              if (performance.now() < userScrollingUntilRef.current) {
                scrollAnimRef.current = 0;
                return;
              }
              const t = Math.min(1, (now - startedAt) / durationMs);
              const eased = 1 - Math.pow(1 - t, 3);
              container.scrollTop = startTop + delta * eased;
              if (t < 1) {
                scrollAnimRef.current = window.requestAnimationFrame(stepScroll);
              } else {
                scrollAnimRef.current = 0;
              }
            };
            scrollAnimRef.current = window.requestAnimationFrame(stepScroll);
          }
          return;
        }
      }
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({
          block: 'start',
          behavior: 'smooth',
          inline: 'nearest',
        });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [audioPlaying, autoFollow, activeTimelineIdx, viewLayout]);

  useEffect(() => {
    return () => {
      cancelAndCommitScrollGlide();
    };
  }, []);

  const chordVoicingCache = useMemo(() => {
    const map = new Map<string, ChordVoicing | null>();
    if (!displayedSong) return map;
    for (const chord of collectSongChords(displayedSong)) {
      const shown = formatShownChord(chord);
      if (!map.has(shown)) {
        map.set(shown, buildChord(shown, tuning));
      }
    }
    return map;
  }, [displayedSong, tuning, easyMode]);

  const usedChords = useMemo(
    () => Array.from(chordVoicingCache.keys()),
    [chordVoicingCache],
  );

  const inspectedVoicings = useMemo(() => {
    if (!selectedChord) return [];
    const parsed = parseChordSymbol(selectedChord);
    if (!parsed) return [];
    return findVoicings(parsed.root, parsed.qualKey, tuning, {
      bass: parsed.bass,
      maxResults: 6,
    });
  }, [selectedChord, tuning]);

  const activeVoicing: ChordVoicing | null =
    inspectedVoicings[voicingIdx] ??
    (selectedChord ? buildChord(selectedChord, tuning) : null);

  if (!song || !songId || !displayedSong) {
    return (
      <div
        style={{
          padding: 48,
          textAlign: 'center',
          color: 'var(--c-muted)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <p style={{ margin: 0 }}>Belum ada lagu yang dibuka di Song Studio.</p>
        <button type="button" className={styles.toggleBtn} onClick={onGoToLibrary}>
          Pilih Lagu dari Library
        </button>
      </div>
    );
  }

  const soundingKey = transposeChordSymbol(song.meta.defaultKey, transpose);
  const beginnerCapo = useMemo(
    () => recommendBeginnerCapo(soundingKey),
    [soundingKey],
  );

  const currentEvt =
    activeTimelineIdx >= 0 ? displayedSong.timeline[activeTimelineIdx] : null;
  const nextEvt =
    activeTimelineIdx >= 0 &&
    activeTimelineIdx + 1 < displayedSong.timeline.length
      ? displayedSong.timeline[activeTimelineIdx + 1]
      : null;
  const afterNextEvt =
    activeTimelineIdx >= 0 &&
    activeTimelineIdx + 2 < displayedSong.timeline.length
      ? displayedSong.timeline[activeTimelineIdx + 2]
      : null;

  playbackSnapshotRef.current = {
    timeline: displayedSong.timeline,
    bpm,
    currentEvtStart: currentEvt?.start ?? -1,
    currentEvtEnd: currentEvt?.end ?? -1,
  };

  const isTokenActive = (tok: { start?: number; end?: number }): boolean => {
    if (tok.start === undefined) return false;
    if (tok.end !== undefined) {
      return audioTime >= tok.start && audioTime < tok.end;
    }
    if (!currentEvt) return false;
    return Math.abs(tok.start - currentEvt.start) < 0.05;
  };

  const isTokenNext = (tokStart?: number): boolean => {
    if (tokStart === undefined || !nextEvt) return false;
    return Math.abs(tokStart - nextEvt.start) < 0.05;
  };

  const beatDurSec = 60 / Math.max(40, bpm);
  const segDur = currentEvt ? Math.max(0.1, currentEvt.end - currentEvt.start) : 1;
  const segElapsed = currentEvt ? Math.max(0, audioTime - currentEvt.start) : 0;
  const segProgress = currentEvt ? Math.min(1, segElapsed / segDur) : 0;
  const segRemaining = currentEvt ? Math.max(0, currentEvt.end - audioTime) : 0;
  const totalSegBeats = currentEvt
    ? Math.min(8, Math.max(1, Math.round(segDur / beatDurSec)))
    : 0;
  const activeSegBeat =
    totalSegBeats > 0
      ? Math.min(totalSegBeats - 1, Math.floor(segProgress * totalSegBeats))
      : -1;
  const isNextReady = Boolean(
    audioPlaying && currentEvt && nextEvt && segRemaining <= Math.min(0.65, beatDurSec),
  );

  const getTokenTiming = (tok: { start?: number; end?: number }) => {
    if (tok.start === undefined || tok.end === undefined) {
      return { progress: segProgress, beats: totalSegBeats, activeBeat: activeSegBeat };
    }
    const dur = Math.max(0.1, tok.end - tok.start);
    const progress = Math.min(1, Math.max(0, (audioTime - tok.start) / dur));
    const beats = Math.min(8, Math.max(1, Math.round(dur / beatDurSec)));
    const activeBeat = Math.min(beats - 1, Math.floor(progress * beats));
    return { progress, beats, activeBeat };
  };

  const findTimelineIndexByStart = (startSec?: number): number | null => {
    if (startSec === undefined || !displayedSong) return null;
    const exactIdx = displayedSong.timeline.findIndex(
      (evt) => Math.abs(evt.start - startSec) < 0.05,
    );
    if (exactIdx >= 0) return exactIdx;
    const containingIdx = displayedSong.timeline.findIndex(
      (evt) => startSec >= evt.start - 0.05 && startSec < evt.end,
    );
    return containingIdx >= 0 ? containingIdx : null;
  };

  const handleChangeCapo = (nextCapo: number) => {
    const clamped = Math.max(0, Math.min(11, nextCapo));
    setCapo(clamped);
    if (song && songId && clamped !== song.meta.capo) {
      void onSaveSongEdit(songId, {
        ...song,
        meta: {
          ...song.meta,
          capo: clamped,
        },
      });
    }
  };

  const handleSelectChord = (symbol: string, timelineIndex: number | null = null) => {
    setSelectedChord(symbol);
    setSelectedTimelineIdx(timelineIndex);
    setQuickEditChord(symbol);
    setVoicingIdx(0);
    const built = buildChord(symbol, tuning);
    if (built) strumMidiNotes(built.midiNotes);
  };

  const syncSelectionAfterEdit = (
    updatedTimeline: KordoraSong['timeline'],
    nextIdx: number | null,
  ) => {
    if (nextIdx === null || nextIdx < 0 || nextIdx >= updatedTimeline.length) {
      setSelectedChord(null);
      setSelectedTimelineIdx(null);
      return;
    }
    const shownNext = formatShownChord(
      transposeChordSymbol(updatedTimeline[nextIdx].chord, netShift),
    );
    setSelectedTimelineIdx(nextIdx);
    setSelectedChord(shownNext);
    setQuickEditChord(shownNext);
  };

  const applyLyricsToSong = async (
    syncedLrc: string | null,
    plainLyrics: string | null,
  ) => {
    if (!song) return;
    if (syncedLrc && syncedLrc.trim()) {
      const parsedLrc = parseLrc(syncedLrc);
      if (parsedLrc.length > 0) {
        const pairedSections =
          song.timeline.length > 0
            ? pairLyricsWithTimeline(parsedLrc, song.timeline, lyricOffsetMs)
            : parsedLrc.map((l) => ({
                name: 'Lyrics',
                instrumental: false,
                lines: [{ start: l.time, tokens: [{ lyric: l.text }] }],
              }));
        await onSaveSongEdit(songId, {
          ...song,
          meta: {
            ...song.meta,
            syncedLrc,
            lyricOffsetMs,
          },
          sections: pairedSections,
        });
        setViewLayout('sheet');
        return;
      }
    }
    const textSource = plainLyrics ?? syncedLrc ?? '';
    if (textSource.trim()) {
      const plainSections = [
        {
          name: 'Lyrics',
          instrumental: false,
          lines: textSource
            .split('\n')
            .filter((l) => l.trim().length > 0)
            .map((l) => ({ tokens: [{ lyric: l }] })),
        },
      ];
      await onSaveSongEdit(songId, {
        ...song,
        meta: { ...song.meta, syncedLrc: undefined },
        sections: plainSections,
      });
      setViewLayout('sheet');
    }
  };

  const handleAutoAlignLyrics = async (rawPlainText: string) => {
    const cleaned = rawPlainText.trim();
    if (!cleaned || aligningLyrics) return;
    setLyricsSearchError(null);
    setAligningLyrics(true);
    try {
      const res = await kordoraApi.alignPlainLyrics(
        songId,
        cleaned,
        whisperModel,
        alignLanguage === 'auto' ? undefined : alignLanguage,
      );
      setManualLrcText(res.syncedLrc);
      await applyLyricsToSong(res.syncedLrc, null);
      setLyricsModalOpen(false);
    } catch (err) {
      setLyricsSearchError(formatFriendlyError(err));
    } finally {
      setAligningLyrics(false);
    }
  };

  const handleSearchLyricsCandidates = async (
    customTrack?: string,
    customArtist?: string,
  ) => {
    const track = (customTrack ?? lyricsTrackQuery).trim();
    const artist = (customArtist ?? lyricsArtistQuery).trim();
    setLyricsSearchError(null);
    setLyricsSearching(true);
    try {
      const results = await kordoraApi.searchSongLyrics(songId, track, artist);
      setLyricsCandidates(results);
      if (results.length === 0) {
        setLyricsSearchError(
          'Tidak ada kandidat ditemukan. Coba ubah judul/artis (mis. Kanji atau Romaji) atau tempel LRC manual.',
        );
      }
    } catch (err) {
      setLyricsSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setLyricsSearching(false);
    }
  };

  const openLyricsPickerModal = () => {
    const initialTitle = song?.meta.title ?? '';
    const initialArtist =
      song?.meta.artist && song.meta.artist !== 'YouTube' ? song.meta.artist : '';
    setLyricsTrackQuery(initialTitle);
    setLyricsArtistQuery(initialArtist);
    const existingPlain =
      song?.sections
        .filter((s) => !s.instrumental)
        .flatMap((s) =>
          s.lines
            .map((l) => l.tokens.map((t) => t.lyric).join('').trim())
            .filter((txt) => txt.length > 0),
        )
        .join('\n') ?? '';
    setManualLrcText(song?.meta.syncedLrc?.trim() ? song.meta.syncedLrc : existingPlain);
    setLyricsSearchError(null);
    setLyricsModalTab('search');
    setLyricsModalOpen(true);
    if (initialTitle || initialArtist) {
      void handleSearchLyricsCandidates(initialTitle, initialArtist);
    }
  };

  const saveTimelineEdit = async (nextTimeline: KordoraSong['timeline']) => {
    await onSaveSongEdit(songId, {
      ...song,
      meta: {
        ...song.meta,
        capo,
        defaultBpm: bpm,
        lyricOffsetMs,
      },
      timeline: nextTimeline,
    });
  };

  const handleApplyTimelineQuickEdit = async () => {
    if (selectedTimelineIdx === null || !quickEditChord.trim()) return;
    const soundingReplacement = transposeChordSymbol(quickEditChord.trim(), -netShift);
    const res = replaceTimelineChord(song.timeline, selectedTimelineIdx, soundingReplacement);
    await saveTimelineEdit(res.timeline);
    setSelectedChord(quickEditChord.trim());
  };

  const handleDeleteTimelineSegment = async () => {
    if (selectedTimelineIdx === null) return;
    const res = deleteTimelineChord(song.timeline, selectedTimelineIdx);
    await saveTimelineEdit(res.timeline);
    syncSelectionAfterEdit(res.timeline, res.nextSelectedIdx);
  };

  const handleMergeTimelineSegment = async (direction: 'prev' | 'next') => {
    if (selectedTimelineIdx === null) return;
    const res = mergeTimelineChord(song.timeline, selectedTimelineIdx, direction);
    await saveTimelineEdit(res.timeline);
    syncSelectionAfterEdit(res.timeline, res.nextSelectedIdx);
  };

  const handleInsertTimelineSegment = async () => {
    if (selectedTimelineIdx === null || !quickEditChord.trim()) return;
    const soundingInsert = transposeChordSymbol(quickEditChord.trim(), -netShift);
    const res = insertTimelineChordAfter(song.timeline, selectedTimelineIdx, soundingInsert);
    await saveTimelineEdit(res.timeline);
    syncSelectionAfterEdit(res.timeline, res.nextSelectedIdx);
  };

  const handleShiftTimelineSegment = async (deltaSec: number) => {
    if (selectedTimelineIdx === null) return;
    const res = shiftTimelineChordStart(song.timeline, selectedTimelineIdx, deltaSec);
    await saveTimelineEdit(res.timeline);
    syncSelectionAfterEdit(res.timeline, res.nextSelectedIdx);
  };

  const buildDisplayedExportSong = (): KordoraSong => ({
    ...displayedSong,
    meta: {
      ...displayedSong.meta,
      capo,
    },
  });

  const handleSaveEditor = async () => {
    const parsed = parseChordProToSong(draftChordPro, {
      source: song.meta.source,
      sourceUrl: song.meta.sourceUrl,
      audioPath: song.meta.audioPath,
      audioHash: song.meta.audioHash,
      syncedLrc: song.meta.syncedLrc,
      lyricOffsetMs,
    });
    const soundingSong = transposeSong(parsed, -netShift);
    soundingSong.meta.capo = capo;
    soundingSong.timeline = song.timeline;
    await onSaveSongEdit(songId, soundingSong);
    setEditMode(false);
  };

  const handleExportChordPro = async () => {
    setAnalyzeError(null);
    setExportNotice(null);
    const text = songToChordPro(buildDisplayedExportSong(), { tuning, easyMode });
    const safeTitle = displayedSong.meta.title
      .replace(/[\\/:*?"<>|「」『』【】]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase() || 'kordora-song';
    const filename = `${safeTitle}.cho`;

    try {
      const savedPath = await kordoraApi.exportChordProFile(filename, text);
      if (savedPath) {
        setExportNotice(`Berhasil diekspor ke: ${savedPath}`);
        return;
      }
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportNotice(`Mengunduh ${filename}...`);
    } catch (err) {
      setAnalyzeError(
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
            ? String((err as { message: unknown }).message)
            : String(err),
      );
    }
  };

  const handleExportProjectJson = async () => {
    setAnalyzeError(null);
    setExportNotice(null);
    const projectSong: KordoraSong = {
      ...song,
      meta: {
        ...song.meta,
        capo,
        defaultBpm: bpm,
        lyricOffsetMs,
      },
    };
    const safeTitle = song.meta.title
      .replace(/[\\/:*?"<>|「」『』【】]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase() || 'kordora-project';
    const filename = `${safeTitle}.kordora.json`;
    const payload = JSON.stringify(
      {
        formatVersion: '1.0',
        songId,
        exportedAt: new Date().toISOString(),
        song: projectSong,
      },
      null,
      2,
    );

    try {
      await onSaveSongEdit(songId, projectSong);
      const savedPath = await kordoraApi.exportChordProFile(filename, payload);
      if (savedPath) {
        setExportNotice(`Proyek (.kordora.json) disimpan ke: ${savedPath}`);
        return;
      }
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportNotice(`Mengunduh proyek ${filename}...`);
    } catch (err) {
      setAnalyzeError(
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
            ? String((err as { message: unknown }).message)
            : String(err),
      );
    }
  };

  const handleToggleEasyMode = () => {
    if (!easyMode) {
      const nextEasy = true;
      setEasyMode(nextEasy);

      // Compute Auto-Capo recommendation on sounding key if current key isn't already open-friendly
      let autoCapoApplied: number | null = null;
      const targetCapo = beginnerCapo;
      if (targetCapo !== null && capo !== targetCapo) {
        preEasyCapoRef.current = capo;
        setCapo(targetCapo);
        autoCapoApplied = targetCapo;
      } else {
        preEasyCapoRef.current = null;
      }

      if (song) {
        const previewShift = transpose - (autoCapoApplied ?? capo);
        const transposedPreview = transposeSong(song, previewShift);
        const allChords = collectSongChords(transposedPreview);
        const simplifiedCount = allChords.filter(
          (ch) => simplifyChordSymbol(ch) !== ch,
        ).length;
        const parts: string[] = [];
        if (autoCapoApplied !== null) {
          parts.push(`Auto-Capo ${autoCapoApplied} (posisi grip terbuka)`);
        }
        if (simplifiedCount > 0) {
          parts.push(`${simplifiedCount} chord kompleks disederhanakan`);
        } else if (autoCapoApplied === null) {
          parts.push('Semua chord di lagu ini sudah dalam bentuk dasar');
        }
        setEasyNotice(`Easy Chords aktif: ${parts.join(' · ')}.`);
      }
      return;
    }

    setEasyMode(false);
    setEasyNotice(null);
    if (preEasyCapoRef.current !== null) {
      setCapo(preEasyCapoRef.current);
      preEasyCapoRef.current = null;
    }
  };

  const handleToggleVocalMode = async () => {
    if (!songId || !song?.meta.audioPath || preparingInstrumental) return;
    setAnalyzeError(null);

    if (vocalRemoved) {
      setVocalRemoved(false);
      crossfadeVocalMode(false);
      return;
    }

    if (instrumentalPath) {
      setVocalRemoved(true);
      crossfadeVocalMode(true);
      return;
    }

    setPreparingInstrumental(true);
    setKaraokeNotice('Memisahkan vokal...');
    try {
      const res = await kordoraApi.prepareInstrumentalTrack(songId);
      pendingVocalSwitchRef.current = true;
      setInstrumentalPath(res.instrumentalPath);
      setKaraokeNotice(null);
    } catch (err) {
      pendingVocalSwitchRef.current = false;
      setKaraokeNotice(null);
      setAnalyzeError(formatFriendlyError(err));
    } finally {
      setPreparingInstrumental(false);
    }
  };

  const runAudioAnalysisNow = async (mode: 'fast' | 'demucs') => {
    if (!onAnalyzeAudio) return;
    const useDemucs = mode === 'demucs';
    setPendingReanalyzeMode(null);
    setAnalyzeError(null);
    setAnalyzingMode(mode);
    setAnalysisProgress({
      songId,
      stage: 'start',
      percent: 5,
      message: useDemucs
        ? 'Menyiapkan pemisahan stem Demucs...'
        : 'Memulai deteksi chord cepat...',
    });
    setAnalyzing(true);
    try {
      await onAnalyzeAudio(songId, useDemucs);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzing(false);
      setAnalysisProgress(null);
    }
  };

  const handleRequestAnalysis = (mode: 'fast' | 'demucs') => {
    if (song.timeline.length > 0) {
      setPendingReanalyzeMode(mode);
      return;
    }
    void runAudioAnalysisNow(mode);
  };

  const renderInlineDiagram = (symbol: string) => {
    const voicing = chordVoicingCache.get(symbol) ?? buildChord(symbol, tuning);
    if (!voicing) return null;
    return (
      <ChordDiagramSvg
        frets={voicing.frets}
        rootPc={voicing.root}
        tuning={tuning}
        leftHanded={leftHanded}
        size="sm"
        title={symbol}
      />
    );
  };

  return (
    <div className={styles.wrapper}>
      <div className={styles.utilityBar}>
        <div className={styles.controlGroup}>
          <div className={styles.pillControl}>
            <span>Capo</span>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => handleChangeCapo(capo - 1)}
              aria-label="Kurangi capo"
            >
              -
            </button>
            <span className="mono" style={{ minWidth: 18, textAlign: 'center' }}>
              {capo}
            </span>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => handleChangeCapo(capo + 1)}
              aria-label="Tambah capo"
            >
              +
            </button>
          </div>

          <div className={styles.pillControl}>
            <span>Transpose</span>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => setTranspose((t) => Math.max(-6, t - 1))}
              aria-label="Turunkan nada"
            >
              -
            </button>
            <span className="mono" style={{ minWidth: 26, textAlign: 'center' }}>
              {transpose > 0 ? `+${transpose}` : transpose}
            </span>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => setTranspose((t) => Math.min(6, t + 1))}
              aria-label="Naikkan nada"
            >
              +
            </button>
          </div>

          <button
            type="button"
            className={`${styles.toggleBtn} ${showDiagrams ? styles.toggleBtnActive : ''}`}
            onClick={() => setShowDiagrams((v) => !v)}
            title="Tampilkan diagram gitar langsung di setiap chord (gaya U-FRET)"
          >
            <Grid size={14} />
            Diagram
          </button>

          <button
            type="button"
            className={`${styles.toggleBtn} ${easyMode ? styles.toggleBtnActive : ''}`}
            onClick={handleToggleEasyMode}
            title="Sederhanakan chord kompleks (maj7/m7/add9/slash) dan aktifkan Auto-Capo pemula bila nada dasar sulit"
          >
            Easy Chords
          </button>

          {beginnerCapo !== null && capo !== beginnerCapo && (
            <button
              type="button"
              className={styles.toggleBtn}
              onClick={() => handleChangeCapo(beginnerCapo)}
              title="Pasang capo ke posisi termudah untuk pemula (seperti mode pemula U-FRET)"
            >
              Capo {beginnerCapo} (Pemula)
            </button>
          )}

          <button
            type="button"
            className={`${styles.toggleBtn} ${chordsOnly ? styles.toggleBtnActive : ''}`}
            onClick={() => setChordsOnly((v) => !v)}
          >
            <Eye size={14} />
            {chordsOnly ? 'Chords Only' : 'Chord + Lirik'}
          </button>
        </div>

        <div className={styles.controlGroup}>
          {song.meta.audioPath && onAnalyzeAudio && (
            <>
              <button
                type="button"
                className={`${styles.toggleBtn} ${analyzing && analyzingMode === 'fast' ? styles.toggleBtnActive : ''}`}
                disabled={analyzing}
                title="Deteksi chord cepat langsung dari audio (mode standar)"
                onClick={() => handleRequestAnalysis('fast')}
              >
                <AudioWaveform size={14} />
                {analyzing && analyzingMode === 'fast'
                  ? `Mendeteksi (${analysisProgress?.percent ?? 0}%)`
                  : 'Deteksi Chord'}
              </button>

              <button
                type="button"
                className={`${styles.toggleBtn} ${analyzing && analyzingMode === 'demucs' ? styles.toggleBtnActive : ''}`}
                disabled={analyzing}
                title="Pisahkan vokal & drum dengan htdemucs sebelum deteksi chord (lebih lambat di CPU)"
                onClick={() => handleRequestAnalysis('demucs')}
              >
                <Layers size={14} />
                {analyzing && analyzingMode === 'demucs'
                  ? `Demucs (${analysisProgress?.percent ?? 0}%)`
                  : 'Demucs'}
              </button>
            </>
          )}

          {onFetchLyrics && (
            <>
              <button
                type="button"
                className={`${styles.toggleBtn} ${fetchingLyrics ? styles.toggleBtnActive : ''}`}
                disabled={fetchingLyrics}
                onClick={async () => {
                  setAnalyzeError(null);
                  setFetchingLyrics(true);
                  try {
                    const res = await onFetchLyrics(songId);
                    await applyLyricsToSong(res.syncedLrc, res.plainLyrics);
                  } catch (err) {
                    setAnalyzeError(
                      err instanceof Error
                        ? err.message
                        : typeof err === 'object' && err !== null && 'message' in err
                          ? String((err as { message: unknown }).message)
                          : String(err),
                    );
                  } finally {
                    setFetchingLyrics(false);
                  }
                }}
              >
                <Languages size={14} />
                {fetchingLyrics ? 'Mencari Lirik...' : 'Cari Lirik'}
              </button>
              <button
                type="button"
                className={styles.toggleBtn}
                onClick={openLyricsPickerModal}
                title="Pilih kandidat lirik LRCLIB, cari dengan kata kunci manual, atau tempel LRC"
              >
                <Search size={14} />
                Pilih / Manual
              </button>
            </>
          )}

          <button
            type="button"
            className={`${styles.toggleBtn} ${editMode ? styles.toggleBtnActive : ''}`}
            onClick={() => {
              if (!editMode) {
                setDraftChordPro(
                  songToChordPro(buildDisplayedExportSong(), { tuning, easyMode }),
                );
              }
              setEditMode((v) => !v);
            }}
          >
            <Edit3 size={14} />
            {editMode ? 'Preview Sheet' : 'Edit ChordPro'}
          </button>

          <button
            type="button"
            className={styles.toggleBtn}
            onClick={handleExportProjectJson}
            title="Simpan seluruh progress proyek (.kordora.json) sebagai backup portabel"
          >
            <Save size={14} />
            Simpan Proyek
          </button>

          <button type="button" className={styles.toggleBtn} onClick={handleExportChordPro}>
            <Download size={14} />
            Export .cho
          </button>

          <button
            type="button"
            className={`${styles.toggleBtn} ${focusMode ? styles.toggleBtnActive : ''}`}
            onClick={onToggleFocusMode}
            title="Focus Mode (sembunyikan sidebar)"
          >
            {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            {focusMode ? 'Keluar Focus' : 'Focus'}
          </button>
        </div>
      </div>

      {displayedSong.timeline.length > 0 && !editMode && (
        <div className={styles.stickyHudStrip}>
          <div className={styles.liveHud} style={{ width: '100%', justifyContent: 'space-between' }} aria-label="Chord sedang berjalan">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div className={styles.hudSlot}>
                <span className={styles.hudLabel}>
                  Now {currentEvt ? `· -${segRemaining.toFixed(1)}s` : ''}
                </span>
                <span className={styles.hudChord}>
                  {currentEvt ? formatShownChord(currentEvt.chord) : '—'}
                </span>
              </div>
              {totalSegBeats >= 2 && (
                <span className={styles.beatDots} aria-hidden="true">
                  {Array.from({ length: totalSegBeats }).map((_, bIdx) => (
                    <span
                      key={bIdx}
                      className={`${styles.beatDot} ${bIdx === activeSegBeat ? styles.beatDotActive : ''}`}
                    />
                  ))}
                </span>
              )}
              <ArrowRight size={14} style={{ color: 'var(--c-faint)' }} />
              <div className={styles.hudSlot}>
                <span className={styles.hudLabel}>
                  {isNextReady ? 'Siap Pindah' : 'Next'}
                </span>
                <span
                  className="mono"
                  style={{
                    fontSize: 15,
                    fontWeight: isNextReady ? 700 : 600,
                    color: isNextReady ? 'var(--c-accent)' : undefined,
                  }}
                >
                  {nextEvt ? formatShownChord(nextEvt.chord) : '—'}
                </span>
              </div>
              {afterNextEvt && (
                <>
                  <ArrowRight size={12} style={{ color: 'var(--c-faint)' }} />
                  <div className={styles.hudSlot}>
                    <span className={styles.hudLabel}>Lalu</span>
                    <span className="mono" style={{ fontSize: 13, color: 'var(--c-muted)' }}>
                      {formatShownChord(afterNextEvt.chord)}
                    </span>
                  </div>
                </>
              )}
            </div>
            <span className="mono" style={{ fontSize: 11, color: 'var(--c-muted)' }}>
              {bpm} BPM · {formatTimeSec(audioTime)}
            </span>
            {currentEvt && (
              <div className={styles.cardProgressTrack}>
                <div
                  ref={hudProgressRef}
                  className={styles.cardProgressFill}
                  style={{ transform: `scaleX(${segProgress})` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      <div
        ref={canvasRef}
        className={styles.canvasArea}
        onWheel={() => {
          userScrollingUntilRef.current = performance.now() + 2000;
          cancelAndCommitScrollGlide();
        }}
        onTouchStart={() => {
          userScrollingUntilRef.current = performance.now() + 2000;
          cancelAndCommitScrollGlide();
        }}
      >
        <div ref={sheetRef} className={styles.sheetContainer}>
          <header className={styles.songHeading}>
            <div>
              <h1 className={styles.title}>{displayedSong.meta.title}</h1>
              <p className={styles.subtitle}>
                {displayedSong.meta.artist || 'Tanpa Artis'} •{' '}
                <span className="mono">
                  Sounding Key: {soundingKey}
                  {capo > 0 ? ` (Play shapes in ${displayedSong.meta.defaultKey})` : ''}
                </span>{' '}
                • <span className="mono">{bpm} BPM</span>
              </p>
            </div>
          </header>

          {usedChords.length > 0 && !editMode && (
            <section>
              <div className={styles.usedHeader}>
                <span className={styles.sectionTitle}>
                  Chord Dipakai ({usedChords.length}) — Gaya Chordex
                </span>
                <button
                  type="button"
                  className={styles.toggleBtn}
                  style={{ height: 26, fontSize: 11 }}
                  onClick={() => setShowUsedStrip((v) => !v)}
                >
                  {showUsedStrip ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  {showUsedStrip ? 'Sembunyikan' : 'Tampilkan'}
                </button>
              </div>
              {showUsedStrip && (
                <div className={styles.usedGrid} aria-label="Daftar chord dalam lagu">
                  {usedChords.map((chord) => (
                    <button
                      key={chord}
                      type="button"
                      className={styles.chordexCard}
                      onClick={() => handleSelectChord(chord)}
                    >
                      <span className={styles.chordexName}>{chord}</span>
                      {renderInlineDiagram(chord)}
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {easyMode && easyNotice && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '7px 12px',
                borderRadius: 'var(--r-md)',
                border: '1px solid var(--c-accent)',
                background: 'var(--c-accent-soft)',
                fontSize: 12,
              }}
            >
              <span>{easyNotice}</span>
              <button
                type="button"
                className={styles.toggleBtn}
                style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                onClick={handleToggleEasyMode}
              >
                Matikan Easy
              </button>
            </div>
          )}

          {pendingReanalyzeMode && !analyzing && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                padding: '10px 12px',
                borderRadius: 'var(--r-md)',
                border: '1px solid var(--c-border)',
                background: 'var(--c-surface)',
              }}
            >
              <span style={{ fontSize: 12 }}>
                Lagu ini sudah memiliki <strong>{song.timeline.length} segmen chord</strong>. Timpa dengan deteksi ulang ({pendingReanalyzeMode === 'demucs' ? 'Demucs' : 'Mode Cepat'})?
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.toggleBtnActive}`}
                  style={{ height: 28, fontSize: 12 }}
                  onClick={() => void runAudioAnalysisNow(pendingReanalyzeMode)}
                >
                  Ya, Timpa &amp; Deteksi Ulang
                </button>
                <button
                  type="button"
                  className={styles.toggleBtn}
                  style={{ height: 28, fontSize: 12 }}
                  onClick={() => setPendingReanalyzeMode(null)}
                >
                  Batal
                </button>
              </div>
            </div>
          )}

          {analyzing && (
            <div
              role="status"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                padding: '10px 12px',
                borderRadius: 'var(--r-md)',
                border: '1px solid var(--c-border)',
                background: 'var(--c-surface)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span>{analysisProgress?.message || 'Menganalisis audio...'}</span>
                <span className="mono" style={{ color: 'var(--c-muted)' }}>
                  {analysisProgress?.percent ?? 0}% · {analysisElapsedSec}s
                </span>
              </div>
              <div
                style={{
                  height: 4,
                  width: '100%',
                  borderRadius: 999,
                  background: 'var(--c-border)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${analysisProgress?.percent ?? 5}%`,
                    background: 'var(--c-accent)',
                    transition: 'width 200ms ease',
                  }}
                />
              </div>
            </div>
          )}

          {exportNotice && (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--c-accent)' }}>
              {exportNotice}
            </p>
          )}

          {fallbackNotice && !analyzing && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 12px', borderRadius: 'var(--r-sm)', background: 'var(--c-warn-soft)', border: '1px solid color-mix(in oklch, var(--c-warn) 35%, transparent)', fontSize: 12 }}>
              <span style={{ color: 'var(--c-ink)' }}>{fallbackNotice}</span>
              {onGoToSettings && (
                <button
                  type="button"
                  className={styles.toggleBtn}
                  onClick={onGoToSettings}
                >
                  Buka Pengaturan
                </button>
              )}
            </div>
          )}

          {analyzeError && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>
                {analyzeError}
              </p>
              {onGoToSettings && analyzeError.includes('Pengaturan') && (
                <button
                  type="button"
                  className={styles.toggleBtn}
                  onClick={onGoToSettings}
                >
                  Buka Pengaturan → Unduh Model
                </button>
              )}
            </div>
          )}

          {displayedSong.timeline.length > 0 && !editMode && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div className={styles.controlGroup}>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${viewLayout === 'sheet' ? styles.toggleBtnActive : ''}`}
                  style={{ height: 28, fontSize: 12 }}
                  onClick={() => setViewLayout('sheet')}
                >
                  Sheet Lirik + Chord
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${viewLayout === 'timeline' ? styles.toggleBtnActive : ''}`}
                  style={{ height: 28, fontSize: 12 }}
                  onClick={() => setViewLayout('timeline')}
                >
                  Timeline Grid ({displayedSong.timeline.length})
                </button>
              </div>

              {song.meta.syncedLrc && viewLayout === 'sheet' && (
                <div className={styles.pillControl}>
                  <span>Offset Lirik</span>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={() => setLyricOffsetMs((ms) => ms - 200)}
                    aria-label="Majukan lirik 200ms"
                  >
                    -
                  </button>
                  <span className="mono" style={{ minWidth: 52, textAlign: 'center' }}>
                    {lyricOffsetMs >= 0 ? `+${lyricOffsetMs}` : lyricOffsetMs}ms
                  </span>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={() => setLyricOffsetMs((ms) => ms + 200)}
                    aria-label="Mundurkan lirik 200ms"
                  >
                    +
                  </button>
                  {lyricOffsetMs !== (song.meta.lyricOffsetMs ?? 0) && (
                    <button
                      type="button"
                      className={styles.toggleBtn}
                      style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                      onClick={() =>
                        onSaveSongEdit(songId, {
                          ...song,
                          meta: { ...song.meta, lyricOffsetMs },
                          sections: displayedSong.sections,
                        })
                      }
                    >
                      Simpan
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                className={`${styles.toggleBtn} ${autoFollow ? styles.toggleBtnActive : ''}`}
                style={{ height: 28, fontSize: 11 }}
                onClick={() => setAutoFollow((v) => !v)}
              >
                Auto-Follow: {autoFollow ? 'ON' : 'OFF'}
              </button>
            </div>
          )}

          {displayedSong.timeline.length > 0 && viewLayout === 'timeline' && !editMode && (
            <section className={styles.sectionBlock}>
              <span className={styles.sectionTitle}>
                Timeline Chord Tersinkron Audio ({displayedSong.timeline.length} segmen) — Klik untuk Jump &amp; Edit
              </span>

              <div className={showDiagrams ? styles.timelineGrid : styles.timelineCompactGrid}>
                {displayedSong.timeline.map((evt, idx) => {
                  const shown = formatShownChord(evt.chord);
                  const isActive = idx === activeTimelineIdx;
                  const isNext = isNextReady && idx === activeTimelineIdx + 1;
                  const lowConf = evt.confidence < 0.55;

                  return (
                    <button
                      key={`${evt.start}-${idx}`}
                      ref={isActive ? activeCardRef : undefined}
                      type="button"
                      className={`${styles.ufretCard} ${isActive ? styles.ufretCardActive : ''} ${
                        isNext ? styles.cardNextReady : ''
                      } ${lowConf ? styles.ufretCardLowConf : ''}`}
                      onClick={() => {
                        seekAllAudio(evt.start);
                        handleSelectChord(shown, idx);
                      }}
                      title={`${formatTimeSec(evt.start)}–${formatTimeSec(evt.end)} (confidence ${Math.round(
                        evt.confidence * 100,
                      )}%)`}
                    >
                      <span className={styles.ufretChordTitle}>{shown}</span>
                      {showDiagrams && renderInlineDiagram(shown)}
                      <div className={styles.ufretMetaRow}>
                        <span>{formatTimeSec(evt.start)}</span>
                        <span>{evt.isUserEdited ? 'edited' : `${Math.round(evt.confidence * 100)}%`}</span>
                      </div>
                      {isActive && totalSegBeats >= 2 && (
                        <span className={styles.cardBeatDots} aria-hidden="true">
                          {Array.from({ length: totalSegBeats }).map((_, bIdx) => (
                            <span
                              key={bIdx}
                              className={`${styles.beatDot} ${bIdx === activeSegBeat ? styles.beatDotActive : ''}`}
                            />
                          ))}
                        </span>
                      )}
                      {isActive && (
                        <span className={styles.cardProgressTrack}>
                          <span
                            ref={activeCardProgressRef}
                            className={styles.cardProgressFill}
                            style={{ display: 'block', transform: `scaleX(${segProgress})` }}
                          />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {editMode ? (
            <div className={styles.editorBox}>
              <textarea
                className={styles.editorArea}
                value={draftChordPro}
                onChange={(e) => setDraftChordPro(e.target.value)}
                aria-label="Editor ChordPro"
              />
              <div className={styles.controlGroup}>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.toggleBtnActive}`}
                  onClick={handleSaveEditor}
                >
                  Simpan Perubahan ke SQLite
                </button>
                <button
                  type="button"
                  className={styles.toggleBtn}
                  onClick={() => {
                    setDraftChordPro(songToChordPro(song));
                    setEditMode(false);
                  }}
                >
                  Batal
                </button>
              </div>
            </div>
          ) : (
            (displayedSong.timeline.length === 0 || viewLayout === 'sheet') &&
            displayedSong.sections.map((section, secIdx) => (
              <section key={`${section.name}-${secIdx}`} className={styles.sectionBlock}>
                <div className={styles.sectionTitle}>{section.name}</div>
                {section.instrumental ? (
                  <div className={styles.instrumentalBars}>
                    {section.lines.flatMap((line, lIdx) =>
                      line.tokens
                        .filter((t) => t.chord)
                        .map((t, tIdx) => {
                          const shown = formatShownChord(t.chord!);
                          const active = isTokenActive(t);
                          const isNext = isNextReady && isTokenNext(t.start);
                          const tokTiming = active ? getTokenTiming(t) : null;
                          return (
                            <button
                              key={`${lIdx}-${tIdx}`}
                              ref={active ? activeCardRef : undefined}
                              type="button"
                              className={`${styles.ufretCard} ${active ? styles.ufretCardActive : ''} ${
                                isNext ? styles.cardNextReady : ''
                              }`}
                              onClick={() => {
                                if (t.start !== undefined) {
                                  seekAllAudio(t.start);
                                }
                                handleSelectChord(shown, findTimelineIndexByStart(t.start));
                              }}
                            >
                              <span className={styles.ufretChordTitle}>{shown}</span>
                              {showDiagrams && renderInlineDiagram(shown)}
                              {t.start !== undefined && (
                                <span className={styles.chordBtnTime}>
                                  {formatTimeSec(t.start)}
                                </span>
                              )}
                              {active && tokTiming && tokTiming.beats >= 2 && (
                                <span className={styles.cardBeatDots} aria-hidden="true">
                                  {Array.from({ length: tokTiming.beats }).map((_, bIdx) => (
                                    <span
                                      key={bIdx}
                                      className={`${styles.beatDot} ${bIdx === tokTiming.activeBeat ? styles.beatDotActive : ''}`}
                                    />
                                  ))}
                                </span>
                              )}
                              {active && tokTiming && (
                                <span className={styles.cardProgressTrack}>
                                  <span
                                    ref={activeCardProgressRef}
                                    className={styles.cardProgressFill}
                                    style={{ display: 'block', transform: `scaleX(${tokTiming.progress})` }}
                                  />
                                </span>
                              )}
                            </button>
                          );
                        }),
                    )}
                  </div>
                ) : (
                  section.lines.map((line, lineIdx) => {
                    const lineActive = line.tokens.some((t) => isTokenActive(t));
                    return (
                      <div
                        key={lineIdx}
                        className={`${styles.lyricLine} ${lineActive ? styles.lyricLineActive : ''}`}
                      >
                        {line.tokens.map((tok, tokIdx) => {
                          const shown = tok.chord ? formatShownChord(tok.chord) : undefined;
                          if (chordsOnly && !shown) return null;
                          const tokActive = isTokenActive(tok);
                          const tokNext = isNextReady && isTokenNext(tok.start);
                          const tokTiming = tokActive ? getTokenTiming(tok) : null;
                          return (
                            <span key={tokIdx} className={styles.token}>
                              {shown ? (
                                <button
                                  type="button"
                                  ref={tokActive ? activeCardRef : undefined}
                                  className={`${styles.chordBtn} ${tokActive ? styles.chordBtnActive : ''} ${
                                    tokNext ? styles.cardNextReady : ''
                                  }`}
                                  onClick={() => {
                                    if (tok.start !== undefined) {
                                      seekAllAudio(tok.start);
                                    }
                                    handleSelectChord(shown, findTimelineIndexByStart(tok.start));
                                  }}
                                >
                                  <span className={styles.chordBtnHeader}>
                                    <span>{shown}</span>
                                    {tok.start !== undefined && (
                                      <span className={styles.chordBtnTime}>
                                        {formatTimeSec(tok.start)}
                                      </span>
                                    )}
                                  </span>
                                  {showDiagrams && renderInlineDiagram(shown)}
                                  {tokActive && tokTiming && tokTiming.beats >= 2 && (
                                    <span className={styles.cardBeatDots} aria-hidden="true">
                                      {Array.from({ length: tokTiming.beats }).map((_, bIdx) => (
                                        <span
                                          key={bIdx}
                                          className={`${styles.beatDot} ${bIdx === tokTiming.activeBeat ? styles.beatDotActive : ''}`}
                                        />
                                      ))}
                                    </span>
                                  )}
                                  {tokActive && tokTiming && (
                                    <span className={styles.cardProgressTrack}>
                                      <span
                                        ref={activeCardProgressRef}
                                        className={styles.cardProgressFill}
                                        style={{ display: 'block', transform: `scaleX(${tokTiming.progress})` }}
                                      />
                                    </span>
                                  )}
                                </button>
                              ) : (
                                <span className={styles.chordBtn} aria-hidden="true">
                                  {' '}
                                </span>
                              )}
                              {!chordsOnly && (
                                <span className={styles.lyricText}>{tok.lyric}</span>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </section>
            ))
          )}
        </div>
      </div>

      {selectedChord && activeVoicing && (
        <div className={styles.popover} role="dialog" aria-label={`Detail chord ${selectedChord}`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <strong className="mono" style={{ fontSize: 16 }}>
                {selectedChord}
              </strong>
              <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>{tuning.name}</div>
            </div>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => setSelectedChord(null)}
              aria-label="Tutup diagram chord"
            >
              <X size={13} />
            </button>
          </div>

          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <ChordDiagramSvg
              frets={activeVoicing.frets}
              rootPc={activeVoicing.root}
              tuning={tuning}
              leftHanded={leftHanded}
              size="md"
              title={selectedChord}
            />
          </div>

          {selectedTimelineIdx !== null && (
            <div className={styles.popoverEditGroup}>
              <div className={styles.popoverActionRow}>
                <input
                  type="text"
                  value={quickEditChord}
                  onChange={(e) => setQuickEditChord(e.target.value)}
                  aria-label="Koreksi chord segmen"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: 28,
                    padding: '0 8px',
                    borderRadius: 'var(--r-sm)',
                    border: '1px solid var(--c-border)',
                    background: 'var(--c-canvas)',
                    fontFamily: 'var(--f-mono)',
                    fontSize: 12,
                  }}
                />
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                  style={{ flex: '0 0 auto' }}
                  onClick={handleApplyTimelineQuickEdit}
                  title="Ganti chord pada segmen ini"
                >
                  Replace
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                  style={{ flex: '0 0 auto' }}
                  onClick={handleInsertTimelineSegment}
                  title="Tambahkan chord baru setelah segmen ini (bagi dua durasi)"
                >
                  <Plus size={12} /> Tambah
                </button>
              </div>
              <div className={styles.popoverActionRow}>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                  disabled={selectedTimelineIdx <= 0}
                  onClick={() => handleMergeTimelineSegment('prev')}
                  title="Gabungkan durasi segmen ini ke chord sebelumnya"
                >
                  <GitMerge size={12} /> Merge ←
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                  disabled={selectedTimelineIdx >= song.timeline.length - 1}
                  onClick={() => handleMergeTimelineSegment('next')}
                  title="Gabungkan chord berikutnya ke segmen ini"
                >
                  <GitMerge size={12} /> Merge →
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.popoverBtnCompact} ${styles.dangerBtn}`}
                  onClick={handleDeleteTimelineSegment}
                  title="Hapus segmen chord ini dari timeline"
                >
                  <Trash2 size={12} /> Hapus
                </button>
              </div>
              <div className={styles.popoverActionRow}>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                  onClick={() => handleShiftTimelineSegment(-0.5)}
                  title="Geser posisi chord 0.5 detik lebih awal"
                >
                  ← -0.5s
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                  onClick={() => handleShiftTimelineSegment(-0.2)}
                  title="Geser posisi chord 0.2 detik lebih awal"
                >
                  ← -0.2s
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                  onClick={() => handleShiftTimelineSegment(0.2)}
                  title="Geser posisi chord 0.2 detik lebih lambat"
                >
                  +0.2s →
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                  onClick={() => handleShiftTimelineSegment(0.5)}
                  title="Geser posisi chord 0.5 detik lebih lambat"
                >
                  +0.5s →
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
            <button
              type="button"
              className={styles.toggleBtn}
              onClick={() => strumMidiNotes(activeVoicing.midiNotes)}
            >
              <Volume2 size={14} /> Strum
            </button>

            {inspectedVoicings.length > 1 && (
              <button
                type="button"
                className={styles.toggleBtn}
                onClick={() => {
                  const next = (voicingIdx + 1) % inspectedVoicings.length;
                  setVoicingIdx(next);
                  strumMidiNotes(inspectedVoicings[next].midiNotes);
                }}
              >
                Form {voicingIdx + 1}/{inspectedVoicings.length}
              </button>
            )}

            <button
              type="button"
              className={styles.toggleBtn}
              onClick={() => onSaveChordToCollection(activeVoicing)}
              title="Simpan ke Collections"
            >
              <BookmarkPlus size={14} />
            </button>
          </div>
        </div>
      )}

      {lyricsModalOpen && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label="Pilih atau cari lirik lagu"
        >
          <div className={styles.modalCard}>
            <div className={styles.modalHeader}>
              <strong style={{ fontSize: 15 }}>Pilih / Cari Lirik Lagu</strong>
              <button
                type="button"
                className={styles.stepBtn}
                onClick={() => setLyricsModalOpen(false)}
                aria-label="Tutup pencarian lirik"
              >
                <X size={14} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.controlGroup}>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${lyricsModalTab === 'search' ? styles.toggleBtnActive : ''}`}
                  onClick={() => setLyricsModalTab('search')}
                >
                  <Search size={13} /> Cari Multi-Sumber
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${lyricsModalTab === 'manual' ? styles.toggleBtnActive : ''}`}
                  onClick={() => setLyricsModalTab('manual')}
                >
                  <Edit3 size={13} /> Tempel LRC / Teks Manual
                </button>
              </div>

              {lyricsModalTab === 'search' ? (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSearchLyricsCandidates();
                    }}
                    style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
                  >
                    <input
                      type="text"
                      value={lyricsTrackQuery}
                      onChange={(e) => setLyricsTrackQuery(e.target.value)}
                      placeholder="Judul lagu (mis. 旅人 / Tabibito)"
                      aria-label="Judul lagu"
                      style={{
                        flex: '1 1 200px',
                        height: 34,
                        padding: '0 10px',
                        borderRadius: 'var(--r-sm)',
                        border: '1px solid var(--c-border)',
                        background: 'var(--c-canvas)',
                        fontSize: 13,
                      }}
                    />
                    <input
                      type="text"
                      value={lyricsArtistQuery}
                      onChange={(e) => setLyricsArtistQuery(e.target.value)}
                      placeholder="Artis (mis. 高橋優 / Yu Takahashi)"
                      aria-label="Nama artis"
                      style={{
                        flex: '1 1 180px',
                        height: 34,
                        padding: '0 10px',
                        borderRadius: 'var(--r-sm)',
                        border: '1px solid var(--c-border)',
                        background: 'var(--c-canvas)',
                        fontSize: 13,
                      }}
                    />
                    <button
                      type="submit"
                      className={`${styles.toggleBtn} ${styles.toggleBtnActive}`}
                      disabled={lyricsSearching}
                    >
                      {lyricsSearching ? 'Mencari...' : 'Cari'}
                    </button>
                  </form>

                  {lyricsSearchError && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                      <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>
                        {lyricsSearchError}
                      </p>
                      {onGoToSettings && lyricsSearchError.includes('Pengaturan') && (
                        <button
                          type="button"
                          className={styles.toggleBtn}
                          onClick={() => {
                            setLyricsModalOpen(false);
                            onGoToSettings();
                          }}
                        >
                          Buka Pengaturan → Unduh Model
                        </button>
                      )}
                    </div>
                  )}

                  <div className={styles.candidateList}>
                    {lyricsCandidates.map((cand, idx) => {
                      const previewSource = cand.syncedLrc ?? cand.plainLyrics ?? '';
                      const firstLine = previewSource
                        .split('\n')
                        .map((l) => l.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim())
                        .find((l) => l.length > 0);
                      return (
                        <div key={`${cand.trackName}-${cand.artistName}-${idx}`} className={styles.candidateCard}>
                          <div className={styles.candidateTop}>
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ fontSize: 13 }}>
                                {cand.trackName ?? 'Tanpa Judul'}
                              </strong>
                              <span style={{ fontSize: 12, color: 'var(--c-muted)', marginLeft: 8 }}>
                                {cand.artistName ?? 'Artis tidak diketahui'}
                                {cand.duration ? ` · ${formatTimeSec(cand.duration)}` : ''}
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                              <span className="mono" style={{ fontSize: 10, color: 'var(--c-accent)', textTransform: 'uppercase' }}>
                                {cand.source === 'qq_music' ? 'QQ Music' : cand.source === 'netease' ? 'NetEase' : 'LRCLIB'}
                              </span>
                              <span className="mono" style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                                {cand.syncedLrc ? 'Synced LRC' : 'Plain'}
                              </span>
                              {!cand.syncedLrc && cand.plainLyrics && (
                                <button
                                  type="button"
                                  className={styles.toggleBtn}
                                  style={{ height: 28, fontSize: 12 }}
                                  disabled={aligningLyrics}
                                  onClick={() => handleAutoAlignLyrics(cand.plainLyrics!)}
                                  title="Buat timestamp otomatis dengan stable-ts (model small)"
                                >
                                  {aligningLyrics ? 'Menyelaraskan...' : 'Auto-Sync AI'}
                                </button>
                              )}
                              <button
                                type="button"
                                className={`${styles.toggleBtn} ${styles.toggleBtnActive}`}
                                style={{ height: 28, fontSize: 12 }}
                                onClick={async () => {
                                  await applyLyricsToSong(cand.syncedLrc, cand.plainLyrics);
                                  setLyricsModalOpen(false);
                                }}
                              >
                                Pakai
                              </button>
                            </div>
                          </div>
                          {firstLine && (
                            <div className={styles.candidatePreview}>{firstLine}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <textarea
                    value={manualLrcText}
                    onChange={(e) => setManualLrcText(e.target.value)}
                    placeholder="[00:21.77] Baris lirik pertama..."
                    rows={10}
                    style={{
                      width: '100%',
                      padding: 10,
                      borderRadius: 'var(--r-sm)',
                      border: '1px solid var(--c-border)',
                      background: 'var(--c-canvas)',
                      fontFamily: 'var(--f-mono)',
                      fontSize: 12,
                      resize: 'vertical',
                    }}
                  />
                  {lyricsSearchError && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                      <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>
                        {lyricsSearchError}
                      </p>
                      {onGoToSettings && lyricsSearchError.includes('Pengaturan') && (
                        <button
                          type="button"
                          className={styles.toggleBtn}
                          onClick={() => {
                            setLyricsModalOpen(false);
                            onGoToSettings();
                          }}
                        >
                          Buka Pengaturan → Unduh Model
                        </button>
                      )}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button
                      type="button"
                      className={styles.toggleBtn}
                      onClick={() => setLyricsModalOpen(false)}
                    >
                      Batal
                    </button>
                    {manualLrcText.trim().length > 0 && (
                      <button
                        type="button"
                        className={styles.toggleBtn}
                        disabled={aligningLyrics}
                        onClick={() => handleAutoAlignLyrics(manualLrcText)}
                        title={`Buat atau perbaiki timestamp otomatis menggunakan stable-ts (${whisperModel})`}
                      >
                        {aligningLyrics
                          ? 'Auto-Sync AI...'
                          : /\[\d{1,2}:\d{2}/.test(manualLrcText)
                            ? `Sinkron Ulang AI (${whisperModel})`
                            : `Auto-Sync AI (${whisperModel})`}
                      </button>
                    )}
                    <button
                      type="button"
                      className={`${styles.toggleBtn} ${styles.toggleBtnActive}`}
                      onClick={async () => {
                        const hasLrcTags = /\[\d{1,2}:\d{2}/.test(manualLrcText);
                        await applyLyricsToSong(
                          hasLrcTags ? manualLrcText : null,
                          hasLrcTags ? null : manualLrcText,
                        );
                        setLyricsModalOpen(false);
                      }}
                    >
                      Terapkan Lirik
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <footer className={styles.bottomBar}>
        {song.meta.audioPath ? (
          <div className={styles.controlGroup} style={{ flex: '1 1 380px' }}>
            <audio
              ref={audioRef}
              muted={audioMuted}
              preload="auto"
              src={resolveAudioSrc(song.meta.audioPath) ?? undefined}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                const d = el.duration;
                if (Number.isFinite(d) && d > 0) setAudioDuration(d);
                el.playbackRate = playbackRate;
                el.muted = audioMuted;
                el.volume = vocalRemoved && instrumentalPath ? 0 : 1;
              }}
              onDurationChange={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setAudioDuration(d);
              }}
              onPlay={() => {
                setAudioPlaying(true);
                const inst = instAudioRef.current;
                const orig = audioRef.current;
                if (inst && orig && inst.readyState >= 1) {
                  inst.currentTime = orig.currentTime;
                  inst.playbackRate = playbackRate;
                  inst.muted = audioMuted;
                  if (inst.paused) void inst.play().catch(() => {});
                }
              }}
              onPause={() => {
                setAudioPlaying(false);
                if (instAudioRef.current && !instAudioRef.current.paused) {
                  instAudioRef.current.pause();
                }
              }}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                if (e.currentTarget.paused) {
                  setAudioTime(t);
                }
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0 && d !== audioDuration) {
                  setAudioDuration(d);
                }
                if (loopA !== null && loopB !== null && loopB > loopA && t >= loopB) {
                  seekAllAudio(loopA);
                }
              }}
              onEnded={() => {
                if (songLoop && !(loopA !== null && loopB !== null && loopB > loopA)) {
                  seekAllAudio(0);
                  void playAllAudio().catch(() => setAudioPlaying(false));
                } else {
                  pauseAllAudio();
                  setAudioPlaying(false);
                }
              }}
            />

            {instrumentalPath && (
              <audio
                ref={instAudioRef}
                muted={audioMuted}
                preload="auto"
                src={resolveAudioSrc(instrumentalPath) ?? undefined}
                onLoadedMetadata={(e) => {
                  const inst = e.currentTarget;
                  const orig = audioRef.current;
                  inst.playbackRate = playbackRate;
                  inst.muted = audioMuted;
                  inst.volume = vocalRemoved ? 1 : 0;
                  if (orig) {
                    inst.currentTime = orig.currentTime;
                    if (!orig.paused) {
                      void inst.play().catch(() => {});
                    }
                  }
                  if (pendingVocalSwitchRef.current) {
                    pendingVocalSwitchRef.current = false;
                    setVocalRemoved(true);
                    crossfadeVocalMode(true);
                  }
                }}
              />
            )}

            <button
              type="button"
              className={`${styles.toggleBtn} ${audioPlaying ? styles.toggleBtnActive : ''}`}
              onClick={() => {
                if (!audioRef.current) return;
                if (audioPlaying) {
                  pauseAllAudio();
                } else {
                  void playAllAudio();
                }
              }}
            >
              {audioPlaying ? <Pause size={14} /> : <Play size={14} />}
              {audioPlaying ? 'Pause' : 'Play Audio'}
            </button>

            <button
              type="button"
              className={`${styles.toggleBtn} ${audioMuted ? styles.toggleBtnActive : ''}`}
              onClick={() => setAudioMuted((m) => !m)}
              title={audioMuted ? 'Bunyikan suara audio' : 'Bisukan suara audio (Mute)'}
              aria-label={audioMuted ? 'Unmute audio' : 'Mute audio'}
            >
              {audioMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              {audioMuted ? 'Muted' : 'Mute'}
            </button>

            {(() => {
              const timelineEndSec =
                displayedSong && displayedSong.timeline.length > 0
                  ? displayedSong.timeline[displayedSong.timeline.length - 1].end
                  : 0;
              const effectiveDuration =
                Number.isFinite(audioDuration) && audioDuration > 0
                  ? audioDuration
                  : timelineEndSec;
              const aPct =
                loopA !== null && effectiveDuration > 0
                  ? Math.max(0, Math.min(100, (loopA / effectiveDuration) * 100))
                  : null;
              const bPct =
                loopB !== null && effectiveDuration > 0
                  ? Math.max(0, Math.min(100, (loopB / effectiveDuration) * 100))
                  : null;
              return (
                <>
                  <div className={styles.seekWrap}>
                    {aPct !== null && bPct !== null && bPct > aPct && (
                      <div
                        className={styles.seekLoopHighlight}
                        style={{ left: `${aPct}%`, width: `${bPct - aPct}%` }}
                        aria-hidden="true"
                      />
                    )}
                    {aPct !== null && (
                      <div
                        className={styles.seekMarkerA}
                        style={{ left: `${aPct}%` }}
                        aria-hidden="true"
                      />
                    )}
                    <input
                      type="range"
                      min={0}
                      max={effectiveDuration || 1}
                      step={0.1}
                      value={Math.min(audioTime, effectiveDuration || audioTime)}
                      onChange={(e) => {
                        seekAllAudio(Number(e.target.value));
                      }}
                      aria-label="Posisi audio"
                      style={{ width: '100%', position: 'relative', zIndex: 1 }}
                    />
                  </div>

                  <span className="mono" style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                    {formatTimeSec(audioTime)} / {formatTimeSec(effectiveDuration)}
                  </span>
                </>
              );
            })()}

            <select
              className={styles.toggleBtn}
              value={playbackRate}
              onChange={(e) => setPlaybackRate(Number(e.target.value))}
              aria-label="Kecepatan audio"
            >
              <option value={0.5}>0.5x</option>
              <option value={0.75}>0.75x</option>
              <option value={1}>1.0x</option>
              <option value={1.25}>1.25x</option>
            </select>

            <button
              type="button"
              className={`${styles.toggleBtn} ${vocalRemoved ? styles.toggleBtnActive : ''}`}
              disabled={preparingInstrumental}
              onClick={() => void handleToggleVocalMode()}
              title={
                vocalRemoved
                  ? 'Mode Tanpa Vokal aktif — klik untuk kembali ke audio asli dengan vokal'
                  : instrumentalPath
                    ? 'Crossfade halus ke instrumental (tanpa vokal)'
                    : 'Pisahkan & matikan suara vokal (Demucs) agar bisa sambil bernyanyi'
              }
            >
              {vocalRemoved ? <MicOff size={14} /> : <Mic size={14} />}
              {preparingInstrumental
                ? karaokeNotice ?? 'Memisahkan vokal...'
                : vocalRemoved
                  ? 'Vokal: OFF'
                  : 'Tanpa Vokal'}
            </button>

            <div className={styles.loopCapsule} role="group" aria-label="Kontrol pengulangan">
              <button
                type="button"
                className={`${styles.loopSegBtn} ${songLoop && loopA === null ? styles.loopSegActive : ''}`}
                onClick={() => {
                  if (loopA !== null) {
                    setLoopA(null);
                    setLoopB(null);
                    setSongLoop(true);
                  } else {
                    setSongLoop((v) => !v);
                  }
                }}
                title={
                  songLoop && loopA === null
                    ? 'Loop seluruh lagu aktif — klik untuk mematikan'
                    : 'Ulangi seluruh lagu otomatis dari awal saat selesai'
                }
              >
                <Repeat size={13} />
                {songLoop && loopA === null ? 'Loop: ON' : 'Loop'}
              </button>
              <span className={styles.loopDivider} aria-hidden="true" />
              <button
                type="button"
                className={`${styles.loopSegBtn} ${
                  loopA !== null && loopB !== null
                    ? styles.loopSegActive
                    : loopA !== null
                      ? styles.loopSegPending
                      : ''
                }`}
                onClick={() => {
                  if (loopA === null) {
                    setSongLoop(false);
                    setLoopA(audioTime);
                  } else if (loopB === null) {
                    const nextB = Math.max(loopA + 1, audioTime);
                    setLoopB(nextB);
                    seekAllAudio(loopA);
                  } else {
                    setLoopA(null);
                    setLoopB(null);
                  }
                }}
                title={
                  loopA === null
                    ? 'Klik untuk menandai titik awal (A)'
                    : loopB === null
                      ? 'Titik A ditandai — klik lagi untuk mengunci titik akhir (B) & mulai mengulang'
                      : 'Loop A–B aktif — klik untuk reset'
                }
              >
                {loopA === null ? (
                  'A–B'
                ) : loopB === null ? (
                  `A ${formatTimeSec(loopA)} → B`
                ) : (
                  <>
                    {formatTimeSec(loopA)}–{formatTimeSec(loopB)}
                    <X size={12} />
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.controlGroup}>
            <button
              type="button"
              className={`${styles.toggleBtn} ${autoScrollOn ? styles.toggleBtnActive : ''}`}
              onClick={() => setAutoScrollOn((v) => !v)}
            >
              {autoScrollOn ? <Pause size={14} /> : <Play size={14} />}
              Auto-Scroll
            </button>

            <div className={styles.pillControl}>
              <span>Speed</span>
              <input
                type="range"
                min={1}
                max={10}
                value={scrollSpeed}
                onChange={(e) => setScrollSpeed(Number(e.target.value))}
                aria-label="Kecepatan auto-scroll"
                style={{ width: 80 }}
              />
              <span className="mono">{scrollSpeed}x</span>
            </div>
          </div>
        )}

        <div className={styles.controlGroup}>
          <div className={styles.pillControl}>
            <span>BPM</span>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => setBpm((b) => Math.max(40, b - 2))}
              aria-label="Kurangi BPM"
            >
              -
            </button>
            <span className="mono" style={{ minWidth: 32, textAlign: 'center' }}>
              {Math.round(bpm)}
            </span>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => setBpm((b) => Math.min(240, b + 2))}
              aria-label="Tambah BPM"
            >
              +
            </button>
          </div>

          <button
            type="button"
            className={`${styles.toggleBtn} ${metronomeOn ? styles.toggleBtnActive : ''}`}
            onClick={() => setMetronomeOn((v) => !v)}
          >
            {metronomeOn ? <Pause size={14} /> : <Play size={14} />}
            Metronome
          </button>

          <div className={styles.beatDots} aria-hidden="true">
            {[0, 1, 2, 3].map((beat) => (
              <span
                key={beat}
                className={`${styles.beatDot} ${
                  activeBeat === beat
                    ? beat === 0
                      ? styles.beatDotAccent
                      : styles.beatDotActive
                    : ''
                }`}
              />
            ))}
          </div>
        </div>
      </footer>
    </div>
  );
}
