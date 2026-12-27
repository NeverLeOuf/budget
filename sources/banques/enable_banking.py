"""Enable Banking : comptes courants en lecture seule, avec l'accord donné sur le site de la banque (DSP2)."""
import base64
import json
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
from argent import centimes
from sources.contrat import AccesPerdu, Agregateur, Erreur, HorsLigne, Limite, Releve, Session

API = "https://api.enablebanking.com"
TYPES = {"SVGS": "epargne", "LOAN": "pret"}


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


def lire_retour(adresse, secret):
    q = urllib.parse.parse_qs(urllib.parse.urlparse(adresse.strip()).query)
    if q.get("error"):
        raise Erreur("La banque a annulé la connexion : " + (q.get("error_description") or q["error"])[0])
    if not q.get("code"):
        raise Erreur("Cette adresse ne contient pas de code. Copie toute l'adresse, du https:// à la fin.")
    if not secret or not secrets.compare_digest(q.get("state", [""])[0].encode(), secret.encode()):
        raise Erreur("Cette adresse ne correspond pas à la connexion en cours. Relance la connexion.")
    return q["code"][0]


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

    Le montant est dans la devise du compte ; lire écarte une opération qui en annonce une autre.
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
    date.fromisoformat(jour[:10])  # une date illisible arrête la lecture de ce compte
    return jour[:10], texte or autre.get("name") or "Sans libellé", -m if sortie else m


class EnableBanking(Agregateur):
    cle, nom = "enable_banking", "Enable Banking"

    def __init__(self, app_id, chemin_cle):
        self.app_id, self.chemin_cle = app_id, chemin_cle

    @staticmethod
    def fichier_cle():
        return base.DOSSIER / "enablebanking.pem"

    @classmethod
    def ouvrir(cls, db):
        app_id, f = base.lire_reglage(db, "app_id"), cls.fichier_cle()
        return cls(app_id, f) if app_id and f.exists() else None

    @classmethod
    def configurer(cls, db, champs):
        app_id, pem = champs["app_id"].strip(), champs["pem"]
        try:
            uuid.UUID(app_id)
        except ValueError:
            raise Erreur("L'identifiant d'application doit ressembler à 12345678-1234-1234-1234-123456789012.")
        r = subprocess.run(["openssl", "pkey", "-noout"], input=pem.encode(), capture_output=True)
        if r.returncode or "PRIVATE KEY" not in pem:
            raise Erreur("Ce fichier n'est pas une clé privée .pem valide.")
        base.DOSSIER.mkdir(parents=True, exist_ok=True, mode=0o700)
        f = cls.fichier_cle()
        f.touch(mode=0o600)
        f.chmod(0o600)
        f.write_text(pem)
        base.ecrire_reglage(db, "app_id", app_id)

    def appeler(self, methode, chemin, corps=None, **params):
        url = API + chemin
        params = {k: v for k, v in params.items() if v}
        if params:
            url += "?" + urllib.parse.urlencode(params)
        req = urllib.request.Request(url, method=methode, data=json.dumps(corps).encode() if corps else None, headers={
            "Authorization": "Bearer " + jeton(self.app_id, self.chemin_cle), "Content-Type": "application/json",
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
            genre = Limite if code == "ASPSP_RATE_LIMIT_EXCEEDED" or e.code == 429 else AccesPerdu if code.endswith("_SESSION") else HorsLigne if code.startswith("ASPSP_") else Erreur
            raise genre(MESSAGES.get(code) or f"Enable Banking a refusé (code {e.code}) : "
                         f"{d.get('message') or code or 'sans détail'}")
        except OSError as e:
            raise HorsLigne(f"Enable Banking est injoignable : {getattr(e, 'reason', e)}")

    def banques(self):
        r = self.appeler("GET", "/aspsps", country="FR", psu_type="personal")
        return sorted(({"nom": b["name"], "beta": bool(b.get("beta")),
                        "duree": b.get("maximum_consent_validity") or 90 * 86400} for b in r["aspsps"]),
                      key=lambda b: b["nom"].lower())

    def connecter(self, banque):
        """Renvoie (adresse de la banque, état secret, date de fin)."""
        infos = next((b for b in self.banques() if b["nom"] == banque), None)
        if not infos:
            raise Erreur("Cette banque n'est pas proposée.")
        retours = self.appeler("GET", "/application").get("redirect_urls") or []
        if not retours:
            raise Erreur("Ton application Enable Banking n'a pas d'adresse de retour.")
        fin = (datetime.now(timezone.utc) + timedelta(seconds=min(infos["duree"], 180 * 86400) - 60)).isoformat()
        secret = secrets.token_urlsafe(24)
        r = self.appeler("POST", "/auth", {
            "access": {"valid_until": fin}, "aspsp": {"name": banque, "country": "FR"},
            "state": secret, "redirect_url": retours[0], "psu_type": "personal"})
        if not r["url"].startswith("https://"):
            raise Erreur("Adresse de connexion inattendue.")
        return r["url"], secret, fin

    def terminer(self, adresse, secret, fin):
        return self.session(self.appeler("POST", "/sessions", {"code": lire_retour(adresse, secret)}), fin)

    @staticmethod
    def session(rep, fin):
        comptes = []
        for c in rep.get("accounts", []):
            # Une carte répète des opérations déjà présentes (ou débitées en bloc) sur le
            # compte courant : l'ajouter compterait ces dépenses deux fois.
            if not c.get("uid") or c.get("cash_account_type") == "CARD":
                continue
            iban = (c.get("account_id") or {}).get("iban") or ""
            nom = c.get("product") or c.get("details") or c.get("name") or "Compte"
            comptes.append({"id": "eb:" + (c.get("identification_hash") or c["uid"]), "uid": c["uid"], "nom": nom + (" ···" + iban[-4:] if iban else ""),
                            "type": TYPES.get(c.get("cash_account_type"), "courant"), "devise": devises.normaliser(c.get("currency")) or "EUR"})
        return Session(rep["session_id"], (rep.get("access") or {}).get("valid_until") or fin, comptes)

    def lire(self, uid, derniere, devise="EUR"):
        solde, annoncee = choisir_solde(self.appeler("GET", f"/accounts/{uid}/balances").get("balances"))
        if derniere:
            params = {"date_from": (date.fromisoformat(derniere[:10]) - timedelta(days=10)).isoformat()}
        else:  # juste après la connexion, les banques acceptent souvent un historique long
            params = {"date_from": (date.today() - timedelta(days=730)).isoformat(), "strategy": "longest"}
        devise = annoncee or devise  # BoursoBank annonce parfois « XXX » pour un compte en euros : on garde alors celle déjà connue
        ops, ecartees, suite = [], 0, None
        for _ in range(200):
            r = self.appeler("GET", f"/accounts/{uid}/transactions", continuation_key=suite, **params)
            for t in r.get("transactions") or []:
                if o := convertir(t):
                    if (devises.normaliser(t["transaction_amount"].get("currency")) or devise) == devise:
                        ops.append(o)
                    else:
                        ecartees += 1
            suite = r.get("continuation_key")
            if not suite:
                return Releve(solde, devise, ops, params["date_from"] if derniere else None, ecartees)  # au premier appel, la banque peut donner moins que demandé
        raise Erreur("Trop de pages d'opérations reçues, synchro interrompue.")
