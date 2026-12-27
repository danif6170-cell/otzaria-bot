// פותח את הספרים שעל ההארד דיסק בחלון משלהם, וסוגר את הכול כשהחלון נסגר, כדי שאפשר יהיה לנתק את הכונן
import { fork, spawn } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const DIR = resolve(process.env.BOOKS_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', '..')), PORT = Number(process.env.PORT) || 8232, url = `http://127.0.0.1:${PORT}/`;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), app = join(DIR, 'app'), fresh = join(DIR, 'app.new'), old = join(DIR, 'app.old');
const move = async (from, to) => { for (let i = 0; ; i++) try { renameSync(from, to); return; } catch (e) { if (i > 20) throw e; await wait(300); } }; // אנטי וירוס מחזיק לפעמים קובץ לרגע
// עדכון שירד מוחלף רק כשהוא שלם. הגרסה הקודמת נשמרת עד שהחדשה נפתחת
async function swap() { if (!existsSync(join(fresh, 'ready.txt'))) return false; try { rmSync(old, { recursive: true, force: true }); await move(app, old); try { await move(fresh, app); } catch (e) { await move(old, app); throw e; } return true; } catch (e) { console.error('swap', e.message); return false; } }
let server, closing = false; const end = () => { closing = true; server?.kill(); process.exit(0); };
async function run(changed) {
  server = fork(join(app, 'server', 'server.js'), [], { cwd: DIR, windowsHide: true, env: { ...process.env, BOOKS_DIR: DIR, PORT: String(PORT) } }); const me = server;
  const state = await new Promise((ok) => { me.once('message', () => ok('up')); me.once('exit', (c) => ok(c === 3 ? 'open' : 'bad')); });
  if (state === 'bad' && changed && existsSync(old)) { rmSync(app, { recursive: true, force: true }); await move(old, app); return run(false); }
  if (state === 'up') { rmSync(old, { recursive: true, force: true }); const next = async (c) => { if (!closing && c === 42) await run(await swap()); }; if (me.exitCode != null) next(me.exitCode); else me.once('exit', next); }
  return state;
}
const state = await run(await swap());
if (state === 'bad') { spawn('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.MessageBox]::Show('הספרים לא נפתחו. פתח באוצריא את החלון ספרים לאוצריא, לשונית הארד דיסק, ולחץ על הורדה כדי להשלים מה שחסר.')"], { windowsHide: true }); process.exitCode = 1; }
else {
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean), browser = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe'].flatMap((p) => roots.map((r) => join(r, p))).find(existsSync);
  if (browser) {
    const home = join(DIR, 'mine', 'window'); mkdirSync(home, { recursive: true });
    const w = spawn(browser, [`--app=${url}`, `--user-data-dir=${home}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-features=msEdgeSidebarV2', '--start-maximized'], { stdio: 'ignore' }); w.on('exit', end); w.on('error', end);
  } else { spawn('cmd', ['/c', 'start', '', url], { windowsHide: true }); setTimeout(end, 8 * 36e5); }
}
