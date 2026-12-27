// UIの状態操作（DOM非依存・テスト対象）。
export function emptySlot() {
  return {
    name: '', imgUrl: null, status: 'idle', progress: '', error: '',
    rawText: '', region: null, skillText: '', skill: null,
    unit: null, unitReview: false, unitReasons: [], unitHint: null,
    override: null,
  };
}

export const emptySlots = () => Array.from({ length: 5 }, emptySlot);

/** i番目を先頭にして、元の先頭と入れ替える。新しい配列を返す。 */
export function swapToLeader(slots, i) {
  if (i <= 0 || i >= slots.length) return slots.slice();
  const next = slots.slice();
  [next[0], next[i]] = [next[i], next[0]];
  return next;
}

/** 空き枠（画像もスキルも無い）のインデックスを先頭から返す。 */
export const isBlank = (s) => !s.imgUrl && !s.skill && s.override == null && s.status === 'idle';
export const freeIndexes = (slots) => slots.map((s, i) => (isBlank(s) ? i : -1)).filter((i) => i >= 0);

/** computeTeam に渡す形へ。 */
export function toMembers(slots) {
  return slots.map((s) => (s.skill || s.override != null ? { skill: s.skill, unit: s.unit, override: s.override } : null));
}

/** 手入力文字列 → 上書き値。空・非数値は null（=自動）、負数は0。 */
export function parseOverride(text) {
  const t = String(text ?? '').normalize('NFKC').replace(/%/g, '').trim();
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return undefined; // 無効入力: 直前の値を維持
  return n < 0 ? 0 : n;
}

export const fmtRange = (min, max) => (min === max ? `${min}%` : `${min}〜${max}%`);
