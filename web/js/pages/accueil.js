import {E, vue} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {jour, maj, euros, pct, nf, reculer, temps, jourRelatif, plusMoins, nomMois} from '../noyau/format.js';
import {lire} from '../noyau/api.js';
import {garde} from '../noyau/reserve.js';
import {jauge, montant, transition} from '../noyau/animation.js';
import {bloc, groupe, remplacer} from '../noyau/rendu.js';
import {dessiner, versOps} from '../noyau/navigation.js';
import {articles, carte, ecartPuce, entete, plusTard, rang, vide} from '../composants/base.js';
import {icone} from '../composants/icones.js';
import {courbes} from '../composants/courbes.js';
import {filDesJours} from '../composants/fil.js';
import {CLASSES, prets} from '../composants/comptes.js';
import {ligneBudget} from '../composants/limites.js';
import {rythmeMois} from '../composants/rythme.js';
import {mesSujets, urlSujets} from './actus.js';
import {bandeauMarches} from './bourse.js';
import {lirePlan} from './plan.js';
import {courbePatrimoine} from './patrimoine.js';

function detailAlerte(a) {
  return {
    decouvert: () =>
      `À ton rythme actuel, ton solde passerait sous zéro le ${jour(a.date)}, jusqu'à ${euros(a.montant, 0)}.`,
    hausse: () => `${euros(a.avant)} avant, ${euros(a.montant)} maintenant.`,
    double: () =>
      `${a.nom} : ${euros(a.montant)} prélevés deux fois autour du ${jour(a.date)}. Normal si tu as payé deux fois ; sinon, ouvre l’opération en trop pour la supprimer.`,
    inhabituel: () => `${a.nom} : ${euros(a.montant)} le ${jour(a.date)}.`,
    ancien: () => `Il date du ${jour(a.date)}. À refaire dans Patrimoine.`,
    panne: () =>
      `Dernière lecture réussie le ${jour(a.date)}. Synchronise ou reconnecte la banque : d’ici là, tes chiffres sont incomplets.`,
    change: () =>
      `Le taux ${a.devise} n’est pas encore reçu : ce compte n’entre dans aucun total. L’app réessaie toute seule.`,
    source: () =>
      ({
        format: `L’app n’arrive plus à lire cette source : elle a sans doute changé. Tes soldes ne bougent pas en attendant une mise à jour de l’app.`,
        acces: 'Reconnecte cette banque dans Réglages. D’ici là, tes chiffres sont incomplets.',
        douteux:
          'Un montant lu était peu crédible : il n’a pas été enregistré. Relance la lecture dans Patrimoine pour le vérifier.',
      })[a.genre] || `${a.date ? `Dernière lecture réussie le ${jour(a.date)}. ` : ''}Tes derniers soldes sont gardés.`,
    session: () => `À refaire avant le ${jour(a.date)} dans Réglages.`,
  }[a.type]();
}

// Prochaines étapes : chaque conseil dit d'où vient son chiffre.
const CONSEILS = {
  trier: c => [
    `${pct(c.part, 0, false)} de tes dépenses ne sont pas classées`,
    `${c.n} marchands ou virements à reconnaître. Tant que c’est le cas, les moyennes et le graphe de flux restent approximatifs.`,
    'Trier maintenant',
    '#trier',
  ],
  matelas: c => [
    `Ton épargne couvre ${nf(c.mois, {maximumFractionDigits: 1})} mois de dépenses`,
    `Un repère courant est de 3 mois avant d’investir. Il manque environ ${euros(c.manque, 0)}, d’après tes livrets et tes dépenses moyennes.`,
    'Calculer mon matelas',
    '#outils/securite',
  ],
  dort: c => [
    `${euros(c.montant, 0)} dorment sur tes comptes courants`,
    `C’est ce qui dépasse un mois et demi de dépenses. Sur un Livret A à ${nf(c.taux * 100, {maximumFractionDigits: 2})} %, cela rapporterait environ ${euros(c.gain, 0)} par an.`,
    'Comparer les livrets',
    '#outils/livrets',
  ],
  frais: c => [
    `Tes banques t’ont pris ${euros(c.an, 0)} de frais en un an`,
    'Une partie s’évite souvent.',
    'Voir lesquels',
    '#budget/reguliers',
  ],
  abos: c => [
    `Tes abonnements coûtent ${euros(c.an, 0)} par an`,
    `${c.n} paiement(s) régulier(s) classé(s) en abonnement.`,
    'Les voir',
    '#budget/reguliers',
  ],
};

