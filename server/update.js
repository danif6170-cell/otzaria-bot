// עדכון המהדורה שעל ההארד דיסק מגיטהאב: מיד כשיש אינטרנט בודקים מה השתנה, ורק הקבצים שהשתנו יורדים. ההחלפה עצמה נעשית ב-open.mjs
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = fileURLToPath(new URL('../', import.meta.url)), DIR = process.env.BOOKS_DIR || '', REPO = 'danif6170-cell/otzaria-bot';
const API = process.env.UPDATE_API || 'https://api.github.com', RAW = process.env.UPDATE_RAW || 'https://raw.githubusercontent.com', PARTS = ['server', 'site', 'bot'];
const git = (b) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
async function files(dir, at = '') { const out = []; for (const e of await readdir(join(dir, at), { withFileTypes: true })) { const p = at ? `${at}/${e.name}` : e.name; if (e.isDirectory()) out.push(...await files(dir, p)); else if (e.isFile()) out.push(p); } return out; }
const own = async () => { const out = new Map(); for (const d of PARTS) for (const f of await files(HERE, d)) out.set(f, git(await readFile(join(HERE, f)))); return out; };
// הגרסה היא טביעת אצבע של כל הקבצים, ולכן היא משתנה רק כשמשהו באמת השתנה
export const version = own().then((m) => createHash('sha1').update([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)).join('\n')).digest('hex').slice(0, 12)).catch(() => 'x');
let found = null, looked = 0, looking = null, job = null;
const get = async (url, raw) => { const r = await fetch(url, { headers: { 'User-Agent': 'otzaria-private' }, signal: AbortSignal.timeout(raw ? 120000 : 12000) }); if (!r.ok) throw new Error(`http ${r.status}`); return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); };
async function look() {
  const { sha } = await get(`${API}/repos/${REPO}/commits/stable`), t = await get(`${API}/repos/${REPO}/git/trees/${sha}?recursive=1`); if (t.truncated) throw new Error('tree');
  const theirs = t.tree.filter((f) => f.type === 'blob' && PARTS.includes(f.path.split('/')[0]) && f.path.split('/').every((x) => /^[\w][\w.-]*$/.test(x))), mine = await own(); if (!theirs.some((f) => f.path === 'server/open.mjs')) throw new Error('not whole');
  const change = theirs.filter((f) => mine.get(f.path) !== f.sha), keep = new Set(theirs.map((f) => f.path)), gone = [...mine.keys()].filter((f) => !keep.has(f)); return change.length || gone.length ? { sha, change, gone, size: change.reduce((n, f) => n + f.size, 0) } : null;
}
export async function check(now) {
  if (!DIR) return null; if (now || Date.now() - looked > 12e5) looking ||= look().then((r) => { found = r; looked = Date.now(); }).catch(() => { looked = Date.now() - 11e5; /* אין אינטרנט: מנסים שוב בקרוב */ }).finally(() => { looking = null; });
  if (looking) await looking; return found && { size: found.size, files: found.change.length };
}
export const state = () => job && { part: job.part, error: job.error };
export function install() {
  if (!found) throw Object.assign(new Error('אין עדכון חדש'), { status: 409 }); if (job && !job.error) return; const x = found, me = job = { part: 0, error: null };
  (async () => {
    const to = join(DIR, 'app.new'); await rm(to, { recursive: true, force: true }); await cp(HERE, to, { recursive: true }); let done = 0;
    for (const f of x.change) { const d = await get(`${RAW}/${REPO}/${x.sha}/${f.path}`, true); if (git(d) !== f.sha) throw new Error(`damaged ${f.path}`); await mkdir(dirname(join(to, f.path)), { recursive: true }); await writeFile(join(to, f.path), d); done += f.size; me.part = Math.min(0.98, done / (x.size || 1)); }
    for (const f of x.gone) await rm(join(to, f), { force: true });
    await writeFile(join(to, 'ready.txt'), x.sha); me.part = 1; setTimeout(() => process.exit(42), 1200); // המפעיל מחליף ומפעיל מחדש
  })().catch((e) => { console.error('update', e.message); me.error = e.code === 'ENOSPC' ? 'אין מספיק מקום בכונן' : 'העדכון לא ירד. בדוק את החיבור לאינטרנט ונסה שוב'; });
}
