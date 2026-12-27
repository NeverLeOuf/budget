// Noter une opération en quelques secondes. La banque l'enverra plus tard : l'app reconnaît alors la même et n'en garde qu'une.
import {E} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {centimes, euros} from '../noyau/format.js';
import {envoyer} from '../noyau/api.js';
import {charger, peutNoter} from '../noyau/navigation.js';
import {agir, dire} from '../composants/message.js';
import {champ, segments} from '../composants/base.js';
import {fermerFeuille, ouvrirFeuille} from '../composants/feuille.js';
import {icone} from '../composants/icones.js';

const comptesPossibles = () => E.comptes.filter(c => ['courant', 'epargne'].includes(c.type));
const simple = t =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

// Les marchands du mois affiché, du plus fréquent au plus rare, avec leur catégorie.
function habitudes(entree) {
  const l = new Map();
  for (const o of E.operations) {
    if (o.montant > 0 !== entree || ['Virement interne', 'Épargne'].includes(o.cat)) continue;
    const x = l.get(o.nom) || {nom: o.nom, cat: o.cat, n: 0};
    x.n++;
    l.set(o.nom, x);
  }
  return [...l.values()].sort((a, b) => b.n - a.n);
}

export function saisir() {
  if (!E || !peutNoter()) return;
  const comptes = comptesPossibles();
  let entree = false,
    categorie = '', // vide : l'app la devine d'après le nom
    quand = 0; // jours avant aujourd'hui, ou null pour une date choisie

  const somme = el('input.saisie-montant', {
    // Le clavier numérique d'un iPhone n'a pas de signe : le sens se choisit au-dessus.
    name: 'montant',
    inputMode: 'decimal',
    placeholder: '0,00',
    autocomplete: 'off',
    required: true,
    ariaLabel: 'Montant en euros',
    oninput: () => majBouton(),
  });
  const nom = el('input', {
    name: 'libelle',
    autocomplete: 'off',
    maxLength: 80,
    enterKeyHint: 'done',
    placeholder: 'ex. Boulangerie',
    oninput: () => proposer(),
  });
  const bouton = el('button.go.large', {}, 'Noter');
  const propositions = el('.puces-f', {role: 'group', ariaLabel: 'Marchands habituels'});
  const categories = el('.puces-f', {role: 'group', ariaLabel: 'Catégorie'});
  const date = champ('date', {type: 'date', max: E.aujourdhui, value: E.aujourdhui}, 'Date');

  const majBouton = () => {
    const c = centimes(somme.value);
    bouton.textContent = c > 0 ? `Noter ${entree ? '+' : '−'} ${euros(c)}` : 'Noter';
  };
  const choisir = x => {
    nom.value = x.nom;
    categorie = x.cat;
    proposer();
    dessinerCategories();
    if (!somme.value) somme.focus();
  };
  function proposer() {
    const q = simple(nom.value),
      l = habitudes(entree).filter(x => simple(x.nom).includes(q) && simple(x.nom) !== q);
    propositions.replaceChildren(
      ...l.slice(0, 6).map(x => el('button.puce-f', {type: 'button', onclick: () => choisir(x)}, icone(x.cat), x.nom)),
    );
    propositions.hidden = !l.length;
  }
  function dessinerCategories() {
    const frequentes = habitudes(entree).map(x => x.cat);
    const l = [...new Set([...(entree ? ['Revenus'] : []), ...frequentes, ...E.categories])];
    const puce = (c, texte) =>
      el(
        'button.puce-f',
        {
          type: 'button',
          'aria-pressed': categorie === c,
          onclick: () => {
            categorie = c;
            dessinerCategories();
          },
        },
        c && icone(c),
        texte,
      );
    const x = categories.scrollLeft;
    categories.replaceChildren(puce('', 'Deviner'), ...l.map(c => puce(c, c)));
    categories.scrollLeft = x;
  }
  const reculer = n => {
    const d = new Date(E.aujourdhui + 'T12:00');
    d.setDate(d.getDate() - n);
    return d.toLocaleDateString('sv');
  };

  const formulaire = el(
    'form.saisie',
    {
      onsubmit: agir(async () => {
        const compte = formulaire.elements.compte.value,
          libelle = nom.value.trim();
        const {id} = await envoyer('saisir', {
          montant: somme.value,
          sens: entree ? 'entree' : 'sortie',
          libelle,
          categorie,
          compte,
          date: quand === null ? formulaire.elements.date.value : reculer(quand),
        });
        localStorage.compteSaisie = compte;
        fermerFeuille();
        await charger();
        dire(`Noté : ${libelle || categorie}.`, 'Annuler', async () => {
          await envoyer('operation-supprimer', {id});
          await charger();
        });
      }),
    },
    segments(
      [
        ['', 'Dépense'],
        ['1', 'Rentrée'],
      ],
      '',
      k => {
        entree = !!k;
        categorie = '';
        majBouton();
        proposer();
        dessinerCategories();
      },
      'Sens',
    ),
    el('.saisie-somme', {}, somme, el('span', {'aria-hidden': 'true'}, '€')),
    el('label', {}, 'Où, ou pour quoi', nom),
    propositions,
    el('div', {}, el('span.doux', {}, 'Catégorie'), categories),
    el(
      '.outils',
      {},
      segments(
        [
          ['0', 'Aujourd’hui'],
          ['1', 'Hier'],
          ['', 'Autre jour'],
        ],
        '0',
        k => {
          quand = k === '' ? null : +k;
          date.hidden = quand !== null;
        },
        'Jour',
      ),
      date,
    ),
    el(
      'label',
      {hidden: comptes.length < 2},
      'Compte',
      el(
        'select',
        {name: 'compte'},
        comptes.map(c => el('option', {value: c.id, selected: c.id === localStorage.compteSaisie}, c.titre)),
      ),
    ),
    bouton,
  );
  date.hidden = true;
  proposer();
  dessinerCategories();
  ouvrirFeuille('Noter une opération', document.querySelector('#noter'), formulaire);
  somme.focus({preventScroll: true}); // dans le geste même : c'est ce qui ouvre le clavier d'un iPhone
}
