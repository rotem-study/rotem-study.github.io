// שאלות ומבני מבחן -> החומר המוצפן. מקור של שאלה מקבל את מזהה הקובץ בספרייה (f), עמוד (p) וחלק מהעמוד (box).
// node tools/questions.mjs <תיקיית שאלות> <library.json> private/content.json stats physio intro
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
const [dir, libFile, contentFile, ...courses] = process.argv.slice(2), read = f => JSON.parse(readFileSync(f, 'utf8'));
const content = read(contentFile), files = content.docs['content/library'].files, paths = read(libFile).courses.flatMap(c => c.files.map(f => f.path));
if (paths.length !== files.length) throw new Error('הספרייה בחומר לא תואמת ל-library.json');
// box נמדד על העמוד המלא (MediaBox), והאפליקציה מציגה את העמוד החתוך (CropBox)
function crop(file, p, b) {
  const t = execFileSync('pdfinfo', ['-box', '-f', p, '-l', p, join(dirname(libFile), file)], { encoding: 'latin1' }), get = k => new RegExp(`${k}:\\s+([-\\d. ]+)`).exec(t)[1].trim().split(/\s+/).map(Number);
  if (+/ rot:\s+(\d+)/.exec(t)[1]) throw new Error(`${file} עמ׳ ${p}: עמוד מסובב`);
  const [mx, my, mX, mY] = get('MediaBox'), [cx, cy, cX, cY] = get('CropBox'), W = mX - mx, H = mY - my, lim = v => Math.min(1, Math.max(0, v));
  const x = lim((mx + b[0] * W - cx) / (cX - cx)), X = lim((mx + (b[0] + b[2]) * W - cx) / (cX - cx)), y = lim((cY - (mY - b[1] * H)) / (cY - cy)), Y = lim((cY - (mY - (b[1] + b[3]) * H)) / (cY - cy));
  return [x, y, X - x, Y - y].map(v => Math.round(v * 1e4) / 1e4);
}
const byPath = new Map(paths.flatMap((p, i) => [[p, files[i]], ...(files[i].orig ? [[join(dirname(p), 'pdf', basename(p).replace(/\.\w+$/, '.pdf')), files[i]]] : [])]));
for (const c of courses) {
  const at = `content/${c}-1`, old = content.docs[at]?.items || [], { items } = read(join(dir, c + '.json')), ids = new Set(items.map(q => q.id));
  const lost = old.filter(q => !ids.has(q.id)); if (lost.length || ids.size !== items.length) throw new Error(`${c}: מזהים שנעלמו או כפולים: ${lost.map(q => q.id)}`);
  let n = 0;
  for (const q of items) {
    const { file, url, ...s } = q.src || {}; q.src = s; if (!file) continue;
    const f = byPath.get(file); if (!f || !(s.p >= 1 && s.p <= f.p)) throw new Error(`${q.id}: ${file} עמ׳ ${s.p}`); s.f = f.id; n++; if (s.box) s.box = crop(file, s.p, s.box);
  }
  content.docs[at] = { ...(content.docs[at] || {}), course: c, items }; console.log(c, items.length, 'questions,', n, 'with a page');
}
content.docs['content/formats'] = { formats: read(join(dir, 'formats.json')) };
writeFileSync(contentFile, JSON.stringify(content));
