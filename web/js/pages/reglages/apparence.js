import {E, masque, mode} from '../../noyau/etat.js';
import {el} from '../../noyau/dom.js';
import {basculer} from '../../noyau/navigation.js';
import {choisirPreset, choisirTheme, preset, PRESETS, theme, THEMES} from '../../noyau/theme.js';
import {carte, segments} from '../../composants/base.js';
import {basculerDiscret} from '../../composants/discret.js';

// Un aperçu peint avec les vraies couleurs du préréglage : l'attribut suffit à les appliquer à ce seul bouton.
const apercu = ([cle, nom, role]) =>
  el(
    'button.preset',
    {
      type: 'button',
      'data-preset': cle || 'ocean',
      'aria-pressed': preset() === cle,
      onclick: ev => {
        choisirPreset(cle);
        for (const b of ev.currentTarget.parentNode.children) b.setAttribute('aria-pressed', b === ev.currentTarget);
      },
    },
    el('span.preset-vue', {'aria-hidden': 'true'}, el('i'), el('i'), el('i'), el('b')),
    el('strong', {}, nom),
    el('small', {}, role),
  );

export const apparence = () => [
  carte(
    'Thème',
    segments(THEMES, theme(), choisirTheme, 'Thème'),
    el('p.doux', {style: 'margin-top:12px'}, 'Automatique suit le réglage de ton appareil, jour et nuit.'),
  ),
  carte('Couleurs', el('.presets', {role: 'group', ariaLabel: 'Couleurs'}, PRESETS.map(apercu))),
  carte(
    'Mode discret',
    el(
      'p.doux',
      {},
      'Cache tes montants et floute tes courbes. L’œil en haut de l’écran, ou la touche M, fait pareil.',
    ),
    segments(
      [
        [false, 'Montants visibles'],
        [true, 'Montants cachés'],
      ],
      masque,
      k => k !== masque && basculerDiscret(),
      'Mode discret',
    ),
  ),
  !E.invite &&
    carte(
      'Données affichées',
      el('p.doux', {}, 'L’exemple montre des comptes fictifs, sans toucher aux tiens.'),
      segments(
        [
          ['reel', 'Mes données'],
          ['demo', 'Exemple'],
        ],
        mode,
        basculer,
        'Données affichées',
      ),
    ),
  el('p.doux', {}, 'Ces choix restent sur cet appareil.'),
];
