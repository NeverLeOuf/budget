// Passer d'une vue à l'autre : les onglets restent en place, le contenu arrive du côté où se trouve la nouvelle vue.
import {contenu} from './dom.js';
import {POSE, ressort} from './ressort.js';

const PAS = 32; // px
const VISIBLES = 12; // les blocs suivants sont sous l'écran

let geste = null;
function blocs() {
  const l = [...contenu.children],
    onglets = l.findIndex(n => n.matches('.sous-onglets'));
  return l.slice(onglets + 1, onglets + 1 + VISIBLES);
}
const estompe = d => String(1 - 0.65 * Math.min(1, Math.abs(d) / PAS));
const aCote = x => ({translate: x ? `${x}px 0` : ''});
// Un bloc posé ne garde aucune trace du mouvement : une page mise à jour reste identique à une page neuve.
const nettoyer = l => l.forEach(n => n.getAttribute('style') === '' && n.removeAttribute('style'));

// Pendant le balayage, le contenu suit le doigt.
export function suivreDoigt(x) {
  geste ||= ressort(blocs(), aCote);
  geste.poser(x);
}
// Le geste n'a pas suffi : le contenu revient, avec l'élan du doigt.
export function revenir(vitesse) {
  geste?.vers(0, POSE, vitesse);
  geste = null;
  nettoyer(blocs());
}

// sens : 1 vers la vue suivante, -1 vers la précédente, 0 pour une autre rubrique, qui arrive du bas.
export function arriver(sens) {
  geste = null;
  const pose = d => ({
    translate: d ? (sens ? `${d}px 0` : `0 ${d / 2}px`) : '',
    opacity: d ? estompe(d) : '',
  });
  const l = blocs();
  ressort(l, pose, (sens || 1) * PAS).vers(0, POSE);
  nettoyer(l);
}
