# Atelier Blender — Metropolis Origins MMO

Générateur de modèles 3D utilisant **Blender 4.x / bpy**.

## Construire les assets
Depuis la racine du dépôt, sur une machine disposant de Blender :

```bash
blender -b --python tools/blender_asset_factory.py -- --output mmo --only all
```

Le script produit **24 personnages** (six races, hommes/femmes/enfants), **90 bâtiments raciaux**, **8 types de végétation / roche**, **10 animaux** et **1 surface d'eau** : **133 exports GLB** au total.

Le répertoire `mmo/blender-staging/` est intentionnellement séparé de `mmo/models/` et `mmo/environment/`. Aucun modèle de production existant n'est écrasé.

## Important : état de réalisation
Il s'agit du **socle de production Blender procédural**, pas d'une gamme de personnages finaux sculptés manuellement. Les textures PBR détaillées, rigs d'animation, variations et intégration des animaux / eau dans le moteur doivent faire l'objet d'itérations dédiées. Ce premier export a pour but de tester les silhouettes, l'échelle et le coût mobile avant remplacement.

### Validation avant publication
1. Ouvrir les GLB de staging dans Blender et inspecter normales, origines, échelles et matériaux.
2. Prévisualiser sur iPhone et Android, en vérifiant le framerate et le budget de triangles.
3. Ajouter un rig compatible avec les animations Idle / Walk / Work / Sleep pour les citoyens.
4. Promouvoir uniquement les assets validés sous leurs chemins de production.
5. Conserver les fichiers antérieurs pour permettre un retour arrière.

La simulation serveur, la base de données, les sauvegardes et les mécaniques des six races ne sont pas modifiées par ce générateur.

## Aperçu des nouveaux modèles dans le jeu

Lorsque le pipeline GitHub Actions termine ses exports et les publie dans `mmo/blender-staging/`, ouvrir la page du MMO avec le paramètre `?blender3d=1` pour tester les nouveaux GLB sans remplacer le jeu normal. Sans ce paramètre, les modèles existants restent actifs. En cas d'absence d'un GLB, le moteur revient à l'asset précédent pour les bâtiments et personnages, ou à sa géométrie native pour les animaux.

La qualité des modèles procéduraux n'est pas assimilable à une collection commerciale sculptée à la main. Le passage en production nécessite une validation visuelle et de performance.
