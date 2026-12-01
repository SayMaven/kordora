import { describe, expect, it } from 'vitest';
import {
  deleteTimelineChord,
  insertTimelineChordAfter,
  mergeTimelineChord,
  replaceTimelineChord,
  shiftTimelineChordStart,
} from '../timelineEdit';
import type { TimelineChordEvent } from '../types';

const SAMPLE: TimelineChordEvent[] = [
  { start: 10, end: 11.76, chord: 'G#m7', beat: 1, confidence: 0.88 },
  { start: 11.76, end: 12.59, chord: 'B', beat: 3, confidence: 0.88 },
  { start: 12.59, end: 13.89, chord: 'E', beat: 5, confidence: 0.88 },
];

describe('timelineEdit helpers', () => {
  it('replaces a chord and marks it user-edited', () => {
    const res = replaceTimelineChord(SAMPLE, 1, 'F#');
    expect(res.timeline[1].chord).toBe('F#');
    expect(res.timeline[1].isUserEdited).toBe(true);
    expect(res.nextSelectedIdx).toBe(1);
  });

  it('deletes a chord segment', () => {
    const res = deleteTimelineChord(SAMPLE, 1);
    expect(res.timeline.map((e) => e.chord)).toEqual(['G#m7', 'E']);
    expect(res.nextSelectedIdx).toBeNull();
  });

  it('merges a chord into previous or next segment preserving end timestamp', () => {
    const mergePrev = mergeTimelineChord(SAMPLE, 1, 'prev');
    expect(mergePrev.timeline.map((e) => e.chord)).toEqual(['G#m7', 'E']);
    expect(mergePrev.timeline[0].end).toBe(12.59);
    expect(mergePrev.nextSelectedIdx).toBe(0);

    const mergeNext = mergeTimelineChord(SAMPLE, 0, 'next');
    expect(mergeNext.timeline.map((e) => e.chord)).toEqual(['G#m7', 'E']);
    expect(mergeNext.timeline[0].end).toBe(12.59);
    expect(mergeNext.nextSelectedIdx).toBe(0);
  });

  it('inserts a new chord by splitting the selected segment at midpoint', () => {
    const res = insertTimelineChordAfter(SAMPLE, 0, 'F#');
    expect(res.timeline).toHaveLength(4);
    expect(res.timeline[0]).toMatchObject({ chord: 'G#m7', start: 10, end: 10.88 });
    expect(res.timeline[1]).toMatchObject({ chord: 'F#', start: 10.88, end: 11.76, isUserEdited: true });
    expect(res.nextSelectedIdx).toBe(1);
  });

  it('shifts chord start time earlier or later and keeps adjacent boundary contiguous', () => {
    const earlier = shiftTimelineChordStart(SAMPLE, 1, -0.5);
    expect(earlier.timeline[1].start).toBe(11.26);
    expect(earlier.timeline[0].end).toBe(11.26);
    expect(earlier.timeline[1].isUserEdited).toBe(true);

    const later = shiftTimelineChordStart(SAMPLE, 1, 0.3);
    expect(later.timeline[1].start).toBe(12.06);
    expect(later.timeline[0].end).toBe(12.06);
  });
});
