// Combine public replies and maintenance notices before pagination.
// The original topic is displayed separately, above the chronological timeline.
export async function feedbackTimeline(db,topicId,admin,notices,page){
 const sql=`SELECT * FROM (
  SELECT r.id AS id,r.body AS body,r.hidden AS hidden,r.created_at AS createdAt,u.display_name AS name,'reply' AS kind,0 AS sourceOrder
  FROM feedback_replies r JOIN users u ON u.id=r.user_id WHERE r.topic_id=? AND (r.hidden=0 OR ?=1)
  UNION ALL
  SELECT 'notice-'||j.key AS id,json_extract(j.value,'$.body') AS body,0 AS hidden,json_extract(j.value,'$.date') AS createdAt,'עדכון מערכת · תחזוקת האתר' AS name,'notice' AS kind,1 AS sourceOrder
  FROM json_each(?) j
 ) ORDER BY createdAt ASC,sourceOrder ASC,id ASC LIMIT 51 OFFSET ?`;
 const {results}=await db.prepare(sql).bind(topicId,+admin,JSON.stringify(notices),(page-1)*50).all();
 return {timeline:results.slice(0,50).map(({sourceOrder,...entry})=>entry),more:results.length>50};
}
