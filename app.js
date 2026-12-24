import { bookParts, dismiss, gz, gzText, request, requests, setToken, table, unlock, upload } from './store.js';
import { PdfView, plain } from './pdf-view.js';
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const icon = (name) => { const d = document.createElement('span'); d.innerHTML = `<svg aria-hidden="true"><use href="icons.svg#${name}"/></svg>`; return d.firstChild; };
const keep = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* הדפדפן חוסם שמירה */ } } };
let toastTimer;
const toast = (t) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500); };
const SHORT = { 'תלמוד בבלי': 'ש"ס', 'תלמוד ירושלמי': 'ירושלמי', 'שולחן ערוך': 'שו"ע' };
const QUICK = ['תנ"ך', 'משנה', 'תלמוד בבלי', 'תלמוד ירושלמי', 'רמב"ם', 'טור', 'שולחן ערוך'];
const ALIAS = { רמבם: ['משנה תורה', 'רמבם'], טור: ['טור', 'ארבעה טורים'] };
const S = { mine: [], web: new Map(), books: [], hb: [], cats: new Map(), byCat: new Map(), rows: [], cat: null, asked: new Map(), book: null, view: null, two: keep.get('two', false), zoom: keep.get('zoom', 1) };

// ---------- כניסה ----------
const forget = () => { sessionStorage.removeItem('k'); localStorage.removeItem('k'); };
$('login').onsubmit = async (ev) => {
  ev.preventDefault();
  const st = $('loginStatus'); st.className = ''; st.textContent = 'בודק…';
  const button = $('login').querySelector('button'); button.disabled = true;
  try {
    const r = await fetch('keys.json', { cache: 'no-store' });
    if (!r.ok) throw new Error('קובץ המפתחות עדיין לא פורסם');
    const keys = await unlock(await r.json(), $('password').value.trim());
    if (!keys) throw new Error('הסיסמה שגויה');
    ($('remember').checked ? localStorage : sessionStorage).setItem('k', keys.books);
    $('password').value = ''; await start(keys.books);
  } catch (e) { st.className = 'err'; st.textContent = e.message; $('password').select(); } finally { button.disabled = false; }
};
$('logout').onclick = () => { forget(); location.hash = ''; location.reload(); };
async function start(key) {
  setToken(key);
  try { await Promise.all([loadMine(), loadRequests()]); } catch (e) { if (e.status === 401 || e.status === 404) forget(); $('app').hidden = true; $('login').hidden = false; throw e; }
  $('login').hidden = true; $('app').hidden = false;
  buildShortcuts(); buildTools(); refresh(); showHome(); route();
  const part = (p, done, what) => p.then(done, (e) => { console.error(e); if (e.status !== 404) toast(`${what} לא נטענו: ${e.message}`); }).then(() => { refresh(); if (!S.book) showHome(); route(); });
  part(gz('library.gz', 'texts'), (d) => {
    for (const [id, parent, title] of d.cats) S.cats.set(id, { id, parent, title });
    S.books = d.books.map(([id, cat, title, author, lines, lock]) => ({ kind: 'text', id: `t-${id}`, n: id, cat, title, author, lines, lock, key: plain(title), who: plain(author) }));
    S.byCat = Map.groupBy ? Map.groupBy(S.books, (b) => b.cat) : S.books.reduce((m, b) => m.set(b.cat, [...(m.get(b.cat) || []), b]), new Map());
  }, 'ספרי אוצריא');
  part(gzText('hebrewbooks.gz', 'catalog'), (t) => {
    S.hb = t.split('\n').filter(Boolean).map((l) => { const [id, title, author, year, place, pages, tags] = l.split('\t'); return { kind: 'hb', id: `hb-${id}`, n: id, title, author, year, place, pages, tags, key: plain(title), who: plain(author) }; });
  }, 'רשימת היברובוקס');
}
async function loadMine() {
  const [books, web] = await Promise.all([table('books.tsv'), table('web.tsv')]);
  S.web = new Map(web.map((w) => [w.id, w]));
  S.mine = books.map((b) => ({ ...b, kind: 'mine', key: plain(b.title), who: plain(b.author) }));
}
async function loadRequests() {
  const list = await requests(); S.asked = new Map(list.filter((q) => q.id).map((q) => [q.id, q]));
  if (list.some((q) => !q.error)) schedule();
}
let timer;
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const before = new Set(S.mine.map((b) => b.id));
      await Promise.all([loadMine(), loadRequests()]);
      const fresh = S.mine.filter((b) => !before.has(b.id));
      if (fresh.length) toast(`נוסף למאגר: ${fresh.map((b) => b.title).join(', ')}`);
      refresh(); if (!S.book) showHome();
    } catch (e) { console.error(e); schedule(); }
  }, 15000);
}

