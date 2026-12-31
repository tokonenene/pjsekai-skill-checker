// 26キャラ（オリキャラ20＋バーチャル・シンガー6）→ 所属ユニット。UI非依存。
// バーチャル・シンガーの unit は 'virtual'（実効ユニットはサブユニット／オリジナルで別途判定）。
export const CHARACTERS = [
  ['星乃一歌', 'ほしのいちか', 'leoni'], ['天馬咲希', 'てんまさき', 'leoni'],
  ['望月穂波', 'もちづきほなみ', 'leoni'], ['日野森志歩', 'ひのもりしほ', 'leoni'],
  ['花里みのり', 'はなさとみのり', 'mmj'], ['桐谷遥', 'きりたにはるか', 'mmj'],
  ['桃井愛莉', 'ももいあいり', 'mmj'], ['日野森雫', 'ひのもりしずく', 'mmj'],
  ['小豆沢こはね', 'あずさわこはね', 'vbs'], ['白石杏', 'しらいしあん', 'vbs'],
  ['東雲彰人', 'しののめあきと', 'vbs'], ['青柳冬弥', 'あおやぎとうや', 'vbs'],
  ['天馬司', 'てんまつかさ', 'wxs'], ['鳳えむ', 'おおとりえむ', 'wxs'],
  ['草薙寧々', 'くさなぎねね', 'wxs'], ['神代類', 'かみしろるい', 'wxs'],
  ['宵崎奏', 'よいざきかなで', 'n25'], ['朝比奈まふゆ', 'あさひなまふゆ', 'n25'],
  ['東雲絵名', 'しののめえな', 'n25'], ['暁山瑞希', 'あきやまみずき', 'n25'],
  ['初音ミク', 'はつねみく', 'virtual'], ['鏡音リン', 'かがみねりん', 'virtual'],
  ['鏡音レン', 'かがみねれん', 'virtual'], ['巡音ルカ', 'めぐりねるか', 'virtual'],
  ['MEIKO', 'めいこ', 'virtual'], ['KAITO', 'かいと', 'virtual'],
].map(([name, kana, unit]) => ({ name, kana, unit, virtual: unit === 'virtual' }));

const clean = (s) => String(s ?? '').normalize('NFKC').replace(/[\s・･·.,、。:：|｜_-]+/g, '').toUpperCase();

// 名前の揺れ吸収用に、姓・名に分けた部分一致も許す。
const SURNAME_LEN = {
  星乃: 2, 天馬: 2, 望月: 2, 日野森: 3, 花里: 2, 桐谷: 2, 桃井: 2, 小豆沢: 3, 白石: 2, 東雲: 2,
  青柳: 2, 鳳: 1, 草薙: 2, 神代: 2, 宵崎: 2, 朝比奈: 3, 暁山: 2, 初音: 2, 鏡音: 2, 巡音: 2,
};
function givenOf(name) {
  for (const [sur] of Object.entries(SURNAME_LEN)) {
    if (name.startsWith(sur)) return name.slice(sur.length);
  }
  return name;
}

/**
 * OCRテキストからキャラを推定。フルネーム一致 → 名（下の名前）が一意に一致、の順。
 * 曖昧（複数該当・未一致）は null を返し、呼び出し側で要確認にする。
 */
export function matchCharacter(ocrText) {
  const t = clean(ocrText);
  if (!t) return null;
  const full = CHARACTERS.filter((c) => t.includes(clean(c.name)) || t.includes(clean(c.kana)));
  if (full.length === 1) return { ...full[0], by: 'full' };
  if (full.length > 1) return null;
  const given = CHARACTERS.filter((c) => {
    const g = clean(givenOf(c.name));
    return g.length >= 2 && t.includes(g);
  });
  if (given.length === 1) return { ...given[0], by: 'given' };
  return null;
}

/**
 * スキル文中のキャラ名からキャラを推定（フルネーム／よみ一致のみ。2人以上該当は null）。
 * 名前OCRが取れない場合のフォールバック。アスペクト比に依存しない。
 */
export function matchCharacterInSkill(skillText) {
  const t = clean(skillText);
  if (!t) return null;
  const hit = CHARACTERS.filter((c) => t.includes(clean(c.name)) || t.includes(clean(c.kana)));
  return hit.length === 1 ? { ...hit[0], by: 'skill' } : null;
}
