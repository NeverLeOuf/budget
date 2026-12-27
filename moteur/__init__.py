"""Le moteur de calcul. Chaque fonction part d'une base et rend des chiffres prêts à afficher, sans rien y écrire.

Tout passe par vue() : une image des données à un instant, tenue à jour en ne relisant que les lignes changées.
Ces résultats sont partagés entre les pages : ne jamais les modifier, en faire une copie."""
import threading
from datetime import date

import devises
from moteur import patrimoine, statistiques
from moteur.classement import CATEGORIES, GROUPES, HORS_DEPENSES, cle_marchand, nom_lisible, simplifier
from moteur.dates import ajouter_mois
from moteur.etat import TAUX_LIVRET_A, socle
from moteur.livre import Livre
from moteur.patrimoine import noms_courts, noter as noter_patrimoine

__all__ = ["CATEGORIES", "GROUPES", "HORS_DEPENSES", "TAUX_LIVRET_A", "ajouter_mois", "annee", "charger", "chercher", "cle_marchand", "etat", "flux",
           "lire_comptes", "nom_lisible", "noms_courts", "noter_patrimoine", "remboursables", "simplifier", "vue"]

DONNEES = {"operations", "comptes", "regles", "changes"}  # ce dont dépendent les opérations et les soldes


class Vue:
    """Les données à un instant. « gardes » : les calculs qui en sont tirés, repris d'une vue à l'autre s'ils restent vrais."""
    def __init__(self, avant=None):
        self.__dict__.update(avant.__dict__ if avant else {})
        self.verrou, self.socles = threading.Lock(), {}

    def comptes(self, auj):
        return patrimoine.comptes_affiches(self.lignes_comptes, self.changes, auj)

    def socle(self, auj):
        with self.verrou:
            if auj not in self.socles:
                self.socles = {**(self.socles if len(self.socles) < 3 else {}), auj: socle(self, auj)}
            return self.socles[auj]

    def garder(self, cle, calculer):
        """Un résultat qui ne dépend que des comptes et des opérations."""
        gardes = self.gardes
        if cle not in gardes:
            if len(gardes) > 20:
                gardes.clear()
            gardes[cle] = calculer()
        return gardes[cle]


LECTURES = {  # morceau de la vue : (tables dont il dépend, lecture)
    "changes": ({"changes"}, devises.Changes),
    "lignes_comptes": ({"comptes"}, lambda c: [dict(r) for r in c.execute("SELECT * FROM comptes ORDER BY type, banque, nom")]),
    "sessions": ({"sessions"}, lambda c: [dict(r) for r in c.execute("SELECT * FROM sessions")]),
    "budgets": ({"budgets"}, lambda c: dict(c.execute("SELECT categorie, montant FROM budgets").fetchall())),
    "objectifs": ({"objectifs"}, lambda c: [dict(r) for r in c.execute("SELECT * FROM objectifs ORDER BY echeance")]),
    "historique": ({"historique"}, lambda c: [list(r) for r in c.execute("SELECT jour, total FROM historique ORDER BY jour")]),
    "historique_types": ({"historique_types"}, lambda c: patrimoine.historique_types(c.execute("SELECT jour, type, total FROM historique_types ORDER BY jour")))}
SUIVIES = DONNEES.union(*(t for t, _ in LECTURES.values()))


def vue(db):
    with db.instantane() as (cnx, contenu, touches):
        if touches is not None and not SUIVIES & touches.keys():
            return contenu["vue"]
        if touches is None:
            contenu.clear()
            contenu["livre"] = Livre()
        v, livre = Vue(contenu.get("vue")), contenu["livre"]
        for nom, (tables, lire) in LECTURES.items():
            if touches is None or tables & touches.keys():
                setattr(v, nom, lire(cnx))
        change = (touches is None or DONNEES & touches.keys()) and livre.actualiser(cnx, touches, v.lignes_comptes, v.changes)
        if change or touches is None:
            v.mois, v.groupes, v.sorties = livre.mois, livre.groupes, livre.sorties
            v.ops = [o for m in v.mois.values() for o in m.ops]
            v.premier = v.ops[-1]["jour"] if v.ops else None
        if touches is None or DONNEES & touches.keys():
            v.gardes = {}
        contenu["vue"] = v
        return v


def lire_comptes(db, aujourdhui=None):
    return vue(db).comptes(aujourdhui or date.today())


def charger(db):
    """Toutes les opérations, de la plus récente à la plus ancienne, en euros. « montant » est ta part, « entier » le montant complet."""
    return vue(db).ops


def etat(db, mois=None, aujourdhui=None):
    auj, v = aujourdhui or date.today(), vue(db)
    s = v.socle(auj)
    m = statistiques.du_mois(v.mois, mois, auj)
    ops, noms = v.mois[m["mois"]].ops if m["mois"] in v.mois else [], noms_courts(s["comptes"])
    return s | m | {"operations": [statistiques.ligne(o, noms) for o in ops]}


def annee(db, an=None, aujourdhui=None):
    return statistiques.annee(vue(db).mois, an, aujourdhui or date.today())


def flux(db, periode="mois", mois=None, aujourdhui=None):
    v = vue(db)
    return statistiques.flux(v.mois, {c["id"] for c in v.lignes_comptes if c["type"] == "courant"}, periode, mois, aujourdhui or date.today())


def chercher(db, q="", cat="", limite=1000, sens="", periode="", aujourdhui=None):
    auj, v = aujourdhui or date.today(), vue(db)
    comptes = v.comptes(auj)
    return statistiques.chercher(v.mois, comptes, noms_courts(comptes), q, cat, limite, sens, periode, auj)


def remboursables(db, ident):
    v = vue(db)
    return statistiques.remboursables(v.mois, noms_courts(v.comptes(date.today())), ident)