// ---------- הרשימה ----------
const has = (id) => S.mine.some((b) => b.id === id);
const shown = () => new Set([...document.querySelectorAll('#sources input:checked')].map((x) => x.value));
const word = (text, w) => { const t = ` ${text} `; if (t.includes(` ${w} `)) return 3; if ([...'הובלמשכ'].some((h) => t.includes(` ${h}${w} `) || (w.length > 3 && w[0] === h && t.includes(` ${w.slice(1)} `)))) return 2; return w.length > 1 && text.includes(w) ? 1 : 0; };
const bare = (t) => t.replace(/[וי]/g, '');
function search(list, query, max = 400) {
  const run = (f) => {
    const q = f(plain(query)), words = q.split(' ').filter(Boolean), hits = [];
    if (!words.length) return hits;
    for (const b of list) {
      let score = 0; const key = f(b.key), who = f(b.who);
      for (const w of words) { const t = word(key, w), a = t ? 0 : word(who, w); if (!t && !a) { score = -1; break; } score += t * 10 + a * 6; }
      if (score < 0) continue;
      if (key === q) score += 1000; else if (key.startsWith(`${q} `)) score += 400; else if (` ${key} `.includes(` ${q} `)) score += 200;
      hits.push([score - Math.min(60, key.length), b]);
    }
    return hits;
  };
  let hits = run((t) => t); if (!hits.length) hits = run(bare);
  return hits.sort((a, b) => b[0] - a[0]).slice(0, max).map((h) => h[1]);
}
const under = (cat) => { const out = [], walk = (id) => { out.push(...(S.byCat.get(id) || [])); for (const c of S.cats.values()) if (c.parent === id) walk(c.id); }; walk(cat); return out; };
function refresh() {
  const on = shown(), q = $('search').value;
  const mine = on.has('mine') ? S.mine : [], text = on.has('text') ? S.books : [], hb = on.has('hb') ? S.hb.filter((b) => !has(b.id)) : [];
  $('crumb').hidden = S.cat == null;
  if (S.cat != null) {
    const c = S.cats.get(S.cat);
    $('crumb').replaceChildren(el('button', { textContent: 'חזרה', onclick: () => pick(c.parent) }), el('span', { textContent: c.title }));
    if (plain(q)) S.rows = search(under(S.cat), q);
    else S.rows = [...[...S.cats.values()].filter((x) => x.parent === S.cat).map((x) => ({ ...x, kind: 'cat' })), ...(S.byCat.get(S.cat) || [])];
  } else if (plain(q)) S.rows = [...search(mine, q), ...search(text, q), ...search(hb, q)];
  else S.rows = [...mine, ...text, ...hb];
  $('count').textContent = `${S.rows.length.toLocaleString('he')} ${S.cat != null && !q ? 'פריטים' : 'ספרים'}`;
  $('list').scrollTop = 0; paint();
}
const ROW = 34;
function paint() {
  const box = $('list'), from = Math.max(0, Math.floor(box.scrollTop / ROW) - 6), to = Math.min(S.rows.length, from + Math.ceil(box.clientHeight / ROW) + 14);
  $('spacer').style.height = `${S.rows.length * ROW}px`;
  $('spacer').replaceChildren(...S.rows.slice(from, to).map((b, i) => {
    const r = el('div', { className: `row1 ${b.kind}${S.book && S.book.id === b.id ? ' on' : ''}`, title: [b.title, b.author, b.year, b.place, b.pages && `${b.pages} עמודים`].filter(Boolean).join('\n') });
    r.setAttribute('role', 'option'); r.style.top = `${(from + i) * ROW}px`;
    r.append(el('span', { className: 'dot' }), el('span', { className: 't' }, b.title, ' ', el('small', { textContent: b.author || '' })));
    if (b.kind === 'hb') r.append(takeButton(b));
    r.onclick = () => (b.kind === 'cat' ? pick(b.id) : open(b));
    return r;
  }));
}
function takeButton(b) {
  const q = S.asked.get(b.id), wait = q && !q.error;
  const t = el('button', { textContent: wait ? 'בדרך…' : 'קח למאגר', disabled: !!wait });
  t.onclick = (ev) => { ev.stopPropagation(); take(b); };
  return t;
}
async function send(q, done) {
  S.asked.set(q.id, q); paint();
  try { await request(q); toast(done); schedule(); } catch (e) { S.asked.delete(q.id); toast(`הבקשה לא נשלחה: ${e.message}`); }
  refresh(); if (!S.book) showHome();
}
const author = (t) => { const p = (t || '').split(' - ').filter((x) => x && !/^[\d\s?-]+$/.test(x)); return p.length >= 2 ? `${p[1].trim()} ${p[0].trim()}` : p.join('').trim(); };
const take = (b, ocr = false) => send({ action: 'add', id: b.id, title: b.title, author: author(b.author), topic: (b.tags || '').split(',')[0], pages: b.pages, ocr }, `${b.title}: בדרך למאגר. הוא יופיע כאן בעוד כמה דקות.`);
function pick(cat) { S.cat = cat ?? null; $('search').value = ''; buildShortcuts(); refresh(); $('app').classList.remove('nolist'); $('app').classList.add('showlist'); }
function findCat(title) {
  for (const name of ALIAS[plain(title)] || [plain(title)]) {
    let level = [...S.cats.values()].filter((c) => c.parent == null);
    while (level.length) { const hit = level.find((c) => plain(c.title) === name); if (hit) return hit; const ids = new Set(level.map((c) => c.id)); level = [...S.cats.values()].filter((c) => ids.has(c.parent)); }
  }
  return null;
}
function buildShortcuts() {
  const all = el('button', { textContent: 'הכול', onclick: () => pick(null) }); all.setAttribute('aria-pressed', S.cat == null);
  $('shortcuts').replaceChildren(all, ...QUICK.map((t) => {
    const c = S.cats.size ? findCat(t) : null, b = el('button', { textContent: SHORT[t] || t, onclick: () => { const x = findCat(t); if (x) pick(x.id); else toast(S.cats.size ? `אין קטגוריה בשם ${t}` : 'הרשימה עדיין נטענת'); } });
    b.setAttribute('aria-pressed', !!c && c.id === S.cat); return b;
  }));
}
let typing;
$('search').oninput = () => { clearTimeout(typing); typing = setTimeout(refresh, 160); };
$('sources').onchange = () => { keep.set('sources', [...shown()]); refresh(); };
$('list').addEventListener('scroll', () => requestAnimationFrame(paint), { passive: true });
new ResizeObserver(paint).observe($('list'));
$('listBtn').onclick = () => { if (matchMedia('(max-width:760px)').matches) $('app').classList.toggle('showlist'); else $('app').classList.toggle('nolist'); };
{ const v = keep.get('sources', null); if (v) document.querySelectorAll('#sources input').forEach((x) => { x.checked = v.includes(x.value); }); }

