/* Tutoriel de départ V62 : interface purement client, sans mutation de sauvegarde. */
(()=>{
'use strict';
const STEPS=[
  {
    "icon": "🏕️",
    "chapter": "Premiers pas",
    "title": "Ton objectif",
    "body": "Tu diriges une tribu dans un monde persistant. Développe les besoins de base, explore autour de toi puis découvre des technologies pour accéder à de nouveaux métiers, bâtiments et époques.",
    "tips": [
      "Le monde continue d'évoluer lorsque tu n'es pas connecté.",
      "Commence par assurer la nourriture, l'eau et les logements."
    ],
    "panel": null
  },
  {
    "icon": "🕰️",
    "chapter": "Premiers pas",
    "title": "Le temps et les actions",
    "body": "Une journée du jeu dure 30 minutes réelles. Les constructions, les formations, les expéditions et les recherches prennent du temps : surveille l'indicateur « actions en cours ».",
    "tips": [
      "Un citoyen occupé sur une mission ou un chantier n'est pas disponible pour une autre tâche.",
      "Les chronomètres restent enregistrés côté serveur."
    ],
    "panel": null
  },
  {
    "icon": "🍎",
    "chapter": "Premiers pas",
    "title": "Produire plus que consommer",
    "body": "Le bois, la pierre, la nourriture, l'eau et le savoir sont essentiels. Vérifie les stocks, leurs plafonds et surtout le solde net par heure réelle.",
    "tips": [
      "Un solde alimentaire négatif signifie que les réserves vont diminuer.",
      "Utilise Statistiques pour identifier les producteurs et consommateurs."
    ],
    "panel": "statisticsPanel",
    "action": "Voir les statistiques"
  },
  {
    "icon": "🔨",
    "chapter": "Développer la tribu",
    "title": "Construire sans bloquer ton village",
    "body": "Dans Construire, choisis un bâtiment et une parcelle déjà découverte. La prévisualisation indique son emplacement et son coût ; confirme pour ouvrir un chantier.",
    "tips": [
      "La construction immobilise un habitant jusqu'à son achèvement.",
      "Les bâtiments ne peuvent pas se chevaucher.",
      "Certaines constructions exigent d'abord une recherche dans l'Atelier."
    ],
    "panel": "construction",
    "action": "Ouvrir Construire"
  },
  {
    "icon": "👥",
    "chapter": "Développer la tribu",
    "title": "Former les habitants",
    "body": "Ouvre Habitants pour choisir un métier : cueilleur, bûcheron, savant, explorateur, etc. La formation dure 3 jours de jeu (90 minutes réelles) pendant lesquels la personne ne travaille pas.",
    "tips": [
      "Répartis les métiers entre nourriture, ressources et savoir.",
      "Vérifie que la personne n'est pas déjà occupée avant d'envoyer une mission.",
      "Certains métiers demandent un bâtiment ou une recherche."
    ],
    "panel": "villagers",
    "action": "Voir les habitants"
  },
  {
    "icon": "🌾",
    "chapter": "Développer la tribu",
    "title": "Cultures et élevage",
    "body": "Les champs servent à choisir une culture, à l'arroser si nécessaire puis à la récolter quand elle est mûre. Les enclos accueillent les animaux ; l'éleveur aide à s'en occuper.",
    "tips": [
      "La météo et les saisons ont une influence sur les cultures.",
      "Prévois assez de nourriture et d'eau pour les animaux.",
      "Les chevaux apprivoisés pourront plus tard servir de montures."
    ],
    "panel": "farmPanel",
    "action": "Voir les champs"
  },
  {
    "icon": "🧭",
    "chapter": "Expéditions",
    "title": "Où et comment partir explorer ?",
    "body": "Dans Carte, choisis un habitant adulte disponible avec le menu « Explorateur à envoyer ». Sélectionne ensuite une parcelle inconnue proche du territoire découvert, puis appuie sur « Explorer cette parcelle » ou utilise l'exploration rapide.",
    "tips": [
      "Explore les cases voisines : un départ terrestre trop éloigné est refusé.",
      "Une case déjà découverte ne peut pas être explorée une seconde fois.",
      "Il faut un citoyen en bonne santé, libre et hors formation."
    ],
    "panel": "actions",
    "action": "Ouvrir la Carte"
  },
  {
    "icon": "⏳",
    "chapter": "Expéditions",
    "title": "Comprendre le trajet",
    "body": "Chaque expédition comporte trois phases : trajet aller → exploration sur place → retour. La distance détermine la durée des déplacements ; l'exploration sur place dure 1 minute réelle.",
    "tips": [
      "La carte indique les expéditions en cours et leur progression.",
      "L'habitant redevient disponible après son retour.",
      "Commence par les destinations proches pour agrandir rapidement le territoire."
    ],
    "panel": "actions",
    "action": "Voir les expéditions"
  },
  {
    "icon": "🧑‍🦯",
    "chapter": "Expéditions",
    "title": "Pourquoi former des explorateurs ?",
    "body": "Un citoyen libre peut effectuer la première expédition. Former des explorateurs augmente le nombre de voyages possibles en parallèle : jusqu'à 6 expéditions selon le nombre d'explorateurs formés.",
    "tips": [
      "Pour lancer une expédition supplémentaire, choisis un explorateur formé.",
      "Le métier explorateur diminue aussi le temps de déplacement.",
      "Chaque explorateur gagne de l'expérience et peut s'améliorer."
    ],
    "panel": "villagers",
    "action": "Former un explorateur"
  },
  {
    "icon": "🐎",
    "chapter": "Expéditions",
    "title": "Voyager à cheval ou en bateau",
    "body": "Un cheval adulte et disponible réduit de 35 % la durée des déplacements terrestres. Pour atteindre la mer profonde, il faut rechercher la navigation, disposer d'un port et construire un bateau.",
    "tips": [
      "Choisis la monture avant de lancer une expédition terrestre.",
      "Un cheval ne peut pas être envoyé sur une parcelle aquatique.",
      "Pour une expédition maritime, vise une zone proche d'une côte ou d'une mer déjà connue."
    ],
    "panel": "actions",
    "action": "Choisir une destination"
  },
  {
    "icon": "🎒",
    "chapter": "Expéditions",
    "title": "Que découvre-t-on en voyageant ?",
    "body": "L'exploration révèle des parcelles du monde. Les expéditions peuvent aussi déclencher des rencontres, notamment avec des personnes isolées ou des animaux sauvages, selon les événements du jeu.",
    "tips": [
      "Consulte la chronique et les panneaux de rencontre au retour.",
      "Une rencontre peut demander une décision : lis ses conséquences.",
      "Les découvertes ouvrent de nouvelles zones constructibles et possibilités d'exploration."
    ],
    "panel": "eventsPanel",
    "action": "Voir la chronique"
  },
  {
    "icon": "🔭",
    "chapter": "Expéditions",
    "title": "Repérer les autres tribus",
    "body": "Dans Carte, l'outil « Repérer une autre tribu » permet de chercher une tribu par son nom, sélectionner un citoyen libre et envoyer un éclaireur. La position cible n'est révélée qu'à son retour.",
    "tips": [
      "Le repérage d'une tribu est différent de l'exploration d'une parcelle.",
      "Une seule mission de repérage peut être active à la fois.",
      "Le métier explorateur accélère également cette mission."
    ],
    "panel": "actions",
    "action": "Ouvrir les éclaireurs"
  },
  {
    "icon": "📦",
    "chapter": "Échanges",
    "title": "Commerce et dons entre joueurs",
    "body": "Une fois une autre tribu découverte, tu peux lui envoyer des ressources. Choisis la tribu, le chargement et un transporteur libre ; le destinataire pourra accepter ou refuser à l'arrivée.",
    "tips": [
      "Les ressources partent de tes stocks au départ du convoi.",
      "Le transporteur rentre après l'échange ou le refus.",
      "Surveille les convois entrants et sortants."
    ],
    "panel": "tradePanel",
    "action": "Ouvrir Commerce"
  },
  {
    "icon": "🔬",
    "chapter": "Technologies",
    "title": "L'Atelier et les savants",
    "body": "Construis un Atelier et forme au moins un savant libre. Sélectionne une recherche dont tu possèdes les ressources et les prérequis, puis lance son chronomètre.",
    "tips": [
      "Une seule recherche peut être active à la fois dans la tribu.",
      "La durée dépend de la technologie et peut être réduite par plusieurs savants disponibles.",
      "Les recherches achevées sont conservées dans la sauvegarde."
    ],
    "panel": "workshopPanel",
    "action": "Ouvrir l'Atelier"
  },
  {
    "icon": "🏛️",
    "chapter": "Technologies",
    "title": "Passer à l'époque suivante",
    "body": "La progression historique est liée à certaines découvertes de l'arbre. Débloque les technologies requises pour franchir les étapes : Âge de pierre, Néolithique, Villages organisés, Premières civilisations.",
    "tips": [
      "L'Atelier affiche l'époque actuelle et les recherches encore manquantes.",
      "Les technologies débloquent aussi des métiers et des bâtiments.",
      "Chaque nouvelle époque élargit progressivement les possibilités de la tribu."
    ],
    "panel": "workshopPanel",
    "action": "Voir l'arbre"
  },
  {
    "icon": "✅",
    "chapter": "À retenir",
    "title": "Ton plan pour bien commencer",
    "body": "1. Stabilise la nourriture et l'eau. 2. Forme quelques producteurs. 3. Explore les cases proches. 4. Construis selon les ressources disponibles. 5. Forme un savant, lance des recherches et prépare l'époque suivante.",
    "tips": [
      "Reviens dans Gestion → Guide de départ à tout moment.",
      "Tu peux consulter une rubrique sans modifier ta sauvegarde.",
      "Les actions réelles ne se lancent que lorsque tu les confirmes dans les menus du jeu."
    ],
    "panel": null
  }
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
 const kicker=document.createElement('small');kicker.textContent='GUIDE COMPLET · '+(step+1)+' / '+STEPS.length+' · '+item.chapter;
 header.append(kicker,button('✕',close,'mo-tutorial-x'));card.append(header);
 const symbol=document.createElement('div');symbol.className='mo-tutorial-symbol';symbol.textContent=item.icon;card.append(symbol);
 const h=document.createElement('h2');h.textContent=item.title;card.append(h);
 const p=document.createElement('p');p.textContent=item.body;card.append(p);
 if(item.tips?.length){const list=document.createElement('ul');list.className='mo-tutorial-tips';for(const tip of item.tips){const li=document.createElement('li');li.textContent=tip;list.append(li)}card.append(list)}
 const navigator=document.createElement('label');navigator.className='mo-tutorial-navigation';navigator.textContent='Accéder à un chapitre';
 const select=document.createElement('select');select.setAttribute('aria-label','Choisir une étape du guide');
 STEPS.forEach((s,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=(i+1)+'. '+s.chapter+' — '+s.title;select.append(option)});
 select.value=String(step);select.addEventListener('change',()=>{step=Number(select.value);render()});navigator.append(select);card.append(navigator);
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
 // Le tutoriel se lance depuis Gestion > Guide de départ, sans bouton sur la barre du jeu.
 window.addEventListener('mo:tutorial-open',launch);
 window.addEventListener('mo:village-loaded',updateVillage);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened){e.stopPropagation();close()}});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();