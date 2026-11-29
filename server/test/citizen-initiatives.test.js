import test from 'node:test';
import assert from 'node:assert/strict';
import {initiativeShortages,findInitiative} from '../citizen-initiatives.js';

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
