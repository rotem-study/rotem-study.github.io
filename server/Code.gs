// רץ בחשבון גוגל של בעלת האפליקציה. שומר את הלו"ז והסימונים, וקורא מהיומן.
// ההרשאה ליומן כוללת כתיבה (ראי appsscript.json) רק בשביל publish_, שכותבת ביומן האישי את זמני הלימוד ולא נוגעת בשום אירוע אחר.
// באותו פרויקט: Engine.gs הוא העתק של site/engine.js, ו-Push.gs שולח את ההתראות.
// התקנה: ממלאים את SETUP, מריצים את setup מהעורך ופורסים כאפליקציית אינטרנט. טיימרים: scan כל שעה, tick כל 10 דקות.
var SETUP = { calendar: '', shared: '', keyHash: '', mailHash: '' }; // שם היומן האישי, שם היומן המשותף (אפשר ריק), ו-SHA-256 של מפתח החומר. הסודות עצמם לא נכתבים בקוד
// דף הכניסה נפרס בנפרד, מאותו פרויקט, עם גישה "רק אני": Google עצמה מוודאת שזה החשבון של בעלת האפליקציה.
// לפריסה הזאת (ורק לה) שומרים גרסה עם true, ואז מחזירים ל-false. בפריסה הפתוחה doGet לא עושה כלום.
var LOGIN_PAGE = false, APP = 'https://rotem-study.github.io/';
var MAX_TRIES = 10; // ניסיונות שגויים של הקוד הקצר, ואז נעילה עד שמכשיר שכבר מחובר בוחר קוד מחדש
var CHUNK = 2800; // ערך אחד מוגבל ל-9KB, ותו בעברית תופס עד 3 בתים

function setup() {
  var P = PropertiesService.getScriptProperties(), cals = CalendarApp.getCalendarsByName(SETUP.calendar);
  if (cals.length !== 1) throw new Error('נמצאו ' + cals.length + ' יומנים בשם הזה');
  if (!/^[0-9a-f]{64}$/.test(SETUP.keyHash)) throw new Error('חסר SETUP.keyHash');
  P.setProperty('CALENDAR_ID', cals[0].getId()); P.setProperty('KEY_HASH', SETUP.keyHash); P.setProperty('MAIL_HASH', SETUP.mailHash || '');
  if (!P.getProperty('TOKEN')) P.setProperty('TOKEN', random_());
  if (!P.getProperty('VAPID')) P.setProperty('VAPID', JSON.stringify(Push.pair(sha_(random_()))));
  console.log('מוכן. PUSH_KEY: ' + JSON.parse(P.getProperty('VAPID')).p);
}
// מנתק את כל המכשירים מהסנכרון (למשל אם טלפון אבד). אחר כך מקלידים את הקוד הקצר מחדש בכל מכשיר.
function replaceToken() { PropertiesService.getScriptProperties().setProperty('TOKEN', random_()); }
function random_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }
function sha_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }

