import { describe, expect, it } from 'vitest';
import {
  TUNING_PRESETS,
  buildChord,
  computeDiagram,
  detectChordFromFrets,
  findVoicings,
  getScalePositions,
  parseChordSymbol,
  simplifyChordSymbol,
  transposeChordSymbol,
} from '../musicEngine';

describe('Music Domain Engine', () => {
  it('parses and transposes standard, altered, and slash chords', () => {
    expect(parseChordSymbol('C#m7')).toEqual({
      root: 1,
      qualKey: 'm7',
      bass: undefined,
    });
    expect(parseChordSymbol('D/F#')).toEqual({
      root: 2,
      qualKey: 'maj',
      bass: 6,
    });
    expect(parseChordSymbol('Bb')).toEqual({
      root: 10,
      qualKey: 'maj',
      bass: undefined,
    });

    expect(transposeChordSymbol('C#m7', 2)).toBe('D#m7');
    expect(transposeChordSymbol('D/F#', 2)).toBe('E/G#');
    expect(transposeChordSymbol('Am', -2)).toBe('Gm');
    expect(transposeChordSymbol('N.C.', 3)).toBe('N.C.');
  });

  it('simplifies complex chords for Easy Mode', () => {
    expect(simplifyChordSymbol('Cmaj9')).toBe('C');
    expect(simplifyChordSymbol('Am11')).toBe('Am');
    expect(simplifyChordSymbol('G7sus4')).toBe('G7');
    expect(simplifyChordSymbol('D/F#')).toBe('D');
  });

  it('builds classic open and barre voicings in Standard tuning', () => {
    const standard = TUNING_PRESETS.standard;
    const cMaj = buildChord('C', standard);
    expect(cMaj?.frets).toEqual(['x', 3, 2, 0, 1, 0]);

    const fMaj = buildChord('F', standard);
    expect(fMaj?.frets).toEqual([1, 3, 3, 2, 1, 1]);
  });

  it('computes valid voicings dynamically for Drop D and DADGAD tunings', () => {
    const dropD = TUNING_PRESETS.dropD;
    const dVoicings = findVoicings(2, 'maj', dropD);
    expect(dVoicings.length).toBeGreaterThan(0);
    // All sounding pitches of the best voicing must belong to D major (D=2, F#=6, A=9)
    const topDropD = dVoicings[0];
    const pcs = topDropD.midiNotes.map((m) => m % 12);
    expect(pcs.every((pc) => [2, 6, 9].includes(pc))).toBe(true);
    expect(pcs).toContain(2);
    expect(pcs).toContain(6);
    expect(pcs).toContain(9);

    const dadgad = TUNING_PRESETS.dadgad;
    const gVoicings = findVoicings(7, 'maj', dadgad);
    expect(gVoicings.length).toBeGreaterThan(0);
    const gPcs = gVoicings[0].midiNotes.map((m) => m % 12);
    expect(gPcs.every((pc) => [7, 11, 2].includes(pc))).toBe(true);
  });

  it('detects chords in reverse from frets across different tunings', () => {
    const standard = TUNING_PRESETS.standard;
    const cMatches = detectChordFromFrets(['x', 3, 2, 0, 1, 0], standard);
    expect(cMatches[0]?.name).toBe('C');

    const amMatches = detectChordFromFrets(['x', 0, 2, 2, 1, 0], standard);
    expect(amMatches[0]?.name).toBe('Am');

    const dropDMatches = detectChordFromFrets([0, 0, 0, 2, 3, 2], TUNING_PRESETS.dropD);
    expect(dropDMatches[0]?.name).toBe('D');
  });

  it('mirrors diagram columns cleanly for first-class Left-Handed mode', () => {
    const right = computeDiagram(['x', 3, 2, 0, 1, 0], { leftHanded: false, rootPc: 0, tuning: TUNING_PRESETS.standard });
    const left = computeDiagram(['x', 3, 2, 0, 1, 0], { leftHanded: true, rootPc: 0, tuning: TUNING_PRESETS.standard });

    expect(right.leftHanded).toBe(false);
    expect(left.leftHanded).toBe(true);
    // Low E (stringIndex 0) is col 0 in right-handed, col 5 in left-handed
    const rightMute = right.markers.find((m) => m.stringIndex === 0);
    const leftMute = left.markers.find((m) => m.stringIndex === 0);
    expect(rightMute?.col).toBe(0);
    expect(leftMute?.col).toBe(5);
  });

  it('maps scale positions across fretboard for any tuning', () => {
    const positions12 = getScalePositions(0, 'majpent', TUNING_PRESETS.standard, 12);
    const cNotes12 = positions12.filter((p) => p.isRoot);
    expect(cNotes12).toHaveLength(6);
    expect(positions12.every((p) => [0, 2, 4, 7, 9].includes(p.pc))).toBe(true);

    const positions15 = getScalePositions(0, 'majpent', TUNING_PRESETS.standard, 15);
    expect(positions15.filter((p) => p.isRoot)).toHaveLength(8);
  });

  it('voices non-triad slash chords like G/F# and G/F without doubling the bass on string 1', () => {
    const gfSharp = buildChord('G/F#', TUNING_PRESETS.standard);
    expect(gfSharp).not.toBeNull();
    expect(gfSharp!.frets[0]).toBe(2);
    expect(gfSharp!.frets[5]).toBe(3);

    const gf = buildChord('G/F', TUNING_PRESETS.standard);
    expect(gf).not.toBeNull();
    expect(gf!.frets[0]).toBe(1);
    expect(gf!.frets[5]).toBe(3);
  });
});
