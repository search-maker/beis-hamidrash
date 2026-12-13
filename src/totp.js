// RFC 6238 TOTP; the stable, private setup secret is used only as a key
// derivation input with domain separation. Never return the stored factor.
const enc=new TextEncoder(), dec=new TextDecoder();
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
export function base32(bytes){
 let bits=0,value=0,out='';
 for(const b of bytes){value=(value<<8)|b;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5}}
 if(bits)out+=alphabet[(value<<(5-bits))&31];return out;
}
function from32(s){
 let bits=0,value=0,out=[];
 for(const c of s){const n=alphabet.indexOf(c);if(n<0)throw Error('Invalid factor key');value=(value<<5)|n;bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8}}
 return new Uint8Array(out);
}
const random=n=>crypto.getRandomValues(new Uint8Array(n));
export const factorSecret=()=>base32(random(20));
async function key(env){
 if(typeof env.ADMIN_SETUP_CODE!=='string'||env.ADMIN_SETUP_CODE.length<32)throw Object.assign(Error('Factor encryption key unavailable'),{status:503});
 return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode('beit-hamidrash:totp:v1:'+env.ADMIN_SETUP_CODE)),'AES-GCM',false,['encrypt','decrypt']);
}
export async function encryptFactor(secret,uid,env){
 const iv=random(12),data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(uid)},await key(env),enc.encode(secret));
 return hex(iv)+':'+hex(data);
}
async function decryptFactor(cipher,uid,env){
 const [iv,data]=cipher.split(':');
 return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(iv),additionalData:enc.encode(uid)},await key(env),unhex(data)));
}
function equal(a,b){if(a.length!==b.length)return false;let v=0;for(let i=0;i<a.length;i++)v|=a.charCodeAt(i)^b.charCodeAt(i);return v===0}
export async function otpStep(cipher,uid,code,env,after=-1){
 if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;
 const secret=await decryptFactor(cipher,uid,env);
 const hmac=await crypto.subtle.importKey('raw',from32(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);
 const current=Math.floor(Date.now()/30000);
 for(const step of [current,current-1,current+1]){
  if(step<=after)continue;
  const counter=new ArrayBuffer(8);new DataView(counter).setBigUint64(0,BigInt(step));
  const b=new Uint8Array(await crypto.subtle.sign('HMAC',hmac,counter)),o=b[b.length-1]&15;
  const value=((b[o]&127)<<24)|(b[o+1]<<16)|(b[o+2]<<8)|b[o+3];
  if(equal(String(value%1000000).padStart(6,'0'),code))return step;
 }
 return null;
}
async function recoveryHash(uid,code){return hex(await crypto.subtle.digest('SHA-256',enc.encode('beit-hamidrash:recovery:v1:'+uid+':'+code)))}
export async function recoverySet(uid){
 const codes=Array.from({length:10},()=>hex(random(16)).match(/.{4}/g).join('-'));
 const hashes=await Promise.all(codes.map(c=>recoveryHash(uid,c.replace(/-/g,''))));
 return {codes,hashes:JSON.stringify(hashes)};
}
// Guard the current secret and previous counters to make a code single-use,
// including concurrent login requests and concurrent recovery attempts.
export async function consumeFactor(db,user,code,env){
 if(!user.totp_secret)return true;
 if(typeof code!=='string'||code.length>64)return false;
 const input=code.trim().toLowerCase().replace(/[\s-]/g,'');
 const step=await otpStep(user.totp_secret,user.id,input,env,user.totp_last_step??-1);
 if(step!==null){
  const r=await db.prepare('UPDATE users SET totp_last_step=? WHERE id=? AND totp_secret=? AND totp_last_step<? AND password_hash=?').bind(step,user.id,user.totp_secret,step,user.password_hash).run();
  return !!r.meta.changes;
 }
 if(!/^[a-f0-9]{32}$/.test(input))return false;
 const hash=await recoveryHash(user.id,input),previous=user.totp_recovery_codes||'[]',codes=JSON.parse(previous);
 if(!codes.some(x=>equal(x,hash)))return false;
 const r=await db.prepare('UPDATE users SET totp_recovery_codes=? WHERE id=? AND totp_secret=? AND totp_recovery_codes=? AND password_hash=?').bind(JSON.stringify(codes.filter(x=>!equal(x,hash))),user.id,user.totp_secret,previous,user.password_hash).run();
 return !!r.meta.changes;
}
