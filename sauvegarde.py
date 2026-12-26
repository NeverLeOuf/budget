"""Copies de la base : une par jour à côté d'elle, et une dans un second dossier choisi par l'utilisateur (clé USB, autre disque…)."""
import os
import re
import sqlite3
import time
from datetime import date
from pathlib import Path

import base
from banque import Erreur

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


def copier(db, verrou, dossier, dehors=False):
    """Écrit la copie du jour. Le nom définitif n'est posé qu'une fois la copie complète et vérifiée."""
    but = Path(dossier) / f"mon-budget-{date.today().isoformat()}.db"
    essai = but.with_suffix(".tmp")
    try:
        essai.unlink(missing_ok=True)
        essai.touch(mode=0o600)
        c = sqlite3.connect(str(essai))
        try:
            with verrou:
                db.backup(c)
            if dehors:  # une clé USB se perd : les accès de tes appareils n'y figurent pas
                c.execute("PRAGMA secure_delete=ON")
                c.execute("DELETE FROM appareils")
                c.execute("DELETE FROM reglages WHERE cle='relais'")
                c.commit()
                c.execute("VACUUM")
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


def choisir(db, verrou, dossier):
    """Enregistre le second dossier après une première copie réussie ; vide, l'oublie."""
    dossier = str(dossier or "").strip()
    if dossier:
        d = Path(dossier).expanduser()
        if not d.is_absolute() or not d.is_dir():
            raise Erreur("Ce dossier n'existe pas. Indique son chemin complet, disque branché.")
        d = d.resolve()
        if d.is_relative_to(base.DOSSIER.resolve()):
            raise Erreur("Choisis un dossier ailleurs que celui des données de l'app.")
        copier(db, verrou, d, dehors=True)
        dossier = str(d)
    with verrou:
        base.ecrire_reglage(db, "sauvegarde", dossier)
        db.commit()


def passer(db, verrou):
    """Fait les copies du jour qui manquent."""
    with verrou:
        if not db.execute("SELECT 1 FROM comptes").fetchone():
            return
        dehors = base.lire_reglage(db, "sauvegarde")
    du_jour = f"mon-budget-{date.today().isoformat()}.db"
    if not (ici() / du_jour).exists():
        ici().mkdir(mode=0o700, exist_ok=True)
        copier(db, verrou, ici())
    # Sans copie déjà présente, le disque n'est sans doute pas branché : ne pas écrire à sa place, sur celui du PC.
    if dehors and copies(dehors) and not (Path(dehors) / du_jour).exists():
        copier(db, verrou, dehors, dehors=True)


def en_continu(db, verrou):
    while True:
        try:
            passer(db, verrou)
        except Exception as e:  # disque plein ou retiré : nouvel essai plus tard, l'app continue
            print("Sauvegarde :", e, flush=True)
        time.sleep(600)


def etat(db, verrou):
    with verrou:
        dehors = base.lire_reglage(db, "sauvegarde") or ""
    jour = lambda l: l[-1].stem[-10:] if l else None
    loin = copies(dehors) if dehors else []
    try:
        meme = bool(dehors) and os.stat(dehors).st_dev == os.stat(base.DOSSIER).st_dev
    except OSError:
        meme = False
    return {"ici": str(ici()), "derniere": jour(copies(ici())), "n": len(copies(ici())), "dehors": dehors, "dehors_derniere": jour(loin), "meme_disque": meme}
