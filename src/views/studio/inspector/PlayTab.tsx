import { useEffect, useState } from 'react';
import { BookmarkPlus, Volume2, X } from 'lucide-react';
import { ChordDiagramSvg } from '../../../components/ChordDiagramSvg';
import { Badge, Button } from '../../../components/ui';
import type { ChordVoicing, TuningPreset } from '../../../domain/types';
import { strumMidiNotes } from '../../../audio/webAudioEngine';
import styles from '../../SongStudioView.module.css';

interface PlayTabProps {
  soundingKey: string;
  capo: number;
  beginnerCapo: number | null;
  onChangeCapo: (capo: number) => void;
  transpose: number;
  onChangeTranspose: (delta: number) => void;
  hasSyncedLyrics: boolean;
  showLyricOffset: boolean;
  lyricOffsetMs: number;
  savedLyricOffsetMs: number;
  onChangeLyricOffsetMs: (delta: number) => void;
  onSetLyricOffsetMs: (value: number) => void;
  onSaveLyricOffset: () => void;
  hasTimeline?: boolean;
  chordOffsetMs?: number;
  savedChordOffsetMs?: number;
  onChangeChordOffsetMs?: (delta: number) => void;
  onSetChordOffsetMs?: (value: number) => void;
  onSaveChordOffset?: () => void;
  selectedChord: string | null;
  activeVoicing: ChordVoicing | null;
  inspectedVoicings: ChordVoicing[];
  voicingIdx: number;
  onCycleVoicing: () => void;
  onClearSelectedChord: () => void;
  onSaveChordToCollection: (voicing: ChordVoicing) => void;
  tuning: TuningPreset;
  leftHanded: boolean;
}

