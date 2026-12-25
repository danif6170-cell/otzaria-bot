// זמני היום בירושלים והדף היומי, באותן שיטות שבמסך הבית של אוצריא.
const LAT = 31.7683, LNG = 35.2137, HEIGHT = 800, MIN = 60000, R = Math.PI / 180;
const DIP = Math.acos(6356.9 / (6356.9 + HEIGHT / 1000)) / R, HORIZON = 90 + 50 / 60;
const sin = (d) => Math.sin(d * R), cos = (d) => Math.cos(d * R), tan = (d) => Math.tan(d * R);
function sun(t) { // נטיית השמש ומשוואת הזמן
  const c = (t / 864e5 + 2440587.5 - 2451545) / 36525, l = (280.46646 + c * (36000.76983 + c * 0.0003032)) % 360, m = 357.52911 + c * (35999.05029 - 0.0001537 * c), e = 0.016708634 - c * (0.000042037 + 0.0000001267 * c);
  const center = sin(m) * (1.914602 - c * (0.004817 + 0.000014 * c)) + sin(2 * m) * (0.019993 - 0.000101 * c) + sin(3 * m) * 0.000289, node = 125.04 - 1934.136 * c;
  const long = l + center - 0.00569 - 0.00478 * sin(node), tilt = 23 + (26 + (21.448 - c * (46.815 + c * (0.00059 - c * 0.001813))) / 60) / 60 + 0.00256 * cos(node), y = tan(tilt / 2) ** 2;
  return { dec: Math.asin(sin(tilt) * sin(long)) / R, eq: 4 * (y * sin(2 * l) - 2 * e * sin(m) + 4 * e * y * sin(m) * cos(2 * l) - 0.5 * y * y * sin(4 * l) - 1.25 * e * e * sin(2 * m)) / R };
}
export function today(now = new Date()) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day); }
export const clock = (t) => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(Math.floor(t / MIN) * MIN);
export function times(day) {
  const noon = () => { let t = day + 12 * 60 * MIN - LNG * 4 * MIN; for (let i = 0; i < 3; i++) t = day + (720 - 4 * LNG - sun(t).eq) * MIN; return t; };
  const at = (zenith, side) => { let t = noon(); for (let i = 0; i < 4; i++) { const { dec, eq } = sun(t), h = Math.acos(cos(zenith) / (cos(LAT) * cos(dec)) - tan(LAT) * tan(dec)) / R; t = day + (720 - 4 * (LNG - side * h) - eq) * MIN; } return t; };
  const rise = at(HORIZON, -1), set = at(HORIZON, 1), sunset = at(HORIZON + DIP, 1), hour = (set - rise) / 12, mid = rise + 6 * hour;
  const a = at(109.8, -1), longHour = (at(109.8, 1) - a) / 12, week = new Date(day).getUTCDay();
  return [
    ['עלות השחר', '72 דק׳ (מעלות)', at(106.1, -1)], ['עלות השחר', '90 דק׳ (מעלות)', a], ['זמן ציצית ותפילין', '', at(100.2, -1)], ['הנץ הנראה', '', rise],
    ['סוף זמן ק"ש', 'מג"א 90 דק׳ (מעלות)', a + 3 * longHour], ['סוף זמן ק"ש', 'גר"א', rise + 3 * hour], ['סוף זמן תפילה', 'מג"א 90 דק׳ (מעלות)', a + 4 * longHour], ['סוף זמן תפילה', 'גר"א', rise + 4 * hour],
    ['חצות היום', '', mid], ['חצות לילה', '', mid + 720 * MIN], ['מנחה גדולה', 'המאוחר', mid + Math.max(30 * MIN, hour / 2)], ['מנחה קטנה', 'גר"א', rise + 9.5 * hour], ['פלג המנחה', 'גר"א', rise + 10.75 * hour],
    ...(week === 5 ? [['הדלקת נרות', '', sunset - 40 * MIN]] : []), ['שקיעה', '', sunset], ['שקיעה מישורית', '', set],
    ...(week === 6 ? [['מוצאי שבת', '', sunset + 34 * MIN], ['מוצאי שבת', 'חזו"א', sunset + 38 * MIN]] : [['צאת הכוכבים', 'טיקוצ׳ינסקי', sunset + 13.5 * MIN], ['צאת הכוכבים', 'עיתים לבינה', sunset + 18 * MIN]]), ['רבנו תם', '72 דק׳ (שוות)', sunset + 72 * MIN],
  ];
}
const DAF = [['ברכות', 63], ['שבת', 156], ['עירובין', 104], ['פסחים', 120], ['שקלים', 21], ['יומא', 87], ['סוכה', 55], ['ביצה', 39], ['ראש השנה', 34], ['תענית', 30], ['מגילה', 31], ['מועד קטן', 28], ['חגיגה', 26], ['יבמות', 121], ['כתובות', 111], ['נדרים', 90], ['נזיר', 65], ['סוטה', 48], ['גיטין', 89], ['קידושין', 81], ['בבא קמא', 118], ['בבא מציעא', 118], ['בבא בתרא', 175], ['סנהדרין', 112], ['מכות', 23], ['שבועות', 48], ['עבודה זרה', 75], ['הוריות', 13], ['זבחים', 119], ['מנחות', 109], ['חולין', 141], ['בכורות', 60], ['ערכין', 33], ['תמורה', 33], ['כריתות', 27], ['מעילה', 36], ['נידה', 72]];
export function daf(day) { let n = ((day - Date.UTC(2020, 0, 5)) / 864e5 % 2711 + 2711) % 2711; for (const [name, len] of DAF) { if (n < len) return [name, letters(n + 2)]; n -= len; } return null; }
export function letters(n) { let s = ''; for (const [v, c] of [[400, 'ת'], [300, 'ש'], [200, 'ר'], [100, 'ק'], [90, 'צ'], [80, 'פ'], [70, 'ע'], [60, 'ס'], [50, 'נ'], [40, 'מ'], [30, 'ל'], [20, 'כ'], [16, 'טז'], [15, 'טו'], [10, 'י'], [9, 'ט'], [8, 'ח'], [7, 'ז'], [6, 'ו'], [5, 'ה'], [4, 'ד'], [3, 'ג'], [2, 'ב'], [1, 'א']]) while (n >= v) { s += c; n -= v; } return s; }
export function dateTitle(day) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('he-u-ca-hebrew-nu-latn', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(day).map((x) => [x.type, x.value])), mark = (t) => (t.length > 1 ? `${t.slice(0, -1)}״${t.slice(-1)}` : `${t}׳`);
  return `${p.weekday.replace(/^יום /, 'יום ')}, ${mark(letters(Number(p.day)))} ${p.month} ${mark(letters(Number(p.year) % 1000))}`;
}
