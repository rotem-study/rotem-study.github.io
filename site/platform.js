// שכבת הפלטפורמה: שמירה במכשיר (IndexedDB), סנכרון בין מכשירים, יומן לקריאה בלבד, הורדות והתקנה.
// app.js מדבר רק עם window.claude.use(...), כך שאותו קוד רץ גם כאן וגם בתצוגה המקדימה.
{
const LOCAL_ONLY = p => p.startsWith('content/') || p === 'meta/calendar'; // לא נשלח לשרת
const $ = s => document.querySelector(s);
const recs = new Map(); // path -> {v,t,dirty,pack}
const subs = {};
let idb = null, sys = { since: 0, packAt: 0, code: null, last: 0 }, cfg = null, installEvt = null;

/* ---------- שמירה במכשיר ---------- */
const openDb = () => new Promise((ok, no) => { const r = indexedDB.open('study', 1); r.onupgradeneeded = () => { r.result.createObjectStore('docs'); r.result.createObjectStore('sys'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = (store, mode, fn) => new Promise((ok, no) => { const t = idb.transaction(store, mode), out = fn(t.objectStore(store)); t.oncomplete = () => ok(out?.result); t.onerror = t.onabort = () => no(t.error); });
const saveSys = () => tx('sys', 'readwrite', s => s.put(sys, 'sys'));
async function load() {
  idb = await openDb(); navigator.storage?.persist?.().catch(() => {});
  const [keys, vals] = await Promise.all([tx('docs', 'readonly', s => s.getAllKeys()), tx('docs', 'readonly', s => s.getAll())]);
  keys.forEach((k, i) => recs.set(k, vals[i]));
  sys = { ...sys, ...(await tx('sys', 'readonly', s => s.get('sys')) || {}) };
}
const chan = 'BroadcastChannel' in self ? new BroadcastChannel('study') : null;
async function commit(list, quiet) { // list: [[path, rec]]
  if (!list.length) return;
  await tx('docs', 'readwrite', s => { for (const [p, r] of list) r ? s.put(r, p) : s.delete(p); });
  for (const [p, r] of list) r ? recs.set(p, r) : recs.delete(p);
  if (!quiet) chan?.postMessage(list);
  for (const c of new Set(list.map(([p]) => p.split('/')[0]))) emit(c);
}
if (chan) chan.onmessage = e => { for (const [p, r] of e.data) r ? recs.set(p, r) : recs.delete(p); for (const c of new Set(e.data.map(([p]) => p.split('/')[0]))) emit(c); };

const snap = c => { const docs = []; for (const [p, r] of recs) if (p.startsWith(c + '/') && r.v !== null) docs.push({ id: p.slice(c.length + 1), exists: true, data: () => r.v }); return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false } }; };
const emit = c => (subs[c] || []).forEach(f => f(snap(c)));
const write = async (p, v) => { await commit([[p, { v, t: Date.now(), dirty: !LOCAL_ONLY(p) }]]); status(); if (!LOCAL_ONLY(p)) syncSoon(); };
const db = {
  collection: c => ({ onSnapshot: f => { (subs[c] ||= []).push(f); queueMicrotask(() => f(snap(c))); return () => { subs[c] = subs[c].filter(x => x !== f); }; } }),
  doc: p => ({ set: v => write(p, structuredClone(v)), delete: () => write(p, null) })
};

/* ---------- קוד אישי וחומר מוצפן ---------- */
const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
function parseCode(s) {
  try { const o = JSON.parse(new TextDecoder().decode(b64(String(s).trim().replace(/^.*#k=/, '')))); return o.k && b64(o.k).length === 32 && (!o.u || /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(o.u)) ? o : null; } catch { return null; }
}
// קוד חיבור מ-Apps Script: כתובת וסוד, בלי מפתח החומר. מתאחד עם המפתח שכבר במכשיר
const toCode = o => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function linkCode(s) { try { const o = JSON.parse(new TextDecoder().decode(b64(String(s).trim()))); return !o.k && o.u && o.t ? o : null; } catch { return null; } }
async function decrypt(file, k) {
  const key = await crypto.subtle.importKey('raw', b64(k), 'AES-GCM', false, ['decrypt']);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(file.iv) }, key, b64(file.data))));
}
async function loadPack() {
  let file; try { const r = await fetch('data/content.enc'); if (!r.ok) return; file = await r.json(); } catch { return; }
  if (file.at === sys.packAt) return;
  const pack = await decrypt(file, cfg.k), list = [];
  for (const [p, v] of Object.entries(pack.docs)) { const old = recs.get(p); if (!old || old.pack) list.push([p, { v, t: 1, pack: true }]); }
  for (const [p, r] of recs) if (r.pack && !(p in pack.docs)) list.push([p, null]); // ירד מהחומר ולא נערך
  await commit(list); sys.packAt = file.at; await saveSys();
}

/* ---------- סנכרון ---------- */
async function call(body) {
  if (!cfg?.u) throw { code: 'server_not_connected' };
  if (!navigator.onLine) throw { code: 'offline' };
  let r; try { r = await fetch(cfg.u, { method: 'POST', body: JSON.stringify({ ...body, token: cfg.t }) }); } catch { throw { code: 'offline' }; } // גוף טקסט פשוט: בלי בקשת CORS מקדימה
  let j; try { j = await r.json(); } catch { throw { code: 'server' }; }
  if (!j.ok) throw { code: j.error || 'server' };
  return j;
}
let syncing = false, again = false, timer, problem = '';
const syncSoon = () => { clearTimeout(timer); timer = setTimeout(sync, 1500); };
async function sync() {
  if (!cfg?.u) return status();
  if (syncing) { again = true; return; }
  syncing = true; problem = '';
  try {
    let more = true;
    while (more) {
      const sent = [...recs].filter(([, r]) => r.dirty).slice(0, 60);
      const j = await call({ action: 'sync', since: sys.since, changes: sent.map(([p, r]) => ({ p, v: r.v, t: r.t })) });
      if (j.rev < sys.since) { // השרת אופס: שולחים אליו הכול מחדש
        sys.since = 0; await commit([...recs].filter(([p, r]) => !r.pack && !LOCAL_ONLY(p)).map(([p, r]) => [p, { ...r, dirty: true }])); continue;
      }
      const list = [];
      for (const [p, r] of sent) { const now = recs.get(p); if (now && now.t === r.t) { const { dirty, ...x } = now; list.push([p, x]); } }
      await commit(list);
      const inc = [];
      for (const c of j.changes) { const cur = recs.get(c.p), m = window.mergeRec(c.p, cur, { v: c.v, t: c.t }); if (!cur || JSON.stringify(m.v) !== JSON.stringify(cur.v) || m.t !== cur.t) inc.push([c.p, { v: m.v, t: m.t, ...(cur?.dirty ? { dirty: true } : {}) }]); }
      await commit(inc);
      sys.since = j.rev; sys.last = Date.now(); await saveSys();
      more = [...recs].some(([, r]) => r.dirty);
    }
  } catch (e) { problem = e?.code || 'server'; if (!e?.code) console.error(e); }
  syncing = false; status(); if (again) { again = false; syncSoon(); }
}
function status() {
  if (!cfg) return; // המכשיר עוד לא נפתח עם קוד
  const el = $('#sync'), wait = [...recs.values()].filter(r => r.dirty).length; el.hidden = false;
  el.textContent = !cfg?.u ? 'שמור במכשיר' : problem === 'auth' ? 'הקוד לא התקבל' : !navigator.onLine || problem === 'offline' ? (wait ? 'אין אינטרנט, יסונכרן אחר כך' : 'אין אינטרנט') : problem ? 'הסנכרון נכשל, לנסות שוב' : wait || syncing ? 'מסנכרן' : 'מסונכרן';
}

/* ---------- מה ש-app.js מקבל ---------- */
const downloads = { save: async ({ filename, data }) => { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: filename.endsWith('.ics') ? 'text/calendar' : 'application/octet-stream' })), a = document.createElement('a'); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return { status: 'saved' }; } };
const mcp = { callTool: async (_s, _t, i) => ({ payload: await call({ action: 'calendar', from: i.startTime.slice(0, 10), to: i.endTime.slice(0, 10) }) }) };
const desktop = { install: { state: async () => installEvt ? 'available' : 'unavailable', request: async () => { await installEvt?.prompt(); installEvt = null; dispatchEvent(new Event('platform-change')); } } };
window.claude = { use: async n => ({ db, downloads, desktop, mcp: cfg?.u ? mcp : null })[n] ?? null };
window.Platform = { standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, ios: /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) };
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; dispatchEvent(new Event('platform-change')); });
addEventListener('online', sync); addEventListener('offline', status);
document.addEventListener('visibilitychange', () => { if (!document.hidden && idb) sync(); });
setInterval(() => { if (!document.hidden && idb) sync(); }, 60000);

