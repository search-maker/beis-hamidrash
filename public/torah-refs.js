/* Independent Hebrew reference recognizer. No Otzaria code or data included. */
(()=>{
'use strict';
const q='["״׳\\x27]?', space='[\\s\\u00a0]+', heb='[א-ת]{1,3}(?:["״׳\\x27][א-ת]{1,2})?["״׳\\x27]?', num='(?:[1-9][0-9]{0,2}|'+heb+')';
const escapeRe=s=>s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&');
const alias=s=>escapeRe(s).replace(/["״׳']/g,q).replace(/ +/g,space);
const values={א:1,ב:2,ג:3,ד:4,ה:5,ו:6,ז:7,ח:8,ט:9,י:10,כ:20,ך:20,ל:30,מ:40,ם:40,נ:50,ן:50,ס:60,ע:70,פ:80,ף:80,צ:90,ץ:90,ק:100,ר:200,ש:300,ת:400};
function number(s){
 if(!s)return null;
 if(/^[1-9]\d{0,2}$/.test(s))return +s;
 const plain=s.replace(/["״׳']/g,'');
 let last=Infinity,total=0;
 for(const ch of plain){const v=values[ch];if(!v||v>last)return null;last=v;total+=v;}
 return total||null;
}
const talmud=[
 ['Berakhot',64,'ברכות'],['Shabbat',157,'שבת'],['Eruvin',105,'עירובין'],['Pesachim',121,'פסחים'],['Shekalim',22,'שקלים'],['Yoma',88,'יומא'],['Sukkah',56,'סוכה'],['Beitzah',40,'ביצה'],['Rosh Hashanah',35,'ראש השנה','ר"ה'],['Taanit',31,'תענית'],['Megillah',32,'מגילה'],['Moed Katan',29,'מועד קטן','מו"ק'],['Chagigah',27,'חגיגה'],['Yevamot',122,'יבמות'],['Ketubot',112,'כתובות'],['Nedarim',91,'נדרים'],['Nazir',66,'נזיר'],['Sotah',49,'סוטה'],['Gittin',90,'גיטין'],['Kiddushin',82,'קידושין','קדושין'],['Bava Kamma',119,'בבא קמא','ב"ק'],['Bava Metzia',119,'בבא מציעא','ב"מ'],['Bava Batra',176,'בבא בתרא','ב"ב'],['Sanhedrin',113,'סנהדרין'],['Makkot',24,'מכות'],['Shevuot',49,'שבועות'],['Avodah Zarah',76,'עבודה זרה','ע"ז'],['Horayot',14,'הוריות'],['Zevachim',120,'זבחים'],['Menachot',110,'מנחות'],['Chullin',142,'חולין'],['Bekhorot',61,'בכורות'],['Arakhin',34,'ערכין'],['Temurah',34,'תמורה'],['Keritot',28,'כריתות'],['Meilah',22,'מעילה'],['Tamid',33,'תמיד'],['Niddah',73,'נדה','נידה']
];
// Shekalim is Yerushalmi, not Babylonian; leave it out until edition mapping is defined.
const rules=[];
function add(names, tail, resolve){
 for(const name of names)rules.push({re:new RegExp('(?<![א-תA-Za-z0-9])'+'(?:ו)?'+alias(name)+tail+'(?![א-תA-Za-z0-9])','gu'),resolve});
}
for(const [title,max,...names] of talmud){
 if(title==='Shekalim')continue;
 for(const [commentator,...prefixes] of [['Rashi','רש"י'],['Tosafot','תוס\'','תוספות']]){
   if(['Tamid','Nedarim','Nazir','Meilah'].includes(title))continue;
   add(prefixes.flatMap(p=>names.map(n=>p+' '+n)),space+'(?:דף'+space+')?('+num+')(?:'+space+'(?:ע'+q+'([אב])|עמוד'+space+'([אב]))|([.:]))',
   m=>{const n=number(m[1]);return n>=2&&n<=max?commentator+' on '+title+'.'+n+((m[2]||m[3])==='ב'||m[4]===':'?'b':'a'):null;});
 }
 add(names,space+'(?:דף'+space+')?('+num+')(?:'+space+'(?:ע'+q+'([אב])|עמוד'+space+'([אב]))|([.:]))',
 m=>{const n=number(m[1]);return n>=2&&n<=max&&(title!=='Tamid'||n>=25)?title+'.'+n+((m[2]||m[3])==='ב'||m[4]===':'?'b':'a'):null;});
}
const siman=space+'(?:סי'+q+'|סימן)'+space+'('+num+')';
const seif='(?:'+space+'(?:סעי'+q+'|סעיף|ס'+q+')'+space+'('+num+'))?';
const sk='(?:'+space+'(?:סק'+q+'|ס'+q+'ק'+q+'|סעיף קטן'+space+')\\s*('+num+'))?';
for(const [title,max,...names] of [
 ['Shulchan Arukh, Choshen Mishpat',427,'שו"ע חו"מ','שו"ע חושן משפט','שולחן ערוך חושן משפט','שו"ע ח"מ'],
 ['Shulchan Arukh, Orach Chayim',697,'שו"ע או"ח','שו"ע אורח חיים','שולחן ערוך אורח חיים'],
 ['Shulchan Arukh, Yoreh Deah',403,'שו"ע יו"ד','שו"ע יורה דעה','שולחן ערוך יורה דעה'],
 ['Shulchan Arukh, Even HaEzer',178,'שו"ע אה"ע','שו"ע אבה"ע','שולחן ערוך אבן העזר'],
 ['Ketzot HaChoshen',427,'קצות החושן','קצות'],
 ['Netivot HaMishpat, Beurim',427,'נתיבות המשפט ביאורים','נתיבות הביאורים'],
 ['Siftei Kohen on Shulchan Arukh, Choshen Mishpat',427,'ש"ך חו"מ','ש"ך ח"מ'],
 ['Siftei Kohen on Shulchan Arukh, Yoreh Deah',403,'ש"ך יו"ד'],
 ['Meirat Einayim on Shulchan Arukh, Choshen Mishpat',427,'סמ"ע'],
 ['Mishnah Berurah',697,'משנה ברורה','מ"ב']
]){
 const comment=!title.startsWith('Shulchan Arukh');
 add(names,siman+(comment?sk:seif),m=>{
 const n=number(m[1]), k=number(m[2]);
 return n>=1&&n<=max&&(!m[2]||k>=1)?title+'.'+n+(k?'.'+k:''):null;
 });
}
for(const [title,...names] of [
 ['Marriage','אישות'],['Divorce','גירושין','גרושין'],['Foundations of the Torah','יסודי התורה'],['Sabbath','שבת'],['Prayer and the Priestly Blessing','תפילה','תפלה'],['Repentance','תשובה'],['Sales','מכירה'],['Creditor and Debtor','מלוה ולוה','מלווה ולווה'],['Robbery and Lost Property','גזלה ואבדה','גזילה ואבידה'],['Theft','גניבה'],['Agents and Partners','שלוחין ושותפין'],['Hiring','שכירות'],['Damages to Property','נזקי ממון'],['Human Dispositions','דעות'],['Forbidden Intercourse','איסורי ביאה'],['Blessings','ברכות'],['Torah Study','תלמוד תורה'],['Circumcision','מילה'],['Testimony','עדות'],['The Sanhedrin and the Penalties within Their Jurisdiction','סנהדרין'],['Kings and Wars','מלכים']
]){
 const prefixes=names.flatMap(n=>['רמב"ם הל\' '+n,'רמב"ם הלכות '+n,'רמב"ם '+n]);
 add(prefixes,space+'(?:פ'+q+'|פרק'+space+')('+num+')(?:'+space+'(?:ה'+q+'|הלכה'+space+')('+num+'))?',m=>{
 const n=number(m[1]),k=number(m[2]);return n&&n<=40&&(!m[2]||k&&k<=100)?'Mishneh Torah, '+title+'.'+n+(k?'.'+k:''):null;});
}
for(const [title,max,...names] of [
 ['Genesis',50,'בראשית'],['Exodus',40,'שמות'],['Leviticus',27,'ויקרא'],['Numbers',36,'במדבר'],['Deuteronomy',34,'דברים'],['Joshua',24,'יהושע'],['Judges',21,'שופטים'],['Isaiah',66,'ישעיה','ישעיהו'],['Jeremiah',52,'ירמיה','ירמיהו'],['Ezekiel',48,'יחזקאל'],['Psalms',150,'תהלים','תהילים'],['Proverbs',31,'משלי'],['Job',42,'איוב'],['Esther',10,'אסתר'],['Ruth',4,'רות'],['Ecclesiastes',12,'קהלת']
]){
 add(names,space+'(?:פרק'+space+')?('+num+')(?:\\s*[,،:]\\s*|'+space+'(?:פסוק'+space+'))('+num+')',m=>{
 const n=number(m[1]),k=number(m[2]);return n&&n<=max&&k&&k<=176?title+'.'+n+'.'+k:null;});
}
const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function find(text){
 text=String(text??'');
 const urls=[...text.matchAll(/https?:\/\/[^\s]+/gi)].map(m=>[m.index,m.index+m[0].length]);
 const found=[];
 for(const {re,resolve} of rules)for(const m of text.matchAll(re)){
 const start=m.index,end=start+m[0].length;
 if(urls.some(([a,b])=>start<b&&end>a))continue;
 const ref=resolve(m);if(ref)found.push({start,end,text:m[0],ref});
 }
 found.sort((a,b)=>a.start-b.start||b.end-a.end);
 let end=0;return found.filter(x=>{if(x.start<end)return false;end=x.end;return true;});
}
const href=ref=>/^Otzaria\./.test(ref)?'#':'https://www.sefaria.org/'+encodeURIComponent(ref.replace(/ /g,'_'))+'?lang=he';
function render(text){text=String(text??'');let out='',at=0;for(const x of find(text)){out+=html(text.slice(at,x.start))+'<a class="torah-reference" data-torah-ref="'+html(x.ref)+'" href="'+html(href(x.ref))+'" target="_blank" rel="noopener noreferrer" title="עיון במראה המקום">'+html(x.text)+'</a>';at=x.end;}return out+html(text.slice(at));}
globalThis.TorahRefs=Object.freeze({find,render,href,number});
if(typeof document==='undefined')return;
function sourceCredit(result){
 return result.provider==='otzaria'?[result.credit,result.version,result.license,result.attribution].filter(Boolean).join(' · '):['ספריא',result.version,result.license].filter(Boolean).join(' · ');
}
function correctionControl(container,ref,result){
 const box=document.createElement('div'),button=document.createElement('button');
 button.type='button';button.className='mini-btn';button.textContent='דיווח על טעות בספר';box.append(button);container.append(box);
 button.onclick=()=>{
   button.hidden=true;
   const form=document.createElement('div');form.className='formgrid';
   const notice=document.createElement('p');notice.textContent='הדיווח יועבר למאגרי הספרים המתאימים, ללא פרטי החשבון. נדרש חשבון מאושר. נא לא לכלול פרטים אישיים.';form.append(notice);
   const fields={};
   for(const [key,label,max,required] of [['original','הנוסח הקיים (קטע קצר)',500,true],['correction','התיקון המוצע',1000,true],['note','הערה ומקור לתיקון (רשות)',500,false]]){
    const l=document.createElement('label');l.textContent=label;const input=document.createElement('textarea');input.maxLength=max;if(required)input.setAttribute('aria-required','true');input.rows=2;fields[key]=input;l.append(input);form.append(l);
   }
   const send=document.createElement('button');send.type='button';send.className='btn';send.textContent='שליחת דיווח';
   const cancel=document.createElement('button');cancel.type='button';cancel.className='mini-btn';cancel.textContent='ביטול';
   const status=document.createElement('p');status.setAttribute('role','status');
   cancel.onclick=()=>{form.remove();button.hidden=false};form.append(send,cancel,status);box.append(form);fields.original.focus();
   send.onclick=async e=>{e.preventDefault();e.stopPropagation();if(!fields.original.value.trim()||!fields.correction.value.trim()){status.textContent='יש למלא את הנוסח הקיים ואת התיקון המוצע.';return;}send.disabled=true;cancel.disabled=true;
     try{
       const response=await fetch('/api/source-correction',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({ref,provider:result.provider||'sefaria',version:result.version||'',...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]))})});
       const data=await response.json();if(!response.ok||!data.queued)throw Error(data.error||data.message||'לא ניתן לקלוט את הדיווח.');
       const p=document.createElement('p');p.textContent='הדיווח נקלט והועבר לתור השליחה.';box.replaceChildren(p);
     }catch(e){status.textContent=e.message;send.disabled=false;cancel.disabled=false}
   };
 };
}
globalThis.SourceReader=Object.freeze({sourceCredit,correctionControl});
let generation=0, lastFocus=null;
document.addEventListener('click',async e=>{
 const a=e.target.closest?.('a[data-torah-ref]');
 if(!a||e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button!==0)return;
 const dialog=document.querySelector('#torahReader');
 if(!dialog?.showModal)return;
 e.preventDefault();lastFocus=a;
 const current=++generation, title=dialog.querySelector('h2'), body=dialog.querySelector('.torah-reader-text'), credit=dialog.querySelector('.torah-reader-credit'), link=dialog.querySelector('a');
 title.textContent=a.textContent;link.href=a.href;link.hidden=a.dataset.torahRef.startsWith('Otzaria.');body.textContent='טוען את לשון המקור…';credit.textContent='';dialog.querySelector('.source-correction-slot').replaceChildren();
 if(!dialog.open)dialog.showModal();
 try{
 const response=await fetch('/api/source-preview?ref='+encodeURIComponent(a.dataset.torahRef),{credentials:'same-origin'});
 const result=await response.json();
 if(current!==generation||!dialog.open)return;
 if(!response.ok||!result.paragraphs?.length)throw Error();
 title.textContent=result.title||a.textContent;body.replaceChildren();
 for(const line of result.paragraphs){const p=document.createElement('p');p.textContent=line;body.append(p);}
 credit.textContent=sourceCredit(result)+(result.truncated?' · מוצג קטע בלבד':'');
 const slot=dialog.querySelector('.source-correction-slot');
 correctionControl(slot,a.dataset.torahRef,result);
 if(a.dataset.torahRef.startsWith('Otzaria.')){
  const [prefix,book,page]=a.dataset.torahRef.split('.');
  const nav=document.createElement('div');nav.className='formactions';
  for(const [label,n] of [['קטע קודם',Number(page)-1],['קטע הבא',Number(page)+1]]){
   if(n<1)continue;
   const next=document.createElement('a');next.className='btn outline';next.href='#';next.dataset.torahRef=prefix+'.'+book+'.'+n;next.textContent=label;nav.append(next);
  }slot.prepend(nav);
 }
 }catch{if(current===generation&&dialog.open)body.textContent='אין תצוגה מקומית זמינה למראה מקום זה. ניתן לעיין במקור באמצעות הקישור לספריא.';}
});
document.addEventListener('DOMContentLoaded',()=>{
 const dialog=document.querySelector('#torahReader');if(!dialog)return;
 dialog.querySelector('button').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>{generation++;lastFocus?.focus();lastFocus=null;});
});
})();
