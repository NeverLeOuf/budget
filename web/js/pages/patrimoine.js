import {boutonSynchro, ficheCompte, ligneCompte, miseAJour} from './comptes.js';
import {E, mode, vue, masque} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {temps, reculer, montantFin, jour, LONG, pct, euros, nf} from '../noyau/format.js';
import {montant} from '../noyau/animation.js';
import {dessiner} from '../noyau/navigation.js';
import {bloc, groupe} from '../noyau/rendu.js';
import {ecartDe, carte, segments, vide, tete} from '../composants/base.js';
import {aires} from '../composants/aires.js';
import {courbes} from '../composants/courbes.js';
import {CLASSES, prets} from '../composants/comptes.js';
import {projection} from './projection.js';

const DUREES_P = {30: '1 mois', 91: '3 mois', 182: '6 mois', 365: '1 an', tout: 'Tout'};

const dureesConnues = h => {
  const ages = h.length ? (temps(E.aujourdhui) - temps(h[0][0])) / 864e5 : 0;
  return Object.entries(DUREES_P).filter(([k], i, l) => k === 'tout' || ages > +(l[i - 1]?.[0] || 7));
};

// La durée choisie, si l'historique est assez long pour elle.
const dureeVue = () => (dureesConnues(E.historique).some(([k]) => k === vue.duree) ? vue.duree : 'tout');
const debutVu = () => (dureeVue() === 'tout' ? '' : reculer(+dureeVue()));

// La grande courbe : le chiffre du haut suit le doigt ou la souris, comme si l'on remontait le temps.
export function courbePatrimoine() {
  const T = E.historique_types;
  const choix = dureesConnues(E.historique);
  const parType = T.jours.length > 7 && CLASSES.filter(([k]) => (T.types[k] || []).some(v => v > 0)).length > 1;
  const regler = cle => k => {
    vue[cle] = k;
    dessiner();
  };
  const reglages = el(
    '.reglages-g',
    {},
    choix.length > 1 && segments(choix, dureeVue(), regler('duree'), 'Durée'),
    parType && segments(VUES, vue.courbe, regler('courbe'), 'Vue'),
  );
  const connus = E.historique.filter(x => x[0] >= debutVu());
  const {titre, survol} = totalEtEcart(connus);
  const courbe =
    connus.length < 8 ? pasEncore() : parType && vue.courbe === 'types' ? courbeParType() : courbeNette(connus, survol);
  return carte(null, el('.entete.haut', {}, titre, reglages), el('div', {}, courbe));
}
const VUES = [
  ['net', 'Total net'],
  ['types', 'Par type'],
];

// Le total, et ce qui a changé depuis le début de la courbe. survol(temps) montre un jour passé, survol(null) revient.
function totalEtEcart(connus) {
  const total = E.patrimoine.total;
  const premier = connus[0];
  const valeur = el('.geant', {}, montant('patrimoine', total, montantFin));
  const sous = el('p.sous', {role: 'status'});
  const depuis = v => {
    if (connus.length < 2) return ['Dettes déduites'];
    const ecart = v - premier[1];
    const part =
      premier[1] > 0 &&
      !masque &&
      el('span', {className: 'var ' + (ecart < 0 ? 'moins' : 'plus')}, ` (${pct(ecart / premier[1])})`);
    const cetteAnnee = premier[0].slice(0, 4) === E.aujourdhui.slice(0, 4);
    return [ecartDe(ecart), part || '', ` depuis le ${jour(premier[0], cetteAnnee ? undefined : {...LONG, month: 'short'})}`];
  };
  sous.replaceChildren(...depuis(total));
  const survol = t => {
    const vu = t !== null && connus.find(x => temps(x[0]) === t);
    valeur.replaceChildren(...montantFin(vu ? vu[1] : total));
    sous.replaceChildren(...(vu ? [jour(vu[0], {weekday: 'long', ...LONG})] : depuis(total)));
  };
  return {titre: el('div', {}, el('h2.sur', {}, 'Patrimoine net'), valeur, sous), survol};
}

const pasEncore = () =>
  el(
    '.vide-g',
    {},
    el('p.doux', {}, 'La courbe se remplit chaque jour où l’app est ouverte. Elle s’affichera ici dans une semaine.'),
  );

