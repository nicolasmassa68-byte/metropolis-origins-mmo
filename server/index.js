import {installPremium} from './premium.js';
import {installDailyQuests} from './daily-quests.js';
import {installPush} from './push-notifications.js';
import {installPlayerProfiles} from './player-profiles.js';
// Deploy sync: restore fairy wings and avoid overlaying citizen GLBs; saves unchanged.
import express from 'express';
import { expeditionOutcome, expeditionReport, expeditionRoll, storableReward, travelerRate } from './expedition-reports.js';
import {installBotEngine} from './bot-engine.js';
import {archiveAnalytics,installAnalytics} from './bot-analytics.js';
import {installMilitary,CREATURES,MILITARY_UNITS,troopCapacity} from './military-world.js';
import {rareDeposit,installTerritories,finishMining} from './territories.js';
import {installMarket} from './global-market.js';
import {RACIAL_BALANCE,BIOME_RESOURCES,racialFactor,starterStocks,productionFactor,resourceKind,travelDuration,trainingDuration,spawnResourcesOK} from './racial-balance.js';
import { HYDROLOGY_RELEASE, newWaterway, keepsNaturalResource } from './world-hydrology.js';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import helmet from 'helmet';
import cors from 'cors';
import pg from 'pg';
import crypto from 'node:crypto';
import {promisify} from 'node:util';
import {citizenFitForWork,citizenWorkEfficiency,citizenDailyOutput,rationCoverage,advanceCitizenNeeds} from './simulation-core.js';
import {planHousingAssignments} from './housing-allocation.js';
import {CART_COST,CART_CAPACITY,FOOT_CAPACITY,MAX_CARTS,caravanCapacity,cartTravelDuration,validCargo} from './caravan-carts.js';
import {initiativeShortages,findInitiative,effectiveStockTargets,normalizeStockTargets,stockRiskTiming} from './citizen-initiatives.js';
import {installAsyncRouteSafety} from './async-route.js';
import {initializeCities,syncColony,installCityEconomyRoutes} from './city-economy.js';
import {EXTENDED_TECHS} from './workshop-extended.js';
import {installEquipment,finishEquipment,harvestEquipment,equipmentState,EQUIPMENT,QUALITY} from './equipment.js';
import {RACIAL_TECHS,racialCatalog,canResearchRacial,applyRacialBonuses} from './racial-techs.js';
import {BUILDING_RESEARCH,JOB_RESEARCH,ERAS,civilizationProgress,describeUnlocks} from './civilization-progression.js';
const POPULATION_CAPS=Object.freeze([30,30,60,120,250,500]);
const populationCap=level=>POPULATION_CAPS[Math.max(1,Math.min(5,Math.trunc(Number(level)||1)))];
async function villagePopulationCap(db,id){
 const result=await db.query("SELECT COALESCE(MAX(level),1) AS level FROM origins_buildings WHERE player_id=$1 AND kind='chief'",[id]);
 return populationCap(result.rows[0].level);
}
const scrypt=promisify(crypto.scrypt);

const PORT = Number(process.env.PORT || 10000);
const DATABASE_URL = process.env.DATABASE_URL;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN;
if (!DATABASE_URL || !FRONTEND_ORIGIN) {
  console.error('DATABASE_URL and FRONTEND_ORIGIN must be configured.');
  process.exit(1);
}
const pool = new pg.Pool({connectionString:DATABASE_URL,ssl:process.env.PGSSL==='false'?false:{rejectUnauthorized:false}});
const app = express();
app.disable('x-powered-by');
app.set('trust proxy',1);
const webRoot=fileURLToPath(new URL('../',import.meta.url));
app.use(helmet());
const gameHeaders=helmet({contentSecurityPolicy:{directives:{scriptSrc:["'self'","'unsafe-inline'","https://cdn.jsdelivr.net"],styleSrc:["'self'","'unsafe-inline'","https://fonts.googleapis.com"],fontSrc:["'self'","https://fonts.gstatic.com"],imgSrc:["'self'","data:","blob:"],connectSrc:["'self'","https://cdn.jsdelivr.net"],workerSrc:["'self'","blob:"]}},crossOriginEmbedderPolicy:false});
app.get('/',(req,res)=>res.redirect('/mmo/'));
// Approved Metropolis game icons (versioned URLs avoid old home-screen caches).
app.get(['/game-icon-192.png','/game-icon-512.png'],(req,res)=>res.sendFile(path.join(webRoot,req.path.slice(1))));
app.use('/mmo',gameHeaders,express.static(path.join(webRoot,'mmo')));
app.use('/wiki',gameHeaders,express.static(path.join(webRoot,'wiki')));
app.use('/solo',gameHeaders,express.static(path.join(webRoot,'solo')));
app.use(cors({origin:FRONTEND_ORIGIN.split(',').map(v=>v.trim())}));
app.use(express.json({limit:'16kb'}));
installAsyncRouteSafety(app);
let WORLD=2048; const CHUNK=32, NEW_WORLD=512;
const ACCOUNT_SESSION_DAYS=30;
const ADMIN_EMAIL=(process.env.ADMIN_EMAIL||'').trim().toLowerCase();
const ADMIN_PASSWORD=process.env.ADMIN_PASSWORD||'';
// Password reset uses the same externally configured transactional email provider as other apps.
// Never expose or log credentials or reset codes.
const RESEND_API_KEY=(process.env.RESEND_API_KEY||'').trim();
const PASSWORD_RESET_FROM_EMAIL=(process.env.PASSWORD_RESET_FROM_EMAIL||process.env.RESEND_FROM_EMAIL||'').trim();
const RESET_CODE_TTL_MINUTES=15;
const emailOk=e=>typeof e==='string'&&e.trim().length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
const passwordOk=p=>typeof p==='string'&&p.length>=12&&p.length<=128;
async function passwordHash(p){const salt=crypto.randomBytes(16).toString('hex');const key=await scrypt(p,salt,64);return salt+':'+key.toString('hex')}
async function passwordVerify(p,stored){if(typeof stored!=='string')return false;const [salt,hex]=stored.split(':');if(!salt||!/^[a-f0-9]{128}$/.test(hex||''))return false;const key=await scrypt(p,salt,64);return crypto.timingSafeEqual(key,Buffer.from(hex,'hex'))}
async function issueSession(accountId){const raw=crypto.randomBytes(32).toString('hex');await pool.query(`INSERT INTO origins_account_sessions(account_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 days')`,[accountId,hash(raw)]);return raw}

// Toutes les dépenses sont vérifiées et prélevées dans une transaction PostgreSQL.
const TOAD_BUILDINGS={hatchery:'Couvoir des marais',fishpond:'Bassin de pisciculture',toxin_lab:'Atelier des toxines'};
const TOAD_JOBS={'gardien des œufs':'hatchery','alchimiste des marais':'toxin_lab','récolteur de mucus':'toxin_lab'};
const COSTS=Object.freeze({
 hatchery:{wood:25,stone:15,food:10},fishpond:{wood:30,stone:20,food:5},toxin_lab:{wood:35,stone:25,food:0},
  barracks:{wood:60,stone:40,food:0},
  hut:{wood:12,stone:2,food:4},fire:{wood:5,stone:3,food:0},
  store:{wood:18,stone:8,food:0},work:{wood:22,stone:10,food:0},smelter:{wood:35,stone:45,food:0},
  sawmill:{wood:28,stone:12,food:0},
  gather:{wood:10,stone:2,food:0},farm:{wood:12,stone:5,food:8},
  guard:{wood:18,stone:12,food:0},palisade:{wood:9,stone:2,food:0},
  port:{wood:30,stone:12,food:0},
  rabbit_trap:{wood:8,stone:2,food:0},pen:{wood:25,stone:8,food:0},
  reservoir:{wood:18,stone:10,food:0},
  rain_collector:{wood:15,stone:6,food:0},
  library:{wood:35,stone:25,food:0},
  quarry:{wood:24,stone:12,food:0}
});
// Emprise au sol X/Z mesurée dans les GLB V51 (unités du terrain = parcelles).
// V58.11 : les bordures décoratives des modèles GLB peuvent se toucher.
// On contrôle la collision des volumes utiles en retirant 1,65 parcelle
// aux boîtes englobantes artistiques ; les centres ne peuvent toujours pas
// partager une même parcelle. La même tolérance est transmise au client.
const enclosureCapacity=(race,level)=>8+(race==='fairy'?4*(Math.min(5,Math.max(1,Number(level)||1))-1):0);
const fairyPenFootprint=[6,4];
const RACIAL_MATERIALS=Object.freeze({fairy:'fairy_essence',dragon:'dragon_fire',mermaid:'mermaid_scale',naga:'naga_venom',human:'human_parchment',dwarf:'dwarf_rune',elf:'elf_heartwood',orc:'orc_fang',troll:'troll_resin',tree:'tree_sap',toad:'toad_mucus',centaur:'centaur_hair',penguin:'penguin_ice',golem:'golem_core',ant:'ant_chitin',myconid:'myconid_spore'});
const CHIEF_TRADE_COSTS=Object.freeze({"fairy":{"1":{"fairy_essence":3},"2":{"naga_venom":6},"3":{"mermaid_scale":5,"human_parchment":4},"4":{"dwarf_rune":5,"elf_heartwood":4,"orc_fang":3}},"dragon":{"1":{"dragon_fire":3},"2":{"mermaid_scale":6},"3":{"human_parchment":5,"dwarf_rune":4},"4":{"elf_heartwood":5,"orc_fang":4,"troll_resin":3}},"naga":{"1":{"naga_venom":3},"2":{"human_parchment":6},"3":{"dwarf_rune":5,"elf_heartwood":4},"4":{"orc_fang":5,"troll_resin":4,"tree_sap":3}},"mermaid":{"1":{"mermaid_scale":3},"2":{"dwarf_rune":6},"3":{"elf_heartwood":5,"orc_fang":4},"4":{"troll_resin":5,"tree_sap":4,"toad_mucus":3}},"human":{"1":{"human_parchment":3},"2":{"elf_heartwood":6},"3":{"orc_fang":5,"troll_resin":4},"4":{"tree_sap":5,"toad_mucus":4,"centaur_hair":3}},"dwarf":{"1":{"dwarf_rune":3},"2":{"orc_fang":6},"3":{"troll_resin":5,"tree_sap":4},"4":{"toad_mucus":5,"centaur_hair":4,"penguin_ice":3}},"elf":{"1":{"elf_heartwood":3},"2":{"troll_resin":6},"3":{"tree_sap":5,"toad_mucus":4},"4":{"centaur_hair":5,"penguin_ice":4,"golem_core":3}},"orc":{"1":{"orc_fang":3},"2":{"tree_sap":6},"3":{"toad_mucus":5,"centaur_hair":4},"4":{"penguin_ice":5,"golem_core":4,"ant_chitin":3}},"troll":{"1":{"troll_resin":3},"2":{"toad_mucus":6},"3":{"centaur_hair":5,"penguin_ice":4},"4":{"golem_core":5,"ant_chitin":4,"myconid_spore":3}},"tree":{"1":{"tree_sap":3},"2":{"centaur_hair":6},"3":{"penguin_ice":5,"golem_core":4},"4":{"ant_chitin":5,"myconid_spore":4,"fairy_essence":3}},"toad":{"1":{"toad_mucus":3},"2":{"penguin_ice":6},"3":{"golem_core":5,"ant_chitin":4},"4":{"myconid_spore":5,"fairy_essence":4,"dragon_fire":3}},"centaur":{"1":{"centaur_hair":3},"2":{"golem_core":6},"3":{"ant_chitin":5,"myconid_spore":4},"4":{"fairy_essence":5,"dragon_fire":4,"naga_venom":3}},"penguin":{"1":{"penguin_ice":3},"2":{"ant_chitin":6},"3":{"myconid_spore":5,"fairy_essence":4},"4":{"dragon_fire":5,"naga_venom":4,"mermaid_scale":3}},"golem":{"1":{"golem_core":3},"2":{"myconid_spore":6},"3":{"fairy_essence":5,"dragon_fire":4},"4":{"naga_venom":5,"mermaid_scale":4,"human_parchment":3}},"ant":{"1":{"ant_chitin":3},"2":{"fairy_essence":6},"3":{"dragon_fire":5,"naga_venom":4},"4":{"mermaid_scale":5,"human_parchment":4,"dwarf_rune":3}},"myconid":{"1":{"myconid_spore":3},"2":{"dragon_fire":6},"3":{"naga_venom":5,"mermaid_scale":4},"4":{"human_parchment":5,"dwarf_rune":4,"elf_heartwood":3}}});
const UPGRADE_BUILDINGS=new Set(['hatchery','fishpond','toxin_lab','chief','barracks','hut','sawmill','gather','quarry','work','smelter','store','reservoir','rain_collector','library','fire','guard','palisade']);
function buildingUpgradeCost(kind,level){if(kind==='chief')return {wood:30*level,stone:25*level,food:10*level,knowledge:10*level};const base=COSTS[kind];if(!base||(!UPGRADE_BUILDINGS.has(kind)&&kind!=='pen'&&kind!=='port'&&kind!=='farm'))return null;const factor=1+level*.65;return {wood:Math.ceil(base.wood*factor),stone:Math.ceil(base.stone*factor),food:Math.ceil(base.food*factor),knowledge:level>=3?level*6:0};}
// V69 : bâtiments autorisés plus serrés (une case d'écart en moins pour la plupart).
const BUILDING_GAP=-1.65;
const SAWMILL_FOOTPRINTS={human:[2.85,2.50],dwarf:[2.95,2.70],elf:[3.05,2.85],dragon:[3.00,2.80],orc:[2.95,2.70],fairy:[2.65,2.60],troll:[2.90,2.66],tree:[2.80,2.62],toad:[2.85,2.65],mermaid:[2.85,2.65],centaur:[3.05,2.8],naga:[2.85,2.65],penguin:[2.85,2.65],golem:[2.85,2.65],ant:[2.85,2.65],myconid:[2.85,2.65]};
const FOOTPRINTS=Object.freeze({
 human:{chief:[2.80,2.85],hut:[2.41,2.58],store:[2.25,2.72],work:[2.46,3.55],guard:[2.24,2.26],pen:[1.91,1.90],fire:[1.49,1.38],port:[2.15,2.22],palisade:[2.36,.40],farm:[1.83,1.76],gather:[1.83,1.76]},
 dwarf:{chief:[3.10,3.42],hut:[2.54,3.14],store:[2.39,2.22],work:[2.39,2.19],guard:[2.21,2.21],pen:[2.31,2.31],fire:[1.87,1.66],port:[2.09,2.72],palisade:[2.55,.63],farm:[2.04,1.94],gather:[2.02,1.52]},
 elf:{chief:[4.48,4.48],hut:[3.23,3.45],store:[2.80,2.77],work:[2.82,2.79],guard:[2.52,2.41],pen:[2.31,2.16],fire:[2.09,1.43],port:[2.08,2.48],palisade:[2.99,.61],farm:[2.05,1.55],gather:[1.83,1.66]},
 dragon:{chief:[3.70,3.91],hut:[2.99,3.25],store:[2.31,2.61],work:[2.28,2.61],guard:[2.21,2.21],pen:[2.37,2.27],fire:[1.72,1.72],port:[2.11,2.77],palisade:[2.61,.77],farm:[2.20,1.94],gather:[1.65,1.55]},
 orc:{chief:[3.58,3.70],hut:[2.80,3.01],store:[2.41,2.61],work:[2.41,2.69],guard:[2.31,2.69],pen:[2.27,2.25],fire:[1.99,1.79],port:[2.12,2.70],palisade:[2.65,.62],farm:[2.04,1.79],gather:[2.09,1.51]},
 tree:{chief:[3.28,3.13],hut:[2.70,2.62],store:[2.43,2.29],work:[2.72,2.46],guard:[2.29,2.19],pen:[2.65,2.44],fire:[1.98,1.88],port:[2.61,2.58],palisade:[2.75,.71],farm:[2.47,2.23],gather:[2.33,2.19]},
 toad:{chief:[3.31,3.19],hut:[2.72,2.59],store:[2.48,2.33],work:[2.70,2.54],guard:[2.26,2.13],pen:[2.70,2.46],fire:[1.96,1.88],port:[2.53,2.56],palisade:[2.76,.70],farm:[2.38,2.16],gather:[2.30,2.13]},
 mermaid:{chief:[3.31,3.19],hut:[2.72,2.59],store:[2.48,2.33],work:[2.70,2.54],guard:[2.26,2.13],pen:[2.70,2.46],fire:[1.96,1.88],port:[2.53,2.56],palisade:[2.76,.70],farm:[2.38,2.16],gather:[2.30,2.13]},
 centaur:{chief:[3.31,3.19],hut:[2.72,2.59],store:[2.48,2.33],work:[2.70,2.54],guard:[2.26,2.13],pen:[2.70,2.46],fire:[1.96,1.88],port:[2.53,2.56],palisade:[2.76,.70],farm:[2.38,2.16],gather:[2.30,2.13]},
 naga:{chief:[3.31,3.19],hut:[2.72,2.59],store:[2.48,2.33],work:[2.70,2.54],guard:[2.26,2.13],pen:[2.70,2.46],fire:[1.96,1.88],port:[2.53,2.56],palisade:[2.76,.70],farm:[2.38,2.16],gather:[2.30,2.13]},
 penguin:{chief:[3.31,3.19],hut:[2.72,2.59],store:[2.48,2.33],work:[2.70,2.54],guard:[2.26,2.13],pen:[2.70,2.46],fire:[1.96,1.88],port:[2.53,2.56],palisade:[2.76,.70],farm:[2.38,2.16],gather:[2.30,2.13]},
 golem:{chief:[3.31,3.19],hut:[2.72,2.59],store:[2.48,2.33],work:[2.70,2.54],guard:[2.26,2.13],pen:[2.70,2.46],fire:[1.96,1.88],port:[2.53,2.56],palisade:[2.76,.70],farm:[2.38,2.16],gather:[2.30,2.13]},
 ant:{chief:[3.31,3.19],hut:[2.72,2.59],store:[2.48,2.33],work:[2.70,2.54],guard:[2.26,2.13],pen:[2.70,2.46],fire:[1.96,1.88],port:[2.53,2.56],palisade:[2.76,.70],farm:[2.38,2.16],gather:[2.30,2.13]},
 myconid:{chief:[3.31,3.19],hut:[2.72,2.59],store:[2.48,2.33],work:[2.70,2.54],guard:[2.26,2.13],pen:[2.70,2.46],fire:[1.96,1.88],port:[2.53,2.56],palisade:[2.76,.70],farm:[2.38,2.16],gather:[2.30,2.13]},
 troll:{chief:[3.31,3.19],hut:[2.72,2.59],store:[2.48,2.33],work:[2.70,2.54],guard:[2.26,2.13],pen:[2.70,2.46],fire:[1.96,1.88],port:[2.53,2.56],palisade:[2.76,.70],farm:[2.38,2.16],gather:[2.30,2.13]},
 fairy:{chief:[3.22,3.16],hut:[3.14,3.02],store:[2.79,2.79],work:[2.63,2.63],guard:[2.47,2.47],pen:fairyPenFootprint,fire:[1.81,1.96],port:[1.89,2.65],palisade:[2.73,.44],farm:[2.05,2.01],gather:[1.83,1.77]}
});
function footprint(kind,race){
 return kind==='rabbit_trap'?[.96,.93]:kind==='rain_collector'?[1.6,1.6]:kind==='reservoir'?[2.05,2.05]:kind==='quarry'?[2.80,2.60]:kind==='sawmill'?(SAWMILL_FOOTPRINTS[race]||SAWMILL_FOOTPRINTS.human):(FOOTPRINTS[race]||FOOTPRINTS.human)[kind]||[2.2,2.2];
}
const validBuildingRotation=rotation=>[0,90,180,270].includes(rotation);
function buildingsOverlap(a,b){
 const oriented=({kind,race,rotation})=>{
  const size=footprint(kind,race);
  return Number(rotation)%180===90?[size[1],size[0]]:size;
 };
 const [aw,ad]=oriented(a),[bw,bd]=oriented(b);
 if(Number(a.x)===Number(b.x)&&Number(a.y)===Number(b.y))return true;
 return Math.abs(a.x-b.x)<Math.max(.5,(aw+bw)/2+BUILDING_GAP) &&
        Math.abs(a.y-b.y)<Math.max(.5,(ad+bd)/2+BUILDING_GAP);
}

const rateBuckets=new Map();
const internalBotSecret=crypto.randomBytes(32).toString('hex');
function throttle(label,max,windowMs){return (req,res,next)=>{
 if(req.get('X-Origins-Bot-Internal')===internalBotSecret&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))return next();
 const ip=req.ip||req.socket.remoteAddress||'unknown',key=label+':'+ip,now=Date.now();
 if(rateBuckets.size>10000){for(const [k,b] of rateBuckets)if(now>b.reset)rateBuckets.delete(k)}
 const b=rateBuckets.get(key);
 if(!b||now>b.reset){rateBuckets.set(key,{count:1,reset:now+windowMs});return next()}
 if(++b.count>max)return res.status(429).json({error:'Trop de requêtes. Réessaie plus tard.'});
 next();
}}

let EPOCH=Date.UTC(2026,10,18); let DAY_MS=30*60*1000;
const defaultTiming=Object.freeze({dayMinutes:30,expeditionTravel:1,expeditionStay:1,harvestTravel:1,harvestWork:1,studyWork:1,construction:1,research:1});
let timing={...defaultTiming};
const daysPerHour=()=>3600000/DAY_MS;
const worldDay=()=>Math.max(1,Math.floor((Date.now()-EPOCH)/DAY_MS)+1);
const seasons=['Printemps','Été','Automne','Hiver'];
const season=()=>seasons[Math.floor((worldDay()-1)/30)%4];
// Météo commune calculée par jour et saison, déterministe sans tables volumineuses.
function weather(day=worldDay()){
 const current=seasons[Math.floor((day-1)/30)%4];
 const v=Math.abs(Math.sin(day*12.9898+78.233)*43758.5453)%1;
 const kind=current==='Hiver'?(v<.43?'Neige':v<.64?'Vent':'Clair'):(v<.22?'Pluie':v<.32?'Vent':v<.37?'Orage':'Clair');
 return {kind,temperature:current==='Hiver'?-3:current==='Été'?24:current==='Automne'?11:15};
}

// V58.3 : heure de jeu serveur. Une journée du monde dure DAY_MS
// (30 minutes réelles) et l'horloge varie de 00:00 à 23:59.
function worldClock(){
 const now=Date.now(),elapsed=Math.max(0,now-EPOCH);
 const day=Math.max(1,Math.floor(elapsed/DAY_MS)+1);
 return {day,season:seasons[Math.floor((day-1)/30)%4],weather:weather(day),
  minuteOfDay:Math.min(1439,Math.floor(((elapsed%DAY_MS)/DAY_MS)*1440)),
  dayLengthMs:DAY_MS,serverTimeMs:now};
}
const professions=['sans métier','bûcheron','cueilleur','chasseur','tailleur de pierre','savant','pêcheur','éleveur','explorateur','porteur d’eau','colonisateur','forgeron','fondeur','mineur','combattant'];
const CULTURES=Object.freeze({
 myconid:{label:'Myconides',specialty:'cultivateur de spores',resource:'food',specialtyOutput:3,passiveJob:'cueilleur',passiveResource:'food'},
naga:{"label":"Nagas","specialty":"chercheur de gemmes","resource":"stone","specialtyOutput":3,"passiveJob":"tailleur de pierre","passiveResource":"stone"},penguin:{"label":"Hommes-pingouins","specialty":"pêcheur polaire","resource":"food","specialtyOutput":3,"passiveJob":"pêcheur","passiveResource":"food"},golem:{"label":"Golems","specialty":"sculpteur runique","resource":"knowledge","specialtyOutput":3,"passiveJob":"savant","passiveResource":"knowledge"},ant:{"label":"Hommes-fourmis","specialty":"ouvrière nourricière","resource":"food","specialtyOutput":3,"passiveJob":"cueilleur","passiveResource":"food"},

 human:{label:'Humains',specialty:'artisan polyvalent',resource:'wood',specialtyOutput:2,passiveJob:'cueilleur',passiveResource:'food'},
 dwarf:{label:'Nains',specialty:'mineur des profondeurs',resource:'stone',specialtyOutput:3,passiveJob:'tailleur de pierre',passiveResource:'stone'},
 elf:{label:'Elfes',specialty:'gardien des bois',resource:'wood',specialtyOutput:3,passiveJob:'bûcheron',passiveResource:'wood'},
 dragon:{label:'Draconiens',specialty:'érudit des flammes',resource:'knowledge',specialtyOutput:3,passiveJob:'savant',passiveResource:'knowledge'},
 orc:{label:'Orcs',specialty:'traqueur de guerre',resource:'food',specialtyOutput:4,passiveJob:'chasseur',passiveResource:'food'},
 tree:{label:'Peuple-arbre',specialty:'gardien des vergers',resource:'food',specialtyOutput:3,passiveJob:'cueilleur',passiveResource:'food'},
 mermaid:{label:'Sirènes',specialty:'pêcheur des récifs',resource:'food',specialtyOutput:3,passiveJob:'pêcheur',passiveResource:'food'},
 centaur:{label:'Centaures',specialty:'chasseur des plaines',resource:'food',specialtyOutput:3,passiveJob:'chasseur',passiveResource:'food'},
 toad:{label:'Hommes-crapauds',specialty:'pêcheur des marais',resource:'food',specialtyOutput:3,passiveJob:'pêcheur',passiveResource:'food'},
 troll:{label:'Trolls',specialty:'cueilleur des marais',resource:'food',specialtyOutput:3,passiveJob:'cueilleur',passiveResource:'food'},
 fairy:{label:'Fées',specialty:'herboriste féerique',resource:'food',specialtyOutput:3,passiveJob:'cueilleur',passiveResource:'food'}
});
function replacedJob(race){return race==='human'?'bûcheron':CULTURES[race]?.passiveJob}
function racialJob(race,job){return job===replacedJob(race)?CULTURES[race].specialty:job}
function baseRacialJob(race,job){return job===CULTURES[race]?.specialty?replacedJob(race):job}
function allowedJobs(race){return [...professions.filter(j=>j!==replacedJob(race)),CULTURES[race]?.specialty,...(race==='toad'?Object.keys(TOAD_JOBS):[])].filter(Boolean)}
async function normalizeRacialJobs(client,id,race){
 const next=CULTURES[race]?.specialty,base=replacedJob(race);
 if(!base||!next)return;
 const previousJobs=race==='toad'?[base,'pisciculteur']:[base];
 for(const old of previousJobs){
  await client.query("UPDATE origins_people SET job=CASE WHEN job=$2 THEN $3 ELSE job END,training_job=CASE WHEN training_job=$2 THEN $3 ELSE training_job END,apprentice_job=CASE WHEN apprentice_job=$2 THEN $3 ELSE apprentice_job END WHERE player_id=$1 AND (job=$2 OR training_job=$2 OR apprentice_job=$2)",[id,old,next]);
  await client.query("INSERT INTO origins_profession_xp(person_id,player_id,job,xp) SELECT person_id,player_id,$3,xp FROM origins_profession_xp WHERE player_id=$1 AND job=$2 ON CONFLICT(person_id,job) DO UPDATE SET xp=origins_profession_xp.xp+EXCLUDED.xp",[id,old,next]);
  await client.query("DELETE FROM origins_profession_xp WHERE player_id=$1 AND job=$2",[id,old]);
  await client.query("UPDATE origins_work_orders SET job=$3 WHERE player_id=$1 AND job=$2 AND completed_at IS NULL",[id,old,next]);
  await client.query("UPDATE origins_stranger_encounters SET job=$3 WHERE player_id=$1 AND job=$2 AND resolved_at IS NULL",[id,old,next]);
 }
}
const CULTURE_RESEARCH_COST=30;
const COLONIZER_TRAINING_DAYS=10, COLONIZER_RESIDENCY_DAYS=30;
const TRAINING_DAYS=3; // Une formation dure 3 jours de jeu (90 minutes réelles).
// Bonus effectifs, calculés côté serveur seulement. Une journée de jeu dure 30 minutes réelles.
const BUILDING_EFFECTS=Object.freeze({
 hatchery:'Niv. 1–2 : incubation 3 jours ; niv. 3–4 : 2 jours ; niv. 5 : 1 jour. Un gardien des œufs réduit la durée d’un jour (minimum 1) et favorise les pontes de trois œufs. Chaque niveau augmente les chances de ponte. Accueille 2 enfants par niveau (10 maximum par couvoir) ; croissance accélérée jusqu’à 16 ans.',fishpond:'Produit 3 nourritures par niveau et jour de jeu. Permet de former des pêcheurs des marais et augmente leur production, même sans port.',toxin_lab:'Forme les alchimistes et récolteurs de mucus. Chaque niveau accroît le rendement de mucus par récolteur (1 à 5 par jour). Les recettes de toxines se débloquent selon le niveau.',
 smelter:'Fonderie : un poste de fonte par niveau, jusqu’à cinq. Transforme minerais en lingots et or en monnaie.',
 chief:'Maison du chef : bâtiment fondateur. La première amélioration utilise la ressource rare de son peuple ; les suivantes nécessitent des ressources étrangères.',
 hut:'3 places de logement au niveau 1, puis +1 place par amélioration (jusqu’à 7 au niveau 5) ; les occupants récupèrent mieux leur énergie et sont protégés de la météo.',
 fire:'+2 énergie par habitant et par jour/foyer (2 foyers pris en compte).',
 farm:'Champ interactif : choisis une culture, arrose si nécessaire, attends la saison favorable et récolte manuellement.',
 gather:'+1 nourriture par jour et par zone de collecte (jusqu’à 5 zones).',
 sawmill:'+2 bois par jour et par scierie (jusqu’à 5) ; +1 bois/jour par bûcheron actif si au moins une scierie.',
 quarry:'⛏️ +4 pierres par niveau et par jour de jeu, même sans travailleur ; bonus de rendement des tailleurs de pierre et mineurs conservé.',
 store:'+80 bois, +60 pierre, +50 nourriture et +40 savoir stockables par réserve (5 réserves prises en compte).',
 work:'+1 savoir par jour pour chaque savant actif ; recherches chronométrées débloquant bâtiments, métiers, époques et bonus permanents.',
 guard:'+1 santé par habitant et par jour par tour (2 tours prises en compte).',
 palisade:'+1 santé par habitant et par jour si au moins une palissade existe.',
 port:'Débloque pêcheurs et pirogues ; +1 nourriture par pêcheur actif et par jour.',
 pen:'8 places au niveau 1 ; +4 places par niveau pour les enclos des fées.',
 library:'📚 Produit automatiquement 3 savoir par niveau et par jour de jeu, sans savant.',
 rain_collector:'🌧️ Récolte automatiquement 12 eau par niveau et jour de pluie ou d’orage, sans habitant. Ne produit rien par temps sec.',
 reservoir:'💧 +120 unités de stockage d’eau par réservoir (10 maximum). Un porteur d’eau actif remplit les réservoirs : 12 unités par jour de jeu avant bonus de compétence. L’eau est consommée par les habitants et les animaux.',
 rabbit_trap:'Capture de lapins au fil des jours. Un lapin reste dans le piège jusqu’à récupération ; piège déplaçable gratuitement quand il est vide.'
});
// V58.23 : technologies réellement jouables dans l'Atelier.
// Les coûts sont en ressources réelles ; la progression est persistée dans PostgreSQL.
const WORKSHOP_TECHS=Object.freeze([
 {id:'equipment_spyglass',name:'Optique — Longue-vue',icon:'🔭',tier:2,category:'Exploration',facility:'work',minutes:8,cost:{knowledge:35,wood:8,stone:6},requires:[],description:'Conception d’une longue-vue pour les explorateurs.',effect:'Rayon de découverte de 2 cases sur le trajet.'},
 {id:'equipment_binoculars',name:'Optique avancée — Jumelles',icon:'🔭',tier:3,category:'Exploration',facility:'work',minutes:12,cost:{knowledge:65,wood:12,stone:10},requires:['equipment_spyglass','equipment_bronze_work'],description:'Conception de jumelles pour les explorateurs.',effect:'Rayon de découverte de 3 cases sur le trajet.'},
 {id:'stone_tools',category:'Outils',tier:1,icon:'🪓',name:'Outils de pierre taillée',minutes:2,cost:{knowledge:8,wood:4,stone:3},requires:[],
  description:'Façonner de meilleurs outils pour la coupe du bois et l’extraction.',
  effect:'+1 bois/jour par bûcheron et +1 pierre/jour par tailleur de pierre actif.'},
 {id:'basketry',category:'Survie',tier:1,icon:'🧺',name:'Vannerie et paniers',minutes:2,cost:{knowledge:10,wood:5},requires:[],
  description:'Améliorer le ramassage et le transport des plantes.',
  effect:'+1 nourriture/jour par zone de collecte (5 zones maximum).'},
 {id:'pottery',category:'Survie',tier:1,icon:'🏺',name:'Poterie et récipients',minutes:3,cost:{knowledge:12,stone:4},requires:[],
  description:'Créer des jarres pour transporter l’eau plus efficacement.',
  effect:'+2 eau/jour par porteur d’eau actif.'},
 {id:'herbalism',category:'Santé',tier:1,icon:'🌿',name:'Plantes médicinales',minutes:3,cost:{knowledge:16,food:4},requires:[],
  description:'Identifier les plantes médicinales pour soigner les blessures.',
  effect:'+1 santé par habitant et par jour de jeu.'},
 {id:'carpentry',category:'Outils',tier:2,icon:'🪚',name:'Charpenterie',minutes:5,cost:{knowledge:22,wood:12},requires:['stone_tools'],
  description:'Construire des outils et des assemblages en bois plus précis.',
  effect:'+1 bois/jour par scierie (5 scieries maximum).'},
 {id:'masonry',category:'Outils',tier:2,icon:'🧱',name:'Maçonnerie',minutes:5,cost:{knowledge:24,stone:10},requires:['stone_tools'],
  description:'Améliorer la découpe et le façonnage de la pierre.',
  effect:'+2 pierre/jour par tailleur de pierre ou mineur des profondeurs actif.'},
 {id:'irrigation',category:'Agriculture',tier:2,icon:'💧',name:'Irrigation des cultures',minutes:6,cost:{knowledge:26,wood:8,stone:5},requires:['pottery'],
  description:'Canaliser l’eau pour améliorer les récoltes des champs.',
  effect:'+3 nourriture à chaque récolte mûre des champs.'},
 {id:'animal_care',category:'Élevage',tier:2,icon:'🐄',name:'Soins des troupeaux',minutes:6,cost:{knowledge:28,food:8},requires:['herbalism'],
  description:'Comprendre les besoins des vaches après la naissance de leurs veaux.',
  effect:'+1 lait par vache en lactation et par jour de jeu, si l’éleveur est actif.'},
 {id:'writing',category:'Savoir',tier:2,icon:'📜',name:'Écriture primitive',minutes:6,cost:{knowledge:26,wood:8},requires:['basketry'],
  description:'Conserver les découvertes pour accélérer les études.',
  effect:'+1 savoir/jour par savant actif.'},
 {id:'aqueducts',category:'Hydraulique',tier:3,icon:'🚰',name:'Canalisations et aqueducs',minutes:8,cost:{knowledge:50,wood:12,stone:16},requires:['irrigation'],
  description:'Optimiser l’acheminement de l’eau jusqu’aux réservoirs.',
  effect:'+4 eau/jour supplémentaires par porteur d’eau actif.'},
 {id:'rotation',category:'Agriculture',tier:3,icon:'🌾',name:'Rotation des cultures',minutes:8,cost:{knowledge:55,food:12},requires:['irrigation'],
  description:'Préserver les sols et améliorer les rendements des récoltes.',
  effect:'+4 nourriture à chaque récolte mûre, en plus de l’irrigation.'},
 {id:'advanced_tools',category:'Outils',tier:3,icon:'⚒️',name:'Outillage perfectionné',minutes:10,cost:{knowledge:65,wood:16,stone:18},requires:['carpentry','masonry'],
  description:'Mettre au point des outils plus solides et efficaces.',
  effect:'+1 bois/jour par bûcheron et +2 pierre/jour par tailleur actif.'},
 {id:'archives',category:'Savoir',tier:3,icon:'📚',name:'Archives et méthodes',minutes:10,cost:{knowledge:70,wood:12},requires:['writing'],
  description:'Classer les observations scientifiques et préserver les connaissances.',
  effect:'+2 savoir/jour supplémentaires par savant actif.'},
 {id:'healing',category:'Santé',tier:3,icon:'❤️',name:'Soins organisés',minutes:8,cost:{knowledge:55,food:10},requires:['herbalism'],
  description:'Organiser les soins des habitants dans toute la tribu.',
  effect:'+1 santé par habitant et par jour de jeu, en plus des plantes médicinales.'},
 {"id":"work_organization","category":"Organisation du travail","tier":1,"icon":"👥","name":"Organisation du travail","minutes":4,"cost":{"knowledge":22},"requires":[],"description":"Organiser davantage de missions de terrain en parallèle.","effect":"5 missions de travail simultanées maximum."},
 {"id":"work_division","category":"Organisation du travail","tier":2,"icon":"👥","name":"Division du travail","minutes":7,"cost":{"knowledge":45},"requires":["work_organization"],"description":"Organiser davantage de missions de terrain en parallèle.","effect":"8 missions de travail simultanées maximum."},
 {"id":"team_management","category":"Organisation du travail","tier":3,"icon":"👥","name":"Gestion des équipes","minutes":11,"cost":{"knowledge":90},"requires":["work_division"],"description":"Organiser davantage de missions de terrain en parallèle.","effect":"12 missions de travail simultanées maximum."},
 {"id":"advanced_coordination","category":"Organisation du travail","tier":4,"icon":"👥","name":"Coordination avancée","minutes":18,"cost":{"knowledge":180},"requires":["team_management"],"description":"Organiser davantage de missions de terrain en parallèle.","effect":"20 missions de travail simultanées maximum."},
 {"id":"territorial_administration","category":"Organisation du travail","tier":5,"icon":"👥","name":"Administration territoriale","minutes":28,"cost":{"knowledge":320},"requires":["advanced_coordination"],"description":"Organiser davantage de missions de terrain en parallèle.","effect":"30 missions de travail simultanées maximum."},
 ...[{"id":"equipment_stone_axe","name":"Hache de pierre","icon":"🪓","tier":1,"category":"Outillage","facility":"work","minutes":5,"cost":{"knowledge":12,"wood":4,"stone":3},"requires":[],"description":"Recherche de conception : Hache de pierre.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_stone_spear","name":"Lance de pierre","icon":"🗡️","tier":1,"category":"Armement","facility":"work","minutes":5,"cost":{"knowledge":15,"wood":5,"stone":4},"requires":[],"description":"Recherche de conception : Lance de pierre.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_arrows","name":"Flèches","icon":"🏹","tier":1,"category":"Armement","facility":"work","minutes":5,"cost":{"knowledge":15,"wood":5,"stone":3},"requires":[],"description":"Recherche de conception : Flèches.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_bow","name":"Arc","icon":"🏹","tier":2,"category":"Armement","facility":"work","minutes":7,"cost":{"knowledge":28,"wood":10,"stone":3},"requires":["equipment_arrows"],"description":"Recherche de conception : Arc.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_stone_pick","name":"Pioche de pierre","icon":"⛏️","tier":2,"category":"Outillage","facility":"work","minutes":7,"cost":{"knowledge":25,"wood":6,"stone":8},"requires":["equipment_stone_axe"],"description":"Recherche de conception : Pioche de pierre.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_shield","name":"Bouclier","icon":"🛡️","tier":2,"category":"Armement","facility":"work","minutes":7,"cost":{"knowledge":30,"wood":12,"stone":4},"requires":["equipment_stone_spear"],"description":"Recherche de conception : Bouclier.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_bronze_work","name":"Métallurgie du bronze","icon":"⚒️","tier":3,"category":"Outillage","facility":"work","minutes":9,"cost":{"knowledge":55,"wood":12,"stone":15},"requires":["advanced_tools"],"description":"Recherche de conception : Métallurgie du bronze.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_bronze_sword","name":"Épée de bronze","icon":"⚔️","tier":3,"category":"Armement","facility":"work","minutes":9,"cost":{"knowledge":65,"wood":10,"stone":20},"requires":["equipment_bronze_work"],"description":"Recherche de conception : Épée de bronze.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_iron_work","name":"Métallurgie du fer","icon":"⚒️","tier":4,"category":"Outillage","facility":"work","minutes":11,"cost":{"knowledge":90,"wood":20,"stone":25},"requires":["equipment_bronze_work"],"description":"Recherche de conception : Métallurgie du fer.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_iron_sword","name":"Épée de fer","icon":"⚔️","tier":4,"category":"Armement","facility":"work","minutes":11,"cost":{"knowledge":105,"wood":20,"stone":30},"requires":["equipment_iron_work","equipment_bronze_sword"],"description":"Recherche de conception : Épée de fer.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."},{"id":"equipment_armor","name":"Armure","icon":"🛡️","tier":5,"category":"Armement","facility":"work","minutes":13,"cost":{"knowledge":130,"wood":25,"stone":35},"requires":["equipment_iron_work","equipment_shield"],"description":"Recherche de conception : Armure.","effect":"Plan maîtrisé ; fabrication disponible à l’atelier."}],
 ...EXTENDED_TECHS,
 {id:'equipment_enchantment',name:'Enchantement féerique',icon:'✨',tier:2,category:'Enchantement',facility:'work',minutes:8,cost:{knowledge:35,wood:8,stone:5},requires:['equipment_stone_axe'],description:'Apprends à infuser les équipements avec de l’essence féerique.',effect:'Débloque cinq niveaux d’enchantement.'},
 {id:'equipment_dragon_fire',name:'Maîtrise du feu draconique',icon:'🔥',tier:2,category:'Métallurgie',facility:'work',minutes:8,cost:{knowledge:35,dragon_fire:3},requires:['equipment_bronze_work'],description:'Apprends à utiliser les cristaux de feu comme combustible de fonderie.',effect:'Permet la fonte sans bois avec un cristal.'},
 {id:'equipment_mermaid_trident',name:'Trident des récifs',icon:'🔱',tier:2,category:'Armement',facility:'work',minutes:8,cost:{knowledge:30,mermaid_scale:3},requires:['equipment_stone_spear'],description:'Étudie les écailles des Sirènes.',effect:'Débloque le trident des récifs.'},
 {id:'equipment_naga_blade',name:'Lame venimeuse',icon:'🐍',tier:2,category:'Armement',facility:'work',minutes:8,cost:{knowledge:30,naga_venom:3},requires:['equipment_bronze_work'],description:'Maîtrise les propriétés du venin naga dans la forge.',effect:'Débloque la lame venimeuse.'},
 {id:'equipment_mermaid_net',name:'Filet des marées',icon:'🌊',tier:2,category:'Outillage',facility:'work',minutes:8,cost:{knowledge:25,mermaid_scale:2},requires:['equipment_stone_axe'],description:'Apprends à renforcer les filets avec des écailles.',effect:'Débloque le filet des marées.'},
 {"id":"rare_human_parchment","name":"Archives des guildes","icon":"📜","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"human_parchment":6},"requires":["writing"],"description":"Étudie parchemin des guildes pour exploiter son potentiel.","effect":"+2 savoir par savant actif et par jour"},
 {"id":"rare_dwarf_rune","name":"Runes de précision","icon":"⚒️","tier":2,"category":"Savoirs interculturels","facility":"work","minutes":10,"cost":{"knowledge":35,"dwarf_rune":6},"requires":["equipment_bronze_work"],"description":"Étudie rune de forge pour exploiter son potentiel.","effect":"−10 % de durée de fabrication"},
 {"id":"rare_elf_heartwood","name":"Sylviculture fine","icon":"🌿","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"elf_heartwood":6},"requires":["carpentry"],"description":"Étudie bois de cœur elfique pour exploiter son potentiel.","effect":"+2 bois par bûcheron actif et par jour"},
 {"id":"rare_orc_fang","name":"Pistage des clans","icon":"🦷","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"orc_fang":6},"requires":["basketry"],"description":"Étudie croc orc pour exploiter son potentiel.","effect":"+2 nourriture par chasseur actif et par jour"},
 {"id":"rare_troll_resin","name":"Baumes régénérants","icon":"🪨","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"troll_resin":6},"requires":["herbalism"],"description":"Étudie résine régénérante pour exploiter son potentiel.","effect":"+2 récupération de santé par jour"},
 {"id":"rare_tree_sap","name":"Vergers vivants","icon":"🌳","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"tree_sap":6},"requires":["basketry"],"description":"Étudie sève ancestrale pour exploiter son potentiel.","effect":"+2 nourriture par cueilleur actif et par jour"},
 {"id":"rare_toad_mucus","name":"Filtration amphibienne","icon":"🐸","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"toad_mucus":6},"requires":["pottery"],"description":"Étudie gel filtrant amphibien pour exploiter son potentiel.","effect":"+3 eau par porteur actif et par jour"},
 {"id":"rare_centaur_hair","name":"Soins des troupeaux","icon":"🐎","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"centaur_hair":6},"requires":["animal_care"],"description":"Étudie crin des steppes pour exploiter son potentiel.","effect":"+1 lait par vache en lactation et par jour"},
 {"id":"rare_penguin_ice","name":"Conservation polaire","icon":"❄️","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"penguin_ice":6},"requires":["food_preservation"],"description":"Étudie cristal de givre pour exploiter son potentiel.","effect":"+60 capacité de stockage alimentaire"},
 {"id":"rare_golem_core","name":"Taille des monolithes","icon":"🗿","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"golem_core":6},"requires":["masonry"],"description":"Étudie fragment de cœur minéral pour exploiter son potentiel.","effect":"+2 pierre par tailleur actif et par jour"},
 {"id":"rare_ant_chitin","name":"Assemblage collectif","icon":"🐜","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"ant_chitin":6},"requires":["carpentry"],"description":"Étudie chitine renforcée pour exploiter son potentiel.","effect":"−10 % de durée de construction"},
 {"id":"rare_myconid_spore","name":"Symbiose des cultures","icon":"🍄","tier":2,"category":"Savoirs interculturels","facility":"chief","minutes":10,"cost":{"knowledge":35,"myconid_spore":6},"requires":["irrigation"],"description":"Étudie spore fertile pour exploiter son potentiel.","effect":"+3 nourriture par récolte"},
 ...RACIAL_TECHS
]);
const WORKSHOP_BY_ID=new Map(WORKSHOP_TECHS.map(t=>[t.id,t]));
const WORKSHOP_CATALOG=Object.freeze(WORKSHOP_TECHS.map(t=>({...t,requiredBuildingLevel:Math.max(1,Math.min(5,Number(t.tier)||1)),unlocks:describeUnlocks(t.id)})));
async function requireDiscoveredTech(client,playerId,kind,mapping){
 const required=mapping[kind];if(!required)return;
 const result=await client.query('SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND tech_id=$2 AND completed_at IS NOT NULL',[playerId,required]);
 if(!result.rowCount)throw Object.assign(Error('🔒 Débloque « '+(WORKSHOP_BY_ID.get(required)?.name||required)+' » dans le centre de civilisation avant de continuer.'),{status:409});
}

const activeWorkshopTechs=async(client,playerId)=>new Set(
 (await client.query('SELECT tech_id FROM origins_workshop_research WHERE player_id=$1 AND completed_at IS NOT NULL',[playerId]))
  .rows.map(r=>r.tech_id));
async function civilizationIds(client,id){
 const rows=(await client.query(`SELECT p.id FROM origins_players p WHERE p.id=$1 OR (NOT p.admin_test AND p.id IN (SELECT v.village_id FROM origins_account_villages v JOIN origins_account_villages own ON own.account_id=v.account_id JOIN origins_players src ON src.id=own.village_id WHERE own.village_id=$1 AND NOT src.admin_test)) ORDER BY p.id`,[id])).rows;
 return rows.map(p=>p.id);
}
async function shareCivilizationResearch(client,id){
 const ids=await civilizationIds(client,id);if(ids.length<2)return;
 await client.query(`INSERT INTO origins_workshop_research(player_id,tech_id,started_at,duration_ms,completed_at)
 SELECT dest.id,src.tech_id,MIN(src.started_at),1,MIN(src.completed_at) FROM unnest(ARRAY[$2::bigint]) dest(id) CROSS JOIN origins_workshop_research src WHERE src.player_id=ANY($1::bigint[]) AND src.completed_at IS NOT NULL GROUP BY dest.id,src.tech_id ON CONFLICT(player_id,tech_id) DO NOTHING`,[ids,id]);
 await client.query(`UPDATE origins_players SET heritage_researched=heritage_researched OR flags.h, navigation_researched=navigation_researched OR flags.n FROM (SELECT bool_or(heritage_researched) h,bool_or(navigation_researched) n FROM origins_players WHERE id=ANY($1::bigint[])) flags WHERE id=$2`,[ids,id]);
}
async function finishWorkshopResearch(client,playerId){
 const finished=(await client.query(`UPDATE origins_workshop_research
  SET completed_at=started_at+(duration_ms*interval '1 millisecond')
  WHERE player_id=$1 AND completed_at IS NULL
   AND started_at+(duration_ms*interval '1 millisecond')<=now()
  RETURNING tech_id,scholar_id`,[playerId])).rows;
 for(const r of finished){
  const tech=WORKSHOP_BY_ID.get(r.tech_id);
  if(!tech)continue;
  if(r.scholar_id){
   const scholar=(await client.query("SELECT name,job FROM origins_people WHERE id=$1 AND player_id=$2",[r.scholar_id,playerId])).rows[0];
   if(['savant','érudit des flammes','sculpteur runique'].includes(scholar?.job))
    await grantProfessionXp(client,playerId,r.scholar_id,scholar.job,30+Math.round(tech.cost.knowledge/2),scholar.name);
  }
  await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',
   [playerId,'research','📚 Recherche terminée : '+tech.name+'. '+tech.effect,worldDay()]);
 }
}

// Stockage équilibré V58 : progressif, distinct par catégorie.
const RESOURCE_CAP_BASE=Object.freeze({wood:160,stone:120,food:100,knowledge:80});
const RESOURCE_CAP_STORE=Object.freeze({wood:80,stone:60,food:50,knowledge:40});
// Réserve commune initiale : assez pour démarrer, mais un réservoir reste utile.
const BASE_WATER_CAP=24;
const STARTER_WATER=BASE_WATER_CAP+120;
function resourceCaps(stores){
 const count=Math.max(0,Math.min(5,Math.trunc(Number(stores)||0)));
 return Object.fromEntries(Object.keys(RESOURCE_CAP_BASE).map(key=>[
  key,RESOURCE_CAP_BASE[key]+RESOURCE_CAP_STORE[key]*count
 ]));
}
function workMissionCapacity(techs){return techs.has('territorial_administration')?30:techs.has('advanced_coordination')?20:techs.has('team_management')?12:techs.has('work_division')?8:techs.has('work_organization')?5:3;}
function bonusForBuildings(counts,techs=new Set(),levelExtra={}){
 const extra=k=>Math.max(0,Number(levelExtra[k]||0));
 const n=k=>Math.max(0,Number(counts[k]||0));
 const has=id=>techs.has(id);
 return applyRacialBonuses({
  workMissionCapacity:workMissionCapacity(techs),
  passive:{wood:(2+(has('carpentry')?1:0)+(has('timber_frames')?2:0))*Math.min(n('sawmill'),5)+extra('sawmill'),
   food:(1+(has('basketry')?1:0)+(has('intensive_farming')?1:0))*Math.min(n('gather'),5)+extra('gather')+3*(n('fishpond')+extra('fishpond')),stone:4*(n('quarry')+extra('quarry')),knowledge:3*(n('library')+extra('library'))},
  storageCaps:{...Object.fromEntries(Object.entries(resourceCaps(n('store'))).map(([k,v])=>[k,v+extra('store')*RESOURCE_CAP_STORE[k]+({wood:(has('stone_warehouses')?40:0)+(has('trade_routes')?30:0)+(has('trade_hubs')?80:0)+(has('wood_yards')?30:0),stone:(has('stone_warehouses')?35:0)+(has('trade_routes')?30:0)+(has('trade_hubs')?80:0)+(has('stone_yards')?25:0),food:(has('rare_penguin_ice')?60:0)+(has('food_preservation')?35:0)+(has('grain_silos')?70:0)+(has('trade_routes')?30:0)+(has('trade_hubs')?80:0)+(has('smokehouses')?40:0),knowledge:(has('knowledge_centers')?50:0)+(has('trade_hubs')?50:0)+(has('field_notebooks')?40:0)+(has('great_library')?100:0)}[k]||0)])),water:BASE_WATER_CAP+Math.min(10,n('reservoir'))*120+extra('reservoir')*120+(has('wells')?60:0)+(has('water_distribution')?150:0)+(has('water_engineering')?200:0)+(has('water_jars')?40:0)+(has('deep_reserves')?100:0)},
  storageCap:resourceCaps(n('store')).wood+extra('store')*RESOURCE_CAP_STORE.wood+(has('stone_warehouses')?40:0)+(has('trade_routes')?30:0)+(has('trade_hubs')?80:0)+(has('wood_yards')?30:0), // compatibilité anciens clients

  dailyEnergy:2*Math.min(n('fire'),2)+extra('fire')+(has('weaving')?1:0)+(has('public_health')?1:0)+(has('rest_shelters')?1:0),
  dailyHealth:(has('rare_troll_resin')?2:0)+Math.min(n('guard'),2)+extra('guard')+(n('palisade')>0?1:0)+(has('herbalism')?1:0)+(has('healing')?1:0)+(has('water_filters')?1:0)+(has('herbal_remedies')?2:0)+(has('public_health')?2:0),
  workerBonus:{
   woodcutter:(has('rare_elf_heartwood')?2:0)+(n('sawmill')>0?1:0)+(has('stone_tools')?1:0)+(has('advanced_tools')?1:0)+(has('master_craftsmen')?2:0)+(has('forest_management')?1:0),
   stonecutter:(has('rare_golem_core')?2:0)+2*Math.min(3,n('quarry'))+extra('quarry')+(has('stone_tools')?1:0)+(has('masonry')?2:0)+(has('advanced_tools')?2:0)+(has('stone_cutting')?2:0)+(has('master_craftsmen')?2:0),
   scholar:(has('rare_human_parchment')?2:0)+(n('work')>0?1:0)+extra('work')+(has('writing')?1:0)+(has('archives')?2:0)+(has('observations')?1:0)+(has('scribal_schools')?2:0)+(has('knowledge_centers')?3:0)+(has('field_notebooks')?1:0)+(has('great_library')?2:0),
   fisher:(n('port')>0?1:0)+(has('fishing_nets')?2:0)+(has('maritime_fishing')?3:0),
   hunter:has('rare_orc_fang')?2:0,gatherer:has('rare_tree_sap')?2:0,
   watercarrier:(has('rare_toad_mucus')?3:0)+(has('pottery')?2:0)+(has('aqueducts')?4:0)+(has('wells')?2:0)+(has('water_distribution')?3:0)+(has('water_engineering')?5:0)
  },
  cropYieldBonus:(has('rare_myconid_spore')?3:0)+(has('irrigation')?3:0)+(has('rotation')?4:0)+(has('seed_selection')?2:0)+(has('field_terraces')?3:0)+(has('intensive_farming')?5:0)+(has('orchard_tools')?2:0),
  milkYieldBonus:(has('rare_centaur_hair')?1:0)+(has('animal_care')?1:0)+(has('herd_selection')?1:0)+(has('pasture_management')?1:0)+(has('organized_livestock')?2:0),
  animalCapacity:n('pen')*8
 },techs);
}

async function playerStorageCaps(client,playerId){
 const rows=(await client.query(`SELECT kind,COUNT(*)::int AS n,
   COALESCE(SUM(GREATEST(0,level-1)),0)::int AS upgrades
   FROM origins_buildings WHERE player_id=$1 AND kind IN ('store','reservoir') GROUP BY kind`,[playerId])).rows;
 const counts=Object.fromEntries(rows.map(row=>[row.kind,row.n]));
 const levels=Object.fromEntries(rows.map(row=>[row.kind,row.upgrades]));
 return bonusForBuildings(counts,await activeWorkshopTechs(client,playerId),levels).storageCaps;
}

// V58.9 : une journée de jeu dure 30 minutes réelles ; la saison change tous les 30 jours.
const BASIC_CROPS=Object.freeze({
 wheat:{name:'Blé',icon:'🌾',seasons:['Printemps','Été'],days:3,seedCost:2,yield:17},
 carrot:{name:'Carottes',icon:'🥕',seasons:['Printemps','Automne'],days:2,seedCost:2,yield:11},
 potato:{name:'Pommes de terre',icon:'🥔',seasons:['Printemps','Été','Automne'],days:4,seedCost:3,yield:23},
 cabbage:{name:'Choux',icon:'🥬',seasons:['Automne','Hiver'],days:3,seedCost:2,yield:15}
});
const MYCONID_CROPS=Object.freeze({
 ...BASIC_CROPS,
 oyster:{name:'Pleurotes',icon:'🍄',seasons:['Printemps','Automne','Hiver'],days:3,seedCost:3,yield:18},
 glowcap:{name:'Champignons-lanternes',icon:'🍄',seasons:['Printemps','Été','Automne'],days:4,seedCost:4,yield:25},
 morel:{name:'Morilles',icon:'🍄',seasons:['Printemps','Automne'],days:2,seedCost:3,yield:12}
});
const FAIRY_CROPS=Object.freeze({
 ...BASIC_CROPS,
 lettuce:{name:'Laitue',icon:'🥬',seasons:['Printemps','Automne'],days:2,seedCost:2,yield:10},
 radish:{name:'Radis',icon:'🌱',seasons:['Printemps','Automne'],days:2,seedCost:2,yield:12},
 beet:{name:'Betterave',icon:'🌱',seasons:['Été','Automne'],days:3,seedCost:2,yield:16},
 turnip:{name:'Navet',icon:'🌱',seasons:['Automne','Hiver'],days:3,seedCost:2,yield:15},
 onion:{name:'Oignon',icon:'🧅',seasons:['Printemps','Été'],days:3,seedCost:2,yield:16},
 corn:{name:'Maïs',icon:'🌽',seasons:['Été','Automne'],days:4,seedCost:3,yield:25},
 strawberry:{name:'Fraise',icon:'🍓',seasons:['Printemps','Été'],days:3,seedCost:3,yield:17},
 blueberry:{name:'Myrtille',icon:'🫐',seasons:['Été','Automne'],days:3,seedCost:3,yield:18},
 raspberry:{name:'Framboise',icon:'🍓',seasons:['Printemps','Été'],days:3,seedCost:3,yield:18},
 blackberry:{name:'Mûre',icon:'🫐',seasons:['Été','Automne'],days:3,seedCost:3,yield:19},
 apple:{name:'Pomme',icon:'🍎',seasons:['Été','Automne'],days:4,seedCost:3,yield:23},
 pear:{name:'Poire',icon:'🍐',seasons:['Été','Automne'],days:4,seedCost:3,yield:22},
 cherry:{name:'Cerise',icon:'🍒',seasons:['Printemps','Été'],days:3,seedCost:3,yield:19},
 plum:{name:'Prune',icon:'🍑',seasons:['Été','Automne'],days:4,seedCost:3,yield:22},
 peach:{name:'Pêche',icon:'🍑',seasons:['Printemps','Été'],days:4,seedCost:3,yield:24},
 grape:{name:'Raisin',icon:'🍇',seasons:['Été','Automne'],days:4,seedCost:3,yield:24}
});
const CROPS=Object.freeze({...FAIRY_CROPS,...MYCONID_CROPS});
const farmSlotCount=(race,level)=>race==='fairy'?Math.max(1,Math.min(5,Math.trunc(Number(level))||1)):1;
const validFarmSlot=slot=>Number.isSafeInteger(slot)&&slot>=1&&slot<=5;
const seasonOfDay=day=>seasons[Math.floor((Math.max(1,day)-1)/30)%4];
const irrigatedOn=(day,wateredDay)=>Number(wateredDay)===day||['Pluie','Orage'].includes(weather(day).kind);
async function advanceFarmPlots(client,playerId,race){
 const today=worldDay(),maxSlots=farmSlotCount(race,5);
 await client.query(`INSERT INTO origins_farm_plots(building_id,player_id,last_tick_day,slot)
   SELECT b.id,b.player_id,$2,slots.slot FROM origins_buildings b
   CROSS JOIN LATERAL generate_series(1,LEAST($3,GREATEST(1,b.level))) AS slots(slot)
   WHERE b.player_id=$1 AND b.kind='farm' ON CONFLICT(building_id,slot) DO NOTHING`,[playerId,today,maxSlots]);
 const rows=(await client.query(`SELECT f.*,b.x,b.y,b.custom_name,b.level FROM origins_farm_plots f
   JOIN origins_buildings b ON b.id=f.building_id
   WHERE f.player_id=$1 AND f.slot<=LEAST($2,GREATEST(1,b.level))
   ORDER BY f.building_id,f.slot FOR UPDATE OF f`,[playerId,maxSlots])).rows;
 for(const p of rows){
  if(!p.crop||!CROPS[p.crop])continue;
  const crop=CROPS[p.crop];
  let progress=Number(p.progress),last=Number(p.last_tick_day);
  if(progress<crop.days){
   const start=Math.max(last+1,Number(p.planted_day||today)+1,today-13);
   for(let d=start;d<=today;d++){
    const growingDay=d-1;
    if(crop.seasons.includes(seasonOfDay(growingDay))&&irrigatedOn(growingDay,p.watered_day))
      progress=Math.min(crop.days,progress+1);
   }
  }
  if(progress!==Number(p.progress)||last!==today)
   await client.query('UPDATE origins_farm_plots SET progress=$2,last_tick_day=$3 WHERE building_id=$1 AND slot=$4',[p.building_id,progress,today,p.slot]);
  p.progress=progress;p.last_tick_day=today;
 }
 return rows.map(p=>({...p,ready:Number(p.progress)>=CROPS[p.crop]?.days&&Boolean(p.crop)}));
}
const EXPEDITION_MS_PER_TILE=45*1000; // 45 secondes par parcelle à l'aller ET au retour.
const production={'alchimiste des marais':'knowledge','bûcheron':'wood','cueilleur':'food','chasseur':'food','tailleur de pierre':'stone','savant':'knowledge','pêcheur':'food','porteur d’eau':'water'};

const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const nameOk=s=>typeof s==='string'&&s.trim().length>=2&&s.trim().length<=24&&/^[\p{L}\p{N} '-]+$/u.test(s.trim());
const legacyShoreCells=new Set();
function worldRegion(x,y,legacy=false){
 const cellX=x,cellY=y,scale=2048/WORLD;x*=scale;y*=scale;
 const warpX=x+55*Math.sin(y*.013)+22*Math.sin(y*.037),warpY=y+55*Math.sin(x*.011)+22*Math.cos(x*.033);
 const continent=Math.sin(warpX*.0041)+.72*Math.cos(warpY*.0053)+.46*Math.sin((warpX+warpY)*.0081);
 if(continent<-.72)return 'water';
 const river=Math.abs(Math.sin(warpX*.021+Math.sin(warpY*.009)*2.1));
 if(river<.035)return 'water';
 if(!legacy&&!legacyShoreCells.has(cellY*WORLD+cellX)&&newWaterway(x,y,continent,warpX,warpY))return 'water';
 const climate=1-Math.abs(y-1024)/1024+.10*Math.sin(x*.009);
 const ridge=Math.sin(warpX*.018)+Math.cos(warpY*.016);
 const wet=Math.sin(warpX*.0087-warpY*.0063)+Math.cos(warpY*.011);
 const magic=Math.sin(warpX*.006+warpY*.003)+Math.cos(warpY*.007-warpX*.003);
 if(climate<.24)return ridge>.5?'snowrock':'tundra';
 if(ridge>1.15)return climate<.43?'snowrock':'highland';
 if(climate>.69&&wet<-.55)return wet<-1.05?'desert':'drygrass';
 if(wet>1.10)return 'marsh';
 if(magic>1.20&&climate>.35&&wet>-.45)return 'enchanted';
 if(wet>.12)return climate<.43?'pine':wet>.78?'rainforest':'forest';
 if(ridge>.55)return 'rock';
 return wet<-.35?'drygrass':'grass';
}
function biome(x,y){return worldRegion(x,y)}
async function preserveExistingShorelines(){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(51003151)');
  await client.query(`CREATE TABLE IF NOT EXISTS origins_world_shoreline (
   release TEXT PRIMARY KEY, cells INTEGER[] NOT NULL
  )`);
  let saved=(await client.query('SELECT cells FROM origins_world_shoreline WHERE release=$1',[HYDROLOGY_RELEASE])).rows[0];
  if(!saved){
   const {rows}=await client.query(`SELECT x,y,7 AS radius FROM origins_players
    UNION SELECT x,y,7 FROM origins_secondary_cities
    UNION SELECT x,y,4 FROM origins_buildings
    UNION SELECT x,y,4 FROM origins_construction_sites WHERE completed_at IS NULL
    UNION SELECT x,y,1 FROM origins_work_orders WHERE completed_at IS NULL`);
   const protectedCells=new Set();
   for(const {x,y,radius} of rows){
    for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
     const px=x+dx,py=y+dy;
     if(!validateCoord(px,py))continue;
     if(worldRegion(px,py,true)!=='water'&&worldRegion(px,py)==='water')protectedCells.add(py*WORLD+px);
    }
   }
   saved={cells:[...protectedCells]};
   await client.query('INSERT INTO origins_world_shoreline(release,cells) VALUES($1,$2)',[HYDROLOGY_RELEASE,saved.cells]);
  }
  await client.query('COMMIT');
  for(const cell of saved.cells)legacyShoreCells.add(cell);
 }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
}
function terrain(x,y){const b=biome(x,y);return b==='water'?'water':['forest','pine','rainforest','scrub','enchanted'].includes(b)?'forest':['rock','highland','snowrock'].includes(b)?'rock':'grass'}
// V58.20 : l'ancien terrain n'avait qu'un biome « eau ».
// Classification déterministe par étendue locale, sans modifier la carte existante.
function waterSourceInfo(x,y){
 if(!validateCoord(x,y)||terrain(x,y)!=='water')return null;
 let near=0,wide=0;
 // Un rayon plus large reconnaît aussi les côtes des grandes zones maritimes.
 for(let dy=-6;dy<=6;dy++)for(let dx=-6;dx<=6;dx++){
  const xx=x+dx,yy=y+dy;
  if(validateCoord(xx,yy)&&terrain(xx,yy)==='water'){
   wide++;if(Math.abs(dx)<=2&&Math.abs(dy)<=2)near++;
  }
 }
 const type=wide>=82?'sea':near<=15?'river':'pond';
 const label=type==='sea'?'mer':type==='river'?'rivière':'plan d’eau';
 const shore=[[1,0],[-1,0],[0,1],[0,-1]]
  .some(([dx,dy])=>validateCoord(x+dx,y+dy)&&terrain(x+dx,y+dy)!=='water');
 return {type,label,saltwater:type==='sea',shore,yield:15,woodCost:type==='sea'?2:0};
}
// Tous les nouveaux villages apparaissent à portée d'une berge d'eau douce déjà révélée.
// Les cases à quatre pas du centre sont comprises dans les découvertes de départ (rayon 5).
function aquaticRace(race){return race==='mermaid'}
function vitalSourceInfo(x,y,race){
 const source=waterSourceInfo(x,y);
 if(!aquaticRace(race))return source;
 if(!source||naturalKind(x,y,race)||naturalNoise(x,y)<.34)return null;
 return {...source,type:'coral',label:'Récif de corail',saltwater:false,shore:true,woodCost:0,yield:15};
}
function raceTerrainAllowed(race,x,y){if(race==='toad'&&terrain(x,y)==='water')return Boolean(waterSourceInfo(x,y)?.shore);return (terrain(x,y)==='water')===aquaticRace(race)}
const SPAWN_BIOMES={human:['grass'],dwarf:['highland','rock'],elf:['forest','rainforest'],dragon:['rock','highland'],orc:['drygrass','grass'],fairy:['enchanted'],troll:['marsh','highland'],tree:['forest','rainforest'],toad:['marsh'],mermaid:['water'],centaur:['grass','drygrass'],naga:['desert','drygrass'],penguin:['tundra','snowrock'],golem:['highland','rock'],ant:['grass','drygrass','forest'],myconid:['rainforest','marsh','enchanted']};
function preferredRaceBiome(race,x,y){return (SPAWN_BIOMES[race]||SPAWN_BIOMES.human).includes(biome(x,y))}
function spawnCandidate(count,i,race){
 const salt=Object.keys(SPAWN_BIOMES).indexOf(race)+1;
 const f=v=>v-Math.floor(v);
 return [Math.floor(12+(WORLD-24)*f((i+count*17+salt*101+1)*.618033988749895)),Math.floor(12+(WORLD-24)*f((i+count*31+salt*173+1)*.754877666246693))];
}
function aquaticStart(x,y){if(terrain(x,y)!=='water')return false;let count=0;for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++)if(dx*dx+dy*dy<=25&&terrain(x+dx,y+dy)==='water')count++;return count>=35}
function hasNearbyFreshWater(x,y){
 for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
  if(dx*dx+dy*dy>16)continue;
  const source=waterSourceInfo(x+dx,y+dy);
  if(source&&source.shore&&!source.saltwater)return true;
 }
 return false;
}
// Place the free starter reservoir on revealed land without overlapping existing buildings.
async function placeStarterReservoir(client,playerId,x,y,race,kind='reservoir'){
 const nearby=(await client.query(`SELECT b.x,b.y,b.kind,b.rotation,p.race FROM origins_buildings b JOIN origins_players p ON p.id=b.player_id
 WHERE ABS(b.x-$1)<=12 AND ABS(b.y-$2)<=12
 UNION ALL SELECT c.x,c.y,c.kind,c.rotation,p.race FROM origins_construction_sites c JOIN origins_players p ON p.id=c.player_id
 WHERE c.completed_at IS NULL AND ABS(c.x-$1)<=12 AND ABS(c.y-$2)<=12`,[x,y])).rows;
 const candidates=[];
 for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++){
  if(dx*dx+dy*dy>25||(!dx&&!dy))continue;
  const a=x+dx,b=y+dy;
  if(!validateCoord(a,b)||!raceTerrainAllowed(race,a,b))continue;
  candidates.push({x:a,y:b,kind,race,distance:dx*dx+dy*dy});
 }
 const sameSector=c=>Math.floor(c.x/CHUNK)===Math.floor(x/CHUNK)&&Math.floor(c.y/CHUNK)===Math.floor(y/CHUNK);
 candidates.sort((a,b)=>Number(sameSector(b))-Number(sameSector(a))||a.distance-b.distance);
 for(const candidate of candidates){
  if(nearby.some(b=>buildingsOverlap(candidate,b)))continue;
  const inserted=await client.query("INSERT INTO origins_buildings(player_id,x,y,kind,level) VALUES($1,$2,$3,$4,1) ON CONFLICT (x,y) DO NOTHING RETURNING id",[playerId,candidate.x,candidate.y,kind]);
  if(inserted.rowCount)return inserted.rows[0].id;
 }
 throw Object.assign(Error('Aucun emplacement disponible pour le réservoir initial'),{status:503});
}
const NATURAL_KIND_RULES=Object.freeze({
 wood:{max:45,yield:15,regenDays:2,label:'Arbres',icon:'🌳'},
 stone:{max:45,yield:15,regenDays:3,label:'Rochers',icon:'🪨'},
 food:{max:36,yield:12,regenDays:1,label:'Plantes sauvages',icon:'🌿'}
});
function naturalNoise(x,y){const n=Math.sin(x*12.9898+y*78.233)*43758.5453;return n-Math.floor(n)}
// S'appuie sur le même placement que les modèles visuels du client.
function naturalKind(x,y,race){
 if(!validateCoord(x,y))return null;
 const type=biome(x,y);
 if((type==='water')!==aquaticRace(race))return null;
 return keepsNaturalResource(x,y)?resourceKind(type,naturalNoise(x,y)):null;
}
function starterResourcesAvailable(race,x,y){
 const nodes=[];
 for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++){
  if(dx*dx+dy*dy>25||(!dx&&!dy))continue;
  const a=x+dx,b=y+dy;if(!validateCoord(a,b))continue;
  const k=naturalKind(a,b,race);
  if(k)nodes.push(k);
  else if(aquaticRace(race)?vitalSourceInfo(a,b,race):waterSourceInfo(a,b)?.shore)nodes.push('water');
 }
 return spawnResourcesOK(nodes);
}
function resourceRule(kind,x,y){
 const rule=NATURAL_KIND_RULES[kind];if(!rule||!Number.isFinite(Number(x))||!Number.isFinite(Number(y))||terrain(Number(x),Number(y))!=='water')return rule;
 return {...rule,max:kind==='food'?18:22,yield:kind==='food'?6:7,regenDays:rule.regenDays+1,label:kind==='food'?'Algues marines':kind==='stone'?'Rochers marins':'Bois flotté'};
}
function naturalAmount(kind,state,day,x,y){
 const rule=resourceRule(kind,x,y);
 if(!rule)return null;
 if(!state)return {remaining:rule.max,next_day:null};
 const saved=Math.max(0,Math.min(rule.max,Number(state.remaining)||0));
 const elapsed=Math.max(0,day-Number(state.updated_day||day));
 const available=Math.min(rule.max,saved+Math.floor(elapsed/rule.regenDays));
 const nextDay=available>=rule.max?null:Number(state.updated_day)+
  (Math.floor(elapsed/rule.regenDays)+1)*rule.regenDays;
 return {remaining:available,next_day:nextDay};
}
function naturalDetail(x,y,kind,state,day){
 return {x,y,kind,...naturalAmount(kind,state,day,x,y),max:resourceRule(kind,x,y).max,
  yield:resourceRule(kind,x,y).yield,label:resourceRule(kind,x,y).label};
}

function elevation(x,y){
  const b=biome(x,y);if(b==='water')return .15;
 const h=Math.sin(x*.051+y*.023)*.44+Math.cos(y*.071-x*.015)*.34+Math.sin(x*.009-y*.013)*.55+(['highland','snowrock'].includes(b)?.9:0);
  return Math.round(Math.max(0,Math.min(3,1.2+h))*10)/10;
}
const RACES=Object.freeze({human:'Humains',dwarf:'Nains',elf:'Elfes',dragon:'Draconiens',orc:'Orcs',fairy:'Fées',troll:'Trolls',tree:'Peuple-arbre',toad:'Hommes-crapauds',mermaid:'Sirènes',centaur:'Centaures',naga:"Nagas",penguin:"Hommes-pingouins",golem:"Golems",ant:"Hommes-fourmis",myconid:"Myconides"});
async function init(){
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_players (
    id BIGSERIAL PRIMARY KEY, name VARCHAR(25) NOT NULL, token_hash CHAR(64) UNIQUE NOT NULL,
    x INTEGER NOT NULL, y INTEGER NOT NULL, created_at TIMESTAMPTZ DEFAULT now(), last_seen TIMESTAMPTZ DEFAULT now()
  )`);
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS race VARCHAR(16) NOT NULL DEFAULT 'human'`);
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS admin_test BOOLEAN NOT NULL DEFAULT FALSE');
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS heritage_researched BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_secondary_cities (
    id BIGSERIAL PRIMARY KEY, player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    name VARCHAR(32) NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(player_id), UNIQUE(x,y)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_discoveries (
    player_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,
    x INTEGER NOT NULL, y INTEGER NOT NULL,
    PRIMARY KEY(player_id,x,y)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_buildings (
    id BIGSERIAL PRIMARY KEY, player_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,
    x INTEGER NOT NULL, y INTEGER NOT NULL, kind VARCHAR(32) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now(), UNIQUE(x,y)
  )`);
  // V58.9 : nom personnalisé conservé pour chaque enclos.
  await pool.query(`ALTER TABLE origins_buildings ADD COLUMN IF NOT EXISTS custom_name VARCHAR(32)`);
   await pool.query(`ALTER TABLE origins_buildings ADD COLUMN IF NOT EXISTS level INTEGER NOT NULL DEFAULT 1`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_farm_plots (
    building_id BIGINT PRIMARY KEY REFERENCES origins_buildings(id) ON DELETE CASCADE,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    crop VARCHAR(24),
    planted_day INTEGER,
    progress INTEGER NOT NULL DEFAULT 0,
    last_tick_day INTEGER NOT NULL DEFAULT 1,
    watered_day INTEGER,
    CHECK(progress>=0)
  )`);
  await pool.query(`DO $migration$
  BEGIN
    PERFORM pg_advisory_xact_lock(586104);
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='origins_farm_plots'::regclass
      AND attname='slot' AND NOT attisdropped) THEN
      ALTER TABLE origins_farm_plots ADD COLUMN slot INTEGER NOT NULL DEFAULT 1 CHECK(slot BETWEEN 1 AND 5);
      ALTER TABLE origins_farm_plots DROP CONSTRAINT origins_farm_plots_pkey,
        ADD PRIMARY KEY(building_id,slot);
    END IF;
  END;
  $migration$`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_farm_plots_owner ON origins_farm_plots(player_id)`);
  // V57 : migration additive. Les bâtiments existants restent terminés.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_construction_sites(
    id BIGSERIAL PRIMARY KEY,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    x INTEGER NOT NULL,y INTEGER NOT NULL,kind VARCHAR(32) NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    duration_ms BIGINT NOT NULL CHECK(duration_ms>0),
    completed_at TIMESTAMPTZ,
    building_id BIGINT REFERENCES origins_buildings(id) ON DELETE SET NULL
  )`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_active_construction_per_tile
    ON origins_construction_sites(x,y) WHERE completed_at IS NULL`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_construction_owner
    ON origins_construction_sites(player_id,completed_at)`);
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS wood INTEGER NOT NULL DEFAULT 30`);
  // Choix du joueur et limite quotidienne des initiatives (migrations additives).
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS free_construction BOOLEAN NOT NULL DEFAULT FALSE');
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS auto_initiatives_enabled BOOLEAN NOT NULL DEFAULT TRUE');
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS reproduction_enabled BOOLEAN NOT NULL DEFAULT TRUE');
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS auto_initiative_day INTEGER NOT NULL DEFAULT 0');
  // Objectifs de stockage optionnels : NULL conserve les seuils historiques de 32 %.
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS auto_stock_targets JSONB');
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS food INTEGER NOT NULL DEFAULT 50`);
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS stone INTEGER NOT NULL DEFAULT 18`);
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS knowledge INTEGER NOT NULL DEFAULT 0`);
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS last_day INTEGER NOT NULL DEFAULT 1`);
  // Horloge de consommation réelle : le premier déploiement démarre maintenant, sans coût rétroactif.
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS food_upkeep_at TIMESTAMPTZ NOT NULL DEFAULT now()`);
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS food_upkeep_remainder DOUBLE PRECISION NOT NULL DEFAULT 0`);
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS production_at TIMESTAMPTZ');
  await pool.query("ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS production_remainders JSONB NOT NULL DEFAULT '{}'::jsonb");
  // V58.18 : approvisionnement réel en eau, sans débit rétroactif des sauvegardes.
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS water INTEGER NOT NULL DEFAULT 0');
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS water_upkeep_at TIMESTAMPTZ NOT NULL DEFAULT now()');
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS water_upkeep_remainder DOUBLE PRECISION NOT NULL DEFAULT 0');
  // Date d’entrée dans le système de besoins hydriques : pas de pénalité rétroactive.
  await pool.query('ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS water_started_day INTEGER');
  await pool.query('UPDATE origins_players SET water_started_day=$1 WHERE water_started_day IS NULL',[worldDay()]);
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS navigation_researched BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS boats INTEGER NOT NULL DEFAULT 0`);
  // V31 : bâtiments de capture, animaux apprivoisés et rencontres d'expédition.
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS last_trap_day INTEGER`);
  await pool.query(`ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS last_breed_day INTEGER`);
  await pool.query(`UPDATE origins_players SET last_trap_day=$1,last_breed_day=$1 WHERE last_trap_day IS NULL OR last_breed_day IS NULL`,[worldDay()]);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_animals (
    id BIGSERIAL PRIMARY KEY, player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    species VARCHAR(20) NOT NULL CHECK(species IN ('lapin','cochon','vache')),
    sex CHAR(1) NOT NULL CHECK(sex IN ('M','F')),
    created_day INTEGER NOT NULL,
    source VARCHAR(20) NOT NULL DEFAULT 'piège'
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_animals_owner ON origins_animals(player_id)`);
  await pool.query("ALTER TABLE origins_animals ADD COLUMN IF NOT EXISTS training_progress INTEGER NOT NULL DEFAULT 0");
  await pool.query("ALTER TABLE origins_animals ADD COLUMN IF NOT EXISTS last_training_day INTEGER");
  // V58.17 : les vaches sont femelles et les taureaux mâles (migration préservant les animaux).
  await pool.query('ALTER TABLE origins_animals DROP CONSTRAINT IF EXISTS origins_animals_species_check');
  await pool.query("UPDATE origins_animals SET species='taureau' WHERE species='vache' AND sex='M'");
  await pool.query("ALTER TABLE origins_animals ADD CONSTRAINT origins_animals_species_check CHECK(species IN ('lapin','cochon','vache','taureau','cheval') AND (species<>'vache' OR sex='F') AND (species<>'taureau' OR sex='M'))");
  // Les rencontres déjà en attente sont aussi converties, sans les annuler.
  await pool.query("UPDATE origins_animal_encounters SET species='taureau' WHERE species='vache' AND sex='M'").catch(e=>{
    if(e.code!=='42P01')throw e; // Table créée plus bas sur les installations neuves.
  });
  await pool.query("ALTER TABLE origins_players ADD COLUMN IF NOT EXISTS milk INTEGER NOT NULL DEFAULT 0");
  // Registre permanent : parents, enfants et ancêtres restent connus après un abattage.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_animal_registry (
    animal_id BIGINT PRIMARY KEY,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    species VARCHAR(20) NOT NULL,sex CHAR(1) NOT NULL,
    name VARCHAR(32),born_day INTEGER NOT NULL,
    mother_id BIGINT,father_id BIGINT,
    births_count INTEGER NOT NULL DEFAULT 0,
    last_birth_day INTEGER,
    lactation_until_day INTEGER,
    last_milk_day INTEGER,
    milk_total INTEGER NOT NULL DEFAULT 0,
    death_day INTEGER,
    death_reason VARCHAR(24)
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS origins_animal_registry_player ON origins_animal_registry(player_id,animal_id)');
  await pool.query(`INSERT INTO origins_animal_registry(animal_id,player_id,species,sex,born_day)
    SELECT id,player_id,species,sex,created_day FROM origins_animals ON CONFLICT(animal_id) DO NOTHING`);
  await pool.query(`UPDATE origins_animal_registry AS reg SET species=a.species
    FROM origins_animals a WHERE a.id=reg.animal_id AND reg.species<>a.species`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_animal_pregnancies(
    mother_id BIGINT PRIMARY KEY,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    father_id BIGINT NOT NULL,
    family VARCHAR(20) NOT NULL,
    conceived_day INTEGER NOT NULL,due_day INTEGER NOT NULL
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS origins_animal_pregnancies_player ON origins_animal_pregnancies(player_id)');
  // V58.6 : enclos individuel par animal ; reprise idempotente et non destructive des troupeaux existants.
  await pool.query(`ALTER TABLE origins_animals ADD COLUMN IF NOT EXISTS pen_building_id BIGINT REFERENCES origins_buildings(id) ON DELETE SET NULL`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_animals_pen ON origins_animals(pen_building_id)`);
  await pool.query(`
    WITH orphaned AS (
      SELECT id,player_id,ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY id) AS rn
      FROM origins_animals WHERE pen_building_id IS NULL
    ),free_slots AS (
      SELECT b.player_id,b.id,ROW_NUMBER() OVER (PARTITION BY b.player_id ORDER BY b.id,slot.n) AS rn
      FROM origins_buildings b
      JOIN origins_players owner ON owner.id=b.player_id
      CROSS JOIN LATERAL generate_series(1,GREATEST(0,(CASE WHEN owner.race='fairy' THEN 8+4*(LEAST(5,GREATEST(1,b.level))-1) ELSE 8 END)-(
        SELECT COUNT(*)::int FROM origins_animals a WHERE a.pen_building_id=b.id
      ))) AS slot(n)
      WHERE b.kind='pen'
    )
    UPDATE origins_animals a SET pen_building_id=s.id
    FROM orphaned o JOIN free_slots s ON s.player_id=o.player_id AND s.rn=o.rn
    WHERE a.id=o.id
  `);
  // V54.1 : un état autonome pour chaque piège, conservé même après son déplacement.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_rabbit_trap_states(
    building_id BIGINT PRIMARY KEY REFERENCES origins_buildings(id) ON DELETE CASCADE,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    checked_day INTEGER NOT NULL,
    rabbit_ready BOOLEAN NOT NULL DEFAULT FALSE,
    rabbit_sex CHAR(1) CHECK (rabbit_sex IN ('M','F')),
    caught_day INTEGER
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_rabbit_trap_owner ON origins_rabbit_trap_states(player_id)`);
  // V55 : gisements par joueur/parcelle. Les ressources et leur repousse persistent.
  // Migration additive : ne réinitialise aucun village ni stock existant.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_natural_harvests(
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    x INTEGER NOT NULL,y INTEGER NOT NULL,
    kind VARCHAR(8) NOT NULL CHECK(kind IN ('wood','stone','food')),
    remaining INTEGER NOT NULL CHECK(remaining>=0),
    updated_day INTEGER NOT NULL,
    PRIMARY KEY(player_id,x,y)
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_natural_harvests_area
    ON origins_natural_harvests(player_id,x,y)`);
  // V33: migration additive, les troupeaux existants restent intacts.
  await pool.query(`ALTER TABLE origins_animals ADD COLUMN IF NOT EXISTS hunger INTEGER NOT NULL DEFAULT 85`);
  await pool.query(`ALTER TABLE origins_animals ADD COLUMN IF NOT EXISTS thirst INTEGER NOT NULL DEFAULT 85`);
  await pool.query(`ALTER TABLE origins_animals ADD COLUMN IF NOT EXISTS health INTEGER NOT NULL DEFAULT 90`);
  await pool.query(`ALTER TABLE origins_animals ADD COLUMN IF NOT EXISTS cared_day INTEGER`);
  await pool.query(`UPDATE origins_animals SET cared_day=$1 WHERE cared_day IS NULL`,[worldDay()]);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_animal_encounters (
    id BIGSERIAL PRIMARY KEY,player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    expedition_id BIGINT UNIQUE, species VARCHAR(20) NOT NULL,
    sex CHAR(1) NOT NULL CHECK(sex IN ('M','F')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),resolved_at TIMESTAMPTZ,
    decision VARCHAR(16) CHECK(decision IN ('garder','abattre'))
  )`);
  await pool.query(`ALTER TABLE origins_animal_encounters ADD COLUMN IF NOT EXISTS biome VARCHAR(32)`);
  await pool.query("UPDATE origins_animal_encounters SET species='taureau' WHERE species='vache' AND sex='M'");
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_people (
    id BIGSERIAL PRIMARY KEY, player_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,
    name VARCHAR(24) NOT NULL, age INTEGER NOT NULL DEFAULT 20,
    job VARCHAR(32) NOT NULL DEFAULT 'sans métier',
    mother_id BIGINT REFERENCES origins_people(id), father_id BIGINT REFERENCES origins_people(id),
    born_day INTEGER NOT NULL DEFAULT 1
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_workshop_research(
   player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
   tech_id VARCHAR(40) NOT NULL,
   started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
   duration_ms BIGINT NOT NULL CHECK(duration_ms>0),
   completed_at TIMESTAMPTZ,
   scholar_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL,
   PRIMARY KEY(player_id,tech_id)
  )`);
  await pool.query('DROP INDEX IF EXISTS origins_one_active_workshop_research');

  // Migration V27 non destructive : âge actualisé au serveur, sans vieillir rétroactivement les tribus V26.
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS city_joined_day INTEGER`);
  await pool.query(`CREATE OR REPLACE FUNCTION origins_set_citizen_joined_day() RETURNS trigger LANGUAGE plpgsql AS $residency$ BEGIN NEW.city_joined_day := COALESCE(NEW.city_joined_day,NEW.born_day); RETURN NEW; END; $residency$`);
  await pool.query(`DROP TRIGGER IF EXISTS origins_citizen_joined_day ON origins_people`);
  await pool.query(`CREATE TRIGGER origins_citizen_joined_day BEFORE INSERT ON origins_people FOR EACH ROW EXECUTE FUNCTION origins_set_citizen_joined_day()`);
  await pool.query('UPDATE origins_people SET city_joined_day=COALESCE(NULLIF(born_day,0),$1) WHERE city_joined_day IS NULL',[worldDay()]);
  await pool.query("ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS mentor_id BIGINT");
  await pool.query("ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS apprentice_job VARCHAR(32)");
  await pool.query("ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS child_activity VARCHAR(20) NOT NULL DEFAULT 'auto'");
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS aged_at_day INTEGER`);
  await pool.query('UPDATE origins_people SET aged_at_day=$1 WHERE aged_at_day IS NULL',[worldDay()]);
  // V28 : migrations additives, sauvegardes V27 préservées.
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS hunger INTEGER NOT NULL DEFAULT 85`);
  await pool.query('ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS thirst INTEGER NOT NULL DEFAULT 90');
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS energy INTEGER NOT NULL DEFAULT 90`);
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS health INTEGER NOT NULL DEFAULT 100`);
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS home_building_id BIGINT`);
  // Autoriser le joueur à refuser l'attribution automatique pour un citoyen précis.
  // Valeur FALSE pour tous les anciens habitants : aucun logement ancien n'est déplacé.
  await pool.query('ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS housing_auto_opt_out BOOLEAN NOT NULL DEFAULT FALSE');
  // V60.7 : souvenirs des soins quotidiens, sans toucher aux personnages déjà enregistrés.
  await pool.query('ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS last_meal_day INTEGER');
  await pool.query('ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS last_drink_day INTEGER');
  await pool.query('ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS last_rest_day INTEGER');
  // V29 : migrations non destructives : fondateurs et enfants modifiables, nouveaux arrivants verrouillés.
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS rename_allowed BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS training_until_day INTEGER`);
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS training_job VARCHAR(32)`);
  // V51 : sexe des personnages enregistré côté serveur, y compris les anciennes sauvegardes.
  // Pour les anciens enfants, l'attribution déterministe est enregistrée une seule fois.
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS sex CHAR(1) CHECK (sex IN ('M','F'))`);
  await pool.query(`WITH ranked AS (
    SELECT id,ROW_NUMBER() OVER(PARTITION BY player_id ORDER BY id) AS rn FROM origins_people
  ) UPDATE origins_people p SET sex=CASE
    WHEN r.rn=1 AND p.name='Ada' THEN 'F'
    WHEN r.rn=2 AND p.name='Noé' THEN 'M'
    WHEN MOD(p.id,2)=0 THEN 'F' ELSE 'M' END
    FROM ranked r WHERE p.id=r.id AND p.sex IS NULL`);
  await pool.query(`ALTER TABLE origins_people ALTER COLUMN sex SET NOT NULL`);
  await pool.query(`ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS twin_group_id BIGINT`);
  // V58.2 : les anciens chantiers restent valides, un citoyen peut être affecté
  // à chaque nouveau chantier ; le FK est nullable pour préserver l'historique.
  await pool.query(`ALTER TABLE origins_construction_sites
    ADD COLUMN IF NOT EXISTS worker_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_one_active_construction_per_worker
    ON origins_construction_sites(worker_id)
    WHERE completed_at IS NULL AND worker_id IS NOT NULL`);
  // V62.6 : améliorations chronométrées dans la table existante des chantiers.
  // Une colonne nullable préserve chaque chantier ancien et toutes les sauvegardes.
  await pool.query('ALTER TABLE origins_construction_sites ADD COLUMN IF NOT EXISTS upgrade_to_level INTEGER');
  await pool.query(`DO $migration$
  BEGIN
    PERFORM pg_advisory_xact_lock(586105);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='origins_buildings'::regclass
      AND conname='origins_buildings_cardinal_rotation') THEN
      ALTER TABLE origins_buildings ADD COLUMN IF NOT EXISTS rotation SMALLINT NOT NULL DEFAULT 0;
      ALTER TABLE origins_construction_sites ADD COLUMN IF NOT EXISTS rotation SMALLINT NOT NULL DEFAULT 0;
      ALTER TABLE origins_buildings DROP CONSTRAINT IF EXISTS origins_buildings_rotation_check,
        ADD CONSTRAINT origins_buildings_cardinal_rotation CHECK (rotation IN (0,90,180,270));
      ALTER TABLE origins_construction_sites DROP CONSTRAINT IF EXISTS origins_construction_sites_rotation_check,
        ADD CONSTRAINT origins_construction_sites_cardinal_rotation CHECK (rotation IN (0,90,180,270));
    END IF;
  END;
  $migration$`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_one_active_upgrade_per_building
    ON origins_construction_sites(building_id)
    WHERE completed_at IS NULL AND upgrade_to_level IS NOT NULL AND building_id IS NOT NULL`);
  // Les fondateurs sont nommés à la création; les enfants ne peuvent être nommés qu'une fois.
  await pool.query(`UPDATE origins_people SET rename_allowed=FALSE WHERE mother_id IS NULL OR father_id IS NULL`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_expeditions (
    id BIGSERIAL PRIMARY KEY, player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    x INTEGER NOT NULL,y INTEGER NOT NULL, started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    outward_ms BIGINT NOT NULL, stay_ms BIGINT NOT NULL, return_ms BIGINT NOT NULL,
    completed_at TIMESTAMPTZ, CHECK(outward_ms>0 AND return_ms>0)
  )`);
  // V58.4 : attribution d'un citoyen par expédition (migration additive).
  await pool.query(`ALTER TABLE origins_expeditions ADD COLUMN IF NOT EXISTS person_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL`);
  await pool.query('ALTER TABLE origins_expeditions ADD COLUMN IF NOT EXISTS horse_id BIGINT REFERENCES origins_animals(id) ON DELETE SET NULL');
  await pool.query('ALTER TABLE origins_expeditions ADD COLUMN IF NOT EXISTS vision_radius INTEGER NOT NULL DEFAULT 1');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS origins_one_active_expedition_per_horse ON origins_expeditions(horse_id) WHERE completed_at IS NULL AND horse_id IS NOT NULL');
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_encounter_expedition_unique ON origins_animal_encounters(expedition_id)`);
  // V58.15 : plusieurs expéditions, jamais deux avec le même citoyen.
  await pool.query('DROP INDEX IF EXISTS origins_one_active_expedition');
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_one_active_expedition_per_citizen
    ON origins_expeditions(person_id) WHERE completed_at IS NULL AND person_id IS NOT NULL`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_active_expeditions_by_player
    ON origins_expeditions(player_id,completed_at)`);
  // V58.7 : exploration diplomatique multijoueur ; la localisation est révélée seulement au retour.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_scout_missions (
    id BIGSERIAL PRIMARY KEY,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    target_player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    person_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    outward_ms BIGINT NOT NULL CHECK(outward_ms>0),
    observe_ms BIGINT NOT NULL CHECK(observe_ms>0),
    return_ms BIGINT NOT NULL CHECK(return_ms>0),
    completed_at TIMESTAMPTZ,
    CHECK(player_id<>target_player_id)
  )`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_one_active_scout
    ON origins_scout_missions(player_id) WHERE completed_at IS NULL`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_scout_territory
    ON origins_scout_missions(target_player_id)`);
  // Ressources mises sous séquestre au départ ; destinataire valide/rejette après l'arrivée.
  // Le transporteur rentre ensuite, avec les ressources de l'échange ou celles refusées.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_caravans(
    id BIGSERIAL PRIMARY KEY,
    sender_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    target_id BIGINT REFERENCES origins_players(id) ON DELETE SET NULL,
    courier_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL,
    kind VARCHAR(8) NOT NULL CHECK(kind IN ('gift','trade')),
    offered_kind VARCHAR(16) NOT NULL CHECK(offered_kind IN ('wood','stone','food','knowledge')),
    offered_amount INTEGER NOT NULL CHECK(offered_amount BETWEEN 1 AND 50),
    requested_kind VARCHAR(16) CHECK(requested_kind IN ('wood','stone','food','knowledge')),
    requested_amount INTEGER NOT NULL DEFAULT 0 CHECK(requested_amount BETWEEN 0 AND 50),
    status VARCHAR(32) NOT NULL DEFAULT 'travel'
      CHECK(status IN ('travel','awaiting','returning_trade','returning_refund','returning_gift','completed')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    outward_ms INTEGER NOT NULL CHECK(outward_ms>0),
    return_ms INTEGER NOT NULL CHECK(return_ms>0),
    return_started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    CHECK(target_id IS NULL OR target_id<>sender_id),
    CHECK((kind='gift' AND requested_kind IS NULL AND requested_amount=0)
       OR (kind='trade' AND requested_kind IS NOT NULL AND requested_amount>0))
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_caravans_sender
    ON origins_caravans(sender_id,status)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_caravans_target
    ON origins_caravans(target_id,status)`);
  await pool.query('ALTER TABLE origins_caravans ADD COLUMN IF NOT EXISTS horse_id BIGINT REFERENCES origins_animals(id) ON DELETE SET NULL');
  // V62.13 : les chariots sont des équipements permanents ; aucun convoi ancien n'est modifié.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_carts(
    id BIGSERIAL PRIMARY KEY,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    built_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS origins_carts_owner ON origins_carts(player_id)');
  await pool.query('ALTER TABLE origins_caravans ADD COLUMN IF NOT EXISTS cart_id BIGINT REFERENCES origins_carts(id) ON DELETE SET NULL');
  // L'ancienne contrainte 50 est remplacée sans toucher aux quantités sauvegardées.
  await pool.query('ALTER TABLE origins_caravans DROP CONSTRAINT IF EXISTS origins_caravans_offered_amount_check');
  await pool.query('ALTER TABLE origins_caravans DROP CONSTRAINT IF EXISTS origins_caravans_requested_amount_check');
  await pool.query(`ALTER TABLE origins_caravans ADD CONSTRAINT origins_caravans_offered_amount_check
    CHECK(offered_amount BETWEEN 1 AND 150)`);
  await pool.query(`ALTER TABLE origins_caravans ADD CONSTRAINT origins_caravans_requested_amount_check
    CHECK(requested_amount BETWEEN 0 AND 150)`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_caravan_active_cart
    ON origins_caravans(cart_id) WHERE status<>'completed' AND cart_id IS NOT NULL`);
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS origins_caravan_active_horse ON origins_caravans(horse_id) WHERE status<>'completed' AND horse_id IS NOT NULL");
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_caravan_active_courier
    ON origins_caravans(courier_id) WHERE status<>'completed' AND courier_id IS NOT NULL`);

  // V62.15 — Routes commerciales persistantes : migration additive.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_trade_routes(
    id BIGSERIAL PRIMARY KEY,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    target_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,
    courier_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL,
    cart_id BIGINT REFERENCES origins_carts(id) ON DELETE SET NULL,
    horse_id BIGINT REFERENCES origins_animals(id) ON DELETE SET NULL,
    resource VARCHAR(16) NOT NULL CHECK(resource IN ('wood','stone','food','knowledge')),
    amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 150),
    interval_minutes INTEGER NOT NULL CHECK(interval_minutes BETWEEN 30 AND 1440),
    enabled BOOLEAN NOT NULL DEFAULT true,
    next_departure TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_departure TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK(target_id IS NULL OR target_id<>player_id)
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS origins_trade_routes_owner ON origins_trade_routes(player_id,enabled,next_departure)');
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_known_tribes (
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    target_player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY(player_id,target_player_id),
    CHECK(player_id<>target_player_id)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_location_shares (
    owner_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    viewer_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    x INTEGER NOT NULL,y INTEGER NOT NULL,
    PRIMARY KEY(owner_id,viewer_id),CHECK(owner_id<>viewer_id)
  )`);
  await pool.query(`INSERT INTO origins_known_tribes(player_id,target_player_id)
    SELECT target_player_id,player_id FROM origins_known_tribes ON CONFLICT DO NOTHING`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_diplomacy (
    a BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    b BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    reputation INTEGER NOT NULL DEFAULT 0 CHECK(reputation BETWEEN -100 AND 100),
    treaty TEXT NOT NULL DEFAULT 'none' CHECK(treaty IN ('none','alliance','war')),
    proposed_by BIGINT, last_greeting_a INTEGER, last_greeting_b INTEGER,
    PRIMARY KEY(a,b), CHECK(a<b), CHECK(proposed_by IS NULL OR proposed_by IN (a,b))
  )`);
  await pool.query(`ALTER TABLE origins_diplomacy DROP CONSTRAINT IF EXISTS origins_diplomacy_treaty_check, ADD CONSTRAINT origins_diplomacy_treaty_check CHECK(treaty IN ('none','alliance','war'))`);
  // V54 : migration non destructive, couples exclusifs et événements persistants.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_couples(
    id BIGSERIAL PRIMARY KEY,player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    mother_id BIGINT NOT NULL REFERENCES origins_people(id),
    father_id BIGINT NOT NULL REFERENCES origins_people(id),
    formed_day INTEGER NOT NULL,next_attempt_day INTEGER NOT NULL,
    last_birth_day INTEGER,due_day INTEGER,expecting_twins BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT origins_couple_distinct CHECK (mother_id<>father_id),
    CONSTRAINT origins_couple_unique_mother UNIQUE(player_id,mother_id),
    CONSTRAINT origins_couple_unique_father UNIQUE(player_id,father_id)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_stranger_encounters(
    id BIGSERIAL PRIMARY KEY,player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    expedition_id BIGINT UNIQUE REFERENCES origins_expeditions(id),
    name VARCHAR(24) NOT NULL,age INTEGER NOT NULL,sex CHAR(1) NOT NULL CHECK(sex IN ('M','F')),
    job VARCHAR(32) NOT NULL DEFAULT 'sans métier',biome VARCHAR(32),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),resolved_at TIMESTAMPTZ,
    decision VARCHAR(16) CHECK(decision IN ('accueillir','refuser'))
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_village_events(
    id BIGSERIAL PRIMARY KEY,player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    kind VARCHAR(24) NOT NULL,message TEXT NOT NULL,created_day INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query('ALTER TABLE origins_village_events ADD COLUMN IF NOT EXISTS details JSONB');
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_strangers_pending ON origins_stranger_encounters(player_id,resolved_at)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_village_events_owner ON origins_village_events(player_id,id DESC)`);
  // V56 : compétence distincte et durable pour chaque habitant et métier.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_profession_xp(
    person_id BIGINT NOT NULL REFERENCES origins_people(id) ON DELETE CASCADE,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    job VARCHAR(48) NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0 CHECK(xp>=0),
    PRIMARY KEY(person_id,job)
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_profession_xp_owner ON origins_profession_xp(player_id)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_work_orders(
    id BIGSERIAL PRIMARY KEY,
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    person_id BIGINT NOT NULL REFERENCES origins_people(id) ON DELETE CASCADE,
    x INTEGER NOT NULL,y INTEGER NOT NULL,
    kind VARCHAR(8) NOT NULL CHECK(kind IN ('wood','stone','food','water','study')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    outward_ms BIGINT NOT NULL CHECK(outward_ms>0),
    work_ms BIGINT NOT NULL CHECK(work_ms>0),
    return_ms BIGINT NOT NULL CHECK(return_ms>0),
    completed_at TIMESTAMPTZ,
    gained INTEGER NOT NULL DEFAULT 0
  )`);
  await pool.query('ALTER TABLE origins_work_orders DROP CONSTRAINT IF EXISTS origins_work_orders_kind_check');
  await pool.query("ALTER TABLE origins_work_orders ADD CONSTRAINT origins_work_orders_kind_check CHECK(kind IN ('wood','stone','food','water','study'))");
  await pool.query(`ALTER TABLE origins_work_orders ADD COLUMN IF NOT EXISTS job VARCHAR(48)`);
  await pool.query('ALTER TABLE origins_work_orders ADD COLUMN IF NOT EXISTS initiative_auto BOOLEAN NOT NULL DEFAULT FALSE');
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_work_one_per_worker
    ON origins_work_orders(person_id) WHERE completed_at IS NULL`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS origins_work_one_per_tile
    ON origins_work_orders(player_id,x,y) WHERE completed_at IS NULL`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_work_owner ON origins_work_orders(player_id,completed_at)`);
  // Registre des parcelles étudiées : une mission de savant ne peut être relancée
  // au même emplacement qu'après deux jours de jeu.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_research_sites(
    player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
    x INTEGER NOT NULL,y INTEGER NOT NULL,last_day INTEGER NOT NULL,
    PRIMARY KEY(player_id,x,y)
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_people_owner ON origins_people(player_id)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_players_xy ON origins_players(x,y)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_buildings_xy ON origins_buildings(x,y)`);
  // V37 : comptes indépendants des anciennes clés de village ; migrations non destructives.
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_accounts (
    id BIGSERIAL PRIMARY KEY,
    email VARCHAR(254) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(12) NOT NULL DEFAULT 'player' CHECK(role IN ('player','admin')),
    player_id BIGINT UNIQUE REFERENCES origins_players(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_account_villages (
    account_id BIGINT NOT NULL REFERENCES origins_accounts(id) ON DELETE CASCADE,
    village_id BIGINT PRIMARY KEY REFERENCES origins_players(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query(`INSERT INTO origins_account_villages(account_id,village_id)
    SELECT id,player_id FROM origins_accounts WHERE player_id IS NOT NULL ON CONFLICT DO NOTHING`);
  await pool.query(`ALTER TABLE origins_accounts ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_admin_audit(id BIGSERIAL PRIMARY KEY, admin_account_id BIGINT NOT NULL REFERENCES origins_accounts(id), target_account_id BIGINT REFERENCES origins_accounts(id), action VARCHAR(32) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`ALTER TABLE origins_admin_audit
    ADD COLUMN IF NOT EXISTS target_player_id BIGINT REFERENCES origins_players(id) ON DELETE SET NULL`);
  await pool.query(`ALTER TABLE origins_admin_audit
    ADD COLUMN IF NOT EXISTS details JSONB NOT NULL DEFAULT '{}'::jsonb`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_admin_audit_recent ON origins_admin_audit(id DESC)`);

  await pool.query(`CREATE TABLE IF NOT EXISTS origins_account_sessions (
    id BIGSERIAL PRIMARY KEY,
    account_id BIGINT NOT NULL REFERENCES origins_accounts(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_sessions_account ON origins_account_sessions(account_id)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_sessions_expiry ON origins_account_sessions(expires_at)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS origins_password_resets (
    account_id BIGINT PRIMARY KEY REFERENCES origins_accounts(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    attempts SMALLINT NOT NULL DEFAULT 0 CHECK(attempts>=0 AND attempts<=5)
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS origins_password_resets_expiry ON origins_password_resets(expires_at)`);
  if(ADMIN_EMAIL && emailOk(ADMIN_EMAIL) && passwordOk(ADMIN_PASSWORD)){
    const existing=await pool.query('SELECT id FROM origins_accounts WHERE email=$1',[ADMIN_EMAIL]);
    if(!existing.rowCount){const pwd=await passwordHash(ADMIN_PASSWORD);await pool.query("INSERT INTO origins_accounts(email,password_hash,role) VALUES($1,$2,'admin') ON CONFLICT (email) DO NOTHING",[ADMIN_EMAIL,pwd]);console.log('Compte administrateur initialisé');}
    else await pool.query("UPDATE origins_accounts SET role='admin' WHERE email=$1",[ADMIN_EMAIL]);
  }

}
async function sessionAccount(req){
 const token=(req.get('Authorization')||'').replace(/^Bearer\s+/i,'');
 if(!/^[0-9a-f]{64}$/.test(token))return null;
 const found=await pool.query(`SELECT a.id,a.email,a.role,a.player_id FROM origins_account_sessions s
 JOIN origins_accounts a ON a.id=s.account_id
 WHERE s.token_hash=$1 AND s.expires_at>now() AND a.suspended_at IS NULL`,[hash(token)]);
 return found.rows[0]||null;
}
async function auth(req,res,next){
 try{
  const token=(req.get('Authorization')||'').replace(/^Bearer\s+/i,'');
  if(!/^[0-9a-f]{64}$/.test(token))return res.status(401).json({error:'Session invalide'});
  const account=await sessionAccount(req);
  if(account){
   if(!account.player_id)return res.status(409).json({error:'Associe une tribu à ton compte avant de jouer'});
   req.account=account;
   const selected=req.get('X-Village-Id')||String(account.player_id);
   if(!/^\d+$/.test(selected))return res.status(400).json({error:'Village invalide'});
   const p=await pool.query(`SELECT id,name,x,y,race FROM origins_players WHERE id=$1 AND (id=$2 OR EXISTS(SELECT 1 FROM origins_account_villages WHERE village_id=$1 AND account_id=$3))`,[selected,account.player_id,account.id]);
   if(!p.rows[0])return res.status(401).json({error:'Village introuvable'});
   req.player=p.rows[0];return next();
  }
  // Compatibilité : les clés V34-V36 restent valides pour récupérer son village.
  const q=await pool.query('SELECT id,name,x,y,race FROM origins_players WHERE token_hash=$1',[hash(token)]);
  if(!q.rows[0])return res.status(401).json({error:'Session inconnue'});
  req.player=q.rows[0];next();
 }catch(e){next(e)}
}
async function accountAuth(req,res,next){try{const a=await sessionAccount(req);if(!a)return res.status(401).json({error:'Compte non connecté'});req.account=a;next()}catch(e){next(e)}}
async function adminAuth(req,res,next){try{const a=await sessionAccount(req);if(!a||a.role!=='admin')return res.status(403).json({error:'Accès administrateur refusé'});req.account=a;next()}catch(e){next(e)}}
// Récupération par e-mail : code à 8 chiffres, 15 minutes, 5 essais et
// un seul code actif par compte. Les réponses de demande ne divulguent pas
// si une adresse est inscrite dans le MMO.
const resetRequestMessage='Si un compte est associé à cette adresse, un code de récupération sera envoyé par e-mail.';
async function sendPasswordResetEmail(email,code){
 const text='METROPOLIS ORIGINS MMO\n\n'+
  'Voici ton code de récupération de mot de passe : '+code+'\n\n'+
  'Le code est valable '+RESET_CODE_TTL_MINUTES+' minutes et ne peut être utilisé qu’une seule fois.\n'+
  'Si tu n’as pas demandé ce code, ignore ce message. Ne le partage jamais.';
 const response=await fetch('https://api.resend.com/emails',{
  method:'POST',
  headers:{Authorization:'Bearer '+RESEND_API_KEY,'Content-Type':'application/json'},
  body:JSON.stringify({
    from:PASSWORD_RESET_FROM_EMAIL,to:[email],
    subject:'Metropolis Origins — récupération du mot de passe',
    text
  }),
  signal:AbortSignal.timeout(10000)
 });
 if(!response.ok)throw Error('E-mail de récupération non délivré (statut '+response.status+')');
}
app.post('/api/accounts/password-reset/request',
 throttle('password-reset-request',6,60*60*1000),async(req,res)=>{
 const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
 if(!emailOk(email))return res.status(400).json({error:'Entre une adresse e-mail valide.'});
 // Déclarer une indisponibilité générale sans révéler l'existence des comptes.
 if(!RESEND_API_KEY||!PASSWORD_RESET_FROM_EMAIL)
  return res.status(503).json({error:'La récupération par e-mail n’est pas encore configurée sur le serveur.'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const account=(await client.query(
   'SELECT id FROM origins_accounts WHERE email=$1 AND suspended_at IS NULL FOR UPDATE',
   [email])).rows[0];
  if(account){
   const existing=(await client.query('SELECT requested_at FROM origins_password_resets WHERE account_id=$1',[account.id])).rows[0];
   const cooled=existing&&Date.now()-new Date(existing.requested_at).getTime()<120000;
   if(!cooled){
    const code=String(crypto.randomInt(0,100000000)).padStart(8,'0');
    const codeHash=await passwordHash(code);
    await sendPasswordResetEmail(email,code);
    await client.query(`INSERT INTO origins_password_resets(account_id,code_hash,requested_at,expires_at,attempts)
      VALUES($1,$2,now(),now()+interval '15 minutes',0)
      ON CONFLICT(account_id) DO UPDATE SET code_hash=EXCLUDED.code_hash,
        requested_at=EXCLUDED.requested_at,expires_at=EXCLUDED.expires_at,attempts=0`,
      [account.id,codeHash]);
   }
  }
  await client.query('COMMIT');
  res.status(202).json({message:resetRequestMessage});
 }catch(e){
  await client.query('ROLLBACK');
  console.error('Échec envoi récupération du compte :',e?.message||'erreur inconnue');
  // Ne pas distinguer publiquement les adresses existantes.
  res.status(202).json({message:resetRequestMessage});
 }finally{client.release()}
});
app.post('/api/accounts/password-reset/confirm',
 throttle('password-reset-confirm',12,15*60*1000),async(req,res)=>{
 const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
 const code=req.body?.code,newPassword=req.body?.password;
 if(!emailOk(email)||typeof code!=='string'||!/^[0-9]{8}$/.test(code)||!passwordOk(newPassword))
  return res.status(400).json({error:'E-mail, code à 8 chiffres ou mot de passe invalide (12 caractères minimum).'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const account=(await client.query('SELECT id FROM origins_accounts WHERE email=$1 AND suspended_at IS NULL FOR UPDATE',[email])).rows[0];
  const generic='Code invalide, expiré ou nombre de tentatives dépassé. Demande un nouveau code.';
  if(!account){
   await client.query('COMMIT');return res.status(400).json({error:generic});
  }
  const reset=(await client.query('SELECT * FROM origins_password_resets WHERE account_id=$1 FOR UPDATE',[account.id])).rows[0];
  if(!reset||new Date(reset.expires_at).getTime()<=Date.now()||Number(reset.attempts)>=5){
   await client.query('COMMIT');return res.status(400).json({error:generic});
  }
  if(!await passwordVerify(code,reset.code_hash)){
   await client.query(`UPDATE origins_password_resets SET attempts=attempts+1 WHERE account_id=$1`,[account.id]);
   await client.query('COMMIT');
   return res.status(400).json({error:generic});
  }
  const newHash=await passwordHash(newPassword);
  await client.query('UPDATE origins_accounts SET password_hash=$2 WHERE id=$1',[account.id,newHash]);
  await client.query('DELETE FROM origins_password_resets WHERE account_id=$1',[account.id]);
  // Révoquer les sessions sur les autres appareils en cas de compte compromis.
  await client.query('DELETE FROM origins_account_sessions WHERE account_id=$1',[account.id]);
  await client.query('COMMIT');
  res.json({ok:true,message:'Mot de passe modifié. Reconnecte-toi avec ton nouveau mot de passe.'});
 }catch(e){
  await client.query('ROLLBACK');
  console.error('Échec validation récupération du compte :',e?.message||'erreur inconnue');
  res.status(500).json({error:'Impossible de changer le mot de passe pour le moment.'});
 }finally{client.release()}
});
// V37 : inscription, connexion et rattachement explicite des anciennes tribus.
app.post('/api/accounts/register',throttle('register',6,60*60*1000),async(req,res)=>{
 const email=String(req.body?.email||'').trim().toLowerCase(),password=req.body?.password;
 if(!emailOk(email)||!passwordOk(password))return res.status(400).json({error:'E-mail invalide ou mot de passe de moins de 12 caractères'});
 const key=String(req.body?.tribeKey||'').trim().toLowerCase();
 if(!/^[0-9a-f]{64}$/.test(key))return res.status(400).json({error:'Clé de tribu requise pour associer ta sauvegarde'});
 try{
  const village=(await pool.query('SELECT id FROM origins_players WHERE token_hash=$1',[hash(key)])).rows[0];
  if(!village)return res.status(404).json({error:'Clé de tribu introuvable'});
  const secret=await passwordHash(password);
  const a=await pool.query("INSERT INTO origins_accounts(email,password_hash,player_id) VALUES($1,$2,$3) RETURNING id,email,role,player_id",[email,secret,village.id]);
  // L'ancienne clé anonyme ne doit plus donner accès au village après rattachement.
  await pool.query('UPDATE origins_players SET token_hash=$2 WHERE id=$1',[village.id,hash(crypto.randomBytes(32).toString('hex'))]);
  const token=await issueSession(a.rows[0].id);res.status(201).json({token,account:a.rows[0]});
 }catch(e){if(e.code==='23505')return res.status(409).json({error:'E-mail déjà enregistré ou village déjà associé à un compte'});console.error(e);res.status(500).json({error:'Inscription impossible'})}
});
// Two-stage registration: an account may exist without a village.
app.post('/api/accounts/create',throttle('register',6,60*60*1000),async(req,res)=>{
 const email=String(req.body?.email||'').trim().toLowerCase(),password=req.body?.password;
 if(!emailOk(email)||!passwordOk(password))return res.status(400).json({error:'E-mail invalide ou mot de passe invalide'});
 try{const secret=await passwordHash(password);const a=(await pool.query('INSERT INTO origins_accounts(email,password_hash) VALUES($1,$2) RETURNING id,email,role,player_id',[email,secret])).rows[0];res.status(201).json({token:await issueSession(a.id),account:a});}
 catch(e){if(e.code==='23505')return res.status(409).json({error:'E-mail déjà enregistré. Connecte-toi pour continuer.'});throw e}
});
app.post('/api/accounts/found',accountAuth,throttle('found',6,60*60*1000),async(req,res)=>{
 const {name,race,femaleName,maleName}=req.body||{};
 if(![name,femaleName,maleName].every(v=>typeof v==='string'&&nameOk(v.trim()))||typeof race!=='string'||!Object.hasOwn(RACES,race))return res.status(400).json({error:'Vérifie les noms et le peuple'});
 try{const result=await createStartingTribe({name:name.trim(),race,femaleName:femaleName.trim(),maleName:maleName.trim(),accountId:req.account.id});res.status(201).json({account:{...req.account,player_id:result.player.id}})}catch(e){if(!e.status)console.error(e);res.status(e.status||500).json({error:e.status?e.message:'Fondation impossible'})}
});
app.post('/api/accounts/login',throttle('login',15,15*60*1000),async(req,res)=>{
 const email=String(req.body?.email||'').trim().toLowerCase(),password=req.body?.password;
 if(!emailOk(email)||typeof password!=='string')return res.status(401).json({error:'Identifiants invalides'});
 const a=(await pool.query('SELECT * FROM origins_accounts WHERE email=$1',[email])).rows[0];
 if(!a||a.suspended_at||!await passwordVerify(password,a.password_hash))return res.status(401).json({error:'Identifiants invalides'});
 const token=await issueSession(a.id);res.json({token,account:{id:a.id,email:a.email,role:a.role,player_id:a.player_id}});
});
app.get('/api/accounts/me',accountAuth,(req,res)=>res.json({account:req.account}));
app.post('/api/accounts/claim',accountAuth,throttle('claim',8,60*60*1000),async(req,res)=>{
 const key=String(req.body?.tribeKey||'').trim().toLowerCase();
 if(!/^[0-9a-f]{64}$/.test(key))return res.status(400).json({error:'Clé de tribu invalide'});
 if(req.account.player_id)return res.status(409).json({error:'Ce compte possède déjà une tribu'});
 const p=(await pool.query('SELECT id FROM origins_players WHERE token_hash=$1',[hash(key)])).rows[0];
 if(!p)return res.status(404).json({error:'Clé de tribu introuvable'});
 try{await pool.query('UPDATE origins_accounts SET player_id=$1 WHERE id=$2 AND player_id IS NULL',[p.id,req.account.id]);await pool.query('UPDATE origins_players SET token_hash=$2 WHERE id=$1',[p.id,hash(crypto.randomBytes(32).toString('hex'))]);res.json({ok:true})}catch(e){if(e.code==='23505')return res.status(409).json({error:'Tribu déjà liée à un autre compte'});throw e}
});
app.post('/api/accounts/logout',accountAuth,async(req,res)=>{const raw=(req.get('Authorization')||'').replace(/^Bearer\s+/i,'');await pool.query('DELETE FROM origins_account_sessions WHERE token_hash=$1',[hash(raw)]);res.json({ok:true})});
// V58.8 : recommencer sa propre partie sans supprimer son compte ni réinitialiser le MMO.
// Confirmation forte : session de compte + mot de passe actuel + texte exact.
// Toute l'opération est atomique : une erreur restitue intégralement l'ancienne partie.
app.post('/api/accounts/restart-tribe',accountAuth,throttle('restart-tribe',3,60*60*1000),async(req,res)=>{
 const name=typeof req.body?.name==='string'?req.body.name.trim():'';
 const race=req.body?.race;
 const femaleName=String(req.body?.femaleName??'Ada').trim(),maleName=String(req.body?.maleName??'Noé').trim();
 if(!nameOk(femaleName)||!nameOk(maleName))return res.status(400).json({error:'Prénoms des fondateurs : 2 à 24 caractères'});
 const password=req.body?.password;
 if(req.body?.confirmation!=='EFFACER')
  return res.status(400).json({error:'Saisis EFFACER pour confirmer la réinitialisation'});
 if(!nameOk(name))return res.status(400).json({error:'Nom de tribu : 2 à 24 caractères'});
 if(typeof race!=='string'||!Object.hasOwn(RACES,race))
  return res.status(400).json({error:'Choisis un peuple valide'});
 if(typeof password!=='string'||!password.length)
  return res.status(400).json({error:'Mot de passe actuel requis'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  // Même verrou global que la création de tribus : emplacement et compte cohérents.
  await client.query('SELECT pg_advisory_xact_lock(894011)');
  const account=(await client.query(
   'SELECT id,player_id,password_hash FROM origins_accounts WHERE id=$1 AND suspended_at IS NULL FOR UPDATE',
   [req.account.id])).rows[0];
  if(!account||!account.player_id)
   throw Object.assign(Error('Ce compte ne possède plus de tribu à recommencer'),{status:409});
  if(!await passwordVerify(password,account.password_hash))
   throw Object.assign(Error('Mot de passe actuel incorrect'),{status:403});
  const oldPlayer=(await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[account.player_id])).rows[0];
  if(!oldPlayer)throw Object.assign(Error('Ancienne tribu introuvable'),{status:409});
  // Les relations vers origins_players utilisent ON DELETE CASCADE / SET NULL :
  // habitants, découvertes, bâtiments, missions, ressources et faune sont supprimés.
  await client.query('UPDATE origins_accounts SET player_id=NULL WHERE id=$1',[account.id]);
  await client.query('DELETE FROM origins_players WHERE id=$1',[oldPlayer.id]);
  const count=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_players')).rows[0].n);
  if(count>=2000)throw Object.assign(Error('Monde complet : impossible de recommencer'),{status:409});
  let x,y,found=false;
  for(let i=0;i<24000;i++){[x,y]=spawnCandidate(count,i,race);
   if(!raceTerrainAllowed(race,x,y))continue;
   
   
   if(!preferredRaceBiome(race,x,y))continue;
   if(aquaticRace(race)&&(!aquaticStart(x,y)||waterSourceInfo(x,y)?.type!=='sea'))continue;
   if(!aquaticRace(race)&&!hasNearbyFreshWater(x,y))continue;
   if(!starterResourcesAvailable(race,x,y))continue;
   const near=await client.query('SELECT 1 FROM origins_players WHERE (x-$1)*(x-$1)+(y-$2)*(y-$2)<100 LIMIT 1',[x,y]);
   if(!near.rowCount){found=true;break;}
  }
  if(!found)throw Object.assign(Error('Aucun nouvel emplacement disponible'),{status:503});
  // Un nouveau token de tribu, jamais retourné : la session du compte reste valable.
  const key=hash(crypto.randomBytes(32).toString('hex'));
  const player=(await client.query(
   'INSERT INTO origins_players(name,token_hash,x,y,race,last_day,water,water_started_day) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,name,x,y,race,water',
   [name,key,x,y,race,worldDay(),STARTER_WATER,worldDay()])).rows[0];
  for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++)if(dx*dx+dy*dy<=25)
   await client.query('INSERT INTO origins_discoveries(player_id,x,y) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
     [player.id,x+dx,y+dy]);
  await client.query("INSERT INTO origins_buildings(player_id,x,y,kind) VALUES($1,$2,$3,'chief')",
    [player.id,x,y]);
  await placeStarterReservoir(client,player.id,x,y,race);
  {const start=starterStocks(race);await client.query('UPDATE origins_players SET wood=$2,stone=$3,food=$4,water=$5 WHERE id=$1',[player.id,start.wood,start.stone,start.food,start.water]);}
  await client.query(`INSERT INTO origins_people
    (player_id,name,age,job,born_day,aged_at_day,sex,rename_allowed)
    VALUES ($1,$3,24,'explorateur',$2,$2,'F',FALSE),
           ($1,$4,26,'savant',$2,$2,'M',FALSE)`,[player.id,worldDay(),femaleName,maleName]);
  await client.query('UPDATE origins_accounts SET player_id=$2 WHERE id=$1',[account.id,player.id]);
  await client.query('COMMIT');
  res.json({ok:true,player,accountPreserved:true,message:'Nouvelle tribu créée avec deux fondateurs'});
 }catch(e){
  await client.query('ROLLBACK');
  console.error('Réinitialisation de partie impossible :',e.code||e.message);
  res.status(e.status||500).json({error:e.status?e.message:'Impossible de recommencer la partie : ancienne sauvegarde conservée'});
 }finally{client.release()}
});
app.get('/api/admin/overview',adminAuth,async(req,res)=>{
 const [players,accounts,people,buildings,animals]=await Promise.all([
  pool.query('SELECT COUNT(*)::int AS n FROM origins_players'),pool.query('SELECT COUNT(*)::int AS n FROM origins_accounts'),pool.query('SELECT COUNT(*)::int AS n FROM origins_people'),pool.query('SELECT COUNT(*)::int AS n FROM origins_buildings'),pool.query('SELECT COUNT(*)::int AS n FROM origins_animals')]);
 res.json({world:WORLD,players:players.rows[0].n,accounts:accounts.rows[0].n,people:people.rows[0].n,buildings:buildings.rows[0].n,animals:animals.rows[0].n});
});
app.get('/api/admin/accounts',adminAuth,async(req,res)=>{
 const rows=await pool.query('SELECT id,email,role,player_id,suspended_at,created_at FROM origins_accounts ORDER BY id DESC LIMIT 100');
 res.json({accounts:rows.rows});
});
app.post('/api/admin/accounts/:id/suspension',adminAuth,throttle('admin-action',25,60*1000),async(req,res)=>{
 const id=Number(req.params.id),suspended=req.body?.suspended;
 if(!Number.isSafeInteger(id)||id<1||typeof suspended!=='boolean')return res.status(400).json({error:'Paramètres invalides'});
 if(id===Number(req.account.id))return res.status(403).json({error:'Impossible de suspendre son propre compte'});
 const client=await pool.connect();try{
  await client.query('BEGIN');
  const a=(await client.query('SELECT id,role FROM origins_accounts WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!a){await client.query('ROLLBACK');return res.status(404).json({error:'Compte introuvable'})}
  if(a.role==='admin'){await client.query('ROLLBACK');return res.status(403).json({error:'Protection des autres administrateurs'})}
  await client.query('UPDATE origins_accounts SET suspended_at=$2 WHERE id=$1',[id,suspended?new Date():null]);
  if(suspended)await client.query('DELETE FROM origins_account_sessions WHERE account_id=$1',[id]);
  await client.query('INSERT INTO origins_admin_audit(admin_account_id,target_account_id,action) VALUES($1,$2,$3)',[req.account.id,id,suspended?'suspend':'restore']);
  await client.query('COMMIT');res.json({ok:true});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
});
// Read-only administrator spectator: never changes discoveries or active village.
app.get('/api/admin/spectator',adminAuth,async(req,res)=>{
 const x=Number(req.query.x),y=Number(req.query.y);
 if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=WORLD||y>=WORLD)return res.status(400).json({error:'Coordonnées invalides'});
 const x0=Math.max(0,Math.min(WORLD-32,x-16)),y0=Math.max(0,Math.min(WORLD-32,y-16)),bounds=[x0,x0+31,y0,y0+31];
 const [villages,buildings,sites,works,trips,factions]=await Promise.all([
 pool.query('SELECT p.id,p.name,p.race,p.x,p.y,(SELECT count(*)::int FROM origins_people c WHERE c.player_id=p.id) AS population FROM origins_players p ORDER BY p.id'),
 pool.query('SELECT b.id,b.x,b.y,b.kind,b.level,b.player_id,p.name AS village FROM origins_buildings b JOIN origins_players p ON p.id=b.player_id WHERE b.x BETWEEN $1 AND $2 AND b.y BETWEEN $3 AND $4',bounds),
 pool.query('SELECT c.x,c.y,c.kind,c.started_at,c.duration_ms,c.player_id,p.name AS village FROM origins_construction_sites c JOIN origins_players p ON p.id=c.player_id WHERE c.completed_at IS NULL AND c.x BETWEEN $1 AND $2 AND c.y BETWEEN $3 AND $4',bounds),
 pool.query('SELECT w.x,w.y,w.kind,w.started_at,w.outward_ms,w.work_ms,w.return_ms,p.x AS home_x,p.y AS home_y,c.name,p.name AS village FROM origins_work_orders w JOIN origins_people c ON c.id=w.person_id JOIN origins_players p ON p.id=w.player_id WHERE w.completed_at IS NULL LIMIT 3000'),
 pool.query('SELECT e.x,e.y,e.started_at,e.outward_ms,e.stay_ms,e.return_ms,p.x AS home_x,p.y AS home_y,c.name,p.name AS village FROM origins_expeditions e JOIN origins_players p ON p.id=e.player_id LEFT JOIN origins_people c ON c.id=e.person_id WHERE e.completed_at IS NULL LIMIT 3000'),
 pool.query('SELECT x,y,name,kind,strength FROM origins_factions WHERE strength>0 AND x BETWEEN $1 AND $2 AND y BETWEEN $3 AND $4',bounds)
 ]);
 const terrainRows=Array.from({length:32},(_,dy)=>Array.from({length:32},(_,dx)=>biome(x0+dx,y0+dy)));
 res.json({x0,y0,terrain:terrainRows,villages:villages.rows,buildings:buildings.rows,sites:sites.rows,works:works.rows,trips:trips.rows,factions:factions.rows,now:Date.now()});
});
// Administrator-only world military intelligence; no discovery or player impersonation.
app.get('/api/admin/world/military',adminAuth,async(req,res)=>{
 try{
 const [armies,creatures]=await Promise.all([
 pool.query('SELECT g.id,g.player_id,p.name AS village,g.name,g.x,g.y,g.target_x,g.target_y,g.depart_at,g.arrival_at,g.composition,g.unit_hp,g.unit_xp,g.commander_id,g.victories FROM origins_army_groups g JOIN origins_players p ON p.id=g.player_id ORDER BY g.id'),
 pool.query('SELECT id,kind,x,y,hp FROM origins_creatures WHERE hp>0 ORDER BY id')
 ]);
 res.json({armies:armies.rows,creatures:creatures.rows});
 }catch(e){console.error('admin military map',e);res.status(500).json({error:'Données militaires indisponibles'});}
});
// Explicit, audited admin commands. No arbitrary SQL or player impersonation.
app.post('/api/admin/command',adminAuth,throttle('admin-command',30,60000),async(req,res)=>{
 const b=req.body||{},action=b.action,id=Number(b.tribeId),x=Number(b.x),y=Number(b.y),kind=String(b.kind||''),amount=Number(b.amount),c=await pool.connect();
 const fail=m=>{throw Object.assign(Error(m),{status:400})};
 const coords=()=>{if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=WORLD||y>=WORLD)fail('Coordonnées invalides');};
 try{await c.query('BEGIN');let result={};
 const needsTribe=['research_all','research_one','grant_units','rename_tribe','discover_area','heal_all','finish_research','army_return'].includes(action);
 if(needsTribe&&(!Number.isSafeInteger(id)||!(await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rowCount))fail('Tribu introuvable');
 if(action==='research_all'||action==='research_one'){
 const techs=action==='research_all'?WORKSHOP_TECHS:WORKSHOP_TECHS.filter(t=>t.id===kind);if(!techs.length)fail('Recherche inconnue');
 for(const t of techs)await c.query("INSERT INTO origins_workshop_research(player_id,tech_id,duration_ms,completed_at) VALUES($1,$2,1,now()) ON CONFLICT(player_id,tech_id) DO UPDATE SET completed_at=COALESCE(origins_workshop_research.completed_at,now())",[id,t.id]);result.count=techs.length;
 }else if(action==='finish_research'){result.count=(await c.query('UPDATE origins_workshop_research SET completed_at=now() WHERE player_id=$1 AND completed_at IS NULL',[id])).rowCount;
 }else if(action==='heal_all'){result.count=(await c.query('UPDATE origins_people SET health=100,hunger=100,energy=100,combat_hp=100 WHERE player_id=$1 AND health>0',[id])).rowCount;
 }else if(action==='rename_tribe'){const name=String(b.name||'').trim();if(name.length<2||name.length>25)fail('Nom de 2 à 25 caractères');await c.query('UPDATE origins_players SET name=$2 WHERE id=$1',[id,name]);
 }else if(action==='discover_area'){coords();if(!Number.isInteger(amount)||amount<1||amount>64)fail('Rayon de 1 à 64');result.count=(await c.query('INSERT INTO origins_discoveries(player_id,x,y) SELECT $1,a,b FROM generate_series($2::int,$3::int) a CROSS JOIN generate_series($4::int,$5::int) b ON CONFLICT DO NOTHING',[id,Math.max(0,x-amount),Math.min(WORLD-1,x+amount),Math.max(0,y-amount),Math.min(WORLD-1,y+amount)])).rowCount;
 }else if(action==='grant_units'){const u=MILITARY_UNITS.find(t=>t.id===kind);if(!u||!Number.isInteger(amount)||amount<1||amount>100)fail('Unité ou quantité invalide');const p=(await c.query('SELECT race FROM origins_players WHERE id=$1',[id])).rows[0];if(u.race&&u.race!==p.race)fail('Unité raciale incompatible');await c.query('INSERT INTO origins_troops(player_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);const t=(await c.query('SELECT * FROM origins_troops WHERE player_id=$1 FOR UPDATE',[id])).rows[0];const levels=(await c.query("SELECT level FROM origins_buildings WHERE player_id=$1 AND kind='barracks'",[id])).rows;const pop=Number((await c.query('SELECT count(*)::int AS n FROM origins_people WHERE player_id=$1 AND age>=16 AND health>20',[id])).rows[0].n);const cap=troopCapacity(levels.map(l=>l.level));if(Number(t.soldiers)+amount>cap)fail('Capacité de garnison insuffisante : '+cap);const composition=t.composition||{};composition[kind]=Number(composition[kind]||0)+amount;await c.query('UPDATE origins_troops SET soldiers=soldiers+$2,composition=$3::jsonb WHERE player_id=$1',[id,amount,JSON.stringify(composition)]);result.count=amount;
 }else if(action==='army_return'){const armyId=Number(b.armyId);if(!Number.isSafeInteger(armyId))fail('Armée invalide');result.count=(await c.query('UPDATE origins_army_groups g SET x=p.x,y=p.y,target_x=NULL,target_y=NULL,depart_at=NULL,arrival_at=NULL,hunt_target=NULL,unit_heal_at=now() FROM origins_players p WHERE g.player_id=p.id AND p.id=$1 AND g.id=$2',[id,armyId])).rowCount;if(!result.count)fail('Armée introuvable');
 }else if(action==='spawn_creature'){coords();const def=CREATURES[kind];if(!def||!Object.hasOwn(CREATURES,kind))fail('Créature inconnue');if(!def.biomes.includes(biome(x,y)))fail('Biome incompatible');const row=(await c.query('INSERT INTO origins_creatures(kind,x,y,home_x,home_y,hp) VALUES($1,$2,$3,$2,$3,$4) ON CONFLICT(x,y) DO NOTHING RETURNING id',[kind,x,y,def.hp])).rows[0];if(!row)fail('Parcelle déjà occupée par une créature');result.id=row.id;
 }else if(action==='remove_creature'){const cid=Number(b.creatureId);if(!Number.isSafeInteger(cid)||cid<1)fail('Créature invalide');result.count=(await c.query('DELETE FROM origins_creatures WHERE id=$1',[cid])).rowCount;
 }else fail('Commande inconnue');
 if(needsTribe)await appendAdminAudit(c,req.account.id,id,action,{kind,amount,x,y,result});else await c.query('INSERT INTO origins_admin_audit(admin_account_id,action,details) VALUES($1,$2,$3::jsonb)',[req.account.id,action,JSON.stringify({kind,x,y,result})]);
 await c.query('COMMIT');res.json({ok:true,...result});
 }catch(e){await c.query('ROLLBACK');if(!e.status)console.error('admin command',e);res.status(e.status||500).json({error:e.status?e.message:'Commande administrative impossible'});}finally{c.release();}
});
app.get('/api/admin/command/catalog',adminAuth,(req,res)=>res.json({units:MILITARY_UNITS.map(({id,name,race})=>({id,name,race})),creatures:Object.entries(CREATURES).map(([id,v])=>({id,name:v.name})),research:WORKSHOP_TECHS.map(t=>({id:t.id,name:t.name||t.id}))}));
app.get('/api/admin/players',adminAuth,async(req,res)=>{
 const rows=await pool.query(`SELECT p.id,p.name,p.x,p.y,p.race,p.created_at,a.email AS account_email
 FROM origins_players p LEFT JOIN origins_accounts a ON a.player_id=p.id ORDER BY p.id DESC LIMIT 100`);
 res.json({players:rows.rows});
});
// V58 — Console administrateur : lecture complète sous session admin uniquement.
const validAdminId=value=>Number.isSafeInteger(Number(value))&&Number(value)>0&&String(value).trim()!=='';
async function appendAdminAudit(client,accountId,playerId,action,details={}){
 const owner=(await client.query('SELECT id FROM origins_accounts WHERE player_id=$1 LIMIT 1',[playerId])).rows[0];
 await client.query(`INSERT INTO origins_admin_audit
  (admin_account_id,target_account_id,target_player_id,action,details)
  VALUES($1,$2,$3,$4,$5::jsonb)`,
  [accountId,owner?.id||null,playerId,action,JSON.stringify(details)]);
}
app.get('/api/admin/tribes/:id',adminAuth,async(req,res)=>{
 if(!validAdminId(req.params.id))return res.status(400).json({error:'Identifiant de tribu invalide'});
 const id=Number(req.params.id);
 const exists=await pool.query('SELECT 1 FROM origins_players WHERE id=$1',[id]);
 if(!exists.rowCount)return res.status(404).json({error:'Tribu introuvable'});
 await syncVillage(id);
 const [p,stores,people,sites,works,exp,animals,buildings]=await Promise.all([
  pool.query(`SELECT p.id,p.name,p.race,p.wood,p.stone,p.food,p.knowledge,
    p.x,p.y,p.last_day,p.free_construction,a.email AS account_email
    FROM origins_players p LEFT JOIN origins_accounts a ON a.player_id=p.id
    WHERE p.id=$1`,[id]),
  pool.query("SELECT COUNT(*)::int AS n FROM origins_buildings WHERE player_id=$1 AND kind='store'",[id]),
  pool.query(`SELECT p.id,p.name,p.age,p.job,p.sex,p.health,p.hunger,p.energy,
     p.training_until_day,p.training_job,COALESCE(x.xp,0) AS xp
     FROM origins_people p LEFT JOIN origins_profession_xp x
      ON x.person_id=p.id AND x.job=p.job WHERE p.player_id=$1 ORDER BY p.id LIMIT 100`,[id]),
  pool.query(`SELECT c.id,c.x,c.y,c.kind,c.started_at,c.duration_ms,c.worker_id,
     p.name AS worker_name FROM origins_construction_sites c
     LEFT JOIN origins_people p ON p.id=c.worker_id
     WHERE c.player_id=$1 AND c.completed_at IS NULL ORDER BY c.id LIMIT 100`,[id]),
  pool.query(`SELECT id,kind,person_id,x,y,started_at,outward_ms,work_ms,return_ms
     FROM origins_work_orders WHERE player_id=$1 AND completed_at IS NULL ORDER BY id LIMIT 100`,[id]),
  pool.query('SELECT id,x,y,started_at,completed_at FROM origins_expeditions WHERE player_id=$1 AND completed_at IS NULL',[id]),
  pool.query('SELECT COUNT(*)::int AS n FROM origins_animals WHERE player_id=$1',[id]),
  pool.query(`SELECT b.id,b.kind,b.x,b.y,b.level,EXISTS(
    SELECT 1 FROM origins_construction_sites c WHERE c.player_id=b.player_id
     AND c.completed_at IS NULL AND (c.building_id=b.id OR (c.x=b.x AND c.y=b.y))
   ) AS has_active_site FROM origins_buildings b WHERE b.player_id=$1 ORDER BY b.kind,b.id`,[id])
 ]);
 const tribe=p.rows[0];
 res.json({tribe,availableJobs:allowedJobs(tribe.race),caps:await playerStorageCaps(pool,id),stores:stores.rows[0].n,
  people:people.rows.map(person=>({...person,level:professionLevel(person.xp)})),
  buildings:buildings.rows,sites:sites.rows,workOrders:works.rows,expedition:exp.rows[0]||null,animalCount:animals.rows[0].n,
  world:worldClock()});
});
app.get('/api/admin/audit',adminAuth,async(req,res)=>{
 const rows=await pool.query(`SELECT x.id,x.action,x.details,x.created_at,x.target_player_id,
  a.email AS admin_email,p.name AS tribe_name
  FROM origins_admin_audit x JOIN origins_accounts a ON a.id=x.admin_account_id
  LEFT JOIN origins_players p ON p.id=x.target_player_id
  ORDER BY x.id DESC LIMIT 80`);
 res.json({entries:rows.rows});
});
// Mutations administrateur V58 : transactions, rôle, limites et journal obligatoires.
// Administrative relocation: preview and commit use the same validated plan.
app.post('/api/admin/tribes/:id/relocate',adminAuth,throttle('admin-relocate',15,60000),async(req,res)=>{
 if(!validAdminId(req.params.id)||!validateCoord(req.body?.x,req.body?.y))return res.status(400).json({error:'Coordonnées ou tribu invalides'});
 const id=Number(req.params.id),tx=req.body.x,ty=req.body.y,preview=req.body.preview!==false;
 const c=await pool.connect();
 const reject=message=>{throw Object.assign(Error(message),{status:409})};
 try{
  await c.query('BEGIN');
  await c.query('SELECT pg_advisory_xact_lock(894011)');
  await c.query('SELECT pg_advisory_xact_lock(511303)');
  const p=(await c.query('SELECT id,name,race,x,y FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!p)reject('Tribu introuvable');
  if((await c.query('SELECT 1 FROM origins_secondary_cities WHERE player_id=$1 LIMIT 1',[id])).rowCount)reject('Déménagement indisponible pour les tribus possédant une colonie');
  const buildings=(await c.query('SELECT id,kind,x,y,rotation FROM origins_buildings WHERE player_id=$1 FOR UPDATE',[id])).rows;
  const sites=(await c.query('SELECT id,kind,x,y,rotation FROM origins_construction_sites WHERE player_id=$1 AND completed_at IS NULL FOR UPDATE',[id])).rows;
  const active=(await c.query(`SELECT EXISTS(SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND completed_at IS NULL) OR EXISTS(SELECT 1 FROM origins_expeditions WHERE player_id=$1 AND completed_at IS NULL) OR EXISTS(SELECT 1 FROM origins_scout_missions WHERE (player_id=$1 OR target_player_id=$1) AND completed_at IS NULL) OR EXISTS(SELECT 1 FROM origins_caravans WHERE (sender_id=$1 OR target_id=$1) AND status<>'completed') OR EXISTS(SELECT 1 FROM origins_mining WHERE player_id=$1 AND completed_at IS NULL) AS busy`,[id])).rows[0].busy;
  if(active)reject('Attends le retour des expéditions, récoltes, caravanes et missions avant de déménager');
  const others=(await c.query('SELECT id,x,y FROM origins_players WHERE id<>$1 UNION ALL SELECT player_id AS id,x,y FROM origins_secondary_cities',[id])).rows;
  const occupied=(await c.query(`SELECT b.x,b.y,b.kind,b.rotation,p.race FROM origins_buildings b JOIN origins_players p ON p.id=b.player_id WHERE b.player_id<>$1
   UNION ALL SELECT b.x,b.y,b.kind,b.rotation,p.race FROM origins_construction_sites b JOIN origins_players p ON p.id=b.player_id WHERE b.player_id<>$1 AND b.completed_at IS NULL`,[id])).rows;
  const territories=(await c.query('SELECT sx,sy,owner_id FROM origins_territories WHERE owner_id<>$1',[id])).rows;
  const factions=(await c.query('SELECT x,y FROM origins_factions WHERE strength>0')).rows;
  const candidates=[];
  const radius=req.body.nearby===true?35:0;
  for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
   const x=tx+dx,y=ty+dy;
   if(Math.hypot(dx,dy)>radius||!validateCoord(x,y)||!raceTerrainAllowed(p.race,x,y))continue;
   if(others.some(q=>Math.hypot(q.x-x,q.y-y)<15)||factions.some(q=>Math.hypot(q.x-x,q.y-y)<5))continue;
   if(!aquaticRace(p.race)&&!hasNearbyFreshWater(x,y))continue;
   if(!starterResourcesAvailable(p.race,x,y))continue;
   const shiftX=x-p.x,shiftY=y-p.y;
   const moved=[...buildings,...sites].map(b=>({...b,race:p.race,x:b.x+shiftX,y:b.y+shiftY}));
   if(moved.some(b=>!validateCoord(b.x,b.y)||!raceTerrainAllowed(p.race,b.x,b.y)||occupied.some(q=>Math.abs(q.x-b.x)<12&&Math.abs(q.y-b.y)<12&&buildingsOverlap(b,q))||territories.some(q=>q.sx===Math.floor(b.x/8)&&q.sy===Math.floor(b.y/8))))continue;
   if(territories.some(q=>q.sx===Math.floor(x/8)&&q.sy===Math.floor(y/8)))continue;
   candidates.push({x,y,distance:Math.hypot(dx,dy),preferred:preferredRaceBiome(p.race,x,y)});
  }
  candidates.sort((a,b)=>a.distance-b.distance||Number(b.preferred)-Number(a.preferred));
  const dest=candidates[0];if(!dest)reject('Aucun terrain libre et viable trouvé : essaie d’autres coordonnées');
  const dx=dest.x-p.x,dy=dest.y-p.y;
  const plan={name:p.name,from:{x:p.x,y:p.y},to:{x:dest.x,y:dest.y},buildings:buildings.length,sites:sites.length};
  if(preview){await c.query('ROLLBACK');return res.json({ok:true,preview:true,...plan});}
  if(req.body.nearby===true)reject('Confirme les coordonnées exactes proposées par l’aperçu');
  if(dx||dy){
   await c.query('UPDATE origins_buildings SET x=x+$2,y=y+$3 WHERE player_id=$1',[id,dx,dy]);
   await c.query('UPDATE origins_construction_sites SET x=x+$2,y=y+$3 WHERE player_id=$1 AND completed_at IS NULL',[id,dx,dy]);
   await c.query('UPDATE origins_players SET x=$2,y=$3 WHERE id=$1',[id,dest.x,dest.y]);
   const reveal=new Map();
   for(const b of [{x:p.x,y:p.y},...buildings,...sites])for(let ay=-5;ay<=5;ay++)for(let ax=-5;ax<=5;ax++){
    const x=b.x+dx+ax,y=b.y+dy+ay;if(ax*ax+ay*ay<=25&&validateCoord(x,y))reveal.set(x+','+y,[x,y]);
   }
   for(const [x,y] of reveal.values())await c.query('INSERT INTO origins_discoveries(player_id,x,y) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,x,y]);
   await appendAdminAudit(c,req.account.id,id,'village_relocation',plan);
  }
  await c.query('COMMIT');res.json({ok:true,...plan});
 }catch(e){await c.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Déménagement impossible : aucune modification enregistrée'});}finally{c.release();}
});
app.post('/api/admin/tribes/:id/resources',adminAuth,throttle('admin-resources',35,60*1000),async(req,res)=>{
 if(!validAdminId(req.params.id))return res.status(400).json({error:'Tribu invalide'});
 const id=Number(req.params.id),kind=req.body?.resource,mode=req.body?.mode,amount=req.body?.amount;
 const basicKeys=['wood','stone','food','water','knowledge'];
 const rareKeys=[...new Set([...Object.values(RACIAL_MATERIALS),"toad_mucus","dragon_fire","mermaid_scale","naga_venom","fairy_essence","human_parchment","dwarf_rune","elf_heartwood","orc_fang","troll_resin","tree_sap","centaur_hair","penguin_ice","golem_core","ant_chitin","myconid_spore","copper","tin","bronze_ingot","iron","gold","iron_ingot","gold_ingot","coin"])];
 const keys=[...basicKeys,...rareKeys];
 if(![...keys,'all'].includes(kind)||!['add','remove','set','fill'].includes(mode))
  return res.status(400).json({error:'Ressource ou opération invalide'});
 if(mode!=='fill'&&(!Number.isSafeInteger(amount)||amount<0||amount>1000))
  return res.status(400).json({error:'Quantité entière entre 0 et 1000 requise'});
 if(mode==='fill'&&rareKeys.includes(kind))return res.status(400).json({error:'Ce matériau n’a pas de capacité maximale : utilise Ajouter ou Définir'});
 await syncVillage(id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const current=(await client.query(
   'SELECT id,wood,stone,food,water,knowledge FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!current)throw Object.assign(Error('Tribu introuvable'),{status:404});
  const caps=await playerStorageCaps(client,id),chosen=kind==='all'?(mode==='fill'?basicKeys:keys):[kind],previous={},updated={},delta={};
  for(const key of chosen){
   const isRare=rareKeys.includes(key);
   const before=isRare?Number((await client.query('SELECT quantity FROM origins_rare_inventory WHERE player_id=$1 AND kind=$2 FOR UPDATE',[id,key])).rows[0]?.quantity||0):Number(current[key]),max=isRare?2147483647:caps[key];
   let after=before;
   if(mode==='fill')after=max;
   else if(mode==='add')after=before+Math.min(Number(amount),Math.max(0,max-before));
   else if(mode==='remove')after=Math.max(0,before-Number(amount));
   else after=Math.min(Number(amount),max);
   previous[key]=before;updated[key]=after;delta[key]=after-before;
   if(isRare){
    if(mode==='add')await client.query('INSERT INTO origins_rare_inventory(player_id,kind,quantity) VALUES($1,$2,$3) ON CONFLICT(player_id,kind) DO UPDATE SET quantity=LEAST(2147483647::bigint,origins_rare_inventory.quantity::bigint+EXCLUDED.quantity)::int',[id,key,after-before]);
    else await client.query('INSERT INTO origins_rare_inventory(player_id,kind,quantity) VALUES($1,$2,$3) ON CONFLICT(player_id,kind) DO UPDATE SET quantity=EXCLUDED.quantity',[id,key,after]);
   }else await client.query(`UPDATE origins_players SET ${key}=$2 WHERE id=$1`,[id,after]);
  }
  await appendAdminAudit(client,req.account.id,id,'resource_edit',{kind,mode,amount:mode==='fill'?null:amount,previous,updated,delta,caps});
  await client.query('COMMIT');
  res.json({ok:true,caps,previous,updated,delta});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Modification des ressources impossible'})}
 finally{client.release()}
});
// V58.2 : les habitants ajoutés par admin sont des arrivants non apparentés.
app.post('/api/admin/tribes/:id/people',adminAuth,throttle('admin-add-person',12,60*1000),async(req,res)=>{
 if(!validAdminId(req.params.id))return res.status(400).json({error:'Tribu invalide'});
 const id=Number(req.params.id);
 const name=typeof req.body?.name==='string'?req.body.name.trim():'';
 const age=req.body?.age,sex=req.body?.sex,job=req.body?.job||'sans métier';
 if(name.length<2||name.length>24||![...name].every(ch=>ch.charCodeAt(0)>=32))
  return res.status(400).json({error:'Prénom requis (2 à 24 caractères)'});
 if(!Number.isSafeInteger(age)||age<0||age>99||!['M','F'].includes(sex)||typeof job!=='string')
  return res.status(400).json({error:'Âge (0 à 99), sexe ou métier invalide'});
 if(age<16&&job!=='sans métier')return res.status(400).json({error:'Un enfant de moins de 16 ans ne peut pas avoir de métier'});
 await syncVillage(id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT id,race FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!player)throw Object.assign(Error('Tribu introuvable'),{status:404});
  if(!allowedJobs(player.race).includes(job))throw Object.assign(Error('Métier non disponible pour ce peuple'),{status:400});
  const count=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_people WHERE player_id=$1',[id])).rows[0].n);
  const maxPopulation=await villagePopulationCap(client,id);
  if(count>=maxPopulation)throw Object.assign(Error('Maximum de '+maxPopulation+' habitants : améliore le centre de civilisation'),{status:409});
  const home=(await client.query(`SELECT b.id FROM origins_buildings b
    LEFT JOIN origins_people p ON p.home_building_id=b.id AND p.player_id=$1
    WHERE b.player_id=$1 AND b.kind='hut'
    GROUP BY b.id HAVING COALESCE(SUM(CASE WHEN p.id IS NULL THEN 0 WHEN p.age<8 THEN .5 ELSE 1 END),0)+1<=3+GREATEST(0,MAX(b.level)-1) ORDER BY b.id LIMIT 1`,[id])).rows[0];
  const citizen=(await client.query(`INSERT INTO origins_people
    (player_id,name,age,sex,job,born_day,aged_at_day,hunger,energy,health,
      home_building_id,rename_allowed,mother_id,father_id)
    VALUES($1,$2,$3,$4,$5,$6,$6,100,100,100,$7,FALSE,NULL,NULL)
    RETURNING id,name,age,sex,job,home_building_id`,
    [id,name,age,sex,job,worldDay(),home?.id||null])).rows[0];
  await appendAdminAudit(client,req.account.id,id,'create_person',
   {personId:citizen.id,name,age,sex,job,homeBuildingId:home?.id||null});
  await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',
   [id,'arrival','👤 '+name+' rejoint la tribu par intervention administrative.',worldDay()]);
  await client.query('COMMIT');
  res.status(201).json({ok:true,citizen,homeless:!home});
 }catch(e){
  await client.query('ROLLBACK');
  res.status(e.status||500).json({error:e.status?e.message:'Impossible de créer cet habitant'});
 }finally{client.release()}
});
// V58.2 : édition d'un habitant sans réécriture de sa généalogie.
app.post('/api/admin/tribes/:id/people/:personId/edit',adminAuth,throttle('admin-edit-person',25,60*1000),async(req,res)=>{
 if(!validAdminId(req.params.id)||!validAdminId(req.params.personId))
  return res.status(400).json({error:'Identifiants invalides'});
 const id=Number(req.params.id),personId=Number(req.params.personId);
 const name=typeof req.body?.name==='string'?req.body.name.trim():'';
 const {age,sex,job,health,hunger,energy}=req.body||{};
 if(name.length<2||name.length>24||![...name].every(ch=>ch.charCodeAt(0)>=32))
  return res.status(400).json({error:'Prénom requis (2 à 24 caractères)'});
 if(!Number.isSafeInteger(age)||age<0||age>99||!['M','F'].includes(sex)||typeof job!=='string')
  return res.status(400).json({error:'Âge (0 à 99), sexe ou métier invalide'});
 if(age<16&&job!=='sans métier')
  return res.status(400).json({error:'Un enfant de moins de 16 ans ne peut pas avoir de métier'});
 if(![health,hunger,energy].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100))
  return res.status(400).json({error:'Santé, faim et énergie doivent être entre 0 et 100'});
 await syncVillage(id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT id,race FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!player)throw Object.assign(Error('Tribu introuvable'),{status:404});
  if(!allowedJobs(player.race).includes(job))throw Object.assign(Error('Métier non disponible pour ce peuple'),{status:400});
  const old=(await client.query(`SELECT id,name,age,sex,job,health,hunger,energy
    FROM origins_people WHERE id=$1 AND player_id=$2 FOR UPDATE`,[personId,id])).rows[0];
  if(!old)throw Object.assign(Error('Habitant introuvable'),{status:404});
  const active=(await client.query(`SELECT
    EXISTS(SELECT 1 FROM origins_construction_sites WHERE player_id=$1 AND worker_id=$2 AND completed_at IS NULL)
    OR EXISTS(SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND person_id=$2 AND completed_at IS NULL)
    AS busy`,[id,personId])).rows[0].busy;
  if(active&&(old.job!==job||age<16))
   throw Object.assign(Error('Cet habitant est en mission ou sur un chantier : tu ne peux pas changer son métier ni le rendre mineur'),{status:409});
  if(old.sex!==sex){
   const related=(await client.query(`SELECT
     EXISTS(SELECT 1 FROM origins_couples WHERE player_id=$1 AND (mother_id=$2 OR father_id=$2))
     OR EXISTS(SELECT 1 FROM origins_people WHERE player_id=$1 AND (mother_id=$2 OR father_id=$2))
     AS related`,[id,personId])).rows[0].related;
   if(related)throw Object.assign(Error('Le sexe ne peut pas être modifié pour un parent ou un membre de couple afin de préserver la généalogie'),{status:409});
  }
  const changedJob=old.job!==job;
  const person=(await client.query(`UPDATE origins_people
    SET name=$3,age=$4,aged_at_day=$5,sex=$6,job=$7,
      training_job=CASE WHEN $8 THEN NULL ELSE training_job END,
      training_until_day=CASE WHEN $8 THEN NULL ELSE training_until_day END,
      health=$9,hunger=$10,energy=$11
    WHERE id=$1 AND player_id=$2
    RETURNING id,name,age,sex,job,health,hunger,energy`,
    [personId,id,name,age,worldDay(),sex,job,changedJob,health,hunger,energy])).rows[0];
  await appendAdminAudit(client,req.account.id,id,'edit_person',
   {personId,previous:old,updated:person});
  await client.query('COMMIT');res.json({ok:true,person});
 }catch(e){
  await client.query('ROLLBACK');
  res.status(e.status||500).json({error:e.status?e.message:'Modification impossible'});
 }finally{client.release()}
});
app.post('/api/admin/tribes/:id/people/:personId',adminAuth,throttle('admin-people',35,60*1000),async(req,res)=>{
 if(!validAdminId(req.params.id)||!validAdminId(req.params.personId))
  return res.status(400).json({error:'Identifiants invalides'});
 const id=Number(req.params.id),personId=Number(req.params.personId),action=req.body?.action;
 if(!['heal','xp'].includes(action))return res.status(400).json({error:'Action non autorisée'});
 const xp=Number(req.body?.amount);
 if(action==='xp'&&(!Number.isSafeInteger(xp)||xp<1||xp>1000))
  return res.status(400).json({error:'Expérience : entre 1 et 1000 XP'});
 await syncVillage(id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!player)throw Object.assign(Error('Tribu introuvable'),{status:404});
  const person=(await client.query(`SELECT id,name,job,hunger,energy,health
    FROM origins_people WHERE id=$1 AND player_id=$2 FOR UPDATE`,[personId,id])).rows[0];
  if(!person)throw Object.assign(Error('Habitant introuvable'),{status:404});
  let result;
  if(action==='heal'){
   const healed=(await client.query(`UPDATE origins_people SET hunger=100,energy=100,health=100
     WHERE id=$1 AND player_id=$2 RETURNING id,name,hunger,energy,health`,[personId,id])).rows[0];
   result={person:healed};
  }else{
   if(person.job==='sans métier')throw Object.assign(Error('Assigne d’abord un métier à cet habitant'),{status:409});
   const skill=await grantProfessionXp(client,id,personId,person.job,xp,person.name);
   result={personId,job:person.job,skill};
  }
  await appendAdminAudit(client,req.account.id,id,action==='heal'?'heal_person':'award_xp',
   {personId,name:person.name,job:person.job,amount:action==='xp'?xp:null,previous:{hunger:person.hunger,energy:person.energy,health:person.health}});
  await client.query('COMMIT');res.json({ok:true,...result});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de modifier cet habitant'})}
 finally{client.release()}
});
app.post('/api/admin/tribes/:id/free-construction',adminAuth,
 throttle('admin-free-construction',25,60*1000),async(req,res)=>{
 if(!validAdminId(req.params.id)||typeof req.body?.enabled!=='boolean')
  return res.status(400).json({error:'Tribu ou réglage invalide'});
 const id=Number(req.params.id),enabled=req.body.enabled;
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const tribe=(await client.query('SELECT free_construction FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!tribe)throw Object.assign(Error('Tribu introuvable'),{status:404});
  if(tribe.free_construction!==enabled){
   await client.query('UPDATE origins_players SET free_construction=$2 WHERE id=$1',[id,enabled]);
   await appendAdminAudit(client,req.account.id,id,'free_construction',{previous:tribe.free_construction,enabled});
  }
  await client.query('COMMIT');
  res.json({ok:true,enabled});
 }catch(e){
  await client.query('ROLLBACK');
  if(!e.status)console.error('Mode construction libre',e);
  res.status(e.status||500).json({error:e.status?e.message:'Impossible de modifier le mode construction libre'});
 }finally{client.release()}
});
app.post('/api/admin/tribes/:id/buildings/:buildingId/level',adminAuth,
 throttle('admin-building-level',25,60*1000),async(req,res)=>{
 if(!validAdminId(req.params.id)||!validAdminId(req.params.buildingId))
  return res.status(400).json({error:'Identifiant invalide'});
 const id=Number(req.params.id),buildingId=Number(req.params.buildingId);
 const level=req.body?.level;
 if(!Number.isInteger(level)||level<2||level>5)
  return res.status(400).json({error:'Choisis un niveau entier entre 2 et 5'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!player)throw Object.assign(Error('Tribu introuvable'),{status:404});
  const building=(await client.query(
   'SELECT id,kind,x,y,level,rotation FROM origins_buildings WHERE id=$1 AND player_id=$2 FOR UPDATE',
   [buildingId,id])).rows[0];
  if(!building)throw Object.assign(Error('Bâtiment introuvable dans cette tribu'),{status:404});
  const previousLevel=Number(building.level)||1;
  if(level<=previousLevel)throw Object.assign(Error('Choisis un niveau supérieur au niveau actuel'),{status:409});
  const active=(await client.query(`SELECT 1 FROM origins_construction_sites WHERE player_id=$1
    AND completed_at IS NULL AND (building_id=$2 OR (x=$3 AND y=$4)) LIMIT 1`,
    [id,buildingId,building.x,building.y])).rowCount;
  if(active)throw Object.assign(Error('Termine le chantier en cours avant de changer le niveau'),{status:409});
  const updated=(await client.query('UPDATE origins_buildings SET level=$3 WHERE id=$1 AND player_id=$2 RETURNING id,kind,x,y,level',
   [buildingId,id,level])).rows[0];
  if(updated.kind==='hut')await autoHouseCitizens(client,id);
  await appendAdminAudit(client,req.account.id,id,'upgrade_building',
   {buildingId,kind:building.kind,x:building.x,y:building.y,previousLevel,level});
  await client.query('COMMIT');
  res.json({ok:true,building:updated});
 }catch(e){
  await client.query('ROLLBACK');
  if(!e.status)console.error('Changement de niveau administratif',e);
  res.status(e.status||500).json({error:e.status?e.message:'Impossible de changer le niveau du bâtiment'});
 }finally{client.release()}
});
app.post('/api/admin/tribes/:id/sites/:siteId/complete',adminAuth,throttle('admin-sites',15,60*1000),async(req,res)=>{
 if(!validAdminId(req.params.id)||!validAdminId(req.params.siteId))
  return res.status(400).json({error:'Identifiant invalide'});
 const id=Number(req.params.id),siteId=Number(req.params.siteId);
 await syncVillage(id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!player)throw Object.assign(Error('Tribu introuvable'),{status:404});
  const site=(await client.query(`SELECT id,x,y,kind,started_at,duration_ms
    FROM origins_construction_sites WHERE id=$1 AND player_id=$2 AND completed_at IS NULL FOR UPDATE`,
    [siteId,id])).rows[0];
  if(!site)throw Object.assign(Error('Chantier absent ou déjà terminé'),{status:409});
  await client.query(`UPDATE origins_construction_sites SET
    started_at=now()-(duration_ms+1000)*interval '1 millisecond'
    WHERE id=$1 AND player_id=$2`,[siteId,id]);
  await finishConstructions(client,id);
  const completed=(await client.query(`SELECT building_id,completed_at FROM origins_construction_sites
    WHERE id=$1 AND player_id=$2`,[siteId,id])).rows[0];
  if(!completed?.building_id)throw Error('Le chantier n’a pas pu être achevé');
  await appendAdminAudit(client,req.account.id,id,'complete_site',
   {siteId,kind:site.kind,x:site.x,y:site.y,buildingId:completed.building_id});
  await client.query('COMMIT');res.json({ok:true,siteId,buildingId:completed.building_id});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de terminer le chantier'})}
 finally{client.release()}
});
function validateCoord(x,y){return Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<WORLD&&y<WORLD;}
app.get('/api/health',async(req,res)=>{try{await pool.query('SELECT 1');res.json({ok:true,world:WORLD,version:133,release:'133.0',geography:HYDROLOGY_RELEASE,day:worldDay(),season:season(),weather:weather(),clock:worldClock()})}catch{res.status(503).json({ok:false})}});
async function createStartingTribe({name,race,femaleName,maleName,bot=null,accountId=null,adminTest=false}){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(894011)');
    if(accountId!==null){const a=(await client.query('SELECT player_id,role FROM origins_accounts WHERE id=$1 AND suspended_at IS NULL FOR UPDATE',[accountId])).rows[0];if(!a||(adminTest?(a.role!=='admin'||!a.player_id):!!a.player_id))throw Object.assign(Error('Compte indisponible pour cette fondation'),{status:409});if(adminTest){const existing=await client.query('SELECT 1 FROM origins_account_villages v JOIN origins_players p ON p.id=v.village_id WHERE v.account_id=$1 AND p.admin_test AND p.race=$2',[accountId,race]);if(existing.rowCount)throw Object.assign(Error('Un profil de test existe déjà pour ce peuple'),{status:409});}}
    const count=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_players')).rows[0].n);
    if(count>=2000)throw Object.assign(Error('Monde complet'),{status:409});
    let x,y,found=false;
    for(let i=0;i<24000;i++){[x,y]=spawnCandidate(count,i,race);
      if(!raceTerrainAllowed(race,x,y))continue;
   
   
   if(!preferredRaceBiome(race,x,y))continue;
   if(aquaticRace(race)&&(!aquaticStart(x,y)||waterSourceInfo(x,y)?.type!=='sea'))continue;
   if(!aquaticRace(race)&&!hasNearbyFreshWater(x,y))continue;
   if(!starterResourcesAvailable(race,x,y))continue;
      const near=await client.query('SELECT 1 FROM origins_players WHERE (x-$1)*(x-$1)+(y-$2)*(y-$2)<$3 LIMIT 1',[x,y,WORLD===512?225:100]);
      if(!near.rowCount){found=true;break}
    }
    if(!found)throw Object.assign(Error('Aucun emplacement disponible'),{status:503});
    const token=crypto.randomBytes(32).toString('hex');
    const p=(await client.query('INSERT INTO origins_players(name,token_hash,x,y,race,water,water_started_day) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,name,x,y,race,water',[name,hash(token),x,y,race,STARTER_WATER,worldDay()])).rows[0];
    const cells=[];for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++)if(dx*dx+dy*dy<=25)cells.push([p.id,x+dx,y+dy]);
    for(const [id,a,b] of cells)await client.query('INSERT INTO origins_discoveries(player_id,x,y) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,a,b]);
    await client.query('INSERT INTO origins_buildings(player_id,x,y,kind) VALUES($1,$2,$3,$4)',[p.id,x,y,'chief']);
    await placeStarterReservoir(client,p.id,x,y,race);
    {const start=starterStocks(race);await client.query('UPDATE origins_players SET wood=$2,stone=$3,food=$4,water=$5 WHERE id=$1',[p.id,start.wood,start.stone,start.food,start.water]);}
    await client.query(`UPDATE origins_players SET last_day=$2 WHERE id=$1`,[p.id,worldDay()]);
    await client.query(`INSERT INTO origins_people(player_id,name,age,job,born_day,aged_at_day,sex) VALUES
      ($1,$3,24,'explorateur',$2,$2,'F'),($1,$4,26,'savant',$2,$2,'M')`,[p.id,worldDay(),femaleName,maleName]);
    if(bot)await client.query('INSERT INTO origins_bots(player_id,race,slot,profile,token,created_day) VALUES($1,$2,$3,$4,$5,$6)',[p.id,race,bot.slot,bot.profile,token,worldDay()]);
    if(accountId!==null){if(adminTest){await client.query('UPDATE origins_players SET admin_test=TRUE WHERE id=$1',[p.id]);await client.query('INSERT INTO origins_account_villages(account_id,village_id) VALUES($1,$2)',[accountId,p.id]);}else await client.query('UPDATE origins_accounts SET player_id=$1 WHERE id=$2',[p.id,accountId]);await client.query('UPDATE origins_players SET token_hash=$2 WHERE id=$1',[p.id,hash(crypto.randomBytes(32).toString('hex'))]);}
    await client.query('COMMIT');return {token:accountId===null?token:undefined,player:p,worldSize:WORLD};
  }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
app.post('/api/admin/test-peoples',adminAuth,throttle('admin-test-peoples',20,60*60*1000),async(req,res)=>{const race=req.body?.race;if(typeof race!=='string'||!Object.hasOwn(RACES,race))return res.status(400).json({error:'Peuple invalide'});try{const result=await createStartingTribe({name:'Test '+RACES[race],race,femaleName:'Ada',maleName:'Noé',accountId:req.account.id,adminTest:true});res.status(201).json({city:result.player});}catch(e){if(!e.status)console.error(e);res.status(e.status||500).json({error:e.status?e.message:'Fondation impossible'});}});
app.post('/api/join',throttle('join',8,60*60*1000),async(req,res)=>{
  if(!nameOk(req.body?.name))return res.status(400).json({error:'Nom entre 2 et 25 caractères'});
  const femaleName=String(req.body?.femaleName??'Ada').trim(),maleName=String(req.body?.maleName??'Noé').trim();
  if(!nameOk(femaleName)||!nameOk(maleName))return res.status(400).json({error:'Prénoms des fondateurs : 2 à 24 caractères'});
  const race=String(req.body?.race||'human');
  if(!Object.hasOwn(RACES,race))return res.status(400).json({error:'Peuple inconnu'});
  try{res.status(201).json(await createStartingTribe({name:req.body.name.trim(),race,femaleName,maleName}));}catch(e){if(!e.status)console.error(e);res.status(e.status||500).json({error:e.status?e.message:'Erreur serveur'});}
});
// Le serveur calcule les récoltes depuis la dernière visite : le navigateur ne peut pas fabriquer des ressources.
// Le rattrapage est plafonné à 14 jours pour limiter l'accumulation pendant l'absence.
const MEAT=Object.freeze({lapin:8,cochon:28,vache:40,taureau:45,cheval:35});
const HORSE_TAME_LEVEL=3,HORSE_TAME_FOOD=6,HORSE_TAME_WATER=4;
const HORSE_ADULT_DAYS=15,HORSE_EXPEDITION_SPEED=.35,HORSE_CARAVAN_SPEED=.35;
// Les taux sont en nourriture par heure REELLE (une journée de jeu dure 30 minutes).
const HOURLY_FOOD=Object.freeze({citizen:1,lapin:.25,cochon:.5,vache:1,taureau:1.2,cheval:1.5});
const HOURLY_WATER=Object.freeze({citizen:.7,lapin:.25,cochon:.7,vache:1.1,taureau:1.3,cheval:1.6});
const childRation=p=>Number(p.age)<4?.35:Number(p.age)<8?.5:Number(p.age)<12?.65:Number(p.age)<16?.8:1;
const childHelp=p=>Number(p.age)>=4&&Number(p.age)<16&&Number(p.health)>40&&Number(p.energy)>35&&Number(p.hunger)>35&&Number(p.thirst)>35&&!p.secondary_city_id;
const CHILD_ACTIVITIES={berries:4,twigs:4,garden:8,animals:8,study:12,home:8,rest:4,auto:4};
function childActivity(p,buildings={},animals=0){
 if(!childHelp(p))return 'rest';
 const age=Number(p.age),choice=p.child_activity||'auto';
 const available=a=>Object.hasOwn(CHILD_ACTIVITIES,a)&&age>=CHILD_ACTIVITIES[a]&&(a!=='garden'||buildings.farm>0)&&(a!=='animals'||(buildings.pen>0&&animals>0))&&(a!=='home'||p.home_building_id)&&(a!=='study'||buildings.chief>0);
 if(choice!=='auto')return available(choice)?choice:'rest';
 if(age>=12&&p.apprentice_job==='savant'&&available('study'))return 'study';
 if(age>=8&&p.apprentice_job==='éleveur'&&available('animals'))return 'animals';
 if(age>=8&&available('garden'))return 'garden';
 return age<8?'mixed':'berries';
}
function childOutput(activity,age){
 if(activity==='mixed')return [['wood',.5],['food',.5]];
 if(activity==='berries')return [['food',1]];
 if(activity==='twigs')return [['wood',1]];
 if(activity==='garden')return [['food',2]];
 if(activity==='study')return [['knowledge',1]];
 return [];
}
const apprenticeJobs=race=>allowedJobs(race).filter(j=>!['sans métier','colonisateur'].includes(j));
function waterRate(peopleCount,animals,race){
 const citizens=(Array.isArray(peopleCount)?peopleCount.reduce((n,p)=>n+childRation(p),0):Math.max(0,Number(peopleCount)||0))*HOURLY_WATER.citizen*racialFactor(race,'waterNeed');
 const livestock=animals.reduce((sum,a)=>sum+(HOURLY_WATER[a.species]||0),0);
 return {citizens,animals:livestock,total:citizens+livestock};
}
function foodRate(peopleCount,animals,race,soldiers=0){
 const citizens=(Array.isArray(peopleCount)?peopleCount.reduce((n,p)=>n+childRation(p),0):Math.max(0,Number(peopleCount)||0))*HOURLY_FOOD.citizen*racialFactor(race,'foodNeed');
 const livestock=animals.reduce((sum,a)=>sum+(HOURLY_FOOD[a.species]||0),0);
 const military=Math.max(0,Number(soldiers)||0)*.5;
 return {citizens,animals:livestock,military,total:citizens+livestock+military};
}
// V58.13 : bilan prévisionnel à partir des mêmes règles de production que syncVillage.
// Deux jours de jeu par heure réelle. Les expéditions, récoltes manuelles et les
// plafonds de stockage ne sont PAS comptés comme un revenu permanent.
function passiveTool(rows,personId,key,baseJob){
 const bonusKey=baseJob==='pêcheur'&&key==='food'?'fish':key;
 return rows.filter(r=>String(r.person_id)===String(personId)&&Number(r.durability)>0&&EQUIPMENT[r.kind]?.slot==='tool'&&EQUIPMENT[r.kind]?.bonus[bonusKey]).map(r=>({...r,bonus:EQUIPMENT[r.kind].bonus[bonusKey]*(QUALITY[r.quality]?.factor||1)+.05*Math.min(5,Math.max(0,Number(r.enchantment_level)||0))})).sort((a,b)=>b.bonus-a.bonus)[0];
}
const passiveTools=async(client,id)=>(await client.query('SELECT id,person_id,kind,durability,quality,enchantment_level FROM origins_equipment WHERE player_id=$1 AND person_id IS NOT NULL AND durability>0 AND ready_at IS NULL',[id])).rows;
function racialProductionPerDay(race,people,buildingCounts,workingPeople,buildingLevelExtras={}){
 const adults=people.filter(p=>Number(p.age)>=16&&Number(p.health)>0).length;
 const populationOutput=adults>=50?Math.min(10,8+Math.floor((adults-50)/20)):adults>=20?5:adults>=10?3:adults>=5?2:adults>=2?1:0;
 if(race!=='toad'||!buildingCounts.toxin_lab)return populationOutput;
 const mucusWorkers=people.filter(p=>p.job==='récolteur de mucus'&&!p.secondary_city_id&&!p.training_until_day&&!workingPeople.has(String(p.id))&&citizenFitForWork(p)).length;
 const mucusApprentices=people.filter(p=>childHelp(p)&&Number(p.age)>=12&&p.apprentice_job==='récolteur de mucus'&&(p.child_activity||'auto')==='auto').length;
 return populationOutput+(mucusWorkers+mucusApprentices*.25)*Math.max(1,Math.min(5,Math.floor((Number(buildingCounts.toxin_lab)+Number(buildingLevelExtras.toxin_lab||0))/Number(buildingCounts.toxin_lab))));
}

function marshFishpondLevels(race,baseJob,buildingCounts,buildingLevelExtras){
 if(race!=='toad'||baseJob!=='pêcheur'||!buildingCounts.fishpond)return 0;
 return Number(buildingCounts.fishpond)+Number(buildingLevelExtras.fishpond||0);
}

// Apprentices use the same profession and building bonuses as adult workers.
function apprenticeOutput(p,player,resources,buildingCounts,bonuses,buildingLevelExtras={},skillBonus=0){
 if(!childHelp(p)||Number(p.age)<12||!p.apprentice_job||(p.child_activity||'auto')!=='auto')return null;
 const job=p.apprentice_job,baseJob=baseRacialJob(player.race,job),culture=CULTURES[player.race]||CULTURES.human;
  let key=production[job],amount=job==='porteur d’eau'?12:job==='chasseur'?2:job==='pêcheur'?3:1;
  if(job===culture.specialty){key=culture.resource;amount=culture.specialtyOutput}
  if(TOAD_JOBS[job]&&(!buildingCounts[TOAD_JOBS[job]]||player.race!=='toad'))return [];
  const pondLevels=marshFishpondLevels(player.race,baseJob,buildingCounts,buildingLevelExtras);
  if(pondLevels)amount+=pondLevels;
  if(job==='alchimiste des marais')amount=2+Number(buildingLevelExtras.toxin_lab||0);
  if(!key||(baseJob==='pêcheur'&&!buildingCounts.port&&!pondLevels)||(job==='porteur d’eau'&&!(bonuses.storageCaps.water>0)))return [];
  if(baseJob===culture.passiveJob&&key===culture.passiveResource)amount++;
  if(job===culture.specialty&&resources.heritage_researched)amount++;
  if(job===culture.specialty)amount+=Number(bonuses.workerBonus.cultural||0);
  if(baseJob==='chasseur')amount+=Number(bonuses.workerBonus.hunter||0);
  if(baseJob==='cueilleur')amount+=Number(bonuses.workerBonus.gatherer||0);
  if(baseJob==='bûcheron')amount+=bonuses.workerBonus.woodcutter;
  if(baseJob==='tailleur de pierre'||job==='mineur des profondeurs')amount+=bonuses.workerBonus.stonecutter;
  if(baseJob==='savant')amount+=bonuses.workerBonus.scholar;
  if(job==='porteur d’eau')amount+=bonuses.workerBonus.watercarrier;
  if(baseJob==='pêcheur')amount+=bonuses.workerBonus.fisher;

 amount*=1+Number(skillBonus||0)/100;
 amount=citizenDailyOutput(amount,{...p,age:16})*productionFactor(player.race,key,baseJob)*(player.race==='toad'&&biome(Number(player.x),Number(player.y))==='marsh'?1.2:1);
 return [[key,amount*.25]];
}
function youthProduction(p,player,resources,buildingCounts,bonuses,buildingLevelExtras,animals,skillBonus){
 const output=apprenticeOutput(p,player,resources,buildingCounts,bonuses,buildingLevelExtras,skillBonus);
 return output===null?childOutput(childActivity(p,buildingCounts,animals),Number(p.age)):output;
}
function youthGain(day,elapsed,amount){return Math.floor(day*amount+1e-8)-Math.floor((day-elapsed)*amount+1e-8);}
function villageStatistics({player,resources,people,animals,buildingCounts,bonuses,tools=[],soldiers=0,
                          workOrders,constructionSites,expeditions,scouting,caravans,farmPlots,
                          enclosures,couples,discoveryCount,buildingLevelExtras={},premiumActive=false}){
 const keys=['wood','stone','food','water','knowledge'];
 const daily=Object.fromEntries(keys.map(k=>[k,Number(bonuses.passive?.[k]||0)]));
 const rainDaily=!aquaticRace(player.race)&&['Pluie','Orage'].includes(weather().kind)?12*(Math.min(3,Number(buildingCounts.rain_collector||0))+Number(buildingLevelExtras.rain_collector||0)):0;
 daily.water+=rainDaily;
 const byJob={};
 const busy=new Set([
  ...workOrders.map(w=>String(w.person_id)),
  ...constructionSites.filter(c=>c.worker_id).map(c=>String(c.worker_id)),
  ...expeditions.filter(e=>e.person_id).map(e=>String(e.person_id)),
  ...(scouting?.person_id?[String(scouting.person_id)]:[]),
  ...caravans.filter(c=>c.courier_id).map(c=>String(c.courier_id))
 ]);
 const culture=CULTURES[player.race]||CULTURES.human;
 const workers=[];
 const jobCounts={};
 for(const p of people){
  if(p.secondary_city_id)continue;
  if(childHelp(p)){
   for(const [resource,amount] of youthProduction(p,player,resources,buildingCounts,bonuses,buildingLevelExtras,animals.length,p.apprenticeSkill?.bonus??p.skill?.bonus)){
    daily[resource]+=amount;
    workers.push({id:p.id,name:p.name,job:p.apprentice_job&&(p.child_activity||'auto')==='auto'?'Apprenti · '+p.apprentice_job:'Aide du village · '+childActivity(p,buildingCounts,animals.length),resource,perDay:amount,perHour:amount*daysPerHour()});
   }
  }
  const job=p.job,baseJob=baseRacialJob(player.race,job);
  jobCounts[job]=(jobCounts[job]||0)+1;
  if(!citizenFitForWork(p)||p.training_until_day||busy.has(String(p.id)))continue;
  let key=production[job],amount=job==='porteur d’eau'?12:job==='chasseur'?2:job==='pêcheur'?3:1;
  if(job===culture.specialty){key=culture.resource;amount=culture.specialtyOutput}
  if(TOAD_JOBS[job]&&(!buildingCounts[TOAD_JOBS[job]]||player.race!=='toad'))continue;
  const pondLevels=marshFishpondLevels(player.race,baseJob,buildingCounts,buildingLevelExtras);
  if(pondLevels)amount+=pondLevels;
  if(job==='alchimiste des marais')amount=2+Number(buildingLevelExtras.toxin_lab||0);
  if(!key||(baseJob==='pêcheur'&&!buildingCounts.port&&!pondLevels)||(job==='porteur d’eau'&&!(bonuses.storageCaps.water>0)))continue;
  if(baseJob===culture.passiveJob&&key===culture.passiveResource)amount++;
  if(job===culture.specialty&&resources.heritage_researched)amount++;
  if(job===culture.specialty)amount+=Number(bonuses.workerBonus.cultural||0);
  if(baseJob==='chasseur')amount+=Number(bonuses.workerBonus.hunter||0);
  if(baseJob==='cueilleur')amount+=Number(bonuses.workerBonus.gatherer||0);
  if(baseJob==='bûcheron')amount+=bonuses.workerBonus.woodcutter;
  if(baseJob==='tailleur de pierre'||job==='mineur des profondeurs')amount+=bonuses.workerBonus.stonecutter;
  if(baseJob==='savant')amount+=bonuses.workerBonus.scholar;
  if(job==='porteur d’eau')amount+=bonuses.workerBonus.watercarrier;
  if(baseJob==='pêcheur')amount+=bonuses.workerBonus.fisher;
  amount*=1+Number(p.skill?.bonus||0)/100;
  amount=citizenDailyOutput(amount,p)*productionFactor(player.race,key,baseJob)*(player.race==='toad'&&biome(Number(player.x),Number(player.y))==='marsh'?1.2:1);
  amount*=1+(passiveTool(tools,p.id,key,baseJob)?.bonus||0);
  daily[key]+=amount;
  byJob[job]??={job,resource:key,workers:0,perDay:0,perHour:0};
  byJob[job].workers++;
  byJob[job].perDay+=amount;
  workers.push({id:p.id,name:p.name,job,resource:key,perDay:amount,perHour:amount*daysPerHour()});
 }
 if(premiumActive){
  const factor=k=>k==='knowledge'?1.10:1.15;
  for(const key of keys)daily[key]*=factor(key);
  for(const w of workers){w.perDay*=factor(w.resource);w.perHour*=factor(w.resource);}
  for(const entry of Object.values(byJob))entry.perDay*=factor(entry.resource);
 }
 for(const entry of Object.values(byJob))entry.perHour=entry.perDay*daysPerHour();
 const residents=people.filter(p=>!p.secondary_city_id);
 const consumption=foodRate(residents,animals,player.race,soldiers),waterConsumption=waterRate(residents,animals,player.race);
 const row=keys.map(key=>{
  const productionHour=daily[key]*daysPerHour();
  const consumptionHour=key==='food'?consumption.total:key==='water'?waterConsumption.total:0;
  const netHour=productionHour-consumptionHour;
  const stock=Number(resources[key]||0),cap=Number(bonuses.storageCaps[key]||0);
  // Décomposition chiffrée avec les mêmes calculs que les totaux affichés.
  // Les travailleurs en mission, construction ou formation sont déjà exclus de "workers".
  const productionSources=[];
  if(key==='water'&&rainDaily>0)productionSources.push({label:'Récupérateurs de pluie',amountHour:rainDaily*daysPerHour()});
  const passive=Number(bonuses.passive?.[key]||0)*daysPerHour();
  if(passive>0)productionSources.push({
   type:'building',
   label:key==='wood'?'Scieries ('+Number(buildingCounts.sawmill||0)+')':
    key==='stone'?'Carrières ('+Number(buildingCounts.quarry||0)+')':key==='food'?'Zones de collecte ('+Number(buildingCounts.gather||0)+') · Bassins piscicoles ('+Number(buildingCounts.fishpond||0)+')':'Bâtiments',
   amountHour:passive
  });
  for(const w of workers.filter(w=>w.resource===key))
   productionSources.push({type:'citizen',label:w.name+' · '+w.job,amountHour:w.perHour});
  const consumptionSources=[];
  if(key==='food'||key==='water'){
   const rules=key==='food'?HOURLY_FOOD:HOURLY_WATER;
   if(key==='food'&&consumption.military>0)consumptionSources.push({type:'military',label:'Armée ('+soldiers+' unités)',amountHour:consumption.military});
   for(const p of residents){
    consumptionSources.push({type:'citizen',label:p.name+' · Habitant',amountHour:Number(rules.citizen||0)*childRation(p)*racialFactor(player.race,key==='food'?'foodNeed':'waterNeed')});
   }
   for(const a of animals){
    const type=a.species||'animal';
    const rate=Number(rules[type]||0);
    if(rate>0)consumptionSources.push({
     type:'animal',label:(a.name||type+' n°'+a.id)+' · '+type,amountHour:rate
    });
   }
  }
  return {key,stock,capacity:cap,productionHour,consumptionHour,netHour,
   breakdown:{production:productionSources,consumption:consumptionSources},
   // Pas de décompte trompeur si le stock est plein ou si le solde est positif.
   autonomyHours:['food','water'].includes(key)&&netHour<0?Math.round(stock/(-netHour)*10)/10:null};
 });
 const species={};
 for(const a of animals){
  const kind=a.species||'autre';
  species[kind]??={species:kind,count:0,males:0,females:0,consumptionHour:0};
  species[kind].count++;
  if(a.sex==='M')species[kind].males++;
  else if(a.sex==='F')species[kind].females++;
  species[kind].consumptionHour+=HOURLY_FOOD[kind]||0;
 }
 const average=rows=>rows.length?
  Math.round(rows.reduce((sum,p)=>sum+Number(p||0),0)/rows.length):null;
 const adults=people.filter(p=>Number(p.age)>=16);
 const hutCount=Number(buildingCounts.hut||0);
 const totalHousingSlots=hutCount*3+Math.max(0,Number(buildingLevelExtras.hut||0));
 const maximumPopulation=populationCap(buildingCounts.chief?1+Number(buildingLevelExtras.chief||0):1);
 const settledCount=people.filter(p=>Boolean(p.home_building_id)).length;
 const occupiedSlots=people.filter(p=>p.home_building_id).reduce((n,p)=>n+(Number(p.age)<8?.5:1),0);
 const homeless=Math.max(0,people.length-settledCount);
 const availableHousingSlots=Math.max(0,totalHousingSlots-occupiedSlots);
 const populationHousingDisplayCap=Math.min(maximumPopulation,totalHousingSlots);
 const constructions=constructionSites.map(s=>({id:s.id,kind:s.kind,worker_name:s.worker_name,
  started_at:s.started_at,duration_ms:s.duration_ms}));
 const crops=farmPlots.map(p=>({buildingId:p.building_id,name:p.custom_name||'Champ '+p.x+', '+p.y,
  crop:p.crop||null,progress:Number(p.progress)||0,
  days:CROPS[p.crop]?.days||0,ready:Boolean(p.ready),
  seasonal:CROPS[p.crop]?.seasons.includes(season())||false,
  watered:Number(p.watered_day)===worldDay()||['Pluie','Orage'].includes(weather().kind),
  potentialYield:Math.round(((CROPS[p.crop]?.yield||0)+Number(bonuses.cropYieldBonus||0))*racialFactor(player.race,'crop'))}));
 const buildings=Object.entries(buildingCounts).map(([kind,count])=>({
  kind,count,description:BUILDING_EFFECTS[kind]||'',underConstruction:constructionSites.filter(s=>s.kind===kind).length
 })).sort((a,b)=>a.kind.localeCompare(b.kind));
 return {
  basis:'Prévision instantanée : production automatique par jour de jeu × 2, pour une heure réelle. Hors récoltes manuelles, missions, dépenses de construction et limitations du stockage.',
  dayLengthMinutes:DAY_MS/60000,day:worldDay(),season:season(),
  resources:row,productionByJob:Object.values(byJob),productiveCitizens:workers,
  passivePerDay:bonuses.passive,
  citizens:{total:people.length,adults:adults.length,children:people.length-adults.length,
   housingCapacity:populationHousingDisplayCap,totalHousingSlots,
   availableHousingSlots,homeless,housed:settledCount,maxPopulation:maximumPopulation,
   huts:hutCount,
   available:adults.filter(p=>citizenFitForWork(p)&&!p.training_until_day&&!busy.has(String(p.id))).length,
   busy:adults.filter(p=>busy.has(String(p.id))).length,
   training:people.filter(p=>Boolean(p.training_until_day)).length,
   averageHealth:average(people.map(p=>p.health)),averageEnergy:average(people.map(p=>p.energy)),
   averageHunger:average(people.map(p=>p.hunger)),averageThirst:average(people.map(p=>p.thirst)),jobCounts,couples:couples.length},
  animals:{total:animals.length,capacity:Number(bonuses.animalCapacity)||0,
   consumptionHour:consumption.animals,species:Object.values(species),
   averageHealth:average(animals.map(a=>a.health)),averageHunger:average(animals.map(a=>a.hunger)),
   averageThirst:average(animals.map(a=>a.thirst)),
   enclosures:enclosures.map(p=>({id:p.id,name:p.custom_name||'Enclos '+p.x+', '+p.y,
    occupied:Number(p.occupied),capacity:Number(p.capacity)}))},
  buildings:{total:Object.values(buildingCounts).reduce((a,b)=>a+Number(b),0),
   byType:buildings,inProgress:constructions,
   caps:bonuses.storageCaps,workerBonus:bonuses.workerBonus,
   energyBonus:bonuses.dailyEnergy,healthBonus:bonuses.dailyHealth},
  farms:{total:new Set(farmPlots.map(p=>String(p.building_id))).size,planted:crops.filter(c=>c.crop).length,
   ready:crops.filter(c=>c.ready).length,crops},
  exploration:{discoveredTiles:Number(discoveryCount||0),
   expeditionActive:expeditions.length>0,expeditionCount:expeditions.length,
   scoutActive:Boolean(scouting),caravansActive:caravans.length}
 };
}
// Appelé sous verrou origins_players FOR UPDATE : une seule affectation à la fois.
async function availablePen(client,playerId,preferred){
 const rows=(await client.query(`
   SELECT b.id,b.x,b.y,b.level,owner.race,COUNT(a.id)::int AS occupied
   FROM origins_buildings b JOIN origins_players owner ON owner.id=b.player_id
   LEFT JOIN origins_animals a ON a.pen_building_id=b.id AND a.player_id=$1
   WHERE b.player_id=$1 AND b.kind='pen'
   GROUP BY b.id,owner.race ORDER BY b.id`,[playerId])).rows;
 if(preferred!==null&&preferred!==undefined&&preferred!==''){
  const id=Number(preferred);
  if(!Number.isSafeInteger(id)||id<1)throw Object.assign(Error('Enclos invalide'),{status:400});
  const found=rows.find(p=>Number(p.id)===id);
  if(!found)throw Object.assign(Error('Cet enclos ne t’appartient pas'),{status:404});
  const limit=enclosureCapacity(found.race,found.level);
  if(Number(found.occupied)>=limit)throw Object.assign(Error('Cet enclos est plein ('+limit+' animaux maximum)'),{status:409});
  return found.id;
 }
 const free=rows.find(p=>Number(p.occupied)<enclosureCapacity(p.race,p.level));
 if(!free)throw Object.assign(Error('Aucun enclos avec une place libre'),{status:409});
 return free.id;
}
// Chaque biome possède une faune plausible ; résultat déterministe pour éviter
// qu'un rafraîchissement de requête change une rencontre déjà attribuée.
const WILDLIFE_BY_BIOME=Object.freeze({
  grass:['lapin','lapin','cochon','vache','cheval'],drygrass:['lapin','cochon','vache','cheval','cheval'],
  forest:['lapin','cochon','cochon'],pine:['lapin','cochon'],rainforest:['cochon'],
  marsh:['cochon','lapin'],scrub:['lapin','cochon','cheval'],
  tundra:['lapin'],highland:['lapin','cochon','cheval'],rock:['lapin'],snowrock:['lapin'],
  desert:['lapin']
});

const RACIAL_NAMES={
 myconid:{"M":["Mykor","Sporen","Fongar","Mucor","Hyphon","Bolet","Lichen","Tramor","Myrkel","Cordyl","Rhizon","Velor"],"F":["Mycélia","Spora","Luméa","Fongia","Mucéa","Hypha","Boleta","Lichéna","Traméa","Myrka","Rhiza","Vélia"]},
 tree:{M:['Aulne','Cèdre','Hêtre','Orme','Sureau','Sycomore','Tilleul','Yves'],F:['Aubépine','Bruyère','Églantine','Fougère','Iris','Prunelle','Sauge','Viorne']},
 naga:{"M":["Sethar","Nashir","Zahak","Rashan","Kheton","Ssarok","Azir","Nekhar"],"F":["Nashara","Sethira","Zahira","Ssyra","Khetra","Azara","Nefira","Rashia"]},penguin:{"M":["Nanu","Piko","Kimo","Taku","Noro","Siku","Ivalo","Pakku"],"F":["Nuna","Pika","Kima","Tala","Nora","Sika","Ivala","Pakka"]},golem:{"M":["Basalt","Granit","Rhun","Obsid","Karn","Dolmen","Orik","Quartz"],"F":["Mica","Opale","Jaspa","Runa","Agate","Onyxa","Silexa","Grena"]},ant:{"M":["Formik","Myrak","Kitar","Tarak","Zarik","Myrkon","Tikran","Chitin"],"F":["Formia","Myria","Kitara","Taria","Zaria","Myrka","Tikra","Chitia"]},
 mermaid:{"M":["Nérian","Kaïros","Thalor","Océon","Maréos","Néris","Aqual","Coralin"],"F":["Néréa","Ondine","Maréa","Thalassa","Coralia","Naïa","Océane","Sélénia"]},
 centaur:{"M":["Chiron","Nestor","Orion","Pholos","Theron","Kyran","Aster","Dorian"],"F":["Hippolyta","Callista","Thyra","Daphné","Astra","Lyra","Ione","Calantha"]},
 toad:{M:['Grok','Brog','Kroak','Bram','Grul','Rôk','Mog','Torgal'],F:['Nyméa','Bruma','Luma','Oona','Kréa','Morga','Sélka','Rana']},
 troll:{M:['Brum','Dorg','Gromel','Huld','Marn','Torg','Varg','Zurn'],F:['Bruma','Dorga','Grisel','Hulda','Marna','Torga','Vella','Zurna']},
 "human": {
  "M": [
   "Arthur",
   "Gabriel",
   "Hugo",
   "Louis",
   "Émile",
   "Victor",
   "Jules",
   "Oscar",
   "Robin",
   "Adrien",
   "Martin",
   "Lucien",
   "Gaspard",
   "Augustin",
   "Félix",
   "Raphaël",
   "Simon",
   "Abel",
   "Théodore",
   "Clément"
  ],
  "F": [
   "Alice",
   "Adèle",
   "Louise",
   "Jeanne",
   "Ambre",
   "Margot",
   "Lucie",
   "Agathe",
   "Camille",
   "Céleste",
   "Juliette",
   "Anna",
   "Clara",
   "Éva",
   "Diane",
   "Héloïse",
   "Émilie",
   "Flore",
   "Manon",
   "Romane"
  ]
 },
 "dwarf": {
  "M": [
   "Borin",
   "Dagrim",
   "Thorven",
   "Keldor",
   "Brokk",
   "Durnak",
   "Ogrim",
   "Haldor",
   "Grumir",
   "Baldrik",
   "Stenvar",
   "Rurik",
   "Dvalin",
   "Branik",
   "Kharim",
   "Torbek",
   "Ulgrim",
   "Gromdal",
   "Dorrin",
   "Norvik"
  ],
  "F": [
   "Brynna",
   "Hilda",
   "Dagna",
   "Frida",
   "Sigrun",
   "Helga",
   "Thora",
   "Borna",
   "Kilda",
   "Durnia",
   "Ragna",
   "Astrid",
   "Solveig",
   "Ylva",
   "Gerta",
   "Hildra",
   "Brunna",
   "Dovra",
   "Katra",
   "Orna"
  ]
 },
 "elf": {
  "M": [
   "Aelion",
   "Thalion",
   "Eryndor",
   "Lethar",
   "Sylvar",
   "Caelion",
   "Faelar",
   "Nymor",
   "Elvar",
   "Aredhel",
   "Vaelor",
   "Elandor",
   "Ilyr",
   "Aerion",
   "Lorien",
   "Saelor",
   "Theren",
   "Neralion",
   "Oryn",
   "Caladren"
  ],
  "F": [
   "Aelira",
   "Sylwen",
   "Lethiel",
   "Elaria",
   "Naevia",
   "Faelwen",
   "Althéa",
   "Yllara",
   "Miriel",
   "Aerith",
   "Elenya",
   "Lyriel",
   "Selyra",
   "Vaelina",
   "Nyméria",
   "Illyra",
   "Caelwen",
   "Thalira",
   "Orelia",
   "Luneth"
  ]
 },
 "dragon": {
  "M": [
   "Dravok",
   "Vyrak",
   "Ignar",
   "Kaedros",
   "Zharok",
   "Rhazek",
   "Tharvok",
   "Azrath",
   "Kryndor",
   "Vaargor",
   "Pyrax",
   "Sarthok",
   "Nharos",
   "Varkesh",
   "Drekan",
   "Zorath",
   "Kharax",
   "Azhur",
   "Rhaedor",
   "Vorak"
  ],
  "F": [
   "Vyrasha",
   "Ignara",
   "Azrya",
   "Zharina",
   "Drakara",
   "Rhazira",
   "Kaedra",
   "Pyralis",
   "Sarthia",
   "Varkyra",
   "Nharaya",
   "Tharissa",
   "Kryssa",
   "Zorya",
   "Azhara",
   "Rhaella",
   "Vorasha",
   "Kharina",
   "Sylthra",
   "Dreka"
  ]
 },
 "orc": {
  "M": [
   "Grakk",
   "Urok",
   "Thorg",
   "Gromak",
   "Durok",
   "Bragor",
   "Kurgash",
   "Mogruk",
   "Zogran",
   "Urgath",
   "Roktar",
   "Gharok",
   "Krug",
   "Vargash",
   "Drogun",
   "Narkul",
   "Grosh",
   "Thrak",
   "Borgul",
   "Moktar"
  ],
  "F": [
   "Grasha",
   "Urgala",
   "Zorga",
   "Mogra",
   "Kargra",
   "Thorga",
   "Brakka",
   "Durgra",
   "Roksha",
   "Gharna",
   "Krusha",
   "Varga",
   "Narka",
   "Grosha",
   "Thrakha",
   "Borgra",
   "Moksha",
   "Zagra",
   "Usha",
   "Drakka"
  ]
 },
 "fairy": {
  "M": [
   "Aélin",
   "Florin",
   "Sylphéon",
   "Nyméo",
   "Liorin",
   "Pollen",
   "Aster",
   "Brindil",
   "Roselin",
   "Éolys",
   "Lutin",
   "Féanor",
   "Saphiel",
   "Luméo",
   "Florial",
   "Nacrel",
   "Élaris",
   "Mistral",
   "Luciole",
   "Aubélin"
  ],
  "F": [
   "Féline",
   "Rosélia",
   "Pétalia",
   "Luminelle",
   "Sylphina",
   "Auralie",
   "Nacréa",
   "Floréa",
   "Mélusine",
   "Lilirose",
   "Brumelle",
   "Étoilia",
   "Féerine",
   "Avelune",
   "Myrtille",
   "Opaline",
   "Églantine",
   "Rosée",
   "Nymphéa",
   "Clochette"
  ]
 }
};
function citizenNames(race,sex,fallback){return race==='human'||!RACIAL_NAMES[race]?[...fallback[sex],...RACIAL_NAMES.human[sex]]:RACIAL_NAMES[race][sex];}
const ARRIVAL_NAMES={
 M:['Eldric','Milo','Nohan','Soren','Tarek','Ilan','Bastien','Dorian','Léandre','Kaël','Yanis','Orion'],
 F:['Lina','Mira','Elyna','Soraya','Maëlys','Nora','Aïna','Elora','Alyss','Sélène','Naïa','Ysé']
};
const ARRIVAL_JOBS=['sans métier','bûcheron','cueilleur','chasseur','tailleur de pierre','savant'];
function strangerForTrip(trip,race,usedNames=[]){
 const v=crypto.createHash('sha256').update('stranger:'+trip.id+':'+trip.x+':'+trip.y).digest();
 const sex=v[1]%2===0?'F':'M';
 const pool=citizenNames(race,sex,ARRIVAL_NAMES);
 const available=pool.filter(name=>!usedNames.includes(name));
 const names=available.length?available:pool;
 return {name:names[v[2]%names.length],sex,age:19+v[3]%24,job:racialJob(race,aquaticRace(race)?['sans métier','pêcheur','cueilleur','tailleur de pierre','savant','porteur d’eau'][v[4]%6]:ARRIVAL_JOBS[v[4]%ARRIVAL_JOBS.length]),biome:biome(Number(trip.x),Number(trip.y))};
}
// On bloque toute parenté enregistrée : parent/enfant, fratrie, cousins,
// ascendants et ancêtres communs aussi éloignés que la généalogie le permet.
function ancestry(id,people){
 const result=new Set(),pending=[String(id)];
 while(pending.length){
  const key=pending.pop();
  if(!key||result.has(key))continue;
  result.add(key);
  const p=people.get(key);
  if(p){
   if(p.mother_id)pending.push(String(p.mother_id));
   if(p.father_id)pending.push(String(p.father_id));
  }
 }
 return result;
}
function unrelated(a,b,people){
 const first=ancestry(a.id,people);
 for(const id of ancestry(b.id,people))if(first.has(id))return false;
 return true;
}
const BABY_NAMES={
 M:['Nolan','Élio','Ezio','Malo','Liam','Sohan','Noam','Téo','Yann','Maël','Ewen','Ilyan'],
 F:['Léna','Alma','Elya','Louna','Mila','Iris','Yuna','Élise','Nina','Rose','Ava','Inès']
};
// Attribue uniquement des lits libres à des citoyens sans foyer.
// Les couples et les enfants rejoignent leurs proches dans la mesure du possible.
// Appel sous verrou transactionnel du joueur (sync ou changement manuel de logement).
async function autoHouseCitizens(client,playerId){
 const huts=(await client.query(`SELECT b.id,b.level,3+GREATEST(0,b.level-1) AS capacity,
   COALESCE(SUM(CASE WHEN p.id IS NULL THEN 0 WHEN p.age<8 THEN .5 ELSE 1 END),0) AS occupied
   FROM origins_buildings b LEFT JOIN origins_people p
     ON p.home_building_id=b.id AND p.player_id=$1
   WHERE b.player_id=$1 AND b.kind='hut'
   GROUP BY b.id ORDER BY b.id`,[playerId])).rows;
 if(!huts.some(h=>Number(h.occupied)<Number(h.capacity)))return [];
 const people=(await client.query(`SELECT id,age,mother_id,father_id,home_building_id,housing_auto_opt_out
   FROM origins_people WHERE player_id=$1 ORDER BY id`,[playerId])).rows;
 if(!people.some(p=>p.home_building_id==null&&!p.housing_auto_opt_out))return [];
 const couples=(await client.query('SELECT mother_id,father_id FROM origins_couples WHERE player_id=$1 ORDER BY id',[playerId])).rows;
 const allocations=planHousingAssignments({people,huts,couples});
 const applied=[];
 for(const a of allocations){
  const result=await client.query(`UPDATE origins_people
    SET home_building_id=$3 WHERE id=$1 AND player_id=$2
      AND home_building_id IS NULL AND housing_auto_opt_out=FALSE`,
    [a.personId,playerId,a.homeId]);
  if(result.rowCount)applied.push(a);
 }
 return applied;
}

// La synchronisation est transactionnelle et verrouille déjà le joueur.
// L'état des couples, conceptions et naissances est durable en base de données.
async function simulateFamilies(client,playerId,day,race,reproductionEnabled=true){
 const usedNames=new Set();
 const rows=(await client.query(
  'SELECT id,name,sex,age,mother_id,father_id,born_day,health,hunger,home_building_id,job,training_until_day FROM origins_people WHERE player_id=$1 ORDER BY id',[playerId]
 )).rows;
 const known=new Map(rows.map(p=>[String(p.id),p]));
 const couples=(await client.query('SELECT * FROM origins_couples WHERE player_id=$1 ORDER BY id FOR UPDATE',[playerId])).rows;
 const paired=new Set(couples.flatMap(c=>[String(c.mother_id),String(c.father_id)]));
 // Réutiliser les anciens parents historiques sans modifier la parenté des enfants.
 const oldPairs=new Map();
 for(const child of rows){
  if(!child.mother_id||!child.father_id)continue;
  const key=String(child.mother_id)+':'+String(child.father_id);
  oldPairs.set(key,Math.max(oldPairs.get(key)||0,Number(child.born_day)||0));
 }
 for(const [key,lastDay] of oldPairs){
  const [mid,fid]=key.split(':'),m=known.get(mid),f=known.get(fid);
  if(!m||!f||m.sex!=='F'||f.sex!=='M'||paired.has(mid)||paired.has(fid)||!unrelated(m,f,known))continue;
  const pair=(await client.query(`INSERT INTO origins_couples
   (player_id,mother_id,father_id,formed_day,next_attempt_day,last_birth_day)
   VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *`,
   [playerId,mid,fid,lastDay,Math.max(day+2,lastDay+6),lastDay])).rows[0];
  if(pair){couples.push(pair);paired.add(mid);paired.add(fid)}
 }
 // Formation des couples autonomes et exclusifs.
 for(const m of rows.filter(p=>p.sex==='F'&&p.age>=18&&p.age<=45&&p.health>=45)){
  if(paired.has(String(m.id)))continue;
  const f=rows.find(p=>p.sex==='M'&&p.age>=18&&p.age<=65&&p.health>=45
    &&!paired.has(String(p.id))&&unrelated(m,p,known));
  if(!f)continue;
  const pair=(await client.query(`INSERT INTO origins_couples
   (player_id,mother_id,father_id,formed_day,next_attempt_day)
   VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *`,
   [playerId,m.id,f.id,day,day+2])).rows[0];
  if(!pair)continue;
  couples.push(pair);paired.add(String(m.id));paired.add(String(f.id));
  await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',
   [playerId,'couple','💞 '+m.name+' et '+f.name+' forment une famille. Leurs ascendances connues ont été vérifiées.',day]);
 }
 const huts=(await client.query(`SELECT b.id,3+GREATEST(0,MAX(b.level)-1) AS capacity,COALESCE(SUM(CASE WHEN p.id IS NULL THEN 0 WHEN p.age<8 THEN .5 ELSE 1 END),0) AS occupied FROM origins_buildings b
  LEFT JOIN origins_people p ON p.home_building_id=b.id AND p.player_id=$1
  WHERE b.player_id=$1 AND b.kind='hut' GROUP BY b.id ORDER BY b.id`,[playerId])).rows;
 const hatchery=race==='toad'?(await client.query("SELECT COALESCE(MAX(level),0)::int AS n FROM origins_buildings WHERE player_id=$1 AND kind='hatchery'",[playerId])).rows[0].n:0;
 const hatcheryLevel=Math.max(0,Math.min(5,Number(hatchery)||0));
 const eggKeeper=race==='toad'&&hatcheryLevel>0&&rows.some(p=>p.job==='gardien des œufs'&&Number(p.age)>=16&&Number(p.health)>20&&!p.training_until_day);
 const incubation=race==='toad'&&hatcheryLevel>0?Math.max(1,3-Math.floor((hatcheryLevel-1)/2)-(eggKeeper?1:0)):4;
 const conceptionChance=38+(race==='toad'?4*hatcheryLevel:0);
 const tripleChance=35+3*hatcheryLevel+(eggKeeper?10:0);
 const maxPopulation=await villagePopulationCap(client,playerId);
 if(!huts.length||rows.length>=maxPopulation)return couples;
 const homeWithSpace=n=>huts.find(h=>Number(h.occupied)+n*.5<=Number(h.capacity));
 let population=rows.length;
 for(const pair of couples){
  if(population>=maxPopulation)break;
  const m=known.get(String(pair.mother_id)),f=known.get(String(pair.father_id));
  if(!m||!f||m.sex!=='F'||f.sex!=='M'||!unrelated(m,f,known))continue;
  if(m.age<18||m.age>45||f.age<18||f.age>65
    ||Number(m.health)<45||Number(f.health)<45||Number(m.hunger)<40||Number(f.hunger)<40)continue;
  if(pair.due_day!==null){
   if(day<Number(pair.due_day))continue;
   const babies=race==='toad'?(pair.expecting_twins?3:2):(pair.expecting_twins?2:1),home=homeWithSpace(babies);
   if(!home||population+babies>maxPopulation)continue; // Pas de naissance sans places pour les enfants.
   const resources=(await client.query('SELECT food FROM origins_players WHERE id=$1',[playerId])).rows[0];
   const price=babies===3?40:babies===2?30:20;
   if(Number(resources.food)<price)continue; // La grossesse reste prévue jusqu'aux réserves suffisantes.
   await client.query('UPDATE origins_players SET food=food-$2 WHERE id=$1',[playerId,price]);
   const names=[],ids=[];
   for(let n=0;n<babies;n++){
    const sex=crypto.randomInt(2)===0?'F':'M',options=citizenNames(race,sex,BABY_NAMES).filter(name=>!usedNames.has(name)&&!rows.some(p=>p.name===name));
    const pool=options.length?options:citizenNames(race,sex,BABY_NAMES);
    let name=pool[crypto.randomInt(pool.length)];
    if(rows.some(p=>p.name===name)||names.includes(name))name=name+' '+String(population+n+1);
    const baby=(await client.query(`INSERT INTO origins_people
      (player_id,name,age,sex,mother_id,father_id,born_day,aged_at_day,rename_allowed,home_building_id)
      VALUES($1,$2,0,$3,$4,$5,$6,$6,TRUE,$7) RETURNING id`,
      [playerId,name,sex,m.id,f.id,day,home.id])).rows[0];
    usedNames.add(name);names.push(name);ids.push(baby.id);
   }
   if(babies===2)await client.query('UPDATE origins_people SET twin_group_id=$1 WHERE id=ANY($2::bigint[]) AND player_id=$3',
    [ids[0],ids,playerId]);
   home.occupied=Number(home.occupied)+babies*.5;population+=babies;
   await client.query(`UPDATE origins_couples SET due_day=NULL,expecting_twins=FALSE,
     last_birth_day=$2,next_attempt_day=$2+6 WHERE id=$1`,[pair.id,day]);
   await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',[
    playerId,race==='toad'?'birth':babies===2?'twins':'birth',race==='toad'?'🥚 Éclosion : '+names.join(', ')+' rejoignent la famille de '+m.name+' et '+f.name+'.':babies===2
      ?'👶👶 Jumeaux ! '+names.join(' et ')+' sont nés chez '+m.name+' et '+f.name+'.'
      :'👶 '+names[0]+' vient de naître chez '+m.name+' et '+f.name+'.',day
   ]);
   continue;
  }
  if(!reproductionEnabled)continue;
  if(day<Number(pair.next_attempt_day)||(pair.last_birth_day!==null&&day-Number(pair.last_birth_day)<6))continue;
  const resources=(await client.query('SELECT food FROM origins_players WHERE id=$1',[playerId])).rows[0];
  if(!homeWithSpace(race==='toad'?2:1)||Number(resources.food)<25){
   await client.query('UPDATE origins_couples SET next_attempt_day=$2 WHERE id=$1',[pair.id,day+2]);continue;
  }
  const expecting=crypto.randomInt(100)<conceptionChance;
  const twins=expecting&&Boolean(homeWithSpace(race==='toad'?3:2))&&population<=maxPopulation-(race==='toad'?3:2)&&crypto.randomInt(100)<(race==='toad'?tripleChance:8);
  await client.query('UPDATE origins_couples SET next_attempt_day=$2,due_day=$3,expecting_twins=$4 WHERE id=$1',
    [pair.id,day+3,expecting?day+incubation:null,Boolean(twins)]);
  if(expecting)await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',[
   playerId,'pregnancy',race==='toad'?'🥚 '+m.name+' a pondu '+(twins?3:2)+' œufs. Éclosion prévue vers le jour '+(day+incubation)+'.':'🤰 '+m.name+' attend '+(twins?'des jumeaux':'un enfant')+'. Naissance prévue vers le jour '+(day+4)+'.',day
  ]);
 }
 return couples;
}
function encounterForTrip(trip){
  // Aucune rencontre de bétail en pleine mer : la navigation reste dédiée à l'exploration.
  const b=biome(Number(trip.x),Number(trip.y));
  const options=WILDLIFE_BY_BIOME[b]||[];
  if(!options.length)return null;
  const v=crypto.createHash('sha256').update(`wild:${trip.id}:${trip.x}:${trip.y}`).digest();
  const found=options[v[1]%options.length],sex=v[2]%2===0?'M':'F';
  return {species:found==='vache'&&sex==='M'?'taureau':found,sex,biome:b};
}


const MAX_PROFESSION_LEVEL=25;
const professionThreshold=level=>25*(level-1)*level; // Niveaux 2:50, 3:150, 4:300...
function professionLevel(xp){
 let level=1;
 while(level<MAX_PROFESSION_LEVEL&&Number(xp)>=professionThreshold(level+1))level++;
 return level;
}
function professionSkill(xp){
 const points=Math.max(0,Number(xp)||0),level=professionLevel(points);
 return {xp:points,level,bonus:level*2,
  nextXp:level<MAX_PROFESSION_LEVEL?professionThreshold(level+1):null,
  progressXp:points-professionThreshold(level)};
}
async function grantProfessionXp(client,playerId,personId,job,points,name){
 if(!job||job==='sans métier'||points<=0)return null;
 const row=(await client.query(`INSERT INTO origins_profession_xp(person_id,player_id,job,xp)
 VALUES($1,$2,$3,$4)
 ON CONFLICT(person_id,job) DO UPDATE SET xp=origins_profession_xp.xp+EXCLUDED.xp
 RETURNING xp`,[personId,playerId,job,points])).rows[0];
 const current=professionLevel(row.xp),previous=professionLevel(row.xp-points);
 if(current>previous)await client.query(
 'INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',
 [playerId,'level','⭐ '+name+' est maintenant '+job+' niveau '+current+' ! Ses bonus de métier progressent.',worldDay()]);
 const pupils=(await client.query("SELECT id FROM origins_people WHERE player_id=$1 AND mentor_id=$2 AND apprentice_job=$3 AND age BETWEEN 12 AND 15 AND health>40 AND energy>35 AND hunger>35 AND thirst>35",[playerId,personId,job])).rows;
 for(const pupil of pupils)if(Math.floor(points/4)>0)await client.query(`INSERT INTO origins_profession_xp(person_id,player_id,job,xp) VALUES($1,$2,$3,$4) ON CONFLICT(person_id,job) DO UPDATE SET xp=origins_profession_xp.xp+EXCLUDED.xp`,[pupil.id,playerId,job,Math.floor(points/4)]);
 return professionSkill(row.xp);
}
async function rewardBreeder(client,playerId,points){
 const breeder=(await client.query(`SELECT p.id,p.name FROM origins_people p LEFT JOIN origins_profession_xp xp ON xp.person_id=p.id AND xp.job='éleveur'
 WHERE p.player_id=$1 AND p.job='éleveur' AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL AND p.secondary_city_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM origins_construction_sites c WHERE c.worker_id=p.id AND c.completed_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM origins_expeditions e WHERE e.person_id=p.id AND e.completed_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM origins_caravans cv WHERE cv.courier_id=p.id AND cv.status<>'completed')
 ORDER BY COALESCE(xp.xp,0),p.id LIMIT 1 FOR UPDATE OF p`,[playerId])).rows[0];
 if(!breeder)return 0;
 await grantProfessionXp(client,playerId,breeder.id,'éleveur',points,breeder.name);
 return points;
}
const WORK_REQUIRED_JOB={wood:'bûcheron',stone:'tailleur de pierre',food:'cueilleur',water:'porteur d’eau',study:'savant'};
function qualifiedHarvestJob(kind,job,race){
 const culture=CULTURES[race]||CULTURES.human;
 return baseRacialJob(race,job)===WORK_REQUIRED_JOB[kind]||(!['water','study'].includes(kind)&&job===culture.specialty&&culture.resource===kind);
}
const WORK_ACTION_NAME={wood:'coupe du bois',stone:'extrait de la pierre',food:'cueille des plantes',water:'puise de l’eau',study:'étudie les vestiges'};
// Tirage serveur unique au retour, sous le verrou transactionnel de la mission.
function randomHarvestYield(level,basic=false){
 if(basic)return crypto.randomInt(3,6);
 const factor=1+Math.max(0,Math.min(25,Number(level)))*.02;
 return Math.round(crypto.randomInt(10,16)*factor);
}
function workDuration(kind,level,distance,race){
 const factor=0.25;
 const leg=Math.round(Math.max(45*1000,Math.min(8*60*1000,distance*EXPEDITION_MS_PER_TILE))*factor);
 // V70 : vitesse de déplacement du peuple (bornée à ±15 %).
 const eachLeg=Math.max(1000,Math.round((race?leg/Math.max(.85,Math.min(1.15,racialFactor(race,'travel'))):leg)*timing.harvestTravel));
 const workMs=Math.max(1000,Math.round(({wood:600,stone:600,food:600,water:600,study:1200}[kind]||600)*1000*factor*(kind==='study'?timing.studyWork:timing.harvestWork)));
 return {outward_ms:eachLeg,work_ms:workMs,return_ms:eachLeg};
}
// V70 : bonus de peuple appliqués aux missions de récolte et d'étude, plafonnés pour rester équilibrés.
function missionRaceFactor(race,kind,job){
 const resource=kind==='study'?'knowledge':kind;
 const f=productionFactor(race,resource,baseRacialJob(race,job));
 return Math.max(.8,Math.min(1.35,Number.isFinite(f)?f:1));
}
async function completeWorkOrders(client,playerId,caps){
 const missionRace=(await client.query('SELECT race FROM origins_players WHERE id=$1',[playerId])).rows[0]?.race||'human';
 const orders=(await client.query(`SELECT w.*,p.name
 FROM origins_work_orders w JOIN origins_people p ON p.id=w.person_id
 WHERE w.player_id=$1 AND w.completed_at IS NULL ORDER BY w.id FOR UPDATE OF w`,[playerId])).rows;
 for(const work of orders){
  const doneAt=new Date(work.started_at).getTime()+
   Number(work.outward_ms)+Number(work.work_ms)+Number(work.return_ms);
  if(Date.now()<doneAt)continue;
  // Les savants étudient une parcelle connue. Le savoir et l'XP sont crédités
  // après l'aller, l'étude et le retour, sans compter comme production passive.
  if(work.kind==='study'){
   const tile=biome(Number(work.x),Number(work.y));
   const base=tile==='rock'||tile==='highland'||tile==='snowrock'?7:
    tile==='forest'||tile==='pine'||tile==='rainforest'?5:4;
   const owner=(await client.query('SELECT knowledge FROM origins_players WHERE id=$1 FOR UPDATE',[playerId])).rows[0];
   const capacity=caps.knowledge;
   const xp=(await client.query(`SELECT xp FROM origins_profession_xp
    WHERE person_id=$1 AND player_id=$2 AND job=$3`,[work.person_id,playerId,work.job||'savant'])).rows[0]?.xp||0;
   const studyTechs=await activeWorkshopTechs(client,playerId);
   const potential=Math.round((base+(studyTechs.has('field_methods')?1:0)+(studyTechs.has('survey_methods')?2:0))*(1+professionLevel(xp)*.02)*missionRaceFactor(missionRace,'study',work.job||'savant'));
   const gained=Math.min(potential,Math.max(0,capacity-Number(owner.knowledge||0)));
   if(gained>0)await client.query('UPDATE origins_players SET knowledge=knowledge+$2 WHERE id=$1',[playerId,gained]);
   const gainedXp=35+gained*5;
   await grantProfessionXp(client,playerId,work.person_id,work.job||'savant',gainedXp,work.name);
   await client.query(`INSERT INTO origins_research_sites(player_id,x,y,last_day) VALUES($1,$2,$3,$4)
    ON CONFLICT(player_id,x,y) DO UPDATE SET last_day=EXCLUDED.last_day`,
    [playerId,work.x,work.y,worldDay()]);
   await client.query('UPDATE origins_work_orders SET completed_at=now(),gained=$2 WHERE id=$1',[work.id,gained]);
   await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',
    [playerId,'work','🔬 '+work.name+' termine sa recherche : +'+gained+' savoir et +'+gainedXp+' XP de savant.'+
     (gained<potential?' (stockage de savoir limité)':''),worldDay()]);
   continue;
  }
  // Récolte de l'eau au retour. Aucune source d'eau ne s'épuise.
  if(work.kind==='water'){
   const ownerRace=(await client.query('SELECT race FROM origins_players WHERE id=$1',[playerId])).rows[0]?.race;
   const source=vitalSourceInfo(Number(work.x),Number(work.y),ownerRace);
   const waterStock=(await client.query('SELECT water FROM origins_players WHERE id=$1 FOR UPDATE',[playerId])).rows[0];
   const capacity=caps.water;
   const xp=(await client.query(`SELECT xp FROM origins_profession_xp
     WHERE person_id=$1 AND player_id=$2 AND job='porteur d’eau'`,[work.person_id,playerId])).rows[0]?.xp||0;
   const waterBasic=work.job==='sans métier';
   const potential=source?Math.round(randomHarvestYield(professionLevel(xp),waterBasic)*missionRaceFactor(missionRace,'water',work.job||'porteur d’eau')):0;
   const gained=Math.min(potential,Math.max(0,capacity-Number(waterStock.water||0)));
   if(gained>0){
    await client.query('UPDATE origins_players SET water=water+$2 WHERE id=$1',[playerId,gained]);
    if(!waterBasic)await grantProfessionXp(client,playerId,work.person_id,'porteur d’eau',25+gained*3,work.name);
   }
   await client.query('UPDATE origins_work_orders SET completed_at=now(),gained=$2 WHERE id=$1',[work.id,gained]);
   const message=aquaticRace(ownerRace)?(gained>0?'🪸 '+work.name+' rapporte +'+gained+' corail.':'🪸 '+work.name+' revient sans corail stocké.') : gained>0
    ?'💧 '+work.name+' revient de '+(source?.label||'l’eau')+' avec +'+gained+' eau potable'+
     (source?.saltwater?' après distillation':' après traitement')+'.'
    :'💧 '+work.name+' revient sans eau stockée (réservoir plein ou absent).';
   await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',
    [playerId,'work',message,worldDay()]);
   continue;
  }
  const kind=work.kind,rule=resourceRule(kind,work.x,work.y);
  const state=(await client.query(`SELECT kind,remaining,updated_day
   FROM origins_natural_harvests WHERE player_id=$1 AND x=$2 AND y=$3 FOR UPDATE`,
   [playerId,work.x,work.y])).rows[0];
  const current=naturalAmount(kind,state?.kind===kind?state:null,worldDay(),Number(work.x),Number(work.y));
  const skill=(await client.query(`SELECT xp FROM origins_profession_xp
    WHERE person_id=$1 AND player_id=$2 AND job=$3`,
    [work.person_id,playerId,work.job||WORK_REQUIRED_JOB[kind]])).rows[0];
  const harvestLevel=professionLevel(skill?.xp||0);
  const owner=(await client.query('SELECT wood,stone,food FROM origins_players WHERE id=$1',[playerId])).rows[0];
  const storageCap=caps[kind];
  const free=Math.max(0,storageCap-Number(owner[kind]||0));
  const beginner=work.job==='sans métier';
  const hunting=kind==='food'&&['chasseur','traqueur de guerre','chasseur des plaines'].includes(work.job);
  const baseYield=randomHarvestYield(harvestLevel,beginner);
  const equipmentBonus=!beginner&&free>0&&current.remaining>0?await harvestEquipment(client,playerId,work.person_id,kind,hunting):0;
  const potential=Math.round(baseYield*(1+equipmentBonus)*missionRaceFactor(missionRace,kind,work.job||WORK_REQUIRED_JOB[kind]));
  const gained=Math.min(current.remaining,potential,free);
  const limitation=gained<potential?' (récolte prévue : '+potential+' ; '+[free<potential?'stockage disponible : '+free:null,current.remaining<potential?'parcelle restante : '+current.remaining:null].filter(Boolean).join(' ; ')+')':'';
  if(gained>0){
   await client.query(`INSERT INTO origins_natural_harvests(player_id,x,y,kind,remaining,updated_day)
     VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT(player_id,x,y) DO UPDATE
     SET kind=EXCLUDED.kind,remaining=EXCLUDED.remaining,updated_day=EXCLUDED.updated_day`,
     [playerId,work.x,work.y,kind,current.remaining-gained,worldDay()]);
   await client.query(`UPDATE origins_players SET ${kind}=${kind}+$2 WHERE id=$1`,[playerId,gained]);
   if(!beginner)await grantProfessionXp(client,playerId,work.person_id,work.job||WORK_REQUIRED_JOB[kind],25+gained*3,work.name);
  }
  await client.query('UPDATE origins_work_orders SET completed_at=now(),gained=$2 WHERE id=$1',[work.id,gained]);
  await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',[
   playerId,'work',gained>0
    ?'✅ '+work.name+' revient du travail avec +'+gained+' '+(kind==='wood'?'bois':kind==='stone'?'pierre':'nourriture')+(beginner?'.':' et gagne de l’expérience.')+limitation
    :'📦 '+work.name+' est revenu sans récolte (stock plein ou parcelle épuisée).',worldDay()]);
 }
}


const BUILD_TIME_MINUTES=Object.freeze({
 rabbit_trap:2,fire:2,gather:3,palisade:3,farm:4,pen:5,
 hut:6,store:6,reservoir:5,rain_collector:4,library:8,guard:7,work:8,smelter:10,sawmill:8,quarry:8,port:10
});
const constructionDurationMs=kind=>Math.max(1000,Math.round((BUILD_TIME_MINUTES[kind]||6)*15*1000*timing.construction));
// Appelé pendant syncVillage sous verrou transactionnel du joueur.
// Un chantier d'amélioration utilise les mêmes verrous et le même chronomètre
// que les constructions neuves ; aucun niveau ni bonus avant sa finalisation.
const upgradeDurationMs=(kind,level)=>Math.max(45e3,
 Math.round(constructionDurationMs(kind)*(0.7+0.45*level)));
async function finishConstructions(client,playerId,siteId=null){
 const sites=(await client.query(`SELECT id,x,y,kind,started_at,duration_ms,building_id,upgrade_to_level,rotation
   FROM origins_construction_sites WHERE player_id=$1 AND completed_at IS NULL
    AND ($2::bigint IS NULL OR id=$2)
   ORDER BY id FOR UPDATE`,[playerId,siteId])).rows;
 for(const site of sites){
  const readyAt=new Date(site.started_at).getTime()+Number(site.duration_ms);
  if(!Number.isFinite(readyAt)||Date.now()<readyAt)continue;
  if(site.upgrade_to_level!==null&&site.upgrade_to_level!==undefined){
   const upgraded=(await client.query(`UPDATE origins_buildings SET level=$3
     WHERE id=$1 AND player_id=$2 AND kind=$4 AND level=$3-1 RETURNING id,level`,
     [site.building_id,playerId,Number(site.upgrade_to_level),site.kind])).rows[0];
   if(!upgraded){
    // Garde-fou : ne jamais fabriquer un autre bâtiment en cas d'état historique incohérent.
    const exists=(await client.query('SELECT level FROM origins_buildings WHERE id=$1 AND player_id=$2',
      [site.building_id,playerId])).rows[0];
    if(!exists||Number(exists.level)<Number(site.upgrade_to_level))
     throw Error('Chantier d’amélioration incohérent : bâtiment absent ou niveau inattendu');
   }
   await client.query('UPDATE origins_construction_sites SET completed_at=now() WHERE id=$1 AND player_id=$2',
    [site.id,playerId]);
   await client.query(`INSERT INTO origins_village_events(player_id,kind,message,created_day)
     VALUES($1,'construction',$2,$3)`,
     [playerId,'⬆️ Amélioration terminée : '+site.kind+' niveau '+site.upgrade_to_level+
       ' sur la parcelle '+site.x+', '+site.y+'.',worldDay()]);
   continue;
  }
  const built=(await client.query(`INSERT INTO origins_buildings(player_id,x,y,kind,rotation)
    VALUES($1,$2,$3,$4,$5) RETURNING id`,[playerId,site.x,site.y,site.kind,site.rotation])).rows[0];
  await client.query(`UPDATE origins_construction_sites
    SET completed_at=now(),building_id=$2 WHERE id=$1 AND player_id=$3`,
    [site.id,built.id,playerId]);
  await client.query(`INSERT INTO origins_village_events(player_id,kind,message,created_day)
    VALUES($1,'construction',$2,$3)`,
    [playerId,'🏗️ Chantier terminé : '+site.kind+' sur la parcelle '+site.x+', '+site.y+'.',worldDay()]);
 }
}

async function completeFreeConstruction(client,playerId,{kind,x,y,buildingId=null,level=null,rotation=0}){
 const site=(await client.query(`INSERT INTO origins_construction_sites
   (player_id,x,y,kind,duration_ms,started_at,building_id,upgrade_to_level,rotation)
   VALUES($1,$2,$3,$4,1,now()-interval '1 second',$5,$6,$7) RETURNING id`,
   [playerId,x,y,kind,buildingId,level,rotation])).rows[0];
 await finishConstructions(client,playerId,site.id);
 const completed=(await client.query(`SELECT building_id FROM origins_construction_sites
   WHERE id=$1 AND player_id=$2 AND completed_at IS NOT NULL`,[site.id,playerId])).rows[0];
 if(!completed?.building_id)throw Error('Le chantier instantané n’a pas été achevé');
 if(kind==='hut')await autoHouseCitizens(client,playerId);
 return completed.building_id;
}

// V58.15 : un convoi emporte les marchandises en dépôt, puis revient après
// acceptation ou refus. Les transactions garantissent une livraison exactement une fois.
const CARAVAN_RESOURCES=new Set(['wood','stone','food','knowledge']);
function caravanDuration(origin,destination){
 const distance=Math.hypot(Number(origin.x)-Number(destination.x),Number(origin.y)-Number(destination.y));
 return Math.round(Math.max(2*60e3,Math.min(12*60e3,distance*1100)));
}
async function advanceCaravans(client,ownerId,caps){
 // Seul le village expéditeur met à jour son convoi ; la réception déduit
 // l'arrivée de son horodatage, évitant les interblocages entre villages.
 const arrived=(await client.query(`UPDATE origins_caravans SET status='awaiting'
   WHERE sender_id=$1 AND status='travel' AND target_id IS NOT NULL
     AND started_at+(outward_ms*interval '1 millisecond')<=now()
   RETURNING target_id,kind,offered_kind,offered_amount`,[ownerId])).rows;
  if(arrived.length){
   const senderName=(await client.query('SELECT name FROM origins_players WHERE id=$1',[ownerId])).rows[0]?.name||'Une tribu';
   for(const shipment of arrived)await diplomaticLetter(client,shipment.target_id,shipment.kind==='gift'?'Don arrivé':'Convoi commercial arrivé',senderName+' : '+diplomaticCargo(shipment.offered_kind,shipment.offered_amount)+' sont arrivés. Ouvre la diplomatie pour accepter ou refuser le convoi.',senderName);
  }
 // Si le village destinataire a été supprimé, rien n'est perdu :
 // le porteur revient avec son chargement initial.
 await client.query(`UPDATE origins_caravans
   SET status='returning_refund',return_started_at=now()
   WHERE sender_id=$1 AND target_id IS NULL AND status IN ('travel','awaiting')`,[ownerId]);
 const returning=(await client.query(`SELECT * FROM origins_caravans
   WHERE sender_id=$1 AND status IN ('returning_trade','returning_refund','returning_gift')
   ORDER BY id FOR UPDATE`,[ownerId])).rows;
 for(const shipment of returning){
  if(!shipment.return_started_at||
      Date.now()<new Date(shipment.return_started_at).getTime()+Number(shipment.return_ms))continue;
  const cargo=shipment.status==='returning_trade'?shipment.requested_kind:
    shipment.status==='returning_refund'?shipment.offered_kind:null;
  const amount=shipment.status==='returning_trade'?Number(shipment.requested_amount):
    shipment.status==='returning_refund'?Number(shipment.offered_amount):0;
  if(cargo){
   const current=Number((await client.query(`SELECT ${cargo} AS n FROM origins_players WHERE id=$1`,
    [ownerId])).rows[0].n);
   // Décharger ce qui tient ; le reste reste dans le convoi jusqu'à libération de place.
   const fits=Math.max(0,Math.min(amount,Math.floor(Number(caps[cargo])-current)));
   if(fits>0)await client.query(`UPDATE origins_players SET ${cargo}=${cargo}+$2 WHERE id=$1`,[ownerId,fits]);
   if(fits<amount){
    if(fits>0)await client.query(`UPDATE origins_caravans SET ${shipment.status==='returning_trade'?'requested_amount':'offered_amount'}=$2 WHERE id=$1`,[shipment.id,amount-fits]);
    continue;
   }
  }
  await client.query("UPDATE origins_caravans SET status='completed',completed_at=now() WHERE id=$1",
    [shipment.id]);
  await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',
    [ownerId,'caravan',shipment.status==='returning_trade'?'📦 Un convoi commercial est rentré avec '+amount+' '+cargo+'.':
      shipment.status==='returning_refund'?'📦 Ton convoi est revenu avec sa marchandise : '+amount+' '+cargo+'.':
      '🚶 Ton transporteur est revenu après sa livraison.',worldDay()]);
 }
}

/* V62.15 : au maximum un départ par route lors d'une synchronisation.
   Les convois utilisent les mêmes validations métier et contraintes d'unicité.
   Aucune transaction imbriquée et aucune perte de stock en cas de ressources insuffisantes. */
async function advanceTradeRoutes(client,ownerId){
 const owner=(await client.query('SELECT id,x,y,wood,stone,food,knowledge FROM origins_players WHERE id=$1',[ownerId])).rows[0];
 if(!owner)return;
 const routes=(await client.query(`SELECT * FROM origins_trade_routes
   WHERE player_id=$1 AND enabled=true AND next_departure<=now()
   ORDER BY next_departure,id LIMIT 8 FOR UPDATE`,[ownerId])).rows;
 for(const route of routes){
  // Les routes devenues orphelines sont désactivées, sans supprimer leur historique.
  if(!route.target_id||!route.courier_id){await client.query('UPDATE origins_trade_routes SET enabled=false WHERE id=$1',[route.id]);continue}
  const target=(await client.query(`SELECT p.id,p.x,p.y FROM origins_players p
    JOIN origins_known_tribes k ON k.target_player_id=p.id AND k.player_id=$1
    WHERE p.id=$2 AND EXISTS(SELECT 1 FROM origins_discoveries v WHERE v.player_id=$1 AND v.x=p.x AND v.y=p.y)`,[ownerId,route.target_id])).rows[0];
  if(!target){await client.query('UPDATE origins_trade_routes SET enabled=false WHERE id=$1',[route.id]);continue}
  const active=Number((await client.query("SELECT COUNT(*)::int AS n FROM origins_caravans WHERE sender_id=$1 AND status<>'completed'",[ownerId])).rows[0].n);
  if(active>=3)continue;
  const courier=(await client.query(`SELECT id FROM origins_people WHERE id=$1 AND player_id=$2
    AND age>=16 AND health>20 AND training_until_day IS NULL`,[route.courier_id,ownerId])).rows[0];
  if(!courier)continue;
  const busy=(await client.query(`SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND person_id=$2 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_construction_sites WHERE player_id=$1 AND worker_id=$2 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_expeditions WHERE player_id=$1 AND person_id=$2 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_scout_missions WHERE player_id=$1 AND person_id=$2 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_caravans WHERE sender_id=$1 AND courier_id=$2 AND status<>'completed'`,
    [ownerId,route.courier_id])).rowCount;
  if(busy)continue;
  const offered=route.resource,amount=Number(route.amount);
  const stock=Number((await client.query('SELECT '+offered+' AS quantity FROM origins_players WHERE id=$1',[ownerId])).rows[0].quantity);
  if(stock<amount)continue;
  let horse=null,cart=null;
  if(route.cart_id){
   cart=(await client.query('SELECT id FROM origins_carts WHERE id=$1 AND player_id=$2',[route.cart_id,ownerId])).rows[0];
   if(!cart||!route.horse_id)continue;
   if((await client.query("SELECT 1 FROM origins_caravans WHERE cart_id=$1 AND status<>'completed'",[cart.id])).rowCount)continue;
  }
  if(route.horse_id){
   const animal=(await client.query(`SELECT id FROM origins_animals WHERE id=$1 AND player_id=$2 AND species='cheval'
     AND training_progress>=100 AND health>=60 AND hunger>=50 AND thirst>=50 AND created_day<=$3`,[route.horse_id,ownerId,worldDay()-HORSE_ADULT_DAYS])).rows[0];
   if(!animal)continue;
   const hb=(await client.query(`SELECT 1 FROM origins_caravans WHERE horse_id=$1 AND status<>'completed'
      UNION ALL SELECT 1 FROM origins_expeditions WHERE horse_id=$1 AND completed_at IS NULL`,[animal.id])).rowCount;
   if(hb)continue;horse=animal;
  }
  if(!validCargo(amount,{cart:Boolean(cart)}))continue;
  const travel=cartTravelDuration(caravanDuration(owner,target),{horse:Boolean(horse),cart:Boolean(cart)});
  // Le verrou sur le propriétaire empêche deux départs du même joueur simultanément.
  await client.query('UPDATE origins_players SET '+offered+'='+offered+'-$2 WHERE id=$1',[ownerId,amount]);
  await client.query(`INSERT INTO origins_caravans(sender_id,target_id,courier_id,kind,offered_kind,offered_amount,
    requested_kind,requested_amount,outward_ms,return_ms,horse_id,cart_id)
    VALUES($1,$2,$3,'gift',$4,$5,NULL,0,$6,$6,$7,$8)`,
    [ownerId,target.id,courier.id,offered,amount,travel,horse?.id||null,cart?.id||null]);
  const routeSender=(await client.query('SELECT name FROM origins_players WHERE id=$1',[ownerId])).rows[0]?.name||'Une tribu';
  await diplomaticLetter(client,target.id,'Don automatique en route',routeSender+' t’envoie '+diplomaticCargo(offered,amount)+' par sa route commerciale. Tu pourras répondre à l’arrivée.',routeSender);
  await client.query(`UPDATE origins_trade_routes SET last_departure=now(),
    next_departure=now()+(interval_minutes*interval '1 minute') WHERE id=$1`,[route.id]);
  await client.query(`INSERT INTO origins_village_events(player_id,kind,message,created_day)
    VALUES($1,'caravan',$2,$3)`,[ownerId,'🚚 Route automatique : '+amount+' '+offered+' envoyés.',worldDay()]);
 }
}

const caravanDetailQuery=`SELECT c.id,c.sender_id,c.target_id,c.courier_id,c.kind,c.offered_kind,
  c.offered_amount,c.requested_kind,c.requested_amount,c.status,c.started_at,
  c.outward_ms,c.return_ms,c.return_started_at,c.completed_at,c.horse_id,c.cart_id,
  src.name AS sender_name,dest.name AS target_name,person.name AS courier_name
  FROM origins_caravans c
  LEFT JOIN origins_players src ON src.id=c.sender_id
  LEFT JOIN origins_players dest ON dest.id=c.target_id
  LEFT JOIN origins_people person ON person.id=c.courier_id
  `;
// V62.9 : les citoyens prennent une seule initiative prudente par jour de jeu.
// Le serveur réutilise les missions de récolte, les ressources et l'XP existantes.
// Aucun achat, aucune mission de savant ou exploration lancée sans le joueur.
async function startCitizenInitiative(client,playerId,player,bonuses,netPerHour={}){
 if(!player.auto_initiatives_enabled||Number(player.auto_initiative_day)>=worldDay())return null;
 const active=(await client.query(`SELECT person_id,x,y,initiative_auto FROM origins_work_orders
   WHERE player_id=$1 AND completed_at IS NULL`,[playerId])).rows;
 if(active.length>=(bonuses?.workMissionCapacity||3)||active.filter(w=>w.initiative_auto).length>=1)return null;
 const stores=bonuses?.storageCaps||{};
 const resources=(await client.query('SELECT food,water,wood,stone FROM origins_players WHERE id=$1',[playerId])).rows[0];
 const shortages=initiativeShortages(resources,stores,{targets:player.auto_stock_targets,netPerHour,horizonHours:2});
 if(!shortages.length)return null;
 const people=(await client.query(`SELECT id,age,job,health,energy,hunger,thirst,training_until_day,name
   FROM origins_people WHERE player_id=$1 ORDER BY id`,[playerId])).rows;
 const occupied=active.map(w=>String(w.person_id));
 for(const [table,column,condition] of [
  ['origins_construction_sites','worker_id','completed_at IS NULL'],
  ['origins_expeditions','person_id','completed_at IS NULL'],
  ['origins_scout_missions','person_id','completed_at IS NULL'],
  ['origins_caravans','courier_id',"status<>'completed'"],
  ['origins_workshop_research','scholar_id','completed_at IS NULL'],['origins_equipment','smith_id','ready_at IS NOT NULL'],['origins_smelting','worker_id','completed_at IS NULL'],['origins_mining','worker_id','completed_at IS NULL']
 ]){
  const key=table==='origins_caravans'?'sender_id':'player_id';
  const busy=(await client.query(`SELECT ${column} AS id FROM ${table}
    WHERE ${key}=$1 AND ${condition} AND ${column} IS NOT NULL`,[playerId])).rows;
  occupied.push(...busy.map(q=>String(q.id)));
 }
 const px=Number(player.x),py=Number(player.y);
 const discoveries=(await client.query(`SELECT x,y FROM origins_discoveries
   WHERE player_id=$1 AND x BETWEEN $2 AND $3 AND y BETWEEN $4 AND $5
   ORDER BY (x-$6)*(x-$6)+(y-$7)*(y-$7),x,y LIMIT 300`,
   [playerId,Math.max(0,px-9),Math.min(WORLD-1,px+9),
    Math.max(0,py-9),Math.min(WORLD-1,py+9),px,py])).rows;
 const blocked=(await client.query(`SELECT x,y FROM origins_buildings
   WHERE x BETWEEN $1 AND $2 AND y BETWEEN $3 AND $4
   UNION SELECT x,y FROM origins_construction_sites
   WHERE completed_at IS NULL AND x BETWEEN $1 AND $2 AND y BETWEEN $3 AND $4`,
   [Math.max(0,px-9),Math.min(WORLD-1,px+9),Math.max(0,py-9),Math.min(WORLD-1,py+9)])).rows;
 const keys=new Set([...blocked,...active].map(t=>Number(t.x)+','+Number(t.y)));
 const states=(await client.query(`SELECT x,y,kind,remaining,updated_day
   FROM origins_natural_harvests WHERE player_id=$1
     AND x BETWEEN $2 AND $3 AND y BETWEEN $4 AND $5`,
   [playerId,Math.max(0,px-9),Math.min(WORLD-1,px+9),
    Math.max(0,py-9),Math.min(WORLD-1,py+9)])).rows;
 const byPoint=new Map(states.map(t=>[Number(t.x)+','+Number(t.y),t]));
 const tiles=[];
 for(const point of discoveries){
  const x=Number(point.x),y=Number(point.y),key=x+','+y;
  if(keys.has(key))continue;
  const source=vitalSourceInfo(x,y,player.race);
  if(source&&!aquaticRace(player.race)){
   if(source.shore&&!source.saltwater&&stores.water>0)tiles.push({x,y,kind:'water',available:source.yield});
   continue;
  }
  const kind=naturalKind(x,y,player.race);
  if(!kind){if(source&&aquaticRace(player.race)&&stores.water>0)tiles.push({x,y,kind:'water',available:source.yield});continue;}
  const saved=byPoint.get(key);
  const remaining=naturalAmount(kind,saved?.kind===kind?saved:null,worldDay(),x,y)?.remaining||0;
  if(remaining>0)tiles.push({x,y,kind,available:remaining});
 }
 const plan=findInitiative({shortages,people,busyIds:occupied,tiles,
  matchesJob:(kind,job)=>qualifiedHarvestJob(kind,job,player.race)});
 if(!plan)return null;
 const person=people.find(p=>String(p.id)===String(plan.personId));
 if(!person)return null;
 const currentXp=(await client.query(`SELECT xp FROM origins_profession_xp
   WHERE player_id=$1 AND person_id=$2 AND job=$3`,
   [playerId,person.id,person.job])).rows[0]?.xp||0;
 const distance=Math.max(1,Math.ceil(Math.hypot(plan.x-px,plan.y-py)));
 const duration=workDuration(plan.kind,professionLevel(currentXp),distance,player.race);
 const site=(await client.query(`INSERT INTO origins_work_orders
   (player_id,person_id,x,y,kind,outward_ms,work_ms,return_ms,job,initiative_auto)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE) RETURNING id`,
   [playerId,person.id,plan.x,plan.y,plan.kind,duration.outward_ms,
    duration.work_ms,duration.return_ms,person.job])).rows[0];
 await client.query('UPDATE origins_players SET auto_initiative_day=$2 WHERE id=$1',[playerId,worldDay()]);
 const labels={food:'nourriture',water:'eau',wood:'bois',stone:'pierre'};
 await client.query(`INSERT INTO origins_village_events(player_id,kind,message,created_day)
   VALUES($1,'work',$2,$3)`,[playerId,'🤝 Initiative : '+person.name+
   ' part chercher de la '+labels[plan.kind]+' pour aider la tribu (parcelle '+
   plan.x+', '+plan.y+').',worldDay()]);
 return {id:site.id,person_name:person.name,kind:plan.kind};
}
// Événements de village : tirage stable par joueur et jour, sous le verrou de syncVillage.
async function randomVillageEvent(client,player,day,caps,people){
 const id=player.id;
 if(!people.some(p=>Number(p.health)>0))return;
 const roll=crypto.createHash('sha256').update('village-event-v1:'+id+':'+day).digest();
 // 20 % par jour de jeu ; jamais plus d'un événement toutes les 6 heures réelles.
 if(roll[0]>=51)return;
 const recent=(await client.query("SELECT 1 FROM origins_village_events WHERE player_id=$1 AND kind='random' AND (created_at>now()-interval '6 hours' OR created_day=$2) LIMIT 1",[id,day])).rows.length;
 if(recent)return;
 const stock=(await client.query('SELECT wood,stone,food,knowledge FROM origins_players WHERE id=$1',[id])).rows[0];
 const events=[
  {title:'🎁 Cache oubliée',story:'Des habitants ont retrouvé une cache de bois.',resource:'wood',amount:12},
  {title:'🌾 Abondance',story:'Une belle journée de collecte a rempli les paniers.',resource:'food',amount:15},
  {title:'📜 Vestiges anciens',story:'Des inscriptions anciennes ont révélé un nouveau savoir.',resource:'knowledge',amount:8},
  {title:'🪨 Veine de pierre',story:'Une nouvelle réserve de pierre a été découverte.',resource:'stone',amount:12},
  {title:'🧳 Voyageur de passage',story:'Un voyageur demande à rejoindre la tribu.',traveler:true},
  {title:'⛈️ Intempéries',story:'Une partie des réserves de bois a été abîmée.',resource:'wood',amount:-6},
  {title:'🐀 Nuisibles',story:'Des nuisibles ont grignoté quelques provisions.',resource:'food',amount:-5},
  {title:'🪨 Éboulement',story:'Un petit éboulement a endommagé les réserves de pierre.',resource:'stone',amount:-5}
 ];
 // Protéger les petites tribus et leurs stocks de survie.
 const living=people.filter(p=>Number(p.health)>0);
 const eligible=events.filter(e=>e.amount>=0||e.traveler||living.length>=5);
 let event=eligible[roll[1]%eligible.length],delta=0;
 if(event.traveler){
  const pending=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_stranger_encounters WHERE player_id=$1 AND resolved_at IS NULL',[id])).rows[0].n);
  if(people.length>=await villagePopulationCap(client,id)||pending>=2)event=events[2];
  else{
   const newcomer=strangerForTrip({id:'village-'+id+'-'+day,x:player.x,y:player.y},player.race,people.map(p=>p.name));
   await client.query('INSERT INTO origins_stranger_encounters(player_id,name,age,sex,job,biome) VALUES($1,$2,$3,$4,$5,$6)',[id,newcomer.name,newcomer.age,newcomer.sex,newcomer.job,newcomer.biome]);
   event={...event,story:newcomer.name+' souhaite rejoindre la tribu. Accepte ou refuse sa demande dans les rencontres.'};
  }
 }
 if(event.resource){
  const key=event.resource,available=Number(stock[key]||0);
  delta=event.amount>0?Math.min(event.amount,Math.max(0,Math.floor(Number(caps[key]||0))-available)):-Math.min(-event.amount,Math.floor(available*.1),Math.max(0,available-(key==='food'?Math.max(20,living.length*4):10)));
  if(delta)await client.query('UPDATE origins_players SET '+key+'='+key+'+$2 WHERE id=$1',[id,delta]);
 }
 const names={wood:'bois',stone:'pierre',food:'nourriture',knowledge:'savoir'};
 const result=event.resource?(delta===0?' · Stock inchangé.':' · '+(delta>0?'+':'')+delta+' '+names[event.resource]+'.'):'';
 await client.query("INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,'random',$2,$3)",[id,event.title+' — '+event.story+result,day]);
}
async function premiumMembership(c,id){
 return (await c.query("SELECT m.starts_at,m.expires_at FROM origins_premium_memberships m JOIN origins_accounts a ON a.id=m.account_id WHERE (a.player_id=$1 OR EXISTS(SELECT 1 FROM origins_account_villages v WHERE v.account_id=a.id AND v.village_id=$1)) ORDER BY m.expires_at DESC LIMIT 1",[id])).rows[0]||null;
}
async function syncVillage(id){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const player=(await client.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!player)throw Object.assign(Error('Tribu introuvable'),{status:404});
    const syncDay=worldDay();
    const membership=await premiumMembership(client,id),premiumActive=!!membership&&Date.parse(membership.expires_at)>Date.now();
    await normalizeRacialJobs(client,id,player.race);
    await syncColony(client,id,worldDay,await playerStorageCaps(client,id));
    if(player.water_started_day==null){
      await client.query('UPDATE origins_players SET water_started_day=$2 WHERE id=$1',[id,worldDay()]);
      player.water_started_day=worldDay();
    }
    await finishConstructions(client,id);
    await finishWorkshopResearch(client,id);
    await shareCivilizationResearch(client,id);
    await finishEquipment(client,id);await finishMining(client,id);
    const researchRows=(await client.query(
      'SELECT tech_id,started_at,duration_ms,completed_at,scholar_id FROM origins_workshop_research WHERE player_id=$1 ORDER BY started_at',
      [id])).rows;
    const techs=new Set(researchRows.filter(r=>r.completed_at).map(r=>r.tech_id));
    const farmPlots=await advanceFarmPlots(client,id,player.race);
    // Chaque piège se remplit indépendamment : rien n'est transféré automatiquement.
    // Les pièges déjà construits sont adoptés sans modifier les lapins déjà en enclos.
    await client.query(`INSERT INTO origins_rabbit_trap_states(building_id,player_id,checked_day)
      SELECT id,player_id,$2 FROM origins_buildings
      WHERE player_id=$1 AND kind='rabbit_trap'
      ON CONFLICT (building_id) DO NOTHING`,[id,worldDay()]);
    const pens=Number((await client.query("SELECT COUNT(*)::int AS n FROM origins_buildings WHERE player_id=$1 AND kind='pen'",[id])).rows[0].n);
    const traps=Number((await client.query("SELECT COUNT(*)::int AS n FROM origins_buildings WHERE player_id=$1 AND kind='rabbit_trap'",[id])).rows[0].n);
    let animalCount=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_animals WHERE player_id=$1',[id])).rows[0].n);
    // Inscription des animaux recueillis ou capturés depuis le dernier passage.
    await client.query(`INSERT INTO origins_animal_registry(animal_id,player_id,species,sex,born_day)
      SELECT id,player_id,species,sex,created_day FROM origins_animals
      WHERE player_id=$1 ON CONFLICT(animal_id) DO NOTHING`,[id]);
    const trapRows=(await client.query(`SELECT t.building_id,t.checked_day,t.rabbit_ready,b.x,b.y
      FROM origins_rabbit_trap_states t JOIN origins_buildings b ON b.id=t.building_id
      WHERE t.player_id=$1 AND b.kind='rabbit_trap' ORDER BY t.building_id FOR UPDATE OF t`,[id])).rows;
    for(const trap of trapRows){
      if(trap.rabbit_ready||worldDay()-Number(trap.checked_day)<3)continue;
      const place=terrain(Number(trap.x),Number(trap.y));
      const chance=place==='forest'?65:place==='grass'?50:0;
      const caught=crypto.randomInt(100)<chance;
      await client.query(`UPDATE origins_rabbit_trap_states
        SET checked_day=$2,rabbit_ready=$3,rabbit_sex=$4,caught_day=$5
        WHERE building_id=$1`,[trap.building_id,worldDay(),caught,
         caught?(crypto.randomInt(2)===0?'F':'M'):null,caught?worldDay():null]);
    }
    const breeders=(await client.query(`SELECT p.id,COALESCE(xp.xp,0) AS experience
      FROM origins_people p LEFT JOIN origins_profession_xp xp
      ON xp.person_id=p.id AND xp.job='éleveur'
      WHERE p.player_id=$1 AND p.job='éleveur' AND p.age>=16
      AND p.health>20 AND p.training_until_day IS NULL
      AND NOT EXISTS (SELECT 1 FROM origins_construction_sites c WHERE c.player_id=$1
        AND c.worker_id=p.id AND c.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_work_orders w WHERE w.player_id=$1
        AND w.person_id=p.id AND w.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_expeditions e WHERE e.player_id=$1
        AND e.person_id=p.id AND e.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_caravans cv WHERE cv.sender_id=$1
        AND cv.courier_id=p.id AND cv.status<>'completed')`,[id])).rows;
    const activeBreeder=breeders.length>0;
    const breederLevel=breeders.reduce((max,b)=>Math.max(max,professionLevel(b.experience)),1);
    const helpers=(await client.query("SELECT age,health,energy,hunger,thirst,child_activity,apprentice_job,secondary_city_id,home_building_id FROM origins_people WHERE player_id=$1 AND age BETWEEN 8 AND 15",[id])).rows;
    const animalHelpers=Math.min(2,helpers.filter(p=>childActivity(p,{pen:pens},animalCount)==='animals').length);
    const breederCareBonus=Math.min(5,Math.floor((breederLevel-1)/2));
    // Les animaux se nourrissent via la consommation horaire commune.
    // L'éleveur complète les soins et l'eau ; il ne prélève plus une deuxième ration.
    const herdNeeds=(await client.query('SELECT id,hunger,thirst,health,cared_day FROM origins_animals WHERE player_id=$1 ORDER BY id FOR UPDATE',[id])).rows;
    for(const a of herdNeeds){
      const days=Math.min(14,Math.max(0,worldDay()-Number(a.cared_day||worldDay())));
      if(!days)continue;
      const hydrationDays=Math.min(days,Math.max(0,worldDay()-Number(player.water_started_day)));
      const fed=Number(player.food)>0,hydrated=Number(player.water)>0,care=activeBreeder&&fed&&hydrated;
      const hunger=Math.max(0,Math.min(100,Number(a.hunger)+(fed?(care?5+breederCareBonus+animalHelpers:2):-9)*days));
      const thirst=Math.max(0,Math.min(100,Number(a.thirst)+(hydrated?(care?6+breederCareBonus+animalHelpers:3):-12)*hydrationDays));
      const health=Math.max(0,Math.min(100,Number(a.health)+((hunger<25||thirst<25)?-6:care?2+Math.floor(breederCareBonus/2):0)*days));
      await client.query('UPDATE origins_animals SET hunger=$1,thirst=$2,health=$3,cared_day=$4 WHERE id=$5 AND player_id=$6',[hunger,thirst,health,worldDay(),a.id,id]);
    }
    // V58.17 : gestation, naissance, généalogie et lactation après mise bas.
    const today=worldDay();
    const gestation={lapin:3,cochon:5,bovin:8,cheval:12};
    const maturity={lapin:5,cochon:9,bovin:14,cheval:HORSE_ADULT_DAYS};
    const waiting=(await client.query(
      'SELECT mother_id,father_id,family,due_day FROM origins_animal_pregnancies WHERE player_id=$1 AND due_day<=$2 ORDER BY due_day,mother_id FOR UPDATE',
      [id,today])).rows;
    for(const preg of waiting){
      const mother=(await client.query(
        'SELECT id,species,pen_building_id FROM origins_animals WHERE player_id=$1 AND id=$2',
        [id,preg.mother_id])).rows[0];
      if(!mother){
        await client.query('UPDATE origins_animal_registry SET births_count=births_count+1 WHERE animal_id=$1 AND player_id=$2',
        [preg.father_id,id]);
      await client.query('DELETE FROM origins_animal_pregnancies WHERE mother_id=$1 AND player_id=$2',[preg.mother_id,id]);
        continue;
      }
      if(!mother.pen_building_id)continue;
      const occupied=(await client.query(
        `SELECT COUNT(a.id)::int AS n,b.level FROM origins_buildings b
          LEFT JOIN origins_animals a ON a.pen_building_id=b.id AND a.player_id=$1
          WHERE b.id=$2 AND b.player_id=$1 AND b.kind='pen' GROUP BY b.id`,
        [id,mother.pen_building_id])).rows[0];
      if(!occupied||Number(occupied.n)>=enclosureCapacity(player.race,occupied.level))continue; // La gestation reste en attente si l'enclos est plein.
      const sex=crypto.randomInt(2)===0?'F':'M';
      const species=preg.family==='bovin'?(sex==='F'?'vache':'taureau'):preg.family;
      const baby=(await client.query(
        "INSERT INTO origins_animals(player_id,species,sex,created_day,source,pen_building_id) VALUES($1,$2,$3,$4,'naissance',$5) RETURNING id",
        [id,species,sex,today,mother.pen_building_id])).rows[0];
      await client.query(`INSERT INTO origins_animal_registry(animal_id,player_id,species,sex,born_day,mother_id,father_id)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [baby.id,id,species,sex,today,preg.mother_id,preg.father_id]);
       await rewardBreeder(client,id,20);
      await client.query(`UPDATE origins_animal_registry
        SET births_count=births_count+1,last_birth_day=$2,
            lactation_until_day=CASE WHEN species='vache' THEN $2+18 ELSE lactation_until_day END,
            last_milk_day=CASE WHEN species='vache' THEN $2 ELSE last_milk_day END
        WHERE animal_id=$1 AND player_id=$3`,[preg.mother_id,today,id]);
      await client.query('DELETE FROM origins_animal_pregnancies WHERE mother_id=$1 AND player_id=$2',[preg.mother_id,id]);
      await client.query(`INSERT INTO origins_village_events(player_id,kind,message,created_day)
        VALUES($1,'animal_birth',$2,$3)`,
        [id,'🐾 Naissance dans ton troupeau : '+species+' ('+(sex==='F'?'femelle':'mâle')+').',today]);
    }
    // Accouplement : même enclos, adultes en forme, sans parenté directe ou fratrie.
    if(pens&&activeBreeder&&today-Number(player.last_breed_day)>=3){
      const all=(await client.query(`SELECT a.id,a.species,a.sex,a.pen_building_id,
        a.created_day,a.hunger,a.thirst,a.health,
        reg.mother_id,reg.father_id,reg.last_birth_day
        FROM origins_animals a JOIN origins_animal_registry reg ON reg.animal_id=a.id
        WHERE a.player_id=$1 ORDER BY a.id`,[id])).rows;
      const penList=(await client.query("SELECT id FROM origins_buildings WHERE player_id=$1 AND kind='pen' ORDER BY id",[id])).rows;
      const pending=(await client.query('SELECT mother_id FROM origins_animal_pregnancies WHERE player_id=$1',[id])).rows;
      const expecting=new Set(pending.map(p=>String(p.mother_id)));
      const unrelated=(m,d)=>String(m.id)!==String(d.mother_id||'')&&
        String(d.id)!==String(m.father_id||'')&&
        String(m.id)!==String(d.father_id||'')&&String(d.id)!==String(m.mother_id||'')&&
        !(m.mother_id&&d.mother_id&&String(m.mother_id)===String(d.mother_id))&&
        !(m.father_id&&d.father_id&&String(m.father_id)===String(d.father_id))&&
        !(m.mother_id&&d.father_id&&String(m.mother_id)===String(d.father_id))&&
        !(m.father_id&&d.mother_id&&String(m.father_id)===String(d.mother_id));
      for(const family of ['lapin','cochon','bovin','cheval']){
        let match=null;
        for(const pen of penList){
          const inPen=all.filter(a=>String(a.pen_building_id)===String(pen.id));
          const ready=inPen.filter(a=>today-Number(a.created_day)>=maturity[family]&&
            Number(a.hunger)>=40&&Number(a.thirst)>=40&&Number(a.health)>=60&&
            (family==='bovin'?['vache','taureau'].includes(a.species):a.species===family));
          const mothers=ready.filter(a=>a.sex==='F'&&!expecting.has(String(a.id))&&
            (!a.last_birth_day||today-Number(a.last_birth_day)>=gestation[family]+4));
          const fathers=ready.filter(a=>a.sex==='M');
          for(const mother of mothers){
            const father=fathers.find(d=>unrelated(mother,d));
            if(father){match={mother,father};break}
          }
          if(match)break;
        }
        if(match){
          await client.query(`INSERT INTO origins_animal_pregnancies(mother_id,player_id,father_id,family,conceived_day,due_day)
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(mother_id) DO NOTHING`,
            [match.mother.id,id,match.father.id,family,today,today+Math.max(1,Math.round(gestation[family]*racialFactor(player.race,'gestation')))]);
          expecting.add(String(match.mother.id));
        }
      }
      await client.query('UPDATE origins_players SET last_breed_day=$2 WHERE id=$1',[id,today]);
    }
    // Collecte du lait seulement après une naissance. Le stock lait est distinct des nourritures.
    const milkCap=40+20*Math.min(5,Number((await client.query(
      "SELECT COUNT(*)::int AS n FROM origins_buildings WHERE player_id=$1 AND kind='store'",[id])).rows[0].n));
    let stockMilk=Number(player.milk)||0;
    const milkCows=(await client.query(`SELECT a.id,a.hunger,a.thirst,a.health,
       reg.last_milk_day,reg.lactation_until_day
       FROM origins_animals a JOIN origins_animal_registry reg ON reg.animal_id=a.id
       WHERE a.player_id=$1 AND a.species='vache' AND reg.lactation_until_day IS NOT NULL
       ORDER BY a.id FOR UPDATE OF a`,[id])).rows;
    for(const cow of milkCows){
      const last=Number(cow.last_milk_day??today);
      const until=Number(cow.lactation_until_day)||0;
      const days=Math.max(0,Math.min(14,Math.min(today,until)-Math.max(last,today-14)));
      const healthy=Number(cow.hunger)>=40&&Number(cow.thirst)>=50&&Number(cow.health)>=50;
      const potential=activeBreeder&&healthy?Math.round(days*(2+Number(bonusForBuildings({},techs).milkYieldBonus||0))*racialFactor(player.race,'milk')*(1+breederLevel*.02)):0;
      const gained=Math.min(potential,Math.max(0,milkCap-stockMilk));
      stockMilk+=gained;
      if(gained){await client.query('UPDATE origins_players SET milk=milk+$2 WHERE id=$1',[id,gained]); await rewardBreeder(client,id,10);}
      if(today>last){
        await client.query(`UPDATE origins_animal_registry
          SET last_milk_day=$2,milk_total=milk_total+$3 WHERE animal_id=$1 AND player_id=$4`,
          [cow.id,Math.min(today,until),gained,id]);
      }
    }
    // Une année de vie = 30 jours de jeu. Tous les changements d'âge sont transactionnels.
    // Children age every ten game days; adults retain thirty-day years.
    // Les places du couvoir sont attribuées automatiquement aux enfants résidents les plus anciens.
    // Les places libérées à 16 ans sont réattribuées au prochain passage.
    if(player.race==='toad'){
     const nursery=(await client.query("SELECT COALESCE(SUM(2*LEAST(5,GREATEST(1,level))),0)::int AS capacity,COALESCE(MAX(level),0)::int AS level FROM origins_buildings WHERE player_id=$1 AND kind='hatchery'",[id])).rows[0];
     const keeper=(await client.query("SELECT 1 FROM origins_people WHERE player_id=$1 AND job='gardien des œufs' AND age>=16 AND health>20 AND training_until_day IS NULL AND secondary_city_id IS NULL LIMIT 1",[id])).rowCount>0;
     const rate=Math.max(2,7-Number(nursery.level)-(keeper?1:0));
     await client.query(`WITH admitted AS (
       SELECT id FROM origins_people WHERE player_id=$1 AND age<16 AND health>0 AND secondary_city_id IS NULL ORDER BY born_day,id LIMIT $3
      ), rates AS (
       SELECT p.id,CASE WHEN a.id IS NOT NULL THEN $4::int ELSE 10 END AS rate
       FROM origins_people p LEFT JOIN admitted a ON a.id=p.id WHERE p.player_id=$1 AND p.age<16
      ) UPDATE origins_people p SET age=p.age+LEAST(16-p.age,FLOOR(GREATEST(0,$2-p.aged_at_day)/r.rate)::int),
      aged_at_day=p.aged_at_day+r.rate*LEAST(16-p.age,FLOOR(GREATEST(0,$2-p.aged_at_day)/r.rate)::int)
      FROM rates r WHERE p.id=r.id AND p.aged_at_day IS NOT NULL`,[id,worldDay(),Number(nursery.capacity),rate]);
    }else{
    await client.query(`UPDATE origins_people SET age=age+LEAST(16-age,FLOOR(GREATEST(0,$2-aged_at_day)/$3)::int), aged_at_day=aged_at_day+$3*LEAST(16-age,FLOOR(GREATEST(0,$2-aged_at_day)/$3)::int) WHERE player_id=$1 AND age<16 AND aged_at_day IS NOT NULL`,[id,worldDay(),player.race==='ant'?5:10]);
    }
    await client.query(`UPDATE origins_people SET age=LEAST(99,age+FLOOR(GREATEST(0,$2-aged_at_day)/$3)::int), aged_at_day=aged_at_day+$3*FLOOR(GREATEST(0,$2-aged_at_day)/$3)::int WHERE player_id=$1 AND age>=16 AND aged_at_day IS NOT NULL`,[id,worldDay(),player.race==='ant'?15:30]);
    await client.query(`UPDATE origins_people p SET job=CASE WHEN p.job='sans métier' AND EXISTS(SELECT 1 FROM origins_profession_xp x WHERE x.person_id=p.id AND x.job=p.apprentice_job AND x.xp>=50) THEN p.apprentice_job ELSE p.job END,mentor_id=NULL,apprentice_job=NULL WHERE p.player_id=$1 AND p.age>=16 AND p.apprentice_job IS NOT NULL`,[id]);
    await client.query(`UPDATE origins_people p SET mentor_id=NULL,apprentice_job=NULL WHERE p.player_id=$1 AND p.age BETWEEN 12 AND 15 AND p.mentor_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM origins_people m WHERE m.id=p.mentor_id AND m.player_id=p.player_id AND m.age>=16 AND m.job=p.apprentice_job AND m.health>0)`,[id]);
    const youth=(await client.query("SELECT id,mother_id,father_id FROM origins_people WHERE player_id=$1 AND age BETWEEN 12 AND 15 AND mentor_id IS NULL ORDER BY id",[id])).rows;
    for(const child of youth){
     const mentor=(await client.query(`SELECT id,job FROM origins_people WHERE player_id=$1 AND age>=16 AND health>20 AND training_until_day IS NULL AND secondary_city_id IS NULL AND job=ANY($4::text[]) ORDER BY CASE WHEN id=$2 OR id=$3 THEN 0 ELSE 1 END,id LIMIT 1`,[id,child.mother_id,child.father_id,apprenticeJobs(player.race)])).rows[0];
     if(mentor)await client.query('UPDATE origins_people SET mentor_id=$2,apprentice_job=$3 WHERE id=$1',[child.id,mentor.id,mentor.job]);
    }
    // Terminer les formations une fois arrivées à échéance ; conserver leur date pour le calcul des récoltes.
    // Production : rattrapage intégral des jours écoulés ; les besoins gardent leurs propres limites.
    const people=(await client.query('SELECT id,name,age,sex,job,mother_id,father_id,born_day,aged_at_day,hunger,thirst,energy,health,home_building_id,last_meal_day,last_drink_day,last_rest_day,rename_allowed,training_until_day,training_job,child_activity,apprentice_job,secondary_city_id,city_joined_day FROM origins_people WHERE player_id=$1 ORDER BY id',[id])).rows;
    const elapsed=Math.max(0,syncDay-player.last_day);
    const buildingRows=(await client.query('SELECT kind,COUNT(*)::int AS n, SUM(GREATEST(0,level-1))::int AS upgrades FROM origins_buildings WHERE player_id=$1 GROUP BY kind',[id])).rows;
     const buildingLevelExtras=Object.fromEntries(buildingRows.map(b=>[b.kind,Number(b.upgrades)]));
    const buildingCounts=Object.fromEntries(buildingRows.map(b=>[b.kind,Number(b.n)]));
    const bonuses=bonusForBuildings(buildingCounts,techs,buildingLevelExtras);
    if(player.race==='toad'&&biome(Number(player.x),Number(player.y))==='marsh')for(const k of Object.keys(bonuses.passive))bonuses.passive[k]*=1.2;
     const buildingLevels=(await client.query('SELECT id,kind,x,y,level,custom_name,rotation FROM origins_buildings WHERE player_id=$1 ORDER BY kind,id',[id])).rows;
    const hasPort=Boolean(buildingCounts.port);
    const activeWorkRows=(await client.query(
      'SELECT person_id FROM origins_work_orders WHERE player_id=$1 AND completed_at IS NULL',[id])).rows;
    const activeBuilders=(await client.query(
      'SELECT worker_id FROM origins_construction_sites WHERE player_id=$1 AND completed_at IS NULL AND worker_id IS NOT NULL',[id])).rows;
    const activeGuides=(await client.query(
      'SELECT person_id FROM origins_expeditions WHERE player_id=$1 AND completed_at IS NULL AND person_id IS NOT NULL',[id])).rows;
    const activeScouts=(await client.query(
      'SELECT person_id FROM origins_scout_missions WHERE player_id=$1 AND completed_at IS NULL AND person_id IS NOT NULL',[id])).rows;
    const activeCouriers=(await client.query(
      "SELECT courier_id FROM origins_caravans WHERE sender_id=$1 AND status<>'completed' AND courier_id IS NOT NULL",[id])).rows;
    const forgeWorkers=(await client.query('SELECT smith_id AS id FROM origins_equipment WHERE player_id=$1 AND ready_at IS NOT NULL UNION SELECT worker_id AS id FROM origins_smelting WHERE player_id=$1 AND completed_at IS NULL UNION SELECT worker_id AS id FROM origins_mining WHERE player_id=$1 AND completed_at IS NULL UNION SELECT scholar_id AS id FROM origins_workshop_research WHERE player_id=$1 AND completed_at IS NULL',[id])).rows;
    const workingPeople=new Set([...forgeWorkers.map(w=>String(w.id)),...activeWorkRows.map(w=>String(w.person_id)),
      ...activeBuilders.map(w=>String(w.worker_id)),
      ...activeGuides.map(w=>String(w.person_id)),
      ...activeScouts.map(w=>String(w.person_id)),
      ...activeCouriers.map(w=>String(w.courier_id))]);
    const xpBefore=(await client.query(
      'SELECT person_id,job,xp FROM origins_profession_xp WHERE player_id=$1',[id])).rows;
    const experience=new Map(xpBefore.map(p=>[String(p.person_id)+'|'+p.job,Number(p.xp)]));
    const productionTools=await passiveTools(client,id);
    const productionNow=Date.now();
    const productionHours=player.production_at?Math.max(0,(productionNow-new Date(player.production_at).getTime())/3600000):0;
    if(elapsed){
      const gain={wood:0,stone:0,food:0,water:0,knowledge:0};
      const tools=productionTools;
      for(const person of people){
        if(person.secondary_city_id)continue;
        const effectiveJob=person.training_until_day && person.training_until_day<=worldDay()?person.training_job:person.job;
        const activeDays=person.training_until_day
          ?Math.max(0,Math.min(elapsed,worldDay()-Math.max(Number(player.last_day),Number(person.training_until_day)))):elapsed;
        const working=workingPeople.has(String(person.id));
        const active=citizenFitForWork(person)&&!working;
        if(childHelp(person)&&elapsed>0){
         for(const [resource,amount] of youthProduction(person,player,player,buildingCounts,bonuses,buildingLevelExtras,animalCount,professionSkill(experience.get(String(person.id)+'|'+person.apprentice_job)||0).bonus))gain[resource]+=youthGain(syncDay,elapsed,amount);
        }
        const culture=CULTURES[player.race]||CULTURES.human;
        const baseJob=baseRacialJob(player.race,effectiveJob);
        let key=production[effectiveJob],amount=effectiveJob==='porteur d’eau'?12:effectiveJob==='chasseur'?2:effectiveJob==='pêcheur'?3:1;
        if(effectiveJob===culture.specialty){key=culture.resource;amount=culture.specialtyOutput;}
        const pondLevels=marshFishpondLevels(player.race,baseJob,buildingCounts,buildingLevelExtras);
        if(pondLevels)amount+=pondLevels;
        if(effectiveJob==='alchimiste des marais')amount=2+Number(buildingLevelExtras.toxin_lab||0);
        if(active && key && (!TOAD_JOBS[effectiveJob]||(player.race==='toad'&&buildingCounts[TOAD_JOBS[effectiveJob]])) && (baseJob!=='pêcheur'||hasPort||pondLevels) && (effectiveJob!=='porteur d’eau'||bonuses.storageCaps.water>0)){
          if(baseJob===culture.passiveJob && key===culture.passiveResource)amount+=1;
          if(effectiveJob===culture.specialty && player.heritage_researched)amount+=1;
          if(effectiveJob===culture.specialty)amount+=Number(bonuses.workerBonus.cultural||0);
          if(baseJob==='chasseur')amount+=Number(bonuses.workerBonus.hunter||0);
          if(baseJob==='cueilleur')amount+=Number(bonuses.workerBonus.gatherer||0);
          if(baseJob==='bûcheron')amount+=bonuses.workerBonus.woodcutter;
          if(baseJob==='tailleur de pierre'||effectiveJob==='mineur des profondeurs')amount+=bonuses.workerBonus.stonecutter;
          if(baseJob==='savant')amount+=bonuses.workerBonus.scholar;
          if(effectiveJob==='porteur d’eau')amount+=bonuses.workerBonus.watercarrier;
          if(baseJob==='pêcheur')amount+=bonuses.workerBonus.fisher;
          const professionXp=experience.get(String(person.id)+'|'+effectiveJob)||0;
          amount*=1+professionSkill(professionXp).bonus/100;
          amount=citizenDailyOutput(amount,person)*productionFactor(player.race,key,baseJob)*(player.race==='toad'&&biome(Number(player.x),Number(player.y))==='marsh'?1.2:1);
          const tool=passiveTool(tools,person.id,key,baseJob);
          const boostedDays=tool?Math.min(activeDays,Number(tool.durability)):0;
          gain[key]+=amount*(activeDays+boostedDays*(tool?.bonus||0));
          if(boostedDays>0)await client.query('UPDATE origins_equipment SET durability=GREATEST(0,durability-$2) WHERE id=$1',[tool.id,boostedDays]);
          if(activeDays>0)await grantProfessionXp(client,id,person.id,effectiveJob,activeDays*12,person.name);
        }
        // L'éleveur progresse en prenant soin d'animaux, pas en restant inactif.
        if(active && effectiveJob==='éleveur'&&pens>0&&animalCount>0&&activeDays>0)
          await grantProfessionXp(client,id,person.id,'éleveur',activeDays*10,person.name);
      }
      // Les bonus passifs ne se déclenchent qu'à la synchronisation du jour (transaction unique).
      gain.wood+=bonuses.passive.wood*elapsed;
      gain.stone+=bonuses.passive.stone*elapsed;
      gain.food+=bonuses.passive.food*elapsed;
      gain.knowledge+=bonuses.passive.knowledge*elapsed;
      if(!aquaticRace(player.race)&&buildingCounts.rain_collector){
       const collectors=buildingLevels.filter(b=>b.kind==='rain_collector').slice(0,3);
       for(let day=syncDay-elapsed;day<syncDay;day++)if(['Pluie','Orage'].includes(weather(day).kind))for(const b of collectors)gain.water+=12*Math.max(1,Math.min(5,Number(b.level)||1));
      }
      const racialRare=RACIAL_MATERIALS[player.race];
      if(racialRare){
        const daily=racialProductionPerDay(player.race,people,buildingCounts,workingPeople,buildingLevelExtras);
        const rareGain=youthGain(syncDay,elapsed,daily);
        if(rareGain)await client.query("INSERT INTO origins_rare_inventory(player_id,kind,quantity) VALUES($1,$2,$3) ON CONFLICT(player_id,kind) DO UPDATE SET quantity=origins_rare_inventory.quantity+EXCLUDED.quantity",[id,racialRare,rareGain]);
      }
      // Only boost production during the membership's overlap with the simulated interval.
      if(membership){
       const intervalMs=elapsed*3600000/daysPerHour();
       const overlap=Math.max(0,Math.min(Date.now(),Date.parse(membership.expires_at))-Math.max(Date.now()-intervalMs,Date.parse(membership.starts_at)));
       const fraction=intervalMs>0?Math.min(1,overlap/intervalMs):0;
       for(const key of Object.keys(gain))gain[key]*=1+fraction*(key==='knowledge'?.10:.15);
      }
      // Les excédents historiques ne sont pas effacés ; la ration est calculée plus bas par heure réelle.
      const caps=bonuses.storageCaps;
      await client.query(`UPDATE origins_players SET
        wood=wood+LEAST(GREATEST(0,$6-wood),GREATEST(0,$2)),
        stone=stone+LEAST(GREATEST(0,$7-stone),GREATEST(0,$3)),
        food=food+LEAST(GREATEST(0,$8-food),GREATEST(0,$4)),
        knowledge=knowledge+LEAST(GREATEST(0,$9-knowledge),GREATEST(0,$5)),
        water=water+LEAST(GREATEST(0,$11-water),GREATEST(0,$12)),
        last_day=$10 WHERE id=$1`,
        [id,...['wood','stone','food','knowledge'].map(k=>player.production_at?0:Math.round(gain[k])),
          Math.floor(caps.wood),Math.floor(caps.stone),Math.floor(caps.food),Math.floor(caps.knowledge),syncDay,Math.floor(caps.water),player.production_at?0:Math.round(gain.water)]);
    }
    if(elapsed>0)await randomVillageEvent(client,player,syncDay,bonuses.storageCaps,people);
    // Une ration horaire réelle pour tous les citoyens et animaux ; partie sauvegardée au centième près.
    const animalsForUpkeep=(await client.query('SELECT species FROM origins_animals WHERE player_id=$1',[id])).rows;
    const soldiers=Number((await client.query('SELECT soldiers FROM origins_troops WHERE player_id=$1',[id])).rows[0]?.soldiers||0);
    // Real-time resource accrual, using the same hourly rates as the UI.
    const productionPeople=people.map(p=>({...p,skill:professionSkill(experience.get(String(p.id)+'|'+p.job)||0),apprenticeSkill:professionSkill(experience.get(String(p.id)+'|'+p.apprentice_job)||0)}));
    const productionStats=villageStatistics({player,resources:player,people:productionPeople,animals:animalsForUpkeep,buildingCounts,bonuses,tools:productionTools,soldiers,buildingLevelExtras,premiumActive,workOrders:[...workingPeople].map(person_id=>({person_id})),constructionSites:[],expeditions:[],scouting:null,caravans:[],farmPlots:[],enclosures:[],couples:[],discoveryCount:0});
    const accrued={},remainders={};
    for(const row of productionStats.resources){
      const total=Math.max(0,Number(player.production_remainders?.[row.key]||0)+row.productionHour*productionHours);
      accrued[row.key]=Math.floor(total+1e-9);remainders[row.key]=Math.max(0,total-accrued[row.key]);
    }
    await client.query(`UPDATE origins_players SET
      wood=wood+LEAST(GREATEST(0,$2-wood),$3),
      stone=stone+LEAST(GREATEST(0,$4-stone),$5),
      knowledge=knowledge+LEAST(GREATEST(0,$6-knowledge),$7),
      production_at=$8,production_remainders=$9::jsonb WHERE id=$1`,
      [id,Math.floor(bonuses.storageCaps.wood),accrued.wood,Math.floor(bonuses.storageCaps.stone),accrued.stone,Math.floor(bonuses.storageCaps.knowledge),accrued.knowledge,new Date(productionNow),JSON.stringify(remainders)]);
    const upkeep=foodRate(people.filter(p=>!p.secondary_city_id),animalsForUpkeep,player.race,soldiers);
    const elapsedHours=Math.max(0,Math.min(7,(productionNow-new Date(player.food_upkeep_at).getTime())/3600000));
    const totalDue=Number(player.food_upkeep_remainder||0)+elapsedHours*upkeep.total;
    const due=Math.max(0,Math.floor(totalDue+1e-9));
    const remainder=Math.max(0,Math.min(.999999999,totalDue-due));
    const stockBefore=(await client.query('SELECT food FROM origins_players WHERE id=$1',[id])).rows[0];
    const availableFood=Number(stockBefore.food)+accrued.food;
    const unpaid=Math.max(0,due-availableFood);
    await client.query(`UPDATE origins_players SET food=LEAST(GREATEST(food,$5),GREATEST(0,food+$4-$2)),
      food_upkeep_remainder=$3,food_upkeep_at=$6 WHERE id=$1`,[id,due,remainder,accrued.food,Math.floor(bonuses.storageCaps.food),new Date(productionNow)]);
    if(unpaid>0){
      const starvation=Math.min(25,Math.max(1,Math.ceil(unpaid/Math.max(1,people.length+animalsForUpkeep.length)*10)));
      if(elapsed===0)await client.query('UPDATE origins_people SET hunger=GREATEST(0,hunger-$2) WHERE player_id=$1',[id,starvation]);
      await client.query('UPDATE origins_animals SET hunger=GREATEST(0,hunger-$2) WHERE player_id=$1',[id,starvation]);
    }
    // L'eau est consommée réellement chaque heure, même quand les citoyens ne travaillent pas.
    const waterUpkeep=waterRate(people.filter(p=>!p.secondary_city_id),animalsForUpkeep,player.race);
    const waterHours=Math.max(0,Math.min(7,(productionNow-new Date(player.water_upkeep_at).getTime())/3600000));
    const totalWaterDue=Number(player.water_upkeep_remainder||0)+waterHours*waterUpkeep.total;
    const dueWater=Math.max(0,Math.floor(totalWaterDue+1e-9));
    const waterRemainder=Math.max(0,Math.min(.999999999,totalWaterDue-dueWater));
    const waterStock=(await client.query('SELECT water FROM origins_players WHERE id=$1',[id])).rows[0];
    const availableWater=Number(waterStock.water)+accrued.water;
    const waterShortage=Math.max(0,dueWater-availableWater);
    await client.query(`UPDATE origins_players SET water=LEAST(GREATEST(water,$5),GREATEST(0,water+$4-$2)),
      water_upkeep_remainder=$3,water_upkeep_at=$6 WHERE id=$1`,
      [id,dueWater,waterRemainder,accrued.water,Math.floor(bonuses.storageCaps.water),new Date(productionNow)]);
    if(waterShortage>0){
      const dehydration=Math.min(25,Math.max(1,Math.ceil(
        waterShortage/Math.max(1,people.length+animalsForUpkeep.length)*12)));
      if(elapsed===0)await client.query(`UPDATE origins_people SET thirst=GREATEST(0,thirst-$2),
        health=CASE WHEN thirst-$2<25 THEN GREATEST(0,health-2) ELSE health END WHERE player_id=$1`,
        [id,dehydration]);
      await client.query(`UPDATE origins_animals SET thirst=GREATEST(0,thirst-$2),
        health=CASE WHEN thirst-$2<25 THEN GREATEST(0,health-2) ELSE health END WHERE player_id=$1`,
        [id,dehydration]);
    }
    // V60.7 : comportements autonomes réels, liés aux rations horaires déjà débités.
    // Ne jamais retirer une seconde fois nourriture ou eau pour un repas individuel.
    // Les taux reflètent la part payée du forfait village (citoyens + animaux).
    // Même facturation horaire qu'avant : l'étape ci-dessous ne dépense aucune ressource.
    const foodCoverage=rationCoverage(due,unpaid,availableFood);
    const waterCoverage=rationCoverage(dueWater,waterShortage,availableWater);
    const hydrationElapsed=Math.min(elapsed,Math.max(0,syncDay-Number(player.water_started_day)));
    if(elapsed>0){
      const currentCouples=(await client.query(
        'SELECT mother_id,father_id FROM origins_couples WHERE player_id=$1',[id])).rows;
      const relatives=new Map(people.map(person=>[String(person.id),new Set()]));
      const link=(a,b)=>{
        if(!a||!b||!relatives.has(String(a))||!relatives.has(String(b)))return;
        relatives.get(String(a)).add(String(b));
        relatives.get(String(b)).add(String(a));
      };
      for(const couple of currentCouples)link(couple.mother_id,couple.father_id);
      for(const person of people){
        link(person.id,person.mother_id);link(person.id,person.father_id);
      }
      const living=new Map(people.map(person=>[String(person.id),person.home_building_id?String(person.home_building_id):null]));
      const adverseWeather=['Neige','Orage'].includes(weather(syncDay).kind);
      for(const person of people){
        const care=advanceCitizenNeeds({
          person,elapsed,hydrationElapsed,foodCoverage,waterCoverage,
          dailyEnergy:bonuses.dailyEnergy+Math.min(2,people.filter(p=>person.home_building_id&&String(p.home_building_id)===String(person.home_building_id)&&childActivity(p,buildingCounts,animalCount)==='home').length),dailyHealth:bonuses.dailyHealth*racialFactor(player.race,'health'),
          familyAtHome:Boolean(person.home_building_id&&[...(relatives.get(String(person.id))||[])].some(
            relative=>living.get(relative)===String(person.home_building_id))),
          adverseWeather,day:syncDay
        });
        await client.query(`UPDATE origins_people SET
          hunger=$2,thirst=$3,energy=$4,health=$5,
          last_meal_day=COALESCE($6,last_meal_day),
          last_drink_day=COALESCE($7,last_drink_day),
          last_rest_day=COALESCE($8,last_rest_day)
          WHERE id=$1 AND player_id=$9`,
          [person.id,care.hunger,care.thirst,care.energy,care.health,
           care.lastMeal,care.lastDrink,care.lastRest,id]);
      }
    }
    await client.query(`UPDATE origins_people SET job=training_job,training_job=NULL,training_until_day=NULL WHERE player_id=$1 AND training_until_day IS NOT NULL AND training_until_day<=$2`,[id,worldDay()]);
    // Récupère les places libres dès qu'une hutte vient d'être construite ou améliorée.
    // Deux passages légers permettent aussi aux nouveau-nés de rejoindre un parent.
    await autoHouseCitizens(client,id);
    await simulateFamilies(client,id,worldDay(),player.race,player.reproduction_enabled!==false);
    await autoHouseCitizens(client,id);
    await completeWorkOrders(client,id,bonuses.storageCaps);
    // Mêmes taux de production et de consommation que les statistiques du village :
    // on projette les stocks à deux heures sans débit supplémentaire.
    const forecastResources=(await client.query(
      'SELECT wood,stone,food,water,knowledge,heritage_researched FROM origins_players WHERE id=$1',[id])).rows[0];
    const forecastPeople=(await client.query(`SELECT id,age,job,health,energy,hunger,thirst,
      training_until_day,home_building_id,child_activity,apprentice_job,secondary_city_id FROM origins_people WHERE player_id=$1 ORDER BY id`,[id])).rows;
    for(const resident of forecastPeople){
      resident.skill=professionSkill(experience.get(String(resident.id)+'|'+resident.job)||0);
      resident.apprenticeSkill=professionSkill(experience.get(String(resident.id)+'|'+resident.apprentice_job)||0);
    }
    const forecastStats=villageStatistics({
      player,resources:forecastResources,people:forecastPeople,animals:animalsForUpkeep,soldiers,tools:await passiveTools(client,id),
      buildingCounts,bonuses,buildingLevelExtras,
      workOrders:[...workingPeople].map(person_id=>({person_id})),
      constructionSites:[],expeditions:[],scouting:null,caravans:[],
      farmPlots:[],enclosures:[],couples:[],discoveryCount:0
    });
    const forecastNet=Object.fromEntries(forecastStats.resources.map(q=>[q.key,q.netHour]));
    await startCitizenInitiative(client,id,player,bonuses,forecastNet);
    await advanceCaravans(client,id,bonuses.storageCaps);
    await advanceTradeRoutes(client,id);
    const caravansOutgoing=(await client.query(caravanDetailQuery+
      "WHERE c.sender_id=$1 ORDER BY c.id DESC LIMIT 25",[id])).rows;
    const caravansIncoming=(await client.query(caravanDetailQuery+
      "WHERE c.target_id=$1 ORDER BY c.id DESC LIMIT 25",[id])).rows;
    const tradeRoutes=(await client.query(`SELECT r.*,p.name AS target_name,person.name AS courier_name FROM origins_trade_routes r
      LEFT JOIN origins_players p ON p.id=r.target_id LEFT JOIN origins_people person ON person.id=r.courier_id
      WHERE r.player_id=$1 ORDER BY r.id DESC LIMIT 20`,[id])).rows;
    const activeCaravans=caravansOutgoing.filter(c=>c.status!=='completed');
    const carts=(await client.query(`SELECT t.id,t.built_at,
      EXISTS(SELECT 1 FROM origins_caravans c WHERE c.cart_id=t.id AND c.status<>'completed') AS occupied
      FROM origins_carts t WHERE t.player_id=$1 ORDER BY t.id`,[id])).rows;
    const updated=(await client.query('SELECT wood,food,stone,water,knowledge,milk,last_day,navigation_researched,boats,heritage_researched,auto_initiatives_enabled,auto_initiative_day,auto_stock_targets FROM origins_players WHERE id=$1',[id])).rows[0];
    const currentPeople=(await client.query('SELECT id,name,age,sex,job,mother_id,father_id,born_day,aged_at_day,hunger,thirst,energy,health,home_building_id,housing_auto_opt_out,last_meal_day,last_drink_day,last_rest_day,rename_allowed,twin_group_id,training_until_day,training_job,mentor_id,apprentice_job,child_activity,secondary_city_id,city_joined_day FROM origins_people WHERE player_id=$1 ORDER BY id',[id])).rows;
    const homes=(await client.query("SELECT id,x,y,level,level+2 AS capacity FROM origins_buildings WHERE player_id=$1 AND kind='hut' ORDER BY id",[id])).rows;
    // Peaceful observation: resolve once on return and use the existing scout reservation.
    const observations=(await client.query("SELECT s.*,p.name AS target_name FROM origins_scout_missions s JOIN origins_players p ON p.id=s.target_player_id WHERE s.player_id=$1 AND s.completed_at IS NULL FOR UPDATE OF s",[id])).rows;
    for(const s of observations){
      if(Date.now()<Date.parse(s.started_at)+Number(s.outward_ms)+Number(s.observe_ms)+Number(s.return_ms))continue;
      const guide=currentPeople.find(p=>String(p.id)===String(s.person_id)&&Number(p.health)>0);
      if(guide){
        const report=(await client.query("SELECT (SELECT count(*) FROM origins_people WHERE player_id=$1 AND health>0)::int AS population,(SELECT count(*) FROM origins_buildings WHERE player_id=$1)::int AS buildings,(SELECT count(*) FROM origins_workshop_research WHERE player_id=$1 AND completed_at IS NOT NULL)::int AS technologies,COALESCE((SELECT soldiers FROM origins_troops WHERE player_id=$1),0)::int AS soldiers,COALESCE((SELECT max(level) FROM origins_buildings WHERE player_id=$1 AND kind='barracks'),0)::int AS barracks",[s.target_player_id])).rows[0];
        await grantProfessionXp(client,id,guide.id,'explorateur',30,guide.name);
        await diplomaticLetter(client,id,'Rapport d’observation pacifique',s.target_name+' : '+report.population+' habitants, '+report.buildings+' bâtiments, '+report.technologies+' technologies, '+report.soldiers+' soldats, caserne niveau '+report.barracks+'. Observations au retour, susceptibles de changer. +30 XP exploration.',guide.name);
      }else await diplomaticLetter(client,id,'Observation interrompue','L’explorateur n’est plus disponible. Aucun renseignement obtenu.',s.target_name);
      await client.query('UPDATE origins_scout_missions SET completed_at=now() WHERE id=$1',[s.id]);
      s.completed_at=new Date();
    }
    const scouting=observations.find(s=>!s.completed_at)||null;
    // Toutes les expéditions actives sont traitées, chacune avec son propre habitant.
    const activeExpeditions=(await client.query(`SELECT * FROM origins_expeditions
      WHERE player_id=$1 AND completed_at IS NULL ORDER BY id FOR UPDATE`,[id])).rows;
    for(const trip of activeExpeditions){
      // Migration des anciennes expéditions sans guide : ne pas prendre un guide déjà parti.
      if(!trip.person_id){
        const guide=(await client.query(`SELECT p.id,p.name FROM origins_people p
          WHERE p.player_id=$1 AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL
          AND NOT EXISTS (SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_equipment eq WHERE eq.smith_id=p.id AND eq.ready_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_smelting sm WHERE sm.worker_id=p.id AND sm.completed_at IS NULL)
 AND NOT EXISTS (SELECT 1 FROM origins_mining mn WHERE mn.worker_id=p.id AND mn.completed_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM origins_construction_sites c WHERE c.worker_id=p.id AND c.completed_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM origins_scout_missions s WHERE s.person_id=p.id AND s.completed_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM origins_expeditions e WHERE e.person_id=p.id AND e.completed_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM origins_caravans cv WHERE cv.courier_id=p.id AND cv.status<>'completed')
          ORDER BY CASE WHEN p.job='explorateur' THEN 0 ELSE 1 END,p.id LIMIT 1 FOR UPDATE OF p`,[id])).rows[0];
        if(guide){
          await client.query('UPDATE origins_expeditions SET person_id=$2 WHERE id=$1 AND person_id IS NULL',[trip.id,guide.id]);
          trip.person_id=guide.id;
        }
      }
      const finishes=new Date(trip.started_at).getTime()+Number(trip.outward_ms)+
        Number(trip.stay_ms)+Number(trip.return_ms);
      // Révéler uniquement le chemin effectivement parcouru, même avant le retour.
      const progress=Math.max(0,Math.min(1,(Date.now()-new Date(trip.started_at).getTime())/Math.max(1,Number(trip.outward_ms))));
      const ox=Number(player.x),oy=Number(player.y),tx=Number(trip.x),ty=Number(trip.y);
      const steps=Math.max(1,Math.abs(tx-ox),Math.abs(ty-oy));
      const cells=new Map();
      const vision=Math.max(1,Math.min(3,Number(trip.vision_radius)||1));
      const maritime=player.race==='toad'||aquaticRace(player.race)||waterSourceInfo(tx,ty)?.shore===false;
      for(let step=0;step<=Math.floor(steps*progress);step++){
        const x=Math.round(ox+(tx-ox)*step/steps),y=Math.round(oy+(ty-oy)*step/steps);
        for(let dx=-vision;dx<=vision;dx++)for(let dy=-vision;dy<=vision;dy++){
          if(dx*dx+dy*dy>vision*vision)continue;
          const a=x+dx,b=y+dy;
          if(!validateCoord(a,b)||(aquaticRace(player.race)&&terrain(a,b)!=='water')||(!maritime&&waterSourceInfo(a,b)?.shore===false))continue;
          cells.set(a+','+b,[a,b]);
        }
      }
      if(cells.size){
        const points=[...cells.values()];
        await client.query(`INSERT INTO origins_discoveries(player_id,x,y)
          SELECT $1,u.x,u.y FROM unnest($2::int[],$3::int[]) AS u(x,y) ON CONFLICT DO NOTHING`,
          [id,points.map(p=>p[0]),points.map(p=>p[1])]);
      }
      if(Date.now()<finishes)continue;
      const destinationRadius=vision+1;
      for(let dy=-destinationRadius;dy<=destinationRadius;dy++)for(let dx=-destinationRadius;dx<=destinationRadius;dx++){
        if(validateCoord(Number(trip.x)+dx,Number(trip.y)+dy)&&dx*dx+dy*dy<=destinationRadius*destinationRadius+1&&(player.race==='toad'||!aquaticRace(player.race)||terrain(Number(trip.x)+dx,Number(trip.y)+dy)==='water'))
          await client.query('INSERT INTO origins_discoveries(player_id,x,y) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
            [id,Number(trip.x)+dx,Number(trip.y)+dy]);
      }
      const locationBiome=biome(tx,ty);
      const pending=Number((await client.query(
        'SELECT COUNT(*)::int AS n FROM origins_stranger_encounters WHERE player_id=$1 AND resolved_at IS NULL',[id]
      )).rows[0].n);
      const population=currentPeople.length+pending;
      const travelerWeight=raceTerrainAllowed(player.race,tx,ty)
        ? travelerRate(population,population>2?racialFactor(player.race,'arrival'):1) : 0;
      const draw=expeditionRoll(trip);
      const kind=expeditionOutcome(draw.roll,travelerWeight,Boolean(WILDLIFE_BY_BIOME[locationBiome]?.length));
      const wildlife=kind==='wildlife'?encounterForTrip(trip):null;
      if(wildlife)await client.query(`INSERT INTO origins_animal_encounters(player_id,expedition_id,species,sex,biome)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT (expedition_id) DO NOTHING`,
        [id,trip.id,wildlife.species,wildlife.sex,wildlife.biome]);
      const newcomer=kind==='traveler'?strangerForTrip(trip,player.race,currentPeople.map(p=>p.name)):null;
      if(newcomer)await client.query(`INSERT INTO origins_stranger_encounters
        (player_id,expedition_id,name,age,sex,job,biome)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(expedition_id) DO NOTHING`,
        [id,trip.id,newcomer.name,newcomer.age,newcomer.sex,newcomer.job,newcomer.biome]);
      const explorer=currentPeople.find(person=>String(person.id)===String(trip.person_id));
      if(explorer?.job==='explorateur')
        await grantProfessionXp(client,id,explorer.id,'explorateur',30,explorer.name);
      const report=expeditionReport({kind,...draw,maritime,newcomer,wildlife});
      if(report.resource){
        const {resource,found}=report;
        report.stored=storableReward(found,Number(updated[resource]),bonuses.storageCaps[resource]);
        if(report.stored){
          // The column comes from the fixed expedition reward catalog.
          await client.query(`UPDATE origins_players SET ${resource}=${resource}+$2 WHERE id=$1`,[id,report.stored]);
          updated[resource]=Number(updated[resource])+report.stored;
        }
      }
      const guide=explorer?.name||'Explorateur du village';
      await client.query(`INSERT INTO origins_village_events(player_id,kind,message,created_day,details)
        VALUES($1,'expedition',$2,$3,$4)`,
        [id,`🧭 ${guide} · ${report.title}. ${report.story}`,worldDay(),
          {...report,guide,x:tx,y:ty,biome:locationBiome}]);
      await client.query('UPDATE origins_expeditions SET completed_at=now() WHERE id=$1',[trip.id]);
    }
    // Un contact est créé uniquement lorsqu'une parcelle de colonie a été découverte.
    const newContacts=(await client.query(`WITH added AS (
      INSERT INTO origins_known_tribes(player_id,target_player_id)
      SELECT $1,p.id FROM origins_players p JOIN origins_discoveries d
        ON d.player_id=$1 AND d.x=p.x AND d.y=p.y WHERE p.id<>$1
      ON CONFLICT DO NOTHING RETURNING target_player_id
    ) SELECT p.id,p.name,p.race FROM added JOIN origins_players p ON p.id=added.target_player_id`,[id])).rows;
    for(const contact of newContacts){
      const reciprocal=await client.query('INSERT INTO origins_known_tribes(player_id,target_player_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING player_id',[contact.id,id]);
      await diplomaticLetter(client,id,'Premier contact',contact.name+' a été découvert. Les échanges diplomatiques sont possibles.',contact.name);
      if(reciprocal.rowCount)await diplomaticLetter(client,contact.id,'Premier contact',player.name+' a découvert ta tribu. Vous pouvez désormais communiquer sans révéler son emplacement.',player.name);
    }
    const knownTribes=(await client.query(`SELECT p.id,p.name,p.race,
      CASE WHEN loc.visible THEN p.x ELSE NULL END AS x,
      CASE WHEN loc.visible THEN p.y ELSE NULL END AS y,
      loc.visible AS location_known,k.discovered_at,
      COALESCE(d.reputation,0) AS reputation,COALESCE(d.treaty,'none') AS treaty,d.proposed_by,
      CASE WHEN $1=d.a THEN d.last_greeting_a ELSE d.last_greeting_b END AS last_greeting_day,
      EXISTS(SELECT 1 FROM origins_known_tribes other WHERE other.player_id=p.id AND other.target_player_id=$1) AS mutual
      FROM origins_known_tribes k JOIN origins_players p ON p.id=k.target_player_id
      CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM origins_discoveries v WHERE v.player_id=$1 AND v.x=p.x AND v.y=p.y) OR EXISTS(SELECT 1 FROM origins_location_shares sh WHERE sh.owner_id=p.id AND sh.viewer_id=$1 AND sh.x=p.x AND sh.y=p.y) AS visible) loc
      LEFT JOIN origins_diplomacy d ON d.a=LEAST($1::bigint,p.id) AND d.b=GREATEST($1::bigint,p.id)
      WHERE k.player_id=$1 ORDER BY k.discovered_at DESC LIMIT 100`,[id])).rows;
    const diplomacyClue=Boolean((await client.query(`SELECT 1 FROM origins_players p WHERE p.id<>$1
      AND NOT EXISTS(SELECT 1 FROM origins_known_tribes k WHERE k.player_id=$1 AND k.target_player_id=p.id)
      AND EXISTS(SELECT 1 FROM origins_discoveries v WHERE v.player_id=$1 AND v.x BETWEEN p.x-4 AND p.x+4 AND v.y BETWEEN p.y-4 AND p.y+4) LIMIT 1`,[id])).rowCount);
    const expeditions=(await client.query(`SELECT e.id,e.x,e.y,e.started_at,e.outward_ms,e.stay_ms,
      e.return_ms,e.person_id,e.horse_id,p.name AS person_name
      FROM origins_expeditions e LEFT JOIN origins_people p ON p.id=e.person_id AND p.player_id=e.player_id
      WHERE e.player_id=$1 AND e.completed_at IS NULL ORDER BY e.id`,[id])).rows;
    const expedition=expeditions[0]||null; // compatibilité avec les anciennes interfaces
    const animals=(await client.query(`SELECT a.id,a.species,a.sex,a.created_day,a.source,a.hunger,a.thirst,a.health,a.pen_building_id,a.training_progress,a.last_training_day,
      reg.name,reg.mother_id,reg.father_id,reg.births_count,reg.last_birth_day,
      reg.lactation_until_day,reg.last_milk_day,reg.milk_total,
      preg.conceived_day,preg.due_day
      FROM origins_animals a
      LEFT JOIN origins_animal_registry reg ON reg.animal_id=a.id AND reg.player_id=a.player_id
      LEFT JOIN origins_animal_pregnancies preg ON preg.mother_id=a.id AND preg.player_id=a.player_id
      WHERE a.player_id=$1 ORDER BY a.id`,[id])).rows;
    const animalRegistry=(await client.query(`SELECT animal_id,player_id,species,sex,name,born_day,
      mother_id,father_id,births_count,last_birth_day,lactation_until_day,milk_total,death_day
      FROM origins_animal_registry WHERE player_id=$1 ORDER BY animal_id`,[id])).rows;
    const enclosures=(await client.query(`SELECT b.id,b.x,b.y,b.custom_name,b.level,COUNT(a.id)::int AS occupied
      FROM origins_buildings b LEFT JOIN origins_animals a ON a.pen_building_id=b.id AND a.player_id=$1
      WHERE b.player_id=$1 AND b.kind='pen'
      GROUP BY b.id ORDER BY b.id`,[id])).rows.map(p=>({...p,capacity:enclosureCapacity(player.race,p.level)}));
    bonuses.animalCapacity=enclosures.reduce((total,p)=>total+p.capacity,0);
    const encounters=(await client.query('SELECT id,species,sex,biome,created_at FROM origins_animal_encounters WHERE player_id=$1 AND resolved_at IS NULL ORDER BY id LIMIT 5',[id])).rows;
    const rabbitTraps=(await client.query(`SELECT t.building_id,t.rabbit_ready,t.rabbit_sex,t.caught_day,t.checked_day,b.x,b.y
      FROM origins_rabbit_trap_states t JOIN origins_buildings b ON b.id=t.building_id
      WHERE t.player_id=$1 AND b.kind='rabbit_trap' ORDER BY b.id`,[id])).rows;
    const workOrders=(await client.query(`SELECT w.id,w.person_id,p.name AS person_name,
      w.x,w.y,w.kind,w.job,w.initiative_auto,w.started_at,w.outward_ms,w.work_ms,w.return_ms
      FROM origins_work_orders w JOIN origins_people p ON p.id=w.person_id
      WHERE w.player_id=$1 AND w.completed_at IS NULL ORDER BY w.id`,[id])).rows;
    const constructionSites=(await client.query(`SELECT c.id,c.x,c.y,c.kind,c.started_at,c.duration_ms,c.worker_id,c.building_id,c.upgrade_to_level,c.rotation,
      p.name AS worker_name FROM origins_construction_sites c
      LEFT JOIN origins_people p ON p.id=c.worker_id
      WHERE c.player_id=$1 AND c.completed_at IS NULL ORDER BY c.id`,[id])).rows;
    await client.query(`INSERT INTO origins_profession_xp(person_id,player_id,job,xp) SELECT id,player_id,job,0 FROM origins_people WHERE player_id=$1 AND job<>'sans métier' ON CONFLICT(person_id,job) DO NOTHING`,[id]);
    const careerWork=(await client.query(`SELECT person_id,kind,COUNT(*)::int AS missions,COALESCE(SUM(gained),0)::int AS gained FROM origins_work_orders WHERE player_id=$1 AND completed_at IS NOT NULL GROUP BY person_id,kind`,[id])).rows;
    const careerTrips=(await client.query(`SELECT person_id,COUNT(*)::int AS total FROM origins_expeditions WHERE player_id=$1 AND completed_at IS NOT NULL GROUP BY person_id`,[id])).rows;
    const careerBuilds=(await client.query(`SELECT worker_id,COUNT(*)::int AS total FROM origins_construction_sites WHERE player_id=$1 AND completed_at IS NOT NULL GROUP BY worker_id`,[id])).rows;
    for(const person of currentPeople){
      const records=careerWork.filter(w=>String(w.person_id)===String(person.id));
      person.career={missions:records.reduce((n,w)=>n+Number(w.missions),0),resources:Object.fromEntries(records.map(w=>[w.kind,Number(w.gained)])),expeditions:Number(careerTrips.find(w=>String(w.person_id)===String(person.id))?.total||0),construction:Number(careerBuilds.find(w=>String(w.worker_id)===String(person.id))?.total||0),children:currentPeople.filter(w=>String(w.mother_id)===String(person.id)||String(w.father_id)===String(person.id)).length};
    }
    const allSkills=(await client.query(
      'SELECT person_id,job,xp FROM origins_profession_xp WHERE player_id=$1',[id])).rows;
    const skillMap=new Map(allSkills.map(q=>[String(q.person_id)+'|'+q.job,professionSkill(q.xp)]));
    const professionSkills=allSkills.map(q=>({person_id:q.person_id,job:q.job,...professionSkill(q.xp)}));
    for(const person of currentPeople){
      person.childActivity=childActivity(person,buildingCounts,animalCount);
      person.profession=person.training_job||person.apprentice_job||person.job;
      person.skill=skillMap.get(String(person.id)+'|'+person.profession)||professionSkill(0);
    }
    await client.query('COMMIT');
    const strangers=(await client.query('SELECT id,name,age,sex,job,biome FROM origins_stranger_encounters WHERE player_id=$1 AND resolved_at IS NULL ORDER BY id LIMIT 8',[id])).rows;
    const eventLog=(await client.query('SELECT id,kind,message,created_day,created_at,details FROM origins_village_events WHERE player_id=$1 ORDER BY id DESC LIMIT 25',[id])).rows;
    const mailLog=(await client.query(`SELECT id,kind,message,created_day,created_at,details FROM origins_village_events
      WHERE player_id=$1 AND kind IN ('expedition','diplomacy','scout','military','market') ORDER BY id DESC LIMIT 100`,[id])).rows;
    const couples=(await client.query('SELECT id,mother_id,father_id,due_day,expecting_twins FROM origins_couples WHERE player_id=$1 ORDER BY id',[id])).rows;
    const discoveryCount=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_discoveries WHERE player_id=$1',[id])).rows[0].n);
    const statistics=villageStatistics({player,resources:updated,people:currentPeople,animals,buildingCounts,soldiers,tools:await passiveTools(client,id),
      bonuses,workOrders,constructionSites,expeditions,scouting,caravans:activeCaravans,farmPlots,enclosures,couples,discoveryCount,buildingLevelExtras,premiumActive});
    const forecastSummary=initiativeShortages(updated,bonuses.storageCaps,{
      targets:updated.auto_stock_targets,
      netPerHour:Object.fromEntries(statistics.resources.map(q=>[q.key,q.netHour])),
      horizonHours:2
    });
    const targetValues=effectiveStockTargets(bonuses.storageCaps,updated.auto_stock_targets);
    const reservedWorkers=new Set([
      ...workOrders.map(w=>String(w.person_id)),
      ...constructionSites.filter(w=>w.worker_id).map(w=>String(w.worker_id)),
      ...expeditions.filter(w=>w.person_id).map(w=>String(w.person_id)),
      ...(scouting?.person_id?[String(scouting.person_id)]:[]),
      ...activeCaravans.filter(w=>w.courier_id).map(w=>String(w.courier_id))
    ]);
    const stockPlans=statistics.resources.filter(q=>['food','water','wood','stone'].includes(q.key)).map(q=>{
      const goal=Number(targetValues[q.key]||0);
      const assigned=workOrders.filter(w=>w.initiative_auto&&w.kind===q.key).map(w=>({
        personId:w.person_id,name:w.person_name,
        startedAt:w.started_at,
        completesAt:new Date(new Date(w.started_at).getTime()+
          Number(w.outward_ms)+Number(w.work_ms)+Number(w.return_ms)).toISOString(),
        x:Number(w.x),y:Number(w.y)
      }));
      const eligible=currentPeople.filter(p=>Number(p.age)>=16&&Number(p.health)>20&&
        Number(p.energy)>22&&Number(p.hunger)>18&&Number(p.thirst)>18&&
        !(p.training_until_day&&Number(p.training_until_day)>worldDay())&&
        !reservedWorkers.has(String(p.id))&&qualifiedHarvestJob(q.key,p.job,player.race));
      const timing=stockRiskTiming(q.stock,goal,q.netHour);
      const atRisk=forecastSummary.some(r=>r.kind===q.key);
      return {
        kind:q.key,stock:q.stock,capacity:q.capacity,target:goal,netHour:q.netHour,
        projected:Math.round(Math.max(0,Math.min(q.capacity,q.stock+q.netHour*2))*10)/10,
        atRisk,underTarget:q.stock<goal,...timing,assigned,
        availableWorkers:eligible.length,
        candidateName:eligible[0]?.name||null,
        autoMissionAlreadyRunning:workOrders.some(w=>w.initiative_auto),
        workSlotsFull:workOrders.length>=bonuses.workMissionCapacity,
        dispatchTodayAvailable:Boolean(updated.auto_initiatives_enabled)&&
          Number(updated.auto_initiative_day||0)<worldDay()
      };
    });
    const racialMaterial=RACIAL_MATERIALS[player.race];
    const racialResourceProduction=racialMaterial?{
      key:racialMaterial,
      productionHour:racialProductionPerDay(player.race,currentPeople,buildingCounts,workingPeople,buildingLevelExtras)*daysPerHour()
    }:null;
    return {reproductionEnabled:player.reproduction_enabled!==false,miningJobs:(await client.query('SELECT * FROM origins_mining WHERE player_id=$1 AND completed_at IS NULL',[id])).rows,equipment:await equipmentState(client,id),racialResourceProduction,freeConstruction:Boolean(player.free_construction),initiatives:{
      forecastHours:2,
      projected:stockPlans,
      enabled:Boolean(updated.auto_initiatives_enabled),
      lastDay:Number(updated.auto_initiative_day||0),
      active:workOrders.filter(w=>w.initiative_auto).length,
      targets:effectiveStockTargets(bonuses.storageCaps,updated.auto_stock_targets),
      configuredTargets:updated.auto_stock_targets,
      capacities:bonuses.storageCaps
    },workshop:{
      hasAtelier:Boolean(buildingCounts.work),hasChief:Boolean(buildingCounts.chief),chiefLevel:Math.max(0,...buildingLevels.filter(b=>b.kind==='chief').map(b=>Number(b.level))),atelierLevel:Math.max(0,...buildingLevels.filter(b=>b.kind==='work').map(b=>Number(b.level))),
      catalog:racialCatalog(WORKSHOP_CATALOG,player.race||'human'),
       eras:ERAS,
       progression:civilizationProgress(researchRows.filter(r=>r.completed_at).map(r=>r.tech_id)),
       unlocks:{buildings:BUILDING_RESEARCH,jobs:JOB_RESEARCH},
      researched:researchRows.filter(r=>r.completed_at).map(r=>r.tech_id),
      active:researchRows.find(r=>!r.completed_at)||null,
      activeResearches:researchRows.filter(r=>!r.completed_at).map(r=>({...r,facility:WORKSHOP_BY_ID.get(r.tech_id)?.facility==='work'?'work':'chief'})),
      legacy:{heritage:Boolean(updated.heritage_researched),navigation:Boolean(updated.navigation_researched)}
    },chiefTradeCosts:CHIEF_TRADE_COSTS[player.race],statistics,race:player.race||'human',culture:CULTURES[player.race]||CULTURES.human,availableJobs:allowedJobs(player.race),resources:updated,people:currentPeople,professionSkills,workOrders,constructionSites,homes,expedition,expeditions,hasPort,buildings:buildingCounts,buildingLevels,buildingBonuses:bonuses,animals,animalRegistry,milkCapacity:milkCap,encounters,rabbitTraps,strangers,eventLog,mailLog,couples,animalCapacity:bonuses.animalCapacity,enclosures,farmPlots,foodUpkeep:foodRate(currentPeople.filter(p=>!p.secondary_city_id),animals,player.race,soldiers),waterUpkeep:waterRate(currentPeople.length,animals,player.race),slaughterYields:MEAT,scouting,knownTribes,diplomacyClue,
      caravansOutgoing,caravansIncoming,tradeRoutes,carts,cartRules:{cost:CART_COST,max:MAX_CARTS,capacity:CART_CAPACITY,footCapacity:FOOT_CAPACITY},traps,activeBreeder,breederLevel,horseTaming:{requiredLevel:HORSE_TAME_LEVEL,food:HORSE_TAME_FOOD,water:HORSE_TAME_WATER},world:worldClock()};
  }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
async function diplomaticLetter(client,recipient,title,message,guide){
 await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day,details) VALUES($1,$2,$3,$4,$5::jsonb)',[recipient,'diplomacy',message,worldDay(),JSON.stringify({title,guide})]);
}
function diplomaticCargo(kind,amount){return amount+' '+({wood:'bois',stone:'pierre',food:'nourriture',knowledge:'savoir'}[kind]||kind);}
app.post('/api/diplomacy/share-location',auth,throttle('share-location',10,60000),async(req,res)=>{
 const me=Number(req.player.id),target=Number(req.body?.targetId);
 if(!Number.isSafeInteger(target)||target<1||target===me)return res.status(400).json({error:'Destinataire invalide'});
 const client=await pool.connect();
 try{await client.query('BEGIN');
 const own=(await client.query('SELECT name,x,y FROM origins_players WHERE id=$1',[me])).rows[0];
 const known=(await client.query('SELECT 1 FROM origins_known_tribes WHERE player_id=$1 AND target_player_id=$2',[me,target])).rowCount;
 if(!known||!own)throw Object.assign(Error('Tribu inconnue'),{status:404});
 const shared=await client.query(`INSERT INTO origins_location_shares(owner_id,viewer_id,x,y) VALUES($1,$2,$3,$4)
 ON CONFLICT(owner_id,viewer_id) DO UPDATE SET x=EXCLUDED.x,y=EXCLUDED.y WHERE (origins_location_shares.x,origins_location_shares.y) IS DISTINCT FROM (EXCLUDED.x,EXCLUDED.y) RETURNING owner_id`,[me,target,own.x,own.y]);
 await client.query('INSERT INTO origins_discoveries(player_id,x,y) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[target,own.x,own.y]);
 if(shared.rowCount)await diplomaticLetter(client,target,'Position partagée',own.name+' partage sa position : X '+own.x+' · Y '+own.y+'.',own.name);
 await client.query('COMMIT');res.json({ok:true,message:'Position partagée.'});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Partage impossible'});}finally{client.release();}
});
app.post('/api/diplomacy/action',auth,throttle('diplomacy-action',30,60000),async(req,res)=>{
 const me=Number(req.player.id),target=Number(req.body?.targetId),action=req.body?.action;
 if(!Number.isSafeInteger(target)||target<1||target===me||!['greet','observe','leave','propose','accept','decline','break','war','peace_propose','peace_accept','peace_decline','surrender'].includes(action))return res.status(400).json({error:'Action diplomatique invalide'});
 const client=await pool.connect();
 try{await client.query('BEGIN');
  const known=(await client.query(`SELECT p.name,EXISTS(SELECT 1 FROM origins_known_tribes k2 WHERE k2.player_id=$2 AND k2.target_player_id=$1) AS mutual
   FROM origins_known_tribes k JOIN origins_players p ON p.id=k.target_player_id WHERE k.player_id=$1 AND k.target_player_id=$2`,[me,target])).rows[0];
  if(!known)throw Object.assign(Error('Civilisation inconnue'),{status:404});
  const a=Math.min(me,target),b=Math.max(me,target);
  await client.query('SELECT pg_advisory_xact_lock($1::bigint)',[116000000+a]);
  await client.query('INSERT INTO origins_diplomacy(a,b) VALUES($1,$2) ON CONFLICT DO NOTHING',[a,b]);
  const d=(await client.query('SELECT * FROM origins_diplomacy WHERE a=$1 AND b=$2 FOR UPDATE',[a,b])).rows[0];
  const day=worldDay(),field=me===a?'last_greeting_a':'last_greeting_b';
  let message='';
  if(action==='war'){
   if(d.treaty==='war')throw Object.assign(Error('Vous êtes déjà en guerre'),{status:409});
   if(d.treaty==='alliance')throw Object.assign(Error('Romps d’abord l’alliance'),{status:409});
   if((await client.query("SELECT 1 FROM origins_diplomatic_pacts WHERE a=$1 AND b=$2 AND kind='pact' AND active",[a,b])).rowCount)throw Object.assign(Error('Romps d’abord le pacte de paix'),{status:409});
   await client.query("INSERT INTO origins_diplomatic_pacts(a,b,kind,proposed_by,active) VALUES($1,$2,'war',$3,true) ON CONFLICT(a,b,kind) DO UPDATE SET active=true,proposed_by=EXCLUDED.proposed_by",[a,b,me]);
   await client.query("UPDATE origins_diplomacy SET treaty='war',proposed_by=NULL,reputation=-100 WHERE a=$1 AND b=$2",[a,b]);message='⚔️ Guerre déclarée à '+known.name+'.';
  }else if(['peace_propose','peace_accept','peace_decline','surrender'].includes(action)){
   if(d.treaty!=='war')throw Object.assign(Error('Aucune guerre en cours'),{status:409});
   if(action==='peace_propose'){
    if(d.proposed_by!==null)throw Object.assign(Error('Une proposition de paix est déjà en cours'),{status:409});
    await client.query('UPDATE origins_diplomacy SET proposed_by=$3 WHERE a=$1 AND b=$2',[a,b,me]);message='Proposition de paix envoyée à '+known.name+'.';
   }else{
    if(action!=='surrender'&&Number(d.proposed_by)!==target)throw Object.assign(Error('Aucune proposition de paix reçue'),{status:409});
    if(action==='peace_decline'){await client.query('UPDATE origins_diplomacy SET proposed_by=NULL WHERE a=$1 AND b=$2',[a,b]);message='Proposition de paix refusée.';}
    else{
     if(action==='surrender'){
      const players=(await client.query('SELECT id,wood,stone,food FROM origins_players WHERE id IN ($1,$2) ORDER BY id FOR UPDATE',[me,target])).rows;
      const own=players.find(p=>Number(p.id)===me);
      const amounts=['wood','stone','food'].map(k=>Math.min(100,Math.max(0,Math.floor(Number(own[k]||0)*0.1))));
      await client.query('UPDATE origins_players SET wood=wood-$2,stone=stone-$3,food=food-$4 WHERE id=$1',[me,...amounts]);
      await client.query('UPDATE origins_players SET wood=wood+$2,stone=stone+$3,food=food+$4 WHERE id=$1',[target,...amounts]);
      message='Capitulation : réparations de '+amounts[0]+' bois, '+amounts[1]+' pierre, '+amounts[2]+' nourriture.';
     }else message='Paix conclue avec '+known.name+'.';
     await client.query("UPDATE origins_diplomacy SET treaty='none',proposed_by=NULL,reputation=-20 WHERE a=$1 AND b=$2",[a,b]);
     await client.query("DELETE FROM origins_diplomatic_pacts WHERE a=$1 AND b=$2 AND kind='war'",[a,b]);
    }
   }
  }else if(action==='greet'){
   if(d.treaty==='war')throw Object.assign(Error('Une guerre est en cours'),{status:409});
   if(d[field]!==null&&day-Number(d[field])<3)throw Object.assign(Error('Attends trois jours de jeu entre deux salutations'),{status:409});
   await client.query('UPDATE origins_diplomacy SET reputation=LEAST(100,reputation+5),'+field+'=$3 WHERE a=$1 AND b=$2',[a,b,day]);message='🤝 Signe de paix adressé à '+known.name+'.';
  }else if(action==='observe'){
   const own=(await client.query('SELECT id,x,y,race FROM origins_players WHERE id=$1 FOR UPDATE',[me])).rows[0];
   const destination=(await client.query('SELECT p.x,p.y FROM origins_players p WHERE p.id=$2 AND (EXISTS(SELECT 1 FROM origins_discoveries v WHERE v.player_id=$1 AND v.x=p.x AND v.y=p.y) OR EXISTS(SELECT 1 FROM origins_location_shares l WHERE l.owner_id=$2 AND l.viewer_id=$1))',[me,target])).rows[0];
   if(!destination)throw Object.assign(Error('Découvre la position de cette tribu avant de l’observer'),{status:409});
   if((await client.query('SELECT 1 FROM origins_scout_missions WHERE player_id=$1 AND completed_at IS NULL',[me])).rowCount)throw Object.assign(Error('Une observation est déjà en cours'),{status:409});
   if((await client.query("SELECT 1 FROM origins_scout_missions WHERE player_id=$1 AND target_player_id=$2 AND completed_at>now()-interval '30 minutes'",[me,target])).rowCount)throw Object.assign(Error('Attends 30 minutes après le dernier rapport'),{status:409});
   const guide=(await client.query(`SELECT p.id,p.name FROM origins_people p WHERE p.player_id=$1 AND p.job='explorateur' AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL
   AND NOT EXISTS(SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM origins_expeditions e WHERE e.person_id=p.id AND e.completed_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM origins_scout_missions s WHERE s.person_id=p.id AND s.completed_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM origins_construction_sites c WHERE c.worker_id=p.id AND c.completed_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM origins_caravans c WHERE c.courier_id=p.id AND c.status<>'completed')
   AND NOT EXISTS(SELECT 1 FROM origins_equipment e WHERE e.smith_id=p.id AND e.ready_at IS NOT NULL)
   AND NOT EXISTS(SELECT 1 FROM origins_mining m WHERE m.worker_id=p.id AND m.completed_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM origins_smelting m WHERE m.worker_id=p.id AND m.completed_at IS NULL)
   ORDER BY p.id LIMIT 1 FOR UPDATE OF p`,[me])).rows[0];
   if(!guide)throw Object.assign(Error('Un explorateur adulte disponible est nécessaire'),{status:409});
   const leg=Math.max(30000,Math.min(120*60000,Math.ceil(Math.hypot(destination.x-own.x,destination.y-own.y)*7500)));
   await client.query('INSERT INTO origins_scout_missions(player_id,target_player_id,person_id,outward_ms,observe_ms,return_ms) VALUES($1,$2,$3,$4,120000,$4)',[me,target,guide.id,leg]);
   message='🔭 '+guide.name+' part observer '+known.name+' · retour dans environ '+Math.ceil((leg*2+120000)/60000)+' min. Rapport dans le courrier.';
  }else if(action==='leave'){message='Le contact avec '+known.name+' reste sans engagement.';
  }else if(action==='propose'){
   if(!known.mutual||d.reputation<40||d.treaty!=='none'||d.proposed_by!==null)throw Object.assign(Error('Alliance : découverte mutuelle, réputation 40 et aucune proposition en cours requises'),{status:409});
   await client.query('UPDATE origins_diplomacy SET proposed_by=$3 WHERE a=$1 AND b=$2',[a,b,me]);message='📜 Proposition d’alliance envoyée à '+known.name+'.';
  }else if(action==='accept'||action==='decline'){
   if(Number(d.proposed_by)!==target||d.treaty!=='none')throw Object.assign(Error('Aucune proposition à traiter'),{status:409});
   await client.query('UPDATE origins_diplomacy SET proposed_by=NULL,treaty=$3 WHERE a=$1 AND b=$2',[a,b,action==='accept'?'alliance':'none']);message=action==='accept'?'🤝 Alliance conclue avec '+known.name+'.':'Alliance refusée.';
  }else{
   if(d.treaty!=='alliance')throw Object.assign(Error('Aucune alliance active'),{status:409});
   await client.query("UPDATE origins_diplomacy SET treaty='none',proposed_by=NULL,reputation=GREATEST(-100,reputation-20) WHERE a=$1 AND b=$2",[a,b]);message='Alliance rompue avec '+known.name+'.';
  }
  await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',[me,'diplomacy',message,day]);
  if(!['observe','leave'].includes(action)){
   const actor=(await client.query('SELECT name FROM origins_players WHERE id=$1',[me])).rows[0];
   const letters={peace_propose:['Proposition de paix','te propose de mettre fin à la guerre.'],peace_accept:['Paix conclue','a accepté la paix.'],peace_decline:['Paix refusée','a refusé la paix.'],surrender:['Capitulation','a capitulé et versé des réparations.'],war:['Déclaration de guerre','a déclaré la guerre à ta tribu.'],greet:['Signe de paix','t’adresse un signe de paix.'],propose:['Proposition d’alliance','te propose une alliance. Ouvre la diplomatie pour répondre.'],accept:['Alliance conclue','a accepté ton alliance.'],decline:['Alliance refusée','a refusé ta proposition d’alliance.'],break:['Alliance rompue','a rompu votre alliance.']};
   const [title,body]=letters[action];
   await diplomaticLetter(client,target,title,actor.name+' '+body,actor.name);
  }
  await client.query('COMMIT');res.json({ok:true,message});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Action diplomatique impossible'});}finally{client.release()}
});
app.get('/api/village',auth,async(req,res)=>res.json(await syncVillage(req.player.id)));
app.post('/api/reproduction',auth,throttle('reproduction',30,60000),async(req,res)=>{
 const enabled=req.body?.enabled;
 if(typeof enabled!=='boolean')return res.status(400).json({error:'Réglage invalide'});
 const result=await pool.query('UPDATE origins_players SET reproduction_enabled=$2 WHERE id=$1 RETURNING reproduction_enabled',[req.player.id,enabled]);
 if(!result.rowCount)return res.status(404).json({error:'Village introuvable'});
 res.json({ok:true,reproductionEnabled:result.rows[0].reproduction_enabled});
});
app.post('/api/rename',auth,throttle('rename',30,60*1000),async(req,res)=>{
  const id=Number(req.body?.id),name=req.body?.name?.trim();
  if(!Number.isSafeInteger(id)||!nameOk(name))return res.status(400).json({error:'Nom invalide (2 à 24 caractères)'});
  const r=await pool.query('UPDATE origins_people SET name=$1,rename_allowed=FALSE WHERE id=$2 AND player_id=$3 AND rename_allowed=TRUE AND mother_id IS NOT NULL AND father_id IS NOT NULL RETURNING id,name',[name,id,req.player.id]);
  if(!r.rowCount)return res.status(403).json({error:'Ce prénom est définitif ou a déjà été choisi'});
  res.json({person:r.rows[0]});
});
app.post('/api/job',auth,throttle('job',60,60*1000),async(req,res)=>{
  const id=Number(req.body?.id),job=req.body?.job;
  if(!Number.isSafeInteger(id)||!allowedJobs(req.player.race).includes(job))return res.status(400).json({error:'Métier invalide ou réservé à un autre peuple'});
  await syncVillage(req.player.id);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const person=(await client.query('SELECT * FROM origins_people WHERE id=$1 AND player_id=$2 FOR UPDATE',[id,req.player.id])).rows[0];
    if(!person||person.age<16)throw Object.assign(Error('Habitant introuvable ou trop jeune'),{status:400});
    if(person.training_until_day&&person.training_until_day>worldDay())throw Object.assign(Error('Cet habitant est déjà en formation'),{status:409});
    if((await client.query('SELECT 1 FROM origins_equipment WHERE player_id=$1 AND smith_id=$2 AND ready_at IS NOT NULL',[req.player.id,id])).rowCount)throw Object.assign(Error('Ce forgeron travaille à l’atelier'),{status:409});
    if(['forgeron','fondeur'].includes(job)&&!(await client.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='work'",[req.player.id])).rowCount)throw Object.assign(Error('Construis un atelier avant de former un artisan'),{status:409});
    if((await client.query('SELECT 1 FROM origins_smelting WHERE player_id=$1 AND worker_id=$2 AND completed_at IS NULL',[req.player.id,id])).rowCount)throw Object.assign(Error('Ce fondeur travaille à l’atelier'),{status:409});
    if((await client.query('SELECT 1 FROM origins_mining WHERE worker_id=$1 AND completed_at IS NULL',[id])).rowCount)throw Object.assign(Error('Mineur en mission'),{status:409});
    if((await client.query('SELECT 1 FROM origins_army_groups WHERE player_id=$1 AND commander_id=$2',[req.player.id,id])).rowCount)throw Object.assign(Error('Retire cet habitant de son commandement avant de changer son métier'),{status:409});
    if(person.job===job)throw Object.assign(Error('Cet habitant exerce déjà ce métier'),{status:409});
    if((await client.query('SELECT 1 FROM origins_work_orders WHERE person_id=$1 AND player_id=$2 AND completed_at IS NULL',[id,req.player.id])).rowCount)
      throw Object.assign(Error('Cet habitant est en mission de travail : attends son retour avant de changer de métier'),{status:409});
    if((await client.query('SELECT 1 FROM origins_construction_sites WHERE worker_id=$1 AND player_id=$2 AND completed_at IS NULL',[id,req.player.id])).rowCount)
      throw Object.assign(Error('Cet habitant construit un bâtiment : attends la fin du chantier avant de changer son métier'),{status:409});
    if((await client.query('SELECT 1 FROM origins_expeditions WHERE person_id=$1 AND player_id=$2 AND completed_at IS NULL',[id,req.player.id])).rowCount)
      throw Object.assign(Error('Cet habitant est en exploration : attends son retour avant de changer de métier'),{status:409});
    if((await client.query('SELECT 1 FROM origins_scout_missions WHERE person_id=$1 AND player_id=$2 AND completed_at IS NULL',[id,req.player.id])).rowCount)
      throw Object.assign(Error('Cet habitant est en mission d’éclaireur : attends son retour'),{status:409});
    if((await client.query("SELECT 1 FROM origins_caravans WHERE courier_id=$1 AND sender_id=$2 AND status<>'completed'",[id,req.player.id])).rowCount)
      throw Object.assign(Error('Cet habitant transporte des marchandises : attends son retour'),{status:409});
    if(job==='colonisateur' && worldDay()-Number(person.city_joined_day??person.born_day)<COLONIZER_RESIDENCY_DAYS)throw Object.assign(Error('Le colonisateur doit vivre dans sa ville depuis au moins 30 jours de jeu'),{status:409});
    if(TOAD_JOBS[job]&&!(await client.query('SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind=$2 LIMIT 1',[req.player.id,TOAD_JOBS[job]])).rowCount)throw Object.assign(Error('Construis '+TOAD_BUILDINGS[TOAD_JOBS[job]]+' avant cette formation'),{status:409});
    const baseJob=baseRacialJob(req.player.race,job);
    const hasFishpond=req.player.race==='toad'&&baseJob==='pêcheur'&&Boolean((await client.query(
      "SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='fishpond' LIMIT 1",[req.player.id])).rowCount);
    if(!hasFishpond)await requireDiscoveredTech(client,req.player.id,baseJob,JOB_RESEARCH);
     if(job==='porteur d’eau' && !(await client.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='reservoir' LIMIT 1",[req.player.id])).rowCount)throw Object.assign(Error('Construis un réservoir d’eau avant de former un porteur d’eau'),{status:409});
    if(job==='éleveur' && !(await client.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='pen' LIMIT 1",[req.player.id])).rowCount)throw Object.assign(Error('Construis un enclos avant de former un éleveur'),{status:409});
    if(baseJob==='pêcheur'&&!hasFishpond&&!(await client.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='port' LIMIT 1",[req.player.id])).rowCount)throw Object.assign(Error('Construis un port primitif avant de former un pêcheur'),{status:409});
    const learned=job!=='sans métier'&&(await client.query('SELECT 1 FROM origins_profession_xp WHERE person_id=$1 AND job=$2',[id,job])).rowCount>0;
    if(job==='colonisateur'&&!learned){
      await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
      const chief=(await client.query("SELECT COALESCE(MAX(level),0) AS level FROM origins_buildings WHERE player_id=$1 AND kind='chief'",[req.player.id])).rows[0];
      if(Number(chief.level)<3)throw Object.assign(Error('Centre de civilisation niveau 3 requis'),{status:409});
      const material=RACIAL_MATERIALS[req.player.race];const spent=await client.query('UPDATE origins_rare_inventory SET quantity=quantity-6 WHERE player_id=$1 AND kind=$2 AND quantity>=6',[req.player.id,material]);
      if(!spent.rowCount)throw Object.assign(Error('Formation : 6 unités de ta ressource raciale requises'),{status:409});
    }
    const trainingDays=trainingDuration(req.player.race,job==='colonisateur'?COLONIZER_TRAINING_DAYS:TRAINING_DAYS);
    const until=job==='sans métier'||learned?null:worldDay()+trainingDays;
    const r=(await client.query('UPDATE origins_people SET job=$1,training_job=$2,training_until_day=$3 WHERE id=$4 RETURNING id,name,job,training_job,training_until_day',[until?'sans métier':job,until?job:null,until,id])).rows[0];
    await client.query('COMMIT');res.json({person:r,training_days:until?trainingDays:0});
  }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Erreur affectation'})}finally{client.release()}
});
// V54 : les naissances se produisent automatiquement. L'ancien endpoint est fermé.
app.post('/api/birth',auth,(req,res)=>res.status(410).json({error:'Naissances automatiques uniquement : couples non apparentés, nourriture et logement.'}));
// Seuils choisis par le joueur, validés contre les capacités serveur réelles.
// Un objectif de 0 désactive seulement cette ressource ; null rétablit les valeurs historiques.
app.post('/api/initiatives/targets',auth,throttle('initiative-targets',25,60*1000),async(req,res)=>{
 const requested=req.body?.targets;
 if(requested!==null&&(!requested||typeof requested!=='object'||Array.isArray(requested)))
  return res.status(400).json({error:'Objectifs de stock invalides'});
 try{
  const snapshot=await syncVillage(req.player.id);
  const caps=snapshot?.initiatives?.capacities||{};
  const targets=requested===null?null:normalizeStockTargets(requested,caps);
  if(requested!==null&&!targets)
   return res.status(400).json({error:'Indique un entier positif pour chaque ressource, sans dépasser sa capacité maximale actuelle'});
  const saved=await pool.query(`UPDATE origins_players SET auto_stock_targets=$2::jsonb
    WHERE id=$1 RETURNING auto_stock_targets`,
    [req.player.id,targets===null?null:JSON.stringify(targets)]);
  if(!saved.rowCount)return res.status(404).json({error:'Tribu introuvable'});
  return res.json({targets:effectiveStockTargets(caps,saved.rows[0].auto_stock_targets),
    configuredTargets:saved.rows[0].auto_stock_targets,capacities:caps});
 }catch(e){console.error('Objectifs de réserves',e);
  return res.status(500).json({error:'Impossible d’enregistrer les objectifs'});
 }
});

// Attribution manuelle prioritaire et option de retour au placement automatique.
// L'activation est sous contrôle du joueur ; désactiver ne supprime pas les missions déjà parties.
app.post('/api/initiatives/settings',auth,throttle('initiatives-settings',20,60*1000),async(req,res)=>{
 if(typeof req.body?.enabled!=='boolean')return res.status(400).json({error:'Réglage invalide'});
 try{
  const result=await pool.query(`UPDATE origins_players SET auto_initiatives_enabled=$2
    WHERE id=$1 RETURNING auto_initiatives_enabled`,[req.player.id,req.body.enabled]);
  if(!result.rowCount)return res.status(404).json({error:'Tribu introuvable'});
  return res.json({enabled:Boolean(result.rows[0].auto_initiatives_enabled)});
 }catch(e){console.error('Paramétrage des initiatives',e);
  return res.status(500).json({error:'Impossible d’enregistrer ce réglage'});
 }
});
app.post('/api/child/activity',auth,throttle('child-activity',30,60000),async(req,res)=>{
 const id=Number(req.body?.id),activity=req.body?.activity;
 if(!Number.isSafeInteger(id)||id<1||!Object.hasOwn(CHILD_ACTIVITIES,activity))return res.status(400).json({error:'Activité invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{await client.query('BEGIN');
 await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
 const child=(await client.query('SELECT id,age,home_building_id FROM origins_people WHERE id=$1 AND player_id=$2 FOR UPDATE',[id,req.player.id])).rows[0];
 if(!child||Number(child.age)>=16||Number(child.age)<CHILD_ACTIVITIES[activity])throw Object.assign(Error('Activité indisponible à cet âge'),{status:409});
 const required={garden:'farm',animals:'pen',study:'chief'}[activity];
 if(required&&!(await client.query('SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind=$2 LIMIT 1',[req.player.id,required])).rowCount)throw Object.assign(Error('Bâtiment nécessaire absent'),{status:409});
 if(activity==='animals'&&!(await client.query('SELECT 1 FROM origins_animals WHERE player_id=$1 LIMIT 1',[req.player.id])).rowCount)throw Object.assign(Error('Aucun animal à soigner'),{status:409});
 if(activity==='home'&&!child.home_building_id)throw Object.assign(Error('Logement nécessaire'),{status:409});
 await client.query('UPDATE origins_people SET child_activity=$2 WHERE id=$1',[id,activity]);
 await client.query('COMMIT');res.json({ok:true,activity});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Activité impossible'})}finally{client.release()}
});
app.post('/api/apprentice',auth,throttle('apprentice',30,60000),async(req,res)=>{
 const id=Number(req.body?.id),mentorId=Number(req.body?.mentorId);
 if(!Number.isSafeInteger(id)||!Number.isSafeInteger(mentorId)||id<1||mentorId<1)return res.status(400).json({error:'Apprentissage invalide'});
 const client=await pool.connect();
 try{await client.query('BEGIN');
 await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
 const child=(await client.query('SELECT id FROM origins_people WHERE id=$1 AND player_id=$2 AND age BETWEEN 12 AND 15 FOR UPDATE',[id,req.player.id])).rows[0];
 const mentor=(await client.query("SELECT id,job FROM origins_people WHERE id=$1 AND player_id=$2 AND age>=16 AND health>20 AND training_until_day IS NULL AND secondary_city_id IS NULL",[mentorId,req.player.id])).rows[0];
 if(!child||!mentor||!apprenticeJobs(req.player.race).includes(mentor.job))throw Object.assign(Error('Enfant ou mentor indisponible'),{status:409});
 await client.query('UPDATE origins_people SET mentor_id=$2,apprentice_job=$3 WHERE id=$1',[id,mentor.id,mentor.job]);
 await client.query('COMMIT');res.json({ok:true});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Apprentissage impossible'})}finally{client.release()}
});
app.post('/api/housing',auth,throttle('housing',60,60*1000),async(req,res)=>{
 const id=Number(req.body?.id);
 const auto=req.body?.home==='auto';
 const home=auto||req.body?.home===null?null:Number(req.body?.home);
 if(!Number.isSafeInteger(id)||id<1||(!auto&&home!==null&&(!Number.isSafeInteger(home)||home<1)))
  return res.status(400).json({error:'Logement invalide'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
  if(!player.rowCount)throw Object.assign(Error('Tribu introuvable'),{status:404});
  const citizen=await client.query('SELECT id,age FROM origins_people WHERE id=$1 AND player_id=$2 FOR UPDATE',[id,req.player.id]);
  if(!citizen.rowCount)throw Object.assign(Error('Habitant introuvable'),{status:404});
  if(home!==null){
   const hut=(await client.query("SELECT id,level FROM origins_buildings WHERE id=$1 AND player_id=$2 AND kind='hut'",
     [home,req.player.id])).rows[0];
   if(!hut)throw Object.assign(Error('Cette hutte ne t’appartient pas'),{status:404});
   const occupied=Number((await client.query(`SELECT COALESCE(SUM(CASE WHEN age<8 THEN .5 ELSE 1 END),0) AS n FROM origins_people
     WHERE player_id=$1 AND home_building_id=$2 AND id<>$3`,[req.player.id,home,id])).rows[0].n);
   const capacity=Number(hut.level)+2;
   if(occupied+(Number(citizen.rows[0].age)<8?.5:1)>capacity)throw Object.assign(Error('Hutte complète ('+capacity+' habitants maximum)'),{status:409});
  }
  await client.query(`UPDATE origins_people SET home_building_id=$3,housing_auto_opt_out=$4
    WHERE id=$1 AND player_id=$2`,[id,req.player.id,home,!auto&&home===null]);
  if(auto)await autoHouseCitizens(client,req.player.id);
  const updated=(await client.query('SELECT id,name,home_building_id,housing_auto_opt_out FROM origins_people WHERE id=$1 AND player_id=$2',[id,req.player.id])).rows[0];
  await client.query('COMMIT');
  res.json({person:updated});
 }catch(e){
  await client.query('ROLLBACK');
  if(e.status)return res.status(e.status).json({error:e.message});
  console.error('Échec attribution logement',e);
  res.status(500).json({error:'Impossible de modifier le logement'});
 }finally{client.release()}
});

// V58.24 : montures réservées aux chevaux adultes en bonne santé, jamais à deux missions simultanées.
async function reserveHorse(client,playerId,horseId){
 if(horseId===null||horseId===undefined||horseId==='')return null;
 const n=Number(horseId);
 if(!Number.isSafeInteger(n)||n<=0)throw Object.assign(Error('Cheval invalide'),{status:400});
 const animal=(await client.query(
  "SELECT id,species,created_day,hunger,thirst,health,pen_building_id,training_progress FROM origins_animals WHERE player_id=$1 AND id=$2 FOR UPDATE",
  [playerId,n])).rows[0];
 if(!animal||animal.species!=='cheval')throw Object.assign(Error('Ce cheval n’appartient pas à ta tribu'),{status:404});
 if(Number(animal.training_progress)<100)throw Object.assign(Error('Ce cheval doit terminer son dressage avant de servir de monture'),{status:409});
 if(worldDay()-Number(animal.created_day)<HORSE_ADULT_DAYS)
  throw Object.assign(Error('Ce cheval est trop jeune pour le transport (maturité : '+HORSE_ADULT_DAYS+' jours de jeu)'),{status:409});
 if(Number(animal.health)<60||Number(animal.hunger)<50||Number(animal.thirst)<50)
  throw Object.assign(Error('Ce cheval doit être nourri, abreuvé et en bonne santé (faim/soif ≥ 50 %, santé ≥ 60 %)'),{status:409});
 if((await client.query('SELECT 1 FROM origins_expeditions WHERE player_id=$1 AND horse_id=$2 AND completed_at IS NULL LIMIT 1',[playerId,n])).rowCount||
    (await client.query("SELECT 1 FROM origins_caravans WHERE sender_id=$1 AND horse_id=$2 AND status<>'completed' LIMIT 1",[playerId,n])).rowCount)
   throw Object.assign(Error('Ce cheval est déjà parti en expédition ou en convoi'),{status:409});
 return animal;
}

// Resolve an expedition encounter once. All rewards and enclosure checks are transactional.
app.post('/api/encounter/decide',auth,throttle('encounter',20,60*1000),async(req,res)=>{
  const eid=Number(req.body?.id),decision=req.body?.decision;
  if(!Number.isSafeInteger(eid)||!['garder','abattre'].includes(decision))return res.status(400).json({error:'Choix invalide'});
  await syncVillage(req.player.id);
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const meatBefore=Number((await client.query('SELECT food FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0]?.food||0);
    let meatStored=0;
    const event=(await client.query('SELECT * FROM origins_animal_encounters WHERE id=$1 AND player_id=$2 AND resolved_at IS NULL FOR UPDATE',[eid,req.player.id])).rows[0];
    if(!event)throw Object.assign(Error('Rencontre déjà traitée ou introuvable'),{status:409});
    if(decision==='garder'){
      let tamingBreeder=null;
      if(event.species==='cheval'){
       // Apprivoisement impossible avant le niveau 3 du métier éleveur.
       const caretakers=(await client.query(`SELECT p.id,p.name,COALESCE(xp.xp,0) AS xp
        FROM origins_people p LEFT JOIN origins_profession_xp xp
          ON xp.person_id=p.id AND xp.job='éleveur'
        WHERE p.player_id=$1 AND p.job='éleveur' AND p.age>=16 AND p.health>20
          AND p.training_until_day IS NULL
          AND NOT EXISTS(SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_equipment eq WHERE eq.smith_id=p.id AND eq.ready_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_smelting sm WHERE sm.worker_id=p.id AND sm.completed_at IS NULL)
 AND NOT EXISTS (SELECT 1 FROM origins_mining mn WHERE mn.worker_id=p.id AND mn.completed_at IS NULL)
          AND NOT EXISTS(SELECT 1 FROM origins_construction_sites c WHERE c.worker_id=p.id AND c.completed_at IS NULL)
          AND NOT EXISTS(SELECT 1 FROM origins_expeditions e WHERE e.person_id=p.id AND e.completed_at IS NULL)
          AND NOT EXISTS(SELECT 1 FROM origins_caravans cv WHERE cv.courier_id=p.id AND cv.status<>'completed')
        ORDER BY COALESCE(xp.xp,0) DESC,p.id FOR UPDATE OF p`,[req.player.id])).rows;
       tamingBreeder=caretakers.find(p=>professionLevel(p.xp)>=HORSE_TAME_LEVEL);
       if(!tamingBreeder)throw Object.assign(Error('🐎 Apprivoisement réservé aux éleveurs actifs de niveau '+HORSE_TAME_LEVEL+' ou plus'),{status:409});
       const food=(await client.query('SELECT food,water FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
       if(Number(food.food)<HORSE_TAME_FOOD||Number(food.water)<HORSE_TAME_WATER)
        throw Object.assign(Error('Apprivoiser un cheval demande '+HORSE_TAME_FOOD+' nourritures et '+HORSE_TAME_WATER+' eaux'),{status:409});
      }
      const enclosureId=await availablePen(client,req.player.id,req.body?.penId);
      if(tamingBreeder){
       await client.query('UPDATE origins_players SET food=food-$2,water=water-$3 WHERE id=$1',
        [req.player.id,HORSE_TAME_FOOD,HORSE_TAME_WATER]);
      }
      await client.query("INSERT INTO origins_animals(player_id,species,sex,created_day,source,pen_building_id) VALUES($1,$2,$3,$4,$5,$6)",
        [req.player.id,event.species,event.sex,tamingBreeder?worldDay()-HORSE_ADULT_DAYS:worldDay(),tamingBreeder?'apprivoisement':'expédition',enclosureId]);
      if(tamingBreeder)
       await grantProfessionXp(client,req.player.id,tamingBreeder.id,'éleveur',45,tamingBreeder.name);
       else await rewardBreeder(client,req.player.id,25);
    }else{
      const stored=(await client.query(`UPDATE origins_players SET food=food+LEAST(
 GREATEST(0,$3-food),$2)
 WHERE id=$1 RETURNING food`,[req.player.id,MEAT[event.species],(await playerStorageCaps(client,req.player.id)).food])).rows[0];
      meatStored=Math.max(0,Number(stored?.food||0)-meatBefore);
    }
    await client.query('UPDATE origins_animal_encounters SET resolved_at=now(),decision=$2 WHERE id=$1',[eid,decision]);
    await client.query('COMMIT');res.json({decision,species:event.species,food:decision==='abattre'?meatStored:0});
  }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de traiter la rencontre'})}finally{client.release()}
});
// Choix de l'accueil d'un inconnu, résolu atomiquement.
app.post('/api/stranger/decide',auth,throttle('stranger',20,60*1000),async(req,res)=>{
 const eid=Number(req.body?.id),decision=req.body?.decision;
 if(!Number.isSafeInteger(eid)||eid<1||!['accueillir','refuser'].includes(decision))
  return res.status(400).json({error:'Choix de rencontre invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
  const encounter=(await client.query('SELECT * FROM origins_stranger_encounters WHERE id=$1 AND player_id=$2 AND resolved_at IS NULL FOR UPDATE',[eid,req.player.id])).rows[0];
  if(!encounter)throw Object.assign(Error('Rencontre déjà résolue ou introuvable'),{status:409});
  if(decision==='accueillir'){
   const count=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_people WHERE player_id=$1',[req.player.id])).rows[0].n);
   const maxPopulation=await villagePopulationCap(client,req.player.id);
   if(count>=maxPopulation)throw Object.assign(Error('Maximum de '+maxPopulation+' habitants : améliore le centre de civilisation'),{status:409});
   const hut=(await client.query(`SELECT b.id,COALESCE(SUM(CASE WHEN p.id IS NULL THEN 0 WHEN p.age<8 THEN .5 ELSE 1 END),0) AS occupied FROM origins_buildings b
     LEFT JOIN origins_people p ON p.home_building_id=b.id AND p.player_id=$1
     WHERE b.player_id=$1 AND b.kind='hut' GROUP BY b.id HAVING COALESCE(SUM(CASE WHEN p.id IS NULL THEN 0 WHEN p.age<8 THEN .5 ELSE 1 END),0)+1<=3+GREATEST(0,MAX(b.level)-1) ORDER BY b.id LIMIT 1`,[req.player.id])).rows[0];
   await client.query(`INSERT INTO origins_people
     (player_id,name,age,sex,job,mother_id,father_id,born_day,aged_at_day,rename_allowed,home_building_id)
     VALUES($1,$2,$3,$4,$5,NULL,NULL,$6,$6,FALSE,$7)`,
     [req.player.id,encounter.name,encounter.age,encounter.sex,racialJob(req.player.race,encounter.job),worldDay(),hut?.id||null]);
  }
  await client.query('UPDATE origins_stranger_encounters SET resolved_at=now(),decision=$2 WHERE id=$1',[eid,decision]);
  await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',[
   req.player.id,decision==='accueillir'?'arrival':'refusal',decision==='accueillir'
    ?'🏡 '+encounter.name+' rejoint la tribu et apporte une nouvelle lignée familiale indépendante.'
    :'🚶 '+encounter.name+' reprend sa route.',worldDay()]);
  await client.query('COMMIT');res.json({ok:true,decision,name:encounter.name});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de résoudre la rencontre'})}
 finally{client.release()}
});
// V58.17 : renommer un animal sans toucher aux autres troupeaux.
app.post('/api/animals/rename',auth,throttle('animal-rename',40,60*1000),async(req,res)=>{
 const id=Number(req.body?.id),name=String(req.body?.name||'').trim();
 if(!Number.isSafeInteger(id)||id<1||name.length<2||name.length>32||
    !/^[\p{L}\p{N} '-]+$/u.test(name))
    return res.status(400).json({error:'Nom invalide : 2 à 32 caractères (lettres, chiffres, espaces)'});
 await syncVillage(req.player.id);
 const r=await pool.query(`UPDATE origins_animal_registry SET name=$1
 WHERE animal_id=$2 AND player_id=$3 AND death_day IS NULL AND
 EXISTS(SELECT 1 FROM origins_animals a WHERE a.id=$2 AND a.player_id=$3)
 RETURNING animal_id,name`,[name,id,req.player.id]);
 if(!r.rowCount)return res.status(404).json({error:'Animal introuvable'});
 res.json({ok:true,animal:r.rows[0]});
});
// Récolter le lait en tant que nourriture dans la limite de la réserve.
app.post('/api/animals/milk/convert',auth,throttle('animal-milk',30,60*1000),async(req,res)=>{
 const amount=Math.trunc(Number(req.body?.amount)||0);
 if(!Number.isSafeInteger(amount)||amount<1||amount>140)
  return res.status(400).json({error:'Quantité de lait invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT milk,food FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  const caps=await playerStorageCaps(client,req.player.id);
  const converted=Math.min(amount,Number(player.milk),Math.max(0,caps.food-Number(player.food)));
  if(converted<=0)throw Object.assign(Error('Pas de lait disponible ou réserves de nourriture pleines'),{status:409});
  await client.query('UPDATE origins_players SET milk=milk-$2,food=food+$2 WHERE id=$1',[req.player.id,converted]);
  await client.query('COMMIT');
  res.json({ok:true,converted});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de récupérer le lait'})}
 finally{client.release()}
});
// V58.6 : déplacer un animal vers un enclos précis, capacité 8 contrôlée dans une transaction.
app.post('/api/animals/assign-pen',auth,throttle('animal-pen',40,60*1000),async(req,res)=>{
 const id=Number(req.body?.id),penId=Number(req.body?.penId);
 if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(penId)||penId<1)
  return res.status(400).json({error:'Animal ou enclos invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
  const animal=(await client.query('SELECT id,pen_building_id FROM origins_animals WHERE id=$1 AND player_id=$2 FOR UPDATE',[id,req.player.id])).rows[0];
  if(!animal)throw Object.assign(Error('Animal introuvable dans ta tribu'),{status:404});
  if(Number(animal.pen_building_id)===penId){
   await client.query('COMMIT');return res.json({ok:true,id,penId,unchanged:true});
  }
  const enclosure=await availablePen(client,req.player.id,penId);
  await client.query('UPDATE origins_animals SET pen_building_id=$1 WHERE id=$2 AND player_id=$3',[enclosure,id,req.player.id]);
  await client.query('COMMIT');res.json({ok:true,id,penId:enclosure});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de changer l’enclos'})}
 finally{client.release()}
});
// Horse training: one completed session per horse per game day.
app.post('/api/animals/train-horse',auth,throttle('horse-training',25,60*1000),async(req,res)=>{
 const id=Number(req.body?.id);
 if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Cheval invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owner=(await client.query('SELECT food,water FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  const horse=(await client.query("SELECT * FROM origins_animals WHERE player_id=$1 AND id=$2 AND species='cheval' FOR UPDATE",[req.player.id,id])).rows[0];
  const fail=message=>{throw Object.assign(Error(message),{status:409})};
  if(!horse)fail('Cheval introuvable');
  if(Number(horse.training_progress)>=100)fail('Ce cheval est déjà dressé');
  if(worldDay()-Number(horse.created_day)<HORSE_ADULT_DAYS)fail('Ce cheval doit être adulte');
  if(horse.last_training_day!==null&&Number(horse.last_training_day)>=worldDay())fail('Ce cheval a déjà été entraîné aujourd’hui');
  if(!horse.pen_building_id||Number(horse.health)<60||Number(horse.hunger)<50||Number(horse.thirst)<50)fail('Le cheval doit être en enclos, nourri, abreuvé et en bonne santé');
  if(Number(owner.food)<3||Number(owner.water)<2)fail('Il faut 3 nourritures et 2 eaux');
  if((await client.query("SELECT 1 FROM origins_expeditions WHERE horse_id=$1 AND completed_at IS NULL UNION ALL SELECT 1 FROM origins_caravans WHERE horse_id=$1 AND status<>'completed'",[id])).rowCount)fail('Ce cheval est en mission');
  if(!await rewardBreeder(client,req.player.id,20))fail('Un éleveur disponible est nécessaire');
  const progress=Math.min(100,Number(horse.training_progress)+10);
  await client.query('UPDATE origins_players SET food=food-3,water=water-2 WHERE id=$1',[req.player.id]);
  await client.query('UPDATE origins_animals SET training_progress=$1,last_training_day=$2 WHERE id=$3',[progress,worldDay(),id]);
  if(progress===100)await client.query("INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,'animal_training',$2,$3)",[req.player.id,'🐎 Un cheval a terminé son dressage et peut servir de monture !',worldDay()]);
  await client.query('COMMIT');res.json({ok:true,progress,xp:20});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Dressage impossible'})}finally{client.release()}
});
// V33: soins manuels : commande cote serveur, depense reelle et atomique.
app.post('/api/animals/care',auth,throttle('animal-care',25,60*1000),async(req,res)=>{
  const id=Number(req.body?.id);
  if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:'Animal invalide'});
  await syncVillage(req.player.id);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const owner=(await client.query('SELECT food,water FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
    const a=(await client.query('SELECT id,hunger,thirst,health FROM origins_animals WHERE id=$1 AND player_id=$2 FOR UPDATE',[id,req.player.id])).rows[0];
    if(!a)throw Object.assign(Error('Animal introuvable'),{status:404});
    if(Number(owner.food)<3)throw Object.assign(Error('Il faut 3 nourritures pour soigner cet animal'),{status:409});
    if(Number(owner.water)<2)throw Object.assign(Error('Il faut 2 eaux pour soigner cet animal'),{status:409});
    await client.query('UPDATE origins_players SET food=food-3,water=water-2 WHERE id=$1',[req.player.id]);
    await client.query('UPDATE origins_animals SET hunger=LEAST(100,hunger+25),thirst=LEAST(100,thirst+25),health=LEAST(100,health+12) WHERE id=$1',[id]);
    const xp=(Number(a.hunger)<100||Number(a.thirst)<100||Number(a.health)<100)?await rewardBreeder(client,req.player.id,5):0;
    await client.query('COMMIT');res.json({ok:true,xp,cost:{food:3,water:2}});
  }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Soin impossible'});}finally{client.release()}
});
// V58.16 : abattage honnête, quantité réellement conservée dans les réserves.
app.post('/api/animals/slaughter',auth,throttle('slaughter',30,60*1000),async(req,res)=>{
  const id=Number(req.body?.id);
  if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:'Animal invalide'});
  await syncVillage(req.player.id);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const owner=(await client.query('SELECT food FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
    const animal=(await client.query(
      'SELECT id,species,sex FROM origins_animals WHERE id=$1 AND player_id=$2 FOR UPDATE',
      [id,req.player.id])).rows[0];
    if(!animal)throw Object.assign(Error('Animal introuvable'),{status:404});
    if(animal.species==='cheval'&&((await client.query(
      'SELECT 1 FROM origins_expeditions WHERE player_id=$1 AND horse_id=$2 AND completed_at IS NULL LIMIT 1',[req.player.id,id])).rowCount||
      (await client.query("SELECT 1 FROM origins_caravans WHERE sender_id=$1 AND horse_id=$2 AND status<>'completed' LIMIT 1",
      [req.player.id,id])).rowCount))
      throw Object.assign(Error('Ce cheval est en mission. Attends son retour avant toute décision.'),{status:409});
    const maxFood=(await playerStorageCaps(client,req.player.id)).food;
    const potential=Math.round(Number(MEAT[animal.species]||0)*racialFactor(req.player.race,'meat'));
    const gained=Math.min(potential,Math.max(0,maxFood-Number(owner.food)));
    if(gained<=0)throw Object.assign(Error('Réserves de nourriture pleines. Libère de la place avant l’abattage.'),{status:409});
    await client.query('UPDATE origins_animal_registry SET death_day=$3,death_reason=$4 WHERE animal_id=$1 AND player_id=$2',
      [id,req.player.id,worldDay(),'abattage']);
    await client.query('DELETE FROM origins_animal_pregnancies WHERE mother_id=$1 AND player_id=$2',[id,req.player.id]);
    await client.query('DELETE FROM origins_animals WHERE id=$1 AND player_id=$2',[id,req.player.id]);
    await client.query('UPDATE origins_players SET food=food+$2 WHERE id=$1',[req.player.id,gained]);
    await rewardBreeder(client,req.player.id,15);
   await client.query('COMMIT');
    res.json({animal,food:gained,potentialFood:potential,limitedByStorage:gained<potential});
  }catch(e){
    await client.query('ROLLBACK');
    res.status(e.status||500).json({error:e.status?e.message:'Erreur élevage'});
  }finally{client.release()}
});
// V58.9 : renommer un enclos de sa propre tribu (aucun autre joueur affecté).
app.post('/api/enclosures/rename',auth,throttle('pen-rename',24,60*1000),async(req,res)=>{
 const id=Number(req.body?.id),name=String(req.body?.name||'').trim();
 if(!Number.isSafeInteger(id)||id<1||name.length<2||name.length>32||
    !/^[\p{L}\p{N} '-]+$/u.test(name))
  return res.status(400).json({error:'Nom d’enclos invalide (2 à 32 lettres, chiffres et espaces)'});
 const found=await pool.query(`UPDATE origins_buildings SET custom_name=$1
   WHERE id=$2 AND player_id=$3 AND kind='pen'
   RETURNING id,custom_name`,[name,id,req.player.id]);
 if(!found.rowCount)return res.status(404).json({error:'Enclos introuvable'});
 res.json({ok:true,enclosure:found.rows[0]});
});
// V58.10 : nom personnalisé des champs, indépendant de la culture plantée.
app.post('/api/farms/rename',auth,throttle('farm-rename',24,60*1000),async(req,res)=>{
 const id=Number(req.body?.id);
 const name=typeof req.body?.name==='string'?req.body.name.trim():'';
 if(!Number.isSafeInteger(id)||id<1||name.length<2||name.length>32||
    !/^[\p{L}\p{N} '-]+$/u.test(name))
  return res.status(400).json({error:'Nom du champ invalide (2 à 32 lettres, chiffres et espaces)'});
 const found=await pool.query(`UPDATE origins_buildings SET custom_name=$1
   WHERE id=$2 AND player_id=$3 AND kind='farm'
   RETURNING id,custom_name`,[name,id,req.player.id]);
 if(!found.rowCount)return res.status(404).json({error:'Champ introuvable'});
 res.json({ok:true,farm:found.rows[0]});
});
async function lockedFarm(client,playerId,buildingId,slot){
 const farm=(await client.query(`SELECT f.* FROM origins_farm_plots f
   JOIN origins_buildings b ON b.id=f.building_id
   WHERE f.building_id=$1 AND f.player_id=$2 AND b.player_id=$2 AND b.kind='farm'
   AND f.slot=$3 AND f.slot<=LEAST(GREATEST(1,b.level),
     CASE WHEN (SELECT race FROM origins_players WHERE id=$2)='fairy' THEN 5 ELSE 1 END)
   FOR UPDATE OF f`,[buildingId,playerId,slot])).rows[0];
 if(!farm)throw Object.assign(Error('Champ introuvable ou non terminé'),{status:404});
 return farm;
}
app.post('/api/farms/plant',auth,throttle('farm-plant',30,60*1000),async(req,res)=>{
 const buildingId=Number(req.body?.buildingId),slot=req.body?.slot??1,crop=String(req.body?.crop||'');
 if(!Number.isSafeInteger(buildingId)||buildingId<1||!validFarmSlot(slot)||!Object.hasOwn(CROPS,crop))
  return res.status(400).json({error:'Choisis un champ et une culture valide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT id,food,race FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  const plot=await lockedFarm(client,player.id,buildingId,slot);
  if(plot.crop)throw Object.assign(Error('Ce champ possède déjà une culture. Récolte ou arrache-la avant de replanter.'),{status:409});
  if(!Object.hasOwn(player.race==='fairy'?FAIRY_CROPS:player.race==='myconid'?MYCONID_CROPS:BASIC_CROPS,crop))
   throw Object.assign(Error('Cette culture est réservée à un autre peuple'),{status:403});
  const seedCost=CROPS[crop].seedCost;
  if(Number(player.food)<seedCost)throw Object.assign(Error('Réserves de nourriture insuffisantes pour les semences'),{status:409});
  await client.query('UPDATE origins_players SET food=food-$2 WHERE id=$1',[player.id,seedCost]);
  await client.query(`UPDATE origins_farm_plots
    SET crop=$2,planted_day=$3,progress=0,last_tick_day=$3,watered_day=NULL
    WHERE building_id=$1 AND slot=$4`,[buildingId,crop,worldDay(),slot]);
  await client.query('COMMIT');
  res.json({ok:true,crop,seedCost,day:worldDay(),message:'Culture semée, arrose si le temps est sec.'});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de planter'})}
 finally{client.release()}
});
app.post('/api/farms/water',auth,throttle('farm-water',30,60*1000),async(req,res)=>{
 const buildingId=Number(req.body?.buildingId),slot=req.body?.slot??1;
 if(!Number.isSafeInteger(buildingId)||buildingId<1||!validFarmSlot(slot))return res.status(400).json({error:'Champ invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
  const plot=await lockedFarm(client,req.player.id,buildingId,slot);
  if(!plot.crop||!CROPS[plot.crop])throw Object.assign(Error('Plante une culture avant de l’arroser'),{status:409});
  if(Number(plot.progress)>=CROPS[plot.crop].days)throw Object.assign(Error('Culture mûre : récolte-la'),{status:409});
  if(Number(plot.watered_day)===worldDay())throw Object.assign(Error('Champ déjà arrosé aujourd’hui'),{status:409});
  if(['Pluie','Orage'].includes(weather().kind))
   throw Object.assign(Error('La pluie arrose déjà ce champ aujourd’hui'),{status:409});
  await client.query('UPDATE origins_farm_plots SET watered_day=$2 WHERE building_id=$1 AND slot=$3',[buildingId,worldDay(),slot]);
  await client.query('COMMIT');res.json({ok:true,wateredDay:worldDay()});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Arrosage impossible'})}
 finally{client.release()}
});
app.post('/api/farms/harvest',auth,throttle('farm-harvest',30,60*1000),async(req,res)=>{
 const buildingId=Number(req.body?.buildingId),slot=req.body?.slot??1;
 if(!Number.isSafeInteger(buildingId)||buildingId<1||!validFarmSlot(slot))return res.status(400).json({error:'Champ invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT id,food,race FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  const plot=await lockedFarm(client,player.id,buildingId,slot);
  const crop=CROPS[plot.crop];
  if(!crop||Number(plot.progress)<crop.days)throw Object.assign(Error('La culture n’est pas encore mûre'),{status:409});
  const storage=(await client.query(`SELECT COUNT(*)::int AS n,
    COALESCE(SUM(GREATEST(0,level-1)),0)::int AS upgrades
    FROM origins_buildings WHERE player_id=$1 AND kind='store'`,
    [player.id])).rows[0];
  const completed=await activeWorkshopTechs(client,player.id);
  const farmBonuses=bonusForBuildings({store:Number(storage.n)},completed,{store:Number(storage.upgrades)});
  const harvestAmount=Math.max(1,Math.round((crop.yield+farmBonuses.cropYieldBonus)*racialFactor(player.race,'crop')));
  const cap=farmBonuses.storageCaps.food;
  if(Number(player.food)+harvestAmount>cap)
   throw Object.assign(Error('Stockage de nourriture insuffisant : libère '+(Number(player.food)+harvestAmount-cap)+' places'),{status:409});
  await client.query('UPDATE origins_players SET food=food+$2 WHERE id=$1',[player.id,harvestAmount]);
  await client.query(`UPDATE origins_farm_plots
    SET crop=NULL,planted_day=NULL,progress=0,last_tick_day=$2,watered_day=NULL
    WHERE building_id=$1 AND slot=$3`,[buildingId,worldDay(),slot]);
  await client.query('COMMIT');
  res.json({ok:true,crop:plot.crop,food:harvestAmount});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Récolte impossible'})}
 finally{client.release()}
});
app.post('/api/farms/clear',auth,throttle('farm-clear',18,60*1000),async(req,res)=>{
 const buildingId=Number(req.body?.buildingId),slot=req.body?.slot??1;
 if(!Number.isSafeInteger(buildingId)||buildingId<1||!validFarmSlot(slot))return res.status(400).json({error:'Champ invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
  const plot=await lockedFarm(client,req.player.id,buildingId,slot);
  if(!plot.crop)throw Object.assign(Error('Champ déjà vide'),{status:409});
  await client.query(`UPDATE origins_farm_plots
    SET crop=NULL,planted_day=NULL,progress=0,last_tick_day=$2,watered_day=NULL
    WHERE building_id=$1 AND slot=$3`,[buildingId,worldDay(),slot]);
  await client.query('COMMIT');res.json({ok:true});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de vider le champ'})}
 finally{client.release()}
});
// Public production estimator: shared building and racial rules, no saved game access.
app.post('/api/wiki/production',(req,res)=>{
 const race=Object.hasOwn(RACES,req.body?.race)?req.body.race:'human';
 const counts={},extras={};
 for(const [kind,levels] of Object.entries(req.body?.buildings||{})){
  if(!Object.hasOwn(COSTS,kind)||!Array.isArray(levels)||(TOAD_BUILDINGS[kind]&&race!=='toad'))continue;
  const valid=levels.slice(0,100).map(n=>Math.max(1,Math.min(5,Math.trunc(Number(n)||1))));
  counts[kind]=valid.length;extras[kind]=valid.reduce((n,l)=>n+l-1,0);
 }
 const techs=new Set((Array.isArray(req.body?.techs)?req.body.techs:[]).filter(id=>WORKSHOP_BY_ID.has(id)&&canResearchRacial(WORKSHOP_BY_ID.get(id),race)));
 const b=bonusForBuildings(counts,techs,extras),daily={...b.passive,water:0},culture=CULTURES[race];
 for(const [job,raw] of Object.entries(req.body?.workers||{})){
  if(!allowedJobs(race).includes(job))continue;
  const n=Math.max(0,Math.min(500,Math.trunc(Number(raw)||0))),base=baseRacialJob(race,job);
  let key=production[job],amount=job==='porteur d’eau'?12:job==='chasseur'?2:job==='pêcheur'?3:1;
  if(job===culture.specialty){key=culture.resource;amount=culture.specialtyOutput;}
  if(TOAD_JOBS[job]&&!counts[TOAD_JOBS[job]])continue;
  const pond=marshFishpondLevels(race,base,counts,extras);
  amount+=pond;
  if(job==='alchimiste des marais')amount=2+(extras.toxin_lab||0);
  if(!key||(base==='pêcheur'&&!counts.port&&!pond)||(job==='porteur d’eau'&&!counts.reservoir))continue;
  if(base===culture.passiveJob&&key===culture.passiveResource)amount++;
  if(job===culture.specialty)amount+=(req.body?.heritage===true?1:0)+Number(b.workerBonus.cultural||0);
  const bonusKey={'chasseur':'hunter','cueilleur':'gatherer','bûcheron':'woodcutter','tailleur de pierre':'stonecutter','savant':'scholar','porteur d’eau':'watercarrier','pêcheur':'fisher'}[base];
  amount+=Number(b.workerBonus[bonusKey]||0);
  daily[key]=(daily[key]||0)+n*amount*productionFactor(race,key,base)*(race==='toad'&&req.body?.marsh===true?1.2:1);
 }
 res.json({daily,hourly:Object.fromEntries(Object.entries(daily).map(([k,v])=>[k,v*daysPerHour()])),dayMinutes:DAY_MS/60000});
});
// Public encyclopedia: only static game rules, never account or village data.
app.get('/api/wiki',(req,res)=>{
 res.set('Cache-Control','public, max-age=60');
 res.json({races:RACES,cultures:CULTURES,racialBalance:RACIAL_BALANCE,racialMaterials:RACIAL_MATERIALS,
  buildings:Object.fromEntries(Object.keys(BUILDING_EFFECTS).map(id=>[id,{description:BUILDING_EFFECTS[id],cost:COSTS[id]||null,requires:BUILDING_RESEARCH[id]||null,race:TOAD_BUILDINGS[id]?'toad':null,upgrades:[1,2,3,4].map(level=>({level:level+1,cost:buildingUpgradeCost(id,level)})).filter(u=>u.cost)}])),
  chiefTradeCosts:CHIEF_TRADE_COSTS,technologies:WORKSHOP_CATALOG,jobs:Object.fromEntries(Object.keys(RACES).map(race=>[race,allowedJobs(race)])),jobResearch:JOB_RESEARCH,toadJobs:TOAD_JOBS,
  equipment:EQUIPMENT,quality:QUALITY,units:MILITARY_UNITS,creatures:CREATURES,biomes:BIOME_RESOURCES,eras:ERAS,
  crops:BASIC_CROPS,fairyCrops:FAIRY_CROPS,myconidCrops:MYCONID_CROPS,populationCaps:POPULATION_CAPS,trainingDays:TRAINING_DAYS,
  colonizerTrainingDays:COLONIZER_TRAINING_DAYS,colonizerResidencyDays:COLONIZER_RESIDENCY_DAYS});
});
app.get('/api/config',(req,res)=>res.json({version:133,release:'133.0',crops:BASIC_CROPS,fairyCrops:FAIRY_CROPS,myconidCrops:MYCONID_CROPS,palisadeRotation:true,buildingRotation:true,fairyFarmLevels:5,fairyPortUpgrades:true,fairyPenCapacity:[1,2,3,4,5].map(level=>enclosureCapacity('fairy',level)),footprints:{...FOOTPRINTS,...Object.fromEntries(Object.entries(FOOTPRINTS).map(([race,kinds])=>[race,{...kinds,sawmill:SAWMILL_FOOTPRINTS[race],reservoir:[2.05,2.05],rain_collector:[1.6,1.6],quarry:[2.80,2.60],smelter:[2.2,2.2]}]))},buildingEffects:BUILDING_EFFECTS,buildingGap:BUILDING_GAP,cultures:CULTURES,racialBalance:RACIAL_BALANCE,chiefTradeCosts:CHIEF_TRADE_COSTS,biomeResources:BIOME_RESOURCES,heritageCost:CULTURE_RESEARCH_COST,races:RACES,worldSize:WORLD,chunkSize:CHUNK,costs:COSTS,storageBase:RESOURCE_CAP_BASE,storagePerReserve:RESOURCE_CAP_STORE,constructionMinutes:BUILD_TIME_MINUTES,navigationCost:25,boatCost:{wood:35,stone:8},features:['wild-horses','horse-taming','mounted-exploration','mounted-caravans','future-carriages','workshop-tech-tree','timed-workshop-research','research-production-bonuses','researcher-field-missions','statistics-resource-breakdowns','admin-water-worker','water-source-harvesting','freshwater-treatment','seawater-distillation','quarries','stonecutter-quarry-bonus','water-reservoirs','water-carriers','real-water-consumption','thirst-meter','economy','timed-roundtrip-expeditions','expedition-reports','village-mail','training','restricted-rename','exploration','jobs','births','seasons','terrain3d','biomes','aging','genealogy','villagers3d','needs','weather','housing','ui28','ui29','fishing','primitive-port','boat-research','sea-expeditions','animal-traps','movable-rabbit-traps','trap-rabbit-status','enclosures','breeding','expedition-wildlife-choices','breeder-profession','biome-wildlife','placement-preview-confirmation','animal-needs','animal-care','animated-herds','contextual-codex','playable-races','race-architecture','race-specialist-jobs','race-passive-bonuses','race-heritage-research','persistent-citizen-sex','separate-boy-girl-glb','explorer-profession','race-sawmills','building-production-bonuses','storage-bonuses','tile-gathering','natural-resource-depletion','natural-resource-regrowth','timed-work-orders','profession-skill-levels','profession-xp-bonuses','timed-construction-sites','construction-completion-gates','balanced-storage-caps','consistent-storage-limits','admin-tribe-management','admin-resource-grants','admin-citizen-tools','admin-construction-tools','admin-building-levels','admin-free-construction','admin-audit-log','citizen-construction-lock','admin-create-citizen','admin-edit-citizen','server-synchronized-world-clock','building-context-panels','named-enclosures','interactive-seasonal-farming','manual-irrigation','crop-harvest']}));

// Fabriquer un chariot dans un atelier après avoir découvert la charpenterie.
app.post('/api/carts/build',auth,throttle('cart-build',15,60*1000),async(req,res)=>{
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT id,wood,stone FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  if(!player)throw Object.assign(Error('Tribu introuvable'),{status:404});
  const workshop=await client.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='work' LIMIT 1",[player.id]);
  if(!workshop.rowCount)throw Object.assign(Error('Construis un Atelier avant de fabriquer un chariot'),{status:409});
  const researched=await client.query("SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND tech_id='carpentry' AND completed_at IS NOT NULL",[player.id]);
  if(!researched.rowCount)throw Object.assign(Error('Recherche Charpenterie nécessaire'),{status:409});
  const owned=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_carts WHERE player_id=$1',[player.id])).rows[0].n);
  if(owned>=MAX_CARTS)throw Object.assign(Error('Maximum '+MAX_CARTS+' chariots par tribu'),{status:409});
  if(Number(player.wood)<CART_COST.wood||Number(player.stone)<CART_COST.stone)
   throw Object.assign(Error('Il faut '+CART_COST.wood+' bois et '+CART_COST.stone+' pierre'),{status:409});
  await client.query('UPDATE origins_players SET wood=wood-$2,stone=stone-$3 WHERE id=$1',[player.id,CART_COST.wood,CART_COST.stone]);
  const cart=(await client.query('INSERT INTO origins_carts(player_id) VALUES($1) RETURNING id,built_at',[player.id])).rows[0];
  await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',
    [player.id,'construction','🛞 Un chariot a été fabriqué : convois jusqu’à '+CART_CAPACITY+' ressources avec un cheval.',worldDay()]);
  await client.query('COMMIT');
  res.status(201).json({ok:true,cart,message:'🛞 Chariot construit ! Attelle un cheval depuis Commerce pour transporter '+CART_CAPACITY+' unités.'});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de fabriquer le chariot'});}
 finally{client.release()}
});


/* Routes automatiques : elles expédient des DONS soumis à validation par le destinataire.
   Les échanges bilatéraux restent manuels pour empêcher des débits non consentis. */
app.post('/api/trade-routes',auth,throttle('route-create',12,60000),async(req,res)=>{
 const targetId=Number(req.body?.targetId),courierId=Number(req.body?.courierId),
  amount=Number(req.body?.amount),minutes=Number(req.body?.intervalMinutes),
  resource=req.body?.resource,cartId=req.body?.cartId?Number(req.body.cartId):null,horseId=req.body?.horseId?Number(req.body.horseId):null;
 if((cartId!==null&&(!Number.isSafeInteger(cartId)||cartId<1))||(horseId!==null&&(!Number.isSafeInteger(horseId)||horseId<1)))
  return res.status(400).json({error:'Chariot ou cheval invalide.'});
 if(!Number.isSafeInteger(targetId)||targetId<1||targetId===Number(req.player.id)||
  !Number.isSafeInteger(courierId)||courierId<1||!CARAVAN_RESOURCES.has(resource)||
  !Number.isSafeInteger(minutes)||minutes<30||minutes>1440||
  !validCargo(amount,{cart:Boolean(cartId)}))
   return res.status(400).json({error:'Paramètres de route invalides (30 min à 24 h, 50 ou 150 unités selon chariot).'});
 if(cartId&&!horseId)return res.status(400).json({error:'Un chariot nécessite un cheval.'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
  if(!(await client.query('SELECT 1 FROM origins_known_tribes WHERE player_id=$1 AND target_player_id=$2',[req.player.id,targetId])).rowCount)
   throw Object.assign(Error('Tribu non découverte'),{status:403});
  if(!(await client.query('SELECT 1 FROM origins_people WHERE player_id=$1 AND id=$2',[req.player.id,courierId])).rowCount)
   throw Object.assign(Error('Transporteur introuvable'),{status:404});
  if(cartId&&!(await client.query('SELECT 1 FROM origins_carts WHERE player_id=$1 AND id=$2',[req.player.id,cartId])).rowCount)
   throw Object.assign(Error('Chariot introuvable'),{status:404});
  if(horseId&&!(await client.query("SELECT 1 FROM origins_animals WHERE player_id=$1 AND id=$2 AND species='cheval' AND training_progress>=100",[req.player.id,horseId])).rowCount)
   throw Object.assign(Error('Cheval introuvable'),{status:404});
  const count=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_trade_routes WHERE player_id=$1',[req.player.id])).rows[0].n);
  if(count>=8)throw Object.assign(Error('Maximum de huit routes commerciales'),{status:409});
  const route=(await client.query(`INSERT INTO origins_trade_routes(player_id,target_id,courier_id,resource,amount,interval_minutes,cart_id,horse_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [req.player.id,targetId,courierId,resource,amount,minutes,cartId,horseId])).rows[0];
  await client.query('COMMIT');res.status(201).json({ok:true,route});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de créer la route'});}
 finally{client.release()}
});
app.post('/api/trade-routes/toggle',auth,throttle('route-toggle',30,60000),async(req,res)=>{
 const id=Number(req.body?.id);
 if(!Number.isSafeInteger(id)||id<1||typeof req.body?.enabled!=='boolean')return res.status(400).json({error:'Paramètres invalides'});
 const result=await pool.query(`UPDATE origins_trade_routes SET enabled=$3,
  next_departure=CASE WHEN $3 THEN GREATEST(next_departure,now()) ELSE next_departure END
  WHERE id=$1 AND player_id=$2 RETURNING id,enabled`,[id,req.player.id,req.body.enabled]);
 if(!result.rowCount)return res.status(404).json({error:'Route introuvable'});
 res.json({ok:true,route:result.rows[0]});
});
app.post('/api/trade-routes/delete',auth,throttle('route-delete',30,60000),async(req,res)=>{
 const id=Number(req.body?.id);
 if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Route invalide'});
 const result=await pool.query('DELETE FROM origins_trade_routes WHERE id=$1 AND player_id=$2 RETURNING id',[id,req.player.id]);
 if(!result.rowCount)return res.status(404).json({error:'Route introuvable'});
 res.json({ok:true});
});

// Local barter: knowledge costs 10:1, sells at 1:2; common resources 3:1.
app.post('/api/barter',auth,(req,res)=>res.status(410).json({error:'Le troc automatique est remplacé par le marché mondial.'}));
app.post('/api/caravans/send',auth,throttle('caravan-send',12,60*1000),async(req,res)=>{
 const targetId=Number(req.body?.targetId),courierId=Number(req.body?.courierId);
 const requestedHorse=req.body?.horseId;
 const requestedCart=req.body?.cartId;
 const usesCart=requestedCart!==null&&requestedCart!==undefined&&requestedCart!=='';
 const limit=caravanCapacity(usesCart);
 const kind=req.body?.kind,offered=req.body?.offeredKind,requested=req.body?.requestedKind;
 const offerAmount=Number(req.body?.offeredAmount),requestAmount=Number(req.body?.requestedAmount||0);
 if(!Number.isSafeInteger(targetId)||targetId<1||targetId===Number(req.player.id)||
    !Number.isSafeInteger(courierId)||courierId<1||
    !['gift','trade'].includes(kind)||!CARAVAN_RESOURCES.has(offered)||
    !validCargo(offerAmount,{cart:usesCart})||
    (kind==='trade'&&(!CARAVAN_RESOURCES.has(requested)||!validCargo(requestAmount,{cart:usesCart}))))
  return res.status(400).json({error:'Choisis un destinataire, un transporteur et des quantités valides (1 à '+limit+').'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owner=(await client.query('SELECT id,x,y,wood,stone,food,knowledge FROM origins_players WHERE id=$1 FOR UPDATE',
    [req.player.id])).rows[0];
  const known=(await client.query('SELECT 1 FROM origins_known_tribes k JOIN origins_players p ON p.id=k.target_player_id WHERE k.player_id=$1 AND k.target_player_id=$2 AND EXISTS(SELECT 1 FROM origins_discoveries v WHERE v.player_id=$1 AND v.x=p.x AND v.y=p.y)',
    [owner.id,targetId])).rowCount;
  if(!known)throw Object.assign(Error('Découvre cette tribu avec un éclaireur avant de commercer'),{status:403});
  const target=(await client.query('SELECT id,name,x,y FROM origins_players WHERE id=$1',[targetId])).rows[0];
  if(!target)throw Object.assign(Error('Cette tribu n’existe plus'),{status:404});
  const active=Number((await client.query("SELECT COUNT(*)::int AS n FROM origins_caravans WHERE sender_id=$1 AND status<>'completed'",[owner.id])).rows[0].n);
  if(active>=3)throw Object.assign(Error('Maximum de trois convois en cours'),{status:409});
  const courier=(await client.query('SELECT id,name,age,health,training_until_day FROM origins_people WHERE player_id=$1 AND id=$2 FOR UPDATE',
    [owner.id,courierId])).rows[0];
  if(!courier||Number(courier.age)<16||Number(courier.health)<=20||courier.training_until_day)
    throw Object.assign(Error('Le transporteur doit être adulte, en bonne santé et hors formation'),{status:409});
  const occupied=(await client.query(
    "SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND person_id=$2 AND completed_at IS NULL "+
    "UNION ALL SELECT 1 FROM origins_construction_sites WHERE player_id=$1 AND worker_id=$2 AND completed_at IS NULL "+
    "UNION ALL SELECT 1 FROM origins_expeditions WHERE player_id=$1 AND person_id=$2 AND completed_at IS NULL "+
    "UNION ALL SELECT 1 FROM origins_scout_missions WHERE player_id=$1 AND person_id=$2 AND completed_at IS NULL "+
    "UNION ALL SELECT 1 FROM origins_caravans WHERE sender_id=$1 AND courier_id=$2 AND status<>'completed'",
    [owner.id,courierId])).rowCount;
  if(occupied)throw Object.assign(Error('Ce citoyen est déjà en mission'),{status:409});
  if(Number(owner[offered])<offerAmount)
    throw Object.assign(Error('Pas assez de '+offered+' pour charger le convoi'),{status:409});
  // Réservation transactionnelle du chariot et de son cheval :
  // un même chariot ne peut jamais servir à deux convois actifs.
  let cart=null;
  if(usesCart){
   const cartId=Number(requestedCart);
   if(!Number.isSafeInteger(cartId)||cartId<1)
    throw Object.assign(Error('Chariot invalide'),{status:400});
   cart=(await client.query('SELECT id FROM origins_carts WHERE id=$1 AND player_id=$2 FOR UPDATE',
    [cartId,owner.id])).rows[0];
   if(!cart)throw Object.assign(Error('Ce chariot ne t’appartient pas'),{status:404});
   if((await client.query("SELECT 1 FROM origins_caravans WHERE cart_id=$1 AND status<>'completed'",[cart.id])).rowCount)
    throw Object.assign(Error('Ce chariot est déjà utilisé par un autre convoi'),{status:409});
   if(requestedHorse===null||requestedHorse===undefined||requestedHorse==='')
    throw Object.assign(Error('Un cheval adulte et disponible est nécessaire pour atteler le chariot'),{status:409});
  }
  const horse=await reserveHorse(client,owner.id,requestedHorse);
  const walkingTravel=caravanDuration(owner,target);
  const travel=cartTravelDuration(walkingTravel,{horse:Boolean(horse),cart:Boolean(cart)});
  await client.query('UPDATE origins_players SET '+offered+'='+offered+'-$2 WHERE id=$1',
    [owner.id,offerAmount]);
  const shipment=(await client.query(
    'INSERT INTO origins_caravans(sender_id,target_id,courier_id,kind,offered_kind,offered_amount,'+
    'requested_kind,requested_amount,outward_ms,return_ms,horse_id,cart_id) '+
    'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11) RETURNING id,kind,status,started_at,outward_ms,return_ms,horse_id,cart_id',
    [owner.id,target.id,courier.id,kind,offered,offerAmount,
      kind==='trade'?requested:null,kind==='trade'?requestAmount:0,travel,horse?.id||null,cart?.id||null])).rows[0];
  const senderName=(await client.query('SELECT name FROM origins_players WHERE id=$1',[owner.id])).rows[0].name;
  await diplomaticLetter(client,target.id,kind==='gift'?'Don de ressources en route':'Proposition commerciale en route',senderName+' t’envoie '+diplomaticCargo(offered,offerAmount)+(kind==='trade'?' en échange de '+diplomaticCargo(requested,requestAmount):' en cadeau')+'. Le convoi est en chemin ; tu pourras répondre à son arrivée.',senderName);
  await client.query('COMMIT');
  res.status(202).json({ok:true,shipment,
    message:(cart?'🛞 Chariot attelé : jusqu’à 150 unités et trajet accéléré de 25 %. ':(horse?'🐎 Convoi à cheval : trajet accéléré de 35 %. ':''))+(kind==='gift'?'Don envoyé : le destinataire pourra l’accepter à l’arrivée.':
      'Proposition commerciale envoyée : elle attendra une réponse après l’arrivée.')});
 }catch(e){
  await client.query('ROLLBACK');
  if(e.code==='23505')return res.status(409).json({error:'Ce transporteur est déjà en déplacement.'});
  res.status(e.status||500).json({error:e.status?e.message:'Impossible de lancer le convoi'});
 }finally{client.release()}
});
app.post('/api/caravans/decide',auth,throttle('caravan-decide',40,60000),async(req,res)=>{
 const id=Number(req.body?.id),decision=req.body?.decision;
 if(!Number.isSafeInteger(id)||id<1||!['accept','decline'].includes(decision))return res.status(400).json({error:'Décision invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const target=(await client.query('SELECT id,wood,stone,food,knowledge FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  const shipment=(await client.query(
   "SELECT * FROM origins_caravans WHERE id=$1 AND target_id=$2 "+
   "AND (status='awaiting' OR (status='travel' AND started_at+(outward_ms*interval '1 millisecond')<=now())) FOR UPDATE",
   [id,target.id])).rows[0];
  if(!shipment)throw Object.assign(Error('Convoi absent ou déjà traité'),{status:409});
  if(decision==='accept'){
   const offered=shipment.offered_kind,asked=shipment.requested_kind;
   const amount=Number(shipment.offered_amount),payment=shipment.kind==='trade'?Number(shipment.requested_amount):0;
   const caps=await playerStorageCaps(client,target.id),changes={};
   if(asked){
    if(Number(target[asked])<payment)throw Object.assign(Error('Ressources insuffisantes pour cet échange'),{status:409});
    changes[asked]=Number(target[asked])-payment;
   }
   changes[offered]=(changes[offered]??Number(target[offered]))+amount;
   if(Object.entries(changes).some(([resource,value])=>value<0||value>Number(caps[resource])))
     throw Object.assign(Error('Stockage insuffisant pour les marchandises'),{status:409});
   for(const resource of Object.keys(changes))
     await client.query('UPDATE origins_players SET '+resource+'=$2 WHERE id=$1',[target.id,changes[resource]]);
  }
  if(decision==='accept'&&Number(shipment.sender_id)!==Number(target.id)){
   const a=Math.min(Number(shipment.sender_id),Number(target.id)),b=Math.max(Number(shipment.sender_id),Number(target.id));
   await client.query(`INSERT INTO origins_diplomacy(a,b,reputation) VALUES($1,$2,$3) ON CONFLICT(a,b) DO UPDATE SET reputation=LEAST(100,origins_diplomacy.reputation+EXCLUDED.reputation)`,[a,b,shipment.kind==='gift'?8:4]);
  }
  const returning=decision==='decline'?'returning_refund':shipment.kind==='gift'?'returning_gift':'returning_trade';
  await client.query('UPDATE origins_caravans SET status=$2,return_started_at=now() WHERE id=$1',[shipment.id,returning]);
  await client.query('INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,$2,$3,$4)',
    [target.id,'caravan',decision==='accept'?'📦 Marchandises acceptées.':'↩️ Convoi refusé.',worldDay()]);
  if(shipment.sender_id){
   const recipientName=(await client.query('SELECT name FROM origins_players WHERE id=$1',[target.id])).rows[0].name;
   const gift=shipment.kind==='gift';
   await diplomaticLetter(client,shipment.sender_id,(gift?'Don':'Échange')+(decision==='accept'?' accepté':' refusé'),recipientName+(decision==='accept'?' a accepté ':' a refusé ')+(gift?'ton don de ':'ton échange de ')+diplomaticCargo(shipment.offered_kind,shipment.offered_amount)+(decision==='decline'?'. Les marchandises reviennent.':'. Votre réputation mutuelle augmente dans la limite de 100.'),recipientName);
  }
  await client.query('COMMIT');
  res.json({ok:true,decision,shipmentId:id});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de traiter le convoi'});}
 finally{client.release()}
});

app.post('/api/caravans/recall',auth,throttle('caravan-recall',20,60000),async(req,res)=>{
 const id=Number(req.body?.id);
 if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Convoi invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
  const shipment=(await client.query(
   "SELECT id,status FROM origins_caravans WHERE id=$1 AND sender_id=$2 AND status IN ('travel','awaiting') FOR UPDATE",
   [id,req.player.id])).rows[0];
  if(!shipment)throw Object.assign(Error('Ce convoi ne peut plus être rappelé : il est déjà accepté, refusé ou rentré.'),{status:409});
  // Le porteur ne refait que le chemin déjà parcouru (au plus le trajet complet).
  await client.query(`UPDATE origins_caravans SET status='returning_refund',return_started_at=now(),
    return_ms=LEAST(outward_ms,GREATEST(1000,(EXTRACT(EPOCH FROM now()-started_at)*1000)::bigint))::int WHERE id=$1`,[id]);
  await client.query('COMMIT');res.json({ok:true,id,message:'Convoi rappelé. Les ressources reviendront avec le transporteur.'});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Rappel impossible'});}
 finally{client.release()}
});
// V114: compatibilité anciens clients, aucune liste de colonies inconnues.
app.get('/api/scout/targets',auth,(req,res)=>res.json({targets:[]}));
app.post('/api/scout',auth,(req,res)=>res.status(410).json({error:'Découvre les civilisations en explorant physiquement la carte.'}));

app.get('/api/cities',auth,async(req,res)=>{
 if(!req.account)return res.json({cities:[{...req.player,capital:true,active:true}],sharedResources:false});
 const rows=(await pool.query(`SELECT p.id,p.name,p.x,p.y,p.race,p.wood,p.stone,p.food,p.water,p.knowledge,
 (SELECT COUNT(*)::int FROM origins_people WHERE player_id=p.id) AS population,
 p.admin_test,p.id=$2 AS capital,p.id=$3 AS active FROM origins_players p
 WHERE p.id=$2 OR EXISTS(SELECT 1 FROM origins_account_villages v WHERE v.village_id=p.id AND v.account_id=$1)
 ORDER BY capital DESC,p.id`,[req.account.id,req.account.player_id,req.player.id])).rows;
 res.json({cities:rows,maxCities:null,sharedResources:false,testRaces:req.account.role==='admin'?RACES:null});
});
app.post('/api/cities',auth,throttle('found-city',5,60*60*1000),async(req,res)=>{
 const x=req.body?.x,y=req.body?.y,name=String(req.body?.name||'').trim(),founderId=Number(req.body?.founderId);
 if(!req.account)return res.status(403).json({error:'Compte requis pour fonder une colonie'});
 if((await pool.query('SELECT admin_test FROM origins_players WHERE id=$1',[req.player.id])).rows[0]?.admin_test)return res.status(403).json({error:'Les profils de test ne peuvent pas fonder de colonies.'});
 if(!validateCoord(x,y)||name.length<2||name.length>25||!Number.isSafeInteger(founderId))return res.status(400).json({error:'Nom, parcelle et colonisateur requis'});
 if(!raceTerrainAllowed(req.player.race,x,y))return res.status(400).json({error:aquaticRace(req.player.race)?'Choisis une parcelle aquatique':'Choisis une parcelle terrestre'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(894011)');
  const p=(await client.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  const fail=message=>{throw Object.assign(Error(message),{status:409})};
  if(!(await client.query('SELECT 1 FROM origins_discoveries WHERE player_id=$1 AND x=$2 AND y=$3',[p.id,x,y])).rowCount)fail('Explore cette parcelle avant de coloniser');
  if((await client.query('SELECT 1 FROM origins_players WHERE (x-$1)*(x-$1)+(y-$2)*(y-$2)<256',[x,y])).rowCount)fail('La colonie doit être à au moins 16 parcelles de toute ville');
  const nearby=(await client.query(`SELECT b.x,b.y,b.kind,b.rotation,pl.race FROM origins_buildings b JOIN origins_players pl ON pl.id=b.player_id
   WHERE ABS(b.x-$1)<=12 AND ABS(b.y-$2)<=12 UNION ALL SELECT c.x,c.y,c.kind,c.rotation,pl.race FROM origins_construction_sites c JOIN origins_players pl ON pl.id=c.player_id
   WHERE c.completed_at IS NULL AND ABS(c.x-$1)<=12 AND ABS(c.y-$2)<=12`,[x,y])).rows;
  if(nearby.some(b=>buildingsOverlap({x,y,kind:'chief',race:p.race},b)))fail('Parcelle occupée');
  const people=(await client.query('SELECT * FROM origins_people WHERE player_id=$1 FOR UPDATE',[p.id])).rows;
  const founder=people.find(q=>String(q.id)===String(founderId));
  if(!founder||founder.age<16||founder.job!=='colonisateur'||founder.training_until_day||founder.secondary_city_id||worldDay()-Number(founder.city_joined_day??founder.born_day)<30)fail('Colonisateur formé et résident depuis 30 jours requis');
  const couple=(await client.query('SELECT * FROM origins_couples WHERE player_id=$1 AND (mother_id=$2 OR father_id=$2) FOR UPDATE',[p.id,founder.id])).rows[0];
  const adults=new Set([String(founder.id)]);
  if(couple){adults.add(String(couple.mother_id));adults.add(String(couple.father_id))}
  const family=people.filter(q=>adults.has(String(q.id))||(q.age<16&&(adults.has(String(q.mother_id))||adults.has(String(q.father_id)))));
  const ids=family.map(q=>q.id);
  if(family.length===people.length)fail('Laisse au moins un habitant dans le village d’origine');
  if(family.some(q=>q.training_until_day||q.secondary_city_id))fail('La famille doit être disponible dans le même village');
  const busy=(await client.query(`SELECT 1 FROM origins_work_orders WHERE person_id=ANY($1::bigint[]) AND completed_at IS NULL
   UNION ALL SELECT 1 FROM origins_construction_sites WHERE worker_id=ANY($1::bigint[]) AND completed_at IS NULL
   UNION ALL SELECT 1 FROM origins_expeditions WHERE person_id=ANY($1::bigint[]) AND completed_at IS NULL
   UNION ALL SELECT 1 FROM origins_scout_missions WHERE person_id=ANY($1::bigint[]) AND completed_at IS NULL
   UNION ALL SELECT 1 FROM origins_caravans WHERE courier_id=ANY($1::bigint[]) AND status<>'completed'
   UNION ALL SELECT 1 FROM origins_workshop_research WHERE scholar_id=ANY($1::bigint[]) AND completed_at IS NULL
   UNION ALL SELECT 1 FROM origins_equipment WHERE smith_id=ANY($1::bigint[]) AND ready_at IS NOT NULL
   UNION ALL SELECT 1 FROM origins_smelting WHERE worker_id=ANY($1::bigint[]) AND completed_at IS NULL
 UNION ALL SELECT 1 FROM origins_mining WHERE worker_id=ANY($1::bigint[]) AND completed_at IS NULL
   UNION ALL SELECT 1 FROM origins_city_transfers WHERE courier_id=ANY($1::bigint[]) AND completed_at IS NULL`,[ids])).rowCount;
  if(busy)fail('Attends le retour de tous les membres de la famille');
  const day=worldDay(),city=(await client.query(`INSERT INTO origins_players(name,token_hash,x,y,race,last_day,water,water_started_day)
   VALUES($1,$2,$3,$4,$5,$6,$7,$6) RETURNING id,name,x,y,race`,[name,hash(crypto.randomBytes(32).toString('hex')),x,y,p.race,day,STARTER_WATER])).rows[0];
  await client.query('INSERT INTO origins_account_villages(account_id,village_id) VALUES($1,$2)',[req.account.id,city.id]);
  await client.query("INSERT INTO origins_buildings(player_id,x,y,kind) VALUES($1,$2,$3,'chief')",[city.id,x,y]);
  await placeStarterReservoir(client,city.id,x,y,p.race);
  const home=await placeStarterReservoir(client,city.id,x,y,p.race,'hut');
  for(let dy=-5;dy<=5;dy++)for(let dx=-5;dx<=5;dx++)if(dx*dx+dy*dy<=25&&validateCoord(x+dx,y+dy))
   await client.query('INSERT INTO origins_discoveries(player_id,x,y) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[city.id,x+dx,y+dy]);
  await client.query('UPDATE origins_people SET player_id=$2,secondary_city_id=NULL,home_building_id=NULL,housing_auto_opt_out=FALSE,city_joined_day=$3 WHERE id=ANY($1::bigint[])',[ids,city.id,day]);
  await client.query('UPDATE origins_people SET home_building_id=$2 WHERE id=ANY($1::bigint[])',[ids.slice(0,3),home]);
  await client.query('UPDATE origins_people SET job=$2,training_until_day=NULL WHERE id=$1',[founder.id,CULTURES[p.race].specialty]);
  await shareCivilizationResearch(client,city.id);
  await client.query('UPDATE origins_profession_xp SET player_id=$2 WHERE person_id=ANY($1::bigint[])',[ids,city.id]);
  if(couple)await client.query('UPDATE origins_couples SET player_id=$2 WHERE id=$1',[couple.id,city.id]);
  await client.query('COMMIT');res.status(201).json({city,migrated:family.map(q=>({id:q.id,name:q.name})),sharedResources:false});
 }catch(e){await client.query('ROLLBACK');console.error('Colonie:',e.message);res.status(e.status||500).json({error:e.status?e.message:'Fondation impossible'})}
 finally{client.release()}
});
app.post('/api/cities/move-citizen',auth,throttle('move-citizen',20,60000),async(req,res)=>{
 const personId=Number(req.body?.personId),destinationId=Number(req.body?.destinationId),sourceId=req.player.id;
 if(!req.account||!Number.isSafeInteger(personId)||!Number.isSafeInteger(destinationId)||String(destinationId)===String(sourceId))return res.status(400).json({error:'Habitant et destination valides requis'});
 await syncVillage(sourceId);
 const client=await pool.connect();try{
 await client.query('BEGIN');
 const fail=message=>{throw Object.assign(Error(message),{status:409})};
 const ids=await civilizationIds(client,sourceId);if(!ids.some(id=>String(id)===String(destinationId)))fail('Destination hors de ta civilisation');
 await client.query('SELECT id FROM origins_players WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[[sourceId,destinationId]]);
 const people=(await client.query('SELECT * FROM origins_people WHERE player_id=$1 FOR UPDATE',[sourceId])).rows;
 const p=people.find(q=>String(q.id)===String(personId));if(!p||p.health<=0||p.age<16)fail('Choisis un habitant adulte vivant');
 const couple=(await client.query('SELECT * FROM origins_couples WHERE player_id=$1 AND (mother_id=$2 OR father_id=$2) FOR UPDATE',[sourceId,personId])).rows[0];
 const adults=new Set([String(personId),...(couple?[String(couple.mother_id),String(couple.father_id)]:[])]);
 const family=people.filter(q=>adults.has(String(q.id))||(q.age<16&&(adults.has(String(q.mother_id))||adults.has(String(q.father_id)))));
 const moving=family.map(q=>q.id);
 if(family.length>=people.length)fail('Laisse au moins un habitant dans la ville de départ');
 if(family.some(q=>q.training_until_day||q.secondary_city_id||q.health<=0))fail('La famille doit être disponible');
 const busy=(await client.query(`SELECT 1 FROM origins_work_orders WHERE person_id=ANY($1::bigint[]) AND completed_at IS NULL
 UNION ALL SELECT 1 FROM origins_construction_sites WHERE worker_id=ANY($1::bigint[]) AND completed_at IS NULL
 UNION ALL SELECT 1 FROM origins_expeditions WHERE person_id=ANY($1::bigint[]) AND completed_at IS NULL
 UNION ALL SELECT 1 FROM origins_scout_missions WHERE person_id=ANY($1::bigint[]) AND completed_at IS NULL
 UNION ALL SELECT 1 FROM origins_caravans WHERE courier_id=ANY($1::bigint[]) AND status<>'completed'
 UNION ALL SELECT 1 FROM origins_workshop_research WHERE scholar_id=ANY($1::bigint[]) AND completed_at IS NULL
 UNION ALL SELECT 1 FROM origins_equipment WHERE smith_id=ANY($1::bigint[]) AND ready_at IS NOT NULL
 UNION ALL SELECT 1 FROM origins_smelting WHERE worker_id=ANY($1::bigint[]) AND completed_at IS NULL
 UNION ALL SELECT 1 FROM origins_mining WHERE worker_id=ANY($1::bigint[]) AND completed_at IS NULL
 UNION ALL SELECT 1 FROM origins_city_transfers WHERE courier_id=ANY($1::bigint[]) AND completed_at IS NULL
 UNION ALL SELECT 1 FROM origins_army_groups WHERE commander_id=ANY($1::bigint[])`,[moving])).rowCount;
 if(busy)fail('Attends le retour de la famille et libère les commandants de leur armée');
 await client.query('UPDATE origins_people SET player_id=$2,home_building_id=NULL,housing_auto_opt_out=FALSE,city_joined_day=$3,mentor_id=NULL,apprentice_job=NULL WHERE id=ANY($1::bigint[])',[moving,destinationId,worldDay()]);
 await client.query('UPDATE origins_profession_xp SET player_id=$2 WHERE person_id=ANY($1::bigint[])',[moving,destinationId]);
 await client.query('UPDATE origins_equipment SET player_id=$2 WHERE person_id=ANY($1::bigint[])',[moving,destinationId]);
 if(couple)await client.query('UPDATE origins_couples SET player_id=$2 WHERE id=$1',[couple.id,destinationId]);
 await client.query('COMMIT');res.json({ok:true,moved:family.map(q=>q.name)});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Déménagement impossible'});}finally{client.release();}
});
app.get('/api/me',auth,async(req,res)=>{const p=req.player;const explored=(await pool.query('SELECT x,y FROM origins_discoveries WHERE player_id=$1 ORDER BY x,y LIMIT 30000',[p.id])).rows;const buildings=(await pool.query('SELECT id,x,y,kind,level FROM origins_buildings WHERE player_id=$1',[p.id])).rows;res.json({player:p,explored,buildings,worldSize:WORLD})});
app.get('/api/chunk',auth,async(req,res)=>{
  const cx=Number(req.query.cx),cy=Number(req.query.cy);
  if(!Number.isInteger(cx)||!Number.isInteger(cy)||cx<0||cy<0||cx>=WORLD/CHUNK||cy>=WORLD/CHUNK)return res.status(400).json({error:'Zone invalide'});
  const ox=req.query.ox===undefined?cx*CHUNK:Number(req.query.ox),oy=req.query.oy===undefined?cy*CHUNK:Number(req.query.oy);
  if(!Number.isInteger(ox)||!Number.isInteger(oy)||ox<0||oy<0||ox>WORLD-CHUNK||oy>WORLD-CHUNK)return res.status(400).json({error:'Fenêtre invalide'});
  const x0=ox,y0=oy;
  // Ne jamais révéler les implantations des autres joueurs hors du brouillard de guerre.
  const discovered=(await pool.query('SELECT x,y FROM origins_discoveries WHERE player_id=$1 AND x BETWEEN $2 AND $3 AND y BETWEEN $4 AND $5',[req.player.id,x0,x0+31,y0,y0+31])).rows;
  const visible=new Set(discovered.map(d=>d.x+','+d.y));
  const settlements=(await pool.query('SELECT id,name,x,y,race FROM origins_players WHERE x BETWEEN $1 AND $2 AND y BETWEEN $3 AND $4 LIMIT 80',[x0,x0+CHUNK-1,y0,y0+CHUNK-1])).rows.filter(p=>visible.has(p.x+','+p.y));
  const buildings=(await pool.query('SELECT b.id,b.player_id,b.x,b.y,b.kind,b.level,p.race,b.rotation FROM origins_buildings b JOIN origins_players p ON p.id=b.player_id WHERE b.x BETWEEN $1 AND $2 AND b.y BETWEEN $3 AND $4 LIMIT 500',[x0,x0+CHUNK-1,y0,y0+CHUNK-1])).rows.filter(p=>visible.has(p.x+','+p.y));
  const constructionSites=(await pool.query(`SELECT c.id,c.player_id,c.x,c.y,c.kind,c.started_at,c.duration_ms,c.worker_id,c.building_id,c.upgrade_to_level,c.rotation,
      p.race,worker.name AS worker_name
    FROM origins_construction_sites c JOIN origins_players p ON p.id=c.player_id
    LEFT JOIN origins_people worker ON worker.id=c.worker_id
    WHERE c.completed_at IS NULL AND c.x BETWEEN $1 AND $2 AND c.y BETWEEN $3 AND $4 LIMIT 500`,
    [x0,x0+CHUNK-1,y0,y0+CHUNK-1])).rows.filter(p=>visible.has(p.x+','+p.y));
  const types=[],heights=[];
  for(let y=y0;y<y0+CHUNK;y++){
    const row=[],rise=[];
    for(let x=x0;x<x0+CHUNK;x++){row.push(biome(x,y));rise.push(elevation(x,y));}
    types.push(row);heights.push(rise);
  }
  // Une ressource naturelle n'est visible que sur une parcelle déjà explorée
  // et libre de bâtiment. L'état de récolte est propre à chaque joueur.
  const states=(await pool.query(`SELECT x,y,kind,remaining,updated_day
    FROM origins_natural_harvests
    WHERE player_id=$1 AND x BETWEEN $2 AND $3 AND y BETWEEN $4 AND $5`,
    [req.player.id,x0,x0+31,y0,y0+31])).rows;
  const stateMap=new Map(states.map(r=>[r.x+','+r.y,r]));
  const occupied=new Set([...buildings,...constructionSites].map(b=>b.x+','+b.y));
  const today=worldDay();
  const natural=[];
  for(const p of discovered){
   const key=p.x+','+p.y;
   if(occupied.has(key))continue;
   const kind=naturalKind(Number(p.x),Number(p.y),req.player.race);
   if(kind)natural.push(naturalDetail(Number(p.x),Number(p.y),kind,stateMap.get(key),today));
   else {
    const source=vitalSourceInfo(Number(p.x),Number(p.y),req.player.race);
    if(source)natural.push({x:Number(p.x),y:Number(p.y),kind:'water',
      source:source.type,label:source.label,saltwater:source.saltwater,shore:source.shore,
      yield:source.yield,woodCost:aquaticRace(req.player.race)?0:source.woodCost,remaining:999,max:999,renewable:true});
   }
  }
  const studied=(await pool.query(`SELECT x,y,last_day FROM origins_research_sites
    WHERE player_id=$1 AND x BETWEEN $2 AND $3 AND y BETWEEN $4 AND $5`,
    [req.player.id,x0,x0+31,y0,y0+31])).rows.filter(p=>visible.has(p.x+','+p.y));
  const factions=(await pool.query('SELECT id,kind,name,specialty,x,y,strength FROM origins_factions WHERE strength>0 AND x BETWEEN $1 AND $2 AND y BETWEEN $3 AND $4',[x0,x0+31,y0,y0+31])).rows.filter(f=>visible.has(f.x+','+f.y));
  const creatures=(await pool.query('SELECT id,kind,x,y,hp FROM origins_creatures WHERE hp>0 AND x BETWEEN $1 AND $2 AND y BETWEEN $3 AND $4',[x0,x0+31,y0,y0+31])).rows.filter(m=>visible.has(m.x+','+m.y)&&CREATURES[m.kind]).map(m=>({...CREATURES[m.kind],...m,maxHp:CREATURES[m.kind].hp}));
  const army=(await pool.query('SELECT soldiers FROM origins_troops WHERE player_id=$1',[req.player.id])).rows[0]||{soldiers:0};
  const sectorRows=(await pool.query(`SELECT t.sx,t.sy,t.owner_id,p.name FROM origins_territories t JOIN origins_players p ON p.id=t.owner_id WHERE t.sx BETWEEN $1 AND $2 AND t.sy BETWEEN $3 AND $4 UNION ALL SELECT x/8,y/8,id,name FROM origins_players WHERE x/8 BETWEEN $1 AND $2 AND y/8 BETWEEN $3 AND $4 UNION ALL SELECT x/8,y/8,player_id,name FROM origins_secondary_cities WHERE x/8 BETWEEN $1 AND $2 AND y/8 BETWEEN $3 AND $4`,[Math.floor(x0/8),Math.floor((x0+31)/8),Math.floor(y0/8),Math.floor((y0+31)/8)])).rows;
  const seenSectors=new Set(discovered.map(p=>Math.floor(p.x/8)+','+Math.floor(p.y/8)));
  const territoryMap=new Map();for(const t of sectorRows)if(seenSectors.has(t.sx+','+t.sy))territoryMap.set(t.sx+','+t.sy,t);
  const deposits=[];for(const k of seenSectors){const [sx,sy]=k.split(',').map(Number),d=rareDeposit(sx,sy,biome);if(d&&visible.has(d.x+','+d.y))deposits.push(d);}
  res.json({cx:x0/CHUNK,cy:y0/CHUNK,types,heights,settlements,buildings,constructionSites,discovered,natural,studied,factions,creatures,army,territories:[...territoryMap.values()],deposits});
});
// V58.23 : une recherche active par tribu ; prérequis, temps et coûts protégés par transaction.
app.post('/api/workshop/research',auth,throttle('workshop-research',20,60*1000),async(req,res)=>{
 const techId=typeof req.body?.techId==='string'?req.body.techId.trim():'';
 const tech=WORKSHOP_BY_ID.get(techId);
 if(!tech)return res.status(400).json({error:'Recherche inconnue'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owner=(await client.query(
   'SELECT wood,stone,food,knowledge,race FROM origins_players WHERE id=$1 FOR UPDATE',
   [req.player.id])).rows[0];
  if(!owner)throw Object.assign(Error('Tribu introuvable'),{status:404});
  if(!canResearchRacial(tech,owner.race))throw Object.assign(Error('Recherche réservée à un autre peuple'),{status:403});
  const workshop=(await client.query(
   "SELECT COUNT(*)::int AS n,COALESCE(MAX(level),0)::int AS level FROM origins_buildings WHERE player_id=$1 AND kind=$2",
   [req.player.id,tech.facility==='work'?'work':'chief'])).rows[0];
  if(Number(workshop.n)<1)throw Object.assign(Error(tech.facility==='work'?'Construis d’abord un Atelier terminé':'Centre de civilisation requis'),{status:409});
  const requiredLevel=Math.max(1,Math.min(5,Number(tech.tier)||1));if(Number(workshop.level)<requiredLevel)throw Object.assign(Error('Bâtiment de recherche niveau '+requiredLevel+' requis'),{status:409});
  const civIds=await civilizationIds(client,req.player.id);await client.query('SELECT pg_advisory_xact_lock(861220,hashtext($1))',[String(civIds[0]||req.player.id)]);await shareCivilizationResearch(client,req.player.id);
  const records=(await client.query('SELECT player_id,tech_id,completed_at FROM origins_workshop_research WHERE player_id=ANY($1::bigint[])',[civIds])).rows;
  if(records.some(r=>r.tech_id===techId))throw Object.assign(Error('Cette recherche est déjà découverte ou en cours'),{status:409});
  if(records.some(r=>!r.completed_at&&String(r.player_id)===String(req.player.id)&&(WORKSHOP_BY_ID.get(r.tech_id)?.facility==='work')===(tech.facility==='work')))throw Object.assign(Error('Une recherche est déjà en cours dans ce bâtiment'),{status:409});
  const completed=new Set(records.filter(r=>r.completed_at).map(r=>r.tech_id));
  const missing=tech.requires.filter(id=>!completed.has(id));
  if(missing.length)throw Object.assign(Error('Recherches préalables manquantes : '+missing.map(id=>WORKSHOP_BY_ID.get(id)?.name||id).join(', ')),{status:409});
  const scientists=(await client.query(`SELECT p.id,p.name FROM origins_people p
   WHERE p.player_id=$1 AND p.job IN ('savant','érudit des flammes','sculpteur runique') AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL
    AND NOT EXISTS(SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_equipment eq WHERE eq.smith_id=p.id AND eq.ready_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_smelting sm WHERE sm.worker_id=p.id AND sm.completed_at IS NULL)
 AND NOT EXISTS (SELECT 1 FROM origins_mining mn WHERE mn.worker_id=p.id AND mn.completed_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM origins_construction_sites c WHERE c.worker_id=p.id AND c.completed_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM origins_expeditions e WHERE e.person_id=p.id AND e.completed_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM origins_scout_missions sc WHERE sc.person_id=p.id AND sc.completed_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM origins_caravans cv WHERE cv.courier_id=p.id AND cv.status<>'completed')
    AND p.secondary_city_id IS NULL AND NOT EXISTS(SELECT 1 FROM origins_workshop_research wr WHERE wr.scholar_id=p.id AND wr.completed_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM origins_city_transfers ct WHERE ct.courier_id=p.id AND ct.completed_at IS NULL)
   ORDER BY p.id LIMIT 4 FOR UPDATE OF p`,[req.player.id])).rows;
  if(!scientists.length)throw Object.assign(Error('Il faut au moins un savant adulte, formé et libre pour lancer une recherche'),{status:409});
  const costs=tech.cost;
  for(const key of ['knowledge','wood','stone','food'])
   if(Number(owner[key]||0)<Number(costs[key]||0))throw Object.assign(
    Error('Ressource insuffisante : '+({knowledge:'savoir',wood:'bois',stone:'pierre',food:'nourriture'}[key])+
     ' (besoin de '+costs[key]+')'),{status:409});
  for(const key of ['dragon_fire','mermaid_scale','naga_venom','fairy_essence','human_parchment','dwarf_rune','elf_heartwood','orc_fang','troll_resin','tree_sap','toad_mucus','centaur_hair','penguin_ice','golem_core','ant_chitin','myconid_spore']){
   const amount=Number(costs[key]||0);if(!amount)continue;
   const spent=await client.query('UPDATE origins_rare_inventory SET quantity=quantity-$3 WHERE player_id=$1 AND kind=$2 AND quantity >= $3',[req.player.id,key,amount]);
   if(!spent.rowCount)throw Object.assign(Error('Ressource rare insuffisante : '+key),{status:409});
  }
  const durationMs=Math.max(15*1000,Math.round(tech.minutes*15*1000*(1-Math.min(.3,scientists.length*.1))*timing.research));
  await client.query(`UPDATE origins_players SET knowledge=knowledge-$2,wood=wood-$3,stone=stone-$4,food=food-$5
    WHERE id=$1`,[req.player.id,costs.knowledge||0,costs.wood||0,costs.stone||0,costs.food||0]);
  const started=(await client.query(`INSERT INTO origins_workshop_research(player_id,tech_id,duration_ms,scholar_id)
   VALUES($1,$2,$3,$4) RETURNING tech_id,started_at,duration_ms,completed_at,scholar_id`,
   [req.player.id,techId,durationMs,scientists[0].id])).rows[0];
  await client.query('COMMIT');
  res.status(202).json({ok:true,research:started,tech:tech.name,scholarName:scientists[0].name,durationMs});
 }catch(e){
  await client.query('ROLLBACK');
  res.status(e.status||500).json({error:e.status?e.message:'Impossible de lancer cette recherche'});
 }finally{client.release()}
});
// Recherche et construction navale : toutes les dépenses sont validées en base sous verrou.
// Recherche propre au peuple. Coût prélevé atomiquement ; aucune recherche d'une autre race n'est possible.
app.post('/api/research/heritage',auth,throttle('heritage',12,60*1000),async(req,res)=>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const p=(await client.query('SELECT heritage_researched,knowledge,race FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  if(!p)throw Object.assign(Error('Tribu introuvable'),{status:404});
  if(p.heritage_researched)throw Object.assign(Error('Tradition déjà découverte'),{status:409});
  if(p.knowledge<CULTURE_RESEARCH_COST)throw Object.assign(Error('Il faut 30 points de savoir'),{status:409});
  await client.query('UPDATE origins_players SET knowledge=knowledge-$2,heritage_researched=TRUE WHERE id=$1',[req.player.id,CULTURE_RESEARCH_COST]);
  await client.query('COMMIT');res.json({ok:true,research:'heritage',race:p.race,cost:CULTURE_RESEARCH_COST});
 }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Recherche indisponible'})}finally{client.release()}
});
app.post('/api/research/navigation',auth,throttle('research',15,60*1000),async(req,res)=>{
  await syncVillage(req.player.id);const client=await pool.connect();
  try{await client.query('BEGIN');const p=(await client.query('SELECT knowledge,navigation_researched FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
    if(p.navigation_researched)throw Object.assign(Error('Navigation primitive déjà recherchée'),{status:409});
    if(p.knowledge<25)throw Object.assign(Error('Il faut 25 points de savoir pour découvrir la navigation primitive'),{status:409});
    await client.query('UPDATE origins_players SET knowledge=knowledge-25,navigation_researched=TRUE WHERE id=$1',[req.player.id]);
    await client.query('COMMIT');res.json({navigation_researched:true});
  }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Recherche impossible'})}finally{client.release()}
});
app.post('/api/boat',auth,throttle('boat',20,60*1000),async(req,res)=>{
  await syncVillage(req.player.id);const client=await pool.connect();
  try{await client.query('BEGIN');const p=(await client.query('SELECT wood,stone,navigation_researched,boats FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
    if(!p.navigation_researched)throw Object.assign(Error('Recherche Navigation primitive nécessaire'),{status:403});
    if(!(await client.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='port' LIMIT 1",[req.player.id])).rowCount)throw Object.assign(Error('Construis un port primitif avant un bateau'),{status:403});
    if(p.boats>=3)throw Object.assign(Error('Maximum 3 bateaux pour cette alpha'),{status:409});
    if(p.wood<35||p.stone<8)throw Object.assign(Error('Bateau : 35 bois et 8 pierre nécessaires'),{status:409});
    const result=(await client.query('UPDATE origins_players SET wood=wood-35,stone=stone-8,boats=boats+1 WHERE id=$1 RETURNING boats',[req.player.id])).rows[0];
    await client.query('COMMIT');res.json({boats:result.boats});
  }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Construction du bateau impossible'})}finally{client.release()}
});
app.post('/api/explore',auth,throttle('explore',20,60*1000),async(req,res)=>{
  const x=req.body?.x,y=req.body?.y,p=req.player;
  if(!validateCoord(x,y))return res.status(400).json({error:'Coordonnées invalides'});
  await syncVillage(p.id);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[p.id]);
    const active=(await client.query('SELECT id,x,y,person_id FROM origins_expeditions WHERE player_id=$1 AND completed_at IS NULL',[p.id])).rows;
    const trained=(await client.query(`SELECT COUNT(*)::int AS n FROM origins_people WHERE player_id=$1
      AND job='explorateur' AND age>=16 AND health>20 AND training_until_day IS NULL`,[p.id])).rows[0].n;
    const membership=await premiumMembership(client,p.id);
    const maximum=Math.min(6,Math.max(1,Number(trained)))+(membership&&Date.parse(membership.expires_at)>Date.now()?1:0);
    if(active.length>=maximum)throw Object.assign(
      Error('Expéditions occupées ('+active.length+'/'+maximum+'). Forme d’autres explorateurs ou attends un retour.'),{status:409});
    if(active.some(e=>Number(e.x)===Number(x)&&Number(e.y)===Number(y)))
      throw Object.assign(Error('Une expédition explore déjà cette parcelle'),{status:409});
    // Une berge se découvre à pied : seule l'eau profonde nécessite un bateau.
    const source=waterSourceInfo(x,y);
    const swimmer=aquaticRace(p.race)||p.race==='toad';
    if(aquaticRace(p.race)&&!source)throw Object.assign(Error('Les Sirènes explorent les parcelles aquatiques'),{status:403});
    const sea=Boolean(source&&(!source.shore||swimmer));
    const owner=(await client.query('SELECT navigation_researched,boats FROM origins_players WHERE id=$1',[p.id])).rows[0];
    // Long-distance expeditions may target any valid undiscovered tile.
    if(!swimmer&&sea){
      if(!owner.navigation_researched||owner.boats<1)throw Object.assign(Error('Pour explorer la mer, recherche la navigation et construis un bateau au port'),{status:403});
      const seaTrips=active.filter(e=>waterSourceInfo(Number(e.x),Number(e.y))?.shore===false).length;
      if(seaTrips>=Number(owner.boats))throw Object.assign(Error('Tous les bateaux sont déjà en exploration maritime'),{status:409});
      if(!(await client.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='port' LIMIT 1",[p.id])).rowCount)throw Object.assign(Error('Un port est nécessaire aux expéditions maritimes'),{status:403});
    }
    const already=await client.query('SELECT 1 FROM origins_discoveries WHERE player_id=$1 AND x=$2 AND y=$3',[p.id,x,y]);
    if(already.rowCount)throw Object.assign(Error('Cette parcelle est déjà connue'),{status:409});
    const requestedId=Number(req.body?.personId)||null;
    const horse=await reserveHorse(client,p.id,req.body?.horseId);
    const guides=(await client.query(`SELECT q.id,q.name,q.job,COALESCE(skill.xp,0) AS explorer_xp
      FROM origins_people q
      LEFT JOIN origins_profession_xp skill ON skill.person_id=q.id AND skill.job='explorateur'
      WHERE q.player_id=$1 AND q.age>=16 AND q.health>20 AND q.training_until_day IS NULL
      AND NOT EXISTS (SELECT 1 FROM origins_work_orders w WHERE w.person_id=q.id AND w.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_equipment eq WHERE eq.smith_id=q.id AND eq.ready_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_smelting sm WHERE sm.worker_id=q.id AND sm.completed_at IS NULL)
 AND NOT EXISTS (SELECT 1 FROM origins_mining mn WHERE mn.worker_id=q.id AND mn.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_construction_sites c WHERE c.worker_id=q.id AND c.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_scout_missions sc WHERE sc.person_id=q.id AND sc.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_expeditions ex WHERE ex.person_id=q.id AND ex.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_caravans cv WHERE cv.courier_id=q.id AND cv.status<>'completed')
      ORDER BY CASE WHEN q.job='explorateur' THEN 0 WHEN q.job='sans métier' THEN 1 ELSE 2 END,q.id
      FOR UPDATE OF q`,[p.id])).rows;
    const guide=requestedId?guides.find(g=>Number(g.id)===requestedId):guides[0];
    if(!guide)throw Object.assign(Error('Choisis un citoyen adulte libre pour cette exploration'),{status:409});
    if(active.length>0&&guide.job!=='explorateur')
      throw Object.assign(Error('Seuls les explorateurs formés peuvent partir en expédition supplémentaire'),{status:409});
    const explorers=Number(trained);
    const level=professionLevel(Number(guide.explorer_xp)||0);
    // Chaque expédition utilise la compétence de son propre guide.
    const speedBonus=guide.job==='explorateur'?Math.min(.55,.22+.04*(level-1)):0;
    const distance=Math.max(1,Math.ceil(Math.hypot(x-p.x,y-p.y)));
    const baseLeg=Math.max(60*1000,Math.min(120*60*1000,distance*EXPEDITION_MS_PER_TILE*(sea?0.65:1)));
    if(horse&&terrain(x,y)==='water')throw Object.assign(Error('🐎 Les chevaux ne peuvent pas explorer une parcelle aquatique, même près d’une rive'),{status:409});
    const horsebackBonus=horse?HORSE_EXPEDITION_SPEED:0;
    const eachLeg=Math.max(1,Math.round(travelDuration(p.race,baseLeg*(1-speedBonus)*(1-horsebackBonus))/6*timing.expeditionTravel));
    const stay=Math.max(1000,Math.round(200*1000*timing.expeditionStay));
    const optic=guide.job==='explorateur'?(await client.query("SELECT id,kind FROM origins_equipment WHERE player_id=$1 AND person_id=$2 AND kind IN ('spyglass','binoculars') AND durability>0 AND ready_at IS NULL ORDER BY CASE WHEN kind='binoculars' THEN 0 ELSE 1 END,id LIMIT 1 FOR UPDATE",[p.id,guide.id])).rows[0]:null;
    const vision=optic?.kind==='binoculars'?3:optic?2:1;
    if(optic)await client.query('UPDATE origins_equipment SET durability=GREATEST(0,durability-1) WHERE id=$1',[optic.id]);
    const trip=(await client.query('INSERT INTO origins_expeditions(player_id,x,y,outward_ms,stay_ms,return_ms,person_id,horse_id,vision_radius) VALUES($1,$2,$3,$4,$5,$4,$6,$7,$8) RETURNING *',[p.id,x,y,eachLeg,stay,guide.id,horse?.id||null,vision])).rows[0];
    await client.query('COMMIT');res.status(202).json({expedition:{...trip,person_name:guide.name},explorers,maxExpeditions:maximum,speedBonus,horsebackBonus,message:swimmer&&sea?'Expédition aquatique à la nage lancée':sea?'Expédition maritime lancée : navigation aller et retour':horse?'🐎 Expédition à cheval lancée : trajets accélérés de 35 %':'Expédition terrestre lancée : aller et retour'});
  }catch(e){await client.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Impossible de lancer l’expédition'})}finally{client.release()}
});
// V54.1 — inspection fiable d'un piège enregistré sur le serveur.
app.get('/api/trap/:id',auth,async(req,res)=>{
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Piège invalide'});
 await syncVillage(req.player.id);
 const r=await pool.query(`SELECT t.building_id,t.rabbit_ready,t.rabbit_sex,t.caught_day,t.checked_day,b.x,b.y
   FROM origins_rabbit_trap_states t JOIN origins_buildings b ON b.id=t.building_id
   WHERE t.building_id=$1 AND t.player_id=$2 AND b.player_id=$2 AND b.kind='rabbit_trap'`,
   [id,req.player.id]);
 if(!r.rowCount)return res.status(404).json({error:'Piège introuvable'});
 const trap=r.rows[0];
 res.json({trap:{...trap,next_check_day:Number(trap.checked_day)+3}});
});
// Déplacer le MÊME bâtiment, sans dépenser les ressources ni autoriser les collisions.
app.post('/api/trap/move',auth,throttle('trap-move',25,60*1000),async(req,res)=>{
 const id=Number(req.body?.id),x=req.body?.x,y=req.body?.y;
 if(!Number.isSafeInteger(id)||id<1||!validateCoord(x,y))
  return res.status(400).json({error:'Piège ou coordonnées invalides'});
 if(aquaticRace(req.player.race)?terrain(x,y)!=='water':!['forest','grass'].includes(terrain(x,y)))
  return res.status(400).json({error:'Choisis un terrain adapté à ton peuple'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(511303)');
  const player=(await client.query('SELECT id,race FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  const trap=(await client.query("SELECT id,x,y,rotation FROM origins_buildings WHERE id=$1 AND player_id=$2 AND kind='rabbit_trap' FOR UPDATE",
    [id,req.player.id])).rows[0];
  if(!trap)throw Object.assign(Error('Ce piège ne t’appartient pas'),{status:404});
  if(Number(trap.x)===x&&Number(trap.y)===y)throw Object.assign(Error('Le piège est déjà sur cette parcelle'),{status:409});
  const state=(await client.query('SELECT rabbit_ready FROM origins_rabbit_trap_states WHERE building_id=$1 AND player_id=$2 FOR UPDATE',
    [id,req.player.id])).rows[0];
  if(!state)throw Object.assign(Error('État du piège introuvable'),{status:404});
  if(state.rabbit_ready)throw Object.assign(Error('Un lapin est dans le piège : récupère-le avant de déplacer le piège'),{status:409});
  const discovered=await client.query('SELECT 1 FROM origins_discoveries WHERE player_id=$1 AND x=$2 AND y=$3',
    [req.player.id,x,y]);
  if(!discovered.rowCount)throw Object.assign(Error('Tu dois explorer la parcelle avant d’y déplacer ton piège'),{status:403});
  const nearby=(await client.query(`SELECT b.x,b.y,b.kind,p.race,b.rotation
    FROM origins_buildings b JOIN origins_players p ON p.id=b.player_id
    WHERE b.id<>$3 AND ABS(b.x-$1)<=8 AND ABS(b.y-$2)<=6
    UNION ALL SELECT c.x,c.y,c.kind,p.race,c.rotation
    FROM origins_construction_sites c JOIN origins_players p ON p.id=c.player_id
    WHERE c.completed_at IS NULL AND ABS(c.x-$1)<=8 AND ABS(c.y-$2)<=6`,[x,y,id])).rows;
  if(nearby.some(b=>buildingsOverlap({x,y,kind:'rabbit_trap',race:player.race,rotation:trap.rotation},b)))
   throw Object.assign(Error('Trop près d’un bâtiment : choisis une parcelle libre avec un espace suffisant'),{status:409});
  const moved=(await client.query('UPDATE origins_buildings SET x=$2,y=$3 WHERE id=$1 AND player_id=$4 RETURNING id,x,y,kind',
    [id,x,y,req.player.id])).rows[0];
  await client.query(`UPDATE origins_rabbit_trap_states
    SET checked_day=$2,rabbit_ready=FALSE,rabbit_sex=NULL,caught_day=NULL
    WHERE building_id=$1 AND player_id=$3`,[id,worldDay(),req.player.id]);
  await client.query('COMMIT');
  res.json({ok:true,building:moved,free:true,message:'Piège déplacé, capture reprise dans 3 jours de jeu'});
 }catch(e){
  await client.query('ROLLBACK');
  if(e.code==='23505')return res.status(409).json({error:'Parcelle déjà occupée'});
  res.status(e.status||500).json({error:e.status?e.message:'Impossible de déplacer le piège'});
 }finally{client.release()}
});
// Un lapin attend réellement dans le piège jusqu'à une décision du joueur.
app.post('/api/trap/collect',auth,throttle('trap-collect',25,60*1000),async(req,res)=>{
 const id=Number(req.body?.id),decision=req.body?.decision;
 if(!Number.isSafeInteger(id)||id<1||!['enclos','nourriture'].includes(decision))
  return res.status(400).json({error:'Décision de piège invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id]);
  const trap=(await client.query(`SELECT t.building_id,t.rabbit_ready,t.rabbit_sex
    FROM origins_rabbit_trap_states t JOIN origins_buildings b ON b.id=t.building_id
    WHERE t.building_id=$1 AND t.player_id=$2 AND b.player_id=$2 AND b.kind='rabbit_trap' FOR UPDATE OF t`,
    [id,req.player.id])).rows[0];
  if(!trap)throw Object.assign(Error('Piège introuvable'),{status:404});
  if(!trap.rabbit_ready)throw Object.assign(Error('Aucun lapin dans ce piège'),{status:409});
  if(decision==='enclos'){
   const enclosureId=await availablePen(client,req.player.id,req.body?.penId);
   await client.query("INSERT INTO origins_animals(player_id,species,sex,created_day,source,pen_building_id) VALUES($1,'lapin',$2,$3,'piège',$4)",
     [req.player.id,trap.rabbit_sex||'M',worldDay(),enclosureId]);
  }else{
   await client.query(`UPDATE origins_players SET food=food+LEAST(
 GREATEST(0,$3-food),$2)
 WHERE id=$1`,[req.player.id,MEAT.lapin,(await playerStorageCaps(client,req.player.id)).food]);
  }
  await client.query(`UPDATE origins_rabbit_trap_states
    SET rabbit_ready=FALSE,rabbit_sex=NULL,caught_day=NULL,checked_day=$2
    WHERE building_id=$1 AND player_id=$3`,[id,worldDay(),req.player.id]);
  await rewardBreeder(client,req.player.id,25);
   await client.query('COMMIT');
  res.json({ok:true,decision,food:decision==='nourriture'?MEAT.lapin:0});
 }catch(e){
  await client.query('ROLLBACK');
  res.status(e.status||500).json({error:e.status?e.message:'Impossible de vider le piège'});
 }finally{client.release()}
});
// V56 : mission de récolte chronométrée. Aucun stock n'est crédité au départ.
// Le gain arrive seulement après l'aller, le travail et le retour, via syncVillage().
app.post('/api/harvest',auth,throttle('harvest',25,60*1000),async(req,res)=>{
 let x=req.body?.x,y=req.body?.y;const personId=Number(req.body?.workerId),nearest=req.body?.nearest===true;
 if((!nearest&&!validateCoord(x,y))||!Number.isSafeInteger(personId)||personId<1)
  return res.status(400).json({error:'Sélectionne une parcelle et un habitant'});
 let source,kind;
 const study=req.body?.kind==='study',hunt=req.body?.kind==='hunt';
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT id,x,y,race,boats,wood FROM origins_players WHERE id=$1 FOR UPDATE',
    [req.player.id])).rows[0];
  const worker=(await client.query(`SELECT id,name,age,job,health,training_until_day
    FROM origins_people WHERE id=$1 AND player_id=$2 FOR UPDATE`,[personId,req.player.id])).rows[0];
  if(!worker||worker.age<16||worker.health<=20)
   throw Object.assign(Error('Cet habitant ne peut pas effectuer la mission'),{status:409});
  if(hunt&&(baseRacialJob(player.race,worker.job)!=='chasseur'||aquaticRace(player.race)||worker.training_until_day))throw Object.assign(Error('La chasse exige un chasseur terrestre formé'),{status:409});
  if(nearest){
   const desired=hunt?'food':['wood','stone','food','water','study'].includes(req.body?.kind)?req.body.kind:Object.keys(WORK_REQUIRED_JOB).find(k=>qualifiedHarvestJob(k,worker.job,player.race));
   if(!desired)throw Object.assign(Error('Ce métier ne dispose pas de mission de terrain'),{status:409});
   const candidates=(await client.query(`SELECT d.x,d.y,h.kind AS saved_kind,h.remaining,h.updated_day,r.last_day
    FROM origins_discoveries d
    LEFT JOIN origins_natural_harvests h ON h.player_id=d.player_id AND h.x=d.x AND h.y=d.y
    LEFT JOIN origins_research_sites r ON r.player_id=d.player_id AND r.x=d.x AND r.y=d.y
    WHERE d.player_id=$1
    AND NOT EXISTS(SELECT 1 FROM origins_buildings b WHERE b.x=d.x AND b.y=d.y)
    AND NOT EXISTS(SELECT 1 FROM origins_construction_sites c WHERE c.x=d.x AND c.y=d.y AND c.completed_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM origins_work_orders w WHERE w.player_id=d.player_id AND w.x=d.x AND w.y=d.y AND w.completed_at IS NULL)
    ORDER BY (d.x-$2)*(d.x-$2)+(d.y-$3)*(d.y-$3),d.x,d.y`,[req.player.id,player.x,player.y])).rows;
   const eligible=candidates.filter(t=>{
    const a=Number(t.x),b=Number(t.y),water=vitalSourceInfo(a,b,player.race);
    if(desired==='study')return raceTerrainAllowed(player.race,a,b)&&(t.last_day==null||worldDay()>=Number(t.last_day)+2);
    if(desired==='water')return water&&(aquaticRace(player.race)||((water.shore||player.race==='toad'||Number(player.boats)>0)&&(!water.saltwater||Number(player.wood)>=water.woodCost)));
    return naturalKind(a,b,player.race)===desired&&naturalAmount(desired,t.saved_kind===desired?t:null,worldDay(),a,b).remaining>0;
   });
   let target=eligible[0];
   if(!['study','water'].includes(desired)&&eligible.length){
    const basic=req.body?.basic===true||(!hunt&&!qualifiedHarvestJob(desired,worker.job,player.race));
    const remaining=t=>naturalAmount(desired,t.saved_kind===desired?t:null,worldDay(),Number(t.x),Number(t.y)).remaining;
    const xp=(await client.query('SELECT xp FROM origins_profession_xp WHERE player_id=$1 AND person_id=$2 AND job=$3',[req.player.id,personId,worker.job])).rows[0]?.xp||0;
    const preferred=basic?5:Math.ceil(15*(1+professionLevel(xp)*.02)*missionRaceFactor(player.race,desired,worker.job));
    target=eligible.find(t=>remaining(t)>=preferred)||eligible.reduce((best,t)=>remaining(t)>remaining(best)?t:best);
   }
   if(!target)throw Object.assign(Error('Aucune parcelle découverte et exploitable pour ce métier. Explore davantage.'),{status:409});
   x=Number(target.x);y=Number(target.y);kind=desired;source=vitalSourceInfo(x,y,player.race);
  }else{
   source=vitalSourceInfo(x,y,player.race);kind=study?'study':(aquaticRace(player.race)&&req.body?.kind==='water'&&source)?'water':naturalKind(x,y,player.race)||(source?'water':null);
   if(study&&!raceTerrainAllowed(player.race,x,y))throw Object.assign(Error('Les recherches se font sur la terre ferme'),{status:400});
   if(!kind)throw Object.assign(Error('Aucune ressource exploitable sur cette parcelle'),{status:400});
  }
  if((await client.query('SELECT 1 FROM origins_equipment WHERE player_id=$1 AND smith_id=$2 AND ready_at IS NOT NULL',[req.player.id,personId])).rowCount)throw Object.assign(Error('Forgeron occupé'),{status:409});
  if((await client.query('SELECT 1 FROM origins_mining WHERE worker_id=$1 AND completed_at IS NULL',[personId])).rowCount)throw Object.assign(Error('Mineur en mission'),{status:409});
 if((await client.query('SELECT 1 FROM origins_smelting WHERE player_id=$1 AND worker_id=$2 AND completed_at IS NULL',[req.player.id,personId])).rowCount)throw Object.assign(Error('Fondeur occupé'),{status:409});
  if((await client.query('SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND scholar_id=$2 AND completed_at IS NULL',[req.player.id,personId])).rowCount)
   throw Object.assign(Error('Cet habitant effectue déjà une recherche à l’atelier'),{status:409});
  const required=WORK_REQUIRED_JOB[kind];
  const basic=!hunt&&['wood','stone','food','water'].includes(kind)&&(req.body?.basic===true||!qualifiedHarvestJob(kind,worker.job,player.race));
  if(!(hunt&&kind==='food'||qualifiedHarvestJob(kind,worker.job,player.race)||basic)||worker.training_until_day)
   throw Object.assign(Error('Il faut un '+required+' ou un spécialiste de ton peuple ayant terminé sa formation'),{status:409});
  const known=await client.query('SELECT 1 FROM origins_discoveries WHERE player_id=$1 AND x=$2 AND y=$3',
    [req.player.id,x,y]);
  if(!known.rowCount)throw Object.assign(Error('Cette parcelle doit être explorée'),{status:403});
  if(kind==='study'){
   const previous=(await client.query('SELECT last_day FROM origins_research_sites WHERE player_id=$1 AND x=$2 AND y=$3',
    [req.player.id,x,y])).rows[0];
   if(previous&&worldDay()<Number(previous.last_day)+2)
    throw Object.assign(Error('Cette parcelle a déjà été étudiée. Nouvelle recherche possible au jour '+(Number(previous.last_day)+2)),{status:409});
  }
  const occupied=await client.query(`SELECT 1 FROM origins_buildings WHERE x=$1 AND y=$2
    UNION ALL SELECT 1 FROM origins_construction_sites WHERE x=$1 AND y=$2 AND completed_at IS NULL`,[x,y]);
  if(occupied.rowCount)throw Object.assign(Error('Un bâtiment ou chantier occupe cette parcelle'),{status:409});
  if(aquaticRace(player.race)&&terrain(x,y)!=='water')throw Object.assign(Error('Les Sirènes récoltent dans l’eau'),{status:400});
  if(kind==='water'&&!source)throw Object.assign(Error('Aucun récif ou point de collecte sur cette parcelle'),{status:400});
  if(kind==='water'&&!aquaticRace(player.race)){
   if(!source.shore&&player.race!=='toad'&&Number(player.boats||0)<1)
    throw Object.assign(Error('Eau profonde : construis une pirogue, ou choisis une rive accessible'),{status:409});
   if(source.saltwater&&Number(player.wood)<source.woodCost)
    throw Object.assign(Error('Il faut '+source.woodCost+' bois pour distiller l’eau de mer'),{status:409});
  }
  const state=(await client.query(`SELECT kind,remaining,updated_day
    FROM origins_natural_harvests WHERE player_id=$1 AND x=$2 AND y=$3`,
    [req.player.id,x,y])).rows[0];
  const available=['water','study'].includes(kind)?{remaining:999}:naturalAmount(kind,state?.kind===kind?state:null,worldDay(),x,y);
  if(!available.remaining)throw Object.assign(Error('Le gisement est épuisé. Attends sa repousse.'),{status:409});
  const orders=(await client.query(`SELECT person_id,x,y FROM origins_work_orders
   WHERE player_id=$1 AND completed_at IS NULL`,[req.player.id])).rows;
  if(orders.some(w=>String(w.person_id)===String(personId)))
   throw Object.assign(Error('Cet habitant est déjà en mission'),{status:409});
  if((await client.query('SELECT 1 FROM origins_construction_sites WHERE player_id=$1 AND worker_id=$2 AND completed_at IS NULL',[req.player.id,personId])).rowCount)
   throw Object.assign(Error('Cet habitant construit actuellement un bâtiment'),{status:409});
  if((await client.query('SELECT 1 FROM origins_expeditions WHERE player_id=$1 AND person_id=$2 AND completed_at IS NULL',[req.player.id,personId])).rowCount)
   throw Object.assign(Error('Cet habitant est actuellement en expédition'),{status:409});
  if((await client.query('SELECT 1 FROM origins_scout_missions WHERE player_id=$1 AND person_id=$2 AND completed_at IS NULL',[req.player.id,personId])).rowCount)
   throw Object.assign(Error('Cet habitant est en mission d’éclaireur'),{status:409});
  if((await client.query("SELECT 1 FROM origins_caravans WHERE sender_id=$1 AND courier_id=$2 AND status<>'completed'",[req.player.id,personId])).rowCount)
   throw Object.assign(Error('Cet habitant transporte des marchandises'),{status:409});
  if(orders.some(w=>Number(w.x)===x&&Number(w.y)===y))
   throw Object.assign(Error('Un autre habitant travaille déjà sur cette parcelle'),{status:409});
  const missionCapacity=workMissionCapacity(await activeWorkshopTechs(client,req.player.id));
  if(orders.length>=missionCapacity)throw Object.assign(Error('Maximum '+missionCapacity+' missions de travail simultanées'),{status:409});
  const resourceKey=kind==='study'?'knowledge':kind;
  const cap=(await playerStorageCaps(client,req.player.id))[resourceKey];
  const stock=Number((await client.query(`SELECT ${resourceKey} AS stock FROM origins_players WHERE id=$1`,
    [req.player.id])).rows[0].stock);
  if(stock>=cap)throw Object.assign(Error('Stockage de ressources plein'),{status:409});
  const xp=(await client.query(`SELECT xp FROM origins_profession_xp
    WHERE person_id=$1 AND player_id=$2 AND job=$3`,[personId,req.player.id,worker.job])).rows[0]?.xp||0;
  const level=professionLevel(xp);
  const distance=Math.max(1,Math.ceil(Math.hypot(x-Number(player.x),y-Number(player.y))));
  const duration=workDuration(kind,level,distance,player.race);
  // Même durée de travail pour la chasse et les récoltes.
  // La spécialisation change le rendement, pas le temps de travail.
  const work=(await client.query(`INSERT INTO origins_work_orders
    (player_id,person_id,x,y,kind,outward_ms,work_ms,return_ms,job)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
    RETURNING id,player_id,person_id,x,y,kind,job,started_at,outward_ms,work_ms,return_ms`,
    [req.player.id,personId,x,y,kind,duration.outward_ms,duration.work_ms,duration.return_ms,basic?'sans métier':worker.job])).rows[0];
  if(kind==='water'&&source.saltwater&&!aquaticRace(player.race))
   await client.query('UPDATE origins_players SET wood=wood-$2 WHERE id=$1',[req.player.id,source.woodCost]);
  await client.query('COMMIT');
  res.status(202).json({ok:true,workOrder:{...work,person_name:worker.name},
    total_ms:duration.outward_ms+duration.work_ms+duration.return_ms,
    waterSource:kind==='water'?source:null,
    message:hunt?'🏹 '+worker.name+' part chasser. Nourriture et expérience au retour.':kind==='study'
      ?'🔬 '+worker.name+' part étudier une parcelle. Le savoir et l’XP de savant arrivent au retour.'
      :kind==='water'?
      aquaticRace(player.race)?worker.name+' part récolter du corail sur le récif.':worker.name+' part collecter l’eau de '+source.label+'. '+(source.saltwater?
       (aquaticRace(player.race)?'Eau filtrée par les Sirènes.':source.woodCost+' bois consommés pour la distillation.'):'Eau douce traitée avant stockage.'):
      worker.name+' part travailler. Les ressources et l’expérience seront gagnées au retour.'});
 }catch(e){
  await client.query('ROLLBACK');
  if(e.code==='23505')return res.status(409).json({error:'Habitant ou parcelle déjà occupé par une mission'});
  if(e.status)return res.status(e.status).json({error:e.message});
  console.error('Mission de récolte V56',e);
  return res.status(500).json({error:'Impossible de lancer la mission de récolte'});
 }finally{client.release()}
});
// Démolition d'un bâtiment appartenant à la tribu, sans effacer l'historique.
app.post('/api/buildings/demolish',auth,throttle('building-demolish',20,60*1000),async(req,res)=>{
 const id=Number(req.body?.id);
 if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Bâtiment invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const building=(await client.query(
   'SELECT id,kind,x,y FROM origins_buildings WHERE id=$1 AND player_id=$2 FOR UPDATE',
   [id,req.player.id])).rows[0];
  if(!building)throw Object.assign(Error('Ce bâtiment ne t’appartient pas ou n’existe plus'),{status:404});
  if(building.kind==='chief')throw Object.assign(Error('Le centre d’une ville ne peut pas être démoli.'),{status:409});
  const busy=(await client.query(
   'SELECT 1 FROM origins_construction_sites WHERE player_id=$1 AND completed_at IS NULL AND (building_id=$2 OR (x=$3 AND y=$4)) LIMIT 1',
   [req.player.id,id,building.x,building.y])).rowCount;
  if(busy)throw Object.assign(Error('Attends la fin du chantier avant de démolir ce bâtiment.'),{status:409});
  const missions=(await client.query(
   'SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND x=$2 AND y=$3 AND completed_at IS NULL LIMIT 1',
   [req.player.id,building.x,building.y])).rowCount;
  if(missions)throw Object.assign(Error('Une mission est en cours sur cette parcelle.'),{status:409});
  // Les habitants deviennent sans logement ; les animaux restent dans la tribu.
  await client.query('UPDATE origins_people SET home_building_id=NULL WHERE player_id=$1 AND home_building_id=$2',[req.player.id,id]);
  await client.query('UPDATE origins_animals SET pen_building_id=NULL WHERE player_id=$1 AND pen_building_id=$2',[req.player.id,id]);
  await client.query('DELETE FROM origins_buildings WHERE id=$1 AND player_id=$2',[id,req.player.id]);
  await client.query('COMMIT');
  res.json({ok:true,id,kind:building.kind,x:building.x,y:building.y,message:'🧱 Bâtiment démoli. Parcelle libérée, habitants et animaux conservés.'});
 }catch(e){
  await client.query('ROLLBACK');
  if(e.status)return res.status(e.status).json({error:e.message});
  console.error('Démolition impossible',e);
  res.status(500).json({error:'Démolition impossible : vérifie les dépendances du bâtiment.'});
 }finally{client.release()}
});

// V60.2 : niveaux persistants avec paiement et contrôle d'appartenance transactionnels.
// Une seule amélioration par bâtiment ; coût et affectation du citoyen dans la même transaction.
app.post('/api/buildings/upgrade',auth,throttle('building-upgrade',30,60*1000),async(req,res)=>{
 const id=Number(req.body?.id);
 if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Bâtiment invalide'});
 await syncVillage(req.player.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const player=(await client.query('SELECT wood,stone,food,knowledge,race,free_construction FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
  if(!player)throw Object.assign(Error('Tribu introuvable'),{status:404});
  const building=(await client.query('SELECT id,kind,x,y,level,rotation FROM origins_buildings WHERE id=$1 AND player_id=$2 FOR UPDATE',
    [id,req.player.id])).rows[0];
  if(!building)throw Object.assign(Error('Bâtiment introuvable dans ta tribu'),{status:404});
  const level=Number(building.level)||1;
  if(!UPGRADE_BUILDINGS.has(building.kind)&&!(player.race==='fairy'&&['pen','port','farm'].includes(building.kind))&&!(player.free_construction&&building.kind==='chief'))throw Object.assign(Error('Amélioration non disponible pour ce type de bâtiment'),{status:409});
  if(level>=5)throw Object.assign(Error('Ce bâtiment est déjà au niveau maximal (5)'),{status:409});
  const ongoing=(await client.query(`SELECT 1 FROM origins_construction_sites
    WHERE player_id=$1 AND x=$2 AND y=$3 AND completed_at IS NULL`,
    [req.player.id,building.x,building.y])).rowCount;
  if(ongoing)throw Object.assign(Error('Un chantier est déjà en cours sur ce bâtiment'),{status:409});
  if(player.free_construction){
   const buildingId=await completeFreeConstruction(client,req.player.id,{...building,buildingId:building.id,level:level+1});
   await client.query('COMMIT');
   return res.json({ok:true,instant:true,buildingId,level:level+1,message:'✅ Bâtiment amélioré au niveau '+(level+1)+'.'});
  }
  const secondary=(await client.query('SELECT id,x,y FROM origins_secondary_cities WHERE player_id=$1',[req.player.id])).rows[0];
  const localCity=secondary&&Math.hypot(building.x-secondary.x,building.y-secondary.y)<=8&&
    Math.hypot(building.x-secondary.x,building.y-secondary.y)<Math.hypot(building.x-req.player.x,building.y-req.player.y)?secondary:null;
  const payer=localCity?(await client.query('SELECT wood,stone,food,knowledge FROM origins_city_economies WHERE city_id=$1 FOR UPDATE',[localCity.id])).rows[0]:player;
  const worker=(await client.query(`SELECT p.id,p.name,p.job FROM origins_people p
    WHERE p.player_id=$1 AND p.secondary_city_id IS NOT DISTINCT FROM $2 AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL
    AND NOT EXISTS (SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_equipment eq WHERE eq.smith_id=p.id AND eq.ready_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_smelting sm WHERE sm.worker_id=p.id AND sm.completed_at IS NULL)
 AND NOT EXISTS (SELECT 1 FROM origins_mining mn WHERE mn.worker_id=p.id AND mn.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_construction_sites c WHERE c.worker_id=p.id AND c.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_expeditions e WHERE e.person_id=p.id AND e.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_scout_missions sc WHERE sc.person_id=p.id AND sc.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_caravans cv WHERE cv.courier_id=p.id AND cv.status<>'completed')
    AND NOT EXISTS (SELECT 1 FROM origins_workshop_research wr WHERE wr.scholar_id=p.id AND wr.completed_at IS NULL)
    ORDER BY CASE WHEN p.job='sans métier' THEN 0 ELSE 1 END,p.id LIMIT 1 FOR UPDATE OF p`,
    [req.player.id,localCity?.id||null])).rows[0];
  if(!worker)throw Object.assign(Error('Aucun citoyen adulte disponible pour améliorer ce bâtiment'),{status:409});
  const cost=buildingUpgradeCost(building.kind,level);
  if(building.kind==='chief'){for(const [material,amount] of Object.entries(CHIEF_TRADE_COSTS[player.race][level])){const spent=await client.query('UPDATE origins_rare_inventory SET quantity=quantity-$3 WHERE player_id=$1 AND kind=$2 AND quantity >= $3',[req.player.id,material,amount]);if(!spent.rowCount)throw Object.assign(Error('Ressource rare insuffisante : '+material+' (besoin de '+amount+')'),{status:409});cost[material]=amount;}}
  for(const key of ['wood','stone','food','knowledge'])if(Number(payer[key]||0)<cost[key])
   throw Object.assign(Error('Ressources insuffisantes : '+cost.wood+' bois, '+cost.stone+
     ' pierre, '+cost.food+' nourriture, '+cost.knowledge+' savoir'),{status:409});
  const durationMs=Math.round(upgradeDurationMs(building.kind,level)*racialFactor(player.race,'build')*((await activeWorkshopTechs(client,req.player.id)).has('rare_ant_chitin')?.9:1));
  const table=localCity?'origins_city_economies':'origins_players',key=localCity?'city_id':'id';
  await client.query('UPDATE '+table+' SET wood=wood-$2,stone=stone-$3,food=food-$4,knowledge=knowledge-$5 WHERE '+key+'=$1',
    [localCity?localCity.id:req.player.id,cost.wood,cost.stone,cost.food,cost.knowledge]);
  const site=(await client.query(`INSERT INTO origins_construction_sites
    (player_id,x,y,kind,duration_ms,worker_id,building_id,upgrade_to_level,rotation)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
    RETURNING id,kind,x,y,started_at,duration_ms,worker_id,building_id,upgrade_to_level`,
    [req.player.id,building.x,building.y,building.kind,durationMs,worker.id,building.id,level+1,building.rotation])).rows[0];
  await client.query('COMMIT');
  res.status(202).json({ok:true,site:{...site,worker_name:worker.name},cost,durationMs,
    message:'🏗️ Amélioration lancée : niveau '+(level+1)+' dans '+Math.ceil(durationMs/60000)+' min. Bâtisseur : '+worker.name});
 }catch(e){await client.query('ROLLBACK');
   if(e.status)return res.status(e.status).json({error:e.message});
   console.error('Échec du chantier d’amélioration',e);
   res.status(500).json({error:'Impossible de lancer cette amélioration'});
 }finally{client.release()}
});

app.post('/api/build',auth,throttle('build',60,60*1000),async(req,res)=>{
  const x=req.body?.x,y=req.body?.y,kind=req.body?.kind,cost=COSTS[kind];
  const rotation=req.body?.rotation??0;
  if(!validBuildingRotation(rotation))return res.status(400).json({error:'Orientation invalide'});
  if(TOAD_BUILDINGS[kind]&&req.player.race!=='toad')return res.status(403).json({error:'Bâtiment réservé aux Hommes-crapauds'});
  if(!validateCoord(x,y)||!Object.prototype.hasOwnProperty.call(COSTS,kind))return res.status(400).json({error:'Bâtiment ou emplacement invalide'});
  if(!raceTerrainAllowed(req.player.race,x,y))return res.status(400).json({error:aquaticRace(req.player.race)?'Les Sirènes construisent uniquement dans l’eau':'Construction impossible sur eau : place le port sur la côte'});
  if(kind==='rain_collector'&&aquaticRace(req.player.race))return res.status(400).json({error:'Les Sirènes récoltent du corail, pas de l’eau de pluie.'});
  if(!aquaticRace(req.player.race)&&kind==='rabbit_trap' && !['forest','grass'].includes(terrain(x,y)))return res.status(400).json({error:'Le piège à lapin doit être posé dans une forêt ou une plaine'});
  if(!aquaticRace(req.player.race)&&kind==='port' && ![[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>validateCoord(x+dx,y+dy)&&terrain(x+dx,y+dy)==='water'))return res.status(400).json({error:'Le port doit être placé sur une terre adjacente à la mer'});
  await syncVillage(req.player.id);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    // Verrou global : deux joueurs ne peuvent pas placer simultanément des bâtiments qui se touchent.
    await client.query('SELECT pg_advisory_xact_lock(511303)');
    const player=(await client.query('SELECT wood,stone,food,race,free_construction FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
    if(!player)throw Object.assign(Error('Tribu introuvable'),{status:404});
    if(!player.free_construction)await requireDiscoveredTech(client,req.player.id,kind,kind==='rain_collector'?{rain_collector:'pottery'}:BUILDING_RESEARCH);
    const explored=await client.query('SELECT 1 FROM origins_discoveries WHERE player_id=$1 AND x=$2 AND y=$3',[req.player.id,x,y]);
    if(!explored.rowCount)throw Object.assign(new Error('Terrain non découvert'),{status:403});
    if(kind==='rabbit_trap'||kind==='pen'||kind==='rain_collector'||kind==='library'){
      const countBuildings=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_buildings WHERE player_id=$1 AND kind=$2',[req.player.id,kind])).rows[0].n);
      const countSites=Number((await client.query('SELECT COUNT(*)::int AS n FROM origins_construction_sites WHERE player_id=$1 AND kind=$2 AND completed_at IS NULL',[req.player.id,kind])).rows[0].n);
      if(countBuildings+countSites>=(['rain_collector','library'].includes(kind)?3:10))throw Object.assign(Error(kind==='library'?'Maximum trois bibliothèques par ville':kind==='rain_collector'?'Maximum trois récupérateurs de pluie par tribu':'Maximum dix constructions de ce type par tribu'),{status:409});
    }
    if((await client.query(`SELECT 1 FROM origins_players WHERE id<>$1 AND (x-$2)*(x-$2)+(y-$3)*(y-$3)<=16 LIMIT 1`,[req.player.id,x,y])).rowCount)throw Object.assign(Error('Territoire protégé d’une autre civilisation'),{status:409});
    const occupied=await client.query(`SELECT 1 FROM origins_buildings WHERE x=$1 AND y=$2
      UNION ALL SELECT 1 FROM origins_construction_sites WHERE x=$1 AND y=$2 AND completed_at IS NULL`,[x,y]);
    if(occupied.rowCount)throw Object.assign(new Error('Parcelle occupée par un bâtiment ou un chantier'),{status:409});
    if((await client.query('SELECT 1 FROM origins_work_orders WHERE x=$1 AND y=$2 AND completed_at IS NULL',[x,y])).rowCount)
      throw Object.assign(Error('Une mission de récolte est en cours sur cette parcelle'),{status:409});
    const near=await client.query(`SELECT b.x,b.y,b.kind,p.race,b.rotation
      FROM origins_buildings b JOIN origins_players p ON p.id=b.player_id
      WHERE ABS(b.x-$1)<=8 AND ABS(b.y-$2)<=6
      UNION ALL SELECT c.x,c.y,c.kind,p.race,c.rotation
      FROM origins_construction_sites c JOIN origins_players p ON p.id=c.player_id
      WHERE c.completed_at IS NULL AND ABS(c.x-$1)<=8 AND ABS(c.y-$2)<=6`,[x,y]);
    const newBuilding={x,y,kind,race:player.race,rotation};
    if(near.rows.some(b=>buildingsOverlap(newBuilding,b)))
      throw Object.assign(new Error('Emprise du bâtiment en conflit avec une autre construction : déplace d’une case.'),{status:409});
    if(player.free_construction){
      const buildingId=await completeFreeConstruction(client,req.player.id,{kind,x,y,rotation});
      await client.query('COMMIT');
      return res.status(201).json({ok:true,instant:true,buildingId,duration_ms:0});
    }
    const secondary=(await client.query('SELECT id,x,y FROM origins_secondary_cities WHERE player_id=$1',[req.player.id])).rows[0];
    const localCity=secondary&&Math.hypot(x-secondary.x,y-secondary.y)<=8&&Math.hypot(x-secondary.x,y-secondary.y)<Math.hypot(x-req.player.x,y-req.player.y)?secondary:null;
    const payer=localCity?(await client.query('SELECT wood,stone,food FROM origins_city_economies WHERE city_id=$1 FOR UPDATE',[localCity.id])).rows[0]:player;
    if(payer.wood<cost.wood||payer.stone<cost.stone||payer.food<cost.food)throw Object.assign(new Error('Ressources insuffisantes : '+cost.wood+' bois, '+cost.stone+' pierre, '+cost.food+' nourriture'),{status:409});
    // Un citoyen adulte, en santé, hors formation et sans mission devient bâtisseur.
    // Priorité aux sans-métier afin de préserver les spécialistes du village.
    const builder=(await client.query(`SELECT p.id,p.name,p.job FROM origins_people p
      WHERE p.player_id=$1 AND p.secondary_city_id IS NOT DISTINCT FROM $2 AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL
      AND NOT EXISTS (SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_equipment eq WHERE eq.smith_id=p.id AND eq.ready_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM origins_smelting sm WHERE sm.worker_id=p.id AND sm.completed_at IS NULL)
 AND NOT EXISTS (SELECT 1 FROM origins_mining mn WHERE mn.worker_id=p.id AND mn.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_construction_sites c WHERE c.worker_id=p.id AND c.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_expeditions e WHERE e.person_id=p.id AND e.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_scout_missions s WHERE s.person_id=p.id AND s.completed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM origins_caravans v WHERE v.courier_id=p.id AND v.status<>'completed')
      ORDER BY CASE WHEN p.job='sans métier' THEN 0 ELSE 1 END,p.id LIMIT 1 FOR UPDATE OF p`,
      [req.player.id,localCity?.id||null])).rows[0];
    if(!builder)throw Object.assign(Error('Tous les citoyens adultes sont occupés. Attends un retour de mission ou la fin d’un chantier avant de construire.'),{status:409});
    if(localCity)await client.query('UPDATE origins_city_economies SET wood=wood-$2,stone=stone-$3,food=food-$4 WHERE city_id=$1',[localCity.id,cost.wood,cost.stone,cost.food]);
    else await client.query('UPDATE origins_players SET wood=wood-$2,stone=stone-$3,food=food-$4 WHERE id=$1',[req.player.id,cost.wood,cost.stone,cost.food]);
    const durationMs=Math.round(constructionDurationMs(kind)*racialFactor(player.race,'build')*((await activeWorkshopTechs(client,req.player.id)).has('rare_ant_chitin')?.9:1));
    const construction=(await client.query(`INSERT INTO origins_construction_sites(player_id,x,y,kind,duration_ms,worker_id,rotation)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,x,y,kind,started_at,duration_ms,worker_id,rotation`,
      [req.player.id,x,y,kind,durationMs,builder.id,rotation])).rows[0];
    await client.query('COMMIT');
    res.status(201).json({construction:{...construction,worker_name:builder.name},cost,duration_ms:durationMs,
      message:builder.name+' s’occupe de la construction. Ses autres activités reprennent à la fin du chantier.'});
  }catch(e){await client.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({error:'Parcelle occupée'});if(e.status)return res.status(e.status).json({error:e.message});throw e}
  finally{client.release()}
});
app.post(['/api/buildings/rotate','/api/buildings/rotate-palisade'],auth,(req,res)=>res.status(409).json({error:'L’orientation se choisit uniquement avant de confirmer la construction.'}));
app.use((err,req,res,next)=>{
 const code=Number(err?.status);
 const status=Number.isInteger(code)&&code>=400&&code<500?code:500;
 if(status===500)console.error('API error:',err);
 if(res.headersSent)return next(err);
 res.status(status).json({error:status===500?'Erreur interne':String(err?.message||'Requête invalide')});
});

// Mise à zéro volontaire et idempotente du monde, activée uniquement
// par METROPOLIS_RESET_ONCE sur Render. Le journal reste après TRUNCATE,
// empêchant tout effacement lors des futurs redémarrages.
async function applyOneTimeWorldReset(){
  let resetId='full-accounts-reset-20261205-v108-biomes'; // Legacy one-time reset; journal prevents repeats.
  let preserveAdmins=false;
  if(!resetId)return;
  if(!/^[A-Za-z0-9._-]{8,100}$/.test(resetId))throw new Error('METROPOLIS_RESET_ONCE invalide');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query(`CREATE TABLE IF NOT EXISTS metropolis_reset_journal (
      reset_id VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await client.query(`CREATE TABLE IF NOT EXISTS metropolis_world_meta (
      id INTEGER PRIMARY KEY CHECK(id=1), started_at TIMESTAMPTZ NOT NULL
    )`);
    await client.query('SELECT pg_advisory_xact_lock(51003151)');
    await client.query(`CREATE TABLE IF NOT EXISTS metropolis_pending_reset(id INTEGER PRIMARY KEY CHECK(id=1),reset_id TEXT NOT NULL,preserve_admins BOOLEAN NOT NULL,requested_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const pending=(await client.query('SELECT * FROM metropolis_pending_reset WHERE id=1 FOR UPDATE')).rows[0];
    if(pending){resetId=pending.reset_id;preserveAdmins=pending.preserve_admins;}
    const prior=await client.query('SELECT 1 FROM metropolis_reset_journal WHERE reset_id=$1',[resetId]);
    if(!prior.rowCount){
      await archiveAnalytics(client,resetId);
      const rows=await client.query(`SELECT tablename FROM pg_tables
        WHERE schemaname='public' AND left(tablename,8)='origins_'
        ORDER BY tablename`);
      const names=rows.rows.map(r=>r.tablename);
      if(names.some(v=>!/^origins_[a-z0-9_]+$/.test(v)))throw new Error('Nom de table inattendu');
      if(names.length){
        const list=names.map(n=>`public."${n}"`).join(',');
        if(preserveAdmins)await client.query("CREATE TEMP TABLE reset_admin_accounts ON COMMIT DROP AS SELECT email,password_hash,role,created_at FROM origins_accounts WHERE role='admin'");
        await client.query(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
        if(preserveAdmins)await client.query("INSERT INTO origins_accounts(email,password_hash,role,created_at) SELECT email,password_hash,role,created_at FROM reset_admin_accounts ON CONFLICT(email) DO NOTHING");
      }
      await client.query('INSERT INTO metropolis_reset_journal(reset_id) VALUES($1)',[resetId]);
      await client.query(`INSERT INTO metropolis_world_meta(id,started_at) VALUES(1,now())
        ON CONFLICT(id) DO UPDATE SET started_at=excluded.started_at`);
      console.log('METROPOLIS: remise a zero du monde terminee (une seule fois).');
    }else console.log('METROPOLIS: remise a zero deja appliquee, progression conservee.');
    if(pending)await client.query('DELETE FROM metropolis_pending_reset WHERE id=1');
    await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK');throw e}
  finally{client.release()}
}

// Le calendrier persiste en base, indépendamment des redéploiements.
// En l'absence de reset, conserver l'époque historique existante.
async function loadWorldEpoch(){
  await pool.query(`CREATE TABLE IF NOT EXISTS metropolis_world_meta (
    id INTEGER PRIMARY KEY CHECK(id=1), started_at TIMESTAMPTZ NOT NULL
  )`);
  await pool.query(`INSERT INTO metropolis_world_meta(id,started_at)
    VALUES(1,to_timestamp($1::double precision / 1000.0))
    ON CONFLICT(id) DO NOTHING`,[EPOCH]);
  const result=await pool.query('SELECT started_at FROM metropolis_world_meta WHERE id=1');
  const started=Date.parse(result.rows[0]?.started_at);
  if(!Number.isFinite(started))throw new Error('Date de depart du monde invalide');
  EPOCH=started;
}

// Passage V51.3 : les anciens modèles occupaient plusieurs parcelles, mais les
// anciennes sauvegardes autorisaient les constructions adjacentes.
// Révéler un petit périmètre bâtissable puis déplacer uniquement les bâtiments
// déjà superposés, sans toucher à leurs IDs, coûts, propriétaires ni habitants.
async function migrateExistingBuildingClearances(){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(511303)');
  await client.query(`CREATE TABLE IF NOT EXISTS metropolis_layout_migrations(
    migration_id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  if((await client.query("SELECT 1 FROM metropolis_layout_migrations WHERE migration_id='v51.3-footprints'")).rowCount){
   await client.query('COMMIT');return;
  }
  // La découverte initiale passe de 21 à 81 parcelles pour qu'une hutte
  // tienne à côté de la grande maison du chef sans empiéter dessus.
  await client.query(`INSERT INTO origins_discoveries(player_id,x,y)
   SELECT p.id,p.x+dx,p.y+dy FROM origins_players p
   CROSS JOIN generate_series(-5,5) AS dx
   CROSS JOIN generate_series(-5,5) AS dy
   WHERE dx*dx+dy*dy<=25 AND p.x+dx BETWEEN 0 AND ${WORLD-1} AND p.y+dy BETWEEN 0 AND ${WORLD-1}
   ON CONFLICT DO NOTHING`);
  const result=await client.query(`SELECT b.id,b.player_id,b.kind,b.x,b.y,p.race
    FROM origins_buildings b JOIN origins_players p ON p.id=b.player_id
    ORDER BY CASE WHEN b.kind='chief' THEN 0 ELSE 1 END,b.id
    FOR UPDATE OF b`);
  const original=result.rows,placed=[],occupied=new Set(original.map(b=>b.x+','+b.y));
  let moved=0;
  for(const b of original){
   if(!placed.some(other=>buildingsOverlap(b,other))){placed.push(b);continue;}
   const cells=(await client.query('SELECT x,y FROM origins_discoveries WHERE player_id=$1',[b.player_id])).rows;
   cells.sort((a,c)=>((a.x-b.x)**2+(a.y-b.y)**2)-((c.x-b.x)**2+(c.y-b.y)**2));
   const possible=cells.find(c=>{
    if(occupied.has(c.x+','+c.y)||terrain(c.x,c.y)==='water')return false;
    if(b.kind==='rabbit_trap'&&!['forest','grass'].includes(terrain(c.x,c.y)))return false;
    if(b.kind==='port'&&![[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>validateCoord(c.x+dx,c.y+dy)&&terrain(c.x+dx,c.y+dy)==='water'))return false;
    return !placed.some(other=>buildingsOverlap({...b,x:c.x,y:c.y},other));
   });
   if(!possible)throw new Error('Impossible de repositionner le bâtiment n°'+b.id+' : espace découvert insuffisant');
   occupied.delete(b.x+','+b.y);occupied.add(possible.x+','+possible.y);
   await client.query('UPDATE origins_buildings SET x=$2,y=$3 WHERE id=$1',[b.id,possible.x,possible.y]);
   placed.push({...b,x:possible.x,y:possible.y});moved++;
  }
  await client.query("INSERT INTO metropolis_layout_migrations(migration_id) VALUES('v51.3-footprints')");
  await client.query('COMMIT');
  console.log('METROPOLIS V51.3: espaces de construction corrigés, '+moved+' bâtiment(s) repositionné(s).');
 }catch(e){await client.query('ROLLBACK');throw e}
 finally{client.release()}
}

await applyOneTimeWorldReset();
await loadWorldEpoch();
await pool.query("ALTER TABLE metropolis_world_meta ADD COLUMN IF NOT EXISTS timing jsonb NOT NULL DEFAULT '{}'::jsonb");
const persistedTiming=(await pool.query('SELECT timing FROM metropolis_world_meta WHERE id=1')).rows[0].timing;
timing={...defaultTiming,...persistedTiming};DAY_MS=timing.dayMinutes*60000;
app.get('/api/admin/timing',adminAuth,(req,res)=>res.json({timing,defaults:defaultTiming}));
app.post('/api/admin/timing',adminAuth,throttle('admin-timing',10,60000),async(req,res)=>{
 const next={};for(const key of Object.keys(defaultTiming)){const n=req.body?.[key];const min=key==='dayMinutes'?1:.1,max=key==='dayMinutes'?1440:10;if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)return res.status(400).json({error:'Valeur invalide : '+key});next[key]=n;}
 const c=await pool.connect();try{await c.query('BEGIN');await c.query('SELECT id FROM metropolis_world_meta WHERE id=1 FOR UPDATE');const now=Date.now(),nextMs=next.dayMinutes*60000,newEpoch=Math.round(now-(now-EPOCH)/DAY_MS*nextMs);await c.query('UPDATE metropolis_world_meta SET timing=$1::jsonb,started_at=to_timestamp($2::double precision/1000) WHERE id=1',[JSON.stringify(next),newEpoch]);await c.query('INSERT INTO origins_admin_audit(admin_account_id,action,details) VALUES($1,$2,$3::jsonb)',[req.account.id,'world_timing',JSON.stringify({before:timing,after:next})]);await c.query('COMMIT');EPOCH=newEpoch;DAY_MS=nextMs;timing=next;res.json({timing,defaults:defaultTiming});}catch(e){await c.query('ROLLBACK');console.error('admin timing',e);res.status(500).json({error:'Modification impossible'});}finally{c.release();}
});
await pool.query('ALTER TABLE metropolis_world_meta ADD COLUMN IF NOT EXISTS world_size INTEGER NOT NULL DEFAULT 2048');
// Base neuve : la table des tribus n'existe pas encore à ce stade du démarrage.
if(!(await pool.query("SELECT to_regclass('origins_players') AS t")).rows[0].t)await pool.query('UPDATE metropolis_world_meta SET world_size=$1 WHERE id=1',[NEW_WORLD]);
else await pool.query('UPDATE metropolis_world_meta SET world_size=$1 WHERE id=1 AND NOT EXISTS(SELECT 1 FROM origins_players)',[NEW_WORLD]);
WORLD=Number((await pool.query('SELECT world_size FROM metropolis_world_meta WHERE id=1')).rows[0].world_size);
app.post('/api/admin/world/reset',adminAuth,throttle('world-reset',3,60000),async(req,res)=>{
 if(req.body?.confirmation!=='REINITIALISER LE MONDE'||typeof req.body?.preserveAdmins!=='boolean'||req.body?.acknowledged!==true)return res.status(400).json({error:'Confirmation complète obligatoire.'});
 if(!req.body.preserveAdmins&&!(ADMIN_EMAIL&&emailOk(ADMIN_EMAIL)&&passwordOk(ADMIN_PASSWORD)))return res.status(409).json({error:'Conserve les administrateurs : aucun compte administrateur de secours configuré.'});
 const resetId='admin-reset-'+crypto.randomUUID();
 const result=await pool.query('INSERT INTO metropolis_pending_reset(id,reset_id,preserve_admins) VALUES(1,$1,$2) ON CONFLICT(id) DO NOTHING RETURNING reset_id',[resetId,req.body.preserveAdmins]);
 if(!result.rowCount)return res.status(409).json({error:'Une remise à zéro est déjà programmée.'});
 res.status(202).json({ok:true,message:'Remise à zéro enregistrée. Elle sera appliquée au prochain démarrage du serveur.',resetId});
 res.once('finish',()=>setTimeout(()=>process.exit(0),1000));
});


// Tutoriel : progression persistante et récompenses calculées exclusivement au serveur.
const tutorialSteps=[
 {id:'welcome',reward:{food:10}},
 {id:'water_recruit',citizen:'water',reward:{water:25,food:10}},
 {id:'people',reward:{knowledge:12,stone:4}},
 {id:'water',reward:{water:25},sql:"SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND kind='water' AND completed_at IS NOT NULL AND gained>0"},
 {id:'explore',citizen:'wood',sql:"SELECT 1 FROM origins_expeditions WHERE player_id=$1 AND completed_at IS NOT NULL"},
 {id:'wood',reward:{wood:25},sql:"SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND kind='wood' AND completed_at IS NOT NULL AND gained>0"},
 {id:'stone_recruit',citizen:'stone'},
 {id:'stone',reward:{stone:20},sql:"SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND kind='stone' AND completed_at IS NOT NULL AND gained>0"},
 {id:'hut',reward:{wood:30},sql:"SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='hut'"},
 {id:'housing',reward:{food:20},sql:"SELECT 1 FROM origins_people WHERE player_id=$1 AND health>0 AND home_building_id IS NOT NULL"},
 {id:'food',reward:{food:25},sql:"SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND kind='food' AND completed_at IS NOT NULL AND gained>0"},
 {id:'pottery',reward:{knowledge:20},sql:"SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND tech_id='pottery' AND completed_at IS NOT NULL"},
 {id:'storage',reward:{wood:20,stone:15},sql:"SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='store'"},
 {id:'training',reward:{food:15},waterWorker:true},
 {id:'specialwater',reward:{wood:25,stone:25,knowledge:15},sql:"SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND kind='water' AND completed_at IS NOT NULL AND gained>0",waterMission:true}
];
async function tutorialState(client,id){
 const claims=(await client.query('SELECT step_id, citizen_id FROM origins_tutorial_claims WHERE player_id=$1',[id])).rows;
 const claimed=new Set(claims.map(x=>x.step_id));
 const step=tutorialSteps.find(x=>!claimed.has(x.id));
 let ready=Boolean(step);
 if(step?.sql)ready=(await client.query(step.sql+' LIMIT 1',[id])).rowCount>0;
 if(step?.waterWorker||step?.waterMission){const race=(await client.query('SELECT race FROM origins_players WHERE id=$1',[id])).rows[0].race;const job=racialJob(race,'porteur d’eau');ready=(await client.query(step.waterWorker?"SELECT 1 FROM origins_people WHERE player_id=$1 AND health>0 AND job=$2 AND training_until_day IS NULL LIMIT 1":"SELECT 1 FROM origins_work_orders WHERE player_id=$1 AND kind='water' AND job=$2 AND completed_at IS NOT NULL AND gained>0 LIMIT 1",[id,job])).rowCount>0;}
 if(step?.id==='housing'){
  const recruit=claims.find(x=>x.step_id==='explore')?.citizen_id;
  if(recruit){
   const person=(await client.query('SELECT health,home_building_id FROM origins_people WHERE id=$1 AND player_id=$2',[recruit,id])).rows[0];
   if(person&&Number(person.health)>0)ready=Boolean(person.home_building_id);
  }
 }
 return {claimed:[...claimed],current:step?.id||null,ready,total:tutorialSteps.length};
}
function tutorialMain(req){return !req.account||String(req.account.player_id)===String(req.player.id)}
app.get('/api/tutorial',auth,throttle('tutorial-read',60,60000),async(req,res)=>{
 if(!tutorialMain(req))return res.json({disabled:true});
 res.json(await tutorialState(pool,req.player.id));
});
app.post('/api/tutorial/claim',auth,throttle('tutorial-claim',30,60000),async(req,res)=>{
 if(!tutorialMain(req))return res.status(403).json({error:'Le tutoriel est réservé au village principal.'});
 const id=req.player.id;
 await syncVillage(id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owner=(await client.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
  const state=await tutorialState(client,id);
  if(!state.ready||state.current!==req.body?.step)throw Object.assign(Error('Termine la mission avant de récupérer la récompense.'),{status:409});
  const step=tutorialSteps.find(x=>x.id===state.current);
  const caps=await playerStorageCaps(client,id);
  const granted={};let citizen=null;
  for(const [key,amount] of Object.entries(step.reward||{})){
   const actual=Math.min(amount,Math.max(0,Number(caps[key]||0)-Number(owner[key]||0)));
   if(actual>0)await client.query('UPDATE origins_players SET '+key+'='+key+'+$2 WHERE id=$1',[id,actual]);
   granted[key]=actual;
  }
  if(step.citizen){
   const sex=step.citizen==='water'?'F':'M';
   const recruitJobs={water:'porteur d’eau',wood:'bûcheron',stone:'tailleur de pierre'};
   const recruitIcons={water:'💧',wood:'🪓',stone:'🪨'};
   const job=racialJob(owner.race,recruitJobs[step.citizen]);
   const names=citizenNames(owner.race,sex,ARRIVAL_NAMES);
   const used=new Set((await client.query('SELECT name FROM origins_people WHERE player_id=$1',[id])).rows.map(x=>x.name));
   const unused=names.filter(n=>!used.has(n)),choices=unused.length?unused:names;
   const name=choices[crypto.randomInt(choices.length)];
   citizen=(await client.query("INSERT INTO origins_people(player_id,name,age,job,born_day,aged_at_day,sex,health,hunger,thirst,energy) VALUES($1,$2,24,$3,$4,$4,$5,100,100,100,100) RETURNING id,name,job",[id,name,job,worldDay(),sex])).rows[0];
   await autoHouseCitizens(client,id);
   await client.query("INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,'tutorial',$2,$3)",[id,recruitIcons[step.citizen]+' '+name+' rejoint ta tribu comme '+citizen.job+' !',worldDay()]);
  }
  await client.query('INSERT INTO origins_tutorial_claims(player_id,step_id,citizen_id) VALUES($1,$2,$3)',[id,step.id,citizen?.id||null]);
  const next=await tutorialState(client,id);
  await client.query('COMMIT');
  res.json({...next,granted,citizen});
 }catch(e){await client.query('ROLLBACK');if(e.status)return res.status(e.status).json({error:e.message});throw e}finally{client.release()}
});

await init();
await preserveExistingShorelines();
await pool.query(`CREATE TABLE IF NOT EXISTS origins_tutorial_claims(player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,step_id TEXT NOT NULL,citizen_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL,claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(player_id,step_id))`);
await installEquipment({app,pool,auth,throttle,worldDay,playerStorageCaps});
await installPremium({app,pool,accountAuth,adminAuth,throttle,playerStorageCaps,villagePopulationCap,worldDay,RACIAL_MATERIALS,finishConstructions,finishWorkshopResearch,syncVillage});
await initializeCities(pool);
await migrateExistingBuildingClearances();
installCityEconomyRoutes(app,{pool,auth,throttle,worldDay,syncVillage});
const botEngine=await installBotEngine({worldSize:WORLD,app,pool,adminAuth,worldDay,syncVillage,createStartingTribe,races:RACES,names:RACIAL_NAMES,arrivalNames:ARRIVAL_NAMES,terrain, raceTerrainAllowed,waterSourceInfo,costs:COSTS,crops:BASIC_CROPS,myconidCrops:MYCONID_CROPS,season,port:PORT,secret:internalBotSecret});
await installMarket({app,pool,auth,throttle,playerStorageCaps,syncVillage,worldDay});
app.get('/api/leaderboard',auth,throttle('leaderboard',30,60000),async(req,res)=>{
 const category=String(req.query.category||'global');
 const sorts={global:'global_score',population:'population',technology:'technology',exploration:'exploration',military:'victories',pvp:'pvp',barbarian:'barbarian',npc:'npc'};
 if(!Object.hasOwn(sorts,category))return res.status(400).json({error:'Classement inconnu'});
 const metric=sorts[category];
 const rows=(await pool.query(`WITH membership AS (SELECT p.id,COALESCE(a.player_id,p.id) AS civilization FROM origins_players p LEFT JOIN origins_account_villages v ON v.village_id=p.id LEFT JOIN origins_accounts a ON a.id=v.account_id WHERE NOT p.admin_test),
 population AS (SELECT m.civilization AS player_id,count(*)::int AS n FROM origins_people p JOIN membership m ON m.id=p.player_id WHERE health>0 GROUP BY m.civilization),
 technology AS (SELECT m.civilization AS player_id,count(DISTINCT tech_id)::int AS n FROM origins_workshop_research t JOIN membership m ON m.id=t.player_id WHERE completed_at IS NOT NULL GROUP BY m.civilization),
 exploration AS (SELECT m.civilization AS player_id,count(DISTINCT (d.x,d.y))::int AS n FROM origins_discoveries d JOIN membership m ON m.id=d.player_id GROUP BY m.civilization),
 combat AS (SELECT m.civilization AS winner_id,count(*)::int AS n,count(*) FILTER(WHERE opponent_kind='player')::int AS pvp,count(*) FILTER(WHERE opponent_kind='barbarian')::int AS barbarian,count(*) FILTER(WHERE opponent_kind='npc')::int AS npc FROM origins_combat_victories c JOIN membership m ON m.id=c.winner_id GROUP BY m.civilization),
 scores AS (SELECT p.id,p.name,p.race,EXISTS(SELECT 1 FROM origins_bots b WHERE b.player_id=p.id) AS bot,
 COALESCE(pop.n,0) AS population,COALESCE(t.n,0) AS technology,COALESCE(e.n,0) AS exploration,COALESCE(c.n,0) AS victories,COALESCE(c.pvp,0) AS pvp,COALESCE(c.barbarian,0) AS barbarian,COALESCE(c.npc,0) AS npc
 FROM origins_players p LEFT JOIN population pop ON pop.player_id=p.id LEFT JOIN technology t ON t.player_id=p.id LEFT JOIN exploration e ON e.player_id=p.id LEFT JOIN combat c ON c.winner_id=p.id WHERE NOT p.admin_test AND p.id IN (SELECT civilization FROM membership)),
 normalized AS (SELECT *,COALESCE(250.0*population/NULLIF(MAX(population) OVER(),0),0) AS population_points,COALESCE(250.0*technology/NULLIF(MAX(technology) OVER(),0),0) AS technology_points,COALESCE(250.0*exploration/NULLIF(MAX(exploration) OVER(),0),0) AS exploration_points,COALESCE(250.0*victories/NULLIF(MAX(victories) OVER(),0),0) AS military_points FROM scores),
 combined AS (SELECT *,ROUND(population_points+technology_points+exploration_points+military_points,2) AS global_score FROM normalized),
 ranked AS (SELECT *,RANK() OVER(ORDER BY ${metric} DESC)::int AS rank FROM combined)
 SELECT * FROM ranked ORDER BY rank,id`)).rows;
 const mine=rows.find(p=>String(p.id)===String(req.player.admin_test?req.player.id:(req.account?.player_id||req.player.id)))||null;
 res.json({category,metric,total:rows.length,mine,rows:rows.slice(0,100)});
});

const military=await installMilitary({app,pool,auth,throttle,worldDay,terrain:biome,validateCoord,playerStorageCaps});
const territories=await installTerritories({worldSize:WORLD,app,pool,auth,throttle,worldDay,worldClock,biome,raceTerrainAllowed,playerStorageCaps});
const analytics=await installAnalytics({app,pool,adminAuth,worldDay});
await installPlayerProfiles({app,pool,auth,throttle,worldDay});
await installDailyQuests({app,pool,auth,throttle,syncVillage,playerStorageCaps});
let worldAtlasSvg=null;
app.get('/api/world-atlas.svg',(req,res)=>{if(!worldAtlasSvg){const colors={water:'#294b67',grass:'#78965a',drygrass:'#a5a064',forest:'#426940',pine:'#43605a',rainforest:'#365a3e',scrub:'#71845b',enchanted:'#78648b',rock:'#89847b',highland:'#777d79',snowrock:'#c4ced0',tundra:'#aebfba',desert:'#c3a36a',marsh:'#637d63'};const step=WORLD/256;let svg='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256" shape-rendering="crispEdges">';for(let y=0;y<256;y++){let start=0,last=biome(0,y*step);for(let x=1;x<=256;x++){const next=x===256?null:biome(x*step,y*step);if(next!==last){svg+='<rect x="'+start+'" y="'+y+'" width="'+(x-start)+'" height="1" fill="'+(colors[last]||colors.grass)+'"/>';start=x;last=next}}}worldAtlasSvg=svg+'</svg>'}res.type('image/svg+xml').set('Cache-Control','no-store').send(worldAtlasSvg)});
const pushEngine=await installPush({app,pool,auth,throttle,syncVillage});
app.listen(PORT,'0.0.0.0',()=>{pushEngine.start();console.log('Origins MMO alpha listening on '+PORT);botEngine.start();military.start();analytics.start();territories.start();});
