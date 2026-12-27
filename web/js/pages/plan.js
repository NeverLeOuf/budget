import {E, masque} from '../noyau/etat.js';
import {$, el} from '../noyau/dom.js';
import {euros, nf, nMois, jour, nombre, centimes, dansMois} from '../noyau/format.js';
import {envoyer, panne} from '../noyau/api.js';
import {bloc, groupe} from '../noyau/rendu.js';
import {jauge, montant} from '../noyau/animation.js';
import {charger, defiler} from '../noyau/navigation.js';
import {agir, dire} from '../composants/message.js';
import {vide, tete, carte} from '../composants/base.js';
import {objectifs} from './objectifs.js';
import {effortDe, effortMax, garderPlan, projection, projeterEffort} from './projection.js';

// Chaque étape : [nom court, titre si c'est la prochaine, explication, action].
const ETAPES_PLAN = {
  equilibre: e => ({
    nom: 'Dépenser moins que tu gagnes',
    titre: 'Commence par équilibrer tes mois',
    fait: `En moyenne ${euros(e.marge, 0)} de côté par mois, sur ${e.mois} mois.`,
    texte: `Sur ${e.mois} mois, tu dépenses en moyenne ${euros(Math.abs(e.marge), 0)} de plus que tes revenus chaque mois. Tant que c’est le cas, l’épargne se vide : c’est le premier levier.`,
    action: ['Voir où ça part', '#flux'],
    plus: ['Revoir mes abonnements', '#budget/reguliers'],
  }),
  avance: (e, p) => ({
    nom: 'Un mois d’avance',
    titre: `Mets ${euros(e.sur - e.a, 0)} de côté pour avoir un mois d’avance`,
    fait: `${euros(e.a, 0)} d’épargne pour ${euros(e.sur, 0)} de dépenses par mois.`,
    texte: 'Un mois de dépenses sur un livret suffit à absorber une panne ou une facture sans découvert.',
    barre: [e.a, e.sur],
    quand: e.sur - e.a,
    action: ['Régler mon effort', null],
  }),
  dettes: e => ({
    nom: 'Aucun crédit cher',
    titre: e.chers.length ? `Rembourse d’abord ${e.chers[0].nom}` : 'Vérifie le taux de ton prêt',
    fait: e.doux ? 'Ton prêt coûte peu : le rembourser plus vite n’est pas prioritaire.' : 'Aucun prêt à rembourser.',
    texte: e.chers.length
      ? `À ${nf(e.chers[0].taux)} %, chaque euro remboursé rapporte plus que n’importe quel livret, sans risque.`
      : `Le taux de ${e.flous.join(', ')} n’est pas connu. Au-dessus de 4 %, le rembourser passe avant l’épargne.`,
    action: ['Rembourser ou placer ?', '#outils/pret'],
  }),
  matelas: (e, p) => ({
    nom: `Matelas de ${e.n} mois`,
    titre: `Complète ton matelas : il manque ${euros(e.sur - e.a, 0)}`,
    fait: `Ton épargne couvre ${nMois(e.a / p.avance)} de dépenses.`,
    texte: `Ton épargne couvre ${nMois(e.a / p.avance)} de dépenses, pour un but de ${e.n} mois. C’est ce qui permet d’investir ensuite sans devoir vendre au mauvais moment.`,
    barre: [e.a, e.sur],
    quand: e.sur - e.a,
    action: ['Régler mon effort', null],
  }),
  livrets: e => ({
    nom: 'Ton épargne au bon endroit',
    titre: `Déplace ton épargne pour gagner ${euros(e.gain, 0)} de plus par an`,
    fait:
      'Tes livrets sont remplis dans le bon ordre.' +
      (e.inconnus.length ? ` Il manque le taux de ${e.inconnus.join(', ')} : indique-le plus bas.` : ''),
    texte: `Même argent, même sécurité, meilleur taux. Les intérêts comptent par quinzaine : un versement fait avant le ${jour(e.date)} travaille dès cette date.`,
    moves: e.moves,
    action: ['Comparer les livrets', '#outils/livrets'],
  }),
  pea: e => ({
    nom: 'PEA ouvert',
    titre: 'Ouvre un PEA, même avec peu',
    fait: 'L’avantage fiscal arrive 5 ans après l’ouverture : ne le ferme pas avant.',
    texte:
      'L’avantage fiscal se compte depuis la date d’ouverture, pas depuis les versements. L’ouvrir tôt fait démarrer le délai de 5 ans. Compare les frais avant de choisir.',
    action: ['PEA ou compte-titres ?', '#outils/impots'],
  }),
  investir: e => ({
    nom: 'Faire travailler le long terme',
    titre: 'Place régulièrement ce dont tu n’as pas besoin avant 8 ans',
    fait:
      'Tu y es : garde le rythme, et reviens vérifier de temps en temps.' +
      (e.surplus > 10000 ? ` ${euros(e.surplus, 0)} dépassent ton matelas et tes objectifs.` : ''),
    texte: `Les bases sont posées.${e.surplus > 10000 ? ` ${euros(e.surplus, 0)} dépassent ton matelas et tes objectifs.` : ''} Un versement fixe chaque mois, sur un support diversifié et peu chargé en frais, évite d’avoir à choisir le bon moment. La valeur peut baisser.`,
    action: ['Tester une chute de la Bourse', '#outils/choc'],
  }),
};

