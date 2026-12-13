// Public source attachments. PDF is download-only; images are served
// with a fixed verified media type, never as HTML or SVG. No third-party upload service.
export const attachmentRoutes={'study/attachments':'GET','study/attachment':'GET','study/attachment-upload':'POST','study/attachment-visibility':'PUT'};
const MAX=5*1024*1024,CHUNK=256*1024;
const first=(db,s,...a)=>db.prepare(s).bind(...a).first();
const all=(db,s,...a)=>db.prepare(s).bind(...a).all().then(r=>r.results);
const active="n.archived=0 AND NOT EXISTS(SELECT 1 FROM study_nodes a WHERE a.id IN (n.parent_id,n.topic_id) AND a.archived=1)";
function media(bytes){
 const prefix=(...p)=>p.every((n,i)=>bytes[i]===n), str=(i,n)=>String.fromCharCode(...bytes.subarray(i,i+n));
 if(bytes.length>=20&&str(0,5)==='%PDF-'&&/%%EOF[\r\n\s]*$/.test(str(Math.max(0,bytes.length-1024),Math.min(1024,bytes.length))))return 'application/pdf';
 if(bytes.length>=33&&prefix(137,80,78,71,13,10,26,10)&&str(12,4)==='IHDR'&&str(bytes.length-8,4)==='IEND')return 'image/png';
 if(bytes.length>=12&&prefix(255,216,255)&&bytes.at(-2)===255&&bytes.at(-1)===217)return 'image/jpeg';
 if(bytes.length>=20&&str(0,4)==='RIFF'&&str(8,4)==='WEBP'&&new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4,true)===bytes.length-8&&['VP8 ','VP8L','VP8X'].includes(str(12,4)))return 'image/webp';
 return null;
}
const safeName=(name,mime)=>{
 const ext={'application/pdf':'.pdf','image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}[mime];
 const s=String(name||'').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069/\\<>:"|?*]/gu,'_').trim().replace(/^\.+/,'').slice(0,140);
 return (s.replace(/\.[A-Za-z0-9]{1,8}$/,'')||'source')+ext;
};
const view=r=>({id:r.id,resourceId:r.resource_id,uploaderId:r.uploader_id,uploader:r.display_name,filename:r.filename,mime:r.mime,bytes:r.bytes,hidden:!!r.hidden,createdAt:r.created_at,updatedAt:r.updated_at});
export async function attachmentsApi(path,{db,user,d,url,req,h}){
 const {fail,json,requireUser,text,id}=h;
 const admin=user?.role==='admin'&&user.status==='approved'&&!!user.email_verified_at;
 const resource=async rid=>{
  if(typeof rid!=='string'||rid.length>160)fail(404,'הראיה לא נמצאה.');
  const r=await first(db,"SELECT r.* FROM study_resources r JOIN study_nodes n ON n.id=r.topic_id WHERE r.id=? AND r.kind='evidence' AND "+(admin?'1=1':'r.archived=0 AND '+active),rid);
  if(!r)fail(404,'הראיה אינה גלויה.');return r;
 };
 const getFile=async fid=>{
  if(typeof fid!=='string'||fid.length>80)fail(404,'הקובץ לא נמצא.');
  const f=await first(db,'SELECT a.*,u.display_name FROM study_attachments a JOIN users u ON u.id=a.uploader_id WHERE a.id=?',fid);
  if(!f||(!admin&&f.hidden&&f.uploader_id!==user?.id))fail(404,'הקובץ אינו גלוי.');
  await resource(f.resource_id);return f;
 };
 if(path==='study/attachments'){
  const r=await resource(url.searchParams.get('resourceId'));
  const rows=await all(db,'SELECT a.*,u.display_name FROM study_attachments a JOIN users u ON u.id=a.uploader_id WHERE resource_id=? AND (?=1 OR hidden=0 OR uploader_id=?) ORDER BY created_at,id LIMIT 101',r.id,admin?1:0,user?.id||'');
  return json({items:rows.slice(0,100).map(view),more:rows.length>100,canUpload:!!(user?.status==='approved'&&user.email_verified_at&&!r.archived&&(admin||r.created_by===user.id))});
 }
 if(path==='study/attachment'){
  const f=await getFile(url.searchParams.get('id'));
  const stream=new ReadableStream({
   async pull(controller){
    try{
     this.index??=0;
     if(this.index>=f.chunks){controller.close();return}
     const row=await first(db,'SELECT data FROM study_attachment_chunks WHERE attachment_id=? AND ordinal=?',f.id,this.index++);
     if(!row)throw Error('Attachment chunk missing');
     controller.enqueue(row.data instanceof ArrayBuffer?new Uint8Array(row.data):new Uint8Array(row.data));
    }catch(e){controller.error(e)}
   }
  });
  const disposition=f.mime==='application/pdf'||url.searchParams.get('download')==='1'?'attachment':'inline';
  return new Response(stream,{headers:{'Content-Type':f.mime,'Content-Length':String(f.bytes),'Content-Disposition':disposition+"; filename=\"source"+({'application/pdf':'.pdf','image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}[f.mime])+"\"; filename*=UTF-8''"+encodeURIComponent(f.filename).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16)),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
 requireUser(user,false,true);
 if(!user.email_verified_at)fail(403,'נדרש אימות מייל.');
 if(path==='study/attachment-visibility'){
  const f=await getFile(text(d,'id',80,true));
  if(!admin&&f.uploader_id!==user.id)fail(403,'אין הרשאת עריכה.');
  if(typeof d.hidden!=='boolean')fail(400,'מצב לא תקין.');
  const result=await db.prepare('UPDATE study_attachments SET hidden=?,edited_by=?,updated_at=? WHERE id=? AND updated_at=?').bind(d.hidden?1:0,user.id,new Date(Math.max(Date.now(),Date.parse(f.updated_at)+1)).toISOString(),f.id,d.expectedUpdatedAt||'').run();
  if(!result.meta.changes)fail(409,'הקובץ השתנה. רעננו.');
  return json({ok:true});
 }
 const r=await resource(url.searchParams.get('resourceId'));
 if(r.archived||(!admin&&r.created_by!==user.id))fail(403,'רק מחבר הראיה או גבאי רשאי לצרף אליה קובץ.');
 if(url.searchParams.get('rights')!=='1')fail(400,'יש לאשר זכות לפרסם את הקובץ.');
 const claimed=req.headers.get('Content-Type')?.split(';')[0].trim(),reader=req.body?.getReader();
 if(!reader||!['application/pdf','image/png','image/jpeg','image/webp'].includes(claimed))fail(415,'ניתן להעלות PDF, PNG, JPEG או WebP בלבד.');
 const length=Number(req.headers.get('Content-Length')||0);if(length>MAX)fail(413,'גודל מרבי לקובץ: 5 MB.');
 const parts=[];let total=0;
 while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX){await reader.cancel();fail(413,'גודל מרבי לקובץ: 5 MB.')}parts.push(value)}
 if(!total)fail(400,'הקובץ ריק.');
 const bytes=new Uint8Array(total);let p=0;for(const value of parts){bytes.set(value,p);p+=value.length}
 if(media(bytes)!==claimed)fail(415,'סוג הקובץ אינו תואם לתוכנו.');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const filename=safeName(url.searchParams.get('name'),claimed),fid=id(),at=new Date().toISOString(),count=Math.ceil(total/CHUNK);
 // Cap per source as well as total bytes; metadata and bytes commit together.
 const existing=await first(db,'SELECT COUNT(*) AS c FROM study_attachments WHERE resource_id=?',r.id);
 if(existing.c>=20)fail(409,'ניתן לצרף עד 20 קבצים לכל ראיה.');
 const ops=[db.prepare('INSERT INTO study_attachments(id,resource_id,uploader_id,filename,mime,bytes,digest,chunks,created_at,updated_at,edited_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(fid,r.id,user.id,filename,claimed,total,digest,count,at,at,user.id)];
 for(let i=0;i<count;i++)ops.push(db.prepare('INSERT INTO study_attachment_chunks(attachment_id,ordinal,data) VALUES(?,?,?)').bind(fid,i,bytes.slice(i*CHUNK,(i+1)*CHUNK).buffer));
 try{await db.batch(ops)}catch(e){if(/attachment storage quota/.test(e.message))fail(409,'מכסת הקבצים התמלאה. פנו לגבאי.');if(/UNIQUE constraint/.test(e.message))fail(409,'הקובץ כבר צורף לראיה.');throw e}
 return json({ok:true,id:fid});
}
