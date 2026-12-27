import {E, vue} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {euros, pct, centimes, jour, temps} from '../noyau/format.js';
import {montant} from '../noyau/animation.js';
import {dessiner, versOps} from '../noyau/navigation.js';
import {bloc, groupe} from '../noyau/rendu.js';
import {carte, rang, segments} from '../composants/base.js';
import {courbes} from '../composants/courbes.js';

// ---------- À venir : les prochains mois, ce qui part et ce qui arrive tout seul ----------
export const reguliers = () => [
  bloc('trois-mois', troisMois),
  groupe(
    'colonnes',
    '.principal',
    groupe('gauche', 'div', bloc('sorties', paiements)),
    groupe(
      'droite',
      'div',
      bloc('total', totalParMois),
      bloc('frais', fraisBanque),
      bloc('arreter', () => !E.invite && arreter(sorties())),
      bloc('rentrees', () => {
        const l = E.regulieres.filter(r => r.montant > 0);
        return l.length > 0 && carte('Ce qui arrive tout seul', lignes(l));
      }),
    ),
  ),
];
const sorties = () => E.regulieres.filter(r => r.montant < 0);

function lignes(l) {
  const parDate = (a, b) => a.prochain.localeCompare(b.prochain);
  const parMontant = (a, b) => Math.abs(b.montant) - Math.abs(a.montant);
  return [...l].sort(vue.triReguliers === 'date' ? parDate : parMontant).map(r => {
    const parAn = `${euros((Math.abs(r.montant) * 12) / r.pas, 0)} par an`;
    const rythme = r.pas === 12 ? 'une fois par an' : (r.pas > 1 ? `tous les ${r.pas} mois · ` : '') + parAn;
    const detail = `vers le ${jour(r.prochain)} · ${rythme}`;
    return rang(r.cat, r.nom, detail, euros(Math.abs(r.montant)), () => versOps('', r.nom));
  });
}
function paiements() {
  const l = sorties();
  const ordres = [
    ['date', 'Par date'],
    ['montant', 'Par montant'],
  ];
  const trier = k => {
    vue.triReguliers = k;
    dessiner();
  };
  const rien = 'Il faut 3 mois d’opérations pour les repérer, et deux ans pour un paiement annuel.';
  return carte(
    null,
    el('.entete', {}, el('h2', {}, 'Ce qui part tout seul'), segments(ordres, vue.triReguliers, trier, 'Ordre')),
    el('div', {}, l.length ? lignes(l) : el('p.doux', {}, rien)),
  );
}
function totalParMois() {
  const total = -sorties().reduce((a, r) => a + r.montant / r.pas, 0);
  return carte(
    null,
    el('h2.sur', {}, 'Total par mois'),
    el('.geant', {}, montant('total', total)),
    el('p.sous', {}, `soit ${euros(total * 12, 0)} par an`),
  );
}

// ---------- Et si j'arrêtais cet abonnement ? ----------
function arreter(sorties) {
  const l = sorties
    .filter(r => ['Abonnements', 'Télécom', 'Jeux et loisirs'].includes(r.cat))
    .sort((a, b) => a.montant - b.montant)
    .slice(0, 10);
  if (!l.length) return null;
  const stop = new Set(),
    res = el('div', {ariaLive: 'polite'});
  const voir = () => {
    const m = -[...stop].reduce((a, r) => a + r.montant / r.pas, 0);
    res.replaceChildren(
      ...(m
        ? [
            el('.geant', {}, euros(m * 12, 0)),
            el(
              'p.sous',
              {},
              `gardés par an${E.plan && E.plan.marge > 0 ? `, soit ${pct(m / E.plan.marge, 0, false)} d’épargne en plus chaque mois` : ''}`,
            ),
          ]
        : []),
    );
  };
  return carte(
    'Et si j’arrêtais ?',
    el('p.doux', {}, 'Coche pour voir. Rien n’est résilié.'),
    l.map(r =>
      el(
        'button.arret',
        {
          type: 'button',
          'aria-pressed': false,
          onclick: ev => {
            const oui = !stop.has(r),
              b = ev.currentTarget;
            oui ? stop.add(r) : stop.delete(r);
            b.setAttribute('aria-pressed', oui);
            b.querySelector('.coche').textContent = oui ? '✓' : '';
            voir();
          },
        },
        el('span.coche'),
        el('span.n', {}, r.nom),
        el('b', {}, euros(-r.montant) + (r.pas === 12 ? ' par an' : r.pas > 1 ? ` tous les ${r.pas} mois` : '')),
      ),
    ),
    res,
  );
}

