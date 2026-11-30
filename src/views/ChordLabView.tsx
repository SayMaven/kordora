import { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Mic, MicOff, RotateCcw, Volume2 } from 'lucide-react';
import {
  detectPitchFromSamples,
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
  const tunerStreamRef = useRef<MediaStream | null>(null);
  const tunerRafRef = useRef<number>(0);

  useEffect(() => {
    setReverseFrets(new Array(tuning.midi.length).fill('x'));
  }, [tuning.id]);

  useEffect(() => {
    return () => {
      if (tunerRafRef.current) cancelAnimationFrame(tunerRafRef.current);
      tunerStreamRef.current?.getTracks().forEach((t) => t.stop());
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
      setTunerActive(false);
      setReading(null);
      return;
    }

    setTunerError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      tunerStreamRef.current = stream;
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new Ctx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      const buffer = new Float32Array(analyser.fftSize);
      setTunerActive(true);

      const loop = () => {
        analyser.getFloatTimeDomainData(buffer);
        const res = detectPitchFromSamples(buffer, ctx.sampleRate);
        if (res) setReading(res);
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
        <div className={styles.tabRow} role="tablist" aria-label="Mode Laboratorium">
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
            aria-label="Pilih Tuning"
          >
            {Object.values(TUNING_PRESETS).map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {tab !== 'tuner' && tab !== 'reverse' && (
        <section className={styles.card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div style={{ fontSize: 11, color: 'var(--c-muted)', marginBottom: 6 }}>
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
              <div>
                <div style={{ fontSize: 11, color: 'var(--c-muted)', marginBottom: 6 }}>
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
            )}
          </div>

          {tab === 'dictionary' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
              {QUALITY_GROUPS.map((grp) => (
                <div key={grp.label} className={styles.chipRow}>
                  <span
                    style={{
                      fontSize: 11,
                      color: 'var(--c-muted)',
                      minWidth: 120,
                      alignSelf: 'center',
                    }}
                  >
                    {grp.label}
                  </span>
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
              ))}
            </div>
          )}

          {tab === 'scales' && (
            <div className={styles.chipRow} style={{ marginTop: 6 }}>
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
          )}
        </section>
      )}

      {tab === 'dictionary' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>
              <span className="mono">{activeChordTitle}</span> — {voicings.length} Voicing
            </h2>
            <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
              Klik diagram atau tombol Strum untuk mendengar
            </span>
          </div>

          {voicings.length === 0 ? (
            <div className={styles.card}>
              Tidak ditemukan voicing nyaman pada tuning ini dalam jangkauan 4 fret.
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
                      title="Simpan ke Collections"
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
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>
              {NOTES[root]} {SCALE_LABELS[scaleType]}
            </h2>
            <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
              Klik fret mana saja untuk membunyikan nadanya • Penanda terakota = Root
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

      {tab === 'reverse' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={styles.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16 }}>Reverse Chord Finder</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
                  Klik titik pada fretboard untuk merangkai fingering Anda sendiri.
                </p>
              </div>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setReverseFrets(new Array(tuning.midi.length).fill('x'))}
              >
                <RotateCcw size={13} /> Reset Fret
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 6 }}>
              <span className="mono" style={{ fontSize: 13 }}>
                Frets: [{reverseFrets.join(' ')}]
              </span>
              {reverseMatches.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                  Pilih minimal 2–3 senar untuk mendeteksi nama chord.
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

      {tab === 'tuner' && (
        <section className={styles.card}>
          <div className={styles.tunerBox}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Real-Time Guitar Tuner (Web Audio)</h2>
            <div className={styles.tunerNote}>
              {reading ? `${reading.noteName}${reading.octave}` : '--'}
            </div>
            <div className="mono" style={{ fontSize: 13, color: 'var(--c-muted)' }}>
              {reading
                ? `${reading.frequency.toFixed(1)} Hz (${reading.cents >= 0 ? '+' : ''}${reading.cents} cents)`
                : tunerActive
                  ? 'Petik satu senar dengan jelas...'
                  : 'Aktifkan mikrofon untuk mulai menyetem'}
            </div>

            <div className={styles.tunerMeter}>
              <div
                className={styles.tunerNeedle}
                style={{
                  left: `${reading ? Math.min(100, Math.max(0, 50 + reading.cents)) : 50}%`,
                  background:
                    reading && Math.abs(reading.cents) <= 5
                      ? 'var(--g3)'
                      : 'var(--c-accent)',
                }}
              />
            </div>

            {tunerError && (
              <p style={{ color: 'var(--c-danger)', fontSize: 12, margin: 0 }}>
                {tunerError}
              </p>
            )}

            <button type="button" className={styles.btnPrimary} onClick={toggleTuner}>
              {tunerActive ? <MicOff size={15} /> : <Mic size={15} />}
              {tunerActive ? 'Matikan Tuner' : 'Mulai Tuner'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
