"""Analyses des titres et valeur du portefeuille, à partir des cours fournis par `sources/marches`."""
import math
import statistics
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import argent
from sources.contrat import Erreur
from sources.marches import cours, verifier

MARCHES = [("^FCHI", "CAC 40"), ("^STOXX50E", "Euro Stoxx 50"), ("^GSPC", "S&P 500"), ("^IXIC", "Nasdaq"),
           ("EURUSD=X", "Euro / dollar"), ("GC=F", "Or"), ("BZ=F", "Pétrole Brent"), ("BTC-EUR", "Bitcoin")]
chercher, graphe, fondamentaux = cours.chercher, cours.graphe, cours.fondamentaux


def cote(symbole):
    g = graphe(symbole, "1mo", "1d", 300)
    veille = g["pts"][-2][1] if len(g["pts"]) > 1 else g["prix"]
    jour = g["jour"] if g["jour"] is not None else (g["prix"] / veille - 1) * 100
    return {k: g[k] for k in ("symbole", "nom", "court", "genre", "devise", "prix", "heure")} | {
        "jour": jour, "mini": [p[1] for p in g["pts"]], "ancien": g.get("ancien")}


def cotes(symboles):
    def un(s):
        try:
            return cote(s)
        except Erreur as e:
            return {"symbole": s, "erreur": str(e)}
    with ThreadPoolExecutor(4) as ex:
        return list(ex.map(un, list(dict.fromkeys(symboles))[:40]))


def change(devise):
    """(taux vers l'euro, date de réception s'il vient de la réserve faute de réponse)."""
    if devise in (None, "EUR"):
        return 1.0, None
    g = graphe(f"{devise}EUR=X", "5d", "1d", 3600)
    return g["prix"], g.get("ancien")


def en_euros(devise):
    return change(devise)[0]


# ---------- Analyse ----------

def _pct(v, signe=True):
    return f"{v * 100:{'+' if signe else ''}.1f} %".replace(".", ",").replace("-", "−")


def _nb(v, d=1):
    return f"{v:.{d}f}".replace(".", ",").replace("-", "−")


def indicateurs(pts):
    """Mesures calculées sur les cours de clôture quotidiens."""
    c, n = [p[1] for p in pts], len(pts)
    a = [p[2] for p in pts]
    fin = datetime.fromtimestamp(pts[-1][0], timezone.utc)

    def depuis(jours):
        t = (fin - timedelta(days=jours)).timestamp()
        i = next((i for i, p in enumerate(pts) if p[0] >= t), 0)
        return i if pts[0][0] <= t + 7 * 86400 else None
    perf = {k: (a[-1] / a[i] - 1 if (i := depuis(j)) is not None and i < n - 1 else None)
            for k, j in (("1 mois", 30), ("6 mois", 182), ("1 an", 365), ("3 ans", 1096), ("5 ans", 1826), ("10 ans", 3640))}
    rend = [y / x - 1 for x, y in zip(c, c[1:])]
    an = c[-252:]
    gains = [max(r, 0) for r in rend[-14:]]
    pertes = [max(-r, 0) for r in rend[-14:]]
    haut, creux, pire = 0, 0, None
    for p in pts[-1260:]:
        if p[1] > haut:
            haut = p[1]
        if haut and p[1] / haut - 1 < creux:
            creux, pire = p[1] / haut - 1, p[0]
    deb = depuis(365)
    return {"perf": perf, "an": c[-1] / c[deb] - 1 if deb is not None else None, "mm50": statistics.fmean(c[-50:]) if n >= 50 else None, "mm200": statistics.fmean(c[-200:]) if n >= 200 else None,
            "volatilite": statistics.stdev(rend[-252:]) * math.sqrt(252) if len(rend) > 60 else None,
            "rsi": (100 - 100 / (1 + sum(gains) / sum(pertes)) if sum(pertes) else 100.0) if len(rend) >= 14 else None,
            "haut": max(an), "bas": min(an), "chute": creux, "chute_date": pire}


def beta(pts, indice):
    jour = lambda t: t // 86400
    m = {jour(p[0]): p[1] for p in indice}
    communs = [(p[1], m[jour(p[0])]) for p in pts[-520:] if jour(p[0]) in m]
    if len(communs) < 120:
        return None
    x = [b[1] / a[1] - 1 for a, b in zip(communs, communs[1:])]
    y = [b[0] / a[0] - 1 for a, b in zip(communs, communs[1:])]
    return statistics.covariance(x, y) / statistics.variance(x)


