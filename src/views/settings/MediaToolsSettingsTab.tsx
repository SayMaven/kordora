import { CheckCircle2, Download, FolderOpen, Trash2 } from 'lucide-react';
import type {
  MediaToolStatus,
  RomanizationDictStatus,
  StorageCacheInfo,
} from '../../lib/kordoraApi';
import styles from '../SettingsView.module.css';

interface MediaToolsSettingsTabProps {
  cacheInfo: StorageCacheInfo | null;
  mediaTools: MediaToolStatus | null;
  romaDict: RomanizationDictStatus | null;
  busyKey: string | null;
  downloadProgress: { percent: number; message: string } | null;
  onDownloadRomanizationDict: () => void;
  onDeleteRomanizationDict: () => void;
  onDownloadYtDlp: () => void;
  onDownloadFfmpeg: () => void;
  onSetupAiRuntime: () => void;
  onOpenFolder: (path: string) => void;
}

export function MediaToolsSettingsTab({
  cacheInfo,
  mediaTools,
  romaDict,
  busyKey,
  downloadProgress,
  onDownloadRomanizationDict,
  onDeleteRomanizationDict,
  onDownloadYtDlp,
  onDownloadFfmpeg,
  onSetupAiRuntime,
  onOpenFolder,
}: MediaToolsSettingsTabProps) {
  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <div>
          <h2 className={styles.sectionTitle}>Media, Runtime &amp; Dictionary Tools</h2>
          <p className={styles.sectionDesc}>
            Everything needed for YouTube downloads, audio decoding, local AI execution, and offline Japanese romanization — stored cleanly inside Kordora&apos;s app folder.
          </p>
        </div>
      </div>

      <div className={styles.rowList}>
        {/* 1. yt-dlp */}
        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <span className={styles.settingLabel}>
              yt-dlp (YouTube Audio Downloader)
              {mediaTools?.ytDlp ? (
                <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                  <CheckCircle2 size={11} />
                  Installed · {mediaTools.ytDlpVersion}
                  {mediaTools.ytDlpSource === 'app' ? ' (App Bin)' : ' (PATH)'}
                </span>
              ) : (
                <span className={`${styles.badge} ${styles.badgeWarn}`}>
                  Not Downloaded · ~15 MB
                </span>
              )}
            </span>
            <span className={styles.settingHint}>
              Downloads YouTube audio streams directly into Kordora&apos;s bin folder to keep the installer small.
            </span>
          </div>
          <div className={styles.btnRow}>
            <button
              type="button"
              className={`${styles.btn} ${mediaTools?.ytDlp ? styles.btnSm : styles.btnPrimary}`}
              disabled={busyKey !== null}
              onClick={onDownloadYtDlp}
            >
              <Download size={14} />
              {busyKey === 'dl:yt-dlp'
                ? 'Downloading...'
                : mediaTools?.ytDlp
                  ? 'Update yt-dlp'
                  : 'Download yt-dlp'}
            </button>
          </div>
        </div>

        {/* 2. FFmpeg & ffprobe */}
        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <span className={styles.settingLabel}>
              FFmpeg (Audio Decoder &amp; Cover Art)
              {mediaTools?.ffmpeg ? (
                <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                  <CheckCircle2 size={11} />
                  Installed
                  {mediaTools.ffmpegSource === 'app' ? ' (App Bin)' : ' (PATH)'}
                  {mediaTools.ffprobe ? ' · ffprobe ready' : ' · ffprobe missing'}
                </span>
              ) : (
                <span className={`${styles.badge} ${styles.badgeWarn}`}>
                  Not Found
                  {mediaTools?.ffprobe === false ? ' · ffprobe missing' : ''}
                </span>
              )}
            </span>
            <span className={styles.settingHint}>
              Required for MP3/FLAC/M4A/Opus decoding, YouTube conversion, and cover extraction.
            </span>
          </div>
          <div className={styles.btnRow}>
            <button
              type="button"
              className={`${styles.btn} ${mediaTools?.ffmpeg ? styles.btnSm : styles.btnPrimary}`}
              disabled={busyKey !== null}
              onClick={onDownloadFfmpeg}
            >
              <Download size={14} />
              {busyKey === 'dl:ffmpeg'
                ? 'Downloading...'
                : mediaTools?.ffmpeg
                  ? 'Reinstall FFmpeg'
                  : 'Download FFmpeg'}
            </button>
            {cacheInfo && (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSm}`}
                onClick={() => onOpenFolder(`${cacheInfo.appDataDir}/bin`)}
              >
                <FolderOpen size={13} />
                Open bin
              </button>
            )}
          </div>
        </div>

        {/* 3. Python & AI Runtime via uv */}
        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <span className={styles.settingLabel}>
              Python &amp; AI Libraries (via uv)
              {mediaTools?.python && mediaTools?.aiLibsReady ? (
                <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                  <CheckCircle2 size={11} />
                  {mediaTools.pythonVersion || 'Python'} · Ready
                  {mediaTools.pythonSource === 'app-venv'
                    ? ' (App Venv)'
                    : mediaTools.pythonSource === 'dev-venv'
                      ? ' (Dev Venv)'
                      : ' (System)'}
                </span>
              ) : mediaTools?.python ? (
                <span className={`${styles.badge} ${styles.badgeWarn}`}>
                  {mediaTools.pythonVersion || 'Python'} · AI Libs Missing
                </span>
              ) : (
                <span className={`${styles.badge} ${styles.badgeWarn}`}>
                  Not Installed
                </span>
              )}
            </span>
            <span className={styles.settingHint}>
              Provisions an isolated Python 3.11 runtime via Astral uv and installs numpy, torch, transformers, demucs, stable-ts, onnxruntime &amp; librosa.
            </span>
          </div>
          <div className={styles.btnRow}>
            <button
              type="button"
              className={`${styles.btn} ${
                mediaTools?.python && mediaTools?.aiLibsReady
                  ? styles.btnSm
                  : styles.btnPrimary
              }`}
              disabled={busyKey !== null}
              onClick={onSetupAiRuntime}
            >
              <Download size={14} />
              {busyKey === 'dl:ai-runtime'
                ? 'Setting up...'
                : mediaTools?.python && mediaTools?.aiLibsReady
                  ? 'Re-install / Update'
                  : mediaTools?.uv
                    ? 'Setup Python & AI'
                    : 'Download uv & Setup'}
            </button>
          </div>
        </div>

        {/* 4. Romanization Dictionary (IPADIC + UniDic) */}
        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <span className={styles.settingLabel}>
              Romanization Dictionary (IPADIC + UniDic)
              {romaDict?.installed ? (
                <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                  <CheckCircle2 size={11} />
                  Installed · {(romaDict.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                </span>
              ) : (
                <span className={`${styles.badge} ${styles.badgeWarn}`}>
                  Optional
                </span>
              )}
            </span>
            <span className={styles.settingHint}>
              Full Japanese morphological analyzer (IPADIC, ~10.5 MB zip) plus UniDic rare-kanji supplement (~0.6 MB). Kana &amp; Hangul work offline without any download.
            </span>
            {busyKey === 'dl:unidic' && downloadProgress && (
              <>
                <span className={styles.settingHint}>
                  {downloadProgress.message} · {downloadProgress.percent}%
                </span>
                <div className={styles.progressBar} aria-hidden="true">
                  <div
                    className={styles.progressFill}
                    style={{
                      width: `${Math.min(100, Math.max(4, downloadProgress.percent))}%`,
                    }}
                  />
                </div>
              </>
            )}
          </div>
          <div className={styles.btnRow}>
            <button
              type="button"
              className={`${styles.btn} ${romaDict?.installed ? styles.btnSm : styles.btnPrimary}`}
              disabled={busyKey !== null}
              onClick={onDownloadRomanizationDict}
            >
              <Download size={14} />
              {busyKey === 'dl:unidic' ? 'Downloading...' : 'Download Dictionary'}
            </button>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSm}`}
              disabled={busyKey !== null || !romaDict?.installed}
              onClick={onDeleteRomanizationDict}
            >
              <Trash2 size={13} />
              Delete
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
