// המפרשים שעל שורה אחת: מי דיבר עליה, באיזו קבוצה הוא, ומה הוא אומר
import { gunzipSync } from 'node:zlib';
import { library, line, packed, plain, where } from './library.js';
import { linkKinds } from './wide.js';
const list = (t) => t.split(',').map((x) => plain(x));
// הבסיסיים: פתוחים מעצמם. MAIN לפי סוג הספר, ON למפרשים של ספר שהוא עצמו פירוש
const MAIN = { 'תלמוד בבלי': list('רש"י,תוספות,רשב"ם'), 'תנך': list('תרגום אונקלוס,תרגום יונתן,רש"י'), 'משנה': list('ברטנורא,תוספות יום טוב'), 'תלמוד ירושלמי': list('פני משה,קרבן העדה'), 'שולחן ערוך': list('משנה ברורה,טורי זהב,ש"ך,שפתי כהן,מגן אברהם,חלקת מחוקק,בית שמואל,סמ"ע,רמ"א'), 'משנה תורה': list('השגות הראב"ד,מגיד משנה,כסף משנה,לחם משנה'), 'טור': list('בית יוסף,ב"ח,דרכי משה') };
const ON = list('מהרש"א,מהר"ם שיף,מהר"ם,שפתי חכמים,מזרחי,פרי מגדים,מחצית השקל,שער הציון');
// סדר הלימוד בתוך כל קבוצה. מי שאינו כאן בא אחריהם, לפי סדר הספרייה
export const ORDER = list('רש"י,רשב"ם,תוספות,רי"ף,רא"ש,פסקי הרא"ש,תוספות הרא"ש,רמב"ן,רשב"א,ריטב"א,ר"ן,מאירי,ר"י מיגאש,רבנו חננאל,יד רמ"ה,נמוקי יוסף,שיטה מקובצת,אבן עזרא,ספורנו,רד"ק,רבנו בחיי,אור החיים,כלי יקר,מהרש"א,מהר"ם שיף,מהר"ם,מהרש"ל,חכמת שלמה,פני יהושע,הפלאה,קצות החושן,רבי עקיבא איגר,חתם סופר,רש"ש,קרן אורה,שפת אמת,משנה ברורה,ביאור הלכה,מגן אברהם,טורי זהב,ש"ך,באר היטב,שערי תשובה,ביאור הגר"א,באר הגולה,מגיד משנה,כסף משנה,לחם משנה,מגדל עוז,בית יוסף,ב"ח,דרכי משה,פרישה,דרישה');
export const RISHON = new Set(list('שיטה מקובצת')), ACHARON = new Set(list('מעדני יום טוב,דברי חמודות,פלפולא חריפתא,קרבן נתנאל,תפארת שמואל,הגהות הב"ח,שלטי הגבורים'));
const GROUPS = ['על הדף', 'ראשונים', 'אחרונים', 'מפרשים', 'תרגומים', 'עוד'];
// "מהרש"א - חידושי הלכות על מסכת כתובות" ← מהרש"א, "רי"ף ברכות" ← רי"ף
export function short(title, base = '') {
  let t = title.replace(/ על .*$/, '').replace(/^(מהרש["״]א) - .*$/, '$1').replace(/^חידושי (?=\S+["״]\S+$|רבי )/, '').trim();
  for (const x of [base, base.split(', ').at(-1), base.split(' ').at(-1)]) if (x && t.endsWith(` ${x}`)) { t = t.slice(0, -x.length - 1).trim(); break; } return t || title;
}
export async function onLine(book, n) {
  let d; try { d = JSON.parse(gunzipSync(await packed('links', `l/${String(book.id % 100).padStart(2, '0')}/${book.id}/${Math.floor(n / 1000)}.gz`))); } catch (e) { if (e.status === 404) return []; throw e; }
  const kinds = await linkKinds(); return d.o.filter((x) => x[0] === n && /COMMENTARY|TARGUM/.test(kinds[x[3]] || ''));
}
export async function around(book, n, { add = [], off = [], all = false, admin = false, cap = 30 } = {}) {
  const { byId, paths } = await library(), path = paths.get(book.cat) || [], side = path.some((p) => /ראשונים|אחרונים|מפרשים|תרגומים/.test(p)) && !/^(טור|שולחן ערוך)/.test(plain(book.title)), kind = side ? '' : path.map(plain).findLast((p) => MAIN[p]) || '';
  const main = side ? ON : MAIN[kind] || [], plus = new Set(add.map(plain)), minus = new Set(off.map(plain)), found = new Map();
  for (const [, id, at] of await onLine(book, n)) {
    const b = byId.get(id); if (!b || id === book.id || (b.lock && !admin)) continue; const name = short(b.title, book.title), k = plain(name); let x = found.get(k);
    if (!x) { const p = (paths.get(b.cat) || []).map(plain), basic = main.indexOf(k), group = basic >= 0 && !side ? 0 : ACHARON.has(k) ? 2 : RISHON.has(k) || p.includes('ראשונים') ? 1 : p.includes('אחרונים') ? 2 : p.includes('תרגומים') ? 4 : p.includes('מפרשים') ? 3 : 5; const i = ORDER.indexOf(k); found.set(k, x = { name, key: k, group, main: basic >= 0, rank: basic >= 0 ? basic : i >= 0 ? 100 + i : 1000 + b.at, at: [] }); }
    if (!x.at.some(([o, l]) => o === b && l === at)) x.at.push([b, at]);
  }
  const list = [...found.values()].sort((a, b) => a.group - b.group || a.rank - b.rank), open = list.filter((x, i) => (all ? i < 6 : plus.has(x.key) || (x.main && !minus.has(x.key))));
  const cards = await Promise.all(open.map(async (x) => {
    x.at.sort((a, b) => a[0].at - b[0].at || a[1] - b[1]); const [b, first] = x.at[0];
    const rows = await Promise.all(x.at.slice(0, cap).map(async ([o, l]) => { const [html, on] = await Promise.all([line(o.id, l), all ? [] : onLine(o, l).catch(() => [])]); return { id: `t-${o.id}`, line: l, html, on: [...new Set(on.map(([, id]) => byId.get(id)).filter((y) => y && y.id !== book.id && (admin || !y.lock)).sort((p, q) => p.at - q.at).map((y) => short(y.title, book.title)))] }; }));
    return { name: x.name, title: b.title, id: `t-${b.id}`, line: first, lock: !!b.lock, rows: rows.filter((r) => plain(r.html)), more: Math.max(0, x.at.length - cap) };
  }));
  const here = new Set(found.keys()), gone = side || all ? [] : [...new Map([...(kind === 'תלמוד בבלי' ? [here.has('רשבם') ? '' : 'רש"י', 'תוספות'].filter(Boolean) : []), ...add].map((t) => [plain(t), t]))].filter(([k]) => !here.has(k) && !minus.has(k)).map(([, t]) => t);
  return { at: await where(book, n), base: !side, groups: GROUPS.map((name, i) => ({ name: i || kind === 'תלמוד בבלי' ? name : 'הבסיסיים', list: list.filter((x) => x.group === i).map((x) => ({ name: x.name, main: x.main, open: open.includes(x), count: x.at.length })) })).filter((g) => g.list.length), cards, gone };
}
