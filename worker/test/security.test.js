import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {verifySignup,peerIp,limit,readBody} from '../src/security.js';
import worker from '../src/index.js';
const request=new Request('https://app.example/api/rpc',{headers:{'CF-Connecting-IP':'192.0.2.1','X-Forwarded-For':'1.2.3.4'}});
function environment(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../migrations/0002_signup_security.sql',import.meta.url),'utf8'));
 return {TURNSTILE_SITE_KEY:'test-site',TURNSTILE_SECRET_KEY:'test-secret',TURNSTILE_HOSTNAMES:'app.example',
 DB:{prepare(sql){return {bind(...args){return {run:async()=>({meta:{changes:db.prepare(sql).run(...args).changes}})};}};}}};
}

const good=()=>({success:true,hostname:'app.example',action:'signup',challenge_ts:new Date().toISOString()});
test('Turnstile validates hostname/action/age and rejects replay across requests',async()=>{
 const env=environment();const fetcher=async()=>Response.json(good());
 await verifySignup(request,env,'one-use',fetcher);
 await assert.rejects(verifySignup(request,env,'one-use',fetcher),e=>e.status===403);
 for(const change of [{success:false},{hostname:'attacker.example'},{action:'login'},{challenge_ts:new Date(Date.now()-301000).toISOString()}]) await assert.rejects(verifySignup(request,env,crypto.randomUUID(),async()=>Response.json({...good(),...change})),e=>e.status===403);
});
test('Turnstile fails closed for missing configuration, bad input and provider errors',async()=>{
 const env=environment();
 await assert.rejects(verifySignup(request,{},'token'),e=>e.status===503);
 for(const value of ['',null,{},'x'.repeat(2049)])await assert.rejects(verifySignup(request,env,value),e=>e.status===400);
 await assert.rejects(verifySignup(request,env,'token',async()=>{throw new Error('timeout');}),e=>e.status===503);
});
test('IP identity ignores spoofed forwarding headers and rate limits return 429',async()=>{
 assert.equal(peerIp(request),'192.0.2.1');
 assert.equal(peerIp(new Request('https://app.example',{headers:{'X-Forwarded-For':'1.2.3.4'}})),'unknown-peer');
 let seen;await assert.rejects(limit({AUTH_LIMITER:{limit:async p=>{seen=p.key;return{success:false};}}},'AUTH_LIMITER','192.0.2.1'),e=>e.status===429);
 assert.equal(seen.length,64);assert(!seen.includes('192.0.2.1'));
});
test('oversized streams are rejected before JSON parsing',async()=>{
 const req=new Request('https://app.example',{method:'POST',body:'x'.repeat(100)});
 await assert.rejects(readBody(req,50),e=>e.status===413);
});
test('API blocks cross-site requests, malformed params and denied network quota',async()=>{
 const make=(body,headers={})=>new Request('https://app.example/api/rpc',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 const allow={AUTH_LIMITER:{limit:async()=>({success:true})}};
 assert.equal((await worker.fetch(make({op:'getAuthConfig'},{'Sec-Fetch-Site':'cross-site'}),allow)).status,403);
 assert.equal((await worker.fetch(make({op:'getAuthConfig',params:[]}),allow)).status,400);
 const blocked=await worker.fetch(make({op:'getAuthConfig'}),{AUTH_LIMITER:{limit:async()=>({success:false})}});
 assert.equal(blocked.status,429);assert.equal(blocked.headers.get('Retry-After'),'60');
 const noKeys=await worker.fetch(make({op:'signUp',params:{email:'alice@fantasy-app.internal',password:'Password123!'}}),allow);
 assert.equal(noKeys.status,503);
});
