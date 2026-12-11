import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// Exercise first-install discovery even when the checkout has a production DB binding.
function copyInstallConfig(dir){
 const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
 config.d1_databases[0].database_id='00000000-0000-0000-0000-000000000000';
 writeFileSync(join(dir,'wrangler.jsonc'),JSON.stringify(config));
}

test('Deployment helper signs in, creates and binds D1, migrates, deploys, and preserves secrets on redeploy',()=>{
 const dir=mkdtempSync(join(tmpdir(),'beit-deploy-test-'));
 try {
  mkdirSync(join(dir,'node_modules/wrangler/bin'),{recursive:true});
  copyInstallConfig(dir);
  copyFileSync('scripts/deploy.mjs',join(dir,'deploy.mjs'));
  copyFileSync('scripts/address.mjs',join(dir,'address.mjs'));
  writeFileSync(join(dir,'node_modules/wrangler/bin/wrangler.js'),`
   const fs=require('node:fs'),crypto=require('node:crypto');
   const args=process.argv.slice(2),file='fake-state.json';
   const s=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)): {auth:false,db:false,secret:false,commands:[]};
   s.commands.push(args.join(' '));let status=0,output='';
   if(args[0]==='login') s.auth=true;
   if(args[0]==='d1'&&args[1]==='list') {
    if(!s.auth) status=1;
    else output=JSON.stringify(s.db?[{name:'beit-hamidrash-db',uuid:'11111111-2222-3333-4444-555555555555'}]:[]);
   }
   if(args[0]==='d1'&&args[1]==='create') s.db=true;
   if(args[0]==='d1'&&args[1]==='export') output='https://private-backup.example.test/?X-Amz-Signature=test-only-signature';
   if(args[0]==='secret'&&args[1]==='list') output=JSON.stringify(s.secret?[{name:'ADMIN_SETUP_CODE',type:'secret_text'}]:[]);
   if(args[0]==='secret'&&args[1]==='put'&&args[2]==='ADMIN_SETUP_CODE') {s.secret=true;s.secretHash=crypto.createHash('sha256').update(fs.readFileSync(0,'utf8').trim()).digest('hex');}
   fs.writeFileSync(file,JSON.stringify(s));if(output)process.stdout.write(output);process.exit(status);
  `);
  const run=(automatic=false)=>spawnSync(process.execPath,['deploy.mjs',...(automatic?['--yes']:[])],{cwd:dir,input:automatic?'':'yes\n',encoding:'utf8',timeout:15000,env:{...process.env,MAIL_FROM:'forum@example.test',BREVO_API_KEY:'test-only-mail-key',APP_ORIGIN:'https://example.test'}});
  let result=run();assert.equal(result.status,0,result.stderr);
  let state=JSON.parse(readFileSync(join(dir,'fake-state.json')));
  assert(state.commands.includes('login'));
  assert(state.commands.includes('d1 create beit-hamidrash-db'));
  assert(state.commands.includes('d1 migrations apply DB --remote'));
  assert(state.commands.includes('deploy'));
  assert.equal(JSON.parse(readFileSync(join(dir,'wrangler.jsonc'))).d1_databases[0].database_id,'11111111-2222-3333-4444-555555555555');
  const codeFile=readFileSync(join(dir,'owner-setup-code.txt'),'utf8');
  const key=codeFile.trim().split('\n').at(-1);assert.equal(key.length,64);
  assert.equal(createHash('sha256').update(key).digest('hex'),state.secretHash);
  assert(!result.stdout.includes(key),'Setup secret must not be printed');
  assert(!result.stdout.includes('X-Amz-Signature'),'Signed backup download links must not be printed in public CI logs');
  // Simulate a fresh extraction with a database already created by a prior attempt.
  copyInstallConfig(dir);
  result=run(true);assert.equal(result.status,0,result.stderr);
  state=JSON.parse(readFileSync(join(dir,'fake-state.json')));
  assert.equal(state.commands.filter(x=>x==='secret put ADMIN_SETUP_CODE').length,1);
  assert.equal(state.commands.filter(x=>x==='d1 create beit-hamidrash-db').length,1);
  assert(state.commands.includes('d1 migrations apply DB --remote --force'));
  assert.equal(readFileSync(join(dir,'owner-setup-code.txt'),'utf8'),codeFile);
 } finally {rmSync(dir,{recursive:true,force:true});}
});

test('Missing mail setup stops an upgrade before changing the database or the live Worker',()=>{
 const dir=mkdtempSync(join(tmpdir(),'beit-mail-preflight-'));
 try{
  mkdirSync(join(dir,'node_modules/wrangler/bin'),{recursive:true});
  for(const file of ['deploy.mjs','address.mjs'])copyFileSync('scripts/'+file,join(dir,file));
  copyInstallConfig(dir);
  writeFileSync(join(dir,'node_modules/wrangler/bin/wrangler.js'),`const fs=require('node:fs');const args=process.argv.slice(2);fs.appendFileSync('calls.txt',args.join(' ')+'\\n');if(args.includes('--json')||args[0]==='secret')process.stdout.write('[]');`);
  const env={...process.env};for(const key of ['BREVO_API_KEY','RESEND_API_KEY','MAIL_FROM'])delete env[key];
  const result=spawnSync(process.execPath,['deploy.mjs','--yes'],{cwd:dir,encoding:'utf8',env,timeout:10000});
  assert.equal(result.status,1);assert.match(result.stderr,/נדרש לחבר דואר/);
  const calls=readFileSync(join(dir,'calls.txt'),'utf8');
  assert(!calls.includes('d1 create'));assert(!calls.includes('migrations apply'));assert(!calls.split('\n').includes('deploy'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
