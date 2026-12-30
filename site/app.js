{
const E = window.Engine, $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// צבעי פסטל בסדר קבוע, לרקע בהיר ולרקע כהה. הם רכים ולכן תמיד מופיע לידם גם שם הקורס
const COLORS = [['#b0a2ea', '#ab9ae0'], ['#f3b893', '#dfa582'], ['#88cdbd', '#78bdab'], ['#ebce85', '#d2b566'], ['#ebabc8', '#d896b5'], ['#a5cf95', '#93bd84'], ['#8ab3ea', '#84abe6'], ['#eca19c', '#dc908b']].map(([l, d]) => `light-dark(${l},${d})`);
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const TYPES = { mc: 'אמריקאית', tf: 'נכון / לא נכון', card: 'שאלה פתוחה' };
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
/* סמסטר: 'שנה-סמסטר', למשל 1-1. קורסים בלי סמסטר שייכים לראשון */
const FIRST = '1-1', YEARS = ['א', 'ב', 'ג', 'ד', 'ה'], SEMS = ['סמסטר א', 'סמסטר ב', 'סמסטר קיץ'];
const termNow = () => D.meta.term?.id || FIRST, termOf = c => c?.term || FIRST;
const termName = id => { const [y, s] = id.split('-'); return `שנה ${YEARS[y - 1]}׳, ${SEMS[s - 1]}${s < 3 ? '׳' : ''}`; };
const setKey = (t = termNow()) => t === FIRST ? 'settings' : 'settings-' + t;
const settings = () => ({ ...E.DEFAULTS, ...(D.meta[setKey()] || {}) });
const classNames = () => [...Object.values(D.courses).filter(c => !c.sample).map(c => c.name), ...(D.meta.classes?.names || [])];
const allCourses = () => Object.values(D.courses).sort((a, b) => (a.sample ? 1 : 0) - (b.sample ? 1 : 0) || (a.exam || '9').localeCompare(b.exam || '9'));
// פעיל: הסמסטר הנוכחי, וגם מבחן שעוד לא היה מסמסטר קודם
const prefs = () => ({ round: 10, theme: '', ...(D.meta.prefs || {}) });
const active = c => termOf(c) === termNow() || (termOf(c) < termNow() && c.exam >= today());
const courseList = () => allCourses().filter(active);
const color = id => COLORS[(D.courses[id]?.color ?? 6) % COLORS.length];
const allTasks = () => Object.values(D.tasks).sort((a, b) => (a.d + (a.start || '99')).localeCompare(b.d + (b.start || '99')));
const taskList = () => allTasks().filter(t => !D.courses[t.course] || active(D.courses[t.course]));
const questions = cid => Object.values(D.content).filter(c => c.course === cid).flatMap(c => c.items || []);
const markOf = (cid, qid) => { const m = D.marks[cid]?.m?.[qid]; return m?.s ? m : undefined; }; // סימון שאופס נשמר ריק, כדי שהאיפוס יסתנכרן
/* מבנה המבחן של כל קורס קובע באילו סוגי שאלות מתרגלים. שאלה פתוחה = פותרים על דף ומשווים לפתרון */
const formatOf = cid => D.content.formats?.formats?.[cid], TYPE_OF = { mc: 'mc', tf: 'tf', open: 'card' };
const partsOf = cid => (formatOf(cid)?.parts || []).map(p => ({ t: TYPE_OF[p.type], n: p.choose || p.count, type: p.type }));
const inExam = cid => { const l = partsOf(cid).map(p => p.t), qs = questions(cid); return l.length && qs.some(q => l.includes(q.type)) ? q => l.includes(q.type) : () => true; };
const examQs = cid => questions(cid).filter(inExam(cid));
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

function taskHTML(t, day) {
  const c = D.courses[t.course], cl = clash(t), how = stepsOf(t);
  return `<div class="task ${t.done ? 'done' : ''}"><input type="checkbox" id="c-${esc(t.id)}" data-act="done" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''} aria-label="סיימתי: ${esc(taskTitle(t))}">
  <details id="x-${esc(t.id)}"><summary><span class="t"><i class="dot" style="--c:${color(t.course)}"></i>${esc(c?.name || 'כללי')}</span><span class="m">${day === true ? heDate(t.d) + ', ' : t.start ? `${esc(t.start)}, ` : ''}${dur(t.mins)}</span><span class="w100">${esc(taskTitle(t))}</span>${cl ? `<span class="clash w100">${esc(cl)}</span>` : ''}</summary>
  ${t.note ? `<p>${esc(t.note)}</p>` : ''}${how.length ? `<ol class="how">${how.map(([p, s]) => `<li><b>${Math.max(5, Math.round(p * t.mins / 5) * 5)} דק׳</b><span>${esc(s)}</span></li>`).join('')}</ol>` : ''}
  <div class="row">${t.done ? '' : `<button data-act="later" data-id="${esc(t.id)}">להעביר למחר</button>`}<button data-act="edit" data-id="${esc(t.id)}">עריכה</button></div></details></div>`;
}

function installHTML() {
  if (window.Platform?.standalone) return '';
  const how = canInstall ? '<button data-act="install">התקנה במכשיר הזה</button>' : window.Platform?.ios ? '<p>באייפון: כפתור השיתוף בספארי, ואז "הוספה למסך הבית". בפתיחה הראשונה מקלידים שוב את הקוד.</p>' : '<p>בתפריט הדפדפן בוחרים "התקנת האפליקציה" או "הוספה למסך הבית".</p>';
  return `<div class="stack"><h3>להתקין כאפליקציה</h3>${how}</div>`;
}
const sum = l => l.reduce((a, t) => a + t.mins, 0), doneOf = l => l.filter(t => t.done);
const short = d => `${E.toDate(d).getDate()}.${E.toDate(d).getMonth() + 1}`, dot = id => `<i class="dot" style="--c:${color(id)}"></i>`;
const left = n => n === 0 ? 'היום' : n === 1 ? 'מחר' : n === 2 ? 'יומיים' : `${n} ימים`;
function nextCard(T, S, next, ts) {
  if (!next) return `<section class="next"><h2>כל המבחנים של הסמסטר מאחורייך</h2><p>כל הכבוד. הקורסים והציונים נשארים בלשונית הקורסים.</p><p><button data-act="term">מעבר לסמסטר הבא</button></p></section>`;
  const l = ts.filter(t => t.course === next.id), a = sum(l), z = sum(doneOf(l)), wait = E.diff(T, S.start);
  return `<section class="next"><p>המבחן הקרוב</p><h2>${esc(next.name)}</h2><p>${heDate(next.exam)}${next.time ? `, ${esc(next.time)}` : ''}</p><strong class="count">${left(E.diff(T, next.exam))}</strong>
  <div class="meter" role="img" aria-label="${hrs(z)} מתוך ${hrs(a)} שעות"><i style="width:${a ? z / a * 100 : 0}%"></i></div><p>${wait > 0 ? `הלמידה מתחילה ${inDays(wait)}, ${hrs(a)} שעות עד המבחן` : `למדת ${hrs(z)} מתוך ${hrs(a)} שעות`}</p></section>`;
}
// שינויים שהסריקה השעתית של הסקריפט מצאה ביומן
function changesCard() {
  const c = D.meta.changes, l = (c?.items || []).filter(x => x.at > (c.seen || 0)); if (!l.length) return '';
  const when = x => `${heDate(x.d)} ב-${esc(x.s)}`, line = x => x.k === 'plan' ? `<b>הלו"ז הותאם: ${x.n === 1 ? 'משימת לימוד אחת עודכנה' : `${x.n} משימות לימוד עודכנו`}.</b>` : x.k === 'new' ? `נוסף: ${esc(x.t)}, ${when(x)}` : x.k === 'gone' ? `ירד מהיומן: ${esc(x.t)}, ${when(x)}` : `השתנה: ${esc(x.t)}, עכשיו ${when(x)} (היה ${heDate(x.was[0], false)} ב-${esc(x.was[1])})`;
  return `<section class="card wide news"><h2>מה השתנה ביומן</h2><ul>${l.slice(-6).reverse().map(x => `<li>${line(x)}</li>`).join('')}</ul>${l.length > 6 ? `<p class="dim">ועוד ${l.length - 6}.</p>` : ''}<p class="row"><button class="pri" data-act="seen">הבנתי</button><button data-act="tab" data-t="plan">לפתוח את הלו"ז</button></p></section>`;
}
// הודעות קורסים שהסקריפט בתיבת האוניברסיטה מצא
function mailCard() {
  const m = D.meta.mail, l = (m?.items || []).filter(x => x.at > (m.seen || 0)).reverse(); if (!l.length) return '';
  const row = x => `<details class="msg" id="ml-${esc(x.id)}"><summary><b>${esc((x.t || '').replace(/^\d{6,}\s*-\s*/, '') || 'בלי נושא')}</b><small>${/moodle/i.test(x.f) ? 'מודל' : esc(x.f)}, ${heDate(E.iso(new Date(x.at)), false)}</small></summary><p>${esc(x.x)}</p></details>`;
  return `<section class="card wide news"><h2>חדש במייל האוניברסיטה</h2>${l.slice(0, 3).map(row).join('')}${l.length > 3 ? `<details class="more" id="ml-more"><summary>עוד ${l.length - 3}</summary>${l.slice(3).map(row).join('')}</details>` : ''}<p class="row"><button class="pri" data-act="mailSeen">קראתי</button></p></section>`;
}
const movedExams = () => courseList().filter(c => c.cal).map(c => { const e = (D.meta.calendar?.events || []).find(e => e.t === c.cal); return e && (e.d !== c.exam || (c.time && e.s !== c.time)) ? [c, e] : null; }).filter(Boolean);
const movedHTML = () => movedExams().map(([c, e]) => `<div class="card wide news row sp"><span>ביומן המבחן ב${esc(c.name)} מופיע ב${heDate(e.d)} ב-${esc(e.s)}, ובאפליקציה ב${heDate(c.exam)}${c.time ? ` ב-${esc(c.time)}` : ''}.</span><button data-act="adopt" data-id="${esc(c.id)}">לעדכן באפליקציה</button></div>`).join('');
function viewToday() {
  const T = today(), S = settings(), ex = courseList().filter(c => c.exam && !c.sample), next = ex.find(c => c.exam >= T), ts = taskList();
  if (!ex.length) return `<section class="hero band stack"><h1>${heDate(T)}</h1><p>עוד אין מבחנים ב${termName(termNow())}. הוסיפי קורס ותאריך מבחן, והלו"ז ייבנה סביבם.</p><button class="pri" data-act="course">הוספת קורס</button></section>`;
  const mine = ts.filter(t => t.d === T), late = ts.filter(t => t.d < T && !t.done);
  const week = Array.from({ length: 7 }, (_, i) => E.addDays(T, i + 1)).map(d => ({ d, l: ts.filter(t => t.d === d), x: ex.filter(c => c.exam === d), ev: events().filter(e => e.d === d && e.s && !E.isExam(e.t)) }));
  const weak = courseList().flatMap(c => questions(c.id).filter(q => ['weak', 'failed'].includes(markOf(c.id, q.id)?.s))).length;
  return `<div class="home">${changesCard()}${movedHTML()}${mailCard()}${nextCard(T, S, next, ts)}
  <section class="card today"><div class="row sp"><h2>היום</h2><span class="dim">${heDate(T)}</span></div>${mine.length ? `<p class="dim">${doneOf(mine).length ? `סיימת ${doneOf(mine).length} מתוך ${mine.length}` : `${dur(sum(mine))} של למידה`}</p>${mine.map(t => taskHTML(t)).join('')}` : `<p>אין למידה מתוכננת להיום. אפשר בכל זאת לתרגל קצת.</p>`}
  <p class="row"><button class="pri" data-act="quick">תרגול קצר, ${prefs().round} שאלות</button>${weak ? `<button data-act="fix">לחזק ${weak === 1 ? 'שאלה אחת שסימנתי' : `${weak} שסימנתי`}</button>` : ''}</p>
  ${late.length ? `<details id="late" class="more"><summary>נשאר מהימים הקודמים (${late.length})</summary>${late.map(t => taskHTML(t, true)).join('')}</details>` : ''}</section>
  <section class="card wide"><h2>השבוע הקרוב</h2><ul class="week">${week.map(({ d, l, x, ev }) => `<li class="${x.length ? 'has' : l.length ? '' : 'free'}"><button data-act="goto" data-d="${d}"><span class="wd"><b>${E.diff(T, d) === 1 ? 'מחר' : DAYS[E.toDate(d).getDay()]}</b><small>${short(d)}</small></span><span class="wb">${x.map(c => `<strong>${dot(c.id)}מבחן ב${esc(c.name)}${c.time ? `, ${esc(c.time)}` : ''}</strong>`).join('')}${l.length ? `<b>${dur(sum(l))}</b>${[...new Set(l.map(t => t.course))].map(id => `<span>${dot(id)}${esc(D.courses[id]?.name || 'כללי')}</span>`).join('')}` : x.length ? '' : '<span class="dim">בלי למידה</span>'}${ev.length ? `<small>${ev.slice(0, 2).map(e => `${esc(e.s)} ${esc(e.t)}`).join('<br>')}${ev.length > 2 ? `<br>ועוד ${ev.length - 2}` : ''}</small>` : ''}</span></button></li>`).join('')}</ul></section>
  <section class="wide"><h2>המבחנים שלי</h2><div class="exams">${ex.map(c => examCard(c, ts, T)).join('')}</div></section>
  ${weeks(ex, ts, T, S)}</div>`;
}
function examCard(c, ts, T) {
  const l = ts.filter(t => t.course === c.id), qs = examQs(c.id), z = sum(doneOf(l)), a = sum(l), n = E.diff(T, c.exam), knew = qs.filter(q => markOf(c.id, q.id)?.s === 'knew').length;
  return `<details class="card period" id="pr-${esc(c.id)}" style="--c:${color(c.id)}"><summary><b>${esc(c.name)}</b><span class="dim">${heDate(c.exam, false)}${c.time ? `, ${esc(c.time)}` : ''}</span><strong>${n < 0 ? 'עבר' : left(n)}</strong>
  <span class="meter" role="img" aria-label="${hrs(z)} מתוך ${hrs(a)} שעות"><i style="width:${a ? z / a * 100 : 0}%"></i></span><small>${hrs(z)} מתוך ${hrs(a)} שעות${qs.length ? `, ידעת ${knew} מתוך ${qs.length} שאלות` : ', עוד אין שאלות'}</small></summary>
  <p class="row">${qs.length ? `<button class="pri" data-act="ten" data-id="${esc(c.id)}">${prefs().round} שאלות עכשיו</button>` : ''}<button data-act="only" data-id="${esc(c.id)}">הלו"ז של הקורס</button></p></details>`;
}
// תקופת המבחנים, שורה לכל שבוע: אורך הפס הוא שעות הלמידה, והצבע הוא הקורס
function weeks(ex, ts, T, S) {
  const out = [], last = ex[ex.length - 1].exam; for (let w = weekStart(S.start > T ? S.start : T); w <= last; w = E.addDays(w, 7)) { const z = E.addDays(w, 6), l = ts.filter(t => t.d >= w && t.d <= z); out.push({ w, z, l, x: ex.filter(c => c.exam >= w && c.exam <= z) }); }
  const max = Math.max(60, ...out.map(o => sum(o.l)));
  return !out.length ? '' : `<section class="card wide"><h2>תקופת המבחנים, שבוע אחר שבוע</h2><ul class="weeks">${out.map(({ w, z, l, x }) => `<li><button data-act="goto" data-d="${w < T ? T : w < S.start && S.start <= z ? S.start : w}"><span class="wl">${w <= T && T <= z ? '<b>השבוע</b>' : `<b>${short(w)} עד ${short(z)}</b>`}<small>${hrs(sum(l))} שעות</small></span><span class="wbar">${ex.map(c => [c, sum(l.filter(t => t.course === c.id))]).filter(([, m]) => m).map(([c, m]) => `<i style="width:${m / max * 100}%;--c:${color(c.id)}" title="${esc(c.name)}: ${hrs(m)} שעות"></i>`).join('')}</span><span class="wn">${ex.map(c => [c, sum(l.filter(t => t.course === c.id))]).filter(([, m]) => m).map(([c, m]) => `<span>${dot(c.id)}${esc(c.name)}, ${hrs(m)} שע׳</span>`).join('') || '<span class="dim">בלי למידה</span>'}</span>${x.length ? `<span class="wx">${x.map(c => `<span>מבחן ב${esc(c.name)}, ${heDate(c.exam, false)}${c.time ? `, ${esc(c.time)}` : ''}</span>`).join('')}</span>` : ''}</button></li>`).join('')}</ul></section>`;
}

function viewPlan() {
  const T = today(), S = settings(), w = UI.week || weekStart(T < S.start ? S.start : T), T7 = Array.from({ length: 7 }, (_, i) => E.addDays(w, i)), before = d => d < S.start && d !== T && !allTasks().some(t => t.d === d);
  const ts = allTasks().filter(t => !UI.filter || t.course === UI.filter), at = D.meta.calendar?.at;
  const wk = ts.filter(t => T7.includes(t.d)), done = wk.filter(t => t.done).length;
  return `<section class="hero band"><div class="row sp"><div><h1>הלו"ז שלי</h1><p style="margin-top:6px">${heDate(w, false)} עד ${heDate(T7[6], false)}. ${wk.length ? `${hrs(wk.reduce((a, t) => a + t.mins, 0))} שעות, סיימת ${done} מתוך ${wk.length} משימות.` : 'אין משימות בשבוע הזה.'}</p></div>
  <div class="row"><button data-act="week" data-n="-7">השבוע הקודם</button><button data-act="week" data-n="7">השבוע הבא</button></div></div>
  <div class="row" style="margin-top:18px"><button class="pri" data-act="add" data-d="${T7.includes(T) ? T : w < S.start ? S.start : w}">הוספת משימה</button><button data-act="limit">יש לי אילוץ</button></div></section>
  <section class="band">${movedHTML()}
  <details id="planMore" class="more"><summary>סינון, יומן ובנייה מחדש</summary><div class="stack"><label style="max-width:280px">להציג רק<select id="pf" data-ch="filter"><option value="">כל הקורסים</option>${courseList().filter(c => !c.sample).map(c => `<option value="${esc(c.id)}" ${UI.filter === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label><p class="row"><button data-act="cal">${UI.busy ? 'קורא מהיומן' : 'עדכון מהיומן'}</button><button data-act="dayhours" data-d="${T7.includes(T) ? T : w}">שעות ליום מסוים</button><button data-act="rebuild">בנייה מחדש של הלו"ז</button></p>${Object.keys(S.days || {}).some(d => d >= T) ? `<p><small>ימים עם שעות משלהם: ${Object.entries(S.days).filter(([d]) => d >= T).sort().map(([d, m]) => `${short(d)} (עד ${m ? dur(m) : 'בלי למידה'})`.replace('עד בלי', 'בלי')).join(', ')}.</small></p>` : ''}<small>${at ? `היומן נקרא לאחרונה: ${esc(new Date(at).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}. האתר רק קורא ממנו.` : 'היומן עוד לא נקרא.'}</small></div></details>
  ${T7.map(d => {
    if (before(d) || (T < S.start && d === T)) return '';
    const l = ts.filter(t => t.d === d), ev = events().filter(e => e.d === d && !E.isExam(e.t)).sort((a, b) => (a.s || '').localeCompare(b.s || '')), x = allCourses().filter(c => c.exam === d && !c.sample);
    return `<div class="card day ${d === T ? 'isnow' : ''}" id="d-${d}"><header><h3>${heDate(d)}</h3><small>${l.length ? dur(l.reduce((a, t) => a + t.mins, 0)) : ''}</small></header>
    ${x.map(c => `<div class="exam"><i class="dot" style="--c:${color(c.id)}"></i><b>מבחן ב${esc(c.name)}</b><span>${esc(c.time || '')}${c.end ? `-${esc(c.end)}` : ''}</span></div>`).join('')}
    ${ev.length ? `<p class="cal">ביומן: ${ev.map(e => `${esc(e.t)} ${esc(e.s)}-${esc(e.e)}${e.id ? ` <button class="sq" data-act="unlimit" data-id="${esc(e.id)}">הסרה</button>` : ''}`).join(' · ')}</p>` : ''}
    ${l.map(t => taskHTML(t)).join('') || (x.length ? '' : '<p class="cal">אין למידה ביום הזה.</p>')}</div>`;
  }).join('')}</section>`;
}

/* ---------- תרגול ---------- */
function pool(P) {
  return allCourses().filter(c => P.course ? c.id === P.course : active(c) && !c.sample || c.sample && P.status === 'fix').flatMap(c => questions(c.id).map(q => ({ c: c.id, q })))
    .filter(({ c, q }) => (P.type ? q.type === P.type : P.status === 'fix' || P.status === 'failed' || P.status === 'weak' || inExam(c)(q)) && (P.topic === undefined || P.topic === '' ? true : P.topic === '-' ? !topicName(c, q.topic) : q.topic === P.topic) && (!P.status || (P.status === 'fix' ? ['weak', 'failed'].includes(markOf(c, q.id)?.s) : P.status === 'new' ? !markOf(c, q.id) : markOf(c, q.id)?.s === P.status)));
}
const find = r => questions(r.c).find(q => q.id === r.id);
const shuffle = l => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
// סבב באותו יחס בין סוגי השאלות כמו במבחן. אם חסר סוג, משלימים מהשאר
function mix(l, parts, n) {
  const all = parts.reduce((a, p) => a + p.n, 0), out = []; if (!all) return l.slice(0, n);
  for (const t of new Set(parts.map(p => p.t))) out.push(...l.filter(x => x.t === t).slice(0, Math.max(1, Math.round(n * parts.filter(p => p.t === t).reduce((a, p) => a + p.n, 0) / all))));
  return shuffle(out.concat(l.filter(x => !out.includes(x))).slice(0, n));
}
/* מבחן שלם לפי המבנה: כל השאלות ברצף, בלי תשובות עד הסוף. רק לקורסים שכל המבחן שלהם סגור */
const canMock = cid => { const p = partsOf(cid), qs = questions(cid); return p.length > 0 && p.every(x => x.t !== 'card' && qs.filter(q => q.type === x.t).length >= x.n); };
function startMock(cid) {
  const q = partsOf(cid).flatMap(p => shuffle(questions(cid).filter(q => q.type === p.t)).slice(0, p.n)).map(q => ({ c: cid, id: q.id })), m = formatOf(cid).minutes;
  UI.R = { q, i: 0, total: q.length, mock: cid, picks: {}, log: {}, open: false, pick: null, until: m ? Date.now() + m * 60000 : 0 }; go('practice');
}
const clock = R => { const m = Math.ceil((R.until - Date.now()) / 60000); return m > 0 ? `נשארו ${dur(m)}` : 'הזמן נגמר, אפשר לסיים'; };
setInterval(() => { const el = $('#clock'); if (el && UI.R?.until) el.textContent = clock(UI.R); }, 15000);
function endMock(R) { // הסימונים נשמרים כמו בתרגול רגיל. שאלה שלא נענתה נחשבת לא הצלחתי
  const m = D.marks[R.mock] || { m: {} }, now = Date.now(), add = {}; R.bad = [];
  for (const x of R.q) { const q = find(x); if (!q) continue; const p = R.picks[x.id], ok = p !== undefined && p === rightOf(q); R.log[x.c + x.id] = ok ? 'knew' : 'failed'; if (!ok) R.bad.push(x); add[x.id] = { s: ok ? 'knew' : 'failed', t: now, n: (m.m[x.id]?.n || 0) + 1 }; }
  put('marks', R.mock, { ...m, m: { ...m.m, ...add } }); R.i = R.q.length; render(); scrollTo(0, 0);
}
const rightOf = q => q.type === 'tf' ? (q.answer ? 0 : 1) : q.answer, optsOf = q => q.type === 'tf' ? ['נכון', 'לא נכון'] : q.options || [];
/* המאגר של מה שסומן: לפי קורס ונושא, עם איפוס */
const POOL = { fix: 'הכול', failed: 'לא הצלחתי', weak: 'לחיזוק' }, poolHas = (s, m) => m && (s === 'fix' ? m.s !== 'knew' : m.s === s);
function viewPool() {
  const s = UI.pool, count = k => courseList().concat(allCourses().filter(c => c.sample && !active(c))).reduce((a, c) => a + questions(c.id).filter(q => poolHas(k, markOf(c.id, q.id))).length, 0);
  const body = courseList().map(c => {
    const l = questions(c.id).filter(q => poolHas(s, markOf(c.id, q.id))); if (!l.length) return '';
    const groups = [...(c.topics || []), { id: '', name: 'בלי נושא' }].map(t => [t, l.filter(q => t.id ? q.topic === t.id : !topicName(c.id, q.topic))]).filter(([, x]) => x.length);
    return `<section class="card stack"><div class="row sp"><h2>${dot(c.id)} ${esc(c.name)}</h2><div class="row"><button class="pri" data-act="poolGo" data-id="${esc(c.id)}">לתרגל ${l.length === 1 ? 'שאלה אחת' : `את כל ה-${l.length}`}</button><button data-act="poolReset" data-id="${esc(c.id)}">איפוס הקורס</button></div></div>
    <ul class="pool">${groups.map(([t, x]) => `<li><div class="row"><span><b>${esc(t.name)}</b> <small>${x.length === 1 ? 'שאלה אחת' : x.length + ' שאלות'}</small></span><button data-act="poolGo" data-id="${esc(c.id)}" data-t="${esc(t.id)}">לתרגל</button><button data-act="poolReset" data-id="${esc(c.id)}" data-t="${esc(t.id)}">איפוס</button></div>
    <details id="pq-${esc(c.id)}-${esc(t.id)}"><summary>השאלות עצמן</summary>${x.map(q => { const k = markOf(c.id, q.id).s; return `<button data-act="poolOne" data-id="${esc(c.id)}" data-q="${esc(q.id)}"><span class="tag ${MARK[k][1]}">${MARK[k][0]}</span><span>${Mth.html(String(q.q).split('\n')[0])}</span></button>`; }).join('')}</details></li>`).join('')}</ul></section>`;
  }).join('');
  return `<section class="hero band stack"><div class="row sp"><h1>מה שסימנתי לחזק</h1><button data-act="poolX">חזרה לתרגול</button></div><div class="seg" role="group" aria-label="איזה מאגר">${Object.entries(POOL).map(([k, t]) => `<button data-act="pool" data-k="${k}" aria-pressed="${k === s}">${t} (${count(k)})</button>`).join('')}</div>
  <p>איפוס מוחק את הסימון, והשאלות חוזרות להיות כאלה שעוד לא סימנת, גם בלשונית הקורסים.</p></section><section class="band stack">${body || '<p class="card">אין כאן שאלות כרגע.</p>'}</section>`;
}
function startRound(P) {
  const l = shuffle(pool(P).map(x => ({ c: x.c, id: x.q.id, t: x.q.type })));
  if (!l.length) return toast('אין שאלות שמתאימות לבחירה הזו.');
  const q = P.course && !P.type && +P.n ? mix(l, partsOf(P.course), +P.n) : l.slice(0, +P.n || l.length); UI.R = { q, i: 0, total: q.length, pick: null, open: false, log: {} }; go('practice');
}
const sampleTag = cid => D.courses[cid]?.sample ? '<span class="sample">תוכן לדוגמה, לא מהקורסים שלך</span>' : '';
function viewPractice() {
  const R = UI.R; if (R) return R.i >= R.q.length ? viewEnd(R) : R.mock ? viewMock(R) : viewQ(R); if (UI.pool) return viewPool();
  const P = UI.P, cs = allCourses().filter(c => !c.sample && questions(c.id).length), now = cs.filter(c => active(c) && !c.sample), failed = pool({ status: 'failed' }).length, weak = pool({ status: 'weak' }).length, mocks = now.filter(c => canMock(c.id)), n = pool(P).length, ts = P.course ? D.courses[P.course]?.topics || [] : [];
  const sel = (id, label, opts) => `<label>${label}<select id="p-${id}" data-ch="P" data-k="${id}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(P[id]) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  return `<section class="hero band"><h1>מה מתרגלים?</h1><p>לחיצה מתחילה סבב של ${prefs().round} שאלות.</p></section>
  <section class="band stack">${cs.length ? `<div class="go">${now.map(c => `<button data-act="ten" data-id="${esc(c.id)}"><b>${dot(c.id)}${esc(c.name)}</b><small>${knewText(c.id)}<br>${esc(formatLine(c.id))}</small></button>`).join('')}${courseList().filter(c => !c.sample && !questions(c.id).length).map(c => `<div class="none"><b>${dot(c.id)}${esc(c.name)}</b><small>עוד אין שאלות</small></div>`).join('')}${now.length > 1 ? '<button data-act="quick"><b>מעורבב</b><small>מכל הקורסים</small></button>' : ''}</div>
  <div><h2>מה שסימנתי</h2><div class="go" style="margin-top:12px">${[['failed', 'לא הצלחתי', failed], ['weak', 'לחיזוק', weak]].map(([k, t, x]) => `<button data-act="pool" data-k="${k}"><b><span class="tag ${MARK[k][1]}">${t}</span></b><small>${x === 1 ? 'שאלה אחת' : x ? x + ' שאלות' : 'אין שאלות כרגע'}</small></button>`).join('')}</div></div>
  ${mocks.length ? `<div><h2>מבחן שלם</h2><p class="dim">כמו במבחן עצמו: כל השאלות ברצף, והתשובות רק בסוף.</p><div class="go" style="margin-top:12px">${mocks.map(c => { const n = partsOf(c.id).reduce((a, p) => a + p.n, 0), f = formatOf(c.id); return `<button data-act="mock" data-id="${esc(c.id)}"><b>${dot(c.id)}${esc(c.name)}</b><small>${f.status === 'assumed' ? 'בערך ' : ''}${n} שאלות${f.minutes ? `, ${dur(f.minutes)}` : ''}</small></button>`; }).join('')}</div></div>` : ''}
  <details id="pMore" class="more"><summary>בחירה מדויקת: נושא, סוג וכמות</summary><div class="pick">${sel('course', 'קורס', [['', 'כל הקורסים'], ...cs.map(c => [c.id, c.name + (active(c) ? '' : ` (${termName(termOf(c))})`)])])}${ts.length ? sel('topic', 'נושא', [['', 'כל הנושאים'], ...ts.map(t => [t.id, t.name])]) : ''}${sel('type', 'סוג שאלה', [['', 'כמו במבחן'], ...Object.entries(TYPES).filter(([t]) => cs.some(c => (!P.course || c.id === P.course) && questions(c.id).some(q => q.type === t)))])}${sel('status', 'אילו שאלות', [['', 'כולן'], ['new', 'שעוד לא סימנתי'], ['fix', 'לחיזוק ולא הצלחתי'], ['failed', 'רק לא הצלחתי'], ['weak', 'רק לחיזוק'], ['knew', 'שכבר ידעתי']])}${sel('n', 'כמה', [[5, '5'], [10, '10'], [20, '20'], [0, 'הכול']])}</div>
  <div class="row"><button class="pri" data-act="start" ${n ? '' : 'disabled'}>התחלה</button><span>${n === 1 ? 'שאלה אחת מתאימה' : n + ' שאלות מתאימות'}</span></div></details>${cs.every(c => c.sample) ? '<p class="sample">השאלות כרגע הן לדוגמה, על שיטות למידה. שאלות מהקורסים שלך ייכנסו אחרי שיגיעו החומרים.</p>' : ''}` : '<p>אין עדיין שאלות. הן ייכנסו לכאן קורס אחרי קורס.</p>'}</section>`;
}
// טקסט של כמה שורות (תרגיל חישוב): רשימת נתונים, ושורות של "סעיף: סכום" כמו בדוח
const lineList = l => `<ul class="lines">${l.map(x => { const m = /^([^`.]+): (\(?-?[\d,.]+\)?%?)$/.exec(x); return m ? `<li class="sum"><span>${esc(m[1])}</span><b dir="ltr">${esc(m[2])}</b></li>` : `<li>${Mth.html(x)}</li>`; }).join('')}</ul>`;
const qHTML = s => { const l = String(s).split('\n').filter(x => x.trim()); return l.length < 4 ? `<h2 id="qh" tabindex="-1">${Mth.html(s)}</h2>` : `<h2 id="qh" tabindex="-1">${Mth.html(l[0])}</h2>${lineList(l.slice(1, -1))}<p class="ask">${Mth.html(l.at(-1))}</p>`; };
const aHTML = s => { const l = String(s).split('\n').filter(x => x.trim()); return l.length < 3 ? `<p class="big" style="font-size:21px">${Mth.html(s)}</p>` : lineList(l); };
function viewQ(R) {
  const r = R.q[R.i], q = find(r); if (!q) { R.i++; return viewPractice(); }
  const opts = optsOf(q), right = rightOf(q), prev = markOf(r.c, q.id)?.s;
  const s = q.src || {};
  return `<section class="card q"><div class="row sp"><span><b>${esc(D.courses[r.c]?.name)}</b><br><small>${esc(TYPES[q.type])}${topicName(r.c, q.topic) ? ', ' + esc(topicName(r.c, q.topic)) : ''}</small></span><span>${R.i + 1} מתוך ${R.q.length}</span></div>
  <div class="bar" style="margin-top:12px;height:8px" aria-hidden="true"><i style="width:${R.i / R.q.length * 100}%;background:var(--fill)"></i></div>
  <p class="row" style="margin-top:14px">${sampleTag(r.c)}${prev ? `<span class="tag ${MARK[prev][1]}">בפעם הקודמת: ${MARK[prev][0]}</span>` : ''}</p>
  ${qHTML(q.q)}
  ${q.type === 'card' ? (R.open ? '' : `<p class="dim" style="margin-bottom:14px">${partsOf(r.c).some(p => p.t === 'card') ? 'כמו במבחן: פתרי על דף, ואז השווי לפתרון.' : 'עני בעל פה או על דף, ואז השווי לתשובה.'}</p><button class="pri" data-act="open">הצגת התשובה</button>`) : `<div class="opts">${opts.map((o, i) => `<button data-act="pick" data-i="${i}" ${R.open ? 'disabled' : ''} class="${R.open ? (i === right ? 'good' : i === R.pick ? 'wrong' : '') : ''}">${Mth.html(o)}</button>`).join('')}</div>`}
  ${R.open ? `<div class="ans stack" id="ans" tabindex="-1">${q.type === 'card' ? aHTML(q.answer) : `<h3>${R.pick === right ? 'תשובה נכונה' : R.pick === null ? 'התשובה: ' + Mth.html(opts[right]) : 'לא נכון. התשובה: ' + Mth.html(opts[right])}</h3>`}${q.why ? `<p>${Mth.html(q.why)}</p>` : ''}
  <p class="src"><b>סימוכין:</b> <bdi>${esc(s.doc)}</bdi>${s.page ? `, עמ׳ <bdi dir="ltr">${esc(s.page)}</bdi>` : ''}${s.note ? `. ${esc(s.note)}` : ''}</p>${srcHTML(s)}</div>
  <div class="marks" role="group" aria-label="איך היה?">${Object.entries(MARK).map(([k, [t, c]]) => `<button class="${c}" data-act="mark" data-k="${k}">${t}</button>`).join('')}</div>` : `<div class="row" style="margin-top:18px"><button data-act="skip">לא יודעת, הלאה</button></div>`}
  <p style="margin-top:20px"><button class="sq" data-act="end">סיום הסבב</button></p></section>`;
}
// העמוד מהמסמך עצמו, ליד התשובה. לחיצה פותחת את המסמך באותו עמוד, בתוך האפליקציה
const srcHTML = s => { const f = s.f && libFiles().find(x => x.id === s.f); return f ? `<button class="shot" data-act="src" data-id="${esc(f.id)}" data-p="${+s.p || 1}" data-box="${esc((s.box || []).join(','))}" aria-label="פתיחת ${esc(f.t)} בעמוד ${+s.p || 1}"><span>מציג את העמוד מהמסמך.</span></button><p class="row"><button data-act="src" data-id="${esc(f.id)}" data-p="${+s.p || 1}">פתיחת המסמך בעמוד הזה</button></p>` : s.doc ? '<p><small>המסמך הזה עוד לא בספרייה של האפליקציה, ולכן אין כאן צילום.</small></p>' : ''; };
function viewMock(R) {
  const r = R.q[R.i], q = find(r); if (!q) { R.i++; return viewPractice(); } const p = R.picks[r.id], n = Object.keys(R.picks).length;
  return `<section class="card q"><div class="row sp"><span><b>מבחן: ${esc(D.courses[r.c]?.name)}</b><br><small>${esc(TYPES[q.type])}</small></span><span>${R.i + 1} מתוך ${R.q.length}${R.until ? `<br><small class="time" id="clock">${clock(R)}</small>` : ''}</span></div>
  <div class="bar" style="margin-top:12px;height:8px" aria-hidden="true"><i style="width:${n / R.q.length * 100}%;background:var(--fill)"></i></div><div style="height:14px"></div>${qHTML(q.q)}
  <div class="opts">${optsOf(q).map((o, i) => `<button data-act="mockPick" data-i="${i}" aria-pressed="${p === i}" ${p === i ? 'class="chosen"' : ''}>${Mth.html(o)}</button>`).join('')}</div>
  <div class="row sp" style="margin-top:18px"><button data-act="mockGo" data-n="-1" ${R.i ? '' : 'disabled'}>הקודמת</button>${R.i < R.q.length - 1 ? '<button class="pri" data-act="mockGo" data-n="1">הבאה</button>' : '<button class="pri" data-act="mockEnd">סיום ובדיקה</button>'}</div>
  <p style="margin-top:20px"><button class="sq" data-act="mockEnd">לסיים עכשיו</button><button class="sq" data-act="again">יציאה בלי בדיקה</button></p></section>`;
}
function viewMockEnd(R) {
  const k = R.q.length - R.bad.length, f = formatOf(R.mock);
  const pts = (f?.parts || []).every(p => p.points) ? (f.parts.reduce((a, p) => a + p.points * R.q.filter(x => find(x)?.type === TYPE_OF[p.type] && R.log[x.c + x.id] === 'knew').length, 0) / f.parts.reduce((a, p) => a + p.points * p.count, 0) * 100) : null;
  return `<section class="hero band stack"><h1>${k} נכונות מתוך ${R.q.length}${pts != null ? `, ציון ${Math.round(pts)}` : ''}</h1><p>${R.bad.length ? 'השאלות שלא הצלחת נשמרו במאגר "לא הצלחתי". כדאי לעבור עליהן עכשיו, עם ההסבר והמקור.' : 'כל התשובות נכונות.'}</p><div class="row">${R.bad.length ? '<button class="pri" data-act="mockFix">לעבור על הטעויות</button>' : ''}<button data-act="again">חזרה לתרגול</button></div></section>`;
}
const knewText = cid => { const l = examQs(cid); return `${l.filter(q => markOf(cid, q.id)?.s === 'knew').length} מתוך ${l.length} כבר ידעתי`; };
const formatLine = cid => { const t = [...new Set(partsOf(cid).map(p => p.t))]; return t.length ? ({ mc: 'אמריקאיות', tf: 'נכון / לא נכון', card: 'פתוחות' }[t[0]] + (t[1] ? ` ו${{ mc: 'אמריקאיות', tf: 'נכון / לא נכון', card: 'פתוחות' }[t[1]]}` : '')) + (({ assumed: ', המבנה עוד לא פורסם', sample: ', לפי הבחינה לדוגמה' })[formatOf(cid).status] || ', כמו במבחן') : 'מבנה המבחן עוד לא ידוע'; };
function viewEnd(R) {
  if (R.mock) return viewMockEnd(R);
  const v = Object.values(R.log), n = k => v.filter(x => x === k).length;
  return `<section class="hero band stack"><h1>${v.length ? (n('knew') === v.length ? 'ידעת את כל השאלות בסבב' : `ידעת ${n('knew')} מתוך ${v.length}`) : 'הסבב הסתיים'}</h1><p>${n('failed') || n('weak') ? `${n('weak')} לחיזוק ו-${n('failed')} שלא הצלחת. הן נשמרו ומחכות לך.` : 'הסימונים נשמרו.'}</p><div class="row">${n('failed') + n('weak') ? '<button class="pri" data-act="fix">לתרגל את החלשות</button>' : ''}<button data-act="again">סבב חדש</button></div></section>`;
}

/* ---------- קורסים ---------- */
function bar(cid, qs) {
  const c = { knew: 0, weak: 0, failed: 0 }; qs.forEach(q => { const s = markOf(cid, q.id)?.s; if (s) c[s]++; }); const n = qs.length || 1;
  return { html: `<div class="bar" role="img" aria-label="ידעתי ${c.knew}, לחיזוק ${c.weak}, לא הצלחתי ${c.failed}, מתוך ${qs.length}"><i class="bk" style="width:${c.knew / n * 100}%"></i><i class="bw" style="width:${c.weak / n * 100}%"></i><i class="bf" style="width:${c.failed / n * 100}%"></i></div>`, c };
}
function average(l) { // ממוצע משוקלל בנקודות זכות
  const g = l.filter(c => c.grade != null && c.credits), n = g.reduce((a, c) => a + c.credits, 0);
  return n ? Math.round(g.reduce((a, c) => a + c.grade * c.credits, 0) / n * 10) / 10 : null;
}
// שאלות מסוג שלא מופיע במבחן: מחוץ לתרגול הרגיל, אבל נגישות
const extra = c => { const n = questions(c.id).length - examQs(c.id).length; return n ? `<p class="row"><button data-act="extra" data-id="${esc(c.id)}">תרגול נוסף: ${n} שאלות מסוג שלא מופיע במבחן</button></p>` : ''; };
function courseHTML(c) {
  const qs = questions(c.id), b = bar(c.id, qs), l = allTasks().filter(t => t.course === c.id), past = c.exam && c.exam < today();
  return `<details class="card course" id="co-${esc(c.id)}"><summary><i class="dot" style="--c:${color(c.id)}"></i><b>${esc(c.name)}</b><span class="dim">${c.grade != null ? `ציון ${c.grade}` : c.exam ? (past ? 'המבחן היה ב' : 'מבחן ב') + heDate(c.exam, false) : c.sample ? 'לדוגמה' : 'בלי מבחן'}</span>${qs.length ? b.html : ''}</summary>
  <div class="stack">${sampleTag(c.id)}${c.exam ? `<p>מבחן ב${heDate(c.exam)}${c.time ? ` בשעה ${esc(c.time)}` : ''}${c.moedB ? `<br>מועד ב׳: ${heDate(c.moedB)}` : ''}${formatOf(c.id)?.text || c.format ? `<br>${esc(formatOf(c.id)?.text || c.format)}` : ''}</p>` : ''}
  ${l.length ? `<p>${hrs(sum(doneOf(l)))} מתוך ${hrs(sum(l))} שעות למידה</p>` : ''}${qs.length ? `<p class="row"><span class="tag k">${b.c.knew} ידעתי</span><span class="tag w">${b.c.weak} לחיזוק</span><span class="tag f">${b.c.failed} לא הצלחתי</span><small>מתוך ${qs.length}</small></p>` : ''}${b.c.weak + b.c.failed ? `<p class="row"><button data-act="pool" data-k="fix">מה שסימנתי לחזק, ואיפוס</button></p>` : ''}${extra(c)}
  <div class="row">${qs.length ? `<button class="pri" data-act="drill" data-id="${esc(c.id)}">תרגול</button>` : ''}<button data-act="course" data-id="${esc(c.id)}">עריכה וציון</button></div>
  ${(c.topics || []).length ? `<ul class="topics">${c.topics.map(t => `<li ${qs.length ? '' : 'style="grid-template-columns:1fr"'}><span>${esc(t.name)}</span>${qs.length ? bar(c.id, qs.filter(q => q.topic === t.id)).html : ''}</li>`).join('')}</ul>${c.estimate ? '<p><small>גודל וקושי הנושאים הם הערכה שלי. אפשר לשנות בעריכה.</small></p>' : ''}` : `<p class="dim">עוד אין נושאים. אפשר להוסיף בעריכה.</p>`}
  ${c.materials ? `<p><small>במודל: ${esc(c.materials)}</small></p>` : ''}</div></details>`;
}
function viewCourses() {
  const cur = termNow(), mine = allCourses().filter(c => !c.sample), terms = [...new Set([cur, ...mine.map(termOf)])].sort().reverse(), graded = allCourses().filter(c => c.grade != null), avg = average(graded), miss = graded.filter(c => !c.credits).length;
  return `<section class="hero band row sp"><div><h1>הקורסים שלי</h1><p>${termName(cur)}${avg != null ? `. ממוצע התואר עד עכשיו: ${avg}` : ''}</p>${miss ? `<p><small>${miss === 1 ? 'קורס אחד עם ציון לא נכנס' : `${miss} קורסים עם ציון לא נכנסו`} לממוצע, כי חסרות נקודות זכות.</small></p>` : ''}</div><div class="row"><button class="pri" data-act="course">הוספת קורס</button><button data-act="term">סמסטר חדש</button></div></section>
  <section class="band">${terms.map(t => { const l = mine.filter(c => termOf(c) === t), a = average(l), body = l.map(courseHTML).join('') || '<p>אין עדיין קורסים בסמסטר הזה.</p>', head = `${termName(t)}${a != null ? `, ממוצע ${a}` : ''}`; return t === cur ? (terms.length > 1 ? `<h2 class="termh">${head}</h2>` : '') + body : `<details class="more" id="term-${t}"><summary>${head} (${l.length === 1 ? 'קורס אחד' : l.length + ' קורסים'})</summary>${body}<p><button data-act="useTerm" data-id="${t}">להפוך לסמסטר הנוכחי</button></p></details>`; }).join('')}</section>`;
}

/* ---------- כפתור צף לצמצום קורס פתוח ארוך ---------- */
const fold = document.createElement('button'); fold.id = 'fold'; fold.hidden = true; document.body.append(fold);
let folding = null;
function foldCheck() {
  folding = [...document.querySelectorAll('details.course[open]')].find(d => { const r = d.getBoundingClientRect(); return r.top < -60 && r.bottom > innerHeight * .4; }) || null;
  fold.hidden = !folding || !!document.querySelector('dialog[open]'); const t = folding && 'צמצום ' + folding.querySelector('summary b').textContent; if (t && fold.textContent !== t) fold.textContent = t;
}
fold.onclick = () => { const d = folding; if (!d) return; d.open = false; d.scrollIntoView({ block: 'center' }); d.querySelector('summary').focus({ preventScroll: true }); foldCheck(); };
addEventListener('scroll', foldCheck, { passive: true }); addEventListener('resize', foldCheck); document.addEventListener('toggle', foldCheck, true);

/* ---------- הגדרות וספרייה ---------- */
function settingsHTML() {
  const S = settings(), P = prefs(), h = m => m === 60 ? 'שעה' : `${m / 60} שעות`, row = (a, b) => `<div><dt>${a}</dt><dd>${b}</dd></div>`;
  return `<section class="band"><h2>נתוני האפליקציה</h2><div class="card stack"><dl class="facts">${row('לימוד ביום רגיל', h(S.wd))}${row('בשישי ובשבת', `${h(S.we)} בכל יום`)}${row(`ביום מלא, מ-${heDate(S.examFrom, false)}`, h(S.full))}${row('לומדים בין', `${S.dayStart} ל-${S.dayEnd}`)}${row('תחילת הלמידה', heDate(S.start, false))}${row('סמסטר', termName(termNow()))}</dl>
  <p class="row"><button class="pri" data-act="rebuild">שינוי שעות הלימוד</button><button data-act="term">מעבר לסמסטר אחר</button></p>
  <div class="pick"><label>שאלות בסבב קצר<select id="st-round" data-ch="prefs" data-k="round">${[5, 10, 15, 20].map(n => `<option ${P.round === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label>תצוגה<select id="st-theme" data-ch="prefs" data-k="theme">${[['', 'כמו במכשיר'], ['light', 'בהירה'], ['dark', 'כהה']].map(([v, t]) => `<option value="${v}" ${P.theme === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>${pushHTML()}</div></section>`;
}
// התראות: רק מהאפליקציה המותקנת. ההעדפות משותפות לכל המכשירים, ההפעלה היא לכל מכשיר בנפרד
const PUSH_KINDS = { morning: 'סיכום בוקר, וערב לפני מבחן', task: 'רבע שעה לפני כל משימת לימוד', cal: 'שינויים ביומן ובלו"ז', mail: 'הודעות במייל האוניברסיטה' };
function pushHTML() {
  const st = window.Platform?.push?.state(), W = prefs().push || {}; if (!st || st === 'none') return '';
  const body = st === 'install' ? `<p>התראות מגיעות רק מהאפליקציה המותקנת. ${window.Platform.ios ? 'בספארי: שיתוף, ואז "הוספה למסך הבית".' : 'התקיני אותה מהכפתור שבמסך הזה או מתפריט הדפדפן.'} אחר כך פתחי אותה מהאייקון והפעילי כאן.</p>`
    : st === 'denied' ? `<p>ההתראות חסומות במכשיר הזה. ${window.Platform.ios ? 'פתחי הגדרות, התראות, "הלמידה שלי", ואשרי.' : 'אשרי התראות לאתר בהגדרות הדפדפן.'}</p>`
    : st === 'off' ? '<p class="row"><button class="pri" data-act="pushOn">הפעלת התראות במכשיר הזה</button></p>'
    : `<div class="checks">${Object.entries(PUSH_KINDS).map(([k, t]) => `<label><input type="checkbox" id="pu-${k}" data-ch="push" data-k="${k}" ${W[k] === false ? '' : 'checked'}>${t}</label>`).join('')}</div><p class="dim">בין 22:00 ל-8:00 לא נשלחות התראות.</p><p class="row"><button data-act="pushTest">שליחת התראת ניסיון</button><button data-act="pushOff">כיבוי במכשיר הזה</button></p>`;
  return `<h3>התראות</h3>${body}`;
}
const libFiles = () => D.content.library?.files || [];
const libraryHTML = () => window.Library && libFiles().length ? `<section class="band"><h2>הקבצים שלי</h2><p class="dim">לחיצה על קובץ פותחת אותו. כדי שייפתח גם בלי אינטרנט, מורידים את הקורס למכשיר.</p>${window.Library.html(libFiles(), allCourses(), color)}</section>` : '';
window.Library?.onChange(() => { if (ready && UI.tab === 'print') render(); });

/* ---------- הדפסה ---------- */
function viewPrint() {
  const p = UI.pdf, ck = (k, t) => `<label><input type="checkbox" id="pd-${k}" data-ch="pdf" data-k="${k}" ${p[k] ? 'checked' : ''}>${t}</label>`;
  return `<section class="hero band"><h1>עוד</h1></section>
  ${libraryHTML()}
  <section class="band two"><div class="card stack"><h2>ללמוד על נייר</h2><p>קובץ PDF אחד עם כל מה שמסומן כאן, בגודל A4.</p><div class="checks">${ck('plan', 'הלו"ז כצ\'ק ליסט')}${ck('how', 'איך לומדים בכל סוג משימה')}${ck('q', 'שאלות אמריקאיות ונכון / לא נכון, לפי מבנה המבחן')}${ck('a', 'תשובות עם הסבר וסימוכין, בסוף הקובץ')}${ck('cards', 'שאלות פתוחות')}</div>
  <div class="pick"><label>קורס<select id="pd-course" data-ch="pdf" data-k="course"><option value="">כל הקורסים של הסמסטר</option>${allCourses().map(c => `<option value="${esc(c.id)}" ${p.course === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
  <label>אילו שאלות<select id="pd-only" data-ch="pdf" data-k="only"><option value="">כולן</option><option value="fix" ${p.only ? 'selected' : ''}>רק לחיזוק ולא הצלחתי</option></select></label></div>
  <button class="pri" data-act="pdf" ${UI.busy || !downloads ? 'disabled' : ''}>${UI.busy ? 'מכין את הקובץ' : 'הורדת PDF'}</button>${downloads ? '' : '<p><small>ההורדה לא זמינה בדפדפן הזה.</small></p>'}</div>
  <div class="card stack">${installHTML()}<h2>האפליקציה</h2><p class="row">${window.Platform ? '<button data-act="device">סנכרון והקוד שלי</button><button data-act="update">בדיקת עדכון</button>' : ''}</p>
  <h2>הלו"ז ביומן גוגל</h2><p>הקובץ מכיל את כל משימות הלמידה עם השעות שלהן. שום דבר לא נכנס ליומן עד שאת מייבאת אותו בעצמך.</p><p>במחשב: יומן גוגל, הגדרות, ייבוא וייצוא, בחירת הקובץ. כדאי לייבא ליומן חדש בשם "למידה", כדי שיהיה קל להחליף אותו אם הלו"ז משתנה.</p><button data-act="ics" ${downloads ? '' : 'disabled'}>הורדת קובץ ליומן</button></div></section>${settingsHTML()}${allCourses().some(c => c.sample) ? `<section class="band samples"><h2>איך לומדים יעיל</h2><p class="dim">קורס לדוגמה על שיטות למידה.</p>${allCourses().filter(c => c.sample).map(courseHTML).join('')}</section>` : ''}`;
}
async function save(filename, data) {
  try { await downloads.save({ filename, data }); toast('הקובץ מוכן.'); }
  catch (e) { if (e?.code !== 'declined') toast(e?.code === 'host_unavailable' ? 'האפליקציה הזו לא שומרת קבצים. פתחי את האתר בדפדפן.' : 'ההורדה לא הצליחה. נסי שוב.'); }
}
async function makePdf() {
  const p = UI.pdf, P = new window.PdfDoc('הלמידה שלי'), cs = allCourses().filter(c => p.course ? c.id === p.course : active(c));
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
    const all = (p.only ? questions(c.id) : examQs(c.id)).filter(q => ok(c, q)), qs = all.filter(q => q.type !== 'card'), cards = all.filter(q => q.type === 'card');
    if (p.q && qs.length) {
      await P.brk(); await H1(`שאלות: ${c.name}`); if (c.sample) await P.text('תוכן לדוגמה, לא מהקורסים שלך', { color: '#7a5200' });
      let n = 0; for (const q of qs) { n++; await P.text(`${n}. ${q.q}`, { size: 31, weight: 700, gap: 6, keep: 160 }); for (const o of q.type === 'tf' ? ['נכון', 'לא נכון'] : q.options) await P.box(o, { indent: 36, gap: 2 }); P.y += 22; }
      key.push([c, qs]);
    }
    if (p.cards && cards.length) { await P.brk(); await H1(`שאלות פתוחות: ${c.name}`); for (const q of cards) { await P.text(q.q, { size: 31, weight: 700, gap: 2, keep: 100 }); await P.text(q.answer, { gap: 2 }); if (q.why) await P.text(q.why, { size: 27 }); await P.text('סימוכין: ' + srcText(q), { size: 24, color: '#5d4d68' }); await P.rule(); } }
  }
  if (p.a) for (const [c, qs] of key) { await P.brk(); await H1(`תשובות: ${c.name}`); let n = 0; for (const q of qs) { n++; await P.text(`${n}. ${q.type === 'tf' ? (q.answer ? 'נכון' : 'לא נכון') : q.options[q.answer]}`, { weight: 700, gap: 2, keep: 90 }); if (q.why) await P.text(q.why, { size: 27, gap: 2 }); await P.text('סימוכין: ' + srcText(q), { size: 24, color: '#5d4d68', gap: 18 }); } }
  return P.save();
}
const srcText = q => { const s = q.src || {}; return `\u2068${s.doc || ''}\u2069${s.page ? `, עמ׳ \u2066${s.page}\u2069` : ''}${s.note ? `. ${s.note}` : ''}`; };
function makeIcs() {
  const z = (d, m) => { const x = E.toDate(d); x.setMinutes(m); return x.toISOString().replace(/[-:]|\.\d+/g, ''); }, q = s => String(s).replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n'), now = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//study//HE', ...taskList().filter(t => t.start && !t.done).flatMap(t => ['BEGIN:VEVENT', `UID:${t.id}@study`, `DTSTAMP:${now}`, `DTSTART:${z(t.d, E.mins(t.start))}`, `DTEND:${z(t.d, E.mins(t.start) + t.mins)}`, `SUMMARY:${q('📚 ' + (D.courses[t.course]?.name || 'למידה') + ': ' + taskTitle(t))}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
}

/* ---------- חלונות עריכה ---------- */
const termOpts = v => YEARS.flatMap((_, y) => SEMS.map((_, s) => `${y + 1}-${s + 1}`)).map(t => `<option value="${t}" ${t === v ? 'selected' : ''}>${termName(t)}</option>`).join('');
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
    const c = D.courses[o.id] || { name: '', load: 3, term: termNow() };
    h = `<h2 id="dlgT">${o.id ? 'עריכת קורס' : 'קורס חדש'}</h2>${F('name', 'שם הקורס', 'text', c.name, 'required')}<div class="f2">${F('exam', 'תאריך המבחן', 'date', c.exam || '')}${F('time', 'שעה', 'time', c.time || '')}</div>${F('format', 'מבנה המבחן <small>(אמריקאי, פתוח, חומר עזר)</small>', 'text', c.format || '')}
    <label>סמסטר<select id="f-term" name="term">${termOpts(termOf(c))}</select></label><div class="f2">${F('grade', 'ציון סופי', 'number', c.grade ?? '', 'min="0" max="100" step="0.1"')}${F('credits', 'נקודות זכות', 'number', c.credits ?? '', 'min="0" max="30" step="0.5"')}</div>
    <label>כמה הקורס כבד לך <small>(משפיע על חלוקת השעות)</small><select id="f-load" name="load">${['קל מאוד', 'קל', 'בינוני', 'כבד', 'כבד מאוד'].map((t, i) => `<option value="${i + 1}" ${c.load === i + 1 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>נושאים <small>שורה לכל נושא. אפשר להוסיף גודל וקושי מ-1 עד 5, למשל: שם הנושא | 4 | 3</small><textarea id="f-topics" name="topics" rows="6">${esc((c.topics || []).map(t => `${t.name} | ${t.size || 3} | ${t.hard || 3}`).join('\n'))}</textarea></label>${end(o.id && !questions(o.id).length && 'מחיקה')}`;
  } else if (o.type === 'term') {
    const [y, s] = termNow().split('-').map(Number), next = s < 2 ? `${y}-2` : y < YEARS.length ? `${y + 1}-1` : termNow();
    h = `<h2 id="dlgT">מעבר לסמסטר</h2><p>מסך הבית, הלו"ז והתרגול יעברו לסמסטר שתבחרי. שום דבר לא נמחק: הקורסים, הציונים והסימונים הקודמים נשארים בלשונית הקורסים, ומבחן שעוד לא היה ממשיך להופיע.</p><label>סמסטר<select id="f-term" name="term">${termOpts(next)}</select></label>${end()}`;
  } else if (o.type === 'dayhours') {
    const d = o.d < S.start ? S.start : o.d;
    h = `<h2 id="dlgT">שעות ליום מסוים</h2><p>כמה שעות ללמוד לכל היותר ביום הזה. שדה ריק מחזיר את היום לשעות הרגילות. שאר הלו"ז מסתדר מחדש, ומה שסיימת או ערכת נשאר.</p><div class="f2">${F('d', 'תאריך', 'date', d, 'required')}${F('h', 'שעות', 'number', S.days?.[d] !== undefined ? S.days[d] / 60 : '', 'min="0" max="12" step="0.5"')}</div>${end()}`;
  } else if (o.type === 'rebuild') {
    h = `<h2 id="dlgT">בנייה מחדש של הלו"ז</h2><p>משימות שסיימת ומשימות שערכת נשארות. כל השאר מתוכנן מחדש סביב היומן והאילוצים, ואפשר לבטל מיד אחר כך.</p><div class="f2">${F('start', 'מתחילים ב', 'date', S.start, 'required')}${F('examFrom', 'ימים מלאים מ', 'date', S.examFrom, 'required')}${F('wd', 'שעות ביום רגיל', 'number', S.wd / 60, 'min="0" max="12" step="0.5" required')}${F('we', 'שעות בשישי ובשבת', 'number', S.we / 60, 'min="0" max="12" step="0.5" required')}${F('full', 'שעות ביום מלא', 'number', S.full / 60, 'min="0" max="12" step="0.5" required')}<span></span>${F('dayStart', 'לא לפני', 'time', S.dayStart, 'required')}${F('dayEnd', 'לא אחרי', 'time', S.dayEnd, 'required')}</div>${end()}`;
  } else {
    h = `<h2 id="dlgT">יש לי אילוץ</h2><p>זמן שלא נוח לך ללמוד בו. הלו"ז יסמן התנגשויות, ובבנייה מחדש ידלג עליו.</p>${F('t', 'מה זה', 'text', '', 'required')}${F('d', 'תאריך', 'date', o.d || today(), 'required')}<div class="f2">${F('s', 'משעה', 'time', '16:00', 'required')}${F('e', 'עד שעה', 'time', '20:00', 'required')}</div>${end()}`;
  }
  el.innerHTML = `<form method="dialog">${h}</form>`;
  if (vals) for (const [k, v] of Object.entries(vals)) { const f = el.querySelector(`[name="${k}"]`); if (f) f.value = v; }
  if (!el.open) el.showModal();
}
function useTerm(id) {
  const old = D.meta.term || null, k = setKey(id), fresh = !D.meta[k] && id !== FIRST; if (id === termNow()) return;
  put('meta', 'term', { id }); if (fresh) put('meta', k, { ...settings(), start: today(), examFrom: E.addDays(today(), 90) }); UI.week = null; UI.filter = '';
  toast(`עברת ל${termName(id)}.${fresh ? ' אחרי שיהיו קורסים ותאריכים, בני את הלו"ז מחדש.' : ''}`, () => { put('meta', 'term', old); if (fresh) put('meta', k, null); });
}
// בנייה מחדש עם הגדרות חדשות. ביטול מחזיר גם את ההגדרות וגם את המשימות
function replanAll(s) {
  const key = setKey(), prevS = D.meta[key], prev = { ...D.tasks }, T = today();
  const n = new Date(), r = E.adapt({ settings: { ...s, classes: classNames() }, courses: courseList().filter(c => c.exam && !c.sample), tasks: Object.values(prev), busy: events(), skips: D.meta.skips?.items || [], now: { d: T, m: n.getHours() * 60 + n.getMinutes() }, force: true }) || { put: [], del: [] };
  put('meta', key, s); for (const id of r.del) put('tasks', id, null);
  for (const t of r.put) put('tasks', t.id, t);
  toast('הלו"ז נבנה מחדש.', () => { put('meta', key, prevS || null); for (const id of Object.keys(D.tasks)) if (!prev[id]) put('tasks', id, null); for (const [id, t] of Object.entries(prev)) if (D.tasks[id] !== t) put('tasks', id, t); });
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
    const topics = v.topics.split('\n').map(l => l.split('|').map(x => x.trim())).filter(l => l[0]).map(([name, s, h], i) => { const e = (old?.topics || []).find(t => t.name === name); const lim = x => Math.min(5, Math.max(1, +x || 3)); const x = { ...(e || {}), id: e?.id || 't-' + uid() + i, name, size: lim(s), hard: lim(h) }; if (e && (e.size !== x.size || e.hard !== x.hard)) delete x.w; return x; });
    const base = { ...(old || {}) }; if (old && old.load !== +v.load) delete base.share; // מה ששונה ביד גובר על הכוונון
    const used = Object.values(D.courses).map(c => c.color), free = COLORS.findIndex((_, i) => !used.includes(i));
    put('courses', id, { ...(old ? base : { id, color: Math.max(0, free) }), name: v.name.trim(), exam: v.exam || null, time: v.time || null, end: old?.time === v.time ? old?.end || null : null, format: v.format, load: +v.load, topics, term: v.term, grade: v.grade === '' ? null : +v.grade, credits: v.credits === '' ? null : +v.credits });
    toast('נשמר. כדי שהלו"ז יתעדכן, בחרי "בנייה מחדש" בלשונית הלו"ז.');
  } else if (o.type === 'term') {
    useTerm(v.term);
  } else if (o.type === 'dayhours') {
    const days = { ...(settings().days || {}) }; if (v.h === '') delete days[v.d]; else days[v.d] = v.h * 60;
    UI.week = weekStart(v.d); replanAll({ ...(D.meta[setKey()] || {}), days });
  } else if (o.type === 'rebuild') {
    const s = { ...(D.meta[setKey()] || {}), start: v.start, examFrom: v.examFrom, wd: v.wd * 60, we: v.we * 60, full: v.full * 60, dayStart: v.dayStart, dayEnd: v.dayEnd };
    if (E.mins(v.dayEnd) - E.mins(v.dayStart) < 60) return toast('צריך לפחות שעה בין "לא לפני" ל"לא אחרי".');
    replanAll(s);
  } else {
    if (v.e <= v.s) return toast('שעת הסיום צריכה להיות אחרי ההתחלה.');
    const id = 'l-' + uid(); put('limits', id, { id, d: v.d, s: v.s, e: v.e, t: v.t }); UI.week = weekStart(v.d); toast('האילוץ נוסף, והלו"ז יסתדר סביבו.', () => { put('limits', id, null); adaptSoon(); }); adaptSoon();
  }
  closeDlg(); render();
});

/* ---------- יומן גוגל: קריאה בלבד ---------- */
let adaptT; const adaptSoon = () => { clearTimeout(adaptT); adaptT = setTimeout(() => window.Platform?.adapt?.(), 2500); }; // השרת מתאים את הלו"ז, והשינוי חוזר בסנכרון

let calAt = 0; // הקריאה האחרונה בפתיחה הזאת
document.addEventListener('visibilitychange', () => { if (!document.hidden && ready && mcp && Date.now() - calAt > 36e5) readCalendar(true); });
async function readCalendar(quiet) {
  if (!mcp || UI.busy) return quiet || toast('היומן עוד לא מחובר לאפליקציה.');
  UI.busy = true; if (!quiet) render();
  try {
    const S = settings(), last = courseList().filter(c => c.exam).map(c => c.exam).sort().pop() || E.addDays(S.start, 60), out = []; let page;
    do {
      const r = await mcp.callTool(CAL_SERVER, 'list_events', { calendarId: CAL_ID, startTime: (S.start < today() ? S.start : today()) + 'T00:00:00', endTime: E.addDays(last, 2) + 'T00:00:00', orderBy: 'startTime', pageSize: 250, ...(page ? { pageToken: page } : {}) });
      const p = typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload; if (!Array.isArray(p?.events)) throw { code: 'shape' };
      for (const e of p.events) { const s = e.start?.dateTime, z = e.end?.dateTime; if (!s || !z || e.status === 'cancelled') continue; const same = s.slice(0, 10) === z.slice(0, 10); out.push({ d: s.slice(0, 10), s: s.slice(11, 16), e: same ? z.slice(11, 16) : '23:59', t: String(e.summary || 'אירוע').replace(/[\u200e\u200f]/g, '').trim() }); }
      page = p.nextPageToken;
    } while (page);
    if (!out.length) throw { code: 'empty' };
    calAt = Date.now(); adaptSoon();
    const changed = JSON.stringify(out) !== JSON.stringify(D.meta.calendar?.events);
    if (changed || !quiet) put('meta', 'calendar', { events: out, at: Date.now() });
    const n = taskList().filter(t => t.d >= today() && clash(t)).length;
    if (!quiet || (changed && n)) toast(n ? `היומן נקרא. ${n === 1 ? 'משימה אחת מתנגשת' : n + ' משימות מתנגשות'} איתו, ומסומנות באדום.` : 'היומן נקרא. אין התנגשויות.');
  } catch (e) {
    if (!quiet) toast({ offline: 'אין אינטרנט כרגע. הלו"ז ממשיך לעבוד עם היומן מהקריאה האחרונה.', server_not_connected: 'היומן עוד לא מחובר לאפליקציה.', auth: 'המכשיר נותק מהסנכרון. נתקי אותו במסך "עוד" ופתחי שוב עם הקוד.', empty: 'היומן חזר ריק, אז לא שיניתי כלום.' }[e?.code] || 'לא הצלחתי לקרוא את היומן. הלו"ז לא השתנה.');
  }
  UI.busy = false; render();
}

/* ---------- פעולות ---------- */
const ACT = {
  tab: el => { if (el.dataset.t === 'practice' && UI.tab === 'practice' && !UI.R) UI.pool = null; go(el.dataset.t); }, goto: el => { UI.week = weekStart(el.dataset.d); UI.filter = ''; go('plan'); document.getElementById('d-' + el.dataset.d)?.scrollIntoView({ block: 'center' }); },
  done: el => { const t = D.tasks[el.dataset.id]; put('tasks', t.id, { ...t, done: el.checked, topics: el.checked ? topicsOf(t) : [] }); render(); },
  edit: el => dialog({ type: 'task', id: el.dataset.id }), add: el => dialog({ type: 'task', d: el.dataset.d }),
  later: el => { const t = D.tasks[el.dataset.id], d = E.addDays(t.d < today() ? today() : t.d, 1); put('tasks', t.id, { ...t, d, auto: false }); toast(`עבר ל${heDate(d)}.`, () => put('tasks', t.id, t)); render(); },
  week: el => { UI.week = E.addDays(UI.week || weekStart(today() < settings().start ? settings().start : today()), +el.dataset.n); render(); },
  rebuild: () => dialog({ type: 'rebuild' }), dayhours: el => dialog({ type: 'dayhours', d: el.dataset.d }), limit: () => dialog({ type: 'limit' }), course: el => dialog({ type: 'course', id: el.dataset.id }), close: closeDlg, cal: () => readCalendar(),
  unlimit: el => { const l = D.limits[el.dataset.id]; put('limits', l.id, null); toast('האילוץ הוסר.', () => put('limits', l.id, l)); render(); },
  adopt: el => { const c = D.courses[el.dataset.id], e = D.meta.calendar.events.find(e => e.t === c.cal); put('courses', c.id, { ...c, exam: e.d, time: e.s, end: e.e }); toast('התאריך עודכן. כדאי לבנות את הלו"ז מחדש.', () => put('courses', c.id, c)); render(); },
  del: () => { const o = openDlg, coll = o.type === 'task' ? 'tasks' : 'courses', old = D[coll][o.id]; put(coll, o.id, null); const sk = D.meta.skips; if (old?.auto && old.start) put('meta', 'skips', { items: [...(sk?.items || []), { d: old.d, start: old.start, mins: old.mins }].slice(-60) }); closeDlg(); toast('נמחק מהאתר.', () => { put(coll, o.id, old); if (old?.auto) put('meta', 'skips', sk || null); }); render(); },
  pushOn: async () => { try { await window.Platform.push.on(); toast('ההתראות פעילות במכשיר הזה.'); } catch (e) { if (!e?.code) console.error(e); toast(e?.code === 'denied' ? 'בלי האישור של המכשיר אי אפשר לשלוח התראות.' : 'ההפעלה לא הצליחה. בדקי שיש אינטרנט ונסי שוב.'); } render(); },
  pushOff: async () => { try { await window.Platform.push.off(); toast('ההתראות כבויות במכשיר הזה.'); } catch { toast('הכיבוי לא הצליח. בדקי שיש אינטרנט ונסי שוב.'); } render(); },
  pushTest: async () => { toast('שולח.'); try { await window.Platform.push.test(); toast('ההתראה נשלחה. היא אמורה להופיע תוך כמה שניות.'); } catch { toast('השליחה לא הצליחה. כבי והפעילי שוב את ההתראות.'); } },
  libOpen: el => window.Library.open(libFiles().find(f => f.id === el.dataset.id), toast), libGet: el => window.Library.get(libFiles(), el.dataset.id, toast), libStop: () => window.Library.stop(), libDrop: el => window.Library.drop(libFiles(), el.dataset.id),
  mailSeen: () => { const m = D.meta.mail; put('meta', 'mail', { ...m, seen: Math.max(...m.items.map(x => x.at)) }); toast('סומן.', () => put('meta', 'mail', m)); render(); },
  seen: () => { const c = D.meta.changes; put('meta', 'changes', { ...c, seen: Date.now() }); toast('סומן.', () => put('meta', 'changes', c)); render(); }, start: () => startRound(UI.P), quick: () => startRound({ n: prefs().round }), ten: el => startRound({ course: el.dataset.id, n: prefs().round }), only: el => { UI.filter = el.dataset.id; UI.week = weekStart(taskList().find(t => t.course === el.dataset.id && t.d >= today())?.d || today()); go('plan'); },
  term: () => dialog({ type: 'term' }), useTerm: el => { useTerm(el.dataset.id); render(); }, device: () => window.Platform.device(), update: async () => toast(await window.Platform.check() ? 'יש גרסה חדשה. אפשר לרענן מהכפתור למעלה.' : navigator.onLine ? 'זו הגרסה האחרונה.' : 'אין אינטרנט, אז אי אפשר לבדוק כרגע.'),
  fix: () => startRound({ status: 'fix', n: 0 }),
  pool: el => { UI.R = null; UI.pool = el.dataset.k; if (UI.tab === 'practice') render(); else go('practice'); }, poolX: () => { UI.pool = null; render(); scrollTo(0, 0); },
  poolGo: el => startRound({ status: UI.pool, course: el.dataset.id, topic: el.dataset.t === '' ? '-' : el.dataset.t, n: 0 }), poolOne: el => { UI.R = { q: [{ c: el.dataset.id, id: el.dataset.q }], i: 0, total: 1, pick: null, open: false, log: {} }; render(); scrollTo(0, 0); },
  poolReset: el => { // סימון ריק עם תאריך חדש, ולא מחיקה: כך האיפוס מגיע גם למכשירים האחרים
    const cid = el.dataset.id, t = el.dataset.t, m = D.marks[cid], now = Date.now(), l = questions(cid).filter(q => poolHas(UI.pool, markOf(cid, q.id)) && (t === undefined || (t ? q.topic === t : !topicName(cid, q.topic)))), old = l.map(q => [q.id, m.m[q.id]]);
    put('marks', cid, { ...m, m: { ...m.m, ...Object.fromEntries(l.map(q => [q.id, { s: null, t: now, n: 0 }])) } }); render();
    toast(l.length === 1 ? 'שאלה אחת אופסה.' : `${l.length} שאלות אופסו.`, () => { const cur = D.marks[cid], at = Date.now(); put('marks', cid, { ...cur, m: { ...cur.m, ...Object.fromEntries(old.map(([id, x]) => [id, { ...x, t: at }])) } }); });
  },
  extra: el => { const c = el.dataset.id, ok = inExam(c), q = shuffle(questions(c).filter(q => !ok(q)).map(q => ({ c, id: q.id }))).slice(0, prefs().round); UI.R = { q, i: 0, total: q.length, pick: null, open: false, log: {} }; go('practice'); },
  mock: el => startMock(el.dataset.id), mockPick: el => { const R = UI.R, id = R.q[R.i].id; R.picks[id] = +el.dataset.i; render(); }, mockGo: el => { UI.R.i += +el.dataset.n; render(); scrollTo(0, 0); $('#qh')?.focus({ preventScroll: true }); },
  mockEnd: () => { const R = UI.R, miss = R.q.length - Object.keys(R.picks).length; if (miss && !R.sure) { R.sure = true; return toast(`${miss === 1 ? 'שאלה אחת' : miss + ' שאלות'} עוד בלי תשובה. לחיצה נוספת מסיימת בכל זאת.`); } endMock(R); },
  mockFix: () => { const R = UI.R; UI.R = { q: R.bad.slice(), i: 0, total: R.bad.length, pick: null, open: false, log: {} }; render(); scrollTo(0, 0); },
  src: el => { const f = libFiles().find(f => f.id === el.dataset.id); if (f) window.Library.open(f, toast, +el.dataset.p); }, drill: el => { startRound({ course: el.dataset.id, n: prefs().round }); },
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
addEventListener('contextmenu', ev => { if (ev.target.closest('button,summary,nav,#top,a') && matchMedia('(pointer:coarse)').matches) ev.preventDefault(); }); // לחיצה ארוכה: בלי תפריט של דפדפן
document.addEventListener('click', ev => { const el = ev.target.closest('[data-act]'); if (el && !el.disabled) ACT[el.dataset.act]?.(el); });
document.addEventListener('change', ev => {
  const el = ev.target, k = el.dataset.k; if (!el.dataset.ch) return;
  if (el.dataset.ch === 'push') put('meta', 'prefs', { ...prefs(), push: { ...(prefs().push || {}), [k]: el.checked } });
  if (el.dataset.ch === 'prefs') put('meta', 'prefs', { ...prefs(), [k]: k === 'round' ? +el.value : el.value });
  if (el.dataset.ch === 'filter') UI.filter = el.value; if (el.dataset.ch === 'P') { UI.P[k] = el.value; if (k === 'course') UI.P.topic = ''; } if (el.dataset.ch === 'pdf') UI.pdf[k] = el.type === 'checkbox' ? el.checked : el.value;
  render();
});

/* ---------- ציור ---------- */
function render() {
  if (!ready) return;
  const th = prefs().theme; if (th) document.documentElement.dataset.theme = th; else delete document.documentElement.dataset.theme;
  replan();
  const id = document.activeElement?.id, open = [...document.querySelectorAll('#view details[open]')].map(d => d.id);
  $('#view').innerHTML = { today: viewToday, plan: viewPlan, practice: viewPractice, courses: viewCourses, print: viewPrint }[UI.tab]();
  for (const x of open) { const d = document.getElementById(x); if (d) d.open = true; }
  document.querySelectorAll('#nav button').forEach(a => a.dataset.t === UI.tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  document.querySelectorAll('.shot').forEach(el => window.Library?.shot(libFiles().find(f => f.id === el.dataset.id), +el.dataset.p, el.dataset.box ? el.dataset.box.split(',').map(Number) : null, el));
  if (id && !$('#dlg').open) document.getElementById(id)?.focus({ preventScroll: true });
}
function go(t) { if (location.hash !== '#' + t) location.hash = t; UI.tab = t; render(); scrollTo(0, 0); }
addEventListener('platform-change', async () => { canInstall = await desktop?.install?.state() === 'available'; render(); });
addEventListener('hashchange', () => { const t = location.hash.slice(1); if (VIEWS.includes(t) && t !== UI.tab) { UI.tab = t; render(); scrollTo(0, 0); } });

/* ---------- התחלה ---------- */
let raf; const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };
async function start(saved) {
  try { const k = JSON.parse(sessionStorage.getItem('ui') || 'null'); if (k) Object.assign(UI, k); } catch { /* אין מצב קודם */ }
  addEventListener('pagehide', () => { try { sessionStorage.setItem('ui', JSON.stringify({ week: UI.week, filter: UI.filter, R: UI.R, pool: UI.pool })); } catch { /* לא נורא */ } });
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
    if (got.size === colls.length) { if (!ready) { ready = true; window.Library?.refresh(); clearTimeout(slow); note(''); render(); if (saved?.dlg) dialog(saved.dlg, saved.vals); cal.then(() => { if (mcp) readCalendar(true); }); } else soon(); }
  }, () => { clearTimeout(slow); note('החיבור לנתונים נותק. רענני את הדף כדי להמשיך.'); });
}
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
