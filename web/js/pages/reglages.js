// Banques, appareils, sauvegarde et apparence. Ce qu'on y voit dépend de l'appareil : voir noyau/rubriques.js.
import {E, poserMois} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {envoyer} from '../noyau/api.js';
import {bloc, groupe} from '../noyau/rendu.js';
import {charger} from '../noyau/navigation.js';
import {agir, dire} from '../composants/message.js';
import {carte, champ, replier, tete} from '../composants/base.js';
import {options} from './comptes.js';
import {apparence} from './reglages/apparence.js';
import {mesAppareils} from './reglages/appareils.js';
import {connecter, etatDesSources, cle} from './reglages/banques.js';
import {sauvegardes} from './reglages/sauvegarde.js';

const VUES = {
  connexions: () =>
    E.local ? banquesEtImport() : [bloc('connecter', () => E.cle && connecter()), bloc('sources', etatDesSources)],
  appareils: () =>
    E.local
      ? [bloc('appareils', mesAppareils), bloc('relais', relais)]
      : [bloc('appareil', cetAppareil), bloc('appareils', () => E.heberge && !E.invite && mesAppareils())],
  sauvegarde: () => [bloc('sauvegardes', sauvegardes)],
  apparence: () => [bloc('apparence', apparence)],
};
export const reglages = vue => [bloc('tete', () => tete('Réglages')), groupe('etroit', '.etroit', ...VUES[vue]())];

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
