// V61 — extensions additives à l'Atelier. Les IDs de recherche sont immuables.
export const EXTENDED_TECHS=Object.freeze([
  {
    "id": "food_preservation",
    "category": "Survie",
    "tier": 2,
    "icon": "🥬",
    "name": "Conservation des aliments",
    "minutes": 7,
    "cost": {
      "knowledge": 28,
      "wood": 5,
      "food": 6
    },
    "requires": [
      "basketry"
    ],
    "description": "Découverte avancée : conservation des aliments.",
    "effect": "+35 nourriture stockable"
  },
  {
    "id": "wells",
    "category": "Hydraulique",
    "tier": 2,
    "icon": "🪣",
    "name": "Captage des sources",
    "minutes": 7,
    "cost": {
      "knowledge": 32,
      "wood": 6,
      "stone": 10
    },
    "requires": [
      "pottery"
    ],
    "description": "Découverte avancée : captage des sources.",
    "effect": "+60 eau stockable et +2 eau/jour par porteur"
  },
  {
    "id": "seed_selection",
    "category": "Agriculture",
    "tier": 2,
    "icon": "🌱",
    "name": "Sélection des semences",
    "minutes": 7,
    "cost": {
      "knowledge": 32,
      "food": 10
    },
    "requires": [
      "basketry"
    ],
    "description": "Découverte avancée : sélection des semences.",
    "effect": "+2 nourriture par récolte"
  },
  {
    "id": "stone_warehouses",
    "category": "Outils",
    "tier": 3,
    "icon": "🏚️",
    "name": "Entrepôts renforcés",
    "minutes": 9,
    "cost": {
      "knowledge": 48,
      "wood": 12,
      "stone": 18
    },
    "requires": [
      "masonry",
      "food_preservation"
    ],
    "description": "Découverte avancée : entrepôts renforcés.",
    "effect": "+40 bois et +35 pierre stockables"
  },
  {
    "id": "weaving",
    "category": "Survie",
    "tier": 3,
    "icon": "🧵",
    "name": "Tissage",
    "minutes": 9,
    "cost": {
      "knowledge": 46,
      "wood": 12,
      "food": 8
    },
    "requires": [
      "basketry",
      "carpentry"
    ],
    "description": "Découverte avancée : tissage.",
    "effect": "+1 énergie par habitant et par jour"
  },
  {
    "id": "herd_selection",
    "category": "Élevage",
    "tier": 3,
    "icon": "🐑",
    "name": "Sélection des troupeaux",
    "minutes": 9,
    "cost": {
      "knowledge": 48,
      "food": 12
    },
    "requires": [
      "animal_care"
    ],
    "description": "Découverte avancée : sélection des troupeaux.",
    "effect": "+1 lait par vache en lactation et par jour"
  },
  {
    "id": "fishing_nets",
    "category": "Survie",
    "tier": 3,
    "icon": "🎣",
    "name": "Filets de pêche",
    "minutes": 9,
    "cost": {
      "knowledge": 52,
      "wood": 16,
      "food": 5
    },
    "requires": [
      "carpentry",
      "basketry"
    ],
    "description": "Découverte avancée : filets de pêche.",
    "effect": "+2 nourriture par jour et par pêcheur"
  },
  {
    "id": "field_terraces",
    "category": "Agriculture",
    "tier": 3,
    "icon": "🌿",
    "name": "Terrasses agricoles",
    "minutes": 9,
    "cost": {
      "knowledge": 56,
      "wood": 12,
      "stone": 20
    },
    "requires": [
      "irrigation",
      "seed_selection"
    ],
    "description": "Découverte avancée : terrasses agricoles.",
    "effect": "+3 nourriture par récolte"
  },
  {
    "id": "observations",
    "category": "Savoir",
    "tier": 3,
    "icon": "🔭",
    "name": "Observations du ciel",
    "minutes": 9,
    "cost": {
      "knowledge": 54,
      "wood": 8,
      "stone": 8
    },
    "requires": [
      "writing"
    ],
    "description": "Découverte avancée : observations du ciel.",
    "effect": "+1 savoir par jour et par savant"
  },
  {
    "id": "water_filters",
    "category": "Hydraulique",
    "tier": 3,
    "icon": "💦",
    "name": "Filtration de l’eau",
    "minutes": 9,
    "cost": {
      "knowledge": 60,
      "wood": 10,
      "stone": 14
    },
    "requires": [
      "wells",
      "herbalism"
    ],
    "description": "Découverte avancée : filtration de l’eau.",
    "effect": "+1 santé par habitant et par jour"
  },
  {
    "id": "timber_frames",
    "category": "Outils",
    "tier": 4,
    "icon": "🪵",
    "name": "Charpentes avancées",
    "minutes": 11,
    "cost": {
      "knowledge": 75,
      "wood": 24,
      "stone": 12
    },
    "requires": [
      "carpentry",
      "advanced_tools"
    ],
    "description": "Découverte avancée : charpentes avancées.",
    "effect": "+2 bois par jour et par scierie"
  },
  {
    "id": "grain_silos",
    "category": "Agriculture",
    "tier": 4,
    "icon": "🌽",
    "name": "Silos à grains",
    "minutes": 11,
    "cost": {
      "knowledge": 78,
      "wood": 20,
      "stone": 15,
      "food": 15
    },
    "requires": [
      "food_preservation",
      "rotation"
    ],
    "description": "Découverte avancée : silos à grains.",
    "effect": "+70 nourriture stockable"
  },
  {
    "id": "stone_cutting",
    "category": "Outils",
    "tier": 4,
    "icon": "⛏️",
    "name": "Taille de pierre de précision",
    "minutes": 11,
    "cost": {
      "knowledge": 85,
      "wood": 12,
      "stone": 28
    },
    "requires": [
      "advanced_tools",
      "stone_warehouses"
    ],
    "description": "Découverte avancée : taille de pierre de précision.",
    "effect": "+2 pierre par jour et par tailleur"
  },
  {
    "id": "water_distribution",
    "category": "Hydraulique",
    "tier": 4,
    "icon": "🏞️",
    "name": "Distribution de l’eau",
    "minutes": 11,
    "cost": {
      "knowledge": 82,
      "wood": 18,
      "stone": 24
    },
    "requires": [
      "aqueducts",
      "water_filters"
    ],
    "description": "Découverte avancée : distribution de l’eau.",
    "effect": "+150 eau stockable et +3 eau/jour par porteur"
  },
  {
    "id": "herbal_remedies",
    "category": "Santé",
    "tier": 4,
    "icon": "🧪",
    "name": "Remèdes composés",
    "minutes": 11,
    "cost": {
      "knowledge": 84,
      "stone": 8,
      "food": 20
    },
    "requires": [
      "healing",
      "water_filters"
    ],
    "description": "Découverte avancée : remèdes composés.",
    "effect": "+2 santé par habitant et par jour"
  },
  {
    "id": "scribal_schools",
    "category": "Savoir",
    "tier": 4,
    "icon": "📖",
    "name": "Écoles de scribes",
    "minutes": 11,
    "cost": {
      "knowledge": 88,
      "wood": 20,
      "stone": 10
    },
    "requires": [
      "archives",
      "observations"
    ],
    "description": "Découverte avancée : écoles de scribes.",
    "effect": "+2 savoir par jour et par savant"
  },
  {
    "id": "pasture_management",
    "category": "Élevage",
    "tier": 4,
    "icon": "🐎",
    "name": "Gestion des pâturages",
    "minutes": 11,
    "cost": {
      "knowledge": 72,
      "wood": 16,
      "food": 20
    },
    "requires": [
      "herd_selection",
      "field_terraces"
    ],
    "description": "Découverte avancée : gestion des pâturages.",
    "effect": "+1 lait par vache en lactation et par jour"
  },
  {
    "id": "trade_routes",
    "category": "Commerce",
    "tier": 4,
    "icon": "🛤️",
    "name": "Itinéraires commerciaux",
    "minutes": 11,
    "cost": {
      "knowledge": 92,
      "wood": 24,
      "stone": 14
    },
    "requires": [
      "writing",
      "stone_warehouses"
    ],
    "description": "Découverte avancée : itinéraires commerciaux.",
    "effect": "+30 bois, pierre et nourriture stockables"
  },
  {
    "id": "knowledge_centers",
    "category": "Savoir",
    "tier": 5,
    "icon": "🏛️",
    "name": "Centres du savoir",
    "minutes": 13,
    "cost": {
      "knowledge": 115,
      "wood": 30,
      "stone": 28
    },
    "requires": [
      "scribal_schools",
      "advanced_tools"
    ],
    "description": "Découverte avancée : centres du savoir.",
    "effect": "+3 savoir par savant et +50 savoir stockable"
  },
  {
    "id": "intensive_farming",
    "category": "Agriculture",
    "tier": 5,
    "icon": "🌾",
    "name": "Agriculture organisée",
    "minutes": 13,
    "cost": {
      "knowledge": 120,
      "wood": 20,
      "stone": 18,
      "food": 28
    },
    "requires": [
      "grain_silos",
      "field_terraces"
    ],
    "description": "Découverte avancée : agriculture organisée.",
    "effect": "+5 nourriture par récolte, +1 par collecte et par jour"
  },
  {
    "id": "water_engineering",
    "category": "Hydraulique",
    "tier": 5,
    "icon": "⚙️",
    "name": "Ingénierie hydraulique",
    "minutes": 13,
    "cost": {
      "knowledge": 125,
      "wood": 28,
      "stone": 32
    },
    "requires": [
      "water_distribution",
      "advanced_tools"
    ],
    "description": "Découverte avancée : ingénierie hydraulique.",
    "effect": "+200 eau stockable et +5 eau/jour par porteur"
  },
  {
    "id": "master_craftsmen",
    "category": "Outils",
    "tier": 5,
    "icon": "🔨",
    "name": "Maîtres artisans",
    "minutes": 13,
    "cost": {
      "knowledge": 125,
      "wood": 32,
      "stone": 30
    },
    "requires": [
      "timber_frames",
      "stone_cutting"
    ],
    "description": "Découverte avancée : maîtres artisans.",
    "effect": "+2 bois par bûcheron et +2 pierre par tailleur"
  },
  {
    "id": "public_health",
    "category": "Santé",
    "tier": 5,
    "icon": "💚",
    "name": "Hygiène collective",
    "minutes": 13,
    "cost": {
      "knowledge": 118,
      "stone": 20,
      "food": 25
    },
    "requires": [
      "herbal_remedies",
      "grain_silos"
    ],
    "description": "Découverte avancée : hygiène collective.",
    "effect": "+2 santé et +1 énergie par habitant et par jour"
  },
  {
    "id": "organized_livestock",
    "category": "Élevage",
    "tier": 5,
    "icon": "🐄",
    "name": "Élevage organisé",
    "minutes": 13,
    "cost": {
      "knowledge": 122,
      "wood": 24,
      "food": 30
    },
    "requires": [
      "pasture_management",
      "herbal_remedies"
    ],
    "description": "Découverte avancée : élevage organisé.",
    "effect": "+2 lait par vache en lactation et par jour"
  },
  {
    "id": "maritime_fishing",
    "category": "Survie",
    "tier": 5,
    "icon": "⚓",
    "name": "Pêche organisée",
    "minutes": 13,
    "cost": {
      "knowledge": 120,
      "wood": 28,
      "food": 22
    },
    "requires": [
      "fishing_nets",
      "trade_routes"
    ],
    "description": "Découverte avancée : pêche organisée.",
    "effect": "+3 nourriture par jour et par pêcheur"
  },
  {
    "id": "trade_hubs",
    "category": "Commerce",
    "tier": 5,
    "icon": "🏪",
    "name": "Comptoirs d’échanges",
    "minutes": 13,
    "cost": {
      "knowledge": 128,
      "wood": 32,
      "stone": 24,
      "food": 20
    },
    "requires": [
      "trade_routes",
      "grain_silos"
    ],
    "description": "Découverte avancée : comptoirs d’échanges.",
    "effect": "+80 bois, pierre, nourriture et +50 savoir stockables"
  },
  {
    "id": "field_notebooks",
    "category": "Savoir",
    "tier": 2,
    "icon": "📝",
    "name": "Carnets de terrain",
    "minutes": 5,
    "cost": {
      "knowledge": 18,
      "wood": 8,
      "stone": 4
    },
    "requires": [
      "basketry"
    ],
    "description": "Développer les techniques de carnets de terrain dans la tribu.",
    "effect": "+40 savoir stockable et +1 savoir/jour par savant"
  },
  {
    "id": "water_jars",
    "category": "Hydraulique",
    "tier": 2,
    "icon": "🏺",
    "name": "Jarres de réserve",
    "minutes": 5,
    "cost": {
      "knowledge": 20,
      "wood": 8,
      "stone": 4
    },
    "requires": [
      "pottery"
    ],
    "description": "Développer les techniques de jarres de réserve dans la tribu.",
    "effect": "+40 eau stockable"
  },
  {
    "id": "wood_yards",
    "category": "Outils",
    "tier": 2,
    "icon": "🪵",
    "name": "Aires de séchage",
    "minutes": 5,
    "cost": {
      "knowledge": 22,
      "wood": 8,
      "stone": 4
    },
    "requires": [
      "stone_tools"
    ],
    "description": "Développer les techniques de aires de séchage dans la tribu.",
    "effect": "+30 bois stockable"
  },
  {
    "id": "stone_yards",
    "category": "Outils",
    "tier": 2,
    "icon": "🪨",
    "name": "Dépôts de pierre",
    "minutes": 5,
    "cost": {
      "knowledge": 22,
      "wood": 8,
      "stone": 4
    },
    "requires": [
      "stone_tools"
    ],
    "description": "Développer les techniques de dépôts de pierre dans la tribu.",
    "effect": "+25 pierre stockable"
  },
  {
    "id": "smokehouses",
    "category": "Survie",
    "tier": 3,
    "icon": "🔥",
    "name": "Fumage et séchage",
    "minutes": 9,
    "cost": {
      "knowledge": 38,
      "wood": 12,
      "stone": 9
    },
    "requires": [
      "food_preservation"
    ],
    "description": "Développer les techniques de fumage et séchage dans la tribu.",
    "effect": "+40 nourriture stockable"
  },
  {
    "id": "field_methods",
    "category": "Savoir",
    "tier": 3,
    "icon": "🔬",
    "name": "Méthodes expérimentales",
    "minutes": 9,
    "cost": {
      "knowledge": 45,
      "wood": 12,
      "stone": 9
    },
    "requires": [
      "field_notebooks"
    ],
    "description": "Développer les techniques de méthodes expérimentales dans la tribu.",
    "effect": "+1 savoir par mission scientifique"
  },
  {
    "id": "rest_shelters",
    "category": "Santé",
    "tier": 3,
    "icon": "🛖",
    "name": "Abris de repos",
    "minutes": 8,
    "cost": {
      "knowledge": 38,
      "wood": 12,
      "stone": 9
    },
    "requires": [
      "carpentry",
      "herbalism"
    ],
    "description": "Développer les techniques de abris de repos dans la tribu.",
    "effect": "+1 énergie par habitant et par jour"
  },
  {
    "id": "orchard_tools",
    "category": "Agriculture",
    "tier": 3,
    "icon": "🌱",
    "name": "Outils de culture",
    "minutes": 8,
    "cost": {
      "knowledge": 42,
      "wood": 12,
      "stone": 9
    },
    "requires": [
      "seed_selection"
    ],
    "description": "Développer les techniques de outils de culture dans la tribu.",
    "effect": "+2 nourriture par récolte de champ"
  },
  {
    "id": "forest_management",
    "category": "Outils",
    "tier": 3,
    "icon": "🌲",
    "name": "Gestion forestière",
    "minutes": 9,
    "cost": {
      "knowledge": 45,
      "wood": 12,
      "stone": 9
    },
    "requires": [
      "carpentry"
    ],
    "description": "Développer les techniques de gestion forestière dans la tribu.",
    "effect": "+1 bois/jour par bûcheron"
  },
  {
    "id": "survey_methods",
    "category": "Savoir",
    "tier": 4,
    "icon": "🧭",
    "name": "Cartographie scientifique",
    "minutes": 12,
    "cost": {
      "knowledge": 75,
      "wood": 16,
      "stone": 12
    },
    "requires": [
      "field_methods",
      "observations"
    ],
    "description": "Développer les techniques de cartographie scientifique dans la tribu.",
    "effect": "+2 savoir supplémentaires par mission scientifique"
  },
  {
    "id": "deep_reserves",
    "category": "Hydraulique",
    "tier": 4,
    "icon": "💧",
    "name": "Réserves profondes",
    "minutes": 12,
    "cost": {
      "knowledge": 78,
      "wood": 16,
      "stone": 12
    },
    "requires": [
      "water_jars",
      "wells"
    ],
    "description": "Développer les techniques de réserves profondes dans la tribu.",
    "effect": "+100 eau stockable"
  },
  {
    "id": "great_library",
    "category": "Savoir",
    "tier": 5,
    "icon": "🏛️",
    "name": "Grande bibliothèque",
    "minutes": 16,
    "cost": {
      "knowledge": 135,
      "wood": 20,
      "stone": 15
    },
    "requires": [
      "scribal_schools",
      "survey_methods"
    ],
    "description": "Développer les techniques de grande bibliothèque dans la tribu.",
    "effect": "+100 savoir stockable et +2 savoir/jour par savant"
  }
]);
