import { guardedContent, redactionEvent } from './content-removal.js';
import { checkMail } from './mail.js';
import legacyDemo from './legacy-demo.json';
import { mergeRoutes, mergeApi } from './merge.js';
import { communityRoutes, communityApi, proofVisible, proofView, commentVisible } from './community.js';

export const studyRoutes = {
 ...communityRoutes,...mergeRoutes,
 'study/tree':'GET','study/directory':'GET','study/structure':'PUT','study/branch-delete':'POST','study/branch-delete-check':'GET','study/audit':'GET','study/metrics':'GET','study/questions':'GET','study/resource-delete':'POST','study/resource-delete-check':'GET','study/editorial-delete':'POST','study/node-clear':'POST','study/resource':'PUT','study/compare':'GET','study/summaries':'GET',
 'study/summary':'PUT','study/delete':'POST','study/edit':'PUT','study/history':'GET','study/restore-version':'PUT','study/activity':'GET',
 'study/watches':'GET','study/watch':'PUT','study/item-watches':'GET','study/item-watch':'PUT','study/governance':'GET','study/topic-manager':'PUT','study/branch-lock':'PUT','study/report-assign':'PUT','study/inbox':'GET','study/read':'POST','study/progress':'GET','study/visit':'POST','study/report':'POST','study/reports':'GET','study/report-review':'PUT'
};
const all=(db,s,...a)=>db.prepare(s).bind(...a).all().then(r=>r.results);
const first=(db,s,...a)=>db.prepare(s).bind(...a).first();
const active=n=>n+".archived=0 AND NOT EXISTS(SELECT 1 FROM study_nodes anc WHERE anc.id IN ("+n+".parent_id,"+n+".topic_id) AND anc.archived=1)";
const livingEvent="(e.entity_type<>'editorial' OR EXISTS(SELECT 1 FROM editorials ed WHERE ed.branch_id=e.entity_id)) AND ("+active("n")+") AND (e.entity_type<>'proof' OR EXISTS(SELECT 1 FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes pn ON pn.id=pp.branch_id WHERE pp.id=e.entity_id AND "+proofVisible('pp','pr','pn')+")) AND (e.entity_type<>\'resource\' OR EXISTS(SELECT 1 FROM study_resources r WHERE r.id=e.entity_id AND r.archived=0)) AND (e.entity_type NOT IN ('position','comment','summary') OR (e.entity_type='position' AND EXISTS(SELECT 1 FROM positions p WHERE p.id=e.entity_id AND p.hidden=0)) OR (e.entity_type='summary' AND EXISTS(SELECT 1 FROM study_summaries s WHERE s.id=e.entity_id AND s.hidden=0)) OR (e.entity_type='comment' AND EXISTS(SELECT 1 FROM comments c LEFT JOIN positions p ON p.id=c.target_id WHERE c.id=e.entity_id AND "+commentVisible('c','p')+")))";
const publicEvent="e.action NOT IN ('hide','restore','redact','delete') AND e.id>COALESCE((SELECT MAX(x.id) FROM study_events x WHERE x.entity_type=e.entity_type AND x.entity_id=e.entity_id AND x.action IN ('hide','restore','redact','delete')),0) AND (("+livingEvent+") OR (e.action='author-delete' AND ("+active('n')+" OR (e.entity_type='node' AND n.kind='branch' AND NOT EXISTS(SELECT 1 FROM study_nodes a WHERE a.id IN (n.parent_id,n.topic_id) AND a.archived=1)))))";
const qualifying="(w.level=3 OR (w.level=2 AND e.action IN ('create','restore')) OR (w.level>=1 AND (e.target_user_id=w.user_id OR e.author_id=w.user_id)))";
const eventVisible=publicEvent;
const fineMatches="((f.kind='branch' AND (e.node_id=f.target_id OR (e.entity_type='resource' AND EXISTS(SELECT 1 FROM study_resources r JOIN json_each(r.payload,'$.branches') j ON j.value=f.target_id WHERE r.id=e.entity_id)))) OR (f.kind='resource' AND ((e.entity_type='resource' AND e.entity_id=f.target_id) OR (e.entity_type='proof' AND (EXISTS(SELECT 1 FROM study_proof_posts p WHERE p.id=e.entity_id AND p.resource_id=f.target_id) OR json_extract(e.before_json,'$.resourceId')=f.target_id)))) OR (f.kind='author' AND (e.author_id=f.target_id OR (e.author_id IS NULL AND e.actor_id=f.target_id))))";
const eventSelect="SELECT e.id,e.node_id,e.topic_id,e.entity_type,e.entity_id,e.action,e.created_at,actor.display_name AS actor,n.kind,n.payload,e.author_id,CASE WHEN e.entity_type='proof' THEN (SELECT pp.resource_id FROM study_proof_posts pp WHERE pp.id=e.entity_id) END AS resource_id FROM study_events e JOIN study_nodes n ON n.id=e.node_id LEFT JOIN users actor ON actor.id=e.actor_id ";
const eventView=e=>({id:e.id,nodeId:e.node_id,topicId:e.topic_id,type:e.entity_type,entityId:e.entity_id,authorId:e.author_id||null,resourceId:e.resource_id||null,action:e.action,date:e.created_at,actor:e.actor||'עורך',title:JSON.parse(e.payload).title,kind:e.kind});
const readNode=async(db,id,kind,fail,includeArchived=false)=>{
 if(typeof id!=='string'||id.length>80)fail(404,'הפריט לא נמצא.');
 const n=await first(db,'SELECT n.* FROM study_nodes n WHERE n.id=? '+(includeArchived?'':' AND '+active('n')),id);
 if(!n||(kind&&n.kind!==kind))fail(404,'הפריט לא נמצא או הוסר.');
 return n;
};
export async function branchMeta(db,id,fail,includeArchived=false) {
 return readNode(db,id,'branch',fail,includeArchived);
}
export async function topicMeta(db,id,fail,includeArchived=false) {
 return readNode(db,id,'topic',fail,includeArchived);
}
const summaryView=s=>({id:s.id,userId:s.user_id,name:s.display_name,body:s.body,refs:JSON.parse(s.refs),hidden:!!s.hidden,updatedAt:s.updated_at});
const posView=p=>({id:p.id,userId:p.user_id,name:p.display_name,branchId:p.branch_id,side:p.side,thesis:p.thesis,evidence:p.evidence,rebuttal:p.rebuttal,sources:JSON.parse(p.sources),status:p.status,updatedAt:p.updated_at});
const commentView=c=>({id:c.id,userId:c.user_id,name:c.display_name,branchId:c.branch_id,text:c.text,targetId:c.target_id,replyTo:c.reply_to,quotation:c.quotation||'',createdAt:c.created_at,updatedAt:c.updated_at});
const stamp=(old)=>new Date(Math.max(Date.now(),Date.parse(old||'1970-01-01')+1)).toISOString();
const maxEvent=async db=>(await first(db,'SELECT COALESCE(MAX(id),0) AS id FROM study_events')).id;
const branchDeleteGuard="NOT EXISTS(SELECT 1 FROM study_events e WHERE e.node_id=study_nodes.id AND e.entity_type IN ('position','comment','proof','editorial') AND COALESCE(e.author_id,e.actor_id,'')<>study_nodes.created_by) AND NOT EXISTS(SELECT 1 FROM positions p WHERE p.branch_id=study_nodes.id AND p.user_id<>study_nodes.created_by) AND NOT EXISTS(SELECT 1 FROM comments c WHERE c.branch_id=study_nodes.id AND c.user_id<>study_nodes.created_by) AND NOT EXISTS(SELECT 1 FROM study_proof_posts p WHERE p.branch_id=study_nodes.id AND p.user_id<>study_nodes.created_by) AND NOT EXISTS(SELECT 1 FROM study_resources r JOIN json_each(r.payload,'$.branches') j ON j.value=study_nodes.id WHERE COALESCE(r.created_by,'')<>study_nodes.created_by AND r.archived=0) AND NOT EXISTS(SELECT 1 FROM study_summaries s JOIN json_each(s.refs) j ON j.value=study_nodes.id WHERE s.user_id<>study_nodes.created_by AND s.hidden=0) AND NOT EXISTS(SELECT 1 FROM study_nodes other JOIN json_each(other.payload,'$.related') j ON j.value=study_nodes.id WHERE other.id<>study_nodes.id AND other.archived=0 AND COALESCE(other.created_by,'')<>study_nodes.created_by) AND NOT EXISTS(SELECT 1 FROM study_branch_merges m WHERE m.source_id=study_nodes.id OR m.target_id=study_nodes.id)";
const entityTables={position:'positions',comment:'comments',summary:'study_summaries'};
const safeNumber=(x,def,min,max)=>{const a=Number(x);return Number.isInteger(a)&&a>=min&&a<=max?a:def};

