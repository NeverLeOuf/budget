"""L'interface, dans un vrai navigateur invisible et avec les données fictives : modules, pages, mises à jour ciblées, transitions."""
import json, os, re, subprocess, sys, tempfile, time, unittest, urllib.request
from pathlib import Path
from unittest import mock

import argent, base
from sources.banques.navigateur import Navigateur

ICI = Path(__file__).resolve().parent
PORT = 8798
ADRESSE = f"http://127.0.0.1:{PORT}"
PAGES = ("accueil", "patrimoine", "operations", "operations/Courses/12", "trier", "budget", "budget/reguliers", "budget/objectifs", "budget/bilan", "plan",
         "flux", "comptes", "bourse", "actus", "outils", "outils/partage", "outils/achat", "outils/interets", "outils/securite", "outils/livrets", "outils/pret",
         "outils/impots", "outils/choc", "outils/liberte")
DU_MOIS = ("accueil", "patrimoine", "budget", "budget/reguliers", "budget/bilan", "plan", "flux", "comptes", "trier")  # dessinées depuis l'état du mois


class Fenetre(Navigateur):
    """Le navigateur de l'app, avec en plus la liste de ce qui s'est mal passé dans la page."""
    def __init__(self):
        self.erreurs = []
        super().__init__(("--headless=new", "--disable-gpu", "--password-store=basic", "--window-size=1280,900"))
        self.session = self.attacher(self.ordre("Target.createTarget", url="about:blank")["targetId"])
        self.ordre("Runtime.enable", self.session)
        self.ordre("Page.enable", self.session)
        self.ordre("Page.addScriptToEvaluateOnNewDocument", self.session, source="if (location.protocol === 'http:') localStorage.mode ||= 'demo'")

    def message(self, fin):
        m = super().message(fin)
        if m and m.get("method") == "Runtime.exceptionThrown":
            d = m["params"]["exceptionDetails"]
            self.erreurs.append((d.get("exception") or {}).get("description") or d.get("text"))
        elif m and m.get("method") == "Runtime.consoleAPICalled" and m["params"]["type"] == "error":
            self.erreurs.append(" ".join(str(a.get("description") or a.get("value")) for a in m["params"]["args"]))
        self.erreurs = [e for e in self.erreurs if "Pas de réponse du fournisseur" not in e]  # cours et presse : coupés exprès
        return m

    def js(self, code):
        """Exécute un corps de fonction asynchrone. Les modules de l'app y sont : etat, nav, api, rendu, animation, format."""
        noms = {"etat": "etat", "nav": "navigation", "api": "api", "rendu": "rendu", "animation": "animation", "format": "format"}
        debut = "".join(f"const {n} = await import('/js/noyau/{f}.js');" for n, f in noms.items())
        aide = "const pause = ms => new Promise(r => setTimeout(r, ms)), page = document.querySelector('#contenu');"
        r = self.ordre("Runtime.evaluate", self.session, delai=60, expression=f"(async () => {{{debut}{aide}{code}}})()", awaitPromise=True, returnByValue=True)
        if "exceptionDetails" in r:
            raise AssertionError(r["exceptionDetails"]["exception"].get("description"))
        return r["result"].get("value")

    def ouvrir(self, page="accueil"):
        self.ordre("Page.navigate", self.session, url="about:blank")
        self.ordre("Page.navigate", self.session, url=f"{ADRESSE}/#{page}")
        fin = time.monotonic() + 20
        while time.monotonic() < fin:
            r = self.ordre("Runtime.evaluate", self.session, expression="!!document.querySelector('#contenu h1')", returnByValue=True)
            if (r.get("result") or {}).get("value"):
                return
            self.patienter(0.05)
        raise AssertionError(f"La page {page} ne s'affiche pas : {self.erreurs}")

    def taille(self, largeur, hauteur, tactile=False):
        self.ordre("Emulation.setDeviceMetricsOverride", self.session, width=largeur, height=hauteur, deviceScaleFactor=1, mobile=tactile)

    def calme(self, oui):
        self.ordre("Emulation.setEmulatedMedia", self.session, features=[{"name": "prefers-reduced-motion", "value": "reduce" if oui else "no-preference"}])


