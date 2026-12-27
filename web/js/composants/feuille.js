// Une fenêtre au-dessus de la page. Sur un ordinateur, elle sort du bouton qui l'ouvre et y retourne ; sur un téléphone, elle
// monte du bas et suit le doigt. On peut la rattraper à tout moment.
import {$, el} from '../noyau/dom.js';
import {tirer} from '../noyau/gestes.js';
import {GRAND, ressort, SOUPLE, VIF} from '../noyau/ressort.js';

const feuille = $('#feuille');
const telephone = matchMedia('(max-width: 820px)');
let place = null; // ressort : 0 ouverte, 1 rangée
let sefferme = false;

feuille.addEventListener('click', ev => {
  if (ev.target === feuille) fermerFeuille(); // à côté de la fenêtre
});
feuille.addEventListener('cancel', ev => {
  ev.preventDefault(); // Échap
  fermerFeuille();
});
feuille.addEventListener('close', () => {
  feuille.classList.remove('ouverte');
  sefferme = false;
});

function depuisLeBas() {
  const h = feuille.offsetHeight;
  return x => ({translate: x > 0 ? `0 ${x * h}px` : 'none', scale: 'none', opacity: '1'});
}
function depuisLeBouton(bouton) {
  const a = bouton?.getBoundingClientRect(),
    b = feuille.getBoundingClientRect();
  const [dx, dy] = a?.width ? [a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2] : [0, 0];
  const petit = a?.width ? Math.min(1, a.width / b.width) : 0.94;
  return x => ({
    translate: x ? `${dx * x}px ${dy * x}px` : 'none',
    scale: x ? String(1 - (1 - petit) * x) : 'none',
    opacity: String(Math.max(0, Math.min(1, (1 - x) * 3))),
  });
}

function rouvrir(vitesse) {
  sefferme = false;
  feuille.classList.add('ouverte');
  place.vers(0, telephone.matches ? GRAND : SOUPLE, vitesse);
}
export function fermerFeuille(vitesse) {
  if (!feuille.open || sefferme) return;
  sefferme = true;
  feuille.classList.remove('ouverte');
  place.vers(1, VIF, typeof vitesse === 'number' ? vitesse : undefined).then(posee => posee && sefferme && feuille.close());
}

// bouton : celui d'où sort la fenêtre.
export function ouvrirFeuille(titre, bouton, ...contenu) {
  if (feuille.open) {
    if (!sefferme) return;
    feuille.close(); // rappelée pendant qu'elle se range
  }
  sefferme = false;
  const tete = el(
    '.feuille-tete',
    {},
    el('h2', {id: 'feuille-titre'}, titre),
    el('button.fermer', {type: 'button', ariaLabel: 'Fermer', onclick: () => fermerFeuille()}, '✕'),
  );
  const prise = el('.prise', {}, el('.poignee', {'aria-hidden': 'true'}), tete);
  feuille.replaceChildren(el('.feuille', {}, prise, ...contenu));
  place?.poser(0);
  feuille.showModal();
  const enBas = telephone.matches;
  place = ressort(feuille, enBas ? depuisLeBas() : depuisLeBouton(bouton), 1, 0.002);
  if (enBas)
    tirer(prise, {
      ou: () => place.valeur * feuille.offsetHeight,
      suivre: y => {
        sefferme = false;
        place.poser(Math.max(0, y) / feuille.offsetHeight);
      },
      lacher: (y, vitesse) => {
        const h = feuille.offsetHeight;
        if (vitesse > 500 || (y > h / 3 && vitesse > -200)) fermerFeuille(vitesse / h);
        else rouvrir(vitesse / h);
      },
    });
  rouvrir(0);
}
