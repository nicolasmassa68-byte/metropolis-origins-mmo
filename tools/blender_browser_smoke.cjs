// Automated real-browser smoke test of Blender assets, without a game account.
// Run with: npm install --no-save playwright && node tools/blender_browser_smoke.cjs
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({
   headless:true,
   args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--disable-web-security']
 });
 const page=await browser.newPage({viewport:{width:1170,height:770},deviceScaleFactor:1,serviceWorkers:'block'});
 const failedRequests=[],runtimeErrors=[];
 page.on('pageerror',err=>runtimeErrors.push(String(err)));
 page.on('requestfailed',req=>failedRequests.push(req.url()+' '+(req.failure()?.errorText||'')));
 await page.goto('http://127.0.0.1:8765/blender-viewer.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#model').options.length===218,{timeout:45000}).catch(()=>{});
 const total=await page.locator('#model option').count();
 if(total!==218)throw Error('Viewer catalog expected 218 assets, found '+total+' status '+await page.locator('#status').innerText());
 fs.mkdirSync('blender-browser-screenshots',{recursive:true});
 // Representative visual cases across all six civilizations, plus world assets.
 // Exercise drawChunk with the same sector and assets viewed by each civilization.
 await page.route(/\/map-fixture\.html(?:\?.*)?$/,async route=>{
  const response=await route.fetch({url:'http://127.0.0.1:8765/index.html'});
  const html=await response.text();
  const fixture=`
   window.drawLandscapeFixture=()=>{
    const canvas=document.createElement('canvas');
    canvas.id='landscapeFixture';
    Object.assign(canvas.style,{position:'fixed',top:0,left:0,zIndex:99999});
    document.body.appendChild(canvas);
    renderer=new THREE.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true});
    renderer.setSize(1120,730);
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.12;
    renderer.shadowMap.enabled=true;
    renderer.debug.onShaderError=(gl,program,vertex,fragment)=>{
     throw Error(gl.getProgramInfoLog(program)+' '+gl.getShaderInfoLog(vertex)+' '+gl.getShaderInfoLog(fragment));
    };
    scene=new THREE.Scene();
    scene.background=new THREE.Color().setRGB(.28,.36,.33);
    scene.fog=new THREE.FogExp2(scene.background,.0045);
    scene.add(makeWorldMist(scene.fog.color,mistTime,mistOrigin));
    scene.add(new THREE.HemisphereLight(0xffeed5,0x455744,1.75));
    const sun=new THREE.DirectionalLight(0xffd6a4,2.4);
    sun.position.set(-5,12,8);sun.castShadow=true;
    Object.assign(sun.shadow.camera,{left:-10,right:10,top:10,bottom:-10});
    sun.shadow.mapSize.set(1024,1024);sun.shadow.normalBias=.018;
    scene.add(sun);
    worldGroup=new THREE.Group();scene.add(worldGroup);
    camera=new THREE.PerspectiveCamera(44,1120/730,.1,135);
    camDist=13;camElev=1.1;camAngle=.55;anchor.set(-1.1,0,-.8);
    const types=Array.from({length:32},(_,z)=>Array.from({length:32},(_,x)=>{
     if(Math.abs(x-Math.round(18+Math.sin(z*.53)*2))<=1)return 'water';
     return x>20?'forest':x<12?'scrub':'grass';
    }));
    const heights=types.map((row,z)=>row.map((_,x)=>1+(.5+.5*Math.sin(x*.45+z*.35))*.57));
    const discovered=types.flatMap((row,z)=>row.flatMap((_,x)=>
     Math.hypot((x-16)*.82,z-15)<9?[{x,y:z}]:[]));
    const natural=discovered.filter(({x,y})=>types[y][x]==='grass'&&(x*7+y*13)%11===0)
     .map(({x,y})=>({x,y,kind:'food',remaining:3}));
    chunk={cx:0,cy:0,types,heights,discovered,natural,constructionSites:[],settlements:[],
     buildings:[{id:1,player_id:1,x:13,y:14,kind:'chief',race:'fairy',level:5},
      {id:2,player_id:1,x:15,y:16,kind:'hut',race:'fairy',level:2},
      {id:3,player_id:1,x:10,y:15,kind:'reservoir',race:'fairy',level:5},
      {id:4,player_id:1,x:12,y:18,kind:'gather',race:'fairy',level:5},
      {id:5,player_id:1,x:13,y:19,kind:'work',race:'fairy',level:5},
      {id:6,player_id:1,x:17,y:19,kind:'store',race:'fairy',level:5},
      {id:7,player_id:1,x:19,y:21,kind:'quarry',race:'fairy',level:5}]};
    let previous='';
    for(const [observer,race] of raceIds.entries()){
     player={id:observer+1,x:13,y:14,race};
     drawChunk();
     if(!landscapeVisuals.some(obj=>obj.geometry.attributes.color?.itemSize===4))throw Error('Shared trails missing');
     if(!landscapeVisuals.some(obj=>obj.isInstancedMesh&&obj.count>0))throw Error('Landscape plants missing');
     const mesh=rayTargets[0];
     const hash=landscapeVisuals.map(object=>object.isInstancedMesh
      ?object.instanceMatrix.array.join(',')
      :Object.values(object.geometry.attributes).map(attribute=>attribute.array.join(',')).join('|')).join('|');
     if(previous&&previous!==hash)throw Error('Land geometry changed with civilization: '+race);
     previous=hash;
     const hit=new THREE.Raycaster(new THREE.Vector3(-2.5,8,-.5),new THREE.Vector3(0,-1,0)).intersectObject(mesh)[0];
     if(!hit||mesh.userData.tiles[hit.faceIndex].x!==13||mesh.userData.tiles[hit.faceIndex].y!==15)throw Error('Land picking moved');
     renderer.render(scene,camera);
    }
    loadEnvironmentModels();
    return renderer.info.render.triangles;
   };
   window.finishLandscapeFixture=()=>{
    drawChunk();
    renderer.render(scene,camera);
   };
   window.checkMistAtZoomOut=()=>{
    camDist=40;camElev=1.26;
    updateCam();
    camera.updateMatrixWorld();
    const ground=rayTargets[0],gl=renderer.getContext();
    const samples=[[-15.7,0],[-15,0],[-14,-9],[15.7,0],[16.4,0],[15,9]].map(([x,z])=>
     new THREE.Vector3(x,.48,z).project(camera)).filter(v=>Math.abs(v.x)<.96&&Math.abs(v.y)<.96);
    if(samples.length<4)throw Error('Zoomed-out sector edges not in shot');
    const capture=()=>{
     renderer.render(scene,camera);
     return samples.map(({x,y})=>{
      const rgba=new Uint8Array(4);
      gl.readPixels(Math.floor((x+1)*gl.drawingBufferWidth/2),Math.floor((y+1)*gl.drawingBufferHeight/2),1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return rgba.join(',');
     }).join('|');
    };
    const visible=capture();
    ground.visible=false;
    const backgroundOnly=capture();
    ground.visible=true;
    capture();
    if(visible!==backgroundOnly)throw Error('A hidden sector surface is still visible at max zoom');
   };
   window.landscapeFixtureReady=()=>neolithicModels.has('fairy_hut_level_2')&&animatedBuildingClips.has('fairy_chief_level_5')&&neolithicModels.has('fairy_reservoir_level_5')&&neolithicModels.get('fairy_gather_level_5')?.getObjectByName('FairyMushroomField')&&neolithicModels.get('fairy_work_level_5')?.getObjectByName('FairyAlchemyWorkshop')&&neolithicModels.get('fairy_store_level_5')?.getObjectByName('FairyLeafStore')&&neolithicModels.get('fairy_quarry_level_5')?.getObjectByName('FairyCrystalQuarry');
   window.checkFairyGather=async()=>{
    if(!worldGroup.getObjectByName('FairyMushroomField'))throw Error('Mushroom field missing from the actual game');
    const card=await constructionPreviewModel('gather','fairy');
    if(!card.getObjectByName('FairyMushroomField'))throw Error('Construction card requested the old model');
    if(!worldGroup.getObjectByName('FairyAlchemyWorkshop'))throw Error('Workshop missing from the actual game');
    const workshop=await constructionPreviewModel('work','fairy');
    if(!workshop.getObjectByName('FairyAlchemyWorkshop'))throw Error('Construction card requested the old workshop model');
    if(!worldGroup.getObjectByName('FairyLeafStore'))throw Error('Leaf store missing from the actual game');
    const storage=await constructionPreviewModel('store','fairy');
    const stock=leafStoreParts(storage);
    if(stock.length!==48)throw Error('Missing leaf-store stock pieces');
    setLeafStoreFill(stock,{wood:0,stone:12,food:3,knowledge:6},{wood:12,stone:12,food:12,knowledge:12});
    for(const [key,count] of Object.entries({wood:0,stone:12,food:3,knowledge:6})){
     if(stock.filter(item=>item.key===key&&item.node.visible).length!==count)throw Error('Wrong fill for '+key);
    }
    if(!worldGroup.getObjectByName('FairyCrystalQuarry'))throw Error('Crystal quarry missing from the actual game');
    const quarry=await constructionPreviewModel('quarry','fairy');
    if(!quarry.getObjectByName('QuarryCrystals'))throw Error('Missing crystals in construction preview');
    const quarryImage=await fetch('./art/fairy-quarry-level-1.png');
    if(!quarryImage.ok||!(await quarryImage.blob()).type.includes('image/png'))throw Error('Quarry thumbnail missing');
    const storeImage=await fetch('./art/fairy-store-level-1.png');
    if(!storeImage.ok||!(await storeImage.blob()).type.includes('image/png'))throw Error('Store thumbnail missing');
    const thumbnail=await fetch('./art/fairy-work-level-1.png');
    if(!thumbnail.ok||!(await thumbnail.blob()).type.includes('image/png'))throw Error('Workshop thumbnail missing');
    const image=await fetch('./art/fairy-gather-level-1.png');
    if(!image.ok||!(await image.blob()).type.includes('image/png'))throw Error('Construction thumbnail missing');
   };
   window.prepareFairyCitizens=()=>{
    for(const variant of ['male','female','child_male','child_female'])ensureCitizenModel('fairy',variant);
   };
   window.fairyCitizensReady=()=>['male','female','child_male','child_female'].every(v=>citizenModels.get('fairy_'+v)?.template.getObjectByName('CitizenRig'));
   window.checkFairyCitizens=()=>{
    player={id:1,x:13,y:14,race:'fairy'};
    village.race='fairy';village.world={day:1};
    village.people=[
     {id:1,name:'Ada',sex:'F',age:24,job:'sans métier',health:100,hunger:100,energy:100},
     {id:2,name:'Noé',sex:'M',age:24,job:'sans métier',health:100,hunger:100,energy:100},
     {id:3,name:'Lina',sex:'F',age:8,job:'sans métier',health:100,hunger:100,energy:100},
     {id:4,name:'Nilo',sex:'M',age:7,job:'sans métier',health:100,hunger:100,energy:100}];
    spawnVillagers();
    if(npcs.length!==4)throw Error('Four fairy citizens were not spawned');
    const variants=npcs.map(npc=>npc.model.userData.citizenVariant);
    if(variants.join(',')!=='female,male,child_female,child_male')throw Error('Incorrect fairy ages or sexes: '+variants.join(','));
    for(const [index,npc] of npcs.entries()){
     npc.model.position.set(-3.4+index*.47,.52,1.3);
     const root=npc.model.getObjectByName('CitizenRig'),wings=root?.getObjectByName('Wings_Left'),leg=root?.getObjectByName('Leg_Left');
     if(!wings||!leg||!['Idle','Walk','Work','Sleep'].every(kind=>npc.actions[kind]))throw Error('Citizen rig or animation missing');
     setCitizenClip(npc,'Walk');
     npc.mixer.update(.25);
     if(leg.quaternion.angleTo(new THREE.Quaternion())<.05)throw Error('Walking joint is static');
     const initial=wings.quaternion.clone();
     npc.mixer.update(.045);
     if(wings.quaternion.angleTo(initial)<.05)throw Error('Wings are static in the game');
    }
    renderer.render(scene,camera);
   };
   window.checkReservoirStocks=()=>{
    player={id:1,x:13,y:14,race:'fairy'};
    village={resources:{water:0},buildingBonuses:{storageCaps:{water:120}},people:[]};
    drawChunk();
    const water=ownReservoirs.values().next().value;
    if(!water||water.visible)throw Error('An empty reservoir must hide its water');
    let mesh;
    water.traverse(obj=>{if(!mesh&&obj.morphTargetInfluences)mesh=obj});
    if(!mesh)throw Error('Reservoir water has no morph targets');
    const height=()=>mesh.getVertexPosition(0,new THREE.Vector3()).y;
    const heights=[];
    for(const stock of [1,60,120]){
     village.resources.water=stock;
     refreshReservoirFills();
     if(!water.visible)throw Error('Positive water stock is still hidden');
     heights.push(height());
    }
    if(!(heights[0]<heights[1]&&heights[1]<heights[2]))throw Error('Water height did not follow the stock');
    village.resources.water=60;
    refreshReservoirFills();
    renderer.render(scene,camera);
   };
   window.checkTreeHabitatFlight=()=>{
    const actor=[...buildingAnimations.values()][0];
    if(!actor)throw Error('Missing tree habitat actor');
    const fliers=[],wings=[];
    actor.model.traverse(obj=>{
     if(obj.name.includes('trajectoire'))fliers.push(obj);
     if(obj.name.includes('aile'))wings.push(obj);
    });
    if(fliers.length!==12||wings.length!==24)throw Error('Expected 12 flying fairies with 24 moving wing joints, found '+fliers.length+' and '+wings.length);
    actor.mixer.setTime(0);
    const start=fliers.map(o=>o.position.clone()),startWings=wings.map(o=>o.quaternion.clone());
    actor.mixer.setTime(.083);
    if(wings.some((o,i)=>o.quaternion.angleTo(startWings[i])<.02))throw Error('Fairy wings are static');
    actor.mixer.setTime(2);
    if(fliers.some((o,i)=>o.position.distanceTo(start[i])<.7))throw Error('Fairy orbit is static');
    animateBuildings(2.2);
    renderer.render(scene,camera);
   };
  `;
  await route.fulfill({response,body:html.replace('</script><script src="start-tutorial.js',fixture+'</script><script src="start-tutorial.js')});
 });
 const fixturePage=await page.goto('http://127.0.0.1:8765/map-fixture.html?blender3d=1',{waitUntil:'domcontentloaded'});
 if(!fixturePage?.ok())throw Error('Landscape fixture returned HTTP '+fixturePage?.status());
 await page.waitForFunction(()=>typeof window.drawLandscapeFixture==='function',null,{timeout:20000}).catch(error=>{
  throw Error('Landscape fixture not initialized: '+error.message+' | '+runtimeErrors.join(' | '));
 });
 const triangleCount=await page.evaluate(()=>window.drawLandscapeFixture());
 if(triangleCount<18000)throw Error('Shared landscape not rendered');
 await page.waitForFunction(()=>window.landscapeFixtureReady(),null,{timeout:20000});
 await page.evaluate(()=>window.finishLandscapeFixture());
 await page.evaluate(()=>window.checkFairyGather());
 console.log('PASS: fairy field and construction card use the new mushroom models');
 await page.evaluate(()=>window.checkTreeHabitatFlight());
 await page.evaluate(()=>window.checkReservoirStocks());
 console.log('PASS: fairy reservoir responds to empty, partial and full stock in the actual game');
 await page.evaluate(()=>window.prepareFairyCitizens());
 await page.waitForFunction(()=>window.fairyCitizensReady(),null,{timeout:20000});
 await page.evaluate(()=>window.checkFairyCitizens());
 console.log('PASS: four fairy citizen rigs and animated wings in the actual game');
 console.log('PASS: tree habitat loaded in the actual game with 12 moving fairies');
 await page.locator('#landscapeFixture').screenshot({path:'blender-browser-screenshots/shared-landscape.png'});
 console.log('PASS: shared landscape and tile picking in the six civilizations');
 await page.evaluate(()=>window.checkMistAtZoomOut());
 await page.locator('#landscapeFixture').screenshot({path:'blender-browser-screenshots/shared-world-mist.png'});
 console.log('PASS: no unexplored sector edges at maximum zoom');
 await page.goto('http://127.0.0.1:8765/blender-viewer.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#model').options.length===218);
 const cases=[
  'models/human_citizen_male.glb','models/dwarf_citizen_male.glb',
  'models/elf_citizen_female.glb','models/dragon_citizen_male.glb',
  'models/orc_citizen_female.glb','models/fairy_citizen_female.glb',
  ...['male','female','child_male','child_female'].map(v=>'models/fairy_citizen_v2_'+v+'.glb'),
  'models/human_hut.glb','models/dwarf_hut.glb','models/elf_chief.glb',
  'models/dragon_work.glb','models/orc_sawmill.glb','models/fairy_reservoir.glb',
  ...[1,2,3,4,5].flatMap(level=>['models/fairy_hut_level_'+level+'.glb','models/fairy_chief_level_'+level+'.glb','models/fairy_reservoir_level_'+level+'.glb','models/fairy_gather_level_'+level+'.glb','models/fairy_work_level_'+level+'.glb','models/fairy_store_level_'+level+'.glb','models/fairy_quarry_level_'+level+'.glb','models/fairy_pen_level_'+level+'.glb','models/fairy_port_level_'+level+'.glb','models/fairy_boat_level_'+level+'.glb','models/fairy_fire_level_'+level+'.glb','models/fairy_farm_level_'+level+'.glb','models/fairy_sawmill_level_'+level+'.glb','models/fairy_palisade_level_'+level+'.glb','models/fairy_guard_level_'+level+'.glb']),
  'animals/horse.glb','animals/rabbit.glb',...['rabbit','pig','cow','bull','horse','unicorn'].map(kind=>'animals/village_'+kind+'.glb'),'environment/broadleaf.glb',
  'environment/conifer.glb','environment/water_tile.glb'
 ];
 for(const file of cases){
  await page.selectOption('#category','all');
  await page.selectOption('#race','all');
  await page.selectOption('#model',file);
  await page.waitForFunction(expected=>{
   const text=document.querySelector('#status')?.textContent||'';
   return text===expected.replace('.glb','')||text.includes('Maillage vide')||text.includes('introuvable');
  },file,{timeout:30000});
  const status=await page.locator('#status').innerText();
  if(status!==file.replace('.glb',''))throw Error(file+' rendered incorrectly: '+status);
  const stats=await page.locator('#stats').innerText();
  if(!stats.includes('Maillages :'))throw Error(file+' has no mesh statistics');
  if(file==='models/fairy_reservoir_level_5.glb'){
   const slider=page.locator('#reservoirFill');
   for(const fill of ['0','50','100']){
    await slider.fill(fill);
    if(await page.locator('#reservoirPercent').innerText()!==fill+' %')throw Error('Reservoir gallery slider did not update');
   }
  }
  const label=path.basename(file,'.glb');
  await page.screenshot({path:'blender-browser-screenshots/'+label+'.png',fullPage:true});
  console.log('PASS',file,stats);
 }
 // Verify the actual game enables Blender by default (not only the standalone viewer).
 await page.goto('http://127.0.0.1:8765/index.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>localStorage.getItem('metropolis_blender3d_v64')!==undefined,{timeout:10000}).catch(()=>{});
 const hasToggle=await page.locator('#blender3DToggle').count();
 if(!hasToggle)throw Error('Blender graphics switch missing in real game');
 await page.waitForFunction(()=>document.querySelector('#blender3DToggle')?.textContent?.includes('Revenir aux graphismes actuels'),{timeout:20000});
 console.log('PASS: Blender is enabled by default in real game');
 await page.goto('http://127.0.0.1:8765/index.html?blender3d=0',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#blender3DToggle')?.textContent?.includes('Tester le nouveau monde 3D'),{timeout:20000});
 console.log('PASS: rollback query option works');
 await browser.close();
 if(runtimeErrors.length)throw Error('Browser errors: '+runtimeErrors.slice(0,8).join(' | '));
 console.log('Browser visual smoke: '+cases.length+' assets rendered. Failed network requests:',failedRequests.slice(0,8));
})().catch(err=>{console.error(err);process.exit(1)});
