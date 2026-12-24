// הגישה למאגר הפרטי בגיטהאב. המפתח נפתח בסיסמה בתוך הדפדפן ואינו נשלח אלא לגיטהאב.
export const REPO = 'danif6170-cell/otzaria-books';
const API = `https://api.github.com/repos/${REPO}`;
let token = '';
export const setToken = (t) => { token = t; };
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

export async function unlock(box, password) {
  const salt = bytes(box.salt);
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const all = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: box.rounds }, base, 512));
  const mac = await crypto.subtle.importKey('raw', all.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const enc = await crypto.subtle.importKey('raw', all.slice(0, 32), 'AES-CBC', false, ['decrypt']);
  for (const u of box.users) {
    const iv = bytes(u.iv), data = bytes(u.data);
    if (!await crypto.subtle.verify('HMAC', mac, bytes(u.mac), join(salt, iv, data))) continue;
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, enc, data)));
  }
  return null;
}
export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export async function call(path, { method = 'GET', body, accept = 'application/vnd.github+json', signal } = {}) {
  for (let attempt = 0; ; attempt++) {
    let r;
    try {
      r = await fetch(path.startsWith('http') ? path : API + path, {
        method, signal, cache: method === 'GET' && accept.includes('raw') && !path.includes('ref=main') ? 'default' : 'no-store',
        headers: { Authorization: `Bearer ${token}`, Accept: accept, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      if (signal?.aborted || attempt >= 3) throw signal?.aborted ? e : new Error('אין חיבור לאינטרנט');
      await new Promise((ok) => setTimeout(ok, 800 * 2 ** attempt)); continue;
    }
    if (r.ok) return r;
    if (r.status >= 500 && attempt < 3) { await new Promise((ok) => setTimeout(ok, 800 * 2 ** attempt)); continue; }
    if (r.status === 401) throw new HttpError(401, 'המפתח של המאגר אינו פעיל יותר');
    if (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0') throw new HttpError(403, 'הגעת למכסה השעתית של גיטהאב. נסה שוב בעוד שעה');
    throw new HttpError(r.status, `גיטהאב ענה בשגיאה ${r.status}`);
  }
}
export const raw = (path, ref = 'main', signal) => call(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`, { accept: 'application/vnd.github.raw+json', signal });
export async function gunzip(r) { return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))); }
export const gz = async (path, ref) => (await gunzip(await raw(path, ref))).json();
export const gzText = async (path, ref) => (await gunzip(await raw(path, ref))).text();
export async function table(name) {
  let text;
  try { text = await (await raw(name)).text(); } catch (e) { if (e.status === 404) return []; throw e; }
  const [head, ...rows] = text.replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
  return head ? rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || '']))) : [];
}
export const b64 = (buffer) => new Promise((ok, bad) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1] || ''); f.onerror = () => bad(f.error); f.readAsDataURL(new Blob([buffer])); });

// בקשות: קובץ קטן במאגר, ופעולה בגיטהאב מבצעת אותו. דבר אינו יורד למחשב.
export async function request(q) {
  const name = `requests/${Date.now()}-${q.id}.json`;
  const content = await b64(new TextEncoder().encode(JSON.stringify(q)));
  for (let i = 0; ; i++) {
    try { await call(`/contents/${name}`, { method: 'PUT', body: { message: `בקשה מהאתר: ${q.title || q.id}`, content } }); return name; }
    catch (e) { if (e.status !== 409 || i > 4) throw e; await new Promise((ok) => setTimeout(ok, 700 * (i + 1))); }
  }
}
export async function requests() {
  let list;
  try { list = await (await call('/contents/requests?ref=main')).json(); } catch (e) { if (e.status === 404) return []; throw e; }
  return Promise.all(list.filter((f) => f.name.endsWith('.json')).map(async (f) => ({ ...(await (await raw(f.path)).json().catch(() => ({}))), file: f.path, sha: f.sha })));
}
export const dismiss = (q) => call(`/contents/${q.file}`, { method: 'DELETE', body: { message: 'הודעה נסגרה', sha: q.sha } });
export async function upload(file, id, progress) {
  const part = 10 * 1024 * 1024, tree = [];
  for (let i = 0, at = 0; at < file.size || i === 0; i++, at += part) {
    progress(at / file.size);
    const blob = await (await call('/git/blobs', { method: 'POST', body: { encoding: 'base64', content: await b64(await file.slice(at, at + part).arrayBuffer()) } })).json();
    tree.push({ path: `p/${i}`, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const t = await (await call('/git/trees', { method: 'POST', body: { tree } })).json();
  const c = await (await call('/git/commits', { method: 'POST', body: { message: 'ספר שהועלה', tree: t.sha } })).json();
  await call('/git/refs', { method: 'POST', body: { ref: `refs/heads/${id}`, sha: c.sha } });
  progress(1);
}
// ספר סרוק נקרא בחלקים קטנים, ורק החלקים של הדפים שמוצגים יורדים
export function bookParts(web) {
  const size = Number(web.size), part = Number(web.part), kept = new Map();
  const get = (i) => {
    let p = kept.get(i);
    if (p) { kept.delete(i); } else { p = raw(`p/${i}`, `web-${web.id}`).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b)); p.catch(() => kept.delete(i)); }
    kept.set(i, p);
    if (kept.size > 40) kept.delete(kept.keys().next().value);
    return p;
  };
  return {
    size, count: Math.ceil(size / part), get,
    async range(from, to) {
      const list = [];
      for (let i = Math.floor(from / part); i * part < to; i++) list.push(get(i));
      const all = join(...await Promise.all(list)), start = Math.floor(from / part) * part;
      return all.slice(from - start, to - start);
    },
  };
}
