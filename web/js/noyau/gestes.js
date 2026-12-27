// Les gestes du doigt : balayer d'une vue à l'autre, tirer une fenêtre vers le bas pour la fermer.
import {revenir, suivreDoigt} from './passage.js';

const BORD = 28; // au bord de l'écran, le geste appartient au téléphone (page précédente)
const SEUIL = 64;

// Un élément qui défile lui-même en largeur, une courbe ou un curseur garde le geste pour lui.
function prisPar(n, zone) {
  for (; n && n !== zone; n = n.parentElement) {
    if (n.matches('input, select, textarea, .figure, .curseur-b, .fil, .choix')) return true;
    if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
  }
  return false;
}

// possible(sens) dit s'il y a une vue de ce côté, vers(sens) y va : 1 pour la suivante, -1 pour la précédente.
export function balayer(zone, possible, vers) {
  let depart = null;
  const lacher = (sens, vitesse = 0) => {
    depart = null;
    if (sens) vers(sens);
    else revenir(vitesse);
  };
  zone.addEventListener(
    'touchstart',
    ev => {
      const t = ev.touches[0];
      depart = null;
      if (ev.touches.length > 1 || t.clientX < BORD || t.clientX > innerWidth - BORD || prisPar(ev.target, zone))
        return;
      depart = {x: t.clientX, y: t.clientY, quand: ev.timeStamp, sur: false};
    },
    {passive: true},
  );
  zone.addEventListener(
    'touchmove',
    ev => {
      if (!depart) return;
      const dx = ev.touches[0].clientX - depart.x,
        dy = ev.touches[0].clientY - depart.y;
      if (!depart.sur) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx))
          depart = null; // la page défile
        else if (Math.abs(dx) > 14 && Math.abs(dx) > 1.6 * Math.abs(dy)) depart.sur = true;
        if (!depart?.sur) return;
      }
      ev.preventDefault();
      const libre = possible(dx < 0 ? 1 : -1);
      depart.dx = dx;
      suivreDoigt(dx * (libre ? 0.45 : 0.12));
    },
    {passive: false},
  );
  zone.addEventListener('touchend', ev => {
    if (!depart?.sur) return void (depart = null);
    const {dx, quand} = depart,
      vitesse = dx / Math.max(1, ev.timeStamp - quand), // px par ms
      vif = Math.abs(vitesse) > 0.45 && Math.abs(dx) > 30,
      sens = dx < 0 ? 1 : -1;
    lacher((vif || Math.abs(dx) > SEUIL) && possible(sens) ? sens : 0, vitesse * 450);
  });
  zone.addEventListener('touchcancel', () => depart && lacher(0));
}

// Tirer une prise vers le bas. ou() : la position de départ ; suivre(y) à chaque mouvement ; lacher(y, px par seconde) à la fin.
export function tirer(prise, {ou, suivre, lacher}) {
  let depart = null,
    traces = []; // les derniers points, pour la vitesse au lâcher
  prise.addEventListener('pointerdown', ev => {
    if (ev.button || ev.target.closest('button')) return;
    const y = ou();
    depart = ev.clientY - y;
    traces = [[ev.timeStamp, y]];
    prise.setPointerCapture(ev.pointerId);
    suivre(y); // une fenêtre en mouvement s'arrête sous le doigt
  });
  prise.addEventListener('pointermove', ev => {
    if (depart === null) return;
    const y = ev.clientY - depart;
    traces = [...traces.filter(([t]) => ev.timeStamp - t < 80), [ev.timeStamp, y]];
    suivre(y);
  });
  const fin = ev => {
    if (depart === null) return;
    depart = null;
    const [t0, y0] = traces[0],
      [t1, y1] = traces.at(-1),
      immobile = ev.timeStamp - t1 > 80;
    lacher(y1, immobile || t1 === t0 ? 0 : ((y1 - y0) / (t1 - t0)) * 1000);
  };
  prise.addEventListener('pointerup', fin);
  prise.addEventListener('pointercancel', fin);
}
