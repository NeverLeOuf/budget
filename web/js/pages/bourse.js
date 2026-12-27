import {mode, masque} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {nf, euros, pct, prix, ilya, temps, nomMois} from '../noyau/format.js';
import {lire, envoyer} from '../noyau/api.js';
import {montant} from '../noyau/animation.js';
import {bloc, remplacer} from '../noyau/rendu.js';
import {allerTitre, dessiner, charger} from '../noyau/navigation.js';
import {agir, dire} from '../composants/message.js';
import {plusTard, variation, tete, carte, chiffre, segments, duel} from '../composants/base.js';
import {rechercheTitre} from '../composants/recherche-titre.js';
import {courbes} from '../composants/courbes.js';
import {mini} from '../composants/mini.js';
import {ficheTitre} from './titre.js';

export const bandeauMarches = () =>
  plusTard(
    lire('/api/marches'),
    l =>
      el(
        '.bandeau',
        {},
        l
          .filter(c => !c.erreur)
          .map(c =>
            el(
              'a',
              {href: '#bourse/' + c.symbole},
              el('span.doux', {}, c.nom),
              el('b', {}, nf(c.prix, {maximumFractionDigits: c.prix < 10 ? 4 : c.prix > 5000 ? 0 : 2})),
              variation(c.jour / 100),
            ),
          ),
      ),
    84,
  );

export const bourse = symbole => {
  if (symbole) return [bloc('titre', () => ficheTitre(decodeURIComponent(symbole)))];
  return [
    bloc('tete', () => tete('Bourse', rechercheTitre(allerTitre))),
    bloc('marches', bandeauMarches),
    bloc('titres', () => plusTard(lire('/api/titres?mode=' + mode), mesTitres, 320)),
    bloc('comparateur', comparateur),
  ];
};
const mesTitres = d =>
  d.portefeuille.lignes.length || d.suivis.length
    ? el('.principal', {}, portefeuille(d.portefeuille), el('div', {}, radiographie(d.portefeuille), suivis(d.suivis)))
    : premiersTitres();

const EXEMPLES = [
  ['CW8.PA', 'MSCI World', '1 500 entreprises, monde entier'],
  ['^FCHI', 'CAC 40', '40 grandes entreprises françaises'],
  ['MC.PA', 'LVMH', 'Luxe'],
  ['AI.PA', 'Air Liquide', 'Industrie'],
  ['TTE.PA', 'TotalEnergies', 'Énergie'],
  ['UBI.PA', 'Ubisoft', 'Jeux vidéo'],
];
const premiersTitres = () =>
  carte(
    'Commence par ouvrir un titre',
    el(
      'p.doux',
      {},
      'Sur sa fiche, choisis « Suivre » ou indique ce que tu possèdes : sa valeur et ta plus-value s’afficheront ici. Quelques exemples connus, ce ne sont pas des conseils :',
    ),
    el(
      '.exemples-t',
      {},
      EXEMPLES.map(([k, n, d]) => el('a', {href: '#bourse/' + k}, el('strong', {}, n), el('small', {}, d))),
    ),
  );

const ligneTitre = (x, droite, retirer) =>
  el(
    '.titre-l',
    {},
    el(
      'div',
      {},
      el('a', {href: '#bourse/' + x.symbole}, el('strong', {}, x.nom)),
      el('small.doux', {style: 'display:block'}, x.detail),
    ),
    x.mini ? mini(x.mini, x.mini.at(-1) >= x.mini[0]) : el('span'),
    el('span.m', {}, droite),
    x.jour !== undefined ? variation(x.jour / 100) : el('span.doux', {}, 'Indispo.'),
    el('button.fin.lien', {ariaLabel: 'Retirer ' + x.nom, title: 'Retirer', onclick: agir(retirer)}, '✕'),
  );

