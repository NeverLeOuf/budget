'use strict';
// ---------- Patrimoine : combien, où, ce qui a changé, et où tu vas ----------
const CLASSES = [['courant', 'Comptes courants', 's1'], ['epargne', 'Épargne', 's3'], ['placement', 'Placements', 's2'], ['bien', 'Biens', 's4']];
const DUREES_P = {30: '1 mois', 91: '3 mois', 182: '6 mois', 365: '1 an', tout: 'Tout'};
let dureeP = '182', vueP = 'net';
const reculer = n => { const d = new Date(E.aujourdhui + 'T12:00'); d.setDate(d.getDate() - n); return d.toLocaleDateString('sv'); };
// Un écart d'argent : le signe et la couleur disent la même chose.
const ecartDe = (v, suite) => el('span', {className: 'var ' + (v > 0 ? 'plus' : v < 0 ? 'moins' : '')}, v ? (v > 0 ? '+' : '−') + euros(Math.abs(v), 0) : 'stable', suite && el('span.doux', {}, ' ' + suite));
const dureesConnues = h => { const ages = h.length ? (temps(E.aujourdhui) - temps(h[0][0])) / 864e5 : 0; return Object.entries(DUREES_P).filter(([k], i, l) => k === 'tout' || ages > +(l[i - 1]?.[0] || 7)); };

// La grande courbe : le chiffre du haut suit le doigt ou la souris, comme si l'on remontait le temps.
function courbePatrimoine(change) {
  const p = E.patrimoine, h = E.historique, T = E.historique_types, zone = el('div'), valeur = el('.geant'), sous = el('p.sous', {role: 'status'});
  const choix = dureesConnues(h); if (!choix.some(x => x[0] === dureeP)) dureeP = 'tout';
  const parType = T.jours.length > 7 && CLASSES.filter(([k]) => (T.types[k] || []).some(v => v > 0)).length > 1; if (!parType) vueP = 'net';
  const voir = () => {
    const debut = dureeP === 'tout' ? '' : reculer(+dureeP), l = h.filter(x => x[0] >= debut), premier = l[0];
    const poser = (total, jourVu) => { valeur.replaceChildren(...montantFin(total));
      if (jourVu) return sous.replaceChildren(jour(jourVu, {weekday: 'long', ...LONG}));
      if (l.length < 2) return sous.replaceChildren('Dettes déduites');
      const e = total - premier[1]; sous.replaceChildren(ecartDe(e), premier[1] > 0 && !masque ? el('span.var', {className: 'var ' + (e < 0 ? 'moins' : 'plus')}, ` (${pct(e / premier[1])})`) : '', ` depuis le ${jour(premier[0], premier[0].slice(0, 4) === E.aujourdhui.slice(0, 4) ? undefined : LONG)}`); };
    poser(p.total);
    const survol = t => t === null ? poser(p.total) : poser(l.find(x => temps(x[0]) === t)?.[1] ?? p.total, new Date(t).toLocaleDateString('sv'));
    if (l.length < 8) zone.replaceChildren(el('.vide-g', {}, el('p.doux', {}, 'La courbe se remplit chaque jour où l’app est ouverte. Elle s’affichera ici dans une semaine.')));
    else if (vueP === 'types') { const i0 = T.jours.findIndex(j => j >= debut);
      zone.replaceChildren(aires({nom: 'Ce que tu possèdes, par type', hauteur: 270, format: x => euros(x, 0), jours: T.jours.slice(i0).map(temps), series: CLASSES.filter(([k]) => T.types[k]).map(([k, n, c]) => ({nom: n, couleur: `var(--${c})`, vals: T.types[k].slice(i0)}))}), p.pret ? el('p.doux', {}, 'Sans tes prêts : seulement ce que tu possèdes.') : ''); }
    else zone.replaceChildren(courbes({nom: 'Évolution du patrimoine net', hauteur: 270, aire: true, survol, format: x => euros(x, 0), series: [{nom: 'Patrimoine net', couleur: 'var(--s1)', pts: l.map(x => [temps(x[0]), x[1]])}]}));
    change?.(debut);
  };
  voir();
  return carte(null, el('.entete.haut', {}, el('div', {}, el('h2.sur', {}, 'Patrimoine net'), valeur, sous), el('.reglages-g', {}, choix.length > 1 ? segments(choix, dureeP, k => { dureeP = k; voir(); }, 'Durée') : null,
    parType ? segments([['net', 'Total net'], ['types', 'Par type']], vueP, k => { vueP = k; voir(); }, 'Vue') : null)), zone);
}

