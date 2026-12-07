import test from 'node:test';
import assert from 'node:assert/strict';
import {installLabSurvival,survivalCsv,survivalSchema} from '../lab-survival.js';

test('quotes separators and line breaks and protects spreadsheet formulas',()=>{
 assert.equal(survivalCsv(['label','at'],[
  {label:'=1+1',at:new Date('2026-12-07T12:00:00Z')},{label:'a;"b"\nc'}
 ]),"\ufefflabel;at\r\n\"'=1+1\";\"2026-12-07T12:00:00.000Z\"\r\n\"a;\"\"b\"\"\nc\";\"\"\r\n");
});

test('exposes read-only exports scoped to the current run, and rejects unknown file names',async()=>{
 let handler;const queries=[];
 await installLabSurvival({app:{get(path,limit,fn){
  assert.equal(path,'/api/simulation/survival/:kind.csv');handler=fn;
 }},pool:{async query(sql){queries.push(sql);return {rows:[]};}},throttle:()=>()=>{}});
 assert.equal(queries[0],survivalSchema);
 const reply={status:null,headers:{},set(k,v){this.headers[k]=v;return this;},
  attachment(name){this.name=name;return this;},type(type){this.mime=type;return this;},
  send(body){this.body=body;return this;},sendStatus(n){this.status=n;return this;}};
 await handler({params:{kind:'__proto__'}},reply);
 assert.equal(reply.status,404);
 assert.equal(queries.length,1);
 for(const kind of ['stocks','ruptures']){
  await handler({params:{kind}},reply);
  assert.match(queries.at(-1),/WHERE run_started_at=\(SELECT started_at FROM metropolis_world_meta WHERE id=1\)/);
  assert.equal(reply.name,'metropolis-labo-'+kind+'.csv');
  assert.equal(reply.headers['Cache-Control'],'no-store');
  assert.equal(reply.mime,'text/csv');
  assert.equal(reply.body.split('\r\n').length,2);
 }
});
