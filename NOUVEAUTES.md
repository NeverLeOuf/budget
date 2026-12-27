# Nouveautés

La section du haut est publiée en release à chaque fusion dans `main`, si sa version ne l'est pas encore.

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
