import test from 'node:test';
import assert from 'node:assert/strict';
import {initiativeShortages,findInitiative,effectiveStockTargets,normalizeStockTargets,stockRiskTiming} from '../citizen-initiatives.js';

test('initiatives only target depleted storage and prioritize food / water',()=>{
 assert.deepEqual(initiativeShortages({food:5,water:10,wood:90,stone:35},
  {food:100,water:100,wood:100,stone:100}).map(p=>p.kind),['food','water']);
 assert.deepEqual(initiativeShortages({water:0},{water:0}),[]);
});
test('chooses a qualified available worker and an unoccupied tile',()=>{
 const plan=findInitiative({
  shortages:[{kind:'food'},{kind:'stone'}],
  people:[{id:1,age:30,job:'cueilleur',health:80,energy:80,hunger:80,thirst:80},
    {id:2,age:30,job:'tailleur de pierre',health:80,energy:80,hunger:80,thirst:80}],
  busyIds:['1'],
  tiles:[{x:10,y:11,kind:'food',available:5},{x:12,y:15,kind:'stone',available:6}]
 });
 assert.deepEqual(plan,{kind:'stone',personId:2,x:12,y:15});
});
test('does not send untrained, ill or busy workers or target reserved tiles',()=>{
 const plan=findInitiative({
  shortages:[{kind:'food'}],
  people:[{id:1,age:12,job:'cueilleur',health:100,energy:90,hunger:90,thirst:90},
    {id:2,age:25,job:'cueilleur',health:95,energy:20,hunger:90,thirst:90},
    {id:3,age:30,job:'cueilleur',health:90,energy:90,hunger:90,thirst:90,training_until_day:80}],
  tiles:[{x:1,y:1,kind:'food',available:5}]
 });
 assert.equal(plan,null);
});

test('specific targets trigger work below desired units, not only below 32 percent',()=>{
 const shortages=initiativeShortages({food:70,water:160,wood:98,stone:65},
   {food:100,water:240,wood:160,stone:120},
   {targets:{food:80,water:150,wood:100,stone:60}});
 assert.deepEqual(shortages.map(t=>t.kind),['food','wood']);
 assert.equal(shortages[0].goal,80);
});
test('targets are clamped if storage capacity falls, and zero disables that stock target',()=>{
 assert.deepEqual(effectiveStockTargets({food:100,water:0,wood:50,stone:30},
  {food:500,water:150,wood:0,stone:25}),
  {food:100,water:0,wood:0,stone:25});
 assert.deepEqual(initiativeShortages({food:0,water:0,wood:0,stone:0},
  {food:100,water:0,wood:50,stone:30},{targets:{food:0,water:0,wood:0,stone:0}}),[]);
});
test('stock target validation rejects invalid numbers and out of capacity',()=>{
 const caps={food:100,water:240,wood:160,stone:120};
 assert.equal(normalizeStockTargets({food:-1,water:100,wood:100,stone:50},caps),null);
 assert.equal(normalizeStockTargets({food:1.5,water:100,wood:100,stone:50},caps),null);
 assert.equal(normalizeStockTargets({food:90,water:300,wood:100,stone:50},caps),null);
 assert.deepEqual(normalizeStockTargets({food:80,water:150,wood:100,stone:60},caps),
  {food:80,water:150,wood:100,stone:60});
});

test('forecast launches preventive supply before current stock falls below target',()=>{
 const shortages=initiativeShortages({food:90,water:170,wood:100,stone:65},
   {food:150,water:240,wood:160,stone:120},{
    targets:{food:80,water:150,wood:100,stone:60},
    netPerHour:{food:-12,water:-14,wood:5,stone:2},horizonHours:2
   });
 assert.deepEqual(shortages.map(t=>t.kind),['food','water']);
 assert.equal(shortages[0].anticipated,true);
 assert.equal(shortages[0].projected,66);
 assert.equal(shortages[1].projected,142);
});
test('positive net production does not cause a false future shortage',()=>{
 assert.deepEqual(initiativeShortages({food:90,water:160,wood:120,stone:65},
  {food:150,water:240,wood:160,stone:120},{
   targets:{food:80,water:150,wood:100,stone:60},
   netPerHour:{food:5,water:10,wood:0,stone:0}
  }),[]);
});
test('unknown projections preserve legacy threshold decisions',()=>{
 const risks=initiativeShortages({food:30,water:190,wood:140,stone:70},
  {food:100,water:240,wood:160,stone:120},
  {targets:{food:80,water:150,wood:100,stone:60}});
 assert.deepEqual(risks.map(r=>r.kind),['food']);
 assert.equal(risks[0].anticipated,false);
});
test('stock projection never exceeds storage capacity or goes below zero',()=>{
 const risks=initiativeShortages({food:5,water:10},{food:100,water:100},
  {targets:{food:80,water:60},netPerHour:{food:-500,water:500},horizonHours:2});
 assert.deepEqual(risks.map(r=>r.kind),['food']);
 assert.equal(risks[0].projected,0);
});

test('time until crossing reserve goal and empty stock is derived from net flow',()=>{
 assert.deepEqual(stockRiskTiming(47,32,-9.15),{toTargetHours:1.64,toEmptyHours:5.14});
 assert.deepEqual(stockRiskTiming(28,32,-9),{toTargetHours:0,toEmptyHours:3.11});
 assert.deepEqual(stockRiskTiming(50,32,12),{toTargetHours:null,toEmptyHours:null});
 assert.deepEqual(stockRiskTiming(0,0,0),{toTargetHours:0,toEmptyHours:0});
 assert.deepEqual(stockRiskTiming(45,30,0),{toTargetHours:null,toEmptyHours:null});
});

test('an immediate water shortfall is handled before a future food shortfall',()=>{
 const shortages=initiativeShortages({food:90,water:20,wood:50,stone:35},
  {food:150,water:240,wood:160,stone:120},{
   targets:{food:80,water:150,wood:100,stone:60},
   netPerHour:{food:-15,water:-20,wood:-5,stone:-5},horizonHours:2
  });
 assert.equal(shortages[0].kind,'water');
 assert.equal(shortages[1].kind,'food');
});
