// Runs apps-script/Code.gs outside Google: in the browser (demo mode, one browser, its tabs
// sharing localStorage) and in Node (dev/server.mjs, for testing). The same code as the real
// server answers, with Google's services replaced by small stand-ins.

/** Script Properties kept in a Map, or in localStorage under a prefix. */
export function memoryProps(map = new Map()) {
  return {
    getProperty: (k) => (map.has(k) ? map.get(k) : null),
    setProperty(k, v) { map.set(k, String(v)); return this; },
    setProperties(obj) { for (const [k, v] of Object.entries(obj)) map.set(k, String(v)); return this; },
    deleteProperty(k) { map.delete(k); return this; },
    getProperties: () => Object.fromEntries(map),
  };
}

export function storageProps(storage, prefix = 'gas:p:') {
  return {
    getProperty: (k) => storage.getItem(prefix + k),
    setProperty(k, v) { storage.setItem(prefix + k, String(v)); return this; },
    setProperties(obj) { for (const [k, v] of Object.entries(obj)) storage.setItem(prefix + k, String(v)); return this; },
    deleteProperty(k) { storage.removeItem(prefix + k); return this; },
    getProperties() {
      const out = {};
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && k.startsWith(prefix)) out[k.slice(prefix.length)] = storage.getItem(k);
      }
      return out;
    },
  };
}

/** The Script Cache: values that expire. */
function cacheOver({ read, write, drop }, now = () => Date.now()) {
  const cache = {
    get(k) {
      const e = read(k);
      if (!e) return null;
      if (e.exp < now()) { drop(k); return null; }
      return e.v;
    },
    put(k, v, ttl = 600) { write(k, { v: String(v), exp: now() + ttl * 1000 }); },
    remove(k) { drop(k); },
    putAll(obj, ttl) { for (const [k, v] of Object.entries(obj)) cache.put(k, v, ttl); },
    getAll(keys) {
      const out = {};
      for (const k of keys) { const v = cache.get(k); if (v !== null) out[k] = v; }
      return out;
    },
    removeAll(keys) { for (const k of keys) drop(k); },
  };
  return cache;
}

export function memoryCache(map = new Map(), now = () => Date.now()) {
  return cacheOver({ read: (k) => map.get(k), write: (k, e) => map.set(k, e), drop: (k) => map.delete(k) }, now);
}

export function storageCache(storage, prefix = 'gas:c:') {
  return cacheOver({
    read: (k) => { try { return JSON.parse(storage.getItem(prefix + k)); } catch { return null; } },
    write: (k, e) => storage.setItem(prefix + k, JSON.stringify(e)),
    drop: (k) => storage.removeItem(prefix + k),
  });
}

// ---------------------------------------------------------------- a spreadsheet

/**
 * Typing into a cell, as Google Sheets reads it: a leading ' keeps the rest as text, a number
 * becomes a number, anything else stays text. (Formulas aren't run here.)
 */
export function asTyped(v) {
  if (v instanceof Date || typeof v === 'number' || typeof v === 'boolean') return v;
  const s = v == null ? '' : String(v);
  if (s.startsWith("'")) return s.slice(1);
  if (/^-?\d+(\.\d+)?$/.test(s.trim())) return Number(s);
  return s;
}

/** Sheets whose rows live in a Map (Node) or in localStorage (demo mode, shared by the tabs). */
export function memoryBook(map = new Map()) {
  return { names: () => [...map.keys()], load: (n) => map.get(n) || null, save: (n, rows) => map.set(n, rows) };
}

export function storageBook(storage, prefix = 'gas:s:') {
  const enc = (rows) => JSON.stringify(rows.map((r) => r.map((v) => (v instanceof Date ? { d: v.getTime() } : v))));
  const dec = (s) => JSON.parse(s).map((r) => r.map((v) => (v && typeof v === 'object' && 'd' in v ? new Date(v.d) : v)));
  return {
    names() {
      const out = [];
      for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && k.startsWith(prefix)) out.push(k.slice(prefix.length)); }
      return out.sort((a, b) => (a === 'Questions' ? -1 : b === 'Questions' ? 1 : a.localeCompare(b)));
    },
    load: (n) => { const s = storage.getItem(prefix + n); return s ? dec(s) : null; },
    save: (n, rows) => storage.setItem(prefix + n, enc(rows)),
  };
}

