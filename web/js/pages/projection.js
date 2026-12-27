import {E, masque, vue} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {anMois, dans, euros, pct, nf} from '../noyau/format.js';
import {envoyer, panne} from '../noyau/api.js';
import {montant} from '../noyau/animation.js';
import {charger, dessiner} from '../noyau/navigation.js';
import {dire} from '../composants/message.js';
import {chiffre, carte, segments} from '../composants/base.js';
import {courbes} from '../composants/courbes.js';
import {PS, PFU} from './outils/simulateurs.js';

// ---------- Projection : 1 500 avenirs possibles tirés au sort, toujours les mêmes tirages pour que seul ton réglage change ----------
const TIRAGES = (() => {
  let g;
  const N = 1500,
    A = 40;
  return () => {
    if (g) return g;
    let a = 20260801;
    const u = () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    g = {N, z: new Float64Array(N * A)};
    for (let i = 0; i < N * A; i++) g.z[i] = Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
    return g;
  };
})();

const HYP = {croissance: 0.04, secousses: 0.16, frais: 0.003};

// Tout est en euros d'aujourd'hui : un livret suit à peu près l'inflation, les actions font mieux en moyenne mais bougent beaucoup.
// Ce qu'il reste une fois vendu : impôt sur le gain seulement, au tarif d'un PEA (plus lourd avant 5 ans).
const net = (x, mis, ans) => x - Math.max(0, x - mis) * (ans >= 5 ? PS : PFU);

export function avenirs(depart, mensuel, annees, part) {
  const {N, z} = TIRAGES(),
    v = new Float64Array(N).fill(depart),
    res = [[0, depart, depart, depart]],
    base = Math.log(1 + HYP.croissance - HYP.frais);
  for (let a = 0; a < annees; a++) {
    for (let i = 0; i < N; i++) {
      const r = part * (Math.exp(base + HYP.secousses * z[a * N + i]) - 1);
      v[i] = v[i] * (1 + r) + 12 * mensuel * (1 + r / 2);
    }
    const t = Float64Array.from(v).sort();
    const mis = depart + 12 * mensuel * (a + 1);
    res.push([a + 1, ...[(N * 0.1) | 0, N >> 1, (N * 0.9) | 0].map(k => net(t[k], mis, a + 1))]);
  }
  const verse = depart + 12 * mensuel * annees;
  let sous = 0;
  for (const x of v) if (net(x, verse, annees) < verse) sous++;
  return {res, verse, sous: sous / N};
}

// Les paliers ronds qui donnent un cap : le prochain au-dessus de ce que tu as.
const PALIERS = [1e3, 2.5e3, 5e3, 1e4, 2.5e4, 5e4, 1e5, 1.5e5, 2e5, 3e5, 5e5, 7.5e5, 1e6, 2e6, 5e6].map(x => x * 100);

const PARTS = [
  ['0', 'Livrets'],
  ['0.3', 'Prudent'],
  ['0.6', 'Équilibré'],
  ['0.9', 'Dynamique'],
];
const DUREES = [
  ['5', '5 ans'],
  ['10', '10 ans'],
  ['20', '20 ans'],
  ['30', '30 ans'],
];

// ---------- L'effort : ce qui est mis de côté chaque mois ----------
export const effortDe = p => p.effort ?? Math.max(0, Math.round(p.marge / 1000) * 1000);
let minuteur;
export function garderPlan(d) {
  clearTimeout(minuteur);
  const enregistrer = async () => {
    try {
      await envoyer('plan', d);
      await charger(true);
    } catch (e) {
      dire(panne(e));
    }
  };
  minuteur = setTimeout(enregistrer, 500);
}
// Le curseur va jusqu'à deux fois ce qui reste d'ordinaire, arrondi à 50 €.
export const effortMax = p => Math.max(30000, Math.ceil(Math.max(p.marge * 2, effortDe(p) * 1.5) / 5000) * 5000);

// ---------- Le bloc « Où tu vas » ----------
// La page Plan a son propre curseur : elle prévient la projection à l'écran par projeterEffort.
export let projeterEffort = () => {};

