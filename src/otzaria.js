// Independently written adapter. No Otzaria materials are included.
export const isLibraryRef=ref=>typeof ref==='string'&&/^Otzaria\.[a-f0-9]{32}\.[1-9]\d{0,5}$/.test(ref);
export const validSourceRef=ref=>isLibraryRef(ref)||typeof ref==='string'&&ref.length<=150&&/^[A-Za-z][A-Za-z ,'-]+\.[1-9]\d{0,2}(?:[ab]|\.[1-9]\d{0,2})?$/.test(ref);
export const otzariaCredit="התכנים שלפניכם נאספו, מוינו, סוננו ונערכו בעמל רב ובמסירות על ידי צוות פרויקט 'אוצריא' (otzaria.org).";
export async function activeOtzaria(db){
 return !!await db.prepare('SELECT 1 FROM otzaria_releases WHERE active=1').first();
}
export async function otzariaPreview(db,ref){
 if(!validSourceRef(ref))return null;
 const row=await db.prepare(`SELECT p.title,p.version,p.paragraphs,b.license,b.attribution
 FROM otzaria_passages p JOIN otzaria_books b ON b.release_id=p.release_id AND b.book_id=p.book_id
 JOIN otzaria_releases r ON r.release_id=p.release_id
 WHERE r.active=1 AND p.ref=? AND length(trim(r.permission_ref))>0 AND length(trim(r.netfree_verified))>0
 AND length(trim(b.redistribution_evidence))>0`).bind(ref).first();
 if(!row)return null;
 let all;try{all=JSON.parse(row.paragraphs)}catch{return null}
 if(!Array.isArray(all)||!all.length||all.some(s=>typeof s!=='string'))return null;
 let remaining=12000;const paragraphs=[];
 for(const s of all){if(remaining<=0||paragraphs.length>=100)break;if(!s.trim())continue;const part=s.slice(0,remaining);paragraphs.push(part);remaining-=part.length;}
 if(!paragraphs.length)return null;
 return {provider:'otzaria',title:row.title,version:row.version,license:row.license,attribution:row.attribution,credit:otzariaCredit,paragraphs,truncated:paragraphs.length<all.length||remaining===0};
}

export async function libraryCatalog(db,q){
 const active=await activeOtzaria(db);if(!active)return {active:false,books:[]};
 const rows=await db.prepare("SELECT b.book_id,b.title,b.page_count FROM otzaria_books b JOIN otzaria_releases r ON r.release_id=b.release_id WHERE r.active=1 AND b.page_count>0 AND instr(b.title,?)>0 ORDER BY b.title,b.book_id LIMIT 51").bind(q).all();
 return {active:true,books:rows.results.slice(0,50).map(b=>({title:b.title,ref:'Otzaria.'+b.book_id+'.1',pages:b.page_count})),more:rows.results.length>50};
}
