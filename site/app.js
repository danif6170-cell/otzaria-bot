import { askBot, bookParts, call, gz, gzText, hebrewBook, upload } from './store.js';
import { PdfView, plain } from './pdf-view.js';
import { setup } from './extra.js';
import { menus } from './menu.js';
import { watch } from './update.js';
import { clock, daf, dateTitle, times, today } from './day.js';
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const icon = (name) => { const d = document.createElement('span'); d.innerHTML = `<svg aria-hidden="true"><use href="icons.svg#${name}"/></svg>`; return d.firstChild; };
// הנתונים של המנהל נשמרים בנפרד, נשלחים למאגר, ונמחקים מהמחשב ביציאה
const SYNC = new Set(['stars', 'recent', 'notes', 'lists', 'desks', 'log', 'quick', 'hidden', 'set', 'index', 'starts', 'hot', 'names', 'pins']); let own = '', waiting = new Set(), pushing;
const keep = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(own + k)) ?? d; } catch { return d; } },
  set(k, v, silent) { try { localStorage.setItem(own + k, JSON.stringify(v)); } catch { /* הדפדפן חוסם שמירה */ } if (own && SYNC.has(k) && !silent) { const t = keep.get('times', {}); t[k] = Date.now(); keep.set('times', t); waiting.add(k); const slow = ['recent', 'log'].includes(k); if (!slow || !pushing) { clearTimeout(pushing); pushing = setTimeout(push, slow ? 120000 : 6000); } } },
};
async function push() {
  clearTimeout(pushing); pushing = null; const l = [...waiting]; if (!l.length || !own) return; waiting = new Set(); const t = keep.get('times', {});
  try { await call('personal', { body: Object.fromEntries(l.map((k) => [k, [keep.get(k, null), t[k] || Date.now()]])) }); } catch (e) { console.error(e); l.forEach((k) => waiting.add(k)); pushing = setTimeout(push, 60000); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && waiting.size) push(); });
const forget = () => { try { for (const k of Object.keys(localStorage)) if (k.startsWith('m:')) localStorage.removeItem(k); } catch { /* אין מה למחוק */ } };
async function pull() {
  own = 'm:'; try { const r = await call('personal'), t = keep.get('times', {}); if (!Object.keys(r).length && !keep.get('times', null)) { own = ''; const old = [...SYNC].map((k) => [k, keep.get(k, null)]).filter(([, v]) => v); own = 'm:'; old.forEach(([k, v]) => keep.set(k, v)); }
    for (const [k, [v, at]] of Object.entries(r)) if (SYNC.has(k) && at > (t[k] || 0)) { keep.set(k, v, true); t[k] = at; } else if (SYNC.has(k) && at < t[k]) waiting.add(k); keep.set('times', { ...keep.get('times', {}), ...t }); } catch (e) { console.error(e); toast('ההערות והסימניות לא נטענו מהמאגר'); }
}
let toastTimer;
const toast = (t) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500); };
const SHORT = { 'תלמוד בבלי': 'ש"ס', 'תלמוד ירושלמי': 'ירושלמי', 'שולחן ערוך': 'שו"ע' };
const QUICK = ['תנ"ך', 'משנה', 'תלמוד בבלי', 'תלמוד ירושלמי', 'רמב"ם', 'טור', 'שולחן ערוך'];
const ALIAS = { רמבם: ['משנה תורה', 'רמבם'], טור: ['טור', 'ארבעה טורים'] };
const S = { mine: [], web: new Map(), books: [], hb: [], cats: new Map(), byCat: new Map(), rows: [], cat: null, asked: new Map(), admin: false, gemini: false, asks: [], talk: [], tabs: [], book: null, view: null, two: keep.get('two', false), zoom: keep.get('zoom', 1) };

