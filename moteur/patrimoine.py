"""Ce que tu as : comptes, soldes en euros, historique du patrimoine et objectifs."""
import json
import re
from collections import defaultdict
from datetime import date

from argent import part as ma_part
from moteur.classement import beau, simplifier

BANQUES = [(re.compile(m, re.I), n) for m, n in [("bourso", "BoursoBank"), ("fortuneo", "Fortuneo"), ("soci.t. g.n.rale", "Société Générale")]]


def habiller(c):
    """Nom et banque à afficher ; « nom » reste celui de la banque ou celui saisi par l'utilisateur."""
    c["maison"] = next((n for m, n in BANQUES if m.search(c["banque"] or "")), c["banque"] or "")
    nom = c["nom"]
    brut = c["source"] == "sync" and re.match(r"CAV\b|M\.? |MR |MME |COMPTE BANCAIRE", nom, re.I)
    fin = re.search(r"(\d{4})$", nom)
    c["titre"] = "Compte courant" if brut else "LEP" if re.search(r"EPARGNE POPULAIRE", simplifier(nom)) else beau(nom) if nom == nom.upper() and len(nom) > 4 else nom
    c["fin"] = fin[1] if brut and fin else ""
    return c


def noms_courts(comptes):
    return {c["id"]: c["maison"] if c["titre"] == "Compte courant" and c["maison"] else c["titre"] for c in comptes}


def comptes_affiches(lignes, changes, auj):
    """Les comptes prêts à afficher, en euros. « solde » est ta part ; « entier » n'existe que pour un compte partagé.

    « origine » : le solde dans la devise du compte. Sans taux de change, « solde » est inconnu plutôt que faux."""
    res, auj = [], auj.isoformat()
    for r in lignes:
        c = habiller(r | {"details": json.loads(r["details"] or "null")})
        if c["devise"] != "EUR":
            c["origine"] = c["solde"]
            c["solde"] = changes.en_euros(c["solde"], c["devise"], auj)
        if c["part"] != 100:
            c["entier"], c["solde"] = c["solde"], ma_part(c["solde"], c["part"])
            if c["details"]:
                c["details"] |= {k: ma_part(c["details"][k], c["part"]) for k in ("initial", "mensualite") if c["details"].get(k)}
        res.append(c)
    return res


def par_type(comptes):
    """{"total": …, type: …} : le patrimoine, en tout et par type d'avoir."""
    t = defaultdict(int)
    for c in comptes:
        t[c["type"]] += c["solde"] or 0
    return {"total": sum(t.values()), **t}


def historique_types(lignes):
    """{type: [[jour, total]…]}, pour la courbe par type d'avoir. Un type absent un jour donné vaut 0 ce jour-là."""
    jours, t = [], defaultdict(dict)
    for j, g, v in lignes:
        if not jours or jours[-1] != j:
            jours.append(j)
        t[g][j] = v
    return {"jours": jours, "types": {g: [x.get(j, 0) for j in jours] for g, x in t.items()}}


def noter(db, jour, patrimoine):
    """Le patrimoine du jour, en tout et par type, pour les courbes. N'écrit que ce qui a changé. Renvoie vrai si c'est le cas."""
    types = {k: v for k, v in patrimoine.items() if k != "total"}
    with db.lecture() as l:
        connu = dict(l.execute("SELECT type, total FROM historique_types WHERE jour=?", (jour,)).fetchall())
        total = l.execute("SELECT total FROM historique WHERE jour=?", (jour,)).fetchone()
    if connu == types and total and total[0] == patrimoine["total"]:
        return False
    with db.ecriture():
        db.execute("INSERT OR REPLACE INTO historique VALUES(?,?)", (jour, patrimoine["total"]))
        db.execute("DELETE FROM historique_types WHERE jour=?", (jour,))
        db.executemany("INSERT INTO historique_types VALUES(?,?,?)", [(jour, k, v) for k, v in types.items()])
    return True


def objectifs(lignes, auj):
    res = []
    for r in lignes:
        reste, mois = max(0, r["cible"] - r["deja"]), max(1, round((date.fromisoformat(r["echeance"]) - auj).days / 30.44))
        res.append(r | {"reste": reste, "mois": mois, "par_mois": round(reste / mois)})
    return res
