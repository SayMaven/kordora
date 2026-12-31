import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  extractCoverAccentFromPixels,
  oklchToRgb,
} from '../coverAccent';

function fillSolid(r: number, g: number, b: number, count = 64): Uint8ClampedArray {
  const arr = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    arr[i * 4] = r;
    arr[i * 4 + 1] = g;
    arr[i * 4 + 2] = b;
    arr[i * 4 + 3] = 255;
  }
  return arr;
}

describe('coverAccent', () => {
  it('returns null for pure grayscale or near-white/black covers', () => {
    expect(extractCoverAccentFromPixels(fillSolid(128, 128, 128), 'light')).toBeNull();
    expect(extractCoverAccentFromPixels(fillSolid(245, 245, 245), 'dark')).toBeNull();
    expect(extractCoverAccentFromPixels(fillSolid(12, 12, 12), 'light')).toBeNull();
  });

  it('extracts a readable OKLCH accent with >= 4.5 contrast in both light and dark modes', () => {
    // Rich teal-blue similar to the reference album cover
    const pixels = fillSolid(82, 138, 153);
    const light = extractCoverAccentFromPixels(pixels, 'light');
    const dark = extractCoverAccentFromPixels(pixels, 'dark');
    expect(light).not.toBeNull();
    expect(dark).not.toBeNull();

    const lightMatch = /oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/.exec(light!.accent);
    const darkMatch = /oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/.exec(dark!.accent);
    expect(lightMatch).not.toBeNull();
    expect(darkMatch).not.toBeNull();

    const lightRgb = oklchToRgb({
      l: Number(lightMatch![1]),
      c: Number(lightMatch![2]),
      h: Number(lightMatch![3]),
    });
    const darkRgb = oklchToRgb({
      l: Number(darkMatch![1]),
      c: Number(darkMatch![2]),
      h: Number(darkMatch![3]),
    });

    expect(contrastRatio(lightRgb, { r: 249, g: 248, b: 245 })).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkRgb, { r: 30, g: 31, b: 38 })).toBeGreaterThanOrEqual(4.5);
  });

  it('clamps neon chroma safely so accents stay studio-grade', () => {
    const neon = extractCoverAccentFromPixels(fillSolid(0, 255, 180), 'light');
    expect(neon).not.toBeNull();
    const match = /oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/.exec(neon!.accent);
    expect(Number(match![2])).toBeLessThanOrEqual(0.18);
  });
});
