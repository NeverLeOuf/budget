// Un compte et ses réglages, la mise à jour des soldes, et la liste montrée à une personne invitée.
import {E} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {euros, enDevise, jour} from '../noyau/format.js';
import {envoyer} from '../noyau/api.js';
import {montant} from '../noyau/animation.js';
import {bloc, groupe} from '../noyau/rendu.js';
import {charger} from '../noyau/navigation.js';
import {agir} from '../composants/message.js';
import {carte, champ, tete} from '../composants/base.js';
import {ecusson} from '../composants/icones.js';
import {TYPES, GENRES, sousTitre, partDe, solde} from '../composants/comptes.js';
import {bilan, lireSite} from './reglages/banques.js';

export const options = choisi =>
  Object.entries(TYPES).map(([k, v]) => el('option', {value: k, selected: k === choisi}, v));

const COULEURS = {courant: 'cat-1', epargne: 'cat-3', placement: 'cat-2', bien: 'cat-4', pret: 'cat-autre'};
const parGenre = rendre =>
  GENRES.map(([genre, nom]) =>
    bloc(genre, () => {
      const l = E.comptes.filter(c => c.type === genre);
      if (!l.length) return null;
      const total = l.reduce((a, c) => a + (c.solde || 0), 0);
      const pastille = el('i.pastille', {style: `background:var(--${COULEURS[genre]})`});
      const somme = el(
        'b.somme',
        {},
        montant('genre ' + genre, total, c => euros(c)),
      );
      return carte(null, el('.entete', {}, el('h2', {}, pastille, nom), somme), l.map(rendre));
    }),
  );

export const ficheCompte = c =>
  el(
    'details.compte',
    {},
    el(
      'summary',
      {},
      ecusson(c),
      el('div', {}, c.titre, el('small', {}, [sousTitre(c), partDe(c), enDevise(c)].filter(Boolean).join(' · '))),
      el('span.m', {}, solde(c)),
    ),
    el(
      'p.doux',
      {},
      [
        c.source === 'manuel' && c.solde_date && 'Saisi à la main le ' + jour(c.solde_date),
        c.source === 'web' &&
          (c.solde_date ? 'Lu sur le site le ' + jour(c.solde_date) : 'Montant non donné par la banque'),
        c.source === 'titres' && 'Suit les cours de la page Bourse',
        c.devise !== 'EUR' &&
          c.solde === null &&
          c.origine !== null &&
          `Taux de change ${c.devise} pas encore reçu : ce compte n’entre dans aucun total`,
        c.source === 'sync' && c.maj && 'Mis à jour le ' + jour(c.maj),
        c.source === 'sync' && !c.uid && 'à reconnecter',
      ]
        .filter(Boolean)
        .join(' · '),
    ),
    el(
      'form.outils',
      {
        onsubmit: agir(async ev => {
          const f = ev.target.elements;
          await envoyer('compte', {
            id: c.id,
            nom: f.nom.value,
            type: f.type.value,
            solde: f.solde.value,
            part: f.part.value,
          });
          await charger();
        }),
      },
      el('label', {}, 'Nom', el('input', {name: 'nom', value: c.nom})),
      el('label', {}, 'Type', el('select', {name: 'type'}, options(c.type))),
      c.source === 'titres'
        ? el('input', {type: 'hidden', name: 'solde', value: ''})
        : el(
            'label',
            {},
            'Corriger le solde' + (c.devise === 'EUR' ? '' : `, en ${c.devise}`),
            el('input', {name: 'solde', inputMode: 'decimal', placeholder: 'ex. 1250,40'}),
          ),
      champ(
        'part',
        {type: 'number', min: 1, max: 100, step: 1, value: c.part || 100, style: 'width:110px'},
        'Ta part, en %',
      ),
      el('button.go', {}, 'Enregistrer'),
    ),
    el(
      'p.doux',
      {},
      'Compte joint : avec 50 %, seule ta moitié entre dans ton patrimoine, ton budget et ton reste à vivre. Classe les versements de l’autre personne en « Virement interne », pour qu’ils ne comptent pas comme tes revenus.',
    ),
    ['manuel', 'web'].includes(c.source) &&
      el(
        'button.lien',
        {
          onclick: agir(async () => {
            if (!confirm(`Supprimer « ${c.titre} » de l'app ?`)) return;
            await envoyer('supprimer', {id: c.id});
            await charger();
          }),
        },
        'Supprimer ce compte',
      ),
  );

export const boutonSynchro = attente => el('button.go', {onclick: agir(synchroniser, attente)}, 'Synchroniser');
async function synchroniser() {
  const r = await envoyer('sync');
  await charger();
  await bilan(r);
}

export const miseAJour = () => {
  const sync = E.comptes.filter(c => c.source === 'sync'),
    dates = sync
      .map(c => c.maj)
      .filter(Boolean)
      .sort();
  return el(
    'section',
    {},
    el('h2', {}, 'Mettre à jour'),
    sync.length
      ? el(
          '.entete.bloc',
          {},
          el(
            'div',
            {},
            el('strong', {}, 'Comptes courants'),
            el('small', {}, dates.length ? `automatique · ${jour(dates.at(-1))}` : 'automatique'),
          ),
          boutonSynchro('En cours…'),
        )
      : null,
    el('h3', {}, 'Livrets, PEA et prêts'),
    el(
      'ul.liste',
      {},
      [
        ['bourso', 'BoursoBank', 'Livrets, placements et prêts'],
        ['fortuneo', 'Fortuneo', 'PEA, placements et livrets'],
        ['sg', 'Société Générale', 'Livrets, placements et prêts'],
      ].map(([k, nom, quoi]) => {
        const lus = E.comptes.filter(c => c.source === 'web' && c.id.startsWith(`web:${k}:`)),
          dernier = lus
            .map(c => c.solde_date)
            .filter(Boolean)
            .sort()
            .at(-1);
        return el(
          'li',
          {},
          el(
            'div',
            {},
            el('strong', {}, nom),
            el(
              'small',
              {},
              lus.length
                ? `${lus.length} compte${lus.length > 1 ? 's' : ''}${dernier ? ' · ' + jour(dernier) : ''}`
                : quoi,
            ),
          ),
          el('button.sec', {onclick: lireSite(k, nom)}, 'Actualiser'),
        );
      }),
    ),
    el(
      'p.doux',
      {style: 'margin-top:12px'},
      'Une fenêtre s’ouvre sur le site de la banque : connecte-toi, l’app lit les soldes puis la referme. Ton mot de passe n’est ni lu ni enregistré. Tu as 6 minutes.',
    ),
  );
};

export const ligneCompte = c =>
  el(
    '.compte-l',
    {},
    ecusson(c),
    el('div', {}, c.titre, el('small', {}, [sousTitre(c), partDe(c), enDevise(c)].filter(Boolean).join(' · '))),
    el('span.m', {}, solde(c)),
  );

export const comptes = () => [
  bloc('tete', () => tete('Comptes partagés')),
  groupe('etroit', '.etroit', ...parGenre(ligneCompte)),
];
