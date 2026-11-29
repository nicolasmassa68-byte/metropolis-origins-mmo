import test from 'node:test';
import assert from 'node:assert/strict';
import {EXTENDED_TECHS} from '../workshop-extended.js';
import {BUILDING_RESEARCH,JOB_RESEARCH,ERAS,civilizationProgress,researchRequirement,describeUnlocks} from '../civilization-progression.js';
const BASE=['stone_tools','basketry','pottery','herbalism','carpentry','masonry','irrigation','animal_care','writing','aqueducts','rotation','advanced_tools','archives','healing'];
const known=new Set([...BASE,...EXTENDED_TECHS.map(t=>t.id)]);
test('every building and profession unlock points to an existing research',()=>{
 for(const id of Object.values({...BUILDING_RESEARCH,...JOB_RESEARCH}))assert.ok(known.has(id),id);
});
test('eras progress in order and never skip an unmet milestone',()=>{
 const first=civilizationProgress([]);
 assert.equal(first.current.id,'stone_age');
 assert.equal(first.next.id,'neolithic');
 assert.equal(civilizationProgress(['stone_tools','basketry','pottery']).current.id,'neolithic');
 assert.equal(civilizationProgress([...BASE,'trade_routes']).current.id,'early_civilization');
 assert.equal(civilizationProgress([...BASE]).current.id,'organized_villages');
});
test('a research can unlock buildings and professions and missing techs are reported',()=>{
 assert.ok(describeUnlocks('pottery').buildings.includes('reservoir'));
 assert.ok(describeUnlocks('fishing_nets').jobs.includes('pêcheur'));
 assert.equal(researchRequirement('sawmill',[],BUILDING_RESEARCH),'carpentry');
 assert.equal(researchRequirement('sawmill',['carpentry'],BUILDING_RESEARCH),null);
 assert.equal(researchRequirement('hut',[],BUILDING_RESEARCH),null);
});
test('eras have unique IDs and known requirements',()=>{
 assert.equal(new Set(ERAS.map(e=>e.id)).size,ERAS.length);
 for(const era of ERAS)for(const id of era.requires)assert.ok(known.has(id),id);
});
