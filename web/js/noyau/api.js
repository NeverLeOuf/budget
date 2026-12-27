// Tous les échanges avec le serveur de l'app.
import {E, mode, noter} from './etat.js';

// Lectures gardées en mémoire : revenir sur une page l'affiche tout de suite, puis elle se met à jour si besoin.
const memoire = new Map(); // url → {t, p: lecture en cours, d: réponse, perime}
const FRAIS = 90e3;

export class NonAssocie extends Error {}
let associer = () => {};
export const siNonAssocie = f => {
  associer = f;
};

function controler(reponse, donnees) {
  if (donnees.associer) {
    associer();
    throw new NonAssocie(donnees.erreur);
  }
  if (!reponse.ok) throw Error(donnees.erreur);
  return donnees;
}

export async function lireNeuf(url) {
  const reponse = await fetch(url);
  return controler(reponse, await reponse.json());
}
// Un bloc qui affiche une lecture jamais gardée est refait à chaque fois que la page se dessine.
export function lireSansMemoire(url) {
  noter(url, () => false);
  return lireNeuf(url);
}

/* La promesse porte ce qui permet d'afficher sans attendre :
   .valeur, encore bonne ; .suite, une nouvelle lecture en cours ; .ancienne, dépassée, à montrer en attendant. */
export function lire(url) {
  const m = memoire.get(url);
  const connu = m?.d !== undefined && !m.perime;
  const age = connu ? Date.now() - m.t : 0;
  if (m && !m.perime && (m.p || age <= FRAIS)) {
    noterLecture(url, m);
    return m.p || Object.assign(Promise.resolve(m.d), {valeur: m.d});
  }
  if (!m && memoire.size > 80) memoire.delete(memoire.keys().next().value);
  const p = lireNeuf(url);
  const suivante = {t: Date.now(), p, d: connu ? m.d : undefined};
  memoire.set(url, suivante);
  p.then(
    d => Object.assign(suivante, {t: Date.now(), d, p: null}),
    () => {
      if (memoire.get(url) !== suivante) return;
      if (connu)
        memoire.set(url, m); // la prochaine visite réessaiera
      else memoire.delete(url);
    },
  );
  noterLecture(url, suivante);
  if (connu) return Object.assign(Promise.resolve(m.d), {valeur: m.d, suite: p});
  if (m?.d !== undefined) p.ancienne = m.d;
  return p;
}
const noterLecture = (url, m) =>
  noter(url, () => memoire.get(url) === m && !m.perime && (!!m.p || Date.now() - m.t <= FRAIS));

export const enMemoire = url => memoire.get(url)?.d;
export const garderLecture = (url, d) => memoire.set(url, {t: Date.now(), d});
// Après une modification, tout ce qui vient des comptes est à relire.
export const oublier = () => {
  for (const [url, m] of memoire) if (url.includes('mode=')) memoire.set(url, {...m, p: null, perime: true});
};

export async function envoyer(action, d = {}) {
  const reponse = await fetch('/api/' + action, {
    method: 'POST',
    headers: {'X-Budget': '1'},
    body: JSON.stringify({mode, ...d}),
  });
  const donnees = controler(reponse, await reponse.json());
  if (!['ranger', 'avis', 'code'].includes(action)) oublier();
  return donnees;
}

export const urlEtat = m => `/api/etat?mode=${mode}&mois=${m}`;

export function panne(e) {
  if (e.name !== 'TypeError') return e.message;
  const ailleurs = (E && !E.local) || !/^(127|localhost)/.test(location.hostname);
  return ailleurs
    ? 'Ton PC ne répond pas. Vérifie qu’il est allumé et que Tailscale est actif sur cet appareil.'
    : "L'app est arrêtée. Relance « Mon Budget » depuis le menu.";
}
