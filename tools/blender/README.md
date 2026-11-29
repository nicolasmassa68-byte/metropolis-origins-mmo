# Collection 3D Blender — Metropolis Origins MMO

Ce dossier contient le générateur Blender de la **première collection procédurale** (6 races × 15 types = 90 GLB).

## Génération

Installe Blender 4.x, puis depuis la racine du dépôt :

```bash
blender -b --python tools/blender/generate_buildings.py -- --output generated/buildings
```

Sous Windows PowerShell, si la commande `blender` est introuvable :

```powershell
& "C:\Program Files\Blender Foundation\Blender 4.5\blender.exe" -b --python tools/blender/generate_buildings.py -- --output generated/buildings
```

Adapter le chemin en fonction de la version installée.

Les fichiers produits suivent le nom `race_kind.glb`, par exemple `dwarf_hut.glb` ou `fairy_sawmill.glb`. `manifest.json` récapitule chaque export, ses dimensions et sa taille.

Les dimensions de base reproduisent celles déclarées dans `server/index.js` au moment de la création du générateur. Le générateur ne modifie ni PostgreSQL, ni l'interface, ni la version actuellement déployée.

## Races

human (humains), dwarf (nains), elf (elfes), dragon (draconiens), orc (orcs), fairy (fées).

## Types

chief, hut, store, work, guard, pen, fire, port, palisade, farm, gather, sawmill, rabbit_trap, reservoir, quarry.

## Contrôle qualité avant intégration

1. Ouvrir quelques GLB dans Blender et vérifier les matériaux / silhouettes, en priorité `dwarf_hut.glb`, `fairy_hut.glb`, `dragon_chief.glb`.
2. Contrôler l'orientation, l'échelle, le pivot, la présence de portes et la lisibilité à taille mobile.
3. Mesurer les triangles et la mémoire GPU ; ce premier prototype utilise plusieurs objets individuels par bâtiment, **pas encore un pipeline LOD optimisé**.
4. Valider visuellement les 90 modèles, puis seulement remplacer les ressources utilisées par le jeu.
5. Pour garder les sauvegardes, conserver les clés `race` et `kind` existantes et ne toucher à aucune table SQL.

**État :** générateur source version 1 enregistré dans GitHub. Les 90 GLB ne sont pas fournis dans le dépôt tant que le script n'a pas été exécuté dans Blender et les modèles vérifiés. Les matériaux sont des matériaux PBR colorés (pas de textures UV dessinées à la main). Il s'agit d'une base à affiner artistiquement, pas encore d'une collection finale de qualité AAA.
