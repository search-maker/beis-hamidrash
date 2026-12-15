// Anonymous read-only export. No credentials or cookies are sent to the forum.
const origin='https://beis-hamidrash.pages.dev';
const maxPages=10000;
const now=new Date();
const local=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'numeric',hourCycle:'h23'}).formatToParts(now);
const part=(p,t)=>p.find(x=>x.type===t)?.value;
const weekday=part(local,'weekday'),hour=Number(part(local,'hour'));
const heb=new Intl.DateTimeFormat('en-US-u-ca-hebrew',{timeZone:'America/New_York',month:'long',day:'numeric'}).formatToParts(now);
const month=part(heb,'month'),day=Number(part(heb,'day'));
const holidays={Tishri:[1,2,10,15,16,22,23],Nisan:[15,16,21,22],Sivan:[6,7]};
if(weekday==='Sat'||(weekday==='Fri'&&hour>=15)||holidays[month]?.includes(day)||(hour>=15&&((month==='Tishri'&&[9,14,21].includes(day))||(month==='Nisan'&&[14,20].includes(day))||(month==='Sivan'&&day===5)))){
 console.log('FEEDBACK_SKIPPED: restricted calendar window');
 process.exit(0);
}
async function get(path,params){
 const u=new URL('/api/feedback/'+path,origin);
 for(const [key,value] of Object.entries(params))u.searchParams.set(key,String(value));
 const response=await fetch(u,{redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(25000)});
 if(!response.ok)throw Error('Feedback API HTTP '+response.status);
 return response.json();
}
const uuid=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
const str=v=>typeof v==='string'?v:'';
const num=v=>Number.isSafeInteger(v)&&v>=0?v:0;
const ids=new Set(),topics=[];
for(let page=1;page<=maxPages;page++){
 const result=await get('topics',{page,sort:'newest'});
 if(!Array.isArray(result.topics)||typeof result.more!=='boolean')throw Error('Invalid topic list');
 for(const t of result.topics){
  if(!uuid(t.id)||t.hidden||ids.has(t.id))throw Error('Topic list changed or invalid');
  ids.add(t.id);topics.push(t.id);
 }
 if(!result.more)break;
 if(page===maxPages||!result.topics.length)throw Error('Incomplete topic list');
}
const snapshot=[];
// Check the deployed client and unified timeline, without logging personal data.
const clientResponse=await fetch(new URL('/feedback.js',origin),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});
if(!clientResponse.ok)throw Error('Feedback client HTTP '+clientResponse.status);
const client=await clientResponse.text();
const liveChecks={timelineClient:client.includes("timeline:'1'"),selfVoteExplanationRemoved:!client.includes('אין להצביע על הצעה שהעליתם בעצמכם.'),updateLinkRemoved:!client.includes('פרטי העדכון'),threads:0};
for(const id of topics){
 let topic=null,votes=null,notices=[],replies=[];const seen=new Set();
 for(let page=1;page<=maxPages;page++){
  const result=await get('topic',{id,page});
  if(result.topic?.id!==id||result.topic.hidden||!Array.isArray(result.replies)||typeof result.more!=='boolean')throw Error('Invalid thread');
  if(!topic){
   const t=result.topic;
   topic={id,title:str(t.title),body:str(t.body),category:str(t.category),status:str(t.status),createdAt:str(t.createdAt),updatedAt:str(t.updatedAt)};
   votes={up:num(result.votes?.up),down:num(result.votes?.down)};
   notices=(result.notices||[]).map(n=>({date:str(n.date),body:str(n.body),commit:str(n.commit)}));
  }
  for(const r of result.replies){
   if(!uuid(r.id)||r.hidden||seen.has(r.id))throw Error('Reply list changed or invalid');
   seen.add(r.id);replies.push({id:r.id,body:str(r.body),createdAt:str(r.createdAt)});
  }
  if(!result.more)break;
  if(page===maxPages||!result.replies.length)throw Error('Incomplete thread');
 }
 // Verify the live timeline matches the existing read-only API, including across pages.
 const ordered=[];const timelineIds=new Set();
 for(let page=1;page<=maxPages;page++){
  const result=await get('topic',{id,page,timeline:1});
  if(result.topic?.id!==id||!Array.isArray(result.timeline)||typeof result.more!=='boolean')throw Error('Invalid live timeline');
  for(const entry of result.timeline){
   if(!['reply','notice'].includes(entry.kind)||typeof entry.id!=='string'||timelineIds.has(entry.id)||entry.hidden||!Number.isFinite(Date.parse(entry.createdAt)))throw Error('Invalid timeline entry');
   timelineIds.add(entry.id);ordered.push(entry);
  }
  if(!result.more)break;
  if(page===maxPages||!result.timeline.length)throw Error('Incomplete timeline');
 }
 const keys=xs=>xs.map(x=>JSON.stringify(x)).sort();
 const expected=keys([...replies.map(r=>['reply',r.id,r.body,r.createdAt]),...notices.map(n=>['notice',n.body,n.date])]);
 const actual=keys(ordered.map(e=>e.kind==='reply'?['reply',e.id,e.body,e.createdAt]:['notice',e.body,e.createdAt]));
 if(JSON.stringify(expected)!==JSON.stringify(actual)||ordered.some((e,i)=>i&&Date.parse(e.createdAt)<Date.parse(ordered[i-1].createdAt)))throw Error('Live timeline differs from thread or is out of order');
 liveChecks.threads++;
 snapshot.push({topic,votes,notices,replies});
}
// JSON encoding escapes newlines and prefix prevents interpreting user text as workflow commands.
const line=v=>JSON.stringify(v).replace(/[\u0085\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
console.log('FEEDBACK_BEGIN '+line({at:new Date().toISOString(),topics:snapshot.length}));
for(const item of snapshot){
 console.log('FEEDBACK_TOPIC '+line({topic:item.topic,votes:item.votes,notices:item.notices}));
 for(const reply of item.replies)console.log('FEEDBACK_REPLY '+line({topicId:item.topic.id,...reply}));
}
console.log('FEEDBACK_LIVE_CHECKS '+line(liveChecks));
console.log('FEEDBACK_END '+line({topics:snapshot.length,replies:snapshot.reduce((n,t)=>n+t.replies.length,0)}));
