import {racialFactor} from './racial-balance.js';
// V129 territorial sectors and strategic deposits, shared by players and bots.
export const SECTOR=8;
const kinds={human_parchment:{"name":"Parchemin des guildes","icon":"📜","reward":"knowledge","rate":4},dwarf_rune:{"name":"Rune de forge","icon":"⚒️","reward":"stone","rate":4},elf_heartwood:{"name":"Bois de cœur elfique","icon":"🌿","reward":"wood","rate":5},orc_fang:{"name":"Croc orc","icon":"🦷","reward":"food","rate":4},troll_resin:{"name":"Résine régénérante","icon":"🪨","reward":"food","rate":4},tree_sap:{"name":"Sève ancestrale","icon":"🌳","reward":"food","rate":4},toad_mucus:{"name":"Gel filtrant amphibien","icon":"🐸","reward":"water","rate":5},centaur_hair:{"name":"Crin des steppes","icon":"🐎","reward":"food","rate":4},penguin_ice:{"name":"Cristal de givre","icon":"❄️","reward":"food","rate":4},golem_core:{"name":"Fragment de cœur minéral","icon":"🗿","reward":"stone","rate":5},ant_chitin:{"name":"Chitine renforcée","icon":"🐜","reward":"wood","rate":4},myconid_spore:{"name":"Spore fertile","icon":"🍄","reward":"food","rate":4},dragon_fire:{name:'Cristal de feu draconique',icon:'🔥',reward:'wood',rate:5},mermaid_scale:{name:'Écaille de sirène',icon:'🌊',reward:'knowledge',rate:4},naga_venom:{name:'Venin naga',icon:'🐍',reward:'knowledge',rate:4},fairy_essence:{name:'Essence féerique',icon:'✨',reward:'knowledge',rate:4},copper:{name:'Cuivre',icon:'🟤',reward:'stone',rate:3},tin:{name:'Étain',icon:'⚪',reward:'stone',rate:3},iron:{name:'Fer',icon:'⛓️',reward:'stone',rate:4},gold:{name:'Or',icon:'🟡',reward:'wood',rate:5},crystal:{name:'Cristal arcanique',icon:'💎',reward:'knowledge',rate:3},amber:{name:'Ambre ancien',icon:'🟠',reward:'knowledge',rate:2},salt:{name:'Sel rare',icon:'🧂',reward:'food',rate:5},pearl:{name:'Perles abyssales',icon:'🦪',reward:'knowledge',rate:3},obsidian:{name:'Obsidienne',icon:'🪨',reward:'stone',rate:5}};
function hash(x,y){let n=Math.imul(x+12345,374761393)^Math.imul(y+6789,668265263);n=Math.imul(n^(n>>>13),1274126177);return (n^(n>>>16))>>>0;}
export function rareDeposit(sx,sy,biome){const n=hash(sx,sy);if(n%100>=42)return null;const x=sx*8+2+(n>>>8)%4,y=sy*8+2+(n>>>16)%4;const b=biome(x,y);if(n%100>=32){if(!['rock','highland','snowrock','drygrass','grass','desert','forest','pine'].includes(b))return null;const kind=n%2?'copper':'tin';return {x,y,kind,...kinds[kind]};}const options=({water:['pearl','salt'],rock:['iron','gold','obsidian'],highland:['iron','gold','crystal'],snowrock:['iron','crystal'],tundra:['crystal','salt'],desert:['salt','gold'],drygrass:['salt','iron'],enchanted:['crystal','amber'],forest:['amber','iron'],pine:['amber','iron'],rainforest:['amber','gold'],marsh:['amber','salt'],grass:['iron','amber']})[b]||['iron'];// Preserve every previously generated deposit; add metals only in formerly empty sectors.
 const kind=options[(n>>>24)%options.length];return {x,y,kind,...kinds[kind]};}
