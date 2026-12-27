"""La santé des sources : dernier succès, échecs de suite, et quand en parler à l'utilisateur.

Les banques sont suivies dans la base de chacun (table connecteurs). Les marchés, communs à tous, le sont à côté des cours, dans marche.db."""
import sqlite3
import threading
import time
from datetime import datetime

from sources.reserve import cache

IGNORES = {"abandon", "limite", "absent"}  # la source n'y est pour rien : son état ne change pas
GRAVES = {"format", "acces", "douteux"}  # réessayer ne suffira pas : à dire tout de suite
PATIENCE = 24 * 3600  # une banque ou un marché muet : on attend une journée avant d'alerter


# ---------- Banques ----------

def noter(db, cle, nom, erreur=None):
    """Un succès (erreur absente) remet tout à zéro. À appeler dans une écriture."""
    t = datetime.now().isoformat(timespec="minutes")
    if erreur is None:
        db.execute("INSERT OR REPLACE INTO connecteurs(cle,nom,succes,echecs) VALUES(?,?,?,0)", (cle, nom, t))
    elif erreur.genre not in IGNORES:
        db.execute("INSERT INTO connecteurs(cle,nom,depuis,genre,message,echecs) VALUES(?,?,?,?,?,1) ON CONFLICT(cle) DO UPDATE SET "
                   "nom=excluded.nom, depuis=COALESCE(depuis,excluded.depuis), genre=excluded.genre, message=excluded.message, echecs=echecs+1",
                   (cle, nom, t, erreur.genre, str(erreur)[:300]))


def bilan(db):
    """[{cle, nom, succes, depuis, genre, message, echecs}] des banques encore suivies : celles dont un compte existe."""
    siens = "(c.uid IS NOT NULL AND 'sync:'||c.banque=k.cle OR c.source='web' AND substr(c.id,1,length(k.cle)+1)=k.cle||':')"
    return [dict(r) for r in db.execute(  # sans succès encore noté, la date des comptes eux-mêmes : elle vient d'avant ce suivi
        f"SELECT k.*, COALESCE(k.succes, (SELECT max(COALESCE(c.maj, c.solde_date)) FROM comptes c WHERE {siens})) AS succes "
        f"FROM connecteurs k WHERE EXISTS(SELECT 1 FROM comptes c WHERE {siens}) ORDER BY k.nom")]


def alertes(etats, maintenant=None):
    """Ce qui mérite d'être dit, parmi ces états."""
    maintenant, res = maintenant or datetime.now(), []
    for e in etats:
        if not e["echecs"]:
            continue
        titre = {"format": f"{e['nom']} : lecture en panne", "acces": f"{e['nom']} : accès à renouveler", "douteux": f"{e['nom']} : lecture à vérifier"}.get(e["genre"])
        if not titre:
            if (maintenant - datetime.fromisoformat(e["depuis"])).total_seconds() < PATIENCE:
                continue
            titre = f"{e['nom']} ne répond plus"
        res.append({"niveau": "attention", "titre": titre, "type": "source", "source": e["cle"], "nom": e["nom"], "genre": e["genre"],
                    "message": e["message"], "date": (e["succes"] or "")[:10] or None})
    return res


# ---------- Marchés ----------

class Journal:
    """Même suivi en mémoire. Écrit dans marche.db quand l'état change, et au plus une fois par heure sinon."""
    def __init__(self):
        self.verrou, self.lus, self.etats, self.ecrit = threading.Lock(), False, {}, 0

    def _charger(self):
        if not self.lus:
            self.lus = True
            try:
                self.etats = cache.lire("sante")[1] or {}
            except (sqlite3.Error, OSError, ValueError):
                pass

    def noter(self, cle, nom, erreur=None):
        if erreur is not None and erreur.genre in ("abandon", "absent"):
            return
        t = datetime.now().isoformat(timespec="minutes")
        with self.verrou:
            self._charger()
            avant = self.etats.get(cle) or {"cle": cle, "nom": nom, "succes": None, "depuis": None, "genre": None, "message": None, "echecs": 0}
            if erreur is None:
                neuf = {**avant, "succes": t, "depuis": None, "genre": None, "message": None, "echecs": 0}
            else:
                neuf = {**avant, "depuis": avant["depuis"] or t, "genre": erreur.genre, "message": str(erreur)[:300], "echecs": avant["echecs"] + 1}
            self.etats[cle] = neuf
            if avant["genre"] != neuf["genre"] or time.time() - self.ecrit > 3600:
                self.ecrit = time.time()
                try:
                    cache.ecrire("sante", self.etats)
                except (sqlite3.Error, OSError):  # disque plein : le suivi continue en mémoire
                    pass

    def bilan(self):
        with self.verrou:
            self._charger()
            return sorted(self.etats.values(), key=lambda e: e["nom"])


marches = Journal()
