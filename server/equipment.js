import {racialFactor} from './racial-balance.js';
// Persistent equipment: all operations are serialized by the owning player row.
const item=(name,icon,slot,wood,stone,minutes,bonus,materials={})=>({name,icon,slot,wood,stone,minutes,bonus,materials});
export const QUALITY={ordinary:{name:'Ordinaire',factor:1},fine:{name:'Soigné',factor:1.10},superior:{name:'Supérieur',factor:1.20},masterwork:{name:'Chef-d’œuvre',factor:1.35},legendary:{name:'Légendaire',factor:1.50}};
const qualityFactor=r=>QUALITY[r.quality]?.factor||1;
const effectiveBonus=(r,key)=>EQUIPMENT[r.kind].bonus[key]*qualityFactor(r)+.05*Math.min(5,Math.max(0,Number(r.enchantment_level)||0));
function rollQuality(xp){const n=Math.random()*100,b=Math.min(25,Math.max(0,Number(xp)||0)/20);return n<1+b*.16?'legendary':n<4+b*.5?'masterwork':n<14+b?'superior':n<40+b?'fine':'ordinary';}
export const SMELTING={bronze_ingot:{name:'Lingot de bronze',input:{copper:2,tin:1},wood:3,minutes:6,tech:'equipment_bronze_work'},coin:{name:'Pièces d’or (×10)',input:{gold_ingot:1},wood:1,minutes:3,tech:'equipment_bronze_work',quantity:10},iron_ingot:{name:'Lingot de fer',input:{iron:2},wood:3,minutes:5,tech:'equipment_iron_work'},gold_ingot:{name:'Lingot d’or',input:{gold:2},wood:3,minutes:5,tech:'equipment_bronze_work'}};
const toxin=(name,icon,level,wood,stone,minutes,bonus,mucus)=>({...item(name,icon,'weapon',wood,stone,minutes,bonus,{toad_mucus:mucus}),toxinLevel:level});
export const EQUIPMENT=Object.freeze({
 spyglass:item('Longue-vue','🔭','optics',12,8,6,{vision:1},{copper:2}),
 binoculars:item('Jumelles','🔭','optics',20,15,10,{vision:2},{bronze_ingot:2}),
 toad_basic_toxin:toxin('Toxine basique','🧪',1,3,2,3,{attack:.12},2),
 toad_poison_spear:toxin('Lance empoisonnée','🐸',2,6,4,5,{attack:.28},4),
 toad_poison_bow:toxin('Arc aux flèches empoisonnées','🏹',2,12,3,6,{attack:.30},5),
 toad_paralytic:toxin('Toxine paralysante','🧪',3,4,3,6,{attack:.25,defense:.18},6),
 toad_corrosive:toxin('Toxine corrosive','🧪',4,4,4,8,{attack:.42},8),
 toad_superior:toxin('Toxine supérieure','☠️',5,5,5,10,{attack:.50,defense:.15},10),
 mermaid_trident:item('Trident des récifs','🔱','weapon',10,12,7,{hunt:.30,attack:.30},{mermaid_scale:5}),
 naga_blade:item('Lame venimeuse','🐍','weapon',8,12,8,{attack:.38},{bronze_ingot:1,naga_venom:5}),
 mermaid_net:item('Filet des marées','🌊','tool',10,4,5,{fish:.30},{mermaid_scale:4}),
 stone_axe:item('Hache de pierre','🪓','tool',6,4,3,{wood:.20}),
 stone_pick:item('Pioche de pierre','⛏️','tool',5,8,4,{stone:.20}),
 stone_spear:item('Lance de pierre','🗡️','weapon',6,4,3,{hunt:.15,attack:.15}),
 arrows:item('Flèches (lot de 20)','🏹','ammo',4,2,2,{}),
 toad_poison_arrows:{...item('Flèches empoisonnées (lot de 20)','🏹','ammo',4,2,3,{}, {toad_mucus:2}),toxinLevel:2},
 bow:item('Arc','🏹','weapon',12,3,5,{hunt:.25,attack:.20}),
 shield:item('Bouclier','🛡️','shield',12,5,5,{defense:.20}),
 bronze_sword:item('Épée de bronze','⚔️','weapon',8,20,7,{attack:.25},{bronze_ingot:2}),
 iron_sword:item('Épée de fer','⚔️','weapon',10,30,9,{attack:.40},{iron_ingot:2}),
 armor:item('Armure','🛡️','armor',15,35,12,{defense:.35},{iron_ingot:3})
});
const materialNames={wood:'bois',stone:'pierre',toad_mucus:'mucus de crapaud',dragon_fire:'cristal de feu',mermaid_scale:'écaille de sirène',naga_venom:'venin naga',fairy_essence:'essence féerique',human_parchment:'parchemin des guildes',dwarf_rune:'rune de forge',elf_heartwood:'bois de cœur elfique',orc_fang:'croc orc',troll_resin:'résine régénérante',tree_sap:'sève ancestrale',centaur_hair:'crin des steppes',penguin_ice:'cristal de givre',golem_core:'fragment de cœur minéral',ant_chitin:'chitine renforcée',myconid_spore:'spore fertile',copper:'cuivre',tin:'étain',bronze_ingot:'lingot de bronze',iron:'fer',gold:'or',iron_ingot:'lingot de fer',gold_ingot:'lingot d’or',coin:'pièces d’or'};
const fail=(msg,status=409)=>Object.assign(Error(msg),{status});
export async function finishEquipment(c,id){
 const smelts=(await c.query('UPDATE origins_smelting SET completed_at=now() WHERE player_id=$1 AND completed_at IS NULL AND ready_at<=now() RETURNING kind,worker_id',[id])).rows;
 for(const row of smelts){await c.query('INSERT INTO origins_rare_inventory(player_id,kind,quantity) VALUES($1,$2,$3) ON CONFLICT(player_id,kind) DO UPDATE SET quantity=origins_rare_inventory.quantity+EXCLUDED.quantity',[id,row.kind,SMELTING[row.kind]?.quantity||1]);await c.query("INSERT INTO origins_profession_xp(person_id,player_id,job,xp) SELECT id,player_id,'fondeur',35 FROM origins_people WHERE id=$1 AND player_id=$2 ON CONFLICT(person_id,job) DO UPDATE SET xp=origins_profession_xp.xp+35",[row.worker_id,id]);}
 const rows=(await c.query("UPDATE origins_equipment SET ready_at=NULL,durability=CASE WHEN repairing THEN 100 ELSE durability END,repairing=false WHERE player_id=$1 AND ready_at<=now() RETURNING kind,smith_id",[id])).rows;
 for(const row of rows){if(row.smith_id)await c.query("INSERT INTO origins_profession_xp(person_id,player_id,job,xp) SELECT id,player_id,$3,35 FROM origins_people WHERE id=$1 AND player_id=$2 ON CONFLICT(person_id,job) DO UPDATE SET xp=origins_profession_xp.xp+35",[row.smith_id,id,EQUIPMENT[row.kind]?.toxinLevel?'alchimiste des marais':'forgeron']);await c.query("INSERT INTO origins_village_events(player_id,kind,message,created_day) VALUES($1,'equipment',$2,COALESCE((SELECT max(created_day) FROM origins_village_events WHERE player_id=$1),0))",[id,'⚒️ Travail de forge terminé : '+EQUIPMENT[row.kind].name]);}
}
export async function equipmentState(c,id){
 return {catalog:EQUIPMENT,qualityCatalog:QUALITY,smelting:SMELTING,materials:(await c.query('SELECT kind,quantity FROM origins_rare_inventory WHERE player_id=$1',[id])).rows,smeltingJobs:(await c.query('SELECT * FROM origins_smelting WHERE player_id=$1 AND completed_at IS NULL',[id])).rows,items:(await c.query('SELECT id,kind,durability,person_id,garrison,army_group_id,ready_at,price,smith_id,repairing,quality,enchantment_level FROM origins_equipment WHERE player_id=$1 ORDER BY id',[id])).rows};
}
async function wear(c,rows){if(rows.length)await c.query('UPDATE origins_equipment SET durability=GREATEST(0,durability-1) WHERE id=ANY($1::bigint[])',[rows.map(r=>r.id)]);}
export async function harvestEquipment(c,id,person,kind,hunting){
 const key=hunting?'hunt':kind;
 const rows=(await c.query('SELECT id,kind,quality,enchantment_level FROM origins_equipment WHERE player_id=$1 AND person_id=$2 AND durability>0 AND ready_at IS NULL',[id,person])).rows;
 let used=rows.filter(r=>EQUIPMENT[r.kind]?.bonus[key]);
 const bow=used.find(r=>r.kind==='bow'),ammo=rows.find(r=>EQUIPMENT[r.kind]?.slot==='ammo');
 if(bow&&!ammo)used=used.filter(r=>r!==bow);
 if(!used.length)return 0;
 await wear(c,[...used,...(bow&&ammo?[ammo]:[])]);
 return Math.max(...used.map(r=>effectiveBonus(r,key)));
}
export async function garrisonEquipment(c,id,soldiers,key,groupId=null,consume=true){
 if(!soldiers)return 0;
 const rows=(await c.query('SELECT id,kind,quality,enchantment_level FROM origins_equipment WHERE player_id=$1 AND (($2::bigint IS NULL AND garrison AND army_group_id IS NULL) OR army_group_id=$2) AND durability>0 AND ready_at IS NULL ORDER BY id',[id,groupId])).rows;
 const used=[];let total=0;
 for(const slot of ['weapon','shield','armor']){
 const candidates=rows.filter(r=>EQUIPMENT[r.kind]?.slot===slot&&EQUIPMENT[r.kind]?.bonus[key]&&(groupId!==null||r.kind!=='bow')).sort((a,b)=>effectiveBonus(b,key)-effectiveBonus(a,key)).slice(0,soldiers);
 used.push(...candidates);total+=candidates.reduce((n,r)=>n+effectiveBonus(r,key),0);
 }
 if(consume)await wear(c,used);return total/soldiers;
}
export async function installEquipment({app,pool,auth,throttle,worldDay,playerStorageCaps}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_equipment(
 id BIGSERIAL PRIMARY KEY,player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
 kind TEXT NOT NULL,durability INTEGER NOT NULL DEFAULT 100 CHECK(durability BETWEEN 0 AND 100),
 person_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL,garrison BOOLEAN NOT NULL DEFAULT FALSE,
 ready_at TIMESTAMPTZ,price INTEGER CHECK(price>0));
 ALTER TABLE origins_equipment ADD COLUMN IF NOT EXISTS smith_id BIGINT REFERENCES origins_people(id) ON DELETE SET NULL;
 ALTER TABLE origins_equipment ADD COLUMN IF NOT EXISTS army_group_id BIGINT;
 ALTER TABLE origins_equipment ADD COLUMN IF NOT EXISTS repairing BOOLEAN NOT NULL DEFAULT FALSE;
 ALTER TABLE origins_equipment ADD COLUMN IF NOT EXISTS quality text NOT NULL DEFAULT 'ordinary';
 ALTER TABLE origins_equipment ADD COLUMN IF NOT EXISTS enchantment_level integer NOT NULL DEFAULT 0 CHECK(enchantment_level BETWEEN 0 AND 5);
 CREATE INDEX IF NOT EXISTS origins_equipment_owner ON origins_equipment(player_id);
 CREATE TABLE IF NOT EXISTS origins_rare_inventory(player_id bigint REFERENCES origins_players(id) ON DELETE CASCADE,kind text NOT NULL,quantity int NOT NULL DEFAULT 0 CHECK(quantity>=0),PRIMARY KEY(player_id,kind));
 CREATE TABLE IF NOT EXISTS origins_smelting(id bigserial PRIMARY KEY,player_id bigint NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,worker_id bigint REFERENCES origins_people(id) ON DELETE SET NULL,kind text NOT NULL,ready_at timestamptz NOT NULL,completed_at timestamptz);
 DROP INDEX IF EXISTS origins_smelting_one_active;
 CREATE UNIQUE INDEX IF NOT EXISTS origins_smelting_worker_active ON origins_smelting(worker_id) WHERE completed_at IS NULL AND worker_id IS NOT NULL;
 DROP INDEX IF EXISTS origins_equipment_one_craft;
 CREATE UNIQUE INDEX IF NOT EXISTS origins_equipment_worker_active ON origins_equipment(smith_id) WHERE ready_at IS NOT NULL AND smith_id IS NOT NULL;`);
 async function smith(c,id,personId,job='forgeron'){const row=(await c.query(`SELECT p.id,p.name,COALESCE(x.xp,0) AS xp FROM origins_people p LEFT JOIN origins_profession_xp x ON x.person_id=p.id AND x.job=$3 WHERE p.player_id=$1 AND p.job=$3 AND p.age>=16 AND p.health>20 AND p.training_until_day IS NULL AND ($2::bigint IS NULL OR p.id=$2) AND NOT EXISTS(SELECT 1 FROM origins_work_orders w WHERE w.person_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_construction_sites w WHERE w.worker_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_expeditions w WHERE w.person_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_caravans w WHERE w.courier_id=p.id AND w.status<>'completed') AND NOT EXISTS(SELECT 1 FROM origins_scout_missions w WHERE w.person_id=p.id AND w.completed_at IS NULL) AND NOT EXISTS(SELECT 1 FROM origins_equipment e WHERE e.smith_id=p.id AND e.ready_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM origins_smelting e WHERE e.worker_id=p.id AND e.completed_at IS NULL) ORDER BY x.xp DESC NULLS LAST,p.id LIMIT 1 FOR UPDATE OF p`,[id,personId||null,job])).rows[0];if(!row)throw fail('Un '+job+' adulte, formé et libre est requis');return row;}
 const speed=xp=>1+Math.min(4,[50,150,300,500].filter(n=>Number(xp)>=n).length)*.1;
 async function tx(req,res,fn){const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c,Number(req.player.id));await c.query('COMMIT');res.json(value);}catch(e){await c.query('ROLLBACK');if(!e.status)console.error('equipment',e);res.status(e.status||500).json({error:e.status?e.message:'Équipement indisponible'});}finally{c.release();}}
 const lock=async(c,id)=>(await c.query('SELECT id,wood,stone,race FROM origins_players WHERE id=$1 FOR UPDATE',[id])).rows[0];
 const owned=async(c,id,itemId)=>(await c.query('SELECT * FROM origins_equipment WHERE player_id=$1 AND id=$2 FOR UPDATE',[id,itemId])).rows[0];
 app.get('/api/equipment',auth,async(req,res)=>tx(req,res,async(c,id)=>{await lock(c,id);await finishEquipment(c,id);return equipmentState(c,id);}));
 app.get('/api/equipment/market',auth,async(req,res)=>tx(req,res,async(c,id)=>({offers:(await c.query("SELECT e.id,e.kind,e.durability,e.price,e.quality,e.enchantment_level,p.name AS seller FROM origins_equipment e JOIN origins_players p ON p.id=e.player_id WHERE e.price IS NOT NULL AND e.player_id<>$1 ORDER BY e.id DESC LIMIT 100",[id])).rows})));
 app.post('/api/equipment/action',auth,throttle('equipment',40,60000),async(req,res)=>tx(req,res,async(c,id)=>{
 const {action,kind,itemId,personId,price,fireFuel}=req.body||{};
 if(action==='buy'){
 const seller=(await c.query('SELECT player_id FROM origins_equipment WHERE id=$1',[itemId])).rows[0];
 if(!seller||Number(seller.player_id)===id)throw fail('Offre indisponible');
 const sid=Number(seller.player_id);for(const n of [id,sid].sort((a,b)=>a-b))await lock(c,n);
 const row=await owned(c,sid,itemId);if(!row?.price||row.person_id||row.garrison||row.army_group_id||row.ready_at||row.durability<=0)throw fail('Offre indisponible');
 if(Number(price)!==row.price)throw fail('Le prix a changé');
 const buyer=await lock(c,id);if(Number(buyer.wood)<row.price)throw fail('Bois insuffisant');
 if(playerStorageCaps){const sellerStock=await lock(c,sid),cap=Number((await playerStorageCaps(c,sid)).wood);if(Number(sellerStock.wood)+Number(row.price)>cap)throw fail('Le vendeur n’a plus la place de stocker ce bois');}
 await c.query('UPDATE origins_players SET wood=wood-$2 WHERE id=$1',[id,row.price]);
 await c.query('UPDATE origins_players SET wood=wood+$2 WHERE id=$1',[sid,row.price]);
 await c.query('UPDATE origins_equipment SET player_id=$2,price=NULL WHERE id=$1',[row.id,id]);return {ok:true};
 }
 const p=await lock(c,id);await finishEquipment(c,id);
 const workshopLevel=Number((await c.query("SELECT COALESCE(max(level),0) AS n FROM origins_buildings WHERE player_id=$1 AND kind='work'",[id])).rows[0].n);
 const smelterLevel=Number((await c.query("SELECT COALESCE(max(level),0) AS n FROM origins_buildings WHERE player_id=$1 AND kind='smelter'",[id])).rows[0].n);
 const activeCount=Number((await c.query('SELECT count(*) AS n FROM origins_equipment WHERE player_id=$1 AND ready_at IS NOT NULL',[id])).rows[0].n);
 const consume=async(materials)=>{for(const [k,n] of Object.entries(materials||{})){const changed=await c.query('UPDATE origins_rare_inventory SET quantity=quantity-$3 WHERE player_id=$1 AND kind=$2 AND quantity >= $3',[id,k,n]);if(!changed.rowCount)throw fail('Stock insuffisant : '+(materialNames[k]||'matériau requis'));}};
 if(action==='smelt'){if(!Object.hasOwn(SMELTING,kind))throw fail('Recette inconnue',400);const d=SMELTING[kind];if(smelterLevel<1)throw fail('Construis une fonderie');if(!(await c.query('SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND tech_id=$2 AND completed_at IS NOT NULL',[id,d.tech])).rowCount)throw fail('Métallurgie non découverte');if(Number((await c.query('SELECT count(*) n FROM origins_smelting WHERE player_id=$1 AND completed_at IS NULL',[id])).rows[0].n)>=smelterLevel)throw fail('Tous les postes de fonte sont occupés');const magicalFuel=fireFuel===true;if(magicalFuel){if(!(await c.query("SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND tech_id='equipment_dragon_fire' AND completed_at IS NOT NULL",[id])).rowCount)throw fail('Recherche du feu draconique requise');await consume({dragon_fire:1});}const fuel=magicalFuel?0:Math.max(1,Math.round(d.wood*racialFactor(p.race,'fuel')));if(Number(p.wood)<fuel)throw fail('Bois insuffisant');const worker=await smith(c,id,personId,'fondeur');await consume(d.input);await c.query('UPDATE origins_players SET wood=wood-$2 WHERE id=$1',[id,fuel]);await c.query("INSERT INTO origins_smelting(player_id,worker_id,kind,ready_at) VALUES($1,$2,$3,now()+$4*interval '1 minute')",[id,worker.id,kind,d.minutes*racialFactor(p.race,'smelt')*(magicalFuel?.85:1)/speed(worker.xp)]);return {ok:true};}
 if(action==='craft'){
 const def=EQUIPMENT[kind];if(!Object.hasOwn(EQUIPMENT,kind))throw fail('Équipement inconnu',400);
 if(def.toxinLevel){
 const lab=Number((await c.query("SELECT COALESCE(MAX(level),0) AS n FROM origins_buildings WHERE player_id=$1 AND kind='toxin_lab'",[id])).rows[0].n);
 if(p.race!=='toad'||lab<def.toxinLevel)throw fail('Atelier des toxines de niveau '+def.toxinLevel+' requis');
 const pending=Number((await c.query("SELECT count(*) AS n FROM origins_equipment WHERE player_id=$1 AND ready_at IS NOT NULL AND kind LIKE 'toad_%'",[id])).rows[0].n);
 if(pending>=lab)throw fail('Tous les postes de toxines sont occupés');
 }else{
 if(!workshopLevel)throw fail('Atelier requis');
 if(!(await c.query('SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND tech_id=$2 AND completed_at IS NOT NULL',[id,'equipment_'+kind])).rowCount)throw fail('Plan non découvert');
 if(activeCount>=workshopLevel)throw fail('Tous les postes de forge sont occupés');
 }
 await consume(def.materials);
 if(Number(p.wood)<def.wood||Number(p.stone)<def.stone)throw fail('Ressources insuffisantes');
 await c.query('UPDATE origins_players SET wood=wood-$2,stone=stone-$3 WHERE id=$1',[id,def.wood,def.stone]);
 const worker=await smith(c,id,personId,def.toxinLevel?'alchimiste des marais':'forgeron');
 await c.query("INSERT INTO origins_equipment(player_id,kind,ready_at,smith_id,quality,durability) VALUES($1,$2,now()+$3*interval '1 minute',$4,$5,CASE WHEN $2 IN ('arrows','toad_poison_arrows') THEN 20 ELSE 100 END)",[id,kind,def.minutes*racialFactor(p.race,'forge')*((await c.query("SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND tech_id='rare_dwarf_rune' AND completed_at IS NOT NULL",[id])).rowCount?.9:1)/speed(worker.xp),worker.id,rollQuality(worker.xp)]);return {ok:true};
 }
 const row=await owned(c,id,itemId);if(!row||row.ready_at)throw fail('Objet indisponible');
 if(row.army_group_id)throw fail('Retire cet objet depuis la fiche de son armée au village');
 if(action==='enchant'){
 if(row.person_id||row.garrison||row.price||row.durability<=0||!Object.keys(EQUIPMENT[row.kind]?.bonus||{}).length)throw fail('Range un équipement compatible en bon état avant enchantement');
 if(workshopLevel<1)throw fail('Atelier requis');
 if(!(await c.query("SELECT 1 FROM origins_workshop_research WHERE player_id=$1 AND tech_id='equipment_enchantment' AND completed_at IS NOT NULL",[id])).rowCount)throw fail('Recherche Enchantement féerique requise');
 const level=Number(row.enchantment_level)||0;if(level>=5)throw fail('Enchantement maximal');
 await consume({fairy_essence:5*(level+1)});
 await c.query('UPDATE origins_equipment SET enchantment_level=enchantment_level+1 WHERE id=$1',[row.id]);return {ok:true};
 }
 if(action==='repair'){
 if(EQUIPMENT[row.kind]?.slot==='ammo')throw fail('Les flèches consommées doivent être remplacées');
 if(EQUIPMENT[row.kind]?.toxinLevel)throw fail('Une toxine usée doit être remplacée');
 if(row.person_id||row.garrison||row.price||row.durability>=100)throw fail('Range un objet usé avant réparation');
 if(!(await c.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='work'",[id])).rowCount)throw fail('Atelier requis');
 if(activeCount>=workshopLevel)throw fail('Tous les postes de forge sont occupés');
 const d=EQUIPMENT[row.kind],wood=Math.max(1,Math.ceil(d.wood*(100-row.durability)/200)),stone=Math.max(1,Math.ceil(d.stone*(100-row.durability)/200));
 if(Number(p.wood)<wood||Number(p.stone)<stone)throw fail('Ressources insuffisantes');const worker=await smith(c,id,personId);
 await c.query('UPDATE origins_players SET wood=wood-$2,stone=stone-$3 WHERE id=$1',[id,wood,stone]);
 await c.query("UPDATE origins_equipment SET repairing=true,smith_id=$2,ready_at=now()+$3*interval '1 minute' WHERE id=$1",[row.id,worker.id,Math.max(1,d.minutes/2/speed(worker.xp))]);return {ok:true};}
 if(action==='unequip'||action==='cancel'){await c.query('UPDATE origins_equipment SET person_id=NULL,garrison=false,price=NULL WHERE id=$1',[row.id]);return {ok:true};}
 if(row.durability<=0)throw fail('Objet usé');
 if(row.price)throw fail('Retire d’abord l’offre du marché');
 if(action==='sell'){
 if(row.person_id||row.garrison)throw fail('Range d’abord cet objet');
 if(!Number.isSafeInteger(price)||price<1||price>10000)throw fail('Prix invalide',400);
 await c.query('UPDATE origins_equipment SET price=$2 WHERE id=$1',[row.id,price]);return {ok:true};
 }
 if(action==='garrison'){
 if(!['weapon','shield','armor','ammo'].includes(EQUIPMENT[row.kind].slot)||row.kind==='bow')throw fail('Objet non compatible avec la garnison');
 if(!(await c.query("SELECT 1 FROM origins_buildings WHERE player_id=$1 AND kind='barracks'",[id])).rowCount)throw fail('Caserne requise');
 await c.query('UPDATE origins_equipment SET person_id=NULL,garrison=true WHERE id=$1',[row.id]);return {ok:true};
 }
 if(action==='equip'){
 const person=(await c.query('SELECT id FROM origins_people WHERE id=$1 AND player_id=$2 AND age>=16 AND health>0',[personId,id])).rows[0];if(!person)throw fail('Habitant adulte requis');
 if(EQUIPMENT[row.kind].slot==='optics'&&!(await c.query("SELECT 1 FROM origins_people WHERE id=$1 AND job='explorateur'",[personId])).rowCount)throw fail('Équipement réservé aux explorateurs');
 const sameSlot=Object.keys(EQUIPMENT).filter(k=>EQUIPMENT[k].slot===EQUIPMENT[row.kind].slot);
 await c.query('UPDATE origins_equipment SET person_id=NULL WHERE player_id=$1 AND person_id=$2 AND kind=ANY($3::text[])',[id,personId,sameSlot]);
 await c.query('UPDATE origins_equipment SET person_id=$2,garrison=false WHERE id=$1',[row.id,personId]);return {ok:true};
 }
 throw fail('Action inconnue',400);
 }));
}