export function projection({reglable = false} = {}) {
  const p = E.plan;
  if (!p) return null;
  const depart = p.epargne + p.placement;
  const risque = vue.risque ?? risqueActuel(p, depart);
  const zone = el('div');
  const affiche = el('b');
  let effort = effortDe(p);
  const voir = () => {
    affiche.textContent = euros(effort, 0);
    zone.replaceChildren(...resultat({depart, effort, annees: +vue.annees, part: +risque}));
  };
  projeterEffort = v => {
    effort = v;
    voir();
  };
  voir();

  const regler = cle => k => {
    vue[cle] = k;
    dessiner();
  };
  const curseur = el('input', {
    type: 'range',
    min: 0,
    max: effortMax(p),
    step: 1000,
    value: effort,
    ariaLabel: 'Montant mis de côté chaque mois',
    oninput: ev => {
      projeterEffort(+ev.target.value);
      garderPlan({effort});
    },
  });
  return carte(
    null,
    el(
      '.entete',
      {},
      el('h2', {}, 'Où tu vas'),
      el(
        '.outils',
        {style: 'margin:0'},
        segments(DUREES, vue.annees, regler('annees'), 'Durée'),
        segments(PARTS, risque, regler('risque'), 'Répartition'),
      ),
    ),
    reglable && el('label.effort', {}, el('span', {}, 'Si je mets de côté ', affiche, ' par mois'), curseur),
    zone,
    el('details.calcul', {}, el('summary', {}, 'Comment c’est calculé'), el('p.doux', {}, METHODE)),
  );
}
// Sans choix de ta part, la répartition la plus proche de la tienne.
function risqueActuel(p, depart) {
  const reel = depart ? p.placement / depart : 0;
  return PARTS.map(x => x[0]).sort((a, b) => Math.abs(a - reel) - Math.abs(b - reel))[0];
}

function resultat({depart, effort, annees, part}) {
  const {res, verse, sous} = avenirs(depart, effort, annees, part);
  const [, bas, milieu, haut] = res.at(-1);
  const quand = an => dans(12 * an);
  const incertain = part > 0;
  const fourchette = incertain
    ? ['entre ', montant('projection bas', bas), ' et ', montant('projection haut', haut)]
    : ['environ ', montant('projection', milieu)];
  const risque = incertain
    ? ` Risque d’avoir moins que ça à la fin : ${pct(sous, 0, false)}.`
    : ' Un livret protège à peu près de l’inflation, sans plus.';
  return [
    el(
      'p.phrase',
      {},
      `Dans ${annees} ans, tu aurais `,
      el('b', {}, fourchette),
      incertain ? ' dans 8 cas sur 10, impôts déduits.' : ', sans surprise.',
    ),
    el('p.doux', {}, `Tu aurais mis ${euros(verse, 0)}, avec ce que tu as déjà.${risque}`),
    masque ? '' : el('.chiffres.reperes', {}, reperes({depart, effort, annees, part})),
    courbes({
      nom: 'Projection de ton épargne',
      hauteur: 280,
      zero: true,
      format: x => euros(x, 0),
      date: anMois,
      bande: incertain ? res.map(([an, b, , h]) => [quand(an), b, h]) : null,
      series: [
        {nom: 'Au milieu', couleur: 'var(--cat-1)', pts: res.map(r => [quand(r[0]), r[2]])},
        {
          nom: 'Ce que tu as mis',
          couleur: 'var(--cat-2)',
          tirets: true,
          pts: res.map(r => [quand(r[0]), depart + 12 * effort * r[0]]),
        },
      ],
    }),
  ];
}
function reperes({depart, effort, annees, part}) {
  const long = avenirs(depart, effort, 40, part).res;
  const but = PALIERS.find(x => x > depart * 1.15);
  const an = but && long.find(r => r[2] >= but)?.[0];
  const plus = avenirs(depart, effort + 5000, annees, part).res.at(-1)[2] - long[annees][2];
  const annee =
    an &&
    anMois(dans(12 * an))
      .split(' ')
      .at(-1);
  return [
    an && chiffre('vers ' + annee, `tu passerais ${euros(but, 0)}, dans le scénario du milieu`),
    chiffre('+' + euros(plus, 0), `au bout de ${annees} ans si tu ajoutes 50 € par mois`),
  ];
}

const METHODE = `L’app imagine 1 500 avenirs et garde les 8 du milieu sur 10. Tout est en euros d’aujourd’hui. Hypothèses : les actions rapportent ${nf(HYP.croissance * 100)} % par an de plus que l’inflation, avec des secousses de ${nf(HYP.secousses * 100)} % par an et ${nf(HYP.frais * 100)} % de frais ; les livrets suivent l’inflation. Part en actions : 30 % en prudent, 60 % en équilibré, 90 % en dynamique. L’impôt sur les gains est déduit au tarif d’un PEA (${nf(PS * 100)} % après 5 ans). L’avenir réel peut sortir de la zone.`;
