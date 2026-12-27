import {masque, E} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {bloc} from '../noyau/rendu.js';
import {borne, dans, eur, anMois, temps, pct, nf, euros} from '../noyau/format.js';
import {lire} from '../noyau/api.js';
import {chiffre, plusTard, duel, carte, tete} from '../composants/base.js';
import {signe} from '../composants/icones.js';
import {rechercheTitre} from '../composants/recherche-titre.js';
import {courbes} from '../composants/courbes.js';
import {simulateur} from '../composants/simulateur.js';
import {euroF, moyennes, placement, livretsConnus, PS, PFU} from './outils/simulateurs.js';
import {acheter} from './outils/achat.js';
import {partager} from './outils/partage.js';

export const OUTILS = {
  partage: ['Qui doit combien ?', 'Partager les dépenses à plusieurs', () => partager()],
  achat: ['Puis-je me l’offrir ?', 'Ce qu’un achat change vraiment', () => acheter()],
  interets: [
    'Intérêts composés',
    'Combien deviendra mon épargne ?',
    () =>
      simulateur(
        [
          ['depart', 'Somme de départ', 1000, '€'],
          ['mensuel', 'Versement mensuel', 100, '€'],
          ['taux', 'Rendement annuel', 5, '%'],
          ['frais', 'Frais annuels', 0.3, '%'],
          ['inflation', 'Inflation', 2, '%'],
          ['annees', 'Durée', 20, 'ans'],
        ],
        v => {
          const n = borne(Math.round(v.annees), 1, 60) * 12,
            m = (1 + borne(v.taux, -50, 50) / 100) ** (1 / 12),
            mf = m * (1 - borne(v.frais, 0, 20) / 100) ** (1 / 12),
            verse = [[dans(0), v.depart]],
            val = [[dans(0), v.depart]];
          let a = v.depart,
            b = v.depart;
          for (let k = 1; k <= n; k++) {
            a = a * mf + v.mensuel;
            b = b * m + v.mensuel;
            val.push([dans(k), a]);
            verse.push([dans(k), v.depart + v.mensuel * k]);
          }
          const tot = verse.at(-1)[1];
          return [
            el('.geant', {}, eur(a)),
            el(
              '.chiffres',
              {style: 'margin:0 0 16px'},
              chiffre(eur(tot), 'versés par toi'),
              chiffre(eur(a - tot), 'de gains'),
              chiffre(eur(b - a), 'perdus en frais'),
              chiffre(eur(a / (1 + v.inflation / 100) ** (n / 12)), 'en pouvoir d’achat d’aujourd’hui'),
            ),
            courbes({
              nom: 'Évolution de l’épargne',
              format: euroF,
              zero: true,
              date: anMois,
              series: [
                {nom: 'Valeur', couleur: 'var(--cat-1)', pts: val},
                {nom: 'Versé', couleur: 'var(--cat-2)', pts: verse},
              ],
            }),
          ];
        },
        'Un rendement régulier n’existe pas en Bourse : la vraie courbe monte et descend. Le calcul est avant impôts.',
      ),
  ],

  histoire: [
    'Et si j’avais investi ?',
    'Rejouer le passé avec de vrais cours',
    () => {
      const zone = el('div');
      let titre = {symbole: 'CW8.PA', nom: 'Amundi MSCI World'};
      const voir = () =>
        zone.replaceChildren(
          plusTard(
            lire('/api/mensuel?s=' + encodeURIComponent(titre.symbole)),
            d => [
              el('h3', {}, d.nom),
              simulateur(
                [
                  ['mensuel', 'Versement mensuel', 100, '€'],
                  ['annees', 'Depuis', Math.min(5, Math.floor(d.mois.length / 12)) || 1, 'ans'],
                ],
                v => {
                  const l = d.mois.slice(-borne(Math.round(v.annees * 12), 2, d.mois.length));
                  let parts = 0,
                    verse = 0,
                    pire = 0;
                  const val = [],
                    ver = [];
                  for (const [m, p] of l) {
                    parts += v.mensuel / p;
                    verse += v.mensuel;
                    val.push([temps(m + '-15'), parts * p]);
                    ver.push([temps(m + '-15'), verse]);
                    pire = Math.min(pire, (parts * p) / verse - 1);
                  }
                  const fin = val.at(-1)[1],
                    bloc = (verse / l[0][1]) * l.at(-1)[1];
                  return [
                    el('.geant', {}, eur(fin)),
                    el(
                      '.chiffres',
                      {style: 'margin:0 0 16px'},
                      chiffre(eur(verse), `versés en ${l.length} mois`),
                      chiffre(pct(verse ? fin / verse - 1 : 0), 'par rapport aux versements'),
                      chiffre(pct(pire, 0), 'au pire moment'),
                      chiffre(eur(bloc), 'si tout avait été placé au début'),
                    ),
                    courbes({
                      nom: 'Valeur du plan',
                      format: euroF,
                      zero: true,
                      date: anMois,
                      series: [
                        {nom: 'Valeur', couleur: 'var(--cat-1)', pts: val},
                        {nom: 'Versé', couleur: 'var(--cat-2)', pts: ver},
                      ],
                    }),
                  ];
                },
                `Dividendes réinvestis quand ils sont connus, parts fractionnées, avant frais et impôts, dans la devise du titre (${d.devise}) sans effet de change. Choisir aujourd’hui un titre qui a réussi donne toujours un beau résultat : ce n’est pas une prévision.`,
              ),
            ],
            420,
          ),
        );
      voir();
      return [
        el(
          '.outils',
          {},
          rechercheTitre(t => {
            titre = t;
            voir();
          }, 'Changer de titre'),
        ),
        zone,
      ];
    },
  ],

  securite: [
    'Matelas de sécurité',
    'Combien de mois je peux tenir ?',
    () => {
      const x = moyennes();
      return simulateur(
        [
          ['depense', 'Dépenses par mois', x ? Math.round(x.depenses / 100) : 1000, '€'],
          ['epargne', 'Épargne disponible', Math.round(placement('epargne')), '€'],
          ['mois', 'Mois à couvrir', 3, 'mois'],
          ['effort', 'Mise de côté mensuelle', 100, '€'],
        ],
        v => {
          const cible = v.depense * v.mois,
            manque = Math.max(0, cible - v.epargne),
            tenu = v.depense ? v.epargne / v.depense : 0;
          return [
            el('.geant', {}, nf(tenu, {maximumFractionDigits: 1}) + ' mois'),
            el('p', {}, `C'est le temps que ton épargne disponible couvre à ce niveau de dépenses.`),
            el(
              '.rail',
              {style: 'margin:16px 0'},
              el('i', {
                style: `width:${cible ? Math.min(100, (100 * v.epargne) / cible) : 100}%;background:var(--cat-3)`,
              }),
            ),
            el(
              '.chiffres',
              {},
              chiffre(eur(cible), `pour couvrir ${v.mois} mois`),
              chiffre(eur(manque), 'à mettre de côté'),
              chiffre(
                manque ? (v.effort ? Math.ceil(manque / v.effort) + ' mois' : 'jamais') : 'Atteint',
                'pour y arriver à ce rythme',
              ),
            ),
          ];
        },
        x
          ? `Dépenses préremplies avec ta moyenne des ${x.mois} derniers mois complets. Trois à six mois de dépenses sont un repère courant, à placer sur un livret disponible avant d’investir.`
          : 'Trois à six mois de dépenses sont un repère courant, à placer sur un livret disponible avant d’investir.',
      );
    },
  ],

  livrets: [
    'Quel livret remplir ?',
    'Répartir une somme sans risque',
    () => {
      let lep = false,
        jeune = true;
      const z = el('div');
      const voir = () =>
        z.replaceChildren(
          ...[
            simulateur(
              [
                ['somme', 'Somme à placer', Math.round(placement('epargne')) || 3000, '€'],
                ['annees', 'Durée', 1, 'ans'],
              ],
              v => {
                let reste = v.somme,
                  gain = 0;
                const l = livretsConnus()
                  .filter(x => (lep || x[0] !== 'LEP') && (jeune || x[0] !== 'Livret Jeune'))
                  .map(x => {
                    const m = Math.min(reste, x[2]);
                    reste -= m;
                    const g = m * ((1 + x[1] / 100) ** v.annees - 1);
                    gain += g;
                    return [...x, m, g];
                  });
                return [
                  el('.geant', {}, '+' + eur(gain)),
                  el('p', {}, `d'intérêts nets d'impôt, en remplissant du mieux rémunéré au moins bien.`),
                  el(
                    '.defile',
                    {},
                    el(
                      'table',
                      {},
                      el(
                        'thead',
                        {},
                        el(
                          'tr',
                          {},
                          ['Livret', 'Taux', 'Plafond', 'À y mettre', 'Intérêts'].map((t, i) =>
                            el('th', {className: i ? 'd' : ''}, t),
                          ),
                        ),
                      ),
                      el(
                        'tbody',
                        {},
                        l.map(x =>
                          el(
                            'tr',
                            {},
                            el('td', {}, x[0], el('small.doux', {style: 'display:block'}, x[3])),
                            el('td.d', {}, nf(x[1]) + ' %'),
                            el('td.d', {}, eur(x[2])),
                            el('td.d', {}, eur(x[4])),
                            el('td.d', {}, eur(x[5], 2)),
                          ),
                        ),
                      ),
                    ),
                  ),
                  reste > 0 &&
                    el('p', {style: 'margin-top:12px'}, `${eur(reste)} dépassent les plafonds de ces livrets.`),
                ];
              },
              'Taux en vigueur depuis le 1er août 2026, révisables au 1er février 2027. Un seul livret de chaque type par personne.',
            ),
          ].flat(),
        );
      voir();
      return [
        el(
          '.outils',
          {},
          el(
            'label',
            {style: 'display:flex;align-items:center;gap:8px'},
            el('input', {
              type: 'checkbox',
              style: 'min-height:20px',
              onchange: ev => {
                lep = ev.target.checked;
                voir();
              },
            }),
            'J’ai droit au LEP',
          ),
          el(
            'label',
            {style: 'display:flex;align-items:center;gap:8px'},
            el('input', {
              type: 'checkbox',
              checked: true,
              style: 'min-height:20px',
              onchange: ev => {
                jeune = ev.target.checked;
                voir();
              },
            }),
            'J’ai entre 12 et 25 ans',
          ),
        ),
        z,
      ];
    },
  ],

  pret: [
    'Rembourser ou placer ?',
    'Que faire d’une somme quand on a un prêt',
    () => {
      const p = (masque ? [] : E?.comptes || []).filter(c => c.type === 'pret' && c.solde),
        d = (p.length === 1 && p[0].details) || {};
      return simulateur(
        [
          ['reste', 'Reste à rembourser', Math.round(-placement('pret')) || 5000, '€'],
          ['taux', 'Taux du prêt', d.taux ?? 1.5, '%'],
          ['mensualite', 'Mensualité hors assurance', d.mensualite ? d.mensualite / 100 : 150, '€'],
          ['somme', 'Somme disponible', 1000, '€'],
          ['placement', 'Rendement net d’un placement', 1.7, '%'],
        ],
        v => {
          const duree = cap => {
            let c = cap,
              i = 0,
              n = 0;
            const t = v.taux / 1200;
            while (c > 0.005 && n < 1200) {
              const x = c * t;
              if (x >= v.mensualite) return null;
              i += x;
              c = c + x - Math.min(v.mensualite, c + x);
              n++;
            }
            return {i, n};
          };
          const a = duree(v.reste),
            b = duree(Math.max(0, v.reste - v.somme));
          if (!a || !v.mensualite)
            return el('p', {}, 'La mensualité ne couvre pas les intérêts : vérifie les chiffres.');
          const eco = a.i - b.i,
            gain = Math.min(v.somme, v.reste) * ((1 + v.placement / 100) ** (a.n / 12) - 1);
          return [
            el('.geant', {}, Math.abs(eco - gain) < 5 ? 'Équivalent' : eco > gain ? 'Rembourser' : 'Placer'),
            el(
              'p',
              {},
              Math.abs(eco - gain) < 5
                ? 'Les deux choix se valent.'
                : `Avantage d’environ ${eur(Math.abs(eco - gain))} sur ${a.n} mois.`,
            ),
            duel([
              ['Rembourser : intérêts évités', eco, eur(eco), 'var(--cat-1)'],
              ['Placer : gains', gain, eur(gain), 'var(--cat-3)'],
            ]),
            el(
              '.chiffres',
              {},
              chiffre(`${a.n - b.n} mois`, 'de remboursement en moins'),
              chiffre(eur(a.i), 'd’intérêts restants sans rien changer'),
            ),
          ];
        },
        'Vérifie les pénalités de remboursement anticipé dans ton contrat. Garde d’abord ton matelas de sécurité : l’argent remboursé ne se récupère pas.',
      );
    },
  ],

  impots: [
    'PEA ou compte-titres ?',
    'Ce qu’il reste après impôts',
    () =>
      simulateur(
        [
          ['verse', 'Somme investie', 5000, '€'],
          ['taux', 'Rendement annuel', 6, '%'],
          ['annees', 'Durée', 8, 'ans'],
        ],
        v => {
          const n = borne(v.annees, 0, 60),
            gain = v.verse * ((1 + v.taux / 100) ** n - 1),
            im = g => Math.max(0, g),
            pea = im(gain) * (n >= 5 ? PS : PFU),
            cto = im(gain) * PFU;
          return [
            el('.geant', {}, eur(cto - pea)),
            el(
              'p',
              {},
              n >= 5
                ? 'd’impôts en moins avec un PEA.'
                : 'Aucune différence avant 5 ans : garde ton PEA plus longtemps.',
            ),
            el('h3', {}, 'Impôts à payer'),
            duel([
              ['Avec un PEA', pea, eur(pea), 'var(--cat-3)'],
              ['Avec un compte-titres', cto, eur(cto), 'var(--cat-2)'],
            ]),
            el(
              '.chiffres',
              {},
              chiffre(eur(gain), 'de gain avant impôts'),
              chiffre(eur(v.verse + gain - pea), 'dans ta poche avec un PEA'),
              chiffre(eur(v.verse + gain - cto), 'avec un compte-titres'),
            ),
          ];
        },
        'Règles 2026 : 31,4 % sur un compte-titres et sur un PEA de moins de 5 ans, 18,6 % sur un PEA après 5 ans. Le PEA accepte les actions européennes et certains ETF, jusqu’à 150 000 € de versements. Cas général, hors option pour le barème.',
      ),
  ],

  choc: [
    'Et si la Bourse chutait ?',
    'Tester ses nerfs avant d’investir',
    () =>
      simulateur(
        [
          ['bourse', 'Argent en Bourse', Math.round(placement('placement')) || 2000, '€'],
          ['reste', 'Argent sans risque', Math.round(placement('epargne') + placement('courant')) || 3000, '€'],
          ['chute', 'Baisse', 35, '%'],
          ['reprise', 'Rendement ensuite', 6, '%'],
        ],
        v => {
          const c = borne(v.chute, 0, 95) / 100,
            perte = v.bourse * c,
            tot = v.bourse + v.reste,
            an = c ? Math.log(1 / (1 - c)) / Math.log(1 + Math.max(0.1, v.reprise) / 100) : 0;
          return [
            el('.geant.moins', {}, '− ' + eur(perte)),
            el('p', {}, `soit ${pct(tot ? perte / tot : 0, 0, false)} de ton argent total.`),
            duel([
              ['Ton argent aujourd’hui', tot, eur(tot), 'var(--cat-1)'],
              ['Après la chute', tot - perte, eur(tot - perte), 'var(--cat-2)'],
            ]),
            el(
              '.chiffres',
              {},
              chiffre(pct(1 / (1 - c) - 1, 0), 'de hausse nécessaire pour revenir au départ'),
              chiffre(nf(an, {maximumFractionDigits: 1}) + ' ans', `pour y revenir à ${nf(v.reprise)} % par an`),
            ),
          ];
        },
        'À titre de repère, les grands indices ont perdu environ un tiers début 2020 et plus de la moitié entre 2007 et 2009. Si ce chiffre t’empêcherait de dormir, la part en Bourse est trop élevée.',
      ),
  ],

  liberte: [
    'Indépendance financière',
    'De combien faut-il disposer pour vivre de son épargne ?',
    () => {
      const x = moyennes();
      return simulateur(
        [
          ['depense', 'Dépenses par mois', x ? Math.round(x.depenses / 100) : 1500, '€'],
          ['deja', 'Déjà placé', Math.max(0, Math.round(placement('epargne') + placement('placement'))), '€'],
          ['mensuel', 'Investi chaque mois', 300, '€'],
          ['taux', 'Rendement après inflation', 4, '%'],
          ['retrait', 'Retrait annuel du capital', 3.5, '%'],
        ],
        v => {
          const cible = (v.depense * 12) / (Math.max(0.5, v.retrait) / 100),
            m = (1 + v.taux / 100) ** (1 / 12);
          let a = v.deja,
            n = 0;
          const pts = [[dans(0), a]];
          while (a < cible && n < 960) {
            a = a * m + v.mensuel;
            n++;
            pts.push([dans(n), a]);
          }
          return [
            el('.geant', {}, eur(cible)),
            el(
              'p',
              {},
              n >= 960
                ? 'Hors d’atteinte en 80 ans avec ces chiffres.'
                : `Atteint dans environ ${Math.ceil(n / 12)} ans, en euros d'aujourd'hui.`,
            ),
            pts.length > 2 &&
              courbes({
                nom: 'Chemin vers l’indépendance',
                format: euroF,
                zero: true,
                aire: true,
                date: anMois,
                series: [{nom: 'Capital', couleur: 'var(--cat-1)', pts}],
              }),
          ];
        },
        'Le résultat change énormément selon le rendement choisi : essaie plusieurs valeurs. Retirer 3 à 4 % par an est un repère discuté, pas une garantie. Calcul avant impôts.',
      );
    },
  ],
};

