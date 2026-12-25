// הפנייה לשרת האתר. שום מפתח אינו מגיע לדפדפן.
export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export async function call(path, { body, raw, query } = {}) {
  let r;
  for (let i = 0; ; i++) {
    try { r = await fetch(`api/${path}${query ? `?${new URLSearchParams(query)}` : ''}`, body === undefined ? {} : { method: 'POST', headers: { 'X-Books': '1' }, body: body instanceof Blob ? body : JSON.stringify(body) }); } catch { if (i < 2 && body === undefined) { await new Promise((ok) => setTimeout(ok, 900 * (i + 1))); continue; } throw new Error('אין חיבור לשרת'); }
    break;
  }
  if (!r.ok) throw new HttpError(r.status, (await r.json().catch(() => ({}))).error || 'השרת לא ענה. נסה שוב בעוד דקה');
  return raw ? r : r.json();
}
const unzip = async (path) => new Response((await call(`file/${path}`, { raw: true })).body.pipeThrough(new DecompressionStream('gzip')));
export const gz = async (path) => (await unzip(path)).json();
export const gzText = async (path) => (await unzip(path)).text();
// שאלה לגמיני: שלבי הביניים מגיעים תוך כדי
export async function askBot(body, onStep) {
  const r = await call('ask', { body, raw: true });
  if ((r.headers.get('content-type') || '').startsWith('application/json')) return r.json();
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
  for (;;) {
    const { value, done } = await reader.read(); rest += value || ''; const rows = rest.split('\n'); rest = rows.pop();
    for (const row of rows.filter(Boolean)) { const m = JSON.parse(row); if (m.step) onStep(m.step); else if (m.error) throw new Error(m.error); else if (m.turn) return m; }
    if (done) throw new Error('החיבור נקטע. נסה שוב');
  }
}
export async function upload(file, info, progress) {
  const start = await call('upload', { body: { ...info, size: file.size } }); if (!start.upload) return start;
  const part = 8 * 1024 * 1024;
  for (let n = 0; n * part < file.size; n++) { progress(n * part / file.size); await call('part', { body: file.slice(n * part, (n + 1) * part), query: { upload: start.upload, n } }); }
  return call('finish', { body: { upload: start.upload } });
}
// ספר מהיברובוקס נפתח ישר, בלי שייכנס למאגר
export const hebrewBook = async (n) => ({ ...(await call(`file/hb/${n}/info`)), dir: `hb/${n}` });
// ספר סרוק נקרא בחלקים קטנים, ורק החלקים של הדפים שמוצגים יורדים
export function bookParts(web) {
  const size = Number(web.size), part = Number(web.part), kept = new Map();
  const get = (i) => {
    let p = kept.get(i);
    if (p) kept.delete(i); else { p = call(`file/${web.dir || `book/${web.id}`}/${i}`, { raw: true }).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b)); p.catch(() => kept.delete(i)); }
    kept.set(i, p); if (kept.size > 40) kept.delete(kept.keys().next().value); return p;
  };
  return { size, count: Math.ceil(size / part), get, async range(from, to) {
    const first = Math.floor(from / part), list = []; for (let i = first; i * part < to; i++) list.push(get(i));
    const all = await Promise.all(list), out = new Uint8Array(to - from); let at = first * part;
    for (const a of all) { const s = Math.max(from, at), e = Math.min(to, at + a.length); if (e > s) out.set(a.subarray(s - at, e - at), s - from); at += a.length; } return out;
  } };
}
