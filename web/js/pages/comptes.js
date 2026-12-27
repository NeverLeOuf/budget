import {E, mode, poserMois} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {euros, enDevise, jour} from '../noyau/format.js';
import {envoyer} from '../noyau/api.js';
import {montant} from '../noyau/animation.js';
import {bloc, groupe} from '../noyau/rendu.js';
import {charger} from '../noyau/navigation.js';
import {agir, dire} from '../composants/message.js';
import {carte, champ, ongletsDe, replier, tete} from '../composants/base.js';
import {ecusson} from '../composants/icones.js';
import {TYPES, GENRES, sousTitre, partDe, solde, prets} from '../composants/comptes.js';
import {connecter, etatDesSources, cle, bilan, lireSite} from './comptes/banques.js';
import {mesAppareils} from './comptes/appareils.js';
import {sauvegardes} from './comptes/sauvegarde.js';

const options = choisi => Object.entries(TYPES).map(([k, v]) => el('option', {value: k, selected: k === choisi}, v));

const devises = choisi =>
  el(
    'select',
    {name: 'devise'},
    [
      'EUR',
      'USD',
      'GBP',
      'CHF',
      'CAD',
      'JPY',
      'AUD',
      'SEK',
      'NOK',
      'DKK',
      'PLN',
      'CZK',
      'HUF',
      'RON',
      'TRY',
      'CNY',
      'HKD',
      'SGD',
      'NZD',
      'KRW',
      'INR',
      'BRL',
      'MXN',
      'ZAR',
      'ILS',
      'THB',
    ].map(d => el('option', {selected: d === choisi}, d)),
  );

const RUBRIQUES = [
  ['', 'Mes comptes'],
  ['connexions', 'Banques et import'],
  ['appareils', 'Appareils et partage'],
  ['sauvegarde', 'Sauvegarde'],
];

const COULEURS = {courant: 's1', epargne: 's3', placement: 's2', bien: 's4', pret: 'gris'};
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

const ficheCompte = c =>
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

export const comptes = demandee => {
  if (!E.local) return comptesDistants();
  if (mode === 'demo') return [bloc('tete', () => tete('Comptes')), ...mesComptes()];
  const rubrique = RUBRIQUES.some(([k]) => k === demandee) ? demandee : '';
  const pages = {
    '': mesComptes,
    connexions: () => [groupe('etroit', '.etroit', ...banquesEtImport())],
    appareils: () => [groupe('etroit', '.etroit', bloc('appareils', mesAppareils), bloc('relais', relais))],
    sauvegarde: () => [groupe('etroit', '.etroit', bloc('sauvegardes', sauvegardes))],
  };
  return [
    bloc('tete', () => tete('Comptes')),
    bloc('onglets', () => ongletsDe('comptes', RUBRIQUES, rubrique, 'Rubriques des comptes')),
    ...pages[rubrique](),
  ];
};

const banquesEtImport = () => [
  bloc('connecter', () => (E.cle ? connecter() : cle())),
  bloc('sources', etatDesSources),
  bloc('titre', () => el('h2.rayon', {}, 'Sans connexion à la banque')),
  bloc('ajouter', () =>
    replier('Saisir un solde à la main', 'Pour un livret, un PEA ou un prêt que l’app ne sait pas lire', ajouter()),
  ),
  bloc('importer', () =>
    replier('Importer un fichier CSV', 'La solution de secours, depuis le site de ta banque', importer()),
  ),
];

function mesComptes() {
  if (!E.comptes.length)
    return [bloc('vide', () => carte(null, el('p.doux', {}, 'Aucun compte. Commence par « Banques et import ».')))];
  const passer = () => carte(null, el('p', {}, 'Passe sur « Mes données » pour connecter une vraie banque.'));
  return [
    groupe(
      'colonnes',
      '.principal',
      groupe('gauche', 'div', ...parGenre(ficheCompte)),
      groupe('droite', 'div', bloc('maj', mode === 'demo' ? passer : miseAJour), bloc('prets', prets)),
    ),
  ];
}

// ---------- Depuis un autre appareil, ou sur une app hébergée ----------
const comptesDistants = () => [
  bloc('tete', () => tete('Comptes', mode === 'reel' && !E.invite && boutonSynchro('Synchronisation…'))),
  groupe('etroit', '.etroit', ...parGenre(ligneCompte), bloc('appareil', cetAppareil)),
  ...(E.heberge && !E.invite && mode === 'reel'
    ? [bloc('appareils', mesAppareils), bloc('connecter', () => E.cle && connecter()), bloc('sources', etatDesSources)]
    : []),
];
const ligneCompte = c =>
  el(
    '.compte-l',
    {},
    ecusson(c),
    el('div', {}, c.titre, el('small', {}, [sousTitre(c), partDe(c)].filter(Boolean).join(' · '))),
    el('span.m', {}, solde(c)),
  );
