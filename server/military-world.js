import {garrisonEquipment} from './equipment.js';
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
 ['dwarf','Garde runique','🛡️',4,6,170,1,1],['elf','Archer sylvestre','🏹',6,2,85,3,5],['dragon','Cracheur de flammes','🔥',7,2,110,2,3],['orc','Berserker','🪓',7,2,115,3,1],['fairy','Mage féerique','✨',5,3,80,3,4],['mermaid','Guerrière des abysses','🔱',5,4,110,3,2],['naga','Lancier venimeux','🐍',6,3,100,3,2],['golem','Colosse de pierre','🗿',3,7,190,1,1],['ant','Fourmi légionnaire','🐜',4,5,115,3,1],['myconid','Semeur de spores','🍄',5,4,105,1,3],['centaur','Archer monté','🏹',5,2,100,5,4],['penguin','Garde glaciaire','❄️',4,5,140,2,1],['toad','Guerrier des marais','🐸',5,3,105,4,2],['human','Chevalier royal','👑',5,4,130,3,1],['troll','Briseur de murailles','🪨',7,2,140,1,1],['tree','Gardien ancestral','🌳',4,6,160,1,2]
 ].map(([race,name,icon,atk,def,hp,spd,range])=>unit('racial_'+race,name,icon,4,atk,def,hp,spd,range,20,20,20,12,'equipment_stone_spear',null,race))
];
const unitById=Object.fromEntries(MILITARY_UNITS.map(u=>[u.id,u]));
function rosterAtTotal(raw,total){const r={};for(const u of MILITARY_UNITS){const n=Math.max(0,Math.floor(Number(raw?.[u.id])||0));if(n)r[u.id]=n;}let count=Object.values(r).reduce((a,b)=>a+b,0);if(count<total)r.warrior=(r.warrior||0)+total-count;for(const u of [...MILITARY_UNITS].reverse()){if(count<=total)break;const loss=Math.min(r[u.id]||0,count-total);if(loss){r[u.id]-=loss;count-=loss;}}return r;}
function power(roster,key){return Object.entries(roster).reduce((n,[id,count])=>n+count*(unitById[id]?.[key]||2),0);}

