import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createFixture as instance, setupCode, mailboxes, emailToken } from './fixture.mjs';
import { ownerRecoveryStatement, ownerEmail, ownerName } from '../scripts/restore-owner.mjs';
const pass='test-only-password-123';
const catalog=JSON.parse(readFileSync('src/catalog.json','utf8'));
const bid=Object.keys(catalog.branches)[0];
const otherBid=Object.keys(catalog.branches)[1];
const side=catalog.branches[bid].sides[0];
function client(mf,ip='192.0.2.1',autoVerify=true) {
 let cookie='';
 return {
  get cookie(){return cookie;},
  async call(path,method='GET',body,options={}) {
   const headers={'CF-Connecting-IP':ip,...(cookie?{Cookie:cookie}:{}),...(body!==undefined?{'Content-Type':'application/json',Origin:'https://example.test'}:{}),...options.headers};
   const response=await mf.dispatchFetch('https://example.test/api/'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
   const set=response.headers.get('Set-Cookie');if(set) cookie=set.split(';')[0];
   const data=await response.json();
   if(path==='register' && response.status===200 && autoVerify){
    const token=mailboxes.get(mf).findLast(m=>m.to[0].email===body.email.toLowerCase()&&m.textContent.includes('#verify-email/'))?.textContent.match(/#verify-email\/([a-f0-9]{64})/)?.[1];
    assert(token,'Registration must send verification email');
    assert.equal((await this.call('email/verify','POST',{token})).status,200);
    data.me=(await this.call('me')).data.me;
   }
   return {status:response.status,data,headers:response.headers};
  }
 };
}
const registration=(h,extra={})=>({name:h,handle:h,email:h+'@example.test',password:pass,accept:true,...extra});
const position=(extra={})=>({branchId:bid,side,thesis:'עמדה לבדיקה',evidence:'ראיה',rebuttal:'דיון',sources:['מקור'],status:'open',expectedUpdatedAt:null,...extra});

test('Real Workers + D1 registration, permissions, content, and recovery',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.1'), member=client(mf,'192.0.2.2'), visitor=client(mf,'192.0.2.3');
 let uid,pid,recoveryCode,ownerId;
 await t.test('owner setup is protected, and public data contains no credentials',async()=>{
  assert.equal((await visitor.call('me')).data.ownerReady,false);
  assert.equal((await owner.call('register','POST',registration('owner'))).status,400);
  assert.equal((await owner.call('register','POST',registration('owner',{adminCode:'wrong'}))).status,403);
  const r=await owner.call('register','POST',registration('owner',{adminCode:setupCode}));
  assert.equal(r.status,200);assert.equal(r.data.me.role,'admin');ownerId=r.data.me.id;
  assert.match(r.headers.get('Set-Cookie'),/HttpOnly; SameSite=Strict; Path=\/; Max-Age=604800; Secure/);
  assert.equal((await visitor.call('me')).data.ownerReady,true);
  assert(!JSON.stringify(r.data.me).includes('hash'));
  const stored=await db.prepare('SELECT * FROM users WHERE id=?').bind(ownerId).first();
  assert.notEqual(stored.password_hash,pass);assert.match(stored.password_hash,/^pbkdf2\$/);
 });
 await t.test('registration cannot grant itself admin or approved status',async()=>{
  const r=await member.call('register','POST',registration('member',{role:'admin',status:'approved',applicationNote:'הערה פרטית'}));
  assert.equal(r.status,200);assert.equal(r.data.me.role,'member');assert.equal(r.data.me.status,'pending');
  uid=r.data.me.id;recoveryCode=r.data.recoveryCode;
  assert.equal((await member.call('position','PUT',position())).status,403);
  assert.equal((await member.call('admin')).status,403);
  assert.equal((await visitor.call('admin')).status,401);
  assert.equal((await member.call('admin/user','POST',{id:uid,status:'approved'})).status,403);
  assert.equal((await visitor.call('register','POST',registration('MEMBER'))).status,409);
 });
 await t.test('CSRF, wrong methods, invalid branches, input limits are rejected',async()=>{
  assert.equal((await owner.call('admin/user','POST',{id:uid,status:'approved'},{headers:{Origin:'https://evil.test'}})).status,403);
  assert.equal((await owner.call('admin/user','POST',{id:uid,status:'approved'},{headers:{Origin:''}})).status,403);
  assert.equal((await visitor.call('admin/user')).status,405);
  assert.equal((await visitor.call('branch?id=__proto__')).status,404);
  assert.equal((await visitor.call('branch?id=missing')).status,404);
  assert.equal((await member.call('profile','PUT',{name:'x'.repeat(66000),currentPassword:pass})).status,413);
 });
 await t.test('owner approves a member and protects owner account',async()=>{
  assert.equal((await owner.call('admin/user','POST',{id:ownerId,status:'blocked'})).status,403);
  assert.equal((await owner.call('admin/user','POST',{id:uid,status:'approved'})).status,200);
  assert.equal((await member.call('me')).data.me.status,'approved');
  const r=await owner.call('admin');assert.equal(r.status,200);
  assert.equal(r.data.audit[0].new_status,'approved');
  assert.equal(r.data.users.find(x=>x.id===uid).application_note,'הערה פרטית');
  assert(!JSON.stringify(r.data).includes('password_hash'));
 });
 await t.test('positions persist and updates retain previous version atomically',async()=>{
  assert.equal((await member.call('position','PUT',position())).status,200);
  let branch=(await visitor.call('branch?id='+bid)).data;
  assert.equal(branch.positions.length,1);const p=branch.positions[0];pid=p.id;
  assert.equal(p.name,'member');assert.deepEqual(p.sources,['מקור']);
  const revisions=await Promise.all([
   member.call('position','PUT',position({thesis:'נוסח שני',expectedUpdatedAt:p.updatedAt})),
   member.call('position','PUT',position({thesis:'נוסח מקביל',expectedUpdatedAt:p.updatedAt}))
  ]);
  assert.deepEqual(revisions.map(x=>x.status).sort(),[200,409]);
  assert.equal((await visitor.call('history?id='+pid)).data.history[0].thesis,'עמדה לבדיקה');
  assert.equal((await member.call('position','PUT',position({userId:ownerId}))).status,409);
 });
 await t.test('comments, proposals and editorial updates use the original UI contract',async()=>{
  assert.equal((await member.call('comment','POST',{branchId:bid,text:'תגובה',targetId:pid})).status,200);
  assert.equal((await member.call('comment','POST',{branchId:otherBid,text:'תגובה',targetId:pid})).status,404);
  assert.equal((await member.call('proposal','POST',{topicId:catalog.branches[bid].topicId,branchId:bid,title:'תיקון',text:'פירוט'})).status,200);
  assert.equal((await member.call('admin/editorial','PUT',{branchId:bid,summary:'סיכום',agreements:[],questions:[],status:'open'})).status,403);
  assert.equal((await owner.call('admin/editorial','PUT',{branchId:bid,summary:'סיכום',agreements:['הסכמה'],questions:['שאלה'],status:'disputed'})).status,200);
  const branch=(await visitor.call('branch?id='+bid)).data;
  assert.equal(branch.comments[0].text,'תגובה');assert.equal(branch.editorial.summary,'סיכום');
  const proposal=(await owner.call('admin')).data.proposals[0];
  assert.equal((await owner.call('admin/proposal','POST',{id:proposal.id,status:'reviewed'})).status,200);
 });
 await t.test('moderation hides position, its history and attached comments from public access',async()=>{
  assert.equal((await member.call('admin/moderate','POST',{type:'position',id:pid,hidden:true})).status,403);
  assert.equal((await owner.call('admin/moderate','POST',{type:'position',id:pid,hidden:true})).status,200);
  const branch=(await visitor.call('branch?id='+bid)).data;
  assert.equal(branch.positions.length,0);assert.equal(branch.comments.length,0);
  assert.equal((await visitor.call('history?id='+pid)).status,404);
  assert.equal((await owner.call('history?id='+pid)).status,200);
  assert.equal((await member.call('position','PUT',position())).status,403);
  assert.equal((await owner.call('branch?id='+bid)).data.positions[0].hidden,true);
  assert.equal((await owner.call('admin/moderate','POST',{type:'position',id:pid,hidden:false})).status,200);
  assert.equal((await visitor.call('branch?id='+bid)).data.positions.length,1);
 });
 await t.test('profile requires current password and changing password revokes other sessions',async()=>{
  const second=client(mf,'192.0.2.4');assert.equal((await second.call('login','POST',{handle:'member',password:pass})).status,200);
  assert.equal((await member.call('profile','PUT',{name:'member',email:'member@example.test',currentPassword:'incorrect'})).status,403);
  assert.equal((await member.call('profile','PUT',{name:'שם חדש',email:'member@example.test',currentPassword:pass})).status,400);
  assert.equal((await member.call('profile','PUT',{email:'member@example.test',currentPassword:pass,password:'changed-password-123'})).status,200);
  assert.equal((await second.call('me')).data.me,null);
  assert.equal((await member.call('me')).data.me.name,'member');
  assert.equal((await second.call('login','POST',{handle:'member',password:pass})).status,401);
 });
 await t.test('email password reset is single-use and revokes every old session',async()=>{
  const recovery=client(mf,'192.0.2.5');
  assert.equal((await recovery.call('recover','POST',{email:'member@example.test'})).status,200);
  const mail=mailboxes.get(mf).findLast(m=>m.to[0].email==='member@example.test'&&m.textContent.includes('#reset-password/'));
  const token=mail.textContent.match(/#reset-password\/([a-f0-9]{64})/)[1];
  const r=await recovery.call('password/reset','POST',{token,password:pass});assert.equal(r.status,200);
  assert.equal((await member.call('me')).data.me,null);
  assert.equal((await recovery.call('password/reset','POST',{token,password:pass})).status,400);
  assert.equal((await recovery.call('login','POST',{handle:'member',password:pass})).status,200);
  assert.equal((await owner.call('admin/user','POST',{id:uid,status:'blocked'})).status,200);
  assert.equal((await recovery.call('me')).data.me,null);
  assert.equal((await recovery.call('position','PUT',position())).status,401);
  assert.equal((await recovery.call('login','POST',{handle:'member',password:pass})).status,401);
  const count=mailboxes.get(mf).length;
  assert.equal((await recovery.call('recover','POST',{email:'member@example.test'})).status,200);
  assert.equal(mailboxes.get(mf).length,count,'Blocked accounts cannot receive password reset links');
 });
 await t.test('logout clears server session; wrong password attempts are limited',async()=>{
  assert.equal((await owner.call('logout','POST',{})).status,200);
  assert.equal((await owner.call('me')).data.me,null);
  const abuse=client(mf,'192.0.2.100');
  for(let i=0;i<10;i++) assert.equal((await abuse.call('login','POST',{handle:'unknown',password:pass})).status,401);
  assert.equal((await abuse.call('login','POST',{handle:'unknown',password:pass})).status,429);
 });
});

test('Concurrent owner registrations cannot create two owners',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const a=client(mf,'192.0.2.10'),b=client(mf,'192.0.2.11');
 const result=await Promise.all([a.call('register','POST',registration('owner-a',{adminCode:setupCode})),b.call('register','POST',registration('owner-b',{adminCode:setupCode}))]);
 assert(result.every(x=>[200,409].includes(x.status)));
 assert.equal(result.filter(x=>x.data.me?.role==='admin').length,1);
 // A request that observes the new owner may register normally as a pending member.
 for(const r of result) if(r.data.me?.role==='member') assert.equal(r.data.me.status,'pending');
 assert.equal((await db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin'").first()).n,1);
});

test('Owner can appoint additional admins and revoke access; other users cannot manage roles',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.40'),member=client(mf,'192.0.2.41'),second=client(mf,'192.0.2.42');
 const o=await owner.call('register','POST',registration('founder',{adminCode:setupCode}));
 assert.equal(o.data.me.isOwner,true);
 const m=await member.call('register','POST',registration('editor',{isOwner:true,is_owner:1,role:'admin'}));
 const uid=m.data.me.id;assert.equal(m.data.me.isOwner,false);
 assert.equal((await member.call('admin/role','POST',{id:uid,role:'admin',currentPassword:pass})).status,403);
 assert.equal((await owner.call('admin/role','POST',{id:uid,role:'admin',currentPassword:pass})).status,403,'Pending accounts must be approved first');
 assert.equal((await owner.call('admin/user','POST',{id:uid,status:'approved'})).status,200);
 assert.equal((await owner.call('admin/role','POST',{id:uid,role:'admin',currentPassword:'wrong'})).status,403);
 assert.equal((await owner.call('admin/role','POST',{id:o.data.me.id,role:'member',currentPassword:pass})).status,403);
 assert.equal((await owner.call('admin/role','POST',{id:uid,role:'admin',currentPassword:pass})).status,200);
 assert.equal((await db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin'").first()).n,2);
 assert.equal((await member.call('me')).data.me,null,'Role changes revoke old sessions');
 const login=await member.call('login','POST',{handle:'editor',password:pass});
 assert.equal(login.data.me.role,'admin');assert.equal(login.data.me.isOwner,false);
 assert.equal((await member.call('admin')).status,200);
 assert.equal((await member.call('admin/editorial','PUT',{branchId:bid,summary:'סיכום מנהל נוסף',agreements:[],questions:[],status:'open'})).status,200);
 const r=await second.call('register','POST',registration('another-user'));
 assert.equal((await member.call('admin/user','POST',{id:r.data.me.id,status:'approved'})).status,200);
 assert.equal((await member.call('admin/role','POST',{id:r.data.me.id,role:'admin',currentPassword:pass})).status,403);
 assert.equal((await member.call('admin/user','POST',{id:o.data.me.id,status:'blocked'})).status,403);
 assert.equal((await owner.call('admin/role','POST',{id:uid,role:'member',currentPassword:pass})).status,200);
 assert.equal((await member.call('admin')).status,401);
 assert.equal((await member.call('login','POST',{handle:'editor',password:pass})).data.me.role,'member');
 assert.equal((await member.call('admin')).status,403);
 const audit=(await owner.call('admin')).data.audit.filter(x=>x.action==='user_role');
 assert.equal(audit.length,2);assert.equal(audit[0].new_status,'member');
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM users WHERE is_owner=1').first()).n,1);
 await assert.rejects(()=>db.prepare("UPDATE users SET role='member' WHERE is_owner=1").run(),/founder account is protected/);
});

test('Registration and approval emails reach the applicant, and registration notifies every verified admin separately',async t=>{
 const {mf,mails}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.50'),editor=client(mf,'192.0.2.51'),applicant=client(mf,'192.0.2.52',false);
 await owner.call('register','POST',registration('mail-owner',{adminCode:setupCode}));
 const e=await editor.call('register','POST',registration('mail-editor'));
 await owner.call('admin/user','POST',{id:e.data.me.id,status:'approved'});
 assert(mails.some(m=>m.to[0].email==='mail-editor@example.test'&&m.subject==='החשבון אושר — בית המדרש'));
 await owner.call('admin/role','POST',{id:e.data.me.id,role:'admin',currentPassword:pass});
 const start=mails.length;
 const r=await applicant.call('register','POST',registration('applicant'));
 assert.equal(r.status,200);assert.equal(r.data.me.emailVerified,false);assert.equal(r.data.recoveryCode,undefined);
 const sent=mails.slice(start);
 assert(sent.some(m=>m.to[0].email==='applicant@example.test'&&m.subject.includes('ההרשמה התקבלה')));
 const notifications=sent.filter(m=>m.subject==='בקשת הרשמה חדשה — בית המדרש');
 assert.deepEqual(notifications.map(m=>m.to[0].email).sort(),['mail-editor@example.test','mail-owner@example.test']);
 assert(notifications.every(m=>m.to.length===1),'Do not reveal admin email addresses to each other');
 assert.equal((await owner.call('admin/user','POST',{id:r.data.me.id,status:'approved'})).status,403);
 const token=emailToken(mails,'applicant@example.test');
 assert.equal((await applicant.call('email/verify','POST',{token})).status,200);
 assert.equal((await applicant.call('email/verify','POST',{token})).status,400,'Verification links are single use');
 assert.equal((await owner.call('admin/user','POST',{id:r.data.me.id,status:'approved'})).status,200);
 assert(mails.some(m=>m.to[0].email==='applicant@example.test'&&m.subject==='החשבון אושר — בית המדרש'));
 assert.equal((await applicant.call('me')).data.me.emailVerified,true);
});

test('Password reset hides account existence and enforces token expiry and purpose',async t=>{
 const {mf,db,mails}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.60');await owner.call('register','POST',registration('reset-owner',{adminCode:setupCode}));
 const visitor=client(mf,'192.0.2.61');
 const a=await visitor.call('recover','POST',{email:'reset-owner@example.test'}),b=await visitor.call('recover','POST',{email:'unknown@example.test'});
 assert.equal(a.status,200);assert.deepEqual(a.data,b.data);
 const token=emailToken(mails,'reset-owner@example.test','reset-password');
 assert.equal((await visitor.call('email/verify','POST',{token})).status,400);
 const stored=await db.prepare("SELECT token_hash FROM account_tokens WHERE purpose='reset_password'").first();assert.notEqual(stored.token_hash,token);
 await db.prepare("UPDATE account_tokens SET expires_at=0 WHERE purpose='reset_password'").run();
 assert.equal((await visitor.call('password/reset','POST',{token,password:pass})).status,400);
 assert.equal((await visitor.call('recover','POST',{handle:'reset-owner',code:'old-code',password:pass})).status,400);
});

test('Failed approval emails are retained for retry instead of losing the notification',async t=>{
 let fail=true;
 const {mf,db}=await instance({failMail:m=>fail&&m.subject==='החשבון אושר — בית המדרש'});t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.70'),member=client(mf,'192.0.2.71');
 await owner.call('register','POST',registration('queue-owner',{adminCode:setupCode}));
 const r=await member.call('register','POST',registration('queue-member'));
 assert.equal((await owner.call('admin/user','POST',{id:r.data.me.id,status:'approved'})).status,200);
 const queued=await db.prepare('SELECT * FROM mail_outbox').all();
 assert.equal(queued.results.length,1);assert.equal(queued.results[0].recipient,'queue-member@example.test');assert.equal(queued.results[0].attempts,1);
 assert.equal((await owner.call('admin')).data.pendingMail,1);
 fail=false;await db.prepare('UPDATE mail_outbox SET next_attempt_at=0').run();
 // A later notification flush also retries the queued message, as does the scheduled handler.
 await client(mf,'192.0.2.72').call('register','POST',registration('retry-trigger'));
 assert.equal((await db.prepare('SELECT COUNT(*) count FROM mail_outbox').first()).count,0);
});

test('Upgrading a version-one database preserves the founder, members and existing discussions',async t=>{
 const {mf,db}=await instance({beforeUpgrade:async db=>{
  await db.prepare("INSERT INTO users(id,handle,display_name,password_hash,recovery_hash,role,status,created_at) VALUES('old-owner','old-owner','מנהל קיים','old-hash','old-code-hash','admin','approved','2026-01-01')").run();
  await db.prepare("INSERT INTO users(id,handle,display_name,password_hash,recovery_hash,role,status,created_at) VALUES('old-user','old-user','משתמש קיים','old-hash','old-code-hash','member','approved','2026-01-01')").run();
  await db.prepare("INSERT INTO positions(id,branch_id,user_id,side,thesis,status,created_at,updated_at) VALUES('old-post',?,'old-user',?,'דיון קיים','open','2026-01-01','2026-01-01')").bind(bid,side).run();
 }});t.after(()=>mf.dispose());
 const founder=await db.prepare("SELECT * FROM users WHERE id='old-owner'").first();
 assert.equal(founder.is_owner,1);assert.equal(founder.role,'admin');assert.equal(founder.email,null);assert.equal(founder.recovery_hash,'');
 assert.equal((await db.prepare("SELECT thesis FROM positions WHERE id='old-post'").first()).thesis,'דיון קיים');
 assert.equal((await db.prepare('SELECT COUNT(*) count FROM users').first()).count,2);
});


test('Study platform: structure, history, comparison, summaries and watches preserve permissions and data',async t=>{
 const {mf,db,mails}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.30'),a=client(mf,'192.0.2.31'),b=client(mf,'192.0.2.32'),visitor=client(mf,'192.0.2.33');
 const tid=catalog.branches[bid].topicId,otherTid=catalog.topics.find(x=>x!==tid);
 const o=await owner.call('register','POST',registration('study-owner',{adminCode:setupCode}));assert.equal(o.status,200);
 const ra=await a.call('register','POST',registration('study-a')),rb=await b.call('register','POST',registration('study-b'));
 assert.equal(ra.status,200);assert.equal(rb.status,200);
 const aid=ra.data.me.id,buid=rb.data.me.id;
 assert.equal((await owner.call('admin/user','POST',{id:aid,status:'approved'})).status,200);
 assert.equal((await owner.call('admin/user','POST',{id:buid,status:'approved'})).status,200);
 const tree=(await visitor.call('study/tree')).data.nodes;
 assert.equal(tree.filter(x=>x.kind==='branch').length,Object.keys(catalog.branches).length);
 const original=tree.find(x=>x.id===bid),chapter=tree.find(x=>x.id===original.parentId),otherChapter=tree.find(x=>x.kind==='chapter'&&x.topicId===otherTid);
 assert.equal((await a.call('study/tree?all=1')).status,403);
 const editNode=(n,extra={})=>({id:n.id,kind:n.kind,parentId:n.parentId,rank:n.rank,archived:n.archived,payload:n.payload,expectedUpdatedAt:n.updatedAt,...extra});
 await t.test('Administrator edits, creates and archives hierarchy with stable identifiers',async()=>{
  const edit=editNode(original,{payload:{...original.payload,title:'כותרת מתוקנת'}});
  assert.equal((await a.call('study/structure','PUT',edit)).status,403);
  assert.equal((await owner.call('study/structure','PUT',edit)).status,200);
  assert.equal((await owner.call('study/structure','PUT',edit)).status,409);
  const publicHist=await visitor.call('study/history?type=node&id='+bid);assert.equal(publicHist.data.versions.length,0);
  const hist=await owner.call('study/history?type=node&id='+bid+'&private=1');
  assert.equal(hist.status,200);assert.equal(hist.data.versions[0].before.payload.title,original.payload.title);
  assert.equal(hist.data.versions[0].after.payload.title,'כותרת מתוקנת');
  const made=await owner.call('study/structure','PUT',{kind:'branch',parentId:chapter.id,rank:1000,archived:false,payload:{title:'ענף חדש',shortTitle:'חדש',subtitle:'',summary:'נושא לבירור',editorNote:'',status:'open',agreements:[],questions:[],arguments:[],references:[],related:[]}});
  assert.equal(made.status,200);assert.equal((await visitor.call('branch?id='+made.data.id)).status,200);
  assert.equal((await a.call('position','PUT',position({branchId:made.data.id}))).status,200);
 });
 await t.test('Source cards are editable and archived reversibly, with version history',async()=>{
  const rr=(await visitor.call('study/tree')).data.resources;
  const ev=rr.find(x=>x.kind==='evidence'&&x.topicId===tid);
  assert(ev);
  const body={id:ev.id,topicId:tid,kind:'evidence',rank:ev.rank,archived:false,payload:{...ev.payload,claim:'ראיה מתוקנת'},expectedUpdatedAt:ev.updatedAt};
  assert.equal((await a.call('study/resource','PUT',body)).status,403);
  assert.equal((await owner.call('study/resource','PUT',body)).status,200);
  assert.equal((await owner.call('study/resource','PUT',body)).status,409);
  assert.equal((await owner.call('study/history?type=resource&id='+encodeURIComponent(ev.id)+'&private=1')).data.versions[0].after.payload.claim,'ראיה מתוקנת');
  const edited=(await owner.call('study/tree?all=1')).data.resources.find(x=>x.id===ev.id);
  assert.equal((await owner.call('study/resource','PUT',{...body,payload:edited.payload,archived:true,expectedUpdatedAt:edited.updatedAt})).status,200);
  assert(!(await visitor.call('study/tree')).data.resources.some(x=>x.id===ev.id));
  assert.equal((await visitor.call('study/history?type=resource&id='+encodeURIComponent(ev.id))).status,404);
  const hidden=(await owner.call('study/tree?all=1')).data.resources.find(x=>x.id===ev.id);
  assert.equal((await owner.call('study/resource','PUT',{...body,payload:hidden.payload,expectedUpdatedAt:hidden.updatedAt})).status,200);
 });
 let ap,bp,comment;
 await t.test('Posts, direct replies, summaries and comparison',async()=>{
  assert.equal((await a.call('study/watch','PUT',{topicId:tid,level:1,email:false})).status,200);
  assert.equal((await a.call('position','PUT',position({thesis:'עמדת א'}))).status,200);
  assert.equal((await b.call('position','PUT',position({thesis:'עמדת ב'}))).status,200);
  const r=(await visitor.call('branch?id='+bid)).data;
  ap=r.positions.find(x=>x.userId===aid);bp=r.positions.find(x=>x.userId===buid);
  assert.equal((await a.call('study/inbox')).data.unread,0,'Replies-only excludes unrelated posts');
  assert.equal((await b.call('comment','POST',{branchId:bid,text:'תשובה לא',targetId:ap.id})).status,200);
  comment=(await visitor.call('branch?id='+bid)).data.comments[0];
  assert.equal((await a.call('study/inbox')).data.unread,1);
  assert.equal((await a.call('study/summary','PUT',{topicId:tid,body:'תמצית א',refs:[otherChapter.id]})).status,400);
  assert.equal((await a.call('study/summary','PUT',{topicId:tid,body:'תמצית א',refs:[chapter.id,bid]})).status,200);
  assert.equal((await b.call('study/summary','PUT',{topicId:tid,body:'תמצית ב',refs:[bid]})).status,200);
  const summary=(await a.call('study/summaries?topicId='+tid)).data.mine;
  assert.equal((await a.call('study/summary','PUT',{topicId:tid,body:'תמצית מעודכנת',refs:[bid],expectedUpdatedAt:summary.updatedAt})).status,200);
  assert.equal((await a.call('study/summary','PUT',{topicId:tid,body:'גרסה ישנה',refs:[],expectedUpdatedAt:summary.updatedAt})).status,409);
  assert.equal((await visitor.call('study/history?type=summary&id='+summary.id)).data.versions[0].before.body,'תמצית א');
  const compare=await visitor.call('study/compare?topicId='+tid+'&users='+aid+','+buid+'&branchId='+bid);
  assert.equal(compare.status,200);assert.equal(compare.data.positions.length,2);assert.equal(compare.data.comments.length,1);assert.equal(compare.data.summaries.length,2);
  assert(!JSON.stringify(compare.data).includes('@example.test'));
 });
 await t.test('Comment author and administrator edits retain attribution and version history',async()=>{
  const body={type:'comment',id:comment.id,text:'תשובה מתוקנת',expectedUpdatedAt:comment.updatedAt};
  assert.equal((await a.call('study/edit','PUT',body)).status,403);
  assert.equal((await b.call('study/edit','PUT',body)).status,200);
  assert.equal((await b.call('study/edit','PUT',body)).status,409);
  let c=(await visitor.call('branch?id='+bid)).data.comments[0];
  assert.equal((await owner.call('study/edit','PUT',{...body,text:'עריכת המנהל',expectedUpdatedAt:c.updatedAt})).status,200);
  c=(await visitor.call('branch?id='+bid)).data.comments[0];assert.equal(c.userId,buid);
  assert.equal((await visitor.call('study/history?type=comment&id='+c.id)).data.versions.length,0);
  const h=(await owner.call('study/history?type=comment&id='+c.id+'&private=1')).data.versions;
  assert(h.some(v=>v.actor==='study-owner'&&v.before?.text==='תשובה מתוקנת'&&v.after?.text==='עריכת המנהל'));
  const pBody={type:'position',id:ap.id,side:ap.side,thesis:'עריכה על ידי עורך',evidence:ap.evidence,rebuttal:ap.rebuttal,sources:ap.sources,status:ap.status,expectedUpdatedAt:ap.updatedAt};
  assert.equal((await b.call('study/edit','PUT',pBody)).status,403);
  assert.equal((await owner.call('study/edit','PUT',pBody)).status,200);
  const p=(await visitor.call('branch?id='+bid)).data.positions.find(x=>x.id===ap.id);assert.equal(p.userId,aid);
  assert.equal((await owner.call('study/history?type=position&id='+p.id+'&private=1')).data.versions[0].actor,'study-owner');
 });
 await t.test('Watch levels, private inbox, opt-out and reading cursor',async()=>{
  assert.equal((await b.call('comment','POST',{branchId:bid,targetId:ap.id,text:'מענה חדש לצורך בדיקת התראות'})).status,200);
  const inbox=await a.call('study/inbox');assert(inbox.data.unread>=1);
  assert.equal((await visitor.call('study/inbox')).status,401);
  assert.equal((await a.call('study/read','POST',{through:inbox.data.events[0].id})).status,200);
  assert.equal((await a.call('study/inbox')).data.unread,0);
  assert.equal((await a.call('study/watch','PUT',{topicId:tid,level:0,email:false})).status,200);
  assert.equal((await a.call('comment','POST',{branchId:bid,text:'לא להפעיל שוב מעקב'})).status,200);
  assert.equal((await a.call('study/watches')).data.watches.find(w=>w.topicId===tid).level,0);
  assert.equal((await b.call('study/watch','PUT',{topicId:tid,level:3,email:true})).status,200);
  assert.equal((await owner.call('comment','POST',{branchId:bid,text:'הודעה חדשה'})).status,200);
  assert((await b.call('study/inbox')).data.unread>0);
  const before=mails.length;
  // Run the actual scheduled Worker handler (mocked provider, no real mail).
  const cron=await (await mf.getWorker()).scheduled({cron:'*/5 * * * *'});assert.equal(cron.outcome,'ok');
  assert(mails.slice(before).some(m=>m.to[0].email==='study-b@example.test'&&m.subject.startsWith('עדכונים —')));
  assert(!mails.slice(before).some(m=>m.to[0].email==='study-a@example.test'&&m.subject.startsWith('עדכונים —')));
  assert.equal((await b.call('study/watch','PUT',{topicId:tid,level:0,email:false})).status,200);
 });
 await t.test('Archive protects whole chapter and all public APIs; restore keeps original discussion',async()=>{
  assert.equal((await owner.call('study/structure','PUT',editNode(chapter,{archived:true}))).status,200);
  assert.equal((await visitor.call('branch?id='+bid)).status,404);
  assert.equal((await visitor.call('history?id='+ap.id)).status,404);
  assert.equal((await visitor.call('study/history?type=comment&id='+comment.id)).status,404);
  assert.equal((await a.call('comment','POST',{branchId:bid,text:'לא גלוי'})).status,404);
  const closed=(await visitor.call('study/tree')).data.nodes;assert(!closed.some(n=>n.id===bid));
  const latest=(await owner.call('study/tree?all=1')).data.nodes.find(n=>n.id===chapter.id);
  assert.equal((await owner.call('study/structure','PUT',editNode(latest,{archived:false}))).status,200);
  assert.equal((await visitor.call('branch?id='+bid)).data.positions.length,2);
 });
});


test('A non-administrator can found and develop a complete study; public and private content remain distinct',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.60'),founder=client(mf,'192.0.2.61'),fellow=client(mf,'192.0.2.62'),pending=client(mf,'192.0.2.63'),reader=client(mf,'192.0.2.64');
 const ro=await owner.call('register','POST',registration('community-owner',{adminCode:setupCode}));assert.equal(ro.status,200);
 const fa=await founder.call('register','POST',registration('community-founder')),fb=await fellow.call('register','POST',registration('community-fellow'));
 assert.equal(fa.status,200);assert.equal(fb.status,200);const uid=fa.data.me.id,other=fb.data.me.id;
 assert.equal((await pending.call('register','POST',registration('community-pending'))).status,200);
 for(const x of [uid,other])assert.equal((await owner.call('admin/user','POST',{id:x,status:'approved'})).status,200);
 assert.equal((await founder.call('me')).data.me.role,'member');
 let tid,cid,b1,b2,rid,pid,replied,commentId,commentReply;
 const newTopic={kind:'topic',rank:100,archived:false,payload:{title:'סוגיית הלימוד המשותף',intro:'שאלה ראשונה לבירור'},initialChapter:{title:'פרק ראשון',firstBranch:{title:'ענף ראשון',summary:'נקודת הבירור'}}};
 const edit=(n,extra={})=>({id:n.id,kind:n.kind,parentId:n.parentId,rank:n.rank,archived:n.archived,payload:n.payload,expectedUpdatedAt:n.updatedAt,...extra});
 const tree=async()=> (await reader.call('study/tree')).data;
 await t.test('Approved member builds a topic and other members add branches',async()=>{
  assert.equal((await reader.call('study/structure','PUT',newTopic)).status,401);
  assert.equal((await pending.call('study/structure','PUT',newTopic)).status,403);
  const r=await founder.call('study/structure','PUT',newTopic);assert.equal(r.status,200,JSON.stringify(r.data));tid=r.data.id;
  const nodes=(await tree()).nodes;cid=nodes.find(n=>n.topicId===tid&&n.kind==='chapter').id;b1=nodes.find(n=>n.topicId===tid&&n.kind==='branch').id;
  assert.equal(nodes.find(n=>n.id===tid).creatorId,uid);
  const newBranch={kind:'branch',parentId:cid,rank:10,archived:false,payload:{title:'ענף נוסף מאת חבר',shortTitle:'ענף נוסף',summary:'דיון נוסף',status:'open',agreements:[],questions:[],arguments:[],references:[{title:'ספר ללא קישור',url:'',kind:'ראשונים'}],related:[]}};
  const br=await fellow.call('study/structure','PUT',newBranch);assert.equal(br.status,200,JSON.stringify(br.data));b2=br.data.id;
  const current=(await tree()).nodes.find(n=>n.id===b1);
  assert.equal((await fellow.call('study/structure','PUT',edit(current,{payload:{...current.payload,title:'נסיון עריכה אסורה'}}))).status,403);
  const b=(await tree()).nodes.find(n=>n.id===b2);
  assert.equal(b.creatorId,other);
  assert.equal((await founder.call('study/structure','PUT',edit(b,{payload:{...b.payload,title:'עריכת מבנה בידי המייסד'}}))).status,200);
  assert.equal((await founder.call('study/structure','PUT',edit(current,{archived:true}))).status,403);
  const fresh=(await tree()).nodes.filter(n=>n.parentId===cid).sort((a,b)=>a.rank-b.rank);
  const order=fresh.reverse().map(n=>({id:n.id,updatedAt:n.updatedAt}));
  assert.equal((await fellow.call('community/reorder','PUT',{parentId:cid,items:order})).status,403);
  const ordered=await founder.call('community/reorder','PUT',{parentId:cid,items:order});assert.equal(ordered.status,200,JSON.stringify(ordered.data));
  assert.equal((await tree()).nodes.filter(n=>n.parentId===cid).sort((a,b)=>a.rank-b.rank)[0].id,b2);
  assert.equal((await founder.call('community/reorder','PUT',{parentId:cid,items:order})).status,409);
  assert.equal((await founder.call('study/watches')).data.watches.find(w=>w.topicId===tid).level,3);
 });
 await t.test('A participant publishes a source; other participants debate precise quotations and register agreement',async()=>{
  const body={topicId:tid,kind:'evidence',rank:0,archived:false,payload:{title:'ראיה מחודשת',category:'ראשונים',scholar:'מחבר לדוגמה',source:'ספר דף א',quotation:'לשון מקור לדוגמה',claim:'עיקר הראיה הוא מדברי המחבר',reply:'יש לעיין',state:'טעון אימות',branches:[b1]}};
  assert.equal((await pending.call('study/resource','PUT',body)).status,403);
  const made=await founder.call('study/resource','PUT',body);assert.equal(made.status,200,JSON.stringify(made.data));rid=made.data.id;
  const ev=(await tree()).resources.find(r=>r.id===rid);assert.equal(ev.creatorId,uid);
  assert.equal((await fellow.call('study/resource','PUT',{...body,id:rid,expectedUpdatedAt:ev.updatedAt})).status,403);
  const post={resourceId:rid,branchId:b1,kind:'objection',body:'דחייה מדויקת של הראיה',quotation:'מדברי המחבר'};
  assert.equal((await fellow.call('community/reply','POST',{...post,quotation:'ציטוט מומצא'})).status,400);
  const a=await fellow.call('community/reply','POST',post);assert.equal(a.status,200,JSON.stringify(a.data));pid=a.data.id;
  const b=await founder.call('community/reply','POST',{resourceId:rid,parentId:pid,kind:'answer',body:'יישוב קושיית החבר',quotation:'דחייה מדויקת'});assert.equal(b.status,200);replied=b.data.id;
  const d=(await reader.call('community/proof?id='+encodeURIComponent(rid))).data;assert.equal(d.replies.length,2);assert.equal(d.replies[1].parentId,pid);
  assert.equal((await founder.call('community/edit-reply','PUT',{id:pid,kind:'clarification',body:'שינוי אסור',expectedUpdatedAt:d.replies[0].updatedAt})).status,403);
  assert.equal((await fellow.call('community/vote','PUT',{resourceId:rid,verdict:'disagree'})).status,200);
  assert.equal((await founder.call('community/vote','PUT',{resourceId:rid,verdict:'agree'})).status,200);
  const votes=(await reader.call('community/verdicts?topicId='+tid)).data.cards.find(x=>x.id===rid);assert.equal(votes.disagree,1);assert.equal(votes.agree,1);
  assert.equal((await founder.call('study/resource','PUT',{...body,id:rid,expectedUpdatedAt:ev.updatedAt,payload:{...body.payload,claim:'נוסח מעודכן של הראיה'}})).status,200);
  assert.equal((await reader.call('community/proof?id='+encodeURIComponent(rid))).data.votes.length,0,'Votes apply to the actual source version');
  assert.equal((await reader.call('study/history?type=resource&id='+encodeURIComponent(rid))).data.versions[0].before.payload.claim,body.payload.claim);
  assert((await founder.call('study/inbox')).data.events.some(e=>e.type==='proof'&&e.entityId===pid));
 });
 await t.test('Ordinary discussions can quote a position and reply to an existing comment',async()=>{
  assert.equal((await founder.call('position','PUT',position({branchId:b1,side:'pro',thesis:'עמדה מסודרת לדיון'}))).status,200);
  const p=(await reader.call('branch?id='+b1)).data.positions[0];
  assert.equal((await fellow.call('comment','POST',{branchId:b1,targetId:p.id,text:'הערה רגילה',quotation:'עמדה מסודרת'})).status,200);
  const c=(await reader.call('branch?id='+b1)).data.comments[0];commentId=c.id;assert.equal(c.quotation,'עמדה מסודרת');
  assert.equal((await founder.call('comment','POST',{branchId:b1,replyTo:c.id,text:'השבה להערה',quotation:'הערה רגילה'})).status,200);
  const rows=(await reader.call('branch?id='+b1)).data.comments;commentReply=rows.find(x=>x.replyTo===c.id).id;
 });
 await t.test('Private drafts and bookmarks never enter public search or another account',async()=>{
  const draft={kind:'draft',key:'private-test',payload:{form:'proof',title:'טיוטה',fields:{body:'סוד-טיוטה-ייחודי'}}};
  assert.equal((await founder.call('community/save','PUT',draft)).status,200);
  assert.equal((await founder.call('community/save','PUT',{kind:'bookmark',key:rid,payload:{type:'resource',id:rid}})).status,200);
  assert.equal((await founder.call('community/save','PUT',{kind:'resume',key:tid,payload:{nodeId:b1}})).status,200);
  assert.equal((await reader.call('community/personal')).status,401);
  assert.equal((await founder.call('community/personal')).data.items.length,3);
  assert(!(await fellow.call('community/personal')).data.items.some(x=>x.key==='private-test'));
  const search=await reader.call('community/search?q='+encodeURIComponent('סוד-טיוטה-ייחודי'));assert.equal(search.status,200,JSON.stringify(search.data));assert.equal(search.data.results.length,0);
  const found=await reader.call('community/search?q='+encodeURIComponent('יישוב קושיית החבר'));assert.equal(found.status,200);assert(found.data.results.some(x=>x.type==='proof'&&x.id===replied));
  const compare=await reader.call('study/compare?topicId='+tid+'&users='+uid+','+other);assert.equal(compare.status,200,JSON.stringify(compare.data));assert.equal(compare.data.proofs.length,2);assert(compare.data.authoredNodes.some(n=>n.creatorId===uid));assert(compare.data.authoredResources.some(r=>r.id===rid));
  const one=await reader.call('study/compare?topicId='+tid+'&users='+uid);assert.equal(one.status,200);
  const latest=await founder.call('community/latest?unread=1');assert.equal(latest.status,200);assert(latest.data.events.length>0);
  assert.equal((await founder.call('community/seen','PUT',{through:latest.data.cursor})).status,200);
  assert.equal((await founder.call('community/latest?unread=1')).data.events.length,0);
 });
 await t.test('Moderator hides entire proof and comment subthreads from public views, search and history',async()=>{
  const d=(await reader.call('community/proof?id='+encodeURIComponent(rid))).data.replies.find(x=>x.id===pid);
  assert.equal((await owner.call('community/edit-reply','PUT',{id:pid,hidden:true,expectedUpdatedAt:d.updatedAt})).status,200);
  assert.equal((await reader.call('community/proof?id='+encodeURIComponent(rid))).data.replies.length,0);
  assert.equal((await reader.call('study/history?type=proof&id='+replied)).status,404);
  assert(!(await reader.call('community/search?q='+encodeURIComponent('יישוב קושיית החבר'))).data.results.some(x=>x.id===replied));
  assert.equal((await owner.call('admin/moderate','POST',{type:'comment',id:commentId,hidden:true})).status,200);
  assert.equal((await reader.call('branch?id='+b1)).data.comments.length,0);
  assert.equal((await reader.call('study/history?type=comment&id='+commentReply)).status,404);
  const c=await reader.call('study/compare?topicId='+tid+'&users='+uid+','+other);assert.equal(c.status,200);assert.equal(c.data.proofs.length,0);assert.equal(c.data.comments.length,0);
  assert.equal((await owner.call('admin/moderate','POST',{type:'comment',id:commentId,hidden:false})).status,200);
  assert.equal((await reader.call('branch?id='+b1)).data.comments.length,2);
  const hidden=(await owner.call('community/proof?id='+encodeURIComponent(rid))).data.replies.find(x=>x.id===pid);
  assert.equal((await owner.call('community/edit-reply','PUT',{id:pid,hidden:false,expectedUpdatedAt:hidden.updatedAt})).status,200);
  assert.equal((await reader.call('community/proof?id='+encodeURIComponent(rid))).data.replies.length,2);
 });
});


test('Multiword handles, simpler passwords and private correspondence with isolated access',async t=>{
 const {mf,db,mails}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.71'),a=client(mf,'192.0.2.72'),b=client(mf,'192.0.2.73'),pending=client(mf,'192.0.2.74'),visitor=client(mf,'192.0.2.75');
 const ro=await owner.call('register','POST',registration('dm-owner',{adminCode:setupCode}));assert.equal(ro.status,200);
 const ra=await a.call('register','POST',registration('dm-a',{handle:'אוהב תורה',name:'אוהב תורה',password:'abcdefgh'}));
 const rb=await b.call('register','POST',registration('dm-b',{handle:'לומד  הלכה',name:'לומד הלכה',password:'סיסמהארוכה'}));
 assert.equal(ra.status,200,JSON.stringify(ra.data));assert.equal(rb.status,200,JSON.stringify(rb.data));
 const aid=ra.data.me.id,bid2=rb.data.me.id,oid=ro.data.me.id;
 assert.equal(rb.data.me.handle,'לומד הלכה');
 assert.equal((await pending.call('register','POST',registration('too-short',{password:'abcdefg'}))).status,400);
 const pr=await pending.call('register','POST',registration('dm-pending'));assert.equal(pr.status,200);
 for(const uid of [aid,bid2])assert.equal((await owner.call('admin/user','POST',{id:uid,status:'approved'})).status,200);
 await t.test('Spaces in login names and simple member password accepted',async()=>{
  assert.equal((await a.call('logout','POST',{})).status,200);
  assert.equal((await a.call('login','POST',{handle:'  אוהב   תורה  ',password:'abcdefgh'})).status,200);
  assert.equal((await b.call('login','POST',{handle:'לומד הלכה',password:'סיסמהארוכה'})).status,200);
  const d=await a.call('profile','PUT',{name:'אוהב תורה',email:'dm-a@example.test',currentPassword:'abcdefgh',password:'simplexx'});assert.equal(d.status,200);
  assert.equal((await a.call('login','POST',{handle:'אוהב תורה',password:'simplexx'})).status,200);
  assert.equal((await owner.call('profile','PUT',{email:'dm-owner@example.test',currentPassword:pass,password:'abcdefgh'})).status,400);
 });
 await t.test('Send, reply, read and list private messages without leaking public or admin data',async()=>{
  assert.equal((await visitor.call('private/inbox')).status,401);
  assert.equal((await pending.call('private/inbox')).status,403);
  assert.equal((await a.call('private/send','POST',{userId:pr.data.me.id,body:'לא מורשה'})).status,404);
  assert.equal((await a.call('private/send','POST',{userId:aid,body:'לעצמו'})).status,400);
  const contacts=await a.call('private/contacts?q='+encodeURIComponent('לומד הלכה'));
  assert.equal(contacts.status,200);assert.deepEqual(contacts.data.contacts,[{id:bid2,name:'לומד הלכה'}]);
  const sent=await a.call('private/send','POST',{userId:bid2,body:'הודעה-פרטית-לבדיקה'});assert.equal(sent.status,200,JSON.stringify(sent.data));
  assert.equal((await b.call('private/unread')).data.unread,1);
  const inbox=(await b.call('private/inbox')).data;assert.equal(inbox.unread,1);assert.equal(inbox.conversations[0].userId,aid);
  const thread=(await b.call('private/thread?userId='+aid)).data;assert.equal(thread.messages[0].body,'הודעה-פרטית-לבדיקה');assert.equal(thread.messages[0].mine,false);
  assert.equal((await b.call('private/read','POST',{userId:aid,through:thread.messages[0].id})).data.unread,0);
  assert.equal((await b.call('private/send','POST',{userId:aid,body:'תשובה-פרטית-לבדיקה'})).status,200);
  const own=(await a.call('private/thread?userId='+bid2)).data;
  assert.equal(own.messages.length,2);assert.equal(own.messages[1].body,'תשובה-פרטית-לבדיקה');assert.equal(own.messages[1].mine,false);
  assert.equal((await owner.call('private/thread?userId='+aid)).data.messages.length,0);
  assert.equal((await owner.call('private/thread?userId='+bid2+'&senderId='+aid)).data.messages.length,0);
  assert.equal((await owner.call('private/inbox')).data.conversations.length,0);
  assert.equal((await owner.call('private/read','POST',{userId:aid,through:own.messages[1].id})).status,200);
  assert.equal((await a.call('private/unread')).data.unread,1);
  const search=await visitor.call('community/search?q='+encodeURIComponent('הודעה-פרטית-לבדיקה'));assert.equal(search.status,200);assert.equal(search.data.results.length,0);
  assert(!JSON.stringify((await owner.call('admin')).data).includes('הודעה-פרטית-לבדיקה'));
  assert(!JSON.stringify((await visitor.call('community/latest')).data).includes('הודעה-פרטית-לבדיקה'));
 });
 await t.test('Participants may block and unblock correspondence; recipients cannot be spoofed',async()=>{
  assert.equal((await b.call('private/block','PUT',{userId:aid,blocked:true})).status,200);
  assert.equal((await a.call('private/send','POST',{userId:bid2,body:'חסומה'})).status,403);
  assert.equal((await b.call('private/send','POST',{userId:aid,body:'חסומה'})).status,403);
  assert.equal((await a.call('private/thread?userId='+bid2)).data.canSend,false);
  assert.equal((await b.call('private/thread?userId='+aid)).data.blockedByMe,true);
  assert.equal((await b.call('private/block','PUT',{userId:aid,blocked:false})).status,200);
  assert.equal((await a.call('private/send','POST',{userId:bid2,senderId:oid,body:'חזרה לשיחה'})).status,200);
  const rows=(await db.prepare("SELECT sender_id,recipient_id FROM private_messages WHERE body='חזרה לשיחה'").all()).results;
  assert.deepEqual(rows,[{sender_id:aid,recipient_id:bid2}]);
 });
 await t.test('Password reset permits simple member passwords',async()=>{
  assert.equal((await visitor.call('recover','POST',{email:'dm-a@example.test'})).status,200);
  const token=emailToken(mails,'dm-a@example.test','reset-password');assert(token);
  assert.equal((await visitor.call('password/reset','POST',{token,password:'newwords'})).status,200);
  assert.equal((await visitor.call('login','POST',{handle:'אוהב תורה',password:'newwords'})).status,200);
 });
});

test('Operator owner recovery retains the account identity, revokes old access, and runs once',async t=>{
 const {mf,db,mails}=await instance();t.after(()=>mf.dispose());
 const old=client(mf,'192.0.2.81'),recover=client(mf,'192.0.2.82');
 const r=await old.call('register','POST',registration('old-forum-owner',{adminCode:setupCode}));assert.equal(r.status,200);
 const ownerId=r.data.me.id;
 assert.equal((await old.call('position','PUT',position({thesis:'דברי בעל האתר הקודם'}))).status,200);
 assert.equal((await recover.call('recover','POST',{email:'old-forum-owner@example.test'})).status,200);
 const oldToken=emailToken(mails,'old-forum-owner@example.test','reset-password');assert(oldToken);
 await db.prepare(ownerRecoveryStatement()).run();
 const u=await db.prepare('SELECT id,handle,display_name,email,email_verified_at,is_owner,role FROM users WHERE is_owner=1').first();
 assert.deepEqual(u,{id:ownerId,handle:ownerName,display_name:ownerName,email:ownerEmail,email_verified_at:null,is_owner:1,role:'admin'});
 assert.equal((await old.call('me')).data.me,null);
 assert.equal((await recover.call('password/reset','POST',{token:oldToken,password:pass})).status,400);
 assert.equal((await old.call('login','POST',{handle:'old-forum-owner',password:pass})).status,401);
 const saved=await db.prepare('SELECT user_id,thesis FROM positions WHERE user_id=?').bind(ownerId).first();
 assert.equal(saved.thesis,'דברי בעל האתר הקודם');
 assert.equal((await recover.call('recover','POST',{email:ownerEmail})).status,200);
 const token=emailToken(mails,ownerEmail,'reset-password');assert(token);
 assert.equal((await recover.call('password/reset','POST',{token,password:'abcdefgh'})).status,400);
 assert.equal((await recover.call('password/reset','POST',{token,password:'twelveletters'})).status,200);
 const logged=await recover.call('login','POST',{handle:ownerName,password:'twelveletters'});assert.equal(logged.status,200);assert.equal(logged.data.me.isOwner,true);assert.equal(logged.data.me.emailVerified,true);
 const hash=(await db.prepare('SELECT password_hash FROM users WHERE id=?').bind(ownerId).first()).password_hash;
 await db.prepare(ownerRecoveryStatement()).run();
 assert.equal((await db.prepare('SELECT password_hash FROM users WHERE id=?').bind(ownerId).first()).password_hash,hash);
 assert.equal((await recover.call('me')).data.me.id,ownerId);
 const marker=await db.prepare('SELECT * FROM owner_recovery_jobs').first();assert.equal(marker.password_hash,'');assert.equal(marker.new_user_id,'');
});

test('Operator recovery creates the initial owner if absent and refuses identity collisions',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 await db.prepare(ownerRecoveryStatement()).run();
 const u=await db.prepare('SELECT handle,email,role,status,is_owner FROM users WHERE is_owner=1').first();
 assert.deepEqual(u,{handle:ownerName,email:ownerEmail,role:'admin',status:'approved',is_owner:1});
 const second=await instance();t.after(()=>second.mf.dispose());
 const owner=client(second.mf,'192.0.2.83'),member=client(second.mf,'192.0.2.84');
 const ro=await owner.call('register','POST',registration('collision-owner',{adminCode:setupCode}));assert.equal(ro.status,200);
 const rm=await member.call('register','POST',registration('collision-member',{email:ownerEmail}));assert.equal(rm.status,200);
 await assert.rejects(second.db.prepare(ownerRecoveryStatement()).run(),/owner recovery conflict/i);
 assert.equal((await second.db.prepare('SELECT id FROM users WHERE is_owner=1').first()).id,ro.data.me.id);
 assert.equal((await second.db.prepare('SELECT COUNT(*) AS n FROM owner_recovery_jobs').first()).n,0);
});


test('One main message per branch and author directory show all public contributions only',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.91'),a=client(mf,'192.0.2.92'),b=client(mf,'192.0.2.93'),reader=client(mf,'192.0.2.94');
 await owner.call('register','POST',registration('one-owner',{adminCode:setupCode}));
 const ra=await a.call('register','POST',registration('one-author')),rb=await b.call('register','POST',registration('one-reader'));
 const uid=ra.data.me.id,other=rb.data.me.id,tid=catalog.branches[bid].topicId;
 for(const x of [uid,other])assert.equal((await owner.call('admin/user','POST',{id:x,status:'approved'})).status,200);
 assert.equal((await a.call('position','PUT',position({thesis:'עמדה יחידה'}))).status,200);
 assert.equal((await a.call('position','PUT',position({thesis:'נסיון לפרסם עמדה שניה'}))).status,409);
 assert.equal((await a.call('comment','POST',{branchId:bid,text:'הערה כללית'})).status,200);
 assert.equal((await a.call('comment','POST',{branchId:bid,text:'עוד הערה כללית'})).status,409);
 const p=(await reader.call('branch?id='+bid)).data.positions[0];
 assert.equal((await b.call('comment','POST',{branchId:bid,targetId:p.id,text:'שאלה לכותב'})).status,200);
 const c=(await reader.call('branch?id='+bid)).data.comments.find(x=>x.userId===other);
 assert.equal((await a.call('comment','POST',{branchId:bid,replyTo:c.id,text:'מענה לשאלה'})).status,200);
 const view=(await reader.call('branch?id='+bid)).data;
 assert.equal(view.messages.filter(m=>m.userId===uid).length,1);
 assert.equal(view.messages.find(m=>m.userId===uid).replies.length,2);
 assert.equal(view.messages.find(m=>m.userId===uid).position.thesis,'עמדה יחידה');
 assert.equal(view.messages.find(m=>m.userId===other).replies.length,1);
 assert.equal((await a.call('position','PUT',position({branchId:otherBid,thesis:'עמדה בענף נוסף'}))).status,200);
 assert.equal((await a.call('study/summary','PUT',{topicId:tid,body:'תמצית שיטתי',refs:[bid]})).status,200);
 assert.equal((await a.call('private/send','POST',{userId:other,body:'תוכן פרטי של הכותב'})).status,200);
 assert.equal((await a.call('community/save','PUT',{kind:'draft',key:'secret-author-draft',payload:{form:'position',title:'טיוטה',fields:{body:'תוכן טיוטה של הכותב'}}})).status,200);
 const profile=await reader.call('community/author?id='+uid);
 assert.equal(profile.status,200,JSON.stringify(profile.data));assert.equal(profile.data.author.name,'one-author');assert.equal(profile.data.author.canMessage,true);
 assert(profile.data.topics.some(t=>t.id===tid));
 assert(!JSON.stringify(profile.data).includes('@example.test'));
 const d=await reader.call('study/compare?topicId='+tid+'&users='+uid);assert.equal(d.status,200);assert.equal(d.data.positions.length,2);assert.equal(d.data.comments.length,2);assert.equal(d.data.summaries.length,1);
 assert(!JSON.stringify(d.data).includes('תוכן פרטי של הכותב'));assert(!JSON.stringify(d.data).includes('תוכן טיוטה של הכותב'));
 assert.equal((await owner.call('admin/moderate','POST',{type:'position',id:p.id,hidden:true})).status,200);
 const hidden=await reader.call('study/compare?topicId='+tid+'&users='+uid);assert(!hidden.data.positions.some(x=>x.id===p.id));
});

test('Every application queues a notice to the configured mailbox, even while owner is unverified',async t=>{
 let defer=true;
 const {mf,db,mails}=await instance({bindings:{REGISTRATION_NOTIFY_EMAIL:'office@example.test'},failMail:m=>defer&&m.to[0].email==='office@example.test'&&m.subject==='בקשת הרשמה חדשה — בית המדרש'});t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.95',false),applicant=client(mf,'192.0.2.96',false),next=client(mf,'192.0.2.97',false);
 await owner.call('register','POST',registration('mailbox-owner',{adminCode:setupCode,email:'office@example.test'}));
 assert.equal((await owner.call('me')).data.me.emailVerified,false);
 const r=await applicant.call('register','POST',registration('first-new-applicant'));assert.equal(r.status,200);
 const pending=(await db.prepare("SELECT * FROM mail_outbox WHERE recipient='office@example.test'").all()).results;
 assert.equal(pending.length,1);assert.equal(pending[0].attempts,1);
 assert(pending[0].body.includes('first-new-applicant'));
 defer=false;await db.prepare('UPDATE mail_outbox SET next_attempt_at=0').run();
 const result=await (await mf.getWorker()).scheduled({cron:'*/5 * * * *'});assert.equal(result.outcome,'ok');
 assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM mail_outbox WHERE recipient='office@example.test'").first()).n,0);
 const verify=emailToken(mails,'office@example.test');assert(verify);
 assert.equal((await owner.call('email/verify','POST',{token:verify})).status,200);
 const begin=mails.length;assert.equal((await next.call('register','POST',registration('second-new-applicant'))).status,200);
 const notices=mails.slice(begin).filter(m=>m.subject==='בקשת הרשמה חדשה — בית המדרש'&&m.to[0].email==='office@example.test');
 assert.equal(notices.length,1,'The configured mailbox and verified administrator must not receive duplicates');
 assert(notices[0].textContent.includes('second-new-applicant'));
});


test('Admin dashboard counts, filters and pages registration requests without disclosing them publicly',async t=>{
 const {mf,db,mails}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.101',false),a=client(mf,'192.0.2.102'),b=client(mf,'192.0.2.103',false),reader=client(mf,'192.0.2.104');
 const ro=await owner.call('register','POST',registration('dashboard-owner',{adminCode:setupCode}));assert.equal(ro.status,200);
 assert.equal((await owner.call('admin/pending-count')).status,403);
 const token=emailToken(mails,'dashboard-owner@example.test');assert(token);
 assert.equal((await owner.call('email/verify','POST',{token})).status,200);
 const ra=await a.call('register','POST',registration('dashboard-ready')),rb=await b.call('register','POST',registration('dashboard-unverified'));
 assert.equal(ra.status,200);assert.equal(rb.status,200);
 assert.equal((await reader.call('admin/pending-count')).status,401);
 assert.equal((await a.call('admin/pending-count')).status,403);
 assert.equal((await a.call('admin?status=pending')).status,403);
 const count=await owner.call('admin/pending-count');assert.equal(count.status,200);assert.deepEqual(count.data,{pending:2,ready:1});
 const list=await owner.call('admin?status=pending');assert.equal(list.status,200);assert.equal(list.data.ready,1);
 assert.deepEqual(list.data.users.map(u=>u.id),[ra.data.me.id,rb.data.me.id]);
 assert.equal(list.data.users[1].email_verified_at,null);
 assert(mails.some(m=>m.to[0].email==='dashboard-owner@example.test'&&m.subject==='בקשת הרשמה חדשה — בית המדרש'&&m.textContent.includes('https://example.test/#admin')));
 assert.equal((await owner.call('admin/user','POST',{id:rb.data.me.id,status:'approved'})).status,403);
 assert.equal((await owner.call('admin/user','POST',{id:ra.data.me.id,status:'approved'})).status,200);
 assert.deepEqual((await owner.call('admin/pending-count')).data,{pending:1,ready:0});
 assert.equal((await owner.call('admin?status=bogus')).status,400);
 assert.equal((await owner.call('admin?status=pending&offset=-1')).status,400);
 // Seed pending rows without sending emails, to cover pagination beyond the first 100.
 const insert="INSERT INTO users(id,handle,display_name,password_hash,recovery_hash,role,status,application_note,created_at,is_owner,email,email_verified_at) VALUES(?,?,?,?,?,'member','pending','',?,0,?,?)";
 await db.batch(Array.from({length:101},(_,i)=>db.prepare(insert).bind('dash-'+i,'dash-'+i,'Pending '+i,'unused','',new Date(1700000000000+i*1000).toISOString(),'dash-'+i+'@example.test','2025-01-01T00:00:00Z')));
 const page1=await owner.call('admin?status=pending&offset=0'),page2=await owner.call('admin?status=pending&offset=100');
 assert.equal(page1.status,200);assert.equal(page2.status,200);assert.equal(page1.data.users.length,100);assert.equal(page1.data.more,true);assert.equal(page2.data.users.length,2);assert.equal(page2.data.more,false);
 assert.equal(new Set([...page1.data.users,...page2.data.users].map(x=>x.id)).size,102);
 assert.deepEqual((await owner.call('admin/pending-count')).data,{pending:102,ready:101});
});


test('Practical reliability: permanent nicknames, draft conflicts, search, reading progress, moderation and restoration',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.110'),author=client(mf,'192.0.2.111'),reader=client(mf,'192.0.2.112'),visitor=client(mf,'192.0.2.113');
 const ro=await owner.call('register','POST',registration('reliable-owner',{adminCode:setupCode})),ra=await author.call('register','POST',registration('reliable-author')),rr=await reader.call('register','POST',registration('reliable-reader'));
 assert.equal(ro.status,200);assert.equal(ra.status,200);assert.equal(rr.status,200);
 const uid=ra.data.me.id,tid=catalog.branches[bid].topicId;
 for(const id of [uid,rr.data.me.id])assert.equal((await owner.call('admin/user','POST',{id,status:'approved'})).status,200);
 assert.equal((await visitor.call('register','POST',registration('duplicate-nick',{name:'reliable-author'}))).status,409);
 assert.equal((await author.call('profile','PUT',{name:'new nickname',email:'reliable-author@example.test',currentPassword:pass})).status,400);
 const draft={kind:'draft',key:'reliable-draft',payload:{form:'position',title:'טיוטה פרטית',fields:{thesis:'טיוטה ראשונה'}}};
 const saved=await author.call('community/save','PUT',{...draft,expectedUpdatedAt:null});assert.equal(saved.status,200,JSON.stringify(saved.data));
 assert.equal((await reader.call('community/draft?key=reliable-draft')).data.draft,null);
 assert.equal((await visitor.call('community/draft?key=reliable-draft')).status,401);
 const update=await author.call('community/save','PUT',{...draft,payload:{...draft.payload,fields:{thesis:'טיוטה שנייה'}},expectedUpdatedAt:saved.data.updatedAt});assert.equal(update.status,200);
 assert.equal((await author.call('community/save','PUT',{...draft,expectedUpdatedAt:saved.data.updatedAt})).status,409);
 assert.equal((await author.call('community/save','PUT',{kind:'draft',key:draft.key,remove:true,expectedUpdatedAt:saved.data.updatedAt})).status,409);
 assert.equal((await author.call('community/draft?key=reliable-draft')).data.draft.payload.fields.thesis,'טיוטה שנייה');
 assert.equal((await author.call('position','PUT',position({thesis:'בירור מיוחד בדעת רבנו תם'}))).status,200);
 let p=(await visitor.call('branch?id='+bid)).data.positions[0];
 const search=await visitor.call('community/search?q='+encodeURIComponent('ר״ת')+'&type=position&userId='+uid+'&topicId='+tid);
 assert.equal(search.status,200,JSON.stringify(search.data));assert(search.data.results.some(r=>r.id===p.id&&r.user_id===uid));
 assert.equal((await visitor.call('community/search?q='+encodeURIComponent('טיוטה שנייה'))).data.results.length,0);
 const prog=await reader.call('study/progress?topicId='+tid);assert.equal(prog.status,200,JSON.stringify(prog.data));let stat=prog.data.branches.find(x=>x.id===bid);assert.equal(stat.writers,1);assert.equal(stat.unread,true);
 assert.equal((await reader.call('study/visit','POST',{branchId:bid,cursor:stat.cursor})).status,200);
 assert.equal((await reader.call('study/progress?topicId='+tid)).data.branches.find(x=>x.id===bid).unread,false);
 const n=(await owner.call('study/tree')).data.nodes.find(x=>x.id===bid);
 assert.equal((await owner.call('study/structure','PUT',{id:n.id,kind:n.kind,parentId:n.parentId,rank:n.rank,archived:false,payload:{...n.payload,sides:{...n.payload.sides,pro:'שינוי מהותי'}},expectedUpdatedAt:n.updatedAt})).status,409);
 const changed=await author.call('position','PUT',position({thesis:'נוסח שני',expectedUpdatedAt:p.updatedAt}));assert.equal(changed.status,200);
 assert.equal((await reader.call('study/progress?topicId='+tid)).data.branches.find(x=>x.id===bid).unread,true);
 const hist=await author.call('study/history?type=position&id='+p.id);assert.equal(hist.status,200);assert.equal(hist.data.canRestore,true);assert.equal(hist.data.versions[0].before.thesis,'בירור מיוחד בדעת רבנו תם');
 const restore={type:'position',id:p.id,versionId:hist.data.versions[0].id,which:'before',expectedUpdatedAt:hist.data.revision};
 assert.equal((await reader.call('study/restore-version','PUT',restore)).status,403);
 assert.equal((await author.call('study/restore-version','PUT',restore)).status,200);
 assert.equal((await author.call('study/restore-version','PUT',restore)).status,409);
 p=(await visitor.call('branch?id='+bid)).data.positions[0];assert.equal(p.thesis,'בירור מיוחד בדעת רבנו תם');assert.equal(p.userId,uid);
 assert.equal((await reader.call('study/report','POST',{type:'position',id:p.id,reason:'פנייה פרטית לגבאי'})).status,200);
 assert.equal((await reader.call('study/report','POST',{type:'position',id:p.id,reason:'פנייה כפולה'})).status,409);
 assert.equal((await reader.call('study/reports')).status,403);
 const reports=await owner.call('study/reports');assert.equal(reports.status,200);assert.equal(reports.data.reports.length,1);
 assert.equal((await owner.call('study/report-review','PUT',{id:reports.data.reports[0].id,status:'closed',expectedUpdatedAt:reports.data.reports[0].updated_at,note:'טופל'})).status,200);
 assert.equal((await owner.call('study/reports')).data.reports.length,0);
 await db.prepare("INSERT INTO mail_outbox(id,recipient,subject,body,next_attempt_at,attempts) VALUES('failed-test','office@example.test','בדיקה','אין לחשוף תוכן',0,8)").run();
 assert.equal((await reader.call('admin/mail')).status,403);
 const mail=await owner.call('admin/mail');assert.equal(mail.status,200);assert.equal(mail.data.failed,1);assert(!JSON.stringify(mail.data).includes('אין לחשוף תוכן'));
 assert.equal((await owner.call('admin/mail-retry','POST',{id:'failed-test'})).status,200);
 assert.equal((await owner.call('admin/mail')).data.failed,0);
 await t.test('Branch and search pagination preserve every author and exact targeting',async()=>{
  const statements=[];
  for(let i=0;i<35;i++){
   const id='page-user-'+String(i).padStart(2,'0');
   statements.push(db.prepare("INSERT INTO users(id,handle,display_name,password_hash,recovery_hash,role,status,created_at,email,email_verified_at) VALUES(?,?,?,'x','','member','approved','2026-01-01',?,'2026-01-01')").bind(id,id,id,id+'@example.test'));
   statements.push(db.prepare("INSERT INTO positions(id,branch_id,user_id,side,thesis,status,created_at,updated_at) VALUES(?,?,?,?,?,'open','2026-01-01','2026-01-01')").bind(id+'-position',bid,id,side,'מונח יחודי לדפדוף '+i));
  }
  for(let i=0;i<statements.length;i+=20)await db.batch(statements.slice(i,i+20));
  const first=await visitor.call('branch?id='+bid),second=await visitor.call('branch?id='+bid+'&offset=30');
  assert.equal(first.status,200,JSON.stringify(first.data));assert.equal(second.status,200);assert.equal(first.data.messages.length,30);assert.equal(second.data.messages.length,6);assert.equal(first.data.moreAuthors,true);
  assert.equal(new Set([...first.data.messages,...second.data.messages].map(x=>x.userId)).size,36);
  const focus=await visitor.call('branch?id='+bid+'&authorId=page-user-34');assert.equal(focus.data.positions.length,1);assert.equal(focus.data.positions[0].userId,'page-user-34');
  const q='community/search?type=position&q='+encodeURIComponent('מונח יחודי לדפדוף');
  const a=await visitor.call(q),b=await visitor.call(q+'&offset=25');assert.equal(a.status,200);assert.equal(a.data.results.length,25);assert.equal(b.data.results.length,10);assert.equal(new Set([...a.data.results,...b.data.results].map(x=>x.id)).size,35);
 });
});


