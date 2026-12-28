// 画素レベルの前処理・ピル解析（DOM非依存の純関数）。RGBA配列(Uint8ClampedArray)を扱う。
import { detectMarkColor, cyanPixels } from './unit-detect.js';

const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/** 輝度の大津法しきい値（暗背景＋白文字でも固定値に依存しない） */
export function otsuThreshold(rgba) {
  const hist = new Array(256).fill(0); let total = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) { hist[Math.round(luma(rgba[i], rgba[i + 1], rgba[i + 2]))]++; total++; }
  if (!total) return 128;
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let wB = 0; let sumB = 0; let lo = 128; let hi = 128; let max = -1;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB; const mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) ** 2;
    if (v > max) { max = v; lo = hi = t; } else if (v === max) hi = t;
  }
  return (lo + hi) / 2; // 同点の区間は中央
}

/** mode: 'normal' | 'gray-invert'（反転） | 'binary'（二値化: 明＝白） | 'binary-invert'（白地に黒文字） */
export function preprocessRgba(rgba, mode) {
  if (mode === 'normal') return rgba;
  const out = new Uint8ClampedArray(rgba.length);
  const th = mode.startsWith('binary') ? otsuThreshold(rgba) : 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    let y = luma(rgba[i], rgba[i + 1], rgba[i + 2]);
    if (mode.startsWith('binary')) y = y > th ? 255 : 0;
    if (mode.endsWith('invert')) y = 255 - y;
    out[i] = out[i + 1] = out[i + 2] = y; out[i + 3] = 255;
  }
  return out;
}

/** スキル欄の前処理候補（優先順）。型判定できたものを採用する。 */
export const SKILL_VARIANTS = [
  { scale: 3, mode: 'binary-invert' },
  { scale: 3, mode: 'gray-invert' },
  { scale: 3, mode: 'normal' },
  { scale: 4, mode: 'binary-invert' },
  { scale: 2, mode: 'binary-invert' },
  { scale: 4, mode: 'binary' },
  { scale: 2, mode: 'normal' },
  { scale: 4, mode: 'normal' },
  { scale: 2, mode: 'gray-invert' },
];

/** ピル内の領域（ピル切り出しに対する比率）。シアン音符は左、サブユニットのマークは右端。 */
export const PILL_ZONES = {
  cyan: { x0: 0, x1: 0.35 },
  mark: { x0: 0.75, x1: 1 },
};

const slice = (rgba, w, h, z) => {
  const x0 = Math.floor(z.x0 * w); const x1 = Math.max(x0 + 1, Math.ceil(z.x1 * w));
  const out = new Uint8ClampedArray((x1 - x0) * h * 4);
  for (let y = 0; y < h; y++) {
    const s = (y * w + x0) * 4; out.set(rgba.subarray(s, s + (x1 - x0) * 4), y * (x1 - x0) * 4);
  }
  return out;
};

/**
 * ピル画素を解析。マーク色は右端領域、シアンは左側領域だけを数える。
 * しきい値は領域の画素数（＝解像度・拡大率）に比例させる。
 */
export function analyzePillPixels(rgba, w, h, { markRatio = 0.02, cyanRatio = 0.02 } = {}) {
  const markPx = slice(rgba, w, h, PILL_ZONES.mark);
  const cyanPx = slice(rgba, w, h, PILL_ZONES.cyan);
  const markArea = markPx.length / 4; const cyanArea = cyanPx.length / 4;
  const mark = detectMarkColor(markPx, { minPixels: Math.max(4, Math.round(markArea * markRatio)) });
  const cyan = cyanPixels(cyanPx) >= Math.max(4, Math.round(cyanArea * cyanRatio));
  return { markUnit: mark.unit, cyan, counts: mark.counts };
}
