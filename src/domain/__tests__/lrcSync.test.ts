import { describe, expect, it } from 'vitest';
import { pairLyricsWithTimeline, parseLrc, syncTimedLyricsWithTimeline } from '../lrcSync';
import type { KordoraSongMeta, TimedLyricLine, TimelineChordEvent } from '../types';

const SAMPLE_LRC = `[ar: 高橋優]
[ti: 福笑い]
[00:21.77] あなたが笑ってたら
[00:27.10] 僕も笑いたくなる
[00:45.00] 難しい顔`;

const SAMPLE_TIMELINE: TimelineChordEvent[] = [
  { start: 1.3, end: 2.59, chord: 'E', beat: 3, confidence: 0.88 },
  { start: 2.59, end: 3.89, chord: 'F#', beat: 5, confidence: 0.88 },
  { start: 3.89, end: 6.57, chord: 'B', beat: 7, confidence: 0.88 },
  { start: 22.22, end: 23.61, chord: 'E', beat: 35, confidence: 0.88 },
  { start: 23.61, end: 25.09, chord: 'F#', beat: 37, confidence: 0.88 },
  { start: 25.09, end: 27.0, chord: 'B', beat: 39, confidence: 0.88 },
  { start: 27.68, end: 28.98, chord: 'E', beat: 43, confidence: 0.88 },
  { start: 28.98, end: 31.0, chord: 'F#', beat: 45, confidence: 0.88 },
  { start: 36.0, end: 44.0, chord: 'G#m7', beat: 55, confidence: 0.88 },
  { start: 45.2, end: 48.0, chord: 'C#m7', beat: 70, confidence: 0.88 },
];

