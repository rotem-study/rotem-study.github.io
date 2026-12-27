// מצפין את החומר: node tools/pack.mjs private/content.json private/key.txt
// private/ לא נכנס לגיט. content.json = {"docs": {"courses/math": {...}, "content/math-1": {...}}}
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { webcrypto as c } from 'node:crypto';
const [src, keyFile] = process.argv.slice(2);
if (!existsSync(keyFile)) writeFileSync(keyFile, Buffer.from(c.getRandomValues(new Uint8Array(32))).toString('base64url'), { mode: 0o600 });
const key = await c.subtle.importKey('raw', Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64url'), 'AES-GCM', false, ['encrypt']);
const iv = c.getRandomValues(new Uint8Array(12)), { docs } = JSON.parse(readFileSync(src, 'utf8'));
const data = await c.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify({ docs })));
writeFileSync(new URL('../site/data/content.enc', import.meta.url), JSON.stringify({ at: Date.now(), iv: Buffer.from(iv).toString('base64url'), data: Buffer.from(data).toString('base64url') }));
console.log(`${Object.keys(docs).length} docs`);