test('Admin two-factor setup, login, one-time recovery and password reset preserve the second factor',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.151'),newBrowser=client(mf,'192.0.2.152'),other=client(mf,'192.0.2.153'),member=client(mf,'192.0.2.154');
 const r=await owner.call('register','POST',registration('factor-owner',{adminCode:setupCode}));assert.equal(r.status,200);
 const m=await member.call('register','POST',registration('factor-member'));assert.equal(m.status,200);
 assert.equal((await owner.call('admin/user','POST',{id:m.data.me.id,status:'approved'})).status,200);
 assert.equal((await member.call('security/setup','POST',{currentPassword:pass})).status,403);
 const setup=await owner.call('security/setup','POST',{currentPassword:pass});assert.equal(setup.status,200);assert.match(setup.data.secret,/^[A-Z2-7]{32}$/);
 const {createHmac}=await import('node:crypto');
 const bytes=[];let value=0,bits=0;
 for(const c of setup.data.secret){value=(value<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);bits+=5;if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8}}
 const otpAt=step=>{const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));const b=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),o=b.at(-1)&15;return String((b.readUInt32BE(o)&0x7fffffff)%1000000).padStart(6,'0')};
 const step=Math.floor(Date.now()/30000),otp=otpAt(step);
 assert.equal((await owner.call('security/enable','POST',{currentPassword:pass,otp:'abc'})).status,400);
 assert.equal((await other.call('login','POST',{handle:'factor-owner',password:pass})).status,200);
 const enabled=await owner.call('security/enable','POST',{currentPassword:pass,otp});assert.equal(enabled.status,200,JSON.stringify(enabled.data));assert.equal(enabled.data.me.twoFactor,true);assert.equal(enabled.data.recoveryCodes.length,10);
 assert.equal((await other.call('me')).data.me,null);
 const stored=await db.prepare('SELECT totp_secret,totp_recovery_codes FROM users WHERE id=?').bind(r.data.me.id).first();
 assert(!stored.totp_secret.includes(setup.data.secret));assert(!stored.totp_recovery_codes.includes(enabled.data.recoveryCodes[0]));
 const challenge=await newBrowser.call('login','POST',{handle:'factor-owner',password:pass});assert.equal(challenge.data.needsOtp,true);assert.equal((await newBrowser.call('me')).data.me,null);
 assert.equal((await newBrowser.call('login','POST',{handle:'factor-owner',password:pass,otp})).status,401);
 assert.equal((await newBrowser.call('login','POST',{handle:'factor-owner',password:pass,otp:enabled.data.recoveryCodes[0]})).status,200);
 assert.equal((await other.call('login','POST',{handle:'factor-owner',password:pass,otp:enabled.data.recoveryCodes[0]})).status,401);
 assert.equal((await newBrowser.call('profile','PUT',{email:'factor-owner@example.test',currentPassword:pass,password:'new-factor-password'})).status,403);
 assert.equal((await other.call('recover','POST',{email:'factor-owner@example.test'})).status,200);
 const token=emailToken(mailboxes.get(mf),'factor-owner@example.test','reset-password');assert(token);
 assert.equal((await other.call('password/reset','POST',{token,password:'new-factor-password'})).status,200);
 assert.equal((await other.call('login','POST',{handle:'factor-owner',password:'new-factor-password'})).data.needsOtp,true);
 assert.equal((await other.call('login','POST',{handle:'factor-owner',password:'new-factor-password',otp:enabled.data.recoveryCodes[1]})).status,200);
 const disabled=await other.call('security/disable','POST',{currentPassword:'new-factor-password',otp:enabled.data.recoveryCodes[2]});assert.equal(disabled.status,200);assert.equal(disabled.data.me.twoFactor,false);
});


