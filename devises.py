"""Taux de change de référence de la Banque centrale européenne.

Le fichier complet, le même pour tout le monde, est téléchargé : la BCE ne sait pas quelles devises t'intéressent.
Chaque opération est convertie au taux de son jour, un solde au dernier taux connu. Sans taux, le compte est signalé et ne compte pas :
additionner des dollars et des euros donnerait un total faux sans le dire."""
import csv
import io
import re
import time
import zipfile
from bisect import bisect_right
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

import argent

ADRESSE = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist"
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


def lire_xml(octets):
    """{devise: [(jour, taux)]} depuis le fichier des 90 derniers jours."""
    res, jour = {}, None
    for j, d, t in re.findall(r"<Cube time=['\"](\d{4}-\d\d-\d\d)['\"]|<Cube currency=['\"]([A-Z]{3})['\"] rate=['\"]([\d.]+)['\"]", octets.decode("utf-8", "replace")):
        if j:
            jour = j
        elif jour:
            res.setdefault(d, []).append((jour, t))
    return res


def lire_zip(octets):
    """Le même format, depuis l'historique complet (1999)."""
    with zipfile.ZipFile(io.BytesIO(octets)) as z:
        info = z.infolist()[0]
        if info.file_size > 50_000_000:
            raise ValueError("fichier trop gros")
        lignes = csv.reader(io.StringIO(z.read(info).decode("utf-8", "replace")))
    noms, res = [n.strip() for n in next(lignes)], {}
    for l in lignes:
        if l and re.fullmatch(r"\d{4}-\d\d-\d\d", l[0].strip()):
            for d, t in zip(noms[1:], l[1:]):
                if re.fullmatch(r"\d+(\.\d+)?", t.strip()):
                    res.setdefault(d, []).append((l[0].strip(), t.strip()))
    return res


def enregistrer(db, tables, voulues):
    for d in voulues:
        l = []
        for jour, t in tables.get(d, []):
            try:
                if Decimal(t) > 0:
                    l.append((d, jour, t))
            except InvalidOperation:
                continue
        db.executemany("INSERT OR REPLACE INTO changes VALUES(?,?,?)", l)
    db.commit()


_essai = {}


def actualiser(db, verrou, telecharger, force=False):
    """Complète les taux des devises de tes comptes. Ne demande rien si tout est en euros."""
    with verrou:
        voulues = {r[0] for r in db.execute("SELECT DISTINCT devise FROM comptes WHERE devise<>'EUR'")}
        connus = dict(db.execute("SELECT devise, MAX(jour) FROM changes GROUP BY devise").fetchall())
    ancien = (date.today() - timedelta(days=80)).isoformat()
    tout = {d for d in voulues if connus.get(d, "") < ancien}  # première fois, ou longue absence : l'historique complet
    # La BCE publie vers 16 h les jours ouvrés : inutile de redemander sans cesse.
    recent = {d for d in voulues - tout if connus[d] < date.today().isoformat()}
    if not tout and not recent or not force and time.monotonic() - _essai.get(id(db), -1e9) < 4 * 3600:
        return False
    _essai[id(db)] = time.monotonic()
    tables = lire_zip(telecharger(ADRESSE + ".zip")) if tout else lire_xml(telecharger(ADRESSE + "-90d.xml"))
    with verrou:
        enregistrer(db, tables, voulues)
    return True
