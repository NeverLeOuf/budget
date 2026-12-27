'use strict';
// Pages : accueil, opérations, budget, flux, actualités. PAGES[nom](arg) renvoie les blocs à afficher.
const PAGES = {}, NIVEAUX = {grave: 'Urgent', attention: 'À vérifier', info: 'Info'};
const TYPES = {courant: 'Compte courant', epargne: 'Épargne', placement: 'Placement', bien: 'Bien (logement, voiture…)', pret: 'Prêt'};
const temps = d => +new Date(d + 'T12:00');
let periode = 'mois';

function detailAlerte(a) {
  return {decouvert: () => `À ton rythme actuel, ton solde passerait sous zéro le ${jour(a.date)}, jusqu'à ${euros(a.montant, 0)}.`,
    hausse: () => `${euros(a.avant)} avant, ${euros(a.montant)} maintenant.`,
    double: () => `${a.nom} : ${euros(a.montant)} prélevés deux fois autour du ${jour(a.date)}. Normal si tu as payé deux fois ; sinon, ouvre l’opération en trop pour la supprimer.`,
    inhabituel: () => `${a.nom} : ${euros(a.montant)} le ${jour(a.date)}.`,
    ancien: () => `Il date du ${jour(a.date)}. À refaire dans Comptes.`,
    panne: () => `Dernière lecture réussie le ${jour(a.date)}. Synchronise ou reconnecte la banque : d’ici là, tes chiffres sont incomplets.`,
    change: () => `Le taux ${a.devise} n’est pas encore reçu : ce compte n’entre dans aucun total. L’app réessaie toute seule.`,
    source: () => ({format: `L’app n’arrive plus à lire cette source : elle a sans doute changé. Tes soldes ne bougent pas en attendant une mise à jour de l’app.`,
      acces: 'Reconnecte cette banque dans Comptes. D’ici là, tes chiffres sont incomplets.',
      douteux: 'Un montant lu était peu crédible : il n’a pas été enregistré. Relance la lecture dans Comptes pour le vérifier.'}[a.genre]
      || `${a.date ? `Dernière lecture réussie le ${jour(a.date)}. ` : ''}Tes derniers soldes sont gardés.`),
    session: () => `À refaire avant le ${jour(a.date)} dans Comptes.`}[a.type]();
}
// Prêts : ce qu'il reste à rembourser, avec le détail donné par la banque.
function prets() {
  const l = E.comptes.filter(c => c.type === 'pret' && c.solde !== 0); if (!l.length) return null;
  return carte(l.length > 1 ? 'Tes prêts' : 'Ton prêt', l.map(c => { const d = c.details || {}, r = -(c.solde || 0), fait = d.initial && c.solde !== null ? Math.max(0, 1 - r / d.initial) : null;
    if (c.solde === null) return el('p', {}, `${c.titre} : la banque n'a pas donné le capital restant. Saisis-le dans Comptes.`);
    return el('div', {style: 'margin-bottom:14px'}, el('.outils.entre', {style: 'margin:0 0 6px'}, el('strong', {}, c.titre), el('span.m', {}, euros(r, 0) + ' restants')),
      fait !== null && [el('.rail', {}, el('i', {style: `width:${100 * fait}%;background:var(--s3)`})), el('p.doux', {style: 'margin-top:6px'}, `${pct(fait, 0, false)} remboursé sur ${euros(d.initial, 0)}`)],
      el('dl.detail', {}, [d.mensualite && ['Prochaine échéance' + (d.prochaine ? ', ' + court(d.prochaine) : ''), euros(d.mensualite)], d.taux !== undefined && ['Taux', nf(d.taux, {maximumFractionDigits: 2}) + ' %'], d.fin && ['Fin du prêt', jour(d.fin, {month: 'long', year: 'numeric'})]].filter(Boolean).map(([a, b]) => el('div', {}, el('dt', {}, a), el('dd', {}, b))))); }),
    !E.invite && el('a.vers', {href: '#outils/pret'}, 'Rembourser plus vite ou placer ?'));
}
// Prochaines étapes : chaque conseil dit d'où vient son chiffre.
const CONSEILS = {
  trier: c => [`${pct(c.part, 0, false)} de tes dépenses ne sont pas classées`, `${c.n} marchands ou virements à reconnaître. Tant que c’est le cas, les moyennes et le graphe de flux restent approximatifs.`, 'Trier maintenant', '#trier'],
  matelas: c => [`Ton épargne couvre ${nf(c.mois, {maximumFractionDigits: 1})} mois de dépenses`, `Un repère courant est de 3 mois avant d’investir. Il manque environ ${euros(c.manque, 0)}, d’après tes livrets et tes dépenses moyennes.`, 'Calculer mon matelas', '#outils/securite'],
  dort: c => [`${euros(c.montant, 0)} dorment sur tes comptes courants`, `C’est ce qui dépasse un mois et demi de dépenses. Sur un Livret A à ${nf(c.taux * 100, {maximumFractionDigits: 2})} %, cela rapporterait environ ${euros(c.gain, 0)} par an.`, 'Comparer les livrets', '#outils/livrets'],
  frais: c => [`Tes banques t’ont pris ${euros(c.an, 0)} de frais en un an`, 'Une partie s’évite souvent.', 'Voir lesquels', '#budget/reguliers'],
  abos: c => [`Tes abonnements coûtent ${euros(c.an, 0)} par an`, `${c.n} paiement(s) régulier(s) classé(s) en abonnement.`, 'Les voir', '#budget/reguliers']};
const vide = () => [el('h1', {}, 'Commence par ajouter un compte'), carte(null, el('p', {}, 'Connecte une banque pour récupérer tes opérations, ou importe un fichier CSV. La bourse, les actus et les outils marchent déjà sans compte.'),
  el('button.go', {onclick: () => { location.hash = 'comptes'; }}, 'Ajouter un compte'))];

