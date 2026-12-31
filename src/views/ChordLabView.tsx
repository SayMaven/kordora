import { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, Music2, RotateCcw, Volume2 } from 'lucide-react';
import { playPluckedMidi, strumMidiNotes } from '../audio/webAudioEngine';
import { ChordDiagramSvg } from '../components/ChordDiagramSvg';
import { InteractiveFretboard } from '../components/InteractiveFretboard';
import {
  Badge,
  Button,
  EmptyState,
  SegmentedControl,
  SelectDropdown,
  type SegmentOption,
} from '../components/ui';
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
import { TunerPanel } from './lab/TunerPanel';
import styles from './lab/ChordLabView.module.css';

type LabTab = 'dictionary' | 'scales' | 'reverse' | 'tuner';

const LAB_TABS: readonly SegmentOption<LabTab>[] = [
  { id: 'dictionary', label: 'Chord & Voicings' },
  { id: 'scales', label: 'Scale Fretboard' },
  { id: 'reverse', label: 'Reverse Chord Finder' },
  { id: 'tuner', label: 'Real-Time Tuner' },
];

const TUNING_OPTIONS = Object.values(TUNING_PRESETS).map((preset) => ({
  value: preset.id,
  label: preset.name,
}));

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
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setReverseFrets(new Array(tuning.midi.length).fill('x'));
  }, [tuning.id]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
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

  const selectedStringCount = useMemo(
    () => reverseFrets.filter((f) => f !== 'x').length,
    [reverseFrets],
  );

  const toggleReverseFret = (stringIndex: number, fret: number) => {
    setReverseFrets((prev) => {
      const next = prev.slice();
      next[stringIndex] = prev[stringIndex] === fret ? 'x' : fret;
      return next;
    });
  };

  const handleSaveVoicing = async (voicing: ChordVoicing, key: string) => {
    if (savingKey) return;
    setSaveError(null);
    setSavingKey(key);
    try {
      await onSaveChord(voicing);
      setSavedKey(key);
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setSavedKey(null), 1600);
    } catch {
      setSaveError(`Could not save ${voicing.name} to Collections. Please try again.`);
    } finally {
      setSavingKey(null);
    }
  };

  const activeChordTitle = formatChordSymbol(root, qual);

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <SegmentedControl
          options={LAB_TABS}
          value={tab}
          onChange={setTab}
          ariaLabel="Lab Mode"
        />

        <SelectDropdown
          value={tuning.id}
          options={TUNING_OPTIONS}
          onChange={onChangeTuning}
          ariaLabel="Select Tuning"
          prefix="Tuning:"
        />
      </div>

      {(tab === 'dictionary' || tab === 'scales') && (
        <div className={styles.labSplit}>
          <aside className={styles.sidebarCard} aria-label="Chord & Scale Selector">
            <div className={styles.controlGroup}>
              <div className={styles.groupLabel}>Root Note</div>
              <div className={styles.chipRow}>
                {NOTES.map((n, idx) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={root === idx}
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
                <div className={styles.controlGroup}>
                  <div className={styles.groupLabel}>Diatonic {NOTES[root]} Major</div>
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
                        <span className={styles.chipRoman}>{d.roman}</span>
                        <span>{d.symbol}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className={styles.qualityStack}>
                  {QUALITY_GROUPS.map((grp) => (
                    <div key={grp.label}>
                      <div className={styles.subGroupLabel}>{grp.label}</div>
                      <div className={styles.chipRow}>
                        {grp.qualities.map((q) => (
                          <button
                            key={q}
                            type="button"
                            aria-pressed={qual === q}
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
              <div className={styles.controlGroup}>
                <div className={styles.groupLabel}>Scale Type</div>
                <div className={styles.chipRow}>
                  {(Object.keys(SCALE_LABELS) as ScaleType[]).map((sType) => (
                    <button
                      key={sType}
                      type="button"
                      aria-pressed={scaleType === sType}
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

          <div className={styles.mainPane}>
            {tab === 'dictionary' && (
              <>
                <div className={styles.sectionHeader}>
                  <h2 className={styles.sectionTitle}>
                    <span className="mono">{activeChordTitle}</span> — {voicings.length}{' '}
                    {voicings.length === 1 ? 'Voicing' : 'Voicings'}
                  </h2>
                  <span className={styles.sectionSub}>
                    Click Strum to audition · Bookmark to save
                  </span>
                </div>

                {saveError && (
                  <div className={styles.inlineNotice} role="alert">
                    <span>{saveError}</span>
                    <Button variant="ghost" size="sm" onClick={() => setSaveError(null)}>
                      Dismiss
                    </Button>
                  </div>
                )}

                {voicings.length === 0 ? (
                  <EmptyState
                    icon={<Music2 size={20} />}
                    title={`No ${activeChordTitle} voicings found`}
                    description={`No comfortable shape fits a 4-fret span in ${tuning.name}. Try another quality or switch back to C Major.`}
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setRoot(0);
                          setQual('maj');
                        }}
                      >
                        Reset to C Major
                      </Button>
                    }
                  />
                ) : (
                  <div className={styles.voicingGrid}>
                    {voicings.map((v, idx) => {
                      const key = `${v.frets.join('-')}-${idx}`;
                      const isSaving = savingKey === key;
                      const isSaved = savedKey === key;
                      return (
                        <div key={key} className={styles.voicingCard}>
                          <div className={styles.voicingMeta}>
                            <span className={styles.voicingPos}>
                              {v.pos === 0 ? 'Open' : `Fret ${v.pos}`}
                            </span>
                            <Badge>{v.source}</Badge>
                          </div>

                          <ChordDiagramSvg
                            frets={v.frets}
                            rootPc={v.root}
                            tuning={tuning}
                            leftHanded={leftHanded}
                            size="md"
                            title={v.name}
                          />

                          <div className={styles.voicingFrets}>{v.frets.join(' ')}</div>

                          <div className={styles.voicingActions}>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => strumMidiNotes(v.midiNotes)}
                            >
                              <Volume2 size={13} />
                              Strum
                            </Button>
                            <Button
                              variant={isSaved ? 'primary' : 'secondary'}
                              size="sm"
                              disabled={isSaving}
                              onClick={() => void handleSaveVoicing(v, key)}
                              title={isSaved ? 'Saved to Collections' : 'Save to Collections'}
                              aria-label={isSaved ? `Saved ${v.name}` : `Save ${v.name} to Collections`}
                            >
                              {isSaved ? <Check size={13} /> : <BookmarkPlus size={13} />}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {tab === 'scales' && (
              <section className={styles.card}>
                <div className={styles.sectionHeader}>
                  <h2 className={styles.sectionTitle}>
                    {NOTES[root]} {SCALE_LABELS[scaleType]}
                  </h2>
                  <div className={styles.legendRow}>
                    <span className={styles.legendItem}>
                      <span className={styles.legendDotRoot} />
                      Root ({NOTES[root]})
                    </span>
                    <span className={styles.legendItem}>
                      <span className={styles.legendDotTone} />
                      Scale tone
                    </span>
                    <span>Click any fret to hear the note</span>
                  </div>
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
        <section className={styles.mainPane}>
          <div className={styles.card}>
            <div className={styles.reverseHeader}>
              <div>
                <h2 className={styles.reverseTitle}>Reverse Chord Finder</h2>
                <p className={styles.reverseDesc}>
                  Click fret positions on the fretboard below to identify matching chords. Click a match to inspect all voicings.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={selectedStringCount === 0}
                onClick={() => setReverseFrets(new Array(tuning.midi.length).fill('x'))}
              >
                <RotateCcw size={13} />
                Reset Frets
              </Button>
            </div>

            <div className={styles.reverseStatusBar}>
              <span className={styles.fretReadout}>[{reverseFrets.join(' ')}]</span>
              {selectedStringCount < 2 ? (
                <span className={styles.reverseHint}>
                  Select at least 2–3 strings to detect chord names.
                </span>
              ) : reverseMatches.length === 0 ? (
                <span className={styles.reverseHint}>
                  No standard chord matched those notes — try adjusting or muting a string.
                </span>
              ) : (
                <div className={styles.chipRow}>
                  {reverseMatches.map((m) => (
                    <button
                      key={m.name}
                      type="button"
                      className={`${styles.chip} ${styles.chipActive}`}
                      onClick={() => {
                        setRoot(m.root);
                        setQual(m.qualKey);
                        setTab('dictionary');
                      }}
                      title={`View all voicings for ${m.name}`}
                    >
                      {m.name}
                    </button>
                  ))}
                </div>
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

      {tab === 'tuner' && <TunerPanel tuning={tuning} />}
    </div>
  );
}
