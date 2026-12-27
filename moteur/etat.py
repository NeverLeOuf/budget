"""L'état complet de l'app : le mois affiché, le reste à vivre, les alertes et les conseils."""
import calendar
import statistics
from bisect import bisect_left
from collections import defaultdict
from datetime import date, timedelta

from moteur import patrimoine
from moteur.classement import CATEGORIES, GROUPES, HORS_DEPENSES, nom_lisible
from moteur.dates import ajouter_mois
from moteur.previsions import previsions, recentes, regulieres
from moteur.statistiques import a_trier, doubles, essentiel, frais_banque

TAUX_LIVRET_A = .017  # net, depuis le 1er août 2026 ; plan.py s'en sert aussi, révision possible le 1er février 2027


def conseils(comptes, ess, trier, reg, solde):
    """Prochaines étapes utiles, dans l'ordre. Chacune dit d'où vient le chiffre."""
    res = []
    if trier["part"] > 0.15:
        res.append({"type": "trier", "part": trier["part"], "n": trier["n"]})
    fiable = ess and trier["part"] < 0.4  # sinon les moyennes mélangent dépenses et virements
    if fiable and ess["depenses"] > 0:
        epargne = sum(c["solde"] or 0 for c in comptes if c["type"] == "epargne")
        mois = epargne / ess["depenses"]
        if mois < 3:
            res.append({"type": "matelas", "mois": mois, "manque": 3 * ess["depenses"] - epargne})
        dort = solde - round(1.5 * ess["depenses"])
        if dort > 30000:
            res.append({"type": "dort", "montant": dort, "gain": round(dort * TAUX_LIVRET_A), "taux": TAUX_LIVRET_A})
    abos = -sum(r["montant"] / r["pas"] for r in reg if r["montant"] < 0 and r["cat"] == "Abonnements")
    if abos > 2000:
        res.append({"type": "abos", "an": round(abos * 12), "n": sum(r["cat"] == "Abonnements" and r["montant"] < 0 for r in reg)})
    return res


