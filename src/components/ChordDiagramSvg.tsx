import { computeDiagram } from '../domain/musicEngine';
import type { FretArray, PitchClass, TuningPreset } from '../domain/types';

interface ChordDiagramSvgProps {
  frets: FretArray;
  rootPc?: PitchClass;
  tuning?: TuningPreset;
  leftHanded?: boolean;
  size?: 'sm' | 'md' | 'lg';
  title?: string;
}

const SIZES = {
  sm: { width: 100, height: 112 },
  md: { width: 134, height: 152 },
  lg: { width: 172, height: 196 },
};

export function ChordDiagramSvg({
  frets,
  rootPc,
  tuning,
  leftHanded = false,
  size = 'md',
  title,
}: ChordDiagramSvgProps) {
  const geom = computeDiagram(frets, { leftHanded, rootPc, tuning });
  const { width, height } = SIZES[size];

  const padLeft = 30;
  const padRight = 14;
  const padTop = 22;
  const padBottom = 14;
  const gridW = width - padLeft - padRight;
  const gridH = height - padTop - padBottom;
  const cols = Math.max(1, geom.stringCount - 1);
  const colStep = gridW / cols;
  const rowStep = gridH / geom.span;
  const dotRadius = Math.min(colStep, rowStep) * 0.34;

  const xAtCol = (col: number) => padLeft + col * colStep;
  const yAtRow = (row: number) => padTop + (row - 0.5) * rowStep;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={title ? `Chord diagram ${title}` : 'Chord diagram'}
      style={{ display: 'block', userSelect: 'none' }}
    >
      {/* Fret position indicator when above 1st fret */}
      {!geom.showNut && (
        <text
          x={padLeft - 6}
          y={padTop + rowStep * 0.65}
          textAnchor="end"
          fontSize={geom.startFret >= 10 ? 9 : 10}
          fontFamily="var(--f-mono)"
          fontWeight={600}
          fill="var(--c-muted)"
        >
          {geom.startFret}fr
        </text>
      )}

      {/* Horizontal fret lines */}
      {Array.from({ length: geom.span + 1 }, (_, i) => {
        const y = padTop + i * rowStep;
        const isNut = i === 0 && geom.showNut;
        return (
          <line
            key={`f-${i}`}
            x1={padLeft}
            y1={y}
            x2={padLeft + gridW}
            y2={y}
            stroke={isNut ? 'var(--c-ink)' : 'var(--c-grid)'}
            strokeWidth={isNut ? 3 : 1}
          />
        );
      })}

      {/* Vertical string lines */}
      {Array.from({ length: geom.stringCount }, (_, col) => {
        const x = xAtCol(col);
        return (
          <line
            key={`s-${col}`}
            x1={x}
            y1={padTop}
            x2={x}
            y2={padTop + gridH}
            stroke="var(--c-grid)"
            strokeWidth={1}
          />
        );
      })}

      {/* Open / Mute markers above nut */}
      {geom.markers.map((m) => {
        const x = xAtCol(m.col);
        const y = padTop - 9;
        if (m.type === 'open') {
          return (
            <circle
              key={`m-${m.stringIndex}`}
              cx={x}
              cy={y}
              r={3.5}
              fill="none"
              stroke="var(--c-ink)"
              strokeWidth={1.4}
            />
          );
        }
        return (
          <g key={`m-${m.stringIndex}`}>
            <line
              x1={x - 3.2}
              y1={y - 3.2}
              x2={x + 3.2}
              y2={y + 3.2}
              stroke="var(--c-muted)"
              strokeWidth={1.4}
            />
            <line
              x1={x + 3.2}
              y1={y - 3.2}
              x2={x - 3.2}
              y2={y + 3.2}
              stroke="var(--c-muted)"
              strokeWidth={1.4}
            />
          </g>
        );
      })}

      {/* Finger dots */}
      {geom.dots.map((d) => (
        <circle
          key={`d-${d.stringIndex}-${d.fret}`}
          cx={xAtCol(d.col)}
          cy={yAtRow(d.row)}
          r={dotRadius}
          fill={d.isRoot ? 'var(--c-root)' : 'var(--c-ink)'}
        />
      ))}
    </svg>
  );
}
