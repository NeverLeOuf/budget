"""Actualités : flux RSS des journaux, Google News et, en secours, Bing. Seuls des noms de titres ou des thèmes généraux partent."""
import email.utils
import re
import time
import urllib.parse
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from sources import sante
from sources.contrat import Erreur, FormatChange
from sources.reserve import garder
from sources.reseau import telecharger

FLUX = [("BFM Business", "https://www.bfmtv.com/rss/economie/"), ("Le Monde Argent", "https://www.lemonde.fr/argent/rss_full.xml"),
        ("Le Monde Économie", "https://www.lemonde.fr/economie/rss_full.xml"),
        ("Le Figaro Économie", "https://www.lefigaro.fr/rss/figaro_economie.xml"), ("BCE", "https://www.ecb.europa.eu/rss/press.html")]


def lire_rss(octets, source=None):
    if b"<!DOCTYPE" in octets[:2000] or b"<!ENTITY" in octets:
        raise FormatChange("Flux refusé.")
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
    recus, echecs = [], []

    def lire(f):
        try:
            l = lire_rss(telecharger(f[1]), f[0])
        except Erreur as e:
            echecs.append(e)
            raise
        recus.append(f)
        return l

    def un(f):
        try:
            return garder("rss:" + f[1], 900, lambda: lire(f))
        except Erreur:
            return []
    with ThreadPoolExecutor(5) as ex:
        tout = [a for l in ex.map(un, FLUX) for a in l]
    if recus or echecs:  # un seul journal muet n'est pas une panne de la presse
        sante.marches.noter("presse", "Presse", None if recus else echecs[0])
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
