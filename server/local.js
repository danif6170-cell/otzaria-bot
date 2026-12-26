// שאלה לספרים בלי אינטרנט: מודל קטן שרץ על המחשב עצמו, גם בלי כרטיס מסך. הוא עונה רק מתוך הקטעים שהחיפוש מצא.
import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { bare, library, line, plain, resolve, search, where } from './library.js';
import * as dict from './words.js';
const DIR = process.env.BOOKS_DIR || '', PORT = Number(process.env.AI_PORT) || 8233, GB = 2 ** 30;
const MODELS = [['strong.gguf', 15], ['small.gguf', 0]]; // החזק נבחר לבד רק במחשב עם מספיק זיכרון
const fail = (message, code = 'local') => Object.assign(new Error(message), { code });
function model() {
  const have = MODELS.filter(([f]) => existsSync(join(DIR, 'ai', f))); if (!have.length) return null;
  const [f] = have.find(([, need]) => totalmem() / GB >= need) || have.at(-1); return { path: `ai/${f}`, strong: f === 'strong.gguf' };
}
const engine = () => ['llama-server.exe', 'llama-server'].map((f) => join(DIR, 'engine', 'ai', f)).find(existsSync);
export const ready = () => !!DIR && !!engine() && !!model();

// ---------- הפעלת המודל, רק כששואלים ----------
let child = null, starting = null, idle = null, log = '';
export function stop() { clearTimeout(idle); child?.kill(); child = null; starting = null; }
process.on('exit', stop); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
// כרטיס מסך ייעודי מאיץ פי כמה. כרטיס מובנה אינו מהיר יותר מהמעבד, ולכן לא משתמשים בו
let noCard = false;
const card = () => new Promise((ok) => execFile(engine(), ['--list-devices'], { cwd: DIR, windowsHide: true, timeout: 20000 }, (e, out = '', err = '') => {
  const l = [...`${out}\n${err}`.matchAll(/^\s*(\w+\d+): (.*?) \((\d+) MiB/gm)].filter(([, , name, mb]) => /NVIDIA|Radeon (RX|Pro)|Arc/i.test(name) && Number(mb) >= 3500).sort((a, b) => b[3] - a[3]); ok(l[0]?.[1] || null); }));
function start() {
  return starting ||= (async () => {
    const m = model(), gpu = noCard ? null : await card(), threads = Math.max(2, Math.min(8, Math.ceil(cpus().length / 2))); log = '';
    const p = child = spawn(engine(), ['-m', m.path, '-c', m.strong ? '12288' : '6144', '-t', String(threads), '-np', '1', '--host', '127.0.0.1', '--port', String(PORT), '--jinja', '--reasoning-budget', '0', ...(gpu ? ['--device', gpu] : ['--device', 'none', '-ngl', '0'])], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, cwd: DIR }); // נתיב קצר, כי המנוע אינו מסתדר תמיד עם שמות תיקיות בעברית
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { log = (log + d).slice(-4000); });
    let ended = false; p.on('error', () => { ended = true; }); p.on('exit', () => { ended = true; if (child === p) { child = null; starting = null; } });
    for (let i = 0; i < 600; i++) { // מהארד דיסק חיצוני הטעינה הראשונה איטית
      if (ended && gpu) { noCard = true; starting = null; return start(); } // הכרטיס לא הצליח: ממשיכים על המעבד
      if (ended) { console.error('ai', log); throw fail(/memory|alloc/i.test(log) ? 'אין מספיק זיכרון פנוי למודל. סגור תוכנות אחרות ונסה שוב' : 'המודל לא נפתח במחשב הזה'); }
      try { if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) return m; } catch { /* עדיין נטען */ }
      await new Promise((ok) => setTimeout(ok, 500));
    }
    p.kill(); throw fail('טעינת המודל ארכה יותר מדי');
  })().catch((e) => { starting = null; throw e; });
}
async function chat(messages, { max, schema, onText, signal }) {
  const stopper = new AbortController(), watch = setInterval(() => { if (signal?.aborted) stopper.abort(); }, 300);
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: stopper.signal, body: JSON.stringify({ messages, temperature: 0.1, max_tokens: max, stream: true, chat_template_kwargs: { enable_thinking: false }, ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'x', schema } } } : {}) }) });
    if (!r.ok) { console.error('ai', r.status, (await r.text()).slice(0, 300)); throw fail('המודל לא הצליח לענות. נסה שוב'); }
    let text = '', rest = ''; const dec = new TextDecoder();
    for await (const c of r.body) { rest += dec.decode(c, { stream: true }); const l = rest.split('\n'); rest = l.pop(); for (const x of l) if (x.startsWith('data: {')) { text += JSON.parse(x.slice(6)).choices?.[0]?.delta?.content || ''; onText?.(text); } }
    return text;
  } catch (e) { if (signal?.aborted) throw fail('הפעולה נעצרה', 'aborted'); if (e.code === 'local') throw e; console.error('ai', e.message, log.slice(-600)); throw fail('המודל הפסיק באמצע. נסה שוב'); } finally { clearInterval(watch); }
}

