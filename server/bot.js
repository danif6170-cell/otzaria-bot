// אותו בוט שבאוצריא, פועל בשרת. מפתח גמיני אינו יוצא מכאן.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { library, line, resolve, search, where } from './library.js';
const root = new URL('../bot/', import.meta.url), GUEST_KEY = (process.env.GEMINI_KEY || '').trim(), ADMIN_KEY = (process.env.GEMINI_KEY_ADMIN || '').trim();
// המפתח בתשלום הוא של המנהל בלבד. אורח לעולם אינו עובר אליו, גם כשהחינמי חסר או נגמר.
const keyFor = (guest) => (guest ? GUEST_KEY : ADMIN_KEY || GUEST_KEY);
const GEMINI = process.env.GEMINI_API || '';
const plainHtml = (h) => h.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
class DOMParser { parseFromString(html) { const textContent = plainHtml(String(html)); return { body: { textContent, innerText: textContent, querySelectorAll: () => [] }, querySelectorAll: () => [] }; } }
const window = {}; const box = vm.createContext({ window, DOMParser, setTimeout, clearTimeout, console, encodeURIComponent });
for (const f of ['settings.js', 'core.js']) vm.runInContext(readFileSync(new URL(f, root), 'utf8'), box, { filename: f });
export const enabled = (guest) => !!keyFor(guest);
const known = new Map();
export async function ask(question, history, guest, onStep, signal) {
  const allow = (b) => !(guest && b.lock), hit = async ({ book, index }) => ({ id: book.id, bookId: book.id, bookUid: `id:${book.id}`, type: 'text', source: 'library', title: book.title, index, text: '', reference: await where(book, index) });
  const call = (method, p) => {
    if (method === 'network.fetchStream') return (async function* () {
      const r = await fetch(GEMINI ? p.url.replace('https://generativelanguage.googleapis.com', GEMINI) : p.url, { method: p.method, headers: p.headers, body: p.body, signal: AbortSignal.timeout(120000) });
      yield { type: 'response', status: r.status }; yield { type: 'data', body: await r.text() };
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
  const key = keyFor(guest); let k = known.get(key);
  if (!k || Date.now() - k.at > 864e5) known.set(key, k = { models: await bot.listModels(key), at: Date.now() });
  return bot.ask({ key, model: 'auto', models: k.models, style: '', depth: 0 }, question, history, { onStep, signal, reply: history.length > 0 });
}
