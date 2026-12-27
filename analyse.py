"""Catégories, dépenses régulières, reste à vivre et alertes. Aucun accès réseau ici."""
import calendar
import json
import re
import statistics
import unicodedata
from collections import defaultdict
from datetime import date, timedelta
from bisect import bisect_right
from functools import lru_cache

import devises
from argent import part as ma_part

# L'ordre compte : la première catégorie qui correspond gagne.
MOTS = [
    ("Épargne", r"LIVRET|EPARGNE|\bLEP\b|\bPEL\b|\bPEA\b|ASSURANCE VIE"),
    ("Prêt", r"ECHEANCE|\bPRET\b|REMBOURSEMENT EMPRUNT"),
    ("Revenus", r"SALAIRE|\bPAIE\b|\bPAYE\b|\bCAF\b|FRANCE TRAVAIL|\bCROUS\b|BOURSE"),
    ("Logement", r"LOYER|IMMOBILIER|FONCIA|NEXITY|\bCROUS LOG|\bOHM\b|EKWATEUR|\bEDF\b|ENGIE|TOTALENERGIES|VEOLIA|SYNDIC|HABITATION"),
    ("Télécom", r"\bFREE\b|ORANGE|\bSFR\b|BOUYGUES|SOSH|\bRED BY\b"),
    ("Abonnements", r"NETFLIX|SPOTIFY|DEEZER|DISNEY|PRIME VIDEO|YOUTUBE|GOOGLE ONE|GOOGLE GEMINI|"
                    r"ANTHROPIC|CLAUDE|OPENAI|CHATGPT|GITHUB|MICROSOFT|APPLE\.COM|GOOGLE|NORDVPN|CRUNCHYROLL|PATREON|ICLOUD|TWITCH|CANAL|BASIC.?FIT|FITNESS|PROTON|FINARY"),
    ("Courses", r"CARREFOUR|LECLERC|AUCHAN|LIDL|\bALDI\b|MONOPRIX|INTERMARCHE|FRANPRIX|CASINO|SUPER ?U|PICARD|SUPERMARCHE|\bCOOP\b|\bSPAR\b|\bNETTO\b|BIOCOOP|GRAND FRAIS|\bCORA\b|\bVIVAL\b|\bMARCHE\b"),
    ("Restaurants", r"RESTAU|BURGER|MCDO|\bKFC\b|UBER ?EATS|DELIVEROO|PIZZA|SUSHI|BOULANGERIE|\bCAFE\b|BRASSERIE|MC ?DONALD|O ?TACOS|\bTACOS\b|KEBAB|SUBWAY|DOMINO|STARBUCKS|\bPAUL\b|MARIE BLACHERE|CROUS|\bRESTO|SNACK|COLUMBUS|\bBAR\b|\bPUB\b|CREPERIE|TRAITEUR|SELECTA"),
    ("Transports", r"SNCF|RATP|NAVIGO|UBER|BLABLACAR|\bTOTAL\b|ESSENCE|STATION|PARKING|AUTOROUTE|\bBOLT\b|\bLIME\b|\bTIER\b|VELIB|KEOLIS|TRANSDEV|\bTCL\b|\bTAN\b|FLIXBUS|OUIGO|TRAINLINE|AIR FRANCE|EASYJET|RYANAIR|\bSHELL\b|\bESSO\b|\bBP\b|\bAVIA\b|\bPEAGE|INDIGO|TAXI"),
    ("Jeux et loisirs", r"STEAM|NINTENDO|PLAYSTATION|\bXBOX\b|EPIC GAMES|ROCKSTAR|CINEMA|FNAC|\bUGC\b|PATHE|MICROMANIA|INSTANT GAMING|KUROGAME|RIOT GAMES|BATTLE ?NET|BLIZZARD|TICKETMASTER|MUSEE|CULTURA|EVENTBRITE|SHOTGUN|BOWLING"),
    ("Santé", r"PHARMACIE|DOCTEUR|\bDR\b|MUTUELLE|CPAM|DENTAIRE|OPTIC|DOCTOLIB|HOPITAL|LABORATOIRE|KINE\b|MEDECIN|\bPHIE\b|ALAN\b"),
    ("Achats", r"AMAZON|CDISCOUNT|ZALANDO|VINTED|\bIKEA\b|DECATHLON|\bLDLC\b|\bACTION\b|LEBONCOIN|\bZARA\b|\bH ?& ?M\b|UNIQLO|SHEIN|ALIEXPRESS|\bTEMU\b|\bEBAY\b|DARTY|BOULANGER\b|KIABI|JULES|CELIO|SEPHORA|LEROY MERLIN|CASTORAMA|BRICO|PAYPAL|TOPACHAT|MATERIEL ?NET|BACK MARKET|NORMAL|PRIMARK|\bNIKE\b|ADIDAS|JD SPORTS"),
    ("Frais et impôts", r"COTISATION|COMMISSION|\bFRAIS\b|\bAGIOS\b|IMPOT|DGFIP|TRESOR PUBLIC"),
    ("Retraits", r"RETRAIT|\bDAB\b"),
]
MOTS = [(c, re.compile(m)) for c, m in MOTS]
# Un virement reçu dont le nom ressemble à une enseigne (« Paul Dupont ») est une rentrée, pas une dépense en moins.
ENSEIGNES = {"Télécom", "Abonnements", "Courses", "Restaurants", "Transports", "Jeux et loisirs", "Achats"}
TAUX_LIVRET_A = .017  # net, depuis le 1er août 2026 ; plan.py s'en sert aussi, révision possible le 1er février 2027
CATEGORIES = [c for c, _ in MOTS] + ["Virement interne", "Autres"]
HORS_DEPENSES = {"Virement interne", "Épargne"}
GROUPES = {"Essentiel": ("Logement", "Courses", "Transports", "Santé", "Télécom", "Prêt", "Frais et impôts"),
           "Plaisirs": ("Restaurants", "Jeux et loisirs", "Abonnements", "Achats"), "À trier": ("Retraits", "Autres", "Revenus")}


GARDES = 200000  # libellés différents gardés en mémoire : plus que dix ans d'opérations


@lru_cache(maxsize=GARDES)
def simplifier(texte):
    t = unicodedata.normalize("NFD", texte.upper())
    return "".join(c for c in t if not unicodedata.combining(c))


BRUIT = re.compile(
    r"\b(CARTE|CB|PRLV|PRELEVEMENT|PRELEVT|SEPA|VIR|VIREMENT|INST|RECU|EMIS|EUROPEEN|PAIEMENT|ACHAT|DE|DU|LE|"
    r"JANVIER|FEVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOUT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DECEMBRE)\b")