test('Public source attachments are binary, bounded, permissioned and hidden with their source',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.160'),member=client(mf,'192.0.2.161'),visitor=client(mf,'192.0.2.162');
 const o=await owner.call('register','POST',registration('file-owner',{adminCode:setupCode})),m=await member.call('register','POST',registration('file-member'));
 assert.equal(o.status,200);assert.equal(m.status,200);assert.equal((await owner.call('admin/user','POST',{id:m.data.me.id,status:'approved'})).status,200);
 const tid=catalog.branches[bid].topicId;
 const r=await member.call('study/resource','PUT',{topicId:tid,kind:'evidence',rank:999,archived:false,payload:{title:'מקור עם תצלום',category:'מקורות',source:'ספר',claim:'ראיה',branches:[bid]}});
 assert.equal(r.status,200,JSON.stringify(r.data));const rid=r.data.id;
 const file=Buffer.from('%PDF-1.4\n'+ ' '.repeat(300000)+'\n%%EOF\n'),path='https://example.test/api/study/attachment-upload?resourceId='+encodeURIComponent(rid)+'&rights=1&name='+encodeURIComponent('מקור.pdf');
 const upload=(cookie,body,mime='application/pdf',origin='https://example.test')=>mf.dispatchFetch(path,{method:'POST',headers:{Origin:origin,'Content-Type':mime,Cookie:cookie,'CF-Connecting-IP':'192.0.2.163'},body});
 assert.equal((await upload('',file)).status,401);
 assert.equal((await upload(member.cookie,file,'application/pdf','https://other.test')).status,403);
 assert.equal((await upload(member.cookie,Buffer.from('<html>test</html>'))).status,415);
 const res=await upload(member.cookie,file);assert.equal(res.status,200,await res.clone().text());const fid=(await res.json()).id;
 assert.equal((await upload(member.cookie,file)).status,409);
 assert.equal((await db.prepare('SELECT COUNT(*) AS c FROM study_attachment_chunks WHERE attachment_id=?').bind(fid).first()).c,2);
 const list=await visitor.call('study/attachments?resourceId='+encodeURIComponent(rid));assert.equal(list.data.items.length,1);assert.equal(list.data.items[0].filename,'מקור.pdf');assert.equal(list.data.canUpload,false);
 const download=()=>mf.dispatchFetch('https://example.test/api/study/attachment?id='+fid);
 const binary=await download();assert.equal(binary.status,200);assert.match(binary.headers.get('Content-Disposition'),/^attachment;/);assert.deepEqual(Buffer.from(await binary.arrayBuffer()),file);
 assert.equal((await member.call('study/attachment-visibility','PUT',{id:fid,hidden:true,expectedUpdatedAt:list.data.items[0].updatedAt})).status,200);
 assert.equal((await download()).status,404);assert.equal((await visitor.call('study/attachments?resourceId='+encodeURIComponent(rid))).data.items.length,0);
 const hidden=(await owner.call('study/attachments?resourceId='+encodeURIComponent(rid))).data.items[0];
 assert.equal((await owner.call('study/attachment-visibility','PUT',{id:fid,hidden:false,expectedUpdatedAt:hidden.updatedAt})).status,200);
 assert.equal((await download()).status,200);
});


