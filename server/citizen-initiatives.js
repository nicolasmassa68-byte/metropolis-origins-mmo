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
export function initiativeShortages(resources,caps,{maxRatio=.32,targets=null}={}){
 const planned=[];
 const goals=effectiveStockTargets(caps,targets,{maxRatio});
 for(const kind of INITIATIVE_RESOURCES){
  const cap=Number(caps?.[kind]||0),stock=Number(resources?.[kind]||0);
  if(!Number.isFinite(cap)||cap<=0||!Number.isFinite(stock))continue;
  const ratio=Math.max(0,stock)/cap;
  if(stock>=goals[kind]||goals[kind]<=0)continue;
  // La faim et la soif sont traitées en priorité, puis les matériaux.
  const importance=({food:0,water:1,wood:2,stone:3})[kind];
  planned.push({kind,ratio,importance,goal:goals[kind],missing:goals[kind]-stock});
 }
 return planned.sort((a,b)=>a.importance-b.importance||a.ratio-b.ratio);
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