// ---------- מסך הבית ----------
const byId = (id) => S.mine.find((b) => b.id === id) || S.books.find((b) => b.id === id) || S.hb.find((b) => b.id === id);
$('homeBtn').onclick = () => { location.hash = ''; };
function showHome() {
  closeBook(); $('reader').hidden = true; $('home').hidden = false; document.title = 'הספרים שלי';
  const now = new Date(), item = (b, ...more) => el('button', { className: 'item', onclick: () => open(b) }, el('span', { textContent: b.author ? `${b.title}, ${b.author}` : b.title }), ...more);
  const card = (title, list, empty) => el('div', { className: 'card' }, el('h2', { textContent: title }), ...(list.length ? list : [el('p', { textContent: empty })]));
  const recent = keep.get('recent', []).map((r) => [byId(r.id), r]).filter(([b]) => b).slice(0, 8);
  const cards = [
    card('המשך מהמקום שעצרת', recent.map(([b, r]) => item(b, el('small', { textContent: r.at }))), 'כאן יופיעו הספרים שפתחת לאחרונה בדפדפן הזה'),
    card('הספרים שלי', S.mine.slice(-10).reverse().map((b) => item(b)), 'עדיין אין כאן ספרים. חפש ספר בהיברובוקס ולחץ על "קח למאגר", או הוסף ספר מהמחשב.'),
    card('המועדפים שלי', keep.get('stars', []).map(byId).filter(Boolean).map((b) => item(b)), 'סמן כוכב בתוך ספר, והוא יופיע כאן'),
  ];
  const asked = [...S.asked.values()];
  if (asked.length) cards.unshift(card('בקשות', asked.map((q) => el('p', {}, el('strong', { textContent: q.title || q.id }), q.error ? el('span', { className: 'err', textContent: `: ${q.error} ` }) : q.ocr ? ': מזהה טקסט, זה יכול לקחת זמן' : ': בדרך', ...(q.error && q.file ? [el('button', { textContent: 'סגור הודעה', onclick: async () => { S.asked.delete(q.id); showHome(); paint(); await dismiss(q).catch((e) => toast(e.message)); } })] : []))), ''));
  $('home').replaceChildren(el('h1', { textContent: new Intl.DateTimeFormat('he-u-ca-hebrew', { weekday: 'long', day: 'numeric', month: 'long' }).format(now) }), el('div', { className: 'cards' }, ...cards));
}

