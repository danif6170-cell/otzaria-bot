// בודק שעריכה לא שברה את הבוט. רק גרסה שעברה את הבדיקה מגיעה לתוכנה.
const fs = require('fs'), vm = require('vm'), path = require('path');
const dir = path.join(__dirname, 'bot');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const need = (ok, message) => { if (!ok) { console.error('שגיאה: ' + message); process.exit(1); } };
const manifest = JSON.parse(read('manifest.json'));
need(manifest.id === 'com.danielmeir.otzaria-ask', 'המזהה של הבוט השתנה');
for (const f of ['index.html', 'style.css', 'settings.js', 'core.js', 'app.js']) need(read(f).trim(), 'הקובץ ריק: ' + f);
for (const f of ['settings.js', 'core.js', 'app.js']) new vm.Script(read(f), { filename: f });
const window = {};
vm.runInNewContext(read('settings.js'), { window });
vm.runInNewContext(read('core.js'), { window });
const s = window.BotSettings;
for (const k of ['SEARCH_RULES', 'PLAN_RULES', 'ANSWER_RULES', 'QUOTES_RULES']) need(typeof s[k] === 'string' && s[k].trim(), 'חסר או ריק: ' + k);
for (const k of ['short', 'medium', 'long']) need(s.LENGTHS && s.LENGTHS[k], 'חסר אורך תשובה: ' + k);
need(typeof window.OtzariaBot.createBot === 'function', 'הבוט לא נטען');
need(Number.isInteger(JSON.parse(fs.readFileSync(path.join(__dirname, 'app-version.json'), 'utf8')).version), 'app-version.json אינו תקין');
console.log('הבוט תקין');
