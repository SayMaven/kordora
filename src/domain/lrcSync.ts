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

  const snapToWordStart = (idx: number): number => {
    if (!isWordDelimited || wordStarts.length === 0) return idx;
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

  // Deduplicate exact same charIdx by nudging forward to the next word start (or char for CJK)
  for (let i = 1; i < placements.length; i++) {
    if (placements[i].charIdx <= placements[i - 1].charIdx) {
      if (isWordDelimited) {
        const nextWord = wordStarts.find((ws) => ws > placements[i - 1].charIdx);
        placements[i].charIdx = nextWord !== undefined ? nextWord : totalChars;
      } else {
        placements[i].charIdx = Math.min(totalChars, placements[i - 1].charIdx + 1);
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
