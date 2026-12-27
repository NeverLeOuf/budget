import {contenu, el} from '../noyau/dom.js';
import {envoyer} from '../noyau/api.js';
import {remplacerPage} from '../noyau/navigation.js';
import {agir} from '../composants/message.js';
import {carte, champ} from '../composants/base.js';

// ---------- Association d'un appareil ----------
export function associerEcran() {
  document.body.classList.add('seul');
  document.title = 'Associer · Mon Budget';
  const code = /^#associer\/(\d{8})$/.exec(location.hash)?.[1] || '',
    appareil = /iPhone/.test(navigator.userAgent)
      ? 'iPhone'
      : /iPad/.test(navigator.userAgent)
        ? 'iPad'
        : /Mac/.test(navigator.userAgent)
          ? 'Mac'
          : 'Appareil';
  if (contenu.querySelector('#association')) return;
  remplacerPage(
    el('h1', {}, 'Associer cet appareil'),
    carte(
      null,
      el(
        'p',
        {},
        'Ouvre Mon Budget sur un appareil déjà associé (ou sur le PC fixe), puis Réglages, « Appareils et partage », puis « Associer un appareil ». Pour une app hébergée, le premier code s’affiche à la fin de l’installation.',
      ),
      el(
        'form.outils',
        {
          id: 'association',
          onsubmit: agir(async ev => {
            const f = ev.target.elements;
            await envoyer('associer', {code: f.code.value, nom: f.nom.value});
            location.replace('/');
          }, 'Vérification…'),
        },
        champ(
          'code',
          {required: true, inputMode: 'numeric', value: code, placeholder: '1234 5678', autocomplete: 'one-time-code'},
          'Code à 8 chiffres',
        ),
        champ('nom', {value: appareil + (navigator.standalone ? ' (icône)' : '')}, 'Nom de l’appareil'),
        el('button.go', {}, 'Associer'),
      ),
    ),
  );
}
