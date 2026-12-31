import type { TimelineChordEvent } from './types';

/** Ignore chord starts this close to the playhead so Next does not re-hit the chord just entered. */
const NEXT_SKIP_SEC = 0.05;
/** Restart the current chord on Prev once playback is further than this into it. */
const PREV_RESTART_AFTER_SEC = 0.6;
/** Shortest chord after a shift, so a negative offset cannot collapse a segment. */
const MIN_CHORD_SEC = 0.05;

/**
 * Shift every timeline event by `offsetMs` without mutating the input.
 *
 * A zero offset returns the same array reference (no copy, no clamping).
 * Any other offset converts milliseconds to seconds, clamps each `start` to 0,
 * and keeps `end` at least 50ms after the clamped start. Other fields are copied through.
 */
export function shiftTimelineByOffset(
  timeline: readonly TimelineChordEvent[],
  offsetMs: number,
): TimelineChordEvent[] {
  if (offsetMs === 0) return timeline as TimelineChordEvent[];

  const deltaSec = offsetMs / 1000;
  return timeline.map((event) => {
    const start = Math.max(0, event.start + deltaSec);
    const end = Math.max(start + MIN_CHORD_SEC, event.end + deltaSec);
    return { ...event, start, end };
  });
}

/**
 * Start time to seek to for Prev/Next chord navigation.
 *
 * Next is the first event whose `start` is strictly greater than `currentTimeSec + 0.05`.
 * Prev restarts the current chord when it began more than 0.6s ago; otherwise it returns
 * the previous chord's start. Already on (or before) the first chord returns that chord's start.
 * An empty timeline returns null. The timeline is assumed to be in chronological order.
 */
export function findAdjacentChordStart(
  timeline: readonly TimelineChordEvent[],
  currentTimeSec: number,
  direction: 'prev' | 'next',
): number | null {
  if (timeline.length === 0) return null;

  if (direction === 'next') {
    const threshold = currentTimeSec + NEXT_SKIP_SEC;
    for (const event of timeline) {
      if (event.start > threshold) return event.start;
    }
    return null;
  }

  let currentIdx = -1;
  for (let i = 0; i < timeline.length; i++) {
    if (timeline[i].start <= currentTimeSec) currentIdx = i;
    else break;
  }

  if (currentIdx < 0) return timeline[0].start;

  const current = timeline[currentIdx];
  if (currentTimeSec - current.start > PREV_RESTART_AFTER_SEC) return current.start;
  if (currentIdx === 0) return timeline[0].start;
  return timeline[currentIdx - 1].start;
}