// ---------- מה מחפשים ----------
const ASK = new Set('מה מהו מהי מהם מהן מי מתי איפה היכן איך כיצד כמה למה מדוע האם איזה איזו אילו הדין דין דינו הדינים ההלכה הלכה לפי על של את אם או גם רק כל עם בין לבין בלי יש אין זה זו זאת הוא היא הם הן לו לה להם שלו שלה כדי כאשר כשהוא שתהיה יהיה תהיה להיות צריך צריכה צריכים אפשר מותר אסור ומה ומי ומתי ומדוע ולמה ואיך וכמה הסבר תסביר ספר מביא כתוב כתב אומר אומרים אמר דעת לדעת שיטת הבדל ההבדל טעם הטעם מקור המקור עניין בעניין לגבי אותו אותה אדם אני לי לא כן אבל אז אחרי לפני בתוך דבר הזה הזאת'.split(' '));
const PLAN = 'אתה עוזר לחפש בספרי הש"ס והפוסקים. לשאלה של הלומד החזר עד שלושה חיפושים. כל חיפוש הוא שתיים או שלוש מילים בודדות שמופיעות בלשון הגמרא או הפוסקים עצמם, ולא בלשון ימינו. דוגמה: לשאלה "מתי אדם מוותר על אבדה שלא ידע עליה" החיפושים הם ["יאוש","שלא","מדעת"], ["אבידה","יאוש"], ["מתייאש","בעלים"].';
const PLAN_SHAPE = { type: 'object', properties: { searches: { type: 'array', maxItems: 3, items: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'string', maxLength: 24 } } } }, required: ['searches'] };
const RULES = 'אתה עוזר ללומד תורה. ענה בעברית, אך ורק מתוך המקורות הממוספרים שלפניך. אחרי כל טענה כתוב את מספר המקור בסוגריים מרובעים, למשל [2]. העדף את לשון המקור עצמה. אם יש מחלוקת, הבא את כל הדעות ומי אמר כל אחת. אל תוסיף שום ידיעה שאינה במקורות, ואל תביא מקור שאינו שייך לשאלה. אם המקורות אינם עונים על השאלה, כתוב רק: לא נמצאה תשובה במקורות. ענה בקצרה, עד שישה משפטים.';
const only = (w) => plain(w).replace(/[^א-ת]/g, '');
const words = (t) => [...new Set(plain(t).split(' ').map(only).filter((w) => w.length > 1 && !ASK.has(w)))];
// "תוספות בבא מציעא דף כא" שנכתב בתוך השאלה
async function places(question) {
  const w = question.replace(/[?,;!]/g, ' ').split(/\s+/).filter(Boolean), at = w.findIndex((x) => /^ב?(דף|פרק|סימן|סעיף|הלכה)$/.test(x)); if (at < 1 || !w[at + 1]) return [];
  for (let from = Math.max(0, at - 6); from < at; from++) for (const to of [at + 4, at + 3, at + 2]) { const [h] = await resolve(w.slice(from, to).join(' ').replace(/(^| )ב(דף|פרק|סימן|סעיף|הלכה) /g, '$1$2 ')).catch(() => []); if (h && h.index > 0) return [h]; }
  return [];
}
async function widen(w) { // נרדפות וצורות של אותה מילה
  const [a, r] = await Promise.all([dict.synonyms(w).catch(() => []), dict.roots(w).catch(() => [])]), f = r[0] ? await dict.forms(r[0], w, 6).catch(() => []) : [];
  return [...new Set([w, ...f.map(([x]) => x), ...a.slice(0, 2).map(([x]) => x)])].slice(0, 8);
}
// החלון שבתוך קטע ארוך שיש בו הכי הרבה מענייני השאלה
function window_(text, groups, size) {
  if (text.length <= size) return text; const at = [];
  groups.forEach((g, k) => { for (const w of g) for (const m of text.matchAll(new RegExp([...w].join('["\'׳״\u0591-\u05c7]*'), 'g'))) at.push([m.index, k]); });
  at.sort((x, y) => x[0] - y[0]); let from = 0, best = 0;
  for (const [i] of at) { const start = Math.max(0, i - 80), n = new Set(at.filter(([j]) => j >= start && j < start + size).map(([, k]) => k)).size; if (n > best) { best = n; from = start; } }
  if (from) from = text.indexOf(' ', from) + 1; return `${from ? '… ' : ''}${text.slice(from, from + size)}${from + size < text.length ? ' …' : ''}`;
}
const flat = async (id, n) => bare(await line(id, n)).replace(/\s+/g, ' ').trim();
async function gather(question, plans, strong) {
  const mine = words(question).slice(0, 5), found = new Map(), most = strong ? 9 : 6, size = strong ? 1100 : 650;
  const add = (hits, weight) => hits.forEach((h, i) => { const k = `${h.book.id}/${h.index}`, x = found.get(k) || { ...h, score: 0 }; x.score += weight / (8 + i); found.set(k, x); });
  const wide = await Promise.all(mine.map(widen)), run = async (groups, weight, loose) => add((await search(groups, { limit: 24, loose, key: loose ? '' : `ai${JSON.stringify(groups)}` })).hits, weight);
  if (wide.length) { await run(wide, 1.6); if (wide.length > 2) await run(wide, 1, true); }
  for (const p of plans) await run(p.map((w) => [w]), 1);
  const direct = await places(question), seen = new Set(), books = new Map(), out = [], key = [...wide, ...plans.flat().map((w) => [w])], list = [...found.values()].sort((a, b) => b.score - a.score).slice(0, 40);
  // הדירוג הסופי: כמה מהעניינים שבשאלה באמת מופיעים בקטע
  await Promise.all(list.map(async (h) => { h.text = await flat(h.book.id, h.index); const p = ` ${plain(h.text)} `; if (wide.length) h.score *= 1 + 2 * wide.filter((g) => g.some((w) => p.includes(w))).length / wide.length; }));
  for (const h of [...direct.map((d) => ({ ...d, page: true })), ...list.sort((a, b) => b.score - a.score)]) {
    if (out.length >= most) break; const n = books.get(h.book.id) || 0; if (n >= 3) continue;
    let text = h.text ?? await flat(h.book.id, h.index); for (let i = h.index + 1; text.length < (h.page ? size * 2 : 260) && i < h.index + (h.page ? 14 : 3); i++) text += ` ${await flat(h.book.id, i)}`;
    text = window_(text, key, h.page ? size * 2 : size).trim(); const k = plain(text).slice(0, 80); if (k.length < 8 || seen.has(k)) continue; seen.add(k); books.set(h.book.id, n + 1);
    out.push({ id: h.book.id, type: 'text', bookId: h.book.id, bookUid: `id:${h.book.id}`, index: h.index, title: await where(h.book, h.index), text });
  }
  return out;
}
// משפט נשאר רק אם מילותיו נמצאות במקור שהוא עצמו מציין
function check(text, sources) {
  const paragraphs = []; let removed = 0;
  for (const s of text.replace(/\*\*/g, '').split(/\n+|(?<=\][.;]?)\s+(?=[^[\s])/).map((x) => x.trim()).filter(Boolean)) {
    const ids = [...new Set([...s.matchAll(/\[([\d,\s]+)\]/g)].flatMap((m) => m[1].split(',').map(Number)))].filter((n) => sources[n - 1]), t = s.replace(/\s*\[[\d,\s]+\]/g, '').trim(); if (!t) continue;
    const src = ` ${plain(ids.map((n) => sources[n - 1].text).join(' '))} `, w = words(t), hit = w.filter((x) => src.includes(x) || (x.length > 3 && src.includes(x.slice(1)))).length;
    if (!ids.length || (w.length && hit / w.length < 0.45)) { removed++; continue; } paragraphs.push({ text: t, sources: ids, quotes: [] });
  }
  return { paragraphs, removed };
}
let line_ = Promise.resolve(); // שאלה אחת בכל פעם
export function ask(...a) { const run = line_.then(() => now(...a)); line_ = run.catch(() => {}); return run; }
async function now(question, history, onStep, signal) {
  clearTimeout(idle); const at = Date.now(), last = history.at(-1);
  try {
    onStep(child ? 'מתכנן את החיפוש' : 'טוען את המודל לזיכרון'); const [m] = await Promise.all([start(), library()]);
    onStep('מתכנן את החיפוש'); const about = last ? `${last.question}\n${question}` : question; let plans = [];
    try { plans = JSON.parse(await chat([{ role: 'system', content: PLAN }, { role: 'user', content: about }], { max: 120, schema: PLAN_SHAPE, signal })).searches.map((g) => [...new Set(g.flatMap(words))].slice(0, 4)).filter((g) => g.length > 1); } catch (e) { if (e.code) throw e; }
    onStep('מחפש בספרים'); const sources = await gather(about, plans, m.strong), steps = plans.map((p) => ({ kind: 'search', label: p.join(' ') }));
    const none = { question, paragraphs: [], near: sources.slice(0, 4), missing: [], removed: 0, scanned: sources.length, steps, model: 'local' }; none.sources = none.near; if (!sources.length) return none;
    onStep(`קורא ${sources.length} מקורות`);
    const text = await chat([{ role: 'system', content: RULES }, ...(last ? [{ role: 'user', content: last.question }, { role: 'assistant', content: last.paragraphs.map((p) => p.text).join(' ').slice(0, 700) || 'לא נמצאה תשובה במקורות.' }] : []),
      { role: 'user', content: `המקורות:\n${sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.text}`).join('\n\n')}\n\nהשאלה: ${question}` }], { max: m.strong ? 600 : 400, signal, onText: (t) => onStep(`כותב: ${t.replace(/\s+/g, ' ')}`) });
    const { paragraphs, removed } = check(text, sources); console.log(`ai ${Math.round((Date.now() - at) / 1000)}s ${sources.length} sources, ${paragraphs.length} kept, ${removed} removed`);
    if (!paragraphs.length) return none; const used = [...new Set(paragraphs.flatMap((p) => p.sources))];
    return { ...none, paragraphs: paragraphs.map((p) => ({ ...p, sources: p.sources.map((n) => used.indexOf(n) + 1) })), sources: used.map((n) => sources[n - 1]), near: [], removed };
  } finally { idle = setTimeout(stop, 15 * 60000); idle.unref(); } // אחרי רבע שעה בלי שאלות הזיכרון מתפנה
}
