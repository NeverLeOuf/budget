"""Les cours, d'où qu'ils viennent. Chaque fournisseur est essayé dans l'ordre ; si aucun ne répond, le dernier cours connu sert, avec sa date."""
import re

from sources import sante
from sources.contrat import INATTENDU, Absent, Erreur, FormatChange
from sources.marches.yahoo import Yahoo
from sources.reserve import garder, garder_date

SYMBOLE = re.compile(r"[A-Z0-9.^=\-]{1,20}")


def verifier(symbole):
    s = (symbole or "").strip().upper()
    if not SYMBOLE.fullmatch(s):
        raise Erreur("Symbole invalide.")
    return s


class Cours:
    def __init__(self, *fournisseurs):
        self.fournisseurs = fournisseurs

    def _demander(self, methode, *arguments):
        echec = None
        for f in self.fournisseurs:
            try:
                r = getattr(f, methode)(*arguments)
            except (Erreur, *INATTENDU) as e:
                e = e if isinstance(e, Erreur) else FormatChange(f"{f.nom} a changé la forme de ses données.")
                sante.marches.noter(f.cle, f.nom, None if isinstance(e, Absent) else e)  # « introuvable » est une réponse
                echec = echec or e
                continue
            sante.marches.noter(f.cle, f.nom)
            return r
        raise echec

    def chercher(self, texte):
        q = texte.strip()[:60]
        return garder("q:" + q.lower(), 7 * 86400, lambda: [x for x in self._demander("chercher", q) if SYMBOLE.fullmatch(x["symbole"])]) if q else []

    def graphe(self, symbole, periode="10y", pas="1d", duree=900):
        """Le graphe du contrat. « ancien » : date de réception, quand aucun fournisseur ne répond et que ce cours vient de la réserve."""
        s = verifier(symbole)
        v, ancien = garder_date(f"g:{s}:{periode}:{pas}", duree, lambda: self._demander("graphe", s, periode, pas))
        return v | {"ancien": ancien} if ancien else v

    def fondamentaux(self, symbole):
        s = verifier(symbole)
        return garder("f:" + s, 86400, lambda: self._demander("fondamentaux", s))


cours = Cours(Yahoo())
