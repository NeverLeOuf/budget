import {E, mode, vue} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {euros, pct, jour, LONG} from '../noyau/format.js';
import {lire} from '../noyau/api.js';
import {bloc} from '../noyau/rendu.js';
import {jauge, montant} from '../noyau/animation.js';
import {versOps, allerMois, dessiner} from '../noyau/navigation.js';
import {vide, plusTard, tuile, carte, choixMois, tete, segments} from '../composants/base.js';
import {barres} from '../composants/barres.js';
import {sankey} from '../composants/sankey.js';

const PERIODES = [
  ['mois', 'Mois'],
  ['3', '3 mois'],
  ['6', '6 mois'],
  ['12', '12 mois'],
];

export const flux = () => {
  if (!E.comptes.length) return vide();
  return [bloc('tete', enTete), bloc('flux', corps)];
};

function enTete() {
  const choix = segments(PERIODES, vue.periode, choisirPeriode, 'Période');
  return tete('Flux', choix, vue.periode === 'mois' && choixMois());
}
function choisirPeriode(k) {
  vue.periode = k;
  dessiner();
}

const corps = () =>
  plusTard(lire(`/api/flux?mode=${mode}&periode=${vue.periode}&mois=${E.mois}`), montrer, 460, 'flux');

function montrer(F) {
  const quand = vue.periode === 'mois' ? E.mois : vue.periode;
  return [chiffresCles(F), graphe(F, quand), el('.duo', {}, parMois(F), marchands(F, quand))];
}

function chiffresCles(F) {
  const garde = F.revenus - F.depenses;
  const part = F.revenus > 0 ? garde / F.revenus : null;
  return el(
    '.tuiles',
    {},
    tuile('Revenus', montant('revenus', F.revenus)),
    tuile('Dépenses', montant('depenses', F.depenses)),
    tuile(
      'Revenus moins dépenses',
      montant('garde', garde),
      garde < 0 ? 'moins' : 'plus',
      part > 0 ? `${pct(part, 0, false)} de tes revenus` : null,
    ),
  );
}

function graphe(F, quand) {
  const aTrier = E.trier.n && F.groupes.some(g => g.nom === 'À trier');
  return carte(
    null,
    sankey(F, categorie => versOps(categorie, '', quand)),
    el(
      'p.doux',
      {style: 'margin:10px 0 0'},
      `Du ${jour(F.debut)} au ${jour(F.fin, LONG)}, sans les virements entre tes comptes. Clique une catégorie pour voir ses opérations.`,
    ),
    aTrier && el('p', {style: 'margin:10px 0 0'}, el('a.vers', {href: '#trier'}, 'Classer la part « À trier »')),
  );
}

function parMois(F) {
  const choisir = m => {
    vue.periode = 'mois';
    allerMois(m);
  };
  const couleurs = ['var(--cat-3)', 'var(--cat-1)'];
  return carte(
    'Mois par mois',
    barres(F.mois, ['Revenus', 'Dépenses'], couleurs, x => euros(x, 0), choisir, 380),
  );
}

function marchands(F, quand) {
  const max = Math.max(1, ...F.marchands.map(m => m.total));
  const rangee = m =>
    el(
      'button.barre.nu',
      {onclick: () => versOps('', m.nom, quand)},
      el('span.nom', {}, m.nom),
      el('span.m', {}, montant('marchand ' + m.nom, m.total)),
      el('.rail', {}, jauge('part ' + m.nom, (100 * m.total) / max)),
    );
  const liste = F.marchands.length ? F.marchands.map(rangee) : el('p.doux', {}, 'Aucune dépense.');
  return carte('Où tu dépenses le plus', liste);
}
