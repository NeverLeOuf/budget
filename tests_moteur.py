"""La base et le calcul incrémental : rien de perdu, rien de faux, rien d'écrit par une simple lecture. Lancé par tests.py."""
import http.client, random, sqlite3, sys, tempfile, threading, unittest
from datetime import date, timedelta
from pathlib import Path

import appareils, base, demo, fond, moteur, sauvegarde, serveur, stockage
from sources.contrat import Erreur
from stockage import migrations

AUJ = date.today()
jour = lambda n: (AUJ - timedelta(days=n)).isoformat()


def nouvelle():
    """Une base sur disque avec un compte et trois opérations."""
    db = base.ouvrir(Path(tempfile.mkdtemp()) / "x.db")
    with db.ecriture():
        db.execute("INSERT INTO comptes(id,nom,type,solde) VALUES('a','A','courant',100000)")
        db.executemany("INSERT INTO operations(id,compte,date,libelle,montant) VALUES(?,'a',?,?,?)", [
            (1, jour(0), "CARTE LIDL", -1000), (2, jour(40), "CARTE LIDL", -2000), (3, jour(80), "CARTE ZOLIA", -3000)])
    return db


class Migrations(unittest.TestCase):
    def ancienne(self):
        f = Path(tempfile.mkdtemp()) / "budget.db"
        a = sqlite3.connect(f)
        a.executescript("CREATE TABLE comptes(id TEXT PRIMARY KEY, nom TEXT NOT NULL, banque TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT 'courant', solde INTEGER, solde_date TEXT, source TEXT, uid TEXT, session TEXT, maj TEXT);"
                        "CREATE TABLE operations(id INTEGER PRIMARY KEY, compte TEXT, date TEXT, libelle TEXT, montant INTEGER, categorie TEXT); INSERT INTO comptes(id,nom,solde) VALUES('a','A',777);")
        a.close()
        return f

    def test_copie_avant_migration(self):
        f = self.ancienne()
        copies = lambda: list((f.parent / "sauvegardes").glob("avant-migration-v0-*.db"))
        for _ in range(2):  # la seconde ouverture n'a plus rien à faire
            db = base.ouvrir(f)
            self.assertEqual((migrations.numero(db), db.execute("PRAGMA journal_mode").fetchone()[0], db.execute("SELECT solde, part FROM comptes").fetchone()[:]), (len(migrations.ETAPES), "wal", (777, 100)))
            db.close()
            self.assertEqual(len(copies()), 1)
        self.assertFalse(f.with_name("budget.db-wal").exists())  # fermée proprement : un seul fichier
        self.assertEqual(copies()[0].stat().st_mode & 0o777, 0o600)
        c = sqlite3.connect(copies()[0])
        self.assertEqual((c.execute("PRAGMA user_version").fetchone()[0], c.execute("SELECT solde FROM comptes").fetchone()[0], len(c.execute("PRAGMA table_info(comptes)").fetchall())), (0, 777, 10))
        c.close()

    def test_etape_ratee(self):
        """Une étape qui échoue ne laisse aucune trace, même après avoir déjà modifié la base."""
        f = self.ancienne()
        def ratee(db):
            db.execute("ALTER TABLE comptes ADD COLUMN essai TEXT")
            db.execute("UPDATE comptes SET solde=0")
            raise RuntimeError("panne")
        c = sqlite3.connect(f)
        with self.assertRaises(RuntimeError):
            migrations.migrer(c, f, [migrations.etape_1, ratee])
        self.assertEqual(migrations.numero(c), 1)
        self.assertEqual(c.execute("SELECT solde FROM comptes").fetchone()[0], 777)
        self.assertNotIn("essai", [r[1] for r in c.execute("PRAGMA table_info(comptes)")])
        c.close()

    def test_refus(self):
        """Une base plus récente que l'app, ou abîmée : on n'y touche pas."""
        f = self.ancienne()
        c = sqlite3.connect(f); c.execute("PRAGMA user_version=999"); c.close()
        abimee = Path(tempfile.mkdtemp()) / "budget.db"
        abimee.write_bytes(b"ceci n'est pas une base " * 500)
        for x in (f, abimee):
            avant = x.read_bytes()
            with self.assertRaises(stockage.BaseIllisible):
                base.ouvrir(x)
            self.assertEqual(x.read_bytes(), avant)

    def test_restaurer(self):
        """Le journal laissé par un arrêt brutal ne doit jamais être rejoué sur la copie remise en place."""
        avant, base.DOSSIER = base.DOSSIER, Path(tempfile.mkdtemp()) / "d"
        try:
            db = base.ouvrir()
            with db.ecriture(): db.execute("INSERT INTO comptes(id,nom,solde) VALUES('a','A',1)")
            sauvegarde.passer(db)
            copie = sauvegarde.copies(sauvegarde.ici())[0]
            with db.ecriture(): db.execute("UPDATE comptes SET solde=2")
            self.assertTrue((base.DOSSIER / "budget.db-wal").exists())  # encore ouverte, comme après une coupure
            cote = sauvegarde.restaurer(copie)
            db.close()
            db = base.ouvrir()
            self.assertEqual(db.execute("SELECT solde FROM comptes").fetchone()[0], 1)
            db.close()
            c = sqlite3.connect(cote / "budget.db")
            self.assertEqual(c.execute("SELECT solde FROM comptes").fetchone()[0], 2)  # rien n'est perdu
            c.close()
            faux = base.DOSSIER / "faux.db"; faux.write_text("non")
            for x in (faux, base.DOSSIER / "absent.db"):
                with self.assertRaises(Erreur): sauvegarde.restaurer(x)
        finally:
            base.DOSSIER = avant


