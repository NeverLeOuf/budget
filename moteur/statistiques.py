"""Ce que tu dépenses et gagnes : par mois, par année, par catégorie, et la recherche dans tout l'historique.

« livre » : {« 2026-12 »: Mois}, du plus récent au plus ancien. Chaque Mois garde ses totaux, un calcul n'additionne que des mois."""
import calendar
import re
from collections import defaultdict
from datetime import date, timedelta
from functools import lru_cache

from moteur.classement import GARDES, GROUPES, HORS_DEPENSES, nom_lisible, sens_de, simplifier
from moteur.dates import ajouter_mois, mois_de
from moteur.livre import Resume


def ligne(o, noms):
    return {"id": o["id"], "date": o["date"], "libelle": o["libelle"], "nom": nom_lisible(o["libelle"], o["montant"]), "montant": o["montant"], "cat": o["cat"], "compte": noms.get(o["compte"], ""), "cle": o["cle"],
            **({"entier": o["entier"]} if o["entier"] != o["montant"] else {}), **({"note": o["note"]} if o["note"] else {}), **({"saisie": o["saisie"]} if o["saisie"] else {}), **({"origine": o["origine"], "devise": o["devise"]} if "devise" in o else {}),
            **({"rembourse": o["rembourse_nom"]} if o["rembourse"] else {}), **({"recu": o["recu"]} if o.get("recu") else {})}


def remboursables(livre, noms, ident):
    """Dépenses qu'une rentrée peut rembourser : les six mois d'avant, celles d'un montant suffisant d'abord."""
    ops = [o for x in livre.values() for o in x.ops]
    r = next((o for o in ops if o["id"] == ident and o["montant"] > 0), None)
    if not r:
        return []
    l = [o for o in ops if o["montant"] < 0 and o["cat"] not in HORS_DEPENSES and 0 <= (r["jour"] - o["jour"]).days <= 183]
    l.sort(key=lambda o: (-o["montant"] - o.get("recu", 0) < r["montant"], (r["jour"] - o["jour"]).days))
    return [ligne(o, noms) for o in l[:60]]


FRAIS = [(g, re.compile(m)) for g, m in [("inactivite", r"INACTIVIT"), ("decouvert", r"AGIOS|INT[EÉ]R[EÊ]TS? D[EÉ]BITEUR|COMMISSIONS? D.?INTERVENTION|FRAIS .*(REJET|D[EÉ]COUVERT|D[EÉ]PASSEMENT)"),
         ("etranger", r"FRAIS .*(HORS ZONE|[EÉ]TRANGER|CHANGE|DEVISE)"), ("cotisation", r"COTIS\w* .*(SOBRIO|JAZZ|CARTE|\bCB\b|VISA|MASTERCARD|COMPTE|BANCAIRE)|FRAIS (DE )?TENUE")]]


@lru_cache(maxsize=GARDES)
def _genre_frais(libelle):
    t = libelle.upper()
    return next((g for g, motif in FRAIS if motif.search(t)), None)


def frais_banque(ops, noms, auj):
    """Ce que les banques ont prélevé en frais depuis un an, remboursements déduits."""
    t = defaultdict(lambda: [0, 0])
    for o in ops:
        if not 0 <= (auj - o["jour"]).days < 365:
            continue
        if genre := _genre_frais(o["libelle"]):
            x = t[genre, noms.get(o["compte"], "")]
            x[0], x[1] = x[0] - o["montant"], x[1] + (o["montant"] < 0)
    l = [{"genre": g, "compte": c, "total": x[0], "n": x[1]} for (g, c), x in t.items() if x[0] > 0]
    return {"total": sum(x["total"] for x in l), "detail": sorted(l, key=lambda x: -x["total"])}


def doubles(ops, ids_reg, auj):
    """Même marchand, même montant, même compte, à deux jours près : peut-être débité deux fois."""
    vus, res = {}, []
    for o in reversed(list(ops)):
        if o["montant"] > -1000 or o["cat"] in HORS_DEPENSES or o["id"] in ids_reg or not 0 <= (auj - o["jour"]).days <= 16:
            continue
        k = o["compte"], o["cle"], o["montant"]
        if k in vus and (o["jour"] - vus[k]).days <= 2:
            res.append(o)
        vus[k] = o["jour"]
    return res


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


def essentiel(livre, auj):
    """Dépenses et capacité d'épargne moyennes des mois complets récents (6 au plus)."""
    premier = next((m for m in reversed(livre) if livre[m].bilan), "")
    mois = [m for n in range(1, 7) if (m := mois_de(auj, -n)) > premier]
    if not mois:
        return None
    r = [livre[m].resume for m in mois if m in livre]
    moyenne = lambda total: round(total / len(mois))
    return {"mois": len(mois), "revenus": moyenne(sum(x.revenus for x in r)), "depenses": moyenne(sum(x.depenses for x in r)),
            "essentiel": moyenne(sum(sum(x.jours.get(c, {}).values()) for x in r for c in GROUPES["Essentiel"]))}


def du_mois(livre, mois, auj):
    """Le mois affiché : dépenses par catégorie face aux trois mois d'avant, revenus et rythme."""
    tous = list(livre)
    ce_mois = auj.isoformat()[:7]
    if mois not in livre:
        mois = ce_mois if ce_mois in livre or not tous else tous[0]
    en_cours = mois == ce_mois
    limite = auj.day if en_cours else 31
    resume = livre[mois].resume if mois in livre else Resume([])
    premier = date.fromisoformat(mois + "-01")
    precedents = [m for n in (1, 2, 3) if (m := mois_de(premier, -n)) in livre and m != tous[-1]]
    refs = [livre[m].resume.categories(limite) for m in precedents]
    cats = [{"nom": c, "total": v, "habitude": round(sum(r.get(c, 0) for r in refs) / len(refs)) if refs else None}
            for c, v in sorted(resume.categories(limite).items(), key=lambda x: -x[1]) if v > 0]
    return {"mois": mois, "tous_mois": tous, "en_cours": en_cours, "depenses": cats, "revenus": resume.revenus,
            "total": sum(c["total"] for c in cats), "rythme_mois": rythme_du_mois(livre, mois, auj),
            "habitude": round(sum(v for r in refs for v in r.values() if v > 0) / len(refs)) if refs else None}


