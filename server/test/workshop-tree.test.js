import test from 'node:test';
import assert from 'node:assert/strict';
import {EXTENDED_TECHS} from '../workshop-extended.js';

// IDs historiques stables : les découvertes enregistrées avant V61 doivent rester utilisables.
const base={
 stone_tools:1,basketry:1,pottery:1,herbalism:1,carpentry:2,masonry:2,
 irrigation:2,animal_care:2,writing:2,aqueducts:3,rotation:3,
 advanced_tools:3,archives:3,healing:3
};
test('26 additions keep the 14 historical technologies intact',()=>{
 assert.equal(EXTENDED_TECHS.length,26);
 const ids=EXTENDED_TECHS.map(t=>t.id);
 assert.equal(new Set(ids).size,26);
 for(const id of ids)assert.equal(Object.hasOwn(base,id),false);
});
test('all unlocks have earlier and existing prerequisites',()=>{
 const tiers={...base,...Object.fromEntries(EXTENDED_TECHS.map(t=>[t.id,t.tier]))};
 for(const technology of EXTENDED_TECHS){
  assert.ok(Number.isInteger(technology.tier)&&technology.tier>=2&&technology.tier<=5);
  assert.ok(technology.requires.length>0,technology.id+' must have a prerequisite');
  for(const id of technology.requires){
   assert.ok(id in tiers,technology.id+' has missing dependency '+id);
   assert.ok(tiers[id]<technology.tier,technology.id+' has an invalid tier for '+id);
  }
 }
});
test('all technologies have well-formed costs, effects and stable IDs',()=>{
 for(const tech of EXTENDED_TECHS){
  assert.match(tech.id,/^[a-z][a-z0-9_]*$/);
  assert.ok(tech.name.length>=5&&tech.description.length>=10&&tech.effect.length>=10);
  assert.ok(tech.minutes>0&&tech.minutes<=30);
  assert.ok(tech.cost.knowledge>0);
  for(const [key,value] of Object.entries(tech.cost)){
   assert.ok(['knowledge','wood','stone','food'].includes(key));
   assert.ok(Number.isInteger(value)&&value>=0);
  }
 }
});
