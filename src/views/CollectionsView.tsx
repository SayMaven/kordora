import { useMemo, useState } from 'react';
import { Bookmark, Search, Trash2, Volume2 } from 'lucide-react';
import { strumMidiNotes } from '../audio/webAudioEngine';
import { ChordDiagramSvg } from '../components/ChordDiagramSvg';
import { Badge, Button, EmptyState } from '../components/ui';
import { TUNING_PRESETS } from '../domain/constants';
import type { FretArray, TuningPreset } from '../domain/types';
import type { ChordCollectionItem } from '../lib/kordoraApi';
import styles from './SharedViews.module.css';

interface CollectionsViewProps {
  items: ChordCollectionItem[];
  leftHanded: boolean;
  onDelete: (id: string) => Promise<void>;
  onGoToLab?: () => void;
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function resolveTuningFromMidi(midi: number[]): TuningPreset {
  const match = Object.values(TUNING_PRESETS).find(
    (p) => p.midi.length === midi.length && p.midi.every((m, i) => m === midi[i]),
  );
  if (match) return match;
  return {
    id: 'custom',
    name: 'Custom Tuning',
    midi,
    labels: ['E', 'A', 'D', 'G', 'B', 'e'],
  };
}

export function CollectionsView({
  items,
  leftHanded,
  onDelete,
  onGoToLab,
}: CollectionsViewProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q),
    );
  }, [items, query]);

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 380 }}>
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: 11,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--c-faint)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="search"
            className={styles.input}
            style={{ width: '100%', paddingLeft: 32 }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter saved chords or voicings..."
            aria-label="Search collections"
          />
        </div>
        <Badge mono>{filtered.length} saved</Badge>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<Bookmark size={22} />}
          title="No Saved Chords Yet"
          description="Open Chord & Fret Lab or click any chord inside Song Studio to bookmark your favorite voicings."
          action={
            onGoToLab && (
              <Button variant="primary" size="md" onClick={onGoToLab}>
                Explore Chord Lab
              </Button>
            )
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Search size={22} />}
          title="No Matching Chords"
          description="Try another chord name or clear the search filter."
        />
      ) : (
        <div className={styles.grid}>
          {filtered.map((item) => {
            const frets = safeParseJson<FretArray>(item.fretsJson, ['x', 0, 0, 0, 0, 0]);
            const tuningMidi = safeParseJson<number[]>(
              item.tuningJson,
              [...TUNING_PRESETS.standard.midi],
            );
            const resolvedTuning = resolveTuningFromMidi(tuningMidi);
            const midiNotes = frets
              .map((f, idx) => (typeof f === 'number' ? tuningMidi[idx] + f : null))
              .filter((m): m is number => m !== null);

            return (
              <div key={item.id} className={styles.voicingCard}>
                <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong className="mono" style={{ fontSize: 15 }}>
                    {item.name}
                  </strong>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void onDelete(item.id)}
                    aria-label={`Delete ${item.name}`}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>

                <ChordDiagramSvg
                  frets={frets}
                  tuning={resolvedTuning}
                  leftHanded={leftHanded}
                  size="md"
                  title={item.name}
                />

                <span style={{ fontSize: 11.5, color: 'var(--c-muted)', textAlign: 'center' }}>
                  {item.notes || resolvedTuning.name}
                </span>

                <Button variant="secondary" size="sm" onClick={() => strumMidiNotes(midiNotes)}>
                  <Volume2 size={13} /> Strum
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
