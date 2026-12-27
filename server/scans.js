// חיפוש בתוך כל ספרי היברובוקס יחד. הטקסט והאינדקס נמצאים בגרסה hb-text שבמאגר, ונקראים ממנה רק הקטעים שצריך.
import { gunzipSync, inflateSync } from 'node:zlib';
import { assets, cache, range } from './github.js';
import { both, close, hash, letters, plain, PRE, tightest } from './library.js';
const kept = cache(45e6), pagesKept = cache(12e6); let parts = null, at = 0, loading = null;
async function load() { // חלק שהטבלה שלו כבר עלתה מוכן לחיפוש
  const all = await assets('hb-text'), old = new Map((parts || []).map((p) => [p.key, p])), out = [];
  for (const [name, t] of all) {
    const n = /^(\d+)-table\.gz$/.exec(name)?.[1], text = all.get(`${n}-text.bin`), index = all.get(`${n}-index.bin`), more = all.get(`${n}-more.bin`); if (!n || !text || !index) continue;
    const key = `${t.id}/${text.id}/${index.id}`; if (old.has(key)) { out.push(old.get(key)); continue; }
    const d = gunzipSync(await range(t.id, 0, t.size)), size = d.readUInt32LE(0), h = JSON.parse(d.subarray(4, 4 + size)), sum = (from, count) => { const o = new Float64Array(count + 1); for (let i = 0; i < count; i++) o[i + 1] = o[i] + d.readUInt32LE(from + i * 4); return o; };
    const shards = sum(4 + size, h.shards), blocks = sum(4 + size + h.shards * 4, h.blocks); if (shards.at(-1) !== index.size || blocks.at(-1) !== text.size + (h.split ? more?.size : 0)) continue; // החלק מוחלף כרגע
    const ids = Int32Array.from(h.books, (b) => b[0]), base = new Int32Array(ids.length + 1), first = new Int32Array(ids.length + 1); h.books.forEach(([, c], i) => { base[i + 1] = base[i] + c; first[i + 1] = first[i] + Math.ceil(c / h.block); });
    out.push({ key, n: Number(n), text: text.id, split: h.split || Infinity, more: more?.id, index: index.id, shards, blocks, ids, base, first, block: h.block });
  }
  parts = out.sort((a, b) => a.n - b.n); at = Date.now(); return parts;
}
const ready = () => (parts && Date.now() - at < 6e5 ? Promise.resolve(parts) : (loading ||= load().catch((e) => { if (parts) { at = Date.now() - 54e4; return parts; } if (e.status === 404) return []; throw e; }).finally(() => { loading = null; })));
export async function status() { const l = await ready(); return { books: l.reduce((n, p) => n + p.ids.length, 0), pages: l.reduce((n, p) => n + p.base.at(-1), 0) }; }
const shard = (p, h) => { const from = p.shards[h], size = p.shards[h + 1] - from; return size ? kept(`${p.key}:${h}`, async () => inflateSync(await range(p.index, from, size))) : Buffer.alloc(0); };
async function pages(p, word, alone) { // כל העמודים שיש בהם את המילה, גם עם אותיות שימוש. null: מילה נפוצה מאוד
  const w = letters(word), out = []; if (w.length < 2) return null; const d = await shard(p, hash(w) % (p.shards.length - 1)); let i = 0; const num = () => { let v = 0, s = 0, b; do { b = d[i++]; v += (b & 127) * 2 ** s; s += 7; } while (b & 128); return v; };
  const start = w.charCodeAt(0), end = w.charCodeAt(w.length - 1);
  while (i < d.length) {
    const len = d[i++], at = i, extra = len - w.length; i += len; const n = num(), size = num(), to = i + size; if (extra < 0 || extra > 3 || d[at + len - 1] !== end || d[at + extra] !== start) { i = to; continue; } const name = d.latin1Slice(at, at + len);
    if (extra >= 0 && extra <= (alone || w.length < 3 ? 0 : 3) && name.endsWith(w) && [...name.slice(0, extra)].every((c) => PRE.includes(c))) { if (!size) { if (!extra) return null; } else { const l = new Uint32Array(n); let v = 0; for (let k = 0; k < n; k++) { v += num(); l[k] = v; } out.push([l, !extra]); } }
    i = to;
  }
  return out;
}
const total = (lists) => lists.reduce((n, [l]) => n + l.length, 0);
async function phrase(p, w, alone) {
  const words = plain(w).split(' '); if (words.length < 2) return pages(p, w, alone);
  const sets = []; for (const x of words) { const l = await pages(p, x, alone); if (l) sets.push({ lists: l, size: total(l) }); } if (!sets.length) return null; return sets.every((s) => s.size) ? [[Uint32Array.from(both(sets).keys()), false]] : [];
}
const place = (p, n) => { let a = 0, b = p.ids.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (p.base[m] <= n) a = m; else b = m - 1; } return a; };
async function text(p, n) { const b = place(p, n), k = n - p.base[b], i = p.first[b] + Math.floor(k / p.block); return (await pagesKept(`${p.key}:${i}`, async () => { const from = p.blocks[i], late = from >= p.split; return inflateSync(await range(late ? p.more : p.text, late ? from - p.split : from, p.blocks[i + 1] - from)); })).toString('utf8').split('\f')[k % p.block] || ''; }
// בסריקות הסוגריים והפסיקים הפוכים
const tidy = (t) => t.replace(/\s+/g, ' ').replace(/\)([^()]{1,60})\(/g, '($1)').replace(/\]([^[\]]{1,80})\[/g, '[$1]').replace(/ ([.,:;]+)(?=[^\s.,:;])/g, '$1 ');
let queue = Promise.resolve(); const answers = new Map();
export function search(groups, o) { const run = queue.then(() => now(groups, o)); queue = run.catch(() => {}); return run; }
async function now(groups, { from = 0, limit = 30, near = null, order = false, alone = false, not = [], books = null, key }) {
  const list = await ready(); let a = answers.get(key);
  if (!a) {
    const cand = [], common = new Set(), counts = new Map(); let sum = 0, cutOff = false;
    const one = async (p) => {
      if (books && !p.ids.some((x) => books.has(x))) return; const sets = [];
      for (const g of groups) { const got = await Promise.all(g.map((w) => phrase(p, w, alone))); if (got.some((l) => !l)) { common.add(g[0]); continue; } const l = got.flatMap((x, i) => (i ? x.map(([a, e]) => [a, e ? 1.5 : 1]) : x)); if (!l.length) return; sets.push({ lists: l, size: total(l) }); }
      if (!sets.length) return; const map = both(sets); for (const w of not) for (const [l] of await pages(p, w, alone) || []) for (const n of l) map.delete(n);
      const mine = []; for (const [n, x] of map) { const id = p.ids[place(p, n)]; if (books && !books.has(id)) continue; sum++; counts.set(id, (counts.get(id) || 0) + 1); mine.push([x, n]); }
      mine.sort((x, y) => y[0] - x[0] || x[1] - y[1]); const per = new Map(); let k = 0; for (const [x, n] of mine) { const b = place(p, n), c = per.get(b) || 0; if (c >= (books ? 400 : 4)) continue; per.set(b, c + 1); cand.push([p, n, x - c * 0.5 - k / 1e5]); if (++k >= 400) { cutOff = true; break; } }
    };
    const stop = Date.now() + 28000; let scanned = 0; // חיפוש כבד נעצר, ומראה את מה שנמצא עד אז
    for (let i = 0; i < list.length && Date.now() < stop; i += 2) { const now = list.slice(i, i + 2); await Promise.all(now.map(one)); for (const p of now) scanned += p.ids.length; }
    cand.sort((x, y) => y[2] - x[2]); const end = Date.now() + 6000, good = []; let checked = 0; // הסדר הסופי נקבע לפי הטקסט: כמה קרובות המילים זו לזו
    for (; checked < Math.min(cand.length, 320) && Date.now() < end; checked += 20) await Promise.all(cand.slice(checked, checked + 20).map(async ([p, n, x]) => {
      const t = await text(p, n), spot = tightest(t, groups, alone); if (!spot || (near != null && groups.length > 1 && !close(t, groups, { near, order, alone }))) return;
      good.push([p, n, (spot[3] <= 0 && spot[2] ? 4000 : spot[3] <= 3 ? 3000 : spot[3] <= 12 ? 2000 : spot[3] <= 40 ? 1000 : 0) + x]);
    }));
    good.sort((x, y) => y[2] - x[2]); a = { good, sum, scanned, checked: Math.min(checked, cand.length), all: checked >= cand.length && !cutOff, common: [...common].filter((w) => groups.some((g) => g[0] === w)), counts: [...counts].sort((x, y) => y[1] - x[1]).slice(0, 300) };
    answers.set(key, a); if (answers.size > 25) answers.delete(answers.keys().next().value);
  }
  const some = a.good.slice(from, from + limit), hits = await Promise.all(some.map(async ([p, n]) => { const b = place(p, n); return { book: p.ids[b], page: n - p.base[b] + 1, text: tidy(await text(p, n)) }; }));
  return { hits, more: a.good.length > from + limit, total: a.sum, scanned: a.scanned, shown: a.good.length, checked: a.checked, all: a.all, common: a.common, books: a.counts };
}
// עמוד אחד כטקסט, כשהסריקה עצמה אינה בהארד דיסק
export async function page(id, n) {
  for (const p of await ready()) { const b = p.ids.indexOf(id); if (b < 0) continue; const count = p.base[b + 1] - p.base[b], k = Math.max(1, Math.min(count, n)); return { page: k, count, text: tidy((await text(p, p.base[b] + k - 1)).replace(/\n/g, '\u0001')).replace(/\s*\u0001\s*/g, '\n') }; }
  return null;
}
// חיפוש בתוך ספר סרוק אחד: כל העמודים, מהטקסט שבמאגר, בלי להוריד את הסריקה. כל שאלה היא רשימת מילים, או צירוף מדויק
export async function inside(id, asks, from = 1, to = Infinity) {
  for (const p of await ready()) {
    const b = p.ids.indexOf(id); if (b < 0) continue; const count = p.base[b + 1] - p.base[b], out = []; let letters = 0; to = Math.min(to, count); from = Math.max(1, from);
    for (let k = Math.floor((from - 1) / p.block) * p.block; k < to; k += p.block * 6) {
      const list = Array.from({ length: Math.min(p.block * 6, count - k) }, (_, i) => k + i), first = list.filter((n) => n % p.block === 0); await Promise.all(first.map((n) => text(p, p.base[b] + n)));
      for (const n of list) { if (n + 1 < from || n + 1 > to) continue; const t = await text(p, p.base[b] + n), x = plain(t); if (/[א-ת]{2}/.test(x)) letters++; if (asks.some((a) => (typeof a === 'string' ? x.includes(a) : a.every((w) => x.includes(w))))) out.push({ n: n + 1, text: tidy(t) }); }
    }
    return { count, letters, hits: out };
  }
  return null;
}
