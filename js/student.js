// The students' page: every question of every practical, open at all times. Students move
// between practicals and questions as they like; each answer goes to the Google Sheet when
// they send it, and stays in this browser too.

import { backendUrl } from './config.js';
import { connect, newVoterId } from './api.js';
import { h, $, clock, linked, toast } from './ui.js';
import { BOX, dayIndex, practicalName } from './questions.js';

const URL_ = backendUrl();
const DEMO = !URL_;
// In demo mode each tab is its own phone; otherwise a browser keeps its id between visits.
const store = (() => { try { return DEMO ? window.sessionStorage : window.localStorage; } catch { return null; } })();
const get = (k, d) => { try { const v = store && store.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const put = (k, v) => { try { store && store.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

let voter = get('gm5v:voter', '');
if (!/^[a-z0-9]{8,32}$/.test(voter)) { voter = newVoterId(); put('gm5v:voter', voter); }

const S = {
  data: null,         // { version, run, practicals, questions } from the server
  byId: {},
  byP: {},            // practical id → its questions, in order
  answers: {},        // question id → { draft, sent, t, state }
  at: '',             // the question on screen
  online: null,
};
let backend = null;
let view = null;      // the parts of the question on screen that change

const main = $('#main');
const side = $('#side');
const net = $('#net');

const aKey = () => `gm5v:${S.data.run}:answers`;
const saveAnswers = () => put(aKey(), S.answers);
const entry = (id) => S.answers[id] || (S.answers[id] = { draft: '', sent: '', t: 0 });

// ---------------------------------------------------------------- the questions

function useData(data) {
  S.data = data;
  S.byId = {};
  S.byP = {};
  for (const p of data.practicals) S.byP[p.id] = [];
  for (const q of data.questions) {
    S.byId[q.id] = q;
    (S.byP[q.p] = S.byP[q.p] || []).push(q);
  }
  S.answers = get(aKey(), {});
}

/** The question to open: the one in the address (#Q2.3), the practical in it (#P2), the last one, or today's practical. */
function startingQuestion() {
  const hash = decodeURIComponent(window.location.hash.slice(1));
  if (S.byId[hash]) return hash;
  if (S.byP[hash] && S.byP[hash].length) return firstOpen(hash);
  const last = get(`gm5v:${S.data.run}:at`, '');
  if (S.byId[last]) return last;
  const today = dayIndex(S.data.practicals, new Date());
  const p = S.data.practicals[today >= 0 ? today : 0];
  return firstOpen(p.id);
}

/** The first question of a practical without an answer sent, or its first question. */
function firstOpen(pid) {
  const qs = S.byP[pid] || [];
  const q = qs.find((x) => !(S.answers[x.id] && S.answers[x.id].sent)) || qs[0];
  return q ? q.id : '';
}

// ---------------------------------------------------------------- the list of practicals and questions

function stateOf(id) {
  const a = S.answers[id];
  if (!a) return 'none';
  if (a.state === 'failed') return 'failed';
  if (a.state === 'sending') return 'sending';
  if (a.sent && a.draft === a.sent) return 'sent';
  if (a.sent) return 'changed';
  return a.draft.trim() ? 'draft' : 'none';
}

const STATE_WORDS = { none: 'not answered', draft: 'written, not sent', changed: 'changed since you sent it', sending: 'sending', sent: 'sent', failed: 'not sent' };

function renderSide() {
  const q = S.byId[S.at];
  const pid = q ? q.p : S.data.practicals[0].id;
  const tabs = h('div', { class: 'pracs', role: 'tablist', 'aria-label': 'Practicals' }, S.data.practicals.map((p) => {
    const qs = S.byP[p.id] || [];
    const done = qs.filter((x) => stateOf(x.id) === 'sent').length;
    return h('button', {
      type: 'button', role: 'tab', class: 'prac', 'aria-selected': String(p.id === pid),
      onclick: () => go(p.id === pid ? S.at : firstOpen(p.id)),
    },
    h('span', { class: 'prac-name' }, practicalName(p)),
    h('span', { class: 'prac-title' }, p.title),
    h('span', { class: 'prac-done' }, `${done} of ${qs.length} sent`));
  }));
  const qs = S.byP[pid] || [];
  const list = h('ol', { class: 'qlist', 'aria-label': `Questions of ${practicalName(S.data.practicals.find((p) => p.id === pid))}` }, qs.map((x) => {
    const st = stateOf(x.id);
    return h('li', null, h('button', {
      type: 'button', class: 'qitem', 'data-state': st, 'aria-current': x.id === S.at ? 'true' : null,
      title: `${x.id}: ${STATE_WORDS[st]}`, onclick: () => go(x.id),
    },
    h('span', { class: 'q-mark', 'aria-hidden': 'true' }),
    h('span', { class: 'qitem-id' }, x.id.replace(/^Q/, '')),
    h('span', { class: 'qitem-text' }, x.text),
    h('span', { class: 'sr-only' }, `, ${STATE_WORDS[st]}`)));
  }));
  side.replaceChildren(tabs, list);
  side.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function updateSideItem(id) {
  const btn = [...side.querySelectorAll('.qitem')].find((b) => b.title.startsWith(`${id}:`));
  if (!btn) { renderSide(); return; }
  const st = stateOf(id);
  btn.dataset.state = st;
  btn.title = `${id}: ${STATE_WORDS[st]}`;
  btn.querySelector('.sr-only').textContent = `, ${STATE_WORDS[st]}`;
  const q = S.byId[id];
  const tab = side.querySelector('.prac[aria-selected="true"] .prac-done');
  if (tab && q) {
    const qs = S.byP[q.p] || [];
    tab.textContent = `${qs.filter((x) => stateOf(x.id) === 'sent').length} of ${qs.length} sent`;
  }
}

// ---------------------------------------------------------------- the question on screen

function go(id, { focus = true } = {}) {
  if (!S.byId[id]) return;
  const before = S.byId[S.at];
  S.at = id;
  put(`gm5v:${S.data.run}:at`, id);
  history.replaceState(null, '', `#${encodeURIComponent(id)}`);
  if (!before || before.p !== S.byId[id].p || !side.querySelector('.qitem')) renderSide();
  else {
    for (const b of side.querySelectorAll('.qitem')) b.toggleAttribute('aria-current', b.title.startsWith(`${id}:`));
    side.querySelector('.qitem[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }
  renderQuestion(focus);
}

function renderQuestion(focus) {
  const q = S.byId[S.at];
  const p = S.data.practicals.find((x) => x.id === q.p);
  const qs = S.byP[q.p];
  const i = qs.indexOf(q);
  const box = BOX[q.box] || BOX.paragraph;
  const a = entry(q.id);
  const ta = h('textarea', {
    id: 'answer', rows: box.rows, maxlength: 3000, spellcheck: box.mono ? 'false' : 'true',
    autocapitalize: box.mono ? 'off' : 'sentences', autocomplete: 'off', class: box.mono ? 'mono' : null, wrap: box.mono ? 'off' : null,
    placeholder: box.placeholder, 'aria-describedby': 'a-hint a-status',
  });
  ta.value = a.draft || a.sent || '';
  const send = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Send');
  const status = h('p', { id: 'a-status', class: 'a-status', role: 'status', 'aria-live': 'polite' });
  const next = h('button', { type: 'button', class: 'btn', disabled: i === qs.length - 1 ? true : null, onclick: () => go(qs[i + 1].id) }, 'Next');
  const prev = h('button', { type: 'button', class: 'btn', disabled: i === 0 ? true : null, onclick: () => go(qs[i - 1].id) }, 'Previous');
  const form = h('form', {
    class: 'answer', novalidate: true,
    onsubmit: (e) => { e.preventDefault(); submit(); },
  },
  h('label', { for: 'answer' }, 'Your answer'),
  ta,
  h('div', { class: 'answer-row' }, send, status),
  h('p', { id: 'a-hint', class: 'a-hint' }, box.enterSends ? 'Enter sends it; Shift and Enter start a new line.' : 'Ctrl and Enter (⌘ and Enter on a Mac) send it.'));
  ta.addEventListener('input', () => {
    a.draft = ta.value;
    if (a.state === 'failed') delete a.state;
    clearTimeout(renderQuestion.saveTimer);
    renderQuestion.saveTimer = setTimeout(saveAnswers, 300);
    updateStatus();
    updateSideItem(q.id);
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    if ((box.enterSends && !e.shiftKey) || e.ctrlKey || e.metaKey) { e.preventDefault(); submit(); }
  });

  main.replaceChildren(
    h('article', { class: 'panel q' },
      h('p', { class: 'kicker' }, practicalName(p), p.title ? h('span', null, p.title) : null),
      h('div', { class: 'q-head' },
        h('span', { class: 'q-id' }, q.id),
        q.required ? null : h('span', { class: 'q-opt' }, 'Optional')),
      q.section ? h('p', { class: 'q-sec' }, q.section) : null,
      h('h1', { class: 'q-text' }, linked(q.text)),
      form),
    h('nav', { class: 'pager', 'aria-label': 'Questions' }, prev, h('span', null, `${i + 1} of ${qs.length}`), next));
  view = { q, ta, send, status, next };
  updateStatus();
  if (focus && window.matchMedia('(pointer: fine)').matches) ta.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

function updateStatus() {
  if (!view) return;
  const { q, send, status, next } = view;
  const a = entry(q.id);
  const st = stateOf(q.id);
  const words = {
    none: '',
    draft: 'Not sent yet.',
    changed: `Changed since you sent it at ${clock(a.t)}: send it again to update it.`,
    sending: 'Sending…',
    sent: `Sent at ${clock(a.t)}. You can change it and send it again.`,
    failed: a.error === 'too-long' ? 'Not sent: that is too long. Keep it under 3,000 characters.'
      : a.error === 'network' || a.error === 'busy' ? 'Not sent yet: no connection. It is kept here, and goes as soon as the connection is back.'
        : 'Not sent: the web app refused it. Tell your demonstrator.',
  };
  status.textContent = words[st];
  status.dataset.state = st;
  send.disabled = st === 'sending';
  send.textContent = st === 'changed' || st === 'sent' ? 'Send again' : 'Send';
  next.classList.toggle('btn-primary', st === 'sent' && !next.disabled);
}

// ---------------------------------------------------------------- sending

const queue = [];
let sending = false;

function submit() {
  const { q, ta } = view;
  const text = ta.value.trim();
  const a = entry(q.id);
  if (!text) { view.status.textContent = 'Write your answer first.'; view.status.dataset.state = 'none'; return; }
  if (a.sent === text && a.state !== 'failed') { updateStatus(); toast('Already sent'); return; }
  a.draft = text;
  a.state = 'sending';
  saveAnswers();
  updateStatus();
  updateSideItem(q.id);
  const job = queue.find((j) => j.q === q.id);
  if (job) job.text = text; else queue.push({ q: q.id, text });
  pump();
}

async function pump() {
  if (sending) return;
  sending = true;
  while (queue.length) {
    const job = queue[0];
    const result = await sendOne(job);
    queue.shift();
    const a = entry(job.q);
    if (result.ok) {
      retryWait = 5000;
      a.sent = job.text;
      a.t = result.t || Date.now();
      if (a.draft === job.text || !a.draft) a.draft = job.text;
      delete a.state;
      delete a.error;
    } else {
      a.state = 'failed';
      a.error = result.error;
    }
    saveAnswers();
    if (view && view.q.id === job.q) updateStatus();
    updateSideItem(job.q);
    await pause(1100);   // the server takes one answer a second from each phone
  }
  sending = false;
}

async function sendOne(job) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await backend.post({ a: 'answer', voter, q: job.q, text: job.text });
      setNet(true);
      if (r.ok) return r;
      if (r.error === 'too-fast') { await pause(1200); continue; }
      return { ok: false, error: r.error };
    } catch {
      // no connection: the answer waits here, and goes when the connection is back
      setNet(false);
      scheduleRetry();
      return { ok: false, error: 'network' };
    }
  }
  return { ok: false, error: 'busy' };
}

let retryTimer = 0, retryWait = 5000;

/** Tries the waiting answers again in 5 s, then 10, 20, 40 and every minute. */
function scheduleRetry() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { retryWait = Math.min(60000, retryWait * 2); retryFailed(); }, retryWait);
}

/** Sends again the answers that didn't get through, when the connection is back. */
function retryFailed() {
  if (!S.data) return;
  for (const [id, a] of Object.entries(S.answers)) {
    if (a.state === 'failed' && ['network', 'busy'].includes(a.error) && a.draft && S.byId[id] && !queue.some((j) => j.q === id)) {
      a.state = 'sending';
      queue.push({ q: id, text: a.draft });
      updateSideItem(id);
    }
  }
  if (view) updateStatus();
  pump();
}

window.addEventListener('online', retryFailed);
document.addEventListener('visibilitychange', () => { if (!document.hidden) retryFailed(); });

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- the connection

function setNet(ok) {
  S.online = ok;
  net.dataset.state = ok ? 'live' : 'retry';
  net.textContent = DEMO ? 'Demo mode' : ok ? 'Connected' : 'Offline: answers wait here';
}

async function loadQuestions() {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await backend.get({ a: 'questions' });
      if (!r.ok) throw Object.assign(new Error(r.error), { code: r.error });
      setNet(true);
      return r;
    } catch (e) {
      setNet(false);
      if (S.data) return null;   // keep working with the questions kept here
      main.replaceChildren(h('article', { class: 'panel' },
        h('h1', null, 'The questions can’t be loaded'),
        h('p', null, e.code === 'network' || e.code === 'timeout'
          ? 'Check your internet connection. The page tries again by itself.'
          : 'The questions aren’t ready yet. Ask your demonstrator, or try again in a minute.'),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => window.location.reload() }, 'Try again now')));
      await pause(Math.min(30000, 3000 * (attempt + 1)));
    }
  }
}

