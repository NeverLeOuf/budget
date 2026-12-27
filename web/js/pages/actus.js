import {E, vue, mode} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {bloc} from '../noyau/rendu.js';
import {ilya, maj, jour} from '../noyau/format.js';
import {lire, panne} from '../noyau/api.js';
import {garde} from '../noyau/reserve.js';
import {dire} from '../composants/message.js';
import {lien, carte, segments, tete, plusTard, articles} from '../composants/base.js';

// Sujets proposés : [nom, couleur, ce qui, dans les comptes, le choisit d'office]. Ce choix se fait ici, rien n'est envoyé.
const aType = k => E.comptes.some(c => c.type === k),
  aDepense = k => E.depenses.some(c => c.nom === k);

const SUJETS = {
  livrets: ['Livrets et épargne', 'cat-3', () => aType('epargne')],
  bourse: ['Bourse et PEA', 'cat-1', () => aType('placement')],
  credit: ['Prêts et crédit', 'cat-2', () => aType('pret')],
  banques: ['Banques et arnaques', 'cat-1', () => aType('courant')],
  conso: ['Prix et courses', 'cat-2', () => aDepense('Courses')],
  logement: ['Logement', 'cat-1', () => aDepense('Logement')],
  impots: ['Impôts', 'cat-3'],
  travail: ['Emploi et salaires', 'cat-3'],
  energie: ['Énergie', 'cat-2'],
  tech: ['Tech et IA', 'cat-1'],
  jeux: ['Jeux vidéo', 'cat-2'],
  crypto: ['Crypto', 'cat-1'],
};

export const mesSujets = () => garde('sujets') || Object.keys(SUJETS).filter(k => SUJETS[k][2]?.());

// Le fil : un article à la une, puis les autres groupés par jour. Chacun peut être gardé pour plus tard ou masqué.
function fil(l, rafraichir) {
  const gardes = garde('gardes') || [];
  const info = a => {
    const x = SUJETS[a.sujet];
    return el(
      '.info',
      {},
      x && el('span.theme', {style: `--c:var(--${x[1]})`}, x[0]),
      el('span', {}, `${a.source} · ${ilya(a.t)}`),
      a.source === 'BCE' && el('span', {}, 'en anglais'),
    );
  };
  const article = (a, une) => {
    const deja = gardes.some(x => x.lien === a.lien),
      avant = garde('masques') || [];
    return el(
      'article',
      {className: une ? 'une' : ''},
      lien(a.lien, une && el('small', {}, 'Le plus récent'), el(une ? 'strong' : 'span', {}, a.titre), info(a)),
      el(
        '.gestes',
        {},
        el(
          'button',
          {
            type: 'button',
            'aria-pressed': deja,
            title: deja ? 'Ne plus garder' : 'Garder pour plus tard',
            ariaLabel: (deja ? 'Ne plus garder : ' : 'Garder : ') + a.titre,
            onclick: () => {
              garde('gardes', deja ? gardes.filter(x => x.lien !== a.lien) : [a, ...gardes].slice(0, 100));
              rafraichir();
            },
          },
          deja ? '★' : '☆',
        ),
        !deja &&
          el(
            'button',
            {
              type: 'button',
              title: 'Pas intéressé',
              ariaLabel: 'Masquer : ' + a.titre,
              onclick: () => {
                garde('masques', [a.lien, ...avant].slice(0, 300));
                rafraichir();
                dire('Article masqué.', 'Annuler', () => {
                  garde('masques', avant);
                  rafraichir();
                });
              },
            },
            '✕',
          ),
      ),
    );
  };
  const jours = new Map();
  for (const a of l.slice(1)) {
    const j = new Date(a.t * 1000).toLocaleDateString('sv');
    jours.set(j, [...(jours.get(j) || []), a]);
  }
  const auj = new Date().toLocaleDateString('sv'),
    hier = new Date(Date.now() - 864e5).toLocaleDateString('sv');
  return [
    article(l[0], true),
    ...[...jours].map(([j, x]) =>
      el(
        'section',
        {},
        el(
          'h2',
          {},
          j === auj
            ? 'Aujourd’hui'
            : j === hier
              ? 'Hier'
              : maj(jour(j, {weekday: 'long', day: 'numeric', month: 'long'})),
        ),
        x.map(a => article(a)),
      ),
    ),
  ];
}

export const urlSujets = l => '/api/sujets?s=' + [...l].sort().join(',');

export const actus = () => [bloc('actus', pageActus)];

