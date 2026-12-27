"""Le livre des opérations, tenu à jour ligne par ligne.

Une opération modifiée ne fait recalculer qu'elle-même, celles qui dépendent d'elle (virement interne, remboursement), son mois et
son marchand. Tout le reste est repris tel quel.
Rien de ce qui est publié (opération, Mois, Groupe) n'est modifié ensuite : une page en cours de calcul garde des chiffres cohérents."""
from bisect import bisect_left, bisect_right, insort
from collections import defaultdict
from datetime import date, timedelta
from functools import cached_property

from argent import part as ma_part
from moteur.classement import HORS_DEPENSES, categorie_auto, cle_marchand, nom_lisible, parle_de_virement

ORDRE = lambda o: (o["date"], o["id"])
TROIS_JOURS = timedelta(days=3)


class Mois:
    """Les opérations d'un mois, de la plus récente à la plus ancienne, et leurs totaux, calculés une fois."""
    def __init__(self, ops):
        self.ops = ops

    @cached_property
    def bilan(self):
        """Pour les bilans : un remboursement relié s'efface et réduit d'autant la dépense, au mois de la dépense."""
        return [o | {"montant": o["montant"] + o["recu"]} if "recu" in o else o for o in self.ops if not o["rembourse"]]

    @cached_property
    def resume(self):
        return Resume(self.bilan)

    @cached_property
    def par_jour(self):
        """{compte: {jour: [rentrées, sorties]}}, sans les virements internes ni l'épargne."""
        t = defaultdict(dict)
        for o in self.ops:
            if o["cat"] not in HORS_DEPENSES:
                x = t[o["compte"]].setdefault(o["jour"], [0, 0])
                x[o["montant"] < 0] += abs(o["montant"])
        return t

    @cached_property
    def premiers(self):
        """{compte: date de sa plus ancienne opération du mois}."""
        return {o["compte"]: o["jour"] for o in self.ops}

    def textes(self, noms, texte):
        """[(opération, texte où chercher)], gardé tant que les noms des comptes ne changent pas."""
        connu = self.__dict__.get("_textes")
        if not connu or connu[0] != noms:
            connu = self.__dict__["_textes"] = (noms, [(o, texte(o)) for o in self.ops])
        return connu[1]


class Resume:
    """Ce qu'un groupe d'opérations a rapporté et coûté. Virements internes et épargne n'y sont pas."""
    def __init__(self, bilan):
        self.revenus, self.jours, self.marchands = 0, {}, {}
        for o in bilan:
            if o["cat"] in HORS_DEPENSES:
                continue
            if o["cat"] == "Revenus" and o["montant"] > 0:
                self.revenus += o["montant"]
                continue
            t = self.jours.setdefault(o["cat"], {})  # un remboursement réduit la dépense
            t[o["jour"].day] = t.get(o["jour"].day, 0) - o["montant"]
            if o["montant"] < 0:
                x = self.marchands.setdefault(nom_lisible(o["libelle"], o["montant"]), [0, 0])
                x[0], x[1] = x[0] + 1, x[1] - o["montant"]

    def categories(self, jusqua=31):
        return {c: sum(v for j, v in t.items() if j <= jusqua) for c, t in self.jours.items() if any(j <= jusqua for j in t)}

    @cached_property
    def depenses(self):
        return sum(sum(t.values()) for t in self.jours.values())


class Groupe:
    """Les opérations d'un compte, d'un marchand et d'un sens, de la plus ancienne à la plus récente."""
    def __init__(self, ops):
        self.ops, self.jours = ops, [o["jour"] for o in ops]
        montants = defaultdict(list)
        for o in ops:
            montants[o["montant"]].append(o)
        self.montants = [(s, [o["jour"] for o in s]) for s in montants.values() if len(s) > 1]
        self._gardes = {}

    def garder(self, cle, calculer):
        """Un résultat tiré de ce seul groupe. Un jour nouveau remplace les anciens."""
        if cle not in self._gardes:
            if len(self._gardes) > 3:
                self._gardes = {}
            self._gardes[cle] = calculer(self)
        return self._gardes[cle]


