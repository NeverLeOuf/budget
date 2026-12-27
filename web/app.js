'use strict';
const contenu = $('#contenu');
let banques = null, autoFait = false, derniereLecture = 0;
const options = choisi => Object.entries(TYPES).map(([k, v]) => el('option', {value: k, selected: k === choisi}, v));
const devises = choisi => el('select', {name: 'devise'}, ['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'JPY', 'AUD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'CNY', 'HKD', 'SGD', 'NZD', 'KRW', 'INR', 'BRL', 'MXN', 'ZAR', 'ILS', 'THB'].map(d => el('option', {selected: d === choisi}, d)));
// Une lecture douteuse n'a rien changé : l'utilisateur décide, au vu des deux montants, de l'enregistrer ou de garder l'ancien solde.
async function trancher(message, ecarts, jeton) {
  const montant = c => c === null ? 'inconnu' : nf(c / 100, {minimumFractionDigits: 2, maximumFractionDigits: 2});  // montré même en mode discret : il faut le voir pour décider
  const lignes = ecarts.map(e => `${e.nom} : ${montant(e.avant)} avant, ${montant(e.apres)} lu maintenant.`);
  if (!confirm([message, ...lignes, '', 'Enregistrer quand même cette lecture ?'].join('\n'))) return null;
  const r = await envoyer('confirmer', {jeton});
  await charger();
  return r;
}
async function bilan(r, demander = true) {
  for (const l of demander ? r.bilan.filter(l => l.doute) : []) {  // pas de question pour une synchro que personne n'a lancée : l'alerte de l'accueil suffit
    const fait = await trancher(`${l.compte} : ${l.erreur}`, l.ecarts, l.doute);
    if (fait) { l.ajoutees = fait.ajoutees; delete l.erreur; }
  }
  const nouvelles = r.bilan.reduce((total, l) => total + (l.ajoutees || 0), 0), rates = r.bilan.filter(l => l.erreur);
  const fait = nouvelles ? `${nouvelles} nouvelle${nouvelles > 1 ? 's' : ''} opération${nouvelles > 1 ? 's' : ''}.` : 'Comptes à jour.';
  dire([rates.length < r.bilan.length ? fait : '',
    ...r.bilan.filter(l => l.ecartees).map(l => `${l.compte} : ${l.ecartees} opération(s) dans une autre devise que le compte, non comptée(s).`),
    ...rates.map(l => l.compte + ' : ' + l.erreur)].filter(Boolean).join('\n'));
}

const RUBRIQUES = [['', 'Mes comptes'], ['connexions', 'Banques et import'], ['appareils', 'Appareils et partage'], ['sauvegarde', 'Sauvegarde']];
const GENRES = [['courant', 'Comptes courants'], ['epargne', 'Épargne'], ['placement', 'Placements'], ['bien', 'Biens'], ['pret', 'Prêts']];
const solde = c => c.solde === null ? 'inconnu' : euros(c.solde);
const ecusson = c => el('i.ecusson', {'aria-hidden': 'true', 'data-banque': SIGLE[c.maison] || ''}, SIGLE[c.maison] || (c.maison || c.titre)[0].toUpperCase());
const sousTitre = c => [c.maison, c.fin && '··' + c.fin].filter(Boolean).join(' ');
const parGenre = rendre => GENRES.map(([g, nom]) => { const l = E.comptes.filter(c => c.type === g); return l.length ? carte(null, el('.entete', {}, el('h2', {}, el('i.pastille', {style: `background:var(--${{courant: 's1', epargne: 's3', placement: 's2', bien: 's4', pret: 'gris'}[g]})`}), nom), el('b.somme', {}, euros(l.reduce((a, c) => a + (c.solde || 0), 0)))), l.map(rendre)) : null; });
const partDe = c => c.part && c.part !== 100 && c.entier !== undefined ? `ta part, ${c.part} % de ${euros(c.entier)}` : '';
const ficheCompte = c => el('details.compte', {}, el('summary', {}, ecusson(c), el('div', {}, c.titre, el('small', {}, [sousTitre(c), partDe(c), enDevise(c)].filter(Boolean).join(' · '))), el('span.m', {}, solde(c))),
  el('p.doux', {}, [c.source === 'manuel' && c.solde_date && 'Saisi à la main le ' + jour(c.solde_date), c.source === 'web' && (c.solde_date ? 'Lu sur le site le ' + jour(c.solde_date) : 'Montant non donné par la banque'), c.source === 'titres' && 'Suit les cours de la page Bourse', c.devise !== 'EUR' && c.solde === null && c.origine !== null && `Taux de change ${c.devise} pas encore reçu : ce compte n’entre dans aucun total`, c.source === 'sync' && c.maj && 'Mis à jour le ' + jour(c.maj), c.source === 'sync' && !c.uid && 'à reconnecter'].filter(Boolean).join(' · ')),
  el('form.outils', {onsubmit: agir(async ev => { const f = ev.target.elements; await envoyer('compte', {id: c.id, nom: f.nom.value, type: f.type.value, solde: f.solde.value, part: f.part.value}); await charger(); })},
    el('label', {}, 'Nom', el('input', {name: 'nom', value: c.nom})), el('label', {}, 'Type', el('select', {name: 'type'}, options(c.type))),
    c.source === 'titres' ? el('input', {type: 'hidden', name: 'solde', value: ''}) : el('label', {}, 'Corriger le solde' + (c.devise === 'EUR' ? '' : `, en ${c.devise}`), el('input', {name: 'solde', inputMode: 'decimal', placeholder: 'ex. 1250,40'})),
    champ('part', {type: 'number', min: 1, max: 100, step: 1, value: c.part || 100, style: 'width:110px'}, 'Ta part, en %'), el('button.go', {}, 'Enregistrer')),
  el('p.doux', {}, 'Compte joint : avec 50 %, seule ta moitié entre dans ton patrimoine, ton budget et ton reste à vivre. Classe les versements de l’autre personne en « Virement interne », pour qu’ils ne comptent pas comme tes revenus.'),
  ['manuel', 'web'].includes(c.source) && el('button.lien', {onclick: agir(async () => { if (!confirm(`Supprimer « ${c.titre} » de l'app ?`)) return; await envoyer('supprimer', {id: c.id}); await charger(); })}, 'Supprimer ce compte'));
