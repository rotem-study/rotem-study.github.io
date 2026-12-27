{
const E = window.Engine, $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['#ffd23f', '#ff8a73', '#72e0c1', '#86c8ff', '#ff9fd6', '#c5e86c', '#d9b8ff', '#ffb35c'];
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const TYPES = { mc: 'אמריקאית', tf: 'נכון / לא נכון', card: 'כרטיסייה' };
const MARK = { knew: ['ידעתי', 'k'], weak: ['לחיזוק', 'w'], failed: ['לא הצלחתי', 'f'] };
const CAL_ID = ''; // היומן מוגדר בצד השרת, לא בקוד הפתוח
const CAL_SERVER = 'Google Calendar';

const today = () => E.iso(new Date());
const heDate = (s, wd = true) => { const d = E.toDate(s); return (wd ? (d.getDay() === 6 ? 'שבת, ' : `יום ${DAYS[d.getDay()]}, `) : '') + `${d.getDate()} ב${MONTHS[d.getMonth()]}`; };
const dur = m => { const h = Math.floor(m / 60), r = m % 60; const a = h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : h ? `${h} שעות` : ''; return r ? (h ? `${a} ו-${r} דק׳` : `${r} דק׳`) : a || '0'; };
const hrs = m => `${Math.round(m / 30) / 2}`;
const inDays = n => n === 0 ? 'היום' : n === 1 ? 'מחר' : n === 2 ? 'בעוד יומיים' : n < 0 ? 'עבר' : `בעוד ${n} ימים`;

/* ---------- נתונים ---------- */
const D = { courses: {}, tasks: {}, content: {}, marks: {}, meta: {}, limits: {} };
let db = null, ready = false, downloads = null, mcp = null, desktop = null, canInstall = false;
const queue = {}; // כתיבה אחת בכל פעם לכל מסמך; האחרונה קובעת
function put(coll, id, data) {
  if (data === null) delete D[coll][id]; else D[coll][id] = data;
  if (!db) return;
  const key = coll + '/' + id, q = queue[key] ||= { busy: false, next: undefined };
  q.next = data; if (!q.busy) flush(key, q);
}
async function flush(key, q) {
  q.busy = true;
  while (q.next !== undefined) {
    const v = q.next; q.next = undefined; const ref = db.doc(key);
    const write = () => v === null ? ref.delete() : ref.set(v);
    try { await write(); }
    catch (e) {
      if (e?.code === 'unavailable') { await new Promise(r => setTimeout(r, 900 + Math.random() * 900)); try { await write(); continue; } catch { /* מדווח למטה */ } }
      note('השינוי האחרון לא נשמר. בדקי חיבור לאינטרנט ונסי שוב.');
    }
  }
  q.busy = false;
}
const settings = () => ({ ...E.DEFAULTS, ...(D.meta.settings || {}) });
const courseList = () => Object.values(D.courses).sort((a, b) => (a.sample ? 1 : 0) - (b.sample ? 1 : 0) || (a.exam || '9').localeCompare(b.exam || '9'));
const color = id => COLORS[(D.courses[id]?.color ?? 6) % COLORS.length];
const taskList = () => Object.values(D.tasks).sort((a, b) => (a.d + (a.start || '99')).localeCompare(b.d + (b.start || '99')));
const questions = cid => Object.values(D.content).filter(c => c.course === cid).flatMap(c => c.items || []);
const markOf = (cid, qid) => D.marks[cid]?.m?.[qid];
const events = () => [...(D.meta.calendar?.events || []), ...Object.values(D.limits)];
const topicName = (cid, tid) => (D.courses[cid]?.topics || []).find(t => t.id === tid)?.name || '';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

let plan = {}; // נושאים לכל משימה, מחושב פעם אחת לכל ציור
const replan = () => { plan = {}; for (const c of Object.values(D.courses)) Object.assign(plan, E.assign(Object.values(D.tasks), c)); };
const topicsOf = t => t.topics?.length ? t.topics : plan[t.id]?.topics || [];
const stepsOf = t => (E.KINDS[t.kind] || E.KINDS.own).steps.map(([p, s], i) => [p, t.kind === 'mock' && i === 0 && D.courses[t.course]?.noMock ? 'לא נמצא מבחן לדוגמה בדף הקורס, אז בונים אחד: שאלות מעורבבות מכל הנושאים, מהאתר ומהמטלות, עם שעון ובלי טלפון.' : s]);
function taskTitle(t) {
  if (t.title) return t.title;
  const k = E.KINDS[t.kind]?.name || 'לימוד', names = topicsOf(t).map(x => topicName(t.course, x)).filter(Boolean);
  if (names.length) return `${k}: ${names.join(' + ')}`;
  const part = plan[t.id]?.part; return part ? `${k}, חלק ${part[0]} מתוך ${part[1]}` : k;
}
function clash(t) {
  if (!t.start || t.done) return '';
  const a = E.mins(t.start), z = a + t.mins, S = settings();
  const e = events().find(e => e.d === t.d && e.s && !(t.d >= S.examFrom && E.OWN_STUDY.test(e.t)) && E.mins(e.s) < z && E.mins(e.e) > a);
  if (e) return `מתנגש עם "${e.t}" (${e.s}-${e.e})`;
  return Object.values(D.tasks).some(o => o.id !== t.id && o.d === t.d && o.start && !o.done && E.mins(o.start) < z && E.mins(o.start) + o.mins > a) ? 'חופף למשימה אחרת באותו יום' : '';
}

/* ---------- הודעות ---------- */
function note(t) { const n = $('#note'); n.hidden = !t; n.textContent = t || ''; }
let toastT;
function toast(text, undo) {
  const el = $('#toast'); el.innerHTML = `<div><span>${esc(text)}</span>${undo ? '<button id="undo">ביטול</button>' : ''}</div>`;
  clearTimeout(toastT); toastT = setTimeout(() => { el.innerHTML = ''; }, undo ? 9000 : 4500);
  if (undo) $('#undo').onclick = () => { undo(); el.innerHTML = ''; render(); };
}

/* ---------- מצב תצוגה ---------- */
const VIEWS = ['today', 'plan', 'practice', 'courses', 'print'];
const UI = { tab: 'today', week: null, filter: '', P: { course: '', type: '', topic: '', status: '', n: 10 }, R: null, pdf: { plan: true, how: true, q: true, a: true, cards: true, course: '', only: '' }, busy: false };
const weekStart = d => E.addDays(d, -E.toDate(d).getDay());

function taskHTML(t, open) {
  const c = D.courses[t.course], cl = clash(t);
  return `<div class="task ${t.done ? 'done' : ''}"><input type="checkbox" id="c-${esc(t.id)}" data-act="done" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''} aria-label="סיימתי: ${esc(taskTitle(t))}">
  <div><div class="t"><span class="dot" style="--c:${color(t.course)}"></span><span>${esc(c?.name || 'כללי')}</span></div><div>${esc(taskTitle(t))}</div>
  <div class="m">${t.start ? `${esc(t.start)}-${E.hhmm(E.mins(t.start) + t.mins)}, ` : ''}${dur(t.mins)}</div>${t.note ? `<div class="m">${esc(t.note)}</div>` : ''}${cl ? `<div class="clash">${esc(cl)}</div>` : ''}</div>
  <div class="acts"><button class="sq" data-act="edit" data-id="${esc(t.id)}">עריכה</button>${t.done ? '' : `<button class="sq" data-act="later" data-id="${esc(t.id)}">למחר</button>`}</div>
  ${stepsOf(t).length ? `<details ${open ? 'open' : ''}><summary>איך לומדים בזמן הזה</summary><ol class="how">${stepsOf(t).map(([p, s]) => `<li><b>${Math.max(5, Math.round(p * t.mins / 5) * 5)} דק׳</b><span>${esc(s)}</span></li>`).join('')}</ol></details>` : ''}</div>`;
}

function installHTML() {
  if (window.Platform?.standalone) return '';
  const how = canInstall ? '<button data-act="install">התקנה במכשיר הזה</button>' : window.Platform?.ios ? '<p>באייפון: כפתור השיתוף בספארי, ואז "הוספה למסך הבית". בפתיחה הראשונה תתבקשי להדביק שוב את הקוד האישי.</p>' : '<p>בתפריט הדפדפן בוחרים "התקנת האפליקציה" או "הוספה למסך הבית".</p>';
  return `<div class="stack"><h3>להתקין כאפליקציה</h3>${how}</div>`;
}
function viewToday() {
  const T = today(), S = settings(), ex = courseList().filter(c => c.exam && !c.sample), next = ex.find(c => c.exam >= T);
  const ts = taskList(), days = [];
  if (!ex.length) return `<section class="hero band stack"><h1>מתחילים ברשימת המבחנים</h1><p>הוסיפי קורס ותאריך מבחן, והלו"ז ייבנה סביבם.</p><button class="pri" data-act="course">הוספת קורס</button></section>`;
  const last = ex[ex.length - 1].exam; for (let d = S.start; d <= last; d = E.addDays(d, 1)) days.push(d);
  const by = {}; ts.forEach(t => { (by[t.d] ||= []).push(t); });
  const max = Math.max(60, ...days.map(d => (by[d] || []).reduce((a, t) => a + t.mins, 0)));
  const n = next ? E.diff(T, next.exam) : 0;
  const show = (by[T] || []).length || T >= S.start ? T : ts.find(t => t.d >= T)?.d || S.start;
  const mine = by[show] || [], doneN = mine.filter(t => t.done).length;
  let red = 0, yel = 0; courseList().forEach(c => questions(c.id).forEach(q => { const s = markOf(c.id, q.id)?.s; if (s === 'failed') red++; if (s === 'weak') yel++; }));
  return `<section class="hero band"><h1>${next ? (n === 0 ? `היום המבחן ב${esc(next.name)}` : n === 1 ? 'המבחן הקרוב מחר' : `עוד ${n === 2 ? 'יומיים' : n + ' ימים'} למבחן הקרוב`) : 'סיימת את כל המבחנים'}</h1>
  ${next ? `<p style="margin-top:8px">${esc(next.name)}, ${heDate(next.exam)}${next.time ? ` בשעה ${esc(next.time)}` : ''}</p>` : ''}
  <div class="map" role="img" aria-label="שעות הלמידה המתוכננות בכל יום עד המבחן האחרון. עמודה לבנה היא יום מבחן.">${days.map(d => {
    const x = ex.find(c => c.exam === d), l = by[d] || [];
    return `<i data-act="goto" data-d="${d}" title="${esc(heDate(d))}${x ? ': מבחן ב' + esc(x.name) : ''}" class="${d < T ? 'past' : d === T ? 'now' : ''}">${x ? '<b class="x"></b>' : l.length ? l.map(t => `<b style="height:${t.mins / max * 86}%;background:${color(t.course)}"></b>`).join('') : '<b class="off"></b>'}</i>`;
  }).join('')}</div><div class="ends"><span>${heDate(days[0], false)}</span><span>עמודה לבנה: יום מבחן</span><span>${heDate(last, false)}</span></div>
  <ul class="exams">${ex.map(c => { const l = ts.filter(t => t.course === c.id), a = l.reduce((s, t) => s + t.mins, 0), z = l.filter(t => t.done).reduce((s, t) => s + t.mins, 0); return `<li><i class="dot" style="--c:${color(c.id)}"></i><b>${esc(c.name)}</b><em>${inDays(E.diff(T, c.exam))}</em><span>${heDate(c.exam)}${c.time ? `, ${esc(c.time)}` : ''}. ${hrs(z)} מתוך ${hrs(a)} שעות</span></li>`; }).join('')}</ul></section>
  <section class="band two"><div><h2>${show === T ? 'המשימות להיום' : 'היום הראשון: ' + heDate(show)}</h2>${mine.length ? `<p class="m" style="color:var(--dim)">${doneN ? `סיימת ${doneN} מתוך ${mine.length}` : `${dur(mine.reduce((a, t) => a + t.mins, 0))} של למידה`}</p>` + mine.map((t, i) => taskHTML(t, i === 0)).join('') : `<p style="margin-top:10px">אין למידה מתוכננת. ${ex.some(c => c.exam === T) ? 'בהצלחה במבחן!' : 'זה זמן למנוחה.'}</p>`}
  <p style="margin-top:14px"><button data-act="add" data-d="${show}">הוספת משימה</button></p></div>
  <aside class="stack"><h2>מה צריך חיזוק</h2>${red + yel ? `<p class="row"><span class="tag f">${red} לא הצלחתי</span><span class="tag w">${yel} לחיזוק</span></p><button class="pri" data-act="fix">לתרגל רק אותן</button>` : '<p>עדיין לא סימנת שאלות. אחרי סבב תרגול יופיעו כאן השאלות שכדאי לחזור אליהן.</p><button class="pri" data-act="tab" data-t="practice">לסבב תרגול</button>'}
  ${installHTML()}</aside></section>`;
}

function viewPlan() {
  const T = today(), S = settings(), w = UI.week || weekStart(T < S.start ? S.start : T), T7 = Array.from({ length: 7 }, (_, i) => E.addDays(w, i)), before = d => d < S.start && d !== T && !taskList().some(t => t.d === d);
  const ts = taskList().filter(t => !UI.filter || t.course === UI.filter), at = D.meta.calendar?.at;
  const moved = courseList().filter(c => c.cal).map(c => { const e = (D.meta.calendar?.events || []).find(e => e.t === c.cal); return e && (e.d !== c.exam || (c.time && e.s !== c.time)) ? [c, e] : null; }).filter(Boolean);
  const wk = ts.filter(t => T7.includes(t.d)), done = wk.filter(t => t.done).length;
  return `<section class="hero band"><div class="row sp"><div><h1>הלו"ז שלי</h1><p style="margin-top:6px">${heDate(w, false)} עד ${heDate(T7[6], false)}. ${wk.length ? `${hrs(wk.reduce((a, t) => a + t.mins, 0))} שעות, סיימת ${done} מתוך ${wk.length} משימות.` : 'אין משימות בשבוע הזה.'}</p></div>
  <div class="row"><button data-act="week" data-n="-7">השבוע הקודם</button><button data-act="week" data-n="7">השבוע הבא</button></div></div>
  <div class="row" style="margin-top:18px"><button class="pri" data-act="add" data-d="${T7.includes(T) ? T : w < S.start ? S.start : w}">הוספת משימה</button><button data-act="rebuild">בנייה מחדש של הלו"ז</button><button data-act="limit">יש לי אילוץ</button><button data-act="cal">${UI.busy ? 'קורא מהיומן' : 'עדכון מהיומן'}</button></div></section>
  <section class="band">${moved.map(([c, e]) => `<div class="ans row sp" style="margin:0 0 16px"><span>ביומן המבחן ב${esc(c.name)} מופיע ב${heDate(e.d)} ב-${esc(e.s)}, ובאתר ב${heDate(c.exam)} ב-${esc(c.time)}.</span><button data-act="adopt" data-id="${esc(c.id)}">לעדכן באתר</button></div>`).join('')}
  <div class="row sp"><label style="flex:0 1 280px">קורס<select id="pf" data-ch="filter"><option value="">כל הקורסים</option>${courseList().filter(c => !c.sample).map(c => `<option value="${esc(c.id)}" ${UI.filter === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label><small>${at ? `היומן נקרא לאחרונה: ${esc(new Date(at).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}. האתר רק קורא ממנו.` : 'היומן עוד לא נקרא.'}</small></div>
  ${T7.map(d => {
    if (before(d) || (T < S.start && d === T)) return '';
    const l = ts.filter(t => t.d === d), ev = events().filter(e => e.d === d && !E.isExam(e.t)).sort((a, b) => (a.s || '').localeCompare(b.s || '')), x = courseList().filter(c => c.exam === d && !c.sample);
    return `<div class="day ${d === T ? 'isnow' : ''}" id="d-${d}"><header><h3>${heDate(d)}</h3><small>${l.length ? dur(l.reduce((a, t) => a + t.mins, 0)) : ''}</small></header>
    ${x.map(c => `<div class="exam"><i class="dot" style="--c:${color(c.id)}"></i><b>מבחן ב${esc(c.name)}</b><span>${esc(c.time || '')}${c.end ? `-${esc(c.end)}` : ''}</span></div>`).join('')}
    ${ev.length ? `<p class="cal">ביומן: ${ev.map(e => `${esc(e.t)} ${esc(e.s)}-${esc(e.e)}${e.id ? ` <button class="sq" data-act="unlimit" data-id="${esc(e.id)}">הסרה</button>` : ''}`).join(' · ')}</p>` : ''}
    ${l.map(t => taskHTML(t)).join('') || (x.length ? '' : '<p class="cal">אין למידה ביום הזה.</p>')}</div>`;
  }).join('')}</section>`;
}

/* ---------- תרגול ---------- */
function pool(P) {
  return courseList().filter(c => !P.course || c.id === P.course).flatMap(c => questions(c.id).map(q => ({ c: c.id, q })))
    .filter(({ c, q }) => (!P.type || q.type === P.type) && (!P.topic || q.topic === P.topic) && (!P.status || (P.status === 'fix' ? ['weak', 'failed'].includes(markOf(c, q.id)?.s) : P.status === 'new' ? !markOf(c, q.id) : markOf(c, q.id)?.s === P.status)));
}
const find = r => questions(r.c).find(q => q.id === r.id);
function startRound(P) {
  const l = pool(P).map(x => ({ c: x.c, id: x.q.id })); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
  if (!l.length) return toast('אין שאלות שמתאימות לבחירה הזו.');
  const q = l.slice(0, +P.n || l.length); UI.R = { q, i: 0, total: q.length, pick: null, open: false, log: {} }; go('practice');
}
const sampleTag = cid => D.courses[cid]?.sample ? '<span class="sample">תוכן לדוגמה, לא מהקורסים שלך</span>' : '';
function viewPractice() {
  const R = UI.R; if (R) return R.i >= R.q.length ? viewEnd(R) : viewQ(R);
  const P = UI.P, cs = courseList().filter(c => questions(c.id).length), n = pool(P).length, ts = P.course ? D.courses[P.course]?.topics || [] : [];
  const sel = (id, label, opts) => `<label>${label}<select id="p-${id}" data-ch="P" data-k="${id}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(P[id]) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  return `<section class="hero band"><h1>סבב תרגול</h1><p style="margin-top:8px">עונים, קוראים את ההסבר והמקור, ומסמנים. מה שלא הלך חוזר בסוף הסבב.</p></section>
  <section class="band stack">${cs.length ? `<div class="pick">${sel('course', 'קורס', [['', 'כל הקורסים'], ...cs.map(c => [c.id, c.name])])}${ts.length ? sel('topic', 'נושא', [['', 'כל הנושאים'], ...ts.map(t => [t.id, t.name])]) : ''}${sel('type', 'סוג שאלה', [['', 'הכול מעורבב'], ...Object.entries(TYPES)])}${sel('status', 'אילו שאלות', [['', 'כולן'], ['new', 'שעוד לא סימנתי'], ['fix', 'לחיזוק ולא הצלחתי'], ['failed', 'רק לא הצלחתי'], ['knew', 'שכבר ידעתי']])}${sel('n', 'כמה', [[5, '5'], [10, '10'], [20, '20'], [0, 'הכול']])}</div>
  <div class="row"><button class="pri" data-act="start" ${n ? '' : 'disabled'}>התחלה</button><span>${n === 1 ? 'שאלה אחת מתאימה' : n + ' שאלות מתאימות'}</span></div>${cs.every(c => c.sample) ? '<p class="sample">השאלות כרגע הן לדוגמה, על שיטות למידה. שאלות מהקורסים שלך ייכנסו אחרי שיגיעו החומרים.</p>' : ''}` : '<p>אין עדיין שאלות. הן ייכנסו לכאן קורס אחרי קורס.</p>'}</section>`;
}
function viewQ(R) {
  const r = R.q[R.i], q = find(r); if (!q) { R.i++; return viewPractice(); }
  const opts = q.type === 'tf' ? ['נכון', 'לא נכון'] : q.options || [], right = q.type === 'tf' ? (q.answer ? 0 : 1) : q.answer, prev = markOf(r.c, q.id)?.s;
  const s = q.src || {};
  return `<section class="band q"><div class="row sp"><span><b>${esc(D.courses[r.c]?.name)}</b><br><small>${esc(TYPES[q.type])}${topicName(r.c, q.topic) ? ', ' + esc(topicName(r.c, q.topic)) : ''}</small></span><span>${R.i + 1} מתוך ${R.q.length}</span></div>
  <div class="bar" style="margin-top:12px;height:8px" aria-hidden="true"><i style="width:${R.i / R.q.length * 100}%;background:var(--btn)"></i></div>
  <p class="row" style="margin-top:14px">${sampleTag(r.c)}${prev ? `<span class="tag ${MARK[prev][1]}">בפעם הקודמת: ${MARK[prev][0]}</span>` : ''}</p>
  <h2 id="qh" tabindex="-1">${Mth.html(q.q)}</h2>
  ${q.type === 'card' ? (R.open ? '' : '<button class="pri" data-act="open">הצגת התשובה</button>') : `<div class="opts">${opts.map((o, i) => `<button data-act="pick" data-i="${i}" ${R.open ? 'disabled' : ''} class="${R.open ? (i === right ? 'good' : i === R.pick ? 'wrong' : '') : ''}">${Mth.html(o)}</button>`).join('')}</div>`}
  ${R.open ? `<div class="ans stack" id="ans" tabindex="-1">${q.type === 'card' ? `<p class="big" style="font-size:21px">${Mth.html(q.answer)}</p>` : `<h3>${R.pick === right ? 'תשובה נכונה' : R.pick === null ? 'התשובה: ' + Mth.html(opts[right]) : 'לא נכון. התשובה: ' + Mth.html(opts[right])}</h3>`}${q.why ? `<p>${Mth.html(q.why)}</p>` : ''}
  <p class="src"><b>סימוכין:</b> <bdi>${esc(s.doc)}</bdi>${s.page ? `, עמ׳ <bdi dir="ltr">${esc(s.page)}</bdi>` : ''}${s.note ? `. ${esc(s.note)}` : ''}${/^https:\/\//.test(s.url || '') ? ` <a href="${esc(s.url)}" target="_blank" rel="noopener">למקור</a>` : ''}</p></div>
  <div class="marks" role="group" aria-label="איך היה?">${Object.entries(MARK).map(([k, [t, c]]) => `<button class="${c}" data-act="mark" data-k="${k}">${t}</button>`).join('')}</div>` : `<div class="row" style="margin-top:18px"><button data-act="skip">לא יודעת, הלאה</button></div>`}
  <p style="margin-top:20px"><button class="sq" data-act="end">סיום הסבב</button></p></section>`;
}
function viewEnd(R) {
  const v = Object.values(R.log), n = k => v.filter(x => x === k).length;
  return `<section class="hero band stack"><h1>${v.length ? (n('knew') === v.length ? 'ידעת את כל השאלות בסבב' : `ידעת ${n('knew')} מתוך ${v.length}`) : 'הסבב הסתיים'}</h1><p>${n('failed') || n('weak') ? `${n('weak')} לחיזוק ו-${n('failed')} שלא הצלחת. הן נשמרו ומחכות לך.` : 'הסימונים נשמרו.'}</p><div class="row">${n('failed') + n('weak') ? '<button class="pri" data-act="fix">לתרגל את החלשות</button>' : ''}<button data-act="again">סבב חדש</button></div></section>`;
}

/* ---------- קורסים ---------- */
function bar(cid, qs) {
  const c = { knew: 0, weak: 0, failed: 0 }; qs.forEach(q => { const s = markOf(cid, q.id)?.s; if (s) c[s]++; }); const n = qs.length || 1;
  return { html: `<div class="bar" role="img" aria-label="ידעתי ${c.knew}, לחיזוק ${c.weak}, לא הצלחתי ${c.failed}, מתוך ${qs.length}"><i class="bk" style="width:${c.knew / n * 100}%"></i><i class="bw" style="width:${c.weak / n * 100}%"></i><i class="bf" style="width:${c.failed / n * 100}%"></i></div>`, c };
}
function viewCourses() {
  const ts = taskList();
  return `<section class="hero band row sp"><div><h1>הקורסים והמצב שלי</h1><p style="margin-top:8px">ירוק: ידעתי. צהוב: לחיזוק. אדום: לא הצלחתי.</p></div><button class="pri" data-act="course">הוספת קורס</button></section>
  <section class="band">${courseList().map(c => {
    const qs = questions(c.id), b = bar(c.id, qs), l = ts.filter(t => t.course === c.id), a = l.reduce((s, t) => s + t.mins, 0), z = l.filter(t => t.done).reduce((s, t) => s + t.mins, 0);
    return `<article class="course"><div class="stack"><h2 class="row" style="flex-wrap:nowrap"><i class="dot" style="--c:${color(c.id)}"></i>${esc(c.name)}</h2>${sampleTag(c.id)}
    ${c.exam ? `<p>מבחן ב${heDate(c.exam)}${c.time ? ` בשעה ${esc(c.time)}` : ''}${c.moedB ? `<br>מועד ב׳: ${heDate(c.moedB)}` : ''}${c.format ? `<br>${esc(c.format)}` : ''}</p>` : ''}${c.materials ? `<details><summary>מה יש במודל לקורס הזה</summary><p>${esc(c.materials)}</p></details>` : ''}
    ${a ? `<p><span class="big" style="font-size:28px">${hrs(z)}</span> מתוך ${hrs(a)} שעות למידה</p>` : ''}<div class="row"><button data-act="course" data-id="${esc(c.id)}">עריכה</button>${qs.length ? `<button data-act="drill" data-id="${esc(c.id)}">תרגול</button>` : ''}</div></div>
    <div class="stack">${qs.length ? `${b.html}<p class="row"><span class="tag k">${b.c.knew} ידעתי</span><span class="tag w">${b.c.weak} לחיזוק</span><span class="tag f">${b.c.failed} לא הצלחתי</span><small>מתוך ${qs.length}</small></p>` : ''}
    ${(c.topics || []).length ? `<ul class="topics">${c.topics.map(t => `<li ${qs.length ? '' : 'style="grid-template-columns:1fr"'}><span>${esc(t.name)}</span>${qs.length ? bar(c.id, qs.filter(q => q.topic === t.id)).html : ''}</li>`).join('')}</ul>${c.estimate ? '<p><small>גודל וקושי הנושאים הם הערכה שלי. אפשר לשנות בעריכה.</small></p>' : ''}` : `<p style="color:var(--dim)">הנושאים והשאלות ייכנסו אחרי שיגיעו החומרים. אפשר גם להוסיף נושאים לבד בעריכה.</p>`}</div></article>`;
  }).join('') || '<p>אין עדיין קורסים.</p>'}</section>`;
}

/* ---------- הדפסה ---------- */
function viewPrint() {
  const p = UI.pdf, ck = (k, t) => `<label><input type="checkbox" id="pd-${k}" data-ch="pdf" data-k="${k}" ${p[k] ? 'checked' : ''}>${t}</label>`;
  return `<section class="hero band"><h1>ללמוד על נייר</h1><p style="margin-top:8px">קובץ PDF אחד עם כל מה שמסומן כאן, מוכן להדפסה בגודל A4.</p></section>
  <section class="band two"><div class="stack"><h2>מה להכניס לקובץ</h2><div class="checks">${ck('plan', 'הלו"ז כצ\'ק ליסט')}${ck('how', 'איך לומדים בכל סוג משימה')}${ck('q', 'שאלות אמריקאיות ונכון / לא נכון')}${ck('a', 'תשובות עם הסבר וסימוכין, בסוף הקובץ')}${ck('cards', 'כרטיסיות')}</div>
  <div class="pick"><label>קורס<select id="pd-course" data-ch="pdf" data-k="course"><option value="">כל הקורסים</option>${courseList().map(c => `<option value="${esc(c.id)}" ${p.course === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
  <label>אילו שאלות<select id="pd-only" data-ch="pdf" data-k="only"><option value="">כולן</option><option value="fix" ${p.only ? 'selected' : ''}>רק לחיזוק ולא הצלחתי</option></select></label></div>
  <button class="pri" data-act="pdf" ${UI.busy || !downloads ? 'disabled' : ''}>${UI.busy ? 'מכין את הקובץ' : 'הורדת PDF'}</button>${downloads ? '' : '<p><small>ההורדה לא זמינה בדפדפן הזה.</small></p>'}</div>
  <div class="stack"><h2>הלו"ז ביומן גוגל</h2><p>הקובץ מכיל את כל משימות הלמידה עם השעות שלהן. שום דבר לא נכנס ליומן עד שאת מייבאת אותו בעצמך.</p><p>במחשב: יומן גוגל, הגדרות, ייבוא וייצוא, בחירת הקובץ. כדאי לייבא ליומן חדש בשם "למידה", כדי שיהיה קל להחליף אותו אם הלו"ז משתנה.</p><button data-act="ics" ${downloads ? '' : 'disabled'}>הורדת קובץ ליומן</button></div></section>`;
}
async function save(filename, data) {
  try { await downloads.save({ filename, data }); toast('הקובץ מוכן.'); }
  catch (e) { if (e?.code !== 'declined') toast(e?.code === 'host_unavailable' ? 'האפליקציה הזו לא שומרת קבצים. פתחי את האתר בדפדפן.' : 'ההורדה לא הצליחה. נסי שוב.'); }
}
async function makePdf() {
  const p = UI.pdf, P = new window.PdfDoc('הלמידה שלי'), cs = courseList().filter(c => !p.course || c.id === p.course);
  await Promise.all([400, 600, 700].map(w => document.fonts.load(`${w} 30px Assistant`, 'אבג abc 123').catch(() => {})));
  const ok = (c, q) => !p.only || ['weak', 'failed'].includes(markOf(c.id, q.id)?.s);
  const H1 = t => P.text(t, { size: 56, weight: 700, gap: 20 }), H2 = t => P.text(t, { size: 38, weight: 700, gap: 8, keep: 90 });
  await H1('הלמידה שלי');
  for (const c of cs.filter(c => c.exam)) await P.text(`${c.name}: מבחן ב${heDate(c.exam)}${c.time ? ` בשעה ${c.time}` : ''}`, { size: 30 });
  if (p.plan) {
    P.y += 24; await H2('הלו"ז'); let d = '';
    const l = taskList().filter(t => !p.course || t.course === p.course), marks = [...new Set([...l.map(t => t.d), ...cs.filter(c => c.exam).map(c => c.exam)])].sort();
    for (d of marks) {
      await P.text(heDate(d), { size: 30, weight: 700, gap: 2, keep: 50 });
      for (const c of cs.filter(c => c.exam === d)) await P.text(`מבחן ב${c.name}${c.time ? `, ${c.time}` : ''}`, { size: 28, weight: 700, indent: 20 });
      for (const t of l.filter(t => t.d === d)) await P.box(`${t.start ? t.start + '  ' : ''}${D.courses[t.course]?.name || ''}: ${taskTitle(t)} (${dur(t.mins)})`, { size: 27, indent: 20, on: t.done, gap: 2 });
      P.y += 12;
    }
  }
  if (p.how) { await P.brk(); await H1('איך לומדים בכל סוג משימה'); for (const k of Object.values(E.KINDS)) if (k.steps.length) { await H2(k.name); for (const [w, s] of k.steps) await P.text(`${Math.round(w * 100)}% מהזמן: ${s}`, { indent: 20, gap: 4 }); P.y += 18; } }
  const key = [];
  for (const c of cs) {
    const all = questions(c.id).filter(q => ok(c, q)), qs = all.filter(q => q.type !== 'card'), cards = all.filter(q => q.type === 'card');
    if (p.q && qs.length) {
      await P.brk(); await H1(`שאלות: ${c.name}`); if (c.sample) await P.text('תוכן לדוגמה, לא מהקורסים שלך', { color: '#7a5200' });
      let n = 0; for (const q of qs) { n++; await P.text(`${n}. ${q.q}`, { size: 31, weight: 700, gap: 6, keep: 160 }); for (const o of q.type === 'tf' ? ['נכון', 'לא נכון'] : q.options) await P.box(o, { indent: 36, gap: 2 }); P.y += 22; }
      key.push([c, qs]);
    }
    if (p.cards && cards.length) { await P.brk(); await H1(`כרטיסיות: ${c.name}`); for (const q of cards) { await P.text(q.q, { size: 31, weight: 700, gap: 2, keep: 100 }); await P.text(q.answer, { gap: 2 }); if (q.why) await P.text(q.why, { size: 27 }); await P.text('סימוכין: ' + srcText(q), { size: 24, color: '#5d4d68' }); await P.rule(); } }
  }
  if (p.a) for (const [c, qs] of key) { await P.brk(); await H1(`תשובות: ${c.name}`); let n = 0; for (const q of qs) { n++; await P.text(`${n}. ${q.type === 'tf' ? (q.answer ? 'נכון' : 'לא נכון') : q.options[q.answer]}`, { weight: 700, gap: 2, keep: 90 }); if (q.why) await P.text(q.why, { size: 27, gap: 2 }); await P.text('סימוכין: ' + srcText(q), { size: 24, color: '#5d4d68', gap: 18 }); } }
  return P.save();
}
const srcText = q => { const s = q.src || {}; return `\u2068${s.doc || ''}\u2069${s.page ? `, עמ׳ \u2066${s.page}\u2069` : ''}${s.note ? `. ${s.note}` : ''}`; };
function makeIcs() {
  const z = (d, m) => { const x = E.toDate(d); x.setMinutes(m); return x.toISOString().replace(/[-:]|\.\d+/g, ''); }, q = s => String(s).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n'), now = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//study//HE', ...taskList().filter(t => t.start && !t.done).flatMap(t => ['BEGIN:VEVENT', `UID:${t.id}@study`, `DTSTAMP:${now}`, `DTSTART:${z(t.d, E.mins(t.start))}`, `DTEND:${z(t.d, E.mins(t.start) + t.mins)}`, `SUMMARY:${q((D.courses[t.course]?.name || 'למידה') + ': ' + taskTitle(t))}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
}

/* ---------- חלונות עריכה ---------- */
let openDlg = null; // {type,id,d}
function dialog(o, vals) {
  openDlg = o; const el = $('#dlg'), S = settings();
  const F = (id, label, type, v, more = '') => `<label>${label}<input id="f-${id}" name="${id}" type="${type}" value="${esc(v)}" ${more}></label>`;
  const end = del => `<div class="row"><button class="pri" type="submit">שמירה</button><button type="button" data-act="close">ביטול</button>${del ? `<button type="button" class="sq" data-act="del" style="margin-inline-start:auto;color:var(--bad)">${del}</button>` : ''}</div>`;
  let h = '';
  if (o.type === 'task') {
    const t = D.tasks[o.id] || { d: o.d || today(), start: '17:00', mins: 60, course: '', kind: 'own', title: '', note: '' };
    h = `<h2 id="dlgT">${o.id ? 'עריכת משימה' : 'משימה חדשה'}</h2>${F('title', 'מה עושים', 'text', o.id ? taskTitle(t) : '', 'required')}<label>קורס<select id="f-course" name="course"><option value="">כללי</option>${courseList().filter(c => !c.sample).map(c => `<option value="${esc(c.id)}" ${t.course === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    ${F('d', 'תאריך', 'date', t.d, 'required')}<div class="f2">${F('start', 'שעה', 'time', t.start || '')}${F('mins', 'משך בדקות', 'number', t.mins, 'required min="10" max="600" step="5"')}</div>
    <label>סוג<select id="f-kind" name="kind">${Object.entries(E.KINDS).map(([k, v]) => `<option value="${k}" ${t.kind === k ? 'selected' : ''}>${v.name}</option>`).join('')}</select></label>${F('note', 'הערה', 'text', t.note || '')}${end(o.id && 'מחיקה')}`;
  } else if (o.type === 'course') {
    const c = D.courses[o.id] || { name: '', load: 3 };
    h = `<h2 id="dlgT">${o.id ? 'עריכת קורס' : 'קורס חדש'}</h2>${F('name', 'שם הקורס', 'text', c.name, 'required')}<div class="f2">${F('exam', 'תאריך המבחן', 'date', c.exam || '')}${F('time', 'שעה', 'time', c.time || '')}</div>${F('format', 'מבנה המבחן <small>(אמריקאי, פתוח, חומר עזר)</small>', 'text', c.format || '')}
    <label>כמה הקורס כבד לך <small>(משפיע על חלוקת השעות)</small><select id="f-load" name="load">${['קל מאוד', 'קל', 'בינוני', 'כבד', 'כבד מאוד'].map((t, i) => `<option value="${i + 1}" ${c.load === i + 1 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>נושאים <small>שורה לכל נושא. אפשר להוסיף גודל וקושי מ-1 עד 5, למשל: שם הנושא | 4 | 3</small><textarea id="f-topics" name="topics" rows="6">${esc((c.topics || []).map(t => `${t.name} | ${t.size || 3} | ${t.hard || 3}`).join('\n'))}</textarea></label>${end(o.id && !questions(o.id).length && 'מחיקה')}`;
  } else if (o.type === 'rebuild') {
    h = `<h2 id="dlgT">בנייה מחדש של הלו"ז</h2><p>משימות שסיימת ומשימות שערכת נשארות. כל השאר מתוכנן מחדש סביב היומן והאילוצים, ואפשר לבטל מיד אחר כך.</p><div class="f2">${F('start', 'מתחילים ב', 'date', S.start, 'required')}${F('examFrom', 'ימים מלאים מ', 'date', S.examFrom, 'required')}${F('wd', 'שעות ביום רגיל', 'number', S.wd / 60, 'min="0" max="12" step="0.5" required')}${F('we', 'שעות בשישי ובשבת', 'number', S.we / 60, 'min="0" max="12" step="0.5" required')}${F('full', 'שעות ביום מלא', 'number', S.full / 60, 'min="0" max="12" step="0.5" required')}<span></span>${F('dayStart', 'לא לפני', 'time', S.dayStart, 'required')}${F('dayEnd', 'לא אחרי', 'time', S.dayEnd, 'required')}</div>${end()}`;
  } else {
    h = `<h2 id="dlgT">יש לי אילוץ</h2><p>זמן שלא נוח לך ללמוד בו. הלו"ז יסמן התנגשויות, ובבנייה מחדש ידלג עליו.</p>${F('t', 'מה זה', 'text', '', 'required')}${F('d', 'תאריך', 'date', o.d || today(), 'required')}<div class="f2">${F('s', 'משעה', 'time', '16:00', 'required')}${F('e', 'עד שעה', 'time', '20:00', 'required')}</div>${end()}`;
  }
  el.innerHTML = `<form method="dialog">${h}</form>`;
  if (vals) for (const [k, v] of Object.entries(vals)) { const f = el.querySelector(`[name="${k}"]`); if (f) f.value = v; }
  if (!el.open) el.showModal();
}
const closeDlg = () => { openDlg = null; $('#dlg').close(); };
$('#dlg').addEventListener('close', () => { openDlg = null; });
$('#dlg').addEventListener('submit', ev => {
  ev.preventDefault(); const v = Object.fromEntries(new FormData(ev.target)), o = openDlg; if (!o) return;
  if (o.type === 'task') {
    const old = D.tasks[o.id], id = o.id || 'u-' + uid(), title = v.title.trim();
    put('tasks', id, { ...(old || { id, done: false, topics: [], part: null }), title: old && title === taskTitle(old) ? old.title : title, course: v.course, d: v.d, start: v.start || null, mins: +v.mins, kind: v.kind, note: v.note, auto: false });
    UI.week = weekStart(v.d); toast('נשמר.', () => put('tasks', id, old || null));
  } else if (o.type === 'course') {
    const old = D.courses[o.id], id = o.id || 'c-' + uid();
    const topics = v.topics.split('\n').map(l => l.split('|').map(x => x.trim())).filter(l => l[0]).map(([name, s, h], i) => { const e = (old?.topics || []).find(t => t.name === name); const lim = x => Math.min(5, Math.max(1, +x || 3)); return { ...(e || {}), id: e?.id || 't-' + uid() + i, name, size: lim(s), hard: lim(h) }; });
    const used = Object.values(D.courses).map(c => c.color), free = COLORS.findIndex((_, i) => !used.includes(i));
    put('courses', id, { ...(old || { id, color: Math.max(0, free) }), name: v.name.trim(), exam: v.exam || null, time: v.time || null, end: old?.time === v.time ? old?.end || null : null, format: v.format, load: +v.load, topics });
    toast('נשמר. כדי שהלו"ז יתעדכן, בחרי "בנייה מחדש" בלשונית הלו"ז.');
  } else if (o.type === 'rebuild') {
    const s = { start: v.start, examFrom: v.examFrom, wd: v.wd * 60, we: v.we * 60, full: v.full * 60, dayStart: v.dayStart, dayEnd: v.dayEnd }, prevS = D.meta.settings, prev = { ...D.tasks }, T = today();
    if (E.mins(v.dayEnd) - E.mins(v.dayStart) < 60) return toast('צריך לפחות שעה בין "לא לפני" ל"לא אחרי".');
    const stay = Object.values(prev).filter(t => t.done || !t.auto || t.d < T), now = E.build({ settings: s, courses: Object.values(D.courses), busy: events(), keep: stay.filter(t => t.d >= T), from: T });
    put('meta', 'settings', s); const ids = new Set([...stay, ...now].map(t => t.id));
    for (const id of Object.keys(prev)) if (!ids.has(id)) put('tasks', id, null);
    for (const t of now) if (!D.tasks[t.id] || JSON.stringify(D.tasks[t.id]) !== JSON.stringify(t)) put('tasks', t.id, t);
    toast('הלו"ז נבנה מחדש.', () => { put('meta', 'settings', prevS || {}); for (const id of Object.keys(D.tasks)) if (!prev[id]) put('tasks', id, null); for (const [id, t] of Object.entries(prev)) if (D.tasks[id] !== t) put('tasks', id, t); });
  } else {
    if (v.e <= v.s) return toast('שעת הסיום צריכה להיות אחרי ההתחלה.');
    const id = 'l-' + uid(); put('limits', id, { id, d: v.d, s: v.s, e: v.e, t: v.t }); UI.week = weekStart(v.d); toast('האילוץ נוסף.', () => put('limits', id, null));
  }
  closeDlg(); render();
});

/* ---------- יומן גוגל: קריאה בלבד ---------- */
const calSeen = v => { try { if (v) localStorage.setItem('calOk', '1'); return localStorage.getItem('calOk'); } catch { return null; } };
async function readCalendar(quiet) {
  if (!mcp || UI.busy) return quiet || toast('היומן עוד לא מחובר לאפליקציה.');
  UI.busy = true; if (!quiet) render();
  try {
    const S = settings(), last = courseList().filter(c => c.exam).map(c => c.exam).sort().pop() || E.addDays(S.start, 60), out = []; let page;
    do {
      const r = await mcp.callTool(CAL_SERVER, 'list_events', { calendarId: CAL_ID, startTime: S.start + 'T00:00:00', endTime: E.addDays(last, 2) + 'T00:00:00', orderBy: 'startTime', pageSize: 250, ...(page ? { pageToken: page } : {}) });
      const p = typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload; if (!Array.isArray(p?.events)) throw { code: 'shape' };
      for (const e of p.events) { const s = e.start?.dateTime, z = e.end?.dateTime; if (!s || !z || e.status === 'cancelled') continue; const same = s.slice(0, 10) === z.slice(0, 10); out.push({ d: s.slice(0, 10), s: s.slice(11, 16), e: same ? z.slice(11, 16) : '23:59', t: String(e.summary || 'אירוע').replace(/[\u200e\u200f]/g, '').trim() }); }
      page = p.nextPageToken;
    } while (page);
    if (!out.length) throw { code: 'empty' };
    calSeen(true);
    const changed = JSON.stringify(out) !== JSON.stringify(D.meta.calendar?.events);
    if (changed || !quiet) put('meta', 'calendar', { events: out, at: Date.now() });
    const n = taskList().filter(t => t.d >= today() && clash(t)).length;
    if (!quiet || (changed && n)) toast(n ? `היומן נקרא. ${n === 1 ? 'משימה אחת מתנגשת' : n + ' משימות מתנגשות'} איתו, ומסומנות באדום.` : 'היומן נקרא. אין התנגשויות.');
  } catch (e) {
    if (!quiet) toast({ offline: 'אין אינטרנט כרגע. הלו"ז ממשיך לעבוד עם היומן מהקריאה האחרונה.', server_not_connected: 'היומן עוד לא מחובר לאפליקציה.', auth: 'הקוד האישי לא התקבל. בדקי שהעתקת אותו במלואו.', empty: 'היומן חזר ריק, אז לא שיניתי כלום.' }[e?.code] || 'לא הצלחתי לקרוא את היומן. הלו"ז לא השתנה.');
  }
  UI.busy = false; render();
}

/* ---------- פעולות ---------- */
const ACT = {
  tab: el => go(el.dataset.t), goto: el => { UI.week = weekStart(el.dataset.d); UI.filter = ''; go('plan'); document.getElementById('d-' + el.dataset.d)?.scrollIntoView({ block: 'center' }); },
  done: el => { const t = D.tasks[el.dataset.id]; put('tasks', t.id, { ...t, done: el.checked, topics: el.checked ? topicsOf(t) : [] }); render(); },
  edit: el => dialog({ type: 'task', id: el.dataset.id }), add: el => dialog({ type: 'task', d: el.dataset.d }),
  later: el => { const t = D.tasks[el.dataset.id], d = E.addDays(t.d < today() ? today() : t.d, 1); put('tasks', t.id, { ...t, d, auto: false }); toast(`עבר ל${heDate(d)}.`, () => put('tasks', t.id, t)); render(); },
  week: el => { UI.week = E.addDays(UI.week || weekStart(today() < settings().start ? settings().start : today()), +el.dataset.n); render(); },
  rebuild: () => dialog({ type: 'rebuild' }), limit: () => dialog({ type: 'limit' }), course: el => dialog({ type: 'course', id: el.dataset.id }), close: closeDlg, cal: () => readCalendar(),
  unlimit: el => { const l = D.limits[el.dataset.id]; put('limits', l.id, null); toast('האילוץ הוסר.', () => put('limits', l.id, l)); render(); },
  adopt: el => { const c = D.courses[el.dataset.id], e = D.meta.calendar.events.find(e => e.t === c.cal); put('courses', c.id, { ...c, exam: e.d, time: e.s, end: e.e }); toast('התאריך עודכן. כדאי לבנות את הלו"ז מחדש.', () => put('courses', c.id, c)); render(); },
  del: () => { const o = openDlg, coll = o.type === 'task' ? 'tasks' : 'courses', old = D[coll][o.id]; put(coll, o.id, null); closeDlg(); toast('נמחק מהאתר.', () => put(coll, o.id, old)); render(); },
  start: () => startRound(UI.P), fix: () => startRound({ status: 'fix', n: 0 }), drill: el => { UI.P = { ...UI.P, course: el.dataset.id, topic: '', status: '' }; UI.R = null; go('practice'); },
  pick: el => { UI.R.pick = +el.dataset.i; UI.R.open = true; render(); $('#ans')?.focus({ preventScroll: true }); $('.marks')?.scrollIntoView({ block: 'nearest' }); }, open: () => { UI.R.open = true; render(); $('#ans')?.focus(); },
  mark: el => {
    const R = UI.R, r = R.q[R.i], k = el.dataset.k, m = D.marks[r.c] || { m: {} }, old = m.m[r.id];
    put('marks', r.c, { ...m, m: { ...m.m, [r.id]: { s: k, t: Date.now(), n: (old?.n || 0) + 1 } } });
    R.log[r.c + r.id] ??= k; if (k !== 'knew') R.q.push(r); step(R);
  },
  skip: () => { const R = UI.R; if (R.i === R.q.length - 1) { R.open = true; render(); return; } R.q.push(R.q[R.i]); R.q.splice(R.i, 1); render(); $('#qh')?.focus(); },
  end: () => { UI.R.i = UI.R.q.length; render(); }, again: () => { UI.R = null; render(); },
  pdf: async () => { UI.busy = true; render(); let b; try { b = await makePdf(); } catch (e) { console.error(e); } UI.busy = false; render(); b ? save('הלמידה-שלי.pdf', b) : toast('הכנת הקובץ נכשלה. נסי שוב.'); },
  ics: () => save('למידה.ics', makeIcs()), install: () => desktop?.install.request()
};
function step(R) { R.i++; R.pick = null; R.open = false; render(); scrollTo(0, 0); $('#qh')?.focus({ preventScroll: true }); }
document.addEventListener('click', ev => { const el = ev.target.closest('[data-act]'); if (el && !el.disabled) ACT[el.dataset.act]?.(el); });
document.addEventListener('change', ev => {
  const el = ev.target, k = el.dataset.k; if (!el.dataset.ch) return;
  if (el.dataset.ch === 'filter') UI.filter = el.value; if (el.dataset.ch === 'P') { UI.P[k] = el.value; if (k === 'course') UI.P.topic = ''; } if (el.dataset.ch === 'pdf') UI.pdf[k] = el.type === 'checkbox' ? el.checked : el.value;
  render();
});

/* ---------- ציור ---------- */
function render() {
  if (!ready) return;
  replan();
  const id = document.activeElement?.id, open = [...document.querySelectorAll('.task details[open]')].map(d => d.parentElement.querySelector('input').id), shut = [...document.querySelectorAll('.task details:not([open])')].map(d => d.parentElement.querySelector('input').id);
  $('#view').innerHTML = { today: viewToday, plan: viewPlan, practice: viewPractice, courses: viewCourses, print: viewPrint }[UI.tab]();
  for (const x of open) { const d = document.getElementById(x)?.parentElement.querySelector('details'); if (d) d.open = true; }
  for (const x of shut) { const d = document.getElementById(x)?.parentElement.querySelector('details'); if (d) d.open = false; }
  document.querySelectorAll('#nav a').forEach(a => a.getAttribute('href') === '#' + UI.tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (id && !$('#dlg').open) document.getElementById(id)?.focus({ preventScroll: true });
}
function go(t) { if (location.hash !== '#' + t) location.hash = t; UI.tab = t; render(); scrollTo(0, 0); }
addEventListener('platform-change', async () => { canInstall = await desktop?.install?.state() === 'available'; render(); });
addEventListener('hashchange', () => { const t = location.hash.slice(1); if (VIEWS.includes(t) && t !== UI.tab) { UI.tab = t; render(); scrollTo(0, 0); } });

/* ---------- התחלה ---------- */
let raf; const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };
async function start(saved) {
  if (saved?.UI) Object.assign(UI, saved.UI, { busy: false });
  const h = location.hash.slice(1); if (VIEWS.includes(h)) UI.tab = h;
  window.claude?.hot?.snapshot?.(() => ({ UI, dlg: openDlg, vals: openDlg ? Object.fromEntries(new FormData($('#dlg form'))) : null }));
  const use = n => window.claude?.use ? window.claude.use(n).catch(() => null) : Promise.resolve(null);
  use('downloads').then(x => { downloads = x; soon(); });
  use('desktop').then(async x => { desktop = x; if (x && !x.fs && await x.install?.state?.() === 'available') { canInstall = true; soon(); } }).catch(() => {});
  const cal = use('mcp').then(x => { mcp = x; });
  const slow = setTimeout(() => note('הנתונים עוד לא נטענו. אם זה נמשך, בדקי את החיבור לאינטרנט.'), 10000);
  db = await use('db');
  if (!db) { clearTimeout(slow); ready = true; note('הדפדפן לא מאפשר לשמור נתונים במכשיר. נסי לצאת ממצב גלישה בסתר.'); return render(); }
  const colls = Object.keys(D), got = new Set();
  for (const c of colls) db.collection(c).onSnapshot(s => {
    const next = {}; for (const d of s.docs) next[d.id] = d.data();
    for (const [k, q] of Object.entries(queue)) { const [cc, id] = k.split('/'); if (cc === c && (q.busy || q.next !== undefined)) { if (D[c][id]) next[id] = D[c][id]; else delete next[id]; } }
    D[c] = next; if (!s.metadata.fromCache || !s.empty) got.add(c);
    if (got.size === colls.length) { if (!ready) { ready = true; clearTimeout(slow); note(''); render(); if (saved?.dlg) dialog(saved.dlg, saved.vals); cal.then(() => { if (mcp && calSeen()) readCalendar(true); }); } else soon(); }
  }, () => { clearTimeout(slow); note('החיבור לנתונים נותק. רענני את הדף כדי להמשיך.'); });
}
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
