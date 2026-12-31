// חיפוש בתוכן, חלונית הניווט, מפרשים, סימניות והערות, היסטוריה והגדרות.
const GAP = '["\'׳״\\u0591-\\u05c7]*', COLORS = { yellow: 'צהוב', green: 'ירוק', blue: 'תכלת', pink: 'ורוד' };
const TOOLS = { two: 'שני עמודים', width: 'התאם לרוחב', height: 'התאם לגובה', reading: 'מצב קריאה', full: 'מסך מלא', region: 'הגדל אזור', plus: 'הגדל', minus: 'הקטן', snip: 'סמן קטע והעתק', print: 'הדפסה', mark: 'סימניה', note: 'הערה', light: 'הדגשה', star: 'מועדפים', tolist: 'שמור לרשימה', info: 'פרטי הספר', share: 'שתף', window: 'חלון חדש', down: 'הורדה למחשב', split: 'שני ספרים זה לצד זה' };
const ACCENTS = { brown: ['חום אוצריא', ''], blue: ['כחול', '#23548f'], green: ['ירוק', '#2f6b45'], wine: ['בורדו', '#8a2f3f'], purple: ['סגול', '#6b4597'], grey: ['אפור', '#565e66'] };
const FONTS = { frank: ['פרנק ריהל', 'Frank,"FrankRuehl","David",serif'], david: ['דוד', '"David","David CLM",Frank,serif'], arial: ['אריאל', 'Arial,"Segoe UI",sans-serif'] };
const KEYS = [['כל הפעולות על הספר', 'קליק ימני'], ['חיפוש בתוכן הספר', 'F2'], ['חיפוש בתוכן כל הספרים', 'F4'], ['מצב קריאה', 'F8'], ['חלונית הניווט', 'F9'], ['פתיחת ספר שקבעת לו קיצור', 'Alt + 1-9'], ['סגירת לשונית', 'לחיצה על הגלגלת'], ['סימניה במקום הזה', 'B'], ['הערה במקום הזה', 'N'], ['הדפסה', 'Ctrl + P'], ['העמוד הבא והקודם', '← →'], ['העמוד הראשון והאחרון', 'Home / End'], ['הגדלה והקטנה', '+ −'], ['יציאה ממצב קריאה', 'Esc']];
export function setup({ S, $, el, icon, keep, toast, open, pdf, byId, under, screen, showHome, showLibrary, refresh, paint, buildTools, buildShortcuts, plain, gz, call, author, pick, sendAsk, explainMarked, sendExplain, safe, frame, pickArea, search }) {
  const words = (q) => plain(q).replace(/[^\u05d0-\u05ea0-9a-z/ ]/g, ' ').split(/[\s/]+/).filter((w) => w.length > 1 || /\d/.test(w));
  const rx = (list) => new RegExp([...new Set(list.map((w) => w.replace(/["'׳״]/g, '')))].sort((a, b) => b.length - a.length).slice(0, 160).map((w) => [...w].map((c) => (c === ' ' ? '[^א-ת]+' : c)).join(GAP)).join('|'), 'g');
  const get = () => ({ theme: 'auto', color: 'brown', rows: 'big', font: 'frank', tabs: 'new', click: 'on', off: [], ...keep.get('set', {}) });
  const many = (n, one, more, bare) => (n === 1 && !bare ? one : `${n.toLocaleString('he')} ${n === 1 ? one.split(' ')[0] : more}`);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const when = (t) => new Date(t).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
  const btn = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
  const small = (name, title, onclick) => { const b = el('button', { type: 'button', className: 'icon', title, onclick }, icon(name)); b.setAttribute('aria-label', title); return b; };
  // עוטף קטע מהטקסט, גם אם הוא עובר בין תגיות
  function wrap(root, from, to, props) {
    const w = document.createTreeWalker(root, 4), parts = []; let at = 0;
    for (let n = w.nextNode(); n; n = w.nextNode()) { const a = Math.max(0, from - at), b = Math.min(n.length, to - at); if (b > a) parts.push([n, a, b]); at += n.length; if (at >= to) break; }
    for (const [n, a, b] of parts) { const mid = a ? n.splitText(a) : n; if (b - a < mid.length) mid.splitText(b - a); const m = el('mark', props); mid.replaceWith(m); m.append(mid); }
  }
  function paintWords(root, list) { if (!list?.length) return; const t = root.textContent, all = [...t.matchAll(rx(list))].filter((m) => m[0]); for (const m of all.reverse()) wrap(root, m.index, m.index + m[0].length, { className: 'found' }); }

  // ---------- חלונית הניווט ----------
  let tab = keep.get('navtab', 'toc'), results = null, toc = [], runId = 0, side = null;
  const isText = () => !!S.view?.info, here = () => (pdf() ? pdf().want : S.view?.at || 0);
  const goTo = (n) => { const p = pdf(); if (p) p.go(n); else S.view?.show(n); if (matchMedia('(max-width:1000px)').matches) toggleNav(false); };
  const place = (n) => { if (!isText()) return `עמוד ${n}`; let h = ''; for (const [, t, i] of S.view.info.toc) { if (i > n) break; h = t; } return h; };
  function toggleNav(on = $('reader').classList.contains('nonav')) { $('reader').classList.toggle('nonav', !on); if (!matchMedia('(max-width:1000px)').matches) keep.set('nav', on); if (on) nav(); }
  const TABS = { toc: 'תוכן', pages: 'עמודים', results: 'תוצאות', comments: 'מפרשים', links: 'קישורים', mine: 'שלי', recent: 'אחרונים' };
  const visits = new Map(); // המקומות האחרונים שבהם שהה הלומד בכל ספר, עד סגירת האתר
  function nav(t = tab) {
    tab = t; if ($('reader').classList.contains('nonav') || !S.book) return; keep.set('navtab', t);
    $('navTabs').replaceChildren(...Object.entries(TABS).filter(([k]) => (k === 'pages' ? !!pdf() : !['comments', 'links'].includes(k) || S.book.kind === 'text')).map(([k, name]) => { const b = btn(name, () => nav(k)); b.setAttribute('aria-pressed', k === tab); return b; }));
    if ((['comments', 'links'].includes(tab) && S.book.kind !== 'text') || (tab === 'pages' && !pdf())) tab = 'toc';
    const body = $('navBody'), f = $('navFilter'), q = plain(f.value); f.hidden = !['toc', 'comments'].includes(tab); f.placeholder = tab === 'toc' ? 'חפש כותרת או עמוד' : 'חפש מפרש';
    if (tab === 'toc') {
      const p = pdf(), list = toc.length ? toc : p ? Array.from({ length: p.count }, (_, i) => [0, `עמוד ${i + 1}`, i + 1]) : [];
      const show = list.filter(([, t]) => !q || plain(t).includes(q)).slice(0, 3000);
      body.replaceChildren(...show.map(([l, t, n]) => { const b = btn(t, () => goTo(n), 'line'); b.style.paddingInlineStart = `${8 + Math.max(0, l - 1) * 13}px`; b.dataset.n = n; return b; })); if (!show.length) body.append(el('p', { textContent: 'לא נמצא' })); const own = marks().filter((m) => m.book === S.book.id && m.kind === 'head' && (!q || plain(m.text).includes(q))).sort((a, b) => a.n - b.n); if (own.length) body.prepend(el('h3', { textContent: 'הציונים שלי' }), ...own.map((m) => btn(m.text, () => goTo(m.n), 'line')), el('h3', { textContent: 'תוכן הספר' })); follow();
    } else if (tab === 'pages') { // לוח של עשר עמודות: בכל עמודה המספרים שמסתיימים באותה ספרה
      const g = el('div', { className: 'tens' }); for (let i = 0; i <= pdf().count; i++) { if (!i) { g.append(el('span')); continue; } const b = btn(i, () => goTo(i)); b.dataset.n = i; g.append(b); } body.replaceChildren(g); follow();
    } else if (tab === 'results') showResults();
    else if (tab === 'links') showLinks();
    else if (tab === 'comments') {
      const list = commentaries().filter((b) => !q || b.key.includes(q));
      body.replaceChildren(btn('המפרשים על הקטע הזה', () => onLine(S.view.at), 'tonal'), ...(list.length ? list.map((b) => { const name = b.title.replace(/ על .*$/, '') || b.title, r = el('div', { className: `line two${side?.book?.id === b.id ? ' on' : ''}` }, btn(name, () => showSide(b)), small('window', 'פתח בלשונית', () => openAlong(b))); r.title = b.title; return r; }) : [el('p', { textContent: 'אין מפרשים לספר הזה בספריית אוצריא' })]));
    } else if (tab === 'mine') {
      const list = marks().filter((m) => m.book === S.book.id).sort((a, b) => a.n - b.n);
      body.replaceChildren(el('div', { className: 'pair' }, btn('סימניה כאן', () => bookmark()), btn('הערה כאן', () => note()), btn('למפתח', () => toIndex())), ...list.map((m) => markLine(m)), ...(list.length ? [] : [el('p', { textContent: 'עדיין אין כאן סימניות, הערות או הדגשות' })]));
    } else body.replaceChildren(...((visits.get(S.book.id) || []).length > 1 ? [el('h3', { textContent: 'בספר הזה' }), ...visits.get(S.book.id).map((n) => btn(place(n), () => goTo(n), 'line')), el('h3', { textContent: 'ספרים אחרים' })] : []), btn('נקה את הרשימה', () => { keep.set('recent', []); nav(); }, 'tonal'), ...keep.get('recent', []).map((r) => [byId(r.id), r]).filter(([b]) => b && b.id !== S.book.id).slice(0, 25).map(([b, r]) => { const x = btn(b.title, () => open(b), 'line'); x.append(el('small', { textContent: ` ${r.at || ''}` })); return x; }));
  }
  function follow() {
    if (tab !== 'toc' && tab !== 'pages') return; let on = null; const n = here();
    for (const b of tab === 'pages' ? $('navBody').firstElementChild.children : $('navBody').children) { b.classList.remove('on'); if (b.dataset.n && Number(b.dataset.n) <= n) on = b; }
    if (on) { on.classList.add('on'); const box = $('navBody'); if (on.offsetTop < box.scrollTop || on.offsetTop + 30 > box.scrollTop + box.clientHeight) box.scrollTop = on.offsetTop - box.clientHeight / 3; }
  }
  $('navFilter').oninput = () => nav(); $('navBtn').onclick = () => toggleNav();
  $('reader').classList.toggle('nonav', !keep.get('nav', matchMedia('(min-width:1100px)').matches));

  // ---------- חיפוש בתוכן הספר הפתוח ----------
  const scope = () => document.querySelector('#scope [aria-pressed=true]')?.dataset.v || 'all';
  document.querySelectorAll('#scope button').forEach((b) => { b.onclick = () => { document.querySelectorAll('#scope button').forEach((x) => x.setAttribute('aria-pressed', x === b)); if ($('find').value.trim()) find(); }; });
  $('find').onclick = $('find').onfocus = () => { $('scope').hidden = false; };
  document.addEventListener('pointerdown', (e) => { if (!$('findForm').contains(e.target)) $('scope').hidden = true; });
  $('findForm').onsubmit = (ev) => { ev.preventDefault(); find(); };
  for (const id of ['find', 'findFrom', 'findTo']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); find(); } });
  $('find').addEventListener('input', () => { if (!$('find').value) { runId++; results = null; setWords([]); $('findStatus').textContent = ''; if (tab === 'results') nav(); } });
  function setWords(list) { const v = S.view; if (!v || String(v.words || '') === String(list)) return; v.words = list; repaint(); }
  function repaint() { const p = pdf(); if (p) { for (const s of p.sheets) { if (!p.live.has(s)) continue; for (const x of s.el.querySelectorAll('.hit')) x.classList.remove('hit'); p.mark(s); drawPage(s); } } else if (isText()) S.view.redraw(); }
  // כמה חיפושים יחד: יאוש ++ אבידה. מילים במירכאות יימצאו רק כשהן צמודות
  const parts = (raw) => raw.split('++').map((x) => x.trim()).filter(Boolean).slice(0, 6).map((x) => (/^["״].*["״]$/.test(x) ? { phrase: words(x).join(' '), list: words(x) } : { list: words(x) })).filter((x) => x.list.length);
  async function find() {
    const raw = $('find').value.trim(), v = S.view, st = $('findStatus'), asks = parts(raw), list = [...new Set(asks.flatMap((x) => x.list))]; if (!list.length || (!v && S.book?.kind !== 'hb')) return;
    const run = ++runId, p = pdf(), only = scope() === 'here', out = [], lo = Number($('findFrom').value) || 1, hi = Number($('findTo').value) || Infinity; let letters = false;
    const test = (t) => { const x = plain(t); return asks.some((k) => (k.phrase ? x.includes(k.phrase) : k.list.every((w) => x.includes(w)))); };
    const bit = (t) => { const x = t.replace(/\s+/g, ' ').trim(), m = rx(list).exec(x), at = Math.max(0, (m?.index || 0) - 45); return (at ? '…' : '') + x.slice(at, at + 130); };
    const start = here(); $('scope').hidden = true; results = { q: raw, list: out, done: false, at: -1 }; setWords(list); $('reader').classList.remove('nonav'); nav('results'); const old = () => run !== runId || S.view !== v; let last = 0;
    try {
      let fast = false;
      if (S.book.kind === 'hb' && !only) { // הטקסט של היברובוקס כבר במאגר, ואין צורך להוריד את כל הסריקה כדי לחפש בה
        st.textContent = 'מחפש'; try { const r = await call('inside', { query: { book: S.book.n, q: raw, from: lo, ...(hi < Infinity ? { to: hi } : {}) } }); if (old()) return; if (r.letters) { fast = letters = true; out.push(...r.hits.map((h) => ({ n: h.n, at: `עמוד ${h.n}`, text: h.text }))); } } catch (e) { if (old()) return; if (e.status !== 404) throw e; }
      }
      if (fast) { /* נמצא במאגר */ } else if (p) {
        const from = only ? p.want : Math.min(p.count, lo), to = only ? p.want : Math.min(p.count, hi);
        for (let n = from; n <= to; n++) { st.textContent = `עמוד ${n} מתוך ${to}`; const t = await p.text(n); if (old()) return; letters ||= /[א-ת]/.test(t); if (test(t)) out.push({ n, at: `עמוד ${n}`, text: bit(t) }); if (results.at < 0 && n >= start && out.at(-1)?.n === n) jump(out.length - 1); else if (out.length !== last && n % 8 === 0) { last = out.length; showResults(); } }
      } else if (v?.info) {
        const { starts, toc: heads } = v.info, i = heads.findLastIndex(([, , n]) => n <= v.at), from = only && i >= 0 ? heads[i][2] : 0, to = only && i >= 0 ? heads.slice(i + 1).find((h) => h[2] > from)?.[2] ?? starts[v.last] : starts[v.last]; letters = true;
        for (let k = v.part(from); k < v.last && starts[k] < to; k++) { st.textContent = `${Math.round(k / v.last * 100)}%`; const rows = await v.load(k); if (old()) return; rows.forEach((h, j) => { const n = starts[k] + j; if (n < from || n >= to) return; const t = v.clean(h); if (test(t)) out.push({ n, at: place(n), text: bit(t) }); }); if (out.length !== last) { last = out.length; showResults(); } }
      }
    } catch (e) { if (old()) return; console.error(e); st.textContent = 'החיפוש נעצר'; results.error = e.message; results.done = true; showResults(); return; }
    results.done = true; results.bare = !letters; st.textContent = letters ? out.length.toLocaleString('he') : 'אין טקסט'; showResults();
    if (out.length && results.at < 0) jump(Math.max(0, out.findIndex((r) => r.n >= start)));
  }
  function jump(i) { if (!results?.list.length) return; const n = results.list.length; results.at = (i + n) % n; const r = results.list[results.at]; const p = pdf(); if (p) p.go(r.n); else if (S.view?.info) S.view.show(r.n); else if (S.scan) S.scan(r.n, words(results.q)); showResults(); }
  function showResults() {
    if (tab !== 'results') return; const body = $('navBody'), top = body.scrollTop;
    if (!results) { body.replaceChildren(el('p', { textContent: 'כתוב מילים בתיבה "חפש בתוכן הספר" שמעל הדף, והמקומות יופיעו כאן.' }), el('p', { className: 'soft', textContent: 'מילים במירכאות יימצאו רק כשהן צמודות. שני סימני פלוס מחברים כמה חיפושים: יאוש ++ אבידה.' })); return; }
    const r = results, list = words(r.q.replace(/\+/g, ' '));
    body.replaceChildren(el('div', { className: 'sum' }, el('span', { textContent: r.error ? r.error : r.bare ? 'הספר סרוק בלי טקסט. לחץ על "זהה את הטקסט" או "קח למאגר עם זיהוי טקסט", ואז אפשר לחפש בו.' : !r.list.length ? (r.done ? 'לא נמצא' : 'מחפש…') : `${r.at >= 0 ? `${r.at + 1} מתוך ` : ''}${many(r.list.length, isText() ? 'מקום אחד' : 'עמוד אחד', isText() ? 'מקומות' : 'עמודים', r.at >= 0)}${r.done ? '' : '…'}` }), ...(r.list.length > 1 ? [small('up', 'התוצאה הקודמת', () => jump(r.at - 1)), small('downs', 'התוצאה הבאה', () => jump(r.at + 1))] : [])),
      ...r.list.slice(0, 600).map((x, i) => { const t = el('span', { textContent: x.text }); paintWords(t, list); return el('button', { type: 'button', className: `res${i === r.at ? ' on' : ''}`, onclick: () => { jump(i); if (matchMedia('(max-width:1000px)').matches) toggleNav(false); } }, el('strong', { textContent: x.at }), t); }), ...(r.list.length > 600 ? [el('p', { textContent: 'מוצגים 600 הראשונים' })] : []));
    body.scrollTop = top; const on = body.querySelector('.on'); if (on && (on.offsetTop < body.scrollTop || on.offsetTop + on.offsetHeight > body.scrollTop + body.clientHeight)) body.scrollTop = on.offsetTop - 90;
  }

  // ---------- מפרשים ----------
  const norm = (t) => plain(t).replace(/,/g, '');
  function commentaries() {
    const me = norm(S.book.title), base = me.includes(' על ') ? me.slice(me.indexOf(' על ') + 4) : me, out = [], part = /^שולחן ערוך (.+)/.exec(base)?.[1];
    for (const b of S.books) { if (b.id === S.book.id) continue; const k = norm(b.title); if (k === base || k.endsWith(` על ${base}`) || (part && k.endsWith(` ${part}`) && !/^טור/.test(k))) out.push(b); }
    const first = (b) => { const k = norm(b.title); return k === base ? 0 : /^רשי על/.test(k) ? 1 : /^(תוספות|רשבם) על/.test(k) ? 2 : 3; }; return out.sort((a, b) => first(a) - first(b));
  }
  const bare = (t) => plain(t).replace(/^(דף|פרק|סימן|סעיף|הלכה|משנה|פסוק) /, '');
  function pathAt(info, n) { const path = []; for (const [l, t, i] of info.toc) { if (i > n) break; if (l > 0) { path.length = l - 1; path[l - 1] = bare(t); } } return path.filter(Boolean); }
  function along(info, want) { let best = -1, len = 0; const path = []; info.toc.forEach(([l, t], i) => { if (l > 0) { path.length = l - 1; path[l - 1] = bare(t); const have = path.filter(Boolean); let k = 0; while (k < want.length && have[k] === want[k]) k++; if (k > len && k === have.length) { len = k; best = i; } } }); return best; }
  async function openAlong(b) { const want = pathAt(S.view.info, S.view.at); try { const info = await gz(`t/${b.n}/i.gz`), i = along(info, want); open(b, i < 0 ? 0 : info.toc[i][2]); } catch (e) { toast(e.message); } }
  async function showSide(b) {
    forget(); side = { book: b, key: null }; $('side').hidden = false; $('sideOpen').hidden = false; $('sideTitle').textContent = b.title; if (tab === 'comments') nav(); if ($('stage').clientWidth < 900 && !$('reader').classList.contains('nonav')) { $('reader').classList.add('nonav'); toast('חלונית הניווט נסגרה כדי לפנות מקום. F9 או הכפתור שליד שם הספר פותחים אותה'); }
    try { side.info = await gz(`t/${b.n}/i.gz`); if (side?.book === b) await fillSide(); } catch (e) { $('sideBody').textContent = e.message; }
  }
  async function fillSide() {
    if (!side?.info || !isText()) return; const want = pathAt(S.view.info, S.view.at), i = along(side.info, want), key = `${i}`; if (side.key === key) return; side.key = key; const mine = side, body = $('sideBody');
    if (i < 0) { body.replaceChildren(el('p', { className: 'soft', textContent: 'אין פירוש על המקום הזה' })); return; }
    const { toc: h, starts } = side.info, from = h[i][2], to = Math.min(from + 250, h.slice(i + 1).find((x) => x[0] <= h[i][0])?.[2] ?? starts.at(-1)), rows = [];
    for (let k = 0; k + 1 < starts.length; k++) if (starts[k] < to && starts[k + 1] > from) { const part = await gz(`t/${side.book.n}/${k}.gz`); if (side !== mine || side.key !== key) return; part.forEach((t, j) => { const n = starts[k] + j; if (n >= from && n < to) rows.push(t); }); }
    body.replaceChildren(...rows.map((t) => { const d = el('div'); d.append(safe(t)); return d; })); body.className = side.book.lock ? 'locked' : ''; body.oncopy = side.book.lock ? (e) => e.preventDefault() : null; body.scrollTop = 0; mine.at = from;
  }
  const closeSide = () => { forget(); side = null; $('side').hidden = true; if (tab === 'comments') nav(); };
  $('sideClose').onclick = closeSide; $('sideOpen').onclick = () => { if (side) open(side.book, side.at || 0); };

  // ---------- המפרשים על קטע אחד ----------
  // לחיצה על שורה פותחת בצד רק את מה שנאמר עליה. מי שנבחר נשאר פתוח גם בקטע הבא
  let aroundRun = 0, clickWait; const lastLine = new Map(), chosen = () => ({ add: [], off: [], ...keep.get('around', {}) });
  const light = () => { for (const d of $('text')?.children || []) d.classList.toggle('chosen', !!side?.lines && Number(d.dataset.line) === side.n); };
  const forget = () => { if (side?.about && about) about.run = null; aroundRun++; if (side?.lines) lastLine.delete(side.of.id); side = null; light(); };
  const isBase = () => !/ על /.test(S.book.title) && commentaries().length > 0;
  function chooseName(x) { const c = chosen(), was = x.open; c.add = c.add.filter((n) => n !== x.name); c.off = c.off.filter((n) => n !== x.name); if (was && x.main) c.off.push(x.name); if (!was && !x.main) c.add.push(x.name); keep.set('around', c); onLine(side.n, was ? null : x.name); }
  async function askAround(book, n, all) { const c = chosen(); return call('around', { query: { book, line: n, ...(all ? { all: 1 } : { add: c.add.join('|'), off: c.off.join('|') }) } }); }
  async function onLine(n, bring) {
    if (!isText() || S.book.kind !== 'text') return; const b = S.book, fresh = !side?.lines || side.of !== b, base = isBase(); let run = ++aroundRun;
    const start = () => {
      const box = $('view'), row = () => $('text')?.querySelector(`:scope>div[data-line="${n}"]`), top = row()?.getBoundingClientRect().top;
      side = { lines: true, of: b, n }; lastLine.set(b.id, n); $('side').hidden = false; $('sideOpen').hidden = true; $('sideTitle').textContent = place(n) || b.title; if (fresh) { $('sideBody').className = 'around'; $('sideBody').oncopy = null; $('sideBody').replaceChildren(el('p', { className: 'soft', textContent: 'פותח את המפרשים…' })); if (tab === 'comments') nav(); }
      if ($('stage').clientWidth < 1100 && !$('reader').classList.contains('nonav')) $('reader').classList.add('nonav'); light();
      const r = row(); if (r && top != null) { box.scrollTop += r.getBoundingClientRect().top - top; const v = box.getBoundingClientRect(), low = matchMedia('(max-width:1000px)').matches ? v.top + v.height * 0.42 : v.bottom - 40, at = r.getBoundingClientRect(); if (at.top > low - 40 || at.top < v.top) box.scrollTop += at.top - v.top - 14; }
    };
    if (base || !fresh) start();
    try {
      const r = await askAround(b.n, n); if (run !== aroundRun || S.book !== b) return; if (!side?.lines) { if (!r.groups.length) return; start(); }
      side.data = r; drawAround(r, bring);
    } catch (e) { if (run === aroundRun && side?.lines) $('sideBody').replaceChildren(el('p', { className: 'err', textContent: e.message })); }
  }
  const canExplain = (lock) => S.gemini && !S.local && !lock;
  const explainRow = (id, n, text, to = n) => { const b = byId(id); sendExplain({ text: text.replace(/\s+/g, ' ').trim().slice(0, 4000), book: id, from: n, to, by: author(b?.author || ''), where: b?.title || '' }); };
  function card(c, deep) {
    const box = el('section', { className: `card1${c.lock ? ' locked' : ''}` }), go = (n) => { const b = byId(c.id); if (b) open(b, n); else toast('הספר אינו ברשימה'); }; if (c.lock) box.oncopy = (e) => e.preventDefault(); box.dataset.name = c.name;
    const name = btn(c.name, () => go(c.line), 'name1'); name.title = `פתח את ${c.title} במקום הזה`;
    box.append(el('header', {}, name, ...(canExplain(c.lock) ? [btn('הסבר', () => { const d = el('div'); d.append(...c.rows.map((r) => { const x = el('div'); x.append(safe(r.html), ' '); return x; })); explainRow(c.rows[0].id, c.rows[0].line, d.textContent, Math.max(...c.rows.filter((r) => r.id === c.rows[0].id).map((r) => r.line))); }, 'mini')] : [])));
    c.rows.forEach((r, i) => {
      const p = el('div', { className: 'say', hidden: i >= 8 }); p.append(safe(r.html)); box.append(p); if (deep || !r.on.length) return;
      const inner = el('div', { className: 'inner', hidden: true }), b = btn(`מי מבאר את זה: ${r.on.slice(0, 5).join(', ')}${r.on.length > 5 ? ` ועוד ${r.on.length - 5}` : ''}`, async () => {
        inner.hidden = !inner.hidden; b.setAttribute('aria-expanded', !inner.hidden); if (inner.hidden || inner.dataset.full) return; inner.dataset.full = 1; inner.replaceChildren(el('p', { className: 'soft', textContent: 'פותח…' }));
        try { const x = await askAround(byId(r.id)?.n ?? r.id.slice(2), r.line, true); inner.replaceChildren(...x.cards.map((k) => card(k, true))); } catch (e) { delete inner.dataset.full; inner.replaceChildren(el('p', { className: 'err', textContent: e.message })); }
      }, 'mini wide1'); b.setAttribute('aria-expanded', false); p.hidden = i >= 8; b.hidden = i >= 8; box.append(b, inner);
    });
    if (c.rows.length > 8) { const m = btn(`עוד ${c.rows.length + c.more - 8} דיבורים`, () => { box.querySelectorAll('.say,.wide1').forEach((x) => { x.hidden = false; }); m.remove(); if (c.more) box.append(btn(`עוד ${c.more} בספר`, () => go(c.line), 'mini')); }, 'mini'); box.append(m); }
    return box;
  }
  function drawAround(r, bring) {
    const body = $('sideBody'), top = body.scrollTop, n = side.n, row = $('text')?.querySelector(`:scope>div[data-line="${n}"]`), wide = side.wide ||= new Set(keep.get('aroundWide', []));
    const step = (d) => { const a = S.view.info.starts; let x = n + d; const plainRow = (i) => { const e = $('text')?.querySelector(`:scope>div[data-line="${i}"]`); return e && /^H\d$/.test(e.firstElementChild?.tagName || ''); }; while (plainRow(x)) x += d; if (x < 0 || x >= a.at(-1)) return; if (!$('text')?.querySelector(`:scope>div[data-line="${x}"]`)) S.view.show(x).then(() => onLine(x)); else onLine(x); };
    const head = el('div', { className: 'pair top1' }, btn('הקטע הקודם', () => step(-1)), btn('הקטע הבא', () => step(1)), ...(row && !S.book.lock ? [btn('מפרשי אוצריא', () => startAbout({ text: row.textContent.replace(/\s+/g, ' ').trim().slice(0, 3000), book: S.book.id, from: n, to: n, where: S.book.title }))] : []), ...(canExplain(S.book.lock) && row ? [btn('הסבר את הקטע', () => explainRow(S.book.id, n, row.textContent))] : []));
    const chip = (x) => { const b = btn(x.name, () => chooseName(x)); b.setAttribute('aria-pressed', x.open); return b; }, first = r.groups.flatMap((g) => g.list.filter((x) => x.open || x.main)), rest = r.groups.map((g) => ({ name: g.name, list: g.list.filter((x) => !x.open && !x.main) })).filter((g) => g.list.length);
    const more = el('details', { open: keep.get('aroundMore', !matchMedia('(max-width:1000px)').matches) }, el('summary', { textContent: `הוסף מפרשים (${rest.reduce((t, g) => t + g.list.length, 0)})` }), ...rest.map((g) => {
      const few = 6, all = wide.has(g.name) || g.list.length <= few + 1, flip = () => { if (!wide.delete(g.name)) wide.add(g.name); keep.set('aroundWide', [...wide]); drawAround(r); };
      return el('div', { className: 'pair grp' }, el('span', { textContent: g.name }), ...(all ? g.list : g.list.slice(0, few)).map(chip), ...(g.list.length <= few + 1 ? [] : [btn(all ? 'פחות' : `עוד ${g.list.length - few}`, flip, 'mini')]));
    })); more.ontoggle = () => keep.set('aroundMore', more.open);
    const picks = [...(first.length ? [el('div', { className: 'pair grp' }, ...first.map(chip))] : []), ...(rest.length ? [more] : [])];
    body.className = 'around'; body.replaceChildren(head, ...picks, ...(r.gone.length ? [el('p', { className: 'soft', textContent: `אין על הקטע הזה: ${r.gone.join(', ')}` })] : []), ...r.cards.map((c) => card(c)), ...(!r.groups.length ? [el('p', { textContent: 'אין בספרייה מפרשים על הקטע הזה' })] : !r.cards.length ? [el('p', { textContent: 'בחר מפרש למעלה' })] : []));
    const to = bring && [...body.children].find((x) => x.dataset.name === bring); if (to) to.scrollIntoView({ block: 'nearest' }); else body.scrollTop = side.drawn === n ? top : 0; side.drawn = n;
  }
  $('view').addEventListener('click', (e) => {
    const d = e.target.closest?.('#text>div[data-line]'); if (!d || tab === 'links' && !$('reader').classList.contains('nonav') || get().click === 'off' || String(getSelection()) || e.target.closest('.ref,.light,.flag,a,button') || /^H\d$/.test(d.firstElementChild?.tagName || '')) return;
    const n = Number(d.dataset.line); clearTimeout(clickWait); clickWait = setTimeout(() => { if (!String(getSelection()) && d.isConnected) onLine(n); }, 230); // רגע לחיצה כפולה, שמסמנת מילה
  });

  // ---------- מפרשי אוצריא: כל מי שמדבר על קטע מסומן ----------
  const ERAS = ['ראשונים', 'אחרונים', 'שו"ת והלכה', 'זמננו', 'מקבילות', 'עוד', 'היברובוקס']; let about = null;
  const nameOf = (c) => c.name || byId(c.id)?.title || `ספר ${c.id.split('-')[1]}`, whoIs = (c) => { const b = byId(c.id); return c.author || (b ? (b.kind === 'hb' ? author(b.author) : b.author) : '') || ''; };
  async function startAbout(p) {
    hideBar(); if (!p.text || p.text.length < 4) { toast('סמן קודם קטע'); return; } if (p.text.length > 3000) { toast('הקטע ארוך מדי. סמן עד 3,000 אותיות'); return; }
    forget(); const run = {}; about = { ...p, run, cards: new Map(), said: {}, step: 'מחפש את המפרשים שעל הקטע', era: '', q: '', shown: 40 }; showAbout(); const live = () => about?.run === run;
    try {
      const r = await call('about', { body: { text: p.text, book: p.book, from: p.from, to: p.to } }); if (!live()) return; Object.assign(about, { key: r.key, place: r.place, said: r.said || {}, words: r.phrases, clean: r.text }); for (const c of r.cards) about.cards.set(c.id, { ...c, hits: 0 }); drawAbout();
      const jobs = r.phrases.flatMap((f) => [[f, false], [f, true]]); let bad = 0;
      for (const [i, [f, scan]] of jobs.entries()) {
        about.step = `${scan ? 'מחפש בהיברובוקס' : 'מחפש בספרי אוצריא'}: ${f}`; about.part = i / jobs.length; drawAbout();
        try {
          const x = await call('quotes', { body: { phrase: f, scan, home: r.place } }); if (!live()) return; if (x.full) about.full = true;
          for (const c of x.cards) { const old = about.cards.get(c.id); if (!old) about.cards.set(c.id, { ...c, hits: 1 }); else { old.hits++; old.named ||= c.named; if (old.kind === 'cites' || old.kind === 'same') for (const w of c.rows) if (old.rows.length < 6 && !old.rows.some((y) => y.line === w.line)) old.rows.push(w); } }
        } catch (e) { if (!live()) return; console.error(e); if (e.status === 429) { about.error = e.message; break; } bad++; }
      }
      about.step = ''; if (bad) about.error = 'חלק מהחיפוש לא הסתיים, ולכן ייתכן שחסרים ספרים'; drawAbout();
    } catch (e) { if (live()) { about.step = ''; about.error = e.message; drawAbout(); } }
  }
  function showAbout() {
    side = { about: true }; light(); $('side').hidden = false; $('sideOpen').hidden = true; $('sideTitle').textContent = 'מפרשי אוצריא'; $('sideBody').className = 'around about'; $('sideBody').oncopy = null; $('sideBody').scrollTop = 0; if (tab === 'comments') nav();
    if ($('stage').clientWidth < 1100) $('reader').classList.add('nonav'); drawAbout();
  }
  const verdict = (c) => { const l = c.rows.map((r) => about.said[`${c.id}/${r.line}`]).filter(Boolean); return l.find((x) => x[0] === 'on') || l.find((x) => x[0] === 'cites') || l[0]; };
  function sorted() { // הבינה קובעת אם כבר קראה. בלי זה: מפרש המסכת קודם, ואחריו מי שהביא יותר מהקטע
    const stars = new Set(keep.get('aboutStars', [])), az = keep.get('aboutSort', '') === 'az', out = [];
    for (const c of about.cards.values()) { const v = verdict(c); out.push({ c, v, star: stars.has(nameOf(c)), group: c.kind === 'on' ? 0 : v?.[0] === 'on' ? 0 : c.kind === 'rest' ? 2 : v?.[0] === 'no' ? 9 : c.kind === 'same' ? 0 : 1 }); }
    const weight = (x) => (x.c.named ? 3 : 0) + x.c.hits * 2; return out.sort((a, b) => a.group - b.group || b.star - a.star || (az ? nameOf(a.c).localeCompare(nameOf(b.c), 'he') : a.group === 1 ? weight(b) - weight(a) || ERAS.indexOf(a.c.era) - ERAS.indexOf(b.c.era) || (a.c.order ?? 1e6) - (b.c.order ?? 1e6) : ERAS.indexOf(a.c.era) - ERAS.indexOf(b.c.era) || (a.c.order ?? 1e6) - (b.c.order ?? 1e6)));
  }
  async function siftAll() {
    const a = about, todo = sorted().filter((x) => !x.v && x.c.kind !== 'on' && x.c.kind !== 'rest' && (!a.era || x.c.era === a.era)).slice(0, 80).map((x) => ({ id: x.c.id, line: x.c.rows[0].line })); if (!todo.length || a.sifting) return; a.sifting = `0 מתוך ${todo.length}`; a.error = ''; drawAbout();
    try { for (let i = 0; i < todo.length; i += 20) { const r = await call('sift', { body: { key: a.key, text: a.clean || a.text, where: a.place?.at || a.where || '', items: todo.slice(i, i + 20) } }); if (about !== a) return; Object.assign(a.said, r.said); a.sifting = `${Math.min(todo.length, i + 20)} מתוך ${todo.length}`; drawAbout(); } } catch (e) { a.error = e.message; }
    a.sifting = ''; if (about === a) drawAbout();
  }
  function aboutCard({ c, v, star }) {
    const b = byId(c.id), small_ = keep.get('aboutSmall', false), openIt = a_open.has(c.id) || !small_, find_ = about.words.flatMap((f) => f.split(' ')), go = (n) => { if (b) open(b, n, null, find_); else toast('הספר אינו ברשימה'); }, box = el('section', { className: `card1${c.lock ? ' locked' : ''}` });
    const st = small(star ? 'star-on' : 'star', star ? 'הסר מהראשונים ברשימה' : 'הצג תמיד ראשון', () => { const l = keep.get('aboutStars', []), n = nameOf(c); keep.set('aboutStars', star ? l.filter((x) => x !== n) : [...l, n].slice(-200)); drawAbout(); }); if (star) st.classList.add('starred');
    const name = btn(nameOf(c), () => go(c.rows[0].line), 'name1'); name.title = `פתח את ${c.title || nameOf(c)} במקום הזה`; const fold = small(openIt ? 'up' : 'downs', openIt ? 'צמצם' : 'הצג את הדברים', () => { if (openIt && small_) a_open.delete(c.id); else if (small_) a_open.add(c.id); else { a_shut.has(c.id) ? a_shut.delete(c.id) : a_shut.add(c.id); } drawAbout(); }), view = openIt && !a_shut.has(c.id);
    box.append(el('header', {}, el('div', { className: 'who1' }, name, el('small', { textContent: whoIs(c) })), st, fold)); if (v?.[1]) box.append(el('p', { className: 'say2', textContent: v[1] })); if (!view) return box;
    const rows = c.kind === 'on' && c.rows.some((r) => r.near) ? c.rows.filter((r) => r.near) : c.rows;
    rows.slice(0, a_all.has(c.id) ? 99 : 2).forEach((r) => { const t = el('div', { className: 'say clamp', textContent: r.text, title: 'לחיצה פותחת את הספר במקום הזה' }); paintWords(t, about.words.length ? find_.filter((w) => w.length > 2) : []); t.onclick = () => { if (!String(getSelection())) go(r.line); }; box.append(t); });
    if (rows.length > 2 && !a_all.has(c.id)) box.append(btn(`עוד ${rows.length + c.more - 2} מקומות בספר`, () => { a_all.add(c.id); drawAbout(); }, 'mini')); return box;
  }
  const a_open = new Set(), a_shut = new Set(), a_all = new Set();
  function drawAbout() {
    if (!side?.about || !about) return; const a = about, body = $('sideBody'), top = body.scrollTop, focus = document.activeElement?.id === 'aboutFind', all = sorted(), q = plain(a.q), seen = all.filter((x) => a.hidden || x.group !== 9), count = (e) => seen.filter((x) => x.c.era === e).length;
    const list = seen.filter((x) => (!a.era || x.c.era === a.era) && (!q || plain(`${nameOf(x.c)} ${whoIs(x.c)}`).includes(q))), small_ = keep.get('aboutSmall', false), az = keep.get('aboutSort', '') === 'az';
    const quote = el('p', { className: 'said1', textContent: a.text.length > 130 ? `${a.text.slice(0, 130)}…` : a.text }), eras = el('div', { className: 'pair eras' }, ...[['', 'הכול', seen.length], ...ERAS.map((e) => [e, e, count(e)])].filter(([, , n], i) => !i || n).map(([k, t, n]) => { const b = btn(`${t} `, () => { a.era = k; a.shown = 40; drawAbout(); body.scrollTop = 0; }); b.append(el('b', { textContent: n })); b.setAttribute('aria-pressed', a.era === k); return b; }));
    const box = el('input', { id: 'aboutFind', type: 'search', placeholder: 'חפש ספר או מחבר', value: a.q, autocomplete: 'off', oninput: () => { a.q = box.value; a.shown = 40; drawAbout(); } }), sort = btn(az ? 'לפי א-ב' : 'לפי סדר', () => { keep.set('aboutSort', az ? '' : 'az'); drawAbout(); }, 'mini'), fold = btn(small_ ? 'הצג את הדברים' : 'שמות בלבד', () => { keep.set('aboutSmall', !small_); a_open.clear(); a_shut.clear(); drawAbout(); }, 'mini'); sort.title = 'החלף את המיון';
    const wait = all.filter((x) => !x.v && x.c.kind !== 'on' && x.c.kind !== 'rest' && (!a.era || x.c.era === a.era)).length, no = all.filter((x) => x.group === 9).length, ai = S.gemini && !S.local && !a.step && wait > 0 ? btn(a.sifting ? `הבינה קוראת: ${a.sifting}` : `סנן עם הבינה (${Math.min(80, wait)})`, siftAll, 'tonal') : null; if (ai) { ai.disabled = !!a.sifting; ai.title = 'הבינה קוראת כל מקום, ומעלה למעלה את מי שבאמת עוסק בקטע'; }
    const parts = [quote, eras, el('div', { className: 'pair bar1' }, box, sort, fold), ...(a.step ? [el('p', { className: 'soft', textContent: a.step }), el('progress', { max: 1, value: a.part || 0 })] : []), ...(a.error ? [el('p', { className: 'err', textContent: a.error })] : []), ...(ai || no ? [el('div', { className: 'pair' }, ...(ai ? [ai] : []), ...(no ? [btn(a.hidden ? 'הסתר את מי שלא קשור' : `לא קשורים: ${no}. הצג`, () => { a.hidden = !a.hidden; drawAbout(); }, 'mini')] : []))] : [])];
    const HEADS = { 0: 'מפרשים על הקטע', 1: 'מביאים את הלשון', 2: 'על המשך השורה', 9: 'לא קשורים לקטע' }; let g = -1; for (const x of list.slice(0, a.shown)) { if (x.group !== g) { g = x.group; parts.push(el('h3', { textContent: `${HEADS[g]} (${list.filter((y) => y.group === g).length})` })); } parts.push(aboutCard(x)); }
    if (list.length > a.shown) parts.push(btn(`הצג עוד ${Math.min(60, list.length - a.shown)}`, () => { a.shown += 60; drawAbout(); }, 'tonal')); if (!list.length && !a.step) parts.push(el('p', { textContent: a.cards.size ? 'אין ספר שמתאים לסינון' : 'לא נמצאו ספרים על הקטע הזה. אפשר לסמן קטע קצר יותר, עם המילים המיוחדות שבו' })); if (a.full && !a.step) parts.push(el('p', { className: 'soft', textContent: 'הלשון הזאת נפוצה, ומוצגים רק הספרים הראשונים שמביאים אותה' }));
    body.replaceChildren(...parts); body.scrollTop = top; if (focus) { const f = $('aboutFind'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  }
  // הקטע שמסומן עכשיו, מתוך ספר או מתוך סריקה
  function marked() {
    const sel = getSelection(), t = String(sel).replace(/\s+/g, ' ').trim(); if (!t || !S.book || S.book.lock || !sel.rangeCount || !$('view').contains(sel.anchorNode)) return null; const r = sel.getRangeAt(0), row = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest('#text>div[data-line]'), a = row(r.startContainer), z = row(r.endContainer) || a, b = S.book;
    return { text: t, where: b.title, ...(a ? { book: b.id, from: Number(a.dataset.line), to: Math.max(Number(a.dataset.line), Number(z.dataset.line)) } : {}) };
  }
  const aboutMarked = () => { const m = marked(); if (m) startAbout(m); else toast('סמן קודם קטע בספר'); };

  // ---------- סימניות, הערות והדגשות ----------
  const marks = () => keep.get('notes', []), save = (l) => { keep.set('notes', l.slice(-3000)); repaint(); if (tab === 'mine') nav(); };
  const make = (kind, more) => ({ id: uid(), book: S.book.id, title: S.book.title, n: here(), at: place(here()), kind, time: Date.now(), ...more });
  function bookmark(at) { if (!S.view) return; const n = typeof at === 'number' ? at : here(), old = marks().find((m) => m.book === S.book.id && m.kind === 'mark' && m.n === n); save(old ? marks().filter((m) => m !== old && m.id !== old.id) : [...marks(), make('mark', { n, at: place(n) })]); toast(old ? 'הסימניה הוסרה' : `סימניה נוספה: ${place(n)}`); }
  // כותרת אישית: שם שהלומד נותן למקום, והוא מופיע בראש תוכן הספר
  const SIGN = { head: 'nav', link: 'out' }, sign = (k) => SIGN[k] || k;
  function headAt(n) { const i = el('input', { placeholder: 'שם הציון, למשל: סוגיית יאוש', maxLength: 90 }); ask('ציון אישי', el('p', { className: 'soft', textContent: `${S.book.title}, ${place(n)}` }), el('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); if (!i.value.trim()) return; save([...marks(), make('head', { n, at: place(n), text: i.value.trim() })]); $('pop').close(); nav('toc'); toast('הציון נוסף לתוכן הספר'); } }, i, el('button', { className: 'main', textContent: 'הוסף' }))); i.focus(); }
  // קישור פנימי: מהמקום הזה למקום אחר, בספר הזה או בספר אחר
  function linkAt(n) {
    const book = S.book.id, from = { n, at: place(n) }, put = (b, k, at) => { save([...marks(), make('link', { ...from, to: b.id, toN: k, text: [b.title, at].filter(Boolean).join(', ') })]); $('pop').close(); toast('הקישור נוסף. לחיצה על הסימן בדף פותחת אותו'); };
    const i = el('input', { placeholder: 'ספר ומקום, למשל: קידושין דף ב' }), out = el('div', { className: 'pair' }), pg = pdf() && el('input', { inputMode: 'numeric', placeholder: 'מספר עמוד בספר הזה' });
    const go = async (e) => { e.preventDefault(); if (pg?.value.trim()) { const k = Number(pg.value); if (k >= 1 && k <= pdf().count) put(S.book, k, `עמוד ${k}`); else toast(`יש בספר ${pdf().count} עמודים`); return; } if (!i.value.trim()) return; try { const { hits } = await call('resolve', { query: { q: i.value } }); out.replaceChildren(...(hits.length ? hits.slice(0, 8).map((h) => btn(h.at || byId(h.id)?.title || '', () => { const b = byId(h.id); if (b) put(b, h.line, (h.at || '').replace(b.title, '').replace(/^,\s*/, '')); }, 'line')) : [el('p', { textContent: 'לא זוהה מקום כזה בספרי אוצריא' })])); } catch (x) { toast(x.message); } };
    const last = keep.get('recent', []).filter((r) => r.id !== book).map((r) => [byId(r.id), r]).filter(([b]) => b).slice(0, 8);
    ask('קישור פנימי', el('p', { className: 'soft', textContent: `מ: ${S.book.title}, ${from.at}` }), el('form', { className: 'row', onsubmit: go }, i, ...(pg ? [pg] : []), el('button', { className: 'main', textContent: 'קשר' })), out, ...(last.length ? [el('p', { className: 'soft', textContent: 'או למקום האחרון שבו עמדת:' }), ...last.map(([b, r]) => btn([b.title, r.at].filter(Boolean).join(', '), () => put(b, r.n, r.at), 'line'))] : [])); i.focus();
  }
  const follow1 = (m) => { const b = byId(m.to); if (b) open(b, m.toN); else toast('הספר אינו ברשימה'); }, press = (m) => (m.kind === 'link' ? follow1(m) : m.kind === 'mark' || m.kind === 'head' ? goTo(m.n) : note(m));
  const markRect = (f) => save([...marks(), make('light', { n: f.n, at: `עמוד ${f.n}`, rect: [f.x, f.y, f.w, f.h], color: 'yellow' })]);
  // קיצור דרך: אלט וספרה פותחים את הספר מכל מקום באתר
  function hotkey(b) { const h = keep.get('hot', {}); ask('קיצור דרך לספר', el('p', { textContent: `${b.title}: בחר ספרה. Alt והספרה יפתחו את הספר מכל מקום באתר.` }), el('div', { className: 'pair' }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => { const x = btn(`${d}`, () => { const l = { ...keep.get('hot', {}) }; for (const k in l) if (l[k] === b.id) delete l[k]; if (h[d] !== b.id) l[d] = b.id; keep.set('hot', l); $('pop').close(); toast(h[d] === b.id ? 'הקיצור הוסר' : `Alt + ${d} פותח את ${b.title}`); }); x.title = byId(h[d])?.title || 'פנוי'; x.setAttribute('aria-pressed', h[d] === b.id); return x; })), ...Object.entries(h).filter(([, id]) => byId(id)).map(([d, id]) => el('p', { className: 'soft', textContent: `${d}: ${byId(id).title}` }))); }
  // מהדורות נוספות: אותו שם ואותו מחבר, בהיברובוקס ובאוצריא
  function editions(b) {
    const raw = (x) => plain(x.title.split(/\s[-–]\s|<|\(/)[0].split(' על ')[0]), rest = (x) => plain(x.title.slice(x.title.split(/\s[-–]\s/)[0].length)), me = raw(b), names = (x) => new Set(x.who.split(' ').filter((w) => w.length > 2 && !/^(בן|רבי|הרב|רבנו|הכהן|כהן|הלוי|לוי|\d+)$/.test(w))), mine = names(b), tr = b.kind === 'text' && under([...S.cats.values()].find((c) => c.title === 'תלמוד בבלי')?.id).some((x) => x.id === b.id);
    const same = (x) => { if (x.id === b.id || x.lock) return false; if (tr) return /^(תלמוד בבלי|שס|מסכת )/.test(x.key) && x.key.includes(b.key) && !x.key.includes(' על '); if (raw(x) !== me) return false; const o = names(x); if (!mine.size || !o.size) return x.kind !== b.kind; let n = 0; for (const w of o) if (mine.has(w)) n++; return n >= Math.min(2, mine.size, o.size); };
    const part = rest(b), l = [...S.books, ...S.hb].filter(same).sort((x, y) => (rest(y) === part) - (rest(x) === part) || (x.kind === 'text' ? -1 : 0) - (y.kind === 'text' ? -1 : 0)).slice(0, 80);
    ask('מהדורות נוספות', ...(l.length ? [el('p', { className: 'soft', textContent: `${b.title}: ${l.length}` }), ...l.map((x) => el('div', { className: 'mk' }, icon(x.kind === 'text' ? 'book' : 'pdf'), el('button', { type: 'button', className: 'go', onclick: () => { $('pop').close(); open(x); } }, el('strong', { textContent: x.title }), el('span', { textContent: x.kind === 'text' ? 'אוצריא, טקסט' : [x.place, x.year].filter(Boolean).join(', ') })), ...(S.split ? [] : [small('split', 'פתח לצד הספר הזה', () => { $('pop').close(); S.second(x); })])))] : [el('p', { textContent: 'לא נמצאו מהדורות נוספות של הספר הזה' })]));
  }
  let editing = null;
  function note(m = null, more = {}) {
    if (!m && !S.view) return; editing = m ? { ...m } : make('note', more); $('noteText').value = editing.text || ''; $('noteAt').textContent = [editing.title, editing.at].filter(Boolean).join(', '); $('noteQuote').textContent = editing.quote || ''; $('noteQuote').hidden = !editing.quote; $('noteDel').hidden = !m;
    $('noteColors').hidden = !editing.quote && !editing.rect; $('noteColors').replaceChildren(...Object.entries(COLORS).map(([c, t]) => { const b = btn('', () => { editing.color = c; [...$('noteColors').children].forEach((x) => x.setAttribute('aria-pressed', x === b)); }, `dot ${c}`); b.title = t; b.setAttribute('aria-label', t); b.setAttribute('aria-pressed', (editing.color || 'yellow') === c); return b; }));
    $('noteBox').showModal(); $('noteText').focus();
  }
  $('noteForm').onsubmit = (ev) => { ev.preventDefault(); const t = $('noteText').value.trim(), e = editing; if (!t && !e.quote && !e.rect) { toast('ההערה ריקה'); return; } e.text = t; e.kind = t ? 'note' : 'light'; const l = marks(), i = l.findIndex((m) => m.id === e.id); if (i >= 0) l[i] = e; else l.push(e); $('noteBox').close(); save(l); after(); };
  $('noteDel').onclick = () => { $('noteBox').close(); save(marks().filter((m) => m.id !== editing.id)); after(); };
  const after = () => { if (S.screen === 'mine') showMine(); };
  const goMark = (m) => { const b = byId(m.book); if (!b) { toast('הספר אינו ברשימה'); return; } open(b, m.n); };
  function markLine(m, full) {
    const kind = { mark: 'סימניה', note: 'הערה', light: 'הדגשה', head: 'ציון', link: 'קישור' }[m.kind], t = m.text || m.quote || '', body = el('span', { textContent: t.length > 220 && !full ? `${t.slice(0, 220)}…` : t });
    return el('div', { className: 'mk' }, icon(sign(m.kind)), el('button', { type: 'button', className: 'go', onclick: () => (S.book?.id === m.book ? goTo(m.n) : goMark(m)) }, el('strong', { textContent: full ? [m.title, m.at].filter(Boolean).join(', ') : m.at || kind }), ...(t ? [body] : [])), ...(m.kind === 'link' ? [small('out', 'פתח את הקישור', () => follow1(m))] : m.kind === 'mark' || m.kind === 'head' ? [] : [small('edit', 'ערוך', () => note(m))]), small('trash', 'מחק', () => { save(marks().filter((x) => x.id !== m.id)); after(); }));
  }
  function area(kind) { const p = pdf(); if (!p) { toast(isText() ? 'סמן מילים בעכבר, ובחר בתפריט שייפתח' : 'הספר עוד נפתח'); return; } pickArea('סמן בעכבר את האזור. לביטול: מקש אסקייפ', (r) => { const f = p.locate(r); if (!f) { toast('הסימון אינו על דף'); return; } const m = make(kind, { n: f.n, at: `עמוד ${f.n}`, rect: [f.x, f.y, f.w, f.h], color: 'yellow' }); if (kind === 'note') note(null, m); else save([...marks(), m]); }); }
  function drawPage(s) {
    for (const x of s.el.querySelectorAll('.area,.flag')) x.remove(); if (!S.book) return;
    for (const m of marks()) if (m.book === S.book.id && m.n === s.n) {
      if (m.rect) { const [x, y, w, h] = m.rect, d = el('button', { type: 'button', className: `area ${m.color || 'yellow'}${m.text ? ' has' : ''}`, title: m.text || 'הדגשה', onclick: () => note(m) }); d.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`; s.el.append(d); }
      else { const f = small(sign(m.kind), m.text || 'סימניה', () => press(m)); f.className = 'flag'; f.style.top = `${6 + s.el.querySelectorAll('.flag').length * 30}px`; s.el.append(f); }
    }
  }
  function drawText(root) {
    const first = Number(root.firstElementChild?.dataset.line || 0), list = S.view.words;
    for (const m of marks()) if (m.book === S.book.id) { const d = root.children[m.n - first]; if (!d?.dataset?.line) continue; if (m.quote) { const i = d.textContent.indexOf(m.quote, m.off || 0), at = i >= 0 ? i : d.textContent.indexOf(m.quote); if (at >= 0) wrap(d, at, at + m.quote.length, { className: `light ${m.color || 'yellow'}${m.text ? ' has' : ''}`, title: m.text || '', onclick: () => note(m) }); } else { const f = small(sign(m.kind), m.text || 'סימניה', () => press(m)); f.className = 'flag'; d.classList.add('flagged'); d.append(f); } }
    if (list?.length) for (const d of root.children) if (d.dataset.line) paintWords(d, list);
    setTimeout(() => refs(root).catch((e) => console.error(e)), 0); setTimeout(light, 0);
  }
  // תפריט קטן ליד מילים שסומנו
  let bar; const hideBar = () => { bar?.remove(); bar = null; };
  document.addEventListener('selectionchange', () => { clearTimeout(document.selWait); document.selWait = setTimeout(showBar, 350); });
  document.addEventListener('pointerdown', (e) => { if (bar && !bar.contains(e.target)) hideBar(); });
  function showBar() {
    const sel = getSelection(), t = String(sel).replace(/\s+/g, ' ').trim(); if (bar?.contains(document.activeElement)) return; hideBar(); if (!t || !S.book || S.book.lock || !sel.rangeCount || !$('view').contains(sel.anchorNode)) return;
    const r = sel.getRangeAt(0).getBoundingClientRect(), line = isText() ? (sel.getRangeAt(0).startContainer.parentElement || sel.anchorNode).closest('#text>div[data-line]') : null, few = t.split(' ').slice(0, 8).join(' ');
    const mark = (kind) => { const rg = sel.getRangeAt(0), pre = document.createRange(); pre.selectNodeContents(line); pre.setEnd(rg.startContainer, rg.startOffset); const off = String(pre).length, quote = line.textContent.slice(off, off + String(rg).length).split('\n')[0]; const more = { n: Number(line.dataset.line), at: place(Number(line.dataset.line)), quote, off, color: 'yellow' }; sel.removeAllRanges(); hideBar(); if (kind === 'note') note(null, more); else save([...marks(), make('light', more)]); };
    bar = el('div', { id: 'selbar' }, btn('מפרשי אוצריא', aboutMarked), ...(S.gemini && !S.local ? [btn('הסבר', () => explainMarked())] : []), btn('העתק', () => navigator.clipboard.writeText(t).then(() => { toast('הועתק'); hideBar(); }, () => toast('הדפדפן חסם את ההעתקה'))), ...(line ? [btn('הדגש', () => mark('light')), btn('הערה', () => mark('note')), btn('למפתח', () => { const n = Number(line.dataset.line); hideBar(); toIndex({ n, at: place(n), quote: t.slice(0, 400) }); })] : []), ...(t.length < 90 ? [btn('פתח מקור', async () => { hideBar(); try { const { hits } = await call('resolve', { query: { q: t } }); if (hits.length) visit(hits[0].id, hits[0].line); else toast('לא זוהה כאן מראה מקום. סמן רק את שם הספר והמקום'); } catch (e) { toast(e.message); } })] : []), btn('חפש בספר', () => { $('find').value = few; hideBar(); find(); }), btn('בכל הספרים', () => { hideBar(); opt.table = false; deep(few); }), ...(S.gemini ? [btn('שאל', () => { hideBar(); $('quickAsk').value = `הסבר: "${t.slice(0, 600)}" (${[S.book.title, place(line ? Number(line.dataset.line) : here())].filter(Boolean).join(', ')})`; $('app').classList.remove('nolist'); $('quickAsk').focus(); })] : []));
    bar.onpointerdown = (e) => e.preventDefault(); $('reader').append(bar); const w = bar.offsetWidth, h = bar.offsetHeight; bar.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2))}px`; bar.style.top = `${r.top > h + 60 ? r.top - h - 8 : Math.min(innerHeight - h - 6, r.bottom + 8)}px`;
  }

  // אותן פעולות מתוך תפריט הקליק הימני
  function markSelection(kind) {
    const sel = getSelection(); if (!sel.rangeCount || !isText()) return; const rg = sel.getRangeAt(0), line = (rg.startContainer.parentElement || rg.startContainer).closest('#text>div[data-line]'); if (!line) return;
    const pre = document.createRange(); pre.selectNodeContents(line); pre.setEnd(rg.startContainer, rg.startOffset); const off = String(pre).length, quote = line.textContent.slice(off, off + String(rg).length).split('\n')[0], n = Number(line.dataset.line), more = { n, at: place(n), quote, off, color: 'yellow' }; sel.removeAllRanges(); hideBar(); if (kind === 'note') note(null, more); else save([...marks(), make('light', more)]);
  }
  const noteAt = (n) => note(null, { n, at: place(n) }), findIn = (t) => { $('find').value = t; hideBar(); find(); }, deepFor = (t) => { hideBar(); opt.table = false; opt.book = ''; opt.cat = ''; history.replaceState(null, '', '#'); deep(t); };
  const source = async (t) => { hideBar(); try { const { hits } = await call('resolve', { query: { q: t } }); if (hits.length) visit(hits[0].id, hits[0].line); else toast('לא זוהה כאן מראה מקום. סמן רק את שם הספר והמקום'); } catch (e) { toast(e.message); } };
  function deepMarked() { history.replaceState(null, '', '#'); const l = [...S.marked].map(byId).filter(Boolean); opt.table = false; opt.marked = true; opt.book = opt.cat = ''; opt.where = l.some((b) => b.kind === 'text') ? 'text' : 'hb'; deep(); }
  function deepIn(b) { history.replaceState(null, '', '#'); opt.table = false; opt.where = b.kind === 'hb' ? 'hb' : 'text'; if (b.kind === 'cat') { opt.book = ''; opt.cat = String(b.id); keep.set('more', true); } else { S.last = b.id; opt.book = b.id; opt.cat = ''; keep.set('more', true); } deep(); }

  // ---------- חיפוש בתוכן כל הספרים ----------
  const GAPS = [['0', 'צמודות'], ['3', 'עד 3 מילים ביניהן'], ['10', 'עד 10 מילים ביניהן'], ['30', 'עד 30 מילים ביניהן']];
  let deepRun = 0; const opt = { x: false, s: false, r: false, y: false, a: false, o: false, d: '', n: '', cat: '', sort: 'rank', book: '', where: 'text', table: false };
  let cols = [[], []], gaps = ['10'], inOrder = false; // הטבלה: עמודה לכל מילה, ובה כל החלופות שלה
  const fromTable = () => cols.filter((c) => c.length).map((c) => c.map((w) => w.replace(/ /g, '_')).join('/')).join(' ');
  function deep(q = '', from = 0, before = []) {
    const run = ++deepRun, out = el('div', { id: 'deepOut' }), hb = opt.where === 'hb', last = byId(S.last);
    const again = () => { if (opt.table) { const t = fromTable(); if (t) deep(t); else toast('כתוב מילה אחת לפחות'); } else if (box.value.trim()) deep(box.value.trim()); };
    const check = (k, text, flip) => { const i = el('input', { type: 'checkbox', checked: flip ? !opt[k] : opt[k], onchange: () => { opt[k] = flip ? !i.checked : i.checked; } }); return el('label', { className: 'check' }, i, text); };
    const choose = (k, text, list) => { const s = el('select', { onchange: () => { opt[k] = s.value; } }, ...list.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = opt[k]; return el('label', {}, text, s); };
    const pair = (list, now, set) => el('div', { className: 'pair' }, ...list.map(([v, t]) => { const b = btn(t, () => { set(v); }); b.setAttribute('aria-pressed', v === now); return b; }));
    const box = el('input', { type: 'search', placeholder: 'מילים מתוך הספרים', value: opt.table ? '' : q.replace(/_/g, ' '), autocomplete: 'off' }); box.setAttribute('aria-label', 'חיפוש בתוכן כל הספרים');
    const where = pair([['text', 'ספרי אוצריא'], ['hb', 'כל היברובוקס']], opt.where, (v) => { opt.where = v; if (v === 'hb') opt.book = opt.book.startsWith('hb-') ? opt.book : ''; const now = opt.table ? fromTable() : box.value.trim(); if (now) deep(now); else deep(); });
    const how = pair([[false, 'חיפוש רגיל'], [true, 'חיפוש בטבלה']], opt.table, (v) => { if (v === opt.table) return; const now = box.value.trim(); if (v && now) { cols = words(now).slice(0, 8).map((w) => [w]); gaps = cols.slice(1).map(() => '10'); } opt.table = v; deep(); if (!v) $('home').querySelector('.searchline input').value = cols.map((c) => c[0]).filter(Boolean).join(' '); });
    const tops = [...S.cats.values()].filter((c) => c.parent == null && c.title !== 'אודות התוכנה'), kids = tops.flatMap((c) => [[c.id, c.title], ...[...S.cats.values()].filter((k) => k.parent === c.id).slice(0, 40).map((k) => [k.id, `\u00a0\u00a0\u00a0${k.title}`])]), not = el('input', { value: opt.n, placeholder: 'מילים שלא יופיעו', oninput: () => { opt.n = not.value; } });
    const one = last && (hb ? last.kind === 'hb' : last.kind === 'text') ? [el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: opt.book === last.id, onchange: (e) => { opt.book = e.target.checked ? last.id : ''; } }), `רק בספר ${last.title}`)] : [];
    const range = hb ? [] : [choose('cat', 'תחום', [['', 'כל הספרים'], ...kids]), choose('sort', 'סדר התוצאות', [['rank', 'המתאימות קודם'], ['order', 'לפי סדר הספרייה']])], common = [el('label', {}, 'בלי המילים', not), check('x', 'עם אותיות שימוש (והמלך, למלך)', true)];
    let form;
    if (opt.table) form = el('form', { onsubmit: (ev) => { ev.preventDefault(); again(); } }, table(), el('div', { className: 'opts' }, el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: inOrder, onchange: (e) => { inOrder = e.target.checked; } }), 'לפי סדר העמודות'), ...range, ...common, ...one), el('div', { className: 'row' }, el('button', { className: 'main', textContent: 'חפש' }), btn('נקה', () => { cols = [[], []]; gaps = ['10']; deep(); })));
    else {
      const more = el('details', { id: 'more', open: keep.get('more', false) }), tips = el('div', { className: 'pair', id: 'tips' });
      more.append(el('summary', { textContent: 'חיפוש מתקדם' }), el('div', { className: 'opts' }, choose('d', 'מרחק בין המילים', [['', hb ? 'באותו עמוד' : 'באותה פסקה'], ...GAPS]), ...range, ...common, check('r', 'כל הצורות של השורש (גזל: גזלן, נגזל, גזילה)'), check('y', 'מילים נרדפות (ספינה: אילפא, אניה)'), check('a', 'ראשי תיבות (בית דין: ב"ד)'), check('s', 'כתיב מלא וחסר (קידושין, קדושין)'), check('o', 'לפי סדר המילים שכתבתי'), ...one), el('p', { className: 'soft', textContent: 'כוכבית היא כל המשך: מתנ* ימצא מתנה, מתנות. סימן שאלה הוא אות אחת. קו נטוי הוא "או": גט/שטר קידושין. כמה חיפושים יחד: יאוש ++ אבידה. רק בספר או במחבר מסוים: קצות החושן | יאוש' }));
      more.ontoggle = () => keep.set('more', more.open);
      // השלמת המילה שנכתבת עכשיו
      let wait; box.oninput = () => { clearTimeout(wait); wait = setTimeout(async () => { const t = box.value, w = /[א-ת]+$/.exec(t.slice(0, box.selectionStart ?? t.length))?.[0]; if (!w || w.length < 3) { tips.replaceChildren(); return; } try { const { words: l } = await call('complete', { query: { q: w } }); if (box.value !== t) return; const at = (box.selectionStart ?? t.length), put = (x) => btn(x, () => { box.value = `${t.slice(0, at - w.length)}${x}${t.slice(at) || ' '}`; tips.replaceChildren(); box.focus(); }); tips.replaceChildren(...(l.length > 1 ? [put(`${w}*`)] : []), ...l.map(([x]) => x).filter((x) => x !== w).slice(0, 9).map(put)); } catch { /* בלי הצעות */ } }, 260); };
      form = el('div', {}, el('form', { className: 'searchline', onsubmit: (ev) => { ev.preventDefault(); clearTimeout(wait); again(); } }, icon('search'), box, el('button', { className: 'main', textContent: 'חפש' })), tips, more);
    }
    const onlyMarked = S.marked.size ? [el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: !!opt.marked, onchange: (e) => { opt.marked = e.target.checked; if (opt.marked) opt.book = ''; if (q) deep(q); } }), `רק בספרים שסימנתי ברשימה (${S.marked.size})`)] : [];
    screen('deep', el('div', { className: 'wide' }, el('h1', { textContent: 'חיפוש בתוכן הספרים' }), el('div', { className: 'modes' }, where, how), ...onlyMarked, form, out));
    if (!q) {
      if (!opt.table) box.focus(); const p = el('p', { className: 'soft', textContent: hb ? 'החיפוש הוא בתוך הטקסט של ספרי היברובוקס הסרוקים, וכל תוצאה נפתחת כאן בעמוד שלה.' : `החיפוש הוא בתוך ${S.books.length.toLocaleString('he')} ספרי הטקסט של אוצריא.` }); out.append(p);
      if (hb) call('scans', { query: { q: '' } }).then((r) => { p.textContent += ` ${ready(r)}`; }, () => {}); return;
    }
    out.append(el('p', { textContent: 'מחפש…' })); if (!from) log('search', q);
    const ask = { q, from, ...(hb ? {} : { sort: opt.sort }), ...(opt.x ? { x: 1 } : {}), ...(opt.n ? { n: opt.n } : {}), ...(opt.book ? { book: opt.book.split('-')[1] } : opt.cat && !hb ? { cat: opt.cat } : {}) };
    if (opt.table) { const at = cols.map((c, i) => (c.length ? i : -1)).filter((i) => i >= 0), d = at.slice(1).map((n, i) => { const between = gaps.slice(at[i], n); return between.includes('') ? '' : Math.max(...between.map(Number)); }); Object.assign(ask, { t: 1, ...(inOrder ? { o: 1 } : {}), ...(d.length && (inOrder || d.some((x) => x !== '')) ? { d: d.length > 1 ? d.join(',') : d[0] === '' ? 50 : d[0] } : {}) }); }
    else { for (const k of ['s', 'r', 'y', 'a']) if (opt[k]) ask[k] = 1; if (opt.o) Object.assign(ask, { o: 1, ...(opt.d === '' ? { d: 50 } : {}) }); if (opt.d !== '') ask.d = opt.d; }
    // "קצות החושן | יאוש" מחפש רק בספרים ששמם או מחברם מתאים. "יאוש ++ אבידה" הוא כמה חיפושים ברשימה אחת
    const bar = opt.table ? -1 : q.indexOf('|'), focus = bar > 0 ? q.slice(0, bar).trim() : '', body0 = bar > 0 ? q.slice(bar + 1).trim() : q; let within = null;
    const picked = !focus && !opt.book && opt.marked ? [...S.marked].map(byId).filter((b) => b && b.kind === (hb ? 'hb' : 'text')) : [];
    if (!focus && !opt.book && opt.marked && S.marked.size) { if (!picked.length) { out.replaceChildren(el('p', { textContent: `הספרים שסימנת אינם ב${hb ? 'היברובוקס' : 'אוצריא'}. בחר למעלה את המאגר השני.` })); return; } within = picked.slice(0, 80); ask.books = within.map((b) => b.n).join(','); delete ask.cat; }
    if (focus) { const all = search(hb ? S.hb : S.books, focus, 400), key = plain(focus), exact = all.filter((b) => b.key === key), who = all.filter((b) => b.who.includes(key)); within = (exact.length ? exact : who.length > 1 ? who : all.filter((b) => b.key.includes(key)).length ? all.filter((b) => b.key.includes(key)) : all).slice(0, 80); if (!within.length || !body0) { out.replaceChildren(el('p', { textContent: within.length ? 'כתוב אחרי הקו מה לחפש' : `לא נמצא ספר או מחבר בשם "${focus}"` })); return; } ask.books = within.map((b) => b.n).join(','); delete ask.book; delete ask.cat; }
    const many1 = opt.table ? [q] : body0.split('++').map((x) => x.trim()).filter(Boolean).slice(0, 5); ask.q = many1[0] || body0;
    const mix = (l) => { const n = Math.max(...l.map((r) => r.hits.length)), seen = new Set(), hits = [], books = new Map(); for (let i = 0; i < n; i++) for (const r of l) { const h = r.hits[i], k = h && `${h.id}/${h.line}`; if (h && !seen.has(k)) { seen.add(k); hits.push(h); } } for (const r of l) for (const [b, c] of r.books) books.set(b, (books.get(b) || 0) + c); return { ...l[0], hits, books: [...books].sort((a, b) => b[1] - a[1]), used: [l.flatMap((r) => (r.used || []).flat())], total: l.reduce((a, r) => a + (r.total || 0), 0), shown: hb ? l.reduce((a, r) => a + (r.shown || 0), 0) : undefined, checked: l.every((r) => r.checked == null) ? null : l.reduce((a, r) => a + (r.checked ?? r.total ?? 0), 0), more: l.some((r) => r.more), common: l.flatMap((r) => r.common || []), fix: null, each: l.map((r, i) => [many1[i], r.total || 0]) }; };
    (many1.length > 1 ? Promise.all(many1.map((x) => call(hb ? 'scans' : 'search', { body: { ...ask, q: x } }))).then(mix) : call(hb ? 'scans' : 'search', { body: ask })).then((r) => {
      if (S.screen !== 'deep' || run !== deepRun) return; const used = r.used || [], list = used.flat().length ? used.flat() : words(q), all = [...before, ...r.hits], found = hb ? null : r.checked == null ? r.total : null, name = (h) => (hb ? `${byId(h.id)?.title || 'ספר'}, עמוד ${h.line}` : h.at);
      const hits = () => [...all.map((h) => { const t = el('span', { textContent: h.text }); paintWords(t, list); return el('button', { className: 'hit', onclick: () => { const b = byId(h.id); if (b) open(b, h.line, null, list); } }, el('strong', { textContent: name(h) }), ...(hb && byId(h.id)?.author ? [el('small', { textContent: author(byId(h.id).author) })] : []), t); }), ...(r.more ? [btn('עוד תוצאות', () => { const top = $('home').scrollTop; deep(q, from + (hb ? 30 : 40), all); $('home').scrollTop = top; }, 'tonal')] : [])];
      const books = () => r.books.map(([id, n]) => [byId(id), n]).filter(([b]) => b).map(([b, n]) => el('button', { className: 'hit count', onclick: () => { opt.book = b.id; S.last = b.id; deep(q); } }, el('strong', { textContent: b.title }), el('small', { textContent: (hb ? author(b.author) : b.author) || '' }), el('b', { textContent: n.toLocaleString('he') })));
      const body = el('div'), sw = el('div', { className: 'pair' }), show = (byBook) => { [...sw.children].forEach((x, i) => x.setAttribute('aria-pressed', byBook === !!i)); body.replaceChildren(...(byBook ? books() : hits())); }; sw.append(btn('לפי מקומות', () => show(false)), btn('לפי ספרים', () => show(true)));
      const inBooks = r.books.length === 1 ? 'בספר אחד' : r.books.length >= 300 ? 'ביותר מ־300 ספרים' : `ב־${r.books.length} ספרים`, quote = (l) => l.map((w) => `"${w}"`).join(', '), notes = [];
      let sum = 'לא נמצא';
      if (hb && all.length) sum = `${many(r.total, 'עמוד אחד', 'עמודים')} ${inBooks}${r.all ? (r.shown < r.total ? `. ${r.shown.toLocaleString('he')} מהם התאימו גם בבדיקת הטקסט` : '') : `. לפניך ${r.shown.toLocaleString('he')} המתאימים ביותר`}`;
      else if (!all.length) sum = r.total && (r.checked || hb) ? `לא נמצא מקום שבו המילים קרובות כל כך. ב־${r.total.toLocaleString('he')} ${hb ? 'עמודים הן מופיעות באותו עמוד' : 'מקומות הן מופיעות באותה פסקה'}.` : 'לא נמצא';
      else if (found != null) sum = `${many(found, 'מקום אחד', 'מקומות')} ${inBooks}`; else sum = `${all.length}${r.more ? ' הראשונים' : ' מקומות'}${r.checked < r.total ? `, מתוך ${r.checked.toLocaleString('he')} המקומות המתאימים ביותר שנבדקו` : ''}`;
      if (!all.length && r.common?.length && !r.total) notes.push(el('p', { textContent: `${quote(r.common)}: נפוץ מאוד${hb ? ' בהיברובוקס' : ''}. הוסף מילה מיוחדת יותר.` }));
      else if (all.length && r.common?.length && (hb || (r.total > 384 && found != null))) notes.push(el('p', { className: 'soft', textContent: `${quote(r.common)}: מילה נפוצה מאוד, ולכן היא נבדקה רק במקומות המתאימים ביותר, והמספר הכולל משוער.` }));
      if (hb) notes.push(el('p', { className: 'soft', textContent: r.scanned && r.scanned < r.indexed?.books ? `החיפוש כבד, ונעצר אחרי ${r.scanned.toLocaleString('he')} ספרים מתוך ${r.indexed.books.toLocaleString('he')}. פחות חלופות, או מילה מיוחדת יותר, יאפשרו לעבור על כולם.` : ready(r) }));
      const wide = used.filter((g) => g.length > 1); if (wide.length && !opt.table && !r.each) notes.push(el('div', { className: 'mk' }, el('span', { className: 'go soft', textContent: `נכללו גם: ${wide.map((g) => g.slice(1, 9).join(', ') + (g.length > 9 ? ` ועוד ${g.length - 9}` : '')).join(' | ')}` }), btn('בחר מה לכלול', () => { cols = used.map((g) => [...g]); gaps = cols.slice(1).map(() => (opt.d === '' ? '' : opt.d)); inOrder = opt.o; opt.table = true; deep(fromTable()); })));
      if (r.each) notes.unshift(el('p', { textContent: r.each.map(([w, n]) => `${w}: ${n.toLocaleString('he')}`).join(' | ') }));
      if (within) notes.unshift(el('p', { textContent: `רק ב: ${within.slice(0, 6).map((b) => b.title).join(', ')}${within.length > 6 ? ` ועוד ${within.length - 6}` : ''}` }));
      if (r.fix && !from) notes.unshift(el('p', {}, 'האם התכוונת ל: ', btn(r.fix, () => { if (opt.table) { cols = r.fix.split(' ').map((g) => g.split('/').map((w) => w.replace(/_/g, ' '))); } deep(focus ? `${focus} | ${r.fix}` : r.fix); }, 'tonal')));
      out.replaceChildren(el('p', { className: 'soft', textContent: sum }), ...notes, ...(opt.book ? [btn(`חפש בכל הספרים, ולא רק ב${byId(opt.book)?.title || 'ספר הזה'}`, () => { opt.book = ''; deep(q); })] : []), ...(all.length && (found != null || hb) && !opt.book ? [sw] : []), body); show(false);
    }, (e) => { if (S.screen === 'deep' && run === deepRun) out.replaceChildren(el('p', { className: 'err', textContent: e.message })); });
  }
  const ready = (r) => { const n = r.indexed?.books || 0; return !n ? 'מאגר החיפוש עוד נבנה.' : n < S.hb.length - 600 ? `כרגע אפשר לחפש ב־${n.toLocaleString('he')} ספרים מתוך ${S.hb.length.toLocaleString('he')}. השאר נוספים מעצמם.` : `החיפוש הוא ב־${n.toLocaleString('he')} ספרים. במקום שהסורק טעה באות, המילה לא תימצא.`; };
  function table() {
    const grid = el('div', { id: 'cols' }), draw = () => {
      grid.replaceChildren(...cols.flatMap((c, i) => {
        const add = el('input', { placeholder: c.length ? 'או…' : 'מילה או ביטוי', autocomplete: 'off', maxLength: 40 }), take = () => { const w = add.value.trim().replace(/[^א-ת"'׳״*? ]/g, ' ').replace(/\s+/g, ' ').trim(); add.value = ''; if (w && !c.includes(w)) { c.push(w); return true; } return false; };
        add.setAttribute('aria-label', `מילה בעמודה ${i + 1}`); add.onkeydown = (e) => { if (e.key === 'Enter' && add.value.trim()) { e.preventDefault(); take(); draw(); grid.querySelectorAll('.col input')[i].focus(); } }; add.onblur = () => { if (take()) setTimeout(draw, 160); };
        const chips = el('div', { className: 'chips' }, ...c.map((w) => { const b = btn(w, () => { c.splice(c.indexOf(w), 1); draw(); }); b.title = 'לחץ להסרה'; b.append(icon('x')); return b; }));
        const more = (kind, t) => btn(t, () => { take(); if (!c.length) { toast('כתוב קודם מילה בעמודה'); return; } widen(c, kind, draw); });
        const col = el('div', { className: 'col card' }, el('div', { className: 'mk' }, el('h2', { className: 'go', textContent: `מילה ${i + 1}` }), ...(cols.length > 1 ? [small('trash', 'הסר עמודה', () => { cols.splice(i, 1); gaps.splice(Math.max(0, i - 1), 1); draw(); })] : [])), add, chips, el('div', { className: 'pair' }, more('forms', 'שורש וצורות'), more('synonyms', 'נרדפות'), more('acronyms', 'ראשי תיבות'), more('similar', 'כתיב דומה')));
        const gap = i + 1 < cols.length ? [(() => { const s = el('select', { onchange: () => { gaps[i] = s.value; } }, ...[...GAPS, ['', 'בכל מרחק']].map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = gaps[i] ?? '10'; s.className = 'gap'; s.setAttribute('aria-label', 'מרחק בין העמודות'); return s; })()] : []; return [col, ...gap];
      }), ...(cols.length < 8 ? [btn('הוסף עמודה', () => { cols.push([]); gaps.push('10'); draw(); [...grid.querySelectorAll('.col input')].at(-1).focus(); }, 'tonal')] : []));
    }; draw(); return grid;
  }
  // הרחבת עמודה: בוחרים מתוך מה שנמצא במילון
  async function widen(c, kind, done, w = c[0], root = '') {
    const title = { forms: 'שורש וצורות', synonyms: 'מילים נרדפות', acronyms: 'ראשי תיבות', similar: 'כתיב דומה וטעויות סריקה' }[kind]; if (!$('pop').open) ask(title, el('p', { textContent: 'מחפש…' }));
    try {
      const r = await call('words', { query: { w, ...(root ? { root } : {}) } }), list = kind === 'acronyms' ? [...r.acronyms.open, ...r.acronyms.short, ...(r.acronyms.as ? [r.acronyms.as] : [])].map((x) => [x]) : r[kind], boxes = list.filter(([x]) => x !== w).map(([x, n]) => { const i = el('input', { type: 'checkbox', checked: c.includes(x) || kind === 'acronyms' || kind === 'forms', value: x }); return el('label', { className: 'check' }, i, x, ...(n ? [el('small', { textContent: ` ${n.toLocaleString('he')}` })] : [])); }), inputs = () => boxes.map((b) => b.querySelector('input'));
      const pickWord = c.length > 1 ? [el('label', {}, 'למילה ', (() => { const s = el('select', { onchange: () => widen(c, kind, done, s.value) }, ...c.slice(0, 40).map((x) => el('option', { value: x, textContent: x }))); s.value = w; return s; })())] : [];
      $('popTitle').textContent = `${title}: ${w}`; $('popBody').replaceChildren(...pickWord, ...(kind === 'forms' && r.roots.length ? [el('div', { className: 'pair' }, ...r.roots.map((x) => { const b = btn(`שורש ${x}`, () => widen(c, kind, done, w, x)); b.setAttribute('aria-pressed', x === r.root); return b; }))] : []), ...(boxes.length ? [el('div', { className: 'pair' }, btn('סמן הכול', () => inputs().forEach((i) => { i.checked = true; })), btn('נקה הכול', () => inputs().forEach((i) => { i.checked = false; }))), el('div', { className: 'opts tight' }, ...boxes), btn('הוסף לעמודה', () => { const all = new Set(boxes.map((b) => b.querySelector('input').value)), on = inputs().filter((i) => i.checked).map((i) => i.value), next = [...c.filter((x) => !all.has(x) || on.includes(x))]; for (const x of on) if (!next.includes(x)) next.push(x); if (next.length > 60) toast('נשמרו 60 הצורות הראשונות'); c.splice(0, c.length, ...next.slice(0, 60)); $('pop').close(); done(); }, 'main')] : [el('p', { textContent: 'לא נמצאו הצעות למילה הזאת' })]));
    } catch (e) { $('popBody').replaceChildren(el('p', { className: 'err', textContent: e.message })); }
  }

  // ---------- קישורים, מקורות ומפתחות ----------
  const linkPart = (n, k) => gz(`l/${n}/${k}.gz`), QUIET = new Set([1, 2, 3]); // מפרשים ותרגומים אינם מסומנים בתוך השורה
  async function refs(root) {
    const b = S.book, v = S.view, first = Number(root.firstElementChild?.dataset.line), p = v.current; if (b?.kind !== 'text' || !Number.isInteger(first)) return;
    const end = v.info.starts[p + 1], rows = await v.load(p), parts = []; for (let k = Math.floor(first / 1000); k <= Math.floor((end - 1) / 1000); k++) parts.push(linkPart(b.n, k)); const all = (await Promise.all(parts)).flatMap((x) => x.o); if (S.view !== v || v.root !== root || !root.isConnected || v.current !== p || root.firstElementChild.dataset.refs || Number(root.firstElementChild.dataset.line) !== first) return; root.firstElementChild.dataset.refs = 1;
    const byLine = new Map(); for (const [line, to, at, kind, from, till] of all) { if (from == null || line < first || line >= end || QUIET.has(kind) || !byId(`t-${to}`)) continue; const m = byLine.get(line) || byLine.set(line, new Map()).get(line), k = `${from}/${till}`; m.set(k, [...(m.get(k) || []), [to, at]]); }
    for (const [line, m] of byLine) {
      const d = root.children[line - first], raw = (rows[line - first] || '').replace(/<[^>]*>/g, ''), shift = [...raw.matchAll(/&(?:#?\w+);/g)].map((x) => [x.index, x[0].length - 1]), real = (n) => n - shift.reduce((t, [i, l]) => t + (i < n ? l : 0), 0); if (!d?.dataset?.line) continue; let done = Infinity;
      for (const [k, list] of [...m].sort((x, y) => Number(y[0].split('/')[0]) - Number(x[0].split('/')[0]))) { const [from, till] = k.split('/').map(Number); if (till > done) continue; done = from; const to = list.filter(([t, n], i) => list.findIndex(([a, c]) => a === t && c === n) === i); wrap(d, real(from), real(till), { className: 'ref', title: to.slice(0, 4).map(([t]) => byId(`t-${t}`).title).join(', '), onclick: () => follows(to) }); }
    }
  }
  const visit = (id, n) => { const b = byId(id); if (!b) return; if (S.book?.id === id) S.view.show(n); else open(b, n); };
  async function placeIn(id, n) { try { const info = await gz(`t/${id}/i.gz`), path = []; for (const [l, t, i] of info.toc) { if (i > n) break; if (l > 0) { path.length = l - 1; path[l - 1] = t; } } return path.filter((t) => t && plain(t) !== plain(byId(`t-${id}`)?.title || '')).join(', '); } catch { return ''; } }
  async function follows(to) { if (String(getSelection())) return; if (to.length === 1) { visit(`t-${to[0][0]}`, to[0][1]); return; } const rows = await Promise.all(to.slice(0, 30).map(async ([id, n]) => btn([byId(`t-${id}`).title, await placeIn(id, n)].filter(Boolean).join(', '), () => { $('pop').close(); visit(`t-${id}`, n); }, 'line'))); ask('לאן לעבור?', ...rows); }
  let linkLine = null, linkRun = 0;
  $('view').addEventListener('click', (e) => { const d = tab === 'links' && isText() && e.target.closest?.('#text>div[data-line]'); if (d && !String(getSelection())) { linkLine = Number(d.dataset.line); showLinks(); } });
  async function showLinks() {
    if (tab !== 'links' || !isText()) return; const n = linkLine ?? S.view.at, run = ++linkRun, body = $('navBody'), b = S.book; for (const d of $('text')?.children || []) d.classList?.toggle('linked', Number(d.dataset.line) === n && linkLine != null);
    const head = [el('div', { className: 'pair' }, btn('מפתח המקורות של הספר', () => sourceIndex(b))), el('p', { className: 'soft', textContent: linkLine == null ? 'הקישורים של השורה שבראש המסך. לחיצה על שורה בספר מראה את שלה.' : `הקישורים של השורה שסימנת, ${place(n)}` })]; body.replaceChildren(...head, el('p', { textContent: 'מחפש…' }));
    try { const r = await call('links', { query: { book: b.n, line: n } }); if (run !== linkRun || tab !== 'links' || S.book !== b) return; let kind = ''; body.replaceChildren(...head, ...(r.links.length ? r.links.flatMap((x) => { const h = x.kind !== kind ? [el('h3', { textContent: kind = x.kind })] : []; return [...h, el('button', { type: 'button', className: 'res', onclick: () => visit(x.id, x.line) }, el('strong', { textContent: x.at }), el('span', { textContent: x.text }))]; }) : [el('p', { textContent: 'אין קישורים לשורה הזאת' })]), ...(r.more ? [el('p', { textContent: `ועוד ${r.more}` })] : [])); } catch (e) { if (run === linkRun) body.replaceChildren(...head, el('p', { textContent: e.message })); }
  }
  // כל המקורות שהספר מביא, או כל הספרים שמביאים אותו, לפי ספר ומקום
  async function sourceIndex(b, dir = 'o') {
    const st = el('p', { textContent: 'אוסף את המקורות…' }), filter = el('input', { type: 'search', placeholder: 'סנן לפי שם ספר', autocomplete: 'off' }), out = el('div'), sw = el('div', { className: 'pair' }, ...[['o', 'מה הספר מביא'], ['i', 'מי מביא אותו']].map(([k, t]) => { const x = btn(t, () => sourceIndex(b, k)); x.setAttribute('aria-pressed', k === dir); return x; })), id = `key:${b.id}:${dir}:${Date.now()}`, page = el('div', { className: 'wide' }, el('h1', { textContent: `מפתח מקורות: ${b.title}` }), el('div', { className: 'row' }, btn('חזרה לספר', () => open(b), 'tonal')), sw, filter, st, out); page.dataset.id = id; screen('library', page);
    const by = new Map(), count = Math.floor(Math.max(0, b.lines - 1) / 1000) + 1, live = () => page.isConnected;
    try {
      for (let k = 0; k < count; k += 6) { const parts = await Promise.all(Array.from({ length: Math.min(6, count - k) }, (_, i) => linkPart(b.n, k + i))); if (!live()) return; for (const p of parts) for (const [line, to, at, kind] of p[dir]) if (!QUIET.has(kind) && byId(`t-${to}`)) { const l = by.get(to) || by.set(to, new Map()).get(to); l.set(`${at}/${line}`, [at, line]); } if (count > 6) st.textContent = `אוסף את המקורות… ${Math.min(100, Math.round((k + 6) / count * 100))}%`; }
      const order = new Map(S.books.map((x, i) => [x.n, i])), books = [...by].sort((x, y) => order.get(x[0]) - order.get(y[0])), info = await gz(`t/${b.n}/i.gz`), mine = (n) => { let h = ''; for (const [, t, i] of info.toc) { if (i > n) break; h = t; } return h; }; if (!live()) return;
      const draw = () => { const q = plain(filter.value), list = books.filter(([to]) => !q || byId(`t-${to}`).key.includes(q)); st.textContent = books.length ? `${many(books.length, 'ספר אחד', 'ספרים')}, ${many(books.reduce((n, [, l]) => n + l.size, 0), 'מקום אחד', 'מקומות')}` : dir === 'o' ? 'במאגר אין מקורות מסומנים לספר הזה' : 'במאגר לא מסומן מי מביא את הספר הזה';
        out.replaceChildren(...list.slice(0, 600).map(([to, l]) => { const box = el('div', { className: 'places' }), d = el('details', { className: 'card key' }, el('summary', {}, el('strong', { textContent: byId(`t-${to}`).title }), el('small', { textContent: ` ${l.size.toLocaleString('he')}` })), box); d.ontoggle = async () => { if (!d.open || box.childElementCount) return; const there = await gz(`t/${to}/i.gz`).catch(() => null), name = (n) => { const path = []; for (const [lv, t, i] of there?.toc || []) { if (i > n) break; if (lv > 0) { path.length = lv - 1; path[lv - 1] = t; } } return path.slice(-3).filter((t) => t && plain(t) !== byId(`t-${to}`).key).join(', ') || 'תחילת הספר'; }, rows = new Map(); for (const [at, line] of [...l.values()].sort((x, y) => x[0] - y[0] || x[1] - y[1])) { const t = name(at); rows.set(t, [...(rows.get(t) || []), [at, line]]); } box.replaceChildren(...[...rows].slice(0, 500).map(([t, list]) => el('div', { className: 'mk' }, el('button', { type: 'button', className: 'go', onclick: () => open(byId(`t-${to}`), list[0][0]) }, el('strong', { textContent: t })), el('span', { className: 'pair' }, ...list.slice(0, 12).map(([, line]) => btn(mine(line) || 'כאן', () => open(b, line))), ...(list.length > 12 ? [el('small', { textContent: `ועוד ${list.length - 12}` })] : []))))); }; return d; })); };
      let wait; filter.oninput = () => { clearTimeout(wait); wait = setTimeout(draw, 150); }; draw();
    } catch (e) { if (live()) { st.className = 'err'; st.textContent = e.message; } }
  }
  // המפתח האישי: ערכים שהלומד קובע, ולכל ערך המקומות שלו
  const entries = () => keep.get('index', []);
  function toIndex(more = {}) {
    if (!S.book) return; const m = make('key', more), known = [...new Set(entries().map((x) => x.t))].sort((a, b) => a.localeCompare(b, 'he')), name = el('input', { placeholder: 'שם הערך, למשל: יאוש שלא מדעת', maxLength: 80 }), put = (t) => { if (!t.trim()) return; keep.set('index', [...entries(), { ...m, t: t.trim() }].slice(-4000)); $('pop').close(); toast(`נוסף למפתח: ${t.trim()}`); if (tab === 'mine') nav(); };
    const old = el('div', { className: 'pair' }), draw = () => old.replaceChildren(...known.filter((t) => plain(t).includes(plain(name.value))).slice(0, 12).map((t) => btn(t, () => put(t)))); name.oninput = draw; draw();
    ask('הוספה למפתח', el('p', { className: 'soft', textContent: [m.title, m.at].filter(Boolean).join(', ') }), ...(m.quote ? [el('blockquote', { textContent: m.quote })] : []), el('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); put(name.value); } }, name, el('button', { className: 'main', textContent: 'הוסף' })), old); name.focus();
  }
  function indexCards(card) {
    const all = entries(), filter = el('input', { type: 'search', placeholder: 'חפש ערך', autocomplete: 'off' }), box = el('div'), drop = (x) => { keep.set('index', entries().filter((y) => y.id !== x.id)); showMine(); };
    const draw = () => { const q = plain(filter.value), by = new Map(); for (const x of all) if (!q || plain(x.t).includes(q)) by.set(x.t, [...(by.get(x.t) || []), x]); let letter = ''; box.replaceChildren(...[...by].sort((a, b) => a[0].localeCompare(b[0], 'he')).flatMap(([t, l]) => { const c = t.replace(/^[^א-ת0-9]+/, '')[0] || '', h = c !== letter ? [el('h2', { className: 'letter', textContent: letter = c })] : []; return [...h, card(el('h2', { textContent: t }), ...l.map((x) => el('div', { className: 'mk' }, el('button', { type: 'button', className: 'go', onclick: () => goMark(x) }, el('strong', { textContent: [x.title, x.at].filter(Boolean).join(', ') }), ...(x.quote ? [el('span', { textContent: x.quote.slice(0, 200) })] : [])), small('trash', 'הסר מהמפתח', () => drop(x)))), el('div', { className: 'row' }, btn('שנה שם', () => { const i = el('input', { value: t, maxLength: 80 }); ask('שינוי שם הערך', el('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); if (!i.value.trim()) return; keep.set('index', entries().map((x) => (x.t === t ? { ...x, t: i.value.trim() } : x))); $('pop').close(); showMine(); } }, i, el('button', { className: 'main', textContent: 'שמור' }))); }), btn('חפש בכל הספרים', () => { opt.table = false; deep(t); })))]; })); };
    filter.oninput = draw; draw(); return all.length ? [filter, box] : [card(el('p', { textContent: 'מפתח שאתה בונה: סמן מילים בספר, לחץ "למפתח" ותן שם לערך. כאן יופיעו הערכים לפי סדר האלף בית, עם כל המקומות של כל ערך.' }))];
  }

  // ---------- היסטוריה ----------
  function log(kind, text, id) { const l = keep.get('log', []).filter((x) => !(x.kind === kind && x.text === text)); keep.set('log', [{ kind, text, id, t: Date.now() }, ...l].slice(0, 400)); }

  // ---------- האזור האישי ----------
  let page = 'notes';
  function showMine(p = page) {
    page = p; const names = { notes: 'סימניות והערות', index: 'מפתח אישי', lists: 'רשימות', desks: 'שולחנות עבודה', log: 'היסטוריה' }, sw = el('div', { className: 'pair' }, ...Object.entries(names).map(([k, t]) => { const b = btn(t, () => showMine(k)); b.setAttribute('aria-pressed', k === p); return b; })), body = [];
    const card = (...k) => el('div', { className: 'card' }, ...k), empty = (t) => card(el('p', { textContent: t }));
    if (p === 'notes') { const l = marks().slice().sort((a, b) => b.time - a.time); body.push(l.length ? card(...l.slice(0, 500).map((m) => markLine(m, true))) : empty('כאן יופיעו הסימניות, ההערות וההדגשות שתוסיף בתוך הספרים')); }
    if (p === 'index') body.push(...indexCards(card));
    if (p === 'lists') { const l = keep.get('lists', []); body.push(...l.map((x, i) => card(el('h2', { textContent: x.name }), ...x.ids.map((id) => byId(id)).filter(Boolean).map((b) => el('div', { className: 'mk' }, icon(b.kind === 'text' ? 'book' : 'pdf'), el('button', { className: 'go', onclick: () => open(b) }, el('strong', { textContent: b.title })), small('x', 'הסר מהרשימה', () => { x.ids = x.ids.filter((y) => y !== b.id); keep.set('lists', l); showMine(); }))), el('div', { className: 'row' }, btn('מחק את הרשימה', () => { l.splice(i, 1); keep.set('lists', l); showMine(); })))), ...(l.length ? [] : [empty('פתח ספר ולחץ בסרגל הצד על "שמור לרשימה"')])); }
    if (p === 'desks') { const l = keep.get('desks', []), name = el('input', { placeholder: 'שם לשולחן, למשל: חבורה בבבא מציעא', maxLength: 60 }); body.push(card(el('h2', { textContent: 'שמור את הספרים הפתוחים עכשיו' }), el('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); if (!S.tabs.length) { toast('אין ספרים פתוחים'); return; } keep.set('desks', [{ name: name.value.trim() || 'שולחן עבודה', ids: [...S.tabs], last: S.last }, ...l]); showMine(); } }, name, el('button', { className: 'main', textContent: 'שמור' }))), ...l.map((d, i) => card(el('h2', { textContent: d.name }), el('p', { textContent: d.ids.map((id) => byId(id)?.title).filter(Boolean).join(', ') }), el('div', { className: 'row' }, btn('פתח', () => { const ok = d.ids.filter((id) => byId(id)); if (!ok.length) return; S.tabs = ok; open(byId(ok.includes(d.last) ? d.last : ok[0])); }, 'tonal'), btn('מחק', () => { l.splice(i, 1); keep.set('desks', l); showMine(); }))))); }
    if (p === 'log') { const l = keep.get('log', []); let day = ''; const rows = []; l.forEach((x) => { const d = new Date(x.t).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }); if (d !== day) { day = d; rows.push(el('h2', { textContent: d })); } rows.push(el('div', { className: 'mk' }, icon({ book: 'book', search: 'search', ask: 'spark' }[x.kind]), el('button', { className: 'go', onclick: () => { if (x.kind === 'book') { const b = byId(x.id); if (b) open(b); } else if (x.kind === 'search') { opt.table = false; deep(x.text); } else { $('quickAsk').value = x.text; $('app').classList.remove('nolist'); $('app').classList.add('showlist'); $('quickAsk').focus(); } } }, el('strong', { textContent: x.text })), el('small', { textContent: new Date(x.t).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) }), small('trash', 'מחק', () => { keep.set('log', l.filter((y) => y !== x)); showMine(); }))); }); body.push(l.length ? card(...rows) : empty('כאן יופיעו הספרים שפתחת, החיפושים והשאלות')); if (l.length) body.push(el('div', { className: 'row' }, btn('מחק את כל ההיסטוריה', () => { keep.set('log', []); keep.set('recent', []); showMine(); }))); }
    screen('mine', el('h1', { textContent: 'שלי' }), sw, ...body, el('p', { className: 'soft', textContent: S.admin ? 'נשמר במאגר שלך, ומופיע בכל מחשב שבו תיכנס כמנהל.' : 'נשמר בדפדפן הזה בלבד.' }));
  }
  function toList(one) {
    const b = one?.id ? one : S.book, many2 = Array.isArray(one) ? one : null, ids = many2 || [b.id], l = keep.get('lists', []), name = el('input', { placeholder: 'רשימה חדשה', maxLength: 60 });
    ask('שמור לרשימה', ...l.map((x) => { const i = el('input', { type: 'checkbox', checked: ids.every((k) => x.ids.includes(k)), onchange: () => { x.ids = i.checked ? [...new Set([...x.ids, ...ids])] : x.ids.filter((y) => !ids.includes(y)); keep.set('lists', l); } }); return el('label', { className: 'check' }, i, x.name); }), el('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); if (!name.value.trim()) return; keep.set('lists', [...l, { name: name.value.trim(), ids }]); $('pop').close(); toast('נשמר ברשימה'); } }, name, el('button', { className: 'main', textContent: 'צור' })));
  }
  function ask(title, ...kids) { $('popTitle').textContent = title; $('popBody').replaceChildren(...kids); $('pop').showModal(); }
  function details() {
    const b = S.book, p = pdf(), rows = [['שם', b.title], ['מחבר', b.kind === 'hb' ? author(b.author) : b.author], ['שנה', b.year], ['מקום הדפסה', b.place], ['נושא', b.kind === 'hb' ? (b.tags || '').replace(/,/g, ', ') : b.topic], ['עמודים', p?.count || b.pages], ['מקור', { text: 'ספריית אוצריא', hb: 'היברובוקס', mine: 'המאגר שלי' }[b.kind]], ['המקום הנוכחי', place(here())]].filter(([, v]) => v);
    const hid = keep.get('hidden', []); ask('פרטי הספר', el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])), el('div', { className: 'row' }, btn('הסתר את הספר מהרשימה', () => { keep.set('hidden', [...new Set([...hid, b.id])]); $('pop').close(); refresh(); toast('הספר הוסתר. אפשר להחזיר אותו בהגדרות.'); })));
  }
  const address = () => `${location.origin}${location.pathname}#${S.book.id}/${here()}`;
  async function share() { const text = [S.book.title, place(here())].filter(Boolean).join(', '); try { if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title: text, url: address() }); else { await navigator.clipboard.writeText(`${text}\n${address()}`); toast('הקישור למקום הזה הועתק'); } } catch (e) { if (e.name !== 'AbortError') ask('קישור למקום הזה', el('input', { value: address(), readOnly: true, onfocus: (x) => x.target.select() })); } }
  function region() { const p = pdf(); if (!p) return; pickArea('סמן בעכבר את האזור להגדלה', (r) => { const f = p.locate(r); if (!f) return; p.zoomTo(f, r); }); }
  function reading(on = !$('app').classList.contains('reading')) { $('app').classList.toggle('reading', on); if (on) toast('מצב קריאה. ליציאה: מקש אסקייפ או הכפתור בסרגל'); buildTools(); }

  // ---------- כפתורים מהירים ----------
  function quick() {
    const l = keep.get('quick', []), put = (x) => { keep.set('quick', [...l.filter((y) => y.id !== x.id || y.kind !== x.kind), x].slice(-20)); $('pop').close(); buildShortcuts(); }, c = S.cats.get(S.cat), b = S.book;
    ask('כפתורים מהירים', el('p', { className: 'soft', textContent: 'קטגוריה או ספר שיופיעו תמיד בפס העליון.' }), ...(b ? [btn(`הוסף את הספר: ${b.title}`, () => put({ kind: 'book', id: b.id, title: b.title }))] : []), ...(c ? [btn(`הוסף את הקטגוריה: ${c.title}`, () => put({ kind: 'cat', id: c.id, title: c.title }))] : []), ...(!b && !c ? [el('p', { textContent: 'פתח ספר או קטגוריה, ולחץ שוב כאן.' })] : []), ...l.map((x) => el('div', { className: 'mk' }, el('span', { className: 'go', textContent: x.title }), small('trash', 'הסר', () => { keep.set('quick', l.filter((y) => y !== x)); $('pop').close(); buildShortcuts(); }))));
  }
  const quickButtons = () => [...keep.get('quick', []).map((x) => { const b = btn(x.title, () => { if (x.kind === 'set') { for (const id of x.ids) if (byId(id) && !S.tabs.includes(id)) S.tabs.push(id); const f = byId(x.ids[0]); if (f) open(f); } else if (x.kind === 'cat') pick(x.id); else { const k = byId(x.id); if (k) open(k); } }); b.setAttribute('aria-pressed', x.kind === 'cat' && x.id === S.cat); return b; }), small('plus1', 'הוסף כפתור מהיר', quick)];

  // ---------- הגדרות ----------
  const dark = matchMedia('(prefers-color-scheme:dark)');
  function apply() {
    const s = get(), r = document.documentElement, night = s.theme === 'dark' || (s.theme === 'auto' && dark.matches); r.dataset.theme = night ? 'dark' : 'light'; const c = ACCENTS[s.color]?.[1] || '';
    for (const [k, v] of Object.entries({ '--main': night ? `color-mix(in srgb,${c} 45%,#fff)` : c, '--pick': `color-mix(in srgb,${c} ${night ? 45 : 24}%,var(--base))`, '--ask': `color-mix(in srgb,${c} ${night ? 28 : 12}%,var(--base))`, '--hover': `color-mix(in srgb,${c} 10%,transparent)`, '--bar': `color-mix(in srgb,${c} 9%,${night ? '#1e1e20' : '#f1f0ee'})`, '--base': night ? '#151517' : '#fdfdfc', '--card': night ? '#242427' : '#fefefd', '--line': `color-mix(in srgb,${c} 18%,${night ? '#46464a' : '#d6d5d2'})`, '--panel': `color-mix(in srgb,${c} 5%,${night ? '#1a1a1c' : '#f6f5f3'})` })) if (c) r.style.setProperty(k, v); else r.style.removeProperty(k);
    r.style.setProperty('--book', (FONTS[s.font] || FONTS.frank)[1]); r.classList.toggle('dense', s.rows === 'small'); S.row = s.rows === 'small' ? 27 : 34; paint();
  }
  dark.addEventListener('change', apply);
  function settings() {
    const s = get(), set = (k, v) => { keep.set('set', { ...get(), [k]: v }); apply(); if (k === 'off' && S.book) buildTools(); }, choice = (k, title, list) => el('div', { className: 'card' }, el('h2', { textContent: title }), el('div', { className: 'pair' }, ...list.map(([v, t]) => { const b = btn(t, () => { set(k, v); settings(); }); b.setAttribute('aria-pressed', s[k] === v); return b; })));
    const hid = keep.get('hidden', []);
    screen('settings', el('h1', { textContent: 'הגדרות' }), choice('theme', 'רקע', [['auto', 'לפי המחשב'], ['light', 'בהיר'], ['dark', 'כהה']]), choice('color', 'צבע', Object.entries(ACCENTS).map(([k, [t]]) => [k, t])), choice('font', 'גופן הספרים', Object.entries(FONTS).map(([k, [t]]) => [k, t])), choice('rows', 'רשימת הספרים', [['big', 'מרווחת'], ['small', 'צפופה']]), choice('tabs', 'פתיחת ספר חדש', [['new', 'בלשונית נוספת'], ['same', 'במקום הספר הפתוח']]), choice('click', 'לחיצה על קטע בספר', [['on', 'פותחת את המפרשים שעליו'], ['off', 'לא פותחת כלום']]),
      el('div', { className: 'card' }, el('h2', { textContent: 'הכלים שבסרגל הצד' }), el('div', { className: 'opts' }, ...Object.entries(TOOLS).map(([k, t]) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: !s.off.includes(k), onchange: (e) => set('off', e.target.checked ? get().off.filter((x) => x !== k) : [...get().off, k]) }), t)))),
      el('div', { className: 'card' }, el('h2', { textContent: 'קיצורי מקלדת' }), ...KEYS.map(([t, k]) => el('div', { className: 'time' }, el('span', { textContent: t }), el('b', { textContent: k, dir: 'ltr' })))),
      ...(hid.length ? [el('div', { className: 'card' }, el('h2', { textContent: 'ספרים שהסתרת' }), ...hid.map((id) => el('div', { className: 'mk' }, el('span', { className: 'go', textContent: byId(id)?.title || id }), btn('החזר', () => { keep.set('hidden', hid.filter((x) => x !== id)); refresh(); settings(); })))) ] : []),
      el('div', { className: 'row' }, btn('חזרה להגדרות הרגילות', () => { keep.set('set', {}); apply(); buildShortcuts(); settings(); })));
  }

  // ---------- גימטריה ----------
  function gematria() {
    const box = el('input', { type: 'search', placeholder: 'מילה, פסוק או מספר' }), out = el('div');
    screen('library', el('div', { className: 'wide' }, el('h1', { textContent: 'גימטריה בתנ"ך' }), el('div', { className: 'path' }, btn('ספרייה', () => showLibrary())), el('form', { className: 'searchline', onsubmit: async (e) => { e.preventDefault(); if (!box.value.trim()) return; out.replaceChildren(el('p', { textContent: 'מחשב…' })); try { const r = await call('gematria', { query: { q: box.value } }); out.replaceChildren(el('h2', { textContent: `${r.sum.toLocaleString('he')}` }), el('p', { className: 'soft', textContent: r.total ? `${r.total.toLocaleString('he')} מקומות בתנ"ך שווים לזה. מוצגים ${r.hits.length} שונים, הקצרים קודם.` : 'אין בתנ"ך מילים רצופות ששוות לזה' }), ...r.hits.map((h) => el('button', { className: 'hit', onclick: () => { const b = byId(h.id); if (b) open(b, h.line, null, words(h.text)); } }, el('strong', { textContent: h.at }), el('span', { textContent: h.text })))); } catch (x) { out.replaceChildren(el('p', { className: 'err', textContent: x.message })); } } }, icon('search'), box, el('button', { className: 'main', textContent: 'חשב' })), out)); box.focus();
  }
  // ---------- מקלדת ----------
  addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return; const free = !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.ctrlKey && !e.altKey && !e.metaKey, p = pdf(), hit = (fn) => { e.preventDefault(); fn(); };
    if (e.altKey && !e.ctrlKey && /^Digit[1-9]$/.test(e.code)) { const b = byId(keep.get('hot', {})[e.code[5]]); if (b) hit(() => open(b)); return; }
    if (e.key === 'F4' && !e.altKey && !$('app').hidden) return hit(() => deep());
    if (e.key === 'Escape') { hideBar(); if ($('app').classList.contains('reading') && !$('view').classList.contains('select')) reading(false); return; }
    if (!S.book) return;
    if (e.key === 'F2') hit(() => { $('find').focus(); $('find').select(); }); else if (e.key === 'F8') hit(() => reading()); else if (e.key === 'F9') hit(() => toggleNav()); else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyP' && !S.book.lock) hit(() => $('tools').querySelector('[data-tool=print]')?.click());
    else if (!free) return; else if (e.code === 'KeyB') hit(bookmark); else if (e.code === 'KeyN') hit(() => note()); else if (e.key === '+' || e.key === '=') hit(() => $('tools').querySelector('[data-tool=plus]')?.click()); else if (e.key === '-') hit(() => $('tools').querySelector('[data-tool=minus]')?.click());
    else if (p && e.key === 'Home') hit(() => p.go(1)); else if (p && e.key === 'End') hit(() => p.go(p.count));
  });
  $('mineBtn').onclick = () => { history.replaceState(null, '', '#'); showMine(); }; $('setBtn').onclick = () => { history.replaceState(null, '', '#'); settings(); };
  return { deep, log, apply, settings, get, quickButtons, drawPage, drawText, details, toList, share, region, reading, bookmark, note, gematria, area, nav, hideBar: () => hideBar(), place, markSelection, aboutMarked, startAbout, noteAt, findIn, deepFor, deepIn, source, author, shortcuts: () => buildShortcuts(),
    opened(list) { toc = list; $('navFilter').value = ''; nav(tab === 'results' && !results ? 'toc' : tab); if (side?.about || (side?.lines && side.of === S.book)) return; const back = isText() && lastLine.get(S.book.id); if (side?.lines) { side = null; $('side').hidden = true; } if (back != null && back !== false) { onLine(back); return; } if (side) { if (isText() && side.book.id !== S.book.id && commentaries().includes(side.book)) { side.key = null; fillSide().catch(() => {}); } else closeSide(); } },
    closed() { linkLine = null; linkRun++; runId++; results = null; toc = []; hideBar(); $('findStatus').textContent = ''; $('scope').hidden = true; },
    deepMarked, headAt, linkAt, markRect, hotkey, editions, toIndex, ask, setWords, moved() { follow(); clearTimeout(this.v); this.v = setTimeout(() => { if (!S.book) return; const n = here(), l = (visits.get(S.book.id) || []).filter((x) => x !== n); visits.set(S.book.id, [n, ...l].slice(0, 12)); }, 2500); clearTimeout(this.w); this.w = setTimeout(() => { fillSide().catch(() => {}); if (tab === 'links' && linkLine == null) showLinks(); }, 250); } };
}
