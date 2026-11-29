/* Tutoriel de départ V62 : interface purement client, sans mutation de sauvegarde. */
(()=>{
'use strict';
const STEPS=[
 {icon:'🏕️',title:'Bienvenue dans ta tribu',body:'Tu démarres avec tes premiers habitants. Ton objectif : faire grandir une civilisation vivante, de l’Âge de pierre aux premières villes.',panel:null,action:'Découvrir mon village'},
 {icon:'🍎',title:'Surveille tes ressources',body:'La nourriture et l’eau sont consommées par les habitants et les animaux. Regarde les réserves et leurs variations dans le bandeau de ta tribu.',panel:'statisticsPanel',action:'Voir les statistiques'},
 {icon:'🔨',title:'Construis tes premières installations',body:'Ouvre Constructions, choisis une hutte ou un foyer, puis place le bâtiment sur une parcelle découverte. Un citoyen sera occupé pendant le chantier.',panel:'construction',action:'Ouvrir Constructions'},
 {icon:'👥',title:'Donne un métier à tes habitants',body:'Dans Habitants, forme des cueilleurs, bûcherons ou savants. Les formations prennent du temps et les travailleurs occupés ne peuvent pas tout faire à la fois.',panel:'villagers',action:'Ouvrir Habitants'},
 {icon:'🧭',title:'Explore le monde',body:'Envoie un explorateur depuis la Carte pour révéler du territoire. Chaque expédition peut apporter des découvertes, des ressources ou des rencontres.',panel:'actions',action:'Ouvrir la Carte'},
 {icon:'🔬',title:'Fais progresser ton époque',body:'Construis un Atelier et forme un savant pour lancer une recherche. Les recherches ont un coût et un chronomètre ; elles débloquent ensuite des bâtiments, des métiers et de nouvelles époques.',panel:'workshopPanel',action:'Ouvrir les recherches'}
];
const key=id=>'mo_start_tutorial_v62_'+String(id);
let playerId=null,step=0,opened=false,completed=false,initialized=false;
const $=id=>document.getElementById(id);
function done(){return playerId!==null&&localStorage.getItem(key(playerId))==='done'}
function saveDone(){if(playerId!==null)localStorage.setItem(key(playerId),'done');completed=true}
function button(label,handler,cls=''){const b=document.createElement('button');b.type='button';b.textContent=label;b.className=cls;b.addEventListener('click',handler);return b}
function openPanel(id){
 if(!id)return;
 close();
 const trigger=document.querySelector('[data-panel="'+id+'"]');
 if(trigger){trigger.click();return}
 const panel=$(id);
 if(panel){document.querySelectorAll('.bottom .panel').forEach(p=>p.classList.toggle('active',p===panel));$('game')?.classList.add('sheet-open');}
}
function close(){opened=false;$('moTutorialOverlay')?.remove()}
function finish(){saveDone();close();updateLauncher()}
function updateLauncher(){const l=$('moTutorialLaunch');if(l)l.title=done()?'Revoir le tutoriel de départ':'Découvrir les bases du jeu'}
function render(){
 if(!opened||$('game')?.hidden)return;
 let layer=$('moTutorialOverlay');
 if(!layer){
  layer=document.createElement('div');layer.id='moTutorialOverlay';layer.className='mo-tutorial-overlay';
  layer.setAttribute('role','dialog');layer.setAttribute('aria-modal','true');layer.setAttribute('aria-label','Tutoriel de départ');
  $('game').append(layer);
 }
 const item=STEPS[step];layer.replaceChildren();
 const card=document.createElement('section');card.className='mo-tutorial-card';
 const header=document.createElement('div');header.className='mo-tutorial-header';
 const kicker=document.createElement('small');kicker.textContent='GUIDE DE DÉPART · '+(step+1)+' / '+STEPS.length;
 header.append(kicker,button('✕',close,'mo-tutorial-x'));card.append(header);
 const symbol=document.createElement('div');symbol.className='mo-tutorial-symbol';symbol.textContent=item.icon;card.append(symbol);
 const h=document.createElement('h2');h.textContent=item.title;card.append(h);
 const p=document.createElement('p');p.textContent=item.body;card.append(p);
 const progress=document.createElement('div');progress.className='mo-tutorial-progress';
 STEPS.forEach((_,i)=>{const dot=document.createElement('span');dot.className=i<=step?'current':'';progress.append(dot)});
 card.append(progress);
 const actions=document.createElement('div');actions.className='mo-tutorial-actions';
 if(step>0)actions.append(button('← Précédent',()=>{step--;render()},'mo-tutorial-back'));
 if(item.panel)actions.append(button(item.action,()=>openPanel(item.panel),'mo-tutorial-open'));
 if(step<STEPS.length-1)actions.append(button('Suivant →',()=>{step++;render()},'mo-tutorial-next'));
 else actions.append(button('Terminer ✓',finish,'mo-tutorial-next'));
 card.append(actions);
 const skip=button('Passer le tutoriel',finish,'mo-tutorial-skip');card.append(skip);
 layer.append(card);
}
function launch(){if($('game')?.hidden)return;step=0;opened=true;render()}
function updateVillage(event){
 const id=event.detail?.playerId;
 if(id===null||id===undefined||id==='')return;
 if(String(playerId)!==String(id)){playerId=id;completed=done();close()}
 updateLauncher();
 if(!initialized){initialized=true;if(!completed)launch()}
}
function init(){
 const game=$('game');if(!game||$('moTutorialLaunch'))return;
 const launchButton=button('❔ Aide',launch,'mo-tutorial-launch');launchButton.id='moTutorialLaunch';launchButton.setAttribute('aria-label','Ouvrir le tutoriel de départ');game.append(launchButton);
 updateLauncher();
 window.addEventListener('mo:village-loaded',updateVillage);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened){e.stopPropagation();close()}});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();