import {el} from '../noyau/dom.js';
import {LONG} from '../noyau/format.js';
import {transition} from '../noyau/animation.js';
import {bulle, cadre, cherche, curseur, figure, graduations, nouvelId, s} from './figure.js';
import {ligne, melanger, relever, surface} from './trace.js';

// Pose une série dans le graphe et renvoie la fonction qui la trace à partir de ses points à l'écran.
function tracerSerie(svg, {couleur, epais, tirets}, {plein, bout, sol}) {
  const id = nouvelId();
  const fond = plein && s('path', {fill: `url(#${id})`});
  const trait = s('path', {
    fill: 'none',
    stroke: couleur,
    'stroke-width': epais || 2,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
    'stroke-dasharray': tirets ? '2 6' : null,
  });
  const rond = bout && s('circle', {r: 4, fill: couleur, class: 'rond'});
  if (plein) {
    const arret = (offset, opacite) => s('stop', {offset, style: `stop-color:${couleur};stop-opacity:${opacite}`});
    svg.append(
      s('defs', {}, s('linearGradient', {id, x1: 0, x2: 0, y1: 0, y2: 1}, arret(0, 0.22), arret(1, 0.02))),
      fond,
    );
  }
  svg.append(...[trait, rond].filter(Boolean));
  return points => {
    trait.setAttribute('d', ligne(points));
    fond?.setAttribute?.('d', surface(points, sol));
    if (!rond) return;
    rond.setAttribute('cx', points.at(-1)[0]);
    rond.setAttribute('cy', points.at(-1)[1]);
  };
}

/* Courbes : series [{nom, pts:[[temps, valeur]], couleur, tirets, epais}], une seule échelle.
   marques : [{t, texte, clic}] sur la première série. repere : {v, texte}, une ligne horizontale. survol(t ou null) remplace la bulle.
   cle : deux graphes de même clé se transforment l'un en l'autre ; par défaut, leur nom. */
