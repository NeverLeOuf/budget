'use strict';
// ---------- Plan : la prochaine chose utile à faire, puis le chemin complet ----------
const nMois = n => `${nf(n, {maximumFractionDigits: 1})} mois`;
const dansMois = n => jour(new Date(new Date().getFullYear(), new Date().getMonth() + n, 15).toLocaleDateString('sv'), {month: 'long', year: 'numeric'});
const effortDe = p => p.effort ?? Math.max(0, Math.round(p.marge / 1000) * 1000);
// Chaque étape : [nom court, titre si c'est la prochaine, explication, action].
const ETAPES_PLAN = {
  equilibre: (e) => ({nom: 'Dépenser moins que tu gagnes', titre: 'Commence par équilibrer tes mois', fait: `En moyenne ${euros(e.marge, 0)} de côté par mois, sur ${e.mois} mois.`,
    texte: `Sur ${e.mois} mois, tu dépenses en moyenne ${euros(Math.abs(e.marge), 0)} de plus que tes revenus chaque mois. Tant que c’est le cas, l’épargne se vide : c’est le premier levier.`, action: ['Voir où ça part', '#flux'], plus: ['Revoir mes abonnements', '#budget/reguliers']}),
  avance: (e, p) => ({nom: 'Un mois d’avance', titre: `Mets ${euros(e.sur - e.a, 0)} de côté pour avoir un mois d’avance`, fait: `${euros(e.a, 0)} d’épargne pour ${euros(e.sur, 0)} de dépenses par mois.`,
    texte: 'Un mois de dépenses sur un livret suffit à absorber une panne ou une facture sans découvert.', barre: [e.a, e.sur], quand: e.sur - e.a, action: ['Régler mon effort', null]}),
  dettes: e => ({nom: 'Aucun crédit cher', titre: e.chers.length ? `Rembourse d’abord ${e.chers[0].nom}` : 'Vérifie le taux de ton prêt', fait: e.doux ? 'Ton prêt coûte peu : le rembourser plus vite n’est pas prioritaire.' : 'Aucun prêt à rembourser.',
    texte: e.chers.length ? `À ${nf(e.chers[0].taux)} %, chaque euro remboursé rapporte plus que n’importe quel livret, sans risque.` : `Le taux de ${e.flous.join(', ')} n’est pas connu. Au-dessus de 4 %, le rembourser passe avant l’épargne.`, action: ['Rembourser ou placer ?', '#outils/pret']}),
  matelas: (e, p) => ({nom: `Matelas de ${e.n} mois`, titre: `Complète ton matelas : il manque ${euros(e.sur - e.a, 0)}`, fait: `Ton épargne couvre ${nMois(e.a / p.avance)} de dépenses.`,
    texte: `Ton épargne couvre ${nMois(e.a / p.avance)} de dépenses, pour un but de ${e.n} mois. C’est ce qui permet d’investir ensuite sans devoir vendre au mauvais moment.`, barre: [e.a, e.sur], quand: e.sur - e.a, action: ['Régler mon effort', null]}),
  livrets: e => ({nom: 'Ton épargne au bon endroit', titre: `Déplace ton épargne pour gagner ${euros(e.gain, 0)} de plus par an`, fait: 'Tes livrets sont remplis dans le bon ordre.' + (e.inconnus.length ? ` Il manque le taux de ${e.inconnus.join(', ')} : indique-le plus bas.` : ''),
    texte: `Même argent, même sécurité, meilleur taux. Les intérêts comptent par quinzaine : un versement fait avant le ${jour(e.date)} travaille dès cette date.`, moves: e.moves, action: ['Comparer les livrets', '#outils/livrets']}),
  pea: e => ({nom: 'PEA ouvert', titre: 'Ouvre un PEA, même avec peu', fait: 'L’avantage fiscal arrive 5 ans après l’ouverture : ne le ferme pas avant.',
    texte: 'L’avantage fiscal se compte depuis la date d’ouverture, pas depuis les versements. L’ouvrir tôt fait démarrer le délai de 5 ans. Compare les frais avant de choisir.', action: ['PEA ou compte-titres ?', '#outils/impots']}),
  investir: e => ({nom: 'Faire travailler le long terme', titre: 'Place régulièrement ce dont tu n’as pas besoin avant 8 ans', fait: 'Tu y es : garde le rythme, et reviens vérifier de temps en temps.' + (e.surplus > 10000 ? ` ${euros(e.surplus, 0)} dépassent ton matelas et tes objectifs.` : ''),
    texte: `Les bases sont posées.${e.surplus > 10000 ? ` ${euros(e.surplus, 0)} dépassent ton matelas et tes objectifs.` : ''} Un versement fixe chaque mois, sur un support diversifié et peu chargé en frais, évite d’avoir à choisir le bon moment. La valeur peut baisser.`, action: ['Tester une chute de la Bourse', '#outils/choc']})};
const lirePlan = () => { const p = E.plan; if (!p) return null; const l = p.etapes.map(e => ({...e, ...ETAPES_PLAN[e.cle](e, p)})), i = l.findIndex(e => !e.ok); return {p, l, i, ici: l[i < 0 ? l.length - 1 : i]}; };

