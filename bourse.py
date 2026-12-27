"""Cours, fondamentaux, analyses et actualités. Seuls des symboles et des noms de titres partent sur Internet.

Cours : Yahoo Finance (accès public non officiel, peut changer). Actualités : flux RSS.
"""
import email.utils
import json
import math
import re
import sqlite3
import statistics
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import argent
import base
from banque import Erreur

YAHOO = "https://query2.finance.yahoo.com"
SYMBOLE = re.compile(r"[A-Z0-9.^=\-]{1,20}")
MARCHES = [("^FCHI", "CAC 40"), ("^STOXX50E", "Euro Stoxx 50"), ("^GSPC", "S&P 500"), ("^IXIC", "Nasdaq"),
           ("EURUSD=X", "Euro / dollar"), ("GC=F", "Or"), ("BZ=F", "Pétrole Brent"), ("BTC-EUR", "Bitcoin")]
FLUX = [("BFM Business", "https://www.bfmtv.com/rss/economie/"), ("Le Monde Argent", "https://www.lemonde.fr/argent/rss_full.xml"),
        ("Le Monde Économie", "https://www.lemonde.fr/economie/rss_full.xml"),
        ("Le Figaro Économie", "https://www.lefigaro.fr/rss/figaro_economie.xml"), ("BCE", "https://www.ecb.europa.eu/rss/press.html")]


# ---------- Téléchargement et cache ----------

class Cache:
    def __init__(self):
        self.verrou, self.db = threading.Lock(), None

    def _ouvrir(self):
        if not self.db:
            base.DOSSIER.mkdir(parents=True, exist_ok=True, mode=0o700)
            f = base.DOSSIER / "marche.db"
            f.touch(mode=0o600)
            self.db = sqlite3.connect(str(f), check_same_thread=False)
            self.db.execute("CREATE TABLE IF NOT EXISTS cache(cle TEXT PRIMARY KEY, t REAL, v TEXT)")
            self.db.execute("DELETE FROM cache WHERE t<?", (time.time() - 30 * 86400,))
        return self.db

    def lire(self, cle):
        with self.verrou:
            r = self._ouvrir().execute("SELECT t,v FROM cache WHERE cle=?", (cle,)).fetchone()
        return (time.time() - r[0], json.loads(r[1])) if r else (None, None)

    def ecrire(self, cle, v):
        with self.verrou:
            self._ouvrir().execute("INSERT OR REPLACE INTO cache VALUES(?,?,?)", (cle, time.time(), json.dumps(v)))
            self.db.commit()


cache = Cache()
_rythme, _prochain, _pause = threading.Lock(), {}, {}


def telecharger(url):
    hote = urllib.parse.urlparse(url).netloc
    with _rythme:  # au plus 5 demandes par seconde et par site
        if _pause.get(hote, 0) > time.time():
            raise Erreur("Le fournisseur de données limite les demandes. Réessaie dans quelques minutes.")
        attente = max(0, _prochain.get(hote, 0) - time.monotonic())
        _prochain[hote] = time.monotonic() + attente + (1.0 if "google" in hote else 0.2)
    time.sleep(attente)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "mon-budget/0.3"}), timeout=12) as r:
            return r.read(8_000_000)
    except urllib.error.HTTPError as e:
        if e.code == 429:
            _pause[hote] = time.time() + 300
            raise Erreur("Le fournisseur de données limite les demandes. Réessaie dans quelques minutes.")
        raise Erreur("Donnée introuvable." if e.code == 404 else f"Le fournisseur de données a refusé (code {e.code}).")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise Erreur("Pas de réponse du fournisseur de données. Vérifie ta connexion.")


def garder(cle, duree, obtenir):
    """Renvoie la valeur en cache, sinon la télécharge. En cas de panne, sert l'ancienne plutôt que rien."""
    age, v = cache.lire(cle)
    if age is not None and age < duree:
        return v
    try:
        neuf = obtenir()
    except (Erreur, KeyError, IndexError, TypeError, ValueError, ET.ParseError) as e:
        if v is not None:
            return v
        raise e if isinstance(e, Erreur) else Erreur("Donnée indisponible pour ce titre.")
    cache.ecrire(cle, neuf)
    return neuf


def verifier(symbole):
    s = (symbole or "").strip().upper()
    if not SYMBOLE.fullmatch(s):
        raise Erreur("Symbole invalide.")
    return s


def chercher(q):
    q = q.strip()[:60]
    if not q:
        return []
    genres = {"EQUITY": "Action", "ETF": "ETF", "INDEX": "Indice", "MUTUALFUND": "Fonds", "CRYPTOCURRENCY": "Crypto",
              "CURRENCY": "Devise", "FUTURE": "Matière première"}

    def f():
        r = json.loads(telecharger(f"{YAHOO}/v1/finance/search?" + urllib.parse.urlencode(
            {"q": q, "lang": "fr-FR", "region": "FR", "quotesCount": 10, "newsCount": 0})))
        return [{"symbole": x["symbol"], "nom": x.get("longname") or x.get("shortname") or x["symbol"],
                 "genre": genres[x["quoteType"]], "place": x.get("exchDisp", ""), "secteur": x.get("sectorDisp", "")}
                for x in r.get("quotes", []) if x.get("quoteType") in genres and SYMBOLE.fullmatch(x.get("symbol", ""))]
    return garder("q:" + q.lower(), 7 * 86400, f)


def graphe(symbole, periode="10y", pas="1d", duree=900):
    s = verifier(symbole)

    def f():
        r = json.loads(telecharger(f"{YAHOO}/v8/finance/chart/{urllib.parse.quote(s)}?range={periode}&interval={pas}&events=div"))
        r = r["chart"]["result"][0]
        m, q = r["meta"], r["indicators"]["quote"][0]
        ajuste = (r["indicators"].get("adjclose") or [{}])[0].get("adjclose") or q["close"]
        # Londres cote en pence, Johannesburg en cents, Tel-Aviv en agorot : ramenés à l'unité, sinon la valeur serait cent fois trop grande.
        entiere = {"GBp": "GBP", "GBX": "GBP", "ZAc": "ZAR", "ILA": "ILS"}.get(m.get("currency"))
        div = 100 if entiere else 1
        # Chaque séance est datée au jour de sa place, à midi : Sydney ouvre quand il est encore la veille à Paris.
        marge = m.get("gmtoffset", 0) + (3600 if m.get("instrumentType") == "CURRENCY" else 0)
        midi = lambda t: (t + marge) // 86400 * 86400 + 43200
        pts = [[midi(t), round(c / div, 5), round((a or c) / div, 5)] for t, c, a in zip(r["timestamp"], q["close"], ajuste) if c]
        return {"symbole": s, "nom": m.get("longName") or m.get("shortName") or s, "court": m.get("shortName") or s,
                "genre": m.get("instrumentType"), "devise": entiere or m.get("currency"), "place": m.get("fullExchangeName", ""),
                "prix": m["regularMarketPrice"] / div, "heure": m.get("regularMarketTime"), "jour": m.get("regularMarketChangePercent"),
                "pts": pts,
                "dividendes": sorted([d["date"], d["amount"] / div] for d in (r.get("events") or {}).get("dividends", {}).values())}
    return garder(f"g:{s}:{periode}:{pas}", duree, f)


def cote(symbole):
    g = graphe(symbole, "1mo", "1d", 300)
    veille = g["pts"][-2][1] if len(g["pts"]) > 1 else g["prix"]
    jour = g["jour"] if g["jour"] is not None else (g["prix"] / veille - 1) * 100
    return {k: g[k] for k in ("symbole", "nom", "court", "genre", "devise", "prix", "heure")} | {
        "jour": jour, "mini": [p[1] for p in g["pts"]]}


def cotes(symboles):
    def un(s):
        try:
            return cote(s)
        except Erreur as e:
            return {"symbole": s, "erreur": str(e)}
    with ThreadPoolExecutor(4) as ex:
        return list(ex.map(un, list(dict.fromkeys(symboles))[:40]))


def en_euros(devise):
    if devise in (None, "EUR"):
        return 1.0
    return graphe(f"{devise}EUR=X", "5d", "1d", 3600)["prix"]


TYPES = ("annualOperatingRevenue,annualOperatingIncome,annualNetIncome,annualFreeCashFlow,annualTotalDebt,annualCashAndCashEquivalents,"
         "annualStockholdersEquity,annualOrdinarySharesNumber,quarterlyOrdinarySharesNumber,trailingNetIncome,annualCashDividendsPaid")


def fondamentaux(symbole):
    s = verifier(symbole)

    def f():
        r = json.loads(telecharger(f"{YAHOO}/ws/fundamentals-timeseries/v1/finance/timeseries/{urllib.parse.quote(s)}?" + urllib.parse.urlencode(
            {"symbol": s, "type": TYPES, "period1": 1420070400, "period2": int(time.time())})))
        res = {}
        for x in r["timeseries"]["result"]:
            k = x["meta"]["type"][0]
            v = [[y["asOfDate"], y["reportedValue"]["raw"], y.get("currencyCode")] for y in x.get(k) or [] if y]
            if v:
                res[k] = v
        return res
    return garder("f:" + s, 86400, f)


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
        "jour": g["jour"] if g["jour"] is not None else (g["pts"][-1][1] / g["pts"][-2][1] - 1) * 100,
        "pts": [[p[0], p[1]] for p in g["pts"]], "indicateurs": i, "ratios": r, "rendement": rendement, "beta": b,
        "indice": {"nom": ref[1], "pts": [[p[0], p[1]] for p in marche], "perf": perf_ind} if marche else None,
        "pour": pour, "contre": contre, "journees": journees(g["pts"], marche, b)}


def mensuel(symbole):
    """Dernier cours de chaque mois, dividendes réinvestis, pour les simulations."""
    g, mois = graphe(symbole), {}
    for p in g["pts"]:
        mois[datetime.fromtimestamp(p[0], timezone.utc).strftime("%Y-%m")] = p[2]
    return {"nom": g["nom"], "devise": g["devise"], "mois": sorted(mois.items())}


# ---------- Actualités ----------

def lire_rss(octets, source=None):
    if b"<!DOCTYPE" in octets[:2000] or b"<!ENTITY" in octets:
        raise Erreur("Flux refusé.")
    res = []
    for x in ET.fromstring(octets.lstrip()).iter("item"):
        t, lien = " ".join((x.findtext("title") or "").split()), (x.findtext("link") or "").strip()
        if lien.startswith("http://www.bing.com/news/apiclick"):  # on garde l'adresse directe de l'article
            lien = urllib.parse.parse_qs(urllib.parse.urlparse(lien).query).get("url", [""])[0]
        try:
            quand = int(email.utils.parsedate_to_datetime(x.findtext("pubDate") or "").timestamp())
        except (ValueError, TypeError):
            continue
        src = source or (x.findtext("source") or next((e.text for e in x if e.tag.endswith("}Source")), "") or "")
        if src and t.endswith(" - " + src):
            t = t[:-len(src) - 3]
        if t and lien.startswith("https://"):
            res.append({"titre": t[:300], "lien": lien, "t": quand, "source": src})
    return res


def actus():
    def un(f):
        try:
            return garder("rss:" + f[1], 900, lambda: lire_rss(telecharger(f[1]), f[0]))
        except Erreur:
            return []
    with ThreadPoolExecutor(5) as ex:
        tout = [a for l in ex.map(un, FLUX) for a in l]
    vus, res = set(), []
    for a in sorted(tout, key=lambda a: -a["t"]):
        cle = re.sub(r"\W+|\d+/\d+", "", a["titre"].lower())  # même émission publiée deux fois
        if cle not in vus:
            vus.add(cle)
            res.append(a)
    return res[:80]


# Sujets au choix de la page Actus. La recherche est la même pour tout le monde : rien sur les comptes n'est envoyé.
SUJETS = {"livrets": '"livret A" OR LEP OR "assurance vie" OR épargnants', "bourse": '"CAC 40" OR PEA OR ETF OR "Wall Street"',
          "credit": '"taux immobilier" OR "crédit immobilier" OR "crédit à la consommation" OR "prêt étudiant"',
          "banques": '"frais bancaires" OR "arnaque bancaire" OR "fraude bancaire" OR "banque en ligne"', "impots": 'impôts OR "déclaration de revenus" OR fiscalité',
          "logement": 'loyers OR locataires OR "prix immobilier" OR APL', "conso": '"pouvoir d\'achat" OR inflation OR "prix alimentaires" OR supermarchés',
          "travail": 'salaires OR SMIC OR "assurance chômage" OR "marché du travail"', "energie": '"prix de l\'électricité" OR "prix du gaz" OR carburants',
          "tech": '"intelligence artificielle" OR smartphone OR Nvidia', "jeux": '"jeu vidéo" OR "jeux vidéo" OR PlayStation OR Steam', "crypto": "bitcoin OR ethereum OR cryptomonnaies"}
SERIEUX = ("lemonde.fr", "lefigaro.fr", "lesechos.fr", "moneyvox.fr", "capital.fr", "bfmtv.com", "franceinfo.fr", "quechoisir.org", "numerama.com", "ouest-france.fr")


# La recherche lit aussi le corps des articles : on ne garde que ceux dont le titre parle bien du sujet.
TITRES = {k: re.compile(r"\b(" + v + ")", re.I) for k, v in {
    "livrets": r"livrets?\b|LEP\b|LDDS|épargn|assurances?[- ]vie|taux du livret", "bourse": r"bourse|CAC ?40|PEA\b|ETF|wall street|dividende|actionnaire|marchés financiers|nasdaq",
    "credit": r"crédits?\b|prêts? (immo|étud|à taux|conso|bancaire)|taux immo|PTZ|surendett|emprunt", "banques": r"banques?\b|bancaire|arnaque|escroquerie|fraude|phishing|carte bleue|virements?\b",
    "impots": r"impôt|fisc|taxe|déclaration de revenus|niches? fiscale|CSG|TVA", "logement": r"logement|loyer|locati|locataire|propriétaire|immobili|APL\b|DPE\b|HLM",
    "conso": r"pouvoir d.achat|inflation|prix (de|du|des|alim)|supermarché|carrefour|leclerc|lidl|courses\b|promo|soldes\b|titres?-resto|titres?-restaurant|consommat",
    "travail": r"salaire|smic|emploi|chômage|embauche|retraite|licenci|télétravail|france travail", "energie": r"énergie|électricité|gaz\b|carburant|essence|gazole|EDF|pétrole|nucléaire|chauffage",
    "tech": r"IA\b|intelligence artificielle|smartphone|nvidia|apple|google|openai|anthropic|samsung|puces\b|iphone|android", "jeux": r"jeux? vidéo|playstation|PS5|xbox|nintendo|switch|steam|gamer|GTA|ubisoft",
    "crypto": r"bitcoin|crypto|ethereum|stablecoin"}.items()}


def sujets(choix):
    """Articles de la semaine sur les sujets choisis, 10 au plus par sujet, complétés par les journaux d'« À la une »."""
    def un(k):
        url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": f"({SUJETS[k]}) ({' OR '.join('site:' + s for s in SERIEUX)}) when:7d", "hl": "fr", "gl": "FR", "ceid": "FR:fr"})
        try:
            l = garder("sujet:" + url, 7200, lambda: lire_rss(telecharger(url)))
        except Erreur:
            l = []
        l = [a for a in l + une if TITRES[k].search(a["titre"]) and not a["titre"].startswith("Cours ") and a["source"] != "BCE" and a["t"] > limite]
        return [a | {"sujet": k} for a in sorted(l, key=lambda a: -a["t"])[:10]]
    choix = [k for k in dict.fromkeys(choix) if k in SUJETS]
    if not choix:
        return []
    limite, une = time.time() - 8 * 86400, actus()
    with ThreadPoolExecutor(6) as ex:
        listes = list(ex.map(un, choix))
    if not une and not any(listes):
        raise Erreur("La presse ne répond pas. Réessaie dans un moment.")
    res = {}
    for a in sorted((a for l in listes for a in l), key=lambda a: -a["t"]):
        res.setdefault(re.sub(r"\W+", "", a["titre"].lower()), a)
    return list(res.values())


FORMES = re.compile(r"\b(S\.?A\.?|SE|N\.?V\.?|PLC|INC\.?|CORP\.?|CORPORATION|CO\.?|LTD\.?|AG|SOCI[ÉE]T[ÉE].*|\(.*|GROUPE?|HOLDINGS?|CLASS [A-Z])(?=$|[\s,])", re.I)


def nom_presse(nom, genre):
    """« LVMH Moët Hennessy - Louis Vuitton, Société Européenne » -> « LVMH Moët Hennessy »."""
    if genre in ("ETF", "MUTUALFUND"):
        m = re.search(r"(MSCI [A-Z]+(?: MARKETS)?|S&P ?500|NASDAQ[- ]?100|STOXX(?: EUROPE)? ?\d+|CAC ?40)", nom, re.I)
        return m.group(1) if m else nom
    n = " ".join(FORMES.sub(" ", nom.split(" - ")[0]).replace(",", " ").split())
    return n or nom


def presse(nom, genre="EQUITY", jour=None):
    """Articles récents, ou autour d'une date pour comprendre une journée agitée."""
    q = f'"{nom_presse(nom, genre)}" bourse'
    if jour:
        d = date.fromisoformat(jour)
        q += f" after:{d - timedelta(days=1)} before:{d + timedelta(days=2)}"
    else:
        q += " when:30d"
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q, "hl": "fr", "gl": "FR", "ceid": "FR:fr"})
    def f():
        try:
            return lire_rss(telecharger(url))
        except Erreur:
            if jour:
                raise
            return lire_rss(telecharger("https://www.bing.com/news/search?" + urllib.parse.urlencode(
                {"q": nom_presse(nom, genre) + " bourse", "format": "rss", "setlang": "fr", "cc": "FR"})))
    r = garder("n:" + q, 86400 * 7 if jour else 3600, f)
    return (r if jour else sorted(r, key=lambda a: -a["t"]))[:12]


# ---------- Portefeuille ----------

def portefeuille(positions):
    """Valorise [{id, symbole, nom, quantite, pru}]. pru : prix d'achat moyen en euros. Tous les montants renvoyés sont en centimes :
    chaque ligne est arrondie une fois, et le total est exactement la somme des lignes affichées."""
    en_centimes = lambda *facteurs: argent.entier(math.prod((Decimal(str(f)) for f in facteurs), start=Decimal(100)))
    valeurs = {c["symbole"]: c for c in cotes([p["symbole"] for p in positions])}
    lignes, total, cout, jour, erreurs = [], 0, 0, 0, 0
    for p in positions:
        c = valeurs.get(p["symbole"], {})
        l = dict(p)
        try:
            if "prix" not in c:
                raise Erreur(c.get("erreur", "Cours indisponible."))
            valeur, achat = en_centimes(p["quantite"], c["prix"], en_euros(c["devise"])), en_centimes(p["quantite"], p["pru"])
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
            "lignes": sorted(lignes, key=lambda l: -l.get("valeur", 0)), "total": total, "cout": cout, "jour": jour, "incomplet": erreurs}
