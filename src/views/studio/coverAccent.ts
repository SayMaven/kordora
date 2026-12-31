export interface RgbColor {
  r: number; // 0..255
  g: number; // 0..255
  b: number; // 0..255
}

export interface OklchColor {
  l: number; // 0..1
  c: number; // 0..0.4
  h: number; // 0..360
}

export interface CoverAccentTokens {
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentInk: string;
  hue: number;
}

const LIGHT_BG_RGB: RgbColor = { r: 249, g: 248, b: 245 }; // Warm Studio Paper ~oklch(0.982 0.004 85)
const DARK_BG_RGB: RgbColor = { r: 30, g: 31, b: 38 }; // Midnight Amp ~oklch(0.185 0.011 260)
const WHITE_RGB: RgbColor = { r: 252, g: 252, b: 254 };
const NEAR_BLACK_RGB: RgbColor = { r: 19, g: 21, b: 28 };

const accentCache = new Map<string, CoverAccentTokens | null>();

function srgbToLinear(channel: number): number {
  const c = Math.max(0, Math.min(1, channel / 255));
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(val: number): number {
  const clamped = Math.max(0, Math.min(1, val));
  const srgb =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, srgb)) * 255);
}

export function relativeLuminance(rgb: RgbColor): number {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: RgbColor, b: RgbColor): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function rgbToOklch(rgb: RgbColor): OklchColor {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);

  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const l = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bOk = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;

  const c = Math.sqrt(a * a + bOk * bOk);
  let h = (Math.atan2(bOk, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l, c, h };
}

export function oklchToRgb(color: OklchColor): RgbColor {
  const rad = (color.h * Math.PI) / 180;
  const a = color.c * Math.cos(rad);
  const b = color.c * Math.sin(rad);

  const l_ = color.l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = color.l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = color.l - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return {
    r: linearToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

function formatOklch(l: number, c: number, h: number, alpha?: number): string {
  const ls = l.toFixed(3);
  const cs = c.toFixed(3);
  const hs = h.toFixed(1);
  if (alpha !== undefined) {
    return `oklch(${ls} ${cs} ${hs} / ${alpha})`;
  }
  return `oklch(${ls} ${cs} ${hs})`;
}

/**
 * Picks a dominant chromatic hue from raw RGBA pixel data and produces
 * WCAG >= 4.5:1 safe OKLCH accent tokens for either light or dark Studio surfaces.
 * Returns null if the cover is mostly grayscale, empty, or lacks a readable accent.
 */
export function extractCoverAccentFromPixels(
  rgba: Uint8ClampedArray | number[],
  theme: 'light' | 'dark',
): CoverAccentTokens | null {
  const binCount = 24; // 15-degree hue buckets
  const binWeights = new Float64Array(binCount);
  const binChromaSum = new Float64Array(binCount);
  const binHueSin = new Float64Array(binCount);
  const binHueCos = new Float64Array(binCount);

  let validPixels = 0;
  let totalPixels = 0;

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a < 180) continue;
    totalPixels++;
    const ok = rgbToOklch({ r: rgba[i], g: rgba[i + 1], b: rgba[i + 2] });
    // Skip near-black, near-white, and grayscale pixels
    if (ok.l < 0.16 || ok.l > 0.90 || ok.c < 0.055) continue;
    const rad = (ok.h * Math.PI) / 180;
    const bin = Math.floor(ok.h / (360 / binCount)) % binCount;
    const weight = Math.pow(ok.c, 1.35) * (1 - Math.abs(ok.l - 0.55));
    binWeights[bin] += weight;
    binChromaSum[bin] += ok.c * weight;
    binHueSin[bin] += Math.sin(rad) * weight;
    binHueCos[bin] += Math.cos(rad) * weight;
    validPixels++;
  }

  // Require at least ~6% colorful pixels; otherwise keep default palette
  if (totalPixels === 0 || validPixels < Math.max(8, Math.floor(totalPixels * 0.06))) {
    return null;
  }

  let bestBin = -1;
  let bestWeight = 0;
  for (let b = 0; b < binCount; b++) {
    if (binWeights[b] > bestWeight) {
      bestWeight = binWeights[b];
      bestBin = b;
    }
  }
  if (bestBin < 0 || bestWeight <= 0) return null;

  let hue = (Math.atan2(binHueSin[bestBin], binHueCos[bestBin]) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  const avgChroma = binChromaSum[bestBin] / bestWeight;

  // Clamp lightness & chroma strictly so Warm Studio Paper / Midnight Amp stay readable
  let l = theme === 'light' ? 0.49 : 0.72;
  const c = theme === 'light'
    ? Math.max(0.11, Math.min(0.175, avgChroma * 1.15))
    : Math.max(0.11, Math.min(0.165, avgChroma * 1.1));

  const bg = theme === 'light' ? LIGHT_BG_RGB : DARK_BG_RGB;
  const step = theme === 'light' ? -0.025 : 0.025;
  let accentRgb = oklchToRgb({ l, c, h: hue });

  for (let tries = 0; tries < 8; tries++) {
    if (contrastRatio(accentRgb, bg) >= 4.5) break;
    l = Math.max(0.32, Math.min(0.84, l + step));
    accentRgb = oklchToRgb({ l, c, h: hue });
  }

  if (contrastRatio(accentRgb, bg) < 4.5) {
    return null;
  }

  const hoverL = theme === 'light' ? Math.max(0.28, l - 0.05) : Math.min(0.88, l + 0.05);
  const inkContrastWhite = contrastRatio(accentRgb, WHITE_RGB);
  const inkContrastDark = contrastRatio(accentRgb, NEAR_BLACK_RGB);
  const accentInk =
    inkContrastWhite >= inkContrastDark
      ? formatOklch(0.985, 0.004, hue)
      : formatOklch(0.140, 0.015, hue);

  return {
    accent: formatOklch(l, c, hue),
    accentHover: formatOklch(hoverL, c, hue),
    accentSoft: formatOklch(l, c, hue, theme === 'light' ? 0.11 : 0.18),
    accentInk,
    hue,
  };
}

export async function extractCoverAccentFromImage(
  src: string,
  theme: 'light' | 'dark',
): Promise<CoverAccentTokens | null> {
  if (!src) return null;
  const key = `${theme}:${src.slice(0, 80)}:${src.length}`;
  if (accentCache.has(key)) {
    return accentCache.get(key) ?? null;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = src;
    });

    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const result = extractCoverAccentFromPixels(data, theme);
    accentCache.set(key, result);
    return result;
  } catch {
    accentCache.set(key, null);
    return null;
  }
}
