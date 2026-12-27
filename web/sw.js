// Garde l'habillage de l'app pour l'ouvrir même si le PC est éteint. Les données bancaires ne sont jamais mises en cache.
const NOM = 'mon-budget-17', BASE = ['/', '/style.css', '/socle.js', '/graphes.js', '/argent.js', '/bourse.js', '/outils.js', '/plan.js', '/patrimoine.js', '/app.js', '/icone.svg'];
addEventListener('install', ev => { skipWaiting(); ev.waitUntil(caches.open(NOM).then(c => c.addAll(BASE))); });
addEventListener('activate', ev => ev.waitUntil(clients.claim()));
addEventListener('fetch', ev => {
  const u = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || u.origin !== location.origin || !BASE.includes(u.pathname)) return;
  ev.respondWith((async () => {
    const c = await caches.open(NOM);
    try {
      const r = await fetch(ev.request, {signal: AbortSignal.timeout(4000)});
      if (r.ok) ev.waitUntil(c.put(u.pathname, r.clone()));
      return r;
    } catch (e) { return await c.match(u.pathname) || Response.error(); }
  })());
});