def journees(pts, indice, b):
    """Les journées les plus agitées de l'année, avec la part expliquée par le marché."""
    jour = lambda t: t // 86400
    m = {jour(q[0]): q[1] / p[1] - 1 for p, q in zip(indice, indice[1:])}
    rend = [(q[0], q[1] / p[1] - 1) for p, q in zip(pts[-253:], pts[-252:])]
    if len(rend) < 60:
        return []
    seuil = 1.8 * statistics.stdev(r for _, r in rend)
    res = []
    for t, r in sorted((x for x in rend if abs(x[1]) >= seuil), key=lambda x: -abs(x[1]))[:8]:
        marche = m.get(jour(t))
        attendu = (b or 1) * marche if marche is not None else None
        res.append({"t": t, "var": r, "marche": marche,
                    "cause": None if attendu is None else "marche" if attendu * r > 0 and abs(attendu) >= abs(r) * 0.6 else "propre"})
    return sorted(res, key=lambda x: -x["t"])


def ratios(prix, devise, f):
    """Ratios calculés ici, à partir des derniers comptes publiés."""
    der = lambda k: f[k][-1][1] if f.get(k) else None
    monnaie = next((v[-1][2] for k, v in f.items() if k.startswith("annual") and v[-1][2]), None)
    parts, benef = der("quarterlyOrdinarySharesNumber") or der("annualOrdinarySharesNumber"), der("trailingNetIncome") or der("annualNetIncome")
    ca, ebit, fcf = f.get("annualOperatingRevenue") or [], der("annualOperatingIncome"), der("annualFreeCashFlow")
    dette, treso, fonds = der("annualTotalDebt"), der("annualCashAndCashEquivalents"), der("annualStockholdersEquity")
    r = {"exercice": ca[-1][0] if ca else None, "devise": monnaie}
    if parts and monnaie:
        change = 1.0 if monnaie == devise else en_euros(devise) / en_euros(monnaie)
        r["capitalisation"] = capi = prix * parts * change
        if benef:
            r["per"] = capi / benef if benef > 0 else None
            r["perte"] = benef <= 0
        if fcf:
            r["fcf"] = fcf / capi
    if len(ca) >= 2 and ca[-2][1]:
        r["croissance"] = ca[-1][1] / ca[-2][1] - 1
    if ca and ca[-1][1]:
        r["marge"] = ebit / ca[-1][1] if ebit is not None else None
    if dette is not None and ebit and ebit > 0:
        r["dette"] = (dette - (treso or 0)) / ebit
    if fonds and fonds > 0 and benef:
        r["roe"] = benef / fonds
    div = der("annualCashDividendsPaid")
    if div and der("annualNetIncome") and der("annualNetIncome") > 0:
        r["distribution"] = -div / der("annualNetIncome")
    r["historique"] = {k: [[x[0][:4], x[1]] for x in f.get(n) or []] for k, n in
                       (("ca", "annualOperatingRevenue"), ("benefice", "annualNetIncome"))}
    return r


