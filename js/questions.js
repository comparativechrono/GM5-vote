// What both pages need to know about the questions and their answers.

/** The answer boxes of the practicals' books, as boxes on the page. */
export const BOX = {
  short: { rows: 2, placeholder: 'A short answer', enterSends: true, list: true },
  command: { rows: 2, placeholder: 'The command', mono: true, enterSends: true, list: true },
  code: { rows: 9, placeholder: 'Your code', mono: true },
  paragraph: { rows: 6, placeholder: 'A few sentences' },
};

export const practicalName = (p) => (p ? p.label : '');

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** The date in a day such as "Monday 30 November 2026", or null. */
export function parseDay(s) {
  const m = String(s || '').match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const month = MONTHS.findIndex((x) => x.startsWith(m[2].toLowerCase().slice(0, 3)));
  return month < 0 ? null : new Date(Number(m[3]), month, Number(m[1]));
}

/** The index of the first practical on the same day as date, or -1. */
export function dayIndex(practicals, date) {
  return practicals.findIndex((p) => {
    const d = parseDay(p.day);
    return d && d.toDateString() === date.toDateString();
  });
}

/**
 * An answer as it is compared with others: case, spaces, a full stop at the end and the
 * commas in a number don't count, so "12,345" and "12345." are the same answer.
 */
export const normal = (text) => String(text).toLowerCase()
  .replace(/(\d)[,\u2009\u202F](?=\d{3}(?!\d))/g, '$1')
  .replace(/\s+/g, ' ').replace(/[.;,!]+$/, '').trim();

/**
 * Answers that say the same thing, together: [{ text, n, ids, t, hidden }], the most common
 * first, then the earliest. Hidden answers are left out unless withHidden.
 */
export function groupAnswers(answers, { withHidden = false } = {}) {
  const groups = new Map();
  for (const a of answers) {
    if (a.hidden && !withHidden) continue;
    const k = normal(a.text);
    let g = groups.get(k);
    if (!g) { g = { key: k, text: a.text, n: 0, ids: [], answers: [], t: a.t, hidden: true }; groups.set(k, g); }
    g.n++;
    g.ids.push(a.id);
    g.answers.push(a);
    g.hidden = g.hidden && !!a.hidden;
  }
  return [...groups.values()].sort((x, y) => y.n - x.n || x.t - y.t);
}
