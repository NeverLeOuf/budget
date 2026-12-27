# Architecture

Où va la 2.0, et ce qui est déjà en place (✓). Trois règles : zéro dépendance, aucune étape de construction, chaque étape livrable seule.

## Arborescence cible

```
serveur.py               ✓ HTTP et sécurité, puis seulement le routage (les actions iront dans actions/)
fond.py                  ✓ fil de fond : patrimoine du jour, petites écritures
base.py                  ✓ emplacement des données, réglages, ajout sans doublon
stockage/                ✓ SQLite
  connexion.py           ✓   une connexion écrit, d'autres lisent (WAL) ; suivi des lignes touchées
  migrations.py          ✓   étapes numérotées (user_version), copie vérifiée avant
  memoire.py             ✓   ce qui a changé depuis le dernier calcul
moteur/                  ✓ calculs purs, sans réseau ni écriture
  classement.py          ✓   marchand, nom lisible, catégorie
  livre.py               ✓   les opérations, tenues à jour ligne par ligne
  statistiques.py        ✓   mois, année, flux, recherche
  previsions.py          ✓   paiements réguliers, solde à trois mois
  patrimoine.py          ✓   comptes, historique, objectifs
  etat.py                ✓   alertes, conseils, reste à vivre
sources/                 ✓ tout ce qui vient d'Internet
  contrat.py             ✓   ce que doit fournir une banque ou une source de cours, et les sortes d'échec
  releve.py              ✓   contrôle puis enregistre : une lecture douteuse ne remplace jamais un solde
  sante.py               ✓   dernier succès, échecs de suite, alertes
  reseau.py, reserve.py  ✓   rythme des demandes ; derniers cours connus, avec leur date
  banques/               ✓   enable_banking.py, navigateur.py (DevTools) et un fichier par site, releve_csv.py
  marches/               ✓   yahoo.py, presse.py, bce.py
web/
  index.html, sw.js      ✓ liste des modules à charger d'avance ; copie gardée hors connexion
  js/                    ✓ modules ES natifs, servis tels quels
    app.js               ✓   démarrage, raccourcis, table des pages
    noyau/               ✓   etat.js, rendu.js (mise à jour ciblée), animation.js, ressort.js, api.js, navigation.js, format.js
    composants/          ✓   courbes, barres, listes de comptes, fenêtres, messages
    pages/               ✓   un fichier par page
    noyau/rubriques.js   ✓   les rubriques et leurs vues : menu, onglets, balayage et recherche en découlent
  css/                   ✓ jetons.css (les seules valeurs permises, et les préréglages), base, composants, pages, ecrans
  theme.js               ✓ pose le thème choisi avant le premier affichage
tests*.py                ✓ un fichier par partie, dont l'interface dans un vrai navigateur (tests_interface.py)
```

## Comment une modification se propage

1. Une action écrit dans `with db.ecriture()` : tout est enregistré, ou rien.
2. Des déclencheurs temporaires notent les lignes touchées. Rien n'est ajouté à la base elle-même.
3. À la lecture suivante, `moteur.vue` fige une image de la base et ne relit que ces lignes.
4. `Livre` refait l'opération, ses liens (virement interne, remboursement), son `Mois` et son `Groupe` (compte, marchand, sens). Les autres objets sont repris tels quels, avec leurs totaux.
5. Les pages additionnent des totaux de mois. Rien de publié n'est modifié ensuite : pas de verrou pendant l'affichage.

Si un autre programme écrit dans la base, `PRAGMA data_version` le révèle et tout est relu.

## Comment une page se met à jour

1. Une page est une liste de blocs : `bloc(cle, rendre)`. Pendant qu'un bloc se dessine, `noyau/rendu.js` note ce qu'il lit : une partie de l'état `E`, un choix d'écran `vue`, une lecture gardée.
2. Au changement suivant, seuls les blocs qui ont lu une valeur changée sont refaits. Les autres gardent leurs éléments, leur défilement et leur saisie en cours.
3. Un montant (`montant`), une jauge (`jauge`) ou une courbe (`figure`) part de sa valeur affichée et glisse vers la nouvelle. Rien ne bouge si le système demande moins d'animations, ni en mode discret.

