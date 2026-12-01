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
  midiFloat: number;
  noteName: string;
  octave: number;
  cents: number;
}

/**
 * YIN (Cumulative Mean Normalized Difference Function) pitch detector
 * for accurate, octave-safe real-time guitar tuning.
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
  if (rms < 0.01) return null;

  // Use a fixed integration window W <= size/2 so d(lag) is unbiased across all lags.
  const halfSize = Math.floor(size / 2);
  const minLag = Math.max(2, Math.floor(sampleRate / 520)); // ~520 Hz (above E4 sharp, rejects high whistle noise)
  const maxLag = Math.min(Math.floor(sampleRate / 65), halfSize - 1); // ~65 Hz (C2+)
  if (maxLag <= minLag + 2) return null;

  // 1. Squared difference function d(tau)
  const yinBuffer = new Float32Array(maxLag + 1);
  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0;
    for (let j = 0; j < halfSize; j++) {
      const delta = samples[j] - samples[j + tau];
      sum += delta * delta;
    }
    yinBuffer[tau] = sum;
  }

  // 2. Cumulative Mean Normalized Difference Function d'(tau)
  yinBuffer[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    runningSum += yinBuffer[tau];
    yinBuffer[tau] = runningSum > 0 ? (yinBuffer[tau] * tau) / runningSum : 1;
  }

  // 3. Absolute threshold: pick the FIRST dip below threshold (prevents picking 2T / octave down)
  const YIN_THRESHOLD = 0.16;
  let tauEstimate = -1;
  for (let tau = minLag; tau <= maxLag; tau++) {
    if (yinBuffer[tau] < YIN_THRESHOLD) {
      while (tau + 1 <= maxLag && yinBuffer[tau + 1] < yinBuffer[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback only for still-clearly-periodic signals (< 0.19); reject noisy/unpitched frames
  if (tauEstimate === -1) {
    let minVal = Infinity;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (yinBuffer[tau] < minVal) {
        minVal = yinBuffer[tau];
        tauEstimate = tau;
      }
    }
    if (minVal > 0.19 || tauEstimate === -1) return null;
  }

  // 4. Parabolic interpolation around tauEstimate for sub-cent accuracy
  let betterTau = tauEstimate;
  if (tauEstimate > minLag && tauEstimate < maxLag) {
    const s0 = yinBuffer[tauEstimate - 1];
    const s1 = yinBuffer[tauEstimate];
    const s2 = yinBuffer[tauEstimate + 1];
    const denom = 2 * s1 - s2 - s0;
    if (denom !== 0) {
      const shift = (s2 - s0) / (2 * denom);
      betterTau = tauEstimate + Math.max(-0.5, Math.min(0.5, shift));
    }
  }

  const frequency = sampleRate / betterTau;
  const midiFloat = 69 + 12 * Math.log2(frequency / 440);
  const nearestMidi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - nearestMidi) * 100);
  const octave = Math.floor(nearestMidi / 12) - 1;
  const noteName = NOTES[mod12(nearestMidi)];

  return { frequency, midiFloat, noteName, octave, cents };
}