PAGES.comptes = arg => {
  if (!E.local) return [...comptesDistants(), E.heberge && !E.invite && mode === 'reel' && [mesAppareils(), E.cle && connecter(), etatDesSources()]];
  const vue = mode === 'demo' ? '' : arg, onglets = mode === 'demo' ? null : el('nav.sous-onglets', {ariaLabel: 'Rubriques des comptes'}, RUBRIQUES.map(([k, t]) => el('a', {href: '#comptes' + (k && '/' + k), ...(k === (vue || '') && {'aria-current': 'page'})}, t)));
  if (vue === 'connexions') return [tete('Comptes'), onglets, el('.etroit', {}, E.cle ? connecter() : cle(), etatDesSources(), el('h2.rayon', {}, 'Sans connexion à la banque'), replier('Saisir un solde à la main', 'Pour un livret, un PEA ou un prêt que l’app ne sait pas lire', ajouter()), replier('Importer un fichier CSV', 'La solution de secours, depuis le site de ta banque', importer()))];
  if (vue === 'appareils') return [tete('Comptes'), onglets, el('.etroit', {}, mesAppareils(), relais())];
  if (vue === 'sauvegarde') return [tete('Comptes'), onglets, el('.etroit', {}, sauvegardes())];
  if (!E.comptes.length) return [tete('Comptes'), onglets, carte(null, el('p.doux', {}, 'Aucun compte. Commence par « Banques et import ».'))];
  return [tete('Comptes'), onglets, el('.principal', {}, el('div', {}, parGenre(ficheCompte)),
    el('div', {}, mode === 'demo' ? carte(null, el('p', {}, 'Passe sur « Mes données » pour connecter une vraie banque.')) : miseAJour(), prets()))];
};
// Un réglage replié : son titre et à quoi il sert, le formulaire au clic.
const replier = (titre, role, bloc) => { bloc.querySelector('h2')?.remove(); return el('details.replie', {}, el('summary', {}, el('span', {}, titre, el('small', {}, role))), bloc); };
const comptesDistants = () => [tete('Comptes', mode === 'reel' && !E.invite && el('button.go', {onclick: agir(async () => { const r = await envoyer('sync'); await charger(); await bilan(r); }, 'Synchronisation…')}, 'Synchroniser')),
  el('.etroit', {}, parGenre(c => el('.compte-l', {}, ecusson(c), el('div', {}, c.titre, el('small', {}, [sousTitre(c), partDe(c)].filter(Boolean).join(' · '))), el('span.m', {}, solde(c)))),
  carte('Cet appareil', el('p.doux', {}, E.invite ? 'On t’a partagé ces comptes en lecture seule : tu peux tout consulter, rien modifier.' : E.heberge ? 'Les livrets, le PEA et les prêts se lisent depuis Mon Budget sur le PC fixe, qui envoie ensuite les soldes ici.' : 'L’ajout d’une banque et la lecture des livrets, du PEA et des prêts se font sur le PC fixe : ta connexion à la banque reste là-bas.'),
    el('button.sec', {onclick: agir(async () => { if (confirm('Dissocier cet appareil ? Il faudra un nouveau code pour revenir.')) { await envoyer('dissocier'); location.reload(); } })}, 'Dissocier cet appareil')))];

