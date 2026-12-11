// Test-only premium economy. No payment provider or real-money credit endpoint.
const PACKS=[{id:'p100',crystals:100,cents:99},{id:'p550',crystals:550,cents:499},{id:'p1200',crystals:1200,cents:999},{id:'p2600',crystals:2600,cents:1999},{id:'p7000',crystals:7000,cents:4999}];
const CRATES=Object.freeze({small:{amount:250,cost:100,name:'Petite caisse'},medium:{amount:750,cost:200,name:'Caisse moyenne'},large:{amount:2000,cost:550,name:'Grande caisse'},royal:{amount:5000,cost:1200,name:'Caisse royale'},racial:{amount:20,cost:300,name:'Caisse raciale'}});
const ITEMS=[{id:'banner',name:'Bannière des Origines',cost:200},{id:'theme',name:'Thème améthyste',cost:500},{id:'badge',name:'Insigne de fondateur',cost:150}];
export async function installPremium({app,pool,accountAuth,adminAuth,throttle,playerStorageCaps,villagePopulationCap,worldDay,RACIAL_MATERIALS,finishConstructions,finishWorkshopResearch,syncVillage}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_premium_wallets(account_id bigint PRIMARY KEY REFERENCES origins_accounts(id) ON DELETE CASCADE,balance integer NOT NULL DEFAULT 0 CHECK(balance>=0));
 CREATE TABLE IF NOT EXISTS origins_premium_ledger(id bigserial PRIMARY KEY,account_id bigint NOT NULL REFERENCES origins_accounts(id) ON DELETE CASCADE,delta integer NOT NULL,kind text NOT NULL,reference text NOT NULL,request_id text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(account_id,request_id));
 CREATE TABLE IF NOT EXISTS origins_premium_unlocks(account_id bigint REFERENCES origins_accounts(id) ON DELETE CASCADE,item_id text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(account_id,item_id));`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_premium_memberships(account_id bigint PRIMARY KEY REFERENCES origins_accounts(id) ON DELETE CASCADE,starts_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL);
 CREATE TABLE IF NOT EXISTS origins_premium_crates(account_id bigint REFERENCES origins_accounts(id) ON DELETE CASCADE,kind text NOT NULL,quantity integer NOT NULL CHECK(quantity>=0),PRIMARY KEY(account_id,kind));`);
 const services=[...Object.entries(CRATES).map(([id,c])=>({id,name:c.name+' · '+c.amount+' ressources',cost:c.cost,amount:c.amount})),{id:'recruit',name:'Recruter un habitant',cost:200},{id:'training',name:'Terminer une formation',cost:50},{id:'heal',name:'Soigner un habitant',cost:20},{id:'construction',name:'Terminer une construction',cost:50},{id:'research',name:'Terminer une recherche',cost:50},{id:'speed1',name:'Accélérateur 1 heure',cost:50,hours:1},{id:'speed6',name:'Accélérateur 6 heures',cost:150,hours:6},{id:'speed24',name:'Accélérateur 24 heures',cost:400,hours:24},{id:'premium',name:'Premium 30 jours',cost:550}];
 const state=async(c,id)=>({mode:'test',currency:'Cristaux d’Origine',balance:Number((await c.query('SELECT balance FROM origins_premium_wallets WHERE account_id=$1',[id])).rows[0]?.balance||0),packs:PACKS,items:ITEMS,services,crates:(await c.query('SELECT kind,quantity FROM origins_premium_crates WHERE account_id=$1 AND quantity>0',[id])).rows,premiumUntil:(await c.query('SELECT expires_at FROM origins_premium_memberships WHERE account_id=$1',[id])).rows[0]?.expires_at||null,owned:(await c.query('SELECT item_id FROM origins_premium_unlocks WHERE account_id=$1',[id])).rows.map(r=>r.item_id),history:(await c.query('SELECT delta,kind,reference,created_at FROM origins_premium_ledger WHERE account_id=$1 ORDER BY id DESC LIMIT 50',[id])).rows});
 const tx=async(res,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');res.json(value);}catch(e){await c.query('ROLLBACK');if(!e.status)console.error('premium',e);res.status(e.status||500).json({error:e.status?e.message:'Boutique indisponible'});}finally{c.release();}};
 const fail=m=>Object.assign(Error(m),{status:409});
 const lock=async(c,id)=>{await c.query('INSERT INTO origins_premium_wallets(account_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);return (await c.query('SELECT balance FROM origins_premium_wallets WHERE account_id=$1 FOR UPDATE',[id])).rows[0];};
 const key=req=>{const k=String(req.body?.requestId||'');if(!/^[a-zA-Z0-9-]{16,80}$/.test(k))throw fail('Identifiant de transaction invalide');return k;};
 app.get('/api/premium',accountAuth,async(req,res)=>tx(res,c=>state(c,req.account.id)));
 app.post('/api/premium/test-pack',accountAuth,throttle('premium-test',10,60000),async(req,res)=>tx(res,async c=>{
 const id=req.account.id,k=key(req),pack=PACKS.find(p=>p.id===req.body?.packId);if(!pack)throw fail('Pack inconnu');
 const wallet=await lock(c,id);if((await c.query('SELECT 1 FROM origins_premium_ledger WHERE account_id=$1 AND request_id=$2',[id,k])).rowCount)return state(c,id);
 if(Number(wallet.balance)+pack.crystals>1000000)throw fail('Plafond de test atteint');
 await c.query('UPDATE origins_premium_wallets SET balance=balance+$2 WHERE account_id=$1',[id,pack.crystals]);
 await c.query("INSERT INTO origins_premium_ledger(account_id,delta,kind,reference,request_id) VALUES($1,$2,'test_pack',$3,$4)",[id,pack.crystals,pack.id,k]);return state(c,id);
 }));
 app.post('/api/premium/buy',accountAuth,throttle('premium-buy',15,60000),async(req,res)=>tx(res,async c=>{
 const id=req.account.id,k=key(req),item=ITEMS.find(i=>i.id===req.body?.itemId);if(!item)throw fail('Objet inconnu');
 const w=await lock(c,id);if((await c.query('SELECT 1 FROM origins_premium_ledger WHERE account_id=$1 AND request_id=$2',[id,k])).rowCount)return state(c,id);
 if(Number(w.balance)<item.cost)throw fail('Cristaux insuffisants');
 if(!(await c.query('INSERT INTO origins_premium_unlocks(account_id,item_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,item.id])).rowCount)throw fail('Objet déjà possédé');
 await c.query('UPDATE origins_premium_wallets SET balance=balance-$2 WHERE account_id=$1',[id,item.cost]);
 await c.query("INSERT INTO origins_premium_ledger(account_id,delta,kind,reference,request_id) VALUES($1,$2,'test_purchase',$3,$4)",[id,-item.cost,item.id,k]);return state(c,id);
 }));
 app.post('/api/premium/service',accountAuth,throttle('premium-service',15,60000),async(req,res)=>{
 const id=req.account.id,service=String(req.body?.service||''),v=String(req.get('X-Village-Id')||req.account.player_id||'');
 if(!/^\d+$/.test(v))return res.status(400).json({error:'Village requis'});
 const owns=(await pool.query('SELECT 1 FROM origins_accounts a WHERE a.id=$1 AND (a.player_id=$2 OR EXISTS(SELECT 1 FROM origins_account_villages m WHERE m.account_id=a.id AND m.village_id=$2))',[id,v])).rowCount;
 if(!owns)return res.status(403).json({error:'Village inaccessible'});
 try{await syncVillage(v);}catch{return res.status(409).json({error:'Synchronisation du village impossible'});}
 return tx(res,async c=>{
 const k=key(req),def=services.find(s=>s.id===service),redeem=service==='redeem',daily=service==='daily';
 if(!def&&!redeem&&!daily)throw fail('Service inconnu');
 const p=(await c.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[v])).rows[0];if(!p)throw fail('Village introuvable');
 const w=await lock(c,id);if((await c.query('SELECT 1 FROM origins_premium_ledger WHERE account_id=$1 AND request_id=$2',[id,k])).rowCount)return state(c,id);
 let delta=-(def?.cost||0);
 if(Number(w.balance)+delta<0)throw fail('Cristaux insuffisants');
 if(Object.hasOwn(CRATES,service)){
 await c.query('INSERT INTO origins_premium_crates(account_id,kind,quantity) VALUES($1,$2,1) ON CONFLICT(account_id,kind) DO UPDATE SET quantity=origins_premium_crates.quantity+1',[id,service]);
 }else if(redeem){
 const kind=String(req.body?.crateKind);if(!Object.hasOwn(CRATES,kind))throw fail('Caisse inconnue');
 if(!(await c.query('UPDATE origins_premium_crates SET quantity=quantity-1 WHERE account_id=$1 AND kind=$2 AND quantity>0',[id,kind])).rowCount)throw fail('Caisse indisponible');
 if(kind==='racial'){const material=RACIAL_MATERIALS[p.race];if(!material)throw fail('Ressource raciale inconnue');await c.query('INSERT INTO origins_rare_inventory(player_id,kind,quantity) VALUES($1,$2,20) ON CONFLICT(player_id,kind) DO UPDATE SET quantity=origins_rare_inventory.quantity+20',[v,material]);}
 else{const n=CRATES[kind].amount,caps=await playerStorageCaps(c,v),resource=String(req.body?.resource||'');const allowed=['wood','stone','food','water'];if(resource&&!allowed.includes(resource))throw fail('Ressource inconnue');const selected=resource?[resource]:['wood','stone','food'];const amounts=selected.map((k,i)=>Math.floor(n/selected.length)+(i<n%selected.length?1:0));for(let i=0;i<selected.length;i++){const k=selected[i];if(!Number.isFinite(Number(caps[k]))||Number(p[k])+amounts[i]>Number(caps[k]))throw fail('Place insuffisante : la caisse reste dans ton inventaire');}for(let i=0;i<selected.length;i++)await c.query('UPDATE origins_players SET '+selected[i]+'='+selected[i]+'+$2 WHERE id=$1',[v,amounts[i]]);}
 }else if(service==='premium'){
 await c.query("INSERT INTO origins_premium_memberships(account_id,expires_at) VALUES($1,now()+interval '30 days') ON CONFLICT(account_id) DO UPDATE SET starts_at=CASE WHEN origins_premium_memberships.expires_at<=now() THEN now() ELSE origins_premium_memberships.starts_at END,expires_at=GREATEST(now(),origins_premium_memberships.expires_at)+interval '30 days'",[id]);
 }else if(daily){
 if((await c.query("SELECT 1 FROM origins_premium_ledger WHERE account_id=$1 AND kind='daily' AND (created_at AT TIME ZONE 'UTC')::date=(now() AT TIME ZONE 'UTC')::date",[id])).rowCount)throw fail('Récompense déjà récupérée aujourd’hui');
 const active=(await c.query('SELECT 1 FROM origins_premium_memberships WHERE account_id=$1 AND expires_at>now()',[id])).rowCount;delta=active?15:5;
 if(active)await c.query("INSERT INTO origins_premium_crates(account_id,kind,quantity) VALUES($1,'small',1) ON CONFLICT(account_id,kind) DO UPDATE SET quantity=origins_premium_crates.quantity+1",[id]);
 }else if(service==='recruit'){
 if(Number((await c.query("SELECT count(*) FROM origins_premium_ledger WHERE account_id=$1 AND reference='recruit' AND created_at>=date_trunc('day',now())",[id])).rows[0].count)>=2)throw fail('Limite de deux recrutements par jour');
 if(Number((await c.query('SELECT count(*) FROM origins_people WHERE player_id=$1',[v])).rows[0].count)>=await villagePopulationCap(c,v))throw fail('Capacité de population atteinte');
 const home=(await c.query("SELECT b.id FROM origins_buildings b LEFT JOIN origins_people p ON p.home_building_id=b.id AND p.player_id=$1 WHERE b.player_id=$1 AND b.kind='hut' GROUP BY b.id HAVING COALESCE(SUM(CASE WHEN p.id IS NULL THEN 0 WHEN p.age<8 THEN .5 ELSE 1 END),0)+1<=3+GREATEST(0,MAX(b.level)-1) ORDER BY b.id LIMIT 1",[v])).rows[0];if(!home)throw fail('Logement libre requis');
 const sex=Math.random()<.5?'F':'M',name=(sex==='F'?['Lina','Mira','Nora']:['Eran','Taro','Nilo'])[Math.floor(Math.random()*3)];
 await c.query("INSERT INTO origins_people(player_id,name,age,sex,job,born_day,aged_at_day,hunger,thirst,energy,health,home_building_id) VALUES($1,$2,20,$3,'sans métier',$4,$4,100,100,100,100,$5)",[v,name,sex,worldDay(),home.id]);
 }else if(service==='training'||service==='heal'){
 const person=(await c.query('SELECT * FROM origins_people WHERE player_id=$1 AND id=$2 AND health>0 FOR UPDATE',[v,Number(req.body?.targetId)||0])).rows[0];if(!person)throw fail('Habitant indisponible');
 if(service==='training'){if(!person.training_until_day||!person.training_job)throw fail('Aucune formation en cours');await c.query('UPDATE origins_people SET job=training_job,training_job=NULL,training_until_day=NULL WHERE id=$1',[person.id]);}
 else{if(Number(person.health)>=100)throw fail('Habitant déjà en bonne santé');if((await c.query('SELECT 1 FROM origins_army_groups WHERE commander_id=$1',[person.id])).rowCount)throw fail('Commandant en service');await c.query('UPDATE origins_people SET health=100 WHERE id=$1',[person.id]);}
 }else if(def?.hours){
 const type=String(req.body?.targetType||'');
 const cfg=type==='construction'?['origins_construction_sites','id']:type==='research'?['origins_workshop_research','tech_id']:null;
 if(!cfg)throw fail('Choisis une construction ou une recherche');
 const target=String(req.body?.targetId||'');
 if(!target||(type==='construction'&&!/^\d+$/.test(target)))throw fail('Cible invalide');
 const changed=await c.query("UPDATE "+cfg[0]+" SET started_at=started_at-$3*interval '1 hour' WHERE player_id=$1 AND "+cfg[1]+"=$2 AND completed_at IS NULL RETURNING "+cfg[1],[v,target,def.hours]);
 if(!changed.rowCount)throw fail('Action indisponible');
 if(type==='construction')await finishConstructions(c,v,Number(target));else await finishWorkshopResearch(c,v);
 }else if(service==='construction'){
 const site=(await c.query('UPDATE origins_construction_sites SET started_at=now()-duration_ms*interval \'1 millisecond\' WHERE player_id=$1 AND id=$2 AND completed_at IS NULL RETURNING id',[v,Number(req.body?.targetId)||0])).rows[0];if(!site)throw fail('Chantier indisponible');await finishConstructions(c,v,site.id);
 }else if(service==='research'){
 if(!(await c.query("UPDATE origins_workshop_research SET started_at=now()-duration_ms*interval '1 millisecond' WHERE player_id=$1 AND tech_id=$2 AND completed_at IS NULL",[v,String(req.body?.targetId||'')])).rowCount)throw fail('Recherche indisponible');await finishWorkshopResearch(c,v);
 }
 await c.query('UPDATE origins_premium_wallets SET balance=balance+$2 WHERE account_id=$1',[id,delta]);
 await c.query('INSERT INTO origins_premium_ledger(account_id,delta,kind,reference,request_id) VALUES($1,$2,$3,$4,$5)',[id,delta,daily?'daily':'test_service',service,k]);return state(c,id);
 });
 });
 app.get('/api/admin/premium',adminAuth,async(req,res)=>tx(res,async c=>({mode:'test',realRevenueCents:0,totals:(await c.query("SELECT count(*)::int AS wallets,COALESCE(sum(balance),0)::bigint AS crystals FROM origins_premium_wallets")).rows[0],history:(await c.query('SELECT account_id,delta,kind,reference,created_at FROM origins_premium_ledger ORDER BY id DESC LIMIT 100')).rows})));
}
