// מיזוג שתי גרסאות של אותו מסמך. rec = {v: ערך או null אם נמחק, t: זמן השינוי}
// סימוני שאלות מתמזגים שאלה אחר שאלה, כך שתרגול בלי אינטרנט בשני מכשירים לא מוחק סימונים. בכל השאר השינוי המאוחר קובע.
function mergeRec(path, a, b) {
  if (!a) return b;
  if (!b) return a;
  if (path.indexOf('marks/') === 0 && a.v && b.v) {
    var m = {}, am = a.v.m || {}, bm = b.v.m || {}, k;
    for (k in am) m[k] = am[k];
    for (k in bm) if (!m[k] || bm[k].t > m[k].t) m[k] = bm[k];
    return { v: { m: m }, t: Math.max(a.t, b.t) };
  }
  return b.t > a.t ? b : a;
}
if (typeof module !== 'undefined') module.exports = mergeRec;
