import { describe, expect, it } from 'vitest';
import { detectPitchFromSamples } from '../webAudioEngine';

function synthGuitarWaveform(
  freq: number,
  sampleRate = 48000,
  size = 4096,
  harmonics = [1.0, 0.7, 0.4, 0.2],
): Float32Array {
  const buf = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-t * 1.5);
    let val = 0;
    harmonics.forEach((amp, idx) => {
      val += amp * Math.sin(2 * Math.PI * freq * (idx + 1) * t + idx * 0.4);
    });
    buf[i] = val * 0.25 * env;
  }
  return buf;
}

describe('YIN Guitar Pitch Detector', () => {
  it.each([
    { note: 'E', octave: 2, freq: 82.41 },
    { note: 'A', octave: 2, freq: 110.0 },
    { note: 'D', octave: 3, freq: 146.83 },
    { note: 'G', octave: 3, freq: 196.0 },
    { note: 'B', octave: 3, freq: 246.94 },
    { note: 'E', octave: 4, freq: 329.63 },
  ])(
    'accurately detects standard string $note$octave ($freq Hz) with strong harmonics',
    ({ note, octave, freq }) => {
      const samples = synthGuitarWaveform(freq, 48000, 4096);
      const reading = detectPitchFromSamples(samples, 48000);
      expect(reading).not.toBeNull();
      expect(reading!.noteName).toBe(note);
      expect(reading!.octave).toBe(octave);
      expect(Math.abs(reading!.cents)).toBeLessThanOrEqual(2);
    },
  );

  it('detects slightly flat and over-tightened B3 string without octave doubling', () => {
    // Slightly flat B3 (-22 cents -> 243.8 Hz)
    const flatB3 = detectPitchFromSamples(synthGuitarWaveform(243.8, 48000, 4096), 48000);
    expect(flatB3?.noteName).toBe('B');
    expect(flatB3?.octave).toBe(3);
    expect(flatB3?.cents).toBeLessThan(-10);

    // Overtightened past B3 up to C4 (261.63 Hz) and D4 (293.66 Hz)
    const c4 = detectPitchFromSamples(synthGuitarWaveform(261.63, 48000, 4096), 48000);
    expect(c4?.noteName).toBe('C');
    expect(c4?.octave).toBe(4);

    const d4 = detectPitchFromSamples(synthGuitarWaveform(293.66, 48000, 4096), 48000);
    expect(d4?.noteName).toBe('D');
    expect(d4?.octave).toBe(4);
  });

  it('also handles dominant 2nd-harmonic bass string E2 (82.41 Hz) at 44100 Hz', () => {
    // Real acoustic guitars often have stronger 2nd harmonic (164.8 Hz) than fundamental on E2
    const samples = synthGuitarWaveform(82.41, 44100, 4096, [0.45, 1.0, 0.55, 0.2]);
    const reading = detectPitchFromSamples(samples, 44100);
    expect(reading).not.toBeNull();
    expect(reading!.noteName).toBe('E');
    expect(reading!.octave).toBe(2);
    expect(Math.abs(reading!.cents)).toBeLessThanOrEqual(3);
  });

  it('returns null on silence or unpitched white noise', () => {
    const silence = new Float32Array(4096);
    expect(detectPitchFromSamples(silence, 48000)).toBeNull();

    const noise = new Float32Array(4096);
    let seed = 123456789;
    for (let i = 0; i < noise.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      noise[i] = (seed / 0xffffffff - 0.5) * 0.4;
    }
    expect(detectPitchFromSamples(noise, 48000)).toBeNull();
  });
});
