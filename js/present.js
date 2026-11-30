// The presenter's page: any question of any practical, with its answers as they come in. It
// doesn't move students' pages: they answer whichever question they are on, and you go
// through the answers when you choose, a batch at a time.

import { CONFIG, backendUrl, joinUrl, shortUrl, loadPresenter, savePresenter } from './config.js';
import { connect, explain, newVoterId } from './api.js';
import { h, $, num, toast, linked } from './ui.js';
import { BOX, groupAnswers, dayIndex, practicalName } from './questions.js';
import qrcode from './vendor/qrcode.mjs';

// ---------------------------------------------------------------- settings and state

const saved = loadPresenter();
const P = { url: backendUrl(saved.url || undefined), key: saved.key || '' };

const S = {
  data: null,
  byId: {},
  byP: {},
  full: false,          // the expected answers and the tips have come (they need the key)
  at: '',               // the question on screen
  lastIn: {},           // practical id → the last question shown in it
  live: null,           // the last reply to 'live', for the question on screen
  counts: {},           // question id → answers so far
  phones: 0,
  showAnswer: false,
  showTip: false,
  showHidden: false,
  overlay: null,        // 'menu', 'qr', 'help' or 'spot'
  spot: 0,
  online: null,
  error: '',
  digits: '',
  askedKey: false,
  sig: '',
};

let backend = null;
let pollTimer = 0, countsTimer = 0, sim = null;

const q = () => S.byId[S.at];
const practical = (pid) => S.data.practicals.find((x) => x.id === pid);

function savePos() {
  try { localStorage.setItem('gm5v:present', JSON.stringify({ at: S.at, lastIn: S.lastIn })); } catch { /* fine */ }
}
function loadPos() {
  try { const p = JSON.parse(localStorage.getItem('gm5v:present')) || {}; return p; } catch { return {}; }
}

// ---------------------------------------------------------------- the stage and its scale

const stage = $('#stage');
function scaleStage() {
  const k = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
  stage.style.setProperty('--k', String(k));
}
window.addEventListener('resize', scaleStage);
scaleStage();

// ---------------------------------------------------------------- the questions

function useData(data, full) {
  S.data = data;
  S.byId = {};
  S.byP = {};
  for (const p of data.practicals) S.byP[p.id] = [];
  for (const x of data.questions) {
    S.byId[x.id] = x;
    (S.byP[x.p] = S.byP[x.p] || []).push(x);
  }
  S.full = !!full;
}

// A link to present.html#Q3.6 opens that question (the question badges on the practicals' slides
// are such links); #P3 opens Practical 3 where it was left.
function fromHash() {
  const id = decodeURIComponent(window.location.hash.slice(1));
  if (S.byId[id]) return id;
  if (S.byP[id] && S.byP[id].length) return S.lastIn[id] && S.byId[S.lastIn[id]] ? S.lastIn[id] : S.byP[id][0].id;
  return null;
}
window.addEventListener('hashchange', () => {
  if (!S.data) return;
  const id = fromHash();
  if (id && id !== S.at) go(id);
});

function startingQuestion() {
  const pos = loadPos();
  S.lastIn = pos.lastIn || {};
  const linked = fromHash();
  if (linked) return linked;
  if (S.byId[pos.at]) return pos.at;
  const today = dayIndex(S.data.practicals, new Date());
  const p = S.data.practicals[today >= 0 ? today : 0];
  return S.byP[p.id][0].id;
}

// ---------------------------------------------------------------- drawing

const tabs = $('#tabs');
const qnav = $('#qnav');
const slide = $('#slide');

function renderTabs() {
  const pid = q().p;
  tabs.replaceChildren(...S.data.practicals.map((p) => h('button', {
    type: 'button', class: 'tab', 'aria-pressed': String(p.id === pid), title: p.title,
    onclick: () => goPractical(p.id),
  }, practicalName(p))));
}

function renderNav() {
  const pid = q().p;
  const qs = S.byP[pid] || [];
  qnav.replaceChildren(
    h('p', { class: 'nav-title' }, practical(pid).title),
    h('ol', null, qs.map((x) => h('li', null, h('button', {
      type: 'button', class: 'nav-q', 'data-q': x.id, 'aria-current': x.id === S.at ? 'true' : null,
      title: x.text, onclick: () => go(x.id),
    },
    h('span', { class: 'nav-id' }, x.id.replace(/^Q/, '')),
    h('span', { class: 'nav-bar', 'aria-hidden': 'true' }, h('i')),
    h('span', { class: 'nav-n' }),
    x.required ? null : h('span', { class: 'sr-only' }, ', optional'))))));
  updateNav();
}

