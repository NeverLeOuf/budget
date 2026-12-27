#!/usr/bin/env python3
"""Mon Budget : serveur local, accessible uniquement depuis ce PC."""
import base64
import csv
import gzip
import hashlib
import io
import json
import os
import signal
import sys
import threading
import time
import uuid
from datetime import date, datetime, timedelta
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import argent
import plan
import appareils
import base
import bourse
import claude_avis
import demo
import devises
import fond
import moteur
import partage
import sauvegarde
import stockage
from sources import banques, releve, sante
from sources.banques.releve_csv import lire_csv
from sources.contrat import Douteux, Erreur
from sources.marches import bce, presse

PORT = int(os.environ.get("BUDGET_PORT", 8765))
WEB = Path(__file__).resolve().parent / "web"
FICHIERS = {"/": ("index.html", "text/html"), "/theme.js": ("theme.js", "text/javascript"), "/sw.js": ("sw.js", "text/javascript"), "/icone.svg": ("icone.svg", "image/svg+xml"),
            "/manifest.webmanifest": ("manifest.webmanifest", "application/manifest+json"), "/icone-180.png": ("icone-180.png", "image/png"), "/icone-512.png": ("icone-512.png", "image/png"),
            # Les modules et les feuilles de style : la liste vient du dossier, jamais de l'adresse demandée.
            **{"/" + (f := p.relative_to(WEB).as_posix()): (f, genre) for d, genre in (("js", "text/javascript"), ("css", "text/css")) for p in sorted((WEB / d).rglob("*." + d))}}
HOTES = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
VEILLE = 30 * 60  # arrêt automatique sans page ouverte
PERMANENT = os.environ.get("BUDGET_PERMANENT") == "1"  # lancé par systemd : reste allumé et synchronise seul
HEBERGE = os.environ.get("BUDGET_HEBERGE") == "1"  # sur un serveur sans écran : les appareils associés gèrent tout
SUR_PC = {"sauvegarde", "epargne", "cle", "relais"} | (set() if HEBERGE else {"connexion", "retour", "code", "appareil-supprimer", "soldes"})  # refusé aux autres appareils
INVITE = {"/api/vivant", "/api/etat", "/api/annee", "/api/flux", "/api/operations", "/api/export"}  # tout le reste est refusé à un invité
synchro = threading.Lock()
bases = {}
activite = time.monotonic()


TYPES = ("courant", "epargne", "placement", "bien", "pret")


def montant(v, genre=""):
    if v in (None, ""):
        return None
    c = argent.centimes(v)
    return -abs(c) if genre == "pret" else c  # un prêt est toujours une dette


def nombre(v, mini=0.0, milliers=False):
    """« 1 234,5 » -> 1234.5, en refusant l'infini et les valeurs négatives. milliers : « 1.250 » vaut 1250 (un prix) et non 1,25 (une quantité)."""
    x = float(argent.decimale(v, milliers))
    if not mini <= x < 1e12:
        raise Erreur("Nombre invalide.")
    return x


def classer(db, d):
    """Règle pour un marchand ; une catégorie vide retire la règle. Renvoie l'ancienne, pour pouvoir annuler."""
    if d["categorie"] and d["categorie"] not in moteur.CATEGORIES or not d["cle"].strip():
        raise Erreur("Catégorie inconnue.")
    avant = db.execute("SELECT categorie FROM regles WHERE cle=?", (d["cle"],)).fetchone()
    if d["categorie"]:
        db.execute("INSERT OR REPLACE INTO regles VALUES(?,?)", (d["cle"], d["categorie"]))
    else:
        db.execute("DELETE FROM regles WHERE cle=?", (d["cle"],))
    return {"avant": avant[0] if avant else ""}


def budget(db, d):
    if d["categorie"] not in moteur.CATEGORIES:
        raise Erreur("Catégorie inconnue.")
    c = montant(d.get("montant"))
    if c is None or c <= 0:
        db.execute("DELETE FROM budgets WHERE categorie=?", (d["categorie"],))
    else:
        db.execute("INSERT OR REPLACE INTO budgets VALUES(?,?)", (d["categorie"], c))


