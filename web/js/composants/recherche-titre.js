import {el} from '../noyau/dom.js';
import {lire, panne} from '../noyau/api.js';

// Recherche de titre avec propositions, au clavier ou à la souris.
export function rechercheTitre(choisir, texte = 'Rechercher une action, un ETF, un code ISIN…') {
  const liste = el('ul.propositions', {hidden: true, role: 'listbox'});
  let minuteur,
    n = 0;
  const input = el('input', {
    type: 'search',
    placeholder: texte,
    ariaLabel: texte,
    autocomplete: 'off',
    oninput: () => {
      clearTimeout(minuteur);
      const q = input.value.trim(),
        moi = ++n;
      if (q.length < 2) {
        liste.hidden = true;
        return;
      }
      minuteur = setTimeout(async () => {
        let l;
        try {
          l = await lire('/api/chercher?q=' + encodeURIComponent(q));
        } catch (e) {
          l = panne(e);
        }
        if (moi !== n) return;
        liste.replaceChildren(
          ...(Array.isArray(l) && l.length
            ? l.map(t =>
                el(
                  'li',
                  {},
                  el(
                    'button',
                    {
                      type: 'button',
                      onclick: () => {
                        liste.hidden = true;
                        input.value = t.nom;
                        choisir(t);
                      },
                    },
                    el('span', {}, t.nom),
                    el('small.doux', {}, [t.genre, t.place, t.symbole].join(' · ')),
                  ),
                ),
              )
            : [el('li.doux', {}, Array.isArray(l) ? 'Aucun titre trouvé.' : l)]),
        );
        liste.hidden = false;
      }, 250);
    },
    onkeydown: ev => {
      if (ev.key === 'Escape') liste.hidden = true;
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        liste.querySelector('button')?.focus();
      }
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (!liste.hidden) liste.querySelector('button')?.click();
      }
    },
  });
  liste.addEventListener('keydown', ev => {
    const b = [...liste.querySelectorAll('button')],
      i = b.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      b[Math.min(b.length - 1, i + 1)].focus();
    }
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      (i ? b[i - 1] : input).focus();
    }
    if (ev.key === 'Escape') {
      liste.hidden = true;
      input.focus();
    }
  });
  const boite = el('.recherche', {}, input, liste);
  boite.addEventListener('focusout', () =>
    setTimeout(() => {
      if (!boite.contains(document.activeElement)) liste.hidden = true;
    }, 150),
  );
  return boite;
}