/** The bars beside the questions: how many have answered each, against the most-answered. */
function updateNav() {
  const qs = S.byP[q().p] || [];
  const most = Math.max(1, S.phones, ...qs.map((x) => S.counts[x.id] || 0));
  for (const b of qnav.querySelectorAll('.nav-q')) {
    const n = S.counts[b.dataset.q] || 0;
    b.querySelector('.nav-n').textContent = n ? num(n) : '';
    b.querySelector('.nav-bar i').style.setProperty('--share', String(n / most));
    b.toggleAttribute('aria-current', b.dataset.q === S.at);
  }
}

let view = null;

function renderSlide() {
  const x = q();
  const box = BOX[x.box] || BOX.paragraph;
  const answers = h('div', { class: `answers ${box.list ? 'as-list' : 'as-wall'}` });
  const ours = h('aside', { class: 'ours', hidden: true });
  const tip = h('aside', { class: 'tip', hidden: true });
  slide.replaceChildren(h('div', { class: 's-q' },
    h('div', { class: 'q-top' },
      h('p', { class: 'q-meta' },
        h('b', { class: 'q-id' }, x.id),
        x.required ? null : h('span', { class: 'q-opt' }, 'Optional'),
        x.section ? h('span', { class: 'q-sec' }, x.section) : null),
      h('h2', { class: `q-text ${x.text.length > 170 ? 'long' : ''}` }, linked(x.text))),
    answers, ours, tip));
  view = { answers, ours, tip, box };
  S.sig = '';
  renderTabs();
  renderNav();
  updateAnswers();
  updateExtras();
  updateFooter();
}

function updateExtras() {
  if (!view) return;
  const x = q();
  const lacking = !S.full ? 'Type the presenter key in Settings (S) to see it.' : '';
  view.ours.hidden = !S.showAnswer;
  view.ours.replaceChildren(h('h3', null, 'Our answer'), h('p', null, lacking || (x.answer ? linked(x.answer) : 'The sheet has no expected answer for this question.')));
  view.tip.hidden = !S.showTip;
  view.tip.replaceChildren(h('h3', null, 'Note for demonstrators'), h('p', null, lacking || (x.tip ? linked(x.tip) : 'No note for this question.')));
  stage.classList.toggle('with-extras', S.showAnswer || S.showTip);
  updateFooter();
}

const answersHere = () => (S.live && S.live.q === S.at ? S.live.answers || [] : null);

function updateAnswers() {
  if (!view) return;
  const list = answersHere();
  const sig = list ? `${S.at}|${S.showHidden}|${list.map((a) => `${a.id}${a.hidden ? 'h' : ''}`).join(',')}` : `${S.at}|loading`;
  if (sig === S.sig) return;
  S.sig = sig;
  const box = view.answers;
  const top = box.scrollTop;
  if (!list) {
    box.replaceChildren(h('p', { class: 'waiting' }, S.online === false ? 'The answers can’t be fetched: see the footer.' : 'Fetching the answers…'));
    return;
  }
  const groups = groupAnswers(list, { withHidden: S.showHidden });
  if (!groups.length) {
    box.replaceChildren(h('div', { class: 'waiting' },
      h('p', { class: 'waiting-n' }, h('b', null, '0'), ' answers yet'),
      h('p', null, list.length ? 'Every answer to this question is hidden. Press H to see them.' : 'Students answer on their own pages, at their own pace. Answers appear here as they are sent.')));
    return;
  }
  if (view.box.list) {
    const most = Math.max(...groups.map((g) => g.n));
    box.replaceChildren(h('ol', { class: 'rows' }, groups.map((g, i) => h('li', { class: `row ${g.hidden ? 'is-hidden' : ''}` },
      h('span', { class: 'row-bar', style: { '--share': String(g.n / most) }, 'aria-hidden': 'true' }),
      h('button', { type: 'button', class: `row-text ${view.box.mono ? 'mono' : ''}`, onclick: () => openSpot(i), title: 'Show it large' }, g.text),
      h('span', { class: 'row-n', title: g.n === 1 ? 'One person sent this' : `${g.n} people sent this` }, h('b', null, num(g.n))),
      hideButton(g)))));
  } else {
    box.replaceChildren(h('div', { class: 'wall' }, groups.map((g, i) => h('figure', { class: `note ${g.hidden ? 'is-hidden' : ''}` },
      h('button', { type: 'button', class: `note-text ${view.box.mono ? 'mono' : ''}`, onclick: () => openSpot(i), title: 'Show it large' }, g.text),
      g.n > 1 ? h('figcaption', { class: 'note-n' }, `Sent by ${num(g.n)}`) : null,
      hideButton(g)))));
  }
  box.scrollTop = top;
}

