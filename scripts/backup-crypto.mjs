// Authenticated, hybrid encryption of an offline SQL export.
// No private key or plaintext SQL is published as an artifact.
import { createPublicKey,createPrivateKey,publicEncrypt,privateDecrypt,createCipheriv,createDecipheriv,randomBytes,createHash,constants } from 'node:crypto';
import { createReadStream,createWriteStream,readFileSync,openSync,readSync,closeSync,statSync,appendFileSync,unlinkSync,linkSync } from 'node:fs';
import { createGzip,createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
const magic=Buffer.from('BMBAK1\n');
const fingerprint=key=>createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex');
export async function encryptBackup(input,output,publicKey){
 const key=typeof publicKey==='string'?createPublicKey(publicKey):publicKey;
 if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<3072)throw Error('RSA key must be at least 3072 bits');
 const dataKey=randomBytes(32),iv=randomBytes(12);
 const wrapped=publicEncrypt({key,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},dataKey);
 const header=Buffer.from(JSON.stringify({version:1,algorithm:'RSA-OAEP-SHA256+AES-256-GCM+gzip',fingerprint:fingerprint(key),wrapped:wrapped.toString('base64'),iv:iv.toString('base64')}));
 const size=Buffer.alloc(4);size.writeUInt32BE(header.length);const aad=Buffer.concat([magic,size,header]);
 const cipher=createCipheriv('aes-256-gcm',dataKey,iv);cipher.setAAD(aad);
 let created=false;
 try{
  const fd=openSync(output,'wx',0o600);created=true;try{const {writeFileSync}=await import('node:fs');writeFileSync(fd,aad)}finally{closeSync(fd)}
  await pipeline(createReadStream(input),createGzip(),cipher,createWriteStream(output,{flags:'a',mode:0o600}));
  appendFileSync(output,cipher.getAuthTag());
  const digest=createHash('sha256');for await(const chunk of createReadStream(output))digest.update(chunk);
  return {fingerprint:fingerprint(key),digest:digest.digest('hex'),bytes:statSync(output).size};
 }catch(e){if(created)try{unlinkSync(output)}catch{}throw e}finally{dataKey.fill(0)}
}
export async function decryptBackup(input,output,privateKey){
 const key=typeof privateKey==='string'?createPrivateKey(privateKey):privateKey,fd=openSync(input,'r');let aad,header,tag,bodyStart,bodyEnd;
 try{
  const prefix=Buffer.alloc(magic.length+4);if(readSync(fd,prefix,0,prefix.length,0)!==prefix.length||!prefix.subarray(0,magic.length).equals(magic))throw Error('Not a Beis Hamidrash backup');
  const n=prefix.readUInt32BE(magic.length),size=statSync(input).size;if(n<10||n>16384||size<=prefix.length+n+16)throw Error('Invalid backup header');
  const h=Buffer.alloc(n);if(readSync(fd,h,0,n,prefix.length)!==n)throw Error('Incomplete backup');
  aad=Buffer.concat([prefix,h]);header=JSON.parse(h.toString('utf8'));
  if(header.version!==1||header.algorithm!=='RSA-OAEP-SHA256+AES-256-GCM+gzip'||header.fingerprint!==fingerprint(createPublicKey(key)))throw Error('Wrong private key or backup version');
  tag=Buffer.alloc(16);if(readSync(fd,tag,0,16,size-16)!==16)throw Error('Incomplete backup');
  bodyStart=aad.length;bodyEnd=size-17;
 }finally{closeSync(fd)}
 const dataKey=privateDecrypt({key,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},Buffer.from(header.wrapped,'base64')),iv=Buffer.from(header.iv,'base64');
 if(dataKey.length!==32||iv.length!==12)throw Error('Invalid backup encryption header');
 const decipher=createDecipheriv('aes-256-gcm',dataKey,iv);decipher.setAAD(aad);decipher.setAuthTag(tag);
 const temporary=output+'.partial-'+randomBytes(8).toString('hex');
 try{
  await pipeline(createReadStream(input,{start:bodyStart,end:bodyEnd}),decipher,createGunzip(),createWriteStream(temporary,{flags:'wx',mode:0o600}));
  // Link rather than rename: never overwrite an existing restored file.
  linkSync(temporary,output);
 }finally{try{unlinkSync(temporary)}catch{}dataKey.fill(0)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,input,keyFile,output]=process.argv.slice(2);
 if(!['encrypt','decrypt'].includes(mode)||!input||!keyFile||!output){console.error('Usage: node scripts/backup-crypto.mjs encrypt|decrypt INPUT KEY.pem OUTPUT');process.exitCode=1}
 else try{if(mode==='encrypt')console.log(await encryptBackup(input,output,readFileSync(keyFile,'utf8')));else{await decryptBackup(input,output,readFileSync(keyFile,'utf8'));console.log('Authenticated SQL backup restored locally. No live database was changed.')}}catch(e){console.error(e.message);process.exitCode=1}
}
