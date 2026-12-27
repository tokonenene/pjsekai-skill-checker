import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptySlots, swapToLeader, freeIndexes, toMembers, parseOverride, fmtRange } from '../src/state.js';
import { computeTeam } from '../src/calc.js';

test('先頭にする: 先頭と入れ替わる', () => {
  const s = emptySlots().map((x, i) => ({ ...x, name: String(i) }));
  assert.deepEqual(swapToLeader(s, 3).map((x) => x.name), ['3', '1', '2', '0', '4']);
  assert.deepEqual(swapToLeader(s, 0).map((x) => x.name), ['0', '1', '2', '3', '4']);
});

test('空き枠と members 変換', () => {
  const s = emptySlots();
  s[1].imgUrl = 'blob:x';
  s[2].skill = { type: 'simple', value: 100 };
  assert.deepEqual(freeIndexes(s), [0, 3, 4]);
  const m = toMembers(s);
  assert.equal(m[0], null);
  assert.equal(m[1], null);
  assert.equal(m[2].skill.value, 100);
});

test('上書き入力のパース', () => {
  assert.equal(parseOverride(''), null);
  assert.equal(parseOverride('１２０%'), 120);
  assert.equal(parseOverride('-5'), 0);
  assert.equal(parseOverride('abc'), undefined);
});

test('上書きだけの枠も計算に入り、全体条件より優先される', () => {
  const s = emptySlots();
  s[0].skill = { type: 'branch', key: 'judgment', low: 90, high: 140 };
  s[0].override = 100;
  const t = computeTeam(toMembers(s), { branch: { judgment: 'low' } });
  assert.equal(t.effective, 100);
  assert.equal(fmtRange(90, 140), '90〜140%');
  assert.equal(fmtRange(100, 100), '100%');
});