// Ton chiffre du moment, quand l'app le connaît : l'outil devient concret avant même de l'ouvrir.
const situation = k => {
  const p = E.patrimoine,
    d = E.essentiel?.depenses,
    x = {
      securite: d > 0 && p.epargne > 0 && `Ton épargne couvre ${nf(p.epargne / d, {maximumFractionDigits: 1})} mois`,
      pret: p.pret && `Il te reste ${euros(Math.abs(p.pret), 0)} à rembourser`,
      livrets: p.epargne > 0 && `Tu as ${euros(p.epargne, 0)} d’épargne`,
      choc: p.placement > 0 && `Tu as ${euros(p.placement, 0)} placés`,
    }[k];
  return x ? el('b.situation', {}, x) : null;
};

const RAYONS = [
  [
    'Mettre à l’abri',
    'cat-3',
    {securite: 'M12 4l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V7z', livrets: 'M5 6h14v13H5zM5 10h14M9 14h6'},
  ],
  [
    'Faire grandir',
    'cat-1',
    {
      interets: 'M4 19h16M6 16v-3M11 16V9M16 16V5',
      histoire: 'M12 7v5l3 2M5 12a7 7 0 1 0 2-5M5 5v3h3',
      liberte: 'M12 20V9M12 9c0-3 2-5 6-5 0 4-2 6-6 6M12 13c0-3-2-4-6-4 0 3 2 5 6 5',
    },
  ],
  [
    'Décider',
    'cat-2',
    {
      partage:
        'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3 2-5 5-5s5 2 5 5M14 14c4-1 7 1 7 5',
      achat: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2',
      pret: 'M12 5v14M6 8h12M6 8l-2 6h4zM18 8l-2 6h4z',
      impots: 'M7 17 17 7M8 8h.01M16 16h.01',
      choc: 'M4 7l6 6 3-3 7 7M20 12v5h-5',
    },
  ],
];

