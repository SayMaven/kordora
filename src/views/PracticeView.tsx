import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Pause, Play, Plus, RotateCcw } from 'lucide-react';
import { Badge, Button, EmptyState } from '../components/ui';
import type { PracticeLogRecord } from '../lib/kordoraApi';
import styles from './practice/PracticeView.module.css';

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
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function computeCurrentStreak(dayCounts: Map<string, number>): number {
  const cursor = new Date();
  let streak = 0;
  const todayIso = formatDateIso(cursor);
  if (!dayCounts.has(todayIso)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dayCounts.has(formatDateIso(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function PracticeView({ logs, onAddLog }: PracticeViewProps) {
  const [drillName, setDrillName] = useState('Chord Transitions & Rhythm');
  const [minutesInput, setMinutesInput] = useState('20');
  const [journalNote, setJournalNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [showAllLogs, setShowAllLogs] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);

  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSec, setTimerSec] = useState(0);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const showSaved = (msg: string) => {
    setSavedNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setSavedNotice(null), 2200);
  };

  const dayCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of logs) {
      map.set(
        log.dateStr,
        (map.get(log.dateStr) ?? 0) + Math.max(1, Math.round(log.durationSec / 60)),
      );
    }
    return map;
  }, [logs]);

  const totalMinutes = useMemo(
    () => logs.reduce((acc, item) => acc + Math.max(1, Math.round(item.durationSec / 60)), 0),
    [logs],
  );

  const currentStreak = useMemo(() => computeCurrentStreak(dayCounts), [dayCounts]);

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

  const visibleLogs = showAllLogs ? logs : logs.slice(0, 12);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedDrill = drillName.trim();
    const parsedMinutes = Number(minutesInput);

    if (!trimmedDrill) {
      setFormError('Enter a practice focus or drill name before logging.');
      return;
    }
    if (!Number.isFinite(parsedMinutes) || parsedMinutes < 1 || parsedMinutes > 300) {
      setFormError('Duration must be between 1 and 300 minutes.');
      return;
    }

    setSaving(true);
    try {
      const roundedMins = Math.round(parsedMinutes);
      await onAddLog({
        dateStr: formatDateIso(new Date()),
        durationSec: roundedMins * 60,
        drillName: trimmedDrill,
        journalNote: journalNote.trim(),
      });
      setJournalNote('');
      showSaved(`Logged ${roundedMins} min for "${trimmedDrill}".`);
    } catch {
      setFormError('Could not save practice session. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTimerSession = async () => {
    if (timerSec < 10 || saving) return;
    setFormError(null);
    setTimerRunning(false);
    setSaving(true);
    try {
      const label = drillName.trim() || 'Timed Practice Session';
      await onAddLog({
        dateStr: formatDateIso(new Date()),
        durationSec: timerSec,
        drillName: label,
        journalNote: journalNote.trim(),
      });
      const mins = Math.max(1, Math.round(timerSec / 60));
      setTimerSec(0);
      setJournalNote('');
      showSaved(`Saved timed session (${mins} min).`);
    } catch {
      setFormError('Could not save timed session. Your timer value was kept — try again.');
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
        <div className={styles.statBox}>
          <div className={styles.statValue}>
            {currentStreak}d
          </div>
          <div className={styles.statLabel}>Current Streak</div>
        </div>
      </div>

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>Practice Activity (Last 26 Weeks)</h2>
            <p className={styles.cardSub}>Consistency overview across daily sessions.</p>
          </div>
          <div className={styles.heatmapLegendWrap}>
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
        <div className={styles.heatmapScroll}>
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
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>Session Timer &amp; Quick Log</h2>
            <p className={styles.cardSub}>
              Time a live practice session or record completed minutes manually.
            </p>
          </div>
        </div>

        <div className={styles.timerBar}>
          <div className={styles.timerReadout}>
            <Clock size={18} style={{ color: timerRunning ? 'var(--c-accent)' : 'var(--c-muted)' }} aria-hidden="true" />
            <span
              className={`${styles.timerClock} ${timerRunning ? styles.timerClockActive : ''}`}
              aria-live="off"
            >
              {formatTimerClock(timerSec)}
            </span>
            {timerSec > 0 && timerSec < 10 && (
              <Badge tone="neutral">10s min to log</Badge>
            )}
          </div>

          <div className={styles.timerControls}>
            <Button
              variant={timerRunning ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => setTimerRunning((r) => !r)}
            >
              {timerRunning ? <Pause size={13} /> : <Play size={13} />}
              {timerRunning ? 'Pause' : timerSec > 0 ? 'Resume' : 'Start Timer'}
            </Button>
            {timerSec >= 10 && (
              <Button
                variant="primary"
                size="sm"
                disabled={saving}
                onClick={() => void handleSaveTimerSession()}
              >
                {saving ? 'Saving...' : 'Log Session'}
              </Button>
            )}
            {timerSec > 0 && (
              <Button
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={() => {
                  setTimerRunning(false);
                  setTimerSec(0);
                }}
                aria-label="Reset timer"
                title="Reset timer"
              >
                <RotateCcw size={13} />
                Reset
              </Button>
            )}
          </div>
        </div>

        <form className={styles.formGrid} onSubmit={handleSubmit} noValidate>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Focus / Drill</span>
            <input
              type="text"
              className={styles.input}
              value={drillName}
              onChange={(e) => setDrillName(e.target.value)}
              placeholder="e.g. Barre chords, fingerstyle"
            />
          </label>

          <label className={styles.field}>
            <span className={styles.fieldLabel}>Minutes</span>
            <input
              type="number"
              className={`${styles.input} mono`}
              min={1}
              max={300}
              value={minutesInput}
              onChange={(e) => setMinutesInput(e.target.value)}
              aria-label="Duration in minutes"
            />
          </label>

          <label className={`${styles.field} ${styles.notesField}`}>
            <span className={styles.fieldLabel}>Notes (optional)</span>
            <input
              type="text"
              className={styles.input}
              value={journalNote}
              onChange={(e) => setJournalNote(e.target.value)}
              placeholder="Tempo reached, tricky transitions..."
            />
          </label>

          <div className={styles.submitWrap}>
            <Button type="submit" variant="primary" size="md" disabled={saving}>
              <Plus size={14} />
              {saving ? 'Saving...' : 'Log Minutes'}
            </Button>
          </div>
        </form>

        {formError && (
          <p className={styles.noticeError} role="alert">
            {formError}
          </p>
        )}

        {savedNotice && (
          <div className={styles.noticeSuccess} role="status">
            <Check size={14} />
            <span>{savedNotice}</span>
          </div>
        )}
      </section>

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>Recent Sessions</h2>
          <Badge mono>{logs.length}</Badge>
        </div>

        {logs.length === 0 ? (
          <EmptyState
            icon={<Clock size={20} />}
            title="No Sessions Recorded Yet"
            description="Start the timer above or log a manual practice entry to begin building your streak."
          />
        ) : (
          <>
            <div className={styles.logList}>
              {visibleLogs.map((log) => (
                <div key={log.id} className={styles.logCard}>
                  <div className={styles.logMain}>
                    <div className={styles.logTitle}>{log.drillName}</div>
                    {log.journalNote && <div className={styles.logNote}>{log.journalNote}</div>}
                  </div>
                  <div className={styles.logMeta}>
                    <Badge mono tone="accent">
                      {Math.max(1, Math.round(log.durationSec / 60))} min
                    </Badge>
                    <span className={styles.logDate}>{log.dateStr}</span>
                  </div>
                </div>
              ))}
            </div>

            {logs.length > 12 && (
              <div className={styles.showMoreRow}>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowAllLogs((v) => !v)}
                >
                  {showAllLogs ? 'Show Less' : `Show All (${logs.length})`}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
