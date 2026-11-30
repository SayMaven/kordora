import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { PracticeLogRecord } from '../lib/kordoraApi';
import styles from './SharedViews.module.css';

interface PracticeViewProps {
  logs: PracticeLogRecord[];
  onAddLog: (input: {
    dateStr: string;
    durationSec: number;
    drillName: string;
    journalNote: string;
  }) => Promise<void>;
}

function formatDateIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function PracticeView({ logs, onAddLog }: PracticeViewProps) {
  const [drillName, setDrillName] = useState('Transisi Chord & Metronome');
  const [minutes, setMinutes] = useState(20);
  const [journalNote, setJournalNote] = useState('');
  const [saving, setSaving] = useState(false);

  const dayCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of logs) {
      map.set(log.dateStr, (map.get(log.dateStr) ?? 0) + Math.max(1, Math.round(log.durationSec / 60)));
    }
    return map;
  }, [logs]);

  const totalMinutes = useMemo(
    () => logs.reduce((acc, item) => acc + Math.round(item.durationSec / 60), 0),
    [logs],
  );

  // Build 26-week (182 days) compact grass heatmap grid
  const cells = useMemo(() => {
    const today = new Date();
    const out: { dateStr: string; mins: number; level: number }[] = [];
    for (let i = 181; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateStr = formatDateIso(d);
      const mins = dayCounts.get(dateStr) ?? 0;
      const level = mins === 0 ? 0 : mins < 15 ? 1 : mins < 30 ? 2 : mins < 60 ? 3 : 4;
      out.push({ dateStr, mins, level });
    }
    return out;
  }, [dayCounts]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drillName.trim()) return;
    setSaving(true);
    try {
      await onAddLog({
        dateStr: formatDateIso(new Date()),
        durationSec: Math.max(1, minutes) * 60,
        drillName: drillName.trim(),
        journalNote: journalNote.trim(),
      });
      setJournalNote('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.statsGrid}>
        <div className={styles.statBox}>
          <div className={styles.statValue}>{logs.length}</div>
          <div className={styles.statLabel}>Total Sesi Latihan</div>
        </div>
        <div className={styles.statBox}>
          <div className={styles.statValue}>{totalMinutes}m</div>
          <div className={styles.statLabel}>Akumulasi Waktu</div>
        </div>
        <div className={styles.statBox}>
          <div className={styles.statValue}>{dayCounts.size}</div>
          <div className={styles.statLabel}>Hari Aktif</div>
        </div>
      </div>

      <section className={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 15 }}>Practice Grass Heatmap (182 Hari)</h2>
          <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>OKLCH 5-level</span>
        </div>
        <div className={styles.heatmapGrid} role="img" aria-label="Kalender aktivitas latihan">
          {cells.map((cell) => (
            <div
              key={cell.dateStr}
              className={styles.heatCell}
              title={`${cell.dateStr}: ${cell.mins} menit`}
              style={{ background: `var(--g${cell.level})` }}
            />
          ))}
        </div>
      </section>

      <section className={styles.card}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Catat Sesi Latihan Hari Ini</h2>
        <form
          onSubmit={handleSubmit}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}
        >
          <input
            type="text"
            value={drillName}
            onChange={(e) => setDrillName(e.target.value)}
            placeholder="Fokus latihan..."
            style={{
              flex: '1 1 220px',
              height: 36,
              padding: '0 10px',
              borderRadius: 'var(--r-sm)',
              border: '1px solid var(--c-border)',
              background: 'var(--c-canvas)',
            }}
          />
          <input
            type="number"
            min={1}
            max={300}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            aria-label="Durasi menit"
            style={{
              width: 90,
              height: 36,
              padding: '0 10px',
              borderRadius: 'var(--r-sm)',
              border: '1px solid var(--c-border)',
              background: 'var(--c-canvas)',
              fontFamily: 'var(--f-mono)',
            }}
          />
          <input
            type="text"
            value={journalNote}
            onChange={(e) => setJournalNote(e.target.value)}
            placeholder="Catatan progres / kendala..."
            style={{
              flex: '2 1 260px',
              height: 36,
              padding: '0 10px',
              borderRadius: 'var(--r-sm)',
              border: '1px solid var(--c-border)',
              background: 'var(--c-canvas)',
            }}
          />
          <button type="submit" className={styles.btnPrimary} disabled={saving}>
            <Plus size={14} /> Simpan Log
          </button>
        </form>
      </section>

      <section className={styles.card}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Riwayat Jurnal Latihan</h2>
        {logs.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--c-muted)' }}>
            Belum ada catatan latihan. Mulai catat sesi pertama Anda di atas!
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {logs.map((log) => (
              <div
                key={log.id}
                style={{
                  padding: '8px 12px',
                  border: '1px solid var(--c-line)',
                  borderRadius: 'var(--r-sm)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div>
                  <strong style={{ fontSize: 13 }}>{log.drillName}</strong>
                  {log.journalNote && (
                    <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>{log.journalNote}</div>
                  )}
                </div>
                <div className="mono" style={{ fontSize: 12, color: 'var(--c-muted)', whiteSpace: 'nowrap' }}>
                  {log.dateStr} • {Math.round(log.durationSec / 60)}m
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
