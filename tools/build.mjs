// site/ -> dist/ : מעתיק, ומכניס ל-service worker רשימת קבצים וגרסה לפי התוכן
import { cpSync, rmSync, readdirSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
const root = new URL('..', import.meta.url).pathname, out = join(root, 'dist');
rmSync(out, { recursive: true, force: true }); cpSync(join(root, 'site'), out, { recursive: true });
if (!existsSync(join(out, 'data/content.enc'))) throw new Error('missing site/data/content.enc');
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(out).filter(f => !f.endsWith('sw.js') && !f.endsWith('.txt') && !f.includes('/LICENSE')).sort(), h = createHash('sha256');
for (const f of [...files, join(out, 'sw.js')]) h.update(readFileSync(f));
const sw = join(out, 'sw.js'), list = files.map(f => relative(out, f).replaceAll('\\', '/'));
writeFileSync(sw, readFileSync(sw, 'utf8').replace("VERSION = 'dev', FILES = []", `VERSION = '${h.digest('hex').slice(0, 12)}', FILES = ${JSON.stringify(list)}`));
writeFileSync(join(out, '.nojekyll'), ''); console.log(`dist: ${files.length} files`);