// Ce que l'app ne peut pas deviner : l'argent réservé et le taux exact de chaque livret.
function precisions(p, utile) {
  const manque = p.taux.some(t => t.saisi === null && t.connu === null);
  const valider = agir(async ev => { const f = ev.target.elements, taux = {}; for (const t of p.taux) { const b = f['t_' + t.id].value.trim(), v = b === '' ? null : nombre(b); if (v !== null && !(v >= 0 && v <= 15)) throw new Error(`Le taux de ${t.nom} doit être entre 0 et 15 %.`); taux[t.id] = v === t.connu ? null : v; }
    const g = f.garde.value.trim(); await envoyer('plan', {taux, garde: g === '' ? null : centimes(g)}); await charger(); dire('Ton plan est recalculé.'); });
  return el('details.carte.calcul', {open: manque || utile || p.perime}, el('summary', {}, 'Préciser mes chiffres'), p.perime ? el('p.moins', {}, 'Les taux des livrets ont pu changer depuis le 1er février 2027. Vérifie-les ici.') : null,
    el('form.precis', {onsubmit: valider}, el('label', {}, 'Je garde sur mon compte courant (€)', el('input', {name: 'garde', inputMode: 'decimal', autocomplete: 'off', type: masque ? 'password' : 'text', value: p.garde === null ? '' : String(p.garde / 100).replace('.', ','), placeholder: masque ? '' : `${nf(Math.round(p.garde_auto / 100))} (1,5 mois de dépenses)`})),
      p.taux.map(t => el('label', {}, `${t.nom}${t.maison ? ' · ' + t.maison : ''}, taux (%)`, el('input', {name: 't_' + t.id, inputMode: 'decimal', autocomplete: 'off', value: String(t.saisi ?? t.connu ?? '').replace('.', ','), placeholder: 'inconnu, à compléter'}))), el('button.go', {}, 'Recalculer')));
}

// Où va l'effort du mois. Ordre : objectifs datés (plafonnés tant que le matelas manque), matelas, puis long terme.
function repartir(p, effort) {
  const manque = Math.max(0, p.matelas - p.epargne), avance = p.epargne >= p.avance, voulu = E.objectifs.reduce((a, o) => a + (o.reste ? o.par_mois : 0), 0), l = [];
  if (!effort) return l;
  if (avance && p.dette) return [['Remboursement du crédit', effort, 's2', 'jusqu’à ce qu’il soit soldé']];
  const obj = Math.min(voulu, manque ? Math.round(effort * .3) : effort); let reste = effort - obj;
  if (manque) { l.push(['Matelas de sécurité', reste, 's3', reste ? `atteint vers ${dansMois(Math.ceil(manque / reste))}` : '']); reste = 0; }
  if (obj) l.push(['Objectifs', obj, 's2', obj < voulu ? `il faudrait ${euros(voulu, 0)} pour tous les tenir` : 'tous tenus dans les temps']);
  if (reste) l.push(['Long terme', reste, 's1', 'argent dont tu n’as pas besoin avant 8 ans']);
  return l;
}
let minuteurPlan;
const garderPlan = d => { clearTimeout(minuteurPlan); minuteurPlan = setTimeout(async () => { try { await envoyer('plan', d); await charger(true); } catch (e) { dire(panne(e)); } }, 500); };

