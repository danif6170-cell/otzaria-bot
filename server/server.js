// אתר הספרים. אורח קורא ומחפש; כל פעולה אחרת שלו מחכה לאישור המנהל, ומתבצעת פעם אחת בלבד.
import './memory.js';
import http from 'node:http';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { cache, file, gh, put, remove } from './github.js';
import { bare, gematria, library, packed, plain, resolve, search, spellings, value, where, line } from './library.js';
import * as dict from './words.js';
import * as scans from './scans.js';
import * as bot from './bot.js';
import * as hebrew from './hebrew.js';
import { around } from './around.js';
import { linked, quotes, readings } from './about.js';
import * as local from './local.js';
import * as update from './update.js';

// המהדורה שעל ההארד דיסק: פתוחה רק למחשב שהכונן מחובר אליו, בלי סיסמה ובלי מפתחות
const LOCAL = !!process.env.BOOKS_DIR; if (LOCAL) Object.assign(process.env, { ADMIN_PASSWORD: randomBytes(24).toString('hex'), BOOKS_KEY: 'local' });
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
const OWNER = { r: 'admin', id: 'admin', name: 'מנהל' };
function who(req) {
  if (LOCAL) return OWNER;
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
const parts = cache(50e6); let tables, tablesAt = 0;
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

// ---------- מה מחפשים ----------
const only = (w) => plain(w).replace(/[^א-ת]/g, ''), without = (q) => String(q.get('n') || '').split(/\s+/).map(only).filter((w) => w.length > 1).slice(0, 5);
const apart = (q) => { const d = q.get('d'); if (d == null || d === '') return null; const l = d.split(',').slice(0, 8).map((x) => (x === '' ? 50 : Math.max(0, Math.min(50, Number(x) || 0)))); return l.length > 1 ? l : l[0]; };
const SMALL = new Set('שלא לא של על את כל אם או גם הוא היא הם הן זה זו זאת אין יש כי אשר מן עם אל עד רק אף בין לו לה לי להם אבל אלא'.split(' ')); // מילות קישור אינן מורחבות
async function wanted(q, most) { // הופך את מה שנכתב לקבוצות של חלופות
  const on = (k) => q.get(k) === '1', table = on('t'), raw = String(q.get('q') || '').slice(0, 6000).normalize('NFC').replace(/[״“”„]/g, '"').replace(/[׳’]/g, "'").replace(/\s*\/\s*/g, '/').split(/\s+/).filter(Boolean).slice(0, 8).map((g) => g.split('/').filter(Boolean).slice(0, most));
  let groups = [], fix = null; const typed = [];
  for (const g of raw) {
    const out = [];
    for (const w of g) {
      if (/[*?]/.test(w)) { const l = (await dict.complete(w, most)).map(([x]) => x); out.push(...(l.length ? l : [only(w)])); }
      else if (w.includes('_') || (!table && /[א-ת][־-][א-ת]/.test(w))) { const l = w.split(/[_־-]/).map(only).filter((x) => x.length > 1); if (w.includes('_')) out.push(l.join(' ')); else out.push(...l); }
      else if (table && /[א-ת]["'][א-ת]?/.test(w)) out.push(w.replace(/[^א-ת"']/g, '')); else out.push(only(w));
    }
    const l = [...new Set(out)].filter((w) => w.length > 1); if (l.length) { groups.push(l); typed.push(g.length === 1 ? g[0] : ''); }
  }
  if (on('a') && !table) for (let n = Math.min(4, groups.length); n > 0; n--) for (let i = 0; i + n <= groups.length; i++) { // בית דין הוא גם ב"ד, ולהפך
    const part = typed.slice(i, i + n); if (part.some((w) => !w || w.includes('*'))) continue; const { open, as, short } = await dict.acronyms(part.join(' '));
    if (n > 1 && short.length) { groups.splice(i, n, [part.map(only).join(' '), ...short]); typed.splice(i, n, ''); } else if (n === 1 && open.length && /["']/.test(part[0])) { groups[i] = [as, ...open.slice(0, 5)]; typed[i] = ''; }
  }
  if (on('s') || on('r') || on('y')) groups = await Promise.all(groups.map(async (g, i) => {
    if (g.length > 1 && typed[i] === '') return g; const out = [...g], w = g[0]; if (/[ "']/.test(w) || SMALL.has(w)) return g;
    if (on('r')) { const [root] = await dict.roots(w); out.push(...(await dict.forms(root || w, w, most)).map(([x]) => x)); }
    if (on('y')) { const l = (await dict.synonyms(w)).slice(0, on('r') ? 4 : 8).map(([x]) => x); out.splice(1, 0, ...l); }
    if (on('s')) for (const x of g.flatMap(spellings)) out.push(x); return [...new Set(out)].slice(0, most);
  }));
  if (!Number(q.get('from'))) { const l = await Promise.all(typed.map(async (w, i) => (w && !/["'*?_]/.test(w) && groups[i]?.length === 1 ? await dict.correct(w).catch(() => '') : ''))); if (l.some(Boolean)) fix = typed.map((w, i) => l[i] || w || raw[i]?.join('/')).join(' '); }
  return { groups, fix };
}
const linkFile = (id, p) => packed('links', `l/${String(id % 100).padStart(2, '0')}/${id}/${p}.gz`); let kindsNow; const linkKinds = () => (kindsNow ||= packed('links', 'kinds.json').then((b) => JSON.parse(b)).catch((e) => { kindsNow = null; throw e; }));

let personal = null;
const uploads = new Map();
const api = {
  async 'GET version'(u, q) { return { version: await update.version, update: LOCAL ? await update.check(q.get('now') === '1') : null, state: update.state() }; },
  async 'POST update'(u) { if (!LOCAL || u?.r !== 'admin') throw new Refuse(403, 'העדכון נעשה מעצמו'); update.install(); return { ok: true }; },
  async 'GET me'(u) { return { role: u?.r || null, name: u?.name || '', gemini: LOCAL ? local.ready() : bot.free() || bot.paid(), local: LOCAL, paid: bot.paid(), waiting: u?.r === 'admin' ? state.asks.filter((a) => a.status === 'wait').length : 0 }; },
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
  // q: מילים. קו נטוי בין מילים הוא "או", קו תחתון מחבר ביטוי (בית_דין), וכוכבית היא השלמה. x: בלי אותיות שימוש, s: מלא וחסר, r: שורש, y: נרדפות, a: ראשי תיבות,
  // n: מילים לשלילה, d: מרחק מרבי או רשימת מרחקים, o: לפי הסדר, t: טבלה, שבה ראשי תיבות צריכים גרשיים
  async 'GET search'(u, q) {
    const { groups: full, fix } = await wanted(q, 60); if (!full.length) return { total: 0, hits: [], books: [], used: [], fix };
    const id = Number(q.get('book')) || 0, set = some(q), cat = q.get('cat') ? Number(q.get('cat')) : null, near = apart(q), from = Math.max(0, Math.min(400, Number(q.get('from')) || 0));
    let inside = null; if (cat != null) { inside = new Set([cat]); const { cats } = await library(); for (let more = true; more;) { more = false; for (const [c, p] of cats) if (inside.has(p) && !inside.has(c)) { inside.add(c); more = true; } } }
    const r = await search(full, { limit: 40, from, near, order: q.get('o') === '1', alone: q.get('x') === '1', not: without(q), sort: q.get('sort') === 'order' ? 'order' : 'rank', per: id ? 1e9 : 6, count: true, key: JSON.stringify([u.r, full, id, q.get('books'), cat, q.get('x'), q.get('n')]), allow: (b) => !(u.r !== 'admin' && b.lock) && (!id || b.id === id) && (!set || set.has(b.id)) && (!inside || inside.has(b.cat)) });
    return { used: full, fix, total: r.total, checked: r.checked, common: r.common, more: r.more, books: r.books.map(([b, n]) => [`t-${b}`, n]), hits: await Promise.all(r.hits.map(async ({ book, index }) => ({ id: `t-${book.id}`, line: index, at: await where(book, index), text: plainText(await line(book.id, index), full) }))) };
  },
  // אותו חיפוש, בתוך כל ספרי היברובוקס
  async 'GET scans'(u, q) {
    if (u.r === 'guest' && !limit(`hbs:${u.id}`, 150, 36e5)) throw new Refuse(429, 'יותר מדי חיפושים. נסה שוב בעוד שעה');
    const { groups: full, fix } = await wanted(q, q.get('t') === '1' ? 16 : 8); if (!full.length) return { total: 0, hits: [], books: [], used: [], fix, indexed: await scans.status() };
    const near = apart(q), order = q.get('o') === '1', alone = q.get('x') === '1', not = without(q), books = q.get('book') ? new Set([Number(q.get('book'))]) : some(q), from = Math.max(0, Math.min(400, Number(q.get('from')) || 0));
    const r = await scans.search(full, { from, near, order, alone, not, books, key: JSON.stringify([full, near, order, alone, not, q.get('book'), q.get('books')]) });
    return { ...r, used: full, fix, hits: r.hits.map(({ book, page, text }) => ({ id: `hb-${book}`, line: page, text: plainText(text, full) })), books: r.books.map(([b, n]) => [`hb-${b}`, n]), indexed: await scans.status() };
  },
  async 'GET inside'(u, q) {
    if (u.r === 'guest' && !limit(`in:${u.id}`, 200, 36e5)) throw new Refuse(429, 'יותר מדי חיפושים. נסה שוב בעוד שעה');
    const asks = String(q.get('q') || '').slice(0, 400).split('++').slice(0, 6).map((x) => x.trim()).filter(Boolean).map((x) => (/^["״].*["״]$/.test(x) ? plain(x) : plain(x).split(' ').filter((w) => w.length > 1 || /\d/.test(w)))).filter((x) => x.length); if (!asks.length) return { count: 0, letters: 0, hits: [] };
    const r = await scans.inside(Number(q.get('book')) || 0, asks, Number(q.get('from')) || 1, Number(q.get('to')) || Infinity); if (!r) throw new Refuse(404, 'הספר הזה עוד לא נכנס למאגר החיפוש'); const all = asks.flat();
    return { count: r.count, letters: r.letters, total: r.hits.length, hits: r.hits.slice(0, 2000).map((h) => ({ n: h.n, text: plainText(h.text, all.map((w) => [w])).slice(0, 170) })) };
  },
  async 'GET hbtext'(u, q) { const r = await scans.page(Number(q.get('book')) || 0, Number(q.get('page')) || 1); if (!r) throw new Refuse(404, 'גם הטקסט של הספר הזה אינו בהארד דיסק'); return r; },
  async 'GET complete'(u, q) { return { words: await dict.complete(String(q.get('q') || '').slice(0, 30), 14) }; },
  // כל מה שאפשר להוסיף למילה: צורות לפי שורש, נרדפות, ראשי תיבות וכתיב דומה
  async 'GET words'(u, q) {
    const raw = clean(q.get('w'), 60), w = dict.strip(raw); if (w.length < 2) throw new Refuse(400, 'צריך מילה של שתי אותיות לפחות');
    const roots = raw.includes(' ') ? [] : await dict.roots(w), root = dict.strip(q.get('root') || '') || roots[0] || '';
    const [forms, synonyms, acronyms, similar] = await Promise.all([raw.includes(' ') ? [] : dict.forms(root || w, w, 60), dict.synonyms(w), dict.acronyms(raw), dict.similar(w)]);
    return { roots, root, forms, synonyms, acronyms, similar: similar.list, count: similar.count };
  },
  // הקישורים של שורה אחת: לאן היא מפנה, ומי מפנה אליה
  async 'GET links'(u, q) {
    const { byId } = await library(), id = Number(q.get('book')), n = Math.max(0, Number(q.get('line')) || 0), b = byId.get(id); if (!b || (u.r !== 'admin' && b.lock)) throw new Refuse(404, 'הספר לא נמצא');
    let d; try { d = JSON.parse(gunzipSync(await linkFile(id, Math.floor(n / 1000)))); } catch (e) { if (e.status === 404) return { links: [], more: 0 }; throw e; }
    const kinds = await linkKinds(), seen = new Set(), all = [...d.o.filter((x) => x[0] === n).map((x) => [...x, 1]), ...d.i.filter((x) => x[0] === n).map((x) => [...x.slice(0, 4), 0])].map((x) => ({ book: byId.get(x[1]), line: x[2], kind: kinds[x[3]] || '', out: x.at(-1) })).filter((x) => { const k = x.book && `${x.book.id}/${x.line}`; return k && !(u.r !== 'admin' && x.book.lock) && !seen.has(k) && seen.add(k); });
    const main = (x) => (/COMMENTARY|TARGUM/.test(x.kind) ? 1 : 0); all.sort((x, y) => main(x) - main(y) || y.out - x.out || y.book.basic - x.book.basic || x.book.at - y.book.at || x.line - y.line);
    return { links: await Promise.all(all.slice(0, 80).map(async (x) => ({ id: `t-${x.book.id}`, line: x.line, kind: main(x) ? 'מפרשים' : x.out ? 'מקורות' : 'מי הביא את זה', at: await where(x.book, x.line), text: bare(await line(x.book.id, x.line)).replace(/\s+/g, ' ').slice(0, 220) }))), more: Math.max(0, all.length - 80) };
  },
  // המפרשים שעל שורה אחת, עם הטקסט של מי שהלומד בחר
  async 'GET around'(u, q) {
    if (u.r === 'guest' && !limit(`ar:${u.id}`, 900, 36e5)) throw new Refuse(429, 'יותר מדי לחיצות. נסה שוב בעוד שעה');
    const { byId } = await library(), b = byId.get(Number(q.get('book'))), n = Math.max(0, Number(q.get('line')) || 0); if (!b || (u.r !== 'admin' && b.lock)) throw new Refuse(404, 'הספר לא נמצא');
    const names = (k) => String(q.get(k) || '').slice(0, 1500).split('|').filter(Boolean).slice(0, 60); return around(b, n, { add: names('add'), off: names('off'), all: q.get('all') === '1', admin: u.r === 'admin' });
  },
  // "מפרשי אוצריא": המקושרים לקטע, ואחריהם בכל קריאה הספרים שמביאים צירוף אחד ממנו
  async 'POST about'(u, q) {
    if (u.r === 'guest' && !limit(`ab:${u.id}`, 120, 36e5)) throw new Refuse(429, 'יותר מדי חיפושים. נסה שוב בעוד שעה'); const p = part(q), r = await linked(p, { admin: u.r === 'admin' }); return { ...r, said: await sifted(r.key) };
  },
  async 'POST quotes'(u, q) {
    if (u.r === 'guest' && !limit(`qt:${u.id}`, 700, 36e5)) throw new Refuse(429, 'יותר מדי חיפושים. נסה שוב בעוד שעה'); const m = /^t-(\d{1,9})$/.exec(q.home?.id || ''), n = Math.max(0, Number(q.home?.line) || 0);
    return quotes(clean(q.phrase, 120), { admin: u.r === 'admin', scan: q.scan === true, home: m ? { book: Number(m[1]), from: n, to: n } : null });
  },
  // הבינה קובעת מי מהם באמת עוסק בקטע, והתשובה נשמרת. מנהל בתשלום, אורח בחינם
  async 'POST sift'(u, q) {
    const pay = u.r === 'admin' && bot.paid(), key = String(q.key || ''), text = clean(q.text, 3000), items = (Array.isArray(q.items) ? q.items : []).filter((x) => /^(t|hb)-\d{1,9}$/.test(x?.id) && Number.isInteger(x.line) && x.line >= 0).slice(0, 20); if (!/^[\dx][\w-]{1,60}$/.test(key) || text.length < 4 || !items.length) throw new Refuse(400, 'בקשה לא תקינה');
    if (LOCAL || !pay && !bot.free()) throw new Refuse(503, 'הבינה אינה מחוברת'); const old = await sifted(key), name = (x) => `${x.id}/${x.line}`, out = {}; for (const x of items) if (old[name(x)]) out[name(x)] = old[name(x)];
    const fresh = items.filter((x) => !out[name(x)]); if (!fresh.length) return { said: out };
    if (u.r === 'guest' && !limit(`sf:${u.id}`, 15, DAY)) throw new Refuse(429, 'הגעת למכסת הסינון להיום');
    const read = await readings(fresh, text, { admin: u.r === 'admin' }), have = fresh.map((x, i) => [x, read[i]]).filter(([, r]) => r.text.length > 10); if (!have.length) return { said: out };
    let r; try { r = await bot.sift({ text, where: clean(q.where, 200), items: have.map(([, r]) => r) }, pay); } catch (e) { if (!e.code) console.error('sift', e); throw new Refuse(503, e.code ? e.message : 'הסינון נכשל. נסה שוב'); }
    have.forEach(([x], i) => { if (r[i]) out[name(x)] = [r[i].kind, r[i].say]; }); if (pay) { Object.assign(old, out); keepSift(key, old); } return { said: out };
  },
  // "שו"ע או"ח סימן א" ← המקום בספרייה
  async 'GET resolve'(u, q) { const r = (await resolve(clean(q.get('q'), 120))).filter(({ book }) => u.r === 'admin' || !book.lock); return { hits: await Promise.all(r.slice(0, 3).map(async ({ book, index }) => ({ id: `t-${book.id}`, line: index, at: await where(book, index) }))) }; },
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
    const more = q.more && !LOCAL && Array.isArray(q.more.seen) ? { seen: q.more.seen.slice(0, 1500).map((x) => clean(x, 40)), did: (q.more.did || []).slice(0, 60).map((x) => clean(x, 90)), said: clean(q.more.said, 14000) } : null;
    let passage = q.passage && !LOCAL ? part(q.passage) : null;
    let question = passage ? `הסבר: ${passage.text.slice(0, 160)}` : clean(q.question, 1500), history = thread(q.history), undo = () => {}, pay = u.r === 'admin' && bot.paid();
    if (u.r === 'guest' && (q.ask || q.paid)) {
      if (!bot.paid()) throw new Refuse(503, 'גמיני בתשלום אינו מחובר לאתר');
      const a = q.ask && state.asks.find((x) => x.id === q.ask && x.guest === u.id && x.kind === 'gemini' && x.status === 'ok'), g = !q.ask && granted(u.id, 'gemini');
      if (q.ask && !a) throw new Refuse(403, 'האישור הזה כבר נוצל או בוטל');
      if (!a && !question) throw new Refuse(400, 'לא נכתבה שאלה');
      if (!a && !g) return addAsk(u, 'gemini', { question, history, passage: passage && { ...passage, images: [] } }, question);
      if (a) { question = a.data.question; history = a.data.history || []; passage = a.data.passage ? { images: [], ...a.data.passage } : null; a.status = 'done'; undo = () => { a.status = 'ok'; }; } else { g.uses--; undo = () => { g.uses++; }; }
      pay = true; save();
    } else if (!question) throw new Refuse(400, 'לא נכתבה שאלה');
    else if (LOCAL) { if (!local.ready()) throw new Refuse(503, 'המודל לא הורד להארד דיסק'); }
    else if (!pay && !bot.free()) throw new Refuse(503, 'גמיני החינמי אינו מחובר לאתר');
    else if (u.r === 'guest' && (!limit(`q:${u.id}`, 20, DAY) || !limit(`q:${ip(req)}`, 40, DAY))) throw new Refuse(429, 'הגעת למכסת השאלות החינמיות להיום. אפשר לבקש מהמנהל תשובה בגמיני בתשלום');
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    const signal = { aborted: false }; res.on('close', () => { signal.aborted = true; });
    const beat = setInterval(() => res.write('\n'), 15000);
    try { const step = (t) => res.write(`${JSON.stringify({ step: t })}\n`), turn = LOCAL ? await local.ask(question, history, step, signal) : await bot.ask(question, history, { guest: u.r === 'guest', pay, more, passage }, step, signal); res.write(`${JSON.stringify({ turn: { ...turn, steps: (turn.steps || []).map(({ kind, label, total, found }) => ({ kind, label, total, found })) } })}\n`); }
    catch (e) { undo(); if (u.r === 'guest' && pay) save(); if (!e.code) console.error('ask', e); res.write(`${JSON.stringify({ error: e.code ? e.message : 'התשובה נכשלה. נסה שוב' })}\n`); } finally { clearInterval(beat); res.end(); }
    return null;
  },
  // הטקסט של קטע שסומן בסריקה, כפי שהבינה קוראת אותו מהתמונה
  async 'POST read'(u, q) {
    if (LOCAL || !bot.free()) throw new Refuse(503, 'הקריאה אינה זמינה'); const p = part({ ...q, text: q.text || '--' }); if (!p.images.length) throw new Refuse(400, 'אין תמונה');
    if (u.r === 'guest' && !limit(`r:${u.id}`, 60, DAY)) throw new Refuse(429, 'הגעת למכסת הקריאות להיום');
    try { return (await bot.readShot({ text: q.text ? p.text : '', where: p.where, images: p.images.slice(0, 1) })) || { text: '' }; } catch (e) { if (!e.code) console.error('read', e); throw new Refuse(503, e.code ? e.message : 'הקריאה נכשלה'); }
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
for (const k of ['search', 'scans']) api[`POST ${k}`] = (u, q, x) => api[`GET ${k}`](u, new URLSearchParams(Object.entries(q).map(([a, b]) => [a, String(b)])), x); // רשימת צורות ארוכה אינה נכנסת בכתובת
const some = (q) => { const l = String(q.get('books') || '').split(',').map(Number).filter(Boolean).slice(0, 80); return l.length ? new Set(l) : null; }; // חיפוש רק בספרים מסוימים
const admin = (u) => { if (u.r !== 'admin') throw new Refuse(403, 'הפעולה למנהל בלבד'); };
// מה שהבינה כבר קבעה על כל קטע, כדי שלא ייקרא וישולם פעמיים
const sifts = new Map(), sifted = async (key) => { if (sifts.has(key)) return sifts.get(key); let d = {}; try { d = JSON.parse(await file('site', `sift/${key}.json`)); } catch (e) { if (e.status !== 404) console.error('sift', e.message); if (e.status !== 404) return {}; } sifts.set(key, d); if (sifts.size > 60) sifts.delete(sifts.keys().next().value); return d; };
const later = new Map(), keepSift = (key, d) => { clearTimeout(later.get(key)); later.set(key, setTimeout(() => { later.delete(key); put('site', `sift/${key}.json`, JSON.stringify(d), 'סינון מפרשים').catch((e) => console.error('sift', e.message)); }, 6000)); };
const part = (p) => { const text = clean(p.text, 4000), num = (v) => (Number.isInteger(v) && v >= 0 ? v : null); if (text.length < 2) throw new Refuse(400, 'לא סומן קטע'); return { text, book: /^t-\d{1,9}$/.test(p.book) ? Number(p.book.slice(2)) : null, key: /^[a-z]{1,6}-[\w-]{1,60}$/.test(p.book) ? p.book : '', from: num(p.from), to: num(p.to), context: clean(p.context, 5000), where: clean(p.where, 200), by: clean(p.by, 120), images: (Array.isArray(p.images) ? p.images : []).slice(0, 3).filter((x) => typeof x === 'string' && x.length < 3e6 && /^\/9j\/[\w+/]+=*$/.test(x)) }; };
const thread = (h) => { const l = Array.isArray(h) ? h.slice(-5) : []; if (JSON.stringify(l).length > 250000) return []; return l.filter((t) => t && typeof t.question === 'string' && Array.isArray(t.paragraphs) && Array.isArray(t.sources)).map((t) => ({ question: t.question, paragraphs: t.paragraphs.map((p) => ({ text: String(p.text || ''), title: clean(p.title, 80), words: Array.isArray(p.words) ? p.words.slice(0, 40).map((w) => [clean(w?.[0], 80), clean(w?.[1], 300)]) : [], sources: Array.isArray(p.sources) ? p.sources : [], quotes: p.quotes || [] })), sources: t.sources, near: t.near || [], ...(t.explain ? { explain: true, passage: clean(t.passage, 4000), by: clean(t.by, 120), also: Array.isArray(t.also) ? t.also.slice(0, 20) : [] } : {}) })); };
async function addAsk(u, kind, data, text) {
  if (state.asks.filter((a) => a.guest === u.id && a.status === 'wait').length >= 3) throw new Refuse(429, 'יש לך כבר שלוש בקשות שמחכות לאישור');
  if (state.asks.filter((a) => a.status === 'wait').length >= 100) throw new Refuse(429, 'יש כרגע יותר מדי בקשות. נסה מאוחר יותר');
  const a = { id: randomBytes(8).toString('hex'), guest: u.id, name: u.name, kind, data, text, at: Date.now(), status: 'wait' };
  state.asks = [...state.asks.filter((x) => x.status === 'wait' || x.status === 'ok' || Date.now() - x.at < 14 * DAY).slice(-300), a]; await save(); return { waiting: a.id };
}
async function waiting() { let l; try { l = await (await gh('/contents/requests?ref=main')).json(); } catch (e) { if (e.status === 404) return []; throw e; } return Promise.all(l.filter((f) => f.name.endsWith('.json')).map(async (f) => ({ ...(await file('main', f.path).then((b) => JSON.parse(b)).catch(() => ({}))), file: f.path }))); }
// הקטע שמוצג בתוצאה הוא המקום שבו המילים קרובות זו לזו ביותר
function plainText(html, groups) {
  const t = bare(html).replace(/\s+/g, ' '), gap = '["\'׳״\u0591-\u05c7]*', found = [];
  groups.forEach((g, k) => { for (const w of g) for (const m of t.matchAll(new RegExp(`${[...w.replace(/["']/g, '')].map((c) => (c === ' ' ? '[^א-ת]+' : c)).join(gap)}(?![א-ת])`, 'g'))) found.push([m.index, k]); });
  found.sort((a, b) => a[0] - b[0]); const last = groups.map(() => -1); let best = null;
  for (const [i, k] of found) { last[k] = i; const have = last.filter((n) => n >= 0), from = Math.min(...have); if (!best || have.length > best[2] || (have.length === best[2] && i - from < best[1] - best[0])) best = [from, i, have.length]; }
  const at = Math.max(0, (best ? best[0] : 0) - 90); return (at ? '…' : '') + t.slice(at, at + 300);
}

const NO_LINKS = gzipSync('{"o":[],"i":[]}');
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
  if ((m = /^l\/(\d+)\/(\d{1,4})\.gz$/.exec(path))) { const b = (await library()).byId.get(Number(m[1])); if (!b || (guest && b.lock)) throw new Refuse(404, 'הספר לא נמצא'); return out(await linkFile(b.id, Number(m[2])).catch((e) => { if (e.status === 404) return NO_LINKS; throw e; }), 86400); }
  if ((m = /^hb\/(\d{1,7})\/(info|\d{1,5})$/.exec(path))) {
    if (!await catalog(`hb-${m[1]}`)) throw new Refuse(404, 'הספר לא נמצא');
    try { return m[2] === 'info' ? await send(res, req, Buffer.from(JSON.stringify({ size: await hebrew.size(m[1]), part: hebrew.PART })), 'application/json; charset=utf-8', 3600) : await out(await hebrew.part(m[1], Number(m[2])), 30 * 86400); }
    catch (e) { if (e instanceof Refuse) throw e; if (LOCAL) throw new Refuse(410, 'הסריקה של הספר הזה לא הורדה להארד דיסק'); console.error('hb', m[1], e.message); throw new Refuse(e.status === 404 ? 404 : 502, e.status === 404 ? 'הספר הזה אינו זמין לקריאה כאן' : 'היברובוקס לא ענה. נסה שוב בעוד רגע'); }
  }
  if ((m = /^book\/([a-z]+-[0-9a-z]+)\/(\d+)$/.exec(path))) { if (guest && !state.open.includes(m[1])) throw new Refuse(403, 'הספר אינו פתוח לאורחים'); return out(await parts(`${m[1]}/${m[2]}/${(await lists()).web.find((w) => w.id === m[1])?.size}`, () => file(`web-${m[1]}`, `p/${m[2]}`)), 3600); }
  throw new Refuse(404, 'לא נמצא');
}
http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('X-Robots-Tag', 'noindex');
  try {
    if (LOCAL && !/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || '')) throw new Refuse(403, 'הגישה מהמחשב הזה בלבד'); // אתר זר אינו יכול להתחזות
    const url = new URL(req.url, 'http://x'), path = decodeURIComponent(url.pathname);
    if (path === '/robots.txt') { res.end('User-agent: *\nDisallow: /\n'); return; }
    if (!path.startsWith('/api/')) {
      const f = normalize(path === '/' ? 'index.html' : path.slice(1)); if (f.startsWith('..') || f.startsWith('/')) throw new Refuse(404, 'לא נמצא');
      const d = await readFile(join(SITE, f)).catch(() => { throw new Refuse(404, 'לא נמצא'); }); res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream', 'Cache-Control': f.startsWith('vendor') ? 'public, max-age=604800' : 'no-cache' }); res.end(d); return;
    }
    await loaded; const u = who(req), name = path.slice(5), post = req.method === 'POST';
    if (post && req.headers['x-books'] !== '1') throw new Refuse(400, 'בקשה לא תקינה');
    if (!u && !['me', 'login', 'guest', 'version'].includes(name)) throw new Refuse(401, 'צריך להיכנס מחדש');
    if (req.method === 'GET' && name.startsWith('file/')) return await read(u, name.slice(5), req, res);
    if (post && name === 'part') {
      const x = uploads.get(url.searchParams.get('upload')); if (!x || x.by !== u.id) throw new Refuse(404, 'ההעלאה פגה'); const d = await body(req, 8.5e6); if (x.got + d.length > x.size) throw new Refuse(400, 'גודל לא תואם');
      const n = x.tree.length; if (Number(url.searchParams.get('n')) !== n) throw new Refuse(409, 'סדר החלקים שגוי');
      const b = await (await gh('/git/blobs', { method: 'POST', body: { encoding: 'base64', content: d.toString('base64') } })).json(); x.tree.push({ path: `p/${n}`, mode: '100644', type: 'blob', sha: b.sha }); x.got += d.length; res.end('{}'); return;
    }
    const f = Object.hasOwn(api, `${req.method} ${name}`) && api[`${req.method} ${name}`]; if (!f) throw new Refuse(404, 'לא נמצא');
    if (u?.r === 'guest' && !limit(`api:${u.id}`, 600, 36e5)) throw new Refuse(429, 'יותר מדי פעולות. נסה שוב בעוד שעה');
    const answer = await f(u, post ? JSON.parse((await body(req, name === 'ask' || name === 'read' ? 9e6 : 6e5)).toString() || '{}') : url.searchParams, { req, res });
    if (answer) await send(res, req, Buffer.from(JSON.stringify(answer)), 'application/json; charset=utf-8');
  } catch (e) {
    if (!e.status) console.error(req.method, req.url.split('?')[0], e); if (res.headersSent) { res.end(); return; }
    const status = e instanceof Refuse ? e.status : 502; res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: e instanceof Refuse || e.status ? e.message : 'תקלה בשרת. נסה שוב' }));
  }
}).on('error', (e) => { console.error('listen', e.code); process.exit(e.code === 'EADDRINUSE' ? 3 : 1); }).listen(process.env.PORT || 10000, LOCAL ? '127.0.0.1' : undefined, () => { console.log('אתר הספרים פועל'); process.send?.('up'); });
// המילונים נטענים ברקע מיד כשהשרת מתעורר, כדי שהחיפוש הראשון לא יחכה להם
setTimeout(async () => { for (const f of [library, dict.dictionary, scans.status]) await f().catch((e) => console.error('warm', e.message)); }, 1500);