test('Branch consolidation preserves IDs, source text, references, votes and rejects conflicting authors',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.170'),author=client(mf,'192.0.2.171'),visitor=client(mf,'192.0.2.172');
 const o=await owner.call('register','POST',registration('merge-owner',{adminCode:setupCode})),m=await author.call('register','POST',registration('merge-author'));
 assert.equal(o.status,200);assert.equal(m.status,200);assert.equal((await owner.call('admin/user','POST',{id:m.data.me.id,status:'approved'})).status,200);
 const tid=catalog.branches[bid].topicId,tree=(await owner.call('study/tree')).data;
 const n=tree.nodes.find(x=>x.id===bid);
 const make=title=>owner.call('study/structure','PUT',{kind:'branch',parentId:n.parentId,rank:999,archived:false,payload:{...n.payload,title,shortTitle:title}});
 const src=await make('ענף כפול לבדיקה'),dest=await make('ענף יעד לבדיקה');assert.equal(src.status,200);assert.equal(dest.status,200);
 const sourceId=src.data.id,targetId=dest.data.id;
 assert.equal((await author.call('position','PUT',position({branchId:sourceId,thesis:'עמדה בענף המקורי'}))).status,200);
 const original=(await visitor.call('branch?id='+sourceId)).data.positions[0];
 const evidence=await author.call('study/resource','PUT',{topicId:tid,kind:'evidence',rank:998,archived:false,payload:{title:'ראיה במיזוג',category:'מקור',source:'ספר',claim:'תוכן',branches:[sourceId]}});
 assert.equal(evidence.status,200);const rid=evidence.data.id;
 assert.equal((await author.call('community/vote','PUT',{resourceId:rid,verdict:'agree'})).status,200);
 assert.equal((await author.call('study/summary','PUT',{topicId:tid,body:'תמצית עם הפניה',refs:[sourceId]})).status,200);
 const path='study/merge-preview?sourceId='+sourceId+'&targetId='+targetId;
 assert.equal((await author.call(path)).status,403);
 const p=await owner.call(path);assert.equal(p.status,200);assert.equal(p.data.canMerge,true);
 const body={sourceId,targetId,sourceUpdatedAt:p.data.source.updatedAt,targetUpdatedAt:p.data.target.updatedAt,confirm:true};
 assert.equal((await author.call('study/merge','POST',body)).status,403);
 assert.equal((await owner.call('study/merge','POST',body)).status,200);
 const current=await visitor.call('branch?id='+targetId);assert.equal(current.status,200);assert.equal(current.data.positions[0].id,original.id);assert.equal(current.data.positions[0].thesis,'עמדה בענף המקורי');
 assert.equal((await visitor.call('branch?id='+sourceId)).status,404);
 const after=(await visitor.call('study/tree')).data;assert(after.merges.some(x=>x.sourceId===sourceId&&x.targetId===targetId));assert(!after.nodes.some(n=>n.id===sourceId));
 assert.deepEqual(after.resources.find(r=>r.id===rid).payload.branches,[targetId]);
 assert.equal((await visitor.call('community/proof?id='+encodeURIComponent(rid))).data.votes.length,1);
 assert.deepEqual((await author.call('study/summaries?topicId='+tid)).data.mine.refs,[targetId]);
 const origins=await visitor.call('study/merge-origins?branchId='+targetId);assert.equal(origins.status,200);assert.equal(origins.data.origins[0].payload.title,'ענף כפול לבדיקה');
 assert.equal((await visitor.call('study/history?type=position&id='+original.id)).status,200);
 const second=await make('עוד ענף כפול');assert.equal(second.status,200);
 assert.equal((await author.call('position','PUT',position({branchId:second.data.id,thesis:'עמדה נוספת'}))).status,200);
 const conflict=await owner.call('study/merge-preview?sourceId='+second.data.id+'&targetId='+targetId);assert.equal(conflict.status,200);assert.equal(conflict.data.canMerge,false);assert.deepEqual(conflict.data.conflicts,['merge-author']);
});


