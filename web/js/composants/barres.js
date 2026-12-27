import {el} from '../noyau/dom.js';
import {jour, nomMois} from '../noyau/format.js';
import {transition} from '../noyau/animation.js';
import {figure, graduations, muet, s, bulle, cacherBulle} from './figure.js';

/* Barres groupées par mois : [[mois, a, b]] */
export function barres(donnees, noms, couleurs, format, clic, hauteur = 220, choisi) {
  if (!donnees.length) return el('p.doux', {}, 'Aucune donnée.');
  return el(
    'div',
    {},
    el(
      '.legende',
      {},
      noms.map((n, i) => el('span', {}, el('i.pastille', {style: 'background:' + couleurs[i]}), n)),
    ),
    figure(hauteur, noms.join(' et '), (svg, L, H, avant) => {
      const vals = donnees.flatMap(d => d.slice(1)),
        gr = graduations(Math.min(0, ...vals), Math.max(1, ...vals), 3),
        bas = gr[0],
        top = gr.at(-1),
        cache = muet(format(top)),
        g = cache ? 4 : Math.max(...gr.map(v => format(v).length)) * 7.2 + 12,
        b = 26,
        h = 8;
      const y = v => h + ((H - h - b) * (top - v)) / (top - bas),
        pas = (L - g - 6) / donnees.length,
        k = noms.length,
        w = Math.min(24, (pas * 0.7 - 2 * (k - 1)) / k);
      for (const v of gr)
        svg.append(
          s('line', {x1: g, x2: L, y1: y(v), y2: y(v), class: v === 0 ? 'zero' : 'grille'}),
          cache ? '' : s('text', {x: g - 8, y: y(v) + 4, 'text-anchor': 'end'}, format(v)),
        );
      const zero = y(0);
      const trace = donnees.map(d => noms.map((_, j) => y(d[j + 1]))); // le bout de chaque barre
      donnees.forEach((d, i) => {
        const cx = g + pas * (i + 0.5),
          t = String(d[0]).length > 4 ? jour(d[0] + '-01', {month: 'short'}) : d[0];
        const gr2 = s(
          'g',
          {class: clic ? 'clic' : null, opacity: choisi && choisi !== d[0] ? 0.4 : 1},
          s('rect', {x: g + pas * i, y: h, width: pas, height: H - h - b, fill: 'transparent'}),
        );
        noms.forEach((_, j) => {
          const x = cx - (k * w + (k - 1) * 2) / 2 + j * (w + 2);
          const barre = s('path', {fill: couleurs[j]});
          const tracer = bout => barre.setAttribute('d', formeBarre(x, w, zero, bout));
          gr2.append(barre);
          tracer(trace[i][j]);
          const depart = avant?.[i]?.[j];
          if (depart !== undefined) transition(t => tracer(depart + (trace[i][j] - depart) * t));
        });
        gr2.onpointermove = ev =>
          bulle(
            ev,
            el('strong', {}, String(d[0]).length > 4 ? nomMois(d[0]) : d[0]),
            noms.map((n, j) => `${n} : ${format(d[j + 1])}`),
          );
        gr2.onpointerleave = cacherBulle;
        if (clic) gr2.onclick = () => clic(d[0]);
        svg.append(gr2);
        if (pas > 34 || i % 2 === 0) svg.append(s('text', {x: cx, y: H - 6, 'text-anchor': 'middle'}, t));
      });
      return trace;
    }),
  );
}

// Une barre part de zéro ; seul son bout est arrondi, vers le haut ou vers le bas.
function formeBarre(x, largeur, zero, bout) {
  const haut = Math.abs(bout - zero);
  if (haut <= 0.5) return '';
  const r = Math.min(4, haut);
  const sens = bout < zero ? -r : r;
  return `M${x} ${zero}V${bout - sens}q0 ${sens} ${r} ${sens}H${x + largeur - r}q${r} 0 ${r} ${-sens}V${zero}Z`;
}
