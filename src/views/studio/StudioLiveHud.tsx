import type { RefObject } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Eye, Grid, Languages } from 'lucide-react';
import styles from '../SongStudioView.module.css';

interface StudioLiveHudProps {
  showHud: boolean;
  currentChord: string | null;
  nextChord: string | null;
  afterNextChord: string | null;
  segRemaining: number;
  segProgress: number;
  totalSegBeats: number;
  activeSegBeat: number;
  isNextReady: boolean;
  bpm: number;
  audioTimeText: string;
  autoFollow: boolean;
  onToggleAutoFollow: () => void;
  hudProgressRef: RefObject<HTMLDivElement | null>;
  showDisplayBar: boolean;
  showDiagrams: boolean;
  onToggleDiagrams: () => void;
  easyMode: boolean;
  onToggleEasyMode: () => void;
  chordsOnly: boolean;
  onToggleChordsOnly: () => void;
  showRomanization: boolean;
  onToggleRomanization: () => void;
  canJumpPrevChord?: boolean;
  canJumpNextChord?: boolean;
  onJumpPrevChord?: () => void;
  onJumpNextChord?: () => void;
  /** Visible label for the romanization toggle. Defaults to Romaji. */
  romanizeLabel?: string;
}

export function StudioLiveHud({
  showHud,
  currentChord,
  nextChord,
  afterNextChord,
  segRemaining,
  segProgress,
  totalSegBeats,
  activeSegBeat,
  isNextReady,
  bpm,
  audioTimeText,
  autoFollow,
  onToggleAutoFollow,
  hudProgressRef,
  showDisplayBar,
  showDiagrams,
  onToggleDiagrams,
  easyMode,
  onToggleEasyMode,
  chordsOnly,
  onToggleChordsOnly,
  showRomanization,
  onToggleRomanization,
  canJumpPrevChord,
  canJumpNextChord,
  onJumpPrevChord,
  onJumpNextChord,
  romanizeLabel = 'Romaji',
}: StudioLiveHudProps) {
  if (!showHud && !showDisplayBar) return null;

  return (
    <div className={styles.stickyHudStrip}>
      {showHud && (
        <div className={styles.liveHud} aria-label="Chord sedang berjalan">
          <div className={styles.hudChordsGroup}>
            {onJumpPrevChord && (
              <button
                type="button"
                className={styles.stepBtn}
                onClick={onJumpPrevChord}
                disabled={canJumpPrevChord === false}
                aria-label="Previous chord"
                title="Previous chord"
              >
                <ChevronLeft size={14} />
              </button>
            )}

            <div className={styles.hudNowSlot}>
              <span className={styles.hudLabel}>
                Now {currentChord ? `· -${segRemaining.toFixed(1)}s` : ''}
              </span>
              <span className={styles.hudChordNow}>
                {currentChord ?? '—'}
              </span>
            </div>

            {totalSegBeats >= 2 && (
              <span className={styles.beatDots} aria-hidden="true">
                {Array.from({ length: totalSegBeats }).map((_, bIdx) => (
                  <span
                    key={bIdx}
                    className={`${styles.beatDot} ${bIdx === activeSegBeat ? styles.beatDotActive : ''}`}
                  />
                ))}
              </span>
            )}

            <ArrowRight size={15} className={styles.hudArrow} />

            <div className={styles.hudSlot}>
              <span className={styles.hudLabel}>
                {isNextReady ? 'Get Ready' : 'Next'}
              </span>
              <span
                className={`${styles.hudChordNext} ${isNextReady ? styles.hudChordNextReady : ''}`}
              >
                {nextChord ?? '—'}
              </span>
            </div>

            {afterNextChord && (
              <>
                <ArrowRight size={12} className={styles.hudArrow} />
                <div className={`${styles.hudSlot} ${styles.hideNarrow}`}>
                  <span className={styles.hudLabel}>Up Next</span>
                  <span className={styles.hudChordAfter}>{afterNextChord}</span>
                </div>
              </>
            )}

            {onJumpNextChord && (
              <button
                type="button"
                className={styles.stepBtn}
                onClick={onJumpNextChord}
                disabled={canJumpNextChord === false}
                aria-label="Next chord"
                title="Next chord"
              >
                <ChevronRight size={14} />
              </button>
            )}
          </div>

          <div className={styles.hudRightGroup}>
            <span className={`mono ${styles.hudMeta}`}>
              {Math.round(bpm)} BPM · {audioTimeText}
            </span>
            <button
              type="button"
              className={`${styles.toggleBtn} ${autoFollow ? styles.toggleBtnActive : ''}`}
              style={{ height: 28, fontSize: 11.5, padding: '0 10px' }}
              onClick={onToggleAutoFollow}
            >
              Auto-Follow: {autoFollow ? 'ON' : 'OFF'}
            </button>
          </div>

          {currentChord && (
            <div className={styles.cardProgressTrack}>
              <div
                ref={hudProgressRef}
                className={styles.cardProgressFill}
                style={{ transform: `scaleX(${segProgress})` }}
              />
            </div>
          )}
        </div>
      )}

      {showDisplayBar && (
        <div className={styles.displayBar} role="toolbar" aria-label="Sheet display options">
          <button
            type="button"
            className={`${styles.displayChip} ${showDiagrams ? styles.displayChipActive : ''}`}
            onClick={onToggleDiagrams}
            aria-pressed={showDiagrams}
            title="Show inline guitar chord diagrams"
          >
            <Grid size={12.5} />
            Diagrams
          </button>

          <button
            type="button"
            className={`${styles.displayChip} ${easyMode ? styles.displayChipActive : ''}`}
            onClick={onToggleEasyMode}
            aria-pressed={easyMode}
            title="Simplify complex chords and enable beginner Auto-Capo when helpful"
          >
            Easy Chords
          </button>

          <button
            type="button"
            className={`${styles.displayChip} ${chordsOnly ? styles.displayChipActive : ''}`}
            onClick={onToggleChordsOnly}
            aria-pressed={chordsOnly}
            title={chordsOnly ? 'Show chords and lyrics' : 'Show chords only'}
          >
            <Eye size={12.5} />
            {chordsOnly ? 'Chords Only' : 'Lyrics + Chords'}
          </button>

          <button
            type="button"
            className={`${styles.displayChip} ${showRomanization ? styles.displayChipActive : ''}`}
            onClick={onToggleRomanization}
            aria-pressed={showRomanization}
            title="Show romanization under each lyric line"
          >
            <Languages size={12.5} />
            {romanizeLabel}
          </button>
        </div>
      )}
    </div>
  );
}
