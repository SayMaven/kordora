import {
  ArrowLeft,
  FileAudio,
  FileMusic,
  Maximize2,
  Minimize2,
  PanelRight,
  Video,
} from 'lucide-react';
import { Button, SegmentedControl } from '../../components/ui';
import type { SongSourceType } from '../../domain/types';
import styles from '../SongStudioView.module.css';

interface StudioHeaderProps {
  title: string;
  artist: string;
  sourceType: SongSourceType;
  thumbnailSrc: string | null;
  soundingKey: string;
  defaultKey: string;
  capo: number;
  bpm: number;
  hasTimeline: boolean;
  timelineCount: number;
  editMode: boolean;
  viewLayout: 'sheet' | 'timeline';
  onChangeViewLayout: (layout: 'sheet' | 'timeline') => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  aiBusy?: boolean;
  onBack: () => void;
}

export function StudioHeader({
  title,
  artist,
  sourceType,
  thumbnailSrc,
  soundingKey,
  defaultKey,
  capo,
  bpm,
  hasTimeline,
  timelineCount,
  editMode,
  viewLayout,
  onChangeViewLayout,
  focusMode,
  onToggleFocusMode,
  inspectorOpen,
  onToggleInspector,
  aiBusy = false,
  onBack,
}: StudioHeaderProps) {
  const FallbackIcon =
    sourceType === 'youtube' ? Video : sourceType === 'local_audio' ? FileAudio : FileMusic;

  return (
    <header className={styles.studioTopbar}>
      <div className={styles.topbarLeft}>
        <Button
          variant="ghost"
          size="sm"
          onClick={onBack}
          aria-label="Back to Library"
          title="Back to Library"
        >
          <ArrowLeft size={15} />
        </Button>

        <div className={styles.coverThumb} aria-hidden="true">
          {thumbnailSrc ? (
            <img src={thumbnailSrc} alt="" className={styles.coverThumbImg} />
          ) : (
            <FallbackIcon size={17} />
          )}
        </div>

        <div className={styles.topbarSongMeta}>
          <span className={styles.topbarSongTitle} title={title}>
            {title}
          </span>
          <span className={styles.topbarSongSub}>
            {artist || 'Unknown Artist'} ·{' '}
            <span className="mono">
              Key {soundingKey}
              {capo > 0 ? ` (Capo ${capo} → ${defaultKey})` : ''}
            </span>{' '}
            · <span className="mono">{Math.round(bpm)} BPM</span>
          </span>
        </div>
      </div>

      <div className={styles.topbarRight}>
        {hasTimeline && !editMode && (
          <SegmentedControl
            ariaLabel="Studio layout mode"
            value={viewLayout}
            onChange={onChangeViewLayout}
            options={[
              { id: 'sheet', label: 'Lyrics' },
              { id: 'timeline', label: `Timeline (${timelineCount})` },
            ]}
          />
        )}

        {!focusMode && (
          <button
            type="button"
            className={`${styles.toggleBtn} ${inspectorOpen ? styles.toggleBtnActive : ''}`}
            onClick={onToggleInspector}
            title="Toggle Studio Panel (Play, AI & Sync, Edit)"
            aria-label="Toggle Studio Panel"
            aria-pressed={inspectorOpen}
          >
            <PanelRight size={14} />
            <span className={styles.hideNarrow}>Panel</span>
            {aiBusy && !inspectorOpen && (
              <span className={styles.tabBusyDot} aria-label="AI task running" />
            )}
          </button>
        )}

        <button
          type="button"
          className={`${styles.toggleBtn} ${focusMode ? styles.toggleBtnActive : ''}`}
          onClick={onToggleFocusMode}
          title="Focus Mode (F)"
          aria-pressed={focusMode}
        >
          {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          <span className={styles.hideNarrow}>{focusMode ? 'Exit Focus' : 'Focus'}</span>
        </button>
      </div>
    </header>
  );
}