export function courbes({
  cle,
  series,
  format,
  axe = format,
  hauteur = 260,
  nom,
  zero = false,
  aire = false,
  bande,
  legende = true,
  marques = [],
  repere,
  survol,
  date = t => new Date(t).toLocaleDateString('fr-FR', LONG),
}) {
  series = series.filter(x => x.pts.length > 1);
  if (!series.length) return el('p.doux', {}, 'Pas encore assez de données pour tracer une courbe.');
  const fig = figure(
    hauteur,
    nom,
    (svg, L, H, avant) => {
      const vals = [
        ...series.flatMap(x => x.pts).map(p => p[1]),
        ...(bande || []).flatMap(p => [p[1], p[2]]),
        ...(repere ? [repere.v] : []),
      ];
      let bas = Infinity,
        top = -Infinity;
      for (const v of vals) {
        if (v < bas) bas = v;
        if (v > top) top = v;
      }
      if (zero) {
        bas = Math.min(0, bas);
        top = Math.max(0, top);
      }
      const t0 = Math.min(...series.map(x => x.pts[0][0])),
        t1 = Math.max(...series.map(x => x.pts.at(-1)[0]));
      const C = cadre(svg, L, H, graduations(bas, top), axe, t0, t1),
        {x, y} = C,
        sol = y(C.top > 0 ? Math.max(C.bas, 0) : C.bas);
      if (repere)
        svg.append(
          s('line', {x1: C.g, x2: L - C.dr, y1: y(repere.v), y2: y(repere.v), class: 'repere'}),
          s('text', {x: L - C.dr, y: y(repere.v) - 6, 'text-anchor': 'end', class: 'nom'}, repere.texte),
        );
      const pose = pts => pts.map(p => [x(p[0]), y(p[1])]);
      const formes = []; // [ligne à l'écran, tracer(points)] : ce qui se transforme quand les données changent
      if (bande) {
        const zone = s('path', {fill: 'var(--cat-1)', opacity: 0.16});
        const bornes = {bas: pose(bande), haut: pose(bande.map(p => [p[0], p[2]]))};
        const tracer = () => zone.setAttribute('d', surface(bornes.haut, bornes.bas));
        tracer();
        svg.append(zone);
        for (const bord of ['bas', 'haut'])
          formes.push(['bande ' + bord, bornes[bord], points => ((bornes[bord] = points), tracer())]);
      }
      for (const [i, se] of [...series.entries()].reverse()) {
        const points = pose(se.pts);
        const tracer = tracerSerie(svg, se, {plein: aire && !i, bout: !i, sol});
        tracer(points);
        formes.push(['ligne ' + i, points, tracer]);
      }
      const trace = Object.fromEntries(formes.map(([nom, points]) => [nom, relever(points)]));
      const suivies = avant ? formes.filter(([nom]) => avant[nom]) : [];
      if (suivies.length)
        transition(t => {
          for (const [nom, points, tracer] of suivies) tracer(t === 1 ? points : melanger(avant[nom], trace[nom], t));
        });
      const ronds = series.map(se => s('circle', {r: 4.5, fill: se.couleur, class: 'rond', visibility: 'hidden'}));
      svg.append(...ronds);
      curseur(
        svg,
        C,
        H,
        series.length > 1
          ? [...new Set(series.flatMap(se => se.pts.map(p => p[0])))].sort((a, b) => a - b)
          : series[0].pts.map(p => p[0]),
        t => {
          if (t === null) {
            ronds.forEach(r => r.setAttribute('visibility', 'hidden'));
            survol?.(null);
            return null;
          }
          const ref = series
              .map(se => se.pts[cherche(se.pts, t)])
              .sort((p, q) => Math.abs(p[0] - t) - Math.abs(q[0] - t))[0][0],
            txt = [el('strong', {}, date(ref))];
          series.forEach((se, i) => {
            const p = se.pts[cherche(se.pts, ref)],
              la =
                Math.abs(p[0] - ref) <= Math.max(4 * 864e5, (t1 - t0) / 200) &&
                ref <= se.pts.at(-1)[0] + 864e5 &&
                ref >= se.pts[0][0] - 864e5;
            ronds[i].setAttribute('visibility', la ? 'visible' : 'hidden');
            if (!la) return;
            ronds[i].setAttribute('cx', x(p[0]));
            ronds[i].setAttribute('cy', y(p[1]));
            txt.push(
              el(
                '.ligne-b',
                {},
                el('i.pastille', {style: 'background:' + se.couleur}),
                el('span', {}, se.nom),
                el('b', {}, format(p[1])),
              ),
            );
          });
          survol?.(ref);
          return [x(ref), survol ? null : txt];
        },
      );
      for (const m of marques) {
        const p = series[0].pts[cherche(series[0].pts, m.t)];
        if (Math.abs(p[0] - m.t) > 3 * 864e5) continue;
        const c = s('circle', {
            cx: x(p[0]),
            cy: y(p[1]),
            r: 6,
            class: 'marque-j',
            tabindex: 0,
            role: 'button',
            'aria-label': m.texte,
          }),
          z = s('circle', {cx: x(p[0]), cy: y(p[1]), r: 14, fill: 'transparent', class: 'clic'});
        z.onclick = m.clic;
        c.onkeydown = ev => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            m.clic();
          }
        };
        for (const e of [c, z])
          e.onpointermove = ev => {
            ev.stopPropagation();
            bulle(ev, m.texte, 'Clique pour voir la presse du moment');
          };
        svg.append(c, z);
      }
      return trace;
    },
    cle || nom,
  );
  return el(
    'div',
    {},
    legende &&
      series.length > 1 &&
      el(
        '.legende',
        {},
        series.map(x =>
          el(
            'span',
            {},
            el('i', {className: 'trait' + (x.tirets ? ' tirets' : ''), style: 'color:' + x.couleur}),
            x.nom,
          ),
        ),
      ),
    fig,
  );
}