const courbeNette = (connus, survol) =>
  courbes({
    nom: 'Évolution du patrimoine net',
    hauteur: 270,
    aire: true,
    survol,
    format: x => euros(x, 0),
    series: [{nom: 'Patrimoine net', couleur: 'var(--cat-1)', pts: connus.map(x => [temps(x[0]), x[1]])}],
  });

function courbeParType() {
  const T = E.historique_types;
  const debut = T.jours.findIndex(j => j >= debutVu());
  return [
    aires({
      nom: 'Ce que tu possèdes, par type',
      hauteur: 270,
      format: x => euros(x, 0),
      jours: T.jours.slice(debut).map(temps),
      series: CLASSES.filter(([k]) => T.types[k]).map(([k, nom, c]) => ({
        nom,
        couleur: `var(--${c})`,
        vals: T.types[k].slice(debut),
      })),
    }),
    E.patrimoine.pret && el('p.doux', {}, 'Sans tes prêts : seulement ce que tu possèdes.'),
  ];
}

// Ce que chaque type d'avoir veut dire pour toi, en une ligne.
function lecture(k) {
  const v = E.patrimoine[k] || 0,
    dep = E.essentiel?.depenses,
    l = E.comptes.filter(c => c.type === k);
  if (k === 'epargne' && dep > 0) return `Couvre ${nf(v / dep, {maximumFractionDigits: 1})} mois de tes dépenses`;
  if (k === 'courant' && dep > 0)
    return `De quoi tenir ${nf((Math.max(0, v) / dep) * 30, {maximumFractionDigits: 0})} jours`;
  if (k === 'placement') return `Une chute de 35 % coûterait ${euros(v * 0.35, 0)}`;
  if (k === 'pret') {
    const m = l.reduce((a, c) => a + (c.details?.mensualite || 0), 0),
      fin = l
        .map(c => c.details?.fin)
        .filter(Boolean)
        .sort()
        .at(-1);
    return (
      [m && `${euros(m, 0)} par mois`, fin && `jusqu’en ${jour(fin, {month: 'long', year: 'numeric'})}`]
        .filter(Boolean)
        .join(' ') || 'Ce qu’il te reste à rembourser'
    );
  }
  return `${l.length} élément${l.length > 1 ? 's' : ''}`;
}

