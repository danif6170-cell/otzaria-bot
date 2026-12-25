// חיפוש בתוכן, חלונית הניווט, מפרשים, סימניות והערות, היסטוריה והגדרות.
const GAP = '["\'׳״\\u0591-\\u05c7]*', COLORS = { yellow: 'צהוב', green: 'ירוק', blue: 'תכלת', pink: 'ורוד' };
const TOOLS = { two: 'שני עמודים', width: 'התאם לרוחב', height: 'התאם לגובה', reading: 'מצב קריאה', full: 'מסך מלא', region: 'הגדל אזור', plus: 'הגדל', minus: 'הקטן', snip: 'סמן קטע והעתק', print: 'הדפסה', mark: 'סימניה', note: 'הערה', light: 'הדגשה', star: 'מועדפים', tolist: 'שמור לרשימה', info: 'פרטי הספר', share: 'שתף', window: 'חלון חדש', down: 'הורדה למחשב' };
const ACCENTS = { brown: ['חום אוצריא', ''], blue: ['כחול', '#23548f'], green: ['ירוק', '#2f6b45'], wine: ['בורדו', '#8a2f3f'], purple: ['סגול', '#6b4597'], grey: ['אפור', '#565e66'] };
const FONTS = { frank: ['פרנק ריהל', 'Frank,"FrankRuehl","David",serif'], david: ['דוד', '"David","David CLM",Frank,serif'], arial: ['אריאל', 'Arial,"Segoe UI",sans-serif'] };
const KEYS = [['חיפוש בתוכן הספר', 'F2'], ['חיפוש בתוכן כל הספרים', 'F4'], ['מצב קריאה', 'F8'], ['חלונית הניווט', 'F9'], ['סימניה במקום הזה', 'B'], ['הערה במקום הזה', 'N'], ['הדפסה', 'Ctrl + P'], ['העמוד הבא והקודם', '← →'], ['העמוד הראשון והאחרון', 'Home / End'], ['הגדלה והקטנה', '+ −'], ['יציאה ממצב קריאה', 'Esc']];
export function setup({ S, $, el, icon, keep, toast, open, pdf, byId, under, screen, showHome, showLibrary, refresh, paint, buildTools, buildShortcuts, plain, gz, call, author, pick, sendAsk, safe, frame, pickArea }) {
  const words = (q) => plain(q).replace(/[^\u05d0-\u05ea0-9a-z/ ]/g, ' ').split(/[\s/]+/).filter((w) => w.length > 1 || /\d/.test(w));
  const rx = (list) => new RegExp(list.map((w) => [...w].join(GAP)).join('|'), 'g');
  const get = () => ({ theme: 'auto', color: 'brown', rows: 'big', font: 'frank', tabs: 'new', off: [], ...keep.get('set', {}) });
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
  const TABS = { toc: 'תוכן', results: 'תוצאות', comments: 'מפרשים', mine: 'שלי', recent: 'אחרונים' };
  function nav(t = tab) {
    tab = t; if ($('reader').classList.contains('nonav') || !S.book) return; keep.set('navtab', t);
    $('navTabs').replaceChildren(...Object.entries(TABS).filter(([k]) => k !== 'comments' || S.book.kind === 'text').map(([k, name]) => { const b = btn(name, () => nav(k)); b.setAttribute('aria-pressed', k === tab); return b; }));
    if (tab === 'comments' && S.book.kind !== 'text') tab = 'toc';
    const body = $('navBody'), f = $('navFilter'), q = plain(f.value); f.hidden = !['toc', 'comments'].includes(tab); f.placeholder = tab === 'toc' ? 'חפש כותרת או עמוד' : 'חפש מפרש';
    if (tab === 'toc') {
      const p = pdf(), list = toc.length ? toc : p ? Array.from({ length: p.count }, (_, i) => [0, `עמוד ${i + 1}`, i + 1]) : [];
      const show = list.filter(([, t]) => !q || plain(t).includes(q)).slice(0, 3000);
      body.replaceChildren(...show.map(([l, t, n]) => { const b = btn(t, () => goTo(n), 'line'); b.style.paddingInlineStart = `${8 + Math.max(0, l - 1) * 13}px`; b.dataset.n = n; return b; })); if (!show.length) body.append(el('p', { textContent: 'לא נמצא' })); follow();
    } else if (tab === 'results') showResults();
    else if (tab === 'comments') {
      const list = commentaries().filter((b) => !q || b.key.includes(q));
      body.replaceChildren(...(list.length ? list.map((b) => { const name = b.title.replace(/ על .*$/, '') || b.title, r = el('div', { className: `line two${side?.book.id === b.id ? ' on' : ''}` }, btn(name, () => showSide(b)), small('window', 'פתח בלשונית', () => openAlong(b))); r.title = b.title; return r; }) : [el('p', { textContent: 'אין מפרשים לספר הזה בספריית אוצריא' })]));
    } else if (tab === 'mine') {
      const list = marks().filter((m) => m.book === S.book.id).sort((a, b) => a.n - b.n);
      body.replaceChildren(el('div', { className: 'pair' }, btn('סימניה כאן', () => bookmark()), btn('הערה כאן', () => note())), ...list.map((m) => markLine(m)), ...(list.length ? [] : [el('p', { textContent: 'עדיין אין כאן סימניות, הערות או הדגשות' })]));
    } else body.replaceChildren(...keep.get('recent', []).map((r) => [byId(r.id), r]).filter(([b]) => b && b.id !== S.book.id).slice(0, 25).map(([b, r]) => { const x = btn(b.title, () => open(b), 'line'); x.append(el('small', { textContent: ` ${r.at || ''}` })); return x; }));
  }
  function follow() {
    if (tab !== 'toc') return; let on = null; const n = here();
    for (const b of $('navBody').children) { b.classList.remove('on'); if (Number(b.dataset.n) <= n) on = b; }
    if (on) { on.classList.add('on'); const box = $('navBody'); if (on.offsetTop < box.scrollTop || on.offsetTop + 30 > box.scrollTop + box.clientHeight) box.scrollTop = on.offsetTop - box.clientHeight / 3; }
  }
  $('navFilter').oninput = () => nav(); $('navBtn').onclick = () => toggleNav();
  $('reader').classList.toggle('nonav', !keep.get('nav', matchMedia('(min-width:1100px)').matches));

  // ---------- חיפוש בתוכן הספר הפתוח ----------
  const scope = () => document.querySelector('#scope [aria-pressed=true]')?.dataset.v || 'all';
  document.querySelectorAll('#scope button').forEach((b) => { b.onclick = () => { document.querySelectorAll('#scope button').forEach((x) => x.setAttribute('aria-pressed', x === b)); if ($('find').value.trim()) find(); }; });
  $('find').onfocus = () => { $('scope').hidden = false; };
  document.addEventListener('pointerdown', (e) => { if (!$('findForm').contains(e.target)) $('scope').hidden = true; });
  $('findForm').onsubmit = (ev) => { ev.preventDefault(); find(); };
  $('find').addEventListener('input', () => { if (!$('find').value) { runId++; results = null; setWords([]); $('findStatus').textContent = ''; if (tab === 'results') nav(); } });
  function setWords(list) { const v = S.view; if (!v || String(v.words || '') === String(list)) return; v.words = list; repaint(); }
  function repaint() { const p = pdf(); if (p) { for (const s of p.sheets) { if (!p.live.has(s)) continue; for (const x of s.el.querySelectorAll('.hit')) x.classList.remove('hit'); p.mark(s); drawPage(s); } } else if (isText()) S.view.redraw(); }
  async function find() {
    const raw = $('find').value.trim(), v = S.view, st = $('findStatus'), list = words(raw); if (!list.length || !v) return;
    const run = ++runId, p = pdf(), phrase = /^["״].*["״]$/.test(raw) ? list.join(' ') : '', only = scope() === 'here', out = []; let letters = false;
    const test = (t) => { const x = plain(t); return phrase ? x.includes(phrase) : list.every((w) => x.includes(w)); };
    const bit = (t) => { const x = t.replace(/\s+/g, ' ').trim(), m = rx(list).exec(x), at = Math.max(0, (m?.index || 0) - 45); return (at ? '…' : '') + x.slice(at, at + 130); };
    const start = here(); $('scope').hidden = true; results = { q: raw, list: out, done: false, at: -1 }; setWords(list); $('reader').classList.remove('nonav'); nav('results'); const old = () => run !== runId || S.view !== v; let last = 0;
    try {
      if (p) {
        const from = only ? p.want : 1, to = only ? p.want : p.count;
        for (let n = from; n <= to; n++) { st.textContent = `עמוד ${n} מתוך ${to}`; const t = await p.text(n); if (old()) return; letters ||= /[א-ת]/.test(t); if (test(t)) out.push({ n, at: `עמוד ${n}`, text: bit(t) }); if (results.at < 0 && n >= start && out.at(-1)?.n === n) jump(out.length - 1); else if (out.length !== last && n % 8 === 0) { last = out.length; showResults(); } }
      } else {
        const { starts, toc: heads } = v.info, i = heads.findLastIndex(([, , n]) => n <= v.at), from = only && i >= 0 ? heads[i][2] : 0, to = only && i >= 0 ? heads.slice(i + 1).find((h) => h[2] > from)?.[2] ?? starts[v.last] : starts[v.last]; letters = true;
        for (let k = v.part(from); k < v.last && starts[k] < to; k++) { st.textContent = `${Math.round(k / v.last * 100)}%`; const rows = await v.load(k); if (old()) return; rows.forEach((h, j) => { const n = starts[k] + j; if (n < from || n >= to) return; const t = v.clean(h); if (test(t)) out.push({ n, at: place(n), text: bit(t) }); }); if (out.length !== last) { last = out.length; showResults(); } }
      }
    } catch (e) { if (old()) return; console.error(e); st.textContent = 'החיפוש נעצר'; results.error = e.message; results.done = true; showResults(); return; }
    results.done = true; results.bare = !letters; st.textContent = letters ? out.length.toLocaleString('he') : 'אין טקסט'; showResults();
    if (out.length && results.at < 0) jump(Math.max(0, out.findIndex((r) => r.n >= start)));
  }
  function jump(i) { if (!results?.list.length) return; const n = results.list.length; results.at = (i + n) % n; const r = results.list[results.at]; const p = pdf(); if (p) p.go(r.n); else S.view.show(r.n); showResults(); }
  function showResults() {
    if (tab !== 'results') return; const body = $('navBody'), top = body.scrollTop;
    if (!results) { body.replaceChildren(el('p', { textContent: 'כתוב מילים בתיבה "חפש בתוכן הספר" שמעל הדף, והמקומות יופיעו כאן.' }), el('p', { className: 'soft', textContent: 'מילים במירכאות יימצאו רק כשהן צמודות.' })); return; }
    const r = results, list = words(r.q);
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
    side = { book: b, key: null }; $('side').hidden = false; $('sideTitle').textContent = b.title; if (tab === 'comments') nav(); if ($('stage').clientWidth < 900 && !$('reader').classList.contains('nonav')) { $('reader').classList.add('nonav'); toast('חלונית הניווט נסגרה כדי לפנות מקום. F9 או הכפתור שליד שם הספר פותחים אותה'); }
    try { side.info = await gz(`t/${b.n}/i.gz`); if (side?.book === b) await fillSide(); } catch (e) { $('sideBody').textContent = e.message; }
  }
  async function fillSide() {
    if (!side?.info || !isText()) return; const want = pathAt(S.view.info, S.view.at), i = along(side.info, want), key = `${i}`; if (side.key === key) return; side.key = key; const mine = side, body = $('sideBody');
    if (i < 0) { body.replaceChildren(el('p', { className: 'soft', textContent: 'אין פירוש על המקום הזה' })); return; }
    const { toc: h, starts } = side.info, from = h[i][2], to = Math.min(from + 250, h.slice(i + 1).find((x) => x[0] <= h[i][0])?.[2] ?? starts.at(-1)), rows = [];
    for (let k = 0; k + 1 < starts.length; k++) if (starts[k] < to && starts[k + 1] > from) { const part = await gz(`t/${side.book.n}/${k}.gz`); if (side !== mine || side.key !== key) return; part.forEach((t, j) => { const n = starts[k] + j; if (n >= from && n < to) rows.push(t); }); }
    body.replaceChildren(...rows.map((t) => { const d = el('div'); d.append(safe(t)); return d; })); body.className = side.book.lock ? 'locked' : ''; body.oncopy = side.book.lock ? (e) => e.preventDefault() : null; body.scrollTop = 0; mine.at = from;
  }
  const closeSide = () => { side = null; $('side').hidden = true; if (tab === 'comments') nav(); };
  $('sideClose').onclick = closeSide; $('sideOpen').onclick = () => { if (side) open(side.book, side.at || 0); };

  // ---------- סימניות, הערות והדגשות ----------
  const marks = () => keep.get('notes', []), save = (l) => { keep.set('notes', l.slice(-3000)); repaint(); if (tab === 'mine') nav(); };
  const make = (kind, more) => ({ id: uid(), book: S.book.id, title: S.book.title, n: here(), at: place(here()), kind, time: Date.now(), ...more });
  function bookmark() { if (!S.view) return; const n = here(), old = marks().find((m) => m.book === S.book.id && m.kind === 'mark' && m.n === n); save(old ? marks().filter((m) => m !== old && m.id !== old.id) : [...marks(), make('mark')]); toast(old ? 'הסימניה הוסרה' : `סימניה נוספה: ${place(n)}`); }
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
    const kind = { mark: 'סימניה', note: 'הערה', light: 'הדגשה' }[m.kind], t = m.text || m.quote || '', body = el('span', { textContent: t.length > 220 && !full ? `${t.slice(0, 220)}…` : t });
    return el('div', { className: 'mk' }, icon(m.kind), el('button', { type: 'button', className: 'go', onclick: () => (S.book?.id === m.book ? goTo(m.n) : goMark(m)) }, el('strong', { textContent: full ? [m.title, m.at].filter(Boolean).join(', ') : m.at || kind }), ...(t ? [body] : [])), ...(m.kind === 'mark' ? [] : [small('edit', 'ערוך', () => note(m))]), small('trash', 'מחק', () => { save(marks().filter((x) => x.id !== m.id)); after(); }));
  }
  function area(kind) { const p = pdf(); if (!p) { toast(isText() ? 'סמן מילים בעכבר, ובחר בתפריט שייפתח' : 'הספר עוד נפתח'); return; } pickArea('סמן בעכבר את האזור. לביטול: מקש אסקייפ', (r) => { const f = p.locate(r); if (!f) { toast('הסימון אינו על דף'); return; } const m = make(kind, { n: f.n, at: `עמוד ${f.n}`, rect: [f.x, f.y, f.w, f.h], color: 'yellow' }); if (kind === 'note') note(null, m); else save([...marks(), m]); }); }
  function drawPage(s) {
    for (const x of s.el.querySelectorAll('.area,.flag')) x.remove(); if (!S.book) return;
    for (const m of marks()) if (m.book === S.book.id && m.n === s.n) {
      if (m.rect) { const [x, y, w, h] = m.rect, d = el('button', { type: 'button', className: `area ${m.color || 'yellow'}${m.text ? ' has' : ''}`, title: m.text || 'הדגשה', onclick: () => note(m) }); d.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`; s.el.append(d); }
      else { const f = small(m.kind, m.text || 'סימניה', () => (m.kind === 'mark' ? null : note(m))); f.className = 'flag'; f.style.top = `${6 + s.el.querySelectorAll('.flag').length * 30}px`; s.el.append(f); }
    }
  }
  function drawText(root) {
    const first = Number(root.firstElementChild?.dataset.line || 0), list = S.view.words;
    for (const m of marks()) if (m.book === S.book.id) { const d = root.children[m.n - first]; if (!d?.dataset?.line) continue; if (m.quote) { const i = d.textContent.indexOf(m.quote, m.off || 0), at = i >= 0 ? i : d.textContent.indexOf(m.quote); if (at >= 0) wrap(d, at, at + m.quote.length, { className: `light ${m.color || 'yellow'}${m.text ? ' has' : ''}`, title: m.text || '', onclick: () => note(m) }); } else { const f = small(m.kind, m.text || 'סימניה', () => (m.kind === 'mark' ? null : note(m))); f.className = 'flag'; d.classList.add('flagged'); d.append(f); } }
    if (list?.length) for (const d of root.children) if (d.dataset.line) paintWords(d, list);
  }
  // תפריט קטן ליד מילים שסומנו
  let bar; const hideBar = () => { bar?.remove(); bar = null; };
  document.addEventListener('selectionchange', () => { clearTimeout(document.selWait); document.selWait = setTimeout(showBar, 350); });
  document.addEventListener('pointerdown', (e) => { if (bar && !bar.contains(e.target)) hideBar(); });
  function showBar() {
    const sel = getSelection(), t = String(sel).replace(/\s+/g, ' ').trim(); if (bar?.contains(document.activeElement)) return; hideBar(); if (!t || !S.book || S.book.lock || !sel.rangeCount || !$('view').contains(sel.anchorNode)) return;
    const r = sel.getRangeAt(0).getBoundingClientRect(), line = isText() ? (sel.getRangeAt(0).startContainer.parentElement || sel.anchorNode).closest('#text>div[data-line]') : null, few = t.split(' ').slice(0, 8).join(' ');
    const mark = (kind) => { const rg = sel.getRangeAt(0), pre = document.createRange(); pre.selectNodeContents(line); pre.setEnd(rg.startContainer, rg.startOffset); const off = String(pre).length, quote = line.textContent.slice(off, off + String(rg).length).split('\n')[0]; const more = { n: Number(line.dataset.line), at: place(Number(line.dataset.line)), quote, off, color: 'yellow' }; sel.removeAllRanges(); hideBar(); if (kind === 'note') note(null, more); else save([...marks(), make('light', more)]); };
    bar = el('div', { id: 'selbar' }, btn('העתק', () => navigator.clipboard.writeText(t).then(() => { toast('הועתק'); hideBar(); }, () => toast('הדפדפן חסם את ההעתקה'))), ...(line ? [btn('הדגש', () => mark('light')), btn('הערה', () => mark('note'))] : []), btn('חפש בספר', () => { $('find').value = few; hideBar(); find(); }), btn('בכל הספרים', () => { hideBar(); deep(few); }), ...(S.gemini ? [btn('שאל', () => { hideBar(); $('quickAsk').value = `הסבר: "${t.slice(0, 600)}" (${[S.book.title, place(line ? Number(line.dataset.line) : here())].filter(Boolean).join(', ')})`; $('app').classList.remove('nolist'); $('quickAsk').focus(); })] : []));
    bar.onpointerdown = (e) => e.preventDefault(); $('reader').append(bar); const w = bar.offsetWidth, h = bar.offsetHeight; bar.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2))}px`; bar.style.top = `${r.top > h + 60 ? r.top - h - 8 : Math.min(innerHeight - h - 6, r.bottom + 8)}px`;
  }

  // ---------- חיפוש בתוכן כל הספרים ----------
  let deepRun = 0; const opt = { x: false, s: false, o: false, d: '', n: '', cat: '', sort: 'rank', book: '' };
  function deep(q = '', from = 0, before = []) {
    const run = ++deepRun, box = el('input', { type: 'search', placeholder: 'מילים מתוך הספרים', value: q }), more = el('details', { id: 'more', open: keep.get('more', false) }), out = el('div', { id: 'deepOut' });
    box.setAttribute('aria-label', 'חיפוש בתוכן כל הספרים'); const again = () => { if (box.value.trim()) deep(box.value.trim()); };
    const check = (k, text, flip) => { const i = el('input', { type: 'checkbox', checked: flip ? !opt[k] : opt[k], onchange: () => { opt[k] = flip ? !i.checked : i.checked; } }); return el('label', { className: 'check' }, i, text); };
    const choose = (k, text, list) => { const s = el('select', { onchange: () => { opt[k] = s.value; } }, ...list.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = opt[k]; return el('label', {}, text, s); };
    const tops = [...S.cats.values()].filter((c) => c.parent == null && c.title !== 'אודות התוכנה'), kids = tops.flatMap((c) => [[c.id, c.title], ...[...S.cats.values()].filter((k) => k.parent === c.id).slice(0, 40).map((k) => [k.id, `\u00a0\u00a0\u00a0${k.title}`])]), last = byId(S.last), not = el('input', { value: opt.n, placeholder: 'מילים שלא יופיעו', oninput: () => { opt.n = not.value; } });
    more.append(el('summary', { textContent: 'חיפוש מתקדם' }), el('div', { className: 'opts' }, choose('d', 'מרחק בין המילים', [['', 'באותה פסקה'], ['0', 'צמודות'], ['3', 'עד 3 מילים ביניהן'], ['10', 'עד 10 מילים ביניהן'], ['30', 'עד 30 מילים ביניהן']]), choose('cat', 'תחום', [['', 'כל הספרים'], ...kids]), choose('sort', 'סדר התוצאות', [['rank', 'המתאימות קודם'], ['order', 'לפי סדר הספרייה']]), el('label', {}, 'בלי המילים', not), check('x', 'עם אותיות שימוש (והמלך, למלך)', true), check('s', 'כתיב מלא וחסר (קידושין, קדושין)'), check('o', 'לפי סדר המילים שכתבתי'), ...(last?.kind === 'text' ? [el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: opt.book === last.id, onchange: (e) => { opt.book = e.target.checked ? last.id : ''; } }), `רק בספר ${last.title}`)] : [])), el('p', { className: 'soft', textContent: 'קו נטוי בין מילים אומר: או זו או זו. למשל: גט/שטר קידושין' }));
    more.ontoggle = () => keep.set('more', more.open);
    screen('deep', el('div', { className: 'wide' }, el('h1', { textContent: 'חיפוש בתוכן הספרים' }), el('form', { className: 'searchline', onsubmit: (ev) => { ev.preventDefault(); again(); } }, icon('search'), box, el('button', { className: 'main', textContent: 'חפש' })), more, out));
    if (!q) { box.focus(); out.append(el('p', { className: 'soft', textContent: `החיפוש הוא בתוך ${S.books.length.toLocaleString('he')} ספרי הטקסט של אוצריא. בספר סרוק מהיברובוקס מחפשים אחרי שפותחים אותו, בתיבה "חפש בתוכן הספר".` })); return; }
    out.append(el('p', { textContent: 'מחפש…' })); if (!from) log('search', q);
    const ask = { q, from, sort: opt.sort, ...(opt.x ? { x: 1 } : {}), ...(opt.s ? { s: 1 } : {}), ...(opt.o ? { o: 1, ...(opt.d === '' ? { d: 50 } : {}) } : {}), ...(opt.d !== '' ? { d: opt.d } : {}), ...(opt.n ? { n: opt.n } : {}), ...(opt.book ? { book: opt.book.slice(2) } : opt.cat ? { cat: opt.cat } : {}) };
    call('search', { query: ask }).then((r) => {
      if (S.screen !== 'deep' || run !== deepRun) return; const list = words(q), all = [...before, ...r.hits], found = r.checked == null ? r.total : null;
      const hits = () => [...all.map((h) => { const t = el('span', { textContent: h.text }); paintWords(t, list); return el('button', { className: 'hit', onclick: () => { const b = byId(h.id); if (b) open(b, h.line, null, list); } }, el('strong', { textContent: h.at }), t); }), ...(r.more ? [btn('עוד תוצאות', () => { const top = $('home').scrollTop; deep(q, from + 40, all); $('home').scrollTop = top; }, 'tonal')] : [])];
      const books = () => r.books.map(([id, n]) => [byId(id), n]).filter(([b]) => b).map(([b, n]) => el('button', { className: 'hit count', onclick: () => { opt.book = b.id; S.last = b.id; deep(q); } }, el('strong', { textContent: b.title }), el('small', { textContent: b.author || '' }), el('b', { textContent: n.toLocaleString('he') })));
      const body = el('div'), sw = el('div', { className: 'pair' }), show = (byBook) => { [...sw.children].forEach((x, i) => x.setAttribute('aria-pressed', byBook === !!i)); body.replaceChildren(...(byBook ? books() : hits())); }; sw.append(btn('לפי מקומות', () => show(false)), btn('לפי ספרים', () => show(true)));
      out.replaceChildren(el('p', { className: 'soft', textContent: !all.length ? (r.checked ? `לא נמצא מקום שבו המילים קרובות כל כך. ב־${r.total.toLocaleString('he')} מקומות הן מופיעות באותה פסקה.` : 'לא נמצא') : found != null ? `${many(found, 'מקום אחד', 'מקומות')} ${r.books.length === 1 ? 'בספר אחד' : r.books.length >= 300 ? 'ביותר מ־300 ספרים' : `ב־${r.books.length} ספרים`}` : `${all.length}${r.more ? ' הראשונים' : ' מקומות'}${r.checked < r.total ? `, מתוך ${r.checked.toLocaleString('he')} המקומות המתאימים ביותר שנבדקו` : ''}` }), ...(r.common?.length && all.length && r.total > 480 && found != null ? [el('p', { className: 'soft', textContent: `${r.common.map((w) => `"${w}"`).join(', ')}: מילה נפוצה מאוד, ולכן היא נבדקה רק ב־480 המקומות המתאימים ביותר, והמספר הכולל משוער.` })] : !all.length && r.common?.length ? [el('p', { className: 'soft', textContent: 'המילים האלה נפוצות מאוד. הוסף מילה מיוחדת יותר.' })] : []), ...(opt.book ? [btn(`חפש בכל הספרים, ולא רק ב${byId(opt.book)?.title || 'ספר הזה'}`, () => { opt.book = ''; deep(q); })] : []), ...(all.length && found != null && !opt.book ? [sw] : []), body); show(false);
    }, (e) => { if (S.screen === 'deep' && run === deepRun) out.replaceChildren(el('p', { className: 'err', textContent: e.message })); });
  }

  // ---------- היסטוריה ----------
  function log(kind, text, id) { const l = keep.get('log', []).filter((x) => !(x.kind === kind && x.text === text)); keep.set('log', [{ kind, text, id, t: Date.now() }, ...l].slice(0, 400)); }

  // ---------- האזור האישי ----------
  let page = 'notes';
  function showMine(p = page) {
    page = p; const names = { notes: 'סימניות והערות', lists: 'רשימות', desks: 'שולחנות עבודה', log: 'היסטוריה' }, sw = el('div', { className: 'pair' }, ...Object.entries(names).map(([k, t]) => { const b = btn(t, () => showMine(k)); b.setAttribute('aria-pressed', k === p); return b; })), body = [];
    const card = (...k) => el('div', { className: 'card' }, ...k), empty = (t) => card(el('p', { textContent: t }));
    if (p === 'notes') { const l = marks().slice().sort((a, b) => b.time - a.time); body.push(l.length ? card(...l.slice(0, 500).map((m) => markLine(m, true))) : empty('כאן יופיעו הסימניות, ההערות וההדגשות שתוסיף בתוך הספרים')); }
    if (p === 'lists') { const l = keep.get('lists', []); body.push(...l.map((x, i) => card(el('h2', { textContent: x.name }), ...x.ids.map((id) => byId(id)).filter(Boolean).map((b) => el('div', { className: 'mk' }, icon(b.kind === 'text' ? 'book' : 'pdf'), el('button', { className: 'go', onclick: () => open(b) }, el('strong', { textContent: b.title })), small('x', 'הסר מהרשימה', () => { x.ids = x.ids.filter((y) => y !== b.id); keep.set('lists', l); showMine(); }))), el('div', { className: 'row' }, btn('מחק את הרשימה', () => { l.splice(i, 1); keep.set('lists', l); showMine(); })))), ...(l.length ? [] : [empty('פתח ספר ולחץ בסרגל הצד על "שמור לרשימה"')])); }
    if (p === 'desks') { const l = keep.get('desks', []), name = el('input', { placeholder: 'שם לשולחן, למשל: חבורה בבבא מציעא', maxLength: 60 }); body.push(card(el('h2', { textContent: 'שמור את הספרים הפתוחים עכשיו' }), el('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); if (!S.tabs.length) { toast('אין ספרים פתוחים'); return; } keep.set('desks', [{ name: name.value.trim() || 'שולחן עבודה', ids: [...S.tabs], last: S.last }, ...l]); showMine(); } }, name, el('button', { className: 'main', textContent: 'שמור' }))), ...l.map((d, i) => card(el('h2', { textContent: d.name }), el('p', { textContent: d.ids.map((id) => byId(id)?.title).filter(Boolean).join(', ') }), el('div', { className: 'row' }, btn('פתח', () => { const ok = d.ids.filter((id) => byId(id)); if (!ok.length) return; S.tabs = ok; open(byId(ok.includes(d.last) ? d.last : ok[0])); }, 'tonal'), btn('מחק', () => { l.splice(i, 1); keep.set('desks', l); showMine(); }))))); }
    if (p === 'log') { const l = keep.get('log', []); let day = ''; const rows = []; l.forEach((x) => { const d = new Date(x.t).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }); if (d !== day) { day = d; rows.push(el('h2', { textContent: d })); } rows.push(el('div', { className: 'mk' }, icon({ book: 'book', search: 'search', ask: 'spark' }[x.kind]), el('button', { className: 'go', onclick: () => { if (x.kind === 'book') { const b = byId(x.id); if (b) open(b); } else if (x.kind === 'search') deep(x.text); else { $('quickAsk').value = x.text; $('app').classList.remove('nolist'); $('app').classList.add('showlist'); $('quickAsk').focus(); } } }, el('strong', { textContent: x.text })), el('small', { textContent: new Date(x.t).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) }), small('trash', 'מחק', () => { keep.set('log', l.filter((y) => y !== x)); showMine(); }))); }); body.push(l.length ? card(...rows) : empty('כאן יופיעו הספרים שפתחת, החיפושים והשאלות')); if (l.length) body.push(el('div', { className: 'row' }, btn('מחק את כל ההיסטוריה', () => { keep.set('log', []); keep.set('recent', []); showMine(); }))); }
    screen('mine', el('h1', { textContent: 'שלי' }), sw, ...body, el('p', { className: 'soft', textContent: S.admin ? 'נשמר במאגר שלך, ומופיע בכל מחשב שבו תיכנס כמנהל.' : 'נשמר בדפדפן הזה בלבד.' }));
  }
  function toList() {
    const b = S.book, l = keep.get('lists', []), name = el('input', { placeholder: 'רשימה חדשה', maxLength: 60 });
    ask('שמור לרשימה', ...l.map((x) => { const i = el('input', { type: 'checkbox', checked: x.ids.includes(b.id), onchange: () => { x.ids = i.checked ? [...x.ids, b.id] : x.ids.filter((y) => y !== b.id); keep.set('lists', l); } }); return el('label', { className: 'check' }, i, x.name); }), el('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); if (!name.value.trim()) return; keep.set('lists', [...l, { name: name.value.trim(), ids: [b.id] }]); $('pop').close(); toast('נשמר ברשימה'); } }, name, el('button', { className: 'main', textContent: 'צור' })));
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
  const quickButtons = () => [...keep.get('quick', []).map((x) => { const b = btn(x.title, () => { if (x.kind === 'cat') pick(x.id); else { const k = byId(x.id); if (k) open(k); } }); b.setAttribute('aria-pressed', x.kind === 'cat' && x.id === S.cat); return b; }), small('plus1', 'הוסף כפתור מהיר', quick)];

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
    screen('settings', el('h1', { textContent: 'הגדרות' }), choice('theme', 'רקע', [['auto', 'לפי המחשב'], ['light', 'בהיר'], ['dark', 'כהה']]), choice('color', 'צבע', Object.entries(ACCENTS).map(([k, [t]]) => [k, t])), choice('font', 'גופן הספרים', Object.entries(FONTS).map(([k, [t]]) => [k, t])), choice('rows', 'רשימת הספרים', [['big', 'מרווחת'], ['small', 'צפופה']]), choice('tabs', 'פתיחת ספר חדש', [['new', 'בלשונית נוספת'], ['same', 'במקום הספר הפתוח']]),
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
    if (e.key === 'F4' && !e.altKey && !$('app').hidden) return hit(() => deep());
    if (e.key === 'Escape') { hideBar(); if ($('app').classList.contains('reading') && !$('view').classList.contains('select')) reading(false); return; }
    if (!S.book) return;
    if (e.key === 'F2') hit(() => { $('find').focus(); $('find').select(); }); else if (e.key === 'F8') hit(() => reading()); else if (e.key === 'F9') hit(() => toggleNav()); else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyP' && !S.book.lock) hit(() => $('tools').querySelector('[data-tool=print]')?.click());
    else if (!free) return; else if (e.code === 'KeyB') hit(bookmark); else if (e.code === 'KeyN') hit(() => note()); else if (e.key === '+' || e.key === '=') hit(() => $('tools').querySelector('[data-tool=plus]')?.click()); else if (e.key === '-') hit(() => $('tools').querySelector('[data-tool=minus]')?.click());
    else if (p && e.key === 'Home') hit(() => p.go(1)); else if (p && e.key === 'End') hit(() => p.go(p.count));
  });
  $('mineBtn').onclick = () => { history.replaceState(null, '', '#'); showMine(); }; $('setBtn').onclick = () => { history.replaceState(null, '', '#'); settings(); };
  return { deep, log, apply, settings, get, quickButtons, drawPage, drawText, details, toList, share, region, reading, bookmark, note, gematria, area, nav,
    opened(list) { toc = list; $('navFilter').value = ''; nav(tab === 'results' && !results ? 'toc' : tab); if (side) { if (isText() && side.book.id !== S.book.id && commentaries().includes(side.book)) { side.key = null; fillSide().catch(() => {}); } else closeSide(); } },
    closed() { runId++; results = null; toc = []; hideBar(); $('findStatus').textContent = ''; $('scope').hidden = true; },
    moved() { follow(); clearTimeout(this.w); this.w = setTimeout(() => { fillSide().catch(() => {}); }, 250); } };
}
