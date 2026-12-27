// Les gestes du doigt : balayer d'une vue à l'autre, tirer une fenêtre vers le bas pour la fermer.
import {calme} from './dom.js';

const BORD = 28; // au bord de l'écran, le geste appartient au téléphone (page précédente)
const SEUIL = 64;

// Un élément qui défile lui-même en largeur, une courbe ou un curseur garde le geste pour lui.
function prisPar(n, zone) {
  for (; n && n !== zone; n = n.parentElement) {
    if (n.matches('input, select, textarea, .figure, .curseur-b')) return true;
    if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
  }
  return false;
}

// suivre(dx) pendant le geste, finir(sens) au lâcher : 1 vers la vue suivante, -1 vers la précédente, 0 si trop court.
export function balayer(zone, possible, vers) {
  let depart = null;
  const lacher = sens => {
    depart = null;
    const x = zone.style.transform;
    zone.style.transform = '';
    if (x && !calme.matches) zone.animate({transform: [x, 'none']}, {duration: 160, easing: 'ease-out'});
    if (sens) vers(sens);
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
      if (!calme.matches) zone.style.transform = `translateX(${dx * (libre ? 0.45 : 0.12)}px)`;
    },
    {passive: false},
  );
  zone.addEventListener('touchend', ev => {
    if (!depart?.sur) return void (depart = null);
    const {dx, quand} = depart,
      vif = Math.abs(dx) / (ev.timeStamp - quand) > 0.45 && Math.abs(dx) > 30,
      sens = dx < 0 ? 1 : -1;
    lacher((vif || Math.abs(dx) > SEUIL) && possible(sens) ? sens : 0);
  });
  zone.addEventListener('touchcancel', () => depart && lacher(0));
}

// Tirer la poignée d'une fenêtre vers le bas la ferme.
export function tirer(poignee, fenetre, fermer) {
  let y0 = null,
    dy = 0;
  poignee.addEventListener('pointerdown', ev => {
    y0 = ev.clientY;
    dy = 0;
    poignee.setPointerCapture(ev.pointerId);
  });
  poignee.addEventListener('pointermove', ev => {
    if (y0 === null) return;
    dy = Math.max(0, ev.clientY - y0);
    fenetre.style.transform = `translateY(${dy}px)`;
  });
  const fin = () => {
    if (y0 === null) return;
    y0 = null;
    fenetre.style.transform = '';
    if (dy > 80) fermer();
  };
  poignee.addEventListener('pointerup', fin);
  poignee.addEventListener('pointercancel', fin);
}
