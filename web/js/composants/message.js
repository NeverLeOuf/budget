import {$, el} from '../noyau/dom.js';
import {panne} from '../noyau/api.js';
import {ressort, SOUPLE, VIF} from '../noyau/ressort.js';

let finMessage;
const m = $('#message');
// 0 : en place. 1 : rangé derrière le bas de l'écran.
const place = ressort(
  m,
  x => ({translate: x ? `0 ${24 * x}px` : 'none', scale: x ? String(1 - 0.06 * x) : 'none', opacity: String(Math.max(0, Math.min(1, 1 - x)))}),
  1,
  0.01,
);
const fermer = () => {
  if (!m.hidden) place.vers(1, VIF).then(range => range && (m.hidden = true));
};

export function dire(texte, action, faire) {
  // bandeau en bas d'écran : ne déplace pas la page
  clearTimeout(finMessage);
  if (!texte) return fermer();
  m.hidden = false;
  place.vers(0, SOUPLE);
  m.replaceChildren(
    el('span', {}, texte),
    action
      ? el(
          'button',
          {
            onclick: () => {
              fermer();
              faire();
            },
          },
          action,
        )
      : '',
    el('button.fermer', {ariaLabel: 'Fermer', onclick: fermer}, '✕'),
  );
  if (texte.length < 90 && !texte.includes('\n')) finMessage = setTimeout(fermer, action ? 8000 : 5000);
}

// Exécute une action en bloquant le bouton, et affiche toute erreur.
export const agir = (f, attente) => async ev => {
  ev.preventDefault?.();
  const b = ev.submitter || ev.currentTarget,
    avant = b.textContent;
  b.disabled = true;
  if (attente) b.textContent = attente;
  dire('');
  try {
    await f(ev);
  } catch (e) {
    dire(panne(e));
  } finally {
    b.disabled = false;
    if (attente) b.textContent = avant;
  }
};