function portefeuille(p) {
  const l = p.lignes,
    gain = p.total - p.cout,
    muet = l.length > 0 && p.incomplet === l.length; // aucun cours reçu : pas de total à montrer
  return carte(
    'Ton portefeuille',
    l.length
      ? [
          muet ? el('.moyen', {}, 'Cours indisponibles') : el('.geant', {}, montant('total', p.total)),
          muet
            ? el('p.doux', {}, 'La valeur de tes titres reviendra avec les cours. Rien n’est perdu.')
            : el(
                '.chiffres',
                {style: 'margin:8px 0 16px'},
                chiffre(
                  el(
                    'span',
                    {className: gain >= 0 ? 'plus' : 'moins'},
                    (gain >= 0 ? '+' : '−') + euros(Math.abs(gain), 0),
                  ),
                  `de plus-value latente${p.cout ? ` (${pct(gain / p.cout)})` : ''}`,
                ),
                chiffre(
                  el(
                    'span',
                    {className: p.jour >= 0 ? 'plus' : 'moins'},
                    (p.jour >= 0 ? '+' : '−') + euros(Math.abs(p.jour)),
                  ),
                  'à la dernière séance',
                ),
                p.dividendes > 0 ? chiffre(euros(p.dividendes, 0), 'de dividendes versés en 12 mois') : null,
                chiffre(l.length, 'titre' + (l.length > 1 ? 's' : '')),
              ),
          p.courbe.length > 1
            ? el(
                'div',
                {style: 'margin-bottom:16px'},
                courbes({
                  nom: 'Valeur de tes titres sur un an',
                  hauteur: 200,
                  aire: true,
                  format: v => euros(v, 0),
                  series: [{nom: 'Valeur', couleur: 'var(--cat-1)', pts: p.courbe.map(([t, v]) => [t * 1000, v])}],
                }),
                el(
                  'p.doux',
                  {},
                  'Ce que tes titres d’aujourd’hui auraient valu sur un an, aux cours et au change actuels : tes achats et ventes passés n’y figurent pas.',
                ),
              )
            : null,
          l.map(x =>
            ligneTitre(
              {
                ...x,
                detail:
                  x.erreur ||
                  `${masque ? '•••' : nf(x.quantite, {maximumFractionDigits: 6})} × ${prix(x.prix, x.devise)} · ${pct(x.valeur / p.total, 0, false)} du total · ${pct(x.cout ? x.valeur / x.cout - 1 : 0)}`,
              },
              x.valeur ? euros(x.valeur, 0) : '',
              async () => {
                if (confirm(`Retirer « ${x.nom} » du portefeuille ?`)) {
                  await envoyer('position-supprimer', {id: x.id});
                  dessiner();
                }
              },
            ),
          ),
          p.ancien && !muet
            ? el(
                'p.doux',
                {},
                `Les cours reçus ${ilya(p.ancien)} servent encore, faute de réponse du fournisseur. Ton patrimoine garde sa dernière valeur complète.`,
              )
            : null,
          p.incomplet && !muet
            ? el('p.doux', {}, `${p.incomplet} titre(s) sans cours : non compté(s) dans le total.`)
            : null,
          el(
            '.entete.bloc.compter',
            {},
            el(
              'p.doux',
              {},
              p.compte
                ? 'Ce total est compté dans ton patrimoine et suit les cours.'
                : 'Ce total n’est pas compté dans ton patrimoine. Ajoute-le seulement si aucun compte de la page Patrimoine ne contient déjà ces titres.',
            ),
            el(
              'button.sec',
              {
                type: 'button',
                'aria-pressed': !!p.compte,
                onclick: agir(async () => {
                  await envoyer('titres-patrimoine', {oui: !p.compte});
                  await lire('/api/titres?mode=' + mode);
                  await charger();
                  dire(
                    p.compte
                      ? 'Tes titres ne sont plus comptés dans ton patrimoine.'
                      : 'Tes titres sont comptés dans ton patrimoine.',
                  );
                }),
              },
              p.compte ? 'Ne plus compter' : 'Compter dans mon patrimoine',
            ),
          ),
        ]
      : el(
          'p',
          {},
          'Cherche un titre, ouvre sa fiche, puis indique ce que tu possèdes : tu verras ici sa valeur, ta plus-value et ta répartition.',
        ),
  );
}

const suivis = l =>
  carte(
    'Titres suivis',
    l.length
      ? l.map(x => {
          const seuil =
            x.bas && x.prix <= x.bas
              ? `Sous ton seuil de ${prix(x.bas, x.devise)}`
              : x.haut && x.prix >= x.haut
                ? `Au-dessus de ton seuil de ${prix(x.haut, x.devise)}`
                : null;
          return ligneTitre(
            {...x, detail: seuil ? el('strong', {}, seuil) : x.symbole},
            x.prix ? prix(x.prix, x.devise) : '',
            async () => {
              await envoyer('plus-suivre', {symbole: x.symbole});
              dessiner();
            },
          );
        })
      : el('p.doux', {}, 'Ouvre la fiche d’un titre et choisis « Suivre ».'),
  );

