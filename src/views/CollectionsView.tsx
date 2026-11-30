import { Trash2, Volume2 } from 'lucide-react';
import { strumMidiNotes } from '../audio/webAudioEngine';
import { ChordDiagramSvg } from '../components/ChordDiagramSvg';
import { TUNING_PRESETS } from '../domain/constants';
import type { FretArray, TuningPreset } from '../domain/types';
import type { ChordCollectionItem } from '../lib/kordoraApi';
import styles from './SharedViews.module.css';

interface CollectionsViewProps {
  items: ChordCollectionItem[];
  leftHanded: boolean;
  onDelete: (id: string) => Promise<void>;
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function CollectionsView({
  items,
  leftHanded,
  onDelete,
}: CollectionsViewProps) {
  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>Saved Chord Collections</h2>
          <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
            Kumpulan chord favorit dan custom voicing tersimpan di SQLite lokal.
          </p>
        </div>
        <span className={styles.chip}>{items.length} tersimpan</span>
      </div>

      {items.length === 0 ? (
        <div className={styles.card}>
          Belum ada chord tersimpan. Buka <strong>Chord &amp; Fret Lab</strong> atau klik
          chord di <strong>Song Studio</strong> lalu tekan ikon simpan.
        </div>
      ) : (
        <div className={styles.grid}>
          {items.map((item) => {
            const frets = safeParseJson<FretArray>(item.fretsJson, ['x', 0, 0, 0, 0, 0]);
            const tuningMidi = safeParseJson<number[]>(
              item.tuningJson,
              [...TUNING_PRESETS.standard.midi],
            );
            const pseudoTuning: TuningPreset = {
              id: 'saved',
              name: 'Saved Tuning',
              midi: tuningMidi,
              labels: ['E', 'A', 'D', 'G', 'B', 'e'],
            };
            const midiNotes = frets
              .map((f, idx) => (typeof f === 'number' ? tuningMidi[idx] + f : null))
              .filter((m): m is number => m !== null);

            return (
              <div key={item.id} className={styles.voicingCard}>
                <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong className="mono" style={{ fontSize: 15 }}>
                    {item.name}
                  </strong>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    style={{ padding: '0 6px', height: 26 }}
                    onClick={() => onDelete(item.id)}
                    aria-label={`Hapus ${item.name}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>

                <ChordDiagramSvg
                  frets={frets}
                  tuning={pseudoTuning}
                  leftHanded={leftHanded}
                  size="md"
                  title={item.name}
                />

                {item.notes && (
                  <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                    {item.notes}
                  </span>
                )}

                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => strumMidiNotes(midiNotes)}
                >
                  <Volume2 size={13} /> Strum
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