// ---------- Briques communes ----------
// Une couleur par famille de dépenses, la même que dans le graphe de flux.
const FAMILLE = {Logement: 's1', Courses: 's1', Transports: 's1', 'Santé': 's1', 'Télécom': 's1', 'Prêt': 's1', 'Frais et impôts': 's1', Restaurants: 's2', 'Jeux et loisirs': 's2', Abonnements: 's2', Achats: 's2', 'Épargne': 's3', Revenus: 's3'};
const DESSINS = {Logement: 'M4 11 12 4l8 7v9H4z', Courses: 'M4 5h2l2 10h9l2-7H7M9 19h.01M16 19h.01', Transports: 'M6 5h12v11H6zM6 11h12M8 19v-3M16 19v-3', 'Santé': 'M12 6v12M6 12h12', 'Télécom': 'M8 4h8v16H8zM11 17h2', 'Prêt': 'M4 10l8-5 8 5M6 10v8M12 10v8M18 10v8M4 19h16',
  'Frais et impôts': 'M6 4h12v16l-3-2-3 2-3-2-3 2zM9 9h6M9 13h6', Restaurants: 'M7 4v7M5 4v4a2 2 0 0 0 4 0V4M7 11v9M16 4c-2 2-2 6 0 8v8', 'Jeux et loisirs': 'M7 8h10a4 4 0 0 1 3 7l-1 2-3-2H8l-3 2-1-2a4 4 0 0 1 3-7zM8 11v2M7 12h2M15 12h.01', Abonnements: 'M19 12a7 7 0 1 1-2-5M19 4v4h-4',
  Achats: 'M5 8h14l-1 12H6zM9 10V7a3 3 0 0 1 6 0v3', 'Épargne': 'M12 4v12M7 11l5 5 5-5M5 20h14', Revenus: 'M12 20V8M7 13l5-5 5 5M5 4h14', Retraits: 'M4 7h16v10H4zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4', 'Virement interne': 'M5 9h13l-3-3M19 15H6l3 3', Autres: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 18h.01'};
const icone = cat => { const i = el('i.ico', {'aria-hidden': 'true', style: `--c:var(--${FAMILLE[cat] || 'gris'})`}); i.append(s('svg', {viewBox: '0 0 24 24'}, s('path', {d: DESSINS[cat] || DESSINS.Autres}))); return i; };
const SIGLE = {BoursoBank: 'B', Fortuneo: 'F', 'Société Générale': 'SG'};
const plusMoins = v => (v > 0 ? '+' : '') + euros(v);
const ROLE = {Plan: 'Quoi faire de ton argent, dans quel ordre', Patrimoine: 'Combien tu as, où, et vers quoi tu vas', 'Opérations': 'Tout ce qui entre et sort, jour par jour', Budget: 'Ce que tu as dépensé, et ce qui change', Flux: 'D’où vient ton argent et où il part', Comptes: 'Tes banques, tes soldes et ce que tu partages', Bourse: 'Tes titres et les marchés', 'Actualités': 'L’essentiel de l’économie, sans publicité', Outils: 'Des calculateurs pour décider avec des chiffres'};
const tete = (titre, ...droite) => el('.tete', {}, el('div.titre', {}, el('h1', {}, titre), el('p', {}, ROLE[titre] || maj(jour(E.aujourdhui, {weekday: 'long', day: 'numeric', month: 'long'})))), ...droite);
const couleurDe = cat => `var(--${FAMILLE[cat] || 'gris'})`;
// Pastille d'écart : flèche + couleur, pour lire la tendance sans lire la phrase.
const ecartPuce = (v, h) => { if (h === null || h === undefined) return null; const d = v - h; if (Math.abs(d) < Math.max(500, h * .05)) return el('span.puce', {title: 'Comme d’habitude à la même date'}, '= habituel');
  return el('span', {className: 'puce ' + (d > 0 ? 'haut' : 'bas'), title: `${euros(Math.abs(d), 0)} de ${d > 0 ? 'plus' : 'moins'} que d’habitude à la même date`}, `${d > 0 ? '↑ +' : '↓ −'}${euros(Math.abs(d), 0)}`); };
const legendeFamilles = () => el('.legende', {}, [['s1', 'Essentiel'], ['s2', 'Plaisirs'], ['gris', 'Autre']].map(([c, n]) => el('span', {}, el('i.pastille', {style: `background:var(--${c})`}), n)));
const hashOps = (cats, periode) => '#operations' + (cats || periode ? '/' + encodeURIComponent(cats) : '') + (periode ? '/' + periode : '');
const versOps = (cat, texte = '', periode = '') => { rechercheOp = texte; sensOp = ''; const h = hashOps(cat, periode); if (location.hash === h) dessiner(); else location.hash = h; };
const jourRelatif = d => { const n = Math.round((temps(E.aujourdhui) - temps(d)) / 864e5); return n === 0 ? 'Aujourd’hui' : n === 1 ? 'Hier' : maj(jour(d, {weekday: 'long', day: 'numeric', month: 'long', ...(d.slice(0, 4) !== E.aujourdhui.slice(0, 4) && {year: 'numeric'})})); };
const maj = t => t[0].toUpperCase() + t.slice(1);
// Une ligne cliquable : icône, nom, précision, montant.
const rang = (cat, nom, detail, droite, clic, suite) => el(clic ? 'button.rang' : 'div.rang', clic ? {type: 'button', onclick: clic} : {}, icone(cat), el('span.quoi', {}, el('span.nom', {}, nom), detail && el('small', {}, detail), suite), el('span.m', {}, droite));
// Un mois déjà lu s'affiche tout de suite ; la version fraîche le remplace si elle diffère.
const allerMois = m => { mois = m; const vu = memoire.get(urlEtat(m))?.d; if (vu) { E = vu; dessiner(); }
  lireNeuf(urlEtat(m)).then(e => { if (mois !== m) return; memoire.set(urlEtat(m), {t: Date.now(), d: e}); if (!vu || JSON.stringify(vu) !== JSON.stringify(e)) { E = e; dessiner(); } else E = e; preparer(); }).catch(e => dire(panne(e))); };
function choixMois() {
  const l = E.tous_mois, i = l.indexOf(E.mois), pas = (j, t, nom) => el('button.fleche', {type: 'button', ariaLabel: nom, title: nom, disabled: !l[j], onclick: () => allerMois(l[j])}, t);
  return el('.pas-mois', {}, pas(i + 1, '‹', 'Mois précédent'), el('select', {ariaLabel: 'Mois affiché', onchange: ev => allerMois(ev.target.value)}, l.map(m => el('option', {value: m, selected: m === E.mois}, nomMois(m)))), pas(i - 1, '›', 'Mois suivant'));
}
const ecartHabitude = (v, h, court) => { const d = v - h; return Math.abs(d) < Math.max(500, h * .05) ? 'comme d’habitude' : `${euros(Math.abs(d), 0)} de ${d > 0 ? 'plus' : 'moins'}${court ? '' : ' que d’habitude'}`; };

// ---------- Accueil ----------
function aFaire() {
  const l = [...E.alertes.filter(a => a.niveau !== 'info').map(a => [a.titre, detailAlerte(a), ['session', 'panne', 'source'].includes(a.type) ? '#comptes/connexions' : a.type === 'hausse' ? '#budget/reguliers' : '#budget', 'Voir', a.niveau === 'grave']),
    ...E.conseils.filter(c => !E.plan || !['matelas', 'dort'].includes(c.type)).map(c => { const [t, d, a, h] = CONSEILS[c.type](c); return [t, d, h, a]; }), ...E.alertes.filter(a => a.niveau === 'info').map(a => [a.titre, detailAlerte(a), a.type === 'ancien' ? '#comptes' : '#operations', 'Voir'])];
  const li = ([t, d, h, a, grave]) => el('li', {}, el('strong', {className: grave ? 'moins' : ''}, t), el('p', {}, d), el('a.vers', {href: h}, a)), ul = el('ul.conseils', {}, l.slice(0, 2).map(li)), reste = l.slice(2);
  return l.length ? carte('À regarder', ul, reste.length ? el('button.lien', {type: 'button', onclick: ev => { ul.append(...reste.map(li)); ev.currentTarget.remove(); }}, `Voir ${reste.length} de plus`) : null) : null;
}
let persoOuvert = false;
PAGES.accueil = () => {
  if (!E.comptes.length) return vide();
  const v = E.vie, p = E.patrimoine, h = E.historique, inconnus = E.comptes.filter(c => c.solde === null).length;
  const parts = [['courant', 'Comptes courants', 'var(--s1)'], ['epargne', 'Épargne', 'var(--s3)'], ['placement', 'Placements', 'var(--s2)'], ['bien', 'Biens', 'var(--s4)']].filter(([k]) => p[k] > 0);
  const avoirs = parts.reduce((a, [k]) => a + p[k], 0), mois1 = h.filter(x => x[0] <= reculer(28)).at(-1) || (h.length > 1 ? h[0] : null), ecart = mois1 && p.total - mois1[1];
  const patrimoine = carte(null, el('.entete', {}, el('h2.sur', {}, 'Patrimoine net'), el('a.vers', {href: '#patrimoine'}, 'Détail')), el('.moyen.fort', {}, euros(p.total, 0)),
    el('p.sous', {}, mois1 ? [el('span', {className: 'var ' + (ecart < 0 ? 'moins' : 'plus')}, (ecart >= 0 ? '+' : '−') + euros(Math.abs(ecart), 0)), ` depuis le ${jour(mois1[0])}`] : 'Dettes déduites', inconnus ? ` · ${inconnus} compte(s) sans solde connu` : ''),
    el('.part', {role: 'img', ariaLabel: 'Répartition de tes avoirs'}, parts.map(([k, n, c]) => el('i', {style: `flex:${p[k]};background:${c}`, title: `${n} : ${pct(p[k] / avoirs, 0, false)}`}))),
    el('.parts', {}, [...parts.map(([k, n, c]) => [n, p[k], c]), p.pret ? ['Reste à rembourser', p.pret, 'var(--gris)'] : null].filter(Boolean).map(([n, x, c]) => el('a', {href: '#patrimoine'}, el('i.pastille', {style: 'background:' + c}), el('span', {}, n), el('b', {}, euros(x, 0))))));
  const fin = v.reste - v.rythme * v.jours, etat = fin < 0 ? ['mauvais', '!', 'À ce rythme, ça ne passe pas'] : v.rythme > .8 * v.par_jour ? ['moyen', '~', 'Ça passe, mais juste'] : ['bon', '✓', 'Tu es large'];
  // La carte principale répond à une seule question : combien je peux dépenser ? Le calcul se déplie.
  const reste = v.possible ? carte(null, el('.entete', {}, el('h2.sur', {}, 'Reste à vivre'), el('span', {className: 'verdict ' + etat[0]}, el('i', {'aria-hidden': 'true'}, etat[1]), etat[2])), el('.heros', {}, el('div', {}, el('.geant', {className: 'geant' + (v.reste < 0 ? ' moins' : '')}, euros(v.reste, 0)),
    el('p.sous', {}, `jusqu’au ${jour(v.horizon)}${v.rentree ? ', prochaine rentrée' : ''}`)), el('div', {}, el('.moyen', {}, euros(Math.max(0, v.par_jour), 0)), el('p.sous', {}, `par jour, contre ${euros(v.rythme, 0)} d’habitude`))),
    v.reste < 0 ? el('p', {}, 'Les paiements prévus dépassent ce que tu as.') : null,
    E.courbe && courbes({nom: 'Solde des comptes courants', zero: true, hauteur: 190, format: x => euros(x, 0), series: [{nom: 'Solde de tes comptes courants', couleur: 'var(--s1)', pts: E.courbe.passe.map(x => [temps(x[0]), x[1]])}, {nom: `Estimation : ${euros(fin, 0)} le ${jour(v.horizon)}`, couleur: 'var(--s2)', tirets: true, pts: E.courbe.futur.map(x => [temps(x[0]), x[1]])}]}),
    !E.invite && el('a.vers', {href: '#outils/achat'}, 'Tester un achat'), el('details.calcul', {}, el('summary', {}, 'Comment c’est calculé'), el('dl.detail', {}, [['Sur tes comptes courants', euros(v.solde, 0)], ...v.a_venir.map(r => [`${r.nom}, vers le ${jour(r.prochain)}`, '− ' + euros(-r.montant, 0)]), ['Reste à vivre', euros(v.reste, 0)]].map(([a, b]) => el('div', {}, el('dt', {}, a), el('dd', {}, b)))), el('p.doux', {}, 'La courbe suit tes semaines habituelles, sans gros achat ni rentrée imprévue. ', el('a', {href: '#budget/reguliers'}, 'À venir'), ' compte aussi ceux-là, en moyenne sur 6 mois : les deux estimations peuvent donc différer un peu.'))) : carte('Il manque ton solde', el('p', {}, 'Indique-le dans Comptes pour calculer ton reste à vivre.'));
  const max = Math.max(1, ...E.depenses.map(c => c.total));
  const depenses = carte(null, el('.entete', {}, el('h2', {}, 'Dépensé en ' + jour(E.mois + '-01', {month: 'long'})), el('a.vers', {href: '#budget'}, 'Budget')),
    el('.moyen', {}, euros(E.total, 0), ' ', ecartPuce(E.total, E.habitude)), el('p.sous', {style: 'margin-bottom:8px'}, E.habitude ? 'par rapport à d’habitude' + (E.en_cours ? ', à la même date' : '') : ''), rythmeMois(170),
    el('.deux-col', {}, E.depenses.slice(0, 4).map(c => el('button.barre', {onclick: () => versOps(c.nom, '', E.mois)}, icone(c.nom), el('span.nom', {}, c.nom), el('span.m', {}, euros(c.total, 0)), el('.rail', {}, el('i', {style: `width:${100 * c.total / max}%;background:${couleurDe(c.nom)}`}))))));
  const ops = carte(null, el('.entete', {}, el('h2', {}, 'Dernières opérations'), el('a.vers', {href: '#operations'}, 'Tout voir')),
    E.operations.length ? E.operations.slice(0, 5).map(o => rang(o.cat, o.nom, `${jourRelatif(o.date)} · ${o.compte}`, el('span', {className: o.montant > 0 ? 'plus' : ''}, plusMoins(o.montant)), () => versOps('', o.nom))) : el('p.doux', {}, 'Aucune opération ce mois-ci.'));
  // Blocs au choix : [nom, colonne (0 large, 1 étroite), affiché d'office, contenu]. Le reste à vivre est toujours là.
  const BLOCS = {depenses: ['Dépenses du mois', 0, true, () => depenses], plan: ['Prochaine étape', 1, true, () => { const x = lirePlan(); return x && el('a.carte-plan', {href: '#plan'}, el('small', {}, x.i < 0 ? 'Ton plan' : `Ta prochaine étape · ${x.l.filter(e => e.ok).length} sur ${x.l.length} franchies`), el('strong', {}, x.i < 0 ? 'Tout est en place, continue comme ça' : x.ici.titre), el('span.vers', {}, 'Voir mon plan')); }], ops: ['Dernières opérations', 0, true, () => ops], patrimoine: ['Patrimoine', 1, true, () => patrimoine], conseils: ['À regarder', 1, true, aFaire],
    echeances: ['Prochains paiements', 1, false, () => carte(null, el('.entete', {}, el('h2', {}, 'Prochains paiements'), el('a.vers', {href: '#budget/reguliers'}, 'Tous')), v.a_venir.length ? v.a_venir.slice(0, 5).map(r => rang(r.cat || E.regulieres.find(x => x.nom === r.nom)?.cat, r.nom, 'vers le ' + jour(r.prochain), euros(-r.montant), () => versOps('', r.nom))) : el('p.doux', {}, 'Rien de prévu d’ici là.'))],
    limites: ['Mes limites', 1, false, () => { const zone = el('div'), l = Object.keys(E.budgets), lister = o => zone.replaceChildren(...Object.keys(E.budgets).map(n => ligneBudget(n, o === n, lister))); lister(); return carte(null, el('.entete', {}, el('h2', {}, 'Mes limites'), el('a.vers', {href: '#budget'}, 'Budget')), l.length ? zone : el('p.doux', {}, 'Fixe une limite dans Budget pour la suivre ici.')); }],
    evolution: ['Courbe du patrimoine', 0, false, () => courbePatrimoine()], pret: ['Mon prêt', 1, false, () => prets()],
    objectifs: ['Objectifs', 1, false, () => carte(null, el('.entete', {}, el('h2', {}, 'Objectifs'), el('a.vers', {href: '#budget/objectifs'}, 'Gérer')), E.objectifs.length ? E.objectifs.map(o => el('div', {style: 'margin-bottom:14px'}, el('.outils.entre', {style: 'margin:0 0 4px'}, el('strong', {}, o.nom), el('span.doux', {}, `${euros(o.deja, 0)} sur ${euros(o.cible, 0)}`)), el('.rail', {}, el('i', {style: `width:${Math.min(100, 100 * o.deja / o.cible)}%;background:var(--s3)`})))) : el('p.doux', {}, 'Aucun objectif pour l’instant.'))],
    marches: ['Marchés', 2, false, () => el('div', {}, el('.entete', {}, el('h2', {}, 'Marchés'), el('a.vers', {href: '#bourse'}, 'Bourse')), bandeauMarches())],
    actus: ['Actus pour toi', 0, false, () => carte(null, el('.entete', {}, el('h2', {}, 'Actus pour toi'), el('a.vers', {href: '#actus'}, 'Toutes')), mesSujets().length ? plusTard(lire(urlSujets(mesSujets())), l => articles(l.slice(0, 4)), 220) : el('p.doux', {}, 'Choisis tes sujets dans Actus.'))]};
  if (E.invite) for (const k of ['plan', 'conseils', 'limites', 'evolution', 'objectifs', 'marches', 'actus']) delete BLOCS[k]; // rien à y montrer
  const defaut = Object.keys(BLOCS).filter(k => BLOCS[k][2]), choisis = new Set((garde('accueil') || defaut).filter(k => BLOCS[k]));
  const corps = el('div'), voir = () => { const col = n => Object.keys(BLOCS).filter(k => choisis.has(k) && BLOCS[k][1] === n).map(k => BLOCS[k][3]()).filter(Boolean), droite = col(1);
    corps.replaceChildren(...col(2), el(droite.length ? '.principal' : 'div', {}, el('div', {}, reste, ...col(0)), droite.length ? el('div', {}, ...droite) : '')); };
  const puces = el('.puces-f', {role: 'group', ariaLabel: 'Blocs de l’accueil'}), majPuces = () => puces.replaceChildren(...Object.entries(BLOCS).map(([k, [nom]]) => el('button.puce-f', {type: 'button', 'aria-pressed': choisis.has(k), onclick: () => { choisis.has(k) ? choisis.delete(k) : choisis.add(k); garde('accueil', [...choisis]); majPuces(); voir(); }}, (choisis.has(k) ? '✓ ' : '+ ') + nom)),
    el('button.lien', {type: 'button', onclick: () => { choisis.clear(); defaut.forEach(k => choisis.add(k)); garde('accueil', defaut); majPuces(); voir(); }}, 'Remettre par défaut'));
  const reglages = el('section', {hidden: !persoOuvert}, el('h2', {}, 'Compose ton accueil'), el('p.doux', {}, 'Clique pour afficher ou cacher un bloc. Ton choix est gardé.'), puces);
  majPuces(); voir();
  return [tete('Accueil', E.en_cours ? null : el('span.puce', {}, nomMois(E.mois)), el('button.sec', {type: 'button', 'aria-expanded': persoOuvert, onclick: ev => { persoOuvert = !persoOuvert; reglages.hidden = !persoOuvert; ev.currentTarget.textContent = persoOuvert ? 'Terminé' : 'Personnaliser'; ev.currentTarget.setAttribute('aria-expanded', persoOuvert); }}, persoOuvert ? 'Terminé' : 'Personnaliser')), reglages, corps];
};

// ---------- Flux ----------
PAGES.flux = () => {
  if (!E.comptes.length) return vide();
  const zone = el('div');
  const voir = () => { zone.replaceChildren(plusTard(lire(`/api/flux?mode=${mode}&periode=${periode}&mois=${E.mois}`), F => {
    const taux = F.revenus > 0 ? (F.revenus - F.depenses) / F.revenus : null, max = Math.max(1, ...F.marchands.map(m => m.total));
    return [el('.tuiles', {}, tuile('Revenus', euros(F.revenus, 0)), tuile('Dépenses', euros(F.depenses, 0)), tuile('Revenus moins dépenses', euros(F.revenus - F.depenses, 0), F.revenus < F.depenses ? 'moins' : 'plus', taux > 0 ? `${pct(taux, 0, false)} de tes revenus` : null)),
      carte(null, sankey(F, c => versOps(c, '', periode === 'mois' ? E.mois : periode)),
        el('p.doux', {style: 'margin:10px 0 0'}, `Du ${jour(F.debut)} au ${jour(F.fin, LONG)}, sans les virements entre tes comptes. Clique une catégorie pour voir ses opérations.`),
        E.trier.n && F.groupes.some(g => g.nom === 'À trier') ? el('p', {style: 'margin:10px 0 0'}, el('a.vers', {href: '#trier'}, 'Classer la part « À trier »')) : null),
      el('.duo', {}, carte('Mois par mois', barres(F.mois, ['Revenus', 'Dépenses'], ['var(--s3)', 'var(--s1)'], x => euros(x, 0), m => { periode = 'mois'; allerMois(m); }, 380)),
        carte('Où tu dépenses le plus', F.marchands.length ? F.marchands.map(m => el('button.barre.nu', {onclick: () => versOps('', m.nom, periode === 'mois' ? E.mois : periode)}, el('span.nom', {}, m.nom), el('span.m', {}, euros(m.total, 0)), el('.rail', {}, el('i', {style: `width:${100 * m.total / max}%`})))) : el('p.doux', {}, 'Aucune dépense.')))];
  }, 460)); };
  const m = el('span', {hidden: periode !== 'mois'}, choixMois());
  voir();
  return [tete('Flux', segments([['mois', 'Mois'], ['3', '3 mois'], ['6', '6 mois'], ['12', '12 mois']], periode, k => { periode = k; m.hidden = k !== 'mois'; voir(); }, 'Période'), m), zone];
};
const SENS = {Revenus: ['↓', 's3'], 'Dépenses': ['↑', 's1'], 'Dépensé': ['↑', 's1'], 'Paiements réguliers': ['↻', 's2']};
const tuile = (nom, valeur, classe = '', note) => el('.tuile', {style: `--c:var(--${SENS[nom]?.[1] || (classe === 'moins' ? 'moins' : 'plus')})`}, el('span', {}, el('i.sens', {'aria-hidden': 'true'}, SENS[nom]?.[0] || '='), nom), el('b', {className: classe}, valeur), note && el('small', {}, note));

// ---------- Budget ----------
// Le mois jour par jour face à un mois ordinaire : on voit si l'on va plus vite, et où ça finit.
function rythmeMois(hauteur = 230) {
  const r = E.rythme_mois; if (!r?.jours.some(Boolean) || r.jours.length + (r.habitude ? r.nb : 0) < 3) return null;
  const t = n => temps(`${E.mois}-${String(n).padStart(2, '0')}`), fait = r.jours.length, ici = r.jours.at(-1), suite = r.prevu !== null && fait < r.nb;
  // La fin de mois suit le chemin habituel à partir d'aujourd'hui.
  const estime = suite && r.habitude ? r.habitude.slice(fait - 1, r.nb).map((v, i) => [t(fait + i), ici + v - r.habitude[fait - 1]]) : [];
  return courbes({nom: 'Dépenses cumulées du mois', zero: true, aire: true, hauteur, format: v => euros(v, 0), date: d => jour(new Date(d).toLocaleDateString('sv'), {weekday: 'long', day: 'numeric', month: 'long'}),
    series: [{nom: maj(jour(E.mois + '-01', {month: 'long'})), couleur: 'var(--s1)', epais: 2.5, pts: r.jours.map((v, i) => [t(i + 1), v])}, {nom: 'Suite probable', couleur: 'var(--s1)', tirets: true, pts: estime}, {nom: 'Un mois ordinaire', couleur: 'var(--gris)', pts: (r.habitude || []).slice(0, r.nb).map((v, i) => [t(i + 1), v])}]});
}
function phraseRythme() {
  const r = E.rythme_mois; if (!r?.habitude) return null;
  const nomM = jour(E.mois + '-01', {month: 'long'}), fin = E.en_cours ? r.prevu : r.jours.at(-1), d = fin - r.habitude[r.nb - 1], pareil = Math.abs(d) < Math.max(2000, r.habitude[r.nb - 1] * .05);
  if (fin === null) return null;
  return el('p.phrase', {}, E.en_cours ? `À ce rythme, ${nomM} finirait autour de ` : `${maj(nomM)} a fini à `, el('b', {}, euros(fin, 0)), pareil ? ', comme un mois ordinaire.' : [', soit ', el('b', {className: d > 0 ? 'moins' : 'plus'}, `${euros(Math.abs(d), 0)} de ${d > 0 ? 'plus' : 'moins'}`), ' qu’un mois ordinaire.']);
}
// Les plus gros écarts du mois, dans les deux sens : ce qu'il faut voir en premier.
function marquants() {
  const l = E.depenses.filter(c => c.habitude !== null && Math.abs(c.total - c.habitude) >= Math.max(1000, c.habitude * .15)).sort((a, b) => Math.abs(b.total - b.habitude) - Math.abs(a.total - a.habitude)).slice(0, 3);
  return l.length ? carte('Ce qui change', el('p.doux', {}, 'Par rapport à tes mois précédents, à la même date.'), el('.ecarts', {}, l.map(c => { const d = c.total - c.habitude; return el('button.ecart', {className: 'ecart ' + (d > 0 ? 'haut' : 'bas'), onclick: () => versOps(c.nom, '', E.mois)}, icone(c.nom), el('span', {}, el('b', {}, `${d > 0 ? '+' : '−'}${euros(Math.abs(d), 0)}`), el('small', {}, `${c.nom} : ${euros(c.total, 0)} au lieu de ${euros(c.habitude, 0)}`))); }))) : null;
}
const ongletsDe = (base, l, vue) => el('nav.sous-onglets', {}, l.map(([k, t]) => el('a', {href: `#${base}${k && '/' + k}`, ...(k === vue && {'aria-current': 'page'})}, t)));
let triReguliers = 'date', vueBilan = 'mois';
PAGES.budget = arg => {
  if (!E.comptes.length) return vide();
  const vue = ['reguliers', !E.invite && 'objectifs', 'bilan'].includes(arg) ? arg : '', nav = ongletsDe('budget', [['', 'Ce mois-ci'], ['reguliers', 'À venir'], ['objectifs', 'Objectifs'], ['bilan', 'Bilan']].filter(x => !E.invite || x[0] !== 'objectifs'), vue);
  if (vue === 'objectifs') return [tete('Budget'), nav, el('.etroit', {}, objectifs())];
  if (vue === 'bilan') { const m = el('span', {hidden: vueBilan !== 'mois'}, choixMois()), z = el('div'), voir = () => { m.hidden = vueBilan !== 'mois'; z.replaceChildren(...[vueBilan === 'mois' ? bilanMois() : bilanAnnee()].flat().filter(Boolean)); }; voir();
    return [tete('Budget', m, segments([['mois', 'Mois'], ['annee', 'Année']], vueBilan, k => { vueBilan = k; voir(); }, 'Bilan')), nav, z]; }
  if (vue === 'reguliers') {
    const sorties = E.regulieres.filter(r => r.montant < 0), rentrees = E.regulieres.filter(r => r.montant > 0), mensuel = -sorties.reduce((a, r) => a + r.montant / r.pas, 0), zone = el('div');
    const lignes = l => [...l].sort((a, b) => triReguliers === 'date' ? a.prochain.localeCompare(b.prochain) : Math.abs(b.montant) - Math.abs(a.montant)).map(r => rang(r.cat, r.nom, `vers le ${jour(r.prochain)} · ${r.pas === 12 ? 'une fois par an' : (r.pas > 1 ? `tous les ${r.pas} mois · ` : '') + euros(Math.abs(r.montant) * 12 / r.pas, 0) + ' par an'}`, euros(Math.abs(r.montant)), () => versOps('', r.nom)));
    const voir = () => zone.replaceChildren(...(sorties.length ? lignes(sorties) : [el('p.doux', {}, 'Il faut 3 mois d’opérations pour les repérer, et deux ans pour un paiement annuel.')])); voir();
    return [tete('Budget'), nav, troisMois(), el('.principal', {}, el('div', {}, carte(null, el('.entete', {}, el('h2', {}, 'Ce qui part tout seul'), segments([['date', 'Par date'], ['montant', 'Par montant']], triReguliers, k => { triReguliers = k; voir(); }, 'Ordre')), zone)),
      el('div', {}, carte(null, el('h2.sur', {}, 'Total par mois'), el('.geant', {}, euros(mensuel, 0)), el('p.sous', {}, `soit ${euros(mensuel * 12, 0)} par an`)), fraisBanque(), !E.invite && arreter(sorties), rentrees.length ? carte('Ce qui arrive tout seul', lignes(rentrees)) : null))];
  }
  const zone = el('div'), lister = ouvert => { const limites = Object.keys(E.budgets), autres = E.depenses.filter(c => !E.budgets[c.nom]).concat(ouvert && !E.budgets[ouvert] && !E.depenses.some(c => c.nom === ouvert) ? [{nom: ouvert, total: 0}] : []), sans = E.categories.filter(c => !['Revenus', 'Virement interne', 'Épargne', 'Autres'].includes(c) && !E.budgets[c] && !E.depenses.some(x => x.nom === c)), max = Math.max(1, ...autres.map(c => c.total));
    zone.replaceChildren(...[limites.length ? carte(null, el('.entete', {}, el('h2', {}, 'Tes limites'), E.en_cours ? el('span.doux', {}, 'le trait marque où en est le mois') : ''), limites.map(n => ligneBudget(n, ouvert === n, lister))) : null,
      carte(null, el('.entete', {}, el('h2', {}, limites.length ? 'Le reste de tes dépenses' : 'Tes dépenses'), legendeFamilles()), E.en_cours && !E.invite && autres.length ? el('p.doux', {}, 'Clique sur une catégorie pour lui fixer une limite.') : null, autres.length ? autres.map(c => ligneBudget(c.nom, ouvert === c.nom, lister, max)) : el('p.doux', {}, 'Aucune autre dépense ce mois-ci.'), E.en_cours && !E.invite && sans.length ? el('select.autre-cat', {ariaLabel: 'Fixer une limite sur une autre catégorie', onchange: ev => lister(ev.target.value)}, el('option', {value: ''}, '+ Limite sur une autre catégorie'), sans.map(c => el('option', {}, c))) : null)].filter(Boolean)); };
  lister();
  return [tete('Budget', choixMois()), nav,
    el('.tuiles', {}, tuile('Dépensé', euros(E.total, 0), '', E.habitude ? [ecartPuce(E.total, E.habitude), ' sur l’habitude'] : ''), tuile('Revenus', euros(E.revenus, 0)), tuile('Solde du mois', euros(E.revenus - E.total, 0), E.revenus < E.total ? 'moins' : 'plus', 'revenus moins dépenses')), rythmeMois() && carte(null, phraseRythme() || el('h2', {}, 'Jour après jour'), rythmeMois()),
    el('.principal', {}, zone, el('div', {}, marquants(), E.trier.n && E.trier.part > .02 ? el('a.rappel', {href: '#trier'}, el('span', {}, `${E.trier.n} marchand(s) à classer`), el('b', {}, 'Trier')) : null))];
};
// Limite d'une catégorie, réglée au curseur : l'effet se lit pendant qu'on le bouge, l'enregistrement se fait quand on le lâche.
function reglage(cat, total, moyenne, apres, repereNom = 'ta moyenne par mois') {
  const avant = E.budgets[cat] || 0, max = Math.max(10000, Math.ceil(Math.max(avant * 1.6, moyenne * 2, total * 1.3) / 5000) * 5000), pas = max > 100000 ? 2500 : max > 30000 ? 1000 : 500;
  const [a, m] = E.aujourdhui.split('-').map(Number), restants = new Date(a, m, 0).getDate() - +E.aujourdhui.slice(8) + 1;
  const texte = el('p', {role: 'status'}), jauge = el('i'), repere = moyenne > 0 && moyenne < max && el('u', {title: maj(repereNom), style: `left:${100 * moyenne / max}%`});
  const dire0 = v => { const trop = total > v; jauge.style.width = v ? Math.min(100, 100 * total / v) + '%' : '0'; jauge.className = v && trop ? 'trop' : '';
    texte.replaceChildren(...(v ? [el('b', {}, euros(v, 0)), ' par mois · ', el('span', {className: trop ? 'moins' : 'plus'}, trop ? `dépassé de ${euros(total - v, 0)}` : `il reste ${euros(v - total, 0)}, soit ${euros((v - total) / restants, 0)} par jour`)] : ['Pas de limite. Fais glisser pour en fixer une.'])); };
  const c = el('input', {type: 'range', min: 0, max, step: pas, value: avant, ariaLabel: `Limite mensuelle pour ${cat}`, oninput: () => dire0(+c.value), onchange: async () => {
    const v = +c.value; try { await envoyer('budget', {categorie: cat, montant: v ? String(v / 100) : ''}); await charger(true); apres?.(); dire(v ? `Limite de ${cat} : ${euros(v, 0)} par mois.` : `Limite de ${cat} retirée.`, 'Annuler', async () => { try { await envoyer('budget', {categorie: cat, montant: avant ? String(avant / 100) : ''}); await charger(); } catch (e) { dire(panne(e)); } }); } catch (e) { dire(panne(e)); } }});
  dire0(avant);
  return el('.reglage', {}, el('.rail', {}, jauge), texte, el('.curseur-b', {}, c, repere), repere && el('small.doux', {}, `Le trait : ${repereNom}, ${euros(moyenne, 0)}.`));
}
// Une catégorie du mois. Avec une limite, la barre se remplit jusqu'à elle ; sinon elle compare les catégories entre elles.
function ligneBudget(n, ouvert, relister, max) {
  const b = E.budgets[n], d = E.depenses.find(c => c.nom === n), v = d?.total || 0, trop = b && v > b, jours = E.rythme_mois, reste = E.en_cours && b && !trop ? (b - v) / (jours.nb - jours.jours.length + 1) : null, plus = el('.deplie', {hidden: !ouvert});
  const remplir = () => plus.replaceChildren(...[E.en_cours && !E.invite ? reglage(n, v, d?.habitude || 0, () => relister(n), 'ce que tu as d’habitude dépensé à cette date') : null, el('button.vers', {onclick: () => versOps(n, '', E.mois)}, 'Voir les opérations')].filter(Boolean));
  if (ouvert) remplir();
  return el('div', {}, el('button.barre', {'aria-expanded': !!ouvert, title: 'Limite et opérations', onclick: ev => { plus.hidden = !plus.hidden; ev.currentTarget.setAttribute('aria-expanded', !plus.hidden); if (!plus.hidden) remplir(); }}, icone(n),
    el('span.nom', {}, n, b ? el('small', {className: trop ? 'moins' : ''}, trop ? `dépassé de ${euros(v - b, 0)}` : `il reste ${euros(b - v, 0)}${reste !== null ? `, ${euros(reste, 0)} par jour` : ''}`) : el('small', {}, pct(v / Math.max(1, E.total), 0, false))), el('span.m', {}, !b && d && d.habitude !== null && Math.abs(v - d.habitude) >= Math.max(500, d.habitude * .05) ? ecartPuce(v, d.habitude) : null, el('span.val-m', {}, euros(v, 0)), b ? el('small', {}, 'sur ' + euros(b, 0)) : null),
    el('.rail', {}, el('i', {style: `width:${trop ? 100 * b / v : Math.min(100, 100 * v / (b || max))}%;background:${couleurDe(n)}`}), trop ? el('i.trop', {style: `left:calc(${100 * b / v}% + 2px);right:0`}) : null, b && E.en_cours && !trop ? el('u', {style: `left:${100 * jours.jours.length / jours.nb}%`}) : null)), plus);
}
function objectifs() {
  const liste = E.objectifs.map(o => el('div', {style: 'margin-bottom:16px'}, el('.outils.entre', {style: 'margin:0 0 4px'}, el('div', {}, el('strong', {}, o.nom), el('span.doux', {}, ` · ${euros(o.deja, 0)} sur ${euros(o.cible, 0)}, pour le ${jour(o.echeance, LONG)}`)),
      el('button.lien', {onclick: agir(async () => { if (confirm(`Supprimer l'objectif « ${o.nom} » ?`)) { await envoyer('objectif-supprimer', {id: o.id}); await charger(); } })}, 'Supprimer')),
    el('.rail', {}, el('i', {style: `width:${Math.min(100, 100 * o.deja / o.cible)}%;background:var(--s3)`})), el('p.doux', {style: 'margin-top:6px'}, o.reste ? `Il faut ${euros(o.par_mois, 0)} par mois pendant ${o.mois} mois.${E.essentiel && o.par_mois > E.essentiel.revenus - E.essentiel.depenses ? ' C’est plus que ce que tu mets de côté en ce moment : repousse la date ou baisse le montant.' : ''}` : 'Objectif atteint.')));
  const form = el('section', {}, el('form.outils', {style: 'margin:0', onsubmit: agir(async ev => { const f = ev.target.elements; await envoyer('objectif', {nom: f.nom.value, cible: f.cible.value, deja: f.deja.value, echeance: f.echeance.value}); await charger(); })},
      champ('nom', {required: true, placeholder: 'ex. Permis'}, 'Nouvel objectif'), champ('cible', {required: true, inputMode: 'decimal', placeholder: 'ex. 1500'}, 'Montant visé'), champ('deja', {inputMode: 'decimal', placeholder: 'ex. 200'}, 'Déjà épargné'), champ('echeance', {type: 'date', required: true}, 'Pour le'), el('button.go', {}, 'Ajouter')));
  return liste.length ? [carte('Tes objectifs', liste), replier('Nouvel objectif', 'Un montant à atteindre avant une date', form)] : [carte('Fixe ton premier objectif', el('p.doux', {}, 'Un permis, un voyage, un matelas de sécurité : donne un montant et une date, l’app calcule combien mettre de côté chaque mois.')), form];
}
// Classe un marchand partout, avec retour en arrière possible.
async function classer(cle, categorie, nom = cle) {
  const r = await envoyer('classer', {cle, categorie}); await charger();
  dire(`« ${nom} » : ${categorie}`, 'Annuler', async () => { try { await envoyer('classer', {cle, categorie: r.avant}); await charger(); } catch (e) { dire(panne(e)); } });
}
const rubriques = choisi => E.categories.map(c => el('option', {selected: c === choisi}, c));

// ---------- Trier : une dépense à la fois, les plus grosses d'abord ----------
const passes = new Set(); let suggestions = {};
PAGES.trier = () => {
  const l = E.trier.marchands.filter(m => !passes.has(m.cle)), m = l[0], retour = el('p', {}, el('a.vers.retour', {href: '#operations'}, 'Opérations'));
  if (!m) return [retour, el('h1', {}, passes.size ? 'Le reste est mis de côté' : 'Tout est trié'), carte(null, el('p', {}, passes.size ? `Tu as passé ${passes.size} marchand(s).` : 'Tes dépenses des 12 derniers mois sont toutes classées.'),
    passes.size ? el('button.go', {onclick: () => { passes.clear(); dessiner(); }}, 'Les revoir') : el('a.go', {href: '#flux'}, 'Voir le graphe de flux'))];
  const choisir = c => agir(() => classer(m.cle, c, m.nom)), idee = suggestions[m.cle];
  const suite = l.filter(x => suggestions[x.cle]);
  return [retour, el('h1', {}, 'À quoi correspond cette dépense ?'), el('.principal', {}, el('div', {}, carte(null,
      el('.outils.entre', {}, el('div', {}, el('strong.marchand', {}, m.nom), el('div.doux', {}, `${m.n} opération(s) en 12 mois`)), el('b.marchand.m', {}, euros(m.total, 0))),
      el('.exemples', {}, m.exemples.map(([d, t, v]) => el('div', {}, el('span', {}, jour(d, LONG)), el('b.m', {}, euros(v)), el('small', {}, t)))),
      el('h3', {}, 'Choisis une catégorie'),
      idee ? el('p', {style: 'margin-top:14px'}, el('button.go', {onclick: choisir(idee)}, `${idee} (proposé par Claude)`)) : null,
      el('.cases', {}, E.categories.filter(c => !['Autres', 'Revenus'].includes(c)).map(c => el('button.case', {onclick: choisir(c)}, icone(c), c))),
      el('.outils.entre', {style: 'margin:14px 0 0'}, el('span.doux', {}, 'Le choix vaut pour ce marchand, passé et à venir.'), el('button.lien', {onclick: () => { passes.add(m.cle); dessiner(); }}, 'Passer')))),
    el('div', {}, carte('Avancement', el('.rail', {}, el('i', {style: `width:${100 * (1 - E.trier.part)}%;background:var(--s3)`})), el('p.doux', {style: 'margin-top:8px'}, `${pct(1 - E.trier.part, 0, false)} de l’argent sorti est classé. Il reste ${E.trier.n} marchand(s).`)),
      carte('C’est un virement ?', el('ul.guide', {}, el('li', {}, icone('Virement interne'), el('span', {}, 'Vers un autre de tes comptes courants : ', el('b', {}, 'Virement interne'))), el('li', {}, icone('Épargne'), el('span', {}, 'Vers un livret ou un PEA : ', el('b', {}, 'Épargne'))))),
      suite.length ? carte('Propositions de Claude', el('ul.liste', {}, suite.map(x => el('li', {}, el('div', {}, x.nom, el('small', {}, `${suggestions[x.cle]} · ${euros(x.total, 0)}`))))),
          el('button.go', {onclick: agir(async () => { for (const x of suite) await envoyer('classer', {cle: x.cle, categorie: suggestions[x.cle]}); suggestions = {}; await charger(); dire(`${suite.length} marchand(s) classé(s).`); }, 'Classement…')}, 'Tout accepter'))
        : carte('Gagner du temps', el('p.doux', {}, 'Claude peut proposer une catégorie pour les 40 plus gros. Tu vérifies avant d’accepter.'),
          el('button.sec', {onclick: agir(async () => { const noms = l.slice(0, 40).map(x => x.cle);
            if (!confirm(`Envoyer ${noms.length} libellés à Claude (Anthropic) ?\n\nSans montant, date ni solde. Un libellé peut contenir le nom d’une personne à qui tu as fait un virement.`)) return;
            suggestions = await envoyer('ranger', {noms}); dessiner(); if (!Object.keys(suggestions).length) dire('Claude n’a reconnu aucun de ces libellés.'); }, 'Claude réfléchit…')}, 'Demander à Claude')))) ];
};

// Une note : chaque #étiquette ouvre toutes les opérations qui la portent, avec leur total.
const note = t => el('small.note', {}, t.split(/(#[\p{L}\d_-]+)/u).map(x => /^#./.test(x) ? el('button.tag', {type: 'button', onclick: () => versOps('', x)}, x) : x));
// Le détail d'une opération, créé au premier clic : libellé de la banque, note, remboursement.
function detailOp(o, apres) {
  const suivre = el('button.vers', {type: 'button', onclick: () => versOps('', o.nom)}, 'Suivre ce marchand');
  if (E.invite) return [el('small', {}, o.libelle), suivre];
  const relier = (depense, texte) => async () => { try { await envoyer('rembourse', {id: o.id, depense}); await apres(); dire(texte); } catch (e) { dire(panne(e)); } };
  const zone = el('div'), proposer = agir(async () => { const l = await lireNeuf(`/api/remboursables?mode=${mode}&id=${o.id}`);
    zone.replaceChildren(l.length ? el('label', {}, 'Dépense remboursée', el('select', {onchange: ev => relier(+ev.target.value, 'Remboursement relié : la dépense ne compte plus que pour son reste.')()}, el('option', {value: ''}, 'Choisir…'), l.map(d => el('option', {value: d.id}, `${court(d.date)} · ${d.nom} · ${euros(-d.montant)}`)))) : el('p.doux', {}, 'Aucune dépense dans les six mois qui précèdent.')); }, 'Recherche…');
  if (o.rembourse) zone.append(el('button.lien', {type: 'button', onclick: relier(null, 'Lien retiré.')}, `Ne plus relier à ${o.rembourse}`));
  else if (o.montant > 0 && !['Virement interne', 'Épargne'].includes(o.cat)) zone.append(el('button.sec', {type: 'button', onclick: proposer}, 'C’est un remboursement'));
  return [el('small', {}, o.libelle), el('form.outils', {onsubmit: agir(async ev => { await envoyer('note', {id: o.id, note: ev.target.elements.note.value}); await apres(); dire('Note enregistrée.'); })},
    champ('note', {value: o.note || '', maxLength: 200, placeholder: 'ex. #vacances, cadeau de Léa'}, 'Note, avec des #étiquettes si tu veux'), el('button.sec', {}, 'Enregistrer')), zone, suivre,
    el('button.lien', {type: 'button', onclick: agir(async () => { if (!confirm(`Supprimer « ${o.nom} », ${euros(o.montant)}, de l’app ?\n\nÀ faire seulement si elle est comptée en trop : la banque n’est pas touchée et le solde ne change pas.`)) return;
      await envoyer('operation-supprimer', {id: o.id}); await apres(); dire('Opération supprimée.', 'Annuler', async () => { try { await envoyer('operation-supprimer', {id: o.id, remettre: true}); await apres(); } catch (e) { dire(panne(e)); } }); })}, 'Supprimer cette opération')];
}

// ---------- Opérations : tout l'historique, groupé par jour ----------
let rechercheOp = '', sensOp = '';
PAGES.operations = arg => {
  if (!E.comptes.length) return vide();
  const liste = el('div'), resume = el('p.doux', {role: 'status'}), [a0 = '', p0 = ''] = arg.split('/'), cats = new Set(decodeURIComponent(a0).split('|').filter(c => E.categories.includes(c)));
  let quand = /^(\d{4}-\d\d|\d{1,2})$/.test(p0) ? p0 : '';
  let n = 0, minuteur, R = null, rendu = 0, boite = null, dernier = '';
  const filtres = () => `mode=${mode}&q=${encodeURIComponent(rechercheOp)}&cat=${encodeURIComponent([...cats].join('|'))}&sens=${sensOp}&periode=${quand}`;
  // Le menu des catégories n'est créé qu'au clic : la liste reste légère même très longue.
  const changer = (o, b) => { const m = el('select', {ariaLabel: 'Catégorie de ' + o.nom, onblur: () => m.isConnected && m.replaceWith(b), onchange: async () => { const c = m.value; const avant = o.cat; o.cat = c; let r = rangee(o); m.closest('.op').replaceWith(r); /* affiché avant la réponse, défait si elle échoue */ try { try { await envoyer('categorie', {id: o.id, categorie: c}); } catch (e) { o.cat = avant; r.replaceWith(rangee(o)); throw e; } await charger(true); dire('Opération classée.', `Toujours pour « ${o.nom} »`, () => classer(o.cle, c, o.nom).catch(e => dire(panne(e)))); } catch (e) { dire(panne(e)); } }}, rubriques(o.cat));
    b.replaceWith(m); m.focus(); try { m.showPicker(); } catch (e) { /* déjà ouvert ou non géré */ } };
  const rangee = o => { const brut = el('.brut', {hidden: true}); let pret = false;
    const deplier = () => { if (!pret) { brut.append(...detailOp(o, () => charger(true).then(voir)).filter(Boolean)); pret = true; } brut.hidden = !brut.hidden; };
    return el('div', {className: 'op' + (interne(o) ? ' pale-op' : '')}, el('button.cocher', {type: 'button', 'aria-pressed': coches.has(o.id), ariaLabel: `Cocher ${o.nom}, ${euros(o.montant)}`, title: 'Cocher pour additionner (Maj+clic : toute une série)', onclick: ev => cocher(o, ev)}, icone(o.cat)), el('.quoi', {}, el('button.nom', {type: 'button', title: 'Voir le détail', onclick: deplier}, o.nom), el('small', {}, [o.compte, o.origine !== undefined && !masque && prix(Math.abs(o.origine) / 100, o.devise), o.entier !== undefined && `ta part de ${euros(Math.abs(o.entier))}`, o.rembourse && 'rembourse ' + o.rembourse, o.recu && `remboursé de ${euros(o.recu)}`].filter(Boolean).join(' · ')), o.note && note(o.note), brut),
      el('button.etiquette', {type: 'button', disabled: !!(E.invite || o.rembourse), title: o.rembourse ? 'Suit la catégorie de la dépense remboursée' : E.invite ? 'Catégorie' : 'Changer la catégorie', onclick: ev => changer(o, ev.currentTarget)}, o.cat), el('span', {className: 'm' + (o.montant > 0 ? ' plus' : '')}, plusMoins(o.montant))); };
  // Opérations cochées : leur total s'affiche en bas, et on peut les classer d'un coup.
  const coches = new Map(), panier = el('.panier', {hidden: true, role: 'status'}); let dernierCoche = null;
  const cocher = (o, ev) => { const oui = !coches.has(o.id), l = R.operations, i = l.indexOf(o), k = ev.shiftKey && dernierCoche ? l.indexOf(dernierCoche) : -1;
    for (const x of k < 0 ? [o] : l.slice(Math.min(i, k), Math.max(i, k) + 1)) oui ? coches.set(x.id, x) : coches.delete(x.id);
    dernierCoche = o; marquer(); };
  const marquer = () => { const rangs = liste.querySelectorAll('.cocher'); rangs.forEach((b, i) => b.setAttribute('aria-pressed', coches.has(R.operations[i].id)));
    panier.hidden = !coches.size; if (!coches.size) return;
    const l = [...coches.values()], net = l.reduce((a, x) => a + x.montant, 0);
    panier.replaceChildren(...[el('div', {}, el('b', {}, plusMoins(net)), el('small', {}, `${l.length} opération${l.length > 1 ? 's' : ''}`, l.length > 1 && el('span', {}, ` · ${euros(Math.abs(net) / l.length, 0)} en moyenne`))),
      !E.invite && el('select', {ariaLabel: 'Classer les opérations cochées', onchange: ev => ranger(l, () => ev.target.value)}, el('option', {value: ''}, 'Classer dans…'), rubriques()), el('button', {type: 'button', ariaLabel: 'Tout décocher', title: 'Tout décocher', onclick: () => { coches.clear(); marquer(); }}, '✕')].filter(Boolean)); };
  const ranger = async (l, choix) => { const c = choix(l[0]), avant = new Map(l.map(x => [x.id, x.cat])); if (!c) return;
    const tout = async f => { try { for (const x of l) await envoyer('categorie', {id: x.id, categorie: f(x)}); } finally { await charger(true); if (liste.isConnected) voir(); } };
    try { await tout(() => c); coches.clear(); marquer(); dire(`${l.length} opération${l.length > 1 ? 's' : ''} : ${c}`, 'Annuler', () => tout(x => avant.get(x.id)).catch(e => dire(panne(e)))); } catch (e) { dire(panne(e)); } };
  const interne = o => ['Virement interne', 'Épargne'].includes(o.cat);
  const sortiDuJour = d => { const t = parJour.get(d); return t ? el('span', {}, euros(t, 0) + ' dépensés') : null; }; let parJour = new Map();
  const suite = nb => { for (const o of R.operations.slice(rendu, rendu + nb)) { if (o.date !== dernier) { dernier = o.date; boite = el('section.journee', {}, el('h2', {}, jourRelatif(o.date), sortiDuJour(o.date))); liste.insertBefore(boite, fin); } boite.append(rangee(o)); }
    rendu = Math.min(R.operations.length, rendu + nb); if (rendu >= R.operations.length) fin.textContent = R.n > rendu ? `Les ${rendu} plus récentes sont affichées. Précise ta recherche pour voir les autres.` : ''; };
  const fin = el('p.doux', {style: 'min-height:24px'}), guet = new IntersectionObserver(l => { if (l[0].isIntersecting && R && rendu < R.operations.length) { suite(40); guet.unobserve(fin); guet.observe(fin); } }, {rootMargin: '900px'});
  const poser = () => { parJour = new Map(); for (const o of R.operations) if (o.montant < 0 && !interne(o)) parJour.set(o.date, (parJour.get(o.date) || 0) - o.montant); rendu = 0; dernier = ''; fin.textContent = ''; liste.replaceChildren(fin); if (!R.operations.length) fin.textContent = 'Aucune opération trouvée.'; suite(40); guet.unobserve(fin); guet.observe(fin);
    suivi(); marquer();
    resume.textContent = `${nf(R.n)} opération${R.n > 1 ? 's' : ''} · ${euros(R.sort, 0)} sortis · ${euros(R.entre, 0)} entrés`; };
  // Le suivi : dès qu'on choisit une catégorie, un marchand ou un mot, son total, ses mois et sa limite.
  const zoneSuivi = el('div'), nomPeriode = () => !quand ? 'depuis le début' : quand.length > 2 ? 'en ' + nomMois(quand).toLowerCase() : `sur ${quand} mois`;
  const suivi = () => { const q = rechercheOp.trim(), l = [...cats]; if (!l.length && !q || !R.mois.length || !R.mois.some(x => x[1])) return zoneSuivi.replaceChildren();
    const net = R.entre - R.sort, signe = R.mois.reduce((a, x) => a + x[1], 0) > 0 ? 1 : -1, m = R.mois.map(([k, v]) => [k, v * signe]), ce = E.aujourdhui.slice(0, 7), pleins = m.filter((x, i) => x[0] !== ce && (i || m.length === 12 || m.length < 3)), moy = pleins.length ? pleins.reduce((a, x) => a + x[1], 0) / pleins.length : 0;
    const nom = [l.join(' + '), q && `« ${q} »`].filter(Boolean).join(' · '), cle = JSON.stringify([l, q]), seul = l.length === 1 && !q && !sensOp && !['Revenus', 'Virement interne', 'Épargne'].includes(l[0]);
    const epingle = epingles().some(x => x === cle), actuel = m.at(-1)[1];
    zoneSuivi.replaceChildren(carte(null, el('.entete', {}, el('h2', {}, nom), el('button.sec', {type: 'button', 'aria-pressed': epingle, onclick: () => { localStorage.epingles = JSON.stringify(epingle ? epingles().filter(x => x !== cle) : [...epingles(), cle].slice(-8)); barreEpingles(); suivi(); }}, epingle ? '★ Épinglé' : '☆ Épingler')),
      el('.suivi', {}, el('div', {}, el('span.geant', {}, euros(net * signe, 0)), el('p', {}, nomPeriode()), el('p.doux', {}, `En moyenne ${euros(moy, 0)} par mois complet. Ce mois-ci : ${euros(actuel, 0)}.`),
          seul && !E.invite ? el('div', {}, el('h3', {}, 'Ta limite ce mois-ci'), reglage(l[0], Math.max(0, actuel), Math.max(0, Math.round(moy)))) : null),
        el('div', {}, barres(m, ['Par mois, clique pour filtrer'], [l.length === 1 ? couleurDe(l[0]) : 'var(--s1)'], x => euros(x, 0), k => { quand = quand === k ? '' : k; majPeriode(); changerFiltre(); }, 230, quand.length > 2 ? quand : ''))))); };
  const epingles = () => { try { return JSON.parse(localStorage.epingles || '[]'); } catch (e) { return []; } }, zoneEpingles = el('div');
  const barreEpingles = () => zoneEpingles.replaceChildren(...(epingles().length ? [el('.puces-f', {}, el('span.doux', {}, 'Mes suivis'), epingles().map(x => { const [l, q] = JSON.parse(x); return el('button.puce-f', {type: 'button', onclick: () => versOps(l.join('|'), q, E.aujourdhui.slice(0, 7))}, '★ ', [...l, q && `« ${q} »`].filter(Boolean).join(' + ')); }))] : []));
  const changerFiltre = () => { history.replaceState(null, '', hashOps([...cats].join('|'), quand)); puces.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cat ? cats.has(b.dataset.cat) : !cats.size)); coches.clear(); voir(); };
  const zonePeriode = el('div'), majPeriode = () => { const ce = E.aujourdhui.slice(0, 7), d = new Date(+ce.slice(0, 4), +ce.slice(5) - 2, 15), prec = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, l = [['', 'Tout'], [ce, 'Ce mois-ci'], [prec, 'Mois dernier'], ['3', '3 mois'], ['12', '12 mois']];
    if (!l.some(x => x[0] === quand)) l.push([quand, quand.length > 2 ? nomMois(quand) : quand + ' mois']); zonePeriode.replaceChildren(segments(l, quand, k => { quand = k; changerFiltre(); }, 'Période')); };
  const puces = el('.puces-f', {role: 'group', ariaLabel: 'Catégories'}, el('button.puce-f', {type: 'button', onclick: () => { cats.clear(); changerFiltre(); }}, 'Toutes'), E.categories.map(c => el('button.puce-f', {type: 'button', onclick: () => { cats.has(c) ? cats.delete(c) : cats.add(c); changerFiltre(); }}, icone(c), c)));
  let tousFiltres = false; const courantes = new Set([...E.depenses.slice(0, 6).map(c => c.nom), 'Revenus']), zoneType = el('.outils', {}, segments([['', 'Tout'], ['sort', '↑ Dépenses'], ['entre', '↓ Revenus'], ['interne', '⇄ Épargne et virements']], sensOp, k => { sensOp = k; voir(); }, 'Type d’opération'));
  const plusFiltres = el('button.puce-f', {type: 'button', onclick: () => { tousFiltres = !tousFiltres; replierFiltres(); }}), replierFiltres = () => { puces.querySelectorAll('[data-cat]').forEach(b => { b.hidden = !(tousFiltres || !b.dataset.cat || courantes.has(b.dataset.cat) || cats.has(b.dataset.cat)); }); zoneType.hidden = !tousFiltres && !sensOp; plusFiltres.textContent = tousFiltres ? 'Moins de filtres' : 'Plus de filtres'; plusFiltres.setAttribute('aria-expanded', tousFiltres); };
  puces.querySelectorAll('button').forEach((b, i) => { b.dataset.cat = i ? E.categories[i - 1] : ''; b.setAttribute('aria-pressed', i ? cats.has(E.categories[i - 1]) : !cats.size); });
  const voir = () => { const moi = ++n, p = lire('/api/operations?' + filtres()); exporter.href = '/api/export?' + filtres();
    if (p.valeur) { R = p.valeur; poser(); } (p.suite || p).then(d => { if (moi === n && d !== R) { R = d; poser(); } }).catch(e => dire(panne(e))); };
  const exporter = el('a.sec', {download: 'operations.csv'}, 'Exporter');
  puces.append(plusFiltres); replierFiltres(); majPeriode(); barreEpingles(); voir();
  return [tete('Opérations', E.trier.n ? el('a.sec', {href: '#trier'}, `Trier (${E.trier.n})`) : null, exporter), el('.filtres', {}, el('input', {type: 'search', placeholder: 'Marchand, montant ou date (2026-11)', ariaLabel: 'Rechercher une opération', value: rechercheOp,
    oninput: ev => { rechercheOp = ev.target.value; clearTimeout(minuteur); minuteur = setTimeout(voir, 120); }}), zonePeriode), puces, zoneType, zoneEpingles, zoneSuivi, resume, liste, panier];
};

// Sujets proposés : [nom, couleur, ce qui, dans les comptes, le choisit d'office]. Ce choix se fait ici, rien n'est envoyé.
const aType = k => E.comptes.some(c => c.type === k), aDepense = k => E.depenses.some(c => c.nom === k);
const SUJETS = {livrets: ['Livrets et épargne', 's3', () => aType('epargne')], bourse: ['Bourse et PEA', 's1', () => aType('placement')], credit: ['Prêts et crédit', 's2', () => aType('pret')], banques: ['Banques et arnaques', 's1', () => aType('courant')],
  conso: ['Prix et courses', 's2', () => aDepense('Courses')], logement: ['Logement', 's1', () => aDepense('Logement')], impots: ['Impôts', 's3'], travail: ['Emploi et salaires', 's3'], energie: ['Énergie', 's2'], tech: ['Tech et IA', 's1'], jeux: ['Jeux vidéo', 's2'], crypto: ['Crypto', 's1']};
const garde = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage[k] || 'null'); localStorage[k] = JSON.stringify(v); } catch (e) { /* stockage plein ou abîmé : on repart de zéro */ } return v ?? null; };
const mesSujets = () => garde('sujets') || Object.keys(SUJETS).filter(k => SUJETS[k][2]?.()) ;
// Le fil : un article à la une, puis les autres groupés par jour. Chacun peut être gardé pour plus tard ou masqué.
function fil(l, rafraichir) {
  const gardes = garde('gardes') || [];
  const info = a => { const x = SUJETS[a.sujet]; return el('.info', {}, x && el('span.theme', {style: `--c:var(--${x[1]})`}, x[0]), el('span', {}, `${a.source} · ${ilya(a.t)}`), a.source === 'BCE' && el('span', {}, 'en anglais')); };
  const article = (a, une) => { const deja = gardes.some(x => x.lien === a.lien), avant = garde('masques') || [];
    return el('article', {className: une ? 'une' : ''}, lien(a.lien, une && el('small', {}, 'Le plus récent'), el(une ? 'strong' : 'span', {}, a.titre), info(a)), el('.gestes', {},
      el('button', {type: 'button', 'aria-pressed': deja, title: deja ? 'Ne plus garder' : 'Garder pour plus tard', ariaLabel: (deja ? 'Ne plus garder : ' : 'Garder : ') + a.titre, onclick: () => { garde('gardes', deja ? gardes.filter(x => x.lien !== a.lien) : [a, ...gardes].slice(0, 100)); rafraichir(); }}, deja ? '★' : '☆'),
      !deja && el('button', {type: 'button', title: 'Pas intéressé', ariaLabel: 'Masquer : ' + a.titre, onclick: () => { garde('masques', [a.lien, ...avant].slice(0, 300)); rafraichir(); dire('Article masqué.', 'Annuler', () => { garde('masques', avant); rafraichir(); }); }}, '✕'))); };
  const jours = new Map(); for (const a of l.slice(1)) { const j = new Date(a.t * 1000).toLocaleDateString('sv'); jours.set(j, [...(jours.get(j) || []), a]); }
  const auj = new Date().toLocaleDateString('sv'), hier = new Date(Date.now() - 864e5).toLocaleDateString('sv');
  return [article(l[0], true), ...[...jours].map(([j, x]) => el('section', {}, el('h2', {}, j === auj ? 'Aujourd’hui' : j === hier ? 'Hier' : maj(jour(j, {weekday: 'long', day: 'numeric', month: 'long'}))), x.map(a => article(a))))];
}
let ongletActus = 'toi';
const urlSujets = l => '/api/sujets?s=' + [...l].sort().join(',');
// La presse met quelques secondes à répondre : on la demande dès le survol de l'onglet.
$('#onglets a[href="#actus"]').addEventListener('pointerenter', () => { const l = E ? mesSujets() : []; if (l.length) lire(urlSujets(l)).catch(() => {}); });
PAGES.actus = () => {
  let q = '', n = 0; const zone = el('.fil'), sujets = new Set(mesSujets()), choix = el('section.choix-sujets'), onglets = el('div');
  const poser = (l, rien) => { const m = new Set(garde('masques') || []), v = l.filter(a => (ongletActus === 'gardes' || !m.has(a.lien)) && a.titre.toLowerCase().includes(q)); zone.replaceChildren(...(v.length ? fil(v, voir) : [carte(null, el('p.doux', {}, q ? 'Aucun titre ne contient ce mot.' : rien))])); };
  const voir = () => { const moi = ++n, k = ongletActus, nb = (garde('gardes') || []).length;
    onglets.replaceChildren(segments([['toi', 'Pour toi'], ['une', 'À la une'], ['gardes', 'Gardés' + (nb ? ` (${nb})` : '')]], k, x => { ongletActus = x; voir(); }, 'Articles')); choix.hidden = k !== 'toi';
    if (k === 'gardes') return poser(garde('gardes') || [], 'Clique ☆ sur un article pour le retrouver ici.');
    if (k === 'toi' && !sujets.size) return poser([], 'Choisis au moins un sujet ci-dessus.');
    const p = lire(k === 'une' ? '/api/actus' : urlSujets(sujets)), montrer = l => moi === n && poser(l, 'Aucun article cette semaine.');
    if (p.valeur) montrer(p.valeur); else if (!zone.children.length) zone.replaceChildren(el('.attente', {style: 'height:500px', role: 'status', ariaLabel: 'Chargement'})); else zone.style.opacity = .5;
    (p.suite || p).then(l => { if (l !== p.valeur) montrer(l); }).catch(e => moi === n && !p.valeur && zone.replaceChildren(carte(null, el('p.doux', {}, panne(e))))).finally(() => { if (moi === n) zone.style.opacity = ''; }); };
  choix.append(el('h2', {}, 'Tes sujets'), el('p.doux', {}, garde('sujets') ? 'Tes sujets : clique pour en ajouter ou en enlever.' : 'Choisis d’après tes comptes. Clique pour ajouter ou enlever un sujet.'), el('.puces-f', {role: 'group', ariaLabel: 'Tes sujets'}, Object.entries(SUJETS).map(([k, [nom, c]]) => el('button.puce-f', {type: 'button', style: `--c:var(--${c})`, 'aria-pressed': sujets.has(k), onclick: ev => { sujets.has(k) ? sujets.delete(k) : sujets.add(k); ev.currentTarget.setAttribute('aria-pressed', sujets.has(k)); garde('sujets', [...sujets]); voir(); }}, el('i.point'), nom))));
  voir();
  return [tete('Actualités', el('input', {type: 'search', placeholder: 'Filtrer les titres', ariaLabel: 'Filtrer les titres', oninput: ev => { q = ev.target.value.toLowerCase(); voir(); }})), el('.outils', {}, onglets),
    el('.principal.actus', {}, choix, zone, el('div', {}, plusTard(lire('/api/titres?mode=' + mode), d => { const x = pressePerso(d); return x && carte('Tes titres dans la presse', x); }, 0),
        el('details.discret-d', {}, el('summary', {}, 'D’où viennent ces articles ?'), el('p.doux', {}, '« Pour toi » cherche tes sujets dans Google Actualités, chez une dizaine de journaux français. Seul le nom du sujet est envoyé, rien sur tes comptes. « À la une » : BFM Business, Le Monde, Le Figaro et la Banque centrale européenne. Toujours du plus récent au plus ancien.'))))];
};
function pressePerso(d) {
  const t = [...new Map([...d.portefeuille.lignes, ...d.suivis].map(x => [x.symbole, x])).values()].slice(0, 5);
  if (!t.length) return null;
  return t.map(x => el('div', {}, el('h3', {}, el('a', {href: '#bourse/' + x.symbole}, x.nom)), plusTard(lire(`/api/presse?nom=${encodeURIComponent(x.nom)}&genre=${x.genre || ''}`), l => articles(l.slice(0, 2)), 60)));
}
