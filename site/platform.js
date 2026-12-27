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
if (chan) chan.onmessage = e => { if (e.data === 'code') return location.reload(); for (const [p, r] of e.data) r ? recs.set(p, r) : recs.delete(p); for (const c of new Set(e.data.map(([p]) => p.split('/')[0]))) emit(c); };

const snap = c => { const docs = []; for (const [p, r] of recs) if (p.startsWith(c + '/') && r.v !== null) docs.push({ id: p.slice(c.length + 1), exists: true, data: () => r.v }); return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false } }; };
const emit = c => (subs[c] || []).forEach(f => f(snap(c)));
const write = async (p, v) => { await commit([[p, { v, t: Date.now(), dirty: !LOCAL_ONLY(p) }]]); status(); if (!LOCAL_ONLY(p)) syncSoon(); };
const db = {
  collection: c => ({ onSnapshot: f => { (subs[c] ||= []).push(f); queueMicrotask(() => f(snap(c))); return () => { subs[c] = subs[c].filter(x => x !== f); }; } }),
  doc: p => ({ set: v => write(p, structuredClone(v)), delete: () => write(p, null) })
};

/* ---------- קוד אישי וחומר מוצפן ---------- */
const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const toCode = o => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// מה ששמור במכשיר: {k: מפתח החומר, t: הסוד של הסנכרון}. אפשר להדביק אותו גם ידנית, אם הקוד הקצר לא זמין
function parseCode(s) {
  try { const o = JSON.parse(new TextDecoder().decode(b64(String(s).trim().replace(/^.*#k=/, '')))); return o.k && b64(o.k).length === 32 ? { v: 1, k: o.k, ...(o.t ? { t: o.t } : {}) } : null; } catch { return null; }
}
const tidy = s => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase(); // אותו קוד מכל מקלדת
async function decrypt(file, k) {
  const key = await crypto.subtle.importKey('raw', b64(k), 'AES-GCM', false, ['decrypt']);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(file.iv) }, key, b64(file.data))));
}
async function loadPack() {
  let file; try { const r = await fetch('data/content.enc'); if (!r.ok) return; file = await r.json(); } catch { return; }
  if (file.at === sys.packAt) return;
  const pack = await decrypt(file, cfg.k), list = [];
  for (const [p, v] of Object.entries(pack.docs)) { const old = recs.get(p); if (!old || old.pack) list.push([p, { v, t: Math.round(file.at / 1e4), pack: true, ...(LOCAL_ONLY(p) ? {} : { dirty: true }) }]); } // תאריך קדום: כל עריכה גוברת. נשלח לשרת, כי הוא מתאים את הלו"ז ליומן
  for (const [p, r] of recs) if (r.pack && !(p in pack.docs)) list.push([p, null]); // ירד מהחומר ולא נערך
  await commit(list); sys.packAt = file.at; await saveSys(); if (ran) syncSoon();
}

/* ---------- סנכרון ---------- */
async function post(body) {
  if (!window.SERVER) throw { code: 'server_not_connected' };
  if (!navigator.onLine) throw { code: 'offline' };
  let r; try { r = await fetch(window.SERVER, { method: 'POST', body: JSON.stringify(body) }); } catch { throw { code: 'offline' }; } // גוף טקסט פשוט: בלי בקשת CORS מקדימה
  let j; try { j = await r.json(); } catch { throw { code: 'server' }; }
  if (!j.ok) throw { code: j.error || 'server', left: j.left };
  return j;
}
const call = async body => { if (!cfg?.t) throw { code: 'server_not_connected' }; return post({ ...body, token: cfg.t }); };
let syncing = false, again = false, timer, problem = '';
const syncSoon = () => { clearTimeout(timer); timer = setTimeout(sync, 1500); };
async function sync() {
  if (!cfg?.t) return status();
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
// מבקש מהשרת לבדוק את היומן ולהתאים את הלו"ז עכשיו, במקום לחכות לסריקה של כל שעה
let adapting = false;
async function adapt() {
  if (!cfg?.t || adapting || !navigator.onLine) return; adapting = true;
  try {
    await sync(); for (let i = 0; i < 40 && (syncing || [...recs.values()].some(r => r.dirty)) && !problem; i++) await new Promise(r => setTimeout(r, 500)); // השרת צריך לוח שלם
    if (!problem) { await call({ action: 'adapt' }); await sync(); }
  } catch (e) { if (!e?.code) console.error(e); }
  adapting = false;
}
/* ---------- התראות: רק מהאפליקציה המותקנת ---------- */
const subOf = s => { const j = s.toJSON(); return { e: s.endpoint, p: j.keys.p256dh, a: j.keys.auth }; };
const push = {
  state() { if (!cfg?.t || !window.PUSH_KEY) return 'none'; if (!window.Platform.standalone) return 'install'; if (!('PushManager' in window) || !('Notification' in window)) return 'none'; return Notification.permission === 'denied' ? 'denied' : sys.push && Notification.permission === 'granted' ? 'on' : 'off'; },
  async on() {
    if (await Notification.requestPermission() !== 'granted') throw { code: 'denied' };
    const w = await navigator.serviceWorker.ready, key = b64(window.PUSH_KEY); let s = await w.pushManager.getSubscription();
    if (s && toHex(s.options.applicationServerKey) !== toHex(key)) { await s.unsubscribe(); s = null; }
    s ||= await w.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await call({ action: 'push', sub: subOf(s) }); sys.push = s.endpoint; await saveSys();
  },
  async off() { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); await call({ action: 'push', off: sys.push }); await s?.unsubscribe(); sys.push = null; await saveSys(); },
  test: () => call({ action: 'pushtest', e: sys.push }),
  async keep() { // הדפדפן מחליף לפעמים את הכתובת
    if (!sys.push || push.state() !== 'on' || !navigator.onLine) return; const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (!s) { const old = sys.push; sys.push = null; await saveSys(); return call({ action: 'push', off: old }); }
    if (s.endpoint !== sys.push) { await call({ action: 'push', sub: subOf(s), off: sys.push }); sys.push = s.endpoint; await saveSys(); }
  }
};
const toHex = b => [...new Uint8Array(b || 0)].map(x => x.toString(16).padStart(2, '0')).join('');
navigator.serviceWorker?.addEventListener('message', e => { if (/^#\w+$/.test(e.data?.go || '')) location.hash = e.data.go; });
function status() {
  if (!cfg) return; // המכשיר עוד לא נפתח עם קוד
  const el = $('#sync'), wait = [...recs.values()].filter(r => r.dirty).length; el.hidden = false;
  el.textContent = !cfg?.t ? 'שמור במכשיר' : problem === 'auth' ? 'הקוד לא התקבל' : !navigator.onLine || problem === 'offline' ? (wait ? 'אין אינטרנט, יסונכרן אחר כך' : 'אין אינטרנט') : problem ? 'הסנכרון נכשל, לנסות שוב' : wait || syncing ? 'מסנכרן' : 'מסונכרן';
}

/* ---------- ספריית הקבצים: נשמרת במכשיר מוצפנת, ומפוענחת רק בפתיחה ---------- */
const libUrl = id => new URL('library/' + id, location.href).href, libBox = () => caches.open('library');
const lib = {
  have: async () => new Set((await (await libBox()).keys()).map(r => r.url.split('/').pop())),
  async fetch(id) { const c = await libBox(); let r = await c.match(libUrl(id)); if (r) return r; if (!navigator.onLine) throw { code: 'offline' }; try { r = await fetch(libUrl(id), { cache: 'no-store' }); } catch { throw { code: 'offline' }; } if (!r.ok) throw { code: 'missing' }; try { await c.put(libUrl(id), r.clone()); } catch { throw { code: 'full' }; } return r; },
  async open(id) { const b = new Uint8Array(await (await lib.fetch(id)).arrayBuffer()), key = await crypto.subtle.importKey('raw', b64(cfg.k), 'AES-GCM', false, ['decrypt']); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12))); },
  drop: async ids => { const c = await libBox(); for (const id of ids) await c.delete(libUrl(id)); }
};
/* ---------- מה ש-app.js מקבל ---------- */
const downloads = { save: async ({ filename, data }) => { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: filename.endsWith('.ics') ? 'text/calendar' : 'application/octet-stream' })), a = document.createElement('a'); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return { status: 'saved' }; } };
const mcp = { callTool: async (_s, _t, i) => ({ payload: await call({ action: 'calendar', from: i.startTime.slice(0, 10), to: i.endTime.slice(0, 10) }) }) };
const desktop = { install: { state: async () => installEvt ? 'available' : 'unavailable', request: async () => { await installEvt?.prompt(); installEvt = null; dispatchEvent(new Event('platform-change')); } } };
window.claude = { use: async n => ({ db, downloads, desktop, mcp: cfg?.t ? mcp : null })[n] ?? null };
window.Platform = { lib, push, adapt, device: () => device(), check: () => check(), standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, ios: /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) };
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; dispatchEvent(new Event('platform-change')); });
addEventListener('online', sync); addEventListener('offline', status);
document.addEventListener('visibilitychange', () => { if (!document.hidden && idb) sync(); });
setInterval(() => { if (!document.hidden && idb) sync(); }, 60000);

