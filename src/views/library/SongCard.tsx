import { FileAudio, FileMusic, FolderOpen, Trash2, Video } from 'lucide-react';
import { Badge, Button } from '../../components/ui';
import type { SongSummary } from '../../lib/kordoraApi';
import styles from '../LibraryView.module.css';

const SOURCE_LABELS: Record<string, string> = {
  local_audio: 'Audio',
  youtube: 'YouTube',
  chordpro: 'ChordPro',
};

export function formatDurationBadge(ms: number): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function renderSourceFallbackIcon(sourceType: string, size = 22) {
  if (sourceType === 'youtube') return <Video size={size} />;
  if (sourceType === 'local_audio') return <FileAudio size={size} />;
  return <FileMusic size={size} />;
}

interface SongItemProps {
  song: SongSummary;
  thumbSrc?: string | null;
  isActive: boolean;
  onOpen: (songId: string) => void;
  onRequestDelete: (song: SongSummary) => void;
}

export function SongGridCard({
  song,
  thumbSrc,
  isActive,
  onOpen,
  onRequestDelete,
}: SongItemProps) {
  const durLabel = formatDurationBadge(song.durationMs);

  return (
    <article className={`${styles.songCard} ${isActive ? styles.songCardActive : ''}`}>
      <div
        className={styles.cardCoverWrap}
        onClick={() => onOpen(song.id)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen(song.id);
          }
        }}
        aria-label={`Open ${song.title}`}
      >
        {thumbSrc ? (
          <img src={thumbSrc} alt="" className={styles.cardCoverImg} />
        ) : (
          renderSourceFallbackIcon(song.sourceType, 28)
        )}
        <span className={styles.cardSourceBadge}>
          {SOURCE_LABELS[song.sourceType] ?? song.sourceType}
        </span>
        <button
          type="button"
          className={styles.cardDeleteBtn}
          onClick={(e) => {
            e.stopPropagation();
            onRequestDelete(song);
          }}
          aria-label={`Delete ${song.title}`}
          title="Delete song"
        >
          <Trash2 size={13} />
        </button>
      </div>

      <div className={styles.cardBody} onClick={() => onOpen(song.id)}>
        <div>
          <div className={styles.cardTitle} title={song.title}>
            {song.title}
          </div>
          <div className={styles.cardArtist} title={song.artist || 'Unknown Artist'}>
            {song.artist || 'Unknown Artist'}
          </div>
        </div>
        <div className={styles.cardMetaRow}>
          <div className={styles.chipGroup}>
            <Badge mono tone={isActive ? 'accent' : 'neutral'}>
              Key {song.defaultKey}
            </Badge>
            <Badge mono>{Math.round(song.defaultBpm)} BPM</Badge>
            {song.capo > 0 && <Badge mono>Capo {song.capo}</Badge>}
          </div>
          {durLabel && <span className="mono">{durLabel}</span>}
        </div>
      </div>
    </article>
  );
}

export function SongListRow({
  song,
  thumbSrc,
  isActive,
  onOpen,
  onRequestDelete,
}: SongItemProps) {
  const durLabel = formatDurationBadge(song.durationMs);

  return (
    <div className={`${styles.songRow} ${isActive ? styles.songCardActive : ''}`}>
      <button
        type="button"
        className={styles.songMain}
        onClick={() => onOpen(song.id)}
      >
        <span className={styles.songThumb} aria-hidden="true">
          {thumbSrc ? (
            <img src={thumbSrc} alt="" className={styles.songThumbImg} />
          ) : (
            renderSourceFallbackIcon(song.sourceType, 18)
          )}
        </span>
        <span className={styles.songMetaCol}>
          <span className={styles.songTitle} title={song.title}>
            {song.title}
          </span>
          <span className={styles.songSub}>
            <span>{song.artist || 'Unknown Artist'}</span>
            <span>·</span>
            <span className="mono">Key {song.defaultKey}</span>
            <span>·</span>
            <span className="mono">{Math.round(song.defaultBpm)} BPM</span>
            {song.capo > 0 && (
              <>
                <span>·</span>
                <span className="mono">Capo {song.capo}</span>
              </>
            )}
            {durLabel && (
              <>
                <span>·</span>
                <span className="mono">{durLabel}</span>
              </>
            )}
            <Badge tone={isActive ? 'accent' : 'neutral'}>
              {SOURCE_LABELS[song.sourceType] ?? song.sourceType}
            </Badge>
          </span>
        </span>
      </button>

      <div className={styles.row}>
        <Button variant="secondary" size="sm" onClick={() => onOpen(song.id)}>
          <FolderOpen size={13} />
          Open
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onRequestDelete(song)}
          aria-label={`Delete ${song.title}`}
          title="Delete song"
        >
          <Trash2 size={14} />
        </Button>
      </div>
    </div>
  );
}
