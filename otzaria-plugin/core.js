'use strict';
globalThis.BMCore=(function makeCore(){
 const SITE="https://beis-hamidrash.pages.dev", PATHS=new Set(["community/search","study/directory","study/tree","study/activity","branch"]);
 const validId=v=>typeof v==="string"&&/^[a-z0-9_:-]{1,80}$/i.test(v);
 const safeId=v=>validId(v)?v:"";
 const str=v=>typeof v==="string"?v:"";
 const query=v=>str(v).trim().slice(0,160);
 function link(topic,node="",kind="",id="",extra=""){
  if(!validId(topic))return SITE+"/";
  if(node&&!validId(node))return SITE+"/#"+topic;
  let h=topic+(node?"/"+node:"");
  if(["position","comment","summary","proof","resource"].includes(kind)&&validId(id)){
   h=topic+"/"+node+"/"+kind+"/"+id;
   if(validId(extra))h+="/"+extra;
  }
  return SITE+"/#"+h;
 }
 function resultLink(r){
  if(!r||!validId(r.topic_id))return SITE+"/";
  const t=r.topic_id,n=safeId(r.branch_id);
  if(r.type==="node")return link(t,r.kind==="topic"?"":safeId(r.id));
  return link(t,n,r.type,safeId(r.id),r.type==="proof"?safeId(r.resource_id):safeId(r.user_id));
 }
 function endpoint(path,params={}){
  if(!PATHS.has(path))throw Error("כתובת שאינה מורשית.");
  const qs=Object.entries(params).filter(([,v])=>v!==undefined&&v!==null&&v!=="").map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(String(v))).join("&");
  return SITE+"/api/"+path+(qs?"?"+qs:"");
 }
 async function getJSON(call,path,params){
  const stream=call("network.fetchStream",{url:endpoint(path,params),method:"GET",headers:{Accept:"application/json"},timeoutMs:18000});
  let status=false,body="";
  for await(const c of stream){
   if(c.type==="response"){
    if(status||!c.ok)throw Error(c.status===403?"גישת הרשת לא אושרה בידי אוצריא (403). אפשר לפתוח את האתר בדפדפן.":"השרת החזיר שגיאה "+c.status+".");
    status=true;
   }else if(c.type==="data"){
    if(!status||typeof c.body!=="string")throw Error("תשובה לא תקינה מהשרת.");
    body+=c.body;if(body.length>5000000)throw Error("התשובה גדולה מדי. פתחו את הסוגיה באתר.");
   }
  }
  if(!status||!body)throw Error("לא התקבלה תשובה מהשרת.");
  let data;try{data=JSON.parse(body)}catch{throw Error("תשובה לא תקינה מהשרת.")}
  if(!data||typeof data!=="object"||Array.isArray(data))throw Error("תשובה לא תקינה מהשרת.");
  return data;
 }
 function openParams(hit){
  if(!hit||!Number.isSafeInteger(hit.index)||hit.index<0||!["text","pdf","epub","docx"].includes(hit.type)||hit.isPdf&&hit.index<1)return null;
  if(typeof hit.bookUid==="string"&&hit.bookUid)return {bookUid:hit.bookUid,index:hit.index,navigateToPositionIfReused:true};
  if(Number.isSafeInteger(hit.id)&&hit.id>0&&!hit.isUserBook)return {id:hit.id,bookId:hit.bookId,type:hit.type,index:hit.index,navigateToPositionIfReused:true};
  if(typeof hit.bookId==="string"&&hit.bookId)return {bookId:hit.bookId,type:hit.type,index:hit.index,navigateToPositionIfReused:true};
  return null;
 }
 function refText(r){return query(r?.currentRef||r?.currentBook||r?.currentBookId||"");}
 return {SITE,validId,str,query,link,resultLink,endpoint,getJSON,openParams,refText};
})();
