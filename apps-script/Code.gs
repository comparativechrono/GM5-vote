// GM5 practicals: the server for students' answers to the questions of the practicals.
// It is a Google Apps Script web app, in the Google Sheet that holds the questions (see the README).
//
// The sheet:
//   Questions        one row per question: Practical, Title, Day, Book section, Question ID,
//                    Required or optional, Question, Suggested answer box, Expected answer,
//                    Demonstrator tip. Edit it when you like, then choose
//                    GM5 answers > Reload the questions.
//   Answers P1 ...   one tab per practical, one row per answer sent: Time, Question, Phone, Answer.
//                    A phone can send an answer again; its latest answer is the one shown.
//
// The pages on GitHub Pages call the web app's address:
//   GET  ?a=questions                    the questions, without the expected answers or the tips
//   POST {a: 'join' | 'answer', voter, ...}                         from students' pages
//   POST {a: 'all' | 'live' | 'counts' | 'hide' | 'check', key, ...}  from the presenter's page;
//                                        key must match the presenter key set with Set up
// POST bodies are JSON sent as text/plain, so browsers send them without a CORS preflight.
//
// Permissions. A web app can't use Google's permission for "this spreadsheet only" (the
// getActive... methods don't work in web apps), so the script opens this spreadsheet by the ID
// that Set up records. That is why Google asks to let it see your spreadsheets. It opens no
// other file.
//
// Limits to know: a free Google account allows 30 requests at the same time and 50,000
// property reads and writes a day; this script reads and writes the sheet for answers, and
// properties only for joins and hidden answers.

var VERSION = 1;
var MAX_ANSWER = 3000;          // characters in one answer
var ANSWER_GAP = 1;             // seconds between two answers from the same phone
var LONG = 21600;               // the longest the cache keeps anything: 6 hours
var LIVE_TTL = 2;               // seconds: presenter pages share one reading of the answers this long
var QUESTIONS_SHEET = 'Questions';
var ANSWER_HEAD = ['Time', 'Question', 'Phone', 'Answer'];
var TEST_PHONES = /^loadtest/;  // the phones of dev/load-test.mjs

// ------------------------------------------------------------------------------- entry points

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!p.a) return out_({ ok: true, service: 'GM5 practicals: answers', version: VERSION });
  return out_(handle_(p));
}

function doPost(e) {
  var p;
  try {
    p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return out_({ ok: false, error: 'bad-request' });
  }
  return out_(handle_(p || {}));
}

