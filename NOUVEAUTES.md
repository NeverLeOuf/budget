# Nouveautés

La section du haut est publiée en release à chaque fusion dans `main`, si sa version ne l'est pas encore.

## 1.8.0

L'app prend un visage à elle, et répond au doigt.

### Nouveautés

- **Le fil des jours** : l'accueil s'ouvre sur ton reste à vivre et une mèche par jour jusqu'à ta prochaine rentrée. Glisse dessus : le grand chiffre donne ce qu'il te restera ce jour-là, et le paiement prévu s'affiche. Les cadres vides sont l'argent déjà réservé. L'ancienne courbe est dans « Comment c'est calculé ».
- **Noter** : sur ordinateur, la fenêtre sort du bouton et y retourne. Sur iPhone, elle suit le doigt, se rattrape en plein mouvement et se ferme d'un geste vif.
- **Sélecteurs et onglets** : le repère glisse d'un choix à l'autre. Tu peux aussi le tenir et le faire glisser. La nouvelle vue arrive du côté où elle se trouve.
- **Moins de bruit** : une seule couleur d'accent, icônes neutres, moins de cartes et de pastilles.

### Corrections

- **Jauges** : elles repartaient de zéro à chaque mise à jour. Elles glissent maintenant de l'ancienne valeur à la nouvelle.
- **Patrimoine** : choisir une longue durée faisait passer les réglages à la ligne, sous le doigt.

### Sous le capot

- Une seule échelle : sept espacements, quatre rayons, trois durées. Des tests la vérifient.

## 1.7.0

Quatrième étape vers la 2.0 : une app plus simple, pensée d'abord pour l'iPhone.

### Nouveautés

- **Quatre rubriques au lieu de dix pages** : Accueil, Opérations, Patrimoine et Budget, plus les Réglages. Patrimoine réunit tes comptes, la Bourse et les actus. Budget réunit le mois, les paiements à venir, le plan, les objectifs, le bilan et les outils. Tes anciens favoris marchent encore.
- **Noter une dépense en quelques secondes** : le bouton + (ou la touche N) ouvre le clavier directement sur le montant et propose tes marchands habituels. Quand ta banque envoie la même opération, l'app la reconnaît et n'en garde qu'une.
- **Gestes** : sur iPhone, balaie la page pour passer d'une vue à l'autre, et tire une fenêtre vers le bas pour la fermer.
- **Thème et couleurs** : clair, sombre ou automatique, avec cinq ambiances dans Réglages, Apparence.
- **Mode discret** : un appui sur l'œil cache les montants et floute maintenant les courbes.

### Corrections

- **Contrastes** : le vert et l'orange étaient trop pâles en mode clair. Chaque texte et chaque courbe respecte maintenant les seuils d'accessibilité, dans toutes les ambiances.
- **Couleurs** : le vert, le rouge et l'orange d'alerte ne servent plus à distinguer des catégories.
- **Compte en espèces** : son solde suit les opérations que tu y notes.

## 1.6.0

Troisième étape vers la 2.0 : l'interface. Les pages gardent leur aspect, mais elles bougent mieux.

### Nouveautés

- **Transitions** : quand tu changes de mois, de période ou de filtre, les montants défilent vers leur nouvelle valeur, les jauges glissent et les courbes se déforment au lieu de sauter. Rien ne bouge si ton appareil demande moins d'animations.
- **Mise à jour ciblée** : seule la partie de la page qui change est redessinée. Le reste garde sa place, son défilement et ce que tu es en train d'écrire.
- **Attente plus douce** : pendant une nouvelle lecture, l'ancien contenu reste visible, estompé, au lieu de laisser un vide.

### Sous le capot

- Les huit gros scripts sont devenus une cinquantaine de petits modules, sans outil de construction ni dépendance.
- Des tests ouvrent chaque page dans un vrai navigateur, à la taille d'un ordinateur puis d'un iPhone. Une erreur empêche la publication.

## 1.5.0

Deuxième étape vers la 2.0 : les banques, la Bourse et la presse. Une panne chez l'une d'elles n'abîme plus tes chiffres, et l'app te le dit.

### Nouveautés

- **Lecture vérifiée** : si une banque renvoie une page vide, un montant cent fois trop grand ou un livret tombé à zéro, l'app garde ton dernier solde. Quand c'est peut-être vrai, elle te montre les deux montants et te laisse choisir.
- **État des connexions** : dans Comptes, Banques et import, chaque source indique sa dernière lecture réussie et ce qui ne va pas.
- **Alertes** : l'accueil te prévient quand le site d'une banque a changé, quand un accès est à renouveler ou quand une source ne répond plus depuis une journée.
- **Cours en panne** : si Yahoo Finance ne répond pas, tes titres gardent leurs derniers cours, avec leur date. Ton patrimoine conserve sa dernière valeur complète.

### Corrections

