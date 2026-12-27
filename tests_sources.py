"""Les sources en panne : aucune ne doit abîmer un solde, et l'app doit le dire. Lancé par tests.py."""
import io, json, threading, time, unittest, urllib.error
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

import base, fond, serveur
from dataclasses import replace
from sources import banques, releve, reseau, sante
from sources.banques.enable_banking import EnableBanking
from sources.contrat import Abandon, AccesPerdu, Agregateur, Douteux, Erreur, FormatChange, HorsLigne, Limite, Marche, Releve, Session, Site
from sources.marches import Cours, bce
from sources.marches.yahoo import Yahoo
from sources.reserve import Cache

JOUR = "2026-12-24"


class FausseBanque(Site):
    cle, nom = "bourso", "BoursoBank"
    lus = []

    def relever(self):
        if isinstance(self.lus, Exception):
            raise self.lus
        return self.lus


class FauxAgregateur(Agregateur):
    """Un second fournisseur, comme le serait Powens ou Bridge."""
    cle, nom = "autre", "Autre service"
    releves = {}

    @classmethod
    def ouvrir(cls, db):
        return cls()

    def lire(self, uid, derniere, devise):
        r = self.releves[uid]
        if isinstance(r, Exception):
            raise r
        return r


def lu(i, solde, genre="epargne", **k):
    return {"id": i, "nom": i.upper(), "type": genre, "solde": solde, **k}