const copier = c => el('.commande', {}, el('code', {}, c), el('button.sec', {onclick: async () => { await navigator.clipboard.writeText(c); dire('Commande copiée.'); }}, 'Copier'));
function mesAppareils() {
  const zone = el('div'), ETAPES = [['absent', 'Installer Tailscale'], ['arrete', 'Se connecter'], ['ferme', 'Partager l’app'], ['pret', 'Associer tes appareils']];
  const ETATS = {
    absent: () => [el('p', {}, 'Installe Tailscale sur ce PC. Il crée un réseau privé et chiffré entre tes appareils, sans rien ouvrir sur Internet. La commande affiche un lien pour te connecter.'), copier('sudo pacman -S tailscale && sudo systemctl enable --now tailscaled && sudo tailscale up')],
    arrete: () => [el('p', {}, 'Connecte ce PC à ton compte Tailscale. La commande affiche un lien à ouvrir.'), copier('sudo systemctl enable --now tailscaled && sudo tailscale up')],
    ferme: () => [el('p', {}, 'Partage l’app avec tes appareils, et seulement eux. Si un lien s’affiche, ouvre-le pour activer le HTTPS.'), copier(`sudo tailscale serve --bg ${location.port}`)],
    pret: d => [el('p', {}, 'Tout est prêt. Installe Tailscale sur l’iPhone ou le Mac avec le même compte, puis associe l’appareil.'), el('button.go', {onclick: agir(async () => jumeler(d, await envoyer('code', {mode: 'reel'})))}, 'Associer un appareil'), inviter(d)]};
  const jumeler = (d, r, qui) => zone.replaceChildren(el('.jumelage', {}, r.qr ? el('img', {src: r.qr, alt: 'QR code à scanner', width: 190, height: 190}) : null,
    el('div', {}, qui && el('strong', {}, `Invitation pour ${qui}`), el('p', {}, 'iPhone : scanne ce code avec l’appareil photo. Mac : ouvre ', el('code', {}, d.adresse), ' puis tape le code.'), el('.geant', {}, r.code.slice(0, 4) + ' ' + r.code.slice(4)),
      el('p.doux', {}, 'Valable 10 minutes. Sur iPhone : Partager, puis « Sur l’écran d’accueil ». L’icône redemandera ce même code une fois.'), el('button.sec', {onclick: () => dessiner()}, 'Terminé'))));
  // Partage : l'invité voit les comptes cochés, et rien d'autre. Le tri se fait sur le serveur.
  const inviter = d => d.comptes.length ? el('details.partage', {}, el('summary', {}, 'Partager des comptes avec quelqu’un'),
    el('p.doux', {}, 'Cette personne verra le solde et les opérations des comptes cochés, sans pouvoir rien modifier. Tes autres comptes, tes notes, tes objectifs et tes titres restent invisibles pour elle.'),
    el('form', {onsubmit: agir(async ev => { const f = ev.target, qui = f.elements.personne.value.trim(), comptes = [...f.querySelectorAll('input[type=checkbox]:checked')].map(x => x.value);
      if (!comptes.length) throw Error('Coche au moins un compte à partager.'); jumeler(d, await envoyer('code', {mode: 'reel', personne: qui, comptes}), qui); })},
      champ('personne', {required: true, maxLength: 40, placeholder: 'ex. Alex'}, 'Son prénom'),
      el('fieldset', {}, el('legend', {}, 'Comptes à montrer'), d.comptes.map(([id, nom]) => el('label.coche-l', {}, el('input', {type: 'checkbox', value: id}), nom))), el('button.go', {}, 'Créer l’invitation')),
    el('p.doux', {}, 'Elle a besoin de Tailscale sur son appareil : partage-lui cette machine depuis ', el('a', {href: 'https://login.tailscale.com/admin/machines', target: '_blank', rel: 'noreferrer'}, 'ta console Tailscale'), ' (bouton Share), avant de lui donner le code.')) : null;
  zone.append(plusTard(lireNeuf('/api/appareils'), d => [el('ol.etapes', {}, ETAPES.map(([k, t], i) => { const ici = ETAPES.findIndex(x => x[0] === d.etat); return el('li', {className: i < ici ? 'fait' : i === ici ? 'ici' : '', ...(i === ici && {'aria-current': 'step'})}, el('b', {}, i < ici ? '✓' : i + 1), t); })), ...ETATS[d.etat](d), d.etat !== 'pret' ? el('button.lien', {onclick: () => dessiner()}, 'C’est fait, vérifier') : null,
    d.appareils.length ? el('ul.liste', {style: 'margin-top:12px'}, d.appareils.map(a => el('li', {}, el('div', {}, a.nom, el('small', {}, `${a.partage ? `lecture seule : ${a.partage.join(', ') || 'plus aucun compte'} · ` : ''}associé le ${jour(a.cree)}, vu le ${jour(a.vu)}`)), el('button.lien', {onclick: agir(async () => { if (confirm(`Retirer l’accès à « ${a.nom} » ?`)) { await envoyer('appareil-supprimer', {mode: 'reel', id: a.id}); dessiner(); } })}, 'Retirer')))) : null,
    !d.permanent ? [el('p.doux', {style: 'margin-top:12px'}, 'L’app s’arrête 30 minutes après la dernière visite. Pour la consulter à tout moment depuis tes appareils, lance-la à chaque ouverture de session avec cette commande :'), copier(`systemctl --user enable --now "${d.service}"`)] : null], 110));
  return carte('iPhone, Mac et autres appareils', zone);
}
function sauvegardes() {
  const zone = el('div'), choisir = (dossier, texte) => agir(async ev => { const r = await envoyer('sauvegarde', {dossier: dossier ?? ev.target.elements.dossier.value}); zone.replaceChildren(...voir(r)); dire(texte); }, 'Copie…');
  const voir = d => [carte('Sur ce PC', el('p', {}, d.derniere ? `Dernière copie le ${jour(d.derniere, LONG)}. L’app en fait une par jour.` : 'La première copie se fait dans les minutes qui suivent l’ajout d’un compte.'),
      el('p.doux', {}, 'Elle garde les 14 dernières, puis une par mois pendant un an, dans ', el('code', {}, d.ici), '. Ces copies protègent d’une erreur, pas d’une panne du disque.')),
    carte('Sur un autre disque', d.dehors ? [el('p', {}, d.dehors_derniere ? `Dernière copie le ${jour(d.dehors_derniere, LONG)} dans ` : 'Disque non branché, ou copies retirées : ', el('code', {}, d.dehors)),
        d.meme_disque ? el('p.moins', {}, 'Ce dossier est sur le même disque que tes données : il ne protège pas d’une panne.') : null,
        el('p.doux', {}, 'Une copie s’y ajoute chaque jour où l’app est ouverte et le disque branché.')]
      : el('p', {}, 'Indique un dossier sur une clé USB ou un second disque : l’app y copiera tes données chaque jour.'),
      el('form.outils', {onsubmit: choisir(null, 'Copie faite et vérifiée.')}, champ('dossier', {required: true, value: d.dehors, size: 36, placeholder: '/run/media/toi/MA_CLE'}, 'Chemin du dossier'), el('button.go', {}, 'Copier maintenant')),
      d.dehors ? el('button.lien', {onclick: choisir('', 'L’app n’y copiera plus rien. Les copies déjà faites restent.')}, 'Ne plus utiliser ce dossier') : null,
      el('p.doux', {}, 'La copie contient tes comptes en clair : garde ce disque en lieu sûr. Si le dossier est synchronisé avec un service en ligne, tes données y partiront aussi.'))];
  zone.append(plusTard(lireNeuf('/api/sauvegarde'), voir)); return zone;
}
const cle = () => el('section', {}, el('h2', {}, 'Activer la synchro automatique'),
  el('p', {}, 'Elle passe par Enable Banking, un service européen agréé, gratuit pour tes propres comptes. L’accès sert uniquement à lire tes comptes, et tu saisis ton mot de passe sur le site de ta banque, jamais ici.'),
  el('ol', {}, el('li', {}, 'Crée un compte sur ', el('a', {href: 'https://enablebanking.com/sign-in/', target: '_blank', rel: 'noreferrer'}, 'enablebanking.com'), ', puis ouvre API applications.'),
    el('li', {}, 'Ajoute une application en mode Production. Adresse de retour : ', el('code', {}, 'https://localhost/retour')),
    el('li', {}, 'Un fichier .pem se télécharge : c’est ta clé. Ne l’envoie à personne.'),
    el('li', {}, 'Sur la fiche de l’application, choisis « Activate by linking accounts » et relie chacun de tes comptes.'),
    el('li', {}, 'Reviens ici avec l’identifiant de l’application et le fichier.')),
  el('form.outils', {onsubmit: agir(async ev => { const f = ev.target.elements; await envoyer('cle', {app_id: f.app.value, pem: await f.pem.files[0].text()}); await charger(); dire('Clé enregistrée sur ce PC.'); })},
    el('label', {}, 'Identifiant de l’application', el('input', {name: 'app', required: true, size: 36})), el('label', {}, 'Fichier .pem', el('input', {name: 'pem', type: 'file', accept: '.pem', required: true})), el('button.go', {}, 'Enregistrer')));

