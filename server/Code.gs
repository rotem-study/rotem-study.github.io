// רץ בחשבון גוגל של בעלת האפליקציה. שומר את הלו"ז והסימונים, וקורא מהיומן.
// ההרשאה ליומן היא calendar.readonly (ראי appsscript.json): הסקריפט לא יכול ליצור, לשנות או למחוק אירועים.
// התקנה: ממלאים את SETUP, פורסים כאפליקציית אינטרנט, ומריצים את setup מהעורך. ביומן ההפעלה מופיע קוד חיבור להדבקה באפליקציה.
var SETUP = { url: '', calendar: '' }; // כתובת הפריסה (‎/exec) ושם היומן. הסוד עצמו נוצר כאן ולא נכתב בקוד
var CHUNK = 2800; // ערך אחד מוגבל ל-9KB, ותו בעברית תופס עד 3 בתים

function setup() {
  var P = PropertiesService.getScriptProperties(), cals = CalendarApp.getCalendarsByName(SETUP.calendar);
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(SETUP.url)) throw new Error('חסרה כתובת הפריסה ב-SETUP.url');
  if (cals.length !== 1) throw new Error('נמצאו ' + cals.length + ' יומנים בשם הזה');
  P.setProperty('CALENDAR_ID', cals[0].getId());
  if (!P.getProperty('TOKEN')) P.setProperty('TOKEN', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  console.log(Utilities.base64EncodeWebSafe(JSON.stringify({ v: 1, u: SETUP.url, t: P.getProperty('TOKEN') })).replace(/=+$/, ''));
}
// אם הקוד דלף: מחליף את הסוד. אחרי ההרצה צריך להדביק את הקוד החדש בכל מכשיר.
function replaceToken() { PropertiesService.getScriptProperties().deleteProperty('TOKEN'); setup(); }

function doPost(e) {
  var out;
  try {
    var q = JSON.parse(e.postData.contents), P = PropertiesService.getScriptProperties(), token = P.getProperty('TOKEN');
    if (!token || token.length < 20 || q.token !== token) out = { ok: false, error: 'auth' };
    else if (q.action === 'sync') out = sync_(P, q);
    else if (q.action === 'calendar') out = calendar_(P, q);
    else out = { ok: false, error: 'bad_request' };
  } catch (err) { console.error(err); out = { ok: false, error: 'server' }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function sync_(P, q) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var all = P.getProperties(), rev = Number(all.REV || 0), changed = [];
    (q.changes || []).forEach(function (c) {
      if (!/^(courses|tasks|marks|limits|meta)\/[\w.-]{1,80}$/.test(c.p) || typeof c.t !== 'number') return;
      var old = read_(all, c.p), m = mergeRec(c.p, old, { v: c.v === undefined ? null : c.v, t: Math.min(c.t, Date.now() + 60000) });
      if (old && old.t === m.t && JSON.stringify(old.v) === JSON.stringify(m.v)) return;
      rev++; write_(P, all, c.p, { v: m.v, t: m.t, r: rev }); changed.push(c.p);
    });
    if (changed.length) P.setProperty('REV', String(rev));
    var list = [];
    Object.keys(all).forEach(function (k) {
      if (k.indexOf('D:') !== 0 || k.slice(-2) !== '#0') return;
      var p = k.slice(2, -2), r = read_(all, p); if (r && r.r > (q.since || 0)) list.push({ p: p, v: r.v, t: r.t });
    });
    return { ok: true, rev: rev, changes: list };
  } finally { lock.releaseLock(); }
}

function read_(all, p) { var s = '', i = 0, part; while ((part = all['D:' + p + '#' + i]) !== undefined) { s += part; i++; } return s ? JSON.parse(s) : null; }
function write_(P, all, p, rec) {
  var s = JSON.stringify(rec), set = {}, n = 0, k;
  for (var i = 0; i < s.length; i += CHUNK) set['D:' + p + '#' + n++] = s.slice(i, i + CHUNK);
  P.setProperties(set); for (k in set) all[k] = set[k];
  while (all[k = 'D:' + p + '#' + n++] !== undefined) { P.deleteProperty(k); delete all[k]; }
}

function calendar_(P, q) {
  var cal = CalendarApp.getCalendarById(P.getProperty('CALENDAR_ID')), day = /^\d{4}-\d\d-\d\d$/;
  if (!cal || !day.test(q.from) || !day.test(q.to)) return { ok: false, error: 'server_not_connected' };
  var tz = 'Asia/Jerusalem', f = function (d) { return { dateTime: Utilities.formatDate(d, tz, "yyyy-MM-dd'T'HH:mm:ss") }; };
  var at = function (s) { return Utilities.parseDate(s + ' 00:00', tz, 'yyyy-MM-dd HH:mm'); };
  return { ok: true, events: cal.getEvents(at(q.from), at(q.to)).filter(function (e) { return !e.isAllDayEvent(); }).map(function (e) { return { summary: e.getTitle(), start: f(e.getStartTime()), end: f(e.getEndTime()) }; }) };
}

// זהה ל-site/merge.js (הבדיקות מוודאות)
function mergeRec(path, a, b) {
  if (!a) return b;
  if (!b) return a;
  if (path.indexOf('marks/') === 0 && a.v && b.v) {
    var m = {}, am = a.v.m || {}, bm = b.v.m || {}, k;
    for (k in am) m[k] = am[k];
    for (k in bm) if (!m[k] || bm[k].t > m[k].t) m[k] = bm[k];
    return { v: { m: m }, t: Math.max(a.t, b.t) };
  }
  return b.t > a.t ? b : a;
}
