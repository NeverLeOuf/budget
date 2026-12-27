import {masque} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {nombre} from '../noyau/format.js';
import {champ} from './base.js';

// Formulaire à gauche, résultat recalculé à chaque frappe à droite.
export function simulateur(champs, calcul, note) {
  const sortie = el('.resultat', {ariaLive: 'polite'});
  const f = el(
    'form',
    {onsubmit: ev => ev.preventDefault(), oninput: () => maj()},
    champs.map(([n, t, v, suf]) =>
      champ(n, {value: String(v).replace('.', ','), inputMode: 'decimal'}, t + (suf ? ` (${suf})` : '')),
    ),
  );
  const maj = () => {
    const v = Object.fromEntries(champs.map(([n, , , suf]) => [n, nombre(f.elements[n].value, suf === '€')]));
    sortie.replaceChildren(...[calcul(v)].flat(2).filter(Boolean));
  };
  maj();
  f.prepend(el('h2', {}, 'Tes chiffres'), masque ? el('p.doux', {}, 'Montants masqués : ce sont des exemples.') : '');
  return [el('.deux', {}, f, sortie), note && el('p.a-savoir', {}, el('b', {}, 'À savoir. '), note)];
}
