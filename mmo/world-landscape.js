import * as THREE from 'three';
import { mergeGeometries } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/utils/BufferGeometryUtils.js';

const SIZE=32;
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const ease=t=>t*t*(3-2*t);
const modes={
 grass:0x829e53,forest:0x4d7745,pine:0x4e7868,rainforest:0x40846a,scrub:0x869358,
 drygrass:0xb5a068,marsh:0x54877a,desert:0xc7a779,highland:0x8c8971,rock:0x8c8981,
 tundra:0xa8beb7,snowrock:0xe0edf3,water:0x5a9e9c,enchanted:0x7f609c
};
const palette=new Map(Object.entries(modes).map(([name,value])=>[name,new THREE.Color(value)]));
const fogColor=new THREE.Color(0x687363);
const edges=[[-1,0,0,0,0,1],[1,0,1,0,1,1],[0,-1,0,0,1,0],[0,1,0,1,1,1]];

export function createWorldTerrain(chunk,discovered,cornerHeight) {
 const geography=chunk.types;
 const geographicType=(x,y)=>geography[y]?.[x];
 const cells=Array.from({length:SIZE},(_,y)=>Array.from({length:SIZE},(_,x)=>
  discovered.has((x+chunk.cx*SIZE)+','+(y+chunk.cy*SIZE))?chunk.types[y][x]:null));
 const get=(x,y)=>cells[y]?.[x];
 const horizon=Array.from({length:SIZE+1},(_,y)=>Array.from({length:SIZE+1},(_,x)=>{
  if(get(x,y)||get(x-1,y)||get(x,y-1)||get(x-1,y-1))return 1;
  let distance=25;
  for(let dy=-5;dy<5;dy++)for(let dx=-5;dx<5;dx++){
   if(get(x+dx,y+dy))distance=Math.min(distance,(dx+.5)**2+(dy+.5)**2);
  }
  return ease(1-Math.sqrt(distance)/5);
 }));
 const boundaries=geography.map((row,y)=>row.map((type,x)=>type==='water'?
  edges.filter(([dx,dy])=>geographicType(x+dx,y+dy)&&geographicType(x+dx,y+dy)!=='water').map(e=>[x+e[2],y+e[3],x+e[4],y+e[5]]):[]));
 const coastCenters=new Map();
 const cellCoast=(x,y)=>{
  const key=x+','+y;
  if(coastCenters.has(key))return coastCenters.get(key);
  const ix=Math.floor(x),iy=Math.floor(y);
  let nearest=1;
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   for(const [ax,ay,bx,by] of boundaries[iy+dy]?.[ix+dx]||[]){
    const qx=x-clamp(x,ax,bx),qy=y-clamp(y,ay,by);
    nearest=Math.min(nearest,qx*qx+qy*qy);
   }
  }
  const distance=(geographicType(clamp(ix,0,SIZE-1),clamp(iy,0,SIZE-1))==='water'?1:-1)*Math.sqrt(nearest);
  coastCenters.set(key,distance);
  return distance;
 };
 function coastline(x,y){
  const ix=Math.floor(x-.5),iy=Math.floor(y-.5);
  const u=x-.5-ix,v=y-.5-iy;
  const a=cellCoast(ix+.5,iy+.5),b=cellCoast(ix+1.5,iy+.5);
  const c=cellCoast(ix+.5,iy+1.5),d=cellCoast(ix+1.5,iy+1.5);
  return (a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v;
 }
 const sampleCache=new Map();
 const cachedCorners=new Map();
 function corner(x,y){
  const key=y*(SIZE+1)+x;
  if(!cachedCorners.has(key))cachedCorners.set(key,cornerHeight(x,y));
  return cachedCorners.get(key);
 }
 function sample(x,y) {
  const key=x.toFixed(5)+','+y.toFixed(5);
  let result=sampleCache.get(key);
  if(result)return result;
  const ix=clamp(Math.floor(x),0,SIZE-1),iy=clamp(Math.floor(y),0,SIZE-1);
  const u=x-ix,v=y-iy;
  const a=corner(ix,iy),b=corner(ix+1,iy);
  const c=corner(ix,iy+1),d=corner(ix+1,iy+1);
  const surface=u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v);
  const distance=coastline(x,y);
  const fadeWidth=.74;
  let nearestFog=fadeWidth;
  if(!get(ix,iy))nearestFog=0;
  else for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   if(get(ix+dx,iy+dy))continue;
   const ex=x-clamp(x,ix+dx,ix+dx+1),ey=y-clamp(y,iy+dy,iy+dy+1);
   nearestFog=Math.min(nearestFog,Math.hypot(ex,ey));
  }
  const visibility=ease(nearestFog/fadeWidth);
  const worldX=x+chunk.cx*SIZE, worldY=y+chunk.cy*SIZE;
  const wash=(Math.sin(worldX*2.35+Math.sin(worldY*1.3))*Math.cos(worldY*2.8+worldX*.7)*.047+
   Math.sin(worldX*5.9+worldY*5.1)*.012);
  const bank=ease(clamp((distance+wash+.21)/.39,0,1));
  const undulation=Math.sin(worldX*.83+Math.sin(worldY*.61)*1.3)*Math.cos(worldY*.94-worldX*.21);
  const brokenRock=Math.sin(worldX*2.71+worldY*1.9)*Math.cos(worldY*3.1-worldX*.7);
  const hill=ease((surface-.40)/.53);
  const relief=(undulation*(.067+.124*hill)+brokenRock*.017+.30*hill)*(1-bank);
  const horizonA=horizon[iy][ix]+(horizon[iy][ix+1]-horizon[iy][ix])*u;
  const horizonB=horizon[iy+1][ix]+(horizon[iy+1][ix+1]-horizon[iy+1][ix])*u;
  const context=(horizonA+(horizonB-horizonA)*v)*ease((Math.min(x,y,SIZE-x,SIZE-y)-1.75)/2.3);
  result={distance:distance+wash,visibility,context,y:surface*(1-bank)+.17*bank+relief};
  sampleCache.set(key,result);
  return result;
 }
 function colorAt(x,y,known,target) {
  const ix=Math.floor(x-.5),iy=Math.floor(y-.5);
  const u=x-.5-ix,v=y-.5-iy;
  let total=0;
  target.setRGB(0,0,0);
  for(let dy=0;dy<=1;dy++)for(let dx=0;dx<=1;dx++){
   const biome=geographicType(ix+dx,iy+dy);
   if(!biome)continue;
   const color=palette.get(biome)||palette.get('grass');
   const weight=(dx?u:1-u)*(dy?v:1-v);
   total+=weight;
   target.r+=color.r*weight;target.g+=color.g*weight;target.b+=color.b*weight;
  }
  if(total)target.multiplyScalar(1/total);else target.copy(palette.get('grass'));
  return target.lerp(fogColor,known?(1-sample(x,y).visibility)*.46:.46);
 }
 // Match the triangles chosen by drawChunk, including its interior sampling grid.
 function pathSurface(x,y) {
  const step=1/3;
  const x0=Math.floor(x/step)*step,y0=Math.floor(y/step)*step;
  const u=(x-x0)/step,v=(y-y0)/step;
  const a=sample(x0,y0).y,b=sample(x0+step,y0).y;
  const c=sample(x0,y0+step).y,d=sample(x0+step,y0+step).y;
  return u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v);
 }
 return {sample,colorAt,pathSurface,biome:get};
}

