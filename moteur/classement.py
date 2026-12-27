"""Reconnaître une opération : marchand, nom lisible, catégorie. Des fonctions pures, sans base ni réseau."""
import re
import unicodedata
from functools import lru_cache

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


@lru_cache(maxsize=GARDES)
def categorie_auto(libelle, rentree):
    """La catégorie devinée d'après le libellé seul."""
    t = simplifier(libelle)
    cat = next((c for c, m in MOTS if m.search(t)), None)
    if cat in ENSEIGNES and rentree and VIREMENT.search(t) and not PAR_CARTE.match(t):
        cat = "Revenus"
    return cat or ("Revenus" if rentree else "Autres")


@lru_cache(maxsize=GARDES)
def parle_de_virement(libelle):
    return bool(re.search(r"\bVIR", simplifier(libelle)))


def sens_de(o):
    return "interne" if o["cat"] in HORS_DEPENSES else "entre" if o["montant"] > 0 else "sort"
