"""Le fil de fond : les petites écritures que l'affichage d'une page demande, et le patrimoine du jour.

Une requête GET n'écrit jamais elle-même. Elle dépose ici ce qui doit l'être, et répond sans attendre."""
import queue
import threading
from datetime import date

import moteur
from moteur.patrimoine import par_type

PAUSE = 600  # secondes : un nouveau jour est noté même si rien ne change
_taches = queue.SimpleQueue()


def plus_tard(tache, *arguments):
    _taches.put((tache, arguments))


def relever(db):
    """Note le patrimoine du jour, pour les courbes. Au démarrage, prépare aussi les calculs avant la première page."""
    auj, v = date.today(), moteur.vue(db)
    comptes = v.comptes(auj)
    if any(c["solde"] is not None for c in comptes):
        moteur.noter_patrimoine(db, auj.isoformat(), par_type(comptes))
    moteur.vue(db).socle(auj)


def vider():
    """Fait tout ce qui attend, chaque tâche une seule fois même si elle a été demandée plusieurs fois."""
    taches = {}
    while not _taches.empty():
        taches[_taches.get()] = None
    for tache, arguments in taches:
        _faire(tache, *arguments)


def _faire(tache, *arguments):
    try:
        tache(*arguments)
    except Exception as e:  # disque plein, base occupée : le fil continue, la prochaine demande réessaiera
        print("Travail de fond :", tache.__name__, type(e).__name__, e, flush=True)


def _boucle(db):
    while True:
        _faire(relever, db)
        try:
            tache = _taches.get(timeout=PAUSE)
        except queue.Empty:
            continue
        if tache[0] is not relever:
            _faire(tache[0], *tache[1])
        vider()


def demarrer(db):
    db.signaler = lambda tables: tables & {"comptes", "changes"} and plus_tard(relever, db)
    threading.Thread(target=_boucle, args=(db,), daemon=True).start()
