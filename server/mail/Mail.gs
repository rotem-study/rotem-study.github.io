// רץ בחשבון של תיבת האוניברסיטה, בטיימר של כל שעה. קריאה בלבד (gmail.readonly): לא שולח, לא מסמן כנקרא ולא מוחק.
// מעביר לסקריפט הסנכרון רק נושא, שולח, תאריך ושורת פתיחה של הודעות קורסים. גוף ההודעה לא נקרא.
// התקנה: ממלאים url, מריצים את setup, ומעתיקים את ה-hash שמודפס ל-SETUP.mailHash בסקריפט הסנכרון.
var SETUP = { url: '' }; // כתובת סקריפט הסנכרון
var QUERY = 'in:anywhere -in:spam -in:trash (from:moodle OR (from:tau.ac.il subject:(מבחן OR בחינה OR מועד OR מטלה OR הגשה OR שיעור OR תרגול OR ציון)))';

function setup() {
  var P = PropertiesService.getScriptProperties();
  if (!P.getProperty('SECRET')) P.setProperty('SECRET', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  console.log(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, P.getProperty('SECRET'), Utilities.Charset.UTF_8).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''));
}

function scanMail() {
  var P = PropertiesService.getScriptProperties(), last = Number(P.getProperty('LAST') || Date.now() - 3 * 864e5), max = last;
  var list = Gmail.Users.Messages.list('me', { q: QUERY + ' after:' + Math.floor(last / 1000), maxResults: 50 }).messages || [];
  var items = list.map(function (m) {
    var g = Gmail.Users.Messages.get('me', m.id, { format: 'metadata', metadataHeaders: ['Subject', 'From'] }), h = {}, at = Number(g.internalDate);
    (g.payload.headers || []).forEach(function (x) { h[x.name.toLowerCase()] = x.value; });
    return { id: m.id, t: h.subject || '', f: (h.from || '').replace(/\s*<[^>]*>/, '').replace(/^"|"$/g, ''), x: g.snippet || '', at: at };
  }).filter(function (x) { return x.at > last; });
  if (!items.length) return console.log('אין הודעות חדשות');
  items.forEach(function (x) { max = Math.max(max, x.at); });
  var r = JSON.parse(UrlFetchApp.fetch(SETUP.url, { method: 'post', contentType: 'text/plain', payload: JSON.stringify({ action: 'mail', secret: P.getProperty('SECRET'), items: items }) }).getContentText());
  if (!r.ok) throw new Error('הסנכרון לא קיבל את ההודעות: ' + r.error); // LAST לא מתקדם, ולכן ננסה שוב
  P.setProperty('LAST', String(max)); console.log('נשלחו ' + items.length);
}
