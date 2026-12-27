// ブラウザ内OCR（DOM依存）。画像はどこへも送らない・保存しない。
// Tesseract.js は初回利用時にCDNから遅延読み込みする。
import { REGIONS, detectMarkColor, cyanPixels, fuzzyIncludes, decideUnit } from './unit-detect.js';
import { matchCharacter } from './characters.js';
import { parseSkill } from './skill-parser.js';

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

/** 比率領域を切り出して拡大したcanvasを返す。binarize=trueで二値化。 */
export function cropToCanvas(img, region, { scale = 2, binarize = false } = {}) {
  const w = img.naturalWidth ?? img.width; const h = img.naturalHeight ?? img.height;
  const sx = region.x0 * w; const sy = region.y0 * h;
  const sw = (region.x1 - region.x0) * w; const sh = (region.y1 - region.y0) * h;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale)); c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (binarize) {
    const d = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) {
      const y = 0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2];
      const v = y > 150 ? 255 : 0;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    }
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

/** スキル説明欄: 右下領域 → 右パネル → 全体 の順にフォールバック。型判定できた時点で採用。 */
export async function readSkill(img, onProgress = () => {}) {
  const order = ['skill', 'rightPanel', 'whole'];
  let last = { text: '', skill: null, region: null };
  for (const name of order) {
    onProgress(`スキル文を読み取り中（${name}）`);
    const text = await recognize(cropToCanvas(img, REGIONS[name]), { psm: 6 });
    const skill = parseSkill(text);
    last = { text, skill, region: name };
    if (skill.type !== 'unknown') return last;
  }
  return last; // 失敗: 呼び出し側で手修正入力を出す
}

export async function readCharacter(img) {
  const text = await recognize(cropToCanvas(img, REGIONS.charName, { scale: 3 }), { psm: 7 });
  return { text, character: matchCharacter(text) };
}

/** ピル: 文字OCR（通常＋二値化、単一行）＋マーク色＋シアン塊 */
export async function readPill(img) {
  const normal = cropToCanvas(img, REGIONS.pill, { scale: 4 });
  const bin = cropToCanvas(img, REGIONS.pill, { scale: 4, binarize: true });
  const texts = [await recognize(normal, { psm: 7 }), await recognize(bin, { psm: 7 })];
  const px = normal.getContext('2d').getImageData(0, 0, normal.width, normal.height).data;
  const mark = detectMarkColor(px);
  const cyan = cyanPixels(px) > px.length / 4 * 0.01;
  return {
    texts,
    pill: {
      markUnit: mark.unit,
      subunitText: texts.some((t) => fuzzyIncludes(t, 'サブユニット', 2)),
      originalText: texts.some((t) => fuzzyIncludes(t, 'オリジナル', 1)),
      cyan,
    },
  };
}

/** 1枚のスクショ → { skill, character, unit判定 }。失敗しても例外にせず要確認で返す。 */
export async function readScreenshot(img, onProgress = () => {}) {
  const s = await readSkill(img, onProgress);
  onProgress('キャラ名を読み取り中');
  const c = await readCharacter(img).catch(() => ({ text: '', character: null }));
  onProgress('ユニットを判定中');
  const p = await readPill(img).catch(() => ({ texts: [], pill: {} }));
  const unit = decideUnit({ character: c.character, pill: p.pill, skillText: s.text });
  return { skill: s.skill, rawText: s.text, region: s.region, character: c.character, charText: c.text, pillTexts: p.texts, unit };
}

export async function terminateOcr() {
  if (!workerPromise) return;
  const w = await workerPromise; workerPromise = null; await w.terminate();
}
