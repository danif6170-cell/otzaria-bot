// מילון החיפוש: השלמת מילה חלקית, צורות לפי שורש, מילים נרדפות, ראשי תיבות ותיקון שגיאות.
import { gunzipSync } from 'node:zlib';
import { file } from './github.js';
const A = 0x5d0, FINAL = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' }, END = { כ: 'ך', מ: 'ם', נ: 'ן', פ: 'ף', צ: 'ץ' };
const code = (w) => [...w].map((c) => String.fromCharCode(97 + c.charCodeAt(0) - A)).join(''), back = (w) => [...w].map((c) => String.fromCharCode(A + c.charCodeAt(0) - 97)).join('');
export const strip = (t) => String(t || '').normalize('NFC').replace(/[^א-ת]/g, ''), fold = (w) => w.replace(/[ךםןףץ]/g, (c) => FINAL[c]), last = (w) => w.replace(/[כמנפצ]$/, (c) => END[c]);
let ready;
export function dictionary() {
  return ready ||= (async () => {
    const get = async (n) => gunzipSync(await file('words', `${n}.gz`)), t = (await get('words')).toString('latin1').split('\n'), counts = new Uint32Array(t.length), at = new Uint32Array(t.length + 1), words = []; let pos = 0, n = 0;
    for (const l of t) { const i = l.indexOf('\t'); if (i < 0) continue; words.push(l.slice(0, i)); counts[n] = Number(l.slice(i + 1)); at[n++] = pos; pos += i + 1; }
    const flat = (x) => Buffer.from(x, 'latin1').toString('latin1'), text = flat(`${words.join('\n')}\n`); // מחרוזת אחת, כדי שלא תתפוס זיכרון
    const fam = JSON.parse(await get('families')).map(([b, k, f]) => `${k}\t ${b} ${f.join(' ')} `), acro = new Map(), full = new Map();
    for (const [k, [as, list]] of Object.entries(JSON.parse(await get('acronyms')))) { const l = list.map((x) => x.replace(/["'׳״]/g, '').replace(/[^א-ת]+/g, ' ').trim()).filter((x) => /^[א-ת ]{4,40}$/.test(x)); acro.set(k, [as, l]); for (const x of l) if (x.includes(' ')) full.set(x, [...(full.get(x) || []), as]); }
    const near = new Map(), join = (a, b) => { if (a !== b) near.set(a, (near.get(a) || new Set()).add(b)); };
    for (const l of (await file('words', 'synonyms.txt')).toString('utf8').split(/\r?\n/)) { const [a, ...b] = l.trim().split(/\s+/); for (const x of b) if (a) { join(a, x); join(x, a); } }
    const aramaic = new Map(); for (const [k, v] of Object.entries(JSON.parse(await get('aramaic')))) for (const x of v) { aramaic.set(k, [...(aramaic.get(k) || []), x]); aramaic.set(x, [...(aramaic.get(x) || []), k]); }
    return { text, at: at.subarray(0, n), counts, n, fam, acro, full, near, aramaic };
  })().catch((e) => { ready = null; throw e; });
}
const lookup = (d, w) => { // כמה שורות יש למילה
  const c = `${code(w)}`; let a = 0, b = d.n - 1; while (a <= b) { const m = (a + b) >> 1, x = d.text.slice(d.at[m], d.text.indexOf('\n', d.at[m])); if (x === c) return d.counts[m]; if (x < c) a = m + 1; else b = m - 1; } return 0;
};
const PRE = 'ושהבלכמד';
function scan(d, body) { // כל המילים שמתאימות לתבנית, השכיחות קודם
  const out = [], r = new RegExp(`^(?:${body.replace(/[א-ת]/g, (c) => code(c))})$`, 'gm'); let m, k = 0;
  while ((m = r.exec(d.text))) { let a = k, b = d.n - 1; while (a < b) { const x = (a + b + 1) >> 1; if (d.at[x] <= m.index) a = x; else b = x - 1; } k = a; out.push([back(m[0]), d.counts[a]]); }
  return out.sort((x, y) => y[1] - x[1]);
}
// צורה שהיא רק צורה אחרת עם אות שימוש נמצאת ממילא בחיפוש
function lean(list, most) { const all = new Set(list.map((x) => x[0])), out = list.filter(([w]) => ![1, 2, 3].some((i) => w.length - i > 2 && [...w.slice(0, i)].every((c) => PRE.includes(c)) && all.has(w.slice(i)))); return out.slice(0, most); }
export async function complete(q, most = 40) { // כוכבית היא כל המשך, וסימן שאלה הוא אות אחת
  const w = String(q).normalize('NFC').replace(/[^א-ת*?]/g, ''); if (w.replace(/[*?]/g, '').length < 2) return [];
  return lean(scan(await dictionary(), (/[*?]/.test(w) ? w : `${w}*`).replace(/\*+/g, '[a-z]*').replace(/\?/g, '[a-z]')), most);
}
const SUFFIX = '(?:ה|ו|י|ת|א|ך|ם|ן|ים|ין|ות|תי|תם|תן|תא|תו|תה|תך|נו|ני|נא|הו|הי|יו|יה|יך|ית|יי|כם|כן|הם|הן|נן|ינן|יהם|יהן|יכם|ינו|ותיו|ותיה|ותי|ותיהם|ותיהן|ותינו|ותם|ותן|תיו|תיה|ייהו|ינהו|נהו|וה|ום|וך|וי|ויי|ויות|ית|יות|יין|יינו|ן|נים|נין|נות|ני|נית|נו|תם)?';
// תבנית לצורות של שורש בן שלוש אותיות. full: רק צורות ששלוש האותיות נשמרות בהן
function rootBody(root, full = false) {
  const [a, b, c] = [...fold(root)], l = (x) => (END[x] ? `[${x}${END[x]}]` : x), pre = `[${PRE}]{0,2}`, stem = [], hollow = 'וי'.includes(b);
  const third = c === 'ה' ? (full ? 'ה' : '(?:ה|י|ת|ו|)') : l(c), mid = hollow ? (full ? '[וי]{1,2}' : '[וי]{0,2}') : `[וי]?${l(b)}[וי]?`;
  const go = (open, first) => stem.push(`${open}${first}${mid}${third}`);
  go('(?:|ה|הי|הו|י|א|נ|ני|ת|מ|מו|הת|ית|את|נת|מת|תת|אית|מית|לית|אי|מי|תי|יי|לי)', a);
  if (!full && a === 'נ') go('(?:ה|הי|הו|י|א|ת|מ|מו|לי|אי|מי|תי|יי)', '');
  if (!full && a === 'י') { go('(?:ה|נ|מ|י|א|ת|)', 'ו'); go('(?:י|א|ת|נ|מ|)', ''); }
  if (a === 'ש' || a === 'ס') go('(?:ה|י|א|נ|מ|ת)', `${a}ת`); if (a === 'צ') go('(?:ה|י|א|נ|מ|ת)', 'צט'); if (a === 'ז') go('(?:ה|י|א|נ|מ|ת)', 'זד');
  if (root === 'נתן' && !full) stem.push('לתת', 'תת', 'תתי', 'תתו', 'מתת', 'מתנ'); if (fold(root) === 'לקח') stem.push('[יאתנמ]?י?קח', 'קחת', 'מקח', 'מיקח');
  return `${pre}(?:${stem.join('|')})${SUFFIX}`;
}
const weak = 'אהוינתמ';
const kept = new Map(), once = (f) => async (...a) => { const k = f.name + a.join('|'); if (kept.has(k)) return kept.get(k); const v = await f(...a); kept.set(k, v); if (kept.size > 400) kept.delete(kept.keys().next().value); return v; };
export const roots = once(async function findRoots(word) { // השורשים האפשריים, הסביר קודם
  const d = await dictionary(), w = last(strip(word)), f = fold(w), found = new Map(), add = (r, n) => { if (/^[א-ת]{3}$/.test(r)) found.set(r, (found.get(r) || 0) + n); };
  if (f.length === 3) add(f, 6);
  const fits = (r) => new RegExp(`^(?:${rootBody(r)})$`).test(w);
  for (const x of d.fam) { if (!x.includes(` ${w} `)) continue; const [k, rest] = x.split('\t'), b = fold(rest.trim().split(' ')[0]); if (b.length === 3) add(b, 5 + Math.log2(1 + Number(k)) + (fits(b) ? 6 : 0)); }
  const tri = new Set(); for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) for (let k = j + 1; k < f.length; k++) if (j - i < 3 && k - j < 3) tri.add(f[i] + f[j] + f[k]);
  for (let i = 0; i < f.length; i++) for (let j = i + 1; j < Math.min(f.length, i + 3); j++) for (const r of [f[i] + f[j] + 'ה', 'נ' + f[i] + f[j], 'י' + f[i] + f[j], f[i] + 'ו' + f[j]]) tri.add(r);
  const base = new Set(d.fam.map((x) => fold(x.slice(x.indexOf('\t') + 2).split(' ', 1)[0]))); const whole = f.length;
  for (const r of tri) if (base.has(r) && fits(r)) add(r, (r === fold(w).slice(0, 3) ? 1 : 0) + 4 - 0.4 * [...r].filter((c) => weak.includes(c)).length + (whole - r.length < 3 ? 1 : 0));
  return [...found].sort((x, y) => y[1] - x[1]).slice(0, 6).map(([r]) => last(r));
});
// שמות שאות מהשורש נעלמת בהם
const NOUNS = { נתן: 'מתנה מתן', ישב: 'מושב תושב ישיבה', ידע: 'דעת מדע דעה', ילד: 'לידה מולד ולד תולדה', ירד: 'מורד', יצא: 'מוצא יציאה תוצאה', קנה: 'קנין קניה מקנה', נשא: 'משא נישואין', לקח: 'מקח', נפל: 'מפולת', ירש: 'ירושה', נגע: 'מגע', הלך: 'הליכה הלכה מהלך', נדר: 'נדר', גנב: 'גניבה', שבע: 'שבועה', שבת: 'שבת', שוב: 'תשובה', תקן: 'תקנה', זכה: 'זכות זכיה', ראה: 'ראיה', טען: 'טענה', הנה: 'הנאה', עשה: 'מעשה עשיה', נזק: 'היזק', בוא: 'ביאה', ברר: 'ברירה' };
export const forms = once(async function findForms(root, word, most = 60) {
  const d = await dictionary(), r = fold(strip(root)), out = new Map(), w = last(strip(word || root)), nouns = (NOUNS[last(r)] || '').split(' '), three = r.length === 3; if (three) for (const [x, n] of scan(d, rootBody(r, true))) out.set(x, n);
  // צורות שאות מהשורש נופלת בהן מתקבלות רק אם המילון מכיר אותן, ואינן מילה אחרת בפני עצמה
  const fits = three && new RegExp(`^(?:${rootBody(r)})$`), split = d.fam.map((x) => x.slice(x.indexOf('\t') + 2)), bases = new Set(split.map((x) => x.split(' ', 1)[0])), firm = r.slice(0, r[2] === 'ה' ? 2 : 3);
  for (const x of split) {
    const list = x.trim().split(' '), base = fold(list[0]); if (!(three ? base === r || list[0] === w || nouns.includes(list[0]) || (fold(w) !== r && list.includes(w) && base.startsWith(firm)) : list[0] === w || list.includes(w))) continue;
    for (const f of list) { if (out.has(f) || (three && (!fits.test(f) || (f !== w && !nouns.includes(f) && bases.has(f) && !fold(f).startsWith(firm)) || (base === r && r[0] === 'י' && !/^[יאתנומ]/.test(f.replace(/^[ושהבלכמד](?=...)/, '')) && !/^[הנמ]ו/.test(f) && f !== w && !['בת', 'דת', 'לת'].includes(f.slice(1))) || (r[2] === 'ה' && /א./.test(f.slice(2)))))) continue; const n = lookup(d, f); if (n) out.set(f, n); }
  }
  if (w && !out.has(w)) out.set(w, lookup(d, w)); return lean([...out].filter(([x]) => x === w || x.length > 2).sort((x, y) => y[1] - x[1]), most);
});
export async function synonyms(word) { // הרשימה התורנית קודם, ואחריה התרגומים שבמילונים
  const d = await dictionary(), w = last(strip(word)), out = new Map(); for (const x of d.near.get(w) || []) out.set(x, 1e9); for (const x of d.aramaic.get(w) || []) if (!out.has(x)) out.set(x, lookup(d, x));
  if (!out.size && w.length > 3 && PRE.includes(w[0])) return synonyms(w.slice(1)); return [...out].filter(([x]) => x !== w && lookup(d, x)).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([x]) => [x, lookup(d, x)]);
}
export async function acronyms(text) { // ב"ד ← בית דין, וגם בית דין ← ב"ד
  const d = await dictionary(), k = strip(text), t = String(text).replace(/["'׳״]/g, '').replace(/[^א-ת]+/g, ' ').trim();
  return { open: d.acro.get(k)?.[1].slice(0, 12) || [], as: d.acro.get(k)?.[0] || '', short: [...new Set(d.full.get(t) || [])].slice(0, 8) };
}
const LIKE = ['דרך', 'ון', 'החת', 'בכ', 'סם', 'גנ', 'יו', 'טמ', 'עצ', 'זו', 'פב', 'כק', 'טת', 'שס', 'אע', 'חכ'];
export async function similar(word) { // כתיב דומה, ואותיות שהסורק מתבלבל ביניהן
  const d = await dictionary(), w = strip(word), out = new Map(), mine = lookup(d, w), add = (x, k) => { x = last(x.replace(/[ךםןףץ](?=.)/g, (c) => FINAL[c])); if (x === w || x.length < 2) return; const n = lookup(d, x); if (n && !(out.get(x)?.[0] >= k)) out.set(x, [k, n]); };
  for (let i = 0; i < w.length; i++) {
    add(w.slice(0, i) + w.slice(i + 1), /[וי]/.test(w[i]) ? 3 : 1); if (i + 1 < w.length) add(w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2), 1);
    for (let c = 0; c < 27; c++) { const x = String.fromCharCode(A + c); if (FINAL[x]) continue; add(w.slice(0, i) + x + w.slice(i + 1), LIKE.some((l) => l.includes(fold(w[i])) && l.includes(x)) ? 2 : 1); if (i) add(w.slice(0, i) + x + w.slice(i), /[וי]/.test(x) ? 3 : 1); }
  }
  const list = [...out].map(([x, [k, n]]) => [x, n, k]).sort((a, b) => b[2] - a[2] || b[1] - a[1]); return { count: mine, list: (w.length < 4 ? list.filter((x) => x[2] > 1) : list).slice(0, 24) };
}
// הצעת תיקון למילה שכמעט אינה קיימת
export async function correct(word) { const { count, list } = await similar(word); const best = list.map(([x, n, k]) => [x, n * (k > 1 ? 4 : 1)]).sort((a, b) => b[1] - a[1])[0]; return count < 12 && best && best[1] > Math.max(60, count * 40) ? best[0] : ''; }
// תיקון טקסט של סריקה: בדפוסים רבים הזיהוי מחליף ה באות כ, ע באות פ, ם באות ס, וסוף "ין" באות ק. מילה מתוקנת רק כשהצורה האחרת שכיחה בספרייה הרבה יותר
const SWAP = { כ: ['ה', 'ב'], ס: ['ם', 'ט', 'ה'], פ: ['ע'], ק: ['ין', 'ון'], ץ: ['ין', 'ון'], ט: ['וי', 'נו', 'ע'], ג: ['ב', 'נ'], מ: ['ט'], ר: ['ד'], ת: ['ח'], ח: ['ת'] };
export async function repair(text, sure = 4.5) {
  const d = await dictionary(), had = new Map(), n = (w) => { let v = had.get(w); if (v == null) had.set(w, v = lookup(d, w)); return v; }; let all = 0, bad = 0;
  const fix = (w) => {
    const base = n(w), limit = w.length > 9 ? 2 : 4; let best = [w, Math.log2(1 + base) + sure]; if (base > 20000) return w;
    const go = (i, head, k) => {
      if (i === w.length) { if (k) { const c = n(head), v = Math.log2(1 + c) - k * 0.8; if (c > 12 && v > best[1]) best = [head, v]; } return; }
      go(i + 1, head + w[i], k); if (k < limit) for (const s of SWAP[w[i]] || []) { const end = i === w.length - 1; if ((s === 'ם' || (w[i] === 'ס' && s === 'ה') || w[i] === 'ק' || w[i] === 'ץ') && !end) continue; go(i + 1, head + s, k + ('כספקץ'.includes(w[i]) && s !== 'ב' ? 1 : 3)); }
    };
    go(0, '', 0); return best[0];
  };
  const out = String(text).normalize('NFC').replace(/[א-ת]+(?:(?:["״”“]|''|׳׳)[א-ת]+)?/g, (t) => {
    const m = /["״”“'׳]+/.exec(t), w = m ? t.slice(0, m.index) + t.slice(m.index + m[0].length) : t; if (w.length < 2) return t; all++;
    const f = fix(w); if (f === w) return t; bad++; if (!m) return f; const tail = t.length - m.index - m[0].length, cut = f.length - tail; return `${f.slice(0, cut)}״${f.slice(cut)}`;
  });
  const share = all ? bad / all : 0; if (sure > 2 && share > 0.12) { const again = await repair(out, 2), t = [[/כ ק[׳']/g, 'הק׳'], [/כי כ/g, 'היה'], [/([א-ת]?)יטלק/g, '$1יכולין'], [/([ו]?)כא/g, '$1הא'], [/([ו]?)כי׳/g, '$1הי׳'], [/([א-ת]{0,2})כפה שאסר/g, '$1הפה שאסר']].reduce((x, [a, b]) => x.replace(new RegExp(`(?<![א-ת״׳'])${a.source}(?![א-ת״׳'])`, 'g'), b), again.text); return { text: t, share, bad }; } // דף משובש מאוד: מספיק גם יתרון קטן יותר
  return { text: out, share, bad };
}
// בכמה שורות יש כל מילה, כדי לבחור את הצירופים המיוחדים
export async function counts(words) { const d = await dictionary(); return words.map((w) => lookup(d, w)); }
