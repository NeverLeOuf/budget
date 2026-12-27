# Mon Budget

Tes finances sur ton PC : flux d'argent, budget, patrimoine, Bourse, actualités et simulateurs. Python et SQLite, aucune dépendance.

Installer sur CachyOS ou Arch : télécharger `Mon_Budget-x86_64.AppImage` dans la [dernière release](https://github.com/NeverLeOuf/budget/releases/latest), puis la déposer dans la page AppImage de Shelly, le gestionnaire de paquets de CachyOS. L'app est copiée dans `~/.local/share/mon-budget-app/`, qu'il faut supprimer à la main après une désinstallation.

Lancer : « Mon Budget » dans le menu, ou `./lancer`. Tests : `python3 tests.py` (Brave ou Chromium requis).

| Fichier | Rôle |
|---|---|
| `serveur.py` | Serveur local (127.0.0.1:8765), actions |
| `plan.py` | Le plan : prochaine étape, livrets, matelas |
| `analyse.py` | Catégories, flux, reste à vivre, alertes, objectifs |
| `argent.py` | Montants en centimes exacts : lecture, arrondi, parts, conversion |
| `devises.py` | Taux de change de la Banque centrale européenne, au jour de chaque opération |
| `banque.py` | Comptes courants par Enable Banking, import CSV |
| `fenetre.py` | Épargne, PEA et prêts lus dans une fenêtre où tu te connectes |
| `bourse.py` | Cours et comptes d'entreprises (Yahoo Finance, accès non officiel), presse (RSS), analyses |
| `claude_avis.py` | Synthèse d'un titre par Claude Code, sur demande |
| `appareils.py` | Accès depuis l'iPhone et le Mac : Tailscale et codes d'association |
| `partage.py` | Ce que voit une personne invitée : les comptes choisis, en lecture seule |
| `sauvegarde.py` | Copies quotidiennes de la base, sur le PC et dans un second dossier au choix |
| `mon-budget.service` | Lancement en continu, facultatif : `systemctl --user enable --now ~/Projets/budget/mon-budget.service`, ou `~/.local/share/mon-budget-app/mon-budget.service` avec l'AppImage |
| `paquet/` | L'AppImage : `paquet/construire` la fabrique, `AppRun` l'installe et la lance |
| `heberger` | Installe ou met à jour l'app sur ton serveur : `./heberger ubuntu@adresse` ; ajouter `sauver` pour rapporter une copie des données |
| `web/` | Interface |
| `NOUVEAUTES.md` | Versions : celle du haut est publiée en release, avec son AppImage, à chaque fusion (`.github/workflows/release.yml`) |

Données : `~/.local/share/mon-budget/` (`budget.db` : tes comptes ; `marche.db` : cours et presse gardés un temps, supprimable).

Sauvegardes : une copie par jour dans `~/.local/share/mon-budget/sauvegardes/`, et une dans le dossier choisi dans Comptes, puis Sauvegarde (clé USB, autre disque ; évite un dossier synchronisé avec un service en ligne, qui enverrait tes données). Pour en restaurer une, quand l'app est arrêtée : `cp copie.db ~/.local/share/mon-budget/budget.db`. La clé Enable Banking n'y figure pas ; une copie venue du second dossier demande aussi d'associer de nouveau tes appareils.

Ce qui sort du PC : les demandes à tes banques et à Enable Banking, et le nom ou symbole des titres consultés. Si un de tes comptes n'est pas en euros, l'app télécharge aussi le fichier public des taux de la Banque centrale européenne : le fichier entier, le même pour tout le monde, sans rien dire de tes comptes. Tes soldes et opérations ne partent que vers tes propres appareils associés, en HTTPS à travers Tailscale, et vers ton serveur si tu utilises `./heberger` (qui y copie aussi la clé de lecture Enable Banking). Si tu invites quelqu'un (Comptes, puis Appareils et partage), ses appareils reçoivent par le même chemin les soldes et opérations des seuls comptes que tu as cochés, jusqu'à ce que tu retires son accès. Si tu cliques sur « Demander à Claude » dans le tri, les libellés affichés sont envoyés à Claude, sans montant ni date.
À revoir : taux des livrets dans `plan.py` (prochaine révision le 1er février 2027, date `REVISION` à avancer) et prélèvements dans `web/outils.js`.
