// הגישה למאגר הספרים הפרטי. המפתח נמצא רק בשרת ולעולם אינו נשלח לדפדפן.
const REPO = process.env.BOOKS_REPO || 'danif6170-cell/otzaria-books';
const API = (process.env.GITHUB_API || 'https://api.github.com') + `/repos/${REPO}`;
const KEY = (process.env.BOOKS_KEY || '').trim();
import * as disk from './disk.js'; // המהדורה שעל ההארד דיסק קוראת הכול מהכונן
const LOCAL = !!process.env.BOOKS_DIR;
export class GitError extends Error { constructor(status) { super(status === 401 ? 'מפתח המאגר אינו פעיל' : status === 404 ? 'לא נמצא' : status === 501 ? 'הפעולה הזאת נעשית באתר, ולא במהדורה שעל ההארד דיסק' : `גיטהאב ענה בשגיאה ${status}`); this.status = status; } }
export async function gh(path, { method = 'GET', body, raw } = {}) {
  if (LOCAL) throw new GitError(method === 'GET' ? 404 : 501);
  for (let i = 0; ; i++) {
    let r;
    try {
      r = await fetch(API + path, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(90000),
        headers: { Authorization: `Bearer ${KEY}`, 'User-Agent': 'books-site', Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' } });
    } catch (e) { if (i < 2) { await new Promise((ok) => setTimeout(ok, 600 * 2 ** i)); continue; } throw new Error('אין תשובה מגיטהאב'); }
    if (r.ok) return r;
    await r.body?.cancel();
    if (r.status >= 500 && i < 2) continue;
    throw new GitError(r.status);
  }
}
export const file = async (ref, path) => LOCAL ? disk.file(ref, path) : Buffer.from(await (await gh(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`, { raw: true })).arrayBuffer());
export async function put(ref, path, text, message) {
  if (LOCAL) return disk.put(ref, path, text);
  for (let i = 0; ; i++) {
    let sha;
    try { sha = (await (await gh(`/contents/${path}?ref=${ref}`)).json()).sha; } catch (e) { if (e.status !== 404) throw e; }
    try { await gh(`/contents/${path}`, { method: 'PUT', body: { message, branch: ref, sha, content: Buffer.from(text).toString('base64') } }); return; }
    catch (e) { if (![409, 422].includes(e.status) || i > 4) throw e; await new Promise((ok) => setTimeout(ok, 600 * (i + 1))); }
  }
}
export async function remove(ref, path) { const sha = (await (await gh(`/contents/${path}?ref=${ref}`)).json()).sha; await gh(`/contents/${path}`, { method: 'DELETE', body: { message: 'הודעה נסגרה', branch: ref, sha } }); }
// זיכרון קטן, לפי נפח, למה שנקרא שוב ושוב
export function cache(max) {
  const kept = new Map(); let size = 0;
  return (key, load) => {
    const hit = kept.get(key); if (hit) { kept.delete(key); kept.set(key, hit); return hit.value; }
    const item = { value: null, size: 0 }; item.value = load().then((v) => { item.size = v.length || 0; size += item.size; for (const [k, o] of kept) { if (size <= max || o === item) break; kept.delete(k); size -= o.size; } return v; });
    kept.set(key, item); item.value.catch(() => kept.delete(key)); return item.value;
  };
}

// קריאת קטעים מתוך קובץ גדול שבגרסה. הכתובת הזמנית של גיטהאב נשמרת לכמה דקות
const urls = new Map();
export async function assets(tag) { if (LOCAL) return disk.assets(tag); const out = [], r = await (await gh(`/releases/tags/${tag}`)).json(); for (let p = 1; ; p++) { const l = await (await gh(`/releases/${r.id}/assets?per_page=100&page=${p}`)).json(); out.push(...l); if (l.length < 100) return new Map(out.filter((a) => a.state !== 'starter').map((a) => [a.name, { id: a.id, size: a.size }])); } }
async function link(id, fresh) {
  const old = urls.get(id); if (old && !fresh && Date.now() < old.until) return old.url;
  const url = (async () => { const r = await fetch(`${API}/releases/assets/${id}`, { redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${KEY}`, 'User-Agent': 'books-site', Accept: 'application/octet-stream' } }); await r.body?.cancel(); if (!r.headers.get('location')) throw new GitError(r.status); return r.headers.get('location'); })();
  urls.set(id, { url, until: Date.now() + 24e4 }); url.catch(() => urls.delete(id)); return url;
}
export async function range(id, from, length) {
  if (LOCAL) return disk.range(id, from, length);
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(await link(id, i > 0), { signal: AbortSignal.timeout(30000), headers: { Range: `bytes=${from}-${from + length - 1}` } }); if (r.status !== 206) { await r.body?.cancel(); throw new GitError(r.status); }
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { if (i >= 2) throw e; await new Promise((ok) => setTimeout(ok, 400 * (i + 1))); }
  }
}
