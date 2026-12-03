import { useEffect, useMemo, useState } from 'react';
import { Clock, Pause, Play, Plus, RotateCcw } from 'lucide-react';
import { Badge, Button, EmptyState } from '../components/ui';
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

function formatTimerClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export function PracticeView({ logs, onAddLog }: PracticeViewProps) {
  const [drillName, setDrillName] = useState('Chord Transitions & Rhythm');
  const [minutes, setMinutes] = useState(20);
  const [journalNote, setJournalNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSec, setTimerSec] = useState(0);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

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

  // Build 26-week (182 days) activity heatmap grid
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

  const handleSaveTimerSession = async () => {
    if (timerSec < 10) return;
    setTimerRunning(false);
    setSaving(true);
    try {
      await onAddLog({
        dateStr: formatDateIso(new Date()),
        durationSec: timerSec,
        drillName: drillName.trim() || 'Timed Practice Session',
        journalNote: journalNote.trim(),
      });
      setTimerSec(0);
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
          <div className={styles.statLabel}>Practice Sessions</div>
        </div>
        <div className={styles.statBox}>
          <div className={styles.statValue}>{totalMinutes}m</div>
          <div className={styles.statLabel}>Total Practice Time</div>
        </div>
        <div className={styles.statBox}>
          <div className={styles.statValue}>{dayCounts.size}</div>
          <div className={styles.statLabel}>Active Days</div>
        </div>
      </div>

      <section className={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 15 }}>Practice Activity (Last 26 Weeks)</h2>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
              Consistency overview across daily sessions.
            </p>
          </div>
          <div className={styles.heatmapFooter}>
            <span>Less</span>
            <div className={styles.heatmapLegend} aria-hidden="true">
              {[0, 1, 2, 3, 4].map((lvl) => (
                <span
                  key={lvl}
                  className={styles.legendSwatch}
                  style={{ background: `var(--g${lvl})` }}
                />
              ))}
            </div>
            <span>More</span>
          </div>
        </div>
        <div className={styles.heatmapGrid} role="img" aria-label="Practice activity calendar">
          {cells.map((cell) => (
            <div
              key={cell.dateStr}
              className={styles.heatCell}
              title={`${cell.dateStr}: ${cell.mins} min`}
              style={{ background: `var(--g${cell.level})` }}
            />
          ))}
        </div>
      </section>

      <section className={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 15 }}>Session Timer &amp; Quick Log</h2>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
              Time a live practice session or record completed minutes manually.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Badge mono tone={timerRunning ? 'accent' : 'neutral'}>
              <Clock size={11} />
              {formatTimerClock(timerSec)}
            </Badge>
            <Button
              variant={timerRunning ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => setTimerRunning((r) => !r)}
            >
              {timerRunning ? <Pause size={13} /> : <Play size={13} />}
              {timerRunning ? 'Pause' : 'Start Timer'}
            </Button>
            {timerSec >= 10 && (
              <Button variant="primary" size="sm" disabled={saving} onClick={handleSaveTimerSession}>
                Log Session
              </Button>
            )}
            {timerSec > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setTimerRunning(false);
                  setTimerSec(0);
                }}
                aria-label="Reset timer"
              >
                <RotateCcw size={13} />
              </Button>
            )}
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}
        >
          <input
            type="text"
            className={styles.input}
            value={drillName}
            onChange={(e) => setDrillName(e.target.value)}
            placeholder="Practice focus (e.g. Barre chords, fingerstyle)..."
            style={{ flex: '1 1 220px' }}
          />
          <input
            type="number"
            className={`${styles.input} mono`}
            min={1}
            max={300}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            aria-label="Duration in minutes"
            style={{ width: 92 }}
          />
          <input
            type="text"
            className={styles.input}
            value={journalNote}
            onChange={(e) => setJournalNote(e.target.value)}
            placeholder="Notes or progress takeaways..."
            style={{ flex: '2 1 260px' }}
          />
          <Button type="submit" variant="primary" size="md" disabled={saving}>
            <Plus size={14} /> {saving ? 'Saving...' : 'Log Minutes'}
          </Button>
        </form>
      </section>

      <section className={styles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 15 }}>Recent Sessions</h2>
          <Badge mono>{logs.length}</Badge>
        </div>

        {logs.length === 0 ? (
          <EmptyState
            icon={<Clock size={20} />}
            title="No Sessions Recorded Yet"
            description="Start the timer above or log a manual practice entry to begin building your streak."
          />
        ) : (
          <div className={styles.logList}>
            {logs.slice(0, 12).map((log) => (
              <div key={log.id} className={styles.logCard}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{log.drillName}</div>
                  {log.journalNote && (
                    <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2 }}>
                      {log.journalNote}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  <Badge mono tone="accent">
                    {Math.max(1, Math.round(log.durationSec / 60))} min
                  </Badge>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>
                    {log.dateStr}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
