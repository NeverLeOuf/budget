// Charger l'état, dessiner la page demandée, passer d'une page à l'autre.
import {E, masque, mode, mois, poserEtat, poserMode, poserMois, vue} from './etat.js';
import {$, calme, contenu, el} from './dom.js';
import {arriver} from './passage.js';
import {enMemoire, envoyer, garderLecture, lire, lireNeuf, oublier, panne, urlEtat} from './api.js';
import {bloc, poser, vider} from './rendu.js';
import {dire} from '../composants/message.js';
import {situer, vuesDe, nomDe} from './rubriques.js';
import {cacherBulle} from '../composants/figure.js';
import {glisser} from '../composants/glisse.js';

let pages = {}; // nom → fonction(argument) qui renvoie les blocs de la page
let apresSynchro = () => {};
export function installer(lesPages, bilan) {
  pages = lesPages;
  apresSynchro = bilan;
}

// ---------- Dessiner ----------
let lieuAffiche = null;
let affichee = null; // la page à l'écran : tant qu'elle ne change pas, seuls ses blocs périmés sont refaits
let relache;

export function dessiner() {
  const lieu = situer(location.hash.slice(1));
  const {page, argument} = lieu;
  const adresse = `${mode} ${page}/${argument}`;
  const haut = scrollY;

  document.body.classList.remove('seul');
  document.body.classList.toggle('invite', !!E.invite);
  document.body.classList.toggle('discret-actif', masque);
  majMenu(lieu.rubrique);
  cacherBulle();

  lieuAffiche = lieu;
  if (onglets) onglets.defile = onglets.nav.scrollLeft; // lu avant que la barre ne quitte la page
  contenu.style.minHeight = contenu.offsetHeight + 'px'; // la page ne remonte pas pendant qu'on la remplace
  if (affichee !== adresse) vider(contenu);
  affichee = adresse;
  poser(contenu, [
    bloc('avis', () => avis(page)),
    bloc('vues', () => ongletsDe(lieu.rubrique, lieu.vue)),
    ...pages[page](argument),
  ]);
  montrerOnglet();
  if (scrollY !== haut) scrollTo(0, haut);
  clearTimeout(relache);
  relache = setTimeout(() => (contenu.style.minHeight = ''), 700);
  const titre = page === 'accueil' ? '' : contenu.querySelector('h1')?.textContent;
  document.title = titre ? `${titre} · Mon Budget` : 'Mon Budget';
}
// La même chose après un changement d'adresse : la nouvelle vue arrive du côté où elle se trouve dans les onglets.
export function passer() {
  const avant = lieuAffiche;
  dessiner();
  const l = vuesDe(lieuAffiche.rubrique).map(([v]) => v);
  const meme = avant?.rubrique === lieuAffiche.rubrique;
  arriver(meme ? Math.sign(l.indexOf(lieuAffiche.vue) - l.indexOf(avant.vue)) : 0);
}
// Un écran hors des pages (association, panne) : la prochaine page repart de zéro.
export function remplacerPage(...noeuds) {
  affichee = null;
  vider(contenu);
  contenu.append(...noeuds);
}

function avis(page) {
  if (E.relais && mode === 'reel')
    return el(
      'p.doux',
      {},
      'Copie locale de ton PC. ',
      el('a', {href: E.relais}, 'Ouvrir l’app hébergée, toujours à jour'),
    );
  if (mode === 'demo' && !['actus', 'outils', 'reglages'].includes(page)) {
    const retour = el('button.lien', {onclick: () => basculer('reel')}, 'Voir mes données');
    return el('p.doux', {}, 'Comptes fictifs, cours réels. ', retour);
  }
}

// Les vues de la rubrique, en haut de page. Une rubrique à une seule vue n'en montre pas.
let onglets = null; // {rubrique, nav, etat} : les derniers dessinés, pour que le trait parte d'où il était
function ongletsDe(rubrique, vueCourante) {
  const l = vuesDe(rubrique);
  if (l.length < 2) return (onglets = null);
  const compte = {trier: E.trier?.n};
  const nav = el(
    'nav.sous-onglets',
    {ariaLabel: nomDe(rubrique)},
    l.map(([v, nom]) =>
      el(
        'a',
        {href: '#' + v, ...(v === vueCourante && {'aria-current': 'page'})},
        nom,
        compte[v] ? el('span.nombre', {}, compte[v]) : null,
      ),
    ),
  );
  const avant = onglets?.rubrique === rubrique ? onglets : null;
  onglets = {rubrique, nav, defile: avant?.defile};
  onglets.etat = glisser(nav, {ligne: true, depuis: avant && {place: avant.etat.place}});
  return nav;
}
// Sur un écran étroit, l'onglet choisi est amené à l'écran, en partant de l'endroit où la barre était.
function montrerOnglet() {
  const {nav, defile} = onglets || {},
    a = nav?.querySelector('[aria-current]');
  if (!a || nav.scrollWidth <= nav.clientWidth) return;
  if (defile !== undefined) nav.scrollLeft = defile;
  onglets.defile = undefined;
  nav.scrollTo({
    left: a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2,
    behavior: defile === undefined || calme.matches ? 'auto' : 'smooth',
  });
}

