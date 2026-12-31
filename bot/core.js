// הלוגיקה של הבוט: תכנון חיפוש, איסוף מקורות, תשובה ובדיקת ציטוטים. ללא גישה למסך.
(function (root) {
  'use strict';
  const { SEARCH_RULES, PLAN_RULES, ANSWER_RULES, QUOTES_RULES, LENGTHS, WIDE_PLAN, WIDE_RULES, EACH_RULES, MERGE_RULES, MORE_RULES, READ_RULES, EXPLAIN_PLAN, EXPLAIN_RULES, FOLLOW_RULES, SIFT_RULES, EXPLAIN_CHECK } = root.BotSettings;
  const PLAN_PROMPT = PLAN_RULES + '\n\n' + SEARCH_RULES;
  const ANSWER_PROMPT = ANSWER_RULES + '\n\nכללי החיפוש הנוסף, אם נדרש:\n' + SEARCH_RULES;
  const API = 'https://generativelanguage.googleapis.com/v1beta/models';
  const DEFAULT_MODEL = 'gemini-3.8-flash', AUTO = 'auto';
  // במסלול החינמי לכל מודל יש מכסה יומית נפרדת. לתכנון החיפוש מספיק מודל קל עם מכסה גדולה,
  // והמודלים החזקים נשמרים לכתיבת התשובה.
  const rankModel = (m) => {
    if (/^gemini-.*flash-lite/.test(m)) return 2;
    if (/^gemini-\d.*(flash|hydrogen)/.test(m)) return 1;
    return /^gemma-/.test(m) ? 3 : 9; // מודל אחר עלול לעלות כסף ולכן אינו בשימוש
  };
  function freeOrder(models, job) {
    const list = (models || []).filter((m) => rankModel(m) < 9 && !/(preview|exp|latest|-\d{3,}$)/.test(m));
    const weight = (m) => { const r = rankModel(m); return job === 'plan' ? { 2: 1, 3: 2, 1: 3 }[r] : { 1: 1, 2: 2, 3: 3 }[r]; };
    const order = list.sort((a, b) => weight(a) - weight(b) || b.localeCompare(a, 'en', { numeric: true }));
    return order.length ? order : [DEFAULT_MODEL];
  }
  const DEPTHS = [15, 30, 60], DEFAULT_DEPTH = 30;
  const MAX_SOURCE_CHARS = 2400, MAX_PAGE_CHARS = 4500, MAX_PAGE_LINES = 45, MAX_WORDS = 5, MAX_ALTERNATIVES = 8;
  const PAGE_HEADING = /^דף [א-ת"'׳״]{1,6} ?[.:]?$/;

  class BotError extends Error {
    constructor(message, code) { super(message); this.code = code; }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function cleanText(html) {
    const spaced = String(html || '').replace(/<(br|\/p|\/div|\/h\d)[^>]*>/gi, ' ');
    const doc = new DOMParser().parseFromString(spaced, 'text/html');
    return (doc.body.textContent || '').replace(/\u2060/g, '').replace(/\s+/g, ' ').trim();
  }

  // להשוואת ציטוטים: בלי ניקוד, טעמים, פיסוק והבדלי רווחים.
  function normalize(text) {
    return String(text || '').normalize('NFKD')
      .replace(/[\u05BE\u2013\u2014-]/g, ' ')
      .replace(/[\u0591-\u05C7]/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ').trim();
  }

  // לשאילתות: גרשיים בתוך מילה נשמרים, כדי שראשי תיבות יימצאו.
  function cleanQuery(text) {
    return String(text || '').normalize('NFC').replace(/[\u05BE\u2013\u2014-]/g, ' ').replace(/[\u0591-\u05C7]/g, '')
      .replace(/[״”“„]/g, '"').replace(/[׳’‘]/g, "'")
      .replace(/[^\p{L}\p{N}\s"']/gu, ' ')
      .replace(/(^|\s)["']+/g, '$1').replace(/["]+(?=\s|$)/g, '')
      .replace(/\s+/g, ' ').trim();
  }

  // ציטוט עם שלוש נקודות נבדק חלק-חלק, לפי הסדר.
  function quoteAppears(quote, source) {
    const hay = ' ' + normalize(source) + ' ';
    const parts = String(quote || '').split(/\.{3}|…/).map(normalize).filter(Boolean);
    if (!parts.length) return false;
    let from = 0;
    for (const p of parts) {
      const at = hay.indexOf(' ' + p + ' ', from);
      if (at < 0) return false;
      from = at + p.length + 1;
    }
    return true;
  }

  const SEARCHES = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        label: { type: 'STRING' },
        groups: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: { words: { type: 'ARRAY', items: { type: 'STRING' } }, optional: { type: 'BOOLEAN' } },
            required: ['words', 'optional'],
          },
        },
      },
      required: ['label', 'groups'],
    },
  };
  const STRINGS = { type: 'ARRAY', items: { type: 'STRING' } };

  const PLAN_SCHEMA = {
    type: 'OBJECT',
    properties: { previous: { type: 'BOOLEAN' }, refs: STRINGS, searches: SEARCHES },
    required: ['previous', 'refs', 'searches'],
  };

  const ANSWER_SCHEMA = {
    type: 'OBJECT',
    properties: {
      found: { type: 'BOOLEAN' },
      paragraphs: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            text: { type: 'STRING' },
            sources: { type: 'ARRAY', items: { type: 'INTEGER' } },
            quotes: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: { source: { type: 'INTEGER' }, text: { type: 'STRING' } },
                required: ['source', 'text'],
              },
            },
          },
          required: ['text', 'sources', 'quotes'],
        },
      },
      missing: STRINGS,
      near: { type: 'ARRAY', items: { type: 'INTEGER' } },
      moreRefs: STRINGS,
      moreSearches: SEARCHES,
    },
    required: ['found', 'paragraphs', 'missing', 'near', 'moreRefs', 'moreSearches'],
  };

  // תשובה רחבה, באתר: כותרת לכל פסקה, ורשימת כל שאר המקורות ששייכים לשאלה
  const WIDE_SCHEMA = JSON.parse(JSON.stringify(ANSWER_SCHEMA));
  WIDE_SCHEMA.properties.paragraphs.items.properties = Object.assign({ title: { type: 'STRING' } }, WIDE_SCHEMA.properties.paragraphs.items.properties);
  WIDE_SCHEMA.properties.also = { type: 'ARRAY', items: { type: 'INTEGER' } };
  WIDE_SCHEMA.required.push('also');

  const EACH_SCHEMA = { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { n: { type: 'INTEGER' }, kind: { type: 'STRING', enum: ['main', 'new', 'cites', 'other'] }, says: { type: 'STRING' }, quote: { type: 'STRING' } }, required: ['n', 'kind', 'says', 'quote'], propertyOrdering: ['n', 'kind', 'says', 'quote'] } } }, required: ['items'] };
  const MERGE_SCHEMA = { type: 'OBJECT', properties: { groups: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' }, items: { type: 'ARRAY', items: { type: 'INTEGER' } } }, required: ['title', 'items'] } }, drop: { type: 'ARRAY', items: { type: 'INTEGER' } } }, required: ['groups', 'drop'] };

  const REPLY_PLAN = `
הודעת המשתמש היא תגובה לתשובה האחרונה שלך, חלק משיחה עליה. הבן אותה לפי השיחה: "זה", "שם", "מה שאמרת" מתייחסים למה שנאמר.
המקורות הקודמים יימסרו ממילא. החזר refs ו-searches רק למה שחסר כדי להשיב לו: מקום שהוא מפנה אליו, או עניין חדש שהעלה. בחיפוש כתוב את הנושא במפורש, לפי השיחה.
אם הוא רק מבקש הסבר, קיצור או הבהרה של מה שכבר הובא, החזר previous אמת ורשימות ריקות.`;
  const REPLY_RULES = `זו שיחה: המשתמש מגיב לתשובה האחרונה שלך, והודעתו מופיעה כ"השאלה".
השב ישירות לדבריו, כמו חברותא. אל תחזור על התשובה הקודמת, אלא אם ביקש.
אם הוא מקשה, חולק או מפנה למקור, בדוק את דבריו מול לשון המקורות. אם הוא צודק, אמור זאת ותקן את מה שכתבת. אם לא, הראה מהמקורות מדוע.
גם כאן כל טענה נשענת על מקור מהרשימה.`;

  const PIECE = { type: 'OBJECT', properties: { text: { type: 'STRING' }, sources: { type: 'ARRAY', items: { type: 'INTEGER' } } }, required: ['text', 'sources'] };
  const READ_SCHEMA = { type: 'OBJECT', properties: { head: { type: 'STRING' }, before: { type: 'STRING' }, text: { type: 'STRING' }, after: { type: 'STRING' }, unclear: { type: 'STRING' } }, required: ['head', 'before', 'text', 'after', 'unclear'], propertyOrdering: ['head', 'before', 'text', 'after', 'unclear'] };
  const FOLLOW_SCHEMA = { type: 'OBJECT', properties: { search: { type: 'BOOLEAN' }, paragraphs: { type: 'ARRAY', items: PIECE } }, required: ['search', 'paragraphs'], propertyOrdering: ['search', 'paragraphs'] };
  const SIFT_SCHEMA = { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { n: { type: 'INTEGER' }, kind: { type: 'STRING', enum: ['on', 'cites', 'no'] }, say: { type: 'STRING' } }, required: ['n', 'kind'], propertyOrdering: ['n', 'kind', 'say'] } } }, required: ['items'] };
  const EXPLAIN_SCHEMA = { type: 'OBJECT', properties: {
    who: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, is: { type: 'STRING' } }, required: ['name', 'is'] } },
    gist: { type: 'STRING' }, background: { type: 'ARRAY', items: PIECE },
    steps: { type: 'ARRAY', items: { type: 'OBJECT', properties: { n: { type: 'INTEGER' }, text: { type: 'STRING' }, sources: { type: 'ARRAY', items: { type: 'INTEGER' } } }, required: ['n', 'text', 'sources'], propertyOrdering: ['n', 'text', 'sources'] } },
    move: { type: 'STRING' }, result: { type: 'STRING' },
    words: { type: 'ARRAY', items: { type: 'OBJECT', properties: { word: { type: 'STRING' }, means: { type: 'STRING' } }, required: ['word', 'means'] } },
    unsure: { type: 'STRING' },
  }, required: ['who', 'gist', 'background', 'steps', 'move', 'result', 'words', 'unsure'], propertyOrdering: ['who', 'background', 'steps', 'move', 'result', 'gist', 'words', 'unsure'] };

  function createBot(call) {
    // אוצריא מגבילה את קצב הבקשות של תוסף. בלי המתנה, קטעים היו נעלמים בלי הודעה.
    async function rpc(method, payload) {
      for (let attempt = 0; ; attempt++) {
        let e;
        try {
          const res = await call(method, payload || {});
          if (res && res.success) return res.data;
          e = (res && res.error) || {};
        } catch (x) { e = x.error || x; }
        if (attempt < 8 && /rate_limited/.test(String(e.code) + String(e.message))) { await sleep(250 + attempt * 100); continue; }
        throw new BotError(e.message || method, e.code || 'unknown');
      }
    }

    async function http(url, key, options, signal) {
      let status = 0, body = '';
      try {
        const stream = call('network.fetchStream', Object.assign({
          url, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, timeoutMs: 120000,
        }, options));
        for await (const chunk of stream) {
          if (signal && signal.aborted) throw new BotError('הפעולה נעצרה', 'aborted');
          if (chunk.type === 'response') status = chunk.status;
          else if (chunk.type === 'data') body += chunk.body;
        }
      } catch (e) {
        if (e.code === 'aborted') throw e;
        const c = String(e.code || (e.error && e.error.code) || '') + ' ' + String(e.message || '');
        if (/permission_denied/.test(c)) throw new BotError('לתוסף אין הרשאת אינטרנט. אשר אותה בהרשאות התוסף.', 'permission');
        if (/forbidden/.test(c)) throw new BotError('אוצריא חוסמת את הגישה לגמיני. התוסף פועל רק בגרסה הפרטית, או אחרי אישור המפתחים.', 'blocked');
        if (/timeout/.test(c)) throw new BotError('גמיני לא ענה בזמן. נסה שוב.', 'timeout');
        throw new BotError('אין חיבור לגמיני. בדוק את האינטרנט ואת סינון הרשת.', 'network');
      }
      return { status, body };
    }

    function httpError(status, body) {
      let detail = '';
      try { detail = JSON.parse(body).error.message || ''; } catch (_) { /* גוף שאינו מובנה */ }
      if (status === 400 && /api key/i.test(detail) || status === 401 || status === 403) {
        return new BotError('מפתח הגישה לא תקין או שאין לו הרשאה. בדוק אותו בהגדרות.', 'key');
      }
      if (status === 404) return new BotError('המודל שנבחר אינו זמין. בחר מודל אחר בהגדרות.', 'model');
      if (status === 429) {
        const e = new BotError('נגמרה מכסת השימוש במודל הזה. נסה שוב מאוחר יותר, או בחר בהגדרות את המצב החינמי האוטומטי.', 'quota');
        e.daily = /PerDay/i.test(body);
        return e;
      }
      if (status >= 500) return new BotError('השירות של גמיני עמוס כרגע. נסה שוב בעוד רגע.', 'server');
      return new BotError('גמיני החזיר תשובה לא צפויה (' + status + ').', 'http');
    }

    const resting = new Map(); // מודל שהמכסה שלו נגמרה, ועד מתי לא לנסות אותו

    async function generate(cfg, system, contents, schema, signal, job) {
      if (cfg.model !== AUTO) return generateWith(cfg.model || DEFAULT_MODEL, cfg, system, contents, schema, signal, job);
      const order = freeOrder(cfg.models, (job === 'part' || job === 'read') && cfg.fast ? 'plan' : job); // בחינם החלקים נקראים במודל המהיר, שהמכסה שלו גדולה
      const until = cfg.fast && (job === 'explain' || job === 'follow') ? Date.now() + (job === 'follow' ? 35000 : 80000) : 0; // בחינם: המודלים החזקים מקבלים יחד 80 שניות, ואז עוברים למהיר
      let last = null, slow = 0;
      const queue = order.filter((m) => !(resting.get(m) > Date.now()));
      while (queue.length) {
        if (until && until - Date.now() < 15000) queue.sort((a, b) => (rankModel(b) === 2) - (rankModel(a) === 2));
        const model = queue.shift(), strong = until && rankModel(model) !== 2;
        try { return await generateWith(model, cfg, system, contents, schema, signal, job, strong ? Math.max(15000, until - Date.now()) : 0); } catch (e) {
          if (['aborted', 'key', 'network', 'permission', 'blocked'].includes(e.code)) throw e;
          if (e.code === 'quota') resting.set(model, Date.now() + (e.daily ? 3600000 : 60000));
          if (e.code === 'model') resting.set(model, Date.now() + 86400000);
          if (e.code === 'server' && strong) resting.set(model, Date.now() + 300000);
          if (e.code === 'timeout') { // מודל תקוע: עוברים למודל הקל והמהיר, ולא ממתינים לכל הרשימה
            resting.set(model, Date.now() + 600000);
            if (++slow >= 3) throw e;
            queue.sort((a, b) => (rankModel(b) === 2) - (rankModel(a) === 2));
          }
          last = e;
        }
      }
      if (last && last.code !== 'quota' && last.code !== 'model') throw last;
      throw new BotError('המכסה החינמית של כל המודלים נגמרה כרגע. נסה שוב בעוד דקה. אם זה חוזר, המכסה היומית תתחדש מחר בבוקר.', 'quota');
    }

    async function generateWith(model, cfg, system, contents, schema, signal, job, most = 0) {
      const request = (thinking) => ({
        method: 'POST', timeoutMs: most ? most : job === 'plan' ? 40000 : job === 'read' ? 60000 : job === 'part' || job === 'explain' ? 110000 : 75000,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: Object.assign({ responseMimeType: 'application/json', responseSchema: schema }, thinking ? { thinkingConfig: { thinkingLevel: thinking } } : {}),
        }),
      });
      let options = request(/^gemini-[3-9]/.test(model) ? (job === 'explain' ? 'high' : job === 'read' || job === 'follow' ? 'medium' : 'low') : '');
      const url = API + '/' + encodeURIComponent(model) + ':generateContent';
      let res = await http(url, cfg.key, options, signal);
      if (res.status === 400 && /thinking/i.test(res.body)) { options = request(''); res = await http(url, cfg.key, options, signal); }
      if (res.status >= 500 && !most) { await sleep(1500); res = await http(url, cfg.key, options, signal); }
      if (res.status !== 200) throw httpError(res.status, res.body);
      let text = '';
      try {
        const cand = JSON.parse(res.body).candidates[0];
        text = cand.content.parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
        const value = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''));
        value.model = model;
        return value;
      } catch (_) {
        throw new BotError('גמיני החזיר תשובה חלקית או ריקה. נסה שוב או נסח אחרת.', 'format');
      }
    }

    async function listModels(key) {
      const res = await http(API + '?pageSize=1000', key, { method: 'GET' });
      if (res.status !== 200) throw httpError(res.status, res.body);
      return (JSON.parse(res.body).models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map((m) => m.name.replace(/^models\//, ''))
        .filter((n) => /^(gemini|gemma)-/.test(n) && !/(image|tts|live|audio|embedding|computer|robotics)/.test(n))
        .sort().reverse();
    }

    // מנקה את מה שהמודל החזיר: מילה בודדת בכל איבר, בלי כפילויות.
    function cleanGroups(groups) {
      const out = [];
      for (const g of groups || []) {
        const terms = (g.words || []).map(cleanQuery).filter(Boolean);
        if (!terms.length) continue;
        const single = [...new Set(terms.filter((t) => !t.includes(' ')))];
        if (single.length) out.push({ words: single.slice(0, MAX_ALTERNATIVES), optional: !!g.optional });
        else terms[0].split(' ').filter((w) => w.length > 1).forEach((w) => out.push({ words: [w], optional: !!g.optional }));
      }
      if (out.length && out.every((g) => g.optional)) out[0].optional = false;
      const required = out.filter((g) => !g.optional).slice(0, MAX_WORDS);
      return required.concat(out.filter((g) => g.optional).slice(0, MAX_WORDS - required.length));
    }

    const showGroups = (groups) => groups.map((g) => (g.optional ? 'רשות: ' : '') + g.words.join(' / ')).join(' · ');

    async function runSearch(groups, eras, extra) {
      const args = Object.assign({
        query: groups.map((g) => g.words[0]).join(' '), mode: 'advanced', limit: 40, order: 'relevance',
        options: { 'קידומות דקדוקיות': true, 'סיומות דקדוקיות': true, 'כתיב מלא/חסר': true },
      }, extra);
      if (groups.length > 1) args.proximityScope = 'sameParagraph';
      if (eras && eras.length) args.eras = eras;
      const alternatives = {};
      groups.forEach((g, i) => { if (g.words.length > 1) alternatives[i] = g.words.slice(1); });
      if (Object.keys(alternatives).length) args.alternativeWords = alternatives;
      for (let attempt = 0; ; attempt++) {
        const hits = [];
        let total = null;
        try {
          for await (const chunk of call('search.query', args)) {
            hits.push(...(chunk.results || []));
            if (chunk.total != null) total = chunk.total;
          }
          return { hits, total: total == null ? hits.length : total };
        } catch (e) {
          const c = String(e.code || (e.error && e.error.code) || '') + ' ' + String(e.message || '');
          if (attempt < 5 && /rate_limited/.test(c)) { await sleep(400); continue; }
          // אם המנוע מפצל מילה אחרת מהצפוי, מחפשים בלי החלופות.
          if (/invalid_params/.test(c) && args.alternativeWords) { delete args.alternativeWords; continue; }
          throw e;
        }
      }
    }

    async function search(plan, eras) {
      const required = plan.groups.filter((g) => !g.optional);
      const lists = [];
      if (required.length < plan.groups.length) lists.push((await runSearch(plan.groups, eras)).hits);
      const main = await runSearch(required, eras);
      let total = main.total, loose = false;
      lists.push(main.hits);
      if (!main.hits.length && required.length > 2) {
        const wide = await runSearch(required, eras, { wordMatchMode: 'mostWords' });
        lists.push(wide.hits); total = wide.total; loose = true;
      }
      return { lists, total, loose };
    }

    const layerOf = (t) => (/^רש["״]י/.test(t) ? 'רש"י' : /^תוס/.test(t) ? 'תוס' : /^רשב["״]ם/.test(t) ? 'רשב"ם' : '');

    async function resolve(ref) {
      const clean = String(ref || '').replace(/[״”“„]/g, '"').replace(/\s+/g, ' ').trim();
      if (clean.length < 2) return [];
      const layer = layerOf(clean);
      const spellings = [clean];
      if (layer && !/^\S+ על /.test(clean)) {
        spellings.unshift(clean.replace(/^\S+ /, (layer === 'תוס' ? 'תוספות' : layer) + ' על '));
      }
      for (const text of spellings) {
        const data = await rpc('library.resolveRef', { ref: text, limit: 5 });
        // "תוספות על..." חייב להיפתר לתוספות, ולא לדף הגמרא עצמו.
        const h = (data || []).find((x) => !x.isPdf && layerOf(x.title || '') === layer);
        if (h) return [{ id: h.id, type: h.type || 'text', bookId: h.bookId, bookUid: h.bookUid, book: h.title,
          reference: h.reference, index: h.index, text: '', page: !/ד"ה/.test(text) }];
      }
      return [];
    }

    async function readLine(hit, index) {
      if (index < 0) return '';
      const args = { bookId: hit.bookId, sectionIndex: index, layer: 'rendered' };
      const uid = hit.bookUid || (hit.source === 'library' && hit.id != null ? 'id:' + hit.id : null);
      if (uid) args.bookUid = uid;
      try { return cleanText((await rpc('reader.getSectionTextMap', args)).renderedText); } catch (e) {
        if (e.code === 'error.forbidden') throw e;
        return '';
      }
    }

    async function readPage(hit, first) {
      let text = first;
      for (let from = hit.index + 1; from < hit.index + MAX_PAGE_LINES; from += 5) {
        const lines = await Promise.all([0, 1, 2, 3, 4].map((d) => readLine(hit, from + d)));
        for (const t of lines) {
          if (PAGE_HEADING.test(t)) return text; // תחילת העמוד הבא
          if (!t) continue;
          if (text.length + t.length > MAX_PAGE_CHARS) return text;
          text += '\n' + t;
        }
        if (!lines.some(Boolean)) return text;
      }
      return text;
    }

    async function expand(hit) {
      const own = cleanText(hit.text);
      let text = own;
      if (hit.type !== 'pdf' && hit.type !== 'external') { // גם קובצי וורד ודומיהם נקראים לפי שורות
        try {
          const main = (await readLine(hit, hit.index)) || own;
          if (hit.page) text = await readPage(hit, main);
          else {
            const [b, a] = await Promise.all([readLine(hit, hit.index - 1), readLine(hit, hit.index + 1)]);
            // השורה שנמצאה קודמת לכול; ההקשר נכנס רק אם נשאר מקום.
            text = main.slice(0, MAX_SOURCE_CHARS);
            if (a && text.length + a.length < MAX_SOURCE_CHARS) text += '\n' + a;
            if (b && text.length + b.length < MAX_SOURCE_CHARS) text = b + '\n' + text;
          }
        } catch (_) { return null; }
      }
      return text ? Object.assign({}, hit, { text }) : null;
    }

    async function collect(plan, eras, known, limit, signal, onStep, steps) {
      const stopped = () => { if (signal && signal.aborted) throw new BotError('הפעולה נעצרה', 'aborted'); };
      const key = (h) => (h.bookUid || h.bookId) + '|' + h.index;
      const seen = new Set(known.map(key));
      const direct = [], scores = new Map();
      let failed = 0, lastError = null, done = 0;
      const jobs = plan.refs.map((ref) => async () => {
        const step = { kind: 'ref', label: ref, found: false };
        steps.push(step);
        for (const h of await resolve(ref)) {
          step.found = true;
          if (!seen.has(key(h))) { seen.add(key(h)); direct.push(h); }
        }
      }).concat(plan.searches.map((q) => async () => {
        const step = { kind: 'search', label: q.label || q.groups[0].words[0], words: showGroups(q.groups), total: 0 };
        steps.push(step);
        const res = await search(q, eras);
        step.total = res.total; step.loose = res.loose;
        for (const list of res.lists) list.forEach((h, rank) => {
          if (h.error || h.textStatus === 'unavailable') return; // ספר שהמו"ל הגביל אינו נשלח
          const cur = scores.get(key(h)) || { hit: h, score: 0 };
          cur.score += 1 / (10 + rank); // קטע שעלה בכמה חיפושים מתקדם
          scores.set(key(h), cur);
        });
      }));
      for (let i = 0; i < jobs.length; i += 3) {
        stopped();
        await Promise.all(jobs.slice(i, i + 3).map((j) => j().catch((e) => { failed++; lastError = e; })));
        done = Math.min(jobs.length, i + 3);
        onStep('מחפש בספרים (' + done + ' מתוך ' + jobs.length + ')');
      }
      if (failed === jobs.length && failed) {
        throw new BotError('החיפוש באוצריא נכשל. ודא שאינדקס החיפוש מוכן. (' + (lastError.message || '') + ')', 'search');
      }
      const perBook = new Map(), picked = direct.slice(0, limit), maxPerBook = Math.max(4, Math.ceil(limit / 5));
      for (const { hit } of [...scores.values()].sort((a, b) => b.score - a.score)) {
        if (picked.length >= limit) break;
        const n = perBook.get(hit.bookId) || 0;
        if (n >= maxPerBook || seen.has(key(hit))) continue;
        perBook.set(hit.bookId, n + 1);
        picked.push(hit);
      }
      const out = [];
      for (let i = 0; i < picked.length; i += 4) {
        stopped();
        onStep('קורא את המקורות (' + i + ' מתוך ' + picked.length + ')');
        out.push(...await Promise.all(picked.slice(i, i + 4).map(expand)));
      }
      return out.filter(Boolean);
    }

    // המודל המהיר מכניס לפעמים אות ערבית במקום עברית, או קוטע משפט באמצע ראשי תיבות
    const ARABIC = { ا: 'א', أ: 'א', ب: 'ב', ج: 'ג', د: 'ד', ه: 'ה', و: 'ו', ز: 'ז', ح: 'ח', ط: 'ט', ي: 'י', ك: 'כ', ل: 'ל', م: 'מ', ن: 'נ', س: 'ס', ع: 'ע', ف: 'פ', ص: 'צ', ق: 'ק', ر: 'ר', ش: 'ש', ت: 'ת' };
    const tidy = (t) => String(t || '').replace(/[\u0621-\u064A]/g, (c) => ARABIC[c] || '').trim();
    const whole = (t) => { t = tidy(t); if (!t || /[.!?:״"')\]]$/.test(t)) return t; const at = Math.max(t.lastIndexOf('. '), t.lastIndexOf('? ')); return at > 0 ? t.slice(0, at + 1) : ''; };

    function verify(answer, sources) {
      const paragraphs = [];
      let removed = 0;
      for (const p of answer.paragraphs || []) {
        const quotes = [];
        for (const q of p.quotes || []) {
          const claimed = sources[q.source - 1];
          // לפעמים המודל מצטט נכון אך טועה במספר המקור.
          const n = claimed && quoteAppears(q.text, claimed.text) ? q.source
            : sources.findIndex((s) => quoteAppears(q.text, s.text)) + 1;
          if (n) quotes.push({ source: n, text: q.text.trim() }); else removed++;
        }
        const ids = [...new Set([...(p.sources || []).filter((n) => sources[n - 1]), ...quotes.map((q) => q.source)])];
        if (!ids.length) { removed++; continue; } // אין טענה בלי מקור
        paragraphs.push(Object.assign({ text: p.title || p.part ? whole(p.text) : String(p.text || '').trim(), sources: ids, quotes }, p.title ? { title: tidy(p.title).slice(0, 90) } : {}));
      }
      return { paragraphs, removed };
    }

    const cleanPlan = (refs, searches, eras, wide) => ({
      // מראי מקום אינם מסוננים לפי תקופה, ולכן אינם בשימוש כשנבחרה תקופה.
      refs: eras.length ? [] : [...new Set(refs || [])].slice(0, wide ? 14 : 10),
      searches: (searches || []).map((q) => ({ label: q.label, groups: cleanGroups(q.groups) })).filter((q) => q.groups.length).slice(0, wide ? 10 : 5),
    });

    async function ask(cfg, question, history, opts) {
      const { signal, eras = [], onStep = () => {}, reply = false, gather = null, more = null } = opts || {};
      const limit = DEPTHS.includes(cfg.depth) ? cfg.depth : DEFAULT_DEPTH;
      const steps = [];
      const recent = (history || []).slice(reply ? -6 : -3);
      const past = recent.flatMap((h) => [
        { role: 'user', parts: [{ text: h.question }] },
        { role: 'model', parts: [{ text: (h.paragraphs.map((p) => p.text || p.quotes.map((q) => q.text).join(' ')).join('\n') || 'לא נמצאו מקורות.')
          + (h.sources.length ? '\n(המקורות שהובאו: ' + h.sources.map((s) => s.title).join('; ') + ')' : '') }] },
      ]);
      onStep('מתכנן את החיפוש');
      const raw = await generate(cfg, PLAN_PROMPT + (gather ? '\n\n' + WIDE_PLAN : '') + (reply ? '\n' + REPLY_PLAN : ''), [...past, { role: 'user', parts: [{ text: question + (more ? '\n\nכבר נעשו החיפושים האלה, והמשתמש מבקש עוד חומר. תכנן חיפושים אחרים: זוויות אחרות, לשונות אחרות וספרים אחרים.\n' + more.did.join('; ') : '') }] }], gather && !reply ? Object.assign({}, PLAN_SCHEMA, { properties: Object.assign({}, PLAN_SCHEMA.properties, { searches: Object.assign({}, PLAN_SCHEMA.properties.searches, { minItems: 8 }) }) }) : PLAN_SCHEMA, signal, 'plan');
      const plan = cleanPlan(raw.refs, raw.searches, eras, !!gather);
      const bring = async (p, have) => {
        if (!gather) return collect(p, eras, have, limit, signal, onStep, steps);
        const got = await gather(p, have, onStep, signal, reply); steps.push(...got.steps); return got.sources;
      };
      let sources = [], answer = { found: false, paragraphs: [] };
      const extra = [LENGTHS[cfg.length] || LENGTHS.medium];
      const quotesOnly = cfg.style === 'quotes' && !reply; // בשיחה חייבים גם ניסוח
      if (reply) extra.push(REPLY_RULES);
      if (quotesOnly) extra.push(QUOTES_RULES);
      if (String(cfg.instructions || '').trim()) {
        extra.push('הנחיות המשתמש לסגנון ולדגשים. הן אינן מבטלות את כללים 1 עד 6:\n' + String(cfg.instructions).trim().slice(0, 1500));
      }
      if (gather && !reply) extra.splice(0, extra.length, WIDE_RULES);
      if (more) extra.push(MORE_RULES + '\n' + more.said);
      const marks = (t) => (gather ? t.replace(/([א-ת])"(?=[א-ת])/g, '$1״') : t); // מרכאות בתוך מילה גורמות למודל לקטוע את התשובה
      const write = (list, job, note) => {
        const block = marks(list.map((s, i) => '[' + (i + 1) + '] ' + (s.area ? s.area + ': ' : '') + (s.reference || s.book) + '\n' + s.text).join('\n\n'));
        const did = steps.map((s) => s.label + (s.words ? ' (' + s.words + ')' : '')).join('; ');
        return generate(cfg, ANSWER_PROMPT + '\n\n' + extra.join('\n') + (note ? '\n' + note : ''),
          [...past, { role: 'user', parts: [{ text: 'השאלה: ' + marks(question) + '\n\nחיפושים שכבר נעשו: ' + (did || 'אין') + '\n\nהמקורות:\n' + (block || 'לא נמצא אף קטע.') }] }],
          gather ? WIDE_SCHEMA : ANSWER_SCHEMA, signal, job);
      };
      // הרבה מקורות: כל מקור נקרא לבדו ונשאל מה הוא אומר על השאלה, ואחר כך הדברים מסודרים לפי רעיונות
      const readAll = async () => {
        const all = new Map(); let done = 0, last = null, model = '';
        // המודל מדלג לפעמים על קטעים, או שחלק מן הבקשות נכשל. מה שלא נענה נשאל שוב, בחלקים קטנים יותר
        const round = async (list, size) => {
          const n = Math.ceil(list.length / size), per = Math.ceil(list.length / n), parts = Array.from({ length: n }, (_, k) => list.slice(k * per, (k + 1) * per));
          await Promise.all(parts.map(async (part) => {
            const text = 'השאלה: ' + marks(question) + '\n\nהקטעים (' + part.length + '):\n' + marks(part.map((k, i) => '[' + (i + 1) + '] ' + (sources[k].reference || sources[k].book) + '\n' + sources[k].text).join('\n\n'));
            try {
              const a = await generate(cfg, EACH_RULES + (more ? '\n' + MORE_RULES + '\n' + more.said : ''), [{ role: 'user', parts: [{ text }] }], EACH_SCHEMA, signal, 'part'); model = model || a.model;
              for (const x of a.items || []) { const k = part[x.n - 1]; if (k != null && !all.has(k)) { all.set(k, Object.assign(x, { n: k + 1 })); done++; } }
            } catch (e) { if (['aborted', 'key'].includes(e.code)) throw e; last = e; }
            onStep('קורא את המקורות אחד אחד (' + done + ' מתוך ' + sources.length + ')');
          }));
        };
        await round(sources.map((_, i) => i), 20);
        const left1 = sources.map((_, i) => i).filter((i) => !all.has(i)); if (left1.length) await round(left1, 10);
        if (!all.size) throw last;
        const items = [...all.values()], count = (k) => items.filter((x) => x.kind === k).length;
        steps.push({ kind: 'read', label: 'נקראו ' + items.length + ' מתוך ' + sources.length + (left1.length ? ' (' + left1.length + ' בסיבוב שני)' : '') + ': עונים ' + (count('main') + count('new')) + ', מביאים ' + count('cites') + ', נושא אחר ' + count('other') });
        const hebrew = (t) => (t.match(/[א-ת]/g) || []).length > (t.match(/[a-z]/gi) || []).length * 2;
        let told = items.filter((x) => (x.kind === 'main' || x.kind === 'new') && hebrew(whole(x.says))).sort((a, b) => (a.kind !== 'main') - (b.kind !== 'main') || a.n - b.n);
        // משפט שנדבקו בו אותיות לועזיות נחתך לפני המקום הפגום
        for (const x of told) x.says = whole(x.says).replace(/(^|[^א-ת])([ובלמשכ]?)יהוה(?![א-ת])/g, '$1$2ה׳').split(/(?<=[.?!])\s+/).map((t) => { const at = t.search(/[א-ת]*(?![\u0590-\u05ff\ufb1d-\ufb4f])\p{L}/u); if (at < 0) return t; const c = t.lastIndexOf(',', at); return c > 25 ? t.slice(0, c) + '.' : ''; }).map((t, i, l) => (i === 1 && !l[0] ? (sources[x.n - 1].reference || '').split(',')[0] + ': ' + t : t)).filter(Boolean).join(' ');
        told = told.filter((x) => x.says);
        // מקורות שרק חוזרים על לשון המאמר מצטרפים לפסקה אחת, וכל השאר מקבלים פסקה משלהם
        const words = (t) => normalize(t).split(/[^א-ת]+/).filter((w) => w.length > 2), same = [], base = told[0] && told[0].kind === 'main' ? new Set(words(told[0].says)) : null;
        const plainWord = /^(ו?מביא(ה|ים|ות)?|מובא(ת|ים)?|ב?ספר|ב?שם|מאמר|דברי|את|ולכן|לפיכך|ולפיכך|שאמר|אומר(ים)?|האומר|משנת|מסכת|במסכת|המלמדת|פסוק|הפסוק|סוף|רבי|פי|הוא|כי)$/;
        if (base) told = told.filter((x, i) => { if (!i) return true; const name = new Set(words(sources[x.n - 1].reference || '')), w = words(x.says), extra = w.filter((y) => !base.has(y) && !name.has(y) && !name.has(y.slice(1)) && !base.has(y.slice(1)) && !plainWord.test(y)); if (extra.length > 2) return true; same.push(x.n); return false; });
        const also = items.filter((x) => x.kind === 'cites').map((x) => x.n), one = (x, title) => Object.assign({ part: true, text: x.says, sources: [x.n], quotes: x.quote ? [{ source: x.n, text: x.quote }] : [] }, title ? { title } : {});
        let paragraphs = null;
        if (told.length > 2) try {
          onStep('מסדר ' + told.length + ' מקורות לפי הטעמים');
          const r = await generate(cfg, MERGE_RULES, [{ role: 'user', parts: [{ text: 'השאלה: ' + marks(question) + '\n\n' + told.map((x, i) => '[' + (i + 1) + '] ' + marks(sources[x.n - 1].reference || '') + ': ' + whole(x.says)).join('\n') }] }], MERGE_SCHEMA, signal, 'plan');
          const drop = new Set((r.drop || []).length <= told.length * 0.1 ? r.drop : []), left = new Set(told.map((_, i) => i + 1).filter((i) => !drop.has(i))); paragraphs = [];
          for (const g of r.groups || []) { const ids = [...new Set(g.items || [])].filter((i) => left.has(i)); ids.forEach((i, k) => { left.delete(i); paragraphs.push(one(told[i - 1], k ? '' : g.title)); }); }
          [...left].forEach((i, k) => paragraphs.push(one(told[i - 1], k ? '' : 'עוד בעניין')));
          also.push(...[...drop].filter((i) => told[i - 1]).map((i) => told[i - 1].n));
        } catch (e) { if (e.code === 'aborted') throw e; paragraphs = null; }
        paragraphs = paragraphs || told.map((x) => one(x));
        if (same.length) { const p = paragraphs.find((x) => x.sources[0] === told[0].n); if (p) { p.sources.push(...same); p.text += ' המאמר מובא גם ב־' + same.length + ' מקורות נוספים.'; } else also.push(...same); }
        return { found: paragraphs.length > 0, paragraphs, also, near: also.slice(0, 4), missing: [], moreRefs: [], moreSearches: [], model };
      };
      const respond = async () => {
        onStep(sources.length ? 'קורא ' + sources.length + ' מקורות וכותב תשובה' : 'מנסח חיפוש אחר');
        answer = gather && !reply && sources.length > 40 ? await readAll() : await write(sources, gather ? 'part' : 'answer');
        if (!sources.length) answer.found = false;
      };
      // שאלת המשך: קודם מנסים לענות מהמקורות שכבר נמצאו.
      const old = recent.length ? recent[recent.length - 1].sources : [];
      if (reply) {
        // בשיחה כל המקורות שכבר הובאו נשארים לפניו, ונוסף עליהם רק מה שחסר.
        const had = new Map();
        for (const t of recent.slice().reverse()) for (const s of [...t.sources, ...(t.near || [])]) {
          const id = s.bookId + '|' + s.index;
          if (!had.has(id)) had.set(id, Object.assign({}, s, { reference: s.title }));
        }
        sources = [...had.values()].slice(0, 40);
        if (sources.length) steps.push({ kind: 'previous', label: 'המקורות שכבר הובאו בשיחה' });
        if (plan.refs.length || plan.searches.length) sources = (await bring(plan, sources)).concat(sources);
        if (sources.length) await respond();
      } else if (raw.previous && old.length && !eras.length) {
        sources = old.map((s) => Object.assign({}, s, { reference: s.title }));
        steps.push({ kind: 'previous', label: 'המקורות מהתשובה הקודמת' });
        await respond();
      }
      if (!answer.found && !(reply && sources.length)) {
        sources = (await bring(plan, sources)).concat(sources);
        await respond(); // גם בלי מקורות: המודל מקבל הזדמנות לנסח חיפוש אחר
      }
      // שאלה בכמה חלקים: אם חלק נשאר בלי תשובה, מחפשים אותו במיוחד ועונים שוב על הכול.
      const lacking = () => (answer.found ? (answer.missing || []).map((m) => String(m).trim()).filter(Boolean).slice(0, 4) : []);
      const open1 = lacking();
      if (!(more || (gather && answer.found)) && (!answer.found || open1.length)) { // בחיפוש הרחב כל חלקי השאלה כבר חופשו
        const before = { answer, sources };
        const next = cleanPlan(answer.moreRefs, answer.moreSearches, eras);
        if (open1.length && !next.refs.length && !next.searches.length) {
          next.searches = open1.map((m) => ({ label: m, groups: cleanGroups([{ words: [m], optional: false }]).slice(0, 3) })).filter((q) => q.groups.length);
        }
        // בלי הצעה מהמודל: אותם חיפושים, עם שתי קבוצות החובה הראשונות בלבד.
        if (!next.refs.length && !next.searches.length) {
          next.searches = plan.searches.filter((q) => q.groups.filter((g) => !g.optional).length > 2)
            .map((q) => ({ label: q.label, groups: q.groups.filter((g) => !g.optional).slice(0, 2) }));
        }
        if (next.refs.length || next.searches.length) {
          onStep(open1.length ? 'משלים: ' + open1.join(', ') : 'מנסה חיפוש נוסף');
          const found = await bring(next, sources);
          if (found.length) {
            sources = open1.length ? found.concat(sources) : found.concat(sources).slice(0, limit + 15);
            await respond();
            if (open1.length && (!answer.found || lacking().length > open1.length)) ({ answer, sources } = before);
          }
        }
      }
      const checked = answer.found ? verify(answer, sources) : { paragraphs: [], removed: 0 };
      if (quotesOnly) { // רק ציטוטים שאומתו מילה במילה
        checked.paragraphs = checked.paragraphs.filter((p) => p.quotes.length)
          .map((p) => ({ text: '', sources: [...new Set(p.quotes.map((q) => q.source))], quotes: p.quotes }));
      }
      const view = (s) => ({ id: s.id, type: s.type, bookId: s.bookId, bookUid: s.bookUid, index: s.index, title: s.reference || s.book, text: s.text, ...(s.area ? { area: s.area } : {}) });
      const used = [...new Set(checked.paragraphs.flatMap((p) => p.sources))];
      const renumber = new Map(used.map((n, i) => [n, i + 1]));
      return {
        question,
        paragraphs: checked.paragraphs.map((p) => ({
          ...(p.title ? { title: p.title } : {}),
          text: p.text, sources: p.sources.map((n) => renumber.get(n)),
          quotes: p.quotes.map((q) => ({ source: renumber.get(q.source), text: q.text })),
        })),
        sources: used.map((n) => view(sources[n - 1])),
        near: checked.paragraphs.length ? [] : [...new Set(answer.near || [])].filter((n) => sources[n - 1]).slice(0, 4).map((n) => view(sources[n - 1])),
        ...(gather ? { also: [...new Set(answer.also || [])].filter((n) => sources[n - 1] && !used.includes(n)).map((n) => view(sources[n - 1])), seen: sources.map((s) => s.bookId + '|' + s.index) } : {}),
        missing: checked.paragraphs.length ? lacking() : [],
        removed: checked.removed, scanned: sources.length, steps, model: answer.model || '',
      };
    }

    // חלוקת הקטע לחלקים: בסוף משפט, ובמשפט ארוך לפני מילה שפותחת עניין חדש
    const TURN = /^(אבל|אלא|ועיין|ואין|ואי|ואם|ולכן|וא"כ|ואפשר|ונראה|ונ"ל|ולענ"ד|ולפי|ולפ"ז|ולמה|ומה|ומעשה|ובזה|ובט"ז|וכתב|וכתבו|והנה|והא|והרי|וה"ה|וי"ל|וק"ל|דהא|דהרי|דכיון|דהתם|דכתיב|כיון|ומיהו|ועוד|ותירץ|ותי'|וקשה|והקשה|וא"ת|לפיכך|משום|מיהו|הלכך)$/;
    function pieces(text) {
      const out = [];
      for (const part of String(text).split(/(?<=[.:?!])\s+/)) {
        const w = part.split(/\s+/).filter(Boolean); let from = 0;
        while (w.length - from > 26) { let at = -1; for (let i = from + 8; i <= from + 26 && i < w.length - 4; i++) if (TURN.test(w[i].replace(/[״“”]/g, '"').replace(/[׳’]/g, "'").replace(/[,;]$/, ''))) at = i; if (at < 0) { if (w.length - from <= 34) break; at = from + 20; while (/^(ז["״]ל|ו?כו|שם|ע["״]ש|עיין)/.test(w[at] || '')) at++; while (/^(ו?לא|אין|אם|על|של|כל|אל|את|מה|מן|כמו|או|ד?לא|יש)$/.test(w[at - 1])) at--; } out.push(w.slice(from, at).join(' ')); from = at; }
        const rest = w.slice(from).join(' '); if (out.length && w.length < 4) out[out.length - 1] += ' ' + rest; else if (rest) out.push(rest);
      }
      return out;
    }

    // שאלת המשך על הסבר של קטע: עונים מתוך מה שכבר נקרא. null: השאלה דורשת חיפוש חדש
    async function follow(cfg, question, history, signal, onStep = () => {}) {
      const first = history.map((h) => !!h.explain).lastIndexOf(true); if (first < 0) return null; const base = history[first], sources = [...base.sources, ...(base.also || [])].slice(0, 30);
      onStep('קורא שוב את הקטע ואת מה שנאמר עליו');
      const told = (h) => h.paragraphs.map((p) => (p.title ? p.title + ': ' : '') + (p.text || p.quotes.map((q) => q.text).join(' ')) + (p.words || []).map((w) => w[0] + ': ' + w[1]).join('; ')).join('\n'), marks = (t) => String(t || '').replace(/([א-ת])"(?=[א-ת])/g, '$1״');
      const text = 'הקטע:\n' + (base.passage || base.question) + (base.by ? '\nהמחבר: ' + base.by : '') + '\n\nההסבר שניתן:\n' + told(base) + history.slice(first + 1).map((h) => '\n\nשאלה: ' + h.question + '\nתשובה: ' + told(h)).join('') + '\n\nהמקורות:\n' + sources.map((s, i) => '[' + (i + 1) + '] ' + (s.title || '') + '\n' + String(s.text || '').slice(0, 3000)).join('\n\n') + '\n\nהשאלה עכשיו: ' + question;
      const a = await generate(cfg, FOLLOW_RULES, [{ role: 'user', parts: [{ text: marks(text) }] }], FOLLOW_SCHEMA, signal, 'follow'); const list = (a.paragraphs || []).filter((p) => p.text);
      if (a.search || !list.length) return null;
      const used = [...new Set(list.flatMap((p) => p.sources || []))].filter((n) => sources[n - 1]), at = new Map(used.map((n, i) => [n, i + 1]));
      return { paragraphs: list.map((p) => ({ text: tidy(p.text).replace(/\s*\((?:ראה )?מקורו?ת? [\d, ו-]+\)/g, ''), sources: [...new Set(p.sources || [])].filter((n) => at.has(n)).map((n) => at.get(n)), quotes: [] })), sources: used.map((n) => sources[n - 1]), near: [], missing: [], scanned: 0, steps: [], model: a.model };
    }

    // קטע מתוך סריקה: הטקסט שבקובץ משובש, ולכן קוראים את הדף עצמו
    async function read(cfg, { text, where, images }, signal) {
      const parts = [{ text: (where ? 'הספר: ' + where + '\n' : '') + (text ? 'ההעתקה של הקטע:\n' + text : 'אין העתקה. העתק את הקטע שבתמונה הראשונה.') }];
      for (const data of images || []) parts.push({ inlineData: { mimeType: 'image/jpeg', data } });
      const r = await generate(cfg, READ_RULES, [{ role: 'user', parts }], READ_SCHEMA, signal, 'read'), one = (t) => String(t || '').replace(/\s+/g, ' ').trim();
      return { head: one(r.head), before: one(r.before), text: one(r.text), after: one(r.after), unclear: one(r.unclear) };
    }

    // אילו מהספרים שנמצאו באמת עוסקים בקטע
    async function sift(cfg, { text, where, items }, signal) {
      const marks = (t) => String(t || '').replace(/([א-ת])"(?=[א-ת])/g, '$1״');
      const r = await generate(cfg, SIFT_RULES, [{ role: 'user', parts: [{ text: marks('הקטע' + (where ? ' (' + where + ')' : '') + ':\n' + text + '\n\nהמקומות:\n' + items.map((x, i) => '[' + (i + 1) + '] ' + x.at + '\n' + x.text).join('\n\n')) }] }], SIFT_SCHEMA, signal, 'part');
      const out = items.map(() => null); for (const x of r.items || []) if (items[x.n - 1] && ['on', 'cites', 'no'].includes(x.kind)) out[x.n - 1] = { kind: x.kind, say: x.kind === 'no' ? '' : tidy(x.say || '').slice(0, 220) };
      return out;
    }

    // הסבר של קטע אחד. material מביא את הקטע בהקשרו, ואת מה שהמחבר עומד עליו
    async function explain(cfg, passage, { material, onStep = () => {}, signal }) {
      const marks = (t) => String(t || '').replace(/([א-ת])"(?=[א-ת])/g, '$1״'), say = (t) => tidy(t).replace(/שיהכל/g, 'שיוכל').replace(/(^|[^א-ת])([ובלמשכ]?)יהוה(?![א-ת])/g, '$1$2ה׳');
      onStep('קורא את הקטע');
      const raw = await generate(cfg, PLAN_PROMPT + '\n\n' + EXPLAIN_PLAN, [{ role: 'user', parts: [{ text: (passage.where ? 'המקום: ' + passage.where + '\n' : '') + 'הקטע:\n' + marks(passage.text) + (passage.context ? '\n\nמה שסביבו:\n' + marks(passage.context) : '') }] }], PLAN_SCHEMA, signal, 'plan').catch((e) => { if (['aborted', 'key', 'quota'].includes(e.code)) throw e; return {}; });
      const plan = cleanPlan(raw.refs, raw.searches, [], false); plan.searches = plan.searches.slice(0, 3);
      const { sources, steps } = await material(plan, onStep, signal);
      onStep('קרא ' + sources.length + ' מקורות, ומסביר את הקטע');
      const block = sources.map((s, i) => '[' + (i + 1) + '] ' + (s.area ? s.area + ': ' : '') + s.reference + '\n' + s.text).join('\n\n'), parts = pieces(passage.text);
      const text = marks('הקטע שצריך להסביר' + (passage.where ? ', ' + passage.where : '') + (passage.by ? ', מאת ' + passage.by : '') + ', ב-' + parts.length + ' חלקים:\n' + parts.map((t, i) => '(' + (i + 1) + ') ' + t).join('\n') + '\n\nהמקורות:\n' + block), turn = (t) => ({ role: 'user', parts: [{ text: t }] });
      const draft = await generate(cfg, EXPLAIN_RULES, [turn(text)], EXPLAIN_SCHEMA, signal, 'explain');
      onStep('בודק את ההסבר מול המקורות');
      const lost = parts.map((_, i) => i + 1).filter((n) => !(draft.steps || []).some((x) => x.n === n && x.text));
      let a = draft; try { const b = await generate(cfg, EXPLAIN_RULES + '\n\n' + EXPLAIN_CHECK, [turn(text + '\n\nהטיוטה:\n' + JSON.stringify(Object.assign({}, draft, { model: undefined })) + (lost.length ? '\n\nבטיוטה חסרים חלקים: ' + lost.join(', ') : ''))], EXPLAIN_SCHEMA, signal, 'explain'); if ((b.steps || []).length >= (draft.steps || []).length * 0.7 && b.gist) a = b; } catch (e) { if (e.code === 'aborted') throw e; }
      const told = new Map([...(draft.steps || []), ...(a.steps || [])].filter((x) => x.text).map((x) => [x.n, x]));
      const ids = (l) => [...new Set(l || [])].filter((n) => sources[n - 1]), out = [], add = (title, list) => list.filter((p) => p.text || p.quotes.length).forEach((p, i) => out.push(i ? p : Object.assign(p, { title })));
      const one = (text, src) => ({ text: say(text).replace(/\s*\((?:ראה )?מקורו?ת? [\d, ו-]+\)/g, ''), sources: ids(src), quotes: [] });
      const who = ((a.who || []).length ? a.who : draft.who || []).map((w) => [say(w.name), say(w.is)]).filter((w) => w[0] && w[1]); if (who.length) out.push({ title: 'מי מדבר', text: '', sources: [], quotes: [], words: who });
      add('בקצרה', [one(a.gist, [1])]);
      add('מה צריך לדעת קודם', (a.background || []).map((b) => one(b.text, b.sources)));
add('הקטע לפי הסדר', parts.map((t, i) => { const x = told.get(i + 1); return Object.assign(one(x ? x.text : '', x ? ids(x.sources).filter((n) => n !== 1) : []), { lead: true, quotes: [{ source: 1, text: t }] }); }));
      add('המהלך', [one(a.move)]); add('מה יוצא מזה', [one(a.result)]);
      if ((a.words || []).length) out.push({ title: 'מילים וראשי תיבות', text: '', sources: [], quotes: [], words: a.words.map((w) => [say(w.word), say(w.means)]).filter((w) => w[0] && w[1]) });
      add('מה לא ברור', [one(a.unsure)]); if (passage.note) out.push({ title: a.unsure ? '' : 'מה לא ברור', text: passage.note, sources: [], quotes: [] });
      if (!out.length) throw new BotError('לא התקבל הסבר. נסה שוב.', 'format');
      const used = [1, ...new Set(out.flatMap((p) => p.sources).filter((n) => n !== 1))], at = new Map(used.map((n, i) => [n, i + 1]));
      const view = (s) => ({ id: s.id, type: s.type, bookId: s.bookId, bookUid: s.bookUid, index: s.index, title: s.reference, text: s.text, area: s.area, ...(s.key ? { key: s.key } : {}) });
      for (const p of out) { p.sources = p.sources.map((n) => at.get(n)); }
      return { explain: true, paragraphs: out, sources: used.map((n) => view(sources[n - 1])), near: [], also: sources.map((s, i) => [s, i + 1]).filter(([, n]) => !at.has(n)).map(([s]) => view(s)), missing: [], scanned: sources.length, steps, model: a.model };
    }

    async function open(source, quote) {
      // בספר סרוק החיפוש סופר עמודים מ-0, ופתיחת הספר סופרת מ-1.
      const index = source.type === 'pdf' ? source.index + 1 : source.index;
      const args = { bookId: source.bookId, type: source.type, index, navigateToPositionIfReused: true };
      if (source.id != null) args.id = source.id;
      if (quote) args.markText = quote.split(/\.{3}|…/)[0].trim(); else args.markSection = true;
      if (!(await rpc('reader.openBook', args))) throw new BotError('הספר לא נמצא בספרייה.', 'book');
    }

    return { ask, explain, follow, read, sift, listModels, open };
  }

  root.OtzariaBot = { createBot, normalize, cleanQuery, quoteAppears, cleanText, BotError, DEFAULT_MODEL, AUTO, freeOrder, DEPTHS, DEFAULT_DEPTH };
})(window);
