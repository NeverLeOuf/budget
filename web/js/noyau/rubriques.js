// Les rubriques de l'app et leurs vues. Le menu, les onglets du haut, le balayage et la recherche lisent cette liste.
import {E, mode} from './etat.js';

// [adresse, nom de la vue, qui la voit]. Sans troisième élément : tout le monde sauf un invité.
const RUBRIQUES = {
  accueil: ['Accueil', [['accueil', 'Accueil', () => true]]],
  operations: [
    'Opérations',
    [
      ['operations', 'Toutes', () => true],
      ['trier', 'À trier'],
      ['flux', 'Flux', () => true],
    ],
  ],
  patrimoine: [
    'Patrimoine',
    [
      ['patrimoine', 'Vue d’ensemble'],
      ['comptes', 'Comptes partagés', () => E.invite],
      ['bourse', 'Bourse'],
      ['actus', 'Actus'],
    ],
  ],
  budget: [
    'Budget',
    [
      ['budget', 'Ce mois-ci', () => true],
      ['budget/reguliers', 'À venir', () => true],
      ['plan', 'Plan et objectifs'],
      ['budget/bilan', 'Bilan', () => true],
      ['outils', 'Outils'],
    ],
  ],
  reglages: [
    'Réglages',
    [
      ['reglages/connexions', 'Banques et import', () => !E.invite && mode === 'reel' && (E.local || E.heberge)],
      ['reglages/appareils', 'Appareils et partage', () => mode === 'reel' || E.invite],
      ['reglages/sauvegarde', 'Sauvegarde', () => E.local && mode === 'reel'],
      ['reglages/apparence', 'Apparence', () => true],
    ],
  ],
};

// Les adresses d'avant la 1.7.0, gardées pour les liens et les favoris.
const ANCIENNES = {
  'budget/objectifs': 'plan',
  'comptes/connexions': 'reglages/connexions',
  'comptes/appareils': 'reglages/appareils',
  'comptes/sauvegarde': 'reglages/sauvegarde',
};

const permise = ([, , qui]) => (qui ? qui() : !E.invite);
export const vuesDe = rubrique => RUBRIQUES[rubrique][1].filter(permise);
export const nomDe = rubrique => RUBRIQUES[rubrique][0];
export const rubriquesVues = () => Object.keys(RUBRIQUES).filter(r => vuesDe(r).length);

// L'adresse demandée devient {rubrique, vue, page, argument} : la vue la plus précise l'emporte, sinon l'accueil.
export function situer(adresse) {
  let a = ANCIENNES[adresse] || adresse;
  if (a === 'comptes' && !E.invite) a = 'patrimoine';
  if (a === 'patrimoine' && E.invite) a = 'comptes';
  if (a === 'reglages' || (a.startsWith('reglages/') && !vuesDe('reglages').some(([v]) => v === a)))
    a = vuesDe('reglages')[0][0];
  const vues = rubriquesVues().flatMap(r => vuesDe(r).map(([v]) => [r, v]));
  const trouvee =
    vues.find(([, v]) => v === a) ||
    vues.filter(([, v]) => a.startsWith(v + '/')).sort((x, y) => y[1].length - x[1].length)[0];
  if (!trouvee) return {rubrique: 'accueil', vue: 'accueil', page: 'accueil', argument: ''};
  const [page, ...reste] = a.split('/');
  return {rubrique: trouvee[0], vue: trouvee[1], page, argument: reste.join('/')};
}
