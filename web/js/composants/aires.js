import {el} from '../noyau/dom.js';
import {LONG} from '../noyau/format.js';
import {transition} from '../noyau/animation.js';
import {cadre, cherche, curseur, figure, graduations, s} from './figure.js';
import {melanger, relever, surface} from './trace.js';

/* Aires empilées : jours [temps], series [{nom, couleur, vals}]. Un filet de la couleur du fond sépare les couches. */
export function aires({jours, series, format, hauteur = 260, nom}) {
  series = series.map(x => ({...x, vals: x.vals.map(v => Math.max(0, v))})).filter(x => x.vals.some(v => v > 0));
  const cumul = [];
  for (const [i, x] of series.entries()) cumul.push(x.vals.map((v, k) => v + (i ? cumul[i - 1][k] : 0)));
  const total = cumul.at(-1);
  return el(
    'div',
    {},
    el(
      '.legende',
      {},
      series.map(x => el('span', {}, el('i.pastille', {style: 'background:' + x.couleur}), x.nom)),
    ),
    figure(hauteur, nom, (svg, L, H, avant) => {
      const C = cadre(svg, L, H, graduations(0, Math.max(...total)), format, jours[0], jours.at(-1)),
        {x, y} = C,
        ligneDe = vals => vals.map((v, k) => [x(jours[k]), y(v)]);
      const lignes = [total.map(() => 0), ...cumul].map(ligneDe);
      const couches = series.map((se, i) => {
        const forme = s('path', {d: surface(lignes[i + 1], lignes[i]), fill: se.couleur, class: 'couche'});
        svg.append(forme);
        return forme;
      });
      const trace = lignes.map(relever);
      if (avant?.length === trace.length)
        transition(t => {
          const l = t === 1 ? lignes : trace.map((apres, i) => melanger(avant[i], apres, t));
          couches.forEach((forme, i) => forme.setAttribute('d', surface(l[i + 1], l[i])));
        });
      curseur(svg, C, H, jours, t => {
        if (t === null) return null;
        const k = cherche(
          jours.map(j => [j]),
          t,
        );
        return [
          x(jours[k]),
          [
            el('strong', {}, new Date(jours[k]).toLocaleDateString('fr-FR', LONG)),
            ...series
              .map(se =>
                el(
                  '.ligne-b',
                  {},
                  el('i.pastille', {style: 'background:' + se.couleur}),
                  el('span', {}, se.nom),
                  el('b', {}, format(se.vals[k])),
                ),
              )
              .reverse(),
            el('.ligne-b.total', {}, el('span', {}, 'Total'), el('b', {}, format(total[k]))),
          ],
        ];
      });
      return trace;
    }),
  );
}