function connecter() {
  const choix = el('select', {id: 'banque', required: true}, (banques || []).map(b => el('option', {value: b.nom}, b.nom + (b.beta ? ' (bêta)' : ''))));
  return el('section', {}, el('h2', {}, 'Connecter ou reconnecter une banque'),
    E.sessions.length ? el('ul.liste.connectees', {}, E.sessions.map(x => { const ok = Date.parse(x.fin) > Date.now(); return el('li', {}, el('div', {}, x.banque, el('small', {}, `accès jusqu’au ${jour(x.fin, LONG)}`)), el('span', {className: 'verdict ' + (ok ? 'bon' : 'mauvais')}, el('i', {}, ok ? '✓' : '!'), ok ? 'Connectée' : 'À reconnecter')); })) : null,
    el('.pas', {}, el('b', {}, '1'), el('div', {}, el('strong', {}, 'Choisis ta banque et valide sur son site'), banques ? el('form.outils', {onsubmit: agir(async () => { const f = window.open('', '_blank'); try { const r = await envoyer('connexion', {banque: choix.value}); if (f) { f.opener = null; f.location = r.url; } else location = r.url; } catch (e) { f?.close(); throw e; } }, 'Ouverture…')},
      el('label', {}, 'Banque', choix), el('button.go', {}, 'Ouvrir le site de la banque'))
      : el('button.go', {onclick: agir(async () => { banques = await lire('/api/banques'); dessiner(); }, 'Chargement…')}, 'Voir les banques disponibles'))),
    el('.pas', {}, el('b', {}, '2'), el('div', {}, el('strong', {}, 'Colle l’adresse de la page qui ne se charge pas'), el('p.doux', {}, 'C’est normal qu’elle ne s’affiche pas : seule son adresse compte. Copie-la en entier.'),
    el('form.outils', {onsubmit: agir(async ev => { const r = await envoyer('retour', {adresse: ev.target.elements.adresse.value}); await charger(); await bilan(r); }, 'Récupération…')},
      el('label', {}, 'Adresse de retour', el('input', {name: 'adresse', required: true, autocomplete: 'off', size: 40, placeholder: 'https://localhost/retour?…'})), el('button.go', {}, 'Terminer')))),
    el('details', {}, el('summary', {}, 'Changer de clé Enable Banking'), cle()));
}
const SG = 'Les conditions de SG limitent la lecture automatique de ses pages, et la banque pourrait bloquer ton accès en ligne. L’app lit la liste de tes comptes une fois, juste après ta connexion.\n\nContinuer ?';
const lireSite = (site, nom) => agir(async () => {
  if (site === 'sg' && !confirm(SG)) return;
  let r;
  try { r = await envoyer('epargne', {site}); } catch (e) { await charger(); throw e; }  // l'état de cette banque a pu changer
  await charger();
  if (r.doutes) {
    const [d] = r.doutes;
    r = await trancher(d.message, d.ecarts, d.jeton);
    if (!r) return dire('Rien n’a été modifié : tes derniers soldes sont gardés.');
  }
  dire([r.comptes.length ? 'Soldes mis à jour : ' + r.comptes.join(', ') + '.' : 'Connexion réussie, mais aucun solde d’épargne ou de placement trouvé chez ' + nom + '.',
    r.sans.length ? 'Montant non donné par la banque : ' + r.sans.join(', ') + '. Clique sur le compte pour le saisir.' : '',
    r.absents?.length ? `${nom} ne montre plus : ${r.absents.join(', ')}. Le dernier solde est gardé ; supprime le compte si tu l’as fermé.` : '',
    r.relais ? 'Enregistré sur ce PC, mais pas envoyé : ' + r.relais : ''].filter(Boolean).join('\n'));
}, 'Connecte-toi…');

