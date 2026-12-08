// Additional waterways are layered over the original terrain. The legacy
// coast is still available for the few cells protected during migration.
export const HYDROLOGY_RELEASE='coasts-2';

export function newWaterway(x,y,continent,warpX,warpY){
 const westernReach=289+52*Math.sin((y-1620)*.0106)+22*Math.sin(y*.023);
 const southernInlet=y>1500&&x<westernReach*(1-Math.exp(-(y-1500)/96));
 if(southernInlet||continent<-.59)return 'sea';

 const northFlow=warpX*.021+Math.sin(warpY*.009)*2.1;
 const westFlow=warpY*.0186+.97*Math.sin(warpX*.0107)+.63*Math.sin((warpX+warpY)*.0053);
 const trunk=Math.abs(Math.sin(northFlow));
 const tributary=Math.abs(Math.sin(westFlow));
 const branching=.5+.5*Math.sin(warpX*.0065+warpY*.0037);
 if(trunk<.049+branching*.012||tributary<.038+branching*.009)return 'river';
 return null;
}

export function keepsNaturalResource(x,y){
 const stripe=Math.sin(x*.163+y*.081)*Math.cos(y*.137-x*.047);
 let hash=Math.imul(x^0x39a3,0x45d9f3b)^Math.imul(y^0x5461,0x119de1f3);
 hash=Math.imul(hash^(hash>>>16),0x45d9f3b);
 return ((hash^(hash>>>16))>>>0)/4294967296<.69+stripe*.10;
}
