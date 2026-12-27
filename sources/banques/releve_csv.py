"""Import d'un relevé CSV téléchargé depuis le site d'une banque : la solution de secours, sans connexion."""
import csv
import io
from datetime import datetime

import devises
from argent import centimes
from moteur.classement import simplifier
from sources.contrat import Erreur


def _date(t):
    t = t.strip()[:10]
    for f in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y", "%d.%m.%Y"):
        try:
            return datetime.strptime(t, f).date().isoformat()
        except ValueError:
            pass
    try:
        return datetime.strptime(t, "%d/%m/%y").date().isoformat()
    except ValueError:
        return None


def lire_csv(octets):
    """(opérations, lignes illisibles, devise ou None). Reconnaît les colonnes d'après leurs titres (SG, BoursoBank, Fortuneo, Revolut et proches)."""
    try:
        texte = octets.decode("utf-8-sig")
    except UnicodeDecodeError:
        texte = octets.decode("cp1252", errors="replace")
    sep = max(";\t,", key=lambda s: sum(l.count(s) for l in texte.splitlines()[:20]))
    lignes = list(csv.reader(io.StringIO(texte), delimiter=sep))
    for i, l in enumerate(lignes[:30]):
        t = [simplifier(c).strip() for c in l]

        def trouver(*mots):
            return next((n for m in mots for n, c in enumerate(t) if m in c), None)
        jour = trouver("DATEOP", "DATE OP", "DATE DE L", "DATE")
        lib = trouver("DETAIL", "LIBELLE", "LABEL", "DESCRIPTION")
        montant, debit, credit = trouver("MONTANT", "AMOUNT"), trouver("DEBIT"), trouver("CREDIT")
        monnaie = trouver("DEVISE", "CURRENCY")
        if jour is not None and lib is not None and (montant is not None or None not in (debit, credit)):
            break
    else:
        raise Erreur("Je ne reconnais pas les colonnes : il faut une date, un libellé et un montant.")
    ops, ignorees, vues = [], 0, set()
    for l in lignes[i + 1:]:
        if not any(c.strip() for c in l):
            continue
        try:
            d = _date(l[jour])
            if montant is not None:
                m = centimes(l[montant])
            elif l[debit].strip():
                m = -abs(centimes(l[debit]))
            else:
                m = abs(centimes(l[credit]))
            if not d:
                raise ValueError
            ops.append((d, l[lib], m))
            if monnaie is not None and monnaie < len(l) and (code := devises.normaliser(l[monnaie])):
                vues.add(code)
        except (ValueError, IndexError):
            ignorees += 1
    if not ops:
        raise Erreur("Aucune opération lisible dans ce fichier.")
    if len(vues) > 1:  # additionner des dollars et des euros donnerait un solde faux
        raise Erreur(f"Ce fichier mélange plusieurs devises ({', '.join(sorted(vues))}). Exporte un fichier par devise.")
    return ops, ignorees, next(iter(vues), None)