describe('LRC Parser & Chord-Timeline Pairing', () => {
  it('parses LRC timestamps and skips metadata tags', () => {
    const lines = parseLrc(SAMPLE_LRC);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toEqual({ time: 21.77, text: 'あなたが笑ってたら' });
    expect(lines[1]).toEqual({ time: 27.1, text: '僕も笑いたくなる' });
  });

  it('pairs intro chords, inline lyric chords, and interlude sections with offset support', () => {
    const lines = parseLrc(SAMPLE_LRC);
    const sections = pairLyricsWithTimeline(lines, SAMPLE_TIMELINE, 0);

    // Expect Intro, Lyric section 1, Interlude (27.1 -> 45.0 has >7s gap), Lyric section 2
    expect(sections[0].name).toBe('Intro');
    expect(sections[0].instrumental).toBe(true);
    expect(sections[0].lines[0].tokens.map((t) => t.chord)).toEqual(['E', 'F#', 'B']);

    const verse1 = sections[1];
    expect(verse1.instrumental).toBe(false);
    expect(verse1.lines[0].tokens.some((t) => t.chord === 'E')).toBe(true);
    expect(verse1.lines[0].tokens.some((t) => t.chord === 'F#')).toBe(true);
    expect(verse1.lines[0].tokens.some((t) => t.chord === 'B')).toBe(true);
    expect(verse1.lines[0].tokens.map((t) => t.lyric).join('')).toBe('あなたが笑ってたら');

    // Shifting offset by -1000ms moves lyric start earlier by 1s
    const shifted = pairLyricsWithTimeline(lines, SAMPLE_TIMELINE, -1000);
    expect(shifted[1].lines[0].start).toBeCloseTo(20.77, 2);
  });

  it('prevents interlude closing chords from bleeding into lyric start and separates outro chords on short final lines', () => {
    const lrc = parseLrc(`[00:10.00] 奪い合うことに慣れ
[00:16.00] 人の全て`);
    const timeline: TimelineChordEvent[] = [
      { start: 8.5, end: 9.55, chord: 'B', beat: 1, confidence: 0.9 },
      { start: 10.1, end: 11.4, chord: 'E', beat: 3, confidence: 0.9 },
      { start: 11.4, end: 12.8, chord: 'F#', beat: 5, confidence: 0.9 },
      { start: 16.1, end: 17.6, chord: 'F#m', beat: 7, confidence: 0.9 },
      { start: 19.2, end: 20.5, chord: 'E', beat: 9, confidence: 0.9 },
      { start: 20.5, end: 21.8, chord: 'F#', beat: 11, confidence: 0.9 },
      { start: 21.8, end: 24.5, chord: 'B', beat: 13, confidence: 0.9 },
    ];

    const sections = pairLyricsWithTimeline(lrc, timeline, 0);
    // 8.5s B stays in Intro instead of bleeding into 10.00s lyric line
    expect(sections[0].name).toBe('Intro');
    expect(sections[0].lines[0].tokens.map((t) => t.chord)).toEqual(['B']);

    // Lyric section should have E, F# on line 1, and only F#m on short final line 人の全て
    const lyricSection = sections[1];
    expect(lyricSection.lines[0].tokens.map((t) => t.chord).filter(Boolean)).toEqual(['E', 'F#']);
    expect(lyricSection.lines[1].tokens.map((t) => t.chord).filter(Boolean)).toEqual(['F#m']);

    // Remaining E, F#, B go cleanly to Outro
    const outro = sections[2];
    expect(outro.name).toBe('Outro');
    expect(outro.lines[0].tokens.map((t) => t.chord)).toEqual(['E', 'F#', 'B']);
  });

  it('filters NetEase and QQ Music credit/banner lines from parsed LRC', () => {
    const raw = `[00:00.00] 旅人 - 高桥优 (たかはし ゆう)
[00:01.00] 作詞：高橋優
[00:02.00] 作曲 : 高橋優
[00:10.00] 歌と演奏：高橋優
[00:19.00] 映画「東京難民」主題歌
[00:26.77] 涙したあの人に 何を言えばよかったろう`;
    const parsed = parseLrc(raw);
    expect(parsed).toEqual([
      { time: 26.77, text: '涙したあの人に 何を言えばよかったろう' },
    ]);
  });

  it('repeats a long (>=2.6s) chord at the start of the next line when it rings >1.2s across the barline', () => {
    const lrc = parseLrc(`[00:05.00] 最初のフレーズ
[00:08.50] 次のフレーズ`);
    const timeline: TimelineChordEvent[] = [
      { start: 5.0, end: 6.8, chord: 'C', beat: 1, confidence: 0.9 },
      { start: 6.8, end: 10.6, chord: 'G', beat: 5, confidence: 0.9 },
      { start: 10.6, end: 12.5, chord: 'D', beat: 9, confidence: 0.9 },
    ];
    const sections = pairLyricsWithTimeline(lrc, timeline, 0);
    expect(sections[0].lines[0].tokens.map((t) => t.chord).filter(Boolean)).toEqual(['C', 'G']);
    expect(sections[0].lines[1].tokens.map((t) => t.chord).filter(Boolean)).toEqual(['G', 'D']);
    // Line 1's G ends at midpoint 8.7 (max(8.5, (6.8+10.6)/2)), and line 2's G spans [8.7, 10.6]
    const line1G = sections[0].lines[0].tokens.find((t) => t.chord === 'G');
    const line2G = sections[0].lines[1].tokens.find((t) => t.chord === 'G');
    expect(line1G?.end).toBe(8.7);
    expect(line2G?.start).toBe(8.7);
    expect(line2G?.end).toBe(10.6);
  });

  it('snaps Latin lyric splits to word boundaries so words are never torn mid-word', () => {
    const lrc = parseLrc(`[00:16.06] Aku tak ingin kau menangis bersedih
[00:23.66] Sudahi air mata darimu`);
    const timeline: TimelineChordEvent[] = [
      { start: 16.62, end: 18.77, chord: 'E', beat: 1, confidence: 0.88 },
      { start: 18.77, end: 19.96, chord: 'G#m', beat: 4, confidence: 0.88 },
      { start: 19.96, end: 22.10, chord: 'C#m', beat: 6, confidence: 0.88 },
      { start: 22.10, end: 24.01, chord: 'G#m', beat: 9, confidence: 0.88 },
      { start: 24.01, end: 26.39, chord: 'A', beat: 11, confidence: 0.88 },
      { start: 26.39, end: 27.82, chord: 'E', beat: 14, confidence: 0.88 },
      { start: 27.82, end: 31.87, chord: 'B', beat: 16, confidence: 0.88 },
    ];
    const sections = pairLyricsWithTimeline(lrc, timeline, 0);
    const line1Lyrics = sections[0].lines[0].tokens.map((t) => t.lyric);
    const line2Lyrics = sections[0].lines[1].tokens.map((t) => t.lyric);
    // Every token boundary must fall on a space/word start (never inside a word like "Ak" + "u" or "ingi" + "n")
    expect(line1Lyrics.join('')).toBe('Aku tak ingin kau menangis bersedih');
    expect(line2Lyrics.join('')).toBe('Sudahi air mata darimu');
    for (const slice of [...line1Lyrics.slice(0, -1), ...line2Lyrics.slice(0, -1)]) {
      if (slice.length > 0) {
        expect(slice.endsWith(' ')).toBe(true);
      }
    }
  });

  it('does not prepend a long turnaround chord tail (<1.6s or <30% remaining) onto the next lyric line', () => {
    const lrc = parseLrc(`[00:53.98] Dengarkan, dengarkan aku
[01:05.07] Hanya satu pintaku, untukmu dan hidupmu`);
    const timeline: TimelineChordEvent[] = [
      { start: 53.08, end: 54.98, chord: 'C#m', beat: 1, confidence: 0.88 },
      { start: 54.98, end: 58.80, chord: 'F#m', beat: 3, confidence: 0.88 },
      { start: 58.80, end: 66.42, chord: 'B', beat: 8, confidence: 0.88 },
      { start: 66.42, end: 68.33, chord: 'C#m', beat: 18, confidence: 0.88 },
      { start: 68.33, end: 70.23, chord: 'G#m', beat: 20, confidence: 0.88 },
      { start: 70.23, end: 72.14, chord: 'A', beat: 23, confidence: 0.88 },
      { start: 72.14, end: 74.05, chord: 'E', beat: 25, confidence: 0.88 },
    ];
    const sections = pairLyricsWithTimeline(lrc, timeline, 0);
    const chorusLine = sections
      .flatMap((s) => s.lines)
      .find((l) => l.tokens.map((t) => t.lyric).join('').includes('Hanya'));
    expect(chorusLine).toBeDefined();
    expect(chorusLine!.tokens.map((t) => t.chord).filter(Boolean)).toEqual([
      'C#m',
      'G#m',
      'A',
      'E',
    ]);
  });
});

