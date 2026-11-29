import test from 'node:test';
import assert from 'node:assert/strict';
import {initiativeShortages,findInitiative,effectiveStockTargets,normalizeStockTargets} from '../citizen-initiatives.js';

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