// La vue d'à côté dans la même rubrique : 1 pour la suivante, -1 pour la précédente.
export function voisine(sens) {
  const {rubrique, vue: ici} = situer(location.hash.slice(1));
  const l = vuesDe(rubrique).map(([v]) => v);
  return l[l.indexOf(ici) + sens];
}

// Noter une opération demande un compte et l'accès complet.
export const peutNoter = () => !E.invite && E.comptes.some(c => ['courant', 'epargne'].includes(c.type));

function majMenu(onglet) {
  for (const a of document.querySelectorAll('#onglets a, #regler')) {
    if (a.hash === '#' + onglet) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode);
  const texte = masque ? 'Afficher les montants' : 'Masquer les montants';
  $('#masquer').setAttribute('aria-pressed', masque);
  $('#masquer').setAttribute('aria-label', texte);
  $('#masquer span').textContent = texte;
  $('#noter').hidden = !peutNoter();
}

// ---------- Charger ----------
let derniereLecture = 0;

export async function charger(discret) {
  const e = await lireNeuf(urlEtat(mois));
  garderLecture(urlEtat(e.mois), e);
  poserEtat(e);
  if (e.invite) poserMode('reel');
  poserMois(e.mois);
  derniereLecture = Date.now();
  if (!discret) dessiner(); // sinon la page en cours garde son état
}

// Un mois déjà lu s'affiche tout de suite ; la version fraîche le remplace si elle diffère.
export async function allerMois(m) {
  poserMois(m);
  const vu = enMemoire(urlEtat(m));
  if (vu) {
    poserEtat(vu);
    dessiner();
  }
  try {
    const e = await lireNeuf(urlEtat(m));
    if (mois !== m) return;
    garderLecture(urlEtat(m), e);
    const pareil = vu && JSON.stringify(vu) === JSON.stringify(e);
    poserEtat(e);
    if (!pareil) dessiner();
    preparer();
  } catch (e) {
    dire(panne(e));
  }
}

export async function basculer(m) {
  if (!m || m === mode) return;
  poserMode(m);
  poserMois('');
  vue.suggestions = {};
  vue.passes = new Set();
  dire('');
  try {
    await charger();
    await synchroAuto();
  } catch (e) {
    dire(panne(e));
  }
}

// Synchro à l'ouverture si la dernière date de plus de 6 h (les banques limitent à environ 4 par jour).
let autoFait = false;
export async function synchroAuto() {
  if (autoFait || mode !== 'reel' || E.relais || E.invite) return; // hébergée : c'est le serveur qui synchronise
  autoFait = true;
  const l = E.comptes.filter(c => c.source === 'sync' && c.uid);
  if (!l.some(c => !c.maj || Date.now() - new Date(c.maj) > 6 * 3600e3)) return;
  dire('Synchronisation en cours…');
  try {
    const r = await envoyer('sync');
    await charger();
    await apresSynchro(r);
  } catch (e) {
    dire(panne(e));
  }
}

// Prépare les pages lourdes pendant que rien ne se passe, une à la fois.
export async function preparer() {
  const i = E.tous_mois.indexOf(E.mois);
  const voisins = [E.tous_mois[i + 1], E.tous_mois[i - 1]].filter(Boolean).map(urlEtat);
  const ouvertes = E.invite ? [] : ['/api/marches', '/api/actus', '/api/titres?mode=' + mode];
  for (const url of [...voisins, `/api/flux?mode=${mode}&periode=${vue.periode}&mois=${E.mois}`, ...ouvertes]) {
    await new Promise(r => (window.requestIdleCallback || setTimeout)(r));
    try {
      await lire(url);
    } catch (e) {
      return;
    }
  }
}

// De retour sur l'app après une pause : données fraîches, sauf si une saisie est en cours.
export function rafraichirAuRetour() {
  const saisie = /INPUT|SELECT/.test(document.activeElement?.tagName);
  if (document.hidden || !E || saisie || Date.now() - derniereLecture < 10 * 60e3) return;
  oublier();
  charger().catch(e => dire(panne(e)));
}

// ---------- Aller quelque part ----------
export function aller(page) {
  if (location.hash === '#' + page) dessiner();
  else location.hash = page;
}
export const hashOps = (cats, periode) =>
  '#operations' + (cats || periode ? '/' + encodeURIComponent(cats) : '') + (periode ? '/' + periode : '');
export function versOps(categories, texte = '', periode = '') {
  vue.recherche = texte;
  vue.sens = '';
  aller(hashOps(categories, periode).slice(1));
}
export const allerTitre = titre => aller('bourse/' + titre.symbole);
export const defiler = noeud => noeud.scrollIntoView({behavior: calme.matches ? 'auto' : 'smooth', block: 'center'});
