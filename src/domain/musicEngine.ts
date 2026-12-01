import {
  FLAT_NOTE_NAMES,
  INTERVALS,
  NOTES,
  OPEN_STANDARD_VOICINGS,
  QUALITIES,
  SCALE_DEFS,
  SUFFIX_BY_QUALITY,
  TUNING_PRESETS,
} from './constants';
import type {
  ChordVoicing,
  DiagramDot,
  DiagramGeometry,
  DiagramMarker,
  Fret,
  FretArray,
  NoteName,
  PitchClass,
  Quality,
  ReverseChordMatch,
  ScaleFretNote,
  ScaleType,
  TuningPreset,
} from './types';

const NOTE_ALIASES: Record<string, PitchClass> = {
  C: 0, 'B#': 0,
  'C#': 1, DB: 1,
  D: 2,
  'D#': 3, EB: 3,
  E: 4, FB: 4,
  F: 5, 'E#': 5,
  'F#': 6, GB: 6,
  G: 7,
  'G#': 8, AB: 8,
  A: 9,
  'A#': 10, BB: 10,
  B: 11, CB: 11,
};

const E_BARRE_SHAPES: Partial<Record<Quality, readonly Fret[]>> = {
  maj: [0, 2, 2, 1, 0, 0],
  min: [0, 2, 2, 0, 0, 0],
  '7': [0, 2, 0, 1, 0, 0],
  maj7: [0, 2, 1, 1, 0, 0],
  m7: [0, 2, 0, 0, 0, 0],
  sus4: [0, 2, 2, 2, 0, 0],
};

const A_BARRE_SHAPES: Partial<Record<Quality, readonly Fret[]>> = {
  maj: ['x', 0, 2, 2, 2, 0],
  min: ['x', 0, 2, 2, 1, 0],
  '7': ['x', 0, 2, 0, 2, 0],
  maj7: ['x', 0, 2, 1, 2, 0],
  m7: ['x', 0, 2, 0, 1, 0],
  sus4: ['x', 0, 2, 2, 3, 0],
};

const SUFFIX_PARSE_MAP: readonly { suffix: string; qual: Quality }[] = [
  { suffix: 'mMaj7(bb5)', qual: 'mMaj7bb5' },
  { suffix: 'mMaj7(b5)', qual: 'mMaj7b5' },
  { suffix: 'mMaj7(#5)', qual: 'mMaj7#5' },
  { suffix: 'maj7sus4', qual: 'maj7sus4' },
  { suffix: 'maj7sus2', qual: 'maj7sus2' },
  { suffix: '7sus4(#5)', qual: '7sus4#5' },
  { suffix: '7sus2(#5)', qual: '7sus2#5' },
  { suffix: 'maj7(#5)', qual: 'augMaj7' },
  { suffix: 'maj7(b5)', qual: 'maj7b5' },
  { suffix: 'maj9(#5)', qual: 'augMaj9' },
  { suffix: '7#9(b5)', qual: '7#9b5' },
  { suffix: 'sus4(#5)', qual: 'sus4#5' },
  { suffix: 'sus2(#5)', qual: 'sus2#5' },
  { suffix: 'sus2(b5)', qual: 'sus2b5' },
  { suffix: 'm(bb5)', qual: 'mbb5' },
  { suffix: 'm(#5)', qual: 'm#5' },
  { suffix: 'm7(#5)', qual: 'm7#5' },
  { suffix: 'mMaj13', qual: 'mMaj13' },
  { suffix: 'mMaj11', qual: 'mMaj11' },
  { suffix: 'mMaj9', qual: 'mMaj9' },
  { suffix: 'mMaj7', qual: 'mMaj7' },
  { suffix: 'maj#11', qual: 'maj#11' },
  { suffix: 'm6add9', qual: 'm6add9' },
  { suffix: 'm6/9', qual: 'm6add9' },
  { suffix: '6add9', qual: '6add9' },
  { suffix: '6/9', qual: '6add9' },
  { suffix: '9sus4', qual: '9sus4' },
  { suffix: '7sus4', qual: '7sus4' },
  { suffix: '7sus2', qual: '7sus2' },
  { suffix: 'maj13', qual: 'maj13' },
  { suffix: 'maj11', qual: 'maj11' },
  { suffix: 'maj9', qual: 'maj9' },
  { suffix: 'maj7', qual: 'maj7' },
  { suffix: 'm7b5', qual: 'm7b5' },
  { suffix: 'dim7', qual: 'dim7' },
  { suffix: 'add9', qual: 'add9' },
  { suffix: 'sus4', qual: 'sus4' },
  { suffix: 'sus2', qual: 'sus2' },
  { suffix: 'm13', qual: 'm13' },
  { suffix: 'm11', qual: 'm11' },
  { suffix: 'm9', qual: 'm9' },
  { suffix: 'm7', qual: 'm7' },
  { suffix: 'm6', qual: 'm6' },
  { suffix: '7#9', qual: '7#9' },
  { suffix: '7b9', qual: '7b9' },
  { suffix: '7b5', qual: '7b5' },
  { suffix: '9b5', qual: '9b5' },
  { suffix: 'aug9', qual: 'aug9' },
  { suffix: 'aug7', qual: 'aug7' },
  { suffix: 'dim', qual: 'dim' },
  { suffix: 'aug', qual: 'aug' },
  { suffix: '13', qual: '13' },
  { suffix: '11', qual: '11' },
  { suffix: '9', qual: '9' },
  { suffix: '7', qual: '7' },
  { suffix: '6', qual: '6' },
  { suffix: 'm', qual: 'min' },
  { suffix: '', qual: 'maj' },
];