function hideButton(g) {
  return h('button', {
    type: 'button', class: 'hide-btn', title: g.hidden ? 'Show this answer again' : 'Hide this answer',
    'aria-label': g.hidden ? 'Show this answer again' : 'Hide this answer',
    onclick: (e) => { e.stopPropagation(); hideGroup(g, !g.hidden); },
  }, g.hidden ? 'Show' : '×');
}

async function hideGroup(g, hidden) {
  for (const a of g.answers) a.hidden = hidden;
  S.sig = '';
  updateAnswers();
  updateFooter();
  if (S.overlay === 'spot') renderSpot();
  try {
    for (const a of g.answers) {
      const r = await backend.post({ a: 'hide', key: P.key, id: a.id, hidden });
      if (!r.ok) throw Object.assign(new Error(r.error), { code: r.error });
    }
  } catch (e) {
    toast(`Not ${hidden ? 'hidden' : 'shown'} for good: ${explain(e)}`);
  }
}

// ---------------------------------------------------------------- the footer

const foot = { hint: $('#joinhint'), info: $('#qinfo'), tools: $('#tools') };
const tool = (label, key, onclick) => h('button', { type: 'button', class: 'tool', title: `${label} (${key})`, 'data-key': key, onclick }, label);
let tools = null;

function buildFooter() {
  tools = {
    answer: tool('Our answer', 'A', () => toggle('showAnswer')),
    tip: tool('Note', 'N', () => toggle('showTip')),
    hidden: tool('Hidden', 'H', () => toggle('showHidden')),
    menu: tool('All questions', 'M', () => toggleOverlay('menu')),
    qr: tool('QR code', 'J', () => toggleOverlay('qr')),
    settings: tool('Settings', 'S', () => openSettings()),
  };
  foot.tools.replaceChildren(...Object.values(tools));
  updateJoin();
}

function updateJoin() {
  const href = joinHref();
  foot.hint.replaceChildren(qrSvg(href, 'qr-mini'), h('p', null, h('span', null, 'Answer at'), h('b', null, joinText())));
}

function updateFooter() {
  if (!tools || !S.data) return;
  tools.answer.setAttribute('aria-pressed', String(S.showAnswer));
  tools.tip.setAttribute('aria-pressed', String(S.showTip));
  tools.hidden.setAttribute('aria-pressed', String(S.showHidden));
  const list = answersHere() || [];
  const nHidden = list.filter((a) => a.hidden).length;
  tools.hidden.hidden = !nHidden && !S.showHidden;
  tools.hidden.textContent = nHidden ? `Hidden (${nHidden})` : 'Hidden';
  const parts = [];
  if (S.online === false) parts.push(h('span', { class: 'net bad', title: S.error }, 'Can’t reach the web app'));
  else if (backend && backend.mode === 'demo') parts.push(h('span', { class: 'net demo', title: 'Answers stay in this browser. Set backendUrl in js/config.js for real students.' }, 'Demo mode'));
  else if (S.data && !S.full) parts.push(h('button', { type: 'button', class: 'net bad as-link', onclick: () => openSettings() }, 'Presenter key needed'));
  const n = list.filter((a) => !a.hidden).length;
  parts.push(h('span', { class: 'answers-n' }, h('b', null, num(n)), n === 1 ? ' answer' : ' answers'));
  if (S.digits) parts.push(h('span', { class: 'confirm' }, `Go to ${S.digits}`));
  foot.info.replaceChildren(...parts);
  $('#phones').replaceChildren(h('b', null, num(S.phones)), S.phones === 1 ? ' has opened the students’ page' : ' have opened the students’ page');
}

// ---------------------------------------------------------------- moving around

