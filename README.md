# Mon Budget

Tes finances sur ton PC : flux d'argent, budget, patrimoine, Bourse, actualités et simulateurs. Python et SQLite, aucune dépendance.

Installer sur CachyOS ou Arch : télécharger `Mon_Budget-x86_64.AppImage` dans la [dernière release](https://github.com/NeverLeOuf/budget/releases/latest), puis la déposer dans la page AppImage de Shelly, le gestionnaire de paquets de CachyOS. L'app est copiée dans `~/.local/share/mon-budget-app/`, qu'il faut supprimer à la main après une désinstallation.

Sur iPhone : Safari, Partager, « Sur l'écran d'accueil ». Un second raccourci vers l'adresse de l'app suivie de `#noter` ouvre directement la saisie d'une opération.

Lancer : « Mon Budget » dans le menu, ou `./lancer`. Tests : `python3 tests.py` (Brave ou Chromium requis).

| Fichier | Rôle |
|---|---|
| `serveur.py` | Serveur local (127.0.0.1:8765), actions |
| `plan.py` | Le plan : prochaine étape, livrets, matelas |
| `moteur/` | Les calculs : catégories, statistiques, prévisions, patrimoine, alertes. Ne recalcule que ce qui a changé |
| `stockage/` | La base SQLite : connexions, migrations numérotées, suivi des changements |
| `base.py` | Emplacement des données, réglages, ajout d'opérations sans doublon |
| `fond.py` | Fil de fond : patrimoine du jour et petites écritures. Afficher une page n'écrit jamais |
| `argent.py` | Montants en centimes exacts : lecture, arrondi, parts, conversion |
| `sources/` | Tout ce qui vient d'Internet, un adaptateur par source : `banques/` (Enable Banking, BoursoBank, Fortuneo, SG, fichier CSV), `marches/` (Yahoo Finance, presse, taux de la BCE). Contrôle chaque lecture avant de l'enregistrer et suit l'état de chaque source |
| `devises.py` | Conversion en euros, au taux du jour de chaque opération |
| `bourse.py` | Analyses des titres et valeur du portefeuille |
| `claude_avis.py` | Synthèse d'un titre par Claude Code, sur demande |
| `appareils.py` | Accès depuis l'iPhone et le Mac : Tailscale et codes d'association |
| `partage.py` | Ce que voit une personne invitée : les comptes choisis, en lecture seule |
| `sauvegarde.py` | Copies quotidiennes de la base, sur le PC et dans un second dossier au choix |
| `mon-budget.service` | Lancement en continu, facultatif : `systemctl --user enable --now ~/Projets/budget/mon-budget.service`, ou `~/.local/share/mon-budget-app/mon-budget.service` avec l'AppImage |
| `paquet/` | L'AppImage : `paquet/construire` la fabrique, `AppRun` l'installe et la lance |
| `heberger` | Installe ou met à jour l'app sur ton serveur : `./heberger ubuntu@adresse` ; ajouter `sauver` pour rapporter une copie des données |
| `web/` | Interface, en modules JavaScript natifs : `js/noyau/` (état, lectures, navigation, mise à jour ciblée, transitions), `js/composants/` (courbes, listes, fenêtres), `js/pages/` (une page par fichier), `css/` (toutes les tailles et couleurs viennent de `jetons.css`), `theme.js` (thème posé avant l'affichage) |
| `ARCHITECTURE.md` | Comment tout s'assemble, et ce que vise la 2.0 |
| `NOUVEAUTES.md` | Versions : celle du haut est publiée en release, avec son AppImage, à chaque fusion, si tous les tests passent (`.github/workflows/`) |

Données : `~/.local/share/mon-budget/` (`budget.db` : tes comptes, avec `budget.db-wal` et `budget.db-shm` à côté tant que l'app tourne ; `marche.db` : cours et presse gardés un temps, supprimable).

Sauvegardes : une copie par jour dans `~/.local/share/mon-budget/sauvegardes/`, et une dans le dossier choisi dans Réglages, puis Sauvegarde (clé USB, autre disque ; évite un dossier synchronisé avec un service en ligne, qui enverrait tes données). Avant chaque mise à jour du format de la base, une copie `avant-migration-….db` y est aussi posée.

Pour en restaurer une, app fermée, depuis le dossier de l'app (`~/.local/share/mon-budget-app` avec l'AppImage) : `python3 sauvegarde.py` liste les copies, `python3 sauvegarde.py copie.db` remet celle-ci en place et garde la base d'avant de côté. Ne copie pas le fichier à la main : le journal `budget.db-wal` de l'ancienne base pourrait abîmer la nouvelle. La clé Enable Banking n'y figure pas ; une copie venue du second dossier demande aussi d'associer de nouveau tes appareils.

Ce qui sort du PC : les demandes à tes banques et à Enable Banking. Dans Bourse et Actus : le nom ou symbole des titres consultés, suivis ou détenus, envoyé à Yahoo Finance pour les cours et à Google News pour la presse (Bing News si Google ne répond pas) ; des recherches Google News sur des sujets fixes, comme les livrets ; et la lecture des flux publics de BFM Business, du Monde, du Figaro et de la Banque centrale européenne. Si un de tes comptes n'est pas en euros, l'app télécharge aussi le fichier public des taux de la Banque centrale européenne : le fichier entier, le même pour tout le monde, sans rien dire de tes comptes. Tes soldes et opérations ne partent que vers tes propres appareils associés, en HTTPS à travers Tailscale, et vers ton serveur si tu utilises `./heberger` (qui y copie aussi la clé de lecture Enable Banking). Si tu invites quelqu'un (Réglages, puis Appareils et partage), ses appareils reçoivent par le même chemin les soldes et opérations des seuls comptes que tu as cochés, jusqu'à ce que tu retires son accès. Si tu cliques sur « Demander à Claude » dans le tri, les libellés affichés sont envoyés à Claude, sans montant ni date. Si tu demandes l'avis de Claude sur un titre, il reçoit les données publiques de ce titre (nom, cours, ratios, titres de presse), sans tes positions.
À revoir : taux des livrets dans `plan.py` (prochaine révision le 1er février 2027, date `REVISION` à avancer) et prélèvements dans `web/js/pages/outils/simulateurs.js`.
