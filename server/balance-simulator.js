import {RACIAL_BALANCE,starterStocks,racialFactor,productionFactor,travelDuration} from './racial-balance.js';
// Offline illustrative benchmark: fixed 2 founders, same rotation of roles, no database.
export function simulate(race,days=100){
 const stock=starterStocks(race), deficits={food:0,water:0},lost={food:0,water:0};
 let knowledge=0,explorationHours=0;
 for(let d=0;d<days;d++){
  const role=['wood','stone','food','water','knowledge'][d%5];
  if(role==='knowledge')knowledge+=productionFactor(race,'knowledge','savant');
  else stock[role]+= (role==='water'?12:role==='food'?6:4)*productionFactor(race,role,role==='food'?'chasseur':'');
  for(const [k,demand] of [['food',racialFactor(race,'foodNeed')],['water',.7*racialFactor(race,'waterNeed')]]){
   lost[k]+=Math.max(0,demand-stock[k]);stock[k]=Math.max(0,stock[k]-demand);if(stock[k]===0)deficits[k]++;
  }
  if(d%5===0)explorationHours+=travelDuration(race,360000)/3600000;
 }
 return {race,days,stock:Object.fromEntries(Object.entries(stock).map(([k,v])=>[k,Math.round(v*10)/10])),deficits,lost,knowledge:Math.round(knowledge*10)/10,explorationHours:Math.round(explorationHours*100)/100,buildMultiplier:racialFactor(race,'build')};
}
if(process.argv[1]?.endsWith('balance-simulator.js'))console.table(Object.keys(RACIAL_BALANCE).map(r=>{const x=simulate(r);return {race:r,food:x.stock.food,water:x.stock.water,foodShortageDays:x.deficits.food,waterShortageDays:x.deficits.water,knowledge:x.knowledge,explorationHours:x.explorationHours}}));
