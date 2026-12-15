(()=>{'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], data=JSON.parse($('#catalog').textContent), preview=location.protocol==='file:'||document.documentElement.dataset.preview==='true';
const identityRule="אסור למשתתף לכתוב באותה סוגיא תחת שני שמות או יותר. כל משתתף יכתוב תחת שם אחד בלבד, ולא יפתח חשבונות נוספים כדי להציג את דבריו בסוגיא בשם אחר. הכינוי שנבחר בהרשמה קבוע ואינו ניתן לשינוי.";
const scopeRule="אין לפתוח או לנהל בבית המדרש שום סוגיא בענייני השקפה, וכל שכן בענין אשר העיסוק בו נחשב לדבר פסול אף אצל חלק מכלל ישראל מחמת השקפתם, כגון עניינים הקשורים באיזה אופן לציונות, דיון בקדמות ספר הזוהר וכיוצא בהם. בית המדרש נועד לבירור סוגיות בהלכה, ואין לפתוח דיון בעניינים אלו אף במסווה של בירור הלכתי.";
let privateGeneration=0,privateCount=0,privateUid=null;
const activeDrafts=new Set();
let atLatest=false,latestReturn='#home',atAdmin=false,adminSerial=0,adminCount=null,adminCountUid=null,adminCountRequest=0;
let mergedAliases=new Map(),directoryNodes=[],topicCache=new Map(),topicRequests=new Map(),catalogGeneration=0,navigationSerial=0,homePage=0,homeQuery='';
let branchPage=0,branchAuthor=null,branchComments=0,branchFocus=null,progressMap=new Map(),progressTopic=null,progressRequest=0;
let booting=true,branchLoaded=false,atHome=false,studyNodes=[],studyResources=[],personalItems=[],searchTimer=null,searchGeneration=0;
let topic=data.topics[0], branch=null, chapter=null, me=null, online=false, ownerReady=false, live={positions:[],comments:[],editorial:null}, seq=0, target=null, replyComment=null, replyQuote='', draft='', opened=new Set(), timer;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=x=>String(x??'').toLowerCase().replace(/[\u0591-\u05c7"'״׳]/g,'').trim(), flat=t=>t.chapters.flatMap(c=>c.branches.map(b=>({c,b}))), lines=x=>String(x??'').split(/\n+/).map(y=>y.trim()).filter(Boolean), fmt=x=>{try{return new Intl.DateTimeFormat('he-IL',{dateStyle:'medium',timeStyle:'short'}).format(new Date(x))}catch{return ''}};
const name=p=>p.name||data.legacyUsers.find(u=>u.id===p.userId)?.name||'דוגמה', status={open:'בבירור',disputed:'במחלוקת',agreed:'סוכם',partial:'נענה חלקית',withdrawn:'נמשך'};
function url(x){try{const u=new URL(x);return /^https?:$/.test(u.protocol)?u.href:null}catch{return null}}
const citePlain=x=>String(x??'').split(/(https?:\/\/[^\s<>"']+)/g).map(v=>{
 try{const u=new URL(v);if(u.origin===location.origin&&u.pathname===location.pathname&&/^#[a-z0-9_-]+(?:\/[a-z0-9_:-]*){0,4}$/i.test(u.hash))return '<a class="study-reference" href="'+esc(u.href)+'">'+esc(v)+'</a>'}catch{}
 return globalThis.TorahRefs?.render(v)??esc(v);
}).join('');
function citeText(x){
 const inline=s=>s.split(/(\*\*[^*\n]+\*\*)/g).map(v=>v.startsWith('**')&&v.endsWith('**')&&v.length>4?'<strong>'+citePlain(v.slice(2,-2))+'</strong>':citePlain(v)).join('');
 return String(x??'').split('\n').map(s=>s.startsWith('## ')?'<strong class="study-inline-heading">'+inline(s.slice(3))+'</strong>':s.startsWith('> ')?'<span class="study-inline-quote">'+inline(s.slice(2))+'</span>':inline(s)).join('\n');
}
function src(s){const m=String(s).match(/https?:\/\/[^\s]+/),u=m&&url(m[0]);return u?`${citeText(String(s).replace(m[0],''))} <a href="${esc(u)}" target="_blank" rel="noopener noreferrer">פתיחת מקור ↗</a>`:citeText(s)}
function toast(s){clearTimeout(timer);$('#toast').hidden=false;$('#toast').textContent=s;timer=setTimeout(()=>$('#toast').hidden=true,4800)}
function notice(s){$('#systemNotice').textContent=s;$('#systemNotice').hidden=!s}
const readerViewRequested=()=>{try{return sessionStorage.getItem('bm-reader-view')==='1'}catch{return false}};
let readerView=false;
function toggleReaderView(enable){try{if(enable)sessionStorage.setItem('bm-reader-view','1');else sessionStorage.removeItem('bm-reader-view');location.hash=location.hash==='#admin'?'#home':location.hash;location.reload()}catch{toast('לא ניתן לשמור את מצב התצוגה בדפדפן זה.')}}
async function api(path,method='GET',body){if(readerView&&method!=='GET'&&path!=='logout')throw Error('תצוגת משתתף — לקריאה בלבד.');if(preview)throw Error('תצוגה מקומית בלבד');let r;try{r=await fetch('/api/'+path,{method,credentials:'same-origin',headers:{...(body?{'Content-Type':'application/json'}:{}),...(readerViewRequested()?{'X-Study-Reader-View':'1'}:{})},body:body?JSON.stringify(body):undefined})}catch{throw Error('אין חיבור לשרת; הפעולה לא נשמרה.')}let j;try{j=await r.json()}catch{throw Error('השרת טרם הוגדר.')}if(!r.ok)throw Error(j.error||'הפעולה נכשלה.');return j}
function modal(t,h){flushWritingDrafts();$('#modalTitle').textContent=t;$('#modalBody').innerHTML=h;if(!$('#modal').open)$('#modal').showModal()}
function close(){flushWritingDrafts();if($('#modal').open)$('#modal').close()}
const field=(label,k,type='text',v='',attrs='')=>`<label class="field">${esc(label)}<input name="${k}" type="${type}" value="${esc(v)}" ${attrs}></label>`, area=(label,k,v='',attrs='')=>`<label class="field">${esc(label)}<textarea name="${k}" ${attrs}>${esc(v)}</textarea></label>`, options=(o,v)=>Object.entries(o).map(([k,l])=>`<option value="${esc(k)}" ${v===k?'selected':''}>${esc(l)}</option>`).join(''), sel=(label,k,o,v)=>`<label class="field">${esc(label)}<select name="${k}">${options(o,v)}</select></label>`, end=(s='שמירה')=>`<div class="formerror" role="alert"></div><button class="btn" type="submit">${esc(s)}</button>`, val=(f,k)=>String(f.get(k)||'');
function wire(id,fn){const f=$(id);installWritingTools(f);const draftControl=installDraft(f);f.onsubmit=async ev=>{ev.preventDefault();if(!f.reportValidity())return;const b=f.querySelector('[type=submit]'),error=f.querySelector('.formerror');b.disabled=true;if(error)error.textContent='';draftControl?.pause();try{await fn(new FormData(f));draftControl?.published()}catch(e){draftControl?.resume();if(error)error.textContent=e.message;else toast(e.message)}finally{b.disabled=false}}}
function installWritingTools(form){
 if(!form||form.dataset.writingTools||!['posForm','commentForm','studySummaryForm','proofReplyForm','studyResourceForm','studyNodeForm','studyItemForm','editorForm'].includes(form.id))return;
 form.dataset.writingTools='1';
 for(const input of form.querySelectorAll('textarea')){
  if(input.name==='quotation'||input.name==='sources'||input.name==='questions'||input.name==='agreements')continue;
  const bar=document.createElement('div');bar.className='writing-toolbar study-buttons';
  const button=(label,fn)=>{const b=document.createElement('button');b.type='button';b.className='mini-btn';b.textContent=label;b.onmousedown=e=>e.preventDefault();b.onclick=fn;bar.append(b);return b};
  const insert=(start,end='')=>{const a=input.selectionStart,b=input.selectionEnd,value=input.value.slice(a,b);input.setRangeText(start+value+end,a,b,'end');input.dispatchEvent(new Event('input',{bubbles:true}));input.focus()};
  button('הדגשה',()=>insert('**','**'));button('כותרת',()=>insert('\n## ','\n'));button('ציטוט',()=>insert('\n> '));button('סעיף',()=>insert('\nא] '));button('הערה',()=>insert('\n[הערה] '));
  const preview=document.createElement('div');preview.className='writing-preview study-text';preview.hidden=true;
  button('תצוגה מקדימה',()=>{preview.hidden=!preview.hidden;preview.innerHTML=citeText(input.value)||'<span class="muted">אין תוכן.</span>'});
  input.addEventListener('input',()=>{if(!preview.hidden)preview.innerHTML=citeText(input.value)});
  const lookup=document.createElement('div');lookup.className='source-lookup';lookup.hidden=true;
  const query=document.createElement('input');query.type='search';query.placeholder='למשל: ב״מ עא ע״ב';query.setAttribute('aria-label','מראה מקום לאיתור');lookup.append(query);
  const result=document.createElement('div');result.className='study-text';result.setAttribute('aria-live','polite');
  const find=document.createElement('button');find.type='button';find.className='mini-btn';find.textContent='עיון במקור';lookup.append(find,result);
  find.onclick=async()=>{const refs=globalThis.TorahRefs?.find(query.value)||[];result.replaceChildren();if(!refs.length){result.textContent='מראה מקום זה טרם מזוהה. נסו מראה מקום מלא.';return}
   const ref=refs[0];find.disabled=true;result.textContent='טוען את המקור…';
   try{const r=await api('source-preview?ref='+encodeURIComponent(ref.ref));result.replaceChildren();const link=document.createElement('a');link.href=globalThis.TorahRefs.href(ref.ref);link.target='_blank';link.rel='noopener noreferrer';link.textContent='עיון בספריא';result.append(link);if(r.paragraphs?.length){const text=r.paragraphs.join('\n');const p=document.createElement('p');p.textContent=text;result.append(p);const credit=document.createElement('p');credit.className='muted';credit.textContent=globalThis.SourceReader?.sourceCredit(r)||'';result.append(credit);globalThis.SourceReader?.correctionControl(result,ref.ref,r);if(r.provider==='otzaria')return;const add=document.createElement('button');add.type='button';add.className='mini-btn';add.textContent='הוספת לשון המקור';add.onclick=()=>{input.focus();input.setRangeText('\n'+ref.text+' — '+text+'\n',input.selectionStart,input.selectionEnd,'end');input.dispatchEvent(new Event('input',{bubbles:true}));};result.append(add);}else{const p=document.createElement('p');p.textContent='אין נוסח פתוח להצגה מקומית.';result.append(p);}}catch(e){result.textContent=e.message}finally{find.disabled=false}};
  query.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();find.click()}};
  button('איתור מקור',()=>{lookup.hidden=!lookup.hidden;if(!lookup.hidden){query.value=input.value.slice(input.selectionStart,input.selectionEnd).slice(0,150);query.focus()}});
  input.before(bar);input.after(preview,lookup);
 }
}
function gate(){if(readerView){toast('תצוגת משתתף — לקריאה בלבד. חזרו למצב ניהול כדי לכתוב.');return false}if(preview){modal('תצוגה מקומית בלבד','<p>הדף פתוח לעיון. הרשמה, חשבונות ותגובות משותפות מופעלים לאחר פריסת השרת ב־Cloudflare.</p>');return false}if(!online){toast('שרת הרישום אינו זמין.');return false}if(!me){auth('register');return false}if(!me.emailVerified){account();return false}if(me.status!=='approved'){modal('ממתין לאישור בעל האתר','<p>ההרשמה התקבלה. בעל האתר (העורך הראשי) יאשר את חשבונכם. עד האישור ניתן לקרוא בלבד.</p><button id="refreshApproval" class="btn">בדיקת מצב האישור</button>');$('#refreshApproval').onclick=async()=>{await refreshMe();close();render();await refresh();if(me?.status==='approved')toast('החשבון אושר; כעת ניתן לפרסם.');else account()};return false}return true}
function label(){const bar=$('#readerViewBar');if(bar)bar.hidden=!readerView;const a=$('#account');a.disabled=booting;a.textContent=booting?'טוען…':me?me.name+(me.status==='pending'?' · ממתין':''):'כניסה והרשמה';if(privateUid!==me?.id){privateUid=me?.id||null;privateCount=0;privateGeneration++}renderPrivateBadge();renderAdminBadge();if(me&&!booting){updatePrivateBadge();updateAdminBadge()}}
async function select(tid,bid=null,hash=true,focus=null){
 const serial=++navigationSerial;leaveLatest();flushWritingDrafts();
 if(!data.topics.some(t=>t.id===tid)){showHome(hash);toast('הסוגיה אינה גלויה כעת.');return false}
 if(!topicCache.has(tid)&&online&&!preview){$('#main').innerHTML='<section class="paper"><p class="muted">טוען את הסוגיה…</p></section>';try{await ensureTopic(tid)}catch(e){if(serial===navigationSerial){showHome(false);toast(e.message)}return false}if(serial!==navigationSerial)return false}
const previousId=bid;bid=mergedAliases.get(bid)||bid;if(previousId&&previousId!==bid)toast('הענף מוזג; מוצג הענף המאוחד.');branchPage=0;branchAuthor=focus?.user_id||null;branchComments=0;branchFocus=focus;
 const nextTopic=data.topics.find(t=>t.id===tid);
 if(!nextTopic){showHome(hash);toast('הסוגיה אינה גלויה כעת.');return}
 if(atAdmin)adminSerial++;atAdmin=false;atHome=false;topic=nextTopic;
 const f=flat(topic).find(x=>x.b.id===bid);
 branch=f?.b||null;chapter=f?.c||topic.chapters.find(c=>c.id===bid)||null;
 if(bid&&!branch&&!chapter)toast('הפריט אינו גלוי כעת.');
 branchLoaded=!online||!branch;
 if(chapter)opened.add(chapter.id);
 seq++;live={positions:[],comments:[],editorial:null};target=null;replyComment=null;replyQuote='';draft='';
 const current=branch?.id||chapter?.id;
 if(hash)history.pushState(null,'','#'+topic.id+(current?'/'+current:''));
 document.body.classList.remove('navopen');render();if(hash)scrollTo(0,0);
 if(branch)refresh();else loadProgress();
 if(hash&&me&&online)api('community/save','PUT',{kind:'resume',key:topic.id,payload:{nodeId:current||topic.id}}).catch(()=>{});
 return true;
}
function fromHash(){
 const [t,b,kind,contentId,authorId]=location.hash.slice(1).split('/');
 if(['verify-email','reset-password'].includes(t)){showHome(false);emailAction(t,b);return}
 if(t==='latest'&&!b){latestStudy(null,latestResume?.unread||false,latestResume?.filters||{topicId:'',author:''},latestResume,false);return}
 if(t==='admin'&&!b){openAdminPage(false);return}
 if(!t||t==='home'){showHome(false);return}
 if(['position','comment'].includes(kind)&&contentId){select(t,b,false,{type:kind,id:contentId,user_id:authorId||null});return}
 if(kind==='summary'&&contentId){select(t,b,false).then(ok=>{if(ok)studySummaries(0,contentId)});return}
 if(kind==='proof'&&contentId){select(t,b,false).then(ok=>{if(ok)openProof(authorId,0,contentId)});return}
 if(kind==='resource'&&contentId){select(t,b,false).then(ok=>{if(ok)openProof(contentId)});return}
 select(t,b,false);
}
function render(){
 label();document.body.classList.toggle('homeview',atHome||atAdmin||atLatest);
 if(atLatest)return;
 if(atAdmin){renderAdminPage();return}
 if(atHome){renderHome();return}
 topics();sidebar();main();rail();
}
function topics(){
 $('#topics').innerHTML=`<div class="topicbar"><button class="btn outline" id="backHome">כל הסוגיות</button><label class="field topic-select"><span>סוגיה</span><select id="topicSelect">${options(Object.fromEntries(data.topics.map(t=>[t.id,t.title])),topic.id)}</select></label>${me?'<button class="btn outline" id="topicPersonal">הסוגיות שלי</button>':''}</div>`;
 $('#backHome').onclick=()=>showHome();
 $('#topicSelect').onchange=e=>select(e.target.value);
 if($('#topicPersonal'))$('#topicPersonal').onclick=personalStudy;
}
function sidebar(){
 $('#sidebar').innerHTML=`<div class="kicker">תוכן העניינים</div><h2>${esc(topic.title)}</h2><button id="overview" class="btn outline full">פתיחת הסוגיה</button><input class="sidefilter" id="filter" placeholder="חיפוש בפרקים ובענפים" aria-label="סינון ענפים"><label class="field compact-filter">הצגה<select id="progressFilter"><option value="all">כל הענפים</option><option value="active">ענפים שנכתבו בהם דברים</option><option value="disputed">ענפים במחלוקת</option>${me?'<option value="unread">נתחדש מאז ביקורי</option>':''}</select></label><div id="chapters"></div><div class="sidebottom"><button class="btn outline" id="suggest">הוספת פרק או ענף</button>${me?.role==='admin'?'<button class="btn light" id="adminSide">ניהול האתר</button>':''}</div>`;
 function nav(q=''){
  const n=norm(q),mode=$('#progressFilter')?.value||'all';
  $('#chapters').innerHTML=topic.chapters.map(c=>{
   const bs=c.branches.filter(b=>{const p=progressMap.get(b.id);return (mode==='all'||mode==='active'&&p?.writers>0||mode==='disputed'&&b.status==='disputed'||mode==='unread'&&p?.unread)&&(!n||norm([c.title,b.title,b.summary,...(b.references||[]).map(r=>r.title),...evidenceFor(b).map(e=>e.title)].join(' ')).includes(n))});
   if((mode!=='all'&&!bs.length)||(n&&!bs.length&&!norm(c.title).includes(n)))return '';
   return `<details class="navchapter ${c.secondary?'secondary-chapter':''}" data-c="${esc(c.id)}" ${n||opened.has(c.id)||chapter?.id===c.id?'open':''}><summary>${esc(c.title)} (${c.branches.length}) <span class="nav-progress" data-chapter-progress="${esc(c.id)}"></span></summary><div class="branchlist"><button class="branchbtn ${chapter?.id===c.id&&!branch?'active':''}" data-b="${esc(c.id)}">כל הפרק</button>${bs.map(b=>`<button data-b="${esc(b.id)}" class="branchbtn ${b.id===branch?.id?'active':''}">${esc(b.shortTitle||b.title)} <small class="nav-progress" data-branch-progress="${esc(b.id)}"></small></button>`).join('')}</div></details>`;
  }).join('')||'<p class="muted">אין פרקים להצגה.</p>';
  $$('[data-b]').forEach(b=>b.onclick=()=>select(topic.id,b.dataset.b));$$('[data-c]').forEach(d=>d.ontoggle=()=>d.open?opened.add(d.dataset.c):opened.delete(d.dataset.c));
 }
 nav();$('#filter').oninput=e=>{nav(e.target.value);paintProgress()};$('#progressFilter').onchange=()=>{nav($('#filter').value);paintProgress()};paintProgress();$('#overview').onclick=()=>select(topic.id);$('#suggest').onclick=()=>quickStructure(chapter?'branch':'chapter');if($('#adminSide'))$('#adminSide').onclick=admin;
}
function rail(){$('#rail').innerHTML='';}
function timeline(){return `<div class="timelinechart"><div class="chartlabel">שיטת הגאונים — חשבון סכמטי</div><div class="bar"><span class="doubt g1">ספק</span><span class="night g2">לילה</span></div><div class="barcaption"><span>שקיעה · 0</span><span>72 דקות</span></div><div class="chartlabel">רבנו תם — שתי שקיעות</div><div class="bar"><span class="day r1">יום · 58.5</span><span class="doubt r2">ספק</span></div><div class="barcaption"><span>שקיעה ראשונה · 0</span><span>לילה · 72</span></div><p class="muted">המחשה בלבד בהנחת מיל 18 דקות ושעות שוות; אינה קביעה למעשה, ואינה כל פירושי השיטות.</p><table class="calc-table"><thead><tr><th>מיל בדקות</th><th>¾ מיל</th><th>3¼ מיל</th><th>4 מיל</th></tr></thead><tbody>${[18,22.5,24].map(x=>`<tr><td>${x}</td><td>${x*.75}</td><td>${x*3.25}</td><td>${x*4}</td></tr>`).join('')}</tbody></table></div>`}
function topicMode(t=topic){return t?.discussionMode==='open'?'open':'debate'}
function isOpenStudy(b=branch,t=topic){return b?.discussionMode==='open'||(b?.discussionMode!=='debate'&&topicMode(t)==='open')}
function sideField(b,value){return isOpenStudy(b)?`<input type="hidden" name="side" value="${esc(value||'other')}">`:sel('שיוך העמדה','side',sideNames(b),value||'pro')}
const openStatuses={open:'פתוחים לעיון',partial:'בירור חלקי',agreed:'נתיישבו לדעת הכותב',withdrawn:'חזר בו הכותב'};
function contentStatus(p){return isOpenStudy()?openStatuses[p.status]||'פתוחים לעיון':status[p.status]||'פתוח'}
function positionStatusField(p){return sel(isOpenStudy()?'מצב דבריי (לפי הכותב)':'מצב העמדה','status',isOpenStudy()?openStatuses:{open:'פתוחה לתגובה',partial:'נענתה חלקית',agreed:'הוסכמה',withdrawn:'נמשכה'},p?.status||'open')}
function sideNames(b){return b?.sides||{pro:topic.legacyDemo?'הצד המחייב':'צד א׳',con:topic.legacyDemo?'הצד השולל':'צד ב׳',other:'צד נוסף / בירור ביניים'}}
function branchName(id){return flat(topic).find(x=>x.b.id===(mergedAliases.get(id)||id))?.b.shortTitle||'ענף שאינו גלוי'}
function comparison(){const c=topic.comparison;if(!c)return '';return `<section class="section paper comparison"><div class="kicker">שורש המחלוקת · עיקר הסוגיה</div><h2>מה היא שיטת רבנו תם?</h2><p>${esc(c.intro)}</p><div class="distinction"><div><b>ר״ת מול הגאונים</b><small>האם תחילת ביה״ש בשקיעה הנראית או מאוחר ממנה?</small></div><div><b>בירור ר״ת גופא</b><small>האם קובע זמן, מצב החמה או ראיית כוכבים? כיצד מודדים את תחילת הספק?</small></div></div><div class="modelgrid">${c.rows.map((r,i)=>`<article class="modelcard model-${esc(r.key)}"><div class="modelhead"><span class="modelnum">${i+1}</span><h3>${esc(r.model)}</h3></div><p>${esc(r.explain)}</p><p class="modelquestion">${esc(r.question)}</p><button class="btn outline full" data-jump="${esc(r.core)}">הגדרת השיטה ←</button><div class="evidencelinks">${r.cells.map(x=>`<button data-jump="${esc(x.id)}"><span>${esc(x.label)}</span><span aria-hidden="true">‹</span></button>`).join('')}</div></article>`).join('')}</div><p class="editor-note">${esc(c.note)}</p><h3 class="crossheading">בירורים החוצים את כל השיטות</h3><div class="crosslinks">${c.cross.map(id=>`<button class="linkbtn" data-jump="${esc(id)}">${esc(branchName(id))} ←</button>`).join('')}</div></section>`}
function calcTable(){return `<section class="section paper"><div class="kicker">השוואה חשבונית · לא לוח הלכה</div><h2>מבחן המציאות: מה מנבאת כל דרך?</h2><p class="muted">בחרו קו רוחב ושיעור מיל. החשבון משתמש בזווית מרכז חמה של ‎−0.833° לשקיעה מישורית, ובנטיית חמה אידיאלית 0° או ±23.44°. ללא תחזית של ראיית כוכבים; היא טעונה תצפית.</p><div class="calc-controls"><label class="field">קו רוחב<select id="calcLat"><option value="31.78">ירושלים · 31.78°</option><option value="33.3">בבל (בגדאד בקירוב) · 33.3°</option><option value="40.71">ניו יורק · 40.71°</option><option value="51.5">לונדון · 51.5°</option><option value="54.69">וילנה · 54.69°</option></select></label><label class="field">שיעור מיל (דקות)<select id="calcMil"><option>18</option><option>22.5</option><option>24</option></select></label><label class="field">זווית מרכז החמה מתחת לאופק<select id="calcAngle"><option value="16.1">16.1°</option><option value="16">16°</option><option value="18">18°</option></select></label></div><div class="tablewrap"><table class="calc-table comparetable"><thead><tr><th>עונה</th><th>שוות</th><th>זמניות*</th><th>מעלות</th><th>צאה״כ הנראה</th></tr></thead><tbody id="calcBody"></tbody></table></div><p class="editor-note">כל הזמנים בדקות לאחר השקיעה, מעוגלים. *זמניות כאן: ד׳ מיל כפול יחס יום נץ–שקיעה ל־12 שעות; זו דוגמת יישום אחת בלבד. ״לא מגיע״: אין מעבר בזווית המבוקשת באותו לילה. 16.1° אינו שווה תמיד ל־72 דקות ואינו קביעה של זמן כוכבים. <a href="https://aa.usno.navy.mil/faq/RST_defs" target="_blank" rel="noopener noreferrer">הגדרות אסטרונומיות (USNO)</a>.</p></section>`}
function wireCalc(){const lat=$('#calcLat'),mil=$('#calcMil'),ang=$('#calcAngle');if(!lat)return;const rad=x=>x*Math.PI/180, deg=x=>x*180/Math.PI, h=(phi,dec,alt)=>{const q=(Math.sin(rad(alt))-Math.sin(rad(phi))*Math.sin(rad(dec)))/(Math.cos(rad(phi))*Math.cos(rad(dec)));return q<-1||q>1?null:deg(Math.acos(q))};function update(){const phi=Number(lat.value),m=Number(mil.value),a=Number(ang.value);$('#calcBody').innerHTML=[['חורף',-23.44],['יום השוויון',0],['קיץ',23.44]].map(([label,dec])=>{const hs=h(phi,dec,-0.8333),ha=h(phi,dec,-a),fixed=4*m,seasonal=hs===null?null:fixed*(hs*8/720),angular=hs===null||ha===null?null:(ha-hs)*4;const f=x=>x===null?'לא מגיע':Math.round(x);return `<tr><th>${label}</th><td>${f(fixed)}</td><td>${f(seasonal)}</td><td>${f(angular)}</td><td class="muted">טעון תצפית</td></tr>`}).join('')}[lat,mil,ang].forEach(x=>x.onchange=update);update()}
function evidenceFor(b){return (topic.evidence||[]).filter(e=>e.branches?.includes(b.id))}
const sourceStatuses={unspecified:'לא סווג',primary:'מקור שהכותב בדק בפנים',secondary:'מקור שהובא בשם אחר',interpretation:'פירוש בדברי המקור',hypothesis:'השערה הטעונה בירור'};
function sourceDetails(e){return `${e.book||e.locator?`<div class="muted">${citeText([e.book,e.locator].filter(Boolean).join(' '))}</div>`:''}${e.sourceStatus&&e.sourceStatus!=='unspecified'?`<small>${esc(sourceStatuses[e.sourceStatus]||'')}</small>`:''}${url(e.sourceUrl)?`<a class="linkbtn" href="${esc(url(e.sourceUrl))}" target="_blank" rel="noopener noreferrer">למקור המלא או לתצלום ↗</a>`:''}`}
function evidenceCard(e,showBranches=false){
 const rid=topic.id+':'+e.id,r=studyResources.find(x=>x.id===rid);
 return `<article class="evcard"><div class="evheader"><div><small>${esc(e.category)}${e.scholar?' · '+esc(e.scholar):''}${r?.creator?' · '+authorButton(r.creatorId,r.creator):''}</small><h3>${esc(e.title)}</h3></div></div><div class="evsource"><b>מראה מקום:</b> ${src(e.source)}${sourceDetails(e)}<small>${esc(e.state||'')}</small></div>${e.quotation?`<blockquote class="source-quote study-text">${citeText(e.quotation)}</blockquote>`:''}<div class="evpair">${e.claim?`<div><b>${isOpenStudy()?'ביאור המקור':'צד הראיה'}</b><p class="study-text">${citeText(e.claim)}</p></div>`:''}${e.reply?`<div><b>דחייה או נקודה לבירור</b><p class="study-text">${citeText(e.reply)}</p></div>`:''}</div>${showBranches?`<div class="crosslinks">${(e.branches||[]).map(id=>`<button class="linkbtn" data-jump="${esc(id)}">${esc(branchName(id))} ←</button>`).join('')}</div>`:''}<div class="study-buttons"><button class="btn outline" data-open-proof="${esc(rid)}">${e.claim?'ראיה, דחיות ופלפול':'עיון במקור ופלפול'}</button><button class="mini-btn" data-bookmark-proof="${esc(rid)}">שמירת ראיה</button>${reportLink('resource',rid)}${me&&(me.role==='admin'||r?.creatorId===me.id)?`<button class="mini-btn" data-edit-proof="${esc(rid)}">עריכה</button><button class="mini-btn" data-remove-proof="${esc(rid)}">מחיקה</button>`:''}</div></article>`;
}
function evidenceIndex(){if(!topic.evidence?.length)return '';const cats=[...new Set(topic.evidence.map(e=>e.category))];return `<section class="section paper evidence-index"><div class="kicker">מפתח הראיות · לב בית המדרש</div><div class="sectiontitle"><h2>סוגיות, פוסקים ומנהגי ישראל</h2><span class="tag green">${topic.evidence.length} כרטיסי בירור</span></div><p>כל כרטיס מביא את המקור הנידון, מה שמבקשים להוכיח ממנו, ומה יש להשיב או לבדוק. לחצו לפתיחת המקורות והענפים. יש לאמת את הייחוסים במקורות הראשוניים.</p><div class="evcategories">${cats.map(c=>{const es=topic.evidence.filter(e=>e.category===c);return `<details class="evgroup"><summary><span>${esc(c)}</span><span class="tag">${es.length}</span></summary>${es.map(e=>evidenceCard(e,true)).join('')}</details>`}).join('')}</div></section>`}
function branchForum(b){
 const es=evidenceFor(b);
 return `<section class="section paper evidence-section"><div class="sectiontitle"><h2>${isOpenStudy(b)?'מקורות ובירורים':'ראיות ודחיות'}</h2><button class="btn outline" id="addBranchEvidence">＋ ${isOpenStudy(b)?'הוספת מקור או ראיה':'הוספת ראיה'}</button></div><p class="muted">${isOpenStudy(b)?'אפשר להביא מקור לשם עיון וביאור, גם בלי להוכיח ממנו צד מסוים.':'כל ראיה נידונה בפני עצמה, עם מראה מקום, לשון המקור ופלפול המשתתפים.'}</p>${es.map(e=>evidenceCard(e)).join('')||`<p class="empty">${isOpenStudy(b)?'עדיין לא הובאו מקורות בענף זה.':'עדיין לא הובאו ראיות בענף זה.'}</p>`}</section>`;
}
function overview(){
 const current=chapter||topic,chapters=chapter?[chapter]:topic.chapters,tn=studyNodes.find(n=>n.id===topic.id);
 const cards=chapter?chapter.branches.map((b,i)=>`<article class="study-chapter-row"><div class="chapter-order">${i+1}</div><button class="chapter-open" data-open-node="${esc(b.id)}"><strong>${esc(b.shortTitle||b.title)}</strong><small>${esc((b.summary||'').slice(0,180))}</small></button>${clearNodeButton(b.id)}${reportLink('node',b.id)}${canEditNode(b.id)?`<button class="mini-btn inline-edit" data-node-edit="${esc(b.id)}">עריכה</button>`:''}</article>`).join(''):topic.chapters.filter(c=>!c.secondary).map((c,i)=>chapterCard(c,i)).join('');
 const secondary=!chapter?topic.chapters.filter(c=>c.secondary):[];
 const first=chapter?(chapter.branches[0]?.id||null):(topic.chapters[0]&&(!topic.chapters[0].branches.length?topic.chapters[0].id:topic.chapters[0].branches[0].id))||null;
 $('#main').innerHTML=`<section class="hero paper"><div class="breadcrumb"><button class="linkbtn" id="overviewHome">כל הסוגיות</button>${chapter?` / <button class="linkbtn" id="overviewTopic">${esc(topic.title)}</button>`:''}</div><div class="kicker">${chapter?'פרק בסוגיה':tn?.creator?'מייסד הסוגיה: '+authorButton(tn.creatorId,tn.creator):'סוגיה פתוחה לעיון'}</div><div class="sectiontitle"><h1>${esc(current.title)}</h1>${clearNodeButton(current.id)}${reportLink('node',current.id)}${canEditNode(current.id)?`<button class="mini-btn" data-node-edit="${esc(current.id)}">עריכה</button>`:''}</div><p class="study-text">${citeText(current.intro||'')}</p><div class="heroactions"><button class="btn" id="start" ${first?'':'disabled'}>${chapter&&!first?'טרם נוספו ענפים':'תחילת הלימוד'}</button><button class="btn outline" id="join">＋ ${chapter?'הוספת ענף':'הוספת פרק'}</button></div></section>${!chapter&&topic.comparison?`<details class="paper study-fold"><summary>עיקר המחלוקת — מפת השיטות</summary>${comparison()}</details>`:''}<section class="section paper"><div class="sectiontitle"><h2>${chapter?'ענפי הפרק':'פרקי הסוגיה'}</h2>${canArrange(topic.id)&&chapters.length?`<button class="mini-btn" id="reorderStudy">שינוי הסדר</button>`:''}</div><div class="chapter-rows">${cards||'<p class="muted">טרם נוספו פריטים. כל משתתף מאושר יכול להוסיף כאן את החומר הראשון.</p>'}</div>${secondary.length?`<details class="study-fold"><summary>נספחים ובירורים נוספים (${secondary.length})</summary>${secondary.map((c,i)=>chapterCard(c,i)).join('')}</details>`:''}</section>${!chapter&&topic.legacyDemo&&!topic.hideDemo?'<details class="paper study-fold"><summary>על החומר המקורי בסוגיית התכלת</summary><p>שמות הכותבים ועמדות ההדגמה המקוריים אינם חשבונות אמיתיים.</p></details>':''}${!chapter&&topic.id==='bein-hashmashot'?`<details class="paper study-fold"><summary>מבחן המציאות ומחשבון הזמנים</summary>${calcTable()}<section class="section paper"><h2>תרשים היסוד — בהנחת שעות שוות בלבד</h2>${timeline()}</section></details>`:''}`;
 $('#overviewHome').onclick=()=>showHome();if($('#overviewTopic'))$('#overviewTopic').onclick=()=>select(topic.id);
 $('#start').onclick=()=>first&&select(topic.id,first);
 $('#join').onclick=()=>quickStructure(chapter?'branch':'chapter');
 $$('[data-open-node]').forEach(b=>b.onclick=()=>select(topic.id,b.dataset.openNode));
 $$('[data-jump]').forEach(b=>{b.disabled=!flat(topic).some(x=>x.b.id===b.dataset.jump);b.onclick=()=>select(topic.id,b.dataset.jump)});
 $$('[data-node-edit]').forEach(b=>b.onclick=()=>quickStructure(null,b.dataset.nodeEdit));
 if($('#reorderStudy'))$('#reorderStudy').onclick=()=>arrangeStudy(current.id);
 wireCalc();
}
function box(title,arr,empty){return `<div class="listbox"><h3>${esc(title)}</h3>${arr?.length?`<ul>${arr.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:`<p class="muted">${esc(empty)}</p>`}</div>`}
function posts(){return [...(branch?.posts||[]).map(p=>({...p,legacy:true})),...live.positions]}
function copyContentButton(type,p){
 return !p.legacy&&!p.hidden?`<button type="button" class="mini-btn" data-copy-type="${esc(type)}" data-copy-id="${esc(p.id)}" data-copy-author="${esc(p.name||name(p))}" data-copy-user="${esc(p.userId||'')}" data-copy-resource="${esc(p.resourceId||'')}" data-copy-branch="${esc(p.branchId||branch?.id||'')}">העתקה עם מראה מקום</button>${['position','comment','proof'].includes(type)&&me?.status==='approved'&&me.emailVerified?`<button type="button" class="mini-btn" data-derive-id="${esc(p.id)}" data-derive-type="${esc(type)}" data-derive-author="${esc(p.name||name(p))}" data-derive-user="${esc(p.userId||'')}" data-derive-resource="${esc(p.resourceId||'')}" data-derive-branch="${esc(p.branchId||branch?.id||'')}">פתיחת ענף מתוך הדברים</button>`:''}`:'';
}
function deleteContentButton(type,p){
 return me&&me.status==='approved'&&me.emailVerified&&!p.legacy&&(me.role==='admin'||p.userId===me.id)?`<button type="button" class="mini-btn" data-delete-content="${esc(type)}" data-delete-id="${esc(p.id)}">מחיקה</button>`:'';
}
async function deleteContent(type,p,reload){
 if(!p||!gate())return;
 if(!confirm('למחוק את הפריט? דברי יתר הכותבים יישארו. מחיקת הכותב לאחר חצי שעה או לאחר מענה תוצג בהיסטוריה; מחיקת גבאי אינה מוצגת לציבור.'))return;
 try{
  await api('study/delete','POST',{type,id:p.id,expectedUpdatedAt:p.updatedAt||p.createdAt});
  await reload();toast('הפריט נמחק.');
 }catch(e){toast(e.message)}
}
function wireDeleteContent(root,type,items,reload){
 root.querySelectorAll('[data-delete-content="'+type+'"]').forEach(b=>b.onclick=()=>deleteContent(type,items.find(p=>p.id===b.dataset.deleteId),reload));
}
function post(p,replies=[]){return `<article data-content-id="${esc(p.id)}" data-author-message="${esc(p.userId)}" class="post ${p.userId===me?.id?'mine':''} ${p.hidden?'hiddenpost':''}"><div class="posthead"><div class="author"><span class="avatar">${esc(name(p).slice(0,2))}</span><div><strong>${authorButton(p.userId,name(p),p.legacy)}</strong><small>${p.legacy?'חומר הדגמה מקורי':p.userId===me?.id?'העמדה שלי':'משתתף'} · ${esc(fmt(p.updatedAt))}</small></div></div><span class="tag">${p.hidden?'מוסתר':esc(contentStatus(p))}</span></div><h4>${isOpenStudy()?'גוף הדברים':'תמצית הטענה'}</h4><p data-quote-body>${citeText(p.thesis)}</p>${p.evidence?`<h4>${isOpenStudy()?'מקורות וביאורים נוספים':'ראיות'}</h4><p data-quote-body>${citeText(p.evidence)}</p>`:''}${p.rebuttal?`<h4>מענה לקושיות</h4><p data-quote-body>${citeText(p.rebuttal)}</p>`:''}${p.sources?.length?`<h4>מראי מקומות</h4><ul>${p.sources.map(s=>`<li>${src(s)}</li>`).join('')}</ul>`:''}<div class="postactions">${deleteContentButton('position',p)}${copyContentButton('position',p)}${!p.legacy&&!p.hidden?privateLink(p.userId)+reportLink('position',p.id):''}<button class="mini-btn" data-history="${esc(p.id)}">גרסאות קודמות</button>${!p.legacy?`<button class="mini-btn" data-study-history="position" data-study-id="${esc(p.id)}">יומן עריכות</button>`:''}${me?.role==='admin'&&!p.legacy?`<button class="mini-btn" data-study-edit="position" data-study-id="${esc(p.id)}">עריכת מנהל</button>`:''}<button class="mini-btn" data-reply="${esc(p.id)}">השב / צטט קטע</button>${p.userId===me?.id&&!p.hidden?'<button class="mini-btn" data-edit>עריכה</button>':''}${me?.role==='admin'&&!p.legacy?`<button class="mini-btn" data-mod="position:${p.id}:${p.hidden?0:1}">${p.hidden?'השבה':'הסתרה'}</button>`:''}</div>${replySections(replies)}</article>`}
function comment(c){
 const p=posts().find(x=>x.id===c.targetId),parent=live.comments.find(x=>x.id===c.replyTo);
 return `<article data-content-id="${esc(c.id)}" class="comment"><span class="avatar">${esc(name(c).slice(0,2))}</span><div><b>${authorButton(c.userId,name(c),c.legacy)}</b> <small>${c.legacy?'דוגמה מקורית · ':''}${esc(fmt(c.createdAt))}${c.hidden?' · מוסתר':''}</small>${parent?`<div class="muted">השבה לתגובת ${esc(name(parent))}</div>`:p?`<div class="muted">תגובה לעמדת ${esc(name(p))}</div>`:c.replyTo?'<div class="muted">השבה לתגובה קודמת</div>':''}${c.quotation?`<blockquote class="source-quote study-text">${citeText(c.quotation)}</blockquote>`:''}<p class="study-text" data-quote-body>${citeText(c.text)}</p><div class="study-buttons">${deleteContentButton('comment',c)}${copyContentButton('comment',c)}${!c.legacy&&!c.hidden?privateLink(c.userId)+reportLink('comment',c.id):''}${!c.legacy&&!c.hidden?`<button class="mini-btn" data-reply-comment="${esc(c.id)}">השב / צטט קטע</button>`:''}${!c.legacy?`<button class="mini-btn" data-study-history="comment" data-study-id="${esc(c.id)}">היסטוריה</button>`:''}${!c.legacy&&(me?.role==='admin'||me?.id===c.userId)?`<button class="mini-btn" data-study-edit="comment" data-study-id="${esc(c.id)}">עריכה</button>`:''}${me?.role==='admin'&&!c.legacy?`<button class="mini-btn" data-mod="comment:${c.id}:${c.hidden?0:1}">${c.hidden?'השבה':'הסתרה'}</button>`:''}</div></div></article>`;
}
function main(){flushWritingDrafts();if(!branch){overview();studyTools();return}const b={...branch,...(live.editorial||{})},ps=posts(),mine=live.mine||live.positions.find(p=>p.userId===me?.id),cs=[...(branch.comments||[]).map(c=>({...c,legacy:true})),...live.comments],ix=flat(topic).findIndex(x=>x.b.id===b.id),prev=flat(topic)[ix-1]?.b,next=flat(topic)[ix+1]?.b;
const grouped=new Map();
for(const p of ps){if(!grouped.has(p.userId))grouped.set(p.userId,{userId:p.userId,name:name(p),position:p,replies:[],legacy:p.legacy});}
for(const c of cs){if(!grouped.has(c.userId))grouped.set(c.userId,{userId:c.userId,name:name(c),position:null,replies:[],legacy:c.legacy});grouped.get(c.userId).replies.push(c)}
const groups=[...grouped.values()],neutral=isOpenStudy(b),relatedIds=[...new Set([...(b.related||[]).map(id=>mergedAliases.get(id)||id),...flat(topic).filter(x=>x.b.related?.some(id=>(mergedAliases.get(id)||id)===b.id)).map(x=>x.b.id)])].filter(id=>id!==b.id&&flat(topic).some(x=>x.b.id===id));
const panel=(s,t,sub)=>{const items=s?groups.filter(g=>(g.position?.side||'other')===s):groups;return `<div class="panel ${s||'neutral'}"><div class="sectiontitle"><h2>${esc(t)}</h2><span class="tag">${items.filter(g=>!g.position?.hidden||g.replies.some(c=>!c.hidden)).length}</span></div><p class="mini">${esc(sub)}</p>${items.map(g=>g.position?post(g.position,g.replies):replyOnlyMessage(g)).join('')||`<div class="empty">${s?'טרם נכתבו דברים בצד זה.':'טרם נכתבו דברים בענף זה.'}</div>`}<button class="btn outline full" data-side="${s||'other'}">${neutral?(mine?'עריכת דבריי':'כתיבת דבריי'):(mine?'עריכת העמדה שלי':'הוספת עמדה')}</button></div>`};
$('#main').innerHTML=`<section class="hero paper"><div class="breadcrumb"><button class="linkbtn" id="backMap">${esc(topic.title)} ← תוכן הסוגיה</button> / <button class="linkbtn" id="backChapter">${esc(chapter.title)}</button> / ענף ${chapter.branches.findIndex(x=>x.id===b.id)+1}</div><div class="kicker">ענף לבירור</div><h1>${esc(b.shortTitle)}</h1>${clearNodeButton(b.id)}${reportLink('node',b.id)}<p>${esc(b.subtitle)}</p><div class="heroactions"><button class="btn" id="write">${mine?'עריכת דבריי בענף':'כתיבת דבריי בענף'}</button><button class="btn outline" id="share">קישור לענף</button><button class="btn outline" id="print">הדפסה</button><button class="btn outline" id="refresh">רענון דיון</button></div><div class="tagrow"><span class="tag ${b.status==='agreed'?'green':'amber'}">${esc(status[b.status]||'בבירור')}</span><span class="tag">${b.references?.length||0} מקורות לפתיחה</span><span class="tag">${groups.filter(g=>!g.legacy&&(g.position&&!g.position.hidden||g.replies.some(c=>!c.hidden))).length} כותבים בענף</span>${topic.legacyDemo?'<span class="tag">כולל חומר הדגמה</span>':''}</div></section><section class="section paper"><div class="sectiontitle"><h2>${neutral?'נושא הבירור':'נקודת המחלוקת'}</h2>${reportLink('node',b.id,neutral?'נושא הבירור':'תקציר ונקודת המחלוקת')}${me?.role==='admin'?'<button class="mini-btn" id="editSummary">עריכת תקציר</button>':''}</div><p class="question">${citeText(b.summary)}</p>${b.arguments?.length?`<div class="twocol">${b.arguments.map(a=>`<div class="arg"><div class="kicker">${esc(a.label)} · טענת פתיחה</div><p>${citeText(a.text)}</p>${reportLink('node',b.id,'טענת פתיחה: '+a.label)}</div>`).join('')}</div>`:''}<p class="editor-note">${citeText(b.editorNote||'')}</p>${relatedIds.length?`<div class="related"><b>ענפים הקשורים לבירור</b><div class="crosslinks">${relatedIds.map(id=>`<button class="linkbtn" data-related="${esc(id)}">${esc(branchName(id))} ←</button>`).join('')}</div></div>`:''}<div class="twocol">${box('נקודות שסומנו בידי העורך',b.agreements,'טרם סומנו נקודות לסיכום.')}${box('שאלות לבירור',b.questions,'טרם נקבעו שאלות נוספות.')}</div></section><section id="mergeOrigins" hidden class="section paper"></section>${branchForum(b)}${b.references?.length?`<section class="section paper"><div class="sectiontitle"><h2>מראי מקומות לעיון</h2><span class="tag">${b.references.length} הפניות</span></div>${b.references.map(r=>`<div class="source"><span class="sourceicon">▤</span><div>${url(r.url)?`<a href="${esc(url(r.url))}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a>`:`<strong>${esc(r.title)}</strong>`}<small>${esc(r.kind)} · לעיון בהקשר המלא</small>${reportLink('node',b.id,'מראה מקום: '+r.title)}</div><span class="out">↗</span></div>`).join('')}<p class="editor-note">ההפניות הן נקודת פתיחה; לא כל מהדורה או ייחוס נבדקו בפנים. מקורות משניים מסומנים בנפרד.</p></section>`:''}<section class="section paper"><div class="sectiontitle"><h2>דברי המשתתפים</h2><span class="tag">הודעה אחת לכל כותב בענף</span></div>${topic.legacyDemo?'<p class="pending">העמדות המקוריות הן חומר הדגמה; עמדות חדשות נשמרות בשרת.</p>':''}${branchAuthor?'<p class="muted">עיון בדברי כותב מסוים בלבד.</p><button class="btn outline" id="allBranchAuthors">כל הכותבים</button>':''}<div class="study-buttons">${branchPage?'<button class="btn outline" id="prevAuthors">כותבים קודמים</button>':''}${live.moreAuthors?'<button class="btn outline" id="nextAuthors">כותבים נוספים</button>':''}${branchComments?'<button class="btn outline" id="prevComments">מענים קודמים</button>':''}${live.moreComments?'<button class="btn outline" id="nextComments">מענים נוספים</button>':''}</div><div class="${neutral?'open-study':'positiongrid'}">${neutral?panel(null,'דברי הלומדים','כל כותב מציג את דבריו ללא שיוך לצד מוגדר.'):panel('pro',sideNames(b).pro,'תמיכה בטענה הראשונה')+panel('con',sideNames(b).con,'קושיות או פירוש חלופי')+panel('other',sideNames(b).other,'חילוק, שיטה נוספת או עמדה שטרם הוכרעה')}</div></section><section class="section paper"><div class="sectiontitle"><h2>הוספת הערה או מענה לדברי</h2></div><p class="muted">ההערות והמענים מצטרפים להודעה היחידה שלך בענף. לעדכון הערה קיימת השתמש בכפתור העריכה שבה. ${esc(identityRule)}</p><form class="compose" id="commentForm"><div id="replyLabel" class="muted" ${target||replyComment?'':'hidden'}>השבה לדברי משתתף <button type="button" class="mini-btn" id="cancelReply">ביטול השיוך</button><blockquote id="replyQuotation" class="source-quote study-text" ${replyQuote?'':'hidden'}>${esc(replyQuote)}</blockquote></div><textarea name="text" aria-label="תגובה" required maxlength="4000" placeholder="שאלה, מקור או הבהרה…">${esc(draft)}</textarea>${end('שמירת המענה בדברי')}</form></section><div class="navbottom"><button class="btn outline" id="prev" ${prev?'':'disabled'}>← ${esc(prev?.shortTitle||'תחילת הסוגיה')}</button><button class="btn outline" id="next" ${next?'':'disabled'}>${esc(next?.shortTitle||'סוף הסוגיה')} →</button></div>`;
if(online&&!preview&&[...mergedAliases.values()].includes(b.id))loadMergeOrigins(b.id,$('#mergeOrigins'));if($('#allBranchAuthors'))$('#allBranchAuthors').onclick=()=>{branchPage=0;branchAuthor=null;branchComments=0;branchFocus=null;refresh()};if($('#prevAuthors'))$('#prevAuthors').onclick=()=>{branchPage=Math.max(0,branchPage-30);branchComments=0;refresh()};if($('#nextAuthors'))$('#nextAuthors').onclick=()=>{branchPage+=30;branchComments=0;refresh()};if($('#prevComments'))$('#prevComments').onclick=()=>{branchComments=Math.max(0,branchComments-500);refresh()};if($('#nextComments'))$('#nextComments').onclick=()=>{branchComments+=500;refresh()};$('#backMap').onclick=()=>select(topic.id);$('#backChapter').onclick=()=>select(topic.id,chapter.id);$$('[data-related]').forEach(x=>x.onclick=()=>select(topic.id,x.dataset.related));$('#write').onclick=()=>position();$('#share').onclick=share;$('#print').onclick=()=>print();$('#refresh').onclick=()=>refresh(true);if($('#editSummary'))$('#editSummary').onclick=editorial;$('#prev').onclick=()=>prev&&select(topic.id,prev.id);$('#next').onclick=()=>next&&select(topic.id,next.id);$$('[data-side]').forEach(x=>x.onclick=()=>position(x.dataset.side));$$('[data-edit]').forEach(x=>x.onclick=()=>position());$$('[data-history]').forEach(x=>x.onclick=()=>showHistory(x.dataset.history));const showReply=()=>{const form=$('#commentForm');form.dataset.replyTarget=target||'';form.dataset.replyComment=replyComment||'';form.dataset.replyQuote=replyQuote||'';const label=$('#replyLabel');label.hidden=!(target||replyComment);$('#replyQuotation').hidden=!replyQuote;$('#replyQuotation').textContent=replyQuote;$('#commentForm').elements.text.focus()};
$$('[data-reply]').forEach(x=>x.onclick=()=>{const p=ps.find(y=>y.id===x.dataset.reply);if(p.legacy){draft='בתגובה לעמדת '+name(p)+': '+draft;$('#commentForm').elements.text.value=draft;return}target=p.id;replyComment=null;replyQuote=selectedProofQuote(x.closest('.post'),'[data-quote-body]');showReply()});
$$('[data-reply-comment]').forEach(x=>x.onclick=()=>{const p=live.comments.find(y=>y.id===x.dataset.replyComment);if(!p)return;target=p.targetId||null;replyComment=p.id;replyQuote=selectedProofQuote(x.closest('.comment'),'[data-quote-body]');showReply()});
$('#cancelReply').onclick=()=>{target=null;replyComment=null;replyQuote='';showReply();$('#commentForm').dispatchEvent(new Event('input',{bubbles:true}))};Object.assign($('#commentForm').dataset,{replyTarget:target||'',replyComment:replyComment||'',replyQuote:replyQuote||''});
wireDeleteContent($('#main'),'position',live.positions,()=>refresh());wireDeleteContent($('#main'),'comment',live.comments,()=>refresh());
$$('[data-mod]').forEach(x=>x.onclick=()=>moderate(x.dataset.mod));$('#commentForm').elements.text.oninput=x=>draft=x.target.value;wire('#commentForm',async f=>{if(!gate())throw Error('יש להתחבר לחשבון מאושר.');const bid=branch.id;await api('comment','POST',{branchId:bid,text:val(f,'text'),targetId:target,replyTo:replyComment,quotation:replyQuote});if(branch?.id===bid){draft='';target=null;replyComment=null;replyQuote='';await refresh()}toast('המענה נוסף לדברי המשתתף בענף.')});studyTools();if(!branchLoaded){$('#write').disabled=true;$$('[data-side]').forEach(b=>b.disabled=true);$('#commentForm [type=submit]').disabled=true;if($('#editSummary'))$('#editSummary').disabled=true;}}
async function refresh(show=false){if(preview){if(show)toast('תצוגה מקומית בלבד.');return}if(!online||!branch)return;const id=branch.id,s=++seq;try{const f=branchFocus;const r=await api('branch?id='+encodeURIComponent(id)+'&public=1&offset='+branchPage+'&commentOffset='+branchComments+(branchAuthor?'&authorId='+encodeURIComponent(branchAuthor):'')+(f?.type==='comment'?'&commentId='+encodeURIComponent(f.id):''));if(s!==seq||branch?.id!==id)return;live=r;branchComments=r.commentOffset||0;branchFocus=null;branchLoaded=true;main();rail();if(f)focusContent(f.id);loadProgress(id,r.readCursor);if(show)toast('הדיון עודכן.')}catch(e){if(s===seq)toast(e.message)}}
async function refreshMe(){if(preview)return;try{const r=await api('me');me=r.me;readerView=!!r.readerView;ownerReady=r.ownerReady;online=true;notice('')}catch(e){online=false;notice('השרת אינו זמין או טרם הוגדר. הקריאה פתוחה; הרשמה ופרסום אינם פעילים.')}label()}
function auth(mode='login'){
 if(preview){gate();return}if(!online){toast('שרת הרישום אינו זמין.');return}
 const reg=mode==='register',rec=mode==='recover';
 modal(reg?(ownerReady?'הרשמה לבית המדרש':'הקמת חשבון בעל האתר'):rec?'שכחתי סיסמה':'כניסה לבית המדרש',`<p class="muted">${reg?(ownerReady?'בחרו שם כניסה וכינוי קבוע (אפשר שתי תיבות עם רווח, ללא מקף; הכינוי לא ישתנה לאחר ההרשמה) והזינו כתובת מייל לאימות ולאיפוס סיסמה. לאחר אימות המייל, מנהלי האתר יאשרו את הבקשה.':'הקמת בעל האתר מוגנת בקוד ההקמה הפרטי. יש להזין גם מייל ולאמת אותו.'):rec?'הזינו את כתובת המייל המשויכת לחשבון. נשלח אליה קישור אישי לבחירת סיסמה חדשה.':'כניסה לחשבון קיים.'}</p><form class="formgrid" id="authForm">${reg?field('כינוי לתצוגה','name','text','','required maxlength="60" autocomplete="nickname" placeholder="למשל: אוהב תורה"'):''}${reg||rec?field('כתובת מייל','email','email','','required maxlength="254" autocomplete="email"'):''}${!rec?field('שם כניסה (אפשר רווח)','handle','text','','required minlength="3" maxlength="40" autocomplete="username"')+field('סיסמה','password','password','','required minlength="'+(reg?(ownerReady?8:12):1)+'" maxlength="128" autocomplete="'+(reg?'new-password':'current-password')+'"')+(reg?`<small class="muted">לפחות ${ownerReady?8:12} תווים, ללא דרישה למספרים או סימנים מיוחדים. מומלץ לבחור ביטוי שאינו קל לניחוש.</small>`:''):''}${reg?`<label><input type="checkbox" name="accept" required> אני מסכים לכללי ההשתתפות: כבוד הדדי, שמירת פרטיות, בירור הלכתי בלבד ופרסום לאחר אישור.</label><details class="study-fold"><summary>כללי נושאי הדיון</summary><p>${esc(scopeRule)}</p><p>${esc(identityRule)}</p></details>${ownerReady?area('הערה למנהלים (רשות, אינה פומבית)','applicationNote','','maxlength="600"'):field('קוד הקמת בעל האתר','adminCode','password','','required autocomplete="off" maxlength="200"')}`:''}${end(reg?'יצירת חשבון':rec?'שליחת קישור לאיפוס':'כניסה')}</form><div class="formactions"><button class="linkbtn" id="loginAlt">כניסה</button><button class="linkbtn" id="regAlt">הרשמה</button><button class="linkbtn" id="recAlt">שכחתי סיסמה</button></div>`);
 $('#loginAlt').onclick=()=>auth('login');$('#regAlt').onclick=()=>auth('register');$('#recAlt').onclick=()=>auth('recover');
 wire('#authForm',async f=>{
  const r=await api(mode,'POST',{name:val(f,'name'),email:val(f,'email'),handle:val(f,'handle'),password:val(f,'password'),adminCode:val(f,'adminCode'),applicationNote:val(f,'applicationNote'),accept:f.has('accept'),otp:val(f,'otp')});
  if(r.needsOtp){const form=$('#authForm');if(!form||!$('#modal').open)return;if(!form.elements.otp){form.querySelector('[type=submit]').insertAdjacentHTML('beforebegin',field('קוד מאפליקציית אימות או קוד חירום','otp','text','','required maxlength="64" autocomplete="one-time-code" dir="ltr"'));form.elements.otp.focus()}return}
  if(rec){modal('בדקו את תיבת המייל',`<p>${esc(r.message)}</p><p class="muted">הקישור תקף לחצי שעה. בדקו גם את תיקיית דואר הזבל.</p><button class="btn" id="backLogin">חזרה לכניסה</button>`);$('#backLogin').onclick=()=>auth('login');return}
  me=r.me;if(me?.isOwner)ownerReady=true;notice('');render();refresh();
  if(reg){modal('החשבון נוצר',`<p>${r.emailSent?'נשלח אליכם קישור לאימות כתובת המייל. פתחו אותו כדי להשלים את ההרשמה.':'החשבון נוצר, אך שליחת מייל האימות לא הצליחה. אפשר לבקש שליחה חוזרת מהחשבון שלי.'}</p><p class="muted">${me.role==='admin'?'לאחר האימות תוכלו לנהל את האתר.':'לאחר אימות המייל נדרש גם אישור של אחד המנהלים לכתיבה.'}</p><button id="registrationDone" class="btn">לחשבון שלי</button>`);$('#registrationDone').onclick=account}
  else {close();toast('התחברתם בהצלחה.');if(!me.emailVerified)account()}
 });
}
function emailAction(mode,token){
 history.replaceState(null,'',location.pathname+location.search);
 if(!/^[a-f0-9]{64}$/.test(token||'')){toast('הקישור אינו תקין.');return}
 const verify=mode==='verify-email';
 modal(verify?'אימות כתובת המייל':'בחירת סיסמה חדשה',`<form id="emailActionForm" class="formgrid">${verify?'<p>לחצו לאישור כדי לאמת שכתובת המייל שייכת לכם.</p>':field('סיסמה חדשה','password','password','','required minlength="8" maxlength="128" autocomplete="new-password"')+field('אימות הסיסמה החדשה','confirmPassword','password','','required minlength="8" maxlength="128" autocomplete="new-password"')+'<p class="muted">לפחות 8 תווים למשתתף, או 12 לחשבון מנהל. אין צורך בתווים מסוגים שונים.</p>'}${end(verify?'אישור כתובת המייל':'שמירת הסיסמה החדשה')}</form>`);
 wire('#emailActionForm',async f=>{
  if(!verify&&val(f,'password')!==val(f,'confirmPassword'))throw Error('הסיסמאות אינן זהות.');
  await api(verify?'email/verify':'password/reset','POST',{token,password:val(f,'password')});
  await refreshMe();render();await refresh();
  modal(verify?'כתובת המייל אומתה':'הסיסמה עודכנה',`<p>${verify?'כתובת המייל אומתה בהצלחה. חשבון משתתף חדש עדיין ממתין לאישור המנהלים לכתיבה.':'אפשר להתחבר כעת עם הסיסמה החדשה. ההתחברויות הקודמות נותקו.'}</p><button class="btn" id="emailActionDone">${me?'לחשבון שלי':'כניסה לחשבון'}</button>`);$('#emailActionDone').onclick=()=>me?account():auth('login');
 });
}
function account(){if(!me){auth(ownerReady?'login':'register');return}modal('החשבון שלי',`<h3>${esc(me.name)}</h3><p>${me.email?'מייל: '+esc(me.email):'טרם הוגדרה כתובת מייל'}</p>${!me.emailVerified?'<p class="pending">יש להוסיף ולאמת כתובת מייל כדי לכתוב ולקבל קישורים לאיפוס סיסמה.</p>':''}<p>שם כניסה: ${esc(me.handle)} · ${me.status==='approved'?'מאושר לכתיבה':'ממתין לאישור בעל האתר'}${me.reviewedAt?' · עדכון: '+esc(fmt(me.reviewedAt)):''}</p><p class="muted">${me.role==='admin'?(me.isOwner?'אתה בעל האתר. באפשרותך לנהל תוכן ומשתמשים ולמנות מנהלים נוספים.':'אתה מנהל בפורום. באפשרותך לאשר משתמשים ולנהל תוכן. מינוי מנהלים נעשה בידי בעל האתר.'):me.status==='approved'?'החשבון מורשה לפרסם ולעדכן את עמדותיך.':'ניתן לעיין בכל הענפים; כתיבה תתאפשר לאחר אישור.'}</p><div class="formactions">${me.email&&!me.emailVerified?'<button id="resendEmail" class="btn">שליחה חוזרת של מייל אימות</button>':''}<button id="editProfile" class="btn outline">עדכון פרטים וסיסמה</button>${(me.role==='admin'||me.twoFactor)&&me.emailVerified?`<button id="securityOpen" class="btn outline">אימות דו־שלבי ${me.twoFactor?'(פעיל)':'(טרם הופעל)'}</button>`:''}<button id="checkAccount" class="btn outline">בדיקת מצב החשבון</button>${me.status==='approved'&&me.emailVerified?'<button id="privateAccount" class="btn outline">הודעות פרטיות</button>':''}${me.role==='admin'?'<button id="adminOpen" class="btn">ניהול בית המדרש ואישור נרשמים</button><button id="readerViewStart" class="btn outline">תצוגה כמשתמש רגיל</button>':''}<button id="logout" class="btn danger">יציאה</button></div>`);if($('#resendEmail'))$('#resendEmail').onclick=async()=>{try{await api('email/resend','POST',{});toast('מייל האימות נשלח.')}catch(e){toast(e.message)}};$('#editProfile').onclick=editProfile;if($('#securityOpen'))$('#securityOpen').onclick=securitySettings;if($('#privateAccount'))$('#privateAccount').onclick=()=>privateInbox();$('#checkAccount').onclick=async()=>{await refreshMe();render();refresh();account()};$('#logout').onclick=async()=>{try{await api('logout','POST',{});me=null;close();render();refresh();toast('התנתקתם.')}catch(e){toast(e.message)}};if($('#readerViewStart'))$('#readerViewStart').onclick=()=>toggleReaderView(true);if($('#adminOpen'))$('#adminOpen').onclick=()=>{if(atAdmin){close();renderAdminPage()}else admin()}}
async function backupSettings(){
 if(!me?.isOwner||!me.emailVerified)return;
 try{
  const r=await api('backup/status');
  modal('גיבויים עצמאיים מוצפנים',`<p>הגיבוי כולל את מסד הנתונים, לרבות כתיבה, קבצים, חשבונות והודעות פרטיות. הוא מוצפן לפני העברתו לאחסון נפרד. רק מי שמחזיק במפתח הפרטי יכול לפתוח אותו.</p><p class="${r.config?'listbox':'pending'}">${r.config?'מפתח ציבורי הוגדר ב־'+esc(fmt(r.config.updated_at))+' · מזהה: '+esc(r.config.fingerprint.slice(0,16)):'טרם הוגדר מפתח. לא ניתן לפרסם גיבוי במסלול הנפרד עד להפעלתו.'}</p><div class="study-buttons"><button class="btn" id="configureBackup">${r.config?'החלפת מפתח הצפנה':'הפעלת גיבוי מוצפן'}</button><a class="btn outline" href="https://github.com/search-maker/beis-hamidrash/actions/workflows/encrypted-backup.yml" target="_blank" rel="noopener noreferrer">הפעלת גיבוי / יומן הגיבויים ב־GitHub</a></div><h3>גיבויים שנרשמו בהצלחה</h3>${r.runs.map(x=>`<div class="adminitem"><b>${esc(fmt(x.completed_at))}</b> · ${Math.max(1,Math.round(x.bytes/1024))} KB · מפתח ${esc(x.fingerprint.slice(0,16))}<p><a href="https://github.com/search-maker/beis-hamidrash/actions/runs/${encodeURIComponent(x.run_id)}/artifacts/${encodeURIComponent(x.artifact_id)}" target="_blank" rel="noopener noreferrer">הורדת הגיבוי המוצפן</a></p><small>SHA-256: ${esc(x.digest)}</small></div>`).join('')||'<p class="muted">עדיין לא נרשם גיבוי עצמאי.</p>'}<p class="muted">הגיבוי השבועי המתוזמן נשמר למשך 90 יום, בכפוף למדיניות GitHub. לשמירה ארוכה יותר הורידו את הקובץ המוצפן למקום בטוח. לשחזור נדרש המפתח הפרטי המתאים; אין אפשרות לשחזר מפתח שאבד.</p>`);
  $('#configureBackup').onclick=()=>configureBackup(r.config?.fingerprint||null);
 }catch(e){toast(e.message)}
}
async function configureBackup(previous){
 if(previous&&!confirm('החלפת מפתח תחייב שמירה גם של המפתח הישן לגיבויים הקודמים. להמשיך?'))return;
 modal('יצירת מפתח הצפנה פרטי','<p class="muted">נוצר מפתח מקומי במכשיר שלך בלבד…</p>');
 try{
  const keys=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:3072,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']);
  const publicBytes=new Uint8Array(await crypto.subtle.exportKey('spki',keys.publicKey)),privateBytes=new Uint8Array(await crypto.subtle.exportKey('pkcs8',keys.privateKey));
  const b64=bytes=>btoa(String.fromCharCode(...bytes)),publicKey=b64(publicBytes);
  const pem='-----BEGIN PRIVATE KEY-----\n'+b64(privateBytes).match(/.{1,64}/g).join('\n')+'\n-----END PRIVATE KEY-----\n';
  const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',publicBytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(!$('#modal').open||$('#modalTitle').textContent!=='יצירת מפתח הצפנה פרטי')return;
  let verified=false;
  modal('הפעלת גיבוי — שמירת המפתח אצלך',`<p class="pending">המפתח הפרטי לא יישלח לשרת. שמרו אותו במקום פרטי ובטוח, רצוי גם בעותק נוסף שאינו במחשב זה. בלעדיו אי אפשר לשחזר את הגיבויים.</p><p>מזהה המפתח: <span dir="ltr">${esc(fingerprint.slice(0,16))}</span></p><button class="btn" id="downloadBackupKey">שמירת קובץ המפתח הפרטי</button><form id="backupConfigForm" class="formgrid"><label class="field">בחרו את קובץ המפתח ששמרתם, כדי לוודא שהוא תקין<input type="file" name="keyFile" required accept=".pem"></label><small id="backupKeyState" class="muted">המפתח עדיין לא נבדק.</small>${field('סיסמה נוכחית','currentPassword','password','','required maxlength="128" autocomplete="current-password"')}${me.twoFactor?field('קוד אימות או קוד חירום','otp','text','','required maxlength="64" autocomplete="one-time-code"'):''}<label><input type="checkbox" name="confirm" required> שמרתי את המפתח הפרטי במקום בטוח.</label>${end('הפעלת הגיבויים')}</form>`);
  $('#downloadBackupKey').onclick=()=>{const u=URL.createObjectURL(new Blob([pem],{type:'application/octet-stream'})),el=document.createElement('a');el.href=u;el.download='beis-hamidrash-backup-'+fingerprint.slice(0,16)+'.pem';document.body.append(el);el.click();el.remove();setTimeout(()=>URL.revokeObjectURL(u),5000)};
  const form=$('#backupConfigForm'),status=$('#backupKeyState');
  form.elements.keyFile.onchange=async()=>{
   verified=false;status.textContent='בודק את הקובץ במכשיר שלך…';
   try{
    const file=form.elements.keyFile.files[0];if(!file||file.size>16000)throw Error();
    const raw=(await file.text()).replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
    const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(raw),c=>c.charCodeAt(0)),{name:'RSA-OAEP',hash:'SHA-256'},false,['decrypt']);
    const challenge=crypto.getRandomValues(new Uint8Array(32)),cipher=await crypto.subtle.encrypt({name:'RSA-OAEP'},keys.publicKey,challenge);
    const plain=new Uint8Array(await crypto.subtle.decrypt({name:'RSA-OAEP'},key,cipher));
    if(!challenge.every((b,i)=>plain[i]===b))throw Error();verified=true;status.textContent='המפתח שנשמר נבדק בהצלחה.';
   }catch{status.textContent='הקובץ אינו המפתח הפרטי המתאים.'}
  };
  wire('#backupConfigForm',async f=>{
   if(!verified)throw Error('יש לבחור ולאמת תחילה את קובץ המפתח ששמרתם.');
   await api('backup/config','PUT',{publicKey,expectedFingerprint:previous,currentPassword:val(f,'currentPassword'),otp:val(f,'otp'),confirm:f.has('confirm')});
   toast('מפתח הגיבויים הוגדר. ניתן להפעיל גיבוי מהקישור ל־GitHub.');await backupSettings();
  });
 }catch(e){toast('יצירת מפתח הגיבוי נכשלה: '+e.message)}
}
function securityRecovery(codes){
 modal('קודי חירום — שמרו במקום פרטי',`<p class="pending">כל קוד מאפשר כניסה אחת יחד עם הסיסמה, אם אין גישה לאפליקציית האימות. הקודים מוצגים פעם אחת בלבד. הדפיסו או העתיקו אותם ושמרו במקום פרטי; אל תשלחו אותם בדואר או בהודעות.</p><pre class="security-codes" dir="ltr">${esc(codes.join('\n'))}</pre><button class="btn" id="securityDone">שמרתי את הקודים</button>`);
 $('#securityDone').onclick=account;
}
function securitySettings(){
 if(!me||!me.emailVerified)return;
 const passwordField=()=>field('הסיסמה הנוכחית','currentPassword','password','','required maxlength="128" autocomplete="current-password"');
 if(!me.twoFactor){
  modal('הגדרת אימות דו־שלבי',`<p>הגנה נוספת לחשבון הגבאי באמצעות אפליקציית אימות (TOTP). לאחר ההפעלה, בכל התחברות תידרשו להזין גם קוד בן שש ספרות. איפוס סיסמה במייל אינו מבטל את האימות.</p><form id="factorStart" class="formgrid">${passwordField()}${end('התחלת הגדרה')}</form>`);
  wire('#factorStart',async f=>{
   const r=await api('security/setup','POST',{currentPassword:val(f,'currentPassword')});
   modal('חיבור אפליקציית האימות',`<p>באפליקציית אימות בחרו הוספת חשבון באמצעות מפתח ידני. בחרו קוד מבוסס זמן, 6 ספרות, כל 30 שניות. הזינו את המפתח הבא. אין לשתף אותו.</p><div class="security-codes" dir="ltr">${esc(r.secret)}</div><form id="factorEnable" class="formgrid">${passwordField()}${field('הקוד הנוכחי מהאפליקציה','otp','text','','required pattern="[0-9]{6}" maxlength="6" inputmode="numeric" autocomplete="one-time-code" dir="ltr"')}${end('הפעלה')}</form><small class="muted">ההגדרה תקפה לעשר דקות. לפני הפעלה יש לוודא שתוכלו לשמור את קודי החירום.</small>`);
   wire('#factorEnable',async f=>{const v=await api('security/enable','POST',{currentPassword:val(f,'currentPassword'),otp:val(f,'otp')});me=v.me;label();securityRecovery(v.recoveryCodes)});
  });return;
 }
 modal('אימות דו־שלבי פעיל',`<p>החשבון מוגן בקוד נוסף. אפשר לחדש קודי חירום או לבטל את האימות, רק לאחר אימות הסיסמה וקוד שטרם נוצל.</p><form id="factorManage" class="formgrid">${passwordField()}${field('קוד אימות או קוד חירום','otp','text','','required maxlength="64" autocomplete="one-time-code" dir="ltr"')}${sel('פעולה','action',{'security/recovery-codes':'הפקת קודי חירום חדשים','security/disable':'ביטול אימות דו־שלבי'},'security/recovery-codes')}${end('אישור')}</form>`);
 wire('#factorManage',async f=>{
  const path=val(f,'action');
  if(!confirm(path==='security/disable'?'לבטל את ההגנה הנוספת?':'להחליף את כל קודי החירום הישנים?'))return;
  const r=await api(path,'POST',{currentPassword:val(f,'currentPassword'),otp:val(f,'otp')});me=r.me;label();if(r.recoveryCodes)securityRecovery(r.recoveryCodes);else account();
 });
}
function editProfile(){if(!me)return;modal('עדכון פרטי החשבון',`<form id="profileForm" class="formgrid"><p class="listbox"><b>הכינוי הקבוע: ${esc(me.name)}</b><br>לא ניתן לשנות את הכינוי שנבחר בהרשמה.</p>${field('כתובת מייל','email','email',me.email||'','required maxlength="254" autocomplete="email"')}${field('סיסמה נוכחית לאישור','currentPassword','password','','required maxlength="128" autocomplete="current-password"')}${me.twoFactor?field('קוד אימות או קוד חירום','otp','text','','required maxlength="64" autocomplete="one-time-code" dir="ltr"'):''}${field('סיסמה חדשה (רשות)','password','password','','minlength="'+(me.role==='admin'?12:8)+'" maxlength="128" autocomplete="new-password"')}<p class="muted">אפשר לבחור סיסמה של ${me.role==='admin'?12:8} תווים לפחות, ללא תווים מיוחדים. השאירו את שדה הסיסמה החדשה ריק כדי לעדכן רק את כתובת המייל. שינוי סיסמה ינתק התחברויות במכשירים אחרים.</p>${end('שמירת השינויים')}</form>`);const editing=$('#profileForm');wire('#profileForm',async f=>{const r=await api('profile','PUT',{email:val(f,'email'),currentPassword:val(f,'currentPassword'),password:val(f,'password'),otp:val(f,'otp')});me=r.me;render();await refresh();if($('#modal').open&&$('#profileForm')===editing)account();toast(r.emailSent===false?'פרטי החשבון עודכנו, אך שליחת המייל נכשלה. בקשו שליחה חוזרת.':r.emailSent?'פרטי החשבון עודכנו. נשלח מייל לאימות הכתובת.':'פרטי החשבון עודכנו.')})}
function position(side='pro'){if(!gate()||!branch)return;if(!branchLoaded){toast('הדיון עדיין נטען.');return}const p=live.mine||live.positions.find(x=>x.userId===me.id),bid=branch.id;if(p?.hidden){toast('העמדה הוסתרה על ידי העורך.');return}modal(p?'עריכת דבריי בענף':'כתיבת דבריי בענף',`<p class="muted">${esc(branch.shortTitle)} · הודעה אחת לכל כותב בענף. אפשר לערוך ולהוסיף בה, והגרסה הקודמת נשמרת.</p><p class="muted">${esc(identityRule)}</p><form id="posForm" class="formgrid"><p class="muted">כאן כותבים ומעדכנים את גוף דבריכם. ראיה נפרדת ומענה ממוקד מצטרפים לעיון בענף ואינם יוצרים עמדה שנייה.</p><div class="study-buttons"><button type="button" class="btn outline" id="writeProof">הוספת ראיה נפרדת</button><button type="button" class="btn outline" id="myBranchWorks">הראיות והמענים שלי</button></div>${sideField(branch,p?.side||(isOpenStudy()?'other':side))}${branch.evidenceCategory?`<div class="listbox"><b>סוג הראיה: ${esc(branch.evidenceCategory)}</b><p class="muted">${esc(branch.evidenceCategory==='מציאות'?'ציינו מקום, תאריך, אזור זמן, הגדרת שקיעה, מצב השמים, שמות כוכבים, מועד הופעתם והסתייגויות. אין להציג חישוב כתצפית.':branch.evidenceCategory==='מנהג'?'ציינו קהילה, מקום, תקופה, מקור העדות, המעשה המדויק, והאם מדובר בעיקר הדין או חומרא.':'ציינו מחבר, ספר, סימן/דף/סעיף, לשון מדויקת וקישור. הבחינו בין לשון מפורשת, פירוש והסקה.')}</p></div>`:''}${area(isOpenStudy()?'גוף הדברים':'תמצית הטענה','thesis',p?.thesis,'required maxlength="5000" rows="8"')}${area(isOpenStudy()?'מקורות וביאורים נוספים (רשות)':'ראיות וביאור','evidence',p?.evidence,'maxlength="12000"')}${area(isOpenStudy()?'השלמות ומענה לקושיות (רשות)':'מענה לקושיות','rebuttal',p?.rebuttal,'maxlength="12000"')}${area('מראי מקומות — כל הפניה בשורה, אפשר לצרף קישור','sources',p?.sources?.join('\n'),'maxlength="12500"')}${positionStatusField(p)}${end(isOpenStudy()?'פרסום דבריי':'פרסום העמדה')}</form>`);$('#writeProof').onclick=()=>quickEvidence();$('#myBranchWorks').onclick=()=>{close();const uid=me.id;select(topic.id,bid,true,{user_id:uid});authorProfile(uid)};wire('#posForm',async f=>{await api('position','PUT',{branchId:bid,side:val(f,'side'),thesis:val(f,'thesis'),evidence:val(f,'evidence'),rebuttal:val(f,'rebuttal'),sources:lines(val(f,'sources')),status:val(f,'status'),expectedUpdatedAt:p?.updatedAt||null});close();await refresh();toast('העמדה נשמרה.')})}
async function showHistory(id){const p=posts().find(x=>x.id===id);if(!p)return;try{const hist=p.legacy?p.history||[]:(await api('history?id='+encodeURIComponent(id))).history;modal('גרסאות קודמות',hist.length?hist.map(h=>`<div class="history"><small>${esc(fmt(h.date))}</small><p>${esc(h.note||'')}</p><b>תמצית</b><p>${citeText(h.thesis)}</p>${h.evidence?`<b>ראיות</b><p>${citeText(h.evidence)}</p>`:''}${h.rebuttal?`<b>מענה</b><p>${citeText(h.rebuttal)}</p>`:''}${h.sources?.length?`<b>מקורות</b><p>${esc(h.sources.join('\n'))}</p>`:''}</div>`).join(''):'<p>עדיין אין גרסאות קודמות.</p>')}catch(e){toast(e.message)}}
function proposal(){if(!gate())return;const tid=topic.id,bid=branch?.id||null;modal('הצעה לעורך',`<p class="muted">הציעו ענף חדש, תיקון מקור או טענה חסרה. ההצעה תופיע בתיבת העורך.</p><form id="proposalForm" class="formgrid">${field('כותרת','title','text','','required maxlength="150"')}${area('פירוט ההצעה ומראי מקומות','text','','required maxlength="6000"')}${end('שליחת הצעה')}</form>`);wire('#proposalForm',async f=>{await api('proposal','POST',{topicId:tid,branchId:bid,title:val(f,'title'),text:val(f,'text')});close();toast('ההצעה נשלחה לעורך.')})}
function editorial(){if(me?.role!=='admin')return;const b={...branch,...live.editorial},bid=branch.id;modal('עריכת תקציר הענף',`<form id="editorForm" class="formgrid">${area('נקודת המחלוקת','summary',b.summary,'required maxlength="8000"')}${area('נקודות מוסכמות — שורה לכל נקודה','agreements',b.agreements.join('\n'))}${area('שאלות פתוחות — שורה לכל שאלה','questions',b.questions.join('\n'))}${sel('מצב הענף','status',{open:'בבירור',disputed:'במחלוקת',agreed:'סוכם'},b.status)}${end()}</form>`);wire('#editorForm',async f=>{await api('admin/editorial','PUT',{branchId:bid,summary:val(f,'summary'),agreements:lines(val(f,'agreements')),questions:lines(val(f,'questions')),status:val(f,'status')});close();refresh();toast('התקציר עודכן.')})}
async function moderate(v){const [type,id,hidden]=v.split(':');if(!confirm(hidden==='1'?'להסתיר פריט זה מהציבור?':'להחזיר פריט זה לפרסום?'))return;try{await api('admin/moderate','POST',{type,id,hidden:hidden==='1'});await refresh();toast('הפריט עודכן.')}catch(e){toast(e.message)}}
function canAdmin(){return !!(online&&!booting&&me?.role==='admin'&&me.status==='approved')}
function renderAdminBadge(){
 const bar=$('#adminAccess');if(!bar)return;
 if(adminCountUid!==(me?.id||null)){adminCountUid=me?.id||null;adminCount=null;adminCountRequest++}
 bar.hidden=!canAdmin();
 $('#adminPendingBadge').textContent=me?.role==='admin'&&!me.emailVerified?'נדרש אימות מייל':adminCount===null?'בקשות הרשמה':adminCount===0?'אין בקשות ממתינות':adminCount+' ממתינים לאישור';
}
async function updateAdminBadge(){
 if(!canAdmin()||!me.emailVerified||preview)return;
 const uid=me.id,request=++adminCountRequest;
 try{const r=await api('admin/pending-count');if(request===adminCountRequest&&uid===me?.id){adminCount=r.pending;renderAdminBadge()}}
 catch{if(request===adminCountRequest&&uid===me?.id){adminCount=null;renderAdminBadge()}}
}
function openAdminPage(push=true){
 navigationSerial++;leaveLatest();close();atAdmin=true;atHome=false;branch=null;chapter=null;seq++;adminSerial++;
 if(push&&location.hash!=='#admin')history.pushState(null,'','#admin');
 document.body.classList.remove('navopen');render();scrollTo(0,0);
}
function renderAdminPage(){
 $('#topics').innerHTML='';$('#sidebar').innerHTML='';$('#rail').innerHTML='';
 $('#main').innerHTML='<section class="paper admin-page"><div class="study-buttons"><button class="btn outline" id="adminHome">חזרה לבית המדרש</button><button class="btn" id="adminReports" hidden>פניות לעיון הגבאים</button><button class="btn outline" id="adminBackups" hidden>גיבויים מוצפנים</button><button class="btn outline" id="adminActivityAudit" hidden>יומן תוכן ומחיקות</button><button class="btn outline" id="adminMetrics" hidden>פעילות הסוגיות</button><button class="btn outline" id="adminReaderView" hidden>תצוגה כמשתמש רגיל</button></div><div class="kicker">שער הגבאים</div><h1>ניהול בית המדרש</h1><div id="adminPanel"></div></section>';
 $('#adminHome').onclick=()=>showHome();
 const panel=$('#adminPanel');
 if(canAdmin()&&me.emailVerified){$('#adminReaderView').hidden=false;$('#adminReaderView').onclick=()=>toggleReaderView(true);$('#adminActivityAudit').hidden=false;$('#adminMetrics').hidden=false;$('#adminActivityAudit').onclick=()=>contentAudit();$('#adminMetrics').onclick=async()=>{try{const r=await api('study/metrics');modal('פעילות הסוגיות',r.topics.map(x=>`<div class="study-event"><div><b>${esc(x.title)}</b><small>${x.branches} ענפים · ${x.writers} כותבי עמדות · עדכון אחרון: ${x.last?esc(fmt(x.last)):'אין'}</small></div></div>`).join('')||'<p>אין נתונים.</p>')}catch(e){toast(e.message)}};}

 if(!online){panel.innerHTML='<p class="pending">אין חיבור לשרת. רעננו את הדף כדי לנסות שוב.</p>';return}
 if(!me){panel.innerHTML='<p>הכניסה לשער הגבאים מיועדת למנהלי בית המדרש בלבד.</p><button class="btn" id="adminLogin">כניסה לחשבון המנהל</button>';$('#adminLogin').onclick=()=>auth('login');return}
 if(!canAdmin()){panel.innerHTML='<p>החשבון הנוכחי אינו חשבון מנהל. אין הרשאה לצפות בבקשות הרשמה.</p><button class="btn outline" id="adminAccount">החשבון שלי</button>';$('#adminAccount').onclick=account;return}
 if(!me.emailVerified){panel.innerHTML='<p class="pending">כדי לנהל את בית המדרש יש לאמת תחילה את כתובת המייל של חשבון המנהל.</p><button class="btn" id="adminVerify">אימות המייל שלי</button>';$('#adminVerify').onclick=account;return}
 $('#adminReports').hidden=false;$('#adminReports').onclick=()=>adminReports();if(me.isOwner){$('#adminBackups').hidden=false;$('#adminBackups').onclick=backupSettings;}
 admin();
}
async function admin(filter='pending',offset=0){
 if(typeof filter!=='string')filter='pending';
 if(!canAdmin())return;
 if(!me.emailVerified){if(atAdmin)renderAdminPage();else account();return}
 const page=atAdmin,uid=me.id,serial=++adminSerial;
 if(!page)modal('ניהול בית המדרש','<p class="muted">טוען בקשות הרשמה וחשבונות…</p>');
 const root=page?$('#adminPanel'):$('#modalBody');
 if(!root)return;
 if(page){close();root.innerHTML='<p class="muted">טוען בקשות הרשמה וחשבונות…</p>'}
 const current=()=>serial===adminSerial&&uid===me?.id&&page===atAdmin&&root.isConnected&&(page||($('#modal').open&&$('#modalTitle').textContent==='ניהול בית המדרש'));
 try{
  const r=await api('admin?status='+encodeURIComponent(filter)+'&offset='+offset);
  if(!current())return;
  if(offset&&!r.users.length){await admin(filter,Math.max(0,offset-100));return}
  const states={pending:'ממתין לאישור',approved:'מאושר לכתיבה',blocked:'חסום',admin:'מנהל',member:'משתמש'};
  const count=k=>r.totals?.find(x=>x.status===k)?.count||0;
  adminCountRequest++;adminCount=count('pending');renderAdminBadge();
  const filterNames={pending:'ממתינים לאישור',all:'כל החשבונות',approved:'מאושרים',blocked:'חסומים'};
  const total=filter==='all'?r.totals.reduce((a,x)=>a+x.count,0):count(filter);
  const users=r.users.map(u=>{
   const awaiting=u.status==='pending',verified=!!u.email_verified_at;
   return `<div class="adminitem"><div class="admin-user-head"><b>${esc(u.display_name)}</b><span class="admin-state ${awaiting&&verified?'ready':''}">${awaiting?(verified?'ממתין לאישור הגבאי':'ממתין לאימות מייל'):esc(states[u.status])}</span></div><small>שם כניסה: ${esc(u.handle)} · ${u.is_owner?'בעל האתר':esc(states[u.role])} · ${u.email?esc(u.email)+(verified?' · מייל מאומת':' · מייל לא מאומת'):'חסר מייל'} · נרשם ${esc(fmt(u.created_at))}</small>${u.application_note?`<p class="question">הערת הרשמה: ${esc(u.application_note)}</p>`:''}${u.reviewed_at?`<small>עדכון אחרון: ${esc(fmt(u.reviewed_at))}</small>`:''}<div class="formactions">${u.role==='member'?`${u.status!=='approved'?`<button class="btn small" data-user="${esc(u.id)}:approved" ${verified?'':'disabled title="יש להמתין לאימות כתובת המייל"'}>אישור לכתיבה</button>`:''}${u.status!=='pending'?`<button class="btn small outline" data-user="${esc(u.id)}:pending">השהיה</button>`:''}${u.status!=='blocked'?`<button class="btn small danger" data-user="${esc(u.id)}:blocked">חסימה</button>`:''}`:''}${me.isOwner&&!u.is_owner&&u.status==='approved'?`<button class="btn small ${u.role==='admin'?'danger':'light'}" data-role="${esc(u.id)}:${u.role==='admin'?'member':'admin'}">${u.role==='admin'?'הסרת הרשאת ניהול':'מינוי למנהל'}</button>`:''}</div></div>`;
  }).join('');
  root.innerHTML=`<div class="adminstats"><div><b>${count('pending')}</b><small>ממתינים לאישור</small></div><div><b>${r.ready}</b><small>מתוכם אימתו מייל וניתן לאשר</small></div><div><b>${count('approved')}</b><small>מאושרים (כולל מנהלים)</small></div><div><b>${count('blocked')}</b><small>חסומים</small></div></div><div class="sectiontitle"><h2>בקשות הרשמה ומשתתפים</h2><button id="adminRefresh" class="btn outline">רענון</button></div><label class="field">סינון<select id="adminFilter">${options(filterNames,filter)}</select></label><p class="muted">מוצגים ${r.users.length?offset+1:0}–${offset+r.users.length} מתוך ${total} חשבונות. בקשה עם מייל מאומת ניתנת לאישור לכתיבה.</p><div id="adminUsers">${users||'<p class="empty">אין חשבונות במצב זה.</p>'}</div><div class="study-buttons">${offset?'<button class="btn outline" id="adminPrev">העמוד הקודם</button>':''}${r.more?'<button class="btn outline" id="adminNext">העמוד הבא</button>':''}</div>${r.pendingMail?`<p class="pending">${esc(r.pendingMail-r.failedMail)} הודעות ממתינות לניסיון שליחה נוסף. ${r.failedMail?esc(r.failedMail)+' הודעות נכשלו לאחר כל הניסיונות.':''}</p>`:''}<button class="btn outline" id="adminMail">תור הדואר והודעות שנכשלו${r.failedMail?' ('+r.failedMail+')':''}</button><details class="study-fold"><summary>כלי ניהול נוספים</summary><p class="muted">חסימה מונעת כניסה וכתיבה; אינה מוחקת פרסומים. הערות הרשמה פרטיות למנהלים.</p>${me.isOwner?'<p>למינוי מנהל נוסף: בחרו ״כל החשבונות״, אשרו את המשתמש לכתיבה ולחצו ״מינוי למנהל״.</p>':''}${page?'<button class="btn outline" id="adminContent">ניהול מבנה ותוכן הסוגיות</button>':''}<h3>הצעות ענפים ותיקונים · ${r.proposals.length}</h3>${r.proposals.map(p=>`<div class="adminitem"><b>${esc(p.title)}</b><small> · ${esc(p.display_name)} · ${esc(p.status)}</small><p>${esc(p.text)}</p><div class="formactions"><button class="btn small" data-prop="${esc(p.id)}:reviewed">נבדק</button><button class="btn small outline" data-prop="${esc(p.id)}:closed">סגור</button></div></div>`).join('')||'<p class="muted">אין הצעות.</p>'}<details class="adminaudit"><summary>יומן ניהול (30 פעולות אחרונות)</summary>${(r.audit||[]).map(a=>`<div class="adminitem"><b>${esc(a.display_name)}</b> · ${a.action==='user_role'?'הרשאת ניהול':'מצב חשבון'} · ${esc(states[a.old_status]||a.old_status)} ← ${esc(states[a.new_status]||a.new_status)}<small> · ${esc(fmt(a.created_at))}</small></div>`).join('')||'<p class="muted">אין פעולות קודמות.</p>'}</details></details>`;
  const find=s=>root.querySelector(s);
  find('#adminFilter').onchange=e=>admin(e.target.value);
  find('#adminRefresh').onclick=()=>admin(filter,offset);find('#adminMail').onclick=adminMail;
  if(find('#adminPrev'))find('#adminPrev').onclick=()=>admin(filter,Math.max(0,offset-100));
  if(find('#adminNext'))find('#adminNext').onclick=()=>admin(filter,offset+100);
  if(find('#adminContent'))find('#adminContent').onclick=()=>{
   modal('ניהול תוכן הסוגיות',`<form id="adminTopicChoice" class="formgrid">${sel('בחרו סוגיה','tid',Object.fromEntries(data.topics.map(t=>[t.id,t.title])),topic?.id)}${end('ניהול הסוגיה')}</form>`);
   wire('#adminTopicChoice',async f=>{const tid=val(f,'tid');close();if(await select(tid))await studyManage()});
  };
  root.querySelectorAll('[data-user]').forEach(b=>b.onclick=async()=>{
   const [id,status]=b.dataset.user.split(':');if(!confirm('לשנות את מצב החשבון ל־'+states[status]+'?'))return;
   try{b.disabled=true;await api('admin/user','POST',{id,status});await admin(filter,offset);toast('מצב החשבון עודכן ונרשם ביומן.')}catch(e){b.disabled=false;toast(e.message)}
  });
  root.querySelectorAll('[data-role]').forEach(b=>b.onclick=()=>{
   const [id,role]=b.dataset.role.split(':'),u=r.users.find(x=>x.id===id);
   modal(role==='admin'?'מינוי מנהל נוסף':'הסרת הרשאת ניהול',`<p>${esc(u.display_name)} · ${esc(u.handle)}</p><p class="pending">${role==='admin'?'המנהל יוכל לאשר ולחסום משתמשים, לערוך תקצירים ולהסתיר תוכן.':'החשבון יחזור להיות משתמש רגיל ומאושר לכתיבה.'} ההתחברויות הקיימות שלו ינותקו ויידרש להתחבר שוב.</p><form id="roleForm" class="formgrid">${field('הסיסמה שלך לאישור','currentPassword','password','','required maxlength="128" autocomplete="current-password"')}${end(role==='admin'?'אישור מינוי למנהל':'אישור הסרת הרשאה')}</form>`);
   wire('#roleForm',async f=>{await api('admin/role','POST',{id,role,currentPassword:val(f,'currentPassword')});await admin(filter,offset);toast('הרשאת הניהול עודכנה. יש להתחבר מחדש בחשבון ששונה.')});
  });
  root.querySelectorAll('[data-prop]').forEach(b=>b.onclick=async()=>{const [id,status]=b.dataset.prop.split(':');try{await api('admin/proposal','POST',{id,status});admin(filter,offset)}catch(e){toast(e.message)}});
 }catch(e){
  if(!current())return;
  root.innerHTML=`<p class="pending">${esc(e.message)}</p><button class="btn outline" id="adminRetry">בדיקת החשבון וטעינה מחדש</button>`;
  root.querySelector('#adminRetry').onclick=async()=>{await refreshMe();if(atAdmin)renderAdminPage();else if(canAdmin()&&me.emailVerified)admin(filter,offset);else account()};
 }
}
function guide(){modal('כללי בית המדרש',`<div class="formgrid"><div class="listbox scope-rule"><h3>יסוד בית המדרש — בירור סוגיות בהלכה בלבד</h3><p>${esc(scopeRule)}</p></div><div class="listbox"><h3>סוגי הסוגיות</h3><p>אפשר לפתוח סוגיא בשני אופנים:</p><p><b>סוגיא עיונית</b> — בירור ענין בהלכה על פרטיו, מתוך עיון במקורות, העלאת ראיות וקושיות וביאור השיטות, בלא צורך לחלק את דברי הכותבים לצדדים.</p><p><b>סוגיא שבמחלוקת (פולמוס)</b> — בירור ענין שיש בו צדדים חלוקים, באופן שהראיות, הקושיות והתשובות מסודרות לפי צדדי המחלוקת.</p><p>אפשר לקבוע אופן בירור אחר לענף מסוים בתוך הסוגיא. כללי בית המדרש חלים בשני האופנים.</p></div><div class="listbox"><h3>השימוש במאגרי ספרים</h3><p>בית המדרש נועד להרבצת תורה ואינו פועל למטרות רווח. מוצגים רק ספרים ומהדורות שיש רשות להציגם, תוך ציון מקורם ותנאי הרישיון. ניתן לדווח על טעויות מתוך חלון המקור.</p></div><div class="listbox"><h3>א. מבררים טענה אחת</h3> בוחרים ענף מתאים. אם נושא חסר, מוסיפים פרק או ענף חדש. כל משתתף מאושר יכול לייסד סוגיה שלמה.</div><div class="listbox"><h3>ב. עמדה מסודרת</h3> תמצית, ראיות, מענה לקושיות ומראה מקום מדויק. אפשר להציג צד שלישי.</div><div class="listbox"><h3>ג. מעדכנים במקום להכפיל</h3> לכל משתתף הודעה אחת בענף, הכוללת את עמדתו, ראיותיו והערותיו. יש לעדכן את ההודעה הקיימת; המענים לדבריו של חבר נשמרים בתוכה, והגרסאות נשמרות לעיון.</div><div class="listbox"><h3>כתיבה בשם אחד</h3><p>${esc(identityRule)}</p></div><div class="listbox"><h3>ד. שמירת כבוד</h3> אין לתקוף אישית. אין להכריע למעשה מתוך האתר.</div><div class="listbox"><h3>ה. ניהול ואישור</h3> המנהלים מאשרים חשבונות, מעדכנים תקציר ונקודות מוסכמות ויכולים להסתיר תוכן שאינו מתאים. בעל האתר רשאי למנות מנהלים נוספים.</div><div class="listbox"><h3>ו. פניות פרטיות</h3> אפשר לפנות למשתתף אחר לצורך הלימוד. אין להטריד, לפרסם הודעה פרטית של אחר ללא רשותו או להשתמש בתיבה לעקיפת כללי בית המדרש. כל משתתף יכול לחסום פניות.</div></div>`)}
function privacy(){modal('פרטיות וכללי פרסום','<p>שם התצוגה, עמדות, גרסאות ותגובות מוצגים לציבור. שם הכניסה, כתובת המייל וגיבוב הסיסמה אינם מוצגים לציבור. המייל משמש לאימות, לאיפוס סיסמה ולהתראות למנהלים. דיווחים על טעויות בספרים נשלחים למאגרי הספרים ללא פרטי החשבון; אין לכלול בהם פרטים אישיים. המנהלים רואים שמות כניסה, מצב חשבון והערות ההרשמה הפרטיות, והמערכת שומרת יומן שינויי אישור; אין לפרסם פרטים אישיים של אחרים. לשרת נשמרים מזהה התחברות ומוני הגבלת קצב זמניים; ספק האחסון עשוי לנהל יומני אבטחה. הודעות פרטיות אינן פומביות, אינן מופיעות בחיפוש או ביומן הסוגיה, ואינן מוצגות למנהל דרך ממשק האתר. הן נשמרות במסד הנתונים ואינן מוצפנות מקצה לקצה; לבעל גישה ישירה למסד הנתונים עשויה להיות גישה אליהן. בקשות להסרת תוכן או חשבון ניתן להעביר לעורך באמצעות הצעה או דרך פרטי הקשר שיפרסם מנהל האתר.</p>')}
function download(filename,obj){const u=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
async function share(){const u=location.href;try{await navigator.clipboard.writeText(u);toast('הקישור הועתק.')}catch{modal('קישור לענף',`<input readonly value="${esc(u)}" aria-label="קישור לענף">`)}}
function focusContent(id){
 const el=$$('[data-content-id]').find(e=>e.dataset.contentId===id);
 if(el){el.classList.add('focused-content');el.scrollIntoView({block:'center',behavior:'smooth'})}
}
async function searchResultOpen(r){
 $('#results').hidden=true;$('#search').value='';searchGeneration++;close();
 if(r.type==='resource'||r.type==='proof'){if(await select(r.topic_id,r.branch_id||null))openProof(r.resource_id||r.id,0,r.type==='proof'?r.id:null)}
 else if(r.type==='summary'){if(await select(r.topic_id))studySummaries(0,r.id)}
 else select(r.topic_id,r.branch_id||(r.kind==='topic'?null:r.id),true,['position','comment'].includes(r.type)?r:null);
}
function searchRows(results){
 return results.map((r,i)=>`<button class="searchresult" data-result="${i}"><b>${esc(r.title||r.name||searchLabels[r.type])}</b><small>${esc(searchLabels[r.type])} · ${esc(data.topics.find(t=>t.id===r.topic_id)?.title||'')}</small><small>${esc((r.excerpt||'').slice(0,200))}</small></button>`).join('')||'<p class="muted center">אין תוצאות.</p>';
}
function search(q){
 const query=q.trim(),el=$('#results'),generation=++searchGeneration;
 clearTimeout(searchTimer);
 if(query.length<2){el.hidden=true;return}
 el.hidden=false;el.innerHTML='<p class="muted center">מחפש…</p>';
 searchTimer=setTimeout(async()=>{
  if(generation!==searchGeneration)return;
  try{
   let results,more=false;
   if(online&&!preview){const r=await api('community/search?q='+encodeURIComponent(query));results=r.results;more=r.more}
   else results=data.topics.flatMap(t=>flat(t).filter(({c,b})=>norm([c.title,b.title,b.summary].join(' ')).includes(norm(query))).map(({b})=>({id:b.id,topic_id:t.id,title:b.title,excerpt:b.summary,type:'node'}))).slice(0,25);
   if(generation!==searchGeneration)return;
   el.innerHTML=(online?'<button class="btn outline full" id="advancedSearch">חיפוש מורחב וסינון'+(more?' · תוצאות נוספות':'')+'</button>':'')+searchRows(results);
   if($('#advancedSearch'))$('#advancedSearch').onclick=()=>{el.hidden=true;advancedSearch(query)};
   el.querySelectorAll('[data-result]').forEach(b=>b.onclick=()=>searchResultOpen(results[Number(b.dataset.result)]));
  }catch(e){if(generation===searchGeneration)el.innerHTML='<p class="muted">'+esc(e.message)+'</p>'}
 },280);
}
async function advancedSearch(query){
 let people=[];try{people=(await api('community/people')).people||[]}catch{}
 modal('חיפוש בכל הסוגיות',`<form id="advancedSearchForm" class="formgrid">${field('מילים, פוסק או מראה מקום','q','search',query,'required minlength="2" maxlength="160"')}${sel('סוגיה','topicId',{'':'כל הסוגיות',...Object.fromEntries(data.topics.map(t=>[t.id,t.title]))},'')}${sel('סוג התוכן','type',searchLabels,'all')}${sel('כותב','userId',{'':'כל הכותבים',...Object.fromEntries(people.map(u=>[u.id,u.name]))},'')}${field('מתאריך (רשות)','since','date')}${end('חיפוש')}</form><div id="advancedResults"></div><div id="advancedPages" class="study-buttons"></div>`);
 const form=$('#advancedSearchForm');let generation=0;
 const run=async(offset=0)=>{
  const token=++generation,p=new URLSearchParams(new FormData(form));p.set('offset',String(offset));$('#advancedResults').textContent='מחפש…';
  try{const r=await api('community/search?'+p);if(token!==generation||!form.isConnected)return;$('#advancedResults').innerHTML=searchRows(r.results);$('#advancedResults').querySelectorAll('[data-result]').forEach(b=>b.onclick=()=>searchResultOpen(r.results[Number(b.dataset.result)]));$('#advancedPages').innerHTML=(offset?'<button class="btn outline" id="searchPrev">תוצאות קודמות</button>':'')+(r.more?'<button class="btn outline" id="searchNext">תוצאות נוספות</button>':'');if($('#searchPrev'))$('#searchPrev').onclick=()=>run(Math.max(0,offset-25));if($('#searchNext'))$('#searchNext').onclick=()=>run(offset+25)}catch(e){if(form.isConnected&&token===generation)$('#advancedResults').textContent=e.message}
 };
 wire('#advancedSearchForm',async()=>run());await run();
}
const searchLabels={"all":"כל התוכן","node":"פרקים וענפים","resource":"ראיות ומקורות","position":"עמדות","comment":"הערות ומענים","summary":"תמציות","proof":"פלפול על ראיות"};
$('#account').onclick=account;$('#help').onclick=guide;$('#rulesFooter').onclick=guide;$('#privacy').onclick=privacy;$('#close').onclick=close;$('#homeLink').onclick=e=>{e.preventDefault();showHome()};$('#menu').onclick=e=>{e.stopPropagation();document.body.classList.toggle('navopen')};$('#search').oninput=e=>search(e.target.value);document.addEventListener('click',e=>{if(!e.target.closest('.searchwrap'))$('#results').hidden=true;if(document.body.classList.contains('navopen')&&!e.target.closest('#sidebar,#menu'))document.body.classList.remove('navopen')});window.addEventListener('popstate',()=>{if(!booting)fromHash()});window.addEventListener('hashchange',()=>{if(booting)return;const [t,b]=location.hash.slice(1).split('/');if(t==='latest'&&!b?!atLatest:atLatest|| (t==='admin'&&!b?!atAdmin:atAdmin||((!t||t==='home')?!atHome:atHome||t!==topic.id||(b||null)!==(branch?.id||chapter?.id||null))))fromHash()});
function comparisonMarkup(t,d,selected,bid='',forPrint=false,mode='all'){
 const columns=fn=>`<div class="study-compare-grid" style="--study-cols:${selected.length}">${selected.map(u=>`<div class="study-compare-col"><h4>${forPrint?esc(u.name):authorButton(u.id,u.name)}</h4>${fn(u.id)||'<p class="muted">טרם נכתבו דברים בתחום זה.</p>'}</div>`).join('')}</div>`;
 const note=p=>`<article><div class="kicker">${esc(proofKinds[p.kind]||p.kind)} · ${esc(p.resourceTitle||'ראיה')}</div>${p.quotation?`<blockquote>${citeText(p.quotation)}</blockquote>`:''}<p class="study-text">${citeText(p.body)}</p></article>`;
 const source=e=>`<article class="study-response"><h4>${esc(e.title)}</h4><p>${esc(e.source)}</p>${e.quotation?`<blockquote>${citeText(e.quotation)}</blockquote>`:''}${e.claim?`<b>ביאור המקור</b><p class="study-text">${citeText(e.claim)}</p>`:''}${e.reply?`<b>דחייה או הסתייגות</b><p class="study-text">${citeText(e.reply)}</p>`:''}</article>`;
 const positions=p=>`<article><div class="kicker">${esc(status[p.status]||p.status)}</div><b>תמצית</b><p class="study-text">${citeText(p.thesis)}</p>${p.evidence?`<b>ראיות</b><p class="study-text">${citeText(p.evidence)}</p>`:''}${p.rebuttal?`<b>מענה לקושיות</b><p class="study-text">${citeText(p.rebuttal)}</p>`:''}${p.sources?.length?`<b>מראי מקומות</b><ul>${p.sources.map(s=>`<li>${src(s)}</li>`).join('')}</ul>`:''}</article>`;
 const names=new Map([[t.id,t.title],...t.chapters.flatMap(c=>[[c.id,c.title],...c.branches.map(b=>[b.id,b.shortTitle||b.title])])]);
 const links=refs=>forPrint?`<small>${(refs||[]).map(x=>esc(names.get(x)||'פריט שאינו גלוי')).join(' · ')}</small>`:(refs||[]).map(x=>`<button class="mini-btn" data-study-ref="${esc(x)}">${esc(names.get(x)||'פריט שאינו גלוי')} ←</button>`).join(' ');
 const authored=d.authoredNodes||[],resources=d.authoredResources||[],proofs=d.proofs||[];
 const intro=authored.filter(n=>n.kind==='topic'&&n.payload.intro);
 const blocks=flat(t).filter(({b})=>!bid||b.id===bid).map(({c,b})=>{
  const ps=d.positions.filter(p=>p.branchId===b.id),cs=d.comments.filter(x=>x.branchId===b.id),notes=proofs.filter(p=>p.branchId===b.id),rs=resources.filter(r=>r.payload.branches.includes(b.id)),ns=authored.filter(n=>n.id===b.id);
  if(!ps.length&&!cs.length&&!notes.length&&!rs.length&&!ns.length)return '';
  return `<section class="study-compare-section"><div class="kicker">${esc(c.title)}</div><h3>${forPrint?esc(b.shortTitle):`<button class="linkbtn" data-study-ref="${esc(b.id)}">${esc(b.shortTitle)}</button>`}</h3>${columns(uid=>ns.filter(n=>n.creatorId===uid).map(n=>`<article><b>נוסח פתיחת הענף</b><p class="study-text">${esc(n.payload.summary)}</p></article>`).join('')+ps.filter(p=>p.userId===uid).map(positions).join('')+rs.filter(r=>r.userId===uid).map(r=>source(r.payload)).join('')+notes.filter(n=>n.userId===uid).map(note).join('')+cs.filter(x=>x.userId===uid).map(x=>`<article class="study-response"><small>${esc(fmt(x.createdAt))} · תגובה</small>${x.quotation?`<blockquote>${esc(x.quotation)}</blockquote>`:''}<p class="study-text">${esc(x.text)}</p></article>`).join(''))}</section>`;
 }).join('');
 const chapterIntros=authored.filter(n=>n.kind==='chapter'&&n.payload.intro);
 const summaries=`<section class="study-compare-section"><h3>תמציות השיטות בכל הסוגיה</h3>${columns(uid=>d.summaries.filter(s=>s.userId===uid).map(s=>`<p class="study-text">${citeText(s.body)}</p>${links(s.refs)}`).join(''))}</section>`;
 return `${d.limited?'<p class="pending">מוצג חלק מן התוכן (עד 2,000 פריטים מכל סוג). בחרו ענף ממוקד להמשך עיון.</p>':''}${mode==='summary'?'':(!bid&&(intro.length||chapterIntros.length)?`<section class="study-compare-section"><h3>פתיחת הסוגיה והפרקים</h3>${columns(uid=>[...intro,...chapterIntros].filter(n=>n.creatorId===uid).map(n=>`<h4>${esc(n.payload.title)}</h4><p class="study-text">${esc(n.payload.intro)}</p>`).join(''))}</section>`:'')+(blocks||'<p class="muted">אין דברי הכותבים בתחום שנבחר.</p>')}${summaries}`;
}
function printDocument(title,content){
 let sheet=$('#printStudyDocument');
 if(sheet)sheet.remove();
 sheet=document.createElement('article');sheet.id='printStudyDocument';sheet.dir='rtl';sheet.innerHTML=`<h1>${esc(title)}</h1><p class="muted">בית המדרש הערוך · ${esc(fmt(new Date().toISOString()))}</p>${content}`;
 document.body.append(sheet);document.body.classList.add('printing-study');
 const cleanup=()=>{sheet.remove();document.body.classList.remove('printing-study')};
 window.addEventListener('afterprint',cleanup,{once:true});window.print();
 // Some mobile browsers do not emit afterprint; the next page remains usable.
 setTimeout(cleanup,1000);
}
function learningMarkup(t,bid=''){
 const visible=flat(t).filter(({b})=>!bid||b.id===bid);
 const p=`<p class="study-text">${esc(t.intro||'')}</p>`;
 return p+t.chapters.filter(c=>visible.some(({b})=>c.branches.some(x=>x.id===b.id))||!bid).map(c=>`<section class="print-chapter"><h2>${esc(c.title)}</h2><p class="study-text">${esc(c.intro||'')}</p>${visible.filter(x=>x.c.id===c.id).map(({b})=>`<section><h3>${esc(b.shortTitle||b.title)}</h3><p class="study-text">${esc(b.summary||'')}</p>${(b.arguments||[]).map(a=>`<b>${esc(a.label)}</b><p class="study-text">${citeText(a.text)}</p>`).join('')}${(b.references||[]).map(r=>`<p>${esc(r.title)}${r.url?' — '+esc(r.url):''}</p>`).join('')}${(t.evidence||[]).filter(e=>e.branches.includes(b.id)).map(e=>`<div class="print-proof"><h4>${esc(e.title)}</h4><p>${esc(e.source)}</p>${e.quotation?`<blockquote>${citeText(e.quotation)}</blockquote>`:''}${e.claim?`<b>ביאור המקור</b><p class="study-text">${citeText(e.claim)}</p>`:''}${e.reply?`<b>מה יש לדחות</b><p class="study-text">${citeText(e.reply)}</p>`:''}</div>`).join('')}</section>`).join('')}</section>`).join('');
}
async function printStudy(){
 const tid=topic.id;
 try{
  const r=online&&!preview?await api('study/compare?topicId='+encodeURIComponent(tid)):{users:[]};
  modal('הדפסת הסוגיה כקונטרס',`<form class="formgrid" id="printStudyForm">${sel('דרך העיון','mode',{learning:'גוף הסוגיה כסדרה (מקורות וראיות)',combined:'גוף הסוגיה ודברי הכותבים שנבחרו',authors:'דברי הכותבים בלבד',summary:'תמציות השיטות בלבד'},'learning')}${sel('תחום','branchId',{'':'כל הסוגיה',...Object.fromEntries(flat(topic).map(({c,b})=>[b.id,c.title+' / '+b.shortTitle]))},'')}<h3>כותבים לעיון (עד שישה)</h3><div class="study-user-picker">${r.users.map(u=>`<label><input type="checkbox" name="users" value="${esc(u.id)}"> ${esc(u.name)}</label>`).join('')||'<p>אין עדיין דברי משתתפים.</p>'}</div><p class="muted">במצב גוף הסוגיה יודפסו המקורות והראיות הפומביים. לבחירת דברי משתתפים בחרו אחד עד שישה כותבים; אפשר להדפיס תמציות בלבד. תוכן מוסתר וטיוטות פרטיות לא ייכללו.</p>${end('פתיחת תצוגת הדפסה')}</form>`);
  wire('#printStudyForm',async f=>{
   const mode=val(f,'mode'),bid=val(f,'branchId'),users=f.getAll('users');if(users.length>6)throw Error('בחרו לכל היותר שישה כותבים.');
   if(mode!=='learning'&&!users.length)throw Error('בחרו את הכותבים שדבריהם ייכללו.');
   let content=mode==='learning'||mode==='combined'?learningMarkup(topic,bid):'';
   if(mode!=='learning'){const d=await api('study/compare?topicId='+encodeURIComponent(tid)+'&users='+encodeURIComponent(users.join(','))+(bid?'&branchId='+encodeURIComponent(bid):''));content+=comparisonMarkup(topic,d,users.map(id=>r.users.find(u=>u.id===id)),bid,true,mode==='summary'?'summary':'all')}
   close();printDocument(topic.title,content);
  });
 }catch(e){toast(e.message)}
}
async function proofOverview(){
 try{
  const r=await api('community/verdicts?topicId='+encodeURIComponent(topic.id));
  const labels={agree:'ראיות שנרשמה בהן הסכמה מפורשת',disagree:'ראיות שבמחלוקת',uncertain:'ראיות הטעונות בירור',unreviewed:'טרם נרשמה עמדה'};
  const group=x=>x.disagree?'disagree':x.uncertain?'uncertain':x.agree?'agree':'unreviewed';
  modal('מצב בירור הראיות',`<p class="muted">החלוקה מבוססת על עמדות שהלומדים סימנו במפורש בנוסח הנוכחי. הסכמה של כמה משתתפים אינה הסכמת כלל המשתתפים.</p>${Object.keys(labels).map(k=>`<section class="listbox"><h3>${labels[k]}</h3>${r.cards.filter(x=>group(x)===k).map(x=>`<div class="study-event"><div><b>${esc(x.title)}</b><small>מסכימים: ${x.agree} · חולקים: ${x.disagree} · טעון בירור: ${x.uncertain}</small></div><button class="mini-btn" data-verdict-proof="${esc(x.id)}">לעיון</button></div>`).join('')||'<p class="muted">אין פריטים.</p>'}</section>`).join('')}`);
  $$('[data-verdict-proof]').forEach(b=>b.onclick=()=>openProof(b.dataset.verdictProof));
 }catch(e){toast(e.message)}
}
async function removeEvidence(rid){
 if(!gate())return;
 try{
  const r=await api('study/resource-delete-check?id='+encodeURIComponent(rid));
  if(!r.allowed){toast('כבר השתתפו בבירור הראיה אחרים, או שאין לכם הרשאה להסירה. יש לפנות לגבאי.');return}
  if(!confirm('להסיר את הראיה מן הציבור? החומר הקודם יישמר לעיון הגבאים.'))return;
  const tid=topic.id,bid=branch?.id||chapter?.id||null;
  await api('study/resource-delete','POST',{id:rid,expectedUpdatedAt:r.revision});close();await loadStudyTree();await select(tid,bid);toast('הראיה הוסרה.');
 }catch(e){toast(e.message)}
}
function wireEvidence(root){
 root.querySelectorAll('[data-remove-proof]').forEach(b=>b.onclick=()=>removeEvidence(b.dataset.removeProof));
 root.querySelectorAll('[data-open-proof]').forEach(b=>b.onclick=()=>openProof(b.dataset.openProof));
 root.querySelectorAll('[data-bookmark-proof]').forEach(b=>b.onclick=()=>saveBookmark('resource',b.dataset.bookmarkProof));
 root.querySelectorAll('[data-edit-proof]').forEach(b=>b.onclick=()=>quickEvidence(b.dataset.editProof));
}
async function quickEvidence(rid=null){
 if(!gate())return;
 if(!flat(topic).length){toast('יש ליצור פרק וענף תחילה.');quickStructure(topic.chapters.length?'branch':'chapter');return}
 try{
  const r=await fetchTreeScope(topic.id,me.role==='admin');
  const resources=r.resources.filter(x=>x.kind==='evidence'&&x.topicId===topic.id);
  const item=rid?resources.find(x=>x.id===rid):null;
  if(rid&&!item){toast('הראיה אינה גלויה.');return}
  editStudyResource(item,'evidence',resources);
 }catch(e){toast(e.message)}
}
function evidenceLibrary(){
 const categories=[...new Set((topic.evidence||[]).map(e=>e.category))],scholars=[...new Set((topic.evidence||[]).map(e=>e.scholar).filter(Boolean))];
 modal('מפתח הראיות והפוסקים',`<p>חפשו שם פוסק, ספר, מראה מקום, או לשון הראיה. הכרטיסים מופיעים עם הדחיות והפניות לענפים שבהם הם נידונים.</p><div class="formgrid">${field('שם הפוסק, הספר או מילה בראיה','evidenceFilter','search','','placeholder="למשל: מנחת כהן"')}${sel('מדור','evidenceCategory',{'':'כל המדורים',...Object.fromEntries(categories.map(x=>[x,x]))},'')}${scholars.length?sel('מחבר מצוין','evidenceScholar',{'':'כל המחברים',...Object.fromEntries(scholars.map(x=>[x,x]))},''):''}<button class="btn outline" id="libraryAdd">＋ הוספת ראיה</button></div><div id="libraryResults"></div>`);
 const redraw=()=>{
  const query=norm($('[name=evidenceFilter]').value),cat=$('[name=evidenceCategory]').value,scholar=$('[name=evidenceScholar]')?.value;
  const es=(topic.evidence||[]).filter(e=>(!cat||e.category===cat)&&(!scholar||e.scholar===scholar)&&(!query||norm([e.title,e.scholar,e.book,e.locator,e.source,e.claim,e.reply,e.quotation].join(' ')).includes(query)));
  $('#libraryResults').innerHTML=`<p class="muted">${es.length} ראיות</p>${es.map(e=>evidenceCard(e,true)).join('')||'<p>אין ראיות מתאימות.</p>'}`;
  wireEvidence($('#libraryResults'));$('#libraryResults').querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>{close();select(topic.id,b.dataset.jump)});
 };
 $('[name=evidenceFilter]').oninput=redraw;$('[name=evidenceCategory]').onchange=redraw;if($('[name=evidenceScholar]'))$('[name=evidenceScholar]').onchange=redraw;$('#libraryAdd').onclick=()=>quickEvidence();redraw();
}
async function openProof(rid,offset=0,focus=null){
 if(preview||!online){toast('הפלפול זמין באתר המחובר לשרת.');return}
 const r=studyResources.find(x=>x.id===rid);
 if(!r){toast('הראיה אינה גלויה כעת.');return}
 const tid=r.topicId,e=r.payload;
 try{
  const d=await api('community/proof?id='+encodeURIComponent(rid)+'&public=1&offset='+offset+(focus?'&focus='+encodeURIComponent(focus):''));offset=d.offset??offset;
  if(topic.id!==tid){const t=data.topics.find(x=>x.id===tid);if(!t)return;select(tid,e.branches.find(id=>flat(t).some(({b})=>b.id===id))||null)}
  const mine=d.votes.find(v=>v.userId===me?.id),counts=Object.keys(verdicts).map(k=>({k,count:d.votes.filter(v=>v.verdict===k).length})),agree=counts[0].count,disagree=counts[1].count,uncertain=counts[2].count;
  const label=disagree?'יש מחלוקת מפורשת':uncertain?'טעון בירור':agree?'יש הסכמה מפורשת של '+agree+' משתתפים (לא בהכרח כולם)':'טרם נרשמה עמדה מפורשת';
  const canEdit=me&&(me.role==='admin'||r.creatorId===me.id);
  modal((e.claim?'ראיה ופלפול — ':'מקור ופלפול — ')+e.title,`<article class="proof-root"><div class="kicker">${esc(e.category)}${e.scholar?' · '+esc(e.scholar):''}${r.creator?' · '+authorButton(r.creatorId,r.creator):''}</div><h3>מראה מקום</h3><p class="study-text">${src(e.source)}</p>${sourceDetails(e)}${e.quotation?`<h3>לשון המקור</h3><blockquote class="source-quote study-text" data-quote-root>${citeText(e.quotation)}</blockquote>`:''}${e.claim?`<h3>ביאור המקור</h3><p class="study-text" data-quote-root>${citeText(e.claim)}</p>`:''}${e.reply?`<h3>דחייה / הסתייגות</h3><p class="study-text" data-quote-root>${citeText(e.reply)}</p>`:''}<p class="muted">${esc(e.state||'')}</p><div class="study-buttons">${studyButton('proofRespond',e.claim?'השבה על הראיה':'כתיבת ביאור או שאלה')}<button type="button" class="mini-btn" data-resource-link="${esc(rid)}">העתקת קישור למקור</button>${privateLink(r.creatorId)}${studyButton('proofQuestion','בקשת בירור מכותב')}${studyButton('proofBookmark','שמירה בסימניות')}${me&&!readerView?studyButton('watchProof','מעקב אחר הראיה'):''}${canEdit?studyButton('proofEdit','עריכת הראיה')+studyButton('proofRemove','מחיקת הראיה'):''}${studyButton('proofHistory','היסטוריית הראיה')}${reportLink('resource',rid)}</div></article><section id="proofAttachments" class="proof-attachments"><h3>קבצים ותצלומי מקורות</h3><p class="muted">טוען קבצים…</p></section>${e.claim?`<section class="proof-verdict"><h3>מצב הבירור</h3><p>${esc(label)}${d.votesLimited?' · מוצגת רשימה חלקית':''}</p><div class="study-buttons">${counts.map(({k,count})=>`<button class="btn outline ${mine?.verdict===k?'chosen-verdict':''}" data-verdict="${k}">${verdicts[k]} (${count})</button>`).join('')}${mine?'<button class="mini-btn" id="clearVerdict">ביטול עמדתי</button>':''}</div><details><summary>מי הביע עמדה?</summary>${d.votes.map(v=>`<p>${authorButton(v.userId,v.name)} — ${verdicts[v.verdict]}</p>`).join('')||'<p>אין עדיין עמדות.</p>'}</details><small class="muted">העמדה מתייחסת לנוסח הנוכחי של הראיה בלבד; אין היא פסק הלכה או הסכמה של כלל הלומדים.</small></section>`:''}<h3>הפלפול על ${e.claim?'ראיה זו':'מקור זה'}</h3><div id="proofThread">${d.replies.map(p=>proofReplyCard(p,d.replies)).join('')||'<p class="empty">טרם נכתבו השגות או תשובות.</p>'}</div><div class="study-buttons">${offset?studyButton('proofPrevious','תגובות קודמות'):''}${d.more?studyButton('proofNext','תגובות נוספות'):''}</div>`);
  loadAttachments(rid,$('#proofAttachments'));
  $('#proofRespond').onclick=()=>proofReplyForm(r,null,e.claim&&!isOpenStudy()?'objection':'clarification',selectedProofQuote($('#modalBody'),'[data-quote-root]'));
  if($('#watchProof'))$('#watchProof').onclick=()=>itemWatch('resource',rid,e.title);
  $('#proofQuestion').onclick=()=>proofReplyForm(r,null,'question',selectedProofQuote($('#modalBody'),'[data-quote-root]'));
  $('#proofBookmark').onclick=()=>saveBookmark('resource',rid);
  $('#proofHistory').onclick=()=>studyHistory('resource',rid);if($('#proofEdit'))$('#proofEdit').onclick=()=>quickEvidence(rid);if($('#proofRemove'))$('#proofRemove').onclick=()=>removeEvidence(rid);
  $$('[data-verdict]').forEach(b=>b.onclick=async()=>{if(!gate())return;try{await api('community/vote','PUT',{resourceId:rid,verdict:b.dataset.verdict});openProof(rid,offset)}catch(err){toast(err.message)}});
  if($('#clearVerdict'))$('#clearVerdict').onclick=async()=>{try{await api('community/vote','PUT',{resourceId:rid,verdict:null});openProof(rid,offset)}catch(err){toast(err.message)}};
  $$('[data-proof-reply]').forEach(b=>b.onclick=()=>{const p=d.replies.find(x=>x.id===b.dataset.proofReply);proofReplyForm(r,p,'answer',selectedProofQuote(b.closest('.proof-note'),'[data-quote-body]'))});
  wireDeleteContent($('#modalBody'),'proof',d.replies,()=>openProof(rid,offset));
   $$('[data-proof-edit]').forEach(b=>b.onclick=()=>editProofReply(r,d.replies.find(x=>x.id===b.dataset.proofEdit)));
  $$('[data-proof-hist]').forEach(b=>b.onclick=()=>studyHistory('proof',b.dataset.proofHist));
  $$('[data-proof-hide]').forEach(b=>b.onclick=async()=>{const p=d.replies.find(x=>x.id===b.dataset.proofHide);if(!confirm(p.hidden?'להשיב את התגובה?':'להסיר תגובה זו והתגובות לה מהציבור?'))return;try{await api('community/edit-reply','PUT',{id:p.id,hidden:!p.hidden,expectedUpdatedAt:p.updatedAt});openProof(rid,offset)}catch(err){toast(err.message)}});
  if(focus)focusContent(focus);if($('#proofPrevious'))$('#proofPrevious').onclick=()=>openProof(rid,Math.max(0,offset-100));if($('#proofNext'))$('#proofNext').onclick=()=>openProof(rid,offset+100);
 }catch(err){toast(err.message)}
}
async function loadAttachments(rid,root){
 if(!root)return;
 try{
  const r=await api('study/attachments?resourceId='+encodeURIComponent(rid));if(!root.isConnected)return;
  root.innerHTML=`<h3>קבצים ותצלומי מקורות</h3><div class="attachment-grid">${r.items.map(f=>{const url='/api/study/attachment?id='+encodeURIComponent(f.id);return `<article class="attachment-card ${f.hidden?'hiddenpost':''}">${f.mime.startsWith('image/')&&!f.hidden?`<a href="${url}&download=1" target="_blank" rel="noopener"><img loading="lazy" src="${url}" alt="${esc(f.filename)}"></a>`:''}<b>${esc(f.filename)}</b><small>${Math.max(1,Math.round(f.bytes/1024))} KB · ${esc(f.uploader)}${f.hidden?' · מוסתר':''}</small><div class="study-buttons"><a class="btn outline" href="${url}&download=1" download>הורדת הקובץ</a>${me&&(me.role==='admin'||me.id===f.uploaderId)?`<button class="mini-btn" data-file-visibility="${esc(f.id)}">${f.hidden?'השבה לפרסום':'הסתרה'}</button>`:''}</div></article>`}).join('')||'<p class="muted">טרם צורפו קבצים לראיה.</p>'}</div>${r.canUpload?'<button id="attachSource" class="btn outline">＋ צירוף PDF או תמונה</button>':''}<p class="muted">קובצי PDF נפתחים להורדה בלבד. הקבצים מועלים בידי המשתתפים ולא עוברים בדיקת תוכן או סריקת נוזקות.</p>`;
  if(root.querySelector('#attachSource'))root.querySelector('#attachSource').onclick=()=>uploadAttachment(rid);
  root.querySelectorAll('[data-file-visibility]').forEach(b=>b.onclick=async()=>{const f=r.items.find(x=>x.id===b.dataset.fileVisibility);if(!f||!confirm(f.hidden?'להחזיר את הקובץ לפרסום?':'להסתיר את הקובץ מן הציבור?'))return;try{await api('study/attachment-visibility','PUT',{id:f.id,hidden:!f.hidden,expectedUpdatedAt:f.updatedAt});await loadAttachments(rid,root)}catch(e){toast(e.message)}});
 }catch(e){if(root.isConnected)root.textContent=e.message}
}
function uploadAttachment(rid){
 if(!gate())return;
 modal('צירוף מקור לראיה',`<form id="attachmentForm" class="formgrid"><label class="field">בחרו PDF, JPEG, PNG או WebP (עד 5 MB)<input name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"></label><label><input type="checkbox" name="rights" required> יש לי רשות לפרסם את הקובץ ואין בו פרטים פרטיים של אחרים.</label><p class="muted">הקובץ יוצג לציבור. אין להעלות ספרים מוגנים ללא רשות או קבצים שיש בהם מידע פרטי. אפשר להסתיר את הקובץ לאחר הפרסום.</p>${end('העלאת הקובץ')}</form><button id="backToProof" class="btn outline">חזרה לראיה</button>`);
 $('#backToProof').onclick=()=>openProof(rid);
 wire('#attachmentForm',async f=>{
  const file=f.get('file');if(!(file instanceof File)||!file.size||file.size>5*1024*1024)throw Error('יש לבחור קובץ בגודל עד 5 MB.');
  const mime=file.type||({pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'}[file.name.split('.').at(-1).toLowerCase()]);
  if(!mime)throw Error('סוג קובץ לא נתמך.');
  const p=new URLSearchParams({resourceId:rid,name:file.name,rights:f.has('rights')?'1':'0'});
  const response=await fetch('/api/study/attachment-upload?'+p,{method:'POST',credentials:'same-origin',headers:{'Content-Type':mime},body:file});
  const r=await response.json();if(!response.ok)throw Error(r.error||'העלאת הקובץ נכשלה.');
  toast('הקובץ צורף לראיה.');await openProof(rid);
 });
}
function proofReplyCard(p,rows){
 const parent=rows.find(x=>x.id===p.parentId);
 return `<article data-content-id="${esc(p.id)}" class="proof-note ${p.hidden?'hiddenpost':''}" style="--depth:${Math.min(4,p.depth||0)}"><div class="proof-heading"><strong>${esc(proofKinds[p.kind]||p.kind)}</strong><span>${authorButton(p.userId,p.name)} · ${esc(fmt(p.updatedAt))}${p.hidden?' · מוסתר':''}</span></div>${p.branchId?`<small class="muted">ענף: <a class="study-reference" href="#${esc(topic.id)}/${esc(p.branchId)}">${esc(branchName(p.branchId))}</a></small>`:''}${p.parentId?`<small class="muted">בתגובה ל${parent?'דברי '+esc(parent.name):'תגובה קודמת'}</small>`:''}${p.quotation?`<blockquote class="source-quote study-text">${citeText(p.quotation)}</blockquote>`:''}<p class="study-text" data-quote-body>${citeText(p.body)}</p><div class="study-buttons">${deleteContentButton('proof',p)}${copyContentButton('proof',p)}${!p.hidden?privateLink(p.userId)+reportLink('proof',p.id):''}${!p.hidden&&p.depth<8?`<button class="mini-btn" data-proof-reply="${esc(p.id)}">השב / צטט קטע</button>`:''}<button class="mini-btn" data-proof-hist="${esc(p.id)}">היסטוריה</button>${me&&(me.role==='admin'||p.userId===me.id)?`<button class="mini-btn" data-proof-edit="${esc(p.id)}">עריכה</button>`:''}${me?.role==='admin'?`<button class="mini-btn" data-proof-hide="${esc(p.id)}">${p.hidden?'השבה':'הסרה'}</button>`:''}</div></article>`;
}
function selectedProofQuote(container,selector){
 const selection=window.getSelection(),value=selection?.toString().trim();
 if(!value||value.length>4000)return '';
 const range=selection.rangeCount?selection.getRangeAt(0):null;
 if(!range)return '';
 return [...container.querySelectorAll(selector)].some(el=>el.contains(range.startContainer)&&el.contains(range.endContainer)&&el.textContent.includes(value))?value:'';
}
async function proofReplyForm(r,p,kind,quotation=''){
 if(!gate())return;
 let locks=[];try{if(me?.role!=='admin')locks=(await api('study/governance?topicId='+encodeURIComponent(r.topicId))).locks;}catch(e){toast(e.message);return}
 const branches=flat(topic).filter(({b})=>r.payload.branches.includes(b.id)&&!locks.includes(b.id));
 if(p&&locks.includes(p.branchId)){toast('הענף נעול לכתיבה.');return}
 if(!branches.length){toast('אין ענף גלוי לראיה זו.');return}
 let people=[];if(!p){try{people=(await api('community/people')).people}catch{}}
 modal(p?'השבה לדברי '+p.name:'פלפול על הראיה',`<form class="formgrid" id="proofReplyForm">${sel('סוג הדברים','kind',proofKinds,kind)}${p?'':sel('הענף','branchId',Object.fromEntries(branches.map(({b})=>[b.id,b.shortTitle])),branches.some(({b})=>b.id===branch?.id)?branch.id:branches[0].b.id)+sel('הפניה למשתתף מסוים (רשות)','targetUserId',{'':'למחבר הראיה / לכל הלומדים',...Object.fromEntries(people.filter(u=>u.id!==me.id).map(u=>[u.id,u.name]))},'')}${area('ציטוט מדויק מתוך הדברים הנידונים (רשות)','quotation',quotation,'maxlength="4000"')}${area('תוכן הדברים','body','','required maxlength="12000" rows="7"')}${end('פרסום הדברים')}</form>`);
 $('#proofReplyForm').dataset.draftKey=r.id+':'+(p?.id||'root');
 wire('#proofReplyForm',async f=>{await api('community/reply','POST',{resourceId:r.id,parentId:p?.id||null,branchId:p?.branchId||val(f,'branchId'),kind:val(f,'kind'),body:val(f,'body'),quotation:val(f,'quotation'),targetUserId:val(f,'targetUserId')||null});toast('הדברים פורסמו.');await openProof(r.id)});
}
function editProofReply(r,p){
 if(!gate())return;
 const adminEdit=me.role==='admin'&&p.userId!==me.id;
 modal('עריכת דברים',`<form class="formgrid" id="proofEditForm">${sel('סוג הדברים','kind',proofKinds,p.kind)}${area('תוכן','body',p.body,'required maxlength="12000" rows="7"')}${adminEdit?area('ציטוט — אפשר לקצר או להסיר','quotation',p.quotation,'maxlength="4000"')+'<p class="muted">עריכת גבאי אינה מוצגת בהיסטוריה הציבורית.</p>':''}${end('שמירה')}</form>`);
 wire('#proofEditForm',async f=>{await api('community/edit-reply','PUT',{id:p.id,kind:val(f,'kind'),body:val(f,'body'),expectedUpdatedAt:p.updatedAt,...(adminEdit?{quotation:val(f,'quotation'),redact:adminEdit}: {})});await openProof(r.id)});
}
let latestObserver=null,latestResume=null,latestGeneration=0;
function leaveLatest(){if(atLatest){atLatest=false;latestGeneration++;latestObserver?.disconnect();}}
function latestBack(){const dest=latestReturn==='#latest'?'#home':latestReturn;history.pushState(null,'',dest);fromHash();}
async function latestStudy(before=null,unread=false,filters={topicId:'',author:''},resume=null,push=true){
 if(!atLatest){
  if(push&&location.hash!=='#latest'){latestReturn=location.hash||'#home';history.pushState(null,'','#latest');}
  navigationSerial++;seq++;if(atAdmin)adminSerial++;close();atAdmin=false;atHome=false;atLatest=true;branch=null;chapter=null;
  document.body.classList.remove('navopen');document.body.classList.add('homeview');
  $('#topics').innerHTML='';$('#sidebar').innerHTML='';$('#rail').innerHTML='';
 }
 $('#main').innerHTML='<section class="paper section"><h1>מה נתחדש בבית המדרש</h1><p class="muted">טוען את ההודעות האחרונות…</p></section>';
 scrollTo(0,0);
 const generation=++latestGeneration;
 latestObserver?.disconnect();
 const fetchPage=async cursor=>{
  const params=new URLSearchParams();
  if(Number.isSafeInteger(cursor)&&cursor>0)params.set('before',String(cursor));
  if(unread===true)params.set('unread','1');
  if(filters.topicId)params.set('topicId',filters.topicId);
  if(filters.author)params.set('author',filters.author);
  return api('community/latest'+(params.size?'?'+params.toString():''));
 };
 try{
  const r=await fetchPage(before),events=[...r.events];
  let tail=r,restored=false;
  if(resume?.anchor){
   for(let page=1;tail.more&&page<12&&!events.some(e=>e.id===resume.anchor);page++){
    tail=await fetchPage(events.at(-1)?.id);events.push(...tail.events);if(!tail.events.length)break;
   }
   restored=events.some(e=>e.id===resume.anchor);
  }
  if(generation!==latestGeneration||!atLatest)return;
  const canMark=!filters.topicId&&!filters.author;
  $('#main').innerHTML=`<section class="paper section latest-page"><div class="sectiontitle"><h1>מה נתחדש בבית המדרש</h1><button id="latestBack" class="btn outline">חזרה לבית המדרש</button></div><div class="study-buttons">${studyButton('latestNewest','כל החידושים האחרונים')}${me?studyButton('latestMode',unread?'כל השינויים':'מאז העיון האחרון'):''}${me&&r.cursor>0&&canMark?studyButton('markLatest','סימון עד כאן כנקראו'):''}</div><form id="latestFilters" class="study-buttons">${sel('סוגיה','topicId',{'':'כל הסוגיות',...Object.fromEntries(data.topics.map(t=>[t.id,t.title]))},filters.topicId)}${field('שם הכותב','author','search',filters.author,'maxlength="80"')}${end('סינון')}</form><p class="muted">פרסומים ועריכות בכל הסוגיות${unread?' שטרם סימנתם כנקראו':''}. גללו להמשך העיון.</p><div id="latestRows">${events.map(latestEventMarkup).join('')||('<p>'+(unread?'אין חידושים שטרם נקראו.':filters.topicId||filters.author?'לא נמצאו חידושים לפי הסינון שנבחר.':'אין עדיין פרסומים פומביים להצגה.')+'</p>')}</div><div id="latestMore">${tail.more?studyButton('latestPrevious','שינויים קודמים'):''}</div></section>`;
  $('#latestBack').onclick=latestBack;
  const rows=$('#latestRows'),more=$('#latestMore');wireStudyEvents(events,rows);
  const remember=(anchor,offset=0)=>{latestResume={unread,filters:{...filters},anchor,offset};$('#latestShortcut').textContent='חזרה לחידושים'};
  scrollTo(0,0);
  rows.addEventListener('click',ev=>{const entry=ev.target.closest('[data-latest-id]');if(entry&&ev.target.closest('button,a'))remember(Number(entry.dataset.latestId),entry.getBoundingClientRect().top)},true);
  rows.addEventListener('click',ev=>{
   if(ev.defaultPrevented||ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.altKey||ev.target.closest('a,button,input,select,textarea,label,[role=button],.torah-reference')||window.getSelection()?.toString())return;
   ev.target.closest('.latest-clickable')?.querySelector('.latest-title')?.click();
  });
  if(restored){const entry=rows.querySelector('[data-latest-id="'+resume.anchor+'"]');if(entry)requestAnimationFrame(()=>{if(rows.isConnected)scrollBy(0,entry.getBoundingClientRect().top-(resume.offset||0))});}
  $('#latestNewest').onclick=()=>{latestResume=null;$('#latestShortcut').textContent='מה נתחדש';latestStudy()};
  wire('#latestFilters',async f=>latestStudy(null,unread,{topicId:val(f,'topicId'),author:val(f,'author').trim()}));
  let loading=false,hasMore=tail.more;
  const append=async()=>{
   if(loading||!hasMore||!rows.isConnected||!atLatest)return;
   loading=true;const button=$('#latestPrevious');if(button)button.disabled=true;
   try{
    const next=await fetchPage(events.at(-1)?.id);
    if(!rows.isConnected||!atLatest)return;
    rows.insertAdjacentHTML('beforeend',next.events.map(latestEventMarkup).join(''));events.push(...next.events);wireStudyEvents(events,rows);
    hasMore=next.more&&next.events.length>0;
    if(!hasMore){more.textContent='סוף הרשימה';latestObserver?.disconnect();}
   }catch(e){toast(e.message);latestObserver?.disconnect()}
   finally{loading=false;if(button?.isConnected)button.disabled=false}
  };
  if($('#latestPrevious')){
   $('#latestPrevious').onclick=append;
   if('IntersectionObserver' in window){latestObserver=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))append()},{root:null,rootMargin:'0px 0px 200px 0px'});latestObserver.observe(more);}
  }
  if($('#latestMode'))$('#latestMode').onclick=()=>latestStudy(null,!unread,filters);
  if($('#markLatest'))$('#markLatest').onclick=async()=>{try{await api('community/seen','PUT',{through:r.cursor});toast('סומן כנקרא.');latestStudy(null,true,filters)}catch(e){toast(e.message)}};
 }catch(e){if(atLatest&&generation===latestGeneration){$('#main').innerHTML='<section class="paper section"><h1>מה נתחדש בבית המדרש</h1><button id="latestBack" class="btn outline">חזרה לבית המדרש</button><p class="muted">לא ניתן לטעון את ההודעות האחרונות.</p><button id="latestRetry" class="btn">ניסיון חוזר</button></section>';$('#latestBack').onclick=latestBack;$('#latestRetry').onclick=()=>latestStudy(before,unread,filters,resume);toast(e.message)}}
}
async function saveBookmark(type,id){
 if(!me){auth('login');return}
 try{await api('community/save','PUT',{kind:'bookmark',key:id,payload:{type,id}});toast('נשמר בסימניות — בסוגיות שלי.')}catch(e){toast(e.message)}
}
async function personalStudy(offset=0){
 if(typeof offset!=='number')offset=0;
 if(!me){auth('login');return}
 try{
  const [p,w]=await Promise.all([api('community/personal?offset='+offset),api('study/watches')]);personalItems=p.items;
  const unsaved=[...activeDrafts].filter(d=>d.uid===me.id&&d.dirty());
  const tracked=data.topics.filter(t=>w.watches.some(x=>x.topicId===t.id&&x.level>0)||studyNodes.find(n=>n.id===t.id)?.creatorId===me.id);
  const saved=p.items.filter(x=>x.kind==='bookmark'),resumes=p.items.filter(x=>x.kind==='resume'),drafts=p.items.filter(x=>x.kind==='draft');
  const title=x=>x.kind==='draft'?x.payload.title||'טיוטה':x.payload.type==='resource'?studyResources.find(r=>r.id===x.payload.id)?.payload.title||data.topics.find(t=>t.id===x.payload.topicId)?.title+' — ראיה שמורה':studyNodes.find(n=>n.id===(x.payload.nodeId||x.payload.id))?.payload.title||(data.topics.find(t=>t.id===x.payload.topicId)?.title||'סוגיה')+' — מקום שמור';
  const rows=items=>items.map((x,i)=>`<div class="study-event"><div><b>${esc(title(x))}</b><small>${esc(fmt(x.updatedAt))}</small></div><div class="study-buttons"><button class="mini-btn" data-personal-open="${esc(x.kind+':'+x.key)}">${x.kind==='draft'?'פתיחת הטיוטה':'המשך עיון'}</button><button class="mini-btn" data-personal-remove="${esc(x.kind+':'+x.key)}">הסרה</button></div></div>`).join('')||'<p class="muted">אין פריטים שמורים.</p>';
  modal('הסוגיות שלי',`${unsaved.length?`<section class="pending"><h3>כתיבה שטרם נשמרה</h3>${unsaved.map((d,i)=>`<div class="study-buttons"><b>${esc(d.title)}</b><button class="mini-btn" data-recover-writing="${i}">הצגת הטקסט</button></div>`).join('')}<p>הטקסטים הללו נמצאים בזיכרון הדף בלבד. שמרו אותם לפני סגירת הלשונית.</p></section>`:''}<section><h3>הסוגיות שאני עוקב אחריהן או ייסדתי</h3>${tracked.map(t=>`<button class="btn outline" data-personal-topic="${esc(t.id)}">${esc(t.title)}</button>`).join(' ')||'<p class="muted">טרם התחלתם לעקוב אחר סוגיות.</p>'}</section><section><h3>המשך מהמקום שבו הפסקתי</h3>${rows(resumes)}</section><section><h3>סימניות</h3>${rows(saved)}</section><section><h3>טיוטות פרטיות</h3>${rows(drafts)}<p class="muted">הטיוטות זמינות בחשבון זה בלבד. אפשר לטעון אותן מהטופס שבו נכתבו.</p></section><div class="study-buttons">${offset?studyButton('personalPrev','פריטים קודמים'):''}${p.more?studyButton('personalNext','פריטים נוספים'):''}</div>`);if($('#personalPrev'))$('#personalPrev').onclick=()=>personalStudy(Math.max(0,offset-200));if($('#personalNext'))$('#personalNext').onclick=()=>personalStudy(offset+200);
  $$('[data-recover-writing]').forEach(b=>b.onclick=()=>{const d=unsaved[Number(b.dataset.recoverWriting)];if(!d||d.uid!==me?.id)return;modal('כתיבה שטרם נשמרה',`<p>אפשר להעתיק את הטקסט לפני סגירת הדף.</p>${area(d.title,'unsavedText',Object.entries(d.fields()).map(([k,v])=>k+': '+(Array.isArray(v)?v.join('\n'):v)).join('\n\n'),'readonly rows="12"')}<button class="btn outline" id="retryWriting">ניסיון שמירה חוזר</button>`);$('#retryWriting').onclick=()=>d.save(true)});
  $$('[data-personal-topic]').forEach(b=>b.onclick=()=>{close();select(b.dataset.personalTopic)});
  $$('[data-personal-open]').forEach(b=>b.onclick=async()=>{const x=p.items.find(y=>y.kind+':'+y.key===b.dataset.personalOpen);if(!x)return;if(x.kind==='draft'){modal('טיוטה פרטית',`<h3>${esc(title(x))}</h3>${Object.entries(x.payload.fields).map(([k,v])=>`<div><small>${esc(k)}</small><p class="study-text">${esc(Array.isArray(v)?v.join('\n'):v)}</p></div>`).join('')}<p>אפשר לחזור לטופס המקורי וללחוץ ״טעינת טיוטה״.</p><button class="btn outline" id="backPersonalDraft">חזרה לסוגיות שלי</button>`);$('#backPersonalDraft').onclick=personalStudy;return}
   const tid=x.payload.topicId;if(!data.topics.some(t=>t.id===tid)){toast('הסוגיה אינה גלויה כעת.');return}
   close();if(x.payload.type==='resource'){if(await select(tid))openProof(x.payload.id)}else select(tid,x.payload.nodeId||x.payload.id);
  });
  $$('[data-personal-remove]').forEach(b=>b.onclick=async()=>{const x=p.items.find(y=>y.kind+':'+y.key===b.dataset.personalRemove);if(!x||!confirm('להסיר את הפריט השמור?'))return;try{await api('community/save','PUT',{kind:x.kind,key:x.key,remove:true});personalStudy()}catch(e){toast(e.message)}});
 }catch(e){toast(e.message)}
}
function flushWritingDrafts(){
 for(const d of activeDrafts){if(!d.form.isConnected&&!d.dirty()){activeDrafts.delete(d);continue}if(d.dirty())d.save()}
}
function installDraft(form){
 if(!me||!online||me.status!=='approved'||!me.emailVerified||form.dataset.noDraft)return;
 const kinds={posForm:'position',commentForm:'comment',studySummaryForm:'summary',proofReplyForm:'proof',studyResourceForm:'evidence'};
 const kind=kinds[form.id];if(!kind)return;
 const uid=me.id,key=[kind,topic.id,branch?.id||chapter?.id||'topic',form.dataset.draftKey||''].join('|');
 if(key.length>220)return;
 const title=(topic.title+' — '+(branch?.shortTitle||chapter?.title||kind)).slice(0,200);
 const fields=()=>{const f=new FormData(form),out={};for(const name of new Set(f.keys())){const v=f.getAll(name).map(String);out[name]=v.length>1?v:v[0]}if(form.id==='commentForm'){out.replyTarget=form.dataset.replyTarget||'';out.replyComment=form.dataset.replyComment||'';out.replyQuote=form.dataset.replyQuote||''}return out};
 const snapshot=()=>JSON.stringify(fields());
 let saved=snapshot(),revision=null,ready=false,paused=false,blocked=false,published=false,timeout=null,inFlight=Promise.resolve(),queued=false;
 const controls=document.createElement('div');controls.className='study-buttons draft-tools';
 controls.innerHTML='<button type="button" class="mini-btn" data-save-draft>שמירת טיוטה פרטית</button><button type="button" class="mini-btn" data-load-draft>טעינת טיוטה</button><small class="draft-state" role="status" aria-live="polite">בודק טיוטה קודמת…</small>';
 form.insertBefore(controls,form.querySelector('[type=submit]'));
 const state=controls.querySelector('.draft-state'),say=x=>{state.textContent=x};
 const read=async()=>{const r=await api('community/draft?key='+encodeURIComponent(key));return r.draft};
 const start=read().then(d=>{if(me?.id!==uid)return;revision=d?.updatedAt||null;ready=true;blocked=!!d;say(d?'קיימת טיוטה שמורה. טענו אותה או בחרו לשמור במקומה.':'השמירה האוטומטית פעילה.');if(!blocked&&snapshot()!==saved)schedule()}).catch(()=>say('לא ניתן לבדוק טיוטה. נסו שמירה ידנית.'));
 const dirty=()=>!published&&snapshot()!==saved;
 const persist=async(force=false)=>{
  await start;if(published||paused||me?.id!==uid||!dirty()&&!force)return;
  if(!ready){try{const existing=await read();revision=existing?.updatedAt||null;ready=true;blocked=!!existing}catch{say('השמירה נכשלה. הטקסט עדיין בטופס.');return}}
  if(blocked&&!force){say('קיימת טיוטה קודמת. טענו או החליפו אותה תחילה.');return}
  if(blocked&&force&&!confirm('להחליף את הטיוטה השמורה בדברים שבטופס כעת?'))return;
  const current=snapshot();
  try{say('שומר טיוטה…');const r=await api('community/save','PUT',{kind:'draft',key,payload:{form:kind,title,fields:JSON.parse(current)},expectedUpdatedAt:revision});revision=r.updatedAt;saved=current;blocked=false;say('הטיוטה נשמרה בחשבונך.');if(force)toast('הטיוטה נשמרה בחשבונכם בלבד.')}
  catch(e){say('הטיוטה לא נשמרה: '+e.message);if(force)toast(e.message);blocked=/הטיוטה השתנתה/.test(e.message);if(blocked){try{const existing=await read();revision=existing?.updatedAt||null}catch{}}}
 };
 const save=(force=false)=>{clearTimeout(timeout);if(queued&&!force)return inFlight;queued=true;inFlight=inFlight.then(async()=>{queued=false;await persist(force)});return inFlight};
 function schedule(){if(paused||published)return;clearTimeout(timeout);say(blocked?'יש לטעון או להחליף את הטיוטה הקודמת.':'שינויים שטרם נשמרו…');timeout=setTimeout(()=>save(),1200)}
 form.addEventListener('input',schedule);form.addEventListener('change',schedule);
 controls.querySelector('[data-save-draft]').onclick=()=>save(true);
 controls.querySelector('[data-load-draft]').onclick=async()=>{
  try{await inFlight;const found=await read();if(!found){toast('אין טיוטה שמורה לטופס זה.');return}if(!confirm('לטעון את הטיוטה השמורה במקום הדברים שבטופס כעת?'))return;
   clearTimeout(timeout);revision=found.updatedAt;ready=true;blocked=false;const v=found.payload.fields;
   for(const el of form.elements){if(!el.name||['button','submit','hidden'].includes(el.type))continue;const x=v[el.name];if(el.type==='checkbox'||el.type==='radio')el.checked=(Array.isArray(x)?x:[x]).includes(el.value);else if(typeof x==='string')el.value=x}
   if(form.id==='commentForm'){draft=form.elements.text.value;target=v.replyTarget||null;replyComment=v.replyComment||null;replyQuote=v.replyQuote||'';Object.assign(form.dataset,{replyTarget:target||'',replyComment:replyComment||'',replyQuote:replyQuote||''});$('#replyLabel').hidden=!(target||replyComment);$('#replyQuotation').hidden=!replyQuote;$('#replyQuotation').textContent=replyQuote}saved=snapshot();say('הטיוטה נטענה. היא עדיין אינה מפורסמת.');toast('הטיוטה נטענה. היא עדיין אינה מפורסמת.');
  }catch(e){toast(e.message)}
 };
 const control={form,uid,title,fields,dirty,save,pause(){paused=true;clearTimeout(timeout)},resume(){paused=false;if(dirty())schedule()},published(){published=true;clearTimeout(timeout);activeDrafts.delete(control);inFlight.then(async()=>{if(revision&&!blocked&&me?.id===uid){try{await api('community/save','PUT',{kind:'draft',key,remove:true,expectedUpdatedAt:revision})}catch{}}})}};
 activeDrafts.add(control);return control;
}
const proofKinds={"support":"חיזוק הראיה","objection":"דחייה / קושיה","answer":"יישוב / תשובה","question":"בקשת בירור","clarification":"הבהרה"},verdicts={"agree":"מסכים","disagree":"חולק","uncertain":"טעון בירור"};
function showHome(hash=true){
 navigationSerial++;leaveLatest();flushWritingDrafts();
 if(atAdmin)adminSerial++;atAdmin=false;atHome=true;topic=data.topics[0];branch=null;chapter=null;seq++;live={positions:[],comments:[],editorial:null};opened.clear();
 if(hash)history.pushState(null,'','#home');render();if(hash)scrollTo(0,0);
}
function renderHome(){
 const matching=data.topics.filter(t=>!homeQuery||norm(t.title+' '+t.intro).includes(norm(homeQuery))),maxPage=Math.max(0,Math.ceil(matching.length/24)-1);homePage=Math.min(homePage,maxPage);const visible=matching.slice(homePage*24,homePage*24+24);
 $('#topics').innerHTML='';$('#sidebar').innerHTML='';$('#rail').innerHTML='';
 $('#main').innerHTML=`<section class="paper home-intro"><div class="kicker">בית מדרש של לומדים</div><h1>בית המדרש הערוך</h1>${reportLink('site','site','הערה או הצעה על האתר')}<p>מקום לבירור סוגיות בהלכה כסדרן — לשון המקורות, ראיות, דחיות ותמציות השיטות.</p><div class="study-buttons"><button class="btn" id="newTopic">＋ פתיחת סוגיה חדשה</button><button class="btn outline" id="latestAll">מה נתחדש</button><button class="btn outline" id="siteIntro">איך משתמשים?</button>${me?'<button class="btn outline" id="homePersonal">הסוגיות שלי</button><button class="btn outline" id="studyInbox">התראות</button>':'<button class="btn outline" id="homeJoin">הרשמה להשתתפות</button>'}</div></section><section class="home-directory"><div class="sectiontitle"><h2>בחרו סוגיה לעיון</h2><span class="muted">${data.topics.length} סוגיות</span></div><label class="field">סינון סוגיות<input id="homeFilter" type="search" value="${esc(homeQuery)}" placeholder="שם הסוגיה או נושא הבירור"></label><div class="home-grid">${visible.map(t=>{const n=studyNodes.find(x=>x.id===t.id);return `<button class="paper home-topic" data-home-topic="${esc(t.id)}"><span class="kicker">${esc(n?.creator?'מייסד: '+n.creator:'סוגיה פתוחה')} · ${topicMode(t)==='open'?'סוגיא עיונית':'סוגיא שבמחלוקת'}</span><h3>${esc(t.title)}</h3><p>${esc((t.intro||'').slice(0,200))}${(t.intro||'').length>200?'…':''}</p><span class="muted">${t.chaptersCount??t.chapters.length} פרקים · ${t.branchesCount??flat(t).length} ענפים</span><b class="home-link">לפתיחת הסוגיה ←</b></button>`}).join('')||'<p class="muted">אין סוגיות מתאימות.</p>'}</div><div class="study-buttons">${homePage?studyButton('homePrevious','סוגיות קודמות'):''}${homePage<maxPage?studyButton('homeNext','סוגיות נוספות'):''}</div></section>`;
 $('#homeFilter').oninput=e=>{const q=e.target.value;homeQuery=q;homePage=0;renderHome();const input=$('#homeFilter');input.focus();input.setSelectionRange(q.length,q.length)};if($('#homePrevious'))$('#homePrevious').onclick=()=>{homePage--;renderHome()};if($('#homeNext'))$('#homeNext').onclick=()=>{homePage++;renderHome()};
 $('#newTopic').onclick=()=>quickStructure('topic');$('#latestAll').onclick=()=>latestResume?latestStudy(null,latestResume.unread,latestResume.filters,latestResume):latestStudy();$('#siteIntro').onclick=guide;
 $$('[data-home-topic]').forEach(b=>b.onclick=()=>select(b.dataset.homeTopic));
 if($('#homeJoin'))$('#homeJoin').onclick=()=>auth('register');
 if($('#homePersonal'))$('#homePersonal').onclick=personalStudy;
 if($('#studyInbox')){$('#studyInbox').onclick=studyInbox;updateStudyBadge()}
}
async function clearNodeContent(nid,summaryOnly=false){
 if(!gate()||me?.role!=='admin')return;
 if(!confirm(summaryOnly?'למחוק את התקציר מכל תצוגות הענף, ללא סימן ציבורי?':'להסיר את גוף הפריט ולהשאיר את שמו ואת דברי המשתתפים?'))return;
 try{
  const n=studyNodes.find(x=>x.id===nid);if(!n)throw Error('הפריט אינו זמין.');
  const r=n.kind==='branch'?await api('branch?id='+encodeURIComponent(nid)+'&public=1'):null;
  if(summaryOnly)await api('study/editorial-delete','POST',{id:nid,expectedUpdatedAt:r?.editorial?.updatedAt||null,expectedNodeAt:n.updatedAt});
  else await api('study/node-clear','POST',{id:nid,expectedUpdatedAt:n.updatedAt,expectedEditorialAt:r?.editorial?.updatedAt||null});
  const tid=topic.id,bid=branch?.id||chapter?.id||null;close();await loadStudyTree();await select(tid,bid);toast('התוכן הוסר.');
 }catch(e){toast(e.message)}
}
function clearNodeButton(nid){return me?.role==='admin'?`<button class="mini-btn" data-clear-node="${esc(nid)}">מחיקת גוף הפריט</button>${studyNodes.find(x=>x.id===nid)?.kind==='branch'? `<button class="mini-btn" data-clear-summary="${esc(nid)}">מחיקת תקציר</button>`:''}`:''}
function chapterCard(c,i){
 return `<article class="study-chapter-row"><div class="chapter-order">${i+1}</div><button class="chapter-open" data-open-node="${esc(c.id)}"><strong>${esc(c.title)}</strong><small>${c.branches.length} ענפים · <span data-chapter-progress="${esc(c.id)}"></span>${c.intro?' · '+esc(c.intro.slice(0,150)):''}</small></button>${clearNodeButton(c.id)}${reportLink('node',c.id)}${canEditNode(c.id)?`<button class="mini-btn inline-edit" data-node-edit="${esc(c.id)}">עריכה</button>`:''}<span class="muted" aria-hidden="true">←</span></article>`;
}
function canEditNode(nid){
 const n=studyNodes.find(n=>n.id===nid),t=studyNodes.find(x=>x.id===n?.topicId);
 return !!(me?.status==='approved'&&me.emailVerified&&(me.role==='admin'||(n&&(n.creatorId===me.id||t?.creatorId===me.id))));
}
function canArrange(tid){return !!(me?.status==='approved'&&me.emailVerified&&(me.role==='admin'||(governance?.tid===tid&&governance.canManage)||studyNodes.find(n=>n.id===tid)?.creatorId===me.id))}
async function quickStructure(kind,nid=null,origin=null){
 if(!gate())return;
 try{
  const r=kind==='topic'&&!nid?{nodes:me.role==='admin'?await fetchDirectory(true):directoryNodes}:await fetchTreeScope(topic.id,me.role==='admin');
  const n=nid?r.nodes.find(x=>x.id===nid):null;
  if(nid&&!n){toast('הפריט אינו זמין.');return}
  editStudyNode(r.nodes,n,n?.kind||kind,origin);
 }catch(e){toast(e.message)}
}
function addStudyRow(container,fields){
 const row=document.createElement('div');row.className='study-form-row';
 row.innerHTML=fields.map(([label,key,value,type])=>type==='textarea'?`<label class="field">${esc(label)}<textarea data-row-key="${esc(key)}">${esc(value)}</textarea></label>`:`<label class="field">${esc(label)}<input data-row-key="${esc(key)}" type="${esc(type)}" value="${esc(value)}"></label>`).join('')+'<button class="mini-btn" type="button">הסרת שורה</button>';
 container.append(row);row.querySelector('button').onclick=()=>row.remove();return row;
}
function readStudyRows(container,required){
 return [...container.querySelectorAll('.study-form-row')].map(row=>Object.fromEntries([...row.querySelectorAll('[data-row-key]')].map(el=>[el.dataset.rowKey,el.value.trim()]))).filter(x=>Object.values(x).some(Boolean)).map(x=>{if(!x[required])throw Error('יש למלא את שם המקור או הטענה.');return x});
}
async function arrangeStudy(parentId){
 if(!gate())return;
 try{
  const r=await fetchTreeScope(topic.id),rows=r.nodes.filter(x=>x.parentId===parentId).sort((a,b)=>a.rank-b.rank||a.id.localeCompare(b.id));
  if(rows.length<2){toast('נדרשים לפחות שני פריטים לשינוי הסדר.');return}
  const order=[...rows];let dragging=null;
  modal('סדר הלימוד',`<p>אפשר לגרור פריט למקום אחר, או להשתמש בחצים. השינוי אינו מוחק דבר.</p><div id="studyOrder"></div><button class="btn" id="saveStudyOrder">שמירת הסדר</button>`);
  const redraw=()=>{
   $('#studyOrder').innerHTML=order.map((n,i)=>`<div draggable="true" class="study-order-row" data-order="${esc(n.id)}"><span>${i+1}. ${esc(n.payload.title)}</span><div class="study-buttons"><button class="mini-btn" data-order-up="${i}" ${i===0?'disabled':''} aria-label="העלאה">↑</button><button class="mini-btn" data-order-down="${i}" ${i===order.length-1?'disabled':''} aria-label="הורדה">↓</button></div></div>`).join('');
   $$('[data-order-up],[data-order-down]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.orderUp??b.dataset.orderDown),j=i+(b.hasAttribute('data-order-up')?-1:1);[order[i],order[j]]=[order[j],order[i]];redraw()});
   $$('[data-order]').forEach(el=>{el.ondragstart=e=>{dragging=el.dataset.order;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',dragging)};el.ondragover=e=>e.preventDefault();el.ondrop=e=>{e.preventDefault();const i=order.findIndex(n=>n.id===dragging),j=order.findIndex(n=>n.id===el.dataset.order);if(i>=0&&j>=0&&i!==j){order.splice(j,0,order.splice(i,1)[0]);redraw()}}});
  };redraw();
  $('#saveStudyOrder').onclick=async()=>{try{await api('community/reorder','PUT',{parentId,items:order.map(n=>({id:n.id,updatedAt:n.updatedAt}))});close();const tid=topic.id,bid=branch?.id||chapter?.id;await loadStudyTree();select(tid,bid);toast('סדר הלימוד נשמר.')}catch(e){toast(e.message)}};
 }catch(e){toast(e.message)}
}
async function fetchDirectory(full=false){
 const all=[];let offset=0;
 for(;;){const r=await api('study/directory?offset='+offset+(full?'&all=1':''));all.push(...r.topics);if(!r.more)return all;offset+=100}
}
async function fetchTreeScope(tid,full=false){
 for(let attempt=0;attempt<2;attempt++){
  const result={nodes:[],resources:[],merges:[]};let offset=0,revision=null;
  for(;;){
   const page=await api('study/tree?topicId='+encodeURIComponent(tid)+'&offset='+offset+(full?'&all=1':''));
   if(offset&&page.revision!==revision)break;
   revision=page.revision;result.nodes.push(...page.nodes);result.resources.push(...page.resources);result.merges.push(...(page.merges||[]));
   if(!page.more)return result;
   offset+=60;
  }
 }
 throw Error('מבנה הסוגיה השתנה בעת הטעינה. נסו שוב.');
}
function rebuildCatalog(){
 const entries=[...topicCache.values()],nodes=entries.flatMap(x=>x.nodes),resources=entries.flatMap(x=>x.resources);
 studyNodes=[...directoryNodes.filter(n=>!nodes.some(x=>x.id===n.id)),...nodes];studyResources=resources;
 mergedAliases=new Map(entries.flatMap(x=>x.merges||[]).map(m=>[m.sourceId,m.targetId]));
 data.topics=directoryNodes.map(d=>{
  const loaded=topicCache.get(d.id),base={...d.payload,id:d.id,chapters:[],chaptersCount:d.chaptersCount,branchesCount:d.branchesCount,hasDemo:d.hasDemo,legacyDemo:false};
  if(!loaded)return base;
  const t=loaded.nodes.find(n=>n.id===d.id);if(!t)return base;
  const byParent=(id,kind)=>loaded.nodes.filter(n=>n.kind===kind&&n.parentId===id).sort((a,b)=>a.rank-b.rank||a.id.localeCompare(b.id));
  return {...base,...t.payload,legacyDemo:d.hasDemo&&!t.payload.hideDemo,evidence:loaded.resources.filter(v=>v.kind==='evidence').map(v=>v.payload),comparison:loaded.resources.find(v=>v.kind==='comparison')?.payload||null,
   chapters:byParent(t.id,'chapter').map(c=>({...c.payload,id:c.id,branches:byParent(c.id,'branch').map(b=>({...b.payload,id:b.id,posts:b.demo?.posts||[],comments:b.demo?.comments||[]}))}))};
 });
}
async function ensureTopic(tid){
 if(topicCache.has(tid)){const entry=topicCache.get(tid);topicCache.delete(tid);topicCache.set(tid,entry);return data.topics.find(t=>t.id===tid)}
 if(!directoryNodes.some(n=>n.id===tid))throw Error('הסוגיה אינה גלויה כעת.');
 if(topicRequests.has(tid))return topicRequests.get(tid);
 const generation=catalogGeneration;
 const request=(async()=>{
  const result=await fetchTreeScope(tid);
  if(generation!==catalogGeneration)throw Error('מבנה הסוגיות עודכן. נסו שוב.');
  topicCache.set(tid,result);
  // Keep at most five recently opened full topics, and never evict the current one.
  while(topicCache.size>5){const key=[...topicCache.keys()].find(x=>x!==tid&&x!==topic?.id);if(!key)break;topicCache.delete(key)}
  rebuildCatalog();return data.topics.find(t=>t.id===tid);
 })();
 topicRequests.set(tid,request);
 try{return await request}finally{if(topicRequests.get(tid)===request)topicRequests.delete(tid)}
}
async function loadStudyTree(){
 if(preview||!online){notice('אין חיבור לשרת. תוכן בית המדרש זמין באתר המחובר לשרת.');return}
 const tid=!booting&&!atHome&&!atAdmin&&!atLatest?topic?.id:null,gen=++catalogGeneration;
 try{
  const directory=await fetchDirectory();if(gen!==catalogGeneration)return;
  directoryNodes=directory;topicCache.clear();topicRequests.clear();rebuildCatalog();
  if(tid&&directory.some(n=>n.id===tid))await ensureTopic(tid);
 }catch(e){notice('טעינת מבנה הסוגיות נכשלה: '+e.message);toast('טעינת מבנה הסוגיות נכשלה: '+e.message)}
}
function studyNodeTitle(nid){
 nid=mergedAliases.get(nid)||nid;
 if(nid===topic.id)return topic.title;
 for(const c of topic.chapters){
  if(c.id===nid)return c.title;
  const b=c.branches.find(x=>x.id===nid);if(b)return b.shortTitle||b.title;
 }
 return 'פריט שאינו מוצג עוד';
}
function studyButton(id,label){return `<button class="btn outline" id="${id}">${esc(label)}</button>`}
async function questionIndex(){
 try{
  const r=await api('study/questions?topicId='+encodeURIComponent(topic.id)),tid=topic.id;
  modal('מפתח הקושיות והשאלות',`<p class="muted">שאלות שהוגדרו בענפים, נקודות שסומנו לסיכום בידי העורך וקושיות על ראיות. קיומה של תשובה אינו מוכיח שהקושיא נתיישבה.</p>${r.limited?'<p>מוצג חלק מן הפריטים.</p>':''}<h3>שאלות ונקודות לבירור</h3>${r.nodes.filter(n=>n.questions.length).map(n=>`<article class="listbox"><button class="linkbtn" data-question-node="${esc(n.id)}">${esc(n.title)}</button>${n.questions.map(q=>`<p>${citeText(q)}</p>`).join('')}${reportLink('node',n.id,'שאלות לבירור')}</article>`).join('')||'<p>לא הוגדרו שאלות.</p>'}<h3>קושיות על ראיות</h3>${r.proofs.map(p=>`<article class="listbox"><button class="linkbtn" data-question-proof="${esc(p.id)}">${esc(p.title)}</button><small> · ${esc(p.name)} · ${p.replies?'נכתבו מענים: '+p.replies:'טרם נכתב מענה ישיר'}</small><p class="study-text">${citeText(p.body)}</p>${reportLink('proof',p.id)}</article>`).join('')||'<p>אין קושיות רשומות.</p>'}<h3>נקודות שסומנו לסיכום בידי העורך</h3>${r.nodes.filter(n=>n.agreements.length).map(n=>`<article class="listbox"><button class="linkbtn" data-question-node="${esc(n.id)}">${esc(n.title)}</button>${n.agreements.map(q=>`<p>${citeText(q)}</p>`).join('')}</article>`).join('')||'<p>טרם סומנו נקודות.</p>'}`);
  $$('[data-question-node]').forEach(b=>b.onclick=()=>{close();select(tid,b.dataset.questionNode)});
  $$('[data-question-proof]').forEach(b=>b.onclick=()=>{const p=r.proofs.find(x=>x.id===b.dataset.questionProof);if(p)openProof(p.resource_id,0,p.id)});
 }catch(e){toast(e.message)}
}
function bookIndex(){
 const books=new Map();
 for(const e of topic.evidence||[]){const key=e.book||e.scholar;if(!key)continue;if(!books.has(key))books.set(key,[]);books.get(key).push(e)}
 modal('מפתח ספרים ומחברים',`<p class="muted">הספרים והמחברים שצוינו בכרטיסי הראיות בסוגיה זו.</p>${[...books].sort((a,b)=>a[0].localeCompare(b[0],'he')).map(([k,es])=>`<details class="listbox"><summary>${esc(k)} · ${es.length} ראיות</summary>${es.map(e=>evidenceCard(e,true)).join('')}</details>`).join('')||'<p>עדיין לא צוינו שמות ספרים או מחברים בכרטיסי הראיות.</p>'}`);
 wireEvidence($('#modalBody'));$$('#modalBody [data-jump]').forEach(b=>b.onclick=()=>{close();select(topic.id,b.dataset.jump)});
}
let governance=null;
async function governancePanel(panel,tid,bid){
 try{
  const r=await api('study/governance?topicId='+encodeURIComponent(tid));
  if(!panel.isConnected||topic.id!==tid)return;
  governance={...r,tid};
  if(bid&&r.locks.includes(bid)){const p=document.createElement('p');p.className='notice';p.textContent='הענף נעול לכתיבה. אפשר לעיין בדברים ולפנות לגבאי.';panel.prepend(p);
   if(me?.role!=='admin')for(const el of $$('#main #write,#main #addBranchEvidence,#main #studyAddEvidence,#main #commentForm textarea,#main #commentForm [type=submit],#main [data-study-edit],#main [data-edit],#main [data-edit-proof]')){el.disabled=true;el.title='הענף נעול לכתיבה'}
  }
  if(r.canManage&&!readerView){
   if(bid){const b=document.createElement('button');b.className='mini-btn';b.id='branchLock';b.textContent=r.locks.includes(bid)?'פתיחת הענף לכתיבה':'נעילת הענף';b.onclick=async()=>{const locked=!r.locks.includes(bid);if(!confirm(locked?'לנעול את הענף לכתיבה?':'לפתוח מחדש את הענף?'))return;try{await api('study/branch-lock','PUT',{branchId:bid,locked});await refresh();toast(locked?'הענף ננעל.':'הענף נפתח.')}catch(e){toast(e.message)}};panel.prepend(b)}
   if(!$('#reorderStudy')&&!bid&&canArrange(tid)){const b=document.createElement('button');b.className='mini-btn';b.textContent='סידור פרקים וענפים';b.onclick=()=>arrangeStudy(chapter?.id||tid);panel.prepend(b)}
  }
  if(me?.role==='admin'){const b=document.createElement('button');b.className='mini-btn';b.id='manageTopicResponsibility';b.textContent='אחראים לסוגיה';b.onclick=()=>manageTopicResponsibility(tid);panel.prepend(b)}
 }catch(e){if(panel.isConnected&&me?.role==='admin')toast(e.message)}
}
async function manageTopicResponsibility(tid){
 try{
  const r=await api('study/governance?topicId='+encodeURIComponent(tid));
  modal('אחראים לסוגיה',`<p>אחראי הסוגיה רשאי לסדר את פרקיה וענפיה ולנעול ענף לכתיבה, ללא גישה לשער הגבאים או לנתונים פרטיים.</p>${r.managers.map(u=>`<div class="study-buttons">${esc(u.name)} <button class="mini-btn" data-remove-manager="${esc(u.id)}">הסרת אחריות</button></div>`).join('')}<form id="topicManagerForm" class="formgrid">${field('חיפוש כינוי המשתתף','managerQuery','search','','maxlength="80" required')}${end('חיפוש')}</form><div id="managerResults"></div>`);
  $$('[data-remove-manager]').forEach(b=>b.onclick=async()=>{try{await api('study/topic-manager','PUT',{topicId:tid,userId:b.dataset.removeManager,enabled:false});manageTopicResponsibility(tid)}catch(e){toast(e.message)}});
  wire('#topicManagerForm',async f=>{const users=await api('private/contacts?q='+encodeURIComponent(val(f,'managerQuery')));$('#managerResults').innerHTML=users.contacts.map(u=>`<button class="mini-btn" data-assign-manager="${esc(u.id)}">${esc(u.name)} — מינוי</button>`).join('')||'<p>לא נמצאו משתתפים.</p>';$$('[data-assign-manager]').forEach(b=>b.onclick=async()=>{try{await api('study/topic-manager','PUT',{topicId:tid,userId:b.dataset.assignManager,enabled:true});manageTopicResponsibility(tid)}catch(e){toast(e.message)}})});
 }catch(e){toast(e.message)}
}
let watchOperation=Promise.resolve();
async function itemWatch(kind,id,label){
 if(!gate())return;
 try{
  await watchOperation;
  const r=await api('study/item-watches'),existing=r.items.some(x=>x.kind===kind&&x.id===id);
  modal('מעקב פרטני',`<h3>${esc(label)}</h3><p>עדכונים בפריט זה יופיעו בהתראות האישיות באתר, בנוסף למעקב אחר סוגיות. אין שינוי בהעדפות המייל של הסוגיות.</p><button class="btn" id="itemWatchToggle">${existing?'הפסקת מעקב':'התחלת מעקב'}</button>`);
  $('#itemWatchToggle').onclick=()=>{
   close();
   watchOperation=watchOperation.then(async()=>{
    try{
     await api('study/item-watch','PUT',{kind,id,enabled:!existing});
     toast(existing?'המעקב הוסר.':'המעקב נשמר.');
     updateStudyBadge();
    }catch(e){toast(e.message)}
   });
  };
 }catch(e){toast(e.message)}
}
async function itemWatchList(){
 try{const r=await api('study/item-watches');modal('מעקבים פרטניים',r.items.map(x=>`<div class="study-event"><div><b>${esc(x.title)}</b><small>${esc({branch:'ענף',resource:'ראיה',author:'כותב'}[x.kind])}</small></div><button class="mini-btn" data-remove-watch="${esc(x.kind+':'+x.id)}">הפסקת מעקב</button></div>`).join('')||'<p>אין מעקבים פרטניים.</p>');$$('[data-remove-watch]').forEach(b=>b.onclick=async()=>{const x=r.items.find(x=>x.kind+':'+x.id===b.dataset.removeWatch);try{await api('study/item-watch','PUT',{kind:x.kind,id:x.id,enabled:false});itemWatchList()}catch(e){toast(e.message)}})}catch(e){toast(e.message)}
}
function studyTools(){
 const hero=$('#main .heroactions');if(!hero)return;
 const panel=document.createElement('div');panel.className='study-tools';
 const current=branch||chapter||topic;
 panel.innerHTML=`<div class="study-buttons">${studyButton('studyCompare','שיטות המשתתפים')}${studyButton('studySummaryLink','תמציות השיטות')}${studyButton('studyWatch','מעקב')}${me?studyButton('studyInbox','התראות'):''}</div><details class="study-fold"><summary>כלי עיון נוספים</summary><div class="study-buttons">${studyButton('studyEvidence','מפתח ראיות ופוסקים')}${studyButton('studyVerdicts','מצב הבירור')}${studyButton('questionIndex','מפתח קושיות ושאלות')}${studyButton('bookIndex','מפתח ספרים ומחברים')}${studyButton('studyChanges','יומן שינויים')}${studyButton('studyPrint','הדפסת קונטרס')}${studyButton('studyBookmark','סימניה')}${reportLink('node',current.id)}${studyButton('studyAddChapter','＋ פרק')}${studyButton('studyAddBranch','＋ ענף')}${studyButton('studyAddEvidence','＋ ראיה')}${canEditNode(current.id)?studyButton('studyInlineEdit','עריכת הפריט'):''}${me?.role==='admin'?studyButton('studyManage','ניהול מלא'):''}</div></details>`;
 hero.after(panel);
 if(online&&!preview)governancePanel(panel,topic.id,branch?.id||null);
 if(branch&&me&&!readerView){const b=document.createElement('button');b.className='mini-btn';b.id='watchBranch';b.textContent='מעקב אחר הענף';b.onclick=()=>itemWatch('branch',branch.id,branch.shortTitle);panel.prepend(b)}
 if(branch&&me?.status==='approved'&&studyNodes.find(n=>n.id===branch.id)?.creatorId===me.id){
  const bid=branch.id,tid=topic.id;
  api('study/branch-delete-check?id='+encodeURIComponent(bid)).then(r=>{
   if(!r.allowed||!panel.isConnected||branch?.id!==bid)return;
   const b=document.createElement('button');b.className='mini-btn';b.textContent='מחיקת הענף שלי';
   panel.prepend(b);b.onclick=async()=>{if(!confirm('למחוק את הענף? אפשרות זו קיימת רק כל עוד אין בו דברי משתתפים אחרים.'))return;try{await api('study/branch-delete','POST',{id:bid,expectedUpdatedAt:r.revision});close();await loadStudyTree();await select(tid);toast('הענף הוסר מן הציבור.')}catch(e){toast(e.message)}};
  }).catch(()=>{});
 }
 $('#studyCompare').onclick=studyCompare;$('#studySummaryLink').onclick=()=>{if(!branch&&!chapter&&$('#studySummarySection'))$('#studySummarySection').scrollIntoView({behavior:'smooth',block:'start'});else studySummaries()};
 $('#studyChanges').onclick=()=>studyActivity(chapter&&!branch?chapter.id:null);
 $('#studyWatch').onclick=studyWatch;$('#studyEvidence').onclick=evidenceLibrary;$('#studyPrint').onclick=printStudy;$('#studyVerdicts').onclick=proofOverview;
 $('#questionIndex').onclick=questionIndex;$('#bookIndex').onclick=bookIndex;$('#studyBookmark').onclick=()=>saveBookmark('node',current.id);
 $('#studyAddChapter').onclick=()=>quickStructure('chapter');$('#studyAddBranch').onclick=()=>quickStructure('branch');$('#studyAddEvidence').onclick=()=>quickEvidence();
 if($('#studyInlineEdit'))$('#studyInlineEdit').onclick=()=>quickStructure(null,current.id);
 if($('#studyInbox'))$('#studyInbox').onclick=studyInbox;
 if($('#studyManage'))$('#studyManage').onclick=studyManage;
 if($('#addBranchEvidence'))$('#addBranchEvidence').onclick=()=>quickEvidence();
 wireEvidence($('#main'));
 if(me)updateStudyBadge();
 if((!branch&&!chapter)||flat(topic).at(-1)?.b.id===branch?.id){
  const section=document.createElement('section');section.id='studySummarySection';section.className='section paper';
  section.innerHTML=`<div class="sectiontitle"><h2>תמצית השיטות בסוף הסוגיה</h2>${studyButton('writeStudySummary','כתיבת התמצית שלי')}</div><p class="muted">כל משתתף יכול לסכם את שיטתו, עיקר ראיותיו ויישוביו, עם הפניות לפרקים ולענפים.</p><div id="studySummaryList"><p class="muted">טוען תמציות…</p></div>${studyButton('allStudySummaries','עיון בכל התמציות')}`;
  $('#main').append(section);$('#writeStudySummary').onclick=()=>editStudySummary();$('#allStudySummaries').onclick=studySummaries;fillStudySummaries(section,topic.id);
 }
 if(branch){
  $$('[data-study-edit]').forEach(b=>b.onclick=()=>editStudyItem(b.dataset.studyEdit,b.dataset.studyId));$$('[data-study-history]').forEach(b=>b.onclick=()=>studyHistory(b.dataset.studyHistory,b.dataset.studyId));
  const e=$('#editSummary');if(e){if(me?.role==='admin'&&(live.editorial?.updatedAt||branch.summary||branch.agreements?.length||branch.questions?.length)){const del=document.createElement('button');del.className='mini-btn';del.textContent='מחיקת התקציר';del.onclick=()=>clearNodeContent(branch.id,true);e.after(del);} const h=document.createElement('button');h.className='mini-btn';h.textContent='היסטוריית התקציר';h.onclick=()=>studyHistory('editorial',branch.id);e.after(h)}
  if(canEditNode(branch.id)){const el=document.createElement('button');el.className='mini-btn';el.textContent='עריכת גוף הענף';el.onclick=()=>quickStructure(null,branch.id);$('#main h1').after(el)}
 }
}
function studyRefs(refs=[]){return refs.map(ref=>`<button class="mini-btn" data-study-ref="${esc(ref)}">${esc(studyNodeTitle(ref))} ←</button>`).join(' ')}
function wireStudyRefs(root=document){
 root.querySelectorAll('[data-study-ref]').forEach(b=>b.onclick=()=>{
  const x=mergedAliases.get(b.dataset.studyRef)||b.dataset.studyRef,found=flat(topic).find(v=>v.b.id===x);
  if(found){close();select(topic.id,x);return}
  const c=topic.chapters.find(v=>v.id===x);
  if(c){close();select(topic.id,c.id);return}
  toast('הפריט אינו גלוי כעת.');
 });
}
function studySummaryCard(s){
 return `<article data-content-id="${esc(s.id)}" class="post ${s.hidden?'hiddenpost':''}"><div class="posthead"><div><strong>${authorButton(s.userId,s.name)}</strong><div class="muted">${esc(fmt(s.updatedAt))}${s.hidden?' · הוסר מהציבור':''}</div></div></div><p class="study-text">${citeText(s.body)}</p>${s.refs.length?`<div class="study-buttons"><b>עיין:</b>${studyRefs(s.refs)}</div>`:''}<div class="postactions">${deleteContentButton('summary',s)}${copyContentButton('summary',s)}${!s.hidden?privateLink(s.userId)+reportLink('summary',s.id):''}<button class="mini-btn" data-sumhist="${esc(s.id)}">היסטוריה</button>${s.userId===me?.id&&!s.hidden?`<button class="mini-btn" data-sumown="${esc(s.id)}">עריכה</button>`:''}${me?.role==='admin'?`<button class="mini-btn" data-sumadmin="${esc(s.id)}">עריכת מנהל</button><button class="mini-btn" data-sumhide="${esc(s.id)}">${s.hidden?'השבה לפרסום':'הסרה'}</button>`:''}</div></article>`;
}
function wireStudySummaryCards(root,summaries,reload){
 wireDeleteContent(root,'summary',summaries,reload);
 wireStudyRefs(root);
 root.querySelectorAll('[data-sumhist]').forEach(b=>b.onclick=()=>studyHistory('summary',b.dataset.sumhist));
 root.querySelectorAll('[data-sumown]').forEach(b=>b.onclick=()=>editStudySummary(summaries.find(s=>s.id===b.dataset.sumown)));
 root.querySelectorAll('[data-sumadmin]').forEach(b=>b.onclick=()=>editStudySummary(summaries.find(s=>s.id===b.dataset.sumadmin),true));
 root.querySelectorAll('[data-sumhide]').forEach(b=>b.onclick=async()=>{
  const s=summaries.find(x=>x.id===b.dataset.sumhide);
  if(!confirm(s.hidden?'להחזיר את התמצית לפרסום?':'להסיר את התמצית מהציבור? הגרסאות נשמרות.'))return;
  try{await api('study/edit','PUT',{type:'summary',id:s.id,hidden:!s.hidden,expectedUpdatedAt:s.updatedAt});await reload();toast('מצב הפרסום עודכן.')}catch(e){toast(e.message)}
 });
}
async function fillStudySummaries(section,tid){
 const target=section.querySelector('#studySummaryList');
 if(preview||!online){target.textContent='תמציות המשתתפים יופיעו באתר המחובר לשרת.';return}
 try{
  const r=await api('study/summaries?public=1&topicId='+encodeURIComponent(tid));
  if(!section.isConnected||topic.id!==tid)return;
  const summaries=r.summaries.slice(0,4);
  target.innerHTML=summaries.length?summaries.map(studySummaryCard).join('')+(r.summaries.length>4||r.more?'<p class="muted">תמציות נוספות בכפתור העיון המלא.</p>':''):'<p class="muted">טרם נכתבה תמצית לסוגיה זו.</p>';
  wireStudySummaryCards(target,summaries,()=>fillStudySummaries(section,tid));
 }catch(e){if(section.isConnected)target.textContent=e.message}
}
async function studySummaries(offset=0,focus=null){
 if(preview||!online){toast('תמציות המשתתפים זמינות באתר המחובר לשרת.');return}
 const tid=topic.id;
 try{
  const r=await api('study/summaries?public=1&topicId='+encodeURIComponent(tid)+'&offset='+offset+(focus?'&focus='+encodeURIComponent(focus):''));offset=r.offset??offset;
  if(topic.id!==tid)return;
  modal('תמציות השיטות — '+topic.title,`<div class="study-buttons">${studyButton('studyWrite','כתיבת התמצית שלי')}${studyButton('studyCompareFromSummary','השוואת כותבים')}</div><div id="summaryCards">${r.summaries.map(studySummaryCard).join('')||'<p>טרם נכתבו תמציות.</p>'}</div><div class="study-buttons">${offset?studyButton('studySummaryPrev','הקודמות'):''}${r.more?studyButton('studySummaryNext','הבאות'):''}</div>`);
  $('#studyWrite').onclick=()=>editStudySummary(r.mine);
  $('#studyCompareFromSummary').onclick=studyCompare;
  wireStudySummaryCards($('#summaryCards'),r.summaries,()=>studySummaries(offset));if(focus)focusContent(focus);
  if($('#studySummaryPrev'))$('#studySummaryPrev').onclick=()=>studySummaries(Math.max(0,offset-100));
  if($('#studySummaryNext'))$('#studySummaryNext').onclick=()=>studySummaries(offset+100);
 }catch(e){toast(e.message)}
}
async function editStudySummary(s=null,adminEdit=false){
 if(!gate())return;
 const tid=topic.id;
 try{
  if(!s&&!adminEdit)s=(await api('study/summaries?public=1&topicId='+encodeURIComponent(tid))).mine;
  if(topic.id!==tid)return;
  if(s?.hidden&&!adminEdit){toast('התמצית הוסרה על ידי מנהל.');return}
  const chosen=new Set(s?.refs||[]);
  modal(adminEdit?'עריכת תמצית של '+s.name:'תמצית שיטתי בסוגיה',`<form class="formgrid" id="studySummaryForm"><p class="muted">${adminEdit?'העריכה תירשם על שם המנהל; שם המחבר המקורי נשמר.':'תמצית אחת לסוגיה. אפשר לערוך אותה לאחר הפלפול; הגרסאות נשמרות.'}</p>${area('תמצית השיטה, ראיותיה והיישובים לקושיות','body',s?.body||'','required maxlength="20000" rows="10"')}<h3>הפניות לפרקים וענפים</h3><div class="study-ref-picker">${topic.chapters.map(c=>`<details ${chosen.has(c.id)||c.branches.some(b=>chosen.has(b.id))?'open':''}><summary>${esc(c.title)}</summary><label><input name="refs" type="checkbox" value="${esc(c.id)}" ${chosen.has(c.id)?'checked':''}> הפניה לכל הפרק</label>${c.branches.map(b=>`<label><input name="refs" type="checkbox" value="${esc(b.id)}" ${chosen.has(b.id)?'checked':''}> ${esc(b.shortTitle||b.title)}</label>`).join('')}</details>`).join('')}</div>${adminEdit?'<p class="muted">עריכת גבאי אינה מוצגת בהיסטוריה הציבורית.</p>':''}${end('שמירת התמצית')}</form>`);
  if(adminEdit)$('#studySummaryForm').dataset.noDraft='true';
  wire('#studySummaryForm',async f=>{
   const payload={body:val(f,'body'),refs:f.getAll('refs'),expectedUpdatedAt:s?.updatedAt||null};
   await api(adminEdit?'study/edit':'study/summary','PUT',adminEdit?{...payload,type:'summary',id:s.id,redact:adminEdit}:{...payload,topicId:tid});
   close();toast('התמצית נשמרה.');if($('#studySummarySection'))fillStudySummaries($('#studySummarySection'),tid);await studySummaries();
  });
 }catch(e){toast(e.message)}
}
async function studyCompare(){
 if(preview||!online){toast('עיון בדברי המשתתפים זמין באתר המחובר לשרת.');return}
 const tid=topic.id,initial=branch?.id||'';
 try{
  const r=await api('study/compare?topicId='+encodeURIComponent(tid));if(topic.id!==tid)return;
  modal('שיטות המשתתפים',`<p>בחרו כותב אחד כדי לעיין בכל דבריו כסדר הסוגיה, או כמה כותבים כדי להשוות ביניהם.</p>${!r.users.length?'<p class="pending">עדיין לא פרסם משתתף דברים בסוגיה זו.</p>':`<form id="studyCompareForm" class="formgrid"><div class="study-user-picker">${r.users.map(u=>`<label><input type="checkbox" name="users" value="${esc(u.id)}"> ${esc(u.name)}</label>`).join('')}</div>${sel('תחום העיון','branchId',{'':'כל הסוגיה',...Object.fromEntries(flat(topic).map(({c,b})=>[b.id,c.title+' / '+b.shortTitle]))},initial)}${end('הצגת דברי המשתתפים')}</form><div id="studyCompareResult"></div>`}`);
  if(!$('#studyCompareForm'))return;
  wire('#studyCompareForm',async f=>{
   const users=f.getAll('users');if(users.length<1||users.length>6)throw Error('בחרו כותב אחד עד שישה.');
   const bid=val(f,'branchId'),d=await api('study/compare?topicId='+encodeURIComponent(tid)+'&users='+encodeURIComponent(users.join(','))+(bid?'&branchId='+encodeURIComponent(bid):''));
   const result=$('#studyCompareResult');if(!result||topic.id!==tid)return;
   const selected=users.map(id=>r.users.find(u=>u.id===id));
   result.innerHTML=`<div class="study-buttons"><button class="btn outline" id="printComparison">הדפסת העיון</button></div>${comparisonMarkup(topic,d,selected,bid)}`;wireStudyRefs(result);
   $('#printComparison').onclick=()=>printDocument(topic.title+' — שיטות המשתתפים',comparisonMarkup(topic,d,selected,bid,true));
  });
 }catch(e){toast(e.message)}
}
function studyEventLabel(e){
 if(e.type==='node'&&e.action==='create')return ({topic:'פתיחת סוגיא',chapter:'פתיחת פרק',branch:'פתיחת ענף'})[e.kind]||'פתיחת פריט';
 const types={position:'עמדה',comment:'תגובה',summary:'תמצית',editorial:'תקציר',node:'מבנה הסוגיה',resource:'ראיה או מפת שיטות',proof:'פלפול על ראיה'};
 const actions={create:'נוסף',edit:'נערך',hide:'הוסר',restore:'הושב',delete:'נמחק',redact:'הוסרו קטעים','author-delete':'נמחק בידי הכותב'};
 return (types[e.type]||e.type)+' · '+(actions[e.action]||e.action);
}
function studyEventRow(e){
 if(['redact','delete','hide','restore'].includes(e.action))return '';
 return `<div class="study-event ${e.unread?'study-unread':''}"><div><strong>${esc(e.title)}</strong><small>${esc(studyEventLabel(e))} · ${esc(e.actor)} · ${esc(fmt(e.date))}</small></div><div class="study-buttons">${e.action==='author-delete'?'':`<button class="mini-btn" data-event-nav="${esc(e.id)}">לפתיחה</button>`}${e.type==='node'&&e.action==='create'?'':`<button class="mini-btn" data-event-hist="${esc(e.id)}">גרסאות</button>`}${reportLink(e.type==='editorial'?'node':e.type,e.type==='editorial'?e.nodeId:e.entityId)}</div></div>`;
}
function latestFields(snapshot,event){
 const fields=historyFields(snapshot);
 // Only actual reader-facing content belongs in the public activity stream.
 const allowed=new Set(['title','intro','subtitle','summary','thesis','evidence','rebuttal','sources','text','body','quotation','claim','reply','source','scholar','arguments','references','editorNote','agreements','questions','label','url']);
 return new Map([...fields].filter(([key,f])=>{
  const parts=key.split('.').filter(k=>k!=='payload'&&!/^\d+$/.test(k));
  if(!parts.length||!parts.every(k=>allowed.has(k)))return false;
  if(event.type==='node'&&event.action==='create'&&parts.at(-1)==='title'&&parts.length===1)return false;
  return true;
 }));
}
function latestEventHref(e){
 const bid=['branch','chapter'].includes(e.kind)?e.nodeId:'';
 let hash='#'+encodeURIComponent(e.topicId)+(bid?'/'+encodeURIComponent(bid):'');
 if(['position','comment'].includes(e.type))hash+='/'+e.type+'/'+encodeURIComponent(e.entityId)+'/'+encodeURIComponent(e.authorId||'');
 else if(e.type==='summary'||e.type==='resource'||e.type==='proof'){
  if(!bid)hash+='/';
  hash+='/'+e.type+'/'+encodeURIComponent(e.entityId)+(e.type==='proof'?'/'+encodeURIComponent(e.resourceId||''):'');
 }
 return hash;
}
function latestEventMarkup(e){
 if(['redact','delete','hide','restore'].includes(e.action))return '';
 const topicLine=e.topicTitle&&e.topicTitle!==e.title?`<div class="muted latest-topic">${esc(e.topicTitle)}</div>`:'';
 const linkable=e.action!=='author-delete';
 const title=linkable?`<a class="latest-title" data-event-nav="${esc(e.id)}" href="${esc(latestEventHref(e))}">${esc(e.title)}</a>`:`<strong>${esc(e.title)}</strong>`;
 const head=`<div class="study-event ${e.unread?'study-unread':''}"><div>${title}<small>${esc(studyEventLabel(e))} · ${esc(e.actor)} · ${esc(fmt(e.date))}</small></div><div class="study-buttons">${e.type==='node'&&e.action==='create'?'':`<button class="mini-btn" data-event-hist="${esc(e.id)}">גרסאות</button>`}${reportLink(e.type==='editorial'?'node':e.type,e.type==='editorial'?e.nodeId:e.entityId)}</div></div>`;
 let content='';
 const view=s=>latestFields(s,e);
 if(e.action==='author-delete'||(e.before&&e.after)){
  const a=view(e.before),b=view(e.after);
  if([...new Set([...a.keys(),...b.keys()])].some(k=>a.get(k)?.value!==b.get(k)?.value))content=historyDiff(e.before,e.after,view);
 }else if(e.after){
  const fields=[...view(e.after).values()].filter(f=>f.value.trim());
  content=fields.map(f=>`<div class="latest-field"><h4>${esc(f.label)}</h4><p class="study-text">${citeText(f.value)}</p></div>`).join('');
 }
 return `<article class="latest-entry ${linkable?'latest-clickable ':''}${e.unread?'study-unread':''}" data-event-action="${esc(e.action)}" data-latest-id="${esc(e.id)}">${topicLine}${head}${content?`<div class="latest-content">${content}</div>`:''}</article>`;
}
function wireStudyEvents(events,root){
 root.querySelectorAll('[data-event-nav]').forEach(b=>b.onclick=async ev=>{
  if(b.tagName==='A'&&(ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.altKey||ev.button!==0))return;
  ev.preventDefault();
  const e=events.find(x=>String(x.id)===b.dataset.eventNav);if(!e)return;
  const t=data.topics.find(t=>t.id===e.topicId);
  if(!t){toast('הפריט אינו גלוי כעת.');return}
  const bid=e.kind==='branch'?e.nodeId:e.kind==='chapter'?e.nodeId:null;
  const focus=['position','comment'].includes(e.type)?{type:e.type,id:e.entityId,user_id:e.authorId||null}:null;
  close();if(!await select(t.id,bid||null,true,focus))return;
  if(e.type==='summary')studySummaries(0,e.entityId);
  if(e.type==='resource'&&studyResources.some(r=>r.id===e.entityId&&r.kind==='evidence'))openProof(e.entityId);
  if(e.type==='proof'&&e.resourceId)openProof(e.resourceId,0,e.entityId);
 });
 root.querySelectorAll('[data-event-hist]').forEach(b=>b.onclick=()=>{
  const e=events.find(x=>String(x.id)===b.dataset.eventHist);if(e)studyHistory(e.type,e.entityId);
 });
}
async function studyActivity(nodeId=null,before=null){
 if(preview||!online){toast('יומן השינויים זמין באתר המחובר לשרת.');return}
 const tid=topic.id;
 const scopes={[tid]:'כל הסוגיה',...Object.fromEntries(topic.chapters.map(c=>[c.id,c.title])),...(branch?{[branch.id]:branch.shortTitle}:{})};
 const scope=nodeId||branch?.id||tid;
 try{
  const r=await api('study/activity?nodeId='+encodeURIComponent(scope)+(before?'&before='+before:''));
  modal('יומן השינויים',`<form class="formgrid" id="studyActivityScope">${sel('תחום היומן','nodeId',scopes,scope)}${end('הצגה')}</form><div id="studyEventRows">${r.events.map(studyEventRow).join('')||'<p class="muted">אין שינויים רשומים בתחום זה.</p>'}</div><div class="study-buttons">${r.more?studyButton('moreStudyEvents','שינויים קודמים'):''}${studyButton('nodeStudyHistory','היסטוריית תוכן המבנה עצמו')}</div>`);
  wire('#studyActivityScope',async f=>studyActivity(val(f,'nodeId')));
  wireStudyEvents(r.events,$('#studyEventRows'));
  if($('#moreStudyEvents'))$('#moreStudyEvents').onclick=()=>studyActivity(scope,r.events.at(-1).id);
  $('#nodeStudyHistory').onclick=()=>studyHistory('node',scope);
 }catch(e){toast(e.message)}
}
function historyFields(s){
 const out=new Map(),labels={title:'כותרת',shortTitle:'כותרת קצרה',subtitle:'כותרת משנה',intro:'פתיחה',summary:'תקציר',claim:'צד הראיה',reply:'דחייה',quotation:'לשון מצוטטת',source:'מראה מקום',scholar:'שם המחבר',category:'מדור',state:'אימות המקור',thesis:'תמצית',evidence:'ראיות',rebuttal:'מענה',sources:'מקורות',side:'צד',status:'מצב',hidden:'הוסר',text:'תוכן',body:'דברים',refs:'הפניות',agreements:'נקודות לסיכום',questions:'שאלות',parent_id:'פרק',rank:'סדר',archived:'הוסר',payload:'תוכן המבנה',arguments:'טענות',references:'מראי מקומות',related:'ענפים מקבילים',editorNote:'הערת העורך',sides:'צדדי המחלוקת',kind:'סוג',label:'כותרת הטענה',url:'קישור',branches:'ענפים',pro:'צד א׳',con:'צד ב׳',other:'צד נוסף',secondary:'נספח'};
 function walk(v,path=[],keys=[]){
  if(v&&typeof v==='object'&&!Array.isArray(v)){for(const [k,x] of Object.entries(v))if(!['updated_at','id','evidenceIds','key'].includes(k))walk(x,k==='payload'?path:[...path,labels[k]||k],[...keys,k]);return}
  if(Array.isArray(v)){if(v.some(x=>x&&typeof x==='object')){v.forEach((x,i)=>walk(x,[...path,String(i+1)],[...keys,String(i)]));return}v=v.map(x=>data.topics.flatMap(t=>t.chapters.flatMap(c=>[c,...c.branches])).find(n=>n.id===x)?.title||x).join('\n')}
  if(typeof v==='boolean'||['hidden','archived','secondary'].includes(keys.at(-1)))v=v?'כן':'לא';
  out.set(keys.join('.'),{label:path.join(' / '),value:String(v??'')});
 }
 if(s)walk(s);return out;
}
function historyDiff(before,after,fields=historyFields){
 const a=fields(before),b=fields(after);
 const keys=[...new Set([...a.keys(),...b.keys()])],changed=keys.filter(k=>a.get(k)?.value!==b.get(k)?.value);
 if(!changed.length)return '<p class="muted">לא נמצא שינוי בגוף הדברים.</p>';
 function highlight(x,y){
  const aa=x.split(/(\s+)/),bb=y.split(/(\s+)/);let p=0,q=0;
  while(p<aa.length&&p<bb.length&&aa[p]===bb[p])p++;
  while(q<aa.length-p&&q<bb.length-p&&aa[aa.length-1-q]===bb[bb.length-1-q])q++;
  return [esc(aa.slice(0,p).join(''))+'<del>'+esc(aa.slice(p,aa.length-q).join(''))+'</del>'+esc(aa.slice(aa.length-q).join('')),esc(bb.slice(0,p).join(''))+'<ins>'+esc(bb.slice(p,bb.length-q).join(''))+'</ins>'+esc(bb.slice(bb.length-q).join(''))];
 }
 return changed.map(k=>{const left=a.get(k),right=b.get(k),[x,y]=highlight(left?.value||'',right?.value||'');return `<div class="history-field"><h4>${esc(left?.label||right?.label)}</h4><div class="twocol"><div><small>לפני</small><p class="study-text">${x||'—'}</p></div><div><small>אחרי</small><p class="study-text">${y||'—'}</p></div></div></div>`}).join('');
}
async function studyHistory(type,id,before=null){
 try{
  const r=await api('study/history?type='+encodeURIComponent(type)+'&id='+encodeURIComponent(id)+(before?'&before='+before:''));
  modal('היסטוריית גרסאות',`<p class="muted">השינויים מודגשים. שחזור יוצר גרסה חדשה ואינו מוחק את ההיסטוריה, משנה את שם המחבר או משיב תוכן מוסתר לפרסום.</p>${r.versions.map(v=>`<details class="history"><summary><strong>${esc(fmt(v.date))} — ${esc(v.actor)} · ${esc(studyEventLabel({type,action:v.action}))}</strong></summary>${historyDiff(v.before,v.after)}${r.canRestore?`<div class="study-buttons">${v.before?`<button class="mini-btn" data-version="${v.id}" data-which="before">שחזור הנוסח שלפני השינוי</button>`:''}${v.after?`<button class="mini-btn" data-version="${v.id}" data-which="after">שחזור הנוסח שאחרי השינוי</button>`:''}</div>`:''}</details>`).join('')||'<p>עדיין אין גרסאות ביומן החדש.</p>'}${r.more?studyButton('studyEarlier','גרסאות קודמות יותר'):''}`);
  $$('[data-version]').forEach(b=>b.onclick=async()=>{if(!confirm('להשיב נוסח זה? הנוסח הנוכחי יישמר בהיסטוריה.'))return;try{await api('study/restore-version','PUT',{type,id,versionId:Number(b.dataset.version),which:b.dataset.which,expectedUpdatedAt:r.revision});await loadStudyTree();const tid=topic.id,bid=branch?.id||chapter?.id||null;close();select(tid,bid);toast('הנוסח שוחזר ונשמרה גרסה חדשה.');await studyHistory(type,id)}catch(e){toast(e.message)}});
  if($('#studyEarlier'))$('#studyEarlier').onclick=()=>studyHistory(type,id,r.versions.at(-1).id);
 }catch(e){toast(e.message)}
}
async function editStudyItem(type,id){
 if(!gate())return;
 const p=(type==='position'?live.positions:live.comments).find(x=>x.id===id);
 if(!p)return;
 const adminEdit=me.role==='admin'&&p.userId!==me.id;
 const bid=branch.id;
 modal(adminEdit?'עריכת מנהל — '+p.name:'עריכת דבריי',`<form class="formgrid" id="studyItemForm">${adminEdit?'<p class="pending">העריכה תירשם על שם המנהל, והמחבר המקורי יישמר.</p>':''}${type==='comment'?area('תוכן התגובה','text',p.text,'required maxlength="6000" rows="7"'):sideField(branch,p.side)+area(isOpenStudy()?'גוף הדברים':'תמצית','thesis',p.thesis,'required maxlength="5000"')+area('ראיות','evidence',p.evidence,'maxlength="12000"')+area('מענה','rebuttal',p.rebuttal,'maxlength="12000"')+area('מקורות','sources',p.sources.join('\n'),'maxlength="12500"')+positionStatusField(p)}${me.role==='admin'? (type==='comment'?area('ציטוט — אפשר לקצר או להסיר','quotation',p.quotation,'maxlength="4000"'):'')+'<p class="muted">עריכת גבאי אינה מוצגת בהיסטוריה הציבורית.</p>':''}${end('שמירת העריכה')}</form>`);
 wire('#studyItemForm',async f=>{
  const d={id,type,expectedUpdatedAt:p.updatedAt||p.createdAt};
  if(me.role==='admin'){d.redact=adminEdit;if(type==='comment')d.quotation=val(f,'quotation');}
  if(type==='comment')d.text=val(f,'text');
  else Object.assign(d,{side:val(f,'side'),thesis:val(f,'thesis'),evidence:val(f,'evidence'),rebuttal:val(f,'rebuttal'),sources:lines(val(f,'sources')),status:val(f,'status')});
  await api('study/edit','PUT',d);close();if(branch?.id===bid)await refresh();toast('העריכה נשמרה.');
 });
}
async function studyWatch(){
 if(!gate())return;
 const tid=topic.id;
 try{
  const r=await api('study/watches'),w=r.watches.find(x=>x.topicId===tid);
  modal('מעקב — '+topic.title,`<form id="studyWatchForm" class="formgrid">${sel('דרגת המעקב','level',{'0':'ללא עדכונים','1':'רק תגובות לדברי ושינויים בדברי','2':'תוכן חדש ותגובות לדברי','3':'כל השינויים בסוגיה'},String(w?.level||0))}<label><input type="checkbox" name="email" ${w?.email?'checked':''}> קבלת ריכוז עדכונים גם במייל (אחת לכמה דקות, אם יש חדש)</label><p class="muted">כתיבת עמדה, תגובה או תמצית מתחילה מעקב מלא באתר באופן אוטומטי, אלא אם בחרת דרגה אחרת או ביטלת מעקב. המייל כבוי כברירת מחדל.</p>${end('שמירת ההעדפות')}</form>`);
  wire('#studyWatchForm',async f=>{await api('study/watch','PUT',{topicId:tid,level:Number(val(f,'level')),email:f.has('email')});close();toast('העדפות המעקב נשמרו.');updateStudyBadge()});
 }catch(e){toast(e.message)}
}
async function updateStudyBadge(){
 const el=$('#studyInbox'),uid=me?.id;
 if(!el||!uid||preview||!online)return;
 try{const r=await api('study/inbox');if(el.isConnected&&me?.id===uid)el.textContent='התראות'+(r.unread?' ('+r.unread+')':'')}catch{}
}
async function studyInbox(before=null){
 if(!me){auth('login');return}
 try{
  const r=await api('study/inbox'+(before?'?before='+before:''));
  modal('התראות ועדכונים',`<div class="study-buttons"><span>${r.unread} עדכונים שלא נקראו</span>${!before&&r.events.length?studyButton('studyMarkRead','סימון העדכונים עד כאן כנקראו'):''}${studyButton('studyWatchAll','הגדרות מעקב')}${studyButton('itemWatchList','מעקבים פרטניים')}</div><div id="studyInboxRows">${r.events.map(studyEventRow).join('')||'<p>אין עדכונים חדשים במעקבים שלך.</p>'}</div>${r.more?studyButton('studyOlderInbox','עדכונים קודמים'):''}`);
  wireStudyEvents(r.events,$('#studyInboxRows'));
  if($('#studyMarkRead'))$('#studyMarkRead').onclick=async()=>{try{await api('study/read','POST',{through:r.events[0].id});updateStudyBadge();studyInbox()}catch(e){toast(e.message)}};
  if($('#studyOlderInbox'))$('#studyOlderInbox').onclick=()=>studyInbox(r.events.at(-1).id);
  $('#studyWatchAll').onclick=studyWatchAll;$('#itemWatchList').onclick=itemWatchList;
 }catch(e){toast(e.message)}
}
async function studyWatchAll(){
 try{
  const r=await api('study/watches');
  modal('הגדרות מעקב בכל הסוגיות',`<div id="studyWatchList">${data.topics.map(t=>{const w=r.watches.find(x=>x.topicId===t.id);return `<form class="formgrid study-watch-row" data-watch-topic="${esc(t.id)}"><h3>${esc(t.title)}</h3>${sel('דרגה','level',{'0':'כבוי','1':'דברי בלבד','2':'תוכן חדש','3':'כל השינויים'},String(w?.level||0))}<label><input name="email" type="checkbox" ${w?.email?'checked':''}> עדכון במייל</label>${end('שמירה')}</form>`}).join('')}</div>`);
  $$('[data-watch-topic]').forEach(form=>{form.onsubmit=async e=>{e.preventDefault();try{const f=new FormData(form);await api('study/watch','PUT',{topicId:form.dataset.watchTopic,level:Number(val(f,'level')),email:f.has('email')});toast('נשמר.');updateStudyBadge()}catch(e){toast(e.message)}}});
 }catch(e){toast(e.message)}
}
async function loadMergeOrigins(bid,root){
 try{
  const r=await api('study/merge-origins?branchId='+encodeURIComponent(bid));if(!root?.isConnected||!r.origins.length)return;
  root.hidden=false;
  root.innerHTML=`<h2>גופי הענפים שמוזגו</h2><p class="muted">הנוסח המקורי של כל ענף נשמר כאן. עמדות המשתתפים, המענים והראיות הועברו לענף המאוחד.</p>${r.origins.map(o=>{const p=o.payload,e=o.editorial;return `<details class="study-fold"><summary>${esc(p.title)} · ${esc(fmt(o.date))}</summary><p class="study-text">${esc(p.subtitle||'')}</p><p class="study-text">${esc(p.summary||'')}</p>${(p.arguments||[]).map(x=>`<div class="arg"><b>${esc(x.label)}</b><p class="study-text">${esc(x.text)}</p></div>`).join('')}<p class="study-text">${esc(p.editorNote||'')}</p>${(p.references||[]).map(x=>`<p>${url(x.url)?`<a href="${esc(url(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>`:esc(x.title)} · ${esc(x.kind||'')}</p>`).join('')}${box('נקודות לבירור',p.agreements||[],'')}${box('שאלות',p.questions||[],'')}${e?`<h4>תקציר העורך המקורי</h4><p class="study-text">${esc(e.summary)}</p>${box('נקודות שסומנו',e.agreements||[],'')}${box('שאלות העורך',e.questions||[],'')}`:''}${me?.role==='admin'?`<button class="mini-btn" data-merge-history="${esc(o.id)}">היסטוריית הענף המקורי</button>`:''}</details>`}).join('')}`;
  root.querySelectorAll('[data-merge-history]').forEach(b=>b.onclick=()=>studyHistory('node',b.dataset.mergeHistory));
 }catch(e){if(root?.isConnected){root.hidden=false;root.textContent=e.message}}
}
function mergeBranchesForm(){
 if(!gate()||me?.role!=='admin')return;
 const tid=topic.id,branches=flat(topic),opts=Object.fromEntries(branches.map(({c,b})=>[b.id,c.title+' / '+b.shortTitle]));
 if(branches.length<2){toast('נדרשים שני ענפים בסוגיה זו.');return}
 modal('מיזוג ענפים כפולים',`<p>בחרו ענף שמבקשים לאחד וענף שיישאר פעיל. גוף הענף המקורי נשמר לעיון; דברי הכותבים, הראיות, המענים וקישורים ישנים נשמרים. אם אותו כותב פרסם עמדות בשני הענפים, או אם צדדי המחלוקת שונים, המערכת לא תמזג אוטומטית.</p><form class="formgrid" id="mergePreviewForm">${sel('הענף שיועבר','sourceId',opts,branch?.id||branches[0].b.id)}${sel('הענף שיישאר','targetId',opts,branches.find(({b})=>b.id!==(branch?.id||branches[0].b.id))?.b.id)}${end('בדיקה לפני מיזוג')}</form><div id="mergePreview"></div>`);
 wire('#mergePreviewForm',async f=>{
  const sourceId=val(f,'sourceId'),targetId=val(f,'targetId'),r=await api('study/merge-preview?sourceId='+encodeURIComponent(sourceId)+'&targetId='+encodeURIComponent(targetId));
  const root=$('#mergePreview');if(!root||topic.id!==tid)return;
  root.innerHTML=`<div class="listbox"><b>${esc(r.source.title)} ← אל ${esc(r.target.title)}</b><p>${r.stats.positions} עמדות · ${r.stats.comments} מענים · ${r.stats.proofs} דברי פלפול · ${r.stats.resources} ראיות מקושרות · ${r.stats.summaries} תמציות עם הפניות</p>${r.conflicts.length?`<p class="pending">לא ניתן למזג: לשמות הבאים יש דברים כפולים: ${esc(r.conflicts.join(', '))}</p>`:''}${r.sideConflict?'<p class="pending">צדדי המחלוקת אינם זהים; אי אפשר לשנות את משמעות דברי הכותבים.</p>':''}${r.tooManyOrigins?'<p class="pending">מגבלת מספר הענפים המאוחדים הושגה.</p>':''}${r.canMerge?'<p>המיזוג ישמור את המזהים וההיסטוריה. אין ביטול אוטומטי של המיזוג. לאחר האישור הכתיבה תימשך בענף המאוחד.</p><button class="btn danger" id="confirmMerge">אישור מיזוג</button>':''}</div>`;
  if($('#confirmMerge'))$('#confirmMerge').onclick=async()=>{
   if(!confirm('למזג את הענפים? לא ניתן לפצל אותם שוב באופן אוטומטי.'))return;
   const button=$('#confirmMerge');button.disabled=true;
   try{await api('study/merge','POST',{sourceId,targetId,sourceUpdatedAt:r.source.updatedAt,targetUpdatedAt:r.target.updatedAt,confirm:true});close();await loadStudyTree();select(tid,targetId);toast('הענפים מוזגו. הקישורים הישנים מפנים לענף המאוחד.')}catch(e){button.disabled=false;toast(e.message)}
  };
 });
}
async function studyManage(){
 if(me?.role!=='admin'||!gate())return;
 try{
  const r=await fetchTreeScope(topic.id,true),directory=await fetchDirectory(true),ns=[...r.nodes,...directory.filter(n=>n.id!==topic.id)];
  const current=branch?.id||topic.id;
  const label=n=>(n.archived?'[הוסר] ':'')+(n.kind==='topic'?'סוגיה: ':n.kind==='chapter'?'פרק: ':'ענף: ')+n.payload.title;
  const opts=Object.fromEntries(ns.filter(n=>n.topicId===topic.id||n.kind==='topic').map(n=>[n.id,label(n)]));
  modal('ניהול מבנה ותוכן',`<p>אפשר לשנות כותרות, סדר, גוף הענף ומראי מקומות, להוסיף פרקים וענפים ולהסירם מהציבור. הסרה הפיכה: הדיונים, התמציות והגרסאות נשמרים.</p><form id="studyPickNode" class="formgrid">${sel('בחירת פריט','nodeId',opts,current)}${end('עריכת הפריט')}</form><div class="study-buttons">${studyButton('addStudyTopic','סוגיה חדשה')}${studyButton('addStudyChapter','פרק חדש')}${studyButton('addStudyBranch','ענף חדש')}${studyButton('editStudyEvidence','כרטיסי ראיות')}${studyButton('mergeBranches','מיזוג ענפים כפולים')}${topic.id==='bein-hashmashot'?studyButton('editStudyComparison','מפת השיטות'):''}</div>`);
  wire('#studyPickNode',async f=>{const n=ns.find(n=>n.id===val(f,'nodeId'));if(n?.kind==='topic'&&n.id!==topic.id){const x=await fetchTreeScope(n.id,true);editStudyNode([...x.nodes,...directory.filter(v=>v.id!==n.id)],x.nodes.find(v=>v.id===n.id))}else editStudyNode(ns,n)});
  $('#addStudyTopic').onclick=()=>editStudyNode(ns,null,'topic');
  $('#addStudyChapter').onclick=()=>editStudyNode(ns,null,'chapter');
  $('#addStudyBranch').onclick=()=>editStudyNode(ns,null,'branch');
  $('#editStudyEvidence').onclick=()=>studyManageResources('evidence');$('#mergeBranches').onclick=()=>mergeBranchesForm();
  if($('#editStudyComparison'))$('#editStudyComparison').onclick=()=>studyManageResources('comparison');
 }catch(e){toast(e.message)}
}
function editStudyNode(ns,n,kind=n?.kind,origin=null){
 const p=n?.payload||{},tid=n?.topicId||topic?.id||null,admin=me?.role==='admin';
 const parents=kind==='chapter'?ns.filter(v=>v.kind==='topic'&&v.id===tid&&!v.archived):kind==='branch'?ns.filter(v=>v.kind==='chapter'&&v.topicId===tid&&!v.archived):[];
 const parent=n?.parentId||(kind==='branch'?(ns.find(x=>x.id===origin?.branchId)?.parentId||chapter?.id):tid)||parents[0]?.id;
 if(kind!=='topic'&&!parents.length){toast('יש להוסיף פרק תחילה.');if(kind==='branch'&&!n)quickStructure('chapter');return}
 const defaults={pro:'צד א׳',con:'צד ב׳',other:'צד נוסף'};
 const title=({topic:'סוגיה',chapter:'פרק',branch:'ענף'})[kind];
 const related=new Set(p.related||(!n&&kind==='branch'&&(origin?.branchId||branch?.id)?[origin?.branchId||branch.id]:[]));
 const rank=n?.rank??Math.max(-10,...ns.filter(x=>x.kind===kind&&x.parentId===(kind==='topic'?null:parent)).map(x=>x.rank))+10;
 modal((n?'עריכת ':'פתיחת ')+title,`<form id="studyNodeForm" class="formgrid">${kind==='topic'&&!n?`<div class="listbox scope-rule"><b>בית המדרש נועד לבירור הלכה בלבד</b><p>${esc(scopeRule)}</p></div>`:''}${field('כותרת '+title,'title','text',p.title||'','required maxlength="200"')}${kind==='topic'?sel('אופן סידור הסוגיא','discussionMode',{open:'סוגיא עיונית — דברי הכותבים ללא שיוך לצדדים',debate:'סוגיא שבמחלוקת — סידור הדברים לפי צדדים'},p.discussionMode||(n?'debate':'open'))+'<p class="muted">הבחירה קובעת את אופן הצגת הדברים בלבד. אפשר לבחור דרך אחרת בענף מסוים. כללי בית המדרש חלים בשני האופנים.</p>'+area('פתיחה לסוגיא (רשות)','intro',p.intro||'','maxlength="12000" rows="5"')+(!n?`<div class="listbox"><h3>סדר הפרקים</h3><p class="muted">אפשר לפתוח סוגיא בשמות הפרקים בלבד, ללא ענפים או תוכן. אפשר להוסיף פרקים לאחר מכן.</p>${field('שם הפרק הראשון','firstChapter','text','עיקר הסוגיה','required maxlength="200"')}${area('שמות פרקים נוספים (רשות) — כל שם בשורה','additionalChapters','','maxlength="5000" rows="5"')}${field('שם הענף הראשון (רשות)','firstBranch','text','','maxlength="200"')}${area('נקודת הבירור בענף הראשון (רשות)','firstQuestion','','maxlength="8000"')}</div>`:'')+(admin&&data.topics.find(t=>t.id===tid)?.hasDemo&&n?`<label><input type="checkbox" name="hideDemo" ${p.hideDemo?'checked':''}> הסתרת חומר ההדגמה</label>`:''):sel('בתוך','parentId',Object.fromEntries(parents.map(x=>[x.id,x.payload.title])),parent)+(kind==='chapter'?area('פתיחה לפרק','intro',p.intro||'','maxlength="8000" rows="4"'):`${sel('אופן סידור הענף','discussionMode',{inherit:'לפי אופן סידור הסוגיא',open:'בירור עיוני ללא חלוקה לצדדים',debate:'בירור לפי צדדי המחלוקת'},p.discussionMode||'inherit')}${area('נקודת הבירור (רשות)','summary',p.summary||'','maxlength="8000" rows="5"')}<p class="muted">אין צורך להכריע כעת: אפשר להוסיף ראיות, קושיות ותמציות לאחר יצירת הענף.</p><details class="study-fold"><summary>פרטים נוספים (רשות)</summary>${field('כותרת קצרה','shortTitle','text',p.shortTitle||'','maxlength="200"')}${area('כותרת משנה','subtitle',p.subtitle||'','maxlength="2000"')}${area('הערת העורך','editorNote',p.editorNote||'','maxlength="8000"')}${admin?area('נקודות מוסכמות לפי העורך','agreements',(p.agreements||[]).join('\n')):''}${area('שאלות לבירור — שורה לכל שאלה','questions',(p.questions||[]).join('\n'))}${sel('מצב','status',admin?{open:'בבירור',disputed:'במחלוקת',agreed:'סוכם'}:{open:'בבירור',disputed:'במחלוקת'},p.status==='agreed'&&!admin?'open':p.status||'open')}<h4>שמות הצדדים</h4>${Object.keys(defaults).map(k=>field(defaults[k],'side_'+k,'text',p.sides?.[k]||defaults[k],'maxlength="200"')).join('')}<h4>מראי מקומות</h4><div id="sourceRows"></div><button type="button" class="btn outline" id="addSourceRow">＋ מקור</button><h4>טענות פתיחה</h4><div id="argumentRows"></div><button type="button" class="btn outline" id="addArgumentRow">＋ טענה</button><h4>ענפים מקבילים</h4><div class="study-ref-picker">${ns.filter(x=>x.kind==='branch'&&x.topicId===tid&&x.id!==n?.id).map(x=>`<label><input type="checkbox" name="related" value="${esc(x.id)}" ${related.has(x.id)?'checked':''}> ${esc(x.payload.title)}</label>`).join('')}</div></details>`)}${kind==='chapter'?`<label><input type="checkbox" name="secondary" ${p.secondary?'checked':''}> פרק נספח</label>`:''}${n?`<details class="study-fold"><summary>היסטוריה וסדר</summary>${field('סדר הופעה','rank','number',rank,'required min="0" max="100000"')}${admin?`<label><input type="checkbox" name="archived" ${n.archived?'checked':''}> הסרה מהציבור (אפשר להשיב)</label>`:''}<button type="button" class="btn outline" id="studyStructureHistory">היסטוריית הפריט</button></details>`:`<input type="hidden" name="rank" value="${rank}">`}${end(n?'שמירת השינויים':'יצירה ופתיחת הסוגיה')}</form>`);
 if($('#studyStructureHistory'))$('#studyStructureHistory').onclick=()=>studyHistory('node',n.id);
 if(kind==='branch'){
  const addSource=(x={})=>addStudyRow($('#sourceRows'),[['מראה מקום','title',x.title||'','text'],['קישור (רשות)','url',x.url||'','url'],['סוג המקור','kind',x.kind||'','text']]);
  const addArgument=(x={})=>addStudyRow($('#argumentRows'),[['שם הטענה','label',x.label||'','text'],['ביאור','text',x.text||'','textarea']]);
  (p.references||[]).forEach(addSource);if(!n&&origin?.url){addSource({title:origin.title,url:origin.url,kind:'הפניה בתוך בית המדרש'});$('#sourceRows').closest('details').open=true;}(p.arguments||[]).forEach(addArgument);
  $('#addSourceRow').onclick=()=>addSource();$('#addArgumentRow').onclick=()=>addArgument();
 }
 wire('#studyNodeForm',async f=>{
  const payload={title:val(f,'title')};
  if(!n&&kind==='topic'){
   const key=norm(payload.title).replace(/\s+/g,' ');
   const matches=data.topics.filter(t=>norm(t.title).replace(/\s+/g,' ')===key);
   if(matches.length&&!confirm('כבר קיימת סוגיה בשם זה: '+matches.map(t=>t.title).join(', ')+'. לפתוח בכל זאת?'))throw Error('פתיחת הסוגיה בוטלה. אפשר להמשיך בסוגיה הקיימת.');
  }
  if(kind==='topic'){payload.intro=val(f,'intro');payload.hideDemo=f.has('hideDemo');payload.discussionMode=val(f,'discussionMode')}
  if(kind==='chapter'){payload.intro=val(f,'intro');payload.secondary=f.has('secondary')}
  if(kind==='branch')Object.assign(payload,{discussionMode:val(f,'discussionMode'),shortTitle:val(f,'shortTitle')||payload.title,subtitle:val(f,'subtitle'),summary:val(f,'summary'),editorNote:val(f,'editorNote'),agreements:admin?lines(val(f,'agreements')):p.agreements||[],questions:lines(val(f,'questions')),status:val(f,'status'),references:readStudyRows($('#sourceRows'),'title'),arguments:readStudyRows($('#argumentRows'),'label'),sides:Object.fromEntries(Object.keys(defaults).map(k=>[k,val(f,'side_'+k)||defaults[k]])),related:f.getAll('related')});
  const archived=admin&&f.has('archived');
  if(archived&&!n?.archived&&!confirm('להסיר את הפריט ואת ענפיו מהציבור? אפשר להשיבם.'))return;
  const request={id:n?.id||null,kind,parentId:val(f,'parentId')||null,rank:Number(val(f,'rank')),archived,payload,expectedUpdatedAt:n?.updatedAt||null};
  if(kind==='topic'&&!n){
   request.initialChapter={title:val(f,'firstChapter')};request.additionalChapters=lines(val(f,'additionalChapters'));
   if(val(f,'firstBranch')||val(f,'firstQuestion')){if(!val(f,'firstBranch').trim())throw Error('לענף ראשון יש להזין כותרת.');request.initialChapter.firstBranch={title:val(f,'firstBranch'),summary:val(f,'firstQuestion')}}
  }
  const r=await api('study/structure','PUT',request);close();await loadStudyTree();
  if(archived&&kind==='topic')showHome();else select(kind==='topic'?r.id:tid,kind==='branch'||kind==='chapter'?(!archived?r.id:null):null);
  toast(n?'השינויים נשמרו.':'הפריט נוצר. אפשר להוסיף לו חומר נוסף.');
 });
}
async function studyManageResources(kind){
 if(me?.role!=='admin'||!gate())return;
 const tid=topic.id;
 try{
  const r=await fetchTreeScope(tid,true);
  if(topic.id!==tid)return;
  const resources=r.resources.filter(x=>x.kind===kind&&x.topicId===tid);
  if(kind==='comparison'){editStudyResource(resources[0]||null,kind,resources);return}
  modal('ניהול כרטיסי ראיות',`<p>אפשר להוסיף ראיה או דחייה, לקשר לכמה ענפים, לשנות את לשונה ומקורותיה, להסיר ולהשיב לפרסום.</p>${resources.length?`<form class="formgrid" id="studyResourcePicker">${sel('בחירת כרטיס','id',Object.fromEntries(resources.map(x=>[x.id,(x.archived?'[הוסר] ':'')+x.payload.title])),resources[0].id)}${end('עריכת הכרטיס')}</form>`:''}${studyButton('newStudyResource','כרטיס ראיה חדש')}`);
  if($('#studyResourcePicker'))wire('#studyResourcePicker',async f=>editStudyResource(resources.find(x=>x.id===val(f,'id')),kind,resources));
  $('#newStudyResource').onclick=()=>editStudyResource(null,kind,resources);
 }catch(e){toast(e.message)}
}
function editStudyResource(resource,kind,resources){
 const p=resource?.payload||{},tid=topic.id,admin=me?.role==='admin',refs=new Set(p.branches||(!resource&&branch?[branch.id]:[])),branches=flat(topic),rank=resource?.rank??Math.max(-10,...resources.map(x=>x.rank))+10;
 const branchOptions=Object.fromEntries(branches.map(({c,b})=>[b.id,c.title+' / '+b.shortTitle]));
 modal(kind==='evidence'?(resource?'עריכת ראיה':'הוספת ראיה'):'עריכת מפת השיטות',`<form class="formgrid" id="studyResourceForm">${kind==='evidence'?field('כותרת המקור או הראיה','title','text',p.title||'','required maxlength="300"')+field('מדור','category','text',p.category||'מקורות הפוסקים','required maxlength="200"')+field('שם הפוסק / המחבר (רשות)','scholar','text',p.scholar||'','maxlength="200"')+field('שם הספר (רשות)','book','text',p.book||'','maxlength="300"')+field('סימן / סעיף / דף (רשות)','locator','text',p.locator||'','maxlength="300"')+field('קישור למקור או לתצלום (רשות)','sourceUrl','url',p.sourceUrl||'','maxlength="2000"')+sel('סוג המקור לפי הכותב','sourceStatus',sourceStatuses,p.sourceStatus||'unspecified')+area('מראה מקום מדויק','source',p.source||'','required maxlength="8000" rows="2"')+area('לשון המקור בפנים (אם מצוטטת)','quotation',p.quotation||'','maxlength="12000" rows="4"')+area('ביאור המקור / מה מוכח ממנו (רשות)','claim',p.claim||'','maxlength="12000" rows="5"')+area('דחייה או הסתייגות (רשות)','reply',p.reply||'','maxlength="12000" rows="3"')+area('הערה על אימות המקור','state',p.state||'','maxlength="2000"')+`<h3>ענפים הנוגעים לראיה</h3><div class="study-ref-picker">${topic.chapters.map(c=>`<details ${c.branches.some(b=>refs.has(b.id))?'open':''}><summary>${esc(c.title)}</summary>${c.branches.map(b=>`<label><input type="checkbox" name="refs" value="${esc(b.id)}" ${refs.has(b.id)?'checked':''}> ${esc(b.shortTitle||b.title)}</label>`).join('')}</details>`).join('')}</div>`:area('פתיחת מפת השיטות','intro',p.intro||'','maxlength="12000"')+area('הערת העורך','note',p.note||'','maxlength="8000"')+`<div id="methodRows"></div><button type="button" class="btn outline" id="addMethodRow">＋ שיטה</button><h3>ענפים כלליים</h3><div class="study-ref-picker">${branches.map(({b})=>`<label><input type="checkbox" name="cross" value="${esc(b.id)}" ${(p.cross||[]).includes(b.id)?'checked':''}> ${esc(b.shortTitle)}</label>`).join('')}</div>`}${resource?`<details class="study-fold"><summary>סדר והיסטוריה</summary>${field('סדר הופעה','rank','number',rank,'required min="0" max="100000"')}${admin?`<label><input type="checkbox" name="archived" ${resource.archived?'checked':''}> הסרה מהציבור (אפשר להשיב)</label>`:''}<button type="button" class="btn outline" id="studyResourceHistory">היסטוריה</button></details>`:`<input type="hidden" name="rank" value="${rank}">`}${end('שמירת הראיה או השיטה')}</form>`);
 if($('#studyResourceHistory'))$('#studyResourceHistory').onclick=()=>studyHistory('resource',resource.id);
 if(kind==='comparison'){
  const addMethod=(row={})=>{
   const el=document.createElement('div');el.className='study-form-row method-row';
   el.innerHTML=`${field('שם השיטה','model','text',row.model||'','required maxlength="200"')}${area('ביאור השיטה','explain',row.explain||'')}${area('נקודת המחלוקת','question',row.question||'')}${sel('ענף הגדרת השיטה','core',branchOptions,row.core||branches[0]?.b.id)}<div class="method-cells"></div><button type="button" class="mini-btn add-cell">＋ הפניה לראיה</button><button type="button" class="mini-btn remove-method">הסרת השיטה</button>`;
   $('#methodRows').append(el);
   const addCell=(c={})=>{const wrap=document.createElement('div');wrap.className='method-cell study-form-row';wrap.innerHTML=field('כותרת ההפניה','label','text',c.label||'','required maxlength="200"')+sel('הענף','id',branchOptions,c.id||branches[0]?.b.id)+`<button type="button" class="mini-btn">הסרת הפניה</button>`;el.querySelector('.method-cells').append(wrap);wrap.querySelector('button').onclick=()=>wrap.remove()};
   (row.cells||[]).forEach(addCell);el.querySelector('.add-cell').onclick=()=>addCell();el.querySelector('.remove-method').onclick=()=>el.remove();
  };
  (p.rows||[]).forEach(addMethod);$('#addMethodRow').onclick=()=>addMethod();
 }
 $('#studyResourceForm').dataset.draftKey=resource?.id||'new-evidence';
 if(kind==='comparison')$('#studyResourceForm').dataset.noDraft='true';
 wire('#studyResourceForm',async f=>{
  let payload;
  if(kind==='evidence'){
   payload={title:val(f,'title'),category:val(f,'category'),scholar:val(f,'scholar'),book:val(f,'book'),locator:val(f,'locator'),sourceUrl:val(f,'sourceUrl'),sourceStatus:val(f,'sourceStatus'),source:val(f,'source'),quotation:val(f,'quotation'),claim:val(f,'claim'),reply:val(f,'reply'),state:val(f,'state'),branches:[...new Set([...f.getAll('refs'),...(p.branches||[]).filter(x=>!branches.some(b=>b.b.id===x))])]};
   if(!payload.branches.length)throw Error('בחרו לפחות ענף אחד.');
  }else{
   const read=(el,k)=>el.querySelector('[name="'+k+'"]').value;
   payload={intro:val(f,'intro'),note:val(f,'note'),cross:f.getAll('cross'),rows:$$('.method-row').map(el=>({model:read(el,'model'),explain:read(el,'explain'),question:read(el,'question'),core:read(el,'core'),cells:[...el.querySelectorAll('.method-cell')].map(c=>({label:read(c,'label'),id:read(c,'id')}))}))};
  }
  const archived=admin&&f.has('archived');if(archived&&!resource?.archived&&!confirm('להסיר מהציבור? אפשר להשיב.'))return;
  const bid=branch?.id||chapter?.id||null;
  const r=await api('study/resource','PUT',{id:resource?.id||null,topicId:tid,kind,rank:Number(val(f,'rank')),archived,payload,expectedUpdatedAt:resource?.updatedAt||null});
  close();await loadStudyTree();select(tid,bid);toast('התוכן נשמר.');
  if(kind==='evidence'&&!archived)await openProof(r.id);
 });
}
function authorButton(uid,label,legacy=false){
 return uid&&!legacy?`<button type="button" class="author-link" data-author-id="${esc(uid)}">${esc(label)}</button>`:esc(label);
}
function replySections(replies){
 return replies.length?`<section class="author-replies"><h4>הערות ומענים (${replies.length})</h4>${replies.map(comment).join('')}</section>`:'';
}
function replyOnlyMessage(g){
 return `<article class="post ${g.userId===me?.id?'mine':''}" data-author-message="${esc(g.userId)}"><div class="posthead"><div class="author"><span class="avatar">${esc(g.name.slice(0,2))}</span><div><strong>${authorButton(g.userId,g.name,g.legacy)}</strong><small>הערות ומענים בענף</small></div></div></div>${replySections(g.replies)}${!g.legacy?privateLink(g.userId):''}</article>`;
}
let profileSerial=0;
async function authorProfile(uid){
 if(preview||!online){toast('דף המשתתף זמין באתר המחובר לשרת.');return}
 const serial=++profileSerial;
 try{
  const d=await api('community/author?id='+encodeURIComponent(uid));
  if(serial!==profileSerial)return;
  const available=d.topics.filter(t=>data.topics.some(x=>x.id===t.id));
  const selected=available.find(t=>t.id===topic?.id)||available[0];
  modal('כל דברי '+d.author.name,`<div class="profile-header"><span class="avatar">${esc(d.author.name.slice(0,2))}</span><div><h3>${esc(d.author.name)}</h3><p class="muted">${available.length} סוגיות שבהן פרסם דברים</p></div>${d.author.canMessage?privateLink(uid):''}${me&&!readerView?studyButton('watchAuthor','מעקב אחר הכותב'):''}</div><p>כל דבריו הפומביים של המשתתף, לפי סדר הסוגיות, לרבות עמדות, ראיות, מענים ותמציות. הודעות פרטיות וטיוטות אינן מוצגות כאן.</p>${available.length?`<label class="field">בחרו סוגיה<select id="authorTopic">${options(Object.fromEntries(available.map(t=>[t.id,t.title])),selected.id)}</select></label><div id="authorWorks"><p class="muted">טוען את דברי המשתתף…</p></div>`:'<p class="empty">טרם פרסם המשתתף דברים פומביים.</p>'}`);
  if($('#watchAuthor'))$('#watchAuthor').onclick=()=>itemWatch('author',uid,d.author.name);
  if(!selected)return;
  const selectEl=$('#authorTopic'),works=$('#authorWorks');
  let request=0;
  const load=async()=>{
   const token=++request,tid=selectEl.value;
   works.textContent='טוען את דברי המשתתף…';
   try{
    const t=await ensureTopic(tid);if(!t)return;
    const r=await api('study/compare?topicId='+encodeURIComponent(tid)+'&users='+encodeURIComponent(uid));
    if(!works.isConnected||token!==request||serial!==profileSerial)return;
    works.innerHTML=comparisonMarkup(t,r,[d.author]);
    works.querySelectorAll('[data-study-ref]').forEach(b=>b.onclick=()=>{const id=b.dataset.studyRef;if(!t.chapters.some(c=>c.id===id||c.branches.some(x=>x.id===id))){toast('הפריט אינו גלוי כעת.');return}close();select(tid,id)});
   }catch(e){if(works.isConnected&&token===request)works.textContent=e.message}
  };
  selectEl.onchange=load;await load();
 }catch(e){if(serial===profileSerial)toast(e.message)}
}
function paintProgress(){
 if(progressTopic!==topic?.id)return;
 $$('[data-branch-progress]').forEach(el=>{const p=progressMap.get(el.dataset.branchProgress);if(p)el.textContent=[p.writers?p.writers+' כותבים':'',p.evidence?p.evidence+' ראיות':'',p.unread?'נתחדש':p.visited?'נפתח':'',p.latest?'עדכון: '+fmt(p.latest):''].filter(Boolean).join(' · ')});
 $$('[data-chapter-progress]').forEach(el=>{const ps=[...progressMap.values()].filter(x=>x.chapterId===el.dataset.chapterProgress),unread=ps.filter(x=>x.unread).length,written=ps.filter(x=>x.writers>0).length;el.textContent=[written?written+' ענפים עם דברי לומדים':'',unread?unread+' ענפים שנתחדש בהם דבר':''].filter(Boolean).join(' · ')});
}
async function loadProgress(visited=null,readCursor=0){
 if(!online||preview||atAdmin||atHome||atLatest||!topic)return;
 const tid=topic.id,req=++progressRequest,uid=me?.id;
 try{
  const r=await api('study/progress?topicId='+encodeURIComponent(tid));
  if(req!==progressRequest||topic?.id!==tid||atHome||atAdmin||atLatest)return;
  progressMap=new Map(r.branches.map(p=>[p.id,p]));progressTopic=tid;paintProgress();
  if(visited&&branch?.id===visited&&uid&&uid===me?.id){
   const p=progressMap.get(visited);
   if(p){await api('study/visit','POST',{branchId:visited,cursor:Math.min(readCursor,p.cursor)});if(req===progressRequest&&topic.id===tid){p.seen=Math.max(p.seen,Math.min(readCursor,p.cursor));p.visited=true;p.unread=p.cursor>p.seen;paintProgress()}}
  }
 }catch{}
}
async function contentAudit(before=null){
 try{const r=await api('study/audit'+(before?'?before='+before:''));
 modal('יומן תוכן ומחיקות — לגבאים בלבד',`<p class="muted">פעולות עריכה של מנהלים, הסתרה, השבה ומחיקה.</p>${r.events.map(e=>`<details class="history"><summary>${esc(e.title)} · ${esc(studyEventLabel({type:e.entity_type,action:e.action}))} · ${esc(e.actor||'עורך')} · ${esc(fmt(e.created_at))}</summary>${historyDiff(e.before,e.after)}${e.action==='delete'?'<p>הפריט נמחק; נוסחים קודמים עשויים להישמר ביומן.</p>':''}</details>`).join('')||'<p>אין פעולות.</p>'}${r.more?studyButton('auditPrevious','קודמות'):''}`);
 if($('#auditPrevious'))$('#auditPrevious').onclick=()=>contentAudit(r.events.at(-1).id);
 }catch(e){toast(e.message)}
}
function reportLink(type,id,context=''){
 return id?`<button type="button" class="mini-btn report-link" data-report-type="${esc(type)}" data-report-id="${esc(id)}" data-report-context="${esc(context)}">דיווח לגבאי</button>`:'';
}
function reportContent(type,id,context=''){
 if(!gate())return;
 modal('הפניה לעיון הגבאי',`<p>הפנייה תוצג לגבאים בלבד. אין היא מוחקת או משנה את דברי הכותב. נא לציין מה טעון תיקון או מה אינו מתאים לכללי בית המדרש.</p><form id="reportForm" class="formgrid">${area('סיבת הפנייה','reason',context?context+'\n':'','required maxlength="2000" rows="5"')}${end('שליחה לגבאים')}</form>`);
 wire('#reportForm',async f=>{await api('study/report','POST',{type,id,reason:val(f,'reason')});close();toast('הפנייה התקבלה ותוצג לגבאים בלבד.')});
}
async function adminReports(status='open',offset=0){
 if(!canAdmin()||!me.emailVerified)return;
 try{
  const r=await api('study/reports?status='+status+'&offset='+offset);
  modal('פניות לעיון הגבאים',`<label class="field">הצגה<select id="reportFilter">${options({open:'ממתינות לטיפול',closed:'טופלו',all:'כל הפניות'},status)}</select></label><p class="muted">זהות הפונה והנימוקים גלויים לגבאים בלבד.</p>${r.reports.map(x=>`<article class="adminitem"><b>${esc(x.entity_type==='site'?'הערה על האתר':x.title)}</b> · ${esc(x.reporter)}<small> · ${esc(fmt(x.created_at))} · ${x.status==='open'?'ממתינה':'טופלה'}</small><p class="study-text">${esc(x.reason)}</p>${x.assignee?`<p class="muted">בטיפול: ${esc(x.assignee)}</p>`:''}${x.review_note?`<p class="muted">הערת גבאי: ${esc(x.review_note)}</p>`:''}<div class="study-buttons">${x.entity_type==='site'?'':`<button class="mini-btn" data-report-open="${esc(x.id)}">פתיחת הפריט</button>`}<button class="mini-btn" data-report-assign="${esc(x.id)}">העברה לגבאי</button><button class="btn outline small" data-report-review="${esc(x.id)}">${x.status==='open'?'סימון כטופלה':'פתיחה מחדש'}</button></div></article>`).join('')||'<p class="empty">אין פניות במצב זה.</p>'}<div class="study-buttons">${offset?studyButton('reportPrev','קודמות'):''}${r.more?studyButton('reportNext','נוספות'):''}</div>`);
  $('#reportFilter').onchange=e=>adminReports(e.target.value);
  if($('#reportPrev'))$('#reportPrev').onclick=()=>adminReports(status,Math.max(0,offset-100));if($('#reportNext'))$('#reportNext').onclick=()=>adminReports(status,offset+100);
  $$('[data-report-open]').forEach(b=>b.onclick=async()=>{const x=r.reports.find(y=>y.id===b.dataset.reportOpen);if(!x)return;close();if(!await select(x.topic_id,x.node_id===x.topic_id?null:x.node_id))return;if(x.entity_type==='resource')openProof(x.entity_id);else if(x.entity_type!=='node')studyHistory(x.entity_type,x.entity_id)});
  $$('[data-report-assign]').forEach(b=>b.onclick=()=>{const x=r.reports.find(y=>y.id===b.dataset.reportAssign);modal('העברת פנייה לגבאי',`<form id="assignReportForm" class="formgrid">${sel('גבאי מטפל','userId',{'':'ללא שיוך',...Object.fromEntries(r.admins.map(u=>[u.id,u.name]))},x.assigned_to||'')}${end('שמירת השיוך')}</form>`);wire('#assignReportForm',async f=>{await api('study/report-assign','PUT',{id:x.id,userId:val(f,'userId')||null,expectedUpdatedAt:x.updated_at});adminReports(status,offset)})});
  $$('[data-report-review]').forEach(b=>b.onclick=()=>{const x=r.reports.find(y=>y.id===b.dataset.reportReview);modal('טיפול בפנייה',`<form id="reviewReportForm" class="formgrid">${area('הערת הגבאי (רשות)','note',x.review_note||'','maxlength="2000"')}${end(x.status==='open'?'סימון כטופלה':'פתיחה מחדש')}</form>`);wire('#reviewReportForm',async f=>{await api('study/report-review','PUT',{id:x.id,status:x.status==='open'?'closed':'open',note:val(f,'note'),expectedUpdatedAt:x.updated_at});adminReports(status,offset)})});
 }catch(e){toast(e.message)}
}
async function adminMail(){
 if(!canAdmin()||!me.emailVerified)return;
 try{
  const r=await api('admin/mail');
  modal('תור הודעות הדואר',`<p>${r.total} הודעות בתור · ${r.failed} נכשלו לאחר כל הניסיונות. קבלת הודעה בתיבה עצמה תלויה בספק הדואר.</p><div>${r.items.map(x=>`<article class="adminitem"><b>${esc(x.subject)}</b><p class="study-text">לכתובת: ${esc(x.recipient)}</p><small>${x.attempts>=8?'נכשלו כל הניסיונות':'ממתינה לשליחה'} · ניסיונות: ${x.attempts} · ${esc(fmt(new Date(x.next_attempt_at*1000)))}</small>${x.attempts>=8?`<button class="btn small outline" data-retry-mail="${esc(x.id)}">ניסיון חוזר</button>`:''}</article>`).join('')||'<p class="empty">אין הודעות ממתינות.</p>'}</div>${r.more?'<p class="muted">מוצגות עד 100 הודעות.</p>':''}<button class="btn outline" id="mailRefresh">רענון</button>`);
  $('#mailRefresh').onclick=adminMail;
  $$('[data-retry-mail]').forEach(b=>b.onclick=async()=>{try{await api('admin/mail-retry','POST',{id:b.dataset.retryMail});toast('ההודעה הוחזרה לתור השליחה.');await adminMail()}catch(e){toast(e.message)}});
 }catch(e){toast(e.message)}
}
function privateLink(uid){
 return me?.status==='approved'&&me.emailVerified&&uid&&uid!==me.id?`<button type="button" class="mini-btn" data-private-user="${esc(uid)}">הודעה פרטית</button>`:'';
}
function renderPrivateBadge(){
 const b=$('#privateMessages');if(!b)return;
 b.hidden=!(me?.status==='approved'&&me.emailVerified&&!booting);
 b.setAttribute('aria-label','הודעות פרטיות'+(privateCount?' — '+privateCount+' שלא נקראו':''));
 b.title=b.getAttribute('aria-label');
 const count=$('#privateUnread');count.hidden=!privateCount;count.textContent=privateCount>99?'99+':String(privateCount);
}
async function updatePrivateBadge(){
 const uid=me?.id;
 if(!uid||!online||preview||me.status!=='approved'||!me.emailVerified)return;
 try{const r=await api('private/unread');if(me?.id===uid){privateCount=r.unread;renderPrivateBadge()}}catch{}
}
async function privateInbox(before=null){
 if(!gate())return;
 const uid=me.id,gen=++privateGeneration;
 try{
  const r=await api('private/inbox'+(before?'?before='+before:''));
  if(uid!==me?.id||gen!==privateGeneration)return;
  privateCount=r.unread;renderPrivateBadge();
  modal('הודעות פרטיות',`<p class="muted">כאן תוכלו לפנות למשתתפים אחרים ולהשיב להם. ההודעות אינן חלק מהדיון הציבורי.</p><div class="study-buttons"><button class="btn" id="privateCompose">＋ הודעה חדשה</button><button class="btn outline" id="privateRefresh">רענון</button></div><div class="private-list">${r.conversations.map(c=>`<button class="private-conversation" data-private-user="${esc(c.userId)}"><div class="private-conversation-title"><strong>${esc(c.name)}</strong><small>${esc(fmt(c.createdAt))}</small>${c.unread?`<span class="private-pill">${c.unread} חדשות</span>`:''}</div><p>${c.mine?'אני: ':''}${esc(c.excerpt)}</p></button>`).join('')||'<p class="empty">אין עדיין שיחות. לחצו על ״הודעה חדשה״.</p>'}</div><div class="study-buttons">${before?studyButton('privateFirst','שיחות אחרונות'):''}${r.more?studyButton('privateMore','שיחות קודמות'):''}</div>`);
  $('#privateCompose').onclick=privateContacts;$('#privateRefresh').onclick=()=>privateInbox();
  if($('#privateFirst'))$('#privateFirst').onclick=()=>privateInbox();
  if($('#privateMore'))$('#privateMore').onclick=()=>privateInbox(r.conversations.at(-1).latest);
 }catch(e){if(uid===me?.id&&gen===privateGeneration)toast(e.message)}
}
async function privateContacts(){
 if(!gate())return;
 const uid=me.id,gen=++privateGeneration;let serial=0,timer;
 modal('הודעה פרטית חדשה',`<p>בחרו משתתף לפי כינויו. אפשר לחפש שתי תיבות ויותר.</p><div class="formgrid">${field('חיפוש כינוי','privateContactQuery','search','','maxlength="80" autocomplete="off" placeholder="שם המשתתף"')}</div><div id="privateContactResults"><p class="muted">טוען משתתפים…</p></div><button class="btn outline" id="privateBack">חזרה להודעות</button>`);
 const out=$('#privateContactResults'),input=$('[name=privateContactQuery]');
 const load=async()=>{
  const token=++serial,search=input.value.trim();
  try{const r=await api('private/contacts?q='+encodeURIComponent(search));if(gen!==privateGeneration||uid!==me?.id||token!==serial||!out.isConnected)return;out.innerHTML=r.contacts.map(c=>`<button class="private-conversation" data-private-user="${esc(c.id)}"><strong>${esc(c.name)}</strong><span>כתיבת הודעה ←</span></button>`).join('')+(r.more?'<p class="muted">מוצגים 100 משתתפים. צמצמו את החיפוש.</p>':'')||'<p class="empty">לא נמצא משתתף מתאים.</p>'}catch(e){if(out.isConnected)out.textContent=e.message}
 };
 input.oninput=()=>{clearTimeout(timer);timer=setTimeout(load,250)};$('#privateBack').onclick=()=>privateInbox();await load();
}
async function privateThread(peerId,before=null){
 if(!gate())return;
 const uid=me.id,gen=++privateGeneration;
 try{
  const r=await api('private/thread?userId='+encodeURIComponent(peerId)+(before?'&before='+before:''));
  if(uid!==me?.id||gen!==privateGeneration)return;
  modal('שיחה פרטית עם '+r.peer.name,`<div class="study-buttons"><button class="btn outline" id="privateBack">כל ההודעות</button><button class="btn outline" id="privateRefresh">רענון</button><button class="mini-btn" id="privateBlock">${r.blockedByMe?'ביטול חסימה':'חסימת פניות'}</button></div>${r.more?`<button class="btn outline full" id="privateOlder">הודעות קודמות</button>`:''}${before?'<button class="btn outline full" id="privateRecent">הודעות אחרונות</button>':''}<div class="private-thread" id="privateThread">${r.messages.map(m=>`<article class="private-message ${m.mine?'outgoing':'incoming'}"><div class="private-message-meta"><b>${m.mine?'אני':esc(r.peer.name)}</b><small>${esc(fmt(m.createdAt))}</small></div><p class="study-text">${esc(m.body)}</p></article>`).join('')||'<p class="empty">טרם נשלחו הודעות.</p>'}</div>${r.canSend?`<form id="privateSendForm" class="formgrid">${area('כתיבת הודעה / תשובה','body','','required maxlength="6000" rows="4" placeholder="תוכן ההודעה הפרטית"')}${end('שליחה')}</form>`:'<p class="pending">לא ניתן לשלוח הודעות בשיחה זו כעת.</p>'}`);
  $('#privateBack').onclick=()=>privateInbox();$('#privateRefresh').onclick=()=>privateThread(peerId,before);
  if($('#privateOlder'))$('#privateOlder').onclick=()=>privateThread(peerId,r.messages[0].id);
  if($('#privateRecent'))$('#privateRecent').onclick=()=>privateThread(peerId);
  $('#privateBlock').onclick=async()=>{if(!confirm(r.blockedByMe?'לאפשר שוב פניות?':'לחסום שליחת הודעות ביניכם?'))return;try{await api('private/block','PUT',{userId:peerId,blocked:!r.blockedByMe});privateThread(peerId,before)}catch(e){toast(e.message)}};
  if($('#privateSendForm'))wire('#privateSendForm',async f=>{await api('private/send','POST',{userId:peerId,body:val(f,'body')});if(gen===privateGeneration&&me?.id===uid){toast('ההודעה נשלחה.');await privateThread(peerId)}});
  const box=$('#privateThread');if(!before)box.scrollTop=box.scrollHeight;
  if(r.messages.length){try{const read=await api('private/read','POST',{userId:peerId,through:r.messages.at(-1).id});if(uid===me?.id){privateCount=read.unread;renderPrivateBadge()}}catch{}}
 }catch(e){if(uid===me?.id&&gen===privateGeneration)toast(e.message)}
}
$('#latestShortcut').onclick=()=>latestResume?latestStudy(null,latestResume.unread,latestResume.filters,latestResume):latestStudy();
$('#adminAccessButton').onclick=()=>openAdminPage();$('#readerViewEnd').onclick=()=>toggleReaderView(false);$('#cleanReading').onclick=()=>{const on=document.body.classList.toggle('clean-reading');$('#cleanReading').textContent=on?'סיום לימוד נקי':'לימוד נקי';};
$('#privateMessages').onclick=()=>privateInbox();
document.addEventListener('click',async e=>{
 const clearSummary=e.target.closest('[data-clear-summary]');if(clearSummary){e.preventDefault();clearNodeContent(clearSummary.dataset.clearSummary,true);return}
 const clearNode=e.target.closest('[data-clear-node]');if(clearNode){e.preventDefault();clearNodeContent(clearNode.dataset.clearNode);return}
 const internal=e.target.closest('a.study-reference');if(internal&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){e.preventDefault();const u=new URL(internal.href);if(u.origin===location.origin&&u.pathname===location.pathname){close();history.pushState(null,'',u.hash);fromHash()}return}
 const sourceLink=e.target.closest('[data-resource-link]');if(sourceLink){e.preventDefault();const r=studyResources.find(x=>x.id===sourceLink.dataset.resourceLink);if(!r){toast('המקור אינו גלוי.');return}const bid=r.payload.branches.includes(branch?.id)?branch.id:r.payload.branches.find(id=>flat(topic).some(x=>x.b.id===id))||'';const link=location.origin+location.pathname+'#'+r.topicId+'/'+bid+'/resource/'+r.id;try{await navigator.clipboard.writeText(link);toast('הקישור למקור הועתק.')}catch{modal('קישור למקור',`<input readonly value="${esc(link)}">`)}return}
 const derive=e.target.closest('[data-derive-id]');if(derive){e.preventDefault();const d=derive.dataset,bid=d.deriveBranch;if(!bid||!flat(topic).some(x=>x.b.id===bid)){toast('הענף המקורי אינו גלוי.');return}const tail=d.deriveType==='proof'?d.deriveResource:d.deriveUser;const link=location.origin+location.pathname+'#'+topic.id+'/'+bid+'/'+d.deriveType+'/'+d.deriveId+'/'+tail;quickStructure('branch',null,{branchId:bid,title:'מקור השאלה — דברי '+d.deriveAuthor,url:link});return}
 const copy=e.target.closest('[data-copy-id]');
 if(copy){e.preventDefault();const root=copy.closest('[data-content-id]'),d=copy.dataset;
  const chosen=window.getSelection(),selection=chosen?.toString().trim();
  const text=selection&&root?.contains(chosen.anchorNode)&&root?.contains(chosen.focusNode)?selection:[...(root||copy.closest('article')||copy.parentElement).querySelectorAll('[data-quote-body],p.study-text')].filter(x=>(!root||x.closest('[data-content-id]')===root)).map(x=>x.textContent).join('\n');
  const bid=d.copyBranch||branch?.id||'',tail=d.copyType==='proof'?d.copyResource:d.copyUser,link=location.origin+location.pathname+'#'+topic.id+'/'+bid+'/'+d.copyType+'/'+d.copyId+'/'+tail;
  try{await navigator.clipboard.writeText(text+'\n— '+d.copyAuthor+' · '+topic.title+' · '+(bid?branchName(bid):'')+'\n'+link);toast('הועתק בצירוף שם הכותב וקישור.')}catch{modal('העתקת הדברים',`<textarea readonly rows="9" style="width:100%">${esc(text+'\n— '+d.copyAuthor+'\n'+link)}</textarea>`)}return
 }
 const report=e.target.closest('[data-report-id]');if(report){e.preventDefault();reportContent(report.dataset.reportType,report.dataset.reportId,report.dataset.reportContext);return}const a=e.target.closest('[data-author-id]');if(a){e.preventDefault();authorProfile(a.dataset.authorId);return}const b=e.target.closest('[data-private-user]');if(b){e.preventDefault();privateThread(b.dataset.privateUser)}});
$('#modal').addEventListener('close',()=>{privateGeneration++;profileSerial++;flushWritingDrafts()});
window.addEventListener('beforeunload',e=>{if([...activeDrafts].some(x=>x.dirty())){e.preventDefault();e.returnValue=''}});
notice('טוען את בית המדרש…');label();
(async()=>{try{await refreshMe();await loadStudyTree();}finally{booting=false;fromHash();label();if(preview)notice('תוכן בית המדרש זמין באתר המחובר לשרת.');updateStudyBadge()}})().catch(e=>{notice('אירעה תקלה בטעינת האתר. נסו לרענן את הדף.');console.error(e)});
setInterval(()=>{if(!document.hidden){updateStudyBadge();updatePrivateBadge();updateAdminBadge()}},30000);

async function showSourceLibrary(){
 modal('ספריית המקורות','<form id="librarySearch" class="formgrid"><label>שם הספר<input name="query" maxlength="100"></label><button class="btn" type="submit">חיפוש</button></form><div id="libraryResults" aria-live="polite"></div>');
 const form=document.querySelector('#librarySearch'),results=document.querySelector('#libraryResults');
 let seq=0;
 const search=async()=>{const generation=++seq;results.textContent='טוען…';try{
 const data=await api('source-library?q='+encodeURIComponent(form.elements.query.value));
 if(generation!==seq||!results.isConnected)return;
 results.replaceChildren();
 if(!data.active){results.textContent='הספרייה טרם הופעלה.';return;}
 for(const book of data.books){const link=document.createElement('a');link.href='#';link.className='torah-reference';link.dataset.torahRef=book.ref;link.textContent=book.title;const p=document.createElement('p');p.append(link);results.append(p);}
 if(!data.books.length)results.textContent='לא נמצאו ספרים.';
 if(data.more){const p=document.createElement('p');p.textContent='מוצגות 50 תוצאות. יש לצמצם את החיפוש.';results.append(p);}
 }catch(e){if(generation===seq)results.textContent=e.message}};
 form.onsubmit=e=>{e.preventDefault();search()};search();
}
document.addEventListener('DOMContentLoaded',async()=>{
 const button=document.querySelector('#sourceLibrary');if(!button)return;
 try{const result=await api('source-library?q=');if(result.active){button.hidden=false;button.onclick=showSourceLibrary;}}catch{}
});

})();