@lru_cache(maxsize=GARDES)
def cle_marchand(libelle):
    """« CARTE X1234 12/11 NETFLIX.COM » -> « NETFLIX COM »."""
    t = simplifier(libelle)
    t = re.sub(r"\S*\d\S*", " ", t)
    t = re.sub(r"[^A-Z ]", " ", t)
    t = BRUIT.sub(" ", t)
    return " ".join(t.split()[:4]) or simplifier(libelle)[:30]


MARQUES = [(re.compile(m), n) for m, n in [
    (r"APPLE\.?COM|ITUNES", "Apple"), (r"ANTHROPIC|CLAUDE\.AI", "Anthropic (Claude)"), (r"OPENAI|CHATGPT", "OpenAI (ChatGPT)"),
    (r"NETFLIX", "Netflix"), (r"SPOTIFY", "Spotify"), (r"TWITCH", "Twitch"), (r"PAYPAL", "PayPal"), (r"AMAZON|AMZN", "Amazon"),
    (r"UBER ?\*? ?EATS", "Uber Eats"), (r"\bUBER\b", "Uber"), (r"SNCF", "SNCF"), (r"RATP|NAVIGO", "RATP"), (r"\bEDF\b", "EDF"),
    (r"MC ?DO", "McDonald's"), (r"BURGER KING", "Burger King"), (r"\bKFC\b", "KFC"), (r"STEAM", "Steam"), (r"LDLC", "LDLC"),
    (r"INSTANT GAMING", "Instant Gaming"), (r"KUROGAME", "Kuro Games"), (r"WUTHERING", "Wuthering Waves"), (r"GITHUB", "GitHub"),
    (r"CARREFOUR", "Carrefour"), (r"LECLERC", "E.Leclerc"), (r"\bLIDL\b", "Lidl"), (r"AUCHAN", "Auchan"), (r"INTERMARCHE", "Intermarché"),
    (r"\bSFR\b", "SFR"), (r"\bORANGE\b", "Orange"), (r"FREE ?MOBILE", "Free Mobile"), (r"ELDORADO", "Eldorado"), (r"GAMIVO", "Gamivo"), (r"HUMBLEBUND", "Humble Bundle"), (r"AUDIBLE", "Audible"), (r"\bIDFM\b", "Île-de-France Mobilités"), (r"RETRAIT.*\bDAB\b", "Retrait d'espèces"), (r"HORS ZONE EURO", "Frais hors zone euro"), (r"SOGEFINANC.*PRET ETUDIANT|PRET ETUDIANT.*SOGEFINANC", "Prêt étudiant"), (r"SOGEFINANC|FRANFINANC", "Prêt Franfinance"),
    (r"FRAIS INACTIVITE", "Frais d'inactivité carte"), (r"COTISATION.*SOBRIO|SOBRIO.*COTISATION|COTISATION SOBRIO", "Cotisation Sobrio")]]
SIGLES = {"CAF", "SNCF", "EDF", "PEA", "LEP", "RSL", "SARL", "SAS", "SA", "GTC", "CPAM", "DGFIP", "BNP", "UGC", "FNAC"}


def beau(texte):
    """« SELAS GTC BOBIGNY » -> « Selas GTC Bobigny » ; un texte déjà en minuscules garde sa forme."""
    mots = texte.split()
    if texte != texte.upper():
        return " ".join(m.capitalize() if len(m) > 3 and m.isupper() else m for m in mots)
    return " ".join(m if m in SIGLES else m.lower() if i and m in ("DE", "DU", "LA", "LE", "ET", "DES") else m.capitalize() for i, m in enumerate(mots))


VIREMENT, PAR_CARTE = re.compile(r"\bVIR(EMENT)?\b"), re.compile(r"CARTE|AVOIR|PRLV|PRELEV")


@lru_cache(maxsize=GARDES)
def nom_lisible(libelle, montant=-1):
    """Le nom à afficher : le marchand ou la personne, sans codes ni références."""
    simple = simplifier(libelle)
    virement = re.search(r"\bVIR(EMENT)?\b", simple) and not re.match(r"CARTE|PRLV|PRELEV", simple)
    if not virement:
        for m, n in MARQUES:
            if m.search(simple):
                return n
    t = libelle
    if m := re.search(r"\b(?:POUR|DE) ?: ?(.+?)(?= \d\d \d\d\b| BQ | CPT | ID ?:| E ID ?:| MOTIF ?:| REF ?:| DATE ?:| CHEZ ?:|$)", t, re.I):
        t = m[1]
    t = re.sub(r"\b\d+,\d\d [A-Z]{3}\b.*|COMMERCE ELECTRONIQUE", " ", t)
    t = re.sub(r"\bCB\*\d+|^(CARTE|AVOIR|TDF.*CB) (X\d+ )?\d\d/\d\d(/\d\d)?|\b(PP|SP|SC|HPY|HP|SUMUP) ?\*|\bwww\.", " ", t, flags=re.I)
    t = re.sub(r"(?<=\w)\.(com|fr|net|store)\b", " ", t, flags=re.I).replace("*", " ")
    t = re.sub(r"\S*\d\S*", " ", t) if re.search(r"\b[^\W\d]{3,}\b", re.sub(r"\S*\d\S*", " ", t)) else t
    t = re.sub(r"\b(CARTE|AVOIR|CB|PRLV|PRELEVEMENT|SEPA|VIR|VIREMENT|INST|INSTANTANE|RECU|EMIS|EUROPEEN|LOGITEL|TDF|VIA|PAIEMENT|ACHAT)\b", " ", t, flags=re.I)
    t = re.sub(r"(^|\s)(M\.?|MR\.?|MME\.?|S/|[-:/.,]+)(?=\s|$)", " ", t, flags=re.I)
    t = beau(re.sub(r"^(de|du|avec|vers) ", "", " ".join(t.split()[:4]).strip(" -:./,"), flags=re.I))
    t = t[:1].upper() + t[1:]
    if not t:
        return "Virement" if virement else beau(libelle)[:40]
    if virement and montant < 0 and not re.search(r"\bLOYER\b", simple):
        return "Virement vers " + t
    return t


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


def ajouter_mois(d, n=1):
    m = d.month - 1 + n
    an, mois = d.year + m // 12, m % 12 + 1
    return date(an, mois, min(d.day, calendar.monthrange(an, mois)[1]))