function pageActus() {
  let q = '',
    n = 0;
  const zone = el('.fil'),
    sujets = new Set(mesSujets()),
    choix = el('section.choix-sujets'),
    onglets = el('div');
  const poser = (l, rien) => {
    const m = new Set(garde('masques') || []),
      v = l.filter(a => (vue.actus === 'gardes' || !m.has(a.lien)) && a.titre.toLowerCase().includes(q));
    zone.replaceChildren(
      ...(v.length ? fil(v, voir) : [carte(null, el('p.doux', {}, q ? 'Aucun titre ne contient ce mot.' : rien))]),
    );
  };
  const voir = () => {
    const moi = ++n,
      k = vue.actus,
      nb = (garde('gardes') || []).length;
    onglets.replaceChildren(
      segments(
        [
          ['toi', 'Pour toi'],
          ['une', 'À la une'],
          ['gardes', 'Gardés' + (nb ? ` (${nb})` : '')],
        ],
        k,
        x => {
          vue.actus = x;
          voir();
        },
        'Articles',
      ),
    );
    choix.hidden = k !== 'toi';
    if (k === 'gardes') return poser(garde('gardes') || [], 'Clique ☆ sur un article pour le retrouver ici.');
    if (k === 'toi' && !sujets.size) return poser([], 'Choisis au moins un sujet ci-dessus.');
    const p = lire(k === 'une' ? '/api/actus' : urlSujets(sujets)),
      montrer = l => moi === n && poser(l, 'Aucun article cette semaine.');
    if (p.valeur) montrer(p.valeur);
    else if (!zone.children.length)
      zone.replaceChildren(el('.attente', {style: 'height:500px', role: 'status', ariaLabel: 'Chargement'}));
    else zone.style.opacity = 0.5;
    (p.suite || p)
      .then(l => {
        if (l !== p.valeur) montrer(l);
      })
      .catch(e => moi === n && !p.valeur && zone.replaceChildren(carte(null, el('p.doux', {}, panne(e)))))
      .finally(() => {
        if (moi === n) zone.style.opacity = '';
      });
  };
  choix.append(
    el('h2', {}, 'Tes sujets'),
    el(
      'p.doux',
      {},
      garde('sujets')
        ? 'Tes sujets : clique pour en ajouter ou en enlever.'
        : 'Choisis d’après tes comptes. Clique pour ajouter ou enlever un sujet.',
    ),
    el(
      '.puces-f',
      {role: 'group', ariaLabel: 'Tes sujets'},
      Object.entries(SUJETS).map(([k, [nom, c]]) =>
        el(
          'button.puce-f',
          {
            type: 'button',
            style: `--c:var(--${c})`,
            'aria-pressed': sujets.has(k),
            onclick: ev => {
              sujets.has(k) ? sujets.delete(k) : sujets.add(k);
              ev.currentTarget.setAttribute('aria-pressed', sujets.has(k));
              garde('sujets', [...sujets]);
              voir();
            },
          },
          el('i.point'),
          nom,
        ),
      ),
    ),
  );
  voir();
  return [
    tete(
      'Actualités',
      el('input', {
        type: 'search',
        placeholder: 'Filtrer les titres',
        ariaLabel: 'Filtrer les titres',
        oninput: ev => {
          q = ev.target.value.toLowerCase();
          voir();
        },
      }),
    ),
    el('.outils', {}, onglets),
    el(
      '.principal.actus',
      {},
      choix,
      zone,
      el(
        'div',
        {},
        plusTard(
          lire('/api/titres?mode=' + mode),
          d => {
            const x = pressePerso(d);
            return x && carte('Tes titres dans la presse', x);
          },
          0,
        ),
        el(
          'details.discret-d',
          {},
          el('summary', {}, 'D’où viennent ces articles ?'),
          el(
            'p.doux',
            {},
            '« Pour toi » cherche tes sujets dans Google Actualités, chez une dizaine de journaux français. Seul le nom du sujet est envoyé, rien sur tes comptes. « À la une » : BFM Business, Le Monde, Le Figaro et la Banque centrale européenne. Toujours du plus récent au plus ancien.',
          ),
        ),
      ),
    ),
  ];
}

function pressePerso(d) {
  const t = [...new Map([...d.portefeuille.lignes, ...d.suivis].map(x => [x.symbole, x])).values()].slice(0, 5);
  if (!t.length) return null;
  return t.map(x =>
    el(
      'div',
      {},
      el('h3', {}, el('a', {href: '#bourse/' + x.symbole}, x.nom)),
      plusTard(
        lire(`/api/presse?nom=${encodeURIComponent(x.nom)}&genre=${x.genre || ''}`),
        l => articles(l.slice(0, 2)),
        60,
      ),
    ),
  );
}
