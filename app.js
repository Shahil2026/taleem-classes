// ================= Taleem Classes — App Logic =================
"use strict";
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const inr=n=>"₹"+Number(n||0).toLocaleString("en-IN");

// ---------- Data layer (localStorage; Supabase-ready) ----------
const DB_KEY="taleem_classes_db_v1";
let DB=null;
const BANNER_DEFAULT={title:"🎓 Taleem Classes me\nSwagat hai!",
  subtitle:"Ghar baithe padhai — video lessons, notes aur test, sab ek hi app me.",
  button:"Courses Dekho ›",preset:"indigo",color:"",image:""};
// Purana default subtitle (v1.0/v1.1) saved ho to naya wala dikhao —
// sirf dikhawa badla hai, saved data ko haath nahi lagaya.
const BANNER_OLD_SUB="Apne course yahan add karein — Admin Panel se course aur ye banner dono customize karein.";
function effectiveBanner(){const b={...BANNER_DEFAULT,...(DB.settings.banner||{})};
  if(b.subtitle===BANNER_OLD_SUB)b.subtitle=BANNER_DEFAULT.subtitle;return b;}
const BANNER_PRESETS={
  indigo:{name:"Indigo + Mint",css:"linear-gradient(120deg,#141d5c,#2b3a9e 55%,#0da888)"},
  maroon:{name:"Maroon + Gold",css:"linear-gradient(120deg,#4a0e18,#7f1d2d 55%,#b45309)"},
  teal:{name:"Teal Green",css:"linear-gradient(120deg,#042f2e,#0f766e 55%,#14b8a6)"},
  sunset:{name:"Orange + Pink",css:"linear-gradient(120deg,#9a3412,#ea580c 50%,#db2777)"},
  royal:{name:"Royal Blue",css:"linear-gradient(120deg,#172554,#1d4ed8 55%,#38bdf8)"},
  dark:{name:"Dark Premium",css:"linear-gradient(120deg,#111827,#1f2937 55%,#92600a)"}
};
function defaultDB(){return{
  dataVersion:2,
  settings:{appName:"Taleem Classes",upiId:"",support:"",adminPinHash:"",banner:{...BANNER_DEFAULT}},
  courses:[],students:[],enrollments:[],coupons:[],announcements:[],
  progress:{},quizAttempts:[],bookmarks:[]
};}
function loadDB(){
  try{DB=JSON.parse(localStorage.getItem(DB_KEY))||defaultDB();}catch(e){DB=defaultDB();}
  if(!DB.settings)DB=defaultDB();
  if(!DB.settings.banner)DB.settings.banner={...BANNER_DEFAULT};
  // Migration v2 (Salman ki demand): purane version ke 29 seeded free course
  // (id f01..f29) existing installs se bhi hata do. Admin ke add kiye course,
  // students, settings, coupons, announcements sab surakshit rehte hain —
  // sirf seeded course aur unse judi enrollment/progress saaf hoti hai.
  if((DB.dataVersion||1)<2){
    const seeded=new Set(Array.from({length:29},(_,i)=>"f"+String(i+1).padStart(2,"0")));
    DB.courses=(DB.courses||[]).filter(c=>!seeded.has(c.id));
    DB.enrollments=(DB.enrollments||[]).filter(e=>!seeded.has(e.courseId));
    DB.quizAttempts=(DB.quizAttempts||[]).filter(a=>!seeded.has(a.courseId));
    Object.keys(DB.progress||{}).forEach(k=>{if(seeded.has(k.split(":").pop()))delete DB.progress[k];});
    DB.dataVersion=2;
  }
  saveDB();
}
function saveDB(){try{localStorage.setItem(DB_KEY,JSON.stringify(DB));}catch(e){toast("⚠️ Phone ki storage bhar gayi hai — kuch badi photo/file hatao");}}

// ---------- Supabase server sync ----------
// Course, banner, settings, announcements, coupons, students, enrollments,
// progress — sab server par. Upload ki hui video/PDF/photo Storage bucket
// "tc-files" me jati hai, taaki har student ke phone par chale.
// Internet na ho to phone me saved (cached) data chalta hai; likha hua kaam
// pending queue me rehta hai aur online hote hi server par chala jata hai.
// Admin PIN sirf isi phone par rehta hai, server par kabhi nahi jata.
const SB_URL=(window.TC_CONFIG&&TC_CONFIG.SUPABASE_URL||"").replace(/\/+$/,"");
const SB_KEY=(window.TC_CONFIG&&TC_CONFIG.SUPABASE_ANON_KEY||"");
const SB_ON=!!(SB_URL&&SB_KEY);
const SB_MAX_FILE=50*1024*1024; // Supabase free plan: ek file zyada se zyada 50 MB
let sbSyncing=false, sbLastOk=0;
function sbHeaders(extra){return Object.assign({apikey:SB_KEY,Authorization:"Bearer "+SB_KEY,"Content-Type":"application/json"},extra||{});}
async function sbFetch(path,opts){
  opts=opts||{};
  const ctl=new AbortController();const timer=setTimeout(()=>ctl.abort(),25000);
  try{
    const r=await fetch(SB_URL+path,{method:opts.method||"GET",headers:sbHeaders(opts.headers),
      body:opts.body!==undefined?JSON.stringify(opts.body):undefined,signal:ctl.signal});
    const txt=await r.text();
    let data=null;try{data=txt?JSON.parse(txt):null;}catch(e){}
    if(!r.ok)throw new Error("Server error "+r.status+(data&&data.message?": "+data.message:""));
    return data;
  }finally{clearTimeout(timer);}
}
// --- pending queue (offline likha kaam) ---
function sbPending(){try{return JSON.parse(localStorage.getItem("tc_pending_ops")||"[]");}catch(e){return[];}}
function sbSetPending(q){try{localStorage.setItem("tc_pending_ops",JSON.stringify(q));}catch(e){}}
async function sbWriteNow(method,path,body,prefer){
  return sbFetch(path,{method,body,headers:{Prefer:prefer||"return=minimal"}});
}
function sbWrite(method,path,body,prefer){
  if(!SB_ON)return Promise.resolve(false);
  return sbWriteNow(method,path,body,prefer).then(()=>true).catch(e=>{
    // Network band ho to queue me daal do; server ki galti (4xx) queue nahi hoti
    if(!/^Server error 4/.test(e.message||"")){
      const q=sbPending();q.push({m:method,p:path,b:body,pr:prefer});sbSetPending(q.slice(-200));
    }else console.warn("Taleem sync:",e.message);
    return false;
  });
}
async function sbFlushPending(){
  let q=sbPending();
  while(q.length){
    const op=q[0];
    try{await sbWriteNow(op.m,op.p,op.b,op.pr);}
    catch(e){
      if(/^Server error 4/.test(e.message||"")){q.shift();sbSetPending(q);continue;}
      return false; // abhi bhi offline
    }
    q.shift();sbSetPending(q);
  }
  return true;
}
// --- app <-> server field mapping ---
const courseToRow=c=>({id:c.id,title:c.title,cat:c.cat,src:c.src||"Taleem Classes",emoji:c.emoji||"📚",
  color:c.color||"",type:c.type||"video",free:!!c.free,price:c.price||0,discount:c.discount||0,
  rating:c.rating||4.8,descr:c.desc||"",url:c.url||"",theme:c.thumb||"",
  lessons:c.lessons||[],quiz:c.quiz||[]});
const rowToCourse=r=>({id:r.id,title:r.title,cat:r.cat,src:r.src,emoji:r.emoji,color:r.color,
  type:r.type||"video",free:!!r.free,price:r.price||0,discount:r.discount||0,rating:r.rating||4.8,
  desc:r.descr||"",url:r.url||"",thumb:r.theme||"",lessons:r.lessons||[],quiz:r.quiz||[]});
const enrollToRow=e=>({id:e.id,course_id:e.courseId,name:e.name,mobile:e.mobile,amount:e.amount||0,
  utr:e.utr||"",coupon:e.coupon||"",status:e.status||"pending"});
const rowToEnroll=r=>({id:r.id,courseId:r.course_id,name:r.name,mobile:r.mobile,amount:r.amount||0,
  utr:r.utr||"",coupon:r.coupon||"",status:r.status||"pending",
  at:r.created_at?Date.parse(r.created_at):Date.now()});
