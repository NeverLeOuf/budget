"""Paiements qui reviennent, et solde des comptes courants dans les trois mois."""
import re
import statistics
from bisect import bisect_right
from collections import defaultdict
from datetime import date, timedelta

from moteur.classement import HORS_DEPENSES, nom_lisible, simplifier
from moteur.dates import ajouter_mois, mois_de

HORIZONS = (30, 60, 90)
SEMAINES = range(30, 400, 7)  # chaque semaine passée où la prévision est rejouée, en jours avant aujourd'hui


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


def _series(groupe, t=None):
    """[(opérations d'un même paiement, mois entre deux)], avec seulement ce qui était connu au jour t."""
    n = len(groupe.ops) if t is None else bisect_right(groupe.jours, t)
    if n < 2:
        return []
    g = groupe.ops[:n]
    if _mensuel(g):
        return [(g, 1)]
    if pas := _espace(g):
        return [(g, pas)]
    res = []  # même marchand, plusieurs paiements différents chaque mois
    for s, jours in groupe.montants:
        s = s if t is None else s[:bisect_right(jours, t)]
        if len(s) > 1 and (pas := 1 if _mensuel(s) else _espace(s) if PRELEVE.search(simplifier(s[-1]["libelle"])) else None):
            res.append((s, pas))
    return res


def _reviennent(groupe, auj, t=None):
    """[(opérations, mois entre deux, prochaine date)] des paiements ni terminés ni résiliés."""
    jour, n = t or auj, len(groupe.ops) if t is None else bisect_right(groupe.jours, t)
    if n < 2 or (jour - groupe.jours[n - 1]).days > 387:  # rien depuis plus d'un an et vingt jours : terminé, même pour un paiement annuel
        return []
    res = []
    for s, pas in _series(groupe, t):
        prochain = ajouter_mois(s[-1]["jour"], pas)
        if (jour - prochain).days <= (10 if pas == 1 else 20):
            res.append((s, pas, max(prochain, jour)))
    return res


def _fiches(groupe, auj):
    premier = groupe.ops[0]
    res = []
    for g, pas, prochain in _reviennent(groupe, auj):
        d = g[-1]
        res.append(((prochain.isoformat(), premier["date"], premier["id"]), {
            "cle": d["cle"], "nom": nom_lisible(d["libelle"], d["montant"]), "compte": d["compte"],
            "cat": d["cat"], "montant": d["montant"], "avant": g[-2]["montant"], "pas": pas,
            "dernier": d["date"], "prochain": prochain.isoformat(), "ids": [o["id"] for o in g]}))
    return res


def regulieres(groupes, auj):
    """Les paiements qui reviennent, dans l'ordre de leur prochaine date."""
    l = [x for g in groupes for x in g.garder(("fiches", auj), lambda g: _fiches(g, auj))]
    return [r for _, r in sorted(l, key=lambda x: x[0])]


