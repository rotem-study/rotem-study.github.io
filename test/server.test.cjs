process.env.TZ = 'Asia/Jerusalem';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const { makeServer } = require('./fake-google.cjs');
const mergeRec = require('../site/merge.js'), E = require('../site/engine.js');

test('הקוד בשרת ובאתר ממזגים אותו דבר', () => {
  const src = f => fs.readFileSync(path.join(root, f), 'utf8'), body = s => s.slice(s.indexOf('function mergeRec')).split('\nif (typeof module')[0].trim();
  assert.equal(body(src('server/Code.gs')), body(src('site/merge.js')));
});
test('בלי הקוד הנכון אין גישה', () => {
  const s = makeServer();
  for (const token of [undefined, '', 'x', null]) assert.equal(s.post({ action: 'sync', since: 0, token }).error, 'auth');
  s.props.delete('TOKEN'); assert.equal(s.post({ action: 'sync', since: 0, token: undefined }).error, 'auth');
});
test('מסמך ארוך בעברית נשמר בחלקים שקטנים מ-9KB וחוזר שלם', () => {
  const s = makeServer(), v = { m: {} }; for (let i = 0; i < 400; i++) v.m['שאלה' + i] = { s: 'knew', t: i, n: 1 };
  s.post({ action: 'sync', since: 0, token: s.token, changes: [{ p: 'marks/math', v, t: 5 }] });
  for (const x of s.props.values()) assert.ok(Buffer.byteLength(x) < 9000);
  assert.deepEqual(s.post({ action: 'sync', since: 0, token: s.token }).changes[0].v, v);
  s.post({ action: 'sync', since: 0, token: s.token, changes: [{ p: 'tasks/a', v: { x: 'א'.repeat(9000) }, t: 5 }] });
  s.post({ action: 'sync', since: 0, token: s.token, changes: [{ p: 'tasks/a', v: { x: 'ב' }, t: 6 }] });
  assert.deepEqual(s.post({ action: 'sync', since: 0, token: s.token }).changes.find(c => c.p === 'tasks/a').v, { x: 'ב' });
});
test('סימונים משני מכשירים מתמזגים, ושינוי ישן לא דורס חדש', () => {
  const a = { v: { m: { q1: { s: 'knew', t: 10 } } }, t: 10 }, b = { v: { m: { q1: { s: 'weak', t: 5 }, q2: { s: 'failed', t: 5 } } }, t: 5 };
  assert.deepEqual(mergeRec('marks/x', a, b).v.m, { q1: { s: 'knew', t: 10 }, q2: { s: 'failed', t: 5 } });
  assert.equal(mergeRec('tasks/x', { v: 1, t: 9 }, { v: 2, t: 3 }).v, 1);
  assert.equal(mergeRec('tasks/x', { v: 1, t: 9 }, { v: null, t: 12 }).v, null);
});
test('הלו"ז לא נכנס על אירועים ולא עובר את יום המבחן', () => {
  const busy = [{ d: '2027-01-03', s: '08:30', e: '16:45', t: 'x' }], courses = [{ id: 'a', exam: '2027-01-20', time: '14:30', load: 3 }, { id: 'b', exam: '2027-01-26', time: '09:00', load: 3 }];
  const t = E.build({ settings: {}, courses, busy });
  assert.ok(t.length); for (const x of t) { assert.ok(x.d <= courses.find(c => c.id === x.course).exam); if (x.d === '2027-01-03') assert.ok(x.start >= '17:15'); }
});
const KEY = 'k'.repeat(43), HASH = require('crypto').createHash('sha256').update(KEY).digest('hex');
const ready = () => { const s = makeServer(); s.open = code => s.post({ action: 'unlock', code, ticket: s.ticket() }); s.run(`SETUP = { calendar: 'cal', keyHash: '${HASH}' }; setup()`); return s; };
test('setup דורש יומן ו-hash, ולא מדפיס סודות', () => {
  const s = makeServer(); assert.throws(() => s.run('setup()'));
  s.run(`SETUP = { calendar: 'cal', keyHash: '' }`); assert.throws(() => s.run('setup()'));
  const r = ready(), key = JSON.parse(r.props.get('VAPID')); assert.deepEqual(r.logs, ['מוכן. PUSH_KEY: ' + key.p]); assert.equal(key.p.length, 87);
});
test('קוד קצר: רק מי שמחזיק במפתח בוחר אותו, והוא פותח מכשיר חדש', () => {
  const s = ready(); assert.equal(s.open('שלוש מילים כאן').error, 'no_code');
  assert.equal(s.post({ action: 'setcode', code: 'שלוש מילים כאן', k: 'x'.repeat(43) }).error, 'auth');
  assert.equal(s.post({ action: 'setcode', code: 'שלוש מילים כאן' }).error, 'auth');
  assert.equal(s.post({ action: 'setcode', code: 'קצר', k: KEY }).error, 'short');
  assert.equal(s.post({ action: 'setcode', code: 'שלוש מילים כאן', k: KEY }).t, s.token);
  assert.deepEqual(s.open('שלוש מילים כאן'), { ok: true, t: s.token, k: KEY });
  assert.ok(![...s.props.values()].some(v => v.includes('שלוש')), 'הקוד עצמו לא נשמר');
  assert.ok(!s.post({ action: 'sync', since: 0, token: s.token }).changes.length);
});
test('אחרי 10 ניסיונות ננעל גם לקוד הנכון, ובחירת קוד מחדש משחררת', () => {
  const s = ready(); s.post({ action: 'setcode', code: 'rightcode', k: KEY });
  s.open('wrong'); assert.ok(s.open('rightcode').ok); // הצלחה מאפסת
  for (let i = 9; i >= 0; i--) assert.deepEqual(s.open('wrong' + i), { ok: false, error: 'wrong', left: i });
  assert.equal(s.open('rightcode').error, 'locked');
  s.post({ action: 'setcode', code: 'newcode99', k: KEY }); assert.ok(s.open('newcode99').ok);
  s.run('replaceToken()'); assert.equal(s.post({ action: 'sync', since: 0, token: s.token }).error, 'auth');
});
test('סריקת היומן: בסיס שקט, ואז נוסף, הוזז וירד', () => {
  const h = 36e5, base = Math.ceil(Date.now() / h) * h, ev = (i, t, k) => ({ i, t, a: base + k * h, z: base + (k + 1) * h }), list = [ev('a', 'שיעור', 24), ev('b', 'תרגול', 30), ev('c', 'מטלה', 40), ev('r', 'חוזר', 50), ev('r', 'חוזר', 218)];
  const s = makeServer(list), read = () => s.post({ action: 'sync', since: 0, token: s.token }).changes; s.run('scan()'); assert.deepEqual(read(), []);
  s.run('scan()'); assert.deepEqual(read(), []);
  list.splice(0, 5, ev('a', 'שיעור', 26), ev('c', 'מטלה', 40), ev('r', 'חוזר', 50), ev('r', 'חוזר', 219), ev('d', 'חדש', 60)); s.run('scan()');
  const r = read(); assert.equal(r.length, 1); assert.equal(r[0].p, 'meta/changes'); assert.deepEqual(r[0].v.items.map(x => x.k + ':' + x.t).sort(), ['gone:תרגול', 'moved:חוזר', 'moved:שיעור', 'new:חדש']);
  list.length = 0; assert.throws(() => s.run('scan()'), /ריק/); assert.equal(read()[0].v.items.length, 4);
});
test('מייל: רק עם הסוד הנכון, בלי כפילויות, ובלי גישה לשום דבר אחר', () => {
  const s = ready(), sec = 'm'.repeat(64), hash = require('crypto').createHash('sha256').update(sec).digest('hex'), it = i => ({ id: 'x' + i, t: 'הודעה\n' + i, f: 'מודל', x: 'א'.repeat(900), at: i });
  assert.equal(s.post({ action: 'mail', secret: '', items: [it(1)] }).error, 'auth');
  s.run(`SETUP.mailHash = '${hash}'; setup()`); assert.equal(s.post({ action: 'mail', secret: 'no', items: [it(1)] }).error, 'auth');
  assert.ok(s.post({ action: 'mail', secret: sec, items: [it(2), it(1)] }).ok); assert.ok(s.post({ action: 'mail', secret: sec, items: [it(2), it(3)] }).ok);
  const v = s.post({ action: 'sync', since: 0, token: s.token }).changes.find(c => c.p === 'meta/mail').v; assert.deepEqual(v.items.map(x => x.id), ['x1', 'x2', 'x3']); assert.equal(v.items[0].t, 'הודעה 1'); assert.equal(v.items[0].x.length, 240);
  assert.equal(s.post({ action: 'sync', since: 0, token: sec }).error, 'auth');
});
test('בלי אישור Google הקוד לבדו לא פותח, והמספר חד-פעמי ופג', () => {
  const s = ready(), go = ticket => s.post({ action: 'unlock', code: 'rightcode', ticket }); s.post({ action: 'setcode', code: 'rightcode', k: KEY });
  assert.equal(s.run('doGet()').h, undefined); assert.equal(go().error, 'google');
  const a = s.ticket(); assert.equal(go('x').error, 'google'); assert.ok(go(a).ok); assert.equal(go(a).error, 'google');
  const b = s.ticket(); s.props.set('TICKET', JSON.stringify({ ...JSON.parse(s.props.get('TICKET')), x: 1 })); assert.equal(go(b).error, 'google');
  const c = s.ticket(); for (let i = 0; i < 10; i++) go('1'); assert.equal(go(c).error, 'google');
  assert.equal(s.props.get('TRIES'), '0'); // ניחושים בלי Google לא נועלים את הקוד
});