class Connexions(unittest.TestCase):
    def test_lire_pendant_une_ecriture(self):
        db, ecrit, lu, vus = nouvelle(), threading.Event(), threading.Event(), []
        def longue():
            with db.ecriture():
                db.execute("UPDATE operations SET montant=-5000 WHERE id=1")
                ecrit.set()
                lu.wait(10)
        t = threading.Thread(target=longue); t.start()
        self.assertTrue(ecrit.wait(10))
        lecteur = threading.Thread(target=lambda: vus.append(moteur.charger(db)[0]["montant"])); lecteur.start(); lecteur.join(5)
        libre = not lecteur.is_alive()
        lu.set(); t.join(); lecteur.join()
        self.assertEqual((libre, vus, moteur.charger(db)[0]["montant"]), (True, [-1000], -5000))

    def test_lecture_seule(self):
        with nouvelle().lecture() as l, self.assertRaises(sqlite3.OperationalError):
            l.execute("DELETE FROM operations")

    def test_tout_ou_rien(self):
        """Une action refusée en route n'enregistre rien, ni maintenant ni avec l'écriture suivante."""
        db = nouvelle()
        with self.assertRaises(ValueError):
            serveur.action("compte", db, {"id": "a", "nom": "Renommé", "type": "epargne", "solde": "abc"})
        serveur.action("note", db, {"id": 1, "note": "x"})
        self.assertEqual(tuple(db.execute("SELECT nom, type FROM comptes").fetchone()), ("A", "courant"))

    def test_annulation_apres_calcul(self):
        """Un calcul fait au milieu d'une écriture annulée est oublié avec elle."""
        db = nouvelle()
        with self.assertRaises(RuntimeError), db.ecriture():
            moteur.charger(db)
            db.execute("UPDATE operations SET montant=-9 WHERE id=1")
            self.assertEqual(moteur.charger(db)[0]["montant"], -9)
            raise RuntimeError
        self.assertEqual(moteur.charger(db)[0]["montant"], -1000)
        with db.ecriture():
            self.assertEqual(moteur.charger(db)[0]["montant"], -1000)

    def test_ensemble(self):
        """Des lectures et des écritures en même temps : chaque lecture voit les deux moitiés d'un virement, jamais une seule."""
        db, erreurs, fini = nouvelle(), [], threading.Event()
        with db.ecriture():  # beaucoup de lignes : chaque écriture rappelle Python autant de fois
            db.executemany("INSERT INTO operations(compte,date,libelle,montant) VALUES('a',?,'CARTE LIDL',0)", [(jour(1),)] * 200)
        def lire():
            while not fini.is_set():
                try:
                    if (s := sum(o["montant"] for o in moteur.charger(db))) != -6000:
                        erreurs.append(s)
                except Exception as e:
                    erreurs.append(repr(e))
        fils = [threading.Thread(target=lire) for _ in range(4)]
        def ecrire():
            for n in range(400):
                with db.ecriture():
                    db.execute("UPDATE operations SET montant=montant-? WHERE id>3 AND id%2", (n,))
                    db.execute("UPDATE operations SET montant=montant+? WHERE id>3 AND NOT id%2", (n,))
        fils.append(threading.Thread(target=ecrire))
        for f in fils: f.daemon = True
        rythme = sys.getswitchinterval()
        sys.setswitchinterval(1e-5)  # change de fil sans cesse : un interblocage se montre en une seconde au lieu d'un jour sur mille
        try:
            for f in fils: f.start()
            fils[-1].join(30)
            fini.set()
            for f in fils: f.join(10)
        finally:
            sys.setswitchinterval(rythme)
        self.assertFalse(any(f.is_alive() for f in fils), "les fils s'attendent")
        self.assertEqual(erreurs, [])

    def test_get_n_ecrit_rien(self):
        """Aucune page n'écrit, ni sur ce PC ni depuis un appareil associé. Le fil de fond s'en charge ensuite."""
        db = nouvelle()
        with db.ecriture():
            db.execute("INSERT INTO comptes(id,nom,type,source) VALUES(?,'Titres','placement','titres')", (serveur.TITRES,))
        serveur.bases.update(reel=db, demo=demo.creer())
        jeton = appareils.associer(db, appareils.nouveau_code(), "iPhone")
        with db.ecriture(): db.execute("UPDATE appareils SET vu=?", (jour(3) + "T00:00",))
        s = serveur.ThreadingHTTPServer(("127.0.0.1", 0), serveur.Page)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        def lire(chemin):
            c = http.client.HTTPConnection("127.0.0.1", s.server_port, timeout=10)
            c.request("GET", "/api/" + chemin, headers={"Host": "pc.tigre.ts.net", "X-Forwarded-For": "100.64.0.2", "Cookie": f"mb={jeton}"})
            r = c.getresponse(); r.read(); c.close(); return r.status
        cotes, serveur.bourse.cotes = serveur.bourse.cotes, lambda l: []
        try:
            avant = db.total_changes
            for u in ("etat", "annee", "flux", "operations", "export", "titres", "etat"):
                self.assertEqual(lire(u + "?mode=reel"), 200, u)
            self.assertEqual(db.total_changes, avant)
            fond.vider()
            self.assertGreater(db.execute("SELECT vu FROM appareils").fetchone()[0], jour(1))
            self.assertIsNotNone(db.execute("SELECT solde FROM comptes WHERE id=?", (serveur.TITRES,)).fetchone()[0])
            fond.relever(db)
            self.assertEqual(db.execute("SELECT jour, total FROM historique").fetchall()[0][:], (AUJ.isoformat(), 100000))
            avant = db.total_changes
            fond.relever(db)
            self.assertEqual(db.total_changes, avant)
        finally:
            serveur.bourse.cotes = cotes
            s.shutdown()


