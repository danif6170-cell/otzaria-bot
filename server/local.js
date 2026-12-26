// שאלה לספרים בלי אינטרנט: מודל קטן שרץ על המחשב עצמו, גם בלי כרטיס מסך. הוא עונה רק מתוך הקטעים שהחיפוש מצא.
import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { bare, library, cut, line, plain, resolve, search, spellings, spots, where } from './library.js';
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
// שאלה בלשון ימינו, בלשון הגמרא
const SPEAK = [[/(מאיזה|מאיזו) (זמן|שעה)|ממתי|מאיזה זמן/g, 'מאימתי'], [/כמה (זמן|שנים)/g, 'שנים'], [/בלי (ידיעתו|רשותו|דעתו|רשות|ידיעה)/g, 'שלא מדעת'], [/מה ההבדל בין/g, '']];
const ASK = new Set('מה מהו מהי מהם מהן מי מתי איפה היכן איך כיצד כמה למה מדוע האם איזה איזו אילו הדין דין דינו הדינים ההלכה הלכה לפי על של את אם או גם רק כל עם בין לבין בלי יש אין זה זו זאת הוא היא הם הן לו לה להם שלו שלה כדי כאשר כשהוא שתהיה יהיה תהיה להיות צריך צריכה צריכים אפשר מותר אסור ומה ומי ומתי ומדוע ולמה ואיך וכמה הסבר תסביר ספר מביא כתוב כתב אומר אומרים אמר דעת לדעת שיטת הבדל ההבדל טעם הטעם מקור המקור עניין בעניין לגבי אותו אותה אדם אני לי לא כן אבל אז אחרי לפני בתוך דבר הזה הזאת מאיזה מאיזו באיזה באיזו לפיו מהם זהו זוהי שיש שאין שהוא שהיא כך כמו'.split(' '));
const PLAN = 'אתה עוזר לחפש בספרי הש"ס והפוסקים. לשאלה של הלומד החזר עד שלושה חיפושים. כל חיפוש הוא שתיים או שלוש מילים בודדות שמופיעות בלשון הגמרא או הפוסקים עצמם, ולא בלשון ימינו. דוגמה: לשאלה "מתי אדם מוותר על אבדה שלא ידע עליה" החיפושים הם ["יאוש","שלא","מדעת"], ["אבידה","יאוש"], ["מתייאש","בעלים"].';
const PLAN_SHAPE = { type: 'object', properties: { searches: { type: 'array', maxItems: 3, items: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'string', maxLength: 24 } } } }, required: ['searches'] };
// המודל אינו מנסח, כי בניסוח מודל קטן הופך לפעמים את הדין. הוא מצביע על השורות שעונות, והן מוצגות בלשון המקור
const PICK = 'לפניך שאלה של לומד, ושורות ממוספרות מתוך ספרים. בחר את השורות שבהן כתובה התשובה עצמה לשאלה, ורק אותן: עד חמש שורות, החשובה ביותר קודם. שורה שרק מזכירה את הנושא ואינה עונה אינה מתאימה. אם אף שורה אינה עונה על השאלה, החזר רשימה ריקה.';
const PICK_SHAPE = { type: 'object', properties: { lines: { type: 'array', maxItems: 5, items: { type: 'integer' } } }, required: ['lines'] };
function rows(sources) { // שורה היא משפט או שניים, כדי שהציטוט יהיה מובן
  const out = []; sources.forEach((s, i) => { let now = ''; const put = () => { if (plain(now).length > 3) out.push({ source: i + 1, text: now.trim() }); now = ''; };
    for (const x of s.text.split(/(?<=[.:?!])\s+/)) { if (now && now.length + x.length > 230) put(); now += `${now ? ' ' : ''}${x}`; if (now.length > 110) put(); while (now.length > 330) { const k = now.lastIndexOf(' ', 240); out.push({ source: i + 1, text: now.slice(0, k) }); now = now.slice(k + 1); } } put(); });
  return out;
}
const only = (w) => plain(w).replace(/[^א-ת]/g, '');
const words = (t) => [...new Set(plain(t).split(' ').map(only).filter((w) => w.length > 1 && !ASK.has(w)))];
// "תוספות בבא מציעא דף כא" שנכתב בתוך השאלה
async function places(question) {
  const w = question.replace(/[?,;!]/g, ' ').split(/\s+/).filter(Boolean), at = w.findIndex((x) => /^ב?(דף|פרק|סימן|סעיף|הלכה)$/.test(x)); if (at < 1 || !w[at + 1]) return [];
  for (let from = Math.max(0, at - 6); from < at; from++) for (const to of [at + 4, at + 3, at + 2]) { const [h] = await resolve(w.slice(from, to).join(' ').replace(/(^| )ב(דף|פרק|סימן|סעיף|הלכה) /g, '$1$2 ')).catch(() => []); if (h && h.index > 0) return [h]; }
  return [];
}
const SAME = [['אשה', 'נשים', 'האשה'], ['איש', 'אנשים'], ['קטן', 'קטנים'], ['מברכים', 'מברכין', 'מברך', 'ברכה', 'ברכת'], ['קוראים', 'קורין', 'קורא', 'קריאת'], ['כזית', 'זית', 'כזיתים'], ['שיעור', 'שיעורו', 'שיעורן', 'שעור'], ['שנים', 'שנה'], ['מאימתי', 'אימתי'], ['לשאול', 'שואל', 'השואל', 'שאל', 'שאלה'], ['להחזיק', 'החזיק', 'מחזיק', 'חזקה', 'חזקת', 'חזקתו']];
const often = async (w) => (await dict.similar(w).catch(() => null))?.count || 0;
async function stem(w) { // "ביאוש" הוא יאוש, "בתפילין" הוא תפילין
  if (w.length < 5 || !/^[בלהו]/.test(w)) return w; const x = w.slice(1), [a, b] = await Promise.all([often(w), often(x)]); return b > a && !SAME.some((g) => g.includes(w)) ? x : w;
}
async function widen(w) { // כתיב אחר וצורות נפוצות של אותה מילה
  const same = SAME.find((g) => g.includes(w)) || [], [r] = await dict.roots(w).catch(() => []), f = r && w.length > 3 ? await dict.forms(r, w, 5).catch(() => []) : [];
  return [...new Set([w, ...same, ...spellings(w).slice(0, 4), ...f.map(([x]) => x)])].slice(0, 9);
}
// מקורות היסוד קודמים לאחרונים, כי מהם התשובה ברורה וקצרה
const CORE = /^(משנה תורה|שולחן ערוך|טור|משנה ברורה|קיצור שולחן ערוך|ערוך השולחן|חיי אדם)(,| |$)/, prior = (b) => (b.basic >= 7 ? 1.5 : CORE.test(b.title) ? 1.45 : b.basic ? 1.2 : 1);
// החלון שבתוך קטע ארוך שיש בו הכי הרבה מענייני השאלה
function window_(text, groups, size) {
  if (text.length <= size) return text; const at = [];
  groups.forEach((g, k) => { for (const w of g) for (const m of text.matchAll(new RegExp([...w].join('["\'׳״\u0591-\u05c7]*'), 'g'))) at.push([m.index, k]); });
  at.sort((x, y) => x[0] - y[0]); let from = 0, best = 0;
  for (const [i] of at) { const start = Math.max(0, i - 80), n = new Set(at.filter(([j]) => j >= start && j < start + size).map(([, k]) => k)).size; if (n > best) { best = n; from = start; } }
  if (from) from = text.indexOf(' ', from) + 1; return `${from ? '… ' : ''}${text.slice(from, from + size)}${from + size < text.length ? ' …' : ''}`;
}
const flat = async (id, n) => bare(await line(id, n)).replace(/\s+/g, ' ').trim();
const flatten = (t) => t.replace(/[\u0591-\u05bd\u05bf-\u05c7]/g, '');
export async function gather(question, plans, strong) {
  const said = SPEAK.reduce((t, [a, b]) => t.replace(a, b), question), mine = [...new Set(await Promise.all(words(said).slice(0, 7).map(stem)))].slice(0, 6), found = new Map(), most = strong ? 9 : 6, size = strong ? 1100 : 600, wide = await Promise.all(mine.map(widen));
  const weigh = new Map(await Promise.all(mine.map(async (w) => [w, Math.max(0.4, 7 - Math.log10(1 + (await often(w))))]))), extra = [...new Set(plans.flat())].filter((w) => !wide.some((g) => g.includes(w))).slice(0, 5);
  const groups = [...wide, ...extra.map((w) => [w])], worth = [...mine.map((w) => weigh.get(w)), ...extra.map(() => 1.2)], full = mine.reduce((n, w) => n + weigh.get(w), 0) || 1;
  const run = async (g, core, limit = 30) => { for (const h of (await search(g, { limit, per: 8, key: `ai${core}${JSON.stringify(g)}`, allow: core ? (b) => prior(b) > 1.4 : undefined })).hits) found.set(`${h.book.id}/${h.index}`, h); };
  if (wide.length) { await run(wide, true); await run(wide, false); }
  const strongest = mine.map((_, i) => i).sort((a, b) => worth[b] - worth[a]).slice(0, 4); // צירופים של שתי מילים, מהנדירות שבשאלה
  for (let i = 0; i < strongest.length; i++) for (let j = i + 1; j < strongest.length; j++) await run([wide[strongest[i]], wide[strongest[j]]], true);
  for (const p of plans) { const g = p.map((w) => wide.find((x) => x.includes(w)) || [w]); await run(g, true, 20); await run(g, false, 12); }
  // הציון: כמה מענייני השאלה נמצאים יחד בתוך קטע קצר אחד
  const list = await Promise.all([...found.values()].map(async (h) => {
    h.text = flatten(await flat(h.book.id, h.index)); const t = cut(h.text), at = groups.flatMap((g, k) => spots(t, g, false).map(([i]) => [i, k])).sort((a, b) => a[0] - b[0]); let best = 0;
    for (let i = 0; i < at.length; i++) { const seen = new Set(); let v = 0; for (let j = i; j < at.length && at[j][0] - at[i][0] < 45; j++) if (!seen.has(at[j][1])) { seen.add(at[j][1]); v += worth[at[j][1]] * (at[j][0] - at[i][0] < 14 ? 1 : 0.7); } if (v > best) best = v; }
    h.score = (best / full) * prior(h.book) * (t.length < 5 ? 0.3 : t.length < 200 ? 1.1 : 1); return h;
  }));
  const direct = await places(question), seen = new Set(), books = new Map(), out = [];
  for (const h of [...direct.map((d) => ({ ...d, page: true })), ...list.sort((a, b) => b.score - a.score)]) {
    if (out.length >= most) break; const n = books.get(h.book.id) || 0; if (n >= 3) continue;
    let text = h.text ?? flatten(await flat(h.book.id, h.index)); for (let i = h.index + 1; text.length < (h.page ? size * 2 : 320) && i < h.index + (h.page ? 14 : 3); i++) text += ` ${flatten(await flat(h.book.id, i))}`;
    text = window_(text, groups, h.page ? size * 2 : size).trim(); const k = plain(text).slice(0, 80); if (k.length < 8 || seen.has(k)) continue; seen.add(k); books.set(h.book.id, n + 1);
    out.push({ id: h.book.id, type: 'text', bookId: h.book.id, bookUid: `id:${h.book.id}`, index: h.index, title: await where(h.book, h.index), text });
  }
  return out;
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
    const all = rows(sources); let from = 0; const shown = all.map((r, i) => `${r.source !== from ? `\n${sources[(from = r.source) - 1].title}\n` : ''}${i + 1}. ${r.text}`).join('\n');
    const got = JSON.parse(await chat([{ role: 'system', content: PICK }, { role: 'user', content: `${shown}\n\nהשאלה: ${about}` }], { max: 60, schema: PICK_SHAPE, signal })).lines, ids = [...new Set(got)].filter((n) => all[n - 1]); console.log(`ai ${Math.round((Date.now() - at) / 1000)}s ${all.length} lines, picked ${ids}`);
    if (!ids.length) return none; const used = [...new Set(ids.map((n) => all[n - 1].source))]; // שורות סמוכות מאותו מקור מחוברות
    const paragraphs = used.map((k, i) => { const l = ids.filter((n) => all[n - 1].source === k).sort((a, b) => a - b), quotes = []; for (const n of l) { if (l.includes(n - 1)) quotes.at(-1).text += ` ${all[n - 1].text}`; else quotes.push({ source: i + 1, text: all[n - 1].text }); } return { text: sources[k - 1].title, sources: [], quotes }; });
    return { ...none, paragraphs, sources: used.map((n) => sources[n - 1]), near: sources.filter((_, i) => !used.includes(i + 1)), found: true };
  } finally { idle = setTimeout(stop, 15 * 60000); idle.unref(); } // אחרי רבע שעה בלי שאלות הזיכרון מתפנה
}