/**
 * A spreadsheet over one of those books, with the methods Code.gs uses. getActiveSpreadsheet()
 * gives null, as it does in a real web app, unless menu is true (the sheet's own menu).
 */
export function spreadsheetApp(book, { id = 'demo', name = 'GM5 answers (demo)', url = 'about:blank#demo-spreadsheet', menu = false } = {}) {
  const width = (rows) => rows.reduce((w, r) => Math.max(w, r.length), 0);
  const sheet = (n) => {
    const rows = () => book.load(n) || [];
    const range = (r, c, nr, nc) => ({
      getValues() {
        const all = rows();
        const out = [];
        for (let i = 0; i < nr; i++) {
          const row = all[r - 1 + i] || [];
          const vals = [];
          for (let j = 0; j < nc; j++) vals.push(row[c - 1 + j] === undefined ? '' : row[c - 1 + j]);
          out.push(vals);
        }
        return out;
      },
      setValues(vals) {
        const all = rows();
        vals.forEach((vrow, i) => {
          const row = all[r - 1 + i] || (all[r - 1 + i] = []);
          vrow.forEach((v, j) => { row[c - 1 + j] = asTyped(v); });
        });
        for (let i = 0; i < all.length; i++) if (!all[i]) all[i] = [];
        book.save(n, all);
        return this;
      },
      clearContent() {
        const all = rows();
        for (let i = 0; i < nr; i++) {
          const row = all[r - 1 + i];
          if (row) for (let j = 0; j < nc; j++) row[c - 1 + j] = '';
        }
        // the empty rows at the end go, as in Sheets' last row
        while (all.length && all[all.length - 1].every((v) => v === '' || v == null)) all.pop();
        book.save(n, all);
        return this;
      },
      setFontWeight() { return this; },
    });
    return {
      getName: () => n,
      getLastRow: () => rows().length,
      getLastColumn: () => width(rows()),
      getDataRange() { const all = rows(); return range(1, 1, Math.max(1, all.length), Math.max(1, width(all))); },
      getRange: (r, c, nr = 1, nc = 1) => range(r, c, nr, nc),
      appendRow(vals) { const all = rows(); all.push(vals.map(asTyped)); book.save(n, all); return this; },
      setFrozenRows() { return this; },
    };
  };
  const ss = {
    getSheetByName: (n) => (book.load(n) ? sheet(n) : null),
    getSheets: () => book.names().map(sheet),
    insertSheet(n) {
      if (book.load(n)) throw new Error(`A sheet with the name "${n}" already exists.`);
      book.save(n, []);
      return sheet(n);
    },
    getName: () => name,
    getUrl: () => url,
    getId: () => id,
  };
  return {
    ss,
    app: {
      getActiveSpreadsheet: () => (menu ? ss : null),
      openById: (x) => { if (x !== id) throw new Error(`No spreadsheet with ID ${x}`); return ss; },
      getUi: () => { throw new Error('No spreadsheet menu here'); },
    },
  };
}

/** Loads Code.gs and returns { doGet, doPost, call, ...the script's own functions }. */
export function loadAppsScript(source, { props, cache, spreadsheet }) {
  const ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput(s) {
      return { content: s, setMimeType() { return this; }, getContent() { return this.content; } };
    },
  };
  const services = {
    ContentService,
    PropertiesService: { getScriptProperties: () => props },
    CacheService: { getScriptCache: () => cache },
    SpreadsheetApp: spreadsheet,
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
  };
  const names = Object.keys(services);
  // eslint-disable-next-line no-new-func
  const make = new Function(...names, `${source}\nreturn { doGet: doGet, doPost: doPost, readQuestions_: readQuestions_, clearCaches_: clearCaches_ };`);
  const gs = make(...names.map((n) => services[n]));
  gs.call = (params, post) => {
    const out = post
      ? gs.doPost({ postData: { contents: JSON.stringify(params), type: 'text/plain' }, parameter: {} })
      : gs.doGet({ parameter: params });
    return JSON.parse(out.getContent());
  };
  return gs;
}

// ---------------------------------------------------------------- CSV, for the questions

/** Rows of a CSV file (RFC 4180: quoted fields may hold commas, quotes and new lines). */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}

/** A Questions tab from a CSV file, every cell kept as text (as an import into Google Sheets does with ' ). */
export function questionsRows(csvText) {
  return parseCsv(csvText).map((r) => r.map((v) => String(v)));
}
