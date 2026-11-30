import { useEffect, useState } from 'react';
import {
  FileMusic,
  FileText,
  FolderOpen,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  kordoraApi,
  type MediaToolStatus,
  type SongRecord,
  type SongSummary,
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
  onYoutubeImported: (record: SongRecord) => Promise<void>;
  onDeleteSong: (songId: string) => Promise<void>;
  storageMode: string;
}

const DEFAULT_NEW_CHORDPRO = `{title: Lagu Baru}
{artist: Catatan Pribadi}
{key: C}
{bpm: 100}
{capo: 0}

{comment: Intro}
[C] [G/B] [Am7] [Fmaj7]

{comment: Verse 1}
[C]Tulis lirik dan [G/B]letakkan chord
[Am7]Di dalam kurung [Fmaj7]siku seperti ini`;

export function LibraryView({
  songs,
  loading,
  searchQuery,
  onSearchChange,
  onOpenSong,
  onCreateSong,
  onYoutubeImported,
  onDeleteSong,
  storageMode,
}: LibraryViewProps) {
  const [rawImport, setRawImport] = useState(DEFAULT_NEW_CHORDPRO);
  const [showImport, setShowImport] = useState(false);
  const [ytUrl, setYtUrl] = useState('');
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytProgress, setYtProgress] = useState<YoutubeProgressEvent | null>(null);
  const [toolStatus, setToolStatus] = useState<MediaToolStatus | null>(null);
  const [importingYt, setImportingYt] = useState(false);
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

  const handleImportSubmit = async () => {
    if (!rawImport.trim()) return;
    setSaving(true);
    try {
      const id = `song-${Date.now()}`;
      await onCreateSong(id, rawImport);
      setShowImport(false);
    } finally {
      setSaving(false);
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
      setYtProgress(null);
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
      <div className={styles.topGrid}>
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              <Video size={16} />
              YouTube Audio Import (Local-Only)
            </h2>
            <span className={styles.badge}>
              {toolStatus?.ytDlp && toolStatus?.ffmpeg
                ? `yt-dlp ${toolStatus.ytDlpVersion} + ffmpeg`
                : 'Desktop Tauri'}
            </span>
          </div>
          <p className={styles.muted}>
            Unduh sumber audio YouTube secara lokal ke perangkat Anda lalu putar langsung
            di Song Studio.
          </p>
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
                <X size={14} /> Batal
              </button>
            ) : (
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={handleYoutubeImport}
                disabled={!ytUrl.trim()}
              >
                <Sparkles size={15} />
                Unduh Audio
              </button>
            )}
          </div>

          {ytProgress && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span>{ytProgress.message}</span>
                <span className="mono">{ytProgress.percent}%</span>
              </div>
              <div
                style={{
                  height: 6,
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
            <strong>Mode Local-Only:</strong> Kordora tidak menyimpan atau mendistribusikan
            audio berhak cipta ke server mana pun. Anda bertanggung jawab penuh atas
            kepatuhan hak cipta &amp; ToS dari konten yang Anda unduh atau impor secara lokal.
          </div>
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              <FileText size={16} />
              Impor ChordPro / Teks Tab
            </h2>
            <span className={styles.badge}>{storageMode}</span>
          </div>
          <p className={styles.muted}>
            Buat lagu baru atau tempel format ChordPro (`.cho`) untuk langsung dilatih di
            Song Studio dengan Capo, Transpose, Auto-Scroll, dan Metronome.
          </p>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => setShowImport((v) => !v)}
            >
              <Plus size={15} />
              {showImport ? 'Tutup Editor Impor' : 'Buat / Impor ChordPro'}
            </button>
          </div>
        </section>
      </div>

      {showImport && (
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h3 className={styles.cardTitle}>Editor Impor ChordPro (Format .kordora.json v1.0)</h3>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={handleImportSubmit}
              disabled={saving}
            >
              Simpan &amp; Buka
            </button>
          </div>
          <textarea
            className={styles.textarea}
            value={rawImport}
            onChange={(e) => setRawImport(e.target.value)}
            aria-label="Teks ChordPro"
          />
        </section>
      )}

      <div className={styles.searchBar}>
        <div className={styles.searchInputWrap}>
          <Search size={15} className={styles.searchIcon} />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Cari judul lagu, artis, atau potongan lirik (SQLite FTS5)..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Cari lagu di library"
          />
        </div>
        <span className={styles.badge}>{songs.length} lagu</span>
      </div>

      <div className={styles.songList}>
        {loading ? (
          <div className={styles.empty}>Memuat library lokal...</div>
        ) : songs.length === 0 ? (
          <div className={styles.empty}>
            <FileMusic size={24} />
            <div>Belum ada lagu yang cocok dengan pencarian Anda.</div>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => setShowImport(true)}
            >
              <Plus size={14} /> Tambah Lagu Pertama
            </button>
          </div>
        ) : (
          songs.map((song) => (
            <div key={song.id} className={styles.songRow}>
              <button
                type="button"
                className={styles.songMetaBtn}
                onClick={() => onOpenSong(song.id)}
              >
                <span className={styles.songTitle}>{song.title}</span>
                <span className={styles.songSub}>
                  <span>{song.artist || 'Tanpa Artis'}</span>
                  <span>•</span>
                  <span className="mono">Key {song.defaultKey}</span>
                  <span>•</span>
                  <span className="mono">{Math.round(song.defaultBpm)} BPM</span>
                  {song.capo > 0 && (
                    <>
                      <span>•</span>
                      <span className="mono">Capo {song.capo}</span>
                    </>
                  )}
                  <span className={styles.badge}>{song.sourceType}</span>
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
                  title={`Hapus ${song.title}`}
                  aria-label={`Hapus ${song.title}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