export function PlayTab({
  soundingKey,
  capo,
  beginnerCapo,
  onChangeCapo,
  transpose,
  onChangeTranspose,
  hasSyncedLyrics,
  showLyricOffset,
  lyricOffsetMs,
  savedLyricOffsetMs,
  onChangeLyricOffsetMs,
  onSetLyricOffsetMs,
  onSaveLyricOffset,
  hasTimeline = false,
  chordOffsetMs = 0,
  savedChordOffsetMs = 0,
  onChangeChordOffsetMs,
  onSetChordOffsetMs,
  onSaveChordOffset,
  selectedChord,
  activeVoicing,
  inspectedVoicings,
  voicingIdx,
  onCycleVoicing,
  onClearSelectedChord,
  onSaveChordToCollection,
  tuning,
  leftHanded,
}: PlayTabProps) {
  const [offsetDraft, setOffsetDraft] = useState(String(lyricOffsetMs));
  const [chordOffsetDraft, setChordOffsetDraft] = useState(String(chordOffsetMs));

  useEffect(() => {
    setOffsetDraft(String(lyricOffsetMs));
  }, [lyricOffsetMs]);

  useEffect(() => {
    setChordOffsetDraft(String(chordOffsetMs));
  }, [chordOffsetMs]);

  const commitOffsetDraft = () => {
    const trimmed = offsetDraft.trim();
    if (!trimmed || trimmed === '-' || trimmed === '+') {
      setOffsetDraft(String(lyricOffsetMs));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setOffsetDraft(String(lyricOffsetMs));
      return;
    }
    const clamped = Math.max(-15000, Math.min(15000, Math.round(parsed)));
    onSetLyricOffsetMs(clamped);
    setOffsetDraft(String(clamped));
  };

  const commitChordOffsetDraft = () => {
    const trimmed = chordOffsetDraft.trim();
    if (!trimmed || trimmed === '-' || trimmed === '+') {
      setChordOffsetDraft(String(chordOffsetMs));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setChordOffsetDraft(String(chordOffsetMs));
      return;
    }
    const clamped = Math.max(-15000, Math.min(15000, Math.round(parsed)));
    onSetChordOffsetMs?.(clamped);
    setChordOffsetDraft(String(clamped));
  };
  return (
    <>
      <div className={styles.inspectorCard}>
        <div className={styles.inspectorHeader}>
          <span className={styles.inspectorTitle}>Key &amp; Capo</span>
          <Badge mono>{soundingKey}</Badge>
        </div>

        <div className={styles.inspectorRow}>
          <span>Capo</span>
          <div className={styles.pillControl}>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => onChangeCapo(capo - 1)}
              aria-label="Decrease capo"
            >
              -
            </button>
            <span className="mono" style={{ minWidth: 18, textAlign: 'center' }}>
              {capo}
            </span>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => onChangeCapo(capo + 1)}
              aria-label="Increase capo"
            >
              +
            </button>
          </div>
        </div>

        {beginnerCapo !== null && capo !== beginnerCapo && (
          <button
            type="button"
            className={styles.toggleBtn}
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={() => onChangeCapo(beginnerCapo)}
            title="Set capo to easiest open-chord position"
          >
            Use Beginner Capo {beginnerCapo}
          </button>
        )}

        <div className={styles.inspectorRow}>
          <span>Transpose</span>
          <div className={styles.pillControl}>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => onChangeTranspose(-1)}
              aria-label="Transpose down"
            >
              -
            </button>
            <span className="mono" style={{ minWidth: 26, textAlign: 'center' }}>
              {transpose > 0 ? `+${transpose}` : transpose}
            </span>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => onChangeTranspose(1)}
              aria-label="Transpose up"
            >
              +
            </button>
          </div>
        </div>

        {hasSyncedLyrics && showLyricOffset && (
          <div className={styles.inspectorRow}>
            <span>Lyrics Offset</span>
            <div className={styles.pillControl} style={{ gap: 2 }}>
              <button
                type="button"
                className={styles.stepBtn}
                onClick={() => onChangeLyricOffsetMs(-200)}
                aria-label="Shift lyrics earlier 200ms"
              >
                -
              </button>
              <input
                type="number"
                step={50}
                min={-15000}
                max={15000}
                value={offsetDraft}
                onChange={(e) => {
                  const raw = e.target.value;
                  setOffsetDraft(raw);
                  const num = Number(raw);
                  if (raw.trim() !== '' && raw !== '-' && Number.isFinite(num)) {
                    onSetLyricOffsetMs(num);
                  }
                }}
                onBlur={commitOffsetDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitOffsetDraft();
                    e.currentTarget.blur();
                  }
                }}
                aria-label="Lyrics offset in milliseconds"
                className="mono"
                style={{
                  width: 58,
                  height: 24,
                  padding: '0 4px',
                  border: '1px solid var(--c-border)',
                  borderRadius: 'var(--r-sm)',
                  background: 'var(--c-canvas)',
                  color: 'var(--c-ink)',
                  fontSize: 12,
                  textAlign: 'center',
                }}
              />
              <span className="mono" style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                ms
              </span>
              <button
                type="button"
                className={styles.stepBtn}
                onClick={() => onChangeLyricOffsetMs(200)}
                aria-label="Shift lyrics later 200ms"
              >
                +
              </button>
            </div>
          </div>
        )}

        {hasSyncedLyrics && showLyricOffset && lyricOffsetMs !== 0 && (
          <button
            type="button"
            className={styles.toggleBtn}
            style={{ width: '100%', justifyContent: 'center', height: 26, fontSize: 11.5 }}
            onClick={() => onSetLyricOffsetMs(0)}
          >
            Reset Offset to 0ms
          </button>
        )}

        {hasSyncedLyrics && lyricOffsetMs !== savedLyricOffsetMs && (
          <Button variant="primary" size="sm" onClick={onSaveLyricOffset}>
            Save Lyrics Offset
          </Button>
        )}

        {hasTimeline && (
          <div className={styles.inspectorRow}>
            <span>Chord Offset</span>
            <div className={styles.pillControl} style={{ gap: 2 }}>
              <button
                type="button"
                className={styles.stepBtn}
                onClick={() => onChangeChordOffsetMs?.(-100)}
                aria-label="Shift chords earlier 100ms"
              >
                -
              </button>
              <input
                type="number"
                step={100}
                min={-15000}
                max={15000}
                value={chordOffsetDraft}
                onChange={(e) => {
                  const raw = e.target.value;
                  setChordOffsetDraft(raw);
                  const num = Number(raw);
                  if (raw.trim() !== '' && raw !== '-' && Number.isFinite(num)) {
                    onSetChordOffsetMs?.(num);
                  }
                }}
                onBlur={commitChordOffsetDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitChordOffsetDraft();
                    e.currentTarget.blur();
                  }
                }}
                aria-label="Chord offset in milliseconds"
                className="mono"
                style={{
                  width: 58,
                  height: 24,
                  padding: '0 4px',
                  border: '1px solid var(--c-border)',
                  borderRadius: 'var(--r-sm)',
                  background: 'var(--c-canvas)',
                  color: 'var(--c-ink)',
                  fontSize: 12,
                  textAlign: 'center',
                }}
              />
              <span className="mono" style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                ms
              </span>
              <button
                type="button"
                className={styles.stepBtn}
                onClick={() => onChangeChordOffsetMs?.(100)}
                aria-label="Shift chords later 100ms"
              >
                +
              </button>
            </div>
          </div>
        )}

        {hasTimeline && chordOffsetMs !== 0 && (
          <button
            type="button"
            className={styles.toggleBtn}
            style={{ width: '100%', justifyContent: 'center', height: 26, fontSize: 11.5 }}
            onClick={() => onSetChordOffsetMs?.(0)}
          >
            Reset Chord Offset to 0ms
          </button>
        )}

        {hasTimeline && chordOffsetMs !== savedChordOffsetMs && (
          <Button variant="primary" size="sm" onClick={() => onSaveChordOffset?.()}>
            Save Chords Offset
          </Button>
        )}
      </div>

      <div className={styles.inspectorCard}>
        <div className={styles.inspectorHeader}>
          <span className={styles.inspectorTitle}>Chord Inspector</span>
          {selectedChord && (
            <button
              type="button"
              className={styles.stepBtn}
              onClick={onClearSelectedChord}
              aria-label="Clear selected chord"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {selectedChord && activeVoicing ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <strong className="mono" style={{ fontSize: 18, color: 'var(--c-accent)' }}>
                {selectedChord}
              </strong>
              <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>{tuning.name}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0' }}>
              <ChordDiagramSvg
                frets={activeVoicing.frets}
                rootPc={activeVoicing.root}
                tuning={tuning}
                leftHanded={leftHanded}
                size="md"
                title={selectedChord}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
              <button
                type="button"
                className={styles.toggleBtn}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => strumMidiNotes(activeVoicing.midiNotes)}
              >
                <Volume2 size={14} /> Strum
              </button>

              {inspectedVoicings.length > 1 && (
                <button
                  type="button"
                  className={styles.toggleBtn}
                  onClick={onCycleVoicing}
                >
                  Shape {voicingIdx + 1}/{inspectedVoicings.length}
                </button>
              )}

              <button
                type="button"
                className={styles.toggleBtn}
                onClick={() => onSaveChordToCollection(activeVoicing)}
                title="Save chord to Collections"
                aria-label="Save chord to Collections"
              >
                <BookmarkPlus size={14} />
              </button>
            </div>
          </>
        ) : (
          <p style={{ margin: 0, fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.5 }}>
            Click any chord in the sheet or timeline to inspect fingerings, hear alternate shapes, or bookmark it.
          </p>
        )}
      </div>
    </>
  );
}
