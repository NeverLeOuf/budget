// Clair, sombre ou comme l'appareil, et les préréglages de couleurs. web/theme.js pose le même choix avant l'affichage.
const racine = document.documentElement;

export const THEMES = [
  ['', 'Automatique'],
  ['clair', 'Clair'],
  ['sombre', 'Sombre'],
];
export const PRESETS = [
  ['', 'Océan', 'Le bleu d’origine'],
  ['foret', 'Forêt', 'Vert profond'],
  ['prune', 'Prune', 'Violet doux'],
  ['argile', 'Argile', 'Terre cuite, papier chaud'],
  ['contraste', 'Contraste', 'Noir et blanc francs, noir pur la nuit'],
];

export const theme = () => racine.dataset.theme || '';
export const preset = () => racine.dataset.preset || '';

function choisir(cle, valeur) {
  if (valeur) racine.dataset[cle] = localStorage[cle] = valeur;
  else {
    delete racine.dataset[cle];
    localStorage.removeItem(cle);
  }
  teinterBarre();
}
export const choisirTheme = v => choisir('theme', v);
export const choisirPreset = v => choisir('preset', v);

// La barre d'état du téléphone prend la couleur du fond.
export function teinterBarre() {
  const fond = getComputedStyle(document.body).backgroundColor;
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.content = fond;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', teinterBarre);
