import { describe, expect, it } from 'vitest';
import {
  extractPlainLyrics,
  parseChordProToSong,
  songToChordPro,
  transposeSong,
} from '../songFormat';

const SAMPLE_CHORDPRO = `{title: Malam Akustik}
{artist: Kordora}
{key: G}
{bpm: 92}
{capo: 2}

{comment: Intro}
[G] [D/F#] [Em7] [Cadd9]

{comment: Verse 1}
[G]Senja turun [D/F#]di ruang sunyi
[Em7]Petik senar [Cadd9]pelan sekali`;

describe('Unified Song Format & ChordPro Parser', () => {
  it('parses ChordPro metadata, instrumental sections, and lyric-chord tokens into v1.0 KordoraSong', () => {
    const song = parseChordProToSong(SAMPLE_CHORDPRO);

    expect(song.formatVersion).toBe('1.0');
    expect(song.meta.title).toBe('Malam Akustik');
    expect(song.meta.artist).toBe('Kordora');
    expect(song.meta.defaultKey).toBe('G');
    expect(song.meta.defaultBpm).toBe(92);
    expect(song.meta.capo).toBe(2);

    expect(song.sections).toHaveLength(2);
    expect(song.sections[0].name).toBe('Intro');
    expect(song.sections[0].instrumental).toBe(true);
    expect(song.sections[0].lines[0].tokens.map((t) => t.chord)).toEqual([
      'G',
      'D/F#',
      'Em7',
      'Cadd9',
    ]);

    expect(song.sections[1].name).toBe('Verse 1');
    expect(song.sections[1].instrumental).toBe(false);
    expect(song.sections[1].lines[0].tokens).toEqual([
      { chord: 'G', lyric: 'Senja turun ' },
      { chord: 'D/F#', lyric: 'di ruang sunyi' },
    ]);
  });

  it('extracts clean plain lyrics for SQLite FTS5 indexing', () => {
    const song = parseChordProToSong(SAMPLE_CHORDPRO);
    const lyrics = extractPlainLyrics(song);
    expect(lyrics).toContain('Senja turun di ruang sunyi');
    expect(lyrics).toContain('Petik senar pelan sekali');
    expect(lyrics).not.toContain('[G]');
  });

  it('transposes song sections and timeline consistently and round-trips to ChordPro', () => {
    const song = parseChordProToSong(SAMPLE_CHORDPRO);
    song.timeline = [
      { start: 0, end: 2, chord: 'G', beat: 1, confidence: 0.92 },
      { start: 2, end: 4, chord: 'D/F#', beat: 5, confidence: 0.85 },
    ];

    const transposed = transposeSong(song, 2);
    expect(transposed.meta.defaultKey).toBe('A');
    expect(transposed.timeline[0].chord).toBe('A');
    expect(transposed.timeline[1].chord).toBe('E/G#');
    expect(transposed.sections[1].lines[0].tokens[0].chord).toBe('A');
    expect(transposed.sections[1].lines[0].tokens[1].chord).toBe('E/G#');

    const exported = songToChordPro(transposed);
    expect(exported).toContain('{title: Malam Akustik}');
    expect(exported).toContain('{key: A}');
    expect(exported).toContain('{define: A base-fret 1 frets');
    expect(exported).toContain('{define: E/G# base-fret');
    expect(exported).toContain('[A]Senja turun [E/G#]di ruang sunyi');
  });
});