def objectif(db, d):
    cible, deja = montant(d["cible"]), montant(d.get("deja")) or 0
    fin = date.fromisoformat(d["echeance"])
    if not d["nom"].strip() or cible <= 0 or deja < 0 or fin <= date.today():
        raise Erreur("Indique un nom, un montant et une date à venir.")
    v = (d["nom"].strip()[:80], cible, deja, fin.isoformat())
    if d.get("id"):
        db.execute("UPDATE objectifs SET nom=?, cible=?, deja=?, echeance=? WHERE id=?", (*v, d["id"]))
    else:
        db.execute("INSERT INTO objectifs(nom,cible,deja,echeance) VALUES(?,?,?,?)", v)


def suivre(db, d):
    s = bourse.verifier(d["symbole"])
    seuil = lambda k: nombre(d[k], milliers=True) if d.get(k) not in (None, "") else None
    db.execute("INSERT OR REPLACE INTO suivis VALUES(?,?,?,?)", (s, d["nom"].strip()[:120] or s, seuil("bas"), seuil("haut")))


def position(db, d):
    s, q = bourse.verifier(d["symbole"]), nombre(d["quantite"])
    if not q:
        raise Erreur("Indique une quantité.")
    db.execute("INSERT INTO positions(symbole,nom,quantite,pru) VALUES(?,?,?,?)", (s, d["nom"].strip()[:120] or s, q, nombre(d["pru"], milliers=True)))


def regler_plan(db, d):
    plan.regler(db, d, lambda db: json.loads(base.lire_reglage(db, "plan", "{}")), lambda db, r: base.ecrire_reglage(db, "plan", json.dumps(r)))


def noter(db, d):
    """Une note libre ; un mot précédé de # sert d'étiquette, retrouvée par la recherche."""
    note = " ".join(str(d.get("note") or "").split())[:200]
    if not db.execute("UPDATE operations SET note=? WHERE id=?", (note or None, d["id"])).rowcount:
        raise Erreur("Opération introuvable.")


def rembourser(db, d):
    """Relie une rentrée à la dépense qu'elle rembourse ; sans dépense, défait le lien."""
    if d.get("depense") and d["depense"] not in [o["id"] for o in moteur.remboursables(db, d["id"])]:
        raise Erreur("Cette dépense ne peut pas être reliée à cette rentrée.")
    with db.ecriture():
        db.execute("UPDATE operations SET rembourse=? WHERE id=?", (d.get("depense") or None, d["id"]))


TITRES = "titres:portefeuille"


def compter_titres(db, d):
    """Fait entrer le portefeuille de la page Bourse dans le patrimoine, comme un placement tenu à jour par les cours, ou l'en retire."""
    if not d.get("oui"):
        db.execute("DELETE FROM comptes WHERE id=?", (TITRES,))
    elif not db.execute("SELECT 1 FROM comptes WHERE id=?", (TITRES,)).fetchone():
        db.execute("INSERT INTO comptes(id,nom,banque,type,source) VALUES(?,'Portefeuille de titres','','placement','titres')", (TITRES,))


def supprimer_operation(db, d):
    """Cache une opération comptée en trop, ou la remet. Sans elle, une dépense qu'elle remboursait redevient entière."""
    voulu = None if d.get("remettre") else 1
    op = db.execute("SELECT compte, montant, saisie, supprimee FROM operations WHERE id=?", (d["id"],)).fetchone()
    if not op:
        raise Erreur("Opération introuvable.")
    if op["supprimee"] == voulu:
        return
    db.execute("UPDATE operations SET supprimee=? WHERE id=?", (voulu, d["id"]))
    if op["saisie"]:
        bouger_solde(db, op["compte"], -op["montant"] if voulu else op["montant"])


def bouger_solde(db, compte, montant):
    """Un compte tenu à la main suit les opérations qu'on y note. Les autres ont le solde de leur banque : on n'y touche pas."""
    db.execute("UPDATE comptes SET solde=COALESCE(solde,0)+?, solde_date=? WHERE id=? AND source='manuel'", (montant, date.today().isoformat(), compte))


