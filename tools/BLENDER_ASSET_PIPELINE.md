# Atelier Blender — Metropolis Origins MMO

Générateur de modèles 3D utilisant **Blender 4.x / bpy**.

## Construire les assets
Depuis la racine du dépôt, sur une machine disposant de Blender :

```bash
blender -b --python tools/blender_asset_factory.py -- --output mmo --only all
```

Le script produit **24 personnages** (six races, hommes/femmes/enfants), **72 bâtiments raciaux**, **8 types de végétation / roche**, **10 animaux** et **1 surface d'eau** : **115 exports GLB** au total.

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
