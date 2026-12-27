"""Synchronisation bancaire en lecture seule par Enable Banking, et import CSV de secours."""
import base64
import csv
import io
import json
import re
import secrets
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import date, datetime, timedelta, timezone

import base
import devises
from analyse import simplifier
from argent import centimes

API = "https://api.enablebanking.com"


class Erreur(Exception):
    """Message destiné à l'utilisateur."""


# ---------- Enable Banking ----------

def _cle():
    return base.DOSSIER / "enablebanking.pem"


def configuree(db):
    return bool(base.lire_reglage(db, "app_id")) and _cle().exists()


def enregistrer_cle(db, app_id, pem):
    app_id = app_id.strip()
    try:
        uuid.UUID(app_id)
    except ValueError:
        raise Erreur("L'identifiant d'application doit ressembler à 12345678-1234-1234-1234-123456789012.")
    r = subprocess.run(["openssl", "pkey", "-noout"], input=pem.encode(), capture_output=True)
    if r.returncode or "PRIVATE KEY" not in pem:
        raise Erreur("Ce fichier n'est pas une clé privée .pem valide.")
    base.DOSSIER.mkdir(parents=True, exist_ok=True, mode=0o700)
    f = _cle()
    f.touch(mode=0o600)
    f.chmod(0o600)
    f.write_text(pem)
    base.ecrire_reglage(db, "app_id", app_id)
    db.commit()


def _b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def jeton(app_id, chemin_cle):
    t = int(time.time())
    corps = ".".join(_b64(json.dumps(x).encode()) for x in (
        {"typ": "JWT", "alg": "RS256", "kid": app_id},
        {"iss": "enablebanking.com", "aud": "api.enablebanking.com", "iat": t, "exp": t + 600}))
    r = subprocess.run(["openssl", "dgst", "-sha256", "-sign", str(chemin_cle)],
                       input=corps.encode(), capture_output=True)
    if r.returncode:
        raise Erreur("La clé privée est illisible.")
    return corps + "." + _b64(r.stdout)


MESSAGES = {
    "ASPSP_RATE_LIMIT_EXCEEDED": "ta banque limite le nombre de synchros par jour. Réessaie dans 6 heures.",
    "EXPIRED_SESSION": "l'accès a expiré. Reconnecte cette banque.",
    "CLOSED_SESSION": "l'accès a été fermé. Reconnecte cette banque.",
    "REVOKED_SESSION": "l'accès a été révoqué. Reconnecte cette banque.",
    "EXPIRED_AUTHORIZATION_CODE": "le lien de retour a expiré. Relance la connexion.",
    "ASPSP_ERROR": "la banque a renvoyé une erreur. Réessaie plus tard.",
    "ASPSP_TIMEOUT": "la banque n'a pas répondu à temps. Réessaie plus tard.",
}


