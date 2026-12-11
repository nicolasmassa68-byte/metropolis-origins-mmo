/* Tutoriel interactif : état et récompenses fournis par le serveur. */
(()=>{
'use strict';
const steps=[
 ['welcome','🏠','Bienvenue dans ton village !','Voici ta Maison du chef. En haut de l’écran, surveille tes réserves : elles servent à vivre et à construire.','10 nourriture','#dockHome'],
 ['water_recruit','💧','Un nouvel habitant pour t’aider','Ton village a besoin d’eau. Accueille gratuitement un adulte déjà formé au métier de porteur d’eau (récolteur de corail chez les Sirènes).','Un porteur d’eau + 25 eau / corail + 10 nourriture','[data-panel="villagers"]'],
 ['people','👥','Découvre tes habitants','Ouvre Habitants et touche un personnage. Regarde son métier, sa santé, son logement et ses actions.','12 savoir + 4 pierres','[data-panel="villagers"]'],
 ['water','💧','Remplis tes réserves','Ouvre Habitants, choisis ton porteur d’eau libre, puis lance une récolte d’eau ou de corail. Attends son retour. Si le stock est plein, attends que tes habitants consomment.','25 eau ou corail','[data-panel="villagers"]'],
 ['explore','🧭','Découvre le monde','Choisis un explorateur et envoie-le explorer une parcelle proche. Attends son retour.','Un nouveau bûcheron ou son équivalent racial','[data-panel="villagers"]'],
 ['wood','🪓','Récolte du bois','Choisis un bûcheron libre et lance sa récolte de bois. Attends son retour.','25 bois','[data-panel="villagers"]'],
 ['stone_recruit','🪨','Accueille ton tailleur de pierre','Récupère la récompense pour accueillir un adulte déjà formé à la récolte de pierre. Son métier peut porter un autre nom selon ton peuple.','Un tailleur de pierre ou son équivalent','[data-panel="villagers"]'],
 ['stone','⛏️','Rapporte de la pierre','Dans Habitants, ouvre la fiche de ton nouveau spécialiste et lance une récolte de pierre. Une récolte déjà terminée compte aussi.','20 pierres','[data-panel="villagers"]'],
 ['hut','🔨','Construis une hutte','Ouvre Construire, choisis une Hutte, touche une parcelle libre, déplace le bâtiment si nécessaire et valide avec la coche verte. Attends la fin du chantier.','30 bois','[data-panel="construction"]'],
 ['housing','🛏️','Loge tes habitants','Ouvre Habitants. Vérifie que le bûcheron offert après l’expédition possède un logement. Si nécessaire, utilise Changer logement.','20 nourriture','[data-panel="villagers"]'],
 ['food','🍎','Prépare les provisions','Envoie un adulte libre récolter de la nourriture et attends son retour.','25 nourriture','[data-panel="villagers"]'],
 ['pottery','🏺','Découvre la poterie','Dans Recherches, sélectionne Poterie. Vérifie les prérequis, les ressources et la disponibilité d’un savant, puis lance la recherche. Attends sa fin avant de récupérer la récompense.','20 savoir','#civilizationResearchShortcut'],
 ['storage','📦','Agrandis tes réserves','Après la Poterie, ouvre Construire, choisis une Réserve et place-la sur une parcelle libre. La mission se valide quand le chantier est terminé. Une réserve déjà construite compte aussi.','20 bois + 15 pierres','[data-panel="construction"]'],
 ['training','🎓','Vérifie ton approvisionnement','Garde au moins un porteur d’eau (ou récolteur de corail) adulte, vivant et formé dans ta tribu. Celui offert au début compte déjà !','15 nourriture','[data-panel="villagers"]'],
 ['specialwater','🏆','Assure l’avenir du village','Termine une récolte spécialisée avec ton porteur d’eau ou récolteur de corail. Une mission déjà réalisée compte. Ensuite, découvre les quêtes quotidiennes.','25 bois + 25 pierres + 15 savoir','[data-panel="villagers"]']
];
const tips={
 welcome:['Survole ou touche une ressource pour voir sa production et sa consommation.','Un solde négatif signifie que le stock diminue. Commence par sécuriser l’eau et la nourriture.'],
 people:['Un habitant occupé doit terminer son action avant d’en commencer une autre.','Sur sa fiche, le métier détermine les actions spécialisées et le logement aide à récupérer.'],
 water:['La mission compte au retour de l’habitant, avec de l’eau ou du corail effectivement rapporté.','Le niveau du stock et sa capacité sont affichés en haut de l’écran.'],
 explore:['Choisis une parcelle proche pour limiter le temps de trajet.','Le résultat est révélé au retour de l’explorateur.'],
 wood:['Vérifie que le bûcheron est disponible et que le stock a de la place.'],
 stone_recruit:['Le jeu attribue automatiquement un logement si un lit est libre. Sinon, prévois une place dans une hutte.'],
 stone:['Si le spécialiste est occupé, attends son retour avant de lancer une autre mission.','Plus tard, la Maçonnerie débloque la Carrière, qui produit de la pierre même sans travailleur.'],
 hut:['La parcelle doit être libre. Si l’emplacement est refusé, essaie une autre case.','Un projet posé sur la carte ne compte qu’une fois le chantier terminé.'],
 housing:['Dans la fiche du bûcheron, ouvre Changer logement et choisis une hutte avec une place libre.'],
 food:['Compare la production et la consommation. Une récolte remplit le stock, mais un solde négatif demande des apports réguliers.'],
 pottery:['Un savant en mission peut être indisponible. Si la recherche est bloquée, vérifie aussi le coût et les prérequis affichés.'],
 storage:['La Réserve augmente la capacité de stockage. Elle ne produit pas de ressources.','Consulte les nouvelles limites dans le panneau Ressources une fois le chantier terminé.'],
 specialwater:['Utilise l’action spécialisée du porteur d’eau ou du récolteur de corail. Une collecte de base ne suffit pas.']
};
let owner=null,state=null,opened=false,busy=false,seen=false,notice='',timer=null,daily=null;
const $=id=>document.getElementById(id);
function el(tag,txt,cls){const node=document.createElement(tag);if(txt!=null)node.textContent=txt;if(cls)node.className=cls;return node}
function button(txt,fn,cls){const b=el('button',txt,cls);b.type='button';b.onclick=fn;return b}
function bridge(path,method='GET',body){return new Promise((resolve,reject)=>{let handled=false;window.dispatchEvent(new CustomEvent('mo:tutorial-api',{detail:{path,method,body,resolve:v=>{handled=true;resolve(v)},reject:e=>{handled=true;reject(e)},accept:()=>{handled=true}}}));if(!handled)reject(Error('Connexion au jeu indisponible. Recharge la page.'))})}
function close(){opened=false;$('moTutorialOverlay')?.remove()}
function launch(){opened=true;render();refresh()}
function guide(selector){close();const target=document.querySelector(selector);if(!target)return;target.style.outline='3px solid #ffdc84';target.style.outlineOffset='2px';setTimeout(()=>{target.style.outline='';target.style.outlineOffset=''},3500);target.click()}
// Guide terminé (ou désactivé) : le bouton devient « Quêtes du jour », puis disparaît quand toutes sont récupérées.
function guideDone(){return Boolean(state&&(state.disabled||!state.current))}
function openDaily(){close();document.querySelector('[data-panel="dailyQuestPanel"]')?.click()}
function launcher(){const game=$('game');if(!game)return;let b=$('moTutorialLaunch');if(!b){b=button('📖 Missions',()=>guideDone()?openDaily():launch(),'mo-tutorial-launch');b.id='moTutorialLaunch';b.style.bottom='calc(82px + env(safe-area-inset-bottom))';game.append(b)}
 if(!state){b.hidden=true;return}
 if(guideDone()){const q=daily?.quests||[],left=q.filter(x=>!x.claimed);b.hidden=!q.length||!left.length;b.classList.add('is-daily');b.textContent=left.some(x=>x.ready)?'🎁 Quête du jour prête !':'🎯 Quêtes du jour '+(q.length-left.length)+'/'+q.length;return}
 b.hidden=false;b.classList.remove('is-daily');b.textContent=state.ready?'🎁 Mission prête !':'📖 Missions '+steps.filter(s=>state.claimed.includes(s[0])).length+'/'+steps.length;}
async function refreshDaily(){if(owner===null||!guideDone()||$('game')?.hidden)return;const id=owner;try{const d=await bridge('/api/daily-quests');if(id===owner){daily=d;launcher()}}catch(e){}}
function render(){
 launcher();if(!opened||$('game')?.hidden)return;
 let layer=$('moTutorialOverlay');if(!layer){layer=el('div',null,'mo-tutorial-overlay');layer.id='moTutorialOverlay';layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');$('game').append(layer)}
 layer.replaceChildren();const card=el('section',null,'mo-tutorial-card');layer.append(card);
 const header=el('div',null,'mo-tutorial-header');header.append(el('small','GUIDE DE DÉPART'),button('✕',close,'mo-tutorial-x'));card.append(header);
 if(!state||state.disabled){card.append(el('p',notice||'Chargement des missions…'));return}
 const progress=el('div',null,'mo-tutorial-progress');steps.forEach(s=>progress.append(el('span',null,state.claimed.includes(s[0])?'current':'')));card.append(progress);
 const item=steps.find(s=>s[0]===state.current);
 card.append(el('small',steps.filter(s=>state.claimed.includes(s[0])).length+' / '+steps.length+' missions terminées'));
 if(!item){card.append(el('h2','🏆 Bravo, chef !'),el('p','Tu connais les bases. Continue à développer ton village, explorer et faire du commerce.'),button('Retour au village',close,'mo-tutorial-next'));return}
 card.append(el('div',item[1],'mo-tutorial-symbol'),el('h2',item[2]),el('p',item[3]));
 if(tips[item[0]]){
  const list=el('ul',null,'mo-tutorial-tips');
  for(const tip of tips[item[0]])list.append(el('li',tip));
  card.append(list);
 }
 const reward=el('p','🎁 Récompense : '+item[4]);reward.style.color='#ffdc9a';card.append(reward);
 card.append(el('p',state.ready?'✅ Objectif terminé !':'⏳ Objectif en cours. Tu peux fermer le guide et continuer à jouer.'));
 if(notice)card.append(el('p',notice));
 const actions=el('div',null,'mo-tutorial-actions');const claim=button('Récupérer la récompense',claimReward,'mo-tutorial-next');claim.disabled=busy||!state.ready;
 actions.append(button('Montre-moi où aller',()=>guide(item[5]),'mo-tutorial-open'),claim);card.append(actions,button('Continuer à jouer',close,'mo-tutorial-skip'));
}
async function refresh(){if(owner===null||busy||$('game')?.hidden)return;const id=owner;try{const result=await bridge('/api/tutorial');if(id!==owner)return;const changed=JSON.stringify(result)!==JSON.stringify(state);state=result;void refreshDaily();if(changed||!seen){launcher();if(!seen){seen=true;if(!state.disabled&&state.current&&!sessionStorage.getItem('mo_tutorial_open_'+owner)){sessionStorage.setItem('mo_tutorial_open_'+owner,'1');opened=true}}render()}}catch(e){notice=e.message;if(opened)render()}}
async function claimReward(){if(busy||!state?.ready)return;const id=owner;busy=true;notice='';render();try{const r=await bridge('/api/tutorial/claim','POST',{step:state.current});if(id!==owner)return;state={claimed:r.claimed,current:r.current,ready:r.ready,total:r.total};const names={food:'nourriture',wood:'bois',stone:'pierres',water:'eau / corail',knowledge:'savoir'};notice=(r.citizen?'🎉 '+r.citizen.name+' rejoint ton village : '+r.citizen.job+' ! ':'')+'🎁 Reçu : '+(Object.entries(r.granted||{}).map(([k,v])=>v+' '+names[k]).join(', ')||'mission validée')+'. Les stocks pleins limitent les récompenses.';}catch(e){notice=e.message}finally{busy=false;render();refresh()}}
window.addEventListener('mo:village-loaded',e=>{const id=String(e.detail?.playerId??'');if(!id)return;if(owner!==id){owner=id;state=null;daily=null;seen=false;notice='';close()}launcher();refresh()});
window.addEventListener('mo:tutorial-open',launch);
window.addEventListener('mo:daily-quests-changed',()=>void refreshDaily());
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened)close()});
timer=setInterval(refresh,15000);
})();