test('The public directory and topic-scoped pages preserve the complete catalog without shipping it in HTML',async t=>{
 const {mf}=await instance();t.after(()=>mf.dispose());const visitor=client(mf,'192.0.2.180');
 const directory=await visitor.call('study/directory?offset=0');assert.equal(directory.status,200);assert.equal(directory.data.topics.length,3);
 const outline=directory.data.topics.find(x=>x.id==='shomer-aveidah');assert.equal(outline.payload.discussionMode,'open');assert.equal(outline.chaptersCount,6);assert.equal(outline.branchesCount,0);assert.equal(outline.creatorId,null);
 const outlineTree=(await visitor.call('study/tree?topicId=shomer-aveidah&offset=0')).data;assert.equal(outlineTree.nodes.length,7);assert.equal(outlineTree.resources.length,0);assert(outlineTree.nodes.every(n=>!n.payload.intro&&!n.creatorId));assert.deepEqual(outlineTree.nodes.filter(n=>n.kind==='chapter').sort((a,b)=>a.rank-b.rank).map(n=>n.payload.title),['יסוד חיוב השמירה','דין שומר אבידה','פרוטה דרב יוסף','חובת הטיפול באבידה','חיובי האחריות','גמר חיובי השמירה']);
 const t1=directory.data.topics.find(x=>x.id==='bein-hashmashot');assert.equal(t1.branchesCount,118);assert.equal(t1.chaptersCount,10);
 assert(!JSON.stringify(directory.data).includes('references'));assert.equal((await visitor.call('study/directory?all=1')).status,401);
 const ids=[],resources=[];let offset=0;
 for(;;){const r=await visitor.call('study/tree?topicId=bein-hashmashot&offset='+offset);assert.equal(r.status,200);assert(r.data.nodes.length<=60);assert(r.data.nodes.every(n=>n.topicId===t1.id));ids.push(...r.data.nodes.map(n=>n.id));resources.push(...r.data.resources.map(x=>x.id));if(!r.data.more)break;offset+=60}
 assert.equal(ids.length,129);assert.equal(new Set(ids).size,129);assert.equal(new Set(resources).size,56);
 const html=await mf.dispatchFetch('https://example.test/');assert((await html.text()).length<100000);
 const demo=await visitor.call('study/tree?topicId=tekhelet&offset=0');assert(demo.data.nodes.some(n=>n.demo?.posts?.length));
});

