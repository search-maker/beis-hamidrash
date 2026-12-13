import { spawnSync } from 'node:child_process';
import { createPublicKey,createHash } from 'node:crypto';
import { mkdirSync,mkdtempSync,rmSync,appendFileSync,writeFileSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encryptBackup } from './backup-crypto.mjs';
export function permittedBackupDay(date=new Date()){
 const parts=new Intl.DateTimeFormat('en-US-u-ca-hebrew',{timeZone:'America/New_York',weekday:'long',month:'long',day:'numeric'}).formatToParts(date);
 const get=k=>parts.find(x=>x.type===k)?.value,day=Number(get('day')),month=get('month'),weekday=get('weekday');
 if(['Friday','Saturday'].includes(weekday))return false;
 // Diaspora Yom Tov, conservatively including its eve. Weekly runs are midday NY.
 if(month==='Tishri'&&[1,2,9,10,14,15,16,21,22,23].includes(day))return false;
 if(month==='Nisan'&&[14,15,16,20,21,22].includes(day))return false;
 if(month==='Sivan'&&[5,6,7].includes(day))return false;
 if((month==='Elul')&&day===29)return false;
 return true;
}
const cli='node_modules/wrangler/bin/wrangler.js';
function capture(args){
 const r=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024});
 if(r.status!==0)throw Error('Cloudflare backup operation failed; details omitted to protect credentials.');
 return r.stdout;
}
function query(sql){const data=JSON.parse(capture(['d1','execute','DB','--remote','--json','--command',sql]));return data[0]?.results||[]}
const output=(key,value)=>{if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,key+'='+value+'\n')};
export async function runBackup(){
 if(!permittedBackupDay()){console.log('Backup skipped for Shabbat/Yom Tov or its eve.');output('created','false');return}
 const cfg=query('SELECT public_key,fingerprint FROM study_backup_config WHERE singleton=1')[0];
 if(!cfg){console.log('No backup public key configured; no database export or artifact created.');output('created','false');return}
 const der=Buffer.from(cfg.public_key,'base64'),key=createPublicKey({key:der,format:'der',type:'spki'}),fp=createHash('sha256').update(der).digest('hex');
 if(fp!==cfg.fingerprint)throw Error('Backup key fingerprint mismatch.');
 const temp=mkdtempSync(join(tmpdir(),'bm-backup-'));
 try{
  mkdirSync('backups',{recursive:true});
  const sql=join(temp,'export.sql'),file='backups/beit-hamidrash-'+new Date().toISOString().replace(/[:.]/g,'-')+'.bmbackup';
  // Capture output: signed export URLs must never reach the public Actions log.
  capture(['d1','export','DB','--remote','--output',sql]);
  const result=await encryptBackup(sql,file,key);
  writeFileSync('backups/backup-result.json',JSON.stringify({...result,file}),{mode:0o600});
  output('created','true');output('file',file);console.log('Encrypted backup created; fingerprint '+fp.slice(0,16)+'. No plaintext artifact.');
 }finally{rmSync(temp,{recursive:true,force:true})}
}
export function recordBackup(){
 const m=JSON.parse(readFileSync('backups/backup-result.json','utf8')),run=process.env.GITHUB_RUN_ID,artifact=process.env.BACKUP_ARTIFACT_ID;
 if(!/^\d+$/.test(run||'')||!/^\d+$/.test(artifact||'')||!(/^[a-f0-9]{64}$/.test(m.digest)&&/^[a-f0-9]{64}$/.test(m.fingerprint))||!Number.isSafeInteger(m.bytes)||m.bytes<1)throw Error('Invalid encrypted artifact metadata.');
 const at=new Date().toISOString();
 query("INSERT INTO study_backup_runs(run_id,artifact_id,fingerprint,digest,bytes,completed_at) VALUES('"+run+"','"+artifact+"','"+m.fingerprint+"','"+m.digest+"',"+m.bytes+",'"+at+"') ON CONFLICT(run_id) DO UPDATE SET artifact_id=excluded.artifact_id,fingerprint=excluded.fingerprint,digest=excluded.digest,bytes=excluded.bytes,completed_at=excluded.completed_at");
 console.log('Encrypted artifact recorded for the owner.');
}
if(process.argv[1]?.endsWith('backup-run.mjs')){
 try{if(process.argv[2]==='record')recordBackup();else await runBackup()}catch(e){console.error(e.message);process.exitCode=1}
}
