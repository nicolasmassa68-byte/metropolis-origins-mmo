import {garrisonEquipment,EQUIPMENT,QUALITY} from './equipment.js';
// Persistent unit roster; legacy soldier totals remain compatible.
const unit=(id,name,icon,level,attack,defense,life,speed,range,wood,stone,food,minutes,tech=null,gear=null,race=null)=>({id,name,icon,level,attack,defense,life,speed,range,cost:{wood,stone,food},minutes,tech,gear,race});
export const MILITARY_UNITS=[
 unit('warrior','Guerrier','⚔️',1,2,2,100,2,1,5,3,8,5),
 unit('spearman','Lancier','🗡️',1,3,2,95,2,1,8,5,9,6,'equipment_stone_spear'),
 unit('archer','Archer','🏹',2,4,1,75,2,4,12,4,10,7,'equipment_bow','bow'),
 unit('heavy','Fantassin lourd','🛡️',3,3,5,150,1,1,12,18,14,10,'equipment_shield','shield'),
 unit('cavalry','Cavalier','🐎',3,5,2,115,5,1,16,10,18,10,'equipment_stone_spear'),
 unit('catapult','Catapulte','🪨',4,7,1,80,1,5,30,25,20,15,'equipment_bronze_work'),
 unit('elite','Garde d’élite','👑',5,5,5,160,2,1,22,25,24,16,'equipment_iron_work','iron_sword'),
 ...[
 ['dwarf','Garde runique','🛡️',4,6,170,1,1],['elf','Archer sylvestre','🏹',6,2,85,3,5],['dragon','Cracheur de flammes','🔥',7,2,110,2,3],['orc','Berserker','🪓',7,2,115,3,1],['fairy','Mage féerique','✨',5,3,80,3,4],['mermaid','Guerrière des abysses','🔱',5,4,110,3,2],['naga','Lancier venimeux','🐍',6,3,100,3,2],['golem','Colosse de pierre','🗿',3,7,190,1,1],['ant','Fourmi légionnaire','🐜',6,6,140,3,1],['myconid','Semeur de spores','🍄',5,4,105,1,3],['centaur','Archer monté','🏹',5,2,100,5,4],['penguin','Garde glaciaire','❄️',4,5,140,2,1],['toad','Guerrier des marais','🐸',5,3,105,4,2],['human','Chevalier royal','👑',5,4,130,3,1],['troll','Briseur de murailles','🪨',7,2,140,1,1],['tree','Gardien ancestral','🌳',4,6,160,1,2]
 ].map(([race,name,icon,atk,def,hp,spd,range])=>unit('racial_'+race,name,icon,4,atk,def,hp,spd,range,20,20,20,12,'equipment_stone_spear',null,race))
];
function armyTravelPosition(g,now=Date.now()){
 if(!g.arrival_at)return {x:Number(g.x),y:Number(g.y)};
 const start=Date.parse(g.depart_at),end=Date.parse(g.arrival_at);
 const fraction=Math.max(0,Math.min(1,(now-start)/Math.max(1,end-start)));
 const x=Number(g.depart_x??g.x),y=Number(g.depart_y??g.y);
 return {x:x+(Number(g.target_x??x)-x)*fraction,y:y+(Number(g.target_y??y)-y)*fraction};
}
const unitById=Object.fromEntries(MILITARY_UNITS.map(u=>[u.id,u]));
const militaryResearchNames={equipment_stone_spear:'Lance de pierre',equipment_bow:'Arc',equipment_shield:'Bouclier',equipment_bronze_work:'Métallurgie du bronze',equipment_iron_work:'Métallurgie du fer'};
const militaryBuildingNames={chief:'Maison du chef',hut:'Hutte',work:'Atelier',barracks:'Caserne',sawmill:'Scierie',quarry:'Carrière de pierre',store:'Réserve',reservoir:'Réservoir',farm:'Champ',port:'Port',fire:'Foyer',guard:'Tour de garde',palisade:'Palissade',gather:'Zone de collecte',pen:'Enclos',rabbit_trap:'Piège à lapins',library:'Bibliothèque',rain_collector:'Récupérateur de pluie',smelter:'Fonderie',hatchery:'Couvoir des marais',fishpond:'Bassin de pisciculture',toxin_lab:'Atelier des toxines'};
function rosterAtTotal(raw,total){const r={};for(const u of MILITARY_UNITS){const n=Math.max(0,Math.floor(Number(raw?.[u.id])||0));if(n)r[u.id]=n;}let count=Object.values(r).reduce((a,b)=>a+b,0);if(count<total)r.warrior=(r.warrior||0)+total-count;for(const u of [...MILITARY_UNITS].reverse()){if(count<=total)break;const loss=Math.min(r[u.id]||0,count-total);if(loss){r[u.id]-=loss;count-=loss;}}return r;}
function power(roster,key,race){const base=Object.entries(roster).reduce((n,[id,count])=>n+count*(unitById[id]?.[key]||2),0);return base*(race==='ant'?(key==='attack'?1.2:key==='defense'?1.15:1):1);}

