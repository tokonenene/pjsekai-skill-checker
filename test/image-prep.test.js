import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preprocessRgba, otsuThreshold, analyzePillPixels, SKILL_VARIANTS } from '../src/image-prep.js';
import { decideUnit, fuzzyIncludes } from '../src/unit-detect.js';
import { parseSkill } from '../src/skill-parser.js';

const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** w×h のピル画素を作る。paint(x,y)→[r,g,b] */
const makePill = (w, h, paint) => {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a.set([...paint(x, y), 255], (y * w + x) * 4);
  return a;
};
const BG = [40, 40, 50];
const inBox = (x, y, x0, x1, y0, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;

test('暗背景＋白文字は二値化反転で白地に黒文字になる', () => {
  const px = Uint8ClampedArray.from([...[30, 30, 40, 255], ...[240, 240, 240, 255], ...[30, 30, 40, 255], ...[250, 250, 250, 255]]);
  const out = preprocessRgba(px, 'binary-invert');
  assert.deepEqual([out[0], out[4], out[8], out[12]], [255, 0, 255, 0]);
  assert.ok(otsuThreshold(px) >= 30 && otsuThreshold(px) < 240);
  assert.equal(preprocessRgba(px, 'normal'), px);
});

test('スキル欄の前処理候補は反転・二値化・拡大率違いを含む', () => {
  assert.ok(SKILL_VARIANTS.some((v) => v.mode === 'binary-invert'));
  assert.ok(SKILL_VARIANTS.some((v) => v.mode === 'gray-invert'));
  assert.ok(new Set(SKILL_VARIANTS.map((v) => v.scale)).size >= 3);
});

test('ライフ条件の文面が型判定できる', () => {
  const s = parseSkill('発動時ライフが800未満ならスコアが90%UP、800以上ならスコアが120%UP、更にライフが10増加毎に+1%UPする（最大140%）');
  assert.equal(s.type, 'life');
});

test('サブユニット（右端マーク＋文字）: オリジナルと競合しない', () => {
  const [w, h] = [160, 40];
  // 背景・ロゴ由来の青っぽい/橙っぽい色が左側にあっても拾わない
  const px = makePill(w, h, (x, y) => inBox(x, y, 130, 150, 10, 30) ? rgbOf('#884499') : inBox(x, y, 5, 60, 5, 35) ? rgbOf('#4455DD') : BG);
  const a = analyzePillPixels(px, w, h);
  assert.equal(a.markUnit, 'n25');
  assert.equal(a.cyan, false);
  const d = decideUnit({ pill: { markUnit: a.markUnit, subunitText: fuzzyIncludes('サブユニット', 'サブユニット', 2), originalText: fuzzyIncludes('サブユニット', 'オリジナル', 1), cyan: a.cyan } });
  assert.equal(d.unit, 'n25'); assert.equal(d.review, false);
});

test('オリジナル（左シアン音符＋文字）: マーク色は出ない', () => {
  const [w, h] = [160, 40];
  const px = makePill(w, h, (x, y) => inBox(x, y, 8, 30, 8, 32) ? [30, 200, 220] : BG);
  const a = analyzePillPixels(px, w, h);
  assert.equal(a.cyan, true);
  assert.equal(a.markUnit, null);
  const d = decideUnit({ pill: { markUnit: a.markUnit, originalText: fuzzyIncludes('オリジナル', 'オリジナル', 1), subunitText: false, cyan: a.cyan } });
  assert.equal(d.unit, 'virtual'); assert.equal(d.review, false);
});

test('しきい値は解像度に比例する（拡大しても同じ判定）', () => {
  for (const k of [1, 2, 4]) {
    const [w, h] = [80 * k, 20 * k];
    const px = makePill(w, h, (x, y) => inBox(x, y, 65 * k, 75 * k, 5 * k, 15 * k) ? rgbOf('#EE1166') : BG);
    assert.equal(analyzePillPixels(px, w, h).markUnit, 'vbs');
  }
});

test('「オリジナル」曖昧一致はサブユニット文字を誤検出しない', () => {
  for (const t of ['サブユニット', 'サブユニット ニーゴ', 'ユニット']) assert.equal(fuzzyIncludes(t, 'オリジナル', 1), false);
});

test('特定ユニット型: 「毎にスコアが10%UP」形式（実機OCR抜粋）', () => {
  const s = parseSkill('5秒間 スコアが100%UPする 自身を除き「ワンダーランズxXショウタイム」メンバーを1人編成する毎にスコアが10%UPし、全員一致で更に10%UPする。(最大150%)');
  assert.equal(s.type, 'unit');
  assert.equal(s.unit, 'wxs');
  assert.deepEqual([s.base, s.per, s.all, s.cap], [100, 10, 10, 150]);
});

test('ブルフェスVS型: 「種類毎にスコアが30%UP」形式', () => {
  const s = parseSkill('スコアが80%UP。自身と異なるユニットを最大2種類まで、1種類毎にスコアが30%UP(最大140%)');
  assert.equal(s.type, 'vs');
  assert.deepEqual([s.base, s.per, s.cap], [80, 30, 140]);
});

test('スキル欄の前処理候補に通常（無加工）と拡大率違いを含む', () => {
  for (const scale of [2, 3, 4]) assert.ok(SKILL_VARIANTS.some((v) => v.mode === 'normal' && v.scale === scale));
});