function repartition() {
  const p = E.patrimoine;
  const T = E.historique_types;
  const avoirs = CLASSES.reduce((a, [k]) => a + Math.max(0, p[k] || 0), 0);
  const i = T.jours.findIndex(j => j >= debutVu());
  const connu = i >= 0 && T.jours.length > 1 && T.jours[i] < E.aujourdhui;
  const parts = CLASSES.filter(([k]) => p[k] > 0).map(([k, nom, c]) =>
    el('i', {style: `flex:${p[k]};background:var(--${c})`, title: `${nom} : ${pct(p[k] / avoirs, 0, false)}`}),
  );
  const classe = ([k, nom, c]) => {
    const v = p[k] || 0;
    const avant = connu ? (T.types[k]?.[i] ?? 0) : null;
    const part = k !== 'pret' && avoirs ? pct(Math.max(0, v) / avoirs, 0, false) : '';
    const comptes = E.comptes.filter(x => x.type === k).sort((a, b) => Math.abs(b.solde || 0) - Math.abs(a.solde || 0));
    return el(
      'details.classe',
      {open: vue.ouverts.has(k), ontoggle: ev => (ev.target.open ? vue.ouverts.add(k) : vue.ouverts.delete(k))},
      el(
        'summary',
        {},
        el('i.pastille', {style: `background:var(--${c})`}),
        el('span.quoi', {}, el('span.nom', {}, nom), el('small', {}, lecture(k))),
        el('span.pc', {}, part),
        el('span.m', {}, montant('classe ' + k, v), avant !== null && el('small', {}, ecartDe(v - avant))),
      ),
      el('div', {}, comptes.map(E.local ? ficheCompte : ligneCompte)),
    );
  };
  return carte(
    null,
    el(
      '.entete',
      {},
      el('h2', {}, 'Où est ton argent'),
      el('span.doux', {}, 'touche une ligne pour ouvrir ses comptes'),
    ),
    el('.part.grande', {role: 'img', ariaLabel: 'Répartition de ce que tu possèdes'}, parts),
    el(
      'div',
      {},
      [...CLASSES, ['pret', 'Prêts', 'cat-autre']].filter(([k]) => E.comptes.some(c => c.type === k)).map(classe),
    ),
  );
}
// Quatre lectures qui mènent chacune à un geste. Une seule phrase par constat.
function diagnostic() {
  const p = E.patrimoine,
    dep = E.essentiel?.depenses || 0,
    plan = E.plan,
    avoirs = CLASSES.reduce((a, [k]) => a + Math.max(0, p[k] || 0), 0),
    l = [];
  if (avoirs <= 0) return null;
  const ligne = (ok, t, d, lien, a) =>
    l.push(
      el(
        'li',
        {},
        el(
          'span',
          {className: 'verdict ' + (ok ? 'bon' : 'moyen')},
          el('i', {'aria-hidden': 'true'}, ok ? '✓' : '~'),
          t,
        ),
        el('span.doux', {}, d),
        lien && el('a.vers', {href: lien}, a),
      ),
    );
  if (dep > 0) {
    const n = plan?.mois || 3,
      tenu = (p.epargne || 0) / dep;
    ligne(
      tenu >= n,
      'Sécurité',
      tenu >= n
        ? `Ton épargne couvre ${nf(tenu, {maximumFractionDigits: 1})} mois de dépenses, au-delà des ${n} visés.`
        : `Il manque ${euros(n * dep - (p.epargne || 0), 0)} pour couvrir ${n} mois de dépenses.`,
      '#plan',
      'Voir mon plan',
    );
    const dort = (p.courant || 0) - (plan?.garde ?? plan?.garde_auto ?? 1.5 * dep);
    ligne(
      dort < 30000,
      'Argent qui dort',
      dort < 30000
        ? 'Rien d’important ne dort sur tes comptes courants.'
        : `${euros(dort, 0)} de trop sur tes comptes courants ne rapportent rien.`,
      dort < 30000 ? null : '#outils/livrets',
      'Comparer les livrets',
    );
  }
  if (p.placement > 0) {
    const x = p.placement / avoirs;
    ligne(
      x <= 0.8,
      'Exposition à la Bourse',
      `${pct(x, 0, false)} de ce que tu possèdes peut baisser du jour au lendemain.`,
      '#outils/choc',
      'Tester une chute',
    );
  }
  if (p.pret) {
    const x = -p.pret / avoirs;
    ligne(
      x <= 1,
      'Dettes',
      x <= 1
        ? `Tu dois ${euros(-p.pret, 0)}, moins que ce que tu possèdes.`
        : `Tu dois ${euros(-p.pret, 0)}, plus que ce que tu possèdes. C’est courant avec un prêt récent.`,
      '#outils/pret',
      'Rembourser ou placer ?',
    );
  }
  return l.length ? carte('Ce que ça veut dire', el('ul.radio', {}, l)) : null;
}

function soldesInconnus() {
  const noms = E.comptes.filter(c => c.solde === null).map(c => c.titre);
  if (!noms.length) return null;
  const texte = `${noms.join(', ')} : solde inconnu, non compté dans le total.`;
  return el(
    'p.rappel',
    {},
    el('span', {}, texte),
    E.local && el('span.doux', {}, 'Ouvre le compte ci-dessous pour le compléter.'),
  );
}

export const patrimoine = () => {
  if (!E.comptes.length) return vide();
  return [
    bloc('tete', () =>
      tete(
        'Patrimoine',
        E.local
          ? mode === 'reel' && el('a.sec', {href: '#reglages/connexions'}, 'Ajouter un compte')
          : mode === 'reel' && boutonSynchro('Synchronisation…'),
      ),
    ),
    bloc('inconnus', soldesInconnus),
    bloc('courbe', courbePatrimoine),
    groupe(
      'colonnes',
      '.principal',
      groupe('gauche', 'div', bloc('repartition', repartition), bloc('prets', prets)),
      groupe(
        'droite',
        'div',
        bloc('diagnostic', diagnostic),
        bloc('maj', () => E.local && mode === 'reel' && miseAJour()),
      ),
    ),
    bloc('projection', () => projection({reglable: true})),
  ];
};