async function join() {
  const k = `gm5v:${S.data.run}:joined`;
  if (get(k, false)) return;
  try {
    const r = await backend.post({ a: 'join', voter });
    if (r.ok) put(k, true);
  } catch { /* the next visit tries again */ }
}

window.addEventListener('hashchange', () => {
  const id = decodeURIComponent(window.location.hash.slice(1));
  if (!S.data || id === S.at) return;
  if (S.byId[id]) go(id);
  else if (S.byP[id]) go(firstOpen(id));
});

// ---------------------------------------------------------------- start

async function start() {
  setNet(true);
  net.textContent = 'Connecting…';
  delete net.dataset.state;
  backend = await connect(URL_);
  const cached = get('gm5v:questions', null);
  if (cached && cached.questions && cached.questions.length) {
    useData(cached);
    go(startingQuestion(), { focus: false });
  }
  const fresh = await loadQuestions();
  if (fresh) {
    put('gm5v:questions', { version: fresh.version, run: fresh.run, practicals: fresh.practicals, questions: fresh.questions });
    if (!S.data || fresh.version !== S.data.version || fresh.run !== S.data.run) {
      const keep = S.at;
      const draft = view ? view.ta.value : null;
      useData(fresh);
      go(S.byId[keep] ? keep : startingQuestion(), { focus: false });
      if (draft !== null && view && view.q.id === keep && draft !== view.ta.value) { view.ta.value = draft; entry(keep).draft = draft; updateStatus(); }
    }
    if (DEMO) net.textContent = 'Demo mode';
    join();
    retryFailed();
  }
}

start();
