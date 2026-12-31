import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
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
  MoreHorizontal,
  PanelRight,
  Pause,
  Play,
  Plus,
  Repeat,
  Save,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { playMetronomeClick, strumMidiNotes } from '../audio/webAudioEngine';
import { ChordDiagramSvg } from '../components/ChordDiagramSvg';
import { Badge, Button, EmptyState, SegmentedControl } from '../components/ui';
import { pairLyricsWithTimeline, parseLrc, syncTimedLyricsWithTimeline } from '../domain/lrcSync';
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
import type {
  ChordVoicing,
  KordoraSong,
  LyricsSyncType,
  TimedLyricLine,
  TuningPreset,
  UnisonCredit,
} from '../domain/types';
import { resolveAudioSrc, type LyricsFetchResult } from '../lib/kordoraApi';
import styles from './SongStudioView.module.css';

function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const CJK_HANGUL_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/;

function lyricLineText(tokens: readonly { lyric: string }[]): string {
  return tokens.map((token) => token.lyric).join('').trim();
}

function charMoraWeight(ch: string): number {
  if (/[\s、。・….,!?「」『』"'()-]/.test(ch)) return 0.25;
  if (/[ぁぃぅぇぉゃゅょっゎァィゥェォャュョッヮー]/.test(ch)) return 0.5;
  if (/[\u4e00-\u9faf\u3400-\u4dbf]/.test(ch)) return 2.0;
  if (/[\u3040-\u30ff]/.test(ch)) return 1.0;
  return 0.7;
}

function splitRomanizationAcrossTokens(
  romanization: string | undefined,
  tokens: readonly { lyric: string }[],
): string[] {
  if (!romanization || tokens.length === 0) return tokens.map(() => '');
  const trimmed = romanization.trim();
  if (!trimmed) return tokens.map(() => '');
  if (tokens.length === 1) return [trimmed];

  const weights = tokens.map((t) => {
    const chars = Array.from(t.lyric);
    if (chars.length === 0) return 0;
    return chars.reduce((sum, ch) => sum + charMoraWeight(ch), 0);
  });
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  if (totalWeight <= 0) {
    return tokens.map((_, idx) => (idx === 0 ? trimmed : ''));
  }

  const romaChars = Array.from(trimmed);
  const totalLen = romaChars.length;
  const out: string[] = [];
  let cursor = 0;
  let accWeight = 0;

  let lastNonEmpty = tokens.length - 1;
  while (lastNonEmpty > 0 && weights[lastNonEmpty] === 0) lastNonEmpty--;

  for (let i = 0; i < tokens.length; i++) {
    if (weights[i] === 0) {
      out.push('');
      continue;
    }
    if (i === lastNonEmpty) {
      out.push(romaChars.slice(cursor).join('').trim());
      cursor = totalLen;
      continue;
    }
    accWeight += weights[i];
    const target = Math.min(totalLen, Math.max(cursor, Math.round((accWeight / totalWeight) * totalLen)));
    let cut = target;
    for (const d of [0, -1, 1, -2, 2]) {
      const idx = target + d;
      if (idx > cursor && idx < totalLen && romaChars[idx] === ' ') {
        cut = idx + 1;
        break;
      }
    }
    out.push(romaChars.slice(cursor, cut).join('').trim());
    cursor = cut;
  }
  return out;
}

function finiteNum(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

interface SweepSpan {
  start: number;
  end: number;
}

interface RomanizeTarget {
  secIdx: number;
  lineIdx: number;
  text: string;
}

function lineNeedsRomanization(
  text: string,
  existing: string | null | undefined,
  known: ReadonlyMap<string, string>,
): boolean {
  const trimmed = text.trim();
  if (!trimmed || !CJK_HANGUL_RE.test(trimmed)) return false;
  if (existing?.trim()) return false;
  return !known.has(trimmed);
}

function collectRomanizeTargets(
  sections: readonly {
    instrumental?: boolean;
    lines: readonly { tokens: readonly { lyric: string }[]; romanization?: string | null }[];
  }[],
  known: ReadonlyMap<string, string>,
): RomanizeTarget[] {
  const targets: RomanizeTarget[] = [];
  sections.forEach((section, secIdx) => {
    if (section.instrumental) return;
    section.lines.forEach((line, lineIdx) => {
      const text = lyricLineText(line.tokens);
      if (!lineNeedsRomanization(text, line.romanization, known)) return;
      targets.push({ secIdx, lineIdx, text });
    });
  });
  return targets;
}

function mergeRomanizationByText<
  T extends {
    instrumental?: boolean;
    lines: { tokens: { lyric: string }[]; romanization?: string }[];
  },
>(sections: T[], overlay: Readonly<Record<string, string>>): T[] {
  return sections.map((section) => {
    if (section.instrumental) return section;
    let changed = false;
    const lines = section.lines.map((line) => {
      const text = lyricLineText(line.tokens);
      const value = overlay[text];
      if (!value || line.romanization?.trim()) return line;
      changed = true;
      return { ...line, romanization: value };
    });
    return changed ? { ...section, lines } : section;
  });
}

function estimateLyricDurSec(text: string): number {
  const chars = Array.from(text.replace(/\s+/g, '')).length;
  return Math.min(10.5, Math.max(1.6, Math.max(1, chars) * 0.22));
}

function resolveLineWindow(
  line: { start?: number; tokens: readonly { lyric: string; start?: number; end?: number }[] },
  nextStart?: number,
): SweepSpan | null {
  const tokenStarts = line.tokens.map((token) => token.start).filter(finiteNum);
  const tokenEnds = line.tokens.map((token) => token.end).filter(finiteNum);
  const start = finiteNum(line.start)
    ? line.start
    : tokenStarts.length > 0
      ? Math.min(...tokenStarts)
      : undefined;
  if (start === undefined) return null;

  const text = line.tokens.map((token) => token.lyric).join('');
  const vocalEnd = start + estimateLyricDurSec(text);
  const nextCap = nextStart !== undefined && nextStart > start + 0.08 ? nextStart : undefined;
  const explicitEnd = tokenEnds.length > 0 ? Math.max(...tokenEnds) : undefined;
  let end: number;
  if (explicitEnd !== undefined && explicitEnd > start + 0.02) {
    end = explicitEnd;
  } else if (nextCap !== undefined && nextCap - start <= 12) {
    end = nextCap;
  } else {
    end = vocalEnd;
  }
  if (nextCap !== undefined && nextCap < end) end = nextCap;
  return { start, end: Math.max(start + 0.05, end) };
}

function resolveTokenSweepSpans(
  tokens: readonly { lyric: string; start?: number; end?: number }[],
  window: SweepSpan,
): SweepSpan[] {
  const weights = tokens.map((token) => token.lyric.replace(/\s+/g, '').length);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const span = Math.max(0.05, window.end - window.start);
  const count = Math.max(1, tokens.length);
  let consumed = 0;
  const interpolated = tokens.map((_, index) => {
    const weight = total > 0 ? weights[index] : 1;
    const start =
      window.start + span * (total > 0 ? consumed / total : index / count);
    consumed += weight;
    const end =
      index === tokens.length - 1
        ? window.end
        : window.start + span * (total > 0 ? consumed / total : (index + 1) / count);
    return { start, end: Math.max(start + 0.001, end) };
  });

  return tokens.map((token, index) => {
    if (finiteNum(token.start) && finiteNum(token.end) && token.end > token.start) {
      return { start: token.start, end: token.end };
    }
    if (finiteNum(token.start)) {
      return { start: token.start, end: Math.max(token.start + 0.05, interpolated[index].end) };
    }
    return interpolated[index];
  });
}

function tokenSweepPct(timeSec: number, span: SweepSpan): number {
  if (!Number.isFinite(timeSec) || span.end <= span.start) return 0;
  if (timeSec >= span.end) return 100;
  if (timeSec <= span.start) return 0;
  return ((timeSec - span.start) / (span.end - span.start)) * 100;
}

function applyKaraokeSweep(root: HTMLElement | null, timeSec: number): void {
  if (!root) return;
  const nodes = root.querySelectorAll<HTMLElement>('[data-karaoke-sweep]');
  nodes.forEach((node) => {
    const start = Number(node.dataset.sweepStart);
    const end = Number(node.dataset.sweepEnd);
    const pct = tokenSweepPct(timeSec, { start, end });
    node.style.setProperty('--sweep', `${pct.toFixed(2)}%`);
  });
}

const ROMANIZE_DICT_ERROR =
  'Could not romanize these lyrics offline. Kana and Hangul work without a download; kanji needs the UniDic dictionary in Settings.';

function asLyricsSyncType(value: string | null | undefined): LyricsSyncType | undefined {
  if (value === 'word' || value === 'line' || value === 'plain') return value;
  return undefined;
}

function lyricsProviderLabel(source: string): string {
  switch (source) {
    case 'unison':
      return 'Unison';
    case 'netease':
      return 'NetEase';
    case 'qq_music':
      return 'QQ Music';
    case 'lrclib':
      return 'LRCLIB';
    default: {
      const cleaned = source.replace(/[_-]+/g, ' ').trim();
      return cleaned ? cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase()) : 'Unknown';
    }
  }
}

function lyricsSyncLabel(
  syncType: string | null | undefined,
  hasSyncedLrc: boolean,
): 'Word' | 'Line' | 'Plain' {
  const known = asLyricsSyncType(syncType);
  if (known === 'word') return 'Word';
  if (known === 'line') return 'Line';
  if (known === 'plain') return 'Plain';
  return hasSyncedLrc ? 'Line' : 'Plain';
}

function resolveLyricsSyncType(
  explicit: string | null | undefined,
  timedLines: readonly TimedLyricLine[],
  syncedLrc: string | null,
): LyricsSyncType {
  return (
    asLyricsSyncType(explicit) ??
    (timedLines.some((line) => line.parts?.some((part) => part.durMs > 0))
      ? 'word'
      : timedLines.length > 0 || Boolean(syncedLrc?.trim())
        ? 'line'
        : 'plain')
  );
}

interface LyricsApplyPayload {
  syncedLrc?: string | null;
  plainLyrics?: string | null;
  source?: string;
  syncType?: string;
  timedLines?: TimedLyricLine[];
  unisonCredit?: UnisonCredit | null;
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
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [openMenu, setOpenMenu] = useState<'ai' | 'project' | null>(null);
  const menuGroupRef = useRef<HTMLDivElement | null>(null);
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
  const [showRomanization, setShowRomanization] = useState(true);
  const [romanizing, setRomanizing] = useState(false);
  const [exactTokenRoma, setExactTokenRoma] = useState<Map<string, string[]>>(() => new Map());
  const [localRomanization, setLocalRomanization] = useState<Record<string, string>>({});
  const autoRomanizedSongIdRef = useRef<string | null>(null);
  const viewedSongIdRef = useRef(songId);
  viewedSongIdRef.current = songId;
  const romanizeLockRef = useRef(false);
  const generateRomanizationRef = useRef<(options?: { quiet?: boolean }) => Promise<void>>(
    async () => {},
  );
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
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuGroupRef.current && !menuGroupRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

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
    setLocalRomanization({});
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
        applyKaraokeSweep(sheetRef.current, t);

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
    const timedLyrics = transposed.meta.timedLyrics;
    if (timedLyrics && timedLyrics.length > 0) {
      return {
        ...transposed,
        sections: syncTimedLyricsWithTimeline(timedLyrics, transposed.timeline, lyricOffsetMs),
      };
    }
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

  const knownRomanization = useMemo(() => {
    const map = new Map<string, string>();
    const put = (text: string, value?: string | null) => {
      const key = text.trim();
      const rom = value?.trim();
      if (key && rom) map.set(key, rom);
    };
    if (song) {
      for (const line of song.meta.timedLyrics ?? []) {
        if (!line.instrumental) put(line.text, line.romanization);
      }
      for (const section of song.sections ?? []) {
        if (section.instrumental) continue;
        for (const line of section.lines) put(lyricLineText(line.tokens), line.romanization);
      }
    }
    for (const [text, rom] of Object.entries(localRomanization)) put(text, rom);
    return map;
  }, [song, localRomanization]);

  const needsOfflineRomanization = useMemo(() => {
    if (!song) return false;
    const timed = song.meta.timedLyrics?.filter((line) => !line.instrumental && line.text.trim()) ?? [];
    if (timed.length > 0) {
      return timed.some((line) => lineNeedsRomanization(line.text, line.romanization, knownRomanization));
    }
    if (collectRomanizeTargets(song.sections ?? [], knownRomanization).length > 0) return true;
    if (!displayedSong) return false;
    return collectRomanizeTargets(displayedSong.sections, knownRomanization).length > 0;
  }, [song, displayedSong, knownRomanization]);

  useEffect(() => {
    if (!songId || !showRomanization || !needsOfflineRomanization || romanizing) return;
    if (autoRomanizedSongIdRef.current === songId) return;
    if (romanizeLockRef.current) return;
    autoRomanizedSongIdRef.current = songId;
    void generateRomanizationRef.current({ quiet: true });
  }, [songId, showRomanization, needsOfflineRomanization, romanizing]);

  useEffect(() => {
    if (!showRomanization || !displayedSong) {
      setExactTokenRoma(new Map());
      return;
    }
    const keys: string[] = [];
    const batch: string[][] = [];
    displayedSong.sections.forEach((section, secIdx) => {
      if (section.instrumental) return;
      section.lines.forEach((line, lineIdx) => {
        const text = lyricLineText(line.tokens);
        if (!CJK_HANGUL_RE.test(text)) return;
        keys.push(`${secIdx}:${lineIdx}`);
        batch.push(line.tokens.map((t) => t.lyric));
      });
    });
    if (batch.length === 0) {
      setExactTokenRoma(new Map());
      return;
    }
    let cancelled = false;
    void kordoraApi
      .romanizeTokenLines(batch)
      .then((results) => {
        if (cancelled) return;
        const next = new Map<string, string[]>();
        keys.forEach((key, idx) => {
          const row = results[idx];
          if (row && row.some((s) => s.length > 0)) {
            next.set(key, row);
          }
        });
        setExactTokenRoma(next);
      })
      .catch(() => {
        if (!cancelled) setExactTokenRoma(new Map());
      });
    return () => {
      cancelled = true;
    };
  }, [showRomanization, displayedSong]);

  const lyricWindowByKey = useMemo(() => {
    const map = new Map<string, SweepSpan>();
    if (!displayedSong) return map;
    const rows: Array<{ key: string; line: (typeof displayedSong.sections)[number]['lines'][number] }> = [];
    displayedSong.sections.forEach((section, secIdx) => {
      if (section.instrumental) return;
      section.lines.forEach((line, lineIdx) => {
        rows.push({ key: `${secIdx}:${lineIdx}`, line });
      });
    });
    rows.forEach((row, index) => {
      let nextStart: number | undefined;
      for (let next = index + 1; next < rows.length; next++) {
        const candidate = rows[next].line;
        const start = finiteNum(candidate.start)
          ? candidate.start
          : candidate.tokens.map((token) => token.start).find(finiteNum);
        if (start !== undefined) {
          nextStart = start;
          break;
        }
      }
      const window = resolveLineWindow(row.line, nextStart);
      if (window) map.set(row.key, window);
    });
    return map;
  }, [displayedSong]);

  const activeLineIdx = useMemo(() => {
    let best: { key: string; start: number } | null = null;
    for (const [key, window] of lyricWindowByKey) {
      if (audioTime < window.start || audioTime >= window.end) continue;
      if (!best || window.start >= best.start) best = { key, start: window.start };
    }
    return best?.key ?? null;
  }, [lyricWindowByKey, audioTime]);

  useEffect(() => {
    if (audioPlaying) return;
    applyKaraokeSweep(sheetRef.current, audioTime);
  }, [audioPlaying, audioTime, activeLineIdx, viewLayout]);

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

  const soundingKey = song ? transposeChordSymbol(song.meta.defaultKey, transpose) : 'C';
  const beginnerCapo = useMemo(
    () => (song ? recommendBeginnerCapo(soundingKey) : null),
    [song, soundingKey],
  );

  if (!song || !songId || !displayedSong) {
    return (
      <div style={{ padding: 48, maxWidth: 540, margin: '0 auto' }}>
        <EmptyState
          icon={<AudioWaveform size={22} />}
          title="No Song Selected"
          description="Choose a song from your Library or import an audio track to open it in Song Studio."
          action={
            <Button variant="primary" size="md" onClick={onGoToLibrary}>
              Browse Library
            </Button>
          }
        />
      </div>
    );
  }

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
    if (!focusMode) {
      setInspectorOpen(true);
    }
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

  const applyLyricsToSong = async (payload: LyricsApplyPayload) => {
    if (!song) return;
    const syncedLrc = payload.syncedLrc?.trim() ? payload.syncedLrc : null;
    const plainLyrics = payload.plainLyrics ?? null;
    const timedLines = payload.timedLines ?? [];
    const syncType = resolveLyricsSyncType(payload.syncType, timedLines, syncedLrc);
    const lyricsMeta = {
      lyricsSource: payload.source || undefined,
      lyricsSyncType: syncType,
      timedLyrics: timedLines.length > 0 ? timedLines : undefined,
      unisonCredit: payload.unisonCredit?.videoId ? payload.unisonCredit : undefined,
    };

    if (timedLines.length > 0) {
      await onSaveSongEdit(songId, {
        ...song,
        meta: {
          ...song.meta,
          syncedLrc: syncedLrc ?? undefined,
          lyricOffsetMs,
          ...lyricsMeta,
        },
        sections: syncTimedLyricsWithTimeline(timedLines, song.timeline, lyricOffsetMs),
      });
      setViewLayout('sheet');
      return;
    }

    if (syncedLrc) {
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
            ...lyricsMeta,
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
        meta: {
          ...song.meta,
          syncedLrc: undefined,
          ...lyricsMeta,
          lyricsSyncType: 'plain' as const,
          timedLyrics: undefined,
        },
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
      await applyLyricsToSong({
        syncedLrc: res.syncedLrc,
        source: 'whisper',
        syncType: 'line',
      });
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
        setEasyNotice(`Easy Chords active: ${parts.join(' · ')}.`);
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

  const handleGenerateRomanization = async (options?: { quiet?: boolean }) => {
    if (romanizeLockRef.current) return;
    const requestSongId = songId;
    romanizeLockRef.current = true;
    setRomanizing(true);
    const quiet = options?.quiet === true;
    if (!quiet) setAnalyzeError(null);
    const reportError = (message: string) => {
      if (!quiet) setAnalyzeError(message);
    };
    const stillViewing = () => viewedSongIdRef.current === requestSongId;
    const rememberRomanization = (overlay: Record<string, string>) => {
      if (!stillViewing()) return;
      setLocalRomanization((prev) => ({ ...prev, ...overlay }));
    };
    const forgetRomanization = (overlay: Record<string, string>) => {
      if (!stillViewing()) return;
      setLocalRomanization((prev) => {
        const next = { ...prev };
        for (const key of Object.keys(overlay)) delete next[key];
        return next;
      });
    };
    try {
      const timed = song.meta.timedLyrics;
      if (timed && timed.length > 0) {
        const indexes: number[] = [];
        const texts: string[] = [];
        timed.forEach((line, idx) => {
          if (line.instrumental || !line.text.trim()) return;
          if (!lineNeedsRomanization(line.text, line.romanization, knownRomanization)) return;
          indexes.push(idx);
          texts.push(line.text);
        });
        if (texts.length === 0) return;
        const romanized = await kordoraApi.romanizeLyricLines(texts);
        const overlay: Record<string, string> = {};
        const nextTimed = timed.map((line, idx) => {
          const hit = indexes.indexOf(idx);
          if (hit < 0) return line;
          const value = romanized[hit]?.trim();
          if (!value) return line;
          overlay[line.text.trim()] = value;
          return { ...line, romanization: value };
        });
        const filled = Object.keys(overlay).length;
        if (filled === 0) {
          reportError(ROMANIZE_DICT_ERROR);
          return;
        }
        if (!stillViewing()) return;
        rememberRomanization(overlay);
        try {
          await onSaveSongEdit(requestSongId, {
            ...song,
            meta: { ...song.meta, timedLyrics: nextTimed },
            sections: syncTimedLyricsWithTimeline(nextTimed, song.timeline, lyricOffsetMs),
          });
        } catch (err) {
          forgetRomanization(overlay);
          throw err;
        }
        if (!quiet && stillViewing()) {
          setShowRomanization(true);
          setExportNotice(`Romanization added to ${filled} line${filled === 1 ? '' : 's'}.`);
        }
        return;
      }

      const storedSections = song.sections ?? [];
      const storedTargets = collectRomanizeTargets(storedSections, knownRomanization);
      const displayedTargets = collectRomanizeTargets(displayedSong.sections, knownRomanization);
      const targets = storedTargets.length > 0 ? storedTargets : displayedTargets;
      if (targets.length === 0) return;
      const romanized = await kordoraApi.romanizeLyricLines(targets.map((target) => target.text));
      const overlay: Record<string, string> = {};
      targets.forEach((target, idx) => {
        const value = romanized[idx]?.trim();
        if (value) overlay[target.text] = value;
      });
      const filled = Object.keys(overlay).length;
      if (filled === 0) {
        reportError(ROMANIZE_DICT_ERROR);
        return;
      }
      if (!stillViewing()) return;
      rememberRomanization(overlay);
      const sections =
        storedTargets.length > 0
          ? storedSections.map((section, secIdx) => ({
              ...section,
              lines: section.lines.map((line, lineIdx) => {
                const hit = targets.findIndex(
                  (target) => target.secIdx === secIdx && target.lineIdx === lineIdx,
                );
                if (hit < 0) return line;
                const value = romanized[hit]?.trim();
                return value ? { ...line, romanization: value } : line;
              }),
            }))
          : mergeRomanizationByText(storedSections, overlay);
      const sectionsChanged = sections.some((section, idx) => section !== storedSections[idx]);
      if (sectionsChanged) {
        try {
          await onSaveSongEdit(requestSongId, { ...song, sections });
        } catch (err) {
          forgetRomanization(overlay);
          throw err;
        }
      }
      if (!quiet && stillViewing()) {
        setShowRomanization(true);
        setExportNotice(`Romanization added to ${filled} line${filled === 1 ? '' : 's'}.`);
      }
    } catch (err) {
      reportError(formatFriendlyError(err));
    } finally {
      romanizeLockRef.current = false;
      setRomanizing(false);
    }
  };
  generateRomanizationRef.current = handleGenerateRomanization;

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
      <header className={styles.studioTopbar}>
        <div className={styles.topbarLeft}>
          <Button
            variant="ghost"
            size="sm"
            onClick={onGoToLibrary}
            aria-label="Back to Library"
            title="Back to Library"
          >
            <ArrowLeft size={15} />
          </Button>
          <div className={styles.topbarSongMeta}>
            <span className={styles.topbarSongTitle}>{displayedSong.meta.title}</span>
            <span className={styles.topbarSongSub}>
              {displayedSong.meta.artist || 'Unknown Artist'} ·{' '}
              <span className="mono">
                Sounding Key: {soundingKey}
                {capo > 0 ? ` (Capo ${capo} → ${displayedSong.meta.defaultKey})` : ''}
              </span>{' '}
              · <span className="mono">{Math.round(bpm)} BPM</span>
            </span>
          </div>
        </div>

        <div className={styles.topbarCenter}>
          {displayedSong.timeline.length > 0 && !editMode && (
            <SegmentedControl
              ariaLabel="Studio layout mode"
              value={viewLayout}
              onChange={setViewLayout}
              options={[
                { id: 'sheet', label: 'Lyrics' },
                { id: 'timeline', label: `Timeline (${displayedSong.timeline.length})` },
              ]}
            />
          )}

          <button
            type="button"
            className={`${styles.toggleBtn} ${showDiagrams ? styles.toggleBtnActive : ''}`}
            onClick={() => setShowDiagrams((v) => !v)}
            title="Show inline guitar chord diagrams"
          >
            <Grid size={13} />
            Diagrams
          </button>

          <button
            type="button"
            className={`${styles.toggleBtn} ${easyMode ? styles.toggleBtnActive : ''}`}
            onClick={handleToggleEasyMode}
            title="Simplify complex chords and enable beginner Auto-Capo when helpful"
          >
            Easy Chords
          </button>

          <button
            type="button"
            className={`${styles.toggleBtn} ${chordsOnly ? styles.toggleBtnActive : ''}`}
            onClick={() => setChordsOnly((v) => !v)}
            title={chordsOnly ? 'Show chords and lyrics' : 'Show chords only'}
          >
            <Eye size={13} />
            {chordsOnly ? 'Chords Only' : 'Lyrics + Chords'}
          </button>

          <button
            type="button"
            className={`${styles.toggleBtn} ${showRomanization ? styles.toggleBtnActive : ''}`}
            onClick={() => {
              const turningOn = !showRomanization;
              setShowRomanization(turningOn);
              if (turningOn && needsOfflineRomanization) {
                void handleGenerateRomanization();
              }
            }}
            aria-pressed={showRomanization}
            title="Show romanization under each lyric line"
          >
            <Languages size={13} />
            Romanization
          </button>
        </div>

        <div className={styles.topbarRight} ref={menuGroupRef}>
          {(Boolean(song.meta.audioPath && onAnalyzeAudio) || Boolean(onFetchLyrics)) && (
            <div className={styles.menuWrap}>
              <button
                type="button"
                className={`${styles.toggleBtn} ${openMenu === 'ai' || analyzing || fetchingLyrics ? styles.toggleBtnActive : ''}`}
                onClick={() => setOpenMenu((m) => (m === 'ai' ? null : 'ai'))}
                aria-expanded={openMenu === 'ai'}
              >
                <Sparkles size={13} />
                {analyzing
                  ? analyzingMode === 'demucs'
                    ? `Demucs ${analysisProgress?.percent ?? 0}%`
                    : `Analyzing ${analysisProgress?.percent ?? 0}%`
                  : fetchingLyrics
                    ? 'Fetching Lyrics...'
                    : 'AI Tools'}
                <ChevronDown size={12} />
              </button>

              {openMenu === 'ai' && (
                <div className={styles.menuPopover} role="menu" aria-label="AI Tools">
                  {song.meta.audioPath && onAnalyzeAudio && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.menuItem}
                        disabled={analyzing}
                        onClick={() => {
                          setOpenMenu(null);
                          handleRequestAnalysis('fast');
                        }}
                      >
                        <span className={styles.menuItemLeft}>
                          <AudioWaveform size={14} />
                          Detect Chords (Fast)
                        </span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.menuItem}
                        disabled={analyzing}
                        onClick={() => {
                          setOpenMenu(null);
                          handleRequestAnalysis('demucs');
                        }}
                      >
                        <span className={styles.menuItemLeft}>
                          <Layers size={14} />
                          Stem-Split Detect (Demucs)
                        </span>
                      </button>
                    </>
                  )}
                  {onFetchLyrics && (
                    <>
                      {song.meta.audioPath && onAnalyzeAudio && <div className={styles.menuDivider} />}
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.menuItem}
                        disabled={fetchingLyrics}
                        onClick={async () => {
                          setOpenMenu(null);
                          setAnalyzeError(null);
                          setFetchingLyrics(true);
                          try {
                            const res = await onFetchLyrics(songId);
                            await applyLyricsToSong({
                              syncedLrc: res.syncedLrc,
                              plainLyrics: res.plainLyrics,
                              source: res.source,
                              syncType: res.syncType,
                              timedLines: res.timedLines,
                              unisonCredit: res.unisonCredit,
                            });
                          } catch (err) {
                            setAnalyzeError(formatFriendlyError(err));
                          } finally {
                            setFetchingLyrics(false);
                          }
                        }}
                      >
                        <span className={styles.menuItemLeft}>
                          <Languages size={14} />
                          Auto-Fetch Lyrics
                        </span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.menuItem}
                        onClick={() => {
                          setOpenMenu(null);
                          openLyricsPickerModal();
                        }}
                      >
                        <span className={styles.menuItemLeft}>
                          <Search size={14} />
                          Search / Paste Lyrics
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <div className={styles.menuWrap}>
            <button
              type="button"
              className={`${styles.toggleBtn} ${openMenu === 'project' || editMode ? styles.toggleBtnActive : ''}`}
              onClick={() => setOpenMenu((m) => (m === 'project' ? null : 'project'))}
              aria-expanded={openMenu === 'project'}
              title="Edit & Export options"
            >
              <MoreHorizontal size={14} />
              Project
            </button>

            {openMenu === 'project' && (
              <div className={styles.menuPopover} role="menu" aria-label="Project actions">
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  onClick={() => {
                    setOpenMenu(null);
                    if (!editMode) {
                      setDraftChordPro(
                        songToChordPro(buildDisplayedExportSong(), { tuning, easyMode }),
                      );
                    }
                    setEditMode((v) => !v);
                  }}
                >
                  <span className={styles.menuItemLeft}>
                    <Edit3 size={14} />
                    {editMode ? 'Exit ChordPro Editor' : 'Edit ChordPro Source'}
                  </span>
                </button>
                <div className={styles.menuDivider} />
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  onClick={() => {
                    setOpenMenu(null);
                    void handleExportProjectJson();
                  }}
                >
                  <span className={styles.menuItemLeft}>
                    <Save size={14} />
                    Save Project (.kordora.json)
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  onClick={() => {
                    setOpenMenu(null);
                    void handleExportChordPro();
                  }}
                >
                  <span className={styles.menuItemLeft}>
                    <Download size={14} />
                    Export ChordPro (.cho)
                  </span>
                </button>
              </div>
            )}
          </div>

          {!focusMode && (
            <button
              type="button"
              className={`${styles.toggleBtn} ${inspectorOpen ? styles.toggleBtnActive : ''}`}
              onClick={() => setInspectorOpen((v) => !v)}
              title="Toggle Right Inspector Drawer (Capo, Transpose, Chord Diagram)"
              aria-label="Toggle Inspector"
            >
              <PanelRight size={14} />
              Inspector
            </button>
          )}

          <button
            type="button"
            className={`${styles.toggleBtn} ${focusMode ? styles.toggleBtnActive : ''}`}
            onClick={onToggleFocusMode}
            title="Focus Mode (hide sidebar & inspector)"
          >
            {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            {focusMode ? 'Exit Focus' : 'Focus'}
          </button>
        </div>
      </header>

      <div className={styles.studioBody}>
        <div className={styles.studioCenter}>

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
                  {isNextReady ? 'Get Ready' : 'Next'}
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
                    <span className={styles.hudLabel}>Up Next</span>
                    <span className="mono" style={{ fontSize: 13, color: 'var(--c-muted)' }}>
                      {formatShownChord(afterNextEvt.chord)}
                    </span>
                  </div>
                </>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="mono" style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                {Math.round(bpm)} BPM · {formatTimeSec(audioTime)}
              </span>
              <button
                type="button"
                className={`${styles.toggleBtn} ${autoFollow ? styles.toggleBtnActive : ''}`}
                style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                onClick={() => setAutoFollow((v) => !v)}
              >
                Auto-Follow: {autoFollow ? 'ON' : 'OFF'}
              </button>
            </div>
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
          {(song.meta.unisonCredit?.videoId || needsOfflineRomanization) && !editMode && (
            <div className={styles.lyricMetaRow}>
              {song.meta.unisonCredit?.videoId ? (
                <p className={styles.unisonCredit}>
                  <button
                    type="button"
                    className={styles.unisonLink}
                    onClick={() => {
                      const videoId = song.meta.unisonCredit?.videoId;
                      if (!videoId) return;
                      void kordoraApi.openExternalUrl(
                        `https://unison.betterlyrics.org/song/${encodeURIComponent(videoId)}`,
                      );
                    }}
                  >
                    Lyrics via Unison
                  </button>
                  {song.meta.unisonCredit?.submitterKeyId ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        className={styles.unisonLink}
                        onClick={() => {
                          const keyId = song.meta.unisonCredit?.submitterKeyId;
                          if (!keyId) return;
                          void kordoraApi.openExternalUrl(
                            `https://unison.betterlyrics.org/user/${encodeURIComponent(keyId)}`,
                          );
                        }}
                      >
                        {song.meta.unisonCredit?.submitterName?.trim() || 'Curator'}
                      </button>
                    </>
                  ) : song.meta.unisonCredit?.submitterName?.trim() ? (
                    <span>· {song.meta.unisonCredit?.submitterName.trim()}</span>
                  ) : null}
                </p>
              ) : (
                <span />
              )}
              {needsOfflineRomanization && (
                <button
                  type="button"
                  className={styles.toggleBtn}
                  disabled={romanizing}
                  onClick={() => void handleGenerateRomanization()}
                  title="Generate offline romanization for CJK and Hangul lyrics"
                >
                  <Languages size={13} />
                  {romanizing ? 'Romanizing...' : 'Romanize'}
                </button>
              )}
            </div>
          )}

          {displayedSong.sections.length > 1 && viewLayout === 'sheet' && !editMode && (
            <div className={styles.sectionNav} aria-label="Jump to section">
              {displayedSong.sections.map((sec, sIdx) => (
                <button
                  key={`${sec.name}-${sIdx}`}
                  type="button"
                  className={styles.sectionPill}
                  onClick={() => {
                    const target = canvasRef.current?.querySelector(`[data-section-idx="${sIdx}"]`);
                    if (target && typeof target.scrollIntoView === 'function') {
                      cancelAndCommitScrollGlide();
                      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                  }}
                >
                  {sec.name}
                </button>
              ))}
            </div>
          )}

          {usedChords.length > 0 && !editMode && (
            <section>
              <div className={styles.usedHeader}>
                <span className={styles.sectionTitle}>
                  Chords Used ({usedChords.length})
                </span>
                <button
                  type="button"
                  className={styles.toggleBtn}
                  style={{ height: 26, fontSize: 11 }}
                  onClick={() => setShowUsedStrip((v) => !v)}
                >
                  {showUsedStrip ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  {showUsedStrip ? 'Hide' : 'Show'}
                </button>
              </div>
              {showUsedStrip && (
                <div className={styles.usedGrid} aria-label="Chords used in song">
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
                Turn Off Easy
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
                This song already has <strong>{song.timeline.length} chord segments</strong>. Overwrite with re-detection ({pendingReanalyzeMode === 'demucs' ? 'Demucs Stem-Split' : 'Fast Mode'})?
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${styles.toggleBtnActive}`}
                  style={{ height: 28, fontSize: 12 }}
                  onClick={() => void runAudioAnalysisNow(pendingReanalyzeMode)}
                >
                  Overwrite &amp; Detect
                </button>
                <button
                  type="button"
                  className={styles.toggleBtn}
                  style={{ height: 28, fontSize: 12 }}
                  onClick={() => setPendingReanalyzeMode(null)}
                >
                  Cancel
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
                <span>{analysisProgress?.message || 'Analyzing audio...'}</span>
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
                  Open Settings
                </button>
              )}
            </div>
          )}

          {analyzeError && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>
                {analyzeError}
              </p>
              {onGoToSettings && (analyzeError.includes('Pengaturan') || analyzeError.includes('Settings')) && (
                <button
                  type="button"
                  className={styles.toggleBtn}
                  onClick={onGoToSettings}
                >
                  Open Settings → Download Model
                </button>
              )}
            </div>
          )}

          {displayedSong.timeline.length > 0 && viewLayout === 'timeline' && !editMode && (
            <section className={styles.sectionBlock}>
              <span className={styles.sectionTitle}>
                Audio-Synced Chord Timeline ({displayedSong.timeline.length} segments) — Click to Seek &amp; Inspect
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
              <section
                key={`${section.name}-${secIdx}`}
                data-section-idx={secIdx}
                className={styles.sectionBlock}
              >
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
                    const lineKey = `${secIdx}:${lineIdx}`;
                    const sweepWindow = lyricWindowByKey.get(lineKey);
                    const karaokeFollow = audioPlaying || audioTime > 0.05;
                    const isSweepLine =
                      karaokeFollow && !chordsOnly && activeLineIdx === lineKey && Boolean(sweepWindow);
                    const lineActive = isSweepLine || line.tokens.some((t) => isTokenActive(t));
                    const lineText = lyricLineText(line.tokens);
                    const romanization = line.romanization?.trim() || knownRomanization.get(lineText);
                    const tokenSpans =
                      isSweepLine && sweepWindow ? resolveTokenSweepSpans(line.tokens, sweepWindow) : null;
                    const tokenRomaList =
                      showRomanization && !chordsOnly
                        ? (exactTokenRoma.get(lineKey) ??
                            (romanization
                              ? splitRomanizationAcrossTokens(romanization, line.tokens)
                              : null))
                        : null;
                    return (
                      <div
                        key={lineIdx}
                        className={`${styles.lyricLine} ${lineActive ? styles.lyricLineActive : ''}`}
                      >
                        <div className={styles.lyricTokens}>
                          {line.tokens.map((tok, tokIdx) => {
                            const shown = tok.chord ? formatShownChord(tok.chord) : undefined;
                            if (chordsOnly && !shown) return null;
                            const tokActive = isTokenActive(tok);
                            const tokNext = isNextReady && isTokenNext(tok.start);
                            const tokTiming = tokActive ? getTokenTiming(tok) : null;
                            const sweepSpan = tokenSpans?.[tokIdx];
                            const sweepStyle =
                              sweepSpan && !audioPlaying
                                ? ({
                                    '--sweep': `${tokenSweepPct(audioTime, sweepSpan).toFixed(2)}%`,
                                  } as CSSProperties)
                                : undefined;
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
                                  <span
                                    className={
                                      sweepSpan
                                        ? `${styles.lyricText} ${styles.karaokeText} ${styles.karaokeActive}`
                                        : styles.lyricText
                                    }
                                    style={sweepStyle}
                                    data-karaoke-sweep={sweepSpan ? '1' : undefined}
                                    data-sweep-start={sweepSpan ? sweepSpan.start : undefined}
                                    data-sweep-end={sweepSpan ? sweepSpan.end : undefined}
                                  >
                                    {tok.lyric}
                                  </span>
                                )}
                                {tokenRomaList && tokenRomaList[tokIdx] && (
                                  <span
                                    className={
                                      sweepSpan
                                        ? `${styles.romanizationToken} ${styles.karaokeActive}`
                                        : styles.romanizationToken
                                    }
                                    style={sweepStyle}
                                    data-karaoke-sweep={sweepSpan ? '1' : undefined}
                                    data-sweep-start={sweepSpan ? sweepSpan.start : undefined}
                                    data-sweep-end={sweepSpan ? sweepSpan.end : undefined}
                                  >
                                    {tokenRomaList[tokIdx]}
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </section>
            ))
          )}
        </div>
      </div>
      </div>

      {!focusMode && inspectorOpen && (
        <aside className={styles.inspectorDrawer} aria-label="Studio Inspector">
          <div className={styles.inspectorCard}>
            <div className={styles.inspectorHeader}>
              <span className={styles.inspectorTitle}>Key &amp; Capo</span>
              <Badge mono>{soundingKey}</Badge>
            </div>

            <div className={styles.inspectorRow}>
              <span>Capo</span>
              <div className={styles.pillControl}>
                <button
                  type="button"
                  className={styles.stepBtn}
                  onClick={() => handleChangeCapo(capo - 1)}
                  aria-label="Decrease capo"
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
                  aria-label="Increase capo"
                >
                  +
                </button>
              </div>
            </div>

            {beginnerCapo !== null && capo !== beginnerCapo && (
              <button
                type="button"
                className={styles.toggleBtn}
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => handleChangeCapo(beginnerCapo)}
                title="Set capo to easiest open-chord position"
              >
                Use Beginner Capo {beginnerCapo}
              </button>
            )}

            <div className={styles.inspectorRow}>
              <span>Transpose</span>
              <div className={styles.pillControl}>
                <button
                  type="button"
                  className={styles.stepBtn}
                  onClick={() => setTranspose((t) => Math.max(-6, t - 1))}
                  aria-label="Transpose down"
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
                  aria-label="Transpose up"
                >
                  +
                </button>
              </div>
            </div>

            {(song.meta.syncedLrc || (song.meta.timedLyrics && song.meta.timedLyrics.length > 0)) &&
              viewLayout === 'sheet' && (
              <div className={styles.inspectorRow}>
                <span>Lyrics Offset</span>
                <div className={styles.pillControl}>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={() => setLyricOffsetMs((ms) => ms - 200)}
                    aria-label="Shift lyrics earlier 200ms"
                  >
                    -
                  </button>
                  <span className="mono" style={{ minWidth: 50, textAlign: 'center' }}>
                    {lyricOffsetMs >= 0 ? `+${lyricOffsetMs}` : lyricOffsetMs}ms
                  </span>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={() => setLyricOffsetMs((ms) => ms + 200)}
                    aria-label="Shift lyrics later 200ms"
                  >
                    +
                  </button>
                </div>
              </div>
            )}

            {(song.meta.syncedLrc || (song.meta.timedLyrics && song.meta.timedLyrics.length > 0)) &&
              lyricOffsetMs !== (song.meta.lyricOffsetMs ?? 0) && (
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  onSaveSongEdit(songId, {
                    ...song,
                    meta: { ...song.meta, lyricOffsetMs },
                    sections: displayedSong.sections,
                  })
                }
              >
                Save Lyrics Offset
              </Button>
            )}
          </div>

          <div className={styles.inspectorCard}>
            <div className={styles.inspectorHeader}>
              <span className={styles.inspectorTitle}>Chord Inspector</span>
              {selectedChord && (
                <button
                  type="button"
                  className={styles.stepBtn}
                  onClick={() => {
                    setSelectedChord(null);
                    setSelectedTimelineIdx(null);
                  }}
                  aria-label="Clear selected chord"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {selectedChord && activeVoicing ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <strong className="mono" style={{ fontSize: 18, color: 'var(--c-accent)' }}>
                    {selectedChord}
                  </strong>
                  <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>{tuning.name}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0' }}>
                  <ChordDiagramSvg
                    frets={activeVoicing.frets}
                    rootPc={activeVoicing.root}
                    tuning={tuning}
                    leftHanded={leftHanded}
                    size="md"
                    title={selectedChord}
                  />
                </div>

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
                      Shape {voicingIdx + 1}/{inspectedVoicings.length}
                    </button>
                  )}

                  <button
                    type="button"
                    className={styles.toggleBtn}
                    onClick={() => onSaveChordToCollection(activeVoicing)}
                    title="Save chord to Collections"
                  >
                    <BookmarkPlus size={14} />
                  </button>
                </div>

                {selectedTimelineIdx !== null && (
                  <div className={styles.popoverEditGroup}>
                    <span className={styles.inspectorTitle}>Edit Timeline Segment</span>
                    <div className={styles.popoverActionRow}>
                      <input
                        type="text"
                        value={quickEditChord}
                        onChange={(e) => setQuickEditChord(e.target.value)}
                        aria-label="Edit segment chord"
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
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                        style={{ flex: '0 0 auto' }}
                        onClick={handleInsertTimelineSegment}
                      >
                        <Plus size={12} /> Add
                      </button>
                    </div>
                    <div className={styles.popoverActionRow}>
                      <button
                        type="button"
                        className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                        disabled={selectedTimelineIdx <= 0}
                        onClick={() => handleMergeTimelineSegment('prev')}
                      >
                        <GitMerge size={12} /> Merge ←
                      </button>
                      <button
                        type="button"
                        className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                        disabled={selectedTimelineIdx >= song.timeline.length - 1}
                        onClick={() => handleMergeTimelineSegment('next')}
                      >
                        <GitMerge size={12} /> Merge →
                      </button>
                      <button
                        type="button"
                        className={`${styles.toggleBtn} ${styles.popoverBtnCompact} ${styles.dangerBtn}`}
                        onClick={handleDeleteTimelineSegment}
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    </div>
                    <div className={styles.popoverActionRow}>
                      <button
                        type="button"
                        className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                        onClick={() => handleShiftTimelineSegment(-0.5)}
                      >
                        -0.5s
                      </button>
                      <button
                        type="button"
                        className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                        onClick={() => handleShiftTimelineSegment(-0.2)}
                      >
                        -0.2s
                      </button>
                      <button
                        type="button"
                        className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                        onClick={() => handleShiftTimelineSegment(0.2)}
                      >
                        +0.2s
                      </button>
                      <button
                        type="button"
                        className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                        onClick={() => handleShiftTimelineSegment(0.5)}
                      >
                        +0.5s
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.5 }}>
                Click any chord in the sheet or timeline to inspect fingerings, audition alternate shapes, or edit timing.
              </p>
            )}
          </div>
        </aside>
      )}
      </div>

      {lyricsModalOpen && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label="Search or paste lyrics"
        >
          <div className={styles.modalCard}>
            <div className={styles.modalHeader}>
              <strong style={{ fontSize: 15 }}>Lyrics &amp; Timing Sync</strong>
              <button
                type="button"
                className={styles.stepBtn}
                onClick={() => setLyricsModalOpen(false)}
                aria-label="Close lyrics modal"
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
                  <Search size={13} /> Search Online
                </button>
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${lyricsModalTab === 'manual' ? styles.toggleBtnActive : ''}`}
                  onClick={() => setLyricsModalTab('manual')}
                >
                  <Edit3 size={13} /> Paste LRC / Plain Text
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
                      placeholder="Track title"
                      aria-label="Track title"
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
                      placeholder="Artist name"
                      aria-label="Artist name"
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
                      {lyricsSearching ? 'Searching...' : 'Search'}
                    </button>
                  </form>

                  {lyricsSearchError && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                      <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>
                        {lyricsSearchError}
                      </p>
                      {onGoToSettings && (lyricsSearchError.includes('Pengaturan') || lyricsSearchError.includes('Settings')) && (
                        <button
                          type="button"
                          className={styles.toggleBtn}
                          onClick={() => {
                            setLyricsModalOpen(false);
                            onGoToSettings();
                          }}
                        >
                          Open Settings → Download Model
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
                      const syncLabel = lyricsSyncLabel(cand.syncType, Boolean(cand.syncedLrc));
                      return (
                        <div key={`${cand.source}-${cand.trackName}-${cand.artistName}-${idx}`} className={styles.candidateCard}>
                          <div className={styles.candidateTop}>
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ fontSize: 13 }}>
                                {cand.trackName ?? 'Untitled'}
                              </strong>
                              <span style={{ fontSize: 12, color: 'var(--c-muted)', marginLeft: 8 }}>
                                {cand.artistName ?? 'Unknown Artist'}
                                {cand.duration ? ` · ${formatTimeSec(cand.duration)}` : ''}
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                              <span className="mono" style={{ fontSize: 10, color: 'var(--c-accent)', textTransform: 'uppercase' }}>
                                {lyricsProviderLabel(cand.source)}
                              </span>
                              <Badge
                                mono
                                tone={syncLabel === 'Word' ? 'accent' : syncLabel === 'Line' ? 'success' : 'neutral'}
                              >
                                {syncLabel}
                              </Badge>
                              {!cand.syncedLrc && cand.plainLyrics && (
                                <button
                                  type="button"
                                  className={styles.toggleBtn}
                                  style={{ height: 28, fontSize: 12 }}
                                  disabled={aligningLyrics}
                                  onClick={() => handleAutoAlignLyrics(cand.plainLyrics!)}
                                  title={`Auto-sync timestamps using Whisper (${whisperModel})`}
                                >
                                  {aligningLyrics ? 'Syncing...' : 'AI Auto-Sync'}
                                </button>
                              )}
                              <button
                                type="button"
                                className={`${styles.toggleBtn} ${styles.toggleBtnActive}`}
                                style={{ height: 28, fontSize: 12 }}
                                onClick={async () => {
                                  await applyLyricsToSong({
                                    syncedLrc: cand.syncedLrc,
                                    plainLyrics: cand.plainLyrics,
                                    source: cand.source,
                                    syncType: cand.syncType,
                                    timedLines: cand.timedLines,
                                    unisonCredit: cand.unisonCredit,
                                  });
                                  setLyricsModalOpen(false);
                                }}
                              >
                                Apply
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
                    placeholder="[00:21.77] First lyric line..."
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
                      {onGoToSettings && (lyricsSearchError.includes('Pengaturan') || lyricsSearchError.includes('Settings')) && (
                        <button
                          type="button"
                          className={styles.toggleBtn}
                          onClick={() => {
                            setLyricsModalOpen(false);
                            onGoToSettings();
                          }}
                        >
                          Open Settings → Download Model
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
                      Cancel
                    </button>
                    {manualLrcText.trim().length > 0 && (
                      <button
                        type="button"
                        className={styles.toggleBtn}
                        disabled={aligningLyrics}
                        onClick={() => handleAutoAlignLyrics(manualLrcText)}
                        title={`Auto-sync timestamps using Whisper (${whisperModel})`}
                      >
                        {aligningLyrics
                          ? 'AI Syncing...'
                          : /\[\d{1,2}:\d{2}/.test(manualLrcText)
                            ? `Re-Sync AI (${whisperModel})`
                            : `Auto-Sync AI (${whisperModel})`}
                      </button>
                    )}
                    <button
                      type="button"
                      className={`${styles.toggleBtn} ${styles.toggleBtnActive}`}
                      onClick={async () => {
                        const hasLrcTags = /\[\d{1,2}:\d{2}/.test(manualLrcText);
                        await applyLyricsToSong({
                          syncedLrc: hasLrcTags ? manualLrcText : null,
                          plainLyrics: hasLrcTags ? null : manualLrcText,
                          source: 'manual',
                          syncType: hasLrcTags ? 'line' : 'plain',
                        });
                        setLyricsModalOpen(false);
                      }}
                    >
                      Apply Lyrics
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
                  ? 'Vocals Off active — click to restore vocals smoothly'
                  : instrumentalPath
                    ? 'Smoothly crossfade to instrumental (vocals off)'
                    : 'Separate & remove vocals (Demucs) for backing-track practice'
              }
            >
              {vocalRemoved ? <MicOff size={14} /> : <Mic size={14} />}
              {preparingInstrumental
                ? karaokeNotice ?? 'Separating vocals...'
                : vocalRemoved
                  ? 'Vocals: OFF'
                  : 'Vocals Off'}
            </button>

            <div className={styles.loopCapsule} role="group" aria-label="Loop controls">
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
                    ? 'Full-song loop active — click to disable'
                    : 'Repeat entire song automatically'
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
                    ? 'Click to mark loop start (A)'
                    : loopB === null
                      ? 'Start (A) marked — click to lock end (B) and start looping'
                      : 'A–B Loop active — click to clear'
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