// Ce que chaque type d'avoir veut dire pour toi, en une ligne.
function lecture(k) {
  const v = E.patrimoine[k] || 0, dep = E.essentiel?.depenses, l = E.comptes.filter(c => c.type === k);
  if (k === 'epargne' && dep > 0) return `Couvre ${nf(v / dep, {maximumFractionDigits: 1})} mois de tes dépenses`;
  if (k === 'courant' && dep > 0) return `De quoi tenir ${nf(Math.max(0, v) / dep * 30, {maximumFractionDigits: 0})} jours`;
  if (k === 'placement') return `Une chute de 35 % coûterait ${euros(v * .35, 0)}`;
  if (k === 'pret') { const m = l.reduce((a, c) => a + (c.details?.mensualite || 0), 0), fin = l.map(c => c.details?.fin).filter(Boolean).sort().at(-1); return [m && `${euros(m, 0)} par mois`, fin && `jusqu’en ${jour(fin, {month: 'long', year: 'numeric'})}`].filter(Boolean).join(' ') || 'Ce qu’il te reste à rembourser'; }
  return `${l.length} élément${l.length > 1 ? 's' : ''}`;
}
function repartition() {
  const p = E.patrimoine, T = E.historique_types, avoirs = CLASSES.reduce((a, [k]) => a + Math.max(0, p[k] || 0), 0), zone = el('div'), lignes = [...CLASSES, ['pret', 'Prêts', 'gris']].filter(([k]) => E.comptes.some(c => c.type === k)), ouverts = new Set();
  const barreP = el('.part.grande', {role: 'img', ariaLabel: 'Répartition de ce que tu possèdes'}, CLASSES.filter(([k]) => p[k] > 0).map(([k, n, c]) => el('i', {style: `flex:${p[k]};background:var(--${c})`, title: `${n} : ${pct(p[k] / avoirs, 0, false)}`})));
  const voir = debut => { const i = T.jours.findIndex(j => j >= debut), connu = i >= 0 && T.jours.length > 1 && T.jours[i] < E.aujourdhui;
    zone.replaceChildren(...lignes.map(([k, n, c]) => { const v = p[k] || 0, avant = connu ? T.types[k]?.[i] ?? 0 : null, l = E.comptes.filter(x => x.type === k).sort((a, b) => Math.abs(b.solde || 0) - Math.abs(a.solde || 0));
      return el('details.classe', {open: ouverts.has(k), ontoggle: ev => ev.target.open ? ouverts.add(k) : ouverts.delete(k)}, el('summary', {}, el('i.pastille', {style: `background:var(--${c})`}), el('span.quoi', {}, el('span.nom', {}, n), el('small', {}, lecture(k))),
          el('span.pc', {}, k !== 'pret' && avoirs ? pct(Math.max(0, v) / avoirs, 0, false) : ''), el('span.m', {}, euros(v, 0), avant !== null ? el('small', {}, ecartDe(v - avant)) : null)),
        el('div', {}, l.map(x => el('.compte-l', {}, ecusson(x), el('div', {}, x.titre, el('small', {}, [sousTitre(x), partDe(x), enDevise(x)].filter(Boolean).join(' · '))), el('span.m', {}, solde(x)))))); })); };
  return {voir, bloc: carte(null, el('.entete', {}, el('h2', {}, 'Où est ton argent'), el('a.vers', {href: '#comptes'}, 'Gérer mes comptes')), barreP, zone)};
}
// Quatre lectures qui mènent chacune à un geste. Une seule phrase par constat.
function diagnostic() {
  const p = E.patrimoine, dep = E.essentiel?.depenses || 0, plan = E.plan, avoirs = CLASSES.reduce((a, [k]) => a + Math.max(0, p[k] || 0), 0), l = [];
  if (avoirs <= 0) return null;
  const ligne = (ok, t, d, lien, a) => l.push(el('li', {}, el('span', {className: 'verdict ' + (ok ? 'bon' : 'moyen')}, el('i', {'aria-hidden': 'true'}, ok ? '✓' : '~'), t), el('span.doux', {}, d), lien && el('a.vers', {href: lien}, a)));
  if (dep > 0) { const n = plan?.mois || 3, tenu = (p.epargne || 0) / dep; ligne(tenu >= n, 'Sécurité', tenu >= n ? `Ton épargne couvre ${nf(tenu, {maximumFractionDigits: 1})} mois de dépenses, au-delà des ${n} visés.` : `Il manque ${euros(n * dep - (p.epargne || 0), 0)} pour couvrir ${n} mois de dépenses.`, '#plan', 'Voir mon plan');
    const dort = (p.courant || 0) - (plan?.garde ?? plan?.garde_auto ?? 1.5 * dep); ligne(dort < 30000, 'Argent qui dort', dort < 30000 ? 'Rien d’important ne dort sur tes comptes courants.' : `${euros(dort, 0)} de trop sur tes comptes courants ne rapportent rien.`, dort < 30000 ? null : '#outils/livrets', 'Comparer les livrets'); }
  if (p.placement > 0) { const x = p.placement / avoirs; ligne(x <= .8, 'Exposition à la Bourse', `${pct(x, 0, false)} de ce que tu possèdes peut baisser du jour au lendemain.`, '#outils/choc', 'Tester une chute'); }
  if (p.pret) { const x = -p.pret / avoirs; ligne(x <= 1, 'Dettes', x <= 1 ? `Tu dois ${euros(-p.pret, 0)}, moins que ce que tu possèdes.` : `Tu dois ${euros(-p.pret, 0)}, plus que ce que tu possèdes. C’est courant avec un prêt récent.`, '#outils/pret', 'Rembourser ou placer ?'); }
  return l.length ? carte('Ce que ça veut dire', el('ul.radio', {}, l)) : null;
}
PAGES.patrimoine = () => {
  if (!E.comptes.length) return vide();
  const r = repartition(), sans = E.comptes.filter(c => c.solde === null), haut = courbePatrimoine(debut => r.voir(debut));
  let effort = E.plan ? effortDe(E.plan) : 0; const f = E.plan && projection(E.plan, () => effort, v => { effort = v; garderPlan({effort}); }); f?.voir();
  return [tete('Patrimoine', el('a.sec', {href: '#comptes/connexions'}, 'Ajouter un compte')), sans.length ? el('a.rappel', {href: '#comptes'}, el('span', {}, `${sans.map(c => c.titre).join(', ')} : solde inconnu, non compté dans le total.`), el('b', {}, 'Compléter')) : null,
    haut, el('.principal', {}, el('div', {}, r.bloc, prets()), el('div', {}, diagnostic())), f?.bloc];
};