def _rythme(mois, ids, courants, t):
    """Rentrées et dépenses non régulières par jour : moyenne des six derniers blocs de 30 jours connus à la date t."""
    debut = min((d for m in mois.values() for c, d in m.premiers.items() if c in courants and d <= t), default=t)
    n = min(6, (t - debut).days // 30)
    if not n:
        return 0, 0
    l = [o["montant"] for o in recentes(mois, t - timedelta(days=30 * n - 1)) if o["jour"] <= t and o["compte"] in courants
         and o["id"] not in ids and o["cat"] not in HORS_DEPENSES]
    return sum(m for m in l if m > 0) / (30 * n), -sum(m for m in l if m < 0) / (30 * n)


def recentes(mois, depuis):
    """Les opérations à partir de ce jour, de la plus récente à la plus ancienne. Ne lit que les mois utiles."""
    premier = mois_de(depuis)
    for m, x in mois.items():
        if m < premier:
            return
        if m > premier:
            yield from x.ops
        else:
            yield from (o for o in x.ops if o["jour"] >= depuis)


def _dates(prochain, pas, fin):
    return [d for n in range(5) if (d := ajouter_mois(prochain, n * pas)) <= fin]


def _echeances(reg, courants, t, jours):
    fin = t + timedelta(days=jours)
    return [(d, r) for r in reg if r["compte"] in courants for d in _dates(date.fromisoformat(r["prochain"]), r["pas"], fin)]


def _rejouer(groupe, auj):
    """Ce que ce marchand aurait fait prévoir chaque semaine passée : [(semaine, {horizon: total prévu}, opérations régulières récentes)].

    Presque toujours vide : la plupart des marchands n'ont rien de régulier."""
    res = []
    for k in SEMAINES:
        t = auj - timedelta(days=k)
        if t < groupe.jours[0]:
            break
        for s, pas, prochain in _reviennent(groupe, auj, t):
            if s[-1]["cat"] in HORS_DEPENSES:
                continue
            dates = _dates(prochain, pas, t + timedelta(days=HORIZONS[-1]))
            prevu = {h: s[-1]["montant"] * sum((d - t).days <= h for d in dates) for h in HORIZONS}
            res.append((k, prevu, [((t - o["jour"]).days, o["montant"]) for o in s if (t - o["jour"]).days < 180 and o["cat"] not in HORS_DEPENSES]))
    return res


def erreurs_passees(mois, groupes, courants, auj):
    """Rejoue la prévision chaque semaine passée, avec ce qui était connu alors : {horizon: [écarts absolus]}."""
    res = {h: [] for h in HORIZONS}
    debut = min((d for m in mois.values() for c, d in m.premiers.items() if c in courants), default=None)
    if not debut:
        return res
    # Des sommes cumulées évitent de relire l'historique à chaque semaine rejouée.
    total, borne = defaultdict(lambda: [0, 0]), mois_de(auj - timedelta(days=SEMAINES[-1] + 190))
    for m, x in mois.items():
        if m < borne:
            break
        for c in courants & x.par_jour.keys():
            for j, (entre, sort) in x.par_jour[c].items():
                total[j][0] += entre
                total[j][1] += sort
    jours, plus, moins = sorted(total), [0], [0]
    for j in jours:
        plus.append(plus[-1] + total[j][0])
        moins.append(moins[-1] + total[j][1])
    passes = defaultdict(list)
    for (compte, _, _), g in groupes.items():
        if compte in courants:
            for k, prevu, siennes in g.garder(("passe", auj), lambda g: _rejouer(g, auj)):
                passes[k].append((prevu, siennes))
    for k in SEMAINES:
        if k >= (auj - debut).days - 90:
            break
        t = auj - timedelta(days=k)
        fin, n = bisect_right(jours, t), min(6, (t - debut).days // 30)
        i = bisect_right(jours, t - timedelta(days=30 * n))
        entre, sort = plus[fin] - plus[i], moins[fin] - moins[i]
        for _, siennes in passes[k]:
            for age, montant in siennes:
                if age < 30 * n:
                    entre, sort = entre - max(0, montant), sort + min(0, montant)
        rythme = (entre - sort) / (30 * n) if n else 0
        for h in res:
            if k >= h:
                j = bisect_right(jours, t + timedelta(days=h))
                reel = plus[j] - plus[fin] - moins[j] + moins[fin]
                res[h].append(abs(sum(prevu[h] for prevu, _ in passes[k]) + rythme * h - reel))
    return res


def marges(erreurs, mouvements):
    """Demi-largeur à 30, 60 et 90 jours : le pire écart déjà vu plus un quart, sans descendre sous les trois quarts des mouvements
    habituels. Une largeur plus fine (8 cas sur 10 du passé) ne contenait en fait la suite qu'une fois sur deux."""
    res, avant = [], 0
    for h in (30, 60, 90):
        avant = max(avant, 1.25 * max(erreurs[h], default=0), .75 * mouvements * h / 30)
        res.append(avant)
    return res


def previsions(solde, mois, groupes, reg, courants, auj, jours=91):
    """Solde des comptes courants sur trois mois : paiements réguliers à leur date, le reste au rythme des six derniers mois."""
    plus, moins = _rythme(mois, {i for r in reg for i in r["ids"]}, courants, auj)
    erreurs = erreurs_passees(mois, groupes, courants, auj)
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