export async function finishMining(c,id){
 const rows=(await c.query("UPDATE origins_mining SET completed_at=now() WHERE player_id=$1 AND completed_at IS NULL AND ready_at<=now() RETURNING kind,worker_id,sx,sy",[id])).rows;
 for(const row of rows){const owned=(await c.query('SELECT 1 FROM origins_territories WHERE sx=$1 AND sy=$2 AND owner_id=$3',[row.sx,row.sy,id])).rowCount;if(!owned)continue;await c.query('INSERT INTO origins_rare_inventory(player_id,kind,quantity) VALUES($1,$2,1) ON CONFLICT(player_id,kind) DO UPDATE SET quantity=origins_rare_inventory.quantity+1',[id,row.kind]);await c.query("INSERT INTO origins_profession_xp(person_id,player_id,job,xp) SELECT id,player_id,job,35 FROM origins_people WHERE id=$1 AND player_id=$2 ON CONFLICT(person_id,job) DO UPDATE SET xp=origins_profession_xp.xp+35",[row.worker_id,id]);}
}
export async function installTerritories({worldSize=2048,app,pool,auth,throttle,worldDay,worldClock,biome,raceTerrainAllowed,playerStorageCaps}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_territories(sx int NOT NULL,sy int NOT NULL,owner_id bigint NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,claimed_day int NOT NULL,last_extract_day int NOT NULL DEFAULT -1,PRIMARY KEY(sx,sy));
 CREATE INDEX IF NOT EXISTS origins_territories_owner ON origins_territories(owner_id);
 CREATE TABLE IF NOT EXISTS origins_rare_inventory(player_id bigint REFERENCES origins_players(id) ON DELETE CASCADE,kind text NOT NULL,quantity int NOT NULL DEFAULT 0 CHECK(quantity>=0),PRIMARY KEY(player_id,kind));
 CREATE TABLE IF NOT EXISTS origins_mining(id bigserial PRIMARY KEY,player_id bigint NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,worker_id bigint REFERENCES origins_people(id) ON DELETE SET NULL,sx int NOT NULL,sy int NOT NULL,kind text NOT NULL,ready_at timestamptz NOT NULL,completed_at timestamptz);
 CREATE UNIQUE INDEX IF NOT EXISTS origins_mining_worker ON origins_mining(worker_id) WHERE completed_at IS NULL;
 CREATE UNIQUE INDEX IF NOT EXISTS origins_mining_sector ON origins_mining(sx,sy) WHERE completed_at IS NULL;
 CREATE TABLE IF NOT EXISTS origins_territory_growth(player_id bigint PRIMARY KEY REFERENCES origins_players(id) ON DELETE CASCADE,last_day int NOT NULL);`);
 const fail=(message,status=409)=>Object.assign(Error(message),{status});
 const tx=async(res,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');res.json(value);}catch(e){await c.query('ROLLBACK');if(!e.status)console.error('territory',e);res.status(e.status||500).json({error:e.status?e.message:'Action territoriale indisponible'});}finally{c.release();}};
 const valid=(x,y)=>Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<worldSize/SECTOR&&y<worldSize/SECTOR;
 const key=(x,y)=>x+','+y;
 const event=(c,id,msg)=>c.query("INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,'territory',$2,$3)",[id,msg,worldDay()]);
 async function context(c,id){const p=(await c.query('SELECT id,x,y,race,wood,stone,food,created_at FROM origins_players WHERE id=$1',[id])).rows[0];if(!p)throw fail('Tribu introuvable',404);
 const capitals=(await c.query('SELECT id,name,x,y FROM origins_players UNION ALL SELECT player_id AS id,name,x,y FROM origins_secondary_cities')).rows;
 const own=capitals.filter(q=>String(q.id)===String(id));const claimed=(await c.query('SELECT t.*,p.name owner_name FROM origins_territories t JOIN origins_players p ON p.id=t.owner_id')).rows;
 const stats=(await c.query(`SELECT (SELECT count(*)::int FROM origins_people WHERE player_id=$1 AND health>0) population,(SELECT COALESCE(max(level),1)::int FROM origins_buildings WHERE player_id=$1 AND kind='chief') chief_level,(SELECT count(DISTINCT tech_id)::int FROM origins_workshop_research WHERE player_id=$1 AND completed_at IS NOT NULL) technologies`,[id])).rows[0];
 return {p,capitals,own,claimed,stats};}
 function protection(ctx,sx,sy){return ctx.capitals.find(q=>Math.floor(q.x/8)===sx&&Math.floor(q.y/8)===sy);}
 function adjacent(ctx,sx,sy){return [...ctx.own.map(q=>({sx:Math.floor(q.x/8),sy:Math.floor(q.y/8)})),...ctx.claimed.filter(q=>String(q.owner_id)===String(ctx.p.id))].some(q=>Math.abs(q.sx-sx)+Math.abs(q.sy-sy)===1);}
 async function visible(c,id){return (await c.query('SELECT DISTINCT x/8 AS sx,y/8 AS sy FROM origins_discoveries WHERE player_id=$1',[id])).rows;}
 async function known(c,id,x,y){return (await c.query('SELECT 1 FROM origins_discoveries WHERE player_id=$1 AND x=$2 AND y=$3',[id,x,y])).rowCount>0;}
 const capacityBreakdown=ctx=>({base:3,settlements:ctx.own.length*3,population:Math.floor(ctx.stats.population/5),chief:Math.max(0,ctx.stats.chief_level-1)*2,technology:Math.floor(ctx.stats.technologies/4)});
 const cap=ctx=>Math.min(40,Object.values(capacityBreakdown(ctx)).reduce((a,b)=>a+b,0));
 async function read(c,id){await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);await finishMining(c,id);const ctx=await context(c,id),sectors=await visible(c,id),map=new Map(ctx.claimed.map(t=>[key(t.sx,t.sy),t]));
 const clock=worldClock?.();const day=clock?.day??worldDay();const nextDayAt=clock?clock.serverTimeMs+(1440-clock.minuteOfDay)*clock.dayLengthMs/1440:null;
 const miningJobs=(await c.query('SELECT * FROM origins_mining WHERE player_id=$1 AND completed_at IS NULL',[id])).rows;const out=[];for(const s of sectors){const t=map.get(key(s.sx,s.sy)),p=protection(ctx,s.sx,s.sy),dep=rareDeposit(s.sx,s.sy,biome);const deposit=dep&&await known(c,id,dep.x,dep.y)?dep:null;
 const owner=p?{id:p.id,name:p.name}:t?{id:t.owner_id,name:t.owner_name}:null;
 const mine=owner&&String(owner.id)===String(id);out.push({...s,owner,mine:!!mine,protected:!!p,adjacent:adjacent(ctx,s.sx,s.sy),deposit,mining:miningJobs.find(j=>j.sx===s.sx&&j.sy===s.sy)||null,extractable:!!(mine&&t&&!p&&deposit&&t.last_extract_day<day&&!miningJobs.some(j=>j.sx===s.sx&&j.sy===s.sy)),nextExtractAt:mine&&t&&!p&&deposit&&t.last_extract_day>=day&&nextDayAt?Math.ceil(nextDayAt+(t.last_extract_day-day)*clock.dayLengthMs):null});}
 return {serverTimeMs:clock?.serverTimeMs??Date.now(),sectors:out,limit:cap(ctx),capacityBreakdown:capacityBreakdown(ctx),development:ctx.stats,owned:ctx.claimed.filter(t=>String(t.owner_id)===String(id)).length,inventory:(await c.query('SELECT kind,quantity FROM origins_rare_inventory WHERE player_id=$1 ORDER BY kind',[id])).rows,catalog:kinds};}
 app.get('/api/territories',auth,throttle('territory-read',60,60000),async(req,res)=>tx(res,c=>read(c,req.player.id)));
 app.post('/api/territories/action',auth,throttle('territory-action',20,60000),async(req,res)=>tx(res,async c=>{
 const id=req.player.id,{action,sx,sy,kind,personId}=req.body||{};
 // Serialize territorial changes and lock the requesting tribe before modifying resources.
 await c.query('SELECT pg_advisory_xact_lock(511129)');
 await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[id]);
 await finishMining(c,id);const ctx=await context(c,id);
 if(action==='exchange'){const quantity=req.body.quantity??1;if(!Number.isSafeInteger(quantity)||quantity<1||quantity>2147483647)throw fail('Quantité invalide',400);const rule=Object.hasOwn(kinds,kind)?kinds[kind]:null;if(!rule)throw fail('Ressource inconnue',400);const inventory=(await c.query('SELECT quantity FROM origins_rare_inventory WHERE player_id=$1 AND kind=$2 FOR UPDATE',[id,kind])).rows[0];if(!inventory||inventory.quantity<quantity)throw fail('Stock de ressources rares insuffisant');const caps=await playerStorageCaps(c,id);const stock=Number((await c.query('SELECT '+rule.reward+' AS stock FROM origins_players WHERE id=$1',[id])).rows[0].stock);const gain=quantity*rule.rate;if(stock+gain>caps[rule.reward])throw fail('Stockage insuffisant');await c.query('UPDATE origins_rare_inventory SET quantity=quantity-$3 WHERE player_id=$1 AND kind=$2',[id,kind,quantity]);await c.query('UPDATE origins_players SET '+rule.reward+'='+rule.reward+'+$2 WHERE id=$1',[id,gain]);return {ok:true,message:quantity+' × '+rule.name+' transformé en '+gain+' '+rule.reward};}
 if(!valid(sx,sy))throw fail('Secteur invalide',400);
 if(!(await c.query('SELECT 1 FROM origins_discoveries WHERE player_id=$1 AND x BETWEEN $2 AND $3 AND y BETWEEN $4 AND $5 LIMIT 1',[id,sx*8,sx*8+7,sy*8,sy*8+7])).rowCount)throw fail('Explore ce secteur auparavant');
 if(protection(ctx,sx,sy))throw fail('Secteur de capitale ou de colonie protégé');
 const t=ctx.claimed.find(q=>q.sx===sx&&q.sy===sy),mine=t&&String(t.owner_id)===String(id),dep=rareDeposit(sx,sy,biome);
 if(action==='extract'){if(!mine||!dep||!await known(c,id,dep.x,dep.y)||!raceTerrainAllowed(ctx.p.race,dep.x,dep.y))throw fail('Contrôle et découverte du gisement nécessaires');if(t.last_extract_day>=worldDay())throw fail('Gisement déjà exploité aujourd’hui');if(ctx.p.food<2)throw fail('Il faut 2 nourriture');await c.query('UPDATE origins_players SET food=food-2 WHERE id=$1',[id]);await c.query('UPDATE origins_territories SET last_extract_day=$3 WHERE sx=$1 AND sy=$2',[sx,sy,worldDay()]);const worker=(await c.query(`SELECT p.id,COALESCE(x.xp,0) xp FROM origins_people p LEFT JOIN origins_profession_xp x ON x.person_id=p.id AND x.job=p.job WHERE p.player_id=$1 AND p.job IN ('mineur','mineur des profondeurs') AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL AND ($2::bigint IS NULL OR p.id=$2) AND NOT EXISTS(SELECT 1 FROM origins_mining m WHERE m.worker_id=p.id AND m.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_construction_sites w WHERE w.worker_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_expeditions w WHERE w.person_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_scout_missions w WHERE w.person_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_caravans w WHERE w.courier_id=p.id AND w.status<>'completed') ORDER BY x.xp DESC NULLS LAST,p.id LIMIT 1 FOR UPDATE OF p`,[id,personId||null])).rows[0];if(!worker)throw fail('Mineur adulte, formé et libre requis');const minutes=5*racialFactor(ctx.p.race,'mining')/(1+Math.min(.4,Number(worker.xp)/1250));await c.query("INSERT INTO origins_mining(player_id,worker_id,sx,sy,kind,ready_at) VALUES($1,$2,$3,$4,$5,now()+$6*interval '1 minute')",[id,worker.id,sx,sy,dep.kind,minutes]);return {ok:true,message:'Extraction lancée : '+dep.name};}

 if(action==='release'){if((await c.query('SELECT 1 FROM origins_mining WHERE sx=$1 AND sy=$2 AND completed_at IS NULL',[sx,sy])).rowCount)throw fail('Extraction en cours');if(!mine)throw fail('Ce territoire ne t’appartient pas');await c.query('DELETE FROM origins_territories WHERE sx=$1 AND sy=$2',[sx,sy]);return {ok:true,message:'Territoire abandonné'};}
 if(!['claim','capture'].includes(action))throw fail('Action inconnue',400);
 if(!adjacent(ctx,sx,sy))throw fail('Le secteur doit toucher ton territoire');if(!raceTerrainAllowed(ctx.p.race,sx*8+4,sy*8+4))throw fail('Terrain incompatible avec ton peuple');if(ctx.claimed.filter(q=>String(q.owner_id)===String(id)).length>=cap(ctx))throw fail('Limite territoriale atteinte');
 if(ctx.p.wood<12||ctx.p.stone<8||ctx.p.food<5)throw fail('Coût : 12 bois, 8 pierre, 5 nourriture');
 if(action==='claim'){if(t)throw fail('Secteur déjà contrôlé');await c.query('INSERT INTO origins_territories(sx,sy,owner_id,claimed_day,last_extract_day) VALUES($1,$2,$3,$4,$4)',[sx,sy,id,worldDay()]);}
 else{if(!t||mine)throw fail('Aucun territoire ennemi');if(worldDay()-t.claimed_day<2)throw fail('Territoire protégé pendant deux jours de jeu');const a=Math.min(Number(id),Number(t.owner_id)),b=Math.max(Number(id),Number(t.owner_id));if(!(await c.query("SELECT 1 FROM origins_diplomatic_pacts WHERE a=$1 AND b=$2 AND kind='war' AND active",[a,b])).rowCount)throw fail('Une guerre déclarée est nécessaire');
 const troops=(await c.query('SELECT player_id,soldiers FROM origins_troops WHERE player_id IN ($1,$2) ORDER BY player_id FOR UPDATE',[id,t.owner_id])).rows;
 const attack=Number(troops.find(q=>String(q.player_id)===String(id))?.soldiers||0),defense=Number(troops.find(q=>String(q.player_id)===String(t.owner_id))?.soldiers||0);
 if(attack<2||attack<=defense+1)throw fail('Il faut au moins 2 soldats et une supériorité sur la garnison adverse');
 await c.query('UPDATE origins_troops SET soldiers=GREATEST(0,soldiers-$2) WHERE player_id=$1',[id,Math.max(1,Math.floor(defense/2))]);
 await c.query('UPDATE origins_territories SET owner_id=$3,claimed_day=$4,last_extract_day=$4 WHERE sx=$1 AND sy=$2',[sx,sy,id,worldDay()]);
 await c.query("INSERT INTO origins_combat_victories(winner_id,opponent_kind,opponent_id,battle_key) VALUES($1,'player',$2,$3) ON CONFLICT DO NOTHING",[id,t.owner_id,'territory:'+sx+':'+sy+':'+worldDay()]);await event(c,t.owner_id,'Territoire '+sx+','+sy+' perdu au combat.');}
 await c.query('UPDATE origins_players SET wood=wood-12,stone=stone-8,food=food-5 WHERE id=$1',[id]);await event(c,id,'Territoire '+sx+','+sy+' '+(action==='claim'?'revendiqué':'conquis')+'.');return {ok:true,message:action==='claim'?'Territoire revendiqué':'Territoire conquis'};
 }));
 // Natural growth: one free ordinary sector every 5 in-game days, only for developed
 // settlements. Deposits remain manual strategic targets and require normal claim costs.
 let growthBusy=false,growthCursor=0;
 async function grow(){
 if(growthBusy)return;growthBusy=true;let c;
 try{const ids=(await pool.query("SELECT id FROM origins_players WHERE created_at<now()-interval '150 minutes' ORDER BY id")).rows;if(!ids.length)return;
 for(let i=0;i<Math.min(6,ids.length);i++){
 const id=ids[growthCursor++%ids.length].id;c=await pool.connect();try{await c.query('BEGIN');
 const got=(await c.query('SELECT pg_try_advisory_xact_lock(511129) ok')).rows[0].ok;if(!got){await c.query('ROLLBACK');continue;}
 const locked=(await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE SKIP LOCKED',[id])).rows[0];if(!locked){await c.query('ROLLBACK');continue;}
 const ctx=await context(c,id),day=worldDay();const old=(await c.query('SELECT last_day FROM origins_territory_growth WHERE player_id=$1',[id])).rows[0];
 if(ctx.stats.population<5||ctx.stats.chief_level<2&&ctx.stats.technologies<4||ctx.p.food<ctx.stats.population*4||ctx.claimed.filter(q=>String(q.owner_id)===String(id)).length>=cap(ctx)||old&&day-old.last_day<5){await c.query('COMMIT');continue;}
 const candidates=(await visible(c,id)).filter(t=>!protection(ctx,t.sx,t.sy)&&!ctx.claimed.some(q=>q.sx===t.sx&&q.sy===t.sy)&&adjacent(ctx,t.sx,t.sy)&&raceTerrainAllowed(ctx.p.race,t.sx*8+4,t.sy*8+4)&&!rareDeposit(t.sx,t.sy,biome)).sort((a,b)=>Math.hypot(a.sx*8+4-ctx.p.x,a.sy*8+4-ctx.p.y)-Math.hypot(b.sx*8+4-ctx.p.x,b.sy*8+4-ctx.p.y));
 const t=candidates[0];if(t){await c.query('INSERT INTO origins_territories(sx,sy,owner_id,claimed_day,last_extract_day) VALUES($1,$2,$3,$4,$4)',[t.sx,t.sy,id,day]);await c.query('INSERT INTO origins_territory_growth(player_id,last_day) VALUES($1,$2) ON CONFLICT(player_id) DO UPDATE SET last_day=EXCLUDED.last_day',[id,day]);await event(c,id,'Expansion naturelle : secteur '+t.sx+','+t.sy+' intégré au territoire.');}
 await c.query('COMMIT');}catch(e){await c.query('ROLLBACK').catch(()=>{});console.error('territory growth',e.message);}finally{c.release();c=null;}
 }
 }catch(e){console.error('territory growth',e.message);}finally{growthBusy=false;}
 }

 // Automatic extraction uses the same eligibility, cost, duration and daily deposit limit as manual extraction.
 let miningBusy=false,miningCursor=0;
 async function autoMine(){
  if(miningBusy)return;miningBusy=true;
  try{
   const ids=(await pool.query(`SELECT DISTINCT p.player_id AS id FROM origins_people p WHERE p.job IN ('mineur','mineur des profondeurs') AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL UNION SELECT player_id AS id FROM origins_mining WHERE completed_at IS NULL ORDER BY id`)).rows;
   for(let i=0;i<Math.min(20,ids.length);i++){
    const id=ids[miningCursor++%ids.length].id,c=await pool.connect();
    try{
     await c.query('BEGIN');
     const got=(await c.query('SELECT pg_try_advisory_xact_lock(511129) ok')).rows[0].ok;
     if(!got){await c.query('ROLLBACK');continue;}
     const player=(await c.query('SELECT id,x,y,race,food FROM origins_players WHERE id=$1 FOR UPDATE SKIP LOCKED',[id])).rows[0];
     if(!player){await c.query('ROLLBACK');continue;}
     await finishMining(c,id);
     let food=Number(player.food);const day=worldDay();
     const sectors=(await c.query(`SELECT t.sx,t.sy FROM origins_territories t WHERE t.owner_id=$1 AND t.last_extract_day<$2 AND NOT EXISTS(SELECT 1 FROM origins_mining m WHERE m.sx=t.sx AND m.sy=t.sy AND m.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_players p WHERE p.x/8=t.sx AND p.y/8=t.sy) AND NOT EXISTS(SELECT 1 FROM origins_secondary_cities p WHERE p.x/8=t.sx AND p.y/8=t.sy)`,[id,day])).rows;
     sectors.sort((a,b)=>Math.hypot(a.sx*8+4-player.x,a.sy*8+4-player.y)-Math.hypot(b.sx*8+4-player.x,b.sy*8+4-player.y));
     for(const t of sectors){
      if(food<2)break;
      const dep=rareDeposit(t.sx,t.sy,biome);
      if(!dep||!raceTerrainAllowed(player.race,dep.x,dep.y)||!await known(c,id,dep.x,dep.y))continue;
      const worker=(await c.query(`SELECT p.id,COALESCE(x.xp,0) xp FROM origins_people p LEFT JOIN origins_profession_xp x ON x.person_id=p.id AND x.job=p.job WHERE p.player_id=$1 AND p.job IN ('mineur','mineur des profondeurs') AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL AND ($2::bigint IS NULL OR p.id=$2) AND NOT EXISTS(SELECT 1 FROM origins_mining m WHERE m.worker_id=p.id AND m.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_construction_sites w WHERE w.worker_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_expeditions w WHERE w.person_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_scout_missions w WHERE w.person_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_caravans w WHERE w.courier_id=p.id AND w.status<>'completed') ORDER BY x.xp DESC NULLS LAST,p.id LIMIT 1 FOR UPDATE OF p`,[id,null])).rows[0];
      if(!worker)break;
      const minutes=5*racialFactor(player.race,'mining')/(1+Math.min(.4,Number(worker.xp)/1250));
      await c.query("INSERT INTO origins_mining(player_id,worker_id,sx,sy,kind,ready_at) VALUES($1,$2,$3,$4,$5,now()+$6*interval '1 minute')",[id,worker.id,t.sx,t.sy,dep.kind,minutes]);
      await c.query('UPDATE origins_territories SET last_extract_day=$3 WHERE sx=$1 AND sy=$2',[t.sx,t.sy,day]);
      await c.query('UPDATE origins_players SET food=food-2 WHERE id=$1',[id]);food-=2;
     }
     await c.query('COMMIT');
    }catch(e){await c.query('ROLLBACK').catch(()=>{});console.error('automatic mining',e.message);}finally{c.release();}
   }
  }catch(e){console.error('automatic mining',e.message);}finally{miningBusy=false;}
 }
 return {read,start(){const timer=setInterval(()=>void grow(),60000);timer.unref();void grow();const miningTimer=setInterval(()=>void autoMine(),15000);miningTimer.unref();void autoMine();}};
}
