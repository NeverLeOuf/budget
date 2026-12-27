"""Une connexion qui écrit, d'autres qui lisent en même temps.

En mode WAL, une lecture voit la base telle qu'elle était à son début : elle n'attend pas une synchro en cours et n'en voit jamais la moitié.
Des déclencheurs temporaires, propres à cette connexion, notent chaque ligne écrite : le moteur ne relit que celles-là."""
import sqlite3
import threading
from contextlib import contextmanager

from stockage.memoire import Memoire
from stockage.migrations import BaseIllisible, migrer

LECTEURS = 8  # connexions de lecture gardées ouvertes
CLES = {"operations": "id", "regles": "cle"}  # tables suivies ligne par ligne ; les autres, en bloc


class Base(sqlite3.Connection):
    """La connexion qui écrit. Écrire avec « with db.ecriture() », lire avec « with db.lecture() »."""

    def preparer(self, chemin):
        self.chemin = chemin  # None : base en mémoire, une seule connexion
        self.verrou = threading.RLock()
        self.signaler = None  # appelé après chaque enregistrement avec les tables touchées
        self._niveau, self._auteur = 0, None
        self._publication = threading.Lock()  # un enregistrement et l'annonce de ce qu'il change ne se séparent pas
        self._touches, self._libres = {}, []
        self._ecrivain, self._lecteur = Memoire(), Memoire()
        # Repère les écritures d'un autre programme. Un lecteur ne touche jamais à la connexion qui écrit : pendant une écriture,
        # celle-ci appelle Python (_noter), et les deux fils s'attendraient l'un l'autre sans fin.
        self._temoin = self._ouvrir_lecteur() if chemin else None
        self._vu, self._vu_ecrivain = self._version(self._temoin), self._version(self)
        self._suivre()

    def _suivre(self):
        self.create_function("noter_changement", 2, self._noter)
        for (table,) in self.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
            for quand, lignes in (("INSERT", ("NEW",)), ("UPDATE", ("OLD", "NEW")), ("DELETE", ("OLD",))):
                appels = "".join(f"SELECT noter_changement('{table}', {f'{l}.{CLES[table]}' if table in CLES else 'NULL'});" for l in lignes)
                self.execute(f"CREATE TEMP TRIGGER suivi_{table}_{quand} AFTER {quand} ON main.{table} BEGIN {appels} END")
        super().commit()

    def _noter(self, table, cle):
        self._touches.setdefault(table, set()).add(cle)
        self._ecrivain.noter(table, cle)

    # ---------- Écrire ----------

    def commit(self):
        with self._publication:
            super().commit()
            touches, self._touches = self._touches, {}
            self._lecteur.ajouter(touches)
            # Le témoin compte aussi nos écritures : on le remet à jour, puis on vérifie que rien d'autre ne s'est glissé entre les deux.
            self._vu = self._version(self._temoin)
            self._guetter_ecrivain()
        if touches and self.signaler:
            self.signaler(set(touches))

    def rollback(self):
        super().rollback()
        self._ecrivain.ajouter(self._touches)  # déjà relues, peut-être : elles viennent de reprendre leur ancienne valeur
        self._touches = {}

    def executescript(self, texte):
        self.commit()  # sqlite3 enregistre de lui-même avant un script : passer par ici, pour l'annoncer
        r = super().executescript(texte)
        self.commit()
        return r

    @contextmanager
    def ecriture(self):
        """Tout est enregistré à la fin, ou rien si une erreur survient. Une écriture dans une autre en fait partie."""
        with self.verrou:
            self._niveau, self._auteur = self._niveau + 1, threading.get_ident()
            try:
                yield self
                if self._niveau == 1:
                    self.commit()
            except BaseException:
                if self._niveau == 1:
                    self.rollback()
                raise
            finally:
                self._niveau -= 1

    # ---------- Lire ----------

    @property
    def _directe(self):
        """Vrai s'il faut lire par la connexion qui écrit : base en mémoire, ou lecture au milieu de sa propre écriture."""
        return self.chemin is None or self._niveau > 0 and self._auteur == threading.get_ident()

    def _ouvrir_lecteur(self):
        r = sqlite3.connect(self.chemin, check_same_thread=False, isolation_level=None)
        r.row_factory = sqlite3.Row
        r.execute("PRAGMA query_only=ON")
        return r

    def _version(self, connexion):
        """Change quand une autre connexion que celle-ci a enregistré quelque chose."""
        return connexion.execute("PRAGMA data_version").fetchone()[0] if self.chemin else None

    def _relire_tout(self):
        self._ecrivain.oublier()
        self._lecteur.oublier()

    def _guetter(self):
        """Un autre programme a-t-il écrit ? Pour les lecteurs, sous _publication."""
        if (v := self._version(self._temoin)) != self._vu:
            self._vu = v
            self._relire_tout()

    def _guetter_ecrivain(self):
        """La même question, posée par le fil qui écrit. data_version n'y compte pas nos propres écritures."""
        if not self.in_transaction and (v := self._version(self)) != self._vu_ecrivain:
            self._vu_ecrivain = v
            self._relire_tout()

    @contextmanager
    def lecture(self):
        """Une connexion figée à cet instant, qui ne peut rien écrire."""
        if self._directe:
            with self.verrou:
                yield self
            return
        with self._photo(None) as (r, _):
            yield r

    @contextmanager
    def _photo(self, memoire):
        with self._publication:
            r = self._libres.pop() if self._libres else None
        r = r or self._ouvrir_lecteur()
        try:
            with self._publication:
                self._guetter()
                r.execute("BEGIN")
                r.execute("SELECT 1 FROM sqlite_master").fetchone()  # c'est la première lecture qui fige la vue
                touches = memoire.prendre() if memoire else None
            yield r, touches
        finally:
            if r.in_transaction:
                r.execute("ROLLBACK")
            with self._publication:
                garder = len(self._libres) < LECTEURS
                if garder:
                    self._libres.append(r)
            if not garder:
                r.close()

    @contextmanager
    def instantane(self):
        """(connexion, contenu gardé en mémoire, changements depuis le dernier passage). Réservé au moteur."""
        memoire = self._ecrivain if self._directe else self._lecteur
        try:
            if self._directe:
                with self.verrou, memoire.verrou:
                    self._guetter_ecrivain()
                    yield self, memoire.contenu, memoire.prendre()
            else:
                with memoire.verrou, self._photo(memoire) as (r, touches):
                    yield r, memoire.contenu, touches
        except BaseException:
            memoire.oublier()  # les changements pris ont pu n'être appliqués qu'à moitié
            raise

    def close(self):
        with self.verrou, self._publication:
            for r in self._libres:
                r.close()
            self._libres = []
            if self._temoin:
                self._temoin.close()
            super().close()