@lru_cache(maxsize=GARDES)
def categorie_auto(libelle, rentree):
    """La catégorie devinée d'après le libellé seul."""
    t = simplifier(libelle)
    cat = next((c for c, m in MOTS if m.search(t)), None)
    if cat in ENSEIGNES and rentree and VIREMENT.search(t) and not PAR_CARTE.match(t):
        cat = "Revenus"
    return cat or ("Revenus" if rentree else "Autres")


@lru_cache(maxsize=GARDES)
def _parle_de_virement(libelle):
    return bool(re.search(r"\bVIR", simplifier(libelle)))


def _retenir(db, cle, calculer):
    import base  # base importe ce module
    return base.retenir(db, cle, calculer)


def lire_comptes(db, aujourdhui=None):
    """Les comptes prêts à afficher, en euros. « solde » est ta part ; « entier » n'existe que pour un compte partagé.

    « origine » : le solde dans la devise du compte. Sans taux de change, « solde » est inconnu plutôt que faux."""
    res, changes, auj = [], devises.Changes(db), (aujourdhui or date.today()).isoformat()
    for r in db.execute("SELECT * FROM comptes ORDER BY type, banque, nom"):
        c = habiller(dict(r) | {"details": json.loads(r["details"] or "null")})
        if c["devise"] != "EUR":
            c["origine"] = c["solde"]
            c["solde"] = changes.en_euros(c["solde"], c["devise"], auj)
        if c["part"] != 100:
            c["entier"], c["solde"] = c["solde"], ma_part(c["solde"], c["part"])
            if c["details"]:
                c["details"] |= {k: ma_part(c["details"][k], c["part"]) for k in ("initial", "mensualite") if c["details"].get(k)}
        res.append(c)
    return res


def nettes(ops):
    """Pour les bilans : un remboursement relié s'efface et réduit d'autant la dépense, au mois de la dépense."""
    recu = defaultdict(int)
    for o in ops:
        if o["rembourse"]:
            recu[o["rembourse"]] += o["montant"]
    return [o | {"montant": o["montant"] + recu[o["id"]]} if o["id"] in recu else o for o in ops if not o["rembourse"]]


def charger(db):
    """Toutes les opérations, de la plus récente à la plus ancienne, en euros. « montant » est ta part, « entier » le montant complet.

    La liste est gardée et partagée entre les calculs : ne jamais modifier une opération, en faire une copie."""
    return _retenir(db, "operations", lambda: _charger(db))


def _charger(db):
    parts = dict(db.execute("SELECT id, part FROM comptes").fetchall())
    etrangers, changes = {r[0]: r[1] for r in db.execute("SELECT id, devise FROM comptes WHERE devise<>'EUR'")}, devises.Changes(db)
    regles = dict(db.execute("SELECT cle, categorie FROM regles").fetchall())
    ops = [dict(r) for r in db.execute("SELECT * FROM operations WHERE supprimee IS NULL ORDER BY date DESC, id DESC")]
    if etrangers:  # au taux du jour de l'opération ; sans taux, elle ne peut entrer dans aucun total
        for o in ops:
            if o["compte"] in etrangers:
                o["origine"], o["devise"] = o["montant"], etrangers[o["compte"]]
                o["montant"] = changes.en_euros(o["montant"], o["devise"], o["date"])
        ops = [o for o in ops if o["montant"] is not None]
    par_montant, change = defaultdict(list), []
    for o in ops:
        o["jour"] = date.fromisoformat(o["date"])
        o["cle"] = cle_marchand(o["libelle"])
        o["vir"] = _parle_de_virement(o["libelle"])
        par_montant[o["montant"]].append(o)
        if "devise" in o:
            change.append(o)
    internes = set()
    for o in reversed(ops):
        if o["montant"] >= 0 or o["id"] in internes:
            continue
        # Un versement identique de l'autre titulaire peut tomber les mêmes jours : celui que tu n'as pas classé, et le plus proche, d'abord.
        proches = [p for p in par_montant.get(-o["montant"], ()) if p["compte"] != o["compte"] and p["id"] not in internes
                   and abs((p["jour"] - o["jour"]).days) <= 3 and (o["vir"] or p["vir"])]
        if proches:
            p = min(proches, key=lambda p: (bool(p["categorie"] or regles.get(p["cle"])), abs((p["jour"] - o["jour"]).days)))
            internes |= {o["id"], p["id"]}
    # Entre deux devises, la banque applique son propre taux : à 3 % près de celui de la BCE, c'est le même virement.
    for o in change:
        if o["id"] in internes:
            continue
        proches = [p for p in ops if p["id"] not in internes and p["compte"] != o["compte"] and p.get("devise") != o["devise"] and (p["montant"] > 0) != (o["montant"] > 0)
                   and abs((p["jour"] - o["jour"]).days) <= 3 and o["vir"] and p["vir"] and abs(p["montant"] + o["montant"]) <= .03 * abs(o["montant"])]
        if proches:
            p = min(proches, key=lambda p: abs(p["montant"] + o["montant"]))
            internes |= {o["id"], p["id"]}
    for o in ops:
        o["cat"] = o["categorie"] or regles.get(o["cle"])
        if not o["cat"] and o["id"] in internes:
            o["cat"] = "Virement interne"
        if not o["cat"]:
            o["cat"] = categorie_auto(o["libelle"], o["montant"] > 0)
    par_id = {o["id"]: o for o in ops}
    for o in ops:
        d = par_id.get(o["rembourse"])
        o["rembourse"] = d["id"] if d else None  # la dépense a pu disparaître
        if d:
            o["cat"], o["rembourse_nom"] = d["cat"], nom_lisible(d["libelle"], d["montant"])
        o["entier"], o["montant"] = o["montant"], ma_part(o["montant"], parts.get(o["compte"], 100))
    for o in ops:
        if o["rembourse"]:
            par_id[o["rembourse"]]["recu"] = par_id[o["rembourse"]].get("recu", 0) + o["montant"]
    return ops


def remboursables(db, ident):
    """Dépenses qu'une rentrée peut rembourser : les six mois d'avant, celles d'un montant suffisant d'abord."""
    ops = charger(db)
    r = next((o for o in ops if o["id"] == ident and o["montant"] > 0), None)
    if not r:
        return []
    l = [o for o in ops if o["montant"] < 0 and o["cat"] not in HORS_DEPENSES and 0 <= (r["jour"] - o["jour"]).days <= 183]
    l.sort(key=lambda o: (-o["montant"] - o.get("recu", 0) < r["montant"], (r["jour"] - o["jour"]).days))
    noms = noms_courts(lire_comptes(db))
    return [ligne(o, noms) for o in l[:60]]


