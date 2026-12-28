import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTERS, matchCharacter } from '../src/characters.js';
import { detectMarkColor, cyanPixels, fuzzyIncludes, decideUnit } from '../src/unit-detect.js';

const fill = (hexColor, n) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hexColor.slice(i, i + 2), 16));
  return Uint8ClampedArray.from(Array.from({ length: n }, () => [r, g, b, 255]).flat());
};
const cat = (...a) => Uint8ClampedArray.from(a.flatMap((x) => [...x]));

test('キャラは26人（オリキャラ20＋バチャシン6）', () => {
  assert.equal(CHARACTERS.length, 26);
  assert.equal(CHARACTERS.filter((c) => c.virtual).length, 6);
});

test('キャラ名: フルネーム・名のみ・曖昧は決めない', () => {
  assert.equal(matchCharacter('桐谷 遥')?.unit, 'mmj');
  assert.equal(matchCharacter('日野森志歩')?.unit, 'leoni');
  assert.equal(matchCharacter('日野森雫')?.unit, 'mmj');
  assert.equal(matchCharacter('日野森'), null); // 志歩/雫で曖昧
  assert.equal(matchCharacter('初音ミク')?.virtual, true);
  assert.equal(matchCharacter('えな')?.name, undefined);
});

test('マーク色でサブユニット判定', () => {
  const cases = { leoni: '#4455DD', mmj: '#88DD44', vbs: '#EE1166', wxs: '#FF9900', n25: '#884499' };
  for (const [id, c] of Object.entries(cases)) assert.equal(detectMarkColor(fill(c, 40)).unit, id);
  assert.equal(detectMarkColor(fill('#FFFFFF', 40)).unit, null);
});

test('シアン検出（色相160〜205°）', () => {
  assert.ok(cyanPixels(fill('#00BBDD', 30)) === 30);
  assert.equal(cyanPixels(fill('#EE1166', 30)), 0);
});

test('曖昧一致: オリジナル／サブユニット', () => {
  assert.ok(fuzzyIncludes('オリジナノレ', 'オリジナル', 1) || fuzzyIncludes('オリジナノレ', 'オリジナル', 2));
  assert.ok(fuzzyIncludes('♪ オリジナル', 'オリジナル', 1));
  assert.ok(fuzzyIncludes('サブュニット', 'サブユニット', 2));
  assert.equal(fuzzyIncludes('ABCDE', 'オリジナル', 1), false);
});

const VS = { name: '初音ミク', unit: 'virtual', virtual: true };

test('オリキャラは所属ユニット', () => {
  const r = decideUnit({ character: { name: '桐谷遥', unit: 'mmj', virtual: false } });
  assert.deepEqual([r.unit, r.review], ['mmj', false]);
});

test('バチャシン: サブユニットはマーク色＋文字で確定', () => {
  const r = decideUnit({ character: VS, pill: { markUnit: 'n25', subunitText: true } });
  assert.deepEqual([r.unit, r.review], ['n25', false]);
});

test('バチャシン: マーク色のみ＋文字なし＋スキル文一致→確定', () => {
  const r = decideUnit({ character: VS, pill: { markUnit: 'n25', subunitText: false }, skillText: '自身を除き『25時、ナイトコードで。』メンバーを1人編成する毎に+10%' });
  assert.deepEqual([r.unit, r.review], ['n25', false]);
  assert.match(r.reasons[0], /サブユニットのマーク色/);
});

test('バチャシン: マーク色のみ＋スキル文なし→確定', () => {
  const r = decideUnit({ character: VS, pill: { markUnit: 'wxs', subunitText: false }, skillText: 'スコアが100%UP' });
  assert.deepEqual([r.unit, r.review], ['wxs', false]);
});

test('バチャシン: オリジナルは文字とシアンの両方が必要', () => {
  assert.equal(decideUnit({ character: VS, pill: { originalText: true, cyan: true } }).unit, 'virtual');
  const weak = decideUnit({ character: VS, pill: { originalText: true, cyan: false } });
  assert.deepEqual([weak.unit, weak.review], [null, true]);
});

test('信号が食い違う・弱い場合は未設定＋要確認（オリジナルと決めつけない）', () => {
  const conflict = decideUnit({ character: VS, pill: { markUnit: 'vbs', subunitText: true, originalText: true, cyan: true } });
  assert.deepEqual([conflict.unit, conflict.review], [null, true]);
  const skillMismatch = decideUnit({ character: VS, pill: { markUnit: 'vbs', subunitText: true }, skillText: '自身を除き『ニーゴ』メンバーを1人編成する毎に+10%' });
  assert.deepEqual([skillMismatch.unit, skillMismatch.review], [null, true]);
  const none = decideUnit({ character: VS, pill: {}, skillText: 'スコアが100%UP' });
  assert.deepEqual([none.unit, none.review], [null, true]);
});
