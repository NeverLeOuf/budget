import {el} from '../../noyau/dom.js';
import {centimes, euros} from '../../noyau/format.js';
import {garde} from '../../noyau/reserve.js';
import {dire, agir} from '../../composants/message.js';

// ---------- Dépenses partagées ----------
// Parts égales au centime près, puis le moins de remboursements possible : le plus gros débiteur paie le plus gros créancier.
export function equilibrer(gens, depenses) {
  const s = Object.fromEntries(gens.map(g => [g, 0]));
  const total = depenses.reduce((a, d) => a + d.montant, 0),
    part = Math.floor(total / gens.length),
    reste = total % gens.length;
  for (const d of depenses) s[d.qui] += d.montant;
  // Les centimes en trop vont à ceux qui ont le plus payé : personne ne rembourse un centime pour rien.
  [...gens]
    .sort((a, b) => s[b] - s[a])
    .forEach((g, i) => {
      s[g] -= part + (i < reste ? 1 : 0);
    });
  const res = [];
  for (;;) {
    const l = Object.entries(s).sort((a, b) => a[1] - b[1]),
      [de, x] = l[0],
      [a, y] = l.at(-1),
      m = Math.min(-x, y);
    if (m <= 0) return res;
    s[de] += m;
    s[a] -= m;
    res.push([de, a, m]);
  }
}

export function partager() {
  let d = garde('partage') || {gens: ['Moi'], depenses: []};
  const zone = el('div'),
    ecrire = () => {
      garde('partage', d);
      voir();
    };
  const champs = (nom, attrs) => el('input', {name: nom, autocomplete: 'off', required: true, ...attrs});
  const voir = () => {
    const total = d.depenses.reduce((a, x) => a + x.montant, 0),
      r = d.gens.length > 1 ? equilibrer(d.gens, d.depenses) : [];
    zone.replaceChildren(
      ...[
        el('h3', {style: 'margin-top:0'}, 'Avec qui ?'),
        el(
          '.puces-f',
          {},
          d.gens.map(g => {
            const lie = d.depenses.some(x => x.qui === g);
            return el(
              'button.puce-f',
              {
                type: 'button',
                disabled: g === 'Moi',
                title: g === 'Moi' ? '' : `Retirer ${g}`,
                onclick: () => {
                  if (lie) return dire(`${g} a payé quelque chose : retire d’abord ses dépenses.`);
                  d.gens = d.gens.filter(x => x !== g);
                  ecrire();
                },
              },
              g,
              g !== 'Moi' && ' ✕',
            );
          }),
        ),
        el(
          'form.essai',
          {
            style: 'align-items:end',
            onsubmit: ev => {
              ev.preventDefault();
              const n = ev.target.elements.prenom.value.trim();
              if (!n || d.gens.includes(n)) return;
              d.gens.push(n);
              ecrire();
              zone.querySelector('[name=prenom]').focus();
            },
          },
          el('label', {}, 'Prénom', champs('prenom', {maxLength: 30})),
          el('button.sec', {}, 'Ajouter cette personne'),
        ),
        d.gens.length > 1 && el('h3', {}, 'Qui a payé quoi ?'),
        d.gens.length > 1 &&
          el(
            'form.essai',
            {
              style: 'align-items:end',
              onsubmit: agir(async ev => {
                const c = ev.target.elements,
                  m = centimes(c.montant.value);
                if (!(m > 0)) throw new Error('Indique un montant supérieur à zéro.');
                d.depenses.push({qui: c.qui.value, quoi: c.quoi.value.trim(), montant: m});
                ecrire();
                zone.querySelector('[name=quoi]').focus();
              }),
            },
            el(
              'label',
              {},
              'Qui',
              el(
                'select',
                {name: 'qui'},
                d.gens.map(g => el('option', {}, g)),
              ),
            ),
            el('label', {}, 'Quoi', champs('quoi', {maxLength: 60, placeholder: 'ex. courses'})),
            el('label', {}, 'Montant (€)', champs('montant', {inputMode: 'decimal'})),
            el('button.go', {}, 'Ajouter'),
          ),
        d.depenses.length > 0 && el('h3', {}, 'Pour être quittes'),
        d.depenses.length > 0 &&
          el(
            '.reglement',
            {role: 'status'},
            r.length
              ? r.map(([a, b, m]) =>
                  el(
                    'p',
                    {},
                    a === 'Moi' ? 'Tu dois ' : b === 'Moi' ? `${a} te doit ` : `${a} doit `,
                    el('b', {}, euros(m)),
                    b === 'Moi' ? '.' : ` à ${b}.`,
                  ),
                )
              : el('p', {}, 'Vous êtes quittes.'),
          ),
        d.depenses.length > 0 &&
          el('p.doux', {}, `${euros(total)} en tout, soit ${euros(total / d.gens.length)} chacun.`),
        ...d.depenses.map((x, i) =>
          el(
            '.outils.entre',
            {style: 'margin:0'},
            el('span', {}, `${x.quoi} · ${x.qui === 'Moi' ? 'toi' : x.qui}`),
            el(
              'span',
              {},
              el('b', {}, euros(x.montant)),
              ' ',
              el(
                'button.lien',
                {
                  type: 'button',
                  ariaLabel: `Retirer ${x.quoi}`,
                  onclick: () => {
                    d.depenses.splice(i, 1);
                    ecrire();
                  },
                },
                'Retirer',
              ),
            ),
          ),
        ),
        d.depenses.length > 0 &&
          el(
            'button.lien',
            {
              type: 'button',
              onclick: () => {
                const avant = d;
                d = {gens: [...d.gens], depenses: []};
                ecrire();
                dire('Liste vidée.', 'Annuler', () => {
                  d = avant;
                  ecrire();
                });
              },
            },
            'Vider la liste',
          ),
      ].filter(Boolean),
    );
  };
  voir();
  return zone;
}
