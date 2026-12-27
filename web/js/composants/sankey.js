import {el} from '../noyau/dom.js';
import {euros, pct} from '../noyau/format.js';
import {TEINTES} from './icones.js';
import {figure, enDefilement, nouvelId, s, bulle, cacherBulle} from './figure.js';

export function sankey(F, clic) {
  const total = F.entrees.reduce((a, e) => a + e.total, 0);
  if (!total) return el('p.doux', {}, 'Aucun mouvement sur cette période.');
  const feuilles = F.groupes.flatMap(g => g.cats.map(c => ({...c, groupe: g.nom})));
  const etroit0 = innerWidth < 700,
    hauteur = Math.max(etroit0 ? 460 : 420, feuilles.length * 44 + F.groupes.length * 12 + 60);
  let premier = true;
  return figure(
    hauteur,
    'Flux de ton argent : ' + F.groupes.map(g => `${g.nom} ${euros(g.total, 0)}`).join(', '),
    (svg, L, H) => {
      const etroit = L < 620,
        W = etroit ? 8 : 12,
        m = 12,
        id = nouvelId(),
        defs = s('defs'),
        rubans = s('g'),
        noeuds = s('g'),
        textes = s('g');
      svg.append(defs, rubans, noeuds, textes);
      const MIN = 31,
        ESP = 6,
        place = h => Math.max(h, MIN) + ESP; // chaque étiquette garde sa place, même pour un petit montant
      const besoin = e =>
        Math.max(
          feuilles.reduce((a, c) => a + place(c.total * e), 10 * (F.groupes.length - 1)),
          F.groupes.reduce((a, g) => a + place(g.total * e) + 8, 0),
          F.entrees.reduce((a, x) => a + place(x.total * e) + 12, 0),
        );
      let ech = 0,
        borneH = ((H - 2 * m) * 0.82) / total;
      for (let i = 0, a = 0; i < 24; i++) {
        const e = (a + borneH) / 2;
        if (besoin(e) <= H - 2 * m) {
          a = ech = e;
        } else borneH = e;
      }
      const larg = etroit ? 118 : 190,
        xs = etroit ? [2, L * 0.36, L - larg] : [larg - 20, L * 0.4, L * 0.62, L - larg];
      const colonne = (l, x, ecart) => {
        const somme = l.reduce((a, n) => a + place(n.total * ech) + ecart, -ecart);
        let y = (H - somme) / 2;
        for (const n of l) {
          const h = n.total * ech;
          Object.assign(n, {x, y: y + (place(h) - ESP - h) / 2, h, sort: 0, entre: 0});
          y += place(h) + ecart;
        }
        return l;
      };
      const E0 = F.entrees.map(e => ({
        ...e,
        couleur: /^Pris sur|^Repris/.test(e.nom) ? 'var(--cat-autre)' : 'var(--cat-3)',
      }));
      const G = F.groupes.map(g => ({...g, couleur: TEINTES[g.nom]})),
        C = feuilles.map(f => ({...f, couleur: TEINTES[f.groupe]}));
      colonne(C, xs.at(-1), 0); // un peu plus d'air entre les grands postes
      {
        let y = m + Math.max(0, (H - 2 * m - C.reduce((a, c) => a + place(c.h), 0) - 10 * (G.length - 1)) / 2),
          prec = null;
        for (const c of C) {
          if (prec && prec !== c.groupe) y += 10;
          c.y = y + (place(c.h) - ESP - c.h) / 2;
          y += place(c.h);
          prec = c.groupe;
        }
      }
      colonne(G, xs[etroit ? 1 : 2], 8);
      for (const g of G) {
        const f = C.filter(c => c.groupe === g.nom);
        g.ideal = (f[0].y + f.at(-1).y + f.at(-1).h) / 2 - g.h / 2;
      }
      const jeu = g => (place(g.h) - ESP - g.h) / 2;
      let bas = m;
      for (const g of G) {
        g.y = Math.max(bas + jeu(g), g.ideal);
        bas = g.y + g.h + jeu(g) + ESP;
      }
      let plafond = H - m;
      for (const g of [...G].reverse()) {
        g.y = Math.min(g.y, plafond - g.h - jeu(g));
        plafond = g.y - jeu(g) - ESP;
      }
      colonne(E0, xs[0], 12);
      const centre = colonne([{nom: 'Total', total, couleur: 'var(--encre)'}], xs[1], 0)[0];
      const ruban = (a, b, v, k) => {
        const e = Math.max(1, v * ech),
          y1 = a.y + a.sort + e / 2,
          y2 = b.y + b.entre + e / 2,
          x1 = a.x + W,
          x2 = b.x,
          mx = (x1 + x2) / 2,
          n = `${id}-${k}`;
        a.sort += v * ech;
        b.entre += v * ech;
        defs.append(
          s(
            'linearGradient',
            {id: n, gradientUnits: 'userSpaceOnUse', x1, x2, y1: 0, y2: 0},
            s('stop', {offset: 0, style: `stop-color:${a.couleur}`}),
            s('stop', {offset: 1, style: `stop-color:${b.couleur}`}),
          ),
        );
        const r = s('path', {
          class: premier ? 'ruban neuf' : 'ruban',
          fill: `url(#${n})`,
          style: `animation-delay:${Math.round((x1 / L) * 350)}ms`,
          d: `M${x1} ${y1 - e / 2}C${mx} ${y1 - e / 2} ${mx} ${y2 - e / 2} ${x2} ${y2 - e / 2}V${y2 + e / 2}C${mx} ${y2 + e / 2} ${mx} ${y1 + e / 2} ${x1} ${y1 + e / 2}Z`,
        });
        r.de = a;
        r.vers = b;
        r.onpointermove = ev => {
          if (enDefilement()) return;
          eclairer(r);
          bulle(ev, el('strong', {}, `${a.nom} → ${b.nom}`), `${euros(v)} · ${pct(v / total, 0, false)} du total`);
        };
        r.onpointerleave = () => {
          eclairer(null);
          cacherBulle();
        };
        rubans.append(r);
      };
      const lies = (r, x) => r === x || r.vers === x.de || r.de === x.vers;
      let vif = null;
      const eclairer = x => {
        if (x === vif) return;
        vif = x;
        for (const r of rubans.children) r.classList.toggle('pale', !!x && !lies(r, x));
      };
      let k = 0;
      if (etroit) {
        // deux étages seulement : chaque rentrée se répartit au prorata
        for (const e of E0) for (const g of G) ruban(e, g, (e.total * g.total) / total, k++);
      } else {
        for (const e of E0) ruban(e, centre, e.total, k++);
        for (const g of G) ruban(centre, g, g.total, k++);
      }
      for (const c of C)
        ruban(
          G.find(g => g.nom === c.groupe),
          c,
          c.total,
          k++,
        );
      const poser = (n, ancre, dx, lignes, action) => {
        const g = s(
          'g',
          {class: action ? 'clic' : null},
          s('rect', {x: n.x, y: n.y, width: W, height: Math.max(2, n.h), rx: 3, fill: n.couleur}),
        );
        const yt = n.y + n.h / 2 + (lignes.length > 1 ? -2 : 4);
        lignes.forEach((l, i) =>
          g.append(s('text', {x: n.x + dx, y: yt + i * 15, 'text-anchor': ancre, class: i ? 'val' : 'nom'}, l)),
        );
        if (action) {
          g.append(
            s('rect', {
              x: Math.min(n.x, n.x + dx - (ancre === 'end' ? larg : 0)),
              y: n.y + n.h / 2 - Math.max(18, n.h / 2),
              width: larg,
              height: Math.max(36, n.h),
              fill: 'transparent',
            }),
          );
          g.onclick = action;
          g.setAttribute('tabindex', 0);
          g.setAttribute('role', 'button');
          g.setAttribute('aria-label', `${n.nom} : ${euros(n.total)}, voir les opérations`);
          g.onkeydown = ev => {
            if (ev.key === 'Enter') action();
          };
        }
        noeuds.append(g);
      };
      const couper = (t, n) => (t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t),
        lt = etroit ? 14 : 24;
      for (const e of E0)
        etroit
          ? poser(e, 'start', W + 6, [couper(e.nom, 13), euros(e.total, 0)])
          : poser(e, 'end', -8, [couper(e.nom, 23), euros(e.total, 0)]);
      if (!etroit) {
        poser(centre, 'middle', W / 2, []);
        textes.append(
          s('text', {x: centre.x + W / 2, y: centre.y - 10, 'text-anchor': 'middle', class: 'nom'}, euros(total, 0)),
        );
      }
      for (const g of G)
        poser(
          g,
          'start',
          W + 6,
          g.h > 30 || !etroit
            ? [g.nom, `${etroit ? '' : euros(g.total, 0) + ' · '}${pct(g.total / total, 0, false)}`]
            : [g.nom],
        );
      for (const c of C)
        poser(
          c,
          'start',
          W + 6,
          [couper(c.nom, lt), euros(c.total, 0)],
          ['Épargne', 'Reste'].includes(c.groupe) ? null : () => clic(c.nom),
        );
      premier = false;
    },
  );
}