// ---------- כניסה ----------
async function enter(path, body, form) {
  const st = $('loginStatus'), button = form.querySelector('button'); st.className = ''; st.textContent = 'נכנס…'; button.disabled = true;
  try { await call(path, { body }); $('password').value = ''; await start(); st.textContent = ''; } catch (e) { st.className = 'err'; st.textContent = e.message; } finally { button.disabled = false; }
}
$('guestForm').onsubmit = (ev) => { ev.preventDefault(); keep.set('name', $('guestName').value); enter('guest', { name: $('guestName').value }, ev.target); };
$('adminForm').onsubmit = (ev) => { ev.preventDefault(); enter('login', { password: $('password').value, remember: $('remember').checked }, ev.target); };
$('logout').onclick = async () => { if (waiting.size) await push(); forget(); await call('logout', { body: {} }).catch(() => {}); location.hash = ''; location.reload(); };
async function start() {
  const me = await call('me'); S.admin = me.role === 'admin'; S.gemini = me.gemini; S.paid = me.paid; S.local = me.local;
  if (!me.role) { $('guestName').value = keep.get('name', ''); $('login').hidden = false; return; }
  if (S.admin) await pull(); else forget();
  S.two = keep.get('two', false); S.zoom = keep.get('zoom', 1); X.apply(); await loadMine(); await loadAsks();
  $('login').hidden = true; $('app').hidden = false; $('askBtn').hidden = $('quick').hidden = !S.gemini; $('logoutText').textContent = S.admin ? 'יציאה' : 'כניסה אחרת'; $('logout').hidden = !!S.local; document.documentElement.classList.toggle('local', !!S.local);
  setInterval(() => { if (!document.hidden) loadAsks().catch(() => {}); }, 25000);
  buildShortcuts(); buildTools(); refresh(); showHome(); route();
  const part = (p, done, what) => p.then(done, (e) => { console.error(e); if (e.status !== 404) toast(`${what} לא נטענו: ${e.message}`); }).then(() => { refresh(); if (S.screen === 'home') showHome(); route(); });
  part(gz('library.gz'), (d) => {
    for (const [id, parent, title] of d.cats) S.cats.set(id, { id, parent, title });
    S.books = d.books.map(([id, cat, title, author, lines, lock]) => ({ kind: 'text', id: `t-${id}`, n: id, cat, title, author, lines, lock, key: plain(title), who: plain(author) }));
    S.byCat = Map.groupBy ? Map.groupBy(S.books, (b) => b.cat) : S.books.reduce((m, b) => m.set(b.cat, [...(m.get(b.cat) || []), b]), new Map());
  }, 'ספרי אוצריא');
  part(gzText('hebrewbooks.gz'), (t) => {
    S.hb = t.split('\n').filter(Boolean).map((l) => { const [id, title, author, year, place, pages, tags] = l.split('\t'); return { kind: 'hb', id: `hb-${id}`, n: id, title, author, year, place, pages, tags, key: plain(title), who: plain(author) }; });
  }, 'רשימת היברובוקס');
}
async function loadMine() {
  const { books, web, asked } = await call('mine');
  S.web = new Map(web.map((w) => [w.id, w])); S.mine = books.map((b) => ({ ...b, kind: 'mine', key: plain(b.title), who: plain(b.author) }));
  S.asked = new Map(asked.filter((q) => q.id).map((q) => [q.id, q])); if (asked.some((q) => !q.error)) schedule();
}
// ---------- בקשות ואישורים ----------
async function loadAsks() {
  const before = new Map(S.asks.map((a) => [a.id, a.status])); S.asks = await call('asks');
  const wait = S.asks.filter((a) => a.status === 'wait').length; $('badge').hidden = !wait; $('badge').textContent = wait; $('asksBtn').hidden = !S.admin && !S.asks.length;
  if (S.admin) { if (before.size && S.asks.some((a) => a.status === 'wait' && !before.has(a.id))) toast('הגיעה בקשה חדשה'); }
  else for (const a of S.asks) if (before.get(a.id) === 'wait' && a.status !== 'wait') { toast(a.status === 'no' ? `הבקשה לא אושרה: ${a.text}` : `הבקשה אושרה: ${a.text}`); if (a.kind === 'edit' && a.status === 'done') schedule(); }
  if (S.screen === 'asks') showAsks();
}
const NAMES = { wait: 'ממתינה', ok: 'אושרה', done: 'בוצעה', no: 'נדחתה' };
function screen(name, ...kids) { closeBook(); S.screen = name; $('app').classList.remove('showlist'); $('reader').hidden = true; $('home').hidden = false; $('home').className = name; $('home').replaceChildren(...kids); $('home').scrollTop = 0; paint(); frame(); }
function showAsks() {
  const act = (a, label, body, main) => el('button', { textContent: label, className: main ? 'main' : '', onclick: async (e) => { e.target.disabled = true; try { await call('decide', { body: { id: a.id, ...body } }); toast(body.ok ? 'אושר' : 'נדחה'); } catch (x) { toast(x.message); } await loadAsks(); if (body.ok && a.kind === 'edit') schedule(); } });
  const line = (a) => {
    const r = el('div', { className: 'req' }, el('div', {}, el('strong', { textContent: a.text }), el('p', {}, el('small', { textContent: `${S.admin ? `${a.name}, ` : ''}${a.kind === 'gemini' ? 'שאלה לגמיני בתשלום' : 'עריכה'}, ${new Date(a.at).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })}` }))));
    if (S.admin && a.status === 'wait') r.append(act(a, 'אשר פעם אחת', { ok: true }, true), act(a, 'אשר ועוד 5', { ok: true, more: '5' }), act(a, 'אשר ליום שלם', { ok: true, more: 'day' }), act(a, 'דחה', { ok: false }));
    else if (!S.admin && a.status === 'ok') r.append(a.kind === 'gemini' ? el('button', { className: 'main', textContent: 'קבל את התשובה', onclick: () => { showTalk(); sendAsk('', a); } }) : el('button', { className: 'main', textContent: 'בחר את הקובץ', onclick: () => openAdd(a) }));
    else r.append(el('small', { textContent: NAMES[a.status] })); return r;
  };
  const wait = S.asks.filter((a) => (S.admin ? a.status === 'wait' : ['wait', 'ok'].includes(a.status))), old = S.asks.filter((a) => !wait.includes(a));
  screen('asks', el('h1', { textContent: 'בקשות' }), el('div', { className: 'card' }, ...(wait.length ? wait.map(line) : [el('p', { textContent: S.admin ? 'אין בקשות שמחכות לך' : 'אין בקשות פתוחות' })])), ...(old.length ? [el('details', { className: 'card', style: 'margin-top:14px' }, el('summary', { textContent: 'בקשות קודמות' }), ...old.map(line))] : []),
    ...(S.admin ? [el('div', { className: 'row' }, el('button', { textContent: 'בטל את כל ההרשאות שנתתי', onclick: async () => { await call('revoke', { body: {} }).then(() => toast('כל ההרשאות בוטלו'), (e) => toast(e.message)); loadAsks(); } }))] : []));
}
$('asksBtn').onclick = () => { history.replaceState(null, '', '#'); showAsks(); };
// ---------- שאל את הספרים ----------
$('askBtn').onclick = () => { history.replaceState(null, '', '#'); showTalk(); };
let busy = false;
$('quick').onsubmit = (ev) => { ev.preventDefault(); const q = $('quickAsk').value.trim(); if (!q || busy) { showTalk(); return; } $('quickAsk').value = ''; history.replaceState(null, '', '#'); S.talk = []; sendAsk(q); };
function showTalk() {
  const box = el('textarea', { placeholder: S.talk.length ? 'המשך על התשובה, או שאל שאלה חדשה' : 'מה תרצה לברר?', maxLength: 4000 }), go = el('button', { className: 'main', textContent: 'שאל', disabled: busy }), pro = !S.admin && S.paid ? el('button', { textContent: 'בקש בתשלום', title: 'השאלה תישלח לאישור המנהל, ואחרי האישור תיענה בגמיני בתשלום', disabled: busy, onclick: () => { if (box.value.trim()) sendAsk(box.value.trim().slice(0, 1500), null, true); } }) : '';
  const what = S.gemini && !S.local ? el('button', { textContent: 'הסבר קטע', title: 'מדביקים בתיבה קטע ממפרש, ומקבלים הסבר שלו לפי הגמרא ורש"י ותוספות', disabled: busy, onclick: () => { const text = box.value.trim(); if (text) sendExplain({ text }); else { toast('הדבק בתיבה את הקטע, ולחץ שוב'); box.focus(); } } }) : '';
  go.onclick = () => { const q = box.value.trim(); if (q.length > 1500) toast('שאלה יכולה להיות עד 1,500 אותיות. לקטע ארוך יש כפתור "הסבר קטע"'); else if (q) sendAsk(q); }; box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go.click(); } };
  screen('talk', el('div', { className: 'talk' }, el('h1', { textContent: 'שאל את הספרים' }), ...(S.local ? [el('p', { className: 'soft', textContent: 'המודל רץ על המחשב הזה, בלי אינטרנט. הוא מביא את לשון המקורות שעונים על השאלה, ועלול לטעות בבחירה. מספר ליד קטע פותח את הספר במקום.' })] : S.admin ? [] : [el('p', { textContent: S.paid ? 'השאלות כאן בגמיני החינמי, בלי אישור. לתשובה בגמיני בתשלום נשלחת בקשה למנהל.' : 'השאלות כאן בגמיני החינמי.' })]), ...S.talk.map(renderTurn)), el('div', { className: 'askline' }, box, go, what, pro), ...(S.talk.length ? [el('div', { className: 'askline' }, el('button', { textContent: 'נושא חדש', onclick: () => { S.talk = []; showTalk(); } }))] : []));
  $('home').scrollTop = $('home').scrollHeight; box.focus({ preventScroll: true });
  if ((S.talk.at(-1)?.root || S.talk.at(-1)?.explain) && !S.talk.at(-1).note) [...$('home').querySelectorAll('.said')].at(-1)?.scrollIntoView({ block: 'start' }); // תשובה ארוכה נפתחת בתחילתה
}
const AREAS = { תנך: 'תנ"ך ומפרשיו', 'תלמוד בבלי': 'ש"ס ומפרשיו', 'תלמוד ירושלמי': 'ירושלמי ומפרשיו', משנה: 'משנה ומפרשיה', מדרש: 'מדרשים', שות: 'שו"ת', 'מחשבת ישראל': 'מחשבה', 'ספרי מוסר': 'מוסר' };
function renderTurn(t) {
  const n = el('div', {}, el('p', { className: 'said', textContent: t.question }));
  if (t.note) { n.append(el('p', { className: t.bad ? 'err' : '', textContent: t.note })); t.node = n.lastChild; if (t.retry) n.append(el('button', { textContent: 'בקש מהמנהל תשובה בתשלום', onclick: () => { const q = t.retry; S.talk = S.talk.filter((x) => x !== t); sendAsk(q, null, true); } })); return n; }
  const goto = (s, words) => { const b = s && byId(s.key || `${s.type === 'external' ? 'hb' : 't'}-${s.id}`); if (b) open(b, s.index, null, words); else if (s) toast(s.type === 'passage' ? 'זה הקטע ששלחת' : 'הספר אינו ברשימה'); };
  const src = (i) => el('button', { className: 'src', textContent: i, title: t.sources[i - 1]?.title, onclick: () => goto(t.sources[i - 1]) });
  if (t.root && t.paragraphs.length) n.append(el('p', { className: 'soft', textContent: `${t.sources.length} מקורות בתשובה${t.also?.length ? `, ועוד ${t.also.length} שייכים לנושא ברשימה שבסוף` : ''}. נקראו ${t.scanned}.` }));
  if (t.explain) n.append(el('p', { className: 'soft', textContent: `ההסבר נכתב אחרי קריאת ${t.scanned} מקומות: הקטע, מה שהמחבר עומד עליו, ומה שהוא מזכיר.` }));
  for (const p of t.paragraphs) { if (p.title) n.append(el('h3', { textContent: p.title })); const said = p.quotes.map((q) => el('blockquote', p.lead ? { className: 'lead' } : {}, q.text, ...(p.lead ? [] : [src(q.source)]))), text = p.text ? [el('p', {}, p.text, ...p.sources.map(src))] : []; n.append(...(p.lead ? [...said, ...text] : [...text, ...said])); if (p.words) n.append(el('dl', {}, ...p.words.flatMap(([w, m]) => [el('dt', { textContent: w }), el('dd', { textContent: m })]))); }
  if (t.more && !t.paragraphs.length) n.append(el('p', { textContent: 'לא נמצא חומר חדש מעבר למה שכבר הובא.' })); else if (!t.paragraphs.length) n.append(el('p', { textContent: t.model === 'local' && t.sources.length ? 'לא נמצאה תשובה ברורה. אלה הקטעים הקרובים ביותר לשאלה:' : 'לא נמצאה תשובה במקורות.' })); if (t.missing?.length) n.append(el('p', { textContent: `לא נמצא: ${t.missing.join(', ')}` }));
  if (t.root || t.explain) {
    const group = (title, list, row) => { const box = el('details', { className: 'srcs' }, el('summary', { textContent: `${title} (${list.length})` })); let area = ''; box.append(...list.flatMap((s, i) => { const h = s.area && s.area !== area ? [el('h4', { textContent: AREAS[area = s.area] || s.area })] : []; return [...h, row(s, i)]; })); n.append(box); };
    if (t.sources.length) group(t.explain ? 'המקורות שבהסבר' : 'המקורות שבתשובה', t.sources, (s, i) => el('details', {}, el('summary', { textContent: `${i + 1}. ${s.title}` }), el('p', { textContent: s.text }), el('button', { textContent: 'פתח בספר', onclick: () => goto(s) })));
    if (t.also?.length) group(t.explain ? 'נקראו ולא הוזכרו' : 'עוד מקורות בנושא', t.also, (s) => el('button', { type: 'button', className: 'hit', onclick: () => goto(s) }, el('strong', { textContent: s.title }), el('span', { textContent: s.text })));
    if (t.seen?.length && !busy && t === S.talk.filter((x) => x.root && !x.note).at(-1)) n.append(el('button', { className: 'tonal', textContent: 'חפש עוד מקורות', onclick: () => sendAsk(t.root, null, false, true) }));
  } else t.sources.forEach((s, i) => n.append(el('details', {}, el('summary', { textContent: `${i + 1}. ${s.title}` }), el('p', { textContent: s.text }), src(i + 1))));
  if (t.model === 'local' && t.paragraphs.length && t.near?.length) n.append(el('p', { className: 'soft', textContent: 'עוד מקורות קרובים שנמצאו:' }), ...t.near.map((s) => el('details', {}, el('summary', { textContent: s.title }), el('p', { textContent: s.text }), el('button', { textContent: 'פתח בספר', onclick: () => { const b = byId(`t-${s.id}`); if (b) open(b, s.index); } }))));
  if (t.tries?.length) n.append(el('details', {}, el('summary', { className: 'soft', textContent: 'מה נעשה בדרך' }), ...(t.steps || []).map((x) => el('div', { className: 'soft', textContent: x.kind === 'ref' ? `מקום: ${x.label}${x.found ? '' : ' (לא נמצא)'}` : `${x.kind === 'search' ? 'חיפוש: ' : ''}${x.label}${x.total == null ? '' : `, ${x.total.toLocaleString('he')} תוצאות`}` })), ...t.tries.map(([m, w, s]) => el('div', { className: 'soft', textContent: `${w}, ${s} שניות: ${m}` })))); return n;
}
// הסבר לקטע שסומן בספר, או לקטע שהודבק
function sendExplain(p) { if (busy) { toast('יש שאלה שעוד לא הסתיימה'); return; } history.replaceState(null, '', '#'); S.talk = []; sendAsk(`הסבר את הקטע: "${p.text.length > 260 ? `${p.text.slice(0, 260).trim()}…` : p.text}"${p.where ? ` (${p.where})` : ''}`, null, false, false, p); }
async function sendAsk(question, approved, paid, again, passage) {
  if (busy) return; busy = true; if (question) X.log('ask', question); const turn = { question: again ? `עוד מקורות: ${question}` : approved?.text || question, note: 'מתחיל…' }, past = S.talk.filter((t) => t.root === question && !t.note), more = again ? { seen: past.flatMap((t) => t.seen || []), did: [...new Set(past.flatMap((t) => t.did || []))].slice(-60), said: past.flatMap((t) => t.paragraphs.map((p) => `${p.title || ''}: ${p.text}`)).join('\n').slice(0, 14000) } : null, done = S.talk.filter((t) => !t.note), last3 = done.slice(-3), basis = done.findLast((t) => t.explain), history = (basis && !last3.includes(basis) ? [basis, ...last3] : last3).map(({ question, paragraphs, sources, near, explain, passage: said, by, also }) => ({ question, paragraphs, sources, near, ...(explain ? { explain, passage: said, by, also } : {}) })); S.talk.push(turn); showTalk();
  try {
    const r = await askBot({ question, history, ask: approved?.id, paid, ...(passage ? { passage } : {}), ...(more ? { more, history: [] } : {}) }, (t) => { turn.note = t; if (turn.node) turn.node.textContent = t; });
    if (r.waiting) { turn.note = 'השאלה נשלחה למנהל. כשהוא יאשר, התשובה תחכה לך ב"בקשות".'; await loadAsks(); } else { delete turn.note; Object.assign(turn, r.turn, { question: r.turn.said ? `הסבר את הקטע: "${r.turn.said}"${passage?.where ? ` (${passage.where})` : ''}` : turn.question, ...(!S.local && !r.turn.explain && (again || !history.length) ? { root: again ? question : turn.question, more: !!again } : {}) }); if (approved) loadAsks(); }
  } catch (e) { turn.note = e.message; turn.bad = true; if (!S.admin && S.paid && !approved && !paid && !passage) turn.retry = question; }
  busy = false; if (S.screen === 'talk') showTalk();
}
// ---------- חיפוש בתוך כל הספרים ----------
$('deep').onclick = () => X.deep($('search').value.trim());
$('findBtn').onclick = () => { history.replaceState(null, '', '#'); X.deep(); };
// ---------- ספרייה ----------
function showLibrary(cat = null) {
  const c = S.cats.get(cat), kids = [...S.cats.values()].filter((x) => (x.parent ?? null) === cat), tile = (name, text, more, fn) => el('button', { className: 'tile', onclick: fn }, icon(name), el('span', { textContent: text }), ...(more ? [el('small', { textContent: more })] : []));
  const path = []; for (let x = c; x; x = S.cats.get(x.parent)) path.unshift(x);
  screen('library', el('div', { className: 'wide' }, el('h1', { textContent: c ? c.title : 'ספרייה' }), ...(c ? [el('div', { className: 'path' }, el('button', { textContent: 'ספרייה', onclick: () => showLibrary() }), ...path.slice(0, -1).map((x) => el('button', { textContent: x.title, onclick: () => showLibrary(x.id) })))] : []),
    el('div', { className: 'tiles' }, ...(!c && S.mine.length ? [tile('folder', 'הספרים שלי', S.mine.length, () => screen('library', el('div', { className: 'wide' }, el('h1', { textContent: 'הספרים שלי' }), el('div', { className: 'path' }, el('button', { textContent: 'ספרייה', onclick: () => showLibrary() })), el('div', { className: 'tiles' }, ...S.mine.map((b) => tile('pdf', b.title, b.author, () => open(b)))))))] : []), ...(c ? [] : [tile('calc', 'גימטריה בתנ"ך', '', X.gematria)]), ...kids.map((x) => tile('folder', x.title, '', () => showLibrary(x.id))), ...(S.byCat.get(cat) || []).map((b) => tile('book', b.title, b.author, () => open(b)))), ...(S.cats.size ? [] : [el('p', { textContent: 'הספרייה נטענת…' })])));
}
$('libBtn').onclick = () => { history.replaceState(null, '', '#'); showLibrary(); };
$('readBtn').onclick = () => { const b = byId(S.last) || byId(S.tabs.at(-1)); if (b) open(b); else $('homeBtn').click(); };
// ---------- לשוניות הספרים הפתוחים ----------
function frame() {
  const on = { home: 'homeBtn', library: 'libBtn', book: 'readBtn', deep: 'findBtn', talk: 'askBtn', asks: 'asksBtn', mine: 'mineBtn', settings: 'setBtn' }[S.screen];
  for (const id of ['libBtn', 'readBtn', 'findBtn', 'askBtn', 'asksBtn', 'mineBtn', 'setBtn']) $(id).classList.toggle('on', id === on); $('homeBtn').classList.toggle('on', on === 'homeBtn');
  $('readBtn').querySelector('use').setAttribute('href', `icons.svg#read${on === 'readBtn' ? '-on' : ''}`);
  $('tabs').replaceChildren(...S.tabs.map((id) => {
    const b = byId(id); if (!b) return ''; const pin = keep.get('pins', []).includes(id), t = el('div', { className: `tab${S.book?.id === id ? ' on' : ''}${pin ? ' pin' : ''}`, title: b.title }), x = el('button', { className: 'icon', title: 'סגור', onclick: () => closeTab(id) }, icon('x')); x.setAttribute('aria-label', `סגור את ${b.title}`);
    const go = el('button', { className: 'name', onclick: () => open(b) }, icon(pin ? 'pin' : b.kind === 'text' ? 'book' : 'pdf'), el('span', { textContent: keep.get('names', {})[id] || b.title })); go.setAttribute('role', 'tab'); go.setAttribute('aria-selected', S.book?.id === id); t.onauxclick = (e) => { if (e.button === 1) closeTab(id); }; t.append(go, x); return t;
  }));
  if (S.split && S.book) $('tabs').prepend(el('button', { className: 'icon', title: 'בחר ספר אחר', onclick: () => $('homeBtn').click() }, icon('list')));
  if (!S.tabs.length) $('tabs').append(el('span', { className: 'soft name0', textContent: 'הספרים שלי' }));
  $('tabs').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function closeTab(id) { const i = S.tabs.indexOf(id); S.tabs.splice(i, 1); if (S.last === id) S.last = null; if (S.book?.id !== id) { frame(); return; } const b = byId(S.tabs[i] ?? S.tabs[i - 1]); if (b) open(b); else $('homeBtn').click(); }
let timer;
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const before = new Set(S.mine.map((b) => b.id));
      await loadMine();
      const fresh = S.mine.filter((b) => !before.has(b.id));
      if (fresh.length) toast(`נוסף למאגר: ${fresh.map((b) => b.title).join(', ')}`);
      refresh(); if (S.screen === 'home') showHome();
    } catch (e) { console.error(e); schedule(); }
  }, 15000);
}

