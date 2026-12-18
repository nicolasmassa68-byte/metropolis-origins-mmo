import test from 'node:test';
import assert from 'node:assert/strict';
import {installMilitary} from '../military-world.js';

const full = {cavalry:Array(6).fill(115),catapult:Array(6).fill(80)};
async function raid({garrison=0,level=5,hp=full,terrain='grass',guardAt=null,defenderX=20}={}) {
 const players=[{id:1,name:'Attackers',race:'toad',x:10,y:20,wood:50,stone:50,food:50},
  {id:2,name:'Defenders',race:'toad',x:defenderX,y:24,wood:100,stone:100,food:100}]
  .map(p=>({...p,created_at:'2000-01-01'}));
 const building={id:5,player_id:2,kind:'store',level,x:20,y:20};
 const guardCount=guardAt===null?0:4;
 const troops=[{soldiers:12,composition:{cavalry:6,catapult:6}},
  {soldiers:garrison+guardCount,composition:{spearman:garrison+guardCount}}];
 const group={id:9,x:20,y:20,commander_id:7,composition:troops[0].composition,unit_hp:hp,
  unit_xp:{cavalry:Array(6).fill(200),catapult:Array(6).fill(450)},
  unit_equipment:Object.fromEntries(Array.from({length:12},(_,i)=>[String(i+1),{kind:i<6?'cavalry':'catapult',index:i%6}]))};
 const shields=Array.from({length:12},(_,i)=>({id:i+1,kind:'shield',durability:100,army_group_id:9}));
 const guards=guardCount?[{id:10,x:guardAt,y:20,composition:{spearman:guardCount}}]:[];
 const routes=new Map(),reports=[];
 let unitHp, chiefHp, body, status=200;
 const rows=(...values)=>({rows:values,rowCount:values.length});
 const c={release(){},async query(sql,args=[]){
  const [id,value]=args, p=players[Number(id)-1];
  if(sql.startsWith('SELECT player_id FROM origins_buildings'))return rows({player_id:2});
  if(sql.startsWith('SELECT * FROM origins_players WHERE id=ANY'))return rows(...players);
  if(sql.includes('SELECT b.* FROM origins_buildings b JOIN origins_discoveries'))return rows(building);
  if(sql.startsWith('SELECT level FROM origins_buildings'))return rows({level:5});
  if(sql.startsWith('SELECT count(*)::int AS n FROM origins_people'))return rows({n:20});
  if(sql.startsWith('SELECT *,training_until'))return rows(troops[id-1]);
  if(sql.startsWith('SELECT race FROM origins_players')||sql.startsWith('SELECT x,y FROM origins_players'))return rows(p);
  if(sql.startsWith('SELECT g.*,p.name'))return rows(...structuredClone(id===1?[group]:guards));
  if(sql.startsWith('SELECT id,kind,durability,quality'))return rows(...(id===1?shields:[]));
  if(sql.startsWith('SELECT id,name,combat_hp,job'))return rows({id:7,name:'Commander',combat_hp:100,job:'combattant'});
  if(sql.startsWith('UPDATE origins_army_groups SET composition=$2,unit_hp'))assert.fail('Expected explicit JSON casts');
  if(sql.startsWith('UPDATE origins_army_groups SET composition=$2::jsonb,unit_hp=$3::jsonb'))unitHp=JSON.parse(args[2]);
  if(sql.startsWith('UPDATE origins_people SET combat_hp=$2'))chiefHp=value;
  if(sql.startsWith('INSERT INTO origins_village_events'))reports.push(value);
  return rows();
 }};
 const pool={query:async()=>rows({indexed:true,linked:true}),connect:async()=>c};
 const app={get(){},post(path,...handlers){routes.set(path,handlers.at(-1));}};
 await installMilitary({app,pool,auth(){},throttle:()=>()=>{},worldDay:()=>5,terrain:()=>terrain});
 const res={json(data){body=data;},status(code){status=code;return this;}};
 await routes.get('/api/military/raid')({player:{id:1},body:{targetId:5,groupId:9}},res);
 assert.equal(status,200,JSON.stringify(body));
 return {...body,unitHp,chiefHp,reports};
}

test('an unstaffed reserve does not damage troops or commander, even at level 5',async()=>{
 const result=await raid();
 assert.equal(result.victory,true);
 assert.equal(result.loss,0);
 assert.deepEqual(result.unitHp,full);
 assert.equal(result.chiefHp,100);
 assert.equal(result.reports.length,2);
});
test('a garrison hurts but does not wipe the healthy mixed force in the raid regression',async()=>{
 const result=await raid({garrison:10,terrain:'marsh'});
 assert.equal(result.loss,0);
 assert.ok(result.unitHp.cavalry.every(hp=>hp<115));
 assert.ok(result.unitHp.catapult.every(hp=>hp<80));
 assert.ok(result.chiefHp<100);
});
test('a distant garrison cannot retaliate, but nearby stationary guards can',async()=>{
 const distant=await raid({garrison:10,defenderX:50,guardAt:30});
 const nearby=await raid({garrison:10,defenderX:50,guardAt:21});
 assert.deepEqual(distant.unitHp,full);
 assert.ok(nearby.unitHp.catapult.every(hp=>hp<80));
});
test('strong defenders can repel a raid and a wiped force cannot claim victory',async()=>{
 const outmatched=await raid({garrison:50,terrain:'marsh'});
 assert.equal(outmatched.victory,false);
 assert.equal(outmatched.loot.food,0);
 const wounded=await raid({garrison:10,hp:{cavalry:Array(6).fill(1),catapult:Array(6).fill(1)}});
 assert.equal(wounded.loss,12);
 assert.equal(wounded.victory,false);
 assert.match(wounded.message,/Raid repoussé/);
});