def _mensuel(groupe):
    """Vrai si les opérations (triées par date) reviennent environ une fois par mois."""
    if len(groupe) < 3:
        return False
    fins = groupe[-4:]
    ecarts = [(b["jour"] - a["jour"]).days for a, b in zip(fins, fins[1:])]
    if not all(24 <= e <= 38 or 50 <= e <= 68 for e in ecarts):  # le cas courant, écarté avant tout calcul
        return False
    m = statistics.median(abs(o["montant"]) for o in groupe)
    # Un seul mois sauté (geste commercial, prélèvement décalé) est toléré si les montants sont quasi identiques.
    if len(groupe) >= 4 and sum(50 <= e <= 68 for e in ecarts[-3:]) == 1:
        return (all(24 <= e <= 38 or 50 <= e <= 68 for e in ecarts[-3:])
                and all(abs(abs(o["montant"]) - m) <= max(50, m * .06) for o in groupe[-4:]))
    return (all(24 <= e <= 38 for e in ecarts[-3:])
            and all(abs(abs(o["montant"]) - m) <= max(300, m * 0.25) for o in groupe[-3:]))


def _espace(groupe):
    """Nombre de mois entre deux paiements : 3, 6 ou 12, sinon None. Un trimestre se confirme sur trois paiements, une année sur deux."""
    fins = groupe[-4:]
    ecarts = [(b["jour"] - a["jour"]).days for a, b in zip(fins, fins[1:])]
    pas = next((p for p, mini, maxi, n in ((3, 80, 102, 2), (6, 170, 196, 2), (12, 350, 381, 1)) if len(ecarts) >= n and all(mini <= e <= maxi for e in ecarts)), None)
    if not pas:
        return None
    # Un prélèvement peut varier (eau, assurance) ; deux achats par carte à un an d'écart doivent être presque identiques.
    ecart = .3 if PRELEVE.search(simplifier(groupe[-1]["libelle"])) else .06
    m = statistics.median(abs(o["montant"]) for o in groupe[-4:])
    return pas if all(abs(abs(o["montant"]) - m) <= max(50, m * ecart) for o in groupe[-4:]) else None


PRELEVE = re.compile(r"\bPRLV\b|PRELEV|COTISATION|ECHEANCE")


class Groupes:
    """Les opérations par compte, marchand et sens, de la plus ancienne à la plus récente.

    Triées une seule fois : revenir à une date passée ne demande que de couper chaque liste, sans tout regrouper."""
    def __init__(self, ops):
        groupes = defaultdict(list)
        for o in reversed(ops):
            if o["cat"] != "Virement interne":
                groupes[o["compte"], o["cle"], o["montant"] > 0].append(o)
        self.l = []
        for g in groupes.values():
            montants = defaultdict(list)
            for o in g:
                montants[o["montant"]].append(o)
            self.l.append(((g, [o["jour"] for o in g]), [(s, [o["jour"] for o in s]) for s in montants.values() if len(s) > 1]))

    def jusqua(self, t, tout=False):
        for (g, jours), montants in self.l:
            n = len(g) if tout else bisect_right(jours, t)
            # Rien depuis plus d'un an et vingt jours : terminé, même pour un paiement annuel.
            if n > 1 and (t - jours[n - 1]).days <= 387:
                yield g[:n], (s[:k] for s, j in montants if (k := len(s) if tout else bisect_right(j, t)) > 1)


def regulieres(ops, aujourdhui, groupes=None):
    """Les paiements qui reviennent. Avec « groupes », seulement ce qui était connu ce jour-là."""
    trouves = []
    for g, montants in (groupes or Groupes(ops)).jusqua(aujourdhui, tout=not groupes):
        if _mensuel(g):
            trouves.append((g, 1))
        elif pas := _espace(g):
            trouves.append((g, pas))
        else:  # même marchand, plusieurs paiements différents chaque mois
            for s in montants:
                pas = 1 if _mensuel(s) else _espace(s) if PRELEVE.search(simplifier(s[-1]["libelle"])) else None
                if pas:
                    trouves.append((s, pas))
    res = []
    for g, pas in trouves:
        d = g[-1]
        prochain = ajouter_mois(d["jour"], pas)
        if (aujourdhui - prochain).days > (10 if pas == 1 else 20):
            continue  # terminé ou résilié
        res.append({"cle": d["cle"], "nom": nom_lisible(d["libelle"], d["montant"]), "compte": d["compte"],
                    "cat": d["cat"], "montant": d["montant"], "avant": g[-2]["montant"], "pas": pas,
                    "dernier": d["date"], "prochain": max(prochain, aujourdhui).isoformat(),
                    "ids": [o["id"] for o in g]})
    return sorted(res, key=lambda r: r["prochain"])


FRAIS = [("inactivite", r"INACTIVIT"), ("decouvert", r"AGIOS|INT[EÉ]R[EÊ]TS? D[EÉ]BITEUR|COMMISSIONS? D.?INTERVENTION|FRAIS .*(REJET|D[EÉ]COUVERT|D[EÉ]PASSEMENT)"),
         ("etranger", r"FRAIS .*(HORS ZONE|[EÉ]TRANGER|CHANGE|DEVISE)"), ("cotisation", r"COTIS\w* .*(SOBRIO|JAZZ|CARTE|\bCB\b|VISA|MASTERCARD|COMPTE|BANCAIRE)|FRAIS (DE )?TENUE")]


def frais_banque(ops, noms, auj):
    """Ce que les banques ont prélevé en frais depuis un an, remboursements déduits."""
    t = defaultdict(lambda: [0, 0])
    for o in ops:
        if not 0 <= (auj - o["jour"]).days < 365:
            continue
        genre = next((g for g, motif in FRAIS if re.search(motif, o["libelle"].upper())), None)
        if genre:
            x = t[genre, noms.get(o["compte"], "")]
            x[0], x[1] = x[0] - o["montant"], x[1] + (o["montant"] < 0)
    l = [{"genre": g, "compte": c, "total": x[0], "n": x[1]} for (g, c), x in t.items() if x[0] > 0]
    return {"total": sum(x["total"] for x in l), "detail": sorted(l, key=lambda x: -x["total"])}


