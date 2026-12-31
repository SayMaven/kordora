import { useEffect, useRef, useState } from 'react';
import { Check, Mic, MicOff, Volume2 } from 'lucide-react';
import {
  detectPitchFromSamples,
  midiToFrequency,
  playPluckedMidi,
  type PitchReading,
} from '../../audio/webAudioEngine';
import { Button } from '../../components/ui';
import { NOTES } from '../../domain/constants';
import { mod12 } from '../../domain/musicEngine';
import type { TuningPreset } from '../../domain/types';
import styles from './ChordLabView.module.css';

interface TunerPanelProps {
  tuning: TuningPreset;
}

export function TunerPanel({ tuning }: TunerPanelProps) {
  const [tunerActive, setTunerActive] = useState(false);
  const [tunerError, setTunerError] = useState<string | null>(null);
  const [reading, setReading] = useState<PitchReading | null>(null);
  const [lockedStringIdx, setLockedStringIdx] = useState<number | null>(null);
  const [tunedStrings, setTunedStrings] = useState<Set<number>>(() => new Set());
  const tunerStreamRef = useRef<MediaStream | null>(null);
  const tunerCtxRef = useRef<AudioContext | null>(null);
  const tunerRafRef = useRef<number>(0);

  useEffect(() => {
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

  const stopTuner = () => {
    if (tunerRafRef.current) cancelAnimationFrame(tunerRafRef.current);
    tunerStreamRef.current?.getTracks().forEach((t) => t.stop());
    tunerStreamRef.current = null;
    if (tunerCtxRef.current && tunerCtxRef.current.state !== 'closed') {
      void tunerCtxRef.current.close();
    }
    tunerCtxRef.current = null;
    setTunerActive(false);
    setReading(null);
  };

  const startTuner = async () => {
    setTunerError(null);
    setTunedStrings(new Set());

    if (!navigator.mediaDevices?.getUserMedia) {
      setTunerError(
        'Microphone API is unavailable in this environment. Check audio device permissions or use the reference Tone buttons above.',
      );
      setTunerActive(false);
      return;
    }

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
        'Microphone permission denied or no input device found. Allow microphone access in your OS settings, then try again.',
      );
      setTunerActive(false);
    }
  };

  const toggleTuner = async () => {
    if (tunerActive) {
      stopTuner();
      return;
    }
    await startTuner();
  };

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
    ? 'Pluck a single string to detect pitch...'
    : 'Click "Enable Microphone" to start tuning';
  let guideClass = styles.tunerStatusIdle;

  if (reading) {
    if (isInTune) {
      guideText = 'IN TUNE';
      guideClass = styles.tunerStatusOk;
    } else if (relativeCents < -5) {
      guideText =
        relativeCents < -120
          ? 'Too flat — Tighten string higher'
          : `Flat (${relativeCents} cents) — Tune up`;
      guideClass = isFar ? styles.tunerStatusDanger : styles.tunerStatusWarn;
    } else {
      guideText =
        relativeCents > 120
          ? 'Too sharp — Loosen string lower'
          : `Sharp (+${relativeCents} cents) — Tune down`;
      guideClass = isFar ? styles.tunerStatusDanger : styles.tunerStatusWarn;
    }
  }

  const activeColor = !reading
    ? 'var(--c-faint)'
    : isInTune
      ? 'var(--c-success)'
      : isFar
        ? 'var(--c-danger)'
        : 'var(--c-warn)';

  return (
    <section className={styles.card}>
      <div className={styles.tunerBox}>
        <div className={styles.tunerHeader}>
          <div>
            <h2 className={styles.tunerTitle}>Real-Time Guitar Tuner · {tuning.name}</h2>
            <p className={styles.tunerSub}>
              {lockedStringIdx !== null
                ? `Locked on String ${tuning.midi.length - lockedStringIdx} (${targetNote}). Click it again to return to Auto mode.`
                : 'Auto mode detects the nearest string. Click any string card to lock target or play its reference tone.'}
            </p>
          </div>
          <div className={styles.tunerHeaderActions}>
            {lockedStringIdx !== null && (
              <Button variant="secondary" size="sm" onClick={() => setLockedStringIdx(null)}>
                Auto Mode
              </Button>
            )}
            <Button variant="primary" size="md" onClick={() => void toggleTuner()}>
              {tunerActive ? <MicOff size={15} /> : <Mic size={15} />}
              {tunerActive ? 'Disable Microphone' : 'Enable Microphone'}
            </Button>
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
                className={`${styles.tunerStringCard} ${isTarget ? styles.tunerStringCardTarget : ''} ${
                  isDone ? styles.tunerStringCardDone : ''
                }`}
              >
                <button
                  type="button"
                  className={styles.tunerStringSelectBtn}
                  onClick={() =>
                    setLockedStringIdx((prev) => (prev === idx ? null : idx))
                  }
                  aria-pressed={lockedStringIdx === idx}
                  title={`${lockedStringIdx === idx ? 'Unlock' : 'Lock'} target on String ${stringNum} (${noteLabel})`}
                >
                  <span className={styles.tunerStringNum}>
                    String {stringNum}
                    {isDone && <Check size={12} className={styles.tunerDoneIcon} />}
                  </span>
                  <span className={styles.tunerStringNote}>{noteLabel}</span>
                  <span className={styles.tunerStringHz}>{freq.toFixed(1)} Hz</span>
                </button>
                <button
                  type="button"
                  className={styles.tunerRefBtn}
                  onClick={() => playPluckedMidi(midi)}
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
          <div className={styles.tunerTargetText}>
            {targetIdx !== null && targetNote && targetFreq
              ? `Target: String ${targetStringNum} · ${targetNote} (${targetFreq.toFixed(1)} Hz)`
              : 'Target: Waiting for string pitch'}
          </div>

          <div className={styles.tunerNote} style={{ color: activeColor }}>
            {reading ? `${reading.noteName}${reading.octave}` : '--'}
          </div>

          <div className={`${styles.tunerStatusBanner} ${guideClass}`} role="status" aria-live="polite">
            {isInTune && <Check size={14} />}
            <span>{guideText}</span>
          </div>

          <div className={styles.tunerGaugeWrap}>
            <div className={styles.tunerMeter}>
              <div className={styles.tunerSweetSpot} title="In-tune zone (±5 cents)" />
              <div
                className={styles.tunerNeedle}
                style={{
                  left: `${reading ? 50 + clampedGaugeCents : 50}%`,
                  background: reading ? activeColor : 'var(--c-grid)',
                }}
              />
            </div>
            <div className={styles.tunerTicks}>
              <span>-50 (Flat)</span>
              <span>-25</span>
              <span className={styles.tunerTickCenter}>0 (IN TUNE)</span>
              <span>+25</span>
              <span>+50 (Sharp)</span>
            </div>
          </div>

          <div className={styles.tunerDetected}>
            {reading
              ? `Detected: ${reading.frequency.toFixed(1)} Hz`
              : 'Tip: pluck one clean string at a time in a quiet room.'}
          </div>
        </div>

        {tunerError && (
          <div className={styles.tunerErrorBox} role="alert">
            <span>{tunerError}</span>
            <Button variant="secondary" size="sm" onClick={() => void startTuner()}>
              Retry
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
