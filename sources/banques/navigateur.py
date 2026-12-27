"""Lecture des soldes d'épargne dans une fenêtre où l'utilisateur se connecte lui-même, par le protocole DevTools de Chromium.

Ce module ne remplit aucun champ, ne lit aucun mot de passe et ne clique nulle part.
Il attend que la liste des comptes soit affichée, lit noms et soldes, puis ferme.
Le navigateur est piloté par un canal privé (pipe) : aucun port n'est ouvert.
"""
import fcntl
import json
import os
import re
import select
import shutil
import signal
import subprocess
import time
from dataclasses import dataclass

import base
from argent import centimes
from sources.contrat import Abandon, Erreur, FormatChange, Site

# Helium en dernier : son uBlock intégré retient les pages 30 s ou plus sur un profil séparé.
NAVIGATEURS = ("brave-origin", "brave", "chromium", "google-chrome-stable", "helium-browser", "helium")
ATTENTE = 6 * 60
FERMEE = "La fenêtre a été fermée avant la lecture des soldes."


class Navigateur:
    def __init__(self, options=()):
        prog = next(filter(None, map(shutil.which, NAVIGATEURS)), None)
        if not prog:
            raise Erreur("Aucun navigateur compatible trouvé (Helium, Brave ou Chromium).")
        profil = base.DOSSIER / ("navigateur-" + os.path.basename(prog))
        profil.mkdir(parents=True, exist_ok=True, mode=0o700)
        ordres, self.ecrire = os.pipe()
        self.lire, reponses = os.pipe()
        # Le navigateur attend ses ordres sur le canal 3 et répond sur le 4.
        a, b = fcntl.fcntl(ordres, fcntl.F_DUPFD, 20), fcntl.fcntl(reponses, fcntl.F_DUPFD, 20)
        try:
            self.proc = subprocess.Popen(
                ["bash", "-c", f'exec "$0" "$@" 3<&{a} 4>&{b} {a}<&- {b}>&-', prog, "--remote-debugging-pipe",
                 f"--user-data-dir={profil}", "--no-first-run", "--no-default-browser-check", *options, "about:blank"],
                pass_fds=(a, b), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                start_new_session=True, env=base.environnement())
        finally:
            for f in (ordres, reponses, a, b):
                os.close(f)
        self.tampon, self.numero = b"", 0

    def attacher(self, onglet):
        return self.ordre("Target.attachToTarget", targetId=onglet, flatten=True).get("sessionId")

    def pages(self):
        return [t for t in self.ordre("Target.getTargets").get("targetInfos", []) if t["type"] == "page"]

    def onglet(self, adresse):
        """Ouvre l'adresse et ferme les autres fenêtres de ce profil réservé à l'app :
        fenêtre vide, page d'accueil de Brave, onglets rouverts de la fois précédente."""
        o = self.ordre("Target.createTarget", url="about:blank").get("targetId")
        session = self.attacher(o)
        self.ordre("Page.navigate", session, delai=60, url=adresse)
        fin = time.monotonic() + 3
        while time.monotonic() < fin:  # certaines n'apparaissent qu'après un instant
            for p in self.pages():
                if p["targetId"] != o:
                    self.ordre("Target.closeTarget", targetId=p["targetId"])
            self.patienter(0.3)
        return o, session

    def message(self, fin):
        """Prochain message du navigateur, ou None une fois l'heure « fin » passée."""
        while b"\0" not in self.tampon:
            reste = fin - time.monotonic()
            if reste <= 0 or not select.select([self.lire], [], [], reste)[0]:
                return None
            morceau = os.read(self.lire, 1 << 16)
            if not morceau:
                raise Abandon(FERMEE)
            self.tampon += morceau
        brut, self.tampon = self.tampon.split(b"\0", 1)
        return json.loads(brut)

    def patienter(self, duree):
        fin = time.monotonic() + duree
        while self.message(fin):
            pass

    def ordre(self, methode, session=None, delai=20, **params):
        self.numero += 1
        m = {"id": self.numero, "method": methode, "params": params}
        if session:
            m["sessionId"] = session
        fin = time.monotonic() + delai
        try:
            os.write(self.ecrire, json.dumps(m).encode() + b"\0")
        except BrokenPipeError:
            raise Abandon(FERMEE)
        while True:
            r = self.message(fin)
            if r is None:
                raise Erreur("La fenêtre de la banque ne répond plus.")
            if r.get("id") == self.numero:
                return r.get("result") or {}

    def fermer(self):
        try:
            self.ordre("Browser.close", delai=3)
        except Erreur:
            pass
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            os.killpg(self.proc.pid, signal.SIGTERM)
            self.proc.wait(5)
        os.close(self.ecrire)
        os.close(self.lire)


