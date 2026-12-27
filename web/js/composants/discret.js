// Le mode discret : les montants ne sont plus dans la page, et les courbes sont floutées. Gardé d'une ouverture à l'autre.
import {E, masque, poserMasque} from '../noyau/etat.js';
import {$} from '../noyau/dom.js';
import {dessiner} from '../noyau/navigation.js';

export function basculerDiscret() {
  poserMasque(!masque);
  if (E) dessiner();
}
$('#masquer').onclick = basculerDiscret;