function handle_(p) {
  try {
    switch (p.a) {
      case 'ping': return { ok: true, version: VERSION, time: Date.now() };
      case 'questions': return publicQuestions_();
      case 'join': return join_(p);
      case 'answer': return answer_(p);
    }
    var cfg = config_();
    if (!cfg.key) return { ok: false, error: 'no-presenter-key' };
    if (String(p.key || '') !== cfg.key) return { ok: false, error: 'wrong-key' };
    switch (p.a) {
      case 'all': return allQuestions_();
      case 'live': return live_(p);
      case 'counts': return counts_();
      case 'hide': return hide_(p);
      case 'check': return check_();
    }
    return { ok: false, error: 'unknown-action' };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function props_() { return PropertiesService.getScriptProperties(); }
function cache_() { return CacheService.getScriptCache(); }

/** The presenter key and the spreadsheet's ID, which Set up saves (kept in the cache too, for speed). */
function config_() {
  var hit = cache_().get('cfg');
  if (hit) return JSON.parse(hit);
  var all = props_().getProperties();
  var cfg = { key: all.PRESENTER_KEY || '', sheet: all.SHEET_ID || '' };
  cache_().put('cfg', JSON.stringify(cfg), LONG);
  return cfg;
}

/** This spreadsheet: the active one when the sheet's menu runs; in the web app, opened by its ID. */
function book_() {
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (err) { ss = null; }
  if (ss) return ss;
  var id = config_().sheet;
  if (!id) throw new Error('no-sheet');
  return SpreadsheetApp.openById(id);
}

// ------------------------------------------------------------------------------- the questions

// The Questions tab's headings, matched by how they start (case and spaces don't matter),
// in this order, so that "Question ID" is the ID and "Suggested answer box" the box.
var FIELDS = [
  ['id', ['question id', 'id']],
  ['box', ['suggested answer box', 'answer box']],
  ['answer', ['expected answer', 'our answer', 'answer']],
  ['tip', ['demonstrator tip', 'tip', 'note']],
  ['section', ['book section', 'section']],
  ['practical', ['practical']],
  ['title', ['title']],
  ['day', ['day']],
  ['required', ['required']],
  ['text', ['question']],
];

/** The questions, from the cache or the Questions tab. */
function questions_() {
  var json = getBig_('Q');
  if (json) return JSON.parse(json);
  var q = readQuestions_(book_());
  putBig_('Q', JSON.stringify(q));
  return q;
}

function readQuestions_(ss) {
  var sh = ss.getSheetByName(QUESTIONS_SHEET);
  if (!sh) {
    var all = ss.getSheets();
    for (var s = 0; s < all.length && !sh; s++) {
      var first = all[s].getLastRow() ? all[s].getRange(1, 1, 1, Math.max(1, all[s].getLastColumn())).getValues()[0] : [];
      if (first.some(function (x) { return norm_(x).indexOf('question id') === 0; })) sh = all[s];
    }
  }
  if (!sh) throw new Error('no-questions-tab');
  var rows = sh.getDataRange().getValues();
  if (rows.length < 2) throw new Error('no-questions');
  var head = rows[0].map(norm_);
  var col = {}, taken = {};
  FIELDS.forEach(function (f) {
    for (var i = 0; i < head.length; i++) {
      if (taken[i]) continue;
      if (f[1].some(function (name) { return head[i] === name || head[i].indexOf(name) === 0; })) { col[f[0]] = i; taken[i] = true; return; }
    }
  });
  if (col.id === undefined || col.text === undefined || col.practical === undefined) throw new Error('questions-tab-headings');
  var cell = function (r, f) { return col[f] === undefined ? '' : String(r[col[f]] == null ? '' : r[col[f]]).trim(); };
  var practicals = [], byP = {}, questions = [], seen = {}, skipped = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    var id = cell(r, 'id'), text = cell(r, 'text'), plabel = cell(r, 'practical');
    if (!id && !text) continue;
    if (!/^[A-Za-z0-9._-]{1,24}$/.test(id) || seen[id] || !text || !plabel) { skipped.push(id || ('row ' + (i + 1))); continue; }
    seen[id] = true;
    var pid = practicalId_(plabel);
    if (!byP[pid]) {
      byP[pid] = { id: pid, label: plabel, title: cell(r, 'title'), day: cell(r, 'day'), n: 0 };
      practicals.push(byP[pid]);
    }
    byP[pid].n++;
    var boxLabel = cell(r, 'box');
    questions.push({
      id: id, p: pid, section: cell(r, 'section'), required: !/^optional/i.test(cell(r, 'required')),
      text: text, box: boxKind_(boxLabel), boxLabel: boxLabel, answer: cell(r, 'answer'), tip: cell(r, 'tip'),
    });
  }
  if (!questions.length) throw new Error('no-questions');
  var pub = publicPart_(practicals, questions);
  return { practicals: practicals, questions: questions, skipped: skipped, version: hash_(JSON.stringify(pub)) };
}

function publicPart_(practicals, questions) {
  return {
    practicals: practicals,
    questions: questions.map(function (q) {
      return { id: q.id, p: q.p, section: q.section, required: q.required, text: q.text, box: q.box, boxLabel: q.boxLabel };
    }),
  };
}

/** "Practical 2" is P2; a practical without a number gets its letters and digits. */
function practicalId_(label) {
  var m = String(label).match(/(\d+)/);
  if (m) return 'P' + m[1];
  return 'P-' + String(label).replace(/[^A-Za-z0-9]+/g, '').slice(0, 12);
}

/** The kind of box an answer goes in: short, command, code or paragraph. */
function boxKind_(label) {
  var s = norm_(label);
  if (s.indexOf('short') === 0) return 'short';
  if (s.indexOf('command') === 0 || s.indexOf('one line') >= 0) return 'command';
  if (s.indexOf('code') === 0) return 'code';
  return 'paragraph';
}

/** What students' pages get: the questions, never the expected answers or the tips. */
function publicQuestions_() {
  var q = questions_();
  var pub = publicPart_(q.practicals, q.questions);
  return { ok: true, version: q.version, run: run_(), practicals: pub.practicals, questions: pub.questions };
}

/** What the presenter's page gets: the questions with the expected answers and the tips. */
function allQuestions_() {
  var q = questions_();
  return { ok: true, version: q.version, run: run_(), practicals: q.practicals, questions: q.questions };
}

/** A short name for this sheet, so that pages keep the answers of one sheet apart from another's. */
function run_() { return hash_(config_().sheet || 'sheet'); }

function findQ_(all, id) {
  id = String(id || '');
  for (var i = 0; i < all.questions.length; i++) if (all.questions[i].id === id) return all.questions[i];
  return null;
}

function findP_(all, id) {
  for (var i = 0; i < all.practicals.length; i++) if (all.practicals[i].id === id) return all.practicals[i];
  return null;
}

// ------------------------------------------------------------------------------- students

function join_(p) {
  if (!okVoter_(p.voter)) return { ok: false, error: 'bad-voter' };
  props_().setProperty('j|' + p.voter, Date.now().toString(36));
  return { ok: true };
}

function answer_(p) {
  if (!okVoter_(p.voter)) return { ok: false, error: 'bad-voter' };
  var text = cleanText_(p.text);
  if (!text) return { ok: false, error: 'empty' };
  if (text.length > MAX_ANSWER) return { ok: false, error: 'too-long' };
  var q = findQ_(questions_(), p.q);
  if (!q) return { ok: false, error: 'bad-question' };
  var c = cache_(), gap = 'gap|' + p.voter;
  if (c.get(gap)) return { ok: false, error: 'too-fast' };
  c.put(gap, '1', ANSWER_GAP);
  var t = new Date();
  // appendRow adds the row in one step, so answers sent at the same moment don't overwrite each
  // other. The leading ' keeps each cell as text: an answer is never a number, a date or a formula.
  answerSheet_(book_(), q.p).appendRow([t, asText_(q.id), asText_(p.voter), asText_(text)]);
  return { ok: true, q: q.id, t: t.getTime() };
}

function cleanText_(v) {
  return String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

function asText_(s) { return "'" + s; }

function answerSheet_(ss, pid) {
  var name = 'Answers ' + pid;
  var sh = ss.getSheetByName(name);
  if (sh) return sh;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.appendRow(ANSWER_HEAD);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, ANSWER_HEAD.length).setFontWeight('bold');
    }
  } finally {
    lock.releaseLock();
  }
  return sh;
}