def details_pret(d):
    """Taux en %, montants en centimes, dates ISO. Ce qui n'est pas lisible est laissé de côté."""
    res = {}
    for k in ("initial", "mensualite"):
        try:
            res[k] = abs(centimes(d[k]))
        except (ValueError, TypeError, KeyError):
            pass
    try:
        res["taux"] = float(re.sub(r"[%\s]", "", str(d["taux"])).replace(",", "."))
    except (ValueError, KeyError):
        pass
    for k in ("prochaine", "fin"):
        v = str(d.get(k) or "")
        m = re.match(r"(\d{4})-?(\d\d)-?(\d\d)", v) or re.match(r"(\d\d)/(\d\d)/(\d{4})", v)
        if m:
            res[k] = "-".join(m.groups() if len(m[1]) == 4 else m.groups()[::-1])
    return res


class Lecteur:
    """Exécute le script de la banque dans la page. Il renvoie une liste de comptes, un état, ou rien."""

    def __init__(self, site):
        self.script = site.script.replace("ORIGINE", json.dumps(site.origine), 1)
        self.precedent, self.etat, self.change = None, None, False

    def lire(self, nav, session):
        r = nav.ordre("Runtime.evaluate", session, delai=90, expression=self.script, awaitPromise=True, returnByValue=True)
        lus = (r.get("result") or {}).get("value")
        if isinstance(lus, dict):
            self.etat, self.change = str(lus.get("etat"))[:80], bool(lus.get("change"))
            return None
        if lus is None:
            return None
        if lus == self.precedent:  # deux lectures identiques : la page a fini de charger
            return lus
        self.precedent = lus
        return None

    def bilan(self):
        return f" (dernier état : {self.etat})" if self.etat else ""


@dataclass(frozen=True)
class SiteBancaire(Site):
    """Une banque lue dans son propre site. Pour en ajouter une : un script qui renvoie
    [{id, nom, banque, type, solde}], ou {etat, change} tant que la liste n'est pas lisible (change : le site n'a plus la forme attendue)."""
    cle: str
    nom: str
    origine: str
    depart: str
    script: str
    siens: tuple = ("",)  # noms sous lesquels cette banque désigne ses propres comptes, parmi ceux qu'elle agrège

    def relever(self, options=(), attente=ATTENTE):
        nav = Navigateur(options)
        lecteur, sessions, prete = Lecteur(self), {}, False
        try:
            premier, session = nav.onglet(self.origine + self.depart)
            sessions[premier], prete = session, True
            fin = time.monotonic() + attente
            while time.monotonic() < fin:
                nav.patienter(1.5)
                pages = nav.pages()
                if not any(p["targetId"] in sessions or p["url"].startswith(self.origine) for p in pages):
                    raise Abandon(FERMEE)
                for p in pages:
                    if not p["url"].startswith(self.origine + "/"):
                        continue
                    if p["targetId"] not in sessions:
                        sessions[p["targetId"]] = nav.attacher(p["targetId"])
                    lus = lecteur.lire(nav, sessions[p["targetId"]])
                    if lus is not None:
                        return self.interpreter(lus)
            raise Abandon("Temps écoulé : la liste de tes comptes n'est pas apparue." + lecteur.bilan())
        except Abandon as e:
            if lecteur.change:  # connecté, mais la page n'a plus la forme attendue : ce n'est pas l'utilisateur qui a renoncé
                raise FormatChange(f"Le site de {self.nom} a changé : ses soldes ne sont plus lisibles{lecteur.bilan()}. Rien n'a été modifié.")
            raise Abandon(FERMEE + lecteur.bilan()) if prete and str(e) == FERMEE else e  # on dit où en était la lecture
        finally:
            nav.fermer()

    def interpreter(self, bruts):
        """Garde les comptes de cette banque. Un solde illisible arrête tout, plutôt que d'enregistrer 0."""
        res = []
        for c in bruts:
            if c["banque"].upper() not in self.siens:
                continue  # compte d'une autre banque, agrégé par celle-ci
            if not c["nom"] or not c["id"]:
                raise FormatChange(f"La page de {self.nom} a changé. Rien n'a été modifié.")
            if c["type"] == "pret" and c["solde"] is None:
                # Un prêt sans montant ne doit pas bloquer les livrets, ni être compté pour 0.
                res.append({"id": c["id"], "nom": c["nom"], "type": "pret", "solde": None})
                continue
            try:
                solde = centimes(c["solde"])
            except (ValueError, TypeError):
                raise FormatChange(f"Solde illisible pour « {c['nom']} ». Rien n'a été modifié.")
            res.append({"id": c["id"], "nom": c["nom"], "type": c["type"], "solde": -abs(solde) if c["type"] == "pret" else solde})
            if c.get("details"):
                res[-1]["details"] = details_pret(c["details"])
        return res
