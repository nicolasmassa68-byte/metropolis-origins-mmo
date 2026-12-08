# METROPOLIS ORIGINS MMO

Le jeu utilise la carte isométrique HD en 2D. Les illustrations du catalogue et les portraits sont chargés à partir des ressources 2D de `mmo/art/`. Les sprites de la carte se trouvent dans `mmo/assets/sprites/` et `mmo/art/` selon le peuple.

## Archive de la version V51 · Garçons et filles

Cette version ajoute des modèles 3D séparés pour les garçons et les filles des six peuples, avec conservation du sexe côté PostgreSQL et passage cohérent à l'âge adulte. Elle conserve les comptes, le rôle admin, les familles, les métiers, les bâtiments et les sauvegardes.

## Évolutions

- 12 nouveaux GLB (`*_citizen_child_male.glb` et `*_citizen_child_female.glb`), soit 2 nouveaux enfants × 6 peuples ; quatre animations par fichier : Idle, Walk, Work et Sleep.
- Au total, 24 variantes utilisables : homme, femme, garçon, fille pour chaque peuple. Les 18 anciens GLB restent dans le paquet pour compatibilité.
- Les coiffures, vêtements et accessoires des enfants ont des silhouettes distinctes ; chaque peuple conserve sa palette et ses caractéristiques propres.
- Le serveur choisit aléatoirement garçon ou fille à chaque naissance, enregistre `sex = M/F` en base et le renvoie à tous les appareils.
- À 16 ans (âge de transition de la version actuelle), le personnage adopte automatiquement son modèle adulte correspondant, **sans changer de sexe**.
- Migration **additive** des personnages existants : fondateurs Ada / Noé si non renommés, puis sexe stable à partir de l'identifiant historique pour les autres ; aucune suppression ni remise à zéro.
- Interface des habitants et familles : 👦 Garçon / 👧 Fille / 👨 Homme / 👩 Femme, plus message détaillé à la naissance.
- **Correction du bug V50** : le chargeur cherchait `human_child.glb` alors que les véritables fichiers s'appelaient `human_citizen_child.glb`. Chemin de chargement réparé pour toutes les variantes.
- Cache PWA versionné V51.

## Mise en ligne depuis Windows

Sauvegarde impérativement ta base PostgreSQL avant la première migration. Télécharge le ZIP de mise à jour si la V50 est déjà installée, ou le ZIP complet sinon.

```powershell
Expand-Archive -Path "$env:USERPROFILE\Downloads\MetroPolis_Origins_V51_Mise_a_Jour_Depuis_V50.zip" -DestinationPath "C:\Metropolis\V51" -Force
Copy-Item "C:\Metropolis\V51\*" "C:\Metropolis\metropolis-origins\" -Recurse -Force
cd C:\Metropolis\metropolis-origins
git add -A
git commit -m "V51 enfants garcons et filles"
git push origin main
```

**Important : redéploie ensuite le Web Service Render**, car `server/index.js` a changé. Conserve `DATABASE_URL`, `FRONTEND_ORIGIN`, `ADMIN_EMAIL` et `ADMIN_PASSWORD`, et ne recrée pas PostgreSQL. Vérifie `https://metropolis-origins-mmo.onrender.com/api/health` : `version: 51` doit apparaître. Recharge la page GitHub Pages.

Si tu utilises le ZIP complet, adapte seulement le nom du ZIP et le dossier de destination dans les deux premières lignes.

## Notes de compatibilité et limites

- Les **enfants anciens** n'avaient pas de sexe sauvegardé : la migration leur attribue une valeur stable, sans tenter de reconstituer une information historique inexistante.
- Les animations restent articulées par pivots (pas de squelette skinné avancé). Les modèles sont stylisés.
- Le choix fille / garçon est actuellement aléatoire et fixé par le serveur ; le joueur ne le choisit pas.
- L'économie et les règles de parenté n'ont pas changé ; l'API de naissance continue à accepter les mêmes requêtes.
- Les tests syntaxiques et d'intégrité des GLB passent ; un test complet sur PostgreSQL Render et sur iPhone/Android devra être effectué après déploiement.


## Installation neuve contrôlée (V51 CLEAN)

Cet archivage ajoute une procédure de remise à zéro **uniquement lorsque la variable Render** `METROPOLIS_RESET_ONCE` est configurée.

- Identifiant d'opération prévu : `v51-clean-2026-11-29` (valeur non secrète).
- Avant d'initialiser le schéma V51, le serveur vide les tables de jeu `origins_*` (tribus, comptes, citoyens, bâtiments, etc.).
- `metropolis_reset_journal` enregistre l'opération pour qu'elle ne se répète jamais au prochain démarrage avec la même valeur.
- Le calendrier du monde repart au jour 1 et reste basé sur une date de départ persistée dans `metropolis_world_meta`.
- Les fichiers du jeu et les autres bases Render sont conservés.
- Si l'opération échoue, la transaction est annulée.
- Une fois le serveur V51 opérationnel, il est recommandé de retirer la variable `METROPOLIS_RESET_ONCE` de Render (ou de la laisser inchangée, mais **ne jamais en changer la valeur** sans vouloir un nouveau reset).
- Le compte administrateur initial est créé par les variables privées Render `ADMIN_EMAIL` et `ADMIN_PASSWORD`, si elles sont correctement configurées.

Déploiement : publier ce ZIP en *asset* d'une GitHub Release nommée `game-v51-clean` puis publier la release. Le workflow `Importer une version depuis une Release` doit être installé sur la branche principale.
