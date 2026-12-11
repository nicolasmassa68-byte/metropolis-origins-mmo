// Test-only premium economy. No payment provider or real-money credit endpoint.
const PACKS=[{id:'p100',crystals:100,cents:99},{id:'p550',crystals:550,cents:499},{id:'p1200',crystals:1200,cents:999},{id:'p2600',crystals:2600,cents:1999},{id:'p7000',crystals:7000,cents:4999}];
const ITEMS=[{id:'banner',name:'Bannière des Origines',cost:200},{id:'theme',name:'Thème améthyste',cost:500},{id:'badge',name:'Insigne de fondateur',cost:150}];
export async function installPremium({app,pool,accountAuth,adminAuth,throttle}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_premium_wallets(account_id bigint PRIMARY KEY REFERENCES origins_accounts(id) ON DELETE CASCADE,balance integer NOT NULL DEFAULT 0 CHECK(balance>=0));
 CREATE TABLE IF NOT EXISTS origins_premium_ledger(id bigserial PRIMARY KEY,account_id bigint NOT NULL REFERENCES origins_accounts(id) ON DELETE CASCADE,delta integer NOT NULL,kind text NOT NULL,reference text NOT NULL,request_id text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(account_id,request_id));
 CREATE TABLE IF NOT EXISTS origins_premium_unlocks(account_id bigint REFERENCES origins_accounts(id) ON DELETE CASCADE,item_id text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(account_id,item_id));`);
 const state=async(c,id)=>({mode:'test',currency:'Cristaux d’Origine',balance:Number((await c.query('SELECT balance FROM origins_premium_wallets WHERE account_id=$1',[id])).rows[0]?.balance||0),packs:PACKS,items:ITEMS,owned:(await c.query('SELECT item_id FROM origins_premium_unlocks WHERE account_id=$1',[id])).rows.map(r=>r.item_id),history:(await c.query('SELECT delta,kind,reference,created_at FROM origins_premium_ledger WHERE account_id=$1 ORDER BY id DESC LIMIT 50',[id])).rows});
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
 app.get('/api/admin/premium',adminAuth,async(req,res)=>tx(res,async c=>({mode:'test',realRevenueCents:0,totals:(await c.query("SELECT count(*)::int AS wallets,COALESCE(sum(balance),0)::bigint AS crystals FROM origins_premium_wallets")).rows[0],history:(await c.query('SELECT account_id,delta,kind,reference,created_at FROM origins_premium_ledger ORDER BY id DESC LIMIT 100')).rows})));
}