// ---------- Accueil ----------
function aFaire() {
  const l = [
    ...E.alertes
      .filter(a => a.niveau !== 'info')
      .map(a => [
        a.titre,
        detailAlerte(a),
        ['session', 'panne', 'source'].includes(a.type)
          ? '#reglages/connexions'
          : a.type === 'hausse'
            ? '#budget/reguliers'
            : '#budget',
        'Voir',
        a.niveau === 'grave',
      ]),
    ...E.conseils
      .filter(c => !E.plan || !['matelas', 'dort'].includes(c.type))
      .map(c => {
        const [t, d, a, h] = CONSEILS[c.type](c);
        return [t, d, h, a];
      }),
    ...E.alertes
      .filter(a => a.niveau === 'info')
      .map(a => [a.titre, detailAlerte(a), a.type === 'ancien' ? '#patrimoine' : '#operations', 'Voir']),
  ];
  const li = ([t, d, h, a, grave]) =>
      el('li', {}, el('strong', {className: grave ? 'moins' : ''}, t), el('p', {}, d), el('a.vers', {href: h}, a)),
    ul = el('ul.conseils', {}, l.slice(0, 2).map(li)),
    reste = l.slice(2);
  return l.length
    ? carte(
        'À regarder',
        ul,
        reste.length
          ? el(
              'button.lien',
              {
                type: 'button',
                onclick: ev => {
                  ul.append(...reste.map(li));
                  ev.currentTarget.remove();
                },
              },
              `Voir ${reste.length} de plus`,
            )
          : null,
      )
    : null;
}

