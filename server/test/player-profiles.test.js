import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import express from 'express';
import {once} from 'node:events';
import {ACHIEVEMENTS,installPlayerProfiles} from '../player-profiles.js';

test('achievement catalogue has unique IDs and valid thresholds',()=>{
 assert.equal(ACHIEVEMENTS.length,18);
 assert.equal(new Set(ACHIEVEMENTS.map(a=>a.id)).size,18);
 for(const a of ACHIEVEMENTS)assert.ok(Number.isInteger(a.target)&&a.target>0);
});
test('profiles on isolated PostgreSQL', {skip:!process.env.PROFILE_TEST_DATABASE_URL},async t=>{
 const url=new URL(process.env.PROFILE_TEST_DATABASE_URL);
 assert.ok(['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname==='/profiles_test','Only disposable local test database allowed');
 const pool=new pg.Pool({connectionString:url.href});
 t.after(()=>pool.end());
 await pool.query(`
 CREATE TABLE origins_players(id BIGINT PRIMARY KEY,name TEXT,race TEXT,created_at TIMESTAMPTZ DEFAULT now(),token_hash TEXT);
 CREATE TABLE origins_people(player_id BIGINT,health INT);
 CREATE TABLE origins_discoveries(player_id BIGINT);
 CREATE TABLE origins_workshop_research(player_id BIGINT,completed_at TIMESTAMPTZ);
 CREATE TABLE origins_buildings(player_id BIGINT);
 CREATE TABLE origins_combat_victories(winner_id BIGINT);
 CREATE TABLE origins_secondary_cities(player_id BIGINT);
 CREATE TABLE origins_tutorial_claims(player_id BIGINT);
 INSERT INTO origins_players(id,name,race,token_hash) VALUES(1,'Alpha','human','secret1'),(2,'Beta','elf','secret2');
 INSERT INTO origins_people VALUES(1,100),(1,100),(1,0),(2,100);
 `);
 let server;
 async function boot(){
 const app=express();app.use(express.json());
 const auth=(req,res,next)=>{const id=req.get('X-Test-Player');if(!['1','2'].includes(id))return res.sendStatus(401);req.player={id:Number(id)};next()};
 await installPlayerProfiles({app,pool,auth,throttle:()=> (_req,_res,next)=>next()});
 app.use((err,req,res,next)=>res.status(500).json({error:err.message}));
 server=app.listen(0,'127.0.0.1');await once(server,'listening');
 }
 async function request(path,body,player='1'){
 const headers={'Content-Type':'application/json'};if(player)headers['X-Test-Player']=player;
 const res=await fetch('http://127.0.0.1:'+server.address().port+path,{headers,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:res.status,data:await res.json().catch(()=>null)};
 }
 await boot();t.after(()=>new Promise(resolve=>server.close(resolve)));
 let r=await request('/api/profile');assert.equal(r.status,200);assert.equal(r.data.player.population,2);assert.equal(r.data.achievements.length,18);
 assert.ok(r.data.achievements.find(a=>a.id==='founder').unlockedAt);
 assert.equal(r.data.achievements.find(a=>a.id==='village').unlockedAt,null);
 assert.equal((await request('/api/profile/title',{titleId:'legend'})).status,400);
 assert.equal((await request('/api/profile/title',{titleId:'founder'})).data.title,'Fondateur');
 const publicProfile=await request('/api/profile/1',undefined,'2');assert.equal(publicProfile.data.title,'Fondateur');assert.equal(publicProfile.data.player.token_hash,undefined);
 assert.equal((await request('/api/profile',undefined,null)).status,401);
 assert.equal((await request('/api/profile/999')).status,404);
 assert.equal((await request('/api/profile/invalid')).status,400);
 await pool.query('UPDATE origins_people SET health=0 WHERE player_id=1');
 await new Promise(resolve=>server.close(resolve));await boot();
 r=await request('/api/profile');assert.equal(r.data.player.population,0);assert.equal(r.data.title,'Fondateur');assert.ok(r.data.achievements.find(a=>a.id==='founder').unlockedAt);
 assert.equal((await request('/api/profile/title',{titleId:null})).data.title,null);
});
