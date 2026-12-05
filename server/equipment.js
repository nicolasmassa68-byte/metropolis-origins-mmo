// Persistent equipment: all operations are serialized by the owning player row.
const item=(name,icon,slot,wood,stone,minutes,bonus)=>({name,icon,slot,wood,stone,minutes,bonus});
export const EQUIPMENT=Object.freeze({
 stone_axe:item('Hache de pierre','🪓','tool',6,4,3,{wood:.20}),
 stone_pick:item('Pioche de pierre','⛏️','tool',5,8,4,{stone:.20}),
 stone_spear:item('Lance de pierre','🗡️','weapon',6,4,3,{hunt:.15,attack:.15}),
 arrows:item('Flèches','🏹','ammo',4,2,2,{}),
 bow:item('Arc','🏹','weapon',12,3,5,{hunt:.25,attack:.20}),
 shield:item('Bouclier','🛡️','shield',12,5,5,{defense:.20}),
 bronze_sword:item('Épée de bronze','⚔️','weapon',8,20,7,{attack:.25}),
 iron_sword:item('Épée de fer','⚔️','weapon',10,30,9,{attack:.40}),
 armor:item('Armure','🛡️','armor',15,35,12,{defense:.35})
});
const fail=(msg,status=409)=>Object.assign(Error(msg),{status});
export async function finishEquipment(c,id){
 const rows=(await c.query("UPDATE origins_equipment SET ready_at=NULL WHERE player_id=$1 AND ready_at<=now() RETURNING kind",[id])).rows;
 for(const row of rows)await c.query("INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,'equipment',$2,COALESCE((SELECT max(created_day) FROM origins_village_events WHERE player_id=$1),0))",[id,'⚒️ Fabrication terminée : '+EQUIPMENT[row.kind].name]);
}
export async function equipmentState(c,id){
 return {catalog:EQUIPMENT,items:(await c.query('SELECT id,kind,durability,person_id,garrison,ready_at,price FROM origins_equipment WHERE player_id=$1 ORDER BY id',[id])).rows};
}
async function wear(c,rows){if(rows.length)await c.query('UPDATE origins_equipment SET durability=GREATEST(0,durability-1) WHERE id=ANY($1::bigint[])',[rows.map(r=>r.id)]);}
export async function harvestEquipment(c,id,person,kind,hunting){
 const key=hunting?'hunt':kind;
 const rows=(await c.query('SELECT id,kind FROM origins_equipment WHERE player_id=$1 AND person_id=$2 AND durability>0 AND ready_at IS NULL',[id,person])).rows;
 let used=rows.filter(r=>EQUIPMENT[r.kind]?.bonus[key]);
 const bow=used.find(r=>r.kind==='bow'),ammo=rows.find(r=>r.kind==='arrows');
 if(bow&&!ammo)used=used.filter(r=>r!==bow);
 if(!used.length)return 0;
 await wear(c,[...used,...(bow&&ammo?[ammo]:[])]);
 return Math.max(...used.map(r=>EQUIPMENT[r.kind].bonus[key]));
}
export async function garrisonEquipment(c,id,soldiers,key){
 if(!soldiers)return 0;
 const rows=(await c.query('SELECT id,kind FROM origins_equipment WHERE player_id=$1 AND garrison AND durability>0 AND ready_at IS NULL ORDER BY id',[id])).rows;
 const used=[];let total=0;
 for(const slot of ['weapon','shield','armor']){
 const candidates=rows.filter(r=>EQUIPMENT[r.kind]?.slot===slot&&EQUIPMENT[r.kind]?.bonus[key]&&r.kind!=='bow').sort((a,b)=>EQUIPMENT[b.kind].bonus[key]-EQUIPMENT[a.kind].bonus[key]).slice(0,soldiers);
 used.push(...candidates);total+=candidates.reduce((n,r)=>n+EQUIPMENT[r.kind].bonus[key],0);
 }
 await wear(c,used);return total/soldiers;
}
export async function installEquipment({app,pool,auth,throttle,worldDay}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_equipment(
 id BIGSERIAL PRIMARY KEY,player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
 kind TEXT NOT NULL,durability INTEGER NOT NULL DEFAULT 100 CHECK(durability BETWEEN 0 AND 100),
 person_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL,garrison BOOLEAN NOT NULL DEFAULT FALSE,
 ready_at TIMESTAMPTZ,price INTEGER CHECK(price>0));
 CREATE INDEX IF NOT EXISTS origins_equipment_owner ON origins_equipment(player_id);
 CREATE UNIQUE INDEX IF NOT EXISTS origins_equipment_one_craft ON origins_equipment(player_id) WHERE ready_at IS NOT NULL;`);
 async function tx(req,res,fn){const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c,Number(req.player.id));await c.query('COMMIT');res.json(value);}catch(e){await c.query('ROLLBACK');if(!e.status)console.error('equipment',e);res.status(e.status||500).json({error:e.status?e.message:'Équipement indisponible'});}finally{c.release();}}
 const lock=async(c,id)=>(await c.query('SELECT id,wood,stone FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
 const owned=async(c,id,itemId)=>(await c.query('SELECT * FROM origins_equipment WHERE player_id=$1 AND id=$2 FOR UPDATE',[id,itemId])).rows[0];
 app.get('/api/equipment',auth,async(req,res)=>tx(req,res,async(c,id)=>{await lock(c,id);await finishEquipment(c,id);return equipmentState(c,id);}));
 app.get('/api/equipment/market',auth,async(req,res)=>tx(req,res,async(c,id)=>({offers:(await c.query("SELECT e.id,e.kind,e.durability,e.price,p.name AS seller FROM origins_equipment e JOIN origins_players p ON p.id=e.player_id WHERE e.price IS NOT NULL AND e.player_id<>$1 ORDER BY e.id DESC LIMIT 100",[id])).rows})));
 app.post('/api/equipment/action',auth,throttle('equipment',40,60000),async(req,res)=>tx(req,res,async(c,id)=>{
 const {action,kind,itemId,personId,price}=req.body||{};
 if(action==='buy'){
 const seller=(await c.query('SELECT player_id FROM origins_equipment WHERE id=$1',[itemId])).rows[0];
 if(!seller||Number(seller.player_id)===id)throw fail('Offre indisponible');
 const sid=Number(seller.player_id);for(const n of [id,sid].sort((a,b)=>a-b))await lock(c,n);
 const row=await owned(c,sid,itemId);if(!row?.price||row.person_id||row.garrison||row.ready_at||row.durability<=0)throw fail('Offre indisponible');
 if(Number(price)!==row.price)throw fail('Le prix a changé');
 const buyer=await lock(c,id);if(Number(buyer.wood)<row.price)throw fail('Bois insuffisant');
 await c.query('UPDATE origins_players SET wood=wood-$2 WHERE id=$1',[id,row.price]);
 await c.query('UPDATE origins_players SET wood=wood+$2 WHERE id=$1',[sid,row.price]);
 await c.query('UPDATE origins_equipment SET player_id=$2,price=NULL WHERE id=$1',[row.id,id]);return {ok:true};
 }
 const p=await lock(c,id);await finishEquipment(c,id);
 if(action==='craft'){
 const def=EQUIPMENT[kind];if(!Object.hasOwn(EQUIPMENT,kind))throw fail('Équipement inconnu',400);
 if(!(await c.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='work'",[id])).rowCount)throw fail('Atelier requis');
 if(!(await c.query('SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND tech_id=$2 AND completed_at IS NOT NULL',[id,'equipment_'+kind])).rowCount)throw fail('Plan non découvert');
 if((await c.query('SELECT 1 FROM origins_equipment WHERE player_id=$1 AND ready_at IS NOT NULL',[id])).rowCount)throw fail('Une fabrication est déjà en cours');
 if(Number(p.wood)<def.wood||Number(p.stone)<def.stone)throw fail('Ressources insuffisantes');
 await c.query('UPDATE origins_players SET wood=wood-$2,stone=stone-$3 WHERE id=$1',[id,def.wood,def.stone]);
 await c.query("INSERT INTO origins_equipment(player_id,kind,ready_at) VALUES($1,$2,now()+$3*interval '1 minute')",[id,kind,def.minutes]);return {ok:true};
 }
 const row=await owned(c,id,itemId);if(!row||row.ready_at)throw fail('Objet indisponible');
 if(action==='unequip'||action==='cancel'){await c.query('UPDATE origins_equipment SET person_id=NULL,garrison=false,price=NULL WHERE id=$1',[row.id]);return {ok:true};}
 if(row.durability<=0)throw fail('Objet usé');
 if(row.price)throw fail('Retire d’abord l’offre du marché');
 if(action==='sell'){
 if(row.person_id||row.garrison)throw fail('Range d’abord cet objet');
 if(!Number.isSafeInteger(price)||price<1||price>10000)throw fail('Prix invalide',400);
 await c.query('UPDATE origins_equipment SET price=$2 WHERE id=$1',[row.id,price]);return {ok:true};
 }
 if(action==='garrison'){
 if(!['weapon','shield','armor'].includes(EQUIPMENT[row.kind].slot)||row.kind==='bow')throw fail('Objet non compatible avec la garnison');
 if(!(await c.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='barracks'",[id])).rowCount)throw fail('Caserne requise');
 await c.query('UPDATE origins_equipment SET person_id=NULL,garrison=true WHERE id=$1',[row.id]);return {ok:true};
 }
 if(action==='equip'){
 const person=(await c.query('SELECT id FROM origins_people WHERE id=$1 AND player_id=$2 AND age>=16 AND health>0',[personId,id])).rows[0];if(!person)throw fail('Habitant adulte requis');
 const sameSlot=Object.keys(EQUIPMENT).filter(k=>EQUIPMENT[k].slot===EQUIPMENT[row.kind].slot);
 await c.query('UPDATE origins_equipment SET person_id=NULL WHERE player_id=$1 AND person_id=$2 AND kind=ANY($3::text[])',[id,personId,sameSlot]);
 await c.query('UPDATE origins_equipment SET person_id=$2,garrison=false WHERE id=$1',[row.id,personId]);return {ok:true};
 }
 throw fail('Action inconnue',400);
 }));
}