def saisir(db, d):
    """Note une opération tout de suite. Quand la banque l'envoie à son tour, les deux n'en font qu'une (base.ajouter_operations)."""
    somme = montant(d["montant"])
    if not somme or somme < 0:
        raise Erreur("Indique un montant plus grand que zéro.")
    libelle = " ".join(str(d.get("libelle") or "").split())[:80]
    categorie = d.get("categorie") or None
    if categorie and categorie not in moteur.CATEGORIES:
        raise Erreur("Catégorie inconnue.")
    if not libelle and not categorie:
        raise Erreur("Indique un nom ou une catégorie.")
    try:
        jour = date.fromisoformat(d.get("date") or date.today().isoformat())
    except ValueError:
        raise Erreur("Date illisible.")
    if not 0 <= (date.today() - jour).days <= 366:
        raise Erreur("La date doit être dans les douze derniers mois.")
    if not db.execute("SELECT 1 FROM comptes WHERE id=? AND type IN ('courant','epargne')", (d["compte"],)).fetchone():
        raise Erreur("Compte introuvable.")
    signe = somme if d.get("sens") == "entree" else -somme
    ident = db.execute("INSERT INTO operations(compte,date,libelle,montant,categorie,saisie) VALUES(?,?,?,?,?,?)",
                       (d["compte"], jour.isoformat(), libelle or categorie, signe, categorie, date.today().isoformat())).lastrowid
    bouger_solde(db, d["compte"], signe)
    return {"id": ident}


LOCALES = {
    "operation-supprimer": supprimer_operation, "titres-patrimoine": compter_titres,
    "note": noter, "saisir": saisir,
    "plan": regler_plan,
    "classer": classer, "budget": budget, "objectif": objectif, "suivre": suivre, "position": position,
    "objectif-supprimer": lambda db, d: db.execute("DELETE FROM objectifs WHERE id=?", (d["id"],)) and None,
    "plus-suivre": lambda db, d: db.execute("DELETE FROM suivis WHERE symbole=?", (d["symbole"],)) and None,
    "position-supprimer": lambda db, d: db.execute("DELETE FROM positions WHERE id=?", (d["id"],)) and None}


def mes_titres(db):
    with db.lecture() as l:
        suivis = [dict(r) for r in l.execute("SELECT * FROM suivis ORDER BY nom")]
        positions = [dict(r) for r in l.execute("SELECT * FROM positions")]
        compte = l.execute("SELECT solde, solde_date FROM comptes WHERE id=?", (TITRES,)).fetchone()
    c = {x["symbole"]: x for x in bourse.cotes([s["symbole"] for s in suivis])}
    for s in suivis:
        s |= {k: v for k, v in c.get(s["symbole"], {}).items() if k != "nom"}
    p = bourse.portefeuille(positions)
    # Un seul cours manquant ou périmé fausserait le total du jour : on garde alors la dernière valeur complète, avec sa date.
    neuf = (p["total"], date.today().isoformat())
    if compte and not p["incomplet"] and not p["ancien"] and tuple(compte) != neuf:
        fond.plus_tard(noter_titres, db, *neuf)
    return {"suivis": suivis, "portefeuille": p | {"compte": bool(compte)}}


def noter_titres(db, total, jour):
    with db.ecriture():
        db.execute("UPDATE comptes SET solde=?, solde_date=? WHERE id=?", (total, jour, TITRES))


def actualiser_changes(force=False):
    """Les taux de la BCE, seulement si un compte n'est pas en euros. Sans réseau, les derniers taux connus servent encore."""
    try:
        bce.actualiser(bases["reel"], force=force)
    except Exception as e:
        print("Taux de change :", type(e).__name__, flush=True)


def changes_de_fond():
    while True:
        actualiser_changes()
        time.sleep(3600)


def poser_soldes(db, site, comptes):
    """Enregistre les soldes lus sur ce PC, puis les envoie à l'app hébergée si elle est reliée : jamais ta connexion à la banque."""
    releve.doutes.oublier("web:" + site.cle)
    with db.ecriture():
        releve.enregistrer_site(db, site, comptes, date.today().isoformat())
        relais = base.lire_reglage(db, "relais")
    r = {"comptes": [c["nom"] for c in comptes if c["solde"] is not None], "sans": [c["nom"] for c in comptes if c["solde"] is None]}
    if relais:
        try:
            appareils.envoyer(*json.loads(relais), "soldes", {"mode": "reel", "site": site.cle, "comptes": comptes})
        except Erreur as e:  # les soldes sont déjà enregistrés ici : le dire, au lieu d'annoncer un échec
            r["relais"] = str(e)
    return r


def alertes_sources(alertes, etats):
    """Ajoute les sources en panne aux alertes du moteur, sans dire deux fois la même chose pour une banque."""
    renouveler = {a["banque"] for a in alertes if a["type"] == "session"}
    neuves = [a for a in sante.alertes(etats) if a["genre"] != "acces" or a["nom"] not in renouveler]
    dites = {a["nom"] for a in neuves}
    return neuves + [a for a in alertes if a["type"] != "panne" or a["banque"] not in dites]


