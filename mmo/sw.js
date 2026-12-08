const CACHE='origins-mmo-mobile-pwa-v181-push';
const CORE=['./','./index.html','./strategy-ui.css?v=6','./village-mail.js?v=1','./expedition-reports.js?v=1','./art/expeditions/landscape.webp','./art/expeditions/plants.webp','./art/expeditions/supplies.webp','./art/expeditions/traveler.webp','./art/expeditions/wildlife.webp','./realm-icons.js?v=1','./realm-icons.svg?v=1','./strategy-citadel.webp','./world-landscape.js?v=113','./reservoir-water.js?v=1','./art/fairy-hut-level-1.png','./art/fairy-gather-level-1.png','./art/fairy-work-level-1.png','./art/fairy-store-level-1.png','./art/fairy-quarry-level-1.png','./art/fairy-pen-level-1.png','./art/fairy-port-level-1.png','./art/fairy-fire-level-1.png','./art/fairy-farm-level-1.png','./art/fairy-sawmill-level-1.png','./art/fairy-palisade-level-1.png','./art/fairy-guard-level-1.png','./citizens-viewer.html','./manifest.webmanifest','./interface-modern.css?v=1','./overview.css?v=1','./overview.js?v=1','./design-system.css?v=20261129-scroll2','./construction-panel.css?v=1','./construction-panel-v3.css?v=1','./construction-cards-horizontal.css?v=2','./construction-art.js?v=2','./construction-sticky-resources.css?v=1','./civilization-center.css?v=60.4','./civilization-center.js?v=124','./building-upgrades.css?v=60.3','./citizen-routines.css?v=60.7','./workshop-tree-v61.css?v=61.0'];
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(async cache=>{
  await Promise.allSettled(CORE.map(path=>cache.add(path)));
 }).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('origins-mmo-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.includes('/api/'))return;
 // Ne jamais mettre en cache une réponse authentifiée ou des données de jeu.
 if(request.headers.has('authorization'))return;
 event.respondWith(fetch(request,{cache:request.mode==='navigate'?'no-store':'no-cache'}).then(response=>{
  if(response.ok&&response.type==='basic'&&!response.headers.has('set-cookie')){const copy=response.clone();event.waitUntil(caches.open(CACHE).then(cache=>cache.put(request,copy)).catch(()=>{}))}
  return response;
 }).catch(()=>caches.match(request)));
});

self.addEventListener('push',event=>{
 let data={};try{data=event.data?.json()||{}}catch{}
 event.waitUntil(self.registration.showNotification(data.title||'Metropolis Origins',{
 body:data.body||'Une nouvelle notification est disponible dans ton village.',
 icon:'/game-icon-192.png',tag:data.tag||'metropolis-event',data:{url:'/mmo/'}
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
 const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const game=windows.find(c=>new URL(c.url).origin===self.location.origin&&new URL(c.url).pathname.startsWith('/mmo/'));
 if(game){await game.focus();return;}
 await self.clients.openWindow('/mmo/');
 })());
});
