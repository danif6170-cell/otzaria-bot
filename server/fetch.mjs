// מוריד את המהדורה להארד דיסק: ממשיך מאיפה שהפסיק, ומדלג על מה שכבר יש. מופעל מהחלון שבתוכנה, שמעביר לו את המפתח בזיכרון בלבד.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, open, readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
const DIR = process.env.BOOKS_DIR, KEY = (process.env.OFFLINE_KEY || '').trim(), WANT = new Set((process.env.WANT || 'base').split(',')); delete process.env.OFFLINE_KEY;
const API = `${process.env.GITHUB_API || 'https://api.github.com'}/repos/danif6170-cell/otzaria-books`, SOURCE = process.env.HB_SOURCE || 'https://files.hebrewbooksoffline.dpdns.org/HebrewBooks/books', KEEP = 3e9;
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
class Stop extends Error {}
process.stdin.on('data', () => process.exit(0)).on('end', () => process.exit(0)).on('error', () => {}); // החלון נסגר: עוצרים. מה שירד נשמר
const size = async (p) => { try { return (await stat(p)).size; } catch { return -1; } };
async function room(need) { const s = await statfs(DIR), free = s.bavail * s.bsize; if (free < need + KEEP) throw new Stop(`אין מספיק מקום בכונן. פנויים ${(free / 1e9).toFixed(1)} ג'יגה, וצריך עוד ${((need + KEEP) / 1e9).toFixed(1)}`); }

// ---------- קובץ גדול אחד ----------
let total = 0, done = 0, now = '', speedAt = Date.now(), speedFrom = 0, rate = 0;
const tick = (extra = {}) => { const t = Date.now(), s = (t - speedAt) / 1000; if (s >= 5) { const r = (done - speedFrom) / s; rate = rate ? rate * 0.6 + r * 0.4 : r; speedAt = t; speedFrom = done; } say({ now, done, total, rate: Math.round(rate), ...extra }); };
async function asset(id, from) { // המפתח נשלח לגיטהאב בלבד, ולא לכתובת שאליה הוא מפנה
  const r = await fetch(`${API}/releases/assets/${id}`, { redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${KEY}`, 'User-Agent': 'otzaria-private', Accept: 'application/octet-stream' } }); await r.body?.cancel();
  if (r.status === 401 || r.status === 403) throw new Stop('מפתח המאגר אינו פעיל, או שאין לו הרשאה'); const url = r.headers.get('location'); if (!url) throw new Error(`github ${r.status}`);
  return fetch(url, { headers: { Range: `bytes=${from}-` } });
}
async function pull(a, path, base = 0) { // base: המקום של החלק בתוך קובץ שמורכב מכמה חלקים
  for (let tries = 0; ;) {
    const have = Math.max(0, await size(path)) - base; if (have === a.size) return; if (have > a.size) throw new Error('part');
    let f, moved = 0;
    try {
      const r = await asset(a.id, have); if (r.status !== 206) { await r.body?.cancel(); throw new Error(`http ${r.status}`); }
      f = await open(path, 'a'); let alive = Date.now(); const guard = setInterval(() => { if (Date.now() - alive > 60000) r.body?.cancel().catch(() => {}); }, 10000);
      try { for await (const c of r.body) { await f.write(c); moved += c.length; done += c.length; alive = Date.now(); } } finally { clearInterval(guard); }
    } catch (e) { if (e instanceof Stop || e.code === 'ENOSPC') throw e.code === 'ENOSPC' ? new Stop('הכונן התמלא') : e; if (e.code === 'EFBIG' || e.code === 'EINVAL') throw new Stop('הכונן מעוצב בשיטה ישנה (FAT32) שאינה מקבלת קבצים גדולים. צריך כונן מעוצב ב-exFAT או NTFS'); if (['ENOENT', 'EIO', 'ENXIO', 'UNKNOWN'].includes(e.code)) throw new Stop('הכונן נותק'); tries = moved ? 0 : tries + 1; now = 'החיבור נקטע, מנסה שוב'; await wait(Math.min(60000, 2000 * 2 ** Math.min(tries, 5))); } finally { await f?.close().catch(() => {}); }
  }
}
const gh = async (path) => { for (let i = 0; ; i++) { let r; try { r = await fetch(API + path, { signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${KEY}`, 'User-Agent': 'otzaria-private' } }); } catch { if (i > 4) throw new Stop('אין חיבור לאינטרנט'); await wait(3000); continue; } if (r.ok) return r.json(); if ([401, 403, 404].includes(r.status)) throw new Stop('מפתח המאגר אינו פעיל, או שאין לו הרשאה'); if (i > 4) throw new Stop('גיטהאב לא ענה'); await wait(3000); } };
async function release(tag) { const r = await gh(`/releases/tags/${tag}`), out = []; for (let p = 1; ; p++) { const l = await gh(`/releases/${r.id}/assets?per_page=100&page=${p}`); out.push(...l); if (l.length < 100) return out.filter((a) => a.state === 'uploaded').map(({ id, name, size, digest }) => ({ id, name, size, digest })); } }
const verFile = join(DIR, 'data', 'versions.json');
let ver = {}; const saveVer = () => writeFile(verFile, JSON.stringify(ver));
const hashOf = (path) => new Promise((ok, no) => { const h = createHash('sha256'); createReadStream(path, { highWaterMark: 4 << 20 }).on('data', (c) => h.update(c)).on('end', () => ok(h.digest('hex'))).on('error', no); });

