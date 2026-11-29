import test from 'node:test';
import assert from 'node:assert/strict';
import {CART_COST,CART_CAPACITY,FOOT_CAPACITY,MAX_CARTS,
 caravanCapacity,cartTravelDuration,validCargo} from '../caravan-carts.js';

test('carts enlarge caravan cargo without changing legacy walking limit',()=>{
 assert.equal(caravanCapacity(false),50);
 assert.equal(caravanCapacity(true),150);
 assert.equal(CART_CAPACITY,150);
 assert.equal(FOOT_CAPACITY,50);
 assert.equal(MAX_CARTS,4);
 assert.deepEqual(CART_COST,{wood:55,stone:18});
 assert.equal(validCargo(100,{cart:false}),false);
 assert.equal(validCargo(100,{cart:true}),true);
 assert.equal(validCargo(151,{cart:true}),false);
 assert.equal(validCargo(0,{cart:true}),false);
 assert.equal(validCargo(0,{cart:true,requested:true}),true);
 assert.equal(validCargo(1.5,{cart:true}),false);
});
test('horse alone is faster than a horse-drawn cart, both faster than walking',()=>{
 assert.equal(cartTravelDuration(600000),600000);
 assert.equal(cartTravelDuration(600000,{horse:true}),390000);
 assert.equal(cartTravelDuration(600000,{horse:true,cart:true}),450000);
 assert.equal(cartTravelDuration(600000,{horse:true,cart:true})>cartTravelDuration(600000,{horse:true}),true);
});
test('travel duration has a one minute minimum even for short journeys',()=>{
 assert.equal(cartTravelDuration(60000,{horse:true,cart:true}),60000);
});
