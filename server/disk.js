// המאגר כשהוא יושב על הארד דיסק: חבילות גדולות במקום גיטהאב. מה שאישי נשמר לידן, בתיקייה "שלי".
import { mkdir, open, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
export const DIR = process.env.BOOKS_DIR || '';
const missing = () => Object.assign(new Error('לא נמצא'), { status: 404 });
const files = new Map(), packs = new Map();
const handle = (path) => { if (!files.has(path)) { const h = open(path, 'r'); h.catch(() => files.delete(path)); files.set(path, h); } return files.get(path); };
export async function read(path, from, length) {
  const h = await handle(path), d = Buffer.allocUnsafe(length); let got = 0;
  while (got < length) { const { bytesRead } = await h.read(d, got, length - got, from + got); if (!bytesRead) throw new Error('הקובץ בהארד דיסק אינו שלם'); got += bytesRead; }
  return d;
}
// לכל ענף חבילה אחת ורשימה: נתיב, מקום וגודל
async function pack(ref) {
  const at = join(DIR, 'data', `${ref}.pack`), list = gunzipSync(await readFile(join(DIR, 'data', `${ref}.list.gz`))).toString('utf8').split('\n'), map = new Map();
  for (const l of list) { const [path, from, size] = l.split('\t'); if (size) map.set(path, [Number(from), Number(size)]); }
  return { at, map };
}
const safe = (ref, path) => { if (![ref, ...path.split('/')].every((x) => /^[\w][\w.-]*$/.test(x))) throw missing(); return join(DIR, 'mine', ref, path); };
export async function file(ref, path) {
  if (ref === 'site' || ref === 'main') try { return await readFile(safe(ref, path)); } catch { throw missing(); }
  if (!packs.has(ref)) { const p = pack(ref).catch((e) => { packs.delete(ref); throw e.code === 'ENOENT' ? missing() : e; }); packs.set(ref, p); }
  const { at, map } = await packs.get(ref), x = map.get(path); if (!x) throw missing(); return x[1] ? read(at, x[0], x[1]) : Buffer.alloc(0);
}
let writing = Promise.resolve();
export function put(ref, path, text) { // נכתב לצד הישן ומוחלף, כדי שניתוק הכונן לא ימחק הערות
  const to = safe(ref, path); writing = writing.catch(() => {}).then(async () => { await mkdir(dirname(to), { recursive: true }); await writeFile(`${to}.new`, text); await rename(`${to}.new`, to); }); return writing;
}
export async function assets(tag) {
  const dir = join(DIR, tag), out = new Map(); let l; try { l = await readdir(dir); } catch { throw missing(); }
  for (const n of l) if (!n.endsWith('.part')) out.set(n, { id: `${tag}/${n}`, size: (await stat(join(dir, n))).size }); return out;
}
export const range = (id, from, length) => read(join(DIR, id), from, length);
export const scan = (n) => join(DIR, 'scans', String(n % 100).padStart(2, '0'), `${n}.pdf`);
export const size = async (path) => { try { return (await stat(path)).size; } catch { return -1; } };