// ---------- פתיחת ספר ----------
const link = (b, at) => { location.hash = `#${b.id}${at ? `/${at}` : ''}`; };
let turn = 0;
function route() {
  const [id, at] = decodeURIComponent(location.hash.slice(1)).split('/');
  if (!id) { if (S.book) { showHome(); paint(); } return; }
  if (S.book?.id === id) return;
  const b = byId(id); if (b) open(b, Number(at) || 0);
}
window.addEventListener('hashchange', route);
function closeBook() { turn++; S.view?.close(); S.view = null; S.book = null; if (document.fullscreenElement) document.exitFullscreen(); }
async function open(b, at) {
  if (b.kind === 'hb') return openCatalog(b);
  if (S.book?.id === b.id) return;
  closeBook(); const mine = ++turn;
  S.book = b; link(b); $('app').classList.remove('showlist'); $('home').hidden = true; $('reader').hidden = false;
  $('bookTitle').textContent = document.title = b.author ? `${b.title}, ${b.author}` : b.title;
  $('pageNo').hidden = b.kind === 'text'; $('toc').hidden = true; $('find').value = ''; $('findStatus').textContent = ''; $('pageCount').textContent = '';
  $('view').className = ''; $('view').replaceChildren(el('p', { textContent: 'הספר נפתח…', style: 'padding:24px' }));
  paint(); buildTools();
  at ||= keep.get('recent', []).find((r) => r.id === b.id)?.n || 0;
  try {
    if (b.kind === 'text') S.view = new TextView(b, at);
    else {
      const web = S.web.get(b.id);
      if (!b.path.toLowerCase().endsWith('.pdf')) throw new Error('קובץ כזה אינו מוצג באתר. אפשר להוריד אותו.');
      if (!web) throw new Error('הספר עדיין לא מוכן לקריאה באתר. נסה בעוד כמה דקות.');
      const box = $('view'); S.view = new PdfView(box, bookParts(web), { onPage: page, page: at || 1, zoom: keep.get('fit', 'width'), two: S.two });
    }
    const v = S.view; await v.open(); if (mine !== turn) { v.close(); return; }
    const toc = await v.outline(); if (mine !== turn) return;
    $('toc').hidden = !toc.length; $('toc').replaceChildren(el('option', { value: '', textContent: 'תוכן העניינים' }), ...toc.map(([l, t, n]) => el('option', { value: n, textContent: `${'  '.repeat(l)}${t}` })));
  } catch (e) { if (mine === turn) { console.error(e); $('view').replaceChildren(el('p', { className: 'err', textContent: e.message, style: 'padding:24px' })); } }
}
function openCatalog(b) {
  closeBook(); $('app').classList.remove('showlist'); $('reader').hidden = true; $('home').hidden = false; paint();
  const q = S.asked.get(b.id), wait = q && !q.error;
  const out = el('button', { textContent: 'פתח באתר היברובוקס', onclick: () => window.open(`https://hebrewbooks.org/${b.n}`, '_blank', 'noopener') });
  $('home').replaceChildren(el('h1', { textContent: b.title }), el('div', { className: 'card' }, el('p', { textContent: [author(b.author), b.place, b.year, b.pages && `${b.pages} עמודים`].filter(Boolean).join(', ') }),
    el('p', { textContent: wait ? 'הספר בדרך למאגר. הוא יופיע ברשימה בעוד כמה דקות.' : 'הספר יעבור מהיברובוקס ישר למאגר שלך בגיטהאב ויישאר שם. דבר לא יורד למחשב.' }),
    el('div', { className: 'row' }, el('button', { className: 'main', textContent: 'קח למאגר', disabled: !!wait, onclick: () => take(b).then(() => {}) }), el('button', { textContent: 'קח למאגר עם זיהוי טקסט', disabled: !!wait, onclick: () => take(b, true) }), out)));
}
function page(n, count) {
  if (document.activeElement !== $('pageNo')) $('pageNo').value = n;
  $('pageCount').textContent = ` מתוך ${count}`;
  clearTimeout(page.t); page.t = setTimeout(() => remember(n, `עמוד ${n}`), 600);
}
function remember(n, at) { if (S.book) keep.set('recent', [{ id: S.book.id, n, at }, ...keep.get('recent', []).filter((r) => r.id !== S.book.id)].slice(0, 40)); }

