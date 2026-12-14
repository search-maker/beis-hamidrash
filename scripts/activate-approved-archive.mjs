// Explicit operator action only. No auto-deployment or credentials are bundled.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {statSync} from 'node:fs';
const [dir,mode]=process.argv.slice(2);
if(!dir||!['--stage','--activate'].includes(mode))throw Error('Usage: node scripts/activate-approved-archive.mjs PRIVATE_DIR --stage|--activate');
const report=JSON.parse(readFileSync(join(dir,'complete.json'),'utf8'));
const id=report.releaseId;
if(!/^[A-Za-z0-9._-]{1,100}$/.test(id)||!Number.isSafeInteger(report.books)||report.books<1||!Number.isSafeInteger(report.passages)||report.passages<report.books||!Array.isArray(report.batches)||!report.batches.length)throw Error('Invalid completion report');
for(const [i,b] of report.batches.entries()){
 if(b.name!==String(i+1).padStart(6,'0')+'.sql'||createHash('sha256').update(readFileSync(join(dir,b.name))).digest('hex')!==b.sha256)throw Error('Batch missing or changed');
}
if(!Array.isArray(report.objects)||!report.objects.length)throw Error('Missing R2 object manifest');
let bytes=0;const seen=new Set();
for(const item of report.objects){
 if(!/^[a-f0-9]{64}$/.test(item.sha256)||seen.has(item.sha256)||!Number.isSafeInteger(item.bytes)||item.bytes<1||item.bytes>100000)throw Error('Invalid object entry');
 seen.add(item.sha256);const file=join(dir,'objects',item.sha256+'.json.gz');
 if(statSync(file).size!==item.bytes||createHash('sha256').update(readFileSync(file)).digest('hex')!==item.sha256)throw Error('Object missing or changed');
 bytes+=item.bytes;
}
if(bytes!==report.compressedBytes||bytes>8_000_000_000||report.objects.length>800000)throw Error('Review storage and operation limits before proceeding');
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
const account=process.env.CLOUDFLARE_ACCOUNT_ID||config.account_id;
const token=process.env.CLOUDFLARE_API_TOKEN;
const bucket='beis-hamidrash-otzaria';
if(!/^[a-f0-9]{32}$/.test(account||'')||!token)throw Error('Authenticated Cloudflare account and R2 token required');
const root='https://api.cloudflare.com/client/v4/accounts/'+account+'/r2/buckets/'+bucket+'/objects/';
// Upload and check all objects before importing the inactive index. No public access.
async function uploadAll(){
 let next=0;
 await Promise.all(Array.from({length:4},async()=>{for(;;){
  const i=next++;if(i>=report.objects.length)return;
  const item=report.objects[i],key='otzaria/'+id+'/'+item.sha256+'.json.gz';
  const body=readFileSync(join(dir,'objects',item.sha256+'.json.gz'));
  for(let attempt=0;;attempt++){
   const response=await fetch(root+key,{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream','cf-r2-storage-class':'Standard'},body,signal:AbortSignal.timeout(30000)});
   if(response.ok){const result=await response.json();if(result.success&&result.result?.key===key&&Number(result.result?.size)===body.length)break;}
   if(attempt>=3||![429,500,502,503,504].includes(response.status))throw Error('R2 upload failed: HTTP '+response.status);
   await new Promise(resolve=>setTimeout(resolve,1000*2**attempt));
  }
 }}));
}
const wrangler=process.platform==='win32'?'npx.cmd':'npx';
const run=(...args)=>execFileSync(wrangler,['wrangler','d1','execute','DB','--remote',...args],{stdio:'inherit'});
if(mode==='--stage'){
 await uploadAll();
 for(const b of report.batches)run('--file',join(dir,b.name));
 console.log('Staged inactive release. Verify counts, storage capacity and license obligations before activation.');
}else{
 // Verify that every staged object can be retrieved and matches its pinned hash.
 let next=0;
 await Promise.all(Array.from({length:4},async()=>{for(;;){
  const i=next++;if(i>=report.objects.length)return;const item=report.objects[i];
  const res=await fetch(root+'otzaria/'+id+'/'+item.sha256+'.json.gz',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});
  if(!res.ok||createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex')!==item.sha256)throw Error('R2 verification failed; release remains inactive');
 }}));
 // Single UPDATE statement: do not disable the current release if candidate counts differ.
 const safe="'"+id+"'";
 const condition="EXISTS (SELECT 1 FROM otzaria_releases WHERE release_id="+safe+") AND (SELECT COUNT(*) FROM otzaria_books WHERE release_id="+safe+")="+report.books+" AND (SELECT COUNT(*) FROM otzaria_passages WHERE release_id="+safe+")="+report.passages;
 // D1 unique active index requires deactivation before activation; both updates are in a batch via SQL file? Instead refuse existing active release and require explicit rollback procedure.
 run('--command',"UPDATE otzaria_releases SET active=1,expected_books="+report.books+",expected_passages="+report.passages+" WHERE release_id="+safe+" AND active=0 AND NOT EXISTS (SELECT 1 FROM otzaria_releases WHERE active=1) AND "+condition+"; SELECT release_id,active,expected_books,expected_passages FROM otzaria_releases WHERE release_id="+safe+";");
 console.log('Inspect result: active must be 1. No previous active release is disabled automatically.');
}