// ---------- Les trois prochains mois ----------
function troisMois() {
  const p = E.previsions;
  if (!p) return null;
  const zone = el('div'),
    fin = p.pts.at(-1)[0],
    montant = el('input', {name: 'imprevu', inputMode: 'decimal', autocomplete: 'off', placeholder: 'ex. 400'}),
    quand = el('input', {name: 'quand', type: 'date', min: E.aujourdhui, max: fin, value: p.pts[30][0]}),
    sens = el(
      'select',
      {name: 'sens'},
      el('option', {value: '-1'}, 'Une dépense'),
      el('option', {value: '1'}, 'Une rentrée'),
    );
  const voir = () => {
    const x = (centimes(montant.value) || 0) * +sens.value,
      apres = v => (quand.value && v[0] >= quand.value ? x : 0),
      pts = p.pts.map(v => [v[0], ...v.slice(1).map(y => y + apres(v))]);
    const bas = pts.reduce((a, v) => (v[1] < a[1] ? v : a)),
      rouge = pts.find(v => v[1] < 0),
      risque = !rouge && pts.find(v => v[2] < 0),
      etat = rouge
        ? ['mauvais', '!', 'Découvert à prévoir']
        : risque
          ? ['moyen', '~', 'Ça peut être juste']
          : ['bon', '✓', 'Ça passe'];
    zone.replaceChildren(
      el(
        '.entete',
        {},
        el('h2.sur', {}, 'Tes 3 prochains mois'),
        el('span', {className: 'verdict ' + etat[0]}, el('i', {'aria-hidden': 'true'}, etat[1]), etat[2]),
      ),
      el(
        'p.phrase',
        {},
        rouge
          ? ['Tu passerais sous zéro vers le ', el('b.moins', {}, jour(rouge[0])), '.']
          : [
              'Au plus bas, il te resterait environ ',
              el('b', {}, euros(bas[1], 0)),
              bas[0] === E.aujourdhui ? ', comme aujourd’hui.' : ` vers le ${jour(bas[0])}.`,
            ],
      ),
      courbes({
        nom: 'Solde prévu de tes comptes courants',
        zero: true,
        hauteur: 220,
        format: v => euros(v, 0),
        bande: pts.map(v => [temps(v[0]), v[2], v[3]]),
        series: [
          {
            nom: x ? 'Avec ce changement' : 'Solde estimé',
            couleur: 'var(--cat-1)',
            pts: pts.map(v => [temps(v[0]), v[1]]),
          },
          x
            ? {nom: 'Sans', couleur: 'var(--cat-autre)', tirets: true, pts: p.pts.map(v => [temps(v[0]), v[1]])}
            : {pts: []},
        ],
      }),
    );
  };
  for (const c of [montant, quand, sens]) c.oninput = voir;
  voir();
  return carte(
    null,
    zone,
    el(
      '.essai',
      {},
      el('label', {}, 'Et si j’ajoutais…', sens),
      el('label', {}, 'Montant (€)', montant),
      el('label', {}, 'Le', quand),
    ),
    el(
      'details.calcul',
      {},
      el('summary', {}, 'Comment c’est calculé'),
      el(
        'p.doux',
        {},
        `On part de ton solde, on retire tes paiements réguliers à leur date et environ ${euros(p.rythme, 0)} par mois d’autres dépenses, ta moyenne des 6 derniers mois.`,
        p.variables
          ? ` On ajoute environ ${euros(p.variables, 0)} par mois de rentrées sans date fixe, sur la même période.`
          : '',
        p.essais >= 8
          ? ` L’app a refait cette prévision à ${p.essais} dates passées, sans connaître la suite : la zone claire couvre le pire écart trouvé, avec une marge. La réalité peut quand même en sortir, surtout après un mois.`
          : ' La zone claire est une estimation large : il faut plus d’historique pour la régler.',
        ' Les virements ponctuels vers ton épargne ne sont pas prévus.',
      ),
    ),
  );
}

// ---------- Ce que les banques prélèvent ----------
const GENRES_FRAIS = {
  inactivite: [
    'Carte pas assez utilisée',
    'S’en servir régulièrement suffit souvent : vérifie la condition de ton offre.',
  ],
  cotisation: [
    'Cotisation de compte ou de carte',
    'Des offres sans cotisation existent. Tu peux aussi demander un geste.',
  ],
  etranger: ['Paiements hors zone euro', 'Certaines cartes n’en prennent pas : choisis-la avant de payer.'],
  decouvert: ['Découvert et incidents', 'Une alerte de solde bas aide à les éviter.'],
};

function fraisBanque() {
  const f = E.frais_banque;
  if (!f?.total) return null;
  return carte(
    null,
    el('h2.sur', {}, 'Frais bancaires en 12 mois'),
    el('.geant', {}, euros(f.total, 0)),
    el(
      'ul.radio',
      {},
      f.detail.map(x =>
        el(
          'li',
          {},
          el(
            '.outils.entre',
            {style: 'margin:0;width:100%'},
            el('strong', {}, GENRES_FRAIS[x.genre][0]),
            el('b', {}, euros(x.total)),
          ),
          el('span.doux', {}, `${x.compte} · ${x.n} fois. ${GENRES_FRAIS[x.genre][1]}`),
        ),
      ),
    ),
  );
}