class Interface(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Un serveur à part, sur une base vide. Les services de cours et de presse sont injoignables : rien ne dépend du réseau.
        muet = "http://127.0.0.1:9"
        milieu = {**os.environ, "BUDGET_DONNEES": tempfile.mkdtemp(), "BUDGET_PORT": str(PORT), "https_proxy": muet, "HTTPS_PROXY": muet, "http_proxy": muet, "HTTP_PROXY": muet, "no_proxy": "", "NO_PROXY": ""}
        cls.serveur = subprocess.Popen([sys.executable, "serveur.py"], cwd=ICI, env=milieu, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.addClassCleanup(cls.arreter)
        for _ in range(100):
            try:
                urllib.request.build_opener(urllib.request.ProxyHandler({})).open(ADRESSE, timeout=2).close(); break
            except OSError:
                time.sleep(0.1)
        profil = mock.patch.object(base, "DOSSIER", Path(tempfile.mkdtemp()))
        profil.start(); cls.addClassCleanup(profil.stop)
        cls.f = Fenetre(); cls.addClassCleanup(cls.f.fermer)

    @classmethod
    def arreter(cls):
        cls.serveur.terminate(); cls.serveur.wait(10)

    def setUp(self):
        self.f.erreurs.clear(); self.f.taille(1280, 900); self.f.calme(True)
        self.f.ouvrir()
        self.f.js("etat.poserMasque(false); localStorage.clear(); localStorage.mode = 'demo';")

    def test_modules_declares(self):
        """Chaque module est préchargé par la page et gardé par le service worker : l'un oublié, l'app ne s'ouvre plus hors ligne."""
        disque = sorted("/js/" + p.relative_to(ICI / "web/js").as_posix() for p in (ICI / "web/js").rglob("*.js"))
        self.assertEqual(sorted(re.findall(r'modulepreload" href="([^"]+)"', (ICI / "web/index.html").read_text())), disque)
        self.assertEqual(sorted(re.findall(r"'(/js/[^']+)'", (ICI / "web/sw.js").read_text())), disque)

    def test_calculs(self):
        """Un montant tapé se lit pareil dans la page et sur le serveur ; les partages tombent juste au centime."""
        for t in ("1 234,56", "-12,30 €", "1.234,56", "1,234.56", "19.99", "0,005", "1250", "1.250", "−3,1", "12,345", ",5", "2 000 000,01"):
            self.assertEqual(self.f.js(f"return format.centimes({json.dumps(t)})"), argent.centimes(t), t)
        for t in ("", "abc", "1,2,3", "1.2.3,4,5"):
            self.assertIsNone(self.f.js(f"return format.centimes({json.dumps(t)})"), t)
        r = self.f.js("""const {equilibrer} = await import('/js/pages/outils/partage.js');
          return equilibrer(['Moi', 'Léa', 'Tom'], [{qui: 'Moi', montant: 1000}, {qui: 'Léa', montant: 1}]);""")
        self.assertEqual(sum(m for _, vers, m in r if vers == "Moi"), 666)
        self.assertEqual({de for de, _, _ in r}, {"Léa", "Tom"})
        r = self.f.js("""const {avenirs} = await import('/js/pages/projection.js');
          return [avenirs(100000, 10000, 10, 0), avenirs(100000, 10000, 10, .6), avenirs(100000, 10000, 10, .6)];""")
        self.assertEqual(r[1], r[2])  # mêmes tirages d'une fois à l'autre
        self.assertEqual((r[0]["verse"], round(r[0]["res"][-1][2])), (1300000, 1300000))
        _, bas, milieu, haut = r[1]["res"][-1]
        self.assertTrue(bas < milieu < haut)

    def test_pages(self):
        """Toutes les pages, sur ordinateur puis sur un écran d'iPhone : un titre, aucune erreur, rien qui dépasse en largeur."""
        for largeur, hauteur, tactile in ((1280, 900, False), (390, 844, True)):
            self.f.taille(largeur, hauteur, tactile)
            for p in PAGES:
                with self.subTest(page=p, largeur=largeur):
                    r = self.f.js(f"nav.aller('{p}'); await pause(120); return [document.querySelector('#contenu h1')?.textContent, document.documentElement.scrollWidth, page.textContent.length]")
                    self.assertTrue(r[0]); self.assertLessEqual(r[1], largeur); self.assertGreater(r[2], 80)
                    self.assertEqual(self.f.erreurs, [])

    def test_mode_discret(self):
        """Montants masqués : plus un seul chiffre en euros sur les pages qui montrent tes comptes."""
        self.f.js("document.querySelector('#masquer').click()")
        for p in ("accueil", "patrimoine", "operations", "budget", "budget/bilan", "budget/reguliers", "plan", "flux", "comptes"):
            visibles = self.f.js(f"nav.aller('{p}'); await pause(250); return [...page.innerText.matchAll(/[^\\n]*\\d[\\s\\u202f\\u00a0]?€[^\\n]*/g)].map(x => x[0])")
            # Seuls restent des montants écrits d'avance dans les textes, les mêmes pour tout le monde.
            self.assertEqual([v for v in visibles if "50 € par mois" not in v], [], p)

    def test_mise_a_jour_ciblee(self):
        """Une page mise à jour bloc par bloc est identique à la même page dessinée d'un coup : aucun bloc n'est oublié."""
        for p in DU_MOIS:
            with self.subTest(page=p):
                r = self.f.js(f"""
                  const texte = () => page.innerHTML.replace(/g\\d+/g, 'g').replace(/ style="opacity[^"]*"/g, '');
                  nav.aller('{p}'); await pause(200);
                  const avant = texte(), [recent, precedent] = etat.E.tous_mois;
                  await nav.allerMois(precedent); await pause(250);
                  const cible = texte();
                  rendu.vider(page); nav.dessiner(); await pause(250);
                  const complet = texte();
                  await nav.allerMois(recent); await pause(250);
                  return [cible === complet, texte() === avant];""")
                self.assertEqual(r, [True, True])

    def test_blocs_gardes(self):
        """Fixer une limite ne touche qu'aux blocs concernés : une saisie en cours ailleurs dans la page reste là."""
        r = self.f.js("""
          nav.aller('patrimoine'); await pause(200);
          const curseur = page.querySelector('input[type=range]'), entete = page.querySelector('h1');
          curseur.value = 42000; curseur.focus();
          await api.envoyer('budget', {categorie: 'Courses', montant: '123'}); await nav.charger();
          const gardes = [page.contains(curseur), page.contains(entete), document.activeElement === curseur, +curseur.value];
          nav.aller('budget'); await pause(200);
          const chiffres = page.querySelector('.tuiles'), limites = page.querySelector('.principal .barre');
          await api.envoyer('budget', {categorie: 'Courses', montant: '456'}); await nav.charger();
          const apres = [page.contains(chiffres), page.contains(limites), page.textContent.includes('sur 456')];
          await api.envoyer('budget', {categorie: 'Courses', montant: ''}); await nav.charger();
          return [gardes, apres];""")
        self.assertEqual(r, [[True, True, True, 42000], [True, False, True]])

    def test_transitions(self):
        """Un montant passe par des valeurs intermédiaires et finit juste ; une courbe aussi. Rien ne bouge si l'appareil demande le calme."""
        suivre = """
          nav.aller('patrimoine'); await pause(250);
          const releve = () => [page.querySelector('.figure path[stroke]').getAttribute('d'), page.querySelector('[data-anime^="projection"]').textContent];
          etat.vue.annees = '%s'; etat.vue.duree = '%s';
          nav.dessiner(); await pause(80);
          const pendant = releve(); await pause(700);
          const fin = releve();
          rendu.vider(page); nav.dessiner(); await pause(100);
          return [pendant, fin, releve()];"""
        self.f.calme(False)
        pendant, fin, juste = self.f.js(suivre % ("30", "30"))
        self.assertEqual(fin, juste)
        self.assertNotEqual(pendant[0], fin[0]); self.assertNotEqual(pendant[1], fin[1])
        self.f.calme(True)
        pendant, fin, juste = self.f.js(suivre % ("10", "182"))
        self.assertEqual(pendant, fin); self.assertEqual(fin, juste)

    def test_clavier(self):
        """Changer un réglage au clavier garde le focus sur le même bouton, même si son bloc est refait."""
        r = self.f.js("""
          nav.aller('flux'); await pause(250);
          const b = [...page.querySelectorAll('.choix button')].find(x => x.textContent === '6 mois');
          b.focus(); b.click(); await pause(100);
          return [document.activeElement.textContent, document.activeElement.getAttribute('aria-pressed'), page.contains(b)];""")
        self.assertEqual(r, ["6 mois", "true", False])


if __name__ == "__main__":
    unittest.main(warnings="ignore")