test('Authors can delete their own contributions, moderators can delete any, and replies survive',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.210'),member=client(mf,'192.0.2.211'),visitor=client(mf,'192.0.2.212');
 const o=await owner.call('register','POST',registration('delete-owner',{adminCode:setupCode}));
 const m=await member.call('register','POST',registration('delete-member'));
 assert.equal(o.status,200);assert.equal(m.status,200);
 assert.equal((await owner.call('admin/user','POST',{id:m.data.me.id,status:'approved'})).status,200);
 const branch=async()=>(await visitor.call('branch?id='+bid)).data;
 const remove=(who,type,p,revision=p.updatedAt)=>who.call('study/delete','POST',{type,id:p.id,expectedUpdatedAt:revision});
 assert.equal((await member.call('position','PUT',position({thesis:'קטע להסרה ועוד דברים'}))).status,200);
 let p=(await branch()).positions.find(x=>x.userId===m.data.me.id);
 const created=(await visitor.call('community/latest')).data.events.find(e=>e.entityId===p.id&&e.action==='create');
 assert.equal(created.after.thesis,'קטע להסרה ועוד דברים');
 assert.equal(created.before,null);assert.equal(created.authorId,m.data.me.id);assert(created.topicTitle);

 assert.equal((await visitor.call('study/delete','POST',{type:'position',id:p.id,expectedUpdatedAt:p.updatedAt})).status,401);
 assert.equal((await member.call('study/edit','PUT',{...position(),type:'position',id:p.id,expectedUpdatedAt:p.updatedAt,redact:true})).status,403);
 assert.equal((await owner.call('study/edit','PUT',{...position({thesis:'ועוד דברים'}),type:'position',id:p.id,expectedUpdatedAt:p.updatedAt,redact:true})).status,200);
 const h=await visitor.call('study/history?type=position&id='+p.id);assert.equal(h.status,200);assert(!JSON.stringify(h.data).includes('קטע להסרה'));
 const old=await visitor.call('history?id='+p.id);assert(!JSON.stringify(old.data).includes('קטע להסרה'));
 const feed=(await visitor.call('community/latest')).data;
 assert(!JSON.stringify(feed).includes('קטע להסרה'));
 assert(!feed.events.some(e=>e.entityId===p.id));

 const adminHistory=await owner.call('study/history?type=position&id='+p.id+'&private=1');assert(JSON.stringify(adminHistory.data).includes('קטע להסרה'));
 p=(await branch()).positions.find(x=>x.id===p.id);
 assert.equal((await owner.call('comment','POST',{branchId:bid,targetId:p.id,text:'דברי מנהל שנשארים'})).status,200);
 const comment=(await branch()).comments.find(x=>x.userId===o.data.me.id);
 assert.equal((await member.call('comment','POST',{branchId:bid,replyTo:comment.id,text:'תשובת משתתף שנשארת'})).status,200);
 assert.equal((await remove(member,'comment',comment)).status,403);
 assert.equal((await remove(member,'position',p,'stale')).status,409);
 assert.equal((await remove(member,'position',p)).status,200);
 let data=await branch();assert(!data.positions.some(x=>x.id===p.id));assert(data.comments.some(x=>x.id===comment.id&&x.targetId===null));assert.equal(data.comments.length,2);
 assert.equal((await visitor.call('study/history?type=position&id='+p.id)).status,200);
 assert.equal((await visitor.call('study/history?type=position&id='+p.id)).data.versions[0].action,'author-delete');
 assert.equal((await member.call('position','PUT',position({thesis:'נוסח חדש אחרי מחיקה'}))).status,200);
 assert((await visitor.call('community/latest')).data.events.some(e=>e.entityId===p.id&&e.action==='author-delete'&&e.before.thesis==='ועוד דברים'));
 let newPosition=(await branch()).positions.find(x=>x.userId===m.data.me.id);
 assert.equal((await member.call('position','PUT',position({thesis:'נוסח מתוקן',expectedUpdatedAt:newPosition.updatedAt}))).status,200);
 const edited=(await visitor.call('community/latest')).data.events.find(e=>e.entityId===newPosition.id&&e.action==='edit');
 assert.equal(edited.before.thesis,'נוסח חדש אחרי מחיקה');assert.equal(edited.after.thesis,'נוסח מתוקן');

 assert.equal((await remove(owner,'comment',data.comments.find(x=>x.id===comment.id))).status,200);
 data=await branch();assert.equal(data.comments.length,1);assert.equal(data.comments[0].replyTo,null);
 const tid=catalog.branches[bid].topicId;
 assert.equal((await member.call('study/summary','PUT',{topicId:tid,body:'תמצית למחיקה',refs:[]})).status,200);
 const s=(await member.call('study/summaries?topicId='+tid)).data.mine;
 assert.equal((await remove(member,'summary',s)).status,200);
 assert.equal((await member.call('study/summaries?topicId='+tid)).data.mine,null);
 const proof=await owner.call('study/resource','PUT',{topicId:tid,kind:'evidence',rank:0,archived:false,payload:{title:'ראיה לבדיקת מחיקה',category:'ראשונים',scholar:'',source:'ספר דף א',quotation:'',claim:'ראיה',reply:'',state:'',branches:[bid]}});
 assert.equal(proof.status,200,JSON.stringify(proof.data));
 const rid=proof.data.id;
 const a=await member.call('community/reply','POST',{resourceId:rid,branchId:bid,kind:'question',body:'שאלה למחיקה'});
 assert.equal(a.status,200,JSON.stringify(a.data));
 const b=await owner.call('community/reply','POST',{resourceId:rid,parentId:a.data.id,kind:'answer',body:'תשובה נשארת'});
 assert.equal(b.status,200,JSON.stringify(b.data));
 const read=async()=>(await visitor.call('community/proof?id='+encodeURIComponent(rid))).data.replies;
 const rows=await read();assert.equal((await remove(member,'proof',rows.find(x=>x.id===b.data.id))).status,403);
 assert.equal((await remove(member,'proof',rows.find(x=>x.id===a.data.id))).status,200);
 const surviving=await read();assert.equal(surviving.length,1);assert.equal(surviving[0].id,b.data.id);assert.equal(surviving[0].parentId,null);assert.equal(surviving[0].depth,0);
 assert.equal((await db.prepare("SELECT COUNT(*) AS c FROM study_events WHERE action IN ('delete','author-delete')").first()).c,4);
});

