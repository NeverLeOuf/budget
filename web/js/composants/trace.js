// Faire passer une ligne d'une forme à une autre : les deux sont relues au même nombre de points, puis mélangées.
const N = 80;

// points : [[x, y]…] à l'écran, dans l'ordre des x. Renvoie son étendue et N hauteurs régulières.
export function relever(points) {
  const debut = points[0][0];
  const fin = points.at(-1)[0];
  const ys = [];
  let k = 0;
  for (let i = 0; i < N; i++) {
    const x = debut + ((fin - debut) * i) / (N - 1);
    while (k < points.length - 2 && points[k + 1][0] < x) k++;
    const [a, b] = [points[k], points[Math.min(k + 1, points.length - 1)]];
    const part = b[0] === a[0] ? 0 : Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0])));
    ys.push(a[1] + (b[1] - a[1]) * part);
  }
  return {debut, fin, ys};
}
const vers = (a, b, t) => a + (b - a) * t;
export function melanger(avant, apres, t) {
  const debut = vers(avant.debut, apres.debut, t);
  const fin = vers(avant.fin, apres.fin, t);
  return apres.ys.map((y, i) => [debut + ((fin - debut) * i) / (N - 1), vers(avant.ys[i], y, t)]);
}

const point = (p, k) => `${k ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
export const ligne = points => points.map(point).join('');
// La surface entre une ligne et une autre, ou entre une ligne et une hauteur fixe.
export function surface(points, bas) {
  const retour =
    typeof bas === 'number'
      ? [
          [points.at(-1)[0], bas],
          [points[0][0], bas],
        ]
      : [...bas].reverse();
  return ligne(points) + retour.map(p => point(p, 1)).join('') + 'Z';
}
