// 処理中表示の進捗計算（DOM非依存・テスト対象）。
// キュー全体で1本のバー。表示値は単調増加のみ（戻らない）。

export const STEPS = ['準備', 'スキル', 'キャラ・ユニット', '仕上げ'];
export const STAGE_STEP = { prepare: 0, skill: 1, char: 2, unit: 2, finish: 3 };
export const STAGE_LABEL = { prepare: '準備', skill: 'スキル説明', char: 'キャラ名', unit: 'ユニット確認', finish: '仕上げ' };

// 1枚あたりの工程ごとの進捗範囲と、範囲内をゆっくり進む時定数(ms)
const RANGE = { prepare: [0, 0.05], skill: [0.05, 0.7], char: [0.7, 0.85], unit: [0.85, 0.97], finish: [0.97, 0.99] };
const TAU = { prepare: 1500, skill: 5000, char: 2500, unit: 4000, finish: 800 };

/**
 * 1枚の中の進捗(0〜1未満)。測れない区間でも範囲の上限へ漸近的に進み続け、止まって見えない。
 * skill は attempt/attempts（1始まり）で範囲を試行ごとに区切る。
 */
export function jobFraction(stage, elapsedMs, { attempt = 1, attempts = 0 } = {}) {
  const [lo0, hi0] = RANGE[stage] ?? RANGE.prepare;
  let lo = lo0; let hi = hi0;
  if (stage === 'skill' && attempts > 0) {
    const n = Math.min(Math.max(attempt, 1), attempts);
    const span = (hi0 - lo0) / attempts;
    lo = lo0 + span * (n - 1); hi = lo + span;
  }
  const t = Math.max(0, elapsedMs);
  return lo + (hi - lo) * (1 - Math.exp(-t / (TAU[stage] ?? 3000)));
}

export class ProgressTracker {
  constructor() { this.value = 0; }
  reset() { this.value = 0; }
  /** done=完了枚数, total=キュー全体の枚数, job={stage,since,attempt,attempts}|null */
  next({ done, total, job, now }) {
    const jf = job ? jobFraction(job.stage, now - job.since, job) : 0;
    const raw = total > 0 ? Math.min(0.99, (done + jf) / total) : 0;
    this.value = Math.max(this.value, raw);
    return this.value;
  }
  finish() { this.value = 1; return 1; }
}

export function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}秒` : `${Math.floor(s / 60)}分${String(s % 60).padStart(2, '0')}秒`;
}

export const waitText = (ahead, waitMs) => `前に${ahead}枚・待機${Math.max(0, Math.floor(waitMs / 1000))}秒`;
