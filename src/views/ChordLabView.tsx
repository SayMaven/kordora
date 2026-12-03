import { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, Mic, MicOff, RotateCcw, Volume2 } from 'lucide-react';
import {
  detectPitchFromSamples,
  midiToFrequency,
  playPluckedMidi,
  strumMidiNotes,
  type PitchReading,
} from '../audio/webAudioEngine';
import { ChordDiagramSvg } from '../components/ChordDiagramSvg';
import { InteractiveFretboard } from '../components/InteractiveFretboard';
import {
  NOTES,
  QUALITY_GROUPS,
  SCALE_LABELS,
  TUNING_PRESETS,
} from '../domain/constants';
import {
  detectChordFromFrets,
  findVoicings,
  formatChordSymbol,
  getDiatonicChords,
  mod12,
} from '../domain/musicEngine';
import type {
  ChordVoicing,
  FretArray,
  PitchClass,
  Quality,
  ScaleType,
  TuningPreset,
} from '../domain/types';
import styles from './SharedViews.module.css';

type LabTab = 'dictionary' | 'scales' | 'reverse' | 'tuner';

interface ChordLabViewProps {
  tuning: TuningPreset;
  onChangeTuning: (presetId: string) => void;
  leftHanded: boolean;
  onSaveChord: (voicing: ChordVoicing) => Promise<void>;
}

