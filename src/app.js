// UI（DOM層）。計算・パース・判定は各モジュールに委譲する。
import { UNITS, UNIT_IDS } from './units.js';
import { parseSkill } from './skill-parser.js';
import { computeTeam, collectGlobals, sanitizeLife } from './calc.js';
import { ProgressTracker, STEPS, STAGE_STEP, STAGE_LABEL, fmtElapsed, waitText } from './progress.js';
import { emptySlot, emptySlots, swapToLeader, freeIndexes, toMembers, parseOverride, fmtRange } from './state.js';

const $ = (id) => document.getElementById(id);
const ABBR = { leoni: 'レオニ', mmj: 'モモジャン', vbs: 'ビビバス', wxs: 'ワンダショ', n25: 'ニーゴ', virtual: 'オリジナル' };

let slots = emptySlots();
const ctx = { branch: {}, life: 1000, random: 'min' };
const cards = []; // 各枠の永続DOM
let lastEffective = null;
let ocrModule = null;
let focusIndex = null;

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  kids.flat().forEach((k) => e.append(k));
  return e;
};

// ---------- 計算と描画 ----------
function recompute() {
  const team = computeTeam(toMembers(slots), ctx);
  const globals = collectGlobals(toMembers(slots));
  return { team, globals };
}

function render({ feedback = false } = {}) {
  const { team, globals } = recompute();
  renderResult(team, feedback);
  renderGlobals(globals);
  slots.forEach((_, i) => updateCard(i, team.members[i], globals));
  const n = slots.filter((s, i) => team.members[i]).length;
  const warn = $('teamWarn');
  const need = slots.some((s, i) => team.members[i] && (team.members[i].review || s.skill?.review || s.unitReview));
  warn.hidden = !need;
  warn.textContent = need ? '要確認のカードがあります。結果は暫定値です（レンジ表示は最小〜最大）。' : '';
  if (n === 0) $('effNum').textContent = '0%';
}

function renderResult(team, feedback) {
  const prev = lastEffective;
  $('effNum').textContent = team.display;
  $('internal').textContent = team.internal;
  $('mult').textContent = team.multiplier.toFixed(2);
  lastEffective = team.display;
  if (feedback) {
    const bar = $('result');
    bar.classList.remove('pulse'); void bar.offsetWidth; bar.classList.add('pulse');
    const f = $('flash');
    f.textContent = prev === team.display ? `再計算しました（${team.display}・変化なし）` : `更新：${prev ?? '—'} → ${team.display}`;
    f.hidden = false;
    clearTimeout(renderResult.t);
    renderResult.t = setTimeout(() => { f.hidden = true; }, 2200);
  }
}

function renderGlobals(g) {
  const box = $('globals');
  box.hidden = !g.any;
  if (!g.any) { box.replaceChildren(); return; }
  const sig = JSON.stringify([g.branches, g.life, g.random]);
  if (box.dataset.sig !== sig) { // 構成が変わった時だけ作り直す（入力中のフォーカスを守る）
    box.dataset.sig = sig;
    box.replaceChildren(el('h2', { textContent: '全体条件' }));
    g.branches.forEach((b) => {
      const seg = el('span', { className: 'seg' });
      [['high', b.high], ['low', b.low], ['range', 'レンジ']].forEach(([v, label]) => {
        seg.append(el('button', { type: 'button', className: 'chip', textContent: label, onclick: () => { ctx.branch[b.key] = v; render({ feedback: true }); } }));
        seg.lastChild.dataset.key = b.key; seg.lastChild.dataset.v = v;
      });
      box.append(el('div', { className: 'g-row' }, el('span', { textContent: b.label }), seg));
    });
    if (g.life) {
      const input = el('input', { type: 'text', inputMode: 'numeric', id: 'lifeInput', value: String(ctx.life), className: 'name' });
      input.style.maxWidth = '90px';
      input.addEventListener('input', () => { ctx.life = sanitizeLife(input.value, ctx.life); render({ feedback: true }); });
      input.addEventListener('blur', () => { input.value = String(ctx.life); });
      box.append(el('div', { className: 'g-row' }, el('span', { textContent: '残ライフ' }), input, el('span', { className: 'note', textContent: '既定1000（最大値で計算）' })));
    }
    if (g.random) {
      const seg = el('span', { className: 'seg' });
      [['min', '最小値'], ['max', '最大値']].forEach(([v, label]) => {
        seg.append(el('button', { type: 'button', className: 'chip', textContent: label, onclick: () => { ctx.random = v; render({ feedback: true }); } }));
        seg.lastChild.dataset.rand = v;
      });
      box.append(el('div', { className: 'g-row' }, el('span', { textContent: 'ランダム参照' }), seg));
    }
  }
  box.querySelectorAll('.chip[data-key]').forEach((b) => b.setAttribute('aria-pressed', String((ctx.branch[b.dataset.key] ?? 'high') === b.dataset.v)));
  box.querySelectorAll('.chip[data-rand]').forEach((b) => b.setAttribute('aria-pressed', String(ctx.random === b.dataset.rand)));
}

