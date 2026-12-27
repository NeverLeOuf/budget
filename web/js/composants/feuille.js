// Une fenêtre au-dessus de la page : au centre sur un ordinateur, montée du bas sur un téléphone.
import {$, el} from '../noyau/dom.js';
import {tirer} from '../noyau/gestes.js';

const feuille = $('#feuille');
feuille.addEventListener('click', ev => {
  if (ev.target === feuille) feuille.close(); // à côté de la fenêtre
});

export const fermerFeuille = () => feuille.close();
export function ouvrirFeuille(titre, ...contenu) {
  if (feuille.open) return;
  const tete = el(
    '.feuille-tete',
    {},
    el('h2', {id: 'feuille-titre'}, titre),
    el('button.fermer', {type: 'button', ariaLabel: 'Fermer', onclick: fermerFeuille}, '✕'),
  );
  const poignee = el('.poignee', {'aria-hidden': 'true'});
  feuille.replaceChildren(el('.feuille', {}, poignee, tete, ...contenu));
  tirer(poignee, feuille, fermerFeuille);
  feuille.showModal();
}
