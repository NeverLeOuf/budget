// Le fil des jours : ce qu'il te reste, d'aujourd'hui à la prochaine rentrée, une mèche par jour. Le doigt, la souris ou les
// flèches parcourent les jours ; au lâcher, on revient à aujourd'hui.
import {E, masque} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {animable, etirer} from '../noyau/animation.js';
import {court, euros, jour} from '../noyau/format.js';

// Un jour : {date, libre, reserve, paiements}. « reserve » : de quoi payer ce qui est prévu ensuite, déjà retiré du reste.
function lesJours() {
  const {a_venir, reste} = E.vie;
  return E.courbe.futur.map(([date, solde], i) => {
    const ensuite = a_venir.filter(r => !i || r.prochain > date).reduce((t, r) => t - r.montant, 0);
    return {
      date,
      libre: i ? solde - ensuite : reste,
      reserve: ensuite,
      paiements: a_venir.filter(r => r.prochain === date),
    };
  });
}

// montrer(jour, rang) : appelé à chaque jour parcouru, puis avec (null, 0) quand on revient à aujourd'hui.
export function filDesJours(montrer) {
  const jours = lesJours();
  const haut = Math.max(1, ...jours.map(j => Math.max(0, j.libre) + j.reserve)),
    bas = Math.min(0, ...jours.map(j => j.libre)),
    part = v => (100 * v) / (haut - bas);
  const meches = jours.map(j =>
    el(
      '.fil-jour',
      {},
      el(
        '.meche',
        {
          className: 'meche' + (j.libre < 0 ? ' dessous' : ''),
          style: j.libre < 0 ? `top:${part(haut)}%;height:${part(-j.libre)}%` : `bottom:${part(-bas)}%;height:${part(j.libre + j.reserve)}%`,
        },
        j.libre >= 0 && j.reserve > 0 && el('i.reserve', {style: `flex:${j.reserve}`}),
        el('i.libre', {style: `flex:${Math.max(1, Math.abs(j.libre))}`}),
      ),
      j.paiements.length > 0 && el('u'),
    ),
  );
  let ici = 0;
  const dire = j =>
    `${jour(j.date)} : ${euros(j.libre, 0)}` + j.paiements.map(r => `, ${r.nom} ${euros(-r.montant, 0)}`).join('');
  const viser = (i, tenu = true) => {
    i = Math.max(0, Math.min(jours.length - 1, i));
    if (tenu === fil.classList.contains('tenu') && i === ici) return;
    meches[ici].classList.remove('ici');
    meches[i].classList.add('ici');
    ici = i;
    fil.classList.toggle('tenu', tenu);
    fil.setAttribute('aria-valuenow', i);
    fil.setAttribute('aria-valuetext', dire(jours[i]));
    if (tenu) montrer(jours[i], i);
    else montrer(null, 0);
  };
  const lacher = () => viser(0, false);

  let cadre = null; // lu une fois par geste : relire la place à chaque mouvement forcerait la mise en page
  const suivre = ev => {
    cadre ||= fil.getBoundingClientRect();
    viser(Math.floor(((ev.clientX - cadre.left) / cadre.width) * jours.length));
  };
  const finir = () => {
    cadre = null;
    lacher();
  };
  const touches = {ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -1e3, End: 1e3};
  const fil = el(
    '.fil',
    {
      role: 'slider',
      tabIndex: 0,
      ariaLabel: 'Ce qu’il te restera, jour par jour',
      'aria-valuemin': 0,
      'aria-valuemax': jours.length - 1,
      'aria-valuenow': 0,
      'aria-valuetext': dire(jours[0]),
      onpointerdown: ev => {
        if (ev.pointerType !== 'mouse') fil.setPointerCapture(ev.pointerId);
        suivre(ev);
      },
      onpointermove: suivre,
      onpointerup: ev => ev.pointerType !== 'mouse' && finir(),
      onpointercancel: finir,
      onpointerleave: finir,
      onblur: lacher,
      onkeydown: ev => {
        if (ev.key === 'Escape') return lacher();
        if (!touches[ev.key]) return;
        ev.preventDefault();
        viser(ici + touches[ev.key]);
      },
    },
    meches,
  );
  meches[0].classList.add('ici');
  const fin = jours.at(-1);
  const legende = el(
    '.fil-dates',
    {'aria-hidden': 'true'},
    el('span', {}, 'Aujourd’hui'),
    jours.some(j => j.reserve > 0) && el('span', {}, el('i.reserve'), 'déjà réservé'),
    el('span', {}, (E.vie.rentree ? 'Rentrée, ' : '') + court(fin.date)),
  );

  // Quand une dépense vient d'être notée, chaque mèche fond de son ancienne hauteur à la nouvelle.
  const hauteurs = jours.map(j => part(j.libre < 0 ? -j.libre : j.libre + j.reserve));
  const boite = el('div', {}, fil, legende);
  return animable(boite, 'fil', {hauteurs, haut: haut - bas}, avant => {
    if (masque || avant.hauteurs.length !== hauteurs.length) return;
    const echelle = avant.haut / (haut - bas);
    meches.forEach((m, i) => {
      if (hauteurs[i]) etirer(m.firstChild, 'Y', (avant.hauteurs[i] * echelle) / hauteurs[i]);
    });
  });
}
