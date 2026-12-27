import {masque, E} from './etat.js';
import {el} from './dom.js';

// Créer un formateur coûte cher : chacun est gardé et réutilisé.
export const formats = new Map(),
  format = (F, o) => {
    const k = F.name + JSON.stringify(o || 0);
    let f = formats.get(k);
    if (!f) formats.set(k, (f = new F('fr-FR', o)));
    return f;
  };

export const nf = (v, o) => format(Intl.NumberFormat, o).format(v).replace(/^-/, '−\u2009');

export const euros = (c, d = 2) =>
  masque
    ? '•••• €'
    : nf(c / 100, {style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d});

// Un grand montant : les euros d'abord, les centimes en retrait. Les chiffres gardent tous la même largeur.
export const montantFin = c => {
  if (masque) return ['•••• €'];
  const [, a, b] = /^(.*?)(,\d\d.*)$/.exec(euros(c));
  return [a, el('span.cents', {}, b)];
};

export const enDevise = c =>
  c.devise && c.devise !== 'EUR' && c.origine !== null && c.origine !== undefined
    ? masque
      ? `en ${c.devise}`
      : `${prix(c.origine / 100, c.devise)}, au taux de la BCE`
    : '';

export const eur = (v, d = 0) =>
  nf(v, {style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d});
// simulations : jamais masqué
export const prix = (v, devise) =>
  devise && !/^\^/.test(devise)
    ? nf(v, {
        style: 'currency',
        currency: devise,
        currencyDisplay: 'narrowSymbol',
        maximumFractionDigits: v < 10 ? 4 : 2,
      })
    : nf(v, {maximumFractionDigits: 2});

export const pct = (v, d = 1, signe = true) =>
  nf(v, {
    style: 'percent',
    minimumFractionDigits: d,
    maximumFractionDigits: d,
    signDisplay: signe ? 'exceptZero' : 'auto',
  });

export const grand = (v, devise) =>
  (v >= 1e12
    ? nf(v / 1e9, {maximumFractionDigits: 0}) + ' Md'
    : nf(v, {notation: 'compact', maximumFractionDigits: 1})) +
  (devise ? ' ' + ({EUR: '€', USD: '$', GBP: '£'}[devise] || devise) : '');

export const jour = (s, o = {day: 'numeric', month: 'long'}) =>
  format(Intl.DateTimeFormat, o)
    .format(new Date(String(s).slice(0, 10) + 'T12:00'))
    .replace(/\b1 (?=[a-zéû])/, '1er ');

export const court = s => jour(s, {day: 'numeric', month: 'short'});

export const LONG = {day: 'numeric', month: 'long', year: 'numeric'};

export const nomMois = m => {
  const t = jour(m + '-01', {month: 'long', year: 'numeric'});
  return t[0].toUpperCase() + t.slice(1);
};

export const iso = t => new Date(t * 1000).toLocaleDateString('sv');
// le jour ici, pas à Londres
export const ilya = t => {
  const m = Math.max(1, Math.round((Date.now() / 1000 - t) / 60));
  return m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : 'le ' + court(iso(t));
};

// Même lecture que argent.py : « 1.250,40 » et « 1 250,40 » valent mille deux cent cinquante. milliers : « 1.250 » aussi (un montant, pas un taux).
function lireNombre(s, milliers) {
  let t = String(s)
    .replace(/[^\d,.\-−]/g, '')
    .replace('−', '-');
  const moins = t.startsWith('-');
  if (moins) t = t.slice(1);
  if (!/^[\d.,]*\d[\d.,]*$/.test(t)) return null;
  if (t.includes(',') && t.includes('.')) {
    const v = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
    if (t.split(v).length > 2) return null;
    t = t
      .split(v === ',' ? '.' : ',')
      .join('')
      .replace(v, '.');
  } else if (t.split(/[.,]/).length > 2 || (milliers && /^[1-9]\d{0,2}[.,]\d{3}$/.test(t))) {
    if (!/^\d{1,3}([.,]\d{3})+$/.test(t)) return null;
    t = t.replace(/[.,]/g, '');
  }
  return (moins ? '-' : '') + t.replace(',', '.');
}

export const nombre = (s, milliers) => Number(lireNombre(s, milliers) ?? 0) || 0;

// Un montant tapé -> centimes entiers, chiffre par chiffre : aucun passage par une virgule flottante.
export function centimes(s) {
  const t = lireNombre(s, true);
  if (t === null) return null;
  const [, moins, a, b] = /^(-?)(\d*)\.?(\d*)$/.exec(t),
    c = Number(a + (b + '00').slice(0, 2)) + (b[2] >= '5' ? 1 : 0);
  return Number.isSafeInteger(c) ? (moins ? -c || 0 : c) : null;
}

export const temps = d => +new Date(d + 'T12:00');

export const plusMoins = v => (v > 0 ? '+' : '') + euros(v);

export const jourRelatif = d => {
  const n = Math.round((temps(E.aujourdhui) - temps(d)) / 864e5);
  return n === 0
    ? 'Aujourd’hui'
    : n === 1
      ? 'Hier'
      : maj(
          jour(d, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            ...(d.slice(0, 4) !== E.aujourdhui.slice(0, 4) && {year: 'numeric'}),
          }),
        );
};

export const maj = t => t[0].toUpperCase() + t.slice(1);

export const ecartHabitude = (v, h, court) => {
  const d = v - h;
  return Math.abs(d) < Math.max(500, h * 0.05)
    ? 'comme d’habitude'
    : `${euros(Math.abs(d), 0)} de ${d > 0 ? 'plus' : 'moins'}${court ? '' : ' que d’habitude'}`;
};

export const borne = (v, a, b) => Math.min(b, Math.max(a, v));

// Dans m mois, à midi : deux dessins faits le même jour tombent au même endroit.
export const dans = m => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setMonth(d.getMonth() + m);
  return +d;
};

export const anMois = t => new Date(t).toLocaleDateString('fr-FR', {month: 'long', year: 'numeric'});

// ---------- Plan : la prochaine chose utile à faire, puis le chemin complet ----------
export const nMois = n => `${nf(n, {maximumFractionDigits: 1})} mois`;

export const dansMois = n =>
  jour(new Date(new Date().getFullYear(), new Date().getMonth() + n, 15).toLocaleDateString('sv'), {
    month: 'long',
    year: 'numeric',
  });

export const reculer = n => {
  const d = new Date(E.aujourdhui + 'T12:00');
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString('sv');
};
