// "מפרשי אוצריא": כל מי שמדבר על קטע מסומן. קודם המפרשים שמקושרים אליו, ואחריהם ספרים שמביאים את לשונו
import { createHash } from 'node:crypto';
import { ACHARON, onLine, ORDER, RISHON, short } from './around.js';
import { locate } from './explain.js';
import { bare, cut, library, line, plain, search, tightest, where } from './library.js';
import * as scans from './scans.js';
import { counts, repair } from './words.js';
const HEAD = /^\s*<h\d/i, tokens = (t) => cut(t).map(([w]) => w), one = (h) => bare(h).normalize('NFC').replace(/\s+/g, ' ').trim();
// רש"י ותוספות קודם, כמו בחלונית שליד הגמרא
const seat = (b, name) => { const i = ORDER.indexOf(plain(name)); return i < 0 ? 1000 + b.at : i; };
function era(path, key) {
  const p = path.map(plain); if (ACHARON.has(key)) return 'אחרונים'; if (RISHON.has(key) || p.includes('ראשונים')) return 'ראשונים'; if (p.some((x) => /^(מחברי זמננו|ספרות עזר)/.test(x))) return 'זמננו'; if (p.includes('אחרונים')) return 'אחרונים';
  if (/^(שות|הלכה)/.test(p[0] || '')) return 'שו"ת והלכה'; return p.length < 3 && /^(תלמוד|תנך|משנה|תוספתא|מדרש)/.test(p[0] || '') ? 'מקבילות' : 'עוד';
}
// המקום של הקטע בספרייה, גם כשסימנו אותו בתוך סריקה
async function find(p, allow) {
  const { byId } = await library(); let text = p.text, book = p.book ? byId.get(p.book) : null, from = p.from ?? 0, to = Math.min(from + 12, Math.max(from, p.to ?? from)); if (book && !allow(book)) book = null;
  if (!book) { const r = await repair(text); if (r.share > 0.04) text = r.text; const h = await locate(text, allow); if (h) { book = h.book; from = to = h.index; } }
  const words = tokens(text); let part = false; if (book && from === to) part = words.length < tokens(await line(book.id, from)).length * 0.6;
  const key = book ? `${book.id}-${from}${to > from ? `-${to}` : ''}${part ? `-${createHash('sha1').update(words.join(' ')).digest('hex').slice(0, 12)}` : ''}` : `x-${createHash('sha1').update(words.join(' ')).digest('hex').slice(0, 16)}`;
  return { text, words, book, from, to, part, key };
}
// הצירופים המיוחדים שבקטע: ארבע מילים רצופות שמעט ספרים מביאים אותן
async function phrases(words, most = 3) {
  if (words.length < 3) return words.length ? [words] : []; const n = await counts(words), size = Math.min(4, words.length), all = [];
  for (let i = 0; i + size <= words.length; i++) { const w = words.slice(i, i + size), v = w.reduce((s, x, k) => s + (x.length < 2 || w.indexOf(x) < k ? 0 : Math.min(14, Math.max(0, Math.log2(3e5 / (1 + n[i + k]))))), 0); all.push([v, i, w]); }
  all.sort((a, b) => b[0] - a[0]); const best = all[0][0], out = []; for (const x of all) { if (out.length >= most || x[0] < best * 0.55) break; if (out.every((y) => Math.abs(y[1] - x[1]) >= size)) out.push(x); } // צירוף של מילים נפוצות מאט את החיפוש, ואינו מוסיף
  const head = all.find((x) => x[1] === 0); if (out.length < most && head[0] > best * 0.4 && out.every((y) => y[1] >= size)) out.push(head); return out.map((x) => x[2]); // פתיחת הקטע היא בדרך כלל הדיבור המתחיל
}
// הפסקה סביב הלשון, ולא תחילתה של שורה ארוכה
function around(text, words, max = 620) {
  const t = one(text); if (t.length <= max) return t; const groups = words.map((w) => [w]), spot = tightest(t, groups) || tightest(t, groups.slice(0, 2)); let at = 0;
  if (spot) { let k = 0; for (const m of t.matchAll(/[א-ת"'׳״\u0591-\u05c7]*[א-ת][א-ת"'׳״\u0591-\u05c7]*/g)) { if (k++ === spot[0]) { at = m.index; break; } } }
  let a = Math.max(0, at - max * 0.3); if (a) a = t.indexOf(' ', a) + 1; let b = Math.min(t.length, a + max); if (b < t.length) b = t.lastIndexOf(' ', b); return `${a ? '…' : ''}${t.slice(a, b)}${b < t.length ? '…' : ''}`;
}
export async function linked(p, { admin }) {
  const allow = (b) => admin || !b.lock, f = await find(p, allow), { byId, paths } = await library(), found = new Map(), mine = new Set(f.words.filter((w) => w.length > 2)), start = f.words.join(' ');
  if (f.book) for (let n = f.from; n <= f.to; n++) for (const [, id, at] of await onLine(f.book, n)) { const b = byId.get(id); if (!b || !allow(b) || b.id === f.book.id) continue; const x = found.get(id) || found.set(id, { b, at: new Set() }).get(id); x.at.add(at); }
  const cards = await Promise.all([...found.values()].map(async ({ b, at }) => {
    const name = short(b.title, f.book.title), rows = (await Promise.all([...at].sort((x, y) => x - y).slice(0, 40).map(async (n) => ({ line: n, text: one(await line(b.id, n)) })))).filter((r) => r.text);
    // סימנו רק חלק מהשורה: הדיבורים שעל המילים האלה קודמים
    if (f.part) for (const r of rows) { const h = tokens(r.text.split(/ [-–] |\. /)[0]).slice(0, 8), same = h.slice(0, 3).join(' '); r.near = (h.length > 1 && start.includes(h.slice(0, 2).join(' '))) || start.includes(same) || new Set(tokens(r.text).slice(0, 40).filter((w) => mine.has(w))).size >= Math.min(4, Math.max(2, mine.size * 0.5)); }
    rows.sort((x, y) => !!y.near - !!x.near || x.line - y.line); for (const r of rows) r.text = around(r.text, f.words.slice(0, 4), 900);
    return { id: `t-${b.id}`, name, title: b.title, author: b.author || '', era: era(paths.get(b.cat) || [], plain(name)), kind: f.part && !rows.some((r) => r.near) ? 'rest' : 'on', order: seat(b, name), rows: rows.slice(0, 8), more: Math.max(0, at.size - 8) };
  }));
  return { key: f.key, text: f.text.slice(0, 4000), place: f.book ? { id: `t-${f.book.id}`, line: f.from, at: await where(f.book, f.from) } : null, cards: cards.filter((c) => c.rows.length), phrases: (await phrases(f.words)).map((w) => w.join(' ')) };
}
// ספרים שמביאים צירוף אחד. scan: בספרי היברובוקס
export async function quotes(phrase, { admin, scan, home }) {
  const words = tokens(phrase).slice(0, 6), groups = words.map((w) => [w]); if (words.length < 2) return { cards: [] };
  const { byId, paths } = await library(), base = home ? byId.get(home.book) : null, tract = base ? plain(base.title).split(' על ').at(-1) : '';
  if (scan) {
    const r = await scans.search(groups, { near: 2, order: true, limit: 60, key: `about ${words.join(' ')}` }), by = new Map();
    for (const h of r.hits) { const x = by.get(h.book) || by.set(h.book, []).get(h.book); if (x.length < 4) x.push({ line: h.page, text: around(h.text, words) }); }
    return { cards: [...by].map(([id, rows]) => ({ id: `hb-${id}`, era: 'היברובוקס', kind: 'cites', named: !!tract && rows.some((r) => plain(r.text).includes(tract)), rows, more: 0 })), full: r.more };
  }
  const r = await search(groups, { near: 2, order: true, limit: 90, most: 14000, per: 4, allow: (b) => admin || !b.lock, key: `about ${words.join(' ')}` }), by = new Map();
  for (const h of r.hits) { if (base && h.book.id === base.id && h.index >= home.from && h.index <= home.to) continue; const t = await line(h.book.id, h.index); if (HEAD.test(t)) continue; (by.get(h.book) || by.set(h.book, []).get(h.book)).push({ line: h.index, text: around(t, words) }); }
  return { cards: [...by].map(([b, rows]) => { const k = plain(b.title), name = tract && k.endsWith(` על ${tract}`) ? short(b.title, base.title) : b.title; return { id: `t-${b.id}`, name, title: b.title, author: b.author || '', era: era(paths.get(b.cat) || [], plain(name)), kind: tract && (k.endsWith(` על ${tract}`) || k.endsWith(` על מסכת ${tract}`)) ? 'same' : 'cites', order: seat(b, name), named: !!tract && rows.some((r) => plain(r.text).includes(tract)), rows, more: 0 }; }), full: r.more };
}
// הטקסט שהבינה קוראת נלקח מהמאגר, ולא ממה שנשלח מהדפדפן
export async function readings(items, text, { admin }) {
  const { byId } = await library(), words = tokens(text), first = (await phrases(words, 6)).sort((a, b) => words.indexOf(a[0]) - words.indexOf(b[0]));
  return Promise.all(items.map(async ({ id, line: n }) => {
    const num = Number(id.split('-')[1]); let t = '', at = ''; if (id.startsWith('hb-')) { const r = await scans.page(num, n).catch(() => null); t = r ? (await repair(r.text)).text : ''; at = `ספר סרוק, עמוד ${n}`; } else { const b = byId.get(num); if (b && (admin || !b.lock)) { t = one(await line(num, n)); at = await where(b, n); if (t.length < 300) t += ` ${one(await line(num, n + 1))}`; } }
    if (t.length > 1500) { let best = null; for (const w of first) { const s = tightest(t, w.map((x) => [x])); if (s && (!best || s[3] < best[1])) best = [w, s[3]]; } t = around(t, best ? best[0] : words.slice(0, 4), 1500); } return { at, text: t };
  }));
}