// ---------- הרשימה ----------
const has = (id) => S.mine.some((b) => b.id === id);
const shown = () => new Set([...document.querySelectorAll('#sources input:checked')].map((x) => x.value));
const word = (text, w) => { const t = ` ${text} `; if (t.includes(` ${w} `)) return 3; if ([...'הובלמשכ'].some((h) => t.includes(` ${h}${w} `) || (w.length > 3 && w[0] === h && t.includes(` ${w.slice(1)} `)))) return 2; return w.length > 1 && text.includes(w) ? 1 : 0; };
const bare = (t) => t.replace(/[וי]/g, '');
// שם שהוקלד בטעות: כל מילה שאינה בשום ספר מוחלפת במילה הקרובה לה ביותר מתוך שמות הספרים והמחברים
const vocab = new WeakMap();
function nearName(list, query) {
  const ws = plain(query).split(' ').filter(Boolean); if (!ws.length || ws.length > 8 || ws.every((w) => w.length < 4)) return ''; if (!vocab.has(list)) { const m = new Map(); for (const b of list) for (const w of new Set(`${b.key} ${b.who}`.split(' '))) if (w.length > 2) m.set(w, (m.get(w) || 0) + 1); vocab.set(list, m); }
  const m = vocab.get(list), one = (a, b) => { if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; const x = a.slice(i), y = b.slice(i); return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2)); };
  const out = ws.map((w) => { if (w.length < 4 || m.has(w)) return w; let best = w, top = 0; for (const [v, n] of m) if (n > top && one(w, v)) { best = v; top = n; } return best; }); return out.join(' ') === ws.join(' ') ? '' : out.join(' ');
}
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
  if (!hits.length && !search.again) { const q = nearName(list, query); if (q) { search.again = true; try { return search(list, q, max); } finally { search.again = false; } } }
  return hits.sort((a, b) => b[0] - a[0]).slice(0, max).map((h) => h[1]);
}
const under = (cat) => { const out = [], walk = (id) => { out.push(...(S.byCat.get(id) || [])); for (const c of S.cats.values()) if (c.parent === id) walk(c.id); }; walk(cat); return out; };
function refresh() {
  const on = shown(), q = $('search').value;
  const hid = new Set(keep.get('hidden', [])), see = (l) => (hid.size ? l.filter((b) => !hid.has(b.id)) : l), own = new Set(S.mine.map((b) => b.id));
  const mine = on.has('mine') ? see(S.mine) : [], text = on.has('text') ? see(S.books) : [], hb = on.has('hb') ? see(S.hb.filter((b) => !own.has(b.id))) : [];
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
function paintMarked() {
  const n = S.marked.size, box = $('marked'); box.hidden = !n; if (!n) return; const b = (t, fn) => el('button', { textContent: t, onclick: fn });
  box.replaceChildren(el('span', { textContent: n === 1 ? 'ספר אחד מסומן' : `${n} מסומנים` }), b('חפש בהם', () => X.deepMarked()), b('לרשימה', () => X.toList([...S.marked])), b('נקה', () => { S.marked.clear(); paintMarked(); paint(); }));
}
function paint() {
  const ROW = S.row || 34;
  const box = $('list'), from = Math.max(0, Math.floor(box.scrollTop / ROW) - 6), to = Math.min(S.rows.length, from + Math.ceil(box.clientHeight / ROW) + 14);
  $('spacer').style.height = `${S.rows.length * ROW}px`;
  $('spacer').replaceChildren(...S.rows.slice(from, to).map((b, i) => {
    const r = el('div', { className: `row1 ${b.kind}${S.book && S.book.id === b.id ? ' on' : ''}`, title: [b.title, b.author, b.year, b.place, b.pages && `${b.pages} עמודים`].filter(Boolean).join('\n') });
    r.setAttribute('role', 'option'); r.style.top = `${(from + i) * ROW}px`;
    r.append(icon(b.kind === 'cat' ? 'folder' : b.kind === 'text' ? 'book' : 'pdf'), el('span', { className: 't' }, b.title, ' ', el('small', { textContent: b.kind === 'hb' ? author(b.author) : b.author || '' })));
    if (b.kind === 'hb') r.append(...(S.local ? [] : [takeButton(b)])); if (b.kind !== 'cat') r.append(starButton(b));
    if (b.kind === 'text' || b.kind === 'hb') { const c = el('input', { type: 'checkbox', className: 'pickme', checked: S.marked.has(b.id), title: 'סמן לחיפוש', onclick: (ev) => ev.stopPropagation(), onchange: () => { if (c.checked && S.marked.size >= 80) { c.checked = false; toast('אפשר לסמן עד 80 ספרים'); return; } S.marked[c.checked ? 'add' : 'delete'](b.id); paintMarked(); } }); c.setAttribute('aria-label', `סמן את ${b.title}`); r.prepend(c); }
    r.onclick = () => (b.kind === 'cat' ? pick(b.id) : open(b));
    return r;
  }));
}
function takeButton(b) {
  const q = S.asked.get(b.id), wait = q && !q.error;
  const say = wait ? 'בדרך למאגר' : S.admin ? 'קח למאגר שלי' : 'בקש להוסיף למאגר', t = el('button', { className: 'icon', title: say, disabled: !!wait }, icon('take')); t.setAttribute('aria-label', say);
  t.onclick = (ev) => { ev.stopPropagation(); take(b); };
  return t;
}
const starred = () => new Set(keep.get('stars', []));
function star(b) { const l = keep.get('stars', []); keep.set('stars', l.includes(b.id) ? l.filter((x) => x !== b.id) : [...l, b.id]); paint(); if (S.book) buildTools(); if (S.screen === 'home') showHome(); }
function starButton(b) { const on = starred().has(b.id), t = el('button', { className: `icon${on ? ' starred' : ''}`, title: on ? 'הסר מהמועדפים' : 'הוסף למועדפים', onclick: (ev) => { ev.stopPropagation(); star(b); } }, icon(on ? 'star-on' : 'star')); t.setAttribute('aria-label', t.title); return t; }
async function send(q, done) {
  S.asked.set(q.id, q); paint();
  try { const r = await call('do', { body: q }); if (r.waiting) { S.asked.delete(q.id); toast('הבקשה נשלחה למנהל'); await loadAsks(); } else { toast(done); schedule(); } } catch (e) { S.asked.delete(q.id); toast(`הבקשה לא נשלחה: ${e.message}`); }
  refresh(); if (S.book) buildTools(); if (S.screen === 'home') showHome();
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
  $('shortcuts').replaceChildren(all, ...[...QUICK.map((t) => {
    const c = S.cats.size ? findCat(t) : null, b = el('button', { textContent: SHORT[t] || t, onclick: () => { const x = findCat(t); if (x) pick(x.id); else toast(S.cats.size ? `אין קטגוריה בשם ${t}` : 'הרשימה עדיין נטענת'); } });
    b.setAttribute('aria-pressed', !!c && c.id === S.cat); return b;
  }), ...X.quickButtons()]);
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
$('homeBtn').onclick = () => { if (location.hash.length > 1) location.hash = ''; else showHome(); };
function showHome() {
  closeBook(); S.screen = 'home'; $('app').classList.remove('reads'); frame(); $('reader').hidden = true; $('home').hidden = false; $('home').className = 'home'; document.title = 'הספרים שלי';
  const day = today(), item = (b, ...more) => el('button', { className: 'item', onclick: () => open(b) }, icon(b.kind === 'text' ? 'book' : 'pdf'), el('span', { textContent: [b.title, b.kind === 'hb' ? author(b.author) : b.author].filter(Boolean).join(', ') }), ...more);
  const card = (title, list, empty) => el('div', { className: 'card' }, el('h2', { textContent: title }), ...(list.length ? list : [el('p', { textContent: empty })]));
  const recent = keep.get('recent', []).map((r) => [byId(r.id), r]).filter(([b]) => b).slice(0, 8);
  const cards = [
    card('המשך מהמקום שעצרת', recent.map(([b, r]) => item(b, el('small', { textContent: r.at }))), 'כאן יופיעו הספרים שפתחת לאחרונה בדפדפן הזה'),
    card('הספרים שלי', S.mine.slice(-10).reverse().map((b) => item(b)), S.admin ? 'עדיין אין כאן ספרים. חפש ספר בהיברובוקס ולחץ על "קח למאגר", או הוסף ספר מהמחשב.' : 'המנהל עדיין לא פתח ספרים לאורחים'),
    card('המועדפים שלי', keep.get('stars', []).map(byId).filter(Boolean).map((b) => item(b)), 'סמן כוכב בתוך ספר, והוא יופיע כאן'),
  ];
  const asked = [...S.asked.values()];
  if (asked.length) cards.unshift(card('בקשות', asked.map((q) => el('p', {}, el('strong', { textContent: q.title || q.id }), q.error ? el('span', { className: 'err', textContent: `: ${q.error} ` }) : q.ocr ? ': מזהה טקסט, זה יכול לקחת זמן' : ': בדרך', ...(q.error && q.file ? [el('button', { textContent: 'סגור הודעה', onclick: async () => { S.asked.delete(q.id); showHome(); paint(); await call('dismiss', { body: { file: q.file } }).catch((e) => toast(e.message)); } })] : []))), ''));
  const [name, page] = daf(day), side = [el('div', { className: 'card' }, el('h2', { textContent: 'הדף היומי' }), el('div', { className: 'daf' }, el('span', { textContent: `${name} ${page}` }), el('button', { className: 'tonal', textContent: 'פתח', onclick: () => openDaf(name, page) }))),
    el('div', { className: 'card' }, el('h2', { textContent: 'זמני היום בירושלים' }), ...times(day).map(([title, more, at]) => el('div', { className: 'time' }, el('span', {}, title, ' ', el('small', { textContent: more })), el('b', { textContent: clock(at) }))))];
  $('home').replaceChildren(el('div', { className: 'homepage' }, el('h1', { textContent: dateTitle(day) }), el('div', { className: 'cards' }, el('div', {}, ...cards), el('div', {}, ...side))));
}

function openDaf(name, page) {
  const top = findCat('תלמוד בבלי'), b = top && under(top.id).find((x) => x.key === name); if (!b) { toast(S.books.length ? `${name} אינה ברשימה` : 'הרשימה עדיין נטענת'); return; }
  open(b, 0, `דף ${page}`);
}
// ---------- פתיחת ספר ----------
const link = (b, at) => { location.hash = `#${b.id}${at ? `/${at}` : ''}`; };
let turn = 0;
function route() {
  const [id, at] = decodeURIComponent(location.hash.slice(1)).split('/');
  if (!id) { if (S.screen !== 'home' && S.screen) { showHome(); paint(); } return; }
  if (S.book?.id === id) return;
  const b = byId(id); if (b) open(b, Number(at) || 0);
}
const X = setup({ S, $, el, icon, keep, toast, open, pdf: () => pdf(), byId: (id) => byId(id), under, screen, showHome, showLibrary, refresh, paint, buildTools, buildShortcuts, plain, gz, call, author, pick, sendAsk, sendExplain, explainMarked: () => explainMarked(), safe, frame, pickArea, search });
window.addEventListener('hashchange', route);
// ---------- ספר שני לצד הראשון ----------
S.split = window.parent !== window && new URLSearchParams(location.search).has('second'); if (S.split) document.documentElement.classList.add('second');
function second(b) {
  if (S.split) return; if (innerWidth < 900) { toast('המסך צר מדי לשני ספרים. אפשר לפתוח בלשונית נוספת.'); return; }
  const box = $('second'); box.querySelector('iframe')?.remove(); const f = el('iframe', { title: 'הספר השני', src: `${location.pathname}?second=1${b ? `#${b.id}` : ''}` }); f.allow = 'clipboard-write; fullscreen'; f.allowFullscreen = true; box.append(f); box.hidden = false; $('app').classList.add('nolist', 'pairs');
  if (b && !S.book) $('readBtn').click(); buildTools();
}
$('secondClose').onclick = () => { $('second').hidden = true; $('second').querySelector('iframe')?.remove(); $('app').classList.remove('nolist', 'pairs'); buildTools(); };
const splitWay = () => { const w = keep.get('split', {}); $('main').classList.toggle('stack', !!w.down); $('main').classList.toggle('turn', !!w.turn); }; splitWay();
$('secondDown').onclick = () => { const w = keep.get('split', {}); keep.set('split', { ...w, down: !w.down }); splitWay(); };
$('secondTurn').onclick = () => { const w = keep.get('split', {}); keep.set('split', { ...w, turn: !w.turn }); splitWay(); };
S.second = second; S.marked = new Set();
// הקטע המסומן, עם המקום שלו בספר
async function explainMarked() {
  const b = S.book, sel = getSelection(), text = String(sel).replace(/\s+/g, ' ').trim(); if (!b || b.lock || !text || !sel.rangeCount || !$('view').contains(sel.anchorNode)) return; if (text.length > 4000) { toast('הקטע ארוך מדי. סמן עד 4,000 אותיות'); return; }
  const r = sel.getRangeAt(0), row = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest('#text>div[data-line]'), a = row(r.startContainer), z = row(r.endContainer) || a, p = pdf(), page = p ? Number((r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement)?.closest('.page')?.dataset.page) || p.want : 0;
  const rects = p ? [...r.getClientRects()] : []; X.hideBar(); const from = a ? Number(a.dataset.line) : page, context = p ? await p.text(page).catch(() => '') : '', images = p && !busy ? await p.shots(rects).catch((e) => { console.error(e); return []; }) : [];
  sendExplain({ text, book: b.id, from, to: z ? Math.max(from, Number(z.dataset.line)) : from, context: context.slice(0, 5000), images, by: author(b.author), where: [b.title, X.place(from)].filter(Boolean).join(', ') });
}
const askAbout = (t) => { showTalk(); const box = $('home').querySelector('textarea'); if (box) { box.value = `הסבר את הקטע הזה, ואיפה עוד דנים בו: "${t.slice(0, 700)}"`; box.focus(); } };
menus({ S, $, el, icon, X, open, toast, pdf: () => pdf(), byId, star, starred: () => starred(), closeTab, frame, plain, save, openPrint, startSnip, askAbout, explainMarked, refresh, keep, second, take, download: () => download(), outside: (b) => outside(b), author });
if (!S.split) watch({ $, el, call, toast, keep, local: () => S.local, busy: () => busy || waiting.size > 0, push });
function closeBook() { turn++; S.scan = null; $('findFrom').value = $('findTo').value = ''; X.closed(); S.view?.close(); S.view = null; S.book = null; if (document.fullscreenElement) document.exitFullscreen(); }
async function open(b, at, head, words) {
  if (S.book?.id === b.id) { if (words && S.view?.info) { S.view.words = words; await S.view.redraw(); } if (S.view?.info && (at || head)) S.view.show(head ? S.view.heading(head) : at); else if (at) { const p = pdf(); if (p && words) X.setWords(words.flatMap((w) => plain(w).split(' '))); p?.go(at); } return; }
  closeBook(); const mine = ++turn;
  X.log('book', b.title, b.id); const before = S.tabs.indexOf(S.last); if (!S.tabs.includes(b.id) && before >= 0 && X.get().tabs === 'same') S.tabs[before] = b.id;
  if (!S.tabs.includes(b.id)) { S.tabs.push(b.id); if (S.tabs.length > 12) { const k = S.tabs.findIndex((x) => x !== b.id && !keep.get('pins', []).includes(x)); S.tabs.splice(Math.max(0, k), 1); } } S.last = b.id;
  S.screen = 'book'; S.book = b; $('app').classList.add('reads'); link(b); frame(); $('app').classList.remove('showlist'); $('home').hidden = true; $('reader').hidden = false;
  $('bookTitle').textContent = document.title = [b.title, b.kind === 'hb' ? author(b.author) : b.author].filter(Boolean).join(', ');
  $('pageNo').hidden = b.kind === 'text'; document.querySelector('#scope .range').hidden = b.kind === 'text'; $('find').value = ''; $('findStatus').textContent = ''; $('pageCount').textContent = '';
  $('view').className = ''; $('view').replaceChildren(el('p', { textContent: 'הספר נפתח…', style: 'padding:24px' }));
  paint(); buildTools();
  at ||= keep.get('starts', {})[b.id] || keep.get('recent', []).find((r) => r.id === b.id)?.n || 0;
  try {
    if (b.kind === 'text') { S.view = new TextView(b, at, head); S.view.words = words || []; }
    else {
      const web = b.kind === 'hb' ? await hebrewBook(b.n) : S.web.get(b.id); if (mine !== turn) return;
      if (b.kind !== 'hb' && !b.path.toLowerCase().endsWith('.pdf')) throw new Error('קובץ כזה אינו מוצג באתר. אפשר להוריד אותו.');
      if (!web) throw new Error('הספר עדיין לא מוכן לקריאה באתר. נסה בעוד כמה דקות.');
      const box = $('view'); b.web = web; S.view = new PdfView(box, bookParts(web), { onPage: page, page: at || 1, zoom: keep.get('fit', 'width'), two: S.two }); S.view.words = (words || []).flatMap((w) => plain(w).split(' '));
    }
    const v = S.view; if (v instanceof PdfView) v.onDraw = X.drawPage; await v.open(); if (mine !== turn) { v.close(); return; }
    const toc = await v.outline(); if (mine !== turn) return;
    X.opened(toc);
  } catch (e) { if (mine === turn && e.status === 410) { await scanText(b, at || 1, words || []).catch((x) => $('view').replaceChildren(el('p', { className: 'err', textContent: `${e.message}. ${x.message}`, style: 'padding:24px' }))); return; } if (mine === turn) { console.error(e); $('view').replaceChildren(el('p', { className: 'err', textContent: e.message, style: 'padding:24px' }), ...(b.kind === 'hb' ? [el('button', { className: 'outsite', textContent: 'פתח באתר היברובוקס', onclick: () => outside(b) })] : [])); } }
}
// במהדורה שעל ההארד דיסק: ספר שהסריקה שלו לא הורדה נקרא בטקסט שזוהה ממנה
async function scanText(b, n, words) {
  S.scan = (k, w) => scanText(b, k, w).catch((e) => toast(e.message));
  const r = await call('hbtext', { query: { book: b.n, page: n } }); if (S.book?.id !== b.id) return; const go = (k) => scanText(b, k, words).catch((e) => toast(e.message));
  const box = el('div', { className: 'scantext' }), want = [...new Set(words.flatMap((w) => plain(w).split(' ')))].filter((w) => w.length > 1); page(r.page, r.count);
  for (const l of r.text.split('\n')) { const p = el('p'); for (const w of l.split(/(\s+)/)) { const k = plain(w); p.append(want.some((x) => k === x || (k.endsWith(x) && k.length - x.length < 4)) ? el('mark', { textContent: w }) : w); } box.append(p); }
  $('pageNo').onchange = () => go(Number($('pageNo').value) || 1);
  $('view').replaceChildren(el('p', { className: 'soft scannote', textContent: 'הסריקה של הספר לא הורדה להארד דיסק. זה הטקסט שזוהה ממנה, ויש בו טעויות זיהוי.' }), el('div', { className: 'scannav' }, el('button', { textContent: 'העמוד הקודם', disabled: r.page <= 1, onclick: () => go(r.page - 1) }), el('span', { textContent: `עמוד ${r.page} מתוך ${r.count}` }), el('button', { textContent: 'העמוד הבא', disabled: r.page >= r.count, onclick: () => go(r.page + 1) })), box); $('view').scrollTop = 0;
}
const outside = (b) => window.open(`https://hebrewbooks.org/${b.n}`, '_blank', 'noopener');
function page(n, count) {
  if (document.activeElement !== $('pageNo')) $('pageNo').value = n;
  $('pageCount').textContent = ` מתוך ${count}`; if (page.n !== n) { page.n = n; X.moved(); }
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
  constructor(book, at, head) { Object.assign(this, { book, at, head, parts: new Map(), box: $('view') }); this.dir = `t/${book.n}`; }
  async open() {
    this.info = await gz(`${this.dir}/i.gz`); this.last = this.info.starts.length - 1;
    this.root = el('div', { id: 'text', className: this.book.lock ? 'locked' : '' }); this.root.style.setProperty('--zoom', S.zoom);
    if (this.book.lock) this.root.oncopy = (e) => e.preventDefault();
    this.onScroll = () => { cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(() => this.track()); };
    this.box.addEventListener('scroll', this.onScroll, { passive: true });
    await this.show(this.head ? this.heading(this.head) : this.at);
  }
  heading(h) { const t = this.info.toc.find(([, t]) => plain(t).replace(/[.:]$/, '') === h); return t ? t[2] : 0; }
  part(line) { let p = 0; while (p + 1 < this.last && this.info.starts[p + 1] <= line) p++; return p; }
  load(p) { if (!this.parts.has(p)) { const x = gz(`${this.dir}/${p}.gz`); x.catch(() => this.parts.delete(p)); this.parts.set(p, x); } return this.parts.get(p); }
  async show(line) {
    line = Math.max(0, Math.min(this.info.starts[this.last] - 1, line)); const p = this.part(line);
    if (this.current !== p) {
      const rows = await this.load(p); this.current = p;
      const nav = (t, n) => el('button', { textContent: t, onclick: () => this.show(this.info.starts[n]) });
      this.root.replaceChildren(...rows.map((h, i) => { const d = el('div'); d.dataset.line = this.info.starts[p] + i; d.append(safe(h)); return d; }), el('div', { className: 'row' }, ...(p ? [nav('לחלק הקודם', p - 1)] : []), ...(p + 1 < this.last ? [nav('לחלק הבא', p + 1)] : [])));
      X.drawText(this.root); this.box.replaceChildren(this.root);
    }
    const d = this.root.children[line - this.info.starts[p]]; this.box.scrollTop = d.offsetTop - 8; this.track();
  }
  track() {
    const top = this.box.scrollTop + 12; let lo = 0, hi = this.info.starts[this.current + 1] - this.info.starts[this.current] - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.root.children[m].offsetTop + this.root.children[m].offsetHeight > top) hi = m; else lo = m + 1; }
    const line = this.info.starts[this.current] + lo, moved = this.at !== line; this.at = line; if (moved) X.moved();
    let head = ''; for (const [, t, n] of this.info.toc) { if (n > line) break; head = t; }
    $('pageCount').textContent = head; clearTimeout(this.t); this.t = setTimeout(() => remember(line, head), 600);
  }
  step(d) { const list = this.info.toc.map((t) => t[2]); const next = d > 0 ? list.find((n) => n > this.at) : list.findLast((n) => n < this.at); if (next != null) this.show(next); else if (!list.length) this.box.scrollTop += d * this.box.clientHeight * 0.9; }
  outline() { return Promise.resolve(this.info.toc); }
  clean(h) { return h.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&'); }
  async redraw() { if (this.current == null) return; const top = this.box.scrollTop, k = this.current; this.current = null; await this.show(this.info.starts[k]); this.box.scrollTop = top; }
  close() { this.box.removeEventListener('scroll', this.onScroll); }
}

// ---------- ניווט וחיפוש בתוך הספר ----------
const pdf = () => (S.view instanceof PdfView && S.view.doc ? S.view : null);
const step = (d) => { const v = pdf(); if (v) v.go(v.want + d * (v.two ? 2 : 1)); else if (S.view?.step && S.view.info) S.view.step(d); };
$('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('pageNo').onkeydown = (e) => { if (e.key === 'Enter') { pdf()?.go(Number($('pageNo').value)); $('view').focus(); } };

// ---------- סרגל הכלים ----------
function buildTools() {
  const b = S.book, mine = b?.kind === 'mine', scan = mine || b?.kind === 'hb', on = b && starred().has(b.id), wait = b && S.asked.get(b.id) && !S.asked.get(b.id).error;
  const tool = (name, label, fn, on) => { const x = el('button', { className: 'icon', title: label, onclick: fn }); x.setAttribute('aria-label', label); if (on != null) x.setAttribute('aria-pressed', on); x.append(icon(name)); return x; };
  const zoom = (f) => { const v = pdf(); if (v) { v.zoomBy(f); return; } S.zoom = Math.max(0.6, Math.min(2.6, S.zoom * f)); keep.set('zoom', S.zoom); S.view?.root?.style.setProperty('--zoom', S.zoom); };
  const fit = (z) => { keep.set('fit', z); pdf()?.setZoom(z); };
  const off = new Set(X.get().off), web = b && (b.web || S.web.get(b.id)), out = [];
  const add = (name, label, fn, on, ic = name) => { if (off.has(name)) return; const x = tool(ic, label, fn, on); x.dataset.tool = name; out.push(x); }, line = () => { if (out.length && out.at(-1).tagName !== 'HR') out.push(el('hr')); };
  if (scan) { add('two', 'שני עמודים', () => { S.two = !S.two; keep.set('two', S.two); pdf()?.setTwo(S.two); buildTools(); }, S.two); add('width', 'התאם לרוחב', () => fit('width')); add('height', 'התאם לגובה', () => fit('page')); }
  const quiet = $('app').classList.contains('reading'); if (!off.has('reading') || quiet) out.push(Object.assign(tool('reading', quiet ? 'צא ממצב קריאה' : 'מצב קריאה', () => X.reading(), quiet)));
  add('full', 'מסך מלא', () => (document.fullscreenElement ? document.exitFullscreen() : $('reader').requestFullscreen())); if (scan) add('region', 'הגדל אזור', X.region); add('plus', 'הגדל', () => zoom(1.15)); add('minus', 'הקטן', () => zoom(1 / 1.15)); line();
  if (b && !S.split) add('split', 'שני ספרים זה לצד זה', () => ($('second').hidden ? second() : $('secondClose').click()), !$('second').hidden);
  if (scan) add('snip', 'סמן קטע והעתק', startSnip); if (b && !b.lock) add('print', 'הדפס', () => openPrint()); line();
  if (b) { add('mark', 'סימניה במקום הזה', X.bookmark); add('note', 'הוסף הערה', () => (scan ? X.area('note') : X.note())); if (!b.lock) add('light', 'הדגש', () => X.area('light')); line(); add('star', on ? 'הסר מהמועדפים' : 'הוסף למועדפים', () => star(b), null, on ? 'star-on' : 'star'); add('tolist', 'שמור לרשימה', X.toList); add('info', 'פרטי הספר', X.details); add('share', 'שתף קישור למקום הזה', X.share); add('window', 'פתח בחלון חדש', () => window.open(location.href.split('#')[0] + `#${b.id}/${pdf()?.want || S.view?.at || 0}`, '_blank', 'width=1000,height=800')); }
  if (scan) { line(); add('down', 'הורד למחשב', download); }
  if (b?.kind === 'hb') { if (!wait && !S.local) { add('take', S.admin ? 'קח למאגר שלי' : 'בקש להוסיף למאגר', () => take(b)); add('ocr', S.admin ? 'קח למאגר עם זיהוי טקסט' : 'בקש להוסיף עם זיהוי טקסט', () => take(b, true)); } add('site', 'פתח באתר היברובוקס', () => outside(b), null, 'out'); }
  if (mine) { if (web?.text === '0') add('ocr', 'זהה את הטקסט בספר', () => send({ action: 'ocr', id: b.id, title: b.title, ocr: true }, 'זיהוי הטקסט התחיל. בספר גדול זה יכול לקחת שעה ויותר.')); if (S.admin) add('open', b.open ? 'סגור לאורחים' : 'פתח לאורחים', share, !!b.open); add('trash', 'מחק מהמאגר', erase); }
  $('tools').replaceChildren(...out);
}
// ---------- הדפסה ----------
function openPrint(only, to = only) {
  const p = pdf(), v = S.view; if (!p && !v?.info) { toast('הספר עוד נפתח'); return; }
  const toc = p ? [] : v.info.toc; $('printBook').textContent = $('bookTitle').textContent; $('printStatus').className = ''; $('printStatus').textContent = '';
  $('printPages').hidden = !p; $('printHeads').hidden = !toc.length;
  if (p) for (const [id, n] of [['printFrom', only || p.want], ['printTo', to || p.want]]) { $(id).max = p.count; $(id).value = n; }
  else if (toc.length) {
    const now = Math.max(0, toc.findLastIndex(([, , n]) => n <= v.at));
    for (const id of ['headFrom', 'headTo']) { $(id).replaceChildren(...toc.map(([l, t], i) => el('option', { value: i, textContent: `${'  '.repeat(l)}${t}` }))); $(id).value = now; }
  } else $('printStatus').textContent = 'יודפס החלק הפתוח עכשיו';
  $('printBox').showModal();
}
$('printForm').onsubmit = async (ev) => {
  ev.preventDefault(); const p = pdf(), v = S.view, st = $('printStatus'), box = $('printBox'), button = $('printForm').querySelector('.main'), paper = $('paper'), urls = [], sheet = el('style'); document.getElementById('sheet')?.remove(); sheet.id = 'sheet'; st.className = ''; button.disabled = true;
  const live = () => box.open && S.view === v;
  try {
    paper.replaceChildren(); paper.className = p ? 'scan' : 'letters';
    if (p) {
      let a = Math.round(Number($('printFrom').value)), b = Math.round(Number($('printTo').value)); if (a > b) [a, b] = [b, a];
      if (!(a >= 1) || b > p.count) throw new Error(`יש בספר ${p.count} עמודים`); if (b - a >= 100) throw new Error('אפשר להדפיס עד 100 עמודים בכל פעם');
      for (let n = a; n <= b; n++) { st.textContent = `מכין עמוד ${n - a + 1} מתוך ${b - a + 1}`; const blob = await p.picture(n); if (!live()) return; const u = URL.createObjectURL(blob), img = el('img', { src: u }); urls.push(u); await img.decode(); paper.append(el('div', {}, img)); }
      sheet.textContent = '@page{margin:0}';
    } else {
      const { toc, starts } = v.info; let from = starts[v.current], to = starts[v.current + 1];
      if (toc.length) { let a = Number($('headFrom').value), b = Number($('headTo').value); if (a > b) [a, b] = [b, a]; from = toc[a][2]; to = toc.slice(b + 1).find((t) => t[2] > toc[b][2])?.[2] ?? starts[v.last]; }
      paper.append(el('p', { className: 'top', textContent: $('bookTitle').textContent }));
      for (let k = v.part(from); k < v.last && starts[k] < to; k++) { st.textContent = 'מכין להדפסה…'; const rows = await v.load(k); if (!live()) return; rows.forEach((h, i) => { const n = starts[k] + i; if (n >= from && n < to) { const d = el('div'); d.append(safe(h)); paper.append(d); } }); }
      sheet.textContent = '@page{margin:16mm}';
    }
    document.head.append(sheet); box.close(); await document.fonts.ready; window.print();
  } catch (e) { console.error(e); st.className = 'err'; st.textContent = e.message; } finally {
    button.disabled = false;
    // בטלפון חלון ההדפסה נפתח אחרי שהפקודה חוזרת, ולכן הניקוי ממתין
    const mine = [...paper.childNodes]; setTimeout(() => { mine.forEach((n) => n.remove()); sheet.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); }, 60000);
  }
};
async function download() {
  const b = S.book, web = b.web || S.web.get(b.id); if (!web) return toast('הספר עוד לא מוכן להורדה מהאתר');
  const parts = bookParts(web), list = [];
  try { for (let i = 0; i < parts.count; i++) { toast(`מוריד: ${Math.round(i / parts.count * 100)}%`); list.push(await parts.get(i)); } } catch (e) { return toast(`ההורדה נכשלה: ${e.message}`); }
  save(new Blob(list, { type: 'application/pdf' }), b.path ? b.path.split('/').pop() : `${b.title.replace(/[\\/:*?"<>|]/g, ' ')}.pdf`); toast('הספר ירד למחשב');
}
function save(blob, name) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
async function share() { const b = S.book, open = !b.open; try { await call('open', { body: { id: b.id, open } }); b.open = open; toast(open ? 'הספר פתוח לאורחים' : 'הספר סגור לאורחים'); } catch (e) { toast(e.message); } buildTools(); }
function erase() { const b = S.book; if (confirm(`למחוק את "${b.title}" מהמאגר בגיטהאב? אי אפשר לבטל.`)) { location.hash = ''; send({ action: 'remove', id: b.id, title: b.title }, 'הספר יוסר מהמאגר בעוד רגע'); } }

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
function startSnip() { const v = pdf(); if (v) pickArea('סמן בעכבר את הקטע. לביטול: מקש אסקייפ', async (r) => { try { const got = await v.region(r); snipAt = snipRect = v.locate(r); if (got) showSnip(got); else toast('הסימון אינו על דף'); } catch (x) { console.error(x); toast('לא הצלחתי לצלם את הקטע'); } }); }
function pickArea(text, done) {
  const box = $('view'); if (box.classList.contains('select')) return;
  toast(text); box.classList.add('select');
  let from = null, rubber = null;
  const end = () => { box.classList.remove('select'); rubber?.remove(); removeEventListener('keydown', key); box.removeEventListener('pointerdown', down, true); };
  const key = (e) => { if (e.key === 'Escape') end(); };
  const place = (e) => { const b = box.getBoundingClientRect(); rubber.style.cssText = `left:${Math.min(from.x, e.clientX) - b.left + box.scrollLeft}px;top:${Math.min(from.y, e.clientY) - b.top + box.scrollTop}px;width:${Math.abs(e.clientX - from.x)}px;height:${Math.abs(e.clientY - from.y)}px`; };
  const down = (e) => {
    e.preventDefault(); e.stopPropagation(); $('toast').hidden = true; from = { x: e.clientX, y: e.clientY }; rubber = el('div', { id: 'rubber' }); box.append(rubber); place(e); box.setPointerCapture(e.pointerId);
    const move = (m) => place(m);
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', (u) => {
      box.removeEventListener('pointermove', move); const r = { left: Math.min(from.x, u.clientX), right: Math.max(from.x, u.clientX), top: Math.min(from.y, u.clientY), bottom: Math.max(from.y, u.clientY) }; end();
      if (r.right - r.left < 8 || r.bottom - r.top < 8) return;
      done(r);
    }, { once: true });
  };
  box.addEventListener('pointerdown', down, true); addEventListener('keydown', key);
}
let snip, snipAt = null, snipRect = null;
async function showSnip({ canvas, text }) {
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png')); snip = blob;
  $('snipImg').src = URL.createObjectURL(blob); const box = $('snipText'), st = $('snipStatus'), ai = S.gemini && !S.local, tell = (t, bad) => { st.className = bad ? 'err' : ''; st.textContent = t; };
  box.value = text; tell(ai ? 'קורא את הקטע מתוך התמונה. הטקסט יתוקן בעוד כמה שניות…' : text ? '' : 'מזהה את הטקסט…'); $('explainText').hidden = !ai; $('snip').showModal();
  if (ai) {
    let img = ''; for (const q of [0.85, 0.6, 0.35]) { img = canvas.toDataURL('image/jpeg', q).split(',')[1]; if (img.length < 2.8e6) break; }
    const r = await call('read', { body: { text: text.slice(0, 4000), images: [img], where: S.book?.title || '' } }).catch((e) => { console.warn(e.message); return null; }); if (snip !== blob) return;
    if (r?.text) { if (box.value === text) { box.value = r.text; tell(r.unclear ? `לא נקרא היטב: ${r.unclear}` : r.partly ? 'הטקסט תוקן לפי מילון. ייתכן שנשארו טעויות' : 'הטקסט תוקן והוגה מול התמונה'); } else tell(''); return; }
    if (text) { tell('לא הצלחתי לקרוא את התמונה. זה הטקסט שבקובץ, וייתכנו בו שיבושים', true); return; }
  }
  if (text) return;
  try { const t = await recognize(canvas); if (snip !== blob) return; box.value = t; tell(t ? '' : 'לא זוהה טקסט בקטע הזה'); } catch (e) { console.error(e); if (snip === blob) tell('זיהוי הטקסט נכשל', true); }
}
$('copyImg').onclick = () => navigator.clipboard.write([new ClipboardItem({ 'image/png': snip })]).then(() => toast('התמונה הועתקה'), () => toast('הדפדפן חסם את ההעתקה'));
$('saveImg').onclick = () => save(snip, 'קטע.png');
$('copyText').onclick = () => navigator.clipboard.writeText($('snipText').value).then(() => toast('הטקסט הועתק'), () => toast('הדפדפן חסם את ההעתקה'));
const snipWords = () => { const a = $('snipText'); return (a.value.slice(a.selectionStart, a.selectionEnd).trim() || a.value.trim().split(/\s+/).slice(0, 5).join(' ')).replace(/\s+/g, ' ').slice(0, 120); };
$('explainText').onclick = async () => { const a = $('snipText'), text = (a.value.slice(a.selectionStart, a.selectionEnd).trim() || a.value.trim()).replace(/\s+/g, ' ').slice(0, 4000), b = S.book, p = pdf(); if (!text) { toast('אין עדיין טקסט'); return; } $('snip').close(); const images = p && snipRect && !busy ? await p.shotOf(snipRect).catch(() => []) : []; sendExplain({ text, images, ...(b ? { book: b.id, by: author(b.author), from: p?.want, to: p?.want, where: [b.title, X.place(p?.want)].filter(Boolean).join(', ') } : {}) }); };
$('aboutText').onclick = () => { const a = $('snipText'), text = (a.value.slice(a.selectionStart, a.selectionEnd).trim() || a.value.trim()).replace(/\s+/g, ' '); if (!text) { toast('אין עדיין טקסט'); return; } $('snip').close(); X.startAbout({ text, where: S.book?.title || '' }); };
$('searchText').onclick = () => { const t = snipWords(); if (!t) { toast('אין עדיין טקסט לחיפוש'); return; } $('snip').close(); X.deepFor(t); };
$('lightSnip').onclick = () => { $('snip').close(); if (snipAt) { X.markRect(snipAt); toast('הקטע הודגש'); } };
$('printSnip').onclick = async () => {
  const paper = $('paper'), sheet = el('style', { id: 'sheet', textContent: '@page{margin:14mm}' }), u = URL.createObjectURL(snip), img = el('img', { src: u }); document.getElementById('sheet')?.remove(); await img.decode(); $('snip').close();
  paper.className = 'snip'; paper.replaceChildren(el('p', { textContent: [$('bookTitle').textContent, snipAt && `עמוד ${snipAt.n}`].filter(Boolean).join(', ') }), img); document.head.append(sheet); window.print(); setTimeout(() => { if (paper.contains(img)) paper.replaceChildren(); sheet.remove(); URL.revokeObjectURL(u); }, 60000);
};

// ---------- הוספת ספר מהמחשב ----------
document.querySelectorAll('dialog .close').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
let approvedFile = null;
function openAdd(a) { approvedFile = a?.id || null; $('addForm').reset(); $('addForm').querySelector('.main').textContent = S.admin || a ? 'העלה למאגר' : 'בקש אישור להעלות'; $('addStatus').textContent = ''; $('add').showModal(); }
$('addBtn').onclick = () => openAdd();
$('file').onchange = () => { const f = $('file').files[0]; if (f && !$('addTitle').value) $('addTitle').value = f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '); };
$('addForm').onsubmit = async (ev) => {
  ev.preventDefault(); const f = $('file').files[0], st = $('addStatus'), button = $('addForm').querySelector('.main'), ext = (f.name.match(/\.[^.]+$/) || ['.pdf'])[0].toLowerCase(); st.className = '';
  button.disabled = true;
  try {
    const r = await upload(f, { ask: approvedFile, ext, title: $('addTitle').value.trim(), author: $('addAuthor').value.trim(), topic: $('addTopic').value.trim(), ocr: $('addOcr').checked }, (p) => { st.textContent = `מעלה: ${Math.round(p * 100)}%`; });
    $('add').close(); toast(r.waiting ? 'הבקשה נשלחה. אחרי האישור בחר את הקובץ שוב, במסך הבקשות.' : 'הספר הועלה. הוא יופיע ברשימה אחרי שיסתיים הטיפול בו.'); await loadAsks(); if (!r.waiting) schedule();
  } catch (e) { st.className = 'err'; st.textContent = `ההעלאה נכשלה: ${e.message}`; } finally { button.disabled = false; }
};
addEventListener('keydown', (e) => {
  if (!S.book || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowLeft' || e.key === 'PageDown') { e.preventDefault(); step(1); } else if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); step(-1); }
});
start().catch((e) => { $('login').hidden = false; $('loginStatus').className = 'err'; $('loginStatus').textContent = e.message; });
