// Cosmetic achievements: server-authoritative, permanent for the life of a tribe.
export const ACHIEVEMENTS=[
 ['founder','population',2,'Fondateur','Accueillir 2 habitants','🏕️'],
 ['village','population',10,'Chef de village','Atteindre 10 habitants','🏡'],
 ['town','population',25,'Bâtisseur de cité','Atteindre 25 habitants','🏰'],
 ['city','population',50,'Seigneur de cité','Atteindre 50 habitants','👑'],
 ['nation','population',100,'Père des nations','Atteindre 100 habitants','🌟'],
 ['scout','exploration',10,'Éclaireur','Découvrir 10 cases','🧭'],
 ['explorer','exploration',100,'Explorateur','Découvrir 100 cases','🗺️'],
 ['cartographer','exploration',500,'Grand cartographe','Découvrir 500 cases','🌍'],
 ['scholar','technology',1,'Apprenti savant','Achever 1 recherche','📜'],
 ['sage','technology',10,'Savant','Achever 10 recherches','📚'],
 ['genius','technology',25,'Architecte du savoir','Achever 25 recherches','🔭'],
 ['builder','buildings',5,'Artisan bâtisseur','Posséder 5 bâtiments','🛠️'],
 ['architect','buildings',20,'Grand architecte','Posséder 20 bâtiments','🏛️'],
 ['warrior','victories',1,'Défenseur','Remporter 1 victoire','🛡️'],
 ['commander','victories',10,'Commandant','Remporter 10 victoires','⚔️'],
 ['legend','victories',50,'Légende des batailles','Remporter 50 victoires','🏆'],
 ['colonist','colonies',1,'Colonisateur','Fonder une colonie','🚩'],
 ['pioneer','tutorial',12,'Pionnier','Valider 12 missions du tutoriel','🎖️']
].map(([id,metric,target,title,description,icon])=>({id,metric,target,title,description,icon}));
export async function installPlayerProfiles({app,pool,auth,throttle,worldDay}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_profile_achievements(player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,achievement_id TEXT NOT NULL,unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(player_id,achievement_id))`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_player_profiles(player_id BIGINT PRIMARY KEY REFERENCES origins_players(id) ON DELETE CASCADE,title_id TEXT)`);

 await pool.query("ALTER TABLE origins_player_profiles ADD COLUMN IF NOT EXISTS biography TEXT NOT NULL DEFAULT ''");
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_guilds(id BIGSERIAL PRIMARY KEY,name VARCHAR(40) NOT NULL,tag VARCHAR(6) NOT NULL,description TEXT NOT NULL DEFAULT '',open_join BOOLEAN NOT NULL DEFAULT TRUE,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
 await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS origins_guild_name_unique ON origins_guilds(lower(name))');
 await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS origins_guild_tag_unique ON origins_guilds(lower(tag))');
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_guild_members(player_id BIGINT PRIMARY KEY REFERENCES origins_players(id) ON DELETE CASCADE,guild_id BIGINT NOT NULL REFERENCES origins_guilds(id) ON DELETE CASCADE,role TEXT NOT NULL CHECK(role IN ('leader','member')),joined_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_guild_invites(guild_id BIGINT REFERENCES origins_guilds(id) ON DELETE CASCADE,player_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,PRIMARY KEY(guild_id,player_id))`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_private_messages(id BIGSERIAL PRIMARY KEY,sender_id BIGINT REFERENCES origins_players(id) ON DELETE SET NULL,recipient_id BIGINT REFERENCES origins_players(id) ON DELETE CASCADE,body TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),read_at TIMESTAMPTZ)`);
 await pool.query('CREATE INDEX IF NOT EXISTS origins_pm_recipient ON origins_private_messages(recipient_id,id DESC)');
 const socialId=req=>req.account?.player_id||req.player.id;
 const validId=n=>/^\d{1,15}$/.test(String(n))&&Number(n)>0;
 const clean=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
 const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
 const safe=fn=>async(req,res)=>{try{await fn(req,res)}catch(e){res.status(e.status||(e.code==='23505'?409:500)).json({error:e.status?e.message:e.code==='23505'?'Nom, sigle ou appartenance déjà utilisé.':'Action sociale impossible.'});}};
 const member=async(db,id)=>(await db.query('SELECT m.*,g.name,g.tag,g.description,g.open_join FROM origins_guild_members m JOIN origins_guilds g ON g.id=m.guild_id WHERE m.player_id=$1',[id])).rows[0]||null;
 async function transaction(fn){const c=await pool.connect();try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(9018261)');const value=await fn(c);await c.query('COMMIT');return value}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}
 async function letter(db,to,title,body,guide,senderId){await db.query("INSERT INTO origins_village_events(player_id,kind,message,created_day,details) VALUES($1,'diplomacy',$2,$3,$4::jsonb)",[to,body,typeof worldDay==='function'?worldDay():1,JSON.stringify({title,guide,senderId})]);}
 app.post('/api/social/bio',auth,throttle('social-bio',10,60000),safe(async(req,res)=>{const biography=clean(req.body?.biography,500);await pool.query('INSERT INTO origins_player_profiles(player_id,biography) VALUES($1,$2) ON CONFLICT(player_id) DO UPDATE SET biography=EXCLUDED.biography',[socialId(req),biography]);res.json({ok:true});}));
 app.get('/api/social/messages',auth,throttle('social-read',60,60000),safe(async(req,res)=>{const id=socialId(req);const messages=(await pool.query(`SELECT m.id,m.sender_id,m.recipient_id,m.body,m.created_at,m.read_at,s.name AS sender_name,r.name AS recipient_name FROM origins_private_messages m LEFT JOIN origins_players s ON s.id=m.sender_id JOIN origins_players r ON r.id=m.recipient_id WHERE m.sender_id=$1 OR m.recipient_id=$1 ORDER BY m.id DESC LIMIT 100`,[id])).rows;res.json({me:id,messages});}));
 app.post('/api/social/messages/read',auth,throttle('social-read-mark',60,60000),safe(async(req,res)=>{await pool.query('UPDATE origins_private_messages SET read_at=now() WHERE recipient_id=$1 AND read_at IS NULL',[socialId(req)]);res.json({ok:true});}));
 app.post('/api/social/messages',auth,throttle('social-send',12,60000),safe(async(req,res)=>{const me=socialId(req),to=req.body?.targetId,body=clean(req.body?.body,1000);if(!validId(to)||String(me)===String(to)||!body)fail('Destinataire ou message invalide.');await transaction(async c=>{const target=(await c.query('SELECT id,name FROM origins_players WHERE id=$1',[to])).rows[0];if(!target)fail('Joueur introuvable.',404);const sender=(await c.query('SELECT name FROM origins_players WHERE id=$1',[me])).rows[0];await c.query('INSERT INTO origins_private_messages(sender_id,recipient_id,body) VALUES($1,$2,$3)',[me,to,body]);await letter(c,to,'Message privé de '+sender.name,body,sender.name,me);});res.json({ok:true});}));
 app.get('/api/social/guilds',auth,throttle('guild-read',60,60000),safe(async(req,res)=>{const id=socialId(req),mine=await member(pool,id);const guilds=(await pool.query(`SELECT g.id,g.name,g.tag,g.description,g.open_join,count(m.player_id)::int AS members FROM origins_guilds g JOIN origins_guild_members m ON m.guild_id=g.id GROUP BY g.id ORDER BY members DESC,g.name LIMIT 100`)).rows;const members=mine?(await pool.query('SELECT p.id,p.name,p.race,m.role FROM origins_guild_members m JOIN origins_players p ON p.id=m.player_id WHERE m.guild_id=$1 ORDER BY m.role,p.name',[mine.guild_id])).rows:[];const invites=(await pool.query('SELECT g.id,g.name,g.tag FROM origins_guild_invites i JOIN origins_guilds g ON g.id=i.guild_id WHERE i.player_id=$1',[id])).rows;res.json({me:id,mine,guilds,members,invites});}));
 app.post('/api/social/guilds/action',auth,throttle('guild-action',15,60000),safe(async(req,res)=>{const id=socialId(req),action=req.body?.action;await transaction(async c=>{const mine=await member(c,id);const gid=req.body?.guildId,target=req.body?.targetId;
 if(action==='create'){if(mine)fail('Quitte ton alliance actuelle avant d’en créer une.',409);const name=clean(req.body?.name,40),tag=clean(req.body?.tag,6).toUpperCase(),desc=clean(req.body?.description,400);if(name.length<3||!/^[A-Z0-9]{2,6}$/.test(tag))fail('Nom de 3 à 40 caractères et sigle de 2 à 6 lettres ou chiffres.');const g=(await c.query('INSERT INTO origins_guilds(name,tag,description,open_join) VALUES($1,$2,$3,$4) RETURNING id',[name,tag,desc,req.body?.openJoin!==false])).rows[0];await c.query("INSERT INTO origins_guild_members(player_id,guild_id,role) VALUES($1,$2,'leader')",[id,g.id]);await c.query('DELETE FROM origins_guild_invites WHERE player_id=$1',[id]);}
 else if(action==='join'){if(mine||!validId(gid))fail('Alliance invalide ou tu es déjà membre.',409);const g=(await c.query('SELECT * FROM origins_guilds WHERE id=$1',[gid])).rows[0];if(!g)fail('Alliance introuvable.',404);const invited=(await c.query('SELECT 1 FROM origins_guild_invites WHERE guild_id=$1 AND player_id=$2',[gid,id])).rowCount;if(!g.open_join&&!invited)fail('Invitation nécessaire.',403);const members=Number((await c.query('SELECT count(*) AS n FROM origins_guild_members WHERE guild_id=$1',[gid])).rows[0].n);if(members<1||members>=50)fail('Alliance fermée ou complète.',409);await c.query("INSERT INTO origins_guild_members(player_id,guild_id,role) VALUES($1,$2,'member')",[id,gid]);await c.query('DELETE FROM origins_guild_invites WHERE player_id=$1',[id]);}
 else if(action==='leave'){if(!mine)fail('Tu ne fais partie d’aucune alliance.');if(mine.role==='leader'){const next=(await c.query('SELECT player_id FROM origins_guild_members WHERE guild_id=$1 AND player_id<>$2 ORDER BY joined_at,player_id LIMIT 1',[mine.guild_id,id])).rows[0];if(next)await c.query("UPDATE origins_guild_members SET role='leader' WHERE player_id=$1",[next.player_id]);else{await c.query('DELETE FROM origins_guilds WHERE id=$1',[mine.guild_id]);return;}}await c.query('DELETE FROM origins_guild_members WHERE player_id=$1',[id]);}
 else if(action==='invite'){if(mine?.role!=='leader'||!validId(target)||String(id)===String(target))fail('Seul le chef peut inviter.',403);if(await member(c,target))fail('Ce joueur appartient déjà à une alliance.',409);const result=await c.query('INSERT INTO origins_guild_invites(guild_id,player_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING player_id',[mine.guild_id,target]);if(result.rowCount)await letter(c,target,'Invitation à une alliance','Tu es invité à rejoindre ['+mine.tag+'] '+mine.name+'. Ouvre le menu Alliances.',mine.name,id);}
 else if(action==='kick'){if(mine?.role!=='leader'||!validId(target)||String(id)===String(target))fail('Action réservée au chef.',403);await c.query('DELETE FROM origins_guild_members WHERE guild_id=$1 AND player_id=$2',[mine.guild_id,target]);}
 else if(action==='settings'){if(mine?.role!=='leader')fail('Action réservée au chef.',403);await c.query('UPDATE origins_guilds SET description=$2,open_join=$3 WHERE id=$1',[mine.guild_id,clean(req.body?.description,400),req.body?.openJoin!==false]);}
 else fail('Action inconnue.');
 });res.json({ok:true});}));
 async function stats(id){
 return (await pool.query(`SELECT p.id,p.name,p.race,p.created_at,
 (SELECT count(*)::int FROM origins_people WHERE player_id=p.id AND health>0) population,
 (SELECT count(*)::int FROM origins_discoveries WHERE player_id=p.id) exploration,
 (SELECT count(*)::int FROM origins_workshop_research WHERE player_id=p.id AND completed_at IS NOT NULL) technology,
 (SELECT count(*)::int FROM origins_buildings WHERE player_id=p.id) buildings,
 (SELECT count(*)::int FROM origins_combat_victories WHERE winner_id=p.id) victories,
 (SELECT count(*)::int FROM origins_secondary_cities WHERE player_id=p.id) colonies,
 (SELECT count(*)::int FROM origins_tutorial_claims WHERE player_id=p.id) tutorial
 FROM origins_players p WHERE p.id=$1`,[id])).rows[0];
 }
 async function profile(id){
 const s=await stats(id);if(!s)return null;
 const eligible=ACHIEVEMENTS.filter(a=>Number(s[a.metric])>=a.target).map(a=>a.id);
 if(eligible.length)await pool.query(`INSERT INTO origins_profile_achievements(player_id,achievement_id) SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING`,[id,eligible]);
 const earned=(await pool.query('SELECT achievement_id,unlocked_at FROM origins_profile_achievements WHERE player_id=$1',[id])).rows;
 const unlocked=new Map(earned.map(a=>[a.achievement_id,a.unlocked_at]));
 const extra=(await pool.query('SELECT title_id,biography FROM origins_player_profiles WHERE player_id=$1',[id])).rows[0];const selected=extra?.title_id||null;const guild=await member(pool,id);
 return {player:s,biography:extra?.biography||'',guild:guild?{id:guild.guild_id,name:guild.name,tag:guild.tag,role:guild.role}:null,title:ACHIEVEMENTS.find(a=>a.id===selected&&unlocked.has(a.id))?.title||null,titleId:selected,achievements:ACHIEVEMENTS.map(a=>({...a,progress:unlocked.has(a.id)?a.target:Math.min(a.target,Number(s[a.metric])||0),unlockedAt:unlocked.get(a.id)||null}))};
 }
 app.get('/api/profile',auth,throttle('profile-read',30,60000),async(req,res)=>res.json(await profile(socialId(req))));
 app.get('/api/profile/:id',auth,throttle('profile-public',30,60000),async(req,res)=>{
 if(!/^\d{1,15}$/.test(req.params.id))return res.status(400).json({error:'Profil invalide'});
 const p=await profile(req.params.id);if(!p)return res.status(404).json({error:'Profil introuvable'});res.json(p);
 });
 app.post('/api/profile/title',auth,throttle('profile-title',15,60000),async(req,res)=>{
 const id=socialId(req),title=req.body?.titleId??null;
 const p=await profile(id);if(title!==null&&!p.achievements.some(a=>a.id===title&&a.unlockedAt))return res.status(400).json({error:'Titre non débloqué'});
 await pool.query('INSERT INTO origins_player_profiles(player_id,title_id) VALUES($1,$2) ON CONFLICT(player_id) DO UPDATE SET title_id=EXCLUDED.title_id',[id,title]);
 res.json(await profile(id));
 });
}
