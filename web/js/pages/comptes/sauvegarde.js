import {el} from '../../noyau/dom.js';
import {jour, LONG} from '../../noyau/format.js';
import {envoyer, lireSansMemoire} from '../../noyau/api.js';
import {agir, dire} from '../../composants/message.js';
import {carte, champ, plusTard} from '../../composants/base.js';

export function sauvegardes() {
  const zone = el('div'),
    choisir = (dossier, texte) =>
      agir(async ev => {
        const r = await envoyer('sauvegarde', {dossier: dossier ?? ev.target.elements.dossier.value});
        zone.replaceChildren(...voir(r));
        dire(texte);
      }, 'Copie…');
  const voir = d => [
    carte(
      'Sur ce PC',
      el(
        'p',
        {},
        d.derniere
          ? `Dernière copie le ${jour(d.derniere, LONG)}. L’app en fait une par jour.`
          : 'La première copie se fait dans les minutes qui suivent l’ajout d’un compte.',
      ),
      el(
        'p.doux',
        {},
        'Elle garde les 14 dernières, puis une par mois pendant un an, dans ',
        el('code', {}, d.ici),
        '. Ces copies protègent d’une erreur, pas d’une panne du disque.',
      ),
    ),
    carte(
      'Sur un autre disque',
      d.dehors
        ? [
            el(
              'p',
              {},
              d.dehors_derniere
                ? `Dernière copie le ${jour(d.dehors_derniere, LONG)} dans `
                : 'Disque non branché, ou copies retirées : ',
              el('code', {}, d.dehors),
            ),
            d.meme_disque
              ? el('p.moins', {}, 'Ce dossier est sur le même disque que tes données : il ne protège pas d’une panne.')
              : null,
            el('p.doux', {}, 'Une copie s’y ajoute chaque jour où l’app est ouverte et le disque branché.'),
          ]
        : el(
            'p',
            {},
            'Indique un dossier sur une clé USB ou un second disque : l’app y copiera tes données chaque jour.',
          ),
      el(
        'form.outils',
        {onsubmit: choisir(null, 'Copie faite et vérifiée.')},
        champ(
          'dossier',
          {required: true, value: d.dehors, size: 36, placeholder: '/run/media/toi/MA_CLE'},
          'Chemin du dossier',
        ),
        el('button.go', {}, 'Copier maintenant'),
      ),
      d.dehors
        ? el(
            'button.lien',
            {onclick: choisir('', 'L’app n’y copiera plus rien. Les copies déjà faites restent.')},
            'Ne plus utiliser ce dossier',
          )
        : null,
      el(
        'p.doux',
        {},
        'La copie contient tes comptes en clair : garde ce disque en lieu sûr. Si le dossier est synchronisé avec un service en ligne, tes données y partiront aussi.',
      ),
    ),
  ];
  zone.append(plusTard(lireSansMemoire('/api/sauvegarde'), voir));
  return zone;
}
