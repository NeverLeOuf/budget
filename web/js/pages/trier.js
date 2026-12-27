import {E, vue} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {euros, jour, LONG, pct} from '../noyau/format.js';
import {envoyer, panne} from '../noyau/api.js';
import {bloc, groupe} from '../noyau/rendu.js';
import {jauge} from '../noyau/animation.js';
import {charger, dessiner} from '../noyau/navigation.js';
import {dire, agir} from '../composants/message.js';
import {carte} from '../composants/base.js';
import {icone} from '../composants/icones.js';

// Classe un marchand partout, avec retour en arrière possible.
export async function classer(cle, categorie, nom = cle) {
  const r = await envoyer('classer', {cle, categorie});
  await charger();
  dire(`« ${nom} » : ${categorie}`, 'Annuler', async () => {
    try {
      await envoyer('classer', {cle, categorie: r.avant});
      await charger();
    } catch (e) {
      dire(panne(e));
    }
  });
}

export const rubriques = choisi => E.categories.map(c => el('option', {selected: c === choisi}, c));

const restants = () => E.trier.marchands.filter(m => !vue.passes.has(m.cle));

export const trier = () => [
  bloc('retour', () => el('p', {}, el('a.vers.retour', {href: '#operations'}, 'Opérations'))),
  ...(restants().length
    ? [
        bloc('titre', () => el('h1', {}, 'À quoi correspond cette dépense ?')),
        groupe(
          'colonnes',
          '.principal',
          groupe('gauche', 'div', bloc('marchand', question)),
          groupe(
            'droite',
            'div',
            bloc('avancement', avancement),
            bloc('virement', virement),
            bloc('claude', propositions),
          ),
        ),
      ]
    : [bloc('fini', fini)]),
];

function fini() {
  const passes = vue.passes.size;
  const revoir = () => {
    vue.passes = new Set();
    dessiner();
  };
  return [
    el('h1', {}, passes ? 'Le reste est mis de côté' : 'Tout est trié'),
    carte(
      null,
      el(
        'p',
        {},
        passes ? `Tu as passé ${passes} marchand(s).` : 'Tes dépenses des 12 derniers mois sont toutes classées.',
      ),
      passes ? el('button.go', {onclick: revoir}, 'Les revoir') : el('a.go', {href: '#flux'}, 'Voir le graphe de flux'),
    ),
  ];
}

function question() {
  const [m] = restants();
  const idee = vue.suggestions[m.cle];
  const choisir = categorie => agir(() => classer(m.cle, categorie, m.nom));
  const passer = () => {
    vue.passes = new Set([...vue.passes, m.cle]);
    dessiner();
  };
  const exemple = ([date, texte, v]) =>
    el('div', {}, el('span', {}, jour(date, LONG)), el('b.m', {}, euros(v)), el('small', {}, texte));
  const possibles = E.categories.filter(c => !['Autres', 'Revenus'].includes(c));
  return carte(
    null,
    el(
      '.outils.entre',
      {},
      el('div', {}, el('strong.marchand', {}, m.nom), el('div.doux', {}, `${m.n} opération(s) en 12 mois`)),
      el('b.marchand.m', {}, euros(m.total, 0)),
    ),
    el('.exemples', {}, m.exemples.map(exemple)),
    el('h3', {}, 'Choisis une catégorie'),
    idee &&
      el('p', {style: 'margin-top:14px'}, el('button.go', {onclick: choisir(idee)}, `${idee} (proposé par Claude)`)),
    el(
      '.cases',
      {},
      possibles.map(c => el('button.case', {onclick: choisir(c)}, icone(c), c)),
    ),
    el(
      '.outils.entre',
      {style: 'margin:14px 0 0'},
      el('span.doux', {}, 'Le choix vaut pour ce marchand, passé et à venir.'),
      el('button.lien', {onclick: passer}, 'Passer'),
    ),
  );
}

function avancement() {
  const fait = 1 - E.trier.part;
  return carte(
    'Avancement',
    el('.rail', {}, jauge('tri', 100 * fait, {style: 'background:var(--cat-3)'})),
    el(
      'p.doux',
      {style: 'margin-top:8px'},
      `${pct(fait, 0, false)} de l’argent sorti est classé. Il reste ${E.trier.n} marchand(s).`,
    ),
  );
}

const virement = () =>
  carte(
    'C’est un virement ?',
    el(
      'ul.guide',
      {},
      [
        ['Virement interne', 'Vers un autre de tes comptes courants : '],
        ['Épargne', 'Vers un livret ou un PEA : '],
      ].map(([categorie, texte]) => el('li', {}, icone(categorie), el('span', {}, texte, el('b', {}, categorie)))),
    ),
  );

function propositions() {
  const l = restants();
  const proposes = l.filter(m => vue.suggestions[m.cle]);
  if (!proposes.length)
    return carte(
      'Gagner du temps',
      el('p.doux', {}, 'Claude peut proposer une catégorie pour les 40 plus gros. Tu vérifies avant d’accepter.'),
      el('button.sec', {onclick: agir(() => demander(l.slice(0, 40)), 'Claude réfléchit…')}, 'Demander à Claude'),
    );
  const accepter = async () => {
    for (const m of proposes) await envoyer('classer', {cle: m.cle, categorie: vue.suggestions[m.cle]});
    vue.suggestions = {};
    await charger();
    dire(`${proposes.length} marchand(s) classé(s).`);
  };
  const ligne = m =>
    el('li', {}, el('div', {}, m.nom, el('small', {}, `${vue.suggestions[m.cle]} · ${euros(m.total, 0)}`)));
  return carte(
    'Propositions de Claude',
    el('ul.liste', {}, proposes.map(ligne)),
    el('button.go', {onclick: agir(accepter, 'Classement…')}, 'Tout accepter'),
  );
}
// Seuls les libellés partent, et seulement après cet accord.
async function demander(marchands) {
  const accord = confirm(
    `Envoyer ${marchands.length} libellés à Claude (Anthropic) ?\n\nSans montant, date ni solde. Un libellé peut contenir le nom d’une personne à qui tu as fait un virement.`,
  );
  if (!accord) return;
  vue.suggestions = await envoyer('ranger', {noms: marchands.map(m => m.cle)});
  dessiner();
  if (!Object.keys(vue.suggestions).length) dire('Claude n’a reconnu aucun de ces libellés.');
}
