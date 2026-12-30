// איסוף רחב לשאלה: כל ספרי אוצריא, המפרשים שעל המקומות המרכזיים, וכל ספרי היברובוקס.
import { gunzipSync } from 'node:zlib';
import { bare, cut, library, line, packed, plain, resolve, search, spellings, spots, where } from './library.js';
import * as scans from './scans.js';
import { similar } from './words.js';
export const flat = async (id, n) => bare(await line(id, n)).normalize('NFC').replace(/[\u0591-\u05bd\u05bf-\u05c7]/g, '').replace(/\s+/g, ' ').trim();
const TOPS = ['משנה', 'תוספתא', 'תלמוד בבלי', 'תלמוד ירושלמי', 'מדרש', 'הלכה', 'שות', 'תנך', 'מחשבת ישראל', 'ספרי מוסר', 'חסידות', 'קבלה'];
let areas; // לאיזה מדור שייך כל ספר, כדי שהתשובה לא תבוא ממדור אחד
const area = async (book) => { if (!areas) { const { cats } = JSON.parse(gunzipSync(await packed('texts', 'library.gz'))), m = new Map(cats.map((c) => [c[0], c])); areas = new Map(cats.map((c) => { let x = c; while (m.get(x[1])) x = m.get(x[1]); return [c[0], plain(x[2])]; })); } return areas.get(book.cat) || ''; };
// החלק של הקטע שבו מילות החיפוש סמוכות זו לזו, והציון שלו
export function focus(text, plans, size) {
  const words = cut(text); let best = { score: 0, at: 0, plan: -1 };
  for (const [p, groups] of plans.entries()) {
    const at = groups.flatMap((g, k) => spots(words, g, false).map(([i]) => [i, k])).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < at.length; i++) { const seen = new Set([at[i][1]]); let v = 1; for (let j = i + 1; j < at.length && at[j][0] - at[i][0] < 45; j++) if (!seen.has(at[j][1])) { seen.add(at[j][1]); v += at[j][0] - at[i][0] < 15 ? 1 : 0.7; } v = (v / groups.length) * (0.7 + 0.1 * Math.min(4, groups.length)); if (v > best.score) best = { score: v, at: at[i][0], plan: p }; }
  }
  if (text.length > size) { const part = best.at / (words.length || 1); let from = Math.max(0, Math.min(text.length - size, Math.floor(text.length * part) - Math.floor(size * 0.35))); if (from) from = text.indexOf(' ', from) + 1; const end = from + size >= text.length ? text.length : text.lastIndexOf(' ', from + size); text = text.slice(from, end); }
  return { score: best.score, text, plan: best.plan };
}
export const linkKinds = async () => JSON.parse(await packed('links', 'kinds.json'));
// המפרשים שעל השורה, והספרים שהביאו אותה
async function linked(book, n) {
  let d; try { d = JSON.parse(gunzipSync(await packed('links', `l/${String(book.id % 100).padStart(2, '0')}/${book.id}/${Math.floor(n / 1000)}.gz`))); } catch { return []; }
  const kinds = await linkKinds(), { byId } = await library(), out = [];
  for (const [l, id, at, k] of [...d.o, ...d.i]) if (l === n && byId.get(id)) out.push({ book: byId.get(id), index: at, close: /COMMENTARY|TARGUM/.test(kinds[k] || '') });
  return out;
}
let titles; // שם ומחבר של ספרי היברובוקס
const hbBook = async (id) => { titles ||= new Map(gunzipSync(await packed('catalog', 'hebrewbooks.gz')).toString('utf8').split('\n').map((l) => { const [n, title, by] = l.split('\t'); return [Number(n), [title || '', by || '']]; })); return titles.get(id); };
const author = (t) => { const p = t.split(' - ').filter((x) => x && !/^[\d\s?-]+$/.test(x)); return p.length >= 2 ? `${p[1].trim()} ${p[0].trim()}` : p.join('').trim(); };
const root = (t) => plain(t.split(/\s[-–]\s|<|\(/)[0]).replace(/ (?:חלק|כרך) .*$/, '');
const deep = async (list, n, f) => { const out = []; for (let i = 0; i < list.length; i += n) out.push(...await Promise.all(list.slice(i, i + n).map(f))); return out; };
// הציטוט כפי שהוא בספר, עם הניקוד. למודל נשלח טקסט בלי ניקוד, כדי שייכנסו יותר מקורות
export async function original(quote, s) {
  if (s.type !== 'text') return quote; const strip = (t) => plain(t).replace(/[^א-תa-z0-9]/gi, ''), want = plain(quote).split(' ').map(strip).filter(Boolean); if (/\.{3}|…/.test(quote) || !want.length) return quote;
  for (let i = s.index; i < s.index + 26; i++) { const t = bare(await line(s.bookId, i).catch(() => '')).replace(/\s+/g, ' '), w = [...t.matchAll(/[^\s\u05be\u2013\u2014-]+/g)].map((m) => [strip(m[0]), m.index, m.index + m[0].length]).filter((x) => x[0]); for (let a = 0; a + want.length <= w.length; a++) if (want.every((x, k) => w[a + k][0] === x)) return t.slice(w[a][1], w[a + want.length - 1][2]); if (i - s.index > 4 && s.text.length < 1300) break; }
  return quote;
}
/** plans: רשימת חיפושים, וכל חיפוש הוא קבוצות של מילים חלופיות. seen: מקומות שכבר הובאו. */
export async function gather({ refs = [], searches = [], seen = [], most = 110, scanned = 35, allow = () => true, size = 850 }, onStep = () => {}, signal = {}) {
  const { byTitle } = await library(), old = new Set(seen), found = new Map(), steps = [], stop = () => { if (signal.aborted) throw Object.assign(new Error('הפעולה נעצרה'), { code: 'aborted' }); };
  const plans = searches.map((s) => s.groups.map((g) => [...new Set(g.words.flatMap((w) => (/\s/.test(w) ? [w] : [w, ...spellings(w).slice(1, 4)])))])), need = searches.map((s, i) => plans[i].filter((_, k) => !s.groups[k].optional));
  const key = (id, n) => `${id}|${n}`, put = (h, more = 0) => { const k = key(h.book.id, h.index); if (old.has(k) || !allow(h.book)) return; const x = found.get(k) || { ...h, bonus: 0 }; x.bonus = Math.max(x.bonus, more); found.set(k, x); return x; };
  // היברובוקס נבדק במקביל, כי רוב הזמן שם הוא המתנה לרשת
  const hb = new Map(), some = Math.min(3, plans.length), end = Date.now() + 80000, scansDone = !scanned ? null : (async () => {
    // בהיברובוקס מחפשים את החיפושים עם המילים הנדירות ביותר. חיפוש של מילים נפוצות מחזיר שם רק עמודים שאינם קשורים
    const rare = await Promise.all(need.map(async (groups, i) => { let v = 0; for (const g of groups) { let n = 1; for (const w of g.slice(0, 4)) n += /\s/.test(w) ? 50 : (await similar(w).catch(() => null))?.count || 0; v += Math.max(0, 14 - Math.log2(n)); } return [groups.length > 1 ? v : v / 2, i]; }));
    for (const [, i] of rare.sort((a, b) => b[0] - a[0]).slice(0, some)) if (Date.now() < end && !signal.aborted) try {
      const r = await scans.search(need[i], { limit: 60, key: `w${JSON.stringify(need[i])}` }); r.hits.forEach((h, k) => { const id = `${h.book}|${h.page}`; if (!old.has(`hb-${id}`)) { const x = hb.get(id) || { ...h, n: 0 }; x.n += 1 / (8 + k); hb.set(id, x); } }); steps.push({ kind: 'search', label: `היברובוקס: ${searches[i].label}`, total: r.total });
    } catch (e) { console.error('wide hb', e.message); }
  })();
  const began = Date.now(); for (const ref of refs) { stop(); const [h] = await resolve(ref).catch(() => []); if (h) put({ ...h, page: true }, 1.2); steps.push({ kind: 'ref', label: ref, found: !!h }); }
  for (let i = 0; i < plans.length; i++) {
    stop(); onStep(`מחפש באוצריא: ${searches[i].label || plans[i][0][0]} (${i + 1} מתוך ${plans.length})`); let total = 0;
    const run = async (groups, o = {}) => { const r = await search(groups, { limit: i < 2 ? 220 : 70, per: 5, first: i < 2 ? 300 : 110, allow, key: `w${JSON.stringify([groups, o])}`, ...o }); r.hits.forEach((h) => put(h)); total = Math.max(total, r.total); return r.hits.length; };
    const n = await run(need[i]); const late = Date.now() - began > 60000; if (!late && need[i].length < plans[i].length) await run(plans[i]); if (!late && n < 25 && need[i].length > 2) await run(need[i], { loose: true });
    steps.push({ kind: 'search', label: searches[i].label, total });
  }
  const score = async (h) => { h.full ??= await flat(h.book.id, h.index); const f = focus(h.full, plans, size); h.area ??= await area(h.book); h.score = f.score * (h.book.basic >= 7 ? 1.25 : h.book.basic ? 1.1 : 1) + h.bonus; h.text = f.text; h.plan = f.plan; return h; };
  onStep(`קורא ${found.size} קטעים מספרי אוצריא`); stop(); await deep([...found.values()], 24, score);
  // סביב המקומות המרכזיים: מפרשים, ומי שהביא את הדברים
  const heart = [...found.values()].sort((a, b) => b.score - a.score).filter((h) => h.book.basic >= 7 || /^(משנה|תלמוד|תנך|הלכה|מדרש)/.test(h.area)).slice(0, 10), fresh = [];
  for (const h of heart) for (const x of (await linked(h.book, h.index)).slice(0, 160)) { const k = key(x.book.id, x.index); if (found.has(k)) { found.get(k).bonus = Math.max(found.get(k).bonus, 0.25); continue; } const y = put(x, x.close ? 0.45 : 0.2); if (y) fresh.push(y); }
  if (fresh.length) { onStep(`קורא ${fresh.length} מפרשים על המקומות המרכזיים`); stop(); await deep(fresh, 24, score); }
  const out = [], bags = [], same = (t) => { const w = new Set(plain(t).split(' ').filter((x) => x.length > 2)); if (w.size < 4) return true; const hit = bags.some((b) => { let n = 0; for (const x of w) if (b.has(x)) n++; return n / w.size > 0.82; }); if (!hit) bags.push(w); return hit; };
  const books = new Map(), sections = new Map(), pool = [...found.values()].filter((h) => h.page || h.score >= 0.55);
  for (const h of pool) h.now = h.score;
  while (out.length < most && pool.length) { // כל מקור נוסף מאותו ספר או מאותו מדור שוקל פחות, כדי שיגיעו גם האחרים
    let b = 0; for (let i = 1; i < pool.length; i++) if (pool[i].now > pool[b].now) b = i; const h = pool.splice(b, 1)[0], n = books.get(h.book.id) || 0; if (n >= 4) continue; if (!h.page && same(h.full.slice(0, 900))) continue;
    if (h.page || h.full.length < 260) { let t = h.page ? h.full : h.text, k = h.index + 1; const max = h.page ? 2600 : 420; for (; t.length < max && k < h.index + (h.page ? 25 : 3); k++) { const x = await flat(h.book.id, k).catch(() => ''); if (h.page && /^דף [א-ת"']{1,6} ?[.:]?$/.test(x)) break; t += ` ${x}`; } h.text = t.slice(0, max + 400); }
    out.push({ id: h.book.id, type: 'text', bookId: h.book.id, bookUid: `id:${h.book.id}`, index: h.index, area: h.area, reference: await where(h.book, h.index), text: h.text }); books.set(h.book.id, n + 1); sections.set(h.area, (sections.get(h.area) || 0) + 1);
    for (const x of pool) if (x.book.id === h.book.id) x.now *= 0.8; else x.now *= (x.area === h.area ? 0.985 : 1) * (x.plan === h.plan ? (h.plan < 2 ? 0.998 : 0.975) : 1); // גם חיפוש אחד לא ידחק את האחרים
  }
  if (scansDone) { onStep('משלים את החיפוש בהיברובוקס'); await scansDone; stop(); }
  // מהדורות של ספרים שכבר יש באוצריא אינן מובאות שוב
  const pages = [...hb.values()].map((h) => { const f = focus(h.text.normalize('NFC'), plans, size + 150); return { ...h, text: f.text, near: f.score, score: f.score + h.n }; }).filter((h) => h.near >= 0.75).sort((a, b) => b.score - a.score), per = new Map(); let n = 0;
  for (const h of pages) { if (n >= scanned) break; const [title, by] = await hbBook(h.book) || ['']; const r = root(title); if (!title || byTitle.has(r) || (per.get(r) || 0) >= 2 || /^(תלמוד בבלי|שס|משניות|סידור|מחזור)/.test(r) || same(h.text)) continue; per.set(r, (per.get(r) || 0) + 1); n++; out.push({ id: h.book, type: 'external', bookId: `hb-${h.book}`, bookUid: `hb-${h.book}`, index: h.page, area: 'היברובוקס', reference: [title, author(by), `עמוד ${h.page}`].filter(Boolean).join(', '), text: h.text }); }
  out.forEach((s, i) => { s.rank = s.type === 'external' ? 20 + i / 4 : i; }); const place = (s) => { const k = TOPS.indexOf(s.area); return s.type === 'external' ? 99 : k < 0 ? 50 : k; };
  return { sources: out.sort((a, b) => place(a) - place(b) || a.rank - b.rank), steps };
}
