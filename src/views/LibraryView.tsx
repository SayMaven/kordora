import { useEffect, useMemo, useState } from 'react';
import {
  FileMusic,
  LayoutGrid,
  List,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge, Button, EmptyState, Modal, SegmentedControl, SelectDropdown } from '../components/ui';
import {
  kordoraApi,
  type MediaToolStatus,
  type SongRecord,
  type SongSummary,
  type YoutubePreviewInfo,
  type YoutubeProgressEvent,
} from '../lib/kordoraApi';
import { AddSongModal, type ImportTab } from './library/AddSongModal';
import { SongGridCard, SongListRow, renderSourceFallbackIcon } from './library/SongCard';
import styles from './LibraryView.module.css';

interface LibraryViewProps {
  songs: SongSummary[];
  loading: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeSongId?: string | null;
  onOpenSong: (songId: string) => void;
  onCreateSong: (songId: string, rawChordPro: string) => Promise<void>;
  onImportProjectJson?: (rawJson: string) => Promise<void>;
  onYoutubeImported: (record: SongRecord) => Promise<void>;
  onDeleteSong: (songId: string) => Promise<void>;
}

type SourceFilter = 'all' | 'local_audio' | 'youtube' | 'chordpro';
type SortOrder = 'recent' | 'title' | 'bpm';
type ViewMode = 'grid' | 'list';

const PREFS_KEY = 'kordora.library.prefs';

const DEFAULT_NEW_CHORDPRO = `{title: New Song}
{artist: Guitarist}
{key: G}
{bpm: 96}

{comment: Verse 1}
[G]Write your chords and [D/F#]lyrics here
[Em7]Then practice in [Cadd9]Song Studio`;

function readStoredPrefs(): { viewMode: ViewMode; sortOrder: SortOrder } {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { viewMode: 'grid', sortOrder: 'recent' };
    const parsed = JSON.parse(raw) as { viewMode?: string; sortOrder?: string };
    return {
      viewMode: parsed.viewMode === 'list' ? 'list' : 'grid',
      sortOrder:
        parsed.sortOrder === 'title' || parsed.sortOrder === 'bpm'
          ? parsed.sortOrder
          : 'recent',
    };
  } catch {
    return { viewMode: 'grid', sortOrder: 'recent' };
  }
}

