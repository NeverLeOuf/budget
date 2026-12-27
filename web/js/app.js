// Démarrage : les pages, les raccourcis, puis la première lecture.
import {E, masque, poserMasque} from './noyau/etat.js';
import {$, calme, contenu, el} from './noyau/dom.js';
import {lire, NonAssocie, panne, siNonAssocie} from './noyau/api.js';
import {
  basculer,
  charger,
  dessiner,
  installer,
  preparer,
  rafraichirAuRetour,
  remplacerPage,
  synchroAuto,
} from './noyau/navigation.js';
import {dire} from './composants/message.js';
import {carte} from './composants/base.js';
import {accueil} from './pages/accueil.js';
import {actus, mesSujets, urlSujets} from './pages/actus.js';
import {associerEcran} from './pages/associer.js';
import {bourse} from './pages/bourse.js';
import {budget} from './pages/budget.js';
import {comptes} from './pages/comptes.js';
import {bilan} from './pages/comptes/banques.js';
import {flux} from './pages/flux.js';
import {operations} from './pages/operations.js';
import {outils} from './pages/outils.js';
import {ouvrirPalette, palette} from './pages/palette.js';
import {patrimoine} from './pages/patrimoine.js';
import {plan} from './pages/plan.js';
import {trier} from './pages/trier.js';

siNonAssocie(associerEcran);
installer(
  {accueil, patrimoine, operations, trier, budget, plan, flux, comptes, bourse, actus, outils},
  r => bilan(r, false), // une synchro que personne n'a lancée ne pose pas de question
);

// ---------- Boutons et raccourcis ----------
const enSaisie = ev => !!ev.target.closest?.('input,select,textarea');
const seule = ev => !ev.ctrlKey && !ev.metaKey && !ev.altKey;

$('#chercher').onclick = $('#plus').onclick = ouvrirPalette;
$('#modes').onclick = ev => basculer(ev.target.dataset.mode);
// Cacher les montants : un geste, sur toutes les pages, gardé d'une ouverture à l'autre.
$('#masquer').onclick = () => {
  poserMasque(!masque);
  if (E) dessiner();
};
addEventListener('keydown', ev => {
  const touche = ev.key.toLowerCase();
  if ((ev.ctrlKey || ev.metaKey) && touche === 'k') {
    ev.preventDefault();
    ouvrirPalette();
  } else if (palette.open || enSaisie(ev) || !seule(ev)) {
    return;
  } else if (touche === 'm') {
    $('#masquer').click();
  } else if (touche === '/') {
    // Aller au champ de recherche de la page.
    const champ = contenu.querySelector('input[type=search]');
    if (!champ) return;
    ev.preventDefault();
    champ.focus();
    champ.select();
  }
});
// La presse met quelques secondes à répondre : on la demande dès le survol de l'onglet.
$('#onglets a[href="#actus"]').addEventListener('pointerenter', () => {
  const l = E ? mesSujets() : [];
  if (l.length) lire(urlSujets(l)).catch(() => {});
});

// ---------- Position : « Précédent » ramène exactement où on était ----------
history.scrollRestoration = 'manual';
let poseY;
const retenirPosition = () => {
  clearTimeout(poseY);
  poseY = setTimeout(() => history.replaceState({y: scrollY}, ''), 200);
};
addEventListener('scroll', retenirPosition, {passive: true});
addEventListener('hashchange', () => {
  clearTimeout(poseY);
  if (!E) return;
  const y = history.state?.y || 0;
  dire('');
  contenu.style.minHeight = '';
  dessiner();
  if (!y) contenu.style.minHeight = '';
  scrollTo(0, y);
  if (!calme.matches) contenu.animate({opacity: [0.35, 1]}, {duration: 110, easing: 'ease-out'});
});

// ---------- Vie de l'app ----------
document.addEventListener('visibilitychange', rafraichirAuRetour);
// Garde le serveur éveillé tant que la page est ouverte.
const vivant = () => document.hidden || fetch('/api/vivant').catch(() => {});
setInterval(vivant, 5 * 60e3);
if ('serviceWorker' in navigator && location.protocol === 'https:')
  navigator.serviceWorker.register('/sw.js').catch(() => {});

try {
  await charger();
  preparer();
  await synchroAuto();
} catch (e) {
  if (!(e instanceof NonAssocie)) {
    dire(panne(e));
    if (!E) {
      const reessayer = el('button.go', {onclick: () => location.reload()}, 'Réessayer');
      remplacerPage(el('h1', {}, 'Connexion impossible'), carte(null, el('p', {}, panne(e)), reessayer));
    }
  }
}
