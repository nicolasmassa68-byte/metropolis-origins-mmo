import webpush from 'web-push';
const groups={important:['military','death','shortage'],progress:['construction','research','expedition','birth','twins','level','work'],village:['random','arrival','refusal','pregnancy','couple','animal_birth','caravan','diplomacy','scout','tutorial']};
const groupFor=kind=>Object.keys(groups).find(k=>groups[k].includes(kind))||'village';
function validSubscription(s){
 try{
 const u=new URL(s.endpoint);
 const allowed=['web.push.apple.com','fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','notify.windows.com','wns.windows.com'];
 return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&allowed.some(h=>u.hostname===h||u.hostname.endsWith('.'+h))&&s.endpoint.length<=2048&&/^[A-Za-z0-9_-]{87}$/.test(s.keys?.p256dh||'')&&/^[A-Za-z0-9_-]{22}$/.test(s.keys?.auth||'');
 }catch{return false}
}
export async function installPush({app,pool,auth,throttle,syncVillage}){
 await pool.query('CREATE TABLE IF NOT EXISTS origins_push_keys (id INTEGER PRIMARY KEY CHECK(id=1), public_key TEXT NOT NULL, private_key TEXT NOT NULL)');
 const candidate=webpush.generateVAPIDKeys();
 await pool.query('INSERT INTO origins_push_keys VALUES(1,$1,$2) ON CONFLICT(id) DO NOTHING',[candidate.publicKey,candidate.privateKey]);
 const keys=(await pool.query('SELECT public_key,private_key FROM origins_push_keys WHERE id=1')).rows[0];
 webpush.setVapidDetails(process.env.WEB_PUSH_SUBJECT||'https://metropolis-origins-mmo.onrender.com',keys.public_key,keys.private_key);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_push_subscriptions (
 endpoint TEXT PRIMARY KEY,player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,
 subscription JSONB NOT NULL, preferences JSONB NOT NULL, cursor_id BIGINT NOT NULL DEFAULT 0,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
 app.get('/api/push/key',auth,throttle('push-key',30,60000),(req,res)=>res.json({publicKey:keys.public_key}));
 app.post('/api/push/subscribe',auth,throttle('push-subscribe',15,60000),async(req,res)=>{
 const s=req.body?.subscription;if(!validSubscription(s))return res.status(400).json({error:'Abonnement Web Push invalide'});
 const preferences=Object.fromEntries(Object.keys(groups).map(k=>[k,req.body?.preferences?.[k]!==false]));
 await pool.query(`INSERT INTO origins_push_subscriptions(endpoint,player_id,subscription,preferences,cursor_id)
 VALUES($1,$2,$3,$4,(SELECT COALESCE(MAX(id),0) FROM origins_village_events WHERE player_id=$2))
 ON CONFLICT(endpoint) DO UPDATE SET player_id=EXCLUDED.player_id,subscription=EXCLUDED.subscription,
 preferences=EXCLUDED.preferences,cursor_id=CASE WHEN origins_push_subscriptions.player_id=EXCLUDED.player_id THEN origins_push_subscriptions.cursor_id ELSE EXCLUDED.cursor_id END,updated_at=now()`,[s.endpoint,req.player.id,s,preferences]);
 res.json({ok:true});
 });
 app.post('/api/push/unsubscribe',auth,throttle('push-unsubscribe',15,60000),async(req,res)=>{
 await pool.query('DELETE FROM origins_push_subscriptions WHERE endpoint=$1 AND player_id=$2',[String(req.body?.endpoint||''),req.player.id]);res.json({ok:true});
 });
 let running=false;
 async function tick(){
 if(running)return;running=true;
 let lock;
 try{
 lock=await pool.connect();const acquired=(await lock.query('SELECT pg_try_advisory_lock(8267314) AS locked')).rows[0].locked;if(!acquired)return;
 const players=(await lock.query('SELECT DISTINCT player_id FROM origins_push_subscriptions ORDER BY player_id')).rows;
 for(const p of players){try{await syncVillage(p.player_id)}catch(e){console.warn('Push village sync failed',e.code||e.name)}}
 const subs=(await lock.query('SELECT s.*,p.name FROM origins_push_subscriptions s JOIN origins_players p ON p.id=s.player_id')).rows;
 for(const sub of subs){
 const rows=(await lock.query('SELECT id,kind,message FROM origins_village_events WHERE player_id=$1 AND id>$2 ORDER BY id LIMIT 100',[sub.player_id,sub.cursor_id])).rows;
 if(!rows.length)continue;
 const wanted=rows.filter(e=>sub.preferences[groupFor(e.kind)]!==false);
 if(wanted.length){
 const last=wanted[wanted.length-1];
 const payload={title:'Metropolis Origins · '+sub.name,body:(wanted.length>1?wanted.length+' nouvelles notifications. ':'')+String(last.message).slice(0,350),tag:'village-'+sub.player_id+'-'+last.id,url:'/mmo/'};
 try{if(!validSubscription(sub.subscription))throw Object.assign(Error('Invalid subscription'),{statusCode:410});await webpush.sendNotification(sub.subscription,JSON.stringify(payload),{TTL:86400,timeout:10000})}
 catch(e){if([404,410].includes(e.statusCode))await lock.query('DELETE FROM origins_push_subscriptions WHERE endpoint=$1 AND player_id=$2 AND updated_at=$3',[sub.endpoint,sub.player_id,sub.updated_at]);else console.warn('Push delivery failed',e.statusCode||e.code||e.name);continue}
 }
 await lock.query('UPDATE origins_push_subscriptions SET cursor_id=GREATEST(cursor_id,$2) WHERE endpoint=$1 AND player_id=$3',[sub.endpoint,rows[rows.length-1].id,sub.player_id]);
 }
 }catch(e){console.warn('Push tick failed',e.code||e.name)}finally{if(lock){try{await lock.query('SELECT pg_advisory_unlock(8267314)')}catch{}lock.release()}running=false}
 }
 return {start(){const timer=setInterval(()=>void tick(),60000);timer.unref?.();}};
}