// ------------------------------------------------------------------------------- the answers

/** The latest answer of each phone to each question of a practical: { questionId: [answers, oldest first] }. */
function readAnswers_(ss, pid) {
  var out = {};
  var sh = ss.getSheetByName('Answers ' + pid);
  if (!sh) return out;
  var n = sh.getLastRow() - 1;
  if (n < 1) return out;
  var rows = sh.getRange(2, 1, n, 4).getValues();
  var latest = {};
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var q = String(r[1]), voter = String(r[2]), text = r[3] == null ? '' : String(r[3]);
    if (!q || !voter) continue;
    var t = r[0] instanceof Date ? r[0].getTime() : (new Date(r[0])).getTime() || 0;
    var k = q + '|' + voter;
    if (!latest[k] || t >= latest[k].t) latest[k] = { q: q, voter: voter, text: text, t: t };
  }
  for (var key in latest) {
    var a = latest[key];
    if (!a.text.trim()) continue;   // a cell you emptied in the sheet
    a.id = a.q + '|' + a.voter + '|' + a.t.toString(36);
    (out[a.q] = out[a.q] || []).push(a);
  }
  for (var id in out) out[id].sort(function (x, y) { return x.t - y.t; });
  return out;
}

function countsOf_(answers) {
  var c = {};
  for (var id in answers) c[id] = answers[id].length;
  return c;
}

function phones_(props) {
  var n = 0;
  for (var k in props) if (k.lastIndexOf('j|', 0) === 0 && !TEST_PHONES.test(k.slice(2))) n++;
  return n;
}

