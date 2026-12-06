import {botPlaySchedule} from './bot-playtime.js';
// Analytics tables intentionally live outside the origins_ reset namespace.
// No credentials, account emails, session tokens or coordinates are copied.
export async function initAnalytics(db){
 await db.query(`CREATE TABLE IF NOT EXISTS metropolis_bot_samples(
 world_started_at timestamptz NOT NULL,bucket timestamptz NOT NULL,player_id bigint NOT NULL,day integer NOT NULL,
 race text NOT NULL,name text NOT NULL,profile text NOT NULL,scheduled_online boolean NOT NULL,last_tick timestamptz,
 population integer,wood integer,stone integer,food integer,water integer,knowledge integer,buildings integer,technologies integer,discovered integer,average_health real,victories integer,global_score numeric,
 PRIMARY KEY(world_started_at,bucket,player_id));
 CREATE TABLE IF NOT EXISTS metropolis_analytics_archives(world_started_at timestamptz PRIMARY KEY,archived_at timestamptz NOT NULL DEFAULT now(),reset_id text NOT NULL);
 CREATE TABLE IF NOT EXISTS metropolis_analytics_events(world_started_at timestamptz NOT NULL,source text NOT NULL,source_id bigint NOT NULL,player_id bigint,day integer,recorded_at timestamptz,payload jsonb NOT NULL,PRIMARY KEY(world_started_at,source,source_id));`);
}
async function has(db,table){return (await db.query('SELECT to_regclass($1) IS NOT NULL AS ok',['public.'+table])).rows[0].ok;}
async function copyEvents(db,epoch){
 const sources=[
 ['origins_bot_actions','action','id','player_id','day','created_at',"jsonb_build_object('action',action)"],
 ['origins_village_events','village','id','player_id','created_day','NULL::timestamptz',"jsonb_build_object('kind',kind,'message',message)"],
 ['origins_market_offers','market','id','seller_id','NULL::integer','closed_at',"jsonb_build_object('buyer_id',buyer_id,'offered_kind',offered_kind,'requested_kind',requested_kind,'offered_amount',offered_amount,'requested_amount',requested_amount,'status',status)"],
 ['origins_combat_victories','combat','id','winner_id','NULL::integer','won_at',"jsonb_build_object('opponent_kind',opponent_kind,'opponent_id',opponent_id)"]
 ];
 for(const [table,source,id,player,day,at,payload] of sources){
  if(!await has(db,table))continue;
  const filter=source==='market'?"WHERE status IN ('sold','cancelled')":'';
  await db.query(`INSERT INTO metropolis_analytics_events(world_started_at,source,source_id,player_id,day,recorded_at,payload) SELECT $1,$2,${id},${player},${day},${at},${payload} FROM ${table} ${filter} ON CONFLICT DO NOTHING`,[epoch,source]);
 }
}
export async function collectAnalytics(db,day,force=false){
 const epoch=(await db.query('SELECT started_at FROM metropolis_world_meta WHERE id=1')).rows[0]?.started_at;
 if(!epoch||!await has(db,'origins_bots'))return;
 const bucket=new Date(Math.floor(Date.now()/300000)*300000);
 if(!force&&(await db.query('SELECT 1 FROM metropolis_bot_samples WHERE world_started_at=$1 AND bucket=$2 LIMIT 1',[epoch,bucket])).rowCount)return;
 const combat=await has(db,'origins_combat_victories');
 const rows=(await db.query(`WITH pop AS (SELECT player_id,count(*) FILTER(WHERE health>0)::int n,avg(health) FILTER(WHERE health>0)::real hp FROM origins_people GROUP BY player_id),
 build AS (SELECT player_id,count(*)::int n FROM origins_buildings GROUP BY player_id),
 tech AS (SELECT player_id,count(DISTINCT tech_id)::int n FROM origins_workshop_research WHERE completed_at IS NOT NULL GROUP BY player_id),
 disc AS (SELECT player_id,count(*)::int n FROM origins_discoveries GROUP BY player_id),
 combat AS (${combat?'SELECT winner_id AS player_id,count(*)::int n FROM origins_combat_victories GROUP BY winner_id':'SELECT NULL::bigint player_id,0::int n WHERE false'}),
 scores AS (SELECT p.id,p.name,p.race,p.wood,p.stone,p.food,p.water,p.knowledge,COALESCE(pop.n,0) population,COALESCE(pop.hp,0) average_health,COALESCE(build.n,0) buildings,COALESCE(tech.n,0) technologies,COALESCE(disc.n,0) discovered,COALESCE(combat.n,0) victories FROM origins_players p LEFT JOIN pop ON pop.player_id=p.id LEFT JOIN build ON build.player_id=p.id LEFT JOIN tech ON tech.player_id=p.id LEFT JOIN disc ON disc.player_id=p.id LEFT JOIN combat ON combat.player_id=p.id),
 scored AS (SELECT *,ROUND(COALESCE(250.0*population/NULLIF(MAX(population) OVER(),0),0)+COALESCE(250.0*technologies/NULLIF(MAX(technologies) OVER(),0),0)+COALESCE(250.0*discovered/NULLIF(MAX(discovered) OVER(),0),0)+COALESCE(250.0*victories/NULLIF(MAX(victories) OVER(),0),0),2) global_score FROM scores)
 SELECT s.*,b.profile,b.last_tick FROM scored s JOIN origins_bots b ON b.player_id=s.id`)).rows;
 const data=rows.map(r=>({...r,scheduled_online:botPlaySchedule(r.id).active}));
 await db.query(`INSERT INTO metropolis_bot_samples(world_started_at,bucket,player_id,day,race,name,profile,scheduled_online,last_tick,population,wood,stone,food,water,knowledge,buildings,technologies,discovered,average_health,victories,global_score)
 SELECT $1,$2,id,$3,race,name,profile,scheduled_online,last_tick,population,wood,stone,food,water,knowledge,buildings,technologies,discovered,average_health,victories,global_score FROM jsonb_to_recordset($4::jsonb) AS r(id bigint,race text,name text,profile text,scheduled_online boolean,last_tick timestamptz,population int,wood int,stone int,food int,water int,knowledge int,buildings int,technologies int,discovered int,average_health real,victories int,global_score numeric)
 ON CONFLICT(world_started_at,bucket,player_id) DO NOTHING`,[epoch,bucket,day,JSON.stringify(data)]);
 await copyEvents(db,epoch);
}
export async function archiveAnalytics(db,resetId){
 await initAnalytics(db);
 const epoch=(await db.query('SELECT started_at FROM metropolis_world_meta WHERE id=1')).rows[0]?.started_at;
 if(!epoch)return;
 await collectAnalytics(db,Math.max(1,Math.floor((Date.now()-Date.parse(epoch))/1800000)+1),true);
 await copyEvents(db,epoch);
 await db.query('INSERT INTO metropolis_analytics_archives(world_started_at,reset_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[epoch,resetId]);
}
export async function installAnalytics({app,pool,adminAuth,worldDay}){
 await initAnalytics(pool);
 let busy=false;
 async function tick(){if(busy)return;busy=true;const c=await pool.connect().catch(()=>null);if(!c){busy=false;return;}try{await c.query('BEGIN');const ok=(await c.query('SELECT pg_try_advisory_xact_lock(511126) ok')).rows[0].ok;if(ok)await collectAnalytics(c,worldDay());await c.query('COMMIT');}catch(e){await c.query('ROLLBACK').catch(()=>{});console.error('Analytics:',e.message);}finally{c.release();busy=false;}}
 app.get('/api/admin/analytics',adminAuth,async(req,res)=>{try{
 const epoch=(await pool.query('SELECT started_at FROM metropolis_world_meta WHERE id=1')).rows[0].started_at;
 const latest=(await pool.query('SELECT max(bucket) AS bucket FROM metropolis_bot_samples WHERE world_started_at=$1',[epoch])).rows[0].bucket;
 const races=(await pool.query(`SELECT race,count(*)::int bots,count(*) FILTER(WHERE population>0)::int alive,sum(population)::int population,round(avg(average_health)::numeric,1) health,round(avg(global_score),1) score,sum(technologies)::int technologies,sum(discovered)::bigint discovered,sum(victories)::int victories FROM metropolis_bot_samples WHERE world_started_at=$1 AND bucket=$2 GROUP BY race ORDER BY score DESC`,[epoch,latest])).rows;
 const history=(await pool.query(`SELECT bucket,race,sum(population)::int population,round(avg(global_score),1) score FROM metropolis_bot_samples WHERE world_started_at=$1 AND bucket>=now()-interval '48 hours' GROUP BY bucket,race ORDER BY bucket,race`,[epoch])).rows;
 const archives=(await pool.query('SELECT * FROM metropolis_analytics_archives ORDER BY archived_at DESC')).rows;
 res.json({epoch,latest,races,history,archives});}catch(e){res.status(500).json({error:'Statistiques indisponibles'});}});
 app.get('/api/admin/analytics/export',adminAuth,async(req,res)=>{try{
 const current=(await pool.query('SELECT started_at FROM metropolis_world_meta WHERE id=1')).rows[0].started_at;
 const epoch=req.query.epoch?new Date(String(req.query.epoch)):current;
 if(!Number.isFinite(Date.parse(epoch)))return res.status(400).json({error:'Monde invalide'});
 const kind=req.query.kind==='events'?'events':'samples',table=kind==='events'?'metropolis_analytics_events':'metropolis_bot_samples';
 const limit=50000,offset=Math.max(0,Number(req.query.offset)||0);
 if(!Number.isSafeInteger(offset))return res.status(400).json({error:'Pagination invalide'});
 const order=kind==='events'?'source,source_id':'bucket,player_id';
 const rows=(await pool.query('SELECT * FROM '+table+' WHERE world_started_at=$1 ORDER BY '+order+' LIMIT $2 OFFSET $3',[epoch,limit+1,offset])).rows;
 res.json({kind,epoch,rows:rows.slice(0,limit),nextOffset:rows.length>limit?offset+limit:null});
 }catch(e){res.status(500).json({error:'Export indisponible'});}});
 return {start(){const t=setInterval(()=>void tick(),60000);t.unref();void tick();}};
}
