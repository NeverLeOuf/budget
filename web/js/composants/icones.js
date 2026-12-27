import {el} from '../noyau/dom.js';
import {s} from './figure.js';

/* Diagramme de flux : rentrées -> total -> grands postes -> catégories. L'épaisseur est proportionnelle au montant. */
export const TEINTES = {
  Essentiel: 'var(--cat-1)',
  Plaisirs: 'var(--cat-2)',
  Épargne: 'var(--cat-3)',
  Reste: 'var(--cat-3)',
  'À trier': 'var(--cat-autre)',
};

// ---------- Briques communes ----------
// Une couleur par famille de dépenses, la même que dans le graphe de flux.
const FAMILLE = {
  Logement: 'cat-1',
  Courses: 'cat-1',
  Transports: 'cat-1',
  Santé: 'cat-1',
  Télécom: 'cat-1',
  Prêt: 'cat-1',
  'Frais et impôts': 'cat-1',
  Restaurants: 'cat-2',
  'Jeux et loisirs': 'cat-2',
  Abonnements: 'cat-2',
  Achats: 'cat-2',
  Épargne: 'cat-3',
  Revenus: 'cat-3',
};

const DESSINS = {
  Logement: 'M4 11 12 4l8 7v9H4z',
  Courses: 'M4 5h2l2 10h9l2-7H7M9 19h.01M16 19h.01',
  Transports: 'M6 5h12v11H6zM6 11h12M8 19v-3M16 19v-3',
  Santé: 'M12 6v12M6 12h12',
  Télécom: 'M8 4h8v16H8zM11 17h2',
  Prêt: 'M4 10l8-5 8 5M6 10v8M12 10v8M18 10v8M4 19h16',
  'Frais et impôts': 'M6 4h12v16l-3-2-3 2-3-2-3 2zM9 9h6M9 13h6',
  Restaurants: 'M7 4v7M5 4v4a2 2 0 0 0 4 0V4M7 11v9M16 4c-2 2-2 6 0 8v8',
  'Jeux et loisirs': 'M7 8h10a4 4 0 0 1 3 7l-1 2-3-2H8l-3 2-1-2a4 4 0 0 1 3-7zM8 11v2M7 12h2M15 12h.01',
  Abonnements: 'M19 12a7 7 0 1 1-2-5M19 4v4h-4',
  Achats: 'M5 8h14l-1 12H6zM9 10V7a3 3 0 0 1 6 0v3',
  Épargne: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  Revenus: 'M12 20V8M7 13l5-5 5 5M5 4h14',
  Retraits: 'M4 7h16v10H4zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  'Virement interne': 'M5 9h13l-3-3M19 15H6l3 3',
  Autres: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 18h.01',
};

export const icone = cat => {
  const i = el('i.ico', {'aria-hidden': 'true', style: `--c:var(--${FAMILLE[cat] || 'cat-autre'})`});
  i.append(s('svg', {viewBox: '0 0 24 24'}, s('path', {d: DESSINS[cat] || DESSINS.Autres})));
  return i;
};

const SIGLE = {BoursoBank: 'B', Fortuneo: 'F', 'Société Générale': 'SG'};

export const couleurDe = cat => `var(--${FAMILLE[cat] || 'cat-autre'})`;

export const signe = (d, c) => {
  const i = el('i.ico', {'aria-hidden': 'true', style: `--c:var(--${c})`});
  i.append(s('svg', {viewBox: '0 0 24 24'}, s('path', {d})));
  return i;
};

export const ecusson = c =>
  el(
    'i.ecusson',
    {'aria-hidden': 'true', 'data-banque': SIGLE[c.maison] || ''},
    SIGLE[c.maison] || (c.maison || c.titre)[0].toUpperCase(),
  );
