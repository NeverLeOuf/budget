"""La réserve : cours, comptes d'entreprises et presse déjà reçus, gardés 30 jours dans marche.db (supprimable).

Quand une source ne répond pas, la dernière valeur connue sert encore, avec sa date."""
import json
import sqlite3
import threading
import time

import base
from sources.contrat import INATTENDU, Erreur


class Cache:
    def __init__(self):
        self.verrou, self.db = threading.Lock(), None

    def _ouvrir(self):
        if not self.db:
            base.DOSSIER.mkdir(parents=True, exist_ok=True, mode=0o700)
            f = base.DOSSIER / "marche.db"
            f.touch(mode=0o600)
            self.db = sqlite3.connect(str(f), check_same_thread=False)
            self.db.execute("CREATE TABLE IF NOT EXISTS cache(cle TEXT PRIMARY KEY, t REAL, v TEXT)")
            self.db.execute("DELETE FROM cache WHERE t<?", (time.time() - 30 * 86400,))
        return self.db

    def lire(self, cle):
        with self.verrou:
            r = self._ouvrir().execute("SELECT t,v FROM cache WHERE cle=?", (cle,)).fetchone()
        return (time.time() - r[0], json.loads(r[1])) if r else (None, None)

    def ecrire(self, cle, v):
        with self.verrou:
            self._ouvrir().execute("INSERT OR REPLACE INTO cache VALUES(?,?,?)", (cle, time.time(), json.dumps(v)))
            self.db.commit()


cache = Cache()


def garder_date(cle, duree, obtenir):
    """(valeur, None), ou (dernière valeur connue, date de sa réception) quand la source est en panne."""
    age, v = cache.lire(cle)
    if age is not None and age < duree:
        return v, None
    try:
        neuf = obtenir()
    except (Erreur, SyntaxError, *INATTENDU) as e:  # SyntaxError : un XML mal formé
        if v is not None:
            return v, time.time() - age
        raise e if isinstance(e, Erreur) else Erreur("Donnée indisponible pour ce titre.")
    cache.ecrire(cle, neuf)
    return neuf, None


def garder(cle, duree, obtenir):
    """La valeur en réserve, sinon la télécharge. En cas de panne, sert l'ancienne plutôt que rien."""
    return garder_date(cle, duree, obtenir)[0]
