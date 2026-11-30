import { NOTES } from '../domain/constants';
import { getScalePositions, mod12 } from '../domain/musicEngine';
import type { FretArray, PitchClass, ScaleType, TuningPreset } from '../domain/types';

interface InteractiveFretboardProps {
  tuning: TuningPreset;
  leftHanded?: boolean;
  maxFret?: number;
  scaleRoot?: PitchClass;
  scaleType?: ScaleType;
  selectedFrets?: FretArray;
  onToggleFret?: (stringIndex: number, fret: number, midi: number) => void;
  onPlayNote?: (midi: number) => void;
}

const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15]);

export function InteractiveFretboard({
  tuning,
  leftHanded = false,
  maxFret = 15,
  scaleRoot,
  scaleType,
  selectedFrets,
  onToggleFret,
  onPlayNote,
}: InteractiveFretboardProps) {
  const stringCount = tuning.midi.length;
  const scaleMap = new Map<string, { isRoot: boolean; noteName: string }>();

  if (scaleRoot !== undefined && scaleType !== undefined) {
    for (const pos of getScalePositions(scaleRoot, scaleType, tuning, maxFret)) {
      scaleMap.set(`${pos.stringIndex}:${pos.fret}`, {
        isRoot: pos.isRoot,
        noteName: pos.noteName,
      });
    }
  }

  // Standard horizontal guitar view: top row is highest pitch string (1st string)
  const stringOrder = Array.from({ length: stringCount }, (_, idx) => stringCount - 1 - idx);
  const fretCols = Array.from({ length: maxFret + 1 }, (_, i) =>
    leftHanded ? maxFret - i : i,
  );

  return (
    <div
      style={{
        overflowX: 'auto',
        border: '1px solid var(--c-border)',
        borderRadius: 'var(--r-md)',
        background: 'var(--c-surface)',
        padding: '12px 14px',
      }}
    >
      <div
        style={{
          minWidth: 740,
          display: 'grid',
          gridTemplateColumns: `46px repeat(${maxFret + 1}, minmax(36px, 1fr))`,
          rowGap: 4,
          alignItems: 'center',
        }}
      >
        {/* Fret numbers header */}
        <div />
        {fretCols.map((fret) => (
          <div
            key={`hdr-${fret}`}
            className="mono"
            style={{
              textAlign: 'center',
              fontSize: 11,
              fontWeight: INLAY_FRETS.has(fret) ? 700 : 500,
              color: INLAY_FRETS.has(fret) ? 'var(--c-ink)' : 'var(--c-faint)',
              paddingBottom: 4,
            }}
          >
            {fret === 0 ? 'Open' : fret}
          </div>
        ))}

        {/* String rows */}
        {stringOrder.map((stringIndex) => {
          const openMidi = tuning.midi[stringIndex];
          const stringLabel = tuning.labels[stringIndex] ?? NOTES[mod12(openMidi)];
          const thickness = 1 + (stringCount - 1 - stringIndex) * 0.32;

          return (
            <div key={`row-${stringIndex}`} style={{ display: 'contents' }}>
              <div
                className="mono"
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--c-muted)',
                  paddingRight: 8,
                  textAlign: 'right',
                }}
              >
                {stringLabel}
              </div>

              {fretCols.map((fret) => {
                const midi = openMidi + fret;
                const pc = mod12(midi);
                const note = NOTES[pc];
                const scaleHit = scaleMap.get(`${stringIndex}:${fret}`);
                const isSelected = selectedFrets?.[stringIndex] === fret;
                const isMuted = selectedFrets?.[stringIndex] === 'x' && fret === 0;

                const showDot = isSelected || Boolean(scaleHit);
                let dotBg = 'transparent';
                let dotColor = 'var(--c-ink)';
                let dotBorder = '1px solid transparent';

                if (isSelected) {
                  dotBg = 'var(--c-accent)';
                  dotColor = 'var(--c-accent-ink)';
                } else if (scaleHit?.isRoot) {
                  dotBg = 'var(--c-root)';
                  dotColor = 'var(--c-accent-ink)';
                } else if (scaleHit) {
                  dotBg = 'var(--c-panel)';
                  dotColor = 'var(--c-ink)';
                  dotBorder = '1px solid var(--c-border)';
                }

                return (
                  <button
                    key={`cell-${stringIndex}-${fret}`}
                    type="button"
                    onClick={() => {
                      onPlayNote?.(midi);
                      onToggleFret?.(stringIndex, fret, midi);
                    }}
                    title={`${stringLabel} string, fret ${fret} (${note})`}
                    style={{
                      position: 'relative',
                      height: 30,
                      border: 'none',
                      borderRight:
                        fret === 0 && !leftHanded
                          ? '3px solid var(--c-ink)'
                          : '1px solid var(--c-line)',
                      borderLeft:
                        fret === 0 && leftHanded
                          ? '3px solid var(--c-ink)'
                          : 'none',
                      background: 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                    }}
                  >
                    {/* String wire */}
                    <span
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        height: thickness,
                        background: 'var(--c-grid)',
                        opacity: 0.55,
                      }}
                    />

                    {/* Inlay marker on middle string */}
                    {stringIndex === 2 && INLAY_FRETS.has(fret) && !showDot && (
                      <span
                        aria-hidden="true"
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '999px',
                          background: 'var(--c-border)',
                          zIndex: 1,
                        }}
                      />
                    )}

                    {/* Active or Scale note pill */}
                    {showDot && (
                      <span
                        className="mono"
                        style={{
                          position: 'relative',
                          zIndex: 2,
                          minWidth: 24,
                          height: 22,
                          padding: '0 5px',
                          borderRadius: '999px',
                          background: dotBg,
                          color: dotColor,
                          border: dotBorder,
                          fontSize: 11,
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {note}
                      </span>
                    )}

                    {isMuted && !isSelected && (
                      <span
                        className="mono"
                        style={{
                          position: 'relative',
                          zIndex: 2,
                          fontSize: 11,
                          fontWeight: 700,
                          color: 'var(--c-muted)',
                          background: 'var(--c-surface)',
                          padding: '0 4px',
                        }}
                      >
                        ×
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
