import {E} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {pct, ilya, maj, jour, euros, nomMois} from '../noyau/format.js';
import {panne} from '../noyau/api.js';
import {allerMois} from '../noyau/navigation.js';
import {animable, jauge} from '../noyau/animation.js';
import {remplacer} from '../noyau/rendu.js';
import {glisser} from './glisse.js';
import {icone} from './icones.js';

export const variation = (v, suite = '') =>
  el(
    'span',
    {className: 'var ' + (v > 0 ? 'plus' : v < 0 ? 'moins' : '')},
    (v > 0 ? '▲ ' : v < 0 ? '▼ ' : '') + pct(Math.abs(v), 2, false) + suite,
  );

// Bloc rempli plus tard : la page s'affiche tout de suite, chaque partie arrive quand elle est prête.
// Avec un nom (cle), il montre l'ancien contenu en attendant le nouveau, au lieu de se vider.
export function plusTard(promesse, rendre, haut = 120, cle = '') {
  const boite = el('div');
  let montre; // la réponse affichée, en texte
  const montrer = d => {
    const texte = JSON.stringify(d);
    boite.removeAttribute('aria-busy');
    if (texte === montre) return;
    try {
      remplacer(boite, rendre(d));
      montre = texte;
    } catch (e) {
      rater(e);
    }
  };
  const rater = e => {
    console.error(e);
    boite.removeAttribute('aria-busy');
    boite.replaceChildren(el('p.doux', {}, panne(e)));
  };
  const suivante = d => {
    // Une saisie en cours dans ce bloc passe avant une mise à jour de fond.
    if (boite.isConnected && !boite.contains(document.activeElement)) montrer(d);
  };

  if (promesse.valeur !== undefined) {
    montrer(promesse.valeur);
    promesse.suite?.then(suivante).catch(() => {});
    return boite;
  }
  if (promesse.ancienne !== undefined) {
    montrer(promesse.ancienne);
    boite.setAttribute('aria-busy', 'true');
  } else {
    boite.append(el('.attente', {style: `height:${haut}px`, role: 'status', ariaLabel: 'Chargement'}));
  }
  promesse.then(montrer).catch(rater);
  if (!cle) return boite;
  return animable(boite, cle, {boite}, avant => {
    if (montre !== undefined || avant.boite.querySelector(':scope > .attente')) return;
    boite.replaceChildren(...avant.boite.childNodes);
    boite.setAttribute('aria-busy', 'true');
  });
}

export const carte = (titre, ...suite) => el('section', {}, titre && el('h2', {}, titre), ...suite);

// Un titre de carte et le lien vers la page qui en dit plus.
export const entete = (titre, page, verbe) => el('.entete', {}, el('h2', {}, titre), el('a.vers', {href: page}, verbe));

// Un état dit en trois façons : couleur, signe et mots. genre : bon, moyen ou mauvais.
export const verdict = (genre, signe, texte) =>
  el('span', {className: 'verdict ' + genre}, el('i', {'aria-hidden': 'true'}, signe), texte);

export const chiffre = (valeur, nom, note) =>
  el('div', {}, el('b', {}, valeur), el('span.doux', {}, nom), note && el('small.doux', {}, note));

// Barres comparées : [[nom, valeur, texte, couleur]], même échelle.
export const duel = l => {
  const m = Math.max(...l.map(x => Math.abs(x[1])), 1e-9);
  return el(
    '.duel',
    {},
    l.map(([n, v, t, c]) =>
      el(
        'div',
        {},
        el('span', {}, n),
        el('b', {}, t),
        el('.rail', {}, jauge('duel-' + n, (100 * v) / m, {style: `background:${c}`})),
      ),
    ),
  );
};

// Vues d'une même page : tout est prêt, on ne fait qu'afficher la bonne.
export function vues(l, nom) {
  const cles = l.map(([k]) => k),
    blocs = Object.fromEntries(l.map(([k, , b], i) => [k, el('div', {hidden: i > 0}, b)]));
  const montrer = k => {
    for (const c of cles) blocs[c].hidden = c !== k;
    barre.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', cles[i] === k));
  };
  const barre = el(
    '.vues',
    {role: 'group', ariaLabel: nom},
    l.map(([k, t], i) => el('button', {type: 'button', 'aria-pressed': i === 0, onclick: () => montrer(k)}, t)),
  );
  return {noeuds: [barre, ...Object.values(blocs)], montrer};
}

export const champ = (nom, attrs, texte) =>
  el('label', {}, texte, el('input', {name: nom, autocomplete: 'off', ...attrs}));

export const segments = (choix, actuel, change, nom) => {
  const g = el(
    '.choix',
    {role: 'group', ariaLabel: nom},
    (Array.isArray(choix) ? choix : Object.entries(choix)).map(([k, t]) =>
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': k === actuel,
          onclick: ev => {
            g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === ev.currentTarget));
            change(k);
          },
        },
        t,
      ),
    ),
  );
  glisser(g, {cle: 'choix ' + nom});
  return g;
};