function comparateur() {
  const choisis = new Map([
      ['CW8.PA', 'MSCI World'],
      ['^FCHI', 'CAC 40'],
    ]),
    zone = el('div'),
    COUL = ['var(--cat-1)', 'var(--cat-2)', 'var(--cat-3)'];
  let duree = 5;
  const voir = () => {
    const l = [...choisis];
    remplacer(
      zone,
      l.length
        ? plusTard(
            Promise.all(l.map(([k]) => lire('/api/mensuel?s=' + encodeURIComponent(k)))),
            ds => {
              const debut = [
                new Date(Date.now() - duree * 365.25 * 864e5).toISOString().slice(0, 7),
                ...ds.map(d => d.mois[0][0]),
              ]
                .sort()
                .at(-1);
              const se = ds.map((d, i) => {
                const m = d.mois.filter(x => x[0] >= debut);
                return {nom: l[i][1], couleur: COUL[i], pts: m.map(x => [temps(x[0] + '-15'), x[1] / m[0][1] - 1])};
              });
              return [
                el(
                  '.compares',
                  {},
                  se.map((x, i) => {
                    const v = x.pts.at(-1)[1];
                    return el(
                      'div',
                      {style: `--c:${COUL[i]}`},
                      el('span', {}, x.nom),
                      el('b', {className: v < 0 ? 'moins' : 'plus'}, pct(v, 0)),
                      el(
                        'button',
                        {
                          ariaLabel: 'Retirer ' + x.nom,
                          title: 'Retirer',
                          onclick: () => {
                            choisis.delete(l[i][0]);
                            voir();
                          },
                        },
                        '✕',
                      ),
                    );
                  }),
                ),
                courbes({nom: 'Évolution comparée', zero: true, legende: false, series: se, format: v => pct(v, 0)}),
                el(
                  'p.doux',
                  {},
                  `Évolution depuis ${nomMois(debut).toLowerCase()}. Dividendes réinvestis quand ils sont connus, chaque titre dans sa devise. Les indices comme le CAC 40 sont affichés sans dividendes.`,
                ),
              ];
            },
            260,
            'comparaison',
          )
        : el('p.doux', {}, 'Ajoute un titre à comparer.'),
    );
  };
  voir();
  return carte(
    'Comparer jusqu’à trois titres',
    el(
      '.outils.entre',
      {},
      rechercheTitre(t => {
        if (choisis.size < 3) {
          choisis.set(t.symbole, t.nom.length > 26 ? t.nom.slice(0, 25) + '…' : t.nom);
          voir();
        } else dire('Retire d’abord un titre : la comparaison s’arrête à trois.');
      }, 'Ajouter un titre'),
      segments(
        {1: '1 an', 3: '3 ans', 5: '5 ans', 10: '10 ans'},
        '5',
        k => {
          duree = +k;
          voir();
        },
        'Durée',
      ),
    ),
    zone,
  );
}

// ---------- Radiographie du portefeuille : est-ce que tout dépend de peu de choses ? ----------
function radiographie(p) {
  const l = p.lignes.filter(x => x.valeur > 0);
  if (!l.length || !p.total) return null;
  const part = f => l.filter(f).reduce((a, x) => a + x.valeur, 0) / p.total,
    fonds = x => ['ETF', 'MUTUALFUND'].includes(x.genre),
    pf = part(fonds),
    actions = l.filter(x => !fonds(x)).sort((a, b) => b.valeur - a.valeur),
    pa = actions.length ? actions[0].valeur / p.total : 0;
  const dev = [...new Set(l.map(x => x.devise))],
    ligne = (ok, t, d) =>
      el(
        'li',
        {},
        ok === null
          ? el('strong', {}, t)
          : el(
              'span',
              {className: 'verdict ' + (ok ? 'bon' : 'moyen')},
              el('i', {'aria-hidden': 'true'}, ok ? '✓' : '~'),
              t,
            ),
        el('span.doux', {}, d),
      );
  return carte(
    'Radiographie',
    duel([
      ['Fonds et ETF (beaucoup d’entreprises)', pf, pct(pf, 0, false), 'var(--cat-1)'],
      ['Actions en direct (une entreprise)', 1 - pf, pct(1 - pf, 0, false), 'var(--cat-2)'],
    ]),
    el(
      'ul.radio',
      {},
      ligne(
        pa <= 0.15,
        'Une seule entreprise',
        actions.length
          ? `${actions[0].nom} pèse ${pct(pa, 0, false)}. Au-delà de 15 %, une mauvaise nouvelle se sent sur tout.`
          : 'Aucune action en direct.',
      ),
      ligne(
        pf >= 0.5 || l.length >= 15,
        'Répartition',
        pf >= 0.5
          ? 'Plus de la moitié est répartie par des fonds.'
          : `${l.length} titre(s), surtout en direct : c’est peu pour lisser les accidents.`,
      ),
      ligne(
        null,
        'Si la Bourse perdait 35 %',
        `Tu perdrais environ ${euros(p.total * 0.35, 0)}. C’est déjà arrivé en 2020 et en 2008.`,
      ),
      dev.length > 1 && ligne(null, 'Monnaies', `${dev.join(', ')} : le change compte aussi dans le résultat.`),
    ),
    el(
      'p.doux',
      {style: 'margin:0'},
      'Un ETF compte comme réparti, mais certains ne suivent qu’un secteur : vérifie sa fiche.',
    ),
  );
}
