// Technologies culturelles : trois branches par peuple, cinq paliers par branche.
// IDs stables, bonus additifs, aucun changement de schéma PostgreSQL.
const PEOPLE = {
 myconid:{"label":"Myconides","icon":"🍄","branches":[["Culture des spores","basketry","food",[["Sélection des spores","cultural",1],["Mycélium fertile","crop",2],["Greniers mycéliens","food",30],["Symbiose nourricière","gatherer",2],["Réseau des spores","cultural",2]]],["Forêt humide","pottery","wood",[["Rosée recueillie","water",30],["Collecteurs de brume","watercarrier",1],["Baumes fongiques","health",1],["Citernes vivantes","water",60],["Filaments hydriques","watercarrier",2]]],["Mémoire du mycélium","writing","stone",[["Racines sensibles","scholar",1],["Archives de spores","knowledge",25],["Repos symbiotique","energy",1],["Conscience des filaments","scholar",2],["Mémoire des âges","knowledge",50]]]]},
  "human": {
    "label": "Humains",
    "icon": "🧑",
    "branches": [
      [
        "Éducation",
        "writing",
        "wood",
        [
          [
            "Transmission orale",
            "scholar",
            1
          ],
          [
            "Écoles villageoises",
            "knowledge",
            25
          ],
          [
            "Mentorat des savants",
            "scholar",
            1
          ],
          [
            "Bibliothèque civique",
            "knowledge",
            50
          ],
          [
            "Académie des maîtres",
            "scholar",
            2
          ]
        ]
      ],
      [
        "Artisanat",
        "carpentry",
        "stone",
        [
          [
            "Ateliers familiaux",
            "cultural",
            1
          ],
          [
            "Mesures normalisées",
            "wood",
            25
          ],
          [
            "Compagnonnage",
            "woodcutter",
            1
          ],
          [
            "Chantiers coordonnés",
            "stone",
            35
          ],
          [
            "Maîtrise des guildes",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Vie communautaire",
        "herbalism",
        "food",
        [
          [
            "Repas communautaires",
            "food",
            20
          ],
          [
            "Maisons de repos",
            "energy",
            1
          ],
          [
            "Jardins collectifs",
            "crop",
            2
          ],
          [
            "Soins de proximité",
            "health",
            1
          ],
          [
            "Greniers municipaux",
            "food",
            60
          ]
        ]
      ]
    ]
  },
  "dwarf": {
    "label": "Nains",
    "icon": "⛏️",
    "branches": [
      [
        "Extraction",
        "masonry",
        "wood",
        [
          [
            "Prospection des filons",
            "cultural",
            1
          ],
          [
            "Taille de précision",
            "stonecutter",
            1
          ],
          [
            "Galeries renforcées",
            "stone",
            35
          ],
          [
            "Outils de roche dure",
            "stonecutter",
            1
          ],
          [
            "Maîtrise des profondeurs",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Forge et ouvrages",
        "advanced_tools",
        "stone",
        [
          [
            "Gabarits de pierre",
            "stone",
            20
          ],
          [
            "Forges de clan",
            "woodcutter",
            1
          ],
          [
            "Alliages expérimentaux",
            "stonecutter",
            1
          ],
          [
            "Dépôts miniers",
            "stone",
            55
          ],
          [
            "Tradition des maîtres forgerons",
            "stonecutter",
            2
          ]
        ]
      ],
      [
        "Vie souterraine",
        "pottery",
        "food",
        [
          [
            "Citernes taillées",
            "water",
            30
          ],
          [
            "Lampes des galeries",
            "energy",
            1
          ],
          [
            "Rations de mine",
            "food",
            35
          ],
          [
            "Remèdes minéraux",
            "health",
            1
          ],
          [
            "Réserves des montagnes",
            "water",
            70
          ]
        ]
      ]
    ]
  },
  "elf": {
    "label": "Elfes",
    "icon": "🌿",
    "branches": [
      [
        "Sylviculture",
        "carpentry",
        "wood",
        [
          [
            "Lecture des essences",
            "cultural",
            1
          ],
          [
            "Coupes sélectives",
            "woodcutter",
            1
          ],
          [
            "Pépinières forestières",
            "wood",
            35
          ],
          [
            "Taille des grands arbres",
            "woodcutter",
            1
          ],
          [
            "Gardien des forêts anciennes",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Médecine naturelle",
        "herbalism",
        "food",
        [
          [
            "Baumes de feuilles",
            "health",
            1
          ],
          [
            "Cueillette attentive",
            "gatherer",
            1
          ],
          [
            "Jardins médicinaux",
            "crop",
            2
          ],
          [
            "Infusions régénérantes",
            "energy",
            1
          ],
          [
            "Savoir des guérisseurs",
            "health",
            1
          ]
        ]
      ],
      [
        "Harmonie végétale",
        "basketry",
        "stone",
        [
          [
            "Paniers de lianes",
            "food",
            20
          ],
          [
            "Semences forestières",
            "crop",
            2
          ],
          [
            "Récolte des sous-bois",
            "gatherer",
            1
          ],
          [
            "Greniers vivants",
            "food",
            45
          ],
          [
            "Bosquets nourriciers",
            "crop",
            4
          ]
        ]
      ]
    ]
  },
  "dragon": {
    "label": "Draconiens",
    "icon": "🐉",
    "branches": [
      [
        "Savoir ancestral",
        "writing",
        "wood",
        [
          [
            "Runes primordiales",
            "cultural",
            1
          ],
          [
            "Tablettes ignifugées",
            "knowledge",
            25
          ],
          [
            "Observatoires de braises",
            "scholar",
            1
          ],
          [
            "Archives draconiques",
            "knowledge",
            50
          ],
          [
            "Mémoire du premier feu",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Maîtrise du feu",
        "advanced_tools",
        "stone",
        [
          [
            "Foyers maîtrisés",
            "energy",
            1
          ],
          [
            "Pierre vitrifiée",
            "stone",
            25
          ],
          [
            "Forges volcaniques",
            "stonecutter",
            1
          ],
          [
            "Cuisson des récoltes",
            "food",
            40
          ],
          [
            "Four des anciens",
            "woodcutter",
            2
          ]
        ]
      ],
      [
        "Survie volcanique",
        "pottery",
        "food",
        [
          [
            "Jarre réfractaire",
            "water",
            25
          ],
          [
            "Sources tempérées",
            "watercarrier",
            1
          ],
          [
            "Herbes des cendres",
            "health",
            1
          ],
          [
            "Citernes basaltiques",
            "water",
            60
          ],
          [
            "Résilience du dragon",
            "energy",
            2
          ]
        ]
      ]
    ]
  },
  "orc": {
    "label": "Orcs",
    "icon": "🪓",
    "branches": [
      [
        "Chasse tribale",
        "basketry",
        "wood",
        [
          [
            "Pistage des proies",
            "cultural",
            1
          ],
          [
            "Lances de chasse",
            "hunter",
            1
          ],
          [
            "Séchoirs à viande",
            "food",
            35
          ],
          [
            "Chasse coordonnée",
            "hunter",
            1
          ],
          [
            "Traque des grands gibiers",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Endurance et garde",
        "herbalism",
        "food",
        [
          [
            "Rations de guerriers",
            "food",
            20
          ],
          [
            "Entraînement du clan",
            "energy",
            1
          ],
          [
            "Médecine de campagne",
            "health",
            1
          ],
          [
            "Veillées des sentinelles",
            "energy",
            1
          ],
          [
            "Endurance des vétérans",
            "health",
            1
          ]
        ]
      ],
      [
        "Travail des clans",
        "stone_tools",
        "stone",
        [
          [
            "Haches du clan",
            "woodcutter",
            1
          ],
          [
            "Dépôts fortifiés",
            "wood",
            25
          ],
          [
            "Taille des bastions",
            "stonecutter",
            1
          ],
          [
            "Réserves de siège",
            "stone",
            45
          ],
          [
            "Maîtres des rondins",
            "woodcutter",
            2
          ]
        ]
      ]
    ]
  },
  "fairy": {
    "label": "Fées",
    "icon": "🧚",
    "branches": [
      [
        "Botanique féerique",
        "herbalism",
        "food",
        [
          [
            "Pollen enchanté",
            "cultural",
            1
          ],
          [
            "Récolte des corolles",
            "gatherer",
            1
          ],
          [
            "Semis de rosée",
            "crop",
            2
          ],
          [
            "Jardins luminescents",
            "crop",
            3
          ],
          [
            "Herboristerie des anciennes",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Magie de la nature",
        "writing",
        "wood",
        [
          [
            "Alphabet des lucioles",
            "scholar",
            1
          ],
          [
            "Cristaux de mémoire",
            "knowledge",
            25
          ],
          [
            "Lumière réparatrice",
            "health",
            1
          ],
          [
            "Repos sous les pétales",
            "energy",
            1
          ],
          [
            "Archives de l’aube",
            "knowledge",
            60
          ]
        ]
      ],
      [
        "Rosée et provisions",
        "pottery",
        "stone",
        [
          [
            "Perles de rosée",
            "water",
            25
          ],
          [
            "Filets de condensation",
            "watercarrier",
            1
          ],
          [
            "Nectar conservé",
            "food",
            30
          ],
          [
            "Bassins floraux",
            "water",
            65
          ],
          [
            "Moisson des fleurs géantes",
            "crop",
            4
          ]
        ]
      ]
    ]
  },
  "troll": {
    "label": "Trolls",
    "icon": "🪨",
    "branches": [
      [
        "Régénération",
        "herbalism",
        "food",
        [
          [
            "Onguents de tourbe",
            "health",
            1
          ],
          [
            "Sommeil des mégalithes",
            "energy",
            1
          ],
          [
            "Racines médicinales",
            "cultural",
            1
          ],
          [
            "Récupération des anciens",
            "energy",
            1
          ],
          [
            "Sang de la montagne",
            "health",
            2
          ]
        ]
      ],
      [
        "Vie des marais",
        "basketry",
        "wood",
        [
          [
            "Repérage des tubercules",
            "gatherer",
            1
          ],
          [
            "Paniers de joncs",
            "food",
            25
          ],
          [
            "Cueillettes nocturnes",
            "cultural",
            1
          ],
          [
            "Réserves de tourbe",
            "food",
            45
          ],
          [
            "Moisson des marécages",
            "gatherer",
            2
          ]
        ]
      ],
      [
        "Mégalithes",
        "masonry",
        "stone",
        [
          [
            "Pierres de gué",
            "stone",
            20
          ],
          [
            "Façonnage des blocs",
            "stonecutter",
            1
          ],
          [
            "Citernes moussues",
            "water",
            45
          ],
          [
            "Dépôts cyclopéens",
            "stone",
            50
          ],
          [
            "Travail des monolithes",
            "stonecutter",
            2
          ]
        ]
      ]
    ]
  },
  "tree": {
    "label": "Peuple-arbre",
    "icon": "🌳",
    "branches": [
      [
        "Croissance",
        "basketry",
        "food",
        [
          [
            "Racines nourricières",
            "cultural",
            1
          ],
          [
            "Récolte des vergers",
            "gatherer",
            1
          ],
          [
            "Sélection des fruits",
            "crop",
            2
          ],
          [
            "Canopée productive",
            "crop",
            3
          ],
          [
            "Vergers millénaires",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Sève et eau",
        "pottery",
        "stone",
        [
          [
            "Captage de la pluie",
            "water",
            30
          ],
          [
            "Canaux de sève",
            "watercarrier",
            1
          ],
          [
            "Sève réparatrice",
            "health",
            1
          ],
          [
            "Réserves racinaires",
            "water",
            60
          ],
          [
            "Cycle des grandes pluies",
            "watercarrier",
            2
          ]
        ]
      ],
      [
        "Symbiose forestière",
        "carpentry",
        "wood",
        [
          [
            "Branchages utiles",
            "wood",
            25
          ],
          [
            "Taille régénératrice",
            "woodcutter",
            1
          ],
          [
            "Dormance protectrice",
            "energy",
            1
          ],
          [
            "Greniers dans les troncs",
            "food",
            45
          ],
          [
            "Symbiose des canopées",
            "crop",
            4
          ]
        ]
      ]
    ]
  },
  "toad": {
    "label": "Hommes-crapauds",
    "icon": "🐸",
    "branches": [
      [
        "Pêche des marais",
        "fishing_nets",
        "wood",
        [
          [
            "Lecture des eaux",
            "cultural",
            1
          ],
          [
            "Nasses de roseaux",
            "fisher",
            1
          ],
          [
            "Fumoirs à poissons",
            "food",
            30
          ],
          [
            "Pêche en eau profonde",
            "fisher",
            1
          ],
          [
            "Maîtres des eaux dormantes",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Hydraulique amphibienne",
        "pottery",
        "stone",
        [
          [
            "Jarres amphibiennes",
            "water",
            30
          ],
          [
            "Collecte des sources",
            "watercarrier",
            1
          ],
          [
            "Filtration par les joncs",
            "health",
            1
          ],
          [
            "Bassins des marécages",
            "water",
            60
          ],
          [
            "Canaux des grands étangs",
            "watercarrier",
            2
          ]
        ]
      ],
      [
        "Survie palustre",
        "basketry",
        "food",
        [
          [
            "Cueillette des berges",
            "gatherer",
            1
          ],
          [
            "Cultures de berge",
            "crop",
            2
          ],
          [
            "Abri humide",
            "energy",
            1
          ],
          [
            "Réserves sur pilotis",
            "food",
            45
          ],
          [
            "Jardins des eaux calmes",
            "crop",
            4
          ]
        ]
      ]
    ]
  },

  "mermaid": {
    "label": "Sirènes",
    "icon": "🧜",
    "branches": [
      [
        "Pêche des récifs",
        "fishing_nets",
        "wood",
        [
          [
            "Lecture des courants",
            "cultural",
            1
          ],
          [
            "Filets de nacre",
            "fisher",
            1
          ],
          [
            "Réserves de poissons",
            "food",
            30
          ],
          [
            "Pêche des récifs",
            "fisher",
            1
          ],
          [
            "Maîtrise des marées",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Culture du corail",
        "pottery",
        "stone",
        [
          [
            "Réserves de corail",
            "water",
            30
          ],
          [
            "Récolte des récifs",
            "watercarrier",
            1
          ],
          [
            "Algues médicinales",
            "health",
            1
          ],
          [
            "Citernes coralliennes",
            "water",
            60
          ],
          [
            "Culture corallienne",
            "watercarrier",
            2
          ]
        ]
      ],
      [
        "Jardins aquatiques",
        "basketry",
        "food",
        [
          [
            "Récolte des algues",
            "gatherer",
            1
          ],
          [
            "Jardins des berges",
            "crop",
            2
          ],
          [
            "Repos des lagons",
            "energy",
            1
          ],
          [
            "Greniers de coquilles",
            "food",
            45
          ],
          [
            "Jardins des marées",
            "crop",
            4
          ]
        ]
      ]
    ]
  },
  "centaur": {
    "label": "Centaures",
    "icon": "🐎",
    "branches": [
      [
        "Chasse des plaines",
        "basketry",
        "wood",
        [
          [
            "Pistage des hardes",
            "cultural",
            1
          ],
          [
            "Arc des steppes",
            "hunter",
            1
          ],
          [
            "Fumoirs nomades",
            "food",
            30
          ],
          [
            "Chasse coordonnée",
            "hunter",
            1
          ],
          [
            "Maîtres des steppes",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Endurance",
        "pottery",
        "stone",
        [
          [
            "Abreuvoirs",
            "water",
            30
          ],
          [
            "Porteurs des plaines",
            "watercarrier",
            1
          ],
          [
            "Remèdes des steppes",
            "health",
            1
          ],
          [
            "Grandes citernes",
            "water",
            60
          ],
          [
            "Pistes des sources",
            "watercarrier",
            2
          ]
        ]
      ],
      [
        "Campements",
        "carpentry",
        "wood",
        [
          [
            "Charpentes larges",
            "wood",
            25
          ],
          [
            "Exploitation des lisières",
            "woodcutter",
            1
          ],
          [
            "Halles de repos",
            "energy",
            1
          ],
          [
            "Greniers des plaines",
            "food",
            45
          ],
          [
            "Cultures des steppes",
            "crop",
            4
          ]
        ]
      ]
    ]
  }
,

  "naga": {
    "label": "Nagas",
    "icon": "🐍",
    "branches": [
      [
        "Gemmologie",
        "stone_tools",
        "stone",
        [
          [
            "Lecture des filons",
            "cultural",
            1
          ],
          [
            "Taille des gemmes",
            "stonecutter",
            1
          ],
          [
            "Coffres de grès",
            "stone",
            30
          ],
          [
            "Extraction profonde",
            "stonecutter",
            2
          ],
          [
            "Maîtres lapidaires",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Oasis",
        "pottery",
        "stone",
        [
          [
            "Jarres scellées",
            "water",
            30
          ],
          [
            "Puits des dunes",
            "watercarrier",
            1
          ],
          [
            "Baumes du désert",
            "health",
            1
          ],
          [
            "Citernes profondes",
            "water",
            60
          ],
          [
            "Canaux des oasis",
            "watercarrier",
            2
          ]
        ]
      ],
      [
        "Survie des dunes",
        "basketry",
        "food",
        [
          [
            "Cueillette sèche",
            "gatherer",
            1
          ],
          [
            "Jardins ombragés",
            "crop",
            2
          ],
          [
            "Repos sous les voiles",
            "energy",
            1
          ],
          [
            "Greniers du désert",
            "food",
            45
          ],
          [
            "Cultures des oasis",
            "crop",
            4
          ]
        ]
      ]
    ]
  },
  "penguin": {
    "label": "Hommes-pingouins",
    "icon": "🐧",
    "branches": [
      [
        "Pêche polaire",
        "fishing_nets",
        "wood",
        [
          [
            "Courants froids",
            "cultural",
            1
          ],
          [
            "Filets de banquise",
            "fisher",
            1
          ],
          [
            "Réserves gelées",
            "food",
            30
          ],
          [
            "Pêche sous glace",
            "fisher",
            2
          ],
          [
            "Maîtres des fjords",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Survie polaire",
        "pottery",
        "stone",
        [
          [
            "Fonte de neige",
            "water",
            30
          ],
          [
            "Collecte des glaces",
            "watercarrier",
            1
          ],
          [
            "Plumage épais",
            "health",
            1
          ],
          [
            "Citernes isolées",
            "water",
            60
          ],
          [
            "Sources hivernales",
            "watercarrier",
            2
          ]
        ]
      ],
      [
        "Habitat de glace",
        "carpentry",
        "wood",
        [
          [
            "Bois flotté",
            "wood",
            25
          ],
          [
            "Ateliers du rivage",
            "woodcutter",
            1
          ],
          [
            "Igloos chauds",
            "energy",
            1
          ],
          [
            "Greniers froids",
            "food",
            45
          ],
          [
            "Jardins abrités",
            "crop",
            4
          ]
        ]
      ]
    ]
  },
  "golem": {
    "label": "Golems",
    "icon": "🗿",
    "branches": [
      [
        "Runes",
        "writing",
        "stone",
        [
          [
            "Signes anciens",
            "cultural",
            1
          ],
          [
            "Gravure runique",
            "scholar",
            1
          ],
          [
            "Archives minérales",
            "knowledge",
            30
          ],
          [
            "Runes majeures",
            "scholar",
            2
          ],
          [
            "Savoir des monolithes",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Pierre vivante",
        "stone_tools",
        "stone",
        [
          [
            "Veines de quartz",
            "stone",
            30
          ],
          [
            "Taille des monolithes",
            "stonecutter",
            1
          ],
          [
            "Peau de granit",
            "health",
            2
          ],
          [
            "Coffres de basalte",
            "stone",
            60
          ],
          [
            "Carrières antiques",
            "stonecutter",
            2
          ]
        ]
      ],
      [
        "Éveil",
        "pottery",
        "food",
        [
          [
            "Repos minéral",
            "energy",
            1
          ],
          [
            "Sources profondes",
            "watercarrier",
            1
          ],
          [
            "Cœurs de cristal",
            "health",
            2
          ],
          [
            "Réserves antiques",
            "food",
            45
          ],
          [
            "Rituels d'éveil",
            "energy",
            2
          ]
        ]
      ]
    ]
  },
  "ant": {
    "label": "Hommes-fourmis",
    "icon": "🐜",
    "branches": [
      [
        "Colonie nourricière",
        "basketry",
        "food",
        [
          [
            "Pistes odorantes",
            "cultural",
            1
          ],
          [
            "Collecte organisée",
            "gatherer",
            1
          ],
          [
            "Greniers larvaires",
            "food",
            30
          ],
          [
            "Récolte collective",
            "gatherer",
            2
          ],
          [
            "Colonie prospère",
            "cultural",
            2
          ]
        ]
      ],
      [
        "Galeries",
        "carpentry",
        "wood",
        [
          [
            "Résine solide",
            "wood",
            25
          ],
          [
            "Transport collectif",
            "woodcutter",
            1
          ],
          [
            "Chambres de repos",
            "energy",
            1
          ],
          [
            "Entrepôts profonds",
            "wood",
            60
          ],
          [
            "Réseaux de galeries",
            "woodcutter",
            2
          ]
        ]
      ],
      [
        "Jardins souterrains",
        "pottery",
        "stone",
        [
          [
            "Réserves humides",
            "water",
            30
          ],
          [
            "Canaux de la colonie",
            "watercarrier",
            1
          ],
          [
            "Soins collectifs",
            "health",
            1
          ],
          [
            "Culture de champignons",
            "crop",
            3
          ],
          [
            "Jardins symbiotiques",
            "crop",
            4
          ]
        ]
      ]
    ]
  }

};
const EFFECTS = Object.freeze({
 cultural:[['workerBonus','cultural'],'nourriture/ressource culturelle supplémentaire par spécialiste actif et par jour'],
 scholar:[['workerBonus','scholar'],'savoir par savant actif et par jour'],
 woodcutter:[['workerBonus','woodcutter'],'bois par bûcheron actif et par jour'],
 stonecutter:[['workerBonus','stonecutter'],'pierre par tailleur de pierre ou mineur des profondeurs actif et par jour'],
 fisher:[['workerBonus','fisher'],'nourriture par pêcheur actif et par jour'],
 watercarrier:[['workerBonus','watercarrier'],'eau par porteur d’eau actif et par jour'],
 hunter:[['workerBonus','hunter'],'nourriture par chasseur actif et par jour'],
 gatherer:[['workerBonus','gatherer'],'nourriture par cueilleur actif et par jour'],
 wood:[['storageCaps','wood'],'bois stockable'],
 stone:[['storageCaps','stone'],'pierre stockable'],
 food:[['storageCaps','food'],'nourriture stockable'],
 knowledge:[['storageCaps','knowledge'],'savoir stockable'],
 water:[['storageCaps','water'],'eau stockable'],
 energy:[['dailyEnergy'],'énergie par habitant et par jour'],
 health:[['dailyHealth'],'santé par habitant et par jour'],
 crop:[['cropYieldBonus'],'nourriture par récolte mûre']
});
const KNOWLEDGE=[18,38,70,120,190], MINUTES=[4,8,13,20,30], MATERIAL=[4,8,14,22,32];
const COMMON_TIER_4=['writing','carpentry'];
export const RACIAL_TECHS=Object.freeze(Object.entries(PEOPLE).flatMap(([race,p])=>
 p.branches.flatMap(([branch,common,resource,nodes],b)=>nodes.map(([name,stat,amount],i)=>{
  const id='racial_'+race+'_'+(b+1)+'_'+(i+1);
  const requires=i===0?[]:['racial_'+race+'_'+(b+1)+'_'+i];
  if(i===1)requires.push(common);
  if(i===3)requires.push(...COMMON_TIER_4.filter(x=>x!==common));
  return Object.freeze({id,race,branch,category:p.icon+' Traditions · '+p.label,tier:i+1,icon:p.icon,name,
   minutes:MINUTES[i],cost:{knowledge:KNOWLEDGE[i],[resource]:MATERIAL[i]},requires,
   description:name+' : approfondir la tradition « '+branch+' » du peuple '+p.label+'.',
   effect:'+'+amount+' '+EFFECTS[stat][1]+'.',racialEffect:{stat,amount}});
 }))
));
export function racialCatalog(catalog,race){
 return catalog.filter(t=>!t.race||t.race===race);
}
export function canResearchRacial(tech,race){return !tech.race||tech.race===race;}
export function applyRacialBonuses(bonuses,known){
 for(const tech of RACIAL_TECHS){
  if(!known.has(tech.id))continue;
  const {stat,amount}=tech.racialEffect;
  const path=EFFECTS[stat][0];
  const target=path.length===1?bonuses:bonuses[path[0]];
  const key=path[path.length-1];
  target[key]=Number(target[key]||0)+amount;
 }
 if(bonuses.storageCaps)bonuses.storageCap=bonuses.storageCaps.wood;
 return bonuses;
}
