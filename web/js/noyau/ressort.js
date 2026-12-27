// Un ressort qu'on peut reprendre en vol : une nouvelle cible part de la position et de la vitesse du moment, sans saut.
// Le mouvement est calculé d'avance puis confié au navigateur, qui le joue même si la page est occupée.
import {calme} from './dom.js';

// periode : temps de réponse en secondes. amorti : 1 se pose sans dépasser, moins de 1 dépasse un peu.
export const VIF = {periode: 0.22, amorti: 1};
export const SOUPLE = {periode: 0.3, amorti: 0.86};
export const POSE = {periode: 0.28, amorti: 1};
export const GRAND = {periode: 0.34, amorti: 1};

const IMAGE = 1 / 60;
const LIMITE = 1.2; // secondes : aucun mouvement ne dure plus

// L'écart à la cible et la vitesse, t secondes après le départ.
export function elan(ecart, vitesse, {periode, amorti}) {
  const w = (2 * Math.PI) / periode;
  if (amorti >= 1) {
    const b = vitesse + w * ecart;
    return t => {
      const e = Math.exp(-w * t);
      return [(ecart + b * t) * e, (b - w * (ecart + b * t)) * e];
    };
  }
  const a = amorti * w,
    wd = w * Math.sqrt(1 - amorti * amorti),
    b = (vitesse + a * ecart) / wd;
  return t => {
    const e = Math.exp(-a * t),
      c = Math.cos(wd * t),
      s = Math.sin(wd * t);
    return [(ecart * c + b * s) * e, ((b * wd - a * ecart) * c - (ecart * wd + a * b) * s) * e];
  };
}

// ecrire(x) donne le style des éléments à la position x. « fin » : en dessous de cet écart, le mouvement est posé.
export function ressort(noeuds, ecrire, x = 0, fin = 0.5) {
  const cibles = [noeuds].flat();
  let vol = null; // {cible, suivre, films}
  const maintenant = () => {
    if (!vol) return [x, 0];
    const t = (vol.films[0]?.currentTime ?? 0) / 1000;
    const [ecart, vitesse] = vol.suivre(t);
    return [vol.cible + ecart, vitesse];
  };
  const arreter = () => {
    [x] = maintenant();
    const films = vol?.films || [];
    vol = null;
    for (const f of films) f.cancel();
  };
  const poser = valeur => {
    arreter();
    x = valeur;
    for (const n of cibles) Object.assign(n.style, ecrire(x));
  };
  return {
    poser, // suit le doigt
    get valeur() {
      return maintenant()[0];
    },
    get vitesse() {
      return maintenant()[1];
    },
    // Rend une promesse : vrai une fois posé, faux si le mouvement a été repris avant.
    vers(cible, reglage = SOUPLE, vitesse = maintenant()[1]) {
      const [depart] = maintenant();
      poser(cible); // le style final est déjà là : l'animation ne fait que passer par-dessus
      if (calme.matches || document.hidden || (Math.abs(depart - cible) < fin && Math.abs(vitesse) < fin))
        return Promise.resolve(true);
      const suivre = elan(depart - cible, vitesse, reglage);
      const images = [];
      let t = 0;
      for (; t < LIMITE; t += IMAGE) {
        const [ecart, v] = suivre(t);
        if (t && Math.abs(ecart) < fin && Math.abs(v) * IMAGE < fin) break;
        images.push(ecrire(cible + ecart));
      }
      images.push(ecrire(cible));
      vol = {cible, suivre, films: cibles.map(n => n.animate(images, {duration: t * 1000}))};
      const lui = vol;
      return (vol.films[0]?.finished ?? Promise.resolve()).then(
        () => {
          if (vol !== lui) return false;
          vol = null;
          return true;
        },
        () => false,
      );
    },
  };
}