// ---------- カード ----------
function buildCard(i) {
  const c = {};
  c.root = el('article', { className: 'card' });
  c.badge = el('span', { className: 'badge' });
  c.name = el('input', { className: 'name', type: 'text', placeholder: '名前（任意）', autocomplete: 'off' });
  c.name.addEventListener('input', () => { slots[i].name = c.name.value; });
  c.file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  c.file.addEventListener('change', () => { if (c.file.files[0]) loadImage(i, c.file.files[0]); c.file.value = ''; });
  c.img = el('button', { type: 'button', className: 'imgbtn', textContent: '画像', title: '画像を選ぶ', onclick: () => c.file.click() });
  c.clear = el('button', { type: 'button', className: 'btn small', textContent: 'クリア', onclick: () => clearSlot(i) });
  c.row1 = el('div', { className: 'row' }, c.badge, c.name, c.img, c.clear, c.file);

  c.input = el('input', { type: 'text', inputMode: 'decimal', placeholder: '—', 'aria-label': 'スコアUP%' });
  c.input.addEventListener('input', () => {
    const v = parseOverride(c.input.value);
    if (v === undefined) return;
    slots[i].override = v;
    render({ feedback: true });
  });
  c.input.addEventListener('blur', () => render());
  c.note = el('span', { className: 'note' });
  c.revert = el('button', { type: 'button', className: 'btn link', textContent: '自動に戻す', onclick: () => { slots[i].override = null; render({ feedback: true }); } });
  c.lead = el('button', { type: 'button', className: 'btn link', textContent: '先頭に', onclick: () => { slots = swapToLeader(slots, i); syncNames(); render({ feedback: true }); } });
  c.row2 = el('div', { className: 'row' }, el('span', { className: 'dot' }),
    el('span', { className: 'score' }, el('label', { textContent: 'スコアUP' }), c.input, el('span', { textContent: '%' })),
    c.note, c.revert, c.lead);

  c.chips = el('div', { className: 'chips' });
  c.chipBtns = {};
  [...UNIT_IDS, null].forEach((u) => {
    const b = el('button', { type: 'button', className: 'chip', textContent: u ? ABBR[u] : '未設定' });
    if (u) b.style.setProperty('--chip', UNITS[u].color);
    else b.style.setProperty('--chip', '#6b7280');
    b.addEventListener('click', () => { slots[i].unit = u; slots[i].unitReview = false; render({ feedback: true }); });
    c.chipBtns[u ?? 'none'] = b; c.chips.append(b);
  });

  c.status = el('div', { className: 'status' });
  c.steps = el('div', { className: 'steps' });
  c.steps.hidden = true;
  c.warn = el('div', { className: 'cardwarn' });

  c.breakdown = el('div');
  c.dBreak = el('details', { className: 'fold' }, el('summary', { textContent: '内訳' }), c.breakdown);
  c.reasons = el('div');
  c.dReason = el('details', { className: 'fold' }, el('summary', { textContent: '判定根拠' }), c.reasons);
  c.ta = el('textarea', { placeholder: 'スキル文（手修正できます）' });
  c.reparse = el('button', { type: 'button', className: 'btn small', textContent: 'このスキル文で再解析', onclick: () => {
    slots[i].skillText = c.ta.value; slots[i].skill = parseSkill(c.ta.value); render({ feedback: true });
  } });
  c.rawPre = el('pre');
  c.dRaw = el('details', { className: 'fold' }, el('summary', { textContent: 'スキル文・OCR生テキスト' }), c.ta, c.reparse, c.rawPre);
  c.mini = el('div', { className: 'mini' }, c.dBreak, c.dReason, c.dRaw);

  c.root.append(c.row1, c.row2, c.chips, c.steps, c.status, c.warn, c.mini);
  // D&D
  c.root.addEventListener('dragover', (e) => { e.preventDefault(); c.root.classList.add('drag'); });
  c.root.addEventListener('dragleave', () => c.root.classList.remove('drag'));
  c.root.addEventListener('drop', (e) => {
    e.preventDefault(); c.root.classList.remove('drag');
    const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) assignFiles(files, i);
  });
  c.root.addEventListener('focusin', () => { focusIndex = i; });
  return c;
}