// בחירת הקוד הקצר: רק מי שמחזיק במפתח החומר עצמו. גם משחרר נעילה.
function setCode_(P, q) {
  var code = String(q.code || '');
  if (!P.getProperty('KEY_HASH') || sha_(String(q.k || '')) !== P.getProperty('KEY_HASH')) return { ok: false, error: 'auth' };
  if (code.length < 8 || code.length > 100) return { ok: false, error: 'short' };
  var salt = random_();
  P.setProperties({ SALT: salt, CODE: sha_(salt + code), KEY: q.k, TRIES: '0' });
  return { ok: true, t: P.getProperty('TOKEN') };
}
function doGet() {
  if (!LOGIN_PAGE) return ContentService.createTextOutput('');
  var n = ('0000000' + parseInt(sha_(random_()).slice(0, 12), 16) % 1e8).slice(-8);
  PropertiesService.getScriptProperties().setProperty('TICKET', JSON.stringify({ h: sha_(n), x: Date.now() + 10 * 60000, n: 0 }));
  return HtmlService.createHtmlOutput('<div dir="rtl" style="font:18px/1.6 Arial,sans-serif;max-width:420px;margin:12vh auto;padding:0 20px;text-align:center;color:#24374d"><h1 style="font-size:26px">Google אישרה שזה החשבון שלך</h1><p><a target="_top" href="' + APP + '#t=' + n + '" style="display:inline-block;background:#b3d3f3;color:#1c3048;padding:14px 26px;border-radius:12px;text-decoration:none;font-weight:bold">המשך לאפליקציה</a></p><p>אם האפליקציה המותקנת לא נפתחת, הקלידי בה את המספר:</p><p style="font-size:34px;font-weight:bold;letter-spacing:3px" dir="ltr">' + n + '</p><p style="font-size:15px">המספר תקף ל-10 דקות ולכניסה אחת.</p></div>').setTitle('כניסה - הלמידה שלי').addMetaTag('viewport', 'width=device-width,initial-scale=1');
}
// המספר מדף הכניסה: חד-פעמי, ל-10 דקות, ועד 10 ניחושים
function ticket_(P, n) {
  var k = JSON.parse(P.getProperty('TICKET') || 'null');
  if (!k || k.x < Date.now() || k.n >= 10) return false;
  if (sha_(String(n || '').replace(/\D/g, '')) === k.h) return true;
  k.n++; P.setProperty('TICKET', JSON.stringify(k)); return false;
}
// פתיחת מכשיר: אישור מ-Google ואז הקוד הקצר. הספירה כוללת את כל הניסיונות, כי ל-Apps Script אין כתובת של השולח
function unlock_(P, q) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (!ticket_(P, q.ticket)) return { ok: false, error: 'google' };
    if (!P.getProperty('CODE')) return { ok: false, error: 'no_code' };
    var tries = Number(P.getProperty('TRIES') || 0);
    if (tries >= MAX_TRIES) return { ok: false, error: 'locked' };
    if (sha_(P.getProperty('SALT') + String(q.code || '').slice(0, 100)) !== P.getProperty('CODE')) { P.setProperty('TRIES', String(tries + 1)); return { ok: false, error: 'wrong', left: MAX_TRIES - tries - 1 }; }
    P.setProperty('TRIES', '0'); P.deleteProperty('TICKET');
    return { ok: true, t: P.getProperty('TOKEN'), k: P.getProperty('KEY') };
  } finally { lock.releaseLock(); }
}

function doPost(e) {
  var out;
  try {
    var q = JSON.parse(e.postData.contents), P = PropertiesService.getScriptProperties(), token = P.getProperty('TOKEN');
    if (q.action === 'unlock') out = unlock_(P, q);
    else if (q.action === 'setcode') out = setCode_(P, q);
    else if (q.action === 'mail') out = mail_(P, q);
    else if (!token || token.length < 20 || q.token !== token) out = { ok: false, error: 'auth' };
    else if (q.action === 'sync') out = sync_(P, q);
    else if (q.action === 'calendar') out = calendar_(P, q);
    else if (q.action === 'adapt') { if (Date.now() - Number(P.getProperty('SCANNED') || 0) > 60000) scan(); out = { ok: true }; }
    else if (q.action === 'push') out = subscribe_(P, q);
    else if (q.action === 'pushtest') out = test_(P, q);
    else out = { ok: false, error: 'bad_request' };
  } catch (err) { console.error(err); out = { ok: false, error: 'server' }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// הודעות קורסים מהסקריפט שבתיבת האוניברסיטה. הסוד שלו מאפשר רק להוסיף הודעות, לא לקרוא
function mail_(P, q) {
  if (!P.getProperty('MAIL_HASH') || sha_(String(q.secret || '')) !== P.getProperty('MAIL_HASH')) return { ok: false, error: 'auth' };
  var cut = function (v, n) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, n); }, lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var all = P.getProperties(), cur = read_(all, 'meta/mail'), v = (cur && cur.v) || {}, had = {}, rev = Number(all.REV || 0) + 1;
    (v.items || []).forEach(function (x) { had[x.id] = 1; });
    var add = (q.items || []).slice(0, 50).filter(function (x) { return x && x.id && !had[x.id]; }).map(function (x) { return { id: cut(x.id, 40), t: cut(x.t, 160), f: cut(x.f, 80), x: cut(x.x, 240), at: Number(x.at) || Date.now() }; });
    if (!add.length) return { ok: true };
    var items = (v.items || []).concat(add).sort(function (a, b) { return a.at - b.at; }).slice(-40);
    write_(P, all, 'meta/mail', { v: { items: items, seen: v.seen || 0 }, t: Math.max(Date.now(), cur ? cur.t + 1 : 0), r: rev }); P.setProperty('REV', String(rev));
    enqueue_(P, all, 'mail', add.length === 1 ? 'הודעה חדשה מהאוניברסיטה' : add.length + ' הודעות חדשות מהאוניברסיטה', add.map(function (x) { return x.t.replace(/^\d{6,}\s*-\s*/, ''); }).join('\n'), '#today');
    return { ok: true };
  } finally { lock.releaseLock(); }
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
      if (k.indexOf('D:scan/') === 0) return; // תמונת המצב של הסורק נשארת כאן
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

