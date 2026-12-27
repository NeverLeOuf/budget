// Un montant à atteindre avant une date, et ce qu'il faut mettre de côté chaque mois.
import {E} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {euros, jour, LONG} from '../noyau/format.js';
import {envoyer} from '../noyau/api.js';
import {jauge} from '../noyau/animation.js';
import {charger} from '../noyau/navigation.js';
import {agir} from '../composants/message.js';
import {carte, champ, replier} from '../composants/base.js';

export function objectifs() {
  const liste = E.objectifs.map(o =>
    el(
      'div',
      {style: 'margin-bottom:16px'},
      el(
        '.outils.entre',
        {style: 'margin:0 0 4px'},
        el(
          'div',
          {},
          el('strong', {}, o.nom),
          el('span.doux', {}, ` · ${euros(o.deja, 0)} sur ${euros(o.cible, 0)}, pour le ${jour(o.echeance, LONG)}`),
        ),
        el(
          'button.lien',
          {
            onclick: agir(async () => {
              if (confirm(`Supprimer l'objectif « ${o.nom} » ?`)) {
                await envoyer('objectif-supprimer', {id: o.id});
                await charger();
              }
            }),
          },
          'Supprimer',
        ),
      ),
      el('.rail', {}, jauge('objectif ' + o.id, (100 * o.deja) / o.cible, {style: 'background:var(--cat-3)'})),
      el(
        'p.doux',
        {style: 'margin-top:6px'},
        o.reste
          ? `Il faut ${euros(o.par_mois, 0)} par mois pendant ${o.mois} mois.${E.essentiel && o.par_mois > E.essentiel.revenus - E.essentiel.depenses ? ' C’est plus que ce que tu mets de côté en ce moment : repousse la date ou baisse le montant.' : ''}`
          : 'Objectif atteint.',
      ),
    ),
  );
  const form = el(
    'section',
    {},
    el(
      'form.outils',
      {
        style: 'margin:0',
        onsubmit: agir(async ev => {
          const f = ev.target.elements;
          await envoyer('objectif', {
            nom: f.nom.value,
            cible: f.cible.value,
            deja: f.deja.value,
            echeance: f.echeance.value,
          });
          await charger();
        }),
      },
      champ('nom', {required: true, placeholder: 'ex. Permis'}, 'Nouvel objectif'),
      champ('cible', {required: true, inputMode: 'decimal', placeholder: 'ex. 1500'}, 'Montant visé'),
      champ('deja', {inputMode: 'decimal', placeholder: 'ex. 200'}, 'Déjà épargné'),
      champ('echeance', {type: 'date', required: true}, 'Pour le'),
      el('button.go', {}, 'Ajouter'),
    ),
  );
  return liste.length
    ? [carte('Tes objectifs', liste), replier('Nouvel objectif', 'Un montant à atteindre avant une date', form)]
    : [
        carte(
          'Fixe ton premier objectif',
          el(
            'p.doux',
            {},
            'Un permis, un voyage, un matelas de sécurité : donne un montant et une date, l’app calcule combien mettre de côté chaque mois.',
          ),
        ),
        form,
      ];
}
