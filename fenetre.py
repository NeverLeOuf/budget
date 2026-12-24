"""Lecture des soldes d'épargne dans une fenêtre où l'utilisateur se connecte lui-même.

Ce module ne remplit aucun champ, ne lit aucun mot de passe et ne clique nulle part.
Il attend que la liste des comptes soit affichée, lit noms et soldes, puis ferme.
Le navigateur est piloté par un canal privé (pipe) : aucun port n'est ouvert.
"""
import fcntl
import json
import os
import re
import select
import shutil
import signal
import subprocess
import time

import base
from banque import Erreur, centimes

# Helium en dernier : son uBlock intégré retient les pages 30 s ou plus sur un profil séparé.
NAVIGATEURS = ("brave-origin", "brave", "chromium", "google-chrome-stable", "helium-browser", "helium")
ATTENTE = 6 * 60
FERMEE = "La fenêtre a été fermée avant la lecture des soldes."

# Structure de la page repérée grâce au projet Picsou Finance et à azerpas/bourso-api.
LIRE_BOURSO = r"""(async () => {
  if (location.origin !== ORIGINE) return null;
  const SECTIONS = {savings: 'epargne', trading: 'placement', insurance: 'placement', assurance: 'placement', loan: 'pret'};
  const choix = ['bank', ...Object.keys(SECTIONS)].map(s => `[data-summary-${s}]`).join();
  let doc = document;
  if (!doc.querySelector(choix)) {
    // Connecté, mais sur une autre page : demander la liste, une seule fois par page.
    if (/^\/(connexion|securisation)/.test(location.pathname) || document.querySelector('input[type=password]')
        || document.readyState !== 'complete') return null;
    if (window.__budget !== undefined) return window.__budget;
    window.__budget = null;
    const r = await fetch('/dashboard/liste-comptes?rumroute=dashboard.new_accounts&_hinclude=1');
    if (!r.ok || r.redirected) return null;
    doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    if (!doc.querySelector(choix)) return null;
  }
  const texte = n => (n ? n.textContent : '').replace(/\s+/g, ' ').trim();
  const comptes = [];
  for (const [s, type] of Object.entries(SECTIONS))
    for (const a of doc.querySelectorAll(`[data-summary-${s}] a.c-info-box__link-wrapper`)) {
      const l = a.querySelector('.c-info-box__account-label');
      comptes.push({type, nom: texte(l), solde: texte(a.querySelector('.c-info-box__account-balance')),
        banque: texte(a.querySelector('.c-info-box__account-sub-label')), id: l ? l.dataset.accountLabel || '' : ''});
    }
  if (doc !== document) window.__budget = comptes;
  return comptes;
})()"""

