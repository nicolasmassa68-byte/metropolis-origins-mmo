import {garrisonEquipment} from './equipment.js';
// V116: persistent military and independent factions.
export const troopCapacity=levels=>levels.reduce((n,l)=>n+([0,3,6,10,15,25][Math.max(1,Math.min(5,Number(l)))]||0),0);
export async function installMilitary({app,pool,auth,throttle,worldDay,terrain,validateCoord}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_troops(player_id BIGINT PRIMARY KEY REFERENCES origins_players(id) ON DELETE CASCADE, soldiers INTEGER NOT NULL DEFAULT 0, training_until TIMESTAMPTZ, last_raid_day INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS origins_factions(id BIGSERIAL PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('barbarian','city')),name TEXT NOT NULL,specialty TEXT,x INTEGER NOT NULL,y INTEGER NOT NULL,home_x INTEGER NOT NULL,home_y INTEGER NOT NULL,strength INTEGER NOT NULL,last_tick INTEGER NOT NULL,UNIQUE(home_x,home_y));
 CREATE TABLE IF NOT EXISTS origins_city_influence(player_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,faction_id BIGINT REFERENCES origins_factions(id) ON DELETE CASCADE,influence INTEGER NOT NULL DEFAULT 0,last_day INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(player_id,faction_id));
 CREATE TABLE IF NOT EXISTS origins_combat_victories(id BIGSERIAL PRIMARY KEY,winner_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,opponent_kind TEXT NOT NULL CHECK(opponent_kind IN ('player','barbarian','npc')),opponent_id BIGINT NOT NULL,battle_key TEXT NOT NULL UNIQUE,won_at TIMESTAMPTZ NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS origins_combat_victories_winner ON origins_combat_victories(winner_id,opponent_kind);
 CREATE TABLE IF NOT EXISTS origins_military_clock(id INTEGER PRIMARY KEY,last_tick INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS origins_diplomatic_pacts(a BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,b BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,kind TEXT NOT NULL CHECK(kind IN ('pact','passage','embassy','war')),proposed_by BIGINT,active BOOLEAN NOT NULL DEFAULT FALSE,PRIMARY KEY(a,b,kind),CHECK(a<b));`);
 const recordBarbarianVictory=(c,id,factionId)=>c.query("INSERT INTO origins_combat_victories(winner_id,opponent_kind,opponent_id,battle_key) VALUES($1,'barbarian',$2,$3) ON CONFLICT(battle_key) DO NOTHING",[id,factionId,'barbarian:'+factionId]);
 const fail=(message,status=409)=>Object.assign(Error(message),{status});
 const event=(c,id,message)=>c.query("INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,'military',$2,$3)",[id,message,worldDay()]);
 const transaction=async(res,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');res.json(value);}catch(e){await c.query('ROLLBACK');if(!e.status)console.error('military',e);res.status(e.status||500).json({error:e.status?e.message:'Action militaire indisponible'});}finally{c.release()}};
 async function army(c,id){
  await c.query('INSERT INTO origins_troops(player_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
  const levels=(await c.query("SELECT level FROM origins_buildings WHERE player_id=$1 AND kind='barracks'",[id])).rows.map(q=>q.level);
  const population=Number((await c.query('SELECT count(*)::int AS n FROM origins_people WHERE player_id=$1 AND age>=16 AND health>20',[id])).rows[0].n);
  const capacity=Math.min(troopCapacity(levels),Math.floor(population/2));
  await c.query(`UPDATE origins_troops SET soldiers=LEAST($2,soldiers+CASE WHEN training_until<=now() THEN 1 ELSE 0 END),training_until=CASE WHEN training_until<=now() OR soldiers>=$2 THEN NULL ELSE training_until END WHERE player_id=$1`,[id,capacity]);
  return {...(await c.query('SELECT * FROM origins_troops WHERE player_id=$1',[id])).rows[0],capacity,population};
 }
 const visible=async(c,id)=> (await c.query(`SELECT f.*,COALESCE(i.influence,0) AS influence FROM origins_factions f JOIN origins_discoveries d ON d.player_id=$1 AND d.x=f.x AND d.y=f.y LEFT JOIN origins_city_influence i ON i.player_id=$1 AND i.faction_id=f.id WHERE f.strength>0 ORDER BY f.id`,[id])).rows;
 app.get('/api/military',auth,async(req,res)=>transaction(res,async c=>{const id=req.player.id;await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);return {army:await army(c,id),factions:await visible(c,id),pacts:(await c.query('SELECT * FROM origins_diplomatic_pacts WHERE a=$1 OR b=$1',[id])).rows};}));
 app.post('/api/military/train',auth,throttle('military-train',20,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,p=(await c.query('SELECT wood,food,stone FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0],a=await army(c,id);
 if(a.training_until||a.soldiers>=a.capacity)throw fail('Caserne ou adultes disponibles insuffisants, ou formation en cours');
 if(p.wood<5||p.food<8||p.stone<3)throw fail('Formation : 5 bois, 8 nourriture, 3 pierre');
 await c.query('UPDATE origins_players SET wood=wood-5,food=food-8,stone=stone-3 WHERE id=$1',[id]);
 await c.query("UPDATE origins_troops SET training_until=now()+interval '5 minutes' WHERE player_id=$1",[id]);return {ok:true,message:'Formation lancée (5 minutes)'};
 }));
 app.post('/api/military/attack',auth,throttle('military-attack',10,60000),async(req,res)=>transaction(res,async c=>{
 const id=req.player.id,target=Number(req.body?.targetId);await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);const a=await army(c,id);
 const f=(await c.query(`SELECT f.* FROM origins_factions f JOIN origins_discoveries d ON d.player_id=$1 AND d.x=f.x AND d.y=f.y WHERE f.id=$2 AND f.kind='barbarian' AND f.strength>0 FOR UPDATE OF f`,[id,target])).rows[0];
 if(!f||Math.hypot(f.x-req.player.x,f.y-req.player.y)>12||a.soldiers<1)throw fail('Barbares visibles à moins de 12 cases et garnison nécessaires');
 const attackBonus=await garrisonEquipment(c,id,a.soldiers,'attack');
 const defenseBonus=await garrisonEquipment(c,id,a.soldiers,'defense');
 const damage=Math.min(f.strength,Math.round(a.soldiers*2*(1+attackBonus))),loss=Math.min(a.soldiers,Math.floor(f.strength/3/(1+defenseBonus)));
 await c.query('UPDATE origins_factions SET strength=strength-$2 WHERE id=$1',[target,damage]);await c.query('UPDATE origins_troops SET soldiers=soldiers-$2 WHERE player_id=$1',[id,loss]);
 if(damage>=Number(f.strength))await recordBarbarianVictory(c,id,f.id);
 await event(c,id,'Combat contre '+f.name+' : '+damage+' ennemis repoussés, '+loss+' soldats démobilisés.');return {ok:true,damage,loss};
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
 for(let i=0;i<12;i++){const angle=Math.random()*Math.PI*2,r=kind==='city'?12+Math.random()*15:15+Math.random()*10,x=Math.round(p.x+Math.cos(angle)*r),y=Math.round(p.y+Math.sin(angle)*r);
 if(!validateCoord(x,y)||terrain(x,y)==='water'||players.some(q=>Math.hypot(q.x-x,q.y-y)<10))continue;
 const specialty=['agricole','militaire','scientifique','commerciale','culturelle','industrielle'][Math.floor(Math.random()*6)];
 const f=(await c.query('INSERT INTO origins_factions(kind,name,specialty,x,y,home_x,home_y,strength,last_tick) VALUES($1,$2,$3,$4,$5,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING *',[kind,kind==='city'?'Cité de '+['Brume','Roche','Aube','Lune','Sève','Vent'][Math.floor(Math.random()*6)]+' '+x:'Bande barbare',kind==='city'?specialty:null,x,y,kind==='city'?8:2+Math.floor(Math.random()*3),now])).rows[0];if(f){factions.push(f);break;}
 }
 }}
 // Lock player before faction in combat; background uses nonblocking row locks to avoid deadlocks.
 for(const f of factions.filter(x=>x.kind==='barbarian'&&x.last_tick<now)){
 const near=mature.filter(p=>Math.hypot(p.x-f.x,p.y-f.y)<=12).sort((a,b)=>Math.hypot(a.x-f.x,a.y-f.y)-Math.hypot(b.x-f.x,b.y-f.y))[0];
 if(near&&Math.hypot(near.x-f.x,near.y-f.y)<=2){
 const p=(await c.query('SELECT id,wood,food FROM origins_players WHERE id=$1 FOR UPDATE SKIP LOCKED',[near.id])).rows[0];if(!p)continue;
 const locked=(await c.query('SELECT * FROM origins_factions WHERE id=$1 AND strength>0 FOR UPDATE SKIP LOCKED',[f.id])).rows[0];if(!locked)continue;
 const a=await army(c,p.id);
 if(worldDay()-a.last_raid_day>=1){const guards=Number((await c.query("SELECT COALESCE(sum(level),0)::int AS n FROM origins_buildings WHERE player_id=$1 AND kind='guard'",[p.id])).rows[0].n);
 const defenseBonus=await garrisonEquipment(c,p.id,a.soldiers,'defense');
 const defense=Math.round(a.soldiers*2*(1+defenseBonus))+guards;
 if(defense>=locked.strength){await c.query('UPDATE origins_factions SET strength=0 WHERE id=$1',[f.id]);await recordBarbarianVictory(c,p.id,f.id);await event(c,p.id,'La garnison a repoussé une bande barbare.');}
 else{await c.query('UPDATE origins_players SET food=GREATEST(0,food-3),wood=GREATEST(0,wood-2) WHERE id=$1',[p.id]);await event(c,p.id,'Raid barbare : perte maximale de 3 nourriture et 2 bois.');}
 await c.query('UPDATE origins_troops SET last_raid_day=$2 WHERE player_id=$1',[p.id,worldDay()]);}
 await c.query('UPDATE origins_factions SET last_tick=$2 WHERE id=$1',[f.id,now]);continue;
 }
 const tx=near?near.x:f.home_x+Math.round(Math.sin(now+Number(f.id))*5),ty=near?near.y:f.home_y+Math.round(Math.cos(now+Number(f.id))*5);
 const x=f.x+Math.sign(tx-f.x),y=f.y+Math.sign(ty-f.y);if(validateCoord(x,y)&&terrain(x,y)!=='water')await c.query('UPDATE origins_factions SET x=$2,y=$3,last_tick=$4 WHERE id=$1 AND strength>0',[f.id,x,y,now]);
 }
 await c.query('COMMIT');
 }catch(e){if(c)await c.query('ROLLBACK');console.error('military tick',e);}finally{if(c)c.release();running=false;}}
 return {start(){void tick();const timer=setInterval(tick,120000);timer.unref?.();}};
}
