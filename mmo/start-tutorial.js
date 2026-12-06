/* Tutoriel interactif : état et récompenses fournis par le serveur. */
(()=>{
'use strict';
const steps=[
 ['welcome','🏠','Bienvenue, chef de tribu !','Voici ton village. Les ressources en haut servent à nourrir tes habitants et à construire.','10 nourriture','#dockHome'],
 ['people','👥','Fais connaissance','Ouvre Habitants et touche un personnage. Tu peux voir son métier, sa santé et ses missions.','12 savoir + 4 pierres','[data-panel="villagers"]'],
 ['water','💧','De l’eau pour tout le monde','Ouvre Habitants, choisis un adulte libre puis le petit bouton Eau (ou Corail). Attends son retour. Si le réservoir est plein, attends que tes habitants boivent.','25 eau ou corail','[data-panel="villagers"]'],
 ['explore','🧭','Pars à l’aventure !','Choisis ton explorateur dans Habitants puis Explorer une parcelle proche. Attends son retour : un voyageur bûcheron veut rejoindre ton village !','Un nouveau bûcheron','[data-panel="villagers"]'],
 ['wood','🪓','Coupe du bois','Choisis ton bûcheron puis son action spécialisée pour couper du bois. Attends son retour.','25 bois','[data-panel="villagers"]'],
 ['stone','🪨','Trouve des pierres','Choisis un adulte libre et appuie sur Pierre dans les récoltes basiques. Attends son retour.','20 pierres','[data-panel="villagers"]'],
 ['hut','🔨','Construis une maison','Ouvre Construire, choisis une Hutte, place-la sur une case libre et confirme. Attends la fin du chantier.','30 bois','[data-panel="construction"]'],
 ['housing','🛏️','Un toit pour ton nouvel ami','Ouvre Habitants, choisis ton nouveau bûcheron et utilise Changer logement si aucun logement ne lui a été attribué automatiquement.','20 nourriture','[data-panel="villagers"]'],
 ['food','🍎','À table !','Choisis un adulte libre et lance une récolte de plantes. Attends son retour au village.','25 nourriture','[data-panel="villagers"]'],
 ['pottery','🏺','Apprends à mieux récolter l’eau','Ouvre Recherches, trouve Poterie et récipients et lance la recherche avec ton savant. Coût : 12 savoir et 4 pierres.','20 savoir','#civilizationResearchShortcut'],
 ['training','🎓','Forme un porteur d’eau','Choisis un adulte libre. En bas de sa fiche, change son métier en Porteur d’eau. Attends la fin de sa formation.','15 nourriture','[data-panel="villagers"]'],
 ['specialwater','🏆','Deviens un chef confirmé','Envoie ton porteur d’eau avec son action spécialisée. Il rapporte davantage qu’un débutant. Attends son retour.','25 bois + 25 pierres + 15 savoir','[data-panel="villagers"]']
];
let owner=null,state=null,opened=false,busy=false,seen=false,notice='',timer=null;
const $=id=>document.getElementById(id);
function el(tag,txt,cls){const node=document.createElement(tag);if(txt!=null)node.textContent=txt;if(cls)node.className=cls;return node}
function button(txt,fn,cls){const b=el('button',txt,cls);b.type='button';b.onclick=fn;return b}
function bridge(path,method='GET',body){return new Promise((resolve,reject)=>{let handled=false;window.dispatchEvent(new CustomEvent('mo:tutorial-api',{detail:{path,method,body,resolve:v=>{handled=true;resolve(v)},reject:e=>{handled=true;reject(e)},accept:()=>{handled=true}}}));if(!handled)reject(Error('Connexion au jeu indisponible. Recharge la page.'))})}
function close(){opened=false;$('moTutorialOverlay')?.remove()}
function launch(){opened=true;render();refresh()}
function guide(selector){close();const target=document.querySelector(selector);if(!target)return;target.style.outline='3px solid #ffdc84';target.style.outlineOffset='2px';setTimeout(()=>{target.style.outline='';target.style.outlineOffset=''},3500);target.click()}
function launcher(){const game=$('game');if(!game)return;let b=$('moTutorialLaunch');if(!b){b=button('📖 Missions',launch,'mo-tutorial-launch');b.id='moTutorialLaunch';b.style.bottom='calc(82px + env(safe-area-inset-bottom))';game.append(b)}b.hidden=Boolean(state?.disabled);b.textContent=state?.current?(state.ready?'🎁 Mission prête !':'📖 Missions '+state.claimed.length+'/'+steps.length):'📖 Guide';}
function render(){
 launcher();if(!opened||$('game')?.hidden)return;
 let layer=$('moTutorialOverlay');if(!layer){layer=el('div',null,'mo-tutorial-overlay');layer.id='moTutorialOverlay';layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');$('game').append(layer)}
 layer.replaceChildren();const card=el('section',null,'mo-tutorial-card');layer.append(card);
 const header=el('div',null,'mo-tutorial-header');header.append(el('small','GUIDE DE DÉPART'),button('✕',close,'mo-tutorial-x'));card.append(header);
 if(!state||state.disabled){card.append(el('p',notice||'Chargement des missions…'));return}
 const progress=el('div',null,'mo-tutorial-progress');steps.forEach(s=>progress.append(el('span',null,state.claimed.includes(s[0])?'current':'')));card.append(progress);
 const item=steps.find(s=>s[0]===state.current);
 card.append(el('small',state.claimed.length+' / '+steps.length+' missions terminées'));
 if(!item){card.append(el('h2','🏆 Bravo, chef !'),el('p','Tu connais les bases. Continue à développer ton village, explorer et faire du commerce.'),button('Retour au village',close,'mo-tutorial-next'));return}
 card.append(el('div',item[1],'mo-tutorial-symbol'),el('h2',item[2]),el('p',item[3]));
 const reward=el('p','🎁 Récompense : '+item[4]);reward.style.color='#ffdc9a';card.append(reward);
 card.append(el('p',state.ready?'✅ Objectif terminé !':'⏳ Objectif en cours. Tu peux fermer le guide et continuer à jouer.'));
 if(notice)card.append(el('p',notice));
 const actions=el('div',null,'mo-tutorial-actions');const claim=button('Récupérer la récompense',claimReward,'mo-tutorial-next');claim.disabled=busy||!state.ready;
 actions.append(button('Montre-moi où aller',()=>guide(item[5]),'mo-tutorial-open'),claim);card.append(actions,button('Continuer à jouer',close,'mo-tutorial-skip'));
}
async function refresh(){if(owner===null||busy||$('game')?.hidden)return;const id=owner;try{const result=await bridge('/api/tutorial');if(id!==owner)return;const changed=JSON.stringify(result)!==JSON.stringify(state);state=result;if(changed||!seen){launcher();if(!seen){seen=true;if(!state.disabled&&state.current&&!sessionStorage.getItem('mo_tutorial_open_'+owner)){sessionStorage.setItem('mo_tutorial_open_'+owner,'1');opened=true}}render()}}catch(e){notice=e.message;if(opened)render()}}
async function claimReward(){if(busy||!state?.ready)return;const id=owner;busy=true;notice='';render();try{const r=await bridge('/api/tutorial/claim','POST',{step:state.current});if(id!==owner)return;state={claimed:r.claimed,current:r.current,ready:r.ready,total:r.total};const names={food:'nourriture',wood:'bois',stone:'pierres',water:'eau / corail',knowledge:'savoir'};notice=r.citizen?'🎉 '+r.citizen.name+' rejoint ton village : '+r.citizen.job+' !':'🎁 Reçu : '+(Object.entries(r.granted||{}).map(([k,v])=>v+' '+names[k]).join(', ')||'mission validée')+'. Les stocks pleins limitent les récompenses.';}catch(e){notice=e.message}finally{busy=false;render();refresh()}}
window.addEventListener('mo:village-loaded',e=>{const id=String(e.detail?.playerId??'');if(!id)return;if(owner!==id){owner=id;state=null;seen=false;notice='';close()}launcher();refresh()});
window.addEventListener('mo:tutorial-open',launch);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened)close()});
timer=setInterval(refresh,15000);
})();