# Fortuneo : une fois l'écran de connexion passé, la page demande la liste de tes comptes comme elle le fait
# pour son propre affichage. Seuls le type et le solde sortent de la page : ni nom, ni numéro, ni jeton.
LIRE_FORTUNEO = r"""(async () => {
  if (location.origin !== ORIGINE || document.readyState !== 'complete') return null;
  const env = window.ENV_CONFIG;
  if (!env?.apigeeUrl || !env.apigeeApiKey) return null;
  if ([...document.querySelectorAll('input[type=password], input[autocomplete=one-time-code]')].some(e => e.getClientRects().length)) return {etat: 'connexion pas terminée'};
  if (window.__mbRes) return window.__mbRes;
  if (Date.now() - (window.__mbLu || 0) < 8000) return {etat: window.__mbEtat || 'lecture en cours'};
  window.__mbLu = Date.now();
  const fin = e => { window.__mbEtat = e; return {etat: e}; };
  const TYPES = {'financialPortfolio.shareSavingsPlan': 'placement', 'financialPortfolio.ordinarySecurities': 'placement', 'financialPortfolio.lifeInsurance': 'placement',
    'financialPortfolio.retirementSavingsPlan': 'placement', 'financialPortfolio.mortgages': 'pret', 'banking.savings': 'epargne'};
  const bloc = k => { const s = k.endsWith('mortgages') ? 'remainingCapital' : 'balance'; return `${k.split('.')[1]} { accounts { id label type { label value } ... @defer { ${s} { amount currency } } } }`; };
  const cles = Object.keys(TYPES), partie = h => `${h} { ${cles.filter(k => k.startsWith(h + '.')).map(bloc).join(' ')} }`;
  let texte;
  try {
    const r = await fetch(env.apigeeUrl + '/account-items-bff/graphql', {method: 'POST', credentials: 'include', signal: AbortSignal.timeout(30000),
      headers: {apikey: env.apigeeApiKey, accept: 'multipart/mixed;deferSpec=20220824,application/json', 'content-type': 'application/json'},
      body: JSON.stringify({operationName: 'Equipment', variables: {}, query: `query Equipment { equipment { ${partie('financialPortfolio')} ${partie('banking')} } }`})});
    if (r.status === 401 || r.status === 403) return fin('connexion pas terminée');
    if (!r.ok) return fin('Fortuneo a répondu ' + r.status);
    texte = await r.text();
  } catch (e) { return fin('demande impossible (' + e.name + ')'); }
  try {
    // La réponse arrive en morceaux : une base, puis des soldes à placer selon « path ».
    const morceaux = texte.trimStart().startsWith('{') ? [texte] : texte.split(/(?:^|\r?\n)---(?:--)?\r?\n?/).map(x => x.slice(x.indexOf('{'))).filter(x => x.startsWith('{'));
    const lus = morceaux.map(x => JSON.parse(x)), base = lus[0]?.data;
    if (!base?.equipment) return fin(lus[0]?.errors ? 'Fortuneo a refusé la demande' : 'réponse sans liste');
    for (const c of lus.flatMap(x => x.incremental || [])) { let o = base; for (const k of c.path) o = o?.[k]; if (o && c.data) Object.assign(o, c.data); }
    const res = [];
    for (const [k, type] of Object.entries(TYPES)) { const [h, b] = k.split('.');
      for (const c of base.equipment[h]?.[b]?.accounts || []) res.push({id: String(c.id), type, banque: '', nom: c.type?.label || (type === 'pret' ? 'Prêt' : 'Compte'), solde: (c.balance || c.remainingCapital)?.amount ?? null}); }
    if (res.some(c => c.solde === null) && (window.__mbEssais = (window.__mbEssais || 0) + 1) < 3) return fin('soldes pas encore donnés par Fortuneo');
    return window.__mbRes = res;
  } catch (e) { return fin('réponse illisible (' + e.name + ')'); }
})()"""