def doubles(ops, ids_reg, auj):
    """Même marchand, même montant, même compte, à deux jours près : peut-être débité deux fois."""
    vus, res = {}, []
    for o in reversed(ops):
        if o["montant"] > -1000 or o["cat"] in HORS_DEPENSES or o["id"] in ids_reg or not 0 <= (auj - o["jour"]).days <= 16:
            continue
        k = o["compte"], o["cle"], o["montant"]
        if k in vus and (o["jour"] - vus[k]).days <= 2:
            res.append(o)
        vus[k] = o["jour"]
    return res


def _rythme(ops, reg, courants, t):
    """Rentrées et dépenses non régulières par jour : moyenne des six derniers blocs de 30 jours connus à la date t."""
    ids = {i for r in reg for i in r["ids"]}
    utiles = [o for o in ops if o["jour"] <= t and o["compte"] in courants]
    n = min(6, (t - min((o["jour"] for o in utiles), default=t)).days // 30)
    if not n:
        return 0, 0
    l = [o["montant"] for o in utiles if (t - o["jour"]).days < 30 * n and o["id"] not in ids and o["cat"] not in HORS_DEPENSES]
    return sum(m for m in l if m > 0) / (30 * n), -sum(m for m in l if m < 0) / (30 * n)


def _echeances(reg, courants, t, jours):
    return [(d, r) for r in reg if r["compte"] in courants for n in range(5)
            if (d := ajouter_mois(date.fromisoformat(r["prochain"]), n * r["pas"])) <= t + timedelta(days=jours)]


def erreurs_passees(ops, courants, auj, groupes=None):
    """Rejoue la prévision chaque semaine passée, avec ce qui était connu alors : {horizon: [écarts absolus]}.

    Des sommes cumulées évitent de relire tout l'historique à chaque semaine rejouée."""
    res = {30: [], 60: [], 90: []}
    connues = [o for o in reversed(ops) if o["compte"] in courants]
    if not connues:
        return res
    debut, groupes = connues[0]["jour"], groupes or Groupes(ops)
    utiles = [o for o in connues if o["cat"] not in HORS_DEPENSES]
    jours, par_id, plus, moins = [o["jour"] for o in utiles], {o["id"]: o for o in utiles}, [0], [0]
    for o in utiles:
        plus.append(plus[-1] + max(0, o["montant"]))
        moins.append(moins[-1] - min(0, o["montant"]))
    for k in range(30, min(400, (auj - debut).days - 90), 7):
        t = auj - timedelta(days=k)
        reg = [r for r in regulieres(None, t, groupes) if r["cat"] not in HORS_DEPENSES]
        fin, n = bisect_right(jours, t), min(6, (t - debut).days // 30)
        i = bisect_right(jours, t - timedelta(days=30 * n))
        entre, sort = plus[fin] - plus[i], moins[fin] - moins[i]
        for ident in {x for r in reg for x in r["ids"]}:
            o = par_id.get(ident)
            if o and (t - o["jour"]).days < 30 * n:
                entre, sort = entre - max(0, o["montant"]), sort + min(0, o["montant"])
        rythme = (entre - sort) / (30 * n) if n else 0
        for h in res:
            if k >= h:
                j = bisect_right(jours, t + timedelta(days=h))
                reel = plus[j] - plus[fin] - moins[j] + moins[fin]
                res[h].append(abs(sum(r["montant"] for _, r in _echeances(reg, courants, t, h)) + rythme * h - reel))
    return res


def marges(erreurs, mouvements):
    """Demi-largeur à 30, 60 et 90 jours : le pire écart déjà vu plus un quart, sans descendre sous les trois quarts des mouvements
    habituels. Une largeur plus fine (8 cas sur 10 du passé) ne contenait en fait la suite qu'une fois sur deux."""
    res, avant = [], 0
    for h in (30, 60, 90):
        avant = max(avant, 1.25 * max(erreurs[h], default=0), .75 * mouvements * h / 30)
        res.append(avant)
    return res


def previsions(solde, ops, reg, courants, auj, jours=91, groupes=None):
    """Solde des comptes courants sur trois mois : paiements réguliers à leur date, le reste au rythme des six derniers mois."""
    plus, moins = _rythme(ops, reg, courants, auj)
    erreurs = erreurs_passees(ops, courants, auj, groupes)
    m = [0] + marges(erreurs, 30 * (plus + moins))
    prevus, evts = defaultdict(int), []
    for d, r in _echeances(reg, courants, auj, jours):
        prevus[d] += r["montant"]
        evts.append([d.isoformat(), r["nom"], r["montant"]])
    s, pts = float(solde), []
    for n in range(jours + 1):
        d = auj + timedelta(days=n)
        s += prevus[d] + (plus - moins if n else 0)
        k = min(2, n // 30)
        e = m[k] + (m[k + 1] - m[k]) * min(1, (n - 30 * k) / 30)
        pts.append([d.isoformat(), round(s), round(s - e), round(s + e)])
    return {"pts": pts, "variables": round(plus * 30.44), "rythme": round(moins * 30.44), "evenements": sorted(evts),
            "essais": len(erreurs[30])}


def _socle(db, auj):
    """Tout ce qui ne dépend pas du mois affiché : gardé en mémoire, pour que changer de mois soit immédiat."""
    comptes = lire_comptes(db, auj)
    ops = charger(db)
    bilan, groupes = nettes(ops), Groupes(ops)
    reg = regulieres(ops, auj)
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
    for o in ops:
        age = (auj - o["jour"]).days
        if (0 <= age < 56 and o["compte"] in courants and o["montant"] < 0
                and o["id"] not in ids_reg and o["cat"] not in HORS_DEPENSES):
            semaines[age // 7] -= o["montant"]
    rythme = statistics.median(semaines) / 7

    # Courbe : passé reconstruit depuis le solde actuel, futur estimé.
    mouvements = defaultdict(int)
    for o in ops:
        if o["compte"] in courants:
            mouvements[o["jour"]] += o["montant"]
    passe, s, j = [], solde, auj
    debut = max(auj - timedelta(days=30), min((o["jour"] for o in ops), default=auj))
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
    for o in ops:
        if (auj - o["jour"]).days > 21:
            break
        if o["montant"] < -5000 and o["id"] not in ids_reg and o["cat"] not in HORS_DEPENSES:
            autres = [-p["montant"] for p in ops if p["cat"] == o["cat"] and p["montant"] < 0 and p["id"] != o["id"]]
            if len(autres) >= 5 and -o["montant"] > 3 * statistics.median(autres):
                alertes.append({"niveau": "info", "titre": "Dépense inhabituelle", "type": "inhabituel",
                                "nom": nom_lisible(o["libelle"], o["montant"]), "montant": -o["montant"], "date": o["date"]})
    for o in doubles(ops, ids_reg, auj):
        alertes.append({"niveau": "info", "titre": "Payé deux fois ?", "type": "double", "nom": nom_lisible(o["libelle"], o["montant"]), "montant": -o["montant"], "date": o["date"]})
    for c in comptes:
        if c["source"] in ("manuel", "web") and c["solde_date"] and (auj - date.fromisoformat(c["solde_date"])).days > (365 if c["type"] == "bien" else 35):
            alertes.append({"niveau": "info", "titre": f"{c['titre']} : solde à actualiser", "type": "ancien",
                            "date": c["solde_date"]})
    finies = {r["id"] for r in db.execute("SELECT * FROM sessions") if r["fin"][:10] <= auj.isoformat()}  # déjà signalées plus bas
    for c in comptes:
        if c["source"] == "sync" and c["maj"] and c["session"] not in finies and (auj - date.fromisoformat(c["maj"][:10])).days > 3:
            alertes.append({"niveau": "attention", "titre": f"{noms_courts([c])[c['id']]} ne se met plus à jour", "type": "panne", "date": c["maj"][:10]})
    for c in comptes:
        if c["devise"] != "EUR" and c["origine"] is not None and c["solde"] is None:
            alertes.append({"niveau": "attention", "titre": f"{c['titre']} : taux de change manquant", "type": "change", "devise": c["devise"], "date": auj.isoformat()})
    for ses in db.execute("SELECT * FROM sessions"):
        reste = (date.fromisoformat(ses["fin"][:10]) - auj).days
        if reste <= 14:
            alertes.append({"niveau": "attention", "titre": f"{ses['banque']} : accès à renouveler",
                            "type": "session", "date": ses["fin"][:10]})

    noms = noms_courts(comptes)
    ess, trier = essentiel(bilan, auj), a_trier(ops, ajouter_mois(auj, -12))
    frais = frais_banque(ops, noms, auj)
    patrimoine = defaultdict(int)
    for c in comptes:
        patrimoine[c["type"]] += c["solde"] or 0
    par_mois = defaultdict(list)
    for o in ops:
        par_mois[o["date"][:7]].append(o)
    return {"ops": ops, "bilan": bilan, "noms": noms, "par_mois": par_mois, "etat": {
        "aujourdhui": auj.isoformat(), "comptes": comptes, "categories": CATEGORIES,
        "patrimoine": {"total": sum(patrimoine.values()), **patrimoine},
        "vie": {"possible": bool(courants), "solde": solde, "charges": charges, "reste": solde - charges,
                "jours": jours, "par_jour": round((solde - charges) / jours), "horizon": horizon.isoformat(),
                "rentree": principale["nom"] if principale else None, "rythme": round(rythme),
                "a_venir": [{k: r[k] for k in ("nom", "montant", "prochain", "cat")} for r in a_venir]},
        "courbe": {"passe": passe, "futur": futur} if courants else None,
        "previsions": previsions(solde, ops, reg, courants, auj, groupes=groupes) if courants else None, "frais_banque": frais,
        "regulieres": [{k: v for k, v in r.items() if k != "ids"} for r in reg],
        "alertes": alertes,
        "budgets": dict(db.execute("SELECT categorie, montant FROM budgets").fetchall()),
        "objectifs": objectifs(db, auj),
        "historique": [[r[0], r[1]] for r in db.execute("SELECT jour, total FROM historique ORDER BY jour")],
        "historique_types": historique_types(db),
        "essentiel": ess, "trier": trier, "conseils": ([{"type": "frais", "an": frais["total"]}] if frais["total"] >= 1000 else []) + conseils(comptes, ess, trier, reg, solde), "groupes": GROUPES}}


def historique_types(db):
    """{type: [[jour, total]…]}, pour la courbe par type d'avoir. Un type absent un jour donné vaut 0 ce jour-là."""
    jours, t = [], defaultdict(dict)
    for j, g, v in db.execute("SELECT jour, type, total FROM historique_types ORDER BY jour"):
        if not jours or jours[-1] != j:
            jours.append(j)
        t[g][j] = v
    return {"jours": jours, "types": {g: [x.get(j, 0) for j in jours] for g, x in t.items()}}


def etat(db, mois=None, aujourdhui=None):
    auj = aujourdhui or date.today()
    s = _retenir(db, ("socle", auj), lambda: _socle(db, auj))
    ops, bilan = s["ops"], s["bilan"]

    # Mois affiché
    tous_mois = sorted(s["par_mois"], reverse=True)
    mois = mois if mois in tous_mois else (auj.isoformat()[:7] if auj.isoformat()[:7] in tous_mois
                                           else (tous_mois[0] if tous_mois else auj.isoformat()[:7]))
    en_cours = mois == auj.isoformat()[:7]
    limite = auj.day if en_cours else 31

    def par_categorie(m, jusqua):
        t = defaultdict(int)
        for o in bilan:
            if o["date"][:7] == m and o["jour"].day <= jusqua and o["cat"] not in HORS_DEPENSES:
                if o["montant"] < 0 or o["cat"] != "Revenus":
                    t[o["cat"]] -= o["montant"]  # un remboursement réduit la dépense
        return t

    ce_mois = par_categorie(mois, limite)
    premier = date.fromisoformat(mois + "-01")
    precedents = [ajouter_mois(premier, -n).isoformat()[:7] for n in (1, 2, 3)]
    precedents = [m for m in precedents if m in tous_mois and m != tous_mois[-1]]
    refs = [par_categorie(m, limite) for m in precedents]
    cats = [{"nom": c, "total": v,
             "habitude": round(sum(r[c] for r in refs) / len(refs)) if refs else None}
            for c, v in sorted(ce_mois.items(), key=lambda x: -x[1]) if v > 0]
    revenus = sum(o["montant"] for o in bilan
                  if o["date"][:7] == mois and o["cat"] == "Revenus" and o["montant"] > 0)

    return s["etat"] | {
        "mois": mois, "tous_mois": tous_mois, "en_cours": en_cours, "depenses": cats, "revenus": revenus,
        "total": sum(c["total"] for c in cats), "rythme_mois": rythme_du_mois(bilan, mois, auj),
        "habitude": round(sum(v for r in refs for v in r.values() if v > 0) / len(refs)) if refs else None,
        "operations": [ligne(o, s["noms"]) for o in s["par_mois"].get(mois, ())]}


def rythme_du_mois(ops, mois, auj):
    """Dépenses cumulées jour par jour : le mois affiché, et la moyenne des trois mois complets d'avant.

    « prevu » : où finira le mois en cours s'il suit, à partir d'aujourd'hui, le même chemin que d'habitude."""
    premier = date.fromisoformat(mois + "-01")
    connus = {o["date"][:7] for o in ops}
    avant = [m for n in (1, 2, 3) if (m := ajouter_mois(premier, -n).isoformat()[:7]) in connus]
    avant = [m for m in avant if m != min(connus)]  # le tout premier mois est souvent incomplet

    def cumul(m):
        jours = [0] * 31
        for o in ops:
            if o["date"][:7] == m and o["cat"] not in HORS_DEPENSES and (o["montant"] < 0 or o["cat"] != "Revenus"):
                jours[o["jour"].day - 1] -= o["montant"]
        for n in range(1, 31):
            jours[n] += jours[n - 1]
        return jours
    nb = calendar.monthrange(premier.year, premier.month)[1]
    fin = auj.day if mois == auj.isoformat()[:7] else nb
    lui, refs = cumul(mois), [cumul(m) for m in avant]
    # Un mois plus court que celui de référence finit au même total : le dernier jour prend tout ce qui suit.
    habitude = [round(sum(r[n] for r in refs) / len(refs)) for n in range(nb - 1)] + [round(sum(r[30] for r in refs) / len(refs))] if refs else None
    return {"jours": lui[:fin], "habitude": habitude, "nb": nb,
            "prevu": lui[fin - 1] + max(0, habitude[-1] - habitude[fin - 1]) if habitude and fin < nb else None}


def objectifs(db, auj):
    res = []
    for r in db.execute("SELECT * FROM objectifs ORDER BY echeance"):
        reste, mois = max(0, r["cible"] - r["deja"]), max(1, round((date.fromisoformat(r["echeance"]) - auj).days / 30.44))
        res.append(dict(r) | {"reste": reste, "mois": mois, "par_mois": round(reste / mois)})
    return res


def essentiel(ops, auj):
    """Dépenses et capacité d'épargne moyennes des mois complets récents (6 au plus)."""
    premier = ops[-1]["date"][:7] if ops else ""
    mois = [m for n in range(1, 7) if (m := ajouter_mois(auj.replace(day=1), -n).isoformat()[:7]) > premier]
    if not mois:
        return None
    t = defaultdict(int)
    for o in ops:
        if o["date"][:7] in mois and o["cat"] not in HORS_DEPENSES:
            t["revenus" if o["cat"] == "Revenus" and o["montant"] > 0 else "depenses"] += o["montant"]
            if o["cat"] in GROUPES["Essentiel"]:
                t["essentiel"] -= o["montant"]
    return {"mois": len(mois), "revenus": round(t["revenus"] / len(mois)), "depenses": round(-t["depenses"] / len(mois)),
            "essentiel": round(t["essentiel"] / len(mois))}


def a_trier(ops, depuis):
    """Marchands non reconnus, du plus gros au plus petit, et part de l'argent sorti qu'ils représentent."""
    g, sorti = defaultdict(lambda: [0, 0, []]), 0
    for o in ops:
        if o["jour"] >= depuis and o["montant"] < 0:
            sorti -= o["montant"]
            if o["cat"] == "Autres":
                x = g[o["cle"]]
                x[0], x[1] = x[0] + 1, x[1] - o["montant"]
                if len(x[2]) < 3:
                    x[2].append([o["date"], o["libelle"], o["montant"]])
    l = [{"cle": k, "n": v[0], "total": v[1], "exemples": v[2], "nom": nom_lisible(v[2][0][1])} for k, v in sorted(g.items(), key=lambda x: -x[1][1])]
    return {"n": len(l), "total": sum(x["total"] for x in l), "part": sum(x["total"] for x in l) / sorti if sorti else 0, "marchands": l[:60]}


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


def sens_de(o):
    return "interne" if o["cat"] in HORS_DEPENSES else "entre" if o["montant"] > 0 else "sort"


def chercher(db, q="", cat="", limite=1000, sens="", periode="", aujourdhui=None):
    """Cherche dans tout l'historique, par mots (sans accents) et par montant.

    cat : une ou plusieurs catégories séparées par « | ». periode : « 2026-12 », ou un nombre de mois, celui en cours compris.
    « mois » donne le total de chacun des 12 derniers mois, quelle que soit la période : c'est la courbe du suivi."""
    ce_mois = (aujourdhui or date.today()).replace(day=1)
    cats = {c for c in cat.split("|") if c}
    if re.fullmatch(r"\d{4}-\d\d", periode):
        dedans = lambda m: m == periode
    elif periode:
        debut = ajouter_mois(ce_mois, 1 - min(120, max(1, int(periode)))).isoformat()[:7]
        dedans = lambda m: m >= debut
    else:
        dedans = lambda m: True
    comptes = lire_comptes(db)
    mots, noms, bruts = simplifier(q).split(), noms_courts(comptes), {c["id"]: c["nom"] for c in comptes}
    trouves, par_mois, premier = [], defaultdict(int), None
    for o in charger(db):
        premier = min(premier or o["date"][:7], o["date"][:7])
        if cats and o["cat"] not in cats or sens and sens != sens_de(o):
            continue
        t = simplifier(f"{o['libelle']} {o['cat']} {nom_lisible(o['libelle'], o['montant'])} {noms.get(o['compte'], '')} {bruts.get(o['compte'], '')} {o['date']} {abs(o['montant']) / 100:.2f} {abs(o['entier']) / 100:.2f} {o['note'] or ''}".replace(".", ","))
        if all(m.replace(".", ",") in t for m in mots):
            par_mois[o["date"][:7]] += o["montant"]
            if dedans(o["date"][:7]):
                trouves.append(o)
    mois = [m for m in (ajouter_mois(ce_mois, -n).isoformat()[:7] for n in range(11, -1, -1)) if premier and m >= premier]
    return {"mois": [[m, par_mois[m]] for m in mois], "n": len(trouves), "entre": sum(o["montant"] for o in trouves if o["montant"] > 0), "sort": -sum(o["montant"] for o in trouves if o["montant"] < 0),
            "operations": [ligne(o, noms) for o in trouves[:limite]]}


def annee(db, an=None, aujourdhui=None):
    """Bilan d'une année, comparé à la précédente sur la même période (du 1er janvier au même jour)."""
    auj = aujourdhui or date.today()
    ops = [o for o in nettes(charger(db)) if o["jour"] <= auj]
    ans = sorted({o["jour"].year for o in ops}, reverse=True)
    if not ans:
        return {"annees": []}
    an = an if an in ans else ans[0]
    fin = (auj.month, auj.day) if an == auj.year else (12, 31)
    debut = min(o["jour"] for o in ops)

    def bilan(a):
        rev, cats, noms, mois = 0, defaultdict(int), defaultdict(lambda: [0, 0]), {m: [0, 0] for m in range(1, 13)}
        for o in ops:
            j = o["jour"]
            if j.year != a or (j.month, j.day) > fin or o["cat"] in HORS_DEPENSES:
                continue
            if o["cat"] == "Revenus" and o["montant"] > 0:
                rev += o["montant"]
                mois[j.month][0] += o["montant"]
            else:
                cats[o["cat"]] -= o["montant"]
                mois[j.month][1] -= o["montant"]
                if o["montant"] < 0:
                    x = noms[nom_lisible(o["libelle"], o["montant"])]
                    x[0], x[1] = x[0] + 1, x[1] - o["montant"]
        return rev, cats, noms, mois

    rev, cats, noms, mois = bilan(an)
    # On ne compare qu'à une année connue depuis son début, sinon l'écart ne voudrait rien dire.
    avant = bilan(an - 1) if debut <= date(an - 1, 1, 7) else None
    dernier = fin[0]
    premier = debut.month if debut.year == an else 1
    return {"annees": ans, "an": an, "en_cours": an == auj.year, "revenus": rev, "depenses": sum(cats.values()),
            "avant": {"revenus": avant[0], "depenses": sum(avant[1].values())} if avant else None,
            "categories": [{"nom": c, "total": v, "avant": avant[1][c] if avant else None} for c, v in sorted(cats.items(), key=lambda x: -x[1]) if v > 0],
            "marchands": [{"nom": n, "n": x[0], "total": x[1]} for n, x in sorted(noms.items(), key=lambda x: -x[1][1])[:8]],
            "mois": [[f"{an}-{m:02d}", *mois[m]] for m in range(premier, dernier + 1)]}


def ligne(o, noms):
    return {"id": o["id"], "date": o["date"], "libelle": o["libelle"], "nom": nom_lisible(o["libelle"], o["montant"]), "montant": o["montant"], "cat": o["cat"], "compte": noms.get(o["compte"], ""), "cle": o["cle"],
            **({"entier": o["entier"]} if o["entier"] != o["montant"] else {}), **({"note": o["note"]} if o["note"] else {}), **({"origine": o["origine"], "devise": o["devise"]} if "devise" in o else {}),
            **({"rembourse": o["rembourse_nom"]} if o["rembourse"] else {}), **({"recu": o["recu"]} if o.get("recu") else {})}


def flux(db, periode="mois", mois=None, aujourdhui=None):
    """D'où vient l'argent, où il va. Entrées et sorties s'équilibrent toujours au centime près."""
    auj = aujourdhui or date.today()
    ops = nettes(charger(db))
    courants = {r[0] for r in db.execute("SELECT id FROM comptes WHERE type='courant'")}
    ops = [o for o in ops if o["compte"] in courants and o["jour"] <= auj]
    if periode == "mois":
        debut = date.fromisoformat((mois or auj.isoformat()[:7]) + "-01")
        fin = min(auj, ajouter_mois(debut) - timedelta(days=1))
    else:
        debut, fin = ajouter_mois(auj.replace(day=1), 1 - int(periode)), auj
    choisis = [o for o in ops if debut <= o["jour"] <= fin]
    sources, cats, epargne = defaultdict(int), defaultdict(int), 0
    for o in choisis:
        if o["cat"] in HORS_DEPENSES:
            epargne -= o["montant"]
        elif o["cat"] == "Revenus" and o["montant"] > 0:
            sources[nom_lisible(o["libelle"], o["montant"])] += o["montant"]
        else:
            cats[o["cat"]] -= o["montant"]
    rembourse = -sum(v for v in cats.values() if v < 0)
    tri = sorted(sources.items(), key=lambda x: -x[1])
    entrees = [{"nom": n, "total": v} for n, v in tri[:5]]
    if tri[5:]:
        entrees.append({"nom": f"{len(tri) - 5} autres rentrées", "total": sum(v for _, v in tri[5:])})
    revenus = sum(sources.values())
    if rembourse:
        entrees.append({"nom": "Remboursements", "total": rembourse})
    if epargne < 0:
        entrees.append({"nom": "Repris sur l'épargne", "total": -epargne})
    groupes = []
    for g, noms in GROUPES.items():
        l = sorted(({"nom": c, "total": cats[c]} for c in noms if cats.get(c, 0) > 0), key=lambda c: -c["total"])
        if l:
            groupes.append({"nom": g, "total": sum(c["total"] for c in l), "cats": l})
    depenses = sum(g["total"] for g in groupes)
    if epargne > 0:
        groupes.append({"nom": "Épargne", "total": epargne, "cats": [{"nom": "Mis de côté", "total": epargne}]})
    ecart = sum(e["total"] for e in entrees) - depenses - max(0, epargne)
    if ecart > 0:
        groupes.append({"nom": "Reste", "total": ecart, "cats": [{"nom": "Resté sur tes comptes", "total": ecart}]})
    elif ecart < 0:
        entrees.append({"nom": "Pris sur tes comptes", "total": -ecart})

    par_mois = defaultdict(lambda: [0, 0])
    limite = ajouter_mois(auj.replace(day=1), -11)
    for o in ops:
        if o["jour"] >= limite and o["cat"] not in HORS_DEPENSES:
            entre = o["cat"] == "Revenus" and o["montant"] > 0
            par_mois[o["date"][:7]][0 if entre else 1] += o["montant"] if entre else -o["montant"]
    marchands = defaultdict(int)
    for o in choisis:
        if o["cat"] not in HORS_DEPENSES and o["montant"] < 0:
            marchands[nom_lisible(o["libelle"], o["montant"])] -= o["montant"]
    return {"debut": debut.isoformat(), "fin": fin.isoformat(), "entrees": entrees, "groupes": groupes,
            "revenus": revenus, "depenses": depenses - rembourse, "epargne": epargne,
            "mois": [[m, *v] for m, v in sorted(par_mois.items())],
            "marchands": [{"nom": k, "total": v} for k, v in sorted(marchands.items(), key=lambda x: -x[1])[:8]]}