// ---------- ספר טקסט ----------
const TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'BIG', 'SMALL', 'SUP', 'SUB', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BR', 'U', 'SPAN', 'P', 'DIV', 'UL', 'OL', 'LI', 'TABLE', 'TBODY', 'TR', 'TD', 'TH']);
const parser = new DOMParser();
function safe(html) {
  const out = document.createDocumentFragment();
  const copy = (from, to) => { for (const n of from.childNodes) { if (n.nodeType === 3) to.append(n.data); else if (n.nodeType === 1 && !/^(SCRIPT|STYLE)$/.test(n.tagName)) { if (TAGS.has(n.tagName)) { const x = document.createElement(n.tagName); copy(n, x); to.append(x); } else copy(n, to); } } };
  copy(parser.parseFromString(html, 'text/html').body, out); return out;
}
class TextView {
  constructor(book, at) { Object.assign(this, { book, at, parts: new Map(), box: $('view') }); this.dir = `t/${String(book.n % 100).padStart(2, '0')}/${book.n}`; }
  async open() {
    this.info = await gz(`${this.dir}/i.gz`, 'texts'); this.last = this.info.starts.length - 1;
    this.root = el('div', { id: 'text', className: this.book.lock ? 'locked' : '' }); this.root.style.setProperty('--zoom', S.zoom);
    if (this.book.lock) this.root.oncopy = (e) => e.preventDefault();
    this.onScroll = () => { cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(() => this.track()); };
    this.box.addEventListener('scroll', this.onScroll, { passive: true });
    await this.show(this.at);
  }
  part(line) { let p = 0; while (p + 1 < this.last && this.info.starts[p + 1] <= line) p++; return p; }
  load(p) { if (!this.parts.has(p)) { const x = gz(`${this.dir}/${p}.gz`, 'texts'); x.catch(() => this.parts.delete(p)); this.parts.set(p, x); } return this.parts.get(p); }
  async show(line) {
    line = Math.max(0, Math.min(this.info.starts[this.last] - 1, line)); const p = this.part(line);
    if (this.current !== p) {
      const rows = await this.load(p); this.current = p;
      const nav = (t, n) => el('button', { textContent: t, onclick: () => this.show(this.info.starts[n]) });
      this.root.replaceChildren(...rows.map((h, i) => { const d = el('div'); d.dataset.line = this.info.starts[p] + i; d.append(safe(h)); return d; }), el('div', { className: 'row' }, ...(p ? [nav('לחלק הקודם', p - 1)] : []), ...(p + 1 < this.last ? [nav('לחלק הבא', p + 1)] : [])));
      this.box.replaceChildren(this.root); this.mark();
    }
    const d = this.root.children[line - this.info.starts[p]]; this.box.scrollTop = d.offsetTop - 8; this.track();
  }
  track() {
    const top = this.box.scrollTop + 12; let lo = 0, hi = this.info.starts[this.current + 1] - this.info.starts[this.current] - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.root.children[m].offsetTop + this.root.children[m].offsetHeight > top) hi = m; else lo = m + 1; }
    const line = this.info.starts[this.current] + lo; this.at = line;
    let head = ''; for (const [, t, n] of this.info.toc) { if (n > line) break; head = t; }
    $('pageCount').textContent = head; clearTimeout(this.t); this.t = setTimeout(() => remember(line, head), 600);
  }
  step(d) { const list = this.info.toc.map((t) => t[2]); const next = d > 0 ? list.find((n) => n > this.at) : list.findLast((n) => n < this.at); if (next != null) this.show(next); else if (!list.length) this.box.scrollTop += d * this.box.clientHeight * 0.9; }
  outline() { return Promise.resolve(this.info.toc); }
  mark() { if (!this.query) return; for (const d of this.root.children) if (d.dataset.line && plain(d.textContent).includes(this.query)) d.style.background = 'color-mix(in srgb,#ffd54f 35%,transparent)'; }
  close() { this.box.removeEventListener('scroll', this.onScroll); }
}