export const outils = choisi => (OUTILS[choisi] ? [bloc('outil', () => ouvrir(OUTILS[choisi]))] : rayons());

const ouvrir = ([titre, role, dessiner]) => [
  el('p', {}, el('a.vers.retour', {href: '#outils'}, 'Outils')),
  el('.tete', {}, el('.titre', {}, el('h1', {}, titre), el('p', {}, role))),
  carte(null, dessiner()),
];
const rayons = () => [
  bloc('tete', () => tete('Outils')),
  ...RAYONS.map(([titre, couleur, dessins]) => bloc(titre, () => rayon(titre, couleur, dessins))),
  bloc('note', () => el('p.doux', {}, NOTE)),
];
const NOTE =
  'Les calculs se font sur ton PC, préremplis avec tes comptes quand c’est utile. Seule la liste de « Qui doit combien ? » est gardée, sur cet appareil.';
const rayon = (titre, couleur, dessins) => [
  el('h2.rayon', {}, titre),
  el(
    '.grille-outils',
    {},
    Object.entries(dessins).map(([k, dessin]) =>
      el(
        'a',
        {href: '#outils/' + k},
        signe(dessin, couleur),
        el('strong', {}, OUTILS[k][0]),
        el('span.doux', {}, OUTILS[k][1]),
        situation(k),
      ),
    ),
  ),
];
