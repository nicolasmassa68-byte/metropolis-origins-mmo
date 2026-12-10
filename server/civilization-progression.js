// V62 — Progression historique additive. Les identifiants de recherches restent immuables.
// Les bâtiments et métiers déjà possédés ne sont ni effacés ni rétroactivement supprimés.
export const BUILDING_RESEARCH=Object.freeze({
 library:'writing',farm:'basketry',store:'pottery',reservoir:'pottery',sawmill:'carpentry',
 quarry:'masonry',pen:'animal_care',palisade:'masonry',guard:'advanced_tools',
 port:'fishing_nets'
});
export const JOB_RESEARCH=Object.freeze({
 'tailleur de pierre':'stone_tools','porteur d’eau':'pottery',
 'éleveur':'animal_care','pêcheur':'fishing_nets'
});
export const ERAS=Object.freeze([
 {id:'stone_age',name:'Âge de pierre',icon:'🪨',requires:[]},
 {id:'neolithic',name:'Néolithique',icon:'🌾',requires:['basketry','pottery','stone_tools']},
 {id:'organized_villages',name:'Villages organisés',icon:'🏘️',requires:['carpentry','masonry','animal_care','writing']},
 {id:'early_civilization',name:'Premières civilisations',icon:'🏛️',requires:['advanced_tools','archives','irrigation','trade_routes']}
]);
export function civilizationProgress(researched){
 const known=new Set(researched||[]);
 let era=ERAS[0];
 for(const item of ERAS)if(item.requires.every(id=>known.has(id)))era=item;
 const index=ERAS.findIndex(item=>item.id===era.id);
 const next=ERAS[index+1]||null;
 return {current:era,next:next?{...next,missing:next.requires.filter(id=>!known.has(id))}:null};
}
export function researchRequirement(kind,known,mapping){
 const techId=mapping[kind];
 return techId&&!new Set(known||[]).has(techId)?techId:null;
}
export function describeUnlocks(id){
 const buildings=Object.keys(BUILDING_RESEARCH).filter(k=>BUILDING_RESEARCH[k]===id);
 const jobs=Object.keys(JOB_RESEARCH).filter(k=>JOB_RESEARCH[k]===id);
 const eras=ERAS.slice(1).filter(e=>e.requires.includes(id)).map(e=>e.name);
 return {buildings,jobs,eras};
}
