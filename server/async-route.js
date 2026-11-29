// Express 4 ne transmet pas les rejets des handlers async à next().
// Installer AVANT l'enregistrement des routes ; ne modifie ni les données ni les URLs.
export function installAsyncRouteSafety(app){
 for(const method of ['get','post','put','patch','delete']){
  const original=app[method];
  app[method]=function(path,...handlers){
   // Préserver app.get('setting') ainsi que les usages de l'objet Express.
   if(!handlers.length)return original.call(this,path);
   const safe=handlers.map(handler=>{
    if(typeof handler!=='function')return handler;
    return function(req,res,next){
     try{
      const result=handler(req,res,next);
      if(result&&typeof result.then==='function')result.catch(next);
     }catch(error){next(error)}
    };
   });
   return original.call(this,path,...safe);
  };
 }
 return app;
}