PAGES.plan = () => {
  if (!E.comptes.length) return vide();
  const x = lirePlan();
  if (!x) return [tete('Plan'), carte('Encore un peu de patience', el('p', {}, 'Il faut au moins un mois complet d’opérations pour calculer ton plan.'), el('a.go', {href: '#comptes/connexions'}, 'Connecter une banque'))];
  const {p, l, i, ici} = x, fini = i < 0;
  const cible = carte('Ton effort chaque mois', null); let effort = effortDe(p);
  const versEffort = () => { cible.scrollIntoView({behavior: calme.matches ? 'auto' : 'smooth', block: 'center'}); cible.querySelector('input').focus({preventScroll: true}); };
  const hero = el('section', {className: 'etape-1' + (fini ? ' fini' : '')}, el('small.doux', {}, fini ? 'Toutes les étapes sont franchies' : 'Ta prochaine étape'), el('h2', {}, fini ? 'Tout est en place, continue comme ça' : ici.titre), el('p', {}, fini ? ici.fait : ici.texte),
    !fini && ici.moves ? el('ul.mouvements', {}, ici.moves.map(m => el('li', {}, el('span', {}, `${m.de} → ${m.vers}`), el('b', {}, euros(m.montant, 0)), el('small', {}, `au taux de ${nf(m.taux * 100)} %`), el('small', {}, `+${euros(m.gain, 0)} par an`)))) : null,
    !fini && ici.barre ? [el('.rail', {}, el('i', {style: `width:${Math.min(100, 100 * ici.barre[0] / ici.barre[1])}%`})), el('span.doux', {}, `${euros(ici.barre[0], 0)} sur ${euros(ici.barre[1], 0)}`)] : null,
    el('.outils', {}, ici.action[1] ? el('a.go', {href: ici.action[1]}, ici.action[0]) : el('button.go', {type: 'button', onclick: versEffort}, ici.action[0]), !fini && ici.plus && el('a.sec', {href: ici.plus[1]}, ici.plus[0])));
  const chemin = carte(null, el('.entete', {}, el('h2', {}, 'Ton parcours'), el('span.doux', {}, `${l.filter(e => e.ok).length} sur ${l.length}`)), el('ol.chemin', {style: 'list-style:none;padding:0;margin:0'}, l.map((e, k) => el('li', {className: e.ok ? 'fait' : k === i ? 'ici' : ''}, el('span.num', {}, e.ok ? '✓' : k + 1), el('div', {}, el('strong', {}, e.nom), e.ok || k === i ? el('p', {}, e.ok ? e.fait : 'C’est maintenant.') : null)))),
    el('label', {style: 'margin-top:18px'}, 'Taille de ton matelas', el('select', {onchange: ev => agir(async () => { await envoyer('plan', {mois: +ev.target.value}); await charger(); })({currentTarget: ev.target, preventDefault() {}})}, [[1, '1 mois : revenus très stables, proches qui aident'], [3, '3 mois : le repère courant'], [6, '6 mois : revenus variables ou charge de famille'], [12, '12 mois : indépendant, gros changement prévu']].map(([v, t]) => el('option', {value: v, selected: p.mois === v}, t)))));
  const zoneR = el('div', {ariaLive: 'polite'}), texteE = el('b'), max = Math.max(30000, Math.ceil(Math.max(p.marge * 2, effort * 1.5) / 5000) * 5000), futur = projection(p, () => effort);
  const voirE = () => { texteE.textContent = euros(effort, 0); const r = repartir(p, effort); zoneR.replaceChildren(...(r.length ? [el('ul.repartition', {}, el('.part', {}, r.map(([n, v, c]) => el('i', {style: `flex:${v};background:var(--${c})`, title: n}))), r.map(([n, v, c, d]) => el('li', {}, el('i.pastille', {style: `background:var(--${c})`}), el('span', {}, n, el('small', {}, d)), el('b', {}, euros(v, 0)))))] : [el('p.doux', {}, 'Fais glisser pour voir où irait cet argent.')])); futur.voir(); };
  cible.append(el('label', {}, el('span', {}, 'Je mets de côté ', texteE, ' par mois'), el('input', {type: 'range', min: 0, max, step: 1000, value: effort, ariaLabel: 'Effort mensuel', oninput: ev => { effort = +ev.target.value; voirE(); }, onchange: () => garderPlan({effort})})), el('p.doux', {style: 'margin:0'}, `Ces ${p.etapes[0].mois} derniers mois : ${p.marge > 0 ? '+' : ''}${euros(p.marge, 0)} par mois en moyenne.`), zoneR);
  voirE();
  return [tete('Plan'), !p.fiable && el('a.rappel', {href: '#trier'}, el('span', {}, 'Trop de dépenses sont encore à classer : ces chiffres sont approximatifs.'), el('b', {}, 'Trier')),
    el('.principal', {}, el('div', {}, hero, cible, precisions(p, i >= 0 && ici.cle === 'livrets')), el('div', {}, chemin)), futur.bloc, el('p.doux', {}, 'Des repères généraux calculés sur tes comptes, pas un conseil personnalisé. Aucun produit n’est recommandé.')];
};

