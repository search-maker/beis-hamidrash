import {test} from 'node:test';
import assert from 'node:assert/strict';
import gateway from '../gateway/public/_worker.js';
import {createFixture,setupCode} from './fixture.mjs';

test('Pages gateway preserves session cookies and rejects foreign-origin writes through the forum',async t=>{
 const {mf}=await createFixture();t.after(()=>mf.dispose());
 const env={FORUM:{fetch:async request=>mf.dispatchFetch(request.url,{
   method:request.method,headers:Object.fromEntries(request.headers),
   body:['GET','HEAD'].includes(request.method)?undefined:await request.arrayBuffer()
 })}};
 const origin='https://example.test';
 const body=JSON.stringify({name:'Gateway owner',handle:'gateway-owner',email:'gateway@example.test',password:'Gateway-password-12345',accept:true,adminCode:setupCode});
 const register=await gateway.fetch(new Request(origin+'/api/register',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body}),env);
 assert.equal(register.status,200);
 const cookie=register.headers.get('Set-Cookie');assert.match(cookie,/HttpOnly/);
 const me=await gateway.fetch(new Request(origin+'/api/me',{headers:{Cookie:cookie.split(';')[0]}}),env);
 assert.equal((await me.json()).me.handle,'gateway-owner');
 const hostile=await gateway.fetch(new Request(origin+'/api/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://foreign.example.test'},body:JSON.stringify({handle:'gateway-owner',password:'Gateway-password-12345'})}),env);
 assert.equal(hostile.status,403);
 const page=await gateway.fetch(new Request(origin+'/'),env);
 assert.equal(page.status,200);assert.match(await page.text(),/id="catalog"/);
 const old=await mf.dispatchFetch('https://beis-hamidrash.old-account.workers.dev/api/me?view=account',{redirect:'manual'});
 assert.equal(old.status,308);
 assert.equal(old.headers.get('Location'),origin+'/api/me?view=account');
});
