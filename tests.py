"""python3 tests.py : vérifie les calculs, l'import, la synchro simulée et la sécurité."""
import json, os, shutil, subprocess, tempfile, threading, time, unittest, urllib.error, urllib.request
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path

os.environ["BUDGET_DONNEES"] = tempfile.mkdtemp()
os.environ["BUDGET_PORT"] = "8799"
import argent, base, bourse, demo, devises, fond, moteur, sauvegarde, serveur
from sources import releve
from sources.banques import SITES, enable_banking, navigateur
from sources.banques.enable_banking import EnableBanking
from sources.banques.releve_csv import lire_csv
from sources.contrat import Erreur, Limite
from sources.marches import bce, presse
from moteur import previsions
from tests_interface import Interface
from tests_moteur import Connexions, Incremental, Migrations, Saisie
from tests_sources import Banques, Marches, Sante

AUJ = date(2026, 12, 23)


class Tests(unittest.TestCase):
    def test_montants(self):
        for t, c in {"1 234,56": 123456, "-12,30 €": -1230, "1.234,56": 123456, "1,234.56": 123456, "\u202f1\u202f200,00": 120000, "19.99": 1999}.items():
            self.assertEqual(argent.centimes(t), c, t)

    def test_csv(self):
        sg = 'Compte;123\nSolde;100\n\nDate de l\'opération;Libellé;Détail de l\'écriture;Montant de l\'opération;Devise\n12/12/2026;CARTE;CARTE X1 LIDL;-12,50;EUR\n'.encode("cp1252")
        self.assertEqual(lire_csv(sg), ([("2026-12-12", "CARTE X1 LIDL", -1250)], 0, "EUR"))
        bourso = 'dateOp;dateVal;label;category;categoryParent;supplierFound;amount;comment;accountNum\n2026-12-01;2026-12-01;"VIR; TEST";x;y;z;1 200,00;;1\n'.encode()
        self.assertEqual(lire_csv(bourso)[0], [("2026-12-01", "VIR; TEST", 120000)])
        fort = 'Date opération;Date valeur;libellé;Débit;Crédit;\n01/12/2026;01/12/2026;EDF;-40,00;;\n02/12/2026;02/12/2026;PAIE;;900,00;\nTotal;;;;;\n'.encode()
        self.assertEqual(lire_csv(fort), ([("2026-12-01", "EDF", -4000), ("2026-12-02", "PAIE", 90000)], 1, None))
        with self.assertRaises(Erreur):
            lire_csv(b"bonjour;rien\n1;2\n")

    def test_doublons(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom) VALUES('a','A')")
        cafe = ("2026-12-01", "CAFE", -150)
        self.assertEqual(base.ajouter_operations(db, "a", [cafe, cafe]), 2)
        self.assertEqual(base.ajouter_operations(db, "a", [cafe, cafe]), 0)
        self.assertEqual(base.ajouter_operations(db, "a", [("2026-12-01", "AUTRE LIBELLE", -150)]), 0)
        self.assertEqual(base.ajouter_operations(db, "a", [cafe, cafe, ("2026-12-01", "THE", -150)]), 1)

    def test_date_deplacee(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom) VALUES('a','A')")
        dates = lambda: [r[0] for r in db.execute("SELECT date FROM operations WHERE montant=-8640 ORDER BY date")]
        base.ajouter_operations(db, "a", [("2026-12-18", "CARTE 18/12 LECLERC", -8640)])
        db.execute("UPDATE operations SET note='#fete'")
        # La banque ne renvoie plus l'ancienne date : même opération, la note reste.
        self.assertEqual(base.ajouter_operations(db, "a", [("2026-12-20", "CARTE X1 18/12 LECLERC", -8640)], "2026-12-10"), 0)
        self.assertEqual([tuple(r) for r in db.execute("SELECT date,note FROM operations")], [("2026-12-20", "#fete")])
        # Les deux dates sont renvoyées : deux vrais achats.
        self.assertEqual(base.ajouter_operations(db, "a", [("2026-12-20", "CARTE LECLERC", -8640), ("2026-12-22", "CARTE LECLERC", -8640)], "2026-12-10"), 1)
        # Autre marchand, ancienne date hors de la période reçue, ou trop loin : rien n'est fusionné.
        self.assertEqual(base.ajouter_operations(db, "a", [("2026-12-23", "CARTE LIDL", -8640)], "2026-12-23"), 1)
        self.assertEqual(base.ajouter_operations(db, "a", [("2026-12-24", "CARTE LECLERC", -8640)]), 1)
        self.assertEqual(dates(), ["2026-12-20", "2026-12-22", "2026-12-23", "2026-12-24"])

    def test_supprimer_operation(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom) VALUES('a','A')")
        op = [("2026-12-18", "CARTE LECLERC", -8640)]
        base.ajouter_operations(db, "a", op)
        serveur.action("operation-supprimer", db, {"id": 1})
        self.assertEqual(moteur.charger(db), [])
        self.assertEqual(base.ajouter_operations(db, "a", op, "2026-12-10"), 0)  # la synchro ne la ramène pas
        self.assertEqual(base.ajouter_operations(db, "a", [("2026-12-20", "CARTE LECLERC", -8640)], "2026-12-10"), 1)  # ni n'avale un autre achat
        serveur.action("operation-supprimer", db, {"id": 1, "remettre": True})
        self.assertEqual(len(moteur.charger(db)), 2)
        with self.assertRaises(Erreur):
            serveur.action("operation-supprimer", db, {"id": 99})

    def test_virement_recu(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom) VALUES('a','A')")
        attendu = {"VIR INST RECU PAUL DUPONT": (30000, "Revenus"), "AVOIR CARTE AMAZON": (2000, "Achats"), "VIR RECU CPAM": (1500, "Santé"), "CARTE PAUL": (-900, "Restaurants"), "VIR RECU SALAIRE": (150000, "Revenus")}
        base.ajouter_operations(db, "a", [("2026-12-10", l, m) for l, (m, _) in attendu.items()])
        self.assertEqual({o["libelle"]: o["cat"] for o in moteur.charger(db)}, {l: c for l, (_, c) in attendu.items()})
        self.assertEqual(moteur.etat(db, aujourdhui=AUJ)["revenus"], 180000)

    def test_paiements_espaces(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom,type,solde) VALUES('a','A','courant',100000)")
        ops = [(f"2026-{m:02}-28", "VIR SALAIRE", 150000) for m in range(1, 12)]
        ops += [("2025-01-15", "PRLV ASSURANCE AUTO", -60000), ("2026-01-15", "PRLV ASSURANCE AUTO", -66000)]
        ops += [(f"2026-{m:02}-05", "PRLV EAU", v) for m, v in ((3, -9000), (6, -8000), (9, -9500), (12, -9000))]
        ops += [("2025-02-01", "CARTE HOTEL", -8000), ("2026-02-01", "CARTE HOTEL", -9500)]  # deux séjours, pas un abonnement
        ops += [(f"{a}-06-20", "VIR RECU PRIME", 300000) for a in (2025, 2026)]
        base.ajouter_operations(db, "a", ops)
        e = moteur.etat(db, aujourdhui=AUJ)
        self.assertEqual({r["nom"]: (r["pas"], r["prochain"]) for r in e["regulieres"]}, {"Salaire": (1, "2026-12-28"), "Assurance Auto": (12, "2027-01-15"), "Eau": (3, "2027-03-05"), "Prime": (12, "2027-06-20")})
        self.assertEqual([x for x in e["previsions"]["evenements"] if x[2] < 0], [["2027-01-15", "Assurance Auto", -66000], ["2027-03-05", "Eau", -9000]])
        self.assertEqual(e["vie"]["horizon"], "2026-12-28")  # une prime annuelle ne repousse pas la prochaine paie
        self.assertNotIn("hausse", [a["type"] for a in e["alertes"]])  # hausse vieille de onze mois

    def test_sauvegarde(self):
        import sqlite3
        avant = base.DOSSIER
        with tempfile.TemporaryDirectory() as t:
            t, base.DOSSIER = Path(t), Path(t) / "donnees"
            try:
                db = base.ouvrir()
                sauvegarde.passer(db)
                self.assertEqual(sauvegarde.copies(sauvegarde.ici()), [])  # rien à garder encore
                db.execute("INSERT INTO comptes(id,nom) VALUES('a','A')")
                db.execute("INSERT INTO appareils VALUES('secret-appareil','iPhone','2026-01-01','2026-01-01',NULL)")
                base.ecrire_reglage(db, "relais", "secret-relais")
                db.commit()
                sauvegarde.passer(db)
                copie, = sauvegarde.copies(sauvegarde.ici())
                self.assertEqual(copie.stat().st_mode & 0o777, 0o600)
                self.assertEqual(sqlite3.connect(copie).execute("SELECT nom FROM comptes").fetchall(), [("A",)])
                for mauvais in (str(t / "absent"), "relatif", str(base.DOSSIER)):
                    with self.assertRaises(Erreur):
                        sauvegarde.choisir(db, mauvais)
                cle = t / "cle"
                cle.mkdir()
                sauvegarde.choisir(db, str(cle))
                loin, = sauvegarde.copies(cle)
                self.assertNotIn(b"secret-", loin.read_bytes())
                self.assertEqual(sauvegarde.etat(db)["dehors_derniere"], date.today().isoformat())
                loin.unlink()  # disque débranché : le dossier est là, mais vide
                sauvegarde.passer(db)
                self.assertEqual(list(cle.iterdir()), [])
                (cle / "photo.db").touch()
                for n in range(500):
                    (cle / f"mon-budget-{date(2025, 1, 1) + timedelta(days=n)}.db").touch()
                sauvegarde.ranger(cle)
                self.assertTrue((cle / "photo.db").exists())
                self.assertEqual(len(sauvegarde.copies(cle)), 14 + 11)
                db.close()
            finally:
                base.DOSSIER = avant

    def test_reste_a_vivre(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom,type,solde) VALUES('a','A','courant',100000)")
        ops = []
        for m in (9, 10, 11):
            ops += [(f"2026-{m:02}-28", "VIR SALAIRE", 150000), (f"2026-{m:02}-26", "PRLV LOYER", -60000)]
        ops += [(f"2026-{m:02}-05", "NETFLIX", -1000) for m in (10, 11, 12)]
        base.ajouter_operations(db, "a", ops)
        v = moteur.etat(db, aujourdhui=AUJ)["vie"]
        self.assertEqual((v["horizon"], v["charges"], v["reste"], v["jours"]), ("2026-12-28", 60000, 40000, 5))
        self.assertEqual([r["nom"] for r in v["a_venir"]], ["Loyer"])

    def test_noms_lisibles(self):
        n = moteur.nom_lisible
        for libelle, montant, attendu in [
                ("CARTE 17/12/26 APPLE.COM/BILL CB*1111", -1, "Apple"), ("CARTE X1111 09/12 PHARMACIE DUPUIS", -1, "Pharmacie Dupuis"),
                ("CARTE 04/11/26 ME4BIZ.COM CB*1111", -1, "Me4biz"), ("CARTE X1111 15/07 www.yuplay.com 11,35 EUR EMIRATS ARABES U COMMERCE ELECTRONIQUE", -1, "Yuplay"),
                ("000001 VIR INSTANTANE EMIS LOGITEL POUR: Camille Exemple 30 11 BQ BOUS CPT 0004 DATE: 29/11/2026", -1, "Virement vers Camille Exemple"),
                ("VIR RECU 768269S DE: SELAS EXEMPLE MOTIF: VIREMENT-SALAIRE", 1, "Selas Exemple"), ("VIR", 1, "Virement"), ("12345", -1, "12345")]:
            self.assertEqual(n(libelle, montant), attendu)

    def test_exemple(self):
        e = moteur.etat(demo.creer(AUJ), aujourdhui=AUJ)
        self.assertEqual(e["courbe"]["passe"][-1][1], e["vie"]["solde"])
        self.assertIn("hausse", [a["type"] for a in e["alertes"]])
        self.assertIn("inhabituel", [a["type"] for a in e["alertes"]])
        self.assertNotIn("Virement interne", [c["nom"] for c in e["depenses"]])
        self.assertTrue({"Loyer Agence Exemple", "Netflix"} <= {r["nom"] for r in e["regulieres"]})

    def test_base_vide(self):
        self.assertFalse(moteur.etat(base.ouvrir(":memory:"))["vie"]["possible"])

    def test_retour(self):
        self.assertEqual(enable_banking.lire_retour("https://localhost/retour?state=s&code=c", "s"), "c")
        for a, s in (("https://localhost/retour?state=x&code=c", "s"), ("https://localhost/retour?state=&code=c", ""), ("https://localhost/", "s")):
            with self.assertRaises(Erreur):
                enable_banking.lire_retour(a, s)

    def test_synchro_simulee(self):
        pem = subprocess.run(["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048"], capture_output=True, text=True).stdout
        db = base.ouvrir()
        app = "12345678-1234-1234-1234-123456789012"
        with db.ecriture():
            EnableBanking.configurer(db, {"app_id": app, "pem": pem})
        self.assertEqual(EnableBanking.fichier_cle().stat().st_mode & 0o777, 0o600)
        # La signature du jeton est vérifiée avec la clé publique.
        corps, sig = enable_banking.jeton(app, EnableBanking.fichier_cle()).rsplit(".", 1)
        import base64
        d = Path(os.environ["BUDGET_DONNEES"])
        (d / "sig").write_bytes(base64.urlsafe_b64decode(sig + "=" * (-len(sig) % 4)))
        subprocess.run(["openssl", "pkey", "-in", EnableBanking.fichier_cle(), "-pubout", "-out", d / "pub"], check=True)
        self.assertEqual(subprocess.run(["openssl", "dgst", "-sha256", "-verify", d / "pub", "-signature", d / "sig"], input=corps.encode(), capture_output=True).returncode, 0)

        def op(j, m, sens, texte, statut="BOOK"):
            return {"booking_date": j, "status": statut, "credit_debit_indicator": sens, "remittance_information": [texte], "transaction_amount": {"currency": "XXX", "amount": m}}
        def faux(self, methode, chemin, corps=None, **p):
            if "uid-ko" in chemin:
                raise Limite(enable_banking.MESSAGES["ASPSP_RATE_LIMIT_EXCEEDED"])
            if chemin.endswith("balances"):
                return {"balances": [{"balance_type": "CLAV", "balance_amount": {"amount": "900"}}, {"balance_type": "CLBD", "balance_amount": {"amount": "500.10"}}]}
            if not p.get("continuation_key"):
                return {"transactions": [op("2026-12-01", "12.50", "DBIT", "LIDL"), op("2026-12-22", "9", "DBIT", "EN ATTENTE", "PDNG")], "continuation_key": "p2"}
            return {"transactions": [op("2026-12-02", "100", "CRDT", "VIR")]}
        vrai, EnableBanking.appeler = EnableBanking.appeler, faux
        try:
            for uid in ("uid-1", "uid-2"):  # la reconnexion change l'uid mais pas le compte
                with db.ecriture(): releve.enregistrer_session(db, "enable_banking", EnableBanking.session({"session_id": "s" + uid, "accounts": [{"uid": uid, "identification_hash": "h", "name": "X", "cash_account_type": "CACC"}, {"uid": "uid-ko", "identification_hash": "k"}, {"uid": "uid-c", "identification_hash": "c", "cash_account_type": "CARD"}]}, "2027-03-01"), "Banque")
                bilan = releve.synchroniser(db)
                self.assertIn("6 heures", bilan[1]["erreur"])
        finally:
            EnableBanking.appeler = vrai
        self.assertEqual([tuple(r) for r in db.execute("SELECT date,montant FROM operations ORDER BY date")], [("2026-12-01", -1250), ("2026-12-02", 10000)])
        self.assertEqual(db.execute("SELECT solde FROM comptes WHERE id='eb:h'").fetchone()[0], 50010)
        self.assertEqual(db.execute("SELECT count(*) FROM comptes").fetchone()[0], 2)

    def test_epargne(self):
        """Fausse banque locale, vrai navigateur invisible : connexion, page intermédiaire, puis comptes."""
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        def carte(i, nom, solde, bq):
            return f'<li><a class="c-info-box__link-wrapper" href="/x"><span class="c-info-box__account-label" data-account-label="{i}"> {nom} </span><span class="c-info-box__account-balance"> {solde} </span><span class="c-info-box__account-sub-label"> {bq} </span></a></li>'
        liste = ("<ul data-summary-bank>" + carte("a", "BoursoBank", "10,00 €", "BoursoBank") + "</ul><ul data-summary-savings>"
                 + carte("b", "LEP", "1\u202f234,56 €", "BoursoBank") + carte("c", "Livret", "9,00 €", "CIC") + "</ul>"
                 + "<ul data-summary-loan>" + carte("d", "Prêt", "− 500,00 €", "BoursoBank") + "</ul>")
        pages = {"/connexion/": "<input type=password><script>setTimeout(()=>location='/accueil',2500)</script>",
                 "/accueil": "<p>Bienvenue</p>", "/dashboard/liste-comptes": liste}
        demandes = []
        class Banque(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                p = self.path.split("?")[0]
                demandes.append(p)
                c = pages.get(p, "").encode()
                self.send_response(200 if c else 404)
                self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(c)))
                self.end_headers(); self.wfile.write(c)
        s = ThreadingHTTPServer(("127.0.0.1", 0), Banque)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        faux = replace(SITES["bourso"], origine=f"http://127.0.0.1:{s.server_port}")
        try:
            lus = faux.relever(("--headless=new", "--disable-gpu", "--password-store=basic"), 40)
        finally:
            s.shutdown()
        self.assertEqual([(c["nom"], c["type"], c["solde"]) for c in lus], [("LEP", "epargne", 123456), ("Prêt", "pret", -50000)])
        self.assertEqual(demandes.count("/dashboard/liste-comptes"), 1)
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom,banque,type,solde,source) VALUES('manuel:1','lep','','epargne',5,'manuel')")
        for _ in range(2):
            releve.enregistrer_site(db, SITES["bourso"], lus, "2026-12-24")
        self.assertEqual([tuple(r) for r in db.execute("SELECT id,solde,source FROM comptes ORDER BY id")],
                         [("web:bourso:b", 123456, "web"), ("web:bourso:d", -50000, "web")])
        with self.assertRaises(Erreur):
            SITES["bourso"].interpreter([{"banque": "", "nom": "LEP", "id": "b", "type": "epargne", "solde": "****"}])

    def test_fortuneo(self):
        """Fausse banque : mot de passe, attente de validation (401), puis liste envoyée en morceaux depuis un autre domaine."""
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        def morceau(d): return "---\r\ncontent-type: application/json; charset=utf-8\r\n\r\n" + json.dumps(d) + "\r\n"
        def compte(i, t): return {"id": i, "label": "NOM-DU-TITULAIRE", "type": {"label": t, "value": "X"}}
        eq = {"equipment": {"financialPortfolio": {"shareSavingsPlan": {"accounts": [compte("p", "PEA")]}, "lifeInsurance": None}, "banking": {"savings": {"accounts": [compte("l", "Livret +")]}}}}
        def inc(chemin, v): return {"data": {"balance": {"amount": v, "currency": "EUR"}}, "path": ["equipment", *chemin, "accounts", 0]}
        reponse = (morceau({"data": eq, "hasNext": True}) + morceau({"hasNext": True, "incremental": [inc(["financialPortfolio", "shareSavingsPlan"], "1234.5")]})
                   + morceau({"hasNext": False, "incremental": [inc(["banking", "savings"], 20.01)]}) + "-----\r\n")
        page = """<script>window.ENV_CONFIG={apigeeUrl:'API',apigeeApiKey:'cle-publique'}</script><input type=password value=MOT-DE-PASSE-SECRET>
          <script>sessionStorage.jeton='JETON-SECRET';setTimeout(()=>document.querySelector('input').remove(),4000)</script>"""
        demandes, debut = [], time.monotonic()
        class Banque(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def envoyer(self, code, genre, corps=b""):
                self.send_response(code); self.send_header("Content-Type", genre); self.send_header("Content-Length", str(len(corps)))
                self.send_header("Access-Control-Allow-Origin", o); self.send_header("Access-Control-Allow-Credentials", "true"); self.send_header("Access-Control-Allow-Headers", "content-type,apikey")
                self.end_headers(); self.wfile.write(corps)
            def do_OPTIONS(self): self.envoyer(204, "text/plain")
            def do_GET(self): self.envoyer(200, "text/html", page.replace("API", api).encode())
            def do_POST(self):
                corps = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                demandes.append((self.path, self.headers["apikey"], corps["query"], time.monotonic() - debut))
                if len(demandes) == 1: return self.envoyer(401, "application/json", b"{}")
                self.envoyer(200, 'multipart/mixed; boundary="-"; deferSpec=20220824', reponse.encode())
        s = ThreadingHTTPServer(("127.0.0.1", 0), Banque); s2 = ThreadingHTTPServer(("127.0.0.1", 0), Banque)
        for x in (s, s2): threading.Thread(target=x.serve_forever, daemon=True).start()
        o, api = f"http://127.0.0.1:{s.server_port}", f"http://localhost:{s2.server_port}"
        faux = replace(SITES["fortuneo"], origine=o)
        recus, vrai = [], os.read
        def espion(f, n):
            r = vrai(f, n); recus.append(r); return r
        navigateur.os.read = espion
        try:
            lus = faux.relever(("--headless=new", "--disable-gpu", "--password-store=basic"), 45)
        finally:
            navigateur.os.read = vrai; s.shutdown(); s2.shutdown()
        for secret in (b"MOT-DE-PASSE", b"JETON-SECRET", b"NOM-DU-TITULAIRE"):
            self.assertFalse(secret in b"".join(recus), secret)
        self.assertEqual([(d[0], d[1]) for d in demandes], [("/account-items-bff/graphql", "cle-publique")] * 2)
        self.assertGreater(demandes[0][3], 4, "rien n'est demandé tant que le mot de passe est à l'écran")
        self.assertEqual(demandes[0][2].count("{"), demandes[0][2].count("}"))
        self.assertEqual([(c["nom"], c["type"], c["solde"]) for c in lus], [("PEA", "placement", 123450), ("Livret +", "epargne", 2001)])

    def test_flux(self):
        db = demo.creer()
        for p in ("mois", "3", "6", "12"):
            f = moteur.flux(db, p)
            self.assertEqual(sum(e["total"] for e in f["entrees"]), sum(g["total"] for g in f["groupes"]))
            for g in f["groupes"]:
                self.assertEqual(g["total"], sum(c["total"] for c in g["cats"]))
        toutes = {c for l in moteur.GROUPES.values() for c in l} | moteur.HORS_DEPENSES
        self.assertEqual(toutes, set(moteur.CATEGORIES))
        db = base.ouvrir(":memory:")  # un remboursement plus gros que la dépense, un retour d'épargne
        db.execute("INSERT INTO comptes(id,nom,type) VALUES('a','A','courant')")
        base.ajouter_operations(db, "a", [("2026-12-02", "AMAZON", -1000), ("2026-12-03", "AMAZON", 5000), ("2026-12-04", "VIR LIVRET A", 7000), ("2026-12-05", "LIDL", -20000)])
        f = moteur.flux(db, "mois", "2026-12", date(2026, 12, 24))
        self.assertEqual({e["nom"]: e["total"] for e in f["entrees"]}, {"Remboursements": 4000, "Repris sur l'épargne": 7000, "Pris sur tes comptes": 9000})
        self.assertEqual(f["depenses"], 16000)

    def test_bourse(self):
        """Mesures vérifiées sur des séries dont la réponse est connue d'avance."""
        j0 = 1_700_000_000
        monte = [[j0 + 86400 * i, 100 * 1.001 ** i, 100 * 1.001 ** i] for i in range(800)]
        i = bourse.indicateurs(monte)
        self.assertAlmostEqual(i["perf"]["1 an"], 1.001 ** 365 - 1, places=6)
        self.assertEqual((i["rsi"], i["chute"]), (100, 0))
        self.assertIsNone(i["perf"]["10 ans"])
        ind = [[j0 + 86400 * i, 100 + (i * 7 % 11), 0] for i in range(400)]
        double, v = [], 100.0
        for n, p in enumerate(ind):
            if n: v *= 1 + 2 * (p[1] / ind[n - 1][1] - 1)
            double.append([p[0], v, v])
        self.assertAlmostEqual(bourse.beta(double, ind), 2, places=6)
        vide = {"mm200": None, "rsi": None, "volatilite": None, "chute": 0}
        for per, pour, contre in ((10, 1, 0), (20, 0, 0), (40, 0, 1)):
            a, b = bourse.arguments({"prix": 1}, vide, {"per": per}, 0, None, "", None)
            self.assertEqual((len(a), len(b)), (pour, contre))
        for faux in ("../x", "A B", "", "a?b=1"):
            self.assertRaises(Erreur, bourse.verifier, faux)
        rss = b"<rss><channel><item><title>T - Source</title><link>https://x.fr/a</link><pubDate>Wed, 23 Dec 2026 10:00:00 GMT</pubDate><source>Source</source></item><item><title>P</title><link>javascript:alert(1)</link><pubDate>Wed, 23 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>"
        self.assertEqual([(a["titre"], a["lien"]) for a in presse.lire_rss(rss)], [("T", "https://x.fr/a")])
        self.assertRaises(Erreur, presse.lire_rss, b"<!DOCTYPE x [<!ENTITY a 'b'>]><rss/>")

    def test_sg(self):
        """Fausse SG : écran de connexion, puis liste JSON lue une seule fois la page ouverte."""
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        def p(i, code, nom, solde, **k): return {"idTechnique": i, "id": "pr" + i, "produit": code, "labelToDisplay": nom, "numeroCompteFormate": "SECRET-" + i, "ferme": False, "assuranceVie": False, "soldes": {"soldeActuel": solde, "devise": "EUR"}, **k}
        liste = {"commun": {"statut": "OK"}, "donnees": {"syntheseParGroupeProduit": [{"prestations": [p("1", "COMPTE_COURANT", "Compte", 5), p("2", "LIVRETA", "Livret A", 1234.56), p("3", "LIVRET_JEUNE", "Livret Jeune", 10.1)]},
            {"prestations": [p("4", "PRET_ETUDIANT", "Prêt étudiant", 0), p("6", "PRET_GENERAL", "Prêt sans détail", 0), p("5", "LDD", "Ancien", 1, ferme=True)]}]}}
        prets = {"commun": {"statut": "OK"}, "donnees": {"creditImmo": [], "creditConsoAmortissable": [{"capitalRestantDu": "4 321,09", "montantPret": "6 000,00", "tauxClient": "1,05", "montantProchaineEcheance": "101,50", "detailPret": {"idPrestation": "pr4", "dateFinPret": "05/09/2030", "dateProchaineEcheance": "20270105"}}]}}
        demandes, etat = [], {"pret": False}
        class SG(BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                if "liste-prestation" in self.path:
                    demandes.append(etat["pret"]); c, g = json.dumps(liste).encode(), "application/json"
                elif "getLoansRecovery" in self.path: c, g = json.dumps(prets).encode(), "application/json"
                elif self.path == "/entre": etat["pret"] = True; c, g = b"<h1>Mes comptes</h1>", "text/html"
                else: c, g = b"<input id=user_id><script>setTimeout(()=>{location='/entre'},5000)</script>", "text/html"
                self.send_response(200); self.send_header("Content-Type", g); self.send_header("Content-Length", str(len(c))); self.end_headers(); self.wfile.write(c)
        s = ThreadingHTTPServer(("127.0.0.1", 0), SG); threading.Thread(target=s.serve_forever, daemon=True).start()
        faux = replace(SITES["sg"], origine=f"http://127.0.0.1:{s.server_port}")
        try:
            lus = faux.relever(("--headless=new", "--disable-gpu", "--password-store=basic"), 40)
        finally:
            s.shutdown()
        self.assertEqual(demandes, [True], "rien ne doit être demandé avant la connexion, et une seule fois après")
        self.assertEqual([(c["nom"], c["type"], c["solde"]) for c in lus], [("Livret A", "epargne", 123456), ("Livret Jeune", "epargne", 1010), ("Prêt étudiant", "pret", -432109), ("Prêt sans détail", "pret", None)])
        self.assertEqual(lus[2]["details"], {"initial": 600000, "mensualite": 10150, "taux": 1.05, "prochaine": "2027-01-05", "fin": "2030-09-05"})
        db = base.ouvrir(":memory:"); releve.enregistrer_site(db, SITES["sg"], lus, "2026-12-24"); releve.enregistrer_site(db, SITES["sg"], lus, "2026-12-24")
        c = moteur.etat(db, aujourdhui=date(2026, 12, 24)); self.assertEqual((len(c["comptes"]), c["patrimoine"]["pret"]), (4, -432109))

    def test_serveur(self):
        serveur.bases.update(reel=base.ouvrir(":memory:"), demo=demo.creer())
        s = serveur.ThreadingHTTPServer(("127.0.0.1", 8799), serveur.Page)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        def code(chemin, corps=None, **h):
            r = urllib.request.Request("http://127.0.0.1:8799" + chemin, data=json.dumps(corps).encode() if corps is not None else None, headers={k.replace("_", "-"): v for k, v in h.items()})
            try:
                with urllib.request.urlopen(r) as x:
                    return x.status, x.read()
            except urllib.error.HTTPError as e:
                return e.code, e.read()
        try:
            self.assertEqual(code("/")[0], 200)
            self.assertEqual(code("/api/etat?mode=demo", Host="pirate.example")[0], 403)
            self.assertEqual(code("/api/etat?mode=demo", Origin="https://pirate.example")[0], 403)
            self.assertEqual(code("/../base.py")[0], 404)
            for site in ("cross-site", "same-site"):  # same-site : une autre app ouverte sur ce PC, à un autre port
                self.assertEqual(code("/api/etat?mode=demo", Sec_Fetch_Site=site)[0], 403)
            self.assertEqual(code("/api/budget", {"mode": "reel"}, X_Budget="1", Content_Length="-1")[0], 403)
            for f in ("app", "noyau/rendu", "composants/courbes", "pages/outils/simulateurs"): self.assertEqual(code(f"/js/{f}.js")[0], 200)
            for a, corps, attendu in (("budget", {"categorie": "Courses", "montant": "250,50"}, 200), ("budget", {"categorie": "Rien", "montant": "2"}, 400),
                    ("objectif", {"nom": "Permis", "cible": "1500", "deja": "", "echeance": "2099-01-01"}, 200), ("objectif", {"nom": "X", "cible": "1500", "echeance": "2001-01-01"}, 400),
                    ("suivre", {"symbole": "mc.pa", "nom": "LVMH", "bas": "350,5"}, 200), ("suivre", {"symbole": "../x", "nom": "X"}, 400),
                    ("position", {"symbole": "AI.PA", "nom": "AL", "quantite": "2,5", "pru": "1 150,20"}, 200), ("position", {"symbole": "AI.PA", "nom": "AL", "quantite": "nan", "pru": "1"}, 400),
                    ("position", {"symbole": "AI.PA", "nom": "AL", "quantite": "-3", "pru": "1"}, 400), ("classer", {"cle": "MAGASIN", "categorie": "Achats"}, 200)):
                self.assertEqual(code("/api/" + a, {"mode": "reel", **corps}, X_Budget="1")[0], attendu, (a, corps))
            r = serveur.bases["reel"]
            self.assertEqual([tuple(x) for x in r.execute("SELECT symbole, quantite, pru FROM positions")], [("AI.PA", 2.5, 1150.2)])
            e = json.loads(code("/api/etat?mode=reel")[1]); self.assertEqual((e["budgets"], e["objectifs"][0]["cible"]), ({"Courses": 25050}, 150000))
            self.assertEqual(code("/api/flux?mode=demo&periode=pirate")[0], 400)
            ops = json.loads(code("/api/etat?mode=demo")[1])["operations"]
            d = {"mode": "demo", "id": ops[0]["id"], "categorie": "Santé", "toujours": True}
            self.assertEqual(code("/api/categorie", d)[0], 403)
            self.assertEqual(code("/api/categorie", d, X_Budget="1")[0], 200)
            apres = json.loads(code("/api/etat?mode=demo")[1])["operations"]
            self.assertTrue(all(o["cat"] == "Santé" for o in apres if o["cle"] == ops[0]["cle"]))
            import base64
            f = base64.b64encode(b"Date;Libelle;Montant\n01/12/2026;LIDL;-5,00\n").decode()
            c, r = code("/api/csv", {"mode": "reel", "contenu": f, "nom": "T", "solde": "10"}, X_Budget="1")
            self.assertEqual((c, json.loads(r)["ajoutees"]), (200, 1))
            self.assertEqual(code("/api/csv", {"mode": "demo", "contenu": f}, X_Budget="1")[0], 400)
            for t, n in (("epargne", "Livret"), ("pret", "Prêt")):
                self.assertEqual(code("/api/ajouter", {"mode": "reel", "nom": n, "type": t, "solde": "1 000,50"}, X_Budget="1")[0], 200)
            e = json.loads(code("/api/etat?mode=reel")[1])
            self.assertEqual((e["patrimoine"]["epargne"], e["patrimoine"]["pret"], e["vie"]["solde"]), (100050, -100050, 1000))
            for k in e["comptes"]:
                self.assertEqual(code("/api/supprimer", {"mode": "reel", "id": k["id"]}, X_Budget="1")[0], 200)
            self.assertEqual([k["nom"] for k in json.loads(code("/api/etat?mode=reel")[1])["comptes"]], ["T"])
            self.assertEqual(code("/api/sync", {"mode": "reel"}, X_Budget="1")[0], 400)
        finally:
            s.shutdown()

    def test_appareils(self):
        """Un autre appareil n'obtient rien sans code, puis lit, mais ne pilote pas la connexion aux banques."""
        import appareils, demo, http.client, serveur, threading, time
        d = tempfile.mkdtemp()
        serveur.bases["reel"], serveur.bases["demo"] = base.ouvrir(Path(d) / "x.db"), demo.creer()
        s = serveur.ThreadingHTTPServer(("127.0.0.1", 0), serveur.Page)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        serveur.HOTES.add(f"127.0.0.1:{s.server_port}")
        H = "pc.tigre-lune.ts.net"
        def code(chemin, corps=None, hote=H, **h):
            c = http.client.HTTPConnection("127.0.0.1", s.server_port, timeout=10)
            c.request("POST" if corps is not None else "GET", chemin, json.dumps(corps) if corps is not None else None,
                      {"Host": hote, "X-Forwarded-For": "100.64.0.2", "X-Budget": "1", **{k.replace("_", "-"): v for k, v in h.items()}})
            r = c.getresponse(); t = r.read(); c.close()
            return r.status, t, r.getheader("Set-Cookie") or "", r
        try:
            self.assertEqual(code("/")[0], 200)  # l'habillage seul, sans donnée
            for u in ("etat?mode=reel", "etat?mode=demo", "flux?mode=reel", "operations?mode=reel", "export?mode=reel", "appareils", "marches"):
                self.assertEqual(code("/api/" + u)[0], 401, u)
            for a in ("sync", "classer", "code", "epargne", "ajouter"):
                self.assertEqual(code("/api/" + a, {"mode": "reel"})[0], 401, a)
            self.assertEqual(code("/api/etat?mode=reel", Cookie="mb=faux")[0], 401)
            # Se faire passer pour le PC à travers Tailscale, ou venir d'un autre nom : refusé
            self.assertIn(code("/api/etat?mode=reel", hote=f"127.0.0.1:{s.server_port}")[0], (401, 403))
            self.assertEqual(code("/", hote="pirate.example")[0], 403)
            self.assertEqual(code("/api/associer", {"code": "1"}, Origin="https://pirate.example")[0], 403)
            c = appareils.nouveau_code()
            for _ in range(5): self.assertEqual(code("/api/associer", {"code": f"{(int(c) + 1) % 10 ** 8:08d}", "nom": "x"})[0], 400)
            self.assertEqual(code("/api/associer", {"code": c, "nom": "x"})[0], 400)  # brûlé après 5 erreurs
            c = appareils.nouveau_code(); r = code("/api/associer", {"code": c[:4] + " " + c[4:], "nom": "iPhone"}, Origin="https://" + H)
            self.assertEqual(r[0], 200)
            for x in ("HttpOnly", "Secure", "SameSite=Strict"): self.assertIn(x, r[2])
            k = {"Cookie": r[2].split(";")[0]}
            self.assertNotIn(k["Cookie"][3:], str([tuple(x) for x in serveur.bases["reel"].execute("SELECT * FROM appareils")]))  # seule l'empreinte est gardée
            t, corps, _, rep = code("/api/etat?mode=demo", **k)
            self.assertEqual((t, json.loads(corps)["local"]), (200, False))
            self.assertEqual(code("/api/etat?mode=demo", Accept_Encoding="gzip", **k)[3].getheader("Content-Encoding"), "gzip")
            for a in ("epargne", "cle", "connexion", "retour", "code", "appareil-supprimer"):
                self.assertEqual(code("/api/" + a, {"mode": "reel"}, **k)[0], 400, a)
            self.assertEqual(set(json.loads(code("/api/appareils", **k)[1])), {"distant"})
            self.assertEqual(code("/api/associer", {"code": "1" * 5000})[0], 403)  # un inconnu n'envoie pas plus qu'un code
            self.assertEqual(code("/api/dissocier", {}, **k)[0], 200)
            self.assertEqual(code("/api/etat?mode=demo", **k)[0], 401)
            r = code("/api/associer", {"code": appareils.nouveau_code(), "nom": "Perdu"}); k = {"Cookie": r[2].split(";")[0]}
            serveur.bases["reel"].execute("UPDATE appareils SET vu='2020-01-01T00:00'"); serveur.bases["reel"].commit()
            self.assertEqual(code("/api/etat?mode=demo", **k)[0], 401)  # sans visite depuis six mois
            c = appareils.nouveau_code(); appareils._code["fin"] = time.monotonic() - 1
            self.assertEqual(code("/api/associer", {"code": c, "nom": "x"})[0], 400)
        finally:
            s.shutdown()

    def test_partage(self):
        """Un invité lit les comptes choisis, et rien d'autre, quoi qu'il demande."""
        import appareils, http.client
        db = base.ouvrir(Path(tempfile.mkdtemp()) / "x.db")
        serveur.bases.update(reel=db, demo=demo.creer())
        j = lambda n: (date.today() - timedelta(days=n)).isoformat()
        db.executemany("INSERT INTO comptes(id,nom,banque,type,solde,source,uid,session,part) VALUES(?,?,?,?,?,?,?,?,?)", [
            ("joint", "Compte commun", "Banque X", "courant", 100000, "sync", "UID-SECRET", "SESSION-SECRETE", 50), ("prive", "Compte PRIVE", "Banque Y", "courant", 777700, "manuel", None, None, 100)])
        db.executemany("INSERT INTO operations(id,compte,date,libelle,montant,note,rembourse) VALUES(?,?,?,?,?,?,?)", [
            (1, "joint", j(3), "CARTE X1 LIDL", -5000, "NOTE-SECRETE", None), (2, "prive", j(3), "CARTE X1 BIJOUTIER CACHE", -90000, None, None), (3, "joint", j(1), "VIR RECU REMBOURSEMENT", 4000, None, 2)])
        db.execute("INSERT INTO regles VALUES('REGLE SECRETE','Achats')"); db.execute("INSERT INTO budgets VALUES('Courses',12345)")
        db.execute("INSERT INTO objectifs(nom,cible,deja,echeance) VALUES('OBJECTIF SECRET',100,0,'2099-01-01')"); db.execute("INSERT INTO historique VALUES(?,?)", (j(1), 877700))
        db.commit()
        s = serveur.ThreadingHTTPServer(("127.0.0.1", 0), serveur.Page)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        def code(chemin, corps=None, cookie=""):
            c = http.client.HTTPConnection("127.0.0.1", s.server_port, timeout=10)
            c.request("GET" if corps is None else "POST", "/api/" + chemin, corps and json.dumps(corps), {"Host": "pc.tigre.ts.net", "X-Forwarded-For": "100.64.0.2", "X-Budget": "1", "Cookie": cookie})
            r = c.getresponse(); t = r.read().decode(); c.close(); return r.status, t, (r.getheader("Set-Cookie") or "").split(";")[0]
        try:
            for faux in ({"comptes": [], "personne": "Alex"}, {"comptes": ["inconnu"], "personne": "Alex"}, {"comptes": ["joint"], "personne": " "}):
                with self.assertRaises(Erreur): serveur.action("code", db, dict(faux))
            invitation = serveur.action("code", db, {"comptes": ["joint"], "personne": "Alex"})["code"]
            k = code("associer", {"code": invitation, "nom": "iPhone"})[2]
            for u in ("etat?mode=reel", "etat?mode=demo", "etat", "flux?mode=reel&periode=12", "annee?mode=reel", "operations?mode=reel", "operations?mode=reel&q=bijoutier", "export?mode=reel"):
                t, corps, _ = code(u, cookie=k)
                self.assertEqual(t, 200, u)
                for secret in ("PRIVE", "BIJOUTIER", "Bijoutier", "SECRE", "7777", "8777", "12345", "Banque Y"): self.assertNotIn(secret, corps, (u, secret))
            e = json.loads(code("etat?mode=reel", cookie=k)[1])
            self.assertEqual(([c["solde"] for c in e["comptes"]], e["patrimoine"]["total"], e["invite"], e["plan"], e["budgets"], e["objectifs"]), ([100000], 100000, True, None, {}, []))
            for u in ("titres?mode=reel", "appareils", "banques", "marches", "remboursables?mode=reel&id=3", "sujets?s=bourse"): self.assertEqual(code(u, cookie=k)[0], 403, u)
            for a in [*serveur.LOCALES, "rembourse", "categorie", "compte", "ajouter", "supprimer", "sync", "csv", "code", "soldes", "appareil-supprimer", "avis", "ranger", "cle"]:
                self.assertEqual(code(a, {"mode": "reel", "id": 1}, k)[0], 403, a)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM operations").fetchone()[0], 3)
            # Le propriétaire voit qui a accès à quoi. Un code normal, créé ensuite, redonne bien un accès complet.
            self.assertEqual([(a["nom"], a["partage"]) for a in serveur.partage.lister(db)], [("Alex · iPhone", ["Compte commun"])])
            moi = code("associer", {"code": serveur.action("code", db, {})["code"], "nom": "Mac"})[2]
            self.assertEqual(len(json.loads(code("etat?mode=reel", cookie=moi)[1])["comptes"]), 2)
            serveur.action("appareil-supprimer", db, {"id": serveur.partage.lister(db)[0]["id"]})
            self.assertEqual(code("etat?mode=reel", cookie=k)[0], 401)
        finally:
            s.shutdown()

    def test_argent_exact(self):
        for t, c in {"1.250": 125000, "1,234": 123400, "1.234.567": 123456700, "0,285": 29, "(12,30)": -1230, "12,30-": -1230, "−5": -500, "0.1": 10, 19.99: 1999}.items():
            self.assertEqual(argent.centimes(t), c, t)
        for faux in ("2026-12-01", "1.2.3", "12.34,5,6", "", "abc", None, float("inf"), "9" * 20):
            with self.assertRaises(ValueError, msg=faux):
                argent.centimes(faux)
        self.assertEqual(argent.centimes("12.345", milliers=False), 1235)  # montant de l'API, trois décimales
        self.assertEqual(serveur.nombre("1.250"), 1.25)  # une quantité de titres n'est pas un prix
        self.assertEqual((argent.part(-101, 50), argent.part(101, 50), argent.part(103, 50)), (-51, 51, 52))
        self.assertEqual(sum(argent.centimes("0.1") for _ in range(1000)), 10000)

    def test_devises(self):
        """Des dollars ne sont jamais additionnés à des euros : convertis au taux du jour, ou laissés de côté et signalés."""
        db = base.ouvrir(":memory:")
        db.executemany("INSERT INTO comptes(id,nom,type,solde,devise,part) VALUES(?,?,'courant',?,?,?)", [("e", "Euros", 100000, "EUR", 100), ("d", "Dollars", 22000, "USD", 50), ("x", "Francs", 5000, "CHF", 100)])
        db.executemany("INSERT INTO changes VALUES('USD',?,?)", [("2026-12-01", "1.25"), ("2026-12-22", "1.10")])
        db.executemany("INSERT INTO operations(compte,date,libelle,montant) VALUES(?,?,?,?)", [("d", "2026-12-02", "CARTE LIDL", -5000), ("d", "2026-12-20", "CARTE LIDL", -1000), ("x", "2026-12-02", "CARTE LIDL", -900),
            ("e", "2026-12-22", "VIR VERS DOLLARS", -10000), ("d", "2026-12-22", "VIR RECU EUROS", 10900)])
        e = moteur.etat(db, "2026-12", AUJ)
        self.assertEqual({c["id"]: c["solde"] for c in e["comptes"]}, {"e": 100000, "d": 10000, "x": None})
        self.assertEqual((e["patrimoine"]["total"], e["total"]), (110000, 2000))  # le 20, le dernier taux a 19 jours : trop vieux
        self.assertEqual([a["devise"] for a in e["alertes"] if a["type"] == "change"], ["CHF"])
        self.assertEqual(sorted(o["cat"] for o in e["operations"]), ["Courses", "Virement interne", "Virement interne"])  # 99,09 € reçus pour 100 € envoyés
        with self.assertRaises(Erreur):
            lire_csv(b"Date,Description,Amount,Currency\n2026-12-01,A,-10.00,EUR\n2026-12-02,B,-10.00,USD\n")
        xml = b'<Cube><Cube time="2026-12-24"><Cube currency="USD" rate="1.0695"/></Cube><Cube time="2026-12-23"><Cube currency="USD" rate="1.07"/></Cube></Cube>'
        self.assertEqual(bce.lire_xml(xml), {"USD": [("2026-12-24", "1.0695"), ("2026-12-23", "1.07")]})
        import io, zipfile
        z = io.BytesIO()
        with zipfile.ZipFile(z, "w") as f:
            f.writestr("h.csv", "Date,USD,CHF,\n2026-12-23,1.07,N/A,\n2026-12-22,1.06,0.93,\n")
        demandes = []
        self.assertTrue(bce.actualiser(db, lambda u: demandes.append(u) or z.getvalue(), force=True))
        self.assertTrue(demandes[0].endswith(".zip"))
        self.assertEqual(db.execute("SELECT jour, taux FROM changes WHERE devise='CHF'").fetchall()[0][:], ("2026-12-22", "0.93"))
        self.assertEqual(next(c["solde"] for c in moteur.etat(db, "2026-12", AUJ)["comptes"] if c["id"] == "x"), 5376)
        self.assertFalse(bce.actualiser(base.ouvrir(":memory:"), None))  # tout en euros : aucune demande

    def test_synchro_devise(self):
        t = lambda d, m: {"booking_date": "2026-12-01", "credit_debit_indicator": "DBIT", "transaction_amount": {"currency": d, "amount": m}}
        def faux(self, methode, chemin, corps=None, **p):
            return {"balances": [{"balance_type": "CLBD", "balance_amount": {"amount": "500.10", "currency": "USD"}}]} if chemin.endswith("balances") else {"transactions": [t("USD", "10"), t("XXX", "5"), t("EUR", "3")]}
        vrai, EnableBanking.appeler = EnableBanking.appeler, faux
        try:
            solde, devise, ops, _, ecartees = EnableBanking("a", None).lire("u", "2026-12-01", "EUR")
        finally:
            EnableBanking.appeler = vrai
        self.assertEqual((solde, devise, [o[2] for o in ops], ecartees), (50010, "USD", [-1000, -500], 1))

    def test_ancienne_base(self):
        """Une base d'avant les devises s'ouvre sans rien perdre, et vaut le même patrimoine."""
        import sqlite3
        f = Path(tempfile.mkdtemp()) / "v1.db"
        a = sqlite3.connect(f)
        a.executescript("""CREATE TABLE comptes(id TEXT PRIMARY KEY, nom TEXT NOT NULL, banque TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT 'courant', solde INTEGER, solde_date TEXT, source TEXT NOT NULL DEFAULT 'csv', uid TEXT, session TEXT, maj TEXT);
            CREATE TABLE operations(id INTEGER PRIMARY KEY, compte TEXT NOT NULL, date TEXT NOT NULL, libelle TEXT NOT NULL, montant INTEGER NOT NULL, categorie TEXT);
            CREATE TABLE historique(jour TEXT PRIMARY KEY, total INTEGER NOT NULL);
            INSERT INTO comptes(id,nom,solde) VALUES('a','A',12345); INSERT INTO operations(compte,date,libelle,montant) VALUES('a','2026-12-02','LIDL',-999); INSERT INTO historique VALUES('2026-12-01',11111);""")
        a.close()
        for _ in range(2):  # rouvrir ne change rien
            db = base.ouvrir(f)
            e = moteur.etat(db, "2026-12", AUJ)
            self.assertEqual((e["patrimoine"]["total"], e["total"], e["historique"], e["comptes"][0]["devise"]), (12345, 999, [["2026-12-01", 11111]], "EUR"))
            db.close()

    def test_calculs_gardes(self):
        """Un calcul gardé en mémoire disparaît à la moindre écriture, même faite par un autre programme."""
        import sqlite3
        f = Path(tempfile.mkdtemp()) / "x.db"
        db = base.ouvrir(f)
        db.execute("INSERT INTO comptes(id,nom,type,solde) VALUES('a','A','courant',1000)")
        base.ajouter_operations(db, "a", [("2026-12-02", "LIDL", -500)])
        db.commit()
        total = lambda: moteur.etat(db, "2026-12", AUJ)["total"]
        self.assertEqual(total(), 500)
        self.assertIs(moteur.charger(db), moteur.charger(db))
        db.execute("UPDATE operations SET montant=-700"); db.commit()
        self.assertEqual(total(), 700)
        autre = sqlite3.connect(f); autre.execute("UPDATE operations SET montant=-900"); autre.commit(); autre.close()
        self.assertEqual(total(), 900)
        p = moteur.etat(db, aujourdhui=AUJ)["patrimoine"]
        self.assertTrue(moteur.noter_patrimoine(db, "2026-12-23", p))
        self.assertFalse(moteur.noter_patrimoine(db, "2026-12-23", p))  # rien de neuf : rien d'écrit

    def test_portefeuille_au_centime(self):
        cours = {"A": 33.335, "B": 10.005, "C": 0.1}
        g = lambda s, *a: {"pts": [[0, 1, 1]], "devise": "EUR", "dividendes": [[0, .1]]}
        avant = bourse.cotes, bourse.graphe
        bourse.cotes = lambda l: [{"symbole": s, "prix": cours[s], "devise": "EUR", "jour": 0.0, "mini": [], "genre": "EQUITY"} for s in l]
        bourse.graphe = g
        try:
            p = bourse.portefeuille([{"id": i, "symbole": s, "nom": s, "quantite": q, "pru": 1} for i, (s, q) in enumerate((("A", 1), ("B", 1), ("C", 3)))])
            self.assertEqual(([l["valeur"] for l in p["lignes"]], p["total"], p["cout"], p["jour"]), ([3334, 1001, 30], 4365, 500, 0))
            db = demo.creer(AUJ)
            avant_total = moteur.etat(db, aujourdhui=AUJ)["patrimoine"]["total"]
            cours.update({"CW8.PA": 500, "AI.PA": 160, "TTE.PA": 60, "MC.PA": 1, "AIR.PA": 1, "ASML.AS": 1, "AAPL": 1})
            serveur.action("titres-patrimoine", db, {"oui": True})
            compte = serveur.mes_titres(db)["portefeuille"]["compte"]; fond.vider()
            self.assertEqual((compte, moteur.etat(db, aujourdhui=AUJ)["patrimoine"]["total"] - avant_total), (True, 368000))
            serveur.action("titres-patrimoine", db, {})
            self.assertEqual(moteur.etat(db, aujourdhui=AUJ)["patrimoine"]["total"], avant_total)
        finally:
            bourse.cotes, bourse.graphe = avant

    def test_rythme_du_mois(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom,type,solde) VALUES('a','A','courant',0)")
        base.ajouter_operations(db, "a", [(f"2026-{m:02}-{j:02}", "LIDL", -v) for m in (8, 9, 10, 11) for j, v in ((5, 1000), (28, 3000))] + [("2026-12-05", "LIDL", -2000)])
        r = moteur.etat(db, "2026-12", AUJ)["rythme_mois"]
        self.assertEqual((len(r["jours"]), r["jours"][-1], r["habitude"][22], r["habitude"][-1], r["prevu"]), (23, 2000, 1000, 4000, 5000))
        self.assertIsNone(moteur.etat(db, "2026-11", AUJ)["rythme_mois"]["prevu"])  # mois fini : rien à prévoir

    def test_part_et_remboursement(self):
        db = base.ouvrir(":memory:")
        db.executemany("INSERT INTO comptes(id,nom,type,solde,part) VALUES(?,?,'courant',?,?)", [("a", "A", 100000, 100), ("j", "Joint", 40001, 50)])
        db.executemany("INSERT INTO operations(id,compte,date,libelle,montant,categorie) VALUES(?,?,?,?,?,?)", [
            (1, "j", "2026-12-02", "LIDL", -6000, None), (2, "a", "2026-11-10", "DENTISTE", -30000, "Santé"), (3, "a", "2026-12-05", "VIR MUTU EXEMPLE", 20000, None), (4, "a", "2026-12-06", "SALAIRE", 200000, None)])
        e = moteur.etat(db, "2026-12", AUJ)
        self.assertEqual((e["patrimoine"]["total"], e["depenses"][0]["total"]), (120001, 3000))  # la moitié du joint, 200,005 € arrondis à 200,01 €
        o = next(o for o in e["operations"] if o["id"] == 1)
        self.assertEqual((o["montant"], o["entier"]), (-3000, -6000))
        self.assertEqual(moteur.chercher(db, "60,00", aujourdhui=AUJ)["n"], 1)
        self.assertEqual([o["id"] for o in moteur.remboursables(db, 3)], [2, 1])
        self.assertEqual(moteur.remboursables(db, 1), [])
        with self.assertRaises(Erreur): serveur.rembourser(db, {"id": 3, "depense": 4})
        serveur.rembourser(db, {"id": 3, "depense": 2})
        e = moteur.etat(db, "2026-12", AUJ)
        self.assertEqual((e["revenus"], e["total"]), (200000, 3000))  # ni revenu, ni dépense négative
        self.assertEqual(moteur.etat(db, "2026-11", AUJ)["total"], 10000)  # 300 € payés, 200 € rendus
        a = moteur.annee(db, 2026, AUJ)
        self.assertEqual((a["revenus"], a["depenses"]), (200000, 13000))
        f = moteur.flux(db, "3", aujourdhui=AUJ)
        self.assertEqual((f["revenus"], f["depenses"]), (200000, 13000))
        serveur.noter(db, {"id": 2, "note": " couronne  #dents "})
        self.assertEqual([o["note"] for o in moteur.chercher(db, "#dents", aujourdhui=AUJ)["operations"]], ["couronne #dents"])
        serveur.rembourser(db, {"id": 3})
        self.assertEqual(moteur.etat(db, "2026-12", AUJ)["revenus"], 220000)

    def test_versements_identiques(self):
        """Les deux titulaires versent 200 € le même jour : c'est bien le tien qui est relié à ton virement."""
        db = base.ouvrir(":memory:")
        db.executemany("INSERT INTO comptes(id,nom,type,solde,part) VALUES(?,?,'courant',0,?)", [("a", "A", 100), ("j", "J", 50)])
        db.executemany("INSERT INTO operations(id,compte,date,libelle,montant,categorie) VALUES(?,?,?,?,?,?)", [
            (1, "a", "2026-12-02", "VIR VERS JOINT", -20000, None), (2, "j", "2026-12-02", "VIR RECU MOI", 20000, None), (3, "j", "2026-12-02", "VIR RECU ALEX", 20000, "Virement interne")])
        self.assertEqual({o["cat"] for o in moteur.charger(db)}, {"Virement interne"})
        self.assertEqual(sum(o["montant"] for o in moteur.charger(db)), 0)

    def test_synchro_en_panne(self):
        db = base.ouvrir(":memory:")
        db.executemany("INSERT INTO sessions(id,banque,fin) VALUES(?,?,?)", [("ok", "B", "2027-05-01"), ("fini", "C", "2026-12-01")])
        db.executemany("INSERT INTO comptes(id,nom,type,solde,source,maj,session) VALUES(?,?,'courant',1,'sync',?,?)", [
            ("a", "Muet", "2026-12-15T10:00", "ok"), ("b", "Frais", "2026-12-22T10:00", "ok"), ("c", "Expiré", "2026-12-01T10:00", "fini")])
        self.assertEqual([a["titre"] for a in moteur.etat(db, aujourdhui=AUJ)["alertes"] if a["type"] in ("panne", "session")], ["Muet ne se met plus à jour", "C : accès à renouveler"])

    def test_heberge(self):
        """Soldes envoyés par le PC : vérifiés puis enregistrés, uniquement depuis un appareil associé."""
        import appareils, demo, http.client, serveur, threading
        d = tempfile.mkdtemp()
        db = serveur.bases["reel"] = base.ouvrir(Path(d) / "x.db"); serveur.bases["demo"] = demo.creer()
        s = serveur.ThreadingHTTPServer(("127.0.0.1", 0), serveur.Page)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        avant = serveur.HEBERGE, serveur.SUR_PC
        serveur.HEBERGE, serveur.SUR_PC = True, {"epargne", "cle", "relais"}
        def code(action, corps, cookie=""):
            c = http.client.HTTPConnection("127.0.0.1", s.server_port, timeout=10)
            c.request("POST", "/api/" + action, json.dumps(corps), {"Host": "budget.tigre.ts.net", "X-Forwarded-For": "100.64.0.2", "X-Budget": "1", "Cookie": cookie})
            r = c.getresponse(); r.read(); return r.status, (r.getheader("Set-Cookie") or "").split(";")[0]
        lu = {"mode": "reel", "site": "sg", "comptes": [{"id": "1", "nom": "Prêt", "type": "pret", "solde": -1000, "details": {"taux": 1.1}}]}
        try:
            self.assertEqual(code("soldes", lu)[0], 401)
            _, k = code("associer", {"code": appareils.nouveau_code(), "nom": "PC"})
            self.assertEqual(code("soldes", lu, k)[0], 200)
            self.assertEqual(db.execute("SELECT solde FROM comptes").fetchone()[0], -1000)
            for faux in ({"solde": "9"}, {"type": "x"}, {"details": "x"}):
                self.assertEqual(code("soldes", {**lu, "comptes": [{**lu["comptes"][0], **faux}]}, k)[0], 400, faux)
            for a in ("epargne", "cle", "relais"): self.assertEqual(code(a, {"mode": "reel"}, k)[0], 400, a)
            for a in ("http://127.0.0.1", "https://pirate.example", "https://a.b.ts.net.pirate.example"):
                with self.assertRaises(Exception) as x: appareils.relier(a, "1")
                self.assertIn("Adresse attendue", str(x.exception))
        finally:
            serveur.HEBERGE, serveur.SUR_PC = avant; s.shutdown()

    def test_appimage(self):
        """Première ouverture, puis mise à jour alors qu'un serveur tourne encore depuis une autre installation."""
        ici = Path(__file__).resolve().parent
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            image, app, ancien, outils = t / "image", t / ".local/share/mon-budget-app", t / "ancien", t / "bin"
            for d in (image / "app", ancien):
                shutil.copytree(ici / "web", d / "web")
                for f in (*ici.glob("*.py"), ici / "lancer", ici / "mon-budget.service"):
                    shutil.copy(f, d)
                for p in ("moteur", "stockage", "sources"):
                    shutil.copytree(ici / p, d / p, ignore=shutil.ignore_patterns("__pycache__"))
            outils.mkdir()
            for nom, corps in {"xdg-open": 'echo "$1" >> "$HOME/ouvert"', "systemctl": "exit 1", "notify-send": ""}.items():
                (outils / nom).write_text("#!/bin/sh\n" + corps + "\n")
                (outils / nom).chmod(0o755)
            env = {**os.environ, "HOME": str(t), "APPDIR": str(image), "BUDGET_PORT": "8797", "PATH": f"{outils}:{os.environ['PATH']}"}
            env.pop("BUDGET_DONNEES", None)
            def dossiers():
                """Dossiers d'où tournent les serveurs de ce test."""
                r = {}
                for p in Path("/proc").glob("[0-9]*"):
                    try:
                        if (p / "cmdline").read_bytes().split(b"\0")[1:2] == [b"serveur.py"] and str(t) in os.readlink(p / "cwd"):
                            r[int(p.name)] = Path(os.readlink(p / "cwd"))
                    except OSError:
                        pass
                return r
            try:
                subprocess.run([ancien / "lancer"], env=env, check=True, timeout=20)
                self.assertEqual(list(dossiers().values()), [ancien])
                subprocess.run([ici / "paquet/AppRun"], env=env, check=True, timeout=20)
                self.assertEqual(list(dossiers().values()), [app])
                (image / "app/web/ajout.txt").write_text("neuf")
                (image / "app/partage.py").write_text((ici / "partage.py").read_text() + "# version suivante\n")
                for f in ("retire.py", "moteur/retire.py"):
                    (app / f).write_text("")
                avant = set(dossiers())
                time.sleep(1.1)
                subprocess.run([ici / "paquet/AppRun"], env=env, check=True, timeout=20)
                self.assertEqual(list(dossiers().values()), [app])
                self.assertFalse(avant & set(dossiers()))
                self.assertTrue((app / "web/ajout.txt").exists())
                self.assertFalse((app / "retire.py").exists() or (app / "moteur/retire.py").exists())
                self.assertEqual((t / "ouvert").read_text().split(), ["http://127.0.0.1:8797"] * 3)
                self.assertTrue((t / ".local/share/mon-budget/budget.db").exists())
            finally:
                for p in dossiers():
                    os.kill(p, 15)

    def test_sujets_presse(self):
        import time
        n = int(time.time()); art = lambda t, i: {"titre": t, "lien": f"https://x/{i}", "t": n - i, "source": "X"}
        avant = presse.garder, presse.actus
        def panne(*a):
            raise Erreur("panne")
        try:
            presse.actus = lambda: [art("Livret A : la collecte recule", 9)]
            presse.garder = lambda *a: [art("Le chocolat, un bonheur", 1), art("Cours ETF Livret", 2), art("Livret A : le taux baisse", 3)]
            self.assertEqual([a["lien"] for a in presse.sujets(["livrets", "inconnu"])], ["https://x/3", "https://x/9"])
            self.assertEqual(presse.sujets([]), [])
            presse.garder = panne  # Google muet : les journaux d'« À la une » suffisent
            self.assertEqual(len(presse.sujets(["livrets"])), 1)
            presse.actus = lambda: []
            self.assertRaises(Erreur, presse.sujets, ["livrets"])
        finally:
            presse.garder, presse.actus = avant

    def test_previsions_frais(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom,type,solde) VALUES('c','C','courant',100000)")
        l = [((AUJ.replace(day=1) - timedelta(days=30 * n + 12)).isoformat(), "VIR RECU MISSION " + "ABCDEFGHI"[n], 30000 + n * 5000, "Revenus") for n in range(8)]
        l += [(moteur.ajouter_mois(AUJ, -n).isoformat(), "PRLV LOYER", -20000, "Logement") for n in range(1, 5)]
        j = (AUJ - timedelta(days=3)).isoformat()
        l += [(j, "FRAIS INACTIVITE CB 01/2026", -900, "Frais et impôts"), (j, "ANNUL FRAIS INACTIVITE CB", 300, "Frais et impôts"), (j, "COTISATION SYNDICAT", -5000, "Autres"),
              (j, "CARTE X1 BIDULE", -4200, "Achats"), (j, "CARTE X1 BIDULE", -4200, "Achats")]
        db.executemany("INSERT INTO operations(compte,date,libelle,montant,categorie) VALUES('c',?,?,?,?)", l)
        e = moteur.etat(db, aujourdhui=AUJ)
        self.assertEqual((e["frais_banque"]["total"], [x["genre"] for x in e["frais_banque"]["detail"]]), (600, ["inactivite"]))
        self.assertEqual(sum(a["type"] == "double" for a in e["alertes"]), 1)
        p = e["previsions"]
        self.assertEqual((len(p["pts"]), p["pts"][0][0]), (92, AUJ.isoformat()))
        self.assertEqual(sum(x[2] for x in p["evenements"]), -20000 * len(p["evenements"]))
        self.assertIn(len(p["evenements"]), (3, 4))
        self.assertTrue(30000 <= p["variables"] <= 65000)
        self.assertEqual(previsions.marges({30: [4, 8], 60: [1], 90: []}, 6), [10, 10, 13.5])
        attendu = 100000 + sum(x[2] for x in p["evenements"]) + (p["variables"] - p["rythme"]) * 91 / 30.44
        self.assertAlmostEqual(p["pts"][-1][1], attendu, delta=5)
        self.assertTrue(p["pts"][-1][2] <= p["pts"][-1][1] <= p["pts"][-1][3])

    def test_mois_saute(self):
        g = lambda ages, montants: [{"jour": AUJ - timedelta(days=a), "montant": -m} for a, m in zip(ages, montants)]
        self.assertTrue(previsions._mensuel(g([131, 101, 71, 10], [800] * 4)))
        self.assertTrue(previsions._mensuel(g([134, 101, 66, 10], [330, 326, 343, 349])))
        self.assertFalse(previsions._mensuel(g([131, 101, 71, 10], [800, 800, 800, 1100])))  # montant différent
        self.assertFalse(previsions._mensuel(g([161, 101, 71, 10], [800] * 4)))  # deux mois sautés
        self.assertFalse(previsions._mensuel(g([101, 71, 10], [800] * 3)))  # trop peu de recul

    def test_biens(self):
        db = base.ouvrir(":memory:")
        db.executemany("INSERT INTO comptes(id,nom,type,solde,solde_date,source) VALUES(?,?,?,?,?,'manuel')", [("b", "Voiture", "bien", 500000, (AUJ - timedelta(days=90)).isoformat()), ("e", "Livret A", "epargne", 1000, (AUJ - timedelta(days=90)).isoformat())])
        e = moteur.etat(db, aujourdhui=AUJ)
        self.assertEqual((e["patrimoine"]["total"], e["patrimoine"]["bien"]), (501000, 500000))
        self.assertEqual([a["titre"] for a in e["alertes"]], ["Livret A : solde à actualiser"])  # un bien se réévalue une fois par an

    def test_annee(self):
        db = base.ouvrir(":memory:")
        db.execute("INSERT INTO comptes(id,nom,type,solde) VALUES('c','C','courant',0)")
        db.executemany("INSERT INTO operations(compte,date,libelle,montant,categorie) VALUES('c',?,?,?,?)", [
            ("2025-01-02", "LIDL", -1000, "Courses"), ("2025-12-28", "LIDL", -9000, "Courses"), ("2025-03-01", "SALAIRE", 50000, "Revenus"),
            ("2026-02-01", "LIDL", -3000, "Courses"), ("2026-03-01", "LIDL", 500, "Courses"), ("2026-03-02", "SALAIRE", 60000, "Revenus"),
            ("2026-04-01", "VIR LIVRET", -7000, "Épargne"), ("2026-12-30", "LIDL", -400, "Courses")])
        a = moteur.annee(db, None, AUJ)
        self.assertEqual((a["an"], a["revenus"], a["depenses"], a["avant"]), (2026, 60000, 2500, {"revenus": 50000, "depenses": 1000}))  # même période
        self.assertEqual((a["categories"][0]["avant"], len(a["mois"]), a["mois"][2]), (1000, 12, ["2026-03", 60000, -500]))
        a = moteur.annee(db, 2025, AUJ)
        self.assertEqual((a["depenses"], a["avant"]), (10000, None))
        self.assertEqual(moteur.annee(base.ouvrir(":memory:")), {"annees": []})

    def test_plan(self):
        import plan
        c = lambda i, nom, type_, solde, **d: {"id": i, "nom": nom, "titre": nom, "type": type_, "solde": solde, "details": d or None}
        ess, trier = {"depenses": 100000, "revenus": 130000, "mois": 6}, {"part": 0}
        faire = lambda comptes, solde=0, r={}, ess=ess: plan.etablir(comptes, ess, trier, [], solde, r, AUJ)
        ok = lambda p: {e["cle"]: e["ok"] for e in p["etapes"]}
        p = faire([c("a", "Livret A", "epargne", 50000)])
        self.assertEqual(ok(p), {"equilibre": True, "avance": False, "dettes": True, "matelas": False, "livrets": True, "pea": False, "investir": False})
        # Le LEP se remplit d'abord, sans dépasser son plafond, depuis le compte courant puis le livret le moins payé.
        p = faire([c("a", "Livret A", "epargne", 500000), c("l", "LEP", "epargne", 900000), c("x", "Livret Plus", "epargne", 10000)], solde=190000)
        l = next(e for e in p["etapes"] if e["cle"] == "livrets")
        self.assertEqual([(m["de"], m["vers"], m["montant"]) for m in l["moves"]], [("Compte courant", "LEP", 40000), ("Livret A", "LEP", 60000)])
        self.assertEqual((l["gain"], l["inconnus"], l["date"]), (1000 + 480, ["Livret Plus"], "2027-01-01"))
        self.assertEqual(plan.quinzaine(date(2026, 12, 3)), date(2026, 12, 16))
        # Un prêt cher passe avant le matelas, un prêt à 0,79 % non ; un taux inconnu est signalé.
        self.assertFalse(ok(faire([c("p", "Conso", "pret", -100000, taux=7)]))["dettes"])
        self.assertTrue(ok(faire([c("p", "Étudiant", "pret", -100000, taux=.79)]))["dettes"])
        self.assertFalse(ok(faire([c("p", "Autre", "pret", -100000)]))["dettes"])
        p = faire([c("a", "Livret A", "epargne", 700000), c("p", "PEA Dupont", "placement", 100)], r={"mois": 6})
        self.assertTrue(all(ok(p).values()))
        self.assertEqual(p["etapes"][-1]["surplus"], 100000)
        self.assertIsNone(faire([], ess=None))
        # Taux saisi : un livret ordinaire est compté net d'impôt et peut se vider vers un meilleur ; l'argent réservé ne bouge pas.
        cs = [c("a", "Livret A", "epargne", 500000), c("x", "Livret Plus", "epargne", 100000)]
        l = lambda **r: next(e for e in faire(cs, solde=400000, r=r)["etapes"] if e["cle"] == "livrets")
        self.assertEqual([m["de"] for m in l(taux={"x": .5}, garde=400000)["moves"]], ["Livret Plus"])
        self.assertEqual(l(taux={"x": .5}, garde=400000)["inconnus"], [])
        self.assertEqual(l(taux={"x": 3}, garde=400000)["moves"], [])
        self.assertEqual(l(garde=100000)["moves"][0]["montant"], 300000)
        self.assertTrue(plan.etablir(cs, ess, trier, [], 0, {}, date(2027, 2, 1))["perime"])
        with self.assertRaises(ValueError):
            serveur.regler_plan(demo.creer(), {"taux": {"x": 80}})
        db = demo.creer()
        serveur.regler_plan(db, {"mois": 99, "effort": 5000})
        self.assertEqual(json.loads(base.lire_reglage(db, "plan")), {"mois": 12, "effort": 5000})

    def test_recherche_et_tri(self):
        import demo
        db = demo.creer()
        r = moteur.chercher(db, "steam 26,88") ; tout = moteur.chercher(db, limite=50)
        self.assertTrue(all("STEAM" in o["libelle"] for o in r["operations"]))
        self.assertGreater(tout["n"], len(tout["operations"]))
        import datetime
        m = datetime.date.today().isoformat()[:7]
        deux, un, autre = (moteur.chercher(db, cat=c, periode=m) for c in ("Courses|Restaurants", "Courses", "Restaurants"))
        self.assertEqual((deux["n"], deux["sort"]), (un["n"] + autre["n"], un["sort"] + autre["sort"]))
        self.assertTrue(all(o["date"][:7] == m for o in deux["operations"]))
        self.assertEqual(un["mois"][-1], [m, un["entre"] - un["sort"]])
        self.assertEqual(un["mois"], moteur.chercher(db, cat="Courses", periode="3")["mois"])
        c = next((c["total"] for c in moteur.etat(db)["depenses"] if c["nom"] == "Courses"), 0)
        self.assertEqual(c, -un["mois"][-1][1])
        parts = [moteur.chercher(db, sens=x) for x in ("sort", "entre", "interne")]
        self.assertEqual(sum(p["n"] for p in parts), tout["n"])
        self.assertEqual(parts[0]["entre"], 0)
        t = moteur.etat(db)["trier"]
        self.assertEqual([m["total"] for m in t["marchands"]], sorted((m["total"] for m in t["marchands"]), reverse=True))
        self.assertEqual(t["n"], 3)
        import serveur
        avant = serveur.classer(db, {"cle": t["marchands"][0]["cle"], "categorie": "Achats"})["avant"]
        self.assertEqual((avant, moteur.etat(db)["trier"]["n"]), ("", 2))
        serveur.classer(db, {"cle": t["marchands"][0]["cle"], "categorie": avant})
        self.assertEqual(moteur.etat(db)["trier"]["n"], 3)


if __name__ == "__main__":
    unittest.main(warnings="ignore")
