// Décisions autonomes pures : aucune mission ne contourne les règles du serveur.
// Priorité aux pénuries, et jamais de mission si une ressource est déjà bien stockée.
export const INITIATIVE_RESOURCES=Object.freeze(['food','water','wood','stone']);
// Un seuil null/absent conserve le mode historique : 32 % de la capacité.
// Les objectifs explicites sont des quantités, jamais des pourcentages.
export function effectiveStockTargets(caps,configured=null,{maxRatio=.32}={}){
 const result={};
 for(const kind of INITIATIVE_RESOURCES){
  const cap=Number(caps?.[kind]||0);
  const requested=configured?.[kind];
  const goal=requested===undefined||requested===null?
   Math.floor(Math.max(0,cap)*maxRatio):Number(requested);
  result[kind]=Math.max(0,Math.min(Math.max(0,Math.floor(cap)),
   Number.isFinite(goal)?Math.floor(goal):0));
 }
 return result;
}
export function normalizeStockTargets(input,caps){
 if(!input||typeof input!=='object'||Array.isArray(input))return null;
 const result={};
 for(const kind of INITIATIVE_RESOURCES){
  const value=input[kind];
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)return null;
  const cap=Number(caps?.[kind]||0);
  if(value>Math.max(0,Math.floor(cap)))return null;
  result[kind]=value;
 }
 return result;
}
export function initiativeShortages(resources,caps,{maxRatio=.32,targets=null,netPerHour=null,horizonHours=2}={}){
 const planned=[];
 const goals=effectiveStockTargets(caps,targets,{maxRatio});
 for(const kind of INITIATIVE_RESOURCES){
  const cap=Number(caps?.[kind]||0),stock=Number(resources?.[kind]||0);
  if(!Number.isFinite(cap)||cap<=0||!Number.isFinite(stock))continue;
  const ratio=Math.max(0,stock)/cap;
  const rate=Number(netPerHour?.[kind]);
  const hasForecast=netPerHour!=null&&Number.isFinite(rate);
  const projected=hasForecast?
   Math.max(0,Math.min(cap,stock+rate*Math.max(0,Math.min(6,Number(horizonHours)||0)))):stock;
  if(projected>=goals[kind]||goals[kind]<=0)continue;
  // Une pénurie imminente de nourriture/eau prend le pas sur les matériaux.
  // Les seuils restent ceux du joueur, sans consommation supplémentaire.
  const importance=({food:0,water:1,wood:2,stone:3})[kind];
  const risk=goals[kind]>0?(goals[kind]-projected)/goals[kind]:0;
  planned.push({kind,ratio,importance,goal:goals[kind],missing:Math.max(0,goals[kind]-stock),
   projected:Math.round(projected*10)/10,netHour:hasForecast?rate:null,risk,
   anticipated:stock>=goals[kind]});
 }
 // Nourriture et eau sont vitales ; parmi elles, traiter l'urgence réelle,
 // puis les déficits prévus. Les matériaux restent derrière les besoins vitaux.
 return planned.sort((a,b)=>{
  const groupA=a.importance<2?0:1,groupB=b.importance<2?0:1;
  if(groupA!==groupB)return groupA-groupB;
  const first=(a.missing>0?0:1),second=(b.missing>0?0:1);
  if(first!==second)return first-second;
  if(first===0&&a.risk!==b.risk)return b.risk-a.risk;
  const etaA=stockRiskTiming(resources[a.kind],a.goal,a.netHour).toTargetHours;
  const etaB=stockRiskTiming(resources[b.kind],b.goal,b.netHour).toTargetHours;
  if(etaA!==etaB)return (etaA??Infinity)-(etaB??Infinity);
  return a.importance-b.importance;
 });
}
// Prévisions informatives : durée avant d'atteindre le seuil et avant épuisement.
// Null signifie que le stock ne décroît pas au rythme net actuellement observé.
export function stockRiskTiming(stock,goal,netPerHour){
 const current=Number(stock),target=Number(goal),net=Number(netPerHour);
 if(![current,target,net].every(Number.isFinite))return {toTargetHours:null,toEmptyHours:null};
 const toTargetHours=current<=target?0:net<0?(current-target)/-net:null;
 const toEmptyHours=current<=0?0:net<0?current/-net:null;
 const safe=n=>n===null?null:Math.round(Math.max(0,n)*100)/100;
 return {toTargetHours:safe(toTargetHours),toEmptyHours:safe(toEmptyHours)};
}
export function findInitiative({shortages=[],people=[],busyIds=[],tiles=[],matchesJob}={}){
 const busy=new Set(busyIds.map(String));
 for(const shortage of shortages){
  const workers=people.filter(p=>Number(p.age)>=16&&Number(p.health)>20&&
    Number(p.energy)>22&&Number(p.hunger)>18&&Number(p.thirst)>18&&
    !p.training_until_day&&!busy.has(String(p.id))&&
    (matchesJob?matchesJob(shortage.kind,p.job):p.job===({
      food:'cueilleur',water:'porteur d’eau',wood:'bûcheron',stone:'tailleur de pierre'
    })[shortage.kind]));
  if(!workers.length)continue;
  const target=tiles.find(tile=>tile.kind===shortage.kind&&Number(tile.available)>0&&!tile.occupied);
  if(target)return {kind:shortage.kind,personId:workers[0].id,x:target.x,y:target.y};
 }
 return null;
}
