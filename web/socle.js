'use strict';
const $ = s => document.querySelector(s);
let E = null, mode = localStorage.mode || 'reel', mois = '', masque = localStorage.masque === '1';

// Tout texte passe par textContent : un libellé bancaire ou un titre de presse ne peut pas injecter de code.
function el(tag, attrs = {}, ...enfants) {
  const [nom, ...cl] = tag.split('.');
  const n = document.createElement(nom || 'div');
  if (cl.length) n.className = cl.join(' ');
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v);
  }
  // Ponctuation française : « : ? ! » ne passent jamais seuls à la ligne.
  const lier = x => typeof x === 'string' && nom !== 'code' ? x.replace(/ (?=[:;?!»](\s|$))/g, '\u00a0').replace(/« /g, '«\u00a0') : x;
  n.append(...enfants.flat(3).filter(x => x !== null && x !== undefined && x !== false).map(lier));
  return n;
}
// Créer un formateur coûte cher : chacun est gardé et réutilisé.
const formats = new Map(), format = (F, o) => { const k = F.name + JSON.stringify(o || 0); let f = formats.get(k); if (!f) formats.set(k, f = new F('fr-FR', o)); return f; };
const nf = (v, o) => format(Intl.NumberFormat, o).format(v).replace(/^-/, '−\u2009');
const euros = (c, d = 2) => masque ? '•••• €' : nf(c / 100, {style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d});
// Un grand montant : les euros d'abord, les centimes en retrait. Les chiffres gardent tous la même largeur.
const montantFin = c => { if (masque) return ['•••• €']; const [, a, b] = /^(.*?)(,\d\d.*)$/.exec(euros(c)); return [a, el('span.cents', {}, b)]; };
const enDevise = c => c.devise && c.devise !== 'EUR' && c.origine !== null && c.origine !== undefined ? masque ? `en ${c.devise}` : `${prix(c.origine / 100, c.devise)}, au taux de la BCE` : '';
const eur = (v, d = 0) => nf(v, {style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d}); // simulations : jamais masqué
const prix = (v, devise) => devise && !/^\^/.test(devise) ? nf(v, {style: 'currency', currency: devise, currencyDisplay: 'narrowSymbol', maximumFractionDigits: v < 10 ? 4 : 2}) : nf(v, {maximumFractionDigits: 2});
const pct = (v, d = 1, signe = true) => nf(v, {style: 'percent', minimumFractionDigits: d, maximumFractionDigits: d, signDisplay: signe ? 'exceptZero' : 'auto'});
const grand = (v, devise) => (v >= 1e12 ? nf(v / 1e9, {maximumFractionDigits: 0}) + ' Md' : nf(v, {notation: 'compact', maximumFractionDigits: 1})) + (devise ? ' ' + ({EUR: '€', USD: '$', GBP: '£'}[devise] || devise) : '');
const jour = (s, o = {day: 'numeric', month: 'long'}) => format(Intl.DateTimeFormat, o).format(new Date(String(s).slice(0, 10) + 'T12:00')).replace(/\b1 (?=[a-zéû])/, '1er ');
const court = s => jour(s, {day: 'numeric', month: 'short'});
const LONG = {day: 'numeric', month: 'long', year: 'numeric'};
const nomMois = m => { const t = jour(m + '-01', {month: 'long', year: 'numeric'}); return t[0].toUpperCase() + t.slice(1); };
const iso = t => new Date(t * 1000).toLocaleDateString('sv'); // le jour ici, pas à Londres
const ilya = t => { const m = Math.max(1, Math.round((Date.now() / 1000 - t) / 60)); return m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : 'le ' + court(iso(t)); };
// Même lecture que argent.py : « 1.250,40 » et « 1 250,40 » valent mille deux cent cinquante. milliers : « 1.250 » aussi (un montant, pas un taux).
function lireNombre(s, milliers) {
  let t = String(s).replace(/[^\d,.\-−]/g, '').replace('−', '-'); const moins = t.startsWith('-'); if (moins) t = t.slice(1);
  if (!/^[\d.,]*\d[\d.,]*$/.test(t)) return null;
  if (t.includes(',') && t.includes('.')) { const v = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.'; if (t.split(v).length > 2) return null; t = t.split(v === ',' ? '.' : ',').join('').replace(v, '.'); }
  else if (t.split(/[.,]/).length > 2 || milliers && /^[1-9]\d{0,2}[.,]\d{3}$/.test(t)) { if (!/^\d{1,3}([.,]\d{3})+$/.test(t)) return null; t = t.replace(/[.,]/g, ''); }
  return (moins ? '-' : '') + t.replace(',', '.');
}
const nombre = (s, milliers) => Number(lireNombre(s, milliers) ?? 0) || 0;
// Un montant tapé -> centimes entiers, chiffre par chiffre : aucun passage par une virgule flottante.
function centimes(s) {
  const t = lireNombre(s, true); if (t === null) return null;
  const [, moins, a, b] = /^(-?)(\d*)\.?(\d*)$/.exec(t), c = Number(a + (b + '00').slice(0, 2)) + (b[2] >= '5' ? 1 : 0);
  return Number.isSafeInteger(c) ? moins ? -c || 0 : c : null;
}
const variation = (v, suite = '') => el('span', {className: 'var ' + (v > 0 ? 'plus' : v < 0 ? 'moins' : '')}, (v > 0 ? '▲ ' : v < 0 ? '▼ ' : '') + pct(Math.abs(v), 2, false) + suite);

let finMessage;
function dire(texte, action, faire) { // bandeau en bas d'écran : ne déplace pas la page
  const m = $('#message'); clearTimeout(finMessage); m.hidden = !texte; if (!texte) return;
  const fermer = () => { m.hidden = true; };
  m.replaceChildren(el('span', {}, texte), action ? el('button', {onclick: () => { fermer(); faire(); }}, action) : '', el('button.fermer', {ariaLabel: 'Fermer', onclick: fermer}, '✕'));
  if (texte.length < 90 && !texte.includes('\n')) finMessage = setTimeout(fermer, action ? 8000 : 5000);
}
/* Lectures gardées en mémoire : revenir sur une page l'affiche tout de suite, puis elle se met à jour si besoin.
   La promesse porte .valeur (déjà connue) et .suite (nouvelle lecture en cours). */
const memoire = new Map(), FRAIS = 90e3;
class NonAssocie extends Error {}
async function lireNeuf(url) {
  const r = await fetch(url), d = await r.json();
  if (d.associer) { associerEcran(); throw new NonAssocie(d.erreur); }
  if (!r.ok) throw Error(d.erreur); return d;
}
function lire(url) {
  const m = memoire.get(url), age = m ? Date.now() - m.t : Infinity;
  if (m && !m.d) return m.p;
  const aller = () => { const p = lireNeuf(url); return p.then(d => { memoire.set(url, {t: Date.now(), d}); }, () => { if (!m) memoire.delete(url); }), p; };
  if (m) { const p = Promise.resolve(m.d); p.valeur = m.d; if (age > FRAIS) p.suite = aller(); return p; }
  if (memoire.size > 80) memoire.delete(memoire.keys().next().value);
  const p = aller(); memoire.set(url, {t: Date.now(), p}); return p;
}
const oublier = () => { for (const k of memoire.keys()) if (k.includes('mode=')) memoire.delete(k); };
async function envoyer(action, d = {}) {
  const r = await fetch('/api/' + action, {method: 'POST', headers: {'X-Budget': '1'}, body: JSON.stringify({mode, ...d})});
  const rep = await r.json();
  if (rep.associer) { associerEcran(); throw new NonAssocie(rep.erreur); }
  if (!r.ok) throw Error(rep.erreur);
  if (!['ranger', 'avis', 'code'].includes(action)) oublier();
  return rep;
}
const panne = e => e.name === 'TypeError' ? (E && !E.local || !/^(127|localhost)/.test(location.hostname) ? 'Ton PC ne répond pas. Vérifie qu’il est allumé et que Tailscale est actif sur cet appareil.' : "L'app est arrêtée. Relance « Mon Budget » depuis le menu.") : e.message;
// Exécute une action en bloquant le bouton, et affiche toute erreur.
const agir = (f, attente) => async ev => {
  ev.preventDefault?.();
  const b = ev.submitter || ev.currentTarget, avant = b.textContent;
  b.disabled = true; if (attente) b.textContent = attente; dire('');
  try { await f(ev); } catch (e) { dire(panne(e)); }
  finally { b.disabled = false; if (attente) b.textContent = avant; }
};
// Bloc rempli plus tard : la page s'affiche tout de suite, chaque partie arrive quand elle est prête.
function plusTard(promesse, rendre, haut = 120) {
  const boite = el('div'), poser = d => boite.replaceChildren(...[rendre(d)].flat(3).filter(Boolean));
  const rate = e => { console.error(e); boite.replaceChildren(el('p.doux', {}, panne(e))); };
  if (promesse.valeur !== undefined) {
    try { poser(promesse.valeur); } catch (e) { rate(e); }
    const avant = promesse.suite && JSON.stringify(promesse.valeur);
    promesse.suite?.then(d => { if (boite.isConnected && !boite.contains(document.activeElement) && JSON.stringify(d) !== avant) poser(d); }).catch(() => {});
    return boite;
  }
  boite.append(el('.attente', {style: `height:${haut}px`, role: 'status', ariaLabel: 'Chargement'}));
  promesse.then(poser).catch(rate);
  return boite;
}
const carte = (titre, ...suite) => el('section', {}, titre && el('h2', {}, titre), ...suite);
const chiffre = (valeur, nom, note) => el('div', {}, el('b', {}, valeur), el('span.doux', {}, nom), note && el('small.doux', {}, note));
// Barres comparées : [[nom, valeur, texte, couleur]], même échelle.
const duel = l => { const m = Math.max(...l.map(x => Math.abs(x[1])), 1e-9); return el('.duel', {}, l.map(([n, v, t, c]) => el('div', {}, el('span', {}, n), el('b', {}, t), el('.rail', {}, el('i', {style: `width:${Math.max(0, 100 * v / m)}%;background:${c}`}))))); };
// Vues d'une même page : tout est prêt, on ne fait qu'afficher la bonne.
function vues(l, nom) {
  const cles = l.map(([k]) => k), blocs = Object.fromEntries(l.map(([k, , b], i) => [k, el('div', {hidden: i > 0}, b)]));
  const montrer = k => { for (const c of cles) blocs[c].hidden = c !== k; barre.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', cles[i] === k)); };
  const barre = el('.vues', {role: 'group', ariaLabel: nom}, l.map(([k, t], i) => el('button', {type: 'button', 'aria-pressed': i === 0, onclick: () => montrer(k)}, t)));
  return {noeuds: [barre, ...Object.values(blocs)], montrer};
}
const champ = (nom, attrs, texte) => el('label', {}, texte, el('input', {name: nom, autocomplete: 'off', ...attrs}));
const segments = (choix, actuel, change, nom) => {
  const g = el('.choix', {role: 'group', ariaLabel: nom}, (Array.isArray(choix) ? choix : Object.entries(choix)).map(([k, t]) => el('button', {type: 'button', 'aria-pressed': k === actuel, onclick: ev => {
    g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === ev.currentTarget)); change(k); }}, t)));
  return g;
};
const lien = (a, ...x) => el('a', {href: /^https:\/\//.test(a) ? a : '#', target: '_blank', rel: 'noopener noreferrer'}, ...x);
const articles = l => l.length ? el('ul.presse', {}, l.map(a => el('li', {}, lien(a.lien, a.titre), el('small.doux', {}, [a.source, ilya(a.t)].filter(Boolean).join(' · '))))) : el('p.doux', {}, 'Aucun article trouvé.');

// Recherche de titre avec propositions, au clavier ou à la souris.
function rechercheTitre(choisir, texte = 'Rechercher une action, un ETF, un code ISIN…') {
  const liste = el('ul.propositions', {hidden: true, role: 'listbox'});
  let minuteur, n = 0;
  const input = el('input', {type: 'search', placeholder: texte, ariaLabel: texte, autocomplete: 'off', oninput: () => {
    clearTimeout(minuteur); const q = input.value.trim(), moi = ++n;
    if (q.length < 2) { liste.hidden = true; return; }
    minuteur = setTimeout(async () => {
      let l; try { l = await lire('/api/chercher?q=' + encodeURIComponent(q)); } catch (e) { l = panne(e); }
      if (moi !== n) return;
      liste.replaceChildren(...(Array.isArray(l) && l.length ? l.map(t => el('li', {}, el('button', {type: 'button', onclick: () => { liste.hidden = true; input.value = t.nom; choisir(t); }},
        el('span', {}, t.nom), el('small.doux', {}, [t.genre, t.place, t.symbole].join(' · '))))) : [el('li.doux', {}, Array.isArray(l) ? 'Aucun titre trouvé.' : l)]));
      liste.hidden = false;
    }, 250);
  }, onkeydown: ev => {
    if (ev.key === 'Escape') liste.hidden = true;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); liste.querySelector('button')?.focus(); }
    if (ev.key === 'Enter') { ev.preventDefault(); if (!liste.hidden) liste.querySelector('button')?.click(); }
  }});
  liste.addEventListener('keydown', ev => {
    const b = [...liste.querySelectorAll('button')], i = b.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown') { ev.preventDefault(); b[Math.min(b.length - 1, i + 1)].focus(); }
    if (ev.key === 'ArrowUp') { ev.preventDefault(); (i ? b[i - 1] : input).focus(); }
    if (ev.key === 'Escape') { liste.hidden = true; input.focus(); }
  });
  const boite = el('.recherche', {}, input, liste);
  boite.addEventListener('focusout', () => setTimeout(() => { if (!boite.contains(document.activeElement)) liste.hidden = true; }, 150));
  return boite;
}
