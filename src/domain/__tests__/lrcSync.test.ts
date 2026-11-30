import { describe, expect, it } from 'vitest';
import { pairLyricsWithTimeline, parseLrc } from '../lrcSync';
import type { TimelineChordEvent } from '../types';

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
});
