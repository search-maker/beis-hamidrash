import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sendMail,checkMail} from '../src/mail.js';

test('Resend sends a private recipient and escapes Hebrew HTML without exposing its API key',async t=>{
 const env={MAIL_PROVIDER:'resend',RESEND_API_KEY:'test-only-key',MAIL_FROM:'forum@example.test',APP_ORIGIN:'https://example.test'};
 let captured;
 t.mock.method(globalThis,'fetch',async(url,options)=>{captured={url,options,body:JSON.parse(options.body)};return Response.json({id:'test-only'});});
 await sendMail(env,'member@example.test','אישור חשבון','שלום <משתתף>','https://example.test/#verify-email/test');
 assert.equal(captured.url,'https://api.resend.com/emails');
 assert.equal(captured.options.headers.Authorization,'Bearer test-only-key');
 assert.deepEqual(captured.body.to,['member@example.test']);
 assert.match(captured.body.html,/&lt;משתתף&gt;/);
 assert(!JSON.stringify(captured.body).includes(env.RESEND_API_KEY));
});

test('Mail configuration rejects missing provider credentials and insecure public origins',()=>{
 const base={MAIL_FROM:'forum@example.test',APP_ORIGIN:'https://example.test',MAIL_PROVIDER:'resend'};
 assert.throws(()=>checkMail(base));
 assert.throws(()=>checkMail({...base,RESEND_API_KEY:'test-only',APP_ORIGIN:'http://example.test'}));
 assert.equal(checkMail({...base,RESEND_API_KEY:'test-only'}).provider,'resend');
});
