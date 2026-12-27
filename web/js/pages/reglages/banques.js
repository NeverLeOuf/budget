import {vue, E} from '../../noyau/etat.js';
import {el} from '../../noyau/dom.js';
import {nf, jour, LONG} from '../../noyau/format.js';
import {envoyer, lire} from '../../noyau/api.js';
import {charger, dessiner} from '../../noyau/navigation.js';
import {dire, agir} from '../../composants/message.js';

// Une lecture douteuse n'a rien changé : l'utilisateur décide, au vu des deux montants, de l'enregistrer ou de garder l'ancien solde.
async function trancher(message, ecarts, jeton) {
  const montant = c => (c === null ? 'inconnu' : nf(c / 100, {minimumFractionDigits: 2, maximumFractionDigits: 2})); // montré même en mode discret : il faut le voir pour décider
  const lignes = ecarts.map(e => `${e.nom} : ${montant(e.avant)} avant, ${montant(e.apres)} lu maintenant.`);
  if (!confirm([message, ...lignes, '', 'Enregistrer quand même cette lecture ?'].join('\n'))) return null;
  const r = await envoyer('confirmer', {jeton});
  await charger();
  return r;
}

export async function bilan(r, demander = true) {
  for (const l of demander ? r.bilan.filter(l => l.doute) : []) {
    // pas de question pour une synchro que personne n'a lancée : l'alerte de l'accueil suffit
    const fait = await trancher(`${l.compte} : ${l.erreur}`, l.ecarts, l.doute);
    if (fait) {
      l.ajoutees = fait.ajoutees;
      delete l.erreur;
    }
  }
  const nouvelles = r.bilan.reduce((total, l) => total + (l.ajoutees || 0), 0),
    rates = r.bilan.filter(l => l.erreur);
  const fait = nouvelles
    ? `${nouvelles} nouvelle${nouvelles > 1 ? 's' : ''} opération${nouvelles > 1 ? 's' : ''}.`
    : 'Comptes à jour.';
  dire(
    [
      rates.length < r.bilan.length ? fait : '',
      ...r.bilan
        .filter(l => l.ecartees)
        .map(l => `${l.compte} : ${l.ecartees} opération(s) dans une autre devise que le compte, non comptée(s).`),
      ...rates.map(l => l.compte + ' : ' + l.erreur),
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

export const cle = () =>
  el(
    'section',
    {},
    el('h2', {}, 'Activer la synchro automatique'),
    el(
      'p',
      {},
      'Elle passe par Enable Banking, un service européen agréé, gratuit pour tes propres comptes. L’accès sert uniquement à lire tes comptes, et tu saisis ton mot de passe sur le site de ta banque, jamais ici.',
    ),
    el(
      'ol',
      {},
      el(
        'li',
        {},
        'Crée un compte sur ',
        el('a', {href: 'https://enablebanking.com/sign-in/', target: '_blank', rel: 'noreferrer'}, 'enablebanking.com'),
        ', puis ouvre API applications.',
      ),
      el(
        'li',
        {},
        'Ajoute une application en mode Production. Adresse de retour : ',
        el('code', {}, 'https://localhost/retour'),
      ),
      el('li', {}, 'Un fichier .pem se télécharge : c’est ta clé. Ne l’envoie à personne.'),
      el(
        'li',
        {},
        'Sur la fiche de l’application, choisis « Activate by linking accounts » et relie chacun de tes comptes.',
      ),
      el('li', {}, 'Reviens ici avec l’identifiant de l’application et le fichier.'),
    ),
    el(
      'form.outils',
      {
        onsubmit: agir(async ev => {
          const f = ev.target.elements;
          await envoyer('cle', {app_id: f.app.value, pem: await f.pem.files[0].text()});
          await charger();
          dire('Clé enregistrée sur ce PC.');
        }),
      },
      el('label', {}, 'Identifiant de l’application', el('input', {name: 'app', required: true, size: 36})),
      el('label', {}, 'Fichier .pem', el('input', {name: 'pem', type: 'file', accept: '.pem', required: true})),
      el('button.go', {}, 'Enregistrer'),
    ),
  );

export function connecter() {
  const choix = el(
    'select',
    {id: 'banque', required: true},
    (vue.banques || []).map(b => el('option', {value: b.nom}, b.nom + (b.beta ? ' (bêta)' : ''))),
  );
  return el(
    'section',
    {},
    el('h2', {}, 'Connecter ou reconnecter une banque'),
    E.sessions.length
      ? el(
          'ul.liste.connectees',
          {},
          E.sessions.map(x => {
            const ok = Date.parse(x.fin) > Date.now();
            return el(
              'li',
              {},
              el('div', {}, x.banque, el('small', {}, `accès jusqu’au ${jour(x.fin, LONG)}`)),
              el(
                'span',
                {className: 'verdict ' + (ok ? 'bon' : 'mauvais')},
                el('i', {}, ok ? '✓' : '!'),
                ok ? 'Connectée' : 'À reconnecter',
              ),
            );
          }),
        )
      : null,
    el(
      '.pas',
      {},
      el('b', {}, '1'),
      el(
        'div',
        {},
        el('strong', {}, 'Choisis ta banque et valide sur son site'),
        vue.banques
          ? el(
              'form.outils',
              {
                onsubmit: agir(async () => {
                  const f = window.open('', '_blank');
                  try {
                    const r = await envoyer('connexion', {banque: choix.value});
                    if (f) {
                      f.opener = null;
                      f.location = r.url;
                    } else location = r.url;
                  } catch (e) {
                    f?.close();
                    throw e;
                  }
                }, 'Ouverture…'),
              },
              el('label', {}, 'Banque', choix),
              el('button.go', {}, 'Ouvrir le site de la banque'),
            )
          : el(
              'button.go',
              {
                onclick: agir(async () => {
                  vue.banques = await lire('/api/banques');
                  dessiner();
                }, 'Chargement…'),
              },
              'Voir les banques disponibles',
            ),
      ),
    ),
    el(
      '.pas',
      {},
      el('b', {}, '2'),
      el(
        'div',
        {},
        el('strong', {}, 'Colle l’adresse de la page qui ne se charge pas'),
        el('p.doux', {}, 'C’est normal qu’elle ne s’affiche pas : seule son adresse compte. Copie-la en entier.'),
        el(
          'form.outils',
          {
            onsubmit: agir(async ev => {
              const r = await envoyer('retour', {adresse: ev.target.elements.adresse.value});
              await charger();
              await bilan(r);
            }, 'Récupération…'),
          },
          el(
            'label',
            {},
            'Adresse de retour',
            el('input', {
              name: 'adresse',
              required: true,
              autocomplete: 'off',
              size: 40,
              placeholder: 'https://localhost/retour?…',
            }),
          ),
          el('button.go', {}, 'Terminer'),
        ),
      ),
    ),
    el('details', {}, el('summary', {}, 'Changer de clé Enable Banking'), cle()),
  );
}

const SG =
  'Les conditions de SG limitent la lecture automatique de ses pages, et la banque pourrait bloquer ton accès en ligne. L’app lit la liste de tes comptes une fois, juste après ta connexion.\n\nContinuer ?';

export const lireSite = (site, nom) =>
  agir(async () => {
    if (site === 'sg' && !confirm(SG)) return;
    let r;
    try {
      r = await envoyer('epargne', {site});
    } catch (e) {
      await charger();
      throw e;
    } // l'état de cette banque a pu changer
    await charger();
    if (r.doutes) {
      const [d] = r.doutes;
      r = await trancher(d.message, d.ecarts, d.jeton);
      if (!r) return dire('Rien n’a été modifié : tes derniers soldes sont gardés.');
    }
    dire(
      [
        r.comptes.length
          ? 'Soldes mis à jour : ' + r.comptes.join(', ') + '.'
          : 'Connexion réussie, mais aucun solde d’épargne ou de placement trouvé chez ' + nom + '.',
        r.sans.length
          ? 'Montant non donné par la banque : ' + r.sans.join(', ') + '. Clique sur le compte pour le saisir.'
          : '',
        r.absents?.length
          ? `${nom} ne montre plus : ${r.absents.join(', ')}. Le dernier solde est gardé ; supprime le compte si tu l’as fermé.`
          : '',
        r.relais ? 'Enregistré sur ce PC, mais pas envoyé : ' + r.relais : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }, 'Connecte-toi…');

// ---------- État des sources ----------
const ETATS = {
  format: 'Lecture en panne',
  acces: 'À reconnecter',
  douteux: 'À vérifier',
  reseau: 'Ne répond pas',
  limite: 'En pause',
  panne: 'En échec',
};

const etatSource = s => {
  const ok = !s.echecs,
    heure = t => jour(t) + (t.length > 10 ? ` à ${t.slice(11, 16).replace(':', ' h ')}` : '');
  return el(
    'li',
    {},
    el(
      'div',
      {},
      s.nom,
      el(
        'small',
        {},
        s.succes ? `dernière lecture réussie le ${heure(s.succes)}` : 'aucune lecture réussie pour l’instant',
      ),
      ok ? null : el('small', {}, s.message[0].toUpperCase() + s.message.slice(1)),
    ),
    el(
      'span',
      {className: 'verdict ' + (ok ? 'bon' : 'mauvais')},
      el('i', {}, ok ? '✓' : '!'),
      ok ? 'Fonctionne' : ETATS[s.genre] || ETATS.panne,
    ),
  );
};

export function etatDesSources() {
  const l = E.sources ? [...E.sources.banques, ...E.sources.marches] : [];
  return l.length
    ? el(
        'section',
        {},
        el('h2', {}, 'État des connexions'),
        el('ul.liste.connectees', {}, l.map(etatSource)),
        el(
          'p.doux',
          {},
          'Quand une source tombe en panne ou donne un montant peu crédible, l’app garde tes derniers soldes.',
        ),
      )
    : null;
}
