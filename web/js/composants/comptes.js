import {E} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {euros, pct, court, nf, jour} from '../noyau/format.js';
import {carte} from './base.js';

export const TYPES = {
  courant: 'Compte courant',
  epargne: 'Épargne',
  placement: 'Placement',
  bien: 'Bien (logement, voiture…)',
  pret: 'Prêt',
};

// Prêts : ce qu'il reste à rembourser, avec le détail donné par la banque.
export function prets() {
  const l = E.comptes.filter(c => c.type === 'pret' && c.solde !== 0);
  if (!l.length) return null;
  return carte(
    l.length > 1 ? 'Tes prêts' : 'Ton prêt',
    l.map(c => {
      const d = c.details || {},
        r = -(c.solde || 0),
        fait = d.initial && c.solde !== null ? Math.max(0, 1 - r / d.initial) : null;
      if (c.solde === null)
        return el('p', {}, `${c.titre} : la banque n'a pas donné le capital restant. Saisis-le dans Patrimoine.`);
      return el(
        'div',
        {style: 'margin-bottom:14px'},
        el(
          '.outils.entre',
          {style: 'margin:0 0 6px'},
          el('strong', {}, c.titre),
          el('span.m', {}, euros(r, 0) + ' restants'),
        ),
        fait !== null && [
          el('.rail', {}, el('i', {style: `width:${100 * fait}%;background:var(--cat-3)`})),
          el('p.doux', {style: 'margin-top:6px'}, `${pct(fait, 0, false)} remboursé sur ${euros(d.initial, 0)}`),
        ],
        el(
          'dl.detail',
          {},
          [
            d.mensualite && [
              'Prochaine échéance' + (d.prochaine ? ', ' + court(d.prochaine) : ''),
              euros(d.mensualite),
            ],
            d.taux !== undefined && ['Taux', nf(d.taux, {maximumFractionDigits: 2}) + ' %'],
            d.fin && ['Fin du prêt', jour(d.fin, {month: 'long', year: 'numeric'})],
          ]
            .filter(Boolean)
            .map(([a, b]) => el('div', {}, el('dt', {}, a), el('dd', {}, b))),
        ),
      );
    }),
    !E.invite && el('a.vers', {href: '#outils/pret'}, 'Rembourser plus vite ou placer ?'),
  );
}

// ---------- Patrimoine : combien, où, ce qui a changé, et où tu vas ----------
export const CLASSES = [
  ['courant', 'Comptes courants', 'cat-1'],
  ['epargne', 'Épargne', 'cat-3'],
  ['placement', 'Placements', 'cat-2'],
  ['bien', 'Biens', 'cat-4'],
];

export const GENRES = [
  ['courant', 'Comptes courants'],
  ['epargne', 'Épargne'],
  ['placement', 'Placements'],
  ['bien', 'Biens'],
  ['pret', 'Prêts'],
];

export const solde = c => (c.solde === null ? 'inconnu' : euros(c.solde));

export const sousTitre = c => [c.maison, c.fin && '··' + c.fin].filter(Boolean).join(' ');

export const partDe = c =>
  c.part && c.part !== 100 && c.entier !== undefined ? `ta part, ${c.part} % de ${euros(c.entier)}` : '';