const landNoiseSource=`
   float landHash(vec2 p){
    vec3 q=fract(vec3(p.xyx)*.1031);
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
   }
   float landNoise(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.0-2.0*f);
    return mix(mix(landHash(i),landHash(i+vec2(1.,0.)),f.x),
     mix(landHash(i+vec2(0.,1.)),landHash(i+vec2(1.,1.)),f.x),f.y);
   }
`;

export function makeWorldGround(chunk,time) {
 const material=new THREE.MeshStandardMaterial({
  vertexColors:true,roughness:.88,side:THREE.DoubleSide,transparent:true,forceSinglePass:true
 });
 material.onBeforeCompile=shader=>{
  shader.uniforms.uWorldTime=time;
  shader.uniforms.uWorldOrigin={value:new THREE.Vector2(chunk.cx*SIZE+16,chunk.cy*SIZE+16)};
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
   attribute vec3 worldTerrain;
   uniform vec2 uWorldOrigin;
   varying vec2 vWorldWorld;
   varying float vReliefHeight;
   varying vec3 vWorldTerrain;`).replace('#include <begin_vertex>',`#include <begin_vertex>
   vWorldWorld=position.xz+uWorldOrigin;
   vReliefHeight=position.y;
   vWorldTerrain=worldTerrain;`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
   uniform float uWorldTime;
   varying vec2 vWorldWorld;
   varying float vReliefHeight;
   varying vec3 vWorldTerrain;
   ${landNoiseSource}
  `).replace('#include <color_fragment>',`#include <color_fragment>
   float known=vWorldTerrain.y;
   float context=vWorldTerrain.z;
   if(context<=0.001&&known<=0.001)discard;
   vec2 p=vWorldWorld;
   vec2 q=p+vec2(landNoise(p*.83),landNoise(p*.83+7.3))*1.15;
   float large=landNoise(q*.47)*.6+landNoise(q*.19+13.)*.4;
   float shapes=landNoise(q*2.65);
   float grain=landNoise(p*15.)*.6+landNoise(p*31.+3.)*.4;
   float patch=landNoise(q*.31+41.);
   diffuseColor.a*=max(context*.72,smoothstep(0.,.98,known+(shapes-.5)*known*(1.-known)*1.3));
   float shore=vWorldTerrain.x+(shapes-.5)*.11;
   float wet=smoothstep(-.34,.012,shore);
   float river=smoothstep(-.065,.044,shore);
   vec3 moss=mix(vec3(.73,.82,.73),vec3(1.22,1.12,.99),large);
   vec3 lush=vec3(.90,1.0,.86),dry=vec3(1.13,1.05,.84);
   moss*=mix(lush,dry,smoothstep(.34,.72,patch));
   vec3 loam=diffuseColor.rgb*moss*(.78+.34*shapes+.15*grain);
   float slope=length(vec2(dFdx(vReliefHeight),dFdy(vReliefHeight)))/
    max(.001,length(dFdx(p))+length(dFdy(p)));
   float strata=smoothstep(.26,.58,slope)*(.55+.45*landNoise(vec2(p.x*1.4+vReliefHeight*9.,p.y*1.4-vReliefHeight*6.)));
   vec3 rock=mix(loam*.71,vec3(.32,.276,.23),.56);
   loam=mix(loam,rock,strata*.64);
   float soil=smoothstep(.70,.90,landNoise(q*.8+90.))*(1.-wet);
   loam=mix(loam,loam*vec3(.78,.66,.50),soil*.55);
   loam*=.93+.14*landNoise(q*1.1+5.);
   vec3 bank=mix(vec3(.270,.192,.102),vec3(.53,.395,.216),shapes*.70+grain*.30);
   float motion=uWorldTime*.84;
   float swell=sin(dot(p,vec2(2.4,8.4))+4.0*large+motion);
   float crossing=sin(dot(p,vec2(-3.2,2.1))+shapes*2.7-motion*.68);
   float filaments=smoothstep(.44,.94,swell*.86+crossing*.14)*(.18+.64*landNoise(p*1.3-motion*.15));
   float deep=smoothstep(.025,.68,shore);
   vec3 water=mix(vec3(.063,.326,.286),vec3(.011,.074,.136),deep);
   water*=.82+large*.24+grain*.075;
   water+=filaments*mix(vec3(.137,.209,.154),vec3(.042,.101,.121),deep);
   float lace=(1.-smoothstep(.010,.060,abs(shore-.068+swell*.016)))*smoothstep(.29,.83,shapes);
   water+=lace*vec3(.17,.24,.21);
   diffuseColor.rgb=mix(mix(loam,bank,wet*.87),water,river);
   vec3 distant=mix(vec3(.182,.227,.232),vec3(.044,.144,.186),river);
   diffuseColor.rgb=mix(distant,diffuseColor.rgb,.37+.63*known);
  `).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
   roughnessFactor=mix(roughnessFactor,.28,river);`);
 };
 return material;
}

export function makeWorldMist(skyColor,time,origin) {
 const material=new THREE.MeshBasicMaterial({toneMapped:false});
 material.onBeforeCompile=shader=>{
  shader.uniforms.uMistSky={value:skyColor};
  shader.uniforms.uMistTime=time;
  shader.uniforms.uMistOrigin={value:origin};
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
   uniform vec2 uMistOrigin;
   varying vec2 vMistPosition;`).replace('#include <begin_vertex>',`#include <begin_vertex>
   vMistPosition=position.xz+uMistOrigin;`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
   uniform vec3 uMistSky;
   uniform float uMistTime;
   varying vec2 vMistPosition;
   ${landNoiseSource}
  `).replace('#include <color_fragment>',`#include <color_fragment>
   vec2 drift=vec2(uMistTime*.034,-uMistTime*.021);
   vec2 p=vMistPosition*vec2(.115,.082);
   vec2 flow=vec2(landNoise(p+drift),landNoise(p.yx-drift+vec2(25.3,1.7)));
   float clouds=landNoise(p+flow*1.25-drift);
   float wisps=landNoise(p*2.35+flow*.63+drift);
   float mist=smoothstep(.15,.83,clouds*.77+wisps*.23);
   vec3 tint=mix(vec3(.091,.123,.127),uMistSky,.48);
   diffuseColor.rgb=tint*mix(.73,1.18,mist);
  `);
 };
 const geometry=new THREE.PlaneGeometry(340,340);
 geometry.rotateX(-Math.PI/2);
 const mesh=new THREE.Mesh(geometry,material);
 mesh.name='ExplorationMist';
 mesh.position.y=-.25;
 return mesh;
}

function colored(geometry,color) {
 const result=geometry.index?geometry.toNonIndexed():geometry;
 if(result!==geometry)geometry.dispose();
 const tint=new THREE.Color(color),count=result.attributes.position.count;
 const values=new Float32Array(count*3);
 for(let i=0;i<count;i++)tint.toArray(values,i*3);
 result.setAttribute('color',new THREE.BufferAttribute(values,3));
 return result;
}
function ellipsoid(position,size,color) {
 const geo=new THREE.IcosahedronGeometry(1,1);
 geo.scale(...size);geo.translate(...position);
 return colored(geo,color);
}
function stem(height,x,z,color) {
 return colored(new THREE.CylinderGeometry(.013,.021,height,5).translate(x,height/2,z),color);
}
function leaves(count,length,height,palette,reed=false) {
 return Array.from({length:count},(_,l)=>{
  const angle=l*2.399963,reach=length*(.70+(l%4)*.105),rise=height*(.73+(l%3)*.17);
  const pos=[],angleCos=Math.cos(angle),angleSin=Math.sin(angle);
  const rows=[];
  for(let i=0;i<=5;i++){
   const t=i/5,w=.006+Math.sin(t*Math.PI)*reach*(reed?.18:.30);
   const length=reach*Math.pow(t,reed?1.5:1);
   const y=rise*(reed?t:Math.sin(t*2.2));
   rows.push([-1,0,1].map(s=>[length*angleCos+w*s*angleSin,y+.043*Math.sin(Math.PI*t)*(1-Math.abs(s)),length*angleSin-w*s*angleCos]));
  }
  for(let i=0;i<5;i++)for(let j=0;j<2;j++)pos.push(...rows[i][j],...rows[i+1][j],...rows[i][j+1],...rows[i][j+1],...rows[i+1][j],...rows[i+1][j+1]);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(pos.length/3*2),2));
  geo.computeVertexNormals();
  return colored(geo,palette[l%palette.length]);
 });
}
function merge(parts) {
 const geo=mergeGeometries(parts);
 for(const part of parts)part.dispose();
 return geo;
}
let plants;
export function worldPlantMeshes() {
 if(plants)return plants;
 const greens=[0x4c773d,0x699a48,0x8aab58,0x355f42];
 const rosette=leaves(7,.25,.19,greens);
 for(let i=0;i<5;i++){
  const a=i*2.39,x=Math.cos(a)*.091,z=Math.sin(a)*.091;
  rosette.push(stem(.18,x,z,0x436344),ellipsoid([x,.197+i%2*.037,z],[.045,.049,.043],i%2?0xa64a52:0xb86353));
 }
 const blossom=leaves(5,.19,.12,greens);
 blossom.push(stem(.28,0,0,0x567b3d));
 for(let i=0;i<5;i++){
  const a=i*Math.PI*2/5;
  blossom.push(ellipsoid([Math.cos(a)*.057,.282,Math.sin(a)*.057],[.048,.025,.048],i%2?0x9993bc:0xe2d6af));
 }
 blossom.push(ellipsoid([0,.300,0],[.034,.022,.034],0xe9b35d));
 const toadstools=[];
 for(const [x,z,height,cap] of [[-.075,0,.24,.13],[.091,.055,.16,.098]]){
  toadstools.push(stem(height,x,z,0xe3bb8a),ellipsoid([x,height,z],[cap,cap*.52,cap],0xad7650),
   ellipsoid([x-cap*.30,height+cap*.48,z+.012],[.019,.009,.019],0xf3cb9c));
 }
 const rushes=leaves(8,.19,.41,greens,true);
 for(const [x,z,h] of [[-.047,.015,.39],[.071,-.06,.47]]){
  rushes.push(stem(h,x,z,0x69864e),ellipsoid([x,h,z],[.026,.082,.026],0xa48b54));
 }
 const shared=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.9,side:THREE.DoubleSide});
 plants={geometry:{berry:merge(rosette),flower:merge(blossom),mushroom:merge(toadstools),reed:merge(rushes),
  fern:merge(leaves(8,.34,.23,greens))},material:shared};
 return plants;
}

export function makeWorldPaths(trails) {
 if(!trails.length)return null;
 const geometry=new THREE.BufferGeometry();
 const position=[],color=[];
 const dirt=new THREE.Color(0x956e49),edge=new THREE.Color(0x796343);
 const append=(a,b,c)=>{for(const p of [a,b,c]){position.push(...p[0]);color.push(...p[1]);}};
 for(const rows of trails)for(let i=1;i<rows.length;i++){
  for(let j=0;j<4;j++){
   const v=(row,k)=>{const [x,y,z,tint]=row[k],blend=Math.abs(k-2)/2,col=dirt.clone().lerp(edge,blend).multiplyScalar(tint);
    return [[x,y,z],[col.r,col.g,col.b,blend===1?0:blend===0?.81:.61]]};
   const a=v(rows[i-1],j),b=v(rows[i-1],j+1),c=v(rows[i],j),d=v(rows[i],j+1);
   append(a,b,c);append(c,b,d);
  }
 }
 if(!position.length)return null;
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
 geometry.setAttribute('color',new THREE.Float32BufferAttribute(color,4));
 geometry.computeVertexNormals();
 const material=new THREE.MeshStandardMaterial({vertexColors:true,transparent:true,depthWrite:false,roughness:1,side:THREE.DoubleSide,
  polygonOffset:true,polygonOffsetFactor:-2});
 const mesh=new THREE.Mesh(geometry,material);
 mesh.receiveShadow=true;
 return mesh;
}