test('Author branch removal is conditional, reports remain private, and the activity feed is filterable',async t=>{
 const {mf}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.225'),author=client(mf,'192.0.2.226'),reader=client(mf,'192.0.2.227'),guest=client(mf,'192.0.2.228');
 const o=await owner.call('register','POST',registration('branch-delete-owner',{adminCode:setupCode}));
 const a=await author.call('register','POST',registration('branch-delete-author'));
 const r=await reader.call('register','POST',registration('branch-delete-reader'));
 assert.equal(o.status,200);assert.equal(a.status,200);assert.equal(r.status,200);
 for(const id of [a.data.me.id,r.data.me.id])assert.equal((await owner.call('admin/user','POST',{id,status:'approved'})).status,200);
 const original=(await owner.call('study/tree')).data.nodes.find(n=>n.id===bid);
 const make=async title=>{const made=await author.call('study/structure','PUT',{kind:'branch',parentId:original.parentId,rank:999,archived:false,payload:{...original.payload,title,shortTitle:title,related:[]}});assert.equal(made.status,200,JSON.stringify(made.data));return made.data.id};
 const id1=await make('ענף חדש למחיקה');
 const check=async(who,id)=>who.call('study/branch-delete-check?id='+id);
 let state=await check(author,id1);assert.equal(state.status,200,JSON.stringify(state.data));assert.equal(state.data.allowed,true);
 assert.equal((await check(reader,id1)).data.allowed,false);
 assert.equal((await reader.call('study/branch-delete','POST',{id:id1,expectedUpdatedAt:state.data.revision})).status,403);
 assert.equal((await author.call('study/branch-delete','POST',{id:id1,expectedUpdatedAt:'stale'})).status,409);
 assert.equal((await author.call('study/branch-delete','POST',{id:id1,expectedUpdatedAt:state.data.revision})).status,200);
 assert.equal((await guest.call('branch?id='+id1)).status,404);
 const id2=await make('ענף שנכתב עליו מענה');
 assert.equal((await reader.call('position','PUT',position({branchId:id2,thesis:'תשובת משתתף אחר'}))).status,200);
 state=await check(author,id2);assert.equal(state.data.allowed,false);
 assert.equal((await author.call('study/branch-delete','POST',{id:id2,expectedUpdatedAt:state.data.revision})).status,409);
 const p=(await guest.call('branch?id='+id2)).data.positions.find(x=>x.userId===r.data.me.id);
 assert.equal((await reader.call('study/delete','POST',{type:'position',id:p.id,expectedUpdatedAt:p.updatedAt})).status,200);
 assert.equal((await check(author,id2)).data.allowed,false,'A historical reply also prevents author deletion');
 assert.equal((await reader.call('study/report','POST',{type:'node',id:id2,reason:'בירור לגבאי'})).status,200);
 assert.equal((await reader.call('study/report','POST',{type:'site',id:'site',reason:'הצעת תיקון באתר'})).status,200);
 assert.equal((await reader.call('study/audit')).status,403);assert.equal((await guest.call('study/metrics')).status,401);
 const audit=await owner.call('study/audit');assert.equal(audit.status,200,JSON.stringify(audit.data));assert(audit.data.events.some(x=>x.entity_id===p.id&&x.action==='delete'&&x.before.thesis==='תשובת משתתף אחר'));
 assert.equal((await owner.call('study/metrics')).status,200);
 const reports=await owner.call('study/reports');assert(reports.data.reports.some(x=>x.entity_type==='site'));
 assert.equal((await reader.call('study/reports')).status,403);
 const filtered=await guest.call('community/latest?topicId='+original.topicId+'&author=branch-delete-author');assert.equal(filtered.status,200,JSON.stringify(filtered.data));assert(filtered.data.events.length>0);assert(filtered.data.events.every(x=>x.topicId===original.topicId&&x.actor==='branch-delete-author'));
 assert(!(await guest.call('community/latest')).data.events.some(x=>x.nodeId===id1));
});

test('Administrator participant view uses ordinary read permissions',async t=>{
 const {mf}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.230');
 const o=await owner.call('register','POST',registration('preview-owner',{adminCode:setupCode}));
 assert.equal(o.status,200);
 const opt={headers:{'X-Study-Reader-View':'1'}};
 const view=await owner.call('me','GET',undefined,opt);
 assert.equal(view.data.readerView,true);
 assert.equal(view.data.me.role,'member');
 assert.equal(view.data.me.isOwner,false);
 for(const path of ['admin','study/tree?all=1','study/audit','study/metrics','study/reports'])assert.equal((await owner.call(path,'GET',undefined,opt)).status,403,path);
 assert.equal((await owner.call('position','PUT',position(),opt)).status,403);
 assert.equal((await owner.call('me')).data.me.role,'admin');
 const questions=await owner.call('study/questions?topicId='+catalog.branches[bid].topicId,'GET',undefined,opt);
 assert.equal(questions.status,200,JSON.stringify(questions.data));
 assert(Array.isArray(questions.data.nodes));
});

test('Evidence and editorial summaries can be removed with appropriate safeguards',async t=>{
 const {mf}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.233'),member=client(mf,'192.0.2.234'),guest=client(mf,'192.0.2.235');
 const o=await owner.call('register','POST',registration('remove-resource-owner',{adminCode:setupCode}));
 const m=await member.call('register','POST',registration('remove-resource-member'));
 assert.equal(o.status,200);assert.equal(m.status,200);
 assert.equal((await owner.call('admin/user','POST',{id:m.data.me.id,status:'approved'})).status,200);
 const tid=catalog.branches[bid].topicId;
 const resource=await member.call('study/resource','PUT',{topicId:tid,kind:'evidence',rank:999,archived:false,payload:{title:'ראיה עצמאית להסרה',category:'בדיקה',source:'ב״מ עא ע״ב',claim:'ראיה',branches:[bid]}});
 assert.equal(resource.status,200,JSON.stringify(resource.data));
 const check=await member.call('study/resource-delete-check?id='+resource.data.id);
 assert.equal(check.status,200,JSON.stringify(check.data));assert.equal(check.data.allowed,true);
 assert.equal((await member.call('study/resource-delete','POST',{id:resource.data.id,expectedUpdatedAt:check.data.revision})).status,200);
 assert.equal((await guest.call('community/proof?id='+resource.data.id)).status,404);
 const e=await owner.call('admin/editorial','PUT',{branchId:bid,summary:'תקציר מיוחד להסרה',agreements:[],questions:[],status:'open'});
 assert.equal(e.status,200);
 const b=await guest.call('branch?id='+bid);
 assert.equal((await member.call('study/editorial-delete','POST',{id:bid,expectedUpdatedAt:b.data.editorial.updatedAt})).status,403);
 assert.equal((await owner.call('study/editorial-delete','POST',{id:bid,expectedUpdatedAt:b.data.editorial.updatedAt})).status,200);
 assert.equal((await guest.call('branch?id='+bid)).data.editorial,null);
 assert(!JSON.stringify((await guest.call('community/latest')).data).includes('תקציר מיוחד להסרה'));
});