function evt(start: number, end: number, chord: string): TimelineChordEvent {
  return { start, end, chord, beat: 1, confidence: 1 };
}

describe('syncTimedLyricsWithTimeline', () => {
  it('places a chord on the active word during a melisma, not the charWeight midpoint', () => {
    // "Go" is held for 3.5s; the long word lasts 0.2s. A chord at 1.0s is on "Go",
    // while charWeight (~27% of the glyphs) would land on "supercalifragilistic".
    const line: TimedLyricLine = {
      startMs: 0,
      durMs: 3700,
      text: 'Go supercalifragilistic',
      romanization: 'goo',
      section: 'Verse',
      parts: [
        { startMs: 0, durMs: 3500, text: 'Go ' },
        { startMs: 3500, durMs: 200, text: 'supercalifragilistic' },
      ],
    };
    const sections = syncTimedLyricsWithTimeline(
      [line],
      [evt(1.0, 3.4, 'Em'), evt(3.55, 3.7, 'C')],
    );

    expect(sections).toHaveLength(1);
    expect(sections[0].name).toBe('Verse');
    expect(sections[0].lines[0].romanization).toBe('goo');
    expect(sections[0].lines[0].tokens).toEqual([
      { chord: 'Em', lyric: 'Go ', start: 1.0, end: 3.4 },
      { chord: 'C', lyric: 'supercalifragilistic', start: 3.55, end: 3.7 },
    ]);
    expect(sections[0].lines[0].tokens.map((t) => t.lyric).join('')).toBe(
      'Go supercalifragilistic',
    );
  });

  it('snaps a chord between parts to the nearest part start', () => {
    const sections = syncTimedLyricsWithTimeline(
      [
        {
          startMs: 0,
          durMs: 2200,
          text: 'one two',
          parts: [
            { startMs: 0, durMs: 1000, text: 'one ' },
            { startMs: 1300, durMs: 900, text: 'two' },
          ],
        },
      ],
      [evt(1.12, 1.8, 'G')],
    );
    const tokens = sections[0].lines[0].tokens;
    expect(tokens.find((t) => t.chord === 'G')?.lyric.startsWith('two')).toBe(true);
    expect(tokens.map((t) => t.lyric).join('')).toBe('one two');
  });

  it('preserves a non-empty romanization and omits blank values', () => {
    const sections = syncTimedLyricsWithTimeline(
      [
        {
          startMs: 0,
          durMs: 1000,
          text: 'あなた',
          romanization: '  anata  ',
          section: 'Verse',
          parts: [{ startMs: 0, durMs: 1000, text: 'あなた' }],
        },
        {
          startMs: 1200,
          durMs: 1000,
          text: 'が',
          romanization: '   ',
          section: 'Verse',
          parts: [{ startMs: 1200, durMs: 1000, text: 'が' }],
        },
        {
          startMs: 2400,
          durMs: 1000,
          text: '笑う',
          romanization: null,
          section: 'Verse',
          parts: [{ startMs: 2400, durMs: 1000, text: '笑う' }],
        },
      ],
      [evt(0.1, 0.9, 'C'), evt(1.3, 2.0, 'G'), evt(2.5, 3.2, 'Am')],
    );

    expect(sections).toHaveLength(1);
    expect(sections[0].lines[0].romanization).toBe('anata');
    expect(sections[0].lines[1].romanization).toBeUndefined();
    expect(sections[0].lines[2].romanization).toBeUndefined();
    expect(sections[0].lines.map((l) => l.tokens.map((t) => t.lyric).join(''))).toEqual([
      'あなた',
      'が',
      '笑う',
    ]);
  });

  it('groups consecutive section labels and restarts when the label changes', () => {
    const mk = (startMs: number, text: string, section: string): TimedLyricLine => ({
      startMs,
      durMs: 1000,
      text,
      section,
      parts: [{ startMs, durMs: 1000, text }],
    });
    const sections = syncTimedLyricsWithTimeline(
      [
        mk(0, 'one', 'Verse'),
        mk(1500, 'two', 'Verse'),
        mk(3000, 'three', 'Chorus'),
        mk(4500, 'four', 'Verse'),
      ],
      [evt(0.1, 1.2, 'C'), evt(1.6, 2.4, 'G'), evt(3.1, 4.0, 'Am'), evt(4.6, 5.4, 'F')],
    );

    expect(sections.map((s) => s.name)).toEqual(['Verse', 'Chorus', 'Verse']);
    expect(sections.every((s) => s.instrumental === false)).toBe(true);
    expect(sections[0].lines).toHaveLength(2);
    expect(sections[1].lines).toHaveLength(1);
    expect(sections[2].lines).toHaveLength(1);
    expect(sections[0].lines[0].tokens.find((t) => t.chord)?.chord).toBe('C');
    expect(sections[1].lines[0].tokens.find((t) => t.chord)?.chord).toBe('Am');
  });

  it('shifts part windows by offsetMs so a boundary chord changes words', () => {
    const line: TimedLyricLine = {
      startMs: 0,
      durMs: 4000,
      text: 'Go supercalifragilistic',
      romanization: 'goo',
      section: 'Verse',
      parts: [
        { startMs: 0, durMs: 2000, text: 'Go ' },
        { startMs: 2000, durMs: 2000, text: 'supercalifragilistic' },
      ],
    };
    const timeline = [evt(2.1, 3.5, 'D')];

    const unshifted = syncTimedLyricsWithTimeline([line], timeline, 0);
    expect(unshifted[0].lines[0].start).toBe(0);
    expect(unshifted[0].lines[0].tokens.find((t) => t.chord === 'D')?.lyric).toBe(
      'supercalifragilistic',
    );

    const shifted = syncTimedLyricsWithTimeline([line], timeline, 500);
    expect(shifted[0].lines[0].start).toBeCloseTo(0.5, 3);
    expect(shifted[0].lines[0].romanization).toBe('goo');
    expect(shifted[0].lines[0].tokens.find((t) => t.chord === 'D')?.lyric.startsWith('Go ')).toBe(
      true,
    );
    expect(
      shifted[0].lines[0].tokens.some(
        (t) => t.chord === 'D' && t.lyric.startsWith('supercalifragilistic'),
      ),
    ).toBe(false);
  });

  it('falls back to charWeight when parts are missing or have no positive duration', () => {
    const timeline = [evt(1.0, 2.0, 'G')];
    const wordTimed = syncTimedLyricsWithTimeline(
      [
        {
          startMs: 0,
          durMs: 3700,
          text: 'Go supercalifragilistic',
          romanization: 'goo',
          parts: [
            { startMs: 0, durMs: 3500, text: 'Go ' },
            { startMs: 3500, durMs: 200, text: 'supercalifragilistic' },
          ],
        },
      ],
      timeline,
    );
    const fallback = syncTimedLyricsWithTimeline(
      [
        {
          startMs: 0,
          durMs: 3700,
          text: 'Go supercalifragilistic',
          romanization: 'goo',
          parts: [],
        },
      ],
      timeline,
    );
    const zeroDur = syncTimedLyricsWithTimeline(
      [
        {
          startMs: 0,
          durMs: 3700,
          text: 'Go supercalifragilistic',
          parts: [
            { startMs: 0, durMs: 0, text: 'Go ' },
            { startMs: 0, durMs: 0, text: 'supercalifragilistic' },
          ],
        },
      ],
      timeline,
    );

    expect(wordTimed[0].lines[0].tokens.find((t) => t.chord === 'G')?.lyric.startsWith('Go ')).toBe(
      true,
    );
    const fallbackChord = fallback[0].lines[0].tokens.find((t) => t.chord === 'G');
    expect(fallbackChord?.lyric.startsWith('supercalifragilistic')).toBe(true);
    expect(fallback[0].lines[0].tokens.map((t) => t.lyric).join('')).toBe(
      'Go supercalifragilistic',
    );
    expect(fallback[0].lines[0].romanization).toBe('goo');
    expect(fallback[0].name).toBe('Section 1');
    expect(zeroDur[0].lines[0].tokens.find((t) => t.chord === 'G')?.lyric).toBe(
      fallbackChord?.lyric,
    );
  });

  it('spreads a single coarse timed part across chords instead of bunching on the first', () => {
    // v0.2.0 dumped "僕は信じてるから" onto B and left Em/Bm blank.
    const sections = syncTimedLyricsWithTimeline(
      [
        {
          startMs: 23000,
          durMs: 4000,
          text: '僕は信じてるから',
          romanization: 'boku wa shinjiteru kara',
          section: 'Verse',
          parts: [{ startMs: 23000, durMs: 4000, text: '僕は信じてるから' }],
        },
      ],
      [evt(23, 24, 'B'), evt(24, 26, 'Em'), evt(26, 27, 'Bm')],
    );

    const line = sections[0].lines[0];
    expect(line.romanization).toBe('boku wa shinjiteru kara');
    expect(line.tokens).toEqual([
      { chord: 'B', lyric: '僕', start: 23, end: 24 },
      { chord: 'Em', lyric: 'は信じて', start: 24, end: 26 },
      { chord: 'Bm', lyric: 'るから', start: 26, end: 27 },
    ]);
    expect(line.tokens.map((t) => t.lyric).join('')).toBe('僕は信じてるから');
    expect(line.tokens.every((t) => t.chord && t.lyric.length > 0)).toBe(true);
  });

  it('spreads several chords that land inside one long word-timed part', () => {
    const sections = syncTimedLyricsWithTimeline(
      [
        {
          startMs: 23000,
          durMs: 5500,
          text: '僕は信じてるからよ',
          romanization: 'boku',
          section: 'Chorus',
          parts: [
            { startMs: 23000, durMs: 4000, text: '僕は信じてるから' },
            { startMs: 27000, durMs: 1500, text: 'よ' },
          ],
        },
      ],
      [evt(23, 24, 'B'), evt(24, 26, 'Em'), evt(26, 27, 'Bm'), evt(27.2, 28.5, 'C')],
    );

    const line = sections[0].lines[0];
    expect(line.romanization).toBe('boku');
    expect(line.tokens).toEqual([
      { chord: 'B', lyric: '僕', start: 23, end: 24 },
      { chord: 'Em', lyric: 'は信じて', start: 24, end: 26 },
      { chord: 'Bm', lyric: 'るから', start: 26, end: 27 },
      { chord: 'C', lyric: 'よ', start: 27.2, end: 28.5 },
    ]);
    expect(line.tokens.filter((t) => t.chord).every((t) => t.lyric.length > 0)).toBe(true);
    expect(line.tokens.map((t) => t.lyric).join('')).toBe('僕は信じてるからよ');
  });

  it('turns instrumental lines into instrumental sections and skips empty gap markers', () => {
    const sections = syncTimedLyricsWithTimeline(
      [
        {
          startMs: 0,
          durMs: 4000,
          text: '',
          parts: [],
          instrumental: true,
          section: 'Intro',
        },
        {
          startMs: 4000,
          durMs: 2000,
          text: 'Sing',
          section: 'Verse',
          romanization: 'singu',
          parts: [{ startMs: 4000, durMs: 2000, text: 'Sing' }],
        },
        {
          startMs: 7000,
          durMs: 0,
          text: '',
          parts: [],
          instrumental: true,
        },
        {
          startMs: 8000,
          durMs: 2000,
          text: 'Again',
          section: 'Verse',
          parts: [{ startMs: 8000, durMs: 2000, text: 'Again' }],
        },
      ],
      [evt(0.5, 2.0, 'C'), evt(2.0, 3.8, 'G'), evt(4.2, 5.5, 'Am'), evt(8.2, 9.5, 'F')],
    );

    expect(sections.map((s) => s.name)).toEqual(['Intro', 'Verse', 'Verse']);
    expect(sections[0].instrumental).toBe(true);
    expect(sections[0].lines[0].tokens.map((t) => t.chord)).toEqual(['C', 'G']);
    expect(sections[1].instrumental).toBe(false);
    expect(sections[1].lines[0].tokens.find((t) => t.chord)?.chord).toBe('Am');
    expect(sections[1].lines[0].romanization).toBe('singu');
    expect(sections[2].lines[0].tokens.find((t) => t.chord)?.chord).toBe('F');
    expect(sections.some((s) => s.lines.length === 0)).toBe(false);
  });

  it('exposes word-sync metadata on KordoraSongMeta', () => {
    const meta: KordoraSongMeta = {
      title: 'T',
      artist: 'A',
      defaultKey: 'C',
      defaultBpm: 120,
      defaultTimeSig: '4/4',
      capo: 0,
      source: 'youtube',
      lyricsSource: 'unison',
      lyricsSyncType: 'word',
      timedLyrics: [],
      unisonCredit: { videoId: 'abc', submitterName: 'Ada', submitterKeyId: null },
    };
    expect(meta.lyricsSyncType).toBe('word');
    expect(meta.lyricsSource).toBe('unison');
    expect(meta.unisonCredit?.videoId).toBe('abc');
    expect(meta.timedLyrics).toEqual([]);
  });

  it('never splits inside a Latin word on mixed Japanese + English lines', () => {
    const lines = parseLrc('[01:32.00]煌きを見つけて shooting star');
    const timeline: TimelineChordEvent[] = [
      evt(92.0, 95.0, 'D7'),
      evt(95.0, 99.0, 'G'),
    ];
    const sections = pairLyricsWithTimeline(lines, timeline);
    const lyricTokens = sections.flatMap((s) => s.lines).flatMap((l) => l.tokens);
    expect(lyricTokens.map((t) => t.lyric).join('')).toBe('煌きを見つけて shooting star');
    for (const tok of lyricTokens) {
      expect(tok.lyric).not.toMatch(/sh$/i);
      expect(tok.lyric).not.toMatch(/^ooting/i);
    }
  });
});
