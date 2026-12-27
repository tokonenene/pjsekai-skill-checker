import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeTeam, collectGlobals, sanitizeLife, lifeValue } from '../src/calc.js';
import { parseSkill } from '../src/skill-parser.js';

const simple = (v, unit = null) => ({ skill: { type: 'simple', value: v }, unit });
const eff = (members, ctx) => computeTeam(members, ctx);

const UNIT_TEXT = 'スコアが100%UPする。自身を除き『ニーゴ』メンバーを1人編成する毎に+10%、全員一致で更に+10%（最大150%）';
const VS_TEXT = 'スコアが80%UP。自身と異なるユニットを最大2種類まで、1種類毎に+30%（最大140%）';
const RANK_TEXT = 'スコアが110%UP、更に『桐谷遥』のキャラクターランクによって34%UPする（ランク2毎に+1%、現在の合計144%/最大160%）';
const REF_TEXT = 'スコアが80%UP、更に編成からランダムに選んだ他メンバー1人が持つスキルのスコアUP最大値の50%をUP（最大で合計150%）';
const LIFE_TEXT = '発動時ライフが800未満なら90%UP、800以上なら120%UP、更にライフが10増加毎に+1%UP（最大140%）';

test('基本式 150/130/120/100/80', () => {
  const r = eff([150, 130, 120, 100, 80].map((v) => simple(v)));
  assert.equal(r.effective, 236);
  assert.equal(r.internal, 580);
  assert.equal(r.multiplier, 3.36);
});

test('特定ユニット型 0〜4人', () => {
  const skill = parseSkill(UNIT_TEXT);
  assert.deepEqual([skill.base, skill.cap, skill.unit], [100, 150, 'n25']);
  const out = [0, 1, 2, 3, 4].map((n) => {
    const others = Array.from({ length: 4 }, (_, i) => simple(100, i < n ? 'n25' : 'leoni'));
    return eff([{ skill, unit: 'n25' }, ...others]).members[0].value;
  });
  assert.deepEqual(out, [100, 110, 120, 130, 150]);
});

test('特定ユニット型: オリジナルは数えない', () => {
  const skill = parseSkill(UNIT_TEXT);
  const others = [simple(1, 'n25'), simple(1, 'n25'), simple(1, 'n25'), simple(1, 'virtual')];
  assert.equal(eff([{ skill, unit: 'n25' }, ...others]).members[0].value, 130);
});

test('ブルフェスVS型 種類0/1/2/3', () => {
  const skill = parseSkill(VS_TEXT);
  const mk = (units) => eff([{ skill, unit: 'leoni' }, ...units.map((u) => simple(1, u))]).members[0].value;
  assert.equal(mk(['leoni', 'leoni', 'leoni', 'leoni']), 80);
  assert.equal(mk(['mmj', 'mmj', 'leoni', 'leoni']), 110);
  assert.equal(mk(['mmj', 'vbs', 'leoni', 'leoni']), 140);
  assert.equal(mk(['mmj', 'vbs', 'wxs', 'leoni']), 140);
});

test('ランク依存型: 現在の合計を採用 + 文字化け', () => {
  assert.equal(parseSkill(RANK_TEXT).value, 144);
  const variants = [
    'スコアが110%UP、更に『桐谷遥』のキャラクタ一ランクによって34%UPする（ランク2毎に+1%、現在の合計144%/最大160%）',
    'スコ\nアが110%UP、更に桐谷遥のキヤラクターラソクによって34%UPする ランク2毎に+1% 現在の合計144% 最大160%',
    'スコアが110%UP 更に 桐谷遥 のキャラクターラン\nクによって34%UP（ランク2毎に+1%、現在の合計144最大160）',
  ];
  for (const v of variants) {
    const s = parseSkill(v);
    assert.equal(s.type, 'rank', v);
    assert.equal(s.value, 144, v);
  }
});

test('ランク依存型: 合計なし/食い違い/最大のみ', () => {
  assert.equal(parseSkill('スコアが110%UP、更にキャラクターランクによって34%UPする').value, 144);
  const mismatch = parseSkill('スコアが110%UP、更にキャラクターランクによって34%UPする（現在の合計150%/最大160%）');
  assert.equal(mismatch.value, 150);
  assert.equal(mismatch.review, true);
  const onlyMax = parseSkill('スコアが110%UP、更にキャラクターランクによって（最大160%）');
  assert.equal(onlyMax.value, null);
  assert.equal(onlyMax.review, true);
  assert.equal(computeTeam([{ skill: onlyMax }]).review, true);
});

test('「合計」だけではランク依存型にしない', () => {
  assert.notEqual(parseSkill('スコアが100%UP（現在の合計100%）').type, 'rank');
});

test('参照型', () => {
  const skill = parseSkill(REF_TEXT);
  assert.deepEqual([skill.type, skill.base, skill.ratio, skill.cap], ['ref', 80, 50, 150]);
  const team = (maxes) => [{ skill }, ...maxes.map((v) => simple(v))];
  const r = eff(team([140, 130, 120, 100]));
  assert.equal(r.members[0].value, 130);
  assert.deepEqual(r.members[0].possible, { min: 130, max: 150 });
  assert.equal(eff(team([140, 130, 120, 100]), { random: 'max' }).members[0].value, 150);
  assert.equal(eff(team([150, 150, 140, 140]), { random: 'min' }).members[0].value, 150);
});

test('参照型: ランク依存カードは最大値(160)を参照', () => {
  const ref = parseSkill(REF_TEXT);
  const rank = parseSkill(RANK_TEXT);
  const r = eff([{ skill: ref }, { skill: rank }, { skill: rank }, { skill: rank }, { skill: rank }]);
  assert.equal(r.members[0].value, 150);
});

