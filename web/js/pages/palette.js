import {E, masque, mode, vue} from '../noyau/etat.js';
import {$, el} from '../noyau/dom.js';
import {court, euros} from '../noyau/format.js';
import {lire} from '../noyau/api.js';
import {basculer, POUR_INVITE, dessiner, allerTitre} from '../noyau/navigation.js';
import {OUTILS} from './outils.js';

// ---------- Recherche partout (Ctrl K) ----------
export const palette = $('#palette');

export function ouvrirPalette() {
  if (palette.open || !E) return;
  const aller = h => () => {
      location.hash = h;
    },
    simple = t =>
      t
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
  const fixes = [
    ...[...document.querySelectorAll('#onglets a:not([hidden])')].map(a => [
      a.textContent.trim(),
      'Page',
      aller(a.hash),
      a.hash.slice(1),
    ]),
    ['Connecter une banque, importer un fichier', 'Page', aller('comptes/connexions')],
    ['iPhone, Mac et autres appareils', 'Page', aller('comptes/appareils')],
    ...(E.local ? [['Sauvegarder mes données', 'Page', aller('comptes/sauvegarde')]] : []),
    ['Trier mes dépenses', 'Page', aller('trier')],
    ...Object.entries(OUTILS).map(([k, o]) => [o[0], 'Outil · ' + o[1], aller('outils/' + k)]),
    [masque ? 'Afficher les montants' : 'Masquer les montants', 'Action', () => $('#masquer').click()],
    [
      mode === 'demo' ? 'Voir mes données' : 'Voir l’exemple',
      'Action',
      () => basculer(mode === 'demo' ? 'reel' : 'demo'),
    ],
    ...E.categories.map(c => [c, 'Catégorie', aller('operations/' + encodeURIComponent(c))]),
  ].filter(
    f =>
      !E.invite ||
      f[1] === 'Catégorie' ||
      f[0].endsWith('les montants') ||
      (f[1] === 'Page' && POUR_INVITE.includes(f[3])),
  );
  let n = 0,
    minuteur,
    l = [],
    pos = 0;
  const liste = el('ul', {role: 'listbox', id: 'resultats'}),
    champ0 = el('input', {
      type: 'search',
      placeholder: 'Une page, un outil, une dépense, une action…',
      ariaLabel: 'Rechercher',
      autocomplete: 'off',
      role: 'combobox',
      'aria-controls': 'resultats',
      'aria-expanded': 'true',
      oninput: () => {
        voir();
      },
      onkeydown: ev => {
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (l.length) viser((pos + (ev.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length);
        }
        if (ev.key === 'Enter') {
          ev.preventDefault();
          l[pos] && choisir(l[pos]);
        }
      },
    });
  const choisir = x => {
    palette.close();
    x[2]();
  };
  const viser = i => {
    pos = i;
    [...liste.children].forEach((e, j) => e.setAttribute('aria-selected', j === i));
    liste.children[i]?.scrollIntoView({block: 'nearest'});
    champ0.setAttribute('aria-activedescendant', l.length ? 'r' + i : '');
  };
  const poser = x => {
    l = x;
    liste.replaceChildren(
      ...(l.length
        ? l.map((r, i) =>
            el(
              'li',
              {
                role: 'option',
                id: 'r' + i,
                onclick: () => choisir(r),
                onpointermove: () => {
                  if (pos !== i) viser(i);
                },
              },
              el('span', {}, r[0]),
              el('small.doux', {}, r[1]),
            ),
          )
        : [el('li.doux', {}, 'Rien trouvé.')]),
    );
    viser(0);
  };
  const voir = () => {
    const brut = champ0.value.trim(),
      q = simple(brut),
      moi = ++n;
    clearTimeout(minuteur);
    const pages = fixes.filter(f => simple(f[0] + ' ' + f[1]).includes(q)).slice(0, q ? 6 : 9);
    poser(pages);
    if (q.length > 1)
      minuteur = setTimeout(() => {
        const plus = (p, f) =>
          p
            .then(d => {
              if (moi === n && palette.open) {
                const garde = pos,
                  neuf = f(d);
                if (neuf.length) {
                  poser([...l, ...neuf]);
                  viser(garde);
                }
              }
            })
            .catch(() => {});
        plus(lire(`/api/operations?mode=${mode}&q=${encodeURIComponent(brut)}&cat=&sens=`), d =>
          d.operations.slice(0, 5).map(o => [
            o.nom,
            `Opération · ${court(o.date)} · ${euros(o.montant)}`,
            () => {
              vue.recherche = brut;
              vue.sens = '';
              location.hash === '#operations' ? dessiner() : (location.hash = 'operations');
            },
          ]),
        );
        if (!E.invite)
          plus(lire('/api/chercher?q=' + encodeURIComponent(brut)), d =>
            d.slice(0, 4).map(t => [t.nom, `${t.genre} · ${t.place}`, () => allerTitre(t)]),
          );
      }, 200);
  };
  palette.replaceChildren(champ0, liste);
  voir();
  palette.showModal();
  champ0.focus();
}
