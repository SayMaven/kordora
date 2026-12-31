export type NoteName =
  | 'C'
  | 'C#'
  | 'D'
  | 'D#'
  | 'E'
  | 'F'
  | 'F#'
  | 'G'
  | 'G#'
  | 'A'
  | 'A#'
  | 'B';

export type PitchClass = number; // 0..11

export type Quality =
  | 'maj' | 'min' | 'dim' | 'aug' | 'sus2' | 'sus4' | 'majb5' | 'm#5' | 'mbb5'
  | 'sus4#5' | 'sus2b5' | 'sus2#5' | '7' | 'm7' | 'maj7' | 'mMaj7' | 'dim7'
  | 'aug7' | 'augMaj7' | '7b5' | 'maj7b5' | 'm7b5' | 'mMaj7b5' | 'mMaj7bb5'
  | 'm7#5' | 'mMaj7#5' | '7b9' | '6' | 'm6' | '6b5' | '6add9' | 'm6add9'
  | '9' | 'm9' | 'maj9' | 'mMaj9' | '9b5' | 'aug9' | '9sus4' | '7#9' | '7#9b5'
  | 'augMaj9' | 'add9' | '11' | 'm11' | 'maj11' | 'mMaj11' | 'maj#11'
  | '13' | 'm13' | 'maj13' | 'mMaj13' | '7sus2' | 'maj7sus2' | '7sus4'
  | 'maj7sus4' | '7sus2#5' | '7sus4#5';

export type Fret = number | 'x';
export type FretArray = Fret[];

export interface TuningPreset {
  id: string;
  name: string;
  /** MIDI pitches from lowest/thickest string (index 0) to highest/thinnest string. */
  midi: readonly number[];
  labels: readonly string[];
}

export interface ChordVoicing {
  name: string;
  root: PitchClass;
  qualKey: Quality;
  bass?: PitchClass;
  frets: FretArray;
  pos: number;
  score: number;
  source: 'open' | 'barre' | 'solver';
  midiNotes: number[];
}

export interface DiagramMarker {
  stringIndex: number;
  col: number;
  type: 'mute' | 'open';
}

export interface DiagramDot {
  stringIndex: number;
  col: number;
  row: number;
  fret: number;
  isRoot: boolean;
}

export interface DiagramGeometry {
  startFret: number;
  span: number;
  stringCount: number;
  showNut: boolean;
  leftHanded: boolean;
  dots: DiagramDot[];
  markers: DiagramMarker[];
}

export type ScaleType =
  | 'major'
  | 'minor'
  | 'majpent'
  | 'minpent'
  | 'blues'
  | 'dorian'
  | 'mixolydian';

export interface ScaleFretNote {
  stringIndex: number;
  fret: number;
  midi: number;
  pc: PitchClass;
  noteName: NoteName;
  isRoot: boolean;
  intervalSemitones: number;
}

export interface ReverseChordMatch {
  name: string;
  root: PitchClass;
  qualKey: Quality;
  bass?: PitchClass;
  score: number;
}

export type SongSourceType =
  | 'youtube'
  | 'local_audio'
  | 'chordpro'
  | 'guitarpro'
  | 'musicxml';

export type AnalysisStatus = 'none' | 'pending' | 'done' | 'error' | 'cancelled';

export interface TempoKeyChange {
  startTime: number;
  bpm: number;
  timeSig: string;
  key: string;
}

export interface TimelineChordEvent {
  start: number;
  end: number;
  chord: string;
  beat: number;
  subBeat?: number;
  confidence: number;
  isUserEdited?: boolean;
}

export interface SongLineToken {
  chord?: string;
  lyric: string;
  start?: number;
  end?: number;
}

export interface SongSectionLine {
  start?: number;
  tokens: SongLineToken[];
  romanization?: string;
}

export type LyricsSyncType = 'word' | 'line' | 'plain';

export interface TimedLyricPart {
  startMs: number;
  durMs: number;
  text: string;
  bg?: boolean;
}

export interface TimedLyricLine {
  startMs: number;
  durMs: number;
  text: string;
  parts: TimedLyricPart[];
  romanization?: string | null;
  section?: string | null;
  instrumental?: boolean;
}

export interface UnisonCredit {
  videoId: string;
  submitterName?: string | null;
  submitterKeyId?: string | null;
}

export interface SongSection {
  name: string;
  instrumental?: boolean;
  timelineRef?: { start: number; end: number };
  lines: SongSectionLine[];
}

export interface KordoraSongMeta {
  title: string;
  artist: string;
  defaultKey: string;
  defaultBpm: number;
  defaultTimeSig: string;
  capo: number;
  source: SongSourceType;
  sourceUrl?: string;
  audioPath?: string;
  audioHash?: string;
  syncedLrc?: string;
  lyricOffsetMs?: number;
  chordOffsetMs?: number;
  lyricsSource?: string;
  lyricsSyncType?: LyricsSyncType;
  timedLyrics?: TimedLyricLine[];
  unisonCredit?: UnisonCredit;
}

export interface KordoraSong {
  formatVersion: '1.0';
  meta: KordoraSongMeta;
  tempoAndKeyMap: TempoKeyChange[];
  timeline: TimelineChordEvent[];
  sections: SongSection[];
}
