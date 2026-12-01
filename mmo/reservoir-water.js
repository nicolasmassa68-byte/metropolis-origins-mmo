const levels=[1,20,40,60,80,100];

export function reservoirStockFraction(stock,capacity){
 const amount=Number(stock),maximum=Number(capacity);
 return maximum>0&&Number.isFinite(maximum)&&Number.isFinite(amount)
  ?Math.max(0,Math.min(1,amount/maximum)):0;
}

export function setReservoirFill(surface,fraction){
 const percent=100*reservoirStockFraction(fraction,1);
 surface.visible=percent>0;
 if(!surface.visible)return;
 const upper=levels.findIndex(level=>level>=percent);
 const a=levels[Math.max(0,upper-1)],b=levels[upper];
 const mix=b===a?0:(percent-a)/(b-a);
 surface.traverse(mesh=>{
  const weights=mesh.morphTargetInfluences,indices=mesh.morphTargetDictionary;
  if(!weights||!indices)return;
  weights.fill(0);
  const lowerIndex=indices['Fill'+a],upperIndex=indices['Fill'+b];
  if(lowerIndex!==undefined)weights[lowerIndex]=1-mix;
  if(b!==a&&upperIndex!==undefined)weights[upperIndex]=mix;
 });
}