export const troopCapacity=levels=>levels.reduce((n,l)=>n+([0,3,6,10,15,25][Math.max(1,Math.min(5,Number(l)))]||0),0);
export async function installMilitary({app,pool,auth,throttle,worldDay,terrain,validateCoord}){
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
 const campCapacity=[0,5,8,12,18,25];
 const recordBarbarianVictory=(c,id,factionId)=>c.query("INSERT INTO origins_combat_victories(winner_id,opponent_kind,opponent_id,battle_key) VALUES($1,'barbarian',$2,$3) ON CONFLICT(battle_key) DO NOTHING",[id,factionId,'barbarian:'+factionId]);
 const fail=(message,status=409)=>Object.assign(Error(message),{status});
 const event=(c,id,message)=>c.query("INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,'military',$2,$3)",[id,message,worldDay()]);
 const transaction=async(res,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');res.json(value);}catch(e){await c.query('ROLLBACK');if(!e.status)console.error('military',e);res.status(e.status||500).json({error:e.status?e.message:'Action militaire indisponible'});}finally{c.release()}};
 async function army(c,id){
  await c.query('INSERT INTO origins_troops(player_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
  const levels=(await c.query("SELECT level FROM origins_buildings WHERE player_id=$1 AND kind='barracks'",[id])).rows.map(q=>q.level);
  const population=Number((await c.query('SELECT count(*)::int AS n FROM origins_people WHERE player_id=$1 AND age>=16 AND health>20',[id])).rows[0].n);
  const capacity=Math.min(troopCapacity(levels),Math.floor(population/2));
  const row=(await c.query('SELECT *,training_until<=now() AS ready FROM origins_troops WHERE player_id=$1 FOR UPDATE',[id])).rows[0];
  const roster=rosterAtTotal(row.composition,Math.min(capacity,Number(row.soldiers)));
  let soldiers=Object.values(roster).reduce((a,b)=>a+b,0);
  let training=row.training_until,kind=row.training_kind||'warrior';
  if(row.ready||soldiers>=capacity){if(row.ready&&soldiers<capacity){const k=unitById[kind]?kind:'warrior';roster[k]=(roster[k]||0)+1;soldiers++;}training=null;kind=null;}
  await c.query('UPDATE origins_troops SET soldiers=$2,composition=$3::jsonb,training_until=$4,training_kind=$5 WHERE player_id=$1',[id,soldiers,JSON.stringify(roster),training,kind]);
  const race=(await c.query('SELECT race FROM origins_players WHERE id=$1',[id])).rows[0].race;
  const research=new Set((await c.query('SELECT tech_id FROM origins_workshop_research WHERE player_id=$1 AND completed_at IS NOT NULL',[id])).rows.map(q=>q.tech_id));
  const equipment=new Set((await c.query('SELECT kind FROM origins_equipment WHERE player_id=$1 AND garrison AND durability>0 AND ready_at IS NULL',[id])).rows.map(q=>q.kind));
  const level=Math.max(0,...levels.map(Number));
  const catalog=MILITARY_UNITS.filter(u=>!u.race||u.race===race).map(u=>({...u,count:roster[u.id]||0,locked:level<u.level?'Caserne niveau '+u.level:u.tech&&!research.has(u.tech)?'Recherche '+u.tech:u.gear&&!equipment.has(u.gear)?'Équipement de garnison : '+u.gear:null}));
  return {...row,soldiers,composition:roster,training_until:training,training_kind:kind,capacity,population,level,catalog,attack:power(roster,'attack'),defense:power(roster,'defense')};
 }
 const visible=async(c,id)=> (await c.query(`SELECT f.*,COALESCE(i.influence,0) AS influence FROM origins_factions f JOIN origins_discoveries d ON d.player_id=$1 AND d.x=f.x AND d.y=f.y LEFT JOIN origins_city_influence i ON i.player_id=$1 AND i.faction_id=f.id WHERE f.strength>0 ORDER BY f.id`,[id])).rows;
 app.get('/api/military',auth,async(req,res)=>transaction(res,async c=>{const id=req.player.id;await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);return {army:await army(c,id),factions:await visible(c,id),pacts:(await c.query('SELECT * FROM origins_diplomatic_pacts WHERE a=$1 OR b=$1',[id])).rows};}));
 app.post('/api/military/train',auth,throttle('military-train',20,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,p=(await c.query('SELECT wood,food,stone FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0],a=await army(c,id);
 if(a.training_until||a.soldiers>=a.capacity)throw fail('Caserne ou adultes disponibles insuffisants, ou formation en cours');
 const u=a.catalog.find(x=>x.id===(req.body?.unitId||'warrior'));if(!u)throw fail('Unité inconnue',400);if(u.locked)throw fail(u.locked);
 if(p.wood<u.cost.wood||p.food<u.cost.food||p.stone<u.cost.stone)throw fail('Ressources insuffisantes');
 await c.query('UPDATE origins_players SET wood=wood-$2,food=food-$3,stone=stone-$4 WHERE id=$1',[id,u.cost.wood,u.cost.food,u.cost.stone]);
 await c.query("UPDATE origins_troops SET training_until=now()+$2*interval '1 minute',training_kind=$3 WHERE player_id=$1",[id,u.minutes,u.id]);return {ok:true,message:'Formation : '+u.name+' ('+u.minutes+' min)'};
 }));
 app.post('/api/military/attack',auth,throttle('military-attack',10,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,target=Number(req.body?.targetId);await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);const a=await army(c,id);
 const f=(await c.query(`SELECT f.* FROM origins_factions f JOIN origins_discoveries d ON d.player_id=$1 AND d.x=f.x AND d.y=f.y WHERE f.id=$2 AND f.kind='barbarian' AND f.strength>0 FOR UPDATE OF f`,[id,target])).rows[0];
 if(!f||Math.hypot(f.x-req.player.x,f.y-req.player.y)>12||a.soldiers<1)throw fail('Barbares visibles à moins de 12 cases et garnison nécessaires');
 const attackBonus=await garrisonEquipment(c,id,a.soldiers,'attack');
 const defenseBonus=await garrisonEquipment(c,id,a.soldiers,'defense');
 const damage=Math.min(f.strength,Math.round(a.attack*(1+attackBonus))),loss=Math.min(a.soldiers,Math.floor(f.strength/3/(1+defenseBonus)/Math.max(1,a.defense/Math.max(1,a.soldiers*2))));
 await c.query('UPDATE origins_factions SET strength=strength-$2 WHERE id=$1',[target,damage]);await c.query('UPDATE origins_troops SET soldiers=soldiers-$2,composition=$3::jsonb WHERE player_id=$1',[id,loss,JSON.stringify(rosterAtTotal(a.composition,a.soldiers-loss))]);
 let loot=null;
 if(damage>=Number(f.strength)){
  await recordBarbarianVictory(c,id,f.id);
  const level=Number(f.camp_level)||1;
  loot={wood:10*level+Math.min(20,Number(f.camp_wood)||0),food:8*level+Math.min(20,Number(f.camp_food)||0),stone:5*level};
  await c.query('UPDATE origins_players SET wood=wood+$2,food=food+$3,stone=stone+$4 WHERE id=$1',[id,loot.wood,loot.food,loot.stone]);
  await c.query('UPDATE origins_factions SET conquered_by=$2,camp_wood=0,camp_food=0 WHERE id=$1',[target,id]);
  await event(c,id,'Camp barbare conquis : '+loot.wood+' bois, '+loot.food+' nourriture et '+loot.stone+' pierre.');
 }
 await event(c,id,'Combat contre '+f.name+' : '+damage+' ennemis repoussés, '+loss+' soldats démobilisés.');return {ok:true,damage,loss,loot};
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
    const bonus=await garrisonEquipment(c,p.id,a.soldiers,'defense');
    const defense=Math.round(a.defense*(1+bonus))+guards;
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