class Incremental(unittest.TestCase):
    def test_seulement_ce_qui_change(self):
        db = nouvelle()
        v = moteur.vue(db); mois = list(v.mois)
        serveur.action("categorie", db, {"id": 1, "categorie": "Santé"})
        w = moteur.vue(db)
        self.assertEqual([v.mois[m] is w.mois[m] for m in mois], [m != jour(0)[:7] for m in mois])
        self.assertIs(v.groupes["a", "ZOLIA", False], w.groupes["a", "ZOLIA", False])
        with db.ecriture(): base.ecrire_reglage(db, "x", 1)
        self.assertIs(moteur.vue(db), w)  # un réglage ne touche aucun calcul

    def test_comme_tout_recalculer(self):
        """Après chaque modification au hasard, le calcul incrémental donne exactement ce que donnerait une base relue en entier."""
        for graine in range(3):
            h, db = random.Random(graine), demo.creer()
            db.execute("UPDATE changes SET taux='1.1'"); db.commit()
            for tour in range(25):
                ids = [r[0] for r in db.execute("SELECT id FROM operations ORDER BY id")]
                vir = [r[0] for r in db.execute("SELECT id FROM operations WHERE libelle LIKE 'VIR%' ORDER BY id")]
                i, cat = h.choice(ids), h.choice(moteur.CATEGORIES + [None])
                quoi = h.randrange(9)
                with db.ecriture():
                    if quoi == 0: db.execute("UPDATE operations SET categorie=? WHERE id=?", (cat, i))
                    elif quoi == 1: db.execute("UPDATE operations SET categorie=? WHERE id=?", (cat, h.choice(vir)))
                    elif quoi == 2: serveur.classer(db, {"cle": h.choice(moteur.charger(db))["cle"], "categorie": cat or ""})
                    elif quoi == 3: db.execute("UPDATE operations SET supprimee=1-COALESCE(supprimee,0) WHERE id=?", (h.choice(vir),)); db.execute("UPDATE operations SET supprimee=NULL WHERE supprimee=0")
                    elif quoi == 4: db.execute("UPDATE comptes SET part=? WHERE id=?", (h.choice((33, 50, 100)), h.choice(("c1", "c2", "c7"))))
                    elif quoi == 5: db.execute("UPDATE operations SET rembourse=? WHERE id=(SELECT id FROM operations WHERE montant>0 ORDER BY RANDOM() LIMIT 1)", (h.choice([o["id"] for o in moteur.charger(db) if o["montant"] < 0]),))
                    elif quoi == 6: base.ajouter_operations(db, h.choice(("c1", "c2")), [(jour(h.randrange(90)), h.choice(("VIR RECU X", "CARTE LIDL")), h.choice((20000, -20000, -1450))) for _ in range(5)])
                    elif quoi == 7: db.execute("DELETE FROM changes WHERE jour BETWEEN ? AND ?", (jour(60), jour(30)))
                    elif quoi == 8: db.execute("UPDATE operations SET date=? WHERE id=?", (jour(h.randrange(200)), h.choice(vir)))
                neuve = base.ouvrir(":memory:")
                db.backup(neuve)
                for f in (moteur.charger, moteur.etat, moteur.annee, lambda d: moteur.flux(d, "12"), lambda d: moteur.chercher(d, "vir")):
                    self.assertEqual(f(db), f(neuve), (graine, tour, quoi))
                neuve.close()


