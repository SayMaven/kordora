import type {
  SongLineToken,
  SongSection,
  SongSectionLine,
  TimedLyricLine,
  TimedLyricPart,
  TimelineChordEvent,
} from './types';

export interface LrcLine {
  time: number;
  text: string;
}

const LRC_TAG_REGEX = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

const CREDIT_PREFIX_REGEX =
  /^(?:作詞|作词|作曲|編曲|编曲|歌と演奏|歌|唄|演唱|演奏|制作人|製作|制作|詞|词|曲|プロデューサー|ギター|ベース|ドラム|ボーカル|混音|母带|录音|和声|吉他|贝斯|鼓|键盘|弦乐|lyrics(?:\s+by)?|music(?:\s+by)?|arranged\s+by|composed\s+by|composer|lyricist|arranger|producer|vocal|title|artist|album)\s*[:：]/i;

const TIE_IN_BANNER_REGEX =
  /^(?:映画|ドラマ|テレビ|TV|アニメ|CM)[「『【].+[」』】].*(?:主題歌|テーマ|ソング|OP|ED)\s*$/;

function isLrcCreditOrMetaLine(text: string, timeSec: number): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (CREDIT_PREFIX_REGEX.test(trimmed)) return true;
  if (TIE_IN_BANNER_REGEX.test(trimmed)) return true;
  if (timeSec <= 5 && /^[^-–—]{1,40}\s[-–—]\s[^-–—]{1,40}$/.test(trimmed)) {
    return true;
  }
  return false;
}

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
      const timeSec = Math.max(0, Number((ts + globalOffsetSec).toFixed(3)));
      if (isLrcCreditOrMetaLine(text, timeSec)) continue;
      result.push({
        time: timeSec,
        text,
      });
    }
  }

  result.sort((a, b) => a.time - b.time);
  return result;
}

const LINE_LEAD_TOLERANCE_SEC = 0.22;
const DOWNBEAT_RING_LEAD_SEC = 0.38;
const DOWNBEAT_RING_MIN_OVERLAP_SEC = 0.8;
const LINE_TAIL_TOLERANCE_SEC = 0.15;
const INTERLUDE_GAP_THRESHOLD_SEC = 8.5;