/**
 * What the presenter's page asks for every few seconds: how many phones have answered each
 * question of a practical and, for the question on screen, the answers themselves.
 */
function live_(p) {
  var all = questions_();
  var q = p.q ? findQ_(all, p.q) : null;
  var pid = q ? q.p : String(p.p || '');
  if (!findP_(all, pid)) return { ok: false, error: 'bad-practical' };
  var ckey = 'L|' + pid + '|' + (q ? q.id : '');
  var hit = cache_().get(ckey);
  if (hit) return JSON.parse(hit);
  var answers = readAnswers_(book_(), pid);
  var props = props_().getProperties();
  var res = { ok: true, p: pid, counts: countsOf_(answers), phones: phones_(props), t: Date.now() };
  if (q) {
    res.q = q.id;
    res.answers = (answers[q.id] || []).map(function (a) {
      return { id: a.id, text: a.text, t: a.t, hidden: !!props['h|' + a.id] };
    });
  }
  var s = JSON.stringify(res);
  if (s.length < 90000) cache_().put(ckey, s, LIVE_TTL);
  return res;
}

/** How many phones have answered each question of every practical (for the presenter's overview). */
function counts_() {
  var hit = cache_().get('C');
  if (hit) return JSON.parse(hit);
  var all = questions_(), ss = book_(), counts = {};
  all.practicals.forEach(function (pr) {
    var c = countsOf_(readAnswers_(ss, pr.id));
    for (var id in c) counts[id] = c[id];
  });
  var res = { ok: true, counts: counts, phones: phones_(props_().getProperties()), t: Date.now() };
  cache_().put('C', JSON.stringify(res), 5);
  return res;
}

function hide_(p) {
  var id = String(p.id || '');
  if (!/^[A-Za-z0-9._-]{1,24}\|[a-z0-9]{8,32}\|[a-z0-9]{1,12}$/.test(id)) return { ok: false, error: 'bad-answer' };
  if (p.hidden === false) props_().deleteProperty('h|' + id);
  else props_().setProperty('h|' + id, '1');
  var q = findQ_(questions_(), id.split('|')[0]);
  if (q) cache_().removeAll(['L|' + q.p + '|' + q.id, 'L|' + q.p + '|']);
  return { ok: true };
}

/** For Test the connection: the sheet, its questions and its answers. */
function check_() {
  var all = questions_(), ss = book_(), answers = 0;
  all.practicals.forEach(function (pr) {
    var sh = ss.getSheetByName('Answers ' + pr.id);
    if (sh) answers += Math.max(0, sh.getLastRow() - 1);
  });
  return {
    ok: true, version: VERSION, sheet: ss.getName(), url: ss.getUrl(),
    questions: all.questions.length, practicals: all.practicals.map(function (x) { return x.label; }),
    rows: answers, phones: phones_(props_().getProperties()),
  };
}

// ------------------------------------------------------------------------------- the sheet's menu

function onOpen() {
  SpreadsheetApp.getUi().createMenu('GM5 answers')
    .addItem('Set up, or change the presenter key…', 'menuSetUp')
    .addItem('Reload the questions', 'menuReload')
    .addItem('How many answers?', 'menuCounts')
    .addSeparator()
    .addItem('Delete the load test’s answers', 'menuDeleteTest')
    .addToUi();
}

function menuSetUp() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var q;
  try { q = readQuestions_(ss); } catch (err) { ui.alert(questionsProblem_(err)); return; }
  var r = ui.prompt('Presenter key',
    'Choose a passphrase of at least 6 characters. You type it once on the presenter’s page; students never see it.',
    ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var key = r.getResponseText().trim();
  if (key.length < 6) { ui.alert('Use at least 6 characters.'); return; }
  props_().setProperties({ PRESENTER_KEY: key, SHEET_ID: ss.getId() });
  clearCaches_();
  q.practicals.forEach(function (pr) { answerSheet_(ss, pr.id); });
  ui.alert('Ready: ' + q.questions.length + ' questions in ' + q.practicals.length + ' practicals, and a tab for the answers to each practical.'
    + skippedNote_(q) + '\n\nIf you haven’t yet, deploy the web app: Deploy > New deployment (see the README).');
}

