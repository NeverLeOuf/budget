// Ce que l'app garde sur cet appareil : blocs de l'accueil, sujets d'actualité, dépenses partagées, suivis épinglés.
import {noter} from './etat.js';

// garde(cle) lit, garde(cle, valeur) enregistre.
export function garde(cle, valeur) {
  try {
    if (valeur === undefined) {
      const lu = localStorage[cle];
      noter('reserve.' + cle, () => localStorage[cle] === lu);
      return JSON.parse(lu || 'null');
    }
    localStorage[cle] = JSON.stringify(valeur);
  } catch (e) {
    /* stockage plein ou abîmé : on repart de zéro */
  }
  return valeur ?? null;
}
