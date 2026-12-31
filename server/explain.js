// החומר להסבר קטע אחד: הקטע בהקשרו, מה שהמחבר עומד עליו, רש"י ותוספות של המקום, והמקומות שהוא מזכיר
import { gunzipSync } from 'node:zlib';
import { flat, focus, linkKinds } from './wide.js';
import { cut, library, packed, plain, resolve, search, where } from './library.js';
const TOP = /^(תנ"ך|תורה|משנה|תלמוד|הלכה)/, HEAD = /^(דף|פרק|סימן|סעיף|הלכה|משנה|פסוק|הלכות) ?[א-ת"'׳״ ]{1,14}[.:]?$/;
// הקישורים של שורה: מה היא מבארת, מי מבאר אותה, ומה היא מזכירה
async function links(book, n) {
  let d; const none = { base: [], on: [], cites: [] }; try { d = JSON.parse(gunzipSync(await packed('links', `l/${String(book.id % 100).padStart(2, '0')}/${book.id}/${Math.floor(n / 1000)}.gz`))); } catch { return none; }
  const kinds = await linkKinds(), { byId } = await library(), close = (k) => /COMMENTARY|TARGUM/.test(kinds[k] || ''), to = (l) => l.filter((x) => x[0] === n && byId.has(x[1])).map(([, id, at, k]) => ({ book: byId.get(id), index: at, close: close(k) }));
  const o = to(d.o), i = to(d.i); return { base: i.filter((x) => x.close), on: o.filter((x) => x.close), cites: [...o, ...i.filter((x) => x.book.basic >= 7)].filter((x) => !x.close) };
}
// טקסט שהודבק: מוצאים מאיזה ספר הוא
export async function locate(text, allow) {
  const words = cut(text).map((w) => w[0]).filter((w) => w.length > 3), threes = (l) => l.slice(2).map((_, i) => l.slice(i, i + 3).join(' ')), has = new Set(threes(cut(text).map((w) => w[0]))); if (words.length < 5) return null;
  for (const at of [0.15, 0.5, 0.8]) {
    const i = Math.floor(words.length * at), some = [...new Set(words.slice(i, i + 9))].sort((a, b) => b.length - a.length).slice(0, 4); if (some.length < 3) continue;
    const { hits } = await search(some.map((w) => [w]), { limit: 30, per: 3, allow, key: `x${some}` }).catch(() => ({ hits: [] })); let best = null;
    for (const h of hits) { const t = new Set(threes(cut([await flat(h.book.id, h.index), await flat(h.book.id, h.index + 1)].join(' ')).map((w) => w[0]))); let n = 0; for (const w of has) if (t.has(w)) n++; const v = n / has.size + (h.book.basic ? 0.02 : 0); if (v > (best?.v || 0)) best = { ...h, v }; }
    if (best?.v > 0.6) return best;
  }
  return null;
}
export async function material(p, { allow = () => true }) {
  const { byId } = await library(); let book = p.book ? byId.get(p.book) : null, from = p.from ?? 0, to = Math.max(from, p.to ?? from); if (book && !allow(book)) book = null;
  if (!book && (!p.key || p.fixed)) { const h = await locate(p.text, allow); if (h) { book = h.book; from = to = h.index; } }
  to = Math.min(to, from + 25);
  const around = async (b, a, z, before, after, max) => { const t = []; for (let n = Math.max(0, a - before); n <= z + after; n++) { const x = await flat(b.id, n).catch(() => ''); if (n < a && HEAD.test(x)) { t.length = 0; continue; } if (n > z && HEAD.test(x)) break; if (x) t.push([n, x]); } const mid = t.filter(([n]) => n >= a && n <= z); let len = mid.reduce((s, [, x]) => s + x.length, 0), l = t.findIndex(([n]) => n >= a), r = l + mid.length, i = l; for (;;) { const L = t[i - 1], R = t[r]; let go = false; if (L && len + L[1].length < max) { len += L[1].length; i--; go = true; } if (R && len + R[1].length < max) { len += R[1].length; r++; go = true; } if (!go) break; } return t.slice(Math.max(0, i), r).map(([, x]) => x).join(' ').slice(0, max + 1500); };
  const place = book ? await where(book, from) : p.where, context = book ? await around(book, from, to, 3, 4, 3000) : p.context;
  // סימנו רק חלק מפסקה ארוכה: ההקשר הוא מה שסמוך לחלק הזה
  const want = plain(p.text), full = book ? plain(await flat(book.id, from)) : '', partial = from === to && want.length < full.length * 0.7;
  let near = context; if (partial) { const head = p.text.replace(/<[^>]+>/g, '').normalize('NFC').replace(/[\u0591-\u05bd\u05bf-\u05c7]/g, '').replace(/\s+/g, ' ').trim(), raw = await flat(book.id, from); let i = raw.indexOf(head.slice(0, 40)); if (i >= 0) { const z = i + head.length; i = Math.max(0, i - 700); near = raw.slice(i, z + 700); } }
  const passage = { text: p.text, where: place, context: near }, mine = new Set(cut(p.text).map((w) => w[0]).filter((w) => w.length > 3)), shared = async (x) => { const t = new Set(cut(await flat(x.book.id, x.index).catch(() => '')).map((w) => w[0])); let n = 0; for (const w of mine) if (t.has(w)) n++; return n; };
  const collect = async (plan, onStep) => {
    const out = [], seen = new Set(), steps = [], sameBook = (b, n) => book && b.id === book.id && n >= from && n <= to;
    const put = async (area, b, n, before, after, max) => { const k = `${b.id}|${n}`; if (seen.has(k) || !allow(b) || sameBook(b, n)) return false; seen.add(k); const text = await around(b, n, n, before, after, max); if (text.length < 8) return false; for (let i = n - before; i <= n + after; i++) if (before + after > 3) seen.add(`${b.id}|${i}`); out.push({ id: b.id, type: 'text', bookId: b.id, bookUid: `id:${b.id}`, index: n, area, reference: await where(b, n), text }); return true; };
    out.push(book ? { id: book.id, type: 'text', bookId: book.id, bookUid: `id:${book.id}`, index: from, area: 'הקטע', reference: place, text: near || p.text } : { type: 'passage', key: p.key, index: p.from, area: 'הקטע', reference: place || 'הקטע ששלחת', text: p.context && p.context.includes(p.text.slice(0, 30)) ? p.context : `${p.text}${p.context ? `\n${p.context}` : ''}` });
    onStep('קורא את המקום שהמחבר עומד עליו');
    const base = new Map(), own = [], cites = [], up = async (b, n, depth) => { for (const x of (await links(b, n)).base) { const k = `${x.book.id}|${x.index}`; if (base.has(k) || base.size > 14) continue; base.set(k, { ...x, depth }); if (depth < 2) await up(x.book, x.index, depth + 1); } };
    if (book) {
      for (let n = from; n <= to; n++) { await up(book, n, 0); const l = await links(book, n); own.push(...l.on); cites.push(...l.cites); }
      for (let n = from - 1; !base.size && n >= from - 6 && n >= 0; n--) { if (HEAD.test(await flat(book.id, n).catch(() => ''))) break; await up(book, n, 0); }
    }
    // בלי קישור: לפי הדף שכתוב בראש הקטע, או לפי מה שהמודל זיהה. בתוך הדף בוחרים את השורות הקרובות ללשון הקטע
    const groups = [[...new Set(cut(p.text).map((w) => w[0]).filter((w) => w.length > 3))].slice(0, 40).map((w) => [w])];
    const nearest = async (h) => { const amud = /^דף /.test(await flat(h.book.id, h.index)); if (!amud) return h; let best = { v: 0, n: h.index + 1 }; for (let n = h.index + 1; n < h.index + 45; n++) { const t = await flat(h.book.id, n).catch(() => ''); if (!t || HEAD.test(t)) break; const w = new Set(cut(t).map((x) => x[0])), v = groups[0].filter(([g]) => w.has(g)).length; if (v > best.v) best = { v, n }; } return { ...h, index: best.n }; };
    const refs = []; const named = book && / על (.+)$/.exec(plain(book.title))?.[1], daf = place && /דף ([א-ת]{1,4})([.:])/.exec(place);
    if (!base.size && named && daf) refs.push(`${named} ${daf[1]} ${daf[2] === ':' ? 'ב' : 'א'}`);
    for (const r of [...refs, ...plan.refs]) { const [h] = await resolve(r).catch(() => []); steps.push({ kind: 'ref', label: r, found: !!h }); if (!h || !allow(h.book)) continue; const x = await nearest(h); if (!base.size && !sameBook(x.book, x.index)) base.set(`${x.book.id}|${x.index}`, { ...x, depth: 0 }); else cites.unshift({ ...x, told: true }); }
    // היסוד קודם: גמרא, משנה או שולחן ערוך, ואחריו רש"י ותוספות ושאר נושאי הכלים
    const bases = [...base.values()].sort((a, b) => (b.book.basic || 0) - (a.book.basic || 0)), main = bases.filter((x) => !/ על /.test(plain(x.book.title))).slice(0, 4), mids = bases.filter((x) => !main.includes(x)).slice(0, 4);
    for (const x of main) await put('המקור', x.book, x.index, 5, 5, 2600);
    for (const x of mids) await put('הדברים שעליהם נכתב', x.book, x.index, 1, 1, 2200);
    onStep('קורא רש"י ותוספות ונושאי הכלים של המקום'); const first = [];
    for (const x of main.slice(0, 3)) for (const n of [x.index, x.index - 1, x.index + 1]) for (const y of (await links(x.book, n)).on) if (/^(רשי|תוספות|רשבם|רמא|טורי זהב|שך|שפתי כהן|סמע|מאירת עיני|ספר מאירת עיני|מגן אברהם|מגיד משנה|כסף משנה|רן|רבנו חננאל|ברטנורא|אבן עזרא|רמבן|אונקלוס)/.test(plain(y.book.title))) first.push({ ...y, far: Math.abs(n - x.index) });
    for (const y of first) y.near = await shared(y); let k = 0; for (const y of first.sort((a, b) => b.near - a.near || a.far - b.far)) { if (k >= 9) break; if (await put('על המקום', y.book, y.index, 0, 0, 1600)) k++; }
    onStep('קורא את המקומות שהמחבר מזכיר'); k = 0;
    if (partial) for (const x of cites) x.near = x.told ? 99 : await shared(x); const list = partial ? cites.filter((x) => x.near >= 4).sort((a, b) => b.near - a.near) : cites; for (const x of list) { if (k >= (partial ? 7 : 10)) break; if (x.book.cat != null && await put('מוזכר בקטע', x.book, x.index, x.told ? 2 : 1, x.told ? 3 : 1, 1500)) k++; }
    k = 0; for (const x of own.sort((a, b) => (b.book.basic || 0) - (a.book.basic || 0))) { if (k >= 6) break; if (await put('מבארים את הקטע', x.book, x.index, 0, 0, 1300)) k++; }
    for (const s of plan.searches) { const need = s.groups.filter((g) => !g.optional).map((g) => g.words), r = await search(need, { limit: 12, per: 2, allow, key: `e${JSON.stringify(need)}` }).catch(() => ({ hits: [], total: 0 })); steps.push({ kind: 'search', label: s.label, total: r.total }); const l = await Promise.all(r.hits.map(async (h) => ({ ...h, v: focus(await flat(h.book.id, h.index), [need], 900).score * (h.book.basic >= 7 ? 1.3 : 1) }))); for (const h of l.sort((a, b) => b.v - a.v).slice(0, 2)) await put('לשון שהקטע מביא', h.book, h.index, 0, 1, 1200); }
    return { sources: out, steps };
  };
  return { passage, collect };
}
