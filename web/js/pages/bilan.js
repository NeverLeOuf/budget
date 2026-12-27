import {E, masque, mode, vue} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {jour, euros, ecartHabitude, nf, pct, nomMois} from '../noyau/format.js';
import {lire} from '../noyau/api.js';
import {jauge, montant} from '../noyau/animation.js';
import {allerMois, dessiner, versOps} from '../noyau/navigation.js';
import {carte, plusTard, segments, legendeFamilles} from '../composants/base.js';
import {icone, couleurDe} from '../composants/icones.js';
import {barres} from '../composants/barres.js';
import {marquants} from '../composants/rythme.js';

// ---------- Bilan du mois : une phrase, quelques faits, un calendrier ----------
export function bilanMois() {
  const ops = E.operations.filter(o => !['Virement interne', 'Épargne'].includes(o.cat)),
    sorties = ops.filter(o => o.montant < 0),
    nomM = jour(E.mois + '-01', {month: 'long'});
  if (!sorties.length) return carte(null, el('p.doux', {}, 'Aucune dépense ce mois-ci.'));
  const parJour = new Map(),
    parNom = new Map();
  for (const o of sorties) {
    parJour.set(o.date, (parJour.get(o.date) || 0) - o.montant);
    const x = parNom.get(o.nom) || [0, 0];
    parNom.set(o.nom, [x[0] + 1, x[1] - o.montant]);
  }
  const [a, m] = E.mois.split('-').map(Number),
    nb = new Date(a, m, 0).getDate(),
    decalage = (new Date(a, m - 1, 1).getDay() + 6) % 7,
    passes0 = E.en_cours ? +E.aujourdhui.slice(8) : nb,
    solde = E.revenus - E.total;
  const gros = sorties.reduce((x, o) => (o.montant < x.montant ? o : x)),
    [fNom, [fN, fT]] = [...parNom].sort((x, y) => y[1][0] - x[1][0] || y[1][1] - x[1][1])[0],
    cher = [...parJour].sort((x, y) => y[1] - x[1])[0];
  // L'intensité suit le rang du jour, pas son montant : un seul loyer n'écrase pas tout le reste.
  const rangs = [...parJour.values()].sort((x, y) => x - y),
    force = v => (v ? 14 + (62 * (rangs.lastIndexOf(v) + 1)) / rangs.length : 0);
  const fait = (nom, val, note, clic) =>
    el(
      clic ? 'button.tuile' : '.tuile',
      clic ? {type: 'button', onclick: clic, style: 'text-align:left;--c:var(--cat-1)'} : {style: '--c:var(--cat-1)'},
      el('span', {}, nom),
      el('b', {style: 'font-size:var(--texte-xl);letter-spacing:0'}, val),
      el('small', {}, note),
    );
  return [
    carte(
      null,
      el(
        'p.phrase',
        {},
        `${E.en_cours ? 'Depuis le début de' : 'En'} ${nomM}, tu as gagné `,
        el('b', {}, montant('revenus', E.revenus)),
        ' et dépensé ',
        el('b', {}, montant('depense', E.total)),
        solde >= 0 ? '. Il reste ' : '. Il manque ',
        el('b', {className: solde >= 0 ? 'plus' : 'moins'}, montant('solde', Math.abs(solde))),
        '.',
      ),
      E.habitude
        ? el(
            'p.doux',
            {style: 'margin:0'},
            `Tes dépenses : ${ecartHabitude(E.total, E.habitude)}${E.en_cours ? ', à la même date' : ''}.`,
          )
        : null,
    ),
    el(
      '.tuiles',
      {},
      fait('Plus grosse dépense', gros.nom, `${euros(-gros.montant)} le ${jour(gros.date)}`, () =>
        versOps('', gros.nom, E.mois),
      ),
      fait('Là où tu vas le plus', fNom, `${fN} fois, ${euros(fT, 0)}`, () => versOps('', fNom, E.mois)),
      fait(
        'Jours sans dépense',
        `${passes0 - [...parJour.keys()].filter(d => +d.slice(8) <= passes0).length} sur ${passes0}`,
        'loyer et prélèvements compris',
      ),
      fait(
        'Journée la plus chère',
        euros(cher[1], 0),
        jour(cher[0], {weekday: 'long', day: 'numeric', month: 'long'}),
        () => versOps('', cher[0]),
      ),
    ),
    el(
      '.principal',
      {},
      carte(
        'Jour par jour',
        el(
          '.calendrier',
          {},
          ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(j => el('span', {}, j)),
          Array.from({length: decalage}, () => el('i')),
          Array.from({length: nb}, (_, i) => {
            const d = `${E.mois}-${String(i + 1).padStart(2, '0')}`,
              v = parJour.get(d) || 0;
            return el(
              'button',
              {
                type: 'button',
                disabled: !v,
                style: `--f:${force(v)}%`,
                ariaLabel: `${jour(d)} : ${v ? euros(v, 0) : 'aucune dépense'}`,
                title: v ? euros(v) : '',
                onclick: () => versOps('', d),
              },
              i + 1,
              v && !masque ? el('b', {}, nf(Math.round(v / 100))) : '',
            );
          }),
        ),
        el(
          'p.doux',
          {style: 'margin:12px 0 0'},
          'En euros. Plus c’est orange, plus la journée a coûté. Clique pour voir le détail.',
        ),
      ),
      el('div', {}, marquants()),
    ),
  ];
}

