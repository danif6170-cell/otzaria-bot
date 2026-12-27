// מיד כשיש אינטרנט, וגם בזמן שהאתר פתוח, בודקים אם יצאה גרסה חדשה. ההתקנה בלחיצה אחת, ובלי לאבד את המקום בספר
const NEWS = ['קליק ימני כמו באוצר החכמה: הדפסה מעמוד עד עמוד, מפתח, קישור פנימי, ציון אישי, פתיחה קבועה בעמוד', 'קליק ימני על לשונית: שינוי שם, נעיצה, הזזה, סגירת הלא נעוצים, וכפתור מהיר לכל הספרים הפתוחים', 'קיצור דרך לספר: Alt וספרה', 'מהדורות נוספות של אותו ספר', 'בתוצאות חיפוש בסריקה מסומנת המילה עצמה', 'שני ספרים: גם זה מתחת לזה, והחלפת מקום', 'סימון ספרים ברשימה וחיפוש רק בהם', 'שם ספר שהוקלד בטעות נמצא בכל זאת'], ISSUE = 2;
export function watch({ $, el, call, toast, keep, local, busy, push }) {
  let mine = null, later = '', going = false; const box = $('update'), body = $('updateBody'), go = $('updateGo'), no = $('updateNo');
  no.onclick = () => box.close(); box.oncancel = (e) => { if (going) e.preventDefault(); };
  const ask = () => { going = false; $('updateTitle').textContent = 'עדכון'; body.replaceChildren(el('p', { textContent: 'נמצא עדכון חדש!' }), el('p', { className: 'soft', textContent: 'ההתקנה נמשכת כמה שניות, והספר יישאר פתוח באותו מקום.' })); go.hidden = no.hidden = false; go.disabled = false; go.textContent = 'התקן עדכון'; go.onclick = install; no.textContent = 'סגור'; box.showModal(); };
  async function look(now) {
    if (going || document.hidden || !navigator.onLine && !local()) return;
    try {
      const r = await call('version', { query: now ? { now: 1 } : {} }); mine ||= r.version; const id = r.update ? `u${r.update.size}/${r.update.files}` : r.version !== mine ? r.version : '';
      if (id && id !== later && !document.querySelector('dialog[open]')) { later = id; ask(); }
    } catch { /* בלי חיבור אין מה לבדוק */ }
  }
  async function install() {
    going = true; go.disabled = true; no.hidden = true; const bar = el('progress', { max: 1 }), text = el('p', { textContent: 'מתקין את העדכון…' }); body.replaceChildren(text, bar);
    try {
      if (busy()) await push(); if (!local()) { bar.value = 1; location.reload(); return; }
      await call('update', { body: {} });
      for (let i = 0; i < 400; i++) {
        await new Promise((ok) => setTimeout(ok, 700)); let r; try { r = await (await fetch('api/version')).json(); } catch { text.textContent = 'מפעיל מחדש…'; bar.removeAttribute('value'); continue; }
        if (r.state?.error) throw new Error(r.state.error); if (r.version !== mine) { location.reload(); return; } if (r.state) bar.value = r.state.part;
      }
      throw new Error('העדכון לא הסתיים. סגור את החלון ופתח שוב');
    } catch (e) { going = false; text.textContent = e.message; text.className = 'err'; go.disabled = false; go.textContent = 'נסה שוב'; no.hidden = false; }
  }
  // אחרי עדכון מוצג פעם אחת מה התחדש
  function news() { if (keep.get('news', 0) >= ISSUE || $('app').hidden || document.querySelector('dialog[open]')) return; keep.set('news', ISSUE); $('updateTitle').textContent = 'מה חדש'; body.replaceChildren(el('ul', {}, ...NEWS.map((t) => el('li', { textContent: t })))); go.hidden = true; no.hidden = false; no.textContent = 'סגור'; box.showModal(); }
  setTimeout(() => { news(); look(true); }, 3500); setInterval(look, 5 * 60000); addEventListener('online', () => setTimeout(() => look(true), 1500)); document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });
}
