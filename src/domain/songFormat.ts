import { TUNING_PRESETS } from './constants';
import {
  buildChord,
  simplifyChordSymbol,
  transposeChordSymbol,
} from './musicEngine';
import type {
  KordoraSong,
  KordoraSongMeta,
  SongLineToken,
  SongSection,
  SongSectionLine,
  TuningPreset,
} from './types';

function parseLineTokens(rawLine: string): SongLineToken[] {
  const tokens: SongLineToken[] = [];
  const regex = /\[([^\]]+)\]([^\[]*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const firstIdx = rawLine.indexOf('[');
  if (firstIdx === -1) {
    return [{ lyric: rawLine }];
  }
  if (firstIdx > 0) {
    tokens.push({ lyric: rawLine.slice(0, firstIdx) });
  }

  regex.lastIndex = firstIdx;
  while ((match = regex.exec(rawLine)) !== null) {
    tokens.push({
      chord: match[1].trim(),
      lyric: match[2],
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < rawLine.length) {
    tokens.push({ lyric: rawLine.slice(lastIndex) });
  }

  return tokens;
}

export function parseChordProToSong(
  input: string,
  overrides?: Partial<KordoraSongMeta>,
): KordoraSong {
  const meta: KordoraSongMeta = {
    title: 'Untitled Song',
    artist: '',
    defaultKey: 'C',
    defaultBpm: 120,
    defaultTimeSig: '4/4',
    capo: 0,
    source: 'chordpro',
    ...overrides,
  };

  const sections: SongSection[] = [];
  let currentSection: SongSection | null = null;

  const ensureSection = (name = 'Main'): SongSection => {
    if (!currentSection) {
      currentSection = { name, lines: [] };
      sections.push(currentSection);
    }
    return currentSection;
  };

  const lines = input.replace(/\r\n/g, '\n').split('\n');
  for (const raw of lines) {
    const trimmed = raw.trim();

    // Parse directives like {title: ...}
    const dirMatch = /^\{([a-zA-Z_]+)\s*:\s*(.+?)\}$/.exec(trimmed);
    if (dirMatch) {
      const key = dirMatch[1].toLowerCase();
      const val = dirMatch[2].trim();
      if (key === 'title' || key === 't') meta.title = val;
      else if (key === 'artist' || key === 'subtitle' || key === 'st') meta.artist = val;
      else if (key === 'key') meta.defaultKey = val;
      else if (key === 'bpm' || key === 'tempo') {
        const parsed = Number.parseFloat(val);
        if (Number.isFinite(parsed) && parsed > 0) meta.defaultBpm = parsed;
      } else if (key === 'time') meta.defaultTimeSig = val;
      else if (key === 'capo') {
        const parsed = Number.parseInt(val, 10);
        if (Number.isFinite(parsed) && parsed >= 0) meta.capo = parsed;
      } else if (key === 'comment' || key === 'c') {
        currentSection = { name: val, lines: [] };
        sections.push(currentSection);
      }
      continue;
    }

    if (trimmed === '{soc}' || trimmed === '{start_of_chorus}') {
      currentSection = { name: 'Chorus', lines: [] };
      sections.push(currentSection);
      continue;
    }
    if (trimmed === '{eoc}' || trimmed === '{end_of_chorus}') {
      currentSection = null;
      continue;
    }

    // Standalone section headers like [Intro] or [Verse 1] when no trailing text
    const headerOnlyMatch = /^\[(Intro|Verse(?:\s+\d+)?|Chorus|Pre-Chorus|Bridge|Solo|Outro|Instrumental)\]:?$/i.exec(
      trimmed,
    );
    if (headerOnlyMatch) {
      currentSection = { name: headerOnlyMatch[1], lines: [] };
      sections.push(currentSection);
      continue;
    }

    if (trimmed === '') continue;

    const section = ensureSection();
    const tokens = parseLineTokens(raw);
    section.lines.push({ tokens });
  }

  for (const sec of sections) {
    const hasLyric = sec.lines.some((line) =>
      line.tokens.some((tok) => tok.lyric.trim().length > 0),
    );
    sec.instrumental = !hasLyric;
  }

  return {
    formatVersion: '1.0',
    meta,
    tempoAndKeyMap: [
      {
        startTime: 0,
        bpm: meta.defaultBpm,
        timeSig: meta.defaultTimeSig,
        key: meta.defaultKey,
      },
    ],
    timeline: [],
    sections,
  };
}

export function extractPlainLyrics(song: KordoraSong): string {
  return song.sections
    .flatMap((sec) =>
      sec.lines.map((line) =>
        line.tokens
          .map((tok) => tok.lyric)
          .join('')
          .trim(),
      ),
    )
    .filter((line) => line.length > 0)
    .join('\n');
}

export function transposeSong(song: KordoraSong, semitones: number): KordoraSong {
  if (semitones === 0) return song;
  return {
    ...song,
    meta: {
      ...song.meta,
      defaultKey: transposeChordSymbol(song.meta.defaultKey, semitones),
    },
    tempoAndKeyMap: song.tempoAndKeyMap.map((entry) => ({
      ...entry,
      key: transposeChordSymbol(entry.key, semitones),
    })),
    timeline: song.timeline.map((evt) => ({
      ...evt,
      chord: transposeChordSymbol(evt.chord, semitones),
    })),
    sections: song.sections.map((sec) => ({
      ...sec,
      lines: sec.lines.map((line): SongSectionLine => ({
        ...line,
        tokens: line.tokens.map((tok) => ({
          ...tok,
          chord: tok.chord ? transposeChordSymbol(tok.chord, semitones) : undefined,
        })),
      })),
    })),
  };
}

function formatChordProDefine(chord: string, tuning: TuningPreset): string | null {
  const voicing = buildChord(chord, tuning);
  if (!voicing) return null;
  const numericFrets = voicing.frets.filter((f): f is number => typeof f === 'number' && f > 0);
  const maxFret = numericFrets.length > 0 ? Math.max(...numericFrets) : 0;
  const minFret = numericFrets.length > 0 ? Math.min(...numericFrets) : 1;
  const baseFret = maxFret > 4 && minFret > 1 ? minFret : 1;
  const fretTokens = voicing.frets.map((f) => {
    if (f === 'x') return 'x';
    if (f === 0) return '0';
    return String(f - baseFret + 1);
  });
  return `{define: ${chord} base-fret ${baseFret} frets ${fretTokens.join(' ')}}`;
}

export function songToChordPro(
  song: KordoraSong,
  options?: { tuning?: TuningPreset; easyMode?: boolean },
): string {
  const tuning = options?.tuning ?? TUNING_PRESETS.standard;
  const easyMode = options?.easyMode ?? false;
  const fmtChord = (c: string) => (easyMode ? simplifyChordSymbol(c) : c);

  const header = [
    `{title: ${song.meta.title}}`,
    song.meta.artist ? `{artist: ${song.meta.artist}}` : '',
    `{key: ${song.meta.defaultKey}}`,
    `{bpm: ${song.meta.defaultBpm}}`,
    song.meta.capo > 0 ? `{capo: ${song.meta.capo}}` : '',
  ].filter(Boolean);

  const uniqueChords = Array.from(
    new Set(collectSongChords(song).map(fmtChord)),
  );
  const defines = uniqueChords
    .map((ch) => formatChordProDefine(ch, tuning))
    .filter((d): d is string => d !== null);

  const body = song.sections.map((sec) => {
    const lines = sec.lines.map((line) =>
      line.tokens
        .map((tok) => (tok.chord ? `[${fmtChord(tok.chord)}]${tok.lyric}` : tok.lyric))
        .join(''),
    );
    return `{comment: ${sec.name}}\n${lines.join('\n')}`;
  });

  const sectionsOut = [header.join('\n')];
  if (defines.length > 0) {
    sectionsOut.push(defines.join('\n'));
  }
  sectionsOut.push(...body);

  return sectionsOut.join('\n\n').trim();
}

export function collectSongChords(song: KordoraSong): string[] {
  const seen = new Set<string>();
  for (const sec of song.sections) {
    for (const line of sec.lines) {
      for (const tok of line.tokens) {
        if (tok.chord && tok.chord !== 'N.C.') {
          seen.add(tok.chord);
        }
      }
    }
  }
  for (const evt of song.timeline) {
    if (evt.chord && evt.chord !== 'N.C.') {
      seen.add(evt.chord);
    }
  }
  return Array.from(seen);
}

export const STARTER_CHORDPRO_SONGS: readonly { id: string; raw: string }[] = [
  {
    id: 'starter-senja-akustik',
    raw: `{title: Senja di Ruang Latihan}
{artist: Kordora Studio Demo}
{key: G}
{bpm: 92}
{capo: 0}

{comment: Intro}
[G] [D/F#] [Em7] [Cadd9]

{comment: Verse 1}
[G]Senja turun [D/F#]di ruang sunyi
[Em7]Petik senar [Cadd9]pelan sekali
[G]Langkah jari [D/F#]cari harmoni
[Am7]Sampai nada [D]terasa pasti

{comment: Chorus}
[Cadd9]Ganti tangga [D]nada ke atas
[Bm7]Biar tangan [Em7]makin terbiasa
[Am7]Latih tempo [D7]jangan tergesa
[G]Musik hidup dari rasa`,
  },
  {
    id: 'starter-progresi-neo',
    raw: `{title: Progresi II-V-I & Turnaround}
{artist: Latihan Harmoni}
{key: C}
{bpm: 84}
{capo: 0}

{comment: Verse}
[Dm9]Mulai dari [G13]dua ke lima
[Cmaj9]Resolusi [A7]hangat di satu
[Dm7]Putar lagi [G7]dengan tempo pelan
[Cmaj7]Jaga sentuhan [C6]tetap menyatu`,
  },
];
