// קריאת ספר מהיברובוקס בחלקים, מאותו מקור שאוצריא משתמשת בו. דבר לא נשמר במאגר.
import { open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cache } from './github.js';
import * as disk from './disk.js';
export const PART = 512 * 1024;
const SOURCE = process.env.HB_SOURCE || 'https://files.hebrewbooksoffline.dpdns.org/HebrewBooks/books', MAX = 700e6;
const parts = cache(60e6), sizes = new Map(), local = new Map();
async function load(n, i) {
  if (disk.DIR) { const path = disk.scan(Number(n)), have = await disk.size(path); if (have > 0) { sizes.set(n, have); return disk.read(path, i * PART, Math.min(PART, have - i * PART)); } }
  const r = await fetch(`${SOURCE}/${n}.pdf`, { headers: { 'x-app-key': 'otzariatokendownload', 'User-Agent': 'otzaria-private', Range: `bytes=${i * PART}-${(i + 1) * PART - 1}` }, signal: AbortSignal.timeout(180000) });
  if (r.status === 206) {
    const total = Number(/\/(\d+)$/.exec(r.headers.get('content-range') || '')?.[1]), d = Buffer.from(await r.arrayBuffer()); if (!total || (!i && !d.subarray(0, 1024).includes('%PDF'))) throw new Error('לא התקבל ספר');
    sizes.set(n, total); return d;
  }
  if (r.status === 200) { await whole(n, r); return slice(n, i); }
  await r.body?.cancel(); throw Object.assign(new Error(`מקור הספרים החזיר ${r.status}`), { status: r.status });
}
// מקור שאינו נותן חלקים: הספר יורד פעם אחת לקובץ זמני בשרת, ונמחק כשנפתחים אחרים
async function whole(n, r) {
  const path = join(tmpdir(), `hb-${n}-${Date.now()}.pdf`), f = await open(path, 'w'); let size = 0;
  try { for await (const c of r.body) { if (!size && !Buffer.from(c).subarray(0, 1024).includes('%PDF')) throw new Error('לא התקבל ספר'); size += c.length; if (size > MAX) throw new Error('הספר גדול מדי'); await f.write(c); } } catch (e) { await rm(path, { force: true }); throw e; } finally { await f.close(); }
  sizes.set(n, size); const old = local.get(n); local.set(n, path); if (old) await rm(old, { force: true });
  while (local.size > 4) { const [k, p] = local.entries().next().value; local.delete(k); await rm(p, { force: true }); }
}
async function slice(n, i) { const f = await open(local.get(n)); try { const d = Buffer.alloc(Math.max(0, Math.min(PART, sizes.get(n) - i * PART))); await f.read(d, 0, d.length, i * PART); return d; } finally { await f.close(); } }
const first = new Map(); // כמה בקשות יחד לספר חדש מחכות להורדה אחת
export async function part(n, i) {
  if (sizes.has(n) && i * PART >= sizes.get(n)) throw Object.assign(new Error('אין חלק כזה'), { status: 404 });
  if (!sizes.has(n) && i) await size(n);
  return parts(`${n}/${i}`, () => (local.has(n) ? slice(n, i) : load(n, i)));
}
export async function size(n) {
  if (!sizes.has(n)) { if (!first.has(n)) first.set(n, part(n, 0).finally(() => first.delete(n))); await first.get(n); }
  return sizes.get(n);
}
