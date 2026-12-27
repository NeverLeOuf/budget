"""Copies de la base : une par jour à côté d'elle, et une dans un second dossier choisi par l'utilisateur (clé USB, autre disque…).

En remettre une en place, app fermée : python3 sauvegarde.py (liste les copies), puis python3 sauvegarde.py copie.db"""
import os
import re
import shutil
import socket
import sqlite3
import sys
import time
from datetime import date, datetime
from pathlib import Path

import base
from sources.contrat import Erreur

NOM = re.compile(r"mon-budget-(\d{4}-\d\d)-\d\d\.db")
JOURS = 14  # copies quotidiennes gardées ; au-delà, la dernière de chaque mois pendant un an
MOIS = 12


def ici():
    return base.DOSSIER / "sauvegardes"


def copies(dossier):
    """Les copies présentes, de la plus ancienne à la plus récente."""
    try:
        return sorted(f for f in Path(dossier).iterdir() if NOM.fullmatch(f.name))
    except OSError:
        return []


def ranger(dossier):
    l = copies(dossier)
    par_mois = {NOM.fullmatch(f.name)[1]: f for f in l}
    gardees = {*l[-JOURS:], *list(par_mois.values())[-MOIS:]}
    for f in l:
        if f not in gardees:
            f.unlink()


def copier(db, dossier, dehors=False):
    """Écrit la copie du jour. Le nom définitif n'est posé qu'une fois la copie complète et vérifiée."""
    but = Path(dossier) / f"mon-budget-{date.today().isoformat()}.db"
    essai = but.with_suffix(".tmp")
    try:
        essai.unlink(missing_ok=True)
        essai.touch(mode=0o600)
        c = sqlite3.connect(str(essai))
        try:
            with db.lecture() as l:
                l.backup(c)
            if dehors:  # une clé USB se perd : les accès de tes appareils n'y figurent pas
                c.execute("PRAGMA secure_delete=ON")
                c.execute("DELETE FROM appareils")
                c.execute("DELETE FROM reglages WHERE cle='relais'")
                c.commit()
                c.execute("VACUUM")
            c.execute("PRAGMA journal_mode=DELETE")  # un seul fichier, sans journal à côté
            if c.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise Erreur("La copie est abîmée.")
        finally:
            c.close()
        os.replace(essai, but)
        ranger(dossier)
    except (OSError, sqlite3.Error) as e:
        try:
            essai.unlink(missing_ok=True)
        except OSError:
            pass
        raise Erreur(f"Copie impossible dans {dossier} : {getattr(e, 'strerror', None) or e}")


def choisir(db, dossier):
    """Enregistre le second dossier après une première copie réussie ; vide, l'oublie."""
    dossier = str(dossier or "").strip()
    if dossier:
        d = Path(dossier).expanduser()
        if not d.is_absolute() or not d.is_dir():
            raise Erreur("Ce dossier n'existe pas. Indique son chemin complet, disque branché.")
        d = d.resolve()
        if d.is_relative_to(base.DOSSIER.resolve()):
            raise Erreur("Choisis un dossier ailleurs que celui des données de l'app.")
        copier(db, d, dehors=True)
        dossier = str(d)
    with db.ecriture():
        base.ecrire_reglage(db, "sauvegarde", dossier)


def passer(db):
    """Fait les copies du jour qui manquent."""
    with db.lecture() as l:
        if not l.execute("SELECT 1 FROM comptes").fetchone():
            return
        dehors = base.lire_reglage(l, "sauvegarde")
    du_jour = f"mon-budget-{date.today().isoformat()}.db"
    if not (ici() / du_jour).exists():
        ici().mkdir(mode=0o700, exist_ok=True)
        copier(db, ici())
    # Sans copie déjà présente, le disque n'est sans doute pas branché : ne pas écrire à sa place, sur celui du PC.
    if dehors and copies(dehors) and not (Path(dehors) / du_jour).exists():
        copier(db, dehors, dehors=True)


def en_continu(db):
    while True:
        try:
            passer(db)
        except Exception as e:  # disque plein ou retiré : nouvel essai plus tard, l'app continue
            print("Sauvegarde :", e, flush=True)
        time.sleep(600)


def etat(db):
    with db.lecture() as l:
        dehors = base.lire_reglage(l, "sauvegarde") or ""
    jour = lambda l: l[-1].stem[-10:] if l else None
    loin = copies(dehors) if dehors else []
    try:
        meme = bool(dehors) and os.stat(dehors).st_dev == os.stat(base.DOSSIER).st_dev
    except OSError:
        meme = False
    return {"ici": str(ici()), "derniere": jour(copies(ici())), "n": len(copies(ici())), "dehors": dehors, "dehors_derniere": jour(loin), "meme_disque": meme}


def verifier(fichier):
    """Lève Erreur si ce fichier n'est pas une base Mon Budget saine."""
    try:
        c = sqlite3.connect(f"{Path(fichier).resolve().as_uri()}?mode=ro", uri=True)
        try:
            if c.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise Erreur("Cette copie est abîmée.")
            c.execute("SELECT 1 FROM comptes, operations LIMIT 1")
        finally:
            c.close()
    except sqlite3.Error as e:
        raise Erreur(f"Ce fichier n'est pas une base Mon Budget lisible : {e}")


def restaurer(copie):
    """Remet une copie en place. La base actuelle, avec son journal, est mise de côté et jamais effacée."""
    copie, but = Path(copie).expanduser(), base.DOSSIER / "budget.db"
    if not copie.is_file():
        raise Erreur(f"Copie introuvable : {copie}")
    verifier(copie)
    base.DOSSIER.mkdir(parents=True, exist_ok=True, mode=0o700)
    essai = but.with_suffix(".tmp")
    try:
        essai.touch(mode=0o600)
        shutil.copyfile(copie, essai)
        verifier(essai)
        cote = ici() / f"avant-restauration-{datetime.now():%Y-%m-%d-%H%M%S-%f}"
        # Le journal d'une base ne doit jamais rester à côté d'une autre : SQLite l'y rejouerait.
        for fin in ("", "-wal", "-shm"):
            if (f := but.with_name(but.name + fin)).exists():
                cote.mkdir(parents=True, exist_ok=True, mode=0o700)
                f.rename(cote / f.name)
        os.replace(essai, but)
    finally:
        essai.unlink(missing_ok=True)
    return cote if cote.exists() else None


def ouverte():
    """Vrai si l'app tourne."""
    try:
        socket.create_connection(("127.0.0.1", int(os.environ.get("BUDGET_PORT", 8765))), 1).close()
        return True
    except OSError:
        return False


def main(arguments):
    if not arguments:
        l = sorted(ici().glob("*.db"), key=lambda f: f.stat().st_mtime)
        return "\n".join(map(str, l)) or f"Aucune copie dans {ici()}."
    if ouverte():
        raise Erreur("Ferme d'abord Mon Budget : systemctl --user stop mon-budget, ou attends 30 minutes sans page ouverte.")
    cote = restaurer(arguments[0])
    return "Copie remise en place." + (f" La base d'avant est gardée dans {cote}." if cote else "")


if __name__ == "__main__":
    try:
        print(main(sys.argv[1:]))
    except Erreur as e:
        sys.exit(str(e))