function syncNames() { slots.forEach((s, i) => { cards[i].name.value = s.name; }); }

function updateCard(i, ev, globals) {
  const s = slots[i]; const c = cards[i];
  const unitColor = s.unit ? UNITS[s.unit].color : '#c4c9cf';
  c.root.style.setProperty('--u', unitColor);
  c.badge.textContent = i + 1;
  c.lead.hidden = i === 0 || !(s.skill || s.override != null);
  c.revert.hidden = s.override == null;
  if (s.imgUrl) { c.img.replaceChildren(el('img', { src: s.imgUrl, alt: '' })); } else { c.img.replaceChildren('画像'); }

  if (document.activeElement !== c.input) {
    c.input.value = s.override != null ? String(s.override) : ev ? String(ev.value) : '';
  }
  c.input.classList.toggle('manual', s.override != null);
  let note = '';
  if (s.override != null) note = '手動上書き';
  else if (ev) {
    if (ev.mode) {
      const b = globals.branches.find((x) => x.key === s.skill.key);
      const lab = ev.mode === 'high' ? b?.high : ev.mode === 'low' ? b?.low : 'レンジ';
      note = `全体設定：${lab}（${Math.min(s.skill.low, s.skill.high)}〜${Math.max(s.skill.low, s.skill.high)}%）`;
    } else if (ev.possible) note = `取りうる値 ${fmtRange(ev.possible.min, ev.possible.max)}`;
    else if (ev.min !== ev.max) note = `範囲 ${fmtRange(ev.min, ev.max)}`;
    else if (s.skill?.type === 'life') note = `残ライフ${ctx.life}で計算`;
  }
  c.note.textContent = note; c.note.title = note;

  Object.entries(c.chipBtns).forEach(([k, b]) => {
    const u = k === 'none' ? null : k;
    b.setAttribute('aria-pressed', String(s.unit === u));
    b.classList.toggle('hint', s.unit == null && s.unitHint === u && u != null);
  });

  c.status.className = 'status' + (s.status === 'fail' ? ' err' : '');
  c.img.classList.toggle('busy', s.status === 'busy' || s.status === 'queued');
  updateBusyCard(i, Date.now());
  c.status.textContent = s.status === 'fail' ? `読み取り失敗：${s.error}（スキル文を手修正するか、スコアUPを直接入力してください）` : '';
  c.status.hidden = !c.status.textContent;

  const msgs = [];
  if (s.skill?.type === 'unknown') msgs.push(`要確認：スキル型を判定できません（${s.skill.reason}）。手動上書きしてください`);
  else if (ev?.review) msgs.push(`要確認：${ev.notes?.[0] ?? '値が確定できません'}`);
  else if (s.skill?.review) msgs.push('要確認：スキル文の一部が読めていません');
  if (s.unitReview) msgs.push(`ユニット要確認：${s.unitReasons.at(-1) ?? '判定できません'}`);
  c.warn.textContent = msgs.join(' / '); c.warn.hidden = !msgs.length;

  const lines = [];
  if (ev && s.override == null) ev.notes?.forEach((n) => lines.push(n));
  if (ev?.refs) {
    const others = slots.map((x, j) => ({ x, j })).filter(({ x, j }) => j !== i && x.skill);
    ev.refs.forEach((r, k) => lines.push(`${others[k]?.x.name || `${others[k]?.j + 1}枠目`}：最大値${r.max ?? '？'}% → 参照値${r.ref ?? '？'}%`));
  }
  c.breakdown.replaceChildren(...(lines.length ? lines : ['—']).map((t) => el('div', { textContent: t })));
  c.dBreak.hidden = !ev;
  c.reasons.replaceChildren(...(s.unitReasons.length ? s.unitReasons : ['—']).map((t) => el('div', { textContent: t })));
  c.dReason.hidden = !s.unitReasons.length;
  if (document.activeElement !== c.ta) c.ta.value = s.skillText;
  c.rawPre.textContent = s.rawText ? `OCR（${s.region ?? ''}）\n${s.rawText}` : '';
  c.dRaw.hidden = !(s.imgUrl || s.skillText || s.skill);
  if (s.status === 'fail' || s.skill?.type === 'unknown') c.dRaw.open = true;
}

// ---------- 画像と読み取り ----------
function clearSlot(i) {
  if (slots[i].imgUrl) URL.revokeObjectURL(slots[i].imgUrl);
  slots[i] = emptySlot(); cards[i].name.value = '';
  render({ feedback: true });
}

function assignFiles(files, startAt = null) {
  const free = freeIndexes(slots);
  const targets = startAt != null ? [startAt, ...free.filter((x) => x !== startAt)] : free;
  files.slice(0, startAt != null ? Math.min(files.length, 5) : free.length).forEach((f, k) => {
    if (targets[k] != null) loadImage(targets[k], f);
  });
  if (startAt == null && files.length > free.length) alert('枠が足りないため、先頭から' + free.length + '枚だけ読み込みました。');
}

// 読み取りは1枚ずつキューで処理する（バーはキュー全体で1本）。
const queue = [];
let running = null; // { token }
let totalJobs = 0; let doneJobs = 0; let batchStart = 0; let ticker = null;
const tracker = new ProgressTracker();
const slotOf = (token) => slots.findIndex((x) => x.imgUrl === token);

function loadImage(i, file) {
  if (slots[i].imgUrl) URL.revokeObjectURL(slots[i].imgUrl);
  const url = URL.createObjectURL(file);
  slots[i] = { ...emptySlot(), name: slots[i].name, imgUrl: url, status: 'queued', queuedAt: Date.now(), job: null };
  if (totalJobs === doneJobs && !running) { totalJobs = 0; doneJobs = 0; batchStart = Date.now(); tracker.reset(); }
  totalJobs += 1;
  queue.push({ token: url });
  render();
  startTicker(); pump();
}

function setJob(token, ev) {
  const i = slotOf(token); if (i < 0) return;
  const now = Date.now(); const prev = slots[i].job;
  const same = prev && prev.stage === ev.stage && prev.attempt === ev.attempt;
  slots[i].job = { ...ev, since: same ? prev.since : now, startedAt: prev?.startedAt ?? now };
  tick();
}

async function pump() {
  if (running) return;
  while (queue.length) {
    const job = queue.shift();
    if (slotOf(job.token) < 0) { doneJobs += 1; continue; } // 待機中にクリア・差し替え
    running = job;
    await runJob(job.token);
    running = null; doneJobs += 1;
  }
  tracker.finish(); tick();
  setTimeout(() => { if (!running && !queue.length) { stopTicker(); updateBar(Date.now()); } }, 700);
}

async function runJob(token) {
  const i0 = slotOf(token);
  slots[i0].status = 'busy';
  setJob(token, { stage: 'prepare' });
  render();
  try {
    const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('画像を開けません')); im.src = token; });
    ocrModule ??= await import('./ocr.js');
    const r = await ocrModule.readScreenshot(img, (ev) => setJob(token, typeof ev === 'string' ? { stage: 'skill', detail: ev } : ev));
    const i = slotOf(token); if (i < 0) return; // 読み取り中に差し替わったら結果を捨てる
    const ok = r.skill && r.skill.type !== 'unknown';
    Object.assign(slots[i], {
      status: ok ? 'done' : 'fail', error: ok ? '' : 'スキル文を判定できませんでした', job: null,
      rawText: r.rawText, region: r.region, skillText: r.rawText, skill: r.skill,
      unit: r.unit.unit, unitReview: r.unit.review, unitReasons: r.unit.reasons, unitHint: r.unit.hint,
    });
    if (!slots[i].name && r.character) { slots[i].name = r.character.name; cards[i].name.value = r.character.name; }
  } catch (e) {
    const i = slotOf(token); if (i < 0) return;
    Object.assign(slots[i], { status: 'fail', error: e.message || String(e), job: null });
  }
  render({ feedback: true });
}