const UPSERT="resolution=merge-duplicates,return=minimal";
function pushCourse(c){if(c)sbWrite("POST","/rest/v1/tc_courses",courseToRow(c),UPSERT);}
function pushSettings(){
  if(!SB_ON)return;
  const s=DB.settings;
  sbWrite("POST","/rest/v1/tc_settings",[
    {key:"appName",value:s.appName||"Taleem Classes"},
    {key:"upiId",value:s.upiId||""},
    {key:"support",value:s.support||""},
    {key:"banner",value:JSON.stringify(s.banner||BANNER_DEFAULT)}
  ],UPSERT);
}
function pushAnnouncement(a){sbWrite("POST","/rest/v1/tc_announcements",{id:a.id,title:a.title,body:a.body},UPSERT);}
function pushCoupon(c){sbWrite("POST","/rest/v1/tc_coupons",{code:c.code,off:c.off,active:c.active!==false},UPSERT);}
function pushStudent(s){sbWrite("POST","/rest/v1/tc_students",{mobile:s.mobile,name:s.name},UPSERT);}
function pushEnrollment(e){sbWrite("POST","/rest/v1/tc_enrollments",enrollToRow(e),UPSERT);}
function pushProgress(mobile,cid){
  if(!mobile||!cid)return;
  const done=DB.progress[mobile+":"+cid]||[];
  const scores=DB.quizAttempts.filter(a=>a.mobile===mobile&&a.courseId===cid)
    .map(a=>({score:a.score,total:a.total,at:a.at}));
  sbWrite("POST","/rest/v1/tc_progress",
    {id:mobile+":"+cid,mobile,course_id:cid,done,quiz_scores:scores,updated_at:new Date().toISOString()},UPSERT);
}
// --- file upload (Storage bucket tc-files) ---
function sbPublicUrl(path){return SB_URL+"/storage/v1/object/public/tc-files/"+path;}
function sbPathFromUrl(u){
  const marker="/storage/v1/object/public/tc-files/";
  const i=String(u||"").indexOf(marker);
  return i<0?null:decodeURIComponent(String(u).slice(i+marker.length));
}
function uploadToStorage(file,folder,onProgress){
  return new Promise((resolve,reject)=>{
    if(!SB_ON)return reject(new Error("Server juda nahi hai"));
    if(file.size>SB_MAX_FILE)return reject(new Error("File 50 MB se badi hai — chhoti file upload karo (free server ki limit hai)"));
    const ext=(file.name&&file.name.includes("."))?file.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g,""):"bin";
    const path=folder+"/"+Date.now()+"-"+uid()+"."+(ext||"bin");
    const xhr=new XMLHttpRequest();
    xhr.open("POST",SB_URL+"/storage/v1/object/tc-files/"+path);
    xhr.setRequestHeader("apikey",SB_KEY);
    xhr.setRequestHeader("Authorization","Bearer "+SB_KEY);
    xhr.setRequestHeader("x-upsert","true");
    if(file.type)xhr.setRequestHeader("Content-Type",file.type);
    xhr.upload.onprogress=e=>{if(e.lengthComputable&&onProgress)onProgress(Math.round(e.loaded/e.total*100));};
    xhr.onload=()=>{
      if(xhr.status>=200&&xhr.status<300)resolve(sbPublicUrl(path));
      else reject(new Error("Upload nahi hua (server "+xhr.status+") — internet check karke dobara try karo"));
    };
    xhr.onerror=()=>reject(new Error("Upload nahi hua — internet band lagta hai. Online hokar dobara try karo"));
    xhr.send(file);
  });
}
function deleteFromStorage(urls){
  const paths=(urls||[]).map(sbPathFromUrl).filter(Boolean);
  if(paths.length)sbWrite("DELETE","/storage/v1/object/tc-files",{prefixes:paths});
}
function dataUrlToBlob(d){
  const [head,b64]=d.split(","),mime=(head.match(/data:([^;]+)/)||[])[1]||"image/jpeg";
  const bin=atob(b64),arr=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);
  return new Blob([arr],{type:mime});
}
// --- server se taaza data ---
async function sbPullAll(){
  const [courses,students,enrollments,coupons,announcements,settings,progress]=await Promise.all([
    sbFetch("/rest/v1/tc_courses?select=*&order=created_at.desc"),
    sbFetch("/rest/v1/tc_students?select=*&order=joined.asc"),
    sbFetch("/rest/v1/tc_enrollments?select=*&order=created_at.desc"),
    sbFetch("/rest/v1/tc_coupons?select=*"),
    sbFetch("/rest/v1/tc_announcements?select=*&order=created_at.desc"),
    sbFetch("/rest/v1/tc_settings?select=*"),
    sbFetch("/rest/v1/tc_progress?select=*")
  ]);
  return{courses:courses||[],students:students||[],enrollments:enrollments||[],
    coupons:coupons||[],announcements:announcements||[],settings:settings||[],progress:progress||[]};
}
async function syncFromServer(){
  if(!SB_ON||sbSyncing)return;
  sbSyncing=true;
  try{
    if(!await sbFlushPending())return; // offline — cached data hi chalega
    let data=await sbPullAll();
    // Pehli baar ka migration: server khaali ho aur is phone par pehle se
    // course/banner/settings bane hon to pehle wo server par chadh jayen,
    // taaki kuch khoye nahi. Students/enrollments/progress merge hote hain.
    let migrated=false;
    if(!data.courses.length&&DB.courses.length){
      for(const c of DB.courses)await sbWriteNow("POST","/rest/v1/tc_courses",courseToRow(c),UPSERT);
      migrated=true;
    }
    if(!data.announcements.length&&DB.announcements.length){
      for(const a of DB.announcements)await sbWriteNow("POST","/rest/v1/tc_announcements",{id:a.id,title:a.title,body:a.body},UPSERT);
      migrated=true;
    }
    if(!data.coupons.length&&DB.coupons.length){
      for(const c of DB.coupons)await sbWriteNow("POST","/rest/v1/tc_coupons",{code:c.code,off:c.off,active:c.active!==false},UPSERT);
      migrated=true;
    }
    const s=DB.settings;
    const bannerCustom=JSON.stringify(s.banner||{})!==JSON.stringify(BANNER_DEFAULT);
    if(!data.settings.length&&(s.upiId||s.support||bannerCustom)){
      await sbWriteNow("POST","/rest/v1/tc_settings",[
        {key:"appName",value:s.appName||"Taleem Classes"},{key:"upiId",value:s.upiId||""},
        {key:"support",value:s.support||""},{key:"banner",value:JSON.stringify(s.banner||BANNER_DEFAULT)}],UPSERT);
      migrated=true;
    }
    const serverMobiles=new Set(data.students.map(x=>x.mobile));
    for(const st of DB.students)if(!serverMobiles.has(st.mobile)){
      await sbWriteNow("POST","/rest/v1/tc_students",{mobile:st.mobile,name:st.name},UPSERT);migrated=true;
    }
    const serverEnroll=new Map(data.enrollments.map(x=>[x.id,x]));
    for(const e of DB.enrollments){
      const srv=serverEnroll.get(e.id);
      if(!srv){await sbWriteNow("POST","/rest/v1/tc_enrollments",enrollToRow(e),UPSERT);migrated=true;}
      else if(srv.status==="pending"&&(e.status==="approved"||e.status==="rejected")){
        await sbWriteNow("POST","/rest/v1/tc_enrollments",enrollToRow(e),UPSERT);migrated=true;
      }
    }
    const serverProg=new Map(data.progress.map(x=>[x.id,x]));
    const localProgKeys=new Set([...Object.keys(DB.progress||{}),
      ...DB.quizAttempts.map(a=>a.mobile+":"+a.courseId)]);
    for(const k of localProgKeys){
      const [mobile,cid]=[k.slice(0,k.indexOf(":")),k.slice(k.indexOf(":")+1)];
      const localDone=DB.progress[k]||[];
      const localScores=DB.quizAttempts.filter(a=>a.mobile===mobile&&a.courseId===cid)
        .map(a=>({score:a.score,total:a.total,at:a.at}));
      const srv=serverProg.get(k);
      const srvDone=(srv&&srv.done)||[],srvScores=(srv&&Array.isArray(srv.quiz_scores))?srv.quiz_scores:[];
      const done=[...new Set([...srvDone,...localDone])];
      const scoreKeys=new Set(srvScores.map(x=>x.at+"_"+x.score));
      const scores=[...srvScores,...localScores.filter(x=>!scoreKeys.has(x.at+"_"+x.score))];
      if(!srv||done.length!==srvDone.length||scores.length!==srvScores.length){
        await sbWriteNow("POST","/rest/v1/tc_progress",
          {id:k,mobile,course_id:cid,done,quiz_scores:scores,updated_at:new Date().toISOString()},UPSERT);
        migrated=true;
      }
    }
    if(migrated)data=await sbPullAll();
    // Server wala data lagao (Admin PIN aur bookmarks phone par hi rehte hain)
    const before=JSON.stringify([DB.courses,DB.announcements,DB.coupons,DB.enrollments,DB.settings.banner,DB.settings.upiId]);
    DB.courses=data.courses.map(rowToCourse);
    DB.students=data.students.map(x=>({name:x.name,mobile:x.mobile,
      joined:x.joined?Date.parse(x.joined):Date.now()}));
    DB.enrollments=data.enrollments.map(rowToEnroll);
    DB.coupons=data.coupons.map(x=>({code:x.code,off:x.off,active:x.active!==false}));
    DB.announcements=data.announcements.map(x=>({id:x.id,title:x.title,body:x.body,
      at:x.created_at?Date.parse(x.created_at):Date.now()}));
    const setMap={};data.settings.forEach(x=>setMap[x.key]=x.value);
    if(data.settings.length){
      DB.settings.appName=setMap.appName||DB.settings.appName;
      DB.settings.upiId=setMap.upiId||"";
      DB.settings.support=setMap.support||"";
      try{if(setMap.banner)DB.settings.banner=JSON.parse(setMap.banner);}catch(e){}
    }
    DB.progress={};DB.quizAttempts=[];
    data.progress.forEach(p=>{
      DB.progress[p.mobile+":"+p.course_id]=Array.isArray(p.done)?p.done:[];
      (Array.isArray(p.quiz_scores)?p.quiz_scores:[]).forEach(q=>
        DB.quizAttempts.push({courseId:p.course_id,mobile:p.mobile,score:q.score,total:q.total,at:q.at}));
    });
    sbLastOk=Date.now();
    saveDB();
    $("#brandName").textContent=DB.settings.appName||"Taleem Classes";
    $("#bellDot").classList.toggle("hidden",!DB.announcements.length);
    const after=JSON.stringify([DB.courses,DB.announcements,DB.coupons,DB.enrollments,DB.settings.banner,DB.settings.upiId]);
    // Chalti hui video/quiz/form ko disturb mat karo — sirf safe screen refresh
    if(before!==after&&$("#modal").classList.contains("hidden")&&
       ["home","courses","mycourses","profile","announce","admin"].includes(curScreen)){
      showScreen(curScreen,false);
    }
  }catch(e){
    // Internet nahi / server nahi mila — cached data chalega, crash nahi hoga
    console.warn("Taleem sync offline:",e.message);
  }finally{sbSyncing=false;}
}

