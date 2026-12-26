// השרת החינמי מוגבל ל-512 מגה. הגדרות הזיכרון נקבעות רק בתחילת התהליך, ולכן הוא מתחיל את עצמו מחדש פעם אחת
if (process.execve && !process.env.BOOKS_DIR && !process.env.MALLOC_ARENA_MAX) {
  try { process.execve(process.execPath, [process.execPath, '--max-old-space-size=230', '--max-semi-space-size=8', ...process.argv.slice(1)], { ...process.env, MALLOC_ARENA_MAX: '2', MALLOC_MMAP_THRESHOLD_: '65536', MALLOC_TRIM_THRESHOLD_: '131072' }); } catch (e) { console.error('memory', e.message); }
}