export function LibraryView({
  songs,
  loading,
  searchQuery,
  onSearchChange,
  activeSongId,
  onOpenSong,
  onCreateSong,
  onImportProjectJson,
  onYoutubeImported,
  onDeleteSong,
}: LibraryViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>(() => readStoredPrefs().viewMode);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>(() => readStoredPrefs().sortOrder);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importTab, setImportTab] = useState<ImportTab>('local');
  const [dragHover, setDragHover] = useState(false);

  const [pendingDelete, setPendingDelete] = useState<SongSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [rawImport, setRawImport] = useState(DEFAULT_NEW_CHORDPRO);
  const [showChordProBox, setShowChordProBox] = useState(false);

  const [localTitle, setLocalTitle] = useState('');
  const [localArtist, setLocalArtist] = useState('');
  const [importingLocal, setImportingLocal] = useState(false);
  const [importingLocalName, setImportingLocalName] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const [ytUrl, setYtUrl] = useState('');
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytProgress, setYtProgress] = useState<YoutubeProgressEvent | null>(null);
  const [toolStatus, setToolStatus] = useState<MediaToolStatus | null>(null);
  const [importingYt, setImportingYt] = useState(false);
  const [ytPreview, setYtPreview] = useState<YoutubePreviewInfo | null>(null);
  const [ytPreviewLoading, setYtPreviewLoading] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ viewMode, sortOrder }));
    } catch {
      // ignore storage errors
    }
  }, [viewMode, sortOrder]);

  useEffect(() => {
    let active = true;
    void kordoraApi.checkMediaTools().then((status) => {
      if (active) setToolStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const toFetch = songs.filter(
      (s) => Boolean(s.thumbnailPath) && thumbs[s.id] === undefined,
    );
    if (toFetch.length === 0) return;

    void Promise.all(
      toFetch.map(async (s) => {
        try {
          const dataUrl = await kordoraApi.readSongThumbnail(s.id);
          return [s.id, dataUrl] as const;
        } catch {
          return [s.id, null] as const;
        }
      }),
    ).then((entries) => {
      if (!active) return;
      setThumbs((prev) => {
        const next = { ...prev };
        for (const [id, val] of entries) {
          next[id] = val;
        }
        return next;
      });
    });

    return () => {
      active = false;
    };
  }, [songs, thumbs]);

  useEffect(() => {
    const clean = ytUrl.trim();
    if (
      !importModalOpen ||
      importTab !== 'youtube' ||
      !/^https?:\/\/(www\.)?(youtube\.com\/.+|youtu\.be\/.+)/i.test(clean)
    ) {
      setYtPreview(null);
      setYtPreviewLoading(false);
      return;
    }

    let active = true;
    setYtPreviewLoading(true);
    const timer = window.setTimeout(() => {
      void kordoraApi
        .previewYoutubeInfo(clean)
        .then((info) => {
          if (active) setYtPreview(info);
        })
        .catch(() => {
          if (active) setYtPreview(null);
        })
        .finally(() => {
          if (active) setYtPreviewLoading(false);
        });
    }, 450);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [ytUrl, importTab, importModalOpen]);

  const filteredSongs = useMemo(() => {
    const base =
      sourceFilter === 'all'
        ? songs
        : songs.filter((s) => s.sourceType === sourceFilter);
    if (sortOrder === 'title') {
      return [...base].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortOrder === 'bpm') {
      return [...base].sort((a, b) => a.defaultBpm - b.defaultBpm);
    }
    return base;
  }, [songs, sourceFilter, sortOrder]);

  const heroSong = useMemo(
    () => (activeSongId ? songs.find((s) => s.id === activeSongId) ?? null : null),
    [songs, activeSongId],
  );

  const hasActiveFilter = Boolean(searchQuery.trim() || sourceFilter !== 'all');

  const handleImportSubmit = async () => {
    if (!rawImport.trim()) return;
    setSaving(true);
    try {
      const id = `song-${Date.now()}`;
      await onCreateSong(id, rawImport);
      setShowChordProBox(false);
      setImportModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleLocalAudioFile = async (file: File) => {
    setLocalError(null);
    setImportingLocalName(file.name);
    setImportingLocal(true);
    setImportModalOpen(true);
    setImportTab('local');
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const record = await kordoraApi.importLocalAudio(
        file.name,
        bytes,
        localTitle.trim() || undefined,
        localArtist.trim() || undefined,
      );
      setLocalTitle('');
      setLocalArtist('');
      setImportModalOpen(false);
      await onYoutubeImported(record);
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
            ? String((err as { message: unknown }).message)
            : String(err),
      );
    } finally {
      setImportingLocal(false);
      setImportingLocalName(null);
    }
  };

  const handleYoutubeImport = async () => {
    const cleanUrl = ytUrl.trim();
    if (!cleanUrl) return;
    if (!/youtube\.com|youtu\.be/i.test(cleanUrl)) {
      setYtError('Enter a valid YouTube URL (youtube.com or youtu.be).');
      return;
    }

    setYtError(null);
    setImportingYt(true);
    setYtProgress({
      stage: 'starting',
      percent: 5,
      message: 'Starting yt-dlp...',
    });

    const unlisten = await kordoraApi.listenYoutubeProgress((evt) => {
      setYtProgress(evt);
    });

    try {
      const record = await kordoraApi.importYoutubeSong(cleanUrl);
      setYtUrl('');
      setImportModalOpen(false);
      await onYoutubeImported(record);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
            ? String((err as { message: unknown }).message)
            : String(err);
      setYtError(msg);
    } finally {
      unlisten();
      setImportingYt(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await onDeleteSong(pendingDelete.id);
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className={styles.page}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragHover(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setDragHover(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragHover(false);
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        if (/\.(json)$/i.test(file.name) && onImportProjectJson) {
          void file.text().then((raw) => onImportProjectJson(raw));
          return;
        }
        if (/\.(mp3|wav|m4a|flac|ogg|aac|webm)$/i.test(file.name)) {
          void handleLocalAudioFile(file);
        }
      }}
    >
      {dragHover && (
        <div className={styles.dropOverlay}>
          <div className={styles.dropOverlayBox}>
            <Upload size={28} style={{ color: 'var(--c-accent)' }} />
            <strong>Drop audio file or project JSON here</strong>
            <span className={styles.muted}>MP3, WAV, M4A, FLAC, OGG, or .kordora.json</span>
          </div>
        </div>
      )}

      {heroSong && (
        <section className={styles.heroCard} aria-label="Continue practice">
          <div className={styles.heroLeft}>
            <div className={styles.heroThumb}>
              {thumbs[heroSong.id] ? (
                <img src={thumbs[heroSong.id]!} alt="" className={styles.heroThumbImg} />
              ) : (
                renderSourceFallbackIcon(heroSong.sourceType, 26)
              )}
            </div>
            <div className={styles.heroMeta}>
              <span className={styles.heroEyebrow}>Continue Practice</span>
              <h2 className={styles.heroTitle}>{heroSong.title}</h2>
              <div className={styles.heroSub}>
                <span>{heroSong.artist || 'Unknown Artist'}</span>
                <span>·</span>
                <span className="mono">Key {heroSong.defaultKey}</span>
                <span>·</span>
                <span className="mono">{Math.round(heroSong.defaultBpm)} BPM</span>
                {heroSong.capo > 0 && (
                  <>
                    <span>·</span>
                    <span className="mono">Capo {heroSong.capo}</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <Button variant="primary" size="md" onClick={() => onOpenSong(heroSong.id)}>
            <Play size={14} fill="currentColor" />
            Open Studio
          </Button>
        </section>
      )}

      <div className={styles.stickyControls}>
        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search size={15} className={styles.searchIcon} />
            <input
              type="search"
              className={styles.searchInput}
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search songs, artists, or lyrics..."
              aria-label="Search library"
            />
          </div>

          <div className={styles.toolbarActions}>
            <SelectDropdown
              ariaLabel="Sort songs"
              prefix="Sort:"
              value={sortOrder}
              onChange={setSortOrder}
              options={[
                { value: 'recent', label: 'Recent' },
                { value: 'title', label: 'Title A–Z' },
                { value: 'bpm', label: 'Tempo (BPM)' },
              ]}
            />

            <SegmentedControl
              ariaLabel="Library layout"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { id: 'grid', label: 'Grid', icon: <LayoutGrid size={13} /> },
                { id: 'list', label: 'List', icon: <List size={13} /> },
              ]}
            />

            <Button
              variant="primary"
              size="md"
              onClick={() => setImportModalOpen(true)}
            >
              <Plus size={15} />
              Add Song
            </Button>
          </div>
        </div>

        <div className={styles.filterRow}>
          <div className={styles.chipGroup} role="group" aria-label="Filter by source">
            {(
              [
                { id: 'all', label: 'All Songs' },
                { id: 'local_audio', label: 'Local Audio' },
                { id: 'youtube', label: 'YouTube' },
                { id: 'chordpro', label: 'ChordPro' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={`${styles.filterChip} ${sourceFilter === f.id ? styles.filterChipActive : ''}`}
                onClick={() => setSourceFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <Badge mono>{filteredSongs.length} songs</Badge>
        </div>
      </div>

      {loading ? (
        <EmptyState
          icon={<FileMusic size={22} />}
          title="Loading your library..."
          description="Reading songs and chord sheets."
        />
      ) : filteredSongs.length === 0 ? (
        <EmptyState
          icon={<FileMusic size={22} />}
          title={hasActiveFilter ? 'No matching songs' : 'Your library is empty'}
          description={
            hasActiveFilter
              ? 'Try another search query or clear your active filters.'
              : 'Import an audio file, paste a YouTube link, or create a ChordPro chart to get started.'
          }
          action={
            hasActiveFilter ? (
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setSourceFilter('all');
                  onSearchChange('');
                }}
              >
                Clear Filters
              </Button>
            ) : (
              <Button variant="primary" size="md" onClick={() => setImportModalOpen(true)}>
                <Plus size={15} />
                Add Your First Song
              </Button>
            )
          }
        />
      ) : viewMode === 'grid' ? (
        <div className={styles.songGrid} aria-label="Library song grid">
          {filteredSongs.map((song) => (
            <SongGridCard
              key={song.id}
              song={song}
              thumbSrc={thumbs[song.id]}
              isActive={song.id === activeSongId}
              onOpen={onOpenSong}
              onRequestDelete={setPendingDelete}
            />
          ))}
        </div>
      ) : (
        <div className={styles.songList} aria-label="Library song list">
          {filteredSongs.map((song) => (
            <SongListRow
              key={song.id}
              song={song}
              thumbSrc={thumbs[song.id]}
              isActive={song.id === activeSongId}
              onOpen={onOpenSong}
              onRequestDelete={setPendingDelete}
            />
          ))}
        </div>
      )}

      <AddSongModal
        open={importModalOpen}
        importTab={importTab}
        onChangeTab={setImportTab}
        onClose={() => setImportModalOpen(false)}
        toolStatus={toolStatus}
        localTitle={localTitle}
        onChangeLocalTitle={setLocalTitle}
        localArtist={localArtist}
        onChangeLocalArtist={setLocalArtist}
        importingLocal={importingLocal}
        importingLocalName={importingLocalName}
        localError={localError}
        onLocalAudioFile={(file) => void handleLocalAudioFile(file)}
        ytUrl={ytUrl}
        onChangeYtUrl={setYtUrl}
        importingYt={importingYt}
        ytError={ytError}
        ytProgress={ytProgress}
        ytPreview={ytPreview}
        ytPreviewLoading={ytPreviewLoading}
        onYoutubeImport={() => void handleYoutubeImport()}
        onCancelYoutube={() => void kordoraApi.cancelYoutubeImport()}
        hasProjectImporter={Boolean(onImportProjectJson)}
        onImportProjectFile={async (file) => {
          if (!onImportProjectJson) return;
          try {
            const raw = await file.text();
            await onImportProjectJson(raw);
            setImportModalOpen(false);
          } catch (err) {
            setLocalError(err instanceof Error ? err.message : String(err));
          }
        }}
        showChordProBox={showChordProBox}
        onShowChordProBox={setShowChordProBox}
        rawImport={rawImport}
        onChangeRawImport={setRawImport}
        saving={saving}
        onImportChordProSubmit={() => void handleImportSubmit()}
      />

      <Modal
        open={pendingDelete !== null}
        onClose={() => {
          if (!deleting) setPendingDelete(null);
        }}
        title="Delete Song?"
        subtitle="This removes the song, chord timeline, and saved lyrics from your library."
      >
        {pendingDelete && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--r-md)',
                border: '1px solid var(--c-border)',
                background: 'var(--c-panel)',
              }}
            >
              <strong style={{ display: 'block', fontSize: 13.5, color: 'var(--c-ink)' }}>
                {pendingDelete.title}
              </strong>
              <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                {pendingDelete.artist || 'Unknown Artist'} · Key {pendingDelete.defaultKey} ·{' '}
                {Math.round(pendingDelete.defaultBpm)} BPM
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button
                variant="secondary"
                size="md"
                onClick={() => setPendingDelete(null)}
                disabled={deleting}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="md"
                onClick={() => void handleConfirmDelete()}
                disabled={deleting}
              >
                <Trash2 size={14} />
                {deleting ? 'Deleting...' : 'Delete Song'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