def ouvrir(chemin):
    """Ouvre et met à jour la base de ce fichier, ou une base en mémoire si chemin == ':memory:'."""
    fichier = None if str(chemin) == ":memory:" else str(chemin)
    db = sqlite3.connect(str(chemin), check_same_thread=False, factory=Base)
    try:
        db.row_factory = sqlite3.Row
        sqlite3.Connection.execute(db, "PRAGMA synchronous=FULL")  # une écriture confirmée survit à une coupure de courant
        migrer(db, fichier)
        if fichier:
            try:
                db.execute("PRAGMA journal_mode=WAL").fetchone()
            except sqlite3.OperationalError as e:  # l'ancien serveur se ferme encore : tout marche aussi sans, en attendant un peu plus
                print("Mode WAL remis à plus tard :", e, flush=True)
        db.preparer(fichier)
    except sqlite3.DatabaseError as e:
        sqlite3.Connection.close(db)
        if isinstance(e, sqlite3.OperationalError):  # occupée, disque plein : rien ne dit qu'elle est abîmée
            raise
        raise BaseIllisible(f"La base {chemin} est illisible ({e}). Elle n'a pas été modifiée. Restaure une sauvegarde avec « python3 sauvegarde.py ».")
    except BaseException:
        sqlite3.Connection.close(db)
        raise
    return db
