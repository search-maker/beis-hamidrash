import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture,setupCode,emailToken} from './fixture.mjs';
test('Otzaria is fail-closed; only the active, individually authorized release is served',async t=>{
 const {mf,db}=await createFixture();t.after(()=>mf.dispose());
 const preview=async ref=>(await mf.dispatchFetch('https://example.test/api/source-preview?ref='+encodeURIComponent(ref))).json();
 await db.prepare("INSERT INTO otzaria_releases(release_id,permission_ref,netfree_verified,active) VALUES('test-release','test permission','test NetFree',0)").run();
 await db.prepare("INSERT INTO otzaria_books(release_id,book_id,redistribution_evidence,license,attribution) VALUES('test-release','test-book','test authorization','Test license','Test attribution')").run();
 await db.prepare("INSERT INTO otzaria_passages(release_id,book_id,ref,title,version,paragraphs) VALUES('test-release','test-book','Bava Metzia.71b','test title','test edition',?)").bind(JSON.stringify(['test-only text'])).run();
 assert.equal((await preview('Bava Metzia.71b')).provider,'sefaria');
 await db.prepare("UPDATE otzaria_releases SET active=1 WHERE release_id='test-release'").run();
 const result=await preview('Bava Metzia.71b');
 assert.equal(result.provider,'otzaria');assert.deepEqual(result.paragraphs,['test-only text']);
 assert.match(result.credit,/אוצריא/);assert.equal(result.attribution,'Test attribution');
 assert.equal((await preview('Bava Metzia.72b')).reason,'no-open-version');
 await db.prepare("UPDATE otzaria_releases SET active=0").run();
 assert.equal((await preview('Bava Metzia.71b')).provider,'sefaria');
 const denied=await mf.dispatchFetch('https://example.test/api/source-correction',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({ref:'Bava Metzia.71b',provider:'sefaria',original:'a',correction:'b'})});
 assert.equal(denied.status,401);
});

test('source correction queues only the agreed recipients and no account details',async t=>{
 const {mf,db,mails}=await createFixture();t.after(()=>mf.dispose());
 let cookie='';
 async function post(path,body){
  const response=await mf.dispatchFetch('https://example.test/api/'+path,{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
  const set=response.headers.get('Set-Cookie');if(set)cookie=set.split(';')[0];
  return {status:response.status,data:await response.json()};
 }
 const email='test-owner@example.test';
 assert.equal((await post('register',{name:'Test Owner',handle:'testowner',email,password:'test-only-long-password',accept:true,adminCode:setupCode})).status,200);
 assert.equal((await post('email/verify',{token:emailToken(mails,email)})).status,200);
 const payload={ref:'Bava Metzia.71b',provider:'sefaria',version:'test edition',original:'old',correction:'new'};
 assert.equal((await post('source-correction',{...payload,provider:'otzaria'})).status,409);
 assert.equal((await post('source-correction',payload)).data.queued,true);
 await db.prepare("INSERT INTO otzaria_releases(release_id,permission_ref,netfree_verified,active) VALUES('test-release','test permission','test NetFree',1)").run();
 assert.equal((await post('source-correction',payload)).data.queued,true);
 const rows=(await db.prepare("SELECT recipient,body FROM mail_outbox WHERE id LIKE 'source-correction:%' ORDER BY recipient").all()).results;
 assert.deepEqual(rows.map(r=>r.recipient),['corrections@sefaria.org','corrections@sefaria.org','otzaria.1@gmail.com']);
 assert(rows.every(r=>!r.body.includes(email)&&r.body.includes('Bava Metzia.71b')));
 assert.equal((await post('source-correction',payload)).status,429);
});

test('private R2 objects are fetched only for active indexed references and verified',async t=>{
 const {mf,db}=await createFixture();t.after(()=>mf.dispose());
 const bucket=await mf.getR2Bucket('OTZARIA_BOOKS');
 const bytes=new Uint8Array(await new Response(new Blob([JSON.stringify(['R2 fixture'])]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 const hash=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
 const key='otzaria/test-r2/'+hash+'.json.gz';
 await bucket.put(key,bytes);
 await db.prepare("INSERT INTO otzaria_releases(release_id,permission_ref,netfree_verified,active) VALUES('test-r2','test permission','test NetFree',0)").run();
 await db.prepare("INSERT INTO otzaria_books(release_id,book_id,redistribution_evidence,license,attribution,title,page_count) VALUES('test-r2','0123456789abcdef0123456789abcdef','test','test','test','test',1)").run();
 const ref='Otzaria.0123456789abcdef0123456789abcdef.1';
 await db.prepare("INSERT INTO otzaria_passages(release_id,book_id,ref,title,version,paragraphs,object_key,object_sha256) VALUES('test-r2','0123456789abcdef0123456789abcdef',?,'test','test','[]',?,?)").bind(ref,key,hash).run();
 const preview=async()=>(await mf.dispatchFetch('https://example.test/api/source-preview?ref='+ref)).json();
 assert.deepEqual((await preview()).paragraphs,[]);
 await db.prepare("UPDATE otzaria_releases SET active=1 WHERE release_id='test-r2'").run();
 assert.deepEqual((await preview()).paragraphs,['R2 fixture']);
 await bucket.put(key,'tampered');
 assert.deepEqual((await preview()).paragraphs,[]);
});
