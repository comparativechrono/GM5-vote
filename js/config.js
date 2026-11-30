// Settings for both pages. After deploying the Apps Script web app (see the README), paste its
// address into backendUrl and push: students' pages then reach it with no setup.

export const CONFIG = {
  // The web app's address, ending in /exec. Leave it empty for demo mode, where answers stay
  // in one browser: open the presenter page and a few student tabs side by side to try it.
  backendUrl: 'https://script.google.com/macros/s/AKfycbwIG4LNlFM-CKOcVHdYWxVRsD6bYWlHoZS5Kd6h6JLo72aoYpdKDMcE9xe_6wueeeMi/exec',

  // The address the QR code shows. Empty: the students' page next to the presenter page.
  joinUrl: '',

  // How often the presenter's page asks for the answers, in ms. Students' pages don't ask:
  // they load the questions once and send each answer when it is written.
  pollPresenterMs: 3000,
};

const query = new URLSearchParams(window.location.search);

/** The backend address: ?api=... on the page's address wins, then config.js. ?demo forces demo mode. */
export function backendUrl(override) {
  if (query.has('demo')) return '';
  const fromQuery = query.get('api');
  if (fromQuery) return fromQuery;
  if (override !== undefined && override !== null && override !== '') return override;
  return CONFIG.backendUrl;
}

/** The students' page's address, for the QR code: at a practical (#P2) if one is given. */
export function joinUrl(api, practical) {
  const base = CONFIG.joinUrl || new URL('./', window.location.href).href;
  const u = new URL(base);
  // Point students at the same backend when the presenter uses one that config.js doesn't name.
  if (api && api !== CONFIG.backendUrl) u.searchParams.set('api', api);
  if (query.has('demo')) u.searchParams.set('demo', '');
  if (practical) u.hash = practical;
  return u.href;
}

/** The address without https:// and a trailing slash, for people to read and type. */
export const shortUrl = (href) => href.replace(/^https?:\/\//, '').replace(/[?#].*$/, '').replace(/\/$/, '');

/**
 * Presenter settings remembered in this browser: { url, key }. An address saved before
 * config.js changed gives way to the new config.js; the key is kept.
 */
const KEY = 'gm5v:presenter';
export function loadPresenter() {
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  if (s.configUrl !== CONFIG.backendUrl) delete s.url;
  return s;
}
export function savePresenter(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...s, configUrl: CONFIG.backendUrl }));
  } catch { /* private window: settings last this visit */ }
}
