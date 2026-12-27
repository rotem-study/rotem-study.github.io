// מריץ את server/Code.gs עם תחליפים לשירותי גוגל
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
exports.makeServer = (events = []) => {
  const props = new Map([['TOKEN', 'test-token-test-token-1234'], ['CALENDAR_ID', 'cal']]);
  const P = { getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v), setProperties: o => Object.entries(o).forEach(([k, v]) => props.set(k, v)), getProperties: () => Object.fromEntries(props), deleteProperty: k => props.delete(k) };
  const logs = [], ctx = vm.createContext({ console: { ...console, log: x => logs.push(x) }, PropertiesService: { getScriptProperties: () => P }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, HtmlService: { createHtmlOutput: h => ({ h, setTitle() { return this; }, addMetaTag() { return this; } }) }, ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ setMimeType: () => s }) },
    CalendarApp: { getCalendarsByName: n => n === 'cal' ? [{ getId: () => 'cal' }] : [], getCalendarById: () => ({ getEvents: () => events.map(e => ({ getId: () => e.i || e.t, isAllDayEvent: () => false, getTitle: () => e.t, getStartTime: () => e.a, getEndTime: () => e.z })) }) }, Utilities: { DigestAlgorithm: {}, Charset: {}, computeDigest: (_a, x) => [...new Int8Array(crypto.createHash('sha256').update(x).digest())], getUuid: () => crypto.randomUUID(), formatDate: d => d, parseDate: s => s } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../server/Code.gs'), 'utf8'), ctx);
  const ticket = () => { ctx.LOGIN_PAGE = true; const h = ctx.doGet().h; ctx.LOGIN_PAGE = false; return h.match(/#t=(\d{8})/)[1]; };
  return { ticket, props, logs, run: js => vm.runInContext(js, ctx), token: props.get('TOKEN'), post: b => JSON.parse(ctx.doPost({ postData: { contents: typeof b === 'string' ? b : JSON.stringify(b) } })) };
};