function cetAppareil() {
  const texte = E.invite
    ? 'On t’a partagé ces comptes en lecture seule : tu peux tout consulter, rien modifier.'
    : E.heberge
      ? 'Les livrets, le PEA et les prêts se lisent depuis Mon Budget sur le PC fixe, qui envoie ensuite les soldes ici.'
      : 'L’ajout d’une banque et la lecture des livrets, du PEA et des prêts se font sur le PC fixe : ta connexion à la banque reste là-bas.';
  const dissocier = async () => {
    if (!confirm('Dissocier cet appareil ? Il faudra un nouveau code pour revenir.')) return;
    await envoyer('dissocier');
    location.reload();
  };
  return carte(
    'Cet appareil',
    el('p.doux', {}, texte),
    el('button.sec', {onclick: agir(dissocier)}, 'Dissocier cet appareil'),
  );
}
const boutonSynchro = attente => el('button.go', {onclick: agir(synchroniser, attente)}, 'Synchroniser');
async function synchroniser() {
  const r = await envoyer('sync');
  await charger();
  await bilan(r);
}

const miseAJour = () => {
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

const relais = () =>
  el(
    'section',
    {},
    el('h2', {}, 'App hébergée'),
    E.relais
      ? el(
          'p',
          {},
          'Les soldes lus sur ce PC sont aussi envoyés à ',
          el('a', {href: E.relais}, 'ton app hébergée'),
          '.',
        )
      : el(
          'p.doux',
          {},
          'Si tu installes l’app sur un serveur, relie-la ici : les livrets, le PEA et les prêts lus sur ce PC y seront envoyés.',
        ),
    el(
      'details',
      {},
      el('summary', {}, E.relais ? 'Changer de serveur' : 'Relier'),
      el(
        'form.outils',
        {
          onsubmit: agir(async ev => {
            const f = ev.target.elements;
            await envoyer('relais', {adresse: f.adresse.value, code: f.code.value});
            await charger();
            dire('App hébergée reliée.');
          }, 'Vérification…'),
        },
        champ('adresse', {required: true, placeholder: 'https://budget.….ts.net'}, 'Adresse'),
        champ('code', {required: true, inputMode: 'numeric', placeholder: '1234 5678'}, 'Code à 8 chiffres'),
        el('button.go', {}, 'Relier'),
      ),
    ),
  );

const ajouter = () =>
  el(
    'section',
    {},
    el('h2', {}, 'Ajouter un livret, un PEA ou un prêt'),
    el(
      'p.doux',
      {},
      'L’accès gratuit des banques ne donne que les comptes courants. Saisis ici les soldes que l’app ne sait pas lire : un rappel s’affiche quand un solde a plus d’un mois.',
    ),
    el(
      'form.outils',
      {
        onsubmit: agir(async ev => {
          const f = ev.target.elements;
          await envoyer('ajouter', {
            nom: f.nom.value,
            banque: f.banque.value,
            type: f.type.value,
            solde: f.solde.value,
            devise: f.devise.value,
          });
          await charger();
          dire('Compte ajouté.');
        }),
      },
      el('label', {}, 'Nom', el('input', {name: 'nom', required: true, placeholder: 'ex. Livret A'})),
      el('label', {}, 'Banque', el('input', {name: 'banque', placeholder: 'ex. SG'})),
      el('label', {}, 'Type', el('select', {name: 'type'}, options('epargne'))),
      el(
        'label',
        {},
        'Solde (ou reste à rembourser)',
        el('input', {name: 'solde', required: true, inputMode: 'decimal', placeholder: 'ex. 1250,40'}),
      ),
      el('label', {}, 'Devise', devises('EUR')),
      el('button.go', {}, 'Ajouter'),
    ),
  );

function importer() {
  const qui = el(
    'select',
    {
      name: 'compte',
      onchange: () => {
        nom.hidden = !!qui.value;
      },
    },
    el('option', {value: ''}, 'Nouveau compte'),
    E.comptes.map(c => el('option', {value: c.id}, `${c.banque} ${c.nom}`.trim())),
  );
  const nom = el('label', {}, 'Nom du compte', el('input', {name: 'nom', placeholder: 'ex. Compte SG'}));
  return el(
    'section',
    {},
    el('h2', {}, 'Importer un fichier CSV'),
    el(
      'p.doux',
      {},
      'Solution de secours, à télécharger depuis le site web de ta banque. Les opérations déjà connues ne sont pas ajoutées deux fois.',
    ),
    el(
      'form.outils',
      {
        onsubmit: agir(async ev => {
          const f = ev.target.elements;
          const o = new Uint8Array(await f.fichier.files[0].arrayBuffer());
          let s = '';
          for (const x of o) s += String.fromCharCode(x);
          const r = await envoyer('csv', {
            contenu: btoa(s),
            compte: f.compte.value,
            nom: f.nom.value,
            solde: f.solde.value,
          });
          poserMois('');
          await charger();
          dire(
            `${r.ajoutees} opération(s) ajoutée(s), ${r.deja} déjà connue(s)${r.ignorees ? `, ${r.ignorees} ligne(s) illisible(s)` : ''}.`,
          );
        }, 'Import…'),
      },
      el(
        'label',
        {},
        'Fichier',
        el('input', {name: 'fichier', type: 'file', accept: '.csv,.txt,.tsv', required: true}),
      ),
      el('label', {}, 'Vers', qui),
      nom,
      el('label', {}, 'Solde actuel', el('input', {name: 'solde', inputMode: 'decimal', placeholder: 'ex. 1250,40'})),
      el('button.go', {}, 'Importer'),
    ),
  );
}