// Le haut de l'accueil répond à une seule question : combien je peux dépenser, et jusqu'à quand ?
// Parcourir le fil des jours change le grand chiffre ; le reste ne bouge pas. Le calcul se déplie.
function resteAVivre() {
  const v = E.vie;
  if (!v.possible)
    return carte('Il manque ton solde', el('p', {}, 'Indique-le dans Patrimoine pour calculer ton reste à vivre.'));
  const fin = v.reste - v.rythme * v.jours; // ce qu'il restera au rythme habituel
  const [avis, genre] =
    fin < 0
      ? ['À ce rythme, ça ne passe pas', 'moins']
      : v.rythme > 0.8 * v.par_jour
        ? ['Ça passe, mais juste', 'juste']
        : ['Tu es large', ''];
  const chiffre = montant('reste', v.reste);
  const grand = el('div', {className: 'geant' + (v.reste < 0 ? ' moins' : '')}, chiffre);
  const quand = el('p.sous', {});
  const repos = () => `Reste à vivre jusqu’au ${jour(v.horizon)}`;
  quand.append(repos());
  let geste = 0;
  const parcourir = j => {
    const moi = ++geste;
    grand.classList.toggle('moins', (j ? j.libre : v.reste) < 0);
    if (j) {
      vu = j.libre;
      chiffre.replaceChildren(euros(j.libre, 0));
      quand.replaceChildren(
        `Le ${jour(j.date)}`,
        ...(j.paiements.length
          ? j.paiements.map(r => el('b', {}, ` · ${r.nom} ${euros(-r.montant, 0)}`))
          : [', à ton rythme habituel']),
      );
      return;
    }
    quand.replaceChildren(repos());
    const de = vu;
    transition(
      t => moi === geste && chiffre.replaceChildren(euros(t === 1 ? v.reste : Math.round(de + (v.reste - de) * t), 0)),
      () => moi === geste && chiffre.isConnected,
    );
  };
  let vu = v.reste;
  return el(
    '.reste',
    {},
    grand,
    quand,
    E.courbe && filDesJours(parcourir),
    el(
      'p.phrase',
      {},
      el('b', {className: genre}, avis),
      ' : ',
      montant('par jour', Math.max(0, v.par_jour)),
      ` par jour, contre ${euros(v.rythme, 0)} d’habitude.`,
    ),
    v.reste < 0 && el('p', {}, 'Les paiements prévus dépassent ce que tu as.'),
    !E.invite && el('a.vers', {href: '#outils/achat'}, 'Tester un achat'),
    el(
      'details.calcul',
      {},
      el('summary', {}, 'Comment c’est calculé'),
      el(
        'dl.detail',
        {},
        calculDuReste().map(([nom, valeur]) => el('div', {}, el('dt', {}, nom), el('dd', {}, valeur))),
      ),
      E.courbe && courbeDuSolde(fin),
      el(
        'p.doux',
        {},
        'Le fil et la courbe suivent tes semaines habituelles, sans gros achat ni rentrée imprévue. ',
        el('a', {href: '#budget/reguliers'}, 'À venir'),
        ' compte aussi ceux-là, en moyenne sur 6 mois : les deux estimations peuvent donc différer un peu.',
      ),
    ),
  );
}
const calculDuReste = () => [
  ['Sur tes comptes courants', euros(E.vie.solde, 0)],
  ...E.vie.a_venir.map(r => [`${r.nom}, vers le ${jour(r.prochain)}`, '− ' + euros(-r.montant, 0)]),
  ['Reste à vivre', euros(E.vie.reste, 0)],
];
function courbeDuSolde(fin) {
  const points = l => l.map(x => [temps(x[0]), x[1]]);
  const estimation = `Estimation : ${euros(fin, 0)} le ${jour(E.vie.horizon)}`;
  return courbes({
    nom: 'Solde des comptes courants',
    zero: true,
    hauteur: 190,
    format: x => euros(x, 0),
    series: [
      {nom: 'Solde de tes comptes courants', couleur: 'var(--cat-1)', pts: points(E.courbe.passe)},
      {nom: estimation, couleur: 'var(--cat-2)', tirets: true, pts: points(E.courbe.futur)},
    ],
  });
}

function depensesDuMois() {
  const max = Math.max(1, ...E.depenses.map(c => c.total));
  const precision = E.habitude ? 'par rapport à d’habitude' + (E.en_cours ? ', à la même date' : '') : '';
  const categorie = c =>
    el(
      'button.barre',
      {onclick: () => versOps(c.nom, '', E.mois)},
      icone(c.nom),
      el('span.nom', {}, c.nom),
      el('span.m', {}, montant('categorie ' + c.nom, c.total)),
      el('.rail', {}, jauge('part ' + c.nom, (100 * c.total) / max)),
    );
  return carte(
    null,
    entete('Dépensé en ' + jour(E.mois + '-01', {month: 'long'}), '#budget', 'Budget'),
    el('.moyen', {}, montant('depense', E.total), ' ', ecartPuce(E.total, E.habitude)),
    el('p.sous', {style: 'margin-bottom:8px'}, precision),
    rythmeMois(170),
    el('.deux-col', {}, E.depenses.slice(0, 4).map(categorie)),
  );
}

function etapeDuPlan() {
  const x = lirePlan();
  if (!x) return null;
  const fini = x.i < 0;
  const franchies = x.l.filter(e => e.ok).length;
  return el(
    'a.carte-plan',
    {href: '#plan'},
    el('small', {}, fini ? 'Ton plan' : `Ta prochaine étape · ${franchies} sur ${x.l.length} franchies`),
    el('strong', {}, fini ? 'Tout est en place, continue comme ça' : x.ici.titre),
    el('span.vers', {}, 'Voir mon plan'),
  );
}

function dernieresOperations() {
  const rangee = o =>
    rang(
      o.cat,
      o.nom,
      `${jourRelatif(o.date)} · ${o.compte}`,
      el('span', {className: o.montant > 0 ? 'plus' : ''}, plusMoins(o.montant)),
      () => versOps('', o.nom),
    );
  const l = E.operations.slice(0, 5);
  return carte(
    null,
    entete('Dernières opérations', '#operations', 'Tout voir'),
    l.length ? l.map(rangee) : el('p.doux', {}, 'Aucune opération ce mois-ci.'),
  );
}

