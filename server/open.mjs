// פותח את הספרים שעל ההארד דיסק בחלון משלהם, וסוגר את הכול כשהחלון נסגר, כדי שאפשר יהיה לנתק את הכונן
import { fork, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const DIR = resolve(process.env.BOOKS_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', '..')), PORT = Number(process.env.PORT) || 8232, url = `http://127.0.0.1:${PORT}/`;
const server = fork(fileURLToPath(new URL('./server.js', import.meta.url)), [], { cwd: DIR, windowsHide: true, env: { ...process.env, BOOKS_DIR: DIR, PORT: String(PORT) } });
const state = await new Promise((ok) => { server.once('message', () => ok('up')); server.once('exit', (c) => ok(c === 3 ? 'open' : 'bad')); });
const end = () => { server.kill(); process.exit(0); };
if (state === 'bad') { spawn('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.MessageBox]::Show('הספרים לא נפתחו. פתח באוצריא את החלון ספרים לאוצריא, לשונית הארד דיסק, ולחץ על הורדה כדי להשלים מה שחסר.')"], { windowsHide: true }); process.exitCode = 1; }
else {
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean), browser = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe'].flatMap((p) => roots.map((r) => join(r, p))).find(existsSync);
  if (browser) {
    const home = join(DIR, 'mine', 'window'); mkdirSync(home, { recursive: true });
    const w = spawn(browser, [`--app=${url}`, `--user-data-dir=${home}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-features=msEdgeSidebarV2', '--start-maximized'], { stdio: 'ignore' }); w.on('exit', end); w.on('error', end);
  } else { spawn('cmd', ['/c', 'start', '', url], { windowsHide: true }); setTimeout(end, 8 * 36e5); }
}
