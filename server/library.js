// ספריית אוצריא מתוך המאגר: קריאה, מראי מקום וחיפוש בכל הספרים.
import { gunzipSync } from 'node:zlib';
import { cache, file } from './github.js';
const small = cache(45e6), shards = cache(65e6);
export const packed = (ref, path) => small(`${ref}/${path}`, () => file(ref, path));
const json = async (path) => JSON.parse(gunzipSync(await packed('texts', path)));
export const bare = (h) => h.replace(/<[^>]+>/g, '').replace(/&(nbsp|thinsp|ensp|emsp);/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&(zwnj|zwj|lrm|rlm);/g, '').replace(/&amp;/g, '&');
export const plain = (t) => String(t || '').normalize('NFC').replace(/<[^>]+>/g, ' ').replace(/[\u0591-\u05bd\u05bf-\u05c7"'׳״“”„’]/g, '').replace(/[\u05be,\-–]/g, ' ').replace(/\s+/g, ' ').trim();
let ready;
export function library() {
  return ready ||= (async () => {
    const d = await json('library.gz'); let base = 0; const cats = new Map(d.cats.map((c) => [c[0], c])), top = (c) => { let x = cats.get(c); while (x && cats.get(x[1])) x = cats.get(x[1]); return x ? x[2] : ''; }; const side = (c) => { for (let x = cats.get(c); x; x = cats.get(x[1])) if (/ראשונים|אחרונים|מפרשים|מחברי|מערכות|עזר$|מראי/.test(plain(x[2]))) return true; return false; }; const books = [], byId = new Map(), byTitle = new Map();
    for (const [id, cat, title, author, lines, lock] of d.books) { const b = { id, cat, title, author, lines, lock, base, at: books.length, basic: !/ על | \(/.test(title) && !/^(חידושי|פירוש|ביאור|אוצר|קובץ|מפתח)/.test(title) && /^(תלמוד|תנך|משנה|תוספתא|הלכה|מדרש)/.test(plain(top(cat))) ? (side(cat) ? 4 : 9) : /^(רש"י|תוספות|רשב"ם) על /.test(title) ? 7 : 0 }; base += lines; books.push(b); byId.set(id, b); const k = plain(title); if (!byTitle.has(k)) byTitle.set(k, b); }
    const paths = new Map(d.cats.map(([id]) => { const o = []; for (let x = cats.get(id); x; x = cats.get(x[1])) o.unshift(x[2]); return [id, o]; }));
    return { books, byId, byTitle, paths, total: base, cats: d.cats.map((c) => [c[0], c[1]]) };
  })().catch((e) => { ready = null; throw e; });
}
const dir = (id) => `t/${String(id % 100).padStart(2, '0')}/${id}`;
const infos = new Map(); // כותרות של ספרים שנקראו לאחרונה
const info = (id) => { let v = infos.get(id); if (!v) { v = json(`${dir(id)}/i.gz`); v.catch(() => infos.delete(id)); if (infos.size > 160) infos.delete(infos.keys().next().value); } else infos.delete(id); infos.set(id, v); return v; };
const open = cache(16e6);
// השורה נשלפת בלי לפענח את כל החלק
function nth(d, k) {
  let i = 1; for (;;) { while (d[i] !== 34) { if (i >= d.length) return ''; i++; } let j = i; for (;;) { j = d.indexOf(34, j + 1); let b = 0; while (d[j - 1 - b] === 92) b++; if (!(b & 1)) break; } if (!k--) return JSON.parse(d.toString('utf8', i, j + 1)); i = j + 1; }
}
export async function line(id, n) {
  const { starts } = await info(id); if (n < 0 || n >= starts.at(-1)) return '';
  let a = 0, b = starts.length - 2; while (a < b) { const m = (a + b + 1) >> 1; if (starts[m] <= n) a = m; else b = m - 1; } const path = `${dir(id)}/${a}.gz`;
  return nth(await open(path, async () => gunzipSync(await packed('texts', path))), n - starts[a]);
}
const daf = (t) => t.replace(/^דף /, '');
export async function where(book, n) {
  const path = []; for (const [l, t, at] of (await info(book.id)).toc) { if (at > n) break; if (l > 0) { path.length = l - 1; path[l - 1] = t; } }
  return [book.title, ...path.filter((t) => t && plain(t) !== plain(book.title))].join(', ');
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
export const letters = (w) => { let o = ''; for (const c of plain(w)) { const k = c.charCodeAt(0) - 0x5d0; if (k >= 0 && k <= 26) o += String.fromCharCode(97 + k); } return o; };
export const PRE = letters('ושהבלכמד');
export const hash = (word) => { let h = 5381; for (const c of word.slice(-3)) h = (Math.imul(h, 33) + c.charCodeAt(0)) >>> 0; return h; };
async function shard(word) {
  const h = hash(word);
  return shards(`i${h % 2048}`, async () => gunzipSync(await file('index', `${h % 2048}.gz`)));
}
// מלא וחסר: אותה מילה עם וי"ו או יו"ד אחת יותר או פחות
export function spellings(word) {
  const w = plain(word), out = new Set([w]);
  for (let i = 1; i < w.length - 1; i++) if (/[וי]/.test(w[i])) out.add(w.slice(0, i) + w.slice(i + 1));
  for (let i = 1; i < w.length; i++) for (const c of 'וי') if (w[i] !== c && w[i - 1] !== c && !/[וי]/.test(w[i]) && !/[וי]/.test(w[i - 1])) out.add(w.slice(0, i) + c + w.slice(i));
  return [...out].filter((x) => x.length > 1).slice(0, 14);
}
// האינדקס משמיט מילים נפוצות מאוד (null). סימן ההיכר: צורות רבות עם אותיות שימוש, והמילה עצמה איננה
async function lines(word, alone) {
  const w = letters(word); if (w.length < 2) return null;
  const pick = async (end, extraMin, extraMax) => { // כל הצורות שמסתיימות ב־end ולפניהן אותיות שימוש
    const d = await shard(end), out = []; let i = 0; const num = () => { let v = 0, s = 0, b; do { b = d[i++]; v += (b & 127) * 2 ** s; s += 7; } while (b & 128); return v; };
    while (i < d.length) {
      const len = d[i++], name = d.latin1Slice(i, i + len); i += len; const n = num(), size = num(), to = i + size, extra = len - w.length;
      if (extra >= extraMin && extra <= extraMax && name.endsWith(end) && [...name.slice(0, extra)].every((c) => PRE.includes(c))) out.push([extra, n, () => { const l = new Uint32Array(n); let v = 0, i = to - size; const num = () => { let v = 0, s = 0, b; do { b = d[i++]; v += (b & 127) * 2 ** s; s += 7; } while (b & 128); return v; }; for (let k = 0; k < n; k++) { v += num(); l[k] = v; } return l; }]);
      i = to;
    }
    return out;
  };
  const found = await pick(w, 0, w.length > 2 ? 3 : 0), bare = found.some(([x]) => !x);
  if (!bare && (w.length === 2 || found.reduce((n, [, c]) => n + c, 0) > 5000)) return null;
  // במילה של שתי אותיות הצורות עם אות שימוש נמצאות בקבצים אחרים, לפי שלוש האותיות האחרונות
  if (w.length === 2 && !alone) for (const c of PRE) found.push(...await pick(c + w, 1, 1));
  return found.filter(([x]) => !alone || !x).map(([x, , read]) => [read(), !x]);
}
// מה משותף לכל הקבוצות, ובאיזה משקל. מערך קבוע מהיר בהרבה ממפה כשיש מאות אלפי שורות
export function both(sets, size) {
  if (!size) { size = 0; for (const s of sets) for (const [l] of s.lists) if (l.length) size = Math.max(size, l[l.length - 1] + 1); }
  sets = [...sets].sort((x, y) => x.size - y.size); let now = null, seen = [];
  for (const s of sets) {
    const next = new Uint8Array(size), mine = [];
    for (const [l, exact] of s.lists) { const v = exact === true ? 4 : (Number(exact) || 1) * 2; if (now) { for (let i = 0; i < l.length; i++) { const n = l[i], t = now[n]; if (t && t + v > next[n]) { if (!next[n]) mine.push(n); next[n] = t + v; } } } else for (let i = 0; i < l.length; i++) { const n = l[i]; if (v > next[n]) { if (!next[n]) mine.push(n); next[n] = v; } } }
    now = next; seen = mine; if (!seen.length) break;
  }
  const out = new Map(); for (const n of seen) out.set(n, now[n] / 2); return out;
}
let queue = Promise.resolve();
export function search(...a) { const run = queue.then(() => searchNow(...a)); queue = run.catch(() => {}); return run; }
export const isWord = (token, w, alone) => token === w || (!alone && token.length - w.length <= 3 && token.endsWith(w) && (w.length > 2 || token.length - w.length === 1) && [...token.slice(0, token.length - w.length)].every((c) => 'ושהבלכמד'.includes(c)));
// המקומות של כל קבוצה בטקסט: [מהמילה, עד המילה]. חלופה יכולה להיות ביטוי (בית דין), או ראשי תיבות שצריכים גרשיים (ב"ד)
export const cut = (text) => bare(String(text)).normalize('NFC').replace(/[\u0591-\u05bd\u05bf-\u05c7]/g, '').replace(/[״“”„]|''|׳׳/g, '"').replace(/[’׳]/g, "'").replace(/[^א-ת"']+/g, ' ').split(' ').map((w) => [w.replace(/["']/g, ''), /[א-ת]("[א-ת]|')/.test(w)]).filter(([w]) => w);
const parsed = new WeakMap();
function shape(group) { let v = parsed.get(group); if (!v) { v = { one: new Set(), rest: [] }; for (const g of group) if (/[ "']/.test(g)) v.rest.push([g.replace(/["']/g, '').split(' '), /["']/.test(g)]); else v.one.add(g); parsed.set(group, v); } return v; }
export function spots(tokens, group, alone) {
  const out = [], { one, rest } = shape(group);
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i][0]; let hit = one.size > 0 && one.has(w); if (!hit && !alone && one.size) for (let k = 1; k <= 3 && w.length - k > 1 && 'ושהבלכמד'.includes(w[k - 1]); k++) if ((w.length - k > 2 || k === 1) && one.has(w.slice(k))) { hit = true; break; }
    if (hit) out.push([i, i]);
    for (const [words, short] of rest) if (i + words.length <= tokens.length && (!short || tokens[i][1]) && words.every((x, k) => isWord(tokens[i + k][0], x, alone || k > 0))) out.push([i, i + words.length - 1]);
  }
  return out;
}
// האם המילים קרובות זו לזו בשורה: near הוא מספר המילים שמותר שיהיו ביניהן, או רשימה של מרחקים בין כל עמודה לבאה אחריה
export function close(text, groups, { near, order, alone }) {
  const tokens = cut(text), at = groups.map((g) => spots(tokens, g, alone)), gap = (k) => (Array.isArray(near) ? near[k - 1] ?? 50 : near);
  const away = (a, b) => (a[0] > b[1] ? a[0] - b[1] - 1 : b[0] > a[1] ? b[0] - a[1] - 1 : -1);
  const go = (k, used) => k === groups.length || at[k].some((x) => { const prev = used.at(-1); if (used.some((u) => away(u, x) < 0)) return false; if (prev && order && x[0] < prev[1]) return false; if (prev && (order || Array.isArray(near)) && away(prev, x) > gap(k)) return false; if (!order && !Array.isArray(near) && used.some((u) => away(u, x) > near + groups.length - 2)) return false; return go(k + 1, [...used, x]); });
  return at.every((l) => l.length) && go(0, []);
}
// הקטע הקצר ביותר שיש בו את כל המילים: [מהמילה, עד המילה, האם לפי הסדר]
export function tightest(text, groups, alone) {
  const tokens = cut(text), at = groups.flatMap((g, k) => spots(tokens, g, alone).map(([a, b]) => [a, b, k])).sort((a, b) => a[0] - b[0]), last = groups.map(() => null); let best = null;
  for (const [a, b, k] of at) { last[k] = [a, b]; if (last.some((x) => !x)) continue; const from = Math.min(...last.map((x) => x[0])), to = Math.max(...last.map((x) => x[1])), row = last.every((x, j) => !j || x[0] > last[j - 1][1]), size = last.reduce((n, x) => n + x[1] - x[0] + 1, 0); if (!best || to - from < best[1] - best[0] || (to - from === best[1] - best[0] && row && !best[2])) best = [from, to, row, to - from + 1 - size]; }
  return best;
}
// ביטוי: השורות שיש בהן את כל מילותיו. הרצף עצמו נבדק אחר כך בטקסט
async function phrase(w, alone) {
  const words = plain(w).split(' '); if (words.length < 2) return lines(w, alone);
  const sets = []; for (const x of words) { const l = await lines(x, alone); if (l) sets.push({ lists: l, size: l.reduce((n, [a]) => n + a.length, 0) }); }
  if (!sets.length) return null; return sets.every((s) => s.size) ? [[Uint32Array.from(both(sets).keys()), false]] : [];
}
const orders = new Map();
async function searchNow(groups, { limit = 40, from = 0, loose = false, allow = () => true, not = [], alone = false, near = null, order = false, sort = 'rank', key = '', per: most = 6, count: counts = false, first: close_ = 0, most: time = 0 } = {}) {
  const { books } = await library(), sets = [], common = [];
  for (const g of groups) {
    const lists = []; let all = true;
    for (let i = 0; i < g.length; i += 6) for (const [w, l] of await Promise.all(g.slice(i, i + 6).map(async (w) => [w, await phrase(w, alone)]))) { if (l) lists.push(...(w === g[0] ? l : l.map(([a, e]) => [a, e ? 1.5 : 1]))); else if (letters(w).length > 1) all = false; }
    if (!all) { common.push(g[0]); continue; } // מילה נפוצה מאוד אינה מסננת כאן, והיא נבדקת בטקסט עצמו
    if (lists.length || g.some((w) => letters(w).length > 2)) sets.push({ lists, size: lists.reduce((n, [l]) => n + l.length, 0) });
  }
  if (!sets.length) return { total: 0, hits: [], books: [], common };
  let count = new Map();
  if (!loose || sets.length < 2) { if (sets.every((s) => s.size)) count = both(sets); }
  else for (let i = 0; i < sets.length; i++) { const some = sets.filter((_, k) => k !== i); if (some.every((s) => s.size)) for (const [n, t] of both(some)) count.set(n, Math.max(count.get(n) || 0, t)); }
  for (const w of not) for (const [l] of await lines(w, alone) || []) for (const n of l) count.delete(n);
  const find = (n) => { let a = 0, b = books.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (books[m].base <= n) a = m; else b = m - 1; } return books[a]; };
  // ספר שסודר קודם בספרייה הוא בדרך כלל יסודי יותר
  let ranked = []; const perBook = new Map(); for (const [n, x] of count) { const b = find(n); if (allow(b)) { ranked.push([x * 10 + b.basic - b.at / books.length * 6, n, b]); perBook.set(b.id, (perBook.get(b.id) || 0) + 1); } }
  ranked.sort(sort === 'order' ? (a, b) => a[1] - b[1] : (a, b) => b[0] - a[0] || a[1] - b[1]);
  const verify = common.length > 0 || groups.some((g) => g.some((w) => /[ "']/.test(w))); // אלה נבדקים בטקסט עצמו
  if (key && near == null && (verify || (sort === 'rank' && groups.length > 1)) && ranked.length) { // הביטוי עצמו קודם, אחריו מילים קרובות, ובסוף מילים מפוזרות
    let tier = orders.get(key);
    if (!tier) {
      tier = new Map(); const end = Date.now() + 5000, first = ranked.slice(0, close_ || (verify ? 384 : 192)); for (let i = 0; i < first.length; i += 96) first.splice(i, 96, ...first.slice(i, i + 96).sort((a, b) => a[1] - b[1])); // שורות שכנות נקראות יחד
      for (let i = 0; i < first.length && Date.now() < end; i += 24) await Promise.all(first.slice(i, i + 24).map(async ([, n, b]) => { const t = tightest(await line(b.id, n - b.base), groups, alone); const gap = t ? t[3] : 99; tier.set(n, !t ? (verify ? -1 : 0) : gap <= 0 && t[2] ? 4 : gap <= 3 ? 3 : gap <= 12 ? 2 : 1); }));
      orders.set(key, tier); if (orders.size > 40) orders.delete(orders.keys().next().value);
    }
    ranked = ranked.filter(([, n, b]) => tier.get(n) !== -1 || (perBook.set(b.id, perBook.get(b.id) - 1), false));
    if (sort === 'rank') ranked.sort((a, b) => (tier.get(b[1]) || 0) - (tier.get(a[1]) || 0) || b[0] - a[0] || a[1] - b[1]);
  }
  const per = new Map(), hits = [], want = from + limit, take = ([, n, book]) => { const k = per.get(book.id) || 0; if (k >= most) return; per.set(book.id, k + 1); hits.push({ book, index: n - book.base }); };
  let checked = null;
  if (near == null || (groups.length < 2 && !verify)) { for (const r of ranked) { take(r); if (hits.length > want) break; } }
  else { // סמיכות נבדקת בטקסט עצמו, ולכן רק בשורות המתאימות ביותר
    const end = time ? Date.now() + time : Infinity;
    for (checked = 0; checked < Math.min(ranked.length, 600) && hits.length <= want && Date.now() < end; checked += 12) {
      const some = ranked.slice(checked, checked + 12), ok = await Promise.all(some.map(async ([, n, b]) => close(await line(b.id, n - b.base), groups, { near, order, alone }))); some.forEach((r, i) => { if (ok[i]) take(r); });
    }
    checked = Math.min(checked, ranked.length);
  }
  return { total: ranked.length, checked, common, more: hits.length > want, hits: hits.slice(from, want), books: counts ? [...perBook].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 300).map(([id, n]) => [id, n]) : [] };
}
// ---------- גימטריה בתנ"ך ----------
const VALUE = { א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ך: 20, ל: 30, מ: 40, ם: 40, נ: 50, ן: 50, ס: 60, ע: 70, פ: 80, ף: 80, צ: 90, ץ: 90, ק: 100, ר: 200, ש: 300, ת: 400 };
export const value = (t) => [...plain(t)].reduce((n, c) => n + (VALUE[c] || 0), 0);
let verses;
function bible() {
  return verses ||= (async () => {
    const d = await json('library.gz'), root = d.cats.find((c) => c[1] == null && plain(c[2]) === 'תנך'), cats = new Set(d.cats.filter((c) => root && c[1] === root[0] && /^(תורה|נביאים|כתובים)$/.test(plain(c[2]))).map((c) => c[0])), out = [];
    for (const [id, cat] of d.books.filter((b) => cats.has(b[1]))) { const i = await info(id); for (let p = 0; p + 1 < i.starts.length; p++) (await json(`${dir(id)}/${p}.gz`)).forEach((h, k) => { if (/<h\d/i.test(h)) return; const words = bare(h).replace(/\([^()]{1,6}\)|\{[פס]\}/g, ' ').replace(/[־׀|]/g, ' ').split(/\s+/).filter((w) => /[א-ת]/.test(w)); if (words.length) out.push([id, i.starts[p] + k, words.map((w) => w.replace(/[\u0591-\u05af\u05bd\u05bf\u05c0\u05c3-\u05c6:]/g, '')).join(' ')]); }); }
    return out;
  })().catch((e) => { verses = null; throw e; });
}
export async function gematria(sum, limit = 80) {
  const hits = []; let total = 0; if (!(sum > 0)) return { total, hits };
  for (const [id, n, text] of await bible()) {
    const w = text.split(' '), v = w.map(value);
    for (let i = 0; i < w.length; i++) { let s = 0; for (let k = i; k < w.length && s < sum; k++) { s += v[k]; if (s === sum && v[k]) { total++; if (hits.length < 4000) hits.push([k - i, id, n, w.slice(i, k + 1).join(' ')]); break; } } }
  }
  hits.sort((a, b) => a[0] - b[0]); const seen = new Set(), out = [];
  for (const [, id, n, t] of hits) { const k = plain(t); if (seen.has(k)) continue; seen.add(k); out.push([id, n, t]); if (out.length >= limit) break; }
  return { total, hits: out };
}
