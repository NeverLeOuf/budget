"""Ce que doit fournir une source, et les façons dont elle peut échouer.

Une source ne touche jamais à la base : elle rend ce qu'elle a lu, ou lève une Erreur. `releve.py` décide ensuite de ce qui est enregistré."""
from typing import NamedTuple


# ---------- Échecs ----------

class Erreur(Exception):
    """Message destiné à l'utilisateur. « genre » dit à `sante.py` ce qu'il faut en retenir."""
    genre = "panne"


class HorsLigne(Erreur):
    """Pas de réponse : réseau coupé, ou service arrêté."""
    genre = "reseau"


class Limite(Erreur):
    """Trop de demandes. La source va bien, il faut attendre."""
    genre = "limite"


class AccesPerdu(Erreur):
    """L'accord donné à la banque a expiré ou a été retiré : à reconnecter."""
    genre = "acces"


class FormatChange(Erreur):
    """La source a répondu, mais plus sous la forme attendue : l'adaptateur est à corriger."""
    genre = "format"


class Absent(Erreur):
    """La source a répondu que cette donnée n'existe pas. Elle fonctionne."""
    genre = "absent"


class Abandon(Erreur):
    """L'utilisateur a fermé la fenêtre ou n'a pas terminé."""
    genre = "abandon"


class Douteux(Erreur):
    """Lecture lisible mais peu crédible. Rien n'est enregistré sans confirmation.
    ecarts : [{nom, avant, apres}], vide si confirmer n'aurait pas de sens. lecture : ce qui serait enregistré."""
    genre = "douteux"

    def __init__(self, message, ecarts=(), lecture=None):
        super().__init__(message)
        self.ecarts, self.lecture = list(ecarts), lecture


INATTENDU = (KeyError, IndexError, TypeError, ValueError, AttributeError)  # ce que lève la lecture d'une réponse qui a changé de forme


# ---------- Banques ----------

class Releve(NamedTuple):
    """Un compte lu chez un agrégateur. Montants en centimes, dates ISO."""
    solde: int | None  # None : la banque ne l'a pas donné
    devise: str
    operations: list  # [(date, libellé, montant)]
    depuis: str | None  # premier jour couvert, None si la banque a pu en donner moins que demandé
    ecartees: int = 0  # opérations dans une autre devise que le compte


class Session(NamedTuple):
    """L'accord donné à une banque. comptes : [{id, uid, nom, type, devise}] ; « id » reste le même après une reconnexion, « uid » peut changer."""
    id: str
    fin: str
    comptes: list


class Agregateur:
    """Un service qui lit les comptes tout seul, une fois l'accord donné : Enable Banking aujourd'hui, Powens ou Bridge demain."""
    cle: str
    nom: str

    @classmethod
    def ouvrir(cls, db):
        """L'adaptateur prêt à servir avec les accès de cette base, ou None s'ils manquent."""
        raise NotImplementedError

    @classmethod
    def configurer(cls, db, champs):
        """Enregistre les accès saisis dans l'app."""
        raise NotImplementedError

    def banques(self):
        """[{nom, beta, duree}], par ordre alphabétique."""
        raise NotImplementedError

    def connecter(self, banque):
        """(adresse où donner son accord, secret à garder, date de fin)."""
        raise NotImplementedError

    def terminer(self, adresse, secret, fin):
        """La Session, depuis l'adresse de retour."""
        raise NotImplementedError

    def lire(self, uid, derniere, devise):
        """Le Releve d'un compte. derniere : date de la dernière lecture, ou None."""
        raise NotImplementedError


class Site:
    """Une banque lue dans une fenêtre où l'utilisateur se connecte lui-même. Donne des soldes, pas d'opérations."""
    cle: str
    nom: str

    def relever(self):
        """[{id, nom, type, solde, details?}] : tous les comptes d'épargne, placements et prêts vus chez cette banque."""
        raise NotImplementedError


# ---------- Bourse ----------

class Marche:
    """Une source de cours. `marches.Cours` ajoute la réserve et le passage à la source suivante en cas de panne."""
    cle: str
    nom: str

    def chercher(self, texte):
        """[{symbole, nom, genre, place, secteur}]"""
        raise NotImplementedError

    def graphe(self, symbole, periode, pas):
        """{symbole, nom, court, genre, devise, place, prix, heure, jour, pts: [[t, clôture, clôture ajustée]], dividendes: [[t, montant]]}"""
        raise NotImplementedError

    def fondamentaux(self, symbole):
        """{poste comptable: [[date, montant, devise]]}"""
        raise NotImplementedError
