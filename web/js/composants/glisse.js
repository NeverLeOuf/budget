// Le repère du choix courant glisse d'un choix à l'autre au lieu de sauter. Il se saisit aussi au doigt ou à la souris.
import {el} from '../noyau/dom.js';
import {animable} from '../noyau/animation.js';
import {ressort, SOUPLE, VIF} from '../noyau/ressort.js';

const CHOISI = '[aria-pressed="true"], [aria-current]';

// axe : « x » ou « y ». ligne : un trait sous le choix, au lieu d'un fond. cle : reprend la place du groupe redessiné.
export function glisser(groupe, {cle, axe = 'x', ligne = false, depuis} = {}) {
  const repere = el('i.glisse', {'aria-hidden': 'true'});
  groupe.prepend(repere);
  const [un, deux, travers, fond] = axe === 'x' ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right'];
  const etendue = () => (axe === 'x' ? groupe.clientWidth : groupe.clientHeight);
  let taille = 0,
    vise = null,
    tenu = false;
  // Chaque bord a son ressort : celui qui mène part plus vite, le repère s'étire puis se resserre.
  const debut = ressort(repere, x => ({[un]: x + 'px'})),
    fin = ressort(repere, x => ({[deux]: taille - x + 'px'}));
  const etat = {
    get place() {
      return vise && [debut.valeur, fin.valeur, debut.vitesse, fin.vitesse];
    },
  };

  const bords = b =>
    axe === 'x' ? [b.offsetLeft, b.offsetLeft + b.offsetWidth] : [b.offsetTop, b.offsetTop + b.offsetHeight];
  function placer(anime) {
    const b = groupe.querySelector(CHOISI);
    repere.hidden = !b;
    if (!b || !b.offsetWidth) return void (vise = null);
    const [a, z] = bords(b),
      neuf = etendue();
    const pareil = vise && a === vise[0] && z === vise[1] && neuf === taille;
    if (pareil && !anime) return;
    if (!ligne) {
      repere.style[travers] = (axe === 'x' ? b.offsetTop : b.offsetLeft) + 'px';
      repere.style[fond] = 'auto';
      repere.style[axe === 'x' ? 'height' : 'width'] = (axe === 'x' ? b.offsetHeight : b.offsetWidth) + 'px';
    }
    const de = depuis?.place || (vise && neuf === taille && etat.place);
    depuis = null;
    taille = neuf;
    vise = [a, z];
    if (!de || !anime) {
      debut.poser(a);
      fin.poser(z);
      return;
    }
    const avance = a + z > de[0] + de[1];
    debut.poser(de[0]);
    fin.poser(de[1]);
    debut.vers(a, avance ? SOUPLE : VIF, de[2]);
    fin.vers(z, avance ? VIF : SOUPLE, de[3]);
  }

  // Le premier relevé suit la mise en page et précède l'affichage : le repère n'apparaît jamais au mauvais endroit.
  new ResizeObserver(() => placer(!!depuis)).observe(groupe);
  new MutationObserver(() => {
    const b = groupe.querySelector(CHOISI);
    if (tenu || !vise || !b) return placer(false);
    const [a, z] = bords(b);
    if (a !== vise[0] || z !== vise[1]) placer(true);
  }).observe(groupe, {subtree: true, attributeFilter: ['aria-pressed', 'aria-current']});

  if (axe === 'x' && !ligne) saisir(groupe, bords, {debut, fin, tenir: x => (tenu = x), rendre: () => placer(true)});
  if (!cle) return etat;
  animable(groupe, cle, etat, avant => {
    depuis = {place: avant.place};
  });
  return etat;
}

// Tenir le repère et le faire glisser : il suit le doigt, puis se pose sur le choix le plus proche.
function saisir(groupe, bords, {debut, fin, tenir, rendre}) {
  let depart = null;
  const choix = () => [...groupe.querySelectorAll('button')];
  const milieu = ([a, z]) => (a + z) / 2;
  groupe.addEventListener('pointerdown', ev => {
    const b = ev.target.closest('button');
    const uneLigne = new Set(choix().map(c => c.offsetTop)).size === 1;
    depart = null;
    if (ev.button || !uneLigne || !b?.matches(CHOISI) || groupe.scrollWidth > groupe.clientWidth + 1) return;
    depart = {x: ev.clientX, bords: bords(b), b, pris: false};
  });
  groupe.addEventListener('pointermove', ev => {
    if (!depart) return;
    const dx = ev.clientX - depart.x;
    if (!depart.pris) {
      if (Math.abs(dx) < 5) return;
      depart.pris = true;
      tenir(true);
      groupe.setPointerCapture(ev.pointerId);
    }
    const [a, z] = depart.bords,
      tous = choix().map(bords),
      d = Math.max(tous[0][0] - a, Math.min(tous.at(-1)[1] - z, dx));
    debut.poser(a + d);
    fin.poser(z + d);
    depart.ici = milieu([a + d, z + d]);
  });
  const lacher = ev => {
    if (!depart) return;
    const {pris, ici, b} = depart;
    depart = null;
    if (!pris) return;
    tenir(false);
    const ecart = c => Math.abs(milieu(bords(c)) - ici);
    const proche = choix().reduce((m, c) => (ecart(c) < ecart(m) ? c : m));
    if (ev.type === 'pointerup' && proche !== b) proche.click();
    else rendre();
  };
  groupe.addEventListener('pointerup', lacher);
  groupe.addEventListener('pointercancel', lacher);
}