/* ---------- פתיחה ---------- */
function setup(msg) {
  $('#nav').hidden = true;
  $('#view').innerHTML = `<section class="hero band"><form id="codeForm" class="stack" style="max-width:560px"><h1>פתיחה במכשיר הזה</h1><p>הדביקי את הקוד האישי שלך. צריך לעשות את זה פעם אחת בכל מכשיר.</p><label>קוד אישי<input id="code" autocomplete="off" spellcheck="false" dir="ltr" style="color:var(--ink)"></label><p id="codeMsg" role="alert"></p><button class="pri" type="submit">פתיחה</button></form></section>`;
  $('#codeMsg').textContent = msg || '';
  $('#codeForm').onsubmit = async ev => {
    ev.preventDefault(); const raw = $('#code').value;
    if (linkCode(raw)) $('#codeMsg').textContent = 'זה קוד החיבור לסנכרון. פתחי קודם עם הקוד האישי, ואז הדביקי אותו בחלון המכשיר.';
    else if (!await accept(raw)) $('#codeMsg').textContent = 'הקוד לא תקין או לא מלא. העתיקי אותו שוב, מההתחלה ועד הסוף.';
  };
}
async function accept(raw) {
  const c = parseCode(raw); if (!c) return false;
  cfg = c;
  try { await loadPack(); } catch { cfg = null; return false; }
  sys.code = raw.trim().replace(/^.*#k=/, ''); await saveSys(); run(); return true;
}
/* ---------- חלון המכשיר: מצב סנכרון, החלפת קוד וניתוק ---------- */
function device() {
  const d = document.createElement('dialog'), wait = [...recs.values()].filter(r => r.dirty).length; d.setAttribute('aria-labelledby', 'devT');
  d.innerHTML = `<form class="stack" id="devForm"><h2 id="devT">המכשיר הזה</h2><p>${cfg.u ? (sys.last ? `סונכרן לאחרונה ב-${new Date(sys.last).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })}.` : 'עוד לא סונכרן.') : 'הסימונים נשמרים רק במכשיר הזה. סנכרון בין מכשירים עוד לא הופעל.'}</p>
  <label>${cfg.u ? 'קוד אישי חדש' : 'קוד חיבור או קוד אישי חדש'}<input id="devCode" autocomplete="off" spellcheck="false" dir="ltr"></label><p id="devMsg" role="alert"></p>
  <div class="row"><button class="pri" type="submit">${cfg.u ? 'החלפת קוד' : 'שמירת הקוד'}</button><button type="button" id="devShow">העתקת הקוד למכשיר נוסף</button>${cfg.u ? '<button type="button" id="devSync">סנכרון עכשיו</button>' : ''}<button type="button" id="devOut">ניתוק המכשיר</button><button type="button" id="devX">סגירה</button></div></form>`;
  const q = i => d.querySelector(i), msg = t => { q('#devMsg').textContent = t; };
  document.body.append(d); d.onclose = () => d.remove(); d.showModal();
  q('#devShow').onclick = async () => { try { await navigator.clipboard.writeText(toCode(cfg)); msg('הקוד האישי הועתק. הדביקי אותו במכשיר השני, ואל תשלחי אותו לאף אחד.'); } catch { q('#devCode').value = toCode(cfg); q('#devCode').select(); msg('הקוד מופיע בשדה. העתיקי אותו למכשיר השני.'); } };
  q('#devX').onclick = () => d.close();
  if (cfg.u) q('#devSync').onclick = () => { d.close(); sync(); };
  q('#devForm').onsubmit = async e => {
    e.preventDefault(); const old = cfg, typed = q('#devCode').value, link = linkCode(typed), raw = link ? toCode({ v: 1, u: link.u, t: link.t, k: old.k }) : typed, c = parseCode(raw);
    if (c) { cfg = c; try { sys.packAt = 0; await loadPack(); } catch { cfg = old; return msg('הקוד לא מתאים לחומר. בדקי שהעתקת את הקוד החדש.'); } sys.code = raw.trim().replace(/^.*#k=/, ''); if (c.u !== old.u) sys.since = 0; await saveSys(); location.reload(); } else msg('הקוד לא תקין או לא מלא. העתיקי אותו שוב, מההתחלה ועד הסוף.');
  };
  let sure = false;
  q('#devOut').onclick = async () => {
    if (!sure) { sure = true; q('#devOut').textContent = 'כן, למחוק מהמכשיר'; return msg(cfg.u && !wait ? 'הקוד והנתונים יימחקו מהמכשיר הזה. העותק המסונכרן נשאר.' : 'הקוד, הסימונים והשינויים בלו"ז יימחקו מהמכשיר הזה, ואין להם עותק אחר.'); }
    await tx('docs', 'readwrite', s => { s.clear(); }); await tx('sys', 'readwrite', s => { s.clear(); }); location.reload();
  };
}
let ran = false;
function run() { if (ran) return; ran = true; $('#nav').hidden = false; const s = document.createElement('script'); s.src = 'app.js'; document.body.append(s); $('#sync').onclick = device; status(); sync(); }
(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.error(e));
  try { await load(); } catch { $('#view').innerHTML = '<section class="band"><h1>הדפדפן לא מאפשר לשמור נתונים</h1><p>נסי לצאת ממצב גלישה בסתר.</p></section>'; return; }
  const link = location.hash.startsWith('#k=') ? location.hash : '';
  if (link) { history.replaceState(null, '', location.pathname); if (await accept(link)) return; return setup('הקישור לא תקין. אפשר להדביק את הקוד כאן.'); }
  cfg = sys.code ? parseCode(sys.code) : null;
  if (!cfg) return setup();
  run(); loadPack().catch(e => console.error(e));
})();
}