// ---------- État des sources ----------
const ETATS = {format: 'Lecture en panne', acces: 'À reconnecter', douteux: 'À vérifier', reseau: 'Ne répond pas', limite: 'En pause', panne: 'En échec'};
const etatSource = s => {
  const ok = !s.echecs, heure = t => jour(t) + (t.length > 10 ? ` à ${t.slice(11, 16).replace(':', ' h ')}` : '');
  return el('li', {}, el('div', {}, s.nom, el('small', {}, s.succes ? `dernière lecture réussie le ${heure(s.succes)}` : 'aucune lecture réussie pour l’instant'), ok ? null : el('small', {}, s.message[0].toUpperCase() + s.message.slice(1))),
    el('span', {className: 'verdict ' + (ok ? 'bon' : 'mauvais')}, el('i', {}, ok ? '✓' : '!'), ok ? 'Fonctionne' : ETATS[s.genre] || ETATS.panne));
};
function etatDesSources() {
  const l = E.sources ? [...E.sources.banques, ...E.sources.marches] : [];
  return l.length ? el('section', {}, el('h2', {}, 'État des connexions'), el('ul.liste.connectees', {}, l.map(etatSource)),
    el('p.doux', {}, 'Quand une source tombe en panne ou donne un montant peu crédible, l’app garde tes derniers soldes.')) : null;
}
const miseAJour = () => { const sync = E.comptes.filter(c => c.source === 'sync'), dates = sync.map(c => c.maj).filter(Boolean).sort(); return el('section', {}, el('h2', {}, 'Mettre à jour'),
  sync.length ? el('.entete.bloc', {}, el('div', {}, el('strong', {}, 'Comptes courants'), el('small', {}, dates.length ? `automatique · ${jour(dates.at(-1))}` : 'automatique')), el('button.go', {onclick: agir(async () => { const r = await envoyer('sync'); await charger(); await bilan(r); }, 'En cours…')}, 'Synchroniser')) : null,
  el('h3', {}, 'Livrets, PEA et prêts'),
  el('ul.liste', {}, [['bourso', 'BoursoBank', 'Livrets, placements et prêts'], ['fortuneo', 'Fortuneo', 'PEA, placements et livrets'], ['sg', 'Société Générale', 'Livrets, placements et prêts']].map(([k, nom, quoi]) => {
    const lus = E.comptes.filter(c => c.source === 'web' && c.id.startsWith(`web:${k}:`)), dernier = lus.map(c => c.solde_date).filter(Boolean).sort().at(-1);
    return el('li', {}, el('div', {}, el('strong', {}, nom), el('small', {}, lus.length ? `${lus.length} compte${lus.length > 1 ? 's' : ''}${dernier ? ' · ' + jour(dernier) : ''}` : quoi)), el('button.sec', {onclick: lireSite(k, nom)}, 'Actualiser')); })),
  el('p.doux', {style: 'margin-top:12px'}, 'Une fenêtre s’ouvre sur le site de la banque : connecte-toi, l’app lit les soldes puis la referme. Ton mot de passe n’est ni lu ni enregistré. Tu as 6 minutes.')); };