// ---------- Projection : 1 500 avenirs possibles tirés au sort, toujours les mêmes tirages pour que seul ton réglage change ----------
const TIRAGES = (() => { let g; const N = 1500, A = 40; return () => { if (g) return g; let a = 20260801; const u = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  g = {N, z: new Float64Array(N * A)}; for (let i = 0; i < N * A; i++) g.z[i] = Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()); return g; }; })();
const HYP = {croissance: .04, secousses: .16, frais: .003};
// Tout est en euros d'aujourd'hui : un livret suit à peu près l'inflation, les actions font mieux en moyenne mais bougent beaucoup.
// Ce qu'il reste une fois vendu : impôt sur le gain seulement, au tarif d'un PEA (plus lourd avant 5 ans).
const net = (x, mis, ans) => x - Math.max(0, x - mis) * (ans >= 5 ? PS : PFU);
function avenirs(depart, mensuel, annees, part) {
  const {N, z} = TIRAGES(), v = new Float64Array(N).fill(depart), res = [[0, depart, depart, depart]], base = Math.log(1 + HYP.croissance - HYP.frais);
  for (let a = 0; a < annees; a++) { for (let i = 0; i < N; i++) { const r = part * (Math.exp(base + HYP.secousses * z[a * N + i]) - 1); v[i] = v[i] * (1 + r) + 12 * mensuel * (1 + r / 2); }
    const t = Float64Array.from(v).sort(); const mis = depart + 12 * mensuel * (a + 1); res.push([a + 1, ...[N * .1 | 0, N >> 1, N * .9 | 0].map(k => net(t[k], mis, a + 1))]); }
  const verse = depart + 12 * mensuel * annees; let sous = 0; for (const x of v) if (net(x, verse, annees) < verse) sous++;
  return {res, verse, sous: sous / N};
}
let anneesP = '10', partP = null;
// Les paliers ronds qui donnent un cap : le prochain au-dessus de ce que tu as.
const PALIERS = [1e3, 2.5e3, 5e3, 1e4, 2.5e4, 5e4, 1e5, 1.5e5, 2e5, 3e5, 5e5, 7.5e5, 1e6, 2e6, 5e6].map(x => x * 100);
function projection(p, effort, regler) {
  const zone = el('div'), depart = p.epargne + p.placement, PARTS = [['0', 'Livrets'], ['0.3', 'Prudent'], ['0.6', 'Équilibré'], ['0.9', 'Dynamique']];
  if (partP === null) { const reel = depart ? p.placement / depart : 0; partP = PARTS.map(x => x[0]).sort((a, b) => Math.abs(a - reel) - Math.abs(b - reel))[0]; }
  const reperes = n => { const m = effort(), long = avenirs(depart, m, 40, +partP).res, but = PALIERS.find(x => x > depart * 1.15), an = but && long.find(r => r[2] >= but)?.[0], plus = avenirs(depart, m + 5000, n, +partP).res.at(-1)[2] - long[n][2];
    return [an && chiffre('vers ' + anMois(dans(12 * an)).split(' ').at(-1), `tu passerais ${euros(but, 0)}, dans le scénario du milieu`), chiffre('+' + euros(plus, 0), `au bout de ${n} ans si tu ajoutes 50 € par mois`)]; };
  const curseurE = regler && el('b'), voir = () => { curseurE?.replaceChildren(euros(effort(), 0)); const n = +anneesP, {res, verse, sous} = avenirs(depart, effort(), n, +partP), [, bas, milieu, haut] = res.at(-1), t = a => dans(12 * a), sur = +partP > 0;
    zone.replaceChildren(el('p.phrase', {}, `Dans ${n} ans, tu aurais `, el('b', {}, sur ? `entre ${euros(bas, 0)} et ${euros(haut, 0)}` : `environ ${euros(milieu, 0)}`), sur ? ' dans 8 cas sur 10, impôts déduits.' : ', sans surprise.'),
      el('p.doux', {}, `Tu aurais mis ${euros(verse, 0)}, avec ce que tu as déjà.${sur ? ` Risque d’avoir moins que ça à la fin : ${pct(sous, 0, false)}.` : ' Un livret protège à peu près de l’inflation, sans plus.'}`), masque ? '' : el('.chiffres.reperes', {}, reperes(n)),
      courbes({nom: 'Projection de ton épargne', hauteur: 280, zero: true, format: x => euros(x, 0), date: anMois, bande: sur ? res.map(([a, b, , h]) => [t(a), b, h]) : null, series: [{nom: 'Au milieu', couleur: 'var(--s1)', pts: res.map(r => [t(r[0]), r[2]])}, {nom: 'Ce que tu as mis', couleur: 'var(--s2)', tirets: true, pts: res.map(r => [t(r[0]), depart + 12 * effort() * r[0]])}]})); };
  const bloc = carte(null, el('.entete', {}, el('h2', {}, 'Où tu vas'), el('.outils', {style: 'margin:0'}, segments([['5', '5 ans'], ['10', '10 ans'], ['20', '20 ans'], ['30', '30 ans']], anneesP, k => { anneesP = k; voir(); }, 'Durée'), segments(PARTS, partP, k => { partP = k; voir(); }, 'Répartition'))), regler ? el('label.effort', {}, el('span', {}, 'Si je mets de côté ', curseurE, ' par mois'), el('input', {type: 'range', min: 0, max: Math.max(30000, Math.ceil(Math.max(p.marge * 2, effort() * 1.5) / 5000) * 5000), step: 1000, value: effort(), ariaLabel: 'Montant mis de côté chaque mois', oninput: ev => { regler(+ev.target.value); voir(); }})) : null, zone,
    el('details.calcul', {}, el('summary', {}, 'Comment c’est calculé'), el('p.doux', {}, `L’app imagine 1 500 avenirs et garde les 8 du milieu sur 10. Tout est en euros d’aujourd’hui. Hypothèses : les actions rapportent ${nf(HYP.croissance * 100)} % par an de plus que l’inflation, avec des secousses de ${nf(HYP.secousses * 100)} % par an et ${nf(HYP.frais * 100)} % de frais ; les livrets suivent l’inflation. Part en actions : 30 % en prudent, 60 % en équilibré, 90 % en dynamique. L’impôt sur les gains est déduit au tarif d’un PEA (${nf(PS * 100)} % après 5 ans). L’avenir réel peut sortir de la zone.`)));
  return {bloc, voir};
}

// ---------- Puis-je me l'offrir ? ----------
function acheter() {
  const v = E.vie, p = E.plan;
  if (!v?.possible) return el('p', {}, 'Ajoute un compte courant avec son solde pour utiliser cet outil.');
  return simulateur([['prix', 'Prix', 150, '€'], ['fois', 'Payé en', 1, 'fois']], x => {
    const prixC = Math.max(0, x.prix) * 100, fois = borne(Math.round(x.fois) || 1, 1, 48), part = prixC / fois, reste = v.reste - part, fin = reste - v.rythme * v.jours, pj = reste / v.jours, effort = p ? effortDe(p) : 0;
    const [cl, sg, titre, txt] = reste < 0 ? ['mauvais', '!', 'Pas avant ta prochaine rentrée', `Il manquerait ${euros(-reste, 0)} pour payer ce qui est déjà prévu.`] : fin < 0 ? ['moyen', '~', 'Possible, en te serrant', `Il faudrait passer de ${euros(v.rythme, 0)} à ${euros(Math.max(0, pj), 0)} par jour jusqu’au ${jour(v.horizon)}.`] : ['bon', '✓', 'Oui, sans te gêner', `À ton rythme habituel, il resterait encore ${euros(fin, 0)} le ${jour(v.horizon)}.`];
    return [el('span', {className: 'verdict ' + cl}, el('i', {'aria-hidden': 'true'}, sg), 'Jusqu’au ' + jour(v.horizon)), el('.geant', {style: 'font-size:38px;margin:10px 0 4px'}, titre), el('p', {}, txt), duel([['Par jour, sans cet achat', Math.max(0, v.par_jour), euros(Math.max(0, v.par_jour), 0), 'var(--s1)'], ['Par jour, après l’achat', Math.max(0, pj), euros(Math.max(0, pj), 0), 'var(--s2)']]),
      el('.chiffres', {}, v.rythme > 0 && chiffre(nf(prixC / v.rythme, {maximumFractionDigits: 0}) + ' jours', 'de tes dépenses habituelles'), effort > 0 && chiffre(nMois(prixC / effort), 'd’épargne en moins'), fois > 1 && chiffre(euros(part), `chaque mois, pendant ${fois} mois`))];
  }, 'Le calcul part de ton reste à vivre, paiements prévus déjà retirés. Un paiement en plusieurs fois peut avoir des frais, et il engage aussi tes prochains mois.');
}

