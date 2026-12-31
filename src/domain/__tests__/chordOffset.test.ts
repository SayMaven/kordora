import { describe, expect, it } from 'vitest';
import { findAdjacentChordStart, shiftTimelineByOffset } from '../chordOffset';
import type { TimelineChordEvent } from '../types';

const SAMPLE: TimelineChordEvent[] = [
  { start: 10, end: 12, chord: 'G', beat: 1, subBeat: 0, confidence: 0.9 },
  { start: 12, end: 14.5, chord: 'D', beat: 3, confidence: 0.8, isUserEdited: true },
  { start: 14.5, end: 16, chord: 'Em', beat: 5, confidence: 0.7 },
];

describe('shiftTimelineByOffset', () => {
  it('returns the same array reference when the offset is zero', () => {
    expect(shiftTimelineByOffset(SAMPLE, 0)).toBe(SAMPLE);
    const empty: TimelineChordEvent[] = [];
    expect(shiftTimelineByOffset(empty, 0)).toBe(empty);
  });

  it('does not clamp or copy when the offset is zero, even if a chord is already invalid', () => {
    const weird: TimelineChordEvent[] = [
      { start: -1, end: -0.9, chord: 'C', beat: 1, confidence: 1 },
    ];
    expect(shiftTimelineByOffset(weird, 0)).toBe(weird);
    expect(weird[0].start).toBe(-1);
  });

  it('shifts start and end and keeps every other field intact', () => {
    const shifted = shiftTimelineByOffset(SAMPLE, 1500);

    expect(shifted).not.toBe(SAMPLE);
    expect(shifted[0]).toEqual({
      start: 11.5,
      end: 13.5,
      chord: 'G',
      beat: 1,
      subBeat: 0,
      confidence: 0.9,
    });
    expect(shifted[1]).toEqual({
      start: 13.5,
      end: 16,
      chord: 'D',
      beat: 3,
      confidence: 0.8,
      isUserEdited: true,
    });
    expect(SAMPLE[0]).toEqual({
      start: 10,
      end: 12,
      chord: 'G',
      beat: 1,
      subBeat: 0,
      confidence: 0.9,
    });
  });

  it('clamps a negative offset so start stays at 0 and duration is at least 50ms', () => {
    const timeline: TimelineChordEvent[] = [
      { start: 0.02, end: 0.08, chord: 'C', beat: 1, confidence: 1 },
      { start: 1, end: 1.2, chord: 'F', beat: 2, confidence: 1 },
    ];

    const shifted = shiftTimelineByOffset(timeline, -500);

    expect(shifted[0].start).toBe(0);
    expect(shifted[0].end).toBeCloseTo(0.05, 5);
    expect(shifted[0].chord).toBe('C');
    expect(shifted[1].start).toBeCloseTo(0.5, 5);
    expect(shifted[1].end).toBeCloseTo(0.7, 5);
    expect(timeline[0].start).toBe(0.02);
    expect(timeline[0].end).toBe(0.08);
  });

  it('enforces a 50ms minimum duration when a positive shift would leave a collapsed chord', () => {
    const timeline: TimelineChordEvent[] = [
      { start: 1, end: 1.01, chord: 'Am', beat: 1, confidence: 0.5 },
    ];

    const shifted = shiftTimelineByOffset(timeline, 1000);

    expect(shifted[0].start).toBeCloseTo(2, 5);
    expect(shifted[0].end).toBeCloseTo(2.05, 5);
    expect(shifted[0]).toMatchObject({ chord: 'Am', beat: 1, confidence: 0.5 });
  });
});

describe('findAdjacentChordStart', () => {
  it('returns null when the timeline is empty', () => {
    expect(findAdjacentChordStart([], 1, 'next')).toBeNull();
    expect(findAdjacentChordStart([], 1, 'prev')).toBeNull();
  });

  it('returns the first start strictly greater than the playhead plus 50ms', () => {
    expect(findAdjacentChordStart(SAMPLE, 0, 'next')).toBe(10);
    expect(findAdjacentChordStart(SAMPLE, 10, 'next')).toBe(12);
    expect(findAdjacentChordStart(SAMPLE, 11.94, 'next')).toBe(12);
    expect(findAdjacentChordStart(SAMPLE, 11.96, 'next')).toBe(14.5);
    expect(findAdjacentChordStart(SAMPLE, 14.5, 'next')).toBeNull();
    expect(findAdjacentChordStart(SAMPLE, 20, 'next')).toBeNull();
  });

  it('restarts the current chord when it started more than 0.6s ago', () => {
    expect(findAdjacentChordStart(SAMPLE, 12.61, 'prev')).toBe(12);
    expect(findAdjacentChordStart(SAMPLE, 13, 'prev')).toBe(12);
    expect(findAdjacentChordStart(SAMPLE, 15.2, 'prev')).toBe(14.5);
  });

  it('jumps to the previous chord when the current one started within 0.6s', () => {
    expect(findAdjacentChordStart(SAMPLE, 12, 'prev')).toBe(10);
    expect(findAdjacentChordStart(SAMPLE, 12.6, 'prev')).toBe(10);
    expect(findAdjacentChordStart(SAMPLE, 14.5, 'prev')).toBe(12);
  });

  it('returns the first chord start when already on or before the first chord', () => {
    expect(findAdjacentChordStart(SAMPLE, 5, 'prev')).toBe(10);
    expect(findAdjacentChordStart(SAMPLE, 10, 'prev')).toBe(10);
    expect(findAdjacentChordStart(SAMPLE, 10.6, 'prev')).toBe(10);
    expect(findAdjacentChordStart(SAMPLE, 10.61, 'prev')).toBe(10);
  });
});