export function mod12(n: number): PitchClass {
  return ((n % 12) + 12) % 12;
}

export function noteName(pc: PitchClass, preferFlat = false): NoteName | string {
  const idx = mod12(pc);
  return preferFlat ? FLAT_NOTE_NAMES[idx] : NOTES[idx];
}

export function parseNote(input: string): PitchClass | null {
  const normalized = input
    .trim()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .toUpperCase();
  return NOTE_ALIASES[normalized] ?? null;
}

export interface ParsedChord {
  root: PitchClass;
  qualKey: Quality;
  bass?: PitchClass;
}

export function parseChordSymbol(symbol: string): ParsedChord | null {
  const cleaned = symbol
    .trim()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b');
  if (!cleaned || cleaned === 'N.C.' || cleaned === 'NC') return null;

  const [chordPart, bassPart] = cleaned.split('/');
  const rootMatch = /^([A-Ga-g])([#b]?)(.*)$/.exec(chordPart);
  if (!rootMatch) return null;

  const root = parseNote(`${rootMatch[1]}${rootMatch[2]}`);
  if (root === null) return null;

  const rest = rootMatch[3].trim();
  const normalizedRest = rest
    .replace(/^min(?!or)/i, 'm')
    .replace(/^minor/i, 'm')
    .replace(/^M7/, 'maj7')
    .replace(/^Δ7?/, 'maj7')
    .replace(/^ø7?/, 'm7b5')
    .replace(/^°7?/, 'dim7')
    .replace(/^\+/, 'aug');

  let qualKey: Quality = 'maj';
  let matched = false;
  for (const item of SUFFIX_PARSE_MAP) {
    if (normalizedRest === item.suffix) {
      qualKey = item.qual;
      matched = true;
      break;
    }
  }
  if (!matched && normalizedRest !== '') {
    // Fallback heuristic if unrecognized extension appears
    if (normalizedRest.startsWith('m') && !normalizedRest.startsWith('maj')) {
      qualKey = 'min';
    } else if (normalizedRest.includes('7')) {
      qualKey = '7';
    } else {
      return null;
    }
  }

  let bass: PitchClass | undefined;
  if (bassPart !== undefined && bassPart.trim().length > 0) {
    const parsedBass = parseNote(bassPart);
    if (parsedBass === null) return null;
    bass = parsedBass;
  }

  return { root, qualKey, bass };
}

export function formatChordSymbol(
  root: PitchClass,
  qualKey: Quality,
  bass?: PitchClass,
): string {
  const base = `${NOTES[mod12(root)]}${SUFFIX_BY_QUALITY[qualKey]}`;
  return bass !== undefined ? `${base}/${NOTES[mod12(bass)]}` : base;
}

export function transposeChordSymbol(symbol: string, semitones: number): string {
  if (semitones === 0) return symbol;
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return symbol;
  const newRoot = mod12(parsed.root + semitones);
  const newBass = parsed.bass !== undefined ? mod12(parsed.bass + semitones) : undefined;
  return formatChordSymbol(newRoot, parsed.qualKey, newBass);
}

export function simplifyChordSymbol(symbol: string): string {
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return symbol;

  let simpleQual: Quality = 'maj';
  const q = parsed.qualKey;
  if (q.includes('sus4')) simpleQual = '7sus4' === q || '9sus4' === q ? '7' : 'sus4';
  else if (q.includes('sus2')) simpleQual = 'sus2';
  else if (q.startsWith('m') && !q.startsWith('maj')) simpleQual = 'min';
  else if (q === '7' || q.startsWith('7') || q === '9' || q === '11' || q === '13') simpleQual = '7';
  else if (q === 'dim' || q === 'dim7') simpleQual = 'dim';

  return formatChordSymbol(parsed.root, simpleQual);
}

export function chordPitchClasses(root: PitchClass, qualKey: Quality): Set<PitchClass> {
  const intervals = INTERVALS[qualKey] ?? [0, 4, 7];
  return new Set(intervals.map((iv) => mod12(root + iv)));
}

export function requiredPitchClasses(root: PitchClass, qualKey: Quality): Set<PitchClass> {
  let intervals = [...new Set((INTERVALS[qualKey] ?? [0, 4, 7]).map((iv) => mod12(iv)))];
  // Standard drop order for dense guitar chords: 5th (7), 9th (2), 11th (5)
  for (const dropIv of [7, 2, 5]) {
    if (intervals.length <= 4) break;
    intervals = intervals.filter((iv) => iv !== dropIv);
  }
  return new Set(intervals.slice(0, 4).map((iv) => mod12(root + iv)));
}

function isStandardTuning(tuning: TuningPreset): boolean {
  const std = TUNING_PRESETS.standard.midi;
  return (
    tuning.midi.length === std.length &&
    tuning.midi.every((m, idx) => m === std[idx])
  );
}

function computeMidiNotes(frets: FretArray, tuning: TuningPreset): number[] {
  const notes: number[] = [];
  for (let s = 0; s < tuning.midi.length; s++) {
    const fret = frets[s];
    if (typeof fret === 'number') {
      notes.push(tuning.midi[s] + fret);
    }
  }
  return notes;
}

function computePos(frets: FretArray): number {
  const fretted = frets.filter((f): f is number => typeof f === 'number' && f > 0);
  if (fretted.length === 0) return 0;
  return Math.min(...fretted);
}

function buildStandardBarre(root: PitchClass, qualKey: Quality): FretArray | null {
  const eShape = E_BARRE_SHAPES[qualKey];
  const aShape = A_BARRE_SHAPES[qualKey];
  if (!eShape || !aShape) return null;

  const eBase = mod12(root - 4);
  const aBase = mod12(root - 9);
  const useA = eBase === 0 ? aBase > 0 : aBase > 0 && aBase < eBase;
  const base = useA ? aBase : eBase;
  const template = useA ? aShape : eShape;
  return template.map((v) => (v === 'x' ? 'x' : v + base));
}

function scoreVoicing(
  frets: FretArray,
  tuning: TuningPreset,
  targetBassPc: PitchClass,
  reqPcs: Set<PitchClass>,
  chordRoot?: PitchClass,
  baseChordPcs?: Set<PitchClass>,
): { score: number; pos: number; midiNotes: number[] } | null {
  let first = -1;
  let last = -1;
  let soundedCount = 0;
  for (let s = 0; s < frets.length; s++) {
    if (frets[s] !== 'x') {
      if (first < 0) first = s;
      last = s;
      soundedCount++;
    }
  }
  const minStrings = Math.min(4, tuning.midi.length);
  if (soundedCount < minStrings) return null;

  // Reject muted internal strings between lowest and highest sounded strings
  for (let s = first; s <= last; s++) {
    if (frets[s] === 'x') return null;
  }

  let minFret = 99;
  let maxFret = 0;
  let openCount = 0;
  const pcs = new Set<PitchClass>();
  const midiNotes: number[] = [];

  for (let s = first; s <= last; s++) {
    const f = frets[s] as number;
    const midi = tuning.midi[s] + f;
    midiNotes.push(midi);
    pcs.add(mod12(midi));
    if (f === 0) {
      openCount++;
    } else {
      if (f < minFret) minFret = f;
      if (f > maxFret) maxFret = f;
    }
  }

  if (maxFret > 0 && maxFret - minFret > 4) return null;
  for (const r of reqPcs) {
    if (!pcs.has(r)) return null;
  }

  const bassPc = mod12(midiNotes[0]);
  const topPc = mod12(midiNotes[midiNotes.length - 1]);
  let score = 0;
  if (bassPc !== targetBassPc) score += 6;
  // For non-triad slash bass notes (e.g. G/F#, G/F), avoid doubling the bass on the top string
  if (
    chordRoot !== undefined &&
    baseChordPcs !== undefined &&
    targetBassPc !== chordRoot &&
    !baseChordPcs.has(targetBassPc)
  ) {
    if (topPc === targetBassPc) score += 2.2;
    if (topPc === chordRoot) score -= 0.7;
  }
  score += (tuning.midi.length - soundedCount) * 1.4;
  if (maxFret > 0) {
    score += minFret * 0.25 + (maxFret - minFret) * 0.45;
  }
  score -= openCount * 0.35;

  // Avoid open strings mixed with very high positions (> 5th fret)
  if (maxFret > 6 && openCount > 0) score += 3.5;

  return {
    score,
    pos: maxFret > 0 ? minFret : 0,
    midiNotes,
  };
}

export function findVoicings(
  root: PitchClass,
  qualKey: Quality,
  tuning: TuningPreset = TUNING_PRESETS.standard,
  options?: { bass?: PitchClass; maxResults?: number },
): ChordVoicing[] {
  const targetBass = options?.bass ?? mod12(root);
  const maxResults = options?.maxResults ?? 12;
  const fullPcs = chordPitchClasses(root, qualKey);
  const reqPcs = requiredPitchClasses(root, qualKey);
  const baseChordPcs = new Set(fullPcs);
  if (options?.bass !== undefined) {
    fullPcs.add(mod12(options.bass));
    reqPcs.add(mod12(options.bass));
  }

  const name = formatChordSymbol(root, qualKey, options?.bass);
  const results: ChordVoicing[] = [];
  const seen = new Set<string>();

  const pushUnique = (
    frets: FretArray,
    source: ChordVoicing['source'],
    scoreBias = 0,
  ) => {
    const key = frets.join(',');
    if (seen.has(key)) return;
    const evaluated = scoreVoicing(frets, tuning, targetBass, reqPcs, root, baseChordPcs);
    if (!evaluated) return;
    seen.add(key);
    results.push({
      name,
      root: mod12(root),
      qualKey,
      bass: options?.bass,
      frets,
      pos: evaluated.pos,
      score: evaluated.score + scoreBias,
      source,
      midiNotes: evaluated.midiNotes,
    });
  };

  // Standard-tuning ergonomic templates take top priority when applicable
  if (isStandardTuning(tuning) && options?.bass === undefined) {
    const openKey = `${NOTES[mod12(root)]}|${qualKey}`;
    const openTemplate = OPEN_STANDARD_VOICINGS[openKey];
    if (openTemplate) {
      pushUnique(openTemplate.slice(), 'open', -5);
    }
    const barre = buildStandardBarre(root, qualKey);
    if (barre) {
      pushUnique(barre, 'barre', -2);
    }
  }

  // General constraint solver across fret windows (works for ANY tuning!)
  const nStrings = tuning.midi.length;
  for (let base = 0; base <= 10; base++) {
    const candidatesPerString: FretArray[] = [];
    for (let s = 0; s < nStrings; s++) {
      const opts: FretArray = ['x'];
      const fretWindow = new Set<number>();
      if (base <= 2) fretWindow.add(0);
      for (let f = Math.max(0, base); f <= base + 3; f++) {
        fretWindow.add(f);
      }
      for (const f of fretWindow) {
        if (fullPcs.has(mod12(tuning.midi[s] + f))) {
          opts.push(f);
        }
      }
      candidatesPerString.push(opts);
    }

    const current: FretArray = new Array(nStrings).fill('x');
    const search = (s: number) => {
      if (s === nStrings) {
        pushUnique(current.slice(), 'solver');
        return;
      }
      const opts = candidatesPerString[s];
      for (let i = 0; i < opts.length; i++) {
        current[s] = opts[i];
        search(s + 1);
      }
    };
    search(0);
  }

  results.sort((a, b) => a.score - b.score || a.pos - b.pos);
  return results.slice(0, maxResults);
}

export function buildChord(
  symbol: string,
  tuning: TuningPreset = TUNING_PRESETS.standard,
): ChordVoicing | null {
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return null;
  const voicings = findVoicings(parsed.root, parsed.qualKey, tuning, {
    bass: parsed.bass,
    maxResults: 1,
  });
  return voicings[0] ?? null;
}

export function detectChordFromFrets(
  frets: FretArray,
  tuning: TuningPreset = TUNING_PRESETS.standard,
): ReverseChordMatch[] {
  const midiNotes = computeMidiNotes(frets, tuning);
  if (midiNotes.length < 2) return [];

  const bassPc = mod12(midiNotes[0]);
  const playedPcs = new Set(midiNotes.map((m) => mod12(m)));
  const matches: ReverseChordMatch[] = [];

  for (let root = 0; root < 12; root++) {
    for (const qualKey of QUALITIES) {
      const chordPcs = chordPitchClasses(root, qualKey);
      const reqPcs = requiredPitchClasses(root, qualKey);

      // Every played pitch class must fit inside the candidate chord
      let allPlayedFit = true;
      for (const pc of playedPcs) {
        if (!chordPcs.has(pc)) {
          allPlayedFit = false;
          break;
        }
      }
      if (!allPlayedFit) continue;

      // Every required pitch class must be present
      let hasAllRequired = true;
      for (const r of reqPcs) {
        if (!playedPcs.has(r)) {
          hasAllRequired = false;
          break;
        }
      }
      if (!hasAllRequired) continue;

      const isRootInBass = bassPc === root;
      const qualComplexity = QUALITIES.indexOf(qualKey) * 0.15;
      const missingColorPenalty = (chordPcs.size - playedPcs.size) * 1.2;
      const bassPenalty = isRootInBass ? 0 : 4.5;
      const score = qualComplexity + missingColorPenalty + bassPenalty;

      const bass = isRootInBass ? undefined : bassPc;
      matches.push({
        name: formatChordSymbol(root, qualKey, bass),
        root,
        qualKey,
        bass,
        score,
      });
    }
  }

  matches.sort((a, b) => a.score - b.score);
  return matches.slice(0, 6);
}

export function computeDiagram(
  frets: FretArray,
  options: {
    leftHanded: boolean;
    rootPc?: PitchClass;
    tuning?: TuningPreset;
  },
): DiagramGeometry {
  const stringCount = frets.length;
  const tuning = options.tuning ?? TUNING_PRESETS.standard;
  const fretted = frets.filter((f): f is number => typeof f === 'number' && f > 0);
  const mx = fretted.length ? Math.max(...fretted) : 0;
  const mn = fretted.length ? Math.min(...fretted) : 1;
  const startFret = mx > 5 ? Math.max(1, mn) : 1;
  const span = 5;

  const dots: DiagramDot[] = [];
  const markers: DiagramMarker[] = [];

  for (let s = 0; s < stringCount; s++) {
    const col = options.leftHanded ? stringCount - 1 - s : s;
    const f = frets[s];
    if (f === 'x') {
      markers.push({ stringIndex: s, col, type: 'mute' });
    } else if (f === 0) {
      markers.push({ stringIndex: s, col, type: 'open' });
    } else {
      const pc = mod12((tuning.midi[s] ?? 0) + f);
      dots.push({
        stringIndex: s,
        col,
        row: f - startFret + 1,
        fret: f,
        isRoot: options.rootPc !== undefined && pc === mod12(options.rootPc),
      });
    }
  }

  return {
    startFret,
    span,
    stringCount,
    showNut: startFret === 1,
    leftHanded: options.leftHanded,
    dots,
    markers,
  };
}

export function getScalePositions(
  root: PitchClass,
  scaleType: ScaleType,
  tuning: TuningPreset = TUNING_PRESETS.standard,
  maxFret = 15,
): ScaleFretNote[] {
  const scaleIntervals = SCALE_DEFS[scaleType];
  const intervalSet = new Set(scaleIntervals);
  const positions: ScaleFretNote[] = [];

  for (let s = 0; s < tuning.midi.length; s++) {
    for (let fret = 0; fret <= maxFret; fret++) {
      const midi = tuning.midi[s] + fret;
      const pc = mod12(midi);
      const interval = mod12(pc - root);
      if (intervalSet.has(interval)) {
        positions.push({
          stringIndex: s,
          fret,
          midi,
          pc,
          noteName: NOTES[pc],
          isRoot: interval === 0,
          intervalSemitones: interval,
        });
      }
    }
  }
  return positions;
}

export function getDiatonicChords(
  root: PitchClass,
  mode: 'major' | 'minor' = 'major',
): { roman: string; symbol: string; root: PitchClass; qualKey: Quality }[] {
  const degrees =
    mode === 'major'
      ? [
          { iv: 0, qual: 'maj' as Quality, roman: 'I' },
          { iv: 2, qual: 'min' as Quality, roman: 'ii' },
          { iv: 4, qual: 'min' as Quality, roman: 'iii' },
          { iv: 5, qual: 'maj' as Quality, roman: 'IV' },
          { iv: 7, qual: 'maj' as Quality, roman: 'V' },
          { iv: 9, qual: 'min' as Quality, roman: 'vi' },
          { iv: 11, qual: 'dim' as Quality, roman: 'vii°' },
        ]
      : [
          { iv: 0, qual: 'min' as Quality, roman: 'i' },
          { iv: 2, qual: 'dim' as Quality, roman: 'ii°' },
          { iv: 3, qual: 'maj' as Quality, roman: 'III' },
          { iv: 5, qual: 'min' as Quality, roman: 'iv' },
          { iv: 7, qual: 'min' as Quality, roman: 'v' },
          { iv: 8, qual: 'maj' as Quality, roman: 'VI' },
          { iv: 10, qual: 'maj' as Quality, roman: 'VII' },
        ];

  return degrees.map((d) => {
    const chordRoot = mod12(root + d.iv);
    return {
      roman: d.roman,
      root: chordRoot,
      qualKey: d.qual,
      symbol: formatChordSymbol(chordRoot, d.qual),
    };
  });
}

export { computePos, TUNING_PRESETS };
