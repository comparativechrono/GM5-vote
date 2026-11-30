#!/usr/bin/env node
// Simulates a practical: many students loading the questions and sending answers as they work
// through them, and a presenter's page asking for the answers every few seconds, as the pages
// do. Use it against dev/server.mjs, or against the real web app before the practicals: its
// phones' names start with "loadtest", and GM5 answers > Delete the load test's answers in
// the sheet removes what they sent.
//
//   node dev/load-test.mjs --url http://localhost:8080/exec --key rehearsal --phones 60 --minutes 3
//
// Options: --arrive 30 (phones open the page over the first 30 s, as people scan the QR code)
//          --think 25 (seconds a student spends on a question, on average)
//          --practical P2 (the practical they work on; the first one if not given)

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const URL_ = arg('url', 'http://localhost:8080/exec');
const KEY = arg('key', 'rehearsal');
const PHONES = Number(arg('phones', 60));
const MINUTES = Number(arg('minutes', 3));
const ARRIVE = Number(arg('arrive', 30)) * 1000;
const THINK = Number(arg('think', 25)) * 1000;

const lat = {};
let errors = 0, inFlight = 0, maxInFlight = 0, sent = 0;
const errorKinds = {};

async function call(action, init, url = URL_) {
  const t0 = performance.now();
  inFlight++;
  maxInFlight = Math.max(maxInFlight, inFlight);
  try {
    const res = await fetch(url, { ...init, redirect: 'follow' });
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { body = { ok: false, error: `not-json (HTTP ${res.status})` }; }
    if (!body.ok && body.error !== 'too-fast') {
      errors++;
      errorKinds[body.error] = (errorKinds[body.error] || 0) + 1;
    }
    return body;
  } catch (e) {
    errors++;
    errorKinds[e.name] = (errorKinds[e.name] || 0) + 1;
    return { ok: false, error: String(e) };
  } finally {
    inFlight--;
    (lat[action] = lat[action] || []).push(performance.now() - t0);
  }
}
const get = (params) => {
  const u = new URL(URL_);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('_', Math.random().toString(36).slice(2));
  return call(params.a, { method: 'GET' }, u.href);
};
const post = (body) => call(body.a, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const id = () => `loadtest${Array.from({ length: 8 }, () => Math.floor(Math.random() * 36).toString(36)).join('')}`;

const first = await get({ a: 'questions' });
if (!first.ok) { console.error('The web app did not answer:', first.error); process.exit(1); }
const PRACTICAL = arg('practical', first.practicals[0].id);
const QS = first.questions.filter((q) => q.p === PRACTICAL);
if (!QS.length) { console.error(`No questions in ${PRACTICAL}`); process.exit(1); }
const end = Date.now() + MINUTES * 60000;

async function presenter() {
  let i = 0;
  while (Date.now() < end) {
    // the presenter goes through the questions, a little behind the students
    await post({ a: 'live', key: KEY, q: QS[Math.min(QS.length - 1, Math.floor(i / 10))].id });
    i++;
    await sleep(3000);
  }
}

async function phone() {
  const voter = id();
  await sleep(Math.random() * ARRIVE);
  await get({ a: 'questions' });
  await post({ a: 'join', voter });
  for (const q of QS) {
    await sleep(THINK * (0.4 + 1.2 * Math.random()));
    if (Date.now() > end) return;
    const r = await post({ a: 'answer', voter, q: q.id, text: `A test answer to ${q.id} from ${voter}: ${'words '.repeat(Math.floor(Math.random() * 30))}` });
    if (r.ok) sent++;
    if (r.error === 'too-fast') { await sleep(1200); await post({ a: 'answer', voter, q: q.id, text: 'again' }); }
  }
}

function pct(xs, p) { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }

console.log(`${PHONES} phones for ${MINUTES} min on the ${QS.length} questions of ${PRACTICAL}, against ${URL_}…`);
const t0 = Date.now();
await Promise.all([presenter(), ...Array.from({ length: PHONES }, phone)]);
const secs = (Date.now() - t0) / 1000;
const total = Object.values(lat).reduce((n, xs) => n + xs.length, 0);

console.log(`\n${total} requests in ${secs.toFixed(0)} s: ${(total / secs).toFixed(1)} a second; at most ${maxInFlight} waiting at once. ${sent} answers sent.`);
for (const [a, xs] of Object.entries(lat)) {
  console.log(`  ${a.padEnd(9)} ${String(xs.length).padStart(6)}  median ${pct(xs, 0.5).toFixed(0)} ms, 95% within ${pct(xs, 0.95).toFixed(0)} ms, slowest ${Math.max(...xs).toFixed(0)} ms`);
}
console.log(`Errors: ${errors}${errors ? ` ${JSON.stringify(errorKinds)}` : ''}`);
if (/^http:\/\/(localhost|127\.0\.0\.1)/.test(URL_)) {
  try {
    const s = await (await fetch(new URL('/stats', URL_))).json();
    console.log(`dev server: requests running at once: median ${s.atOnce.median}, 95% of the time ${s.atOnce.p95} or fewer, 99% ${s.atOnce.p99}, at most ${s.atOnce.max}; ${s.refused} refused.`);
  } catch { /* not the dev server */ }
} else {
  console.log('In the Google Sheet, choose GM5 answers > Delete the load test’s answers to remove what this test sent.');
}