# Société Générale : la page relit la liste de tes comptes, une fois l'écran de connexion passé.
# Seuls le nom, le type et le solde sortent de la page. Format repéré grâce à Picsou Finance.
LIRE_SG = r"""(async () => {
  if (location.origin !== ORIGINE || document.readyState !== 'complete') return null;
  const visible = s => { const e = document.querySelector(s); return e && e.getClientRects().length > 0; };
  if (['#user_id', '#codeSecret', '#btn-validate', '#btn-authent', 'input[type=password]'].some(visible)) return null;
  if (Date.now() - (window.__mbLu || 0) < 8000) return window.__mbRes || null;
  window.__mbLu = Date.now();
  let d;
  try {
    const r = await fetch('/icd/cbo/data/liste-prestation-v2-authsec.json?an200_typePrestations=PRESTATIONS_AVEC_MONTANT', {credentials: 'include'});
    if (!r.ok) return null;
    d = await r.json();
  } catch { return null; }
  if (String(d?.commun?.statut).toLowerCase() !== 'ok' || !Array.isArray(d?.donnees?.syntheseParGroupeProduit)) return null;
  const res = [];
  for (const p of d.donnees.syntheseParGroupeProduit.flatMap(g => g.prestations || [])) {
    const code = String(p.produit || ''), nom = String(p.labelToDisplay || code).trim(), t = (code + ' ' + nom).toUpperCase();
    if (p.ferme || code === 'COMPTE_COURANT') continue;
    const type = p.assuranceVie || /TITRE|PEA|ASSURANCE|\bPER\b/.test(t) ? 'placement' : /PRET|CREDIT|EMPRUNT/.test(t) ? 'pret'
      : /LIVRET|LDD|LEP|CEL|PEL|EPARGNE/.test(t) ? 'epargne' : null;
    if (type) res.push({id: String(p.idTechnique || p.id), nom, banque: '', type, solde: p.soldes?.soldeActuel ?? null, prestation: String(p.id)});
  }
  // Dans cette liste, un prêt vaut 0 : le capital restant dû est sur la page « Prêts ».
  let detail = [];
  if (res.some(c => c.type === 'pret')) {
    try {
      const r = await fetch('/icd/espaces-thematiques/data/getLoansRecovery-authsec.json', {credentials: 'include'}), p = r.ok && await r.json();
      detail = ['creditImmo', 'creditConsoAmortissable', 'creditConsoRenouvelable'].flatMap(k => p?.donnees?.[k] || []);
    } catch {}
  }
  const prets = res.filter(c => c.type === 'pret');
  for (const c of prets) {
    const i = detail.findIndex(x => String(x.detailPret?.idPrestation) === c.prestation), x = detail[i >= 0 ? i : prets.length === 1 && detail.length === 1 ? 0 : -1];
    const d = x?.detailPret || {};
    c.solde = x?.capitalRestantDu ?? x?.montantUtilise ?? null;
    if (x) c.details = {initial: x.montantPret ?? null, taux: x.tauxClient ?? null, mensualite: x.montantProchaineEcheance ?? null, prochaine: d.dateProchaineEcheance ?? null, fin: d.dateFinPret ?? null};
  }
  for (const c of res) delete c.prestation;
  window.__mbRes = res;
  return res;
})()"""


class Navigateur:
    def __init__(self, options=()):
        prog = next(filter(None, map(shutil.which, NAVIGATEURS)), None)
        if not prog:
            raise Erreur("Aucun navigateur compatible trouvé (Helium, Brave ou Chromium).")
        profil = base.DOSSIER / ("navigateur-" + os.path.basename(prog))
        profil.mkdir(parents=True, exist_ok=True, mode=0o700)
        ordres, self.ecrire = os.pipe()
        self.lire, reponses = os.pipe()
        # Le navigateur attend ses ordres sur le canal 3 et répond sur le 4.
        a, b = fcntl.fcntl(ordres, fcntl.F_DUPFD, 20), fcntl.fcntl(reponses, fcntl.F_DUPFD, 20)
        try:
            self.proc = subprocess.Popen(
                ["bash", "-c", f'exec "$0" "$@" 3<&{a} 4>&{b} {a}<&- {b}>&-', prog, "--remote-debugging-pipe",
                 f"--user-data-dir={profil}", "--no-first-run", "--no-default-browser-check", *options, "about:blank"],
                pass_fds=(a, b), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                start_new_session=True, env=base.environnement())
        finally:
            for f in (ordres, reponses, a, b):
                os.close(f)
        self.tampon, self.numero = b"", 0

    def attacher(self, onglet):
        return self.ordre("Target.attachToTarget", targetId=onglet, flatten=True).get("sessionId")

    def pages(self):
        return [t for t in self.ordre("Target.getTargets").get("targetInfos", []) if t["type"] == "page"]

    def onglet(self, adresse):
        """Ouvre l'adresse et ferme les autres fenêtres de ce profil réservé à l'app :
        fenêtre vide, page d'accueil de Brave, onglets rouverts de la fois précédente."""
        o = self.ordre("Target.createTarget", url="about:blank").get("targetId")
        session = self.attacher(o)
        self.ordre("Page.navigate", session, delai=60, url=adresse)
        fin = time.monotonic() + 3
        while time.monotonic() < fin:  # certaines n'apparaissent qu'après un instant
            for p in self.pages():
                if p["targetId"] != o:
                    self.ordre("Target.closeTarget", targetId=p["targetId"])
            self.patienter(0.3)
        return o, session

    def message(self, fin):
        """Prochain message du navigateur, ou None une fois l'heure « fin » passée."""
        while b"\0" not in self.tampon:
            reste = fin - time.monotonic()
            if reste <= 0 or not select.select([self.lire], [], [], reste)[0]:
                return None
            morceau = os.read(self.lire, 1 << 16)
            if not morceau:
                raise Erreur(FERMEE)
            self.tampon += morceau
        brut, self.tampon = self.tampon.split(b"\0", 1)
        return json.loads(brut)

    def patienter(self, duree):
        fin = time.monotonic() + duree
        while self.message(fin):
            pass

    def ordre(self, methode, session=None, delai=20, **params):
        self.numero += 1
        m = {"id": self.numero, "method": methode, "params": params}
        if session:
            m["sessionId"] = session
        fin = time.monotonic() + delai
        try:
            os.write(self.ecrire, json.dumps(m).encode() + b"\0")
        except BrokenPipeError:
            raise Erreur(FERMEE)
        while True:
            r = self.message(fin)
            if r is None:
                raise Erreur("La fenêtre de la banque ne répond plus.")
            if r.get("id") == self.numero:
                return r.get("result") or {}

    def fermer(self):
        try:
            self.ordre("Browser.close", delai=3)
        except Erreur:
            pass
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            os.killpg(self.proc.pid, signal.SIGTERM)
            self.proc.wait(5)
        os.close(self.ecrire)
        os.close(self.lire)


