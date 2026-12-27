import {E} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {temps, euros, jour, maj} from '../noyau/format.js';
import {versOps} from '../noyau/navigation.js';
import {carte} from './base.js';
import {icone} from './icones.js';
import {courbes} from './courbes.js';

// ---------- Budget ----------
// Le mois jour par jour face à un mois ordinaire : on voit si l'on va plus vite, et où ça finit.
export function rythmeMois(hauteur = 230) {
  const r = E.rythme_mois;
  if (!r?.jours.some(Boolean) || r.jours.length + (r.habitude ? r.nb : 0) < 3) return null;
  const t = n => temps(`${E.mois}-${String(n).padStart(2, '0')}`),
    fait = r.jours.length,
    ici = r.jours.at(-1),
    suite = r.prevu !== null && fait < r.nb;
  // La fin de mois suit le chemin habituel à partir d'aujourd'hui.
  const estime =
    suite && r.habitude
      ? r.habitude.slice(fait - 1, r.nb).map((v, i) => [t(fait + i), ici + v - r.habitude[fait - 1]])
      : [];
  return courbes({
    nom: 'Dépenses cumulées du mois',
    zero: true,
    aire: true,
    hauteur,
    format: v => euros(v, 0),
    date: d => jour(new Date(d).toLocaleDateString('sv'), {weekday: 'long', day: 'numeric', month: 'long'}),
    series: [
      {
        nom: maj(jour(E.mois + '-01', {month: 'long'})),
        couleur: 'var(--cat-1)',
        epais: 2.5,
        pts: r.jours.map((v, i) => [t(i + 1), v]),
      },
      {nom: 'Suite probable', couleur: 'var(--cat-1)', tirets: true, pts: estime},
      {
        nom: 'Un mois ordinaire',
        couleur: 'var(--cat-autre)',
        pts: (r.habitude || []).slice(0, r.nb).map((v, i) => [t(i + 1), v]),
      },
    ],
  });
}

export function phraseRythme() {
  const r = E.rythme_mois;
  if (!r?.habitude) return null;
  const nomM = jour(E.mois + '-01', {month: 'long'}),
    fin = E.en_cours ? r.prevu : r.jours.at(-1),
    d = fin - r.habitude[r.nb - 1],
    pareil = Math.abs(d) < Math.max(2000, r.habitude[r.nb - 1] * 0.05);
  if (fin === null) return null;
  return el(
    'p.phrase',
    {},
    E.en_cours ? `À ce rythme, ${nomM} finirait autour de ` : `${maj(nomM)} a fini à `,
    el('b', {}, euros(fin, 0)),
    pareil
      ? ', comme un mois ordinaire.'
      : [
          ', soit ',
          el('b', {className: d > 0 ? 'moins' : 'plus'}, `${euros(Math.abs(d), 0)} de ${d > 0 ? 'plus' : 'moins'}`),
          ' qu’un mois ordinaire.',
        ],
  );
}

// Les plus gros écarts du mois, dans les deux sens : ce qu'il faut voir en premier.
export function marquants() {
  const l = E.depenses
    .filter(c => c.habitude !== null && Math.abs(c.total - c.habitude) >= Math.max(1000, c.habitude * 0.15))
    .sort((a, b) => Math.abs(b.total - b.habitude) - Math.abs(a.total - a.habitude))
    .slice(0, 3);
  return l.length
    ? carte(
        'Ce qui change',
        el('p.doux', {}, 'Par rapport à tes mois précédents, à la même date.'),
        el(
          '.ecarts',
          {},
          l.map(c => {
            const d = c.total - c.habitude;
            return el(
              'button.ecart',
              {className: 'ecart ' + (d > 0 ? 'haut' : 'bas'), onclick: () => versOps(c.nom, '', E.mois)},
              icone(c.nom),
              el(
                'span',
                {},
                el('b', {}, `${d > 0 ? '+' : '−'}${euros(Math.abs(d), 0)}`),
                el('small', {}, `${c.nom} : ${euros(c.total, 0)} au lieu de ${euros(c.habitude, 0)}`),
              ),
            );
          }),
        ),
      )
    : null;
}
