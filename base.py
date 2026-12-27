"""Où sont les données, les réglages, et l'ajout d'opérations sans doublon. Les montants sont des centimes entiers, dans la devise du compte."""
import os
import subprocess
from collections import defaultdict
from datetime import date as Jour, timedelta
from pathlib import Path

import stockage
from moteur.classement import cle_marchand

DOSSIER = Path(os.environ.get("BUDGET_DONNEES", Path.home() / ".local/share/mon-budget"))


def ouvrir(chemin=None):
    """Ouvre la vraie base, ou une base en mémoire si chemin == ':memory:'."""
    if chemin is None:
        DOSSIER.mkdir(parents=True, exist_ok=True, mode=0o700)
        DOSSIER.chmod(0o700)
        chemin = DOSSIER / "budget.db"
        chemin.touch(mode=0o600)
        chemin.chmod(0o600)
    return stockage.ouvrir(chemin)


def environnement():
    """Lancé au démarrage du PC, le serveur ne connaît pas encore l'écran : on demande à la session en cours."""
    env = dict(os.environ)
    if "WAYLAND_DISPLAY" not in env and "DISPLAY" not in env:
        try:
            r = subprocess.run(["systemctl", "--user", "show-environment"], capture_output=True, text=True, timeout=5).stdout
            env |= dict(l.split("=", 1) for l in r.splitlines() if l.split("=")[0] in (
                "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_SESSION_TYPE", "XDG_CURRENT_DESKTOP"))
        except (OSError, subprocess.TimeoutExpired):
            pass
    env["PATH"] = env.get("PATH", "/usr/bin") + ":" + str(Path.home() / ".local/bin")
    return env


def lire_reglage(db, cle, defaut=None):
    r = db.execute("SELECT valeur FROM reglages WHERE cle=?", (cle,)).fetchone()
    return r[0] if r else defaut


def ecrire_reglage(db, cle, valeur):
    db.execute("INSERT OR REPLACE INTO reglages VALUES(?,?)", (cle, str(valeur)))


def _deplacee(db, compte, date, libelle, montant, groupes, depuis, jusqua):
    """L'opération déjà connue dont la banque a seulement changé la date, s'il y en a une.

    Il faut le même marchand, le même montant, cinq jours d'écart au plus, et que l'ancienne date ait disparu de ce que
    la banque renvoie : deux vrais achats identiques y figurent tous les deux."""
    j = Jour.fromisoformat(date)
    proches = {}
    for r in db.execute("SELECT id, date, libelle, supprimee FROM operations WHERE compte=? AND montant=? AND saisie IS NULL AND date<>? AND date BETWEEN ? AND ?",
                        (compte, montant, date, max(depuis, (j - timedelta(days=5)).isoformat()), min(jusqua, (j + timedelta(days=5)).isoformat()))):
        proches.setdefault(r["date"], []).append(r)
    for autre in sorted(proches, key=lambda d: abs((Jour.fromisoformat(d) - j).days)):
        if len(proches[autre]) > len(groupes.get((autre, montant), ())):
            for r in proches[autre]:
                if not r["supprimee"] and cle_marchand(r["libelle"]) == cle_marchand(libelle):
                    return r["id"]


def _notee(db, compte, date, libelle, montant):
    """L'opération notée à la main que la banque confirme : même compte, même montant, quelques jours d'écart.

    Entre plusieurs, le même marchand passe d'abord, puis la date la plus proche. Une banque date souvent après l'achat, rarement avant."""
    j = Jour.fromisoformat(date)
    l = db.execute("SELECT id, date, libelle, note FROM operations WHERE compte=? AND montant=? AND saisie IS NOT NULL AND supprimee IS NULL AND date BETWEEN ? AND ?",
                   (compte, montant, (j - timedelta(days=10)).isoformat(), (j + timedelta(days=2)).isoformat())).fetchall()
    return min(l, key=lambda r: (cle_marchand(r["libelle"]) != cle_marchand(libelle), abs((Jour.fromisoformat(r["date"]) - j).days), r["id"]), default=None)


def ajouter_operations(db, compte, operations, depuis=None):
    """Ajoute des opérations [(date, libellé, montant)] sans créer de doublon.

    On compare le NOMBRE d'opérations de même date et même montant : une synchro et
    un fichier CSV décrivent souvent la même opération avec des libellés différents,
    alors que deux cafés identiques le même jour sont bien deux opérations.
    « depuis » : premier jour demandé à la banque ; à défaut, celui de la plus ancienne opération reçue.
    """
    operations = list(operations)
    if not operations:
        return 0
    jours = [o[0] for o in operations]
    depuis, jusqua = min(depuis or min(jours), min(jours)), Jour.today().isoformat() if depuis else max(jours)
    groupes = defaultdict(list)
    for date, libelle, montant in operations:
        groupes[date, montant].append(" ".join(libelle.split()) or "Sans libellé")
    recues = {k: list(l) for k, l in groupes.items()}
    ajoutees = 0
    for (date, montant), libelles in groupes.items():
        connus = [r[0] for r in db.execute(
            "SELECT libelle FROM operations WHERE compte=? AND date=? AND montant=? AND saisie IS NULL",
            (compte, date, montant))]
        manque = len(libelles) - len(connus)
        for deja in connus:
            if deja in libelles:
                libelles.remove(deja)
        for libelle in libelles[:max(0, manque)]:
            if notee := _notee(db, compte, date, libelle, montant):
                # La banque a raison sur la date et le libellé ; ta catégorie reste, et ton nom devient une note si elle n'en avait pas.
                note = notee["note"] or (notee["libelle"] if cle_marchand(notee["libelle"]) != cle_marchand(libelle) else None)
                db.execute("UPDATE operations SET date=?, libelle=?, note=?, saisie=NULL WHERE id=?", (date, libelle, note, notee["id"]))
                continue
            if ident := _deplacee(db, compte, date, libelle, montant, recues, depuis, jusqua):
                db.execute("UPDATE operations SET date=? WHERE id=?", (date, ident))
                continue
            db.execute("INSERT INTO operations(compte,date,libelle,montant) VALUES(?,?,?,?)",
                       (compte, date, libelle, montant))
            ajoutees += 1
    return ajoutees
