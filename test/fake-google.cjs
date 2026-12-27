// מריץ את server/Code.gs עם תחליפים לשירותי גוגל
const fs = require('fs'), path = require('path'), vm = require('vm');
exports.makeServer = (events = []) => {
  const props = new Map([['TOKEN', 'test-token-test-token-1234'], ['CALENDAR_ID', 'cal']]);
  const P = { getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v), setProperties: o => Object.entries(o).forEach(([k, v]) => props.set(k, v)), getProperties: () => Object.fromEntries(props), deleteProperty: k => props.delete(k) };
  const ctx = vm.createContext({ console, PropertiesService: { getScriptProperties: () => P }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ setMimeType: () => s }) },
    CalendarApp: { getCalendarById: () => ({ getEvents: () => events.map(e => ({ isAllDayEvent: () => false, getTitle: () => e.t, getStartTime: () => e.a, getEndTime: () => e.z })) }) }, Utilities: { formatDate: d => d, parseDate: s => s } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../server/Code.gs'), 'utf8'), ctx);
  return { props, token: props.get('TOKEN'), post: b => JSON.parse(ctx.doPost({ postData: { contents: typeof b === 'string' ? b : JSON.stringify(b) } })) };
};