// מה שתופס זמן: כל היומן האישי, ומהיומן המשותף רק אירועים בצבע לבנדר. כל צבע אחר שם שייך לבן הזוג ולא נחשב
// זמני לימוד שנוספו ליומן מהאפליקציה מתחילים ב-📚. הם הלו"ז עצמו ולא אילוץ, אז מדלגים עליהם
var LAVENDER = '1', STUDY = /^[\u200e\u200f\s]*📚/;
function events_(cal, from, to) {
  var timed = function (e) { return !e.isAllDayEvent() && !STUDY.test(e.getTitle()); }, list = cal.getEvents(from, to).filter(timed);
  if (!list.length || !SETUP.shared) return list;
  var other = CalendarApp.getCalendarsByName(SETUP.shared);
  if (other.length !== 1) throw new Error('נמצאו ' + other.length + ' יומנים משותפים בשם הזה'); // לא ממשיכים בלי המשותפים, כדי שלא ייקבע לימוד עליהם
  return list.concat(other[0].getEvents(from, to).filter(function (e) { return timed(e) && e.getColor() === LAVENDER; })).sort(function (a, b) { return a.getStartTime() - b.getStartTime(); });
}

function calendar_(P, q) {
  var cal = CalendarApp.getCalendarById(P.getProperty('CALENDAR_ID')), day = /^\d{4}-\d\d-\d\d$/;
  if (!cal || !day.test(q.from) || !day.test(q.to)) return { ok: false, error: 'server_not_connected' };
  var tz = 'Asia/Jerusalem', f = function (d) { return { dateTime: Utilities.formatDate(d, tz, "yyyy-MM-dd'T'HH:mm:ss") }; };
  var at = function (s) { return Utilities.parseDate(s + ' 00:00', tz, 'yyyy-MM-dd HH:mm'); };
  return { ok: true, events: events_(cal, at(q.from), at(q.to)).map(function (e) { return { summary: e.getTitle(), start: f(e.getStartTime()), end: f(e.getEndTime()) }; }) };
}

