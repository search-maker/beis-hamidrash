import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neutralAddress, cloudflareApi, retirePreviousAddress } from '../scripts/address.mjs';

test('Neutral address uses beis and refuses to rename unrelated sites',async()=>{
 let renamed=false;
 const api=async path=>path.endsWith('/subdomain')?{result:{subdomain:'kashrus-rb'}}:{result:[{id:'beis-hamidrash'},{id:'another-site'}]};
 await assert.rejects(()=>neutralAddress({api,accountId:'test-account',workerName:'beis-hamidrash'}),/אתרים נוספים/);
 assert.equal(renamed,false);
});
test('Neutral address handles a taken name and verifies the actual resulting subdomain',async()=>{
 let current='kashrus-rb',updates=[];
 const api=async (path,method,body)=>{
  if(path.endsWith('/scripts'))return{result:[{id:'beit-hamidrash'},{id:'beis-hamidrash'}]};
  if(method==='PUT'){
   updates.push(body.subdomain);
   if(body.subdomain==='torah-study')throw Object.assign(Error('taken'),{codes:[10031]});
   current=body.subdomain;return{result:{subdomain:current}};
  }
  return{result:{subdomain:current}};
 };
 const url=await neutralAddress({api,accountId:'test-account',workerName:'beis-hamidrash',suffix:()=> 'abc123'});
 assert.equal(url,'https://beis-hamidrash.torah-study-abc123.workers.dev');
 assert.deepEqual(updates,['torah-study','torah-study-abc123']);
});
test('Account API authentication is used only for official Cloudflare requests',async()=>{
 let request;
 const api=cloudflareApi({type:'oauth',token:'test-token'},async(url,options)=>{request={url,options};return Response.json({success:true,result:{subdomain:'torah-study'}});});
 await api('/accounts/test-account/workers/subdomain');
 assert.equal(request.url,'https://api.cloudflare.com/client/v4/accounts/test-account/workers/subdomain');
 assert.equal(request.options.headers.Authorization,'Bearer test-token');
});

test('Old registration endpoints are disabled only after the new Worker route is active',async()=>{
 let old={enabled:true,previews_enabled:true},writes=0;
 const api=async(path,method,body)=>{
  if(path.includes('/beis-hamidrash/'))return{result:{enabled:true}};
  if(method==='POST'){writes++;old=body;}
  return{result:old};
 };
 await retirePreviousAddress({api,accountId:'test-account',workerName:'beis-hamidrash'});
 assert.deepEqual(old,{enabled:false,previews_enabled:false});assert.equal(writes,1);
 await assert.rejects(()=>retirePreviousAddress({api:async()=>({result:{enabled:false}}),accountId:'test-account',workerName:'beis-hamidrash'}),/טרם אושרה/);
 assert.equal(writes,1);
});
