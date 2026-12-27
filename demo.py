"""Données fictives, recréées à chaque démarrage et gardées en mémoire."""
import json
import random
from datetime import date, timedelta

import analyse
import base


def creer(aujourdhui=None):
    auj = aujourdhui or date.today()
    h = random.Random(7)
    db = base.ouvrir(":memory:")
    db.executemany("INSERT INTO comptes(id,nom,banque,type,solde,solde_date,source,maj) VALUES(?,?,?,?,?,?,'demo',?)", [
        ("c1", "Compte courant", "Banque A (exemple)", "courant", 78640, auj.isoformat(), auj.isoformat()),
        ("c2", "Compte joint", "Banque B (exemple)", "courant", 14210, auj.isoformat(), auj.isoformat()),
        ("c3", "Livret", "Banque A (exemple)", "epargne", 320000, auj.isoformat(), auj.isoformat()),
        ("c4", "Prêt étudiant", "Banque A (exemple)", "pret", -845000, auj.isoformat(), auj.isoformat())])
    db.execute("UPDATE comptes SET part=50 WHERE id='c2'")
    db.execute("UPDATE comptes SET details=? WHERE id='c4'", (json.dumps({"initial": 1200000, "mensualite": 14250, "taux": 1.1,
               "prochaine": (auj + timedelta(days=21)).isoformat(), "fin": (auj + timedelta(days=1830)).isoformat()}),))
    # Un compte en dollars et des titres : la conversion et la répartition se voient aussi dans l'exemple.
    db.executemany("INSERT INTO comptes(id,nom,banque,type,solde,solde_date,source,maj,devise) VALUES(?,?,?,?,?,?,'demo',?,?)", [
        ("c5", "Livret A", "Banque A (exemple)", "epargne", 640000, auj.isoformat(), auj.isoformat(), "EUR"),
        ("c6", "PEA", "Banque B (exemple)", "placement", 985000, auj.isoformat(), auj.isoformat(), "EUR"),
        ("c7", "Compte voyage", "Banque C (exemple)", "courant", 21000, auj.isoformat(), auj.isoformat(), "USD")])
    db.executemany("INSERT INTO changes VALUES('USD',?,?)", [((auj - timedelta(days=n)).isoformat(), f"{1.12 + (n * 7 % 23) / 1000:.4f}") for n in range(300)])
    db.executemany("INSERT INTO operations(compte,date,libelle,montant) VALUES('c7',?,?,?)", [
        ((auj - timedelta(days=j)).isoformat(), t, m) for j, t, m in ((1, "CARTE COFFEE SHOP NEW YORK RESTAURANT", -1450), (8, "CARTE AMAZON.COM", -3999))])
    # Dates relatives à aujourd'hui, pour que l'exemple soit toujours parlant.
    fixes = [(9, "VIR RECU SALAIRE ENTREPRISE EXEMPLE", 178000, "c1"),
             (-5, "VIR SEPA LOYER AGENCE EXEMPLE", -56000, "c1"),
             (-9, "ECHEANCE PRET ETUDIANT", -14250, "c1"),
             (3, "PRLV SEPA EDF CLIENTS", -4890, "c1"),
             (4, "PRLV SEPA FREE MOBILE", -1599, "c1"),
             (6, "PRLV SEPA MUTUELLE EXEMPLE", -2840, "c1"),
             (-12, "CARTE X1234 NETFLIX.COM", -1499, "c2"),
             (5, "CARTE X1234 SPOTIFY", -1214, "c2"),
             (-3, "PRLV BASIC FIT", -2499, "c2")]
    lignes = []
    for ecart, nom, montant, compte in fixes:
        for n in range(0, 9):
            d = auj + timedelta(days=ecart - round(30.44 * n))
            if d <= auj:
                m = montant
                if "NETFLIX" in nom and n > 0:
                    m = -1349
                lignes.append((compte, d.isoformat(), nom, m))
    variables = [("CARTE X1234 LECLERC", 2500, 7200, .22), ("CARTE X1234 LIDL", 900, 3400, .2),
                 ("CARTE X1234 BOULANGERIE DU COIN", 180, 920, .3), ("CARTE X1234 BURGER KING", 890, 1890, .08),
                 ("CARTE X1234 UBER EATS", 1500, 3200, .06), ("CARTE X1234 SNCF CONNECT", 1200, 5400, .05),
                 ("CARTE X1234 STEAM PURCHASE", 499, 2999, .04), ("CARTE X1234 AMAZON EU", 900, 4500, .06),
                 ("CARTE X1234 PHARMACIE CENTRALE", 500, 2200, .03), ("RETRAIT DAB", 2000, 4000, .03)]
    for n in range(0, 250):
        d = (auj - timedelta(days=n)).isoformat()
        for nom, mini, maxi, chance in variables:
            if h.random() < chance:
                lignes.append((h.choice(["c1", "c1", "c2"]), d, nom, -h.randint(mini, maxi)))
    lignes.append(("c1", (auj - timedelta(days=6)).isoformat(), "CARTE X1234 LDLC COMPOSANTS", -18990))
    lignes += [("c1", (auj - timedelta(days=j)).isoformat(), t, m) for j, t, m in (  # pour essayer le tri
        (38, "CARTE X1234 ATELIER ZOLIA", -6450), (71, "CARTE X1234 ATELIER ZOLIA", -3890), (52, "VIR SEPA CAMILLE EXEMPLE", -8000), (24, "CARTE X1234 KORVA", -2790))]
    lignes += [("c2", (auj - timedelta(days=20 + 30 * n)).isoformat(), "FRAIS INACTIVITE CB", -300) for n in range(5)] + [("c1", (auj - timedelta(days=100)).isoformat(), "COTISATION CARTE VISA", -2400)]
    for n in range(0, 8):
        d = (auj - timedelta(days=17 + round(30.44 * n))).isoformat()
        lignes += [("c1", d, "VIR VERS COMPTE JOINT", -20000), ("c2", d, "VIR RECU COMPTE COURANT", 20000),
                   ("c1", d, "VIR VERS LIVRET", -10000), ("c3", d, "VIR RECU COMPTE COURANT", 10000)]
    db.executemany("INSERT INTO operations(compte,date,libelle,montant) VALUES(?,?,?,?)", lignes)
    for n in range(0, 8):  # l'autre moitié du compte joint, versée par l'autre personne
        db.execute("INSERT INTO operations(compte,date,libelle,montant,categorie) VALUES('c2',?,'VIR RECU ALEX EXEMPLE',20000,'Virement interne')", ((auj - timedelta(days=16 + round(30.44 * n))).isoformat(),))
    dentiste = db.execute("INSERT INTO operations(compte,date,libelle,montant,note) VALUES('c1',?,'CARTE X1234 DENTAIRE EXEMPLE',-12000,'Détartrage et soin')", ((auj - timedelta(days=12)).isoformat(),)).lastrowid
    db.execute("INSERT INTO operations(compte,date,libelle,montant,rembourse) VALUES('c1',?,'VIR RECU ASSURANCE EXEMPLE',8400,?)", ((auj - timedelta(days=2)).isoformat(), dentiste))
    db.execute("UPDATE operations SET note='#weekend à Lille' WHERE (libelle LIKE '%SNCF%' OR libelle LIKE '%BURGER%') AND date>?", ((auj - timedelta(days=40)).isoformat(),))
    db.executemany("INSERT INTO suivis VALUES(?,?,?,?)", [("MC.PA", "LVMH", 350, None), ("AIR.PA", "Airbus", None, None), ("ASML.AS", "ASML", None, None), ("AAPL", "Apple", None, None)])
    db.executemany("INSERT INTO positions(symbole,nom,quantite,pru) VALUES(?,?,?,?)", [
        ("CW8.PA", "Amundi MSCI World", 4, 520), ("AI.PA", "Air Liquide", 6, 158), ("TTE.PA", "TotalEnergies", 12, 61)])
    db.executemany("INSERT INTO budgets VALUES(?,?)", [("Courses", 28000), ("Restaurants", 9000), ("Jeux et loisirs", 4000)])
    db.executemany("INSERT INTO objectifs(nom,cible,deja,echeance) VALUES(?,?,?,?)", [
        ("Voyage au Japon", 250000, 90000, (auj + timedelta(days=300)).isoformat()), ("Matelas de sécurité", 400000, 320000, (auj + timedelta(days=200)).isoformat())])
    final, pea = {t: sum(c["solde"] for c in analyse.lire_comptes(db, auj) if c["type"] == t) for t in ("courant", "epargne", "placement", "pret")}, 0
    for n in range(0, 400):  # à rebours : l'épargne et le prêt avancent chaque mois, les titres bougent chaque jour
        mois = n // 30
        jour = {"courant": final["courant"] + (n % 30) * 2600 if n else final["courant"], "epargne": final["epargne"] - 24000 * mois,
                "placement": final["placement"] - 9000 * mois - pea, "pret": final["pret"] - 14250 * mois}
        pea += h.randint(-7000, 8200)
        base.noter_patrimoine(db, (auj - timedelta(days=n)).isoformat(), {"total": sum(jour.values()), **jour})
    db.commit()
    return db
