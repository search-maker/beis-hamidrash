// Invoked only from the authenticated production deployment job after its backup.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID, pbkdf2Sync } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const recoveryKey='owner-mail-recovery-20261213';
export const ownerEmail='beishamidrashhaeurech@gmail.com';
export const ownerName='גבאי ראשי';
export function ownerRecoveryStatement(){
 // The unknown random password is discarded. Only verified control of the mailbox
 // can select a new password through the existing single-use reset link.
 const salt=randomBytes(32), hash=pbkdf2Sync(randomBytes(32).toString('hex'),salt,100000,32,'sha256');
 const values=[recoveryKey,randomUUID(),ownerName,ownerName,ownerEmail,'pbkdf2$'+salt.toString('hex')+'$'+hash.toString('hex'),new Date().toISOString()];
 const literal=v=>"'"+v.replaceAll("'","''")+"'";
 return 'INSERT INTO owner_recovery_jobs(recovery_key,new_user_id,handle,display_name,email,password_hash,completed_at) VALUES('+values.map(literal).join(',')+') ON CONFLICT(recovery_key) DO NOTHING';
}
function run(){
 const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
 // Never retarget a different database or mailbox.
 if(config.name!=='beis-hamidrash'||config.account_id!=='fda97e0a31776b2c1e1b607ade95b7de'||config.d1_databases?.[0]?.database_id!=='35b0c559-dde6-41f3-bf28-efcb60ee07a6'||config.vars?.MAIL_FROM?.toLowerCase()!==ownerEmail||config.vars?.APP_ORIGIN!=='https://beis-hamidrash.pages.dev'||!process.env.CLOUDFLARE_API_TOKEN)throw Error('Owner recovery refused: unexpected production configuration.');
 const cli='node_modules/wrangler/bin/wrangler.js';
 const exec=sql=>spawnSync(process.execPath,[cli,'d1','execute','DB','--remote','--json','--command',sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 const r=exec(ownerRecoveryStatement());
 if(r.status!==0)throw Error('Owner recovery did not complete. Check for an account already using the requested mailbox or handle, or Cloudflare access. No database output or credentials are printed.');
 const check=exec("SELECT COUNT(*) AS completed FROM owner_recovery_jobs WHERE recovery_key='"+recoveryKey+"'");
 if(check.status!==0)throw Error('Could not verify owner recovery.');
 let confirmed=false;try{const parsed=JSON.parse(check.stdout);confirmed=parsed.some(r=>r.results?.some(x=>x.completed===1))}catch{}
 if(!confirmed)throw Error('Owner recovery marker not verified.');
 console.log('Requested one-time owner recovery completed or was already completed; use the existing email password reset. Subsequent deployments do not change owner credentials.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{run()}catch(e){console.error(e.message);process.exitCode=1}}
