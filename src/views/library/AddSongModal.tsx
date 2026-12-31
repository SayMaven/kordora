import {
  AlertTriangle,
  Download,
  FileAudio,
  FileText,
  FolderOpen,
  Loader2,
  Plus,
  Upload,
  Video,
} from 'lucide-react';
import { Badge, Button, Modal, SegmentedControl } from '../../components/ui';
import type {
  MediaToolStatus,
  YoutubePreviewInfo,
  YoutubeProgressEvent,
} from '../../lib/kordoraApi';
import styles from '../LibraryView.module.css';

export type ImportTab = 'local' | 'youtube' | 'chordpro';

interface AddSongModalProps {
  open: boolean;
  importTab: ImportTab;
  onChangeTab: (tab: ImportTab) => void;
  onClose: () => void;
  toolStatus: MediaToolStatus | null;
  // Local audio
  localTitle: string;
  onChangeLocalTitle: (v: string) => void;
  localArtist: string;
  onChangeLocalArtist: (v: string) => void;
  importingLocal: boolean;
  importingLocalName?: string | null;
  localError: string | null;
  onLocalAudioFile: (file: File) => void;
  // YouTube
  ytUrl: string;
  onChangeYtUrl: (v: string) => void;
  importingYt: boolean;
  ytError: string | null;
  ytProgress: YoutubeProgressEvent | null;
  ytPreview: YoutubePreviewInfo | null;
  ytPreviewLoading: boolean;
  onYoutubeImport: () => void;
  onCancelYoutube: () => void;
  // ChordPro / project
  hasProjectImporter: boolean;
  onImportProjectFile: (file: File) => void;
  showChordProBox: boolean;
  onShowChordProBox: (v: boolean) => void;
  rawImport: string;
  onChangeRawImport: (v: string) => void;
  saving: boolean;
  onImportChordProSubmit: () => void;
}