/* ---------- התאמת הלו"ז והתראות ---------- */
const crypto = require('crypto'), CS = [{ id: 'a', name: 'אלף', exam: '2027-01-20', time: '14:30', load: 3, topics: [{ id: 'a1', name: 'נושא' }] }, { id: 'b', name: 'בית', exam: '2027-01-26', time: '09:00', load: 3 }];
const NOW = { d: '2026-12-28', m: 600 }, asObj = l => Object.fromEntries(l.map(t => [t.id, t]));
test('הלו"ז משתנה רק כשהאילוצים משתנים, ושומר על מה שנעשה ונערך', () => {
  const S = { dayEnd: '20:00' }, base = E.build({ settings: S, courses: CS }), args = { settings: S, courses: CS, now: NOW };
  assert.equal(E.adapt({ ...args, tasks: base, busy: [], was: [] }), null);
  assert.equal(E.adapt({ ...args, tasks: base, busy: [], was: null }), null);
  assert.equal(E.adapt({ ...args, tasks: base.slice(1), busy: [], was: [] }), null, 'משימה שנמחקה ביד לא חוזרת בלי סיבה');
  const day = base.filter(t => t.d === '2027-01-08'), done = base[0], mine = { ...day[1], auto: false, title: 'שלי' }, cur = base.map(t => t === done ? { ...t, done: true } : t === day[1] ? mine : t);
  const busy = [{ d: '2027-01-08', s: '08:00', e: '14:00', t: 'חתונה' }], r = E.adapt({ ...args, tasks: cur, busy, was: [] });
  const m = asObj(cur); r.del.forEach(i => delete m[i]); r.put.forEach(t => { m[t.id] = t; }); const after = Object.values(m);
  assert.equal(m[done.id].done, true); assert.deepEqual(m[mine.id], mine);
  for (const t of after.filter(t => t.d === '2027-01-08' && t.auto)) assert.ok(t.start >= '14:30');
  assert.equal(E.adapt({ ...args, tasks: after, busy, was: busy }), null, 'יציב אחרי התאמה');
  const seen = {}; for (const t of after) { const a = E.mins(t.start); for (const [x, y] of seen[t.d] || []) assert.ok(a >= y || a + t.mins <= x, 'חפיפה ' + t.id); (seen[t.d] ||= []).push([a, a + t.mins]); assert.ok(a + t.mins <= 1200); }
  const back = E.adapt({ ...args, tasks: after, busy: [], was: busy }); assert.ok(back.put.length);
  const gone = day[0], sk = E.adapt({ ...args, force: true, tasks: base.filter(t => t !== gone), busy: [], skips: [gone] }); assert.ok(!sk || !sk.put.some(t => t.d === gone.d && t.start === gone.start));
});
test('אחרי שיעור בקמפוס הלמידה מתחילה רק שעה אחריו, ומשימה מוקדמת מדי זזה', () => {
  const S = { dayEnd: '20:00', classes: ['אלף', 'בית'] }, d = '2027-01-04', at = busy => E.build({ settings: S, courses: CS, busy }).filter(t => t.d === d).map(t => t.start)[0];
  assert.equal(at([{ d, s: '08:00', e: '14:00', t: '\u200fאלף שיעור' }]), '15:00'); assert.equal(at([{ d, s: '08:00', e: '14:00', t: 'ארוחה' }]), '14:30');
  for (const t of ['אלף שיעור (מקוון)', 'אלף זום', 'צפייה אלף', 'אלף מועד א']) assert.ok(!E.isClass(t, S.classes), t);
  const base = E.build({ settings: { dayEnd: '20:00' }, courses: CS, busy: [{ d, s: '08:00', e: '14:00', t: 'אלף' }] }), busy = [{ d, s: '08:00', e: '14:00', t: 'אלף' }], r = E.adapt({ settings: S, courses: CS, tasks: base, busy, was: busy, now: NOW });
  assert.equal(r.put.find(t => t.d === d).start, '15:00');
});
test('באמצע יום: מה שהתחיל לא זז, ושום דבר לא נכנס לעבר', () => {
  const base = E.build({ settings: {}, courses: CS }), d = '2027-01-19', now = { d, m: 13 * 60 }, r = E.adapt({ settings: {}, courses: CS, tasks: base, now, was: [], busy: [{ d, s: '16:00', e: '17:00', t: 'x' }] });
  assert.ok(r.put.every(t => t.d > d || E.mins(t.start) >= 13 * 60 + 30)); const first = base.find(t => t.d === d); assert.ok(!r.del.includes(first.id));
});
const device = () => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const a = crypto.randomBytes(16); return { e, a, sub: { e: 'https://web.push.apple.com/x' + a.toString('hex'), p: e.getPublicKey('base64url'), a: a.toString('base64url') } }; };
function openPush(dev, bytes) { // פענוח עצמאי לפי RFC 8291, עם ההצפנה של node
  const b = Buffer.from(bytes.map(x => x & 255)), salt = b.subarray(0, 16), as = b.subarray(21, 86), h = (k, m) => crypto.createHmac('sha256', k).update(m).digest(); assert.equal(b[20], 65);
  const ikm = h(h(dev.a, dev.e.computeSecret(as)), Buffer.concat([Buffer.from('WebPush: info\0'), dev.e.getPublicKey(), as, Buffer.from([1])])), prk = h(salt, ikm);
  const c = crypto.createDecipheriv('aes-128-gcm', h(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16), h(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12)); c.setAuthTag(b.subarray(-16));
  const t = Buffer.concat([c.update(b.subarray(86, -16)), c.final()]); assert.equal(t.at(-1), 2); return JSON.parse(t.subarray(0, -1).toString());
}
test('RFC 8291: הדוגמה מהתקן יוצאת זהה', () => {
  const s = ready(), h = x => Buffer.from(x, 'base64url').toString('hex'), pr = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'; // המפתח הפרטי של השולח בדוגמה
  const minus = (BigInt('0x' + h(pr)) - 1n).toString(16).padStart(64, '0');
  const out = s.run(`Push.seal({ p: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', a: 'BTBZMqHH6r4Tts7J_aSIgg' }, 'When I grow up, I want to be a watermelon', '${minus}', ${JSON.stringify([...Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url')])})`);
  assert.equal(Buffer.from(out).toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
test('התראה: רק למכשיר מחובר, מוצפנת אליו, וחתומה', () => {
  const s = ready(), d = device(), P = (o, t = s.token) => s.post({ ...o, token: t });
  assert.equal(P({ action: 'push', sub: d.sub }, 'x').error, 'auth'); assert.equal(P({ action: 'push', sub: { ...d.sub, e: 'https://evil.example/x' } }).error, 'bad_request');
  assert.ok(P({ action: 'push', sub: d.sub }).ok); assert.ok(P({ action: 'pushtest', e: d.sub.e }).ok); assert.equal(P({ action: 'pushtest', e: 'x' }).error, 'no_sub');
  const m = s.sent[0]; assert.equal(openPush(d, m.payload).t, 'ההתראות עובדות'); assert.equal(m.headers['Content-Encoding'], 'aes128gcm');
  const [, jwt, k] = /^vapid t=(\S+), k=(\S+)$/.exec(m.headers.Authorization), [h, b, g] = jwt.split('.'), pub = Buffer.from(k, 'base64url');
  const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + b), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(g, 'base64url')));
  const c = JSON.parse(Buffer.from(b, 'base64url')); assert.equal(c.aud, 'https://web.push.apple.com'); assert.ok(c.exp - Date.now() / 1000 < 86400);
  s.reply(410); assert.equal(P({ action: 'pushtest', e: d.sub.e }).error, 'push'); assert.equal(s.props.get('SUBS'), '[]');
});
test('מתי נשלחות תזכורות, ומה שהגיע בלילה מחכה', () => {
  const s = ready(), send = l => s.post({ action: 'sync', since: 0, token: s.token, changes: l.map(([p, v]) => ({ p, v, t: 5 })) });
  const t = (id, start, o) => ['tasks/' + id, { id, d: '2027-01-19', start, mins: 120, course: 'a', kind: 'learn', topics: [], auto: true, ...o }];
  send([...CS.map(c => ['courses/' + c.id, c]), t('x', '09:00'), t('y', '12:00', { done: true }), t('z', '15:00', { course: 'b' })]);
  const at = (m, sent = []) => s.run(`study_(PropertiesService.getScriptProperties().getProperties(), '2027-01-19', ${m}, ${JSON.stringify(sent)})`);
  assert.deepEqual(at(400).length, 0); const am = at(480); assert.equal(am.length, 1); assert.match(am[0].t, /4 שעות/); assert.equal(am[0].b, '09:00 אלף\n15:00 בית');
  assert.deepEqual(Array.from(at(530, ['am']), x => x.t + '|' + x.b), ['ב-09:00: אלף|לימוד נושא: נושא, 120 דק׳']); assert.equal(at(530, ['am', 'x']).length, 0); assert.equal(at(710, ['am']).length, 0);
  assert.match(at(1080, ['am'])[0].t, /מחר המבחן/); send([['meta/prefs', { push: { task: false } }]]); assert.equal(at(530, ['am']).length, 0);
  const d = device(); s.post({ action: 'push', token: s.token, sub: d.sub }); s.run(`enqueue_(PropertiesService.getScriptProperties(), {}, 'mail', 'כותרת', 'גוף', '#today')`);
  s.run(`Utilities.formatDate = () => '2027-01-10 02:00'; tick()`); assert.equal(s.sent.length, 0); s.run(`Utilities.formatDate = () => '2027-01-10 08:10'; tick(); tick()`); assert.equal(s.sent.length, 1); assert.equal(openPush(d, s.sent[0].payload).t, 'כותרת');
});
test('סריקה: אירוע חדש ביומן מזיז את הלימוד, והיומן לא משתנה', () => {
  const iso = n => E.addDays(E.iso(new Date()), n), at = (n, h) => { const d = E.toDate(iso(n)); d.setHours(h); return +d; }, list = [{ i: 'q', t: 'רחוק', a: at(100, 9), z: at(100, 10) }], s = makeServer(list);
  const cs = [{ id: 'a', name: 'אלף', exam: iso(12), load: 3 }], S = { start: iso(2), examFrom: iso(9), dayEnd: '20:00' }, tasks = E.build({ settings: S, courses: cs });
  const sync = changes => s.post({ action: 'sync', since: 0, token: s.token, changes }).changes, live = () => sync().filter(c => c.p.startsWith('tasks/') && c.v).map(c => c.v);
  sync([['courses/a', cs[0]], ['meta/settings', S], ...tasks.map(t => ['tasks/' + t.id, t])].map(([p, v]) => ({ p, v, t: 5 })));
  s.run('scan()'); assert.deepEqual(live().map(t => t.id).sort(), tasks.map(t => t.id).sort());
  list.push({ i: 'w', t: 'חתונה', a: at(3, 8), z: at(3, 15) }); s.run('scan()');
  const day = live().filter(t => t.d === iso(3)); assert.ok(day.length); for (const t of day) assert.ok(t.start >= '15:30'); const ch = sync().find(c => c.p === 'meta/changes').v.items; assert.deepEqual(ch.map(x => x.k), ['new', 'plan']); assert.equal(list.length, 2);
});

