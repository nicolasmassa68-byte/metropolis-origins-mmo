import test from 'node:test';
import assert from 'node:assert/strict';
import {planHousingAssignments} from '../housing-allocation.js';

test('places homeless citizen into an existing free hut without moving occupants',()=>{
 const assignments=planHousingAssignments({
  huts:[{id:1,capacity:4,occupied:3},{id:2,capacity:3,occupied:1}],
  people:[{id:1,age:30,home_building_id:1},{id:2,age:25,home_building_id:1},
   {id:3,age:20,home_building_id:1},{id:4,age:18,home_building_id:null}]
 });
 assert.deepEqual(assignments,[{personId:4,homeId:'1'}]);
});

test('keeps homeless partners together when a hut has two places',()=>{
 const assignments=planHousingAssignments({
  huts:[{id:1,capacity:3,occupied:2},{id:2,capacity:3,occupied:0}],
  people:[{id:11,age:25,home_building_id:null},{id:12,age:26,home_building_id:null}],
  couples:[{mother_id:11,father_id:12}]
 });
 assert.deepEqual(assignments,[{personId:11,homeId:'2'},{personId:12,homeId:'2'}]);
});

test('prefers the home of a child’s existing parent',()=>{
 const assignments=planHousingAssignments({
  huts:[{id:1,capacity:4,occupied:1},{id:2,capacity:3,occupied:2}],
  people:[{id:9,age:35,home_building_id:1},{id:10,age:9,home_building_id:null,mother_id:9}]
 });
 assert.deepEqual(assignments,[{personId:10,homeId:'1'}]);
});

test('does not rehouse citizens who explicitly chose no home',()=>{
 const assignments=planHousingAssignments({
  huts:[{id:1,capacity:7,occupied:0}],
  people:[{id:2,age:25,home_building_id:null,housing_auto_opt_out:true}]
 });
 assert.deepEqual(assignments,[]);
});

test('no overbooking and no reassignment of already housed residents',()=>{
 const assignments=planHousingAssignments({
  huts:[{id:1,capacity:3,occupied:2},{id:2,capacity:4,occupied:4}],
  people:[{id:4,age:30,home_building_id:1},{id:5,age:31,home_building_id:null},
   {id:6,age:28,home_building_id:null}]
 });
 assert.equal(assignments.length,1);
 assert.equal(assignments[0].homeId,'1');
});

test('groups a homeless single parent with their child if two beds are free',()=>{
 const assignments=planHousingAssignments({
  huts:[{id:1,capacity:3,occupied:2},{id:2,capacity:3,occupied:0}],
  people:[{id:21,age:30,home_building_id:null},{id:22,age:7,home_building_id:null,mother_id:21}]
 });
 assert.deepEqual(assignments,[{personId:21,homeId:'2'},{personId:22,homeId:'2'}]);
});
