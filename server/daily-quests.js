// Daily quests use real Paris calendar days and authoritative completed actions.
export function dailyQuestDate(now=new Date()){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
const catalog=[
 {id:'work',icon:'🛠️',title:'Une tribu active',description:'Terminer 2 missions de récolte ou de savoir.',target:2,reward:{wood:12,food:8},metric:'work'},
 {id:'harvest',icon:'📦',title:'Faire des provisions',description:'Rapporter 10 unités de ressources en mission.',target:10,reward:{stone:10,food:8},metric:'harvest'},
 {id:'explore',icon:'🧭',title:'Vers l’inconnu',description:'Terminer une expédition.',target:1,reward:{knowledge:8,food:10},metric:'explore'},
 {id:'build',icon:'🏗️',title:'Bâtir demain',description:'Terminer une construction ou amélioration.',target:1,reward:{wood:15,stone:8},metric:'build'},
 {id:'research',icon:'📚',title:'La soif de savoir',description:'Terminer une recherche.',target:1,reward:{knowledge:10,wood:8},metric:'research'}
];
const period="completed_at >= ($2::date::timestamp AT TIME ZONE 'Europe/Paris') AND completed_at < (($2::date+1)::timestamp AT TIME ZONE 'Europe/Paris')";
export async function installDailyQuests({app,pool,auth,throttle,syncVillage,playerStorageCaps}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_daily_quests(
 player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
 quest_day DATE NOT NULL, quest_id TEXT NOT NULL, claimed_at TIMESTAMPTZ,
 PRIMARY KEY(player_id,quest_day,quest_id))`);
 async function state(client,id,day){
  let assignments=(await client.query('SELECT quest_id,claimed_at FROM origins_daily_quests WHERE player_id=$1 AND quest_day=$2 ORDER BY quest_id',[id,day])).rows;
  if(!assignments.length){
   const data=(await client.query(`SELECT
    EXISTS(SELECT 1 FROM origins_people WHERE player_id=$1 AND health>0 AND age>=16 AND job='explorateur') AS explorer,
    EXISTS(SELECT 1 FROM origins_people WHERE player_id=$1 AND health>0 AND age>=16 AND job='savant') AS scholar,
    EXISTS(SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='chief') AS chief`,[id])).rows[0];
   const options=['build',...(data.explorer?['explore']:[]),...(data.scholar&&data.chief?['research']:[])];
   let hash=0;for(const c of String(id)+day)hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;
   for(const q of ['work','harvest',options[hash%options.length]])await client.query('INSERT INTO origins_daily_quests(player_id,quest_day,quest_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,day,q]);
   assignments=(await client.query('SELECT quest_id,claimed_at FROM origins_daily_quests WHERE player_id=$1 AND quest_day=$2 ORDER BY quest_id',[id,day])).rows;
  }
  const metrics=(await client.query(`SELECT
   (SELECT COUNT(*) FROM origins_work_orders WHERE player_id=$1 AND ${period}) AS work,
   (SELECT COALESCE(SUM(GREATEST(0,gained)),0) FROM origins_work_orders WHERE player_id=$1 AND ${period}) AS harvest,
   (SELECT COUNT(*) FROM origins_expeditions WHERE player_id=$1 AND ${period}) AS explore,
   (SELECT COUNT(*) FROM origins_construction_sites WHERE player_id=$1 AND ${period}) AS build,
   (SELECT COUNT(*) FROM origins_workshop_research WHERE player_id=$1 AND ${period}) AS research`,[id,day])).rows[0];
  const quests=assignments.map(a=>{const q=catalog.find(c=>c.id===a.quest_id);if(!q)return null;const progress=Math.min(q.target,Number(metrics[q.metric]||0));return {...q,progress,claimed:!!a.claimed_at,ready:progress>=q.target&&!a.claimed_at}}).filter(Boolean);
  return {day,quests};
 }
 async function transaction(id,fn){
  const c=await pool.connect();try{await c.query('BEGIN');const owner=(await c.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!owner)throw Object.assign(Error('Village introuvable'),{status:404});const result=await fn(c,owner);await c.query('COMMIT');return result}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 }
 app.get('/api/daily-quests',auth,throttle('daily-quests',60,60000),async(req,res)=>{
  res.json(await transaction(req.player.id,c=>state(c,req.player.id,dailyQuestDate())));
 });
 app.post('/api/daily-quests/claim',auth,throttle('daily-claim',20,60000),async(req,res)=>{
  const id=req.player.id;await syncVillage(id);
  try{const result=await transaction(id,async(c,owner)=>{
   const day=dailyQuestDate();if(req.body?.day!==day)throw Object.assign(Error('Les quêtes ont été renouvelées.'),{status:409});
   const snapshot=await state(c,id,day);const q=snapshot.quests.find(x=>x.id===req.body?.id);
   if(!q?.ready)throw Object.assign(Error('Quête non terminée ou récompense déjà récupérée.'),{status:409});
   const caps=await playerStorageCaps(c,id);
   // Do not consume a reward when there is insufficient space.
   for(const [key,n] of Object.entries(q.reward))if(Number(caps[key]||0)-Number(owner[key]||0)<n)throw Object.assign(Error('Libère de la place dans tes réserves avant de récupérer la récompense.'),{status:409});
   for(const [key,n] of Object.entries(q.reward))await c.query('UPDATE origins_players SET '+key+'='+key+'+$2 WHERE id=$1',[id,n]);
   await c.query('UPDATE origins_daily_quests SET claimed_at=now() WHERE player_id=$1 AND quest_day=$2 AND quest_id=$3',[id,day,q.id]);
   return {...await state(c,id,day),granted:q.reward};
  });res.json(result)}catch(e){if(e.status)return res.status(e.status).json({error:e.message});throw e}
 });
}
