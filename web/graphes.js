'use strict';
let idG = 0;
const SVG = 'http://www.w3.org/2000/svg';
const s = (t, a = {}, ...x) => { const e = document.createElementNS(SVG, t); for (const k in a) if (a[k] !== null && a[k] !== undefined) e.setAttribute(k, a[k]); e.append(...x.filter(y => y !== null)); return e; };

// Un graphe se redessine quand sa largeur change.
function figure(hauteur, nom, dessiner) {
  const svg = s('svg', {role: 'img', 'aria-label': nom, height: hauteur}), boite = el('.figure', {}, svg);
  let avant = 0;
  new ResizeObserver(() => { const L = boite.clientWidth; if (L && L !== avant) { avant = L; svg.replaceChildren(); dessiner(svg, L, hauteur); } }).observe(boite);
  boite.refaire = () => { if (avant) { svg.replaceChildren(); dessiner(svg, avant, hauteur); } };
  return boite;
}
let defile = 0, image = 0;
function bulle(ev, ...lignes) { // une seule mise à jour par image, aucune pendant le défilement
  if (performance.now() - defile < 120) return;
  cancelAnimationFrame(image); image = requestAnimationFrame(() => poserBulle(ev, lignes));
}
function poserBulle(ev, lignes) {
  const b = $('#bulle'); b.hidden = false; b.replaceChildren(...lignes.flat().map(l => typeof l === 'string' ? el('div', {}, l) : l));
  const g = ev.clientX + 16 + b.offsetWidth > innerWidth ? ev.clientX - b.offsetWidth - 14 : ev.clientX + 16;
  b.style.transform = `translate(${Math.round(Math.max(6, g))}px,${Math.round(Math.max(6, ev.clientY - b.offsetHeight - 10))}px)`;
}
const cacherBulle = () => { cancelAnimationFrame(image); const b = $('#bulle'); if (!b.hidden) b.hidden = true; };
addEventListener('scroll', () => { defile = performance.now(); cacherBulle(); }, {passive: true});
function graduations(min, max, n = 4) {
  if (min === max) { min -= 1; max += 1; }
  const brut = (max - min) / n, p = 10 ** Math.floor(Math.log10(brut)), pas = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= brut);
  const r = []; for (let v = Math.floor(min / pas) * pas; v < max + pas * .999; v += pas) r.push(+v.toPrecision(12)); return r;
}

