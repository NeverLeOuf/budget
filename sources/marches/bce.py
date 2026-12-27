"""Taux de change de référence de la Banque centrale européenne.

Le fichier complet, le même pour tout le monde, est téléchargé : la BCE ne sait pas quelles devises t'intéressent."""
import csv
import io
import re
import time
import zipfile
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

from sources import reseau, sante
from sources.contrat import INATTENDU, Douteux, Erreur, FormatChange

ADRESSE = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist"
SAUT = 3  # un taux récent qui triple ou tombe au tiers d'un jour à l'autre est une erreur de lecture, pas un mouvement de marché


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


def controler(tables, voulues, connus, ancien):
    """Refuse un fichier vide ou un taux récent incohérent avec le précédent. connus : {devise: dernier taux enregistré}."""
    if not tables:
        raise FormatChange("Le fichier des taux de change a changé de forme.")
    for d in voulues:
        avant = connus.get(d)
        for jour, t in sorted(tables.get(d, [])):
            if jour < ancien:
                continue
            if avant and not 1 / SAUT < Decimal(t) / Decimal(avant) < SAUT:
                raise Douteux(f"Taux de change {d} peu crédible le {jour} : l'ancien est gardé.")
            avant = t


_essai = {}


def actualiser(db, telecharger=reseau.telecharger, force=False):
    """Complète les taux des devises de tes comptes. Ne demande rien si tout est en euros."""
    with db.lecture() as l:
        voulues = {r[0] for r in l.execute("SELECT DISTINCT devise FROM comptes WHERE devise<>'EUR'")}
        dernier = {d: (j, t) for d, j, t in l.execute("SELECT devise, MAX(jour), taux FROM changes GROUP BY devise")}
    ancien = (date.today() - timedelta(days=80)).isoformat()
    tout = {d for d in voulues if d not in dernier or dernier[d][0] < ancien}  # première fois, ou longue absence : l'historique complet
    # La BCE publie vers 16 h les jours ouvrés : inutile de redemander sans cesse.
    recent = {d for d in voulues - tout if dernier[d][0] < date.today().isoformat()}
    if not tout and not recent or not force and time.monotonic() - _essai.get(id(db), -1e9) < 4 * 3600:
        return False
    _essai[id(db)] = time.monotonic()
    try:
        tables = lire_zip(telecharger(ADRESSE + ".zip")) if tout else lire_xml(telecharger(ADRESSE + "-90d.xml"))
        controler(tables, voulues, {d: t for d, (_, t) in dernier.items() if d not in tout}, ancien)
    except (Erreur, InvalidOperation, zipfile.BadZipFile, StopIteration, *INATTENDU) as e:
        e = e if isinstance(e, Erreur) else FormatChange("Le fichier des taux de change a changé de forme.")
        sante.marches.noter("bce", "Banque centrale européenne", e)
        raise e
    sante.marches.noter("bce", "Banque centrale européenne")
    with db.ecriture():
        enregistrer(db, tables, voulues)
    return True