def rythme_du_mois(livre, mois, auj):
    """Dépenses cumulées jour par jour : le mois affiché, et la moyenne des trois mois complets d'avant.

    « prevu » : où finira le mois en cours s'il suit, à partir d'aujourd'hui, le même chemin que d'habitude."""
    premier = date.fromisoformat(mois + "-01")
    connus = {m for m, x in livre.items() if x.bilan}
    avant = [m for n in (1, 2, 3) if (m := mois_de(premier, -n)) in connus]
    avant = [m for m in avant if m != min(connus)]  # le tout premier mois est souvent incomplet

    def cumul(m):
        jours = [0] * 31
        for t in livre[m].resume.jours.values() if m in livre else ():
            for j, v in t.items():
                jours[j - 1] += v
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


def chercher(livre, comptes, noms, q, cat, limite, sens, periode, auj):
    """Cherche dans tout l'historique, par mots (sans accents) et par montant.

    cat : une ou plusieurs catégories séparées par « | ». periode : « 2026-12 », ou un nombre de mois, celui en cours compris.
    « mois » donne le total de chacun des 12 derniers mois, quelle que soit la période : c'est la courbe du suivi."""
    cats = {c for c in cat.split("|") if c}
    if re.fullmatch(r"\d{4}-\d\d", periode):
        dedans = lambda m: m == periode
    elif periode:
        debut = mois_de(auj, 1 - min(120, max(1, int(periode))))
        dedans = lambda m: m >= debut
    else:
        dedans = lambda m: True
    mots, bruts = [m.replace(".", ",") for m in simplifier(q).split()], {c["id"]: c["nom"] for c in comptes}
    texte = lambda o: simplifier(f"{o['libelle']} {o['cat']} {nom_lisible(o['libelle'], o['montant'])} {noms.get(o['compte'], '')} {bruts.get(o['compte'], '')} "
                                 f"{o['date']} {abs(o['montant']) / 100:.2f} {abs(o['entier']) / 100:.2f} {o['note'] or ''}".replace(".", ","))
    trouves, par_mois = [], defaultdict(int)
    for m, x in livre.items():
        ops = [o for o, t in x.textes((noms, bruts), texte) if all(mot in t for mot in mots)] if mots else x.ops
        ops = [o for o in ops if not (cats and o["cat"] not in cats or sens and sens != sens_de(o))]
        par_mois[m] = sum(o["montant"] for o in ops)
        if dedans(m):
            trouves += ops
    premier = next(reversed(livre), None)
    mois = [m for n in range(11, -1, -1) if premier and (m := mois_de(auj, -n)) >= premier]
    return {"mois": [[m, par_mois[m]] for m in mois], "n": len(trouves), "entre": sum(o["montant"] for o in trouves if o["montant"] > 0), "sort": -sum(o["montant"] for o in trouves if o["montant"] < 0),
            "operations": [ligne(o, noms) for o in trouves[:limite]]}


def annee(livre, an, auj):
    """Bilan d'une année, comparé à la précédente sur la même période (du 1er janvier au même jour)."""
    connues = [m for m in livre if m <= auj.isoformat()[:7] and any(o["jour"] <= auj for o in livre[m].bilan)]
    ans = sorted({int(m[:4]) for m in connues}, reverse=True)
    if not ans:
        return {"annees": []}
    an = an if an in ans else ans[0]
    fin = (auj.month, auj.day) if an == auj.year else (12, 31)
    debut = livre[connues[-1]].bilan[-1]["jour"]

    def bilan(a):
        rev, cats, noms, mois = 0, defaultdict(int), defaultdict(lambda: [0, 0]), {m: [0, 0] for m in range(1, 13)}
        for n in range(fin[0], 0, -1):
            x = livre.get(f"{a}-{n:02d}")
            if not x:
                continue
            entier = n < fin[0] or fin[1] == 31
            r = x.resume if entier else Resume([o for o in x.bilan if o["jour"].day <= fin[1]])
            rev += r.revenus
            mois[n] = [r.revenus, r.depenses]
            for c, v in r.categories().items():
                cats[c] += v
            for nom, (nb, total) in r.marchands.items():
                noms[nom][0] += nb
                noms[nom][1] += total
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


def flux(livre, courants, periode, mois, auj):
    """D'où vient l'argent, où il va. Entrées et sorties s'équilibrent toujours au centime près."""
    if periode == "mois":
        debut = date.fromisoformat((mois or auj.isoformat()[:7]) + "-01")
        fin = min(auj, ajouter_mois(debut) - timedelta(days=1))
    else:
        debut, fin = ajouter_mois(auj.replace(day=1), 1 - int(periode)), auj
    ops = lambda depuis, jusqua: (o for m, x in livre.items() if depuis.isoformat()[:7] <= m <= jusqua.isoformat()[:7]
                                  for o in x.bilan if o["compte"] in courants and depuis <= o["jour"] <= jusqua)
    choisis = list(ops(debut, fin))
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
    for o in ops(limite, auj):
        if o["cat"] not in HORS_DEPENSES:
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
