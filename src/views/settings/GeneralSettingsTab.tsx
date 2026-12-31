import { Moon, Sun } from 'lucide-react';
import type { PaletteId } from '../../App';
import styles from '../SettingsView.module.css';

export interface GeneralPalettePreset {
  id: PaletteId;
  label: string;
  accentPreview: string;
  rootPreview: string;
}

interface GeneralSettingsTabProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  paletteId: PaletteId;
  palettes: readonly GeneralPalettePreset[];
  onChangePalette?: (palette: PaletteId) => void;
  useCoverAccent: boolean;
  onToggleCoverAccent?: () => void;
  leftHanded: boolean;
  onToggleLeftHanded: () => void;
  tuningControl: React.ReactNode;
}

export function GeneralSettingsTab({
  theme,
  onToggleTheme,
  paletteId,
  palettes,
  onChangePalette,
  useCoverAccent,
  onToggleCoverAccent,
  leftHanded,
  onToggleLeftHanded,
  tuningControl,
}: GeneralSettingsTabProps) {
  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <div>
          <h2 className={styles.sectionTitle}>Appearance &amp; Guitar Defaults</h2>
          <p className={styles.sectionDesc}>
            Customize theme mode, curated OKLCH accent palette, handedness, and default tuning.
          </p>
        </div>
      </div>

      <div className={styles.rowList}>
        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <span className={styles.settingLabel}>Theme Mode</span>
            <span className={styles.settingHint}>
              Warm Studio Paper for bright rooms or Midnight Amp for low-light practice.
            </span>
          </div>
          <div className={styles.segmented} role="group" aria-label="Theme Mode">
            <button
              type="button"
              className={`${styles.segBtn} ${theme === 'light' ? styles.segBtnActive : ''}`}
              onClick={() => theme !== 'light' && onToggleTheme()}
            >
              <Sun size={14} />
              Light
            </button>
            <button
              type="button"
              className={`${styles.segBtn} ${theme === 'dark' ? styles.segBtnActive : ''}`}
              onClick={() => theme !== 'dark' && onToggleTheme()}
            >
              <Moon size={14} />
              Dark
            </button>
          </div>
        </div>

        {onChangePalette && (
          <div className={styles.settingRowStack}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>Studio Accent Palette</span>
              <span className={styles.settingHint}>
                Curated perceptual OKLCH accents calibrated for readable text and clear fretboard root markers.
              </span>
            </div>
            <div className={styles.paletteGrid} role="radiogroup" aria-label="Studio Accent Palette">
              {palettes.map((p) => {
                const active = paletteId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`${styles.paletteCard} ${active ? styles.paletteCardActive : ''}`}
                    onClick={() => onChangePalette(p.id)}
                  >
                    <span className={styles.paletteDots} aria-hidden="true">
                      <span
                        className={styles.paletteDot}
                        style={{ background: p.accentPreview }}
                      />
                      <span
                        className={styles.paletteDot}
                        style={{ background: p.rootPreview }}
                      />
                    </span>
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {onToggleCoverAccent && (
          <div className={styles.settingRow}>
            <div className={styles.settingInfo}>
              <span className={styles.settingLabel}>From the Cover (Studio Accent)</span>
              <span className={styles.settingHint}>
                Extract a contrast-safe OKLCH accent color from each song&apos;s album cover inside Song Studio. Backgrounds and lyrics stay on your base theme.
              </span>
            </div>
            <button
              type="button"
              className={`${styles.btn} ${useCoverAccent ? styles.btnPrimary : ''}`}
              onClick={onToggleCoverAccent}
              aria-pressed={useCoverAccent}
            >
              {useCoverAccent ? 'ON' : 'OFF'}
            </button>
          </div>
        )}

        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <span className={styles.settingLabel}>Left-Handed Diagrams</span>
            <span className={styles.settingHint}>
              Mirror chord diagrams and interactive fretboards for left-handed players.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={leftHanded}
            className={`${styles.switch} ${leftHanded ? styles.switchOn : ''}`}
            onClick={onToggleLeftHanded}
            title="Toggle left-handed mode"
          >
            <span className={styles.switchThumb} />
          </button>
        </div>

        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <span className={styles.settingLabel}>Default Guitar Tuning</span>
            <span className={styles.settingHint}>
              Initial string tuning applied in Song Studio and Chord Lab.
            </span>
          </div>
          <div className={styles.controlBox}>{tuningControl}</div>
        </div>
      </div>
    </section>
  );
}
