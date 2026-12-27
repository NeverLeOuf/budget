"""L'argent, sans virgule flottante : des centimes entiers, et des décimales exactes pour lire, convertir et arrondir.

Un seul arrondi dans toute l'app : au centime le plus proche, la moitié s'éloignant de zéro, comme sur un relevé."""
import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

MAXI = 10 ** 13  # 100 milliards d'euros en centimes : au-delà, c'est une erreur de lecture. Reste exact en JavaScript.


def entier(x):
    """Décimale exacte -> entier le plus proche."""
    return int(Decimal(x).quantize(Decimal(1), ROUND_HALF_UP))


def decimale(v, milliers=True):
    """Lit un nombre écrit par une personne, une banque ou un tableur. Lève ValueError si l'écriture est douteuse.

    « 1 234,56 », « 1.234,56 », « 1,234.56 », « −12,30 », « 12,30- » et « (12,30) » sont compris.
    milliers : un séparateur unique suivi de trois chiffres (« 1.250 ») sépare des milliers. C'est vrai d'un montant, pas d'une quantité."""
    if isinstance(v, bool) or v is None:
        raise ValueError("montant absent")
    if isinstance(v, (int, float, Decimal)):
        t = str(v)
    else:
        t = re.sub(r"[^\d,.\-+()]", "", str(v).replace("−", "-").replace("–", "-"))
        negatif = False
        if t.startswith("(") and t.endswith(")"):  # écriture comptable
            negatif, t = True, t[1:-1]
        if t.endswith("-"):
            negatif, t = True, t[:-1]
        if t[:1] in ("+", "-"):
            negatif, t = negatif or t[0] == "-", t[1:]
        if not re.fullmatch(r"[\d.,]*\d[\d.,]*", t):
            raise ValueError(f"montant illisible : {v!r}")
        if "," in t and "." in t:  # le dernier séparateur est celui des décimales
            groupe, virgule = (".", ",") if t.rfind(",") > t.rfind(".") else (",", ".")
            if t.count(virgule) > 1:
                raise ValueError(f"montant illisible : {v!r}")
            t = t.replace(groupe, "").replace(virgule, ".")
        elif len(re.findall(r"[.,]", t)) > 1 or milliers and re.fullmatch(r"[1-9]\d{0,2}[.,]\d{3}", t):
            if not re.fullmatch(r"\d{1,3}([.,]\d{3})+", t):
                raise ValueError(f"montant illisible : {v!r}")
            t = re.sub(r"[.,]", "", t)
        t = ("-" if negatif else "") + t.replace(",", ".")
    try:
        d = Decimal(t)
    except InvalidOperation:
        raise ValueError(f"montant illisible : {v!r}")
    if not d.is_finite():
        raise ValueError("montant infini")
    return d


def centimes(v, milliers=True):
    c = entier(decimale(v, milliers) * 100)
    if abs(c) > MAXI:
        raise ValueError("montant trop grand")
    return c


def part(c, pourcent):
    """Ta part d'un montant en centimes ; un compte à 100 % ne change pas."""
    return c if c is None or pourcent == 100 else entier(Decimal(c * pourcent) / 100)


def convertir(c, taux):
    """Centimes d'une devise -> centimes d'euro. taux : ce que vaut 1 € dans cette devise, comme le publie la BCE."""
    return entier(Decimal(c) / Decimal(taux))
