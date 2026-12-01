import type { TimelineChordEvent } from './types';

export interface TimelineEditResult {
  timeline: TimelineChordEvent[];
  nextSelectedIdx: number | null;
}

export function replaceTimelineChord(
  timeline: readonly TimelineChordEvent[],
  idx: number,
  soundingChord: string,
): TimelineEditResult {
  if (idx < 0 || idx >= timeline.length || !soundingChord.trim()) {
    return { timeline: [...timeline], nextSelectedIdx: idx };
  }
  const updated = timeline.map((evt, i) =>
    i === idx
      ? { ...evt, chord: soundingChord.trim(), isUserEdited: true, confidence: 1 }
      : evt,
  );
  return { timeline: updated, nextSelectedIdx: idx };
}

export function deleteTimelineChord(
  timeline: readonly TimelineChordEvent[],
  idx: number,
): TimelineEditResult {
  if (idx < 0 || idx >= timeline.length) {
    return { timeline: [...timeline], nextSelectedIdx: null };
  }
  const updated = timeline.filter((_, i) => i !== idx);
  return { timeline: updated, nextSelectedIdx: null };
}

export function mergeTimelineChord(
  timeline: readonly TimelineChordEvent[],
  idx: number,
  direction: 'prev' | 'next',
): TimelineEditResult {
  if (idx < 0 || idx >= timeline.length) {
    return { timeline: [...timeline], nextSelectedIdx: null };
  }
  if (direction === 'prev') {
    if (idx === 0) return { timeline: [...timeline], nextSelectedIdx: idx };
    const updated = timeline
      .map((evt, i) =>
        i === idx - 1
          ? { ...evt, end: timeline[idx].end, isUserEdited: true }
          : evt,
      )
      .filter((_, i) => i !== idx);
    return { timeline: updated, nextSelectedIdx: idx - 1 };
  }

  if (idx + 1 >= timeline.length) {
    return { timeline: [...timeline], nextSelectedIdx: idx };
  }
  const updated = timeline
    .map((evt, i) =>
      i === idx
        ? { ...evt, end: timeline[idx + 1].end, isUserEdited: true }
        : evt,
    )
    .filter((_, i) => i !== idx + 1);
  return { timeline: updated, nextSelectedIdx: idx };
}

export function insertTimelineChordAfter(
  timeline: readonly TimelineChordEvent[],
  idx: number,
  soundingChord: string,
): TimelineEditResult {
  if (idx < 0 || idx >= timeline.length || !soundingChord.trim()) {
    return { timeline: [...timeline], nextSelectedIdx: idx };
  }
  const evt = timeline[idx];
  const span = evt.end - evt.start;
  const mid =
    span >= 0.2
      ? Number(((evt.start + evt.end) / 2).toFixed(2))
      : Number((evt.start + 0.25).toFixed(2));
  const insertedEnd = Math.max(evt.end, Number((mid + 0.25).toFixed(2)));

  const firstHalf: TimelineChordEvent = { ...evt, end: mid };
  const secondHalf: TimelineChordEvent = {
    ...evt,
    start: mid,
    end: insertedEnd,
    chord: soundingChord.trim(),
    isUserEdited: true,
    confidence: 1,
  };

  const updated = [
    ...timeline.slice(0, idx),
    firstHalf,
    secondHalf,
    ...timeline.slice(idx + 1),
  ];
  return { timeline: updated, nextSelectedIdx: idx + 1 };
}

export function shiftTimelineChordStart(
  timeline: readonly TimelineChordEvent[],
  idx: number,
  deltaSec: number,
): TimelineEditResult {
  if (idx < 0 || idx >= timeline.length || deltaSec === 0) {
    return { timeline: [...timeline], nextSelectedIdx: idx };
  }
  const evt = timeline[idx];
  const minStart = idx > 0 ? Number((timeline[idx - 1].start + 0.15).toFixed(2)) : 0;
  const maxStart = Number((evt.end - 0.15).toFixed(2));
  const nextStart = Math.max(
    minStart,
    Math.min(maxStart, Number((evt.start + deltaSec).toFixed(2))),
  );
  if (nextStart === evt.start) {
    return { timeline: [...timeline], nextSelectedIdx: idx };
  }

  const updated = timeline.map((item, i) => {
    if (i === idx) {
      return { ...item, start: nextStart, isUserEdited: true };
    }
    if (i === idx - 1 && (Math.abs(item.end - evt.start) < 0.08 || item.end > nextStart)) {
      return { ...item, end: nextStart };
    }
    return item;
  });

  return { timeline: updated, nextSelectedIdx: idx };
}