function menuReload() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var q;
  try { q = readQuestions_(ss); } catch (err) { ui.alert(questionsProblem_(err)); return; }
  clearCaches_();
  q.practicals.forEach(function (pr) { answerSheet_(ss, pr.id); });
  ui.alert('Reloaded: ' + q.questions.length + ' questions in ' + q.practicals.length + ' practicals. Pages show them the next time they load.' + skippedNote_(q));
}

function menuCounts() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var q = readQuestions_(ss);
  var lines = q.practicals.map(function (pr) {
    var a = readAnswers_(ss, pr.id), n = 0, phones = {};
    for (var id in a) a[id].forEach(function (x) { n++; phones[x.voter] = true; });
    return pr.label + ': ' + n + ' answers from ' + Object.keys(phones).length + ' browsers';
  });
  SpreadsheetApp.getUi().alert(lines.join('\n') + '\n\n' + phones_(props_().getProperties()) + ' browsers have opened the students’ page.');
}

/** Deletes the rows that dev/load-test.mjs wrote (its phones' names start with "loadtest"). */
function menuDeleteTest() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), removed = 0;
  ss.getSheets().forEach(function (sh) {
    if (sh.getName().indexOf('Answers ') !== 0) return;
    var n = sh.getLastRow() - 1;
    if (n < 1) return;
    var rows = sh.getRange(2, 1, n, 4).getValues();
    var keep = rows.filter(function (r) { return !TEST_PHONES.test(String(r[2])); });
    if (keep.length === rows.length) return;
    removed += rows.length - keep.length;
    sh.getRange(2, 1, n, 4).clearContent();
    if (keep.length) {
      sh.getRange(2, 1, keep.length, 4).setValues(keep.map(function (r) { return [r[0], asText_(r[1]), asText_(r[2]), asText_(r[3])]; }));
    }
  });
  var p = props_(), all = p.getProperties();
  for (var k in all) if (k.lastIndexOf('j|', 0) === 0 && TEST_PHONES.test(k.slice(2))) p.deleteProperty(k);
  clearCaches_();
  SpreadsheetApp.getUi().alert('Deleted ' + removed + ' answers from the load test.');
}

function questionsProblem_(err) {
  var e = String((err && err.message) || err);
  var words = {
    'no-questions-tab': 'There is no Questions tab. Import GM5_vote_questions.xlsx into this sheet (see the README), or name the tab of questions "Questions".',
    'no-questions': 'The Questions tab has no questions.',
    'questions-tab-headings': 'The Questions tab needs at least the headings Practical, Question ID and Question in its first row.',
  };
  return words[e] || ('The questions could not be read: ' + e);
}

function skippedNote_(q) {
  return q.skipped.length ? '\n\nLeft out, because their ID is missing, repeated or has spaces, or they have no question: ' + q.skipped.join(', ') + '.' : '';
}

function clearCaches_() {
  var keys = ['cfg', 'C', 'Qn'];
  for (var i = 0; i < 12; i++) keys.push('Q' + i);
  cache_().removeAll(keys);
}

// ------------------------------------------------------------------------------- small helpers

/** A long text in the cache, in parts (Google keeps at most 100 KB in one entry). */
function putBig_(name, s) {
  var size = 25000, parts = {}, n = Math.max(1, Math.ceil(s.length / size));
  for (var i = 0; i < n; i++) parts[name + i] = s.slice(i * size, (i + 1) * size);
  parts[name + 'n'] = String(n);
  cache_().putAll(parts, LONG);
}

function getBig_(name) {
  var c = cache_(), n = parseInt(c.get(name + 'n'), 10);
  if (!n) return null;
  var keys = [];
  for (var i = 0; i < n; i++) keys.push(name + i);
  var got = c.getAll(keys), s = '';
  for (i = 0; i < n; i++) {
    if (got[keys[i]] == null) return null;
    s += got[keys[i]];
  }
  return s;
}

/** A short hash (FNV-1a), for versions and names. */
function hash_(s) {
  var h = 0x811c9dc5;
  s = String(s);
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}

function norm_(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }
function okVoter_(s) { return typeof s === 'string' && /^[a-z0-9]{8,32}$/.test(s); }
