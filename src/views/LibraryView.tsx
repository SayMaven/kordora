import { useEffect, useState } from 'react';
import {
  Download,
  FileAudio,
  FileMusic,
  FileText,
  FolderOpen,
  Plus,
  Search,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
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
  onOpenSong: (songId: string) => void;
  onCreateSong: (songId: string, rawChordPro: string) => Promise<void>;
  onImportProjectJson?: (rawJson: string) => Promise<void>;
  onYoutubeImported: (record: SongRecord) => Promise<void>;
  onDeleteSong: (songId: string) => Promise<void>;
  storageMode: string;
}

const DEFAULT_NEW_CHORDPRO = `{title: Lagu Baru}
{artist: Gitaris}
{key: G}
{bpm: 96}

{comment: Verse 1}
[G]Tuliskan chord dan [D/F#]lirik di sini
[Em7]Lalu buka di [Cadd9]Song Studio`;

export function LibraryView({
  songs,
  loading,
  searchQuery,
  onSearchChange,
  onOpenSong,
  onCreateSong,
  onImportProjectJson,
  onYoutubeImported,
  onDeleteSong,
  storageMode,
}: LibraryViewProps) {
  const [importTab, setImportTab] = useState<'local' | 'youtube' | 'chordpro'>('local');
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
    if (importTab !== 'youtube' || !/^https?:\/\/(www\.)?(youtube\.com\/.+|youtu\.be\/.+)/i.test(clean)) {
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
  }, [ytUrl, importTab]);

  const handleImportSubmit = async () => {
    if (!rawImport.trim()) return;
    setSaving(true);
    try {
      const id = `song-${Date.now()}`;
      await onCreateSong(id, rawImport);
      setShowChordProBox(false);
    } finally {
      setSaving(false);
    }
  };

  const handleLocalAudioFile = async (file: File) => {
    setLocalError(null);
    setImportingLocal(true);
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
      setYtError('Masukkan URL YouTube yang valid (youtube.com atau youtu.be).');
      return;
    }

    setYtError(null);
    setImportingYt(true);
    setYtProgress({
      stage: 'starting',
      percent: 5,
      message: 'Memulai yt-dlp...',
    });

    const unlisten = await kordoraApi.listenYoutubeProgress((evt) => {
      setYtProgress(evt);
    });

    try {
      const record = await kordoraApi.importYoutubeSong(cleanUrl);
      setYtUrl('');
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

  return (
    <div className={styles.page}>
      <div className={styles.workspaceGrid}>
        <section className={styles.libraryCol} aria-label="Daftar lagu di library">
          <div className={styles.searchBar}>
            <div className={styles.searchInputWrap}>
              <Search size={15} className={styles.searchIcon} />
              <input
                type="search"
                className={styles.searchInput}
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Cari judul lagu, artis, atau potongan lirik (SQLite FTS5)..."
                aria-label="Cari lagu di library"
              />
            </div>
            <span className={styles.badge}>{songs.length} Lagu</span>
          </div>

          <div className={styles.songList}>
            {loading ? (
              <div className={styles.empty}>Memuat library lokal...</div>
            ) : songs.length === 0 ? (
              <div className={styles.empty}>
                <FileMusic size={24} />
                <span>Belum ada lagu yang cocok dengan pencarianmu.</span>
              </div>
            ) : (
              songs.map((song) => {
                const thumbSrc = thumbs[song.id];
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
                        ) : song.sourceType === 'youtube' ? (
                          <Video size={18} />
                        ) : song.sourceType === 'local_audio' ? (
                          <FileAudio size={18} />
                        ) : (
                          <FileMusic size={18} />
                        )}
                      </span>
                      <span className={styles.songMetaCol}>
                        <span className={styles.songTitle}>{song.title}</span>
                        <span className={styles.songSub}>
                          <span>{song.artist || 'Tanpa Artis'}</span>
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
                          <span className={styles.badge}>{song.sourceType}</span>
                        </span>
                      </span>
                    </button>

                    <div className={styles.row}>
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        onClick={() => onOpenSong(song.id)}
                      >
                        <FolderOpen size={14} />
                        Buka
                      </button>
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        onClick={() => onDeleteSong(song.id)}
                        aria-label={`Hapus ${song.title}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <aside className={styles.importCol} aria-label="Tambah atau impor lagu">
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>
                <Plus size={16} />
                Tambah Lagu
              </h2>
              <span className={styles.badge}>{storageMode}</span>
            </div>

            <div className={styles.tabBar} role="tablist" aria-label="Sumber impor lagu">
              <button
                type="button"
                role="tab"
                aria-selected={importTab === 'local'}
                className={`${styles.tabBtn} ${importTab === 'local' ? styles.tabBtnActive : ''}`}
                onClick={() => setImportTab('local')}
              >
                <FileAudio size={13} />
                Audio Lokal
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={importTab === 'youtube'}
                className={`${styles.tabBtn} ${importTab === 'youtube' ? styles.tabBtnActive : ''}`}
                onClick={() => setImportTab('youtube')}
              >
                <Video size={13} />
                YouTube
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={importTab === 'chordpro'}
                className={`${styles.tabBtn} ${importTab === 'chordpro' ? styles.tabBtnActive : ''}`}
                onClick={() => setImportTab('chordpro')}
              >
                <FileText size={13} />
                Proyek / .cho
              </button>
            </div>

            {importTab === 'local' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p className={styles.muted}>
                  Pilih file audio dari perangkat (MP3, WAV, M4A, FLAC, OGG). Judul, artis,
                  dan sampul album akan diekstrak otomatis dari metadata jika tersedia.
                </p>
                <input
                  type="text"
                  className={styles.input}
                  value={localTitle}
                  onChange={(e) => setLocalTitle(e.target.value)}
                  placeholder="Judul lagu (opsional, default dari nama file)"
                  aria-label="Judul lagu lokal"
                  disabled={importingLocal}
                />
                <input
                  type="text"
                  className={styles.input}
                  value={localArtist}
                  onChange={(e) => setLocalArtist(e.target.value)}
                  placeholder="Nama artis (opsional)"
                  aria-label="Nama artis lokal"
                  disabled={importingLocal}
                />
                <label className={styles.dropZone}>
                  <Upload size={20} style={{ color: 'var(--c-accent)' }} />
                  <span style={{ fontSize: 13, fontWeight: 600 }}>
                    {importingLocal ? 'Menyalin & mendeteksi chord...' : 'Pilih File Audio Lokal'}
                  </span>
                  <span className={styles.muted} style={{ fontSize: 11 }}>
                    MP3, WAV, M4A, FLAC, OGG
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
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>
                    {localError}
                  </p>
                )}
              </div>
            )}

            {importTab === 'youtube' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <p className={styles.muted}>Unduh audio YouTube ke lokal &amp; deteksi chord.</p>
                  <span className={styles.badge}>
                    {toolStatus?.ytDlp && toolStatus?.ffmpeg
                      ? `yt-dlp ${toolStatus.ytDlpVersion}`
                      : 'Desktop Tauri'}
                  </span>
                </div>
                <div className={styles.row}>
                  <input
                    type="url"
                    className={styles.input}
                    value={ytUrl}
                    onChange={(e) => setYtUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    aria-label="URL YouTube"
                    disabled={importingYt}
                  />
                  {importingYt ? (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={handleCancelYoutube}
                    >
                      Batal
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.btnPrimary}
                      onClick={handleYoutubeImport}
                      disabled={!ytUrl.trim()}
                    >
                      <Download size={14} />
                      Unduh
                    </button>
                  )}
                </div>

                {ytPreviewLoading && !ytPreview && (
                  <p className={styles.muted} style={{ fontSize: 12 }}>
                    Mengambil preview thumbnail YouTube...
                  </p>
                )}

                {ytPreview && (
                  <div className={styles.previewCard}>
                    {ytPreview.thumbnailDataUrl && (
                      <img
                        src={ytPreview.thumbnailDataUrl}
                        alt=""
                        className={styles.previewThumb}
                      />
                    )}
                    <div className={styles.previewMeta}>
                      <span className={styles.previewTitle}>{ytPreview.title}</span>
                      {ytPreview.author && (
                        <span className={styles.previewAuthor}>{ytPreview.author}</span>
                      )}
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
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--c-danger)' }}>
                    {ytError}
                  </p>
                )}

                <div className={styles.disclaimer}>
                  <strong>Mode Local-Only:</strong> Audio hanya disimpan di perangkatmu.
                  Pengguna bertanggung jawab penuh atas hak cipta sumber yang diunduh.
                </div>
              </div>
            )}

            {importTab === 'chordpro' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {onImportProjectJson && (
                  <label className={styles.btnSecondary} style={{ cursor: 'pointer', justifyContent: 'center' }}>
                    <FolderOpen size={14} />
                    Buka File .kordora.json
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
                  Atau buat lagu baru / tempel format ChordPro (`.cho`) untuk langsung dilatih di Studio.
                </p>

                {!showChordProBox ? (
                  <button
                    type="button"
                    className={styles.btnPrimary}
                    style={{ justifyContent: 'center' }}
                    onClick={() => setShowChordProBox(true)}
                  >
                    <Plus size={14} />
                    Buat / Tempel ChordPro
                  </button>
                ) : (
                  <>
                    <textarea
                      className={styles.textarea}
                      value={rawImport}
                      onChange={(e) => setRawImport(e.target.value)}
                      aria-label="Teks ChordPro untuk diimpor"
                    />
                    <div className={styles.row} style={{ justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        onClick={() => setShowChordProBox(false)}
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        className={styles.btnPrimary}
                        onClick={handleImportSubmit}
                        disabled={saving}
                      >
                        {saving ? 'Menyimpan...' : 'Simpan & Buka'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