// Montants masqués : un axe rempli de points n'apprend rien, il disparaît.
const muet = t => t.includes('••');
/* Le cadre commun aux courbes : grille discrète, échelle, dates tombant sur de vrais débuts de mois. */
function cadre(svg, L, H, gr, axe, t0, t1) {
  const bas = gr[0], top = gr.at(-1), cache = muet(axe(top)), g = cache ? 4 : Math.max(...gr.map(v => axe(v).length)) * 7.2 + 12, dr = 10, h = 10, b = 26;
  const x = t => g + (L - g - dr) * (t - t0) / (t1 - t0 || 1), y = v => h + (H - h - b) * (top - v) / (top - bas);
  for (const v of gr) svg.append(s('line', {x1: g, x2: L - dr, y1: y(v), y2: y(v), class: v === 0 ? 'zero' : 'grille'}), cache ? '' : s('text', {x: g - 8, y: y(v) + 4, 'text-anchor': 'end'}, axe(v)));
  const n = Math.max(2, Math.min(7, Math.floor((L - g) / 95))), jours = (t1 - t0) / 864e5, rep = [];
  if (jours <= 75) for (let i = 0; i < n; i++) { const t = t0 + (t1 - t0) * i / (n - 1); rep.push([t, new Date(t).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'})]); }
  else {
    const mois = jours / 30.44, pas = [1, 2, 3, 6, 12, 24, 36, 60, 120, 240].find(p => mois / p <= n) || 480, d = new Date(t0); let k = d.getFullYear() * 12 + d.getMonth() + 1;
    for (; ; k++) { const t = +new Date(Math.floor(k / 12), k % 12, 1, 12); if (t > t1) break; if (k % pas === 0) rep.push([t, pas >= 12 || k % 12 === 0 ? String(Math.floor(k / 12)) : new Date(t).toLocaleDateString('fr-FR', {month: 'short'})]); }
  }
  for (const [t, nom] of rep) { const X = x(t), w = nom.length * 3.6; svg.append(s('text', {x: Math.min(L - 2 - w, Math.max(w + 2, X)), y: H - 6, 'text-anchor': 'middle'}, nom)); }
  return {x, y, g, dr, h, b, bas, top, temps: X => t0 + (X - g) / (L - g - dr) * (t1 - t0)};
}
/* Survol, doigt et flèches du clavier : le même curseur. montrer(t) reçoit un temps et renvoie [x, texte], ou null pour tout cacher. */
function curseur(svg, C, H, points, montrer) {
  const ligne = s('line', {y1: C.h, y2: H - C.b, class: 'curseur', visibility: 'hidden'}); let ici = points.length - 1; svg.append(ligne);
  const voir = (t, ev) => { const r = montrer(t); if (!r) return; ligne.setAttribute('x1', r[0]); ligne.setAttribute('x2', r[0]); ligne.setAttribute('visibility', 'visible'); if (r[1]) bulle(ev, r[1]); };
  const cacher = () => { cacherBulle(); ligne.setAttribute('visibility', 'hidden'); montrer(null); };
  svg.onpointermove = svg.onpointerdown = ev => { if (performance.now() - defile < 120) return; voir(C.temps(ev.clientX - svg.getBoundingClientRect().left), ev); };
  svg.onpointerleave = svg.onblur = cacher; svg.setAttribute('tabindex', 0);
  svg.onkeydown = ev => { const d = {ArrowLeft: -1, ArrowRight: 1}[ev.key]; if (!d) return; ev.preventDefault(); ici = Math.max(0, Math.min(points.length - 1, ici + d * (ev.shiftKey ? Math.ceil(points.length / 12) : 1)));
    const r = svg.getBoundingClientRect(); voir(points[ici], {clientX: r.left + C.x(points[ici]), clientY: r.top + 40}); };
}
const cherche = (pts, t) => { let a = 0, z = pts.length - 1; while (a < z) { const m = a + z >> 1; if (pts[m][0] < t) a = m + 1; else z = m; } return a && t - pts[a - 1][0] < pts[a][0] - t ? a - 1 : a; };

/* Courbes : series [{nom, pts:[[temps, valeur]], couleur, tirets, epais}], une seule échelle.
   marques : [{t, texte, clic}] sur la première série. repere : {v, texte}, une ligne horizontale. survol(t ou null) remplace la bulle. */
function courbes({series, format, axe = format, hauteur = 260, nom, zero = false, aire = false, bande, legende = true, marques = [], repere, survol, date = t => new Date(t).toLocaleDateString('fr-FR', LONG)}) {
  series = series.filter(x => x.pts.length > 1);
  if (!series.length) return el('p.doux', {}, 'Pas encore assez de données pour tracer une courbe.');
  const fig = figure(hauteur, nom, (svg, L, H) => {
    const vals = [...series.flatMap(x => x.pts).map(p => p[1]), ...(bande || []).flatMap(p => [p[1], p[2]]), ...(repere ? [repere.v] : [])];
    let bas = Infinity, top = -Infinity; for (const v of vals) { if (v < bas) bas = v; if (v > top) top = v; }
    if (zero) { bas = Math.min(0, bas); top = Math.max(0, top); }
    const t0 = Math.min(...series.map(x => x.pts[0][0])), t1 = Math.max(...series.map(x => x.pts.at(-1)[0]));
    const C = cadre(svg, L, H, graduations(bas, top), axe, t0, t1), {x, y} = C, sol = y(C.top > 0 ? Math.max(C.bas, 0) : C.bas);
    if (repere) svg.append(s('line', {x1: C.g, x2: L - C.dr, y1: y(repere.v), y2: y(repere.v), class: 'repere'}), s('text', {x: L - C.dr, y: y(repere.v) - 6, 'text-anchor': 'end', class: 'nom'}, repere.texte));
    if (bande) svg.append(s('path', {d: bande.map((p, k) => (k ? 'L' : 'M') + x(p[0]) + ' ' + y(p[2])).join('') + [...bande].reverse().map(p => 'L' + x(p[0]) + ' ' + y(p[1])).join('') + 'Z', fill: 'var(--s1)', opacity: .16}));
    for (const [i, se] of [...series.entries()].reverse()) {
      const d = se.pts.map((p, k) => (k ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join(''), fin = se.pts.at(-1);
      if (aire && !i) { const id = 'a' + ++idG; svg.append(s('defs', {}, s('linearGradient', {id, x1: 0, x2: 0, y1: 0, y2: 1}, s('stop', {offset: 0, style: `stop-color:${se.couleur};stop-opacity:.22`}), s('stop', {offset: 1, style: `stop-color:${se.couleur};stop-opacity:.02`}))), s('path', {d: `${d}L${x(fin[0])} ${sol}L${x(se.pts[0][0])} ${sol}Z`, fill: `url(#${id})`})); }
      svg.append(s('path', {d, fill: 'none', stroke: se.couleur, 'stroke-width': se.epais || 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': se.tirets ? '2 6' : null}));
      if (!i) svg.append(s('circle', {cx: x(fin[0]), cy: y(fin[1]), r: 4, fill: se.couleur, class: 'rond'}));
    }
    const ronds = series.map(se => s('circle', {r: 4.5, fill: se.couleur, class: 'rond', visibility: 'hidden'})); svg.append(...ronds);
    curseur(svg, C, H, series.length > 1 ? [...new Set(series.flatMap(se => se.pts.map(p => p[0])))].sort((a, b) => a - b) : series[0].pts.map(p => p[0]), t => {
      if (t === null) { ronds.forEach(r => r.setAttribute('visibility', 'hidden')); survol?.(null); return null; }
      const ref = series.map(se => se.pts[cherche(se.pts, t)]).sort((p, q) => Math.abs(p[0] - t) - Math.abs(q[0] - t))[0][0], txt = [el('strong', {}, date(ref))];
      series.forEach((se, i) => { const p = se.pts[cherche(se.pts, ref)], la = Math.abs(p[0] - ref) <= Math.max(4 * 864e5, (t1 - t0) / 200) && ref <= se.pts.at(-1)[0] + 864e5 && ref >= se.pts[0][0] - 864e5;
        ronds[i].setAttribute('visibility', la ? 'visible' : 'hidden'); if (!la) return;
        ronds[i].setAttribute('cx', x(p[0])); ronds[i].setAttribute('cy', y(p[1])); txt.push(el('.ligne-b', {}, el('i.pastille', {style: 'background:' + se.couleur}), el('span', {}, se.nom), el('b', {}, format(p[1])))); });
      survol?.(ref); return [x(ref), survol ? null : txt];
    });
    for (const m of marques) {
      const p = series[0].pts[cherche(series[0].pts, m.t)]; if (Math.abs(p[0] - m.t) > 3 * 864e5) continue;
      const c = s('circle', {cx: x(p[0]), cy: y(p[1]), r: 6, class: 'marque-j', tabindex: 0, role: 'button', 'aria-label': m.texte}), z = s('circle', {cx: x(p[0]), cy: y(p[1]), r: 14, fill: 'transparent', class: 'clic'});
      z.onclick = m.clic; c.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); m.clic(); } };
      for (const e of [c, z]) e.onpointermove = ev => { ev.stopPropagation(); bulle(ev, m.texte, 'Clique pour voir la presse du moment'); };
      svg.append(c, z);
    }
  });
  return el('div', {}, legende && series.length > 1 && el('.legende', {}, series.map(x => el('span', {}, el('i', {className: 'trait' + (x.tirets ? ' tirets' : ''), style: 'color:' + x.couleur}), x.nom))), fig);
}

/* Aires empilées : jours [temps], series [{nom, couleur, vals}]. Un filet de la couleur du fond sépare les couches. */
function aires({jours, series, format, hauteur = 260, nom}) {
  series = series.map(x => ({...x, vals: x.vals.map(v => Math.max(0, v))})).filter(x => x.vals.some(v => v > 0));
  const cumul = []; for (const [i, x] of series.entries()) cumul.push(x.vals.map((v, k) => v + (i ? cumul[i - 1][k] : 0)));
  const total = cumul.at(-1);
  return el('div', {}, el('.legende', {}, series.map(x => el('span', {}, el('i.pastille', {style: 'background:' + x.couleur}), x.nom))), figure(hauteur, nom, (svg, L, H) => {
    const C = cadre(svg, L, H, graduations(0, Math.max(...total)), format, jours[0], jours.at(-1)), {x, y} = C, trace = l => l.map((v, k) => (k ? 'L' : 'M') + x(jours[k]).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
    series.forEach((se, i) => { const bas = i ? cumul[i - 1] : total.map(() => 0);
      svg.append(s('path', {d: trace(cumul[i]) + bas.map((v, k) => [x(jours[k]), y(v)]).reverse().map(p => `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('') + 'Z', fill: se.couleur, class: 'couche'})); });
    curseur(svg, C, H, jours, t => { if (t === null) return null; const k = cherche(jours.map(j => [j]), t);
      return [x(jours[k]), [el('strong', {}, new Date(jours[k]).toLocaleDateString('fr-FR', LONG)), ...series.map(se => el('.ligne-b', {}, el('i.pastille', {style: 'background:' + se.couleur}), el('span', {}, se.nom), el('b', {}, format(se.vals[k])))).reverse(), el('.ligne-b.total', {}, el('span', {}, 'Total'), el('b', {}, format(total[k])))]]; });
  }));
}

/* Barres groupées par mois : [[mois, a, b]] */
function barres(donnees, noms, couleurs, format, clic, hauteur = 220, choisi) {
  if (!donnees.length) return el('p.doux', {}, 'Aucune donnée.');
  return el('div', {}, el('.legende', {}, noms.map((n, i) => el('span', {}, el('i.pastille', {style: 'background:' + couleurs[i]}), n))), figure(hauteur, noms.join(' et '), (svg, L, H) => {
    const vals = donnees.flatMap(d => d.slice(1)), gr = graduations(Math.min(0, ...vals), Math.max(1, ...vals), 3), bas = gr[0], top = gr.at(-1), cache = muet(format(top)), g = cache ? 4 : Math.max(...gr.map(v => format(v).length)) * 7.2 + 12, b = 26, h = 8;
    const y = v => h + (H - h - b) * (top - v) / (top - bas), pas = (L - g - 6) / donnees.length, k = noms.length, w = Math.min(24, (pas * .7 - 2 * (k - 1)) / k);
    for (const v of gr) svg.append(s('line', {x1: g, x2: L, y1: y(v), y2: y(v), class: v === 0 ? 'zero' : 'grille'}), cache ? '' : s('text', {x: g - 8, y: y(v) + 4, 'text-anchor': 'end'}, format(v)));
    donnees.forEach((d, i) => {
      const cx = g + pas * (i + .5), t = String(d[0]).length > 4 ? jour(d[0] + '-01', {month: 'short'}) : d[0];
      const gr2 = s('g', {class: clic ? 'clic' : null, opacity: choisi && choisi !== d[0] ? .4 : 1}, s('rect', {x: g + pas * i, y: h, width: pas, height: H - h - b, fill: 'transparent'}));
      noms.forEach((_, j) => { const v = d[j + 1], a = y(Math.max(0, v)), hh = Math.abs(y(v) - y(0)), X = cx - (k * w + (k - 1) * 2) / 2 + j * (w + 2), r = Math.min(4, hh);
        if (hh > .5) gr2.append(s('path', {fill: couleurs[j], d: v > 0 ? `M${X} ${a + hh}V${a + r}q0 ${-r} ${r} ${-r}H${X + w - r}q${r} 0 ${r} ${r}V${a + hh}Z` : `M${X} ${a}V${a + hh - r}q0 ${r} ${r} ${r}H${X + w - r}q${r} 0 ${r} ${-r}V${a}Z`})); });
      gr2.onpointermove = ev => bulle(ev, el('strong', {}, String(d[0]).length > 4 ? nomMois(d[0]) : d[0]), noms.map((n, j) => `${n} : ${format(d[j + 1])}`)); gr2.onpointerleave = cacherBulle;
      if (clic) gr2.onclick = () => clic(d[0]);
      svg.append(gr2); if (pas > 34 || i % 2 === 0) svg.append(s('text', {x: cx, y: H - 6, 'text-anchor': 'middle'}, t));
    });
  }));
}
function mini(vals, hausse, L = 96, H = 30) {
  if (!vals || vals.length < 2) return el('span');
  const a = Math.min(...vals), z = Math.max(...vals), d = vals.map((v, i) => `${i ? 'L' : 'M'}${(2 + (L - 4) * i / (vals.length - 1)).toFixed(1)} ${(3 + (H - 6) * (z - v) / (z - a || 1)).toFixed(1)}`).join('');
  return s('svg', {width: L, height: H, class: 'mini', 'aria-hidden': 'true'}, s('path', {d, fill: 'none', stroke: hausse ? 'var(--plus)' : 'var(--moins)', 'stroke-width': 1.75, 'stroke-linejoin': 'round'}));
}

/* Diagramme de flux : rentrées -> total -> grands postes -> catégories. L'épaisseur est proportionnelle au montant. */
const TEINTES = {Essentiel: 'var(--s1)', Plaisirs: 'var(--s2)', 'Épargne': 'var(--s3)', Reste: 'var(--s3)', 'À trier': 'var(--gris)'};
function sankey(F, clic) {
  const total = F.entrees.reduce((a, e) => a + e.total, 0);
  if (!total) return el('p.doux', {}, 'Aucun mouvement sur cette période.');
  const feuilles = F.groupes.flatMap(g => g.cats.map(c => ({...c, groupe: g.nom})));
  const etroit0 = innerWidth < 700, hauteur = Math.max(etroit0 ? 460 : 420, feuilles.length * 44 + F.groupes.length * 12 + 60);
  let premier = true;
  return figure(hauteur, 'Flux de ton argent : ' + F.groupes.map(g => `${g.nom} ${euros(g.total, 0)}`).join(', '), (svg, L, H) => {
    const etroit = L < 620, W = etroit ? 8 : 12, m = 12, id = 'g' + ++idG, defs = s('defs'), rubans = s('g'), noeuds = s('g'), textes = s('g');
    svg.append(defs, rubans, noeuds, textes);
    const MIN = 31, ESP = 6, place = h => Math.max(h, MIN) + ESP; // chaque étiquette garde sa place, même pour un petit montant
    const besoin = e => Math.max(feuilles.reduce((a, c) => a + place(c.total * e), 10 * (F.groupes.length - 1)), F.groupes.reduce((a, g) => a + place(g.total * e) + 8, 0), F.entrees.reduce((a, x) => a + place(x.total * e) + 12, 0));
    let ech = 0, borneH = (H - 2 * m) * .82 / total; for (let i = 0, a = 0; i < 24; i++) { const e = (a + borneH) / 2; if (besoin(e) <= H - 2 * m) { a = ech = e; } else borneH = e; }
    const larg = etroit ? 118 : 190, xs = etroit ? [2, L * .36, L - larg] : [larg - 20, L * .4, L * .62, L - larg];
    const colonne = (l, x, ecart) => { const somme = l.reduce((a, n) => a + place(n.total * ech) + ecart, -ecart); let y = (H - somme) / 2; for (const n of l) { const h = n.total * ech; Object.assign(n, {x, y: y + (place(h) - ESP - h) / 2, h, sort: 0, entre: 0}); y += place(h) + ecart; } return l; };
    const E0 = F.entrees.map(e => ({...e, couleur: /^Pris sur|^Repris/.test(e.nom) ? 'var(--gris)' : 'var(--s3)'}));
    const G = F.groupes.map(g => ({...g, couleur: TEINTES[g.nom]})), C = feuilles.map(f => ({...f, couleur: TEINTES[f.groupe]}));
    colonne(C, xs.at(-1), 0); // un peu plus d'air entre les grands postes
    { let y = m + Math.max(0, (H - 2 * m - C.reduce((a, c) => a + place(c.h), 0) - 10 * (G.length - 1)) / 2), prec = null; for (const c of C) { if (prec && prec !== c.groupe) y += 10; c.y = y + (place(c.h) - ESP - c.h) / 2; y += place(c.h); prec = c.groupe; } }
    colonne(G, xs[etroit ? 1 : 2], 8); for (const g of G) { const f = C.filter(c => c.groupe === g.nom); g.ideal = (f[0].y + f.at(-1).y + f.at(-1).h) / 2 - g.h / 2; }
    const jeu = g => (place(g.h) - ESP - g.h) / 2; let bas = m; for (const g of G) { g.y = Math.max(bas + jeu(g), g.ideal); bas = g.y + g.h + jeu(g) + ESP; }
    let plafond = H - m; for (const g of [...G].reverse()) { g.y = Math.min(g.y, plafond - g.h - jeu(g)); plafond = g.y - jeu(g) - ESP; }
    colonne(E0, xs[0], 12);
    const centre = colonne([{nom: 'Total', total, couleur: 'var(--encre)'}], xs[1], 0)[0];
    const ruban = (a, b, v, k) => {
      const e = Math.max(1, v * ech), y1 = a.y + a.sort + e / 2, y2 = b.y + b.entre + e / 2, x1 = a.x + W, x2 = b.x, mx = (x1 + x2) / 2, n = `${id}-${k}`;
      a.sort += v * ech; b.entre += v * ech;
      defs.append(s('linearGradient', {id: n, gradientUnits: 'userSpaceOnUse', x1, x2, y1: 0, y2: 0}, s('stop', {offset: 0, style: `stop-color:${a.couleur}`}), s('stop', {offset: 1, style: `stop-color:${b.couleur}`})));
      const r = s('path', {class: premier ? 'ruban neuf' : 'ruban', fill: `url(#${n})`, style: `animation-delay:${Math.round(x1 / L * 350)}ms`, d: `M${x1} ${y1 - e / 2}C${mx} ${y1 - e / 2} ${mx} ${y2 - e / 2} ${x2} ${y2 - e / 2}V${y2 + e / 2}C${mx} ${y2 + e / 2} ${mx} ${y1 + e / 2} ${x1} ${y1 + e / 2}Z`});
      r.de = a; r.vers = b; r.onpointermove = ev => { if (performance.now() - defile < 120) return; eclairer(r); bulle(ev, el('strong', {}, `${a.nom} → ${b.nom}`), `${euros(v)} · ${pct(v / total, 0, false)} du total`); }; r.onpointerleave = () => { eclairer(null); cacherBulle(); };
      rubans.append(r);
    };
    const lies = (r, x) => r === x || r.vers === x.de || r.de === x.vers;
    let vif = null;
    const eclairer = x => { if (x === vif) return; vif = x; for (const r of rubans.children) r.classList.toggle('pale', !!x && !lies(r, x)); };
    let k = 0;
    if (etroit) { // deux étages seulement : chaque rentrée se répartit au prorata
      for (const e of E0) for (const g of G) ruban(e, g, e.total * g.total / total, k++);
    } else { for (const e of E0) ruban(e, centre, e.total, k++); for (const g of G) ruban(centre, g, g.total, k++); }
    for (const c of C) ruban(G.find(g => g.nom === c.groupe), c, c.total, k++);
    const poser = (n, ancre, dx, lignes, action) => {
      const g = s('g', {class: action ? 'clic' : null}, s('rect', {x: n.x, y: n.y, width: W, height: Math.max(2, n.h), rx: 3, fill: n.couleur}));
      const yt = n.y + n.h / 2 + (lignes.length > 1 ? -2 : 4);
      lignes.forEach((l, i) => g.append(s('text', {x: n.x + dx, y: yt + i * 15, 'text-anchor': ancre, class: i ? 'val' : 'nom'}, l)));
      if (action) { g.append(s('rect', {x: Math.min(n.x, n.x + dx - (ancre === 'end' ? larg : 0)), y: n.y + n.h / 2 - Math.max(18, n.h / 2), width: larg, height: Math.max(36, n.h), fill: 'transparent'})); g.onclick = action; g.setAttribute('tabindex', 0); g.setAttribute('role', 'button'); g.setAttribute('aria-label', `${n.nom} : ${euros(n.total)}, voir les opérations`); g.onkeydown = ev => { if (ev.key === 'Enter') action(); }; }
      noeuds.append(g);
    };
    const couper = (t, n) => t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t, lt = etroit ? 14 : 24;
    for (const e of E0) etroit ? poser(e, 'start', W + 6, [couper(e.nom, 13), euros(e.total, 0)]) : poser(e, 'end', -8, [couper(e.nom, 23), euros(e.total, 0)]);
    if (!etroit) { poser(centre, 'middle', W / 2, []); textes.append(s('text', {x: centre.x + W / 2, y: centre.y - 10, 'text-anchor': 'middle', class: 'nom'}, euros(total, 0))); }
    for (const g of G) poser(g, 'start', W + 6, g.h > 30 || !etroit ? [g.nom, `${etroit ? '' : euros(g.total, 0) + ' · '}${pct(g.total / total, 0, false)}`] : [g.nom]);
    for (const c of C) poser(c, 'start', W + 6, [couper(c.nom, lt), euros(c.total, 0)], ['Épargne', 'Reste'].includes(c.groupe) ? null : () => clic(c.nom));
    premier = false;
  });
}
