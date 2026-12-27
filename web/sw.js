// Garde l'habillage de l'app pour l'ouvrir même si le PC est éteint. Les données bancaires ne sont jamais mises en cache.
const NOM = 'mon-budget-20';
const BASE = [
  '/',
  '/theme.js',
  '/css/jetons.css',
  '/css/base.css',
  '/css/composants.css',
  '/css/pages.css',
  '/css/ecrans.css',
  '/icone.svg',
  '/js/app.js',
  '/js/composants/aires.js',
  '/js/composants/barres.js',
  '/js/composants/base.js',
  '/js/composants/comptes.js',
  '/js/composants/courbes.js',
  '/js/composants/discret.js',
  '/js/composants/feuille.js',
  '/js/composants/figure.js',
  '/js/composants/fil.js',
  '/js/composants/glisse.js',
  '/js/composants/icones.js',
  '/js/composants/limites.js',
  '/js/composants/message.js',
  '/js/composants/mini.js',
  '/js/composants/recherche-titre.js',
  '/js/composants/rythme.js',
  '/js/composants/sankey.js',
  '/js/composants/simulateur.js',
  '/js/composants/trace.js',
  '/js/noyau/animation.js',
  '/js/noyau/api.js',
  '/js/noyau/dom.js',
  '/js/noyau/etat.js',
  '/js/noyau/format.js',
  '/js/noyau/gestes.js',
  '/js/noyau/navigation.js',
  '/js/noyau/passage.js',
  '/js/noyau/rendu.js',
  '/js/noyau/reserve.js',
  '/js/noyau/ressort.js',
  '/js/noyau/rubriques.js',
  '/js/noyau/theme.js',
  '/js/pages/accueil.js',
  '/js/pages/actus.js',
  '/js/pages/associer.js',
  '/js/pages/bilan.js',
  '/js/pages/bourse.js',
  '/js/pages/budget.js',
  '/js/pages/comptes.js',
  '/js/pages/flux.js',
  '/js/pages/objectifs.js',
  '/js/pages/operations.js',
  '/js/pages/outils.js',
  '/js/pages/outils/achat.js',
  '/js/pages/outils/partage.js',
  '/js/pages/outils/simulateurs.js',
  '/js/pages/palette.js',
  '/js/pages/patrimoine.js',
  '/js/pages/plan.js',
  '/js/pages/projection.js',
  '/js/pages/reglages.js',
  '/js/pages/reglages/appareils.js',
  '/js/pages/reglages/apparence.js',
  '/js/pages/reglages/banques.js',
  '/js/pages/reglages/sauvegarde.js',
  '/js/pages/reguliers.js',
  '/js/pages/saisir.js',
  '/js/pages/titre.js',
  '/js/pages/trier.js',
];
addEventListener('install', ev => {
  skipWaiting();
  ev.waitUntil(caches.open(NOM).then(c => c.addAll(BASE)));
});
addEventListener('activate', ev => ev.waitUntil(clients.claim()));
addEventListener('fetch', ev => {
  const u = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || u.origin !== location.origin || !BASE.includes(u.pathname)) return;
  ev.respondWith(
    (async () => {
      const c = await caches.open(NOM);
      try {
        const r = await fetch(ev.request, {signal: AbortSignal.timeout(4000)});
        if (r.ok) ev.waitUntil(c.put(u.pathname, r.clone()));
        return r;
      } catch (e) {
        return (await c.match(u.pathname)) || Response.error();
      }
    })(),
  );
});
