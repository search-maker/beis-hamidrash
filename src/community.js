import { guardedContent, redactionEvent } from './content-removal.js';
// Shared study authorship, individual proof discussions and private reader tools.
export const communityRoutes={
 'community/proof':'GET','community/reply':'POST','community/edit-reply':'PUT',
 'community/vote':'PUT','community/people':'GET','community/reorder':'PUT',
 'community/personal':'GET','community/draft':'GET','community/save':'PUT','community/search':'GET','community/latest':'GET','community/seen':'PUT','community/verdicts':'GET','community/author':'GET'
};
const all=(db,s,...a)=>db.prepare(s).bind(...a).all().then(r=>r.results);
const first=(db,s,...a)=>db.prepare(s).bind(...a).first();
const stamp=old=>new Date(Math.max(Date.now(),Date.parse(old||'1970-01-01')+1)).toISOString();
const active=n=>n+".archived=0 AND NOT EXISTS(SELECT 1 FROM study_nodes a WHERE a.id IN ("+n+".parent_id,"+n+".topic_id) AND a.archived=1)";
export const commentVisible=(c,p)=>c+".hidden=0 AND ("+c+".target_id IS NULL OR "+p+".hidden=0) AND NOT EXISTS(SELECT 1 FROM comments anc WHERE anc.branch_id="+c+".branch_id AND anc.hidden=1 AND instr("+c+".ancestry,'/'||anc.id||'/')>0)";
export const proofVisible=(p,r,n)=>p+".hidden=0 AND "+r+".archived=0 AND "+active(n)+" AND EXISTS(SELECT 1 FROM json_each("+r+".payload,'$.branches') j WHERE j.value="+p+".branch_id) AND NOT EXISTS(SELECT 1 FROM study_proof_posts a WHERE a.resource_id="+p+".resource_id AND a.hidden=1 AND instr("+p+".ancestry,'/'||a.id||'/')>0)";
export const proofView=p=>({id:p.id,resourceId:p.resource_id,branchId:p.branch_id,userId:p.user_id,name:p.display_name,resourceTitle:p.resource_payload?JSON.parse(p.resource_payload).title:null,parentId:p.parent_id,kind:p.kind,body:p.body,quotation:p.quotation,targetUserId:p.target_user_id,hidden:!!p.hidden,createdAt:p.created_at,updatedAt:p.updated_at,depth:p.depth});
const bounded=(x,max)=>typeof x==='string'&&x.length<=max;
export async function communityApi(path,{db,user,d,url,h,admin,readNode,topicMeta,publicEvent,eventSelect,eventView}){
 const {fail,json,text,choice,requireUser,id}=h;
 const q=k=>url.searchParams.get(k);
 const resource=async(rid,full=false)=>{
  if(!bounded(rid,160))fail(404,'הראיה לא נמצאה.');
  const r=await first(db,"SELECT r.* FROM study_resources r JOIN study_nodes n ON n.id=r.topic_id WHERE r.id=? AND r.kind='evidence' "+(full?'':'AND r.archived=0 AND '+active('n')),rid);
  if(!r)fail(404,'הראיה לא נמצאה.');
  return r;
 };
 const getReply=async(rid,full=false)=>{
  const p=await first(db,"SELECT pp.*,u.display_name FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes pn ON pn.id=pp.branch_id JOIN users u ON u.id=pp.user_id WHERE pp.id=? "+(full?'':' AND '+proofVisible('pp','pr','pn')),rid);
  if(!p)fail(404,'התגובה אינה גלויה.');
  return p;
 };
 if(path==='community/proof'){
  const showHidden=admin&&q('public')!=='1';
  const r=await resource(q('id'),showHidden);
  let offset=Number(q('offset')||0);if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)fail(400,'ערך לא תקין.');
  const focus=q('focus');
  if(focus){
   const p=await getReply(focus,showHidden);if(p.resource_id!==r.id)fail(404,'התגובה אינה שייכת לראיה.');
   const preceding=await first(db,"SELECT COUNT(*) AS count FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes pn ON pn.id=pp.branch_id WHERE pp.resource_id=? "+(showHidden?'':'AND '+proofVisible('pp','pr','pn'))+" AND (pp.created_at<? OR (pp.created_at=? AND pp.id<?))",r.id,p.created_at,p.created_at,p.id);
   offset=Math.floor(preceding.count/100)*100;
  }
  const rows=await all(db,'SELECT pp.*,u.display_name FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes pn ON pn.id=pp.branch_id JOIN users u ON u.id=pp.user_id WHERE pp.resource_id=? '+(showHidden?'':'AND '+proofVisible('pp','pr','pn'))+' ORDER BY pp.created_at,pp.id LIMIT 101 OFFSET ?',r.id,offset);
  const votes=await all(db,'SELECT v.verdict,u.display_name,u.id AS user_id FROM study_votes v JOIN users u ON u.id=v.user_id WHERE v.resource_id=? AND v.resource_updated_at=? ORDER BY u.display_name,u.id LIMIT 501',r.id,r.updated_at);
  return json({offset,replies:rows.slice(0,100).map(proofView),more:rows.length>100,votes:votes.slice(0,500).map(v=>({verdict:v.verdict,name:v.display_name,userId:v.user_id})),votesLimited:votes.length>500});
 }
 if(path==='community/author'){
  const uid=q('id');
  if(!bounded(uid,80)||!uid)fail(404,'המשתתף לא נמצא.');
  const u=await first(db,'SELECT id,display_name AS name,status,email_verified_at FROM users WHERE id=?',uid);
  if(!u)fail(404,'המשתתף לא נמצא.');
  const topics=await all(db,"SELECT t.id,json_extract(t.payload,'$.title') AS title FROM study_nodes t WHERE t.kind='topic' AND t.archived=0 AND (EXISTS(SELECT 1 FROM positions p JOIN study_nodes n ON n.id=p.branch_id WHERE n.topic_id=t.id AND p.user_id=? AND p.hidden=0 AND "+active('n')+") OR EXISTS(SELECT 1 FROM comments c JOIN study_nodes n ON n.id=c.branch_id LEFT JOIN positions p ON p.id=c.target_id WHERE n.topic_id=t.id AND c.user_id=? AND "+active('n')+" AND "+commentVisible('c','p')+") OR EXISTS(SELECT 1 FROM study_summaries s WHERE s.topic_id=t.id AND s.user_id=? AND s.hidden=0) OR EXISTS(SELECT 1 FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes pn ON pn.id=pp.branch_id WHERE pn.topic_id=t.id AND pp.user_id=? AND "+proofVisible('pp','pr','pn')+") OR EXISTS(SELECT 1 FROM study_nodes n WHERE n.topic_id=t.id AND n.created_by=? AND "+active('n')+") OR EXISTS(SELECT 1 FROM study_resources r WHERE r.topic_id=t.id AND r.created_by=? AND r.archived=0 AND r.kind='evidence')) ORDER BY t.rank,t.id",uid,uid,uid,uid,uid,uid);
  const canMessage=u.status==='approved'&&!!u.email_verified_at;
  if(!topics.length&&!canMessage&&user?.id!==uid)fail(404,'המשתתף אינו גלוי.');
  return json({author:{id:u.id,name:u.name,canMessage},topics});
 }
 if(path==='community/people'){
  requireUser(user,false,true);
  // No handles, emails or pending/blocked accounts.
  const rows=await all(db,"SELECT id,display_name AS name FROM users WHERE status='approved' ORDER BY display_name,id LIMIT 500");
  return json({people:rows});
 }
 if(path==='community/reply'){
  requireUser(user,false,true);
  const r=await resource(d.resourceId),p=d.parentId?await getReply(d.parentId):null;
  if(p&&(p.resource_id!==r.id||p.depth>=8))fail(400,'לא ניתן להשיב לתגובה זו.');
  const n=await readNode(db,p?.branch_id||d.branchId,'branch',fail);
  if(n.topic_id!==r.topic_id||!JSON.parse(r.payload).branches.includes(n.id))fail(400,'הראיה אינה שייכת לענף.');
  const body=text(d,'body',12000,true),kind=choice(d.kind,['support','objection','answer','question','clarification']),quotation=text(d,'quotation',4000);
  let target=p?.user_id||(d.targetUserId?text(d,'targetUserId',80,true):r.created_by||null);
  if(target&&!await first(db,"SELECT id FROM users WHERE id=? AND status='approved'",target)){if(!p&&d.targetUserId)fail(400,'הנמען אינו פעיל.');target=null;}
  // A quotation is an excerpt of the exact parent text or source card, not a fabricated quote.
  if(quotation){const rp=JSON.parse(r.payload);if(!(p?p.body.includes(quotation):[rp.claim,rp.reply,rp.quotation].some(x=>typeof x==='string'&&x.includes(quotation))))fail(400,'הציטוט אינו קטע מדויק של הדברים הנידונים.');}
  const rid=id(),at=stamp();
  await db.prepare('INSERT INTO study_proof_posts(id,resource_id,branch_id,user_id,parent_id,ancestry,depth,kind,body,quotation,target_user_id,created_at,updated_at,edited_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(rid,r.id,n.id,user.id,p?.id||null,p?p.ancestry+p.id+'/':'/',p?p.depth+1:0,kind,body,quotation,target||null,at,at,user.id).run();
  // Explicit question to a participant: show in inbox even if they have not followed the topic.
  if(target&&target!==user.id)await db.prepare("INSERT OR IGNORE INTO study_watches(user_id,topic_id,level,email,since_id,read_id,email_cursor) VALUES(?,?,1,0,0,0,0)").bind(target,r.topic_id).run();
  return json({ok:true,id:rid});
 }
 if(path==='community/edit-reply'){
  requireUser(user,false,true);
  const p=await getReply(text(d,'id',80,true),admin);
  if(!admin&&p.user_id!==user.id)fail(403,'אין הרשאת עריכה.');
  if(d.redact===true&&!admin)fail(403,'פעולה זו מותרת למנהל בלבד.');
  const redact=admin&&d.hidden===undefined&&(p.user_id!==user.id||d.redact===true);
  let sets,args;
  if(d.hidden!==undefined){requireUser(user,true,true);if(typeof d.hidden!=='boolean')fail(400,'מצב לא תקין.');sets='hidden=?';args=[d.hidden?1:0]}
  else{sets='body=?,kind=?';args=[text(d,'body',12000,true),choice(d.kind,['support','objection','answer','question','clarification'])];if(d.quotation!==undefined){const quote=text(d,'quotation',4000);if(!admin||!String(p.quotation||'').includes(quote))fail(403,'ניתן להסיר מן הציטוט בלבד.');sets+=',quotation=?';args.push(quote)}}
  const at=stamp(p.updated_at),update=db.prepare('UPDATE study_proof_posts SET '+sets+',updated_at=?,edited_by=? WHERE id=? AND updated_at=?').bind(...args,at,user.id,p.id,d.expectedUpdatedAt||'');
  if(redact){if(d.hidden!==undefined)fail(400,'אין לשלב הסרה ועריכה.');await guardedContent(db,{table:'study_proof_posts',row:p,revision:d.expectedUpdatedAt||'',guard:id(),ops:[update,redactionEvent(db,p,'proof',user.id,at),db.prepare("UPDATE study_proof_posts SET quotation='' WHERE parent_id=? AND quotation<>'' AND instr(?,quotation)=0").bind(p.id,args[0])],fail});return json({ok:true});}
  const r=await update.run();
  if(!r.meta.changes)fail(409,'התגובה השתנתה. רעננו.');
  return json({ok:true});
 }
 if(path==='community/vote'){
  requireUser(user,false,true);
  const r=await resource(d.resourceId);
  if(d.verdict!==null&&!String(JSON.parse(r.payload).claim||'').trim())fail(400,'אין עמדה מוגדרת בכרטיס המקור; ניתן לכתוב ביאור או שאלה.');
  if(d.verdict===null)await db.prepare('DELETE FROM study_votes WHERE resource_id=? AND user_id=?').bind(r.id,user.id).run();
  else await db.prepare('INSERT INTO study_votes(resource_id,user_id,verdict,resource_updated_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(resource_id,user_id) DO UPDATE SET verdict=excluded.verdict,resource_updated_at=excluded.resource_updated_at,updated_at=excluded.updated_at').bind(r.id,user.id,choice(d.verdict,['agree','disagree','uncertain']),r.updated_at,stamp()).run();
  return json({ok:true});
 }
 if(path==='community/reorder'){
  requireUser(user,false,true);
  const p=await readNode(db,d.parentId,null,fail);
  if(!['topic','chapter'].includes(p.kind))fail(400,'אין פריטים לסידור.');
  const founder=await topicMeta(db,p.topic_id,fail);
  if(!admin&&founder.created_by!==user.id&&!await first(db,'SELECT 1 FROM study_topic_managers WHERE topic_id=? AND user_id=?',founder.id,user.id))fail(403,'רק מייסד הסוגיה, אחראי הסוגיה או גבאי יכולים לשנות את סדרה.');
  const rows=await all(db,'SELECT n.id,n.updated_at FROM study_nodes n WHERE parent_id=? AND '+active('n')+' ORDER BY rank,id',p.id);
  if(!Array.isArray(d.items)||d.items.length!==rows.length||d.items.length>200||new Set(d.items.map(x=>x?.id)).size!==rows.length||d.items.some(x=>!rows.some(y=>y.id===x?.id&&y.updated_at===x.updatedAt)))fail(409,'מבנה הפרק השתנה. רעננו.');
  // A D1 batch is atomic. A checked guard row makes any stale revision abort
  // the whole transaction, rather than leaving a partially reordered list.
  if(rows.length){
   const revision=JSON.stringify(Object.fromEntries(rows.map(x=>[x.id,x.updated_at])));
   const order=JSON.stringify(d.items.map(x=>x.id));
   const at=new Date(Math.max(Date.now(),...rows.map(x=>Date.parse(x.updated_at)+1))).toISOString();
   const guard=id();
   try{
    await db.batch([
     db.prepare("INSERT INTO study_order_guards(id,valid) SELECT ?,CASE WHEN (SELECT COUNT(*) FROM study_nodes n WHERE n.parent_id=? AND n.archived=0)=? AND (SELECT COUNT(*) FROM study_nodes n JOIN json_each(?) j ON j.key=n.id AND j.value=n.updated_at WHERE n.parent_id=? AND n.archived=0)=? AND EXISTS(SELECT 1 FROM study_nodes p WHERE p.id=? AND "+active('p')+") THEN 1 ELSE 0 END").bind(guard,p.id,rows.length,revision,p.id,rows.length,p.id),
     db.prepare("UPDATE study_nodes SET rank=10*(SELECT CAST(j.key AS INTEGER) FROM json_each(?) j WHERE j.value=study_nodes.id),updated_at=?,edited_by=? WHERE parent_id=? AND archived=0").bind(order,at,user.id,p.id),
     db.prepare('DELETE FROM study_order_guards WHERE id=?').bind(guard)
    ]);
   }catch(e){if(/CHECK constraint/i.test(e.message))fail(409,'מבנה הפרק השתנה. רעננו.');throw e}
  }
  return json({ok:true});
 }
 if(path==='community/personal'){
  requireUser(user);
  const offset=Number(q('offset')||0);if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)fail(400,'ערך לא תקין.');
  const rows=await all(db,'SELECT kind,item_key,payload,updated_at FROM study_personal WHERE user_id=? ORDER BY updated_at DESC,kind,item_key LIMIT 201 OFFSET ?',user.id,offset);
  return json({items:rows.slice(0,200).map(r=>({kind:r.kind,key:r.item_key,payload:JSON.parse(r.payload),updatedAt:r.updated_at})),more:rows.length>200});
 }
 if(path==='community/draft'){
  requireUser(user);
  const key=q('key');if(!bounded(key,220)||!key)fail(400,'מזהה טיוטה אינו תקין.');
  const row=await first(db,"SELECT payload,updated_at FROM study_personal WHERE user_id=? AND kind='draft' AND item_key=?",user.id,key);
  return json({draft:row?{payload:JSON.parse(row.payload),updatedAt:row.updated_at}:null});
 }
 if(path==='community/save'){
  requireUser(user);
  const kind=choice(d.kind,['bookmark','resume','draft']),key=text(d,'key',220,true);
  const previous=await first(db,'SELECT updated_at FROM study_personal WHERE user_id=? AND kind=? AND item_key=?',user.id,kind,key);
  const checked=kind==='draft'&&Object.hasOwn(d,'expectedUpdatedAt');
  if(checked&&d.expectedUpdatedAt!==(previous?.updated_at||null))fail(409,'הטיוטה השתנתה במכשיר אחר. טענו אותה לפני החלפה.');
  if(d.remove===true){if(checked&&!previous)return json({ok:true});const r=await db.prepare('DELETE FROM study_personal WHERE user_id=? AND kind=? AND item_key=? AND (?=0 OR updated_at=?)').bind(user.id,kind,key,checked?1:0,d.expectedUpdatedAt||null).run();if(checked&&previous&&!r.meta.changes)fail(409,'הטיוטה השתנתה במכשיר אחר.');return json({ok:true})}
  const p=d.payload;if(!p||typeof p!=='object'||Array.isArray(p))fail(400,'נתונים לא תקינים.');
  let payload;
  if(kind==='resume'){const n=await readNode(db,p.nodeId,null,fail);if(key!==n.topic_id)fail(400,'מקום לימוד לא תקין.');payload={topicId:n.topic_id,nodeId:n.id}}
  else if(kind==='bookmark'){if(p.type==='resource'){const r=await resource(p.id);if(key!==r.id)fail(400,'סימניה לא תקינה.');payload={type:'resource',id:r.id,topicId:r.topic_id}}else{const n=await readNode(db,p.id,null,fail);if(key!==n.id)fail(400,'סימניה לא תקינה.');payload={type:'node',id:n.id,topicId:n.topic_id}}}
  else{const f=text(p,'form',40,true),fields=p.fields;if(!['position','comment','summary','proof','structure','evidence'].includes(f)||!fields||typeof fields!=='object'||Array.isArray(fields)||Object.keys(fields).length>50||Object.entries(fields).some(([k,v])=>!bounded(k,60)||(!bounded(v,30000)&&(!Array.isArray(v)||v.length>100||v.some(x=>!bounded(x,300))))))fail(400,'טיוטה לא תקינה.');payload={form:f,fields,title:text(p,'title',200)};}
  const encoded=JSON.stringify(payload);if(new TextEncoder().encode(encoded).length>120000)fail(413,'הטיוטה גדולה מדי.');
  if(!previous){
   const count=await first(db,'SELECT COUNT(*) AS c FROM study_personal WHERE user_id=?',user.id);if(count.c>=1000)fail(400,'נשמרו 1,000 פריטים. הסירו פריטים ישנים תחילה.');
  }
  const at=stamp(previous?.updated_at);
  const result=await db.prepare('INSERT INTO study_personal(user_id,kind,item_key,payload,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,kind,item_key) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at WHERE ?=0 OR study_personal.updated_at=?').bind(user.id,kind,key,encoded,at,checked?1:0,d.expectedUpdatedAt||null).run();
  if(!result.meta.changes)fail(409,'הטיוטה השתנתה במכשיר אחר.');
  return json({ok:true,updatedAt:at});
 }
 if(path==='community/verdicts'){
  const t=await topicMeta(db,q('topicId'),fail);
  const rows=await all(db,"SELECT r.id,json_extract(r.payload,'$.title') AS title,COALESCE(SUM(v.verdict='agree'),0) AS agree,COALESCE(SUM(v.verdict='disagree'),0) AS disagree,COALESCE(SUM(v.verdict='uncertain'),0) AS uncertain FROM study_resources r LEFT JOIN study_votes v ON v.resource_id=r.id AND v.resource_updated_at=r.updated_at WHERE r.topic_id=? AND r.kind='evidence' AND r.archived=0 AND trim(COALESCE(json_extract(r.payload,'$.claim'),''))<>'' GROUP BY r.id ORDER BY r.rank,r.id LIMIT 2001",t.id);
  return json({cards:rows.slice(0,2000),limited:rows.length>2000});
 }
 if(path==='community/latest'){
  const before=Number(q('before')||Number.MAX_SAFE_INTEGER);if(!Number.isSafeInteger(before)||before<1)fail(400,'ערך לא תקין.');
  const seen=user?await first(db,'SELECT cursor FROM study_seen WHERE user_id=?',user.id):null;
  const after=user&&q('unread')==='1'?(seen?.cursor||0):0;
  const tid=q('topicId')||null,author=q('author')||null;
  if(tid)await topicMeta(db,tid,fail);
  if(author&&author.length>80)fail(400,'שם הכותב ארוך מדי.');
  // This feed is public even for administrators. Never return versions from
  // before the most recent moderation, redaction or deletion boundary.
  const cutoff="COALESCE((SELECT MAX(x.id) FROM study_events x WHERE x.entity_type=e.entity_type AND x.entity_id=e.entity_id AND x.action IN ('hide','restore','redact','delete')),0)";
  // A surviving heading remains a legitimate publication even if a moderator
  // removed its opening text. Use its original creation event and current title
  // only: never return the old payload, moderation event, or moderation time.
  const survivingHeading="e.entity_type='node' AND e.action='create' AND n.id=e.entity_id AND "+active('n')+" AND e.id<="+cutoff;
  const latestSelect=eventSelect.replace(" FROM study_events e",", (SELECT json_extract(t.payload,'$.title') FROM study_nodes t WHERE t.id=e.topic_id) AS topic_title, CASE WHEN e.entity_type='comment' THEN (SELECT c.quotation FROM comments c WHERE c.id=e.entity_id) WHEN e.entity_type='proof' THEN (SELECT pp.quotation FROM study_proof_posts pp WHERE pp.id=e.entity_id) END AS current_quote, CASE WHEN e.action IN ('create','edit','author-delete') THEN e.before_json END AS latest_before, CASE WHEN "+survivingHeading+" THEN json_object('payload',json_object('title',json_extract(n.payload,'$.title'))) WHEN e.action IN ('create','edit') THEN e.after_json END AS latest_after FROM study_events e");
  const rows=await all(db,latestSelect+" WHERE e.id<? AND e.id>? AND (("+publicEvent+") OR ("+survivingHeading+")) AND (? IS NULL OR e.topic_id=?) AND (? IS NULL OR instr(COALESCE(actor.display_name,''),?)>0) ORDER BY e.id DESC LIMIT 26",before,after,tid,tid,author,author);
  const snapshot=(raw,row)=>{
   if(!raw)return null;
   const value=JSON.parse(raw);
   // Parent deletion or redaction can remove a quotation independently of the
   // surviving reply's own version history. Do not repeat stale quotations.
   if(value&&typeof value==='object'){
    if(['comment','proof'].includes(row.entity_type)&&value.quotation!==row.current_quote)delete value.quotation;
    for(const key of ['target_id','reply_to','parent_id','author_id','user_id','edited_by','created_by','created_at','updated_at','hidden','archived'])delete value[key];
   }
   return value;
  };
  const events=rows.slice(0,25).map(row=>({...eventView(row),unread:!!user&&row.id>(seen?.cursor||0),topicTitle:row.topic_title||'',authorId:row.author_id||null,resourceId:row.resource_id||null,before:snapshot(row.latest_before,row),after:snapshot(row.latest_after,row)}));
  return json({events,more:rows.length>25,cursor:rows[0]?.id||seen?.cursor||0});
 }
 if(path==='community/seen'){
  requireUser(user);
  if(!Number.isSafeInteger(d.through)||d.through<0)fail(400,'ערך לא תקין.');
  const max=(await first(db,'SELECT COALESCE(MAX(id),0) AS id FROM study_events')).id;
  await db.prepare('INSERT INTO study_seen(user_id,cursor) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET cursor=MAX(study_seen.cursor,excluded.cursor)').bind(user.id,Math.min(d.through,max)).run();
  return json({ok:true});
 }
 if(path==='community/search'){
  const raw=(q('q')||'').trim();if(raw.length<2||raw.length>160)fail(400,'יש להזין 2–160 תווים.');
  const tid=q('topicId')||null;if(tid)await topicMeta(db,tid,fail);
  const uid=q('userId')||null;if(uid&&!bounded(uid,80))fail(400,'מזהה כותב אינו תקין.');
  const since=q('since')||null;if(since&&!/^\d{4}-\d{2}-\d{2}$/.test(since))fail(400,'תאריך אינו תקין.');
  const type=q('type')||'all',types=['node','resource','position','comment','summary','proof'];
  if(type!=='all'&&!types.includes(type))fail(400,'סוג חיפוש אינו תקין.');
  const offset=Number(q('offset')||0);if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)fail(400,'ערך לא תקין.');
  const normalize=v=>v.toLowerCase().replace(/["'״׳]/g,'').replace(/\s+/g,' ').trim();
  const groups=[['רת','רבנו תם','רבינו תם'],['צאהכ','צאת הכוכבים','צהכ'],['ביהש','בהש','בין השמשות'],['שו"ע','שוע','שולחן ערוך','שלחן ערוך'],['רמבם','רבי משה בן מימון'],['רשי','רבי שלמה יצחקי'],['מ"ב','מב','משנה ברורה']];
  const query=normalize(raw);if(!query)fail(400,'יש להזין תוכן לחיפוש.');
  const aliases=groups.find(g=>g.map(normalize).includes(query))?.map(normalize)||[query];
  const terms=[...new Set(aliases)];
  // Search the text, not identifiers or escaped JSON. Normalize Hebrew quotation marks.
  const normalized=expr=>"replace(replace(replace(replace(lower("+expr+"),char(34),''),char(39),''),'״',''),'׳','')";
  const match=expr=>"("+terms.map(v=>v.length<=3&&terms.length>1?"instr(' '||replace(replace(replace(replace("+normalized(expr)+",'.',' '),',',' '),':',' '),')',' ')||' ', ' '||?||' ')>0":"instr("+normalized(expr)+",?)>0").join(' OR ')+")";
  const scope=n=>active(n)+" AND (? IS NULL OR "+n+".topic_id=?)";
  const filter=(owner,date)=>" AND (? IS NULL OR "+owner+"=?) AND (? IS NULL OR "+date+">=?)";
  const run=(kind,sql,args)=>type==='all'||type===kind?all(db,sql,...args,26,offset).then(rows=>({kind,rows})):Promise.resolve({kind,rows:[]});
  const f=[uid,uid,since,since],t=[tid,tid];
  const nodeText="COALESCE(json_extract(n.payload,'$.title'),'')||' '||COALESCE(json_extract(n.payload,'$.intro'),'')||' '||COALESCE(json_extract(n.payload,'$.summary'),'')||' '||COALESCE(json_extract(n.payload,'$.arguments'),'')||' '||COALESCE(json_extract(n.payload,'$.references'),'')||' '||COALESCE(json_extract(n.payload,'$.questions'),'')";
  const resText="COALESCE(json_extract(r.payload,'$.title'),'')||' '||COALESCE(json_extract(r.payload,'$.source'),'')||' '||COALESCE(json_extract(r.payload,'$.claim'),'')||' '||COALESCE(json_extract(r.payload,'$.reply'),'')||' '||COALESCE(json_extract(r.payload,'$.quotation'),'')||' '||COALESCE(json_extract(r.payload,'$.scholar'),'')||' '||COALESCE(json_extract(r.payload,'$.book'),'')||' '||COALESCE(json_extract(r.payload,'$.locator'),'')";
  const pages=await Promise.all([
   run('node',"SELECT n.id,n.topic_id,n.kind,n.created_by AS user_id,json_extract(n.payload,'$.title') AS title,substr(COALESCE(json_extract(n.payload,'$.summary'),json_extract(n.payload,'$.intro'),json_extract(n.payload,'$.title')),1,400) AS excerpt FROM study_nodes n WHERE "+scope('n')+filter('n.created_by','n.updated_at')+" AND "+match(nodeText)+" ORDER BY n.rank,n.id LIMIT ? OFFSET ?",[...t,...f,...terms]),
   run('resource',"SELECT r.id,r.topic_id,r.created_by AS user_id,json_extract(r.payload,'$.title') AS title,json_extract(r.payload,'$.source') AS excerpt FROM study_resources r JOIN study_nodes n ON n.id=r.topic_id WHERE r.kind='evidence' AND r.archived=0 AND "+scope('n')+filter('r.created_by','r.updated_at')+" AND "+match(resText)+" ORDER BY r.rank,r.id LIMIT ? OFFSET ?",[...t,...f,...terms]),
   run('position',"SELECT p.id,n.topic_id,p.branch_id,p.user_id,u.display_name AS name,substr(p.thesis,1,300) AS excerpt FROM positions p JOIN study_nodes n ON n.id=p.branch_id JOIN users u ON u.id=p.user_id WHERE p.hidden=0 AND "+scope('n')+filter('p.user_id','p.updated_at')+" AND "+match("p.thesis||' '||p.evidence||' '||p.rebuttal||' '||p.sources||' '||u.display_name")+" ORDER BY p.updated_at DESC,p.id LIMIT ? OFFSET ?",[...t,...f,...terms]),
   run('comment',"SELECT c.id,n.topic_id,c.branch_id,c.user_id,u.display_name AS name,substr(c.text,1,300) AS excerpt FROM comments c JOIN study_nodes n ON n.id=c.branch_id JOIN users u ON u.id=c.user_id LEFT JOIN positions p ON p.id=c.target_id WHERE "+commentVisible('c','p')+" AND "+scope('n')+filter('c.user_id','c.updated_at')+" AND "+match("c.text||' '||c.quotation||' '||u.display_name")+" ORDER BY c.created_at DESC,c.id LIMIT ? OFFSET ?",[...t,...f,...terms]),
   run('summary',"SELECT s.id,n.topic_id,s.user_id,u.display_name AS name,substr(s.body,1,300) AS excerpt FROM study_summaries s JOIN study_nodes n ON n.id=s.topic_id JOIN users u ON u.id=s.user_id WHERE s.hidden=0 AND "+scope('n')+filter('s.user_id','s.updated_at')+" AND "+match("s.body||' '||u.display_name")+" ORDER BY s.updated_at DESC,s.id LIMIT ? OFFSET ?",[...t,...f,...terms]),
   run('proof',"SELECT pp.id,pn.topic_id,pp.branch_id,pp.resource_id,pp.user_id,u.display_name AS name,substr(pp.body,1,300) AS excerpt FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes pn ON pn.id=pp.branch_id JOIN users u ON u.id=pp.user_id WHERE "+proofVisible('pp','pr','pn')+" AND (? IS NULL OR pn.topic_id=?)"+filter('pp.user_id','pp.updated_at')+" AND "+match("pp.body||' '||pp.quotation||' '||u.display_name")+" ORDER BY pp.updated_at DESC,pp.id LIMIT ? OFFSET ?",[...t,...f,...terms])
  ]);
  return json({results:pages.flatMap(p=>p.rows.slice(0,25).map(x=>({...x,type:p.kind}))),more:pages.some(p=>p.rows.length>25),limited:pages.some(p=>p.rows.length>25),offset});
 }
 fail(404,'הפעולה לא נמצאה.');
}
