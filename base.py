"""Stockage local (SQLite). Tous les montants sont en centimes, en nombres entiers."""
import os
import sqlite3
import subprocess
from collections import defaultdict
from datetime import date as Jour, timedelta
from pathlib import Path

from analyse import cle_marchand

DOSSIER = Path(os.environ.get("BUDGET_DONNEES", Path.home() / ".local/share/mon-budget"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS comptes(
  id TEXT PRIMARY KEY, nom TEXT NOT NULL, banque TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'courant', solde INTEGER, solde_date TEXT,
  source TEXT NOT NULL DEFAULT 'csv', uid TEXT, session TEXT, maj TEXT);
CREATE TABLE IF NOT EXISTS operations(
  id INTEGER PRIMARY KEY, compte TEXT NOT NULL REFERENCES comptes(id),
  date TEXT NOT NULL, libelle TEXT NOT NULL, montant INTEGER NOT NULL, categorie TEXT);
CREATE INDEX IF NOT EXISTS op_date ON operations(compte, date);
CREATE TABLE IF NOT EXISTS regles(cle TEXT PRIMARY KEY, categorie TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, banque TEXT NOT NULL, fin TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reglages(cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS budgets(categorie TEXT PRIMARY KEY, montant INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS objectifs(id INTEGER PRIMARY KEY, nom TEXT NOT NULL, cible INTEGER NOT NULL, deja INTEGER NOT NULL, echeance TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS suivis(symbole TEXT PRIMARY KEY, nom TEXT NOT NULL, bas REAL, haut REAL);
CREATE TABLE IF NOT EXISTS positions(id INTEGER PRIMARY KEY, symbole TEXT NOT NULL, nom TEXT NOT NULL, quantite REAL NOT NULL, pru REAL NOT NULL);
CREATE TABLE IF NOT EXISTS appareils(jeton TEXT PRIMARY KEY, nom TEXT NOT NULL, cree TEXT NOT NULL, vu TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS historique(jour TEXT PRIMARY KEY, total INTEGER NOT NULL);
"""
# Ajoutées après coup : une base plus ancienne les reçoit à l'ouverture.
COLONNES = [("comptes", "details", "TEXT"),
            ("comptes", "part", "INTEGER NOT NULL DEFAULT 100"),  # ta part d'un compte joint, en %
            ("operations", "note", "TEXT"), ("operations", "rembourse", "INTEGER"),  # la dépense que cette rentrée rembourse
            ("operations", "supprimee", "INTEGER"),  # cachée, mais gardée : la prochaine synchro ne la rajoute pas
            ("appareils", "comptes", "TEXT")]  # NULL : tes appareils ; sinon les seuls comptes montrés à un invité


def ouvrir(chemin=None):
    """Ouvre la vraie base, ou une base en mémoire si chemin == ':memory:'."""
    if chemin is None:
        DOSSIER.mkdir(parents=True, exist_ok=True, mode=0o700)
        DOSSIER.chmod(0o700)
        chemin = DOSSIER / "budget.db"
        chemin.touch(mode=0o600)
        chemin.chmod(0o600)
    db = sqlite3.connect(str(chemin), check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.executescript(SCHEMA)
    for table, colonne, genre in COLONNES:
        if colonne not in [r[1] for r in db.execute(f"PRAGMA table_info({table})")]:
            db.execute(f"ALTER TABLE {table} ADD COLUMN {colonne} {genre}")
    return db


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
    for r in db.execute("SELECT id, date, libelle, supprimee FROM operations WHERE compte=? AND montant=? AND date<>? AND date BETWEEN ? AND ?",
                        (compte, montant, date, max(depuis, (j - timedelta(days=5)).isoformat()), min(jusqua, (j + timedelta(days=5)).isoformat()))):
        proches.setdefault(r["date"], []).append(r)
    for autre in sorted(proches, key=lambda d: abs((Jour.fromisoformat(d) - j).days)):
        if len(proches[autre]) > len(groupes.get((autre, montant), ())):
            for r in proches[autre]:
                if not r["supprimee"] and cle_marchand(r["libelle"]) == cle_marchand(libelle):
                    return r["id"]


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
            "SELECT libelle FROM operations WHERE compte=? AND date=? AND montant=?",
            (compte, date, montant))]
        manque = len(libelles) - len(connus)
        for deja in connus:
            if deja in libelles:
                libelles.remove(deja)
        for libelle in libelles[:max(0, manque)]:
            if ident := _deplacee(db, compte, date, libelle, montant, recues, depuis, jusqua):
                db.execute("UPDATE operations SET date=? WHERE id=?", (date, ident))
                continue
            db.execute("INSERT INTO operations(compte,date,libelle,montant) VALUES(?,?,?,?)",
                       (compte, date, libelle, montant))
            ajoutees += 1
    return ajoutees
