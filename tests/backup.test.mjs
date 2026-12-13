import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { encryptBackup,decryptBackup } from '../scripts/backup-crypto.mjs';
import { permittedBackupDay } from '../scripts/backup-run.mjs';
test('Encrypted backup can be authenticated and restored into an isolated SQL database; tampering leaves no output',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'bm-crypto-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072});
 const input=join(dir,'source.sql'),backup=join(dir,'export.bmbackup'),restored=join(dir,'restore.sql');
 const sql="CREATE TABLE private_content(id TEXT PRIMARY KEY,body TEXT,attachment BLOB);\nINSERT INTO private_content VALUES('1','טקסט פרטי',X'000102FF');";
 writeFileSync(input,sql,{mode:0o600});
 const meta=await encryptBackup(input,backup,publicKey);assert.match(meta.fingerprint,/^[a-f0-9]{64}$/);assert.match(meta.digest,/^[a-f0-9]{64}$/);assert(!readFileSync(backup).includes(Buffer.from('טקסט פרטי')));
 await decryptBackup(backup,restored,privateKey);assert.equal(readFileSync(restored,'utf8'),sql);
 const db=new DatabaseSync(':memory:');try{db.exec(readFileSync(restored,'utf8'));const row=db.prepare('SELECT * FROM private_content').get();assert.equal(row.body,'טקסט פרטי');assert.deepEqual(Buffer.from(row.attachment),Buffer.from([0,1,2,255]))}finally{db.close()}
 const bad=join(dir,'bad.bmbackup'),bytes=readFileSync(backup);bytes[bytes.length-1]^=1;writeFileSync(bad,bytes);
 const missing=join(dir,'invalid.sql');await assert.rejects(()=>decryptBackup(bad,missing,privateKey));assert(!existsSync(missing));
 await assert.rejects(()=>decryptBackup(backup,restored,privateKey));assert.equal(readFileSync(restored,'utf8'),sql);
});
test('Backup schedule avoids Shabbat and diaspora festivals',()=>{
 assert.equal(permittedBackupDay(new Date('2026-12-12T15:00:00Z')),false);
 assert.equal(permittedBackupDay(new Date('2026-12-16T15:00:00Z')),true);
 assert.equal(permittedBackupDay(new Date('2026-04-02T15:00:00Z')),false);
});