- **Prêt saisi à la main** : la lecture suivante effaçait le montant quand la banque ne le donnait pas.
- **Compte disparu** : un compte que la banque ne montre plus est signalé, et garde son solde.
- **App hébergée injoignable** : les soldes déjà enregistrés sur le PC ne sont plus annoncés comme perdus.
- **Attente** : quand un site ne répond plus, l'app arrête d'insister pendant une minute au lieu de ralentir chaque page.

## 1.4.0

Première étape vers la 2.0 : la base de données et le moteur de calcul. L'interface ne change pas.

### Nouveautés

- **Vitesse** : changer une catégorie ne recalcule plus tout l'historique, seulement le mois et le marchand concernés. Avec 20 000 opérations, la page suit en moins de 15 millièmes de seconde.
- **Lire pendant une synchro** : l'app reste utilisable sur tous tes appareils pendant qu'elle enregistre.
- **Mises à jour sûres** : avant de changer le format de tes données, l'app en garde une copie vérifiée. Si la mise à jour échoue, rien n'est modifié.
- **Restaurer une sauvegarde** : une commande remet une copie en place sans effacer la base actuelle (voir le README).

### Corrections

- **Comptes en devises** : avec beaucoup d'opérations, un compte en dollars pouvait bloquer l'app plusieurs secondes à chaque modification.
- **Modification refusée** : une saisie invalide pouvait être enregistrée à moitié. C'est désormais tout ou rien.
- **Affichage** : ouvrir une page n'écrit plus jamais dans ta base.
- **Publication** : une version n'est publiée que si tous les tests passent.

## 1.3.0

### Nouveautés

- **Patrimoine** : une page pour voir combien tu as, où, ce qui a changé et vers quoi tu vas. La courbe se lit au doigt, à la souris ou aux flèches du clavier. La projection suit le montant que tu mets de côté.
- **Rythme du mois** : tes dépenses jour après jour face à un mois ordinaire, avec le total où le mois finirait. Tes limites disent combien il te reste par jour.
- **Comptes en devises** : un compte en dollars, livres ou francs est converti au taux du jour de chaque opération, publié par la Banque centrale européenne. Le montant d'origine reste affiché.
- **Titres dans le patrimoine** : tu peux compter les titres de la page Bourse, s'ils ne sont dans aucun compte.
- **Interface** : nouvelle barre latérale, graphiques redessinés. La touche M cache les montants, y compris dans les axes et les outils.

### Corrections

- **Montants** : une opération en devise était comptée comme des euros. « 1.250 », « (12,30) » et « 12,30- » étaient mal lus. La part d'un compte joint est arrondie au centime le plus proche : un total peut bouger d'un centime.
- **Vitesse** : avec 20 000 opérations, les pages se calculent environ sept fois plus vite, et presque instantanément tant que rien ne change.
- **Sécurité** : un appareil associé perd son accès après 180 jours sans visite. Les autres sites ouverts dans ton navigateur ne peuvent plus interroger l'app.

Tes données existantes sont gardées et complétées au premier lancement.

## 1.2.0

### Corrections

- **Revenus** : un virement reçu d'une personne dont le nom ressemble à une enseigne (« Paul Dupont ») compte comme une rentrée. S'il rembourse une dépense, ouvre-le pour le relier.
- **Prévisions** : les paiements tous les 3, 6 ou 12 mois sont repérés et placés à leur date. Un paiement annuel se repère après deux ans.
- **Doublons** : une opération dont la banque change la date de quelques jours n'est plus comptée deux fois. Tu peux aussi supprimer une opération en trop.
- **Bourse** : « Cours indisponibles » s'affiche à la place de 0 €.

### Nouveautés

- **Sauvegarde** : une copie de tes données par jour sur le PC. Dans Comptes, puis Sauvegarde, choisis une clé USB ou un autre disque pour te protéger aussi d'une panne.

## 1.1.0

### Nouveautés

- **Installation simple sur CachyOS** : télécharge `Mon_Budget-x86_64.AppImage` ci-dessous, puis dépose-la dans la page AppImage de Shelly. Mon Budget apparaît dans le menu.

Tes données restent dans `~/.local/share/mon-budget/` : une installation existante les retrouve telles quelles. Si le lancement en continu était activé, il passe sur la nouvelle installation.

## 1.0.0

Première version publiée de Mon Budget.

### Nouveautés

- **Partage de comptes** : invite quelqu'un avec un code. Cette personne voit seulement les comptes cochés, sans rien pouvoir modifier.
- **Compte joint** : indique ta part en %, et elle seule compte dans ton budget, ton patrimoine et ton reste à vivre.
- **Remboursements** : relie une rentrée à la dépense qu'elle rembourse.
- **Notes et #étiquettes** sur les opérations, avec leur total en un clic.
- **Alerte** quand un compte ne se synchronise plus depuis plus de 3 jours.

### Mettre à jour

```
cp -r ~/.local/share/mon-budget ~/mon-budget-sauvegarde
cd ~/Projets/budget && git switch main && git pull
./lancer
```

La base existante est complétée à la première ouverture, sans modifier tes données.
