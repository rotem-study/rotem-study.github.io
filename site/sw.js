// VERSION ו-FILES מוחלפים בזמן הבנייה (tools/build.mjs)
const VERSION = 'dev', FILES = [];
self.addEventListener('install', e => e.waitUntil(caches.open('app-' + VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('message', e => { if (e.data === 'go') self.skipWaiting(); }); // הדף מחליט מתי לעבור לגרסה החדשה
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('app-') && k !== 'app-' + VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/library/')) return; // הספרייה מנוהלת בדף ונשמרת בנפרד
  const get = async () => {
    const c = await caches.open('app-' + VERSION);
    if (u.pathname.endsWith('/data/content.enc')) { // חומר: קודם רשת, ואם אין אז מהמכשיר
      try { const r = await fetch(e.request, { cache: 'no-cache' }); if (r.ok) { await c.put('data/content.enc', r.clone()); return r; } } catch { /* לא מקוון */ }
      return await c.match('data/content.enc') || Response.error();
    }
    return await c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true }) || fetch(e.request);
  };
  e.respondWith(get());
});
