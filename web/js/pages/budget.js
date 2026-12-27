import {E, vue} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {dessiner} from '../noyau/navigation.js';
import {bloc, groupe, remplacer} from '../noyau/rendu.js';
import {montant} from '../noyau/animation.js';
import {carte, choixMois, ecartPuce, legendeFamilles, segments, tete, tuile, vide} from '../composants/base.js';
import {ligneBudget} from '../composants/limites.js';
import {rythmeMois, phraseRythme, marquants} from '../composants/rythme.js';
import {reguliers} from './reguliers.js';
import {bilanMois, bilanAnnee} from './bilan.js';

const VUES = {
  '': () => [bloc('tete', () => tete('Budget', choixMois())), ...ceMois()],
  reguliers: () => [bloc('tete', () => tete('À venir')), ...reguliers()],
  bilan: () => [bloc('tete', teteBilan), bloc('bilan', () => (vue.bilan === 'mois' ? bilanMois() : bilanAnnee()))],
};
export const budget = vueDemandee => (E.comptes.length ? (VUES[vueDemandee] || VUES[''])() : vide());

function teteBilan() {
  const choix = [
    ['mois', 'Mois'],
    ['annee', 'Année'],
  ];
  const choisir = k => {
    vue.bilan = k;
    dessiner();
  };
  return tete('Budget', vue.bilan === 'mois' && choixMois(), segments(choix, vue.bilan, choisir, 'Bilan'));
}

// ---------- Ce mois-ci ----------
const ceMois = () => [
  bloc('chiffres', chiffresDuMois),
  bloc('rythme', () => {
    const courbe = rythmeMois();
    return courbe && carte(null, phraseRythme() || el('h2', {}, 'Jour après jour'), courbe);
  }),
  groupe(
    'colonnes',
    '.principal',
    bloc('limites', categoriesDuMois),
    groupe('droite', 'div', bloc('marquants', marquants), bloc('trier', aClasser)),
  ),
];

function chiffresDuMois() {
  const reste = E.revenus - E.total;
  const habitude = E.habitude ? [ecartPuce(E.total, E.habitude), ' sur l’habitude'] : '';
  return el(
    '.tuiles',
    {},
    tuile('Dépensé', montant('depense', E.total), '', habitude),
    tuile('Revenus', montant('revenus', E.revenus)),
    tuile('Solde du mois', montant('solde', reste), reste < 0 ? 'moins' : 'plus', 'revenus moins dépenses'),
  );
}

function aClasser() {
  if (!E.trier.n || E.trier.part <= 0.02) return null;
  return el('a.rappel', {href: '#trier'}, el('span', {}, `${E.trier.n} marchand(s) à classer`), el('b', {}, 'Trier'));
}

// Les catégories qui ont une limite, puis les autres. « ouverte » : celle dont le réglage est déplié.
const JAMAIS_DE_LIMITE = ['Revenus', 'Virement interne', 'Épargne', 'Autres'];
function categoriesDuMois() {
  const zone = el('div');
  const lister = ouverte => remplacer(zone, limites(ouverte, lister), autresDepenses(ouverte, lister));
  lister();
  return zone;
}
function limites(ouverte, lister) {
  const noms = Object.keys(E.budgets);
  if (!noms.length) return null;
  const aide = E.en_cours && el('span.doux', {}, 'le trait marque où en est le mois');
  const lignes = noms.map(n => ligneBudget(n, ouverte === n, lister));
  return carte(null, el('.entete', {}, el('h2', {}, 'Tes limites'), aide), lignes);
}
function autresDepenses(ouverte, lister) {
  const depensee = c => E.depenses.some(x => x.nom === c);
  const autres = E.depenses.filter(c => !E.budgets[c.nom]);
  if (ouverte && !E.budgets[ouverte] && !depensee(ouverte)) autres.push({nom: ouverte, total: 0});
  const max = Math.max(1, ...autres.map(c => c.total));
  const reglable = E.en_cours && !E.invite;
  const sans = E.categories.filter(c => !JAMAIS_DE_LIMITE.includes(c) && !E.budgets[c] && !depensee(c));
  const titre = Object.keys(E.budgets).length ? 'Le reste de tes dépenses' : 'Tes dépenses';
  return carte(
    null,
    el('.entete', {}, el('h2', {}, titre), legendeFamilles()),
    reglable && autres.length > 0 && el('p.doux', {}, 'Clique sur une catégorie pour lui fixer une limite.'),
    autres.length
      ? autres.map(c => ligneBudget(c.nom, ouverte === c.nom, lister, max))
      : el('p.doux', {}, 'Aucune autre dépense ce mois-ci.'),
    reglable &&
      sans.length > 0 &&
      el(
        'select.autre-cat',
        {ariaLabel: 'Fixer une limite sur une autre catégorie', onchange: ev => lister(ev.target.value)},
        el('option', {value: ''}, '+ Limite sur une autre catégorie'),
        sans.map(c => el('option', {}, c)),
      ),
  );
}
