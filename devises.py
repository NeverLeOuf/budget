"""Conversion en euros, aux taux enregistrés par `sources/marches/bce.py`.

Chaque opération est convertie au taux de son jour, un solde au dernier taux connu. Sans taux, le compte est signalé et ne compte pas :
additionner des dollars et des euros donnerait un total faux sans le dire."""
import re
from bisect import bisect_right
from datetime import date
from decimal import Decimal

import argent

# Devises publiées chaque jour ouvré, proposées à la saisie.
CONNUES = ("EUR", "USD", "GBP", "CHF", "CAD", "JPY", "AUD", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "RON", "TRY", "CNY", "HKD", "SGD", "NZD",
           "KRW", "INR", "BRL", "MXN", "ZAR", "ILS", "THB", "IDR", "MYR", "PHP", "ISK")
PERIME = 10  # jours sans cotation tolérés : un long week-end, pas une devise abandonnée


def normaliser(code):
    """Le code ISO, ou None s'il n'est pas donné (« XXX » : la banque ne précise pas)."""
    c = str(code or "").strip().upper()
    return c if re.fullmatch(r"[A-Z]{3}", c) and c not in ("XXX", "XTS") else None


class Changes:
    """Les taux enregistrés, prêts à convertir."""
    def __init__(self, db):
        self.jours, self.taux = {}, {}
        for d, j, t in db.execute("SELECT devise, jour, taux FROM changes ORDER BY devise, jour"):
            self.jours.setdefault(d, []).append(j)
            self.taux.setdefault(d, []).append(Decimal(t))

    def en_euros(self, montant, devise, jour):
        """Centimes d'euro, ou None sans taux récent à cette date."""
        if devise == "EUR" or montant is None:
            return montant
        l = self.jours.get(devise, [])
        i = bisect_right(l, jour) - 1
        if i < 0 or (date.fromisoformat(jour) - date.fromisoformat(l[i])).days > PERIME:
            return None
        return argent.convertir(montant, self.taux[devise][i])
