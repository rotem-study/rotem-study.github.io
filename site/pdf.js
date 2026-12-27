// יצירת PDF בעברית: כל עמוד מצויר על קנבס (הדפדפן מטפל בכיוון הטקסט) ונשמר כתמונה בתוך קובץ PDF
(function () {
  const W = 1488, H = 2105, M = 120, INK = '#1d1024', DIM = '#5d4d68', FONT = 'Assistant, Arial, sans-serif';
  class Doc {
    constructor(title) { this.title = title; this.pages = []; this.cv = document.createElement('canvas'); this.cv.width = W; this.cv.height = H; this.x = this.cv.getContext('2d'); this.fresh(); }
    fresh() { const x = this.x; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.direction = 'rtl'; x.textAlign = 'right'; x.textBaseline = 'alphabetic'; this.y = M; }
    async flush() {
      const x = this.x; x.font = `400 24px ${FONT}`; x.fillStyle = DIM; x.textAlign = 'right'; x.fillText(this.title, W - M, H - 60);
      x.textAlign = 'left'; x.fillText(String(this.pages.length + 1), M, H - 60); x.textAlign = 'right';
      const blob = await new Promise(r => this.cv.toBlob(r, 'image/jpeg', .85));
      this.pages.push(new Uint8Array(await blob.arrayBuffer()));
    }
    async room(h) { if (this.y + h > H - 110) { await this.flush(); this.fresh(); } }
    lines(text, font, width) {
      this.x.font = font; const out = [];
      for (const para of String(text).split('\n')) {
        let cur = '';
        for (const w of para.split(/\s+/)) { const t = cur ? cur + ' ' + w : w; if (cur && this.x.measureText(t).width > width) { out.push(cur); cur = w; } else cur = t; }
        out.push(cur);
      }
      return out;
    }
    // פסקה עם נוסחאות: מילים ונוסחאות מונחות מימין לשמאל, וגובה השורה לפי הנוסחה הגבוהה
    async mixed(t, { size, weight, color, indent, gap, keep }) {
      const x = this.x, font = `${weight} ${size}px ${FONT}`, width = W - 2 * M - indent, sp = size * .27, rows = [];
      for (const para of t.split('\n')) {
        let row = [], w = 0, glue = true; const push = b => { const s = glue && row.length ? sp : 0; if (w + s + b.w > width && row.length && glue) { rows.push(row); row = []; w = 0; b.s = 0; } else b.s = s; row.push(b); w += b.s + b.w; };
        window.Mth.parts(para).forEach((p, i) => {
          if (i % 2) { const b = window.Mth.box(p, size, x, 400), k = Math.min(1, width / b.w); push({ w: b.w * k, up: b.up * k, dn: b.dn * k, draw: (X, y) => { x.save(); x.direction = 'ltr'; x.textAlign = 'left'; x.translate(X - b.w * k, y); x.scale(k, k); b.draw(0, 0); x.restore(); } }); glue = false; return; }
          if (/^\s/.test(p)) glue = true; const ws = p.split(/\s+/).filter(Boolean);
          ws.forEach((v, j) => { if (j) glue = true; x.font = font; push({ w: x.measureText(v).width, up: size * .8, dn: size * .25, draw: (X, y) => { x.font = font; x.fillText(v, X, y); } }); });
          glue = !ws.length ? glue || /\s/.test(p) : /\s$/.test(p);
        });
        rows.push(row);
      }
      const hs = rows.map(r => [Math.max(size, ...r.map(b => b.up)) + size * .15, Math.max(size * .25, ...r.map(b => b.dn)) + size * .15]);
      await this.room(Math.min(H * .6, hs.slice(0, 3).reduce((a, h) => a + h[0] + h[1], 0) + keep));
      for (const [i, r] of rows.entries()) { const [u, d] = hs[i]; await this.room(u + d); x.fillStyle = x.strokeStyle = color; let X = W - M - indent; for (const b of r) { X -= b.s; b.draw(X, this.y + u); X -= b.w; } this.y += u + d; }
      this.y += gap;
    }
    async text(t, { size = 30, weight = 400, color = INK, indent = 0, gap = 10, keep = 0 } = {}) {
      if (String(t).includes('`')) return this.mixed(String(t), { size, weight, color, indent, gap, keep });
      const font = `${weight} ${size}px ${FONT}`, ls = this.lines(t, font, W - 2 * M - indent), lh = size * 1.4;
      await this.room(Math.min(ls.length, 3) * lh + keep);
      for (const l of ls) { await this.room(lh); this.x.font = font; this.x.fillStyle = color; this.x.fillText(l, W - M - indent, this.y + size); this.y += lh; }
      this.y += gap;
    }
    async box(t, o = {}) { // שורה עם ריבוע לסימון
      const size = o.size || 30; await this.room(size * (/\\(mat|det|sys)\{/.test(t) ? 5 : /\\frac/.test(t) ? 2.6 : 1.4));
      const x = this.x, s = size * .8, r = W - M - (o.indent || 0);
      x.strokeStyle = INK; x.lineWidth = 2.5; x.strokeRect(r - s, this.y + size * .22, s, s);
      if (o.on) { x.beginPath(); x.moveTo(r - s * .8, this.y + size * .65); x.lineTo(r - s * .55, this.y + size * .9); x.lineTo(r - s * .15, this.y + size * .38); x.stroke(); }
      await this.text(t, { ...o, indent: (o.indent || 0) + s + 16 });
    }
    async rule() { await this.room(30); this.x.fillStyle = '#d9cfe0'; this.x.fillRect(M, this.y, W - 2 * M, 2); this.y += 22; }
    async brk() { if (this.y > M + 10) { await this.flush(); this.fresh(); } }
    async save() {
      await this.flush();
      const enc = new TextEncoder(), parts = [], off = []; let pos = 0;
      const put = b => { const u = typeof b === 'string' ? enc.encode(b) : b; parts.push(u); pos += u.length; };
      const obj = (n, fn) => { off[n] = pos; put(`${n} 0 obj\n`); fn(); put('\nendobj\n'); };
      put('%PDF-1.4\n%\u00e2\u00e3\n'); const n = this.pages.length;
      obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>'));
      obj(2, () => put(`<</Type/Pages/Count ${n}/Kids[${this.pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
      this.pages.forEach((jpg, i) => {
        const a = 3 + i * 3, c = 'q 595 0 0 842 0 0 cm /I Do Q';
        obj(a, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${a + 2} 0 R>>>>/Contents ${a + 1} 0 R>>`));
        obj(a + 1, () => put(`<</Length ${c.length}>>stream\n${c}\nendstream`));
        obj(a + 2, () => { put(`<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n`); put(jpg); put('\nendstream'); });
      });
      const at = pos, N = 3 + n * 3;
      put(`xref\n0 ${N}\n0000000000 65535 f \n` + Array.from({ length: N - 1 }, (_, i) => String(off[i + 1]).padStart(10, '0') + ' 00000 n \n').join(''));
      put(`trailer<</Size ${N}/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`);
      return new Blob(parts, { type: 'application/pdf' });
    }
  }
  window.PdfDoc = Doc;
})();
