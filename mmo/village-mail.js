import {renderExpeditionReport} from './expedition-reports.js?v=1';

const categories = {
  expedition:['🧭','Expédition'],
  diplomacy:['🤝','Diplomatie'],
  scout:['📜','Premier contact'],
  military:['🛡️','Rapport militaire'],
  market:['⚖️','Hôtel des ventes']
};
export const isVillageMail = event => Object.hasOwn(categories,event.kind);
const subject = event => event.details?.title ||
  (event.kind==='military' && /raid|attaqu/i.test(event.message) ? 'Alerte d’attaque' : categories[event.kind][1]);

export function realEventTime(event){
 const raw=event?.created_at;
 if(!raw)return 'Jour '+(event?.created_day??'—');
 const date=new Date(raw);
 if(!Number.isFinite(date.getTime()))return 'Jour '+(event?.created_day??'—');
 return new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(date);
}

function element(tag,text,className){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  if(className)node.className=className;
  return node;
}
function button(label,action,className){
  const node=element('button',label,className);
  node.type='button';
  node.onclick=action;
  return node;
}
function loadFlags(key){
  try{
    const flags=JSON.parse(localStorage.getItem(key));
    if(flags && typeof flags==='object' && !Array.isArray(flags))return flags;
  }catch{}
  return {};
}

export function createVillageMail({root,badge,dock,onDiplomacy,onMilitary}){
  let key='', flags={}, items=[], archived=false, selected=null, signature='';
  function flag(event){return flags[event.id]||{};}
  function isUnread(event){return !flag(event).read && !flag(event).archived && !flag(event).deleted;}
  function updateFlag(event,changes){
    flags[event.id]={...flag(event),...changes};
    try{localStorage.setItem(key,JSON.stringify(flags));}catch{}
    renderBadge();
  }
  function renderBadge(){
    const unread=items.filter(isUnread).length;
    badge.hidden=!unread;
    badge.textContent=unread>99?'99+':String(unread);
    dock.setAttribute('aria-label',unread?'Mail · '+unread+' non lus':'Mail');
  }
  function focusHeading(){
    const heading=root.querySelector('h3');
    if(heading){heading.tabIndex=-1;heading.focus();}
  }
  function showList(returnToId){
    selected=null;
    render();
    const row=[...root.querySelectorAll('[data-mail-id]')].find(item=>item.dataset.mailId===String(returnToId));
    (row||root.querySelector('[aria-pressed="true"]'))?.focus();
  }
  function open(id){
    const event=items.find(item=>String(item.id)===String(id));
    if(!event||flag(event).deleted)return;
    selected=String(id);
    updateFlag(event,{read:true});
    render();
    focusHeading();
  }
  function remove(event){updateFlag(event,{deleted:true,read:true});showList();}
  function deleteButton(event){const b=button('×',()=>remove(event),'mail-delete');b.title='Supprimer le mail';b.setAttribute('aria-label','Supprimer le mail : '+subject(event));return b;}
  function render(){
    root.replaceChildren();
    const current=items.find(event=>String(event.id)===selected);
    if(current){
      const toolbar=element('div',null,'mail-toolbar');
      toolbar.append(button('← Retour à la liste',()=>showList(current.id)));
      const inArchive=Boolean(flag(current).archived);
      toolbar.append(button(inArchive?'Remettre en réception':'Archiver',()=>{
        updateFlag(current,{archived:!inArchive,read:true});
        showList(current.id);
      }));
      toolbar.append(deleteButton(current));
      root.append(toolbar);
      if(current.kind==='expedition'&&current.details)root.append(element('p',realEventTime(current),'micro'),renderExpeditionReport(current));
      else{
        const message=element('article',null,'mail-letter');
        message.append(element('p',realEventTime(current),'micro'),element('h3',subject(current)),element('p',current.message));
        if(current.kind==='diplomacy'||current.kind==='scout')message.append(button('Ouvrir la diplomatie',onDiplomacy));
        if(current.kind==='military')message.append(button('Voir la défense',onMilitary));
        root.append(message);
      }
      return;
    }
    const toolbar=element('div',null,'mail-toolbar');
    for(const [label,isArchive] of [['Réception',false],['Archives',true]]){
      const tab=button(label,()=>{
        archived=isArchive;
        showList();
      });
      tab.setAttribute('aria-pressed',String(archived===isArchive));
      toolbar.append(tab);
    }
    const list=element('ul',null,'mail-list');
    const shown=items.filter(event=>!flag(event).deleted&&Boolean(flag(event).archived)===archived);
    const clearAll=button('🗑 Effacer tout',()=>{
      if(!shown.length||!confirm('Effacer tous les courriers de '+(archived?'tes archives':'ta réception')+' ?'))return;
      for(const event of shown)flags[event.id]={...flag(event),deleted:true,read:true};
      try{localStorage.setItem(key,JSON.stringify(flags));}catch{}
      renderBadge();showList();
    },'mail-clear-all');clearAll.disabled=!shown.length;toolbar.append(clearAll);
    for(const event of shown){
      const [icon,category]=categories[event.kind];
      const row=button(null,()=>open(event.id),'mail-row');
      row.dataset.mailId=String(event.id);
      const unread=isUnread(event);
      row.classList.toggle('mail-unread',unread);
      row.append(element('span',icon,'mail-row-icon'));
      const text=element('span',null,'mail-row-text');
      text.append(element('strong',subject(event)),element('small',category+
        (event.details?.guide?' · '+event.details.guide:'')+(unread?' · Non lu':'')));
      row.append(text,element('small',realEventTime(event)));
      const li=element('li');
      li.className='mail-deletable';
      li.append(row,deleteButton(event));
      list.append(li);
    }
    root.append(toolbar,shown.length?list:element('p',archived?'Aucun courrier archivé.':'Aucun courrier en réception.','note'));
  }
  return {
    sync(villageId,events){
      const nextKey='mo_village_mail_'+villageId;
      if(nextKey!==key){
        key=nextKey;
        flags=loadFlags(key);
        selected=null;
        archived=false;
        signature='';
      }
      items=events.filter(isVillageMail);
      const nextSignature=key+':'+items.map(event=>event.id).join(',');
      if(signature!==nextSignature){
        signature=nextSignature;
        render();
      }
      renderBadge();
    },
    open,
    close(){
      if(selected!==null){selected=null;render();}
    }
  };
}