def devise_de(d):
    c = str(d.get("devise") or "EUR").upper()
    if c not in devises.CONNUES:
        raise Erreur("Cette devise n'a pas de taux publié par la Banque centrale européenne.")
    return c


MARCHE = {  # lectures publiques : aucune donnée personnelle n'y entre
    "/api/marches": lambda q: [c | {"nom": dict(bourse.MARCHES)[c["symbole"]]} for c in bourse.cotes([m[0] for m in bourse.MARCHES])],
    "/api/chercher": lambda q: bourse.chercher(q["q"]),
    "/api/titre": lambda q: bourse.titre(q["s"]),
    "/api/mensuel": lambda q: bourse.mensuel(q["s"]),
    "/api/presse": lambda q: presse.presse(q["nom"][:120], q.get("genre", ""), q.get("jour")),
    "/api/actus": lambda q: presse.actus(),
    "/api/sujets": lambda q: presse.sujets(q.get("s", "").split(","))}


def action(nom, db, d):
    if nom == "categorie":
        if d["categorie"] not in moteur.CATEGORIES:
            raise Erreur("Catégorie inconnue.")
        with db.ecriture():
            op = db.execute("SELECT libelle FROM operations WHERE id=?", (d["id"],)).fetchone()
            if not op:
                raise Erreur("Opération introuvable.")
            if d.get("toujours"):
                cle = moteur.cle_marchand(op[0])
                db.execute("INSERT OR REPLACE INTO regles VALUES(?,?)", (cle, d["categorie"]))
                db.execute("UPDATE operations SET categorie=NULL WHERE id=?", (d["id"],))
            else:
                db.execute("UPDATE operations SET categorie=? WHERE id=?", (d["categorie"], d["id"]))
        return {}
    if nom == "ranger":
        noms = [str(x)[:60] for x in d["noms"]][:40]
        return claude_avis.ranger(noms, [c for c in moteur.CATEGORIES if c != "Autres"])
    if nom == "compte":
        if d["type"] not in TYPES:
            raise Erreur("Type de compte inconnu.")
        part = nombre(d.get("part") or 100, 1)
        if part > 100 or part != int(part):
            raise Erreur("Ta part est un nombre entier entre 1 et 100 %.")
        with db.ecriture():
            db.execute("UPDATE comptes SET nom=?, type=?, part=? WHERE id=?", (d["nom"].strip() or "Compte", d["type"], int(part), d["id"]))
            if d.get("solde") not in (None, ""):
                db.execute("UPDATE comptes SET solde=?, solde_date=? WHERE id=?",
                           (montant(d["solde"], d["type"]), date.today().isoformat(), d["id"]))
        return {}
    if nom == "ajouter":
        if d["type"] not in TYPES or not d["nom"].strip():
            raise Erreur("Indique un nom et un type de compte.")
        devise = devise_de(d)
        with db.ecriture():
            db.execute("INSERT INTO comptes(id,nom,banque,type,solde,solde_date,source,devise) VALUES(?,?,?,?,?,?,'manuel',?)",
                       ("manuel:" + uuid.uuid4().hex, d["nom"].strip(), d.get("banque", "").strip(), d["type"],
                        montant(d["solde"], d["type"]), date.today().isoformat(), devise))
        if devise != "EUR" and db is bases["reel"]:
            actualiser_changes(force=True)
        return {}
    if nom == "supprimer":
        with db.ecriture():  # seulement les comptes saisis à la main, avec ce qu'on y a noté, ou lus sur le site s'ils n'ont pas d'opération
            notees = "SELECT id FROM operations WHERE saisie IS NOT NULL AND compte IN (SELECT id FROM comptes WHERE id=? AND source='manuel')"
            db.execute(f"UPDATE operations SET rembourse=NULL WHERE rembourse IN ({notees})", (d["id"],))
            db.execute(f"DELETE FROM operations WHERE id IN ({notees})", (d["id"],))
            db.execute("DELETE FROM comptes WHERE id=? AND source IN ('manuel','web') "
                       "AND id NOT IN (SELECT compte FROM operations)", (d["id"],))
        return {}

    if nom in LOCALES:
        with db.ecriture():
            r = LOCALES[nom](db, d)
        return r or {}
    if nom == "rembourse":
        rembourser(db, d)
        return {}
    if nom == "avis":
        return claude_avis.avis(d["symbole"])

    if db is not bases["reel"]:
        raise Erreur("Passe d'abord sur « Mes données » : l'exemple ne se connecte pas aux banques.")
    if nom == "sauvegarde":
        sauvegarde.choisir(db, d.get("dossier"))
        return sauvegarde.etat(db)
    if nom == "relais":
        lien = appareils.relier(d["adresse"], d["code"])
        with db.ecriture():
            base.ecrire_reglage(db, "relais", json.dumps(lien))
        return {}
    if nom == "soldes":
        site, comptes = banques.site(d["site"]), appareils.verifier_soldes(d["comptes"], TYPES)  # déjà contrôlés, et confirmés au besoin, sur le PC
        with db.ecriture():
            releve.enregistrer_site(db, site, comptes, date.today().isoformat())
        return {}
    if nom == "code":
        qui = (None, "")
        if "comptes" in d:  # une invitation : jamais transformée par erreur en accès complet
            with db.lecture() as l:
                qui = partage.choisir(l, d)
            if not qui:
                raise Erreur("Indique un prénom et choisis au moins un compte.")
        r, code = appareils.reseau(PORT), appareils.nouveau_code(*qui)
        lien = f"{r['adresse']}/#associer/{code}" if r["etat"] == "pret" else None
        svg = lien and appareils.qr(lien)
        return {"code": code, "lien": lien, "qr": "data:image/svg+xml;base64," + base64.b64encode(svg).decode() if svg else None}
    if nom == "appareil-supprimer":
        with db.ecriture():
            db.execute("DELETE FROM appareils WHERE rowid=?", (d["id"],))
        return {}
    if nom == "csv":
        ops, ignorees, monnaie = lire_csv(base64.b64decode(d["contenu"]))
        devise = devise_de({"devise": monnaie})
        with db.ecriture():
            c = d.get("compte") or "csv:" + uuid.uuid4().hex
            if d.get("compte"):
                r = db.execute("SELECT devise FROM comptes WHERE id=?", (c,)).fetchone()
                if not r:
                    raise Erreur("Compte introuvable.")
                if monnaie and r[0] != devise:
                    raise Erreur(f"Ce fichier est en {devise} et ce compte en {r[0]} : importe-le vers un autre compte.")
            else:
                db.execute("INSERT INTO comptes(id,nom,type,devise) VALUES(?,?,'courant',?)", (c, d.get("nom", "").strip() or "Compte importé", devise))
            n = base.ajouter_operations(db, c, ops)
            if d.get("solde") not in (None, ""):
                db.execute("UPDATE comptes SET solde=?, solde_date=? WHERE id=?",
                           (montant(d["solde"]), date.today().isoformat(), c))
            db.execute("UPDATE comptes SET maj=COALESCE(maj,?) WHERE id=? AND source='csv'", (date.today().isoformat(), c))
        if devise != "EUR":
            actualiser_changes(force=True)
        return {"ajoutees": n, "deja": len(ops) - n, "ignorees": ignorees}
    if nom == "cle":
        with db.ecriture():
            banques.AGREGATEURS[banques.PAR_DEFAUT].configurer(db, d)
        return {}
    if nom == "connexion":
        with db.lecture() as l:
            a = banques.agregateur(l)
        url, secret, fin = a.connecter(d["banque"])
        with db.ecriture():
            base.ecrire_reglage(db, "connexion", json.dumps([secret, d["banque"], fin]))
        return {"url": url}
    if nom == "retour":
        with db.lecture() as l:
            a = banques.agregateur(l)
            secret, nom_banque, fin = json.loads(base.lire_reglage(l, "connexion", '["","",""]'))
        s = a.terminer(d["adresse"], secret, fin)
        with db.ecriture():
            releve.enregistrer_session(db, a.cle, s, nom_banque)
            db.execute("DELETE FROM reglages WHERE cle='connexion'")
        nom = "sync"
    if nom == "epargne":
        site = banques.site(d["site"])
        if not synchro.acquire(blocking=False):
            raise Erreur("Une lecture ou une synchro est déjà en cours.")
        try:
            comptes, absents = releve.lire_site(db, site)
            return poser_soldes(db, site, comptes) | {"absents": absents}
        except Douteux as e:
            if not e.ecarts:
                raise
            return {"doutes": [{"jeton": releve.doutes.garder("web:" + site.cle, lambda lus=e.lecture: poser_soldes(db, site, lus)), "nom": site.nom, "message": str(e), "ecarts": e.ecarts}]}
        finally:
            synchro.release()
    if nom == "confirmer":
        return releve.doutes.confirmer(d["jeton"])
    if nom == "sync":
        if not synchro.acquire(blocking=False):
            raise Erreur("Une synchro est déjà en cours.")
        try:
            bilan = releve.synchroniser(db)
            actualiser_changes()
            return {"bilan": bilan}
        finally:
            synchro.release()
    raise Erreur("Action inconnue.")