class Banques(unittest.TestCase):
    def setUp(self):
        self.db, self.site = base.ouvrir(":memory:"), FausseBanque()

    def soldes(self):
        return {r["id"]: (r["solde"], r["solde_date"]) for r in self.db.execute("SELECT * FROM comptes")}

    def poser(self, *comptes):
        with self.db.ecriture():
            releve.enregistrer_site(self.db, self.site, list(comptes), "2026-12-01")

    def test_lecture_douteuse(self):
        """Page vide, solde à zéro, unité ou signe changés : l'ancien solde reste, et seul un écart de montant peut être confirmé."""
        self.poser(lu("a", 500_000), lu("b", 20_000), lu("p", -900_000, "pret"))
        avant = self.soldes()
        cas = [([], False), ([lu("a", 1), lu("a", 2)], False), ([lu("a", 0), lu("b", 20_000)], True), ([lu("a", 50_000_000)], True), ([lu("a", 5_000)], True),
               ([lu("b", -20_000)], True), ([lu("p", 0, "pret")], True)]
        for lus, confirmable in cas:
            self.site.lus = lus
            with self.assertRaises(Douteux, msg=lus) as e:
                releve.lire_site(self.db, self.site)
            self.assertEqual((bool(e.exception.ecarts), self.soldes()), (confirmable, avant), lus)
        for panne in (FormatChange("x"), KeyError("x")):
            self.site.lus = panne
            self.assertRaises(FormatChange, releve.lire_site, self.db, self.site)
        self.assertEqual(self.soldes(), avant)
        # Une variation ordinaire passe, un compte fermé est nommé, et garde son solde.
        self.site.lus = [lu("a", 900_000), lu("p", None, "pret")]
        comptes, absents = releve.lire_site(self.db, self.site)
        self.poser(*comptes)
        self.assertEqual((absents, self.soldes()), (["B"], {**avant, "web:bourso:a": (900_000, "2026-12-01")}))  # un prêt sans montant garde le sien

    def test_confirmer(self):
        reel = serveur.bases.get("reel")
        serveur.bases["reel"] = self.db
        try:
            self.poser(lu("a", 500_000))
            self.site.lus = [lu("a", 0)]
            with mock.patch.dict(banques.SITES, bourso=self.site):
                r = serveur.action("epargne", self.db, {"site": "bourso"})["doutes"][0]
                self.assertEqual((r["ecarts"], self.soldes()["web:bourso:a"][0]), ([{"nom": "A", "avant": 500_000, "apres": 0}], 500_000))
                self.assertEqual([a["genre"] for a in sante.alertes(sante.bilan(self.db))], ["douteux"])
                self.assertRaises(Erreur, serveur.action, "confirmer", self.db, {"jeton": "faux"})
                self.assertEqual(serveur.action("confirmer", self.db, {"jeton": r["jeton"]})["comptes"], ["A"])
                self.assertRaises(Erreur, serveur.action, "confirmer", self.db, {"jeton": r["jeton"]})  # une seule fois
            self.assertEqual((self.soldes()["web:bourso:a"][0], sante.alertes(sante.bilan(self.db))), (0, []))
        finally:
            serveur.bases.pop("reel")
            if reel:
                serveur.bases["reel"] = reel

    def test_relais_en_panne(self):
        """L'app hébergée muette ne fait pas passer pour perdus des soldes enregistrés ici."""
        base.ecrire_reglage(self.db, "relais", json.dumps(["https://x", "j"])); self.db.commit()
        with mock.patch("appareils.envoyer", side_effect=Erreur("muette")):
            r = serveur.poser_soldes(self.db, self.site, [lu("a", 100)])
        self.assertEqual((r["relais"], self.soldes()["web:bourso:a"][0]), ("muette", 100))

    def test_autre_agregateur(self):
        """Une banque ouverte par un autre service est lue par celui-ci, sans rien changer ailleurs. Une panne ne touche que son compte."""
        db = self.db
        with mock.patch.dict(banques.AGREGATEURS, autre=FauxAgregateur):
            compte = lambda i, **k: {"id": "x:" + i, "uid": i, "nom": i, "type": "courant", "devise": "EUR", **k}
            with db.ecriture():
                releve.enregistrer_session(db, "autre", Session("s", "2027-05-01", [compte("a"), compte("b"), compte("c")]), "Ma banque")
            bon = Releve(12_345, "EUR", [(JOUR, "CARTE LIDL", -500)], None)
            FauxAgregateur.releves = {"a": bon, "b": bon, "c": bon}
            self.assertEqual([l["ajoutees"] for l in releve.synchroniser(db)], [1, 1, 1])
            avant = self.soldes()
            FauxAgregateur.releves = {"a": AccesPerdu("expiré"), "b": Releve(1_234_500, "EUR", [(JOUR, "X", -1)], None), "c": Releve(None, "EUR", [(JOUR, "Y", -2)], None)}
            r = releve.synchroniser(db)
            self.assertEqual(([bool(l.get("erreur")) for l in r], self.soldes()), ([True, True, False], avant))  # sans solde reçu, ni montant ni date ne bougent
            self.assertEqual(db.execute("SELECT count(*) FROM operations").fetchone()[0], 4)
            releve.doutes.confirmer(r[1]["doute"])
            self.assertEqual(self.soldes()["x:b"][0], 1_234_500)
            FauxAgregateur.releves = {"a": Releve(1, "USD", [], None), "b": KeyError("champ"), "c": bon}
            self.assertEqual(["USD" in l.get("erreur", "") for l in releve.synchroniser(db)], [True, False, False])
            self.assertEqual(self.soldes()["x:a"], avant["x:a"])
        self.assertRaises(Erreur, releve.synchroniser, db)  # service inconnu de cette version

    def test_erreurs_enable_banking(self):
        def refus(code, http=400):
            return urllib.error.HTTPError("u", http, "", {}, io.BytesIO(json.dumps({"error": code}).encode()))
        b = EnableBanking("a", None)
        for e, genre in ((refus("EXPIRED_SESSION"), AccesPerdu), (refus("ASPSP_RATE_LIMIT_EXCEEDED"), Limite), (refus("", 429), Limite), (refus("ASPSP_TIMEOUT"), HorsLigne),
                         (refus("AUTRE"), Erreur), (urllib.error.URLError("x"), HorsLigne), (TimeoutError(), HorsLigne)):
            with mock.patch("urllib.request.urlopen", side_effect=e), mock.patch("sources.banques.enable_banking.jeton", return_value="j"), self.assertRaises(Erreur) as r:
                b.appeler("GET", "/x")
            self.assertIs(type(r.exception), genre)

    def test_page_changee(self):
        """Connecté, mais le site n'a plus la forme attendue : l'app le dit, au lieu d'accuser l'utilisateur d'avoir été trop lent."""
        class Banque(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                c = b"<h1>Bienvenue</h1>"
                self.send_response(200); self.send_header("Content-Type", "text/html"); self.send_header("Content-Length", str(len(c))); self.end_headers(); self.wfile.write(c)
        s = ThreadingHTTPServer(("127.0.0.1", 0), Banque); threading.Thread(target=s.serve_forever, daemon=True).start()
        site = lambda depart: replace(banques.SITES["bourso"], origine=f"http://127.0.0.1:{s.server_port}", depart=depart)
        options = ("--headless=new", "--disable-gpu", "--password-store=basic")
        try:
            with self.assertRaises(FormatChange) as e:
                site("/accueil").relever(options, 5)
            self.assertIn("introuvable", str(e.exception))
            self.assertRaises(Abandon, site("/connexion/").relever, options, 5)
        finally:
            s.shutdown()


class Sante(unittest.TestCase):
    def test_alertes(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom,banque,type,source,uid) VALUES('a','A','Ma banque','courant','sync','u')")
        noter = lambda e=None, cle="sync:Ma banque": sante.noter(db, cle, "Ma banque", e)
        for e, attendu in ((Abandon("x"), []), (Limite("x"), []), (HorsLigne("x"), []), (FormatChange("x"), ["format"]), (AccesPerdu("x"), ["acces"]), (None, []), (Douteux("x"), ["douteux"])):
            noter(e)
            self.assertEqual([a["genre"] for a in sante.alertes(sante.bilan(db))], attendu, e)
        noter(); noter(HorsLigne("x")); noter(HorsLigne("x"))
        (etat,) = sante.bilan(db)
        self.assertEqual((etat["echecs"], bool(etat["succes"]), len(sante.alertes([etat])), len(sante.alertes([etat], datetime.now() + timedelta(days=2)))), (2, True, 0, 1))  # un échec n’efface pas la date du dernier succès
        noter(FormatChange("x"), "web:bourso")  # plus aucun compte de ce site : rien à dire
        self.assertEqual(len(sante.bilan(db)), 1)

    def test_sans_doublon(self):
        """L'alerte précise d'une source remplace l'alerte générale de la même banque ; un accès déjà signalé comme expiré ne l'est pas deux fois."""
        etat = lambda genre: [{"cle": "sync:B", "nom": "B", "succes": None, "depuis": "2026-12-01T10:00", "genre": genre, "message": "m", "echecs": 1}]
        types = lambda *a: [x["type"] for x in serveur.alertes_sources(*a)]
        panne, session, autre = {"type": "panne", "banque": "B"}, {"type": "session", "banque": "B"}, {"type": "hausse"}
        self.assertEqual(types([panne, autre], etat("format")), ["source", "hausse"])
        self.assertEqual(types([session, autre], etat("acces")), ["session", "hausse"])


def graphe(prix=10.0, devise="EUR", dernier=None, **k):
    return json.dumps({"chart": {"result": [{"meta": {"regularMarketPrice": prix, "currency": devise, "instrumentType": "EQUITY", **k}, "timestamp": [1766400000, 1766500000],
                       "indicators": {"quote": [{"close": [prix, dernier or prix]}]}}]}}).encode()


class Marches(unittest.TestCase):
    def setUp(self):
        import tempfile
        from pathlib import Path
        self.journal = sante.Journal()
        c = Cache(); c._ouvrir = lambda: c.db or self.creer(c, Path(tempfile.mkdtemp()))
        for cible in ("sources.reserve.cache", "sources.sante.cache"):
            p = mock.patch(cible, c); p.start(); self.addCleanup(p.stop)
        p = mock.patch("sources.sante.marches", self.journal); p.start(); self.addCleanup(p.stop)
        self.cache = c

    @staticmethod
    def creer(c, dossier):
        import sqlite3
        c.db = sqlite3.connect(dossier / "m.db", check_same_thread=False)
        c.db.execute("CREATE TABLE cache(cle TEXT PRIMARY KEY, t REAL, v TEXT)")
        return c.db

    def vieillir(self, secondes):
        self.cache.db.execute("UPDATE cache SET t=t-?", (secondes,)); self.cache.db.commit()

    def repondre(self, reponse):
        return mock.patch("sources.marches.yahoo.telecharger", side_effect=lambda u: self.une(reponse))

    @staticmethod
    def une(r):
        if isinstance(r, Exception):
            raise r
        return r

    def test_yahoo_en_panne(self):
        c = Cours(Yahoo())
        with self.repondre(graphe()):
            self.assertNotIn("ancien", c.graphe("A", "1mo"))
        self.vieillir(7200)
        # Injoignable, vide, forme changée, prix nul ou sans rapport avec la dernière clôture : le dernier cours connu, avec sa date.
        for r in (HorsLigne("x"), b"", b"<html>", b"{}", b'{"chart":{"result":[{"timestamp":[1],"meta":{}}]}}', graphe(0), graphe(1000, dernier=10.0)):
            with self.repondre(r):
                g = c.graphe("A", "1mo")
            self.assertEqual(g["prix"], 10, r)
            self.assertAlmostEqual(g["ancien"], time.time() - 7200, delta=60)
            self.assertRaises(Erreur, lambda: self.sans_reserve(c, r))
        (e,) = self.journal.bilan()
        self.assertEqual((e["genre"], e["echecs"] >= 7), ("format", True))
        with self.repondre(graphe(11.0)):
            self.assertEqual((c.graphe("A", "1mo")["prix"], self.journal.bilan()[0]["echecs"]), (11, 0))
        with self.repondre(b'{"chart":{"result":null}}'):  # titre inconnu : Yahoo va bien
            self.assertRaises(Erreur, c.graphe, "INCONNU")
        self.assertEqual(self.journal.bilan()[0]["echecs"], 0)
        with self.repondre(graphe(250.0, "GBp")):
            self.assertEqual({k: v for k, v in c.graphe("B").items() if k in ("prix", "devise")}, {"prix": 2.5, "devise": "GBP"})

    def sans_reserve(self, c, r):
        with self.repondre(r):
            return c.graphe("JAMAISVU", "1mo")

    def test_second_fournisseur(self):
        class Secours(Marche):
            cle, nom = "secours", "Secours"
            def graphe(self, s, periode, pas): return {"symbole": s, "prix": 42}
        with self.repondre(HorsLigne("x")):
            self.assertEqual(Cours(Yahoo(), Secours()).graphe("A"), {"symbole": "A", "prix": 42})
        self.assertEqual({e["cle"]: e["echecs"] for e in self.journal.bilan()}, {"yahoo": 1, "secours": 0})

    def test_patrimoine_garde_sa_valeur(self):
        """Des cours périmés s'affichent, mais n'entrent pas dans le patrimoine comme s'ils étaient d'aujourd'hui."""
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom,type,source,solde,solde_date) VALUES('titres:portefeuille','T','placement','titres',777,'2026-12-01')")
        db.execute("INSERT INTO positions(symbole,nom,quantite,pru) VALUES('A','A',2,5)"); db.commit()
        solde = lambda: db.execute("SELECT solde FROM comptes").fetchone()[0]
        with self.repondre(graphe()):
            serveur.mes_titres(db); fond.vider()
        self.assertEqual(solde(), 2000)
        self.vieillir(86400)
        db.execute("UPDATE comptes SET solde=777"); db.commit()
        with self.repondre(HorsLigne("x")):
            p = serveur.mes_titres(db)["portefeuille"]; fond.vider()
        self.assertEqual((p["total"], p["incomplet"], bool(p["ancien"]), solde()), (2000, 0, True, 777))

    def test_telecharger(self):
        """Trois silences de suite : une minute sans insister. Trop de demandes : cinq."""
        for etat in (reseau._pause, reseau._muet, reseau._prochain):
            p = mock.patch.dict(etat, clear=True); p.start(); self.addCleanup(p.stop)
        with mock.patch("urllib.request.urlopen", side_effect=TimeoutError()) as u:
            for _ in range(5):
                self.assertRaises(HorsLigne, reseau.telecharger, "https://a.test/x")
            self.assertEqual(u.call_count, 3)
        with mock.patch("urllib.request.urlopen", side_effect=urllib.error.HTTPError("u", 429, "", {}, None)) as u:
            for _ in range(2):
                self.assertRaises(Limite, reseau.telecharger, "https://b.test/x")
            self.assertEqual(u.call_count, 1)

    def test_change_incoherent(self):
        db = base.ouvrir(":memory:")
        hier, avant = ((datetime.now() - timedelta(days=n)).date().isoformat() for n in (1, 2))
        db.execute("INSERT INTO comptes(id,nom,type,devise) VALUES('d','D','courant','USD')")
        db.execute("INSERT INTO changes VALUES('USD',?,'1.07')", (avant,)); db.commit()
        xml = lambda t: f'<Cube><Cube time="{hier}"><Cube currency="USD" rate="{t}"/></Cube></Cube>'.encode()
        for r in (xml("107"), b"", b"<html>"):
            self.assertRaises(Erreur, bce.actualiser, db, lambda u: r, True)
        self.assertEqual(db.execute("SELECT count(*) FROM changes").fetchone()[0], 1)
        self.assertEqual(self.journal.bilan()[0]["echecs"], 3)
        self.assertTrue(bce.actualiser(db, lambda u: xml("1.08"), True))
        self.assertEqual(self.journal.bilan()[0]["echecs"], 0)
