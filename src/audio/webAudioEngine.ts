import { NOTES } from '../domain/constants';
import { mod12 } from '../domain/musicEngine';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume();
  }
  return sharedCtx;
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function playPluckedMidi(midi: number, whenOffsetSec = 0, durationSec = 1.4): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + whenOffsetSec;
  const freq = midiToFrequency(midi);

  const oscPrimary = ctx.createOscillator();
  const oscHarmonic = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  oscPrimary.type = 'triangle';
  oscPrimary.frequency.setValueAtTime(freq, now);

  oscHarmonic.type = 'sawtooth';
  oscHarmonic.frequency.setValueAtTime(freq, now);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(4800, freq * 7), now);
  filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 1.8), now + 0.55);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.16, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);

  const harmGain = ctx.createGain();
  harmGain.gain.setValueAtTime(0.28, now);

  oscPrimary.connect(filter);
  oscHarmonic.connect(harmGain);
  harmGain.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  oscPrimary.start(now);
  oscHarmonic.start(now);
  oscPrimary.stop(now + durationSec + 0.05);
  oscHarmonic.stop(now + durationSec + 0.05);
}

export function strumMidiNotes(midiNotes: readonly number[], strumDelaySec = 0.026): void {
  midiNotes.forEach((midi, idx) => {
    playPluckedMidi(midi, idx * strumDelaySec, 1.5);
  });
}

export function playMetronomeClick(accent: boolean): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(accent ? 1280 : 880, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(accent ? 0.22 : 0.12, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.065);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + 0.075);
}

export interface PitchReading {
  frequency: number;
  noteName: string;
  octave: number;
  cents: number;
}

/**
 * Autocorrelation pitch detector for the built-in real-time tuner.
 */
export function detectPitchFromSamples(
  samples: Float32Array,
  sampleRate: number,
): PitchReading | null {
  const size = samples.length;
  let rms = 0;
  for (let i = 0; i < size; i++) {
    rms += samples[i] * samples[i];
  }
  rms = Math.sqrt(rms / size);
  if (rms < 0.012) return null;

  const minLag = Math.floor(sampleRate / 1000);
  const maxLag = Math.min(Math.floor(sampleRate / 65), Math.floor(size / 2));

  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < size - lag; i++) {
      const a = samples[i];
      const b = samples[i + lag];
      corr += a * b;
      normA += a * a;
      normB += b * b;
    }
    const denom = Math.sqrt(normA * normB);
    const normalized = denom > 0 ? corr / denom : 0;
    if (normalized > bestCorr) {
      bestCorr = normalized;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr < 0.78) return null;

  const frequency = sampleRate / bestLag;
  const midiFloat = 69 + 12 * Math.log2(frequency / 440);
  const nearestMidi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - nearestMidi) * 100);
  const octave = Math.floor(nearestMidi / 12) - 1;
  const noteName = NOTES[mod12(nearestMidi)];

  return { frequency, noteName, octave, cents };
}
