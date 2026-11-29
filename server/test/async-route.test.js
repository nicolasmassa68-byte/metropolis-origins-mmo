import test from 'node:test';
import assert from 'node:assert/strict';
import {installAsyncRouteSafety} from '../async-route.js';
function appMock(){
 const registered={};
 const app={
  get(path,...handlers){
   if(!handlers.length)return 'setting:'+path;
   registered[path]=handlers;
   return this;
  },
  post(path,...handlers){registered[path]=handlers;return this;},
  put(path,...handlers){registered[path]=handlers;return this;},
  patch(path,...handlers){registered[path]=handlers;return this;},
  delete(path,...handlers){registered[path]=handlers;return this;}
 };
 return {app,registered};
}
test('async route errors are forwarded to Express instead of remaining unhandled',async()=>{
 const {app,registered}=appMock();
 installAsyncRouteSafety(app);
 app.get('/fail',async()=>{throw new Error('database connection unavailable')});
 const failure=await new Promise((resolve,reject)=>{
  registered['/fail'][0]({}, {},error=>error?resolve(error):reject(Error('missing error')));
 });
 assert.equal(failure.message,'database connection unavailable');
});
test('synchronous errors also reach the error handler',()=>{
 const {app,registered}=appMock();installAsyncRouteSafety(app);
 app.post('/sync',()=>{throw new Error('bad input')});
 let error=null;registered['/sync'][0]({}, {},e=>{error=e});
 assert.equal(error?.message,'bad input');
});
test('middleware chain and Express getter semantics are retained',()=>{
 const {app,registered}=appMock();installAsyncRouteSafety(app);
 const middleware=(req,res,next)=>next();
 app.get('/ok',middleware,(req,res)=>{res.status=200});
 assert.equal(registered['/ok'].length,2);
 assert.equal(app.get('trust proxy'),'setting:trust proxy');
});
