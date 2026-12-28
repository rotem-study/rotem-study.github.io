// שאלות ומבני מבחן -> החומר המוצפן. מקור של שאלה מקבל את מזהה הקובץ בספרייה (f), עמוד (p) וחלק מהעמוד (box).
// node tools/questions.mjs <תיקיית שאלות> <library.json> private/content.json stats physio intro
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [dir, libFile, contentFile, ...courses] = process.argv.slice(2), read = f => JSON.parse(readFileSync(f, 'utf8'));
const content = read(contentFile), files = content.docs['content/library'].files, paths = read(libFile).courses.flatMap(c => c.files.map(f => f.path));
if (paths.length !== files.length) throw new Error('הספרייה בחומר לא תואמת ל-library.json');
const byPath = new Map(paths.map((p, i) => [p, files[i]]));
for (const c of courses) {
  const at = `content/${c}-1`, old = content.docs[at]?.items || [], { items } = read(join(dir, c + '.json')), ids = new Set(items.map(q => q.id));
  const lost = old.filter(q => !ids.has(q.id)); if (lost.length || ids.size !== items.length) throw new Error(`${c}: מזהים שנעלמו או כפולים: ${lost.map(q => q.id)}`);
  let n = 0;
  for (const q of items) {
    const { file, url, ...s } = q.src || {}; q.src = s; if (!file) continue;
    const f = byPath.get(file); if (!f || !(s.p >= 1 && s.p <= f.p)) throw new Error(`${q.id}: ${file} עמ׳ ${s.p}`); s.f = f.id; n++;
  }
  content.docs[at] = { ...(content.docs[at] || {}), course: c, items }; console.log(c, items.length, 'questions,', n, 'with a page');
}
content.docs['content/formats'] = { formats: read(join(dir, 'formats.json')) };
writeFileSync(contentFile, JSON.stringify(content));
