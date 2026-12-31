import {
  AudioWaveform,
  Edit3,
  Languages,
  Layers,
  Mic,
  Search,
  Sparkles,
} from 'lucide-react';
import { Badge } from '../../../components/ui';
import styles from '../../SongStudioView.module.css';

interface AiSyncTabProps {
  hasAudio: boolean;
  timelineCount: number;
  bpm: number;
  defaultKey: string;
  analyzing: boolean;
  analyzingMode: 'fast' | 'demucs';
  analysisPercent: number;
  analysisMessage: string | null;
  canAnalyze: boolean;
  onRequestAnalysis: (mode: 'fast' | 'demucs') => void;
  lyricsSourceLabel: string | null;
  lyricsSyncLabel: string | null;
  hasLyrics: boolean;
  fetchingLyrics: boolean;
  canFetchLyrics: boolean;
  onAutoFetchLyrics: () => void;
  onOpenSearchLyrics: () => void;
  onOpenManualLyrics: () => void;
  whisperModel: string;
  alignLanguage: string;
  whisperUseDemucs?: boolean;
  aligningLyrics: boolean;
  onQuickWhisperAlign: () => void;
  needsOfflineRomanization: boolean;
  romanizing: boolean;
  romanizeLabel?: string;
  onGenerateRomanization: () => void;
  errorText: string | null;
  onOpenSettings?: () => void;
}

