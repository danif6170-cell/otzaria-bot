// אתר הספרים. אורח קורא ומחפש; כל פעולה אחרת שלו מחכה לאישור המנהל, ומתבצעת פעם אחת בלבד.
import http from 'node:http';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { cache, file, gh, put, remove } from './github.js';
import { gematria, library, packed, plain, search, spellings, value, where, line } from './library.js';
import * as bot from './bot.js';
import * as hebrew from './hebrew.js';

const PASSWORD = (process.env.ADMIN_PASSWORD || '').trim(), DAY = 864e5;
if (PASSWORD.length < 10 || !process.env.BOOKS_KEY) { console.error('חסרים משתנים: ADMIN_PASSWORD (לפחות 10 תווים) ו-BOOKS_KEY'); process.exit(1); }
const SECRET = scryptSync(PASSWORD, `books|${process.env.BOOKS_KEY}`, 32); // החלפת סיסמה מנתקת את כולם
const SITE = fileURLToPath(new URL('../site/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
class Refuse extends Error { constructor(status, message) { super(message); this.status = status; } }
const equal = (a, b) => { const h = (x) => createHmac('sha256', SECRET).update(x).digest(); return timingSafeEqual(h(a), h(b)); };

// ---------- מי נכנס ----------
const sign = (v) => createHmac('sha256', SECRET).update(v).digest('base64url');
const pack = (o) => { const v = Buffer.from(JSON.stringify(o)).toString('base64url'); return `${v}.${sign(v)}`; };
function who(req) {
  const c = /(?:^|; )s=([\w-]+)\.([\w-]+)/.exec(req.headers.cookie || ''); if (!c || !equal(c[2], sign(c[1]))) return null;
  const o = JSON.parse(Buffer.from(c[1], 'base64url')); return o.exp > Date.now() ? o : null;
}
const cookie = (req, o) => `s=${o ? pack(o) : ''}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${o ? Math.floor((o.exp - Date.now()) / 1000) : 0}${(req.headers['x-forwarded-proto'] || '') === 'https' ? '; Secure' : ''}`;
const ip = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
const counts = new Map();
function limit(key, max, ms, add = 1) { const now = Date.now(); let c = counts.get(key); if (!c || c.until < now) counts.set(key, c = { n: 0, until: now + ms }); if (c.n + add > max) return false; c.n += add; return true; }
setInterval(() => { for (const [k, c] of counts) if (c.until < Date.now()) counts.delete(k); }, 6e5).unref();

// ---------- בקשות ואישורים, נשמרים במאגר ----------
let state, saving = Promise.resolve();
const loaded = (async () => { try { state = JSON.parse(await file('site', 'state.json')); } catch (e) { if (e.status !== 404) throw e; state = {}; } state = { open: [], asks: [], grants: {}, ...state }; })();
loaded.catch((e) => { console.error('state', e.message); process.exit(1); });
function save() { const t = JSON.stringify(state); saving = saving.catch(() => {}).then(() => put('site', 'state.json', t, 'מצב האתר')); return saving; }
const clean = (t, n) => String(t ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
function edit(q) { // רק השדות המוכרים עוברים הלאה
  const id = clean(q.id, 60); if (!/^[a-z]{2,6}-[0-9a-z]{1,40}$/.test(id) || !['add', 'ocr', 'remove'].includes(q.action)) throw new Refuse(400, 'בקשה לא תקינה');
  return { action: q.action, id, title: clean(q.title, 200), author: clean(q.author, 150), topic: clean(q.topic, 60), pages: clean(q.pages, 10), ocr: !!q.ocr, ...(q.branch ? { branch: clean(q.branch, 60), ext: clean(q.ext, 6) } : {}) };
}
const perform = (q) => put('main', `requests/${Date.now()}-${q.id}.json`, JSON.stringify(q), `בקשה מהאתר: ${q.title || q.id}`);
function granted(guest, kind) { const g = state.grants[guest]?.[kind]; return g && g.until > Date.now() && g.uses > 0 ? g : null; }

// ---------- הספרים ----------
const parts = cache(80e6); let tables, tablesAt = 0;
async function lists() {
  if (tables && Date.now() - tablesAt < 10000) return tables;
  const read = async (n) => { let t; try { t = (await file('main', n)).toString('utf8'); } catch (e) { if (e.status === 404) return []; throw e; } const [h, ...r] = t.replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t')); return h ? r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i] || '']))) : []; };
  tablesAt = Date.now(); const [books, web] = await Promise.all([read('books.tsv'), read('web.tsv')]); return tables = { books, web };
}
let catalogText;
async function catalog(id) {
  if (!/^hb-\d+$/.test(id)) return null; catalogText ||= `\n${gunzipSync(await packed('catalog', 'hebrewbooks.gz')).toString('utf8')}`;
  const at = catalogText.indexOf(`\n${id.slice(3)}\t`); if (at < 0) return null; const [, title, by, , , pages, tags] = catalogText.slice(at + 1, catalogText.indexOf('\n', at + 1) >>> 0).split('\t');
  const p = (by || '').split(' - ').filter((x) => x && !/^[\d\s?-]+$/.test(x)); return { title, author: p.length >= 2 ? `${p[1].trim()} ${p[0].trim()}` : p.join('').trim(), topic: (tags || '').split(',')[0], pages: pages || '' };
}
let guestLibrary;
async function send(res, req, data, type, age = 0) { res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': age ? `private, max-age=${age}` : 'no-store' }); res.end(data); }
async function body(req, max) { const l = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw new Refuse(413, 'הקובץ גדול מדי'); l.push(c); } return Buffer.concat(l); }

let personal = null;
const uploads = new Map();
const api = {
  async 'GET me'(u) { return { role: u?.r || null, name: u?.name || '', gemini: bot.free() || bot.paid(), paid: bot.paid(), waiting: u?.r === 'admin' ? state.asks.filter((a) => a.status === 'wait').length : 0 }; },
  async 'POST login'(u, q, { req, res }) {
    if (!limit(`in:${ip(req)}`, 6, 9e5) || !limit('in', 300, DAY)) throw new Refuse(429, 'יותר מדי ניסיונות. נסה שוב בעוד רבע שעה');
    if (!equal(String(q.password || '').trim(), PASSWORD)) throw new Refuse(403, 'הסיסמה שגויה');
    counts.delete(`in:${ip(req)}`); res.setHeader('Set-Cookie', cookie(req, { r: 'admin', id: 'admin', name: 'מנהל', exp: Date.now() + (q.remember ? 60 * DAY : DAY / 2) })); return { role: 'admin' };
  },
  async 'POST guest'(u, q, { req, res }) {
    if (!limit(`guest:${ip(req)}`, 10, DAY)) throw new Refuse(429, 'יותר מדי כניסות היום');
    res.setHeader('Set-Cookie', cookie(req, { r: 'guest', id: randomBytes(9).toString('base64url'), name: clean(q.name, 40) || 'אורח', exp: Date.now() + 30 * DAY })); return { role: 'guest' };
  },
  async 'POST logout'(u, q, { req, res }) { res.setHeader('Set-Cookie', cookie(req, null)); return {}; },
  async 'GET mine'(u) {
    const { books, web } = await lists(), admin = u.r === 'admin', ok = new Set(state.open);
    const asked = admin ? await waiting() : [];
    return { books: books.filter((b) => admin || ok.has(b.id)).map(({ id, title, author, topic, pages, size, path }) => ({ id, title, author, topic, pages, size, path, ...(admin ? { open: ok.has(id) } : {}) })), web: web.filter((w) => admin || ok.has(w.id)), asked };
  },
  // q: מילים. קו נטוי בין מילים הוא "או". x: בלי אותיות שימוש, s: מלא וחסר, n: מילים לשלילה, d: מרחק מרבי, o: לפי הסדר
  async 'GET search'(u, q) {
    const word = (w) => plain(w).replace(/[^א-ת]/g, ''), groups = String(q.get('q') || '').slice(0, 300).replace(/\s*\/\s*/g, '/').split(/\s+/).map((g) => g.split('/').flatMap((w) => plain(w).split(' ')).map(word).filter((w) => w.length > 1).slice(0, 6)).filter((g) => g.length).slice(0, 8);
    if (!groups.length) return { total: 0, hits: [], books: [] };
    const full = q.get('s') === '1' ? groups.map((g) => [...new Set(g.flatMap(spellings))].slice(0, 24)) : groups, id = Number(q.get('book')) || 0, cat = q.get('cat') ? Number(q.get('cat')) : null, near = q.get('d') === null || q.get('d') === '' ? null : Math.max(0, Math.min(50, Number(q.get('d')) || 0)), from = Math.max(0, Math.min(400, Number(q.get('from')) || 0));
    let inside = null; if (cat != null) { inside = new Set([cat]); const { cats } = await library(); for (let more = true; more;) { more = false; for (const [c, p] of cats) if (inside.has(p) && !inside.has(c)) { inside.add(c); more = true; } } }
    const r = await search(full, { limit: 40, from, near, order: q.get('o') === '1', alone: q.get('x') === '1', not: String(q.get('n') || '').split(/\s+/).map(word).filter((w) => w.length > 1).slice(0, 5), sort: q.get('sort') === 'order' ? 'order' : 'rank', per: id ? 1e9 : 6, count: true, key: JSON.stringify([u.r, full, id, cat, q.get('x'), q.get('n')]), allow: (b) => !(u.r !== 'admin' && b.lock) && (!id || b.id === id) && (!inside || inside.has(b.cat)) });
    return { total: r.total, checked: r.checked, common: r.common, more: r.more, books: r.books.map(([b, n]) => [`t-${b}`, n]), hits: await Promise.all(r.hits.map(async ({ book, index }) => ({ id: `t-${book.id}`, line: index, at: await where(book, index), text: plainText(await line(book.id, index), full) }))) };
  },
  async 'GET gematria'(u, q) {
    const t = String(q.get('q') || '').slice(0, 200), sum = /^\s*\d+\s*$/.test(t) ? Number(t) : value(t); if (!limit(`gem:${u.id}`, 60, 36e5)) throw new Refuse(429, 'יותר מדי חישובים. נסה שוב בעוד שעה');
    const r = sum <= 20000 ? await gematria(sum) : { total: 0, hits: [] }, { byId } = await library();
    return { sum, total: r.total, hits: await Promise.all(r.hits.map(async ([id, n, text]) => ({ id: `t-${id}`, line: n, text, at: await where(byId.get(id), n) }))) };
  },
  // הסימניות, ההערות וההגדרות של המנהל, כדי שיהיו בכל מחשב
  async 'GET personal'(u) { admin(u); if (!personal) { try { personal = JSON.parse(await file('site', 'personal.json')); } catch (e) { if (e.status !== 404) throw e; personal = {}; } } return personal; },
  async 'POST personal'(u, q) {
    admin(u); await api['GET personal'](u); if (!q || typeof q !== 'object') throw new Refuse(400, 'בקשה לא תקינה');
    for (const [k, v] of Object.entries(q)) if (/^[a-z]{1,20}$/.test(k) && Array.isArray(v) && v.length === 2 && Number(v[1]) > (personal[k]?.[1] || 0)) personal[k] = [v[0], Number(v[1])];
    const t = JSON.stringify(personal); if (t.length > 3e6) throw new Refuse(413, 'יותר מדי הערות וסימניות'); await put('site', 'personal.json', t, 'הערות וסימניות'); return {};
  },
  // בקשה של אורח, או פעולה מיידית של המנהל
  async 'POST do'(u, q) {
    const e = edit(q); if (e.branch) throw new Refuse(400, 'בקשה לא תקינה');
    if (u.r === 'admin') { await perform(e); return { done: true }; }
    // המנהל רואה את הפרטים האמיתיים של הספר, ולא את מה שכתב המבקש
    const real = (await lists()).books.find((b) => b.id === e.id) || await catalog(e.id); if (!real) throw new Refuse(404, 'הספר לא נמצא');
    Object.assign(e, { title: real.title, author: real.author, topic: real.topic, pages: real.pages });
    const g = e.action !== 'remove' && granted(u.id, 'edit'); if (g) { g.uses--; await perform(e); save(); return { done: true }; }
    return addAsk(u, 'edit', e, `${{ add: 'להוסיף', ocr: 'לזהות טקסט', remove: 'למחוק' }[e.action]}: ${e.title}`);
  },
  async 'GET asks'(u) { return state.asks.filter((a) => u.r === 'admin' || a.guest === u.id).slice(-60).reverse().map(({ id, name, kind, text, at, status, guest }) => ({ id, name, kind, text, at, status, ...(u.r === 'admin' ? { guest: guest.slice(0, 5) } : {}) })); },
  async 'POST decide'(u, q) {
    admin(u); const a = state.asks.find((x) => x.id === q.id && x.status === 'wait'); if (!a) throw new Refuse(404, 'הבקשה כבר טופלה');
    if (!q.ok) { a.status = 'no'; await save(); return {}; }
    if (a.kind === 'edit' && a.data.action) { a.status = 'done'; try { await perform(a.data); } catch (e) { a.status = 'wait'; throw e; } } else a.status = 'ok';
    const more = { 5: { uses: 5, until: Date.now() + 30 * DAY }, day: { uses: 200, until: Date.now() + DAY } }[q.more];
    if (more) (state.grants[a.guest] ||= {})[a.kind] = more;
    await save(); return {};
  },
  async 'POST revoke'(u) { admin(u); state.grants = {}; for (const a of state.asks) if (a.status === 'ok') a.status = 'no'; await save(); return {}; },
  async 'POST open'(u, q) { admin(u); const s = new Set(state.open); if (q.open) s.add(clean(q.id, 60)); else s.delete(q.id); state.open = [...s]; await save(); return {}; },
  async 'POST dismiss'(u, q) { admin(u); if (!/^requests\/[\w-]+\.json$/.test(q.file)) throw new Refuse(400, 'בקשה לא תקינה'); await remove('main', q.file); return {}; },
  // שאלה לגמיני. אורח שואל בחינם במפתח החינמי; במפתח בתשלום רק מה שהמנהל אישר
  async 'POST ask'(u, q, { res, req }) {
    let question = clean(q.question, 1500), history = thread(q.history), undo = () => {}, pay = u.r === 'admin' && bot.paid();
    if (u.r === 'guest' && (q.ask || q.paid)) {
      if (!bot.paid()) throw new Refuse(503, 'גמיני בתשלום אינו מחובר לאתר');
      const a = q.ask && state.asks.find((x) => x.id === q.ask && x.guest === u.id && x.kind === 'gemini' && x.status === 'ok'), g = !q.ask && granted(u.id, 'gemini');
      if (q.ask && !a) throw new Refuse(403, 'האישור הזה כבר נוצל או בוטל');
      if (!a && !question) throw new Refuse(400, 'לא נכתבה שאלה');
      if (!a && !g) return addAsk(u, 'gemini', { question, history }, question);
      if (a) { question = a.data.question; history = a.data.history || []; a.status = 'done'; undo = () => { a.status = 'ok'; }; } else { g.uses--; undo = () => { g.uses++; }; }
      pay = true; save();
    } else if (!question) throw new Refuse(400, 'לא נכתבה שאלה');
    else if (!pay && !bot.free()) throw new Refuse(503, 'גמיני החינמי אינו מחובר לאתר');
    else if (u.r === 'guest' && (!limit(`q:${u.id}`, 20, DAY) || !limit(`q:${ip(req)}`, 40, DAY))) throw new Refuse(429, 'הגעת למכסת השאלות החינמיות להיום. אפשר לבקש מהמנהל תשובה בגמיני בתשלום');
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    const signal = { aborted: false }; res.on('close', () => { signal.aborted = true; });
    const beat = setInterval(() => res.write('\n'), 15000);
    try { const turn = await bot.ask(question, history, { guest: u.r === 'guest', pay }, (t) => res.write(`${JSON.stringify({ step: t })}\n`), signal); res.write(`${JSON.stringify({ turn: { ...turn, steps: undefined } })}\n`); }
    catch (e) { undo(); if (u.r === 'guest' && pay) save(); if (!e.code) console.error('ask', e); res.write(`${JSON.stringify({ error: e.code ? e.message : 'התשובה נכשלה. נסה שוב' })}\n`); } finally { clearInterval(beat); res.end(); }
    return null;
  },
  async 'POST upload'(u, q) {
    const ext = clean(q.ext, 6).toLowerCase(), size = Number(q.size), title = clean(q.title, 200); if (!['.pdf', '.docx', '.txt', '.epub'].includes(ext) || !(size > 0) || !title) throw new Refuse(400, 'קובץ לא מתאים');
    let a = null, g = null;
    if (u.r === 'guest') {
      if (size > 200e6) throw new Refuse(413, 'אורח יכול להעלות עד 200 מגה');
      a = state.asks.find((x) => x.id === q.ask && x.guest === u.id && x.data.upload && x.status === 'ok'); g = a ? null : granted(u.id, 'edit');
      if (!a && !g) return addAsk(u, 'edit', { upload: title }, `להעלות קובץ: ${title} (${Math.ceil(size / 1e6)} מגה)`);
      if (a) a.status = 'done'; else g.uses--; save();
    } else if (size > 1.9 * 2 ** 30) throw new Refuse(413, 'הקובץ גדול מדי');
    const id = `up-${Date.now().toString(36)}${randomBytes(2).toString('hex')}`; uploads.set(id, { by: u.id, size, got: 0, tree: [], q: { action: 'add', id, branch: id, ext, title, author: q.author, topic: q.topic, pages: '', ocr: q.ocr && ext === '.pdf' }, at: Date.now() });
    for (const [k, x] of uploads) if (Date.now() - x.at > 6 * 36e5) uploads.delete(k);
    return { upload: id };
  },
  async 'POST finish'(u, q) {
    const x = uploads.get(q.upload); if (!x || x.by !== u.id || x.got !== x.size) throw new Refuse(400, 'ההעלאה לא הושלמה');
    const t = await (await gh('/git/trees', { method: 'POST', body: { tree: x.tree } })).json(), c = await (await gh('/git/commits', { method: 'POST', body: { message: 'ספר שהועלה', tree: t.sha } })).json();
    await gh('/git/refs', { method: 'POST', body: { ref: `refs/heads/${q.upload}`, sha: c.sha } }); await perform(edit(x.q)); uploads.delete(q.upload); return { done: true };
  },
};
const admin = (u) => { if (u.r !== 'admin') throw new Refuse(403, 'הפעולה למנהל בלבד'); };
const thread = (h) => { const l = Array.isArray(h) ? h.slice(-4) : []; if (JSON.stringify(l).length > 250000) return []; return l.filter((t) => t && typeof t.question === 'string' && Array.isArray(t.paragraphs) && Array.isArray(t.sources)).map((t) => ({ question: t.question, paragraphs: t.paragraphs.map((p) => ({ text: String(p.text || ''), sources: p.sources || [], quotes: p.quotes || [] })), sources: t.sources, near: t.near || [] })); };
async function addAsk(u, kind, data, text) {
  if (state.asks.filter((a) => a.guest === u.id && a.status === 'wait').length >= 3) throw new Refuse(429, 'יש לך כבר שלוש בקשות שמחכות לאישור');
  if (state.asks.filter((a) => a.status === 'wait').length >= 100) throw new Refuse(429, 'יש כרגע יותר מדי בקשות. נסה מאוחר יותר');
  const a = { id: randomBytes(8).toString('hex'), guest: u.id, name: u.name, kind, data, text, at: Date.now(), status: 'wait' };
  state.asks = [...state.asks.filter((x) => x.status === 'wait' || x.status === 'ok' || Date.now() - x.at < 14 * DAY).slice(-300), a]; await save(); return { waiting: a.id };
}
async function waiting() { let l; try { l = await (await gh('/contents/requests?ref=main')).json(); } catch (e) { if (e.status === 404) return []; throw e; } return Promise.all(l.filter((f) => f.name.endsWith('.json')).map(async (f) => ({ ...(await file('main', f.path).then((b) => JSON.parse(b)).catch(() => ({}))), file: f.path }))); }
// הקטע שמוצג בתוצאה הוא המקום שבו המילים קרובות זו לזו ביותר
function plainText(html, groups) {
  const t = html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' '), gap = '["\'׳״\u0591-\u05c7]*', found = [];
  groups.forEach((g, k) => { for (const w of g) for (const m of t.matchAll(new RegExp(`${[...w].join(gap)}(?![א-ת])`, 'g'))) found.push([m.index, k]); });
  found.sort((a, b) => a[0] - b[0]); const last = groups.map(() => -1); let best = null;
  for (const [i, k] of found) { last[k] = i; const have = last.filter((n) => n >= 0), from = Math.min(...have); if (!best || have.length > best[2] || (have.length === best[2] && i - from < best[1] - best[0])) best = [from, i, have.length]; }
  const at = Math.max(0, (best ? best[0] : 0) - 90); return (at ? '…' : '') + t.slice(at, at + 300);
}

async function read(u, path, req, res) {
  const guest = u.r !== 'admin'; let m;
  if (guest && !limit(`get:${u.id}`, 1500, 36e5)) throw new Refuse(429, 'יותר מדי קריאות. נסה שוב בעוד שעה');
  const out = (d, age) => { if (guest && (!limit(`mb:${ip(req)}`, 60e6, DAY, d.length) || !limit('mb', 120e6, DAY, d.length))) throw new Refuse(429, 'נגמרה מכסת הקריאה של האורחים להיום'); return send(res, req, d, 'application/octet-stream', age); };
  if (path === 'library.gz') {
    const d = await packed('texts', 'library.gz'); if (!guest) return out(d, 3600);
    guestLibrary ||= (() => { const l = JSON.parse(gunzipSync(d)); l.books = l.books.filter((b) => b.length < 6); return gzipSync(JSON.stringify(l)); })(); return out(guestLibrary, 3600);
  }
  if (path === 'hebrewbooks.gz') return out(await packed('catalog', 'hebrewbooks.gz'), 3600);
  if ((m = /^t\/(\d+)\/(i|\d+)\.gz$/.exec(path))) { const b = (await library()).byId.get(Number(m[1])); if (!b || (guest && b.lock)) throw new Refuse(404, 'הספר לא נמצא'); return out(await packed('texts', `t/${String(b.id % 100).padStart(2, '0')}/${b.id}/${m[2]}.gz`), 86400); }
  if ((m = /^hb\/(\d{1,7})\/(info|\d{1,5})$/.exec(path))) {
    if (!await catalog(`hb-${m[1]}`)) throw new Refuse(404, 'הספר לא נמצא');
    try { return m[2] === 'info' ? await send(res, req, Buffer.from(JSON.stringify({ size: await hebrew.size(m[1]), part: hebrew.PART })), 'application/json; charset=utf-8', 3600) : await out(await hebrew.part(m[1], Number(m[2])), 30 * 86400); }
    catch (e) { if (e instanceof Refuse) throw e; console.error('hb', m[1], e.message); throw new Refuse(e.status === 404 ? 404 : 502, e.status === 404 ? 'הספר הזה אינו זמין לקריאה כאן' : 'היברובוקס לא ענה. נסה שוב בעוד רגע'); }
  }
  if ((m = /^book\/([a-z]+-[0-9a-z]+)\/(\d+)$/.exec(path))) { if (guest && !state.open.includes(m[1])) throw new Refuse(403, 'הספר אינו פתוח לאורחים'); return out(await parts(`${m[1]}/${m[2]}/${(await lists()).web.find((w) => w.id === m[1])?.size}`, () => file(`web-${m[1]}`, `p/${m[2]}`)), 3600); }
  throw new Refuse(404, 'לא נמצא');
}
http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('X-Robots-Tag', 'noindex');
  try {
    const url = new URL(req.url, 'http://x'), path = decodeURIComponent(url.pathname);
    if (path === '/robots.txt') { res.end('User-agent: *\nDisallow: /\n'); return; }
    if (!path.startsWith('/api/')) {
      const f = normalize(path === '/' ? 'index.html' : path.slice(1)); if (f.startsWith('..') || f.startsWith('/')) throw new Refuse(404, 'לא נמצא');
      const d = await readFile(join(SITE, f)).catch(() => { throw new Refuse(404, 'לא נמצא'); }); res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream', 'Cache-Control': f.startsWith('vendor') ? 'public, max-age=604800' : 'no-cache' }); res.end(d); return;
    }
    await loaded; const u = who(req), name = path.slice(5), post = req.method === 'POST';
    if (post && req.headers['x-books'] !== '1') throw new Refuse(400, 'בקשה לא תקינה');
    if (!u && !['me', 'login', 'guest'].includes(name)) throw new Refuse(401, 'צריך להיכנס מחדש');
    if (req.method === 'GET' && name.startsWith('file/')) return await read(u, name.slice(5), req, res);
    if (post && name === 'part') {
      const x = uploads.get(url.searchParams.get('upload')); if (!x || x.by !== u.id) throw new Refuse(404, 'ההעלאה פגה'); const d = await body(req, 8.5e6); if (x.got + d.length > x.size) throw new Refuse(400, 'גודל לא תואם');
      const n = x.tree.length; if (Number(url.searchParams.get('n')) !== n) throw new Refuse(409, 'סדר החלקים שגוי');
      const b = await (await gh('/git/blobs', { method: 'POST', body: { encoding: 'base64', content: d.toString('base64') } })).json(); x.tree.push({ path: `p/${n}`, mode: '100644', type: 'blob', sha: b.sha }); x.got += d.length; res.end('{}'); return;
    }
    const f = Object.hasOwn(api, `${req.method} ${name}`) && api[`${req.method} ${name}`]; if (!f) throw new Refuse(404, 'לא נמצא');
    if (u?.r === 'guest' && !limit(`api:${u.id}`, 600, 36e5)) throw new Refuse(429, 'יותר מדי פעולות. נסה שוב בעוד שעה');
    const answer = await f(u, post ? JSON.parse((await body(req, 6e5)).toString() || '{}') : url.searchParams, { req, res });
    if (answer) await send(res, req, Buffer.from(JSON.stringify(answer)), 'application/json; charset=utf-8');
  } catch (e) {
    if (!e.status) console.error(req.method, req.url.split('?')[0], e); if (res.headersSent) { res.end(); return; }
    const status = e instanceof Refuse ? e.status : 502; res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: e instanceof Refuse || e.status ? e.message : 'תקלה בשרת. נסה שוב' }));
  }
}).listen(process.env.PORT || 10000, () => console.log('אתר הספרים פועל'));
