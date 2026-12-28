// חומרי הקורסים -> קבצים מוצפנים בלי שמות, ורשימה שנכנסת לחומר המוצפן (content/library).
// node tools/library.mjs <תיקיית חומרים עם library.json> private/key.txt private/content.json <תיקיית פלט> [תיקיית המרות ל-PDF]
// _app בתוך תיקיית החומרים: עותק מוקטן של קובץ כבד (אותם עמודים, אותו גודל עמוד), נכנס במקום המקור.
import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
const [src, keyFile, contentFile, out, conv] = process.argv.slice(2), text = readFileSync(keyFile, 'utf8').trim(), key = Buffer.from(text, 'base64url');
const COURSE = { statistics: 'stats', 'intro-psychology': 'intro', accounting: 'acc', physiological: 'physio', 'org-behavior': 'org' };
const lib = JSON.parse(readFileSync(join(src, 'library.json'), 'utf8')), content = JSON.parse(readFileSync(contentFile, 'utf8')), files = [], keep = new Set();
const twin = p => join(dirname(p), 'pdf', basename(p).replace(/\.\w+$/, '.pdf'));
mkdirSync(out, { recursive: true }); let odd = 0;
function lock(bytes) { // השם נגזר מהתוכן ומהמפתח: קובץ שלא השתנה לא מוצפן ולא נשלח שוב
  const id = createHmac('sha256', key).update(bytes).digest('hex').slice(0, 24), to = join(out, id); keep.add(id);
  if (!existsSync(to)) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); writeFileSync(to, Buffer.concat([iv, c.update(bytes), c.final(), c.getAuthTag()])); }
  return id;
}
for (const c of lib.courses) for (const f of c.files) {
  const small = join(src, '_app', f.path), bytes = readFileSync(existsSync(small) ? small : join(src, f.path)), e = { c: COURSE[c.id] || c.id, g: f.group, o: f.order, t: f.title };
  if (f.type === 'pdf') Object.assign(e, { id: lock(bytes), n: bytes.length, p: f.pages });
  else { // המרה שיושבת ליד המקור (pdf/<שם>.pdf) קודמת: זה מה שהשאלות מצטטות
    const own = join(src, twin(f.path)), made = join(conv, `${odd++}.pdf`), pdf = readFileSync(existsSync(own) ? own : made); if (f.pages) e.p = f.pages; Object.assign(e, { id: lock(pdf), n: pdf.length + bytes.length, orig: lock(bytes), x: f.type }); }
  if (!content.docs['courses/' + e.c]) throw new Error('no course ' + e.c);
  files.push(e);
}
for (const f of readdirSync(out)) if (/^[0-9a-f]{24}$/.test(f) && !keep.has(f)) rmSync(join(out, f));
content.docs['content/library'] = { files }; writeFileSync(contentFile, JSON.stringify(content));
console.log(files.length, 'files,', keep.size, 'blobs');
