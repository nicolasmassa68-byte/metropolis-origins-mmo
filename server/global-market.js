// V118 global exchange: one listing is one indivisible lot, prepaid escrow.
const BASIC=['wood','stone','food','water','knowledge'];
const RARE=['iron','gold','crystal','amber','salt','pearl','obsidian','copper','tin','bronze_ingot','iron_ingot','gold_ingot','coin','fairy_essence','dragon_fire','mermaid_scale','naga_venom',"human_parchment","dwarf_rune","elf_heartwood","orc_fang","troll_resin","tree_sap","toad_mucus","centaur_hair","penguin_ice","golem_core","ant_chitin","myconid_spore"];
export const MARKET_KEYS=[...BASIC,...RARE];
export async function installMarket({app,pool,auth,throttle,playerStorageCaps,syncVillage,worldDay}){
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
 await pool.query("ALTER TABLE origins_market_offers ADD COLUMN IF NOT EXISTS is_order boolean NOT NULL DEFAULT false");
 await pool.query("ALTER TABLE origins_market_offers DROP CONSTRAINT IF EXISTS origins_market_offers_offered_kind_check, DROP CONSTRAINT IF EXISTS origins_market_offers_requested_kind_check");
 await pool.query("ALTER TABLE origins_market_offers ADD CONSTRAINT origins_market_offers_offered_kind_check CHECK(offered_kind IN ("+MARKET_KEYS.map(k=>"'"+k+"'").join(',')+")), ADD CONSTRAINT origins_market_offers_requested_kind_check CHECK(requested_kind IN ("+MARKET_KEYS.map(k=>"'"+k+"'").join(',')+"))");
 const balance=async(c,p,k)=>RARE.includes(k)?Number((await c.query('SELECT quantity FROM origins_rare_inventory WHERE player_id=$1 AND kind=$2',[p.id,k])).rows[0]?.quantity||0):Number(p[k]);
 const change=async(c,id,k,n)=>{if(RARE.includes(k))await c.query('INSERT INTO origins_rare_inventory(player_id,kind,quantity) VALUES($1,$2,GREATEST(0,$3::int)) ON CONFLICT(player_id,kind) DO UPDATE SET quantity=origins_rare_inventory.quantity+$3::int',[id,k,n]);else {if(!BASIC.includes(k))throw Error('Invalid market resource');await c.query('UPDATE origins_players SET '+k+'='+k+'+$2 WHERE id=$1',[id,n]);}};
 const space=(k,caps)=>RARE.includes(k)?1000:Number(caps[k]);
 const fail=(message,status=409)=>Object.assign(Error(message),{status});
 const valid=(k)=>MARKET_KEYS.includes(k);
 const quantity=n=>Number.isSafeInteger(n)&&n>=1&&n<=1000;
 async function tx(res,fn){const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');res.json(value);}catch(e){await c.query('ROLLBACK');if(!e.status)console.error('market',e);res.status(e.status||500).json({error:e.status?e.message:'Marché indisponible'});}finally{c.release()}}
 app.get('/api/market',auth,throttle('market-list',120,60000),async(req,res)=>{
 const id=req.player.id;
 const offers=(await pool.query(`SELECT o.id,o.seller_id,o.offered_kind,o.requested_kind,o.offered_amount,o.requested_amount,o.created_at,o.is_order,p.name AS seller_name,p.race FROM origins_market_offers o JOIN origins_players p ON p.id=o.seller_id WHERE o.status='open' ORDER BY o.created_at DESC,o.id DESC LIMIT 500`)).rows;
 const mine=(await pool.query("SELECT * FROM origins_market_offers WHERE seller_id=$1 OR buyer_id=$1 ORDER BY id DESC LIMIT 100",[id])).rows;
 const rare=(await pool.query('SELECT kind,quantity FROM origins_rare_inventory WHERE player_id=$1',[id])).rows;
 res.json({offers,mine,rare});
 });
 app.post('/api/market/post',auth,throttle('market-post',20,60000),async(req,res)=>{
 const id=req.player.id,{offeredKind,requestedKind,offeredAmount,requestedAmount,isOrder}=req.body||{};
 if(!valid(offeredKind)||!valid(requestedKind)||offeredKind===requestedKind||!quantity(offeredAmount)||!quantity(requestedAmount))return res.status(400).json({error:'Choisis deux ressources différentes et des quantités de 1 à 1000'});
 await syncVillage(id);
 return tx(res,async c=>{const p=(await c.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(await balance(c,p,offeredKind)<offeredAmount)throw fail('Stock insuffisant');
 const n=Number((await c.query("SELECT count(*)::int AS n FROM origins_market_offers WHERE seller_id=$1 AND status='open'",[id])).rows[0].n);if(n>=10)throw fail('Maximum 10 annonces actives');
 await change(c,id,offeredKind,-offeredAmount);
 const o=(await c.query('INSERT INTO origins_market_offers(seller_id,offered_kind,requested_kind,offered_amount,requested_amount,is_order) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[id,offeredKind,requestedKind,offeredAmount,requestedAmount,isOrder===true])).rows[0];return {ok:true,id:o.id,message:isOrder===true?'Commande publiée, récompense réservée':'Annonce publiée, lot réservé'};});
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
 if(await balance(c,buyer,pay)<price)throw fail('Ressources insuffisantes');
 if(await balance(c,buyer,get)+n>space(get,bc)||await balance(c,seller,pay)+price>space(pay,sc))throw fail('Stockage insuffisant chez un des participants');
 await change(c,id,pay,-price);await change(c,id,get,n);await change(c,o.seller_id,pay,price);
 await c.query("UPDATE origins_market_offers SET status='sold',buyer_id=$2,closed_at=now() WHERE id=$1",[offerId,id]);
 const labels={wood:'bois',stone:'pierre',food:'nourriture',water:'eau',knowledge:'savoir',iron:'fer',gold:'or',crystal:'cristal',amber:'ambre',salt:'sel',pearl:'perle',obsidian:'obsidienne',copper:'cuivre',tin:'étain',bronze_ingot:'lingot de bronze',iron_ingot:'lingot de fer',gold_ingot:'lingot d’or',coin:'pièces',fairy_essence:'essence féerique',dragon_fire:'feu de dragon',mermaid_scale:'écaille de sirène',naga_venom:'venin naga',human_parchment:'parchemin humain',dwarf_rune:'rune naine',elf_heartwood:'bois elfique',orc_fang:'croc orc',troll_resin:'résine troll',tree_sap:'sève',toad_mucus:'mucus',centaur_hair:'crin',penguin_ice:'glace',golem_core:'cœur de golem',ant_chitin:'chitine',myconid_spore:'spores'};
 const title=o.is_order?'Commande livrée':'Vente effectuée';
 const message=o.is_order?buyer.name+' a livré ta commande : '+price+' '+(labels[pay]||pay)+'. Récompense versée : '+n+' '+(labels[get]||get)+'.':buyer.name+' a acheté ton annonce : '+n+' '+(labels[get]||get)+'. Tu as reçu '+price+' '+(labels[pay]||pay)+'.';
 await c.query("INSERT INTO origins_village_events(player_id,kind,message,created_day,details) VALUES($1,'market',$2,$3,$4::jsonb)",[o.seller_id,message,worldDay(),JSON.stringify({title,buyerName:buyer.name,offerId})]);
 return {ok:true,message:'Échange effectué'};});
 });
 app.post('/api/market/cancel',auth,throttle('market-cancel',30,60000),async(req,res)=>{
 const id=req.player.id,offerId=Number(req.body?.id);if(!Number.isSafeInteger(offerId)||offerId<1)return res.status(400).json({error:'Annonce invalide'});
 return tx(res,async c=>{const o=(await c.query("SELECT * FROM origins_market_offers WHERE id=$1 AND seller_id=$2 AND status='open' FOR UPDATE",[offerId,id])).rows[0];if(!o)throw fail('Annonce indisponible');
 const p=(await c.query('SELECT * FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0],caps=await playerStorageCaps(c,id),k=o.offered_kind,n=Number(o.offered_amount);
 if(!valid(k)||await balance(c,p,k)+n>space(k,caps))throw fail('Libère de la place dans tes réserves pour récupérer le lot');
 await change(c,id,k,n);await c.query("UPDATE origins_market_offers SET status='cancelled',closed_at=now() WHERE id=$1",[offerId]);return {ok:true,message:'Annonce retirée, ressources rendues'};});
 });
}
