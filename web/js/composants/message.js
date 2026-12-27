import {$, el} from '../noyau/dom.js';
import {panne} from '../noyau/api.js';

let finMessage;

export function dire(texte, action, faire) {
  // bandeau en bas d'écran : ne déplace pas la page
  const m = $('#message');
  clearTimeout(finMessage);
  m.hidden = !texte;
  if (!texte) return;
  const fermer = () => {
    m.hidden = true;
  };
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
