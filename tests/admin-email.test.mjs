import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,setupCode,emailToken} from './fixture.mjs';

test('An admin who verifies email later receives existing pending registrations once',async t=>{
 let failDigest=true;
 const {mf,db,mails}=await createFixture({failMail:m=>failDigest&&m.subject==='בקשות הרשמה ממתינות — בית המדרש'});
 t.after(()=>mf.dispose());
 const call=async(path,body)=>{
   const response=await mf.dispatchFetch('https://example.test/api/'+path,{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify(body)});
   return {status:response.status,data:await response.json()};
 };
 const register=(handle,extra={})=>({name:handle,handle,email:handle+'@example.test',password:'test-only-password-12345',accept:true,...extra});
 assert.equal((await call('register',register('late-admin',{adminCode:setupCode}))).status,200);
 assert.equal((await call('register',register('waiting-member'))).status,200);
 assert.equal(mails.filter(m=>m.subject==='בקשת הרשמה חדשה — בית המדרש').length,0,'Unverified admins must not receive private application details');
 const token=emailToken(mails,'late-admin@example.test');assert(token);
 assert.equal((await call('email/verify',{token})).status,200);
 const summaries=mails.filter(m=>m.subject==='בקשות הרשמה ממתינות — בית המדרש');
 assert.equal(summaries.length,1);assert.deepEqual(summaries[0].to,[{email:'late-admin@example.test'}]);
 assert.match(summaries[0].textContent,/waiting-member/);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM mail_outbox').first()).n,1,'Failed summaries are retained for retry');
 assert.equal((await call('email/verify',{token})).status,400);
 assert.equal(mails.filter(m=>m.subject==='בקשות הרשמה ממתינות — בית המדרש').length,1,'Reusing verification must not send the summary again');
 failDigest=false;await db.prepare('UPDATE mail_outbox SET next_attempt_at=0').run();
 assert.equal((await call('register',register('next-member'))).status,200);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM mail_outbox').first()).n,0);
 assert(mails.some(m=>m.subject==='בקשת הרשמה חדשה — בית המדרש'&&m.to[0].email==='late-admin@example.test'));
});
