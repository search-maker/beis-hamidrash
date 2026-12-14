(function pluginApp(){
 "use strict";
 const C=globalThis.BMCore,$=id=>document.getElementById(id),out=$("results"),status=$("status");
 const types={node:"פרקים וענפים",resource:"ראיות ומקורות",position:"עמדות",comment:"הערות ומענים",summary:"תמציות",proof:"פלפול על ראיות"};
 let ready=false,seq=0,refSeq=0,route=null,history=[],lastRef="",theme={},busy=false;
 const host=()=>window.Otzaria;
 const call=(...args)=>host().call(...args);
 const note=t=>status.textContent=t;
 const el=(tag,t="",className="")=>{const n=document.createElement(tag);if(t)n.textContent=t;if(className)n.className=className;return n};
 function button(t,fn,cls=""){const b=el("button",t,cls);b.type="button";b.addEventListener("click",async()=>{if(b.disabled)return;b.disabled=true;try{await fn()}catch(e){note(error(e))}finally{b.disabled=false}});return b}
 function error(e){const t=e?.message||String(e||"");return /forbidden|permission|denied|403/i.test(t)?"גישת הרשת או ההרשאה לא אושרה. אפשר להשתמש באתר המלא או לבדוק את הרשאות התוסף.":t||"אירעה שגיאה. נסו שוב."}
 function array(x,key){if(!Array.isArray(x?.[key]))throw Error("מבנה התשובה אינו תקין.");return x[key]}
 function check(r){if(!r?.success)throw Error(r?.error?.message||"הפעולה לא הצליחה באוצריא.");return r.data}
 async function openSite(url=C.SITE+"/"){if(!ready)throw Error("אוצריא טרם מוכנה.");if(check(await call("app.openUrl",{url}))!==true)note("פתיחת הדפדפן לא אושרה.");}
 function textBlock(t){const p=el("p","","content");t=C.str(t);let start=0;
  for(const hit of (globalThis.TorahRefs?.find(t)||[]).slice(0,80)){
   p.append(document.createTextNode(t.slice(start,hit.start)),button(hit.text,()=>resolve(hit.text),"link"));start=hit.end;
  }p.append(document.createTextNode(t.slice(start)));return p;
 }
 function card(title,body,buttons=[]){const a=el("article","","card");if(title)a.append(el("h3",title));if(body)a.append(textBlock(body));if(buttons.length){const r=el("div","","row");r.append(...buttons);a.append(r)}return a}
 function heading(t,url){out.append(el("h2",t));if(url)out.append(button("פתיחה באתר / השתתפות",()=>openSite(url),"primary"))}
 function more(label,route){out.append(button(label,()=>go(route,false)))}
 const get=(p,q)=>C.getJSON(call,p,q);
 async function go(next,push=true){
  if(!ready)return;
  if(push&&route)history.push(route);
  route=next;$("back").hidden=history.length===0;
  const token=++seq;out.replaceChildren();out.setAttribute("aria-busy","true");note("טוען…");
  const current=()=>seq===token;
  try{
   if(next.mode==="home"){
    const data=await get("study/directory",{offset:next.offset||0});if(!current())return;
    heading("כל הסוגיות");
    for(const t of array(data,"topics"))if(C.validId(t.id)&&!t.archived){out.append(card(C.str(t.payload?.title)||"סוגיה",C.str(t.payload?.intro),[button("פרקים וענפים",()=>go({mode:"topic",topic:t.id,title:t.payload?.title})),button("מה נתחדש",()=>go({mode:"activity",topic:t.id,title:t.payload?.title})),button("באתר",()=>openSite(C.link(t.id)))]))}
    if(!out.querySelector("article"))out.append(el("p","אין סוגיות להצגה."));
    if(next.offset)more("עמוד קודם",{...next,offset:Math.max(0,next.offset-100)});if(data.more)more("עמוד נוסף",{...next,offset:(next.offset||0)+100});
   }else if(next.mode==="search"){
    const data=await get("community/search",{q:next.q,offset:next.offset||0});if(!current())return;
    heading("תוצאות חיפוש: "+next.q);
    for(const r of array(data,"results")){
     if(!C.validId(r.topic_id))continue;
     const buttons=[];
     if(r.type==="node"&&r.kind==="topic")buttons.push(button("עיון בסוגיה",()=>go({mode:"topic",topic:r.topic_id,title:r.title})));
     else if(r.type==="node"&&r.kind==="branch"||r.branch_id){const bid=r.branch_id||r.id;if(C.validId(bid))buttons.push(button("עיון בענף",()=>go({mode:"branch",topic:r.topic_id,branch:bid,title:r.type==="node"?r.title:"ענף הסוגיה"})))}
     else if(r.type==="node"&&r.kind==="chapter")buttons.push(button("עיון בפרקי הסוגיה",()=>go({mode:"topic",topic:r.topic_id,title:r.title})));
     buttons.push(button("למקום המדויק באתר",()=>openSite(C.resultLink(r))));
     out.append(card((types[r.type]||"תוצאה")+" · "+(C.str(r.title)||C.str(r.name)||"ללא כותרת"),C.str(r.excerpt),buttons))
    }
    if(!out.querySelector("article"))out.append(el("p","לא נמצאו תוצאות. נסו מילה קצרה יותר או מראה מקום בנוסח אחר."));
    if(next.offset)more("עמוד קודם",{...next,offset:Math.max(0,next.offset-25)});if(data.more)more("תוצאות נוספות",{...next,offset:(next.offset||0)+25});
   }else if(next.mode==="topic"){
    const data=await get("study/tree",{topicId:next.topic,offset:next.offset||0});if(!current())return;
    heading(C.str(next.title)||"סוגיה",C.link(next.topic));
    out.append(button("מה נתחדש בסוגיה",()=>go({mode:"activity",topic:next.topic,title:next.title})));
    const nodes=array(data,"nodes").filter(n=>C.validId(n.id)&&!n.archived);
    for(const n of nodes.filter(n=>n.kind!=="topic")){
     const title=(n.kind==="chapter"?"פרק: ":"ענף: ")+C.str(n.payload?.title);
     const a=card(title,C.str(n.payload?.summary||n.payload?.intro),[n.kind==="branch"?button("קריאת הענף",()=>go({mode:"branch",topic:next.topic,branch:n.id,title:n.payload?.title})):button("לפרק באתר",()=>openSite(C.link(next.topic,n.id)))]);
     if(n.kind==="branch")a.append(button("פתיחה באתר",()=>openSite(C.link(next.topic,n.id))));out.append(a);
    }
    for(const r of array(data,"resources"))if(C.validId(r.id)&&!r.archived&&r.kind==="evidence"){
     const p=r.payload||{},reference=[p.book,p.locator].filter(x=>typeof x==="string"&&x).join(" "),buttons=[button("לראיה באתר",()=>openSite(C.link(next.topic,"","resource",r.id)))];
     if(reference)buttons.unshift(button("פתח מראה מקום",()=>resolve(reference)));
     out.append(card("ראיה: "+C.str(p.title),[p.source,p.quotation,p.claim,p.reply].filter(x=>typeof x==="string"&&x).join("\n"),buttons));
    }
    if(next.offset)more("עמוד קודם",{...next,offset:Math.max(0,next.offset-60)});if(data.more)more("פרקים ומקורות נוספים",{...next,offset:(next.offset||0)+60});
   }else if(next.mode==="branch"){
    const data=await get("branch",{id:next.branch,public:1,offset:next.offset||0,commentOffset:next.commentOffset||0});if(!current())return;
    heading(C.str(next.title)||"ענף",C.link(next.topic,next.branch));
    if(data.editorial?.summary)out.append(card("תקציר הגבאי",C.str(data.editorial.summary)));
    for(const m of array(data,"messages")){
     const p=m.position;const a=card(C.str(m.name)||"משתתף",p?[p.thesis,p.evidence,p.rebuttal,...(Array.isArray(p.sources)?p.sources.filter(x=>typeof x==="string"):[])].filter(x=>typeof x==="string"&&x).join("\n\n"):"");
     if(p&&C.validId(p.id))a.append(button("לעמדה באתר",()=>openSite(C.link(next.topic,next.branch,"position",p.id,m.userId))));
     for(const c of (Array.isArray(m.replies)?m.replies:[])){if(c.hidden)continue;const d=el("div","","card branch-body");d.append(el("b","הערה"),textBlock(c.text));if(C.validId(c.id))d.append(button("להערה באתר",()=>openSite(C.link(next.topic,next.branch,"comment",c.id,m.userId))));a.append(d)}
     out.append(a)
    }
    if(!out.querySelector("article"))out.append(el("p","אין עדיין דברי משתתפים בענף זה."));
    if(next.commentOffset)more("הערות קודמות",{...next,commentOffset:Math.max(0,next.commentOffset-500)});if(data.moreComments)more("הערות נוספות",{...next,commentOffset:(next.commentOffset||0)+500});
    if(next.offset)more("משתתפים קודמים",{...next,offset:Math.max(0,next.offset-30),commentOffset:0});if(data.moreAuthors)more("משתתפים נוספים",{...next,offset:(next.offset||0)+30,commentOffset:0});
   }else if(next.mode==="activity"){
    const data=await get("study/activity",{nodeId:next.topic,before:next.before});if(!current())return;
    heading("מה נתחדש · "+(C.str(next.title)||"סוגיה"),C.link(next.topic));
    const events=array(data,"events");
    for(const e of events){
     const label=types[e.type]||({"editorial":"תקציר הגבאי","node":"מבנה הסוגיה"}[e.type]||"עדכון");
     let date="";try{date=new Date(e.date).toLocaleString("he-IL")}catch{}
     const href=C.link(next.topic,e.kind==="topic"?"":(e.kind==="branch"||e.kind==="chapter"?e.nodeId:""),e.type,e.entityId,e.type==="proof"?e.resourceId:e.authorId);
     out.append(card(C.str(e.title)||label,[label,C.str(e.actor),date].filter(Boolean).join(" · "),[button("למקום באתר",()=>openSite(href))]));
    }
    if(!events.length)out.append(el("p","אין עדכונים להצגה."));
    if(data.more&&events.length&&Number.isSafeInteger(events[events.length-1].id))out.append(button("עדכונים קודמים",()=>go({...next,before:events[events.length-1].id})));
   }
   if(current())note("");
  }catch(e){if(current()){out.replaceChildren(card("לא ניתן לטעון את התוכן",error(e),[button("נסה שוב",()=>go(next,false)),button("פתח את האתר",()=>openSite(C.link(next.topic,next.branch)))]));note("הטעינה לא הושלמה.")}}
  finally{if(current())out.setAttribute("aria-busy","false")}
 }
 async function resolve(value){
  const q=C.query(value);if(q.length<2){note("יש לכתוב מראה מקום.");return}
  $("refPanel").open=true;$("ref").value=q;const target=$("refResults"),token=++refSeq;target.replaceChildren(el("p","מחפש בספרייה…"));
  try{
   const hits=check(await call("library.resolveRef",{ref:q,limit:8}));if(token!==refSeq)return;
   target.replaceChildren();if(!Array.isArray(hits)||!hits.length){target.append(el("p","לא נמצא מראה מקום מתאים. נסו נוסח אחר."));return}
   for(const h of hits){const p=C.openParams(h);if(!p)continue;const label=[C.str(h.title),C.str(h.reference)].filter(Boolean).join(" · ")||q;
    target.append(button(label+(h.isSourceLine?"":" (התאמה ברמת כותרת)"),async()=>{if(check(await call("reader.openBook",p))!==true)throw Error("אוצריא לא הצליחה לפתוח את הספר. בחרו התאמה אחרת.")}))
   }
   if(!target.children.length)target.append(el("p","לא נמצאה התאמה שניתן לפתוח."));
  }catch(e){if(token===refSeq)target.replaceChildren(el("p",error(e)))}
 }
 function setRef(r){const s=C.refText(r);if(s){lastRef=s;$("context").textContent="מקום לימוד אחרון: "+s+" · לא נשלח לאתר.";}}
 async function fromCurrent(){
  if(!ready)return;
  try{const r=check(await call("reader.getCurrentRef"));setRef(r)}catch{}
  if(lastRef){$("q").value=lastRef;$("q").focus();note("מראה המקום הוכנס לשדה. לחצו חיפוש כדי לשלוח אותו לאתר.");return}
  try{const d=check(await call("reader.getCurrentState"));const tabs=Array.isArray(d?.openTabs)?d.openTabs.filter(t=>t.currentRef||t.book):[];if(tabs.length===1){$("q").value=C.query(tabs[0].currentRef||tabs[0].book);$("q").focus();return}}catch{}
  note("לא זוהה מקום לימוד. הזינו מראה מקום בחיפוש.");
 }
 function applyTheme(t){if(!t)return;const root=document.documentElement.style,c=t.colorScheme||{};for(const [key,name] of Object.entries({surface:"surface",onSurface:"on-surface",primary:"primary",outline:"outline"}))if(typeof c[key]==="string")root.setProperty("--color-"+name,c[key]);const font=t.typography?.uiFontFamily;if(typeof font==="string"&&font)root.setProperty("--font-ui",font+", Arial, sans-serif")}
 $("home").onclick=()=>go({mode:"home"});$("site").onclick=()=>openSite().catch(e=>note(error(e)));$("back").onclick=()=>{if(history.length)go(history.pop(),false)};
 $("current").onclick=()=>fromCurrent().catch(e=>note(error(e)));
 $("search").onsubmit=e=>{e.preventDefault();const q=C.query($("q").value);if(q.length<2){note("יש להזין לפחות שני תווים.");return}go({mode:"search",q})};
 $("reference").onsubmit=e=>{e.preventDefault();if(ready)resolve($("ref").value)};
 if(!host()){note("התוסף מיועד להפעלה בתוך אוצריא. התקינו את קובץ התוסף מתוך התוכנה.");return}
 host().on("plugin.boot",p=>{ready=true;applyTheme(p?.theme);go({mode:"home"},false)});
 host().on("theme.changed",applyTheme);host().on("reader.current_ref_changed",setRef);
})();
