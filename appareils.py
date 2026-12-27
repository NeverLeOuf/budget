"""Accès depuis l'iPhone ou le Mac, à travers le réseau privé Tailscale.

Le serveur n'écoute que sur ce PC : c'est Tailscale qui lui transmet, en HTTPS, les demandes de tes appareils.
En plus, chaque appareil doit être associé une fois avec un code affiché sur le PC.
"""
import hashlib
import hmac
import json
import re
import secrets
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from http.cookies import SimpleCookie

from sources.contrat import Erreur

OUBLI = 180  # jours sans visite : un appareil perdu ou revendu ne garde pas l'accès pour toujours
DUREE, ESSAIS, USAGES = 600, 5, 3  # 3 usages : sur iPhone, Safari et l'icône d'accueil comptent séparément
HOTE = re.compile(r"[a-z0-9-]+\.[a-z0-9-]+\.ts\.net")
_code = {}
_visites = {}  # appareil -> dernière visite, pas encore enregistrée
_verrou = threading.Lock()


def nouveau_code(comptes=None, personne=""):
    """comptes : None pour un de tes appareils, sinon la liste des comptes qu'un invité pourra lire."""
    with _verrou:
        _code.update(comptes=comptes, personne=personne, valeur=f"{secrets.randbelow(10 ** 8):08d}", fin=time.monotonic() + DUREE, essais=ESSAIS, usages=USAGES)
        return _code["valeur"]


def _empreinte(jeton):
    return hashlib.sha256(jeton.encode()).hexdigest()


def associer(db, code, nom):
    with _verrou:
        if not _code or time.monotonic() > _code["fin"]:
            _code.clear()
            raise Erreur("Ce code n'est plus valable. Affiches-en un nouveau sur le PC, dans Réglages.")
        if not hmac.compare_digest(re.sub(r"\D", "", str(code)).encode(), _code["valeur"].encode()):
            _code["essais"] -= 1
            if not _code["essais"]:
                _code.clear()
            raise Erreur("Code incorrect.")
        comptes, personne = _code["comptes"], _code["personne"]
        _code["usages"] -= 1
        if not _code["usages"]:
            _code.clear()
    jeton = secrets.token_urlsafe(32)
    nom = (str(nom).strip() or "Appareil")[:60]
    with db.ecriture():
        db.execute("INSERT INTO appareils(jeton,nom,cree,vu,comptes) VALUES(?,?,?,?,?)",
                   (_empreinte(jeton), f"{personne} · {nom}" if personne else nom, *[datetime.now().isoformat(timespec="minutes")] * 2,
                    None if comptes is None else json.dumps(comptes)))
    return jeton


def reconnu(db, jeton):
    if not jeton:
        return False
    e, maintenant = _empreinte(jeton), datetime.now().isoformat(timespec="minutes")
    r = db.execute("SELECT vu FROM appareils WHERE jeton=?", (e,)).fetchone()
    if not r or r[0] < _limite():
        return False
    if r[0][:13] != maintenant[:13]:  # au plus une écriture par heure, faite plus tard : lire une page n'écrit rien
        _visites[e] = maintenant
    return True


def _limite():
    return (datetime.now() - timedelta(days=OUBLI)).isoformat()


def visites_en_attente():
    return bool(_visites)


def noter_visites(db):
    """Enregistre les dernières visites, et oublie les appareils qui ne viennent plus."""
    with db.ecriture():
        while _visites:
            e, quand = _visites.popitem()
            db.execute("UPDATE appareils SET vu=? WHERE jeton=? AND vu>=?", (quand, e, _limite()))
        db.execute("DELETE FROM appareils WHERE vu<?", (_limite(),))


def invite(db, jeton):
    """None pour un de tes appareils ; pour un invité, les identifiants des seuls comptes qu'il peut lire."""
    r = db.execute("SELECT comptes FROM appareils WHERE jeton=?", (_empreinte(jeton),)).fetchone()
    return json.loads(r[0]) if r and r[0] is not None else None


def oublier(db, jeton):
    with db.ecriture():
        db.execute("DELETE FROM appareils WHERE jeton=?", (_empreinte(jeton),))


def reseau(port):
    """Où en est Tailscale : absent, arrete, ferme (pas encore partagé) ou pret."""
    if not shutil.which("tailscale"):
        return {"etat": "absent"}
    def lire(*a):
        try:
            return json.loads(subprocess.run(["tailscale", *a, "--json"], capture_output=True, text=True, timeout=5).stdout or "{}")
        except (OSError, ValueError, subprocess.TimeoutExpired):
            return {}
    s = lire("status")
    if s.get("BackendState") != "Running":
        return {"etat": "arrete"}
    nom = ((s.get("Self") or {}).get("DNSName") or "").rstrip(".").lower()
    pret = f"127.0.0.1:{port}" in json.dumps(lire("serve", "status"))
    return {"etat": "pret" if pret and HOTE.fullmatch(nom) else "ferme", "adresse": f"https://{nom}"}


def envoyer(adresse, jeton, action, corps):
    """Du PC vers l'app hébergée. L'adresse est toujours celle d'un appareil de ton réseau Tailscale."""
    r = urllib.request.Request(f"{adresse}/api/{action}", json.dumps(corps).encode(), {"X-Budget": "1", "Cookie": f"mb={jeton}"})
    try:
        with urllib.request.urlopen(r, timeout=20) as x:
            return x.headers
    except urllib.error.HTTPError as e:
        try:
            texte = json.loads(e.read())["erreur"]
        except (ValueError, KeyError, TypeError):
            texte = f"erreur {e.code}"
        raise Erreur(f"L'app hébergée a refusé : {texte}")
    except OSError:
        raise Erreur("L'app hébergée ne répond pas. Vérifie que Tailscale est actif sur ce PC.")


def relier(adresse, code):
    hote = re.sub(r"^https://", "", adresse.strip().lower()).split("/")[0]
    if not HOTE.fullmatch(hote):
        raise Erreur("Adresse attendue : https://nom.reseau.ts.net")
    c = SimpleCookie(envoyer(f"https://{hote}", "", "associer", {"code": code, "nom": "PC fixe"}).get("Set-Cookie") or "")
    if "mb" not in c:
        raise Erreur("Réponse inattendue de l'app hébergée.")
    return [f"https://{hote}", c["mb"].value]


def verifier_soldes(comptes, types):
    res = []
    for c in comptes[:50]:
        ok = isinstance(c["solde"], int) and not isinstance(c["solde"], bool) or c["solde"] is None
        if c["type"] not in types or not ok or not isinstance(c.get("details"), (dict, type(None))):
            raise Erreur("Soldes illisibles.")
        res.append({"id": str(c["id"])[:200], "nom": str(c["nom"])[:120], "type": c["type"], "solde": c["solde"], "details": c.get("details")})
    return res


def qr(texte):
    if not shutil.which("qrencode"):
        return None
    r = subprocess.run(["qrencode", "-t", "SVG", "-m", "2", "-o", "-"], input=texte.encode(), capture_output=True, timeout=5)
    return r.stdout if not r.returncode else None