class Page(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True  # sinon chaque réponse attend 40 ms pour rien
    timeout = 120

    def log_message(self, *a):
        pass  # pas d'historique de consultation

    def repondre(self, code, corps, genre="application/json", **entetes):
        if not isinstance(corps, bytes):
            corps = json.dumps(corps, ensure_ascii=False, separators=(",", ":")).encode()
        if len(corps) > 1400 and not self.local and "gzip" in self.headers.get("Accept-Encoding", "") and "png" not in genre:
            corps, entetes["Content-Encoding"] = gzip.compress(corps, 5), "gzip"
        self.send_response(code)
        for k, v in {"Content-Type": genre + "; charset=utf-8", "Content-Length": len(corps),
                     "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
                     "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
                     "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
                     "Cross-Origin-Resource-Policy": "same-origin", "Cross-Origin-Opener-Policy": "same-origin",
                     "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()", **{k.replace("_", "-"): v for k, v in entetes.items()}}.items():
            self.send_header(k, str(v))
        self._headers_buffer.append(b"\r\n")  # en-têtes et contenu partent ensemble
        self.wfile.write(b"".join(self._headers_buffer) + (b"" if code == 304 else corps))
        self._headers_buffer = []

    @property
    def local(self):
        """Vrai pour une page ouverte sur ce PC. Tailscale signe ce qu'il transmet avec ses propres en-têtes."""
        return self.headers.get("Host") in HOTES and not any(k.lower().startswith(("x-forwarded", "tailscale-")) for k in self.headers)

    @property
    def jeton(self):
        c = SimpleCookie()
        try:
            c.load(self.headers.get("Cookie") or "")
        except CookieError:
            return ""
        return c["mb"].value if "mb" in c else ""

    def refuse(self):
        """Bloque les autres sites web qui viseraient ce serveur depuis ton navigateur."""
        global activite
        origine = self.headers.get("Origin")
        hote = self.headers.get("Host") or ""
        connu = hote in HOTES if self.local else bool(appareils.HOTE.fullmatch(hote))
        if not connu or (self.path.startswith("/api/") and self.headers.get("Sec-Fetch-Site") not in (None, "none", "same-origin")) or (origine and urlparse(origine).netloc != hote):
            self.close_connection = True
            self.repondre(403, {"erreur": "Accès refusé."})
            return True
        activite = time.monotonic()
        self.invite, chemin = None, urlparse(self.path).path
        if not self.local and chemin.startswith("/api/") and chemin != "/api/associer":
            with bases["reel"].lecture() as l:
                ok = appareils.reconnu(l, self.jeton)
                self.invite = appareils.invite(l, self.jeton) if ok else None
            if appareils.visites_en_attente():
                fond.plus_tard(appareils.noter_visites, bases["reel"])
            if not ok:
                self.close_connection = True
                self.repondre(401, {"erreur": "Cet appareil n'est pas associé.", "associer": True})
                return True
            if self.invite is not None and chemin not in (INVITE if self.command == "GET" else {"/api/dissocier"}):
                self.close_connection = True
                self.repondre(403, {"erreur": "Cet accès partagé est en lecture seule."})
                return True
        return False

    def do_GET(self):
        if self.refuse():
            return
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path in FICHIERS:
            f, genre = FICHIERS[u.path]
            corps = (WEB / f).read_bytes()
            marque = '"' + hashlib.sha256(corps).hexdigest()[:20] + '"'
            return self.repondre(304 if self.headers.get("If-None-Match") == marque else 200, corps, genre, ETag=marque, Cache_Control="no-cache")
        if self.invite is None:
            return self.lire(u, q, bases.get(q.get("mode")))
        # Quel que soit le mode demandé, un invité ne lit que sa copie, refaite dès que tes comptes ou opérations changent.
        v = moteur.vue(bases["reel"])
        self.lire(u, q, v.garder(("invite", date.today(), *sorted(self.invite)), lambda: partage.extrait(v, self.invite)))

    def lire(self, u, q, db):
        try:
            if u.path == "/api/vivant":
                return self.repondre(200, {"app": "mon-budget"})
            if u.path == "/api/etat" and self.invite is not None:
                return self.repondre(200, {**partage.etat(db, q.get("mois")), "local": False, "heberge": HEBERGE})
            if u.path == "/api/etat" and db:
                return self.repondre(200, self.etat(db, q.get("mois")))
            if u.path == "/api/annee" and db:
                return self.repondre(200, moteur.annee(db, int(q["an"]) if q.get("an") else None))
            if u.path == "/api/flux" and db:
                periode = q.get("periode", "mois")
                if periode not in ("mois", "3", "6", "12"):
                    raise ValueError
                return self.repondre(200, moteur.flux(db, periode, q.get("mois")))
            if u.path == "/api/remboursables" and db:
                return self.repondre(200, moteur.remboursables(db, int(q["id"])))
            if u.path == "/api/operations" and db:
                return self.repondre(200, moteur.chercher(db, q.get("q", "")[:80], q.get("cat", ""), sens=q.get("sens", ""), periode=q.get("periode", "")))
            if u.path == "/api/export" and db:
                o = moteur.chercher(db, q.get("q", "")[:80], q.get("cat", ""), 10 ** 6, q.get("sens", ""), q.get("periode", ""))["operations"]
                f = io.StringIO()
                w = csv.writer(f, delimiter=";")
                w.writerow(["Date", "Libellé", "Catégorie", "Compte", "Montant", "Ta part", "Note"])
                decimal = lambda c: f"{c / 100:.2f}".replace(".", ",")
                # Une apostrophe devant =, +, -, @ : un tableur n'exécutera pas un libellé comme une formule.
                sur = lambda t: "'" + t if t[:1] in "=+-@" else t
                w.writerows([x["date"], sur(x["libelle"]), x["cat"], sur(x["compte"]), decimal(x.get("entier", x["montant"])), decimal(x["montant"]), sur(x.get("note", ""))] for x in o)
                return self.repondre(200, ("\ufeff" + f.getvalue()).encode(), "text/csv", Content_Disposition='attachment; filename="operations.csv"')
            if u.path == "/api/appareils":
                l, noms = partage.lister(bases["reel"]), moteur.noms_courts(moteur.lire_comptes(bases["reel"]))
                return self.repondre(200, {"appareils": l, "comptes": list(noms.items()), "permanent": PERMANENT, "service": str(WEB.parent / "mon-budget.service"), **appareils.reseau(PORT)} if self.local or HEBERGE else {"distant": True})
            if u.path == "/api/sauvegarde":
                return self.repondre(200, sauvegarde.etat(bases["reel"]) if self.local else {"distant": True})
            if u.path == "/api/titres" and db:
                return self.repondre(200, mes_titres(db))
            if u.path in MARCHE:
                return self.repondre(200, MARCHE[u.path](q))
            if u.path == "/api/banques":
                with bases["reel"].lecture() as l:
                    a = banques.agregateur(l)
                return self.repondre(200, a.banques())
        except Erreur as e:
            return self.repondre(400, {"erreur": str(e)})
        except (KeyError, ValueError):
            return self.repondre(400, {"erreur": "Demande invalide."})
        self.repondre(404, {"erreur": "Introuvable."})

    def etat(self, db, mois):
        e = moteur.etat(db, mois)
        with db.lecture() as l:
            reglages = json.loads(base.lire_reglage(l, "plan", "{}"))
            sessions = [dict(r) for r in l.execute("SELECT banque, fin FROM sessions")]
            suivies, titres = sante.bilan(l), l.execute("SELECT 1 FROM positions LIMIT 1").fetchone()
        with bases["reel"].lecture() as l:
            cle, relais = banques.configure(l), base.lire_reglage(l, "relais")
        # Les cours ne concernent que ceux qui ont des titres ; la presse et le change n'ont pas à alarmer l'accueil.
        marches = sante.marches.bilan()
        alertes = alertes_sources(e["alertes"], suivies + [m for m in marches if titres and m["cle"] == "yahoo"])
        return e | {
            "alertes": alertes, "sources": {"banques": suivies, "marches": marches},
            "plan": plan.etablir(e["comptes"], e["essentiel"], e["trier"], e["objectifs"], e["vie"]["solde"], reglages),
            "livrets": [[n, round(t * 100, 2), p // 100] for n, _, t, p in plan.LIVRETS], "cle": cle, "sessions": sessions,
            "local": self.local, "heberge": HEBERGE, "relais": json.loads(relais)[0] if relais and self.local else None}

    def do_POST(self):
        if self.refuse():
            return
        taille = self.headers.get("Content-Length") or "0"
        taille = int(taille) if taille.isascii() and taille.isdigit() else -1
        # Avant l'association, un inconnu n'envoie qu'un code : quelques octets suffisent.
        if self.headers.get("X-Budget") != "1" or not 0 <= taille <= (4096 if self.path == "/api/associer" else 20_000_000):
            self.close_connection = True
            return self.repondre(403, {"erreur": "Accès refusé."})
        try:
            d, nom = json.loads(self.rfile.read(taille) or b"{}"), urlparse(self.path).path.removeprefix("/api/")
            if nom == "associer":
                jeton = appareils.associer(bases["reel"], d["code"], d.get("nom", ""))
                return self.repondre(200, {}, Set_Cookie=f"mb={jeton}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict")
            if nom == "dissocier":
                appareils.oublier(bases["reel"], self.jeton)
                return self.repondre(200, {}, Set_Cookie="mb=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict")
            if nom in SUR_PC and not self.local:
                raise Erreur("Cette action se fait sur le PC fixe.")
            db = bases[d.pop("mode")]
            self.repondre(200, action(nom, db, d))
        except Erreur as e:
            self.repondre(400, {"erreur": str(e)})
        except (KeyError, ValueError, TypeError, AttributeError):
            self.repondre(400, {"erreur": "Demande invalide : vérifie les champs saisis."})


def empreinte():
    ici = Path(__file__).resolve().parent
    return {f: f.stat().st_mtime_ns for f in sorted((*ici.glob("*.py"), *ici.glob("*/*.py"), *ici.glob("sources/*/*.py")))}


def code_valide():
    try:
        for f in empreinte():
            compile(f.read_text(), str(f), "exec")
        return True
    except (SyntaxError, ValueError, OSError):
        return False


def surveiller(serveur):
    """Arrête l'app au repos, et la redémarre sur place quand son code a changé."""
    depart = vu = empreinte()
    while PERMANENT or time.monotonic() - activite < VEILLE:
        time.sleep(2)
        avant, vu = vu, empreinte()
        # On attend que les fichiers soient stables, valides, et qu'aucune lecture ne soit en cours.
        if vu != depart and vu == avant and code_valide() and synchro.acquire(blocking=False):
            serveur.relancer = True
            break
    serveur.shutdown()


def synchro_de_fond():
    """Toutes les 8 h, même sans page ouverte : tes autres appareils trouvent des données fraîches."""
    db, attente = bases["reel"], 300
    while True:
        time.sleep(attente)
        attente = 1200
        with db.lecture() as l:
            dates = [r[0] or "" for r in l.execute("SELECT maj FROM comptes WHERE source='sync' AND uid IS NOT NULL")]
        if not dates or min(dates) > (datetime.now() - timedelta(hours=8)).isoformat() or not synchro.acquire(blocking=False):
            continue
        try:
            releve.synchroniser(db)
        except Exception as e:  # réseau coupé, banque en panne : on réessaiera
            print("Synchro de fond :", type(e).__name__, flush=True)
            attente = 2 * 3600
        finally:
            synchro.release()


def main():
    signal.signal(signal.SIGTERM, signal.default_int_handler)  # « kill » et systemd : même fermeture propre que Ctrl+C
    try:
        bases["reel"] = base.ouvrir()
    except stockage.BaseIllisible as e:
        sys.exit(str(e))
    try:
        s = ThreadingHTTPServer(("127.0.0.1", PORT), Page)
    except OSError as e:
        sys.exit(f"Impossible d'ouvrir le port {PORT} : {e}")
    bases["demo"] = demo.creer()
    s.daemon_threads, s.relancer = True, False
    fond.demarrer(bases["reel"])
    threading.Thread(target=surveiller, args=(s,), daemon=True).start()
    threading.Thread(target=sauvegarde.en_continu, args=(bases["reel"],), daemon=True).start()
    threading.Thread(target=changes_de_fond, daemon=True).start()
    if PERMANENT:
        threading.Thread(target=synchro_de_fond, daemon=True).start()
    print(f"Mon Budget : http://127.0.0.1:{PORT}")
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        pass
    s.server_close()
    bases["reel"].close()  # laisse finir une écriture en cours, puis range le journal de SQLite dans la base
    if s.relancer:
        os.execv(sys.executable, [sys.executable, str(Path(__file__).resolve())])


if __name__ == "__main__":
    main()