// ---------- Et si j'arrêtais cet abonnement ? ----------
function arreter(sorties) {
  const l = sorties.filter(r => ['Abonnements', 'Télécom', 'Jeux et loisirs'].includes(r.cat)).sort((a, b) => a.montant - b.montant).slice(0, 10); if (!l.length) return null;
  const stop = new Set(), res = el('div', {ariaLive: 'polite'});
  const voir = () => { const m = -[...stop].reduce((a, r) => a + r.montant / r.pas, 0); res.replaceChildren(...(m ? [el('.geant', {}, euros(m * 12, 0)), el('p.sous', {}, `gardés par an${E.plan && E.plan.marge > 0 ? `, soit ${pct(m / E.plan.marge, 0, false)} d’épargne en plus chaque mois` : ''}`)] : [])); };
  return carte('Et si j’arrêtais ?', el('p.doux', {}, 'Coche pour voir. Rien n’est résilié.'), l.map(r => el('button.arret', {type: 'button', 'aria-pressed': false, onclick: ev => { const oui = !stop.has(r), b = ev.currentTarget; oui ? stop.add(r) : stop.delete(r); b.setAttribute('aria-pressed', oui); b.querySelector('.coche').textContent = oui ? '✓' : ''; voir(); }}, el('span.coche'), el('span.n', {}, r.nom), el('b', {}, euros(-r.montant) + (r.pas === 12 ? ' par an' : r.pas > 1 ? ` tous les ${r.pas} mois` : '')))), res);
}

// ---------- Bilan du mois : une phrase, quelques faits, un calendrier ----------
function bilanMois() {
  const ops = E.operations.filter(o => !['Virement interne', 'Épargne'].includes(o.cat)), sorties = ops.filter(o => o.montant < 0), nomM = jour(E.mois + '-01', {month: 'long'});
  if (!sorties.length) return carte(null, el('p.doux', {}, 'Aucune dépense ce mois-ci.'));
  const parJour = new Map(), parNom = new Map(); for (const o of sorties) { parJour.set(o.date, (parJour.get(o.date) || 0) - o.montant); const x = parNom.get(o.nom) || [0, 0]; parNom.set(o.nom, [x[0] + 1, x[1] - o.montant]); }
  const [a, m] = E.mois.split('-').map(Number), nb = new Date(a, m, 0).getDate(), decalage = (new Date(a, m - 1, 1).getDay() + 6) % 7, passes0 = E.en_cours ? +E.aujourdhui.slice(8) : nb, solde = E.revenus - E.total;
  const gros = sorties.reduce((x, o) => o.montant < x.montant ? o : x), [fNom, [fN, fT]] = [...parNom].sort((x, y) => y[1][0] - x[1][0] || y[1][1] - x[1][1])[0], cher = [...parJour].sort((x, y) => y[1] - x[1])[0];
  // L'intensité suit le rang du jour, pas son montant : un seul loyer n'écrase pas tout le reste.
  const rangs = [...parJour.values()].sort((x, y) => x - y), force = v => v ? 14 + 62 * (rangs.lastIndexOf(v) + 1) / rangs.length : 0;
  const fait = (nom, val, note, clic) => el(clic ? 'button.tuile' : '.tuile', clic ? {type: 'button', onclick: clic, style: 'text-align:left;--c:var(--s1)'} : {style: '--c:var(--s1)'}, el('span', {}, nom), el('b', {style: 'font-size:20px;letter-spacing:0'}, val), el('small', {}, note));
  return [carte(null, el('p.phrase', {}, `${E.en_cours ? 'Depuis le début de' : 'En'} ${nomM}, tu as gagné `, el('b', {}, euros(E.revenus, 0)), ' et dépensé ', el('b', {}, euros(E.total, 0)), solde >= 0 ? '. Il reste ' : '. Il manque ', el('b', {className: solde >= 0 ? 'plus' : 'moins'}, euros(Math.abs(solde), 0)), '.'),
      E.habitude ? el('p.doux', {style: 'margin:0'}, `Tes dépenses : ${ecartHabitude(E.total, E.habitude)}${E.en_cours ? ', à la même date' : ''}.`) : null),
    el('.tuiles', {}, fait('Plus grosse dépense', gros.nom, `${euros(-gros.montant)} le ${jour(gros.date)}`, () => versOps('', gros.nom, E.mois)), fait('Là où tu vas le plus', fNom, `${fN} fois, ${euros(fT, 0)}`, () => versOps('', fNom, E.mois)), fait('Jours sans dépense', `${passes0 - [...parJour.keys()].filter(d => +d.slice(8) <= passes0).length} sur ${passes0}`, 'loyer et prélèvements compris'), fait('Journée la plus chère', euros(cher[1], 0), jour(cher[0], {weekday: 'long', day: 'numeric', month: 'long'}), () => versOps('', cher[0]))),
    el('.principal', {}, carte('Jour par jour', el('.calendrier', {}, ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(j => el('span', {}, j)), Array.from({length: decalage}, () => el('i')), Array.from({length: nb}, (_, i) => { const d = `${E.mois}-${String(i + 1).padStart(2, '0')}`, v = parJour.get(d) || 0;
      return el('button', {type: 'button', disabled: !v, style: `--f:${force(v)}%`, ariaLabel: `${jour(d)} : ${v ? euros(v, 0) : 'aucune dépense'}`, title: v ? euros(v) : '', onclick: () => versOps('', d)}, i + 1, v && !masque ? el('b', {}, nf(Math.round(v / 100))) : ''); })), el('p.doux', {style: 'margin:12px 0 0'}, 'En euros. Plus c’est orange, plus la journée a coûté. Clique pour voir le détail.')), el('div', {}, marquants()))];
}

