import test from 'node:test';
import assert from 'node:assert/strict';
import {RACIAL_TECHS,racialCatalog,canResearchRacial,applyRacialBonuses} from '../racial-techs.js';
const races=['human','dwarf','elf','dragon','orc','fairy','troll','tree','toad','mermaid','centaur','naga','penguin','golem','ant','myconid'];
const fresh=()=>({storageCaps:{wood:160,stone:120,food:100,knowledge:80,water:144},storageCap:160,workerBonus:{},dailyHealth:0,dailyEnergy:0,cropYieldBonus:0});
test('240 unique racial technologies, 15 per people and 3 branches of 5 levels',()=>{
 assert.equal(RACIAL_TECHS.length,240);
 assert.equal(new Set(RACIAL_TECHS.map(t=>t.id)).size,240);
 for(const race of races){const list=racialCatalog(RACIAL_TECHS,race);assert.equal(list.length,15);assert.equal(new Set(list.map(t=>t.branch)).size,3);
  for(let tier=1;tier<=5;tier++)assert.equal(list.filter(t=>t.tier===tier).length,3);
  for(const t of list){assert.ok(t.id.length<=40);assert.ok(t.requires.filter(x=>x.startsWith('racial_')).every(id=>list.some(p=>p.id===id&&p.tier<t.tier)));}}
});
test('racial research access is server-authorized',()=>{
 for(const t of RACIAL_TECHS)for(const race of races)assert.equal(canResearchRacial(t,race),t.race===race);
 assert.equal(canResearchRacial({id:'stone_tools'},'toad'),true);
});
test('each completed technology has a real effect, unknown IDs do not',()=>{
 for(const t of RACIAL_TECHS)assert.notDeepEqual(applyRacialBonuses(fresh(),new Set([t.id])),fresh(),t.id);
 assert.deepEqual(applyRacialBonuses(fresh(),new Set(['missing'])),fresh());
});
test('toad fishing and water bonuses stack and affect only completed research',()=>{
 const b=applyRacialBonuses(fresh(),new Set(['racial_toad_1_2','racial_toad_1_4','racial_toad_2_1']));
 assert.equal(b.workerBonus.fisher,2);assert.equal(b.storageCaps.water,174);assert.equal(b.workerBonus.cultural,undefined);
});
