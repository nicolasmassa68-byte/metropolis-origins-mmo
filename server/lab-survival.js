// Simulation-only telemetry. No gameplay changes, bot control, or reset commands.
export const survivalSchema = `
CREATE TABLE IF NOT EXISTS metropolis_lab_survival_samples (
  run_started_at timestamptz NOT NULL,
  slot smallint NOT NULL CHECK (slot BETWEEN 0 AND 287),
  captured_at timestamptz NOT NULL,
  bot_id bigint NOT NULL,
  race text NOT NULL,
  population int NOT NULL,
  food int NOT NULL,
  water int NOT NULL,
  PRIMARY KEY (run_started_at, slot, bot_id)
);
CREATE TABLE IF NOT EXISTS metropolis_lab_stockouts (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_started_at timestamptz NOT NULL,
  occurred_at timestamptz NOT NULL,
  bot_id bigint NOT NULL,
  race text NOT NULL,
  resource text NOT NULL CHECK (resource IN ('food','water')),
  previous_stock int NOT NULL,
  population int NOT NULL,
  last_action text,
  last_action_at timestamptz
);
CREATE INDEX IF NOT EXISTS metropolis_lab_stockouts_run_idx
  ON metropolis_lab_stockouts (run_started_at, occurred_at, event_id);

CREATE OR REPLACE FUNCTION metropolis_lab_log_stockout() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  observed_at timestamptz := clock_timestamp();
  run_start timestamptz;
  bot_race text;
  living int;
  action_name text;
  action_time timestamptz;
BEGIN
  SELECT started_at INTO run_start FROM metropolis_world_meta WHERE id=1;
  IF run_start IS NULL OR observed_at < run_start
     OR observed_at >= run_start + interval '24 hours' THEN RETURN NEW; END IF;
  SELECT race INTO bot_race FROM origins_bots WHERE player_id=NEW.id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT count(*)::int INTO living FROM origins_people WHERE player_id=NEW.id AND health>0;
  SELECT action, created_at INTO action_name, action_time
  FROM origins_bot_actions WHERE player_id=NEW.id
  ORDER BY day DESC, id DESC LIMIT 1;
  INSERT INTO metropolis_lab_stockouts
      (run_started_at,occurred_at,bot_id,race,resource,previous_stock,population,last_action,last_action_at)
  SELECT run_start,observed_at,NEW.id,bot_race,v.resource,v.before_stock,living,action_name,action_time
  FROM (VALUES ('food', OLD.food, NEW.food), ('water', OLD.water, NEW.water))
      AS v(resource,before_stock,after_stock)
  WHERE v.before_stock>0 AND v.after_stock=0;
  RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER metropolis_lab_stockout
AFTER UPDATE OF food, water ON origins_players
FOR EACH ROW WHEN ((OLD.food>0 AND NEW.food=0) OR (OLD.water>0 AND NEW.water=0))
EXECUTE FUNCTION metropolis_lab_log_stockout();
`;

export const sampleSurvivalSql = `
WITH run AS (
  SELECT started_at,statement_timestamp() captured_at,
         floor(extract(epoch FROM statement_timestamp()-started_at)/300)::smallint slot
  FROM metropolis_world_meta WHERE id=1
    AND statement_timestamp()>=started_at
    AND statement_timestamp()<started_at+interval '24 hours'
), missing AS (
  SELECT r.*,b.player_id,b.race
  FROM run r CROSS JOIN origins_bots b
  WHERE NOT EXISTS (SELECT 1 FROM metropolis_lab_survival_samples s
    WHERE s.run_started_at=r.started_at AND s.slot=r.slot AND s.bot_id=b.player_id)
)
INSERT INTO metropolis_lab_survival_samples (run_started_at,slot,captured_at,bot_id,race,population,food,water)
SELECT r.started_at,r.slot,r.captured_at,r.player_id,r.race,
  (SELECT count(*)::int FROM origins_people q WHERE q.player_id=r.player_id AND q.health>0),
  p.food,p.water FROM missing r JOIN origins_players p ON p.id=r.player_id
ON CONFLICT DO NOTHING
`;

const reports = {
  stocks: {
    fields:['run_started_at','slot','captured_at','bot_id','race','population','food','water'],
    table:'metropolis_lab_survival_samples',
    order:'slot,bot_id'
  },
  ruptures: {
    fields:['run_started_at','occurred_at','bot_id','race','resource','previous_stock','population','last_action','last_action_at'],
    table:'metropolis_lab_stockouts',
    order:'occurred_at,event_id'
  }
};

export function survivalCsv(fields,rows){
 const cell=value=>{
  let s=value instanceof Date?value.toISOString():String(value??'');
  if(typeof value==='string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
 };
 return '\ufeff'+fields.join(';')+'\r\n'+rows.map(row=>fields.map(k=>cell(row[k])).join(';')+'\r\n').join('');
}

export async function installLabSurvival({app,pool,throttle}){
 await pool.query(survivalSchema);
 let busy=false;
 async function tick(){
  if(busy)return;
  busy=true;
  try{await pool.query(sampleSurvivalSql);}
  catch(e){console.error('Lab survival sampling:',e.message);}
  finally{busy=false;}
 }
 app.get('/api/simulation/survival/:kind.csv',throttle('simulation-survival-export',6,60000),async(req,res)=>{
  const kind=req.params.kind;
  if(!Object.hasOwn(reports,kind))return res.sendStatus(404);
  const {fields,table,order}=reports[kind];
  const {rows}=await pool.query(
   `SELECT ${fields.join(',')} FROM ${table}
    WHERE run_started_at=(SELECT started_at FROM metropolis_world_meta WHERE id=1)
    ORDER BY ${order}`);
  res.set('Cache-Control','no-store').attachment('metropolis-labo-'+kind+'.csv')
   .type('text/csv').send(survivalCsv(fields,rows));
 });
 return {start(){void tick();setInterval(()=>void tick(),30000).unref();}};
}
