export const RACIAL_BALANCE=Object.freeze({
  "myconid": [
    [
      55,
      65,
      60
    ],
    {
      "crop": 1.25,
      "waterNeed": 1.15,
      "stone": 0.85
    }
  ],
  "human": [
    [
      50,
      50,
      70
    ],
    {
      "training": 0.8,
      "knowledge": 1.15
    }
  ],
  "dwarf": [
    [
      65,
      35,
      70
    ],
    {
      "stone": 1.2,
      "wood": 0.9,
      "forge": 0.8,
      "smelt": 0.85
    }
  ],
  "elf": [
    [
      35,
      65,
      70
    ],
    {
      "wood": 1.25,
      "stone": 0.85
    }
  ],
  "dragon": [
    [
      50,
      50,
      90
    ],
    {
      "fuel": 0.67,
      "smelt": 0.9,
      "foodNeed": 1.15
    }
  ],
  "orc": [
    [
      50,
      50,
      80
    ],
    {
      "hunt": 1.3,
      "knowledge": 0.85
    }
  ],
  "fairy": [
    [
      40,
      70,
      60
    ],
    {
      "crop": 1.15,
      "stone": 0.85
    }
  ],
  "troll": [
    [
      50,
      50,
      90
    ],
    {
      "health": 1.3,
      "foodNeed": 1.15,
      "wood": 1.1
    }
  ],
  "tree": [
    [
      35,
      65,
      70
    ],
    {
      "gather": 1.25,
      "travel": 0.85
    }
  ],
  "toad": [
    [
      50,
      65,
      60
    ],
    {
      "water": 1.25,
      "fish": 1.3,
      "waterNeed": 1.1
    }
  ],
  "mermaid": [
    [
      80,
      60,
      80
    ],
    {
      "fish": 1.3,
      "travel": 1.1
    }
  ],
  "centaur": [
    [
      50,
      50,
      90
    ],
    {
      "milk": 1.3,
      "gestation": 0.8,
      "meat": 1.15,
      "travel": 1.1,
      "foodNeed": 1.15
    }
  ],
  "naga": [
    [
      70,
      35,
      90
    ],
    {
      "waterNeed": 0.7,
      "crop": 0.85
    }
  ],
  "penguin": [
    [
      80,
      50,
      75
    ],
    {
      "fish": 1.1,
      "foodNeed": 0.85,
      "wood": 0.85
    }
  ],
  "golem": [
    [
      50,
      35,
      80
    ],
    {
      "stone": 1.25,
      "mining": 0.8,
      "build": 0.9,
      "travel": 0.85,
      "arrival": 0.85
    }
  ],
  "ant": [
    [
      60,
      60,
      100
    ],
    {
      "build": 0.75,
      "foodNeed": 1.15
    }
  ]
});
export const BIOME_RESOURCES=Object.freeze({
  "grass": [
    0.21,
    0.17,
    0.42
  ],
  "drygrass": [
    0.15,
    0.22,
    0.35
  ],
  "forest": [
    0.48,
    0.1,
    0.27
  ],
  "pine": [
    0.39,
    0.16,
    0.23
  ],
  "rainforest": [
    0.46,
    0.08,
    0.36
  ],
  "scrub": [
    0.24,
    0.22,
    0.22
  ],
  "enchanted": [
    0.35,
    0.08,
    0.45
  ],
  "marsh": [
    0.24,
    0.09,
    0.43
  ],
  "highland": [
    0.12,
    0.51,
    0.19
  ],
  "rock": [
    0.1,
    0.54,
    0.18
  ],
  "snowrock": [
    0.09,
    0.42,
    0.18
  ],
  "tundra": [
    0.09,
    0.28,
    0.29
  ],
  "desert": [
    0.08,
    0.4,
    0.12
  ],
  "water": [
    0.08,
    0.12,
    0.18
  ]
});
export function racialFactor(race,key){return RACIAL_BALANCE[race]?.[1]?.[key]??1}
export function starterStocks(race){const [wood,stone,food]=(RACIAL_BALANCE[race]||RACIAL_BALANCE.human)[0];return {wood,stone,food,water:30}}
export function productionFactor(race,resource,baseJob){return racialFactor(race,resource)*(baseJob==='chasseur'?racialFactor(race,'hunt'):baseJob==='pêcheur'?racialFactor(race,'fish'):baseJob==='cueilleur'?racialFactor(race,'gather'):1)}
export function resourceKind(biome,n){const [w,s,f]=BIOME_RESOURCES[biome]||BIOME_RESOURCES.grass;return n<w?'wood':n<w+s?'stone':n<w+s+f?'food':null}
export function travelDuration(race,ms){return Math.max(30000,Math.round(ms/racialFactor(race,'travel')))}
export function trainingDuration(race,days){return Math.max(1,Math.round(days*racialFactor(race,'training')))}
export function spawnResourcesOK(nodes){return ['wood','stone','food','water'].every(k=>nodes.filter(n=>n===k).length>=(k==='water'?1:2))}