// ---------- File storage (IndexedDB — badi video/PDF ke liye) ----------
// Purane version ki local file ke liye. Nayi upload seedha server (Storage) par jati hai.
function idbOpen(){return new Promise((res,rej)=>{
  const r=indexedDB.open("taleem_files",1);
  r.onupgradeneeded=()=>r.result.createObjectStore("files",{keyPath:"id"});
  r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);
});}
async function idbPut(id,blob,name){const db=await idbOpen();return new Promise((res,rej)=>{
  const tx=db.transaction("files","readwrite");
  tx.objectStore("files").put({id,blob,name:name||"",type:blob.type,size:blob.size,at:Date.now()});
  tx.oncomplete=()=>res(true);tx.onerror=()=>rej(tx.error);
});}
async function idbGet(id){const db=await idbOpen();return new Promise((res,rej)=>{
  const rq=db.transaction("files").objectStore("files").get(id);
  rq.onsuccess=()=>res(rq.result||null);rq.onerror=()=>rej(rq.error);
});}
async function idbDel(id){try{const db=await idbOpen();db.transaction("files","readwrite").objectStore("files").delete(id);}catch(e){}}
let objUrls=[];
function blobUrl(blob){const u=URL.createObjectURL(blob);objUrls.push(u);return u;}
function clearObjUrls(){objUrls.forEach(u=>URL.revokeObjectURL(u));objUrls=[];}
async function sha256(t){try{const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");}catch(e){let h=0;for(const c of t)h=(h*31+c.charCodeAt(0))>>>0;return"h"+h;}}

// ---------- State ----------
let me=null; // {name,mobile}
try{me=JSON.parse(localStorage.getItem("tc_me")||"null");}catch(e){}
let curScreen="home", navStack=[], curCourse=null, curLesson=0;
let catFilter="Sab", tabFilter="all", searchQ="";
let adminUnlocked=false;

function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.remove("hidden");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.add("hidden"),2600);}
function openModal(html){$("#modalCard").innerHTML=html;$("#modal").classList.remove("hidden");}
function closeModal(){$("#modal").classList.add("hidden");}
$("#modal").addEventListener("click",e=>{if(e.target.id==="modal")closeModal();});

// ---------- Navigation ----------
const NAV_SCREENS=["home","courses","mycourses","profile"];
function showScreen(name,push=true){
  if(push&&curScreen!==name)navStack.push(curScreen);
  curScreen=name;
  $$(".screen").forEach(s=>s.classList.add("hidden"));
  $("#screen-"+name).classList.remove("hidden");
  $$(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.nav===name));
  $("#backBtn").classList.toggle("hidden",NAV_SCREENS.includes(name));
  $("#screens").scrollTop=0;
  ({home:renderHome,courses:renderCourses,detail:renderDetail,learn:renderLearn,
    mycourses:renderMy,profile:renderProfile,announce:renderAnnounce,admin:renderAdmin}[name]||(()=>{}))();
}
function goBack(){
  if(!$("#modal").classList.contains("hidden"))return closeModal();
  const prev=navStack.pop()||"home";showScreen(prev,false);
}
window.addEventListener("popstate",()=>goBack());

// ---------- Helpers ----------
const courseById=id=>DB.courses.find(c=>c.id===id);
const myEnroll=cid=>me?DB.enrollments.find(e=>e.courseId===cid&&e.mobile===me.mobile):null;
const isEnrolled=cid=>{const e=myEnroll(cid);return e&&e.status==="approved";};
function finalPrice(c){return Math.max(0,Math.round((c.price||0)*(1-(c.discount||0)/100)));}
function progressPct(cid){
  const c=courseById(cid);if(!c||!me)return 0;
  const done=(DB.progress[me.mobile+":"+cid]||[]).length;
  return c.lessons.length?Math.round(done/c.lessons.length*100):0;
}
function badges(c){
  // Salman ki demand: card ke upar "FREE" badge bilkul nahi —
  // muft course alag "Muft Courses" section/tab me dikhte hain.
  let b=c.free?"":'<span class="badge premium">PREMIUM</span>';
  if(c.type==="info")b+='<span class="badge jankari" style="left:auto;right:8px">ℹ️ Jankari</span>';
  return b;
}
const COURSE_THEMES={
  indigo:"linear-gradient(135deg,#1e2a78,#12c2a0)",maroon:"linear-gradient(135deg,#7f1d2d,#b45309)",
  teal:"linear-gradient(135deg,#0f766e,#14b8a6)",sunset:"linear-gradient(135deg,#ea580c,#db2777)",
  royal:"linear-gradient(135deg,#1d4ed8,#38bdf8)",violet:"linear-gradient(135deg,#6d28d9,#a855f7)",
  green:"linear-gradient(135deg,#15803d,#4ade80)",dark:"linear-gradient(135deg,#111827,#92600a)"
};
function thumbStyle(c){
  if(c.thumb)return `background-image:linear-gradient(180deg,rgba(10,14,40,.05),rgba(10,14,40,.35)),url('${esc(c.thumb)}');background-size:cover;background-position:center`;
  return `background:${c.color||COURSE_THEMES.indigo}`;
}
function courseCard(c){
  const fp=finalPrice(c);
  return `<button class="card" onclick="openCourse('${c.id}')">
    <div class="thumb" style="${thumbStyle(c)}">${badges(c)}${c.thumb?"":`<span>${c.emoji||"📚"}</span>`}</div>
    <div class="card-body"><h4>${esc(c.title)}</h4>
    <div class="src">${esc(c.src||"Taleem Classes")} • ${esc(c.cat)}</div>
    <div class="rate">★ ${c.rating||4.7}</div>
    <div class="price-row">${c.free||fp===0?`<span class="price-info">📑 ${(c.lessons||[]).length} lesson${c.quiz&&c.quiz.length?" • 📝 Test":""}</span>`:
      `<span class="price">${inr(fp)}</span>${c.discount?`<span class="mrp">${inr(c.price)}</span><span class="off">${c.discount}% OFF</span>`:""}`}</div>
    </div></button>`;
}
function filteredCourses(){
  return DB.courses.filter(c=>{
    if(catFilter!=="Sab"&&c.cat!==catFilter)return false;
    if(tabFilter==="free"&&!c.free)return false;
    if(tabFilter==="premium"&&c.free)return false;
    if(searchQ&&!(c.title+" "+c.src+" "+c.cat).toLowerCase().includes(searchQ.toLowerCase()))return false;
    return true;
  });
}

// ---------- HOME ----------
function bannerStyle(b){
  if(b.image)return `background-image:linear-gradient(120deg,rgba(16,22,64,.82),rgba(13,122,104,.55)),url('${esc(b.image)}');background-size:cover;background-position:center`;
  if(b.color)return `background:linear-gradient(120deg,${esc(b.color)},${esc(b.color)}cc)`;
  return `background:${(BANNER_PRESETS[b.preset]||BANNER_PRESETS.indigo).css}`;
}
function bannerHtml(b){
  return `<div class="ad-banner ${b.image?'has-img':''}" style="${bannerStyle(b)}">
    <span class="bn-orb bn-orb1"></span><span class="bn-orb bn-orb2"></span><span class="bn-orb bn-orb3"></span>
    <span class="bn-dots"></span>
    <span class="bn-art" aria-hidden="true"><span class="bn-chip bn-chip1">📚</span><span class="bn-chip bn-chip2">✏️</span><span class="bn-chip bn-chip3">🏆</span></span>
    <h2>${esc(b.title).replace(/\n/g,"<br>")}</h2>
    ${b.subtitle?`<p>${esc(b.subtitle)}</p>`:""}
    ${b.button?`<button class="cta" onclick="tabFilter='all';showScreen('courses')">${esc(b.button)}</button>`:""}
  </div>`;
}
function renderHome(){
  const free=DB.courses.filter(c=>c.free), prem=DB.courses.filter(c=>!c.free);
  const b=effectiveBanner();
  $("#screen-home").innerHTML=`
  ${bannerHtml(b)}
  <div class="searchbar"><input id="homeSearch" placeholder="🔍 Course search karo — jaise Class 10 Science" value="${esc(searchQ)}"></div>
  <div class="chips">${TC_CATEGORIES.map(c=>`<button class="chip ${catFilter===c?'on':''}" onclick="catFilter='${c}';showScreen('courses')">${c}</button>`).join("")}</div>
  ${DB.announcements.length?`<div class="info-box">📢 <b>${esc(DB.announcements[0].title)}</b><br>${esc(DB.announcements[0].body)}</div>`:""}
  ${!DB.courses.length?`<div class="empty"><span class="big">📚</span><b style="color:var(--ink)">Abhi koi course nahi hai</b><br>Admin Panel se course add karein —<br>Profile › Admin Panel › Course › Naya Course.</div>`:""}
  ${free.length?`<div class="sec-head"><h3>🌱 Muft Courses</h3><button onclick="tabFilter='free';showScreen('courses')">Sab dekho ›</button></div>
  <div class="grid">${free.slice(0,6).map(courseCard).join("")}</div>`:""}
  ${prem.length?`<div class="sec-head"><h3>⭐ Premium Courses</h3><button onclick="tabFilter='premium';showScreen('courses')">Sab dekho ›</button></div>
  <div class="grid">${prem.slice(0,4).map(courseCard).join("")}</div>`:""}
  ${DB.courses.some(c=>c.type==="info")?`<div class="info-box" style="margin-top:20px">ℹ️ <b>Jankari</b> label wale course sirf jankari page hain — unka video app ke andar nahi chalta, official portal ka rasta diya gaya hai. Baaki sab video app ke andar hi chalte hain.</div>`:""}`;
  $("#homeSearch").addEventListener("input",e=>{searchQ=e.target.value;});
  $("#homeSearch").addEventListener("change",()=>showScreen("courses"));
  $("#bellDot").classList.toggle("hidden",!DB.announcements.length);
}

// ---------- COURSES ----------
function renderCourses(){
  const list=filteredCourses();
  $("#screen-courses").innerHTML=`
  <div class="searchbar" style="margin-top:0"><input id="cSearch" placeholder="🔍 Course search karo" value="${esc(searchQ)}"></div>
  <div class="tabs" style="margin-top:14px">
    <button class="${tabFilter==='all'?'on':''}" onclick="tabFilter='all';renderCourses()">Sab</button>
    <button class="${tabFilter==='free'?'on':''}" onclick="tabFilter='free';renderCourses()">🌱 Muft</button>
    <button class="${tabFilter==='premium'?'on':''}" onclick="tabFilter='premium';renderCourses()">⭐ Premium</button>
  </div>
  <div class="chips" style="padding-top:0">${TC_CATEGORIES.map(c=>`<button class="chip ${catFilter===c?'on':''}" onclick="catFilter='${c}';renderCourses()">${c}</button>`).join("")}</div>
  ${list.length?`<div class="grid" style="margin-top:12px">${list.map(courseCard).join("")}</div>`
    :!DB.courses.length?`<div class="empty"><span class="big">📚</span><b style="color:var(--ink)">Abhi koi course nahi hai</b><br>Admin Panel se course add karein —<br>Profile › Admin Panel › Course › Naya Course.</div>`
    :`<div class="empty"><span class="big">🔍</span>Is category me abhi koi course nahi hai.</div>`}`;
  $("#cSearch").addEventListener("input",e=>{searchQ=e.target.value;const v=e.target.value;renderCourses();const i=$("#cSearch");i.focus();i.setSelectionRange(v.length,v.length);});
}