// ---------- 処理中表示 ----------
function startTicker() { if (!ticker) ticker = setInterval(tick, 500); }
function stopTicker() { clearInterval(ticker); ticker = null; }

function tick() {
  const now = Date.now();
  updateBar(now);
  slots.forEach((_, i) => updateBusyCard(i, now));
}

function updateBar(now) {
  const bar = $('busybar');
  const active = !!running || queue.length > 0;
  if (!active || totalJobs === 0) { bar.hidden = true; return; }
  const ri = running ? slotOf(running.token) : -1;
  const job = ri >= 0 ? slots[ri].job : null;
  const v = tracker.next({ done: doneJobs, total: totalJobs, job, now });
  bar.hidden = false;
  $('busyFill').style.width = `${(v * 100).toFixed(1)}%`;
  const waiting = queue.filter((q) => slotOf(q.token) >= 0).length;
  let what = '読み取りを準備中';
  if (job) {
    what = `枠${ri + 1}：${STAGE_LABEL[job.stage] ?? ''}`;
    if (job.stage === 'skill' && job.attempts) what += `（${job.attempt}/${job.attempts}）`;
    what += job.stage === 'prepare' || job.stage === 'finish' ? '' : 'を読み取り中';
  }
  $('busyText').textContent = what;
  $('busyMeta').textContent = `経過 ${fmtElapsed(now - batchStart)}・処理済み${doneJobs}枚・待機${waiting}枚`;
}

function updateBusyCard(i, now) {
  const s = slots[i]; const c = cards[i];
  const live = s.status === 'busy' || s.status === 'queued';
  c.steps.hidden = !live;
  if (!live) return;
  if (s.status === 'queued') {
    const pos = queue.findIndex((x) => x.token === s.imgUrl);
    const ahead = (running ? 1 : 0) + queue.slice(0, Math.max(pos, 0)).filter((q) => slotOf(q.token) >= 0).length;
    c.steps.replaceChildren(el('span', { className: 'wait', textContent: `順番待ち：${waitText(ahead, now - s.queuedAt)}` }));
    return;
  }
  const cur = STAGE_STEP[s.job?.stage ?? 'prepare'];
  const items = STEPS.map((t, k) => el('span', { className: 'step' + (k < cur ? ' done' : k === cur ? ' cur' : ''), textContent: t }));
  items.push(el('span', { className: 'elapsed', textContent: fmtElapsed(now - (s.job?.startedAt ?? now)) }));
  c.steps.replaceChildren(...items);
}

// ---------- 初期化 ----------
const list = $('cards');
for (let i = 0; i < 5; i++) { cards.push(buildCard(i)); list.append(cards[i].root); }

$('multiFile').addEventListener('change', (e) => { assignFiles([...e.target.files].slice(0, 5)); e.target.value = ''; });
$('clearAll').addEventListener('click', () => {
  slots.forEach((s) => s.imgUrl && URL.revokeObjectURL(s.imgUrl));
  slots = emptySlots(); syncNames(); render({ feedback: true });
});
$('recalc').addEventListener('click', () => render({ feedback: true }));
$('helpBtn').addEventListener('click', () => { $('help').open = !$('help').open; });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  if (e.defaultPrevented) return;
  e.preventDefault();
  const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) assignFiles(files.slice(0, 5));
});
document.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  if (!files.length) return;
  e.preventDefault();
  const free = freeIndexes(slots);
  const target = focusIndex != null && slots[focusIndex].imgUrl == null ? focusIndex : free[0] ?? focusIndex ?? 0;
  assignFiles(files, target);
});
render();