async function plan() {
  const jobs = [], off = await release('offline'), byName = new Map(off.map((a) => [a.name, a]));
  for (const b of ['catalog', 'words', 'links', 'index', 'texts']) {
    const p = off.find((a) => a.name.startsWith(`${b}-`) && a.name.endsWith('.pack')), l = p && byName.get(p.name.replace('.pack', '.list.gz')); if (!l) throw new Stop('החבילות מתעדכנות עכשיו בגיטהאב. נסה שוב בעוד עשר דקות');
    jobs.push({ what: 'ספרי אוצריא', key: b, ver: p.name, files: [[`data/${b}.pack`, [p]], [`data/${b}.list.gz`, [l]]] });
  }
  if (WANT.has('hb')) for (const a of await release('hb-text')) jobs.push({ what: 'הטקסט של כל היברובוקס', key: `hb-text/${a.name}`, ver: String(a.id), files: [[`hb-text/${a.name}`, [a]]] });
  for (const m of ['small', 'strong']) if (WANT.has(m)) { const parts = off.filter((a) => new RegExp(`^${m}\\.gguf\\.\\d$`).test(a.name)).sort((x, y) => x.name.localeCompare(y.name)), sum = byName.get(`${m}.gguf.sum`); if (!sum) throw new Stop('המודל עוד לא מוכן בגיטהאב'); jobs.push({ what: 'המודל שעונה בלי אינטרנט', key: m, ver: String(sum.id), sum, files: [[`ai/${m}.gguf`, parts]] }); }
  return jobs;
}
async function big() {
  const jobs = (await plan()).filter((j) => ver[j.key] !== j.ver || j.files.some(([f]) => !existsSync(join(DIR, f)))); let need = 0;
  for (const j of jobs) for (const [f, parts] of j.files) { const all = parts.reduce((n, a) => n + a.size, 0), part = join(DIR, `${f}.part`); if (ver[`${f}.part`] !== j.ver) { await rm(part, { force: true }); } total += all; const have = Math.max(0, await size(part)); done += have; need += all - have; ver[`${f}.part`] = j.ver; }
  await saveVer(); await room(need); speedFrom = done;
  for (const j of jobs) {
    now = j.what;
    for (const [f, parts] of j.files) {
      const part = join(DIR, `${f}.part`); let base = 0; for (const a of parts) { if (await size(part) < base + a.size) await pull(a, part, base); base += a.size; now = j.what; }
      const want = parts.length === 1 ? parts[0].digest?.replace('sha256:', '') : j.sum && (await (await asset(j.sum.id, 0)).text()).slice(0, 64);
      if (want) { now = `${j.what}: בודק שהקובץ שלם`; if (await hashOf(part) !== want) { await rm(part, { force: true }); throw new Stop('קובץ אחד ירד פגום ונמחק. לחץ שוב על הורדה, והוא ירד מחדש'); } }
    }
    for (const [f] of j.files) { try { await rm(join(DIR, f), { force: true }); await rename(join(DIR, `${f}.part`), join(DIR, f)); } catch (e) { if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw new Stop('הספרים פתוחים כרגע. סגור את החלון שלהם ולחץ שוב על הורדה'); throw e; } delete ver[`${f}.part`]; }
    ver[j.key] = j.ver; await saveVer();
  }
}