export function AiSyncTab({
  hasAudio,
  timelineCount,
  bpm,
  defaultKey,
  analyzing,
  analyzingMode,
  analysisPercent,
  analysisMessage,
  canAnalyze,
  onRequestAnalysis,
  lyricsSourceLabel,
  lyricsSyncLabel,
  hasLyrics,
  fetchingLyrics,
  canFetchLyrics,
  onAutoFetchLyrics,
  onOpenSearchLyrics,
  onOpenManualLyrics,
  whisperModel,
  alignLanguage,
  whisperUseDemucs = false,
  aligningLyrics,
  onQuickWhisperAlign,
  needsOfflineRomanization,
  romanizing,
  romanizeLabel = 'Romanization',
  onGenerateRomanization,
  errorText,
  onOpenSettings,
}: AiSyncTabProps) {
  return (
    <>
      <div className={styles.inspectorCard}>
        <div className={styles.inspectorHeader}>
          <span className={styles.inspectorTitle}>Chord Detection</span>
          {timelineCount > 0 && <Badge mono>{timelineCount} segs</Badge>}
        </div>

        {hasAudio && canAnalyze ? (
          <>
            <p className={styles.panelNote}>
              {timelineCount > 0
                ? `${Math.round(bpm)} BPM · Key ${defaultKey}`
                : 'Analyze local audio to detect BPM, key, and chord timeline.'}
            </p>
            <div className={styles.panelBtnPair}>
              <button
                type="button"
                className={`${styles.toggleBtn} ${analyzing && analyzingMode === 'fast' ? styles.toggleBtnActive : ''}`}
                disabled={analyzing}
                onClick={() => onRequestAnalysis('fast')}
                style={{ flex: 1, justifyContent: 'center' }}
              >
                <AudioWaveform size={13} />
                {analyzing && analyzingMode === 'fast' ? `${analysisPercent}%` : 'Detect Fast'}
              </button>
              <button
                type="button"
                className={`${styles.toggleBtn} ${analyzing && analyzingMode === 'demucs' ? styles.toggleBtnActive : ''}`}
                disabled={analyzing}
                onClick={() => onRequestAnalysis('demucs')}
                style={{ flex: 1, justifyContent: 'center' }}
              >
                <Layers size={13} />
                {analyzing && analyzingMode === 'demucs' ? `${analysisPercent}%` : 'Demucs'}
              </button>
            </div>
            {analyzing && (
              <div className={styles.inlineProgress}>
                <span className={styles.panelNote}>
                  {analysisMessage || 'Analyzing audio...'} · {analysisPercent}%
                </span>
                <div className={styles.inlineProgressTrack}>
                  <div
                    className={styles.inlineProgressFill}
                    style={{ width: `${Math.max(5, analysisPercent)}%` }}
                  />
                </div>
              </div>
            )}
          </>
        ) : (
          <p className={styles.panelNote}>
            Import local audio or YouTube to run chord detection.
          </p>
        )}
      </div>

      <div className={styles.inspectorCard}>
        <div className={styles.inspectorHeader}>
          <span className={styles.inspectorTitle}>Lyrics Source</span>
          {lyricsSyncLabel && <Badge>{lyricsSyncLabel}</Badge>}
        </div>

        <p className={styles.panelNote}>
          {lyricsSourceLabel
            ? `Source: ${lyricsSourceLabel}`
            : hasLyrics
              ? 'Custom / ChordPro lyrics loaded'
              : 'No lyrics attached yet'}
        </p>

        <div className={styles.panelBtnStack}>
          {canFetchLyrics && (
            <button
              type="button"
              className={`${styles.toggleBtn} ${fetchingLyrics ? styles.toggleBtnActive : ''}`}
              disabled={fetchingLyrics}
              onClick={onAutoFetchLyrics}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              <Sparkles size={13} />
              {fetchingLyrics ? 'Fetching Lyrics...' : 'Auto-Fetch Lyrics'}
            </button>
          )}
          <div className={styles.panelBtnPair}>
            <button
              type="button"
              className={styles.toggleBtn}
              onClick={onOpenSearchLyrics}
              style={{ flex: 1, justifyContent: 'center' }}
            >
              <Search size={13} />
              Search
            </button>
            <button
              type="button"
              className={styles.toggleBtn}
              onClick={onOpenManualLyrics}
              style={{ flex: 1, justifyContent: 'center' }}
            >
              <Edit3 size={13} />
              Paste / Edit
            </button>
          </div>
        </div>
      </div>

      <div className={styles.inspectorCard}>
        <div className={styles.inspectorHeader}>
          <span className={styles.inspectorTitle}>Whisper Align</span>
          <Badge mono>{whisperModel}</Badge>
        </div>

        {hasAudio ? (
          <>
            <p className={styles.panelNote}>
              Sync plain lyrics to audio · Lang:{' '}
              <span className="mono">{alignLanguage}</span> ·{' '}
              {whisperUseDemucs ? 'Auto-isolate vocals (Demucs)' : 'Uses vocal stem if cached'}
            </p>
            <button
              type="button"
              className={`${styles.toggleBtn} ${aligningLyrics ? styles.toggleBtnActive : ''}`}
              disabled={aligningLyrics}
              onClick={onQuickWhisperAlign}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              <Mic size={13} />
              {aligningLyrics ? 'Aligning with Whisper...' : 'Align Lyrics with Whisper'}
            </button>
          </>
        ) : (
          <p className={styles.panelNote}>
            Import audio first to align plain lyrics with Whisper.
          </p>
        )}
      </div>

      <div className={styles.inspectorCard}>
        <div className={styles.inspectorHeader}>
          <span className={styles.inspectorTitle}>Romanization</span>
          <Badge>{needsOfflineRomanization ? 'Available' : 'Ready'}</Badge>
        </div>

        <p className={styles.panelNote}>
          Uses IPADIC + UniDic for Japanese, CC-CEDICT for Mandarin Pinyin, and built-in rules for Kana &amp; Hangul.
        </p>

        <button
          type="button"
          className={styles.toggleBtn}
          disabled={romanizing}
          onClick={onGenerateRomanization}
          style={{ width: '100%', justifyContent: 'center' }}
        >
          <Languages size={13} />
          {romanizing ? 'Romanizing...' : `Generate / Refresh ${romanizeLabel}`}
        </button>
      </div>

      {errorText && (
        <div className={styles.panelErrorBox} role="alert">
          <p className={styles.panelErrorText}>{errorText}</p>
          {onOpenSettings && (
            <button
              type="button"
              className={styles.toggleBtn}
              onClick={onOpenSettings}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              Open Settings
            </button>
          )}
        </div>
      )}
    </>
  );
}