def arguments(g, i, r, rendement, perf_indice, nom_indice, b):
    """Règles symétriques : le même critère peut donner un argument pour OU contre. Aucune note, aucune prédiction."""
    pour, contre = [], []

    def dire(cond_pour, cond_contre, theme, titre_pour, titre_contre, detail):
        if cond_pour:
            pour.append({"theme": theme, "titre": titre_pour, "detail": detail})
        elif cond_contre:
            contre.append({"theme": theme, "titre": titre_contre, "detail": detail})
    prix, p1 = g["prix"], i.get("an")
    if i["mm200"]:
        e = prix / i["mm200"] - 1
        dire(e > 0.03, e < -0.03, "Tendance", "Tendance de fond haussière", "Tendance de fond baissière",
             f"Le cours est à {_pct(e)} de sa moyenne des 200 derniers jours. Une tendance peut se retourner sans prévenir.")
    if p1 is not None and perf_indice is not None:
        e = p1 - perf_indice
        dire(e > 0.05, e < -0.05, "Tendance", f"Fait mieux que le {nom_indice}", f"Fait moins bien que le {nom_indice}",
             f"Sur un an : {_pct(p1)}, contre {_pct(perf_indice)} pour l'indice, hors dividendes des deux côtés.")
    if i["rsi"] is not None:
        dire(i["rsi"] < 30, i["rsi"] > 70, "Tendance", "Forte baisse récente, rebond possible", "Forte hausse récente, pause possible",
             f"L'indicateur RSI est à {_nb(i['rsi'], 0)} sur 100 (au-delà de 70 : hausse rapide ; sous 30 : baisse rapide). Signal de court terme, souvent trompeur.")
    if r.get("per"):
        dire(r["per"] < 14, r["per"] > 28, "Prix", "Prix modéré par rapport aux bénéfices", "Prix élevé par rapport aux bénéfices",
             f"Tu paies {_nb(r['per'])} fois les bénéfices annuels. Un prix bas peut aussi signaler des doutes, un prix haut de fortes attentes. À comparer au secteur.")
    if r.get("perte"):
        dire(False, True, "Rentabilité", "", "L'entreprise perd de l'argent", "Le dernier résultat net publié est négatif.")
    if r.get("fcf") is not None:
        dire(r["fcf"] > 0.05, r["fcf"] < 0.015, "Prix", "Génère beaucoup de trésorerie pour son prix", "Génère peu de trésorerie pour son prix",
             f"La trésorerie disponible représente {_pct(r['fcf'], False)} de la valeur en Bourse.")
    if r.get("croissance") is not None:
        dire(r["croissance"] > 0.05, r["croissance"] < 0, "Activité", "Chiffre d'affaires en croissance", "Chiffre d'affaires en baisse",
             f"{_pct(r['croissance'])} sur le dernier exercice publié ({r['exercice'][:4]}).")
    if r.get("marge") is not None:
        dire(r["marge"] > 0.15, r["marge"] < 0.05, "Rentabilité", "Activité très rentable", "Marges faibles",
             f"Il reste {_nb(r['marge'] * 100)} € de résultat opérationnel pour 100 € de ventes. Variable selon les secteurs.")
    if r.get("dette") is not None:
        dire(r["dette"] < 1, r["dette"] > 3.5, "Solidité", "Peu endettée", "Endettement important",
             "La trésorerie dépasse la dette." if r["dette"] < 0 else
             f"Il faudrait environ {_nb(r['dette'])} an(s) de résultat opérationnel pour rembourser la dette nette. Peu adapté aux banques et assurances.")
    if rendement and rendement > 0.005:
        dire(rendement > 0.025 and (r.get("distribution") or 0) < 0.8, (r.get("distribution") or 0) > 0.9, "Dividende",
             "Dividende notable et couvert", "Dividende difficile à maintenir",
             f"{_pct(rendement, False)} versés sur un an" + (f", soit {_pct(r['distribution'], False)} du bénéfice." if r.get("distribution") else ".")
             + " Un dividende n'est jamais garanti.")
    if i["volatilite"]:
        dire(i["volatilite"] < 0.18, i["volatilite"] > 0.35, "Risque", "Variations plutôt modérées", "Variations très fortes",
             f"Volatilité de {_pct(i['volatilite'], False)} par an" + (f". Quand l'indice bouge de 1 %, le titre bouge en moyenne de {_nb(b)} %." if b else "."))
    if i["chute"] < -0.4:
        contre.append({"theme": "Risque", "titre": "A déjà chuté lourdement",
                       "detail": f"Jusqu'à {_pct(i['chute'])} depuis un sommet, sur les 5 dernières années."})
    return pour, contre


