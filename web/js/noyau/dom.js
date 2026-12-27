export const $ = s => document.querySelector(s);

// Tout texte passe par textContent : un libellé bancaire ou un titre de presse ne peut pas injecter de code.
export function el(tag, attrs = {}, ...enfants) {
  const [nom, ...cl] = tag.split('.');
  const n = document.createElement(nom || 'div');
  if (cl.length) n.className = cl.join(' ');
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  // Ponctuation française : « : ? ! » ne passent jamais seuls à la ligne.
  const lier = x =>
    typeof x === 'string' && nom !== 'code' ? x.replace(/ (?=[:;?!»](\s|$))/g, '\u00a0').replace(/« /g, '«\u00a0') : x;
  n.append(
    ...enfants
      .flat(3)
      .filter(x => x !== null && x !== undefined && x !== false)
      .map(lier),
  );
  return n;
}

export const contenu = $('#contenu');
export const calme = matchMedia('(prefers-reduced-motion:reduce)');
