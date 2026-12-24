(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const bot = OtzariaBot.createBot((m, p) => Otzaria.call(m, p));
  const cfg = { key: '', model: OtzariaBot.AUTO, models: [], depth: OtzariaBot.DEFAULT_DEPTH, length: 'medium', style: 'answer', instructions: '' };
  let turns = [], target = null, running = null, booted = false, ready = false;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const save = async (key, value) => {
    const r = await Otzaria.call('storage.set', { key, value });
    if (!r.success) throw new Error('השמירה נכשלה: ' + (r.error && r.error.message));
  };
  const load = async (key) => {
    try { const r = await Otzaria.call('storage.get', { key }); return r.success ? r.data : null; } catch (_) { return null; }
  };

  // מפתח שהגיע מהענן אינו נשמר ואינו מוצג.
  const mask = (k) => (k ? String([...k].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)) : ''); // סימן בלבד, כדי לזהות החלפת מפתח
  // לכל משתמש מפתח, הגדרות ושיחות משלו. במחשב זר לא נשמר דבר.
  const slot = (name) => (window.USER ? name + '-' + window.USER : name);
  const keep = (name, value) => (window.GUEST ? Promise.resolve() : save(slot(name), value));
  const recall = async (name) => {
    if (window.GUEST) return null;
    const v = await load(slot(name));
    return v == null && window.USER === 1 && name !== 'gemini' ? load(name) : v;
  };
  const own = () => (cfg.key === window.CLOUD_KEY ? '' : cfg.key);

  function applyTheme(t) {
    if (!t || !t.colorScheme) return;
    const s = document.documentElement.style;
    ['primary', 'onPrimary', 'surface', 'onSurface', 'onSurfaceVariant', 'surfaceContainerHigh', 'surfaceContainerLow',
      'outlineVariant', 'outline', 'error'].forEach((k) => t.colorScheme[k] && s.setProperty('--' + k, t.colorScheme[k]));
    document.documentElement.style.colorScheme = t.mode === 'dark' ? 'dark' : 'light';
    const f = t.typography || {};
    if (f.uiFontFamily) s.setProperty('--ui', "'" + f.uiFontFamily + "',system-ui,sans-serif");
    if (f.fontFamily) s.setProperty('--main', "'" + f.fontFamily + "','David',serif");
    if (f.fontSize) s.setProperty('--size', Math.min(30, f.fontSize) + 'px');
  }

  async function openSource(src, quote) {
    try { await bot.open(src, quote); } catch (e) { Otzaria.call('ui.showError', { message: e.message }); }
  }

  function cite(turn, n, quote) {
    const src = turn.sources[n - 1];
    const b = el('button', 'cite', String(n));
    b.type = 'button';
    b.title = src.title;
    b.setAttribute('aria-label', 'פתח את מקור ' + n + ': ' + src.title);
    b.onclick = () => openSource(src, quote);
    return b;
  }

  function renderSteps(turn) {
    const d = el('details', 'steps'), list = el('ul');
    const n = turn.steps.filter((s) => s.kind === 'search').length;
    if (turn.model) list.append(el('li', '', 'המודל שענה: ' + turn.model));
    d.append(el('summary', '', 'מה נעשה בדרך: ' + turn.steps.length + ' פעולות, ' + n + ' חיפושים, ' + turn.scanned + ' קטעים נקראו'), list);
    for (const s of turn.steps) {
      const li = el('li', '', s.kind === 'ref' ? 'הבאת ' + s.label + (s.found ? '' : ' (לא נמצא בספרייה)')
        : s.kind === 'search' ? 'חיפוש ' + s.label + ': ' + s.total + ' תוצאות' + (s.loose ? ', בהתאמה חלקית' : '') : s.label);
      if (s.words) li.append(el('div', 'hint', s.words));
      list.append(li);
    }
    return d;
  }

  function sourceBox(s, title) {
    const d = el('details'), b = el('button', 'flat', 'פתח בספר');
    d.append(el('summary', '', title), el('p', '', s.text));
    b.type = 'button';
    b.onclick = () => openSource(s);
    d.append(b);
    return d;
  }

  function renderAnswer(turn) {
    const a = el('div', 'a');
    if (!turn.paragraphs.length) {
      a.append(el('p', '', 'לא מצאתי תשובה לזה בספרים שבאוצריא. אפשר לנסח אחרת, או להשתמש במונח שמופיע בספרים.'));
      if (turn.near && turn.near.length) {
        a.append(el('p', '', 'המקורות הקרובים ביותר שנמצאו:'));
        turn.near.forEach((s) => a.append(sourceBox(s, s.title)));
      }
      a.append(el('p', 'note', turn.scanned ? 'נבדקו ' + turn.scanned + ' קטעים.' : 'החיפושים לא העלו אף קטע.'));
      if (turn.steps && turn.steps.length) a.append(renderSteps(turn));
      return a;
    }
    for (const p of turn.paragraphs) {
      if (p.text) {
        const para = el('p', '', p.text + ' ');
        p.sources.forEach((n) => para.append(cite(turn, n)));
        a.append(para);
      }
      for (const q of p.quotes) {
        const b = el('blockquote', '', '„' + q.text + '” ');
        b.append(cite(turn, q.source, q.text));
        if (!p.text) b.append(el('div', 'note', turn.sources[q.source - 1].title));
        a.append(b);
      }
    }
    if (turn.missing && turn.missing.length) a.append(el('p', 'note', 'לא נמצאה תשובה בספרים על: ' + turn.missing.join(', ') + '.'));
    const box = el('div', 'srcs');
    box.append(el('h2', '', 'מקורות'));
    turn.sources.forEach((s, i) => box.append(sourceBox(s, (i + 1) + '. ' + s.title)));
    a.append(box);
    if (turn.steps && turn.steps.length) a.append(renderSteps(turn));
    if (turn.removed) a.append(el('p', 'note', 'הוסרו ' + turn.removed + ' ציטוטים או פסקאות שלא אומתו מול המקורות.'));
    return a;
  }

  // כל שאלה היא שורה אחת שנפתחת בלחיצה. רק האחרונה פתוחה מעצמה.
  function turnBox(question, open) {
    const w = el('details', 'turn');
    w.open = open;
    w.append(el('summary', 'q', question));
    return w;
  }

  function render() {
    const chat = $('chat');
    chat.replaceChildren();
    if (!turns.length) {
      const e = el('div', 'empty');
      e.append(el('h2', '', 'שאלה, ותשובה מתוך הספרים'),
        el('p', '', cfg.key ? 'כל טענה בתשובה מפנה למקור, ולחיצה על המספר פותחת את הספר במקום.' : 'כדי להתחיל, הזן מפתח גישה לגמיני בהגדרות.'));
      if (cfg.key) for (const q of ['מה המקור לחיוב סעודה שלישית בשבת?', 'במה נחלקו הראשונים בגדר ייאוש שלא מדעת?']) {
        const b = el('button', '', q);
        b.type = 'button';
        b.onclick = () => { $('question').value = q; $('question').focus(); };
        e.append(b);
      }
      chat.append(e);
      return;
    }
    turns.forEach((t) => chat.append(renderTurn(t, t === target)));
    showMode();
  }

  // שאלה, התשובה עליה, וכל השיחה שנמשכה מהתשובה
  function renderTurn(t, open) {
    const w = turnBox(t.question, open);
    w.append(renderAnswer(t));
    for (const r of t.replies || []) w.append(replyBox(r.question, renderAnswer(r)));
    const b = el('button', 'flat replyBtn', 'המשך על התשובה הזו');
    b.type = 'button';
    b.onclick = () => { target = t; setMode('reply'); $('question').focus(); };
    w.append(b);
    return w;
  }
  function replyBox(question, content) {
    const r = el('div', 'reply');
    r.append(el('p', 'said', question), content);
    return r;
  }
  const replying = () => !!target && document.querySelector('#mode input:checked').value === 'reply';
  function setMode(v) { document.querySelector('#mode input[value=' + v + ']').checked = true; showMode(); }
  function showMode() {
    $('mode').hidden = !target;
    $('question').placeholder = replying() ? 'שאל, הקשה או בקש הסבר על התשובה' : 'מה תרצה לברר?';
    $('about').textContent = replying() ? 'על: ' + target.question : '';
    if (!running) $('send').textContent = replying() ? 'השב' : 'שאל';
  }

  async function ask(question) {
    const abort = { aborted: false };
    running = abort;
    $('send').textContent = 'עצור';
    if (!turns.length) $('chat').replaceChildren();
    document.querySelectorAll('.turn').forEach((x) => { x.open = false; });
    const root = replying() ? target : null, at = root ? turns.indexOf(root) : -1, status = el('p', 'note', 'מתחיל');
    let w;
    if (root) {
      const box = $('chat').children[at];
      box.open = true;
      w = replyBox(question, status);
      box.insertBefore(w, box.lastElementChild);
    } else { w = turnBox(question, true); w.append(status); $('chat').append(w); }
    abort.box = w;
    w.scrollIntoView({ block: root ? 'nearest' : 'start' });
    $('question').value = '';
    try {
      const era = $('era').value;
      const turn = await bot.ask(cfg, question, root ? [root, ...(root.replies || [])] : turns, {
        reply: !!root, signal: abort, eras: era ? [era] : [], onStep: (s) => { if (!abort.aborted) status.textContent = s + '…'; },
      });
      if (abort.aborted) return;
      if (root) { (root.replies = root.replies || []).push(turn); status.replaceWith(renderAnswer(turn)); } else {
        turns.push(turn); target = turn; w.replaceWith(renderTurn(turn, true)); setMode('reply');
      }
      await keep('turns', turns.slice(-15)).catch(() => {});
    } catch (e) {
      if (abort.aborted) return;
      status.className = 'err';
      status.setAttribute('role', 'alert');
      status.textContent = e.message || 'אירעה שגיאה.';
      if (!$('question').value) $('question').value = question;
      if (e.code === 'key' || e.code === 'model') toggleSettings(true);
    } finally {
      if (running === abort) { running = null; showMode(); }
    }
  }

  function stop() {
    if (!running) return;
    const last = running.box;
    running.aborted = true;
    running = null;
    showMode();
    if (last) {
      const q = last.querySelector('.said,.q');
      if (q && !$('question').value) $('question').value = q.textContent;
      last.remove();
    }
    if (!turns.length) render();
  }

  function toggleSettings(show) {
    $('settings').hidden = !show;
    $('settingsBtn').setAttribute('aria-expanded', String(show));
    if (show) $('key').focus();
  }

  function fillModels(list) {
    cfg.models = list;
    const all = [...new Set([OtzariaBot.AUTO, cfg.model, ...list])];
    $('model').replaceChildren(...all.map((m) => {
      const o = el('option', '', m === OtzariaBot.AUTO ? 'אוטומטי, מותאם למסלול החינמי' : m);
      o.value = m;
      return o;
    }));
    $('model').value = cfg.model;
  }

  $('mode').onchange = showMode;
  $('settingsBtn').onclick = () => toggleSettings($('settings').hidden);
  $('clear').onclick = async () => { stop(); turns = []; target = null; render(); showMode(); await keep('turns', []).catch(() => {}); };
  $('removeKey').onclick = async () => {
    await Otzaria.call('storage.remove', { key: slot('gemini') });
    cfg.key = window.CLOUD_KEY || ''; $('key').value = ''; $('cloudHint').hidden = !cfg.key;
    $('settingsStatus').className = ''; $('settingsStatus').textContent = cfg.key ? 'המפתח שלך נמחק. מעכשיו פועל המפתח מהענן.' : 'המפתח נמחק.';
    if (!turns.length) render();
  };
  $('settingsForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const st = $('settingsStatus');
    const key = $('key').value.trim() || window.CLOUD_KEY || '';
    st.className = '';
    if (!key) { st.className = 'err'; st.textContent = 'הזן מפתח גישה.'; return; }
    st.textContent = 'בודק…';
    try {
      const models = await bot.listModels(key);
      cfg.key = key;
      $('key').value = own(); $('cloudHint').hidden = !cfg.key || !!own();
      cfg.model = $('model').value;
      if (cfg.model !== OtzariaBot.AUTO && !models.includes(cfg.model)) cfg.model = OtzariaBot.AUTO;
      fillModels(models);
      await keep('gemini', { key: own(), model: cfg.model, models, auto: true, cloud: mask(window.CLOUD_KEY) });
      st.textContent = 'החיבור תקין וההגדרות נשמרו.';
      if (!turns.length) render();
      setTimeout(() => { if (st.className !== 'err') toggleSettings(false); }, 1200);
    } catch (e) { st.className = 'err'; st.textContent = e.message; }
  };
  // נשמר מיד עם כל שינוי, בלי קשר למפתח.
  const savePrefs = () => {
    cfg.depth = Number($('depth').value); cfg.length = $('length').value; cfg.style = $('style').value; cfg.instructions = $('instructions').value;
    keep('prefs', { depth: cfg.depth, length: cfg.length, style: cfg.style, instructions: cfg.instructions })
      .catch((e) => { $('settingsStatus').className = 'err'; $('settingsStatus').textContent = e.message; });
  };
  ['depth', 'length', 'style', 'instructions'].forEach((id) => { $(id).onchange = savePrefs; });
  $('ask').onsubmit = (ev) => {
    ev.preventDefault();
    if (running) return stop();
    const q = $('question').value.trim();
    if (!q) return $('question').focus();
    if (!cfg.key) return toggleSettings(true);
    ask(q);
  };
  $('question').onkeydown = (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); if (!running) $('ask').requestSubmit(); }
  };

  // שאלה שנכתבה בשורת "שאל את הספרים" של המסך הראשי. נלקחת פעם אחת, ורק אם היא טרייה.
  let taking = false;
  async function takeIncoming() {
    if (taking || !ready || running || document.visibilityState !== 'visible') return;
    taking = true;
    try {
      const v = await load('incoming-question');
      if (!v || !v.q) return;
      await Otzaria.call('storage.remove', { key: 'incoming-question' });
      if (Date.now() - v.at > 5 * 60000) return;
      $('question').value = v.q;
      setMode('new');
      if (cfg.key) ask(v.q); else toggleSettings(true);
    } finally { taking = false; }
  }
  setInterval(takeIncoming, 1500);
  Otzaria.on('plugin.resumed', takeIncoming);

  Otzaria.on('theme.changed', applyTheme);
  Otzaria.on('plugin.boot', async (payload) => {
    applyTheme(payload.theme);
    if (booted) return;
    booted = true;
    const g = await recall('gemini');
    // מי שהתקין לפני שהיה מצב אוטומטי עובר אליו פעם אחת, ויכול לבחור מודל אחר.
    if (g) { cfg.key = g.key || ''; cfg.model = g.auto ? g.model : OtzariaBot.AUTO; }
    // מפתח חדש בענן מחליף את המפתח שבמחשב. מפתח שהוזן ידנית אחר כך נשאר עד שהמפתח בענן יתחלף.
    if (window.GUEST) $('keyHint').textContent = 'אפשר להזין כאן מפתח אחר. במחשב הזה הוא יימחק בסגירה.';
    const mark = mask(window.CLOUD_KEY), fresh = !!window.CLOUD_KEY && !window.USER && mark !== (g && g.cloud);
    if (window.CLOUD_KEY && (fresh || !cfg.key)) cfg.key = window.CLOUD_KEY;
    $('key').value = own(); $('cloudHint').hidden = !cfg.key || !!own();
    fillModels((g && g.models) || []);
    if (cfg.key && (fresh || !(g && g.auto) || !cfg.models.some((m) => /^gemma-/.test(m)))) {
      bot.listModels(cfg.key).then((models) => { fillModels(models); return keep('gemini', { key: own(), model: cfg.model, models, auto: true, cloud: mask(window.CLOUD_KEY) }); }).catch(() => {});
    }
    const p = await recall('prefs');
    if (p) Object.assign(cfg, p);
    $('depth').value = String(cfg.depth); $('length').value = cfg.length; $('style').value = cfg.style; $('instructions').value = cfg.instructions || '';
    const t = await recall('turns');
    if (Array.isArray(t) && !turns.length && !running) { turns = t; target = t[t.length - 1] || null; }
    if (!running) render();
    if (!cfg.key) toggleSettings(true);
    ready = true;
    takeIncoming();
    try {
      const o = await Otzaria.call('search.getOptions', {});
      if (o.success) (o.data.eras || []).forEach((e) => { const x = el('option', '', e); x.value = e; $('era').append(x); });
    } catch (_) { /* בלי סינון תקופה */ }
  });
})();
