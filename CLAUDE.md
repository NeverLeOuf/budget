# Mon Budget

Finances personnelles en local : Python (bibliothèque standard) et SQLite, interface web sans dépendance. Le `README.md` décrit le rôle de chaque fichier. Répondre en français.

## Règles
- Aucune donnée réelle dans ce dépôt : ni solde, ni relevé, ni clé, ni base. Les vraies données sont hors du dépôt, dans `~/.local/share/mon-budget/`. Pour essayer, utiliser les données fictives de `demo.py`.
- Garder zéro dépendance.
- Le README liste ce qui sort du PC : le tenir exact, et ne rien ajouter à cette liste sans accord.
- L'app ne connaît jamais les mots de passe bancaires.
- Taux des livrets dans `plan.py` à revoir le 1er février 2027 (`REVISION`), prélèvements dans `web/js/pages/outils/simulateurs.js`.

- Schéma de la base : ajouter une étape à la fin de `stockage/migrations.py`, ne jamais modifier une étape publiée.
- Écrire dans `with db.ecriture()`, lire dans `with db.lecture()`. Une requête GET n'écrit pas : passer par `fond.plus_tard`.
- Une source (`sources/`) n'écrit jamais dans la base et lève une erreur de `sources/contrat.py`. Un solde lu passe par `sources/releve.py`, qui le contrôle.
- Interface : lire `E` et `vue` à l'intérieur d'un `bloc`, jamais avant. Un nouveau module ou une feuille de style se déclare dans `web/index.html` et `web/sw.js` (et changer le nom du cache).
- Style : tailles, rayons, espacements et couleurs viennent de `web/css/jetons.css`. Gain, perte et alerte ne servent jamais à distinguer des catégories.
- Ce que rend `moteur` est partagé entre les pages : ne jamais le modifier.

## Commandes
- `python3 tests.py` (demande Brave ou Chromium)
- `./lancer` ouvre l'app sur le PC. Ne pas lancer `./heberger` : il déploie sur un vrai serveur.
