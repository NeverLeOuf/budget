import {el, calme} from '../noyau/dom.js';
import {jour, LONG, pct, prix, nf, iso, borne, grand, ilya} from '../noyau/format.js';
import {lire, envoyer} from '../noyau/api.js';
import {remplacer} from '../noyau/rendu.js';
import {allerTitre} from '../noyau/navigation.js';
import {agir, dire} from '../composants/message.js';
import {plusTard, articles, carte, champ, vues, segments} from '../composants/base.js';
import {rechercheTitre} from '../composants/recherche-titre.js';
import {courbes} from '../composants/courbes.js';
import {barres} from '../composants/barres.js';

export function ficheTitre(symbole) {
  return [
    el('.outils.entre', {}, el('a.vers.retour', {href: '#bourse'}, 'Bourse'), rechercheTitre(allerTitre)),
    plusTard(lire('/api/titre?s=' + encodeURIComponent(symbole)), d => fiche(d), 560),
  ];
}

const DUREES = {30: '1 mois', 182: '6 mois', 365: '1 an', 1826: '5 ans', 3650: '10 ans'};

function fiche(d) {
  const i = d.indicateurs,
    r = d.ratios,
    zone = el('div'),
    presse = el('div'),
    titrePresse = el('h2', {}, 'Dans la presse'),
    devise = d.devise;
  let duree = 365,
    vue = 'cours',
    moyennes = false,
    aller = () => {};
  const ouvrirPresse = j => {
    titrePresse.textContent = j ? `Autour du ${jour(j, LONG)}` : 'Dans la presse';
    presse.replaceChildren(
      plusTard(
        lire(`/api/presse?nom=${encodeURIComponent(d.court || d.nom)}&genre=${d.genre}${j ? '&jour=' + j : ''}`),
        l => [
          articles(l.slice(0, 8)),
          j &&
            el(
              'p',
              {style: 'margin-top:10px'},
              el('span.doux', {}, 'Parus ce jour-là ou à un jour près : un lien possible, pas une preuve. '),
              el('button.lien', {onclick: () => ouvrirPresse()}, 'Revenir aux derniers articles'),
            ),
        ],
        200,
      ),
    );
  };
  const tracer = () => {
    const t0 = d.pts.at(-1)[0] - duree * 86400,
      pts = d.pts.filter(p => p[0] >= t0),
      mm = n => {
        const o = [];
        let som = 0;
        d.pts.forEach((p, k) => {
          som += p[1];
          if (k >= n) som -= d.pts[k - n][1];
          if (k >= n - 1 && p[0] >= t0) o.push([p[0] * 1e3, som / n]);
        });
        return o;
      };
    if (vue === 'indice') {
      const ind = d.indice.pts.filter(p => p[0] >= pts[0][0] - 86400);
      remplacer(
        zone,
        courbes({
          nom: 'Comparaison à l’indice',
          hauteur: 320,
          format: v => pct(v / 100 - 1),
          axe: v => pct(v / 100 - 1, 0),
          series: [
            {nom: d.nom, couleur: 'var(--cat-1)', pts: pts.map(p => [p[0] * 1e3, (p[1] / pts[0][1]) * 100])},
            {nom: d.indice.nom, couleur: 'var(--cat-2)', pts: ind.map(p => [p[0] * 1e3, (p[1] / ind[0][1]) * 100])},
          ],
        }),
      );
      return;
    }
    remplacer(
      zone,
      courbes({
        nom: 'Cours de ' + d.nom,
        hauteur: 320,
        aire: !moyennes,
        format: v => prix(v, devise),
        axe: v => nf(v, {maximumFractionDigits: v < 10 ? 2 : 0}),
        series: [
          {nom: 'Cours', couleur: 'var(--cat-1)', pts: pts.map(p => [p[0] * 1e3, p[1]])},
          ...(moyennes
            ? [
                {nom: 'Moyenne 50 jours', couleur: 'var(--cat-2)', epais: 1.5, pts: mm(50)},
                {nom: 'Moyenne 200 jours', couleur: 'var(--cat-3)', epais: 1.5, pts: mm(200)},
              ]
            : []),
        ],
        marques: d.journees
          .filter(j => j.t >= pts[0][0] && duree <= 365)
          .map(j => ({t: j.t * 1e3, texte: `${jour(iso(j.t))} : ${pct(j.var)}`, clic: () => aller(j)})),
      }),
    );
  };
  tracer();
  ouvrirPresse();
  const arg = (l, t, rien, sens) =>
    carte(
      null,
      el('.entete', {}, el('h2', {}, t), el('span', {className: 'puce ' + (sens ? 'bas' : 'haut')}, l.length)),
      l.length
        ? el(
            'ul.args',
            {className: 'args ' + (sens ? 'pour' : 'contre')},
            l.map(a => el('li', {}, el('b', {}, a.titre), el('span.doux', {}, a.detail))),
          )
        : el('p.doux', {}, rien),
    );
  const suivre = el(
    'form.outils',
    {
      style: 'margin:0',
      onsubmit: agir(async ev => {
        const f = ev.target.elements;
        await envoyer('suivre', {symbole: d.symbole, nom: d.court || d.nom, bas: f.bas.value, haut: f.haut.value});
        dire(`${d.nom} est dans tes titres suivis.`);
      }),
    },
    champ('bas', {inputMode: 'decimal', size: 9, placeholder: 'facultatif'}, 'Me signaler sous'),
    champ('haut', {inputMode: 'decimal', size: 9, placeholder: 'facultatif'}, 'ou au-dessus de'),
    el('button.go', {}, 'Suivre'),
  );
  const posseder = el(
    'form.outils',
    {
      style: 'margin:0',
      onsubmit: agir(async ev => {
        const f = ev.target.elements;
        await envoyer('position', {symbole: d.symbole, nom: d.court || d.nom, quantite: f.q.value, pru: f.pru.value});
        dire(`${d.nom} est ajouté à ton portefeuille.`);
      }),
    },
    champ('q', {inputMode: 'decimal', size: 9, required: true, placeholder: 'ex. 3'}, 'Quantité'),
    champ('pru', {inputMode: 'decimal', size: 9, required: true, placeholder: 'ex. 120,50'}, 'Prix d’achat moyen (€)'),
    el('button.go', {}, 'Ajouter'),
  );
  const ratio = v => nf(v, {maximumFractionDigits: 1}),
    mesure = (n, v, aide) =>
      v !== null && v !== undefined && el('.mesure', {}, el('span', {}, n), el('b', {}, v), el('small', {}, aide));
  const famille = (t, l) => {
    l = l.filter(Boolean);
    return l.length ? carte(t, el('.mesures', {}, l)) : null;
  };
  const place = i.haut > i.bas ? borne((d.prix - i.bas) / (i.haut - i.bas), 0, 1) : 0.5;
  const chiffres = [
    carte(
      'Où en est le cours, sur un an ?',
      el(
        '.jauge',
        {},
        el('.rail', {}, el('u', {style: `left:${100 * place}%`})),
        el(
          'div',
          {},
          el('span', {}, el('small', {}, 'Plus bas'), prix(i.bas, devise)),
          el('span', {}, el('small', {}, 'Aujourd’hui'), el('b', {}, prix(d.prix, devise))),
          el('span', {}, el('small', {}, 'Plus haut'), prix(i.haut, devise)),
        ),
      ),
    ),
    famille('Est-ce cher ?', [
      mesure('PER', r.per ? ratio(r.per) : null, 'Années de bénéfices que tu paies'),
      mesure(
        'Dividende',
        d.genre === 'EQUITY' || d.rendement ? pct(d.rendement, 1, false) : null,
        'Versé sur les 12 derniers mois',
      ),
      mesure(
        'Valeur en Bourse',
        r.capitalisation ? grand(r.capitalisation, devise) : null,
        'Prix de toutes les actions',
      ),
    ]),
    famille('L’entreprise va-t-elle bien ?', [
      mesure(
        'Marge',
        r.marge !== undefined && r.marge !== null ? pct(r.marge, 1, false) : null,
        'Ce qui reste des ventes, avant impôts et intérêts',
      ),
      mesure(
        'Croissance',
        r.croissance !== undefined ? pct(r.croissance) : null,
        'Des ventes, au dernier exercice publié',
      ),
      mesure('Rentabilité', r.roe ? pct(r.roe, 0, false) : null, 'Bénéfice rapporté aux fonds des actionnaires'),
    ]),
    famille('Est-ce que ça bouge beaucoup ?', [
      mesure(
        'Volatilité',
        i.volatilite ? pct(i.volatilite, 0, false) : null,
        'Un indice mondial tourne souvent autour de 15 %',
      ),
      mesure('Bêta', d.beta ? ratio(d.beta) : null, d.indice ? `1 = bouge comme le ${d.indice.nom}` : ''),
      mesure(
        'Pire chute sur 5 ans',
        pct(i.chute, 0),
        i.chute_date ? 'Point bas le ' + jour(iso(i.chute_date), LONG) : '',
      ),
    ]),
  ];
  const genre =
      {
        EQUITY: 'Action',
        ETF: 'ETF',
        INDEX: 'Indice',
        CRYPTOCURRENCY: 'Crypto',
        CURRENCY: 'Devise',
        FUTURE: 'Matière première',
        MUTUALFUND: 'Fonds',
      }[d.genre] || d.genre,
    h = r.historique,
    annees = h?.ca?.map(x => [x[0], x[1], h.benefice.find(b => b[0] === x[0])?.[1] ?? 0]);
  const voirPresse = j => {
    ouvrirPresse(iso(j.t));
    v.montrer('presse');
    titrePresse.scrollIntoView({behavior: calme.matches ? 'auto' : 'smooth', block: 'center'});
  };
  aller = voirPresse;
  const v = vues(
    [
      [
        'resume',
        'L’essentiel',
        [
          el(
            '.duo',
            {},
            arg(d.pour, 'Pour', 'Aucun critère favorable net aujourd’hui.', true),
            arg(
              d.contre,
              'Contre',
              'Aucun critère défavorable net aujourd’hui. Cela ne veut pas dire « sans risque ».',
            ),
          ),
          el(
            'p.doux',
            {},
            'Mêmes règles et mêmes seuils pour tous les titres. Des repères pour réfléchir, pas un conseil d’achat ou de vente.',
          ),
          synthese(d),
        ],
      ],
      [
        'chiffres',
        'Les chiffres',
        [
          chiffres,
          annees?.length
            ? carte(
                `Ventes et bénéfices, en milliards (${r.devise})`,
                barres(
                  annees.map(a => [a[0], a[1] / 1e9, a[2] / 1e9]),
                  ['Ventes', 'Bénéfice net'],
                  ['var(--cat-1)', 'var(--cat-3)'],
                  x => nf(x, {maximumFractionDigits: Math.abs(x) < 10 ? 1 : 0}),
                ),
              )
            : null,
        ],
      ],
      [
        'presse',
        'Presse et journées agitées',
        el(
          '.principal',
          {},
          el('section', {}, titrePresse, presse),
          el(
            'div',
            {},
            d.journees.length
              ? carte(
                  'Pourquoi ça a bougé ?',
                  d.journees.map(j =>
                    el(
                      'button.rang.jour-b',
                      {onclick: () => voirPresse(j)},
                      el('span', {className: 'puce ' + (j.var > 0 ? 'bas' : 'haut')}, pct(j.var)),
                      el(
                        'span.quoi',
                        {},
                        el('span.nom', {}, jour(iso(j.t), LONG)),
                        el(
                          'small',
                          {},
                          j.cause === 'marche'
                            ? `Tout le marché : indice ${pct(j.marche)}`
                            : j.cause === 'propre'
                              ? `Propre au titre : indice ${pct(j.marche)}`
                              : 'Pas de comparaison avec l’indice',
                        ),
                      ),
                    ),
                  ),
                )
              : carte('Journées agitées', el('p.doux', {}, 'Aucune sur la période.')),
          ),
        ),
      ],
      [
        'moi',
        'Suivre ou posséder',
        el(
          '.duo',
          {},
          carte(
            'Suivre ce titre',
            el('p.doux', {}, 'Il apparaît dans Bourse. Tu peux fixer un prix qui te sera signalé.'),
            suivre,
          ),
          !['INDEX', 'CURRENCY'].includes(d.genre)
            ? carte('J’en possède', el('p.doux', {}, 'Pour voir ta plus-value et ta répartition.'), posseder)
            : null,
        ),
      ],
    ],
    'Parties de la fiche',
  );
  return [
    el('h1', {style: 'margin-bottom:4px'}, d.nom),
    el(
      'p.doux',
      {},
      [
        genre,
        d.place,
        d.symbole,
        `cours du ${new Date(d.heure * 1e3).toLocaleString('fr-FR', {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'})}, parfois différé`,
      ].join(' · '),
    ),
    carte(
      null,
      el(
        '.outils.entre',
        {},
        el(
          'div',
          {},
          el('span.geant', {}, prix(d.prix, devise)),
          ' ',
          el(
            'span',
            {className: 'puce grande ' + (d.jour >= 0 ? 'bas' : 'haut-r')},
            `${d.jour >= 0 ? '▲' : '▼'} ${pct(Math.abs(d.jour) / 100, 2, false)}`,
          ),
          el('small.doux', {}, ' dernière séance'),
        ),
        segments(
          DUREES,
          '365',
          k => {
            duree = +k;
            tracer();
          },
          'Durée',
        ),
      ),
      zone,
      el(
        '.outils',
        {style: 'margin:12px 0 0;align-items:center'},
        segments(
          {cours: 'Cours', moyennes: 'Avec moyennes', ...(d.indice ? {indice: 'Face au ' + d.indice.nom} : {})},
          'cours',
          k => {
            vue = k === 'indice' ? 'indice' : 'cours';
            moyennes = k === 'moyennes';
            tracer();
          },
          'Affichage',
        ),
        d.journees.length ? el('span.doux', {}, 'Ronds orange : journées agitées, clique pour savoir pourquoi.') : null,
      ),
      el(
        '.perfs',
        {},
        Object.entries(i.perf)
          .filter(([, x]) => x !== null)
          .map(([k, x]) =>
            el('div', {className: x >= 0 ? 'hausse' : 'baisse'}, el('span', {}, k), el('b', {}, pct(x))),
          ),
      ),
      el(
        'p.doux',
        {style: 'margin:10px 0 0'},
        'Dividendes réinvestis, avant impôts et frais. Le passé ne dit rien de la suite.',
      ),
    ),
    v.noeuds,
  ];
}

function synthese(d) {
  const z = el('div');
  return carte(
    'Synthèse par Claude',
    el(
      'p.doux',
      {},
      'Claude résume les chiffres et la presse ci-dessous, en donnant autant de place aux deux camps. Utilise ton abonnement Claude, seulement quand tu cliques. Rien sur tes comptes n’est envoyé. Il peut se tromper.',
    ),
    el(
      'button.go',
      {
        onclick: agir(async ev => {
          const b = ev.currentTarget,
            r = await envoyer('avis', {symbole: d.symbole});
          z.replaceChildren(el('p.synthese', {}, r.texte), el('p.doux', {}, 'Rédigé ' + ilya(r.t)));
          b.hidden = true;
        }, 'Claude lit le dossier, environ 30 s…'),
      },
      'Demander une synthèse',
    ),
    z,
  );
}
