// V65 : jauge de remplissage des ressources et masquage des taux nuls (affichage uniquement).
(()=>{const hud=document.getElementById('resourceHud');if(!hud)return;let queued=false;
const update=()=>{queued=false;for(const b of hud.children){const s=b.querySelector('strong');const m=s&&s.textContent.replace(/\s/g,'').match(/^([\d.,]+)\/([\d.,]+)/);if(m){const v=parseFloat(m[1].replace(',','.')),c=parseFloat(m[2].replace(',','.'));const f=c>0?Math.max(0,Math.min(100,v/c*100)):0;const fill=f.toFixed(1)+'%';if(b.style.getPropertyValue('--fill')!==fill)b.style.setProperty('--fill',fill);b.classList.toggle('is-full',f>=98);}
for(const r of b.querySelectorAll('.resource-rate')){const zero=/^[+−-]?0([.,]0+)?\/h$/.test(r.textContent.replace(/\s/g,''));if(r.classList.contains('is-zero')!==zero)r.classList.toggle('is-zero',zero);}}};
new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(update);}}).observe(hud,{subtree:true,childList:true,characterData:true});update();})();
