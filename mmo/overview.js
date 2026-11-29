/* Metropolis Origins — aperçu du village, données lues dans le HUD existant. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const game=$("game"),overview=$("overview"),launch=$("overviewLauncher");
if(!game||!overview||!launch)return;
const close=()=>{overview.hidden=true;launch.setAttribute("aria-expanded","false")};
const text=id=>($(id)?.textContent||"").replace(/\s+/g," ").trim();
const numeric=s=>{const m=String(s).replace(/\s/g,"").match(/-?\d+(?:[.,]\d+)?/);return m?Number(m[0].replace(",",".")):null};
const stock=id=>{const t=text(id);if(!t||t.includes("—"))return {label:"…",n:null,max:null};const m=t.replace(/\s/g,"").match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);return {label:t,n:numeric(t),max:m?Number(m[2].replace(",",".")):null}};
const set=(id,value)=>{const e=$(id);if(e&&e.textContent!==String(value))e.textContent=value};
const escape=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function update(){
 if(game.hidden || overview.hidden)return;
 const food=stock("resFood"),water=stock("resWater"),pop=text("resPopulation"),activity=text("hudActivityCount");
 const builds=text("constructionSitesSummary"),work=text("workOrdersSummary");
 set("ovFood",food.label);set("ovWater",water.label);set("ovPop",pop||"…");set("ovActivity",activity||"0");
 const net=kind=>{
 const gain=numeric(document.querySelector('[data-resource-gain="'+kind+'"]')?.textContent||"");
 const cost=numeric(document.querySelector('[data-resource-cost="'+kind+'"]')?.textContent||"");
 return gain===null||cost===null?null:gain-cost;
 };
 const fmt=v=>v===null?"Production et consommation en cours de calcul":(v>=0?"+":"−")+Math.abs(Math.round(v*10)/10).toLocaleString("fr-FR")+" / h net";
 set("ovFoodRate",fmt(net("food")));set("ovWaterRate",fmt(net("water")));
 set("ovPopDetail",text("populationFree")||"Capacité du village");
 const buildClean=build.replace(/\s+/g," ").trim();
 set("ovBuild",!buildClean||/^(—|chargement)/i.test(buildClean)?"Voir les chantiers":buildClean.slice(0,115));
 set("ovWork",work&& !/calcul|synchronis/i.test(work)?work.slice(0,130):"Voir les missions en cours");
 const alerts=[];
 for(const [name,res,kind] of [["nourriture",food,"food"],["eau",water,"water"]]){
  const n=net(kind);
  if(res.n!==null&&res.max!==null&&res.max>0&&res.n/res.max<=.2) alerts.push("Stock de "+name+" faible : "+res.label+".");
  else if(n!==null&&n<0) alerts.push("La consommation de "+name+" dépasse la production ("+fmt(n)+").");
 }
 const pm=pop.replace(/\s/g,"").match(/^(\d+)\/(\d+)$/);
 if(pm&&Number(pm[1])>=Number(pm[2])&&Number(pm[2])>0)alerts.push("Tous les logements sont occupés. Prévoir des places supplémentaires.");
 const box=$("ovAlerts");
 if(box){const html=alerts.length?alerts.map(a=>'<div class="ov-alert"><span aria-hidden="true">⚠️</span><span>'+escape(a)+'</span></div>').join(""):'<div class="ov-alert ok"><span aria-hidden="true">✓</span><span>Aucune alerte calculable détectée dans les indicateurs actuels.</span></div>';if(box.innerHTML!==html)box.innerHTML=html}
}
function toggle(){overview.hidden=!overview.hidden;launch.setAttribute("aria-expanded",String(!overview.hidden));if(!overview.hidden)update()}
launch.addEventListener("click",toggle);
$("overviewClose")?.addEventListener("click",close);
overview.querySelectorAll("[data-overview-target]").forEach(b=>b.addEventListener("click",()=>{
 const target=b.dataset.overviewTarget;
 close();
 const nav=document.querySelector('[data-panel="'+target+'"]');
 if(nav){nav.click();return}
 if(target==="villagers")document.querySelector('.dock [data-panel="villagers"]')?.click();
}));
document.querySelectorAll(".dock button,.bottom [data-panel]").forEach(b=>b.addEventListener("click",()=>{if(!overview.hidden)close()}));
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!overview.hidden){e.stopPropagation();close();launch.focus()}});
setInterval(update,5000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)update()});
})();
