// ספריית הקבצים: רשימה לפי קורס, הורדה לאופליין, וצפייה ב-PDF בתוך האפליקציה
window.Library = (() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mb = n => n < 1e6 ? 'פחות מ-1MB' : `${Math.round(n / 1e6)}MB`, WHY = { offline: 'הקובץ עוד לא ירד למכשיר הזה, וכרגע אין אינטרנט.', full: 'אין מספיק מקום פנוי במכשיר.', missing: 'הקובץ לא נמצא בשרת.' };
  let have = new Set(), job = null, change = () => {};
  const ids = f => f.orig ? [f.id, f.orig] : [f.id], on = f => ids(f).every(i => have.has(i));
  const refresh = async () => { try { have = await window.Platform.lib.have(); } catch { /* אין מטמון */ } change(); };
  function html(files, courses, color) {
    return courses.map(c => {
      const l = files.filter(f => f.c === c.id).sort((a, b) => a.o - b.o), miss = l.filter(f => !on(f)); if (!l.length) return '';
      const groups = [...new Set(l.map(f => f.g))], busy = job?.c === c.id;
      return `<details class="card course" id="lib-${esc(c.id)}"><summary><i class="dot" style="--c:${color(c.id)}"></i><b>${esc(c.name)}</b><span class="dim">${busy ? `יורד, ${job.done} מתוך ${job.all}` : miss.length ? `${l.length} קבצים` : 'הכול במכשיר'}</span></summary>
      <p class="row">${busy ? '<button data-act="libStop">עצירה</button>' : miss.length ? `<button class="pri" data-act="libGet" data-id="${esc(c.id)}" ${job ? 'disabled' : ''}>הורדה לאופליין, ${mb(miss.reduce((a, f) => a + f.n, 0))}</button>` : ''}${l.some(f => ids(f).some(i => have.has(i))) && !busy ? `<button data-act="libDrop" data-id="${esc(c.id)}">פינוי מהמכשיר</button>` : ''}</p>
      ${groups.map(g => `<h3>${esc(g)}</h3><ul class="files">${l.filter(f => f.g === g).map(f => `<li><button data-act="libOpen" data-id="${f.id}"><span>${esc(f.t)}</span><small>${f.p ? `${f.p === 1 ? 'עמוד אחד' : f.p + ' עמ׳'}` : esc(f.x)}${on(f) ? ', במכשיר' : ''}</small></button></li>`).join('')}</ul>`).join('')}</details>`;
    }).join('');
  }
  async function get(files, c, say) {
    const l = files.filter(f => f.c === c && !on(f)).flatMap(ids).filter(i => !have.has(i)); job = { c, done: 0, all: l.length }; const mine = job; change();
    try { let k = 0; await Promise.all([0, 1, 2].map(async () => { while (k < l.length && job === mine) { const id = l[k++]; await window.Platform.lib.fetch(id); have.add(id); mine.done++; if (job === mine) change(); } })); if (job === mine) say('הקבצים במכשיר, ונפתחים גם בלי אינטרנט.'); }
    catch (e) { say(e?.code === 'offline' ? 'ההורדה נעצרה כי אין אינטרנט. מה שכבר ירד נשמר.' : WHY[e?.code] || 'ההורדה נעצרה. נסי שוב.'); }
    if (job === mine) job = null; refresh();
  }
  const stop = () => { job = null; change(); };
  const drop = async (files, c) => { await window.Platform.lib.drop(files.filter(f => f.c === c).flatMap(ids)); refresh(); };

  let pdfjs;
  async function load(id) {
    const data = await window.Platform.lib.open(id);
    if (!pdfjs) { pdfjs = await import(new URL('pdfjs/pdf.min.mjs', location.href)); pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.mjs', location.href).href; }
    const base = new URL('pdfjs/', location.href).href; return pdfjs.getDocument({ data, standardFontDataUrl: base + 'fonts/', wasmUrl: base + 'wasm/', isEvalSupported: false }).promise;
  }
  // תמונה של עמוד, או של חלק ממנו (box = [x,y,w,h] כחלקים של העמוד), לתוך הכפתור שליד התשובה. התמונות האחרונות נשמרות בזיכרון
  const shots = new Map(); let last = null;
  async function shot(f, p, box, el) {
    if (!f) return; const key = [f.id, p, box].join(':'), put = x => { if (el.isConnected) el.replaceChildren(...[].concat(x)); };
    if (shots.get(key) instanceof HTMLCanvasElement) return put(shots.get(key));
    if (!shots.has(key)) shots.set(key, (async () => {
      if (last?.id !== f.id) { const old = last; last = { id: f.id, doc: load(f.id) }; old?.doc.then(d => d.loadingTask.destroy(), () => {}); }
      const pg = await (await last.doc).getPage(p), v1 = pg.getViewport({ scale: 1 }), [x, y, w, h] = box || [0, 0, 1, 1], k = Math.min(1600, 760 * Math.min(devicePixelRatio || 1, 2)) / (v1.width * w), v = pg.getViewport({ scale: k, offsetX: -x * v1.width * k, offsetY: -y * v1.height * k }), c = document.createElement('canvas');
      c.width = Math.round(v1.width * w * k); c.height = Math.round(v1.height * h * k); await pg.render({ canvas: c, viewport: v }).promise; pg.cleanup(); return c;
    })());
    try { const c = await shots.get(key); shots.set(key, c); if (shots.size > 12) shots.delete(shots.keys().next().value); put(c); if (!have.has(f.id)) have.add(f.id); }
    catch (e) { shots.delete(key); if (last?.id === f.id) { last = null; if (!e?.code) console.error(e); } const s = document.createElement('span'); s.textContent = e?.code === 'offline' ? 'אין אינטרנט, והמסמך עוד לא ירד למכשיר. מורידים את הקורס בלשונית "עוד", תחת "הקבצים שלי".' : WHY[e?.code] || 'לא הצלחתי להציג את העמוד.'; put(s); }
  }
  async function open(f, say, page) {
    const d = document.createElement('dialog'); d.className = 'viewer'; d.setAttribute('aria-label', f.t);
    d.innerHTML = `<header><b>${esc(f.t)}</b><span id="vPage" class="dim"></span><button data-v="-" aria-label="הקטנה">−</button><button data-v="+" aria-label="הגדלה">+</button><button data-v="s">שמירת עותק</button><button data-v="x" class="pri">סגירה</button></header><div class="pages" tabindex="0"><p class="dim">פותח את הקובץ.</p></div>`;
    document.body.append(d); d.showModal();
    const box = d.querySelector('.pages'); let doc, zoom = 1, seen, alive = true;
    d.onclose = () => { alive = false; seen?.disconnect(); doc?.loadingTask.destroy(); d.remove(); refresh(); };
    d.onclick = async e => { const v = e.target.dataset?.v; if (v === 'x') d.close(); if (v === '+' || v === '-') { zoom = Math.min(4, Math.max(.5, zoom * (v === '+' ? 1.25 : .8))); draw(); } if (v === 's') { try { await window.claude.use('downloads').then(async x => x.save({ filename: `${f.t}.${f.orig ? f.x : 'pdf'}`, data: new Blob([await window.Platform.lib.open(f.orig || f.id)]) })); } catch { say('השמירה לא הצליחה.'); } } };
    async function draw() {
      const at = box.scrollHeight ? box.scrollTop / box.scrollHeight : 0; seen?.disconnect(); box.textContent = '';
      const first = (await doc.getPage(1)).getViewport({ scale: 1 }), w = Math.min(box.clientWidth - 16, 1100) * zoom; if (!alive) return;
      const paint = async el => { if (el.dataset.on) return; el.dataset.on = 1; try { const pg = await doc.getPage(+el.dataset.n), v1 = pg.getViewport({ scale: 1 }), px = Math.min(devicePixelRatio || 1, 2, 3000 / w), v = pg.getViewport({ scale: w / v1.width * px }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height; el.style.aspectRatio = `${v1.width}/${v1.height}`; await pg.render({ canvas: c, viewport: v }).promise; if (el.dataset.on) el.replaceChildren(c); pg.cleanup(); } catch (e) { if (alive) console.error(e); } };
      seen = new IntersectionObserver(es => { for (const e of es) { if (e.isIntersecting) paint(e.target); else if (e.target.dataset.on) { delete e.target.dataset.on; e.target.replaceChildren(); } } }, { root: box, rootMargin: '900px' });
      for (let n = 1; n <= doc.numPages; n++) { const el = document.createElement('div'); el.dataset.n = n; el.style.cssText = `width:${w}px;aspect-ratio:${first.width}/${first.height}`; box.append(el); seen.observe(el); }
      box.scrollTop = at * box.scrollHeight; count();
    }
    const count = () => { const h = box.firstElementChild?.offsetHeight + 10; d.querySelector('#vPage').textContent = `עמ׳ ${Math.min(doc.numPages, Math.floor((box.scrollTop + Math.min(box.clientHeight, h) / 2) / h) + 1)} מתוך ${doc.numPages}`; };
    box.onscroll = () => doc && count();
    try {
      doc = await load(f.id); if (!alive) return doc.loadingTask.destroy();
      await draw(); const at = page > 1 && box.children[page - 1]; if (at) box.scrollTop = at.offsetTop - box.offsetTop - 8; box.focus({ preventScroll: true }); count();
    } catch (e) { console.error(e); if (alive) d.close(); say(WHY[e?.code] || 'לא הצלחתי לפתוח את הקובץ.'); }
  }
  return { html, get, stop, drop, open, shot, refresh, onChange: f => { change = f; } };
})();