export function ChordLabView({
  tuning,
  onChangeTuning,
  leftHanded,
  onSaveChord,
}: ChordLabViewProps) {
  const [tab, setTab] = useState<LabTab>('dictionary');
  const [root, setRoot] = useState<PitchClass>(0);
  const [qual, setQual] = useState<Quality>('maj');
  const [scaleType, setScaleType] = useState<ScaleType>('majpent');
  const [reverseFrets, setReverseFrets] = useState<FretArray>(() =>
    new Array(tuning.midi.length).fill('x'),
  );

  // Real-time tuner state
  const [tunerActive, setTunerActive] = useState(false);
  const [tunerError, setTunerError] = useState<string | null>(null);
  const [reading, setReading] = useState<PitchReading | null>(null);
  const [lockedStringIdx, setLockedStringIdx] = useState<number | null>(null);
  const [tunedStrings, setTunedStrings] = useState<Set<number>>(() => new Set());
  const tunerStreamRef = useRef<MediaStream | null>(null);
  const tunerCtxRef = useRef<AudioContext | null>(null);
  const tunerRafRef = useRef<number>(0);

  useEffect(() => {
    setReverseFrets(new Array(tuning.midi.length).fill('x'));
    setLockedStringIdx(null);
    setTunedStrings(new Set());
  }, [tuning.id]);

  useEffect(() => {
    return () => {
      if (tunerRafRef.current) cancelAnimationFrame(tunerRafRef.current);
      tunerStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (tunerCtxRef.current && tunerCtxRef.current.state !== 'closed') {
        void tunerCtxRef.current.close();
      }
    };
  }, []);

  const voicings = useMemo(
    () => findVoicings(root, qual, tuning, { maxResults: 9 }),
    [root, qual, tuning],
  );

  const diatonics = useMemo(() => getDiatonicChords(root, 'major'), [root]);

  const reverseMatches = useMemo(
    () => detectChordFromFrets(reverseFrets, tuning),
    [reverseFrets, tuning],
  );

  const toggleReverseFret = (stringIndex: number, fret: number) => {
    setReverseFrets((prev) => {
      const next = prev.slice();
      next[stringIndex] = prev[stringIndex] === fret ? 'x' : fret;
      return next;
    });
  };

  const toggleTuner = async () => {
    if (tunerActive) {
      if (tunerRafRef.current) cancelAnimationFrame(tunerRafRef.current);
      tunerStreamRef.current?.getTracks().forEach((t) => t.stop());
      tunerStreamRef.current = null;
      if (tunerCtxRef.current && tunerCtxRef.current.state !== 'closed') {
        void tunerCtxRef.current.close();
      }
      tunerCtxRef.current = null;
      setTunerActive(false);
      setReading(null);
      return;
    }

    setTunerError(null);
    setTunedStrings(new Set());
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      tunerStreamRef.current = stream;
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new Ctx();
      tunerCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      source.connect(analyser);

      const buffer = new Float32Array(analyser.fftSize);
      const recentMidis: number[] = [];
      let lastHitAt = 0;
      let inTuneStreak = 0;
      let lastInTuneIdx = -1;
      setTunerActive(true);

      const loop = () => {
        analyser.getFloatTimeDomainData(buffer);
        const res = detectPitchFromSamples(buffer, ctx.sampleRate);
        const now = performance.now();
        if (res) {
          if (
            recentMidis.length > 0 &&
            Math.abs(res.midiFloat - recentMidis[recentMidis.length - 1]) > 1.8
          ) {
            recentMidis.length = 0;
          }
          recentMidis.push(res.midiFloat);
          if (recentMidis.length > 3) recentMidis.shift();
          const sorted = [...recentMidis].sort((a, b) => a - b);
          const medianMidi = sorted[Math.floor(sorted.length / 2)];
          const smoothFreq = midiToFrequency(medianMidi);
          const nearestMidi = Math.round(medianMidi);
          const smoothCents = Math.round((medianMidi - nearestMidi) * 100);
          const smoothed: PitchReading = {
            frequency: smoothFreq,
            midiFloat: medianMidi,
            noteName: NOTES[mod12(nearestMidi)],
            octave: Math.floor(nearestMidi / 12) - 1,
            cents: smoothCents,
          };
          setReading(smoothed);
          lastHitAt = now;

          // Mark string tuned after ~4 consecutive stable in-tune frames
          let minIdx = 0;
          let minDiff = Infinity;
          tuning.midi.forEach((m, idx) => {
            const d = Math.abs(medianMidi - m);
            if (d < minDiff) {
              minDiff = d;
              minIdx = idx;
            }
          });
          if (minDiff * 100 <= 5) {
            if (lastInTuneIdx === minIdx) {
              inTuneStreak += 1;
            } else {
              lastInTuneIdx = minIdx;
              inTuneStreak = 1;
            }
            if (inTuneStreak >= 4) {
              setTunedStrings((prev) => {
                if (prev.has(minIdx)) return prev;
                const next = new Set(prev);
                next.add(minIdx);
                return next;
              });
            }
          } else {
            inTuneStreak = 0;
          }
        } else if (lastHitAt > 0 && now - lastHitAt > 900) {
          recentMidis.length = 0;
          setReading(null);
        }
        tunerRafRef.current = requestAnimationFrame(loop);
      };
      loop();
    } catch {
      setTunerError(
        'Izin mikrofon ditolak atau perangkat input tidak ditemukan.',
      );
      setTunerActive(false);
    }
  };

  const activeChordTitle = formatChordSymbol(root, qual);

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <div className={styles.tabRow} role="tablist" aria-label="Lab Mode">
          {(
            [
              ['dictionary', 'Chord & Voicings'],
              ['scales', 'Scale Fretboard'],
              ['reverse', 'Reverse Chord Finder'],
              ['tuner', 'Real-Time Tuner'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`${styles.tab} ${tab === id ? styles.tabActive : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          <span style={{ color: 'var(--c-muted)' }}>Tuning:</span>
          <select
            className={styles.select}
            value={tuning.id}
            onChange={(e) => onChangeTuning(e.target.value)}
            aria-label="Select Tuning"
          >
            {Object.values(TUNING_PRESETS).map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {(tab === 'dictionary' || tab === 'scales') && (
        <div className={styles.labSplit}>
          <aside className={styles.card} aria-label="Chord & Scale Selector">
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--c-muted)', marginBottom: 8 }}>
                ROOT NOTE
              </div>
              <div className={styles.chipRow}>
                {NOTES.map((n, idx) => (
                  <button
                    key={n}
                    type="button"
                    className={`${styles.chip} ${root === idx ? styles.chipActive : ''}`}
                    onClick={() => setRoot(idx)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {tab === 'dictionary' && (
              <>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--c-muted)', marginBottom: 8 }}>
                    DIATONIC {NOTES[root]} MAJOR
                  </div>
                  <div className={styles.chipRow}>
                    {diatonics.map((d) => (
                      <button
                        key={d.roman}
                        type="button"
                        className={styles.chip}
                        onClick={() => {
                          setRoot(d.root);
                          setQual(d.qualKey);
                        }}
                      >
                        <span style={{ color: 'var(--c-muted)', marginRight: 4 }}>{d.roman}</span>
                        {d.symbol}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {QUALITY_GROUPS.map((grp) => (
                    <div key={grp.label}>
                      <div style={{ fontSize: 11, color: 'var(--c-muted)', marginBottom: 5 }}>
                        {grp.label}
                      </div>
                      <div className={styles.chipRow}>
                        {grp.qualities.map((q) => (
                          <button
                            key={q}
                            type="button"
                            className={`${styles.chip} ${qual === q ? styles.chipActive : ''}`}
                            onClick={() => setQual(q)}
                          >
                            {formatChordSymbol(root, q)}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === 'scales' && (
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--c-muted)', marginBottom: 8 }}>
                  SCALE TYPE
                </div>
                <div className={styles.chipRow}>
                  {(Object.keys(SCALE_LABELS) as ScaleType[]).map((sType) => (
                    <button
                      key={sType}
                      type="button"
                      className={`${styles.chip} ${scaleType === sType ? styles.chipActive : ''}`}
                      onClick={() => setScaleType(sType)}
                    >
                      {SCALE_LABELS[sType]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>

          <div>
            {tab === 'dictionary' && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <h2 style={{ margin: 0, fontSize: 18 }}>
                    <span className="mono">{activeChordTitle}</span> — {voicings.length} Voicings
                  </h2>
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                    Click Strum to audition · Bookmark to save
                  </span>
                </div>

                {voicings.length === 0 ? (
                  <div className={styles.card}>
                    No comfortable voicing found in this tuning within a 4-fret span.
                  </div>
                ) : (
                  <div className={styles.grid}>
                    {voicings.map((v, idx) => (
                      <div key={`${v.frets.join('-')}-${idx}`} className={styles.voicingCard}>
                        <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--c-muted)' }}>
                          <span className="mono">{v.pos === 0 ? 'Open' : `Fret ${v.pos}`}</span>
                          <span className="mono">{v.source}</span>
                        </div>

                        <ChordDiagramSvg
                          frets={v.frets}
                          rootPc={v.root}
                          tuning={tuning}
                          leftHanded={leftHanded}
                          size="md"
                          title={v.name}
                        />

                        <div className="mono" style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                          {v.frets.join(' ')}
                        </div>

                        <div style={{ display: 'flex', gap: 6, width: '100%', justifyContent: 'center' }}>
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            onClick={() => strumMidiNotes(v.midiNotes)}
                          >
                            <Volume2 size={13} /> Strum
                          </button>
                          <button
                            type="button"
                            className={styles.btnSecondary}
                            onClick={() => onSaveChord(v)}
                            title="Save to Collections"
                          >
                            <BookmarkPlus size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {tab === 'scales' && (
              <section className={styles.card} style={{ gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <h2 style={{ margin: 0, fontSize: 16 }}>
                    {NOTES[root]} {SCALE_LABELS[scaleType]}
                  </h2>
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                    Click any fret to hear the note · Root highlighted
                  </span>
                </div>
                <InteractiveFretboard
                  tuning={tuning}
                  leftHanded={leftHanded}
                  scaleRoot={root}
                  scaleType={scaleType}
                  onPlayNote={(midi) => playPluckedMidi(midi)}
                />
              </section>
            )}
          </div>
        </div>
      )}

      {tab === 'reverse' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={styles.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16 }}>Reverse Chord Finder</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
                  Click fret positions below to identify matching chord names.
                </p>
              </div>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setReverseFrets(new Array(tuning.midi.length).fill('x'))}
              >
                <RotateCcw size={13} /> Reset Frets
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 6 }}>
              <span className="mono" style={{ fontSize: 13 }}>
                Frets: [{reverseFrets.join(' ')}]
              </span>
              {reverseMatches.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                  Select at least 2–3 strings to detect chord names.
                </span>
              ) : (
                reverseMatches.map((m) => (
                  <span key={m.name} className={`${styles.chip} ${styles.chipActive}`}>
                    {m.name}
                  </span>
                ))
              )}
            </div>
          </div>

          <InteractiveFretboard
            tuning={tuning}
            leftHanded={leftHanded}
            selectedFrets={reverseFrets}
            onToggleFret={(stringIndex, fret) => toggleReverseFret(stringIndex, fret)}
            onPlayNote={(midi) => playPluckedMidi(midi)}
          />
        </section>
      )}

      {tab === 'tuner' && (() => {
        let targetIdx = lockedStringIdx;
        if (targetIdx === null && reading) {
          let bestIdx = 0;
          let bestDist = Infinity;
          tuning.midi.forEach((m, i) => {
            const dist = Math.abs(reading.midiFloat - m);
            if (dist < bestDist) {
              bestDist = dist;
              bestIdx = i;
            }
          });
          targetIdx = bestIdx;
        }
        const targetMidi = targetIdx !== null ? tuning.midi[targetIdx] : null;
        const targetFreq = targetMidi !== null ? midiToFrequency(targetMidi) : null;
        const targetNote =
          targetMidi !== null
            ? `${NOTES[mod12(targetMidi)]}${Math.floor(targetMidi / 12) - 1}`
            : null;
        const targetStringNum = targetIdx !== null ? tuning.midi.length - targetIdx : null;

        const relativeCents =
          reading && targetMidi !== null
            ? Math.round((reading.midiFloat - targetMidi) * 100)
            : reading?.cents ?? 0;
        const clampedGaugeCents = Math.max(-50, Math.min(50, relativeCents));
        const isInTune = Boolean(reading) && Math.abs(relativeCents) <= 5;
        const isFar = Boolean(reading) && Math.abs(relativeCents) > 20;

        let guideText = tunerActive
          ? 'Pluck a single guitar string to detect pitch...'
          : 'Click "Enable Microphone" to start tuning';
        let guideClass = styles.tunerStatusIdle;

        if (reading) {
          if (Math.abs(relativeCents) <= 5) {
            guideText = 'IN TUNE!';
            guideClass = styles.tunerStatusOk;
          } else if (relativeCents < -5) {
            guideText =
              relativeCents < -120
                ? 'Too flat — Tighten string higher ↑'
                : `Flat (${relativeCents} cents) — Tune up ↑`;
            guideClass = isFar ? styles.tunerStatusDanger : styles.tunerStatusWarn;
          } else {
            guideText =
              relativeCents > 120
                ? 'Too sharp — Loosen string lower ↓'
                : `Sharp (+${relativeCents} cents) — Tune down ↓`;
            guideClass = isFar ? styles.tunerStatusDanger : styles.tunerStatusWarn;
          }
        }

        return (
          <section className={styles.card}>
            <div className={styles.tunerBox}>
              <div className={styles.tunerHeader}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16 }}>
                    Real-Time Guitar Tuner · {tuning.name}
                  </h2>
                  <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
                    {lockedStringIdx !== null
                      ? `Locked on String ${tuning.midi.length - lockedStringIdx} (${targetNote}). Click the card again for auto mode.`
                      : 'Auto Mode: pluck any string or click a string card below to lock target & hear reference pitch.'}
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {lockedStringIdx !== null && (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => setLockedStringIdx(null)}
                    >
                      Auto Mode
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    onClick={() => void toggleTuner()}
                  >
                    {tunerActive ? <MicOff size={15} /> : <Mic size={15} />}
                    {tunerActive ? 'Disable Microphone' : 'Enable Microphone'}
                  </button>
                </div>
              </div>

              <div className={styles.tunerStringsGrid}>
                {tuning.midi.map((midi, idx) => {
                  const stringNum = tuning.midi.length - idx;
                  const noteLabel = `${NOTES[mod12(midi)]}${Math.floor(midi / 12) - 1}`;
                  const freq = midiToFrequency(midi);
                  const isTarget = targetIdx === idx;
                  const isDone = tunedStrings.has(idx);
                  return (
                    <div
                      key={`${stringNum}-${noteLabel}`}
                      role="button"
                      tabIndex={0}
                      className={`${styles.tunerStringCard} ${isTarget ? styles.tunerStringCardTarget : ''} ${
                        isDone ? styles.tunerStringCardDone : ''
                      }`}
                      onClick={() =>
                        setLockedStringIdx((prev) => (prev === idx ? null : idx))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setLockedStringIdx((prev) => (prev === idx ? null : idx));
                        }
                      }}
                      title={`Click to ${lockedStringIdx === idx ? 'unlock' : `lock target to String ${stringNum} (${noteLabel})`}`}
                    >
                      <span className={styles.tunerStringNum}>
                        String {stringNum} {isDone ? '✓' : ''}
                      </span>
                      <span className={styles.tunerStringNote}>{noteLabel}</span>
                      <span className={styles.tunerStringHz}>{freq.toFixed(1)} Hz</span>
                      <button
                        type="button"
                        className={styles.tunerRefBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          playPluckedMidi(midi);
                        }}
                        title={`Play reference tone for String ${stringNum} (${noteLabel})`}
                      >
                        <Volume2 size={11} />
                        Tone
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className={styles.tunerDisplay}>
                <div className="mono" style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                  {targetIdx !== null && targetNote && targetFreq
                    ? `Target: String ${targetStringNum} · ${targetNote} (${targetFreq.toFixed(1)} Hz)`
                    : 'Target: Waiting for string pitch'}
                </div>

                <div
                  className={styles.tunerNote}
                  style={{
                    color: !reading
                      ? 'var(--c-faint)'
                      : isInTune
                        ? 'var(--g3)'
                        : isFar
                          ? 'var(--c-root)'
                          : 'var(--c-warn)',
                  }}
                >
                  {reading ? `${reading.noteName}${reading.octave}` : '--'}
                </div>

                <div className={`${styles.tunerStatusBanner} ${guideClass}`}>
                  {isInTune && <Check size={15} />}
                  {guideText}
                </div>

                <div className={styles.tunerGaugeWrap}>
                  <div className={styles.tunerMeter}>
                    <div className={styles.tunerSweetSpot} title="In-tune zone (±5 cents)" />
                    <div
                      className={styles.tunerNeedle}
                      style={{
                        left: `${reading ? 50 + clampedGaugeCents : 50}%`,
                        background: !reading
                          ? 'var(--c-grid)'
                          : isInTune
                            ? 'var(--g3)'
                            : isFar
                              ? 'var(--c-root)'
                              : 'var(--c-warn)',
                      }}
                    />
                  </div>
                  <div className={styles.tunerTicks}>
                    <span>-50 (Flat)</span>
                    <span>-25</span>
                    <span style={{ color: 'var(--g4)', fontWeight: 700 }}>0 (IN TUNE)</span>
                    <span>+25</span>
                    <span>+50 (Sharp)</span>
                  </div>
                </div>

                <div className="mono" style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                  {reading
                    ? `Detected: ${reading.frequency.toFixed(1)} Hz`
                    : 'Tip: pluck one clean string at a time in a quiet room.'}
                </div>
              </div>

              {tunerError && (
                <p style={{ color: 'var(--c-danger)', fontSize: 12, margin: 0 }}>
                  {tunerError}
                </p>
              )}
            </div>
          </section>
        );
      })()}
    </div>
  );
}