export const lien = (a, ...x) =>
  el('a', {href: /^https:\/\//.test(a) ? a : '#', target: '_blank', rel: 'noopener noreferrer'}, ...x);

export const articles = l =>
  l.length
    ? el(
        'ul.presse',
        {},
        l.map(a =>
          el('li', {}, lien(a.lien, a.titre), el('small.doux', {}, [a.source, ilya(a.t)].filter(Boolean).join(' · '))),
        ),
      )
    : el('p.doux', {}, 'Aucun article trouvé.');

export const vide = () => [
  el('h1', {}, 'Commence par ajouter un compte'),
  carte(
    null,
    el(
      'p',
      {},
      'Connecte une banque pour récupérer tes opérations, ou importe un fichier CSV. La bourse, les actus et les outils marchent déjà sans compte.',
    ),
    el(
      'button.go',
      {
        onclick: () => {
          location.hash = 'reglages/connexions';
        },
      },
      'Ajouter un compte',
    ),
  ),
];

const ROLE = {
  'Plan et objectifs': 'Quoi faire de ton argent, dans quel ordre',
  Patrimoine: 'Combien tu as, où, et vers quoi tu vas',
  Opérations: 'Tout ce qui entre et sort, jour par jour',
  Budget: 'Ce que tu as dépensé, et ce qui change',
  Flux: 'D’où vient ton argent et où il part',
  'Comptes partagés': 'Les comptes qu’on te montre, en lecture seule',
  'À venir': 'Tes paiements réguliers et ton solde des prochaines semaines',
  Réglages: 'Tes banques, tes appareils et l’apparence de l’app',
  Bourse: 'Tes titres et les marchés',
  Actualités: 'L’essentiel de l’économie, sans publicité',
  Outils: 'Des calculateurs pour décider avec des chiffres',
};

export const tete = (titre, ...droite) =>
  el(
    '.tete',
    {},
    el(
      'div.titre',
      {},
      el('h1', {}, titre),
      el('p', {}, ROLE[titre] || maj(jour(E.aujourdhui, {weekday: 'long', day: 'numeric', month: 'long'}))),
    ),
    ...droite,
  );

// Pastille d'écart : flèche + couleur, pour lire la tendance sans lire la phrase.
export const ecartPuce = (v, h) => {
  if (h === null || h === undefined) return null;
  const d = v - h;
  if (Math.abs(d) < Math.max(500, h * 0.05))
    return el('span.puce', {title: 'Comme d’habitude à la même date'}, '= habituel');
  return el(
    'span',
    {
      className: 'puce ' + (d > 0 ? 'haut' : 'bas'),
      title: `${euros(Math.abs(d), 0)} de ${d > 0 ? 'plus' : 'moins'} que d’habitude à la même date`,
    },
    `${d > 0 ? '↑ +' : '↓ −'}${euros(Math.abs(d), 0)}`,
  );
};

export const legendeFamilles = () =>
  el(
    '.legende',
    {},
    [
      ['cat-1', 'Essentiel'],
      ['cat-2', 'Plaisirs'],
      ['cat-autre', 'Autre'],
    ].map(([c, n]) => el('span', {}, el('i.pastille', {style: `background:var(--${c})`}), n)),
  );

// Une ligne cliquable : icône, nom, précision, montant.
export const rang = (cat, nom, detail, droite, clic, suite) =>
  el(
    clic ? 'button.rang' : 'div.rang',
    clic ? {type: 'button', onclick: clic} : {},
    icone(cat),
    el('span.quoi', {}, el('span.nom', {}, nom), detail && el('small', {}, detail), suite),
    el('span.m', {}, droite),
  );

export function choixMois() {
  const l = E.tous_mois,
    i = l.indexOf(E.mois),
    pas = (j, t, nom) =>
      el(
        'button.fleche',
        {type: 'button', ariaLabel: nom, title: nom, disabled: !l[j], onclick: () => allerMois(l[j])},
        t,
      );
  return el(
    '.pas-mois',
    {},
    pas(i + 1, '‹', 'Mois précédent'),
    el(
      'select',
      {ariaLabel: 'Mois affiché', onchange: ev => allerMois(ev.target.value)},
      l.map(m => el('option', {value: m, selected: m === E.mois}, nomMois(m))),
    ),
    pas(i - 1, '›', 'Mois suivant'),
  );
}

const SENS = {
  Revenus: ['↓', 'cat-3'],
  Dépenses: ['↑', 'cat-1'],
  Dépensé: ['↑', 'cat-1'],
  'Paiements réguliers': ['↻', 'cat-2'],
};

export const tuile = (nom, valeur, classe = '', note) =>
  el(
    '.tuile',
    {style: `--c:var(--${SENS[nom]?.[1] || (classe === 'moins' ? 'perte' : 'gain')})`},
    el('span', {}, el('i.sens', {'aria-hidden': 'true'}, SENS[nom]?.[0] || '='), nom),
    el('b', {className: classe}, valeur),
    note && el('small', {}, note),
  );

// Un écart d'argent : le signe et la couleur disent la même chose.
export const ecartDe = (v, suite) =>
  el(
    'span',
    {className: 'var ' + (v > 0 ? 'plus' : v < 0 ? 'moins' : '')},
    v ? (v > 0 ? '+' : '−') + euros(Math.abs(v), 0) : 'stable',
    suite && el('span.doux', {}, ' ' + suite),
  );

// Un réglage replié : son titre et à quoi il sert, le formulaire au clic.
export const replier = (titre, role, bloc) => {
  bloc.querySelector('h2')?.remove();
  return el('details.replie', {}, el('summary', {}, el('span', {}, titre, el('small', {}, role))), bloc);
};
