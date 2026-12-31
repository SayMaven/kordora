import { useMemo, useState } from 'react';
import { Bookmark, Search, Trash2, Volume2 } from 'lucide-react';
import { strumMidiNotes } from '../audio/webAudioEngine';
import { ChordDiagramSvg } from '../components/ChordDiagramSvg';
import {
  Badge,
  Button,
  EmptyState,
  Modal,
  SelectDropdown,
  type SelectDropdownOption,
} from '../components/ui';
import { TUNING_PRESETS } from '../domain/constants';
import type { FretArray, TuningPreset } from '../domain/types';
import type { ChordCollectionItem } from '../lib/kordoraApi';
import styles from './collections/CollectionsView.module.css';

type SortOption = 'recent' | 'name';

const SORT_OPTIONS: readonly SelectDropdownOption<SortOption>[] = [
  { value: 'recent', label: 'Recently Saved' },
  { value: 'name', label: 'Name (A–Z)' },
];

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
  const [tuningFilter, setTuningFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('recent');
  const [pendingDelete, setPendingDelete] = useState<ChordCollectionItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const enrichedItems = useMemo(() => {
    return items.map((item) => {
      const frets = safeParseJson<FretArray>(item.fretsJson, ['x', 0, 0, 0, 0, 0]);
      const tuningMidi = safeParseJson<number[]>(
        item.tuningJson,
        [...TUNING_PRESETS.standard.midi],
      );
      const resolvedTuning = resolveTuningFromMidi(tuningMidi);
      const midiNotes = frets
        .map((f, idx) =>
          typeof f === 'number' && typeof tuningMidi[idx] === 'number'
            ? tuningMidi[idx] + f
            : null,
        )
        .filter((m): m is number => m !== null);
      return { item, frets, resolvedTuning, midiNotes };
    });
  }, [items]);

  const tuningOptions = useMemo<readonly SelectDropdownOption<string>[]>(() => {
    const unique = new Map<string, string>();
    for (const entry of enrichedItems) {
      unique.set(entry.resolvedTuning.id, entry.resolvedTuning.name);
    }
    return [
      { value: 'all', label: 'All Tunings' },
      ...Array.from(unique.entries()).map(([value, label]) => ({ value, label })),
    ];
  }, [enrichedItems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = enrichedItems.filter(({ item, resolvedTuning }) => {
      if (tuningFilter !== 'all' && resolvedTuning.id !== tuningFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q) ||
        resolvedTuning.name.toLowerCase().includes(q)
      );
    });

    if (sortBy === 'name') {
      return [...list].sort((a, b) => a.item.name.localeCompare(b.item.name));
    }
    return [...list].sort((a, b) => b.item.createdAt.localeCompare(a.item.createdAt));
  }, [enrichedItems, query, tuningFilter, sortBy]);

  const hasFilters = query.trim().length > 0 || tuningFilter !== 'all';

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(pendingDelete.id);
      setPendingDelete(null);
    } catch {
      setDeleteError(`Could not remove ${pendingDelete.name}. Please try again.`);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.topBar}>
        <div className={styles.searchWrap}>
          <Search size={14} className={styles.searchIcon} aria-hidden="true" />
          <input
            type="search"
            className={styles.searchInput}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter saved chords or voicings..."
            aria-label="Search collections"
          />
        </div>

        <div className={styles.filterRow}>
          {tuningOptions.length > 2 && (
            <SelectDropdown
              value={tuningFilter}
              options={tuningOptions}
              onChange={setTuningFilter}
              ariaLabel="Filter by Tuning"
              prefix="Tuning:"
            />
          )}
          <SelectDropdown
            value={sortBy}
            options={SORT_OPTIONS}
            onChange={setSortBy}
            ariaLabel="Sort Collections"
            prefix="Sort:"
          />
          <Badge mono>{filtered.length} saved</Badge>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<Bookmark size={22} />}
          title="No Saved Chords Yet"
          description="Open Chord & Fret Lab or bookmark chords inside Song Studio to build your personal voicing library."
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
          description="No saved voicings match your current search or tuning filter."
          action={
            hasFilters && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setQuery('');
                  setTuningFilter('all');
                }}
              >
                Clear Filters
              </Button>
            )
          }
        />
      ) : (
        <div className={styles.grid}>
          {filtered.map(({ item, frets, resolvedTuning, midiNotes }) => (
            <article key={item.id} className={styles.card}>
              <div className={styles.cardHead}>
                <strong className={styles.chordName} title={item.name}>
                  {item.name}
                </strong>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDeleteError(null);
                    setPendingDelete(item);
                  }}
                  aria-label={`Delete ${item.name}`}
                  title={`Remove ${item.name}`}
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

              <div className={styles.metaRow}>
                <span className={styles.fretsText}>{frets.join(' ')}</span>
                <span className={styles.notesText} title={item.notes || resolvedTuning.name}>
                  {item.notes || resolvedTuning.name}
                </span>
              </div>

              <div className={styles.cardActions}>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={midiNotes.length === 0}
                  onClick={() => strumMidiNotes(midiNotes)}
                  title={midiNotes.length === 0 ? 'No playable strings' : `Strum ${item.name}`}
                >
                  <Volume2 size={13} />
                  Strum
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => {
          if (!deleting) setPendingDelete(null);
        }}
        title="Remove Saved Chord"
        subtitle={pendingDelete?.name}
        width={420}
      >
        <p className={styles.modalCopy}>
          Remove <strong className="mono">{pendingDelete?.name}</strong> from your Collections? You can always bookmark it again later from Chord Lab or Song Studio.
        </p>

        {deleteError && (
          <p className={styles.modalError} role="alert">
            {deleteError}
          </p>
        )}

        <div className={styles.modalActions}>
          <Button
            variant="secondary"
            size="sm"
            disabled={deleting}
            onClick={() => setPendingDelete(null)}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={deleting}
            onClick={() => void handleConfirmDelete()}
          >
            {deleting ? 'Removing...' : 'Remove Chord'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
