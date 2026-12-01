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
 const page=await browser.newPage({viewport:{width:1170,height:770},deviceScaleFactor:1});
 const failedRequests=[],runtimeErrors=[];
 page.on('pageerror',err=>runtimeErrors.push(String(err)));
 page.on('requestfailed',req=>failedRequests.push(req.url()+' '+(req.failure()?.errorText||'')));
 await page.goto('http://127.0.0.1:8765/blender-viewer.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#model').options.length===138,{timeout:45000}).catch(()=>{});
 const total=await page.locator('#model option').count();
 if(total!==138)throw Error('Viewer catalog expected 138 assets, found '+total+' status '+await page.locator('#status').innerText());
 fs.mkdirSync('blender-browser-screenshots',{recursive:true});
 // Representative visual cases across all six civilizations, plus world assets.
 const cases=[
  'models/human_citizen_male.glb','models/dwarf_citizen_male.glb',
  'models/elf_citizen_female.glb','models/dragon_citizen_male.glb',
  'models/orc_citizen_female.glb','models/fairy_citizen_female.glb',
  'models/human_hut.glb','models/dwarf_hut.glb','models/elf_chief.glb',
  'models/dragon_work.glb','models/orc_sawmill.glb','models/fairy_reservoir.glb',
  ...[1,2,3,4,5].map(level=>'models/fairy_hut_level_'+level+'.glb'),
  'animals/horse.glb','animals/rabbit.glb','environment/broadleaf.glb',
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