def _mediane_sans(l, v):
    """La médiane d'une liste triée, sans l'une de ses valeurs v."""
    i, n = bisect_left(l, v), len(l) - 1
    x = lambda k: l[k + (k >= i)]
    return x(n // 2) if n % 2 else (x(n // 2 - 1) + x(n // 2)) / 2


def socle(v, auj):
    """Tout ce qui ne dépend pas du mois affiché : gardé en mémoire, pour que changer de mois soit immédiat."""
    comptes, mois = v.comptes(auj), v.mois
    reg = regulieres(v.groupes.values(), auj)
    courants = {c["id"] for c in comptes if c["type"] == "courant" and c["solde"] is not None}
    solde = sum(c["solde"] for c in comptes if c["id"] in courants)

    # Horizon : la prochaine rentrée régulière, sinon la fin du mois.
    fin_mois = date(auj.year, auj.month, calendar.monthrange(auj.year, auj.month)[1])
    rentrees = [r for r in reg if r["montant"] > 0 and r["pas"] == 1 and r["compte"] in courants
                and r["prochain"] > auj.isoformat()]
    principale = max(rentrees, key=lambda r: r["montant"], default=None)
    horizon = date.fromisoformat(principale["prochain"]) if principale else fin_mois
    a_venir = [r for r in reg if r["montant"] < 0 and r["compte"] in courants
               and r["prochain"] <= horizon.isoformat()]
    charges = -sum(r["montant"] for r in a_venir)
    jours = max(1, (horizon - auj).days)

    # Rythme des dépenses non régulières sur 60 jours ; la médiane des semaines
    # évite qu'un gros achat isolé fausse la prévision.
    ids_reg = {i for r in reg for i in r["ids"]}
    semaines = [0] * 8
    for o in recentes(mois, auj - timedelta(days=55)):
        age = (auj - o["jour"]).days
        if (0 <= age < 56 and o["compte"] in courants and o["montant"] < 0
                and o["id"] not in ids_reg and o["cat"] not in HORS_DEPENSES):
            semaines[age // 7] -= o["montant"]
    rythme = statistics.median(semaines) / 7

    # Courbe : passé reconstruit depuis le solde actuel, futur estimé.
    mouvements = defaultdict(int)
    for o in recentes(mois, auj - timedelta(days=30)):
        if o["compte"] in courants:
            mouvements[o["jour"]] += o["montant"]
    passe, s, j = [], solde, auj
    debut = max(auj - timedelta(days=30), v.premier or auj)
    s -= sum(m for d, m in mouvements.items() if d > auj)
    while j >= debut:
        passe.append([j.isoformat(), s])
        s -= mouvements[j]
        j -= timedelta(days=1)
    passe.reverse()
    futur, s = [], float(solde)
    prevus = defaultdict(int)
    for r in a_venir:
        prevus[r["prochain"]] += r["montant"]
    s += prevus[auj.isoformat()]
    futur.append([auj.isoformat(), solde])
    # La veille de la rentrée est le point bas : on n'inclut pas l'argent à venir.
    for n in range(1, jours + 1):
        d = (auj + timedelta(days=n)).isoformat()
        s += prevus[d] - rythme
        futur.append([d, round(s)])

    # Alertes
    alertes = []
    creux = min(futur, key=lambda p: p[1])
    if courants and creux[1] < 0:
        negatif = next(p for p in futur if p[1] < 0)
        alertes.append({"niveau": "grave", "titre": "Risque de découvert", "date": negatif[0],
                        "montant": creux[1], "type": "decouvert"})
    for r in reg:
        if r["montant"] < 0 and r["cat"] != "Prêt" and -r["montant"] > -r["avant"] * 1.03 + 20 and (r["pas"] == 1 or (auj - date.fromisoformat(r["dernier"])).days <= 45):
            alertes.append({"niveau": "attention", "titre": f"{r['nom']} a augmenté", "type": "hausse",
                            "avant": -r["avant"], "montant": -r["montant"]})
    for o in recentes(mois, auj - timedelta(days=21)):
        if o["montant"] < -5000 and o["id"] not in ids_reg and o["cat"] not in HORS_DEPENSES:
            autres = v.sorties[o["cat"]]  # elle comprise
            if len(autres) > 5 and -o["montant"] > 3 * _mediane_sans(autres, -o["montant"]):
                alertes.append({"niveau": "info", "titre": "Dépense inhabituelle", "type": "inhabituel",
                                "nom": nom_lisible(o["libelle"], o["montant"]), "montant": -o["montant"], "date": o["date"]})
    for o in doubles(recentes(mois, auj - timedelta(days=16)), ids_reg, auj):
        alertes.append({"niveau": "info", "titre": "Payé deux fois ?", "type": "double", "nom": nom_lisible(o["libelle"], o["montant"]), "montant": -o["montant"], "date": o["date"]})
    for c in comptes:
        if c["source"] in ("manuel", "web") and c["solde_date"] and (auj - date.fromisoformat(c["solde_date"])).days > (365 if c["type"] == "bien" else 35):
            alertes.append({"niveau": "info", "titre": f"{c['titre']} : solde à actualiser", "type": "ancien",
                            "date": c["solde_date"]})
    finies = {r["id"] for r in v.sessions if r["fin"][:10] <= auj.isoformat()}  # déjà signalées plus bas
    for c in comptes:
        if c["source"] == "sync" and c["maj"] and c["session"] not in finies and (auj - date.fromisoformat(c["maj"][:10])).days > 3:
            alertes.append({"niveau": "attention", "titre": f"{patrimoine.noms_courts([c])[c['id']]} ne se met plus à jour", "type": "panne", "banque": c["banque"], "date": c["maj"][:10]})
    for c in comptes:
        if c["devise"] != "EUR" and c["origine"] is not None and c["solde"] is None:
            alertes.append({"niveau": "attention", "titre": f"{c['titre']} : taux de change manquant", "type": "change", "devise": c["devise"], "date": auj.isoformat()})
    for ses in v.sessions:
        reste = (date.fromisoformat(ses["fin"][:10]) - auj).days
        if reste <= 14:
            alertes.append({"niveau": "attention", "titre": f"{ses['banque']} : accès à renouveler",
                            "type": "session", "banque": ses["banque"], "date": ses["fin"][:10]})

    noms = patrimoine.noms_courts(comptes)
    ess, trier = essentiel(mois, auj), a_trier(recentes(mois, ajouter_mois(auj, -12)), ajouter_mois(auj, -12))
    frais = frais_banque(recentes(mois, auj - timedelta(days=364)), noms, auj)
    return {
        "aujourdhui": auj.isoformat(), "comptes": comptes, "categories": CATEGORIES,
        "patrimoine": patrimoine.par_type(comptes),
        "vie": {"possible": bool(courants), "solde": solde, "charges": charges, "reste": solde - charges,
                "jours": jours, "par_jour": round((solde - charges) / jours), "horizon": horizon.isoformat(),
                "rentree": principale["nom"] if principale else None, "rythme": round(rythme),
                "a_venir": [{k: r[k] for k in ("nom", "montant", "prochain", "cat")} for r in a_venir]},
        "courbe": {"passe": passe, "futur": futur} if courants else None,
        "previsions": previsions(solde, mois, v.groupes, reg, courants, auj) if courants else None, "frais_banque": frais,
        "regulieres": [{k: v for k, v in r.items() if k != "ids"} for r in reg],
        "alertes": alertes,
        "budgets": v.budgets,
        "objectifs": patrimoine.objectifs(v.objectifs, auj),
        "historique": v.historique,
        "historique_types": v.historique_types,
        "essentiel": ess, "trier": trier, "conseils": ([{"type": "frais", "an": frais["total"]}] if frais["total"] >= 1000 else []) + conseils(comptes, ess, trier, reg, solde), "groupes": GROUPES}
