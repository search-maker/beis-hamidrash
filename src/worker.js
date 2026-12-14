import { checkMail, sendAccountLink, queuedMail, flushMail } from './mail.js';
import { studyRoutes, studyApi, branchMeta, topicMeta, queueStudyMail } from './study.js';
import { commentVisible } from './community.js';
import { factorSecret, encryptFactor, otpStep, recoverySet, consumeFactor } from './totp.js';
import { attachmentRoutes, attachmentsApi } from './attachments.js';
import { privateRoutes, privateApi } from './private.js';
import { feedbackRoutes, feedbackApi } from './feedback.js';
import { validSourceRef, isLibraryRef, activeOtzaria, otzariaPreview, libraryCatalog } from './otzaria.js';

const SESSION_SECONDS = 7 * 86400;
const ITERATIONS = 100000; // Workers Web Crypto supports up to 100,000 PBKDF2 iterations.
const encoder = new TextEncoder();
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function fail(status, message) { throw new ApiError(status, message); }
const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const hex = bytes => [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = s => Uint8Array.from(s.match(/../g) || [], x => parseInt(x, 16));
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', encoder.encode(s)));
function equal(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
async function derive(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unhex(salt), iterations: ITERATIONS, hash: 'SHA-256' }, key, 256));
}
async function hashPassword(password) {
  const salt = random();
  return `pbkdf2$${salt}$${await derive(password, salt)}`;
}
async function verifyPassword(password, stored) {
  const [, salt, hash] = (stored || `pbkdf2$${'00'.repeat(32)}$${'00'.repeat(32)}`).split('$');
  return equal(await derive(password, salt), hash);
}
function text(data, key, max, required = false, trim = true) {
  const v = data[key] === undefined ? '' : data[key];
  if (typeof v !== 'string' || v.length > max || (required && !v.trim())) fail(400, 'שדה לא תקין: ' + key);
  return trim ? v.trim() : v;
}
function password(data, key = 'password', minimum = 8) {
  const p = text(data, key, 128, true, false);
  if (p.length < minimum) fail(400, 'הסיסמה צריכה להכיל לפחות '+minimum+' תווים.');
  return p;
}
function handle(data) {
  const value = text(data, 'handle', 80, true).normalize('NFKC').trim().replace(/ +/g,' ').toLowerCase();
  if (!/^[\p{L}\p{N}_-]+(?: [\p{L}\p{N}_-]+)*$/u.test(value)||value.length<3||value.length>40) fail(400, 'שם כניסה: 3–40 אותיות או ספרות; ניתן לכלול רווח, מקף או קו תחתון.');
  return value;
}
function emailAddress(data) {
  const value=text(data,'email',254,true).normalize('NFC').toLowerCase();
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(value)) fail(400,'כתובת המייל אינה תקינה.');
  return value;
}
function choice(value, values) {
  if (!values.includes(value)) fail(400, 'ערך לא תקין.');
  return value;
}
function list(data, key, max = 12500) {
  const value = data[key] ?? [];
  if (!Array.isArray(value) || value.length > 100 || value.some(x => typeof x !== 'string') || value.join('\n').length > max) fail(400, 'רשימה לא תקינה: ' + key);
  return value.map(x => x.trim()).filter(Boolean);
}
async function branchId(value,db,includeArchived=false) {
  return (await branchMeta(db,value,fail,includeArchived)).id;
}
function publicUser(u) {
  return u ? { id: u.id, handle: u.handle, name: u.display_name, email:u.email, emailVerified:!!u.email_verified_at, role: u.role, status: u.status, isOwner:!!u.is_owner, twoFactor:!!u.totp_secret, reviewedAt: u.reviewed_at } : null;
}
function cookie(req, token = '', age = SESSION_SECONDS) {
  return `bm_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${new URL(req.url).protocol === 'https:' ? '; Secure' : ''}`;
}
async function session(req, db) {
  const token = req.headers.get('Cookie')?.match(/(?:^|;\s*)bm_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return null;
  return db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.status<>\'blocked\'').bind(await sha(token), Math.floor(Date.now()/1000)).first();
}
function requireUser(user, admin = false, approved = false) {
  if (!user) fail(401, 'יש להתחבר לחשבון.');
  if (admin && user.role !== 'admin') fail(403, 'פעולה זו מותרת למנהל בלבד.');
  if (approved && user.status !== 'approved') fail(403, 'החשבון ממתין לאישור המנהל.');
  if (approved && !user.email_verified_at && !(user.is_owner && !user.email)) fail(403,'יש לאמת את כתובת המייל לפני ביצוע הפעולה.');
  return user;
}
async function newSession(db, userId, req, extra = {}, guard=null) {
  const token = random(),hash=await sha(token),expires=Math.floor(Date.now()/1000)+SESSION_SECONDS;
  if(guard){const inserted=await db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) SELECT ?,id,? FROM users WHERE id=? AND password_hash=? AND totp_secret IS ? AND status<>'blocked'").bind(hash,expires,userId,guard.password_hash,guard.totp_secret??null).run();if(!inserted.meta.changes)fail(409,'פרטי החשבון השתנו. נסו להתחבר שוב.');}
  else await db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(hash,userId,expires).run();
  const user = await db.prepare('SELECT * FROM users WHERE id=?').bind(userId).first();
  return json({ me: publicUser(user), ...extra }, 200, { 'Set-Cookie': cookie(req, token) });
}
async function rate(db, key, limit, windowSeconds) {
  const time = Math.floor(Date.now()/1000), bucket = Math.floor(time/windowSeconds);
  const r = await db.prepare('INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(key+':'+bucket, (bucket+1)*windowSeconds).first();
  if (r.count > limit) fail(429, 'יותר מדי ניסיונות. נסו שוב מאוחר יותר.');
}
async function accountLink(db,env,user,purpose) {
  checkMail(env);
  const token=random(),expiry=Math.floor(Date.now()/1000)+(purpose==='verify_email'?86400:1800);
  await db.batch([
    db.prepare('DELETE FROM account_tokens WHERE user_id=? AND purpose=?').bind(user.id,purpose),
    db.prepare('INSERT INTO account_tokens(token_hash,user_id,purpose,email,expires_at) VALUES(?,?,?,?,?)').bind(await sha(token),user.id,purpose,user.email,expiry)
  ]);
  try{await sendAccountLink(env,user.email,purpose,token);return true;}
  catch{console.error('Account email could not be delivered.');return false;}
}
async function registrationNotices(db,env,user) {
  const admins=await db.prepare("SELECT id,email FROM users WHERE role='admin' AND status='approved' AND email_verified_at IS NOT NULL AND email IS NOT NULL").all();
  const recipients=new Map(admins.results.map(a=>[a.email.toLowerCase(),a.email]));
  if(env.REGISTRATION_NOTIFY_EMAIL){
    const email=emailAddress({email:env.REGISTRATION_NOTIFY_EMAIL});recipients.set(email,email);
  }
  const origin=checkMail(env).origin;
  const message=`בקשת הרשמה חדשה לבית המדרש\n\nכינוי: ${user.display_name}\nשם כניסה: ${user.handle}\n\n${user.application_note?'הערה למנהלים: '+user.application_note+'\n\n':''}לאישור הבקשה, היכנסו לניהול המשתמשים באתר:\n${origin}/#admin\n\nיש להמתין לאימות כתובת המייל של המשתמש לפני אישורו לכתיבה.`;
  return Promise.all([...recipients.values()].map(async email=>queuedMail(db,{id:'registration:'+user.id+':'+await sha(email.toLowerCase()),email,subject:'בקשת הרשמה חדשה — בית המדרש',text:message})));
}
async function notifyPendingRegistrations(db,env,admin) {
  if(admin.role!=='admin'||admin.status!=='approved'||admin.email_verified_at) return;
  const pending=await db.prepare("SELECT display_name,handle,email_verified_at FROM users WHERE role='member' AND status='pending' ORDER BY created_at DESC LIMIT 100").all();
  if(!pending.results.length) return;
  const details=pending.results.map(u=>`${u.display_name} (${u.handle}) — ${u.email_verified_at?'מייל מאומת':'ממתין לאימות מייל'}`).join('\n');
  const message=`כתובת המייל שלך אומתה. מעתה יישלחו אליך התראות על בקשות הרשמה חדשות.\n\nבקשות הרשמה שממתינות כבר לאישור (עד 100 בקשות):\n${details}\n\nלניהול הבקשות:\n${checkMail(env).origin}/#admin`;
  await queuedMail(db,{id:'pending-registrations:'+admin.id+':'+await sha(admin.email),email:admin.email,subject:'בקשות הרשמה ממתינות — בית המדרש',text:message}).run();
  await flushMail(db,env);
}
async function readBody(req) {
  if (!req.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) fail(415, 'נדרש תוכן JSON.');
  const reader = req.body?.getReader();
  if (!reader) fail(400, 'חסר תוכן.');
  const chunks = []; let size = 0;
  const writing=['/api/position','/api/study/edit','/api/study/resource','/api/study/summary','/api/community/save'].includes(new URL(req.url).pathname);
  const limit=writing?131072:65536;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); fail(413, 'הבקשה גדולה מדי.'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset=0;
  for (const part of chunks) { bytes.set(part, offset); offset += part.length; }
  try {
    const d = JSON.parse(new TextDecoder().decode(bytes));
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw Error();
    return d;
  } catch { fail(400, 'תוכן JSON אינו תקין.'); }
}
function positionView(p) {
  return { id:p.id, branchId:p.branch_id, userId:p.user_id, name:p.display_name, side:p.side, thesis:p.thesis, evidence:p.evidence, rebuttal:p.rebuttal, sources:JSON.parse(p.sources), status:p.status, hidden:!!p.hidden, updatedAt:p.updated_at };
}

async function api(req, env) {
  const url = new URL(req.url), path = url.pathname.slice(5), method = req.method, db = env.DB;
  if (!db) fail(503, 'מסד הנתונים אינו מוגדר.');

  if(path==='source-library'){
    if(method!=='GET')fail(405,'שיטת בקשה אינה נתמכת.');
    const q=(url.searchParams.get('q')||'').trim().normalize('NFC');
    if(q.length>100)fail(400,'חיפוש ארוך מדי.');
    await rate(db,'source-library:'+await sha(req.headers.get('CF-Connecting-IP')||'local'),30,60);
    return json(await libraryCatalog(db,q));
  }
  if(path==='source-preview'){
    if(method!=='GET')fail(405,'שיטת בקשה אינה נתמכת.');
    const ref=url.searchParams.get('ref')||'';
    if(!validSourceRef(ref))fail(400,'מראה מקום אינו תקין.');
    await rate(db,'source-preview:'+await sha(req.headers.get('CF-Connecting-IP')||'local'),30,60);
    const licensed=await otzariaPreview(db,ref,env.OTZARIA_BOOKS);
    if(licensed)return json(licensed);
    if(isLibraryRef(ref))return json({paragraphs:[],reason:'not-authorized'});
    try{
      const target='https://www.sefaria.org/api/v3/texts/'+encodeURIComponent(ref.replace(/ /g,'_'))+'?version=hebrew&return_format=text_only&fill_in_missing_segments=0';
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),6500);
      let upstream;
      try{
        const request=new Request(target,{redirect:'manual',signal:controller.signal,headers:{Accept:'application/json'}});
        upstream=env.SOURCE_TEST_SERVICE?await env.SOURCE_TEST_SERVICE.fetch(request):await fetch(request);
      }finally{clearTimeout(timeout);}
      // Never follow an upstream redirect, including redirects to untrusted hosts.
      if(upstream.status>=300&&upstream.status<400) return json({paragraphs:[],reason:'upstream-redirect'});
      if(!upstream.ok) return json({paragraphs:[],reason:'upstream-status'});
      const data=await upstream.json();
      const v=data.versions?.find(v=>/^(?:public domain|public-domain|cc0|cc0 1\.0)$/i.test(String(v.license||'').trim())&&v.language==='he');
      if(!v)return json({paragraphs:[],reason:'no-open-version'});
      const all=(Array.isArray(v.text)?v.text.flat(Infinity):[v.text]).filter(s=>typeof s==='string'&&s.trim());
      const paragraphs=[];let remaining=12000;
      for(const s of all){if(remaining<=0||paragraphs.length>=100)break;const t=s.slice(0,remaining);paragraphs.push(t);remaining-=t.length;}
      return json({provider:'sefaria',title:String(data.heRef||ref).slice(0,200),version:String(v.versionTitle||'').slice(0,200),license:String(v.license),paragraphs,truncated:paragraphs.length<all.length||remaining===0});
    }catch(e){console.warn('Source preview request failed:',e.name,e.message);return json({paragraphs:[],reason:'upstream-unavailable'});}
  }
  const writes = !['GET','HEAD'].includes(method);
  if (writes && (req.headers.get('Origin') !== url.origin || req.headers.get('Sec-Fetch-Site') === 'cross-site')) fail(403, 'מקור הבקשה אינו מורשה.');
  const routes = {
    ...studyRoutes,...privateRoutes,...attachmentRoutes,...feedbackRoutes,
    'source-correction':'POST', me:'GET', register:'POST', login:'POST','security/setup':'POST','security/enable':'POST','security/disable':'POST','security/recovery-codes':'POST','backup/status':'GET','backup/config':'PUT', recover:'POST', 'password/reset':'POST', 'email/verify':'POST', 'email/resend':'POST', logout:'POST', profile:'PUT', branch:'GET', position:'PUT', comment:'POST', history:'GET', proposal:'POST',
    admin:'GET', 'admin/mail':'GET', 'admin/mail-retry':'POST', 'admin/pending-count':'GET', 'admin/user':'POST', 'admin/role':'POST', 'admin/editorial':'PUT', 'admin/moderate':'POST', 'admin/proposal':'POST'
  };
  if (!Object.hasOwn(routes, path)) fail(404, 'הפעולה לא נמצאה.');
  if (routes[path] !== method) fail(405, 'שיטת בקשה אינה נתמכת.');
  const actualUser = await session(req, db);
  const readerView=actualUser?.role==='admin'&&req.headers.get('X-Study-Reader-View')==='1';
  if(readerView&&writes&&path!=='logout')fail(403,'תצוגת משתתף היא לקריאה בלבד. חזרו למצב ניהול לביצוע פעולה.');
  const user=readerView?{...actualUser,role:'member',is_owner:0}:actualUser;
  const d = writes && path!=='study/attachment-upload' ? await readBody(req) : {};
  if (['register','login','recover','password/reset','email/verify'].includes(path)) {
    const ip = req.headers.get('CF-Connecting-IP') || 'local';
    await rate(db, 'auth:'+await sha(ip), 30, 900);
    if (path === 'register') await rate(db, 'register:'+await sha(ip), 10, 3600);
    else if(path==='login') await rate(db, 'credential:'+await sha(ip+':'+handle(d)), 10, 900);
    else if(path==='recover') await rate(db,'reset-email:'+await sha(emailAddress(d)),5,3600);
  } else if (writes) {
    requireUser(user);
    await rate(db, 'write:'+user.id, 120, 60);
  }
  if(path==='source-correction'){
    requireUser(user,false,true);
    await rate(db,'source-correction-user:'+user.id,3,86400);
    await rate(db,'source-correction-global',50,86400);
    const ref=text(d,'ref',150,true), provider=choice(d.provider,['sefaria','otzaria']);
    if(!validSourceRef(ref))fail(400,'מראה מקום אינו תקין.');
    const original=text(d,'original',500,true), correction=text(d,'correction',1000,true);
    const version=text(d,'version',200), note=text(d,'note',500);
    if(original===correction)fail(400,'יש לציין תיקון שונה מן הנוסח הקיים.');
    const enabled=await activeOtzaria(db);
    if(provider==='otzaria'&&(!enabled||!await otzariaPreview(db,ref,env.OTZARIA_BOOKS)))fail(409,'המקור אינו זמין כעת.');
    checkMail(env);
    const recipients=['corrections@sefaria.org',...(enabled?['otzaria.1@gmail.com']:[])];
    const reportId=id();
    const body=['דיווח על טעות בספר — בית המדרש הערוך','מאגר: '+provider,'מראה מקום: '+ref,'מהדורה: '+version,'נוסח קיים (לפי המדווח): '+original,'תיקון מוצע: '+correction,'הערה: '+note,'מזהה דיווח: '+reportId].join('\n\n');
    await db.batch(recipients.map(email=>queuedMail(db,{id:'source-correction:'+reportId+':'+email,email,subject:'דיווח על טעות בספר — בית המדרש הערוך',text:body})));
    return json({ok:true,queued:true});
  }
  if (Object.hasOwn(attachmentRoutes,path)){if(path==='study/attachment-upload'){requireUser(user,false,true);await rate(db,'upload:'+user.id,10,3600);}return attachmentsApi(path,{db,user,d,url,req,h:{fail,json,text,requireUser,id}});}
  if (Object.hasOwn(studyRoutes,path)) return studyApi(path,{db,user,d,url,env,h:{fail,json,text,list,choice,requireUser,id}});
  if (Object.hasOwn(feedbackRoutes,path)) return feedbackApi(path,{db,user,d,url,h:{fail,json,text,requireUser,rate,now,id}});
  if (Object.hasOwn(privateRoutes,path)) return privateApi(path,{db,user,d,url,h:{fail,json,text,requireUser,rate,now}});
  if (path === 'me') return json({ me:publicUser(user), readerView:!!readerView, ownerReady:!!await db.prepare('SELECT id FROM users WHERE is_owner=1').first() });
  if (path === 'register') {
    const h = handle(d), name = text(d,'name',60,true).normalize('NFKC').trim().replace(/ +/g,' '), note = text(d,'applicationNote',600), email=emailAddress(d);
    checkMail(env);
    if(name.length>60||!name||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name))fail(400,'כינוי לא תקין.');
    if (d.accept !== true) fail(400, 'יש להסכים לכללי ההשתתפות.');
    const owner = await db.prepare('SELECT id FROM users WHERE is_owner=1').first();
    const p=password(d,'password',owner?8:12);
    if (!owner) {
      if (!env.ADMIN_SETUP_CODE || env.ADMIN_SETUP_CODE.length < 32) fail(503, 'קוד הקמת המנהל טרם הוגדר.');
      if (!equal(await sha(text(d,'adminCode',200,true,false)),await sha(env.ADMIN_SETUP_CODE))) fail(403, 'קוד הקמה שגוי.');
    }
    const uid=id();
    try {
      const insert=db.prepare('INSERT INTO users(id,handle,display_name,password_hash,recovery_hash,role,status,application_note,created_at,is_owner,email) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .bind(uid,h,name,await hashPassword(p),'',owner?'member':'admin',owner?'pending':'approved',note,now(),owner?0:1,email);
      const notices=owner?await registrationNotices(db,env,{id:uid,display_name:name,handle:h,application_note:note}):[];
      await db.batch([insert,...notices]);
    } catch (e) {
      if(/duplicate display name/i.test(e.message))fail(409,'הכינוי כבר בשימוש. בחרו כינוי אחר.');
      if (/UNIQUE constraint/i.test(e.message)) fail(409, 'שם הכניסה או כתובת המייל תפוסים, או שחשבון בעל האתר כבר הוקם.');
      throw e;
    }
    const created=await db.prepare('SELECT * FROM users WHERE id=?').bind(uid).first();
    const emailSent=await accountLink(db,env,created,'verify_email');
    if(owner) await flushMail(db,env);
    return newSession(db,uid,req,{emailSent});
  }
  if (path === 'login') {
    const u=await db.prepare('SELECT * FROM users WHERE handle=?').bind(handle(d)).first();
    const valid = await verifyPassword(text(d,'password',128,true,false),u?.password_hash);
    if (!u || !valid || u.status==='blocked') fail(401,'שם הכניסה או הסיסמה שגויים, או שהחשבון חסום.');
    if(u.totp_secret){
      if(!d.otp)return json({needsOtp:true});
      await rate(db,'factor:'+u.id,10,900);
      if(!await consumeFactor(db,u,d.otp,env))fail(401,'קוד האימות אינו תקין או כבר נוצל.');
    }
    return newSession(db,u.id,req,{},u);
  }
  if(path.startsWith('backup/')){
    requireUser(user,true,true);
    if(!user.is_owner||!user.email_verified_at)fail(403,'הגיבוי העצמאי מסור לבעל האתר בלבד.');
    if(path==='backup/status'){
      const config=await db.prepare('SELECT fingerprint,updated_at FROM study_backup_config WHERE singleton=1').first();
      const runs=await db.prepare('SELECT * FROM study_backup_runs ORDER BY completed_at DESC LIMIT 20').all();
      return json({config,runs:runs.results});
    }
    if(!await verifyPassword(text(d,'currentPassword',128,true,false),user.password_hash))fail(403,'הסיסמה הנוכחית שגויה.');
    if(user.totp_secret){await rate(db,'factor:'+user.id,10,900);if(!await consumeFactor(db,user,d.otp,env))fail(403,'נדרש קוד אימות תקין שטרם נוצל.');}
    if(d.confirm!==true)fail(400,'יש לאשר שמירת המפתח הפרטי.');
    const publicKey=text(d,'publicKey',2000,true);let der,key;
    try{if(!/^[A-Za-z0-9+/]+={0,2}$/.test(publicKey))throw Error();der=Uint8Array.from(atob(publicKey),c=>c.charCodeAt(0));key=await crypto.subtle.importKey('spki',der,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);if(key.algorithm.modulusLength<3072||key.algorithm.modulusLength>4096)throw Error()}catch{fail(400,'מפתח הגיבוי הציבורי אינו תקין.');}
    const fingerprint=hex(await crypto.subtle.digest('SHA-256',der));
    const old=await db.prepare('SELECT fingerprint FROM study_backup_config WHERE singleton=1').first();
    if((old?.fingerprint||null)!==d.expectedFingerprint)fail(409,'הגדרות הגיבוי השתנו. פתחו אותן מחדש.');
    const result=await db.prepare('INSERT INTO study_backup_config(singleton,public_key,fingerprint,updated_at,updated_by) VALUES(1,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET public_key=excluded.public_key,fingerprint=excluded.fingerprint,updated_at=excluded.updated_at,updated_by=excluded.updated_by WHERE study_backup_config.fingerprint=?').bind(publicKey,fingerprint,now(),user.id,old?.fingerprint||'').run();
    if(!result.meta.changes)fail(409,'הגדרות הגיבוי השתנו.');
    return json({ok:true,fingerprint});
  }
  if(path.startsWith('security/')){
    requireUser(user,false,true);
    if(!user.email_verified_at)fail(403,'יש לאמת תחילה את כתובת המייל.');
    if(user.role!=='admin'&&!user.totp_secret)fail(403,'אימות דו-שלבי זמין לחשבונות הגבאים.');
    await rate(db,'security:'+user.id,10,900);
    if(!await verifyPassword(text(d,'currentPassword',128,true,false),user.password_hash))fail(403,'הסיסמה הנוכחית שגויה.');
    if(path==='security/setup'){
      if(user.totp_secret)fail(409,'אימות דו-שלבי כבר מופעל.');
      const secret=factorSecret(),pending=await encryptFactor(secret,user.id,env);
      const result=await db.prepare('UPDATE users SET totp_pending=?,totp_pending_at=? WHERE id=? AND totp_secret IS NULL AND password_hash=?').bind(pending,Math.floor(Date.now()/1000),user.id,user.password_hash).run();
      if(!result.meta.changes)fail(409,'פרטי החשבון השתנו.');
      return json({secret,expiresIn:600});
    }
    if(path==='security/enable'){
      if(user.totp_secret||!user.totp_pending||user.totp_pending_at<Math.floor(Date.now()/1000)-600)fail(409,'יש להתחיל הגדרה חדשה.');
      const step=await otpStep(user.totp_pending,user.id,d.otp,env);
      if(step===null)fail(400,'קוד האימות אינו תקין.');
      const recovery=await recoverySet(user.id);
      const result=await db.batch([
       db.prepare('UPDATE users SET totp_secret=totp_pending,totp_pending=NULL,totp_pending_at=NULL,totp_last_step=?,totp_recovery_codes=? WHERE id=? AND totp_secret IS NULL AND totp_pending=? AND password_hash=? AND totp_pending_at>=?').bind(step,recovery.hashes,user.id,user.totp_pending,user.password_hash,Math.floor(Date.now()/1000)-600),
       db.prepare('DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND totp_secret=? AND totp_recovery_codes=?)').bind(user.id,user.id,user.totp_pending,recovery.hashes)
      ]);
      if(!result[0].meta.changes)fail(409,'פרטי ההגדרה השתנו. נסו שוב.');
      return newSession(db,user.id,req,{recoveryCodes:recovery.codes},{...user,totp_secret:user.totp_pending});
    }
    if(!user.totp_secret)fail(409,'אימות דו-שלבי אינו מופעל.');
    if(!await consumeFactor(db,user,d.otp,env))fail(403,'קוד האימות אינו תקין או כבר נוצל.');
    const recovery=path==='security/recovery-codes'?await recoverySet(user.id):null;
    const result=await db.batch([
      db.prepare(recovery?'UPDATE users SET totp_recovery_codes=? WHERE id=? AND totp_secret=? AND password_hash=?':'UPDATE users SET totp_recovery_codes=?,totp_secret=NULL,totp_pending=NULL,totp_pending_at=NULL,totp_last_step=-1 WHERE id=? AND totp_secret=? AND password_hash=?').bind(recovery?.hashes||'[]',user.id,user.totp_secret,user.password_hash),
      db.prepare('DELETE FROM sessions WHERE user_id=?').bind(user.id)
    ]);
    if(!result[0].meta.changes)fail(409,'פרטי החשבון השתנו.');
    return newSession(db,user.id,req,recovery?{recoveryCodes:recovery.codes}:{},{...user,totp_secret:recovery?user.totp_secret:null});
  }
  if (path === 'recover') {
    checkMail(env);
    const u=await db.prepare("SELECT * FROM users WHERE email=? AND status<>'blocked'").bind(emailAddress(d)).first();
    if(u) await accountLink(db,env,u,'reset_password');
    return json({ok:true,message:'אם הכתובת משויכת לחשבון פעיל, יישלח אליה קישור לאיפוס הסיסמה.'});
  }
  if(path==='email/verify' || path==='password/reset') {
    const token=text(d,'token',64,true),purpose=path==='email/verify'?'verify_email':'reset_password';
    if(!/^[a-f0-9]{64}$/.test(token)) fail(400,'הקישור אינו תקין או שפג תוקפו.');
    const digest=await sha(token),time=Math.floor(Date.now()/1000);
    const target=await db.prepare("SELECT u.* FROM account_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.purpose=? AND t.expires_at>? AND t.email=u.email AND u.status<>'blocked'").bind(digest,purpose,time).first();
    if(!target) fail(400,'הקישור אינו תקין, כבר נוצל או שפג תוקפו.');
    const tokenGuard="EXISTS(SELECT 1 FROM account_tokens WHERE token_hash=? AND purpose=? AND expires_at>? AND email=users.email)";
    let operations;
    if(purpose==='verify_email') {
      operations=[db.prepare(`UPDATE users SET email_verified_at=? WHERE id=? AND status<>'blocked' AND ${tokenGuard}`).bind(now(),target.id,digest,purpose,time)];
    } else {
      operations=[
        db.prepare(`UPDATE users SET password_hash=?,email_verified_at=COALESCE(email_verified_at,?) WHERE id=? AND status<>'blocked' AND ${tokenGuard}`).bind(await hashPassword(password(d,'password',target.role==='admin'?12:8)),now(),target.id,digest,purpose,time),
        db.prepare("DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM account_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.purpose=? AND t.expires_at>? AND t.email=u.email AND u.status<>'blocked')").bind(target.id,digest,purpose,time)
      ];
    }
    operations.push(db.prepare('DELETE FROM account_tokens WHERE token_hash=?').bind(digest));
    const results=await db.batch(operations);
    if(!results[0].meta.changes) fail(400,'הקישור כבר נוצל או שפג תוקפו.');
    // Registrations made before an admin verified their email must not disappear silently.
    await notifyPendingRegistrations(db,env,target);
    return json({ok:true});
  }
  if(path==='email/resend') {
    requireUser(user);
    if(!user.email) fail(400,'יש לעדכן כתובת מייל בחשבון.');
    if(user.email_verified_at) return json({ok:true,emailSent:true});
    await rate(db,'verify-email:'+user.id,3,3600);
    const emailSent=await accountLink(db,env,user,'verify_email');
    if(!emailSent) fail(503,'שליחת המייל נכשלה. נסו שוב מאוחר יותר.');
    return json({ok:true,emailSent:true});
  }
  if (path === 'logout') {
    const token=req.headers.get('Cookie')?.match(/(?:^|;\s*)bm_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (token) await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha(token)).run();
    return json({ok:true},200,{'Set-Cookie':cookie(req,'',0)});
  }
  if (path === 'profile') {
    requireUser(user);
    const email=emailAddress(d),changed=email!==user.email;
    if(d.name!==undefined&&text(d,'name',60,true)!==user.display_name)fail(400,'הכינוי שנבחר בהרשמה קבוע ואינו ניתן לשינוי.');
    if (!await verifyPassword(text(d,'currentPassword',128,true,false),user.password_hash)) fail(403,'הסיסמה הנוכחית שגויה.');
    if(user.totp_secret){await rate(db,'factor:'+user.id,10,900);if(!await consumeFactor(db,user,d.otp,env))fail(403,'נדרש קוד אימות תקין שטרם נוצל.');}
    if(changed) {
      checkMail(env);
      const existing=await db.prepare('SELECT id FROM users WHERE email=? AND id<>?').bind(email,user.id).first();
      if(existing) fail(409,'כתובת המייל כבר משויכת לחשבון.');
    }
    const updates=[db.prepare('UPDATE users SET email=?,email_verified_at=CASE WHEN email=? THEN email_verified_at ELSE NULL END WHERE id=?').bind(email,email,user.id)];
    if (d.password) {
      const hash=await hashPassword(password(d,'password',user.role==='admin'?12:8));
      updates.push(db.prepare('UPDATE users SET password_hash=? WHERE id=?').bind(hash,user.id),db.prepare('DELETE FROM sessions WHERE user_id=?').bind(user.id));
    }
    if(changed) updates.push(db.prepare('DELETE FROM account_tokens WHERE user_id=?').bind(user.id));
    try{await db.batch(updates);}catch(e){if(/UNIQUE constraint/i.test(e.message)) fail(409,'כתובת המייל כבר משויכת לחשבון.');throw e;}
    const updated=await db.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first();
    const emailSent=changed?await accountLink(db,env,updated,'verify_email'):undefined;
    if(d.password) return newSession(db,user.id,req,{emailSent});
    return json({me:publicUser(updated),emailSent});
  }
  if (path === 'branch') {
    const admin=user?.role==='admin'&&user.status==='approved'&&!!user.email_verified_at&&url.searchParams.get('public')!=='1', bid=await branchId(url.searchParams.get('id'),db,admin);
    const readCursor=(await db.prepare('SELECT COALESCE(MAX(id),0) AS cursor FROM study_events').first()).cursor;
    const page=Number(url.searchParams.get('offset')||0), focus=url.searchParams.get('authorId')||null, commentId=url.searchParams.get('commentId')||null;
    let commentOffset=Number(url.searchParams.get('commentOffset')||0);
    if(!Number.isSafeInteger(page)||page<0||page>1000000||!Number.isSafeInteger(commentOffset)||commentOffset<0||commentOffset>1000000||[focus,commentId].some(v=>v&&v.length>80))fail(400,'ערך לא תקין.');
    const authorSelect="WITH authors AS (SELECT p.user_id FROM positions p WHERE p.branch_id=? AND (?=1 OR p.hidden=0) UNION SELECT c.user_id FROM comments c LEFT JOIN positions p ON p.id=c.target_id WHERE c.branch_id=? AND (?=1 OR ("+commentVisible('c','p')+"))) SELECT a.user_id FROM authors a JOIN users u ON u.id=a.user_id WHERE (? IS NULL OR a.user_id=?) ORDER BY u.display_name,a.user_id LIMIT 31 OFFSET ?";
    const authorRows=await db.prepare(authorSelect).bind(bid,admin?1:0,bid,admin?1:0,focus,focus,page).all();
    const authors=authorRows.results.slice(0,30).map(x=>x.user_id);
    const filters=authors.length?' AND %s.user_id IN ('+authors.map(()=>'?').join(',')+')':' AND 1=0';
    const pfilter=filters.replace('%s','p'),cfilter=filters.replace('%s','c');
    const visible="(?=1 OR ("+commentVisible('c','p')+"))";
    if(commentId&&focus){
      const exact=await db.prepare('SELECT c.created_at,c.id FROM comments c LEFT JOIN positions p ON p.id=c.target_id WHERE c.branch_id=? AND c.id=? AND c.user_id=? AND '+visible).bind(bid,commentId,focus,admin?1:0).first();
      if(exact){
        const before=await db.prepare('SELECT COUNT(*) AS count FROM comments c LEFT JOIN positions p ON p.id=c.target_id WHERE c.branch_id=? AND c.user_id=? AND '+visible+' AND (c.created_at<? OR (c.created_at=? AND c.id<?))').bind(bid,focus,admin?1:0,exact.created_at,exact.created_at,exact.id).first();
        commentOffset=Math.floor(before.count/500)*500;
      }
    }
    const [positions,comments,e,mine]=await Promise.all([
      db.prepare('SELECT p.*,u.display_name FROM positions p JOIN users u ON u.id=p.user_id WHERE p.branch_id=? AND (?=1 OR p.hidden=0)'+pfilter+' ORDER BY p.created_at,p.id').bind(bid,admin?1:0,...authors).all(),
      db.prepare('SELECT c.*,u.display_name FROM comments c JOIN users u ON u.id=c.user_id LEFT JOIN positions p ON p.id=c.target_id WHERE c.branch_id=? AND '+visible+cfilter+' ORDER BY c.created_at,c.id LIMIT 501 OFFSET ?').bind(bid,admin?1:0,...authors,commentOffset).all(),
      db.prepare('SELECT * FROM editorials WHERE branch_id=?').bind(bid).first(),
      user?db.prepare('SELECT p.*,u.display_name FROM positions p JOIN users u ON u.id=p.user_id WHERE p.branch_id=? AND p.user_id=?').bind(bid,user.id).first():null
    ]);
    const ps=positions.results.map(positionView),cs=comments.results.slice(0,500).map(c=>({id:c.id,userId:c.user_id,name:c.display_name,targetId:c.target_id,replyTo:c.reply_to,quotation:c.quotation||'',text:c.text,hidden:!!c.hidden,createdAt:c.created_at,updatedAt:c.updated_at||c.created_at}));
    const byAuthor=new Map();
    for(const p of ps)byAuthor.set(p.userId,{userId:p.userId,name:p.name,position:p,replies:[]});
    for(const c of cs){if(!byAuthor.has(c.userId))byAuthor.set(c.userId,{userId:c.userId,name:c.name,position:null,replies:[]});byAuthor.get(c.userId).replies.push(c)}
    return json({positions:ps,comments:cs,messages:[...byAuthor.values()],mine:mine&&(!mine.hidden||admin)?positionView(mine):null,readCursor,moreAuthors:authorRows.results.length>30,moreComments:comments.results.length>500,offset:page,commentOffset,authorId:focus,editorial:e?{summary:e.summary,agreements:JSON.parse(e.agreements),questions:JSON.parse(e.questions),status:e.status,updatedAt:e.updated_at}:null});
  }
  if (path === 'position') {
    requireUser(user,false,true);
    const meta=await branchMeta(db,d.branchId,fail), bid=meta.id, side=choice(d.side,Object.keys(JSON.parse(meta.payload).sides||{pro:1,con:1,other:1})), thesis=text(d,'thesis',5000,true), evidence=text(d,'evidence',12000), rebuttal=text(d,'rebuttal',12000), sources=JSON.stringify(list(d,'sources')), status=choice(d.status,['open','partial','agreed','withdrawn']);
    const existing=await db.prepare('SELECT * FROM positions WHERE branch_id=? AND user_id=?').bind(bid,user.id).first();
    if (existing?.hidden) fail(403,'העמדה הוסתרה על ידי העורך.');
    if (existing) {
      if (typeof d.expectedUpdatedAt!=='string') fail(409,'יש לרענן את העמדה לפני עריכה.');
      const updated=new Date(Math.max(Date.now(),Date.parse(existing.updated_at)+1)).toISOString();
      const r=await db.prepare('UPDATE positions SET side=?,thesis=?,evidence=?,rebuttal=?,sources=?,status=?,updated_at=?,edited_by=? WHERE id=? AND user_id=? AND updated_at=? AND hidden=0').bind(side,thesis,evidence,rebuttal,sources,status,updated,user.id,existing.id,user.id,d.expectedUpdatedAt).run();
      if (!r.meta.changes) fail(409,'העמדה השתנתה בינתיים. רעננו לפני שמירה.');
    } else {
      if (d.expectedUpdatedAt != null) fail(409,'העמדה השתנתה. רעננו לפני שמירה.');
      try { const t=now();await db.prepare('INSERT INTO positions(id,branch_id,user_id,side,thesis,evidence,rebuttal,sources,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(id(),bid,user.id,side,thesis,evidence,rebuttal,sources,status,t,t).run(); }
      catch(e) { if (/UNIQUE constraint/i.test(e.message)) fail(409,'כבר קיימת עמדה. רעננו לפני עריכה.'); throw e; }
    }
    return json({ok:true});
  }
  if (path === 'history') {
    const pid=url.searchParams.get('id'), p=await db.prepare('SELECT * FROM positions WHERE id=?').bind(pid).first();
    const admin=user?.role==='admin'&&user.status==='approved'&&!!user.email_verified_at;
    if (!p || (p.hidden && !admin)) fail(404,'העמדה לא נמצאה.');
    await branchId(p.branch_id,db,admin);
    const r=await db.prepare("SELECT snapshot FROM position_history WHERE position_id=? AND (?=1 OR created_at>COALESCE((SELECT MAX(created_at) FROM study_events WHERE entity_type='position' AND entity_id=? AND action IN ('hide','restore','redact')),'')) ORDER BY id DESC LIMIT 100").bind(pid,admin&&url.searchParams.get('private')==='1'?1:0,pid).all();
    return json({history:r.results.map(x=>JSON.parse(x.snapshot))});
  }
  if (path === 'comment') {
    requireUser(user,false,true);
    const bid=await branchId(d.branchId,db), value=text(d,'text',6000,true), quotation=text(d,'quotation',4000);
    let target=d.targetId??null,reply=null,parent=null;
    if(d.replyTo!=null){
      if(typeof d.replyTo!=='string'||d.replyTo.length>80)fail(400,'מזהה תגובה אינו תקין.');
      reply=await db.prepare('SELECT c.* FROM comments c LEFT JOIN positions p ON p.id=c.target_id WHERE c.id=? AND c.branch_id=? AND '+commentVisible('c','p')).bind(d.replyTo,bid).first();
      if(!reply)fail(404,'התגובה לא נמצאה.');
      if(reply.ancestry.split('/').filter(Boolean).length>=8)fail(400,'הגעתם לעומק ההשבות המרבי.');
      target=reply.target_id;
    }
    if(target!==null){
      if(typeof target!=='string')fail(400,'מזהה עמדה אינו תקין.');
      parent=await db.prepare('SELECT * FROM positions WHERE id=? AND branch_id=? AND hidden=0').bind(target,bid).first();
      if(!parent)fail(404,'העמדה לתגובה לא נמצאה.');
    }
    if(quotation&&!(reply?[reply.text]:parent?[parent.thesis,parent.evidence,parent.rebuttal]:[]).some(x=>typeof x==='string'&&x.includes(quotation)))fail(400,'הציטוט אינו קטע מדויק של הדברים הנידונים.');
    const at=now();
    if(!target&&!reply){
      const existing=await db.prepare('SELECT * FROM comments WHERE branch_id=? AND user_id=? AND target_id IS NULL AND reply_to IS NULL ORDER BY created_at,id LIMIT 1').bind(bid,user.id).first();
      if(existing){
        if(existing.hidden)fail(403,'דבריך הוסתרו בידי המנהל.');
        fail(409,'כבר נכתבה הערה כללית בענף זה. יש לערוך את ההערה הקיימת או להשיב ישירות על דברי חבר.');
      }
    }
    try{await db.prepare('INSERT INTO comments(id,branch_id,user_id,target_id,text,created_at,updated_at,reply_to,quotation,ancestry) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id(),bid,user.id,target,value,at,at,reply?.id||null,quotation,reply?reply.ancestry+reply.id+'/':'/').run();}
    catch(e){if(/single general comment/i.test(e.message))fail(409,'יש לערוך את ההערה הכללית הקיימת.');throw e}
    return json({ok:true});
  }
  if (path === 'proposal') {
    requireUser(user,false,true);
    const tid=(await topicMeta(db,d.topicId,fail)).id, meta=d.branchId==null?null:await branchMeta(db,d.branchId,fail),bid=meta?.id||null;
    if (bid && meta.topic_id!==tid) fail(400,'הענף אינו שייך לסוגיה.');
    await db.prepare('INSERT INTO proposals(id,user_id,topic_id,branch_id,title,text,created_at) VALUES(?,?,?,?,?,?,?)').bind(id(),user.id,tid,bid,text(d,'title',150,true),text(d,'text',6000,true),now()).run();
    return json({ok:true});
  }
  requireUser(user,true,true);
  if (path === 'admin/mail') {
    const r=await db.prepare("SELECT id,recipient,subject,attempts,next_attempt_at FROM mail_outbox ORDER BY CASE WHEN attempts>=8 THEN 0 ELSE 1 END,next_attempt_at,id LIMIT 101").all();
    const counts=await db.prepare("SELECT COUNT(*) AS total,COALESCE(SUM(attempts>=8),0) AS failed FROM mail_outbox").first();
    return json({items:r.results.slice(0,100),more:r.results.length>100,...counts});
  }
  if (path === 'admin/mail-retry') {
    const id=text(d,'id',240,true);
    const r=await db.prepare("UPDATE mail_outbox SET attempts=0,next_attempt_at=? WHERE id=? AND attempts>=8").bind(Math.floor(Date.now()/1000),id).run();
    if(!r.meta.changes)fail(409,'ההודעה אינה בתור הכשלים. רעננו.');
    return json({ok:true});
  }
  if (path === 'admin/pending-count') {
    const r=await db.prepare("SELECT COUNT(*) AS pending,COALESCE(SUM(email_verified_at IS NOT NULL),0) AS ready FROM users WHERE status='pending' AND role='member'").first();
    return json(r);
  }
  if (path === 'admin') {
    const filter=url.searchParams.get('status')||'all';
    if(!['all','pending','approved','blocked'].includes(filter))fail(400,'סינון לא תקין.');
    const offset=Number(url.searchParams.get('offset')||0);
    if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)fail(400,'מספר עמוד לא תקין.');
    const size=url.searchParams.has('status')?100:500;
    const [users,totals,proposals,audit,mailQueue,ready]=await db.batch([
      db.prepare("SELECT id,handle,display_name,email,email_verified_at,role,status,is_owner,application_note,created_at,reviewed_at FROM users WHERE (?='all' OR status=?) ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,CASE WHEN status='pending' AND email_verified_at IS NOT NULL THEN 0 ELSE 1 END,created_at DESC,id LIMIT ? OFFSET ?").bind(filter,filter,size+1,offset),
      db.prepare('SELECT status,COUNT(*) AS count FROM users GROUP BY status'),
      db.prepare('SELECT p.*,u.display_name FROM proposals p JOIN users u ON u.id=p.user_id ORDER BY created_at DESC LIMIT 500'),
      db.prepare("SELECT a.*,u.display_name FROM audit a JOIN users u ON u.id=a.user_id WHERE a.action IN ('user_status','user_role') ORDER BY a.id DESC LIMIT 30"),
      db.prepare('SELECT COUNT(*) count,COALESCE(SUM(attempts>=8),0) AS failed FROM mail_outbox'),
      db.prepare("SELECT COUNT(*) AS count FROM users WHERE status='pending' AND role='member' AND email_verified_at IS NOT NULL")
    ]);
    return json({users:users.results.slice(0,size),totals:totals.results,proposals:proposals.results,audit:audit.results,pendingMail:mailQueue.results[0].count,failedMail:mailQueue.results[0].failed,ready:ready.results[0].count,offset,more:users.results.length>size});
  }
  if (path === 'admin/role') {
    if (!user.is_owner) fail(403,'רק בעל האתר רשאי למנות מנהלים ולהסיר הרשאת ניהול.');
    const uid=text(d,'id',64,true), role=choice(d.role,['admin','member']);
    if (!await verifyPassword(text(d,'currentPassword',128,true,false),user.password_hash)) fail(403,'הסיסמה הנוכחית שגויה.');
    const target=await db.prepare('SELECT id,role,status,is_owner,email_verified_at FROM users WHERE id=?').bind(uid).first();
    if (!target) fail(404,'המשתמש לא נמצא.');
    if (target.is_owner || target.id===user.id) fail(403,'לא ניתן לשנות את הרשאות בעל האתר.');
    if (target.status!=='approved') fail(403,'יש לאשר את המשתמש לכתיבה לפני מינויו למנהל.');
    if (role==='admin' && !target.email_verified_at) fail(403,'יש לאמת את כתובת המייל לפני מינוי למנהל.');
    if (target.role===role) return json({ok:true});
    const stamp=now();
    const result=await db.batch([
      db.prepare("INSERT INTO audit(actor_id,user_id,action,old_status,new_status,created_at) SELECT ?,id,'user_role',role,?,? FROM users WHERE id=? AND status='approved' AND is_owner=0 AND (?='member' OR email_verified_at IS NOT NULL)").bind(user.id,role,stamp,uid,role),
      db.prepare("UPDATE users SET role=?,reviewed_at=? WHERE id=? AND status='approved' AND is_owner=0 AND (?='member' OR email_verified_at IS NOT NULL)").bind(role,stamp,uid,role),
      db.prepare('DELETE FROM sessions WHERE user_id=?').bind(uid)
    ]);
    if (!result[1].meta.changes) fail(409,'מצב החשבון השתנה בינתיים. רעננו ונסו שוב.');
    return json({ok:true});
  }
  if (path === 'admin/user') {
    const uid=text(d,'id',64,true), state=choice(d.status,['pending','approved','blocked']);
    const u=await db.prepare('SELECT * FROM users WHERE id=?').bind(uid).first();
    if (!u) fail(404,'המשתמש לא נמצא.');
    if (u.role==='admin') fail(403,'לא ניתן לשנות את הרשאות בעל האתר.');
    if(state==='approved' && !u.email_verified_at) fail(403,'יש להמתין לאימות כתובת המייל לפני אישור המשתמש.');
    const actions=[
      db.prepare("INSERT INTO audit(actor_id,user_id,action,old_status,new_status,created_at) SELECT ?,id,'user_status',status,?,? FROM users WHERE id=? AND role='member' AND (?<>'approved' OR email_verified_at IS NOT NULL)").bind(user.id,state,now(),uid,state),
      db.prepare("UPDATE users SET status=?,reviewed_at=? WHERE id=? AND role='member' AND (?<>'approved' OR email_verified_at IS NOT NULL)").bind(state,now(),uid,state),
      db.prepare("DELETE FROM sessions WHERE user_id=? AND ?='blocked' AND EXISTS(SELECT 1 FROM users WHERE id=? AND status='blocked')").bind(uid,state,uid)
    ];
    if(state==='approved' && u.status!=='approved') {
      checkMail(env);
      actions.push(db.prepare("INSERT INTO mail_outbox(id,recipient,subject,body,next_attempt_at) SELECT ?,email,?,?,? FROM users WHERE id=? AND email=? AND email_verified_at IS NOT NULL AND status='approved'").bind('approval:'+uid+':'+id(),'החשבון אושר — בית המדרש',`שלום ${u.display_name},\n\nחשבונכם אושר לכתיבה בבית המדרש. כעת אפשר לפרסם עמדות ותגובות.\n\nלכניסה לאתר:\n${checkMail(env).origin}/`,Math.floor(Date.now()/1000),uid,u.email));
    }
    const result=await db.batch(actions);
    if(!result[1].meta.changes) fail(409,'מצב החשבון השתנה. רעננו ונסו שוב.');
    await flushMail(db,env);
    return json({ok:true});
  }
  if (path === 'admin/editorial') {
    await db.prepare('INSERT INTO editorials(branch_id,summary,agreements,questions,status,updated_at,edited_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(branch_id) DO UPDATE SET summary=excluded.summary,agreements=excluded.agreements,questions=excluded.questions,status=excluded.status,updated_at=excluded.updated_at,edited_by=excluded.edited_by')
      .bind(await branchId(d.branchId,db,true),text(d,'summary',8000,true),JSON.stringify(list(d,'agreements',8000)),JSON.stringify(list(d,'questions',8000)),choice(d.status,['open','disputed','agreed']),now(),user.id).run();
    return json({ok:true});
  }
  if (path === 'admin/moderate') {
    const table=choice(d.type,['position','comment'])==='position'?'positions':'comments';
    if (typeof d.hidden!=='boolean') fail(400,'מצב הסתרה אינו תקין.');
    const r=await db.prepare(`UPDATE ${table} SET hidden=?,edited_by=?,updated_at=? WHERE id=?`).bind(d.hidden?1:0,user.id,now(),text(d,'id',64,true)).run();
    if (!r.meta.changes) fail(404,'הפריט לא נמצא.');
    return json({ok:true});
  }
  if (path === 'admin/proposal') {
    const r=await db.prepare('UPDATE proposals SET status=? WHERE id=?').bind(choice(d.status,['reviewed','closed']),text(d,'id',64,true)).run();
    if (!r.meta.changes) fail(404,'ההצעה לא נמצאה.');
    return json({ok:true});
  }
  fail(404,'הפעולה לא נמצאה.');
}

export default {
  async fetch(req, env) {
    const incoming=new URL(req.url);
    // Keep old links working while the Pages service binding retains its own URL.
    if(incoming.hostname.endsWith('.workers.dev') && env.APP_ORIGIN) {
      const canonical=new URL(env.APP_ORIGIN);
      if(canonical.origin!==incoming.origin) return Response.redirect(canonical.origin+incoming.pathname+incoming.search,308);
    }
    const isApi=new URL(req.url).pathname.startsWith('/api/');
    let response;
    try { response=isApi?await api(req,env):await env.ASSETS.fetch(req); }
    catch(e) {
      if(/study branch locked/i.test(e.message))e=new ApiError(409,'הענף נעול לכתיבה. אפשר לעיין בדברים ולפנות לגבאי.');
      if (!(e instanceof ApiError)) console.error('Request failed:',e.message);
      response=json({error:e instanceof ApiError?e.message:e.status===503?'שליחת מייל אינה זמינה כעת. נסו שוב מאוחר יותר.':'אירעה שגיאת שרת. נסו שוב מאוחר יותר.'},e.status||500);
    }
    response=new Response(response.body,response);
    response.headers.set('X-Content-Type-Options','nosniff');
    response.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
    response.headers.set('X-Frame-Options','DENY');
    response.headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    response.headers.set('Content-Security-Policy',incoming.pathname==='/api/study/attachment'?"sandbox; default-src 'none'; frame-ancestors 'none'":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if (new URL(req.url).protocol==='https:') response.headers.set('Strict-Transport-Security','max-age=31536000');
    if (isApi) response.headers.set('Cache-Control','no-store');
    return response;
  },
  async scheduled(event, env) {
    const t=Math.floor(Date.now()/1000);
    await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE expires_at<=?').bind(t),env.DB.prepare('DELETE FROM rate_limits WHERE expires_at<=?').bind(t),env.DB.prepare('DELETE FROM account_tokens WHERE expires_at<=?').bind(t)]);
    await queueStudyMail(env.DB,env);
    await flushMail(env.DB,env);
  }
};