const relais = () => el('section', {}, el('h2', {}, 'App hébergée'), E.relais ? el('p', {}, 'Les soldes lus sur ce PC sont aussi envoyés à ', el('a', {href: E.relais}, 'ton app hébergée'), '.')
  : el('p.doux', {}, 'Si tu installes l’app sur un serveur, relie-la ici : les livrets, le PEA et les prêts lus sur ce PC y seront envoyés.'),
  el('details', {}, el('summary', {}, E.relais ? 'Changer de serveur' : 'Relier'), el('form.outils', {onsubmit: agir(async ev => { const f = ev.target.elements; await envoyer('relais', {adresse: f.adresse.value, code: f.code.value}); await charger(); dire('App hébergée reliée.'); }, 'Vérification…')},
    champ('adresse', {required: true, placeholder: 'https://budget.….ts.net'}, 'Adresse'), champ('code', {required: true, inputMode: 'numeric', placeholder: '1234 5678'}, 'Code à 8 chiffres'), el('button.go', {}, 'Relier'))));
const ajouter = () => el('section', {}, el('h2', {}, 'Ajouter un livret, un PEA ou un prêt'),
  el('p.doux', {}, 'L’accès gratuit des banques ne donne que les comptes courants. Saisis ici les soldes que l’app ne sait pas lire : un rappel s’affiche quand un solde a plus d’un mois.'),
  el('form.outils', {onsubmit: agir(async ev => { const f = ev.target.elements; await envoyer('ajouter', {nom: f.nom.value, banque: f.banque.value, type: f.type.value, solde: f.solde.value, devise: f.devise.value}); await charger(); dire('Compte ajouté.'); })},
    el('label', {}, 'Nom', el('input', {name: 'nom', required: true, placeholder: 'ex. Livret A'})), el('label', {}, 'Banque', el('input', {name: 'banque', placeholder: 'ex. SG'})),
    el('label', {}, 'Type', el('select', {name: 'type'}, options('epargne'))), el('label', {}, 'Solde (ou reste à rembourser)', el('input', {name: 'solde', required: true, inputMode: 'decimal', placeholder: 'ex. 1250,40'})), el('label', {}, 'Devise', devises('EUR')), el('button.go', {}, 'Ajouter')));
function importer() {
  const qui = el('select', {name: 'compte', onchange: () => { nom.hidden = !!qui.value; }}, el('option', {value: ''}, 'Nouveau compte'), E.comptes.map(c => el('option', {value: c.id}, `${c.banque} ${c.nom}`.trim())));
  const nom = el('label', {}, 'Nom du compte', el('input', {name: 'nom', placeholder: 'ex. Compte SG'}));
  return el('section', {}, el('h2', {}, 'Importer un fichier CSV'), el('p.doux', {}, 'Solution de secours, à télécharger depuis le site web de ta banque. Les opérations déjà connues ne sont pas ajoutées deux fois.'),
    el('form.outils', {onsubmit: agir(async ev => { const f = ev.target.elements; const o = new Uint8Array(await f.fichier.files[0].arrayBuffer()); let s = ''; for (const x of o) s += String.fromCharCode(x);
      const r = await envoyer('csv', {contenu: btoa(s), compte: f.compte.value, nom: f.nom.value, solde: f.solde.value}); mois = ''; await charger();
      dire(`${r.ajoutees} opération(s) ajoutée(s), ${r.deja} déjà connue(s)${r.ignorees ? `, ${r.ignorees} ligne(s) illisible(s)` : ''}.`); }, 'Import…')},
      el('label', {}, 'Fichier', el('input', {name: 'fichier', type: 'file', accept: '.csv,.txt,.tsv', required: true})), el('label', {}, 'Vers', qui), nom,
      el('label', {}, 'Solde actuel', el('input', {name: 'solde', inputMode: 'decimal', placeholder: 'ex. 1250,40'})), el('button.go', {}, 'Importer')));
}


// ---------- Association d'un appareil ----------
function associerEcran() {
  document.body.classList.add('seul'); document.title = 'Associer · Mon Budget';
  const code = /^#associer\/(\d{8})$/.exec(location.hash)?.[1] || '', appareil = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Appareil';
  if (contenu.querySelector('#association')) return;
  contenu.replaceChildren(el('h1', {}, 'Associer cet appareil'), carte(null, el('p', {}, 'Ouvre Mon Budget sur un appareil déjà associé (ou sur le PC fixe), puis Comptes, puis « Associer un appareil ». Pour une app hébergée, le premier code s’affiche à la fin de l’installation.'),
    el('form.outils', {id: 'association', onsubmit: agir(async ev => { const f = ev.target.elements; await envoyer('associer', {code: f.code.value, nom: f.nom.value}); location.replace('/'); }, 'Vérification…')},
      champ('code', {required: true, inputMode: 'numeric', value: code, placeholder: '1234 5678', autocomplete: 'one-time-code'}, 'Code à 8 chiffres'), champ('nom', {value: appareil + (navigator.standalone ? ' (icône)' : '')}, 'Nom de l’appareil'), el('button.go', {}, 'Associer'))));
}

