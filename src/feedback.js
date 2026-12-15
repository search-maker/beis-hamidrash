export const feedbackRoutes={'feedback/topics':'GET','feedback/topic':'GET','feedback/create':'POST','feedback/reply':'POST','feedback/moderate':'POST','feedback/vote':'POST'};
import notices from './feedback-notices.json';
import { feedbackTimeline } from './feedback-timeline.js';
const categories=['ideas','bugs','help','other'],statuses=['open','planned','resolved','closed'];
const all=(db,s,...a)=>db.prepare(s).bind(...a).all().then(r=>r.results);
const first=(db,s,...a)=>db.prepare(s).bind(...a).first();
const topicFields='t.id,t.title,t.body,t.category,t.status,t.hidden,t.created_at AS createdAt,t.updated_at AS updatedAt,u.display_name AS name';
export async function feedbackApi(path,{db,user,d,url,h}){
 const {fail,json,text,requireUser,rate,now,id}=h;
 const admin=user?.role==='admin'&&user.status==='approved'&&(!!user.email_verified_at||!!(user.is_owner&&!user.email));
 const q=k=>url.searchParams.get(k)||'';
 const page=()=>{const v=q('page')||'1',n=Number(v);if(!/^\d+$/.test(v)||!Number.isSafeInteger(n)||n<1||n>10000)fail(400,'מספר עמוד אינו תקין.');return n};
 const votes=async key=>{const r=await first(db,'SELECT COALESCE(SUM(CASE WHEN value=1 THEN 1 ELSE 0 END),0) AS up,COALESCE(SUM(CASE WHEN value=-1 THEN 1 ELSE 0 END),0) AS down,COALESCE(MAX(CASE WHEN user_id=? THEN value END),0) AS mine FROM feedback_votes WHERE topic_id=? AND user_id<>(SELECT user_id FROM feedback_topics WHERE id=feedback_votes.topic_id)',user?.id||'',key);return r};
 const notes=key=>Array.isArray(notices[key])?notices[key]:[];
 const topic=async key=>{if(typeof key!=='string'||key.length>80||!key)fail(400,'מזהה נושא אינו תקין.');const t=await first(db,'SELECT '+topicFields+', CASE WHEN t.user_id=? THEN 1 ELSE 0 END AS own FROM feedback_topics t JOIN users u ON u.id=t.user_id WHERE t.id=? AND (t.hidden=0 OR ?=1)',user?.id||'',key,+admin);if(!t)fail(404,'הנושא אינו זמין.');return t};
 if(path==='feedback/topics'){
  const category=q('category'),status=q('status'),search=q('q').trim(),p=page(),sort=q('sort')||'latest';
  const orders={latest:'lastAt DESC,t.id DESC',oldest:'lastAt ASC,t.id ASC',newest:'t.created_at DESC,t.id DESC',replies:'replies DESC,lastAt DESC,t.id DESC',support:'up DESC,down ASC,lastAt DESC,t.id DESC'};
  if(!Object.hasOwn(orders,sort))fail(400,'מיון אינו תקין.');
  const noticeDates=Object.fromEntries(Object.entries(notices).map(([key,items])=>[key,Array.isArray(items)?items.map(n=>n.date||'').sort().at(-1)||'':'']));
  if((category&&!categories.includes(category))||(status&&!statuses.includes(status))||search.length>100)fail(400,'סינון אינו תקין.');
  const rows=await all(db,`SELECT t.id,t.title,t.category,t.status,t.hidden,t.created_at AS createdAt,t.updated_at AS updatedAt,MAX(t.created_at,COALESCE((SELECT MAX(r.created_at) FROM feedback_replies r WHERE r.topic_id=t.id AND r.hidden=0),''),COALESCE(nd.value,'')) AS lastAt,u.display_name AS name,(SELECT COUNT(*) FROM feedback_replies r WHERE r.topic_id=t.id AND r.hidden=0) AS replies,(SELECT COUNT(*) FROM feedback_votes v WHERE v.topic_id=t.id AND v.user_id<>t.user_id AND v.value=1) AS up,(SELECT COUNT(*) FROM feedback_votes v WHERE v.topic_id=t.id AND v.user_id<>t.user_id AND v.value=-1) AS down FROM feedback_topics t JOIN users u ON u.id=t.user_id LEFT JOIN json_each(?) nd ON nd.key=t.id WHERE (t.hidden=0 OR ?=1) AND (?='' OR t.category=?) AND (?='' OR t.status=?) AND (?='' OR instr(t.title,?)>0 OR instr(t.body,?)>0 OR EXISTS(SELECT 1 FROM feedback_replies r WHERE r.topic_id=t.id AND r.hidden=0 AND instr(r.body,?)>0)) ORDER BY ${orders[sort]} LIMIT 31 OFFSET ?`,JSON.stringify(noticeDates),+admin,category,category,status,status,search,search,search,search,(p-1)*30);
  return json({topics:rows.slice(0,30).map(t=>({...t,noticeCount:notes(t.id).length})),more:rows.length>30});
 }
 if(path==='feedback/topic'){
  const t=await topic(q('id')),p=page();
  if(q('timeline')==='1')return json({topic:t,votes:await votes(t.id),...await feedbackTimeline(db,t.id,admin,notes(t.id),p)});
  const rows=await all(db,'SELECT r.id,r.body,r.hidden,r.created_at AS createdAt,u.display_name AS name FROM feedback_replies r JOIN users u ON u.id=r.user_id WHERE r.topic_id=? AND (r.hidden=0 OR ?=1) ORDER BY r.created_at,r.id LIMIT 51 OFFSET ?',t.id,+admin,(p-1)*50);
  return json({topic:t,votes:await votes(t.id),notices:notes(t.id),replies:rows.slice(0,50),more:rows.length>50});
 }
 requireUser(user,path==='feedback/moderate',true);
 if(path==='feedback/vote'){
  const t=await topic(d.id);
  if(t.hidden||t.status==='closed')fail(409,'הנושא סגור להצבעה.');
  if(t.own)fail(403,'אין להצביע על הצעה שהעליתם בעצמכם.');
  if(![-1,0,1].includes(d.value))fail(400,'הצבעה לא תקינה.');
  await rate(db,'feedback-vote:'+user.id,60,3600);
  if(d.value===0)await db.prepare('DELETE FROM feedback_votes WHERE topic_id=? AND user_id=?').bind(t.id,user.id).run();
  else await db.prepare("INSERT INTO feedback_votes(topic_id,user_id,value) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM feedback_topics WHERE id=? AND hidden=0 AND status<>'closed') ON CONFLICT(topic_id,user_id) DO UPDATE SET value=excluded.value").bind(t.id,user.id,d.value,t.id).run();
  return json({votes:await votes(t.id)});
 }
 if(path==='feedback/create'){
  const title=text(d,'title',160,true),body=text(d,'body',10000,true),category=text(d,'category',20,true);
  if(!categories.includes(category))fail(400,'בחרו מדור.');
  await rate(db,'feedback-topic:'+user.id,8,3600);
  const key=id(),at=now();
  await db.prepare('INSERT INTO feedback_topics(id,user_id,title,body,category,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(key,user.id,title,body,category,at,at).run();
  return json({id:key},201);
 }
 if(path==='feedback/reply'){
  const t=await topic(d.id),body=text(d,'body',10000,true);
  if(t.hidden||t.status==='closed')fail(409,'הנושא סגור לתגובות.');
  await rate(db,'feedback-reply:'+user.id,40,3600);
  const key=id(),at=now();
  const [r]=await db.batch([
   db.prepare("INSERT INTO feedback_replies(id,topic_id,user_id,body,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM feedback_topics WHERE id=? AND hidden=0 AND status<>'closed')").bind(key,t.id,user.id,body,at,t.id),
   db.prepare('UPDATE feedback_topics SET updated_at=MAX(updated_at,?) WHERE id=? AND EXISTS(SELECT 1 FROM feedback_replies WHERE id=?)').bind(at,t.id,key)
  ]);
  if(!r.meta.changes)fail(409,'הנושא סגור לתגובות.');
  return json({id:key},201);
 }
 if(path==='feedback/moderate'){
  const t=await topic(d.id);
  if(d.action==='status'){
   if(!statuses.includes(d.status))fail(400,'מצב אינו תקין.');
   await db.prepare('UPDATE feedback_topics SET status=? WHERE id=?').bind(d.status,t.id).run();
  }else if(d.action==='hide-topic'||d.action==='hide-reply'){
   if(typeof d.hidden!=='boolean')fail(400,'ערך אינו תקין.');
   if(d.action==='hide-topic')await db.prepare('UPDATE feedback_topics SET hidden=? WHERE id=?').bind(+d.hidden,t.id).run();
   else {const reply=text(d,'replyId',80,true);const r=await db.prepare('UPDATE feedback_replies SET hidden=? WHERE id=? AND topic_id=?').bind(+d.hidden,reply,t.id).run();if(!r.meta.changes)fail(404,'התגובה אינה זמינה.');}
  }else fail(400,'פעולה אינה תקינה.');
  return json({ok:true});
 }
 fail(404,'הפעולה לא נמצאה.');
}
