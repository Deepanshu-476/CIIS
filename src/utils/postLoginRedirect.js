// A meeting link opened while logged out: remember it, and after login go straight to it.
const KEY = 'ciis:postLoginRedirect';
const MAX_AGE_MS = 60 * 60 * 1000;

export const isMeetingPath = (path = '') => /^\/ciisUser\/meet\/[a-z-]{6,20}\/?$/i.test(String(path).split('?')[0]);

export const rememberPostLoginRedirect = (path) => {
  if (!isMeetingPath(path)) return;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
    window.localStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
  } catch (_) { /* storage blocked: the person just lands on the dashboard */ }
};

export const takePostLoginRedirect = () => {
  try {
    const raw = window.sessionStorage.getItem(KEY) || window.localStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    window.localStorage.removeItem(KEY);
    const saved = raw ? JSON.parse(raw) : null;
    if (!saved?.path || Date.now() - Number(saved.at || 0) > MAX_AGE_MS) return '';
    return isMeetingPath(saved.path) ? saved.path : '';
  } catch (_) {
    return '';
  }
};