def details_pret(d):
    """Taux en %, montants en centimes, dates ISO. Ce qui n'est pas lisible est laissé de côté."""
    res = {}
    for k in ("initial", "mensualite"):
        try:
            res[k] = abs(centimes(d[k]))
        except (ValueError, TypeError, KeyError):
            pass
    try:
        res["taux"] = float(re.sub(r"[%\s]", "", str(d["taux"])).replace(",", "."))
    except (ValueError, KeyError):
        pass
    for k in ("prochaine", "fin"):
        v = str(d.get(k) or "")
        m = re.match(r"(\d{4})-?(\d\d)-?(\d\d)", v) or re.match(r"(\d\d)/(\d\d)/(\d{4})", v)
        if m:
            res[k] = "-".join(m.groups() if len(m[1]) == 4 else m.groups()[::-1])
    return res


def interpreter(site, bruts):
    """Garde les comptes de cette banque. Un solde illisible arrête tout, plutôt que d'enregistrer 0."""
    res = []
    for c in bruts:
        if c["banque"].upper() not in site["siens"]:
            continue  # compte d'une autre banque, agrégé par celle-ci
        if c["type"] == "pret" and c["solde"] is None:
            # Un prêt sans montant ne doit pas bloquer les livrets, ni être compté pour 0.
            res.append({"id": c["id"], "nom": c["nom"], "type": "pret", "solde": None})
            continue
        try:
            solde = centimes(c["solde"])
        except ValueError:
            raise Erreur(f"Solde illisible pour « {c['nom'] or 'un compte'} ». Rien n'a été modifié.")
        if not c["nom"] or not c["id"]:
            raise Erreur("La page de la banque a changé. Rien n'a été modifié.")
        res.append({"id": c["id"], "nom": c["nom"], "type": c["type"], "solde": -abs(solde) if c["type"] == "pret" else solde})
        if c.get("details"):
            res[-1]["details"] = details_pret(c["details"])
    return res


