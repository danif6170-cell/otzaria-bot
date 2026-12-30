import * as pdfjs from './vendor/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
const here = (p) => new URL(`./vendor/${p}/`, import.meta.url).href;
const GAP = 12;

// קורא PDF: כל הדפים ברצף, ורק מה שנראה לעין מצויר.
export class PdfView {
  constructor(box, parts, { onPage, page = 1, zoom = 'width', two = false }) {
    Object.assign(this, { box, parts, onPage, want: page, zoom, two, sheets: [], live: new Set(), words: [] });
    this.root = document.createElement('div'); this.root.id = 'pages';
    box.replaceChildren(this.root);
    this.onScroll = () => { cancelAnimationFrame(this.frame); this.frame = requestAnimationFrame(() => this.update()); };
    box.addEventListener('scroll', this.onScroll, { passive: true });
    this.sizes = new ResizeObserver(() => { if (this.doc && typeof this.zoom === 'string') this.layout(); });
    this.sizes.observe(box);
  }
  async open() {
    const range = new pdfjs.PDFDataRangeTransport(this.parts.size, new Uint8Array(0));
    range.requestDataRange = (from, to) => { this.parts.range(from, to).then((d) => range.onDataRange(from, d), (e) => { this.failed = e; this.task?.destroy(); }); };
    this.task = pdfjs.getDocument({ range, rangeChunkSize: 1 << 18, disableAutoFetch: true, disableStream: true, cMapUrl: here('cmaps'), standardFontDataUrl: here('standard_fonts'), wasmUrl: here('wasm'), isEvalSupported: false });
    try { this.doc = await this.task.promise; } catch (e) { throw this.failed || e; }
    const first = await this.doc.getPage(1), v = first.getViewport({ scale: 1 });
    this.base = { w: v.width, h: v.height };
    this.count = this.doc.numPages;
    this.layout(true);
    return this;
  }
  // כל הדפים ברוחב אחיד, כדי שהמסך לא יזוז כשמתגלה דף במידה אחרת
  layout(first) {
    const at = this.want;
    const w = this.box.clientWidth - 2 * GAP - 4, h = this.box.clientHeight - 2 * GAP;
    const across = this.two ? 2 * this.base.w + 4 : this.base.w;
    this.scale = this.zoom === 'width' ? w / across : this.zoom === 'page' ? Math.min(w / across, h / this.base.h) : this.zoom;
    this.scale = Math.max(0.1, Math.min(6, this.scale));
    for (const s of this.sheets) this.clear(s);
    const old = this.sheets; this.sheets = []; const rows = [];
    for (let i = 0; i < this.count; i++) {
      const el = document.createElement('div'); el.className = 'page'; el.dataset.page = i + 1;
      const ratio = old[i]?.ratio || this.base.h / this.base.w;
      this.sheets.push({ n: i + 1, el, ratio }); this.fit(this.sheets[i]);
      if (this.two) { if (i % 2 === 0) { const r = document.createElement('div'); r.className = 'spread'; rows.push(r); } rows.at(-1).append(el); } else rows.push(el);
    }
    this.root.replaceChildren(...rows);
    this.go(at, true);
    if (!first) this.update();
  }
  fit(s) { const w = Math.round(this.base.w * this.scale); s.el.style.width = `${w}px`; s.el.style.height = `${Math.round(w * s.ratio)}px`; }
  top(s) { return s.el.getBoundingClientRect().top - this.box.getBoundingClientRect().top + this.box.scrollTop; }
  go(n, quiet) {
    n = Math.max(1, Math.min(this.count, Math.round(n) || 1)); this.want = n;
    const s = this.sheets[n - 1]; this.box.scrollTop = this.top(s) - GAP;
    const r = s.el.getBoundingClientRect(), b = this.box.getBoundingClientRect();
    if (r.width <= b.width) this.box.scrollLeft += r.left + r.width / 2 - b.left - b.width / 2;
    this.onPage(n, this.count); if (!quiet) this.update(); else requestAnimationFrame(() => this.update());
  }
  setZoom(z) { this.zoom = z; this.layout(); }
  zoomBy(f) { this.setZoom(this.scale * f); }
  setTwo(two) { this.two = two; this.layout(); }
  update() {
    if (!this.doc) return;
    const b = this.box.getBoundingClientRect(), near = []; let best = null, most = 0;
    for (const s of this.sheets) {
      const r = s.el.getBoundingClientRect();
      if (r.bottom < b.top - b.height || r.top > b.bottom + b.height) { if (this.live.has(s)) this.clear(s); continue; }
      near.push(s);
      const seen = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
      if (seen > most + 1) { most = seen; best = s; }
    }
    if (best) { this.want = best.n; this.onPage(best.n, this.count); }
    near.sort((x, y) => Math.abs(x.n - this.want) - Math.abs(y.n - this.want)).forEach((s) => this.draw(s));
  }
  clear(s) { s.run = null; s.task?.cancel(); s.task = null; s.layer?.cancel?.(); s.layer = null; s.el.replaceChildren(); this.live.delete(s); }
  async draw(s) {
    if (this.live.has(s)) return;
    this.live.add(s); const run = s.run = {};
    try {
      const page = await this.doc.getPage(s.n); if (s.run !== run) return;
      let v = page.getViewport({ scale: 1 });
      if (Math.abs(v.height / v.width - s.ratio) > 0.002) {
        const above = s.el.getBoundingClientRect().bottom < this.box.getBoundingClientRect().top + 1, before = s.el.offsetHeight;
        s.ratio = v.height / v.width; this.fit(s); if (above) this.box.scrollTop += s.el.offsetHeight - before;
      }
      const wide = this.base.w * this.scale, dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(16e6 / (wide * wide * s.ratio)));
      v = page.getViewport({ scale: wide / v.width });
      const canvas = document.createElement('canvas'); canvas.width = Math.round(v.width * dpr); canvas.height = Math.round(v.height * dpr);
      s.task = page.render({ canvas, viewport: v, transform: dpr === 1 ? null : [dpr, 0, 0, dpr, 0, 0] });
      await s.task.promise; if (s.run !== run) return;
      s.el.prepend(canvas);
      const layer = document.createElement('div'); layer.className = 'textLayer'; layer.style.setProperty('--total-scale-factor', v.scale);
      s.layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: v });
      await s.layer.render(); if (s.run !== run) return;
      s.el.append(layer); this.mark(s); this.onDraw?.(s);
    } catch (e) {
      if (e?.name === 'RenderingCancelledException' || s.run !== run) return;
      this.live.delete(s); console.error(e);
      if (!s.el.childElementCount) s.el.textContent = 'הדף לא נטען. גלול שוב כדי לנסות.';
    }
  }
  // דף מלא להדפסה, חד יותר מהמסך
  async picture(n) {
    const page = await this.doc.getPage(n), one = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: Math.min(200 / 72, Math.sqrt(6e6 / (one.width * one.height))) });
    const canvas = document.createElement('canvas'); canvas.width = Math.round(v.width); canvas.height = Math.round(v.height);
    await page.render({ canvas, viewport: v, intent: 'print' }).promise;
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.9)); canvas.width = canvas.height = 0; return blob;
  }
  // רק המילה עצמה נצבעת, ולא השורה כולה: מקומה נמדד מתוך שכבת הטקסט שמעל הסריקה
  mark(s) {
    for (const x of s.el.querySelectorAll('.found1')) x.remove(); if (!this.words?.length || !s.el.isConnected) return;
    const find = new RegExp([...new Set(this.words)].filter(Boolean).sort((a, b) => b.length - a.length).map((w) => [...w].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('["\'׳״”’\u0591-\u05c7]*')).join('|'), 'g'), box = s.el.getBoundingClientRect(), out = [];
    for (const x of s.el.querySelectorAll('.textLayer span')) { const n = x.firstChild; if (n?.nodeType !== 3) continue; for (const m of n.data.matchAll(find)) { if (!m[0]) continue; const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); for (const c of r.getClientRects()) if (c.width > 1 && c.height > 1) out.push(c); } }
    for (const c of out.slice(0, 400)) { const d = document.createElement('div'); d.className = 'found1'; d.style.cssText = `left:${(c.left - box.left) / box.width * 100}%;top:${(c.top - box.top) / box.height * 100}%;width:${c.width / box.width * 100}%;height:${c.height / box.height * 100}%`; s.el.append(d); }
  }
  // המקום של סימון על הדף, בחלקים מגודל הדף
  locate(rect) {
    let best = null, most = 0; for (const s of this.sheets) { const r = s.el.getBoundingClientRect(), w = Math.min(r.right, rect.right) - Math.max(r.left, rect.left), h = Math.min(r.bottom, rect.bottom) - Math.max(r.top, rect.top); if (w > 0 && h > 0 && w * h > most) { most = w * h; best = [s, r]; } }
    if (!best) return null; const [s, r] = best, x = Math.max(0, (rect.left - r.left) / r.width), y = Math.max(0, (rect.top - r.top) / r.height); return { n: s.n, x, y, w: Math.min(1, (rect.right - r.left) / r.width) - x, h: Math.min(1, (rect.bottom - r.top) / r.height) - y };
  }
  zoomTo(f, rect) {
    this.want = f.n; this.setZoom(Math.min(6, this.scale * Math.min(this.box.clientWidth / (rect.right - rect.left), this.box.clientHeight / (rect.bottom - rect.top)) * 0.96));
    const e = this.sheets[f.n - 1].el.getBoundingClientRect(), b = this.box.getBoundingClientRect(); this.box.scrollTop += e.top - b.top + (f.y + f.h / 2) * e.height - b.height / 2; this.box.scrollLeft += e.left - b.left + (f.x + f.w / 2) * e.width - b.width / 2;
  }
  async text(n) { const c = await (await this.doc.getPage(n)).getTextContent(); return c.items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join(''); }
  async outline() {
    const list = [];
    const walk = async (items, level) => { for (const i of items || []) { if (list.length > 1500) return; try { const d = typeof i.dest === 'string' ? await this.doc.getDestination(i.dest) : i.dest; if (d) list.push([level, i.title, (typeof d[0] === 'number' ? d[0] : await this.doc.getPageIndex(d[0])) + 1]); } catch { /* כותרת בלי יעד */ } await walk(i.items, level + 1); } };
    await walk(await this.doc.getOutline(), 0); return list;
  }
  // קטע שסומן: תמונה חדה מהמקור, והטקסט שכבר קיים בקובץ
  async region(rect) {
    let best = null, most = 0;
    for (const s of this.sheets) { const r = s.el.getBoundingClientRect(), w = Math.min(r.right, rect.right) - Math.max(r.left, rect.left), h = Math.min(r.bottom, rect.bottom) - Math.max(r.top, rect.top); if (w > 0 && h > 0 && w * h > most) { most = w * h; best = [s, r]; } }
    if (!best) return null;
    const [s, r] = best, x = Math.max(0, rect.left - r.left) / r.width, y = Math.max(0, rect.top - r.top) / r.height;
    const w = Math.min(1, (rect.right - r.left) / r.width) - x, h = Math.min(1, (rect.bottom - r.top) / r.height) - y;
    const page = await this.doc.getPage(s.n), one = page.getViewport({ scale: 1 });
    const scale = Math.min(300 / 72, Math.sqrt(12e6 / (one.width * w * one.height * h)));
    const v = page.getViewport({ scale, offsetX: -x * one.width * scale, offsetY: -y * one.height * scale });
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(one.width * w * scale)); canvas.height = Math.max(1, Math.round(one.height * h * scale));
    await page.render({ canvas, viewport: v }).promise;
    const c = await page.getTextContent();
    const text = c.items.filter((i) => { const [px, py] = one.convertToViewportPoint(i.transform[4] + i.width / 2, i.transform[5] + i.height / 2); return px >= x * one.width && px <= (x + w) * one.width && py >= y * one.height && py <= (y + h) * one.height; }).map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join('').replace(/ +/g, ' ').trim();
    return { canvas, text, page: s.n };
  }
  // הקטע שסומן כפי שהוא נראה בדף, ואחריו העמוד השלם: הטקסט שבתוך סריקות משובש, ולכן הבינה קוראת את התמונה
  async shots(rects) {
    const pages = new Map(); for (const r of rects) { const f = this.locate(r); if (!f || f.h > 0.12) continue; const o = pages.get(f.n); if (!o) pages.set(f.n, { x: f.x, y: f.y, r: f.x + f.w, b: f.y + f.h }); else Object.assign(o, { x: Math.min(o.x, f.x), y: Math.min(o.y, f.y), r: Math.max(o.r, f.x + f.w), b: Math.max(o.b, f.y + f.h) }); }
    return this.jpegs([...pages].sort((a, b) => a[0] - b[0]).slice(0, 2).map(([n, o]) => { const x = Math.max(0, o.x - 0.02), y = Math.max(0, o.y - 0.008); return { n, x, y, w: Math.min(1, o.r + 0.02) - x, h: Math.min(1, o.b + 0.008) - y }; }));
  }
  shotOf(f) { return this.jpegs([f]); }
  async jpegs(list) {
    const jpeg = async (n, f, most, q) => {
      const page = await this.doc.getPage(n), one = page.getViewport({ scale: 1 }), W = one.width * f.w, H = one.height * f.h, scale = Math.min(300 / 72, Math.sqrt(most / (W * H))), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(W * scale)); c.height = Math.max(1, Math.round(H * scale));
      await page.render({ canvas: c, viewport: page.getViewport({ scale, offsetX: -f.x * one.width * scale, offsetY: -f.y * one.height * scale }), intent: 'print' }).promise;
      let u = ''; for (const k of [q, 0.6, 0.35]) { u = c.toDataURL('image/jpeg', k).split(',')[1]; if (u.length < 2.8e6) break; } c.width = c.height = 0; return u;
    };
    const out = []; for (const f of list) out.push(await jpeg(f.n, f, 4e6, 0.85));
    if (list.length) out.push(await jpeg(list[0].n, { x: 0, y: 0, w: 1, h: 1 }, 5e6, 0.75)); return out;
  }
  close() { this.box.removeEventListener('scroll', this.onScroll); this.sizes.disconnect(); for (const s of this.sheets) this.clear(s); this.task?.destroy(); this.doc = null; }
}
export const plain = (t) => t.normalize('NFC').replace(/[\u0591-\u05bd\u05bf-\u05c7"'׳״“”’]/g, '').replace(/[\u05be-]/g, ' ').replace(/\s+/g, ' ').toLowerCase().trim();
