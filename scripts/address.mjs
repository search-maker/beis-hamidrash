import { randomBytes } from 'node:crypto';

// Account-level workers.dev names are shared by every Worker in the account.
// Refuse to rename an account that contains unrelated Workers.
export async function checkNeutralAddress({api,accountId,workerName,previousWorkerName='beit-hamidrash'}) {
 const root='/accounts/'+encodeURIComponent(accountId);
 const current=(await api(root+'/workers/subdomain')).result?.subdomain;
 if(typeof current!=='string') throw Error('לא ניתן לקרוא את כתובת workers.dev של החשבון.');
 if(!/kashrus-rb|beit/i.test(current)) return current;
 const response=await api(root+'/workers/scripts');
 if(!Array.isArray(response.result)) throw Error('לא ניתן לוודא אילו אתרים נוספים קיימים בחשבון. הכתובת לא שונתה.');
 const scripts=response.result;
 if((response.result_info?.total_count??scripts.length)>scripts.length || (response.result_info?.total_pages??1)>1 || scripts.length>=100)
  throw Error('נדרש לבדוק את כל האתרים בחשבון לפני שינוי הכתובת המשותפת.');
 const others=scripts.filter(s=>![workerName,previousWorkerName].includes(s.id??s.name));
 if(others.length) throw Error('בחשבון קיימים אתרים נוספים. שינוי הכתובת המשותפת לא בוצע כדי לא לשנות את כתובותיהם.');
 return current;
}
export async function neutralAddress({api,accountId,workerName,previousWorkerName='beit-hamidrash',preferred='torah-study',suffix=()=>randomBytes(3).toString('hex')}) {
 const current=await checkNeutralAddress({api,accountId,workerName,previousWorkerName});
 const root='/accounts/'+encodeURIComponent(accountId);
 if(!/kashrus-rb|beit/i.test(current)) return `https://${workerName}.${current}.workers.dev`;
 for(let attempt=0;attempt<3;attempt++) {
  const candidate=attempt===0?preferred:preferred+'-'+suffix();
  try {
   await api(root+'/workers/subdomain','PUT',{subdomain:candidate});
   const actual=(await api(root+'/workers/subdomain')).result?.subdomain;
   if(actual!==candidate) throw Error('Cloudflare טרם אישר את שינוי הכתובת.');
   return `https://${workerName}.${actual}.workers.dev`;
  } catch(error) {if(error.codes?.includes(10031)) continue; throw error;}
 }
 throw Error('השמות הניטרליים שנבדקו תפוסים. הכתובת הישנה נשמרה.');
}

export function cloudflareApi(credentials,fetcher=fetch) {
 if(!credentials.token || !['oauth','api_token'].includes(credentials.type)) throw Error('נדרש חיבור Cloudflare באמצעות OAuth או API Token.');
 return async (path,method='GET',body)=>{
  const response=await fetcher('https://api.cloudflare.com/client/v4'+path,{
   method,headers:{Authorization:'Bearer '+credentials.token,'Content-Type':'application/json'},
   body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)
  });
  let value;try{value=await response.json();}catch{throw Error('Cloudflare החזיר תשובה לא תקינה.');}
  if(!response.ok || !value.success) {
   const error=Error('פעולת Cloudflare נכשלה (HTTP '+response.status+').');
   error.codes=(value.errors||[]).map(x=>x.code);error.status=response.status;throw error;
  }
  return value;
 };
}

export async function retirePreviousAddress({api,accountId,workerName,previousWorkerName='beit-hamidrash'}) {
 if(workerName===previousWorkerName)return;
 const root='/accounts/'+encodeURIComponent(accountId)+'/workers/scripts/';
 const active=(await api(root+encodeURIComponent(workerName)+'/subdomain')).result;
 if(active?.enabled!==true)throw Error('הכתובת החדשה טרם אושרה כפעילה. הכתובת הישנה נשמרה.');
 const previous=root+encodeURIComponent(previousWorkerName)+'/subdomain';
 let old;try{old=(await api(previous)).result;}catch(error){if(error.status===404)return;throw error;}
 if(old?.enabled===false&&old?.previews_enabled===false)return;
 await api(previous,'POST',{enabled:false,previews_enabled:false});
 const after=(await api(previous)).result;
 if(after?.enabled!==false||after?.previews_enabled!==false)throw Error('Cloudflare לא אישר את סגירת הכתובת הישנה.');
}
