"""De la lecture à la base : contrôler ce qu'une banque a donné, puis l'enregistrer en entier ou pas du tout.

Une lecture douteuse ne remplace jamais un solde. Elle est mise de côté, et l'utilisateur confirme ou non."""
import json
import secrets
import threading
import time
from datetime import datetime

from moteur.classement import simplifier
from sources import banques, sante
from sources.contrat import INATTENDU, Douteux, Erreur, FormatChange

GROS = 100_000  # 1 000 € : en dessous, une variation ne demande pas de confirmation


# ---------- Contrôle ----------

def unite_changee(avant, apres):
    """Le même montant au centime près, mais cent fois plus grand ou plus petit : des euros lus comme des centimes, ou l'inverse."""
    return bool(avant and apres) and (apres == avant * 100 or avant == apres * 100) and max(abs(avant), abs(apres)) >= GROS


def peu_credible(genre, avant, apres):
    """Pour un site lu à l'écran, où l'utilisateur est là pour confirmer."""
    if apres is None:
        return False
    if genre == "epargne" and apres < 0:
        return True
    if not avant:
        return False
    a, b = abs(avant), abs(apres)
    return unite_changee(avant, apres) or a >= GROS and b == 0 or max(a, b) > 10 * min(a, b) and abs(a - b) > 5 * GROS


def controler_site(db, site, comptes):
    """Renvoie les comptes à enregistrer et les noms de ceux que la banque ne montre plus. Lève Douteux si la lecture n'est pas crédible."""
    connus = {r["id"]: dict(r) for r in db.execute("SELECT id, nom, solde FROM comptes WHERE source='web' AND substr(id,1,?)=?", (len(site.cle) + 5, f"web:{site.cle}:"))}
    vus = {}
    for c in comptes:
        ident = f"web:{site.cle}:{c['id']}"
        if ident in vus and vus[ident]["solde"] != c["solde"]:
            raise Douteux(f"{site.nom} donne deux soldes différents pour « {c['nom']} ». Rien n'a été modifié.")
        vus[ident] = c
    if connus and not vus:
        raise Douteux(f"{site.nom} n'a montré aucun compte, alors que tu en as {len(connus)}. Tes derniers soldes sont gardés.")
    ecarts = [{"nom": connus[i]["nom"], "avant": connus[i]["solde"], "apres": c["solde"]} for i, c in vus.items()
              if i in connus and peu_credible(c["type"], connus[i]["solde"], c["solde"])]
    if ecarts:
        raise Douteux(f"Lecture à vérifier chez {site.nom}. Tes derniers soldes sont gardés.", ecarts, list(vus.values()))
    return list(vus.values()), [c["nom"] for i, c in connus.items() if i not in vus]


def controler_compte(compte, r):
    """Un compte lu par un agrégateur, sans personne devant l'écran : on n'arrête que ce qui est sûrement une erreur."""
    ecart = [{"nom": compte["nom"], "avant": compte["solde"], "apres": r.solde}]
    if compte["maj"] and r.devise != compte["devise"]:
        raise Douteux(f"la banque annonce ce compte en {r.devise}, il était en {compte['devise']}. Rien n'a été modifié.", ecart)
    if unite_changee(compte["solde"], r.solde):
        raise Douteux("le solde a été exactement multiplié ou divisé par cent. Rien n'a été modifié.", ecart)


# ---------- Lectures mises de côté ----------

class Doutes:
    """Une lecture douteuse attend ici une demi-heure. Une seule par source ou par compte : la plus récente."""
    DUREE = 1800

    def __init__(self):
        self.verrou, self.l = threading.Lock(), {}

    def garder(self, cle, enregistrer):
        jeton = secrets.token_urlsafe(12)
        with self.verrou:
            self.l[cle] = (time.monotonic(), jeton, enregistrer)
        return jeton

    def oublier(self, cle):
        with self.verrou:
            self.l.pop(cle, None)

    def confirmer(self, jeton):
        with self.verrou:
            cle = next((k for k, (t, j, _) in self.l.items() if j == jeton and time.monotonic() - t < self.DUREE), None)
            if cle is None:
                raise Erreur("Cette lecture n'est plus disponible. Relance-la.")
            enregistrer = self.l.pop(cle)[2]
        return enregistrer()


doutes = Doutes()


# ---------- Agrégateurs ----------

def enregistrer_session(db, fournisseur, s, banque):
    """Rattache les comptes à la session. Reconnecter une banque garde l'historique."""
    anciennes = [r[0] for r in db.execute("SELECT id FROM sessions WHERE banque=?", (banque,))]
    db.execute("DELETE FROM sessions WHERE banque=?", (banque,))
    db.execute("INSERT INTO sessions(id,banque,fin,fournisseur) VALUES(?,?,?,?)", (s.id, banque, s.fin, fournisseur))
    for a in anciennes:
        db.execute("UPDATE comptes SET uid=NULL WHERE session=?", (a,))
    for c in s.comptes:
        if db.execute("SELECT 1 FROM comptes WHERE id=?", (c["id"],)).fetchone():
            db.execute("UPDATE comptes SET uid=?, session=? WHERE id=?", (c["uid"], s.id, c["id"]))
        else:
            db.execute("INSERT INTO comptes(id,nom,banque,type,source,uid,session,devise) VALUES(?,?,?,?,'sync',?,?,?)",
                       (c["id"], c["nom"], banque, c["type"], c["uid"], s.id, c["devise"]))


