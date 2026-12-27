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
  assert.deepEqual(ready().logs, ['מוכן']);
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
