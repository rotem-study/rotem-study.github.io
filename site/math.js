// נוסחאות בתוך טקסט עברי. בין שני סימני ` כותבים נוסחה:
// x^2, x^{n+1}, a_{ij}, \frac{a}{b}, \sqrt{x}, \cbrt{x}, \bar{x}, \lim{x→0}, \mat{1,2;3,4}, \det{1,2;3,4}, \sys{שורה;שורה} (פסיק מפריד עמודות)
(function (root) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ROW = { mat: 1, det: 1, sys: 1 };
  // עץ: מחרוזת או {t, ...}
  function parse(src) {
    let i = 0;
    const group = () => { if (src[i] !== '{') return [src[i++] || '']; let d = 1, s = ++i; while (i < src.length && d) { if (src[i] === '{') d++; else if (src[i] === '}') d--; i++; } return parse(src.slice(s, d ? i : i - 1)); };
    const raw = () => { let d = 1, s = ++i; while (i < src.length && d) { if (src[i] === '{') d++; else if (src[i] === '}') d--; i++; } return src.slice(s, d ? i : i - 1); };
    const split = (s, ch) => { const out = ['']; let d = 0; for (const c of s) { if ('{('.includes(c)) d++; if ('})'.includes(c)) d--; if (c === ch && !d) out.push(''); else out[out.length - 1] += c; } return out; };
    const out = [], add = s => { if (typeof out.at(-1) === 'string') out[out.length - 1] += s; else out.push(s); };
    while (i < src.length) {
      const c = src[i], m = c === '\\' && /^\\([a-z]+)(?=\{)/.exec(src.slice(i));
      if (c === '^' || c === '_') { i++; out.push({ t: c === '^' ? 'sup' : 'sub', a: group() }); }
      else if (m) {
        i += m[0].length; const t = m[1];
        if (ROW[t]) out.push({ t, rows: split(raw(), ';').map(r => split(r, ',').map(x => parse(x.trim()))) });
        else if (t === 'frac') out.push({ t, a: group(), b: group() });
        else out.push({ t, a: group() });
      } else { add(c); i++; }
    }
    return out;
  }
  // משתנים נטויים, שמות כמו ln ו-MC ישרים, ומינוס אמיתי במקום מקף (שגם לא נשבר בסוף שורה)
  const UPRIGHT = /^(ln|log|lim|max|min|rank|MC|MR|MAD)$/;
  const vars = s => s.replace(/-/g, '\u2212').split(/([A-Za-z]+)/).filter(x => x).map(x => [x, /^[A-Za-z]/.test(x) && !UPRIGHT.test(x)]);
  const BRACE = '<svg class="br" viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true"><path d="M9 1C4 1 6 14 6 30S5 48 1 50C5 52 6 54 6 70S4 99 9 99"/></svg>';
  const html = (n, top) => n.map(x => {
    if (typeof x === 'string') return vars(x).map(([s, it]) => it ? `<i>${s}</i>` : top ? esc(s).replace(/=/g, '=<wbr>').replace(/([\w)])([+\u2212])/g, '$1<wbr>$2') : esc(s)).join('');
    if (x.rows) return `<span class="mx ${x.t}">${x.t === 'sys' ? BRACE : ''}${x.rows.map(r => `<span>${r.map(c => `<span>${html(c)}</span>`).join('')}</span>`).join('')}</span>`;
    if (x.t === 'frac') return `<span class="fr"><span>${html(x.a)}</span><span>${html(x.b)}</span></span>`;
    if (x.t === 'sup' || x.t === 'sub') return `<${x.t}>${html(x.a)}</${x.t}>`;
    if (x.t === 'lim') return `<span class="lm"><span>lim</span><span>${html(x.a)}</span></span>`;
    if (x.t === 'bar') return `<span class="ov">${html(x.a)}</span>`;
    return `<span class="rt">${x.t === 'cbrt' ? '<sup>3</sup>' : ''}√<span>${html(x.a)}</span></span>`;
  }).join('');
  // ניסוח להקראה
  const say = n => n.map(x => typeof x === 'string' ? x : x.rows ? `${{ mat: 'מטריצה', det: 'דטרמיננטה', sys: 'מערכת' }[x.t]}: ${x.rows.map(r => r.map(say).join(' , ')).join(' ; ')}` : x.t === 'frac' ? `(${say(x.a)}) חלקי (${say(x.b)})` : x.t === 'sup' ? ` בחזקת (${say(x.a)}) ` : x.t === 'sub' ? ` ${say(x.a)} ` : x.t === 'lim' ? `גבול כאשר ${say(x.a)} של ` : x.t === 'bar' ? `${say(x.a)} גג` : `${x.t === 'cbrt' ? 'שורש שלישי' : 'שורש'} של (${say(x.a)})`).join('');
  const parts = s => String(s ?? '').split('`');
  const toHTML = s => {
    const p = parts(s), J = '\u2060'; // מחבר בלתי נראה: סימן פיסוק נשאר צמוד לנוסחה
    return p.map((x, i) => i % 2 ? `<span class="mth" dir="ltr" role="img" aria-label="${esc(say(parse(x)))}">${html(parse(x), x.length > 34)}</span>` : (i && /^\S/.test(x) ? J : '') + esc(x) + (i < p.length - 1 && /\S$/.test(x) ? J : '')).join('');
  };

  /* ---------- ציור על קנבס, עבור ה-PDF ---------- */
  const F = (z, it, w) => `${it ? 'italic ' : ''}${w || 400} ${z}px "Cambria Math", "STIX Two Text", "Times New Roman", serif`;
  // מחזיר {w, up, dn, draw(x, y)}: y הוא קו הבסיס
  function box(n, z, x, wt) {
    const bs = n.map(e => one(e, z, x, wt));
    return { w: bs.reduce((a, b) => a + b.w, 0), up: Math.max(z * .75, ...bs.map(b => b.up)), dn: Math.max(z * .22, ...bs.map(b => b.dn)), draw(X, Y) { for (const b of bs) { b.draw(X, Y); X += b.w; } } };
  }
  function one(e, z, x, wt) {
    const line = (...p) => { x.lineWidth = Math.max(1.4, z / 18); x.beginPath(); p.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke(); };
    if (typeof e === 'string') {
      const v = vars(e).map(([s, it]) => { x.font = F(z, it, wt); return [s, it, x.measureText(s).width + (it ? z * .03 : 0)]; });
      return { w: v.reduce((a, b) => a + b[2], 0), up: z * .75, dn: z * .22, draw(X, Y) { for (const [s, it, w] of v) { x.font = F(z, it, wt); x.fillText(s, X, Y); X += w; } } };
    }
    if (e.rows) {
      const c = e.rows.map(r => r.map(k => box(k, z * .95, x, wt))), n = Math.max(...c.map(r => r.length)), gap = z * .6;
      const W = [...Array(n)].map((_, i) => Math.max(0, ...c.map(r => r[i]?.w || 0))), H = c.map(r => Math.max(...r.map(k => k.up)) + Math.max(...r.map(k => k.dn)) + z * .22);
      const h = H.reduce((a, b) => a + b, 0), pad = z * .45, inner = W.reduce((a, b) => a + b, 0) + gap * (n - 1), sys = e.t === 'sys', mid = z * .27;
      return { w: inner + pad * (sys ? 1.4 : 2) + z * .1, up: h / 2 + mid, dn: h / 2 - mid, draw(X, Y) {
        const t = Y - h / 2 - mid, b = t + h, r = X + inner + pad * 2, q = z * .2, m = (t + b) / 2;
        if (e.t === 'det') { line([X + q, t], [X + q, b]); line([r - q, t], [r - q, b]); }
        else if (sys) line([X + q * 1.6, t], [X + q, t + q], [X + q, m - q], [X + q * .3, m], [X + q, m + q], [X + q, b - q], [X + q * 1.6, b]);
        else for (const [a, s] of [[X + q, 1], [r - q, -1]]) line([a + s * q * .8, t], [a, t + q], [a, b - q], [a + s * q * .8, b]);
        let y = t; c.forEach((row, i) => { let cx = X + pad * (sys ? 1.3 : 1); const base = y + z * .11 + Math.max(...row.map(k => k.up)); row.forEach((k, j) => { k.draw(sys ? cx : cx + (W[j] - k.w) / 2, base); cx += W[j] + gap; }); y += H[i]; });
      } };
    }
    if (e.t === 'frac') {
      const a = box(e.a, z * .82, x, wt), b = box(e.b, z * .82, x, wt), w = Math.max(a.w, b.w) + z * .3, m = z * .27, g = z * .12;
      return { w: w + z * .12, up: a.up + a.dn + m + g, dn: b.up + b.dn - m + g, draw(X, Y) { X += z * .06; a.draw(X + (w - a.w) / 2, Y - m - g - a.dn); line([X, Y - m], [X + w, Y - m]); b.draw(X + (w - b.w) / 2, Y - m + g + b.up); } };
    }
    if (e.t === 'sup' || e.t === 'sub') { const a = box(e.a, z * .7, x, wt), d = e.t === 'sup' ? -z * .42 : z * .18; return { w: a.w + z * .04, up: a.up - d, dn: a.dn + d, draw(X, Y) { a.draw(X, Y + d); } }; }
    if (e.t === 'lim') { const a = box(['lim'], z, x, wt), b = box(e.a, z * .6, x, wt), w = Math.max(a.w, b.w); return { w: w + z * .18, up: a.up, dn: z * .1 + b.up + b.dn, draw(X, Y) { a.draw(X + (w - a.w) / 2, Y); b.draw(X + (w - b.w) / 2, Y + z * .1 + b.up); } }; }
    if (e.t === 'bar') { const a = box(e.a, z, x, wt), up = /^[a-z]$/.test(e.a[0]) ? z * .56 : z * .76; return { w: a.w, up: Math.max(a.up, up + z * .06), dn: a.dn, draw(X, Y) { a.draw(X, Y); line([X + z * .04, Y - up], [X + a.w, Y - up]); } }; }
    const a = box(e.a, z, x, wt), k = z * .5 + (e.t === 'cbrt' ? z * .12 : 0);
    return { w: k + a.w + z * .12, up: a.up + z * .12, dn: a.dn, draw(X, Y) {
      const t = Y - a.up - z * .06; line([X + k - z * .45, Y - z * .25], [X + k - z * .34, Y - z * .3], [X + k - z * .18, Y + a.dn * .8], [X + k, t], [X + k + a.w + z * .06, t]);
      if (e.t === 'cbrt') { x.font = F(z * .5, false, wt); x.fillText('3', X, Y - z * .5); } a.draw(X + k + z * .02, Y);
    } };
  }
  root.Mth = { html: toHTML, parts, box: (s, z, x, wt) => box(parse(s), z, x, wt) };
})(typeof window === 'undefined' ? globalThis : window);
if (typeof module !== 'undefined') module.exports = globalThis.Mth;
