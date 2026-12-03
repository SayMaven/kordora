import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileAudio,
  FileMusic,
  FileText,
  FolderOpen,
  LayoutGrid,
  List,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { Badge, Button, EmptyState, Modal, SegmentedControl } from '../components/ui';
import {
  kordoraApi,
  type MediaToolStatus,
  type SongRecord,
  type SongSummary,
  type YoutubePreviewInfo,
  type YoutubeProgressEvent,
} from '../lib/kordoraApi';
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
type ImportTab = 'local' | 'youtube' | 'chordpro';

const DEFAULT_NEW_CHORDPRO = `{title: New Song}
{artist: Guitarist}
{key: G}
{bpm: 96}

{comment: Verse 1}
[G]Write your chords and [D/F#]lyrics here
[Em7]Then practice in [Cadd9]Song Studio`;

const SOURCE_LABELS: Record<string, string> = {
  local_audio: 'Audio',
  youtube: 'YouTube',
  chordpro: 'ChordPro',
};

function formatDurationBadge(ms: number): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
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
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('recent');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importTab, setImportTab] = useState<ImportTab>('local');
  const [dragHover, setDragHover] = useState(false);

  const [rawImport, setRawImport] = useState(DEFAULT_NEW_CHORDPRO);
  const [showChordProBox, setShowChordProBox] = useState(false);

  const [localTitle, setLocalTitle] = useState('');
  const [localArtist, setLocalArtist] = useState('');
  const [importingLocal, setImportingLocal] = useState(false);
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

  const handleCancelYoutube = async () => {
    await kordoraApi.cancelYoutubeImport();
  };

  const renderFallbackIcon = (sourceType: string, size = 22) => {
    if (sourceType === 'youtube') return <Video size={size} />;
    if (sourceType === 'local_audio') return <FileAudio size={size} />;
    return <FileMusic size={size} />;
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
                renderFallbackIcon(heroSong.sourceType, 26)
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
          <select
            className={styles.select}
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SortOrder)}
            aria-label="Sort songs"
          >
            <option value="recent">Sort: Recent</option>
            <option value="title">Sort: Title A–Z</option>
            <option value="bpm">Sort: Tempo (BPM)</option>
          </select>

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

      {loading ? (
        <EmptyState
          icon={<FileMusic size={22} />}
          title="Loading your library..."
          description="Reading songs and chord sheets."
        />
      ) : filteredSongs.length === 0 ? (
        <EmptyState
          icon={<FileMusic size={22} />}
          title={searchQuery.trim() || sourceFilter !== 'all' ? 'No matching songs' : 'Your library is empty'}
          description={
            searchQuery.trim() || sourceFilter !== 'all'
              ? 'Try another search query or switch the source filter.'
              : 'Import an audio file, paste a YouTube link, or create a ChordPro chart to get started.'
          }
          action={
            <Button variant="primary" size="md" onClick={() => setImportModalOpen(true)}>
              <Plus size={15} />
              Add Your First Song
            </Button>
          }
        />
      ) : viewMode === 'grid' ? (
        <div className={styles.songGrid} aria-label="Library song grid">
          {filteredSongs.map((song) => {
            const thumbSrc = thumbs[song.id];
            const durLabel = formatDurationBadge(song.durationMs);
            const isActive = song.id === activeSongId;
            return (
              <article
                key={song.id}
                className={`${styles.songCard} ${isActive ? styles.songCardActive : ''}`}
              >
                <div
                  className={styles.cardCoverWrap}
                  onClick={() => onOpenSong(song.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenSong(song.id);
                    }
                  }}
                  aria-label={`Open ${song.title}`}
                >
                  {thumbSrc ? (
                    <img src={thumbSrc} alt="" className={styles.cardCoverImg} />
                  ) : (
                    renderFallbackIcon(song.sourceType, 28)
                  )}
                  <span className={styles.cardSourceBadge}>
                    {SOURCE_LABELS[song.sourceType] ?? song.sourceType}
                  </span>
                  <button
                    type="button"
                    className={styles.cardDeleteBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDeleteSong(song.id);
                    }}
                    aria-label={`Delete ${song.title}`}
                    title="Delete song"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                <div className={styles.cardBody} onClick={() => onOpenSong(song.id)}>
                  <div>
                    <div className={styles.cardTitle}>{song.title}</div>
                    <div className={styles.cardArtist}>{song.artist || 'Unknown Artist'}</div>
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
          })}
        </div>
      ) : (
        <div className={styles.songList} aria-label="Library song list">
          {filteredSongs.map((song) => {
            const thumbSrc = thumbs[song.id];
            const durLabel = formatDurationBadge(song.durationMs);
            return (
              <div key={song.id} className={styles.songRow}>
                <button
                  type="button"
                  className={styles.songMain}
                  onClick={() => onOpenSong(song.id)}
                >
                  <span className={styles.songThumb} aria-hidden="true">
                    {thumbSrc ? (
                      <img src={thumbSrc} alt="" className={styles.songThumbImg} />
                    ) : (
                      renderFallbackIcon(song.sourceType, 18)
                    )}
                  </span>
                  <span className={styles.songMetaCol}>
                    <span className={styles.songTitle}>{song.title}</span>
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
                      <Badge>{SOURCE_LABELS[song.sourceType] ?? song.sourceType}</Badge>
                    </span>
                  </span>
                </button>

                <div className={styles.row}>
                  <Button variant="secondary" size="sm" onClick={() => onOpenSong(song.id)}>
                    <FolderOpen size={13} />
                    Open
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void onDeleteSong(song.id)}
                    aria-label={`Delete ${song.title}`}
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={importModalOpen}
        onClose={() => {
          if (!importingLocal && !importingYt && !saving) {
            setImportModalOpen(false);
          }
        }}
        title="Add Song"
        subtitle="Import local audio, grab audio from YouTube, or paste a ChordPro chart."
      >
        <SegmentedControl
          ariaLabel="Import source"
          value={importTab}
          onChange={setImportTab}
          options={[
            { id: 'local', label: 'Audio File', icon: <FileAudio size={13} /> },
            { id: 'youtube', label: 'YouTube', icon: <Video size={13} /> },
            { id: 'chordpro', label: 'ChordPro / Project', icon: <FileText size={13} /> },
          ]}
        />

        {importTab === 'local' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p className={styles.muted}>
              Select an audio file (MP3, WAV, M4A, FLAC, OGG). Title, artist, and album cover are
              automatically extracted from embedded metadata when available.
            </p>
            <input
              type="text"
              className={styles.input}
              value={localTitle}
              onChange={(e) => setLocalTitle(e.target.value)}
              placeholder="Song title (optional, auto-detected from metadata/filename)"
              aria-label="Local song title"
              disabled={importingLocal}
            />
            <input
              type="text"
              className={styles.input}
              value={localArtist}
              onChange={(e) => setLocalArtist(e.target.value)}
              placeholder="Artist name (optional)"
              aria-label="Local artist name"
              disabled={importingLocal}
            />
            <label className={styles.dropZone}>
              <Upload size={22} style={{ color: 'var(--c-accent)' }} />
              <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                {importingLocal ? 'Copying & analyzing chords...' : 'Choose Audio File'}
              </span>
              <span className={styles.muted} style={{ fontSize: 11.5 }}>
                Supports MP3, WAV, M4A, FLAC, OGG, AAC
              </span>
              <input
                type="file"
                accept=".mp3,.wav,.m4a,.flac,.ogg,.aac,audio/*"
                style={{ display: 'none' }}
                disabled={importingLocal}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleLocalAudioFile(file);
                }}
              />
            </label>
            {localError && (
              <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>{localError}</p>
            )}
          </div>
        )}

        {importTab === 'youtube' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <p className={styles.muted}>Download YouTube audio &amp; thumbnail for offline practice.</p>
              <Badge tone={toolStatus?.ytDlp && toolStatus?.ffmpeg ? 'success' : 'neutral'} mono>
                {toolStatus?.ytDlp ? `yt-dlp ${toolStatus.ytDlpVersion}` : 'Desktop App'}
              </Badge>
            </div>
            <div className={styles.row}>
              <input
                type="url"
                className={styles.input}
                value={ytUrl}
                onChange={(e) => setYtUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                aria-label="YouTube URL"
                disabled={importingYt}
              />
              {importingYt ? (
                <Button variant="secondary" size="md" onClick={handleCancelYoutube}>
                  Cancel
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleYoutubeImport}
                  disabled={!ytUrl.trim()}
                >
                  <Download size={14} />
                  Import
                </Button>
              )}
            </div>

            {ytPreviewLoading && !ytPreview && (
              <p className={styles.muted} style={{ fontSize: 12 }}>
                Fetching YouTube preview...
              </p>
            )}

            {ytPreview && (
              <div className={styles.previewCard}>
                {ytPreview.thumbnailDataUrl && (
                  <img src={ytPreview.thumbnailDataUrl} alt="" className={styles.previewThumb} />
                )}
                <div className={styles.previewMeta}>
                  <span className={styles.previewTitle}>{ytPreview.title}</span>
                  {ytPreview.author && <span className={styles.previewAuthor}>{ytPreview.author}</span>}
                </div>
              </div>
            )}

            {ytProgress && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                  <span>{ytProgress.message}</span>
                  <span className="mono">{ytProgress.percent}%</span>
                </div>
                <div
                  style={{
                    height: 5,
                    borderRadius: 999,
                    background: 'var(--c-panel)',
                    border: '1px solid var(--c-border)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${ytProgress.percent}%`,
                      height: '100%',
                      background: 'var(--c-accent)',
                      transition: 'width 200ms ease',
                    }}
                  />
                </div>
              </div>
            )}

            {ytError && (
              <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>{ytError}</p>
            )}

            <div className={styles.disclaimer}>
              Audio files are stored locally on your device. Please ensure you have permission to use
              imported media.
            </div>
          </div>
        )}

        {importTab === 'chordpro' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {onImportProjectJson && (
              <label
                className={styles.dropZone}
                style={{ padding: '14px 16px' }}
              >
                <FolderOpen size={18} style={{ color: 'var(--c-accent)' }} />
                <span style={{ fontSize: 13, fontWeight: 600 }}>Open .kordora.json Project File</span>
                <input
                  type="file"
                  accept=".json,.kordora.json"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const raw = await file.text();
                      await onImportProjectJson(raw);
                      setImportModalOpen(false);
                    } catch (err) {
                      setLocalError(err instanceof Error ? err.message : String(err));
                    } finally {
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            )}

            <p className={styles.muted}>
              Or create a new song / paste ChordPro (`.cho`) syntax to open directly in Song Studio.
            </p>

            {!showChordProBox ? (
              <Button variant="primary" size="md" onClick={() => setShowChordProBox(true)}>
                <Plus size={14} />
                Create / Paste ChordPro
              </Button>
            ) : (
              <>
                <textarea
                  className={styles.textarea}
                  value={rawImport}
                  onChange={(e) => setRawImport(e.target.value)}
                  aria-label="ChordPro chart text"
                />
                <div className={styles.row} style={{ justifyContent: 'flex-end' }}>
                  <Button variant="secondary" size="sm" onClick={() => setShowChordProBox(false)}>
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleImportSubmit}
                    disabled={saving}
                  >
                    {saving ? 'Saving...' : 'Save & Open'}
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