// ---------- COURSE DETAIL ----------
function openCourse(id){curCourse=courseById(id);showScreen("detail");}
function renderDetail(){
  const c=curCourse;if(!c)return showScreen("home",false);
  const enr=myEnroll(c.id), fp=finalPrice(c);
  let action="";
  if(isEnrolled(c.id))action=`<button class="btn btn-mint" onclick="startLearn('${c.id}')">▶️ Padhai Jaari Rakho (${progressPct(c.id)}% pura)</button>`;
  else if(enr&&enr.status==="pending")action=`<div class="info-box">⏳ Tumhara payment claim admin ke paas hai. Approve hote hi course khul jayega.</div>`;
  else if(c.free||fp===0)action=`<button class="btn btn-mint" onclick="enrollFree('${c.id}')">🎒 Abhi Enroll Karo</button>`;
  else action=`<button class="btn btn-primary" onclick="buyCourse('${c.id}')">🛒 Abhi Kharido — ${inr(fp)}</button>`;
  $("#screen-detail").innerHTML=`
  <div class="detail-hero" style="${thumbStyle(c)}">${badges(c)}${c.thumb?"":`<span>${c.emoji||"📚"}</span>`}</div>
  <h1 class="title">${esc(c.title)}</h1>
  <div class="meta">👨‍🏫 ${esc(c.src||"Taleem Classes")} • 📂 ${esc(c.cat)} • ★ ${c.rating||4.7}<br>
  ${c.type==="info"?"ℹ️ Ye <b>Jankari</b> course hai — video app ke andar nahi chalega, official portal ka rasta milega.":"▶️ Video app ke andar hi chalega, bahar nahi jana padega."}</div>
  <div class="price-row" style="margin:12px 0">${c.free||fp===0?`<span class="price-info" style="font-size:15px">📑 ${(c.lessons||[]).length} lesson${c.quiz&&c.quiz.length?` • 📝 ${c.quiz.length} sawal ka test`:""}</span>`:
    `<span class="price" style="font-size:24px">${inr(fp)}</span>${c.discount?`<span class="mrp">${inr(c.price)}</span><span class="off">${c.discount}% OFF</span>`:""}`}</div>
  ${action}
  <div class="sec-head"><h3>📖 Course me kya hai</h3></div>
  <p class="meta" style="font-size:14px">${esc(c.desc||"")}</p>
  <div class="sec-head"><h3>📑 Lessons (${c.lessons.length})</h3></div>
  ${c.lessons.map((l,i)=>`<button class="lesson" onclick="${isEnrolled(c.id)?`startLearn('${c.id}',${i})`:`toast('Pehle enroll karo, phir lesson khulega')`}">
    <span class="play">${l.kind==="text"||l.kind==="upload-pdf"||l.kind==="pdf-url"?"📄":"▶"}</span>
    <span><b>${esc(l.t)}</b><small>${lessonKindLabel(l)}</small></span></button>`).join("")}
  ${c.quiz&&c.quiz.length?`<button class="btn btn-ghost mt" onclick="startQuiz('${c.id}')">📝 Test Do (${c.quiz.length} sawal)</button>`:""}`;
}
function ensureLogin(cb){
  if(me)return cb();
  openModal(`<h3>👋 Pehle apna naam batao</h3>
  <p class="meta">Course lene ke liye naam aur mobile number chahiye. OTP nahi aayega.</p>
  <label>Poora Naam</label><input id="liName" placeholder="Jaise: Salman Ansari">
  <label>Mobile Number (10 digit)</label><input id="liMobile" type="tel" maxlength="10" placeholder="9876543210">
  <button class="btn btn-primary mt" id="liGo">Shuru Karo ›</button>`);
  $("#liGo").onclick=()=>{
    const name=$("#liName").value.trim(), mobile=$("#liMobile").value.trim();
    if(name.length<2)return toast("Naam sahi se likho");
    if(!/^[6-9]\d{9}$/.test(mobile))return toast("10 digit ka sahi mobile number dalo");
    me={name,mobile};localStorage.setItem("tc_me",JSON.stringify(me));
    if(!DB.students.find(s=>s.mobile===mobile)){const st={name,mobile,joined:Date.now()};DB.students.push(st);pushStudent(st);}
    saveDB();closeModal();toast("Swagat hai, "+name.split(" ")[0]+"! 🎉");cb();
  };
}
function enrollFree(cid){
  ensureLogin(()=>{
    if(!myEnroll(cid)){const en={id:uid(),courseId:cid,name:me.name,mobile:me.mobile,amount:0,utr:"",status:"approved",at:Date.now()};DB.enrollments.push(en);pushEnrollment(en);}
    saveDB();toast("🎉 Enroll ho gaya! Padhai shuru karo");renderDetail();
  });
}
function buyCourse(cid){
  const c=courseById(cid), fp=finalPrice(c);
  ensureLogin(()=>{
    const upi=DB.settings.upiId;
    openModal(`<h3>🛒 ${esc(c.title)}</h3>
    <p class="meta">Keemat: <b>${inr(fp)}</b>${c.discount?` <span class="mrp">${inr(c.price)}</span> <span class="off">${c.discount}% OFF</span>`:""}</p>
    <label>Coupon Code (agar hai)</label>
    <div class="flex"><input id="cpCode" placeholder="Coupon likho"><button class="btn btn-ghost btn-sm" style="flex:0 0 auto" onclick="applyCoupon('${cid}')">Lagao</button></div>
    <div id="payBox">${payBoxHtml(fp)}</div>`);
  });
}
function payBoxHtml(amount){
  const upi=DB.settings.upiId;
  if(!upi)return `<div class="info-box">⚠️ Admin ne abhi UPI ID nahi bhari hai. ${DB.settings.support?`Madad ke liye call/WhatsApp: <b>${esc(DB.settings.support)}</b>`:"Thodi der baad try karo."}</div>`;
  const link=`upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(DB.settings.appName)}&am=${amount}&cu=INR`;
  return `<div class="upi-box"><div class="meta">Is UPI ID par <b>${inr(amount)}</b> bhejo</div><b>${esc(upi)}</b>
    <button class="btn btn-mint mt" onclick="location.href='${link}'">📱 UPI App se Pay Karo</button></div>
    <label>Payment ke baad UTR / Transaction ID likho</label>
    <input id="utrIn" placeholder="Jaise: 412345678901">
    <button class="btn btn-primary mt" onclick="claimPayment(${amount})">✅ Maine Pay Kar Diya — Claim Bhejo</button>
    <p class="meta mt">Admin payment check karke approve karega, tab course khulega. Galat UTR par course nahi khulega.</p>`;
}
let appliedCoupon=null;
function applyCoupon(cid){
  const code=$("#cpCode").value.trim().toUpperCase();
  const cp=DB.coupons.find(x=>x.code===code&&x.active!==false);
  if(!cp)return toast("Ye coupon sahi nahi hai");
  appliedCoupon=cp;
  const fp=finalPrice(courseById(cid));
  const amt=Math.max(0,Math.round(fp*(1-cp.off/100)));
  $("#payBox").innerHTML=payBoxHtml(amt);
  toast(`🎉 Coupon lag gaya — ${cp.off}% aur chhoot! Nayi keemat ${inr(amt)}`);
}
function claimPayment(amount){
  const utr=$("#utrIn").value.trim();
  if(utr.length<6)return toast("Sahi UTR / Transaction ID likho");
  const claim={id:uid(),courseId:curCourse.id,name:me.name,mobile:me.mobile,amount,utr,
    coupon:appliedCoupon?appliedCoupon.code:"",status:"pending",at:Date.now()};
  DB.enrollments.push(claim);pushEnrollment(claim);
  appliedCoupon=null;saveDB();closeModal();
  toast("✅ Claim bhej diya! Admin approve karega");renderDetail();
}