export const lirePlan = () => {
  const p = E.plan;
  if (!p) return null;
  const l = p.etapes.map(e => ({...e, ...ETAPES_PLAN[e.cle](e, p)})),
    i = l.findIndex(e => !e.ok);
  return {p, l, i, ici: l[i < 0 ? l.length - 1 : i]};
};

// Ce que l'app ne peut pas deviner : l'argent réservé et le taux exact de chaque livret.
function precisions() {
  const {p, i, ici} = lirePlan();
  const utile = i >= 0 && ici.cle === 'livrets';
  const manque = p.taux.some(t => t.saisi === null && t.connu === null);
  const valider = agir(async ev => {
    const f = ev.target.elements,
      taux = {};
    for (const t of p.taux) {
      const b = f['t_' + t.id].value.trim(),
        v = b === '' ? null : nombre(b);
      if (v !== null && !(v >= 0 && v <= 15)) throw new Error(`Le taux de ${t.nom} doit être entre 0 et 15 %.`);
      taux[t.id] = v === t.connu ? null : v;
    }
    const g = f.garde.value.trim();
    await envoyer('plan', {taux, garde: g === '' ? null : centimes(g)});
    await charger();
    dire('Ton plan est recalculé.');
  });
  return el(
    'details.carte.calcul',
    {open: manque || utile || p.perime},
    el('summary', {}, 'Préciser mes chiffres'),
    p.perime
      ? el('p.moins', {}, 'Les taux des livrets ont pu changer depuis le 1er février 2027. Vérifie-les ici.')
      : null,
    el(
      'form.precis',
      {onsubmit: valider},
      el(
        'label',
        {},
        'Je garde sur mon compte courant (€)',
        el('input', {
          name: 'garde',
          inputMode: 'decimal',
          autocomplete: 'off',
          type: masque ? 'password' : 'text',
          value: p.garde === null ? '' : String(p.garde / 100).replace('.', ','),
          placeholder: masque ? '' : `${nf(Math.round(p.garde_auto / 100))} (1,5 mois de dépenses)`,
        }),
      ),
      p.taux.map(t =>
        el(
          'label',
          {},
          `${t.nom}${t.maison ? ' · ' + t.maison : ''}, taux (%)`,
          el('input', {
            name: 't_' + t.id,
            inputMode: 'decimal',
            autocomplete: 'off',
            value: String(t.saisi ?? t.connu ?? '').replace('.', ','),
            placeholder: 'inconnu, à compléter',
          }),
        ),
      ),
      el('button.go', {}, 'Recalculer'),
    ),
  );
}