// ---------- הסריקות: עשרות אלפי ספרים, שלושה בכל פעם ----------
async function scans() {
  const list = gunzipSync(await readFile(join(DIR, 'data', 'catalog.list.gz'))).toString().split('\n').map((l) => l.split('\t')), at = list.find(([n]) => n === 'hebrewbooks.gz'), pack = await readFile(join(DIR, 'data', 'catalog.pack'));
  const ids = gunzipSync(pack.subarray(Number(at[1]), Number(at[1]) + Number(at[2]))).toString('utf8').split('\n').map((l) => Number(l.split('\t')[0])).filter(Boolean), have = new Set(), lostFile = join(DIR, 'scans', 'missing.json');
  const lost = new Set(await readFile(lostFile, 'utf8').then(JSON.parse).catch(() => []));
  for (let i = 0; i < 100; i++) { const d = join(DIR, 'scans', String(i).padStart(2, '0')); await mkdir(d, { recursive: true }); for (const f of await readdir(d)) if (f.endsWith('.pdf')) have.add(Number(f.slice(0, -4))); }
  const todo = ids.filter((n) => !have.has(n) && !lost.has(n)), count = ids.length - lost.size; let books = have.size, next = 0, down = 0; done = 0; speedFrom = 0; rate = 0; now = 'הסריקות';
  const beat = setInterval(() => tick({ books, count }), 1000); // בסריקות ההתקדמות היא לפי ספרים, כי הגודל הכולל אינו ידוע
  async function one(n) {
    const to = join(DIR, 'scans', String(n % 100).padStart(2, '0'), `${n}.pdf`), part = `${to}.part`;
    for (let tries = 0; ; tries++) {
      let f;
      try {
        const from = Math.max(0, await size(part)), r = await fetch(`${SOURCE}/${n}.pdf`, { signal: AbortSignal.timeout(30 * 60000), headers: { 'x-app-key': 'otzariatokendownload', 'User-Agent': 'otzaria-private', ...(from ? { Range: `bytes=${from}-` } : {}) } });
        if (r.status === 404 || (r.status === 416 && tries > 1)) { await r.body?.cancel(); await rm(part, { force: true }); lost.add(n); await writeFile(lostFile, JSON.stringify([...lost])); return; }
        if (r.status !== 200 && r.status !== 206) { await r.body?.cancel(); if (r.status === 416) await rm(part, { force: true }); throw Object.assign(new Error(`http ${r.status}`), { busy: r.status === 429 || r.status >= 500 }); }
        const start = r.status === 206 ? from : 0, all = start + Number(r.headers.get('content-length') || 0); f = await open(part, start ? 'a' : 'w'); for await (const c of r.body) { await f.write(c); done += c.length; } await f.close(); f = null; down = 0;
        const got = await size(part), h = await open(part), b = Buffer.alloc(1024); await h.read(b, 0, 1024, 0); await h.close(); if (all > start && got !== all) throw new Error('short'); if (!b.includes('%PDF')) { await rm(part, { force: true }); if (tries > 1) { lost.add(n); return; } throw new Error('not pdf'); }
        await rename(part, to); books++; return;
      } catch (e) { await f?.close().catch(() => {}); if (e.code === 'ENOSPC') throw new Stop('הכונן התמלא'); if (['ENOENT', 'EIO', 'ENXIO', 'UNKNOWN'].includes(e.code)) throw new Stop('הכונן נותק'); down++; now = down > 6 ? 'ממתין לחיבור' : 'הסריקות'; await wait(Math.min(120000, (e.busy ? 15000 : 3000) * 2 ** Math.min(tries, 4))); now = 'הסריקות'; }
    }
  }
  try { await Promise.all([0, 1, 2].map(async () => { while (next < todo.length) { const n = todo[next++]; if (next % 20 === 1) await room(1e9); await one(n); } })); } finally { clearInterval(beat); }
  tick({ books, count });
}
try {
  if (!DIR || !KEY) throw new Stop('חסרים פרטים');
  for (const d of ['data', 'hb-text', 'ai', 'scans', 'mine']) await mkdir(join(DIR, d), { recursive: true }); ver = await readFile(verFile, 'utf8').then(JSON.parse).catch(() => ({}));
  const beat = setInterval(tick, 1000); try { await big(); } finally { clearInterval(beat); } say({ ready: true }); if (WANT.has('scans')) await scans(); say({ finished: true }); process.exit(0);
} catch (e) { say({ error: e instanceof Stop ? e.message : `ההורדה נעצרה: ${e.message}` }); process.exit(1); }