class LecteurScript:
    """Exécute le script de la banque dans la page. Il renvoie une liste de comptes, un état, ou rien."""

    def __init__(self, site):
        self.script = site["script"].replace("ORIGINE", json.dumps(site["origine"]), 1)
        self.precedent, self.etat, self.pannes = None, None, 0

    def lire(self, nav, session):
        r = nav.ordre("Runtime.evaluate", session, delai=90, expression=self.script, awaitPromise=True, returnByValue=True)
        lus = (r.get("result") or {}).get("value")
        if isinstance(lus, dict):
            self.etat = str(lus.get("etat"))[:80]
            return None
        if lus is None:
            return None
        if lus == self.precedent:  # deux lectures identiques : la page a fini de charger
            return lus
        self.precedent = lus
        return None

    def bilan(self):
        return f" (dernier état : {self.etat})" if self.etat else ""


SITES = {
    "bourso": {"nom": "BoursoBank", "origine": "https://clients.boursobank.com", "depart": "/connexion/", "lecteur": LecteurScript,
               "script": LIRE_BOURSO, "siens": ("BOURSOBANK", "BOURSORAMA", "BOURSORAMA BANQUE", "")},
    "fortuneo": {"nom": "Fortuneo", "origine": "https://mabanque.fortuneo.fr", "depart": "/", "lecteur": LecteurScript,
                 "script": LIRE_FORTUNEO, "siens": ("",)},
    "sg": {"nom": "Société Générale", "origine": "https://particuliers.sg.fr", "depart": "/icd/cbo/index-react-authsec.html",
           "lecteur": LecteurScript, "script": LIRE_SG, "siens": ("",)},
}


def relever(cle, options=(), attente=ATTENTE):
    site = SITES[cle]
    nav = Navigateur(options)
    lecteur, sessions, prete = site["lecteur"](site), {}, False
    try:
        premier, session = nav.onglet(site["origine"] + site["depart"])
        sessions[premier], prete = session, True
        fin = time.monotonic() + attente
        while time.monotonic() < fin:
            nav.patienter(1.5)
            pages = nav.pages()
            if not any(p["targetId"] in sessions or p["url"].startswith(site["origine"]) for p in pages):
                raise Erreur(FERMEE)
            for p in pages:
                if not p["url"].startswith(site["origine"] + "/"):
                    continue
                if p["targetId"] not in sessions:
                    sessions[p["targetId"]] = nav.attacher(p["targetId"])
                lus = lecteur.lire(nav, sessions[p["targetId"]])
                if lus is not None:
                    return interpreter(site, lus)
        raise Erreur("Temps écoulé : la liste de tes comptes n'est pas apparue." + lecteur.bilan())
    except Erreur as e:  # fenêtre fermée à la main : on dit où en était la lecture
        raise Erreur(FERMEE + lecteur.bilan()) if prete and str(e) == FERMEE else e
    finally:
        nav.fermer()


def enregistrer(db, cle, comptes, jour):
    """Met à jour les soldes. Un compte saisi à la main avec le même nom est repris, pas doublé."""
    from analyse import simplifier
    nom_banque = SITES[cle]["nom"]
    for c in comptes:
        ident = f"web:{cle}:{c['id']}"
        if not db.execute("SELECT 1 FROM comptes WHERE id=?", (ident,)).fetchone():
            manuel = next((r["id"] for r in db.execute("SELECT * FROM comptes WHERE source='manuel' AND type=?", (c["type"],))
                           if simplifier(r["nom"]) == simplifier(c["nom"]) and simplifier(r["banque"])[:6] in ("", simplifier(nom_banque)[:6])), None)
            if manuel:
                db.execute("UPDATE comptes SET id=?, source='web', banque=? WHERE id=?", (ident, nom_banque, manuel))
            else:
                db.execute("INSERT INTO comptes(id,nom,banque,type,source) VALUES(?,?,?,?,'web')",
                           (ident, c["nom"], nom_banque, c["type"]))
        db.execute("UPDATE comptes SET solde=?, solde_date=?, details=? WHERE id=?",
                   (c["solde"], jour, json.dumps(c["details"]) if c.get("details") else None, ident))
    db.commit()