/* ---------- עדכוני גרסה ---------- */
// בפתיחה מתעדכנים לבד. אם גרסה חדשה מגיעה תוך כדי שימוש, מופיע כפתור והיא נכנסת רק בלחיצה
let reg = null, touched = false, going = false;
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { touched = true; }, { once: true, capture: true });
const apply = () => { going = true; $('#upd').disabled = true; if (reg?.waiting) reg.waiting.postMessage('go'); else location.reload(); };
const offer = () => { if (!touched && performance.now() < 15000) apply(); else $('#upd').hidden = false; };
async function check() {
  if (!reg || !navigator.onLine) return false;
  try { await reg.update(); } catch { return false; }
  const w = reg.installing; if (w) await new Promise(ok => { w.addEventListener('statechange', () => { if (w.state !== 'installing') ok(); }); });
  return !!reg.waiting;
}
async function updates() {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker, had = !!sw.controller; $('#upd').onclick = apply;
  sw.addEventListener('controllerchange', () => { if (going) location.reload(); else if (had) $('#upd').hidden = false; });
  try { reg = await sw.register('sw.js'); } catch (e) { return console.error(e); }
  if (!reg) return;
  if (reg.waiting && sw.controller) offer();
  const watch = w => w?.addEventListener('statechange', () => { if (w.state === 'installed' && sw.controller) offer(); });
  watch(reg.installing); reg.addEventListener('updatefound', () => watch(reg.installing));
  addEventListener('online', check); document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); }); setInterval(() => { if (!document.hidden) check(); }, 600000);
}

