// L'état partagé de l'app, et le relevé de ce que chaque bloc de page en lit.
// Une page est faite de blocs (rendu.js). Pendant qu'un bloc se dessine, chaque lecture faite ici est notée : le bloc n'est
// redessiné que si l'une d'elles a changé. Il suffit donc de lire E et vue à l'intérieur du bloc, jamais avant.

export let E = null; // la dernière réponse de /api/etat
export let mode = localStorage.mode || 'reel'; // « reel » ou « demo »
export let mois = ''; // le mois demandé ; vide : le plus récent
export let masque = localStorage.masque === '1'; // montants cachés

// Ce que l'utilisateur a choisi à l'écran, gardé tant que l'app est ouverte.
const choix = {
  periode: 'mois', // Flux
  perso: false, // réglages de l'accueil ouverts
  triReguliers: 'date',
  bilan: 'mois',
  an: '', // année du bilan
  suggestions: {}, // catégories proposées par Claude
  passes: new Set(), // marchands mis de côté pendant le tri
  recherche: '',
  sens: '',
  actus: 'toi',
  annees: '10', // projection
  risque: null, // part en actions de la projection
  duree: '182', // courbe du patrimoine
  courbe: 'net',
  ouverts: new Set(), // types de compte dépliés dans Patrimoine
  banques: null, // liste d'Enable Banking, lue à la demande
};

let releve = null; // Map(clé → fonction qui dit si la valeur lue est toujours la même)
export const noter = (cle, inchange) => {
  if (releve && !releve.has(cle)) releve.set(cle, inchange);
};

// Exécute rendre() et renvoie son résultat, avec de quoi savoir s'il est encore à jour.
export function suivre(rendre) {
  const avant = releve;
  const lu = (releve = new Map());
  noter('commun', commun(E, mode, masque));
  try {
    const resultat = rendre();
    return {resultat, aJour: () => [...lu.values()].every(inchange => inchange())};
  } finally {
    releve = avant;
  }
}
const commun = (e, m, c) => () =>
  m === mode && c === masque && e?.aujourdhui === E?.aujourdhui && e?.invite === E?.invite;

// Comparer deux versions d'une même partie : chaque texte est calculé une fois, puis gardé avec sa réponse.
const textes = new WeakMap();
function texte(source, cle) {
  if (!textes.has(source)) textes.set(source, new Map());
  const deja = textes.get(source);
  if (!deja.has(cle)) deja.set(cle, JSON.stringify(source[cle]));
  return deja.get(cle);
}

let brut = null;
export function poserEtat(e) {
  brut = e;
  E = new Proxy(e, {
    get(source, cle) {
      if (typeof cle === 'string') noter('E.' + cle, () => source === brut || texte(source, cle) === texte(brut, cle));
      return source[cle];
    },
  });
}

const figer = v => JSON.stringify(v instanceof Set ? [...v] : v);
export const vue = new Proxy(choix, {
  get(source, cle) {
    const lu = figer(source[cle]);
    noter('vue.' + cle, () => figer(source[cle]) === lu);
    return source[cle];
  },
});

export const poserMois = m => {
  mois = m;
};
export const poserMode = m => {
  mode = localStorage.mode = m;
};
export const poserMasque = oui => {
  masque = oui;
  localStorage.masque = oui ? '1' : '';
};
