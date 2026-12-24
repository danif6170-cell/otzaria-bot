// ספריית אוצריא מתוך המאגר: קריאה, מראי מקום וחיפוש בכל הספרים.
import { gunzipSync } from 'node:zlib';
import { cache, file } from './github.js';
const small = cache(60e6), shards = cache(90e6);
export const packed = (ref, path) => small(`${ref}/${path}`, () => file(ref, path));
const json = async (path) => JSON.parse(gunzipSync(await packed('texts', path)));
export const plain = (t) => String(t || '').normalize('NFC').replace(/<[^>]+>/g, ' ').replace(/[\u0591-\u05bd\u05bf-\u05c7"'׳״“”„’]/g, '').replace(/[\u05be,\-–]/g, ' ').replace(/\s+/g, ' ').trim();
let ready;
export function library() {
  return ready ||= (async () => {
    const d = await json('library.gz'); let base = 0; const cats = new Map(d.cats.map((c) => [c[0], c])), top = (c) => { let x = cats.get(c); while (x && cats.get(x[1])) x = cats.get(x[1]); return x ? x[2] : ''; }; const books = [], byId = new Map(), byTitle = new Map();
    for (const [id, cat, title, author, lines, lock] of d.books) { const b = { id, cat, title, author, lines, lock, base, at: books.length, basic: !/ על | \(/.test(title) && !/^(חידושי|פירוש|ביאור|אוצר|קובץ|מפתח)/.test(title) && /^(תלמוד|תנך|משנה|תוספתא|הלכה|מדרש)/.test(plain(top(cat))) ? 9 : /^(רש"י|תוספות|רשב"ם) על /.test(title) ? 7 : 0 }; base += lines; books.push(b); byId.set(id, b); const k = plain(title); if (!byTitle.has(k)) byTitle.set(k, b); }
    return { books, byId, byTitle, total: base };
  })().catch((e) => { ready = null; throw e; });
}
const dir = (id) => `t/${String(id % 100).padStart(2, '0')}/${id}`;
const info = (id) => json(`${dir(id)}/i.gz`);
export async function line(id, n) {
  const i = await info(id); if (n < 0 || n >= i.starts.at(-1)) return '';
  let p = 0; while (i.starts[p + 1] <= n) p++;
  return (await json(`${dir(id)}/${p}.gz`))[n - i.starts[p]];
}
const daf = (t) => t.replace(/^דף /, '');
export async function where(book, n) {
  const path = []; for (const [l, t, at] of (await info(book.id)).toc) { if (at > n) break; if (l > 0) { path.length = l - 1; path[l - 1] = t; } }
  return [book.title, ...path.filter(Boolean)].join(', ');
}
// "תוספות על ברכות ב ב", "רמב"ם הלכות דעות פרק א הלכה ב", "שולחן ערוך אורח חיים א"
const swap = [[/^רמבם /, 'משנה תורה '], [/^משנה תורה ה(?:לכות)? /, 'משנה תורה הלכות '], [/^שוע /, 'שולחן ערוך '], [/^(תוספות|תוס) (?!על )/, 'תוספות על '], [/^רשי (?!על )/, 'רשי על '], [/^שלחן ערוך /, 'שולחן ערוך '], [/^(?:תלמוד בבלי|גמרא|מסכת) /, '']];
export async function resolve(ref) {
  let q = plain(String(ref).replace(/ע["״]א/g, ' א').replace(/ע["״]ב/g, ' ב').replace(/עמוד ([אב])(?=\s|$)/g, '$1').replace(/(\S)\.(?=\s|$)/g, '$1 א').replace(/(\S):(?=\s|$)/g, '$1 ב'));
  for (const [a, b] of swap) q = q.replace(a, b);
  const { byTitle } = await library(), words = q.split(' ').filter((w) => w !== 'דף');
  for (let n = words.length; n > 0; n--) {
    const name = words.slice(0, n).join(' '); let book = byTitle.get(name) || (/^משנה תורה /.test(name) && byTitle.get(name.replace('משנה תורה ', 'משנה תורה הלכות ')));
    if (!book && n > 1 && name.length > 6) for (const [k, b] of byTitle) if (k.startsWith(name + ' ')) { book = b; break; } // "קצות החושן" בלי "על..."
    if (!book) continue;
    const rest = words.slice(n), toc = (await info(book.id)).toc; if (!rest.length) return [{ book, index: toc[0]?.[2] || 0 }];
    const dh = rest.indexOf('דה'), place = dh < 0 ? rest : rest.slice(0, dh);
    const amud = toc.find(([, t]) => /^דף /.test(t)) && place.length ? `${place[0]}${place[1] === 'ב' ? ':' : '.'}` : null;
    let at = -1, end = book.lines;
    if (amud) { const i = toc.findIndex(([, t]) => daf(t) === amud); if (i >= 0) { at = toc[i][2]; end = toc[i + 1]?.[2] ?? end; } }
    else {
      const path = [], want = place.filter((w) => !/^(פרק|הלכה|סימן|סעיף|משנה|פסוק)$/.test(w)); let best = 0;
      for (const [l, t, i] of toc) {
        if (l > 0) { path.length = l - 1; path[l - 1] = plain(t).split(' ').filter((w) => !/^(פרק|הלכה|סימן|סעיף|משנה|פסוק)$/.test(w))[0]; }
        const have = path.filter(Boolean); let k = 0; while (k < want.length && have[k] === want[k]) k++;
        if (k > best && k === have.length) { best = k; at = i; }
      }
    }
    if (dh >= 0) { // דיבור המתחיל, בתוך המקום אם נמצא
      const start = rest.slice(dh + 1).join(' ');
      for (let i = Math.max(0, at); i < Math.min(end, Math.max(0, at) + 400); i++) if (plain(await line(book.id, i)).startsWith(start)) { at = i; break; }
    }
    return at < 0 ? [] : [{ book, index: at }];
  }
  return [];
}
// ---------- חיפוש ----------
const letters = (w) => { let o = ''; for (const c of plain(w)) { const k = c.charCodeAt(0) - 0x5d0; if (k >= 0 && k <= 26) o += String.fromCharCode(97 + k); } return o; };
const PRE = letters('ושהבלכמד');
async function shard(word) {
  let h = 5381; for (const c of word.slice(-3)) h = (Math.imul(h, 33) + c.charCodeAt(0)) >>> 0;
  return shards(`i${h % 2048}`, async () => gunzipSync(await file('index', `${h % 2048}.gz`)));
}
async function lines(word) {
  const w = letters(word); if (w.length < 2) return null;
  const d = await shard(w), found = []; let i = 0; const num = () => { let v = 0, s = 0, b; do { b = d[i++]; v += (b & 127) * 2 ** s; s += 7; } while (b & 128); return v; };
  while (i < d.length) {
    const len = d[i++], name = d.latin1Slice(i, i + len); i += len; const n = num(), size = num(), to = i + size, extra = len - w.length;
    if (extra >= 0 && extra <= 3 && (w.length > 2 || extra <= 1) && name.endsWith(w) && [...name.slice(0, extra)].every((c) => PRE.includes(c))) { const l = new Uint32Array(n); let v = 0; for (let k = 0; k < n; k++) { v += num(); l[k] = v; } found.push([l, extra === 0]); }
    i = to;
  }
  return found;
}
function both(sets) { // רק הקבוצה הקטנה נשמרת במפה, והאחרות מסננות אותה
  sets = [...sets].sort((x, y) => x.size - y.size); let now = new Map();
  for (const [l, exact] of sets[0].lists) for (const n of l) if (exact || !now.has(n)) now.set(n, exact ? 2 : 1);
  for (const s of sets.slice(1)) { const next = new Map(); for (const [l, exact] of s.lists) for (const n of l) { const t = now.get(n); if (t !== undefined) next.set(n, Math.max(next.get(n) || 0, t + (exact ? 2 : 1))); } now = next; if (!now.size) break; }
  return now;
}
let queue = Promise.resolve();
export function search(...a) { const run = queue.then(() => searchNow(...a)); queue = run.catch(() => {}); return run; }
async function searchNow(groups, { limit = 40, loose = false, allow = () => true } = {}) {
  const { books } = await library(), sets = [];
  for (const g of groups) {
    const lists = [];
    for (const w of g) lists.push(...(await lines(w) || []));
    if (lists.length || g.some((w) => letters(w).length > 2)) sets.push({ lists, size: lists.reduce((n, [l]) => n + l.length, 0) }); // מילה נפוצה מאוד אינה באינדקס
  }
  if (!sets.length) return { total: 0, hits: [] };
  let count = new Map();
  if (!loose || sets.length < 2) { if (sets.every((s) => s.size)) count = both(sets); }
  else for (let i = 0; i < sets.length; i++) { const some = sets.filter((_, k) => k !== i); if (some.every((s) => s.size)) for (const [n, t] of both(some)) count.set(n, Math.max(count.get(n) || 0, t)); }
  const find = (n) => { let a = 0, b = books.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (books[m].base <= n) a = m; else b = m - 1; } return books[a]; };
  // ספר שסודר קודם בספרייה הוא בדרך כלל יסודי יותר
  const ranked = []; for (const [n, x] of count) { const b = find(n); if (allow(b)) ranked.push([x * 10 + b.basic - b.at / books.length * 6, n, b]); }
  ranked.sort((a, b) => b[0] - a[0]); const per = new Map(), hits = [];
  for (const [, n, book] of ranked) { const k = per.get(book.id) || 0; if (k >= 6) continue; per.set(book.id, k + 1); hits.push({ book, index: n - book.base }); if (hits.length >= limit) break; }
  return { total: ranked.length, hits };
}
