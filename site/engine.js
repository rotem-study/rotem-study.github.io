// מנוע הלו"ז: פונקציות טהורות, רצות גם בדפדפן וגם ב-node
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
  const diff = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
  const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const hhmm = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;

  const DEFAULTS = { start: '2027-01-02', examFrom: '2027-01-19', wd: 120, we: 240, full: 480, dayStart: '09:00', dayEnd: '21:30' };
  // משימות לימוד שוטפות שכבר רשומות ביומן: מתקופת המבחנים והלאה הן לא חוסמות זמן
  const OWN_STUDY = /^(מטלה|צפייה|קריאת סיכום)/;
  const isExam = t => /מועד\s*[אב]/.test(t);

  // חלונות פנויים ביום, אחרי הורדת אירועים ורווח של חצי שעה סביבם
  function freeWindows(d, busy, S) {
    let w = [[mins(S.dayStart), mins(S.dayEnd)]];
    for (const b of busy) {
      if (b.d !== d || !b.s) continue;
      if (d >= S.examFrom && OWN_STUDY.test(b.t)) continue;
      const pad = b.tight ? 0 : 30, a = mins(b.s) - pad, z = mins(b.e) + pad;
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

  const topicWeight = t => (t.size || 3) * (t.hard || 3);

  function kindAt(i, n) {
    if (n > 2 && i === n - 1) return 'final';
    const p = (i + .5) / n;
    return p < .55 ? 'learn' : p < .82 ? 'practice' : 'mock';
  }

  function build({ settings, courses, busy = [], keep = [], from }) {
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
        continue;
      }
      const wk = toDate(d).getDay();
      let cap = d >= S.examFrom ? S.full : wk >= 5 ? S.we : S.wd;
      cap -= keep.filter(k => k.d === d).reduce((a, k) => a + k.mins, 0);
      blocks.push(...dayBlocks(d, cap, all, S));
    }
    const open = blocks.filter(b => !b.course);
    const before = e => open.filter(b => b.d < e).reduce((a, b) => a + b.mins, 0);
    const capBy = cs.map(c => before(c.exam)), goal = cs.map(() => 0);
    // חלוקה הוגנת: מוסיפים חצי שעה בכל פעם לקורס שקיבל הכי מעט ביחס לעומס שלו, כל עוד זה אפשרי עד המבחן
    for (;;) {
      const order = cs.map((c, i) => i).sort((a, b) => goal[a] / (cs[a].load || 3) - goal[b] / (cs[b].load || 3));
      const pick = order.find(i => { let sum = 0; return cs.every((c, j) => { sum += goal[j] + (j === i ? 30 : 0); return sum <= capBy[j]; }); });
      if (pick === undefined) break;
      goal[pick] += 30;
    }
    const left = goal.slice();
    for (let i = open.length - 1; i >= 0; i--) {
      const b = open[i], idx = cs.map((c, j) => j).filter(j => cs[j].exam > b.d);
      const need = idx.filter(j => left[j] >= b.mins / 2), list = need.length ? need : idx;
      const day = open.filter(x => x.d === b.d);
      const eve = examOn[addDays(b.d, 1)];
      let j = list[0];
      if (eve) j = cs.indexOf(eve);
      else if (day.length > 1 && day[day.length - 1] === b && need.length > 1) j = need[1];
      b.course = cs[j].id; left[j] -= b.mins;
    }
    for (const c of cs) {
      const mine = open.filter(b => b.course === c.id), n = mine.length;
      mine.forEach((b, i) => { b.kind = kindAt(i, n); });
    }
    return blocks.sort((a, b) => a.d + a.start < b.d + b.start ? -1 : 1)
      .map(b => ({ id: `a-${b.d}-${b.start.replace(':', '')}`, d: b.d, start: b.start, mins: b.mins, course: b.course, kind: b.kind, topics: [], part: null, title: '', note: '', done: false, auto: true }));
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
    const half = Math.ceil(ts.length / 2), per = Math.max(2, Math.ceil(ts.length / Math.max(1, practice.length)));
    practice.forEach((b, i) => { const set = new Set(); for (let k = 0; k < per; k++) { const n = i * per + k; set.add(ts[(Math.floor(n / 2) + (n % 2 ? half : 0)) % ts.length].id); } out[b.id] = { topics: [...set] }; });
    return out;
  }

  // איך לומדים בכל סוג משימה. p = חלק מהזמן
  const KINDS = {
    learn: { name: 'לימוד נושא', steps: [[.1, 'לפני שפותחים מחברת: לכתוב מהזיכרון מה היה בפעם הקודמת.'], [.4, 'לעבור על המצגת והסיכום, ובכל רעיון לשאול "למה זה נכון?" ולענות במילים שלך.'], [.1, 'הפסקה. בלי מסך, אם אפשר.'], [.25, 'לסגור הכול ולכתוב על דף ריק את עיקרי הנושא. אחר כך לפתוח ולהשלים בצבע אחר.'], [.15, 'לענות על שאלות הנושא באתר ולסמן מה דורש חיזוק.']] },
    practice: { name: 'תרגול ושליפה', steps: [[.15, 'סבב כרטיסיות של כל מה שמסומן "לחיזוק" או "לא הצלחתי".'], [.4, 'תרגול שאלות מנושאים מעורבבים, בלי להציץ בחומר.'], [.1, 'הפסקה.'], [.25, 'לחזור לכל טעות: לקרוא את הסימוכין ולהסביר בקול למה התשובה הנכונה נכונה.'], [.1, 'לענות שוב רק על השאלות שנפלת בהן.']] },
    mock: { name: 'סימולציית מבחן', steps: [[.6, 'לפתור מבחן לדוגמה (או חלק ממנו) בתנאי מבחן: שעון, בלי טלפון, ורק עם חומר העזר שמותר.'], [.1, 'הפסקה לפני שבודקים.'], [.3, 'לבדוק, לסווג כל טעות (לא ידעתי, התבלבלתי או לא קראתי עד הסוף) ולסמן את הנושאים החלשים.']] },
    final: { name: 'סגירה לפני המבחן', steps: [[.4, 'רק הנושאים שעדיין מסומנים אדום או צהוב. לא פותחים חומר חדש.'], [.3, 'דף אחד מהזיכרון עם הנוסחאות, המושגים וההבחנות שמתבלבלים בהן.'], [.1, 'לבדוק מקום, שעה, ציוד וחומר עזר מותר.'], [.2, 'סבב כרטיסיות קצר, ואז לעצור וללכת לישון בזמן.']] },
    warm: { name: 'חימום לפני המבחן', steps: [[.6, 'לעבור על דף הסיכום ועל כמה כרטיסיות שכבר יודעים.'], [.4, 'לאכול, לארגן תיק ולצאת עם מרווח זמן.']] },
    own: { name: 'משימה שלי', steps: [] }
  };

  root.Engine = { build, assign, freeWindows, addDays, diff, toDate, iso, mins, hhmm, isExam, KINDS, DEFAULTS, topicWeight, OWN_STUDY };
  if (typeof module !== 'undefined') module.exports = root.Engine;
})(typeof window !== 'undefined' ? window : globalThis);
