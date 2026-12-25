# Nouveautés

La section du haut est publiée en release à chaque fusion dans `main`, si sa version ne l'est pas encore.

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