function resumePatrimoine() {
  const p = E.patrimoine;
  const h = E.historique;
  const inconnus = E.comptes.filter(c => c.solde === null).length;
  const parts = CLASSES.filter(([k]) => p[k] > 0);
  const avoirs = parts.reduce((a, [k]) => a + p[k], 0);
  const avant = h.filter(x => x[0] <= reculer(28)).at(-1) || (h.length > 1 ? h[0] : null); // il y a un mois, ou le plus ancien
  const evolution = () => {
    const ecart = p.total - avant[1];
    const texte = (ecart >= 0 ? '+' : '−') + euros(Math.abs(ecart), 0);
    return [el('span', {className: 'var ' + (ecart < 0 ? 'moins' : 'plus')}, texte), ` depuis le ${jour(avant[0])}`];
  };
  const barre = parts.map(([k, nom, c]) =>
    el('i', {style: `flex:${p[k]};background:var(--${c})`, title: `${nom} : ${pct(p[k] / avoirs, 0, false)}`}),
  );
  const ligne = (nom, valeur, c) =>
    el(
      'a',
      {href: '#patrimoine'},
      el('i.pastille', {style: `background:var(--${c})`}),
      el('span', {}, nom),
      el('b', {}, montant('classe ' + nom, valeur)),
    );
  return carte(
    null,
    el('.entete', {}, el('h2.sur', {}, 'Patrimoine net'), el('a.vers', {href: '#patrimoine'}, 'Détail')),
    el('.moyen.fort', {}, montant('patrimoine', p.total)),
    el(
      'p.sous',
      {},
      avant ? evolution() : 'Dettes déduites',
      inconnus ? ` · ${inconnus} compte(s) sans solde connu` : '',
    ),
    el('.part', {role: 'img', ariaLabel: 'Répartition de tes avoirs'}, barre),
    el(
      '.parts',
      {},
      parts.map(([k, nom, c]) => ligne(nom, p[k], c)),
      p.pret ? ligne('Reste à rembourser', p.pret, 'cat-autre') : null,
    ),
  );
}

function echeances() {
  const rangee = r => {
    const categorie = r.cat || E.regulieres.find(x => x.nom === r.nom)?.cat;
    return rang(categorie, r.nom, 'vers le ' + jour(r.prochain), euros(-r.montant), () => versOps('', r.nom));
  };
  const l = E.vie.a_venir.slice(0, 5);
  return carte(
    null,
    entete('Prochains paiements', '#budget/reguliers', 'Tous'),
    l.length ? l.map(rangee) : el('p.doux', {}, 'Rien de prévu d’ici là.'),
  );
}

function limites() {
  const zone = el('div');
  const noms = () => Object.keys(E.budgets);
  const lister = ouverte =>
    remplacer(
      zone,
      noms().map(n => ligneBudget(n, ouverte === n, lister)),
    );
  lister();
  const rien = el('p.doux', {}, 'Fixe une limite dans Budget pour la suivre ici.');
  return carte(null, entete('Mes limites', '#budget', 'Budget'), noms().length ? zone : rien);
}

function objectifs() {
  const ligne = o =>
    el(
      'div',
      {style: 'margin-bottom:16px'},
      el(
        '.outils.entre',
        {style: 'margin:0 0 4px'},
        el('strong', {}, o.nom),
        el('span.doux', {}, `${euros(o.deja, 0)} sur ${euros(o.cible, 0)}`),
      ),
      el('.rail', {}, jauge('objectif ' + o.id, (100 * o.deja) / o.cible, {style: 'background:var(--cat-3)'})),
    );
  return carte(
    null,
    entete('Objectifs', '#plan', 'Gérer'),
    E.objectifs.length ? E.objectifs.map(ligne) : el('p.doux', {}, 'Aucun objectif pour l’instant.'),
  );
}

