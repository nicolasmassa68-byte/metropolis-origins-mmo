import {tradeDecision,chooseTrade,rankShortages} from './bot-policy.js';
import {botPlaySchedule} from './bot-playtime.js';
// Live autonomous tribes; all gameplay actions use authenticated public routes.
export async function installBotEngine({worldSize=2048,app,pool,adminAuth,worldDay,syncVillage,createStartingTribe,races,names,arrivalNames,terrain,raceTerrainAllowed,waterSourceInfo,costs,crops,myconidCrops,season,port,secret}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_bots(player_id BIGINT PRIMARY KEY REFERENCES origins_players(id) ON DELETE CASCADE,race TEXT NOT NULL,slot INTEGER NOT NULL,profile TEXT NOT NULL,token TEXT NOT NULL,created_day INTEGER NOT NULL,last_tick TIMESTAMPTZ,last_action TEXT,last_error TEXT,UNIQUE(race,slot))`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_bot_metrics(player_id BIGINT REFERENCES origins_bots(player_id) ON DELETE CASCADE,day INTEGER,population INTEGER,wood INTEGER,stone INTEGER,food INTEGER,water INTEGER,knowledge INTEGER,buildings INTEGER,technologies INTEGER,discovered INTEGER,average_health REAL,PRIMARY KEY(player_id,day))`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_bot_settings(id INTEGER PRIMARY KEY CHECK(id=1),enabled BOOLEAN NOT NULL DEFAULT TRUE,per_race INTEGER NOT NULL DEFAULT 5 CHECK(per_race BETWEEN 0 AND 10))`);
 await pool.query('INSERT INTO origins_bot_settings(id,per_race) VALUES(1,5) ON CONFLICT DO NOTHING');
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_bot_actions(id BIGSERIAL PRIMARY KEY,player_id BIGINT REFERENCES origins_bots(player_id) ON DELETE CASCADE,day INTEGER NOT NULL,action TEXT NOT NULL,created_at TIMESTAMPTZ DEFAULT now())`);
 await pool.query('CREATE INDEX IF NOT EXISTS origins_bot_actions_owner ON origins_bot_actions(player_id,day)');
 let running=false,cursor=0;
 const personalities=['pacifiste','commercant','explorateur','defensif','agressif'];
 const personality=bot=>personalities[((Number(bot.slot)-1+Object.keys(races).indexOf(bot.race))%5+5)%5];
 const traits={pacifiste:{army:.15,range:5},commercant:{army:.25,range:7},explorateur:{army:.4,range:15},defensif:{army:.65,range:8},agressif:{army:1,range:24}};
 const tradeKeys=['wood','stone','food','knowledge'];
 const settings=async()=> (await pool.query('SELECT enabled,per_race FROM origins_bot_settings WHERE id=1')).rows[0];
 const prefixes={human:['Val','Bourg'],dwarf:['Kar','Khaz'],elf:['Ael','Syl'],dragon:['Drak','Vyr'],orc:['Grom','Thrak'],fairy:['Lueur','Rosée'],troll:['Mog','Grum'],tree:['Sylve','Racine'],toad:['Croa','Rana'],mermaid:['Néré','Coral'],centaur:['Hipp','Chir'],naga:['Nash','Seth'],penguin:['Siku','Nanu'],golem:['Run','Granit'],ant:['Form','Myr'],myconid:['Myco','Spora']};
 // A dedicated citizen is granted once per bot, including existing saves.
 // Expand legacy name storage before applying the existing rival rename.
 const nameColumn=(await pool.query("SELECT character_maximum_length AS max_length FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='origins_players' AND column_name='name'")).rows[0];
 if(nameColumn?.max_length!=null&&Number(nameColumn.max_length)<40)await pool.query('ALTER TABLE origins_players ALTER COLUMN name TYPE VARCHAR(40)');
 // Rename the existing rival only, preserving its ID, population, inventory and diplomacy.
 await pool.query("UPDATE origins_players p SET name=$1 FROM origins_bots b WHERE p.id=b.player_id AND p.id=42 AND p.race='toad' AND p.name='IA Rana Brume'",['Le Clan des Crocs Venimeux']);
 await pool.query('ALTER TABLE origins_bots ADD COLUMN IF NOT EXISTS diplomatic_explorer_id BIGINT');
 await pool.query('ALTER TABLE origins_bots ADD COLUMN IF NOT EXISTS diplomatic_explorer_granted BOOLEAN NOT NULL DEFAULT FALSE');
 // One-time administrator-approved restoration of the existing rival, never recurring.
 await pool.query(`WITH target AS (
 SELECT p.id FROM origins_players p JOIN origins_bots b ON b.player_id=p.id
 WHERE p.id=42 AND p.name='Le Clan des Crocs Venimeux' AND p.race='toad'
 AND EXISTS(SELECT 1 FROM origins_people h WHERE h.player_id=p.id)
 AND NOT EXISTS(SELECT 1 FROM origins_people h WHERE h.player_id=p.id AND h.health>0)
 AND NOT EXISTS(SELECT 1 FROM origins_bot_actions a WHERE a.player_id=p.id AND a.action='administration : réhabilitation unique 2026-12-15')
 AND EXISTS(SELECT 1 FROM origins_diplomacy d JOIN origins_players v ON v.id=82 AND v.name='Bassin des Roseaux' WHERE d.a=LEAST(p.id,v.id) AND d.b=GREATEST(p.id,v.id) AND d.treaty='war')
 ), restored AS (
 UPDATE origins_people h SET health=80,hunger=85,thirst=85,energy=90,last_meal_day=$1,last_drink_day=$1,last_rest_day=$1 FROM target t WHERE h.player_id=t.id RETURNING h.player_id
 ), stocked AS (
 UPDATE origins_players p SET food=GREATEST(p.food,180),water=GREATEST(p.water,180),food_upkeep_at=now(),water_upkeep_at=now(),food_upkeep_remainder=0,water_upkeep_remainder=0 FROM target t WHERE p.id=t.id RETURNING p.id
 ) INSERT INTO origins_bot_actions(player_id,day,action) SELECT id,$1,'administration : réhabilitation unique 2026-12-15' FROM stocked WHERE EXISTS(SELECT 1 FROM restored WHERE player_id=stocked.id)`,[worldDay()]);
 async function grantDiplomaticExplorer(bot){
  const c=await pool.connect();try{await c.query('BEGIN');
   await c.query('SELECT id FROM origins_players WHERE id=$1 FOR UPDATE',[bot.player_id]);
   const row=(await c.query('SELECT diplomatic_explorer_id,diplomatic_explorer_granted FROM origins_bots WHERE player_id=$1 FOR UPDATE',[bot.player_id])).rows[0];
   if(!row||row.diplomatic_explorer_granted){await c.query('COMMIT');return row?.diplomatic_explorer_id||null;}
   const namePool=(names[bot.race]||names.human||arrivalNames).F;
   const name=String(namePool[(Number(bot.player_id)+1)%namePool.length]).slice(0,24);
   const person=(await c.query("INSERT INTO origins_people(player_id,name,age,job,born_day,aged_at_day,sex,rename_allowed) VALUES($1,$2,23,'explorateur',$3,$3,'F',FALSE) RETURNING id",[bot.player_id,name,worldDay()])).rows[0];
   await c.query('UPDATE origins_bots SET diplomatic_explorer_id=$2,diplomatic_explorer_granted=TRUE WHERE player_id=$1',[bot.player_id,person.id]);
   await c.query('COMMIT');return person.id;
  }catch(e){await c.query('ROLLBACK');throw e}finally{c.release();}
 }
 async function seed(cfg){
  const existing=(await pool.query('SELECT race,slot FROM origins_bots')).rows;const keys=new Set(existing.map(r=>r.race+':'+r.slot));
  // One new tribe per pass keeps startup and database load bounded.
  for(const race of Object.keys(races))for(let slot=1;slot<=cfg.per_race;slot++){
   if(keys.has(race+':'+slot))continue;
   const p=prefixes[race]||['Origine','Horizon'],poolNames=names[race]||names.human||arrivalNames;
   const name=('IA '+p[(slot-1)%2]+(slot>2?' '+slot:'')+' '+(slot%2?'Aube':'Brume')).slice(0,24);
   try{await createStartingTribe({name,race,femaleName:poolNames.F[(slot-1)%poolNames.F.length],maleName:poolNames.M[(slot-1)%poolNames.M.length],bot:{slot,profile:personality({race,slot})}});}catch(e){console.warn('Bot création',race,slot,e.message);}
   return true;
  }
  return false;
 }
 async function action(bot,path,body){
  const response=await fetch('http://127.0.0.1:'+port+path,{method:'POST',headers:{Authorization:'Bearer '+bot.token,'Content-Type':'application/json','X-Origins-Bot-Internal':secret},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||'HTTP '+response.status);return data;
 }
 async function snapshot(bot,v){
  const n=v.resources||{},p=v.people||[],s=v.statistics||{};
  await pool.query(`INSERT INTO origins_bot_metrics(player_id,day,population,wood,stone,food,water,knowledge,buildings,technologies,discovered,average_health)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(player_id,day) DO UPDATE SET population=EXCLUDED.population,wood=EXCLUDED.wood,stone=EXCLUDED.stone,food=EXCLUDED.food,water=EXCLUDED.water,knowledge=EXCLUDED.knowledge,buildings=EXCLUDED.buildings,technologies=EXCLUDED.technologies,discovered=EXCLUDED.discovered,average_health=EXCLUDED.average_health`,[bot.player_id,worldDay(),p.length,...['wood','stone','food','water','knowledge'].map(k=>Math.round(Number(n[k])||0)),Object.values(v.buildings||{}).reduce((a,b)=>a+Number(b||0),0),v.workshop?.researched?.length||0,Number((await pool.query('SELECT count(*)::int AS n FROM origins_discoveries WHERE player_id=$1',[bot.player_id])).rows[0].n),p.length?p.reduce((a,b)=>a+Number(b.health||0),0)/p.length:0]);
 }
 async function play(bot){
  const schedule=botPlaySchedule(bot.player_id), temperament=personality(bot), trait=traits[temperament];
  if(!schedule.active)return;
  if(bot.last_tick&&Date.now()-Date.parse(bot.last_tick)<schedule.cooldown)return;
  let played=Number((await pool.query('SELECT count(*)::int AS n FROM origins_bot_actions WHERE player_id=$1 AND created_at >= $2',[bot.player_id,new Date(schedule.dayStart)])).rows[0].n);
  if(schedule.dailyLimit!=null&&played>=schedule.dailyLimit)return;
  let last='aucune action',error=null;
  try{
   const diplomaticId=await grantDiplomaticExplorer(bot);
   const v=await syncVillage(bot.player_id);await snapshot(bot,v);
   const p=v.people||[],r=v.resources||{},b=v.buildings||{};
   if(!p.some(q=>Number(q.health)>0)){last='tribu éteinte : aucun survivant';return;}
   const caps=v.buildingBonuses?.storageCaps||{}, forecasts=v.initiatives?.projected||[];
   const busy=new Set([...(v.miningJobs||[]).map(x=>x.worker_id),...(v.equipment?.smeltingJobs||[]).map(x=>x.worker_id),...(v.equipment?.items||[]).filter(x=>x.ready_at).map(x=>x.smith_id),...(v.workOrders||[]).map(x=>x.person_id),...(v.constructionSites||[]).map(x=>x.worker_id),...(v.expeditions||[]).map(x=>x.person_id),v.workshop?.active?.scholar_id,v.scouting?.person_id,...(v.caravansOutgoing||[]).filter(c=>c.status!=='completed').map(c=>c.courier_id)].filter(Boolean).map(String));
   const eligible=p.filter(x=>Number(x.age)>=16&&Number(x.health)>20&&Number(x.energy)>22&&Number(x.hunger)>18&&Number(x.thirst)>18&&!x.secondary_city_id&&!x.training_until_day&&!busy.has(String(x.id)));
   const socialGuide=eligible.find(x=>String(x.id)===String(diplomaticId)&&x.job==='explorateur');
   const free=eligible.filter(x=>String(x.id)!==String(diplomaticId));
   const available=(job)=>free.find(x=>x.job===job)||free.find(x=>x.job===v.culture?.specialty&&v.culture?.passiveJob===job)||free[0];
   const attempt=async(label,path,body)=>{try{if(!botPlaySchedule(bot.player_id).active||(schedule.dailyLimit!=null&&played>=schedule.dailyLimit))return false;await action(bot,path,body);last=label;played++;await pool.query('INSERT INTO origins_bot_actions(player_id,day,action) VALUES($1,$2,$3)',[bot.player_id,worldDay(),label]);return true;}catch(e){error=e.message;return false;}};
   const harvest=async(kind,worker)=>worker&&attempt('récolte '+kind,'/api/harvest',{workerId:Number(worker.id),nearest:true,kind});
   const built=(v.buildingLevels||[]).concat(v.constructionSites||[]);
   const build=async(kind)=>{
    if(!costs[kind]||(v.constructionSites||[]).length||Object.keys(costs[kind]).some(k=>Number(r[k]||0)<Number(costs[kind][k]||0)))return false;
    const cells=(await pool.query('SELECT x,y FROM origins_discoveries WHERE player_id=$1 ORDER BY (x-$2)*(x-$2)+(y-$3)*(y-$3) LIMIT 160',[bot.player_id,bot.x,bot.y])).rows;
    const valid=cells.filter(c=>raceTerrainAllowed(bot.race,Number(c.x),Number(c.y))&&(kind!=='port'||bot.race==='mermaid'||[[1,0],[-1,0],[0,1],[0,-1]].some(([dx,dy])=>terrain(Number(c.x)+dx,Number(c.y)+dy)==='water'))&&!built.some(d=>Math.hypot(Number(d.x)-Number(c.x),Number(d.y)-Number(c.y))<3));
    for(const c of valid.slice(0,5))if(await attempt('construction '+kind,'/api/build',{kind,x:Number(c.x),y:Number(c.y),rotation:0}))return true;
    return false;
   };
   const [rivalBotId,rivalVillageId]=String(process.env.BOT_RIVALRY||'').split(':');
   const rivalId=String(bot.player_id)===rivalBotId&&/^\d+$/.test(rivalVillageId)&&rivalVillageId!==rivalBotId?rivalVillageId:null;
   // Survival before diplomacy, farming or military decisions.
   for(const kind of ['water','food'].sort((a,b)=>Number(r[a])-Number(r[b]))){
    if(Number(r[kind])>=Math.max(20,p.length*5))continue;
    const job=kind==='water'?'porteur d’eau':'cueilleur';
    if(await harvest(kind,available(job)))return;
    if(!(v.workOrders||[]).some(w=>w.kind===kind)){
     const worker=free.find(q=>q.job==='sans métier')||free.find(q=>!['porteur d’eau','cueilleur','combattant'].includes(q.job));
     if(worker&&!p.some(q=>q.job===job||q.training_job===job)&&v.availableJobs?.includes(job)&&await attempt('survie : formation '+job,'/api/job',{id:Number(worker.id),job}))return;
    }
   }
   if(rivalId&&Number(r.food)>p.length*4&&Number(r.water)>p.length*4){
    try{
     if(!b.barracks){
      if(await build('barracks'))return;
      if(!(v.constructionSites||[]).length){
       const missing=['wood','stone'].find(key=>Number(r[key])<costs.barracks[key]);
       if(missing&&await harvest(missing,available(missing==='wood'?'bûcheron':'tailleur de pierre')))return;
      }
     }else{
      const response=await fetch('http://127.0.0.1:'+port+'/api/military',{headers:{Authorization:'Bearer '+bot.token,'X-Origins-Bot-Internal':secret},signal:AbortSignal.timeout(10000)});
      if(response.ok){
       const {army}=await response.json();
       const raidGroup=(army?.groups||[]).find(group=>group.name==='Patrouille de la tribu');
       const targets=(await pool.query(`SELECT b.id,b.x,b.y,b.level,EXISTS(
        SELECT 1 FROM origins_discoveries d WHERE d.player_id=$1 AND d.x=b.x AND d.y=b.y
       ) AS discovered,(p.created_at<=now()-interval '24 hours' AND a.created_at<=now()-interval '24 hours'
        AND NOT EXISTS(SELECT 1 FROM origins_building_raids z WHERE z.attacker_id=$1 AND z.defender_id=$2 AND z.last_at>now()-interval '1 hour')
       ) AS raid_allowed FROM origins_buildings b JOIN origins_players p ON p.id=b.player_id
       JOIN origins_players a ON a.id=$1
       WHERE b.player_id=$2 AND b.kind<>'chief'
       AND NOT EXISTS(SELECT 1 FROM origins_diplomacy z WHERE z.a=LEAST(a.id,p.id) AND z.b=GREATEST(a.id,p.id) AND z.treaty='alliance')
       AND NOT EXISTS(SELECT 1 FROM origins_diplomatic_pacts z WHERE z.a=LEAST(a.id,p.id) AND z.b=GREATEST(a.id,p.id) AND z.active AND z.kind='pact')
       ORDER BY b.level,(b.x-a.x)*(b.x-a.x)+(b.y-a.y)*(b.y-a.y),b.id LIMIT 30`,[bot.player_id,rivalId])).rows
       .filter(target=>bot.race==='toad'||(terrain(target.x,target.y)==='water')===(bot.race==='mermaid'));
       const home=raidGroup&&!raidGroup.arrival_at&&Number(raidGroup.x)===Number(bot.x)&&Number(raidGroup.y)===Number(bot.y);
       const commander=free.find(q=>q.job==='combattant'&&!(army.groups||[]).some(g=>String(g.commander_id)===String(q.id)));
       if(home){
        const composition={...raidGroup.composition};
        for(const [k,n] of Object.entries(army.unassigned||{}))composition[k]=Number(composition[k]||0)+Number(n||0);
        if((Number(army.unassignedSoldiers)>0||(!raidGroup.commander_id&&commander))&&await attempt('rivalité : renforts et commandement','/api/military/groups',{action:'edit',groupId:raidGroup.id,name:raidGroup.name,composition,commanderId:raidGroup.commander_id||commander?.id||null}))return;
       }
       if(!raidGroup?.commander_id&&!commander&&!p.some(q=>q.job==='combattant'||q.training_job==='combattant')&&p.length>=5){
        const candidate=free.find(q=>!['porteur d’eau','cueilleur','chasseur','pêcheur'].includes(q.job));
        if(candidate&&v.availableJobs?.includes('combattant')&&await attempt('rivalité : formation commandant','/api/job',{id:Number(candidate.id),job:'combattant'}))return;
       }
       const target=targets.find(t=>t.discovered&&t.raid_allowed&&raidGroup?.soldiers>=5&&raidGroup.attack>=Number(t.level)*4);
       if(target&&!raidGroup.arrival_at){
        const x=Number(target.x),y=Number(target.y);
        if(Math.hypot(x-raidGroup.x,y-raidGroup.y)<=1.5){
         if(await attempt('rivalité : raid','/api/military/raid',{groupId:raidGroup.id,targetId:Number(target.id)}))return;
        }else if(await attempt('rivalité : marche offensive','/api/military/groups',{action:'move',groupId:raidGroup.id,x,y}))return;
       }
       if(targets.length&&army){
        const atHome=raidGroup&&!raidGroup.arrival_at&&Number(raidGroup.x)===Number(bot.x)&&Number(raidGroup.y)===Number(bot.y);
        if(raidGroup&&!raidGroup.arrival_at&&!atHome&&!target&&raidGroup.soldiers<5&&await attempt('rivalité : repli','/api/military/groups',{action:'move',groupId:raidGroup.id,x:Number(bot.x),y:Number(bot.y)}))return;
        if(Number(army.unassignedSoldiers)>=5&&(!raidGroup||(atHome&&raidGroup.soldiers<5))){
         if(!raidGroup){
          if(await attempt('rivalité : formation de la patrouille','/api/military/groups',{action:'create',name:'Patrouille de la tribu',composition:army.unassigned,commanderId:commander?.id||null}))return;
         }else if(await attempt('rivalité : regroupement','/api/military/groups',{action:'delete',groupId:raidGroup.id}))return;
        }
        const recruits=(army.catalog||[]).filter(unit=>!unit.locked&&Object.entries(unit.cost).every(([key,cost])=>Number(r[key])>=cost+(key==='food'?p.length*4:0)));
        recruits.sort((a,b)=>b.attack-a.attack||a.minutes-b.minutes);
        if(!army.training_until&&army.soldiers<army.capacity&&recruits.length&&await attempt('rivalité : recrutement','/api/military/train',{unitId:recruits[0].id}))return;
        const scout=socialGuide||available('explorateur');
        const unknown=targets.find(t=>!t.discovered&&!(v.expeditions||[]).some(e=>Number(e.x)===Number(t.x)&&Number(e.y)===Number(t.y)));
        if(scout&&unknown&&!target&&await attempt('rivalité : reconnaissance','/api/explore',{personId:Number(scout.id),x:Number(unknown.x),y:Number(unknown.y)}))return;
       }
      }
     }
    }catch(e){error=e.message;}
   }
   // Expeditions de rencontre : vrais trajets, pas de découverte artificielle.
   // Une mission sociale en cours au maximum, sans détourner les travailleurs vitaux.
   if(socialGuide&&!(v.expeditions||[]).some(e=>String(e.person_id)===String(diplomaticId))&&Number(r.food)>=Math.max(30,p.length*5)&&Number(r.water)>=Math.max(40,p.length*5)){
    const recent=(await pool.query("SELECT 1 FROM origins_bot_actions WHERE player_id=$1 AND action='expédition diplomatique' AND created_at>now()-interval '10 minutes' LIMIT 1",[bot.player_id])).rowCount;
    if(!recent){
     const targets=(await pool.query(`SELECT p.id,p.x,p.y,p.race,
       ((p.x-$2)*(p.x-$2)+(p.y-$3)*(p.y-$3)) AS distance2
       FROM origins_players p JOIN origins_bots b ON b.player_id=p.id
       WHERE p.id<>$1 AND EXISTS(SELECT 1 FROM origins_people h WHERE h.player_id=p.id AND h.health>0)
       AND NOT EXISTS(SELECT 1 FROM origins_known_tribes k WHERE k.player_id=$1 AND k.target_player_id=p.id)
       AND NOT EXISTS(SELECT 1 FROM origins_discoveries d WHERE d.player_id=$1 AND d.x=p.x AND d.y=p.y)
       AND NOT EXISTS(SELECT 1 FROM origins_expeditions e WHERE e.completed_at IS NULL AND e.x=p.x AND e.y=p.y)
       ORDER BY distance2,p.id LIMIT 40`,[bot.player_id,bot.x,bot.y])).rows;
     for(const target of targets.slice(0,20)){
      const x=Number(target.x),y=Number(target.y),water=waterSourceInfo(x,y);
      if(bot.race==='mermaid'?!water:(bot.race!=='toad'&&water&&!water.shore))continue;
      if(await attempt('expédition diplomatique','/api/explore',{x,y,personId:Number(socialGuide.id)}))break;
     }
    }
   }

   // Same tutorial API and rewards as human players; do not bypass their schedule.
   let tutorial=null;
   try{
    const response=await fetch('http://127.0.0.1:'+port+'/api/tutorial',{headers:{Authorization:'Bearer '+bot.token,'X-Origins-Bot-Internal':secret},signal:AbortSignal.timeout(10000)});
    if(response.ok)tutorial=await response.json();
   }catch(e){error=e.message;}
   if(tutorial?.current&&tutorial.ready){
     let claimed=0;
     for(let i=0;i<3&&tutorial?.current&&tutorial.ready;i++){
      if(!await attempt('tutoriel : récompense '+tutorial.current,'/api/tutorial/claim',{step:tutorial.current}))break;
      claimed++;
      if(i===2)break;
      try{
       const response=await fetch('http://127.0.0.1:'+port+'/api/tutorial',{headers:{Authorization:'Bearer '+bot.token,'X-Origins-Bot-Internal':secret},signal:AbortSignal.timeout(10000)});
       if(!response.ok)break;
       tutorial=await response.json();
      }catch(e){error=e.message;break;}
     }
     if(claimed)return;
    }
   if(tutorial?.current&&!tutorial.ready&&free.length){
    const step=tutorial.current;
    const vital=Math.max(12,p.length*3);
    if(Number(r.water)<vital&&await harvest('water',available('porteur d’eau')))return;
    if(Number(r.food)<vital&&await harvest('food',available('cueilleur')))return;
    const resource={water:'water',specialwater:'water',wood:'wood',stone:'stone',food:'food'}[step];
    if(resource){
     const job={water:'porteur d’eau',wood:'bûcheron',stone:'tailleur de pierre',food:'cueilleur'}[resource];
     const worker=step==='specialwater'?free.find(q=>q.job===job):available(job);
     if(!(v.workOrders||[]).some(w=>w.kind===resource)&&Number(r[resource])<Number(caps[resource]||Infinity)&&await harvest(resource,worker))return;
    }
    if(step==='explore'&&free.length&&!(v.expeditions||[]).some(e=>String(e.person_id)!==String(diplomaticId))){
     const guide=free.find(q=>q.job==='explorateur')||free.find(q=>q.job!=='porteur d’eau')||free[0];
     const discovered=new Set((await pool.query('SELECT x,y FROM origins_discoveries WHERE player_id=$1',[bot.player_id])).rows.map(c=>c.x+','+c.y));
     for(let i=0;i<16;i++){
      const angle=(Number(bot.player_id)+i)*2.399963,dist=5+Math.floor(i/4);
      const x=Math.round(Number(bot.x)+Math.cos(angle)*dist),y=Math.round(Number(bot.y)+Math.sin(angle)*dist);
      if(x<0||y<0||x>=worldSize||y>=worldSize||discovered.has(x+','+y)||!raceTerrainAllowed(bot.race,x,y))continue;
      if(await attempt('tutoriel : exploration','/api/explore',{x,y,personId:Number(guide.id)}))return;
     }
    }
    const tutorialBuilding={hut:'hut',housing:'hut',storage:'store'}[step];
    if(tutorialBuilding&&!(v.constructionSites||[]).length){
     const cost=costs[tutorialBuilding];
     if(Object.entries(cost).every(([k,n])=>Number(r[k]||0)>=n)){
      const cells=(await pool.query('SELECT x,y FROM origins_discoveries WHERE player_id=$1 ORDER BY (x-$2)*(x-$2)+(y-$3)*(y-$3) LIMIT 160',[bot.player_id,bot.x,bot.y])).rows;
      const built=v.buildingLevels||[];
      for(const c of cells.filter(c=>raceTerrainAllowed(bot.race,Number(c.x),Number(c.y))&&!built.some(d=>Math.hypot(Number(d.x)-Number(c.x),Number(d.y)-Number(c.y))<3)).slice(0,5))
       if(await attempt(step==='storage'?'tutoriel : réserve':'tutoriel : hutte','/api/build',{kind:tutorialBuilding,x:Number(c.x),y:Number(c.y),rotation:0}))return;
     }else{
      const k=['wood','stone','food'].find(k=>Number(r[k]||0)<Number(cost[k]||0));
      if(k&&await harvest(k,available(({wood:'bûcheron',stone:'tailleur de pierre',food:'cueilleur'})[k])))return;
     }
    }
    if(step==='pottery'&&!v.workshop?.active){
     const tech=(v.workshop?.catalog||[]).find(t=>t.id==='pottery'),done=new Set(v.workshop?.researched||[]);
     const scholar=free.find(q=>q.job==='savant'||q.job===v.culture?.specialty&&v.culture?.passiveJob==='savant');
     if(tech&&scholar&&(tech.requires||[]).every(k=>done.has(k))&&Object.entries(tech.cost||{}).every(([k,n])=>Number(r[k]||0)>=n)&&await attempt('tutoriel : poterie','/api/workshop/research',{techId:'pottery'}))return;
     if(tech&&scholar&&Number(r.knowledge)<Number(tech.cost?.knowledge||0)&&await harvest('study',scholar))return;
     if(tech&&Number(r.stone)<Number(tech.cost?.stone||0)&&await harvest('stone',available('tailleur de pierre')))return;
     if(!p.some(q=>['savant','érudit des flammes','sculpteur runique'].includes(q.job)||q.training_job==='savant')){
      const worker=free.find(q=>q.job==='sans métier')||free.find(q=>!['porteur d’eau','explorateur'].includes(q.job));
      const job=v.availableJobs?.includes('savant')?'savant':v.culture?.passiveJob==='savant'?v.culture.specialty:null;
      if(worker&&job&&await attempt('tutoriel : formation savant','/api/job',{id:Number(worker.id),job}))return;
     }
    }
    if(['training','specialwater'].includes(step)&&!p.some(q=>q.job==='porteur d’eau'||q.training_job==='porteur d’eau')){
     const worker=free.find(q=>q.job==='sans métier')||free.find(q=>q.job!=='explorateur');
     if(worker&&await attempt('tutoriel : formation porteur d’eau','/api/job',{id:Number(worker.id),job:'porteur d’eau'}))return;
    }
   }
   // Buy only useful lots at acceptable rates, preserving survival reserves.
   const marketFloor={food:Math.max(18,p.length*4),water:Math.max(24,p.length*4),wood:24,stone:20,knowledge:10};
   const marketValue=k=>k==='knowledge'?3:1;
   const offers=(await pool.query("SELECT * FROM origins_market_offers WHERE status='open' AND seller_id<>$1 ORDER BY id DESC LIMIT 300",[bot.player_id])).rows;
   const useful=offers.filter(o=>!o.is_order&&Number(r[o.offered_kind])<marketFloor[o.offered_kind]*1.3&&Number(r[o.requested_kind])-Number(o.requested_amount)>=marketFloor[o.requested_kind]&&Number(r[o.offered_kind])+Number(o.offered_amount)<=Number(caps[o.offered_kind])&&Number(o.offered_amount)*marketValue(o.offered_kind)>=Number(o.requested_amount)*marketValue(o.requested_kind)*.85).sort((a,b)=>Number(r[a.offered_kind])/marketFloor[a.offered_kind]-Number(r[b.offered_kind])/marketFloor[b.offered_kind]);
   if(useful[0]&&await attempt('achat au marché mondial','/api/market/buy',{id:Number(useful[0].id)}))return;
   const rareBalances=Object.fromEntries((v.equipment?.materials||[]).map(m=>[m.kind,Number(m.quantity)]));
   const chiefNeeds=v.chiefTradeCosts?.[Number(v.workshop?.chiefLevel||1)]||{};
   const reserve=k=>Math.max(Number(marketFloor[k]||0),Number(chiefNeeds[k]||0),Object.hasOwn(rareBalances,k)?2:0);
   const stock=k=>Number(r[k]??rareBalances[k]??0);
   const value=k=>Object.hasOwn(marketFloor,k)?marketValue(k):6;
   const deliveries=offers.filter(o=>o.is_order&&stock(o.requested_kind)-Number(o.requested_amount)>=reserve(o.requested_kind)&&stock(o.offered_kind)+Number(o.offered_amount)<=Number(caps[o.offered_kind]??1000)&&Number(o.offered_amount)*value(o.offered_kind)>=Number(o.requested_amount)*value(o.requested_kind)*.85);
   if(deliveries[0]&&await attempt('livraison commande achat','/api/market/buy',{id:Number(deliveries[0].id)}))return;
   const myOffers=(await pool.query("SELECT * FROM origins_market_offers WHERE seller_id=$1 AND status='open'",[bot.player_id])).rows;
   const stale=myOffers.find(o=>!o.is_order&&(Number(r[o.offered_kind])<marketFloor[o.offered_kind]||Date.now()-Date.parse(o.created_at)>3600000)||o.is_order&&Date.now()-Date.parse(o.created_at)>86400000);
   if(stale&&await attempt('retrait annonce marché','/api/market/cancel',{id:Number(stale.id)}))return;
   if(myOffers.length<3){
    const missing=Object.entries(chiefNeeds).find(([k,n])=>stock(k)<n&&!myOffers.some(o=>o.is_order&&o.requested_kind===k)&&!offers.some(o=>!o.is_order&&o.offered_kind===k));
    if(missing){const [requestedKind,needed]=missing,requestedAmount=needed-stock(requestedKind),offeredAmount=requestedAmount*6;
     const pay=['wood','stone','food','water'].sort((a,b)=>(stock(b)-reserve(b))-(stock(a)-reserve(a))).find(k=>stock(k)-reserve(k)>=offeredAmount);
     if(pay&&await attempt('commande matériau civilisation','/api/market/post',{isOrder:true,offeredKind:pay,offeredAmount,requestedKind,requestedAmount}))return;
    }
    const proposal=chooseTrade(r,caps,p.length,forecasts);
    if(proposal&&!myOffers.some(o=>o.offered_kind===proposal.offeredKind&&o.requested_kind===proposal.requestedKind)&&await attempt('publication marché mondial','/api/market/post',proposal))return;
   }

   if(v.strangers?.length&&p.length<Number(v.statistics?.citizens?.maxPopulation||30)&&await attempt('accueil habitant','/api/stranger/decide',{id:Number(v.strangers[0].id),decision:'accueillir'}))return;
   const incoming=(v.caravansIncoming||[]).find(c=>c.status==='awaiting'||(c.status==='travel'&&Date.parse(c.started_at)+Number(c.outward_ms)<=Date.now()));
   if(incoming){const decision=tradeDecision(incoming,r,caps,p.length,forecasts);if(await attempt('commerce '+decision,'/api/caravans/decide',{id:Number(incoming.id),decision}))return;}
   for(const farm of v.farmPlots||[]){const availableCrops=bot.race==='myconid'?myconidCrops:crops;const body={buildingId:Number(farm.building_id),slot:Number(farm.slot||1)},crop=availableCrops[farm.crop];if(crop&&Number(farm.progress)>=crop.days&&await attempt('récolte agricole','/api/farms/harvest',body))return;if(crop&&Number(farm.watered_day)!==worldDay()&&await attempt('arrosage','/api/farms/water',body))return;if(!farm.crop&&Number(r.food)>p.length*4){const choice=Object.entries(availableCrops).filter(([,c])=>c.seasons.includes(season())).sort((a,b)=>b[1].yield/b[1].days-a[1].yield/a[1].days)[0];if(choice&&await attempt('semis '+choice[0],'/api/farms/plant',{...body,crop:choice[0]}))return;}}
   if(!free.length)return;
   for(const shortage of rankShortages(r,caps,p.length,forecasts)){if(shortage.urgent&&await harvest(shortage.kind,available(({food:'cueilleur',water:'porteur d’eau',wood:'bûcheron',stone:'tailleur de pierre'})[shortage.kind])))return;}
   if(Number(r.food)<Math.max(14,p.length*3)&&await harvest('food',available('cueilleur')))return;
   if(Number(r.water)<Math.max(18,p.length*3)&&await harvest('water',available('porteur d’eau')))return;
   // Territorial expansion only after survival reserves are secured; same public API as players.
   if(Number(r.food)>p.length*4+10&&Number(r.water)>p.length*4&&Number(r.wood)>30&&Number(r.stone)>24){
    try{
     const response=await fetch('http://127.0.0.1:'+port+'/api/territories',{headers:{Authorization:'Bearer '+bot.token,'X-Origins-Bot-Internal':secret},signal:AbortSignal.timeout(10000)});
     if(response.ok){const t=await response.json();
      const rareKeys=Object.keys(t.catalog),rareStock=Object.fromEntries(t.inventory.map(i=>[i.kind,Number(i.quantity)]));
      const nextChiefCost=v.chiefTradeCosts?.[Number(v.workshop?.chiefLevel||1)]||{};
      const rareOffers=offers.filter(o=>!o.is_order&&rareKeys.includes(o.offered_kind)&&['wood','stone','food','water','knowledge'].includes(o.requested_kind)&&Number(r[o.requested_kind])-Number(o.requested_amount)>=marketFloor[o.requested_kind]&&Number(rareStock[o.offered_kind]||0)<(Math.max(3,Number(nextChiefCost[o.offered_kind]||0),...(v.workshop?.catalog||[]).filter(tech=>!(v.workshop?.researched||[]).includes(tech.id)).map(tech=>Number(tech.cost?.[o.offered_kind]||0))))&&Number(o.requested_amount)<=Number(o.offered_amount)*t.catalog[o.offered_kind].rate*1.5);
      if(rareOffers[0]&&await attempt('achat ressource stratégique','/api/market/buy',{id:Number(rareOffers[0].id)}))return;
      const surplus=t.inventory.find(i=>t.catalog[i.kind]&&Number(i.quantity)>=(['fairy_essence','dragon_fire','mermaid_scale','naga_venom',"human_parchment","dwarf_rune","elf_heartwood","orc_fang","troll_resin","tree_sap","toad_mucus","centaur_hair","penguin_ice","golem_core","ant_chitin","myconid_spore"].includes(i.kind)?8:['iron','gold','copper','tin'].includes(i.kind)?8:3)&&!myOffers.some(o=>o.offered_kind===i.kind));
      if(surplus&&myOffers.length<3){const rule=t.catalog[surplus.kind];if(await attempt('vente ressource stratégique','/api/market/post',{offeredKind:surplus.kind,requestedKind:rule.reward,offeredAmount:1,requestedAmount:Math.ceil(rule.rate*1.5)}))return;}
      const miner=free.find(x=>['mineur','mineur des profondeurs'].includes(x.job));const extract=t.sectors.filter(x=>x.extractable&&!x.mining).sort((a,b)=>Number(rareStock[a.deposit.kind]||0)-Number(rareStock[b.deposit.kind]||0))[0];
      if(miner&&extract&&await attempt('exploitation '+extract.deposit.kind,'/api/territories/action',{action:'extract',sx:extract.sx,sy:extract.sy,personId:Number(miner.id)}))return;
      const enemy=t.sectors.find(x=>x.adjacent&&!x.mine&&x.owner&&!x.protected&&x.deposit);
      if(enemy&&t.owned<t.limit){
       const ownArmy=Number((await pool.query('SELECT soldiers FROM origins_troops WHERE player_id=$1',[bot.player_id])).rows[0]?.soldiers||0);
       const enemyArmy=Number((await pool.query('SELECT soldiers FROM origins_troops WHERE player_id=$1',[enemy.owner.id])).rows[0]?.soldiers||0);
       if(ownArmy>=3&&ownArmy>enemyArmy+2){
        const contact=(v.knownTribes||[]).find(q=>String(q.id)===String(enemy.owner.id));
        const lo=Math.min(Number(bot.player_id),Number(enemy.owner.id)),hi=Math.max(Number(bot.player_id),Number(enemy.owner.id));
        const war=(await pool.query("SELECT 1 FROM origins_diplomatic_pacts WHERE a=$1 AND b=$2 AND kind='war' AND active",[lo,hi])).rowCount;
        if(war&&await attempt('conquête stratégique','/api/territories/action',{action:'capture',sx:enemy.sx,sy:enemy.sy}))return;
        if(!war&&contact&&contact.treaty!=='alliance'&&Number(contact.reputation)<0&&await attempt('déclaration de guerre territoriale','/api/military/pact',{targetId:Number(enemy.owner.id),kind:'war',action:'propose'}))return;
       }
      }
      const claim=t.sectors.filter(x=>x.adjacent&&!x.owner&&x.deposit).sort((a,b)=>Math.hypot(a.sx*8+4-bot.x,a.sy*8+4-bot.y)-Math.hypot(b.sx*8+4-bot.x,b.sy*8+4-bot.y))[0];
      if(claim&&t.owned<t.limit&&await attempt('revendication stratégique','/api/territories/action',{action:'claim',sx:claim.sx,sy:claim.sy}))return;
      const item=t.inventory.find(i=>t.catalog[i.kind]&&!['iron','gold','copper','tin'].includes(i.kind)&&Number(i.quantity)>Math.max(3,Number(nextChiefCost[i.kind]||0))&&!['fairy_essence','dragon_fire','mermaid_scale','naga_venom','human_parchment','dwarf_rune','elf_heartwood','orc_fang','troll_resin','tree_sap','toad_mucus','centaur_hair','penguin_ice','golem_core','ant_chitin','myconid_spore'].includes(i.kind)&&Number(r[t.catalog[i.kind].reward])<Number(caps[t.catalog[i.kind].reward])*.6);
      if(item&&await attempt('conversion ressource rare','/api/territories/action',{action:'exchange',kind:item.kind}))return;
     }
    }catch(e){error=e.message;}
   }
   // Diplomatie après les besoins vitaux, seulement avec les contacts connus.
   const diplomaticContacts=(v.knownTribes||[]).filter(contact=>String(contact.id)!==rivalId);
   // Social alliances: one successful decision per six game days, only after survival.
   // Use the same authenticated routes and membership limits as human players.
   try{
    const healthy=Number(r.food)>=p.length*4&&Number(r.water)>=p.length*4&&p.length>=2;
    const recent=(await pool.query("SELECT 1 FROM origins_bot_actions WHERE player_id=$1 AND action LIKE 'alliance sociale %' AND day>$2 LIMIT 1",[bot.player_id,worldDay()-6])).rowCount;
    if(healthy&&!recent&&diplomaticContacts.length){
     const response=await fetch('http://127.0.0.1:'+port+'/api/social/guilds',{headers:{Authorization:'Bearer '+bot.token,'X-Origins-Bot-Internal':secret},signal:AbortSignal.timeout(10000)});
     if(response.ok){
      const social=await response.json(),mine=social.mine;
      const contacts=new Map(diplomaticContacts.map(t=>[String(t.id),t]));
      const score=t=>Number(t?.reputation||0)+(t?.treaty==='alliance'?25:0);
      if(mine){
       const peers=(social.members||[]).filter(m=>String(m.id)!==String(bot.player_id));
       const knownPeers=peers.map(m=>contacts.get(String(m.id))).filter(Boolean);
       if(knownPeers.length>=1&&knownPeers.every(t=>Number(t.reputation)<=-40)&&await attempt('alliance sociale départ','/api/social/guilds/action',{action:'leave'}))return;
       if(mine.role==='leader'&&peers.length<49){
        const eligible=(await pool.query(`SELECT p.id FROM origins_players p LEFT JOIN origins_guild_members m ON m.player_id=p.id LEFT JOIN origins_guild_invites i ON i.player_id=p.id AND i.guild_id=$1 WHERE m.player_id IS NULL AND i.player_id IS NULL AND p.id=ANY($2::bigint[])`,[mine.guild_id,diplomaticContacts.filter(t=>score(t)>=40).map(t=>t.id)])).rows;
        const candidate=eligible.map(x=>contacts.get(String(x.id))).filter(Boolean).sort((a,b)=>score(b)-score(a))[0];
        if(candidate&&await attempt('alliance sociale invitation','/api/social/guilds/action',{action:'invite',targetId:Number(candidate.id)}))return;
       }
      }else{
       const ids=(social.guilds||[]).map(g=>g.id);
       const leaders=ids.length?(await pool.query("SELECT guild_id,player_id FROM origins_guild_members WHERE guild_id=ANY($1::bigint[]) AND role='leader'",[ids])).rows:[];
       const byGuild=new Map(leaders.map(l=>[String(l.guild_id),contacts.get(String(l.player_id))]));
       const invited=new Set((social.invites||[]).map(g=>String(g.id)));
       const options=(social.guilds||[]).filter(g=>Number(g.members)<50&&(g.open_join||invited.has(String(g.id)))&&byGuild.has(String(g.id))&&score(byGuild.get(String(g.id)))>= (invited.has(String(g.id))?20:35)).sort((a,b)=>score(byGuild.get(String(b.id)))-score(byGuild.get(String(a.id)))||Number(a.members)-Number(b.members));
       if(options.length&&await attempt('alliance sociale adhésion','/api/social/guilds/action',{action:'join',guildId:options[0].id}))return;
       const trusted=diplomaticContacts.filter(t=>score(t)>=40);
       const founder=Number(bot.player_id)%4===0||bot.profile==='explorateur';
       if(founder&&trusted.length>=2&&worldDay()-Number(bot.created_day)>=6){
        const tag='B'+Number(bot.player_id).toString(36).toUpperCase().slice(-5);
        const names=['Pacte de l’Aube','Gardiens des Origines','Cercle des Horizons','Union des Peuples'];
        if(await attempt('alliance sociale fondation','/api/social/guilds/action',{action:'create',name:names[Number(bot.player_id)%names.length]+' '+tag,tag,description:'Alliance de coopération entre peuples et partenaires de confiance.',openJoin:false}))return;
       }
      }
     }
    }
   }catch(e){error=e.message;}

   const invitation=diplomaticContacts.find(t=>t.mutual&&String(t.proposed_by)===String(t.id)&&t.treaty!=='alliance');
   if(invitation&&await attempt('diplomatie réponse alliance','/api/diplomacy/action',{targetId:Number(invitation.id),action:Number(invitation.reputation)>=40?'accept':'decline'}))return;
   const ally=diplomaticContacts.find(t=>t.mutual&&Number(t.reputation)>=(temperament==='agressif'?75:40)&&t.treaty!=='alliance'&&!t.proposed_by);
   if(ally&&await attempt('diplomatie proposition alliance','/api/diplomacy/action',{targetId:Number(ally.id),action:'propose'}))return;
   const greeting=diplomaticContacts.find(t=>temperament!=='agressif'&&Number(t.reputation)<40&&(t.last_greeting_day==null||worldDay()-Number(t.last_greeting_day)>=3));
   if(greeting&&await attempt('diplomatie signe de paix','/api/diplomacy/action',{targetId:Number(greeting.id),action:'greet'}))return;
   if(Number(v.statistics?.citizens?.availableHousingSlots??0)<1&&Number(v.statistics?.citizens?.homeless??0)>0&&await build('hut'))return;
   if(!b.work&&await build('work'))return;
   if(Number(r.wood)<18&&await harvest('wood',available('bûcheron')))return;
   if(Number(r.stone)<15&&await harvest('stone',available('tailleur de pierre')))return;
   if(b.work&&!v.workshop?.active){
    const done=new Set(v.workshop?.researched||[]);
    const tech=(v.workshop?.catalog||[]).find(t=>Number(t.facility==='work'?v.workshop?.atelierLevel:v.workshop?.chiefLevel)>=Number(t.requiredBuildingLevel||t.tier||1)&&!done.has(t.id)&&(t.requires||[]).every(k=>done.has(k))&&Object.entries(t.cost||{}).every(([k,n])=>Number(r[k]??v.equipment?.materials?.find(m=>m.kind===k)?.quantity??0)>=Number(n)));
    if(tech&&await attempt('recherche '+tech.id,'/api/workshop/research',{techId:tech.id}))return;
   }
   if(p.length>=3&&!p.some(x=>x.job==='porteur d’eau'||x.training_job==='porteur d’eau')){
    const worker=free.find(x=>!['explorateur','savant','érudit des flammes','sculpteur runique'].includes(x.job));
    if(worker&&await attempt('formation ressource vitale','/api/job',{id:Number(worker.id),job:'porteur d’eau'}))return;
   }
   if(!b.store&&Number(r.wood)>35&&await build('store'))return;
   const safe=Number(r.food)>p.length*4&&Number(r.water)>p.length*4;
   if(safe&&p.length>=4){
    // Recruit only from economic surplus, respecting the same catalog as players.
    if(!rivalId&&p.length>=6&&Number(r.food)>p.length*6+18&&Number(r.wood)>35&&Number(r.stone)>30){
     if(!b.barracks){if(await build('barracks'))return;}
     else try{
      const response=await fetch('http://127.0.0.1:'+port+'/api/military',{headers:{Authorization:'Bearer '+bot.token,'X-Origins-Bot-Internal':secret},signal:AbortSignal.timeout(10000)});
      if(response.ok){const {army,creatures}=await response.json();
       const patrol=(army?.groups||[]).find(g=>g.name==='Patrouille de la tribu');
       if(!patrol&&Number(army?.unassignedSoldiers)>=3){
        const composition={};let remaining=Math.max(2,Math.floor(army.unassignedSoldiers*.6));
        for(const u of [...(army.catalog||[])].sort((a,b)=>b.attack-a.attack)){const n=Math.min(remaining,Number(army.unassigned?.[u.id]||0));if(n){composition[u.id]=n;remaining-=n;}if(!remaining)break;}
        if(await attempt('création patrouille','/api/military/groups',{action:'create',name:'Patrouille de la tribu',composition}))return;
       }
       if(patrol&&!patrol.arrival_at){
        if(temperament==='agressif'&&patrol.soldiers>=5&&Number(r.food)>p.length*6+patrol.soldiers*2){
         const recent=(await pool.query("SELECT 1 FROM origins_bot_actions WHERE player_id=$1 AND action='raid tribal' AND created_at>now()-interval '6 hours' LIMIT 1",[bot.player_id])).rowCount;
         if(!recent){
          const targets=(await pool.query(`SELECT b.id,b.x,b.y,b.level FROM origins_buildings b JOIN origins_players p ON p.id=b.player_id JOIN origins_discoveries d ON d.player_id=$1 AND d.x=b.x AND d.y=b.y WHERE b.player_id<>$1 AND p.created_at<now()-interval '24 hours' AND b.kind<>'chief' AND (b.x-$2)*(b.x-$2)+(b.y-$3)*(b.y-$3)<=576 AND NOT EXISTS(SELECT 1 FROM origins_diplomacy z WHERE z.a=LEAST($1,b.player_id) AND z.b=GREATEST($1,b.player_id) AND z.treaty='alliance') AND NOT EXISTS(SELECT 1 FROM origins_diplomatic_pacts z WHERE z.a=LEAST($1,b.player_id) AND z.b=GREATEST($1,b.player_id) AND z.active AND z.kind='pact') AND NOT EXISTS(SELECT 1 FROM origins_building_raids z WHERE z.attacker_id=$1 AND z.defender_id=b.player_id AND z.last_at>now()-interval '24 hours') ORDER BY (b.x-$4)*(b.x-$4)+(b.y-$5)*(b.y-$5),b.id LIMIT 12`,[bot.player_id,bot.x,bot.y,patrol.x,patrol.y])).rows;
          const target=targets.find(t=>raceTerrainAllowed(bot.race,Number(t.x),Number(t.y))&&patrol.attack>Number(t.level)*6);
          if(target){if(Math.hypot(target.x-patrol.x,target.y-patrol.y)<=1.5){if(await attempt('raid tribal','/api/military/raid',{groupId:patrol.id,targetId:Number(target.id)}))return;}else if(await attempt('marche offensive','/api/military/groups',{action:'move',groupId:patrol.id,x:target.x,y:target.y}))return;}
         }
        }
        const prey=(creatures||[]).filter(m=>Math.hypot(m.x-bot.x,m.y-bot.y)<=trait.range&&((m.kind==='serpent')===(bot.race==='mermaid'))&&m.hp<=patrol.attack&&m.attack<patrol.defense/Math.max(1,patrol.soldiers)+1).sort((a,b)=>Math.hypot(a.x-patrol.x,a.y-patrol.y)-Math.hypot(b.x-patrol.x,b.y-patrol.y))[0];
        if(prey&&Math.hypot(prey.x-patrol.x,prey.y-patrol.y)<=1.5&&await attempt('patrouille : combat','/api/military/hunt',{groupId:patrol.id,targetId:Number(prey.id)}))return;
        if(prey&&patrol.soldiers&&await attempt('patrouille : déplacement','/api/military/groups',{action:'move',groupId:patrol.id,x:prey.x,y:prey.y}))return;
        if(!prey&&patrol.soldiers&&(Number(patrol.x)!==Number(bot.x)||Number(patrol.y)!==Number(bot.y))&&await attempt('patrouille : retour','/api/military/groups',{action:'move',groupId:patrol.id,x:bot.x,y:bot.y}))return;
        if(Number(patrol.x)===Number(bot.x)&&Number(patrol.y)===Number(bot.y)&&patrol.soldiers<2&&await attempt('patrouille : dissolution','/api/military/groups',{action:'delete',groupId:patrol.id}))return;
       }
       if(army?.unassignedSoldiers&&army.attack>0){
        const prey=(creatures||[]).filter(m=>Math.hypot(m.x-bot.x,m.y-bot.y)<=trait.range&&((m.kind==='serpent')===(bot.race==='mermaid'))&&m.hp<=Object.entries(army.unassigned||{}).reduce((n,[k,v])=>n+v*((army.catalog||[]).find(u=>u.id===k)?.attack||0),0)&&m.attack<2).sort((a,b)=>b.level-a.level)[0];
        if(prey&&await attempt('chasse PvE '+prey.kind,'/api/military/hunt',{targetId:Number(prey.id)}))return;
       }
       if(army&&!army.training_until&&army.soldiers<Math.min(Math.ceil(army.capacity*trait.army),Math.max(0,Math.floor((Number(r.food)-p.length*4)/2)))){
       const choices=(army.catalog||[]).filter(u=>!u.locked&&Object.entries(u.cost).every(([k,n])=>Number(r[k]||0)>=n+(k==='food'?p.length*5:12)));
       const score=u=>(temperament==='defensif'||temperament==='pacifiste'?u.defense*1.5+u.attack:u.attack*1.5+u.defense)+(u.race?2:0)-(u.count||0)*3-u.minutes*.12;
       choices.sort((a,b)=>score(b)-score(a));if(choices.length&&await attempt('formation militaire '+choices[0].id,'/api/military/train',{unitId:choices[0].id}))return;
      }}
     }catch(e){error=e.message;}
    }

    if(p.length>=6&&b.work){const trained=new Set(p.flatMap(q=>[q.job,q.training_job]).filter(Boolean)),spare=free.find(q=>q.job==='sans métier')||free.find(q=>['bûcheron','cueilleur','tailleur de pierre'].includes(q.job)&&p.filter(a=>a.job===q.job).length>1);const techs=new Set(v.workshop?.researched||[]),metal=techs.has('equipment_bronze_work')||techs.has('equipment_iron_work');const stock=Object.fromEntries((v.equipment?.materials||[]).map(i=>[i.kind,Number(i.quantity)]));if(spare&&!trained.has('mineur')&&!trained.has('mineur des profondeurs')&&await attempt('formation mineur','/api/job',{id:Number(spare.id),job:'mineur'}))return;if(metal&&!b.smelter&&Number(r.wood)>60&&Number(r.stone)>65&&await build('smelter'))return;if(b.smelter&&spare&&!trained.has('fondeur')&&await attempt('formation fondeur','/api/job',{id:Number(spare.id),job:'fondeur'}))return;if(metal&&spare&&!trained.has('forgeron')&&await attempt('formation forgeron','/api/job',{id:Number(spare.id),job:'forgeron'}))return;const founder=free.find(q=>q.job==='fondeur'),smith=free.find(q=>q.job==='forgeron');if(founder&&b.smelter){const recipes=Object.entries(v.equipment?.smelting||{}).filter(([k,d])=>techs.has(d.tech)&&Number(stock[k]||0)<(k==='coin'?20:4)&&Number(r.wood)>=d.wood+24&&Object.entries(d.input).every(([m,n])=>Number(stock[m]||0)>=n));for(const [kind] of recipes)if(await attempt('fonte '+kind,'/api/equipment/action',{action:'smelt',kind,personId:Number(founder.id)}))return;}if(smith){const catalog=v.equipment?.catalog||{},items=v.equipment?.items||[];for(const [kind,d] of Object.entries(catalog).filter(([k,d])=>techs.has('equipment_'+k)&&items.filter(i=>i.kind===k).length<1&&Number(r.wood)>=d.wood+24&&Number(r.stone)>=d.stone+20&&Object.entries(d.materials||{}).every(([m,n])=>Number(stock[m]||0)>=n)))if(await attempt('fabrication '+kind,'/api/equipment/action',{action:'craft',kind,personId:Number(smith.id)}))return;}}

    const trained=new Set(p.flatMap(q=>[q.job,q.training_job]).filter(Boolean));
    const jobs=[v.culture?.specialty,'porteur d’eau','cueilleur','bûcheron','tailleur de pierre'].filter(j=>v.availableJobs?.includes(j)&&!trained.has(j));
    const worker=free.find(q=>q.job==='sans métier')||free.find(q=>!['explorateur','savant','érudit des flammes','sculpteur runique',v.culture?.specialty,'porteur d’eau'].includes(q.job)&&p.filter(a=>a.job===q.job).length>1);
    if(worker&&jobs.length&&await attempt('spécialisation '+jobs[0],'/api/job',{id:Number(worker.id),job:jobs[0]}))return;
    if(!b.farm&&bot.race!=='mermaid'&&await build('farm'))return;
    if(!b.gather&&await build('gather'))return;
    if(!b.sawmill&&await build('sawmill'))return;
    if(!b.quarry&&await build('quarry'))return;
    if(!b.port&&['mermaid','toad','penguin'].includes(bot.race)&&await build('port'))return;
    if(p.length>=6&&Number(r.wood)>55&&Number(r.stone)>45&&!(v.constructionSites||[]).length){
     const ownMaterial=({fairy:'fairy_essence',dragon:'dragon_fire',mermaid:'mermaid_scale',naga:'naga_venom',human:'human_parchment',dwarf:'dwarf_rune',elf:'elf_heartwood',orc:'orc_fang',troll:'troll_resin',tree:'tree_sap',toad:'toad_mucus',centaur:'centaur_hair',penguin:'penguin_ice',golem:'golem_core',ant:'ant_chitin',myconid:'myconid_spore'})[bot.race];
     const chief=(v.buildingLevels||[]).find(x=>x.kind==='chief'&&Number(x.level)<5);
     const level=Number(chief?.level||0),rare=Number(v.equipment?.materials?.find(m=>m.kind===ownMaterial)?.quantity||0);
     const canChief=chief&&Object.entries(v.chiefTradeCosts?.[level]||{}).every(([k,n])=>Number(v.equipment?.materials?.find(m=>m.kind===k)?.quantity||0)>=n)&&Number(r.wood)>=30*level+24&&Number(r.stone)>=25*level+20&&Number(r.food)>=10*level+p.length*4&&Number(r.knowledge)>=10*level;
     const target=canChief?chief:(v.buildingLevels||[]).filter(x=>['hut','store','reservoir','work','smelter'].includes(x.kind)&&Number(x.level)<5).sort((a,b)=>Number(a.level)-Number(b.level))[0];
     if(target&&await attempt('amélioration '+target.kind,'/api/buildings/upgrade',{id:Number(target.id),buildingId:Number(target.id)}))return;
    }
   }
   if((v.expeditions||[]).length<Math.max(1,Math.min(3,p.filter(q=>q.job==='explorateur'&&!q.training_until_day).length))&&free.some(q=>q.job==='explorateur')){
    const guide=available('explorateur'),known=new Set((await pool.query('SELECT x,y FROM origins_discoveries WHERE player_id=$1',[bot.player_id])).rows.map(c=>c.x+','+c.y));
    for(let i=0;i<8;i++){
     const angle=(worldDay()+Number(bot.player_id)+i)*2.399963,dist=6+Math.min(18,Math.floor(worldDay()-bot.created_day)/3);
     const x=Math.round(Number(bot.x)+Math.cos(angle)*dist),y=Math.round(Number(bot.y)+Math.sin(angle)*dist);
     if(x<0||y<0||x>=worldSize||y>=worldSize||known.has(x+','+y)||(bot.race!=='toad'&&!raceTerrainAllowed(bot.race,x,y)))continue;
     if(await attempt('exploration','/api/explore',{x,y,personId:Number(guide.id)}))return;
    }
   }
   const scholar=free.find(x=>['savant','érudit des flammes','sculpteur runique'].includes(x.job));
   if(scholar&&Number(r.knowledge)<20&&await harvest('study',scholar))return;
   if(Number(r.food)<45&&await harvest('food',available('cueilleur')))return;
   if(Number(r.water)<65&&await harvest('water',available('porteur d’eau')))return;
   if(Number(r.wood)<45&&await harvest('wood',free[0]))return;
   if(Number(r.stone)<45)await harvest('stone',free[0]);
  }catch(e){error=e.message;}finally{await pool.query('UPDATE origins_bots SET last_tick=now(),last_action=$2,last_error=$3 WHERE player_id=$1',[bot.player_id,last,last==='aucune action'?error:null]);}
 }
 async function tick(){
  if(running)return;running=true;
  const lock=await pool.connect().catch(()=>null);
  if(!lock){running=false;return;}
  try{
   const got=(await lock.query('SELECT pg_try_advisory_lock(511109) AS ok')).rows[0].ok;if(!got)return;
   const cfg=await settings();if(!cfg.enabled)return;
   await seed(cfg);
   // Grant the dedicated citizen independently of the play rotation or rest schedule.
   const missing=(await pool.query('SELECT player_id,race FROM origins_bots WHERE NOT diplomatic_explorer_granted ORDER BY player_id')).rows;
   for(const bot of missing){try{await grantDiplomaticExplorer(bot);}catch(e){console.warn('Bot diplomatic explorer grant',bot.player_id,e.message);}}
   const bots=(await pool.query('SELECT b.*,p.x,p.y FROM origins_bots b JOIN origins_players p ON p.id=b.player_id WHERE b.slot<=$1 ORDER BY b.player_id',[cfg.per_race])).rows;
   for(let i=0;i<Math.min(10,bots.length);i++){const bot=bots[cursor++%bots.length];await play(bot);}
  }catch(e){console.error('Bot tick:',e.message);}finally{await lock.query('SELECT pg_advisory_unlock(511109)').catch(()=>{});lock.release();running=false;}
 }
 app.get('/api/admin/bots',adminAuth,async(req,res)=>{
  const config=await settings();
  const bots=(await pool.query(`SELECT b.player_id,b.race,b.slot,b.profile,b.created_day,b.last_tick,b.last_action,b.last_error,(SELECT max(a.created_at) FROM origins_bot_actions a WHERE a.player_id=b.player_id) AS last_action_at,p.name,p.x,p.y,m.day,m.population,m.wood,m.stone,m.food,m.water,m.knowledge,m.buildings,m.technologies,m.discovered,m.average_health FROM origins_bots b JOIN origins_players p ON p.id=b.player_id LEFT JOIN LATERAL(SELECT * FROM origins_bot_metrics WHERE player_id=b.player_id ORDER BY day DESC LIMIT 1)m ON TRUE ORDER BY b.race,b.slot`)).rows;
  res.json({config,bots:bots.map(b=>{const playtime=botPlaySchedule(b.player_id),eligible=config.enabled&&Number(b.slot)<=config.per_race,age=b.last_tick?Date.now()-Date.parse(b.last_tick):Infinity;
   const state=!eligible||b.population===0?'offline':!playtime.active?'rest':age>Math.max(300000,playtime.cooldown*3)||Boolean(b.last_error)?'blocked':'online';
   // An active window may just have started: allow time for the scheduler to visit the tribe.
   const window=playtime.sessions.find(s=>playtime.localMinute>=s.start&&playtime.localMinute<s.end);
   const grace=window&&playtime.localMinute-window.start<5;
   return {...b,profile:personality(b),playtime,state:state==='blocked'&&grace&&!b.last_error?'online':state};}),day:worldDay(),activity:(await pool.query("SELECT action,count(*)::int AS count FROM origins_bot_actions WHERE day >= $1 GROUP BY action ORDER BY count DESC LIMIT 20",[worldDay()-7])).rows,history:(await pool.query(`SELECT b.race,m.day,count(*)::int AS tribes,count(*) FILTER(WHERE m.population>0)::int AS alive,sum(m.population)::int AS population,sum(m.buildings)::int AS buildings,sum(m.technologies)::int AS technologies,avg(m.food)::float AS food,avg(m.water)::float AS water FROM origins_bot_metrics m JOIN origins_bots b ON b.player_id=m.player_id GROUP BY b.race,m.day ORDER BY m.day DESC,b.race LIMIT 1500`)).rows});
 });
 app.post('/api/admin/bots/settings',adminAuth,async(req,res)=>{const n=req.body?.perRace,enabled=req.body?.enabled;if(!Number.isInteger(n)||n<0||n>10||typeof enabled!=='boolean')return res.status(400).json({error:'Réglages invalides'});await pool.query('UPDATE origins_bot_settings SET per_race=$1,enabled=$2 WHERE id=1',[n,enabled]);res.json({ok:true});});
 return {start(){const timer=setInterval(()=>void tick(),6000);timer.unref();void tick();}};
}
