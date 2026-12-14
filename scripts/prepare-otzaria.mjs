// Build a local SQL import from a manually authorized, normalized export.
import {readFileSync,writeFileSync} from 'node:fs';
import {validSourceRef} from '../src/otzaria.js';
const [input,output]=process.argv.slice(2);
if(!process.argv.includes('--small-local-test'))throw Error('Use the R2 archive importer for production; legacy SQL mode is for small local tests only.');
if(!input||!output)throw Error('Usage: node scripts/prepare-otzaria.mjs approved.json import.sql');
const data=JSON.parse(readFileSync(input,'utf8'));
function required(v,max){if(typeof v!=='string'||!v.trim()||v.length>max||v.includes('\0'))throw Error('Invalid or missing required field');return v;}
const sql=v=>"'"+v.replaceAll("'","''")+"'";
const release=required(data.releaseId,100);
if(!/^[A-Za-z0-9._-]+$/.test(release))throw Error('Invalid release identifier');
if(data.writtenPermission!==true||data.netfreeConfirmed!==true||data.nonCommercial!==true)throw Error('Written permission, NetFree and non-commercial confirmation required');
const permission=required(data.permissionRef,500),netfree=required(data.netfreeEvidence,500);
if(!Array.isArray(data.books)||!data.books.length)throw Error('No explicitly approved books');
const lines=['INSERT INTO otzaria_releases(release_id,permission_ref,netfree_verified) VALUES('+[release,permission,netfree].map(sql).join(',')+');'];
const ids=new Set(),refs=new Set();
for(const b of data.books){
 const book=required(b.id,200);
 if(ids.has(book)||b.redistributionAllowed!==true||b.private!==false)throw Error('Duplicate, private, or unapproved book: '+book);
 ids.add(book);
 const evidence=required(b.redistributionEvidence,1000),license=required(b.license,300),attribution=required(b.attribution,1500);
 lines.push('INSERT INTO otzaria_books(release_id,book_id,redistribution_evidence,license,attribution) VALUES('+[release,book,evidence,license,attribution].map(sql).join(',')+');');
 if(!Array.isArray(b.passages)||!b.passages.length)throw Error('Missing passages for '+book);
 for(const p of b.passages){
  if(!validSourceRef(p.ref)||refs.has(p.ref))throw Error('Invalid or duplicate reference: '+p.ref);
  refs.add(p.ref);
  if(!Array.isArray(p.paragraphs)||!p.paragraphs.length||p.paragraphs.length>1000||p.paragraphs.some(s=>typeof s!=='string'||!s.trim()||s.includes('\0')))throw Error('Invalid paragraphs');
  const paragraphs=JSON.stringify(p.paragraphs);if(new TextEncoder().encode(paragraphs).length>60000)throw Error('Passage exceeds import size limit: '+p.ref);
  lines.push('INSERT INTO otzaria_passages(release_id,book_id,ref,title,version,paragraphs) VALUES('+[release,book,p.ref,required(p.title,200),required(p.version,200),paragraphs].map(sql).join(',')+');');
 }
}
writeFileSync(output,lines.join('\n')+'\n',{flag:'wx',mode:0o600});
console.log('Prepared inactive release '+release+' ('+refs.size+' passages). Review before importing; never commit this file.');
