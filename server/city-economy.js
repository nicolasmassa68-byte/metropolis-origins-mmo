// V61.2 - Colonies: economie locale additive et convois internes.
// Ne modifie jamais le stock historique de la capitale sans action du joueur.
const RESOURCES=new Set(['wood','stone','food','water','knowledge']);
const VALID_JOBS={bûcheron:'wood','tailleur de pierre':'stone','mineur des profondeurs':'stone',cueilleur:'food',chasseur:'food',pêcheur:'food',savant:'knowledge','porteur d’eau':'water'};
const limit=(n,min,max)=>Math.min(max,Math.max(min,n));
const bad=(message,status=409)=>Object.assign(new Error(message),{status});
export async function initializeCities(pool){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_city_economies(
  city_id BIGINT PRIMARY KEY REFERENCES origins_secondary_cities(id) ON DELETE CASCADE,
  wood INTEGER NOT NULL DEFAULT 0 CHECK(wood>=0),stone INTEGER NOT NULL DEFAULT 0 CHECK(stone>=0),
  food INTEGER NOT NULL DEFAULT 0 CHECK(food>=0),water INTEGER NOT NULL DEFAULT 0 CHECK(water>=0),
  knowledge INTEGER NOT NULL DEFAULT 0 CHECK(knowledge>=0),last_day INTEGER NOT NULL DEFAULT 0,
  food_remainder DOUBLE PRECISION NOT NULL DEFAULT 0,water_remainder DOUBLE PRECISION NOT NULL DEFAULT 0,
  upkeep_at TIMESTAMPTZ NOT NULL DEFAULT now()
 )`);
 await pool.query('ALTER TABLE origins_people ADD COLUMN IF NOT EXISTS secondary_city_id BIGINT REFERENCES origins_secondary_cities(id) ON DELETE SET NULL');
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_city_transfers(
  id BIGSERIAL PRIMARY KEY,player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
  city_id BIGINT NOT NULL REFERENCES origins_secondary_cities(id) ON DELETE CASCADE,
  from_colony BOOLEAN NOT NULL DEFAULT false,resource VARCHAR(16) NOT NULL,
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 150),
  courier_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL,
  cart_id BIGINT REFERENCES origins_carts(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),duration_ms INTEGER NOT NULL,
  completed_at TIMESTAMPTZ,
  CHECK(resource IN ('wood','stone','food','water','knowledge'))
 )`);
 await pool.query('CREATE INDEX IF NOT EXISTS origins_city_transfers_active ON origins_city_transfers(player_id,completed_at)');
 await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS origins_city_transfer_active_courier ON origins_city_transfers(courier_id) WHERE completed_at IS NULL AND courier_id IS NOT NULL');
 await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS origins_city_transfer_active_cart ON origins_city_transfers(cart_id) WHERE completed_at IS NULL AND cart_id IS NOT NULL');
}
async function localBuildings(client,city){
 const rows=(await client.query(`SELECT kind,COUNT(*)::int AS n FROM origins_buildings
 WHERE player_id=$1 AND (x-$2)*(x-$2)+(y-$3)*(y-$3)<=64 GROUP BY kind`,
 [city.player_id,city.x,city.y])).rows;
 const counts=Object.fromEntries(rows.map(q=>[q.kind,Number(q.n)]));
 return counts;
}
function capacities(b){
 return {wood:100+80*(b.store||0),stone:100+60*(b.store||0),
 food:100+50*(b.store||0),water:120*(b.reservoir||0),
 knowledge:100+40*(b.store||0)};
}
async function settle(client,playerId,day,capitalCaps=null){
 const city=(await client.query('SELECT * FROM origins_secondary_cities WHERE player_id=$1',[playerId])).rows[0];
 if(!city)return null;
 await client.query('INSERT INTO origins_city_economies(city_id,last_day) VALUES($1,$2) ON CONFLICT(city_id) DO NOTHING',[city.id,day]);
 const stock=(await client.query('SELECT * FROM origins_city_economies WHERE city_id=$1 FOR UPDATE',[city.id])).rows[0];
 const b=await localBuildings(client,city),caps=capacities(b),elapsed=limit(day-Number(stock.last_day),0,14);
 const people=(await client.query(`SELECT id,job,age,health,hunger,thirst,training_until_day FROM origins_people
 WHERE player_id=$1 AND secondary_city_id=$2`,[playerId,city.id])).rows;
 const busy=(await client.query(`SELECT person_id AS id FROM origins_work_orders WHERE player_id=$1 AND completed_at IS NULL
 UNION SELECT worker_id FROM origins_construction_sites WHERE player_id=$1 AND completed_at IS NULL
 UNION SELECT person_id FROM origins_expeditions WHERE player_id=$1 AND completed_at IS NULL
 UNION SELECT person_id FROM origins_scout_missions WHERE player_id=$1 AND completed_at IS NULL
 UNION SELECT courier_id FROM origins_caravans WHERE sender_id=$1 AND status<>'completed'
 UNION SELECT courier_id FROM origins_city_transfers WHERE player_id=$1 AND completed_at IS NULL`,[playerId])).rows;
 const occupied=new Set(busy.map(q=>String(q.id)));
 const gain={wood:0,stone:0,food:0,water:0,knowledge:0};
 for(const p of people){
  const resource=VALID_JOBS[p.job];
  if(!resource||Number(p.age)<16||Number(p.health)<=20||Number(p.hunger)<=15||Number(p.thirst)<=15||
   p.training_until_day&&Number(p.training_until_day)>day||occupied.has(String(p.id)))continue;
  if(resource==='water'&&!b.reservoir||p.job==='pêcheur'&&!b.port)continue;
  let amount=p.job==='porteur d’eau'?12:p.job==='pêcheur'?3:p.job==='chasseur'?2:1;
  if(resource==='wood')amount+=Math.min(5,b.sawmill||0);
  if(resource==='stone')amount+=Math.min(3,b.quarry||0);
  if(resource==='knowledge')amount+=Math.min(3,b.work||0);
  if(resource==='food')amount+=Math.min(5,b.gather||0);
  gain[resource]+=elapsed*amount;
 }
 gain.wood+=elapsed*2*Math.min(5,b.sawmill||0);
 gain.food+=elapsed*Math.min(5,b.gather||0);
 const hours=limit((Date.now()-new Date(stock.upkeep_at).getTime())/3600000,0,7);
 const foodDue=Number(stock.food_remainder)+hours*people.length;
 const waterDue=Number(stock.water_remainder)+hours*people.length*.7;
 const next={};
 for(const k of RESOURCES)next[k]=limit(Number(stock[k])+gain[k]-(k==='food'?Math.floor(foodDue):k==='water'?Math.floor(waterDue):0),0,caps[k]);
 await client.query(`UPDATE origins_city_economies SET wood=$2,stone=$3,food=$4,water=$5,knowledge=$6,
 last_day=$7,food_remainder=$8,water_remainder=$9,upkeep_at=now() WHERE city_id=$1`,
 [city.id,next.wood,next.stone,next.food,next.water,next.knowledge,day,
 foodDue-Math.floor(foodDue),waterDue-Math.floor(waterDue)]);
 const arrivals=(await client.query(`SELECT * FROM origins_city_transfers WHERE player_id=$1 AND completed_at IS NULL
 AND started_at+(duration_ms*interval '1 millisecond')<=now() ORDER BY id FOR UPDATE`,[playerId])).rows;
 for(const t of arrivals){
  const source=t.from_colony?'origins_players':'origins_city_economies';
  const key=t.from_colony?'id':'city_id',recipient=t.from_colony?playerId:city.id;
  // Livrer seulement ce qui tient dans les réserves d'arrivée ; le reste attend
  // avec le convoi au lieu de dépasser les capacités ou d'être perdu.
  const current=Number((await client.query('SELECT '+t.resource+' AS n FROM '+source+' WHERE '+key+'=$1',[recipient])).rows[0]?.n||0);
  const room=t.from_colony?(capitalCaps?Number(capitalCaps[t.resource]??Infinity):Infinity):Number(caps[t.resource]);
  const quantity=Math.min(Number(t.amount),Math.max(0,Math.floor(room-current)));
  if(quantity)await client.query('UPDATE '+source+' SET '+t.resource+'='+t.resource+'+$2 WHERE '+key+'=$1',[recipient,quantity]);
  if(quantity<Number(t.amount)){await client.query('UPDATE origins_city_transfers SET amount=amount-$2 WHERE id=$1',[t.id,quantity]);continue;}
  await client.query('UPDATE origins_city_transfers SET completed_at=now() WHERE id=$1',[t.id]);
 }
 return {city,buildings:b,capacity:caps,population:people.length};
}
export async function syncColony(client,playerId,worldDay,capitalCaps=null){return settle(client,playerId,worldDay(),capitalCaps)}
export function installCityEconomyRoutes(app,{pool,auth,throttle,worldDay,syncVillage}){
 app.get('/api/cities/economy',auth,async(req,res)=>{
  try{
   await syncVillage(req.player.id);
   const id=req.player.id;
   const capital=(await pool.query('SELECT wood,stone,food,water,knowledge FROM origins_players WHERE id=$1',[id])).rows[0];
   const city=(await pool.query('SELECT * FROM origins_secondary_cities WHERE player_id=$1',[id])).rows[0];
   if(!city)return res.json({capital,colony:null,citizens:[],transfers:[]});
   const stock=(await pool.query('SELECT wood,stone,food,water,knowledge FROM origins_city_economies WHERE city_id=$1',[city.id])).rows[0];
   const people=(await pool.query('SELECT id,name,age,job,secondary_city_id FROM origins_people WHERE player_id=$1 ORDER BY id',[id])).rows;
   const transfers=(await pool.query(`SELECT t.id,t.resource,t.amount,t.from_colony,t.started_at,t.duration_ms,
    t.completed_at,p.name AS courier_name FROM origins_city_transfers t
    LEFT JOIN origins_people p ON p.id=t.courier_id
    WHERE t.player_id=$1 ORDER BY t.id DESC LIMIT 25`,[id])).rows;
   const buildings=await localBuildings(pool,city);
   res.json({capital,colony:{...city,stock,buildings,capacity:capacities(buildings)},citizens:people,transfers});
  }catch(e){res.status(500).json({error:'Economie des villes indisponible'})}
 });
 app.post('/api/cities/assign',auth,throttle('city-assign',30,60000),async(req,res)=>{
  const personId=Number(req.body?.personId),colony=Boolean(req.body?.toColony);
  if(!Number.isSafeInteger(personId)||personId<1)return res.status(400).json({error:'Habitant invalide'});
  await syncVillage(req.player.id);
  const c=await pool.connect();
  try{
   await c.query('BEGIN');
   const city=(await c.query('SELECT id FROM origins_secondary_cities WHERE player_id=$1',[req.player.id])).rows[0];
   if(!city)throw bad('Fonde une colonie avant de déplacer des habitants');
   const person=(await c.query('SELECT id FROM origins_people WHERE id=$1 AND player_id=$2 FOR UPDATE',[personId,req.player.id])).rows[0];
   if(!person)throw bad('Habitant introuvable',404);
   const busy=(await c.query(`SELECT 1 FROM origins_construction_sites WHERE worker_id=$1 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_expeditions WHERE person_id=$1 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_scout_missions WHERE person_id=$1 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_work_orders WHERE person_id=$1 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_caravans WHERE courier_id=$1 AND status<>'completed'
    UNION ALL SELECT 1 FROM origins_city_transfers WHERE courier_id=$1 AND completed_at IS NULL`,[personId])).rowCount;
   if(busy)throw bad('Habitant déjà occupé : attends la fin de sa mission');
   await c.query('UPDATE origins_people SET secondary_city_id=$2,home_building_id=NULL,housing_auto_opt_out=TRUE WHERE id=$1',[personId,colony?city.id:null]);
   await c.query('COMMIT');res.json({ok:true});
  }catch(e){await c.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Affectation impossible'})}
  finally{c.release()}
 });
 app.post('/api/cities/transfer',auth,throttle('city-transfer',15,60000),async(req,res)=>{
  const resource=req.body?.resource,amount=Number(req.body?.amount),courierId=Number(req.body?.courierId);
  const cartId=Number(req.body?.cartId),fromColony=Boolean(req.body?.fromColony),withCart=Number.isSafeInteger(cartId)&&cartId>0;
  if(!RESOURCES.has(resource)||!Number.isSafeInteger(amount)||amount<1||amount>(withCart?150:30)||
   !Number.isSafeInteger(courierId)||courierId<1)return res.status(400).json({error:'Quantité ou transporteur invalide (30 à pied, 150 avec chariot)'});
  await syncVillage(req.player.id);
  const c=await pool.connect();
  try{
   await c.query('BEGIN');
   const player=(await c.query('SELECT id,x,y FROM origins_players WHERE id=$1 FOR UPDATE',[req.player.id])).rows[0];
   const city=(await c.query('SELECT * FROM origins_secondary_cities WHERE player_id=$1',[player.id])).rows[0];
   if(!city)throw bad('Seconde ville absente',404);
   if(withCart){
    if(!(await c.query('SELECT 1 FROM origins_carts WHERE id=$1 AND player_id=$2',[cartId,player.id])).rowCount)throw bad('Chariot introuvable',404);
    if((await c.query('SELECT 1 FROM origins_city_transfers WHERE cart_id=$1 AND completed_at IS NULL',[cartId])).rowCount||
       (await c.query("SELECT 1 FROM origins_caravans WHERE cart_id=$1 AND status<>'completed'",[cartId])).rowCount)
     throw bad('Chariot déjà utilisé');
   }
   const worker=(await c.query('SELECT age,health,training_until_day FROM origins_people WHERE id=$1 AND player_id=$2 FOR UPDATE',[courierId,player.id])).rows[0];
   if(!worker||worker.age<16||worker.health<=20||worker.training_until_day)throw bad('Transporteur adulte et disponible requis');
   if((await c.query(`SELECT 1 FROM origins_city_transfers WHERE courier_id=$1 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_caravans WHERE courier_id=$1 AND status<>'completed'
    UNION ALL SELECT 1 FROM origins_work_orders WHERE person_id=$1 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_expeditions WHERE person_id=$1 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_construction_sites WHERE worker_id=$1 AND completed_at IS NULL
    UNION ALL SELECT 1 FROM origins_scout_missions WHERE person_id=$1 AND completed_at IS NULL`,[courierId])).rowCount)
    throw bad('Transporteur déjà en mission');
   const table=fromColony?'origins_city_economies':'origins_players',key=fromColony?'city_id':'id',source=fromColony?city.id:player.id;
   const stock=(await c.query('SELECT '+resource+' FROM '+table+' WHERE '+key+'=$1 FOR UPDATE',[source])).rows[0];
   if(Number(stock[resource])<amount)throw bad('Ressources insuffisantes au départ');
   await c.query('UPDATE '+table+' SET '+resource+'='+resource+'-$2 WHERE '+key+'=$1',[source,amount]);
   const distance=Math.hypot(Number(city.x)-Number(player.x),Number(city.y)-Number(player.y));
   const ms=limit(Math.round(distance*12000*(withCart?.65:1)),60000,7200000);
   const trip=(await c.query(`INSERT INTO origins_city_transfers(player_id,city_id,from_colony,resource,amount,courier_id,cart_id,duration_ms)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,started_at,duration_ms`,
    [player.id,city.id,fromColony,resource,amount,courierId,withCart?cartId:null,ms])).rows[0];
   await c.query('COMMIT');res.status(202).json({trip});
  }catch(e){await c.query('ROLLBACK');res.status(e.status||500).json({error:e.status?e.message:'Convoi impossible'})}
  finally{c.release()}
 });
}