export function bilanAnnee() {
  return plusTard(
    lire(`/api/annee?mode=${mode}&an=${vue.an}`),
    a => {
      if (!a.annees.length) return carte(null, el('p.doux', {}, 'Aucune opération pour l’instant.'));
      const garde0 = a.revenus - a.depenses,
        v = a.avant,
        ecart = v && a.depenses - v.depenses,
        meilleur = [...a.mois].filter(m => m[1] || m[2]).sort((x, y) => y[1] - y[2] - (x[1] - x[2]))[0],
        cats = a.categories,
        max = Math.max(1, ...cats.map(c => c.total));
      const bouge = v
        ? cats
            .map(c => ({...c, d: c.total - c.avant}))
            .filter(c => Math.abs(c.d) >= Math.max(3000, c.avant * 0.1))
            .sort((x, y) => Math.abs(y.d) - Math.abs(x.d))
            .slice(0, 3)
        : [];
      return [
        carte(
          null,
          el(
            '.entete',
            {},
            el('h2.sur', {}, a.en_cours ? `Ton année ${a.an}, jusqu’ici` : `Ton année ${a.an}`),
            a.annees.length > 1
              ? segments(
                  a.annees.slice(0, 4).map(x => [String(x), String(x)]),
                  String(a.an),
                  k => {
                    vue.an = k;
                    dessiner();
                  },
                  'Année',
                )
              : null,
          ),
          el(
            'p.phrase',
            {},
            'Tu as gagné ',
            el('b', {}, montant('revenus', a.revenus)),
            ', dépensé ',
            el('b', {}, montant('depenses', a.depenses)),
            garde0 >= 0 ? ' et gardé ' : ' : il a manqué ',
            el('b', {className: garde0 >= 0 ? 'plus' : 'moins'}, montant('garde', Math.abs(garde0))),
            garde0 > 0 && a.revenus ? `, soit ${pct(garde0 / a.revenus, 0, false)} de tes revenus.` : '.',
          ),
          el(
            'p.doux',
            {style: 'margin:0'},
            [
              v &&
                `Tes dépenses : ${euros(Math.abs(ecart), 0)} de ${ecart > 0 ? 'plus' : 'moins'} que l’année d’avant, sur la même période.`,
              meilleur && `Ton meilleur mois : ${nomMois(meilleur[0]).toLowerCase()}.`,
            ]
              .filter(Boolean)
              .join(' '),
          ),
        ),
        carte(
          'Mois par mois',
          barres(
            a.mois,
            ['Revenus', 'Dépenses'],
            ['var(--cat-3)', 'var(--cat-1)'],
            x => euros(x, 0),
            m => {
              vue.bilan = 'mois';
              allerMois(m);
            },
            260,
          ),
        ),
        el(
          '.principal',
          {},
          carte(
            null,
            el('.entete', {}, el('h2', {}, 'Où c’est parti'), legendeFamilles()),
            cats
              .slice(0, 10)
              .map(c =>
                el(
                  'button.barre',
                  {onclick: () => versOps(c.nom, '', a.en_cours ? '12' : '')},
                  icone(c.nom),
                  el('span.nom', {}, c.nom, el('small', {}, pct(c.total / Math.max(1, a.depenses), 0, false))),
                  el('span.m', {}, el('span.val-m', {}, montant('categorie ' + c.nom, c.total))),
                  el(
                    '.rail',
                    {},
                    jauge('part ' + c.nom, (100 * c.total) / max, {style: `background:${couleurDe(c.nom)}`}),
                  ),
                ),
              ),
          ),
          el(
            'div',
            {},
            bouge.length
              ? carte(
                  'Ce qui a changé',
                  el('p.doux', {}, 'Par rapport à l’année d’avant.'),
                  el(
                    '.ecarts',
                    {},
                    bouge.map(c =>
                      el(
                        'div',
                        {className: 'ecart ' + (c.d > 0 ? 'haut' : 'bas')},
                        icone(c.nom),
                        el(
                          'span',
                          {},
                          el('b', {}, `${c.d > 0 ? '+' : '−'}${euros(Math.abs(c.d), 0)}`),
                          el('small', {}, `${c.nom} : ${euros(c.total, 0)} au lieu de ${euros(c.avant, 0)}`),
                        ),
                      ),
                    ),
                  ),
                )
              : null,
            carte(
              'Chez qui',
              a.marchands.map(m =>
                el(
                  'button.barre.nu',
                  {onclick: () => versOps('', m.nom)},
                  el('span.nom', {}, m.nom, el('small', {}, `${m.n} fois`)),
                  el('span.m', {}, euros(m.total, 0)),
                ),
              ),
            ),
          ),
        ),
      ];
    },
    420,
    'annee',
  );
}