const marches = () => el('div', {}, entete('Marchés', '#bourse', 'Bourse'), bandeauMarches());

function actusPourToi() {
  const sujets = mesSujets();
  return carte(
    null,
    entete('Actus pour toi', '#actus', 'Toutes'),
    sujets.length
      ? plusTard(lire(urlSujets(sujets)), l => articles(l.slice(0, 4)), 220)
      : el('p.doux', {}, 'Choisis tes sujets dans Actus.'),
  );
}

// ---------- La page : des blocs au choix ----------
// [nom, colonne, affiché d'office, pour un invité aussi, contenu]. Le reste à vivre est toujours là, en premier.
const BLOCS = {
  depenses: ['Dépenses du mois', 'large', true, true, depensesDuMois],
  plan: ['Prochaine étape', 'etroite', true, false, etapeDuPlan],
  ops: ['Dernières opérations', 'large', true, true, dernieresOperations],
  patrimoine: ['Patrimoine', 'etroite', true, true, resumePatrimoine],
  conseils: ['À regarder', 'etroite', true, false, aFaire],
  echeances: ['Prochains paiements', 'etroite', false, true, echeances],
  limites: ['Mes limites', 'etroite', false, false, limites],
  evolution: ['Courbe du patrimoine', 'large', false, false, () => courbePatrimoine()],
  pret: ['Mon prêt', 'etroite', false, true, () => prets()],
  objectifs: ['Objectifs', 'etroite', false, false, objectifs],
  marches: ['Marchés', 'haut', false, false, marches],
  actus: ['Actus pour toi', 'large', false, false, actusPourToi],
};
const possibles = () => Object.keys(BLOCS).filter(k => !E.invite || BLOCS[k][3]);
const defaut = () => possibles().filter(k => BLOCS[k][2]);
const choisis = () => (garde('accueil') || defaut()).filter(k => possibles().includes(k));

export const accueil = () => {
  if (!E.comptes.length) return vide();
  const l = choisis();
  const colonne = nom =>
    possibles()
      .filter(k => l.includes(k) && BLOCS[k][1] === nom)
      .map(k => bloc(k, BLOCS[k][4]));
  const etroite = colonne('etroite');
  return [
    bloc('tete', enTete),
    bloc('reglages', () => vue.perso && reglages()),
    bloc('reste', resteAVivre),
    ...colonne('haut'),
    groupe(
      etroite.length ? 'colonnes' : 'colonne',
      etroite.length ? '.principal' : 'div',
      groupe('large', 'div', ...colonne('large')),
      etroite.length && groupe('etroite', 'div', ...etroite),
    ),
  ];
};

function enTete() {
  const basculer = () => {
    vue.perso = !vue.perso;
    dessiner();
  };
  const bouton = el(
    'button.lien',
    {type: 'button', 'aria-expanded': vue.perso, onclick: basculer},
    vue.perso ? 'Terminé' : 'Personnaliser',
  );
  const date = maj(jour(E.aujourdhui, {weekday: 'long', day: 'numeric', month: 'long'}));
  return el('.tete.du-jour', {}, el('h1', {}, date), !E.en_cours && el('span.puce', {}, nomMois(E.mois)), bouton);
}
function reglages() {
  const l = choisis();
  const garder = liste => {
    garde('accueil', liste);
    dessiner();
  };
  const puce = k =>
    el(
      'button.puce-f',
      {
        type: 'button',
        'aria-pressed': l.includes(k),
        onclick: () => garder(l.includes(k) ? l.filter(x => x !== k) : [...l, k]),
      },
      (l.includes(k) ? '✓ ' : '+ ') + BLOCS[k][0],
    );
  return carte(
    'Compose ton accueil',
    el('p.doux', {}, 'Clique pour afficher ou cacher un bloc. Ton choix est gardé.'),
    el(
      '.puces-f',
      {role: 'group', ariaLabel: 'Blocs de l’accueil'},
      possibles().map(puce),
      el('button.lien', {type: 'button', onclick: () => garder(defaut())}, 'Remettre par défaut'),
    ),
  );
}
