import {$, el} from '../noyau/dom.js';
import {animable} from '../noyau/animation.js';

const SVG = 'http://www.w3.org/2000/svg';

export const s = (t, a = {}, ...x) => {
  const e = document.createElementNS(SVG, t);
  for (const k in a) if (a[k] !== null && a[k] !== undefined) e.setAttribute(k, a[k]);
  e.append(...x.filter(y => y !== null));
  return e;
};

let numero = 0;
export const nouvelId = () => 'g' + ++numero; // pour les dégradés, dont le nom doit être unique

// Un graphe se redessine quand sa largeur change. dessiner(svg, largeur, hauteur, avant) renvoie ce qu'il a tracé : si ce
// graphe en remplace un autre du même nom et de la même taille, il le reçoit dans « avant » et peut partir de là.
export function figure(hauteur, nom, dessiner, cle = nom) {
  const svg = s('svg', {role: 'img', 'aria-label': nom, height: hauteur});
  const boite = el('.figure', {}, svg);
  const etat = {largeur: 0, hauteur, trace: null};
  let avant = null;
  new ResizeObserver(() => {
    const largeur = boite.clientWidth;
    if (!largeur || largeur === etat.largeur) return;
    etat.largeur = largeur;
    svg.replaceChildren();
    const depart = avant?.largeur === largeur && avant.hauteur === hauteur ? avant.trace : null;
    avant = null;
    etat.trace = dessiner(svg, largeur, hauteur, depart) || null;
  }).observe(boite);
  return animable(boite, 'figure ' + cle, etat, ancien => {
    avant = {...ancien};
  });
}

let defile = 0; // heure du dernier défilement
let image = 0;
// Juste après un défilement, le doigt fait encore bouger la page : il ne cherche pas à lire un point.
export const enDefilement = () => performance.now() - defile < 120;

export function bulle(ev, ...lignes) {
  // une seule mise à jour par image, aucune pendant le défilement
  if (enDefilement()) return;
  cancelAnimationFrame(image);
  image = requestAnimationFrame(() => poserBulle(ev, lignes));
}

function poserBulle(ev, lignes) {
  const b = $('#bulle');
  b.hidden = false;
  b.replaceChildren(...lignes.flat().map(l => (typeof l === 'string' ? el('div', {}, l) : l)));
  const g = ev.clientX + 16 + b.offsetWidth > innerWidth ? ev.clientX - b.offsetWidth - 14 : ev.clientX + 16;
  b.style.transform = `translate(${Math.round(Math.max(6, g))}px,${Math.round(Math.max(6, ev.clientY - b.offsetHeight - 10))}px)`;
}

export const cacherBulle = () => {
  cancelAnimationFrame(image);
  const b = $('#bulle');
  if (!b.hidden) b.hidden = true;
};

addEventListener(
  'scroll',
  () => {
    defile = performance.now();
    cacherBulle();
  },
  {passive: true},
);

export function graduations(min, max, n = 4) {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const brut = (max - min) / n,
    p = 10 ** Math.floor(Math.log10(brut)),
    pas = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= brut);
  const r = [];
  for (let v = Math.floor(min / pas) * pas; v < max + pas * 0.999; v += pas) r.push(+v.toPrecision(12));
  return r;
}

// Montants masqués : un axe rempli de points n'apprend rien, il disparaît.
export const muet = t => t.includes('••');

/* Le cadre commun aux courbes : grille discrète, échelle, dates tombant sur de vrais débuts de mois. */
export function cadre(svg, L, H, gr, axe, t0, t1) {
  const bas = gr[0],
    top = gr.at(-1),
    cache = muet(axe(top)),
    g = cache ? 4 : Math.max(...gr.map(v => axe(v).length)) * 7.2 + 12,
    dr = 10,
    h = 10,
    b = 26;
  const x = t => g + ((L - g - dr) * (t - t0)) / (t1 - t0 || 1),
    y = v => h + ((H - h - b) * (top - v)) / (top - bas);
  for (const v of gr)
    svg.append(
      s('line', {x1: g, x2: L - dr, y1: y(v), y2: y(v), class: v === 0 ? 'zero' : 'grille'}),
      cache ? '' : s('text', {x: g - 8, y: y(v) + 4, 'text-anchor': 'end'}, axe(v)),
    );
  const n = Math.max(2, Math.min(7, Math.floor((L - g) / 95))),
    jours = (t1 - t0) / 864e5,
    rep = [];
  if (jours <= 75)
    for (let i = 0; i < n; i++) {
      const t = t0 + ((t1 - t0) * i) / (n - 1);
      rep.push([t, new Date(t).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'})]);
    }
  else {
    const mois = jours / 30.44,
      pas = [1, 2, 3, 6, 12, 24, 36, 60, 120, 240].find(p => mois / p <= n) || 480,
      d = new Date(t0);
    let k = d.getFullYear() * 12 + d.getMonth() + 1;
    for (; ; k++) {
      const t = +new Date(Math.floor(k / 12), k % 12, 1, 12);
      if (t > t1) break;
      if (k % pas === 0)
        rep.push([
          t,
          pas >= 12 || k % 12 === 0
            ? String(Math.floor(k / 12))
            : new Date(t).toLocaleDateString('fr-FR', {month: 'short'}),
        ]);
    }
  }
  for (const [t, nom] of rep) {
    const X = x(t),
      w = nom.length * 3.6;
    svg.append(s('text', {x: Math.min(L - 2 - w, Math.max(w + 2, X)), y: H - 6, 'text-anchor': 'middle'}, nom));
  }
  return {x, y, g, dr, h, b, bas, top, temps: X => t0 + ((X - g) / (L - g - dr)) * (t1 - t0)};
}

/* Survol, doigt et flèches du clavier : le même curseur. montrer(t) reçoit un temps et renvoie [x, texte], ou null pour tout cacher. */
export function curseur(svg, C, H, points, montrer) {
  const ligne = s('line', {y1: C.h, y2: H - C.b, class: 'curseur', visibility: 'hidden'});
  let ici = points.length - 1;
  svg.append(ligne);
  const voir = (t, ev) => {
    const r = montrer(t);
    if (!r) return;
    ligne.setAttribute('x1', r[0]);
    ligne.setAttribute('x2', r[0]);
    ligne.setAttribute('visibility', 'visible');
    if (r[1]) bulle(ev, r[1]);
  };
  const cacher = () => {
    cacherBulle();
    ligne.setAttribute('visibility', 'hidden');
    montrer(null);
  };
  svg.onpointermove = svg.onpointerdown = ev => {
    if (enDefilement()) return;
    voir(C.temps(ev.clientX - svg.getBoundingClientRect().left), ev);
  };
  svg.onpointerleave = svg.onblur = cacher;
  svg.setAttribute('tabindex', 0);
  svg.onkeydown = ev => {
    const d = {ArrowLeft: -1, ArrowRight: 1}[ev.key];
    if (!d) return;
    ev.preventDefault();
    ici = Math.max(0, Math.min(points.length - 1, ici + d * (ev.shiftKey ? Math.ceil(points.length / 12) : 1)));
    const r = svg.getBoundingClientRect();
    voir(points[ici], {clientX: r.left + C.x(points[ici]), clientY: r.top + 40});
  };
}

export const cherche = (pts, t) => {
  let a = 0,
    z = pts.length - 1;
  while (a < z) {
    const m = (a + z) >> 1;
    if (pts[m][0] < t) a = m + 1;
    else z = m;
  }
  return a && t - pts[a - 1][0] < pts[a][0] - t ? a - 1 : a;
};