export function createNotificationChime(toggle){
  let context;
  let enabled=true;
  try{enabled=localStorage.getItem('mo_notification_sound')!=='off';}catch{}
  const refresh=()=>{
    toggle.textContent=enabled?'Son des notifications activé':'Son des notifications coupé';
    toggle.setAttribute('aria-pressed',String(enabled));
  };
  const unlock=()=>{
    if(!enabled)return;
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    try{
      context??=new Audio();
      if(context.state!=='running')context.resume().catch(()=>{});
    }catch{}
  };
  document.addEventListener('pointerdown',unlock,{passive:true});
  document.addEventListener('keydown',unlock);
  toggle.onclick=()=>{
    enabled=!enabled;
    try{localStorage.setItem('mo_notification_sound',enabled?'on':'off');}catch{}
    if(enabled)unlock();
    refresh();
  };
  refresh();
  return ()=>{
    if(!enabled||context?.state!=='running')return;
    const start=context.currentTime;
    [660,880].forEach((frequency,index)=>{
      const tone=context.createOscillator(),gain=context.createGain();
      const time=start+index*.085;
      tone.frequency.value=frequency;
      gain.gain.setValueAtTime(0,time);
      gain.gain.linearRampToValueAtTime(.035,time+.015);
      gain.gain.exponentialRampToValueAtTime(.001,time+.15);
      tone.connect(gain).connect(context.destination);
      tone.start(time);
      tone.stop(time+.16);
    });
  };
}
