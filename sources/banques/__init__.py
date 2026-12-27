"""Les banques branchées sur l'app. Ajouter une source, c'est ajouter une ligne ici."""
from sources.banques.boursobank import BOURSOBANK
from sources.banques.enable_banking import EnableBanking
from sources.banques.fortuneo import FORTUNEO
from sources.banques.societe_generale import SOCIETE_GENERALE
from sources.contrat import Erreur

AGREGATEURS = {a.cle: a for a in (EnableBanking,)}
PAR_DEFAUT = EnableBanking.cle  # celui des nouvelles connexions ; une banque déjà connectée garde le sien
SITES = {s.cle: s for s in (BOURSOBANK, FORTUNEO, SOCIETE_GENERALE)}


def agregateur(db, cle=None):
    """L'agrégateur prêt à servir, ou une Erreur qui dit quoi faire."""
    classe = AGREGATEURS.get(cle or PAR_DEFAUT)
    if not classe:
        raise Erreur("Cette connexion vient d'un service que cette version ne connaît pas. Reconnecte la banque.")
    a = classe.ouvrir(db)
    if not a:
        raise Erreur(f"Ajoute d'abord ta clé {classe.nom}.")
    return a


def configure(db):
    return AGREGATEURS[PAR_DEFAUT].ouvrir(db) is not None


def site(cle):
    if cle not in SITES:
        raise Erreur("Banque non prise en charge.")
    return SITES[cle]