// ---------- LEARN (video app ke andar) ----------
function startLearn(cid,idx=0){curCourse=courseById(cid);curLesson=idx;showScreen("learn");}
function ytEmbed(l){
  if(l.playlist)return `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(l.playlist)}&rel=0`;
  if(l.video)return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(l.video)}?rel=0`;
  return "";
}
function parseYt(url){
  url=(url||"").trim();
  let m=url.match(/[?&]list=([\w-]+)/);if(m)return{playlist:m[1]};
  m=url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/);if(m)return{video:m[1]};
  if(/^[\w-]{6,}$/.test(url))return{video:url};
  return{};
}
function renderLearn(){
  const c=curCourse;if(!c)return showScreen("home",false);
  const l=c.lessons[curLesson]||c.lessons[0];
  const doneKey=me?me.mobile+":"+c.id:"";
  const done=DB.progress[doneKey]||[];
  clearObjUrls();
  let player="";
  if(l&&(l.playlist||l.video))player=`<div class="video-wrap"><iframe src="${ytEmbed(l)}" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`;
  else if(l&&l.kind==="upload-video"&&l.fileUrl)player=`<div class="video-wrap"><video src="${esc(l.fileUrl)}" controls playsinline preload="metadata" style="width:100%;height:100%;background:#000"></video></div>`;
  else if(l&&l.kind==="upload-video")player=`<div class="video-wrap" id="upVideoBox"><div class="empty" style="color:#fff">⏳ Video load ho raha hai...</div></div>`;
  else if(l&&l.kind==="upload-pdf"&&l.fileUrl)player=`<div class="pdf-wrap"><iframe src="${esc(l.fileUrl)}"></iframe></div>
    <button class="btn btn-mint mt mb" onclick="location.href='${esc(l.fileUrl)}'">⬇️ PDF Download Karo</button>`;
  else if(l&&l.kind==="upload-pdf")player=`<div id="upPdfBox"><div class="empty">⏳ PDF load ho raha hai...</div></div>`;
  else if(l&&l.kind==="pdf-url")player=`<div class="pdf-wrap"><iframe src="${esc(l.pdfUrl)}"></iframe></div>
    <button class="btn btn-ghost mt mb" onclick="location.href='${esc(l.pdfUrl)}'">⬇️ PDF Download / Kholo</button>`;
  else if(c.type==="info")player=`<div class="info-box">ℹ️ <b>Jankari course:</b> is source ka video app ke andar embed nahi hota. Neeche button se official portal app ke andar hi khulega — bahar browser me nahi jayega.</div>
    ${c.url?`<button class="btn btn-primary mb" onclick="location.href='${esc(c.url)}'">🌐 Official Portal Kholo (app ke andar)</button>`:""}`;
  $("#screen-learn").innerHTML=`
  ${player}
  <h1 class="title" style="font-size:18px">${esc(l?l.t:"")}</h1>
  <div class="meta">${esc(c.title)} • ${esc(c.src||"Taleem Classes")}</div>
  <div class="progress"><span style="width:${progressPct(c.id)}%"></span></div>
  <div class="meta">${progressPct(c.id)}% course pura • ${done.length}/${c.lessons.length} lesson ho gaye</div>
  ${l&&l.notes?`<div class="row-card mt"><b>📝 Notes</b><p class="meta mt" style="white-space:pre-line;font-size:14px;color:var(--ink)">${esc(l.notes)}</p></div>`:""}
  <div class="flex mt">
    <button class="btn ${done.includes(curLesson)?'btn-ghost':'btn-mint'}" onclick="markDone()">${done.includes(curLesson)?"✓ Pura ho gaya":"✓ Lesson Pura Kiya"}</button>
    ${c.quiz&&c.quiz.length?`<button class="btn btn-ghost" onclick="startQuiz('${c.id}')">📝 Test Do</button>`:""}
  </div>
  <div class="sec-head"><h3>📑 Saare Lessons</h3></div>
  ${c.lessons.map((x,i)=>`<button class="lesson ${done.includes(i)?'done':''}" onclick="curLesson=${i};renderLearn()">
    <span class="play">${done.includes(i)?"✓":(x.kind==="text"?"📄":"▶")}</span>
    <span><b>${esc(x.t)}</b><small>${i===curLesson?"Abhi chal raha hai":lessonKindLabel(x)}</small></span></button>`).join("")}`;
  if(l&&(l.kind==="upload-video"||l.kind==="upload-pdf")&&!l.fileUrl)fillUpload(l);
}
function lessonKindLabel(l){
  return {"upload-video":"🎬 Upload ki hui Video","upload-pdf":"📄 PDF Notes","pdf-url":"📄 PDF Notes (link)","text":"Notes / Jankari"}[l.kind]||"Video";
}
async function fillUpload(l){
  try{
    const rec=await idbGet(l.fileId);
    if(l.kind==="upload-video"){
      const box=$("#upVideoBox");if(!box)return;
      box.innerHTML=rec?`<video src="${blobUrl(rec.blob)}" controls playsinline style="width:100%;height:100%;background:#000"></video>`
        :`<div class="empty" style="color:#fff">⚠️ Video file is phone me nahi mili.</div>`;
    }else{
      const box=$("#upPdfBox");if(!box)return;
      if(!rec){box.innerHTML=`<div class="empty">⚠️ PDF file is phone me nahi mili.</div>`;return;}
      const u=blobUrl(rec.blob);
      box.innerHTML=`<div class="pdf-wrap"><iframe src="${u}"></iframe></div>
      <a class="btn btn-mint mt mb" href="${u}" download="${esc(l.fileName||"notes.pdf")}">⬇️ PDF Download Karo</a>`;
    }
  }catch(e){toast("⚠️ File khul nahi payi");}
}
function markDone(){
  const k=me.mobile+":"+curCourse.id;
  DB.progress[k]=DB.progress[k]||[];
  if(!DB.progress[k].includes(curLesson))DB.progress[k].push(curLesson);
  saveDB();pushProgress(me.mobile,curCourse.id);
  if(progressPct(curCourse.id)===100)toast("🏆 Badhai ho! Course pura ho gaya!");
  else toast("✓ Lesson pura mark ho gaya");
  renderLearn();
}

// ---------- QUIZ ----------
let quizState=null;
function startQuiz(cid){
  const c=courseById(cid);
  if(!c.quiz||!c.quiz.length)return toast("Is course me abhi test nahi hai");
  ensureLogin(()=>{curCourse=c;quizState={i:0,score:0,sel:-1,answered:false};showScreen("quiz");renderQuiz();});
}
function renderQuiz(){
  const c=curCourse,q=c.quiz[quizState.i];
  $("#screen-quiz").innerHTML=`
  <div class="meta">📝 ${esc(c.title)} — Sawal ${quizState.i+1}/${c.quiz.length} • Score: ${quizState.score}</div>
  <div class="progress"><span style="width:${quizState.i/c.quiz.length*100}%"></span></div>
  <h1 class="title" style="font-size:19px">${esc(q.q)}</h1>
  ${q.options.map((o,i)=>{
    let cls="q-opt";
    if(quizState.answered&&i===q.answer)cls+=" right";
    else if(quizState.answered&&i===quizState.sel)cls+=" wrong";
    else if(i===quizState.sel)cls+=" sel";
    return `<button class="${cls}" onclick="quizPick(${i})">${"ABCD"[i]}. ${esc(o)}</button>`;
  }).join("")}
  ${quizState.answered?`<div class="info-box">${quizState.sel===q.answer?"✅ <b>Sahi jawab!</b>":"❌ <b>Galat.</b> Sahi jawab: <b>"+"ABCD"[q.answer]+". "+esc(q.options[q.answer])+"</b>"}${q.exp?`<br>💡 ${esc(q.exp)}`:""}</div>
  <button class="btn btn-primary mt" onclick="quizNext()">${quizState.i+1<c.quiz.length?"Agla Sawal ›":"Result Dekho 🏆"}</button>`:""}`;
}
function quizPick(i){
  if(quizState.answered)return;
  quizState.sel=i;quizState.answered=true;
  if(i===curCourse.quiz[quizState.i].answer)quizState.score++;
  renderQuiz();
}
function quizNext(){
  if(quizState.i+1<curCourse.quiz.length){quizState.i++;quizState.sel=-1;quizState.answered=false;renderQuiz();return;}
  const total=curCourse.quiz.length,pct=Math.round(quizState.score/total*100);
  DB.quizAttempts.push({courseId:curCourse.id,mobile:me.mobile,score:quizState.score,total,at:Date.now()});
  saveDB();pushProgress(me.mobile,curCourse.id);
  $("#screen-quiz").innerHTML=`<div class="empty"><span class="big">${pct>=70?"🏆":pct>=40?"👍":"💪"}</span>
    <b style="font-size:22px;color:var(--ink)">${quizState.score}/${total} sahi (${pct}%)</b><br>
    ${pct>=70?"Bahut badhiya! Tum taiyaar ho.":pct>=40?"Achha hai, thodi aur practice karo.":"Koi baat nahi — lesson dobara dekho aur phir try karo."}
    <button class="btn btn-primary mt" onclick="showScreen('detail',false)">Course par Wapas</button></div>`;
}

// ---------- MY COURSES / PROFILE / ANNOUNCE ----------
function renderMy(){
  if(!me){$("#screen-mycourses").innerHTML=`<div class="empty"><span class="big">🎒</span>Abhi koi course nahi liya hai.<br>
    <button class="btn btn-primary mt" onclick="showScreen('courses')">Courses Dekho</button></div>`;return;}
  const mine=DB.enrollments.filter(e=>e.mobile===me.mobile);
  $("#screen-mycourses").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>🎒 Mere Courses</h3></div>`+
  (mine.length?mine.map(e=>{const c=courseById(e.courseId);if(!c)return"";
    return `<div class="row-card"><b>${c.emoji||"📚"} ${esc(c.title)}</b>
    <div class="meta">${esc(c.src||"")} • ${e.status==="approved"?'<span class="pill ok">Chalu hai</span>':e.status==="pending"?'<span class="pill wait">Approval baki hai</span>':'<span class="pill no">Reject</span>'}</div>
    ${e.status==="approved"?`<div class="progress"><span style="width:${progressPct(c.id)}%"></span></div>
    <div class="meta">${progressPct(c.id)}% pura</div>
    <button class="btn btn-mint btn-sm mt" onclick="startLearn('${c.id}')">▶️ Padhai Jaari Rakho</button>`:""}</div>`;}).join("")
  :`<div class="empty"><span class="big">🎒</span>Abhi koi course nahi liya hai.<br><button class="btn btn-primary mt" onclick="showScreen('courses')">Courses Dekho</button></div>`);
}
function renderProfile(){
  const mine=me?DB.enrollments.filter(e=>e.mobile===me.mobile&&e.status==="approved").length:0;
  $("#screen-profile").innerHTML=`
  <div class="row-card" style="text-align:center;padding:24px">
    <div style="font-size:56px">👤</div>
    <b style="font-size:19px">${me?esc(me.name):"Guest Student"}</b>
    <div class="meta">${me?"📱 "+esc(me.mobile):"Login karke apne course yahan dekho"}</div>
    ${me?`<div class="meta mt">🎒 ${mine} course chalu hai</div>`:`<button class="btn btn-primary mt" onclick="ensureLogin(()=>renderProfile())">Login Karo</button>`}
  </div>
  <button class="menu-item" onclick="showScreen('mycourses')"><span class="mi">🎒</span>My Courses<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('announce')"><span class="mi">📢</span>Announcements<span class="arr">›</span></button>
  ${DB.settings.support?`<button class="menu-item" onclick="location.href='https://wa.me/91${esc(DB.settings.support.replace(/\D/g,'').slice(-10))}'"><span class="mi">💬</span>Madad (WhatsApp)<span class="arr">›</span></button>`:""}
  <button class="menu-item" onclick="adminGate()"><span class="mi">👨‍💼</span>Admin Panel<span class="arr">🔒 ›</span></button>
  ${me?`<button class="menu-item" onclick="logout()"><span class="mi">🚪</span>Logout<span class="arr">›</span></button>`:""}
  <p class="meta" style="text-align:center;margin-top:18px">Taleem Classes v1.2</p>`;
}
function logout(){me=null;localStorage.removeItem("tc_me");toast("Logout ho gaya");renderProfile();}
function renderAnnounce(){
  $("#screen-announce").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>📢 Announcements</h3></div>`+
  (DB.announcements.length?DB.announcements.map(a=>`<div class="row-card"><b>${esc(a.title)}</b>
    <p class="meta mt" style="color:var(--ink)">${esc(a.body)}</p>
    <div class="meta mt">${new Date(a.at).toLocaleDateString("hi-IN")}</div></div>`).join("")
  :`<div class="empty"><span class="big">📢</span>Abhi koi announcement nahi hai.</div>`);
}

// ---------- ADMIN (PIN gate) ----------
function adminGate(){
  if(adminUnlocked)return showScreen("admin");
  const first=!DB.settings.adminPinHash;
  let pin="";
  openModal(`<h3 style="text-align:center">🔒 Admin Panel</h3>
  <p class="meta" style="text-align:center">${first?"Pehli baar apna 4-digit Admin PIN set karo. Ye PIN yaad rakhna — bina iske admin panel nahi khulega.":"Apna 4-digit Admin PIN dalo."}</p>
  <div class="pin-dots" id="pinDots"><span></span><span></span><span></span><span></span></div>
  <div class="pin-pad">${[1,2,3,4,5,6,7,8,9,"",0,"⌫"].map(n=>`<button data-pin="${n}">${n}</button>`).join("")}</div>`);
  const draw=()=>$$("#pinDots span").forEach((s,i)=>s.classList.toggle("fill",i<pin.length));
  $$(".pin-pad button").forEach(b=>b.onclick=async()=>{
    const v=b.dataset.pin;
    if(v==="⌫")pin=pin.slice(0,-1);
    else if(v!==""&&pin.length<4)pin+=v;
    draw();
    if(pin.length===4){
      if(first){DB.settings.adminPinHash=await sha256("tc:"+pin);saveDB();adminUnlocked=true;closeModal();toast("✅ PIN set ho gaya! Admin panel khul gaya");showScreen("admin");}
      else if(await sha256("tc:"+pin)===DB.settings.adminPinHash){adminUnlocked=true;closeModal();toast("✅ Swagat hai Admin!");showScreen("admin");}
      else{pin="";draw();toast("❌ Galat PIN — dobara try karo");}
    }
  });
}
let adminTab="dash";
function renderAdmin(){
  if(!adminUnlocked)return adminGate();
  const approved=DB.enrollments.filter(e=>e.status==="approved");
  const earnings=approved.reduce((s,e)=>s+(e.amount||0),0);
  const pending=DB.enrollments.filter(e=>e.status==="pending");
  const today=approved.filter(e=>new Date(e.at).toDateString()===new Date().toDateString()).reduce((s,e)=>s+(e.amount||0),0);
  let body="";
  if(adminTab==="dash")body=`
    <div class="stat-grid">
      <div class="stat"><b>${DB.students.length}</b><span>👥 Total Students</span></div>
      <div class="stat mint"><b>${DB.courses.length}</b><span>📚 Total Courses</span></div>
      <div class="stat mint"><b>${inr(earnings)}</b><span>💰 Total Kamai</span></div>
      <div class="stat"><b>${inr(today)}</b><span>📅 Aaj ki Sale</span></div>
    </div>
    ${pending.length?`<div class="info-box mt">⏳ <b>${pending.length} payment claim</b> approval ke liye baki hai. Neeche "Payments" me check karo.</div>`:""}
    <div class="info-box">${SB_ON?(sbLastOk?"☁️ <b>Server se juda hai</b> — jo upload/add karoge wo sab students tak pahunchega.":"☁️ Server se judne ki koshish ho rahi hai — internet check karo. Abhi phone me saved data dikh raha hai."):"⚠️ Server juda nahi hai — data isi phone me hai."}</div>
    ${!DB.settings.upiId?`<div class="info-box">⚠️ <b>UPI ID abhi bhari nahi hai</b> — paid course ka payment nahi chalega. Settings me jaakar UPI ID aur support number bharo.</div>`:""}`;
  else if(adminTab==="courses")body=`
    <button class="btn btn-mint mb" onclick="courseForm()">➕ Naya Course Add Karo</button>
    ${!DB.courses.length?`<div class="empty"><span class="big">📚</span>Abhi koi course nahi hai.<br>Upar wale button se apna pehla course add karo.</div>`:""}
    ${DB.courses.map(c=>`<div class="row-card"><b>${c.emoji||"📚"} ${esc(c.title)}</b>
      <div class="meta">${esc(c.cat)} • ${c.free?"FREE":inr(finalPrice(c))} • ${c.lessons.length} lesson ${c.type==="info"?"• ℹ️ Jankari":""}</div>
      <div class="flex mt"><button class="btn btn-ghost btn-sm" onclick="courseForm('${c.id}')">✏️ Edit</button>
      <button class="btn btn-ghost btn-sm" onclick="lessonForm('${c.id}')">➕ Lesson</button>
      <button class="btn btn-ghost btn-sm" onclick="quizForm('${c.id}')">📝 Quiz</button>
      <button class="btn btn-danger btn-sm" onclick="delCourse('${c.id}')">🗑️</button></div></div>`).join("")}`;
  else if(adminTab==="payments")body=pending.length?pending.map(e=>{const c=courseById(e.courseId);return `
    <div class="row-card"><b>${esc(e.name)}</b> <span class="pill wait">Pending</span>
    <div class="meta">📱 ${esc(e.mobile)}<br>📚 ${esc(c?c.title:"")}<br>💰 ${inr(e.amount)} • UTR: <b>${esc(e.utr)}</b>${e.coupon?`<br>🎟️ Coupon: ${esc(e.coupon)}`:""}<br>${new Date(e.at).toLocaleString("hi-IN")}</div>
    <div class="flex mt"><button class="btn btn-mint btn-sm" onclick="decideEnroll('${e.id}',true)">✅ Approve</button>
    <button class="btn btn-danger btn-sm" onclick="decideEnroll('${e.id}',false)">❌ Reject</button></div></div>`;}).join("")
    :`<div class="empty"><span class="big">✅</span>Koi pending payment nahi hai.</div>`;
  else if(adminTab==="students")body=DB.students.length?DB.students.map(s=>{
    const en=DB.enrollments.filter(e=>e.mobile===s.mobile);
    return `<div class="row-card"><b>👤 ${esc(s.name)}</b><div class="meta">📱 ${esc(s.mobile)} • ${en.filter(e=>e.status==="approved").length} course chalu • ${inr(en.filter(e=>e.status==="approved").reduce((a,e)=>a+(e.amount||0),0))} diya</div></div>`;}).join("")
    :`<div class="empty"><span class="big">👥</span>Abhi koi student nahi hai.</div>`;
  else if(adminTab==="more")body=`
    <button class="menu-item" onclick="bannerForm()"><span class="mi">🎨</span>Home Banner Customize Karo<span class="arr">›</span></button>
    <button class="menu-item" onclick="couponForm()"><span class="mi">🎟️</span>Coupon Codes (${DB.coupons.length})<span class="arr">›</span></button>
    <button class="menu-item" onclick="announceForm()"><span class="mi">📢</span>Announcement Bhejo<span class="arr">›</span></button>
    <button class="menu-item" onclick="settingsForm()"><span class="mi">⚙️</span>Settings — UPI ID, Support, PIN<span class="arr">›</span></button>
    <button class="menu-item" onclick="adminUnlocked=false;toast('Admin panel band ho gaya 🔒');showScreen('profile')"><span class="mi">🔒</span>Admin Panel Band Karo<span class="arr">›</span></button>`;
  $("#screen-admin").innerHTML=`
  <div class="sec-head" style="margin-top:2px"><h3>👨‍💼 Admin Panel</h3><span class="pill ok">PIN se surakshit 🔒</span></div>
  <div class="tabs">${[["dash","📊 Dash"],["courses","📚 Course"],["payments","💳 Payment"+(pending.length?" ("+pending.length+")":"")],["students","👥 Student"],["more","⚙️ Aur"]].map(([k,l])=>`<button class="${adminTab===k?'on':''}" onclick="adminTab='${k}';renderAdmin()">${l}</button>`).join("")}</div>
  ${body}`;
}
function decideEnroll(id,ok){
  const e=DB.enrollments.find(x=>x.id===id);if(!e)return;
  e.status=ok?"approved":"rejected";saveDB();pushEnrollment(e);
  toast(ok?"✅ Approve ho gaya — student ka course khul gaya":"❌ Reject kar diya");
  renderAdmin();
}
function delCourse(id){
  if(!confirm("Ye course delete kar dein? Student ke My Courses se bhi hat jayega."))return;
  const c=courseById(id);
  if(c){
    (c.lessons||[]).forEach(l=>{if(l.fileId)idbDel(l.fileId);});
    deleteFromStorage([c.thumb,...(c.lessons||[]).map(l=>l.fileUrl)]);
  }
  DB.courses=DB.courses.filter(x=>x.id!==id);saveDB();
  sbWrite("DELETE","/rest/v1/tc_courses?id=eq."+encodeURIComponent(id));
  toast("🗑️ Course delete ho gaya");renderAdmin();
}
let courseDraft=null;
function courseForm(id){
  const c=id?courseById(id):{title:"",cat:"Class 9-10",src:"Taleem Classes",emoji:"📚",color:COURSE_THEMES.indigo,thumb:"",price:499,discount:0,free:false,desc:"",lessons:[],quiz:[]};
  courseDraft={color:c.color||COURSE_THEMES.indigo,thumb:c.thumb||""};
  openModal(`<h3>${id?"✏️ Course Edit":"➕ Naya Course"}</h3>
  <label>Course ka Naam</label><input id="cfTitle" value="${esc(c.title)}" placeholder="Jaise: Class 10 Maths Complete">
  <label>Category</label><select id="cfCat">${TC_CATEGORIES.slice(1).map(x=>`<option ${c.cat===x?"selected":""}>${x}</option>`).join("")}</select>
  <div class="flex"><div><label>Emoji</label><input id="cfEmoji" value="${esc(c.emoji||"📚")}" maxlength="4"></div>
  <div><label>Keemat (₹)</label><input id="cfPrice" type="number" value="${c.price||0}"></div>
  <div><label>Discount %</label><input id="cfDisc" type="number" value="${c.discount||0}" min="0" max="100"></div></div>
  <label><input type="checkbox" id="cfFree" ${c.free?"checked":""} style="width:auto"> Ye course FREE hai</label>
  <label>🎨 Course ki Theme (card par dikhegi)</label>
  <div id="cfPreview" class="thumb" style="border-radius:14px;height:110px"></div>
  <label>Phone se Photo Upload Karo</label>
  <input type="file" id="cfFile" accept="image/*">
  <label>Ya Photo ka Link (URL) Dalo</label>
  <input id="cfImgUrl" value="${c.thumb&&!c.thumb.startsWith("data:")?esc(c.thumb):""}" placeholder="https://... photo ka link">
  <label>Ya Tayyar Rang Theme Chuno</label>
  <div class="swatches" id="cfSwatches">${Object.entries(COURSE_THEMES).map(([k,css])=>
    `<button type="button" class="swatch" data-css="${css}" title="${k}" style="background:${css}"></button>`).join("")}</div>
  <button type="button" class="btn btn-ghost btn-sm mt" id="cfClearImg">🗑️ Photo Hatao (sirf rang rakho)</button>
  <label>Course ke baare me</label><textarea id="cfDesc" rows="3" placeholder="Student ko kya milega...">${esc(c.desc||"")}</textarea>
  <button class="btn btn-primary mt" onclick="saveCourse('${id||""}')">💾 Save Karo</button>`);
  const updPreview=()=>{
    const p=$("#cfPreview");
    p.setAttribute("style","border-radius:14px;height:110px;"+thumbStyle(courseDraft));
    p.innerHTML=courseDraft.thumb?"":`<span>${esc($("#cfEmoji").value||"📚")}</span>`;
    $$("#cfSwatches .swatch").forEach(s=>s.classList.toggle("on",!courseDraft.thumb&&s.dataset.css===courseDraft.color));
  };
  $("#cfEmoji").addEventListener("input",updPreview);
  $$("#cfSwatches .swatch").forEach(s=>s.onclick=()=>{courseDraft.color=s.dataset.css;courseDraft.thumb="";$("#cfImgUrl").value="";updPreview();});
  $("#cfImgUrl").addEventListener("input",e=>{courseDraft.thumb=e.target.value.trim();updPreview();});
  $("#cfClearImg").onclick=()=>{courseDraft.thumb="";$("#cfImgUrl").value="";$("#cfFile").value="";updPreview();};
  $("#cfFile").addEventListener("change",e=>{
    const f=e.target.files&&e.target.files[0];if(!f)return;
    compressImage(f,dataUrl=>{
      if(!dataUrl)return toast("Photo padh nahi paya — doosri photo try karo");
      courseDraft.thumb=dataUrl;$("#cfImgUrl").value="";updPreview();
      toast("🖼️ Photo lag gayi ("+Math.round(dataUrl.length/1024)+" KB)");
    });
  });
  updPreview();
}
function compressImage(file,cb){
  const reader=new FileReader();
  reader.onerror=()=>cb(null);
  reader.onload=()=>{
    const img=new Image();
    img.onerror=()=>cb(null);
    img.onload=()=>{
      const maxW=800,scale=Math.min(1,maxW/img.width);
      const cv=document.createElement("canvas");
      cv.width=Math.round(img.width*scale);cv.height=Math.round(img.height*scale);
      cv.getContext("2d").drawImage(img,0,0,cv.width,cv.height);
      let q=0.82,out=cv.toDataURL("image/jpeg",q);
      while(out.length>450*1024&&q>0.4){q-=0.12;out=cv.toDataURL("image/jpeg",q);}
      cb(out);
    };
    img.src=reader.result;
  };
  reader.readAsDataURL(file);
}
async function saveCourse(id){
  const title=$("#cfTitle").value.trim();if(title.length<3)return toast("Course ka naam likho");
  // Theme photo phone se chuni gayi ho to pehle server par upload karo,
  // taaki har student ko wahi photo dikhe. Upload na ho paye to photo
  // course ke saath hi save ho jati hai (data URL) — phir bhi sabko dikhegi.
  if(courseDraft.thumb&&courseDraft.thumb.startsWith("data:")&&SB_ON){
    const btn=document.querySelector("#modalCard .btn-primary");
    try{
      if(btn){btn.disabled=true;btn.textContent="⏳ Photo server par ja rahi hai...";}
      const blob=dataUrlToBlob(courseDraft.thumb);
      courseDraft.thumb=await uploadToStorage(
        new File([blob],"theme.jpg",{type:blob.type||"image/jpeg"}),"themes",
        pct=>{if(btn)btn.textContent="⏳ Photo upload ho rahi hai... "+pct+"%";});
    }catch(e){console.warn("Theme upload:",e.message);}
  }
  const data={title,cat:$("#cfCat").value,emoji:$("#cfEmoji").value||"📚",
    color:courseDraft.color,thumb:courseDraft.thumb||"",
    price:+$("#cfPrice").value||0,discount:Math.min(100,+$("#cfDisc").value||0),
    free:$("#cfFree").checked,desc:$("#cfDesc").value.trim(),src:"Taleem Classes",type:"video",rating:4.8};
  let saved;
  if(id){Object.assign(courseById(id),data);saved=courseById(id);}
  else{saved={id:uid(),lessons:[],quiz:[],...data};DB.courses.unshift(saved);}
  saveDB();pushCourse(saved);closeModal();toast("💾 Course save ho gaya — sab students ko dikhega");renderAdmin();
}
function lessonForm(cid){
  openModal(`<h3>➕ Lesson Add Karo</h3>
  <label>Lesson ka Naam</label><input id="lfTitle" placeholder="Jaise: Chapter 1 — Parichay">
  <label>Lesson ka Type</label>
  <select id="lfType">
    <option value="youtube">▶️ YouTube Video / Playlist Link</option>
    <option value="upload-video">🎬 Phone se Video Upload Karo</option>
    <option value="upload-pdf">📄 Phone se PDF Upload Karo</option>
    <option value="pdf-url">🔗 PDF ka Link (URL) Dalo</option>
    <option value="text">📝 Sirf Notes (likha hua)</option>
  </select>
  <div id="lfYoutube"><label>YouTube Video / Playlist Link (app ke andar chalega)</label>
  <input id="lfUrl" placeholder="https://youtube.com/watch?v=... ya playlist link"></div>
  <div id="lfVideoFile" class="hidden"><label>Video File Chuno (phone se)</label>
  <input type="file" id="lfVFile" accept="video/*">
  <p class="meta">ℹ️ Video server par upload hogi aur SAB students ke phone par app ke andar chalegi. Ek file zyada se zyada 50 MB.</p></div>
  <div id="lfPdfFile" class="hidden"><label>PDF File Chuno (phone se)</label>
  <input type="file" id="lfPFile" accept="application/pdf,.pdf">
  <p class="meta">ℹ️ PDF server par upload hogi — sab students app ke andar padh aur download kar sakenge. Ek file zyada se zyada 50 MB.</p></div>
  <div id="lfPdfUrl" class="hidden"><label>PDF ka Link (URL)</label>
  <input id="lfPUrl" placeholder="https://.../notes.pdf"></div>
  <label>Notes (chaaho to)</label><textarea id="lfNotes" rows="3" placeholder="Is lesson ke main points..."></textarea>
  <button class="btn btn-primary mt" id="lfSave">💾 Lesson Save Karo</button>`);
  const show=()=>{
    const t=$("#lfType").value;
    $("#lfYoutube").classList.toggle("hidden",t!=="youtube");
    $("#lfVideoFile").classList.toggle("hidden",t!=="upload-video");
    $("#lfPdfFile").classList.toggle("hidden",t!=="upload-pdf");
    $("#lfPdfUrl").classList.toggle("hidden",t!=="pdf-url");
  };
  $("#lfType").addEventListener("change",show);show();
  $("#lfSave").onclick=()=>saveLesson(cid);
}
async function saveLesson(cid){
  const t=$("#lfTitle").value.trim();if(t.length<2)return toast("Lesson ka naam likho");
  const type=$("#lfType").value, notes=$("#lfNotes").value.trim();
  const c=courseById(cid);let lesson={t,notes};
  try{
    if(type==="youtube"){
      const yt=parseYt($("#lfUrl").value);
      if(!yt.video&&!yt.playlist)return toast("Sahi YouTube link dalo");
      lesson={...lesson,kind:"video",...yt};
    }else if(type==="upload-video"||type==="upload-pdf"){
      const f=(type==="upload-video"?$("#lfVFile"):$("#lfPFile")).files[0];
      if(!f)return toast("Pehle file chuno");
      if(f.size>SB_MAX_FILE)return toast("⚠️ File 50 MB se badi hai ("+Math.round(f.size/1048576)+" MB) — free server par ek file zyada se zyada 50 MB ja sakti hai. Video ko chhota/compress karke upload karo, ya YouTube link use karo");
      const btn=$("#lfSave");btn.disabled=true;btn.textContent="⏳ Server par upload ho raha hai... 0%";
      try{
        const fileUrl=await uploadToStorage(f,type==="upload-video"?"videos":"pdfs",
          pct=>{btn.textContent="⏳ Server par upload ho raha hai... "+pct+"%";});
        lesson={...lesson,kind:type,fileUrl,fileName:f.name,fileSize:f.size};
      }catch(err){
        btn.disabled=false;btn.textContent="💾 Lesson Save Karo";
        return toast("⚠️ "+err.message);
      }
    }else if(type==="pdf-url"){
      const u=$("#lfPUrl").value.trim();
      if(!/^https?:\/\//.test(u))return toast("Sahi PDF link dalo (https:// se shuru ho)");
      lesson={...lesson,kind:"pdf-url",pdfUrl:u};
    }else lesson={...lesson,kind:"text"};
  }catch(e){return toast("⚠️ File save nahi ho payi — phone me jagah check karo");}
  c.lessons.push(lesson);
  if(c.type==="info")c.type="video";
  saveDB();pushCourse(c);closeModal();toast("💾 Lesson add ho gaya — sab students ko dikhega");renderAdmin();
}
function quizForm(cid){
  const c=courseById(cid);c.quiz=c.quiz||[];
  openModal(`<h3>📝 Quiz — ${esc(c.title)}</h3>
  <p class="meta">Abhi ${c.quiz.length} sawal hain. Naya sawal jodo:</p>
  <label>Sawal</label><input id="qfQ" placeholder="Sawal likho">
  ${[0,1,2,3].map(i=>`<label>Option ${"ABCD"[i]}</label><input id="qfO${i}" placeholder="Option ${"ABCD"[i]}">`).join("")}
  <label>Sahi Jawab</label><select id="qfA">${[0,1,2,3].map(i=>`<option value="${i}">Option ${"ABCD"[i]}</option>`).join("")}</select>
  <label>Jawab ki Samjhaish / Explanation (chaaho to — student ko jawab ke baad dikhegi)</label>
  <textarea id="qfExp" rows="2" placeholder="Jaise: Kyunki 2+2=4 hota hai..."></textarea>
  <button class="btn btn-primary mt" onclick="saveQuiz('${cid}')">💾 Sawal Add Karo</button>`);
}
function saveQuiz(cid){
  const q=$("#qfQ").value.trim(),opts=[0,1,2,3].map(i=>$("#qfO"+i).value.trim());
  if(q.length<3||opts.some(o=>!o))return toast("Sawal aur chaaro option likho");
  const c=courseById(cid);c.quiz=c.quiz||[];
  c.quiz.push({q,options:opts,answer:+$("#qfA").value,exp:$("#qfExp").value.trim()});
  saveDB();pushCourse(c);toast("💾 Sawal add ho gaya ("+c.quiz.length+" sawal)");quizForm(cid);
}
function delCoupon(code){
  DB.coupons=DB.coupons.filter(x=>x.code!==code);saveDB();
  sbWrite("DELETE","/rest/v1/tc_coupons?code=eq."+encodeURIComponent(code));
  couponForm();
}
function couponForm(){
  openModal(`<h3>🎟️ Coupon Codes</h3>
  ${DB.coupons.map(c=>`<div class="row-card"><b>${esc(c.code)}</b> — ${c.off}% chhoot
    <button class="btn btn-danger btn-sm" style="float:right" onclick="delCoupon('${esc(c.code)}')">🗑️</button></div>`).join("")||'<p class="meta">Abhi koi coupon nahi hai.</p>'}
  <label>Naya Coupon Code</label><input id="cpNew" placeholder="Jaise: TALEEM50" style="text-transform:uppercase">
  <label>Chhoot %</label><input id="cpOff" type="number" value="50" min="1" max="100">
  <button class="btn btn-primary mt" onclick="saveCoupon()">💾 Coupon Banao</button>`);
}
function saveCoupon(){
  const code=$("#cpNew").value.trim().toUpperCase(),off=Math.min(100,+$("#cpOff").value||0);
  if(code.length<3||!off)return toast("Code aur chhoot sahi likho");
  if(DB.coupons.find(c=>c.code===code))return toast("Ye code pehle se hai");
  const cp={code,off,active:true};DB.coupons.push(cp);saveDB();pushCoupon(cp);toast("🎟️ Coupon ban gaya: "+code);couponForm();
}
function announceForm(){
  openModal(`<h3>📢 Announcement Bhejo</h3>
  <label>Title</label><input id="anTitle" placeholder="Jaise: Naya course aa gaya!">
  <label>Message</label><textarea id="anBody" rows="3" placeholder="Students ke liye sandesh..."></textarea>
  <button class="btn btn-primary mt" onclick="saveAnnounce()">📢 Bhejo</button>`);
}
function saveAnnounce(){
  const t=$("#anTitle").value.trim(),b=$("#anBody").value.trim();
  if(t.length<2)return toast("Title likho");
  const ann={id:uid(),title:t,body:b,at:Date.now()};
  DB.announcements.unshift(ann);
  saveDB();pushAnnouncement(ann);closeModal();toast("📢 Announcement bhej diya — sab students ko dikhega");renderAdmin();
}
let bannerDraft=null;
function bannerForm(){
  bannerDraft=effectiveBanner();
  openModal(`<h3>🎨 Home Banner Customize Karo</h3>
  <p class="meta">Home screen ke upar wala bada advertisement banner yahan se badlo. Neeche live preview dikh raha hai.</p>
  <div id="bannerPreview" class="mt"></div>
  <label>Banner ka Bada Text (Title)</label>
  <textarea id="bnTitle" rows="2" placeholder="Jaise: 🎉 Naya Batch Shuru!">${esc(bannerDraft.title)}</textarea>
  <label>Chhota Text (Offer / Jankari)</label>
  <textarea id="bnSub" rows="2" placeholder="Jaise: Sabhi courses par 50% chhoot — sirf is hafte!">${esc(bannerDraft.subtitle)}</textarea>
  <label>Button ka Text</label>
  <input id="bnBtn" value="${esc(bannerDraft.button)}" placeholder="Jaise: Courses Dekho ›">
  <label>Banner ka Rang — tayyar rang chuno</label>
  <div class="swatches" id="bnSwatches">${Object.entries(BANNER_PRESETS).map(([k,p])=>
    `<button type="button" class="swatch ${bannerDraft.preset===k&&!bannerDraft.color?'on':''}" data-preset="${k}" title="${p.name}" style="background:${p.css}"></button>`).join("")}</div>
  <label>Ya apna rang chuno</label>
  <div class="flex" style="align-items:center">
    <input type="color" id="bnColor" value="${esc(bannerDraft.color||"#1e2a78")}" style="flex:0 0 64px;height:46px;padding:4px">
    <span class="meta" id="bnColorNote">${bannerDraft.color?"Apna rang chuna hua hai":"Rang chunte hi upar wala tayyar rang hat jayega"}</span>
  </div>
  <label>Banner Photo ka Link (chaaho to — photo banner ke peeche lagegi)</label>
  <input id="bnImg" value="${esc(bannerDraft.image)}" placeholder="https://... photo ka link (khaali chhodo to sirf rang rahega)">
  <button class="btn btn-primary mt" onclick="saveBanner()">💾 Banner Save Karo</button>
  <button class="btn btn-ghost mt" onclick="resetBanner()">↩️ Pehle Jaisa Karo (Default)</button>`);
  const upd=()=>{
    bannerDraft.title=$("#bnTitle").value;
    bannerDraft.subtitle=$("#bnSub").value;
    bannerDraft.button=$("#bnBtn").value;
    bannerDraft.image=$("#bnImg").value.trim();
    $("#bannerPreview").innerHTML=bannerHtml(bannerDraft);
  };
  ["bnTitle","bnSub","bnBtn","bnImg"].forEach(id=>$("#"+id).addEventListener("input",upd));
  $$("#bnSwatches .swatch").forEach(s=>s.onclick=()=>{
    bannerDraft.preset=s.dataset.preset;bannerDraft.color="";
    $$("#bnSwatches .swatch").forEach(x=>x.classList.toggle("on",x===s));
    $("#bnColorNote").textContent="Rang chunte hi upar wala tayyar rang hat jayega";
    upd();
  });
  $("#bnColor").addEventListener("input",e=>{
    bannerDraft.color=e.target.value;
    $$("#bnSwatches .swatch").forEach(x=>x.classList.remove("on"));
    $("#bnColorNote").textContent="Apna rang chuna hua hai: "+e.target.value;
    upd();
  });
  upd();
}
function saveBanner(){
  DB.settings.banner={title:bannerDraft.title.trim()||BANNER_DEFAULT.title,
    subtitle:bannerDraft.subtitle.trim(),button:bannerDraft.button.trim(),
    preset:bannerDraft.preset||"indigo",color:bannerDraft.color||"",image:bannerDraft.image||""};
  saveDB();pushSettings();closeModal();toast("🎨 Banner badal gaya — sab students ko dikhega!");showScreen("home");
}
function resetBanner(){
  DB.settings.banner={...BANNER_DEFAULT};
  saveDB();pushSettings();closeModal();toast("↩️ Banner pehle jaisa ho gaya");showScreen("home");
}
function settingsForm(){
  openModal(`<h3>⚙️ Settings</h3>
  <label>💳 Apna UPI ID (payment yahi aayega)</label>
  <input id="stUpi" value="${esc(DB.settings.upiId)}" placeholder="Jaise: 9876543210@ybl">
  <label>📱 Support Number (WhatsApp)</label>
  <input id="stSupport" type="tel" maxlength="10" value="${esc(DB.settings.support)}" placeholder="10 digit mobile number">
  <label>🏫 App / Coaching ka Naam</label>
  <input id="stName" value="${esc(DB.settings.appName)}">
  <button class="btn btn-primary mt" onclick="saveSettings()">💾 Settings Save Karo</button>
  <hr style="margin:20px 0;border:none;border-top:1px solid var(--line)">
  <h3>🔒 Admin PIN Badlo</h3>
  <label>Purana PIN</label><input id="pinOld" type="password" inputmode="numeric" maxlength="4" placeholder="••••">
  <label>Naya PIN (4 digit)</label><input id="pinNew" type="password" inputmode="numeric" maxlength="4" placeholder="••••">
  <button class="btn btn-ghost mt" onclick="changePin()">PIN Badlo</button>`);
}
function saveSettings(){
  DB.settings.upiId=$("#stUpi").value.trim();
  DB.settings.support=$("#stSupport").value.trim();
  DB.settings.appName=$("#stName").value.trim()||"Taleem Classes";
  $("#brandName").textContent=DB.settings.appName;
  saveDB();pushSettings();closeModal();toast("💾 Settings save ho gayi");renderAdmin();
}
async function changePin(){
  const oldP=$("#pinOld").value.trim(),newP=$("#pinNew").value.trim();
  if(await sha256("tc:"+oldP)!==DB.settings.adminPinHash)return toast("❌ Purana PIN galat hai");
  if(!/^\d{4}$/.test(newP))return toast("Naya PIN 4 digit ka hona chahiye");
  DB.settings.adminPinHash=await sha256("tc:"+newP);saveDB();closeModal();toast("🔒 PIN badal gaya");
}

// ---------- Boot ----------
loadDB();
$("#brandName").textContent=DB.settings.appName||"Taleem Classes";
showScreen("home",false);
// App khulte hi server se taaza data; online wapas aane par aur
// app dobara saamne aane par bhi. Har 90 second me halki check.
syncFromServer();
window.addEventListener("online",()=>syncFromServer());
document.addEventListener("visibilitychange",()=>{if(!document.hidden)syncFromServer();});
setInterval(()=>{if(!document.hidden)syncFromServer();},90000);
setTimeout(()=>{$("#splash").classList.add("gone");$("#app").classList.remove("hidden");},1400);