class Livre:
    def __init__(self):
        self.brutes, self.ops = {}, {}  # par identifiant : la ligne lue, puis l'opération prête à afficher
        self.par_cle, self.par_somme, self.par_mois, self.par_groupe, self.rend = (defaultdict(set) for _ in range(5))
        self.virements, self.etrangeres = set(), set()
        self.internes, self.internes_change = {}, set()  # somme -> identifiants ; et ceux entre deux devises
        self.regles, self.parts = {}, {}
        self.mois, self.groupes, self.sorties = {}, {}, {}

    # ---------- Lire ce qui a changé ----------

    def actualiser(self, cnx, touches, comptes, changes):
        """touches : {table: lignes}, ou None pour tout lire. Renvoie vrai si une opération a changé."""
        parts = {c["id"]: (c["part"], c["devise"]) for c in comptes}
        if touches is None:
            self.__init__()
            lignes, a_relire = cnx.execute("SELECT * FROM operations WHERE supprimee IS NULL").fetchall(), set()
            self.regles = dict(cnx.execute("SELECT cle, categorie FROM regles").fetchall())
            reclassees = set()
        else:
            a_relire, lignes = set(touches.get("operations", ())), []
            entiers = {c for c in parts.keys() | self.parts.keys() if parts.get(c) != self.parts.get(c)}
            if "changes" in touches:
                entiers |= {c for c, (_, devise) in parts.items() if devise != "EUR"}
            for c in entiers:
                a_relire |= {r[0] for r in cnx.execute("SELECT id FROM operations WHERE compte=?", (c,))}
            liste = list(a_relire)
            for i in range(0, len(liste), 500):
                bout = liste[i:i + 500]
                lignes += cnx.execute(f"SELECT * FROM operations WHERE supprimee IS NULL AND id IN ({','.join('?' * len(bout))})", bout).fetchall()
            reclassees = set()
            if "regles" in touches:
                avant, self.regles = self.regles, dict(cnx.execute("SELECT cle, categorie FROM regles").fetchall())
                for cle in avant.keys() | self.regles.keys():
                    if avant.get(cle) != self.regles.get(cle):
                        reclassees |= self.par_cle.get(cle, set())
        self.parts = parts
        if not lignes and not a_relire and not reclassees:
            return False
        return self._appliquer(lignes, a_relire, reclassees, changes)

    def _appliquer(self, lignes, a_relire, reclassees, changes):
        sommes, virement, liens = set(), False, set()  # ce que ces lignes touchent, avant et après
        for i in a_relire:
            if b := self.brutes.pop(i, None):
                self._ranger(b, False)
                sommes.add(abs(b["montant"]))
                virement |= b["vir"]
                liens.add(b["rembourse"])
        touchees = set(a_relire)
        for r in lignes:
            if b := self._lire(dict(r), changes):
                self.brutes[b["id"]] = b
                self._ranger(b, True)
                sommes.add(abs(b["montant"]))
                virement |= b["vir"]
                liens.add(b["rembourse"])
                touchees.add(b["id"])
        # Entre deux virements possibles, celui que tu n'as pas classé passe d'abord : un classement peut changer le couple.
        sommes |= {abs(self.brutes[i]["montant"]) for i in reclassees}
        touchees |= reclassees | self._apparier(sommes, virement)
        # Un remboursement prend la catégorie de sa dépense ; une dépense retient ce qui lui a été rendu.
        for i in list(touchees):
            touchees |= self.rend.get(i, set())
        touchees |= {i for i in liens if i}
        self._publier(touchees)
        return True

    def _lire(self, b, changes):
        part, devise = self.parts.get(b["compte"], (100, "EUR"))
        if devise != "EUR":  # au taux du jour de l'opération ; sans taux, elle ne peut entrer dans aucun total
            b["origine"], b["devise"] = b["montant"], devise
            b["montant"] = changes.en_euros(b["montant"], devise, b["date"])
            if b["montant"] is None:
                return None
        b["jour"] = date.fromisoformat(b["date"])
        b["cle"] = cle_marchand(b["libelle"])
        b["vir"] = parle_de_virement(b["libelle"])
        return b

    def _ranger(self, b, ajouter):
        i = b["id"]
        for index, cle in ((self.par_cle, b["cle"]), (self.par_somme, abs(b["montant"])), (self.rend, b["rembourse"])):
            if cle is None:
                continue
            if ajouter:
                index[cle].add(i)
            else:
                index[cle].discard(i)
                if not index[cle]:
                    del index[cle]
        for ensemble, dedans in ((self.virements, b["vir"]), (self.etrangeres, b["vir"] and "devise" in b)):
            if dedans:
                (ensemble.add if ajouter else ensemble.discard)(i)

    # ---------- Virements internes ----------

    def _apparier(self, sommes, virement):
        """Refait les couples de virements internes pour ces montants. Renvoie les opérations dont le statut a changé."""
        changees = set()
        for somme in sommes:
            avant, apres = self.internes.pop(somme, frozenset()), self._couples(somme)
            if apres:
                self.internes[somme] = apres
            changees |= avant ^ apres
        if virement or changees:
            avant, self.internes_change = self.internes_change, self._couples_change()
            changees |= avant ^ self.internes_change
        return changees

    def _classee(self, b):
        return b["categorie"] or self.regles.get(b["cle"])

    def _couples(self, somme):
        l = sorted((self.brutes[i] for i in self.par_somme.get(somme, ())), key=ORDRE)
        rentrees = [b for b in l if b["montant"] > 0]
        if not rentrees or len(rentrees) == len(l):
            return frozenset()
        jours, pris = [b["jour"] for b in rentrees], set()
        for o in l:
            if o["montant"] >= 0:
                continue
            # Un versement identique de l'autre titulaire peut tomber les mêmes jours : celui que tu n'as pas classé, et le plus proche, d'abord.
            i, j = bisect_left(jours, o["jour"] - TROIS_JOURS), bisect_right(jours, o["jour"] + TROIS_JOURS)
            proches = [p for p in reversed(rentrees[i:j]) if p["compte"] != o["compte"] and p["id"] not in pris and (o["vir"] or p["vir"])]
            if proches:
                p = min(proches, key=lambda p: (bool(self._classee(p)), abs((p["jour"] - o["jour"]).days)))
                pris |= {o["id"], p["id"]}
        return frozenset(pris)

    def _interne(self, b):
        return b["id"] in self.internes.get(abs(b["montant"]), ())

    def _couples_change(self):
        """Entre deux devises, la banque applique son propre taux : à 3 % près de celui de la BCE, c'est le même virement."""
        pris = set()
        if not self.etrangeres:
            return pris
        libres = sorted((b for i in self.virements if not self._interne(b := self.brutes[i])), key=ORDRE)
        jours = [b["jour"] for b in libres]
        for o in reversed(libres):
            if "devise" not in o or o["id"] in pris:
                continue
            i, j = bisect_left(jours, o["jour"] - TROIS_JOURS), bisect_right(jours, o["jour"] + TROIS_JOURS)
            proches = [p for p in reversed(libres[i:j]) if p["id"] not in pris and p["compte"] != o["compte"] and p.get("devise") != o["devise"]
                       and (p["montant"] > 0) != (o["montant"] > 0) and abs(p["montant"] + o["montant"]) <= .03 * abs(o["montant"])]
            if proches:
                pris |= {o["id"], min(proches, key=lambda p: abs(p["montant"] + o["montant"]))["id"]}
        return pris

    # ---------- Publier ----------

    def _categorie(self, b):
        if c := self._classee(b):
            return c
        if self._interne(b) or b["id"] in self.internes_change:
            return "Virement interne"
        return categorie_auto(b["libelle"], b["montant"] > 0)

    def _ma_part(self, b):
        return ma_part(b["montant"], self.parts.get(b["compte"], (100,))[0])

    def _finir(self, b):
        o = dict(b)
        depense = self.brutes.get(b["rembourse"])
        o["rembourse"] = depense["id"] if depense else None  # la dépense a pu disparaître
        o["cat"] = self._categorie(depense or b)
        if depense:
            o["rembourse_nom"] = nom_lisible(depense["libelle"], depense["montant"])
        o["entier"], o["montant"] = b["montant"], self._ma_part(b)
        if rendus := self.rend.get(b["id"]):
            o["recu"] = sum(self._ma_part(self.brutes[i]) for i in rendus)
        return o

    def _publier(self, touchees):
        mois, groupes, sorties = set(), set(), {}
        for i in touchees:
            avant, b = self.ops.get(i), self.brutes.get(i)
            apres = self._finir(b) if b else None
            if avant == apres:
                continue
            for o, ajouter in ((avant, False), (apres, True)):
                if not o:
                    continue
                m = o["date"][:7]
                mois.add(m)
                (self.par_mois[m].add if ajouter else self.par_mois[m].discard)(i)
                if o["cat"] != "Virement interne":
                    g = o["compte"], o["cle"], o["montant"] > 0
                    groupes.add(g)
                    (self.par_groupe[g].add if ajouter else self.par_groupe[g].discard)(i)
                if o["montant"] < 0:
                    sorties.setdefault(o["cat"], ([], []))[ajouter].append(-o["montant"])
            if apres:
                self.ops[i] = apres
            else:
                del self.ops[i]
        neufs = dict(self.mois)
        for m in mois:
            if ids := self.par_mois[m]:
                neufs[m] = Mois(sorted((self.ops[i] for i in ids), key=ORDRE, reverse=True))
            else:
                del self.par_mois[m]
                neufs.pop(m, None)
        self.mois = dict(sorted(neufs.items(), reverse=True))
        self.groupes = dict(self.groupes)
        for g in groupes:
            if ids := self.par_groupe[g]:
                self.groupes[g] = Groupe(sorted((self.ops[i] for i in ids), key=ORDRE))
            else:
                del self.par_groupe[g]
                self.groupes.pop(g, None)
        self.sorties = dict(self.sorties)
        for cat, (moins, plus) in sorties.items():
            l = list(self.sorties.get(cat, ()))
            for v in moins:
                del l[bisect_left(l, v)]
            if len(plus) > 200:
                l = sorted(l + plus)
            else:
                for v in plus:
                    insort(l, v)
            self.sorties[cat] = l
