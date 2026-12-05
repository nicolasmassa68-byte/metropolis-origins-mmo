// V118 global exchange: one listing is one indivisible lot, prepaid escrow.
export const MARKET_KEYS=['wood','stone','food','water','knowledge'];
export async function installMarket({app,pool,auth,throttle,playerStorageCaps,syncVillage}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_market_offers(
 id BIGSERIAL PRIMARY KEY,seller_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
 buyer_id BIGINT REFERENCES origins_players(id) ON DELETE SET NULL,
 offered_kind TEXT NOT NULL CHECK(offered_kind IN ('wood','stone','food','water','knowledge')),
 requested_kind TEXT NOT NULL CHECK(requested_kind IN ('wood','stone','food','water','knowledge')),
 offered_amount INTEGER NOT NULL CHECK(offered_amount BETWEEN 1 AND 1000),
 requested_amount INTEGER NOT NULL CHECK(requested_amount BETWEEN 1 AND 1000),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','sold','cancelled')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),closed_at TIMESTAMPTZ,
 CHECK(offered_kind<>requested_kind));
 CREATE INDEX IF NOT EXISTS origins_market_open ON origins_market_offers(status,created_at);
 CREATE INDEX IF NOT EXISTS origins_market_seller ON origins_market_offers(seller_id,status);`);
 const fail=(message,status=409)=>Object.assign(Error(message),{status});
 const valid=(k)=>MARKET_KEYS.includes(k);
 const quantity=n=>Number.isSafeInteger(n)&&n>=1&&n<=1000;
 async function tx(res,fn){const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');res.json(value);}catch(e){await c.query('ROLLBACK');if(!e.status)console.error('market',e);res.status(e.status||500).json({error:e.status?e.message:'Marché indisponible'});}finally{c.release()}}
 app.get('/api/market',auth,throttle('market-list',120,60000),async(req,res)=>{
 const id=req.player.id;
 const offers=(await pool.query(`SELECT o.id,o.seller_id,o.offered_kind,o.requested_kind,o.offered_amount,o.requested_amount,o.created_at,p.name AS seller_name,p.race FROM origins_market_offers o JOIN origins_players p ON p.id=o.seller_id WHERE o.status='open' ORDER BY o.created_at DESC,o.id DESC LIMIT 500`)).rows;
 const mine=(await pool.query("SELECT * FROM origins_market_offers WHERE seller_id=$1 OR buyer_id=$1 ORDER BY id DESC LIMIT 100",[id])).rows;
 res.json({offers,mine});
 });
 app.post('/api/market/post',auth,throttle('market-post',20,60000),async(req,res)=>{
 const id=req.player.id,{offeredKind,requestedKind,offeredAmount,requestedAmount}=req.body||{};
 if(!valid(offeredKind)||!valid(requestedKind)||offeredKind===requestedKind||!quantity(offeredAmount)||!quantity(requestedAmount))return res.status(400).json({error:'Choisis deux ressources différentes et des quantités de 1 à 1000'});
 await syncVillage(id);
 return tx(res,async c=>{const p=(await c.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(Number(p[offeredKind])<offeredAmount)throw fail('Stock insuffisant');
 const n=Number((await c.query("SELECT count(*)::int AS n FROM origins_market_offers WHERE seller_id=$1 AND status='open'",[id])).rows[0].n);if(n>=10)throw fail('Maximum 10 annonces actives');
 await c.query('UPDATE origins_players SET '+offeredKind+'='+offeredKind+'-$2 WHERE id=$1',[id,offeredAmount]);
 const o=(await c.query('INSERT INTO origins_market_offers(seller_id,offered_kind,requested_kind,offered_amount,requested_amount) VALUES($1,$2,$3,$4,$5) RETURNING id',[id,offeredKind,requestedKind,offeredAmount,requestedAmount])).rows[0];return {ok:true,id:o.id,message:'Annonce publiée, lot réservé'};});
 });
 app.post('/api/market/buy',auth,throttle('market-buy',30,60000),async(req,res)=>{
 const id=req.player.id,offerId=Number(req.body?.id);if(!Number.isSafeInteger(offerId)||offerId<1)return res.status(400).json({error:'Annonce invalide'});
 await syncVillage(id);
 return tx(res,async c=>{const o=(await c.query("SELECT * FROM origins_market_offers WHERE id=$1 AND status='open' FOR UPDATE",[offerId])).rows[0];if(!o||String(o.seller_id)===String(id))throw fail('Annonce indisponible');
 const rows=(await c.query('SELECT * FROM origins_players WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE',[[id,o.seller_id]])).rows;
 const buyer=rows.find(p=>String(p.id)===String(id)),seller=rows.find(p=>String(p.id)===String(o.seller_id));if(!buyer||!seller)throw fail('Village indisponible');
 const get=o.offered_kind,pay=o.requested_kind,n=Number(o.offered_amount),price=Number(o.requested_amount);
 if(!valid(get)||!valid(pay)||get===pay)throw fail('Annonce invalide');
 const bc=await playerStorageCaps(c,id),sc=await playerStorageCaps(c,o.seller_id);
 if(Number(buyer[pay])<price)throw fail('Ressources insuffisantes');
 if(Number(buyer[get])+n>Number(bc[get])||Number(seller[pay])+price>Number(sc[pay]))throw fail('Stockage insuffisant chez un des participants');
 await c.query('UPDATE origins_players SET '+pay+'='+pay+'-$2,'+get+'='+get+'+$3 WHERE id=$1',[id,price,n]);
 await c.query('UPDATE origins_players SET '+pay+'='+pay+'+$2 WHERE id=$1',[o.seller_id,price]);
 await c.query("UPDATE origins_market_offers SET status='sold',buyer_id=$2,closed_at=now() WHERE id=$1",[offerId,id]);return {ok:true,message:'Échange effectué'};});
 });
 app.post('/api/market/cancel',auth,throttle('market-cancel',30,60000),async(req,res)=>{
 const id=req.player.id,offerId=Number(req.body?.id);if(!Number.isSafeInteger(offerId)||offerId<1)return res.status(400).json({error:'Annonce invalide'});
 return tx(res,async c=>{const o=(await c.query("SELECT * FROM origins_market_offers WHERE id=$1 AND seller_id=$2 AND status='open' FOR UPDATE",[offerId,id])).rows[0];if(!o)throw fail('Annonce indisponible');
 const p=(await c.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0],caps=await playerStorageCaps(c,id),k=o.offered_kind,n=Number(o.offered_amount);
 if(!valid(k)||Number(p[k])+n>Number(caps[k]))throw fail('Libère de la place dans tes réserves pour récupérer le lot');
 await c.query('UPDATE origins_players SET '+k+'='+k+'+$2 WHERE id=$1',[id,n]);await c.query("UPDATE origins_market_offers SET status='cancelled',closed_at=now() WHERE id=$1",[offerId]);return {ok:true,message:'Annonce retirée, ressources rendues'};});
 });
}
