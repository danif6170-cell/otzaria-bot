// אותו בוט שבאוצריא, פועל בשרת. מפתח גמיני אינו יוצא מכאן.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { gather, original } from './wide.js';
import { material } from './explain.js';
import { repair } from './words.js';
import { library, line, resolve, search, where } from './library.js';
const root = new URL('../bot/', import.meta.url), FREE_KEY = (process.env.GEMINI_KEY || '').trim(), PAID_KEY = (process.env.GEMINI_KEY_ADMIN || '').trim();
// המפתח בתשלום משמש את המנהל, ושאלות של אורחים שהמנהל אישר. מהחינמי לעולם לא עוברים אליו לבד.
const GEMINI = process.env.GEMINI_API || '';
const plainHtml = (h) => h.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
class DOMParser { parseFromString(html) { const textContent = plainHtml(String(html)); return { body: { textContent, innerText: textContent, querySelectorAll: () => [] }, querySelectorAll: () => [] }; } }
const window = {}; const box = vm.createContext({ window, DOMParser, setTimeout, clearTimeout, console, encodeURIComponent });
for (const f of ['settings.js', 'core.js']) vm.runInContext(readFileSync(new URL(f, root), 'utf8'), box, { filename: f });
export const free = () => !!FREE_KEY, paid = () => !!PAID_KEY;
const known = new Map();
// הקריאה מהדף היא של אותו קטע, ולא של שכנו: משווים בלי האותיות שהזיהוי מחליף
const alike = (a, b) => { const same = { ה: 'כ', ב: 'כ', ח: 'ת', ם: 'ס', ט: 'ס', ן: 'ו', ז: 'ו', ד: 'ר', ך: 'ר' }, two = (t) => { const s = [...t].filter((c) => /[א-ת]/.test(c)).map((c) => same[c] || c).join(''); return [s.length, new Set([...s].slice(1).map((c, i) => s[i] + c + (s[i + 2] || '')))]; }, [n, x] = two(a), [m, y] = two(b); if (!m || m < n * 0.5 || m > n * 1.8 + 20) return false; let k = 0; for (const c of x) if (y.has(c)) k++; return k / x.size > 0.35; };
// קודם תיקון לפי מילון הספרייה, ואז הגהה של הבינה מול התמונה. אם הבינה לא ענתה, נשאר התיקון של המילון
async function proof(b, cfg, p, signal) {
  const clean = async (t) => { if (!t) return ''; const r = await repair(t); return r.bad > 1 && r.share > 0.03 ? r.text : t; }, first = p.text ? await repair(p.text) : { text: '' };
  const r = await b.read(cfg, { ...p, text: first.text }, signal).catch((e) => { if (['aborted', 'key'].includes(e.code)) throw e; return null; });
  if (r?.text && (!first.text || alike(first.text, r.text))) return { head: r.head, unclear: r.unclear, before: await clean(r.before), text: await clean(r.text), after: await clean(r.after) };
  return first.text ? { head: '', unclear: '', before: '', after: '', text: first.text, partly: true } : null;
}
// קריאת תמונה של קטע מסריקה, לחלון "סמן קטע"
let reader = null;
export async function readShot({ text, where, images }) {
  reader ||= window.OtzariaBot.createBot((method, p) => (async function* () { const r = await fetch(GEMINI ? p.url.replace('https://generativelanguage.googleapis.com', GEMINI) : p.url, { method: p.method, headers: p.headers, body: p.body, signal: AbortSignal.timeout(p.timeoutMs || 60000) }), body = await r.text(); yield { type: 'response', status: r.status }; yield { type: 'data', body }; })());
  let k = known.get(FREE_KEY); if (!k || Date.now() - k.at > 864e5) known.set(FREE_KEY, k = { models: await reader.listModels(FREE_KEY), at: Date.now() });
  const r = await proof(reader, { key: FREE_KEY, model: 'auto', models: k.models, fast: true }, { text, where, images }, { aborted: false });
  return r && { text: r.text, unclear: r.unclear, partly: !!r.partly };
}
// אילו מהספרים שנמצאו עוסקים בקטע. עשרים מקומות בכל קריאה
let sifter = null;
export async function sift(p, pay) {
  sifter ||= window.OtzariaBot.createBot((method, p) => (async function* () { const r = await fetch(GEMINI ? p.url.replace('https://generativelanguage.googleapis.com', GEMINI) : p.url, { method: p.method, headers: p.headers, body: p.body, signal: AbortSignal.timeout(p.timeoutMs || 60000) }), body = await r.text(); yield { type: 'response', status: r.status }; yield { type: 'data', body }; })());
  const key = pay ? PAID_KEY : FREE_KEY; let k = known.get(key); if (!k || Date.now() - k.at > 864e5) known.set(key, k = { models: await sifter.listModels(key), at: Date.now() });
  return sifter.sift({ key, model: 'auto', models: k.models, fast: !pay }, p, { aborted: false });
}
export async function ask(question, history, { guest, pay, more, passage }, onStep, signal) {
  const allow = (b) => !(guest && b.lock), hit = async ({ book, index }) => ({ id: book.id, bookId: book.id, bookUid: `id:${book.id}`, type: 'text', source: 'library', title: book.title, index, text: '', reference: await where(book, index) });
  const tries = [];
  const call = (method, p) => {
    if (method === 'network.fetchStream') return (async function* () {
      const at = Date.now(), model = /models\/([^:?]+):/.exec(p.url)?.[1], done = (note) => { if (model) tries.push([model, note, Math.round((Date.now() - at) / 1000)]); };
      let r, body; try { r = await fetch(GEMINI ? p.url.replace('https://generativelanguage.googleapis.com', GEMINI) : p.url, { method: p.method, headers: p.headers, body: p.body, signal: AbortSignal.timeout(p.timeoutMs || 60000) }); body = await r.text(); } catch (e) { done(/timeout/i.test(e.message) ? 'לא סיים בזמן' : 'אין חיבור'); throw e; }
      done(r.status === 200 ? 'ענה' : r.status === 429 ? 'נגמרה המכסה' : r.status >= 500 ? 'עמוס' : `שגיאה ${r.status}`);
      yield { type: 'response', status: r.status }; yield { type: 'data', body };
    })();
    if (method === 'search.query') return (async function* () {
      const words = p.query.split(' '), groups = words.map((w, i) => [w, ...((p.alternativeWords || {})[i] || [])]);
      const r = await search(groups, { limit: p.limit, loose: p.wordMatchMode === 'mostWords', allow });
      yield { results: await Promise.all(r.hits.map(hit)), total: r.total };
    })();
    return (async () => {
      if (method === 'library.resolveRef') return { success: true, data: await Promise.all((await resolve(p.ref)).filter((x) => allow(x.book)).map(hit)) };
      if (method === 'reader.getSectionTextMap') { const b = (await library()).byId.get(p.bookId); return { success: true, data: { renderedText: b && allow(b) ? await line(p.bookId, p.sectionIndex) : '' } }; }
      return { success: false, error: { code: 'unknown', message: method } };
    })();
  };
  const bot = window.OtzariaBot.createBot(call);
  const key = pay ? PAID_KEY : FREE_KEY; let k = known.get(key);
  if (!k || Date.now() - k.at > 864e5) known.set(key, k = { models: await bot.listModels(key), at: Date.now() });
  if (passage) {
    const cfg = { key, model: 'auto', models: k.models, fast: !pay }; let said = '', note = '';
    if (passage.images.length || (await repair(passage.text)).share > 0.06) {
      onStep(passage.images.length ? 'קורא את הדף מהסריקה עצמה' : 'מתקן את הטקסט המשובש');
      const r = await proof(bot, cfg, passage, signal); said = r.text; if (r.unclear) note = `מילים שלא נקראו היטב בסריקה: ${r.unclear}`; else if (r.partly) note = 'הבינה לא הצליחה לקרוא את הדף עצמו, והטקסט תוקן לפי מילון בלבד. ייתכן שנשארו בו טעויות של זיהוי.';
      const page = passage.context && !r.before && !r.after ? (await repair(passage.context)).text : ''; passage = { ...passage, text: r.text, where: [passage.where, r.head].filter(Boolean).join(', '), context: page || `${r.before} ${r.text} ${r.after}`.trim(), fixed: true };
      delete passage.images;
    }
    if (!passage.by && passage.book) passage.by = (await library()).byId.get(passage.book)?.author || '';
    const m = await material(passage, { allow }); // קודם מוצאים את הקטע בספר, כדי לדעת על מה הוא נכתב
    const turn = await bot.explain(cfg, { ...m.passage, note, by: passage.by }, { material: m.collect, onStep, signal });
    for (const p of turn.paragraphs) for (const q of p.quotes) q.text = await original(q.text, turn.sources[q.source - 1]).catch(() => q.text);
    return { tries, ...turn, passage: m.passage.text, by: passage.by, ...(said ? { said } : {}) };
  }
  if (!more && history.some((h) => h.explain)) {
    const cfg = { key, model: 'auto', models: k.models, fast: !pay }, turn = await bot.follow(cfg, question, history, signal, onStep).catch((e) => { if (['aborted', 'key', 'quota'].includes(e.code)) throw e; return null; });
    if (turn) return { tries, ...turn };
  }
  const wide = async (plan, have, step, sig, reply) => gather({ ...plan, seen: [...(more?.seen || []), ...have.map((s) => `${s.bookId}|${s.index}`)], allow, most: reply ? 45 : 170, scanned: reply ? 12 : 45 }, step, sig);
  const turn = await bot.ask({ key, model: 'auto', models: k.models, style: '', depth: 0, fast: !pay }, question, more ? [] : history, { onStep, signal, reply: !more && history.length > 0, gather: wide, more });
  for (const p of turn.paragraphs) for (const q of p.quotes) q.text = await original(q.text, turn.sources[q.source - 1]).catch(() => q.text);
  for (const s of turn.also || []) if (s.text.length > 420) s.text = `${s.text.slice(0, s.text.lastIndexOf(' ', 420))}…`;
  if (turn.also) { const order = [...new Set(turn.also.map((s) => s.area))]; turn.also.sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area)); }
  return { tries, ...turn, did: [...(more?.did || []), ...turn.steps.map((s) => s.label)] };
}
