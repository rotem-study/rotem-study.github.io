// מנוע הלו"ז: פונקציות טהורות, רצות גם בדפדפן וגם ב-node
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
  const diff = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
  const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const hhmm = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;

  const DEFAULTS = { start: '2027-01-02', examFrom: '2027-01-19', wd: 120, we: 240, full: 480, dayStart: '09:00', dayEnd: '20:00' };
  // משימות לימוד שוטפות שכבר רשומות ביומן: מתקופת המבחנים והלאה הן לא חוסמות זמן
  const OWN_STUDY = /^(מטלה|צפייה|קריאת סיכום)/;
  const isExam = t => /מועד\s*[אב]/.test(t);

  // שיעור בקמפוס: אחריו צריך שעה כדי לחזור הביתה. S.classes = שמות הקורסים. שיעור מקוון, מטלה וצפייה הם מהבית
  const plain = t => String(t || '').replace(/[\u200e\u200f]/g, '').trim();
  const isClass = (t, names = []) => { t = plain(t); return !/מקוון|זום|zoom/i.test(t) && !OWN_STUDY.test(t) && !isExam(t) && names.some(n => n && t.startsWith(plain(n))); };
  const after = (b, S) => b.tight ? 0 : isClass(b.t, S.classes) ? 60 : 30;
  // חלונות פנויים ביום, אחרי הורדת אירועים, חצי שעה לפניהם, וחצי שעה (או שעה, אחרי שיעור) אחריהם
  function freeWindows(d, busy, S) {
    let w = [[mins(S.dayStart), mins(S.dayEnd)]];
    for (const b of busy) {
      if (b.d !== d || !b.s) continue;
      if (d >= S.examFrom && OWN_STUDY.test(b.t)) continue;
      const a = mins(b.s) - (b.tight ? 0 : 30), z = mins(b.e) + after(b, S);
      w = w.flatMap(([x, y]) => z <= x || a >= y ? [[x, y]] : [[x, a], [z, y]].filter(([p, q]) => q - p >= 45));
    }
    return w;
  }

  // שיבוץ דקות הלמידה של היום בתוך החלונות: קודם בלוק של שעתיים, אחר כך שעה
  function dayBlocks(d, cap, busy, S) {
    let w = freeWindows(d, busy, S), out = [];
    for (const size of [120, 90, 60, 45]) {
      for (let i = 0; i < w.length && cap >= size;) {
        const [a, z] = w[i];
        if (z - a >= size) { const s = Math.ceil(a / 15) * 15; if (s + size > z) { i++; continue; } out.push({ d, start: hhmm(s), mins: size }); cap -= size; w[i] = [s + size + 30, z]; }
        else i++;
      }
    }
    return out.sort((x, y) => x.start < y.start ? -1 : 1);
  }

  // כוונון שלא מופיע בטפסים. בקורס: share = משקל מדויק במקום load, need = דקות שהקורס חייב לקבל, day = דקות ביום כשזה הקורס היחיד שנשאר, split = איפה נגמר הלימוד ואיפה התרגול.
  // בנושא: w = משקל מדויק במקום גודל כפול קושי, drill = דקות תרגול שמוקדשות רק לו
  const weight = c => c.share || c.load || 3, topicWeight = t => t.w || (t.size || 3) * (t.hard || 3);

  function kindAt(i, n, [learn, practice] = [.55, .82]) {
    if (n > 2 && i === n - 1) return 'final';
    const p = (i + .5) / n;
    return p < learn ? 'learn' : p < practice ? 'practice' : 'mock';
  }

  // credit: דקות שכבר נלמדו בכל קורס, כדי שבנייה באמצע התקופה תשמור על החלוקה
  function build({ settings, courses, busy = [], keep = [], from, credit = {} }) {
    const S = { ...DEFAULTS, ...settings };
    const cs = courses.filter(c => c.exam && !c.sample).sort((a, b) => a.exam < b.exam ? -1 : 1);
    if (!cs.length) return [];
    const first = from && from > S.start ? from : S.start, last = cs[cs.length - 1].exam;
    const examOn = Object.fromEntries(cs.map(c => [c.exam, c]));
    const kept = keep.map(k => ({ d: k.d, s: k.start || null, e: k.start ? hhmm(Math.min(1439, mins(k.start) + k.mins)) : null, t: '', tight: true }));
    const all = busy.filter(b => !isExam(b.t)).concat(kept), blocks = [];
    for (let d = first; d < last; d = addDays(d, 1)) {
      if (examOn[d]) {
        const c = examOn[d];
        if (mins(c.time || '09:00') >= 780 && !keep.some(k => k.d === d)) blocks.push({ d, start: '10:00', mins: 45, course: c.id, kind: 'warm' });
        // אחר הצהריים של יום מבחן פנוי, אלא אם נקבעו לו שעות: אז לומדים למבחן הבא, משעתיים אחרי סוף המבחן
        if (S.days?.[d] && c.end) blocks.push(...dayBlocks(d, S.days[d] - keep.filter(k => k.d === d).reduce((a, k) => a + k.mins, 0), all.concat({ d, s: '00:00', e: hhmm(Math.min(1439, mins(c.end) + 120)), t: '', tight: true }), S));
        continue;
      }
      const wk = toDate(d).getDay();
      let cap = d >= S.examFrom ? S.full : wk >= 5 ? S.we : S.wd;
      const ahead = cs.filter(c => c.exam > d); if (ahead.length === 1 && ahead[0].day) cap = Math.min(cap, ahead[0].day);
      if (S.days?.[d] !== undefined) cap = S.days[d]; // יום שנקבעו לו שעות משלו
      cap -= keep.filter(k => k.d === d).reduce((a, k) => a + k.mins, 0);
      blocks.push(...dayBlocks(d, cap, all, S));
    }
    const every = blocks.filter(b => !b.course);
    // לומדים לפי סדר המבחנים: הימים שבין מבחן למבחן שייכים למבחן הבא. רק הקורס שאחריו יכול להקדים לתוכם, כשחסר לו זמן, ולעולם לא ביום שלפני המבחן
    const total = l => l.reduce((a, b) => a + b.mins, 0), days = l => [...new Set(l.map(b => b.d))].map(d => l.filter(b => b.d === d));
    const part = (l, i) => l.filter(b => b.d < cs[i].exam && (!i || b.d >= cs[i - 1].exam)), calm = (l, i) => l.filter(b => b.d !== addDays(cs[i].exam, -1));
    // קורס עם need מקבל קודם את הדקות האלה, מהסוף להתחלה: הימים שלו, ואז אחר הצהריים בימים של שני הקורסים שלפניו, כך שהם נשארים בבוקר עד המבחן שלהם
    cs.forEach((c, i) => {
      if (!c.need) return;
      let n = c.need - (credit[c.id] || 0) - keep.filter(k => k.course === c.id && !k.done).reduce((a, k) => a + k.mins, 0);
      const take = l => l.slice().reverse().forEach(b => { if (!b.course && n >= 45) { b.course = c.id; n -= b.mins; } });
      const half = l => days(l).flatMap(x => x.length > 2 ? x.slice(Math.ceil(x.length / 2)) : x);
      take(part(every, i)); if (i > 0) take(half(calm(part(every, i - 1), i - 1))); if (i > 1) take(half(calm(part(every, i - 2), i - 2)));
    });
    const open = every.filter(b => !b.course), busyDay = new Set(every.filter(b => b.course).map(b => b.d));
    const seg = cs.map((c, i) => part(open, i)), size = seg.map(total);
    const eve = cs.map((c, i) => total(seg[i].filter(b => b.d === addDays(c.exam, -1) || busyDay.has(b.d)))), goal = cs.map(() => 0);
    const early = g => { const e = g.map(() => 0); for (let i = g.length - 1; i >= 0; i--) { e[i] = Math.max(0, g[i] - size[i] + (e[i + 1] || 0)); if (e[i] > (i ? size[i - 1] - eve[i - 1] : 0)) return null; } return e; };
    // חלוקה הוגנת: מוסיפים חצי שעה בכל פעם לקורס שקיבל הכי מעט ביחס לעומס שלו, כל עוד זה אפשרי
    for (;;) {
      const order = cs.map((c, i) => i).sort((a, b) => (goal[a] + (credit[cs[a].id] || 0)) / weight(cs[a]) - (goal[b] + (credit[cs[b].id] || 0)) / weight(cs[b]));
      const pick = order.find(i => !cs[i].need && early(goal.map((g, j) => g + (j === i ? 30 : 0))));
      if (pick === undefined) break;
      goal[pick] += 30;
    }
    const lead = early(goal);
    cs.forEach((c, i) => {
      seg[i].forEach(b => { b.course = c.id; });
      const next = cs[i + 1]; let need = next ? lead[i + 1] : 0; if (need < 30) return;
      const give = l => { l.forEach(b => { if (b.course !== next.id) { b.course = next.id; need -= b.mins; } }); }, free = days(calm(seg[i], i).filter(b => !busyDay.has(b.d))); // ביום שכבר יש בו שני קורסים לא מוסיפים שלישי
      if (free.some(l => l.length > 3)) { // ימים מלאים: בוקר לקורס הקרוב ואחר הצהריים לבא אחריו, ואם זה לא מספיק גם ימים שלמים
        for (const l of free.slice().reverse()) if (need >= 60) give(l.slice(Math.ceil(l.length / 2)));
        for (const l of free) if (need >= 60) give(l);
      } else { // ימים קצרים: יום שלם לכל קורס, לסירוגין, כמה שיותר מאוחר. היומיים שלפני המבחן נשארים לקורס הקרוב
        const pool = free.length > 3 ? free.slice(0, -1) : free; let k = pool.length - 1; while (k > 0 && total(pool.filter((l, x) => x >= k && (x - k) % 2 === 0).flat()) < need - 30) k--;
        pool.forEach((l, x) => { if (x >= k && (x - k) % 2 === 0 && need >= 30) give(l); });
        for (const l of pool.slice().reverse()) if (need >= 60) give(l);
      }
    });
    for (const c of cs) {
      const mine = every.filter(b => b.course === c.id), n = mine.length;
      mine.forEach((b, i) => { b.kind = kindAt(i, n, c.split); });
    }
    return blocks.sort((a, b) => a.d + a.start < b.d + b.start ? -1 : 1)
      .map(b => ({ id: `a-${b.d}-${b.start.replace(':', '')}`, d: b.d, start: b.start, mins: b.mins, course: b.course, kind: b.kind, topics: [], part: null, title: '', note: '', done: false, auto: true }));
  }

  // התאמת לו"ז קיים לאילוצים. was = האילוצים שלפיהם נבנה (null אם לא ידוע), now = {d, m} עכשיו, skips = משימות שנמחקו ביד.
  // מה שנעשה, מה שנערך ביד ומה שכבר התחיל נשארים. בלי force מחזיר null אם הזמן הפנוי לא השתנה ואין התנגשות
  function adapt({ settings, courses, tasks, busy, was = null, skips = [], now, force }) {
    const S = { ...DEFAULTS, ...settings }, ids = new Set(courses.map(c => c.id)), last = courses.map(c => c.exam).filter(Boolean).sort().pop();
    if (!last) return null;
    const soon = now.m + 30, started = t => t.d < now.d || (t.d === now.d && t.start && mins(t.start) <= soon);
    const stay = tasks.filter(t => t.done || !t.auto || !ids.has(t.course) || started(t)), old = tasks.filter(t => !stay.includes(t));
    const past = [{ d: now.d, s: '00:00', e: hhmm(Math.min(1439, soon)), t: '', tight: true }];
    if (!force) {
      const slots = (d, b) => JSON.stringify(freeWindows(d, b.filter(x => !isExam(x.t)).concat(past), S)); let diff = false;
      if (was) for (let d = now.d > S.start ? now.d : S.start; d < last && !diff; d = addDays(d, 1)) diff = slots(d, was) !== slots(d, busy);
      const hit = old.some(t => busy.some(b => b.d === t.d && b.s && !isExam(b.t) && !(t.d >= S.examFrom && OWN_STUDY.test(b.t)) && mins(b.s) < mins(t.start) + t.mins && mins(b.e) + (isClass(b.t, S.classes) ? 60 : 0) > mins(t.start)));
      if (!diff && !hit) return null;
    }
    const credit = {}; for (const t of tasks) if (t.done) credit[t.course] = (credit[t.course] || 0) + t.mins;
    const fresh = build({ settings, courses, busy: busy.concat(past), keep: stay.concat(skips).filter(t => t.d >= now.d), from: now.d, credit });
    const have = Object.fromEntries(old.map(t => [t.id, t])), taken = new Set(stay.map(t => t.id)), next = fresh.filter(t => !taken.has(t.id)), left = new Set(next.map(t => t.id));
    const same = (a, b) => a && a.course === b.course && a.kind === b.kind && a.mins === b.mins;
    const put = next.filter(t => !same(have[t.id], t)), del = old.filter(t => !left.has(t.id)).map(t => t.id);
    return put.length || del.length ? { put, del, n: Math.max(put.length, del.length) } : null;
  }

  // אילו נושאים בכל משימה: לימוד לפי סדר הסילבוס ומשקל הנושא, תרגול בזוגות מעורבבים. מחושב בזמן התצוגה, כך ששינוי בנושאים מתעדכן מיד
  function assign(tasks, course) {
    const out = {}, ts = course.topics || [];
    const mine = tasks.filter(t => t.course === course.id && !t.title).sort((a, b) => a.d + (a.start || '99') < b.d + (b.start || '99') ? -1 : 1);
    const learn = mine.filter(t => t.kind === 'learn'), practice = mine.filter(t => t.kind === 'practice');
    if (!ts.length) { learn.forEach((t, i) => { out[t.id] = { topics: [], part: [i + 1, learn.length] }; }); return out; }
    const total = ts.reduce((a, t) => a + topicWeight(t), 0), mm = learn.reduce((a, t) => a + t.mins, 0);
    let at = 0;
    for (const b of learn) {
      const p0 = at / mm * total, p1 = (at + b.mins) / mm * total, hit = []; at += b.mins; let acc = 0;
      for (const t of ts) { const a = acc, z = acc += topicWeight(t), o = Math.min(z, p1) - Math.max(a, p0); if (o > 0) hit.push([t.id, o, o / topicWeight(t)]); }
      const keep = hit.filter(h => h[1] > total / mm * 14 || h[2] > .5); out[b.id] = { topics: (keep.length ? keep : hit).map(h => h[0]) };
    }
    // נושא עם drill מקבל משימות תרגול משלו, מפוזרות על פני התקופה
    for (const t of ts.filter(t => t.drill)) {
      const n = Math.min(practice.length - 1, Math.round(t.drill / (practice.reduce((a, b) => a + b.mins, 0) / practice.length || 1)));
      for (let k = n - 1; k >= 0; k--) out[practice.splice(Math.floor((k + .5) * practice.length / n), 1)[0].id] = { topics: [t.id] };
    }
    const half = Math.ceil(ts.length / 2), per = Math.max(2, Math.ceil(ts.length / Math.max(1, practice.length))), turn = ts.map(() => 0), exact = ts.some(t => t.w);
    // עם משקלים מדויקים, כל נושא חוזר לפי משקלו ובמרווחים שווים. בלעדיהם כולם שווים, חצי ראשון מול חצי שני
    const heavy = () => { let j = 0; ts.forEach((t, i) => { turn[i] += topicWeight(t); if (turn[i] > turn[j]) j = i; }); turn[j] -= total; return ts[j].id; };
    practice.forEach((b, i) => { const set = new Set(); for (let k = 0; k < per; k++) { const n = i * per + k; set.add(exact ? heavy() : ts[(Math.floor(n / 2) + (n % 2 ? half : 0)) % ts.length].id); } out[b.id] = { topics: [...set] }; });
    return out;
  }

  // איך לומדים בכל סוג משימה. p = חלק מהזמן
  const KINDS = {
    learn: { name: 'לימוד נושא', steps: [[.1, 'לפני שפותחים מחברת: לכתוב מהזיכרון מה היה בפעם הקודמת.'], [.4, 'לעבור על המצגת והסיכום, ובכל רעיון לשאול "למה זה נכון?" ולענות במילים שלך.'], [.1, 'הפסקה. בלי מסך, אם אפשר.'], [.25, 'לסגור הכול ולכתוב על דף ריק את עיקרי הנושא. אחר כך לפתוח ולהשלים בצבע אחר.'], [.15, 'לענות על שאלות הנושא באתר ולסמן מה דורש חיזוק.']] },
    practice: { name: 'תרגול ושליפה', steps: [[.15, 'סבב על כל מה שמסומן "לחיזוק" או "לא הצלחתי".'], [.4, 'תרגול שאלות מנושאים מעורבבים, בלי להציץ בחומר.'], [.1, 'הפסקה.'], [.25, 'לחזור לכל טעות: לקרוא את הסימוכין ולהסביר בקול למה התשובה הנכונה נכונה.'], [.1, 'לענות שוב רק על השאלות שנפלת בהן.']] },
    mock: { name: 'סימולציית מבחן', steps: [[.6, 'לפתור מבחן לדוגמה (או חלק ממנו) בתנאי מבחן: שעון, בלי טלפון, ורק עם חומר העזר שמותר.'], [.1, 'הפסקה לפני שבודקים.'], [.3, 'לבדוק, לסווג כל טעות (לא ידעתי, התבלבלתי או לא קראתי עד הסוף) ולסמן את הנושאים החלשים.']] },
    final: { name: 'סגירה לפני המבחן', steps: [[.4, 'רק הנושאים שעדיין מסומנים אדום או צהוב. לא פותחים חומר חדש.'], [.3, 'דף אחד מהזיכרון עם הנוסחאות, המושגים וההבחנות שמתבלבלים בהן.'], [.1, 'לבדוק מקום, שעה, ציוד וחומר עזר מותר.'], [.2, 'סבב שאלות קצר, ואז לעצור וללכת לישון בזמן.']] },
    warm: { name: 'חימום לפני המבחן', steps: [[.6, 'לעבור על דף הסיכום ועל כמה שאלות שכבר יודעים.'], [.4, 'לאכול, לארגן תיק ולצאת עם מרווח זמן.']] },
    own: { name: 'משימה שלי', steps: [] }
  };

  root.Engine = { build, adapt, assign, freeWindows, addDays, diff, toDate, iso, mins, hhmm, isExam, isClass, KINDS, DEFAULTS, topicWeight, OWN_STUDY };
  if (typeof module !== 'undefined') module.exports = root.Engine;
})(typeof window !== 'undefined' ? window : globalThis);
