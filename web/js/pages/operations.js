import {E, mode, vue, masque} from '../noyau/etat.js';
import {el} from '../noyau/dom.js';
import {montant} from '../noyau/animation.js';
import {garde} from '../noyau/reserve.js';
import {bloc, remplacer} from '../noyau/rendu.js';
import {court, euros, prix, plusMoins, jourRelatif, nf, nomMois} from '../noyau/format.js';
import {envoyer, panne, lireNeuf, lire} from '../noyau/api.js';
import {versOps, charger, hashOps} from '../noyau/navigation.js';
import {dire, agir} from '../composants/message.js';
import {champ, vide, carte, segments, tete} from '../composants/base.js';
import {icone, couleurDe} from '../composants/icones.js';
import {barres} from '../composants/barres.js';
import {reglage} from '../composants/limites.js';
import {classer, rubriques} from './trier.js';

// Une note : chaque #étiquette ouvre toutes les opérations qui la portent, avec leur total.
const note = t =>
  el(
    'small.note',
    {},
    t
      .split(/(#[\p{L}\d_-]+)/u)
      .map(x => (/^#./.test(x) ? el('button.tag', {type: 'button', onclick: () => versOps('', x)}, x) : x)),
  );

// Le détail d'une opération, créé au premier clic : libellé de la banque, note, remboursement.
function detailOp(o, apres) {
  const suivre = el('button.vers', {type: 'button', onclick: () => versOps('', o.nom)}, 'Suivre ce marchand');
  if (E.invite) return [el('small', {}, o.libelle), suivre];
  const relier = (depense, texte) => async () => {
    try {
      await envoyer('rembourse', {id: o.id, depense});
      await apres();
      dire(texte);
    } catch (e) {
      dire(panne(e));
    }
  };
  const zone = el('div'),
    proposer = agir(async () => {
      const l = await lireNeuf(`/api/remboursables?mode=${mode}&id=${o.id}`);
      zone.replaceChildren(
        l.length
          ? el(
              'label',
              {},
              'Dépense remboursée',
              el(
                'select',
                {
                  onchange: ev =>
                    relier(+ev.target.value, 'Remboursement relié : la dépense ne compte plus que pour son reste.')(),
                },
                el('option', {value: ''}, 'Choisir…'),
                l.map(d => el('option', {value: d.id}, `${court(d.date)} · ${d.nom} · ${euros(-d.montant)}`)),
              ),
            )
          : el('p.doux', {}, 'Aucune dépense dans les six mois qui précèdent.'),
      );
    }, 'Recherche…');
  if (o.rembourse)
    zone.append(
      el('button.lien', {type: 'button', onclick: relier(null, 'Lien retiré.')}, `Ne plus relier à ${o.rembourse}`),
    );
  else if (o.montant > 0 && !['Virement interne', 'Épargne'].includes(o.cat))
    zone.append(el('button.sec', {type: 'button', onclick: proposer}, 'C’est un remboursement'));
  return [
    el('small', {}, o.libelle),
    el(
      'form.outils',
      {
        onsubmit: agir(async ev => {
          await envoyer('note', {id: o.id, note: ev.target.elements.note.value});
          await apres();
          dire('Note enregistrée.');
        }),
      },
      champ(
        'note',
        {value: o.note || '', maxLength: 200, placeholder: 'ex. #vacances, cadeau de Léa'},
        'Note, avec des #étiquettes si tu veux',
      ),
      el('button.sec', {}, 'Enregistrer'),
    ),
    zone,
    suivre,
    el(
      'button.lien',
      {
        type: 'button',
        onclick: agir(async () => {
          if (
            !confirm(
              `Supprimer « ${o.nom} », ${euros(o.montant)}, de l’app ?` +
                (o.saisie
                  ? ''
                  : '\n\nÀ faire seulement si elle est comptée en trop : la banque n’est pas touchée et le solde ne change pas.'),
            )
          )
            return;
          await envoyer('operation-supprimer', {id: o.id});
          await apres();
          dire('Opération supprimée.', 'Annuler', async () => {
            try {
              await envoyer('operation-supprimer', {id: o.id, remettre: true});
              await apres();
            } catch (e) {
              dire(panne(e));
            }
          });
        }),
      },
      'Supprimer cette opération',
    ),
  ];
}

export const operations = arg => [bloc('operations', () => pageOperations(arg))];

function pageOperations(arg) {
  if (!E.comptes.length) return vide();
  const liste = el('div'),
    resume = el('p.doux', {role: 'status'}),
    [a0 = '', p0 = ''] = arg.split('/'),
    cats = new Set(
      decodeURIComponent(a0)
        .split('|')
        .filter(c => E.categories.includes(c)),
    );
  let quand = /^(\d{4}-\d\d|\d{1,2})$/.test(p0) ? p0 : '';
  let n = 0,
    minuteur,
    R = null,
    rendu = 0,
    boite = null,
    dernier = '';
  const filtres = () =>
    `mode=${mode}&q=${encodeURIComponent(vue.recherche)}&cat=${encodeURIComponent([...cats].join('|'))}&sens=${vue.sens}&periode=${quand}`;
  // Le menu des catégories n'est créé qu'au clic : la liste reste légère même très longue.
  const changer = (o, b) => {
    const m = el(
      'select',
      {
        ariaLabel: 'Catégorie de ' + o.nom,
        onblur: () => m.isConnected && m.replaceWith(b),
        onchange: async () => {
          const c = m.value;
          const avant = o.cat;
          o.cat = c;
          let r = rangee(o);
          m.closest('.op').replaceWith(r);
          /* affiché avant la réponse, défait si elle échoue */ try {
            try {
              await envoyer('categorie', {id: o.id, categorie: c});
            } catch (e) {
              o.cat = avant;
              r.replaceWith(rangee(o));
              throw e;
            }
            await charger(true);
            dire('Opération classée.', `Toujours pour « ${o.nom} »`, () =>
              classer(o.cle, c, o.nom).catch(e => dire(panne(e))),
            );
          } catch (e) {
            dire(panne(e));
          }
        },
      },
      rubriques(o.cat),
    );
    b.replaceWith(m);
    m.focus();
    try {
      m.showPicker();
    } catch (e) {
      /* déjà ouvert ou non géré */
    }
  };
  const rangee = o => {
    const brut = el('.brut', {hidden: true});
    let pret = false;
    const deplier = () => {
      if (!pret) {
        brut.append(...detailOp(o, () => charger(true).then(voir)).filter(Boolean));
        pret = true;
      }
      brut.hidden = !brut.hidden;
    };
    return el(
      'div',
      {className: 'op' + (interne(o) ? ' pale-op' : '')},
      el(
        'button.cocher',
        {
          type: 'button',
          'aria-pressed': coches.has(o.id),
          ariaLabel: `Cocher ${o.nom}, ${euros(o.montant)}`,
          title: 'Cocher pour additionner (Maj+clic : toute une série)',
          onclick: ev => cocher(o, ev),
        },
        icone(o.cat),
      ),
      el(
        '.quoi',
        {},
        el('button.nom', {type: 'button', title: 'Voir le détail', onclick: deplier}, o.nom),
        el(
          'small',
          {},
          [
            o.compte,
            o.saisie && 'notée à la main',
            o.origine !== undefined && !masque && prix(Math.abs(o.origine) / 100, o.devise),
            o.entier !== undefined && `ta part de ${euros(Math.abs(o.entier))}`,
            o.rembourse && 'rembourse ' + o.rembourse,
            o.recu && `remboursé de ${euros(o.recu)}`,
          ]
            .filter(Boolean)
            .join(' · '),
        ),
        o.note && note(o.note),
        brut,
      ),
      el(
        'button.etiquette',
        {
          type: 'button',
          disabled: !!(E.invite || o.rembourse),
          title: o.rembourse
            ? 'Suit la catégorie de la dépense remboursée'
            : E.invite
              ? 'Catégorie'
              : 'Changer la catégorie',
          onclick: ev => changer(o, ev.currentTarget),
        },
        o.cat,
      ),
      el('span', {className: 'm' + (o.montant > 0 ? ' plus' : '')}, plusMoins(o.montant)),
    );
  };
  // Opérations cochées : leur total s'affiche en bas, et on peut les classer d'un coup.
  const coches = new Map(),
    panier = el('.panier', {hidden: true, role: 'status'});
  let dernierCoche = null;
  const cocher = (o, ev) => {
    const oui = !coches.has(o.id),
      l = R.operations,
      i = l.indexOf(o),
      k = ev.shiftKey && dernierCoche ? l.indexOf(dernierCoche) : -1;
    for (const x of k < 0 ? [o] : l.slice(Math.min(i, k), Math.max(i, k) + 1))
      oui ? coches.set(x.id, x) : coches.delete(x.id);
    dernierCoche = o;
    marquer();
  };
  const marquer = () => {
    const rangs = liste.querySelectorAll('.cocher');
    rangs.forEach((b, i) => b.setAttribute('aria-pressed', coches.has(R.operations[i].id)));
    panier.hidden = !coches.size;
    if (!coches.size) return;
    const l = [...coches.values()],
      net = l.reduce((a, x) => a + x.montant, 0);
    panier.replaceChildren(
      ...[
        el(
          'div',
          {},
          el('b', {}, plusMoins(net)),
          el(
            'small',
            {},
            `${l.length} opération${l.length > 1 ? 's' : ''}`,
            l.length > 1 && el('span', {}, ` · ${euros(Math.abs(net) / l.length, 0)} en moyenne`),
          ),
        ),
        !E.invite &&
          el(
            'select',
            {ariaLabel: 'Classer les opérations cochées', onchange: ev => ranger(l, () => ev.target.value)},
            el('option', {value: ''}, 'Classer dans…'),
            rubriques(),
          ),
        el(
          'button',
          {
            type: 'button',
            ariaLabel: 'Tout décocher',
            title: 'Tout décocher',
            onclick: () => {
              coches.clear();
              marquer();
            },
          },
          '✕',
        ),
      ].filter(Boolean),
    );
  };
  const ranger = async (l, choix) => {
    const c = choix(l[0]),
      avant = new Map(l.map(x => [x.id, x.cat]));
    if (!c) return;
    const tout = async f => {
      try {
        for (const x of l) await envoyer('categorie', {id: x.id, categorie: f(x)});
      } finally {
        await charger(true);
        if (liste.isConnected) voir();
      }
    };
    try {
      await tout(() => c);
      coches.clear();
      marquer();
      dire(`${l.length} opération${l.length > 1 ? 's' : ''} : ${c}`, 'Annuler', () =>
        tout(x => avant.get(x.id)).catch(e => dire(panne(e))),
      );
    } catch (e) {
      dire(panne(e));
    }
  };
  const interne = o => ['Virement interne', 'Épargne'].includes(o.cat);
  const sortiDuJour = d => {
    const t = parJour.get(d);
    return t ? el('span', {}, euros(t, 0) + ' dépensés') : null;
  };
  let parJour = new Map();
  const suite = nb => {
    for (const o of R.operations.slice(rendu, rendu + nb)) {
      if (o.date !== dernier) {
        dernier = o.date;
        boite = el('section.journee', {}, el('h2', {}, jourRelatif(o.date), sortiDuJour(o.date)));
        liste.insertBefore(boite, fin);
      }
      boite.append(rangee(o));
    }
    rendu = Math.min(R.operations.length, rendu + nb);
    if (rendu >= R.operations.length)
      fin.textContent =
        R.n > rendu ? `Les ${rendu} plus récentes sont affichées. Précise ta recherche pour voir les autres.` : '';
  };
  const fin = el('p.doux', {style: 'min-height:24px'}),
    guet = new IntersectionObserver(
      l => {
        if (l[0].isIntersecting && R && rendu < R.operations.length) {
          suite(40);
          guet.unobserve(fin);
          guet.observe(fin);
        }
      },
      {rootMargin: '900px'},
    );
  const poser = () => {
    parJour = new Map();
    for (const o of R.operations)
      if (o.montant < 0 && !interne(o)) parJour.set(o.date, (parJour.get(o.date) || 0) - o.montant);
    rendu = 0;
    dernier = '';
    fin.textContent = '';
    liste.replaceChildren(fin);
    if (!R.operations.length) fin.textContent = 'Aucune opération trouvée.';
    suite(40);
    guet.unobserve(fin);
    guet.observe(fin);
    suivi();
    marquer();
    resume.textContent = `${nf(R.n)} opération${R.n > 1 ? 's' : ''} · ${euros(R.sort, 0)} sortis · ${euros(R.entre, 0)} entrés`;
  };
  // Le suivi : dès qu'on choisit une catégorie, un marchand ou un mot, son total, ses mois et sa limite.
  const zoneSuivi = el('div'),
    nomPeriode = () =>
      !quand ? 'depuis le début' : quand.length > 2 ? 'en ' + nomMois(quand).toLowerCase() : `sur ${quand} mois`;
  const suivi = () => {
    const q = vue.recherche.trim(),
      l = [...cats];
    if ((!l.length && !q) || !R.mois.length || !R.mois.some(x => x[1])) return zoneSuivi.replaceChildren();
    const net = R.entre - R.sort,
      signe = R.mois.reduce((a, x) => a + x[1], 0) > 0 ? 1 : -1,
      m = R.mois.map(([k, v]) => [k, v * signe]),
      ce = E.aujourdhui.slice(0, 7),
      pleins = m.filter((x, i) => x[0] !== ce && (i || m.length === 12 || m.length < 3)),
      moy = pleins.length ? pleins.reduce((a, x) => a + x[1], 0) / pleins.length : 0;
    const nom = [l.join(' + '), q && `« ${q} »`].filter(Boolean).join(' · '),
      cle = JSON.stringify([l, q]),
      seul = l.length === 1 && !q && !vue.sens && !['Revenus', 'Virement interne', 'Épargne'].includes(l[0]);
    const epingle = epingles().some(x => x === cle),
      actuel = m.at(-1)[1];
    remplacer(
      zoneSuivi,
      carte(
        null,
        el(
          '.entete',
          {},
          el('h2', {}, nom),
          el(
            'button.sec',
            {
              type: 'button',
              'aria-pressed': epingle,
              onclick: () => {
                garde('epingles', epingle ? epingles().filter(x => x !== cle) : [...epingles(), cle].slice(-8));
                barreEpingles();
                suivi();
              },
            },
            epingle ? '★ Épinglé' : '☆ Épingler',
          ),
        ),
        el(
          '.suivi',
          {},
          el(
            'div',
            {},
            el('span.geant', {}, montant('suivi', net * signe)),
            el('p', {}, nomPeriode()),
            el('p.doux', {}, `En moyenne ${euros(moy, 0)} par mois complet. Ce mois-ci : ${euros(actuel, 0)}.`),
            seul && !E.invite
              ? el(
                  'div',
                  {},
                  el('h3', {}, 'Ta limite ce mois-ci'),
                  reglage(l[0], Math.max(0, actuel), Math.max(0, Math.round(moy))),
                )
              : null,
          ),
          el(
            'div',
            {},
            barres(
              m,
              ['Par mois, clique pour filtrer'],
              [l.length === 1 ? couleurDe(l[0]) : 'var(--cat-1)'],
              x => euros(x, 0),
              k => {
                quand = quand === k ? '' : k;
                majPeriode();
                changerFiltre();
              },
              230,
              quand.length > 2 ? quand : '',
            ),
          ),
        ),
      ),
    );
  };
  const epingles = () => garde('epingles') || [],
    zoneEpingles = el('div');
  const barreEpingles = () =>
    zoneEpingles.replaceChildren(
      ...(epingles().length
        ? [
            el(
              '.puces-f',
              {},
              el('span.doux', {}, 'Mes suivis'),
              epingles().map(x => {
                const [l, q] = JSON.parse(x);
                return el(
                  'button.puce-f',
                  {type: 'button', onclick: () => versOps(l.join('|'), q, E.aujourdhui.slice(0, 7))},
                  '★ ',
                  [...l, q && `« ${q} »`].filter(Boolean).join(' + '),
                );
              }),
            ),
          ]
        : []),
    );
  const changerFiltre = () => {
    history.replaceState(null, '', hashOps([...cats].join('|'), quand));
    puces
      .querySelectorAll('[data-cat]')
      .forEach(b => b.setAttribute('aria-pressed', b.dataset.cat ? cats.has(b.dataset.cat) : !cats.size));
    coches.clear();
    voir();
  };
  const zonePeriode = el('div'),
    majPeriode = () => {
      const ce = E.aujourdhui.slice(0, 7),
        d = new Date(+ce.slice(0, 4), +ce.slice(5) - 2, 15),
        prec = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        l = [
          ['', 'Tout'],
          [ce, 'Ce mois-ci'],
          [prec, 'Mois dernier'],
          ['3', '3 mois'],
          ['12', '12 mois'],
        ];
      if (!l.some(x => x[0] === quand)) l.push([quand, quand.length > 2 ? nomMois(quand) : quand + ' mois']);
      zonePeriode.replaceChildren(
        segments(
          l,
          quand,
          k => {
            quand = k;
            changerFiltre();
          },
          'Période',
        ),
      );
    };
  const puces = el(
    '.puces-f',
    {role: 'group', ariaLabel: 'Catégories'},
    el(
      'button.puce-f',
      {
        type: 'button',
        onclick: () => {
          cats.clear();
          changerFiltre();
        },
      },
      'Toutes',
    ),
    E.categories.map(c =>
      el(
        'button.puce-f',
        {
          type: 'button',
          onclick: () => {
            cats.has(c) ? cats.delete(c) : cats.add(c);
            changerFiltre();
          },
        },
        icone(c),
        c,
      ),
    ),
  );
  let tousFiltres = false;
  const courantes = new Set([...E.depenses.slice(0, 6).map(c => c.nom), 'Revenus']),
    zoneType = el(
      '.outils',
      {},
      segments(
        [
          ['', 'Tout'],
          ['sort', '↑ Dépenses'],
          ['entre', '↓ Revenus'],
          ['interne', '⇄ Épargne et virements'],
        ],
        vue.sens,
        k => {
          vue.sens = k;
          voir();
        },
        'Type d’opération',
      ),
    );
  const plusFiltres = el('button.puce-f', {
      type: 'button',
      onclick: () => {
        tousFiltres = !tousFiltres;
        replierFiltres();
      },
    }),
    replierFiltres = () => {
      puces.querySelectorAll('[data-cat]').forEach(b => {
        b.hidden = !(tousFiltres || !b.dataset.cat || courantes.has(b.dataset.cat) || cats.has(b.dataset.cat));
      });
      zoneType.hidden = !tousFiltres && !vue.sens;
      plusFiltres.textContent = tousFiltres ? 'Moins de filtres' : 'Plus de filtres';
      plusFiltres.setAttribute('aria-expanded', tousFiltres);
    };
  puces.querySelectorAll('button').forEach((b, i) => {
    b.dataset.cat = i ? E.categories[i - 1] : '';
    b.setAttribute('aria-pressed', i ? cats.has(E.categories[i - 1]) : !cats.size);
  });
  const voir = () => {
    const moi = ++n,
      p = lire('/api/operations?' + filtres());
    exporter.href = '/api/export?' + filtres();
    const connue = p.valeur ?? (R ? undefined : p.ancienne); // une réponse dépassée vaut mieux qu'une page vide
    if (connue) {
      R = connue;
      poser();
    }
    (p.suite || p)
      .then(d => {
        if (moi === n && d !== R) {
          R = d;
          poser();
        }
      })
      .catch(e => dire(panne(e)));
  };
  const exporter = el('a.sec', {download: 'operations.csv'}, 'Exporter');
  puces.append(plusFiltres);
  replierFiltres();
  majPeriode();
  barreEpingles();
  voir();
  return [
    tete('Opérations', exporter),
    el(
      '.filtres',
      {},
      el('input', {
        type: 'search',
        placeholder: 'Marchand, montant ou date (2026-11)',
        ariaLabel: 'Rechercher une opération',
        value: vue.recherche,
        oninput: ev => {
          vue.recherche = ev.target.value;
          clearTimeout(minuteur);
          minuteur = setTimeout(voir, 120);
        },
      }),
      zonePeriode,
    ),
    puces,
    zoneType,
    zoneEpingles,
    zoneSuivi,
    resume,
    liste,
    panier,
  ];
}
