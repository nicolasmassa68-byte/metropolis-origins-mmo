// Calculs de simulation purs et testables. Aucune lecture/écriture en base.
// La facturation est effectuée exclusivement dans syncVillage (une fois par heure).
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const stat=(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback;
export function citizenFitForWork(person){
 return stat(person.age)<16?false:stat(person.health)>20&&stat(person.energy)>22&&
  stat(person.hunger)>18&&stat(person.thirst)>18;
}
// Production prévisible : la fatigue ou une pénurie affecte le rendement,
// sans créer de nouvelle consommation ou retirer le droit à son métier.
export function citizenWorkEfficiency(person){
 if(!citizenFitForWork(person))return 0;
 const values=['health','energy','hunger','thirst'].map(key=>stat(person[key],100));
 const weakest=Math.min(...values);
 if(weakest<35)return .65;
 if(weakest<50)return .8;
 if(weakest<65)return .9;
 return 1;
}
export function citizenDailyOutput(baseAmount,person){
 const amount=Math.max(0,stat(baseAmount));
 const efficiency=citizenWorkEfficiency(person);
 return efficiency>0&&amount>0?Math.max(1,Math.round(amount*efficiency)):0;
}
export function rationCoverage(due,shortage,stock){
 const owed=Math.max(0,stat(due));
 if(owed<=0)return stat(stock)>0?1:0;
 return clamp((owed-clamp(stat(shortage),0,owed))/owed,0,1);
}
export function advanceCitizenNeeds({
 person,elapsed,hydrationElapsed,foodCoverage,waterCoverage,
 dailyEnergy=0,dailyHealth=0,adverseWeather=false,familyAtHome=false,day
}){
 const days=clamp(Math.trunc(stat(elapsed)),0,14);
 const waterDays=clamp(Math.trunc(stat(hydrationElapsed)),0,days);
 const coveredFood=clamp(stat(foodCoverage),0,1);
 const coveredWater=clamp(stat(waterCoverage),0,1);
 const underRoof=Boolean(person.home_building_id);
 const unfit=stat(person.energy)<=32||stat(person.health)<=30;
 const resting=underRoof&&unfit;
 const hunger=clamp(Math.round(stat(person.hunger)+(5*coveredFood-13*(1-coveredFood))*days),0,100);
 const thirst=clamp(Math.round(stat(person.thirst)+(5*coveredWater-10*(1-coveredWater))*waterDays),0,100);
 const drain=stat(person.age)<16||person.job==='sans métier'||unfit?0:3;
 let energy=clamp(stat(person.energy)+((underRoof?4:-2)+stat(dailyEnergy)+(resting?5:0)-drain+(underRoof&&familyAtHome?1:0))*days,0,100);
 if(adverseWeather&&!underRoof)energy=Math.max(0,energy-2*days);
 const healthy=hunger>=25&&thirst>=25&&energy>=20;
 const health=clamp(stat(person.health)+(healthy?2+stat(dailyHealth):-4)*days,0,100);
 const currentDay=Math.trunc(stat(day));
 return {hunger,thirst,energy,health,resting,
  lastMeal:days>0&&coveredFood>=.5?currentDay:null,
  lastDrink:waterDays>0&&coveredWater>=.5?currentDay:null,
  lastRest:days>0&&underRoof?currentDay:null};
}