function go(id) {
  if (!S.byId[id]) return;
  const before = q();
  S.at = id;
  S.lastIn[S.byId[id].p] = id;
  S.live = S.live && S.live.q === id ? S.live : null;
  savePos();
  // keep the address on this question, so that reloading the page stays here
  if (window.location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`);
  if (S.overlay !== 'menu') closeOverlay();
  renderSlide();
  if (!before || before.p !== q().p) updateJoin();
  poll();
}

function goPractical(pid) {
  const qs = S.byP[pid];
  if (!qs || !qs.length) return;
  go(S.lastIn[pid] && S.byId[S.lastIn[pid]] ? S.lastIn[pid] : qs[0].id);
}

function step(dir) {
  const qs = S.byP[q().p];
  const i = qs.indexOf(q());
  if (qs[i + dir]) go(qs[i + dir].id);
}

function stepPractical(dir) {
  const list = S.data.practicals;
  const i = list.findIndex((p) => p.id === q().p);
  if (list[i + dir]) goPractical(list[i + dir].id);
}

function toggle(name) {
  S[name] = !S[name];
  if (name === 'showHidden') { S.sig = ''; updateAnswers(); updateFooter(); } else updateExtras();
}

// ---------------------------------------------------------------- the server

async function poll() {
  clearTimeout(pollTimer);
  if (backend && S.data && P.key) {
    const at = S.at;
    try {
      const r = await backend.post({ a: 'live', key: P.key, q: at });
      if (!r.ok) throw Object.assign(new Error(r.error), { code: r.error });
      setOnline(true);
      if (r.q === S.at) S.live = r;
      Object.assign(S.counts, r.counts);
      for (const x of S.byP[r.p] || []) if (!r.counts[x.id]) S.counts[x.id] = 0;
      S.phones = r.phones;
      updateAnswers();
      updateNav();
      updateFooter();
      if (S.overlay === 'spot') renderSpot();
      if (S.overlay === 'qr') renderQrBig();
    } catch (e) {
      setOnline(false, e);
    }
  }
  pollTimer = setTimeout(poll, document.hidden ? 10000 : CONFIG.pollPresenterMs);
}

async function pollCounts() {
  clearTimeout(countsTimer);
  if (S.overlay !== 'menu' || !backend || !P.key) return;
  try {
    const r = await backend.post({ a: 'counts', key: P.key });
    if (r.ok) { S.counts = { ...r.counts }; S.phones = r.phones; renderMenu(); updateNav(); }
  } catch { /* the next try */ }
  countsTimer = setTimeout(pollCounts, 5000);
}

async function loadFull() {
  if (!backend || !P.key) return false;
  try {
    const r = await backend.post({ a: 'all', key: P.key });
    if (!r.ok) throw Object.assign(new Error(r.error), { code: r.error });
    useData(r, true);
    setOnline(true);
    return true;
  } catch (e) {
    setOnline(false, e);
    return false;
  }
}

function setOnline(ok, err) {
  const was = S.online;
  S.online = ok;
  S.error = ok ? '' : explain(err);
  if (was !== ok) updateFooter();
  if (!ok && err && (err.code === 'wrong-key' || err.code === 'no-presenter-key') && !S.askedKey && !$('#settings').open) {
    S.askedKey = true;
    openSettings(S.error);
  }
}

// ---------------------------------------------------------------- overlays

function closeOverlay() {
  for (const id of ['menu', 'qrbig', 'help', 'spot']) $(`#${id}`).hidden = true;
  S.overlay = null;
  clearTimeout(countsTimer);
}

function toggleOverlay(name) {
  const was = S.overlay;
  closeOverlay();
  if (was === name) return;
  S.overlay = name;
  if (name === 'menu') { renderMenu(); pollCounts(); }
  if (name === 'qr') renderQrBig();
  if (name === 'help') $('#help').hidden = false;
}

/** Every practical and question, with how many have answered each: click one to show it. */
function renderMenu() {
  const box = $('#menu');
  box.hidden = false;
  const most = Math.max(1, S.phones, ...Object.values(S.counts));
  box.replaceChildren(
    h('div', { class: 'menu-head' }, h('h2', null, 'All questions'),
      h('p', null, 'The number beside each question is how many have answered it. Click one to show its answers, or type its number, such as 4.6, and press Enter. Esc closes this.')),
    h('div', { class: 'menu-grid' }, S.data.practicals.map((p) => h('section', { class: 'menu-sec' },
      h('h3', null, practicalName(p), h('span', null, p.title)),
      h('ol', null, (S.byP[p.id] || []).map((x) => h('li', null, h('button', {
        type: 'button', class: 'menu-item', 'aria-current': x.id === S.at ? 'true' : null, title: x.text,
        style: { '--share': String((S.counts[x.id] || 0) / most) },
        onclick: () => { closeOverlay(); go(x.id); },
      }, h('span', { class: 'menu-id' }, x.id.replace(/^Q/, '')), h('span', { class: 'menu-n' }, num(S.counts[x.id] || 0))))))))));
}

function qrSvg(text, cls) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const pad = 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + pad} ${r + pad}h1v1h-1z`;
  const box = h('div', { class: cls, role: 'img', 'aria-label': `QR code for ${text}` });
  box.innerHTML = `<svg viewBox="0 0 ${n + 2 * pad} ${n + 2 * pad}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#1B2333"/></svg>`;
  return box;
}

const joinHref = () => joinUrl(P.url, S.data && q() ? q().p : '');
const joinText = () => shortUrl(joinHref());

function renderQrBig() {
  const box = $('#qrbig');
  box.hidden = false;
  box.replaceChildren(qrSvg(joinHref(), 'qr-big'), h('div', null,
    h('p', { class: 'qr-url' }, joinText()),
    h('p', { class: 'qr-sub' }, `The code opens ${practicalName(practical(q().p))}. Every practical’s questions are there.`),
    h('p', { class: 'qr-n' }, h('b', null, num(S.phones)), S.phones === 1 ? ' has opened the page so far' : ' have opened the page so far'),
    h('p', { class: 'qr-close' }, 'Press J or Esc to go back')));
}

// the answer in the spotlight: large, for the room to read

function openSpot(i) {
  S.spot = i;
  closeOverlay();
  S.overlay = 'spot';
  renderSpot();
}

function renderSpot() {
  const box = $('#spot');
  const list = answersHere() || [];
  const groups = groupAnswers(list, { withHidden: S.showHidden });
  if (!groups.length) { closeOverlay(); return; }
  S.spot = Math.max(0, Math.min(groups.length - 1, S.spot));
  const g = groups[S.spot];
  box.hidden = false;
  box.replaceChildren(
    h('p', { class: 'spot-q' }, h('b', null, q().id), ' ', q().text),
    h('blockquote', { class: `spot-text ${view && view.box.mono ? 'mono' : ''} ${g.text.length > 400 ? 'long' : ''}` }, g.text),
    h('p', { class: 'spot-meta' },
      g.n > 1 ? `Sent by ${num(g.n)}. ` : '',
      `${S.spot + 1} of ${groups.length}. `,
      h('span', null, '← → for the others, H to hide it, Esc to go back')));
}

function spotStep(dir) {
  S.spot += dir;
  renderSpot();
}

// ---------------------------------------------------------------- settings

const dlg = $('#settings');

function openSettings(message) {
  const isDemo = !P.url;
  const urlIn = h('input', { type: 'url', id: 'set-url', value: P.url, placeholder: 'https://script.google.com/macros/s/…/exec', spellcheck: 'false' });
  const keyIn = h('input', { type: 'password', id: 'set-key', value: isDemo ? '' : P.key, autocomplete: 'off' });
  const out = h('p', { class: 'set-out', role: 'status' }, message || '');
  const say = (t, bad) => { out.textContent = t; out.classList.toggle('bad', !!bad); };

  async function apply() {
    const url = urlIn.value.trim();
    const key = keyIn.value.trim();
    P.url = backendUrl(url || undefined);
    P.key = P.url ? key : 'demo';
    S.askedKey = false;
    savePresenter({ ...loadPresenter(), url, key });
    backend = await connect(P.url);
    await start({ again: true });
    return true;
  }
  async function test() {
    say('Checking…');
    await apply();
    try {
      const r = await backend.post({ a: 'check', key: P.key });
      if (!r.ok) throw Object.assign(new Error(r.error), { code: r.error });
      out.replaceChildren(`Connected${backend.mode === 'demo' ? ' (demo mode)' : ''} to “${r.sheet}”. It has ${r.questions} questions in ${r.practicals.length} practicals and ${num(r.rows)} answers so far, and ${num(r.phones)} browsers have opened the students’ page. `,
        backend.mode === 'apps-script' ? h('a', { href: r.url, target: '_blank', rel: 'noopener' }, 'Open the sheet') : '');
      out.classList.remove('bad');
    } catch (e) { say(explain(e), true); }
  }

  const simBtn = h('button', { type: 'button', class: 'btn', onclick: () => { toggleSimulation(); dlg.close(); } }, sim ? 'Stop the simulated students' : 'Add 20 simulated students');
  dlg.replaceChildren(h('form', { method: 'dialog', class: 'settings' },
    h('h2', null, 'Settings'),
    h('p', { class: 'set-intro' }, isDemo
      ? 'Demo mode: the demo questions, and answers that stay in this browser. Open the students’ page in other tabs to try it, or add simulated students.'
      : 'The web app in your Google Sheet keeps the questions and the answers. The key is the one you chose with GM5 answers > Set up.'),
    h('label', { for: 'set-url' }, 'Web app address'), urlIn,
    h('p', { class: 'hint' }, 'Leave it empty to use the address in js/config.js, or demo mode if that is empty too.'),
    h('label', { for: 'set-key' }, 'Presenter key'), keyIn,
    out,
    h('div', { class: 'set-actions' },
      h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => { say('Saving…'); await apply(); dlg.close(); } }, 'Save'),
      h('button', { type: 'button', class: 'btn', onclick: test }, 'Test the connection'),
      backend && backend.mode !== 'apps-script' ? simBtn : null,
      backend && backend.mode === 'demo' ? h('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { stopSimulation(); backend.reset(); backend = await connect(''); S.live = null; S.counts = {}; S.phones = 0; await start({ again: true }); say('Demo answers cleared.'); } }, 'Clear the demo answers') : null,
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => dlg.close() }, 'Close')),
    h('p', { class: 'hint' }, h('a', { href: joinUrl(P.url), target: '_blank', rel: 'noopener' }, 'Open the students’ page'), ' in a new tab. Press ? on this page for the keys.')));
  dlg.showModal();
}

// ---------------------------------------------------------------- simulated students (demo mode and the local server)

const WORDS = ['I think so, because', 'Not sure: maybe', 'It depends on', 'Probably', 'Because of', 'I would say'];

/** An answer a student might send: close to ours, a little different, or a guess. */
function pickAnswer(x, rnd) {
  const ours = String(x.answer || 'No idea yet').split(/(?<=[.!?])\s/)[0];
  const words = ours.split(/\s+/);
  if (BOX[x.box] && BOX[x.box].list) {
    const variants = [words.slice(0, 3).join(' '), words.slice(0, 3).join(' ').toLowerCase(), words.slice(0, 2).join(' '), 'Not sure'];
    return variants[Math.floor(rnd() * rnd() * variants.length)];
  }
  if (rnd() < 0.5) return ours;
  return `${WORDS[Math.floor(rnd() * WORDS.length)]} ${words.slice(0, 3 + Math.floor(rnd() * 8)).join(' ').toLowerCase()}`;
}

function toggleSimulation() { if (sim) stopSimulation(); else startSimulation(20); }
function stopSimulation() { if (sim) { clearInterval(sim.timer); sim = null; toast('The simulated students have stopped'); } }
function startSimulation(n) {
  const phones = Array.from({ length: n }, () => ({ id: newVoterId(), done: {}, busy: false }));
  sim = { phones, timer: 0 };
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const ph of phones) backend.post({ a: 'join', voter: ph.id });
  toast(`${n} simulated students are answering ${practicalName(practical(q().p))}`);
  sim.timer = setInterval(() => {
    const qs = S.byP[q().p] || [];
    for (const ph of phones) {
      if (ph.busy || rnd() > 0.25) continue;
      // each phone works through the questions in order, as students do
      const x = qs.find((y) => !ph.done[y.id]);
      if (!x) continue;
      ph.done[x.id] = true;
      ph.busy = true;
      backend.post({ a: 'answer', voter: ph.id, q: x.id, text: pickAnswer(x, rnd) }).finally(() => { ph.busy = false; });
    }
  }, 1500);
}

// ---------------------------------------------------------------- keys

function onKey(e) {
  if (dlg.open) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const k = e.key;
  if (S.overlay === 'spot') {
    const spotKeys = {
      ArrowRight: () => spotStep(1), ArrowDown: () => spotStep(1), PageDown: () => spotStep(1), ' ': () => spotStep(1),
      ArrowLeft: () => spotStep(-1), ArrowUp: () => spotStep(-1), PageUp: () => spotStep(-1),
      h: () => { const g = groupAnswers(answersHere() || [], { withHidden: S.showHidden })[S.spot]; if (g) hideGroup(g, !g.hidden); },
      Escape: closeOverlay, Enter: closeOverlay,
    };
    const f = spotKeys[k.length === 1 ? k.toLowerCase() : k];
    if (f) { e.preventDefault(); f(); }
    return;
  }
  if (/^[0-9.]$/.test(k)) {
    S.digits = (S.digits + k).slice(-6);
    clearTimeout(onKey.digitTimer);
    onKey.digitTimer = setTimeout(() => { S.digits = ''; updateFooter(); }, 3000);
    updateFooter();
    return;
  }
  if (k === 'Enter' && S.digits) {
    const typed = S.digits;
    S.digits = '';
    const id = S.byId[`Q${typed}`] ? `Q${typed}` : S.byId[typed] ? typed : '';
    if (id) go(id);
    else if (S.byP[`P${typed}`]) goPractical(`P${typed}`);
    else toast(`There is no question ${typed}`);
    updateFooter();
    e.preventDefault();
    return;
  }
  const map = {
    ArrowRight: () => step(1), ArrowDown: () => step(1), PageDown: () => step(1), ' ': () => step(1),
    ArrowLeft: () => step(-1), ArrowUp: () => step(-1), PageUp: () => step(-1), Backspace: () => step(-1),
    ']': () => stepPractical(1), '[': () => stepPractical(-1),
    Home: () => go(S.byP[q().p][0].id), End: () => { const qs = S.byP[q().p]; go(qs[qs.length - 1].id); },
    a: () => toggle('showAnswer'), n: () => toggle('showTip'), h: () => toggle('showHidden'),
    m: () => toggleOverlay('menu'), j: () => toggleOverlay('qr'), '?': () => toggleOverlay('help'),
    f: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {})),
    s: () => openSettings(),
    Escape: () => { S.digits = ''; closeOverlay(); updateFooter(); },
  };
  const f = map[k.length === 1 ? k.toLowerCase() : k];
  if (!f) return;
  if (k === ' ' && t && t.tagName === 'BUTTON') return;
  e.preventDefault();
  f();
}
document.addEventListener('keydown', onKey);
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });

function buildHelp() {
  const keys = [
    ['→  ↓  Space  Page Down', 'The next question of this practical'],
    ['←  ↑  Page Up', 'The previous question'],
    ['[  ]', 'The previous or next practical'],
    ['4.6 then Enter', 'Go to question 4.6 (or 4 then Enter: Practical 4)'],
    ['M', 'All questions, with how many have answered each'],
    ['A', 'Our answer to this question'],
    ['N', 'The note for demonstrators'],
    ['H', 'Show the answers you have hidden'],
    ['Click an answer', 'Show it large; then ← → for the others, H to hide it'],
    ['J', 'The QR code, large'],
    ['F', 'Full screen'],
    ['S', 'Settings: the web app and the key'],
  ];
  $('#help').replaceChildren(h('h2', null, 'Keys'), h('dl', null, keys.map(([a, b]) => [h('dt', null, a), h('dd', null, b)])),
    h('p', { class: 'hint' }, 'Students’ pages don’t follow this one: they answer any question, whenever they like. A presentation clicker moves between the questions. Press ? or Esc to close this.'));
}

// ---------------------------------------------------------------- start

async function start({ again = false } = {}) {
  if (!again) {
    buildHelp();
    backend = await connect(P.url);
    if (!P.url) P.key = 'demo';
  }
  buildFooter();
  let ok = await loadFull();
  if (!ok) {
    // without the key, the questions alone (anyone can see those)
    try {
      const r = await backend.get({ a: 'questions' });
      if (!r.ok) throw Object.assign(new Error(r.error), { code: r.error });
      useData(r, false);
      ok = true;
    } catch (e) {
      setOnline(false, e);
    }
  }
  if (!ok) {
    slide.replaceChildren(h('div', { class: 'waiting' }, h('p', { class: 'waiting-n' }, 'The questions can’t be loaded'), h('p', null, S.error || 'Check Settings (S).')));
    if (!$('#settings').open) openSettings(S.error);
    return;
  }
  if (!S.byId[S.at]) S.at = startingQuestion();
  renderSlide();
  updateJoin();
  poll();
  if (P.url && !P.key && !$('#settings').open) openSettings('Type the presenter key you chose with GM5 answers > Set up, in the Google Sheet.');
}

start();
