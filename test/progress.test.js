import test from 'node:test';
import assert from 'node:assert/strict';
import { jobFraction, ProgressTracker, fmtElapsed, waitText, STAGE_STEP } from '../src/progress.js';

test('同じ工程内でも時間とともに進み続け、上限を超えない', () => {
  const a = jobFraction('unit', 0); const b = jobFraction('unit', 5000); const c = jobFraction('unit', 60000);
  assert.ok(a < b && b < c && c < 0.97);
});

test('スキルの試行が進むと範囲が前へ進む', () => {
  assert.ok(jobFraction('skill', 0, { attempt: 2, attempts: 9 }) > jobFraction('skill', 100000, { attempt: 1, attempts: 9 }) - 1e-9);
});

test('表示値は単調増加（工程切替・合間・画像追加でも戻らない）', () => {
  const p = new ProgressTracker();
  const seq = [
    { done: 0, total: 2, job: { stage: 'skill', since: 0, attempt: 3, attempts: 9 }, now: 8000 },
    { done: 0, total: 2, job: { stage: 'char', since: 8000, }, now: 8000 },
    { done: 1, total: 2, job: null, now: 12000 }, // 合間
    { done: 1, total: 3, job: { stage: 'prepare', since: 12000 }, now: 12000 }, // 途中で画像追加（分母増）
    { done: 1, total: 3, job: { stage: 'skill', since: 12500, attempt: 1, attempts: 9 }, now: 12500 },
  ];
  let prev = 0;
  for (const s of seq) { const v = p.next(s); assert.ok(v >= prev, `${v} < ${prev}`); prev = v; }
  assert.ok(prev < 1);
});

test('全完了前は100%に達しない。finishで1', () => {
  const p = new ProgressTracker();
  assert.ok(p.next({ done: 0, total: 1, job: { stage: 'finish', since: 0 }, now: 1e9 }) < 1);
  assert.equal(p.finish(), 1);
});

test('工程ステップの対応と表示文字列', () => {
  assert.equal(STAGE_STEP.char, STAGE_STEP.unit);
  assert.equal(fmtElapsed(65000), '1分05秒');
  assert.equal(fmtElapsed(7400), '7秒');
  assert.equal(waitText(2, 9500), '前に2枚・待機9秒');
});