export async function studyApi(path,{db,user,d,url,env,h}) {
 const {fail,json,text,list,choice,requireUser,id}=h;
 const admin=user?.role==='admin'&&user.status==='approved'&&!!user.email_verified_at;
 const q=k=>url.searchParams.get(k);
 const nodeView=n=>({id:n.id,kind:n.kind,parentId:n.parent_id,topicId:n.topic_id,rank:n.rank,archived:!!n.archived,payload:JSON.parse(n.payload),updatedAt:n.updated_at,creatorId:n.created_by||null,creator:n.creator||null});
 const getTopic=async (v=q('topicId'))=>topicMeta(db,v,fail);
 if(Object.hasOwn(mergeRoutes,path))return mergeApi(path,{db,user,d,url,h,readNode});
 if(Object.hasOwn(communityRoutes,path))return communityApi(path,{db,user,d,url,env,h,admin,active,readNode,topicMeta,publicEvent,eventSelect,eventView});
 const validRefs=async(tid,value)=>{
  if(!Array.isArray(value)||value.length>100||value.some(x=>typeof x!=='string'||x.length>80))fail(400,'הפניות אינן תקינות.');
  const allowed=new Set((await all(db,"SELECT n.id FROM study_nodes n WHERE n.topic_id=? AND n.kind<>'topic' AND "+active('n'),tid)).map(n=>n.id));
  if(value.some(x=>!allowed.has(x)))fail(400,'יש לבחור פרקים וענפים השייכים לסוגיה.');
  return JSON.stringify([...new Set(value)]);
 };
 if(path==='study/governance'){
  const t=await getTopic();
  const assigned=!!user&&!!await first(db,'SELECT 1 FROM study_topic_managers WHERE topic_id=? AND user_id=?',t.id,user.id);
  const locks=await all(db,"SELECT l.branch_id AS id FROM study_branch_locks l JOIN study_nodes n ON n.id=l.branch_id WHERE n.topic_id=? AND "+active('n'),t.id);
  const managers=admin?await all(db,'SELECT u.id,u.display_name AS name FROM study_topic_managers m JOIN users u ON u.id=m.user_id WHERE m.topic_id=? ORDER BY u.display_name',t.id):[];
  return json({canManage:admin||assigned,locks:locks.map(l=>l.id),managers});
 }
 if(path==='study/topic-manager'){
  requireUser(user,true,true);
  const t=await getTopic(d.topicId),uid=text(d,'userId',80,true);
  if(typeof d.enabled!=='boolean')fail(400,'ערך לא תקין.');
  if(d.enabled){
   if(!await first(db,"SELECT id FROM users WHERE id=? AND status='approved' AND email_verified_at IS NOT NULL AND role<>'admin'",uid))fail(400,'יש לבחור משתתף מאושר שאינו גבאי כללי.');
   await db.prepare('INSERT OR IGNORE INTO study_topic_managers(topic_id,user_id,assigned_by) VALUES(?,?,?)').bind(t.id,uid,user.id).run();
  }else await db.prepare('DELETE FROM study_topic_managers WHERE topic_id=? AND user_id=?').bind(t.id,uid).run();
  return json({ok:true});
 }
 if(path==='study/branch-lock'){
  requireUser(user,false,true);
  const n=await readNode(db,d.branchId,'branch',fail);
  if(!admin&&!await first(db,'SELECT 1 FROM study_topic_managers WHERE topic_id=? AND user_id=?',n.topic_id,user.id))fail(403,'אין הרשאת ניהול ענף זה.');
  if(typeof d.locked!=='boolean')fail(400,'ערך לא תקין.');
  if(d.locked)await db.prepare('INSERT OR IGNORE INTO study_branch_locks(branch_id,locked_by,created_at) VALUES(?,?,?)').bind(n.id,user.id,stamp()).run();
  else await db.prepare('DELETE FROM study_branch_locks WHERE branch_id=?').bind(n.id).run();
  return json({ok:true});
 }
 if(path==='study/item-watches'){
  requireUser(user);
  const rows=await all(db,"SELECT f.kind,f.target_id AS id,CASE f.kind WHEN 'branch' THEN (SELECT json_extract(n.payload,'$.title') FROM study_nodes n WHERE n.id=f.target_id AND "+active('n')+") WHEN 'resource' THEN (SELECT json_extract(r.payload,'$.title') FROM study_resources r JOIN study_nodes n ON n.id=r.topic_id WHERE r.id=f.target_id AND r.archived=0 AND "+active('n')+") ELSE (SELECT display_name FROM users WHERE id=f.target_id AND status='approved') END AS title FROM study_item_watches f WHERE f.user_id=? ORDER BY f.kind,f.target_id",user.id);
  return json({items:rows.filter(r=>r.title)});
 }
 if(path==='study/item-watch'){
  requireUser(user,false,true);
  const kind=choice(d.kind,['branch','resource','author']),target=text(d,'id',160,true);
  if(typeof d.enabled!=='boolean')fail(400,'ערך לא תקין.');
  if(!d.enabled){await db.prepare('DELETE FROM study_item_watches WHERE user_id=? AND kind=? AND target_id=?').bind(user.id,kind,target).run();return json({ok:true});}
  if(kind==='branch')await readNode(db,target,'branch',fail);
  if(kind==='resource'&&!await first(db,"SELECT r.id FROM study_resources r JOIN study_nodes n ON n.id=r.topic_id WHERE r.id=? AND r.kind='evidence' AND r.archived=0 AND "+active('n'),target))fail(404,'הראיה אינה גלויה.');
  if(kind==='author'&&!await first(db,"SELECT id FROM users WHERE id=? AND status='approved' AND email_verified_at IS NOT NULL",target))fail(404,'המשתתף אינו גלוי.');
  const cursor=await maxEvent(db);
  if(!await first(db,'SELECT 1 FROM study_item_watches WHERE user_id=? AND kind=? AND target_id=?',user.id,kind,target)&&(await first(db,'SELECT COUNT(*) AS c FROM study_item_watches WHERE user_id=?',user.id)).c>=200)fail(409,'אפשר לשמור עד 200 מעקבים פרטניים.');
  await db.prepare('INSERT OR IGNORE INTO study_item_watches(user_id,kind,target_id,since_id,read_id) VALUES(?,?,?,?,?)').bind(user.id,kind,target,cursor,cursor).run();
  return json({ok:true});
 }
 if(path==='study/report-assign'){
  requireUser(user,true,true);
  const rid=text(d,'id',80,true),uid=d.userId||null;
  if(uid&&!await first(db,"SELECT id FROM users WHERE id=? AND role='admin' AND status='approved' AND email_verified_at IS NOT NULL",uid))fail(400,'יש לבחור גבאי פעיל.');
  const result=await db.prepare('UPDATE study_reports SET assigned_to=?,updated_at=? WHERE id=? AND updated_at=?').bind(uid,stamp(d.expectedUpdatedAt),rid,d.expectedUpdatedAt||'').run();
  if(!result.meta.changes)fail(409,'הפנייה השתנתה. רעננו.');
  return json({ok:true});
 }
 if(path==='study/directory'){
  const full=q('all')==='1',offset=Number(q('offset')||0);
  if(full)requireUser(user,true,true);
  if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)fail(400,'ערך לא תקין.');
  const rows=await all(db,"SELECT n.id,n.rank,n.archived,n.updated_at,n.created_by,u.display_name AS creator,json_extract(n.payload,'$.title') AS title,substr(COALESCE(json_extract(n.payload,'$.intro'),''),1,201) AS intro,json_extract(n.payload,'$.discussionMode') AS discussion_mode,(SELECT COUNT(*) FROM study_nodes x WHERE x.topic_id=n.id AND x.kind='chapter' AND "+active('x')+") AS chapters_count,(SELECT COUNT(*) FROM study_nodes x WHERE x.topic_id=n.id AND x.kind='branch' AND "+active('x')+") AS branches_count FROM study_nodes n LEFT JOIN users u ON u.id=n.created_by WHERE n.kind='topic' "+(full?'':'AND n.archived=0')+" ORDER BY n.rank,n.id LIMIT 101 OFFSET ?",offset);
  return json({topics:rows.slice(0,100).map(r=>({id:r.id,kind:'topic',topicId:r.id,parentId:null,rank:r.rank,archived:!!r.archived,updatedAt:r.updated_at,creatorId:r.created_by,creator:r.creator,payload:{title:r.title,intro:r.intro,discussionMode:r.discussion_mode||'debate'},chaptersCount:r.chapters_count,branchesCount:r.branches_count,hasDemo:!!legacyDemo[r.id]})),more:rows.length>100});
 }
 if(path==='study/tree'){
  const full=q('all')==='1',scope=q('topicId')||null,paged=q('offset')!==null,offset=Number(q('offset')||0),page=60;
  if(full)requireUser(user,true,true);
  if(scope)await topicMeta(db,scope,fail,full);
  if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)fail(400,'ערך לא תקין.');
  const scoped=(alias)=>" WHERE (? IS NULL OR "+alias+".topic_id=?)";
  const args=[scope,scope],lim=paged?' LIMIT '+(page+1)+' OFFSET ?':'',params=paged?[...args,offset]:args;
  const [nodes,resources,merges,version,demoNode]=await Promise.all([
   all(db,'SELECT n.*,u.display_name AS creator FROM study_nodes n LEFT JOIN users u ON u.id=n.created_by'+scoped('n')+(full?'':' AND '+active('n'))+' ORDER BY n.rank,n.id'+lim,...params),
   all(db,'SELECT r.*,u.display_name AS creator FROM study_resources r JOIN study_nodes n ON n.id=r.topic_id LEFT JOIN users u ON u.id=r.created_by'+scoped('r')+(full?'':' AND r.archived=0 AND '+active('n'))+' ORDER BY r.rank,r.id'+lim,...params),
   all(db,'SELECT m.source_id AS sourceId,m.target_id AS targetId,m.topic_id AS topicId FROM study_branch_merges m JOIN study_nodes n ON n.id=m.target_id'+scoped('m')+(full?'':' AND '+active('n'))+' ORDER BY m.source_id'+lim,...params),
   first(db,"SELECT MAX(v) AS revision FROM (SELECT MAX(updated_at) AS v FROM study_nodes WHERE (? IS NULL OR topic_id=?) UNION ALL SELECT MAX(updated_at) AS v FROM study_resources WHERE (? IS NULL OR topic_id=?))",...args,...args),
   (!scope||scope==='tekhelet')?first(db,"SELECT payload,archived FROM study_nodes WHERE id='tekhelet'"):Promise.resolve(null)
  ]);
  const slice=rows=>paged?rows.slice(0,page):rows;
  const hasDemo=!!demoNode&&!demoNode.archived&&!JSON.parse(demoNode.payload).hideDemo;
  return json({revision:version.revision,more:paged&&[nodes,resources,merges].some(x=>x.length>page),merges:slice(merges),nodes:slice(nodes).map(n=>({...nodeView(n),...(n.kind==='branch'&&hasDemo&&!n.archived&&legacyDemo[n.topic_id]?.[n.id]?{demo:legacyDemo[n.topic_id][n.id]}:{})})),resources:slice(resources).map(r=>({id:r.id,topicId:r.topic_id,kind:r.kind,payload:JSON.parse(r.payload),rank:r.rank,archived:!!r.archived,updatedAt:r.updated_at,creatorId:r.created_by||null,creator:r.creator||null}))});
 }
 if(path==='study/branch-delete-check'||path==='study/branch-delete'){
  requireUser(user,false,true);
  const deleting=path==='study/branch-delete';
  const n=await readNode(db,deleting?d.id:q('id'),'branch',fail);
  if(!n.created_by||n.created_by!==user.id){if(deleting)fail(403,'רק מחבר הענף רשאי למחוק ענף זה.');return json({allowed:false});}
  const eligible=await first(db,'SELECT id FROM study_nodes WHERE id=? AND '+branchDeleteGuard,n.id);
  if(!deleting)return json({allowed:!!eligible,revision:n.updated_at});
  if(!eligible)fail(409,'כבר נכתבו בענף דברי משתתפים אחרים או נוצרו אליו הפניות. יש לפנות לגבאי.');
  const at=stamp(n.updated_at);
  const original=await first(db,"SELECT MIN(created_at) AS at FROM study_events WHERE entity_type='node' AND entity_id=? AND action='create'",n.id);
  const late=!original?.at||Date.now()-Date.parse(original.at)>=1800000;
  const statements=[db.prepare('UPDATE study_nodes SET archived=1,updated_at=?,edited_by=? WHERE id=? AND created_by=? AND archived=0 AND updated_at=? AND '+branchDeleteGuard).bind(at,user.id,n.id,user.id,d.expectedUpdatedAt||'')];
  if(late)statements.push(db.prepare("UPDATE study_events SET action='author-delete',author_id=? WHERE id=(SELECT MAX(id) FROM study_events WHERE entity_type='node' AND entity_id=?) AND action='hide' AND EXISTS(SELECT 1 FROM study_nodes WHERE id=? AND archived=1 AND updated_at=?)").bind(user.id,n.id,n.id,at));
  const [r]=await db.batch(statements);
  if(!r.meta.changes)fail(409,'הענף השתנה או שנוספו בו דברים. רעננו.');
  return json({ok:true});
 }
 if(path==='study/audit'){
  requireUser(user,true,true);
  const before=safeNumber(q('before')??Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,1,Number.MAX_SAFE_INTEGER);
  const rows=await all(db,"SELECT e.id,e.node_id,e.topic_id,e.entity_type,e.entity_id,e.action,e.created_at,u.display_name AS actor,json_extract(n.payload,'$.title') AS title,COALESCE(e.before_json,CASE WHEN e.action='delete' THEN (SELECT p.after_json FROM study_events p WHERE p.entity_type=e.entity_type AND p.entity_id=e.entity_id AND p.id<e.id AND p.after_json IS NOT NULL ORDER BY p.id DESC LIMIT 1) END) AS before_json,e.after_json FROM study_events e JOIN study_nodes n ON n.id=e.node_id LEFT JOIN users u ON u.id=e.actor_id WHERE e.id<? AND (e.action IN ('delete','author-delete','hide','restore','redact') OR (u.role='admin' AND e.action='edit')) ORDER BY e.id DESC LIMIT 26",before);
  return json({events:rows.slice(0,25).map(e=>({...e,before:e.before_json?JSON.parse(e.before_json):null,after:e.after_json?JSON.parse(e.after_json):null,before_json:undefined,after_json:undefined})),more:rows.length>25});
 }
 if(path==='study/metrics'){
  requireUser(user,true,true);
  const rows=await all(db,"SELECT n.id,json_extract(n.payload,'$.title') AS title,(SELECT COUNT(*) FROM study_nodes b WHERE b.topic_id=n.id AND b.kind='branch' AND b.archived=0) AS branches,(SELECT COUNT(DISTINCT p.user_id) FROM positions p JOIN study_nodes b ON b.id=p.branch_id WHERE b.topic_id=n.id AND b.archived=0 AND p.hidden=0) AS writers,(SELECT MAX(e.created_at) FROM study_events e WHERE e.topic_id=n.id) AS last FROM study_nodes n WHERE n.kind='topic' AND n.archived=0 ORDER BY last DESC LIMIT 500");
  return json({topics:rows});
 }
 if(path==='study/questions'){
  const t=await getTopic();
  const [nodes,proofs]=await Promise.all([
   all(db,"SELECT n.id,json_extract(n.payload,'$.title') AS title,COALESCE(ed.questions,json_extract(n.payload,'$.questions'),'[]') AS questions,COALESCE(ed.agreements,json_extract(n.payload,'$.agreements'),'[]') AS agreements FROM study_nodes n LEFT JOIN editorials ed ON ed.branch_id=n.id WHERE n.topic_id=? AND n.kind='branch' AND "+active('n')+" ORDER BY n.rank,n.id LIMIT 1001",t.id),
   all(db,"SELECT pp.id,pp.resource_id,pp.branch_id,pp.kind,pp.body,u.display_name AS name,json_extract(pr.payload,'$.title') AS title,(SELECT COUNT(*) FROM study_proof_posts ch WHERE ch.parent_id=pp.id AND ch.hidden=0) AS replies FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes pn ON pn.id=pp.branch_id JOIN users u ON u.id=pp.user_id WHERE pn.topic_id=? AND pp.kind IN ('objection','question') AND "+proofVisible('pp','pr','pn')+" ORDER BY pp.created_at DESC,pp.id LIMIT 501",t.id)
  ]);
  return json({nodes:nodes.slice(0,1000).map(n=>({...n,questions:JSON.parse(n.questions),agreements:JSON.parse(n.agreements)})),proofs:proofs.slice(0,500),limited:nodes.length>1000||proofs.length>500});
 }
 if(path==='study/structure'){
  requireUser(user,false,true);
  const existing=d.id?await readNode(db,d.id,null,fail,admin):null;
  if(existing&&await first(db,'SELECT 1 FROM study_branch_merges WHERE source_id=?',existing.id))fail(409,'ענף זה מוזג; יש לערוך את הענף המאוחד.');
  const kind=existing?.kind||choice(d.kind,['topic','chapter','branch']);
  const nid=existing?.id||id();
  const parent=kind==='topic'?null:await readNode(db,d.parentId,kind==='chapter'?'topic':'chapter',fail);
  const tid=kind==='topic'?nid:parent.topic_id;
  const founder=existing?await topicMeta(db,existing.topic_id,fail,admin):null;
  if(existing&&!admin&&existing.created_by!==user.id&&founder.created_by!==user.id)fail(403,'רק מייסד הסוגיה, מחבר הפריט או מנהל רשאים לערוך את המבנה.');
  if(!admin&&d.archived)fail(403,'הסרת מבנה המכיל דברי משתתפים מסורה למנהל.');
  if(existing&&existing.topic_id!==tid)fail(400,'אי אפשר להעביר פרק או ענף לסוגיה אחרת.');
  if(!Number.isInteger(d.rank)||d.rank<0||d.rank>100000)fail(400,'סדר לא תקין.');
  if(typeof d.archived!=='boolean')fail(400,'מצב פרסום לא תקין.');
  const p=d.payload;
  if(!p||typeof p!=='object'||Array.isArray(p))fail(400,'חסר תוכן.');
  const old=existing?JSON.parse(existing.payload):{};
  const payload={...old,title:text(p,'title',200,true)};
  if(kind==='topic'){payload.intro=text(p,'intro',12000);payload.hideDemo=admin?!!p.hideDemo:!!old.hideDemo;payload.discussionMode=choice(p.discussionMode??old.discussionMode??(existing?'debate':'open'),['open','debate'])}
  if(kind==='chapter'){payload.secondary=!!p.secondary;payload.intro=text(p,'intro',8000)}
  if(kind==='branch'){
   payload.discussionMode=choice(p.discussionMode??old.discussionMode??'inherit',['inherit','open','debate']);
   if(!admin){p.agreements=old.agreements||[];if(p.status==='agreed')p.status=old.status||'open';}
   Object.assign(payload,{shortTitle:text(p,'shortTitle',200,true),subtitle:text(p,'subtitle',2000),summary:text(p,'summary',8000),editorNote:text(p,'editorNote',8000),status:choice(p.status,['open','disputed','agreed']),agreements:list(p,'agreements',8000),questions:list(p,'questions',8000)});
   if(!Array.isArray(p.arguments)||p.arguments.length>30||!Array.isArray(p.references)||p.references.length>100)fail(400,'טענות או מקורות אינם תקינים.');
   payload.arguments=p.arguments.map(a=>({label:text(a,'label',200,true),text:text(a,'text',8000,true)}));
   payload.references=p.references.map(a=>{const u=text(a,'url',2000);let valid=!u;try{if(u)valid=['https:','http:'].includes(new URL(u).protocol)}catch{}if(!valid)fail(400,'קישור מקור לא תקין.');return {title:text(a,'title',300,true),url:u,kind:text(a,'kind',150)}});
   payload.sides={pro:'צד א׳',con:'צד ב׳',other:'צד נוסף',...(old.sides||{})};
   if(p.sides){for(const k of ['pro','con','other'])payload.sides[k]=text(p.sides,k,200,true)}
   if(!Array.isArray(p.related)||p.related.length>100||p.related.some(x=>typeof x!=='string'||x.length>80))fail(400,'הפניות אינן תקינות.');
   const related=new Set((await all(db,"SELECT id FROM study_nodes WHERE topic_id=? AND kind='branch'",tid)).map(x=>x.id));
   if(p.related.some(x=>!related.has(x)))fail(400,'הענפים המקבילים חייבים להשתייך לאותה סוגיה.');
   payload.related=[...new Set(p.related)].filter(x=>x!==nid);
  }
  const packed=JSON.stringify(payload);
  if(new TextEncoder().encode(packed).length>55000)fail(413,'התוכן גדול מדי.');
  if(existing&&kind==='branch'&&['pro','con','other'].some(k=>(old.sides?.[k]||({pro:'צד א׳',con:'צד ב׳',other:'צד נוסף'})[k])!==payload.sides[k])&&await first(db,'SELECT 1 FROM positions WHERE branch_id=? LIMIT 1',nid))fail(409,'לא ניתן לשנות את שמות הצדדים לאחר שנכתבו עמדות. אפשר לבאר את החילוק בגוף הענף.');
  if(existing){
   let r;try{r=await db.prepare("UPDATE study_nodes SET parent_id=?,rank=?,payload=?,archived=?,updated_at=?,edited_by=? WHERE id=? AND updated_at=? AND (kind<>'topic' OR ?=0 OR EXISTS(SELECT 1 FROM study_nodes x WHERE x.kind='topic' AND x.id<>study_nodes.id AND x.archived=0))").bind(parent?.id||null,d.rank,packed,d.archived?1:0,stamp(existing.updated_at),user.id,nid,d.expectedUpdatedAt,d.archived?1:0).run()}catch(e){if(/side labels locked/i.test(e.message))fail(409,'שמות הצדדים נעולים לאחר פרסום עמדה.');throw e}
   if(!r.meta.changes)fail(409,'הפריט השתנה או שהוא הסוגיה האחרונה. רעננו לפני שמירה.');
  } else {
   if(d.archived)fail(400,'יש ליצור פריט גלוי תחילה.');
   const at=stamp(),insert=(nid,k,par,rank,p)=>db.prepare('INSERT INTO study_nodes(id,kind,parent_id,topic_id,rank,payload,updated_at,edited_by,created_by) VALUES(?,?,?,?,?,?,?,?,?)').bind(nid,k,par,tid,rank,JSON.stringify(p),at,user.id,user.id);
   const ops=[insert(nid,kind,parent?.id||null,d.rank,payload)];
   if(kind==='topic'&&d.initialChapter){
    const ch=d.initialChapter,cid=id(),title=text(ch,'title',200,true);
    ops.push(insert(cid,'chapter',nid,0,{title,intro:text(ch,'intro',8000),secondary:false}));
    if(ch.firstBranch){
     const b=ch.firstBranch,bid=id(),title=text(b,'title',200,true);
     ops.push(insert(bid,'branch',cid,0,{title,shortTitle:title,subtitle:'',summary:text(b,'summary',8000),editorNote:'',status:'open',agreements:[],questions:[],arguments:[],references:[],related:[],sides:{pro:'צד א׳',con:'צד ב׳',other:'צד נוסף'}}));
    }
   }
   if(kind==='topic'&&d.additionalChapters!==undefined){
    if(!Array.isArray(d.additionalChapters)||d.additionalChapters.length>24||!d.initialChapter)fail(400,'יש לבחור פרק ראשון ועד 24 פרקים נוספים.');
    const titles=new Set([text(d.initialChapter,'title',200,true)]);
    for(const [i,entry] of d.additionalChapters.entries()){
     const title=text({title:entry},'title',200,true);
     if(titles.has(title))fail(400,'אין לפתוח שני פרקים באותו שם.');
     titles.add(title);ops.push(insert(id(),'chapter',nid,(i+1)*10,{title,intro:'',secondary:false}));
    }
   }
   await db.batch(ops);
  }
  return json({ok:true,id:nid});
 }
 if(path==='study/resource-delete'||path==='study/resource-delete-check'){
  requireUser(user,false,true);
  const deleting=path==='study/resource-delete',rid=deleting?d.id:q('id');
  const r=await first(db,"SELECT * FROM study_resources WHERE id=? AND kind='evidence' AND archived=0",rid);
  if(!r)fail(404,'הראיה לא נמצאה.');
  await topicMeta(db,r.topic_id,fail);
  const guard="NOT EXISTS(SELECT 1 FROM study_proof_posts p WHERE p.resource_id=study_resources.id AND p.user_id<>study_resources.created_by) AND NOT EXISTS(SELECT 1 FROM study_votes v WHERE v.resource_id=study_resources.id AND v.user_id<>study_resources.created_by) AND NOT EXISTS(SELECT 1 FROM study_events e JOIN json_each(study_resources.payload,'$.branches') j ON e.node_id=j.value WHERE e.entity_type='proof' AND e.action IN ('delete','author-delete') AND COALESCE(e.author_id,e.actor_id,'')<>study_resources.created_by AND (json_extract(e.before_json,'$.resourceId')=study_resources.id OR e.before_json IS NULL))";
  const eligible=admin||r.created_by===user.id&&!!await first(db,'SELECT id FROM study_resources WHERE id=? AND '+guard,rid);
  if(!deleting)return json({allowed:eligible,revision:r.updated_at});
  if(!eligible)fail(403,'אין הרשאה להסיר ראיה זו, או שכבר השתתפו בבירורה אחרים. פנו לגבאי.');
  const moderator=admin&&(r.created_by!==user.id||d.asModerator===true);
  if(!moderator&&!await first(db,'SELECT id FROM study_resources WHERE id=? AND '+guard,rid))fail(409,'כבר השתתפו בבירור הראיה אחרים. יש לפנות לגבאי.');
  const at=stamp(r.updated_at),original=await first(db,"SELECT MIN(created_at) AS at FROM study_events WHERE entity_type='resource' AND entity_id=? AND action='create'",rid);
  const late=!original?.at||Date.now()-Date.parse(original.at)>=1800000;
  const statements=[db.prepare('UPDATE study_resources SET archived=1,updated_at=?,edited_by=? WHERE id=? AND archived=0 AND updated_at=? '+(moderator?'':' AND created_by=? AND '+guard)).bind(at,user.id,rid,d.expectedUpdatedAt||'',...(moderator?[]:[user.id]))];
  if(!moderator&&late)statements.push(db.prepare("UPDATE study_events SET action='author-delete',author_id=? WHERE id=(SELECT MAX(id) FROM study_events WHERE entity_type='resource' AND entity_id=?) AND action='hide' AND EXISTS(SELECT 1 FROM study_resources WHERE id=? AND archived=1 AND updated_at=?)").bind(user.id,rid,rid,at));
  const [result]=await db.batch(statements);
  if(!result.meta.changes)fail(409,'הראיה השתנתה. רעננו לפני הסרה.');
  return json({ok:true});
 }
 if(path==='study/editorial-delete'||path==='study/node-clear'){
  requireUser(user,true,true);
  const n=await readNode(db,d.id,null,fail,admin);
  const row=n.kind==='branch'?await first(db,'SELECT * FROM editorials WHERE branch_id=?',n.id):null;
  const editorialOnly=path==='study/editorial-delete';
  if(editorialOnly&&n.kind!=='branch')fail(400,'הפריט אינו ענף.');
  if(editorialOnly&&((row&&d.expectedUpdatedAt!==row.updated_at)||(d.expectedNodeAt!==undefined&&d.expectedNodeAt!==n.updated_at)||(!row&&d.expectedNodeAt!==n.updated_at)))fail(409,'התקציר השתנה. רעננו לפני הסרה.');
  if(!editorialOnly&&d.expectedUpdatedAt!==n.updated_at)fail(409,'הפריט השתנה. רעננו לפני הסרה.');
  if(!editorialOnly&&d.expectedEditorialAt!==undefined&&(row?.updated_at||null)!==d.expectedEditorialAt)fail(409,'התקציר השתנה. רעננו.');
  const p=JSON.parse(n.payload),at=stamp(n.updated_at);
  // Both the original opening and the editorial override can be displayed;
  // clear both atomically, preserving the title, structure and contributions.
  if(n.kind==='branch'){
   p.summary='';p.agreements=[];p.questions=[];p.status='open';
   if(!editorialOnly)Object.assign(p,{subtitle:'',editorNote:'',arguments:[],references:[],related:[]});
  }else p.intro='';
  const ops=[db.prepare('UPDATE study_nodes SET payload=?,updated_at=?,edited_by=? WHERE id=? AND updated_at=?').bind(JSON.stringify(p),at,user.id,n.id,n.updated_at),
   db.prepare("INSERT INTO study_events(node_id,topic_id,entity_type,entity_id,actor_id,action,before_json,after_json,created_at) VALUES(?,?,'node',?,?,'redact',?,?,?)").bind(n.id,n.topic_id,n.id,user.id,JSON.stringify({payload:JSON.parse(n.payload)}),JSON.stringify({payload:p}),at)];
  if(row){
   ops.push(db.prepare("INSERT INTO study_events(node_id,topic_id,entity_type,entity_id,actor_id,action,before_json,created_at) VALUES(?,?,'editorial',?,?,'delete',?,?)").bind(n.id,n.topic_id,n.id,user.id,JSON.stringify({summary:row.summary,agreements:JSON.parse(row.agreements),questions:JSON.parse(row.questions),status:row.status}),at));
   ops.push(db.prepare('DELETE FROM editorials WHERE branch_id=? AND updated_at=?').bind(n.id,row.updated_at));
  }
  const guard=id(),revisionGuard=db.prepare("INSERT INTO study_order_guards(id,valid) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM study_nodes WHERE id=? AND updated_at=?) AND COALESCE((SELECT updated_at FROM editorials WHERE branch_id=?),'')=? THEN 1 ELSE 0 END").bind(guard,n.id,n.updated_at,n.id,row?.updated_at||'');
  try{await db.batch([revisionGuard,...ops,db.prepare('DELETE FROM study_order_guards WHERE id=?').bind(guard)])}catch(e){if(/CHECK constraint/i.test(e.message))fail(409,'התוכן השתנה. רעננו לפני הסרה.');throw e}
  return json({ok:true});
 }
 if(path==='study/resource'){
  requireUser(user,false,true);
  const old=d.id?await first(db,'SELECT * FROM study_resources WHERE id=?',text(d,'id',160,true)):null;
  if(d.id&&!old)fail(404,'הפריט לא נמצא.');
  const t=await topicMeta(db,old?.topic_id||d.topicId,fail,admin);
  const kind=old?.kind||choice(d.kind,['evidence','comparison']);
  if(!admin&&(kind==='comparison'||d.archived||old?.archived||(old&&old.created_by!==user.id)))fail(403,'אין הרשאת עריכת מקור זה.');
  if(!Number.isInteger(d.rank)||d.rank<0||d.rank>100000||typeof d.archived!=='boolean')fail(400,'סדר או מצב פרסום לא תקין.');
  const p=d.payload;
  if(!p||typeof p!=='object'||Array.isArray(p))fail(400,'חסר תוכן.');
  const branchIds=new Set((await all(db,"SELECT id FROM study_nodes WHERE topic_id=? AND kind='branch' AND NOT EXISTS(SELECT 1 FROM study_branch_merges m WHERE m.source_id=study_nodes.id)",t.id)).map(x=>x.id));
  const refs=(value,max=100)=>{
   if(!Array.isArray(value)||value.length>max||value.some(x=>typeof x!=='string'||!branchIds.has(x)))fail(400,'ההפניות חייבות להיות לענפים בסוגיה זו.');
   return [...new Set(value)];
  };
  const previous=old?JSON.parse(old.payload):{};
  let payload;
  if(kind==='evidence'){
   payload={...previous,id:previous.id||'ev-'+id(),title:text(p,'title',300,true),category:text(p,'category',200,true),source:text(p,'source',8000,true),claim:text(p,'claim',12000),reply:text(p,'reply',12000),state:text(p,'state',2000),quotation:text(p,'quotation',12000),scholar:text(p,'scholar',200),branches:refs(p.branches||[]),book:text(p,'book',300),locator:text(p,'locator',300),sourceUrl:text(p,'sourceUrl',2000),sourceStatus:choice(p.sourceStatus||'unspecified',['unspecified','primary','secondary','interpretation','hypothesis'])};
  if(payload.sourceUrl){let ok=false;try{ok=['http:','https:'].includes(new URL(payload.sourceUrl).protocol)}catch{}if(!ok)fail(400,'קישור המקור אינו תקין.');}
  if(!admin&&(!payload.branches.length||!await first(db,'SELECT n.id FROM study_nodes n WHERE n.id IN ('+payload.branches.map(()=>'?').join(',')+') AND '+active('n')+' LIMIT 1',...payload.branches)))fail(400,'יש לקשר את הראיה לענף פעיל.');
  } else {
   if(t.id!=='bein-hashmashot')fail(400,'מפת השיטות הנוכחית שייכת לסוגיית בין השמשות.');
   if(!Array.isArray(p.rows)||!p.rows.length||p.rows.length>20)fail(400,'מפת השיטות אינה תקינה.');
   payload={intro:text(p,'intro',12000),note:text(p,'note',8000),cross:refs(p.cross||[]),rows:p.rows.map((r,i)=>{
    if(!r||typeof r!=='object'||!Array.isArray(r.cells)||r.cells.length>20||!branchIds.has(r.core))fail(400,'שורה או קישור במפה אינם תקינים.');
    return {key:'method-'+i,model:text(r,'model',200,true),explain:text(r,'explain',8000),question:text(r,'question',8000),core:r.core,cells:r.cells.map(c=>{if(!c||!branchIds.has(c.id))fail(400,'ענף במפה אינו תקין.');return {id:c.id,label:text(c,'label',200,true)}})};
   })};
  }
  if(old&&kind==='evidence'&&!admin){
   const used=await all(db,'SELECT DISTINCT branch_id FROM study_proof_posts WHERE resource_id=?',old.id);
   if(used.some(x=>!payload.branches.includes(x.branch_id)))fail(400,'אי אפשר להסיר הפניה לענף שכבר נכתב בו פלפול.');
  }
  const packed=JSON.stringify(payload);
  if(new TextEncoder().encode(packed).length>55000)fail(413,'התוכן גדול מדי.');
  const rid=old?.id||t.id+':'+(kind==='evidence'?payload.id:'comparison');
  if(old){
   const r=await db.prepare('UPDATE study_resources SET payload=?,rank=?,archived=?,updated_at=?,edited_by=? WHERE id=? AND updated_at=?').bind(packed,d.rank,d.archived?1:0,stamp(old.updated_at),user.id,rid,d.expectedUpdatedAt||'').run();
   if(!r.meta.changes)fail(409,'הפריט השתנה. רעננו לפני שמירה.');
  }else{
   if(d.archived)fail(400,'יש ליצור פריט גלוי תחילה.');
   try{await db.prepare('INSERT INTO study_resources(id,topic_id,kind,payload,rank,updated_at,edited_by,created_by) VALUES(?,?,?,?,?,?,?,?)').bind(rid,t.id,kind,packed,d.rank,stamp(),user.id,user.id).run()}
   catch(e){if(/UNIQUE constraint/i.test(e.message))fail(409,'כבר קיימת מפת שיטות. יש לערוך את הקיימת.');throw e}
  }
  return json({ok:true,id:rid});
 }
 if(path==='study/summaries'){
  const t=await getTopic();let offset=safeNumber(q('offset')??0,0,0,1000000);
  const focus=q('focus');
  if(focus){const found=await first(db,"SELECT * FROM study_summaries WHERE topic_id=? AND id=? AND (?=1 OR hidden=0)",t.id,focus,admin&&q('public')!=='1'?1:0);if(!found)fail(404,'התמצית אינה גלויה.');const earlier=await first(db,"SELECT COUNT(*) AS count FROM study_summaries WHERE topic_id=? AND (?=1 OR hidden=0) AND (created_at<? OR (created_at=? AND id<?))",t.id,admin&&q('public')!=='1'?1:0,found.created_at,found.created_at,found.id);offset=Math.floor(earlier.count/100)*100}
  const rows=await all(db,'SELECT s.*,u.display_name FROM study_summaries s JOIN users u ON u.id=s.user_id WHERE s.topic_id=? AND (?=1 OR s.hidden=0) ORDER BY s.created_at,s.id LIMIT 101 OFFSET ?',t.id,admin&&q('public')!=='1'?1:0,offset);
  const mine=user?await first(db,'SELECT s.*,u.display_name FROM study_summaries s JOIN users u ON u.id=s.user_id WHERE s.topic_id=? AND s.user_id=?',t.id,user.id):null;
  return json({offset,summaries:rows.slice(0,100).map(summaryView),mine:mine&&(!mine.hidden||admin&&q('public')!=='1')?summaryView(mine):null,more:rows.length>100});
 }
 if(path==='study/summary'){
  requireUser(user,false,true);
  const t=await getTopic(d.topicId),body=text(d,'body',20000,true),refs=await validRefs(t.id,d.refs||[]);
  const old=await first(db,'SELECT * FROM study_summaries WHERE topic_id=? AND user_id=?',t.id,user.id);
  if(old){
   if(old.hidden)fail(403,'התמצית הוסרה על ידי מנהל.');
   const r=await db.prepare('UPDATE study_summaries SET body=?,refs=?,updated_at=?,edited_by=? WHERE id=? AND updated_at=? AND hidden=0').bind(body,refs,stamp(old.updated_at),user.id,old.id,d.expectedUpdatedAt??'').run();
   if(!r.meta.changes)fail(409,'התמצית השתנתה. רעננו לפני שמירה.');
  } else {
   if(d.expectedUpdatedAt!=null)fail(409,'התמצית השתנתה.');
   try{const at=stamp();await db.prepare('INSERT INTO study_summaries(id,topic_id,user_id,body,refs,created_at,updated_at,edited_by) VALUES(?,?,?,?,?,?,?,?)').bind(id(),t.id,user.id,body,refs,at,at,user.id).run()}
   catch(e){if(/UNIQUE constraint/i.test(e.message))fail(409,'כבר נכתבה תמצית. רעננו.');throw e}
  }
  return json({ok:true});
 }
 if(path==='study/compare'){
  const t=await getTopic();
  // D1 limits the number of terms in one compound SELECT. Use two small groups.
  const users=await all(db,"SELECT u.id,u.display_name AS name FROM users u WHERE u.id IN (SELECT p.user_id FROM positions p JOIN study_nodes n ON n.id=p.branch_id WHERE n.topic_id=? AND p.hidden=0 AND "+active('n')+" UNION SELECT c.user_id FROM comments c JOIN study_nodes n ON n.id=c.branch_id LEFT JOIN positions p ON p.id=c.target_id WHERE n.topic_id=? AND "+commentVisible('c','p')+" AND "+active('n')+" UNION SELECT user_id FROM study_summaries WHERE topic_id=? AND hidden=0) OR u.id IN (SELECT pp.user_id FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes pn ON pn.id=pp.branch_id WHERE pn.topic_id=? AND "+proofVisible('pp','pr','pn')+" UNION SELECT n.created_by FROM study_nodes n WHERE n.topic_id=? AND "+active('n')+" UNION SELECT r.created_by FROM study_resources r WHERE r.topic_id=? AND r.archived=0) ORDER BY u.display_name,u.id",t.id,t.id,t.id,t.id,t.id,t.id);
  const selected=[...new Set((q('users')||'').split(',').filter(Boolean))];
  if(selected.length===0)return json({users});
  if(selected.length<1||selected.length>6||selected.some(x=>!users.some(u=>u.id===x)))fail(400,'בחרו משתתף אחד עד שישה.');
  const n=q('branchId')?await readNode(db,q('branchId'),'branch',fail):null;
  if(n&&n.topic_id!==t.id)fail(400,'ענף מסוגיה אחרת.');
  const placeholders=selected.map(()=>'?').join(',');
  const scope="n.topic_id=? AND "+active('n')+(n?' AND n.id=?':'');
  const args=n?[t.id,n.id,...selected]:[t.id,...selected];
  const [ps,cs,ss,proofs,nodes,resources]=await Promise.all([
   all(db,'SELECT p.*,u.display_name FROM positions p JOIN study_nodes n ON n.id=p.branch_id JOIN users u ON u.id=p.user_id WHERE '+scope+' AND p.hidden=0 AND p.user_id IN ('+placeholders+') ORDER BY p.created_at,p.id LIMIT 2001',...args),
   all(db,'SELECT c.*,u.display_name FROM comments c JOIN study_nodes n ON n.id=c.branch_id JOIN users u ON u.id=c.user_id LEFT JOIN positions p ON p.id=c.target_id WHERE '+scope+' AND '+commentVisible('c','p')+' AND c.user_id IN ('+placeholders+') ORDER BY c.created_at,c.id LIMIT 2001',...args),
   all(db,'SELECT s.*,u.display_name FROM study_summaries s JOIN users u ON u.id=s.user_id WHERE s.topic_id=? AND s.hidden=0 AND s.user_id IN ('+placeholders+')',t.id,...selected),
   all(db,'SELECT pp.*,u.display_name,pr.payload AS resource_payload FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes n ON n.id=pp.branch_id JOIN users u ON u.id=pp.user_id WHERE '+scope+' AND '+proofVisible('pp','pr','n')+' AND pp.user_id IN ('+placeholders+') ORDER BY pp.created_at,pp.id LIMIT 2001',...args),
   all(db,'SELECT n.*,u.display_name AS creator FROM study_nodes n LEFT JOIN users u ON u.id=n.created_by WHERE '+scope+' AND n.created_by IN ('+placeholders+') ORDER BY n.rank LIMIT 2001',...args),
   all(db,"SELECT r.*,u.display_name AS creator FROM study_resources r LEFT JOIN users u ON u.id=r.created_by WHERE r.topic_id=? AND r.archived=0 AND r.kind='evidence' AND r.created_by IN ("+placeholders+") ORDER BY r.rank LIMIT 2001",t.id,...selected)
  ]);
  return json({users,positions:ps.slice(0,2000).map(posView),comments:cs.slice(0,2000).map(commentView),summaries:ss.map(summaryView),proofs:proofs.slice(0,2000).map(proofView),authoredNodes:nodes.slice(0,2000).map(nodeView),authoredResources:resources.slice(0,2000).map(r=>({id:r.id,userId:r.created_by,payload:JSON.parse(r.payload)})),limited:[ps,cs,proofs,nodes,resources].some(x=>x.length>2000)});
 }
 if(path==='study/delete'){
  requireUser(user,false,true);
  const type=choice(d.type,['position','comment','summary','proof']),table=type==='proof'?'study_proof_posts':entityTables[type],eid=text(d,'id',80,true);
  const row=await first(db,'SELECT * FROM '+table+' WHERE id=?',eid);
  if(!row)fail(404,'הפריט לא נמצא.');
  if(!admin&&row.user_id!==user.id)fail(403,'אין הרשאה למחוק דברי משתתף אחר.');
  if(d.expectedUpdatedAt!==(row.updated_at||row.created_at))fail(409,'הפריט השתנה. רעננו לפני מחיקה.');
  const node=await readNode(db,row.branch_id||row.topic_id,null,fail,admin);
  const ops=[];
  // Decide before detaching replies; historical replies count even if later removed.
  const created=await first(db,"SELECT MIN(created_at) AS at FROM study_events WHERE entity_type=? AND entity_id=? AND action='create'",type,eid);
  const at=stamp(),firstAt=Date.parse(row.created_at||created?.at||row.updated_at);
  let answered=false;
  if(type==='position')answered=!!await first(db,"SELECT 1 FROM comments WHERE target_id=? AND user_id<>? UNION ALL SELECT 1 FROM study_events WHERE entity_type='comment' AND author_id<>? AND (json_extract(before_json,'$.target_id')=? OR json_extract(after_json,'$.target_id')=?) LIMIT 1",eid,row.user_id,row.user_id,eid,eid);
  if(type==='comment')answered=!!await first(db,"SELECT 1 FROM comments WHERE reply_to=? AND user_id<>? UNION ALL SELECT 1 FROM study_events WHERE entity_type='comment' AND author_id<>? AND (json_extract(before_json,'$.reply_to')=? OR json_extract(after_json,'$.reply_to')=?) LIMIT 1",eid,row.user_id,row.user_id,eid,eid);
  if(type==='proof')answered=!!await first(db,"SELECT 1 FROM study_proof_posts WHERE parent_id=? AND user_id<>? UNION ALL SELECT 1 FROM study_events WHERE entity_type='proof' AND node_id=? AND target_user_id=? AND actor_id<>? AND created_at>=? LIMIT 1",eid,row.user_id,node.id,row.user_id,row.user_id,new Date(firstAt).toISOString());
  const moderator=admin&&(row.user_id!==user.id||d.asModerator===true);
  const action=!moderator&&(answered||!Number.isFinite(firstAt)||Date.now()-firstAt>=1800000)?'author-delete':'delete';
  const snapshot=type==='position'?{side:row.side,thesis:row.thesis,evidence:row.evidence,rebuttal:row.rebuttal,sources:JSON.parse(row.sources),status:row.status}:type==='summary'?{body:row.body,refs:JSON.parse(row.refs)}:type==='comment'?{text:row.text,quotation:row.quotation,target_id:row.target_id,reply_to:row.reply_to}:{resourceId:row.resource_id,body:row.body,kind:row.kind,quotation:row.quotation,parent_id:row.parent_id};
  if(type==='position'){
   ops.push(db.prepare("UPDATE comments SET target_id=NULL,quotation=CASE WHEN reply_to IS NULL THEN '' ELSE quotation END WHERE target_id=?").bind(eid));
   ops.push(db.prepare('DELETE FROM position_history WHERE position_id=?').bind(eid));
  }else if(type==='comment'){
   ops.push(db.prepare("UPDATE comments SET ancestry=replace(ancestry,?, '/') WHERE branch_id=? AND instr(ancestry,?)>0").bind('/'+eid+'/',row.branch_id,'/'+eid+'/'));
   ops.push(db.prepare("UPDATE comments SET reply_to=?,quotation='' WHERE reply_to=?").bind(row.reply_to||null,eid));
  }else if(type==='proof'){
   ops.push(db.prepare("UPDATE study_proof_posts SET ancestry=replace(ancestry,?, '/'),depth=depth-1 WHERE resource_id=? AND instr(ancestry,?)>0").bind('/'+eid+'/',row.resource_id,'/'+eid+'/'));
   ops.push(db.prepare("UPDATE study_proof_posts SET parent_id=?,quotation='' WHERE parent_id=?").bind(row.parent_id||null,eid));
  }
  ops.push(db.prepare("INSERT INTO study_events(node_id,topic_id,entity_type,entity_id,actor_id,author_id,action,before_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(node.id,node.topic_id,type,eid,user.id,row.user_id,action,JSON.stringify(snapshot),at));
  ops.push(db.prepare('DELETE FROM '+table+' WHERE id=?').bind(eid));
  await guardedContent(db,{table,row,revision:d.expectedUpdatedAt,guard:id(),ops,fail});
  return json({ok:true});
 }
 if(path==='study/edit'){
  requireUser(user,false,true);
  const type=choice(d.type,Object.keys(entityTables)),table=entityTables[type],eid=text(d,'id',80,true);
  const old=await first(db,'SELECT * FROM '+table+' WHERE id=?',eid);
  if(!old)fail(404,'הפריט לא נמצא.');
  await readNode(db,old.branch_id||old.topic_id,null,fail,admin);
  if(!admin&&(old.user_id!==user.id||old.hidden))fail(403,'אין הרשאת עריכה.');
  if(type==='comment'&&!admin&&!await first(db,'SELECT c.id FROM comments c LEFT JOIN positions p ON p.id=c.target_id WHERE c.id=? AND '+commentVisible('c','p'),old.id))fail(404,'התגובה אינה גלויה.');
  const at=stamp(old.updated_at||old.created_at);
  if(d.redact===true&&!admin)fail(403,'הסרת נוסח מההיסטוריה הציבורית מותרת למנהל בלבד.');
  const redact=admin&&d.hidden===undefined&&(old.user_id!==user.id||d.redact===true);
  let sets,args;
  if(d.hidden!==undefined){
   requireUser(user,true,true);
   if(typeof d.hidden!=='boolean')fail(400,'מצב פרסום לא תקין.');
   sets='hidden=?';args=[d.hidden?1:0];
  }else if(type==='comment'){sets='text=?';args=[text(d,'text',6000,true)];if(d.quotation!==undefined){const quote=text(d,'quotation',4000);if(!admin||!String(old.quotation||'').includes(quote))fail(403,'ניתן להסיר מן הציטוט בלבד.');sets+=',quotation=?';args.push(quote)}}
  else if(type==='summary'){sets='body=?,refs=?';args=[text(d,'body',20000,true),await validRefs(old.topic_id,d.refs||[])]}
  else{
   const n=await branchMeta(db,old.branch_id,fail,true);
   const sides=Object.keys(JSON.parse(n.payload).sides||{pro:1,con:1,other:1});
   sets='side=?,thesis=?,evidence=?,rebuttal=?,sources=?,status=?';
   args=[choice(d.side,sides),text(d,'thesis',5000,true),text(d,'evidence',12000),text(d,'rebuttal',12000),JSON.stringify(list(d,'sources')),choice(d.status,['open','partial','agreed','withdrawn'])];
  }
  const revision=type==='comment'?'COALESCE(updated_at,created_at)':'updated_at';
  const update=db.prepare('UPDATE '+table+' SET '+sets+',updated_at=?,edited_by=? WHERE id=? AND '+revision+'=?').bind(...args,at,user.id,eid,d.expectedUpdatedAt??'');
  if(redact){if(d.hidden!==undefined)fail(400,'אין לשלב הסרה ועריכה.');const ops=[update,redactionEvent(db,old,type,user.id,at)];
   if(type==='position')ops.push(db.prepare("UPDATE comments SET quotation='' WHERE target_id=? AND reply_to IS NULL AND quotation<>'' AND instr(?,quotation)=0 AND instr(?,quotation)=0 AND instr(?,quotation)=0").bind(eid,args[1],args[2],args[3]));
   if(type==='comment')ops.push(db.prepare("UPDATE comments SET quotation='' WHERE reply_to=? AND quotation<>'' AND instr(?,quotation)=0").bind(eid,args[0]));
   await guardedContent(db,{table,row:old,revision:d.expectedUpdatedAt??'',guard:id(),ops,fail});return json({ok:true});}
  const r=await update.run();
  if(!r.meta.changes)fail(409,'הפריט השתנה. רעננו לפני עריכה.');
  return json({ok:true});
 }
 if(path==='study/history'||path==='study/restore-version'){
  const restoring=path==='study/restore-version',privateHistory=admin&&(restoring?d.private===true:q('private')==='1');
  if(restoring)requireUser(user,false,true);
  const type=choice(restoring?d.type:q('type'),['position','comment','summary','editorial','node','resource','proof']),eid=restoring?text(d,'id',160,true):q('id');
  if(!restoring&&!privateHistory){
   const tomb=await first(db,"SELECT e.*,n.archived FROM study_events e JOIN study_nodes n ON n.id=e.node_id WHERE e.entity_type=? AND e.entity_id=? AND e.action='author-delete' AND ("+active('n')+" OR (e.entity_type='node' AND n.kind='branch' AND NOT EXISTS(SELECT 1 FROM study_nodes a WHERE a.id IN (n.parent_id,n.topic_id) AND a.archived=1))) AND e.id>COALESCE((SELECT MAX(x.id) FROM study_events x WHERE x.entity_type=e.entity_type AND x.entity_id=e.entity_id AND x.action IN ('hide','restore','redact','delete')),0) ORDER BY e.id DESC LIMIT 1",type,eid);
   if(tomb){
    const before=safeNumber(q('before')??Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,1,Number.MAX_SAFE_INTEGER);
    const rows=await all(db,"SELECT e.*,u.display_name AS actor FROM study_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.entity_type=? AND e.entity_id=? AND e.id<? AND e.action NOT IN ('hide','restore','redact','delete') AND e.id>COALESCE((SELECT MAX(x.id) FROM study_events x WHERE x.entity_type=e.entity_type AND x.entity_id=e.entity_id AND x.action IN ('hide','restore','redact','delete')),0) ORDER BY e.id DESC LIMIT 51",type,eid,before);
    const safe=raw=>{if(!raw)return null;const v=JSON.parse(raw);if(['comment','proof'].includes(type)){delete v.quotation;delete v.target_id;delete v.reply_to;delete v.parent_id}return v};
    return json({canRestore:false,revision:null,versions:rows.slice(0,50).map(e=>({id:e.id,action:e.action,date:e.created_at,actor:e.actor||'עורך',before:safe(e.before_json),after:safe(e.after_json)})),more:rows.length>50});
   }
  }
  let item,canRestore=false;
  if(type==='proof'){item=await first(db,'SELECT pp.* FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes pn ON pn.id=pp.branch_id WHERE pp.id=? '+(privateHistory?'':'AND '+proofVisible('pp','pr','pn')),eid);if(!item)fail(404,'הפריט לא נמצא.');canRestore=admin||item.user_id===user?.id}
  else if(type==='resource'){item=await first(db,'SELECT * FROM study_resources WHERE id=?',eid);if(!item||(!privateHistory&&item.archived))fail(404,'הפריט לא נמצא.');await topicMeta(db,item.topic_id,fail,privateHistory);canRestore=admin||item.kind==='evidence'&&item.created_by===user?.id}
  else if(type==='node'){item=await readNode(db,eid,null,fail,privateHistory);const founder=await topicMeta(db,item.topic_id,fail,privateHistory);canRestore=admin||item.created_by===user?.id||founder.created_by===user?.id}
  else if(type==='editorial'){await readNode(db,eid,'branch',fail,privateHistory);item=await first(db,'SELECT * FROM editorials WHERE branch_id=?',eid);canRestore=admin}
  else{
   item=await first(db,'SELECT * FROM '+entityTables[type]+' WHERE id=?',eid);
   if(!item||(!privateHistory&&item.hidden))fail(404,'הפריט לא נמצא.');
   await readNode(db,item.branch_id||item.topic_id,null,fail,privateHistory);
   if(type==='comment'&&!privateHistory&&!await first(db,'SELECT c.id FROM comments c LEFT JOIN positions p ON p.id=c.target_id WHERE c.id=? AND '+commentVisible('c','p'),item.id))fail(404,'הפריט לא נמצא.');
   canRestore=admin||item.user_id===user?.id;
  }
  canRestore=!!(user&&user.status==='approved'&&user.email_verified_at&&item&&canRestore);
  const revision=item?.updated_at||item?.created_at||null;
  // A version restore is a new recorded edit, not a change to authorship,
  // visibility, rank, or parent. It uses the same validation as ordinary editing.
  if(restoring){
   if(!canRestore)fail(403,'אין הרשאת שחזור.');
   if(!Number.isSafeInteger(d.versionId)||!['before','after'].includes(d.which)||d.expectedUpdatedAt!==revision)fail(409,'הפריט השתנה. פתחו שוב את ההיסטוריה.');
   const event=await first(db,"SELECT * FROM study_events WHERE entity_type=? AND entity_id=? AND id=? "+(privateHistory?"":"AND action NOT IN ('hide','restore','redact','delete') AND id>COALESCE((SELECT MAX(x.id) FROM study_events x WHERE x.entity_type=? AND x.entity_id=? AND x.action IN ('hide','restore','redact','delete')),0)"),...([type,eid,d.versionId].concat(privateHistory?[]:[type,eid])));
   const raw=event?.[d.which+'_json'];if(!raw)fail(404,'הגרסה לא נמצאה.');
   const v=JSON.parse(raw),next={type,id:eid,expectedUpdatedAt:revision};
   const call=(path,d)=>studyApi(path,{db,user,d,url,env,h});
   if(type==='position')return call('study/edit',{...next,side:v.side,thesis:v.thesis,evidence:v.evidence,rebuttal:v.rebuttal,sources:v.sources,status:v.status});
   if(type==='comment')return call('study/edit',{...next,text:v.text});
   if(type==='summary')return call('study/edit',{...next,body:v.body,refs:v.refs});
   if(type==='proof')return call('community/edit-reply',{...next,body:v.body,kind:v.kind});
   if(type==='resource')return call('study/resource',{...next,topicId:item.topic_id,kind:item.kind,payload:v.payload,rank:item.rank,archived:!!item.archived});
   if(type==='node')return call('study/structure',{...next,kind:item.kind,parentId:item.parent_id,payload:v.payload,rank:item.rank,archived:!!item.archived});
   const r=await db.prepare('UPDATE editorials SET summary=?,agreements=?,questions=?,status=?,updated_at=?,edited_by=? WHERE branch_id=? AND updated_at=?').bind(text(v,'summary',8000,true),JSON.stringify(list(v,'agreements',8000)),JSON.stringify(list(v,'questions',8000)),choice(v.status,['open','disputed','agreed']),stamp(revision),user.id,eid,revision).run();
   if(!r.meta.changes)fail(409,'הפריט השתנה.');return json({ok:true});
  }
  const before=safeNumber(q('before')??Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,1,Number.MAX_SAFE_INTEGER);
  const snapshot=raw=>{if(!raw)return null;const v=JSON.parse(raw);if(!privateHistory&&['comment','proof'].includes(type)){if(v.quotation!==item?.quotation)delete v.quotation;delete v.target_id;delete v.reply_to;delete v.parent_id}return v};
  const rows=await all(db,"SELECT e.*,u.display_name AS actor FROM study_events e LEFT JOIN users u ON u.id=e.actor_id WHERE entity_type=? AND entity_id=? AND e.id<? "+(privateHistory?"":" AND action NOT IN ('hide','restore','redact','delete') AND e.id>COALESCE((SELECT MAX(x.id) FROM study_events x WHERE x.entity_type=e.entity_type AND x.entity_id=e.entity_id AND x.action IN ('hide','restore','redact','delete')),0)")+" ORDER BY e.id DESC LIMIT 51",type,eid,before);
  return json({canRestore,revision,versions:rows.slice(0,50).map(e=>({id:e.id,action:e.action,date:e.created_at,actor:e.actor||'עורך',before:snapshot(e.before_json),after:snapshot(e.after_json)})),more:rows.length>50});
 }
 if(path==='study/activity'){
  const n=await readNode(db,q('nodeId'),null,fail,admin),before=safeNumber(q('before')??Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,1,Number.MAX_SAFE_INTEGER);
  const scope=n.kind==='topic'?'e.topic_id=?':n.kind==='chapter'?'(e.node_id=? OR n.parent_id=?)':'e.node_id=?';
  const args=n.kind==='chapter'?[n.id,n.id]:[n.id];
  const rows=await all(db,eventSelect+' WHERE '+scope+' AND e.id<? '+(' AND '+publicEvent)+' ORDER BY e.id DESC LIMIT 101',...args,before);
  return json({events:rows.slice(0,100).map(eventView),more:rows.length>100});
 }
 if(path==='study/progress'){
  const t=await getTopic(),uid=user?.id||null;
  const [branches,authors,proofAuthors,evidence,events,sourceEvents,seen]=await Promise.all([
   all(db,"SELECT n.id,n.parent_id AS chapter_id FROM study_nodes n WHERE n.topic_id=? AND n.kind='branch' AND "+active('n'),t.id),
   all(db,"SELECT n.id AS branch_id,p.user_id FROM positions p JOIN study_nodes n ON n.id=p.branch_id WHERE n.topic_id=? AND p.hidden=0 AND "+active('n')+" UNION SELECT n.id AS branch_id,c.user_id FROM comments c JOIN study_nodes n ON n.id=c.branch_id LEFT JOIN positions p ON p.id=c.target_id WHERE n.topic_id=? AND "+commentVisible('c','p')+" AND "+active('n'),t.id,t.id),
   all(db,"SELECT DISTINCT n.id AS branch_id,pp.user_id FROM study_proof_posts pp JOIN study_nodes n ON n.id=pp.branch_id JOIN study_resources pr ON pr.id=pp.resource_id WHERE n.topic_id=? AND "+proofVisible('pp','pr','n'),t.id),
   all(db,"SELECT j.value AS branch_id,COUNT(*) AS count FROM study_resources r JOIN json_each(r.payload,'$.branches') j JOIN study_nodes n ON n.id=j.value WHERE r.topic_id=? AND r.kind='evidence' AND r.archived=0 AND "+active('n')+" GROUP BY j.value",t.id),
   all(db,"SELECT e.node_id,MAX(e.id) AS cursor,MAX(e.created_at) AS latest FROM study_events e JOIN study_nodes n ON n.id=e.node_id WHERE n.topic_id=? AND n.kind='branch' AND e.action<>'hide' AND "+publicEvent+" GROUP BY e.node_id",t.id),
   all(db,"SELECT j.value AS node_id,MAX(e.id) AS cursor,MAX(e.created_at) AS latest FROM study_events e JOIN study_resources r ON r.id=e.entity_id JOIN json_each(r.payload,'$.branches') j JOIN study_nodes n ON n.id=j.value WHERE r.topic_id=? AND e.entity_type='resource' AND e.action NOT IN ('hide','restore','redact','delete') AND e.id>COALESCE((SELECT MAX(x.id) FROM study_events x WHERE x.entity_type=e.entity_type AND x.entity_id=e.entity_id AND x.action IN ('hide','restore','redact','delete')),0) AND r.archived=0 AND "+active('n')+" GROUP BY j.value",t.id),
   uid?all(db,"SELECT v.branch_id,v.cursor FROM study_branch_seen v JOIN study_nodes n ON n.id=v.branch_id WHERE v.user_id=? AND n.topic_id=?",uid,t.id):Promise.resolve([])
  ]);
  const byId=new Map(branches.map(b=>[b.id,{id:b.id,chapterId:b.chapter_id,users:new Set(),evidence:0,cursor:0,latest:null,seen:0,visited:false}]));
  for(const r of [...authors,...proofAuthors])byId.get(r.branch_id)?.users.add(r.user_id);
  for(const r of evidence){const b=byId.get(r.branch_id);if(b)b.evidence=r.count}
  for(const r of [...events,...sourceEvents]){const b=byId.get(r.node_id);if(b&&r.cursor>b.cursor){b.cursor=r.cursor;b.latest=r.latest}}
  for(const r of seen){const b=byId.get(r.branch_id);if(b){b.seen=r.cursor;b.visited=true}}
  return json({branches:[...byId.values()].map(({users,...b})=>({...b,writers:users.size,unread:!!uid&&b.cursor>b.seen}))});
 }
 if(path==='study/visit'){
  requireUser(user);
  const n=await readNode(db,d.branchId,'branch',fail);
  if(!Number.isSafeInteger(d.cursor)||d.cursor<0)fail(400,'ערך לא תקין.');
  const max=await maxEvent(db);
  await db.prepare('INSERT INTO study_branch_seen(user_id,branch_id,cursor) VALUES(?,?,?) ON CONFLICT(user_id,branch_id) DO UPDATE SET cursor=MAX(cursor,excluded.cursor)').bind(user.id,n.id,Math.min(d.cursor,max)).run();
  return json({ok:true});
 }
 if(path==='study/report'){
  requireUser(user,false,true);
  const type=choice(d.type,['node','resource','position','comment','summary','proof','site']),eid=text(d,'id',160,true),reason=text(d,'reason',2000,true);
  let nodeId;
  if(type==='site'){if(eid!=='site')fail(400,'פנייה לא תקינה.');const t=await first(db,"SELECT id FROM study_nodes WHERE kind='topic' AND archived=0 ORDER BY rank,id LIMIT 1");if(!t)fail(404,'אין סוגיה פעילה.');nodeId=t.id;}
  else if(type==='node'){nodeId=(await readNode(db,eid,null,fail)).id}
  else if(type==='resource'){
   const r=await first(db,"SELECT * FROM study_resources WHERE id=? AND archived=0 AND kind='evidence'",eid);if(!r)fail(404,'הפריט אינו גלוי.');nodeId=(await topicMeta(db,r.topic_id,fail)).id;
  }else if(type==='proof'){
   const r=await first(db,'SELECT pp.branch_id FROM study_proof_posts pp JOIN study_resources pr ON pr.id=pp.resource_id JOIN study_nodes n ON n.id=pp.branch_id WHERE pp.id=? AND '+proofVisible('pp','pr','n'),eid);if(!r)fail(404,'הפריט אינו גלוי.');nodeId=r.branch_id;
  }else{
   const item=await first(db,'SELECT * FROM '+entityTables[type]+' WHERE id=? AND hidden=0',eid);if(!item)fail(404,'הפריט אינו גלוי.');
   if(type==='comment'&&!await first(db,'SELECT c.id FROM comments c LEFT JOIN positions p ON p.id=c.target_id WHERE c.id=? AND '+commentVisible('c','p'),eid))fail(404,'הפריט אינו גלוי.');
   nodeId=(await readNode(db,item.branch_id||item.topic_id,null,fail)).id;
  }
  try{await db.prepare("INSERT INTO study_reports(id,reporter_id,node_id,entity_type,entity_id,reason,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'open',?,?)").bind(id(),user.id,nodeId,type,eid,reason,stamp(),stamp()).run()}
  catch(e){if(/UNIQUE constraint/i.test(e.message))fail(409,'כבר קיימת פנייה על פריט זה.');throw e}
  return json({ok:true});
 }
 if(path==='study/reports'){
  requireUser(user,true,true);
  const status=q('status')||'open',offset=Number(q('offset')||0);if(!['open','closed','all'].includes(status)||!Number.isSafeInteger(offset)||offset<0||offset>1000000)fail(400,'ערך לא תקין.');
  const rows=await all(db,"SELECT r.*,u.display_name AS reporter,n.topic_id,json_extract(n.payload,'$.title') AS title,v.display_name AS reviewer,assignee.display_name AS assignee FROM study_reports r JOIN users u ON u.id=r.reporter_id JOIN study_nodes n ON n.id=r.node_id LEFT JOIN users v ON v.id=r.reviewed_by LEFT JOIN users assignee ON assignee.id=r.assigned_to WHERE (?='all' OR r.status=?) ORDER BY r.created_at DESC,r.id LIMIT 101 OFFSET ?",status,status,offset);
  const totals=await all(db,'SELECT status,COUNT(*) AS count FROM study_reports GROUP BY status');
  const admins=await all(db,"SELECT id,display_name AS name FROM users WHERE role='admin' AND status='approved' AND email_verified_at IS NOT NULL ORDER BY display_name");
  return json({reports:rows.slice(0,100),more:rows.length>100,totals,admins});
 }
 if(path==='study/report-review'){
  requireUser(user,true,true);
  const rid=text(d,'id',80,true),status=choice(d.status,['open','closed']),note=text(d,'note',2000);
  const r=await db.prepare('UPDATE study_reports SET status=?,review_note=?,reviewed_by=?,updated_at=? WHERE id=? AND updated_at=?').bind(status,note,user.id,stamp(d.expectedUpdatedAt),rid,d.expectedUpdatedAt||'').run();
  if(!r.meta.changes)fail(409,'הפנייה השתנתה. רעננו.');
  return json({ok:true});
 }
 if(path==='study/watches'){
  requireUser(user);
  return json({watches:await all(db,'SELECT topic_id AS topicId,level,email FROM study_watches WHERE user_id=?',user.id)});
 }
 if(path==='study/watch'){
  requireUser(user,false,true);
  const t=await getTopic(d.topicId);
  if(!Number.isInteger(d.level)||d.level<0||d.level>3||typeof d.email!=='boolean')fail(400,'הגדרת מעקב לא תקינה.');
  if(d.email&&(!user.email_verified_at||!user.email))fail(400,'נדרש מייל מאומת.');
  const cursor=await maxEvent(db),email=d.level>0&&d.email?1:0;
  await db.batch([
   db.prepare('INSERT INTO study_watches(user_id,topic_id,level,email,since_id,read_id,email_cursor) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,topic_id) DO UPDATE SET level=excluded.level,email=excluded.email,since_id=CASE WHEN study_watches.level=0 THEN excluded.since_id ELSE study_watches.since_id END,read_id=CASE WHEN study_watches.level=0 THEN excluded.read_id ELSE study_watches.read_id END,email_cursor=CASE WHEN study_watches.email=0 OR excluded.email=0 THEN excluded.email_cursor ELSE study_watches.email_cursor END').bind(user.id,t.id,d.level,email,cursor,cursor,cursor),
   db.prepare("DELETE FROM mail_outbox WHERE id LIKE ?").bind('study:'+user.id+':'+t.id+':%')
  ]);
  return json({ok:true});
 }
 if(path==='study/inbox'){
  requireUser(user);
  const before=safeNumber(q('before')??Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER,1,Number.MAX_SAFE_INTEGER);
  const join=" CROSS JOIN (SELECT ? AS uid) v LEFT JOIN study_watches w ON w.topic_id=e.topic_id AND w.user_id=v.uid ";
  const topicMatch="(w.level>0 AND e.id>w.since_id AND "+qualifying+")";
  const fineMatch=unread=>"EXISTS(SELECT 1 FROM study_item_watches f WHERE f.user_id=v.uid AND e.id>f.since_id "+(unread?"AND e.id>f.read_id ":"")+"AND "+fineMatches+")";
  const visible="(e.actor_id IS NULL OR e.actor_id<>v.uid) AND "+eventVisible;
  const condition=visible+" AND ("+topicMatch+" OR "+fineMatch(false)+")";
  const unread=visible+" AND (("+topicMatch+" AND e.id>w.read_id) OR "+fineMatch(true)+")";
  const select=eventSelect.replace(" FROM study_events e",", CASE WHEN ("+topicMatch+" AND e.id>w.read_id) OR "+fineMatch(true)+" THEN 1 ELSE 0 END AS unread FROM study_events e");
  const [rows,count]=await Promise.all([
   all(db,select+join+' WHERE '+condition+' AND e.id<? ORDER BY e.id DESC LIMIT 101',user.id,before),
   first(db,'SELECT COUNT(*) AS count FROM study_events e JOIN study_nodes n ON n.id=e.node_id '+join+' WHERE '+unread,user.id)
  ]);
  return json({events:rows.slice(0,100).map(e=>({...eventView(e),unread:!!e.unread})),unread:count.count,more:rows.length>100});
 }
 if(path==='study/read'){
  requireUser(user);
  if(!Number.isSafeInteger(d.through)||d.through<0)fail(400,'ערך לא תקין.');
  const cursor=Math.min(d.through,await maxEvent(db));
  await db.batch([db.prepare('UPDATE study_watches SET read_id=MAX(read_id,?) WHERE user_id=?').bind(cursor,user.id),db.prepare('UPDATE study_item_watches SET read_id=MAX(read_id,?) WHERE user_id=?').bind(cursor,user.id)]);
  return json({ok:true});
 }
 fail(404,'הפעולה לא נמצאה.');
}

// Email is explicitly opt-in. The existing cron and outbox deliver a compact
// digest rather than sending one separate email per edit.
export async function queueStudyMail(db,env){
 let origin;try{origin=checkMail(env).origin}catch{return}
 const at=Math.floor(Date.now()/1000),max=await maxEvent(db);
 const watches=await all(db,"SELECT w.*,u.email AS recipient,n.payload FROM study_watches w JOIN users u ON u.id=w.user_id JOIN study_nodes n ON n.id=w.topic_id WHERE w.email=1 AND w.level>0 AND w.email_cursor<? AND u.status='approved' AND u.email_verified_at IS NOT NULL AND u.email IS NOT NULL AND n.archived=0 ORDER BY w.checked_at,w.user_id,w.topic_id LIMIT 40",max);
 for(const w of watches){
  const count=await first(db,"SELECT COUNT(*) AS count FROM study_events e JOIN study_nodes n ON n.id=e.node_id JOIN study_watches w ON w.topic_id=e.topic_id WHERE w.user_id=? AND w.topic_id=? AND w.email=1 AND w.level>0 AND e.id>w.email_cursor AND e.id<=? AND (e.actor_id IS NULL OR e.actor_id<>w.user_id) AND "+qualifying+" AND "+eventVisible,w.user_id,w.topic_id,max);
  const statements=[];
  if(count.count){
   const title=JSON.parse(w.payload).title;
   statements.push(db.prepare("INSERT OR IGNORE INTO mail_outbox(id,recipient,subject,body,next_attempt_at) SELECT ?,u.email,?,?,? FROM study_watches w JOIN users u ON u.id=w.user_id WHERE w.user_id=? AND w.topic_id=? AND w.email=1 AND w.level>0 AND w.email_cursor=? AND u.email=? AND u.email_verified_at IS NOT NULL AND u.status='approved'").bind('study:'+w.user_id+':'+w.topic_id+':'+max,'עדכונים — '+title,'יש '+count.count+' עדכונים בסוגיה '+title+'.\n'+origin+'/#'+w.topic_id+'\n\nאפשר לשנות את דרגת המעקב או להפסיק הודעות מייל בכפתור מעקב באתר.',at,w.user_id,w.topic_id,w.email_cursor,w.recipient));
  }
  statements.push(db.prepare('UPDATE study_watches SET email_cursor=?,checked_at=? WHERE user_id=? AND topic_id=? AND email=1 AND email_cursor=?').bind(max,at,w.user_id,w.topic_id,w.email_cursor));
  await db.batch(statements);
 }
}
