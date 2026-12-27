// 実効ユニット。オリキャラは所属ユニット、バチャシンはサブユニット、
// オリジナルは VIRTUAL SINGER。未設定は null。
export const UNITS = {
  leoni: { label: 'レオニ', color: '#4455DD', aliases: ['LEO/NEED', 'LEONEED', 'レオニ'] },
  mmj: { label: 'モモジャン', color: '#88DD44', aliases: ['MOREMOREJUMP', 'モモジャン'] },
  vbs: { label: 'ビビバス', color: '#EE1166', aliases: ['VIVIDBADSQUAD', 'ビビバス'] },
  wxs: { label: 'ワンダショ', color: '#FF9900', aliases: ['ワンダーランズ', 'ワンダショ', 'ショウタイム'] },
  n25: { label: 'ニーゴ', color: '#884499', aliases: ['25時', 'ナイトコード', 'ニーゴ'] },
  virtual: { label: 'オリジナル', color: '#00BBDD', aliases: ['VIRTUALSINGER', 'バーチャル・シンガー', 'バーチャルシンガー', 'オリジナル'] },
};

export const UNIT_IDS = Object.keys(UNITS);

/** 正規化済みテキストから最初に見つかったユニットIDを返す。無ければ null。 */
export function findUnit(normalizedText) {
  let best = null;
  for (const id of UNIT_IDS) {
    for (const a of UNITS[id].aliases) {
      const idx = normalizedText.indexOf(a);
      if (idx >= 0 && (!best || idx < best.idx)) best = { id, idx };
    }
  }
  return best ? best.id : null;
}