// ---------- Les trois prochains mois ----------
function troisMois() {
  const p = E.previsions; if (!p) return null;
  const zone = el('div'), fin = p.pts.at(-1)[0], montant = el('input', {name: 'imprevu', inputMode: 'decimal', autocomplete: 'off', placeholder: 'ex. 400'}), quand = el('input', {name: 'quand', type: 'date', min: E.aujourdhui, max: fin, value: p.pts[30][0]}), sens = el('select', {name: 'sens'}, el('option', {value: '-1'}, 'Une dépense'), el('option', {value: '1'}, 'Une rentrée'));
  const voir = () => { const x = (centimes(montant.value) || 0) * +sens.value, apres = v => quand.value && v[0] >= quand.value ? x : 0, pts = p.pts.map(v => [v[0], ...v.slice(1).map(y => y + apres(v))]);
    const bas = pts.reduce((a, v) => v[1] < a[1] ? v : a), rouge = pts.find(v => v[1] < 0), risque = !rouge && pts.find(v => v[2] < 0), etat = rouge ? ['mauvais', '!', 'Découvert à prévoir'] : risque ? ['moyen', '~', 'Ça peut être juste'] : ['bon', '✓', 'Ça passe'];
    zone.replaceChildren(el('.entete', {}, el('h2.sur', {}, 'Tes 3 prochains mois'), el('span', {className: 'verdict ' + etat[0]}, el('i', {'aria-hidden': 'true'}, etat[1]), etat[2])),
      el('p.phrase', {}, rouge ? ['Tu passerais sous zéro vers le ', el('b.moins', {}, jour(rouge[0])), '.'] : ['Au plus bas, il te resterait environ ', el('b', {}, euros(bas[1], 0)), bas[0] === E.aujourdhui ? ', comme aujourd’hui.' : ` vers le ${jour(bas[0])}.`]),
      courbes({nom: 'Solde prévu de tes comptes courants', zero: true, hauteur: 220, format: v => euros(v, 0), bande: pts.map(v => [temps(v[0]), v[2], v[3]]), series: [{nom: x ? 'Avec ce changement' : 'Solde estimé', couleur: 'var(--s1)', pts: pts.map(v => [temps(v[0]), v[1]])}, x ? {nom: 'Sans', couleur: 'var(--gris)', tirets: true, pts: p.pts.map(v => [temps(v[0]), v[1]])} : {pts: []}]})); };
  for (const c of [montant, quand, sens]) c.oninput = voir; voir();
  return carte(null, zone, el('.essai', {}, el('label', {}, 'Et si j’ajoutais…', sens), el('label', {}, 'Montant (€)', montant), el('label', {}, 'Le', quand)),
    el('details.calcul', {}, el('summary', {}, 'Comment c’est calculé'), el('p.doux', {}, `On part de ton solde, on retire tes paiements réguliers à leur date et environ ${euros(p.rythme, 0)} par mois d’autres dépenses, ta moyenne des 6 derniers mois.`, p.variables ? ` On ajoute environ ${euros(p.variables, 0)} par mois de rentrées sans date fixe, sur la même période.` : '', p.essais >= 8 ? ` L’app a refait cette prévision à ${p.essais} dates passées, sans connaître la suite : la zone claire couvre le pire écart trouvé, avec une marge. La réalité peut quand même en sortir, surtout après un mois.` : ' La zone claire est une estimation large : il faut plus d’historique pour la régler.', ' Les virements ponctuels vers ton épargne ne sont pas prévus.')));
}

// ---------- Ce que les banques prélèvent ----------
const GENRES_FRAIS = {inactivite: ['Carte pas assez utilisée', 'S’en servir régulièrement suffit souvent : vérifie la condition de ton offre.'], cotisation: ['Cotisation de compte ou de carte', 'Des offres sans cotisation existent. Tu peux aussi demander un geste.'], etranger: ['Paiements hors zone euro', 'Certaines cartes n’en prennent pas : choisis-la avant de payer.'], decouvert: ['Découvert et incidents', 'Une alerte de solde bas aide à les éviter.']};
function fraisBanque() {
  const f = E.frais_banque; if (!f?.total) return null;
  return carte(null, el('h2.sur', {}, 'Frais bancaires en 12 mois'), el('.geant', {}, euros(f.total, 0)), el('ul.radio', {}, f.detail.map(x => el('li', {}, el('.outils.entre', {style: 'margin:0;width:100%'}, el('strong', {}, GENRES_FRAIS[x.genre][0]), el('b', {}, euros(x.total))), el('span.doux', {}, `${x.compte} · ${x.n} fois. ${GENRES_FRAIS[x.genre][1]}`)))));
}

