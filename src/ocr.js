// ブラウザ内OCR（DOM依存）。画像はどこへも送らない・保存しない。
// Tesseract.js は初回利用時にCDNから遅延読み込みする。
import { REGIONS, CHAR_NAME_BANDS, fuzzyIncludes, decideUnit } from './unit-detect.js';
import { matchCharacter } from './characters.js';
import { parseSkill } from './skill-parser.js';
import { preprocessRgba, SKILL_VARIANTS, analyzePillPixels } from './image-prep.js';

const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let workerPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (globalThis.Tesseract) return resolve();
    const el = document.createElement('script');
    el.src = src; el.onload = resolve; el.onerror = () => reject(new Error('Tesseract.jsの読み込みに失敗しました'));
    document.head.appendChild(el);
  });
}

async function getWorker() {
  workerPromise ??= (async () => {
    await loadScript(TESSERACT_URL);
    return globalThis.Tesseract.createWorker('jpn');
  })();
  return workerPromise;
}

/** 比率領域を切り出して拡大したcanvasを返す。mode は image-prep.js の前処理。 */
export function cropToCanvas(img, region, { scale = 2, mode = 'normal' } = {}) {
  const w = img.naturalWidth ?? img.width; const h = img.naturalHeight ?? img.height;
  const sx = region.x0 * w; const sy = region.y0 * h;
  const sw = (region.x1 - region.x0) * w; const sh = (region.y1 - region.y0) * h;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale)); c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (mode !== 'normal') {
    const d = ctx.getImageData(0, 0, c.width, c.height);
    d.data.set(preprocessRgba(d.data, mode));
    ctx.putImageData(d, 0, 0);
  }
  return c;
}

async function recognize(canvas, { psm = 6 } = {}) {
  const worker = await getWorker();
  await worker.setParameters({ tessedit_pageseg_mode: String(psm) });
  const { data } = await worker.recognize(canvas);
  return data.text ?? '';
}

/**
 * スキル説明欄: まず切り出し領域を複数前処理（二値化反転・反転・通常・拡大率違い）で試し、
 * 型判定できたものを採用。全部失敗した場合のみ右パネルにフォールバック。全体OCRは遅く文字化けしやすいので行わない。
 */
export async function readSkill(img, onProgress = () => {}) {
  let last = { text: '', skill: null, region: null };
  const attempts = SKILL_VARIANTS.length + 3; let attempt = 0;
  const tryRead = async (name, opts, label) => {
    attempt += 1;
    onProgress({ stage: 'skill', detail: label, attempt, attempts });
    const text = await recognize(cropToCanvas(img, REGIONS[name], opts), { psm: 6 });
    last = { text, skill: parseSkill(text), region: name, variant: opts };
    return last.skill.type !== 'unknown';
  };
  for (const v of SKILL_VARIANTS) if (await tryRead('skill', v, `skill ${v.mode}×${v.scale}`)) return last;
  for (const name of ['rightPanel']) {
    for (const v of [{ scale: 3, mode: 'binary-invert' }, { scale: 3, mode: 'normal' }, { scale: 2, mode: 'normal' }]) {
      if (await tryRead(name, v, `${name} ${v.mode}×${v.scale}`)) return last;
    }
  }
  return last; // 失敗: 呼び出し側で手修正入力を出す
}

/** キャラ名: 縦位置の帯×前処理を順に試し、キャラ名に一致したものを採用。 */
export async function readCharacter(img) {
  let text = '';
  for (const band of CHAR_NAME_BANDS) {
    for (const v of [{ scale: 3, mode: 'normal' }, { scale: 3, mode: 'binary-invert' }, { scale: 4, mode: 'binary' }]) {
      const t = await recognize(cropToCanvas(img, band, v), { psm: 7 });
      const character = matchCharacter(t);
      if (character) return { text: t, character, band };
      text ||= t;
    }
  }
  return { text, character: null };
}

/** ピル: 文字OCR（通常＋二値化、単一行）＋マーク色（右端）＋シアン（左側） */
export async function readPill(img) {
  const normal = cropToCanvas(img, REGIONS.pill, { scale: 4 });
  const bin = cropToCanvas(img, REGIONS.pill, { scale: 4, mode: 'binary' });
  const texts = [await recognize(normal, { psm: 7 }), await recognize(bin, { psm: 7 })];
  const px = normal.getContext('2d').getImageData(0, 0, normal.width, normal.height).data;
  const a = analyzePillPixels(px, normal.width, normal.height);
  return {
    texts,
    pill: {
      markUnit: a.markUnit,
      subunitText: texts.some((t) => fuzzyIncludes(t, 'サブユニット', 2)),
      originalText: texts.some((t) => fuzzyIncludes(t, 'オリジナル', 1)),
      cyan: a.cyan,
    },
  };
}

/** 1枚のスクショ → onProgress は { stage, detail?, attempt?, attempts? }（stage: skill/char/unit/finish）。
 *  { skill, character, unit判定 }。失敗しても例外にせず要確認で返す。 */
export async function readScreenshot(img, onProgress = () => {}) {
  const s = await readSkill(img, onProgress);
  onProgress({ stage: 'char' });
  const c = await readCharacter(img).catch(() => ({ text: '', character: null }));
  onProgress({ stage: 'unit' });
  const p = await readPill(img).catch(() => ({ texts: [], pill: {} }));
  onProgress({ stage: 'finish' });
  const unit = decideUnit({ character: c.character, pill: p.pill, skillText: s.text });
  return { skill: s.skill, rawText: s.text, region: s.region, character: c.character, charText: c.text, pillTexts: p.texts, unit };
}

export async function terminateOcr() {
  if (!workerPromise) return;
  const w = await workerPromise; workerPromise = null; await w.terminate();
}
