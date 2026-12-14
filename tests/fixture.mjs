import { readFileSync, readdirSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
export const setupCode='test-only-setup-code-'.repeat(3);
export const mailboxes=new WeakMap();
export async function createFixture(options={}) {
 const mails=[];
 const mf=new Miniflare(convertV4MiniflareOptions({
  modules:true,scriptPath:'dist/worker.js',compatibilityDate:'2026-12-01',d1Databases:{DB:'test-db'},r2Buckets:{OTZARIA_BOOKS:'test-books'},
  bindings:{ADMIN_SETUP_CODE:setupCode,BREVO_API_KEY:'test-only-mail-key',MAIL_FROM:'forum@example.test',APP_ORIGIN:'https://example.test',...(options.bindings||{})},
  serviceBindings:{SOURCE_TEST_SERVICE:async req=>{
   const url=new URL(req.url);
   if(url.hostname!=='www.sefaria.org')return new Response('Unexpected source host',{status:500});
   const path=decodeURIComponent(url.pathname);
   if(path==='/api/v3/texts/Bava_Metzia.71b')return Response.json({heRef:'בבא מציעא עא ע״ב',versions:[{language:'he',license:'Public Domain',versionTitle:'Test fixture',text:['לשון מקור לצורך הבדיקה בלבד.']}]});
   if(path==='/api/v3/texts/Bava_Metzia.73b')return new Response(null,{status:302,headers:{Location:'https://example.invalid/blocked'}});
   if(path==='/api/v3/texts/Bava_Metzia.72b')return Response.json({versions:[{language:'he',license:'All rights reserved',versionTitle:'Restricted',text:['Restricted text']}]});
   return Response.json({versions:[]});
  },ASSETS:async req=>{
   const path=new URL(req.url).pathname, files={'/feedback.html':['feedback.html','text/html; charset=utf-8'],'/feedback.js':['feedback.js','text/javascript; charset=utf-8'],'/feedback.css':['feedback.css','text/css; charset=utf-8'],'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/torah-refs.js':['torah-refs.js','text/javascript; charset=utf-8'],'/favicon.svg':['favicon.svg','image/svg+xml']};
   if(!Object.hasOwn(files,path)) return new Response('Not found',{status:404});
   const [file,type]=files[path];return new Response(readFileSync('public/'+file),{headers:{'Content-Type':type}});
  }},
  outboundService:async req=>{
   const url=new URL(req.url);
    if(url.hostname!=='api.brevo.com')return new Response('Unexpected outbound request',{status:500});
   const message=await req.json();mails.push(message);
   if(options.failMail?.(message)) return Response.json({error:'test failure'},{status:503});
   return Response.json({messageId:'test-message'});
  }
 }));
 mailboxes.set(mf,mails);
 const db=await mf.getD1Database('DB');
 for(const file of readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort()) {
  const source=readFileSync('migrations/'+file,'utf8').replace(/^--.*$/gm,'');
  const statements=source.trim().split(/;\s*(?=CREATE|PRAGMA|ALTER|UPDATE|DROP|INSERT|DELETE|$)/).map(x=>x.trim()).filter(Boolean);
  for(const sql of statements) await db.prepare(sql).run();
  if(file==='0001_initial.sql' && options.beforeUpgrade) await options.beforeUpgrade(db);
 }
 return {mf,db,mails};
}
export function emailToken(mails,email,purpose='verify-email') {
 const message=mails.findLast(m=>m.to[0].email===email.toLowerCase()&&m.textContent.includes('#'+purpose+'/'));
 return message?.textContent.match(new RegExp('#'+purpose+'/([a-f0-9]{64})'))?.[1];
}
