// 実効値計算。UI非依存。
// member = { skill, unit, override } / 空き枠は null
//   skill: skill-parser.js の parseSkill() の戻り値、または分岐型 {type:'branch', key, label, low, high}
//   unit: 実効ユニットID または null（未設定）
//   override: 手動上書き値（数値）または null
// ctx = { branch: {key: 'high'|'low'|'range'}, life: 1000, random: 'min'|'max' }

const r2 = (n) => Math.round(n * 100) / 100;

export function sanitizeLife(input, prev) {
  if (input === '' || input == null) return prev;
  const n = typeof input === 'number' ? input : Number(String(input).trim());
  if (!Number.isFinite(n)) return prev;
  return n < 0 ? 0 : n;
}

export function lifeValue(skill, life) {
  let v;
  if (life < skill.threshold) v = skill.low;
  else {
    v = skill.high;
    if (skill.step) v += Math.floor((life - skill.threshold) / skill.step) * skill.stepValue;
  }
  return skill.cap != null ? Math.min(skill.cap, v) : v;
}

const filled = (m) => m && (m.skill || m.override != null);

/** 参照型から参照される「最大値」。読めない場合は null。 */
export function maxValueOf(m) {
  if (!filled(m)) return null;
  if (m.override != null) return m.override;
  const s = m.skill;
  switch (s.type) {
    case 'simple': return s.value;
    case 'branch': return Math.max(s.low, s.high);
    case 'unit': case 'vs': return s.cap;
    case 'life': return s.cap ?? null;
    case 'rank': return s.max ?? s.value ?? null;
    case 'ref': return s.cap ?? null;
    default: return null;
  }
}

function single(value, extra = {}) {
  return { value, min: value, max: value, review: false, notes: [], ...extra };
}

function evalMember(m, i, slots, ctx) {
  if (m.override != null) {
    return single(m.override, { manual: true, notes: ['手動上書き'], maxValue: m.override });
  }
  const s = m.skill;
  const maxValue = maxValueOf(m);
  const others = slots.filter((x, j) => j !== i && filled(x));
  switch (s.type) {
    case 'simple':
      return single(s.value, { maxValue });
    case 'branch': {
      const mode = ctx.branch?.[s.key] ?? 'high';
      const lo = Math.min(s.low, s.high);
      const hi = Math.max(s.low, s.high);
      // レンジ選択時の採用値は低い側（表示はレンジを主にする）
      const value = mode === 'high' ? hi : lo;
      const min = value;
      return { value, min, max: mode === 'range' ? hi : value, review: false, maxValue, notes: [`全体設定：${mode}（${lo}〜${hi}%）`], mode };
    }
    case 'life': {
      const v = lifeValue(s, ctx.life);
      return single(v, { maxValue, review: !!s.review });
    }
    case 'rank':
      return single(s.value ?? 0, {
        maxValue, review: !!s.review || s.value == null,
        notes: [s.value != null && s.base != null && s.rankPart != null
          ? `基礎${s.base}%＋ランク分${s.rankPart}%＝${s.value}%${s.max != null ? `（最大${s.max}%）` : ''}` : '合計が読めません'],
      });
    case 'unit': {
      const matched = others.filter((o) => o.unit === s.unit).length;
      const unset = others.filter((o) => o.unit == null).length;
      const f = (n) => Math.min(s.cap, s.base + s.per * n + (n >= 4 ? s.all : 0));
      const min = f(matched);
      const max = f(matched + unset);
      return { value: min, min, max, review: unset > 0, maxValue, notes: [`対象ユニット${matched}人`] };
    }
    case 'vs': {
      const f = (k) => Math.min(s.cap, s.base + s.per * Math.min(s.maxKinds, k));
      if (m.unit == null) {
        const min = f(0);
        return { value: min, min, max: f(others.length), review: true, maxValue, notes: ['自身のユニットが未設定'] };
      }
      const kinds = new Set(others.filter((o) => o.unit != null && o.unit !== m.unit).map((o) => o.unit));
      const unset = others.filter((o) => o.unit == null).length;
      const min = f(kinds.size);
      return { value: min, min, max: f(kinds.size + unset), review: unset > 0, maxValue, notes: [`異なるユニット${kinds.size}種類`] };
    }
    case 'ref': {
      const cap = s.cap ?? Infinity;
      const refs = others.map((o) => {
        const mv = maxValueOf(o);
        return { max: mv, ref: mv == null ? null : Math.min(cap, s.base + (mv * s.ratio) / 100) };
      });
      const unreadable = refs.some((r) => r.ref == null);
      const review = unreadable || others.length < 4 || s.cap == null;
      let lo; let hi;
      if (review) { lo = s.base; hi = s.cap ?? s.base; } else {
        const vals = refs.map((r) => r.ref);
        lo = Math.min(...vals); hi = Math.max(...vals);
      }
      const value = ctx.random === 'max' ? hi : lo;
      return { value, min: value, max: value, review, maxValue, possible: { min: lo, max: hi }, refs, notes: [`取りうる値${lo}〜${hi}%`] };
    }
    default:
      return single(0, { review: true, maxValue, notes: [s.reason ?? '要確認：手動上書きしてください'] });
  }
}

function totals(vals) {
  const leader = vals[0] ?? 0;
  const rest = vals.slice(1).reduce((a, b) => a + b, 0);
  const effective = r2(leader + rest * 0.2);
  return { effective, internal: r2(leader + rest), multiplier: r2(1 + effective / 100) };
}

export function computeTeam(members, ctxIn = {}) {
  const ctx = { branch: {}, life: 1000, random: 'min', ...ctxIn };
  const slots = Array.from({ length: 5 }, (_, i) => members[i] ?? null);
  const evals = slots.map((m, i) => (filled(m) ? evalMember(m, i, slots, ctx) : null));
  const pick = (k) => evals.map((e) => (e ? e[k] : 0));
  const result = totals(pick('value'));
  const lo = totals(pick('min'));
  const hi = totals(pick('max'));
  const isRange = lo.effective !== hi.effective;
  return {
    members: evals, ...result,
    range: isRange ? { lo, hi, text: `${lo.effective}〜${hi.effective}%` } : null,
    // 主表示用。レンジがあればレンジそのもの、なければ単一値
    display: isRange ? `${lo.effective}〜${hi.effective}%` : `${result.effective}%`,
    review: evals.some((e) => e && e.review),
  };
}

const BRANCH_OPTIONS = {
  judgment: ['GOOD以下なし', 'GOOD以下あり'],
};

/** 全体条件パネルに出す項目。該当スキル持ちがいなければ空。手動上書き中のカードは対象外。 */
export function collectGlobals(members) {
  const active = members.filter((m) => m && m.skill && m.override == null);
  const branches = new Map();
  for (const m of active) {
    if (m.skill.type !== 'branch') continue;
    const [hiLabel, loLabel] = BRANCH_OPTIONS[m.skill.key] ?? ['条件を満たす', '条件を満たさない'];
    if (!branches.has(m.skill.key)) {
      branches.set(m.skill.key, { key: m.skill.key, label: m.skill.label ?? m.skill.key, high: hiLabel, low: loLabel });
    }
  }
  const life = active.some((m) => m.skill.type === 'life');
  const random = active.some((m) => m.skill.type === 'ref');
  return { branches: [...branches.values()], life, random, any: branches.size > 0 || life || random };
}
