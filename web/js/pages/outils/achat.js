import {E} from '../../noyau/etat.js';
import {el} from '../../noyau/dom.js';
import {borne, euros, jour, nf, nMois} from '../../noyau/format.js';
import {duel, chiffre} from '../../composants/base.js';
import {simulateur} from '../../composants/simulateur.js';
import {effortDe} from '../projection.js';

// ---------- Puis-je me l'offrir ? ----------
export function acheter() {
  const v = E.vie,
    p = E.plan;
  if (!v?.possible) return el('p', {}, 'Ajoute un compte courant avec son solde pour utiliser cet outil.');
  return simulateur(
    [
      ['prix', 'Prix', 150, '€'],
      ['fois', 'Payé en', 1, 'fois'],
    ],
    x => {
      const prixC = Math.max(0, x.prix) * 100,
        fois = borne(Math.round(x.fois) || 1, 1, 48),
        part = prixC / fois,
        reste = v.reste - part,
        fin = reste - v.rythme * v.jours,
        pj = reste / v.jours,
        effort = p ? effortDe(p) : 0;
      const [cl, sg, titre, txt] =
        reste < 0
          ? [
              'mauvais',
              '!',
              'Pas avant ta prochaine rentrée',
              `Il manquerait ${euros(-reste, 0)} pour payer ce qui est déjà prévu.`,
            ]
          : fin < 0
            ? [
                'moyen',
                '~',
                'Possible, en te serrant',
                `Il faudrait passer de ${euros(v.rythme, 0)} à ${euros(Math.max(0, pj), 0)} par jour jusqu’au ${jour(v.horizon)}.`,
              ]
            : [
                'bon',
                '✓',
                'Oui, sans te gêner',
                `À ton rythme habituel, il resterait encore ${euros(fin, 0)} le ${jour(v.horizon)}.`,
              ];
      return [
        el('span', {className: 'verdict ' + cl}, el('i', {'aria-hidden': 'true'}, sg), 'Jusqu’au ' + jour(v.horizon)),
        el('.geant', {style: 'font-size:38px;margin:10px 0 4px'}, titre),
        el('p', {}, txt),
        duel([
          ['Par jour, sans cet achat', Math.max(0, v.par_jour), euros(Math.max(0, v.par_jour), 0), 'var(--cat-1)'],
          ['Par jour, après l’achat', Math.max(0, pj), euros(Math.max(0, pj), 0), 'var(--cat-2)'],
        ]),
        el(
          '.chiffres',
          {},
          v.rythme > 0 &&
            chiffre(nf(prixC / v.rythme, {maximumFractionDigits: 0}) + ' jours', 'de tes dépenses habituelles'),
          effort > 0 && chiffre(nMois(prixC / effort), 'd’épargne en moins'),
          fois > 1 && chiffre(euros(part), `chaque mois, pendant ${fois} mois`),
        ),
      ];
    },
    'Le calcul part de ton reste à vivre, paiements prévus déjà retirés. Un paiement en plusieurs fois peut avoir des frais, et il engage aussi tes prochains mois.',
  );
}
