// Live autonomous tribes; all gameplay actions use authenticated public routes.
export async function installBotEngine({app,pool,adminAuth,worldDay,syncVillage,createStartingTribe,races,names,arrivalNames,terrain,raceTerrainAllowed,waterSourceInfo,costs,port,secret}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_bots(player_id BIGINT PRIMARY KEY REFERENCES origins_players(id) ON DELETE CASCADE,race TEXT NOT NULL,slot INTEGER NOT NULL,profile TEXT NOT NULL,token TEXT NOT NULL,created_day INTEGER NOT NULL,last_tick TIMESTAMPTZ,last_action TEXT,last_error TEXT,UNIQUE(race,slot))`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_bot_metrics(player_id BIGINT REFERENCES origins_bots(player_id) ON DELETE CASCADE,day INTEGER,population INTEGER,wood INTEGER,stone INTEGER,food INTEGER,water INTEGER,knowledge INTEGER,buildings INTEGER,technologies INTEGER,discovered INTEGER,average_health REAL,PRIMARY KEY(player_id,day))`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_bot_settings(id INTEGER PRIMARY KEY CHECK(id=1),enabled BOOLEAN NOT NULL DEFAULT TRUE,per_race INTEGER NOT NULL DEFAULT 2 CHECK(per_race BETWEEN 0 AND 10))`);
 await pool.query('INSERT INTO origins_bot_settings(id) VALUES(1) ON CONFLICT DO NOTHING');
 let running=false,cursor=0;
 const settings=async()=> (await pool.query('SELECT enabled,per_race FROM origins_bot_settings WHERE id=1')).rows[0];
 const prefixes={human:['Val','Bourg'],dwarf:['Kar','Khaz'],elf:['Ael','Syl'],dragon:['Drak','Vyr'],orc:['Grom','Thrak'],fairy:['Lueur','Rosée'],troll:['Mog','Grum'],tree:['Sylve','Racine'],toad:['Croa','Rana'],mermaid:['Néré','Coral'],centaur:['Hipp','Chir'],naga:['Nash','Seth'],penguin:['Siku','Nanu'],golem:['Run','Granit'],ant:['Form','Myr']};
 async function seed(cfg){
  const existing=(await pool.query('SELECT race,slot FROM origins_bots')).rows;const keys=new Set(existing.map(r=>r.race+':'+r.slot));
  // One new tribe per pass keeps startup and database load bounded.
  for(const race of Object.keys(races))for(let slot=1;slot<=cfg.per_race;slot++){
   if(keys.has(race+':'+slot))continue;
   const p=prefixes[race]||['Origine','Horizon'],poolNames=names[race]||names.human||arrivalNames;
   const name=('IA '+p[(slot-1)%2]+(slot>2?' '+slot:'')+' '+(slot%2?'Aube':'Brume')).slice(0,24);
   try{await createStartingTribe({name,race,femaleName:poolNames.F[(slot-1)%poolNames.F.length],maleName:poolNames.M[(slot-1)%poolNames.M.length],bot:{slot,profile:slot%2?'survivaliste':'explorateur'}});}catch(e){console.warn('Bot création',race,slot,e.message);}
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
  let last='aucune action',error=null;
  try{
   const v=await syncVillage(bot.player_id);await snapshot(bot,v);
   const p=v.people||[],r=v.resources||{},b=v.buildings||{};
   if(!p.length){last='tribu éteinte';return;}
   const busy=new Set([...(v.workOrders||[]).map(x=>x.person_id),...(v.constructionSites||[]).map(x=>x.worker_id),...(v.expeditions||[]).map(x=>x.person_id),v.workshop?.active?.scholar_id,v.scouting?.person_id].filter(Boolean).map(String));
   const free=p.filter(x=>Number(x.age)>=16&&Number(x.health)>20&&!x.training_until_day&&!busy.has(String(x.id)));
   const available=(job)=>free.find(x=>x.job===job)||free[0];
   const attempt=async(label,path,body)=>{try{await action(bot,path,body);last=label;return true;}catch(e){error=e.message;return false;}};
   const harvest=async(kind,worker)=>worker&&attempt('récolte '+kind,'/api/harvest',{workerId:Number(worker.id),nearest:true,kind});
   if(v.strangers?.length&&p.length<30&&await attempt('accueil habitant','/api/stranger/decide',{id:Number(v.strangers[0].id),decision:'accueillir'}))return;
   if(!free.length)return;
   if(Number(r.food)<Math.max(14,p.length*3)&&await harvest('food',available('cueilleur')))return;
   if(Number(r.water)<Math.max(18,p.length*3)&&await harvest('water',available('porteur d’eau')))return;
   const cells=(await pool.query('SELECT x,y FROM origins_discoveries WHERE player_id=$1 ORDER BY (x-$2)*(x-$2)+(y-$3)*(y-$3) LIMIT 160',[bot.player_id,bot.x,bot.y])).rows;
   const built=(v.buildingLevels||[]).concat(v.constructionSites||[]);
   const build=async(kind)=>{
    if(!costs[kind]||(v.constructionSites||[]).length||Object.keys(costs[kind]).some(k=>Number(r[k]||0)<Number(costs[kind][k]||0)))return false;
    const valid=cells.filter(c=>raceTerrainAllowed(bot.race,Number(c.x),Number(c.y))&&!built.some(d=>Math.hypot(Number(d.x)-Number(c.x),Number(d.y)-Number(c.y))<3));
    for(const c of valid.slice(0,5))if(await attempt('construction '+kind,'/api/build',{kind,x:Number(c.x),y:Number(c.y),rotation:0}))return true;
    return false;
   };
   if((Number(b.hut)||0)*3<p.length&&await build('hut'))return;
   if(!b.work&&await build('work'))return;
   if(Number(r.wood)<18&&await harvest('wood',available('bûcheron')))return;
   if(Number(r.stone)<15&&await harvest('stone',available('tailleur de pierre')))return;
   if(b.work&&!v.workshop?.active){
    const done=new Set(v.workshop?.researched||[]);
    const tech=(v.workshop?.catalog||[]).find(t=>!done.has(t.id)&&(t.requires||[]).every(k=>done.has(k))&&Object.entries(t.cost||{}).every(([k,n])=>Number(r[k]||0)>=Number(n)));
    if(tech&&await attempt('recherche '+tech.id,'/api/workshop/research',{techId:tech.id}))return;
   }
   if(p.length>=3&&!p.some(x=>x.job==='porteur d’eau'||x.training_job==='porteur d’eau')){
    const worker=free.find(x=>!['explorateur','savant','érudit des flammes','sculpteur runique'].includes(x.job));
    if(worker&&await attempt('formation ressource vitale','/api/job',{id:Number(worker.id),job:'porteur d’eau'}))return;
   }
   if(!b.store&&Number(r.wood)>35&&await build('store'))return;
   if(!(v.expeditions||[]).length){
    const guide=available('explorateur'),known=new Set(cells.map(c=>c.x+','+c.y));
    for(let i=0;i<8;i++){
     const angle=(worldDay()+Number(bot.player_id)+i)*2.399963,dist=6+Math.min(18,Math.floor(worldDay()-bot.created_day)/3);
     const x=Math.round(Number(bot.x)+Math.cos(angle)*dist),y=Math.round(Number(bot.y)+Math.sin(angle)*dist);
     if(x<0||y<0||x>=2048||y>=2048||known.has(x+','+y)||!raceTerrainAllowed(bot.race,x,y))continue;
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
   const bots=(await pool.query('SELECT b.*,p.x,p.y FROM origins_bots b JOIN origins_players p ON p.id=b.player_id WHERE b.slot<=$1 ORDER BY b.player_id',[cfg.per_race])).rows;
   for(let i=0;i<Math.min(3,bots.length);i++){const bot=bots[cursor++%bots.length];await play(bot);}
  }catch(e){console.error('Bot tick:',e.message);}finally{await lock.query('SELECT pg_advisory_unlock(511109)').catch(()=>{});lock.release();running=false;}
 }
 app.get('/api/admin/bots',adminAuth,async(req,res)=>{
  const config=await settings();
  const bots=(await pool.query(`SELECT b.player_id,b.race,b.slot,b.profile,b.created_day,b.last_tick,b.last_action,b.last_error,p.name,p.x,p.y,m.day,m.population,m.wood,m.stone,m.food,m.water,m.knowledge,m.buildings,m.technologies,m.discovered,m.average_health FROM origins_bots b JOIN origins_players p ON p.id=b.player_id LEFT JOIN LATERAL(SELECT * FROM origins_bot_metrics WHERE player_id=b.player_id ORDER BY day DESC LIMIT 1)m ON TRUE ORDER BY b.race,b.slot`)).rows;
  res.json({config,bots,day:worldDay(),history:(await pool.query(`SELECT b.race,m.day,count(*)::int AS tribes,count(*) FILTER(WHERE m.population>0)::int AS alive,sum(m.population)::int AS population,sum(m.buildings)::int AS buildings,sum(m.technologies)::int AS technologies,avg(m.food)::float AS food,avg(m.water)::float AS water FROM origins_bot_metrics m JOIN origins_bots b ON b.player_id=m.player_id GROUP BY b.race,m.day ORDER BY m.day DESC,b.race LIMIT 1500`)).rows});
 });
 app.post('/api/admin/bots/settings',adminAuth,async(req,res)=>{const n=req.body?.perRace,enabled=req.body?.enabled;if(!Number.isInteger(n)||n<0||n>10||typeof enabled!=='boolean')return res.status(400).json({error:'Réglages invalides'});await pool.query('UPDATE origins_bot_settings SET per_race=$1,enabled=$2 WHERE id=1',[n,enabled]);res.json({ok:true});});
 return {start(){const timer=setInterval(()=>void tick(),20000);timer.unref();void tick();}};
}