Deux règles en découlent. Lire `E` et `vue` dans le bloc, jamais avant : une valeur lue dehors ne le ferait pas refaire. Déclarer un nouveau module dans `index.html` et `sw.js` ; un test le vérifie.

## Comment ça bouge

- **Ce qui suit le doigt** passe par `noyau/ressort.js` : `poser(x)` pendant le geste, `vers(cible)` au lâcher. Un ressort repris en vol repart de sa position et de sa vitesse. Le mouvement est calculé d'avance et joué par le navigateur ; le style final est posé tout de suite, donc une animation coupée laisse l'élément à sa place.
- **Le reste** prend ses durées dans `jetons.css` : `--vif` pour un appui, `--entree` pour une apparition, `--grand` pour un grand élément.
- On anime `translate`, `scale`, `opacity` ou `transform`. Une exception : le repère d'un sélecteur (`composants/glisse.js`), dont chaque bord a son ressort ; il est isolé du reste de la page.
- Ce qui sert de repère reste immobile : les onglets quand la vue change, les mots quand le repère glisse, le fil quand le chiffre change.

## Une opération notée à la main

Elle porte sa date de saisie dans `operations.saisie`. Quand la banque envoie la même (même compte, même montant, de deux jours avant à dix jours après la date notée), `base.ajouter_operations` complète la ligne au lieu d'en ajouter une : date et libellé de la banque, catégorie et note de l'utilisateur. Un compte tenu à la main voit son solde suivre ; celui d'une banque garde le solde de la banque.

## Couleurs

Trois familles qui ne se mélangent pas : l'accent (choisi, cliquable), le sens (`--gain`, `--perte`, `--alerte`) et les catégories (`--cat-1` à `--cat-4`, `--cat-autre`). Un préréglage change l'accent et les surfaces, jamais le sens ni les catégories. Les tests refusent un contraste sous 4,5 pour un texte et sous 3 pour un graphique, dans chaque préréglage, en clair et en sombre.

## Brancher une source

Une source ne touche jamais à la base : elle rend ce qu'elle a lu, ou lève une erreur du contrat. Le genre de l'erreur décide de la suite : une fenêtre fermée ou une limite de demandes ne compte pas comme une panne, un site qui a changé de forme est signalé tout de suite, un réseau muet après une journée.

- **Un agrégateur (Powens, Bridge)** : écrire une classe `Agregateur` (six méthodes), l'ajouter à `AGREGATEURS`, et changer `PAR_DEFAUT` pour les nouvelles connexions. Chaque accès garde le nom du service qui l'a ouvert : les banques déjà connectées continuent avec le leur. À écrire à ce moment-là, car cela dépend des identifiants du service choisi : reconnaître un compte déjà connu quand sa banque passe d'un service à l'autre, sinon il apparaîtrait deux fois.
- **Une banque lue dans son site** : un `SiteBancaire` avec son script, ajouté à `SITES`, et son bouton dans `web/js/pages/reglages/banques.js`.
- **Des cours de secours** : une classe `Marche` ajoutée à `Cours(Yahoo(), …)`. Elle sert dès que la précédente échoue.

## Vers plusieurs utilisateurs

Rien ici ne suppose un seul utilisateur au-dessous de `serveur.py` : une `Base` par personne suffit, avec sa mémoire et ses migrations. C'est aussi l'isolement le plus sûr entre clients. Ce qui dépendra du service : comptes et connexion, hébergement, chiffrement des bases, et un agrégateur agréé. Un adaptateur suffit pour brancher celui-ci, pas pour obtenir les autorisations.