def titre(symbole):
    s = verifier(symbole)
    ref = ("^FCHI", "CAC 40") if s.endswith(".PA") else ("^GSPC", "S&P 500")
    with ThreadPoolExecutor(3) as ex:
        a, b_, c = ex.submit(graphe, s), ex.submit(graphe, ref[0]), ex.submit(fondamentaux, s)
        g = a.result()
        try:
            ind = b_.result()
        except Erreur:
            ind = None
        try:
            f = c.result() if g["genre"] == "EQUITY" else {}
        except Erreur:
            f = {}
    if len(g["pts"]) < 2:
        raise Erreur("Pas assez d'historique pour ce titre.")
    i = indicateurs(g["pts"])
    marche = ind["pts"] if ind and g["genre"] in ("EQUITY", "ETF", "MUTUALFUND") else []
    b = beta(g["pts"], marche) if marche else None
    try:
        r = ratios(g["prix"], g["devise"], f) if f else {}
    except Erreur:
        r = {}
    limite = time.time() - 366 * 86400
    rendement = sum(d[1] for d in g["dividendes"] if d[0] > limite) / g["prix"]
    perf_ind = indicateurs(marche)["an"] if marche else None
    pour, contre = arguments(g, i, r, rendement, perf_ind, ref[1], b)
    return {k: g[k] for k in ("symbole", "nom", "court", "genre", "devise", "place", "prix", "heure")} | {
        "ancien": g.get("ancien"), "jour": g["jour"] if g["jour"] is not None else (g["pts"][-1][1] / g["pts"][-2][1] - 1) * 100,
        "pts": [[p[0], p[1]] for p in g["pts"]], "indicateurs": i, "ratios": r, "rendement": rendement, "beta": b,
        "indice": {"nom": ref[1], "pts": [[p[0], p[1]] for p in marche], "perf": perf_ind} if marche else None,
        "pour": pour, "contre": contre, "journees": journees(g["pts"], marche, b)}


def mensuel(symbole):
    """Dernier cours de chaque mois, dividendes réinvestis, pour les simulations."""
    g, mois = graphe(symbole), {}
    for p in g["pts"]:
        mois[datetime.fromtimestamp(p[0], timezone.utc).strftime("%Y-%m")] = p[2]
    return {"nom": g["nom"], "devise": g["devise"], "mois": sorted(mois.items())}


# ---------- Portefeuille ----------

def portefeuille(positions):
    """Valorise [{id, symbole, nom, quantite, pru}]. pru : prix d'achat moyen en euros. Tous les montants renvoyés sont en centimes :
    chaque ligne est arrondie une fois, et le total est exactement la somme des lignes affichées."""
    en_centimes = lambda *facteurs: argent.entier(math.prod((Decimal(str(f)) for f in facteurs), start=Decimal(100)))
    valeurs = {c["symbole"]: c for c in cotes([p["symbole"] for p in positions])}
    lignes, total, cout, jour, erreurs, anciens = [], 0, 0, 0, 0, []
    for p in positions:
        c = valeurs.get(p["symbole"], {})
        l = dict(p)
        try:
            if "prix" not in c:
                raise Erreur(c.get("erreur", "Cours indisponible."))
            taux, vieux = change(c["devise"])
            anciens += [t for t in (c.get("ancien"), vieux) if t]
            valeur, achat = en_centimes(p["quantite"], c["prix"], taux), en_centimes(p["quantite"], p["pru"])
            seance = valeur - argent.entier(valeur / (1 + Decimal(str(max(-99, c["jour"]))) / 100))
            l |= {"prix": c["prix"], "devise": c["devise"], "jour": c["jour"], "mini": c["mini"], "genre": c["genre"], "valeur": valeur,
                  "cout": achat, "gain": valeur - achat}
            total, cout, jour = total + valeur, cout + achat, jour + seance
        except Erreur as e:
            l["erreur"], erreurs = str(e), erreurs + 1
        lignes.append(l)
    div, jours = 0, defaultdict(float)
    connus = [l for l in lignes if "valeur" in l]
    try:  # valeur passée des titres détenus aujourd'hui, et dividendes des 12 derniers mois
        with ThreadPoolExecutor(4) as ex:
            series = list(ex.map(lambda l: graphe(l["symbole"], "1y", "1d", 6 * 3600), connus))
        dates = sorted({p[0] // 86400 for g in series for p in g["pts"]})
        for l, g in zip(connus, series):
            taux = l["quantite"] * en_euros(g["devise"])
            l["dividendes"] = round(100 * taux * sum(d[1] for d in g["dividendes"]))
            div += l["dividendes"]
            cours, c = {p[0] // 86400: p[1] for p in g["pts"]}, g["pts"][0][1]
            for j in dates:
                c = cours.get(j, c)
                jours[j] += c * taux
    except Erreur:
        jours = {}
    return {"dividendes": div, "courbe": [[j * 86400, round(v * 100)] for j, v in sorted(jours.items())],
            "lignes": sorted(lignes, key=lambda l: -l.get("valeur", 0)), "total": total, "cout": cout, "jour": jour, "incomplet": erreurs,
            "ancien": min(anciens, default=None)}  # la date du plus vieux cours utilisé, si un fournisseur ne répond pas