def appeler(app_id, methode, chemin, corps=None, **params):
    url = API + chemin
    params = {k: v for k, v in params.items() if v}
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, method=methode, data=json.dumps(corps).encode() if corps else None, headers={
        "Authorization": "Bearer " + jeton(app_id, _cle()), "Content-Type": "application/json",
        "Accept": "application/json", "User-Agent": "mon-budget/0.1"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            d = json.load(e)
        except ValueError:
            d = {}
        code = str(d.get("error") or "")
        raise Erreur(MESSAGES.get(code) or f"Enable Banking a refusé (code {e.code}) : "
                     f"{d.get('message') or code or 'sans détail'}")
    except (urllib.error.URLError, TimeoutError) as e:
        raise Erreur(f"Enable Banking est injoignable : {getattr(e, 'reason', e)}")


def lister_banques(app_id):
    r = appeler(app_id, "GET", "/aspsps", country="FR", psu_type="personal")
    return sorted(({"nom": b["name"], "beta": bool(b.get("beta")),
                    "duree": b.get("maximum_consent_validity") or 90 * 86400} for b in r["aspsps"]),
                  key=lambda b: b["nom"].lower())


def preparer_connexion(app_id, banque):
    """Renvoie (adresse de la banque, état secret, date de fin)."""
    infos = next((b for b in lister_banques(app_id) if b["nom"] == banque), None)
    if not infos:
        raise Erreur("Cette banque n'est pas proposée.")
    retours = appeler(app_id, "GET", "/application").get("redirect_urls") or []
    if not retours:
        raise Erreur("Ton application Enable Banking n'a pas d'adresse de retour.")
    fin = (datetime.now(timezone.utc) + timedelta(seconds=min(infos["duree"], 180 * 86400) - 60)).isoformat()
    secret = secrets.token_urlsafe(24)
    r = appeler(app_id, "POST", "/auth", {
        "access": {"valid_until": fin}, "aspsp": {"name": banque, "country": "FR"},
        "state": secret, "redirect_url": retours[0], "psu_type": "personal"})
    if not r["url"].startswith("https://"):
        raise Erreur("Adresse de connexion inattendue.")
    return r["url"], secret, fin


def lire_retour(adresse, secret):
    q = urllib.parse.parse_qs(urllib.parse.urlparse(adresse.strip()).query)
    if q.get("error"):
        raise Erreur("La banque a annulé la connexion : " + (q.get("error_description") or q["error"])[0])
    if not q.get("code"):
        raise Erreur("Cette adresse ne contient pas de code. Copie toute l'adresse, du https:// à la fin.")
    if not secret or not secrets.compare_digest(q.get("state", [""])[0].encode(), secret.encode()):
        raise Erreur("Cette adresse ne correspond pas à la connexion en cours. Relance la connexion.")
    return q["code"][0]


TYPES = {"SVGS": "epargne", "LOAN": "pret"}


def enregistrer_session(db, rep, banque, fin):
    """Rattache les comptes à la session. Reconnecter une banque garde l'historique."""
    anciennes = [r[0] for r in db.execute("SELECT id FROM sessions WHERE banque=?", (banque,))]
    db.execute("DELETE FROM sessions WHERE banque=?", (banque,))
    fin = (rep.get("access") or {}).get("valid_until") or fin
    db.execute("INSERT INTO sessions VALUES(?,?,?)", (rep["session_id"], banque, fin))
    for s in anciennes:
        db.execute("UPDATE comptes SET uid=NULL WHERE session=?", (s,))
    for c in rep.get("accounts", []):
        # Une carte répète des opérations déjà présentes (ou débitées en bloc) sur le
        # compte courant : l'ajouter compterait ces dépenses deux fois.
        if not c.get("uid") or c.get("cash_account_type") == "CARD":
            continue
        ident = "eb:" + (c.get("identification_hash") or c["uid"])
        iban = (c.get("account_id") or {}).get("iban") or ""
        nom = c.get("product") or c.get("details") or c.get("name") or "Compte"
        if iban:
            nom += " ···" + iban[-4:]
        if db.execute("SELECT 1 FROM comptes WHERE id=?", (ident,)).fetchone():
            db.execute("UPDATE comptes SET uid=?, session=? WHERE id=?", (c["uid"], rep["session_id"], ident))
        else:
            db.execute("INSERT INTO comptes(id,nom,banque,type,source,uid,session,devise) VALUES(?,?,?,?,'sync',?,?,?)",
                       (ident, nom, banque, TYPES.get(c.get("cash_account_type"), "courant"),
                        c["uid"], rep["session_id"], devises.normaliser(c.get("currency")) or "EUR"))
    db.commit()


ORDRE_SOLDES = ["ITBD", "CLBD", "XPCR", "ITAV", "CLAV"]


def choisir_solde(soldes):
    """(centimes, devise ou None). Préfère le solde comptable : le « disponible » peut inclure le découvert autorisé."""
    if not soldes:
        return None, None
    s = min(soldes, key=lambda b: ORDRE_SOLDES.index(b.get("balance_type"))
            if b.get("balance_type") in ORDRE_SOLDES else 99)
    m = s["balance_amount"]
    return centimes(m["amount"], milliers=False), devises.normaliser(m.get("currency"))


def convertir(t):
    """Opération Enable Banking -> (date, libellé, montant), ou None si non comptabilisée.

    Le montant est dans la devise du compte ; telecharger écarte une opération qui en annonce une autre.
    """
    if t.get("status") not in (None, "BOOK"):
        return None
    jour = t.get("booking_date") or t.get("value_date") or t.get("transaction_date")
    if not jour:
        return None
    m = abs(centimes(t["transaction_amount"]["amount"], milliers=False))
    sortie = t.get("credit_debit_indicator") == "DBIT"
    autre = (t.get("creditor") if sortie else t.get("debtor")) or {}
    texte = " ".join(x for x in t.get("remittance_information") or [] if x)
    return jour[:10], texte or autre.get("name") or "Sans libellé", -m if sortie else m


def telecharger(app_id, uid, derniere, devise="EUR"):
    """(solde, devise, opérations, premier jour demandé, nombre d'opérations dans une autre devise, écartées)."""
    solde, annoncee = choisir_solde(appeler(app_id, "GET", f"/accounts/{uid}/balances").get("balances"))
    if derniere:
        params = {"date_from": (date.fromisoformat(derniere[:10]) - timedelta(days=10)).isoformat()}
    else:  # juste après la connexion, les banques acceptent souvent un historique long
        params = {"date_from": (date.today() - timedelta(days=730)).isoformat(), "strategy": "longest"}
    devise = annoncee or devise  # BoursoBank annonce parfois « XXX » pour un compte en euros : on garde alors celle déjà connue
    ops, ecartees, suite = [], 0, None
    for _ in range(200):
        r = appeler(app_id, "GET", f"/accounts/{uid}/transactions", continuation_key=suite, **params)
        for t in r.get("transactions") or []:
            if o := convertir(t):
                if (devises.normaliser(t["transaction_amount"].get("currency")) or devise) == devise:
                    ops.append(o)
                else:
                    ecartees += 1
        suite = r.get("continuation_key")
        if not suite:
            return solde, devise, ops, params["date_from"] if derniere else None, ecartees  # au premier appel, la banque peut donner moins que demandé
    raise Erreur("Trop de pages d'opérations reçues, synchro interrompue.")


def synchroniser(db, verrou):
    """Un compte en échec n'empêche pas les autres. Le réseau se fait hors du verrou."""
    with verrou:
        if not configuree(db):
            raise Erreur("Ajoute d'abord ta clé Enable Banking.")
        app_id = base.lire_reglage(db, "app_id")
        comptes = [dict(r) for r in db.execute("SELECT * FROM comptes WHERE source='sync' AND uid IS NOT NULL")]
    if not comptes:
        raise Erreur("Aucune banque connectée pour l'instant.")
    bilan = []
    for c in comptes:
        ligne = {"compte": f"{c['banque']} · {c['nom']}"}
        try:
            solde, devise, ops, depuis, ecartees = telecharger(app_id, c["uid"], c["maj"], c["devise"])
            if ecartees:
                ligne["ecartees"] = ecartees
            with verrou:
                ligne["ajoutees"] = base.ajouter_operations(db, c["id"], ops, depuis)
                maintenant = datetime.now().isoformat(timespec="minutes")
                db.execute("UPDATE comptes SET maj=?, solde=COALESCE(?,solde), solde_date=?, devise=? WHERE id=?",
                           (maintenant, solde, maintenant[:10], devise, c["id"]))
                db.commit()
        except (Erreur, KeyError, ValueError, TypeError) as e:
            ligne["erreur"] = str(e) if isinstance(e, Erreur) else "réponse inattendue de la banque."
        bilan.append(ligne)
    return bilan


# ---------- CSV ----------

def _date(t):
    t = t.strip()[:10]
    for f in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d.%m.%Y"):
        try:
            return datetime.strptime(t, f).date().isoformat()
        except ValueError:
            pass
    try:
        return datetime.strptime(t, "%d/%m/%y").date().isoformat()
    except ValueError:
        return None


def lire_csv(octets):
    """(opérations, lignes illisibles, devise ou None). Reconnaît les colonnes d'après leurs titres (SG, BoursoBank, Fortuneo, Revolut et proches)."""
    try:
        texte = octets.decode("utf-8-sig")
    except UnicodeDecodeError:
        texte = octets.decode("cp1252", errors="replace")
    sep = max(";\t,", key=lambda s: sum(l.count(s) for l in texte.splitlines()[:20]))
    lignes = list(csv.reader(io.StringIO(texte), delimiter=sep))
    for i, l in enumerate(lignes[:30]):
        t = [simplifier(c).strip() for c in l]

        def trouver(*mots):
            return next((n for m in mots for n, c in enumerate(t) if m in c), None)
        jour = trouver("DATEOP", "DATE OP", "DATE DE L", "DATE")
        lib = trouver("DETAIL", "LIBELLE", "LABEL", "DESCRIPTION")
        montant, debit, credit = trouver("MONTANT", "AMOUNT"), trouver("DEBIT"), trouver("CREDIT")
        monnaie = trouver("DEVISE", "CURRENCY")
        if jour is not None and lib is not None and (montant is not None or None not in (debit, credit)):
            break
    else:
        raise Erreur("Je ne reconnais pas les colonnes : il faut une date, un libellé et un montant.")
    ops, ignorees, vues = [], 0, set()
    for l in lignes[i + 1:]:
        if not any(c.strip() for c in l):
            continue
        try:
            d = _date(l[jour])
            if montant is not None:
                m = centimes(l[montant])
            elif l[debit].strip():
                m = -abs(centimes(l[debit]))
            else:
                m = abs(centimes(l[credit]))
            if not d:
                raise ValueError
            ops.append((d, l[lib], m))
            if monnaie is not None and monnaie < len(l) and (code := devises.normaliser(l[monnaie])):
                vues.add(code)
        except (ValueError, IndexError):
            ignorees += 1
    if not ops:
        raise Erreur("Aucune opération lisible dans ce fichier.")
    if len(vues) > 1:  # additionner des dollars et des euros donnerait un solde faux
        raise Erreur(f"Ce fichier mélange plusieurs devises ({', '.join(sorted(vues))}). Exporte un fichier par devise.")
    return ops, ignorees, next(iter(vues), None)