// Où va l'effort du mois. Ordre : objectifs datés (plafonnés tant que le matelas manque), matelas, puis long terme.
function repartir(p, effort) {
  const manque = Math.max(0, p.matelas - p.epargne),
    avance = p.epargne >= p.avance,
    voulu = E.objectifs.reduce((a, o) => a + (o.reste ? o.par_mois : 0), 0),
    l = [];
  if (!effort) return l;
  if (avance && p.dette) return [['Remboursement du crédit', effort, 'cat-2', 'jusqu’à ce qu’il soit soldé']];
  const obj = Math.min(voulu, manque ? Math.round(effort * 0.3) : effort);
  let reste = effort - obj;
  if (manque) {
    l.push(['Matelas de sécurité', reste, 'cat-3', reste ? `atteint vers ${dansMois(Math.ceil(manque / reste))}` : '']);
    reste = 0;
  }
  if (obj)
    l.push([
      'Objectifs',
      obj,
      'cat-2',
      obj < voulu ? `il faudrait ${euros(voulu, 0)} pour tous les tenir` : 'tous tenus dans les temps',
    ]);
  if (reste) l.push(['Long terme', reste, 'cat-1', 'argent dont tu n’as pas besoin avant 8 ans']);
  return l;
}

export const plan = () => {
  if (!E.comptes.length) return vide();
  if (!E.plan) return [bloc('tete', () => tete('Plan et objectifs')), bloc('attente', patience), lesObjectifs()];
  return [
    bloc('tete', () => tete('Plan et objectifs')),
    bloc('fiable', () => !E.plan.fiable && aClasser()),
    groupe(
      'colonnes',
      '.principal',
      groupe('gauche', 'div', bloc('etape', prochaine), bloc('effort', effortMensuel), bloc('precisions', precisions)),
      groupe('droite', 'div', bloc('chemin', chemin)),
    ),
    lesObjectifs(),
    bloc('projection', () => projection()),
    bloc('note', () => el('p.doux', {}, NOTE)),
  ];
};
const lesObjectifs = () => groupe('objectifs', 'div', bloc('objectifs', objectifs));
const NOTE =
  'Des repères généraux calculés sur tes comptes, pas un conseil personnalisé. Aucun produit n’est recommandé.';

const patience = () =>
  carte(
    'Encore un peu de patience',
    el('p', {}, 'Il faut au moins un mois complet d’opérations pour calculer ton plan.'),
    el('a.go', {href: '#reglages/connexions'}, 'Connecter une banque'),
  );
const aClasser = () =>
  el(
    'a.rappel',
    {href: '#trier'},
    el('span', {}, 'Trop de dépenses sont encore à classer : ces chiffres sont approximatifs.'),
    el('b', {}, 'Trier'),
  );

// La prochaine étape : pourquoi elle compte, où tu en es, et par où commencer.
function prochaine() {
  const {i, ici} = lirePlan();
  if (i < 0)
    return el(
      'section.etape-1.fini',
      {},
      el('small.doux', {}, 'Toutes les étapes sont franchies'),
      el('h2', {}, 'Tout est en place, continue comme ça'),
      el('p', {}, ici.fait),
      el('.outils', {}, el('a.go', {href: ici.action[1]}, ici.action[0])),
    );
  const [verbe, page] = ici.action;
  const versEffort = () => {
    const bloc = $('#effort');
    defiler(bloc);
    bloc.querySelector('input').focus({preventScroll: true});
  };
  return el(
    'section.etape-1',
    {},
    el('small.doux', {}, 'Ta prochaine étape'),
    el('h2', {}, ici.titre),
    el('p', {}, ici.texte),
    ici.moves && el('ul.mouvements', {}, ici.moves.map(mouvement)),
    ici.barre && avancement(ici.barre),
    el(
      '.outils',
      {},
      page ? el('a.go', {href: page}, verbe) : el('button.go', {type: 'button', onclick: versEffort}, verbe),
      ici.plus && el('a.sec', {href: ici.plus[1]}, ici.plus[0]),
    ),
  );
}
const mouvement = m =>
  el(
    'li',
    {},
    el('span', {}, `${m.de} → ${m.vers}`),
    el('b', {}, euros(m.montant, 0)),
    el('small', {}, `au taux de ${nf(m.taux * 100)} %`),
    el('small', {}, `+${euros(m.gain, 0)} par an`),
  );