/* ---------- פתיחה ---------- */
const WHY = { google: 'צריך קודם להיכנס עם Google. האישור תקף ל-10 דקות ולכניסה אחת.', offline: 'צריך אינטרנט בפעם הראשונה. אחר כך האפליקציה עובדת גם בלעדיו.', no_code: 'עוד לא נבחר קוד. בוחרים אותו במכשיר שכבר מחובר, במסך "עוד".', locked: 'היו יותר מדי ניסיונות שגויים, והפתיחה ננעלה. במכשיר שכבר מחובר, במסך "עוד", בחרי קוד מחדש.', short: 'הקוד צריך להיות באורך 8 תווים לפחות.', auth: 'המכשיר הזה לא מזוהה.' };
const why = e => e?.code === 'wrong' ? `הקוד לא נכון. ${e.left === 1 ? 'נשאר ניסיון אחד' : `נשארו ${e.left} ניסיונות`}.` : WHY[e?.code] || 'השרת לא ענה. נסי שוב בעוד רגע.';
function setup(msg, ticket = '') {
  $('#nav').hidden = true;
  $('#view').innerHTML = `<section class="band"><form id="codeForm" class="card stack login"><h1>שלום</h1><p>האפליקציה נפתחת רק עם חשבון Google של הבעלים ועם הקוד האישי. עושים את זה פעם אחת בכל מכשיר.</p>
  ${ticket ? '<p class="okay">חשבון Google אושר</p>' : `<a class="btn pri" id="gLogin" href="${window.LOGIN || '#'}">כניסה עם Google</a><details class="more" id="gMore"><summary>יש לי מספר מדף הכניסה</summary><label>המספר, 8 ספרות<input id="ticket" inputmode="numeric" autocomplete="one-time-code" dir="ltr"></label></details>`}
  <label>הקוד שלי<input id="code" type="password" autocomplete="current-password" spellcheck="false" autocapitalize="off" dir="auto"></label><p id="codeMsg" role="alert"></p><p class="row"><button class="pri" type="submit">פתיחה</button><button type="button" id="codeEye">הצגת הקוד</button></p></form></section>`;
  $('#codeMsg').textContent = msg || '';
  $('#codeEye').onclick = () => { const i = $('#code'), hid = i.type === 'password'; i.type = hid ? 'text' : 'password'; $('#codeEye').textContent = hid ? 'הסתרת הקוד' : 'הצגת הקוד'; };
  $('#codeForm').onsubmit = async ev => {
    ev.preventDefault(); const raw = $('#code').value, go = $('#codeForm [type=submit]'), n = ticket || $('#ticket').value; if (!raw.trim() || go.disabled) return;
    if (!n.trim()) { $('#codeMsg').textContent = WHY.google; return; }
    go.disabled = true; $('#codeMsg').textContent = 'רגע, פותח.';
    try { const j = await post({ action: 'unlock', code: tidy(raw), ticket: n }); if (!await accept(toCode({ v: 1, k: j.k, t: j.t }))) throw { code: 'server' }; }
    catch (e) { if (!$('#codeMsg')) return; if (e?.code === 'google' && ticket) return setup(WHY.google); $('#codeMsg').textContent = why(e); go.disabled = false; }
  };
}
async function accept(raw) {
  const c = parseCode(raw); if (!c) return false;
  cfg = c;
  try { await loadPack(); } catch { cfg = null; return false; }
  sys.code = toCode(c); await saveSys(); chan?.postMessage('code'); run(); return true;
}
/* ---------- חלון המכשיר: מצב סנכרון, בחירת הקוד הקצר וניתוק ---------- */
function device() {
  const d = document.createElement('dialog'), wait = [...recs.values()].filter(r => r.dirty).length, on = !!cfg.t; d.setAttribute('aria-labelledby', 'devT');
  d.innerHTML = `<form class="stack" id="devForm"><h2 id="devT">${on ? 'סנכרון והקוד שלי' : 'בחירת קוד קצר'}</h2><p>${on ? (sys.last ? `סונכרן לאחרונה ב-${new Date(sys.last).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })}.` : 'עוד לא סונכרן.') : 'בחרי קוד שיהיה לך קל לזכור. איתו תפתחי את האפליקציה בכל מכשיר, והסימונים והלו"ז יסתנכרנו.'}</p>
  <label>${on ? 'קוד חדש, אם רוצים להחליף' : 'הקוד שלי'}<small> 8 תווים לפחות</small><input id="devCode" autocomplete="off" spellcheck="false" autocapitalize="off" dir="auto"></label><p id="devMsg" role="alert"></p>
  <div class="row"><button class="pri" type="submit">${on ? 'החלפת הקוד' : 'שמירה'}</button>${on ? '<button type="button" id="devSync">סנכרון עכשיו</button>' : ''}<button type="button" id="devX">סגירה</button><button type="button" class="sq" id="devOut">ניתוק המכשיר</button></div></form>`;
  const q = i => d.querySelector(i), msg = t => { q('#devMsg').textContent = t; };
  document.body.append(d); d.onclose = () => d.remove(); d.showModal();
  q('#devX').onclick = () => d.close();
  if (on) q('#devSync').onclick = () => { d.close(); sync(); };
  q('#devForm').onsubmit = async e => {
    e.preventDefault(); const go = q('[type=submit]'), code = tidy(q('#devCode').value); if (go.disabled) return; if (code.length < 8) return msg(WHY.short);
    go.disabled = true; msg('שומר.');
    try {
      const j = await post({ action: 'setcode', code, k: cfg.k }), fresh = cfg.t !== j.t; cfg = { v: 1, k: cfg.k, t: j.t }; sys.code = toCode(cfg); if (fresh) sys.since = 0; await saveSys(); if (fresh) chan?.postMessage('code');
      if (fresh) return location.reload(); // היומן והסנכרון מתחברים בפתיחה
      msg('הקוד הוחלף. מכשירים שכבר מחוברים נשארים מחוברים.'); q('#devCode').value = '';
    } catch (e) { msg(why(e)); }
    go.disabled = false;
  };
  let sure = false;
  q('#devOut').onclick = async () => {
    if (!sure) { sure = true; q('#devOut').textContent = 'כן, למחוק מהמכשיר'; return msg(on && !wait ? 'הנתונים יימחקו מהמכשיר הזה. העותק המסונכרן נשאר.' : 'הסימונים והשינויים בלו"ז יימחקו מהמכשיר הזה, ואין להם עותק אחר.'); }
    if (sys.push) await push.off().catch(() => {});
    await tx('docs', 'readwrite', s => { s.clear(); }); await tx('sys', 'readwrite', s => { s.clear(); }); await caches.delete('library'); location.reload();
  };
}
let ran = false;
function run() { if (ran) return; ran = true; $('#nav').hidden = false; const s = document.createElement('script'); s.src = 'app.js'; document.body.append(s); $('#sync').onclick = device; status(); sync().then(() => push.keep()).catch(e => console.error(e)); if (!cfg.t && window.SERVER && navigator.onLine) device(); }
(async () => {
  updates();
  try { await load(); } catch { $('#view').innerHTML = '<section class="band"><h1>הדפדפן לא מאפשר לשמור נתונים</h1><p>נסי לצאת ממצב גלישה בסתר.</p></section>'; return; }
  const link = location.hostname === 'localhost' && location.hash.startsWith('#k=') ? location.hash : ''; // לבדיקות בלבד
  const ticket = /^#t=(\d{8})$/.exec(location.hash)?.[1]; if (ticket) history.replaceState(null, '', location.pathname);
  if (link) { history.replaceState(null, '', location.pathname); if (await accept(link)) return; return setup('הקישור לא תקין. אפשר להדביק את הקוד כאן.'); }
  cfg = sys.code ? parseCode(sys.code) : null;
  if (!cfg) return setup('', ticket);
  run(); loadPack().catch(e => console.error(e));
})();
}