// ---------- ניווט וחיפוש בתוך הספר ----------
const pdf = () => (S.view instanceof PdfView && S.view.doc ? S.view : null);
const step = (d) => { const v = pdf(); if (v) v.go(v.want + d * (v.two ? 2 : 1)); else if (S.view?.step && S.view.info) S.view.step(d); };
$('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('pageNo').onkeydown = (e) => { if (e.key === 'Enter') { pdf()?.go(Number($('pageNo').value)); $('view').focus(); } };
$('toc').onchange = () => { const n = Number($('toc').value); if (!$('toc').value) return; const v = pdf(); if (v) v.go(n); else S.view.show(n); $('toc').value = ''; $('view').focus(); };
let finding = 0;
$('findForm').onsubmit = async (ev) => {
  ev.preventDefault(); const q = plain($('find').value), v = S.view, st = $('findStatus'); if (!q || !v) return;
  const run = ++finding, p = pdf();
  if (v.query !== q) { v.query = q; if (p) p.layout(); else { v.current = -1; await v.show(v.at); } v.found = null; }
  const total = p ? p.count : v.last, from = v.found == null ? (p ? p.want - 1 : v.at) : v.found; let letters = false;
  for (let i = p ? (v.found == null ? 0 : 1) : 0; i <= total; i++) {
    if (run !== finding || S.view !== v) return;
    if (p) {
      const n = (from + i) % total; st.textContent = `עמוד ${n + 1}`; const t = plain(await p.text(n + 1)); letters ||= t.length > 0;
      if (t.includes(q)) { v.found = n; p.go(n + 1); st.textContent = 'נמצא'; return; }
    } else {
      const k = (v.part(from) + i) % total, rows = await v.load(k), first = i === 0 && v.found != null ? from + 1 : i === 0 ? from : 0;
      const hit = rows.findIndex((h, j) => v.info.starts[k] + j >= first && plain(h.replace(/<[^>]+>/g, '')).includes(q));
      if (hit >= 0) { v.found = v.info.starts[k] + hit; await v.show(v.found); st.textContent = 'נמצא'; return; }
    }
  }
  st.textContent = p && !letters ? 'הספר סרוק בלי טקסט' : 'לא נמצא'; v.found = null;
};

// ---------- סרגל הכלים ----------
function buildTools() {
  const b = S.book, scan = b?.kind === 'mine', star = b && keep.get('stars', []).includes(b.id);
  const tool = (name, label, fn, on) => { const x = el('button', { className: 'icon', title: label, onclick: fn }); x.setAttribute('aria-label', label); if (on != null) x.setAttribute('aria-pressed', on); x.append(icon(name)); return x; };
  const zoom = (f) => { const v = pdf(); if (v) { v.zoomBy(f); return; } S.zoom = Math.max(0.6, Math.min(2.6, S.zoom * f)); keep.set('zoom', S.zoom); S.view?.root?.style.setProperty('--zoom', S.zoom); };
  const fit = (z) => { keep.set('fit', z); pdf()?.setZoom(z); };
  $('tools').replaceChildren(...[
    ...(scan ? [tool('two', 'שני עמודים', () => { S.two = !S.two; keep.set('two', S.two); pdf()?.setTwo(S.two); buildTools(); }, S.two), tool('width', 'התאם לרוחב', () => fit('width')), tool('height', 'התאם לגובה', () => fit('page'))] : []),
    tool('full', 'מסך מלא', () => (document.fullscreenElement ? document.exitFullscreen() : $('reader').requestFullscreen())),
    tool('plus', 'הגדל', () => zoom(1.15)), tool('minus', 'הקטן', () => zoom(1 / 1.15)), el('hr'),
    ...(scan ? [tool('snip', 'סמן קטע והעתק', startSnip)] : []),
    tool('star', star ? 'הסר מהמועדפים' : 'הוסף למועדפים', () => { const l = keep.get('stars', []); keep.set('stars', star ? l.filter((x) => x !== b.id) : [...l, b.id]); buildTools(); }, !!star),
    ...(scan ? [el('hr'), tool('down', 'הורד למחשב', download), ...(S.web.get(b.id)?.text === '0' ? [tool('ocr', 'זהה את הטקסט בספר', () => send({ action: 'ocr', id: b.id, title: b.title, ocr: true }, 'זיהוי הטקסט התחיל. בספר גדול זה יכול לקחת שעה ויותר.'))] : []), tool('trash', 'מחק מהמאגר', erase)] : []),
  ]);
}
async function download() {
  const b = S.book, web = S.web.get(b.id); if (!web) return toast('הספר עוד לא מוכן להורדה מהאתר');
  const parts = bookParts(web), list = [];
  try { for (let i = 0; i < parts.count; i++) { toast(`מוריד: ${Math.round(i / parts.count * 100)}%`); list.push(await parts.get(i)); } } catch (e) { return toast(`ההורדה נכשלה: ${e.message}`); }
  save(new Blob(list, { type: 'application/pdf' }), b.path.split('/').pop()); toast('הספר ירד למחשב');
}
function save(blob, name) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
function erase() { const b = S.book; if (confirm(`למחוק את "${b.title}" מהמאגר בגיטהאב? אי אפשר לבטל.`)) { closeBook(); location.hash = ''; send({ action: 'remove', id: b.id, title: b.title }, 'הספר יוסר מהמאגר בעוד רגע'); } }

// ---------- סימון קטע ----------
let reader;
async function recognize(canvas) {
  if (!reader) {
    const { createWorker } = (await import('./vendor/tesseract.esm.min.js')).default, at = (p) => new URL(`./vendor/${p}`, import.meta.url).href;
    reader = createWorker('heb', 1, { workerPath: at('tesseract-worker.min.js'), corePath: at('tess'), langPath: at('tess'), workerBlobURL: false, gzip: true, cacheMethod: 'none' });
    reader.catch(() => { reader = null; });
  }
  return (await (await reader).recognize(canvas)).data.text.replace(/[\u200e\u200f\u202a-\u202e\f]/g, '').replace(/\n{3,}/g, '\n\n').trim();
}
function startSnip() {
  const v = pdf(), box = $('view'); if (!v) return;
  toast('סמן בעכבר את הקטע. לביטול: מקש אסקייפ'); box.classList.add('select');
  let from = null, rubber = null;
  const end = () => { box.classList.remove('select'); rubber?.remove(); removeEventListener('keydown', key); box.removeEventListener('pointerdown', down, true); };
  const key = (e) => { if (e.key === 'Escape') end(); };
  const place = (e) => { const b = box.getBoundingClientRect(); rubber.style.cssText = `left:${Math.min(from.x, e.clientX) - b.left + box.scrollLeft}px;top:${Math.min(from.y, e.clientY) - b.top + box.scrollTop}px;width:${Math.abs(e.clientX - from.x)}px;height:${Math.abs(e.clientY - from.y)}px`; };
  const down = (e) => {
    e.preventDefault(); e.stopPropagation(); $('toast').hidden = true; from = { x: e.clientX, y: e.clientY }; rubber = el('div', { id: 'rubber' }); box.append(rubber); place(e); box.setPointerCapture(e.pointerId);
    const move = (m) => place(m);
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', async (u) => {
      box.removeEventListener('pointermove', move); const r = { left: Math.min(from.x, u.clientX), right: Math.max(from.x, u.clientX), top: Math.min(from.y, u.clientY), bottom: Math.max(from.y, u.clientY) }; end();
      if (r.right - r.left < 8 || r.bottom - r.top < 8) return;
      try { const got = await v.region(r); if (got) showSnip(got); else toast('הסימון אינו על דף'); } catch (x) { console.error(x); toast('לא הצלחתי לצלם את הקטע'); }
    }, { once: true });
  };
  box.addEventListener('pointerdown', down, true); addEventListener('keydown', key);
}
let snip;
async function showSnip({ canvas, text }) {
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png')); snip = blob;
  $('snipImg').src = URL.createObjectURL(blob); $('snipText').value = text; $('snipStatus').className = ''; $('snipStatus').textContent = text ? '' : 'מזהה את הטקסט…'; $('snip').showModal();
  if (text) return;
  try { const t = await recognize(canvas); if (snip !== blob) return; $('snipText').value = t; $('snipStatus').textContent = t ? '' : 'לא זוהה טקסט בקטע הזה'; } catch (e) { console.error(e); if (snip === blob) { $('snipStatus').className = 'err'; $('snipStatus').textContent = 'זיהוי הטקסט נכשל'; } }
}
$('copyImg').onclick = () => navigator.clipboard.write([new ClipboardItem({ 'image/png': snip })]).then(() => toast('התמונה הועתקה'), () => toast('הדפדפן חסם את ההעתקה'));
$('saveImg').onclick = () => save(snip, 'קטע.png');
$('copyText').onclick = () => navigator.clipboard.writeText($('snipText').value).then(() => toast('הטקסט הועתק'), () => toast('הדפדפן חסם את ההעתקה'));
$('searchText').onclick = () => { const a = $('snipText'), t = a.value.slice(a.selectionStart, a.selectionEnd) || a.value.split(/\s+/).slice(0, 4).join(' '); $('snip').close(); S.cat = null; $('search').value = t; refresh(); $('app').classList.remove('nolist'); };

