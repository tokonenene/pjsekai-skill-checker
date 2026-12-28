// ユニット／サブユニット判定。画素・文字列を受け取る純関数のみ（UI・DOM非依存）。
import { UNITS, UNIT_IDS, findUnit } from './units.js';
import { normalize } from './skill-parser.js';
import { matchCharacterInSkill } from './characters.js';

/** ピルの位置（画像に対する比率）。横長スクショ(例1179×543)の目安。 */
export const REGIONS = {
  skill: { x0: 0.58, y0: 0.52, x1: 0.95, y1: 0.76 },
  rightPanel: { x0: 0.5, y0: 0.3, x1: 1, y1: 0.9 },
  charName: { x0: 0.03, y0: 0.12, x1: 0.25, y1: 0.24 }, // 左上（代表値。実際は CHAR_NAME_BANDS を順に試す）
  pill: { x0: 0.42, y0: 0.2, x1: 0.51, y1: 0.28 },
};

/** キャラ名の縦位置の帯。端末のアスペクト比で名前の行の位置が変わるため、複数を順に試す。 */
export const CHAR_NAME_BANDS = [
  [0.12, 0.24], [0.08, 0.20], [0.16, 0.28], [0.20, 0.32], [0.24, 0.36], [0.04, 0.16],
].map(([y0, y1]) => ({ x0: 0.03, y0, x1: 0.25, y1 }));

const SUB_COLORS = UNIT_IDS.filter((id) => id !== 'virtual');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** RGBA配列からサブユニットのマーク色を判定。優勢でなければ null。 */
export function detectMarkColor(rgba, { tol = 70, minPixels = 12 } = {}) {
  const counts = Object.fromEntries(SUB_COLORS.map((id) => [id, 0]));
  const refs = SUB_COLORS.map((id) => [id, hex(UNITS[id].color)]);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 200) continue;
    for (const [id, [r, g, b]] of refs) {
      const d = Math.hypot(rgba[i] - r, rgba[i + 1] - g, rgba[i + 2] - b);
      if (d < tol) { counts[id]++; break; }
    }
  }
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const [topId, top] = ranked[0];
  const second = ranked[1][1];
  if (top < minPixels || top < second * 2) return { unit: null, counts };
  return { unit: topId, counts };
}

/** RGB→色相(度)・彩度・明度 */
export function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return { h, s: mx ? d / mx : 0, v: mx / 255 };
}

/** シアン（色相160〜205°）の画素数。オリジナルの音符アイコン検出用。 */
export function cyanPixels(rgba) {
  let n = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 200) continue;
    const { h, s, v } = rgbToHsv(rgba[i], rgba[i + 1], rgba[i + 2]);
    if (h >= 160 && h <= 205 && s >= 0.4 && v >= 0.5) n++;
  }
  return n;
}

const lev = (a, b) => {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return dp[a.length][b.length];
};

/** 曖昧一致: 文字列中のどこかに word と編集距離 maxDist 以内の部分がある */
export function fuzzyIncludes(text, word, maxDist = 1) {
  const t = normalize(text);
  if (!t) return false;
  for (let len = word.length - maxDist; len <= word.length + maxDist; len++) {
    for (let i = 0; i + len <= t.length; i++) if (lev(t.slice(i, i + len), word) <= maxDist) return true;
  }
  return false;
}

/**
 * 実効ユニットの決定。
 * input: {
 *   character: matchCharacter() の結果 or null,
 *   pill: { markUnit: unitId|null, subunitText: bool, originalText: bool, cyan: bool },
 *   skillText: スキル説明文（対象ユニット名の照合用）
 * }
 * 戻り値: { unit: unitId|null, review: bool, reasons: string[], hint: unitId|null }
 * 信号が食い違う・弱い場合は決めず unit=null + review。オリジナルと決めつけない。
 */
export function decideUnit({ character = null, pill = {}, skillText = '' } = {}) {
  const reasons = [];
  const skillUnit = findUnit(normalize(skillText));
  // キャラ名OCRで決まらなければ、スキル文中のキャラ名（ランク依存型の『桐谷遥』など）で補う。
  let fromSkill = false;
  if (!character) { character = matchCharacterInSkill(skillText); fromSkill = !!character; }
  if (character && !character.virtual) {
    return { unit: character.unit, review: false, reasons: [`${fromSkill ? 'スキル文中のキャラ' : 'キャラ'}「${character.name}」の所属ユニット`], hint: null };
  }

  const { markUnit = null, subunitText = false, originalText = false, cyan = false } = pill;
  const isSub = !!markUnit;
  const isOrig = originalText && cyan;
  const weakOrig = originalText !== cyan; // 片方だけ
  const unsure = (why) => ({ unit: null, review: true, reasons: [...reasons, why], hint: markUnit ?? skillUnit ?? null });

  if (isSub && (originalText || cyan)) return unsure('サブユニットのマークとオリジナルの信号が両方出ています');
  if (isSub) {
    reasons.push(`サブユニットのマーク色（${UNITS[markUnit].label}）${subunitText ? '＋「サブユニット」文字' : ''}`);
    if (skillUnit && skillUnit !== 'virtual' && skillUnit !== markUnit) {
      return unsure(`スキル文の対象ユニット（${UNITS[skillUnit].label}）と食い違います`);
    }
    return { unit: markUnit, review: false, reasons, hint: null };
  }
  if (isOrig) {
    reasons.push('「オリジナル」文字＋シアンの音符アイコン');
    if (skillUnit && skillUnit !== 'virtual') return unsure(`スキル文の対象ユニット（${UNITS[skillUnit].label}）と食い違います`);
    return { unit: 'virtual', review: false, reasons, hint: null };
  }
  if (weakOrig) return unsure(`オリジナルの信号が片方だけです（${originalText ? '文字のみ' : 'シアンのみ'}）`);
  if (character?.virtual) return unsure('バーチャル・シンガーですが、ピルから判定できません');
  return unsure('ユニットを判定できません');
}
