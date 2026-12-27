import { readdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http'; import { gzipSync } from 'node:zlib'; import { createHash } from 'node:crypto';
const A = [], data = new Map(); let id = 1; const add = (rel, name, b) => { A.push({ rel, id, name, size: b.length, state: 'uploaded', digest: 'sha256:' + createHash('sha256').update(b).digest('hex') }); data.set(id++, b); };
const pack = (n, files) => { let at = 0; const l = [], d = []; for (const [p, b] of files) { l.push(`${p}\t${at}\t${b.length}`); d.push(b); at += b.length; } add('offline', `${n}-abc.pack`, Buffer.concat(d)); add('offline', `${n}-abc.list.gz`, gzipSync(l.join('\n'))); };
const j = (o) => gzipSync(JSON.stringify(o));
pack('texts', [['library.gz', j({ cats: [[1, null, 'תלמוד בבלי']], books: [[1, 1, 'בבא מציעא', '', 3, 0]] })], ['t/01/1/i.gz', j({ starts: [0, 3], toc: [[1, 'דף כא:', 0]] })], ['t/01/1/0.gz', j(['דף כא:', 'יאוש שלא מדעת', 'בדבר שיש בו סימן'])]]);
pack('catalog', [['hebrewbooks.gz', gzipSync([...Array(30)].map((_, i) => `${i + 1}\tספר ${i + 1}\t\t\t\t10\t`).join('\n'))]]); for (const n of ['links', 'index', 'words']) pack(n, [['kinds.json', Buffer.from('[]')]]);
const news = () => ['server', 'site', 'bot'].flatMap((d) => readdirSync(d, { recursive: true }).map((f) => `${d}/${f}`.replaceAll('\\', '/')).filter((f) => statSync(f).isFile()).map((f) => [f, f === 'site/app.css' ? Buffer.concat([readFileSync(f), Buffer.from('/* updated */')]) : readFileSync(f)]));
let cut = 0;
http.createServer((q, r) => {
  const u = q.url; let k; if (/commits\/stable/.test(u)) return r.end('{"sha":"abc123"}'); if (/git\/trees/.test(u)) return r.end(JSON.stringify({ tree: news().map(([path, b]) => ({ path, type: 'blob', size: b.length, sha: createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex') })) })); if (u.includes('/abc123/')) return r.end(news().find(([p]) => p === u.split('/abc123/')[1])[1]); const js = (o) => r.end(JSON.stringify(o));
  if ((k = /releases\/tags\/(.+)$/.exec(u))) return js({ id: k[1] }); if ((k = /releases\/([a-z-]+)\/assets\?/.exec(u))) return js(A.filter((a) => a.rel === k[1]));
  if ((k = /releases\/assets\/(\d+)/.exec(u))) { r.writeHead(302, { location: `http://localhost:8311/f/${k[1]}` }); return r.end(); }
  let b; if ((k = /\/f\/(\d+)/.exec(u))) b = data.get(+k[1]); else { k = /books\/(\d+)\.pdf/.exec(u); if (+k[1] === 7) { r.writeHead(404); return r.end(); } b = Buffer.concat([Buffer.from('%PDF-1.4 '), Buffer.alloc(3e6, +k[1])]); }
  const f = +(/bytes=(\d+)/.exec(q.headers.range || '')?.[1] || 0), s = b.subarray(f); r.writeHead(q.headers.range ? 206 : 200, { 'content-length': s.length }); if (cut++ % 6 === 4 && s.length > 1e5) { r.write(s.subarray(0, s.length >> 1)); setTimeout(() => r.destroy(), 300); } else setTimeout(() => r.end(s), 200);
}).listen(8311);
