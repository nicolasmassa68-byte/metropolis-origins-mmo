import test from 'node:test';
import assert from 'node:assert/strict';
import {
  expeditionOutcome, expeditionReport, expeditionRoll, storableReward, travelerRate
} from '../expedition-reports.js';

test('founding expeditions have diverse, mutually exclusive outcomes', () => {
  const outcomes = {};
  for (let roll = 0; roll < 100; roll++) {
    const kind = expeditionOutcome(roll, travelerRate(2), true);
    outcomes[kind] = (outcomes[kind] || 0) + 1;
  }
  assert.deepEqual(outcomes, {
    traveler:16, wildlife:20, plants:13, rations:10, wood:9, stone:6, knowledge:5, empty:21
  });
  assert.equal(travelerRate(8),11);
  assert.equal(travelerRate(14),7);
  assert.equal(travelerRate(20),4);
  assert.equal(travelerRate(30),0);
  assert.equal(travelerRate(2,2),20);
});

test('a trip without eligible encounters can still yield loot or an empty report', () => {
  assert.equal(expeditionOutcome(0,0,false),'plants');
  assert.equal(expeditionOutcome(42,0,false),'knowledge');
  assert.equal(expeditionOutcome(43,0,false),'empty');
  const trip = {id:'123456789012345',x:1000,y:1500};
  assert.deepEqual(expeditionRoll(trip),expeditionRoll({...trip}));
  assert.notDeepEqual(expeditionRoll(trip),expeditionRoll({...trip, id:'123456789012346'}));
});

test('reports carry short discoveries and reward only available storage', () => {
  const plants = expeditionReport({kind:'plants',variant:0,quantity:255,maritime:true});
  assert.equal(plants.title,'Récolte d’algues');
  assert.equal(plants.resource,'food');
  assert.equal(plants.found,5);
  assert.equal(storableReward(plants.found,98,100),2);
  assert.equal(storableReward(plants.found,101,100),0);
  assert.equal(storableReward(plants.found,90,100),5);
  assert.equal(expeditionReport({kind:'empty',variant:0}).resource,undefined);
  assert.equal(expeditionReport({kind:'traveler',newcomer:{name:'Mira'}}).encounter,'Mira');
  assert.equal(expeditionReport({kind:'wildlife',wildlife:{species:'lapin'}}).encounter,'lapin');
});
