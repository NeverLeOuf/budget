"""Ce que voit une personne invitée : une copie en mémoire, limitée aux comptes choisis.

Les pages d'un invité sont calculées sur cette copie, jamais sur ta base. Ce qui n'y est pas copié ne peut donc pas lui être montré :
tes autres comptes, notes, limites, objectifs, titres, historique de patrimoine et accès aux banques."""
import json
from datetime import date

import base
import moteur


def extrait(vue, ids):
    comptes = [c for c in vue.comptes(date.today()) if c["id"] in set(ids)]
    details = {c["id"]: c["details"] for c in vue.lignes_comptes}
    gardes = {c["id"] for c in comptes}
    ops = [o for o in vue.ops if o["compte"] in gardes]
    copie = base.ouvrir(":memory:")
    # Un compte joint est montré en entier : ta part est un réglage à toi.
    copie.executemany("INSERT INTO comptes(id,nom,banque,type,solde,solde_date,source,maj,details) VALUES(?,?,?,?,?,?,'partage',?,?)", [
        (c["id"], c["titre"] + (f" ··{c['fin']}" if c["fin"] else ""), c["maison"], c["type"], c.get("entier", c["solde"]), c["solde_date"], c["maj"], details[c["id"]]) for c in comptes])
    # La catégorie est déjà calculée : tes règles, qui nomment d'autres marchands, ne sont pas copiées.
    presents = {o["id"] for o in ops}
    copie.executemany("INSERT INTO operations(id,compte,date,libelle,montant,categorie,rembourse) VALUES(?,?,?,?,?,?,?)", [
        (o["id"], o["compte"], o["date"], o["libelle"], o["entier"], o["cat"], o["rembourse"] if o["rembourse"] in presents else None) for o in ops])
    copie.commit()
    return copie


def etat(db, mois=None):
    """L'état de l'app pour un invité, sans les conseils : calculés sur une partie des comptes, ils seraient faux."""
    e = moteur.etat(db, mois)
    e |= {"historique": [], "historique_types": {"jours": [], "types": {}}, "conseils": [], "plan": None, "livrets": [], "cle": False, "sessions": [], "sources": None, "relais": None, "invite": True}
    e["trier"] = e["trier"] | {"n": 0, "marchands": []}
    return e


def choisir(db, d):
    """Vérifie une invitation : un prénom et au moins un compte existant."""
    connus = {r[0] for r in db.execute("SELECT id FROM comptes")}
    ids = [str(i) for i in d["comptes"] if i in connus]
    nom = str(d.get("personne") or "").strip()[:40]
    return (ids, nom) if ids and nom else None


def lister(db):
    """Les appareils associés, avec les comptes montrés à chaque invité."""
    noms = moteur.noms_courts(moteur.lire_comptes(db))
    with db.lecture() as l:
        appareils = l.execute("SELECT rowid AS id, * FROM appareils ORDER BY cree").fetchall()
    return [{"id": r["id"], "nom": r["nom"], "cree": r["cree"], "vu": r["vu"], "partage": None if r["comptes"] is None else [noms[i] for i in json.loads(r["comptes"]) if i in noms]}
            for r in appareils]