test('Author deletion has a thirty-minute exception; moderator deletion and editing leave no public trace',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.240'),member=client(mf,'192.0.2.241'),guest=client(mf,'192.0.2.242');
 const o=await owner.call('register','POST',registration('silent-owner',{adminCode:setupCode}));
 const m=await member.call('register','POST',registration('silent-member'));
 assert.equal(o.status,200);assert.equal(m.status,200);
 assert.equal((await owner.call('admin/user','POST',{id:m.data.me.id,status:'approved'})).status,200);
 const create=async thesis=>{assert.equal((await member.call('position','PUT',position({thesis}))).status,200);return (await guest.call('branch?id='+bid)).data.positions.find(p=>p.userId===m.data.me.id)};
 const remove=async(who,p)=>who.call('study/delete','POST',{type:'position',id:p.id,expectedUpdatedAt:p.updatedAt});
 const feed=async()=>(await guest.call('community/latest')).data.events;
 let p=await create('מחיקה מיידית בלי מענה');
 assert.equal((await remove(member,p)).status,200);
 assert(!(await feed()).some(e=>e.entityId===p.id));
 assert.equal((await guest.call('study/history?type=position&id='+p.id)).status,404);
 p=await create('דברים שנכתבו לפני שעה');
 await db.prepare("UPDATE positions SET created_at=? WHERE id=?").bind(new Date(Date.now()-3600000).toISOString(),p.id).run();
 assert.equal((await remove(member,p)).status,200);
 assert((await feed()).some(e=>e.entityId===p.id&&e.action==='author-delete'&&e.before.thesis==='דברים שנכתבו לפני שעה'));
 p=await create('תוכן שהגבאי מסיר');
 assert.equal((await owner.call('study/edit','PUT',{...position({thesis:'תוכן ראוי'}),type:'position',id:p.id,expectedUpdatedAt:p.updatedAt,redact:false})).status,200);
 for(const who of [guest,member,owner]){
  const h=await who.call('study/history?type=position&id='+p.id);assert.equal(h.status,200);assert.equal(h.data.versions.length,0);
  const activity=await who.call('study/activity?nodeId='+bid);assert(!activity.data.events.some(e=>e.entityId===p.id));
 }
 p=(await guest.call('branch?id='+bid)).data.positions.find(x=>x.id===p.id);
 assert.equal((await remove(owner,p)).status,200);
 assert(!(await feed()).some(e=>e.entityId===p.id));
 assert.equal((await guest.call('study/history?type=position&id='+p.id)).status,404);
});

test('Moderator summary removal clears the opening and editorial text together, including outside the branch',async t=>{
 const {mf}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.244'),guest=client(mf,'192.0.2.245');
 assert.equal((await owner.call('register','POST',registration('clear-summary-admin',{adminCode:setupCode}))).status,200);
 const n=(await guest.call('study/tree')).data.nodes.find(x=>x.id===bid);
 assert.equal((await owner.call('study/structure','PUT',{id:n.id,kind:n.kind,parentId:n.parentId,rank:n.rank,archived:false,expectedUpdatedAt:n.updatedAt,payload:{...n.payload,summary:'פתיחה שאין להציג'}})).status,200);
 assert.equal((await owner.call('admin/editorial','PUT',{branchId:bid,summary:'תקציר שאין להציג',agreements:[],questions:[],status:'open'})).status,200);
 const b=(await guest.call('branch?id='+bid)).data;
 assert.equal((await owner.call('study/editorial-delete','POST',{id:bid,expectedUpdatedAt:b.editorial.updatedAt})).status,200);
 const updated=(await guest.call('study/tree')).data.nodes.find(x=>x.id===bid);
 assert.equal(updated.payload.title,n.payload.title);assert.equal(updated.payload.summary,'');
 assert.equal((await guest.call('branch?id='+bid)).data.editorial,null);
 const feed=await guest.call('community/latest');assert(!JSON.stringify(feed.data).includes('שאין להציג'));
});
test('One-time cleanup is limited to the identified study, preserves titles and other participants',async t=>{
 const {mf,db}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.246'),writer=client(mf,'192.0.2.247'),other=client(mf,'192.0.2.248');
 const o=await owner.call('register','POST',registration('cleanup-admin',{adminCode:setupCode}));
 const a=await writer.call('register','POST',registration('cleanup-writer',{name:'שלום אברהם'}));
 const b=await other.call('register','POST',registration('cleanup-other'));
 assert.equal(o.status,200);assert.equal(a.status,200);assert.equal(b.status,200);
 for(const u of [a,b])assert.equal((await owner.call('admin/user','POST',{id:u.data.me.id,status:'approved'})).status,200);
 const tid='d0643a34-aabc-4a1f-9d00-9f1de051e059',cid='cleanup-chapter',nid='cleanup-branch',at=new Date().toISOString(),uid=a.data.me.id;
 const insert=(id,kind,parent,p)=>db.prepare('INSERT INTO study_nodes(id,kind,parent_id,topic_id,rank,payload,updated_at,edited_by,created_by) VALUES(?,?,?,?,0,?,?,?,?)').bind(id,kind,parent,tid,JSON.stringify(p),at,uid,uid).run();
 await insert(tid,'topic',null,{title:'שיעורי תורה',intro:'פתיחה לא מורשית'});
 await insert(cid,'chapter',tid,{title:'פרק לשימור',intro:'פתיחה לא מורשית'});
 await insert(nid,'branch',cid,{title:'ענף לשימור',shortTitle:'ענף לשימור',summary:'תקציר לא מורשה',status:'open',sides:{pro:'צד א׳',con:'צד ב׳',other:'צד נוסף'},agreements:[],questions:[],arguments:[],references:[],related:[]});
 assert.equal((await writer.call('position','PUT',position({branchId:nid,side:'pro',thesis:'דברים לא מורשים'}))).status,200);
 assert.equal((await other.call('position','PUT',position({branchId:nid,side:'pro',thesis:'דברי כותב אחר'}))).status,200);
 assert.equal((await writer.call('position','PUT',position({thesis:'תוכן בסוגיה אחרת'}))).status,200);
 const source=readFileSync('migrations/0016_requested_study_cleanup.sql','utf8').replace(/^--.*$/gm,'');
 for(const sql of source.trim().split(/;\s*(?=CREATE|PRAGMA|ALTER|UPDATE|DROP|INSERT|DELETE|$)/).map(x=>x.trim()).filter(Boolean))await db.prepare(sql).run();
 const n=await db.prepare('SELECT payload FROM study_nodes WHERE id=?').bind(nid).first();assert.equal(JSON.parse(n.payload).title,'ענף לשימור');assert.equal(JSON.parse(n.payload).summary,'');
 const results=await other.call('branch?id='+nid);assert.equal(results.status,200);assert.equal(results.data.positions.length,1);assert.equal(results.data.positions[0].thesis,'דברי כותב אחר');
 assert.equal((await other.call('branch?id='+bid)).data.positions.find(p=>p.userId===uid).thesis,'תוכן בסוגיה אחרת');
 const latest=await other.call('community/latest?topicId='+tid);
 assert.equal(latest.status,200,JSON.stringify(latest.data));
 assert(!JSON.stringify(latest.data).includes('דברים לא מורשים'));
 assert(!JSON.stringify(latest.data).includes('תקציר לא מורשה'));
 assert(!JSON.stringify(latest.data).includes('פתיחה לא מורשית'));
 for(const [id,title] of [[tid,'שיעורי תורה'],[cid,'פרק לשימור'],[nid,'ענף לשימור']]){
  const events=latest.data.events.filter(e=>e.type==='node'&&e.entityId===id);
  assert.equal(events.length,1,JSON.stringify(events));
  assert.equal(events[0].action,'create');assert.equal(events[0].before,null);
  assert.equal(events[0].after.payload.title,title);
  const created=await db.prepare("SELECT created_at FROM study_events WHERE entity_type='node' AND entity_id=? AND action='create'").bind(id).first();
  assert.equal(events[0].date,created.created_at);
 }
 const h=(await other.call('study/history?type=node&id='+nid)).data;
 assert.equal(h.versions.length,0,'Moderator edits remain private');
 const next=await other.call('community/latest?topicId='+tid+'&before='+latest.data.events.at(-1).id);
 assert.equal(next.data.events.length,0,'No duplicated events on pagination');
});

test('Fine watches, report assignment, scoped managers and branch locking enforce permissions',async t=>{
 const {mf}=await instance();t.after(()=>mf.dispose());
 const owner=client(mf,'192.0.2.249'),a=client(mf,'192.0.2.250'),b=client(mf,'192.0.2.251'),g=client(mf,'192.0.2.252');
 const o=await owner.call('register','POST',registration('scoped-owner',{adminCode:setupCode})),u=await a.call('register','POST',registration('scoped-manager')),v=await b.call('register','POST',registration('scoped-reader'));
 assert.equal(o.status,200);assert.equal(u.status,200);assert.equal(v.status,200);
 for(const x of [u,v])assert.equal((await owner.call('admin/user','POST',{id:x.data.me.id,status:'approved'})).status,200);
 const tid=catalog.branches[bid].topicId;
 assert.equal((await b.call('study/item-watch','PUT',{kind:'branch',id:bid,enabled:true})).status,200);
 assert.equal((await a.call('position','PUT',position({thesis:'דברים למעקב פרטני'}))).status,200);
 let inbox=await b.call('study/inbox');assert.equal(inbox.status,200,JSON.stringify(inbox.data));assert(inbox.data.events.some(e=>e.type==='position'&&e.nodeId===bid));assert(inbox.data.unread>=1);
 assert.equal((await b.call('study/read','POST',{through:inbox.data.events[0].id})).status,200);
 assert.equal((await b.call('study/inbox')).data.unread,0);
 assert.equal((await a.call('study/branch-lock','PUT',{branchId:bid,locked:true})).status,403);
 assert.equal((await owner.call('study/topic-manager','PUT',{topicId:tid,userId:u.data.me.id,enabled:true})).status,200);
 assert.equal((await a.call('study/governance?topicId='+tid)).data.canManage,true);
 assert.equal((await a.call('admin')).status,403);
 assert.equal((await a.call('study/branch-lock','PUT',{branchId:bid,locked:true})).status,200);
 assert((await g.call('study/governance?topicId='+tid)).data.locks.includes(bid));
 assert.equal((await b.call('position','PUT',position())).status,409);
 assert.equal((await b.call('comment','POST',{branchId:bid,text:'תגובה אסורה בנעילה'})).status,409);
 assert.equal((await a.call('study/branch-lock','PUT',{branchId:bid,locked:false})).status,200);
 assert.equal((await b.call('position','PUT',position())).status,200);
 assert.equal((await b.call('study/report','POST',{type:'node',id:bid,reason:'פנייה לשיוך'})).status,200);
 const report=(await owner.call('study/reports')).data.reports.find(r=>r.reason==='פנייה לשיוך');
 assert.equal((await b.call('study/report-assign','PUT',{id:report.id,userId:o.data.me.id,expectedUpdatedAt:report.updated_at})).status,403);
 assert.equal((await owner.call('study/report-assign','PUT',{id:report.id,userId:o.data.me.id,expectedUpdatedAt:report.updated_at})).status,200);
 assert.equal((await owner.call('study/reports')).data.reports.find(r=>r.id===report.id).assigned_to,o.data.me.id);
 assert.equal((await owner.call('study/topic-manager','PUT',{topicId:tid,userId:u.data.me.id,enabled:false})).status,200);
 assert.equal((await a.call('study/branch-lock','PUT',{branchId:bid,locked:true})).status,403);
});


test('Open study can start with chapter headings only, allow local debate and neutral sources',async t=>{
 const {mf}=await instance();t.after(()=>mf.dispose());const owner=client(mf,'192.0.2.201'),reader=client(mf,'192.0.2.202');
 assert.equal((await owner.call('register','POST',registration('open-study-owner',{adminCode:setupCode}))).status,200);
 const create={kind:'topic',rank:100,archived:false,payload:{title:'סוגיא עיונית לבדיקה',discussionMode:'open'},initialChapter:{title:'פרק ראשון'},additionalChapters:['פרק שני','פרק שלישי']};
 assert.equal((await owner.call('study/structure','PUT',{...create,additionalChapters:['פרק ראשון']})).status,400);
 const made=await owner.call('study/structure','PUT',create);assert.equal(made.status,200,JSON.stringify(made.data));const tid=made.data.id;
 const tree=async()=> (await reader.call('study/tree?topicId='+tid+'&offset=0')).data.nodes;
 const nodes=await tree();assert.equal(nodes.length,4);assert.equal(nodes.find(n=>n.id===tid).payload.discussionMode,'open');const cid=nodes.find(n=>n.kind==='chapter').id;
 const request={kind:'branch',parentId:cid,rank:10,archived:false,payload:{title:'ענף לבירור',shortTitle:'ענף לבירור',status:'open',agreements:[],questions:[],arguments:[],references:[],related:[],discussionMode:'inherit'}};
 const branch=await owner.call('study/structure','PUT',request);assert.equal(branch.status,200,JSON.stringify(branch.data));const branchId=branch.data.id;
 const pos=await owner.call('position','PUT',position({branchId,side:'other',thesis:'ביאור ללא שיוך לצד',evidence:'',rebuttal:'',sources:[]}));assert.equal(pos.status,200,JSON.stringify(pos.data));
 const current=(await tree()).find(n=>n.id===branchId);
 const edit=await owner.call('study/structure','PUT',{...request,id:branchId,expectedUpdatedAt:current.updatedAt,payload:{...current.payload,discussionMode:'debate'}});assert.equal(edit.status,200,JSON.stringify(edit.data));
 assert.equal((await tree()).find(n=>n.id===branchId).payload.discussionMode,'debate');assert.equal((await reader.call('branch?id='+branchId)).data.positions[0].thesis,'ביאור ללא שיוך לצד');
 const evidence=await owner.call('study/resource','PUT',{kind:'evidence',topicId:tid,rank:10,archived:false,payload:{title:'מקור לעיון',category:'ראשונים',source:'מראה מקום',branches:[branchId]}});assert.equal(evidence.status,200,JSON.stringify(evidence.data));
 assert.equal((await owner.call('community/vote','PUT',{resourceId:evidence.data.id,verdict:'agree'})).status,400);
 assert(!(await reader.call('community/verdicts?topicId='+tid)).data.cards.some(x=>x.id===evidence.data.id));
});