class Saisie(unittest.TestCase):
    """Une opération notée à la main, puis confirmée par la banque : comptée une fois, et une seule."""
    def setUp(self):
        self.db = nouvelle()
        self.addCleanup(self.db.close)

    def saisir(self, **d):
        return serveur.action("saisir", self.db, {"compte": "a", "montant": "12,50", "libelle": "Chez Zoé", **d})["id"]

    def ops(self, montant=-1250):
        return [o for o in moteur.charger(self.db) if o["montant"] == montant]

    def banque(self, n, libelle="CARTE SARL ZLT", montant=-1250):
        with self.db.ecriture():
            return base.ajouter_operations(self.db, "a", [(jour(n), libelle, montant)], jour(30))

    def test_confirmee(self):
        i = self.saisir(date=jour(3), categorie="Restaurants")
        self.assertTrue(self.ops()[0]["saisie"])
        for _ in range(2):  # la synchro suivante la reconnaît aussi
            self.assertEqual(self.banque(1), 0)
            o, = self.ops()
            self.assertEqual((o["id"], o["date"], o["libelle"], o["cat"], o["note"], o["saisie"]), (i, jour(1), "CARTE SARL ZLT", "Restaurants", "Chez Zoé", None))

    def test_meme_jour(self):
        self.saisir()
        self.assertEqual((self.banque(0), len(self.ops())), (0, 1))
        self.assertIsNone(self.ops()[0]["saisie"])

    def test_deux_achats(self):
        """Deux achats du même prix, un seul noté : la banque ajoute l'autre."""
        self.saisir(date=jour(1))
        with self.db.ecriture():
            self.assertEqual(base.ajouter_operations(self.db, "a", [(jour(1), "CARTE X", -1250), (jour(0), "CHEZ ZOE", -1250)], jour(30)), 1)
        self.assertEqual(len(self.ops()), 2)

    def test_autre_montant(self):
        self.saisir()
        self.assertEqual(self.banque(0, montant=-1251), 1)
        self.saisir(date=jour(25), libelle="Ancienne")
        self.assertEqual(self.banque(5), 1)  # trop loin : ce n'est pas elle

    def test_soldes(self):
        """Le compte d'une banque garde le solde de la banque ; un compte tenu à la main suit ce qu'on y note."""
        solde = lambda c: self.db.execute("SELECT solde FROM comptes WHERE id=?", (c,)).fetchone()[0]
        self.saisir()
        self.assertEqual(solde("a"), 100000)
        serveur.action("ajouter", self.db, {"nom": "Espèces", "type": "courant", "solde": "50"})
        c = self.db.execute("SELECT id FROM comptes WHERE source='manuel'").fetchone()[0]
        i = self.saisir(compte=c)
        self.saisir(compte=c, sens="entree", montant="20", libelle="", categorie="Revenus")
        self.assertEqual(solde(c), 5750)
        for d, attendu in (({}, 7000), ({}, 7000), ({"remettre": True}, 5750)):
            serveur.action("operation-supprimer", self.db, {"id": i, **d})
            self.assertEqual(solde(c), attendu)
        serveur.action("supprimer", self.db, {"id": c})
        self.assertEqual(self.db.execute("SELECT count(*) FROM operations WHERE compte=?", (c,)).fetchone()[0], 0)

    def test_refus(self):
        for d in ({"montant": "0"}, {"montant": "-5"}, {"montant": ""}, {"montant": "abc"}, {"libelle": " "}, {"categorie": "Rien"}, {"date": jour(-1)}, {"date": "hier"}, {"compte": "x"}):
            with self.assertRaises((Erreur, ValueError), msg=d):
                self.saisir(**d)
        self.assertEqual(self.ops(), [])


if __name__ == "__main__":
    unittest.main(warnings="ignore")
