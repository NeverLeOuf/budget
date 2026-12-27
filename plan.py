"""Le plan : dans quel ordre s'occuper de son argent, et combien mettre où. Montants en centimes.

Ordre courant dans les guides (INC, AMF, banques) : équilibrer, un mois d'avance, dettes chères, matelas, bons livrets, puis long terme.
Aucun produit précis n'est conseillé : ce sont des repères, calculés sur tes comptes."""
import re
from datetime import date

import analyse

# nom, taux net, plafond de versement. Service-public, depuis le 1er août 2026 ; révision possible le 1er février 2027.
LIVRETS = [("LEP", r"\bLEP\b|EPARGNE POPULAIRE", .025, 1000000), ("Livret Jeune", r"LIVRET JEUNE", .017, 160000),
           ("Livret A", r"LIVRET A\b|LIVRET BLEU", analyse.TAUX_LIVRET_A, 2295000), ("LDDS", r"\bLDDS?\b|DEVELOPPEMENT DURABLE", .017, 1200000)]
REVISION = date(2027, 2, 1)  # au-delà, l'app demande de vérifier les taux ci-dessus
IMPOT = .314  # intérêts d'un livret bancaire ordinaire ; les livrets réglementés en sont exonérés
CHER = .04  # au-delà, rembourser un prêt rapporte plus, sans risque, que n'importe quel livret


def livret(c, taux=None):
    """(nom, taux net, plafond). Un taux saisi par l'utilisateur l'emporte ; un livret ordinaire est imposé et ne reçoit pas de conseil de versement."""
    connu = _livret(c)
    t = (taux or {}).get(c["id"])
    if t is None:
        return connu
    return (connu[0], t / 100, connu[2]) if connu else (c["titre"], t / 100 * (1 - IMPOT), 0)


def _livret(c):
    t = analyse.simplifier(f"{c['nom']} {c.get('titre', '')}")
    return next(((n, taux, plafond) for n, m, taux, plafond in LIVRETS if re.search(m, t)), None)


def quinzaine(auj):
    """Un livret compte les intérêts par quinzaine : un dépôt travaille à partir du 1er ou du 16 suivant."""
    return auj.replace(day=16) if auj.day < 16 else analyse.ajouter_mois(auj.replace(day=1))


def ranger(comptes, dort, taux=None):
    """Déplacements utiles entre livrets défiscalisés déjà ouverts, et depuis l'argent qui dort. Les taux inconnus sont laissés de côté."""
    connus = [[c, *l] for c in comptes if c["type"] == "epargne" and c["solde"] is not None and (l := livret(c, taux))]
    place = {c["id"]: max(0, plafond - c["solde"]) for c, _, _, plafond in connus}
    sources = [["Compte courant", 0.0, dort, None]] if dort >= 10000 else []
    sources += [[c["titre"], tx, c["solde"], c["id"]] for c, _, tx, _ in sorted(connus, key=lambda x: x[2])]
    res = []
    for nom, tx, reste, ident in sources:
        for c, _, t, _ in sorted(connus, key=lambda x: -x[2]):
            m = min(reste, place[c["id"]]) // 1000 * 1000  # à 10 € près
            if c["id"] == ident or t <= tx or m < 10000:
                continue
            gain = round(m * (t - tx))
            if gain < 100:
                continue
            res.append({"de": nom, "vers": c["titre"], "montant": m, "gain": gain, "taux": t})
            place[c["id"]] -= m
            reste -= m
    inconnus = [c["titre"] for c in comptes if c["type"] == "epargne" and c["solde"] and not livret(c, taux)]
    return res, inconnus


def etablir(comptes, ess, trier, objectifs, solde, reglages, auj=None):
    auj = auj or date.today()
    if not ess or ess["depenses"] <= 0:
        return None
    mois = min(12, max(1, int(reglages.get("mois", 3))))
    dep, marge = ess["depenses"], ess["revenus"] - ess["depenses"]
    epargne = sum(c["solde"] or 0 for c in comptes if c["type"] == "epargne")
    cible, dort = mois * dep, max(0, solde - (reglages["garde"] if reglages.get("garde") is not None else round(1.5 * dep)))
    saisis = reglages.get("taux") or {}
    moves, inconnus = ranger(comptes, dort, saisis)
    prets = [c for c in comptes if c["type"] == "pret" and c["solde"]]
    taux = [((c.get("details") or {}).get("taux"), c) for c in prets]
    chers = [{"nom": c["titre"], "taux": t, "reste": -c["solde"]} for t, c in taux if t is not None and t / 100 > CHER]
    flous = [c["titre"] for t, c in taux if t is None]
    pea = [c["titre"] for c in comptes if c["type"] == "placement" and re.search(r"\bPEA\b", analyse.simplifier(f"{c['nom']} {c['titre']}"))]
    e = [{"cle": "equilibre", "ok": marge > 0, "marge": marge, "mois": ess["mois"]},
         {"cle": "avance", "ok": epargne >= dep, "a": epargne, "sur": dep},
         {"cle": "dettes", "ok": not chers and not flous, "chers": chers, "flous": flous, "doux": len(prets) - len(chers) - len(flous)},
         {"cle": "matelas", "ok": epargne >= cible, "a": epargne, "sur": cible, "n": mois},
         {"cle": "livrets", "ok": not moves, "moves": moves, "gain": sum(m["gain"] for m in moves), "inconnus": inconnus, "date": quinzaine(auj).isoformat()},
         {"cle": "pea", "ok": bool(pea), "nom": pea[0] if pea else None}]
    e.append({"cle": "investir", "ok": all(x["ok"] for x in e) and any(c["type"] == "placement" and c["solde"] for c in comptes),
              "surplus": max(0, epargne - cible - sum(o["deja"] for o in objectifs))})
    lep = any((livret(c) or [0])[0] == "LEP" for c in comptes)
    return {"etapes": e, "marge": marge, "fiable": trier["part"] < .4, "epargne": epargne, "matelas": cible, "mois": mois, "lep": lep, "avance": dep,
            "effort": reglages.get("effort"), "garde": reglages.get("garde"), "garde_auto": round(1.5 * dep), "perime": auj >= REVISION,
            "taux": [{"id": c["id"], "nom": c["titre"], "maison": c.get("maison", ""), "saisi": saisis.get(c["id"]), "connu": (k := _livret(c)) and round(k[1] * 100, 2)} for c in comptes if c["type"] == "epargne"], "dette": bool(chers), "placement": sum(c["solde"] or 0 for c in comptes if c["type"] == "placement")}


def regler(db, d, lire, ecrire):
    r = lire(db)
    if "mois" in d:
        r["mois"] = min(12, max(1, int(d["mois"])))
    if "effort" in d:
        r["effort"] = None if d["effort"] is None else min(10 ** 8, max(0, int(d["effort"])))
    if "garde" in d:
        r["garde"] = None if d["garde"] is None else min(10 ** 9, max(0, int(d["garde"])))
    if "taux" in d:
        t = r.setdefault("taux", {})
        for k, v in d["taux"].items():
            if v is None:
                t.pop(k, None)
            elif 0 <= float(v) <= 15:
                t[str(k)[:80]] = float(v)
            else:
                raise ValueError("Un taux de livret se situe entre 0 et 15 %.")
    ecrire(db, r)
