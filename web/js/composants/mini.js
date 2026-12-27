import {el} from '../noyau/dom.js';
import {s} from './figure.js';

// Une petite courbe sans axe, à côté d'un nom.
export function mini(vals, hausse, L = 96, H = 30) {
  if (!vals || vals.length < 2) return el('span');
  const a = Math.min(...vals),
    z = Math.max(...vals),
    d = vals
      .map(
        (v, i) =>
          `${i ? 'L' : 'M'}${(2 + ((L - 4) * i) / (vals.length - 1)).toFixed(1)} ${(3 + ((H - 6) * (z - v)) / (z - a || 1)).toFixed(1)}`,
      )
      .join('');
  return s(
    'svg',
    {width: L, height: H, class: 'mini', 'aria-hidden': 'true'},
    s('path', {
      d,
      fill: 'none',
      stroke: hausse ? 'var(--plus)' : 'var(--moins)',
      'stroke-width': 1.75,
      'stroke-linejoin': 'round',
    }),
  );
}