test('参照型: 空き枠は要確認で最小=基礎/最大=上限', () => {
  const ref = parseSkill(REF_TEXT);
  const lo = eff([{ skill: ref }, simple(100)]);
  assert.equal(lo.review, true);
  assert.equal(lo.members[0].value, 80);
  assert.equal(eff([{ skill: ref }, simple(100)], { random: 'max' }).members[0].value, 150);
});

test('ライフ条件型', () => {
  const s = parseSkill(LIFE_TEXT);
  assert.equal(s.type, 'life');
  const at = (l) => lifeValue(s, l);
  assert.deepEqual([1000, 850, 800, 799, 2000].map(at), [140, 125, 120, 90, 140]);
});

test('ライフ条件型: 式が復元できなければ要確認、入力サニタイズ', () => {
  const s = parseSkill('発動時ライフが未満なら以上なら');
  assert.equal(s.type, 'unknown');
  assert.equal(s.review, true);
  assert.equal(sanitizeLife('', 900), 900);
  assert.equal(sanitizeLife('abc', 900), 900);
  assert.equal(sanitizeLife(-5, 900), 0);
  assert.equal(sanitizeLife('850', 900), 850);
});

test('ライフ回復スキルはライフ条件型ではない', () => {
  assert.equal(parseSkill('スコアが100%UP、ライフが200回復').type !== 'life', true);
});

test('判定分岐 + ライフ分岐 + 固定: 全体条件に追従', () => {
  const branch = (v) => ({ skill: { type: 'branch', key: 'judgment', low: v[0], high: v[1] } });
  const life = { skill: parseSkill(LIFE_TEXT) };
  const team = [branch([90, 140]), branch([90, 140]), life, simple(100), simple(80)];
  const high = eff(team);
  assert.equal(high.effective, 140 + (140 + 140 + 100 + 80) * 0.2);
  const low = eff(team, { branch: { judgment: 'low' } });
  assert.equal(low.effective, 90 + (90 + 140 + 100 + 80) * 0.2);
  const lowLife = eff(team, { life: 799 });
  assert.equal(lowLife.members[2].value, 90);
  const range = eff(team, { branch: { judgment: 'range' } });
  assert.ok(range.range);
  assert.equal(range.range.lo.effective, low.effective);
  assert.equal(range.range.hi.effective, high.effective);
  assert.equal(collectGlobals(team).branches.length, 1);
  assert.equal(collectGlobals(team).life, true);
});

test('分岐持ちがいない編成では全体条件なし / 手動上書き優先', () => {
  assert.equal(collectGlobals([simple(100), simple(90)]).any, false);
  const b = { skill: { type: 'branch', key: 'judgment', low: 90, high: 140 }, override: 120 };
  assert.equal(collectGlobals([b]).any, false);
  assert.equal(eff([b], { branch: { judgment: 'low' } }).effective, 120);
});

test('未設定ユニットはレンジ+要確認（オリジナルと決めつけない）', () => {
  const skill = parseSkill(UNIT_TEXT);
  const r = eff([{ skill, unit: 'n25' }, simple(1, null), simple(1, 'n25'), simple(1, 'n25'), simple(1, 'n25')]);
  assert.equal(r.review, true);
  assert.deepEqual([r.members[0].min, r.members[0].max], [130, 150]);
});

test('単純型パース', () => {
  assert.deepEqual(parseSkill('5秒間 スコアが120%UP'), { type: 'simple', value: 120, review: false });
});

test('判定分岐パース: GOOD以下なし/あり', () => {
  const s = parseSkill('5秒間 スコアが90%UP、GOOD以下を出すまではスコアが140%UPする');
  assert.deepEqual(s, { type: 'branch', key: 'judgment', label: '判定', low: 90, high: 140, review: false });
});

test('PERFECTのみ: 満たさない側は0%', () => {
  const s = parseSkill('5秒間 PERFECTのときのみスコアが130%UPする');
  assert.deepEqual([s.type, s.key, s.low, s.high], ['branch', 'perfect', 0, 130]);
});

test('バースデー: ライフ回復を無視してPERFECT分岐', () => {
  const s = parseSkill('ライフが850回復し、5秒間 PERFECTのときのみスコアが80%UPする');
  assert.deepEqual([s.type, s.key, s.low, s.high], ['branch', 'perfect', 0, 80]);
});

test('判定強化は分岐ではなく単純型（秒数を取り違えない）', () => {
  const s = parseSkill('7秒間 BAD以上がPERFECTになり、5秒間 スコアが100%UPする');
  assert.deepEqual(s, { type: 'simple', value: 100, review: false });
});

test('判定とPERFECTは別keyで全体条件に出る', () => {
  const j = { skill: parseSkill('5秒間 スコアが90%UP、GOOD以下を出すまではスコアが140%UPする') };
  const p = { skill: parseSkill('5秒間 PERFECTのときのみスコアが130%UPする') };
  const g = collectGlobals([j, p]);
  assert.deepEqual(g.branches.map((b) => b.key), ['judgment', 'perfect']);
  assert.equal(g.branches[1].high, '条件を満たす');
  const r = eff([j, p], { branch: { perfect: 'low' } });
  assert.equal(r.members[1].value, 0);
  assert.equal(r.members[0].value, 140);
});

test('レンジ選択時はレンジそのものを主表示する', () => {
  const j = { skill: parseSkill('5秒間 スコアが90%UP、GOOD以下を出すまではスコアが140%UPする') };
  const r = eff([j], { branch: { judgment: 'range' } });
  assert.equal(r.display, '90〜140%');
  assert.equal(eff([j]).display, '140%');
});
