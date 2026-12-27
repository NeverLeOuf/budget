// Mise à jour ciblée : une page décrit ses blocs, et seuls ceux dont les données ont changé sont redessinés.
// Un bloc gardé garde aussi sa saisie en cours, ses volets ouverts et sa position.
import {el} from './dom.js';
import {suivre} from './etat.js';
import {relier} from './animation.js';

// bloc('depenses', () => carte(…)) : rendre() renvoie un élément, une liste ou rien.
export const bloc = (cle, rendre) => ({cle, rendre});
// groupe('colonnes', '.principal', bloc(…), bloc(…)) : un élément qui reste en place et contient d'autres blocs.
export const groupe = (cle, forme, ...enfants) => ({cle, forme, enfants});

const poses = new WeakMap(); // zone → Map(clé → {noeuds, aJour})

const listeDe = x => [x].flat(4).filter(n => n !== null && n !== undefined && n !== false && n !== '');

function rendreBloc(b, avant) {
  if (b instanceof Node) return {noeuds: [b]};
  if (b.enfants) {
    const noeud = avant?.noeuds[0] || el(b.forme);
    poser(noeud, b.enfants);
    return {noeuds: [noeud]};
  }
  if (avant?.aJour()) return avant;
  const {resultat, aJour} = suivre(b.rendre);
  const noeuds = listeDe(resultat);
  if (avant) {
    relier(avant.noeuds, noeuds);
    garderFocus(avant.noeuds, noeuds);
  }
  return {noeuds, aJour};
}

// Un bouton de réglage redessine souvent son propre bloc : le clavier reste au même endroit.
function garderFocus(anciens, nouveaux) {
  const actif = document.activeElement;
  let n = actif;
  const chemin = [];
  while (n && !anciens.includes(n)) {
    chemin.unshift(n.parentNode ? [...n.parentNode.childNodes].indexOf(n) : -1);
    n = n.parentNode;
  }
  if (!n) return;
  let cible = nouveaux[anciens.indexOf(n)];
  for (const i of chemin) cible = cible?.childNodes[i];
  if (cible?.tagName === actif.tagName) queueMicrotask(() => cible.focus({preventScroll: true}));
}

export function poser(zone, blocs) {
  const avant = poses.get(zone) || new Map();
  const apres = new Map();
  for (const b of listeDe(blocs)) {
    const cle = b.cle ?? b;
    if (apres.has(cle)) throw Error(`Deux blocs portent le même nom : ${cle}`);
    apres.set(cle, rendreBloc(b, avant.get(cle)));
  }
  poses.set(zone, apres);
  placer(
    zone,
    [...apres.values()].flatMap(x => x.noeuds),
  );
}

// Ne touche qu'aux éléments ajoutés, retirés ou déplacés.
function placer(zone, noeuds) {
  const gardes = new Set(noeuds);
  for (const n of [...zone.childNodes]) if (!gardes.has(n)) n.remove();
  let ici = zone.firstChild;
  for (const n of noeuds) {
    if (n === ici) ici = ici.nextSibling;
    else zone.insertBefore(n, ici);
  }
}

// Remplace tout le contenu d'une zone : les montants, jauges et courbes de même nom passent d'une valeur à l'autre.
export function remplacer(zone, ...contenu) {
  const noeuds = listeDe(contenu);
  relier(
    [...zone.childNodes],
    noeuds.filter(n => n instanceof Node),
  );
  zone.replaceChildren(...noeuds);
}

export function vider(zone) {
  poses.delete(zone);
  zone.replaceChildren();
}