// ---------- Recherche partout (Ctrl K) ----------
const palette = $('#palette');
function ouvrirPalette() {
  if (palette.open || !E) return;
  const aller = h => () => { location.hash = h; }, simple = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const fixes = [...[...document.querySelectorAll('#onglets a:not([hidden])')].map(a => [a.textContent.trim(), 'Page', aller(a.hash), a.hash.slice(1)]), ['Connecter une banque, importer un fichier', 'Page', aller('comptes/connexions')], ['iPhone, Mac et autres appareils', 'Page', aller('comptes/appareils')], ...(E.local ? [['Sauvegarder mes données', 'Page', aller('comptes/sauvegarde')]] : []), ['Trier mes dépenses', 'Page', aller('trier')],
    ...Object.entries(OUTILS).map(([k, o]) => [o[0], 'Outil · ' + o[1], aller('outils/' + k)]), [masque ? 'Afficher les montants' : 'Masquer les montants', 'Action', () => $('#masquer').click()], [mode === 'demo' ? 'Voir mes données' : 'Voir l’exemple', 'Action', () => basculer(mode === 'demo' ? 'reel' : 'demo')],
    ...E.categories.map(c => [c, 'Catégorie', aller('operations/' + encodeURIComponent(c))])]
    .filter(f => !E.invite || f[1] === 'Catégorie' || f[0].endsWith('les montants') || f[1] === 'Page' && POUR_INVITE.includes(f[3]));
  let n = 0, minuteur, l = [], pos = 0;
  const liste = el('ul', {role: 'listbox', id: 'resultats'}), champ0 = el('input', {type: 'search', placeholder: 'Une page, un outil, une dépense, une action…', ariaLabel: 'Rechercher', autocomplete: 'off', role: 'combobox', 'aria-controls': 'resultats', 'aria-expanded': 'true',
    oninput: () => { voir(); }, onkeydown: ev => {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); if (l.length) viser((pos + (ev.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length); }
      if (ev.key === 'Enter') { ev.preventDefault(); l[pos] && choisir(l[pos]); } }});
  const choisir = x => { palette.close(); x[2](); };
  const viser = i => { pos = i; [...liste.children].forEach((e, j) => e.setAttribute('aria-selected', j === i)); liste.children[i]?.scrollIntoView({block: 'nearest'}); champ0.setAttribute('aria-activedescendant', l.length ? 'r' + i : ''); };
  const poser = x => { l = x; liste.replaceChildren(...(l.length ? l.map((r, i) => el('li', {role: 'option', id: 'r' + i, onclick: () => choisir(r), onpointermove: () => { if (pos !== i) viser(i); }}, el('span', {}, r[0]), el('small.doux', {}, r[1]))) : [el('li.doux', {}, 'Rien trouvé.')])); viser(0); };
  const voir = () => { const brut = champ0.value.trim(), q = simple(brut), moi = ++n; clearTimeout(minuteur);
    const pages = fixes.filter(f => simple(f[0] + ' ' + f[1]).includes(q)).slice(0, q ? 6 : 9); poser(pages);
    if (q.length > 1) minuteur = setTimeout(() => {
      const plus = (p, f) => p.then(d => { if (moi === n && palette.open) { const garde = pos, neuf = f(d); if (neuf.length) { poser([...l, ...neuf]); viser(garde); } } }).catch(() => {});
      plus(lire(`/api/operations?mode=${mode}&q=${encodeURIComponent(brut)}&cat=&sens=`), d => d.operations.slice(0, 5).map(o => [o.nom, `Opération · ${court(o.date)} · ${euros(o.montant)}`, () => { rechercheOp = brut; sensOp = ''; location.hash === '#operations' ? dessiner() : location.hash = 'operations'; }]));
      if (!E.invite) plus(lire('/api/chercher?q=' + encodeURIComponent(brut)), d => d.slice(0, 4).map(t => [t.nom, `${t.genre} · ${t.place}`, () => allerTitre(t)]));
    }, 200); };
  palette.replaceChildren(champ0, liste); voir(); palette.showModal(); champ0.focus();
}
palette.addEventListener('click', ev => { if (ev.target === palette) palette.close(); });
$('#chercher').onclick = $('#plus').onclick = ouvrirPalette;
addEventListener('keydown', ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); ouvrirPalette(); }
  // « / » : aller au champ de recherche de la page.
  else if (ev.key === '/' && !ev.ctrlKey && !palette.open && !ev.target.closest?.('input,select,textarea')) { const c = contenu.querySelector('input[type=search]'); if (c) { ev.preventDefault(); c.focus(); c.select(); } } });