export const CREATURES=Object.freeze({
 ruin:{name:'Ruines anciennes',icon:'🏚️',site:true,category:'ruines',level:1,hp:3,attack:0,loot:{knowledge:18,stone:10},rareLoot:{amber:2},biomes:['grass','forest','scrub','marsh','desert','highland']},
 treasure:{name:'Coffre oublié',icon:'💰',site:true,category:'trésor',level:1,hp:1,attack:0,loot:{knowledge:5,food:10},rareLoot:{gold:3},biomes:['grass','forest','pine','marsh','scrub','enchanted','desert']},
 dungeon:{name:'Crypte des gardiens',icon:'🏰',site:true,category:'donjon',level:2,hp:12,attack:5,loot:{stone:20,knowledge:25},rareLoot:{crystal:2},gearLoot:'stone_spear',biomes:['grass','forest','rock','marsh','scrub']},
 dungeon_deep:{name:'Forteresse oubliée',icon:'🏯',site:true,category:'donjon',level:4,hp:30,attack:13,loot:{stone:50,knowledge:50},rareLoot:{gold:5,crystal:4},gearLoot:'bronze_sword',biomes:['rock','highland','desert','snowrock','forest']},
 dungeon_boss:{name:'Sanctuaire du roi déchu',icon:'👑',site:true,category:'donjon',level:5,hp:55,attack:24,loot:{stone:80,knowledge:80},rareLoot:{gold:8,crystal:8},gearLoot:'iron_sword',biomes:['rock','highland','enchanted','snowrock']},
 sunken:{name:'Temple englouti',icon:'🔱',site:true,category:'donjon',aquatic:true,level:3,hp:20,attack:8,loot:{food:30,knowledge:35},rareLoot:{pearl:5},gearLoot:'stone_spear',biomes:['water']},
 wolf:{name:'Meute de loups',icon:'🐺',level:1,hp:2,attack:1,loot:{food:8},biomes:['grass','drygrass','forest','pine','scrub','tundra','snow','enchanted']},
 bear:{name:'Ours sauvage',icon:'🐻',level:2,hp:5,attack:3,loot:{food:16},biomes:['forest','pine','highland','rock','grass']},
 spider:{name:'Araignée géante',icon:'🕷️',level:2,hp:6,attack:3,loot:{food:10,knowledge:4},biomes:['forest','rainforest','marsh','enchanted']},
 elemental:{name:'Élémentaire de roche',icon:'🗿',level:3,hp:12,attack:6,loot:{stone:25,knowledge:8},biomes:['rock','highland','snowrock','desert']},
 undead:{name:'Morts-vivants',icon:'💀',level:3,hp:14,attack:7,loot:{stone:12,knowledge:15},biomes:['scrub','desert','marsh','grass']},
 serpent:{name:'Serpent marin',icon:'🐍',level:4,hp:20,attack:10,loot:{food:32,knowledge:12},biomes:['water']},
 dragon:{name:'Dragon ancestral',icon:'🐉',level:5,hp:35,attack:16,loot:{food:40,stone:40,knowledge:30},biomes:['rock','highland','snowrock']}
});
export const troopCapacity=levels=>levels.reduce((n,l)=>n+([0,10,20,35,60,100][Math.max(1,Math.min(5,Number(l)))]||0),0);
// Keep the migration idempotent and avoid repeating DDL on normal startup.
async function migrateArmyEquipment(pool){
 const shape=`SELECT
  to_regclass('origins_equipment_army') IS NOT NULL AS indexed,
  EXISTS(SELECT 1 FROM pg_constraint WHERE conname='origins_equipment_army_fk'
    AND conrelid='origins_equipment'::regclass) AS linked`;
 const ready=state=>state.indexed&&state.linked;
 if(ready((await pool.query(shape)).rows[0]))return;
 for(let attempt=0;;attempt++){
  const c=await pool.connect();
  try{
   await c.query('BEGIN');
   await c.query("SET LOCAL lock_timeout='2s'");
   await c.query('SELECT pg_advisory_xact_lock(511182)');
   if(!ready((await c.query(shape)).rows[0])){
    // Match the armory's group-then-equipment access order.
    await c.query('LOCK TABLE origins_army_groups, origins_equipment IN SHARE ROW EXCLUSIVE MODE');
    const {indexed,linked}=(await c.query(shape)).rows[0];
    await c.query('ALTER TABLE origins_equipment ADD COLUMN IF NOT EXISTS army_group_id BIGINT');
    if(!indexed)await c.query('CREATE INDEX IF NOT EXISTS origins_equipment_army ON origins_equipment(army_group_id)');
    if(!linked)await c.query('ALTER TABLE origins_equipment ADD CONSTRAINT origins_equipment_army_fk FOREIGN KEY(army_group_id) REFERENCES origins_army_groups(id) ON DELETE SET NULL');
   }
   await c.query('COMMIT');
   return;
  }catch(error){
   await c.query('ROLLBACK').catch(()=>{});
   if(attempt>=4||!['40P01','55P03'].includes(error.code))throw error;
  }finally{c.release();}
  await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
 }
}
export async function installMilitary({app,pool,auth,throttle,worldDay,terrain,biome=terrain,validateCoord,playerStorageCaps}){
 const swampDefense=(race,x,y)=>race==='toad'&&biome(Number(x),Number(y))==='marsh'?1.25:1;
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_troops(player_id BIGINT PRIMARY KEY REFERENCES origins_players(id) ON DELETE CASCADE, soldiers INTEGER NOT NULL DEFAULT 0, training_until TIMESTAMPTZ, last_raid_day INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS origins_factions(id BIGSERIAL PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('barbarian','city')),name TEXT NOT NULL,specialty TEXT,x INTEGER NOT NULL,y INTEGER NOT NULL,home_x INTEGER NOT NULL,home_y INTEGER NOT NULL,strength INTEGER NOT NULL,last_tick INTEGER NOT NULL,UNIQUE(home_x,home_y));
 CREATE TABLE IF NOT EXISTS origins_city_influence(player_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,faction_id BIGINT REFERENCES origins_factions(id) ON DELETE CASCADE,influence INTEGER NOT NULL DEFAULT 0,last_day INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(player_id,faction_id));
 CREATE TABLE IF NOT EXISTS origins_combat_victories(id BIGSERIAL PRIMARY KEY,winner_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,opponent_kind TEXT NOT NULL CHECK(opponent_kind IN ('player','barbarian','npc')),opponent_id BIGINT NOT NULL,battle_key TEXT NOT NULL UNIQUE,won_at TIMESTAMPTZ NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS origins_combat_victories_winner ON origins_combat_victories(winner_id,opponent_kind);
 CREATE TABLE IF NOT EXISTS origins_military_clock(id INTEGER PRIMARY KEY,last_tick INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS origins_diplomatic_pacts(a BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,b BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,kind TEXT NOT NULL CHECK(kind IN ('pact','passage','embassy','war')),proposed_by BIGINT,active BOOLEAN NOT NULL DEFAULT FALSE,PRIMARY KEY(a,b,kind),CHECK(a<b));`);
 await pool.query("ALTER TABLE origins_troops ADD COLUMN IF NOT EXISTS composition JSONB NOT NULL DEFAULT '{}'::jsonb; ALTER TABLE origins_troops ADD COLUMN IF NOT EXISTS training_kind TEXT");
 await pool.query(`ALTER TABLE origins_factions ADD COLUMN IF NOT EXISTS camp_level INTEGER NOT NULL DEFAULT 1;
 ALTER TABLE origins_factions ADD COLUMN IF NOT EXISTS camp_day INTEGER NOT NULL DEFAULT -1;
 ALTER TABLE origins_factions ADD COLUMN IF NOT EXISTS camp_wood INTEGER NOT NULL DEFAULT 0;
 ALTER TABLE origins_factions ADD COLUMN IF NOT EXISTS camp_food INTEGER NOT NULL DEFAULT 0;
 ALTER TABLE origins_factions ADD COLUMN IF NOT EXISTS conquered_by BIGINT;
 UPDATE origins_factions SET x=home_x,y=home_y WHERE kind='barbarian' AND (x<>home_x OR y<>home_y);`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_creatures(id BIGSERIAL PRIMARY KEY,kind TEXT NOT NULL,x INTEGER NOT NULL,y INTEGER NOT NULL,home_x INTEGER NOT NULL,home_y INTEGER NOT NULL,hp INTEGER NOT NULL,spawn_cycle INTEGER NOT NULL DEFAULT 1,respawn_at TIMESTAMPTZ,last_move_tick INTEGER NOT NULL DEFAULT 0,UNIQUE(x,y));`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_army_groups(id BIGSERIAL PRIMARY KEY,player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,name VARCHAR(40) NOT NULL,commander_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL,composition JSONB NOT NULL DEFAULT '{}'::jsonb,x INTEGER NOT NULL,y INTEGER NOT NULL,target_x INTEGER,target_y INTEGER,depart_at TIMESTAMPTZ,arrival_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT now());CREATE INDEX IF NOT EXISTS origins_army_groups_owner ON origins_army_groups(player_id,id);CREATE UNIQUE INDEX IF NOT EXISTS origins_army_groups_commander ON origins_army_groups(commander_id) WHERE commander_id IS NOT NULL;`);
 await pool.query("ALTER TABLE origins_army_groups ADD COLUMN IF NOT EXISTS xp INTEGER NOT NULL DEFAULT 0; ALTER TABLE origins_army_groups ADD COLUMN IF NOT EXISTS victories INTEGER NOT NULL DEFAULT 0; ALTER TABLE origins_army_groups ADD COLUMN IF NOT EXISTS battles INTEGER NOT NULL DEFAULT 0; ALTER TABLE origins_army_groups ADD COLUMN IF NOT EXISTS hunt_target BIGINT, ADD COLUMN IF NOT EXISTS depart_x DOUBLE PRECISION, ADD COLUMN IF NOT EXISTS depart_y DOUBLE PRECISION");
 await pool.query("ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS combat_hp INTEGER NOT NULL DEFAULT 100, ADD COLUMN IF NOT EXISTS combat_heal_at TIMESTAMPTZ NOT NULL DEFAULT now(), ADD COLUMN IF NOT EXISTS combat_battles INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS combat_wins INTEGER NOT NULL DEFAULT 0; ALTER TABLE origins_army_groups ADD COLUMN IF NOT EXISTS commander_lost BOOLEAN NOT NULL DEFAULT false");
 await pool.query("ALTER TABLE origins_troops ADD COLUMN IF NOT EXISTS unit_hp JSONB NOT NULL DEFAULT '{}'::jsonb; ALTER TABLE origins_army_groups ADD COLUMN IF NOT EXISTS unit_hp JSONB NOT NULL DEFAULT '{}'::jsonb, ADD COLUMN IF NOT EXISTS unit_heal_at TIMESTAMPTZ NOT NULL DEFAULT now(); ALTER TABLE origins_troops ADD COLUMN IF NOT EXISTS unit_heal_at TIMESTAMPTZ NOT NULL DEFAULT now()");
 await pool.query("ALTER TABLE origins_troops ADD COLUMN IF NOT EXISTS unit_xp JSONB NOT NULL DEFAULT '{}'::jsonb; ALTER TABLE origins_army_groups ADD COLUMN IF NOT EXISTS unit_xp JSONB NOT NULL DEFAULT '{}'::jsonb");
 await migrateArmyEquipment(pool);
 await pool.query("ALTER TABLE origins_army_groups ADD COLUMN IF NOT EXISTS unit_equipment JSONB NOT NULL DEFAULT '{}'::jsonb");
 await pool.query("CREATE TABLE IF NOT EXISTS origins_building_raids(attacker_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE, defender_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE, last_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(attacker_id,defender_id))");
 const visibleCreatures=async(c,id)=>(await c.query('SELECT m.* FROM origins_creatures m JOIN origins_discoveries d ON d.player_id=$1 AND d.x=m.x AND d.y=m.y WHERE m.hp>0 ORDER BY m.id',[id])).rows.map(m=>({...m,...CREATURES[m.kind],hp:Number(m.hp),maxHp:CREATURES[m.kind].hp,kind:m.kind,biome:terrain(Number(m.x),Number(m.y))}));
 const campCapacity=[0,5,8,12,18,25];
 const recordBarbarianVictory=(c,id,factionId)=>c.query("INSERT INTO origins_combat_victories(winner_id,opponent_kind,opponent_id,battle_key) VALUES($1,'barbarian',$2,$3) ON CONFLICT(battle_key) DO NOTHING",[id,factionId,'barbarian:'+factionId]);
 const fail=(message,status=409)=>Object.assign(Error(message),{status});
 const event=(c,id,message)=>c.query("INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,'military',$2,$3)",[id,message,worldDay()]);
 const transaction=async(res,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');res.json(value);}catch(e){await c.query('ROLLBACK');if(!e.status)console.error('military',e);res.status(e.status||500).json({error:e.status?e.message:'Action militaire indisponible'});}finally{c.release()}};
 const totalUnits=r=>Object.values(r||{}).reduce((n,v)=>n+Number(v||0),0);
 function normalizeHP(raw,composition){const result={};for(const [k,n] of Object.entries(composition||{})){const max=unitById[k]?.life||100;if(n>0){const arr=Array.isArray(raw?.[k])?raw[k].filter(v=>Number.isFinite(Number(v))&&Number(v)>0).map(v=>Math.min(max,Math.floor(Number(v)))):[];result[k]=arr.slice(0,n);while(result[k].length<n)result[k].push(max);}}return result;}
 const unitLevel=x=>Math.min(25,1+Math.floor(Math.sqrt(Math.max(0,Number(x)||0)/50)));
 function normalizeXP(raw,composition){const result={};for(const [k,n] of Object.entries(composition||{})){if(n>0){result[k]=(Array.isArray(raw?.[k])?raw[k]:[]).slice(0,n).map(v=>Math.max(0,Math.floor(Number(v)||0)));while(result[k].length<n)result[k].push(0);}}return result;}
 function individualPower(roster,key,race,xp){let base=0;for(const [k,arr] of Object.entries(normalizeXP(xp,roster)))for(const v of arr)base+=(unitById[k]?.[key]||2)*(1+(unitLevel(v)-1)*.02);return base*(race==='ant'?(key==='attack'?1.2:key==='defense'?1.15:1):1);}
 function unitGearBonus(g,k,i,key){
  return (g?.equipment||[]).filter(e=>{const t=g.unit_equipment?.[e.id];return t?.kind===k&&t?.index===i&&Number(e.durability)>0&& !e.ready_at&&EQUIPMENT[e.kind]?.bonus?.[key];}).reduce((n,e)=>n+EQUIPMENT[e.kind].bonus[key]*(QUALITY[e.quality]?.factor||1)+.05*Math.min(5,Math.max(0,Number(e.enchantment_level)||0)),0);
 }
 function soldierPower(k,i,key,race,xp,g){return (unitById[k]?.[key]||2)*(1+(unitLevel(xp)-1)*.02)*(race==='ant'?(key==='attack'?1.2:key==='defense'?1.15:1):1)*(1+unitGearBonus(g,k,i,key));}
 function equippedPower(roster,key,race,xp,g){let sum=0;for(const [k,arr] of Object.entries(normalizeXP(xp,roster)))arr.forEach((v,i)=>{sum+=soldierPower(k,i,key,race,v,g)});return sum;}
 async function wearUnitGear(c,g,selected){if(!g)return;const ids=(g.equipment||[]).filter(e=>{const t=g.unit_equipment?.[e.id];return t&&t.index<Number(selected[t.kind]||0)&&Number(e.durability)>0&&!e.ready_at&&(EQUIPMENT[e.kind]?.bonus?.attack||EQUIPMENT[e.kind]?.bonus?.defense);}).map(e=>e.id);if(ids.length)await c.query('UPDATE origins_equipment SET durability=GREATEST(0,durability-1) WHERE id=ANY($1::bigint[])',[ids]);}
 function healHP(hp,minutes){for(const [k,arr] of Object.entries(hp))hp[k]=arr.map(v=>Math.min(unitById[k]?.life||100,v+minutes));return hp;}
 function hpMinutes(at){return Math.max(0,Math.floor((Date.now()-Date.parse(at))/60000)||0);}
 const saveUnitGear=(c,g,map)=>c.query('UPDATE origins_army_groups SET unit_equipment=$2::jsonb WHERE id=$1',[g.id,JSON.stringify(map)]);
 async function groupState(c,id,roster,race){
  await c.query('UPDATE origins_army_groups SET x=target_x,y=target_y,target_x=NULL,target_y=NULL,depart_x=NULL,depart_y=NULL,depart_at=NULL,unit_heal_at=arrival_at,arrival_at=NULL WHERE player_id=$1 AND arrival_at<=now()',[id]);
  await c.query("UPDATE origins_people p SET combat_hp=LEAST(100,combat_hp+FLOOR(EXTRACT(EPOCH FROM (now()-combat_heal_at))/60)::int),combat_heal_at=now() WHERE p.player_id=$1 AND p.job='combattant' AND p.health>0 AND combat_hp>0 AND combat_hp<100 AND combat_heal_at<=now()-interval '1 minute' AND NOT EXISTS(SELECT 1 FROM origins_army_groups g JOIN origins_players v ON v.id=g.player_id WHERE g.commander_id=p.id AND (g.arrival_at IS NOT NULL OR g.x<>v.x OR g.y<>v.y))",[id]);
  await c.query("UPDATE origins_people p SET combat_heal_at=now() WHERE p.player_id=$1 AND EXISTS(SELECT 1 FROM origins_army_groups g JOIN origins_players v ON v.id=g.player_id WHERE g.commander_id=p.id AND (g.arrival_at IS NOT NULL OR g.x<>v.x OR g.y<>v.y))",[id]);
  const groups=(await c.query('SELECT g.*,p.name AS commander_name,p.combat_hp AS commander_hp,p.combat_battles AS commander_battles,p.combat_wins AS commander_wins FROM origins_army_groups g LEFT JOIN origins_people p ON p.id=g.commander_id AND p.player_id=g.player_id WHERE g.player_id=$1 ORDER BY g.id FOR UPDATE OF g',[id])).rows;
  const equipment=(await c.query('SELECT id,kind,durability,quality,enchantment_level,army_group_id,person_id,garrison,price,ready_at FROM origins_equipment WHERE player_id=$1 ORDER BY id',[id])).rows;
  const describe=e=>({...e,name:EQUIPMENT[e.kind]?.name,icon:EQUIPMENT[e.kind]?.icon,slot:EQUIPMENT[e.kind]?.slot,bonus:EQUIPMENT[e.kind]?.bonus,quality_name:QUALITY[e.quality]?.name});
  const free={...roster};const home=(await c.query('SELECT x,y FROM origins_players WHERE id=$1',[id])).rows[0];
  for(const g of groups){
   const valid={};
   for(const u of MILITARY_UNITS){const n=Math.min(Math.max(0,Number(free[u.id]||0)),Math.max(0,Math.floor(Number(g.composition?.[u.id])||0)));if(n){valid[u.id]=n;free[u.id]-=n;}}
   if(JSON.stringify(valid)!==JSON.stringify(g.composition))await c.query('UPDATE origins_army_groups SET composition=$2::jsonb WHERE id=$1',[g.id,JSON.stringify(valid)]);
   const atHome=!g.arrival_at&&Number(g.x)===Number(home.x)&&Number(g.y)===Number(home.y),minutes=atHome?hpMinutes(g.unit_heal_at):0;g.unit_hp=healHP(normalizeHP(g.unit_hp,valid),minutes);await c.query('UPDATE origins_army_groups SET unit_hp=$2::jsonb,unit_heal_at=CASE WHEN $3 THEN unit_heal_at+$4::int*interval \'1 minute\' ELSE now() END WHERE id=$1',[g.id,JSON.stringify(g.unit_hp),atHome,minutes]);
   g.composition=valid;g.soldiers=totalUnits(valid);g.equipment=equipment.filter(e=>String(e.army_group_id)===String(g.id)).map(describe);g.unit_equipment=Object.fromEntries(Object.entries(g.unit_equipment||{}).filter(([item,t])=>g.equipment.some(e=>String(e.id)===item)&&Number.isInteger(t.index)&&t.index>=0&&t.index<Number(valid[t.kind]||0)));await saveUnitGear(c,g,g.unit_equipment);g.unit_xp=normalizeXP(g.unit_xp,valid);await c.query('UPDATE origins_army_groups SET unit_xp=$2::jsonb WHERE id=$1',[g.id,JSON.stringify(g.unit_xp)]);g.xp=0;g.level=1;g.unit_levels=Object.fromEntries(Object.entries(g.unit_xp).map(([k,arr])=>[k,arr.map(unitLevel)]));g.attack=Math.round(individualPower(valid,'attack',race,g.unit_xp));g.defense=Math.round(individualPower(valid,'defense',race,g.unit_xp));
   const baseAttack=individualPower(valid,'attack',race,g.unit_xp),baseDefense=individualPower(valid,'defense',race,g.unit_xp);
   const fullAttack=equippedPower(valid,'attack',race,g.unit_xp,g),fullDefense=equippedPower(valid,'defense',race,g.unit_xp,g);
   g.equipmentAttack=baseAttack?fullAttack/baseAttack-1:0;g.equipmentDefense=baseDefense?fullDefense/baseDefense-1:0;
   g.ammunition=g.equipment.filter(e=>e.slot==='ammo').reduce((n,e)=>n+Number(e.durability),0);g.boostedAttack=Math.round(await arrowAttack(c,id,valid,g.unit_xp,race,g.id,false,g));g.boostedDefense=Math.round(fullDefense);
   const position=armyTravelPosition(g);
   g.current_x=position.x;g.current_y=position.y;
  }
  return {groups,unassigned:free,unassignedSoldiers:totalUnits(free),availableEquipment:equipment.filter(e=>!e.army_group_id&&!e.person_id&&!e.garrison&&!e.price&&!e.ready_at&&e.durability>0&&['weapon','shield','armor','ammo'].includes(EQUIPMENT[e.kind]?.slot)).map(describe)};
 }
 async function arrowAttack(c,id,composition,xp,race,groupId,consume=true,g=null){
 const rows=(await c.query("SELECT id,kind,durability FROM origins_equipment WHERE player_id=$1 AND (($2::bigint IS NULL AND garrison AND army_group_id IS NULL) OR army_group_id=$2) AND kind IN ('arrows','toad_poison_arrows') AND durability>0 AND ready_at IS NULL ORDER BY CASE WHEN kind='toad_poison_arrows' THEN 0 ELSE 1 END,id"+(consume?' FOR UPDATE':''),[id,groupId])).rows;
 let attack=equippedPower(composition,'attack',race,xp,g);
 for(const [k,levels] of Object.entries(normalizeXP(xp,composition))){
 if(!['archer','racial_elf','racial_centaur'].includes(k))continue;
 for(const [i,v] of levels.entries()){const base=soldierPower(k,i,'attack',race,v,g);const row=rows.find(r=>Number(r.durability)>0);if(!row)attack-=base;else{row.durability--;if(row.kind==='toad_poison_arrows')attack+=base*.2;}}
 }
 if(consume)for(const row of rows)await c.query('UPDATE origins_equipment SET durability=$2 WHERE id=$1',[row.id,row.durability]);
 return Math.max(0,attack);
 }
 function combatRoster(a,groupId,x,y){
  if(groupId==null||groupId==='')return {composition:a.unassigned,unit_hp:a.unassignedHP,unit_xp:a.unassignedXP,soldiers:a.unassignedSoldiers,attack:individualPower(a.unassigned,'attack',a.race,a.unassignedXP),defense:individualPower(a.unassigned,'defense',a.race,a.unassignedXP),group:null};
  const g=a.groups.find(q=>String(q.id)===String(groupId));
  if(!g||g.arrival_at||Math.hypot(g.x-x,g.y-y)>1.5)throw fail('Cette armée doit être arrivée à proximité de la cible');
  if(g.commander_lost&&!g.commander_id)throw fail('Nomme un nouveau commandant avant de combattre');
  return {...g,group:g};
 }
 async function commanderCombat(c,id,force,enemyAttack,loss,defense,victory,{allowZero=false}={}){
  const g=force.group;if(!g?.commander_id)return {dead:false,damage:0};
  const p=(await c.query('SELECT id,name,combat_hp,job FROM origins_people WHERE id=$1 AND player_id=$2 FOR UPDATE',[g.commander_id,id])).rows[0];if(!p)return {dead:false,damage:0};
  const hit=Math.max(allowZero?0:1,Math.ceil(Number(enemyAttack)*4/Math.max(1,Number(defense)/Math.max(1,force.soldiers)))+Math.ceil(25*loss/Math.max(1,force.soldiers)));
  const hp=Math.max(0,Number(p.combat_hp)-hit),dead=hp===0;
  if(dead){await c.query('UPDATE origins_army_groups SET commander_id=NULL,commander_lost=true WHERE id=$1',[g.id]);await c.query('DELETE FROM origins_people WHERE id=$1 AND player_id=$2',[p.id,id]);await event(c,id,'Ton commandant '+p.name+' est mort au combat. Défaite : nomme un nouveau combattant.');}
  else {await c.query('UPDATE origins_people SET combat_hp=$2,combat_heal_at=now(),combat_battles=combat_battles+1,combat_wins=combat_wins+$3 WHERE id=$1',[p.id,hp,victory?1:0]);if(p.job==='combattant')await c.query("INSERT INTO origins_profession_xp(person_id,player_id,job,xp) VALUES($1,$2,'combattant',$3) ON CONFLICT(person_id,job) DO UPDATE SET xp=origins_profession_xp.xp+EXCLUDED.xp",[p.id,id,10+(victory?20:0)]);}
  return {dead,damage:hit,hp,name:p.name};
 }
 async function rewardGroup(c,id,force,wounds,damage,victory){
 const gain=Math.max(1,damage*5)+(victory?25:0);
 for(const [k,arr] of Object.entries(wounds.xp))wounds.xp[k]=arr.map((v,i)=>v+(wounds.participants[k][i]?gain:0));
 if(force.group)await c.query('UPDATE origins_army_groups SET unit_xp=$2::jsonb,xp=0,battles=battles+1,victories=victories+$3 WHERE id=$1',[force.group.id,JSON.stringify(wounds.xp),victory?1:0]);
 else await c.query('UPDATE origins_troops SET unit_xp=$2::jsonb WHERE player_id=$1',[id,JSON.stringify(wounds.xp)]);
 }
 function woundUnits(force,selected,enemyAttack,defense,{allowZero=false}={}){
 const hp=normalizeHP(force.unit_hp,force.composition),xp=normalizeXP(force.unit_xp,force.composition),remaining={},participants={},survivors={},total=totalUnits(selected),hits=Math.max(allowZero?0:1,Math.ceil(Number(enemyAttack)*12/Math.max(1,Number(defense)/Math.max(1,total))));
 let loss=0;for(const [k,arr] of Object.entries(hp)){const alive=[],survivorXP=[],fought=[];survivors[k]=[];for(let i=0;i<arr.length;i++){const participating=i<Number(selected[k]||0),v=participating&&hits>0?Math.max(0,arr[i]-Math.ceil(hits*(0.6+Math.random()*0.8))):arr[i];if(v>0){survivors[k].push(i);alive.push(v);survivorXP.push(xp[k][i]);fought.push(participating);}else loss++;}hp[k]=alive;xp[k]=survivorXP;participants[k]=fought;if(alive.length)remaining[k]=alive.length;}return {hp,xp,participants,remaining,loss,survivors};
 }
 async function applyLoss(c,id,a,force,remaining,hp,survivors){
  if(force.group&&survivors){const map={};for(const [item,t] of Object.entries(force.group.unit_equipment||{})){const index=(survivors[t.kind]||[]).indexOf(t.index);if(index>=0)map[item]={kind:t.kind,index};else await c.query('UPDATE origins_equipment SET army_group_id=NULL WHERE id=$1 AND army_group_id=$2',[item,force.group.id]);}await saveUnitGear(c,force.group,map);}
  const roster={...a.composition};
  for(const [k,n] of Object.entries(force.composition))roster[k]=Number(roster[k]||0)-n+Number(remaining[k]||0);
  await c.query('UPDATE origins_troops SET soldiers=$2,composition=$3::jsonb WHERE player_id=$1',[id,totalUnits(roster),JSON.stringify(roster)]);
  if(force.group)await c.query('UPDATE origins_army_groups SET composition=$2::jsonb,unit_hp=$3::jsonb,unit_heal_at=now() WHERE id=$1',[force.group.id,JSON.stringify(remaining),JSON.stringify(hp)]);else await c.query('UPDATE origins_troops SET unit_hp=$2::jsonb,unit_heal_at=now() WHERE player_id=$1',[id,JSON.stringify(hp)]);
 }
 async function army(c,id){
  await c.query('INSERT INTO origins_troops(player_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
  const levels=(await c.query("SELECT level FROM origins_buildings WHERE player_id=$1 AND kind='barracks'",[id])).rows.map(q=>q.level);
  const population=Number((await c.query('SELECT count(*)::int AS n FROM origins_people WHERE player_id=$1 AND age>=16 AND health>20',[id])).rows[0].n);
  const capacity=troopCapacity(levels);
  const row=(await c.query('SELECT *,training_until<=now() AS ready FROM origins_troops WHERE player_id=$1 FOR UPDATE',[id])).rows[0];
  const roster=rosterAtTotal(row.composition,Number(row.soldiers));
  let soldiers=Object.values(roster).reduce((a,b)=>a+b,0);
  let training=row.training_until,kind=row.training_kind||'warrior';
  if(row.ready||soldiers>=capacity){if(row.ready&&soldiers<capacity){const k=unitById[kind]?kind:'warrior';roster[k]=(roster[k]||0)+1;soldiers++;}training=null;kind=null;}
  await c.query('UPDATE origins_troops SET soldiers=$2,composition=$3::jsonb,training_until=$4,training_kind=$5 WHERE player_id=$1',[id,soldiers,JSON.stringify(roster),training,kind]);
  const race=(await c.query('SELECT race FROM origins_players WHERE id=$1',[id])).rows[0].race;
  const research=new Set((await c.query('SELECT tech_id FROM origins_workshop_research WHERE player_id=$1 AND completed_at IS NOT NULL',[id])).rows.map(q=>q.tech_id));
  const equipment=new Set((await c.query("SELECT kind FROM origins_equipment WHERE player_id=$1 AND (garrison OR (kind='bow' AND person_id IS NULL AND army_group_id IS NULL AND price IS NULL)) AND durability>0 AND ready_at IS NULL",[id])).rows.map(q=>q.kind));
  const level=Math.max(0,...levels.map(Number));
  const catalog=MILITARY_UNITS.filter(u=>!u.race||u.race===race).map(u=>({...u,count:roster[u.id]||0,locked:level<u.level?'Caserne niveau '+u.level:u.tech&&!research.has(u.tech)?'Recherche : '+(militaryResearchNames[u.tech]||'Technologie requise'):u.gear&&!equipment.has(u.gear)?'Équipement de garnison : '+(EQUIPMENT[u.gear]?.name||'Équipement requis'):null}));
  const groups=await groupState(c,id,roster,race);
  const minutes=hpMinutes(row.unit_heal_at),unassignedHP=healHP(normalizeHP(row.unit_hp,groups.unassigned),minutes);await c.query("UPDATE origins_troops SET unit_hp=$2::jsonb,unit_heal_at=unit_heal_at+$3::int*interval '1 minute' WHERE player_id=$1",[id,JSON.stringify(unassignedHP),minutes]);
  const unassignedXP=normalizeXP(row.unit_xp,groups.unassigned);await c.query('UPDATE origins_troops SET unit_xp=$2::jsonb WHERE player_id=$1',[id,JSON.stringify(unassignedXP)]);
   return {...row,unassignedHP,unassignedXP,race,soldiers,composition:roster,training_until:training,training_kind:kind,capacity,population,level,catalog,attack:individualPower(groups.unassigned,'attack',race,unassignedXP)+groups.groups.reduce((n,g)=>n+g.boostedAttack,0),defense:individualPower(groups.unassigned,'defense',race,unassignedXP)+groups.groups.reduce((n,g)=>n+g.boostedDefense,0),...groups};
 }
 const visible=async(c,id)=> (await c.query(`SELECT f.*,COALESCE(i.influence,0) AS influence FROM origins_factions f JOIN origins_discoveries d ON d.player_id=$1 AND d.x=f.x AND d.y=f.y LEFT JOIN origins_city_influence i ON i.player_id=$1 AND i.faction_id=f.id WHERE f.strength>0 ORDER BY f.id`,[id])).rows;
 app.get('/api/military/groups/map',auth,throttle('army-map',30,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id;
 await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);
 await processArrivedHunts(c,id);
 const a=await army(c,id);
 return {groups:a.groups};
 }));
 app.get('/api/military',auth,async(req,res)=>transaction(res,async c=>{const id=req.player.id;await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);await processArrivedHunts(c,id);return {army:await army(c,id),factions:await visible(c,id),creatures:await visibleCreatures(c,id),pacts:(await c.query('SELECT * FROM origins_diplomatic_pacts WHERE a=$1 OR b=$1',[id])).rows};}));
 app.post('/api/military/groups',auth,throttle('army-groups',30,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,body=req.body||{},action=body.action;
 const p=(await c.query('SELECT id,x,y,race FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(action==='recall')await processArrivedHunts(c,id);
 const a=await army(c,id);
 const g=a.groups.find(q=>String(q.id)===String(body.groupId));
 if(['equip','unequip','unitEquip','unitUnequip'].includes(action)){
  if(!g||g.arrival_at||Number(g.x)!==Number(p.x)||Number(g.y)!==Number(p.y))throw fail('L’armée doit être au village pour changer son équipement');
  const itemId=Number(body.itemId);if(!Number.isSafeInteger(itemId)||itemId<1)throw fail('Objet invalide',400);
  const item=(await c.query('SELECT * FROM origins_equipment WHERE id=$1 AND player_id=$2 FOR UPDATE',[itemId,id])).rows[0];
  if(!item)throw fail('Objet indisponible');
  const map={...g.unit_equipment};
  if(action==='unitEquip'||action==='unitUnequip'){
   const kind=body.unitKind,index=body.unitIndex,slot=EQUIPMENT[item.kind]?.slot;
   if(!unitById[kind]||!Number.isInteger(index)||index<0||index>=Number(g.composition[kind]||0))throw fail('Unité indisponible');
   const same=t=>t?.kind===kind&&t?.index===index;
   if(action==='unitUnequip'){if(!same(map[itemId])||String(item.army_group_id)!==String(g.id))throw fail('Objet non équipé sur cette unité');delete map[itemId];await c.query('UPDATE origins_equipment SET army_group_id=NULL WHERE id=$1',[itemId]);await saveUnitGear(c,g,map);return {ok:true,message:'Objet remis en réserve'};}
   if(!['weapon','shield','armor'].includes(slot)||item.person_id||item.garrison||item.price||item.ready_at||item.durability<=0||(item.army_group_id&&String(item.army_group_id)!==String(g.id))||map[itemId])throw fail('Objet indisponible ou incompatible');
   if(Object.entries(map).some(([k,t])=>same(t)&&g.equipment.find(e=>String(e.id)===k)?.slot===slot))throw fail('Retire d’abord l’objet de cet emplacement');
   if(!item.army_group_id&&g.equipment.filter(e=>e.slot===slot).length>=g.soldiers)throw fail('Tous les emplacements de ce type sont occupés dans l’armée');
   await c.query('UPDATE origins_equipment SET army_group_id=$2 WHERE id=$1',[itemId,g.id]);map[itemId]={kind,index};await saveUnitGear(c,g,map);return {ok:true,message:'Objet équipé sur cette unité'};
  }
  if(action==='unequip'){
   if(String(item.army_group_id)!==String(g.id))throw fail('Cet objet n’appartient pas à cette armée');
   delete map[itemId];await saveUnitGear(c,g,map);await c.query('UPDATE origins_equipment SET army_group_id=NULL WHERE id=$1',[itemId]);return {ok:true,message:'Objet remis en réserve'};
  }
  const slot=EQUIPMENT[item.kind]?.slot;
  if(item.army_group_id||item.person_id||item.garrison||item.price||item.ready_at||item.durability<=0||!['weapon','shield','armor','ammo'].includes(slot))throw fail('Objet non disponible ou incompatible');
  const used=g.equipment.filter(e=>e.slot===slot).length;
  if(slot!=='ammo'&&used>=g.soldiers)throw fail('Tous les emplacements de ce type sont occupés');
  await c.query('UPDATE origins_equipment SET army_group_id=$2 WHERE id=$1',[itemId,g.id]);return {ok:true,message:'Objet équipé : '+EQUIPMENT[item.kind].name};
 }
 if(action==='hunt'){
  if(!g||g.arrival_at||!g.soldiers)throw fail('Armée indisponible');
  if(g.commander_lost&&!g.commander_id)throw fail('Nomme un nouveau commandant avant de combattre');
  const target=Number(body.targetId);if(!Number.isSafeInteger(target)||target<1)throw fail('Créature invalide',400);
  const m=(await c.query('SELECT m.* FROM origins_creatures m JOIN origins_discoveries d ON d.player_id=$1 AND d.x=m.x AND d.y=m.y WHERE m.id=$2 AND m.hp>0',[id,target])).rows[0];
  if(!m)throw fail('Cette créature doit être découverte et encore en vie');
  if(p.race!=='toad'&&(m.kind==='serpent'||CREATURES[m.kind]?.aquatic===true)!==(p.race==='mermaid'))throw fail('Cette chasse nécessite une armée adaptée au milieu aquatique ou terrestre');
  const distance=Math.hypot(m.x-g.x,m.y-g.y);
  if(distance<=1.5)return resolveHunt(c,id,target,g.id,null);
  const speed=Math.min(...Object.keys(g.composition).filter(k=>g.composition[k]>0).map(k=>unitById[k].speed));
  const seconds=Math.max(15,Math.ceil(distance*60/speed));
  await c.query("UPDATE origins_army_groups SET target_x=$2,target_y=$3,depart_x=NULL,depart_y=NULL,depart_at=now(),arrival_at=now()+$4*interval '1 second',hunt_target=$5 WHERE id=$1",[g.id,m.x,m.y,seconds,target]);
  return {ok:true,marching:true,seconds,message:'⚔️ '+g.name+' part chasser '+(CREATURES[m.kind]?.name||'la créature')+' · arrivée dans '+(seconds<120?seconds+' s':Math.ceil(seconds/60)+' min')+', le combat se lancera tout seul'};
 }
 if(action==='recall'){
  if(!g||!g.soldiers)throw fail('Armée indisponible');
  const homeX=Number(p.x),homeY=Number(p.y);
  if(g.arrival_at&&!g.hunt_target&&Number(g.target_x)===homeX&&Number(g.target_y)===homeY)
   return {ok:true,message:g.name+' rentre déjà au village'};
  if(!g.arrival_at&&Number(g.x)===homeX&&Number(g.y)===homeY)
   return {ok:true,message:g.name+' est déjà au village'};
  const from=armyTravelPosition(g);
  const speed=Math.min(...Object.keys(g.composition).filter(k=>g.composition[k]>0).map(k=>unitById[k].speed));
  const seconds=Math.max(15,Math.ceil(Math.hypot(homeX-from.x,homeY-from.y)*60/speed));
  await c.query(`UPDATE origins_army_groups
   SET target_x=$2,target_y=$3,depart_x=$4,depart_y=$5,depart_at=now(),
       arrival_at=now()+$6*interval '1 second',hunt_target=NULL
   WHERE id=$1 AND player_id=$7`,[g.id,homeX,homeY,from.x,from.y,seconds,id]);
  return {ok:true,seconds,message:g.name+' rentre au village · '+seconds+' s'};
 }
 if(action==='move'){
  if(!g||g.arrival_at||!g.soldiers)throw fail('Armée indisponible');
  const x=Number(body.x),y=Number(body.y);
  if(!Number.isInteger(x)||!Number.isInteger(y)||!validateCoord(x,y))throw fail('Destination invalide',400);
  const home=x===p.x&&y===p.y;
  if(!home&&!(await c.query('SELECT 1 FROM origins_discoveries WHERE player_id=$1 AND x=$2 AND y=$3',[id,x,y])).rowCount)throw fail('Destination non découverte');
  if(!home&&p.race!=='toad'&&((terrain(x,y)==='water')!==(p.race==='mermaid')))throw fail('Terrain incompatible');
  const distance=Math.hypot(x-g.x,y-g.y);if(!distance)throw fail('Armée déjà sur place');
  const speed=Math.min(...Object.keys(g.composition).filter(k=>g.composition[k]>0).map(k=>unitById[k].speed));
  const seconds=Math.max(15,Math.ceil(distance*60/speed));
  await c.query("UPDATE origins_army_groups SET target_x=$2,target_y=$3,depart_x=NULL,depart_y=NULL,depart_at=now(),arrival_at=now()+$4*interval '1 second',hunt_target=NULL WHERE id=$1",[g.id,x,y,seconds]);
  return {ok:true,message:g.name+' en marche · '+seconds+' s'};
 }
 if(action==='delete'||action==='edit'){
  if(!g||g.arrival_at||g.x!==p.x||g.y!==p.y)throw fail('L’armée doit être au village');
  if(action==='delete'){const hp=normalizeHP(a.unassignedHP,a.unassigned),xp=normalizeXP(a.unassignedXP,a.unassigned);for(const [k,arr] of Object.entries(g.unit_hp||{})){hp[k]=[...(hp[k]||[]),...arr];xp[k]=[...(xp[k]||[]),...(g.unit_xp[k]||[])];}await c.query('UPDATE origins_troops SET unit_hp=$2::jsonb,unit_xp=$3::jsonb WHERE player_id=$1',[id,JSON.stringify(hp),JSON.stringify(xp)]);await c.query('DELETE FROM origins_army_groups WHERE id=$1',[g.id]);return {ok:true,message:'Armée dissoute, unités rendues à la garnison'};}
 }else if(action!=='create')throw fail('Action invalide',400);
 if(action==='create'&&a.groups.length>=12)throw fail('Maximum 12 armées');
 const name=String(body.name||'').trim();if(name.length<2||name.length>40)throw fail('Nom de 2 à 40 caractères requis',400);
 const commander=body.commanderId?Number(body.commanderId):null;
 if(commander!==null){
  if(!Number.isSafeInteger(commander)||!(await c.query('SELECT 1 FROM origins_people WHERE id=$1 AND player_id=$2 AND age>=16 AND health>20 AND secondary_city_id IS NULL AND training_until_day IS NULL AND (job=$3 OR id=$4)',[commander,id,'combattant',g?.commander_id||null])).rowCount)throw fail('Commandant indisponible : un combattant formé est requis');
  if(a.groups.some(q=>String(q.id)!==String(g?.id)&&String(q.commander_id)===String(commander)))throw fail('Commandant déjà affecté');
 }
 const composition={},raw=body.composition;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw fail('Composition invalide',400);
 for(const [k,n] of Object.entries(raw)){if(!unitById[k]||!Number.isInteger(n)||n<0||n>Number(a.unassigned[k]||0)+Number(g?.composition?.[k]||0))throw fail('Unités indisponibles');if(n)composition[k]=n;}
 if(!totalUnits(composition))throw fail('Sélectionne au moins une unité');
 if(g){const map={};for(const [item,t] of Object.entries(g.unit_equipment||{})){if(t.index<Number(composition[t.kind]||0))map[item]=t;else await c.query('UPDATE origins_equipment SET army_group_id=NULL WHERE id=$1 AND army_group_id=$2',[item,g.id]);}await saveUnitGear(c,g,map);}
 const freeHP=normalizeHP(a.unassignedHP,a.unassigned),assignedHP={};for(const [k,arr] of Object.entries(g?.unit_hp||{}))freeHP[k]=[...arr,...(freeHP[k]||[])];for(const [k,n] of Object.entries(composition))assignedHP[k]=(freeHP[k]||[]).splice(0,n);await c.query('UPDATE origins_troops SET unit_hp=$2::jsonb WHERE player_id=$1',[id,JSON.stringify(freeHP)]);
 const freeXP=normalizeXP(a.unassignedXP,a.unassigned),assignedXP={};for(const [k,arr] of Object.entries(g?.unit_xp||{}))freeXP[k]=[...arr,...(freeXP[k]||[])];for(const [k,n] of Object.entries(composition))assignedXP[k]=(freeXP[k]||[]).splice(0,n);await c.query('UPDATE origins_troops SET unit_xp=$2::jsonb WHERE player_id=$1',[id,JSON.stringify(freeXP)]);
  if(action==='create')await c.query('INSERT INTO origins_army_groups(player_id,name,commander_id,composition,x,y,unit_hp,unit_xp) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7::jsonb,$8::jsonb)',[id,name,commander,JSON.stringify(composition),p.x,p.y,JSON.stringify(assignedHP),JSON.stringify(assignedXP)]);
 else await c.query('UPDATE origins_army_groups SET name=$2,commander_id=$3,composition=$4::jsonb,unit_hp=$5::jsonb,unit_xp=$6::jsonb,commander_lost=CASE WHEN $3::bigint IS NOT NULL THEN false ELSE commander_lost END WHERE id=$1',[g.id,name,commander,JSON.stringify(composition),JSON.stringify(assignedHP),JSON.stringify(assignedXP)]);
 return {ok:true,message:'Armée '+name+' enregistrée'};
 }));
 app.post('/api/military/train',auth,throttle('military-train',20,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,p=(await c.query('SELECT wood,food,stone FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0],a=await army(c,id);
 if(a.training_until||a.soldiers>=a.capacity)throw fail('Capacité des casernes atteinte ou formation en cours');
 const u=a.catalog.find(x=>x.id===(req.body?.unitId||'warrior'));if(!u)throw fail('Unité inconnue',400);if(u.locked)throw fail(u.locked);
 if(p.wood<u.cost.wood||p.food<u.cost.food||p.stone<u.cost.stone)throw fail('Ressources insuffisantes');
 await c.query('UPDATE origins_players SET wood=wood-$2,food=food-$3,stone=stone-$4 WHERE id=$1',[id,u.cost.wood,u.cost.food,u.cost.stone]);
 if(u.gear==='bow'){
 const bow=(await c.query("SELECT id FROM origins_equipment WHERE player_id=$1 AND kind='bow' AND person_id IS NULL AND army_group_id IS NULL AND price IS NULL AND ready_at IS NULL AND durability>0 ORDER BY garrison DESC,id LIMIT 1 FOR UPDATE",[id])).rows[0];
 if(!bow)throw fail('Arc disponible requis');
 await c.query('UPDATE origins_equipment SET garrison=true WHERE id=$1',[bow.id]);
 }
 await c.query("UPDATE origins_troops SET training_until=now()+$2*interval '1 minute',training_kind=$3 WHERE player_id=$1",[id,u.minutes,u.id]);return {ok:true,message:'Formation : '+u.name+' ('+u.minutes+' min)'};
 }));
 app.post('/api/military/raid',auth,throttle('military-raid',10,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,target=Number(req.body?.targetId),groupId=req.body?.groupId;
 if(!Number.isSafeInteger(target)||target<1||!groupId)throw fail('Bâtiment et armée requis',400);
 const initial=(await c.query('SELECT player_id FROM origins_buildings WHERE id=$1',[target])).rows[0];
 if(!initial||String(initial.player_id)===String(id))throw fail('Cible adverse requise');
 const defender=initial.player_id;
 const players=(await c.query('SELECT * FROM origins_players WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[[id,defender]])).rows;
 const p=players.find(q=>String(q.id)===String(id)),enemy=players.find(q=>String(q.id)===String(defender));
 if(!p||!enemy)throw fail('Joueur indisponible');
 const b=(await c.query('SELECT b.* FROM origins_buildings b JOIN origins_discoveries d ON d.player_id=$1 AND d.x=b.x AND d.y=b.y WHERE b.id=$2 AND b.player_id=$3 FOR UPDATE OF b',[id,target,defender])).rows[0];
 if(!b)throw fail('Bâtiment non découvert ou indisponible');
 if(Date.now()-Date.parse(enemy.created_at)<86400000||Date.now()-Date.parse(p.created_at)<86400000)throw fail('Protection des nouveaux joueurs : 24 heures');
 if(p.race!=='toad'&&(terrain(b.x,b.y)==='water')!==(p.race==='mermaid'))throw fail('Terrain incompatible');
 const pair=[id,defender].sort((a,b)=>Number(a)-Number(b));
 if((await c.query("SELECT 1 FROM origins_diplomacy WHERE a=$1 AND b=$2 AND treaty='alliance' UNION ALL SELECT 1 FROM origins_diplomatic_pacts WHERE a=$1 AND b=$2 AND active AND kind='pact'",pair)).rowCount)throw fail('Un accord de paix protège cette tribu');
 if((await c.query("SELECT 1 FROM origins_building_raids WHERE attacker_id=$1 AND defender_id=$2 AND last_at>now()-interval '1 hour'",[id,defender])).rowCount)throw fail('Cette tribu a déjà été attaquée par toi dans la dernière heure');
 await processArrivedHunts(c,id);await processArrivedHunts(c,defender);
 const a=await army(c,id),d=await army(c,defender),force=combatRoster(a,groupId,b.x,b.y);
 if(!force.group||!force.soldiers)throw fail('Armée disponible requise');
 const guards=d.groups.filter(g=>!g.arrival_at&&Math.hypot(g.x-b.x,g.y-b.y)<=1.5);
 const garrisonInRange=Math.hypot(enemy.x-b.x,enemy.y-b.y)<=12;
 const garrisonDefense=garrisonInRange?individualPower(d.unassigned,'defense',d.race,d.unassignedXP):0;
 const defense=(Number(b.level)*3+guards.reduce((n,g)=>n+g.boostedDefense,0)+garrisonDefense)*swampDefense(d.race,b.x,b.y);
 const garrisonAttack=garrisonInRange&&d.unassignedSoldiers?await arrowAttack(c,defender,d.unassigned,d.unassignedXP,d.race,null,false):0;
 // Fortification holds the objective; only troops return fire, once across the attacking force.
 const counterPressure=(garrisonAttack+guards.reduce((n,g)=>n+g.boostedAttack,0))/force.soldiers;
 const attack=Math.round(await arrowAttack(c,id,force.composition,force.unit_xp,a.race,force.group.id,true,force.group))+Number(force.composition?.racial_toad||0);let victory=attack>=defense;
 await wearUnitGear(c,force.group,force.composition);
 const wounds=woundUnits(force,force.composition,counterPressure,force.boostedDefense,{allowZero:true}),loss=wounds.loss;
 await applyLoss(c,id,a,force,wounds.remaining,wounds.hp,wounds.survivors);
 victory=victory&&force.soldiers>loss;
 const chief=await commanderCombat(c,id,force,counterPressure,loss,force.boostedDefense,victory,{allowZero:true});victory=victory&&!chief.dead;
 await rewardGroup(c,id,force,wounds,Math.min(attack,defense),victory);
 const loot={wood:0,stone:0,food:0};
 if(victory&&force.soldiers>loss){
 const caps=playerStorageCaps?await playerStorageCaps(c,id):{};
 for(const k of Object.keys(loot))loot[k]=Math.max(0,Math.floor(Math.min(Number(enemy[k]||0)*.10,Number(b.level)*10,(force.soldiers-loss)*5,Number(caps[k]??1000)-Number(p[k]||0))));
 await c.query('UPDATE origins_players SET wood=wood-$2,stone=stone-$3,food=food-$4 WHERE id=$1',[defender,loot.wood,loot.stone,loot.food]);
 await c.query('UPDATE origins_players SET wood=wood+$2,stone=stone+$3,food=food+$4 WHERE id=$1',[id,loot.wood,loot.stone,loot.food]);
 }
 await c.query('INSERT INTO origins_building_raids(attacker_id,defender_id) VALUES($1,$2) ON CONFLICT(attacker_id,defender_id) DO UPDATE SET last_at=now()',[id,defender]);
 const message=(victory?'Raid réussi':'Raid repoussé')+' · '+enemy.name+' · '+loss+' pertes · Butin : '+loot.wood+' bois, '+loot.stone+' pierre, '+loot.food+' nourriture';
 await event(c,id,message);await event(c,defender,'Raid de '+p.name+' sur ton bâtiment '+(militaryBuildingNames[b.kind]||'Bâtiment')+' ('+b.x+', '+b.y+') : '+(victory?'pillage':'repoussé')+' · '+loot.wood+' bois, '+loot.stone+' pierre, '+loot.food+' nourriture perdus.');
 return {ok:true,victory,loss,loot,message};
 }));
 app.post('/api/military/attack',auth,throttle('military-attack',10,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,target=Number(req.body?.targetId);await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);const a=await army(c,id);
 const f=(await c.query(`SELECT f.* FROM origins_factions f JOIN origins_discoveries d ON d.player_id=$1 AND d.x=f.x AND d.y=f.y WHERE f.id=$2 AND f.kind='barbarian' AND f.strength>0 FOR UPDATE OF f`,[id,target])).rows[0];
 if(!f)throw fail('Camp barbare non découvert');
 const force=combatRoster(a,req.body?.groupId,f.x,f.y);
 if((!force.group&&Math.hypot(f.x-req.player.x,f.y-req.player.y)>12)||force.soldiers<1)throw fail('Armée disponible à proximité nécessaire');
 const attackBonus=force.group?0:await garrisonEquipment(c,id,force.soldiers,'attack');
 const defenseBonus=force.group?0:await garrisonEquipment(c,id,force.soldiers,'defense');
 const effectiveDefense=force.group?equippedPower(force.composition,'defense',a.race,force.unit_xp,force.group):force.defense*(1+defenseBonus);
 const damage=Math.min(f.strength,Math.round((await arrowAttack(c,id,force.composition,force.unit_xp,a.race,force.group?.id??null,true,force.group))*(1+attackBonus))+Number(force.composition?.racial_toad||0)),wounds=woundUnits(force,force.composition,Number(f.strength)/3,effectiveDefense*swampDefense(a.race,f.x,f.y)),loss=wounds.loss;
 await wearUnitGear(c,force.group,force.composition);
 await c.query('UPDATE origins_factions SET strength=strength-$2 WHERE id=$1',[target,damage]);await applyLoss(c,id,a,force,wounds.remaining,wounds.hp,wounds.survivors);
 const chief=await commanderCombat(c,id,force,Number(f.strength)/3,loss,effectiveDefense*swampDefense(a.race,f.x,f.y),damage>=Number(f.strength));const victory=damage>=Number(f.strength)&&!chief.dead;
 await rewardGroup(c,id,force,wounds,damage,victory);
 let loot=null;
 if(victory){
  await recordBarbarianVictory(c,id,f.id);
  const level=Number(f.camp_level)||1;
  loot={wood:10*level+Math.min(20,Number(f.camp_wood)||0),food:8*level+Math.min(20,Number(f.camp_food)||0),stone:5*level};
  // Le butin ne dépasse jamais les capacités de stockage du village.
  if(playerStorageCaps){const caps=await playerStorageCaps(c,id),stock=(await c.query('SELECT wood,food,stone FROM origins_players WHERE id=$1',[id])).rows[0];for(const k of ['wood','food','stone'])loot[k]=Math.max(0,Math.min(loot[k],Math.floor(Number(caps[k]??Infinity)-Number(stock[k]||0))));}
  await c.query('UPDATE origins_players SET wood=wood+$2,food=food+$3,stone=stone+$4 WHERE id=$1',[id,loot.wood,loot.food,loot.stone]);
  await c.query('UPDATE origins_factions SET conquered_by=$2,camp_wood=0,camp_food=0 WHERE id=$1',[target,id]);
  await event(c,id,'Camp barbare conquis : '+loot.wood+' bois, '+loot.food+' nourriture et '+loot.stone+' pierre.');
 }
 await event(c,id,'Combat contre '+f.name+' : '+damage+' ennemis repoussés, '+loss+' soldats démobilisés.');return {ok:true,victory,damage,loss,loot,commander:chief};
 }));
 // V71 : combat contre une créature, partagé par l'attaque immédiate et l'armée envoyée en chasse.
 async function resolveHunt(c,id,target,groupId,units){
 const p=(await c.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0],a=await army(c,id);
 const m=(await c.query('SELECT m.* FROM origins_creatures m JOIN origins_discoveries d ON d.player_id=$1 AND d.x=m.x AND d.y=m.y WHERE m.id=$2 AND m.hp>0 FOR UPDATE OF m',[id,target])).rows[0];
 if(!m)throw fail('Cette créature doit être découverte et encore en vie');
 const def=CREATURES[m.kind];if(!def)throw fail('Créature inconnue');
 if(p.race!=='toad'&&(m.kind==='serpent'||CREATURES[m.kind]?.aquatic===true)!==(p.race==='mermaid'))throw fail('Cette chasse nécessite une garnison adaptée au milieu aquatique ou terrestre');
 const force=combatRoster(a,groupId,m.x,m.y);
 const chosen=units??force.composition;if(!chosen||typeof chosen!=='object'||Array.isArray(chosen))throw fail('Composition invalide',400);
 const selected={};for(const [k,n] of Object.entries(chosen)){if(!unitById[k]||!Number.isInteger(n)||n<0||n>Number(force.composition[k]||0))throw fail('Unités indisponibles');if(n)selected[k]=n;}
 const total=Object.values(selected).reduce((x,y)=>x+y,0);if(!total)throw fail('Sélectionne au moins une unité');
 const selectedXP=normalizeXP(force.unit_xp,selected);
 const attackBonus=force.group?0:await garrisonEquipment(c,id,total,'attack');
 const defenseBonus=force.group?0:await garrisonEquipment(c,id,total,'defense');
 const attack=Math.round((await arrowAttack(c,id,selected,selectedXP,a.race,force.group?.id??null,true,force.group))*(1+attackBonus))+Number(selected.racial_toad||0),defense=Math.round(equippedPower(selected,'defense',a.race,selectedXP,force.group)*(1+defenseBonus)*swampDefense(a.race,m.x,m.y));
 await wearUnitGear(c,force.group,selected);
 const damage=Math.min(Number(m.hp),attack);let victory=damage>=Number(m.hp);
 const wounds=def.attack>0?woundUnits(force,selected,def.attack,defense):{remaining:{...force.composition},hp:normalizeHP(force.unit_hp,force.composition),xp:normalizeXP(force.unit_xp,force.composition),participants:Object.fromEntries(Object.entries(force.composition).map(([k,n])=>[k,Array.from({length:Number(n)||0},(_,i)=>i<Number(selected[k]||0))])),loss:0};const loss=wounds.loss;
 await applyLoss(c,id,a,force,wounds.remaining,wounds.hp,wounds.survivors);
 const chief=def.attack>0?await commanderCombat(c,id,force,def.attack,loss,defense,victory):{dead:false,damage:0};victory=victory&&!chief.dead;
 await rewardGroup(c,id,force,wounds,damage,victory);
 let loot={};if(victory){
  const caps=playerStorageCaps?await playerStorageCaps(c,id):{};for(const [k,n] of Object.entries(def.loot))loot[k]=Math.max(0,Math.min(n,Math.floor(Number(caps[k]??1000)-Number(p[k]||0))));
  await c.query('UPDATE origins_players SET food=food+$2,stone=stone+$3,knowledge=knowledge+$4 WHERE id=$1',[id,loot.food||0,loot.stone||0,loot.knowledge||0]);
  for(const [k,n] of Object.entries(def.rareLoot||{})){await c.query("INSERT INTO origins_rare_inventory(player_id,kind,quantity) VALUES($1,$2,$3) ON CONFLICT(player_id,kind) DO UPDATE SET quantity=origins_rare_inventory.quantity+EXCLUDED.quantity",[id,k,n]);}
  if(def.gearLoot&&EQUIPMENT[def.gearLoot]&&Math.random()<.35)await c.query("INSERT INTO origins_equipment(player_id,kind,durability,quality) VALUES($1,$2,100,'rare')",[id,def.gearLoot]);
  await c.query("UPDATE origins_creatures SET hp=0,respawn_at=now()+$2*interval '1 minute' WHERE id=$1",[target,def.site?180:30]);
  await c.query("INSERT INTO origins_combat_victories(winner_id,opponent_kind,opponent_id,battle_key) VALUES($1,'npc',$2,$3) ON CONFLICT DO NOTHING",[id,target,'creature:'+target+':'+m.spawn_cycle]);
 }else if(damage>=Number(m.hp))await c.query("UPDATE origins_creatures SET hp=0,respawn_at=now()+interval '30 minutes' WHERE id=$1",[target]);else await c.query('UPDATE origins_creatures SET hp=hp-$2 WHERE id=$1',[target,damage]);
 const message=(chief.dead?'Défaite : commandant mort':victory?'Victoire':'Combat inachevé')+' contre '+def.name+' · '+damage+' dégâts · '+loss+' unité(s) perdue(s)'+(victory?' · Butin : '+Object.entries(loot).map(([k,n])=>n+' '+({food:'nourriture',stone:'pierre',knowledge:'savoir'}[k])).join(', '):'');
 await c.query("INSERT INTO origins_village_events(player_id,kind,message,created_day,details) VALUES($1,'military',$2,$3,$4::jsonb)",[id,message,worldDay(),JSON.stringify({title:'Rapport de combat PvE',guide:message})]);
 return {ok:true,victory,damage,loss,loot,message,commander:chief};
 }
 // Armées arrivées sur une créature ciblée : le combat se déclenche automatiquement.
 async function processArrivedHunts(c,id){
  const due=(await c.query('SELECT id,hunt_target,name FROM origins_army_groups WHERE player_id=$1 AND hunt_target IS NOT NULL AND arrival_at<=now() ORDER BY id FOR UPDATE',[id])).rows;
  for(const g of due){
   await c.query('UPDATE origins_army_groups SET hunt_target=NULL WHERE id=$1',[g.id]);
   await c.query('SAVEPOINT hunt_arrival');
   try{await resolveHunt(c,id,Number(g.hunt_target),g.id,null);await c.query('RELEASE SAVEPOINT hunt_arrival');}
   catch(e){await c.query('ROLLBACK TO SAVEPOINT hunt_arrival');if(!e.status)throw e;await event(c,id,'⚔️ '+g.name+' est arrivée mais n’a pas pu combattre : '+e.message);}
  }
 }
 app.post('/api/military/hunt',auth,throttle('military-hunt',10,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,target=Number(req.body?.targetId);if(!Number.isSafeInteger(target)||target<1)throw fail('Créature invalide',400);
 await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);await processArrivedHunts(c,id);
 return resolveHunt(c,id,target,req.body?.groupId,req.body?.units);
 }));
 app.post('/api/military/influence',auth,throttle('city-influence',15,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,target=Number(req.body?.targetId);const p=(await c.query('SELECT food FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
 const f=(await visible(c,id)).find(x=>Number(x.id)===target&&x.kind==='city');if(!f||p.food<10)throw fail('Cité découverte et 10 nourriture nécessaires');
 const prior=(await c.query('SELECT * FROM origins_city_influence WHERE player_id=$1 AND faction_id=$2',[id,target])).rows[0];if(prior&&worldDay()-prior.last_day<3)throw fail('Attends trois jours de jeu');
 await c.query('UPDATE origins_players SET food=food-10 WHERE id=$1',[id]);await c.query(`INSERT INTO origins_city_influence(player_id,faction_id,influence,last_day) VALUES($1,$2,10,$3) ON CONFLICT(player_id,faction_id) DO UPDATE SET influence=LEAST(100,origins_city_influence.influence+10),last_day=EXCLUDED.last_day`,[id,target,worldDay()]);return {ok:true,message:'Don envoyé à '+f.name};
 }));
 app.post('/api/military/pact',auth,throttle('military-pact',20,60000),async(req,res)=>transaction(res,async c=>{
 const me=Number(req.player.id),target=Number(req.body?.targetId),kind=req.body?.kind,action=req.body?.action;
 if(!Number.isSafeInteger(target)||target===me||!['pact','passage','embassy','war'].includes(kind)||!['propose','accept','cancel'].includes(action))throw fail('Accord invalide',400);
 if(!(await c.query('SELECT 1 FROM origins_known_tribes WHERE player_id=$1 AND target_player_id=$2',[me,target])).rowCount)throw fail('Civilisation inconnue');
 const a=Math.min(me,target),b=Math.max(me,target);await c.query('SELECT pg_advisory_xact_lock($1::bigint)',[116000000+a]);
 const rows=(await c.query('SELECT * FROM origins_diplomatic_pacts WHERE a=$1 AND b=$2',[a,b])).rows,old=rows.find(x=>x.kind===kind);
 if(kind==='war')throw fail('Utilise le menu Diplomatie pour déclarer la guerre ou conclure la paix');
 if(action==='cancel'){await c.query('DELETE FROM origins_diplomatic_pacts WHERE a=$1 AND b=$2 AND kind=$3',[a,b,kind]);}
 else if(action==='accept'){if(!old||old.active||Number(old.proposed_by)!==target)throw fail('Aucune proposition reçue');await c.query('UPDATE origins_diplomatic_pacts SET active=true WHERE a=$1 AND b=$2 AND kind=$3',[a,b,kind]);}
 else{if(old)throw fail('Accord déjà présent');if(kind==='war'&&(rows.some(x=>x.active&&x.kind==='pact')||(await c.query("SELECT 1 FROM origins_diplomacy WHERE a=$1 AND b=$2 AND treaty='alliance'",[a,b])).rowCount))throw fail('Romps d’abord les accords de paix');if(kind!=='war'&&rows.some(x=>x.active&&x.kind==='war'))throw fail('La guerre doit être terminée');await c.query('INSERT INTO origins_diplomatic_pacts(a,b,kind,proposed_by,active) VALUES($1,$2,$3,$4,$5)',[a,b,kind,me,kind==='war']);}
 return {ok:true};
 }));
 let running=false;
 async function tick(){if(running)return;running=true;let c;try{c=await pool.connect();await c.query('BEGIN');
 const now=Math.floor(Date.now()/120000);await c.query('INSERT INTO origins_military_clock VALUES(1,0) ON CONFLICT DO NOTHING');const clock=(await c.query('SELECT last_tick FROM origins_military_clock WHERE id=1 FOR UPDATE')).rows[0];if(clock.last_tick>=now){await c.query('COMMIT');return;}
 await c.query('UPDATE origins_military_clock SET last_tick=$1 WHERE id=1',[now]);
 const players=(await c.query('SELECT id,x,y,created_at FROM origins_players ORDER BY id')).rows;
 // Spawn a beginner encounter near each settlement and rarer creatures farther away.
 const mobs=(await c.query('SELECT * FROM origins_creatures ORDER BY id')).rows;
 for(const m of mobs){const d=CREATURES[m.kind];if(!d)continue;if(Number(m.hp)<=0&&m.respawn_at&&Date.parse(m.respawn_at)<=Date.now()){await c.query('UPDATE origins_creatures SET hp=$2,spawn_cycle=spawn_cycle+1,respawn_at=NULL WHERE id=$1',[m.id,d.hp]);m.hp=d.hp;}
 if(d.site||Number(m.hp)<=0||now-Number(m.last_move_tick)<3)continue;
 const dir=[[1,0],[-1,0],[0,1],[0,-1]][Math.floor(Math.random()*4)],x=m.x+dir[0],y=m.y+dir[1];
 if(!validateCoord(x,y)||Math.hypot(x-m.home_x,y-m.home_y)>3||!d.biomes.includes(terrain(x,y))||players.some(p=>Math.hypot(p.x-x,p.y-y)<3)||mobs.some(q=>q.x===x&&q.y===y))continue;
 if((await c.query('SELECT 1 FROM origins_buildings WHERE x=$1 AND y=$2 LIMIT 1',[x,y])).rowCount)continue;
 await c.query('UPDATE origins_creatures SET x=$2,y=$3,last_move_tick=$4 WHERE id=$1',[m.id,x,y,now]);m.x=x;m.y=y;
 }
 for(const p of players){for(const tier of [1,2,3]){
 if(mobs.length>=Math.min(600,players.length*3))break;
 const radius=tier===1?10:tier===2?18:32;
 if(mobs.some(m=>Math.hypot(m.home_x-p.x,m.home_y-p.y)<=radius&&((tier===1&&CREATURES[m.kind]?.level===1)||(tier===2&&CREATURES[m.kind]?.level===2)||(tier===3&&CREATURES[m.kind]?.level>=3))))continue;
 for(let i=0;i<24;i++){const angle=Math.random()*Math.PI*2,r=tier===1?3+Math.random()*5:tier===2?6+Math.random()*5:10+Math.random()*18,x=Math.round(p.x+Math.cos(angle)*r),y=Math.round(p.y+Math.sin(angle)*r);
 if(!validateCoord(x,y)||players.some(q=>Math.hypot(q.x-x,q.y-y)<3)||mobs.some(q=>q.x===x&&q.y===y))continue;
 const biome=terrain(x,y),choices=Object.entries(CREATURES).filter(([k,d])=>!d.site&&d.biomes.includes(biome)&&(tier===1?d.level===1:tier===2?d.level===2:d.level>=3));if(!choices.length)continue;
 if((await c.query('SELECT 1 FROM origins_buildings WHERE x=$1 AND y=$2 LIMIT 1',[x,y])).rowCount)continue;
 const [kind,d]=choices[Math.floor(Math.random()*choices.length)];const m=(await c.query('INSERT INTO origins_creatures(kind,x,y,home_x,home_y,hp,last_move_tick) VALUES($1,$2,$3,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *',[kind,x,y,d.hp,now])).rows[0];if(m){mobs.push(m);break;}
 }
 }}
 // Stationary points of interest have an independent spawn budget.
 for(const p of players){
 for(const category of ['ruines','trésor','donjon']){
 if(mobs.filter(m=>CREATURES[m.kind]?.site).length>=Math.min(450,players.length*4))break;
 if(mobs.some(m=>CREATURES[m.kind]?.category===category&&Math.hypot(m.home_x-p.x,m.home_y-p.y)<(category==='donjon'?25:14)))continue;
 for(let i=0;i<32;i++){
 const angle=Math.random()*Math.PI*2,r=category==='donjon'?12+Math.random()*15:5+Math.random()*9,x=Math.round(p.x+Math.cos(angle)*r),y=Math.round(p.y+Math.sin(angle)*r);
 if(!validateCoord(x,y)||players.some(q=>Math.hypot(q.x-x,q.y-y)<4)||mobs.some(q=>q.x===x&&q.y===y))continue;
 const choices=Object.entries(CREATURES).filter(([k,d])=>d.category===category&&d.biomes.includes(terrain(x,y)));if(!choices.length)continue;
 if((await c.query('SELECT 1 FROM origins_buildings WHERE x=$1 AND y=$2 LIMIT 1',[x,y])).rowCount)continue;
 const [kind,d]=choices[Math.floor(Math.random()*choices.length)];
 const m=(await c.query('INSERT INTO origins_creatures(kind,x,y,home_x,home_y,hp,last_move_tick) VALUES($1,$2,$3,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *',[kind,x,y,d.hp,now])).rows[0];if(m){mobs.push(m);break;}
 }
 }
 }
 const mature=players.filter(p=>Date.now()-Date.parse(p.created_at)>5*1800000);
 const factions=(await c.query('SELECT * FROM origins_factions WHERE strength>0 ORDER BY id')).rows;
 for(const p of players){for(const kind of ['city','barbarian']){
 if(kind==='barbarian'&&!mature.includes(p))continue;
 if(factions.some(f=>f.kind===kind&&Math.hypot(f.home_x-p.x,f.home_y-p.y)<45))continue;
 if(factions.filter(f=>f.kind===kind).length>=80)continue;
 for(let i=0;i<12;i++){const angle=Math.random()*Math.PI*2,r=kind==='city'?12+Math.random()*15:10+Math.random()*8,x=Math.round(p.x+Math.cos(angle)*r),y=Math.round(p.y+Math.sin(angle)*r);
 if(!validateCoord(x,y)||terrain(x,y)==='water'||players.some(q=>Math.hypot(q.x-x,q.y-y)<10))continue;
 const specialty=['agricole','militaire','scientifique','commerciale','culturelle','industrielle'][Math.floor(Math.random()*6)];
 const f=(await c.query('INSERT INTO origins_factions(kind,name,specialty,x,y,home_x,home_y,strength,last_tick) VALUES($1,$2,$3,$4,$5,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING *',[kind,kind==='city'?'Cité de '+['Brume','Roche','Aube','Lune','Sève','Vent'][Math.floor(Math.random()*6)]+' '+x:'Camp barbare de '+['Roche','Cendre','Brume','Fer','Loup','Ronces'][Math.floor(Math.random()*6)]+' '+x,kind==='city'?specialty:null,x,y,kind==='city'?8:2+Math.floor(Math.random()*3),now])).rows[0];if(f){factions.push(f);break;}
 }
 }}
 // Camps stay at their home coordinates; growth and raids are limited to game days.
 const day=worldDay();
 for(const f of factions.filter(x=>x.kind==='barbarian'&&Number(x.camp_day)<day)){
  const near=mature.filter(p=>Math.hypot(p.x-f.home_x,p.y-f.home_y)<=12).sort((a,b)=>Math.hypot(a.x-f.home_x,a.y-f.home_y)-Math.hypot(b.x-f.home_x,b.y-f.home_y))[0];
  const p=near?(await c.query('SELECT id,wood,food FROM origins_players WHERE id=$1 FOR UPDATE SKIP LOCKED',[near.id])).rows[0]:null;
  const camp=(await c.query('SELECT * FROM origins_factions WHERE id=$1 AND strength>0 FOR UPDATE SKIP LOCKED',[f.id])).rows[0];if(!camp||Number(camp.camp_day)>=day)continue;
  let level=Math.max(1,Math.min(5,Number(camp.camp_level)||1)),strength=Number(camp.strength);
  let wood=Math.min(100,Number(camp.camp_wood)+3*level),food=Math.min(100,Number(camp.camp_food)+4*level);
  if(strength<campCapacity[level]&&food>=3){strength++;food-=3;}
  if(level<5&&wood>=20*level&&food>=15*level&&strength>=campCapacity[level]){wood-=20*level;food-=15*level;level++;}
  // Dispatch a raid without moving or destroying the permanent camp.
  if(p&&Number(camp.camp_day)>=0&&strength>=3&&(day+Number(camp.id))%3===0){
   const a=await army(c,p.id);
   if(day-Number(a.last_raid_day)>=1){
    const guards=Number((await c.query("SELECT COALESCE(sum(level),0)::int AS n FROM origins_buildings WHERE player_id=$1 AND kind='guard'",[p.id])).rows[0].n);
    const bonus=await garrisonEquipment(c,p.id,a.unassignedSoldiers,'defense');
    const homeGroups=a.groups.filter(g=>!g.arrival_at&&Number(g.x)===Number(near.x)&&Number(g.y)===Number(near.y));
    const homeDefense=individualPower(a.unassigned,'defense',a.race,a.unassignedXP)*(1+bonus)+homeGroups.reduce((n,g)=>n+equippedPower(g.composition,'defense',a.race,g.unit_xp,g),0);
    for(const g of homeGroups)await wearUnitGear(c,g,g.composition);
    const defense=Math.round((homeDefense+guards)*swampDefense(a.race,near.x,near.y));
    const raid=Math.max(1,Math.min(strength-1,2+level));
    if(defense>=raid){strength=Math.max(1,strength-raid);await event(c,p.id,'La garnison a repoussé un raid du '+camp.name+'.');}
    else{
     const stolenFood=Math.min(Math.max(0,Number(p.food)-12),2+level),stolenWood=Math.min(Math.max(0,Number(p.wood)-8),level);
     await c.query('UPDATE origins_players SET food=food-$2,wood=wood-$3 WHERE id=$1',[p.id,stolenFood,stolenWood]);
     food=Math.min(100,food+stolenFood);wood=Math.min(100,wood+stolenWood);
     await event(c,p.id,'Raid du '+camp.name+' : '+stolenFood+' nourriture et '+stolenWood+' bois perdus.');
    }
    await c.query('UPDATE origins_troops SET last_raid_day=$2 WHERE player_id=$1',[p.id,day]);
   }
  }
  await c.query('UPDATE origins_factions SET camp_level=$2,strength=$3,camp_wood=$4,camp_food=$5,camp_day=$6,last_tick=$7 WHERE id=$1',[camp.id,level,strength,wood,food,day,now]);
 }
 await c.query('COMMIT');
 }catch(e){if(c)await c.query('ROLLBACK');console.error('military tick',e);}finally{if(c)c.release();running=false;}}
 return {start(){void tick();const timer=setInterval(tick,120000);timer.unref?.();}};
}