test('כוונון: share, יום קצר לקורס אחרון, split, משקל נושא ותרגול ייעודי', () => {
  const cs = [{ id: 'a', name: 'אלף', exam: '2027-01-26', load: 3 }, { id: 'b', name: 'בית', exam: '2027-02-08', load: 3 }], sum = (l, c, k) => l.filter(t => t.course === c && (!k || t.kind === k)).reduce((n, t) => n + t.mins, 0);
  const base = E.build({ settings: {}, courses: cs }), day = E.build({ settings: {}, courses: [cs[0], { ...cs[1], day: 360 }] });
  assert.equal(base.filter(t => t.d === '2027-02-01').reduce((n, t) => n + t.mins, 0), 480); assert.equal(day.filter(t => t.d === '2027-02-01').reduce((n, t) => n + t.mins, 0), 360); assert.equal(day.filter(t => t.d === '2027-01-20').reduce((n, t) => n + t.mins, 0), 480);
  const three = [...cs, { id: 'c', name: 'גימל', exam: '2027-02-10', load: 3 }], x = E.build({ settings: {}, courses: three }), y = E.build({ settings: {}, courses: three.map(c => c.id === 'c' ? { ...c, share: 4 } : c) }); assert.ok(sum(y, 'c') > sum(x, 'c'));
  const sp = E.build({ settings: {}, courses: [cs[0], { ...cs[1], split: [.4, .8] }] }); assert.ok(sum(sp, 'b', 'practice') > sum(base, 'b', 'practice')); assert.equal(sum(sp, 'b'), sum(base, 'b'));
  const topics = [{ id: 'x', w: 1 }, { id: 'y', w: 9 }, { id: 'z', w: 5, drill: 180 }], out = E.assign(base, { ...cs[1], topics }), n = id => base.filter(t => t.kind === 'practice' && out[t.id]?.topics.includes(id)).length;
  assert.ok(n('y') > n('x')); assert.ok(base.some(t => t.kind === 'practice' && out[t.id]?.topics.join() === 'z'));
});

