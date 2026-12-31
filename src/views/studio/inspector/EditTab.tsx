import { Download, Edit3, GitMerge, Plus, Save, Trash2 } from 'lucide-react';
import styles from '../../SongStudioView.module.css';

interface EditTabProps {
  editMode: boolean;
  onToggleEditMode: () => void;
  selectedTimelineIdx: number | null;
  timelineCount: number;
  quickEditChord: string;
  onChangeQuickEditChord: (value: string) => void;
  onApplyQuickEdit: () => void;
  onInsertSegment: () => void;
  onMergeSegment: (dir: 'prev' | 'next') => void;
  onDeleteSegment: () => void;
  onShiftSegment: (deltaSec: number) => void;
  onExportProjectJson: () => void;
  onExportChordPro: () => void;
}

export function EditTab({
  editMode,
  onToggleEditMode,
  selectedTimelineIdx,
  timelineCount,
  quickEditChord,
  onChangeQuickEditChord,
  onApplyQuickEdit,
  onInsertSegment,
  onMergeSegment,
  onDeleteSegment,
  onShiftSegment,
  onExportProjectJson,
  onExportChordPro,
}: EditTabProps) {
  return (
    <>
      <div className={styles.inspectorCard}>
        <div className={styles.inspectorHeader}>
          <span className={styles.inspectorTitle}>Sheet Editor</span>
        </div>

        <p className={styles.panelNote}>
          Edit raw ChordPro markup, chords, section headers, and lyrics directly.
        </p>

        <button
          type="button"
          className={`${styles.toggleBtn} ${editMode ? styles.toggleBtnActive : ''}`}
          onClick={onToggleEditMode}
          style={{ width: '100%', justifyContent: 'center' }}
        >
          <Edit3 size={13} />
          {editMode ? 'Exit ChordPro Editor' : 'Open ChordPro Editor'}
        </button>
      </div>

      <div className={styles.inspectorCard}>
        <div className={styles.inspectorHeader}>
          <span className={styles.inspectorTitle}>Timeline Segment</span>
        </div>

        {selectedTimelineIdx !== null ? (
          <div className={styles.popoverEditGroup} style={{ marginTop: 0, paddingTop: 0, borderTop: 'none' }}>
            <div className={styles.popoverActionRow}>
              <input
                type="text"
                value={quickEditChord}
                onChange={(e) => onChangeQuickEditChord(e.target.value)}
                aria-label="Edit segment chord"
                className={styles.panelInput}
              />
              <button
                type="button"
                className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                style={{ flex: '0 0 auto' }}
                onClick={onApplyQuickEdit}
              >
                Replace
              </button>
              <button
                type="button"
                className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                style={{ flex: '0 0 auto' }}
                onClick={onInsertSegment}
              >
                <Plus size={12} /> Add
              </button>
            </div>
            <div className={styles.popoverActionRow}>
              <button
                type="button"
                className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                disabled={selectedTimelineIdx <= 0}
                onClick={() => onMergeSegment('prev')}
              >
                <GitMerge size={12} /> Merge ←
              </button>
              <button
                type="button"
                className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                disabled={selectedTimelineIdx >= timelineCount - 1}
                onClick={() => onMergeSegment('next')}
              >
                <GitMerge size={12} /> Merge →
              </button>
              <button
                type="button"
                className={`${styles.toggleBtn} ${styles.popoverBtnCompact} ${styles.dangerBtn}`}
                onClick={onDeleteSegment}
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>
            <div className={styles.popoverActionRow}>
              <button
                type="button"
                className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                onClick={() => onShiftSegment(-0.5)}
              >
                -0.5s
              </button>
              <button
                type="button"
                className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                onClick={() => onShiftSegment(-0.2)}
              >
                -0.2s
              </button>
              <button
                type="button"
                className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                onClick={() => onShiftSegment(0.2)}
              >
                +0.2s
              </button>
              <button
                type="button"
                className={`${styles.toggleBtn} ${styles.popoverBtnCompact}`}
                onClick={() => onShiftSegment(0.5)}
              >
                +0.5s
              </button>
            </div>
          </div>
        ) : (
          <p className={styles.panelNote}>
            Select any chord card in the sheet or timeline to adjust its chord label or timing.
          </p>
        )}
      </div>

      <div className={styles.inspectorCard}>
        <div className={styles.inspectorHeader}>
          <span className={styles.inspectorTitle}>Export</span>
        </div>

        <div className={styles.panelBtnStack}>
          <button
            type="button"
            className={styles.toggleBtn}
            onClick={onExportProjectJson}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            <Save size={13} />
            Save Project (.kordora.json)
          </button>
          <button
            type="button"
            className={styles.toggleBtn}
            onClick={onExportChordPro}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            <Download size={13} />
            Export ChordPro (.cho)
          </button>
        </div>
      </div>
    </>
  );
}