// ---------- Bilan de l'année ----------
let anBilan = '';
function bilanAnnee() {
  const zone = el('div');
  const voir = () => zone.replaceChildren(plusTard(lire(`/api/annee?mode=${mode}&an=${anBilan}`), a => {
    if (!a.annees.length) return carte(null, el('p.doux', {}, 'Aucune opération pour l’instant.'));
    const garde0 = a.revenus - a.depenses, v = a.avant, ecart = v && a.depenses - v.depenses, meilleur = [...a.mois].filter(m => m[1] || m[2]).sort((x, y) => (y[1] - y[2]) - (x[1] - x[2]))[0], cats = a.categories, max = Math.max(1, ...cats.map(c => c.total));
    const bouge = v ? cats.map(c => ({...c, d: c.total - c.avant})).filter(c => Math.abs(c.d) >= Math.max(3000, c.avant * .1)).sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 3) : [];
    return [carte(null, el('.entete', {}, el('h2.sur', {}, a.en_cours ? `Ton année ${a.an}, jusqu’ici` : `Ton année ${a.an}`), a.annees.length > 1 ? segments(a.annees.slice(0, 4).map(x => [String(x), String(x)]), String(a.an), k => { anBilan = k; voir(); }, 'Année') : null),
        el('p.phrase', {}, 'Tu as gagné ', el('b', {}, euros(a.revenus, 0)), ', dépensé ', el('b', {}, euros(a.depenses, 0)), garde0 >= 0 ? ' et gardé ' : ' : il a manqué ', el('b', {className: garde0 >= 0 ? 'plus' : 'moins'}, euros(Math.abs(garde0), 0)), garde0 > 0 && a.revenus ? `, soit ${pct(garde0 / a.revenus, 0, false)} de tes revenus.` : '.'),
        el('p.doux', {style: 'margin:0'}, [v && `Tes dépenses : ${euros(Math.abs(ecart), 0)} de ${ecart > 0 ? 'plus' : 'moins'} que l’année d’avant, sur la même période.`, meilleur && `Ton meilleur mois : ${nomMois(meilleur[0]).toLowerCase()}.`].filter(Boolean).join(' '))),
      carte('Mois par mois', barres(a.mois, ['Revenus', 'Dépenses'], ['var(--s3)', 'var(--s1)'], x => euros(x, 0), m => { vueBilan = 'mois'; allerMois(m); }, 260)),
      el('.principal', {}, carte(null, el('.entete', {}, el('h2', {}, 'Où c’est parti'), legendeFamilles()), cats.slice(0, 10).map(c => el('button.barre', {onclick: () => versOps(c.nom, '', a.en_cours ? '12' : '')}, icone(c.nom), el('span.nom', {}, c.nom, el('small', {}, pct(c.total / Math.max(1, a.depenses), 0, false))), el('span.m', {}, el('span.val-m', {}, euros(c.total, 0))), el('.rail', {}, el('i', {style: `width:${100 * c.total / max}%;background:${couleurDe(c.nom)}`}))))),
        el('div', {}, bouge.length ? carte('Ce qui a changé', el('p.doux', {}, 'Par rapport à l’année d’avant.'), el('.ecarts', {}, bouge.map(c => el('div', {className: 'ecart ' + (c.d > 0 ? 'haut' : 'bas')}, icone(c.nom), el('span', {}, el('b', {}, `${c.d > 0 ? '+' : '−'}${euros(Math.abs(c.d), 0)}`), el('small', {}, `${c.nom} : ${euros(c.total, 0)} au lieu de ${euros(c.avant, 0)}`)))))) : null,
          carte('Chez qui', a.marchands.map(m => el('button.barre.nu', {onclick: () => versOps('', m.nom)}, el('span.nom', {}, m.nom, el('small', {}, `${m.n} fois`)), el('span.m', {}, euros(m.total, 0)))))))];
  }, 420));
  voir(); return zone;
}

// ---------- Radiographie du portefeuille : est-ce que tout dépend de peu de choses ? ----------
function radiographie(p) {
  const l = p.lignes.filter(x => x.valeur > 0); if (!l.length || !p.total) return null;
  const part = f => l.filter(f).reduce((a, x) => a + x.valeur, 0) / p.total, fonds = x => ['ETF', 'MUTUALFUND'].includes(x.genre), pf = part(fonds), gros = l.reduce((a, x) => x.valeur > a.valeur ? x : a), pg = gros.valeur / p.total, actions = l.filter(x => !fonds(x)).sort((a, b) => b.valeur - a.valeur), pa = actions.length ? actions[0].valeur / p.total : 0;
  const dev = [...new Set(l.map(x => x.devise))], ligne = (ok, t, d) => el('li', {}, ok === null ? el('strong', {}, t) : el('span', {className: 'verdict ' + (ok ? 'bon' : 'moyen')}, el('i', {'aria-hidden': 'true'}, ok ? '✓' : '~'), t), el('span.doux', {}, d));
  return carte('Radiographie', duel([['Fonds et ETF (beaucoup d’entreprises)', pf, pct(pf, 0, false), 'var(--s1)'], ['Actions en direct (une entreprise)', 1 - pf, pct(1 - pf, 0, false), 'var(--s2)']]),
    el('ul.radio', {}, ligne(pa <= .15, 'Une seule entreprise', actions.length ? `${actions[0].nom} pèse ${pct(pa, 0, false)}. Au-delà de 15 %, une mauvaise nouvelle se sent sur tout.` : 'Aucune action en direct.'),
      ligne(pf >= .5 || l.length >= 15, 'Répartition', pf >= .5 ? 'Plus de la moitié est répartie par des fonds.' : `${l.length} titre(s), surtout en direct : c’est peu pour lisser les accidents.`),
      ligne(null, 'Si la Bourse perdait 35 %', `Tu perdrais environ ${euros(p.total * .35, 0)}. C’est déjà arrivé en 2020 et en 2008.`), dev.length > 1 && ligne(null, 'Monnaies', `${dev.join(', ')} : le change compte aussi dans le résultat.`)),
    el('p.doux', {style: 'margin:0'}, 'Un ETF compte comme réparti, mais certains ne suivent qu’un secteur : vérifie sa fiche.'));
}

