(()=>{'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], data=JSON.parse($('#catalog').textContent), preview=location.protocol==='file:'||document.documentElement.dataset.preview==='true';
let booting=true,branchLoaded=false;
let topic=data.topics[0], branch=null, chapter=null, me=null, online=false, ownerReady=false, live={positions:[],comments:[],editorial:null}, seq=0, target=null, draft='', opened=new Set(), timer;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=x=>String(x??'').toLowerCase().replace(/[\u0591-\u05c7"'״׳]/g,'').trim(), flat=t=>t.chapters.flatMap(c=>c.branches.map(b=>({c,b}))), lines=x=>String(x??'').split(/\n+/).map(y=>y.trim()).filter(Boolean), fmt=x=>{try{return new Intl.DateTimeFormat('he-IL',{dateStyle:'medium',timeStyle:'short'}).format(new Date(x))}catch{return ''}};
const name=p=>p.name||data.legacyUsers.find(u=>u.id===p.userId)?.name||'דוגמה', status={open:'בבירור',disputed:'במחלוקת',agreed:'סוכם',partial:'נענה חלקית',withdrawn:'נמשך'};
function url(x){try{const u=new URL(x);return /^https?:$/.test(u.protocol)?u.href:null}catch{return null}}
function src(s){const m=String(s).match(/https?:\/\/[^\s]+/),u=m&&url(m[0]);return u?`${esc(String(s).replace(m[0],''))} <a href="${esc(u)}" target="_blank" rel="noopener noreferrer">פתיחת מקור ↗</a>`:esc(s)}
function toast(s){clearTimeout(timer);$('#toast').hidden=false;$('#toast').textContent=s;timer=setTimeout(()=>$('#toast').hidden=true,4800)}
function notice(s){$('#systemNotice').textContent=s;$('#systemNotice').hidden=!s}
async function api(path,method='GET',body){if(preview)throw Error('תצוגה מקומית בלבד');let r;try{r=await fetch('/api/'+path,{method,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined})}catch{throw Error('אין חיבור לשרת; הפעולה לא נשמרה.')}let j;try{j=await r.json()}catch{throw Error('השרת טרם הוגדר.')}if(!r.ok)throw Error(j.error||'הפעולה נכשלה.');return j}
function modal(t,h){$('#modalTitle').textContent=t;$('#modalBody').innerHTML=h;if(!$('#modal').open)$('#modal').showModal()}
function close(){if($('#modal').open)$('#modal').close()}
const field=(label,k,type='text',v='',attrs='')=>`<label class="field">${esc(label)}<input name="${k}" type="${type}" value="${esc(v)}" ${attrs}></label>`, area=(label,k,v='',attrs='')=>`<label class="field">${esc(label)}<textarea name="${k}" ${attrs}>${esc(v)}</textarea></label>`, options=(o,v)=>Object.entries(o).map(([k,l])=>`<option value="${k}" ${v===k?'selected':''}>${esc(l)}</option>`).join(''), sel=(label,k,o,v)=>`<label class="field">${esc(label)}<select name="${k}">${options(o,v)}</select></label>`, end=(s='שמירה')=>`<div class="formerror" role="alert"></div><button class="btn" type="submit">${esc(s)}</button>`, val=(f,k)=>String(f.get(k)||'');
function wire(id,fn){const f=$(id);f.onsubmit=async ev=>{ev.preventDefault();if(!f.reportValidity())return;const b=f.querySelector('[type=submit]'),error=f.querySelector('.formerror');b.disabled=true;if(error)error.textContent='';try{await fn(new FormData(f))}catch(e){if(error)error.textContent=e.message;else toast(e.message)}finally{b.disabled=false}}}
function gate(){if(preview){modal('תצוגה מקומית בלבד','<p>הדף פתוח לעיון. הרשמה, חשבונות ותגובות משותפות מופעלים לאחר פריסת השרת ב־Cloudflare.</p>');return false}if(!online){toast('שרת הרישום אינו זמין.');return false}if(!me){auth('register');return false}if(!me.emailVerified){account();return false}if(me.status!=='approved'){modal('ממתין לאישור בעל האתר','<p>ההרשמה התקבלה. בעל האתר (העורך הראשי) יאשר את חשבונכם. עד האישור ניתן לקרוא בלבד.</p><button id="refreshApproval" class="btn">בדיקת מצב האישור</button>');$('#refreshApproval').onclick=async()=>{await refreshMe();close();render();await refresh();if(me?.status==='approved')toast('החשבון אושר; כעת ניתן לפרסם.');else account()};return false}return true}
function label(){const a=$('#account');a.disabled=booting;a.textContent=booting?'טוען…':me?me.name+(me.status==='pending'?' · ממתין':''):'כניסה והרשמה'}
function select(tid,bid=null,hash=true){topic=data.topics.find(t=>t.id===tid)||data.topics[0];const f=flat(topic).find(x=>x.b.id===bid);branch=f?.b||null;chapter=f?.c||null;branchLoaded=!online||!branch;if(chapter)opened.add(chapter.id);seq++;live={positions:[],comments:[],editorial:null};target=null;draft='';if(hash)history.pushState(null,'','#'+topic.id+(branch?'/'+branch.id:''));document.body.classList.remove('navopen');render();if(hash)scrollTo(0,0);if(branch)refresh()}
function fromHash(){const [t,b]=location.hash.slice(1).split('/');if(['verify-email','reset-password'].includes(t)){select(data.topics[0].id,null,false);emailAction(t,b);return}select(t,b,false)}
function render(){label();topics();sidebar();main();rail()}
function topics(){$('#topics').innerHTML=data.topics.map((t,i)=>`<button class="topic ${t.id===topic.id?'active':''}" data-topic="${t.id}"><span class="num">${i?'ב׳':'א׳'}</span><span><b>${esc(t.title)}</b><small>${t.chapters.length} פרקים · ${flat(t).length} ענפים${t.legacyDemo?' · התוכן המקורי נשמר':''}</small></span><span class="arrow">‹</span></button>`).join('');$$('[data-topic]').forEach(b=>b.onclick=()=>select(b.dataset.topic))}
function sidebar(){$('#sidebar').innerHTML=`<div class="kicker">מפת הסוגיה</div><h2>${esc(topic.title)}</h2><input class="sidefilter" id="filter" placeholder="סינון ענפים…" aria-label="סינון ענפים"><button id="overview" class="btn outline full">סקירת הסוגיה</button><div id="chapters"></div><div class="sidebottom"><button class="btn outline" id="suggest">＋ הצעת ענף / מקור</button><button class="btn outline" id="export">ייצוא מפת הסוגיה</button>${me?.role==='admin'?'<button id="adminSide" class="btn light">ניהול העורך</button>':''}</div>`;
function nav(q=''){const n=norm(q);$('#chapters').innerHTML=topic.chapters.map(c=>{const bs=c.branches.filter(b=>!n||norm([c.title,b.title,b.summary,...(b.references||[]).map(r=>r.title),...evidenceFor(b).flatMap(e=>[e.title,e.source])].join(' ')).includes(n));return bs.length?`<details class="navchapter ${c.secondary?'secondary-chapter':''}" data-c="${c.id}" ${n||opened.has(c.id)||chapter?.id===c.id?'open':''}><summary>${esc(c.title)} (${bs.length})</summary><div class="branchlist">${bs.map(b=>`<button data-b="${b.id}" class="branchbtn ${b.id===branch?.id?'active':''}"><span class="dot"></span>${esc(b.title)}</button>`).join('')}</div></details>`:''}).join('')||'<p class="muted">אין תוצאות.</p>';$$('[data-b]').forEach(b=>b.onclick=()=>select(topic.id,b.dataset.b));$$('[data-c]').forEach(d=>d.ontoggle=()=>d.open?opened.add(d.dataset.c):opened.delete(d.dataset.c))}nav();$('#filter').oninput=e=>nav(e.target.value);$('#overview').onclick=()=>select(topic.id);$('#suggest').onclick=proposal;$('#export').onclick=()=>download(topic.id+'.json',topic);if($('#adminSide'))$('#adminSide').onclick=admin}
function rail(){$('#rail').innerHTML=`<div class="paper"><h3>מפת הלימוד</h3><div class="stat"><span>פרקים</span><b>${topic.chapters.length}</b></div><div class="stat"><span>ענפים</span><b>${flat(topic).length}</b></div>${branch?`<div class="stat"><span>מראי מקומות</span><b>${branch.references?.length||0}</b></div><div class="stat"><span>עמדות חיות</span><b>${live.positions.filter(p=>!p.hidden).length}</b></div>`:''}<button id="railJoin" class="btn light">${me?'השתתפות בדיון':'הצטרפות לבית המדרש'}</button></div><div class="paper"><h3>עיון מסודר</h3><p>עיקר הלימוד: לשון הגמרא והפוסקים, ראיות ודחיות, ומנהגי ישראל. טענה אחת בכל ענף; גרסאות קודמות נשמרות.</p><button id="railHelp" class="btn outline">כללי הדיון</button></div><div class="paper"><h3>הערת עריכה</h3><p>מראי המקומות והטענות הם פתיחה לעיון ולא פסק הלכה. אין לייחס עמדה לפוסק בלא עיון בלשונו.</p></div>`;$('#railJoin').onclick=()=>branch?position():me?select(topic.id,flat(topic)[0]?.b.id||null):auth('register');$('#railHelp').onclick=guide}
function timeline(){return `<div class="timelinechart"><div class="chartlabel">שיטת הגאונים — חשבון סכמטי</div><div class="bar"><span class="doubt g1">ספק</span><span class="night g2">לילה</span></div><div class="barcaption"><span>שקיעה · 0</span><span>72 דקות</span></div><div class="chartlabel">רבנו תם — שתי שקיעות</div><div class="bar"><span class="day r1">יום · 58.5</span><span class="doubt r2">ספק</span></div><div class="barcaption"><span>שקיעה ראשונה · 0</span><span>לילה · 72</span></div><p class="muted">המחשה בלבד בהנחת מיל 18 דקות ושעות שוות; אינה קביעה למעשה, ואינה כל פירושי השיטות.</p><table class="calc-table"><thead><tr><th>מיל בדקות</th><th>¾ מיל</th><th>3¼ מיל</th><th>4 מיל</th></tr></thead><tbody>${[18,22.5,24].map(x=>`<tr><td>${x}</td><td>${x*.75}</td><td>${x*3.25}</td><td>${x*4}</td></tr>`).join('')}</tbody></table></div>`}
function sideNames(b){return b?.sides||{pro:topic.legacyDemo?'הצד המחייב':'צד א׳',con:topic.legacyDemo?'הצד השולל':'צד ב׳',other:'צד נוסף / בירור ביניים'}}
function branchName(id){return flat(topic).find(x=>x.b.id===id)?.b.shortTitle||'ענף שאינו גלוי'}
function comparison(){const c=topic.comparison;if(!c)return '';return `<section class="section paper comparison"><div class="kicker">שורש המחלוקת · עיקר הסוגיה</div><h2>מה היא שיטת רבנו תם?</h2><p>${esc(c.intro)}</p><div class="distinction"><div><b>ר״ת מול הגאונים</b><small>האם תחילת ביה״ש בשקיעה הנראית או מאוחר ממנה?</small></div><div><b>בירור ר״ת גופא</b><small>האם קובע זמן, מצב החמה או ראיית כוכבים? כיצד מודדים את תחילת הספק?</small></div></div><div class="modelgrid">${c.rows.map((r,i)=>`<article class="modelcard model-${esc(r.key)}"><div class="modelhead"><span class="modelnum">${i+1}</span><h3>${esc(r.model)}</h3></div><p>${esc(r.explain)}</p><p class="modelquestion">${esc(r.question)}</p><button class="btn outline full" data-jump="${esc(r.core)}">הגדרת השיטה ←</button><div class="evidencelinks">${r.cells.map(x=>`<button data-jump="${esc(x.id)}"><span>${esc(x.label)}</span><span aria-hidden="true">‹</span></button>`).join('')}</div></article>`).join('')}</div><p class="editor-note">${esc(c.note)}</p><h3 class="crossheading">בירורים החוצים את כל השיטות</h3><div class="crosslinks">${c.cross.map(id=>`<button class="linkbtn" data-jump="${esc(id)}">${esc(branchName(id))} ←</button>`).join('')}</div></section>`}
function calcTable(){return `<section class="section paper"><div class="kicker">השוואה חשבונית · לא לוח הלכה</div><h2>מבחן המציאות: מה מנבאת כל דרך?</h2><p class="muted">בחרו קו רוחב ושיעור מיל. החשבון משתמש בזווית מרכז חמה של ‎−0.833° לשקיעה מישורית, ובנטיית חמה אידיאלית 0° או ±23.44°. ללא תחזית של ראיית כוכבים; היא טעונה תצפית.</p><div class="calc-controls"><label class="field">קו רוחב<select id="calcLat"><option value="31.78">ירושלים · 31.78°</option><option value="33.3">בבל (בגדאד בקירוב) · 33.3°</option><option value="40.71">ניו יורק · 40.71°</option><option value="51.5">לונדון · 51.5°</option><option value="54.69">וילנה · 54.69°</option></select></label><label class="field">שיעור מיל (דקות)<select id="calcMil"><option>18</option><option>22.5</option><option>24</option></select></label><label class="field">זווית מרכז החמה מתחת לאופק<select id="calcAngle"><option value="16.1">16.1°</option><option value="16">16°</option><option value="18">18°</option></select></label></div><div class="tablewrap"><table class="calc-table comparetable"><thead><tr><th>עונה</th><th>שוות</th><th>זמניות*</th><th>מעלות</th><th>צאה״כ הנראה</th></tr></thead><tbody id="calcBody"></tbody></table></div><p class="editor-note">כל הזמנים בדקות לאחר השקיעה, מעוגלים. *זמניות כאן: ד׳ מיל כפול יחס יום נץ–שקיעה ל־12 שעות; זו דוגמת יישום אחת בלבד. ״לא מגיע״: אין מעבר בזווית המבוקשת באותו לילה. 16.1° אינו שווה תמיד ל־72 דקות ואינו קביעה של זמן כוכבים. <a href="https://aa.usno.navy.mil/faq/RST_defs" target="_blank" rel="noopener noreferrer">הגדרות אסטרונומיות (USNO)</a>.</p></section>`}
function wireCalc(){const lat=$('#calcLat'),mil=$('#calcMil'),ang=$('#calcAngle');if(!lat)return;const rad=x=>x*Math.PI/180, deg=x=>x*180/Math.PI, h=(phi,dec,alt)=>{const q=(Math.sin(rad(alt))-Math.sin(rad(phi))*Math.sin(rad(dec)))/(Math.cos(rad(phi))*Math.cos(rad(dec)));return q<-1||q>1?null:deg(Math.acos(q))};function update(){const phi=Number(lat.value),m=Number(mil.value),a=Number(ang.value);$('#calcBody').innerHTML=[['חורף',-23.44],['יום השוויון',0],['קיץ',23.44]].map(([label,dec])=>{const hs=h(phi,dec,-0.8333),ha=h(phi,dec,-a),fixed=4*m,seasonal=hs===null?null:fixed*(hs*8/720),angular=hs===null||ha===null?null:(ha-hs)*4;const f=x=>x===null?'לא מגיע':Math.round(x);return `<tr><th>${label}</th><td>${f(fixed)}</td><td>${f(seasonal)}</td><td>${f(angular)}</td><td class="muted">טעון תצפית</td></tr>`}).join('')}[lat,mil,ang].forEach(x=>x.onchange=update);update()}
function evidenceFor(b){return (topic.evidence||[]).filter(e=>e.branches?.includes(b.id))}
function evidenceCard(e,showBranches=false){return `<article class="evcard"><div class="evheader"><span class="evnum">${esc(e.id.slice(2))}</span><div><small>${esc(e.category)}</small><h3>${esc(e.title)}</h3></div></div><div class="evsource"><b>מראי מקומות:</b> ${esc(e.source)}<small>${esc(e.state)}</small></div><div class="evpair"><div><b>צד הראיה</b><p>${esc(e.claim)}</p></div><div><b>מה יש לדחות או לברר</b><p>${esc(e.reply)}</p></div></div>${showBranches?`<div class="crosslinks">${e.branches.map(id=>`<button class="linkbtn" data-jump="${esc(id)}">${esc(branchName(id))} ←</button>`).join('')}</div>`:''}</article>`}
function evidenceIndex(){if(!topic.evidence?.length)return '';const cats=[...new Set(topic.evidence.map(e=>e.category))];return `<section class="section paper evidence-index"><div class="kicker">מפתח הראיות · לב בית המדרש</div><div class="sectiontitle"><h2>סוגיות, פוסקים ומנהגי ישראל</h2><span class="tag green">${topic.evidence.length} כרטיסי בירור</span></div><p>כל כרטיס מביא את המקור הנידון, מה שמבקשים להוכיח ממנו, ומה יש להשיב או לבדוק. לחצו לפתיחת המקורות והענפים. יש לאמת את הייחוסים במקורות הראשוניים.</p><div class="evcategories">${cats.map(c=>{const es=topic.evidence.filter(e=>e.category===c);return `<details class="evgroup"><summary><span>${esc(c)}</span><span class="tag">${es.length}</span></summary>${es.map(e=>evidenceCard(e,true)).join('')}</details>`}).join('')}</div></section>`}
function branchForum(b){const es=evidenceFor(b);return es.length?`<section class="section paper evidence-section"><div class="kicker">גוף הסוגיה · ראיות ודחיות</div><div class="sectiontitle"><h2>בירור המקורות</h2><span class="tag green">${es.length} כרטיסים</span></div><p class="muted">הצגת צדדי הראיה והשאלות לבירור. יש לבדוק את מראי המקומות בפנים לפני ייחוס ודאי לפוסק.</p>${es.map(e=>evidenceCard(e)).join('')}</section>`:''}
function overview(){$('#main').innerHTML=`<section class="hero paper"><div class="kicker">בית מדרש פתוח לעיון</div><h1>${esc(topic.title)}</h1><p>${esc(topic.intro)}</p><div class="heroactions"><button id="start" class="btn">לתחילת הסוגיה</button><button id="join" class="btn outline">${me?'הצעת ענף חדש':'הרשמה להשתתפות'}</button></div><div class="tagrow"><span class="tag green">${topic.chapters.length} פרקים</span><span class="tag">${flat(topic).length} ענפים</span><span class="tag">קריאה פתוחה לכולם</span></div></section>${topic.legacyDemo?'<section class="section paper"><div class="pending">תוכן התכלת המקורי נשמר; שמות הכותבים ועמדות ההדגמה אינם חשבונות אמיתיים.</div></section>':`${comparison()}${evidenceIndex()}${topic.id==='bein-hashmashot'?calcTable()+'<section class="section paper"><h2>תרשים היסוד — בהנחת שעות שוות בלבד</h2>'+timeline()+'</section>':''}`}<section class="section paper"><div class="sectiontitle"><h2>מפת העניינים</h2><span class="tag">${flat(topic).length} ענפים</span></div><div class="tocgrid">${topic.chapters.map(c=>`<div class="toc ${c.secondary?'toc-secondary':''}"><b>${esc(c.title)}</b><small>${c.branches.length} ענפים · ${esc(c.branches.slice(0,3).map(b=>b.shortTitle).join(' · '))}</small><button data-first="${c.branches[0]?.id||''}" class="linkbtn" ${c.branches.length?'':'disabled'}>לפתיחת הפרק ←</button></div>`).join('')}</div></section><section class="section paper"><h2>כיצד משתתפים?</h2><p>בחרו ענף, עיינו במקורות והוסיפו עמדה או שאלה. לאחר הרשמה החשבון ממתין לאישור העורך.</p><button id="rules" class="btn outline">כללי ההשתתפות</button></section>`;$('#start').onclick=()=>select(topic.id,flat(topic)[0]?.b.id||null);$('#join').onclick=()=>me?proposal():auth('register');$('#rules').onclick=guide;$$('[data-first]').forEach(b=>b.onclick=()=>select(topic.id,b.dataset.first));$$('[data-jump]').forEach(b=>{b.disabled=!flat(topic).some(x=>x.b.id===b.dataset.jump);b.onclick=()=>select(topic.id,b.dataset.jump)});wireCalc()}
function box(title,arr,empty){return `<div class="listbox"><h3>${esc(title)}</h3>${arr?.length?`<ul>${arr.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:`<p class="muted">${esc(empty)}</p>`}</div>`}
function posts(){return [...(branch?.posts||[]).map(p=>({...p,legacy:true})),...live.positions]}
function post(p){return `<article class="post ${p.userId===me?.id?'mine':''} ${p.hidden?'hiddenpost':''}"><div class="posthead"><div class="author"><span class="avatar">${esc(name(p).slice(0,2))}</span><div><strong>${esc(name(p))}</strong><small>${p.legacy?'חומר הדגמה מקורי':p.userId===me?.id?'העמדה שלי':'משתתף'} · ${esc(fmt(p.updatedAt))}</small></div></div><span class="tag">${p.hidden?'מוסתר':esc(status[p.status]||'פתוח')}</span></div><h4>תמצית הטענה</h4><p>${esc(p.thesis)}</p>${p.evidence?`<h4>ראיות</h4><p>${esc(p.evidence)}</p>`:''}${p.rebuttal?`<h4>מענה לקושיות</h4><p>${esc(p.rebuttal)}</p>`:''}${p.sources?.length?`<h4>מראי מקומות</h4><ul>${p.sources.map(s=>`<li>${src(s)}</li>`).join('')}</ul>`:''}<div class="postactions"><button class="mini-btn" data-history="${esc(p.id)}">גרסאות קודמות</button>${!p.legacy?`<button class="mini-btn" data-study-history="position" data-study-id="${esc(p.id)}">יומן עריכות</button>`:''}${me?.role==='admin'&&!p.legacy?`<button class="mini-btn" data-study-edit="position" data-study-id="${esc(p.id)}">עריכת מנהל</button>`:''}<button class="mini-btn" data-reply="${esc(p.id)}">תגובה לעמדה</button>${p.userId===me?.id&&!p.hidden?'<button class="mini-btn" data-edit>עריכה</button>':''}${me?.role==='admin'&&!p.legacy?`<button class="mini-btn" data-mod="position:${p.id}:${p.hidden?0:1}">${p.hidden?'השבה':'הסתרה'}</button>`:''}</div></article>`}
function comment(c){const p=posts().find(x=>x.id===c.targetId);return `<article class="comment"><span class="avatar">${esc(name(c).slice(0,2))}</span><div><b>${esc(name(c))}</b> <small>${c.legacy?'דוגמה מקורית · ':''}${esc(fmt(c.createdAt))}${c.hidden?' · מוסתר':''}</small>${p?`<div class="muted">תגובה לעמדת ${esc(name(p))}</div>`:''}<p>${esc(c.text)}</p>${!c.legacy?`<button class="mini-btn" data-study-history="comment" data-study-id="${esc(c.id)}">היסטוריה</button>`:''}${!c.legacy&&(me?.role==='admin'||me?.id===c.userId)?`<button class="mini-btn" data-study-edit="comment" data-study-id="${esc(c.id)}">עריכה</button>`:''}${me?.role==='admin'&&!c.legacy?`<button class="mini-btn" data-mod="comment:${c.id}:${c.hidden?0:1}">${c.hidden?'השבה':'הסתרה'}</button>`:''}</div></article>`}
function main(){if(!branch){overview();studyTools();return}const b={...branch,...(live.editorial||{})},ps=posts(),mine=live.positions.find(p=>p.userId===me?.id),cs=[...(branch.comments||[]).map(c=>({...c,legacy:true})),...live.comments],ix=flat(topic).findIndex(x=>x.b.id===b.id),prev=flat(topic)[ix-1]?.b,next=flat(topic)[ix+1]?.b;
const panel=(s,t,sub)=>`<div class="panel ${s}"><div class="sectiontitle"><h2>${esc(t)}</h2><span class="tag">${ps.filter(p=>p.side===s&&!p.hidden).length}</span></div><p class="mini">${esc(sub)}</p>${ps.filter(p=>p.side===s).map(post).join('')||'<div class="empty">טרם נכתבה עמדה בצד זה.</div>'}<button class="btn outline full" data-side="${s}">${mine?'עריכת העמדה שלי':'הוספת עמדה'}</button></div>`;
$('#main').innerHTML=`<section class="hero paper"><div class="breadcrumb"><button class="linkbtn" id="backMap">${esc(topic.title)} ← מפת השיטות</button> / ${esc(chapter.title)} / ענף ${chapter.branches.findIndex(x=>x.id===b.id)+1}</div><div class="kicker">ענף לבירור</div><h1>${esc(b.shortTitle)}</h1><p>${esc(b.subtitle)}</p><div class="heroactions"><button class="btn" id="write">${mine?'עריכת העמדה שלי':'כתיבת עמדה'}</button><button class="btn outline" id="share">קישור לענף</button><button class="btn outline" id="print">הדפסה</button><button class="btn outline" id="refresh">רענון דיון</button></div><div class="tagrow"><span class="tag ${b.status==='agreed'?'green':'amber'}">${esc(status[b.status]||'בבירור')}</span><span class="tag">${b.references?.length||0} מקורות לפתיחה</span><span class="tag">${live.positions.filter(p=>!p.hidden).length} עמדות משתתפים</span>${topic.legacyDemo?'<span class="tag">כולל חומר הדגמה</span>':''}</div></section><section class="section paper"><div class="sectiontitle"><h2>נקודת המחלוקת</h2>${me?.role==='admin'?'<button class="mini-btn" id="editSummary">עריכת תקציר</button>':''}</div><p class="question">${esc(b.summary)}</p>${b.arguments?.length?`<div class="twocol">${b.arguments.map(a=>`<div class="arg"><div class="kicker">${esc(a.label)} · טענת פתיחה</div><p>${esc(a.text)}</p></div>`).join('')}</div>`:''}<p class="editor-note">${esc(b.editorNote||'')}</p>${b.related?.length?`<div class="related"><b>ענפים מקבילים</b><div class="crosslinks">${b.related.map(id=>`<button class="linkbtn" data-related="${esc(id)}">${esc(branchName(id))} ←</button>`).join('')}</div></div>`:''}<div class="twocol">${box('נקודות מוסכמות',b.agreements,'טרם נקבעו נקודות מוסכמות.')}${box('שאלות לבירור',b.questions,'טרם נקבעו שאלות נוספות.')}</div></section>${branchForum(b)}${b.references?.length?`<section class="section paper"><div class="sectiontitle"><h2>מראי מקומות לעיון</h2><span class="tag">${b.references.length} הפניות</span></div>${b.references.map(r=>`<div class="source"><span class="sourceicon">▤</span><div><a href="${esc(url(r.url)||'#')}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a><small>${esc(r.kind)} · לעיון בהקשר המלא</small></div><span class="out">↗</span></div>`).join('')}<p class="editor-note">ההפניות הן נקודת פתיחה; לא כל מהדורה או ייחוס נבדקו בפנים. מקורות משניים מסומנים בנפרד.</p></section>`:''}<section class="section paper"><div class="sectiontitle"><h2>עמדות המשתתפים</h2><span class="tag">עמדה אחת לכל כותב בענף</span></div>${topic.legacyDemo?'<p class="pending">העמדות המקוריות הן חומר הדגמה; עמדות חדשות נשמרות בשרת.</p>':''}${live.limited?'<p class="pending">מוצגים עד 250 הפריטים האחרונים מכל סוג.</p>':''}<div class="positiongrid">${panel('pro',sideNames(b).pro,'תמיכה בטענה הראשונה')}${panel('con',sideNames(b).con,'קושיות או פירוש חלופי')}${panel('other',sideNames(b).other,'חילוק, שיטה נוספת או עמדה שטרם הוכרעה')}</div></section><section class="section paper"><div class="sectiontitle"><h2>דיון והבהרות</h2><span class="tag">${cs.length} תגובות</span></div><p class="muted">שאלות, בקשות מקור והבהרות. מענה מהותי רצוי לשלב גם בעמדה הראשית.</p>${cs.map(comment).join('')||'<p class="empty">הדיון טרם נפתח.</p>'}<form class="compose" id="commentForm"><div id="replyLabel" class="muted" ${target?'':'hidden'}>תגובה לעמדה שנבחרה</div><textarea name="text" aria-label="תגובה" required maxlength="4000" placeholder="שאלה, מקור או הבהרה…">${esc(draft)}</textarea>${end('פרסום תגובה')}</form></section><div class="navbottom"><button class="btn outline" id="prev" ${prev?'':'disabled'}>← ${esc(prev?.shortTitle||'תחילת הסוגיה')}</button><button class="btn outline" id="next" ${next?'':'disabled'}>${esc(next?.shortTitle||'סוף הסוגיה')} →</button></div>`;
$('#backMap').onclick=()=>select(topic.id);$$('[data-related]').forEach(x=>x.onclick=()=>select(topic.id,x.dataset.related));$('#write').onclick=()=>position();$('#share').onclick=share;$('#print').onclick=()=>print();$('#refresh').onclick=()=>refresh(true);if($('#editSummary'))$('#editSummary').onclick=editorial;$('#prev').onclick=()=>prev&&select(topic.id,prev.id);$('#next').onclick=()=>next&&select(topic.id,next.id);$$('[data-side]').forEach(x=>x.onclick=()=>position(x.dataset.side));$$('[data-edit]').forEach(x=>x.onclick=()=>position());$$('[data-history]').forEach(x=>x.onclick=()=>showHistory(x.dataset.history));$$('[data-reply]').forEach(x=>x.onclick=()=>{const p=ps.find(y=>y.id===x.dataset.reply);target=p.legacy?null:p.id;draft=`בתגובה לעמדת ${name(p)}: `+draft;$('#commentForm').elements.text.value=draft;$('#replyLabel').hidden=false;$('#commentForm').elements.text.focus()});$$('[data-mod]').forEach(x=>x.onclick=()=>moderate(x.dataset.mod));$('#commentForm').elements.text.oninput=x=>draft=x.target.value;wire('#commentForm',async f=>{if(!gate())return;const bid=branch.id;await api('comment','POST',{branchId:bid,text:val(f,'text'),targetId:target});if(branch?.id===bid){draft='';target=null;await refresh()}toast('התגובה פורסמה.')});studyTools();if(!branchLoaded){$('#write').disabled=true;$$('[data-side]').forEach(b=>b.disabled=true);$('#commentForm [type=submit]').disabled=true;if($('#editSummary'))$('#editSummary').disabled=true;}}
async function refresh(show=false){if(preview){if(show)toast('תצוגה מקומית בלבד.');return}if(!online||!branch)return;const id=branch.id,s=++seq;try{const r=await api('branch?id='+encodeURIComponent(id));if(s!==seq||branch?.id!==id)return;live=r;branchLoaded=true;main();rail();if(show)toast('הדיון עודכן.')}catch(e){if(s===seq)toast(e.message)}}
async function refreshMe(){if(preview)return;try{const r=await api('me');me=r.me;ownerReady=r.ownerReady;online=true;notice('')}catch(e){online=false;notice('השרת אינו זמין או טרם הוגדר. הקריאה פתוחה; הרשמה ופרסום אינם פעילים.')}label()}
function auth(mode='login'){
 if(preview){gate();return}if(!online){toast('שרת הרישום אינו זמין.');return}
 const reg=mode==='register',rec=mode==='recover';
 modal(reg?(ownerReady?'הרשמה לבית המדרש':'הקמת חשבון בעל האתר'):rec?'שכחתי סיסמה':'כניסה לבית המדרש',`<p class="muted">${reg?(ownerReady?'בחרו שם כניסה וכינוי והזינו כתובת מייל לאימות ולאיפוס סיסמה. לאחר אימות המייל, מנהלי האתר יאשרו את הבקשה.':'הקמת בעל האתר מוגנת בקוד ההקמה הפרטי. יש להזין גם מייל ולאמת אותו.'):rec?'הזינו את כתובת המייל המשויכת לחשבון. נשלח אליה קישור אישי לבחירת סיסמה חדשה.':'כניסה לחשבון קיים.'}</p><form class="formgrid" id="authForm">${reg?field('כינוי לתצוגה','name','text','','required maxlength="60" autocomplete="nickname"'):''}${reg||rec?field('כתובת מייל','email','email','','required maxlength="254" autocomplete="email"'):''}${!rec?field('שם כניסה','handle','text','','required minlength="3" maxlength="40" autocomplete="username"')+field('סיסמה','password','password','','required minlength="12" maxlength="128" autocomplete="'+(reg?'new-password':'current-password')+'"'):''}${reg?`<label><input type="checkbox" name="accept" required> אני מסכים לכללי ההשתתפות: כבוד הדדי, שמירת פרטיות ופרסום לאחר אישור.</label>${ownerReady?area('הערה למנהלים (רשות, אינה פומבית)','applicationNote','','maxlength="600"'):field('קוד הקמת בעל האתר','adminCode','password','','required autocomplete="off" maxlength="200"')}`:''}${end(reg?'יצירת חשבון':rec?'שליחת קישור לאיפוס':'כניסה')}</form><div class="formactions"><button class="linkbtn" id="loginAlt">כניסה</button><button class="linkbtn" id="regAlt">הרשמה</button><button class="linkbtn" id="recAlt">שכחתי סיסמה</button></div>`);
 $('#loginAlt').onclick=()=>auth('login');$('#regAlt').onclick=()=>auth('register');$('#recAlt').onclick=()=>auth('recover');
 wire('#authForm',async f=>{
  const r=await api(mode,'POST',{name:val(f,'name'),email:val(f,'email'),handle:val(f,'handle'),password:val(f,'password'),adminCode:val(f,'adminCode'),applicationNote:val(f,'applicationNote'),accept:f.has('accept')});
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
 modal(verify?'אימות כתובת המייל':'בחירת סיסמה חדשה',`<form id="emailActionForm" class="formgrid">${verify?'<p>לחצו לאישור כדי לאמת שכתובת המייל שייכת לכם.</p>':field('סיסמה חדשה','password','password','','required minlength="12" maxlength="128" autocomplete="new-password"')+field('אימות הסיסמה החדשה','confirmPassword','password','','required minlength="12" maxlength="128" autocomplete="new-password"')}${end(verify?'אישור כתובת המייל':'שמירת הסיסמה החדשה')}</form>`);
 wire('#emailActionForm',async f=>{
  if(!verify&&val(f,'password')!==val(f,'confirmPassword'))throw Error('הסיסמאות אינן זהות.');
  await api(verify?'email/verify':'password/reset','POST',{token,password:val(f,'password')});
  await refreshMe();render();await refresh();
  modal(verify?'כתובת המייל אומתה':'הסיסמה עודכנה',`<p>${verify?'כתובת המייל אומתה בהצלחה. חשבון משתתף חדש עדיין ממתין לאישור המנהלים לכתיבה.':'אפשר להתחבר כעת עם הסיסמה החדשה. ההתחברויות הקודמות נותקו.'}</p><button class="btn" id="emailActionDone">${me?'לחשבון שלי':'כניסה לחשבון'}</button>`);$('#emailActionDone').onclick=()=>me?account():auth('login');
 });
}
function account(){if(!me){auth(ownerReady?'login':'register');return}modal('החשבון שלי',`<h3>${esc(me.name)}</h3><p>${me.email?'מייל: '+esc(me.email):'טרם הוגדרה כתובת מייל'}</p>${!me.emailVerified?'<p class="pending">יש להוסיף ולאמת כתובת מייל כדי לכתוב ולקבל קישורים לאיפוס סיסמה.</p>':''}<p>שם כניסה: ${esc(me.handle)} · ${me.status==='approved'?'מאושר לכתיבה':'ממתין לאישור בעל האתר'}${me.reviewedAt?' · עדכון: '+esc(fmt(me.reviewedAt)):''}</p><p class="muted">${me.role==='admin'?(me.isOwner?'אתה בעל האתר. באפשרותך לנהל תוכן ומשתמשים ולמנות מנהלים נוספים.':'אתה מנהל בפורום. באפשרותך לאשר משתמשים ולנהל תוכן. מינוי מנהלים נעשה בידי בעל האתר.'):me.status==='approved'?'החשבון מורשה לפרסם ולעדכן את עמדותיך.':'ניתן לעיין בכל הענפים; כתיבה תתאפשר לאחר אישור.'}</p><div class="formactions">${me.email&&!me.emailVerified?'<button id="resendEmail" class="btn">שליחה חוזרת של מייל אימות</button>':''}<button id="editProfile" class="btn outline">עדכון פרטים וסיסמה</button><button id="checkAccount" class="btn outline">בדיקת מצב החשבון</button>${me.role==='admin'?'<button id="adminOpen" class="btn">ניהול העורך</button>':''}<button id="logout" class="btn danger">יציאה</button></div>`);if($('#resendEmail'))$('#resendEmail').onclick=async()=>{try{await api('email/resend','POST',{});toast('מייל האימות נשלח.')}catch(e){toast(e.message)}};$('#editProfile').onclick=editProfile;$('#checkAccount').onclick=async()=>{await refreshMe();render();refresh();account()};$('#logout').onclick=async()=>{try{await api('logout','POST',{});me=null;close();render();refresh();toast('התנתקתם.')}catch(e){toast(e.message)}};if($('#adminOpen'))$('#adminOpen').onclick=admin}
function editProfile(){if(!me)return;modal('עדכון פרטי החשבון',`<form id="profileForm" class="formgrid">${field('כינוי לתצוגה','name','text',me.name,'required maxlength="60" autocomplete="nickname"')}${field('כתובת מייל','email','email',me.email||'','required maxlength="254" autocomplete="email"')}${field('סיסמה נוכחית לאישור','currentPassword','password','','required maxlength="128" autocomplete="current-password"')}${field('סיסמה חדשה (רשות)','password','password','','minlength="12" maxlength="128" autocomplete="new-password"')}<p class="muted">השאירו את שדה הסיסמה החדשה ריק כדי לעדכן רק את הכינוי. שינוי סיסמה ינתק התחברויות במכשירים אחרים.</p>${end('שמירת השינויים')}</form>`);wire('#profileForm',async f=>{const r=await api('profile','PUT',{name:val(f,'name'),email:val(f,'email'),currentPassword:val(f,'currentPassword'),password:val(f,'password')});me=r.me;render();await refresh();account();toast(r.emailSent===false?'פרטי החשבון עודכנו, אך שליחת המייל נכשלה. בקשו שליחה חוזרת.':r.emailSent?'פרטי החשבון עודכנו. נשלח מייל לאימות הכתובת.':'פרטי החשבון עודכנו.')})}
function position(side='pro'){if(!gate()||!branch)return;if(!branchLoaded){toast('הדיון עדיין נטען.');return}const p=live.positions.find(x=>x.userId===me.id),bid=branch.id;if(p?.hidden){toast('העמדה הוסתרה על ידי העורך.');return}modal(p?'עריכת העמדה שלי':'כתיבת עמדה מסודרת',`<p class="muted">${esc(branch.shortTitle)} · עמדה אחת לכל כותב בענף. אפשר לערוך, והגרסה הקודמת נשמרת.</p><form id="posForm" class="formgrid">${sel('שיוך העמדה','side',sideNames(branch),p?.side||side)}${branch.evidenceCategory?`<div class="listbox"><b>סוג הראיה: ${esc(branch.evidenceCategory)}</b><p class="muted">${esc(branch.evidenceCategory==='מציאות'?'ציינו מקום, תאריך, אזור זמן, הגדרת שקיעה, מצב השמים, שמות כוכבים, מועד הופעתם והסתייגויות. אין להציג חישוב כתצפית.':branch.evidenceCategory==='מנהג'?'ציינו קהילה, מקום, תקופה, מקור העדות, המעשה המדויק, והאם מדובר בעיקר הדין או חומרא.':'ציינו מחבר, ספר, סימן/דף/סעיף, לשון מדויקת וקישור. הבחינו בין לשון מפורשת, פירוש והסקה.')}</p></div>`:''}${area('תמצית הטענה','thesis',p?.thesis,'required maxlength="5000"')}${area('ראיות וביאור','evidence',p?.evidence,'maxlength="12000"')}${area('מענה לקושיות','rebuttal',p?.rebuttal,'maxlength="12000"')}${area('מראי מקומות — כל הפניה בשורה, אפשר לצרף קישור','sources',p?.sources?.join('\n'),'maxlength="12500"')}${sel('מצב העמדה','status',{open:'פתוחה לתגובה',partial:'נענתה חלקית',agreed:'הוסכמה',withdrawn:'נמשכה'},p?.status||'open')}${end('פרסום העמדה')}</form>`);wire('#posForm',async f=>{await api('position','PUT',{branchId:bid,side:val(f,'side'),thesis:val(f,'thesis'),evidence:val(f,'evidence'),rebuttal:val(f,'rebuttal'),sources:lines(val(f,'sources')),status:val(f,'status'),expectedUpdatedAt:p?.updatedAt||null});close();await refresh();toast('העמדה נשמרה.')})}
async function showHistory(id){const p=posts().find(x=>x.id===id);if(!p)return;try{const hist=p.legacy?p.history||[]:(await api('history?id='+encodeURIComponent(id))).history;modal('גרסאות קודמות',hist.length?hist.map(h=>`<div class="history"><small>${esc(fmt(h.date))}</small><p>${esc(h.note||'')}</p><b>תמצית</b><p>${esc(h.thesis)}</p>${h.evidence?`<b>ראיות</b><p>${esc(h.evidence)}</p>`:''}${h.rebuttal?`<b>מענה</b><p>${esc(h.rebuttal)}</p>`:''}${h.sources?.length?`<b>מקורות</b><p>${esc(h.sources.join('\n'))}</p>`:''}</div>`).join(''):'<p>עדיין אין גרסאות קודמות.</p>')}catch(e){toast(e.message)}}
function proposal(){if(!gate())return;const tid=topic.id,bid=branch?.id||null;modal('הצעה לעורך',`<p class="muted">הציעו ענף חדש, תיקון מקור או טענה חסרה. ההצעה תופיע בתיבת העורך.</p><form id="proposalForm" class="formgrid">${field('כותרת','title','text','','required maxlength="150"')}${area('פירוט ההצעה ומראי מקומות','text','','required maxlength="6000"')}${end('שליחת הצעה')}</form>`);wire('#proposalForm',async f=>{await api('proposal','POST',{topicId:tid,branchId:bid,title:val(f,'title'),text:val(f,'text')});close();toast('ההצעה נשלחה לעורך.')})}
function editorial(){if(me?.role!=='admin')return;const b={...branch,...live.editorial},bid=branch.id;modal('עריכת תקציר הענף',`<form id="editorForm" class="formgrid">${area('נקודת המחלוקת','summary',b.summary,'required maxlength="8000"')}${area('נקודות מוסכמות — שורה לכל נקודה','agreements',b.agreements.join('\n'))}${area('שאלות פתוחות — שורה לכל שאלה','questions',b.questions.join('\n'))}${sel('מצב הענף','status',{open:'בבירור',disputed:'במחלוקת',agreed:'סוכם'},b.status)}${end()}</form>`);wire('#editorForm',async f=>{await api('admin/editorial','PUT',{branchId:bid,summary:val(f,'summary'),agreements:lines(val(f,'agreements')),questions:lines(val(f,'questions')),status:val(f,'status')});close();refresh();toast('התקציר עודכן.')})}
async function moderate(v){const [type,id,hidden]=v.split(':');if(!confirm(hidden==='1'?'להסתיר פריט זה מהציבור?':'להחזיר פריט זה לפרסום?'))return;try{await api('admin/moderate','POST',{type,id,hidden:hidden==='1'});await refresh();toast('הפריט עודכן.')}catch(e){toast(e.message)}}
async function admin(){
 if(me?.role!=='admin')return;
 try{
  const r=await api('admin'),states={pending:'ממתין לאישור',approved:'מאושר לכתיבה',blocked:'חסום',admin:'מנהל',member:'משתמש'},count=k=>r.totals?.find(x=>x.status===k)?.count||0;
  modal('ניהול בית המדרש',`<div class="adminstats"><div><b>${count('pending')}</b><small>ממתינים לאישור</small></div><div><b>${count('approved')}</b><small>מאושרים (כולל מנהלים)</small></div><div><b>${count('blocked')}</b><small>חסומים</small></div></div><p class="muted">המנהלים מאשרים משתמשים ומנהלים תוכן. חסימה מונעת כניסה וכתיבה; אינה מוחקת פרסומים. הערות הרשמה פרטיות למנהלים.</p>${me.isOwner?'<p class="pending">למינוי מנהל נוסף: בחרו ״כל החשבונות״, אשרו את המשתמש לכתיבה ולחצו ״מינוי למנהל״. הסרת הרשאת ניהול מחזירה אותו למשתמש רגיל.</p>':''}${r.pendingMail?'<p class="pending">יש '+esc(r.pendingMail)+' הודעות שטרם נשלחו. המערכת תנסה שוב אוטומטית; אם המצב נמשך, יש לבדוק את חיבור שירות הדואר.</p>':''}<h3>בקשות וחשבונות</h3><label class="field">סינון<select id="adminFilter"><option value="pending">ממתינים לאישור</option><option value="all">כל החשבונות (עד 500)</option><option value="approved">מאושרים</option><option value="blocked">חסומים</option></select></label><div id="adminUsers"></div><h3>הצעות ענפים ותיקונים · ${r.proposals.length}</h3>${r.proposals.map(p=>`<div class="adminitem"><b>${esc(p.title)}</b><small> · ${esc(p.display_name)} · ${esc(p.status)}</small><p>${esc(p.text)}</p><div class="formactions"><button class="btn small" data-prop="${p.id}:reviewed">נבדק</button><button class="btn small outline" data-prop="${p.id}:closed">סגור</button></div></div>`).join('')||'<p class="muted">אין הצעות.</p>'}<details class="adminaudit"><summary>יומן ניהול (30 פעולות אחרונות)</summary>${(r.audit||[]).map(a=>`<div class="adminitem"><b>${esc(a.display_name)}</b> · ${a.action==='user_role'?'הרשאת ניהול':'מצב חשבון'} · ${esc(states[a.old_status]||a.old_status)} ← ${esc(states[a.new_status]||a.new_status)}<small> · ${esc(fmt(a.created_at))}</small></div>`).join('')||'<p class="muted">אין פעולות קודמות.</p>'}</details>`);
  if(!me.emailVerified){
   const warning=document.createElement('p');warning.className='pending';
   warning.textContent='התראות הרשמה אינן נשלחות אליך עד לאימות כתובת המייל בחשבון שלך. לאחר האימות תישלח גם הודעה על הבקשות שכבר ממתינות. ';
   const verify=document.createElement('button');verify.className='btn small';verify.textContent='לאימות המייל שלי';verify.onclick=account;warning.append(verify);
   $('#modalBody').prepend(warning);
  }
  function listUsers(){
   const f=$('#adminFilter').value;
   $('#adminUsers').innerHTML=r.users.filter(u=>f==='all'||u.status===f).map(u=>`<div class="adminitem"><b>${esc(u.display_name)}</b> <small>${esc(u.handle)} · ${u.is_owner?'בעל האתר':esc(states[u.role])} · ${esc(states[u.status])} · ${u.email?esc(u.email)+(u.email_verified_at?' · מייל מאומת':' · מייל לא מאומת'):'חסר מייל'} · נרשם ${esc(fmt(u.created_at))}</small>${u.application_note?`<p class="question">הערת הרשמה: ${esc(u.application_note)}</p>`:''}${u.reviewed_at?`<small>עדכון אחרון: ${esc(fmt(u.reviewed_at))}</small>`:''}<div class="formactions">${u.role==='member'?`${u.status!=='approved'?`<button class="btn small" data-user="${u.id}:approved">אישור לכתיבה</button>`:''}${u.status!=='pending'?`<button class="btn small outline" data-user="${u.id}:pending">השהיה</button>`:''}${u.status!=='blocked'?`<button class="btn small danger" data-user="${u.id}:blocked">חסימה</button>`:''}`:''}${me.isOwner&&!u.is_owner&&u.status==='approved'?`<button class="btn small ${u.role==='admin'?'danger':'light'}" data-role="${u.id}:${u.role==='admin'?'member':'admin'}">${u.role==='admin'?'הסרת הרשאת ניהול':'מינוי למנהל'}</button>`:''}</div></div>`).join('')||'<p class="empty">אין חשבונות במצב זה.</p>';
   $$('[data-user]').forEach(b=>b.onclick=async()=>{const [id,status]=b.dataset.user.split(':');if(!confirm('לשנות את מצב החשבון ל־'+states[status]+'?'))return;try{b.disabled=true;await api('admin/user','POST',{id,status});await admin();toast('מצב החשבון עודכן ונרשם ביומן.')}catch(e){b.disabled=false;toast(e.message)}});
   $$('[data-role]').forEach(b=>b.onclick=()=>{const [id,role]=b.dataset.role.split(':'),u=r.users.find(x=>x.id===id);modal(role==='admin'?'מינוי מנהל נוסף':'הסרת הרשאת ניהול',`<p>${esc(u.display_name)} · ${esc(u.handle)}</p><p class="pending">${role==='admin'?'המנהל יוכל לאשר ולחסום משתמשים, לערוך תקצירים ולהסתיר תוכן.':'החשבון יחזור להיות משתמש רגיל ומאושר לכתיבה.'} ההתחברויות הקיימות שלו ינותקו ויידרש להתחבר שוב.</p><form id="roleForm" class="formgrid">${field('הסיסמה שלך לאישור','currentPassword','password','','required maxlength="128" autocomplete="current-password"')}${end(role==='admin'?'אישור מינוי למנהל':'אישור הסרת הרשאה')}</form>`);wire('#roleForm',async f=>{await api('admin/role','POST',{id,role,currentPassword:val(f,'currentPassword')});await admin();$('#adminFilter').value='all';$('#adminFilter').dispatchEvent(new Event('change'));toast('הרשאת הניהול עודכנה. יש להתחבר מחדש בחשבון ששונה.')})});
  }
  $('#adminFilter').onchange=listUsers;listUsers();
  $$('[data-prop]').forEach(b=>b.onclick=async()=>{const [id,status]=b.dataset.prop.split(':');try{await api('admin/proposal','POST',{id,status});admin()}catch(e){toast(e.message)}});
 }catch(e){toast(e.message)}
}
function guide(){modal('כללי בית המדרש',`<div class="formgrid"><div class="listbox"><h3>א. מבררים טענה אחת</h3> בוחרים ענף מתאים. אם נושא חסר, שולחים הצעה לעורך.</div><div class="listbox"><h3>ב. עמדה מסודרת</h3> תמצית, ראיות, מענה לקושיות ומראה מקום מדויק. אפשר להציג צד שלישי.</div><div class="listbox"><h3>ג. מעדכנים במקום להכפיל</h3> כל כותב מחזיק עמדה אחת בענף; גרסאות נשמרות לעיון.</div><div class="listbox"><h3>ד. שמירת כבוד והבחנת מקורות</h3> אין לתקוף אישית. מציינים אם דבר הוא ציטוט, פירוש, השערה או תצפית. אין להכריע למעשה מתוך האתר.</div><div class="listbox"><h3>ה. ניהול ואישור</h3> המנהלים מאשרים חשבונות, מעדכנים תקציר ונקודות מוסכמות ויכולים להסתיר תוכן שאינו מתאים. בעל האתר רשאי למנות מנהלים נוספים.</div></div>`)}
function privacy(){modal('פרטיות וכללי פרסום','<p>שם התצוגה, עמדות, גרסאות ותגובות מוצגים לציבור. שם הכניסה, כתובת המייל וגיבוב הסיסמה אינם מוצגים לציבור. המייל משמש לאימות, לאיפוס סיסמה ולהתראות למנהלים. המנהלים רואים שמות כניסה, מצב חשבון והערות ההרשמה הפרטיות, והמערכת שומרת יומן שינויי אישור; אין לפרסם פרטים אישיים של אחרים. לשרת נשמרים מזהה התחברות ומוני הגבלת קצב זמניים; ספק האחסון עשוי לנהל יומני אבטחה. בקשות להסרת תוכן או חשבון ניתן להעביר לעורך באמצעות הצעה או דרך פרטי הקשר שיפרסם מנהל האתר.</p>')}
function download(filename,obj){const u=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
async function share(){const u=location.href;try{await navigator.clipboard.writeText(u);toast('הקישור הועתק.')}catch{modal('קישור לענף',`<input readonly value="${esc(u)}" aria-label="קישור לענף">`)}}
function search(q){const n=norm(q);const el=$('#results');if(n.length<2){el.hidden=true;return}const hits=data.topics.flatMap(t=>flat(t).filter(({c,b})=>norm([t.title,c.title,b.title,b.summary,...(b.arguments||[]).map(a=>a.text),...((t.evidence||[]).filter(e=>b.evidenceIds?.includes(e.id)).flatMap(e=>[e.title,e.source,e.claim,e.reply])),...(b.references||[]).map(r=>r.title),...(b.questions||[]),...(b.posts||[]).map(p=>p.thesis)].join(' ')).includes(n)).map(({c,b})=>({t,c,b}))).slice(0,25);el.innerHTML=hits.map(({t,c,b})=>`<button class="searchresult" data-st="${t.id}" data-sb="${b.id}"><b>${esc(b.title)}</b><small>${esc(t.title)} · ${esc(c.title)}</small></button>`).join('')||'<p class="muted center">אין תוצאות.</p>';el.hidden=false;$$('[data-st]').forEach(b=>b.onclick=()=>{select(b.dataset.st,b.dataset.sb);el.hidden=true;$('#search').value=''})}
$('#account').onclick=account;$('#help').onclick=guide;$('#privacy').onclick=privacy;$('#close').onclick=close;$('#homeLink').onclick=e=>{e.preventDefault();select(data.topics[0].id)};$('#menu').onclick=e=>{e.stopPropagation();document.body.classList.toggle('navopen')};$('#search').oninput=e=>search(e.target.value);document.addEventListener('click',e=>{if(!e.target.closest('.searchwrap'))$('#results').hidden=true;if(document.body.classList.contains('navopen')&&!e.target.closest('#sidebar,#menu'))document.body.classList.remove('navopen')});window.addEventListener('popstate',()=>{if(!booting)fromHash()});window.addEventListener('hashchange',()=>{if(booting)return;const [t,b]=location.hash.slice(1).split('/');if(t!==topic.id||(b||null)!==(branch?.id||null))fromHash()});const studyOriginal=structuredClone(data.topics);
async function loadStudyTree(){
 if(preview||!online)return;
 try {
  const r=await api('study/tree'), nodes=r.nodes,resources=r.resources||[];
  const baseline=studyOriginal;
  const byParent=(id,kind)=>nodes.filter(n=>n.kind===kind&&n.parentId===id).sort((a,b)=>a.rank-b.rank||a.id.localeCompare(b.id));
  const oldBranches=new Map(baseline.flatMap(t=>flat(t).map(x=>[x.b.id,x.b])));
  const oldTopics=new Map(baseline.map(t=>[t.id,t]));
  const next=nodes.filter(n=>n.kind==='topic').map(t=>({...oldTopics.get(t.id),...t.payload,id:t.id,evidence:resources.filter(v=>v.topicId===t.id&&v.kind==='evidence').map(v=>v.payload),comparison:resources.find(v=>v.topicId===t.id&&v.kind==='comparison')?.payload||null,
   chapters:byParent(t.id,'chapter').map(c=>({...c.payload,id:c.id,branches:byParent(c.id,'branch').map(b=>({...oldBranches.get(b.id),...b.payload,id:b.id,posts:t.payload.hideDemo?[]:oldBranches.get(b.id)?.posts||[],comments:t.payload.hideDemo?[]:oldBranches.get(b.id)?.comments||[]}))})),
   }));
  if(next.length)data.topics=next;
 } catch(e){toast('טעינת מבנה הסוגיות נכשלה: '+e.message)}
}
function studyNodeTitle(nid){
 if(nid===topic.id)return topic.title;
 for(const c of topic.chapters){
  if(c.id===nid)return c.title;
  const b=c.branches.find(x=>x.id===nid);if(b)return b.shortTitle||b.title;
 }
 return 'פריט שאינו מוצג עוד';
}
function studyButton(id,label){return `<button class="btn outline" id="${id}">${esc(label)}</button>`}
function studyTools(){
 const hero=$('#main .heroactions');
 if(!hero)return;
 const panel=document.createElement('div');panel.className='study-tools';
 panel.innerHTML=`<div class="kicker">כלי עיון ומעקב</div><div class="study-buttons">${studyButton('studyCompare','השוואת שיטות')}${studyButton('studySummaryLink','תמציות המשתתפים')}${studyButton('studyChanges','יומן שינויים')}${studyButton('studyWatch','מעקב בסוגיה')}${me?studyButton('studyInbox','התראות'):''}${me?.role==='admin'?studyButton('studyManage','עריכת מבנה ותוכן'):''}</div>`;
 hero.after(panel);
 $('#studyCompare').onclick=studyCompare;
 $('#studySummaryLink').onclick=()=>{if(!branch&&$('#studySummarySection'))$('#studySummarySection').scrollIntoView({behavior:'smooth',block:'start'});else studySummaries()};
 $('#studyChanges').onclick=studyActivity;
 $('#studyWatch').onclick=studyWatch;
 if($('#studyInbox'))$('#studyInbox').onclick=studyInbox;
 if($('#studyManage'))$('#studyManage').onclick=studyManage;
 if(me)updateStudyBadge();
 if(!branch||flat(topic).at(-1)?.b.id===branch.id){
  const section=document.createElement('section');section.id='studySummarySection';section.className='section paper';
  section.innerHTML=`<div class="sectiontitle"><h2>סיכום השיטות בסוגיה</h2>${studyButton('writeStudySummary','כתיבה / עדכון תמצית')}</div><p class="muted">כל משתתף יכול לכתוב את מסקנתו, את עיקר ראיותיו ואת המענים לשיטות החולקות, ולהפנות לפרקים ולענפים שבהם נתבארו הדברים.</p><div id="studySummaryList"><p class="muted">טוען תמציות…</p></div>${studyButton('allStudySummaries','עיון בכל התמציות')}`;
  $('#main').append(section);
  $('#writeStudySummary').onclick=()=>editStudySummary();
  $('#allStudySummaries').onclick=studySummaries;
  fillStudySummaries(section,topic.id);
 }
 if(branch){
  $$('[data-study-edit]').forEach(b=>b.onclick=()=>editStudyItem(b.dataset.studyEdit,b.dataset.studyId));
  $$('[data-study-history]').forEach(b=>b.onclick=()=>studyHistory(b.dataset.studyHistory,b.dataset.studyId));
  const e=$('#editSummary');if(e){const h=document.createElement('button');h.className='mini-btn';h.textContent='היסטוריית התקציר';h.onclick=()=>studyHistory('editorial',branch.id);e.after(h)}
 }
}
function studyRefs(refs=[]){return refs.map(ref=>`<button class="mini-btn" data-study-ref="${esc(ref)}">${esc(studyNodeTitle(ref))} ←</button>`).join(' ')}
function wireStudyRefs(root=document){
 root.querySelectorAll('[data-study-ref]').forEach(b=>b.onclick=()=>{
  const x=b.dataset.studyRef,found=flat(topic).find(v=>v.b.id===x);
  if(found){close();select(topic.id,x);return}
  const c=topic.chapters.find(v=>v.id===x);
  if(c?.branches.length){close();select(topic.id,c.branches[0].id);return}
  toast('הפריט אינו גלוי כעת.');
 });
}
function studySummaryCard(s){
 return `<article class="post ${s.hidden?'hiddenpost':''}"><div class="posthead"><div><strong>${esc(s.name)}</strong><div class="muted">${esc(fmt(s.updatedAt))}${s.hidden?' · הוסר מהציבור':''}</div></div></div><p class="study-text">${esc(s.body)}</p>${s.refs.length?`<div class="study-buttons"><b>עיין:</b>${studyRefs(s.refs)}</div>`:''}<div class="postactions"><button class="mini-btn" data-sumhist="${esc(s.id)}">היסטוריה</button>${s.userId===me?.id&&!s.hidden?`<button class="mini-btn" data-sumown="${esc(s.id)}">עריכה</button>`:''}${me?.role==='admin'?`<button class="mini-btn" data-sumadmin="${esc(s.id)}">עריכת מנהל</button><button class="mini-btn" data-sumhide="${esc(s.id)}">${s.hidden?'השבה לפרסום':'הסרה'}</button>`:''}</div></article>`;
}
function wireStudySummaryCards(root,summaries,reload){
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
  const r=await api('study/summaries?topicId='+encodeURIComponent(tid));
  if(!section.isConnected||topic.id!==tid)return;
  const summaries=r.summaries.slice(0,4);
  target.innerHTML=summaries.length?summaries.map(studySummaryCard).join('')+(r.summaries.length>4||r.more?'<p class="muted">תמציות נוספות בכפתור העיון המלא.</p>':''):'<p class="muted">טרם נכתבה תמצית לסוגיה זו.</p>';
  wireStudySummaryCards(target,summaries,()=>fillStudySummaries(section,tid));
 }catch(e){if(section.isConnected)target.textContent=e.message}
}
async function studySummaries(offset=0){
 if(preview||!online){toast('תמציות המשתתפים זמינות באתר המחובר לשרת.');return}
 const tid=topic.id;
 try{
  const r=await api('study/summaries?topicId='+encodeURIComponent(tid)+'&offset='+offset);
  if(topic.id!==tid)return;
  modal('תמציות השיטות — '+topic.title,`<div class="study-buttons">${studyButton('studyWrite','כתיבת התמצית שלי')}${studyButton('studyCompareFromSummary','השוואת כותבים')}</div><div id="summaryCards">${r.summaries.map(studySummaryCard).join('')||'<p>טרם נכתבו תמציות.</p>'}</div><div class="study-buttons">${offset?studyButton('studySummaryPrev','הקודמות'):''}${r.more?studyButton('studySummaryNext','הבאות'):''}</div>`);
  $('#studyWrite').onclick=()=>editStudySummary(r.mine);
  $('#studyCompareFromSummary').onclick=studyCompare;
  wireStudySummaryCards($('#summaryCards'),r.summaries,()=>studySummaries(offset));
  if($('#studySummaryPrev'))$('#studySummaryPrev').onclick=()=>studySummaries(Math.max(0,offset-100));
  if($('#studySummaryNext'))$('#studySummaryNext').onclick=()=>studySummaries(offset+100);
 }catch(e){toast(e.message)}
}
async function editStudySummary(s=null,adminEdit=false){
 if(!gate())return;
 const tid=topic.id;
 try{
  if(!s&&!adminEdit)s=(await api('study/summaries?topicId='+encodeURIComponent(tid))).mine;
  if(topic.id!==tid)return;
  if(s?.hidden&&!adminEdit){toast('התמצית הוסרה על ידי מנהל.');return}
  const chosen=new Set(s?.refs||[]);
  modal(adminEdit?'עריכת תמצית של '+s.name:'תמצית שיטתי בסוגיה',`<form class="formgrid" id="studySummaryForm"><p class="muted">${adminEdit?'העריכה תירשם על שם המנהל; שם המחבר המקורי נשמר.':'תמצית אחת לסוגיה. אפשר לערוך אותה לאחר הפלפול; הגרסאות נשמרות.'}</p>${area('תמצית השיטה, ראיותיה והיישובים לקושיות','body',s?.body||'','required maxlength="20000" rows="10"')}<h3>הפניות לפרקים וענפים</h3><div class="study-ref-picker">${topic.chapters.map(c=>`<details ${chosen.has(c.id)||c.branches.some(b=>chosen.has(b.id))?'open':''}><summary>${esc(c.title)}</summary><label><input name="refs" type="checkbox" value="${esc(c.id)}" ${chosen.has(c.id)?'checked':''}> הפניה לכל הפרק</label>${c.branches.map(b=>`<label><input name="refs" type="checkbox" value="${esc(b.id)}" ${chosen.has(b.id)?'checked':''}> ${esc(b.shortTitle||b.title)}</label>`).join('')}</details>`).join('')}</div>${end('שמירת התמצית')}</form>`);
  wire('#studySummaryForm',async f=>{
   const payload={body:val(f,'body'),refs:f.getAll('refs'),expectedUpdatedAt:s?.updatedAt||null};
   await api(adminEdit?'study/edit':'study/summary','PUT',adminEdit?{...payload,type:'summary',id:s.id}:{...payload,topicId:tid});
   close();toast('התמצית נשמרה.');if($('#studySummarySection'))fillStudySummaries($('#studySummarySection'),tid);await studySummaries();
  });
 }catch(e){toast(e.message)}
}
async function studyCompare(){
 if(preview||!online){toast('השוואת משתתפים זמינה באתר המחובר לשרת.');return}
 const tid=topic.id,initial=branch?.id||'';
 try{
  const r=await api('study/compare?topicId='+encodeURIComponent(tid));
  if(topic.id!==tid)return;
  modal('השוואת שיטות המשתתפים',`<p>בחרו שניים עד שישה כותבים. דבריהם מוצגים זה לצד זה לפי סדר פרקי הסוגיה, בלי לסווג אותם בכוח לאחד הצדדים.</p>${r.users.length<2?'<p class="pending">נדרשים לפחות שני משתתפים שפרסמו תוכן בסוגיה זו.</p>':`<form id="studyCompareForm" class="formgrid"><div class="study-user-picker">${r.users.map(u=>`<label><input type="checkbox" name="users" value="${esc(u.id)}"> ${esc(u.name)}</label>`).join('')}</div>${sel('תחום העיון','branchId',{'':'כל הסוגיה',...Object.fromEntries(flat(topic).map(({c,b})=>[b.id,c.title+' / '+b.shortTitle]))},initial)}${end('הצגת ההשוואה')}</form><div id="studyCompareResult"></div>`}`);
  if(!$('#studyCompareForm'))return;
  wire('#studyCompareForm',async f=>{
   const users=f.getAll('users');if(users.length<2||users.length>6)throw Error('בחרו שניים עד שישה כותבים.');
   const bid=val(f,'branchId');
   const d=await api('study/compare?topicId='+encodeURIComponent(tid)+'&users='+encodeURIComponent(users.join(','))+(bid?'&branchId='+encodeURIComponent(bid):''));
   const result=$('#studyCompareResult');if(!result||topic.id!==tid)return;
   const selected=users.map(id=>r.users.find(u=>u.id===id)),brs=flat(topic).filter(({b})=>!bid||b.id===bid);
   const columns=fn=>`<div class="study-compare-grid" style="--study-cols:${selected.length}">${selected.map(u=>`<div class="study-compare-col"><h4>${esc(u.name)}</h4>${fn(u.id)||'<p class="muted">טרם נכתב דבר בענף זה.</p>'}</div>`).join('')}</div>`;
   const blocks=brs.map(({c,b})=>{
    const ps=d.positions.filter(p=>p.branchId===b.id),cs=d.comments.filter(c=>c.branchId===b.id);
    if(!ps.length&&!cs.length)return '';
    return `<section class="study-compare-section"><div class="kicker">${esc(c.title)}</div><h3><button class="linkbtn" data-study-ref="${esc(b.id)}">${esc(b.shortTitle)}</button></h3>${columns(uid=>ps.filter(p=>p.userId===uid).map(p=>`<article><div class="kicker">${esc(sideNames(b)[p.side]||p.side)} · ${esc(status[p.status]||p.status)}</div><b>תמצית</b><p class="study-text">${esc(p.thesis)}</p>${p.evidence?`<b>ראיות</b><p class="study-text">${esc(p.evidence)}</p>`:''}${p.rebuttal?`<b>מענה לקושיות</b><p class="study-text">${esc(p.rebuttal)}</p>`:''}${p.sources?.length?`<b>מקורות</b><ul>${p.sources.map(s=>`<li>${src(s)}</li>`).join('')}</ul>`:''}</article>`).join('')+cs.filter(c=>c.userId===uid).map(c=>`<article class="study-response"><small>${esc(fmt(c.createdAt))} · תגובה</small><p class="study-text">${esc(c.text)}</p></article>`).join(''))}</section>`;
   }).join('');
   result.innerHTML=`${d.limited?'<p class="pending">נמצאו יותר מ־2,000 פריטים. בחרו ענף מסוים לעיון ממוקד; ייתכן שחלק מהתוכן עדיין אינו מוצג.</p>':''}${blocks||'<p class="muted">אין דברי הכותבים בתחום שנבחר.</p>'}<section class="study-compare-section"><h3>תמציות השיטות בכל הסוגיה</h3>${columns(uid=>d.summaries.filter(s=>s.userId===uid).map(s=>`<p class="study-text">${esc(s.body)}</p>${studyRefs(s.refs)}`).join(''))}</section>`;
   wireStudyRefs(result);
  });
 }catch(e){toast(e.message)}
}
function studyEventLabel(e){
 const types={position:'עמדה',comment:'תגובה',summary:'תמצית',editorial:'תקציר',node:'מבנה הסוגיה',resource:'מקור או מפת שיטות'};
 const actions={create:'נוסף',edit:'נערך',hide:'הוסר',restore:'הושב'};
 return (types[e.type]||e.type)+' · '+(actions[e.action]||e.action);
}
function studyEventRow(e){
 return `<div class="study-event ${e.unread?'study-unread':''}"><div><strong>${esc(e.title)}</strong><small>${esc(studyEventLabel(e))} · ${esc(e.actor)} · ${esc(fmt(e.date))}</small></div><div class="study-buttons"><button class="mini-btn" data-event-nav="${esc(e.id)}">לפתיחה</button><button class="mini-btn" data-event-hist="${esc(e.id)}">גרסאות</button></div></div>`;
}
function wireStudyEvents(events,root){
 root.querySelectorAll('[data-event-nav]').forEach(b=>b.onclick=()=>{
  const e=events.find(x=>String(x.id)===b.dataset.eventNav);if(!e)return;
  const t=data.topics.find(t=>t.id===e.topicId);
  if(!t){toast('הפריט אינו גלוי כעת.');return}
  const bid=e.kind==='branch'?e.nodeId:e.kind==='chapter'?t.chapters.find(c=>c.id===e.nodeId)?.branches[0]?.id:null;
  close();select(t.id,bid||null);
  if(e.type==='summary')studySummaries();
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
function studySnapshot(s){
 if(!s)return '<p class="muted">לא הייתה גרסה קודמת.</p>';
 const labels={thesis:'תמצית',evidence:'ראיות',rebuttal:'מענה',sources:'מקורות',side:'צד',status:'מצב',hidden:'הוסר',text:'תוכן התגובה',body:'תמצית',refs:'הפניות',summary:'תקציר',agreements:'מוסכם',questions:'שאלות',updated_at:'עדכון',parent_id:'פרק',rank:'סדר',archived:'הוסר',payload:'תוכן המבנה'};
 return Object.entries(s).map(([k,v])=>`<div><b>${esc(labels[k]||k)}</b><p class="study-text">${esc(typeof v==='object'?JSON.stringify(v,null,2):String(v??''))}</p></div>`).join('');
}
async function studyHistory(type,id,before=null){
 try{
  const r=await api('study/history?type='+encodeURIComponent(type)+'&id='+encodeURIComponent(id)+(before?'&before='+before:''));
  modal('היסטוריית גרסאות',`<p class="muted">מועד השינוי ושם מבצע העריכה נשמרים. עריכות מנהלים אינן מוצגות כאילו בוצעו בידי המחבר.</p>${r.versions.map(v=>`<details class="history"><summary><strong>${esc(fmt(v.date))} — ${esc(v.actor)} · ${esc(studyEventLabel({type,action:v.action}))}</strong></summary><div class="twocol"><div><h4>לפני השינוי</h4>${studySnapshot(v.before)}</div><div><h4>לאחר השינוי</h4>${studySnapshot(v.after)}</div></div></details>`).join('')||'<p>עדיין אין גרסאות ביומן החדש. גרסאות עמדה ישנות זמינות גם בכפתור הגרסאות המקורי.</p>'}${r.more?studyButton('studyEarlier','גרסאות קודמות יותר'):''}`);
  if($('#studyEarlier'))$('#studyEarlier').onclick=()=>studyHistory(type,id,r.versions.at(-1).id);
 }catch(e){toast(e.message)}
}
async function editStudyItem(type,id){
 if(!gate())return;
 const p=(type==='position'?live.positions:live.comments).find(x=>x.id===id);
 if(!p)return;
 const adminEdit=me.role==='admin'&&p.userId!==me.id;
 const bid=branch.id;
 modal(adminEdit?'עריכת מנהל — '+p.name:'עריכת דבריי',`<form class="formgrid" id="studyItemForm">${adminEdit?'<p class="pending">העריכה תירשם על שם המנהל, והמחבר המקורי יישמר.</p>':''}${type==='comment'?area('תוכן התגובה','text',p.text,'required maxlength="6000" rows="7"'):sel('צד','side',sideNames(branch),p.side)+area('תמצית','thesis',p.thesis,'required maxlength="5000"')+area('ראיות','evidence',p.evidence,'maxlength="12000"')+area('מענה','rebuttal',p.rebuttal,'maxlength="12000"')+area('מקורות','sources',p.sources.join('\n'),'maxlength="12500"')+sel('מצב','status',{open:'פתוחה לתגובה',partial:'נענתה חלקית',agreed:'הוסכמה',withdrawn:'נמשכה'},p.status)}${end('שמירת העריכה')}</form>`);
 wire('#studyItemForm',async f=>{
  const d={id,type,expectedUpdatedAt:p.updatedAt||p.createdAt};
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
  modal('התראות ועדכונים',`<div class="study-buttons"><span>${r.unread} עדכונים שלא נקראו</span>${!before&&r.events.length?studyButton('studyMarkRead','סימון העדכונים עד כאן כנקראו'):''}${studyButton('studyWatchAll','הגדרות מעקב')}</div><div id="studyInboxRows">${r.events.map(studyEventRow).join('')||'<p>אין עדכונים חדשים במעקבים שלך.</p>'}</div>${r.more?studyButton('studyOlderInbox','עדכונים קודמים'):''}`);
  wireStudyEvents(r.events,$('#studyInboxRows'));
  if($('#studyMarkRead'))$('#studyMarkRead').onclick=async()=>{try{await api('study/read','POST',{through:r.events[0].id});updateStudyBadge();studyInbox()}catch(e){toast(e.message)}};
  if($('#studyOlderInbox'))$('#studyOlderInbox').onclick=()=>studyInbox(r.events.at(-1).id);
  $('#studyWatchAll').onclick=studyWatchAll;
 }catch(e){toast(e.message)}
}
async function studyWatchAll(){
 try{
  const r=await api('study/watches');
  modal('הגדרות מעקב בכל הסוגיות',`<div id="studyWatchList">${data.topics.map(t=>{const w=r.watches.find(x=>x.topicId===t.id);return `<form class="formgrid study-watch-row" data-watch-topic="${esc(t.id)}"><h3>${esc(t.title)}</h3>${sel('דרגה','level',{'0':'כבוי','1':'דברי בלבד','2':'תוכן חדש','3':'כל השינויים'},String(w?.level||0))}<label><input name="email" type="checkbox" ${w?.email?'checked':''}> עדכון במייל</label>${end('שמירה')}</form>`}).join('')}</div>`);
  $$('[data-watch-topic]').forEach(form=>{form.onsubmit=async e=>{e.preventDefault();try{const f=new FormData(form);await api('study/watch','PUT',{topicId:form.dataset.watchTopic,level:Number(val(f,'level')),email:f.has('email')});toast('נשמר.');updateStudyBadge()}catch(e){toast(e.message)}}});
 }catch(e){toast(e.message)}
}
async function studyManage(){
 if(me?.role!=='admin'||!gate())return;
 try{
  const r=await api('study/tree?all=1'),ns=r.nodes;
  const current=branch?.id||topic.id;
  const label=n=>(n.archived?'[הוסר] ':'')+(n.kind==='topic'?'סוגיה: ':n.kind==='chapter'?'פרק: ':'ענף: ')+n.payload.title;
  const opts=Object.fromEntries(ns.filter(n=>n.topicId===topic.id||n.kind==='topic').map(n=>[n.id,label(n)]));
  modal('ניהול מבנה ותוכן',`<p>אפשר לשנות כותרות, סדר, גוף הענף ומראי מקומות, להוסיף פרקים וענפים ולהסירם מהציבור. הסרה הפיכה: הדיונים, התמציות והגרסאות נשמרים.</p><form id="studyPickNode" class="formgrid">${sel('בחירת פריט','nodeId',opts,current)}${end('עריכת הפריט')}</form><div class="study-buttons">${studyButton('addStudyTopic','סוגיה חדשה')}${studyButton('addStudyChapter','פרק חדש')}${studyButton('addStudyBranch','ענף חדש')}${studyButton('editStudyEvidence','כרטיסי ראיות')}${topic.id==='bein-hashmashot'?studyButton('editStudyComparison','מפת השיטות'):''}</div>`);
  wire('#studyPickNode',async f=>editStudyNode(ns,ns.find(n=>n.id===val(f,'nodeId'))));
  $('#addStudyTopic').onclick=()=>editStudyNode(ns,null,'topic');
  $('#addStudyChapter').onclick=()=>editStudyNode(ns,null,'chapter');
  $('#addStudyBranch').onclick=()=>editStudyNode(ns,null,'branch');
  $('#editStudyEvidence').onclick=()=>studyManageResources('evidence');
  if($('#editStudyComparison'))$('#editStudyComparison').onclick=()=>studyManageResources('comparison');
 }catch(e){toast(e.message)}
}
function editStudyNode(ns,n,kind=n?.kind){
 const p=n?.payload||{},tid=n?.topicId||topic.id;
 const parents=kind==='chapter'?ns.filter(v=>v.kind==='topic'&&v.id===tid):kind==='branch'?ns.filter(v=>v.kind==='chapter'&&v.topicId===tid&&!v.archived):[];
 const parent=n?.parentId|| (kind==='branch'?chapter?.id:tid)||parents[0]?.id;
 if(kind!=='topic'&&!parents.length){toast('יש ליצור או להשיב פרק מתאים תחילה.');return}
 const defaults={pro:'צד א׳',con:'צד ב׳',other:'צד נוסף'};
 modal((n?'עריכה':'יצירה')+' — '+({topic:'סוגיה',chapter:'פרק',branch:'ענף'}[kind]),`<form id="studyNodeForm" class="formgrid">${field('כותרת','title','text',p.title||'','required maxlength="200"')}${kind==='topic'?'':sel('מיקום','parentId',Object.fromEntries(parents.map(x=>[x.id,x.payload.title])),parent)}${field('מספר סדר (נמוך קודם)','rank','number',n?.rank??(Math.max(-10,...ns.filter(x=>x.kind===kind&&x.parentId===(parent||null)).map(x=>x.rank))+10),'required min="0" max="100000" step="1"')}${kind==='topic'?area('פתיחה לסוגיה','intro',p.intro||'','maxlength="12000"')+(data.topics.find(t=>t.id===tid)?.legacyDemo?`<label><input type="checkbox" name="hideDemo" ${p.hideDemo?'checked':''}> הסתרת עמדות ההדגמה המקוריות (החומר נשמר)</label>`:''):kind==='chapter'?`<label><input type="checkbox" name="secondary" ${p.secondary?'checked':''}> פרק נספח</label>`:field('כותרת קצרה','shortTitle','text',p.shortTitle||p.title||'','required maxlength="200"')+area('כותרת משנה','subtitle',p.subtitle||'','maxlength="2000"')+area('נקודת המחלוקת — נוסח היסוד','summary',p.summary||'','required maxlength="8000"')+area('הערת העורך','editorNote',p.editorNote||'','maxlength="8000"')+area('נקודות מוסכמות — שורה לכל נקודה','agreements',(p.agreements||[]).join('\n'))+area('שאלות לבירור — שורה לכל שאלה','questions',(p.questions||[]).join('\n'))+sel('מצב','status',{open:'בבירור',disputed:'במחלוקת',agreed:'סוכם'},p.status||'open')+`<details><summary>מקורות, טענות פתיחה, שמות הצדדים והפניות (עריכה מובנית)</summary>${area('מקורות — רשימת JSON של title, url, kind','references',JSON.stringify(p.references||[],null,2),'rows="8"')}${area('טענות — רשימת JSON של label, text','arguments',JSON.stringify(p.arguments||[],null,2),'rows="8"')}${area('שמות הצדדים — pro, con, other','sides',JSON.stringify(p.sides||defaults,null,2),'rows="5"')}${area('ענפים מקבילים — מזהה בכל שורה','related',(p.related||[]).join('\n'))}<p class="muted">תקציר שנערך בנפרד בכפתור עריכת תקציר בענף גובר על נוסח היסוד.</p></details>`}${n?`<label><input type="checkbox" name="archived" ${n.archived?'checked':''}> הסרה מהציבור (אפשר להשיב)</label><button type="button" id="studyStructureHistory" class="btn outline">היסטוריית הפריט</button>`:''}${end('שמירה')}</form>`);
 if($('#studyStructureHistory'))$('#studyStructureHistory').onclick=()=>studyHistory('node',n.id);
 wire('#studyNodeForm',async f=>{
  const payload={title:val(f,'title')};
  if(kind==='topic'){payload.intro=val(f,'intro');payload.hideDemo=f.has('hideDemo')}
  if(kind==='chapter')payload.secondary=f.has('secondary');
  if(kind==='branch'){
   try{Object.assign(payload,{shortTitle:val(f,'shortTitle'),subtitle:val(f,'subtitle'),summary:val(f,'summary'),editorNote:val(f,'editorNote'),agreements:lines(val(f,'agreements')),questions:lines(val(f,'questions')),status:val(f,'status'),references:JSON.parse(val(f,'references')),arguments:JSON.parse(val(f,'arguments')),sides:JSON.parse(val(f,'sides')),related:lines(val(f,'related'))})}catch{throw Error('יש לבדוק את צורת הרשימות המובנות.')}
  }
  if(f.has('archived')&&!n?.archived&&!confirm('להסיר את הפריט וכל ענפיו מהציבור? אפשר להשיבו.'))return;
  const r=await api('study/structure','PUT',{id:n?.id||null,kind,parentId:val(f,'parentId')||null,rank:Number(val(f,'rank')),archived:f.has('archived'),payload,expectedUpdatedAt:n?.updatedAt||null});
  close();await loadStudyTree();select(kind==='topic'&&!f.has('archived')?r.id:tid,kind==='branch'&&!f.has('archived')?r.id:null);toast('המבנה נשמר.');
 });
}
async function studyManageResources(kind){
 if(me?.role!=='admin'||!gate())return;
 const tid=topic.id;
 try{
  const r=await api('study/tree?all=1');
  if(topic.id!==tid)return;
  const resources=r.resources.filter(x=>x.kind===kind&&x.topicId===tid);
  if(kind==='comparison'){editStudyResource(resources[0]||null,kind,resources);return}
  modal('ניהול כרטיסי ראיות',`<p>אפשר להוסיף ראיה או דחייה, לקשר לכמה ענפים, לשנות את לשונה ומקורותיה, להסיר ולהשיב לפרסום.</p>${resources.length?`<form class="formgrid" id="studyResourcePicker">${sel('בחירת כרטיס','id',Object.fromEntries(resources.map(x=>[x.id,(x.archived?'[הוסר] ':'')+x.payload.title])),resources[0].id)}${end('עריכת הכרטיס')}</form>`:''}${studyButton('newStudyResource','כרטיס ראיה חדש')}`);
  if($('#studyResourcePicker'))wire('#studyResourcePicker',async f=>editStudyResource(resources.find(x=>x.id===val(f,'id')),kind,resources));
  $('#newStudyResource').onclick=()=>editStudyResource(null,kind,resources);
 }catch(e){toast(e.message)}
}
function editStudyResource(resource,kind,resources){
 const p=resource?.payload||{},tid=topic.id;
 const refs=new Set(p.branches||[]);
 const branches=flat(topic);
 modal(kind==='evidence'?'עריכת כרטיס ראיה':'עריכת מפת השיטות',`<form class="formgrid" id="studyResourceForm">${kind==='evidence'?field('כותרת','title','text',p.title||'','required maxlength="300"')+field('מדור (למשל ראשונים, אחרונים, מציאות)','category','text',p.category||'','required maxlength="200"')+area('מראי מקומות','source',p.source||'','required maxlength="8000"')+area('צד הראיה','claim',p.claim||'','required maxlength="12000" rows="6"')+area('תשובה ודחייה','reply',p.reply||'','maxlength="12000" rows="6"')+area('מצב אימות המקור','state',p.state||'','maxlength="2000"')+`<h3>ענפים שבהם תופיע הראיה</h3><div class="study-ref-picker">${topic.chapters.map(c=>`<details ${c.branches.some(b=>refs.has(b.id))?'open':''}><summary>${esc(c.title)}</summary>${c.branches.map(b=>`<label><input type="checkbox" name="refs" value="${esc(b.id)}" ${refs.has(b.id)?'checked':''}> ${esc(b.shortTitle||b.title)}</label>`).join('')}</details>`).join('')}</div>`:area('פתיחת מפת השיטות','intro',p.intro||'','maxlength="12000"')+area('הערת העורך','note',p.note||'','maxlength="8000"')+area('שיטות וקישורים — עריכה מובנית (model, explain, question, core, cells)','rows',JSON.stringify(p.rows||[],null,2),'rows="15" required')+area('ענפים כלליים — מזהה בכל שורה','cross',(p.cross||[]).join('\n'))}${field('סדר הופעה','rank','number',resource?.rank??(Math.max(-10,...resources.map(x=>x.rank))+10),'required min="0" max="100000" step="1"')}${resource?`<label><input type="checkbox" name="archived" ${resource.archived?'checked':''}> הסרה מהציבור (אפשר להשיב)</label><button type="button" class="btn outline" id="studyResourceHistory">היסטוריה</button>`:''}${end('שמירה')}</form>`);
 if($('#studyResourceHistory'))$('#studyResourceHistory').onclick=()=>studyHistory('resource',resource.id);
 wire('#studyResourceForm',async f=>{
  let payload;
  if(kind==='evidence')payload={title:val(f,'title'),category:val(f,'category'),source:val(f,'source'),claim:val(f,'claim'),reply:val(f,'reply'),state:val(f,'state'),branches:[...new Set([...f.getAll('refs'),...p.branches?.filter(x=>!branches.some(b=>b.b.id===x))||[]])]};
  else{try{payload={intro:val(f,'intro'),note:val(f,'note'),rows:JSON.parse(val(f,'rows')),cross:lines(val(f,'cross'))}}catch{throw Error('מפת השיטות אינה תקינה. יש לבדוק את הרשימה המובנית.')}}
  if(f.has('archived')&&!resource?.archived&&!confirm('להסיר מהציבור? אפשר להשיב.'))return;
  const bid=branch?.id||null;
  await api('study/resource','PUT',{id:resource?.id||null,topicId:tid,kind,rank:Number(val(f,'rank')),archived:f.has('archived'),payload,expectedUpdatedAt:resource?.updatedAt||null});
  close();await loadStudyTree();select(tid,bid);toast('התוכן נשמר.');
 });
}
notice('טוען את בית המדרש…');label();
(async()=>{try{await refreshMe();await loadStudyTree();}finally{booting=false;fromHash();label();if(preview)notice('');updateStudyBadge()}})().catch(e=>{notice('אירעה תקלה בטעינת האתר. נסו לרענן את הדף.');console.error(e)});
setInterval(()=>{if(!document.hidden)updateStudyBadge()},60000);
})();
