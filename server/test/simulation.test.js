import test from 'node:test';
import assert from 'node:assert/strict';
import {citizenFitForWork,rationCoverage,advanceCitizenNeeds} from '../simulation-core.js';
const healthy={age:31,health:90,energy:80,hunger:80,thirst:80,job:'bûcheron',home_building_id:15};
test('work eligibility matches the production and statistics rules',()=>{
 assert.equal(citizenFitForWork(healthy),true);
 for(const values of [{energy:22},{hunger:18},{thirst:18},{health:20},{age:15}])
  assert.equal(citizenFitForWork({...healthy,...values}),false);
});
test('ration coverage uses the paid hourly upkeep without extra withdrawal',()=>{
 assert.equal(rationCoverage(10,0,50),1);
 assert.equal(rationCoverage(10,4,50),.6);
 assert.equal(rationCoverage(10,10,0),0);
 assert.equal(rationCoverage(0,0,10),1);
 assert.equal(rationCoverage(0,0,0),0);
});
test('normal daily meals hydrate and recover a citizen',()=>{
 const r=advanceCitizenNeeds({person:healthy,elapsed:1,hydrationElapsed:1,foodCoverage:1,waterCoverage:1,day:40});
 assert.equal(r.hunger,85);assert.equal(r.thirst,85);assert.equal(r.energy,81);
 assert.equal(r.lastMeal,40);assert.equal(r.lastDrink,40);assert.equal(r.lastRest,40);
});
test('starvation without resources does not secretly grant meals',()=>{
 const r=advanceCitizenNeeds({person:healthy,elapsed:1,hydrationElapsed:1,foodCoverage:0,waterCoverage:0,day:40});
 assert.equal(r.hunger,67);assert.equal(r.thirst,70);
 assert.equal(r.lastMeal,null);assert.equal(r.lastDrink,null);
});
test('exhausted housed citizens rest without a second resource debit',()=>{
 const r=advanceCitizenNeeds({person:{...healthy,energy:14},elapsed:1,hydrationElapsed:1,foodCoverage:1,waterCoverage:1,day:40});
 assert.equal(r.resting,true);assert.equal(r.energy,23);
});
test('day-zero simulation changes nothing and produces no care records',()=>{
 const r=advanceCitizenNeeds({person:healthy,elapsed:0,hydrationElapsed:0,foodCoverage:1,waterCoverage:1,day:40});
 assert.equal(r.hunger,80);assert.equal(r.energy,80);assert.equal(r.lastMeal,null);
 assert.equal(r.lastDrink,null);assert.equal(r.lastRest,null);
});