// ---------- Navigation ----------
const MERE = {trier: 'operations'}, POUR_INVITE = ['accueil', 'operations', 'budget', 'flux', 'comptes'];
const urlEtat = m => `/api/etat?mode=${mode}&mois=${m}`;
async function charger(discret) {
  const e = await lireNeuf(urlEtat(mois)); memoire.set(urlEtat(e.mois), {t: Date.now(), d: e}); E = e; if (E.invite) mode = 'reel'; mois = E.mois; derniereLecture = Date.now();
  if (!discret) dessiner(); // sinon la page en cours garde son état
}
let relache;
function dessiner() {
  const [p, ...arg] = location.hash.slice(1).split('/'), page = PAGES[p] && (!E.invite || POUR_INVITE.includes(p)) ? p : 'accueil', onglet = MERE[page] || page, haut = scrollY;
  document.body.classList.remove('seul'); document.body.classList.toggle('invite', !!E.invite);
  document.querySelectorAll('#onglets a').forEach(a => { a.hidden = !!E.invite && !POUR_INVITE.includes(a.hash.slice(1)); });
  document.querySelectorAll('#onglets a').forEach(a => a.hash === '#' + onglet ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  const m = $('#masquer'); m.setAttribute('aria-pressed', masque); m.querySelector('span').textContent = masque ? 'Afficher les montants' : 'Masquer les montants'; m.setAttribute('aria-label', m.querySelector('span').textContent);
  cacherBulle();
  const blocs = [E.relais && mode === 'reel' && el('p.doux', {}, 'Copie locale de ton PC. ', el('a', {href: E.relais}, 'Ouvrir l’app hébergée, toujours à jour')), mode === 'demo' && !['actus', 'outils'].includes(page) && el('p.doux', {}, 'Comptes fictifs, cours réels. ', el('button.lien', {onclick: () => basculer('reel')}, 'Voir mes données')), ...PAGES[page](arg.join('/'))].flat(2).filter(Boolean);
  contenu.style.minHeight = contenu.offsetHeight + 'px'; // la page ne remonte pas pendant qu'on la remplace
  contenu.replaceChildren(...blocs); if (scrollY !== haut) scrollTo(0, haut);
  clearTimeout(relache); relache = setTimeout(() => { contenu.style.minHeight = ''; }, 700);
  document.querySelector('#onglets a[aria-current]')?.scrollIntoView?.({block: 'nearest', inline: 'nearest'});
  document.title = (page === 'accueil' ? '' : (contenu.querySelector('h1')?.textContent || '') + ' · ') + 'Mon Budget';
}
// Chaque page retient sa position : « Précédent » ramène exactement où on était.
history.scrollRestoration = 'manual';
let poseY; const calme = matchMedia('(prefers-reduced-motion:reduce)');
addEventListener('scroll', () => { clearTimeout(poseY); poseY = setTimeout(() => { history.replaceState({y: scrollY}, ''); }, 200); }, {passive: true});
addEventListener('hashchange', () => { clearTimeout(poseY); if (!E) return; const y = history.state?.y || 0; dire(''); contenu.style.minHeight = ''; dessiner(); if (!y) contenu.style.minHeight = ''; scrollTo(0, y); if (!calme.matches) contenu.animate({opacity: [.35, 1]}, {duration: 110, easing: 'ease-out'}); });
// Cacher les montants : un geste, sur toutes les pages, gardé d'une ouverture à l'autre.
$('#masquer').onclick = () => { masque = !masque; localStorage.masque = masque ? '1' : ''; if (E) dessiner(); };
addEventListener('keydown', ev => { if (ev.key.toLowerCase() === 'm' && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !palette.open && !ev.target.closest?.('input,select,textarea')) $('#masquer').click(); });
$('#modes').onclick = ev => basculer(ev.target.dataset.mode);
async function basculer(m) { if (!m || m === mode) return; mode = localStorage.mode = m; mois = ''; suggestions = {}; passes.clear(); dire(''); try { await charger(); await synchroAuto(); } catch (e) { dire(panne(e)); } }
// Synchro à l'ouverture si la dernière date de plus de 6 h (les banques limitent à environ 4 par jour).
async function synchroAuto() {
  if (autoFait || mode !== 'reel' || E.relais || E.invite) return; // hébergée : c'est le serveur qui synchronise
  autoFait = true;
  const l = E.comptes.filter(c => c.source === 'sync' && c.uid);
  if (!l.some(c => !c.maj || Date.now() - new Date(c.maj) > 6 * 3600e3)) return;
  dire('Synchronisation en cours…');
  try { const r = await envoyer('sync'); await charger(); await bilan(r, false); } catch (e) { dire(panne(e)); }
}
// Prépare les pages lourdes pendant que rien ne se passe, une à la fois.
async function preparer() {
  const i = E.tous_mois.indexOf(E.mois), voisins = [E.tous_mois[i + 1], E.tous_mois[i - 1]].filter(Boolean).map(urlEtat);
  for (const u of [...voisins, `/api/flux?mode=${mode}&periode=${periode}&mois=${E.mois}`, ...(E.invite ? [] : ['/api/marches', '/api/actus', '/api/titres?mode=' + mode])]) {
    await new Promise(r => (window.requestIdleCallback || setTimeout)(r)); try { await lire(u); } catch (e) { return; }
  }
}
setInterval(() => { if (!document.hidden) fetch('/api/vivant').catch(() => {}); }, 5 * 60e3); // garde l'app éveillée tant que la page est ouverte
// De retour sur l'app après une pause : données fraîches, sauf si une saisie est en cours.
document.addEventListener('visibilitychange', () => { if (!document.hidden && E && Date.now() - derniereLecture > 10 * 60e3 && !/INPUT|SELECT/.test(document.activeElement?.tagName)) { oublier(); charger().catch(e => dire(panne(e))); } });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
charger().then(() => { preparer(); return synchroAuto(); }).catch(e => { if (!(e instanceof NonAssocie)) { dire(panne(e)); if (!E) contenu.replaceChildren(el('h1', {}, 'Connexion impossible'), carte(null, el('p', {}, panne(e)), el('button.go', {onclick: () => location.reload()}, 'Réessayer'))); } });
