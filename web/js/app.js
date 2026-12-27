// Démarrage : les pages, les raccourcis, puis la première lecture.
import {E} from './noyau/etat.js';
import {$, contenu, el} from './noyau/dom.js';
import {lire, NonAssocie, panne, siNonAssocie} from './noyau/api.js';
import {
  basculer,
  charger,
  dessiner,
  passer,
  installer,
  preparer,
  rafraichirAuRetour,
  remplacerPage,
  synchroAuto,
  voisine,
} from './noyau/navigation.js';
import {balayer} from './noyau/gestes.js';
import {teinterBarre} from './noyau/theme.js';
import {basculerDiscret} from './composants/discret.js';
import {dire} from './composants/message.js';
import {glisser} from './composants/glisse.js';
import {carte} from './composants/base.js';
import {accueil} from './pages/accueil.js';
import {actus, mesSujets, urlSujets} from './pages/actus.js';
import {associerEcran} from './pages/associer.js';
import {bourse} from './pages/bourse.js';
import {budget} from './pages/budget.js';
import {comptes} from './pages/comptes.js';
import {bilan} from './pages/reglages/banques.js';
import {flux} from './pages/flux.js';
import {operations} from './pages/operations.js';
import {outils} from './pages/outils.js';
import {ouvrirPalette} from './pages/palette.js';
import {patrimoine} from './pages/patrimoine.js';
import {plan} from './pages/plan.js';
import {reglages} from './pages/reglages.js';
import {saisir} from './pages/saisir.js';
import {trier} from './pages/trier.js';

siNonAssocie(associerEcran);
installer(
  {accueil, patrimoine, operations, trier, budget, plan, flux, comptes, bourse, actus, outils, reglages},
  r => bilan(r, false), // une synchro que personne n'a lancée ne pose pas de question
);

// ---------- Boutons et raccourcis ----------
const enSaisie = ev => !!ev.target.closest?.('input,select,textarea');
const seule = ev => !ev.ctrlKey && !ev.metaKey && !ev.altKey;

$('#chercher').onclick = ouvrirPalette;
$('#noter').onclick = saisir;
$('#modes').onclick = ev => basculer(ev.target.dataset.mode);
addEventListener('keydown', ev => {
  const touche = ev.key.toLowerCase();
  if ((ev.ctrlKey || ev.metaKey) && touche === 'k') {
    ev.preventDefault();
    ouvrirPalette();
  } else if (document.querySelector('dialog[open]') || enSaisie(ev) || !seule(ev)) {
    return;
  } else if (touche === 'm') {
    basculerDiscret();
  } else if (touche === 'n') {
    ev.preventDefault(); // sinon la lettre s'écrit dans le montant
    saisir();
  } else if (touche === '/') {
    // Aller au champ de recherche de la page.
    const champ = contenu.querySelector('input[type=search]');
    if (!champ) return;
    ev.preventDefault();
    champ.focus();
    champ.select();
  }
});
// La presse met quelques secondes à répondre : on la demande dès le survol de la rubrique où elle se trouve.
$('#onglets a[href="#patrimoine"]').addEventListener('pointerenter', () => {
  const l = E && !E.invite ? mesSujets() : [];
  if (l.length) lire(urlSujets(l)).catch(() => {});
});

// Balayer passe d'une vue à l'autre dans la rubrique, comme un appui sur l'onglet d'à côté.
balayer(
  contenu,
  sens => !!E && !!voisine(sens),
  sens => (location.hash = voisine(sens)),
);
teinterBarre();
glisser($('#onglets'), {axe: 'y'});
glisser($('#modes'));

// ---------- Position : « Précédent » ramène exactement où on était ----------
history.scrollRestoration = 'manual';
let poseY;
const retenirPosition = () => {
  clearTimeout(poseY);
  poseY = setTimeout(() => history.replaceState({y: scrollY}, ''), 200);
};
addEventListener('scroll', retenirPosition, {passive: true});
// L'adresse #noter ouvre directement la saisie : à poser en raccourci sur l'écran d'accueil d'un téléphone.
const saisirDabord = () => {
  history.replaceState(null, '', '#accueil');
  dessiner();
  saisir();
};
addEventListener('hashchange', () => {
  clearTimeout(poseY);
  if (!E) return;
  if (location.hash === '#noter') return saisirDabord();
  const y = history.state?.y || 0;
  dire('');
  contenu.style.minHeight = '';
  passer();
  if (!y) contenu.style.minHeight = '';
  scrollTo(0, y);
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
  if (location.hash === '#noter') saisirDabord();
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