const avancement = ([fait, but]) => [
  el('.rail', {}, jauge('etape', (100 * fait) / but)),
  el('span.doux', {}, montant('etape', fait), ` sur ${euros(but, 0)}`),
];

const MATELAS = [
  [1, '1 mois : revenus très stables, proches qui aident'],
  [3, '3 mois : le repère courant'],
  [6, '6 mois : revenus variables ou charge de famille'],
  [12, '12 mois : indépendant, gros changement prévu'],
];
function chemin() {
  const {p, l, i} = lirePlan();
  const etape = (e, k) => {
    const texte = e.ok ? e.fait : k === i && 'C’est maintenant.';
    return el(
      'li',
      {className: e.ok ? 'fait' : k === i ? 'ici' : ''},
      el('span.num', {}, e.ok ? '✓' : k + 1),
      el('div', {}, el('strong', {}, e.nom), texte && el('p', {}, texte)),
    );
  };
  const choisir = async ev => {
    try {
      await envoyer('plan', {mois: +ev.target.value});
      await charger();
    } catch (e) {
      dire(panne(e));
    }
  };
  return carte(
    null,
    el(
      '.entete',
      {},
      el('h2', {}, 'Ton parcours'),
      el('span.doux', {}, `${l.filter(e => e.ok).length} sur ${l.length}`),
    ),
    el('ol.chemin', {style: 'list-style:none;padding:0;margin:0'}, l.map(etape)),
    el(
      'label',
      {style: 'margin-top:16px'},
      'Taille de ton matelas',
      el(
        'select',
        {onchange: choisir},
        MATELAS.map(([v, t]) => el('option', {value: v, selected: p.mois === v}, t)),
      ),
    ),
  );
}

function effortMensuel() {
  const p = E.plan;
  const texte = el('b');
  const zone = el('div', {ariaLive: 'polite'});
  const voir = effort => {
    texte.textContent = euros(effort, 0);
    zone.replaceChildren(ouVaLEffort(repartir(p, effort)));
  };
  const curseur = el('input', {
    type: 'range',
    min: 0,
    max: effortMax(p),
    step: 1000,
    value: effortDe(p),
    ariaLabel: 'Effort mensuel',
    oninput: ev => {
      voir(+ev.target.value);
      projeterEffort(+ev.target.value);
    },
    onchange: ev => garderPlan({effort: +ev.target.value}),
  });
  voir(effortDe(p));
  const moyenne = `${p.marge > 0 ? '+' : ''}${euros(p.marge, 0)} par mois en moyenne.`;
  return el(
    'section',
    {id: 'effort'},
    el('h2', {}, 'Ton effort chaque mois'),
    el('label', {}, el('span', {}, 'Je mets de côté ', texte, ' par mois'), curseur),
    el('p.doux', {style: 'margin:0'}, `Ces ${p.etapes[0].mois} derniers mois : ${moyenne}`),
    zone,
  );
}
function ouVaLEffort(parts) {
  if (!parts.length) return el('p.doux', {}, 'Fais glisser pour voir où irait cet argent.');
  const couleur = c => `background:var(--${c})`;
  return el(
    'ul.repartition',
    {},
    el(
      '.part',
      {},
      parts.map(([nom, v, c]) => el('i', {style: `flex:${v};${couleur(c)}`, title: nom})),
    ),
    parts.map(([nom, v, c, detail]) =>
      el(
        'li',
        {},
        el('i.pastille', {style: couleur(c)}),
        el('span', {}, nom, el('small', {}, detail)),
        el('b', {}, euros(v, 0)),
      ),
    ),
  );
}
