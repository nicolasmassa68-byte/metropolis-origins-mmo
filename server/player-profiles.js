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
export async function installPlayerProfiles({app,pool,auth,throttle}){
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_profile_achievements(player_id BIGINT NOT NULL REFERENCES origins_players(id) ON DELETE CASCADE,achievement_id TEXT NOT NULL,unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(player_id,achievement_id))`);
 await pool.query(`CREATE TABLE IF NOT EXISTS origins_player_profiles(player_id BIGINT PRIMARY KEY REFERENCES origins_players(id) ON DELETE CASCADE,title_id TEXT)`);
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
 const selected=(await pool.query('SELECT title_id FROM origins_player_profiles WHERE player_id=$1',[id])).rows[0]?.title_id||null;
 return {player:s,title:ACHIEVEMENTS.find(a=>a.id===selected&&unlocked.has(a.id))?.title||null,titleId:selected,achievements:ACHIEVEMENTS.map(a=>({...a,progress:unlocked.has(a.id)?a.target:Math.min(a.target,Number(s[a.metric])||0),unlockedAt:unlocked.get(a.id)||null}))};
 }
 app.get('/api/profile',auth,throttle('profile-read',30,60000),async(req,res)=>res.json(await profile(req.player.id)));
 app.get('/api/profile/:id',auth,throttle('profile-public',30,60000),async(req,res)=>{
 if(!/^\d{1,15}$/.test(req.params.id))return res.status(400).json({error:'Profil invalide'});
 const p=await profile(req.params.id);if(!p)return res.status(404).json({error:'Profil introuvable'});res.json(p);
 });
 app.post('/api/profile/title',auth,throttle('profile-title',15,60000),async(req,res)=>{
 const id=req.player.id,title=req.body?.titleId??null;
 const p=await profile(id);if(title!==null&&!p.achievements.some(a=>a.id===title&&a.unlockedAt))return res.status(400).json({error:'Titre non débloqué'});
 await pool.query('INSERT INTO origins_player_profiles(player_id,title_id) VALUES($1,$2) ON CONFLICT(player_id) DO UPDATE SET title_id=EXCLUDED.title_id',[id,title]);
 res.json(await profile(id));
 });
}
