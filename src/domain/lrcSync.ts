import type {
  SongLineToken,
  SongSection,
  SongSectionLine,
  TimelineChordEvent,
} from './types';

export interface LrcLine {
  time: number;
  text: string;
}

const LRC_TAG_REGEX = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

export function parseLrc(rawLrc: string): LrcLine[] {
  const result: LrcLine[] = [];
  let globalOffsetSec = 0;

  for (const rawLine of rawLrc.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = /^\[offset:\s*([+-]?\d+)\s*\]$/i.exec(trimmed);
    if (offsetMatch) {
      globalOffsetSec = Number.parseInt(offsetMatch[1], 10) / 1000;
      continue;
    }

    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    LRC_TAG_REGEX.lastIndex = 0;
    while ((match = LRC_TAG_REGEX.exec(trimmed)) !== null) {
      const mins = Number.parseInt(match[1], 10);
      const secs = Number.parseInt(match[2], 10);
      const fracRaw = match[3] ?? '0';
      const frac = Number.parseInt(fracRaw.padEnd(3, '0'), 10) / 1000;
      timestamps.push(mins * 60 + secs + frac);
    }

    if (timestamps.length === 0) continue;
    const text = trimmed.replace(LRC_TAG_REGEX, '').trim();
    if (!text) continue;

    for (const ts of timestamps) {
      result.push({
        time: Math.max(0, Number((ts + globalOffsetSec).toFixed(3))),
        text,
      });
    }
  }

  result.sort((a, b) => a.time - b.time);
  return result;
}

function buildTokensForLine(
  text: string,
  lineStart: number,
  lineEnd: number,
  chords: readonly TimelineChordEvent[],
): SongLineToken[] {
  if (chords.length === 0) {
    return [{ lyric: text }];
  }

  const span = Math.max(0.5, lineEnd - lineStart);
  const chars = Array.from(text);
  const totalChars = Math.max(1, chars.length);

  // Map each chord to a character index proportionally
  const placements = chords.map((evt, idx) => {
    const ratio = Math.min(0.95, Math.max(0, (evt.start - lineStart) / span));
    let charIdx = Math.floor(ratio * totalChars);
    if (idx > 0) {
      // Ensure monotonically increasing split positions
      charIdx = Math.max(charIdx, 0);
    }
    return { charIdx, chord: evt.chord, start: evt.start };
  });

  // Deduplicate exact same charIdx by nudging forward when possible
  for (let i = 1; i < placements.length; i++) {
    if (placements[i].charIdx <= placements[i - 1].charIdx) {
      placements[i].charIdx = Math.min(totalChars, placements[i - 1].charIdx + 1);
    }
  }

  const tokens: SongLineToken[] = [];
  let cursor = 0;

  if (placements[0].charIdx > 0) {
    tokens.push({ lyric: chars.slice(0, placements[0].charIdx).join('') });
    cursor = placements[0].charIdx;
  }

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const nextIdx =
      i + 1 < placements.length ? placements[i + 1].charIdx : totalChars;
    const sliceEnd = Math.max(cursor, nextIdx);
    const lyricSlice = chars.slice(cursor, sliceEnd).join('');
    tokens.push({
      chord: p.chord,
      lyric: lyricSlice,
      start: p.start,
    });
    cursor = sliceEnd;
  }

  if (cursor < totalChars) {
    tokens.push({ lyric: chars.slice(cursor).join('') });
  }

  return tokens;
}

function buildInstrumentalSection(
  name: string,
  chords: readonly TimelineChordEvent[],
): SongSection {
  const lines: SongSectionLine[] = [];
  for (let i = 0; i < chords.length; i += 8) {
    const chunk = chords.slice(i, i + 8);
    lines.push({
      start: chunk[0]?.start,
      tokens: chunk.map((c) => ({
        chord: c.chord,
        lyric: '',
        start: c.start,
      })),
    });
  }
  return {
    name,
    instrumental: true,
    timelineRef:
      chords.length > 0
        ? { start: chords[0].start, end: chords[chords.length - 1].end }
        : undefined,
    lines,
  };
}

export function pairLyricsWithTimeline(
  lrcLines: readonly LrcLine[],
  timeline: readonly TimelineChordEvent[],
  offsetMs = 0,
): SongSection[] {
  if (lrcLines.length === 0) return [];
  const offsetSec = offsetMs / 1000;
  const shifted = lrcLines.map((l) => ({
    time: Math.max(0, Number((l.time + offsetSec).toFixed(3))),
    text: l.text,
  }));

  const sections: SongSection[] = [];
  const usedIndices = new Set<number>();

  // 1. Intro chords before the first lyric line (with 0.6s tolerance)
  const firstLyricStart = shifted[0].time;
  const introChords: TimelineChordEvent[] = [];
  timeline.forEach((evt, idx) => {
    if (evt.start < firstLyricStart - 0.6) {
      introChords.push(evt);
      usedIndices.add(idx);
    }
  });
  if (introChords.length > 0) {
    sections.push(buildInstrumentalSection('Intro', introChords));
  }

  // 2. Pair lyric lines and split sections on instrumental breaks (> 7s gap)
  let sectionNum = 1;
  let currentLines: SongSectionLine[] = [];

  for (let i = 0; i < shifted.length; i++) {
    const lineStart = shifted[i].time;
    const rawNext =
      i + 1 < shifted.length
        ? shifted[i + 1].time
        : (timeline[timeline.length - 1]?.end ?? lineStart + 6);
    const gap = rawNext - lineStart;
    const lineEnd = gap > 7 ? lineStart + 5.5 : rawNext;

    const lineChords: TimelineChordEvent[] = [];
    timeline.forEach((evt, idx) => {
      if (usedIndices.has(idx)) return;
      if (evt.start >= lineStart - 0.6 && evt.start < lineEnd - 0.15) {
        lineChords.push(evt);
        usedIndices.add(idx);
      }
    });

    currentLines.push({
      start: lineStart,
      tokens: buildTokensForLine(shifted[i].text, lineStart, lineEnd, lineChords),
    });

    // If there is a long instrumental gap before the next lyric line, flush section + add Interlude
    if (i + 1 < shifted.length && gap > 7) {
      sections.push({
        name: `Section ${sectionNum++}`,
        instrumental: false,
        lines: currentLines,
      });
      currentLines = [];

      const interludeChords: TimelineChordEvent[] = [];
      timeline.forEach((evt, idx) => {
        if (usedIndices.has(idx)) return;
        if (evt.start >= lineEnd - 0.15 && evt.start < rawNext - 0.6) {
          interludeChords.push(evt);
          usedIndices.add(idx);
        }
      });
      if (interludeChords.length > 0) {
        sections.push(buildInstrumentalSection('Interlude', interludeChords));
      }
    }
  }

  if (currentLines.length > 0) {
    sections.push({
      name: `Section ${sectionNum}`,
      instrumental: false,
      lines: currentLines,
    });
  }

  // 3. Outro chords remaining after the last lyric line
  const outroChords: TimelineChordEvent[] = [];
  timeline.forEach((evt, idx) => {
    if (!usedIndices.has(idx)) {
      outroChords.push(evt);
    }
  });
  if (outroChords.length > 0) {
    sections.push(buildInstrumentalSection('Outro', outroChords));
  }

  return sections;
}