test('שעות ליום מסוים גוברות על השעות הרגילות', () => {
  const cs = [{ id: 'a', name: 'אלף', exam: '2027-01-26', load: 3 }], on = (days, d) => E.build({ settings: { days }, courses: cs }).filter(t => t.d === d).reduce((n, t) => n + t.mins, 0);
  assert.equal(on({}, '2027-01-15'), 240); assert.equal(on({ '2027-01-15': 60 }, '2027-01-15'), 60); assert.equal(on({ '2027-01-16': 300 }, '2027-01-16'), 300); assert.equal(on({ '2027-01-15': 0 }, '2027-01-15'), 0);
});

test('יומן משותף: רק אירוע בצבע לבנדר נחשב', () => {
  const ev = (t, h, c, all) => ({ t, a: Date.now() + h * 36e5, z: Date.now() + (h + 1) * 36e5, c, all }), s = makeServer([ev('שיעור', 30, '11')], [ev('שלו', 26, '11'), ev('בלי צבע', 27), ev('ביחד', 28, '1'), ev('יום שלם', 29, '1', true)]);
  const read = () => s.post({ action: 'calendar', from: '2027-01-01', to: '2027-02-01', token: s.token }), names = () => read().events.map(e => e.summary);
  assert.deepEqual(names(), ['שיעור']); s.run("SETUP.shared = 'both'"); assert.deepEqual(names(), ['ביחד', 'שיעור']);
  s.run('scan()'); assert.deepEqual([...s.run("read_(PropertiesService.getScriptProperties().getProperties(), 'scan/calendar').list.map(e => e.t)")], ['ביחד', 'שיעור']);
  s.run("SETUP.shared = 'missing'"); assert.throws(() => s.run('scan()'), /משותפים/); assert.equal(read().ok, undefined === read().ok ? undefined : false);
});

