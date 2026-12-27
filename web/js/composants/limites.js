import {E} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {maj, euros, pct} from '../noyau/format.js';
import {envoyer, panne} from '../noyau/api.js';
import {charger, versOps} from '../noyau/navigation.js';
import {jauge, montant} from '../noyau/animation.js';
import {dire} from './message.js';
import {ecartPuce} from './base.js';
import {icone, couleurDe} from './icones.js';

// Limite d'une catégorie, réglée au curseur : l'effet se lit pendant qu'on le bouge, l'enregistrement se fait quand on le lâche.
export function reglage(cat, total, moyenne, apres, repereNom = 'ta moyenne par mois') {
  const avant = E.budgets[cat] || 0,
    max = Math.max(10000, Math.ceil(Math.max(avant * 1.6, moyenne * 2, total * 1.3) / 5000) * 5000),
    pas = max > 100000 ? 2500 : max > 30000 ? 1000 : 500;
  const [a, m] = E.aujourdhui.split('-').map(Number),
    restants = new Date(a, m, 0).getDate() - +E.aujourdhui.slice(8) + 1;
  const texte = el('p', {role: 'status'}),
    barre = el('i'),
    repere = moyenne > 0 && moyenne < max && el('u', {title: maj(repereNom), style: `left:${(100 * moyenne) / max}%`});
  const dire0 = v => {
    const trop = total > v;
    barre.style.width = v ? Math.min(100, (100 * total) / v) + '%' : '0';
    barre.className = v && trop ? 'trop' : '';
    texte.replaceChildren(
      ...(v
        ? [
            el('b', {}, euros(v, 0)),
            ' par mois · ',
            el(
              'span',
              {className: trop ? 'moins' : 'plus'},
              trop
                ? `dépassé de ${euros(total - v, 0)}`
                : `il reste ${euros(v - total, 0)}, soit ${euros((v - total) / restants, 0)} par jour`,
            ),
          ]
        : ['Pas de limite. Fais glisser pour en fixer une.']),
    );
  };
  const c = el('input', {
    type: 'range',
    min: 0,
    max,
    step: pas,
    value: avant,
    ariaLabel: `Limite mensuelle pour ${cat}`,
    oninput: () => dire0(+c.value),
    onchange: async () => {
      const v = +c.value;
      try {
        await envoyer('budget', {categorie: cat, montant: v ? String(v / 100) : ''});
        await charger(true);
        apres?.();
        dire(v ? `Limite de ${cat} : ${euros(v, 0)} par mois.` : `Limite de ${cat} retirée.`, 'Annuler', async () => {
          try {
            await envoyer('budget', {categorie: cat, montant: avant ? String(avant / 100) : ''});
            await charger();
          } catch (e) {
            dire(panne(e));
          }
        });
      } catch (e) {
        dire(panne(e));
      }
    },
  });
  dire0(avant);
  return el(
    '.reglage',
    {},
    el('.rail', {}, barre),
    texte,
    el('.curseur-b', {}, c, repere),
    repere && el('small.doux', {}, `Le trait : ${repereNom}, ${euros(moyenne, 0)}.`),
  );
}

// Une catégorie du mois. Avec une limite, la barre se remplit jusqu'à elle ; sinon elle compare les catégories entre elles.
export function ligneBudget(n, ouvert, relister, max) {
  const b = E.budgets[n],
    d = E.depenses.find(c => c.nom === n),
    v = d?.total || 0,
    trop = b && v > b,
    jours = E.rythme_mois,
    reste = E.en_cours && b && !trop ? (b - v) / (jours.nb - jours.jours.length + 1) : null,
    plus = el('.deplie', {hidden: !ouvert});
  const remplir = () =>
    plus.replaceChildren(
      ...[
        E.en_cours && !E.invite
          ? reglage(n, v, d?.habitude || 0, () => relister(n), 'ce que tu as d’habitude dépensé à cette date')
          : null,
        el('button.vers', {onclick: () => versOps(n, '', E.mois)}, 'Voir les opérations'),
      ].filter(Boolean),
    );
  if (ouvert) remplir();
  return el(
    'div',
    {},
    el(
      'button.barre',
      {
        'aria-expanded': !!ouvert,
        title: 'Limite et opérations',
        onclick: ev => {
          plus.hidden = !plus.hidden;
          ev.currentTarget.setAttribute('aria-expanded', !plus.hidden);
          if (!plus.hidden) remplir();
        },
      },
      icone(n),
      el(
        'span.nom',
        {},
        n,
        b
          ? el(
              'small',
              {className: trop ? 'moins' : ''},
              trop
                ? `dépassé de ${euros(v - b, 0)}`
                : `il reste ${euros(b - v, 0)}${reste !== null ? `, ${euros(reste, 0)} par jour` : ''}`,
            )
          : el('small', {}, pct(v / Math.max(1, E.total), 0, false)),
      ),
      el(
        'span.m',
        {},
        !b && d && d.habitude !== null && Math.abs(v - d.habitude) >= Math.max(500, d.habitude * 0.05)
          ? ecartPuce(v, d.habitude)
          : null,
        el('span.val-m', {}, montant('limite ' + n, v)),
        b ? el('small', {}, 'sur ' + euros(b, 0)) : null,
      ),
      el(
        '.rail',
        {},
        jauge('jauge ' + n, trop ? (100 * b) / v : (100 * v) / (b || max), b ? {} : {style: `background:${couleurDe(n)}`}),
        trop ? el('i.trop', {style: `left:calc(${(100 * b) / v}% + 2px);right:0`}) : null,
        b && E.en_cours && !trop ? el('u', {style: `left:${(100 * jours.jours.length) / jours.nb}%`}) : null,
      ),
    ),
    plus,
  );
}
