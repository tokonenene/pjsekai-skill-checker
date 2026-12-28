// スキル説明文（OCR結果を含む）を型付きオブジェクトに変換する。UI非依存。
import { findUnit } from './units.js';

/** OCRの揺れを吸収する正規化。空白・改行は全て除去（単語が割れても拾えるように）。 */
export function normalize(text) {
  let t = String(text ?? '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
  t = t
    .replace(/每/g, '毎')
    .replace(/キヤ/g, 'キャ')
    .replace(/ラソク/g, 'ランク')
    .replace(/ラシク/g, 'ランク')
    .replace(/タ[一ー-]/g, 'ター') // キャラクタ一 → キャラクター
    .replace(/ラ[ン]?[夕タ]ム/g, 'ランダム')
    .replace(/[「」『』"“”]/g, '');
  return t;
}

const num = (s) => (s == null ? null : Number(s));
const first = (t, re) => {
  const m = t.match(re);
  return m ? m[1] : null;
};

function baseValue(t) {
  return num(first(t, /(\d+)%?UP/) ?? first(t, /スコ?ア?が(\d+)/));
}

// "最大2種類" のような種類数は除いた、最後の「最大N」
function lastMax(t) {
  const all = [...t.matchAll(/最大で?(?:合計)?(\d+)(?!\d|種類)/g)];
  return all.length ? Number(all[all.length - 1][1]) : null;
}

const isRef = (t) => /ランダム/.test(t) && /(他メンバー|編成)/.test(t) && /最大値/.test(t);
const isRank = (t) => /キャラクタ.?ラ[ンソ]ク|ラ[ンソ]クによ/.test(t);
const isLife = (t) => /ライフ/.test(t) && /未満/.test(t) && /以上/.test(t);
const isVs = (t) => /自身と異なる/.test(t) && /種類/.test(t);
const isUnitDep = (t) => /自身を除/.test(t) && /毎に/.test(t);

function unknown(raw, reason) {
  return { type: 'unknown', review: true, reason, raw };
}

export function parseSkill(rawText) {
  const t = normalize(rawText);
  if (!t) return unknown(rawText, '説明文が空です');
  const base = baseValue(t);

  // 参照型（ランク依存より先に判定）
  if (isRef(t)) {
    const ratio = num(first(t, /最大値の(\d+)%?/));
    const cap = num(first(t, /(?:最大で?)?合計(\d+)/)) ?? lastMax(t);
    if (base == null || ratio == null) return unknown(rawText, '参照型の基礎値または割合が読めません');
    return { type: 'ref', base, ratio, cap, review: cap == null };
  }

  if (isRank(t)) {
    const after = t.split(/ラ[ンソ]クによ[っう]?て?/)[1] ?? '';
    const rankPart = num(first(after, /^(\d+)%?/));
    const current = num(first(t, /合計(\d+)/));
    const max = num(first(t, /最大(\d+)/));
    let value = null;
    let review = false;
    if (current != null) {
      value = current;
      if (base != null && rankPart != null && base + rankPart !== current) review = true;
    } else if (base != null && rankPart != null) {
      value = base + rankPart;
    } else {
      review = true; // 最大だけ等では採用しない
    }
    if (value == null) review = true;
    return { type: 'rank', base, rankPart, value, max, review };
  }

  if (isLife(t)) {
    const threshold = num(first(t, /(\d+)未満/));
    const low = num(first(t, /未満なら[^\d]{0,8}?(\d+)/));
    const high = num(first(t, /以上なら[^\d]{0,8}?(\d+)/));
    const sm = t.match(/(\d+)増加毎に\+?(\d+)/);
    const cap = lastMax(t);
    if (threshold == null || low == null || high == null) return unknown(rawText, 'ライフ条件の式が復元できません');
    return {
      type: 'life', threshold, low, high,
      step: sm ? Number(sm[1]) : null, stepValue: sm ? Number(sm[2]) : 0,
      cap, review: cap == null,
    };
  }

  if (isVs(t)) {
    const per = num(first(t, /種類毎に[^\d]{0,8}?\+?(\d+)/));
    const maxKinds = num(first(t, /最大(\d+)種類/)) ?? 2;
    const cap = lastMax(t);
    if (base == null || per == null || cap == null) return unknown(rawText, 'VS型の数値が読めません');
    return { type: 'vs', base, per, maxKinds, cap, review: false };
  }

  if (isUnitDep(t)) {
    const seg = t.split('自身を除')[1] ?? '';
    const unit = findUnit(seg.split('メンバー')[0]);
    const per = num(first(t, /毎に[^\d]{0,8}?\+?(\d+)/));
    const all = num(first(t, /全員一致で更に[^\d]{0,8}?\+?(\d+)/)) ?? 0;
    const cap = lastMax(t);
    if (base == null || unit == null || per == null || cap == null) return unknown(rawText, '特定ユニット型の数値/ユニットが読めません');
    return { type: 'unit', base, unit, per, all, cap, review: false };
  }

  // 判定強化（「BAD以上がPERFECTになり」）は分岐ではない。スコア部分だけ単純型として読む。
  // 秒数（7秒間など）をスコアUP%と取り違えないよう、%UP表記からのみ値を取る。
  if (/PERFECTにな/.test(t) && !/のとき?のみ|PERFECTのみ/.test(t)) {
    const v = num(first(t, /(\d+)%UP/) ?? first(t, /スコ?ア?が(\d+)%/));
    if (v == null) return unknown(rawText, 'スコアUP値が読めません');
    return { type: 'simple', value: v, review: false };
  }

  // 判定分岐: 「スコアがL%UP、GOOD以下を出すまではスコアがH%UP」
  if (/GOOD以下/.test(t)) {
    const ups = [...t.matchAll(/(\d+)%?UP/g)].map((m) => Number(m[1]));
    if (ups.length >= 2) {
      return { type: 'branch', key: 'judgment', label: '判定', low: ups[0], high: ups[1], review: false };
    }
    return unknown(rawText, '判定分岐の数値が読めません');
  }

  // PERFECTのみ: 条件を満たさない側は0%。ライフ回復等が前置されても、スコアUP部分だけを読む。
  if (/PERFECT.{0,3}(?:のとき?|時)のみ|PERFECTのみ/.test(t)) {
    const after = t.split(/PERFECT/)[1] ?? '';
    const v = num(first(after, /(\d+)%?UP/));
    if (v == null) return unknown(rawText, 'PERFECT分岐の数値が読めません');
    return { type: 'branch', key: 'perfect', label: 'PERFECT', low: 0, high: v, review: false };
  }

  if (/(判定|PERFECT|GREAT|GOOD|BAD|MISS|更に|毎に|によ)/.test(t)) {
    return unknown(rawText, '未対応または復元できない条件が含まれます');
  }
  if (base == null) return unknown(rawText, 'スコアUP値が読めません');
  return { type: 'simple', value: base, review: false };
}
