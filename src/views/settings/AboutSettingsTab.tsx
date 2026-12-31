import { ChevronDown, ExternalLink } from 'lucide-react';
import { kordoraApi, type AppInfo } from '../../lib/kordoraApi';
import styles from '../SettingsView.module.css';

interface AboutSettingsTabProps {
  appInfo: AppInfo | null;
}

export function AboutSettingsTab({ appInfo }: AboutSettingsTabProps) {
  return (
    <>
      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img
              src="/kordora.svg"
              alt="Kordora"
              width={40}
              height={40}
              style={{ flexShrink: 0, display: 'block' }}
            />
            <div>
              <h2 className={styles.sectionTitle}>
                {appInfo?.name ?? 'Kordora'}{' '}
                <span className={`${styles.badge} ${styles.badgeAccent}`} style={{ marginLeft: 6 }}>
                  v{appInfo?.version ?? '0.2.1'}
                </span>
              </h2>
              <p className={styles.sectionDesc}>
                Local-First Desktop Guitar Studio, Chord Lab &amp; AI Transcription
              </p>
            </div>
          </div>
          <button
            type="button"
            className={styles.btn}
            onClick={() =>
              void kordoraApi.openExternalUrl('https://github.com/SayMaven/kordora')
            }
          >
            <ExternalLink size={13} />
            GitHub
          </button>
        </div>

        <div className={styles.rowList}>
          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>Maintainer</span>
              <span className={styles.settingHint}>SayMaven &amp; Kordora contributors.</span>
            </div>
            <span className={`${styles.badge} ${styles.badgeNeutral}`}>SayMaven</span>
          </div>

          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>License</span>
              <span className={styles.settingHint}>GNU General Public License v3.0.</span>
            </div>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSm}`}
              onClick={() =>
                void kordoraApi.openExternalUrl(
                  'https://github.com/SayMaven/kordora/blob/main/LICENSE',
                )
              }
            >
              <ExternalLink size={12} />
              GPL-3.0
            </button>
          </div>

          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>Database</span>
              <span className={styles.settingHint}>
                {appInfo?.dbPath ?? 'Local SQLite (WAL + FTS5)'}
              </span>
            </div>
            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
              {appInfo?.storageMode ?? 'local-only'}
            </span>
          </div>
        </div>
      </section>

      <details className={styles.detailsCard}>
        <summary className={styles.detailsSummary}>
          <span>Engines &amp; Core Stack</span>
          <ChevronDown size={15} style={{ color: 'var(--c-muted)' }} />
        </summary>
        <ul className={styles.engineList}>
          <li>
            <strong>Desktop</strong>
            <span>Tauri v2 · Rust 2024 · SQLite WAL+FTS5 · React 19</span>
          </li>
          <li>
            <strong>Chords</strong>
            <span>BTC Transformer · CREMA ONNX · Chroma DSP</span>
          </li>
          <li>
            <strong>Stems</strong>
            <span>Meta Demucs (htdemucs)</span>
          </li>
          <li>
            <strong>Lyrics</strong>
            <span>Unison · NetEase yrc · LRCLIB · QQ Music · Whisper</span>
          </li>
          <li>
            <strong>Romanization</strong>
            <span>Lindera IPADIC + UniDic · CC-CEDICT (CC BY-SA 4.0) · Hangul</span>
          </li>
          <li>
            <strong>Media</strong>
            <span>yt-dlp · FFmpeg &amp; ffprobe · Astral uv (Python 3.11)</span>
          </li>
        </ul>
      </details>
    </>
  );
}
