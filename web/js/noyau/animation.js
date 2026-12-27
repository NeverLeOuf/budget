// Transitions : un montant, une jauge ou une courbe part de ce qu'il montrait avant. Rien ne bouge si l'appareil demande moins
// d'animations, ni pour un élément qui vient d'apparaître.
import {calme, el} from './dom.js';
import {masque} from './etat.js';
import {euros} from './format.js';

export const DUREE = 320;
export const COURBE = 'cubic-bezier(.22,.8,.2,1)'; // la même que --courbe dans jetons.css
export const doux = t => 1 - (1 - t) ** 3; // rapide au départ, posé à l'arrivée

// avancer(part de 0 à 1) à chaque image. La dernière image vaut toujours exactement 1.
export function transition(avancer, vivant = () => true) {
  if (calme.matches || document.hidden) return avancer(1);
  const debut = performance.now();
  const image = maintenant => {
    const t = Math.min(1, Math.max(0, (maintenant - debut) / DUREE));
    avancer(doux(t));
    if (t < 1 && vivant()) requestAnimationFrame(image);
    else if (t < 1) avancer(1);
  };
  avancer(0);
  requestAnimationFrame(image);
}

// Donne un nom à un élément animable. depuis(etat) reçoit l'état de l'élément du même nom qu'il remplace.
export function animable(noeud, cle, etat, depuis) {
  noeud.dataset.anime = cle;
  noeud.anime = {etat, depuis};
  return noeud;
}

const animables = noeuds =>
  noeuds.flatMap(n =>
    n instanceof Element
      ? [...(n.anime ? [n] : []), ...[...n.querySelectorAll('[data-anime]')].filter(x => x.anime)]
      : [],
  );

export function relier(anciens, nouveaux) {
  const avant = new Map(animables(anciens).map(n => [n.dataset.anime, n.anime.etat]));
  if (!avant.size) return;
  for (const n of animables(nouveaux)) if (avant.has(n.dataset.anime)) n.anime.depuis(avant.get(n.dataset.anime));
}

// Un montant en centimes qui défile jusqu'à sa valeur. ecrire(centimes) renvoie le texte ou les éléments à montrer.
export function montant(cle, centimes, ecrire = c => euros(c, 0)) {
  const etat = {montre: centimes};
  const noeud = el('data', {}, ecrire(centimes)); // et non span : bien des règles de style visent les span
  return animable(noeud, cle, etat, avant => {
    const depart = avant.montre;
    if (masque || depart === centimes) return;
    transition(
      t => {
        etat.montre = t === 1 ? centimes : Math.round(depart + (centimes - depart) * t);
        noeud.replaceChildren(...[ecrire(etat.montre)].flat());
      },
      () => noeud.isConnected,
    );
  });
}

// Un élément qui part de sa taille d'avant, sans refaire la mise en page. de : ancienne taille sur nouvelle.
export function etirer(noeud, axe, de) {
  if (calme.matches || Math.abs(de - 1) < 0.002) return;
  noeud.animate([{transform: `scale${axe}(${de})`}, {transform: 'none'}], {duration: DUREE, easing: COURBE});
}

// La barre pleine d'une jauge, largeur en pour cent.
export function jauge(cle, part, attrs = {}) {
  const largeur = Math.max(0, Math.min(100, part || 0));
  const noeud = el('i', {...attrs, style: `width:${largeur}%;${attrs.style || ''}`});
  return animable(noeud, cle, {largeur}, avant => {
    if (largeur) etirer(noeud, 'X', avant.largeur / largeur);
  });
}
