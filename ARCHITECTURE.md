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
sources/                 chantier 2 : tout ce qui vient d'Internet
  contrat.py               ce que doit fournir une banque ou une source de cours
  sante.py                 dernier succès, échecs, alerte ; une lecture douteuse ne remplace jamais un solde
  banques/                 enable_banking.py, navigateur.py (BoursoBank, Fortuneo, SG), csv.py
  marches/                 yahoo.py, presse.py, bce.py
web/                     chantiers 3 et 4
  index.html, sw.js
  js/                      modules ES natifs
    app.js                   démarrage et routes
    noyau/                   api.js, etat.js, rendu.js (mise à jour ciblée), format.js
    composants/              montant.js, courbe.js, liste.js, feuille.js
    pages/                   accueil.js, operations.js, budget.js, patrimoine.js, plus.js
  css/                     jetons.css, base.css, composants.css, themes.css
tests/                   chantier 5 : un fichier par dossier, plus l'interface dans un navigateur
```

## Comment une modification se propage

1. Une action écrit dans `with db.ecriture()` : tout est enregistré, ou rien.
2. Des déclencheurs temporaires notent les lignes touchées. Rien n'est ajouté à la base elle-même.
3. À la lecture suivante, `moteur.vue` fige une image de la base et ne relit que ces lignes.
4. `Livre` refait l'opération, ses liens (virement interne, remboursement), son `Mois` et son `Groupe` (compte, marchand, sens). Les autres objets sont repris tels quels, avec leurs totaux.
5. Les pages additionnent des totaux de mois. Rien de publié n'est modifié ensuite : pas de verrou pendant l'affichage.

Si un autre programme écrit dans la base, `PRAGMA data_version` le révèle et tout est relu.

## Vers plusieurs utilisateurs

Rien ici ne suppose un seul utilisateur au-dessous de `serveur.py` : une `Base` par personne suffit, avec sa mémoire et ses migrations. C'est aussi l'isolement le plus sûr entre clients. Ce qui dépendra du service : comptes et connexion, hébergement, chiffrement des bases, et un agrégateur agréé. Un adaptateur suffit pour brancher celui-ci, pas pour obtenir les autorisations.
