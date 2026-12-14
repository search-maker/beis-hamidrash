// Explicit operator action only. No auto-deployment or credentials are bundled.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const [dir,mode]=process.argv.slice(2);
if(!dir||!['--stage','--activate'].includes(mode))throw Error('Usage: node scripts/activate-approved-archive.mjs PRIVATE_DIR --stage|--activate');
const report=JSON.parse(readFileSync(join(dir,'complete.json'),'utf8'));
const id=report.releaseId;
if(!/^[A-Za-z0-9._-]{1,100}$/.test(id)||!Number.isSafeInteger(report.books)||report.books<1||!Number.isSafeInteger(report.passages)||report.passages<report.books||!Array.isArray(report.batches)||!report.batches.length)throw Error('Invalid completion report');
for(const [i,b] of report.batches.entries()){
 if(b.name!==String(i+1).padStart(6,'0')+'.sql'||createHash('sha256').update(readFileSync(join(dir,b.name))).digest('hex')!==b.sha256)throw Error('Batch missing or changed');
}
const wrangler=process.platform==='win32'?'npx.cmd':'npx';
const run=(...args)=>execFileSync(wrangler,['wrangler','d1','execute','DB','--remote',...args],{stdio:'inherit'});
if(mode==='--stage'){
 for(const b of report.batches)run('--file',join(dir,b.name));
 console.log('Staged inactive release. Verify counts, storage capacity and license obligations before activation.');
}else{
 // Single UPDATE statement: do not disable the current release if candidate counts differ.
 const safe="'"+id+"'";
 const condition="EXISTS (SELECT 1 FROM otzaria_releases WHERE release_id="+safe+") AND (SELECT COUNT(*) FROM otzaria_books WHERE release_id="+safe+")="+report.books+" AND (SELECT COUNT(*) FROM otzaria_passages WHERE release_id="+safe+")="+report.passages;
 // D1 unique active index requires deactivation before activation; both updates are in a batch via SQL file? Instead refuse existing active release and require explicit rollback procedure.
 run('--command',"UPDATE otzaria_releases SET active=1,expected_books="+report.books+",expected_passages="+report.passages+" WHERE release_id="+safe+" AND active=0 AND NOT EXISTS (SELECT 1 FROM otzaria_releases WHERE active=1) AND "+condition+"; SELECT release_id,active,expected_books,expected_passages FROM otzaria_releases WHERE release_id="+safe+";");
 console.log('Inspect result: active must be 1. No previous active release is disabled automatically.');
}
