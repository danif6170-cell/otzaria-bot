// תפריט הקליק הימני: בתוך ספר, על לשונית, וברשימת הספרים. קליק ימני עם שיפט פותח את התפריט של הדפדפן.
export function menus({ S, $, el, icon, X, open, toast, pdf, byId, star, starred, closeTab, frame, plain, save, openPrint, startSnip, askAbout, refresh, keep, second, take, download, outside }) {
  let box = null, back = null;
  const copy = (t, done = 'הועתק') => navigator.clipboard.writeText(t).then(() => toast(done), () => toast('הדפדפן חסם את ההעתקה'));
  function hide() { box?.remove(); box = null; back?.focus?.({ preventScroll: true }); back = null; }
  function show(x, y, groups) {
    hide(); back = document.activeElement; box = el('div', { id: 'ctx' }); box.setAttribute('role', 'menu');
    for (const g of groups.map((l) => l.filter(Boolean)).filter((l) => l.length)) {
      if (box.childElementCount) box.append(el('hr'));
      for (const [name, text, fn] of g) { const b = el('button', { type: 'button', onclick: () => { back = null; hide(); fn(); } }, icon(name), el('span', { textContent: text })); b.setAttribute('role', 'menuitem'); box.append(b); }
    }
    document.body.append(box); const w = box.offsetWidth, h = box.offsetHeight; box.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, x - w))}px`; box.style.top = `${Math.max(6, Math.min(innerHeight - h - 6, y))}px`;
    const list = [...box.querySelectorAll('button')]; list[0]?.focus({ preventScroll: true });
    box.onkeydown = (e) => { const i = list.indexOf(document.activeElement); if (e.key === 'Escape') { e.stopPropagation(); hide(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus(); } else if (e.key === 'Tab') { e.preventDefault(); hide(); } };
    box.oncontextmenu = (e) => e.preventDefault();
  }
  document.addEventListener('pointerdown', (e) => { if (box && !box.contains(e.target)) hide(); }, true);
  addEventListener('blur', hide); addEventListener('resize', hide); document.addEventListener('wheel', (e) => { if (box && !box.contains(e.target)) hide(); }, { passive: true });

  // המילה שעליה לחצו, גם בלי לסמן אותה
  function wordAt(x, y) {
    const p = document.caretPositionFromPoint?.(x, y), r = p ? null : document.caretRangeFromPoint?.(x, y), n = p ? p.offsetNode : r?.startContainer, at = p ? p.offset : r?.startOffset; if (n?.nodeType !== 3 || !$('view').contains(n)) return '';
    const ok = /[\u0591-\u05c7א-ת"'׳״]/, t = n.data; let a = at, b = at; while (a > 0 && ok.test(t[a - 1])) a--; while (b < t.length && ok.test(t[b])) b++; const w = t.slice(a, b).replace(/^["'׳״]+|["״]+$/g, ''); return plain(w).length > 1 ? w : '';
  }
  const png = async (blob) => { const m = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = m.width; c.height = m.height; c.getContext('2d').drawImage(m, 0, 0); return new Promise((ok) => c.toBlob(ok, 'image/png')); };
  const short = (t, n = 24) => (t.length > n ? `${t.slice(0, n)}…` : t);

  $('view').addEventListener('contextmenu', (e) => {
    const b = S.book; if (e.shiftKey || !b || !S.view || /^(INPUT|TEXTAREA)$/.test(e.target.tagName) || $('view').classList.contains('select')) return; e.preventDefault(); X.hideBar();
    const p = pdf(), sel = getSelection(), said = $('view').contains(sel.anchorNode) ? String(sel).replace(/\s+/g, ' ').trim() : '', word = said || wordAt(e.clientX, e.clientY), few = word.split(' ').slice(0, 8).join(' ');
    const line = e.target.closest?.('#text>div[data-line]'), n = p ? Number(e.target.closest?.('.page')?.dataset.page) || p.want : line ? Number(line.dataset.line) : S.view.at, where = [b.title, X.place(n)].filter(Boolean).join(', '), free = !b.lock;
    const text = async () => { try { const t = p ? await p.text(n) : line ? line.innerText : ''; if (t.trim()) copy(`${t.trim()}\n(${where})`, p ? 'הטקסט של העמוד הועתק' : 'הפסקה הועתקה'); else toast('אין טקסט בעמוד הזה. אפשר לבחור "סמן קטע והעתק", והטקסט יזוהה.'); } catch { toast('הטקסט לא נטען'); } };
    const picture = async (keepIt) => { try { toast('מכין את העמוד…'); const j = await p.picture(n); if (keepIt) save(j, `${where.replace(/[\\/:*?"<>|]/g, ' ')}.jpg`); else { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png(j) })]); toast('תמונת העמוד הועתקה'); } } catch (x) { console.error(x); toast('לא הצלחתי להכין את התמונה'); } };
    show(e.clientX, e.clientY, [
      said && free ? [['copy', 'העתק', () => copy(said)], ['copy', 'העתק עם שם הספר והמקום', () => copy(`"${said}" (${where})`)], line && ['light', 'הדגש', () => X.markSelection('light')], line && ['note', 'הוסף הערה על הקטע', () => X.markSelection('note')], said.length < 90 && ['book', 'פתח את המקור שסומן', () => X.source(said)]] : [],
      word ? [['search', `חפש בספר: ${short(few)}`, () => X.findIn(few)], ['library', `חפש בכל הספרים: ${short(few)}`, () => X.deepFor(few)], said && S.gemini && ['spark', 'שאל את הספרים על הקטע', () => askAbout(said)]] : [['search', 'חפש בתוך הספר', () => { $('find').focus(); }]],
      free ? [['text', p ? 'העתק את הטקסט של העמוד' : 'העתק את הפסקה', text], p && ['copy', 'העתק את העמוד כתמונה', () => picture(false)], p && ['down', 'שמור את העמוד כתמונה', () => picture(true)], p && ['snip', 'סמן קטע והעתק', startSnip], ['print', p ? 'הדפס את העמוד הזה' : 'הדפס', () => openPrint(p ? n : null)]] : [],
      [['mark', 'סימניה כאן', () => X.bookmark(n)], ['note', 'הערה כאן', () => X.noteAt(n)], ['share', 'העתק קישור למקום הזה', () => copy(`${where}\n${location.origin}${location.pathname}#${b.id}/${n}`, 'הקישור הועתק')]],
      [!S.split && ['split', 'פתח ספר נוסף לצדו', () => second()], ['star', starred().has(b.id) ? 'הסר מהמועדפים' : 'הוסף למועדפים', () => star(b)], ['tolist', 'שמור לרשימה', X.toList], ['info', 'פרטי הספר', X.details]],
      [['reading', $('app').classList.contains('reading') ? 'צא ממצב קריאה' : 'מצב קריאה', () => X.reading()], ['full', document.fullscreenElement ? 'צא ממסך מלא' : 'מסך מלא', () => (document.fullscreenElement ? document.exitFullscreen() : $('reader').requestFullscreen())]],
    ]);
  });

  const quickly = (b) => { const l = keep.get('quick', []); if (!l.some((x) => x.kind === 'book' && x.id === b.id)) keep.set('quick', [...l, { kind: 'book', id: b.id, title: b.title }].slice(-20)); X.shortcuts(); toast('נוסף לכפתורים המהירים'); };
  const apart = (b) => window.open(`${location.pathname}#${b.id}`, '_blank', 'noopener');
  const about = (b) => [[starred().has(b.id) ? 'star-on' : 'star', starred().has(b.id) ? 'הסר מהמועדפים' : 'הוסף למועדפים', () => star(b)], ['plus1', 'צור כפתור מהיר', () => quickly(b)], ['copy', 'העתק את שם הספר', () => copy([b.title, b.kind === 'hb' ? X.author(b.author) : b.author].filter(Boolean).join(', '))]];
  $('tabs').addEventListener('contextmenu', (e) => {
    const i = [...$('tabs').children].indexOf(e.target.closest('.tab')), id = S.tabs[i], b = byId(id); if (!b || e.shiftKey) return; e.preventDefault();
    const drop = (list) => { S.tabs = S.tabs.filter((x) => !list.includes(x)); if (S.book && !S.tabs.includes(S.book.id)) { const to = byId(id); if (S.tabs.includes(id) && to) open(to); else { S.last = null; $('homeBtn').click(); } } frame(); };
    show(e.clientX, e.clientY, [[['x', 'סגור', () => closeTab(id)], S.tabs.length > 1 && ['x', 'סגור את האחרים', () => drop(S.tabs.filter((x) => x !== id))], S.tabs.length > 1 && ['x', 'סגור את כולם', () => drop([...S.tabs])]], [['window', 'פתח בחלון חדש', () => apart(b)], !S.split && ['split', 'פתח בצד השני', () => second(b)]], about(b)]);
  });
  $('list').addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.row1'), b = row && S.rows[Math.round(parseFloat(row.style.top) / (S.row || 34))]; if (!b || e.shiftKey) return; e.preventDefault();
    if (b.kind === 'cat') { show(e.clientX, e.clientY, [[['folder', 'פתח', () => row.click()], ['search', 'חפש בתוכן הקטגוריה', () => X.deepIn(b)], ['plus1', 'צור כפתור מהיר', () => { keep.set('quick', [...keep.get('quick', []).filter((x) => x.id !== b.id), { kind: 'cat', id: b.id, title: b.title }].slice(-20)); X.shortcuts(); }]]]); return; }
    show(e.clientX, e.clientY, [[['read', 'פתח', () => open(b)], !S.split && ['split', 'פתח בצד השני', () => second(b)], ['window', 'פתח בחלון חדש', () => apart(b)], b.kind !== 'mine' && ['search', 'חפש בתוכן הספר', () => X.deepIn(b)]], about(b),
      [b.kind === 'hb' && !S.local && ['take', S.admin ? 'קח למאגר שלי' : 'בקש להוסיף למאגר', () => take(b)], b.kind === 'hb' && ['out', 'פתח באתר היברובוקס', () => outside(b)], ['trash', 'הסתר מהרשימה', () => { keep.set('hidden', [...new Set([...keep.get('hidden', []), b.id])]); refresh(); toast('הספר הוסתר. אפשר להחזיר אותו בהגדרות.'); }]]]);
  });
  return { show, hide };
}
