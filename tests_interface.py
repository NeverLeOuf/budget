"""L'interface, dans un vrai navigateur invisible et avec les données fictives : modules, pages, mises à jour ciblées, transitions."""
import json, os, re, subprocess, sys, tempfile, time, unittest, urllib.request
from pathlib import Path
from unittest import mock

import argent, base
from sources.banques.navigateur import Navigateur

ICI = Path(__file__).resolve().parent
PORT = 8798
ADRESSE = f"http://127.0.0.1:{PORT}"
PAGES = ("accueil", "patrimoine", "operations", "operations/Courses/12", "trier", "budget", "budget/reguliers", "budget/bilan", "plan",
         "flux", "reglages/apparence", "bourse", "actus", "outils", "outils/partage", "outils/achat", "outils/interets", "outils/securite", "outils/livrets", "outils/pret",
         "outils/impots", "outils/choc", "outils/liberte")
DU_MOIS = ("accueil", "patrimoine", "budget", "budget/reguliers", "budget/bilan", "plan", "flux", "trier")  # dessinées depuis l'état du mois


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
        fichiers = lambda genre: sorted("/" + p.relative_to(ICI / "web").as_posix() for p in (ICI / "web" / genre).rglob("*." + genre))
        page, garde = (ICI / "web/index.html").read_text(), (ICI / "web/sw.js").read_text()
        self.assertEqual(sorted(re.findall(r'modulepreload" href="([^"]+)"', page)), fichiers("js"))
        self.assertEqual(sorted(re.findall(r'stylesheet" href="([^"]+)"', page)), fichiers("css"))
        self.assertEqual(sorted(re.findall(r"'(/(?:js|css)/[^']+)'", garde)), sorted(fichiers("js") + fichiers("css")))

    def test_jetons(self):
        """Tailles de texte, rayons, espacements et couleurs ne se choisissent que dans jetons.css."""
        for f in (ICI / "web/css").glob("*.css"):
            if f.name == "jetons.css":
                continue
            t = f.read_text()
            self.assertEqual(re.findall(r"font-size: *[\d.]+px|border-radius: *[\d.]+(?:px|%)", t), [], f.name)
            ecarts = [v for v in re.findall(r"(?:padding|margin|gap)[a-z-]*: ([^;]+);", t) if "env(" not in v and re.search(r"\dpx", v)]
            self.assertLessEqual(set(ecarts), {"1px", "2px"}, f.name)  # les filets entre deux cases
            self.assertEqual(re.findall(r"(?:transition|animation)[^;]*?\b\d+(?:\.\d+)?m?s\b", t.replace("souffle 1.2s", "")), [], f.name)
            self.assertLessEqual({c.lower() for c in re.findall(r"#[0-9a-fA-F]{3,8}\b(?=[; )])", t)}, {"#fff", "#d6006d", "#4c7a12", "#c8102e"}, f.name)  # QR code et logos des banques

    def test_contrastes(self):
        """WCAG AA pour chaque préréglage, en clair et en sombre : 4,5 pour un texte, 3 pour un graphique."""
        r = self.f.js("""
          const {PRESETS} = await import('/js/noyau/theme.js');
          const toile = document.createElement('canvas').getContext('2d', {willReadFrequently: true}), essai = document.body.appendChild(document.createElement('i'));
          const lum = c => {
            toile.clearRect(0, 0, 1, 1); toile.fillStyle = c; toile.fillRect(0, 0, 1, 1);
            const [r, g, b] = [...toile.getImageData(0, 0, 1, 1).data].map(x => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const couleur = n => { essai.style.color = `var(--${n})`; return getComputedStyle(essai).color; };
          const contraste = (a, b) => { const [x, y] = [lum(couleur(a)), lum(couleur(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
          const rates = [], racine = document.documentElement.dataset;
          for (const theme of ['clair', 'sombre']) for (const [preset] of PRESETS) {
            racine.theme = theme; racine.preset = preset || 'ocean';
            const voir = (textes, fonds, mini) => { for (const a of textes) for (const b of fonds) { const c = contraste(a, b); if (c < mini) rates.push(`${theme} ${preset} ${a}/${b} ${c.toFixed(2)}`); } };
            voir(['encre', 'doux', 'accent', 'gain', 'perte', 'alerte'], ['carte', 'fond', 'creux'], 4.5);
            voir(['sur-accent'], ['accent'], 4.5);
            voir(['cat-1', 'cat-2', 'cat-3', 'cat-4', 'cat-autre'], ['carte', 'fond', 'creux'], 3);
          }
          essai.remove(); delete racine.theme; delete racine.preset;
          return rates;""")
        self.assertEqual(r, [])

    def test_echelle(self):
        """L'échelle ne grossit pas en douce : sept espacements, quatre rayons. Les styles écrits dans les pages s'y tiennent aussi."""
        t = (ICI / "web/css/jetons.css").read_text()
        self.assertEqual(re.findall(r"--e\d: (\w+);", t), ["4px", "8px", "12px", "16px", "24px", "32px", "48px"])
        self.assertEqual(re.findall(r"--rayon-\w+: (\w+);", t), ["8px", "12px", "16px", "999px"])
        for f in (ICI / "web/js").rglob("*.js"):
            valeurs = {v for s in re.findall(r"(?:margin|padding|gap)[a-z-]*:([^;'\"`]+)", f.read_text()) for v in re.findall(r"(\d+)px", s)}
            self.assertLessEqual(valeurs, {"4", "8", "12", "16", "24", "32", "48"}, f.name)

    def test_themes(self):
        """Le choix est repris dès l'ouverture, avant le premier affichage, et « automatique » ne laisse aucune trace."""
        self.f.js("""const t = await import('/js/noyau/theme.js'); t.choisirTheme('sombre'); t.choisirPreset('foret');""")
        self.f.ouvrir()
        r = self.f.js("""
          const fond = () => getComputedStyle(document.body).backgroundColor, t = await import('/js/noyau/theme.js');
          const nuit = [document.documentElement.dataset.theme, t.preset(), fond(), document.querySelector('meta[name=theme-color]').content];
          t.choisirTheme('clair'); t.choisirPreset('');
          const jour = fond(); t.choisirTheme('');
          return [nuit, jour, localStorage.theme ?? null, localStorage.preset ?? null];""")
        self.assertEqual(r, [["sombre", "foret", "rgb(12, 18, 15)", "rgb(12, 18, 15)"], "rgb(247, 248, 249)", None, None])

    def test_rubriques(self):
        """Quatre rubriques et les réglages mènent à tout ; les anciennes adresses aussi ; un invité ne voit que ce qui lui est partagé."""
        r = self.f.js("""
          const {situer, rubriquesVues, vuesDe} = await import('/js/noyau/rubriques.js');
          const ou = a => { const {rubrique, page, argument} = situer(a); return [rubrique, page, argument].join(' '); };
          const vues = () => rubriquesVues().flatMap(r => vuesDe(r).map(([v]) => v));
          const mien = [['', 'plan', 'comptes', 'comptes/connexions', 'budget/objectifs', 'budget/bilan', 'operations/Courses/12', 'outils/pret', 'bourse/MC.PA', 'nimporte'].map(ou), document.querySelectorAll('#onglets a').length];
          const {E} = etat; etat.poserMode('reel');
          etat.poserEtat({...E, invite: true, local: false});
          const invite = [vues(), ['plan', 'patrimoine', 'bourse', 'reglages/connexions'].map(ou)];
          etat.poserEtat(E); etat.poserMode('demo');
          return [mien, invite];""")
        self.assertEqual(r[0], [["accueil accueil ", "budget plan ", "patrimoine patrimoine ", "reglages reglages apparence", "budget plan ", "budget budget bilan",
                                 "operations operations Courses/12", "budget outils pret", "patrimoine bourse MC.PA", "accueil accueil "], 4])
        self.assertEqual(r[1], [["accueil", "operations", "flux", "comptes", "budget", "budget/reguliers", "budget/bilan", "reglages/appareils", "reglages/apparence"],
                                ["accueil accueil ", "patrimoine comptes ", "accueil accueil ", "reglages reglages appareils"]])

    def doigt(self, *points):
        """Pose un doigt, le fait glisser, puis le lève."""
        for i, (x, y) in enumerate(points):
            self.f.ordre("Input.dispatchTouchEvent", self.f.session, type="touchMove" if i else "touchStart", touchPoints=[{"x": x, "y": y}])
        self.f.ordre("Input.dispatchTouchEvent", self.f.session, type="touchEnd", touchPoints=[])

    def test_balayage(self):
        """Balayer change de vue ; défiler, partir du bord ou toucher une courbe ne le fait pas."""
        self.f.taille(390, 844, True)
        self.f.ordre("Emulation.setTouchEmulationEnabled", self.f.session, enabled=True)
        self.addCleanup(self.f.ordre, "Emulation.setTouchEmulationEnabled", self.f.session, enabled=False)
        ici = lambda: self.f.js("await pause(120); return location.hash")
        glisser = lambda x0, x1, y0=220, y1=222: self.doigt(*[(x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6) for i in range(7)])
        self.f.js("nav.aller('operations'); await pause(150)")
        glisser(300, 100); self.assertEqual(ici(), "#trier")
        glisser(100, 300); self.assertEqual(ici(), "#operations")
        glisser(100, 300); self.assertEqual(ici(), "#operations")  # il n'y a rien avant la première vue
        glisser(385, 150); self.assertEqual(ici(), "#operations")
        glisser(200, 260, 700, 300); self.assertEqual(ici(), "#operations")
        y = self.f.js("nav.aller('patrimoine'); await pause(200); scrollTo(0, 0); const r = page.querySelector('.figure').getBoundingClientRect(); return r.top + 60")
        glisser(300, 100, y, y); self.assertEqual(ici(), "#patrimoine")

    def test_noter(self):
        """Noter une dépense : ouvrir, taper le montant, choisir un marchand, valider. Puis annuler."""
        r = self.f.js("""
          const bouton = t => [...document.querySelectorAll('#feuille button')].find(b => b.textContent.startsWith(t));
          const combien = () => etat.E.operations.length, avant = combien();
          document.querySelector('#noter').click();
          const f = document.querySelector('#feuille'), somme = f.querySelector('[name=montant]');
          const focus = document.activeElement === somme;
          somme.value = '12,5'; somme.dispatchEvent(new Event('input'));
          const texte = bouton('Noter').textContent.replace(/\\s/g, ' ');
          f.querySelector('.puces-f button').click();
          const nom = f.querySelector('[name=libelle]').value;
          bouton('Noter').click(); await pause(600);
          const o = etat.E.operations.find(o => o.saisie);
          const apres = [f.open, combien() - avant, o.montant, o.nom === nom, document.querySelector('#message').textContent.startsWith('Noté')];
          document.querySelector('#message button').click(); await pause(600);
          return [focus, texte, apres, combien() - avant];""")
        self.assertEqual(r, [True, "Noter − 12,50 €", [False, 1, -1250, True, True], 0])
        self.assertEqual(self.f.erreurs, [])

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
        for p in ("accueil", "patrimoine", "operations", "budget", "budget/bilan", "budget/reguliers", "plan", "flux"):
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

    def test_ressort(self):
        """Un ressort repris en vol repart de sa position et de sa vitesse, sans saut ; il finit juste, et se tait si l'appareil le demande."""
        essai = """
          const {ressort, SOUPLE, GRAND, elan} = await import('/js/noyau/ressort.js');
          const n = document.body.appendChild(document.createElement('div'));
          const r = ressort(n, x => ({translate: x + 'px 0'})), ici = () => parseFloat(getComputedStyle(n).translate);
          const aller = r.vers(200, SOUPLE), film = n.getAnimations()[0];
          if (film) { film.pause(); film.currentTime = 90; }
          const avant = [r.valeur, r.vitesse, ici()];
          const retour = r.vers(0, GRAND), apres = [r.valeur, r.vitesse, ici()];
          const fini = [await aller, await retour], repos = [r.valeur, n.style.translate, n.getAnimations().length];
          n.remove();
          const f = elan(100, 0, SOUPLE), pente = (f(.0501)[0] - f(.0499)[0]) / .0002;
          return {avant, apres, fini, repos, ecart: Math.abs(pente / f(.05)[1] - 1)};"""
        self.f.calme(False)
        r = self.f.js(essai)
        self.assertTrue(20 < r["avant"][0] < 180); self.assertGreater(r["avant"][1], 100)
        self.assertAlmostEqual(r["avant"][0], r["avant"][2], delta=2)  # la formule et l'écran disent la même chose
        for a, b in zip(r["avant"][:2], r["apres"][:2]):
            self.assertAlmostEqual(b / a, 1, delta=0.1)
        self.assertAlmostEqual(r["apres"][2], r["avant"][2], delta=8)
        self.assertEqual([r["fini"], r["repos"]], [[False, True], [0, "0px", 0]])
        self.assertLess(r["ecart"], 0.001)
        self.f.calme(True)
        self.assertEqual(self.f.js(essai)["repos"], [0, "0px", 0])

    def test_fil_des_jours(self):
        """Le fil part du reste à vivre, finit à l'estimation, et revient à aujourd'hui quand on le lâche. Souris et clavier."""
        r = self.f.js("""
          const fil = page.querySelector('.fil'), grand = page.querySelector('.reste .geant'), {vie, courbe} = etat.E;
          const dit = () => [grand.textContent, fil.getAttribute('aria-valuenow'), page.querySelectorAll('.fil .ici').length];
          const b = fil.getBoundingClientRect(), y = page.querySelector('.phrase').getBoundingClientRect().top;
          const aller = (genre, part) => fil.dispatchEvent(new PointerEvent(genre, {clientX: b.left + b.width * part, clientY: b.top + 40, pointerType: 'mouse', bubbles: true}));
          const touche = key => fil.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true}));
          const repos = dit(); aller('pointermove', .999); const bout = dit(), stable = page.querySelector('.phrase').getBoundingClientRect().top === y;
          aller('pointerleave', .999); const lache = dit();
          touche('ArrowRight'); const un = dit(); touche('End'); const fin = dit(); touche('Escape');
          return {repos, bout, lache, un, fin, apres: dit(), stable, n: vie.jours, jours: fil.children.length,
                  reste: format.euros(vie.reste, 0), dernier: format.euros(courbe.futur.at(-1)[1], 0)};""")
        self.assertEqual(r["jours"], r["n"] + 1)
        self.assertEqual(r["repos"], [r["reste"], "0", 1])
        self.assertEqual(r["bout"], [r["dernier"], str(r["n"]), 1])
        self.assertEqual([r["lache"], r["fin"], r["apres"]], [r["repos"], r["bout"], r["repos"]])
        self.assertEqual(r["un"][1], "1"); self.assertTrue(r["stable"])
        self.assertEqual(self.f.erreurs, [])

    def test_fenetre_au_doigt(self):
        """Tirer un peu la fenêtre la laisse ouverte, tirer franchement la ferme ; rappelée pendant qu'elle se range, elle se rouvre."""
        self.f.taille(390, 844, True); self.f.calme(False)
        self.f.ordre("Emulation.setTouchEmulationEnabled", self.f.session, enabled=True)
        self.addCleanup(self.f.ordre, "Emulation.setTouchEmulationEnabled", self.f.session, enabled=False)
        y = self.f.js("document.querySelector('#noter').click(); await pause(700); return document.querySelector('.poignee').getBoundingClientRect().top + 8")
        etat = "const f = document.querySelector('#feuille'); return [f.open, Math.round(f.getBoundingClientRect().bottom)]"
        self.doigt(*[(195, y + d) for d in (0, 10, 20, 30, 30, 30)])
        self.assertEqual(self.f.js("await pause(700);" + etat), [True, 844])
        self.doigt(*[(195, y + 80 * i) for i in range(7)])
        self.assertEqual(self.f.js("await pause(600);" + etat)[0], False)
        r = self.f.js("""const f = document.querySelector('#feuille'), noter = document.querySelector('#noter');
          noter.click(); await pause(150); f.querySelector('.fermer').click(); await pause(40); const pendant = f.open;
          noter.click(); await pause(800); const rouverte = f.open;
          f.querySelector('.fermer').click(); await pause(600); return [pendant, rouverte, f.open];""")
        self.assertEqual(r, [True, True, False]); self.assertEqual(self.f.erreurs, [])

    def test_selecteur(self):
        """Le repère glisse vers le nouveau choix et tombe juste, même si le bloc est refait. Saisi à la souris, il change le choix."""
        self.f.calme(False)
        r = self.f.js("""
          nav.aller('patrimoine'); await pause(500);
          const g = () => page.querySelector('.choix'), bouton = t => [...g().querySelectorAll('button')].find(b => b.textContent === t);
          const ici = () => { const r = g().querySelector('.glisse').getBoundingClientRect(); return [r.left, r.right]; };
          const la = t => { const r = bouton(t).getBoundingClientRect(); return [r.left, r.right]; };
          const vieux = g(), depart = ici(), juste = la('6 mois'); bouton('Tout').click(); await pause(60);
          const pendant = ici(); await pause(600);
          return {neuf: g() !== vieux, depart, juste, pendant, fin: ici(), but: la('Tout'), un: la('1 mois'), y: bouton('Tout').getBoundingClientRect().top + 15};""")
        self.assertTrue(r["neuf"])
        for a, b in ((r["depart"], r["juste"]), (r["fin"], r["but"])):
            self.assertAlmostEqual(a[0], b[0], delta=1); self.assertAlmostEqual(a[1], b[1], delta=1)
        self.assertTrue(r["depart"][1] < r["pendant"][1] and r["pendant"][0] < r["but"][0])
        x0, x1 = sum(r["but"]) / 2, sum(r["un"]) / 2
        souris = lambda genre, x, tenu: self.f.ordre("Input.dispatchMouseEvent", self.f.session, type=genre, x=x, y=r["y"], button="left", buttons=tenu, clickCount=1)
        souris("mousePressed", x0, 1)
        for i in range(1, 7):
            souris("mouseMoved", x0 + (x1 - x0) * i / 6, 1)
        souris("mouseReleased", x1, 0)
        self.assertEqual(self.f.js("await pause(600); return [etat.vue.duree, page.querySelector('.choix [aria-pressed=true]').textContent]")[1], "1 mois")
        self.assertEqual(self.f.erreurs, [])

    def test_clavier(self):
        """Changer un réglage au clavier garde le focus sur le même bouton, même si son bloc est refait."""
        r = self.f.js("""
          nav.aller('flux'); await pause(250);
          const b = [...page.querySelectorAll('.choix button')].find(x => x.textContent === '6 mois');
          b.focus(); b.click(); await pause(100);
          return [document.activeElement.textContent, document.activeElement.getAttribute('aria-pressed'), page.contains(b)];""")
        self.assertEqual(r, ["6 mois", "true", False])

    def test_mes_donnees(self):
        """Une base vide, puis un premier compte : chaque page s'ouvre, le compte s'ajoute, une dépense notée en change le solde."""
        self.f.js("localStorage.mode = 'reel'")
        self.f.ouvrir()
        self.assertEqual(self.f.js("return [document.querySelector('#noter').hidden, page.querySelector('h1').textContent]"), [True, "Commence par ajouter un compte"])
        for p in PAGES + ("reglages/connexions", "reglages/appareils", "reglages/sauvegarde"):
            with self.subTest(page=p):
                self.assertTrue(self.f.js(f"nav.aller('{p}'); await pause(80); return page.querySelector('h1').textContent"))
        r = self.f.js("""
          nav.aller('reglages/connexions'); await pause(150);
          const f = page.querySelector('details.replie form').elements;
          f.nom.value = 'Espèces'; f.type.value = 'courant'; f.solde.value = '50'; f.nom.form.requestSubmit(); await pause(500);
          document.querySelector('#noter').click();
          const s = document.querySelector('#feuille form').elements;
          s.montant.value = '12,50'; s.libelle.value = 'Café'; s.montant.form.requestSubmit(); await pause(500);
          const [c] = etat.E.comptes, [o] = etat.E.operations;
          nav.aller('patrimoine'); await pause(200);
          const texte = page.textContent.includes('Espèces');
          await api.envoyer('supprimer', {id: c.id}); await nav.charger();
          return [c.solde, o.cat, o.montant, texte, etat.E.comptes.length, etat.E.operations.length];""")
        self.assertEqual(r, [3750, "Restaurants", -1250, True, 0, 0])
        self.assertEqual(self.f.erreurs, [])


if __name__ == "__main__":
    unittest.main(warnings="ignore")
