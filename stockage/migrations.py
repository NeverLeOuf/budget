"""Le schéma de la base, étape par étape. Chaque base porte le numéro de sa dernière étape (PRAGMA user_version).

Pour changer le schéma : ajouter une fonction à la fin de ETAPES, sans jamais modifier celles déjà publiées.
Avant la première étape à passer, une copie vérifiée de la base est posée dans « sauvegardes ». Une étape passe en entier ou pas du tout."""
import os
import sqlite3
from datetime import datetime
from pathlib import Path

COPIES = 5  # copies d'avant migration gardées


class BaseIllisible(Exception):
    """La base ne peut pas être ouverte sans risque : l'app s'arrête plutôt que d'y toucher."""


SOCLE = """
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
CREATE TABLE IF NOT EXISTS historique_types(jour TEXT NOT NULL, type TEXT NOT NULL, total INTEGER NOT NULL, PRIMARY KEY(jour, type));
CREATE TABLE IF NOT EXISTS changes(devise TEXT NOT NULL, jour TEXT NOT NULL, taux TEXT NOT NULL, PRIMARY KEY(devise, jour));
"""
COLONNES = [("comptes", "details", "TEXT"),
            ("comptes", "part", "INTEGER NOT NULL DEFAULT 100"),  # ta part d'un compte joint, en %
            ("comptes", "devise", "TEXT NOT NULL DEFAULT 'EUR'"),
            ("operations", "note", "TEXT"), ("operations", "rembourse", "INTEGER"),  # la dépense que cette rentrée rembourse
            ("operations", "supprimee", "INTEGER"),  # cachée, mais gardée : la prochaine synchro ne la rajoute pas
            ("appareils", "comptes", "TEXT")]  # NULL : tes appareils ; sinon les seuls comptes montrés à un invité


def etape_1(db):
    """Le schéma de la 1.3.0, depuis n'importe quelle version d'avant : aucune ne portait de numéro."""
    for ordre in SOCLE.split(";"):
        if ordre.strip():
            db.execute(ordre)
    for table, colonne, genre in COLONNES:
        if colonne not in [r[1] for r in db.execute(f"PRAGMA table_info({table})")]:
            db.execute(f"ALTER TABLE {table} ADD COLUMN {colonne} {genre}")


def etape_2(db):
    """1.5.0 : l'état de chaque source, et l'agrégateur qui a ouvert chaque accès."""
    db.execute("CREATE TABLE connecteurs(cle TEXT PRIMARY KEY, nom TEXT NOT NULL, succes TEXT, depuis TEXT, genre TEXT, message TEXT, echecs INTEGER NOT NULL DEFAULT 0)")
    db.execute("ALTER TABLE sessions ADD COLUMN fournisseur TEXT NOT NULL DEFAULT 'enable_banking'")


def etape_3(db):
    """1.7.0 : les opérations notées à la main, en attendant que la banque les confirme."""
    db.execute("ALTER TABLE operations ADD COLUMN saisie TEXT")  # jour où elle a été notée ; NULL : elle vient de la banque


ETAPES = [etape_1, etape_2, etape_3]


def numero(db):
    return db.execute("PRAGMA user_version").fetchone()[0]


def copier_avant(db, chemin, n):
    """Une copie vérifiée de la base, telle qu'elle est avant d'y toucher."""
    dossier = Path(chemin).parent / "sauvegardes"
    essai = None
    try:
        dossier.mkdir(mode=0o700, exist_ok=True)
        but = dossier / f"avant-migration-v{n}-{datetime.now():%Y-%m-%d-%H%M%S-%f}.db"
        essai = but.with_suffix(".tmp")
        essai.touch(mode=0o600)
        c = sqlite3.connect(str(essai))
        try:
            db.backup(c)
            c.execute("PRAGMA journal_mode=DELETE")  # un seul fichier, facile à remettre en place
            if c.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise BaseIllisible(f"La base {chemin} est abîmée : elle n'a pas été modifiée. Restaure une sauvegarde avec « python3 sauvegarde.py ».")
        finally:
            c.close()
        os.replace(essai, but)
    except (OSError, sqlite3.Error) as e:
        raise BaseIllisible(f"Copie impossible avant la mise à jour de la base : {e}. Rien n'a été modifié.")
    finally:
        if essai:
            essai.unlink(missing_ok=True)
    for f in sorted(dossier.glob("avant-migration-*.db"), key=lambda f: f.stat().st_mtime)[:-COPIES]:
        f.unlink(missing_ok=True)
    return but


def migrer(db, chemin=None, etapes=None):
    """Amène la base à la dernière étape. chemin : None pour une base en mémoire, qui n'a rien à copier."""
    etapes = ETAPES if etapes is None else etapes
    n = numero(db)
    if n > len(etapes):
        raise BaseIllisible("Cette base vient d'une version plus récente de Mon Budget. Mets l'app à jour ; tes données n'ont pas été modifiées.")
    if n == len(etapes):
        return
    if chemin and db.execute("SELECT 1 FROM sqlite_master").fetchone():
        copier_avant(db, chemin, n)
    for i in range(n, len(etapes)):
        db.execute("BEGIN IMMEDIATE")
        try:
            if numero(db) == i:  # sinon, un autre serveur vient de le faire
                etapes[i](db)
                db.execute(f"PRAGMA user_version={i + 1}")
            db.execute("COMMIT")
        except BaseException:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise
