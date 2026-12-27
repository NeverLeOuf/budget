"""Yahoo Finance : cours, recherche et comptes d'entreprises. Accès public non officiel, qui peut changer. Seuls des symboles partent."""
import json
import math
import time
import urllib.parse

from sources.contrat import Absent, FormatChange, Marche
from sources.reseau import telecharger

YAHOO = "https://query2.finance.yahoo.com"
GENRES = {"EQUITY": "Action", "ETF": "ETF", "INDEX": "Indice", "MUTUALFUND": "Fonds", "CRYPTOCURRENCY": "Crypto",
          "CURRENCY": "Devise", "FUTURE": "Matière première"}
POSTES = ("annualOperatingRevenue,annualOperatingIncome,annualNetIncome,annualFreeCashFlow,annualTotalDebt,annualCashAndCashEquivalents,"
          "annualStockholdersEquity,annualOrdinarySharesNumber,quarterlyOrdinarySharesNumber,trailingNetIncome,annualCashDividendsPaid")
# Londres cote en pence, Johannesburg en cents, Tel-Aviv en agorot : ramenés à l'unité, sinon la valeur serait cent fois trop grande.
CENTIEMES = {"GBp": "GBP", "GBX": "GBP", "ZAc": "ZAR", "ILA": "ILS"}


class Yahoo(Marche):
    cle, nom = "yahoo", "Yahoo Finance"

    def demander(self, chemin, **params):
        return json.loads(telecharger(YAHOO + chemin + "?" + urllib.parse.urlencode(params)))

    def chercher(self, texte):
        r = self.demander("/v1/finance/search", q=texte, lang="fr-FR", region="FR", quotesCount=10, newsCount=0)
        return [{"symbole": x["symbol"], "nom": x.get("longname") or x.get("shortname") or x["symbol"],
                 "genre": GENRES[x["quoteType"]], "place": x.get("exchDisp", ""), "secteur": x.get("sectorDisp", "")}
                for x in r["quotes"] if x.get("quoteType") in GENRES and x.get("symbol")]

    def graphe(self, symbole, periode, pas):
        r = self.demander(f"/v8/finance/chart/{urllib.parse.quote(symbole)}", range=periode, interval=pas, events="div")["chart"]["result"]
        if not r or not r[0].get("timestamp"):
            raise Absent("Donnée indisponible pour ce titre.")
        r = r[0]
        m, q = r["meta"], r["indicators"]["quote"][0]
        ajuste = (r["indicators"].get("adjclose") or [{}])[0].get("adjclose") or q["close"]
        entiere = CENTIEMES.get(m.get("currency"))
        div = 100 if entiere else 1
        # Chaque séance est datée au jour de sa place, à midi : Sydney ouvre quand il est encore la veille à Paris.
        marge = m.get("gmtoffset", 0) + (3600 if m.get("instrumentType") == "CURRENCY" else 0)
        midi = lambda t: (t + marge) // 86400 * 86400 + 43200
        pts = [[midi(t), round(c / div, 5), round((a or c) / div, 5)] for t, c, a in zip(r["timestamp"], q["close"], ajuste) if c]
        prix = m["regularMarketPrice"] / div
        controler(prix, pts)
        return {"symbole": symbole, "nom": m.get("longName") or m.get("shortName") or symbole, "court": m.get("shortName") or symbole,
                "genre": m.get("instrumentType"), "devise": entiere or m.get("currency"), "place": m.get("fullExchangeName", ""),
                "prix": prix, "heure": m.get("regularMarketTime"), "jour": m.get("regularMarketChangePercent"), "pts": pts,
                "dividendes": sorted([d["date"], d["amount"] / div] for d in (r.get("events") or {}).get("dividends", {}).values())}

    def fondamentaux(self, symbole):
        r = self.demander(f"/ws/fundamentals-timeseries/v1/finance/timeseries/{urllib.parse.quote(symbole)}",
                          symbol=symbole, type=POSTES, period1=1420070400, period2=int(time.time()))
        res = {}
        for x in r["timeseries"]["result"]:
            k = x["meta"]["type"][0]
            v = [[y["asOfDate"], y["reportedValue"]["raw"], y.get("currencyCode")] for y in x.get(k) or [] if y]
            if v:
                res[k] = v
        return res


def controler(prix, pts):
    """Un prix nul, ou sans rapport avec la dernière clôture (pence lus comme des livres), fausserait la valeur du portefeuille."""
    if not math.isfinite(prix) or prix <= 0 or pts and not .1 < prix / pts[-1][1] < 10:
        raise FormatChange("Cours incohérent reçu pour ce titre : il est ignoré.")