// ---------- הוספת ספר מהמחשב ----------
document.querySelectorAll('dialog .close').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
$('addBtn').onclick = () => { $('addForm').reset(); $('addStatus').textContent = ''; $('add').showModal(); };
$('file').onchange = () => { const f = $('file').files[0]; if (f && !$('addTitle').value) $('addTitle').value = f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '); };
$('addForm').onsubmit = async (ev) => {
  ev.preventDefault(); const f = $('file').files[0], st = $('addStatus'), button = $('addForm').querySelector('.main'), ext = (f.name.match(/\.[^.]+$/) || ['.pdf'])[0].toLowerCase(); st.className = '';
  if (f.size > 1.9 * 2 ** 30) { st.className = 'err'; st.textContent = 'הקובץ גדול מדי'; return; }
  const id = `up-${Date.now().toString(36)}`; button.disabled = true;
  try {
    await upload(f, id, (p) => { st.textContent = `מעלה: ${Math.round(p * 100)}%`; });
    $('add').close(); await send({ action: 'add', id, branch: id, ext, title: $('addTitle').value.trim(), author: $('addAuthor').value.trim(), topic: $('addTopic').value.trim(), pages: '', ocr: $('addOcr').checked && ext === '.pdf' }, 'הספר הועלה. הוא יופיע ברשימה אחרי שיסתיים הטיפול בו.');
  } catch (e) { st.className = 'err'; st.textContent = `ההעלאה נכשלה: ${e.message}`; } finally { button.disabled = false; }
};
addEventListener('keydown', (e) => {
  if (!S.book || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowLeft' || e.key === 'PageDown') { e.preventDefault(); step(1); } else if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); step(-1); }
});
{ const k = sessionStorage.getItem('k') || localStorage.getItem('k'); if (k) start(k).catch((e) => { $('loginStatus').className = 'err'; $('loginStatus').textContent = e.message; }); else $('login').hidden = false; }