def _enregistrer_compte(db, compte, r):
    import base  # base charge le stockage : importé ici pour que le contrôle reste utilisable seul
    with db.ecriture():
        n = base.ajouter_operations(db, compte["id"], r.operations, r.depuis)
        maintenant = datetime.now().isoformat(timespec="minutes")
        db.execute("UPDATE comptes SET maj=?, solde=COALESCE(?,solde), solde_date=CASE WHEN ? IS NULL THEN solde_date ELSE ? END, devise=? WHERE id=?",
                   (maintenant, r.solde, r.solde, maintenant[:10], r.devise, compte["id"]))
    return n


def synchroniser(db):
    """Un compte en échec n'empêche pas les autres. Le réseau se fait hors de toute écriture."""
    with db.lecture() as l:
        comptes = [dict(r) for r in l.execute(
            "SELECT c.*, COALESCE(s.fournisseur, ?) AS fournisseur FROM comptes c LEFT JOIN sessions s ON s.id=c.session "
            "WHERE c.source='sync' AND c.uid IS NOT NULL", (banques.PAR_DEFAUT,))]
        sources = {f: banques.agregateur(l, f) for f in {c["fournisseur"] for c in comptes} or {banques.PAR_DEFAUT}}
    if not comptes:
        raise Erreur("Aucune banque connectée pour l'instant.")
    lignes, echecs = [], {c["banque"]: None for c in comptes}
    for c in comptes:
        ligne = {"compte": f"{c['banque']} · {c['nom']}"}
        try:
            r = sources[c["fournisseur"]].lire(c["uid"], c["maj"], c["devise"])
            if r.ecartees:
                ligne["ecartees"] = r.ecartees
            try:
                controler_compte(c, r)
            except Douteux as e:
                ligne |= {"doute": doutes.garder(c["id"], lambda c=c, r=r: {"ajoutees": _confirmer_compte(db, c, r)}), "ecarts": e.ecarts}
                raise
            ligne["ajoutees"] = _enregistrer_compte(db, c, r)
            doutes.oublier(c["id"])
        except (Erreur, *INATTENDU) as e:
            e = e if isinstance(e, Erreur) else FormatChange("réponse inattendue de la banque.")
            ligne["erreur"] = str(e)
            pire = echecs[c["banque"]]
            if pire is None or pire.genre not in sante.GRAVES and e.genre in sante.GRAVES:
                echecs[c["banque"]] = e
        lignes.append(ligne)
    with db.ecriture():
        for banque, e in echecs.items():
            sante.noter(db, "sync:" + banque, banque, e)
    return lignes


def _confirmer_compte(db, compte, r):
    n = _enregistrer_compte(db, compte, r)
    with db.ecriture():
        sante.noter(db, "sync:" + compte["banque"], compte["banque"])
    return n


# ---------- Sites ----------

def enregistrer_site(db, site, comptes, jour):
    """Met à jour les soldes. Un compte saisi à la main avec le même nom est repris, pas doublé.
    Un solde que la banque n'a pas donné garde l'ancien, avec sa date."""
    for c in comptes:
        ident = f"web:{site.cle}:{c['id']}"
        if not db.execute("SELECT 1 FROM comptes WHERE id=?", (ident,)).fetchone():
            manuel = next((r["id"] for r in db.execute("SELECT * FROM comptes WHERE source='manuel' AND type=?", (c["type"],))
                           if simplifier(r["nom"]) == simplifier(c["nom"]) and simplifier(r["banque"])[:6] in ("", simplifier(site.nom)[:6])), None)
            if manuel:
                db.execute("UPDATE comptes SET id=?, source='web', banque=? WHERE id=?", (ident, site.nom, manuel))
            else:
                db.execute("INSERT INTO comptes(id,nom,banque,type,source) VALUES(?,?,?,?,'web')", (ident, c["nom"], site.nom, c["type"]))
        db.execute("UPDATE comptes SET solde=COALESCE(?,solde), solde_date=CASE WHEN ? IS NULL THEN solde_date ELSE ? END, details=COALESCE(?,details) WHERE id=?",
                   (c["solde"], c["solde"], jour, json.dumps(c["details"]) if c.get("details") else None, ident))
    sante.noter(db, "web:" + site.cle, site.nom)


def lire_site(db, site):
    """Ouvre la fenêtre, attend la connexion et contrôle ce qui est lu. (comptes, noms de ceux qui ne sont plus montrés)."""
    try:
        lus = site.relever()
        with db.lecture() as l:
            return controler_site(l, site, lus)
    except (Erreur, *INATTENDU) as e:
        e = e if isinstance(e, Erreur) else FormatChange(f"Réponse inattendue de {site.nom}. Rien n'a été modifié.")
        with db.ecriture():
            sante.noter(db, "web:" + site.cle, site.nom, e)
        raise e
