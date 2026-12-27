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
test('ההתקנה יוצרת סוד חדש ומדפיסה קוד חיבור', () => {
  const s = makeServer(), url = 'https://script.google.com/macros/s/AB_c-1/exec', last = () => JSON.parse(Buffer.from(s.logs.at(-1), 'base64url'));
  assert.throws(() => s.run('setup()'));
  s.run(`SETUP = { url: '${url}', calendar: 'cal' }; replaceToken()`); const a = last();
  assert.equal(a.u, url); assert.equal(a.t.length, 64); assert.equal(s.post({ action: 'sync', since: 0, token: a.t }).ok, true);
  s.run('setup()'); assert.equal(last().t, a.t);
  s.run('replaceToken()'); assert.equal(s.post({ action: 'sync', since: 0, token: a.t }).error, 'auth');
  s.run("SETUP.calendar = 'אין כזה'"); assert.throws(() => s.run('setup()'));
});
