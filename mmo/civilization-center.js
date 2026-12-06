/* METROPOLIS ORIGINS V60 — centre de gestion sans dépendance serveur.
   Lecture du HUD existant, accès aux panneaux existants et filtres locaux. */
(()=>{
'use strict';
const byId=id=>document.getElementById(id);
const sections=[
 {id:'actions',cat:'territoire',icon:'🧭',name:'Exploration',desc:'Expéditions, éclaireurs et missions'},
 {id:'construction',cat:'ville',icon:'🏛️',name:'Constructions',desc:'Catalogue, chantiers et améliorations'},
 {id:'buildingDetailsPanel',cat:'ville',icon:'🏠',name:'Bâtiments',desc:'Fiches des bâtiments sélectionnés'},
 {id:'villagers',cat:'population',icon:'👥',name:'Habitants',desc:'Métiers, besoins, énergie et expérience'},
 {id:'familyPanel',cat:'population',icon:'🌳',name:'Familles',desc:'Naissances et généalogie'},
 {id:'animalsPanel',cat:'production',icon:'🐖',name:'Élevage',desc:'Enclos, animaux et reproduction'},
 {id:'farmPanel',cat:'production',icon:'🌾',name:'Champs',desc:'Semis, cultures et récoltes'},
 {id:'workshopPanel',cat:'science',icon:'🔬',name:'Recherches',desc:'Atelier et progression technologique'},
 {id:'tradePanel',cat:'territoire',icon:'📦',name:'Commerce et dons',desc:'Échanges entre joueurs'},
 {id:'statisticsPanel',cat:'gestion',icon:'📊',name:'Statistiques',desc:'Production, consommation et tendances'},
 {id:'eventsPanel',cat:'gestion',icon:'📜',name:'Notifications',desc:'Alertes et rencontres du village'},
 {id:'settingsPanel',cat:'gestion',icon:'⚙️',name:'Options',desc:'Graphismes et compte'},
 {id:'startTutorial',cat:'gestion',icon:'❔',name:'Guide de départ',desc:'Revoir les six étapes du tutoriel'}
];
const tabs=[
 {id:'all',label:'Tout'},
 {id:'ville',label:'🏛️ Ville'},
 {id:'population',label:'👥 Population'},
 {id:'production',label:'🌾 Production'},
 {id:'science',label:'🔬 Sciences'},
 {id:'territoire',label:'🧭 Monde'},
 {id:'gestion',label:'📊 Gestion'}
];
const constructionCategories={
 all:'Tout',habitat:'Habitations',production:'Production',stockage:'Stockage',artisanat:'Artisanat',defense:'Défense',transport:'Transport'
};
const buildToCategory={
 hut:'habitat',fire:'habitat',farm:'production',gather:'production',quarry:'production',sawmill:'production',
 rabbit_trap:'production',pen:'production',store:'stockage',reservoir:'stockage',work:'artisanat',
 palisade:'defense',guard:'defense',barracks:'defense',port:'transport'
};
const state={tab:'all',query:'',open:false,alerts:0};
function el(tag,cls,text){const item=document.createElement(tag);if(cls)item.className=cls;if(text!==undefined)item.textContent=text;return item}
function text(id){return (byId(id)?.textContent||'').trim().replace(/\s+/g,' ')}
function parsedStock(id){
 const value=text(id);
 if(!value||value.includes('—'))return null;
 const matches=value.replace(/\s/g,'').match(/(-?\d+(?:[.,]\d+)?)(?:\/(-?\d+(?:[.,]\d+)?))?/);
 return matches?{quantity:Number(matches[1].replace(',','.')),max:matches[2]!==undefined?Number(matches[2].replace(',','.')):null,label:value}:null;
}
function numeric(textValue){const v=String(textValue||'').replace(/\s/g,'').match(/\d+(?:[.,]\d+)?/);return v?Number(v[0].replace(',','.')):null}
function net(kind){
 const gains=numeric(document.querySelector('[data-resource-gain="'+kind+'"]')?.textContent);
 const costs=numeric(document.querySelector('[data-resource-cost="'+kind+'"]')?.textContent);
 return gains===null||costs===null?null:gains-costs;
}
function fmt(v){return (v>=0?'+':'−')+Math.abs(Math.round(v*10)/10).toLocaleString('fr-FR')+'/h'}
function root(){return byId('moHub')}
function button(label,cls=''){const b=el('button',cls,label);b.type='button';return b}
function openPanel(id){
 closeHub();
 if(id==='startTutorial'){window.dispatchEvent(new Event('mo:tutorial-open'));return;}
 if(id==='buildingDetailsPanel'&&!document.querySelector('#buildingDetailsPanel.active')){
  const btn=document.querySelector('[data-panel="construction"]');if(btn)btn.click();
  return;
 }
 const source=document.querySelector('[data-panel="'+id+'"]');
 if(source){source.click();return}
 const fallback=document.querySelector('.bottom .panel#'+id);
 if(fallback){
  document.querySelectorAll('.bottom .panel').forEach(p=>p.classList.toggle('active',p===fallback));
  document.querySelectorAll('[data-panel]').forEach(p=>p.classList.toggle('active',p.dataset.panel===id));
  byId('game')?.classList.add('sheet-open');
  byId('game')?.classList.toggle('construction-open',id==='construction');
 }
}
function closeHub(){state.open=false;root().hidden=true;const launch=byId('moHubLaunch');launch.setAttribute('aria-expanded','false')}
function openHub(){state.open=true;root().hidden=false;byId('moHubLaunch').setAttribute('aria-expanded','true');updateMetrics();renderLinks();renderAlerts()}
function createHub(){
 const game=byId('game');if(!game||byId('moHub'))return;
 const launch=button('🏛️ Gestion','mo-hub-launch');launch.id='moHubLaunch';launch.setAttribute('aria-controls','moHub');launch.setAttribute('aria-expanded','false');
 const pill=el('span','mo-hub-badge');pill.id='moHubCount';pill.hidden=true;launch.append(pill);launch.addEventListener('click',()=>state.open?closeHub():openHub());game.append(launch);
 const panel=el('section');panel.id='moHub';panel.hidden=true;panel.setAttribute('aria-label','Centre de gestion de la civilisation');
 panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','false');
 const header=el('header','mo-header');
 const title=el('div');title.append(el('span','mo-kicker','Civilisation · Centre de gestion'),el('h2','', 'Ma tribu'),el('p','mo-intro','Tout ton village, ses besoins et ses métiers au même endroit.'));
 const close=button('✕');close.id='moHubClose';close.setAttribute('aria-label','Fermer le centre de gestion');close.addEventListener('click',closeHub);
 header.append(title,close);panel.append(header);
 const searchWrap=el('div','mo-search-wrap');searchWrap.append(el('span','mo-search-icon','⌕'));
 const search=el('input');search.id='moHubSearch';search.type='search';search.placeholder='Rechercher un menu, un métier, une activité…';search.setAttribute('aria-label','Rechercher un menu');
 search.addEventListener('input',()=>{state.query=search.value.trim().toLocaleLowerCase('fr');renderLinks()});
 searchWrap.append(search);panel.append(searchWrap);
 const tabsHolder=el('div','mo-tabs');tabsHolder.setAttribute('role','tablist');tabs.forEach(t=>{
  const b=button(t.label,'mo-tab');b.dataset.hubTab=t.id;b.setAttribute('role','tab');b.setAttribute('aria-selected',String(t.id==='all'));
  b.addEventListener('click',()=>{state.tab=t.id;tabsHolder.querySelectorAll('button').forEach(x=>x.setAttribute('aria-selected',String(x===b)));renderLinks()});tabsHolder.append(b);
 });panel.append(tabsHolder);
 const metricsTitle=el('div','mo-heading','📈 État du village');panel.append(metricsTitle);
 const metrics=el('div','mo-overview-grid');metrics.id='moHubMetrics';panel.append(metrics);
 const alertsTitle=el('div','mo-heading','🔔 À surveiller');panel.append(alertsTitle);
 const alerts=el('div','mo-alerts');alerts.id='moHubAlerts';panel.append(alerts);
 const linksTitle=el('div','mo-heading','🧭 Accès rapide');linksTitle.id='moLinksTitle';panel.append(linksTitle);
 const quick=el('div','mo-quick-grid');quick.id='moHubLinks';panel.append(quick);
 panel.append(el('p','mo-footer','Les indicateurs utilisent les données déjà disponibles dans le jeu. Les raccourcis ouvrent les fonctionnalités existantes ; aucune sauvegarde n’est modifiée par ce panneau.'));
 game.append(panel);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.open){e.stopPropagation();closeHub();launch.focus()}});
 document.querySelectorAll('.dock button,.bottom [data-panel],.bottom .close-panel').forEach(b=>b.addEventListener('click',()=>{if(state.open)closeHub()}));
}
function renderLinks(){
 const target=byId('moHubLinks');if(!target)return;target.replaceChildren();
 const term=state.query;
 const visible=sections.filter(s=>(state.tab==='all'||state.tab===s.cat)&&(!term||[s.name,s.desc,s.cat].some(x=>x.toLocaleLowerCase('fr').includes(term))));
 for(const item of visible){
  const card=button('','mo-quick');card.setAttribute('aria-label','Ouvrir '+item.name);
  card.append(el('span','mo-quick-icon',item.icon));
  const content=el('div');content.append(el('strong','',item.name),el('small','',item.desc));card.append(content);
  card.addEventListener('click',()=>openPanel(item.id));target.append(card);
 }
 if(!visible.length)target.append(el('div','mo-no-results','Aucun menu trouvé. Essaie un autre mot.'));
}
function metric(icon,title,value,detail){
 const div=el('div','mo-metric');div.append(el('small','',icon+' '+title),el('strong','',value),el('span','',detail));return div
}
function updateMetrics(){
 const area=byId('moHubMetrics');if(!area)return;
 const food=parsedStock('resFood'),water=parsedStock('resWater'),population=text('resPopulation');
 const activities=text('hudActivityCount')||'0';
 area.replaceChildren(
  metric('🍎','Nourriture',food?.label||'—',net('food')===null?'Calcul en cours':fmt(net('food'))+' net'),
  metric('💧','Eau',water?.label||'—',net('water')===null?'Calcul en cours':fmt(net('water'))+' net'),
  metric('👥','Population',population||'—',text('populationFree')||'Logements'),
  metric('⏳','Activités',activities,'Actions en cours')
 );
}
function renderAlerts(){
 const area=byId('moHubAlerts'),badge=byId('moHubCount');if(!area)return;
 const warnings=[];
 for(const item of [{kind:'food',name:'nourriture',id:'resFood'},{kind:'water',name:'eau',id:'resWater'}]){
  const stock=parsedStock(item.id),rate=net(item.kind);
  if(stock&&stock.quantity<=0)warnings.push('Plus de '+item.name+' en réserve : vérifie la production.');
  else if(stock?.max>0&&stock.quantity/stock.max<=.2)warnings.push('Réserves de '+item.name+' faibles ('+stock.label+').');
  if(rate!==null&&rate<0)warnings.push('La consommation de '+item.name+' dépasse la production ('+fmt(rate)+').');
 }
 const pop=text('resPopulation').replace(/\s/g,'').match(/^(\d+)\/(\d+)$/);
 if(pop&&Number(pop[2])>0&&Number(pop[1])>=Number(pop[2]))warnings.push('Logements complets : construis de nouvelles habitations.');
 state.alerts=warnings.length;
 if(badge){badge.hidden=!warnings.length;badge.textContent=String(warnings.length)}
 area.replaceChildren();
 if(!warnings.length)area.append(el('div','mo-alert ok','✓ Aucun problème détecté par les indicateurs disponibles.'));
 else warnings.forEach(w=>area.append(el('div','mo-alert','⚠️ '+w)));
}
function setupConstructionFilters(){
 const panel=byId('construction'),modeTools=byId('modeTools');if(!panel||!modeTools||byId('moCatalogSearch'))return;
 const title=el('div','construction-section-heading','🔎 Trouver un bâtiment');
 const search=el('input','mo-catalog-search');search.id='moCatalogSearch';search.type='search';search.placeholder='Rechercher un bâtiment…';search.setAttribute('aria-label','Rechercher dans les constructions');
 const filters=el('div','mo-catalog-filters');
 let active='all';
 const noResults=el('p','mo-catalog-empty','Aucun bâtiment pour ce filtre.');noResults.hidden=true;
 const apply=()=>{
  const q=search.value.trim().toLocaleLowerCase('fr');let found=0;
  modeTools.querySelectorAll('.build-tile').forEach(tile=>{
   const kind=tile.querySelector('[data-mode]')?.dataset.mode||'';
   const haystack=tile.textContent.toLocaleLowerCase('fr');
   const show=(active==='all'||buildToCategory[kind]===active)&&(!q||haystack.includes(q));
   tile.hidden=!show;if(show)found++;
  });noResults.hidden=found>0;
 };
 search.addEventListener('input',apply);
 Object.entries(constructionCategories).forEach(([id,name])=>{
  const b=button(name,'mo-catalog-filter');b.setAttribute('aria-pressed',String(id==='all'));
  b.addEventListener('click',()=>{active=id;filters.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));apply()});
  filters.append(b);
 });
 modeTools.before(title,search,filters);modeTools.after(noResults);
 apply();
}
function setupCitizensSearch(){
 const panel=byId('villagers'),people=byId('people');if(!panel||!people||byId('moCitizenSearch'))return;
 const search=el('input','mo-citizen-search');search.id='moCitizenSearch';search.type='search';search.placeholder='🔎 Rechercher un habitant ou un métier…';search.setAttribute('aria-label','Rechercher un habitant');
 people.before(search);
 const apply=()=>{const q=search.value.trim().toLocaleLowerCase('fr');people.querySelectorAll('.person').forEach(p=>p.hidden=Boolean(q&&!p.textContent.toLocaleLowerCase('fr').includes(q)))};
 search.addEventListener('input',apply);
 const obs=new MutationObserver(()=>{if(search.value)apply()});obs.observe(people,{childList:true});
}
function start(){
 if(!byId('game'))return;
 setupConstructionFilters();setupCitizensSearch();
 window.setInterval(()=>{if(!document.hidden){renderAlerts();if(state.open)updateMetrics()}},10000);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