test('זמני לימוד שנכנסו ליומן לא נחשבים אילוץ', () => {
  const ev = (t, h) => ({ t, a: Date.now() + h * 36e5, z: Date.now() + (h + 1) * 36e5 }), s = makeServer([ev('שיעור', 30), ev('📚 קורס: תרגול', 31)]);
  assert.deepEqual(s.post({ action: 'calendar', from: '2027-01-01', to: '2027-02-01', token: s.token }).events.map(e => e.summary), ['שיעור']);
  s.run('scan()'); assert.equal(s.run("read_(PropertiesService.getScriptProperties().getProperties(), 'scan/calendar').list.length"), 1);
});

test('זמני הלימוד ביומן עוקבים אחרי הלו"ז, ורק הם', () => {
  const iso = n => E.addDays(E.iso(new Date()), n), at = (n, h) => { const d = E.toDate(iso(n)); d.setHours(h); return +d; }, M = 'נוסף מאפליקציית הלמידה';
  const mine = [{ t: 'שיעור', a: at(3, 8), z: at(3, 9) }, { t: '📚 ספר שלי', a: at(3, 10), z: at(3, 11) }, { t: 'אלף: פגישה', a: at(4, 10), z: at(4, 11), desc: M }, { t: '📚 אלף: ישן', a: at(-1, 9), z: at(-1, 10), desc: M }];
  const cal = [...mine], keep = JSON.stringify(mine), s = makeServer(cal), app = () => cal.filter(e => e.desc === M && e.t.startsWith('📚') && e.a > Date.now()).sort((a, b) => a.a - b.a), pub = () => s.run('publishSoon_()');
  let t = 5; const sync = o => s.post({ action: 'sync', since: 0, token: s.token, changes: Object.entries(o).map(([p, v]) => ({ p, v, t: ++t })) });
  assert.equal(pub(), 0); const T = (id, n, start, course = 'a') => ({ id, d: iso(n), start, mins: 60, course, kind: 'learn', topics: [] });
  sync({ 'courses/a': { id: 'a', name: 'אלף', exam: iso(20), topics: [{ id: 'x', name: 'קבוצות' }] }, 'courses/b': { id: 'b', name: 'בית', exam: iso(21) }, 'tasks/1': T('1', 2, '09:00'), 'tasks/2': T('2', 3, '14:00'), 'tasks/3': T('3', 3, '16:00', 'b') });
  assert.equal(pub(), 3); assert.deepEqual(app().map(e => e.t), ['📚 אלף: לימוד נושא: קבוצות', '📚 אלף: לימוד נושא: קבוצות', '📚 בית: לימוד נושא, חלק 1 מתוך 1']); assert.equal(app()[1].a, at(3, 14)); assert.equal(pub(), 0);
  const moved = app()[1]; sync({ 'tasks/2': T('2', 5, '11:00') }); assert.equal(pub(), 1); assert.equal(moved.a, at(5, 11)); assert.equal(app().length, 3);
  sync({ 'tasks/3': null }); assert.equal(pub(), 1); assert.equal(app().length, 2);
  sync({ 'tasks/1': null, 'tasks/2': null }); assert.equal(pub(), 0); assert.equal(app().length, 2); // לו"ז ריק לא מוחק
  assert.equal(JSON.stringify(cal.filter(e => mine.includes(e))), keep.replace(/("desc":"[^"]*")/g, '$1')); s.run('tick()');
  // הזזה ומחיקה ביד ביומן מגיעות לאפליקציה
  sync({ 'tasks/4': { ...T('4', 6, '09:00'), auto: true }, 'tasks/5': { ...T('5', 6, '11:00'), auto: true } }); assert.equal(pub(), 2); const live = () => Object.fromEntries(s.post({ action: 'sync', since: 0, token: s.token }).changes.map(c => [c.p, c.v]));
  const e = app()[0]; e.a = at(7, 15); e.z = at(7, 17); assert.equal(pub(), 0); let l = live(); assert.deepEqual([l['tasks/4'].d, l['tasks/4'].start, l['tasks/4'].mins, l['tasks/4'].auto], [iso(7), '15:00', 120, false]); assert.deepEqual(l['meta/skips'].items, [{ d: iso(6), start: '09:00', mins: 60 }]);
  cal.splice(cal.findIndex(x => x.a === at(6, 11)), 1); assert.equal(pub(), 0); l = live(); assert.equal(l['tasks/5'], null); assert.equal(app().length, 1);
  sync(Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(n => ['tasks/m' + n, { ...T('m' + n, 8, '0' + n + ':00'), auto: true }]))); assert.equal(pub(), 7); for (const x of app().filter(x => x.a < at(9, 0) && x.a > at(8, 0))) cal.splice(cal.indexOf(x), 1); assert.equal(pub(), 0); assert.equal(app().length, 1); assert.ok(live()['tasks/m1']);
});

test('סדר המבחנים: רק הקורס הבא מקדים, ולעולם לא ביום שלפני מבחן', () => {
  const cs = [['a', '2027-01-20'], ['b', '2027-01-26'], ['c', '2027-02-07'], ['d', '2027-02-11'], ['e', '2027-02-14'], ['f', '2027-02-25']].map(([id, exam]) => ({ id, name: id, exam, time: '09:00', load: 3 }));
  const check = l => { for (const t of l) { const i = cs.findIndex(c => c.id === t.course), next = cs.findIndex(c => c.exam > t.d); assert.ok(i === next || i === next + 1, t.id); if (cs[next].exam === E.addDays(t.d, 1)) assert.equal(i, next); } for (const d of new Set(l.map(t => t.d))) assert.ok(new Set(l.filter(t => t.d === d).map(t => t.course)).size <= 2); };
  const all = E.build({ settings: {}, courses: cs }); check(all); for (const c of cs) assert.ok(all.some(t => t.course === c.id));
  const now = { d: '2027-02-01', m: 0 }, r = E.adapt({ settings: {}, courses: cs, tasks: all.map(t => ({ ...t, done: t.d < now.d })), busy: [{ d: '2027-02-03', s: '09:00', e: '13:00', t: 'רופא' }], was: [], now });
  assert.ok(r); check(r.put.filter(t => t.d >= now.d)); assert.ok(!r.put.some(t => t.d < now.d));
});

test('הזזה ביד לפני הרישום הראשון נשמרת', () => {
  const iso = n => E.addDays(E.iso(new Date()), n), at = (n, h) => { const d = E.toDate(iso(n)); d.setHours(h); return +d; }, M = 'נוסף מאפליקציית הלמידה', id = n => 'a-' + iso(n) + '-0900';
  const cal = [2, 3].map(n => ({ i: id(n) + '@study', t: '📚 אלף: לימוד נושא', a: at(n, n === 3 ? 15 : 9), z: at(n, n === 3 ? 16 : 10), desc: M })), s = makeServer(cal);
  s.post({ action: 'sync', since: 0, token: s.token, changes: [['courses/a', { id: 'a', name: 'אלף', exam: iso(20) }], ...[2, 3].map(n => ['tasks/' + id(n), { id: id(n), d: iso(n), start: '09:00', mins: 60, course: 'a', kind: 'learn', topics: [], auto: true }])].map(([p, v]) => ({ p, v, t: 5 })) });
  s.run('publishSoon_()'); const l = Object.fromEntries(s.post({ action: 'sync', since: 0, token: s.token }).changes.map(c => [c.p, c.v])); assert.equal(l['tasks/' + id(3)].start, '15:00'); assert.equal(l['tasks/' + id(2)].start, '09:00'); assert.equal(cal[1].a, at(3, 15)); assert.equal(cal.length, 2);
});

test('need: קורס שחייב שעות מקבל אותן, גם בהתאמה, וביום מבחן לומדים רק אחריו', () => {
  const cs = [['a', '2027-01-26'], ['b', '2027-02-07'], ['c', '2027-02-11'], ['d', '2027-02-14']].map(([id, exam]) => ({ id, name: 'קורס-' + id, exam, time: '09:00', end: '12:00', load: 3 })); cs[3].need = 2880;
  const S = { days: { '2027-02-07': 240, '2027-02-11': 240 } }, sum = l => l.filter(t => t.course === 'd').reduce((n, t) => n + t.mins, 0), base = E.build({ settings: S, courses: cs });
  const check = l => { assert.ok(Math.abs(sum(l) - 2880) < 60, sum(l)); for (const t of l.filter(t => cs.some(c => c.exam === t.d))) assert.ok(t.start >= '14:00' && t.course === 'd'); for (const c of cs) assert.ok(l.filter(t => t.d === E.addDays(c.exam, -1)).every(t => t.course === c.id)); };
  check(base); assert.ok(base.some(t => t.course === 'c' && t.d === '2027-02-09'));
  const r = E.adapt({ settings: S, courses: cs, tasks: base, was: [], now: { d: '2027-01-27', m: 0 }, busy: [{ d: '2027-02-12', s: '08:00', e: '20:00', t: 'אירוע' }] }), gone = new Set([...r.del, ...r.put.map(t => t.id)]);
  check(base.filter(t => !gone.has(t.id)).concat(r.put));
});
