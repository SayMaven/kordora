import { ExternalLink } from 'lucide-react';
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <img
              src="/kordora.svg"
              alt="Kordora"
              width={44}
              height={44}
              style={{ flexShrink: 0, display: 'block' }}
            />
            <div>
              <h2 className={styles.sectionTitle}>
                {appInfo?.name ?? 'Kordora'}{' '}
                <span className={`${styles.badge} ${styles.badgeAccent}`} style={{ marginLeft: 6 }}>
                  v{appInfo?.version ?? '0.2.0'}
                </span>
              </h2>
              <p className={styles.sectionSub}>
                Local-First Desktop Guitar Studio, Chord Lab &amp; AI Transcription
              </p>
            </div>
          </div>
          <div className={styles.btnRow}>
            <button
              type="button"
              className={styles.btn}
              onClick={() =>
                void kordoraApi.openExternalUrl('https://github.com/SayMaven/kordora')
              }
            >
              <ExternalLink size={13} />
              GitHub Repository
            </button>
          </div>
        </div>

        <div className={styles.rowList}>
          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>Developer &amp; Maintainer</span>
              <span className={styles.settingHint}>
                Built and maintained by SayMaven &amp; Kordora contributors.
              </span>
            </div>
            <span className={`${styles.badge} ${styles.badgeNeutral}`}>SayMaven</span>
          </div>

          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>License</span>
              <span className={styles.settingHint}>
                Open-source copyleft software licensed under GNU General Public License v3.0 (GPL-3.0-only).
              </span>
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
              <span className={styles.settingLabel}>Storage &amp; Database</span>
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

      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <div>
            <h2 className={styles.sectionTitle}>Engines, Frameworks &amp; AI Models</h2>
            <p className={styles.sectionSub}>
              Core technologies and local inference models powering Kordora.
            </p>
          </div>
        </div>

        <div className={styles.rowList}>
          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>Desktop Shell &amp; Backend</span>
              <span className={styles.settingHint}>
                Tauri v2 · Rust (2024 Edition) · SQLite (rusqlite, WAL + FTS5) · React 19 · TypeScript · OKLCH Design System
              </span>
            </div>
          </div>

          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>Music Theory &amp; Audio Engine</span>
              <span className={styles.settingHint}>
                Dynamic fretboard voicing solver (58 chord qualities, 6 tunings + custom, 7 scales), ChordPro &amp; word/line LRC parsers, Web Audio guitar synth &amp; real-time pitch tuner.
              </span>
            </div>
          </div>

          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>Chord Recognition Models</span>
              <span className={styles.settingHint}>
                puar-playground/btc-chord (Bi-Directional Transformer) · crema_chords.onnx (CREMA ONNX) · ffmpeg + numpy Chroma DSP fallback.
              </span>
            </div>
          </div>

          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>Lyrics, Sync &amp; Romanization</span>
              <span className={styles.settingHint}>
                Unison API (TTML/LRC) · NetEase (yrc + romalrc/yromalrc) · LRCLIB (word-sync/LRC) · QQ Music · Meta Demucs (htdemucs) · stable-whisper · Lindera IPADIC + UniDic.
              </span>
            </div>
          </div>

          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>Media &amp; Runtime Tooling</span>
              <span className={styles.settingHint}>
                yt-dlp (YouTube audio extraction) · FFmpeg &amp; ffprobe (audio decoding &amp; artwork) · Astral uv (isolated Python 3.11 AI runtime).
              </span>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
