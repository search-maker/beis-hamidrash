// Atomic deletion/redaction guard: a stale revision aborts the entire batch.
export async function guardedContent(db,{table,row,revision,guard,ops,fail}){
 const column=table==='comments'?'COALESCE(updated_at,created_at)':'updated_at';
 try{
  await db.batch([
   db.prepare('INSERT INTO study_order_guards(id,valid) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM '+table+' WHERE id=? AND '+column+'=?) THEN 1 ELSE 0 END').bind(guard,row.id,revision),
   ...ops,
   db.prepare('DELETE FROM study_order_guards WHERE id=?').bind(guard)
  ]);
 }catch(e){if(/CHECK constraint/i.test(e.message))fail(409,'הפריט השתנה. רעננו לפני ביצוע הפעולה.');throw e}
}
export function redactionEvent(db,row,type,actor,at){
 const node=row.branch_id||row.topic_id;
 return db.prepare("INSERT INTO study_events(node_id,topic_id,entity_type,entity_id,actor_id,author_id,action,created_at) SELECT n.id,n.topic_id,?,?,?,?, 'redact',? FROM study_nodes n WHERE n.id=?").bind(type,row.id,actor,row.user_id,at,node);
}