// סריקת היומן: טיימר של Apps Script מפעיל את scan כל שעה. קורא בלבד, ומשווה לסריקה הקודמת. שינויים מגיעים לאפליקציה בסנכרון
function scan() {
  var P = PropertiesService.getScriptProperties(), cal = CalendarApp.getCalendarById(P.getProperty('CALENDAR_ID')), tz = 'Asia/Jerusalem', now = Date.now(), to = now + 150 * 864e5;
  if (!cal) throw new Error('היומן לא נמצא');
  var list = events_(cal, new Date(now), new Date(to)).map(function (e) { return { i: e.getId(), t: e.getTitle(), a: +e.getStartTime(), z: +e.getEndTime() }; });
  if (!list.length) throw new Error('היומן חזר ריק, לא משווים');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    P.setProperty('SCANNED', String(now));
    var all = P.getProperties(), old = read_(all, 'scan/calendar'), items = old ? diff_(old.list, list, now, old.to) : [];
    write_(P, all, 'scan/calendar', { list: list, to: to });
    var fmt = function (ms) { return [Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd'), Utilities.formatDate(new Date(ms), tz, 'HH:mm')]; };
    items = items.map(function (x) { var f = fmt(x.a), o = { k: x.k, t: x.t, d: f[0], s: f[1], at: now }; if (x.was) o.was = fmt(x.was); return o; });
    var moved = adapt_(P, all, list, now, fmt), lines = items.map(function (x) { return { new: 'נוסף: ', moved: 'הוזז: ', gone: 'ירד: ' }[x.k] + x.t + ', ' + x.d.slice(8) * 1 + '.' + x.d.slice(5, 7) * 1 + ' ב-' + x.s; });
    if (moved) { items.push({ k: 'plan', n: moved, at: now }); lines.push(moved === 1 ? 'משימת לימוד אחת עודכנה.' : moved + ' משימות לימוד עודכנו.'); }
    if (!items.length) return;
    enqueue_(P, all, 'cal', moved ? 'הלו"ז הותאם ליומן' : 'היומן השתנה', lines.slice(-5).join('\n'), moved ? '#plan' : '#today');
    var cur = read_(all, 'meta/changes'), v = (cur && cur.v) || {}, rev = Number(all.REV || 0) + 1;
    write_(P, all, 'meta/changes', { v: { items: (v.items || []).concat(items).slice(-30), seen: v.seen || 0 }, t: Math.max(now, cur ? cur.t + 1 : 0), r: rev }); P.setProperty('REV', String(rev));
  } finally { lock.releaseLock(); }
}
// הלו"ז מתאים את עצמו: אותו מנוע של האפליקציה, על הנתונים שהסתנכרנו. מחזיר כמה משימות השתנו. היומן עצמו לא משתנה
function state_(all) {
  var o = { courses: {}, tasks: {}, limits: {}, meta: {} };
  Object.keys(all).forEach(function (k) { var m = /^D:(courses|tasks|limits|meta)\/(.+)#0$/.exec(k); if (m) { var r = read_(all, m[1] + '/' + m[2]); if (r && r.v) o[m[1]][m[2]] = r.v; } });
  var term = (o.meta.term && o.meta.term.id) || '1-1', of = function (c) { return c.term || '1-1'; }, today = Engine.iso(new Date());
  o.settings = o.meta[term === '1-1' ? 'settings' : 'settings-' + term] || {};
  o.settings.classes = Object.keys(o.courses).filter(function (k) { return !o.courses[k].sample; }).map(function (k) { return o.courses[k].name; }).concat((o.meta.classes && o.meta.classes.names) || []);
  o.active = Object.keys(o.courses).map(function (k) { return o.courses[k]; }).filter(function (c) { return !c.sample && c.exam && (of(c) === term || (of(c) < term && c.exam >= today)); });
  return o;
}
function adapt_(P, all, list, now, fmt) {
  var s = state_(all), n = fmt(now), busy = list.map(function (e) { var a = fmt(e.a), z = fmt(e.z); return { d: a[0], s: a[1], e: a[0] === z[0] ? z[1] : '23:59', t: e.t }; }), was = read_(all, 'scan/busy');
  Object.keys(s.limits).forEach(function (k) { var l = s.limits[k]; busy.push({ d: l.d, s: l.s, e: l.e, t: l.t }); });
  if (!s.active.length || !Object.keys(s.tasks).length) return 0; // האפליקציה עוד לא שלחה את הלו"ז
  var r = Engine.adapt({ settings: s.settings, courses: s.active, tasks: Object.keys(s.tasks).map(function (k) { return s.tasks[k]; }), busy: busy, was: was, skips: (s.meta.skips && s.meta.skips.items) || [], now: { d: n[0], m: Engine.mins(n[1]) } });
  write_(P, all, 'scan/busy', busy);
  if (!r) return 0;
  var rev = Number(all.REV || 0), set = {}, one = function (id, v) { var old = read_(all, 'tasks/' + id); set['D:tasks/' + id + '#0'] = JSON.stringify({ v: v, t: Math.max(now, old ? old.t + 1 : 0), r: ++rev }); };
  r.del.forEach(function (id) { one(id, null); }); r.put.forEach(function (t) { one(t.id, t); });
  set.REV = String(rev); P.setProperties(set); Object.keys(set).forEach(function (k) { all[k] = set[k]; });
  return r.n;
}
// זמני הלימוד ביומן האישי עוקבים אחרי הלו"ז. נוגעים רק באירועים עתידיים שהאפליקציה הוסיפה: גם 📚 בכותרת וגם החתימה בתיאור
var MINE = 'נוסף מאפליקציית הלמידה', MAX_WRITES = 200;
function titles_(s) {
  var tasks = Object.keys(s.tasks).map(function (k) { return s.tasks[k]; }), plan = {}, topic = function (c, id) { var t = (c && c.topics || []).filter(function (t) { return t.id === id; })[0]; return t && t.name; };
  Object.keys(s.courses).forEach(function (k) { var a = Engine.assign(tasks, s.courses[k]); Object.keys(a).forEach(function (id) { plan[id] = a[id]; }); });
  return function (t) {
    var c = s.courses[t.course], p = plan[t.id] || {}, kind = (Engine.KINDS[t.kind] || { name: 'לימוד' }).name;
    var names = (t.topics && t.topics.length ? t.topics : p.topics || []).map(function (x) { return topic(c, x); }).filter(Boolean);
    return '📚 ' + (c ? c.name : 'למידה') + ': ' + (t.title || (names.length ? kind + ': ' + names.join(' + ') : p.part ? kind + ', חלק ' + p.part[0] + ' מתוך ' + p.part[1] : kind));
  };
}
// האירועים העתידיים שהאפליקציה כתבה ביומן
function ours_(P, now) {
  return CalendarApp.getCalendarById(P.getProperty('CALENDAR_ID')).getEvents(new Date(now), new Date(now + 200 * 864e5)).filter(function (e) { return !e.isAllDayEvent() && +e.getStartTime() > now && STUDY.test(e.getTitle()) && String(e.getDescription()).indexOf(MINE) >= 0; })
    .map(function (e) { return { i: e.getId(), a: +e.getStartTime(), z: +e.getEndTime(), t: e.getTitle(), e: e }; });
}
var when_ = function (t) { return +Utilities.parseDate(t.d + ' ' + t.start, 'Asia/Jerusalem', 'yyyy-MM-dd HH:mm'); };
// אירוע לימוד שהוזז או נמחק ביד ביומן: גם המשימה באפליקציה זזה או נמחקת, והשעה הישנה לא מתמלאת מחדש. מחזיר false אם נמחקו הרבה בבת אחת, ואז לא כותבים כלום
function learn_(P, all, now, list) {
  var pub = read_(all, 'scan/pub'), s = state_(all), at = {}, tz = 'Asia/Jerusalem', put = [], skip = [];
  list.forEach(function (x) { at[x.i] = x; });
  // בפעם הראשונה אין רישום. אירועים מקובץ הייבוא נושאים במזהה את השעה המקורית, וכך רואים מה הוזז ביד
  if (!pub) { pub = {}; list.forEach(function (x) { var m = /^(a-(\d{4}-\d\d-\d\d)-(\d\d)(\d\d))@study$/.exec(x.i); if (m) { var a = when_({ d: m[2], start: m[3] + ':' + m[4] }); pub[x.i] = [m[1], a, a + x.z - x.a]; } }); }
  Object.keys(pub).forEach(function (i) {
    var r = pub[i], t = s.tasks[r[0]], x = at[i]; if (r[1] <= now || !t || !t.start || t.done || when_(t) !== r[1] || (x && x.a === r[1] && x.z === r[2])) return;
    skip.push({ d: t.d, start: t.start, mins: t.mins }); if (!x) return put.push([t.id, null]);
    var n = {}; Object.keys(t).forEach(function (k) { n[k] = t[k]; }); n.d = Utilities.formatDate(new Date(x.a), tz, 'yyyy-MM-dd'); n.start = Utilities.formatDate(new Date(x.a), tz, 'HH:mm'); n.mins = Math.round((x.z - x.a) / 6e4); n.auto = false; put.push([t.id, n]);
  });
  if (put.filter(function (x) { return !x[1]; }).length > 5) return false;
  if (!put.length) return true;
  var rev = Number(all.REV || 0), one = function (path, v) { var old = read_(all, path); write_(P, all, path, { v: v, t: Math.max(now, old ? old.t + 1 : 0), r: ++rev }); };
  put.forEach(function (x) { one('tasks/' + x[0], x[1]); }); one('meta/skips', { items: ((s.meta.skips && s.meta.skips.items) || []).concat(skip).slice(-60) });
  P.setProperty('REV', String(rev)); all.REV = String(rev); return true;
}
function publish_(P, all, now, extra) {
  var s = state_(all), name = titles_(s), cal = CalendarApp.getCalendarById(P.getProperty('CALENDAR_ID'));
  var want = Object.keys(s.tasks).map(function (k) { return s.tasks[k]; }).filter(function (t) { return t.start; }).map(function (t) { var a = when_(t); return { id: t.id, a: a, z: a + t.mins * 6e4, t: name(t) }; }).filter(function (x) { return x.a > now; });
  if (!want.length) return 0; // לו"ז ריק הוא כמעט תמיד תקלה או סוף תקופה, ולא סיבה למחוק
  var pub = {}, n = 0, add = want, course = function (t) { return t.split(': ')[0]; }, mark = function (i, x) { pub[i] = [x.id, x.a, x.z]; };
  // קודם מה שכבר במקום, אחר כך אירוע שהתייתר עובר לזמן החדש של אותו קורס. רק מה שנשאר בלי זוג נמחק או נוצר
  [function (x, y) { return x.a === y.a && x.z === y.z && x.t === y.t; }, function (x, y) { return x.a === y.a && x.z === y.z; }, function (x, y) { return course(x.t) === course(y.t); }].forEach(function (same) {
    add = add.filter(function (x) {
      var j = -1; extra.some(function (y, i) { if (same(x, y)) { j = i; return true; } }); if (j < 0) return true;
      var y = extra[j], time = y.a !== x.a || y.z !== x.z, title = y.t !== x.t; if ((time || title) && n >= MAX_WRITES) return true;
      extra.splice(j, 1); if (time) y.e.setTime(new Date(x.a), new Date(x.z)); if (title) y.e.setTitle(x.t); if (time || title) n++; mark(y.i, x); return false;
    });
  });
  extra.forEach(function (y) { if (n < MAX_WRITES) { y.e.deleteEvent(); n++; } });
  add.forEach(function (x) { if (n < MAX_WRITES) { mark(cal.createEvent(x.t, new Date(x.a), new Date(x.z), { description: MINE }).getId(), x); n++; } });
  write_(P, all, 'scan/pub', pub); return n;
}
// כל 10 דקות, אחרי ההתראות. תקלה ביומן לא עוצרת שום דבר אחר
function publishSoon_() {
  var P = PropertiesService.getScriptProperties(), mine = LockService.getUserLock(), lock = LockService.getScriptLock(), now = Date.now(), all, list; if (!mine.tryLock(1000)) return 0;
  try {
    list = ours_(P, now); lock.waitLock(20000); // הנעילה של הסנכרון רק בזמן שמשימות משתנות, לא בזמן הכתיבה ליומן
    try { all = P.getProperties(); if (!learn_(P, all, now, list)) { console.warn('אירועי לימוד רבים נמחקו מהיומן, לא כותבים'); return 0; } } finally { lock.releaseLock(); }
    return publish_(P, all, now, list);
  } catch (err) { console.error(err); return -1; } finally { mine.releaseLock(); }
}
// רק אירועים שעוד לא היו, ובתוך הטווח ששתי הסריקות ראו. אירוע שירד ואירוע שנוסף עם אותו מזהה או שם הם העברה
function diff_(old, list, now, to) {
  var key = function (e) { return [e.i, e.a, e.z, e.t].join('|'); }, has = function (l) { var m = {}; l.forEach(function (e) { m[key(e)] = 1; }); return m; }, o = has(old), n = has(list);
  var gone = old.filter(function (e) { return e.a > now && !n[key(e)]; }), add = list.filter(function (e) { return e.a > now && e.a < to && !o[key(e)]; }), out = [];
  add.forEach(function (e) {
    var j = -1; ['i', 't'].forEach(function (f) { if (j < 0) gone.some(function (g, x) { if (g[f] === e[f]) { j = x; return true; } }); });
    out.push(j < 0 ? { k: 'new', t: e.t, a: e.a } : { k: 'moved', t: e.t, a: e.a, was: gone.splice(j, 1)[0].a });
  });
  return out.concat(gone.map(function (e) { return { k: 'gone', t: e.t, a: e.a }; }));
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