export function AddSongModal({
  open,
  importTab,
  onChangeTab,
  onClose,
  toolStatus,
  localTitle,
  onChangeLocalTitle,
  localArtist,
  onChangeLocalArtist,
  importingLocal,
  importingLocalName,
  localError,
  onLocalAudioFile,
  ytUrl,
  onChangeYtUrl,
  importingYt,
  ytError,
  ytProgress,
  ytPreview,
  ytPreviewLoading,
  onYoutubeImport,
  onCancelYoutube,
  hasProjectImporter,
  onImportProjectFile,
  showChordProBox,
  onShowChordProBox,
  rawImport,
  onChangeRawImport,
  saving,
  onImportChordProSubmit,
}: AddSongModalProps) {
  const ffmpegMissing = toolStatus !== null && !toolStatus.ffmpeg;
  const isBusy = importingLocal || importingYt || saving;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isBusy) onClose();
      }}
      title={importingLocal || importingYt ? 'Importing Song...' : 'Add Song'}
      subtitle={
        importingLocal || importingYt
          ? 'Please wait — Song Studio will open automatically when ready.'
          : 'Import local audio, grab audio from YouTube, or paste a ChordPro chart.'
      }
    >
      {importingLocal ? (
        <div className={styles.importProgressCard} role="status" aria-live="polite">
          <div className={styles.importProgressHeader}>
            <Loader2 size={20} className={styles.spinIcon} />
            <div className={styles.importProgressMeta}>
              <strong className={styles.importProgressTitle}>
                {localTitle.trim() || importingLocalName || 'Local Audio'}
              </strong>
              <span className={styles.muted}>
                Copying audio, extracting metadata, and analyzing chords...
              </span>
            </div>
          </div>
          <div className={styles.importProgressTrack}>
            <div className={styles.importProgressIndeterminate} />
          </div>
        </div>
      ) : importingYt ? (
        <div className={styles.importProgressCard} role="status" aria-live="polite">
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

          <div className={styles.importProgressHeader}>
            <Loader2 size={18} className={styles.spinIcon} />
            <div className={styles.importProgressMeta}>
              <strong className={styles.importProgressTitle}>
                {ytProgress?.message || 'Downloading from YouTube...'}
              </strong>
              <span className="mono" style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                {ytProgress?.percent ?? 5}% complete
              </span>
            </div>
          </div>

          <div className={styles.importProgressTrack}>
            <div
              className={styles.importProgressFill}
              style={{ width: `${Math.max(4, ytProgress?.percent ?? 5)}%` }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button variant="secondary" size="sm" onClick={onCancelYoutube}>
              Cancel Import
            </Button>
          </div>
        </div>
      ) : (
        <>
          <SegmentedControl
            ariaLabel="Import source"
            value={importTab}
            onChange={onChangeTab}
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
                onChange={(e) => onChangeLocalTitle(e.target.value)}
                placeholder="Song title (optional, auto-detected from metadata/filename)"
                aria-label="Local song title"
              />
              <input
                type="text"
                className={styles.input}
                value={localArtist}
                onChange={(e) => onChangeLocalArtist(e.target.value)}
                placeholder="Artist name (optional)"
                aria-label="Local artist name"
              />
              <label className={styles.dropZone}>
                <Upload size={22} style={{ color: 'var(--c-accent)' }} />
                <span style={{ fontSize: 13.5, fontWeight: 600 }}>Choose Audio File</span>
                <span className={styles.muted} style={{ fontSize: 11.5 }}>
                  Supports MP3, WAV, M4A, FLAC, OGG, AAC
                </span>
                <input
                  type="file"
                  accept=".mp3,.wav,.m4a,.flac,.ogg,.aac,audio/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) onLocalAudioFile(file);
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <p className={styles.muted}>Download YouTube audio &amp; thumbnail for offline practice.</p>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <Badge tone={toolStatus?.ytDlp ? 'success' : 'neutral'} mono>
                    {toolStatus?.ytDlp ? `yt-dlp ${toolStatus.ytDlpVersion}` : 'yt-dlp missing'}
                  </Badge>
                  <Badge tone={toolStatus?.ffmpeg ? 'success' : 'warn'} mono>
                    {toolStatus?.ffmpeg ? 'FFmpeg ready' : 'FFmpeg missing'}
                  </Badge>
                </div>
              </div>

              {ffmpegMissing && (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 'var(--r-sm)',
                    border: '1px solid color-mix(in oklch, var(--c-warn) 40%, transparent)',
                    background: 'var(--c-warn-soft)',
                    fontSize: 12,
                    color: 'var(--c-ink)',
                  }}
                >
                  <AlertTriangle size={14} style={{ color: 'var(--c-warn)', flexShrink: 0 }} />
                  <span>
                    FFmpeg is required to convert YouTube audio and decode chords. Download it from{' '}
                    <strong>Settings → Media Tools</strong>.
                  </span>
                </div>
              )}

              <div className={styles.row}>
                <input
                  type="url"
                  className={styles.input}
                  value={ytUrl}
                  onChange={(e) => onChangeYtUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  aria-label="YouTube URL"
                />
                <Button
                  variant="primary"
                  size="md"
                  onClick={onYoutubeImport}
                  disabled={!ytUrl.trim()}
                >
                  <Download size={14} />
                  Import
                </Button>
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
              {hasProjectImporter && (
                <label className={styles.dropZone} style={{ padding: '14px 16px' }}>
                  <FolderOpen size={18} style={{ color: 'var(--c-accent)' }} />
                  <span style={{ fontSize: 13, fontWeight: 600 }}>Open .kordora.json Project File</span>
                  <input
                    type="file"
                    accept=".json,.kordora.json"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) onImportProjectFile(file);
                    }}
                  />
                </label>
              )}

              <p className={styles.muted}>
                Or create a new song / paste ChordPro (`.cho`) syntax to open directly in Song Studio.
              </p>

              {!showChordProBox ? (
                <Button variant="primary" size="md" onClick={() => onShowChordProBox(true)}>
                  <Plus size={14} />
                  Create / Paste ChordPro
                </Button>
              ) : (
                <>
                  <textarea
                    className={styles.textarea}
                    value={rawImport}
                    onChange={(e) => onChangeRawImport(e.target.value)}
                    aria-label="ChordPro chart text"
                  />
                  <div className={styles.row} style={{ justifyContent: 'flex-end' }}>
                    <Button variant="secondary" size="sm" onClick={() => onShowChordProBox(false)}>
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={onImportChordProSubmit}
                      disabled={saving}
                    >
                      {saving ? 'Saving...' : 'Save & Open'}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
