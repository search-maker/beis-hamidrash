// Private correspondence: no public or administrative read endpoint.
export const privateRoutes={
 'private/inbox':'GET','private/contacts':'GET','private/thread':'GET',
 'private/send':'POST','private/read':'POST','private/block':'PUT','private/unread':'GET'
};
const all=(db,s,...a)=>db.prepare(s).bind(...a).all().then(r=>r.results);
const first=(db,s,...a)=>db.prepare(s).bind(...a).first();
const eligible="status='approved' AND email_verified_at IS NOT NULL";
const pair=(a,b)=>a<b?[a,b]:[b,a];
const view=(m,uid)=>({id:m.id,body:m.body,mine:m.sender_id===uid,createdAt:m.created_at,readAt:m.read_at||null});
export async function privateApi(path,{db,user,d,url,h}){
 const {fail,json,text,requireUser,rate,now}=h;
 requireUser(user,false,true);
 const uid=user.id;
 const q=k=>url.searchParams.get(k);
 const number=(value,def,min=0)=>{if(value===null||value===undefined||value==='')return def;const n=Number(value);if(!Number.isSafeInteger(n)||n<min)fail(400,'ערך לא תקין.');return n};
 const peer=async (v,active=false)=>{
  if(typeof v!=='string'||!v||v.length>80||v===uid)fail(400,'בחרו משתתף אחר.');
  const u=await first(db,'SELECT id,display_name AS name,status,email_verified_at FROM users WHERE id=? '+(active?'AND '+eligible:''),v);
  if(!u)fail(404,'המשתתף אינו זמין.');
  return u;
 };
 const unread=async()=> (await first(db,'SELECT COUNT(*) AS count FROM private_messages WHERE recipient_id=? AND read_at IS NULL',uid)).count;
 const blocked=async v=>!!await first(db,'SELECT 1 FROM private_blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?)',uid,v,v,uid);
 if(path==='private/unread')return json({unread:await unread()});
 if(path==='private/contacts'){
  const search=(q('q')||'').trim();if(search.length>80)fail(400,'חיפוש ארוך מדי.');
  const rows=await all(db,"SELECT u.id,u.display_name AS name FROM users u WHERE u.id<>? AND u.status='approved' AND u.email_verified_at IS NOT NULL AND instr(lower(u.display_name),lower(?))>0 AND NOT EXISTS(SELECT 1 FROM private_blocks b WHERE (b.user_id=? AND b.blocked_id=u.id) OR (b.user_id=u.id AND b.blocked_id=?)) ORDER BY u.display_name,u.id LIMIT 101",uid,search,uid,uid);
  return json({contacts:rows.slice(0,100),more:rows.length>100});
 }
 if(path==='private/inbox'){
  const before=number(q('before'),Number.MAX_SAFE_INTEGER,1);
  // Group by partner first; page by the most recent message in that conversation.
  const rows=await all(db,"WITH threads AS (SELECT CASE WHEN sender_id=? THEN recipient_id ELSE sender_id END AS peer,MAX(id) AS latest,SUM(CASE WHEN recipient_id=? AND read_at IS NULL THEN 1 ELSE 0 END) AS unread FROM private_messages WHERE sender_id=? OR recipient_id=? GROUP BY peer) SELECT t.peer AS userId,u.display_name AS name,t.latest,t.unread,m.body,m.created_at AS createdAt,m.sender_id FROM threads t JOIN users u ON u.id=t.peer JOIN private_messages m ON m.id=t.latest WHERE t.latest<? ORDER BY t.latest DESC LIMIT 51",uid,uid,uid,uid,before);
  return json({conversations:rows.slice(0,50).map(r=>({userId:r.userId,name:r.name,latest:r.latest,unread:r.unread,excerpt:r.body.slice(0,180),createdAt:r.createdAt,mine:r.sender_id===uid})),unread:await unread(),more:rows.length>50});
 }
 if(path==='private/thread'){
  const u=await peer(q('userId')),before=number(q('before'),Number.MAX_SAFE_INTEGER,1),[lo,hi]=pair(uid,u.id);
  // A thread is always calculated from the authenticated user, never a caller-provided pair.
  const rows=await all(db,'SELECT id,sender_id,body,created_at,read_at FROM private_messages WHERE pair_lo=? AND pair_hi=? AND id<? ORDER BY id DESC LIMIT 101',lo,hi,before);
  const ownBlock=!!await first(db,'SELECT 1 FROM private_blocks WHERE user_id=? AND blocked_id=?',uid,u.id);
  return json({peer:{id:u.id,name:u.name},messages:rows.slice(0,100).reverse().map(x=>view(x,uid)),more:rows.length>100,blockedByMe:ownBlock,canSend:u.status==='approved'&&!!u.email_verified_at&&!await blocked(u.id)});
 }
 if(path==='private/send'){
  const u=await peer(d.userId,true),body=text(d,'body',6000,true);
  await rate(db,'private-send:'+uid,30,3600);
  const [lo,hi]=pair(uid,u.id),at=now();
  // Recheck approval and blocks in the INSERT itself, avoiding a block/send race.
  const r=await db.prepare("INSERT INTO private_messages(pair_lo,pair_hi,sender_id,recipient_id,body,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND "+eligible+") AND EXISTS(SELECT 1 FROM users WHERE id=? AND "+eligible+") AND NOT EXISTS(SELECT 1 FROM private_blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?))").bind(lo,hi,uid,u.id,body,at,uid,u.id,uid,u.id,u.id,uid).run();
  if(!r.meta.changes)fail(403,'לא ניתן לשלוח הודעה למשתתף זה.');
  return json({ok:true});
 }
 if(path==='private/read'){
  const u=await peer(d.userId),through=number(d.through,null,1);if(through===null)fail(400,'חסר מזהה הודעה.');
  await db.prepare('UPDATE private_messages SET read_at=? WHERE sender_id=? AND recipient_id=? AND id<=? AND read_at IS NULL').bind(now(),u.id,uid,through).run();
  return json({ok:true,unread:await unread()});
 }
 if(path==='private/block'){
  const u=await peer(d.userId);if(typeof d.blocked!=='boolean')fail(400,'ערך לא תקין.');
  if(d.blocked)await db.prepare('INSERT OR IGNORE INTO private_blocks(user_id,blocked_id,created_at) VALUES(?,?,?)').bind(uid,u.id,now()).run();
  else await db.prepare('DELETE FROM private_blocks WHERE user_id=? AND blocked_id=?').bind(uid,u.id).run();
  return json({ok:true});
 }
 fail(404,'הפעולה לא נמצאה.');
}