// ---------- Dépenses partagées ----------
// Parts égales au centime près, puis le moins de remboursements possible : le plus gros débiteur paie le plus gros créancier.
function equilibrer(gens, depenses) {
  const s = Object.fromEntries(gens.map(g => [g, 0]));
  const total = depenses.reduce((a, d) => a + d.montant, 0), part = Math.floor(total / gens.length), reste = total % gens.length;
  for (const d of depenses) s[d.qui] += d.montant;
  // Les centimes en trop vont à ceux qui ont le plus payé : personne ne rembourse un centime pour rien.
  [...gens].sort((a, b) => s[b] - s[a]).forEach((g, i) => { s[g] -= part + (i < reste ? 1 : 0); });
  const res = [];
  for (;;) { const l = Object.entries(s).sort((a, b) => a[1] - b[1]), [de, x] = l[0], [a, y] = l.at(-1), m = Math.min(-x, y); if (m <= 0) return res; s[de] += m; s[a] -= m; res.push([de, a, m]); }
}
function partager() {
  let d = garde('partage') || {gens: ['Moi'], depenses: []}; const zone = el('div'), ecrire = () => { garde('partage', d); voir(); };
  const champs = (nom, attrs) => el('input', {name: nom, autocomplete: 'off', required: true, ...attrs});
  const voir = () => { const total = d.depenses.reduce((a, x) => a + x.montant, 0), r = d.gens.length > 1 ? equilibrer(d.gens, d.depenses) : [];
    zone.replaceChildren(...[el('h3', {style: 'margin-top:0'}, 'Avec qui ?'), el('.puces-f', {}, d.gens.map(g => { const lie = d.depenses.some(x => x.qui === g); return el('button.puce-f', {type: 'button', disabled: g === 'Moi', title: g === 'Moi' ? '' : `Retirer ${g}`, onclick: () => { if (lie) return dire(`${g} a payé quelque chose : retire d’abord ses dépenses.`); d.gens = d.gens.filter(x => x !== g); ecrire(); }}, g, g !== 'Moi' && ' ✕'); })),
      el('form.essai', {style: 'align-items:end', onsubmit: ev => { ev.preventDefault(); const n = ev.target.elements.prenom.value.trim(); if (!n || d.gens.includes(n)) return; d.gens.push(n); ecrire(); zone.querySelector('[name=prenom]').focus(); }}, el('label', {}, 'Prénom', champs('prenom', {maxLength: 30})), el('button.sec', {}, 'Ajouter cette personne')),
      d.gens.length > 1 && el('h3', {}, 'Qui a payé quoi ?'), d.gens.length > 1 && el('form.essai', {style: 'align-items:end', onsubmit: agir(async ev => { const c = ev.target.elements, m = centimes(c.montant.value); if (!(m > 0)) throw new Error('Indique un montant supérieur à zéro.'); d.depenses.push({qui: c.qui.value, quoi: c.quoi.value.trim(), montant: m}); ecrire(); zone.querySelector('[name=quoi]').focus(); })},
        el('label', {}, 'Qui', el('select', {name: 'qui'}, d.gens.map(g => el('option', {}, g)))), el('label', {}, 'Quoi', champs('quoi', {maxLength: 60, placeholder: 'ex. courses'})), el('label', {}, 'Montant (€)', champs('montant', {inputMode: 'decimal'})), el('button.go', {}, 'Ajouter')),
      d.depenses.length > 0 && el('h3', {}, 'Pour être quittes'), d.depenses.length > 0 && el('.reglement', {role: 'status'}, r.length ? r.map(([a, b, m]) => el('p', {}, a === 'Moi' ? 'Tu dois ' : b === 'Moi' ? `${a} te doit ` : `${a} doit `, el('b', {}, euros(m)), b === 'Moi' ? '.' : ` à ${b}.`)) : el('p', {}, 'Vous êtes quittes.')),
      d.depenses.length > 0 && el('p.doux', {}, `${euros(total)} en tout, soit ${euros(total / d.gens.length)} chacun.`),
      ...d.depenses.map((x, i) => el('.outils.entre', {style: 'margin:0'}, el('span', {}, `${x.quoi} · ${x.qui === 'Moi' ? 'toi' : x.qui}`), el('span', {}, el('b', {}, euros(x.montant)), ' ', el('button.lien', {type: 'button', ariaLabel: `Retirer ${x.quoi}`, onclick: () => { d.depenses.splice(i, 1); ecrire(); }}, 'Retirer')))),
      d.depenses.length > 0 && el('button.lien', {type: 'button', onclick: () => { const avant = d; d = {gens: [...d.gens], depenses: []}; ecrire(); dire('Liste vidée.', 'Annuler', () => { d = avant; ecrire(); }); }}, 'Vider la liste')].filter(Boolean)); };
  voir(); return zone;
}
