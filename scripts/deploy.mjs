// Run locally after downloading and extracting the complete project.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { randomBytes } from 'node:crypto';
import { neutralAddress, cloudflareApi, retirePreviousAddress, checkNeutralAddress } from './address.mjs';
const cli='node_modules/wrangler/bin/wrangler.js';
function run(args,options={}) {
 const r=spawnSync(process.execPath,[cli,...args],{stdio:'inherit',...options});
 if(r.status!==0) throw Error('Cloudflare command failed: '+args.join(' '));
 return r;
}
function capture(args) {
 const r=run(args,{encoding:'utf8',stdio:['inherit','pipe','inherit']});
 return r.stdout;
}
const automatic=process.argv.includes('--yes');
const prompts=automatic?null:createInterface({input:process.stdin,output:process.stdout});
const confirm=async question=>automatic?'yes':prompts.question(question);
try {
 console.log('בית המדרש — פריסה ל־Cloudflare Workers + D1');
 console.log('ההתחברות נפתחת ישירות בדפדפן. אין למסור סיסמה בצ׳אט.');
 run(['whoami']);
 // whoami can return success while signed out. An authenticated list verifies access.
 try { capture(['d1','list','--json']); }
 catch { run(['login']); }
 const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
 // Do not replace the existing live registration with an email flow that cannot send.
 const remoteList=spawnSync(process.execPath,[cli,'secret','list','--name',config.name],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 let remoteSecrets=[];if(remoteList.status===0)remoteSecrets=JSON.parse(remoteList.stdout);
 const provider=process.env.MAIL_PROVIDER||config.vars?.MAIL_PROVIDER||'brevo';
 if(!['brevo','resend'].includes(provider))throw Error('MAIL_PROVIDER must be brevo or resend.');
 const mailKey=provider==='brevo'?'BREVO_API_KEY':'RESEND_API_KEY';
 const from=process.env.MAIL_FROM||config.vars?.MAIL_FROM;
 if((!from&&!remoteSecrets.some(x=>x.name==='MAIL_FROM'))||(!process.env[mailKey]&&!remoteSecrets.some(x=>x.name===mailKey)))
   throw Error('לפני עדכון הגרסה נדרש לחבר דואר: כתובת שולח מאומתת MAIL_FROM ומפתח '+mailKey+' כמשתני סביבה פרטיים. האתר הקיים לא שונה. ראו README.md.');
 config.vars={...config.vars,MAIL_PROVIDER:provider,MAIL_FROM_NAME:'בית המדרש הערוך',...(from?{MAIL_FROM:from}:{})};
 if(process.env.APP_ORIGIN)config.vars.APP_ORIGIN=process.env.APP_ORIGIN;
 const accountId=process.env.CLOUDFLARE_ACCOUNT_ID||config.account_id;
 let api;
 if(process.argv.includes('--neutral-address')||!config.vars.APP_ORIGIN){
   if(!accountId)throw Error('חסר מזהה חשבון Cloudflare לשינוי הכתובת.');
   const credentials=JSON.parse(capture(['auth','token','--json']));
   api=cloudflareApi(credentials);
   if(process.argv.includes('--neutral-address'))await checkNeutralAddress({api,accountId,workerName:config.name});
   else {
     const subdomain=(await api('/accounts/'+encodeURIComponent(accountId)+'/workers/subdomain')).result?.subdomain;
     if(!subdomain||!/^[a-z0-9-]+$/.test(subdomain))throw Error('לא ניתן לזהות את כתובת האתר. הגדירו APP_ORIGIN.');
     config.vars.APP_ORIGIN=`https://${config.name}.${subdomain}.workers.dev`;
   }
 }
 if(config.vars.APP_ORIGIN){
   const origin=new URL(config.vars.APP_ORIGIN);
   if(origin.protocol!=='https:'||origin.origin!==config.vars.APP_ORIGIN)throw Error('APP_ORIGIN חייב להיות כתובת HTTPS ללא נתיב או לוכסן בסוף.');
 }
 const databases=JSON.parse(capture(['d1','list','--json']));
 const desired=config.d1_databases[0];
 if(desired.database_id==='00000000-0000-0000-0000-000000000000') {
   const existing=databases.find(d=>d.name===desired.database_name);
   if(existing) {
     const answer=await confirm(`קיים מסד בשם ${desired.database_name}. להשתמש בו? הקלד yes לאישור: `);
     if(answer.trim()!=='yes') throw Error('בחר database_name אחר בקובץ wrangler.jsonc והרץ מחדש.');
     desired.database_id=existing.uuid;
   } else {
     // Wrangler's official command creates D1 and can update the binding automatically.
     capture(['d1','create',desired.database_name]);
     const current=JSON.parse(capture(['d1','list','--json']));
     desired.database_id=current.find(d=>d.name===desired.database_name)?.uuid;
     if(!desired.database_id) throw Error('לא ניתן לאתר את מזהה מסד הנתונים.');
     console.log('מסד הנתונים נוצר.');
   }
   writeFileSync('wrangler.jsonc',JSON.stringify(config,null,2)+'\n');
 }
 // Bind only if the standard private R2 bucket is accessible, or can be created using existing access.
 const bucket='beis-hamidrash-otzaria';
 const check=()=>spawnSync(process.execPath,[cli,'r2','bucket','info',bucket,'--json'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 let r2=check();
 if(r2.status!==0){
   // A missing bucket may be created only if R2 is already enabled. Never enable billing.
   const list=spawnSync(process.execPath,[cli,'r2','bucket','list'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
   if(list.status===0&&!list.stdout.includes(bucket)){
     spawnSync(process.execPath,[cli,'r2','bucket','create',bucket,'--storage-class','Standard'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
     r2=check();
   }
 }
 if(r2.status===0){config.r2_buckets=[...(config.r2_buckets||[]).filter(x=>x.binding!=='OTZARIA_BOOKS'),{binding:'OTZARIA_BOOKS',bucket_name:bucket}];console.log('Private R2 book storage binding configured.');}
 else if((config.r2_buckets||[]).some(x=>x.binding==='OTZARIA_BOOKS'))throw Error('Previously configured book storage is inaccessible; deployment stopped.');
 else console.log('R2 storage not accessible with current permissions. Site deploys with library inactive; no billing changes.');
 writeFileSync('wrangler.jsonc',JSON.stringify(config,null,2)+'\n');
 const answer=await confirm('לפרוס את האתר בחשבון זה? הקלד yes לאישור: ');
 if(answer.trim()!=='yes') throw Error('הפריסה בוטלה.');
 mkdirSync('backups',{recursive:true});
 // Export output includes a signed download URL. Keep it out of public CI logs.
 capture(['d1','export','DB','--remote','--output','backups/before-update-'+Date.now()+'.sql']);
 console.log('Database backup saved locally; download credentials omitted from logs.');
 run(['d1','migrations','apply','DB','--remote',...(automatic?['--force']:[])]);
 run(['deploy']);
 if(process.env[mailKey]) run(['secret','put',mailKey],{input:process.env[mailKey]+'\n',encoding:'utf8',stdio:['pipe','inherit','inherit']});
 // Existing setup secret is retained, so rerunning deployment never replaces owner access.
 const secrets=JSON.parse(capture(['secret','list']));
 if(!secrets.some(x=>x.name==='ADMIN_SETUP_CODE')) {
   const filename='owner-setup-code.txt';
   const key=existsSync(filename)?readFileSync(filename,'utf8').trim().split('\n').at(-1):randomBytes(32).toString('hex');
   if(!/^[a-f0-9]{64}$/.test(key)) throw Error('קובץ קוד ההקמה אינו תקין. שמור אותו ובדוק לפני ניסיון נוסף.');
   if(!existsSync(filename)) writeFileSync(filename,'קוד הקמת בעל האתר — פרטי, אין להעלות או לשתף:\n'+key+'\n',{mode:0o600,flag:'wx'});
   run(['secret','put','ADMIN_SETUP_CODE'],{input:key+'\n',encoding:'utf8',stdio:['pipe','inherit','inherit']});
   console.log('קוד הקמה פרטי נשמר בקובץ owner-setup-code.txt במחשב שלך.');
 }
 if(process.argv.includes('--neutral-address')) {
   // Credentials remain in memory; they are never printed or uploaded to the forum.
   const address=await neutralAddress({api,accountId,workerName:config.name});
   if(config.vars.APP_ORIGIN!==address){
     config.vars.APP_ORIGIN=address;writeFileSync('wrangler.jsonc',JSON.stringify(config,null,2)+'\n');
     run(['deploy']);
   }
   await retirePreviousAddress({api,accountId,workerName:config.name});
   writeFileSync('site-address.txt',address+'\n');
   console.log('כתובת האתר המעודכנת: '+address);
 } else {
   writeFileSync('site-address.txt',config.vars.APP_ORIGIN+'\n');
   console.log('כתובת האתר: '+config.vars.APP_ORIGIN);
 }
 console.log('פתח את כתובת האתר שהוצגה. בחשבון חדש השתמש בקוד ההקמה הפרטי להקמת בעל האתר ואמת את כתובת המייל. בחשבון קיים אפשר להתחבר כרגיל ולעדכן מייל דרך החשבון שלי.');
} catch(e) { console.error(e.message); process.exitCode=1; }
finally { prompts?.close(); }