function charWeight(ch: string): number {
  if (/[\s、。・….,!?「」"'()-]/.test(ch)) return 0.25;
  if (/[ぁぃぅぇぉゃゅょっゎァィゥェォャュョッヮー]/.test(ch)) return 0.5;
  if (/[\u4e00-\u9faf\u3400-\u4dbf]/.test(ch)) return 2.0;
  if (/[\u3040-\u30ff]/.test(ch)) return 1.0;
  return 0.65;
}

function getCharWeights(chars: readonly string[]): number[] {
  return chars.map(charWeight);
}

function estimateVocalCapSec(text: string): number {
  const weightSum = getCharWeights(Array.from(text)).reduce((a, b) => a + b, 0);
  return Math.min(10.5, Math.max(2.6, weightSum * 0.45));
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

  const chars = Array.from(text);
  const totalChars = Math.max(1, chars.length);
  const isWordDelimited =
    /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(text) &&
    !/[\u3040-\u30ff\u4e00-\u9fff]/.test(text) &&
    /\s/.test(text);

  const wordStarts: number[] = [];
  if (isWordDelimited) {
    for (let i = 0; i < chars.length; i++) {
      if (!/\s/.test(chars[i]) && (i === 0 || /\s/.test(chars[i - 1]))) {
        wordStarts.push(i);
      }
    }
  }

  const weights = getCharWeights(chars);
  const cumulativeWeights: number[] = [];
  let totalWeight = 0;
  for (const w of weights) {
    totalWeight += w;
    cumulativeWeights.push(totalWeight);
  }
  totalWeight = Math.max(0.5, totalWeight);

  const rawSpan = Math.max(0.5, lineEnd - lineStart);
  const lastChordOffset = Math.max(0, chords[chords.length - 1].start - lineStart);
  const estimatedVocalSpan = Math.max(2.0, totalWeight * 0.42);
  const span = Math.min(rawSpan, Math.max(estimatedVocalSpan, lastChordOffset + 0.45));

  const isLatinWordChar = (ch: string) => /[A-Za-zÀ-ÖØ-öø-ÿ0-9'’-]/.test(ch);

  const snapOutsideLatinWord = (idx: number, preferForward = false): number => {
    if (idx <= 0 || idx >= totalChars) return idx;
    if (!isLatinWordChar(chars[idx]) || !isLatinWordChar(chars[idx - 1])) return idx;
    let start = idx;
    while (start > 0 && isLatinWordChar(chars[start - 1])) start--;
    let end = idx;
    while (end < totalChars && isLatinWordChar(chars[end])) end++;
    if (preferForward) return end;
    return idx - start <= end - idx ? start : end;
  };

  const snapToWordStart = (idx: number): number => {
    if (!isWordDelimited || wordStarts.length === 0) {
      return snapOutsideLatinWord(idx);
    }
    let best = wordStarts[0];
    let bestDist = Math.abs(idx - best);
    for (let k = 1; k < wordStarts.length; k++) {
      const d = Math.abs(idx - wordStarts[k]);
      if (d < bestDist) {
        bestDist = d;
        best = wordStarts[k];
      }
    }
    return best;
  };

  // Map each chord to a character index using mora/character-weighted timeline
  const placements = chords.map((evt) => {
    const ratio = Math.min(0.98, Math.max(0, (evt.start - lineStart) / span));
    const targetWeight = ratio * totalWeight;
    let charIdx = cumulativeWeights.findIndex((cw) => cw >= targetWeight);
    if (charIdx < 0) charIdx = totalChars - 1;
    charIdx = snapToWordStart(charIdx);
    return { charIdx, chord: evt.chord, start: evt.start, end: evt.end };
  });

  // Deduplicate exact same charIdx by nudging forward to the next word start (or char for CJK,
  // never landing inside a Latin word on mixed Japanese + English lines).
  for (let i = 1; i < placements.length; i++) {
    if (placements[i].charIdx <= placements[i - 1].charIdx) {
      if (isWordDelimited) {
        const nextWord = wordStarts.find((ws) => ws > placements[i - 1].charIdx);
        placements[i].charIdx = nextWord !== undefined ? nextWord : totalChars;
      } else {
        const nudged = Math.min(totalChars, placements[i - 1].charIdx + 1);
        placements[i].charIdx = snapOutsideLatinWord(nudged, true);
      }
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
      end: p.end,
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
        end: c.end,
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

function isChordAtLineStart(evt: TimelineChordEvent, lineStart: number): boolean {
  if (evt.start >= lineStart - LINE_LEAD_TOLERANCE_SEC) return true;
  return (
    evt.start >= lineStart - DOWNBEAT_RING_LEAD_SEC &&
    evt.end > lineStart + DOWNBEAT_RING_MIN_OVERLAP_SEC
  );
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

  // 1. Intro chords before the first lyric line (leave downbeat-ringing chords for line 1)
  const firstLyricStart = shifted[0].time;
  const introChords: TimelineChordEvent[] = [];
  timeline.forEach((evt, idx) => {
    if (!isChordAtLineStart(evt, firstLyricStart) && evt.start < firstLyricStart) {
      introChords.push(evt);
      usedIndices.add(idx);
    }
  });
  if (introChords.length > 0) {
    sections.push(buildInstrumentalSection('Intro', introChords));
  }

  // 2. Pair lyric lines and split sections on instrumental breaks
  let sectionNum = 1;
  let currentLines: SongSectionLine[] = [];

  for (let i = 0; i < shifted.length; i++) {
    const lineStart = shifted[i].time;
    const isLastLine = i + 1 >= shifted.length;
    const rawNext = !isLastLine
      ? shifted[i + 1].time
      : (timeline[timeline.length - 1]?.end ?? lineStart + 6);
    const gap = rawNext - lineStart;
    const vocalCapEnd = Math.min(rawNext, lineStart + estimateVocalCapSec(shifted[i].text));

    let lineEnd = rawNext;
    let pendingInterludeChords: TimelineChordEvent[] = [];

    if (isLastLine) {
      lineEnd = vocalCapEnd;
    } else if (gap > INTERLUDE_GAP_THRESHOLD_SEC && rawNext - vocalCapEnd > 2.0) {
      const candidateInterlude = timeline.filter(
        (evt, idx) =>
          !usedIndices.has(idx) &&
          evt.start >= vocalCapEnd - LINE_TAIL_TOLERANCE_SEC &&
          !isChordAtLineStart(evt, rawNext) &&
          evt.start < rawNext,
      );
      if (gap > 12 || candidateInterlude.length >= 3) {
        lineEnd = vocalCapEnd;
        pendingInterludeChords = candidateInterlude;
      }
    }

    const lineChords: TimelineChordEvent[] = [];
    timeline.forEach((evt, idx) => {
      if (usedIndices.has(idx)) return;
      if (
        isChordAtLineStart(evt, lineStart) &&
        evt.start < lineEnd - LINE_TAIL_TOLERANCE_SEC
      ) {
        lineChords.push(evt);
        usedIndices.add(idx);
      }
    });

    // Cross-line chord continuation: if a long (>= 2.8s) chord from the previous line
    // rings substantially into this line (>= 1.6s and >= 30% of its total duration) before
    // any new chord starts, split it at its musical midpoint. Short vocal-pickup tails
    // (e.g. < 1.6s or < 30% of a long turnaround chord) are NOT repeated onto the new line.
    const carriedEvt = timeline.find(
      (evt) =>
        evt.start < lineStart - LINE_LEAD_TOLERANCE_SEC &&
        evt.end - evt.start >= 2.8 &&
        evt.end > lineStart + 1.6,
    );
    if (
      carriedEvt &&
      (lineChords.length === 0 || lineChords[0].start > lineStart + 0.6)
    ) {
      const splitPoint = Math.max(
        lineStart,
        Number(((carriedEvt.start + carriedEvt.end) / 2).toFixed(2)),
      );
      const remainingDur = carriedEvt.end - splitPoint;
      const totalDur = carriedEvt.end - carriedEvt.start;
      if (remainingDur >= 1.6 && remainingDur / totalDur >= 0.3) {
        const prevLine = currentLines[currentLines.length - 1];
        if (prevLine) {
          for (let k = prevLine.tokens.length - 1; k >= 0; k--) {
            const t = prevLine.tokens[k];
            if (t.chord && t.start !== undefined && Math.abs(t.start - carriedEvt.start) < 0.05) {
              t.end = splitPoint;
              break;
            }
          }
        }
        lineChords.unshift({ ...carriedEvt, start: splitPoint });
      }
    }

    currentLines.push({
      start: lineStart,
      tokens: buildTokensForLine(shifted[i].text, lineStart, lineEnd, lineChords),
    });

    // If there is an instrumental break before the next lyric line, flush section + add Interlude
    if (!isLastLine && pendingInterludeChords.length > 0) {
      const interludeChords: TimelineChordEvent[] = [];
      timeline.forEach((evt, idx) => {
        if (usedIndices.has(idx)) return;
        if (
          evt.start >= lineEnd - LINE_TAIL_TOLERANCE_SEC &&
          !isChordAtLineStart(evt, rawNext) &&
          evt.start < rawNext
        ) {
          interludeChords.push(evt);
          usedIndices.add(idx);
        }
      });

      if (interludeChords.length > 0) {
        sections.push({
          name: `Section ${sectionNum++}`,
          instrumental: false,
          lines: currentLines,
        });
        currentLines = [];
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

const PART_SNAP_TOLERANCE_SEC = Math.max(
  LINE_LEAD_TOLERANCE_SEC,
  LINE_TAIL_TOLERANCE_SEC,
  DOWNBEAT_RING_LEAD_SEC,
);

interface ShiftedPart {
  startSec: number;
  endSec: number;
  text: string;
  bg: boolean;
}

interface ShiftedTimedLine {
  text: string;
  romanization?: string;
  section: string | null;
  instrumental: boolean;
  startSec: number;
  endSec: number;
  parts: ShiftedPart[];
  wordTimed: boolean;
}

type TimedSyncBlock =
  | { kind: 'lyric'; start: number; section: string | null; line: SongSectionLine }
  | { kind: 'inst'; start: number; name: string; chords: TimelineChordEvent[] }
  | { kind: 'break'; start: number };

function toShiftedSec(ms: number, offsetSec: number): number {
  return Math.max(0, Number((ms / 1000 + offsetSec).toFixed(3)));
}

function shiftInterval(
  startMs: number,
  durMs: number,
  offsetSec: number,
): { startSec: number; endSec: number } {
  const startSec = toShiftedSec(startMs, offsetSec);
  const endRaw = Number(((startMs + Math.max(0, durMs)) / 1000 + offsetSec).toFixed(3));
  return { startSec, endSec: Math.max(startSec, endRaw) };
}

function sectionKey(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeRomanization(value: string | null | undefined): string | undefined {
  if (value == null) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Real word/syllable timing needs at least two non-empty parts with duration
 * and distinct starts. A single coarse whole-line span is not word-timed and
 * must fall back to character-weighted distribution.
 */
function hasWordTiming(parts: readonly TimedLyricPart[]): boolean {
  const timed = parts.filter((part) => part.durMs > 0 && part.text.trim().length > 0);
  if (timed.length < 2) return false;
  return new Set(timed.map((part) => part.startMs)).size >= 2;
}

function withRomanization(
  line: SongSectionLine,
  romanization: string | null | undefined,
): SongSectionLine {
  const normalized = normalizeRomanization(romanization);
  if (!normalized) return line;
  return { ...line, romanization: normalized };
}

/**
 * Active part is the syllable sounding at `evtStart`.
 * Between parts, or on a lead-in, snap to the nearest part start within tolerance.
 * A chord already claimed by this line still lands on the nearest part so it is not dropped.
 * Background parts lose to a foreground part that also contains the hit.
 */
function findActivePartIndex(parts: readonly ShiftedPart[], evtStart: number): number {
  let active = -1;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.endSec <= part.startSec) continue;
    if (evtStart < part.startSec || evtStart >= part.endSec) continue;
    if (active < 0 || !part.bg || parts[active].bg) active = i;
  }
  if (active >= 0) return active;

  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < parts.length; i++) {
    const dist = Math.abs(evtStart - parts[i].startSec);
    if (dist > PART_SNAP_TOLERANCE_SEC + 1e-9) continue;
    const closer = dist < bestDist - 1e-9;
    const tiePreferLater =
      Math.abs(dist - bestDist) <= 1e-9 && evtStart <= parts[i].startSec;
    const tiePreferForeground =
      Math.abs(dist - bestDist) <= 1e-9 && !parts[i].bg && parts[best]?.bg === true;
    if (best < 0 || closer || tiePreferLater || tiePreferForeground) {
      best = i;
      bestDist = dist;
    }
  }
  if (best >= 0) return best;

  for (let i = 0; i < parts.length; i++) {
    const dist = Math.abs(evtStart - parts[i].startSec);
    if (best < 0 || dist < bestDist) {
      best = i;
      bestDist = dist;
    }
  }
  return best;
}

function buildTokensFromParts(
  parts: readonly ShiftedPart[],
  chords: readonly TimelineChordEvent[],
  fallbackText: string,
): SongLineToken[] {
  if (parts.length === 0) {
    return chords.length > 0
      ? chords.map((evt) => ({
          chord: evt.chord,
          lyric: '',
          start: evt.start,
          end: evt.end,
        }))
      : [{ lyric: fallbackText }];
  }

  const partChords: TimelineChordEvent[][] = parts.map(() => []);
  const ordered = [...chords].sort((a, b) => a.start - b.start || a.end - b.end);
  for (const evt of ordered) {
    const idx = findActivePartIndex(parts, evt.start);
    if (idx < 0) continue;
    partChords[idx].push(evt);
  }

  const tokens: SongLineToken[] = [];
  let i = 0;
  while (i < parts.length) {
    if (partChords[i].length === 0) {
      let lyric = '';
      while (i < parts.length && partChords[i].length === 0) {
        lyric += parts[i].text;
        i++;
      }
      if (lyric) tokens.push({ lyric });
      continue;
    }

    let j = i + 1;
    while (j < parts.length && partChords[j].length === 0) j++;
    const lyric = parts.slice(i, j).map((part) => part.text).join('');
    const events = partChords[i];
    if (events.length === 1) {
      tokens.push({
        chord: events[0].chord,
        lyric,
        start: events[0].start,
        end: events[0].end,
      });
    } else {
      // Several chords share one coarse slice. Spread the text by mora weight
      // instead of dumping it on the first chord and leaving the rest blank.
      const spanStart = parts[i].startSec;
      const spanEnd =
        parts[j - 1].endSec > spanStart ? parts[j - 1].endSec : events[events.length - 1].end;
      tokens.push(...buildTokensForLine(lyric, spanStart, spanEnd, events));
    }
    i = j;
  }

  if (tokens.length === 0) return [{ lyric: fallbackText }];
  return tokens;
}

function lyricMatchUpper(
  line: ShiftedTimedLine,
  next: ShiftedTimedLine | undefined,
  timelineEnd: number,
): number {
  const vocalEnd = line.endSec > line.startSec + 0.02
    ? line.endSec
    : line.startSec + estimateVocalCapSec(line.text);

  if (!next) {
    const rawNext = timelineEnd > line.startSec ? timelineEnd : line.startSec + 6;
    if (line.endSec > line.startSec + 0.02) return line.endSec + 1e-3;
    return Math.min(rawNext, vocalEnd) + 1e-3;
  }

  if (next.instrumental) return next.startSec;

  const gap = next.startSec - line.startSec;
  if (gap > INTERLUDE_GAP_THRESHOLD_SEC && next.startSec - vocalEnd > 2) {
    return vocalEnd + 1e-3;
  }
  return next.startSec - LINE_TAIL_TOLERANCE_SEC;
}

function takeChords(
  timeline: readonly TimelineChordEvent[],
  used: Set<number>,
  include: (evt: TimelineChordEvent) => boolean,
): TimelineChordEvent[] {
  const chords: TimelineChordEvent[] = [];
  timeline.forEach((evt, idx) => {
    if (used.has(idx) || !include(evt)) return;
    used.add(idx);
    chords.push(evt);
  });
  return chords;
}

function instrumentalName(
  line: ShiftedTimedLine,
  hasLyricBefore: boolean,
  hasLyricAfter: boolean,
): string {
  return line.section ?? (!hasLyricBefore ? 'Intro' : !hasLyricAfter ? 'Outro' : 'Interlude');
}

function clusterUnusedChords(
  unused: readonly TimelineChordEvent[],
  boundaries: readonly number[],
  firstLyricStart: number | undefined,
  lastLyricEnd: number | undefined,
): Array<{ start: number; name: string; chords: TimelineChordEvent[] }> {
  if (unused.length === 0) return [];
  const groups: TimelineChordEvent[][] = [];
  let current: TimelineChordEvent[] = [];
  for (const evt of unused) {
    if (current.length > 0) {
      const prevStart = current[current.length - 1].start;
      const split = boundaries.some((boundary) => boundary > prevStart && boundary <= evt.start);
      if (split) {
        groups.push(current);
        current = [];
      }
    }
    current.push(evt);
  }
  if (current.length > 0) groups.push(current);

  return groups.map((chords) => {
    const start = chords[0].start;
    let name = 'Interlude';
    if (firstLyricStart === undefined || start < firstLyricStart) name = 'Intro';
    else if (lastLyricEnd !== undefined && start >= lastLyricEnd - LINE_TAIL_TOLERANCE_SEC) {
      name = 'Outro';
    }
    return { start, name, chords };
  });
}

function appendLyricBlock(
  sections: SongSection[],
  state: { sectionNum: number; current: { name: string; named: boolean; lines: SongSectionLine[] } | null },
  block: Extract<TimedSyncBlock, { kind: 'lyric' }>,
): void {
  const named = block.section;
  const current = state.current;
  const sameNamed = named !== null && current?.named === true && current.name === named;
  const sameUnlabeled = named === null && current?.named === false;
  if (!sameNamed && !sameUnlabeled) {
    if (current) {
      sections.push({
        name: current.name,
        instrumental: false,
        lines: current.lines,
      });
    }
    state.current = {
      name: named ?? `Section ${state.sectionNum++}`,
      named: named !== null,
      lines: [block.line],
    };
    return;
  }
  current!.lines.push(block.line);
}

/**
 * Sync word/syllable-timed lyrics onto a chord timeline.
 * Chords are placed on the active part (`partStart <= t < partEnd`), not by charWeight.
 * A single coarse span, missing parts, or parts with no positive duration fall back to
 * `buildTokensForLine`, which keeps `line.text`. Romanization is always preserved.
 * Several chords inside one part are spread by character weight instead of bunching.
 */
export function syncTimedLyricsWithTimeline(
  lines: readonly TimedLyricLine[],
  timeline: readonly TimelineChordEvent[],
  offsetMs = 0,
): SongSection[] {
  if (lines.length === 0) return [];

  const offsetSec = offsetMs / 1000;
  const shifted: ShiftedTimedLine[] = lines.map((line) => {
    const span = shiftInterval(line.startMs, line.durMs, offsetSec);
    const parts = (line.parts ?? []).map((part) => {
      const partSpan = shiftInterval(part.startMs, part.durMs, offsetSec);
      return {
        ...partSpan,
        text: part.text,
        bg: part.bg === true,
      };
    });
    const wordTimed = line.instrumental !== true && hasWordTiming(line.parts ?? []);
    const startSec = wordTimed
      ? parts.reduce((min, part) => Math.min(min, part.startSec), span.startSec)
      : span.startSec;
    const endSec = wordTimed
      ? parts.reduce((max, part) => Math.max(max, part.endSec), span.endSec)
      : span.endSec;
    return {
      text: line.text,
      romanization: normalizeRomanization(line.romanization),
      section: sectionKey(line.section),
      instrumental: line.instrumental === true,
      startSec,
      endSec,
      parts,
      wordTimed,
    };
  });
  shifted.sort((a, b) => a.startSec - b.startSec);

  const timelineEnd = timeline.length > 0 ? timeline[timeline.length - 1].end : 0;
  const used = new Set<number>();
  const lyricChords = new Map<ShiftedTimedLine, TimelineChordEvent[]>();

  shifted.forEach((line, index) => {
    if (line.instrumental) return;
    const next = shifted[index + 1];
    const upper = lyricMatchUpper(line, next, timelineEnd);
    lyricChords.set(
      line,
      takeChords(timeline, used, (evt) => isChordAtLineStart(evt, line.startSec) && evt.start < upper),
    );
  });

  const instChords = new Map<ShiftedTimedLine, TimelineChordEvent[]>();
  const lyricLines = shifted.filter((line) => !line.instrumental);
  shifted.forEach((line) => {
    if (!line.instrumental) return;
    const nextLyric = lyricLines.find((candidate) => candidate.startSec >= line.endSec - 1e-3);
    instChords.set(
      line,
      takeChords(timeline, used, (evt) => {
        if (line.endSec <= line.startSec) return false;
        if (evt.start < line.startSec || evt.start >= line.endSec) return false;
        if (
          nextLyric &&
          evt.start >= nextLyric.startSec - LINE_LEAD_TOLERANCE_SEC &&
          isChordAtLineStart(evt, nextLyric.startSec)
        ) {
          return false;
        }
        return true;
      }),
    );
  });

  const firstLyric = lyricLines[0];
  const lastLyric = lyricLines[lyricLines.length - 1];
  const boundaries = shifted.map((line) => line.startSec);
  const unused = timeline.filter((_, idx) => !used.has(idx));
  const clusters = clusterUnusedChords(
    unused,
    boundaries,
    firstLyric?.startSec,
    lastLyric?.endSec,
  );

  const blocks: TimedSyncBlock[] = [];
  for (const cluster of clusters) {
    blocks.push({ kind: 'inst', start: cluster.start, name: cluster.name, chords: cluster.chords });
  }
  for (const line of shifted) {
    if (line.instrumental) {
      const chords = instChords.get(line) ?? [];
      // No chords in the window: skip emitting a section, but keep the boundary.
      if (chords.length === 0) {
        blocks.push({ kind: 'break', start: line.startSec });
        continue;
      }
      const hasLyricBefore = lyricLines.some((lyric) => lyric.startSec < line.startSec);
      const hasLyricAfter = lyricLines.some((lyric) => lyric.startSec >= line.endSec - 1e-3);
      blocks.push({
        kind: 'inst',
        start: line.startSec,
        name: instrumentalName(line, hasLyricBefore, hasLyricAfter),
        chords,
      });
      continue;
    }

    const chords = lyricChords.get(line) ?? [];
    const tokenLineEnd = line.endSec > line.startSec ? line.endSec : line.startSec + estimateVocalCapSec(line.text);
    const tokens = line.wordTimed
      ? buildTokensFromParts(line.parts, chords, line.text)
      : buildTokensForLine(line.text, line.startSec, tokenLineEnd, chords);
    blocks.push({
      kind: 'lyric',
      start: line.startSec,
      section: line.section,
      line: withRomanization(
        { start: line.startSec, tokens },
        line.romanization,
      ),
    });
  }

  blocks.sort((a, b) => a.start - b.start || (a.kind === 'lyric' ? 1 : 0) - (b.kind === 'lyric' ? 1 : 0));

  const sections: SongSection[] = [];
  const state = {
    sectionNum: 1,
    current: null as { name: string; named: boolean; lines: SongSectionLine[] } | null,
  };
  for (const block of blocks) {
    if (block.kind !== 'lyric') {
      if (state.current) {
        sections.push({
          name: state.current.name,
          instrumental: false,
          lines: state.current.lines,
        });
        state.current = null;
      }
      if (block.kind === 'inst') sections.push(buildInstrumentalSection(block.name, block.chords));
      continue;
    }
    appendLyricBlock(sections, state, block);
  }
  if (state.current) {
    sections.push({
      name: state.current.name,
      instrumental: false,
      lines: state.current.lines,
    });
  }
  return sections;
}
