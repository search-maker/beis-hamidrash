// Deliberately refuse ambiguous author or side conflicts. A merge must never
// silently choose one writer's position, change its meaning, or discard text.
export const mergeRoutes={'study/merge-preview':'GET','study/merge':'POST','study/merge-origins':'GET'};
const first=(db,s,...a)=>db.prepare(s).bind(...a).first();
const all=(db,s,...a)=>db.prepare(s).bind(...a).all().then(r=>r.results);
const active=n=>n+".archived=0 AND NOT EXISTS(SELECT 1 FROM study_nodes a WHERE a.id IN ("+n+".parent_id,"+n+".topic_id) AND a.archived=1)";
const sides=n=>{const p=JSON.parse(n.payload);return ['pro','con','other'].map(k=>p.sides?.[k]||({pro:'צד א׳',con:'צד ב׳',other:'צד נוסף'})[k])};
const effectiveMode=(n,topicMode)=>{const mode=JSON.parse(n.payload).discussionMode;return ['open','debate'].includes(mode)?mode:topicMode};
const modeSql=alias=>"CASE WHEN json_extract("+alias+".payload,'$.discussionMode') IN ('open','debate') THEN json_extract("+alias+".payload,'$.discussionMode') ELSE COALESCE((SELECT json_extract(payload,'$.discussionMode') FROM study_nodes WHERE id="+alias+".topic_id),'debate') END";
const sameMode=modeSql('s')+'='+modeSql('t');
const sameSides="COALESCE(json_extract(s.payload,'$.sides.pro'),'צד א׳')=COALESCE(json_extract(t.payload,'$.sides.pro'),'צד א׳') AND COALESCE(json_extract(s.payload,'$.sides.con'),'צד ב׳')=COALESCE(json_extract(t.payload,'$.sides.con'),'צד ב׳') AND COALESCE(json_extract(s.payload,'$.sides.other'),'צד נוסף')=COALESCE(json_extract(t.payload,'$.sides.other'),'צד נוסף')";
const positionConflicts="SELECT a.user_id FROM positions a JOIN positions b ON b.user_id=a.user_id WHERE a.branch_id=? AND b.branch_id=?";
const commentConflicts="SELECT a.user_id FROM comments a JOIN comments b ON b.user_id=a.user_id WHERE a.branch_id=? AND b.branch_id=? AND a.target_id IS NULL AND a.reply_to IS NULL AND b.target_id IS NULL AND b.reply_to IS NULL";
export async function mergeApi(path,{db,user,d,url,h,readNode}){
 const {fail,json,requireUser,text,id}=h;
 if(path==='study/merge-origins'){
  const b=await readNode(db,url.searchParams.get('branchId'),'branch',fail);
  const rows=await all(db,"SELECT m.source_id,m.created_at,n.payload,e.summary AS editor_summary,e.agreements,e.questions,e.status FROM study_branch_merges m JOIN study_nodes n ON n.id=m.source_id LEFT JOIN editorials e ON e.branch_id=n.id WHERE m.target_id=? ORDER BY m.created_at,m.source_id LIMIT 101",b.id);
  return json({origins:rows.slice(0,100).map(r=>({id:r.source_id,date:r.created_at,payload:JSON.parse(r.payload),editorial:r.editor_summary!==null?{summary:r.editor_summary,agreements:JSON.parse(r.agreements),questions:JSON.parse(r.questions),status:r.status}:null})),more:rows.length>100});
 }
 requireUser(user,true,true);if(!user.email_verified_at)fail(403,'יש לאמת את כתובת המייל.');
 const preview=path==='study/merge-preview',source=preview?url.searchParams.get('sourceId'):text(d,'sourceId',80,true),target=preview?url.searchParams.get('targetId'):text(d,'targetId',80,true);
 const a=await readNode(db,source,'branch',fail),b=await readNode(db,target,'branch',fail);
 if(a.id===b.id||a.topic_id!==b.topic_id)fail(400,'יש לבחור שני ענפים שונים באותה סוגיה.');
 const [stats,duplicates,notes]=await Promise.all([
  first(db,"SELECT (SELECT COUNT(*) FROM positions WHERE branch_id=?) AS positions,(SELECT COUNT(*) FROM comments WHERE branch_id=?) AS comments,(SELECT COUNT(*) FROM study_proof_posts WHERE branch_id=?) AS proofs,(SELECT COUNT(*) FROM study_resources r JOIN json_each(r.payload,'$.branches') j WHERE r.topic_id=? AND j.value=?) AS resources,(SELECT COUNT(*) FROM study_summaries s JOIN json_each(s.refs) j WHERE s.topic_id=? AND j.value=?) AS summaries,(SELECT COUNT(*) FROM study_branch_merges WHERE target_id=?) AS origins",a.id,a.id,a.id,a.topic_id,a.id,a.topic_id,a.id,a.id),
  all(db,'SELECT DISTINCT u.display_name FROM users u JOIN ('+positionConflicts+') x ON x.user_id=u.id ORDER BY u.display_name LIMIT 51',a.id,b.id),
  all(db,'SELECT DISTINCT u.display_name FROM users u JOIN ('+commentConflicts+') x ON x.user_id=u.id ORDER BY u.display_name LIMIT 51',a.id,b.id)
 ]);
 const topicMode=JSON.parse((await first(db,'SELECT payload FROM study_nodes WHERE id=?',a.topic_id)).payload).discussionMode||'debate';
 const conflicts=[...new Set([...duplicates,...notes].map(x=>x.display_name))],sideConflict=stats.positions>0&&(JSON.stringify(sides(a))!==JSON.stringify(sides(b))||effectiveMode(a,topicMode)!==effectiveMode(b,topicMode));
 const tooManyOrigins=stats.origins+(await first(db,'SELECT COUNT(*) AS c FROM study_branch_merges WHERE target_id=?',b.id)).c>=100;
 if(preview)return json({source:{id:a.id,title:JSON.parse(a.payload).title,updatedAt:a.updated_at},target:{id:b.id,title:JSON.parse(b.payload).title,updatedAt:b.updated_at},stats,conflicts,sideConflict,tooManyOrigins,canMerge:!conflicts.length&&!sideConflict&&!tooManyOrigins});
 if(d.confirm!==true)fail(400,'נדרש אישור מיזוג מפורש.');
 if(conflicts.length||sideConflict||tooManyOrigins)fail(409,'אין לבצע מיזוג אוטומטי: קיימות עמדות כפולות, צדדים שונים או מגבלת ענפים.');
 if(d.sourceUpdatedAt!==a.updated_at||d.targetUpdatedAt!==b.updated_at)fail(409,'מבנה הענפים השתנה. יש לערוך בדיקה חדשה.');
 const last=await first(db,"SELECT MAX(v) AS at FROM (SELECT MAX(updated_at) v FROM study_nodes WHERE topic_id=? UNION ALL SELECT MAX(updated_at) v FROM study_resources WHERE topic_id=? UNION ALL SELECT MAX(updated_at) v FROM study_summaries WHERE topic_id=?)",a.topic_id,a.topic_id,a.topic_id);
 const at=new Date(Math.max(Date.now(),Date.parse(last.at||'1970-01-01')+1)).toISOString(),guard=id();
 const prep=(sql,...args)=>db.prepare(sql).bind(...args);
 const hasSource=(column)=>"EXISTS(SELECT 1 FROM json_each("+column+") j WHERE j.value=?)";
 const replaceRefs=(column)=>"(SELECT COALESCE(json_group_array(v),'[]') FROM (SELECT DISTINCT CASE WHEN j.value=? THEN ? ELSE j.value END AS v FROM json_each("+column+") j))";
 try{
  await db.batch([
   prep("INSERT INTO study_order_guards(id,valid) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM study_nodes s JOIN study_nodes t ON t.topic_id=s.topic_id WHERE s.id=? AND t.id=? AND s.updated_at=? AND t.updated_at=? AND s.kind='branch' AND t.kind='branch' AND "+active('s')+" AND "+active('t')+" AND (NOT EXISTS(SELECT 1 FROM positions WHERE branch_id=s.id) OR ("+sameSides+" AND "+sameMode+"))) AND NOT EXISTS("+positionConflicts+") AND NOT EXISTS("+commentConflicts+") AND (SELECT COUNT(*) FROM study_branch_merges WHERE target_id IN (?,?))<100 THEN 1 ELSE 0 END",guard,a.id,b.id,a.updated_at,b.updated_at,a.id,b.id,a.id,b.id,a.id,b.id),
   // Move live and hidden contributions, maintaining IDs and reply relationships.
   prep("UPDATE positions SET branch_id=? WHERE branch_id=?",b.id,a.id),
   prep("UPDATE comments SET branch_id=? WHERE branch_id=?",b.id,a.id),
   prep("UPDATE study_proof_posts SET branch_id=? WHERE branch_id=?",b.id,a.id),
   // Preserve current votes on unchanged evidence text; only its branch link changes.
   prep("UPDATE study_votes SET resource_updated_at=? WHERE EXISTS(SELECT 1 FROM study_resources r WHERE r.id=study_votes.resource_id AND r.updated_at=study_votes.resource_updated_at AND r.topic_id=? AND r.kind='evidence' AND "+hasSource("json_extract(r.payload,'$.branches')")+")",at,a.topic_id,a.id),
   prep("UPDATE study_resources SET payload=json_set(payload,'$.branches',json("+replaceRefs("json_extract(payload,'$.branches')")+")),updated_at=?,edited_by=? WHERE topic_id=? AND kind='evidence' AND "+hasSource("json_extract(payload,'$.branches')"),a.id,b.id,at,user.id,a.topic_id,a.id),
   prep("UPDATE study_summaries SET refs="+replaceRefs('refs')+",updated_at=?,edited_by=? WHERE topic_id=? AND "+hasSource('refs'),a.id,b.id,at,user.id,a.topic_id,a.id),
   prep('UPDATE proposals SET branch_id=? WHERE branch_id=?',b.id,a.id),
   prep('UPDATE study_branch_merges SET target_id=? WHERE target_id=?',b.id,a.id),
   prep('INSERT INTO study_branch_merges(source_id,target_id,topic_id,actor_id,created_at) VALUES(?,?,?,?,?)',a.id,b.id,a.topic_id,user.id,at),
   prep('UPDATE study_nodes SET archived=1,updated_at=?,edited_by=? WHERE id=?',at,user.id,a.id),
   prep('UPDATE study_nodes SET updated_at=?,edited_by=? WHERE id=?',at,user.id,b.id),
   prep("INSERT INTO study_events(node_id,topic_id,entity_type,entity_id,actor_id,action,after_json,created_at) VALUES(?,?,'merge',?,?,'edit',json_object('sourceId',?,'targetId',?),?)",b.id,a.topic_id,a.id,user.id,a.id,b.id,at),
   prep('DELETE FROM study_order_guards WHERE id=?',guard)
  ]);
 }catch(e){if(/CHECK constraint|UNIQUE constraint|merged branch/i.test(e.message))fail(409,'הענפים או דברי המשתתפים השתנו. לא בוצע מיזוג.');throw e}
 return json({ok:true,targetId:b.id});
}
