const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function checkMail(env) {
 const provider=env.MAIL_PROVIDER||'brevo';
 if(!env.MAIL_FROM || !env.APP_ORIGIN || !['brevo','resend'].includes(provider) || !(provider==='brevo'?env.BREVO_API_KEY:env.RESEND_API_KEY))
  throw Object.assign(Error('שליחת מייל אינה זמינה כעת. נסו שוב מאוחר יותר.'),{status:503});
 let origin;try{origin=new URL(env.APP_ORIGIN);}catch{throw Object.assign(Error('שליחת מייל אינה זמינה כעת.'),{status:503});}
 if(origin.protocol!=='https:' && !['localhost','127.0.0.1'].includes(origin.hostname)) throw Object.assign(Error('כתובת האתר לשליחת מייל אינה מוגדרת.'),{status:503});
 return {provider,origin:origin.origin};
}
export async function sendMail(env,to,subject,text,actionUrl) {
 const {provider}=checkMail(env),name=env.MAIL_FROM_NAME||'בית המדרש הערוך';
 const html='<div dir="rtl" style="font-family:Arial,sans-serif;line-height:1.8;white-space:pre-wrap">'+escapeHtml(text)+'</div>'+(actionUrl?'<p dir="rtl"><a href="'+escapeHtml(actionUrl)+'">לפתיחת הקישור האישי</a></p>':'');
 const response=await fetch(provider==='brevo'?'https://api.brevo.com/v3/smtp/email':'https://api.resend.com/emails',{
  method:'POST',headers:provider==='brevo'?{'Content-Type':'application/json','api-key':env.BREVO_API_KEY}:{'Content-Type':'application/json',Authorization:'Bearer '+env.RESEND_API_KEY},
  body:JSON.stringify(provider==='brevo'?{sender:{name,email:env.MAIL_FROM},to:[{email:to}],subject,textContent:text,htmlContent:html}:{from:`${name} <${env.MAIL_FROM}>`,to:[to],subject,text,html}),
  signal:AbortSignal.timeout(15000)
 });
 if(!response.ok) throw Error('Mail delivery failed (HTTP '+response.status+').');
}
export async function sendAccountLink(env,email,purpose,token) {
 const {origin}=checkMail(env),verify=purpose==='verify_email';
 const link=origin+'/#'+(verify?'verify-email/':'reset-password/')+token;
 await sendMail(env,email,verify?'ההרשמה התקבלה — אימות כתובת המייל':'איפוס סיסמה — בית המדרש',
  (verify?'ברוכים הבאים לבית המדרש. החשבון נוצר. לאימות כתובת המייל שלכם, פתחו את הקישור הבא. הקישור תקף ל־24 שעות. חשבון משתתף חדש טעון גם אישור מנהל לכתיבה.':'לבחירת סיסמה חדשה, פתחו את הקישור הבא. הקישור תקף ל־30 דקות.')+'\n\n'+link+'\n\nאם לא ביקשתם פעולה זו, אפשר להתעלם מההודעה.',link);
}
export function queuedMail(db,{id,email,subject,text}) {
 return db.prepare('INSERT OR IGNORE INTO mail_outbox(id,recipient,subject,body,next_attempt_at) VALUES(?,?,?,?,?)').bind(id,email,subject,text,Math.floor(Date.now()/1000));
}
export async function flushMail(db,env) {
 try{checkMail(env);}catch{return;}
 const time=Math.floor(Date.now()/1000);
 const pending=await db.prepare('SELECT * FROM mail_outbox WHERE attempts<8 AND next_attempt_at<=? ORDER BY next_attempt_at LIMIT 50').bind(time).all();
 for(const item of pending.results) {
  if(item.id.startsWith('study:')){
   const [,uid,tid]=item.id.split(':');
   const valid=await db.prepare("SELECT 1 FROM study_watches w JOIN users u ON u.id=w.user_id JOIN study_nodes n ON n.id=w.topic_id WHERE w.user_id=? AND w.topic_id=? AND w.level>0 AND w.email=1 AND u.status='approved' AND u.email_verified_at IS NOT NULL AND u.email=? AND n.archived=0").bind(uid,tid,item.recipient).first();
   if(!valid){await db.prepare('DELETE FROM mail_outbox WHERE id=?').bind(item.id).run();continue;}
  }
  // Lease the message so simultaneous requests and the scheduler don't send it together.
  const claim=await db.prepare('UPDATE mail_outbox SET next_attempt_at=? WHERE id=? AND next_attempt_at=?').bind(time+120,item.id,item.next_attempt_at).run();
  if(!claim.meta.changes) continue;
  try{
   await sendMail(env,item.recipient,item.subject,item.body);
   await db.prepare('DELETE FROM mail_outbox WHERE id=?').bind(item.id).run();
  }catch{
   await db.prepare('UPDATE mail_outbox SET attempts=attempts+1,next_attempt_at=? WHERE id=?').bind(time+Math.min(3600,300*2**item.attempts),item.id).run();
   console.error('Notification delivery deferred.');
  }
 }
}
