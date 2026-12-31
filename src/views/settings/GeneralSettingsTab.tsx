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
  matchesQuery: (text: string) => boolean;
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
  matchesQuery,
}: GeneralSettingsTabProps) {
  const showTheme = matchesQuery('Theme Mode light dark Warm Studio Paper Midnight Amp');
  const showPalette =
    Boolean(onChangePalette) &&
    matchesQuery('Studio Accent Palette color Cobalt Sunburst Emerald Violet Crimson');
  const showCoverAccent =
    Boolean(onToggleCoverAccent) &&
    matchesQuery('From the Cover Studio Accent album cover color');
  const showAppearance = showTheme || showPalette || showCoverAccent;

  const showLeftHanded = matchesQuery('Left-Handed Diagrams mirror fretboard');
  const showTuning = matchesQuery('Default Guitar Tuning strings standard drop');
  const showGuitar = showLeftHanded || showTuning;

  if (!showAppearance && !showGuitar) return null;

  return (
    <>
      {showAppearance && (
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <div>
              <h2 className={styles.sectionTitle}>Appearance</h2>
              <p className={styles.sectionDesc}>Theme mode and accent colors.</p>
            </div>
          </div>

          <div className={styles.rowList}>
            {showTheme && (
              <div className={styles.settingRow}>
                <div className={styles.settingInfo}>
                  <span className={styles.settingLabel}>Theme Mode</span>
                  <span className={styles.settingHint}>Warm Paper (light) or Midnight Amp (dark).</span>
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
            )}

            {showPalette && onChangePalette && (
              <div className={styles.settingRowStack}>
                <div className={styles.settingInfo}>
                  <span className={styles.settingLabel}>Accent Palette</span>
                  <span className={styles.settingHint}>OKLCH accents calibrated for readable text.</span>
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
                            style={{ background: p.accentPreview, width: 14, height: 14 }}
                          />
                          <span
                            className={styles.paletteDot}
                            style={{ background: p.rootPreview, width: 14, height: 14 }}
                          />
                        </span>
                        <span>{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {showCoverAccent && onToggleCoverAccent && (
              <div className={styles.settingRow}>
                <div className={styles.settingInfo}>
                  <span className={styles.settingLabel}>From the Cover</span>
                  <span className={styles.settingHint}>
                    Use a contrast-safe accent from album art inside Song Studio only.
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={useCoverAccent}
                  className={`${styles.switch} ${useCoverAccent ? styles.switchOn : ''}`}
                  onClick={onToggleCoverAccent}
                  title="Toggle cover accent in Song Studio"
                >
                  <span className={styles.switchThumb} />
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {showGuitar && (
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <div>
              <h2 className={styles.sectionTitle}>Guitar Defaults</h2>
              <p className={styles.sectionDesc}>Initial diagram orientation and tuning.</p>
            </div>
          </div>

          <div className={styles.rowList}>
            {showLeftHanded && (
              <div className={styles.settingRow}>
                <div className={styles.settingInfo}>
                  <span className={styles.settingLabel}>Left-Handed Diagrams</span>
                  <span className={styles.settingHint}>Mirror chord diagrams and fretboards.</span>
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
            )}

            {showTuning && (
              <div className={styles.settingRow}>
                <div className={styles.settingInfo}>
                  <span className={styles.settingLabel}>Default Tuning</span>
                  <span className={styles.settingHint}>Applied in Song Studio and Chord Lab.</span>
                </div>
                <div className={styles.controlBox}>{tuningControl}</div>
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}
