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
// v1.3: banner carousel — admin ek se zyada banner laga sakta hai.
// Purana single banner (settings.banner) bhi chalta rahega: agar banners
// list nahi hai to wahi ek banner carousel me dikhega. Saved data nahi khoyega.
function effectiveBanners(){
  const list=DB.settings.banners;
  if(Array.isArray(list)&&list.length)
    return list.map(x=>{const b={...BANNER_DEFAULT,...x};
      if(b.subtitle===BANNER_OLD_SUB)b.subtitle=BANNER_DEFAULT.subtitle;return b;});
  return [effectiveBanner()];
}
// Categories admin manage kar sakta hai (settings.categories me save hoti hain).
const CAT_EMOJI={"Sab":"🌐","Class 1-5":"🧒","Class 6-8":"📗","Class 9-10":"📘","Class 11-12":"📙",
  "Competitive":"🏆","Computer":"💻","English":"🔤","BPSC TRE":"👨‍🏫","SSC":"🏛️","Railway":"🚂","Banking":"🏦"};
function categories(){
  const saved=DB.settings.categories;
  if(Array.isArray(saved)&&saved.length)
    return [{name:"Sab",emoji:"🌐"},...saved.filter(c=>c&&c.name&&c.name!=="Sab")
      .map(c=>({name:c.name,emoji:c.emoji||CAT_EMOJI[c.name]||"📚"}))];
  return TC_CATEGORIES.map(n=>({name:n,emoji:CAT_EMOJI[n]||"📚"}));
}
const categoryNames=()=>categories().map(c=>c.name);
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
  settings:{appName:"Taleem Classes",upiId:"",support:"",adminPinHash:"",banner:{...BANNER_DEFAULT},
    banners:null,categories:null,daily:{},studentAccounts:{},blockedStudents:{}},
  courses:[],students:[],enrollments:[],coupons:[],announcements:[],
  progress:{},quizAttempts:[],bookmarks:[]
};}
function loadDB(){
  try{DB=JSON.parse(localStorage.getItem(DB_KEY))||defaultDB();}catch(e){DB=defaultDB();}
  if(!DB.settings)DB=defaultDB();
  if(!DB.settings.banner)DB.settings.banner={...BANNER_DEFAULT};
  if(!("banners" in DB.settings))DB.settings.banners=null;
  if(!("categories" in DB.settings))DB.settings.categories=null;
  if(!DB.settings.daily||typeof DB.settings.daily!=="object")DB.settings.daily={};
  if(!DB.settings.studentAccounts||typeof DB.settings.studentAccounts!=="object")DB.settings.studentAccounts={};
  if(!DB.settings.blockedStudents||typeof DB.settings.blockedStudents!=="object")DB.settings.blockedStudents={};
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
// Course ki extra jankari (validity, features list, students base count)
// quiz wale jsonb me meta ke saath pack hoti hai — nayi table ki zaroorat nahi.
// Purana data (quiz = sirf sawalon ki list) bhi bilkul waisa hi chalta hai.
function packQuiz(c){
  const meta=c.meta||{};
  const hasMeta=!!(meta.validity||(meta.features&&meta.features.length)||meta.studentsBase);
  return hasMeta?{meta,questions:c.quiz||[]}:(c.quiz||[]);
}
function unpackQuiz(q){
  if(Array.isArray(q))return{quiz:q,meta:{}};
  if(q&&typeof q==="object")return{quiz:Array.isArray(q.questions)?q.questions:[],meta:q.meta||{}};
  return{quiz:[],meta:{}};
}
const courseToRow=c=>({id:c.id,title:c.title,cat:c.cat,src:c.src||"Taleem Classes",emoji:c.emoji||"📚",
  color:c.color||"",type:c.type||"video",free:!!c.free,price:c.price||0,discount:c.discount||0,
  rating:c.rating||4.8,descr:c.desc||"",url:c.url||"",theme:c.thumb||"",
  lessons:c.lessons||[],quiz:packQuiz(c)});
const rowToCourse=r=>{const u=unpackQuiz(r.quiz);return{id:r.id,title:r.title,cat:r.cat,src:r.src,emoji:r.emoji,color:r.color,
  type:r.type||"video",free:!!r.free,price:r.price||0,discount:r.discount||0,rating:r.rating||4.8,
  desc:r.descr||"",url:r.url||"",thumb:r.theme||"",lessons:r.lessons||[],quiz:u.quiz,meta:u.meta};};
const enrollToRow=e=>({id:e.id,course_id:e.courseId,name:e.name,mobile:e.mobile,amount:e.amount||0,
  utr:e.utr||"",coupon:e.coupon||"",status:e.status||"pending"});
const rowToEnroll=r=>({id:r.id,courseId:r.course_id,name:r.name,mobile:r.mobile,amount:r.amount||0,
  utr:r.utr||"",coupon:r.coupon||"",status:r.status||"pending",
  at:r.created_at?Date.parse(r.created_at):Date.now()});
const UPSERT="resolution=merge-duplicates,return=minimal";
function pushCourse(c){if(c)sbWrite("POST","/rest/v1/tc_courses",courseToRow(c),UPSERT);}
function pushSettingKey(key,value){
  sbWrite("POST","/rest/v1/tc_settings",[{key,value}],UPSERT);
}
function pushSettings(){
  if(!SB_ON)return;
  const s=DB.settings;
  const rows=[
    {key:"appName",value:s.appName||"Taleem Classes"},
    {key:"upiId",value:s.upiId||""},
    {key:"support",value:s.support||""},
    {key:"banner",value:JSON.stringify(s.banner||BANNER_DEFAULT)}
  ];
  // Banners/categories/daily sirf tab bhejo jab phone par asal data ho —
  // khaali default se server ka asal data kabhi na mite. (Admin ke save
  // par ye teeno pushSettingKey se seedha bhi jate hain.)
  if(Array.isArray(s.banners)&&s.banners.length)rows.push({key:"banners",value:JSON.stringify(s.banners)});
  if(Array.isArray(s.categories)&&s.categories.length)rows.push({key:"categories",value:JSON.stringify(s.categories)});
  if(s.daily&&Object.keys(s.daily).length)rows.push({key:"daily",value:JSON.stringify(s.daily)});
  sbWrite("POST","/rest/v1/tc_settings",rows,UPSERT);
}
function pushAnnouncement(a){sbWrite("POST","/rest/v1/tc_announcements",{id:a.id,title:a.title,body:a.body},UPSERT);}
function pushCoupon(c){sbWrite("POST","/rest/v1/tc_coupons",{code:c.code,off:c.off,active:c.active!==false},UPSERT);}
function pushStudent(s){sbWrite("POST","/rest/v1/tc_students",{mobile:s.mobile,name:s.name},UPSERT);}
function pushEnrollment(e){sbWrite("POST","/rest/v1/tc_enrollments",enrollToRow(e),UPSERT);}
function pushProgress(mobile,cid){
  if(!mobile||!cid)return;
  const done=DB.progress[mobile+":"+cid]||[];
  // Mock test / daily practice ke extra result (correct, wrong, accuracy...)
  // bhi saath save hote hain taaki leaderboard aur result har phone par mile.
  const scores=DB.quizAttempts.filter(a=>a.mobile===mobile&&a.courseId===cid)
    .map(a=>{const{courseId,mobile:m,...rest}=a;return rest;});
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
    // v1.3 ke naye settings (banners/categories/daily): server par na hon aur
    // is phone par asal data ho to pehle server par chadh jayen.
    const serverKeys=new Set(data.settings.map(x=>x.key));
    const extraRows=[];
    if(!serverKeys.has("banners")&&Array.isArray(s.banners)&&s.banners.length)
      extraRows.push({key:"banners",value:JSON.stringify(s.banners)});
    if(!serverKeys.has("categories")&&Array.isArray(s.categories)&&s.categories.length)
      extraRows.push({key:"categories",value:JSON.stringify(s.categories)});
    if(!serverKeys.has("daily")&&s.daily&&Object.keys(s.daily).length)
      extraRows.push({key:"daily",value:JSON.stringify(s.daily)});
    if(extraRows.length){await sbWriteNow("POST","/rest/v1/tc_settings",extraRows,UPSERT);migrated=true;}
    // Student accounts (mobile -> email/uid): dono taraf ka data jod kar rakho,
    // taaki kisi ka account link kabhi na khoye.
    let serverAccounts={};
    try{const row=data.settings.find(x=>x.key==="studentAccounts");
      if(row)serverAccounts=JSON.parse(row.value)||{};}catch(e){}
    const mergedAccounts={...serverAccounts,...(s.studentAccounts||{})};
    if(JSON.stringify(mergedAccounts)!==JSON.stringify(serverAccounts)&&Object.keys(mergedAccounts).length){
      await sbWriteNow("POST","/rest/v1/tc_settings",
        [{key:"studentAccounts",value:JSON.stringify(mergedAccounts)}],UPSERT);
      migrated=true;
    }
    s.studentAccounts=mergedAccounts;
    // Block kiye gaye students ki list bhi server par rahe taaki har
    // phone par wahi niyam lage. Server par na ho aur yahan ho to chadha do.
    if(!serverKeys.has("blockedStudents")&&s.blockedStudents&&Object.keys(s.blockedStudents).length){
      await sbWriteNow("POST","/rest/v1/tc_settings",
        [{key:"blockedStudents",value:JSON.stringify(s.blockedStudents)}],UPSERT);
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
        .map(a=>{const{courseId,mobile:m,...rest}=a;return rest;});
      const srv=serverProg.get(k);
      const srvDone=(srv&&srv.done)||[],srvScores=(srv&&Array.isArray(srv.quiz_scores))?srv.quiz_scores:[];
      const done=[...new Set([...srvDone,...localDone])];
      const scoreKey=x=>x.at+"_"+x.score+"_"+(x.mock??"")+"_"+(x.kind||"");
      const scoreKeys=new Set(srvScores.map(scoreKey));
      const scores=[...srvScores,...localScores.filter(x=>!scoreKeys.has(scoreKey(x)))];
      if(!srv||done.length!==srvDone.length||scores.length!==srvScores.length){
        await sbWriteNow("POST","/rest/v1/tc_progress",
          {id:k,mobile,course_id:cid,done,quiz_scores:scores,updated_at:new Date().toISOString()},UPSERT);
        migrated=true;
      }
    }
    if(migrated)data=await sbPullAll();
    // Server wala data lagao (Admin PIN aur bookmarks phone par hi rehte hain)
    const before=JSON.stringify([DB.courses,DB.announcements,DB.coupons,DB.enrollments,DB.settings.banner,DB.settings.banners,DB.settings.categories,DB.settings.daily,DB.settings.upiId]);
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
      try{if(setMap.banners)DB.settings.banners=JSON.parse(setMap.banners);}catch(e){}
      try{if(setMap.categories)DB.settings.categories=JSON.parse(setMap.categories);}catch(e){}
      try{if(setMap.daily)DB.settings.daily=JSON.parse(setMap.daily);}catch(e){}
      try{if(setMap.blockedStudents)DB.settings.blockedStudents=JSON.parse(setMap.blockedStudents)||{};}catch(e){}
    }
    DB.progress={};DB.quizAttempts=[];
    data.progress.forEach(p=>{
      DB.progress[p.mobile+":"+p.course_id]=Array.isArray(p.done)?p.done:[];
      (Array.isArray(p.quiz_scores)?p.quiz_scores:[]).forEach(q=>
        DB.quizAttempts.push({courseId:p.course_id,mobile:p.mobile,...q}));
    });
    sbLastOk=Date.now();
    // Admin ne is student ko block kar diya ho to turant bahar karo
    if(me&&me.mobile&&isBlocked(me.mobile)){
      saveSession(null);me=null;
      localStorage.removeItem("tc_me");localStorage.removeItem("tc_guest");
      toast("🚫 Tumhara account admin ne band kar diya hai — madad ke liye coaching se sampark karo");
      showScreen("login",false);
    }
    saveDB();
    $("#brandName").textContent=DB.settings.appName||"Taleem Classes";
    $("#bellDot").classList.toggle("hidden",!DB.announcements.length);
    const after=JSON.stringify([DB.courses,DB.announcements,DB.coupons,DB.enrollments,DB.settings.banner,DB.settings.banners,DB.settings.categories,DB.settings.daily,DB.settings.upiId]);
    // Chalti hui video/quiz/mock test/form ko disturb mat karo — sirf safe screen refresh
    if(before!==after&&$("#modal").classList.contains("hidden")&&
       ["home","courses","tests","leaderboard","mycourses","profile","announce","admin"].includes(curScreen)){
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
function closeModal(){$("#modal").classList.add("hidden");openStudentMobile=null;}
$("#modal").addEventListener("click",e=>{if(e.target.id==="modal")closeModal();});

// ---------- Navigation ----------
const NAV_SCREENS=["home","courses","tests","mycourses","profile"];
function showScreen(name,push=true){
  if(curScreen==="mock"&&name!=="mock")stopMockTimer();
  if(curScreen==="home"&&name!=="home")stopBannerAuto();
  if(push&&curScreen!==name)navStack.push(curScreen);
  curScreen=name;
  $$(".screen").forEach(s=>s.classList.add("hidden"));
  $("#screen-"+name).classList.remove("hidden");
  $$(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.nav===name));
  $("#backBtn").classList.toggle("hidden",NAV_SCREENS.includes(name)||name==="login");
  $("#bottomnav").classList.toggle("hidden",name==="login");
  $("#topbar").classList.toggle("hidden",name==="login");
  $("#screens").scrollTop=0;
  ({login:renderLogin,home:renderHome,courses:renderCourses,tests:renderTests,detail:renderDetail,learn:renderLearn,
    daily:renderDaily,leaderboard:renderLeaderboard,
    mycourses:renderMy,profile:renderProfile,announce:renderAnnounce,admin:renderAdmin}[name]||(()=>{}))();
}
function goBack(){
  if(!$("#modal").classList.contains("hidden"))return closeModal();
  const prev=navStack.pop()||"home";showScreen(prev,false);
}
window.addEventListener("popstate",()=>goBack());

// ---------- Helpers ----------
const courseById=id=>DB.courses.find(c=>c.id===id);
const myEnroll=cid=>me?DB.enrollments.find(e=>e.courseId===cid&&e.mobile===me.mobile&&e.status!=="removed"):null;
// Admin kisi student ko block kar sakta hai — block student login/enroll/test nahi kar payega
const isBlocked=mobile=>!!(mobile&&DB.settings.blockedStudents&&DB.settings.blockedStudents[mobile]);
function blockedToast(){toast("🚫 Tumhara account admin ne band kar diya hai — madad ke liye coaching se sampark karo");}
const isEnrolled=cid=>{const e=myEnroll(cid);return e&&e.status==="approved";};
function finalPrice(c){return Math.max(0,Math.round((c.price||0)*(1-(c.discount||0)/100)));}
function progressPct(cid){
  const c=courseById(cid);if(!c||!me)return 0;
  const done=(DB.progress[me.mobile+":"+cid]||[]).length;
  return c.lessons.length?Math.round(done/c.lessons.length*100):0;
}
const isTestSeries=c=>c&&c.type==="test";
function studentsCount(c){
  const real=DB.enrollments.filter(e=>e.courseId===c.id&&e.status==="approved").length;
  return real+((c.meta&&c.meta.studentsBase)||0);
}
function starsHtml(rating){
  const r=Math.max(0,Math.min(5,rating||4.8)),full=Math.round(r);
  return `<span class="stars">${"★".repeat(full)}${"☆".repeat(5-full)}</span> <b>${Number(r).toFixed(1)}</b>`;
}
// ---------- Points / streak / leaderboard ----------
function attemptPoints(a){
  if(String(a.courseId).startsWith("daily:"))return (a.score||0)*5;
  if(a.mock!==undefined&&a.mock!==null)return (a.correct||0)*10;
  return (a.score||0)*10;
}
function pointsOf(mobile){
  return DB.quizAttempts.filter(a=>a.mobile===mobile).reduce((s,a)=>s+attemptPoints(a),0);
}
function leaderboardData(){
  const byMobile={};
  DB.students.forEach(s=>byMobile[s.mobile]={name:s.name,mobile:s.mobile,points:0,tests:0});
  DB.quizAttempts.forEach(a=>{
    if(!byMobile[a.mobile])byMobile[a.mobile]={name:"Student",mobile:a.mobile,points:0,tests:0};
    byMobile[a.mobile].points+=attemptPoints(a);
    byMobile[a.mobile].tests++;
  });
  return Object.values(byMobile).sort((x,y)=>y.points-x.points||y.tests-x.tests);
}
function myRank(){
  if(!me)return 0;
  const i=leaderboardData().findIndex(x=>x.mobile===me.mobile);
  return i<0?0:i+1;
}
function dateKey(d){const x=d||new Date();
  return x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0");}
function dailyQuestions(key){return (DB.settings.daily&&DB.settings.daily[key])||[];}
function dailyAttempt(mobile,key){
  return DB.quizAttempts.filter(a=>a.mobile===mobile&&a.courseId==="daily:"+key)
    .sort((x,y)=>y.at-x.at)[0]||null;
}
function streakOf(mobile){
  if(!mobile)return 0;
  const days=new Set(DB.quizAttempts
    .filter(a=>a.mobile===mobile&&String(a.courseId).startsWith("daily:"))
    .map(a=>String(a.courseId).slice(6)));
  let streak=0;const d=new Date();
  if(!days.has(dateKey(d)))d.setDate(d.getDate()-1); // aaj na kiya ho to kal se ginno
  while(days.has(dateKey(d))){streak++;d.setDate(d.getDate()-1);}
  return streak;
}
function myStreak(){return me?streakOf(me.mobile):0;}
function progressPctFor(mobile,cid){
  const c=courseById(cid);if(!c||!mobile)return 0;
  const done=(DB.progress[mobile+":"+cid]||[]).length;
  return c.lessons.length?Math.round(done/c.lessons.length*100):0;
}
function setCat(name){catFilter=name;}
function setTab(t){tabFilter=t;}
function badges(c){
  // Salman ki demand: card ke upar "FREE" badge bilkul nahi —
  // muft course alag "Muft Courses" section/tab me dikhte hain.
  let b=c.free?"":'<span class="badge premium">PREMIUM</span>';
  if(isTestSeries(c))b+=`<span class="badge test" ${c.free?"":'style="left:auto;right:8px"'}>📝 TEST SERIES</span>`;
  else if(c.type==="info")b+='<span class="badge jankari" style="left:auto;right:8px">ℹ️ Jankari</span>';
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
  const fp=finalPrice(c),sc=studentsCount(c),validity=(c.meta&&c.meta.validity)||"";
  const countLine=isTestSeries(c)
    ?`📝 ${(c.lessons||[]).length} Mock Test`
    :`📑 ${(c.lessons||[]).length} lesson${c.quiz&&c.quiz.length?" • 📝 Test":""}`;
  return `<button class="card" onclick="openCourse('${c.id}')">
    <div class="thumb" style="${thumbStyle(c)}">${badges(c)}${c.thumb?"":`<span>${c.emoji||"📚"}</span>`}</div>
    <div class="card-body"><h4>${esc(c.title)}</h4>
    <div class="src">${esc(c.src||"Taleem Classes")} • ${esc(c.cat)}</div>
    <div class="card-meta">${starsHtml(c.rating)}${sc?`<span>👥 ${sc.toLocaleString("en-IN")} students</span>`:""}</div>
    <div class="price-row">${c.free||fp===0?`<span class="price-info">${countLine}</span>`:
      `<span class="price">${inr(fp)}</span>${c.discount?`<span class="mrp">${inr(c.price)}</span><span class="off">${c.discount}% OFF</span>`:""}`}</div>
    ${validity?`<div class="validity">⏳ ${esc(validity)}</div>`:""}
    </div></button>`;
}
function filteredCourses(wantTests){
  return DB.courses.filter(c=>{
    if(wantTests?!isTestSeries(c):isTestSeries(c))return false;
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
let bannerAutoTimer=null;
function stopBannerAuto(){if(bannerAutoTimer){clearInterval(bannerAutoTimer);bannerAutoTimer=null;}}
function greetingText(){
  const h=new Date().getHours();
  const g=h<12?"Suprabhat ☀️":h<17?"Namaste 🙏":"Shubh Sandhya 🌆";
  return me?`${g}, ${esc(me.name.split(" ")[0])}!`:`${g}!`;
}
function renderHome(){
  const all=DB.courses.filter(c=>!isTestSeries(c));
  const tests=DB.courses.filter(isTestSeries);
  const free=all.filter(c=>c.free), prem=all.filter(c=>!c.free);
  const trending=[...all].sort((a,b)=>studentsCount(b)-studentsCount(a)||(b.rating||0)-(a.rating||0)).slice(0,8);
  const banners=effectiveBanners();
  const todayQ=dailyQuestions(dateKey());
  const todayDone=me&&dailyAttempt(me.mobile,dateKey());
  const streak=myStreak();
  const cont=me?DB.enrollments.filter(e=>e.mobile===me.mobile&&e.status==="approved")
    .map(e=>courseById(e.courseId)).filter(c=>c&&!isTestSeries(c)&&c.lessons.length)
    .sort((a,b)=>progressPct(b.id)-progressPct(a.id)).slice(0,3):[];
  const lb=leaderboardData().filter(x=>x.points>0).slice(0,3);
  $("#screen-home").innerHTML=`
  <div class="greet">
    <div class="avatar">${me?"🧑‍🎓":"🎓"}</div>
    <div><h2>${greetingText()}</h2><p>${me?"Aaj ki padhai shuru karein?":"Padhai sabke liye — course chuno aur shuru karo"}</p></div>
    ${me?`<button class="pts" onclick="showScreen('leaderboard')">⭐ ${pointsOf(me.mobile)} pts</button>`:""}
  </div>
  <div class="bn-carousel" id="bnCarousel">
    ${banners.map(b=>`<div class="bn-slide">${bannerHtml(b)}</div>`).join("")}
  </div>
  ${banners.length>1?`<div class="bn-dots-row" id="bnDots">${banners.map((_,i)=>`<span class="${i===0?'on':''}"></span>`).join("")}</div>`:""}
  <div class="searchbar"><input id="homeSearch" placeholder="🔍 Course search karo — jaise BPSC TRE" value="${esc(searchQ)}"></div>
  <div class="cat-row">${categories().map(c=>`<button class="cat-item ${catFilter===c.name?'on':''}" onclick="setCat(decodeURIComponent('${encodeURIComponent(c.name)}'));setTab('all');showScreen('courses')"><span class="cat-ico">${c.emoji}</span>${esc(c.name)}</button>`).join("")}</div>
  ${cont.length?`<div class="sec-head"><h3>▶️ Padhai Jaari Rakho</h3><button onclick="showScreen('mycourses')">Sab dekho ›</button></div>
  ${cont.map(c=>continueCard(c)).join("")}`:""}
  <div class="sec-head"><h3>🔥 Daily Practice</h3></div>
  <button class="daily-card" onclick="showScreen('daily')">
    <h3>Roz ke Sawal${streak?`<span class="streak-pill">🔥 ${streak} din streak</span>`:""}</h3>
    <p>${todayQ.length?`Aaj ke ${todayQ.length} sawal taiyaar hain — jawab do, points kamao aur leaderboard par upar badho!`:"Aaj ke sawal jald aayenge. Roz practice karne se exam me number pakke hote hain."}</p>
    <span class="cta">${todayDone?"✅ Aaj ka ho gaya — Result dekho":todayQ.length?"Abhi Practice Karo ›":"Dekho ›"}</span>
  </button>
  ${DB.announcements.length?`<div class="info-box">📢 <b>${esc(DB.announcements[0].title)}</b><br>${esc(DB.announcements[0].body)}</div>`:""}
  ${!DB.courses.length?`<div class="empty"><span class="big">📚</span><b style="color:var(--ink)">Abhi koi course nahi hai</b><br>Admin Panel se course add karein —<br>Profile › Admin Panel › Course › Naya Course.</div>`:""}
  ${trending.length?`<div class="sec-head"><h3>🔥 Trending Courses</h3><button onclick="setTab('all');setCat('Sab');showScreen('courses')">Sab dekho ›</button></div>
  <div class="hscroll">${trending.map(courseCard).join("")}</div>`:""}
  ${free.length?`<div class="sec-head"><h3>🌱 Muft Courses</h3><button onclick="setTab('free');showScreen('courses')">Sab dekho ›</button></div>
  <div class="grid">${free.slice(0,6).map(courseCard).join("")}</div>`:""}
  ${tests.length?`<div class="sec-head"><h3>📝 Test Series</h3><button onclick="showScreen('tests')">Sab dekho ›</button></div>
  <div class="hscroll">${tests.slice(0,8).map(courseCard).join("")}</div>`:""}
  ${prem.length?`<div class="sec-head"><h3>⭐ Premium Courses</h3><button onclick="setTab('premium');showScreen('courses')">Sab dekho ›</button></div>
  <div class="grid">${prem.slice(0,4).map(courseCard).join("")}</div>`:""}
  ${lb.length?`<div class="sec-head"><h3>🏆 Leaderboard</h3><button onclick="showScreen('leaderboard')">Poori list ›</button></div>
  ${lb.map((x,i)=>`<div class="lb-row ${me&&x.mobile===me.mobile?'me':''}"><span class="lb-rank">${["🥇","🥈","🥉"][i]}</span><b>${esc(x.name)}</b><span class="lb-pts">⭐ ${x.points} pts</span></div>`).join("")}`:""}
  ${DB.courses.some(c=>c.type==="info")?`<div class="info-box" style="margin-top:20px">ℹ️ <b>Jankari</b> label wale course sirf jankari page hain — unka video app ke andar nahi chalta, official portal ka rasta diya gaya hai. Baaki sab video app ke andar hi chalte hain.</div>`:""}`;
  $("#homeSearch").addEventListener("input",e=>{searchQ=e.target.value;});
  $("#homeSearch").addEventListener("change",()=>showScreen("courses"));
  $("#bellDot").classList.toggle("hidden",!DB.announcements.length);
  // Banner carousel: dots + apne aap aage badhna
  stopBannerAuto();
  const car=$("#bnCarousel");
  if(car&&banners.length>1){
    let idx=0;
    const dots=$$("#bnDots span");
    car.addEventListener("scroll",()=>{
      idx=Math.round(car.scrollLeft/car.clientWidth);
      dots.forEach((d,i)=>d.classList.toggle("on",i===idx));
    },{passive:true});
    bannerAutoTimer=setInterval(()=>{
      if(curScreen!=="home"||document.hidden)return stopBannerAuto();
      idx=(idx+1)%banners.length;
      car.scrollTo({left:idx*car.clientWidth,behavior:"smooth"});
    },4200);
  }
}
function continueCard(c){
  const pct=progressPct(c.id);
  const done=me?(DB.progress[me.mobile+":"+c.id]||[]):[];
  const nextIdx=c.lessons.findIndex((_,i)=>!done.includes(i));
  return `<button class="cont-card" onclick="startLearn('${c.id}',${nextIdx<0?0:nextIdx})">
    <span class="cont-thumb" style="${thumbStyle(c)}">${c.thumb?"":(c.emoji||"📚")}</span>
    <span class="grow"><b>${esc(c.title)}</b>
    <span class="meta">${nextIdx<0?"🏆 Course pura ho gaya!":`Agla: ${esc(c.lessons[nextIdx].t)}`}</span>
    <span class="progress" style="display:block"><span style="width:${pct}%"></span></span>
    <span class="meta">${pct}% pura • ${done.length}/${c.lessons.length} lesson</span></span>
    <span class="cont-play">▶</span></button>`;
}

// ---------- COURSES ----------
function renderCourses(){
  const list=filteredCourses(false);
  const anyCourse=DB.courses.some(c=>!isTestSeries(c));
  $("#screen-courses").innerHTML=`
  <div class="searchbar" style="margin-top:0"><input id="cSearch" placeholder="🔍 Course search karo" value="${esc(searchQ)}"></div>
  <div class="tabs" style="margin-top:14px">
    <button class="${tabFilter==='all'?'on':''}" onclick="setTab('all');renderCourses()">Sab</button>
    <button class="${tabFilter==='free'?'on':''}" onclick="setTab('free');renderCourses()">🌱 Muft</button>
    <button class="${tabFilter==='premium'?'on':''}" onclick="setTab('premium');renderCourses()">⭐ Premium</button>
  </div>
  <div class="cat-row" style="padding-top:2px">${categories().map(c=>`<button class="cat-item ${catFilter===c.name?'on':''}" onclick="setCat(decodeURIComponent('${encodeURIComponent(c.name)}'));renderCourses()"><span class="cat-ico">${c.emoji}</span>${esc(c.name)}</button>`).join("")}</div>
  ${list.length?`<div class="grid" style="margin-top:12px">${list.map(courseCard).join("")}</div>`
    :!anyCourse?`<div class="empty"><span class="big">📚</span><b style="color:var(--ink)">Abhi koi course nahi hai</b><br>Admin Panel se course add karein —<br>Profile › Admin Panel › Course › Naya Course.</div>`
    :`<div class="empty"><span class="big">🔍</span>Is category me abhi koi course nahi hai.</div>`}`;
  $("#cSearch").addEventListener("input",e=>{searchQ=e.target.value;const v=e.target.value;renderCourses();const i=$("#cSearch");i.focus();i.setSelectionRange(v.length,v.length);});
}

// ---------- TESTS (Test Series + Daily + Leaderboard) ----------
function renderTests(){
  const tests=DB.courses.filter(isTestSeries);
  const todayQ=dailyQuestions(dateKey());
  const todayDone=me&&dailyAttempt(me.mobile,dateKey());
  const streak=myStreak();
  $("#screen-tests").innerHTML=`
  <div class="sec-head" style="margin-top:2px"><h3>📝 Tests</h3>
  ${me?`<button onclick="showScreen('leaderboard')">⭐ ${pointsOf(me.mobile)} pts • Rank #${myRank()||"-"}</button>`:""}</div>
  <button class="daily-card" onclick="showScreen('daily')">
    <h3>🔥 Daily Practice${streak?`<span class="streak-pill">${streak} din streak</span>`:""}</h3>
    <p>${todayQ.length?`Aaj ke ${todayQ.length} sawal — har sahi jawab par 5 points!`:"Aaj ke sawal jald aayenge. Roz practice = exam me pakke number."}</p>
    <span class="cta">${todayDone?"✅ Aaj ka ho gaya — Result dekho":todayQ.length?"Abhi Practice Karo ›":"Dekho ›"}</span>
  </button>
  <button class="menu-item mt" onclick="showScreen('leaderboard')"><span class="mi">🏆</span>Leaderboard — Top Students<span class="arr">›</span></button>
  <div class="sec-head"><h3>📝 Test Series</h3></div>
  ${tests.length?`<div class="grid">${tests.map(courseCard).join("")}</div>`
    :`<div class="empty"><span class="big">📝</span><b style="color:var(--ink)">Abhi koi test series nahi hai</b><br>Admin Panel › Tests se test series aur mock test add karein.</div>`}`;
}

// ---------- COURSE DETAIL ----------
function openCourse(id){curCourse=courseById(id);showScreen("detail");}
function lessonRow(c,l,i){
  const open=isEnrolled(c.id)||l.demo;
  return `<button class="lesson" onclick="${open?`startLearn('${c.id}',${i})`:`toast('🔒 Pehle enroll karo, phir ye lesson khulega')`}">
    <span class="play">${l.kind==="text"||l.kind==="upload-pdf"||l.kind==="pdf-url"?"📄":"▶"}</span>
    <span><b>${esc(l.t)}</b><small>${lessonKindLabel(l)}</small></span>
    ${l.demo&&!isEnrolled(c.id)?'<span class="demo-tag">🎬 DEMO</span>':open?"":'<span class="lock">🔒</span>'}</button>`;
}
function chaptersHtml(c){
  // Lessons ko chapter ke hisaab se group karo (jis kram me pehle aaya)
  const groups=[],seen={};
  c.lessons.forEach((l,i)=>{
    const ch=(l.chapter||"").trim()||"Saare Lessons";
    if(!seen[ch]){seen[ch]={name:ch,items:[]};groups.push(seen[ch]);}
    seen[ch].items.push([l,i]);
  });
  const showHeads=groups.length>1||(groups.length===1&&groups[0].name!=="Saare Lessons");
  return groups.map(g=>`${showHeads?`<div class="chapter-head">📂 ${esc(g.name)}</div>`:""}
    ${g.items.map(([l,i])=>lessonRow(c,l,i)).join("")}`).join("");
}
function mockBest(cid,idx){
  if(!me)return null;
  const atts=DB.quizAttempts.filter(a=>a.mobile===me.mobile&&a.courseId===cid&&a.mock===idx);
  return atts.length?atts.sort((x,y)=>y.score-x.score)[0]:null;
}
function renderDetail(){
  const c=curCourse;if(!c)return showScreen("home",false);
  const enr=myEnroll(c.id), fp=finalPrice(c), enrolled=isEnrolled(c.id);
  const meta=c.meta||{}, sc=studentsCount(c);
  const features=(meta.features&&meta.features.length)?meta.features:
    (isTestSeries(c)?["📝 Exam pattern par mock tests","⏱️ Timer ke saath asal exam jaisa mahaul","📊 Turant result aur har sawal ka jawab","🏆 Leaderboard par rank"]
      :["🎥 Video lessons app ke andar","📄 PDF notes","📝 Sawal-jawab test","📱 Mobile par kabhi bhi padho"]);
  let stickyBtn="";
  if(enrolled)stickyBtn=isTestSeries(c)
    ?`<button class="btn btn-mint" onclick="document.querySelector('#mockList')?.scrollIntoView({behavior:'smooth'})">📝 Mock Test Do</button>`
    :`<button class="btn btn-mint" onclick="startLearn('${c.id}')">▶️ Padhai Jaari Rakho (${progressPct(c.id)}%)</button>`;
  else if(enr&&enr.status==="pending")stickyBtn=`<button class="btn btn-ghost" onclick="toast('⏳ Payment claim admin ke paas hai — approve hote hi khul jayega')">⏳ Approval Baki Hai</button>`;
  else if(c.free||fp===0)stickyBtn=`<button class="btn btn-mint" onclick="enrollFree('${c.id}')">🎒 Abhi Enroll Karo</button>`;
  else stickyBtn=`<button class="btn btn-primary" onclick="buyCourse('${c.id}')">🛒 Abhi Kharido</button>`;
  const priceBlock=(c.free||fp===0)
    ?`<div class="sb-price"><span class="price-info" style="font-size:14px">${isTestSeries(c)?`📝 ${c.lessons.length} Mock Test`:`📑 ${c.lessons.length} lesson`}</span>${meta.validity?`<div class="validity">⏳ ${esc(meta.validity)}</div>`:""}</div>`
    :`<div class="sb-price"><span class="price">${inr(fp)}</span>${c.discount?` <span class="mrp">${inr(c.price)}</span> <span class="off">${c.discount}% OFF</span>`:""}${meta.validity?`<div class="validity">⏳ ${esc(meta.validity)}</div>`:""}</div>`;
  $("#screen-detail").innerHTML=`
  <div class="detail-hero" style="${thumbStyle(c)}">${badges(c)}${c.thumb?"":`<span>${c.emoji||"📚"}</span>`}</div>
  <h1 class="title">${esc(c.title)}</h1>
  <div class="meta">👨‍🏫 ${esc(c.src||"Taleem Classes")} • 📂 ${esc(c.cat)}<br>
  ${c.type==="info"?"ℹ️ Ye <b>Jankari</b> course hai — video app ke andar nahi chalega, official portal ka rasta milega.":isTestSeries(c)?"📝 Timer, negative marking aur turant result ke saath mock tests.":"▶️ Video app ke andar hi chalega, bahar nahi jana padega."}</div>
  <div class="detail-stats">
    <div class="dstat"><b>${starsHtml(c.rating)}</b><span>Rating</span></div>
    <div class="dstat"><b>👥 ${sc.toLocaleString("en-IN")}</b><span>Students</span></div>
    <div class="dstat"><b>${isTestSeries(c)?"📝 "+c.lessons.length:"📑 "+c.lessons.length}</b><span>${isTestSeries(c)?"Mock Tests":"Lessons"}</span></div>
    <div class="dstat"><b>${meta.validity?esc(meta.validity):"♾️"}</b><span>Validity</span></div>
  </div>
  ${enr&&enr.status==="pending"?`<div class="info-box">⏳ Tumhara payment claim admin ke paas hai. Approve hote hi ${isTestSeries(c)?"test series":"course"} khul jayega.</div>`:""}
  <div class="sec-head"><h3>✨ Is ${isTestSeries(c)?"test series":"course"} me kya milega</h3></div>
  <div class="feat-list">${features.map(f=>`<div><span class="tick">✓</span>${esc(f)}</div>`).join("")}</div>
  ${c.desc?`<div class="sec-head"><h3>📖 ${isTestSeries(c)?"Test Series":"Course"} ke baare me</h3></div>
  <p class="meta" style="font-size:14px;white-space:pre-line">${esc(c.desc)}</p>`:""}
  ${isTestSeries(c)?`
  <div class="sec-head" id="mockList"><h3>📝 Mock Tests (${c.lessons.length})</h3></div>
  ${c.lessons.length?c.lessons.map((m,i)=>{
    const best=mockBest(c.id,i), open=enrolled||m.demo;
    return `<button class="lesson" onclick="${open?`startMock('${c.id}',${i})`:`toast('🔒 Pehle enroll karo, phir mock test khulega')`}">
    <span class="play">📝</span>
    <span><b>${esc(m.t)}</b><small>${(m.questions||[]).length} sawal • ⏱️ ${m.timeMin||30} minute${m.negative?` • Negative: -${m.negative}`:""}${best?` • 🏆 Best: ${best.score}/${best.total}`:""}</small></span>
    ${m.demo&&!enrolled?'<span class="demo-tag">🎬 DEMO</span>':open?"":'<span class="lock">🔒</span>'}</button>`;}).join("")
  :`<div class="empty"><span class="big">📝</span>Abhi is series me mock test nahi hai.</div>`}`
  :`
  <div class="sec-head"><h3>📑 Syllabus — Lessons (${c.lessons.length})</h3></div>
  ${c.lessons.length?chaptersHtml(c):`<div class="empty"><span class="big">📑</span>Abhi lessons add nahi hue hain.</div>`}
  ${c.quiz&&c.quiz.length?`<button class="btn btn-ghost mt" onclick="${enrolled?`startQuiz('${c.id}')`:`toast('🔒 Pehle enroll karo, phir test khulega')`}">📝 Test Do (${c.quiz.length} sawal)</button>`:""}`}
  <div class="sticky-bar">${priceBlock}${stickyBtn}</div>`;
}
// ---------- LOGIN (Supabase Auth: Email+Password aur Google) ----------
// Account se pehchan judti hai; enrollments/progress mobile number se jude
// rehte hain, isliye purane naam+mobile wale student ka data bhi jud jata hai
// jab wo usi mobile se account banata hai. Email/uid ka link tc_settings ke
// "studentAccounts" me save hota hai (nayi table ki zaroorat nahi).
let authSession=null, afterLoginCb=null, loginTab="login", googleEnabled=null;
try{authSession=JSON.parse(localStorage.getItem("tc_session")||"null");}catch(e){}
function saveSession(sess){
  authSession=sess;
  if(sess)localStorage.setItem("tc_session",JSON.stringify(sess));
  else localStorage.removeItem("tc_session");
}
async function authFetch(path,opts){
  opts=opts||{};
  const headers={apikey:SB_KEY,"Content-Type":"application/json"};
  if(opts.token)headers.Authorization="Bearer "+opts.token;
  const r=await fetch(SB_URL+"/auth/v1"+path,{method:opts.method||"POST",headers,
    body:opts.body!==undefined?JSON.stringify(opts.body):undefined});
  const txt=await r.text();let data=null;try{data=txt?JSON.parse(txt):null;}catch(e){}
  if(!r.ok){
    const msg=(data&&(data.msg||data.message||data.error_description||data.error))||("Server error "+r.status);
    throw new Error(authErrText(msg));
  }
  return data;
}
function authErrText(msg){
  msg=String(msg||"");
  if(/invalid login credentials/i.test(msg))return "Email ya password galat hai";
  if(/email not confirmed/i.test(msg))return "Pehle email par aaya confirmation link kholo, phir login karo";
  if(/already registered|already exists/i.test(msg))return "Ye email pehle se registered hai — login karo";
  if(/password/i.test(msg)&&/least|short|weak/i.test(msg))return "Password kam se kam 6 akshar ka rakho";
  if(/rate limit|too many/i.test(msg))return "Bahut zyada koshish ho gayi — thodi der baad try karo";
  if(/invalid email/i.test(msg))return "Sahi email likho";
  return msg;
}
function sessionFromAuth(data){
  if(!data||!data.access_token)return null;
  const u=data.user||{};
  const meta=u.user_metadata||{};
  return{access_token:data.access_token,refresh_token:data.refresh_token,
    expires_at:Date.now()+(data.expires_in||3600)*1000,
    user:{id:u.id||"",email:u.email||"",name:meta.name||meta.full_name||"",
      mobile:meta.mobile||""}};
}
function applySession(sess){
  saveSession(sess);
  if(!sess){me=null;localStorage.removeItem("tc_me");return;}
  const u=sess.user;
  // Mobile metadata me na ho to purane account-link se dhoondho
  let mobile=u.mobile||"";
  if(!mobile){
    const hit=Object.entries(DB.settings.studentAccounts||{})
      .find(([m,a])=>a&&(a.uid===u.id||(u.email&&a.email===u.email)));
    if(hit)mobile=hit[0];
  }
  me={name:u.name||(u.email?u.email.split("@")[0]:"Student"),mobile,email:u.email||"",uid:u.id||""};
  localStorage.setItem("tc_me",JSON.stringify(me));
  localStorage.removeItem("tc_guest");
  if(mobile)linkStudentAccount();
}
function linkStudentAccount(){
  if(!me||!me.mobile)return;
  if(!DB.students.find(s=>s.mobile===me.mobile)){
    const st={name:me.name,mobile:me.mobile,joined:Date.now()};
    DB.students.push(st);pushStudent(st);
  }
  DB.settings.studentAccounts=DB.settings.studentAccounts||{};
  DB.settings.studentAccounts[me.mobile]={email:me.email||"",uid:me.uid||"",name:me.name};
  saveDB();
  pushSettingKey("studentAccounts",JSON.stringify(DB.settings.studentAccounts));
}
async function refreshSession(){
  if(!authSession||!authSession.refresh_token)return false;
  try{
    const data=await authFetch("/token?grant_type=refresh_token",
      {body:{refresh_token:authSession.refresh_token}});
    const sess=sessionFromAuth(data);
    if(sess){applySession(sess);return true;}
  }catch(e){/* refresh fail — login dobara karna hoga */}
  saveSession(null);me=null;localStorage.removeItem("tc_me");
  return false;
}
async function checkGoogleEnabled(){
  if(googleEnabled!==null||!SB_ON)return googleEnabled;
  try{
    const r=await fetch(SB_URL+"/auth/v1/settings",{headers:{apikey:SB_KEY}});
    const d=await r.json();
    googleEnabled=!!(d&&d.external&&d.external.google);
  }catch(e){googleEnabled=false;}
  return googleEnabled;
}
function googleLogin(){
  if(!googleEnabled)return toast("Google login abhi chalu nahi hai — email se login karo, jald aa raha hai");
  const redirect=location.origin+location.pathname;
  location.href=SB_URL+"/auth/v1/authorize?provider=google&redirect_to="+encodeURIComponent(redirect);
}
async function handleAuthRedirect(){
  // Google login / password reset ke baad Supabase token URL ke hash me bhejta hai
  if(!location.hash||location.hash.length<2)return false;
  const p=new URLSearchParams(location.hash.slice(1));
  const access=p.get("access_token"),type=p.get("type");
  if(!access)return false;
  history.replaceState(null,"",location.pathname+location.search);
  try{
    const user=await authFetch("/user",{method:"GET",token:access});
    const sess=sessionFromAuth({access_token:access,refresh_token:p.get("refresh_token"),
      expires_in:+p.get("expires_in")||3600,user});
    applySession(sess);
    if(type==="recovery"){setTimeout(()=>newPasswordModal(),600);}
    else toast("🎉 Login ho gaya! Swagat hai, "+(me.name.split(" ")[0]||""));
    return true;
  }catch(e){toast("⚠️ Login pura nahi hua — dobara try karo");return false;}
}
function newPasswordModal(){
  openModal(`<h3>🔑 Naya Password Banao</h3>
  <label>Naya Password (kam se kam 6 akshar)</label>
  <input id="npPass" type="password" placeholder="Naya password likho">
  <button class="btn btn-primary mt" id="npGo">💾 Password Badal Do</button>`);
  $("#npGo").onclick=async()=>{
    const pass=$("#npPass").value;
    if(pass.length<6)return toast("Password kam se kam 6 akshar ka rakho");
    try{
      await authFetch("/user",{method:"PUT",token:authSession.access_token,body:{password:pass}});
      closeModal();toast("✅ Password badal gaya! Ab naye password se login hoga");
    }catch(e){toast("⚠️ "+e.message);}
  };
}
function completeProfileModal(cb){
  openModal(`<h3>📱 Mobile Number Jodo</h3>
  <p class="meta">Course aur payment ke liye mobile number zaroori hai. Agar pehle isi number se course liya tha to wo apne aap jud jayega.</p>
  <label>Mobile Number (10 digit)</label>
  <input id="cpMobile" type="tel" maxlength="10" placeholder="9876543210">
  <button class="btn btn-primary mt" id="cpGo">✅ Jod Do</button>`);
  $("#cpGo").onclick=()=>{
    const mobile=$("#cpMobile").value.trim();
    if(!/^[6-9]\d{9}$/.test(mobile))return toast("10 digit ka sahi mobile number dalo");
    me.mobile=mobile;
    if(authSession){authSession.user.mobile=mobile;saveSession(authSession);}
    localStorage.setItem("tc_me",JSON.stringify(me));
    linkStudentAccount();closeModal();
    if(isBlocked(mobile)){
      saveSession(null);me=null;localStorage.removeItem("tc_me");
      blockedToast();showScreen("login",false);return;
    }
    toast("✅ Mobile number jud gaya!");
    if(cb)cb();
  };
}
function ensureLogin(cb){
  if(me&&me.mobile&&isBlocked(me.mobile)){blockedToast();return;}
  if(me&&me.mobile)return cb();
  if(me&&!me.mobile)return completeProfileModal(cb);
  afterLoginCb=cb;
  showScreen("login");
  toast("🔐 Pehle login karo, phir aage badho");
}
function afterLogin(){
  const cb=afterLoginCb;afterLoginCb=null;
  if(me&&me.mobile&&isBlocked(me.mobile)){
    saveSession(null);me=null;localStorage.removeItem("tc_me");
    blockedToast();showScreen("login",false);return;
  }
  if(me&&!me.mobile)return completeProfileModal(()=>{showScreen("home",false);if(cb)cb();});
  showScreen("home",false);
  if(cb)cb();
}
function renderLogin(){
  const isLogin=loginTab==="login";
  $("#screen-login").innerHTML=`
  <div class="login-hero">
    <div class="login-logo">🎓</div>
    <h1>${esc(DB.settings.appName||"Taleem Classes")}</h1>
    <p>Padhai sabke liye — video, notes, mock test aur daily practice</p>
  </div>
  <div class="login-card">
    <h3>${isLogin?"👋 Wapas Swagat Hai!":"✨ Naya Account Banao"}</h3>
    <p class="meta">${isLogin?"Login karke apni padhai jaari rakho":"Ek minute me account banao aur padhai shuru karo"}</p>
    <div class="tabs" style="margin-top:16px">
      <button class="${isLogin?'on':''}" onclick="loginTab='login';renderLogin()">Login</button>
      <button class="${!isLogin?'on':''}" onclick="loginTab='signup';renderLogin()">Naya Account</button>
    </div>
    ${isLogin?`
    <label>📧 Email</label><input id="lgEmail" type="email" placeholder="tumhara@email.com" autocomplete="email">
    <label>🔑 Password</label><input id="lgPass" type="password" placeholder="Apna password" autocomplete="current-password">
    <div style="text-align:right;margin-top:9px"><button class="login-link" onclick="forgotPassword()">Password bhool gaye?</button></div>
    <button class="btn btn-primary mt" id="lgGo">🚀 Login Karo</button>`
    :`
    <label>👤 Poora Naam</label><input id="suName" placeholder="Jaise: Salman Ansari" autocomplete="name">
    <label>📧 Email</label><input id="suEmail" type="email" placeholder="tumhara@email.com" autocomplete="email">
    <label>📱 Mobile Number (10 digit)</label><input id="suMobile" type="tel" maxlength="10" placeholder="9876543210">
    <label>🔑 Password (kam se kam 6 akshar)</label><input id="suPass" type="password" placeholder="Naya password banao" autocomplete="new-password">
    <button class="btn btn-mint mt" id="suGo">✨ Account Banao</button>`}
    <div class="or-row">YA</div>
    <button class="google-btn ${googleEnabled===false?'off':''}" onclick="googleLogin()">
      <span class="g">G</span> Google se Login Karo</button>
    ${googleEnabled===false?`<p class="meta" style="text-align:center;margin-top:9px">Google login jald chalu hoga — tab tak email se login karo.</p>`:""}
  </div>
  <button class="guest-btn" onclick="guestEnter()">👀 Guest me Course Dekho ›</button>
  <p class="meta" style="text-align:center">Bina login sirf course dekh sakte ho —<br>enroll aur test ke liye login zaroori hai.</p>`;
  if(isLogin)$("#lgGo").onclick=doLogin;else $("#suGo").onclick=doSignup;
  if(googleEnabled===null)checkGoogleEnabled().then(()=>{if(curScreen==="login")renderLogin();});
}
function guestEnter(){
  localStorage.setItem("tc_guest","1");
  showScreen("home",false);
  toast("👀 Guest mode — course dekho, lene ke liye login karna hoga");
}
async function doLogin(){
  const email=$("#lgEmail").value.trim().toLowerCase(),pass=$("#lgPass").value;
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return toast("Sahi email likho");
  if(!pass)return toast("Password likho");
  const btn=$("#lgGo");btn.disabled=true;btn.textContent="⏳ Login ho raha hai...";
  try{
    const data=await authFetch("/token?grant_type=password",{body:{email,password:pass}});
    applySession(sessionFromAuth(data));
    toast("🎉 Login ho gaya! Swagat hai, "+(me.name.split(" ")[0]||""));
    syncFromServer();
    afterLogin();
  }catch(e){
    btn.disabled=false;btn.textContent="🚀 Login Karo";
    toast("⚠️ "+e.message);
  }
}
async function doSignup(){
  const name=$("#suName").value.trim(),email=$("#suEmail").value.trim().toLowerCase(),
    mobile=$("#suMobile").value.trim(),pass=$("#suPass").value;
  if(name.length<2)return toast("Poora naam likho");
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return toast("Sahi email likho");
  if(!/^[6-9]\d{9}$/.test(mobile))return toast("10 digit ka sahi mobile number dalo");
  if(pass.length<6)return toast("Password kam se kam 6 akshar ka rakho");
  const btn=$("#suGo");btn.disabled=true;btn.textContent="⏳ Account ban raha hai...";
  try{
    const data=await authFetch("/signup",{body:{email,password:pass,data:{name,mobile}}});
    if(data&&data.access_token){
      applySession(sessionFromAuth(data));
      toast("🎉 Account ban gaya! Swagat hai, "+name.split(" ")[0]);
      syncFromServer();
      afterLogin();
    }else{
      // Email confirmation chalu hai — pehle email confirm karna hoga
      loginTab="login";renderLogin();
      toast("📧 Email par confirmation link bheja hai — use kholo, phir login karo");
    }
  }catch(e){
    btn.disabled=false;btn.textContent="✨ Account Banao";
    toast("⚠️ "+e.message);
  }
}
async function forgotPassword(){
  const email=($("#lgEmail")&&$("#lgEmail").value.trim().toLowerCase())||"";
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return toast("Pehle upar apna email likho, phir 'Password bhool gaye' dabao");
  try{
    await authFetch("/recover",{body:{email,redirect_to:location.origin+location.pathname}});
    toast("📧 Password badalne ka link email par bheja hai — inbox check karo");
  }catch(e){toast("⚠️ "+e.message);}
}
async function authLogout(){
  try{
    if(authSession)await authFetch("/logout",{token:authSession.access_token});
  }catch(e){/* server par fail ho to bhi phone se logout ho jayega */}
  saveSession(null);me=null;
  localStorage.removeItem("tc_me");localStorage.removeItem("tc_guest");
  toast("Logout ho gaya 👋");
  showScreen("login",false);
}
function enrollFree(cid){
  ensureLogin(()=>{
    const old=myEnroll(cid);
    if(!old){const en={id:uid(),courseId:cid,name:me.name,mobile:me.mobile,amount:0,utr:"",status:"approved",at:Date.now()};DB.enrollments.push(en);pushEnrollment(en);}
    else if(old.status!=="approved"){old.status="approved";old.amount=0;old.utr="";pushEnrollment(old);}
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
  let claim=myEnroll(curCourse.id);
  if(claim&&claim.status!=="approved"){
    claim.amount=amount;claim.utr=utr;claim.coupon=appliedCoupon?appliedCoupon.code:"";
    claim.status="pending";claim.at=Date.now();
  }else{
    claim={id:uid(),courseId:curCourse.id,name:me.name,mobile:me.mobile,amount,utr,
      coupon:appliedCoupon?appliedCoupon.code:"",status:"pending",at:Date.now()};
    DB.enrollments.push(claim);
  }
  pushEnrollment(claim);
  appliedCoupon=null;saveDB();closeModal();
  toast("✅ Claim bhej diya! Admin approve karega");renderDetail();
}

// ---------- LEARN (video app ke andar) ----------
function startLearn(cid,idx=0){
  const c=courseById(cid);if(!c)return;
  const l=c.lessons[idx];
  // Demo lesson bina enroll kiye chalega; baaki ke liye enroll zaroori hai
  if(!isEnrolled(cid)&&!(l&&l.demo)){
    curCourse=c;showScreen("detail");
    return toast("🔒 Pehle enroll karo, phir ye lesson khulega");
  }
  curCourse=c;curLesson=idx;showScreen("learn");
}
function ytEmbed(l){
  if(l.playlist)return `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(l.playlist)}&rel=0`;
  if(l.video)return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(l.video)}?rel=0`;
  return "";
}
function parseYt(url){
  url=(url||"").trim();
  const list=(url.match(/[?&]list=([\w-]+)/)||[])[1]||"";
  const vid=(url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/))([\w-]{6,})/)||[])[1]||"";
  if(vid||list)return{video:vid||undefined,playlist:list||undefined};
  if(/^(PL|UU|OL|RD|LL)[\w-]{10,}$/.test(url))return{playlist:url};
  if(/^[\w-]{6,}$/.test(url))return{video:url};
  return{};
}
// Single video ka asli title YouTube se lao (bina API key ke, oEmbed se)
async function fetchYtTitle(videoId){
  const watch="https://www.youtube.com/watch?v="+encodeURIComponent(videoId);
  const urls=["https://www.youtube.com/oembed?url="+encodeURIComponent(watch)+"&format=json",
    "https://noembed.com/embed?url="+encodeURIComponent(watch)];
  for(const u of urls){
    try{
      const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),12000);
      const r=await fetch(u,{signal:ctl.signal});clearTimeout(t);
      if(!r.ok)continue;
      const d=await r.json();
      if(d&&d.title)return d.title;
    }catch(e){}
  }
  return "";
}
// Playlist ke SAARE video bina API key ke lao.
// Pehle Invidious ke public server try hote hain (200 video ek baar me,
// page=2,3... se aage ke bhi), phir YouTube RSS (aakhri 15 video).
const INVIDIOUS_HOSTS=["yt.chocolatemoo53.com","inv.nadeko.net","invidious.nerdvpn.de",
  "invidious.jing.rocks","inv.tux.pizza","invidious.privacyredirect.com","yt.artemislena.eu"];
async function fetchJsonTimeout(url,ms){
  const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),ms||20000);
  try{
    const r=await fetch(url,{signal:ctl.signal});
    if(!r.ok)throw new Error("HTTP "+r.status);
    return await r.json();
  }finally{clearTimeout(t);}
}
async function fetchPlaylistVideos(listId,onProgress){
  const MAX=500;
  for(const host of INVIDIOUS_HOSTS){
    try{
      let videos=[],title="",total=0;
      for(let page=1;page<=5;page++){
        const d=await fetchJsonTimeout("https://"+host+"/api/v1/playlists/"+
          encodeURIComponent(listId)+(page>1?"?page="+page:""),25000);
        if(!d||!Array.isArray(d.videos))throw new Error("bad data");
        title=d.title||title;total=d.videoCount||total;
        const before=videos.length;
        d.videos.forEach(v=>{
          if(v&&v.videoId&&!videos.some(x=>x.videoId===v.videoId))
            videos.push({videoId:v.videoId,title:v.title||"Video"});
        });
        if(onProgress)onProgress(videos.length,total);
        if(videos.length>=MAX||videos.length===before)break;
        if(total&&videos.length>=total)break;
        if(d.videos.length<200)break;
      }
      if(videos.length)return{title,videos:videos.slice(0,MAX),total:total||videos.length,source:"poori playlist"};
    }catch(e){/* agla server try karo */}
  }
  // Fallback: YouTube RSS feed (CORS proxy ke through) — aakhri 15 video
  try{
    const feed="https://www.youtube.com/feeds/videos.xml?playlist_id="+encodeURIComponent(listId);
    const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),25000);
    const r=await fetch("https://api.allorigins.win/raw?url="+encodeURIComponent(feed),{signal:ctl.signal});
    clearTimeout(t);
    if(r.ok){
      const xml=await r.text();
      const titleM=xml.match(/<title>([^<]+)<\/title>/);
      const videos=[];
      const re=/<entry>[\s\S]*?<yt:videoId>([^<]+)<\/yt:videoId>[\s\S]*?<title>([^<]+)<\/title>/g;
      let m;
      while((m=re.exec(xml))){
        const title=m[2].replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">")
          .replace(/&quot;/g,'"').replace(/&#39;/g,"'");
        if(!videos.some(x=>x.videoId===m[1]))videos.push({videoId:m[1],title});
      }
      if(videos.length)return{title:titleM?titleM[1]:"Playlist",videos,total:videos.length,source:"aakhri 15 video (RSS)"};
    }
  }catch(e){}
  return null;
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
  ${!isEnrolled(c.id)&&l&&l.demo?`<div class="info-box" style="margin-top:0">🎬 Ye <b>Demo lesson</b> hai — poora course lene ke liye enroll karo. <button style="color:var(--mint2);font-weight:800" onclick="showScreen('detail')">Course dekho ›</button></div>`:""}
  ${player}
  <h1 class="title" style="font-size:18px">${esc(l?l.t:"")}</h1>
  <div class="meta">${esc(c.title)} • ${esc(c.src||"Taleem Classes")}</div>
  <div class="progress"><span style="width:${progressPct(c.id)}%"></span></div>
  <div class="meta">${progressPct(c.id)}% course pura • ${done.length}/${c.lessons.length} lesson ho gaye</div>
  ${l&&l.notes?`<div class="row-card mt"><b>📝 Notes</b><p class="meta mt" style="white-space:pre-line;font-size:14px;color:var(--ink)">${esc(l.notes)}</p></div>`:""}
  ${c.quiz&&c.quiz.length?`<button class="btn btn-ghost mt" onclick="startQuiz('${c.id}')">📝 Is Course ka Test Do</button>`:""}
  <div class="sec-head"><h3>📑 Saare Lessons</h3></div>
  ${c.lessons.map((x,i)=>{
    const open=isEnrolled(c.id)||x.demo;
    const head=(x.chapter&&x.chapter!==(c.lessons[i-1]||{}).chapter)?`<div class="chapter-head">📂 ${esc(x.chapter)}</div>`:"";
    return head+`<button class="lesson ${done.includes(i)?'done':''}" onclick="${open?`curLesson=${i};renderLearn()`:`toast('🔒 Pehle enroll karo, phir ye lesson khulega')`}">
    <span class="play">${done.includes(i)?"✓":(x.kind==="text"?"📄":"▶")}</span>
    <span><b>${esc(x.t)}</b><small>${i===curLesson?"Abhi chal raha hai":lessonKindLabel(x)}</small></span>
    ${x.demo&&!isEnrolled(c.id)?'<span class="demo-tag">🎬 DEMO</span>':open?"":'<span class="lock">🔒</span>'}</button>`;}).join("")}`;
  if(l&&(l.kind==="upload-video"||l.kind==="upload-pdf")&&!l.fileUrl)fillUpload(l);
  // Progress apne aap gina jata hai — lesson khulte hi pura mark ho jata hai,
  // alag se "Pura ho gaya" button dabane ki zaroorat nahi.
  autoMarkDone(c);
}
function autoMarkDone(c){
  if(!me||!me.mobile||!isEnrolled(c.id))return;
  const k=me.mobile+":"+c.id;
  DB.progress[k]=DB.progress[k]||[];
  if(DB.progress[k].includes(curLesson))return;
  DB.progress[k].push(curLesson);
  saveDB();pushProgress(me.mobile,c.id);
  if(progressPct(c.id)===100)setTimeout(()=>toast("🏆 Badhai ho! Poora course pura ho gaya!"),400);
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

// ---------- MOCK TEST (timer + palette + result) ----------
let mockState=null, mockTimer=null;
function stopMockTimer(){if(mockTimer){clearInterval(mockTimer);mockTimer=null;}}
function startMock(cid,idx){
  const c=courseById(cid),m=c&&c.lessons[idx];
  if(!m||!(m.questions||[]).length)return toast("Is mock test me abhi sawal nahi hai");
  if(!isEnrolled(cid)&&!m.demo)return toast("🔒 Pehle enroll karo, phir mock test khulega");
  ensureLogin(()=>{
    curCourse=c;
    mockState={cid,idx,i:0,answers:new Array(m.questions.length).fill(-1),
      marked:new Array(m.questions.length).fill(false),
      left:(m.timeMin||30)*60,submitted:false};
    showScreen("mock");
    renderMock();
    stopMockTimer();
    mockTimer=setInterval(()=>{
      if(!mockState||mockState.submitted)return stopMockTimer();
      mockState.left--;
      const t=$("#mockTimer");
      if(t){t.textContent="⏱️ "+fmtTime(mockState.left);t.classList.toggle("low",mockState.left<=60);}
      if(mockState.left<=0){toast("⏰ Samay khatm! Test submit ho gaya");submitMock(true);}
    },1000);
  });
}
function fmtTime(s){s=Math.max(0,s);return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0");}
function mockScoreCalc(questions,answers,negative){
  let correct=0,wrong=0,skipped=0;
  questions.forEach((q,i)=>{
    if(answers[i]===-1||answers[i]===undefined)skipped++;
    else if(answers[i]===q.answer)correct++;
    else wrong++;
  });
  const score=Math.round((correct-wrong*(negative||0))*100)/100;
  const attempted=correct+wrong;
  const accuracy=attempted?Math.round(correct/attempted*100):0;
  return{correct,wrong,skipped,score,accuracy,total:questions.length};
}
function renderMock(){
  const c=courseById(mockState.cid),m=c.lessons[mockState.idx],q=m.questions[mockState.i];
  const answered=mockState.answers.filter(a=>a!==-1).length;
  $("#screen-mock").innerHTML=`
  <div class="mock-top">
    <div><b style="font-size:15.5px">📝 ${esc(m.t)}</b>
    <div class="meta">Sawal ${mockState.i+1}/${m.questions.length} • Jawab diye: ${answered}${m.negative?` • Negative: -${m.negative}`:""}</div></div>
    <span class="timer ${mockState.left<=60?'low':''}" id="mockTimer">⏱️ ${fmtTime(mockState.left)}</span>
  </div>
  <div class="progress"><span style="width:${answered/m.questions.length*100}%"></span></div>
  <h1 class="title" style="font-size:19px">${esc(q.q)}</h1>
  ${q.options.map((o,i)=>`<button class="q-opt ${mockState.answers[mockState.i]===i?'sel':''}" onclick="mockPick(${i})">${"ABCD"[i]}. ${esc(o)}</button>`).join("")}
  <div class="flex">
    <button class="btn btn-ghost" onclick="mockNav(-1)" ${mockState.i===0?"disabled style='opacity:.45'":""}>‹ Pichla</button>
    <button class="btn ${mockState.marked[mockState.i]?'btn-primary':'btn-ghost'}" onclick="mockMark()">${mockState.marked[mockState.i]?"🔖 Mark Kiya":"🔖 Mark Karo"}</button>
    <button class="btn btn-ghost" onclick="mockNav(1)" ${mockState.i+1>=m.questions.length?"disabled style='opacity:.45'":""}>Agla ›</button>
  </div>
  <div class="sec-head"><h3>🗂️ Sawal Palette</h3></div>
  <div class="palette">${m.questions.map((_,i)=>`<button class="pal-btn ${mockState.marked[i]?'mark':mockState.answers[i]!==-1?'ans':''} ${i===mockState.i?'cur':''}" onclick="mockState.i=${i};renderMock()">${i+1}</button>`).join("")}</div>
  <div class="pal-legend">
    <span><i style="background:var(--mint)"></i>Jawab diya</span>
    <span><i style="background:#7c3aed"></i>Mark kiya</span>
    <span><i style="background:#fff;border:2px solid var(--line)"></i>Chhoda hua</span>
  </div>
  <button class="btn btn-primary mt" onclick="submitMock(false)">✅ Test Submit Karo</button>`;
}
function mockPick(i){mockState.answers[mockState.i]=i;renderMock();}
function mockMark(){mockState.marked[mockState.i]=!mockState.marked[mockState.i];renderMock();}
function mockNav(d){
  const m=courseById(mockState.cid).lessons[mockState.idx];
  mockState.i=Math.max(0,Math.min(m.questions.length-1,mockState.i+d));
  renderMock();
}
function submitMock(auto){
  if(!mockState||mockState.submitted)return;
  const c=courseById(mockState.cid),m=c.lessons[mockState.idx];
  const skipped=mockState.answers.filter(a=>a===-1).length;
  if(!auto&&skipped&&!confirm(`${skipped} sawal chhode hue hain. Phir bhi submit kar dein?`))return;
  mockState.submitted=true;stopMockTimer();
  const r=mockScoreCalc(m.questions,mockState.answers,m.negative||0);
  DB.quizAttempts.push({courseId:c.id,mobile:me.mobile,mock:mockState.idx,
    score:r.score,total:r.total,correct:r.correct,wrong:r.wrong,skipped:r.skipped,
    accuracy:r.accuracy,answers:[...mockState.answers],at:Date.now()});
  saveDB();pushProgress(me.mobile,c.id);
  const pct=r.total?Math.round(r.correct/r.total*100):0;
  $("#screen-mock").innerHTML=`
  <div class="empty" style="padding-bottom:6px"><span class="big">${pct>=70?"🏆":pct>=40?"👍":"💪"}</span>
    <b style="font-size:24px;color:var(--ink)">Score: ${r.score} / ${r.total}</b><br>
    ${pct>=70?"Bahut badhiya! Exam ke liye taiyaar ho.":pct>=40?"Achha hai — galtiyon ko neeche dekh kar sudharo.":"Koi baat nahi — explanation padho aur dobara try karo."}
  </div>
  <div class="result-grid">
    <div class="dstat"><b style="color:var(--mint2)">✅ ${r.correct}</b><span>Sahi</span></div>
    <div class="dstat"><b style="color:var(--red)">❌ ${r.wrong}</b><span>Galat</span></div>
    <div class="dstat"><b>⏭️ ${r.skipped}</b><span>Chhoda</span></div>
    <div class="dstat"><b>🎯 ${r.accuracy}%</b><span>Accuracy</span></div>
  </div>
  <div class="info-box">⭐ Is test se <b>${r.correct*10} points</b> mile. Leaderboard par tumhari rank: <b>#${myRank()||"-"}</b></div>
  <div class="sec-head"><h3>📖 Har Sawal ka Jawab</h3></div>
  ${m.questions.map((q,i)=>{
    const a=mockState.answers[i];
    return `<div class="row-card"><b>${i+1}. ${esc(q.q)}</b>
    <div class="meta mt">${a===-1?"⏭️ Tumne ye sawal chhod diya":a===q.answer?"✅ Tumhara jawab sahi tha":"❌ Tumhara jawab: <b>"+"ABCD"[a]+". "+esc(q.options[a])+"</b>"}
    <br>✔️ Sahi jawab: <b>${"ABCD"[q.answer]}. ${esc(q.options[q.answer])}</b>${q.exp?`<br>💡 ${esc(q.exp)}`:""}</div></div>`;
  }).join("")}
  <button class="btn btn-primary mt" onclick="curCourse=courseById('${c.id}');showScreen('detail',false)">Test Series par Wapas</button>
  <button class="btn btn-ghost mt" onclick="showScreen('leaderboard')">🏆 Leaderboard Dekho</button>`;
  $("#screens").scrollTop=0;
}

// ---------- DAILY PRACTICE ----------
let dailyState=null;
function renderDaily(){
  const key=dateKey(),qs=dailyQuestions(key);
  const done=me&&dailyAttempt(me.mobile,key);
  const streak=myStreak();
  if(!qs.length){
    // Aaj ke sawal na hon to sabse taaza purani date ke sawal practice ke liye
    const dates=Object.keys(DB.settings.daily||{}).filter(d=>dailyQuestions(d).length).sort().reverse();
    $("#screen-daily").innerHTML=`
    <div class="sec-head" style="margin-top:2px"><h3>🔥 Daily Practice</h3>
    ${streak?`<span class="pill wait">🔥 ${streak} din streak</span>`:""}</div>
    <div class="empty"><span class="big">📅</span><b style="color:var(--ink)">Aaj ke sawal abhi nahi aaye hain</b><br>
    ${dates.length?`Tab tak ${dates[0]} ke sawal practice kar lo — points milenge!`:"Admin Panel › Daily se roz ke sawal add karein."}</div>
    ${dates.length?`<button class="btn btn-primary" onclick="startDaily('${dates[0]}')">📝 ${dates[0]} ke Sawal Practice Karo</button>`:""}`;
    return;
  }
  if(done&&(!dailyState||dailyState.key!==key||dailyState.finished)){
    $("#screen-daily").innerHTML=`
    <div class="sec-head" style="margin-top:2px"><h3>🔥 Daily Practice</h3>
    ${streak?`<span class="pill wait">🔥 ${streak} din streak</span>`:""}</div>
    <div class="empty"><span class="big">✅</span><b style="font-size:21px;color:var(--ink)">Aaj ka practice ho gaya!</b><br>
    Score: <b>${done.score}/${done.total}</b> • ⭐ ${done.score*5} points mile<br>Kal naye sawal aayenge — streak banaye rakho!</div>
    <button class="btn btn-primary" onclick="startDaily('${key}',true)">🔁 Dobara Practice Karo</button>
    <button class="btn btn-ghost mt" onclick="showScreen('leaderboard')">🏆 Leaderboard Dekho</button>`;
    return;
  }
  if(!dailyState||dailyState.key!==key)dailyState={key,i:0,score:0,sel:-1,answered:false,finished:false};
  renderDailyQ();
}
function startDaily(key,again){
  ensureLogin(()=>{
    dailyState={key,i:0,score:0,sel:-1,answered:false,finished:false,again:!!again};
    showScreen("daily",false);renderDailyQ();
  });
}
function renderDailyQ(){
  const qs=dailyQuestions(dailyState.key),q=qs[dailyState.i];
  if(!q)return renderDaily();
  $("#screen-daily").innerHTML=`
  <div class="meta">🔥 Daily Practice (${dailyState.key}) — Sawal ${dailyState.i+1}/${qs.length} • Score: ${dailyState.score} • ⭐ har sahi par 5 points</div>
  <div class="progress"><span style="width:${dailyState.i/qs.length*100}%"></span></div>
  <h1 class="title" style="font-size:19px">${esc(q.q)}</h1>
  ${q.options.map((o,i)=>{
    let cls="q-opt";
    if(dailyState.answered&&i===q.answer)cls+=" right";
    else if(dailyState.answered&&i===dailyState.sel)cls+=" wrong";
    return `<button class="${cls}" onclick="dailyPick(${i})">${"ABCD"[i]}. ${esc(o)}</button>`;
  }).join("")}
  ${dailyState.answered?`<div class="info-box">${dailyState.sel===q.answer?"✅ <b>Sahi jawab! +5 points</b>":"❌ <b>Galat.</b> Sahi jawab: <b>"+"ABCD"[q.answer]+". "+esc(q.options[q.answer])+"</b>"}${q.exp?`<br>💡 ${esc(q.exp)}`:""}</div>
  <button class="btn btn-primary mt" onclick="dailyNext()">${dailyState.i+1<qs.length?"Agla Sawal ›":"Result Dekho 🏆"}</button>`:""}`;
}
function dailyPick(i){
  if(dailyState.answered)return;
  dailyState.sel=i;dailyState.answered=true;
  if(i===dailyQuestions(dailyState.key)[dailyState.i].answer)dailyState.score++;
  renderDailyQ();
}
function dailyNext(){
  const qs=dailyQuestions(dailyState.key);
  if(dailyState.i+1<qs.length){dailyState.i++;dailyState.sel=-1;dailyState.answered=false;renderDailyQ();return;}
  dailyState.finished=true;
  const cid="daily:"+dailyState.key;
  // Ek din ke points ek hi baar — dobara practice par purana result badal jata hai
  DB.quizAttempts=DB.quizAttempts.filter(a=>!(a.mobile===me.mobile&&a.courseId===cid));
  DB.quizAttempts.push({courseId:cid,mobile:me.mobile,score:dailyState.score,total:qs.length,at:Date.now()});
  saveDB();pushProgress(me.mobile,cid);
  const streak=myStreak();
  $("#screen-daily").innerHTML=`<div class="empty"><span class="big">${dailyState.score===qs.length?"🏆":"🔥"}</span>
    <b style="font-size:22px;color:var(--ink)">${dailyState.score}/${qs.length} sahi — ⭐ ${dailyState.score*5} points!</b><br>
    ${streak?`🔥 Tumhari streak: <b>${streak} din</b>. Kal bhi aana!`:"Roz practice karo, streak banao!"}
    <button class="btn btn-primary mt" onclick="showScreen('leaderboard')">🏆 Leaderboard Dekho</button>
    <button class="btn btn-ghost mt" onclick="showScreen('home')">Home par Jao</button></div>`;
}

// ---------- LEADERBOARD ----------
function renderLeaderboard(){
  const lb=leaderboardData();
  const top=lb.slice(0,3),rest=lb.slice(3);
  const medals=["🥇","🥈","🥉"],heights=[86,64,50],colors=["linear-gradient(180deg,#f5a623,#d98a06)","linear-gradient(180deg,#9aa7c7,#6b7494)","linear-gradient(180deg,#d08a4e,#a35f2a)"];
  const podOrder=top.length===3?[1,0,2]:top.map((_,i)=>i);
  $("#screen-leaderboard").innerHTML=`
  <div class="sec-head" style="margin-top:2px"><h3>🏆 Leaderboard</h3>
  ${me?`<span class="pill ok">Tumhari Rank #${myRank()||"-"} • ⭐ ${pointsOf(me.mobile)} pts</span>`:""}</div>
  <p class="meta" style="margin-bottom:14px">Mock test, course test aur daily practice ke points se rank banti hai. Zyada practice = upar rank!</p>
  ${lb.some(x=>x.points>0)?`
  <div class="podium">${podOrder.map(i=>{const x=top[i];if(!x)return"";return `
    <div class="pod ${i===0?'first':''}">
      <div class="pod-ava">${medals[i]}</div>
      <div class="pod-name">${esc(x.name)}</div>
      <div class="pod-pts">⭐ ${x.points} pts</div>
      <div class="pod-base" style="height:${heights[i]}px;background:${colors[i]}">${i+1}</div>
    </div>`;}).join("")}</div>
  ${rest.map((x,i)=>`<div class="lb-row ${me&&x.mobile===me.mobile?'me':''}">
    <span class="lb-rank">${i+4}</span>
    <span><b>${esc(x.name)}${me&&x.mobile===me.mobile?" (Tum)":""}</b><br><small class="meta">${x.tests} test diye</small></span>
    <span class="lb-pts">⭐ ${x.points} pts</span></div>`).join("")}`
  :`<div class="empty"><span class="big">🏆</span>Abhi kisi ke points nahi hain.<br>Daily Practice ya Mock Test dekar pehle number par aao!</div>`}`;
}

// ---------- MY COURSES / PROFILE / ANNOUNCE ----------
function renderMy(){
  if(!me){$("#screen-mycourses").innerHTML=`<div class="empty"><span class="big">🎒</span>Abhi koi course nahi liya hai.<br>
    <button class="btn btn-primary mt" onclick="showScreen('courses')">Courses Dekho</button></div>`;return;}
  const mine=DB.enrollments.filter(e=>e.mobile===me.mobile);
  const approved=mine.filter(e=>e.status==="approved").map(e=>courseById(e.courseId)).filter(Boolean);
  const cont=approved.filter(c=>!isTestSeries(c)&&c.lessons.length);
  const myTests=approved.filter(isTestSeries);
  const others=mine.filter(e=>e.status!=="approved");
  $("#screen-mycourses").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>🎒 Mere Courses</h3></div>`+
  (mine.length?`
  ${cont.length?`<div class="sec-head" style="margin-top:6px"><h3>▶️ Padhai Jaari Rakho</h3></div>${cont.map(c=>continueCard(c)).join("")}`:""}
  ${myTests.length?`<div class="sec-head"><h3>📝 Meri Test Series</h3></div>
    ${myTests.map(c=>{const done=c.lessons.filter((_,i)=>mockBest(c.id,i)).length;
      return `<button class="cont-card" onclick="openCourse('${c.id}')">
      <span class="cont-thumb" style="${thumbStyle(c)}">${c.thumb?"":(c.emoji||"📝")}</span>
      <span class="grow"><b>${esc(c.title)}</b>
      <span class="meta">${done}/${c.lessons.length} mock test diye</span>
      <span class="progress" style="display:block"><span style="width:${c.lessons.length?Math.round(done/c.lessons.length*100):0}%"></span></span></span>
      <span class="cont-play">📝</span></button>`;}).join("")}`:""}
  ${others.map(e=>{const c=courseById(e.courseId);if(!c)return"";
    return `<div class="row-card"><b>${c.emoji||"📚"} ${esc(c.title)}</b>
    <div class="meta">${esc(c.src||"")} • ${e.status==="pending"?'<span class="pill wait">Approval baki hai</span>':'<span class="pill no">Reject</span>'}</div></div>`;}).join("")}`
  :`<div class="empty"><span class="big">🎒</span>Abhi koi course nahi liya hai.<br><button class="btn btn-primary mt" onclick="showScreen('courses')">Courses Dekho</button></div>`);
}
function renderProfile(){
  const mine=me?DB.enrollments.filter(e=>e.mobile===me.mobile&&e.status==="approved").length:0;
  $("#screen-profile").innerHTML=`
  <div class="row-card" style="text-align:center;padding:24px">
    <div style="font-size:56px">${me?"🧑‍🎓":"👤"}</div>
    <b style="font-size:19px">${me?esc(me.name):"Guest Student"}</b>
    <div class="meta">${me?("📱 "+esc(me.mobile||"—")+(me.email?"<br>📧 "+esc(me.email):"")):"Login karke apne course yahan dekho"}</div>
    ${me?`<div class="detail-stats" style="margin-top:16px">
      <div class="dstat"><b>⭐ ${pointsOf(me.mobile)}</b><span>Points</span></div>
      <div class="dstat"><b>🏆 #${myRank()||"-"}</b><span>Rank</span></div>
      <div class="dstat"><b>🔥 ${myStreak()}</b><span>Din Streak</span></div>
      <div class="dstat"><b>🎒 ${mine}</b><span>Courses</span></div>
    </div>`:`<button class="btn btn-primary mt" onclick="showScreen('login')">🔐 Login / Naya Account</button>`}
  </div>
  <button class="menu-item" onclick="showScreen('mycourses')"><span class="mi">🎒</span>My Courses<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('tests')"><span class="mi">📝</span>Tests aur Daily Practice<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('leaderboard')"><span class="mi">🏆</span>Leaderboard<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('announce')"><span class="mi">📢</span>Announcements<span class="arr">›</span></button>
  ${DB.settings.support?`<button class="menu-item" onclick="location.href='https://wa.me/91${esc(DB.settings.support.replace(/\D/g,'').slice(-10))}'"><span class="mi">💬</span>Madad (WhatsApp)<span class="arr">›</span></button>`:""}
  <button class="menu-item" onclick="adminGate()"><span class="mi">👨‍💼</span>Admin Panel<span class="arr">🔒 ›</span></button>
  ${me?`<button class="menu-item" onclick="authLogout()"><span class="mi">🚪</span>Logout<span class="arr">›</span></button>`:""}
  <p class="meta" style="text-align:center;margin-top:18px">Taleem Classes v1.4</p>`;
}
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
let adminTab="dash", adminDailyDate=null;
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
    ${!DB.courses.some(c=>!isTestSeries(c))?`<div class="empty"><span class="big">📚</span>Abhi koi course nahi hai.<br>Upar wale button se apna pehla course add karo.</div>`:""}
    ${DB.courses.filter(c=>!isTestSeries(c)).map(c=>`<div class="row-card"><b>${c.emoji||"📚"} ${esc(c.title)}</b>
      <div class="meta">${esc(c.cat)} • ${c.free?"FREE":inr(finalPrice(c))} • ${c.lessons.length} lesson ${c.type==="info"?"• ℹ️ Jankari":""} • 👥 ${studentsCount(c)} students</div>
      <div class="flex mt"><button class="btn btn-ghost btn-sm" onclick="courseForm('${c.id}')">✏️ Edit</button>
      <button class="btn btn-ghost btn-sm" onclick="lessonForm('${c.id}')">➕ Lesson</button>
      <button class="btn btn-ghost btn-sm" onclick="lessonsManager('${c.id}')">📑 Lessons</button>
      <button class="btn btn-ghost btn-sm" onclick="quizForm('${c.id}')">📝 Quiz</button>
      <button class="btn btn-danger btn-sm" onclick="delCourse('${c.id}')">🗑️</button></div></div>`).join("")}`;
  else if(adminTab==="tests")body=`
    <button class="btn btn-mint mb" onclick="courseForm(null,'test')">➕ Nayi Test Series Banao</button>
    ${!DB.courses.some(isTestSeries)?`<div class="empty"><span class="big">📝</span>Abhi koi test series nahi hai.<br>Upar wale button se pehli test series banao, phir usme mock test jodo.</div>`:""}
    ${DB.courses.filter(isTestSeries).map(c=>`<div class="row-card"><b>${c.emoji||"📝"} ${esc(c.title)}</b>
      <div class="meta">${esc(c.cat)} • ${c.free?"FREE":inr(finalPrice(c))} • ${c.lessons.length} mock test • 👥 ${studentsCount(c)} students</div>
      <div class="flex mt"><button class="btn btn-ghost btn-sm" onclick="courseForm('${c.id}','test')">✏️ Edit</button>
      <button class="btn btn-ghost btn-sm" onclick="mockForm('${c.id}')">➕ Mock Test</button>
      <button class="btn btn-ghost btn-sm" onclick="mocksManager('${c.id}')">📑 Mocks</button>
      <button class="btn btn-danger btn-sm" onclick="delCourse('${c.id}')">🗑️</button></div></div>`).join("")}`;
  else if(adminTab==="daily"){
    const key=adminDailyDate||dateKey(),qs=dailyQuestions(key);
    const dates=Object.keys(DB.settings.daily||{}).filter(d=>dailyQuestions(d).length).sort().reverse();
    body=`
    <div class="info-box" style="margin-top:0">🔥 <b>Daily Practice</b> — roz ke sawal yahan dalo. Student jawab dega, turant sahi/galat dikhega aur points milenge.</div>
    <label>📅 Date Chuno</label>
    <input type="date" id="adDate" value="${key}" onchange="adminDailyDate=this.value;renderAdmin()">
    <div class="sec-head"><h3>${key} ke Sawal (${qs.length})</h3></div>
    ${qs.map((q,i)=>`<div class="mini-row"><span class="grow"><b>${i+1}. ${esc(q.q)}</b><small>Sahi: ${"ABCD"[q.answer]}. ${esc(q.options[q.answer])}</small></span>
      <button class="btn btn-danger btn-sm" onclick="delDailyQ('${key}',${i})">🗑️</button></div>`).join("")||'<p class="meta">Is date par abhi koi sawal nahi hai.</p>'}
    <button class="btn btn-mint mt" onclick="dailyQForm('${key}')">➕ Is Date par Sawal Jodo</button>
    ${dates.length?`<div class="sec-head"><h3>📅 Pichhli Dates</h3></div>
    ${dates.map(d=>`<button class="menu-item" onclick="adminDailyDate='${d}';renderAdmin()"><span class="mi">📅</span>${d} — ${dailyQuestions(d).length} sawal<span class="arr">›</span></button>`).join("")}`:""}`;
  }
  else if(adminTab==="payments")body=pending.length?pending.map(e=>{const c=courseById(e.courseId);return `
    <div class="row-card"><b>${esc(e.name)}</b> <span class="pill wait">Pending</span>
    <div class="meta">📱 ${esc(e.mobile)}<br>📚 ${esc(c?c.title:"")}<br>💰 ${inr(e.amount)} • UTR: <b>${esc(e.utr)}</b>${e.coupon?`<br>🎟️ Coupon: ${esc(e.coupon)}`:""}<br>${new Date(e.at).toLocaleString("hi-IN")}</div>
    <div class="flex mt"><button class="btn btn-mint btn-sm" onclick="decideEnroll('${e.id}',true)">✅ Approve</button>
    <button class="btn btn-danger btn-sm" onclick="decideEnroll('${e.id}',false)">❌ Reject</button></div></div>`;}).join("")
    :`<div class="empty"><span class="big">✅</span>Koi pending payment nahi hai.</div>`;
  else if(adminTab==="students"){
    const all=allStudents();
    body=`
    <div class="stat-grid">
      <div class="stat"><b>${all.length}</b><span>👥 Kul Students</span></div>
      <div class="stat mint"><b>${DB.enrollments.filter(e=>e.status==="approved").length}</b><span>🎒 Course Enrollments</span></div>
      <div class="stat mint"><b>${pending.length}</b><span>⏳ Pending Payment</span></div>
      <div class="stat"><b>${Object.keys(DB.settings.blockedStudents||{}).length}</b><span>🚫 Blocked</span></div>
    </div>
    <div class="searchbar" style="margin-top:14px"><input id="stuSearch" placeholder="🔍 Naam, mobile ya email se student dhundo" value="${esc(adminStudentQ)}"></div>
    <div class="tabs scroll" style="margin-top:12px">
      ${[["all","Sab"],["enrolled","🎒 Course Liye"],["pending","⏳ Pending Payment"],["blocked","🚫 Blocked"]].map(([k,l])=>
        `<button class="${adminStudentFilter===k?'on':''}" onclick="adminStudentFilter='${k}';renderAdmin()">${l}</button>`).join("")}
    </div>
    <div id="studentList"></div>`;
  }
  else if(adminTab==="more")body=`
    <button class="menu-item" onclick="bannersManager()"><span class="mi">🎨</span>Home Banners (${effectiveBanners().length}) — Customize Karo<span class="arr">›</span></button>
    <button class="menu-item" onclick="categoriesManager()"><span class="mi">🗂️</span>Categories Manage Karo<span class="arr">›</span></button>
    <button class="menu-item" onclick="couponForm()"><span class="mi">🎟️</span>Coupon Codes (${DB.coupons.length})<span class="arr">›</span></button>
    <button class="menu-item" onclick="announceForm()"><span class="mi">📢</span>Announcement Bhejo<span class="arr">›</span></button>
    <button class="menu-item" onclick="settingsForm()"><span class="mi">⚙️</span>Settings — UPI ID, Support, PIN<span class="arr">›</span></button>
    <button class="menu-item" onclick="adminUnlocked=false;toast('Admin panel band ho gaya 🔒');showScreen('profile')"><span class="mi">🔒</span>Admin Panel Band Karo<span class="arr">›</span></button>`;
  $("#screen-admin").innerHTML=`
  <div class="sec-head" style="margin-top:2px"><h3>👨‍💼 Admin Panel</h3><span class="pill ok">PIN se surakshit 🔒</span></div>
  <div class="tabs scroll">${[["dash","📊 Dash"],["courses","📚 Course"],["tests","📝 Tests"],["daily","🔥 Daily"],["payments","💳 Payment"+(pending.length?" ("+pending.length+")":"")],["students","👥 Students ("+allStudents().length+")"],["more","⚙️ Aur"]].map(([k,l])=>`<button class="${adminTab===k?'on':''}" onclick="adminTab='${k}';renderAdmin()">${l}</button>`).join("")}</div>
  ${body}`;
  if(adminTab==="students"){
    renderStudentList();
    const inp=$("#stuSearch");
    if(inp)inp.addEventListener("input",e=>{adminStudentQ=e.target.value;renderStudentList();});
  }
}
// ---------- STUDENTS MANAGEMENT (admin) ----------
let adminStudentQ="", adminStudentFilter="all", openStudentMobile=null;
function allStudents(){
  const map={};
  (DB.students||[]).forEach(s=>{if(s.mobile)map[s.mobile]={name:s.name||"Student",mobile:s.mobile,email:"",joined:s.joined||0};});
  Object.entries(DB.settings.studentAccounts||{}).forEach(([mobile,acc])=>{
    if(!map[mobile])map[mobile]={name:(acc&&acc.name)||"Student",mobile,email:"",joined:0};
    if(acc&&acc.email)map[mobile].email=acc.email;
    if(acc&&acc.name&&map[mobile].name==="Student")map[mobile].name=acc.name;
  });
  (DB.enrollments||[]).forEach(e=>{
    if(!e.mobile)return;
    if(!map[e.mobile])map[e.mobile]={name:e.name||"Student",mobile:e.mobile,email:"",joined:e.at||0};
  });
  return Object.values(map).sort((a,b)=>(b.joined||0)-(a.joined||0));
}
function studentEnrollments(mobile){
  return DB.enrollments.filter(e=>e.mobile===mobile&&e.status!=="removed")
    .sort((a,b)=>(b.at||0)-(a.at||0));
}
function filteredStudents(){
  const q=adminStudentQ.trim().toLowerCase();
  return allStudents().filter(s=>{
    const en=studentEnrollments(s.mobile);
    if(adminStudentFilter==="enrolled"&&!en.some(e=>e.status==="approved"))return false;
    if(adminStudentFilter==="pending"&&!en.some(e=>e.status==="pending"))return false;
    if(adminStudentFilter==="blocked"&&!isBlocked(s.mobile))return false;
    if(q&&!(s.name+" "+s.mobile+" "+(s.email||"")).toLowerCase().includes(q))return false;
    return true;
  });
}
function renderStudentList(){
  const box=$("#studentList");if(!box)return;
  const list=filteredStudents();
  if(!allStudents().length){
    box.innerHTML=`<div class="empty"><span class="big">👥</span><b style="color:var(--ink)">Abhi koi student nahi hai</b><br>Student app me account banayega to yahan apne aap dikhega.</div>`;
    return;
  }
  box.innerHTML=(list.length?list.map(s=>{
    const en=studentEnrollments(s.mobile);
    const approved=en.filter(e=>e.status==="approved").length;
    const pend=en.filter(e=>e.status==="pending").length;
    const paid=en.filter(e=>e.status==="approved").reduce((a,e)=>a+(e.amount||0),0);
    return `<button class="stu-row" onclick="studentDetail('${s.mobile}')">
      <span class="stu-ava">${esc((s.name||"S").trim().charAt(0).toUpperCase())}</span>
      <span class="grow"><b>${esc(s.name)}${isBlocked(s.mobile)?' <span class="pill no">🚫 Blocked</span>':""}${pend?` <span class="pill wait">⏳ ${pend} pending</span>`:""}</b>
      <small>📱 ${esc(s.mobile)}${s.email?" • 📧 "+esc(s.email):""}</small>
      <small>🎒 ${approved} course • ⭐ ${pointsOf(s.mobile)} pts${paid?" • 💰 "+inr(paid):""}${s.joined?" • Juda: "+new Date(s.joined).toLocaleDateString("hi-IN"):""}</small></span>
      <span class="arr">›</span></button>`;
  }).join("")
  :`<div class="empty"><span class="big">🔍</span>Is naam/number ka koi student nahi mila.</div>`);
}
function statusPill(st){
  return st==="approved"?'<span class="pill ok">✅ Approved</span>'
    :st==="pending"?'<span class="pill wait">⏳ Pending</span>'
    :'<span class="pill no">❌ Reject</span>';
}
function studentDetail(mobile){
  const s=allStudents().find(x=>x.mobile===mobile);
  if(!s)return toast("Student nahi mila");
  openStudentMobile=mobile;
  const en=studentEnrollments(mobile);
  const approved=en.filter(e=>e.status==="approved");
  const attempts=DB.quizAttempts.filter(a=>a.mobile===mobile);
  const mockAtt=attempts.filter(a=>a.mock!==undefined&&a.mock!==null);
  const dailyAtt=attempts.filter(a=>String(a.courseId).startsWith("daily:"));
  const quizAtt=attempts.filter(a=>a.mock===undefined||a.mock===null).filter(a=>!String(a.courseId).startsWith("daily:"));
  const blocked=isBlocked(mobile);
  openModal(`<h3>👤 ${esc(s.name)}${blocked?' <span class="pill no">🚫 Blocked</span>':""}</h3>
  <div class="meta" style="font-size:14px">
    📱 Mobile: <b>${esc(s.mobile)}</b><br>
    ${s.email?`📧 Email: <b>${esc(s.email)}</b><br>`:""}
    ${s.joined?`📅 App se juda: <b>${new Date(s.joined).toLocaleDateString("hi-IN",{day:"numeric",month:"long",year:"numeric"})}</b><br>`:""}
    🎒 Course liye: <b>${approved.length}</b> • 💰 Kul diya: <b>${inr(approved.reduce((a,e)=>a+(e.amount||0),0))}</b>
  </div>
  <div class="detail-stats" style="margin-top:14px">
    <div class="dstat"><b>⭐ ${pointsOf(mobile)}</b><span>Points</span></div>
    <div class="dstat"><b>🏆 #${(leaderboardData().findIndex(x=>x.mobile===mobile)+1)||"-"}</b><span>Rank</span></div>
    <div class="dstat"><b>🔥 ${streakOf(mobile)}</b><span>Din Streak</span></div>
    <div class="dstat"><b>📝 ${attempts.length}</b><span>Test Diye</span></div>
  </div>
  <div class="flex mt">
    <button class="btn btn-mint btn-sm" onclick="location.href='https://wa.me/91${esc(s.mobile)}'">💬 WhatsApp</button>
    <button class="btn btn-ghost btn-sm" onclick="location.href='tel:+91${esc(s.mobile)}'">📞 Call Karo</button>
    <button class="btn ${blocked?"btn-mint":"btn-danger"} btn-sm" onclick="toggleBlockStudent('${mobile}')">${blocked?"✅ Unblock Karo":"🚫 Block Karo"}</button>
  </div>
  <div class="sec-head"><h3>🎒 Enrolled Courses (${en.length})</h3></div>
  ${en.length?en.map(e=>{
    const c=courseById(e.courseId);
    return `<div class="row-card"><b>${c?esc(c.emoji||"📚")+" "+esc(c.title):"Course (hat gaya)"}</b> ${statusPill(e.status)}
    <div class="meta">💰 ${inr(e.amount)}${e.utr?" • UTR: <b>"+esc(e.utr)+"</b>":""}${e.coupon?" • 🎟️ "+esc(e.coupon):""}<br>
    📅 ${e.at?new Date(e.at).toLocaleString("hi-IN"):""}${e.status==="approved"&&c&&!isTestSeries(c)?`<br>📈 Progress: <b>${progressPctFor(mobile,c.id)}%</b> (${(DB.progress[mobile+":"+c.id]||[]).length}/${c.lessons.length} lesson)`:""}</div>
    <div class="flex mt">
      ${e.status==="pending"?`<button class="btn btn-mint btn-sm" onclick="decideEnroll('${e.id}',true)">✅ Approve</button>
      <button class="btn btn-danger btn-sm" onclick="decideEnroll('${e.id}',false)">❌ Reject</button>`:""}
      ${e.status==="rejected"?`<button class="btn btn-mint btn-sm" onclick="decideEnroll('${e.id}',true)">✅ Approve Kar Do</button>`:""}
      <button class="btn btn-danger btn-sm" onclick="removeEnrollment('${e.id}','${mobile}')">🗑️ Enrollment Hatao</button>
    </div></div>`;
  }).join(""):'<p class="meta">Abhi koi course nahi liya hai.</p>'}
  <button class="btn btn-primary mt" onclick="manualEnrollForm('${mobile}')">➕ Haath se Course me Enroll Karo</button>
  <div class="sec-head"><h3>📝 Test aur Practice</h3></div>
  <div class="row-card"><div class="meta" style="font-size:14px">
    📝 Mock test diye: <b>${mockAtt.length}</b>${mockAtt.length?" • Best score: <b>"+Math.max(...mockAtt.map(a=>a.score))+"</b>":""}<br>
    📚 Course quiz diye: <b>${quizAtt.length}</b><br>
    🔥 Daily practice: <b>${dailyAtt.length} din</b> • Streak: <b>${streakOf(mobile)} din</b>
  </div></div>
  <div class="sec-head"><h3>💳 Payment History</h3></div>
  ${en.length?en.map(e=>{
    const c=courseById(e.courseId);
    return `<div class="mini-row"><span class="grow"><b>${inr(e.amount)}</b> — ${c?esc(c.title):"Course"}
    <small>${e.at?new Date(e.at).toLocaleString("hi-IN"):""}${e.utr?" • UTR: "+esc(e.utr):" • Bina payment (manual/muft)"}</small></span>
    ${statusPill(e.status)}</div>`;
  }).join(""):'<p class="meta">Koi payment nahi hai.</p>'}
  <button class="btn btn-ghost mt" onclick="closeModal();renderAdmin()">↩️ Students List par Wapas</button>`);
}
function manualEnrollForm(mobile){
  const s=allStudents().find(x=>x.mobile===mobile);
  const approvedIds=new Set(studentEnrollments(mobile).filter(e=>e.status==="approved").map(e=>e.courseId));
  const options=DB.courses.filter(c=>!approvedIds.has(c.id));
  if(!options.length)return toast("Saare course pehle se diye hue hain is student ko");
  openModal(`<h3>➕ Haath se Enroll Karo</h3>
  <p class="meta"><b>${esc(s?s.name:"")}</b> (📱 ${esc(mobile)}) ko bina online payment ke course de do — jaise cash liya ho ya muft dena ho. Course turant khul jayega.</p>
  <label>Course Chuno</label>
  <select id="meCourse">${options.map(c=>`<option value="${c.id}">${esc(c.emoji||"📚")} ${esc(c.title)} — ${c.free?"Muft":inr(finalPrice(c))}</option>`).join("")}</select>
  <label>Rakam Jo Li Hai (₹) — cash liya ho to likho, muft diya ho to 0</label>
  <input id="meAmount" type="number" min="0" value="0">
  <button class="btn btn-primary mt" onclick="manualEnroll('${mobile}')">✅ Enroll Kar Do</button>
  <button class="btn btn-ghost mt" onclick="studentDetail('${mobile}')">↩️ Wapas</button>`);
}
function manualEnroll(mobile){
  const cid=$("#meCourse").value, amount=Math.max(0,+$("#meAmount").value||0);
  const c=courseById(cid);if(!c)return toast("Course chuno");
  const s=allStudents().find(x=>x.mobile===mobile);
  let en=DB.enrollments.find(e=>e.courseId===cid&&e.mobile===mobile&&e.status!=="removed");
  if(en){en.status="approved";en.amount=amount;en.utr=amount?"Cash (Admin)":"Manual (Admin)";en.at=Date.now();}
  else{
    en={id:uid(),courseId:cid,name:s?s.name:"Student",mobile,amount,
      utr:amount?"Cash (Admin)":"Manual (Admin)",coupon:"",status:"approved",at:Date.now()};
    DB.enrollments.push(en);
  }
  if(!DB.students.find(x=>x.mobile===mobile)){
    const st={name:s?s.name:"Student",mobile,joined:Date.now()};
    DB.students.push(st);pushStudent(st);
  }
  saveDB();pushEnrollment(en);
  toast("🎉 Enroll ho gaya — student ka course khul gaya");
  studentDetail(mobile);
}
function removeEnrollment(id,mobile){
  const e=DB.enrollments.find(x=>x.id===id);if(!e)return;
  const c=courseById(e.courseId);
  if(!confirm(`"${c?c.title:"Course"}" ka enrollment hata dein? Student ka ye course band ho jayega.`))return;
  e.status="removed";saveDB();pushEnrollment(e);
  toast("🗑️ Enrollment hat gaya — course band ho gaya");
  studentDetail(mobile);
}
function toggleBlockStudent(mobile){
  const s=allStudents().find(x=>x.mobile===mobile);
  DB.settings.blockedStudents=DB.settings.blockedStudents||{};
  if(DB.settings.blockedStudents[mobile]){
    delete DB.settings.blockedStudents[mobile];
    toast("✅ "+(s?s.name:"Student")+" unblock ho gaya — ab login kar sakega");
  }else{
    if(!confirm((s?s.name:"Student")+" ko block kar dein? Wo login, enroll aur test nahi kar payega."))return;
    DB.settings.blockedStudents[mobile]=true;
    toast("🚫 "+(s?s.name:"Student")+" block ho gaya");
  }
  saveDB();
  pushSettingKey("blockedStudents",JSON.stringify(DB.settings.blockedStudents));
  studentDetail(mobile);
}
function decideEnroll(id,ok){
  const e=DB.enrollments.find(x=>x.id===id);if(!e)return;
  e.status=ok?"approved":"rejected";saveDB();pushEnrollment(e);
  toast(ok?"✅ Approve ho gaya — student ka course khul gaya":"❌ Reject kar diya");
  if(openStudentMobile)studentDetail(openStudentMobile);
  else renderAdmin();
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
const FEATURE_PRESETS=["🎥 Recorded Video Classes","🔴 Live Classes","📄 PDF Notes","📝 Mock Tests",
  "🎬 Demo Class","❓ Doubt Session","📱 Mobile par kabhi bhi dekho","🏆 Certificate"];
function courseForm(id,forceType){
  const existing=id?courseById(id):null;
  const type=existing?existing.type:(forceType||"video");
  const isTest=type==="test";
  const c=existing||{title:"",cat:categoryNames()[1]||"Competitive",src:"Taleem Classes",
    emoji:isTest?"📝":"📚",color:COURSE_THEMES.indigo,thumb:"",price:499,discount:0,free:false,
    desc:"",lessons:[],quiz:[],meta:{}};
  const meta=c.meta||{};
  courseDraft={color:c.color||COURSE_THEMES.indigo,thumb:c.thumb||"",type};
  const customFeatures=(meta.features||[]).filter(f=>!FEATURE_PRESETS.includes(f));
  openModal(`<h3>${id?"✏️ Edit":isTest?"➕ Nayi Test Series":"➕ Naya Course"}</h3>
  <label>${isTest?"Test Series":"Course"} ka Naam</label><input id="cfTitle" value="${esc(c.title)}" placeholder="${isTest?"Jaise: BPSC TRE Mock Test Series":"Jaise: Class 10 Maths Complete"}">
  <label>Category</label><select id="cfCat">${categoryNames().slice(1).map(x=>`<option ${c.cat===x?"selected":""}>${esc(x)}</option>`).join("")}</select>
  <div class="flex"><div><label>Emoji</label><input id="cfEmoji" value="${esc(c.emoji||"📚")}" maxlength="4"></div>
  <div><label>Keemat / MRP (₹)</label><input id="cfPrice" type="number" value="${c.price||0}"></div>
  <div><label>Discount %</label><input id="cfDisc" type="number" value="${c.discount||0}" min="0" max="100"></div></div>
  <label><input type="checkbox" id="cfFree" ${c.free?"checked":""} style="width:auto"> Ye ${isTest?"test series":"course"} FREE hai</label>
  <div class="flex"><div><label>⏳ Validity (card par dikhegi)</label>
  <input id="cfValidity" value="${esc(meta.validity||"")}" placeholder="Jaise: Exam tak valid"></div>
  <div><label>👥 Students Count (shuruaati)</label>
  <input id="cfStudents" type="number" min="0" value="${meta.studentsBase||0}"></div></div>
  <label>✨ Is ${isTest?"test series":"course"} me kya milega (tick karo)</label>
  ${FEATURE_PRESETS.map((f,i)=>`<label class="check-row" style="margin:0 0 8px"><input type="checkbox" class="cfFeat" value="${esc(f)}" ${(meta.features||[]).includes(f)?"checked":""}> ${esc(f)}</label>`).join("")}
  <label>Apni khaas baatein (har line me ek)</label>
  <textarea id="cfFeatCustom" rows="2" placeholder="Jaise: Roz live doubt class">${esc(customFeatures.join("\n"))}</textarea>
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
  const features=[...$$(".cfFeat")].filter(x=>x.checked).map(x=>x.value)
    .concat($("#cfFeatCustom").value.split("\n").map(x=>x.trim()).filter(Boolean));
  const data={title,cat:$("#cfCat").value,emoji:$("#cfEmoji").value||"📚",
    color:courseDraft.color,thumb:courseDraft.thumb||"",
    price:+$("#cfPrice").value||0,discount:Math.min(100,+$("#cfDisc").value||0),
    free:$("#cfFree").checked,desc:$("#cfDesc").value.trim(),src:"Taleem Classes",
    type:courseDraft.type||"video",rating:(id&&courseById(id).rating)||4.8,
    meta:{validity:$("#cfValidity").value.trim(),features,
      studentsBase:Math.max(0,+$("#cfStudents").value||0)}};
  let saved;
  if(id){Object.assign(courseById(id),data);saved=courseById(id);}
  else{saved={id:uid(),lessons:[],quiz:[],...data};DB.courses.unshift(saved);}
  saveDB();pushCourse(saved);closeModal();
  toast(saved.type==="test"?"💾 Test series save ho gayi — ab mock test jodo":"💾 Course save ho gaya — sab students ko dikhega");
  renderAdmin();
}
let lessonDraft=null;
function lessonForm(cid){
  const c=courseById(cid);
  const chapters=[...new Set((c.lessons||[]).map(l=>(l.chapter||"").trim()).filter(Boolean))];
  lessonDraft={playlistVideos:null,playlistTitle:"",singleVideoId:""};
  openModal(`<h3>➕ Lesson Add Karo</h3>
  <label>Lesson ka Type Chuno</label>
  <select id="lfType">
    <option value="yt-single">▶️ YouTube Single Video Link</option>
    <option value="yt-playlist">📃 YouTube Playlist — Saare Video Ek Saath</option>
    <option value="upload-video">🎬 Phone se Video Upload Karo</option>
    <option value="upload-pdf">📄 Phone se PDF Upload Karo</option>
    <option value="pdf-url">🔗 PDF ka Link (URL) Dalo</option>
    <option value="text">📝 Sirf Notes (likha hua)</option>
  </select>

  <div id="lfYtSingle">
    <label>▶️ Single YouTube Video ka Link</label>
    <input id="lfSingleUrl" placeholder="https://youtube.com/watch?v=... ya https://youtu.be/...">
    <p class="meta">ℹ️ Link dalte hi video ka naam apne aap aa jayega. Video app ke andar chalega.</p>
    <div id="lfSinglePreview"></div>
  </div>

  <div id="lfYtPlaylist" class="hidden">
    <label>📃 YouTube Playlist ka Link</label>
    <input id="lfPlaylistUrl" placeholder="https://youtube.com/playlist?list=PL...">
    <p class="meta">ℹ️ Playlist ke <b>saare video</b> ek-ek karke lesson ki list ban jayenge — har video ka apna naam ke saath.</p>
    <button type="button" class="btn btn-mint mt" id="lfFetchPlaylist">🔍 Playlist ke Video Lao</button>
    <div id="lfPlaylistPreview"></div>
  </div>

  <div id="lfVideoFile" class="hidden"><label>🎬 Video File Chuno (phone se)</label>
  <input type="file" id="lfVFile" accept="video/*">
  <p class="meta">ℹ️ Video server par upload hogi aur SAB students ke phone par app ke andar chalegi. Ek file zyada se zyada 50 MB.</p></div>
  <div id="lfPdfFile" class="hidden"><label>📄 PDF File Chuno (phone se)</label>
  <input type="file" id="lfPFile" accept="application/pdf,.pdf">
  <p class="meta">ℹ️ PDF server par upload hogi — sab students app ke andar padh aur download kar sakenge. Ek file zyada se zyada 50 MB.</p></div>
  <div id="lfPdfUrl" class="hidden"><label>🔗 PDF ka Link (URL)</label>
  <input id="lfPUrl" placeholder="https://.../notes.pdf"></div>

  <label>Lesson ka Naam</label><input id="lfTitle" placeholder="Jaise: Parichay — Pehla Lesson">
  <label>📂 Chapter ka Naam (syllabus me group hoga)</label>
  <input id="lfChapter" list="lfChapters" placeholder="Jaise: Chapter 1 — Buniyadi Baatein">
  <datalist id="lfChapters">${chapters.map(ch=>`<option value="${esc(ch)}">`).join("")}</datalist>
  <label class="check-row" style="margin-top:12px"><input type="checkbox" id="lfDemo"> 🎬 Ye DEMO lesson hai (bina enroll kiye chalega)</label>
  <label>Notes (chaaho to)</label><textarea id="lfNotes" rows="3" placeholder="Is lesson ke main points..."></textarea>
  <button class="btn btn-primary mt" id="lfSave">💾 Lesson Save Karo</button>`);

  const show=()=>{
    const t=$("#lfType").value;
    $("#lfYtSingle").classList.toggle("hidden",t!=="yt-single");
    $("#lfYtPlaylist").classList.toggle("hidden",t!=="yt-playlist");
    $("#lfVideoFile").classList.toggle("hidden",t!=="upload-video");
    $("#lfPdfFile").classList.toggle("hidden",t!=="upload-pdf");
    $("#lfPdfUrl").classList.toggle("hidden",t!=="pdf-url");
    $("#lfSave").textContent=t==="yt-playlist"?"💾 Saare Video Lesson Bana Kar Save Karo":"💾 Lesson Save Karo";
  };
  $("#lfType").addEventListener("change",show);show();

  // Single video: link dalte hi title + thumbnail preview
  let singleTimer=null;
  $("#lfSingleUrl").addEventListener("input",e=>{
    clearTimeout(singleTimer);
    const yt=parseYt(e.target.value);
    lessonDraft.singleVideoId=yt.video||"";
    const box=$("#lfSinglePreview");
    if(!yt.video){
      box.innerHTML=e.target.value.trim()&&yt.playlist
        ?`<p class="meta" style="color:var(--red)">⚠️ Ye playlist ka link hai — upar type me "📃 YouTube Playlist" chuno, ya single video ka link dalo.</p>`:"";
      return;
    }
    box.innerHTML=`<div class="yt-preview"><img src="https://i.ytimg.com/vi/${yt.video}/hqdefault.jpg" alt="">
      <span>⏳ Video ka naam la raha hai...</span></div>`;
    singleTimer=setTimeout(async()=>{
      const title=await fetchYtTitle(yt.video);
      if(lessonDraft.singleVideoId!==yt.video)return;
      if(title&&!$("#lfTitle").value.trim())$("#lfTitle").value=title;
      box.innerHTML=`<div class="yt-preview"><img src="https://i.ytimg.com/vi/${yt.video}/hqdefault.jpg" alt="">
        <span>✅ <b>${esc(title||"Video mil gaya")}</b><br><small class="meta">Naam upar bhar diya hai — chaaho to badal sakte ho.</small></span></div>`;
    },500);
  });

  // Playlist: saare video lao aur list dikhao
  $("#lfFetchPlaylist").onclick=async()=>{
    const yt=parseYt($("#lfPlaylistUrl").value);
    if(!yt.playlist)return toast("Sahi playlist link dalo (link me list= hona chahiye)");
    const btn=$("#lfFetchPlaylist"),box=$("#lfPlaylistPreview");
    btn.disabled=true;btn.textContent="⏳ Playlist ke video la raha hai...";
    box.innerHTML=`<p class="meta">⏳ YouTube se video ki list aa rahi hai, thoda intezaar karo...</p>`;
    const res=await fetchPlaylistVideos(yt.playlist,(got,total)=>{
      btn.textContent=`⏳ ${got}${total?"/"+total:""} video mil gaye...`;
    });
    btn.disabled=false;btn.textContent="🔍 Playlist ke Video Lao";
    if(!res||!res.videos.length){
      lessonDraft.playlistVideos=null;
      box.innerHTML=`<div class="info-box">⚠️ Playlist ke video nahi mil paye. Check karo: playlist <b>Public</b> hai ya nahi, link sahi hai ya nahi, aur internet chal raha hai. Phir dobara try karo.</div>`;
      return;
    }
    lessonDraft.playlistVideos=res.videos;
    lessonDraft.playlistTitle=res.title||"";
    lessonDraft.playlistId=yt.playlist;
    if(res.title&&!$("#lfChapter").value.trim())$("#lfChapter").value=res.title;
    const existing=new Set((c.lessons||[]).map(l=>l.video).filter(Boolean));
    const naye=res.videos.filter(v=>!existing.has(v.videoId)).length;
    box.innerHTML=`<div class="info-box">✅ <b>${esc(res.title||"Playlist")}</b><br>
      Kul <b>${res.videos.length} video</b> mile (${esc(res.source)})${naye<res.videos.length?` — inme se <b>${naye} naye</b> hain, ${res.videos.length-naye} pehle se course me hain (wo dobara nahi judenge)`:""}.
      <br>Neeche "Save" dabate hi saare video lesson ban jayenge.</div>
      <div class="pl-list">${res.videos.slice(0,50).map((v,i)=>
        `<div class="pl-row"><span class="pl-num">${i+1}</span><img src="https://i.ytimg.com/vi/${v.videoId}/default.jpg" alt=""><span>${esc(v.title)}${existing.has(v.videoId)?' <small class="meta">(pehle se hai)</small>':""}</span></div>`).join("")}
      ${res.videos.length>50?`<p class="meta" style="padding:8px">... aur ${res.videos.length-50} video aur hain — sab judenge.</p>`:""}</div>`;
  };
  $("#lfSave").onclick=()=>saveLesson(cid);
}
async function saveLesson(cid){
  const type=$("#lfType").value, notes=$("#lfNotes").value.trim();
  const chapter=$("#lfChapter").value.trim(), demo=$("#lfDemo").checked;
  const c=courseById(cid);
  try{
    if(type==="yt-playlist"){
      if(!lessonDraft||!lessonDraft.playlistVideos||!lessonDraft.playlistVideos.length)
        return toast("Pehle \"🔍 Playlist ke Video Lao\" dabao");
      const existing=new Set((c.lessons||[]).map(l=>l.video).filter(Boolean));
      let added=0;
      lessonDraft.playlistVideos.forEach(v=>{
        if(existing.has(v.videoId))return;
        c.lessons.push({t:v.title,notes:"",chapter:chapter||lessonDraft.playlistTitle||"",
          demo,kind:"video",video:v.videoId});
        added++;
      });
      if(!added)return toast("Saare video pehle se course me hain — kuch naya nahi juda");
      if(c.type==="info")c.type="video";
      saveDB();pushCourse(c);closeModal();
      toast(`🎉 ${added} video lesson ban gaye — sab students ko dikhenge!`);
      renderAdmin();return;
    }
    const t=$("#lfTitle").value.trim();
    if(type==="yt-single"){
      const yt=parseYt($("#lfSingleUrl").value);
      if(!yt.video)return toast(yt.playlist
        ?"Ye playlist ka link hai — type me \"📃 YouTube Playlist\" chuno"
        :"Sahi single video link dalo");
      let title=t;
      if(!title){title=await fetchYtTitle(yt.video)||"YouTube Video";}
      c.lessons.push({t:title,notes,chapter,demo,kind:"video",video:yt.video});
    }else if(type==="upload-video"||type==="upload-pdf"){
      if(t.length<2)return toast("Lesson ka naam likho");
      const f=(type==="upload-video"?$("#lfVFile"):$("#lfPFile")).files[0];
      if(!f)return toast("Pehle file chuno");
      if(f.size>SB_MAX_FILE)return toast("⚠️ File 50 MB se badi hai ("+Math.round(f.size/1048576)+" MB) — free server par ek file zyada se zyada 50 MB ja sakti hai. Video ko chhota/compress karke upload karo, ya YouTube link use karo");
      const btn=$("#lfSave");btn.disabled=true;btn.textContent="⏳ Server par upload ho raha hai... 0%";
      try{
        const fileUrl=await uploadToStorage(f,type==="upload-video"?"videos":"pdfs",
          pct=>{btn.textContent="⏳ Server par upload ho raha hai... "+pct+"%";});
        c.lessons.push({t,notes,chapter,demo,kind:type,fileUrl,fileName:f.name,fileSize:f.size});
      }catch(err){
        btn.disabled=false;btn.textContent="💾 Lesson Save Karo";
        return toast("⚠️ "+err.message);
      }
    }else if(type==="pdf-url"){
      if(t.length<2)return toast("Lesson ka naam likho");
      const u=$("#lfPUrl").value.trim();
      if(!/^https?:\/\//.test(u))return toast("Sahi PDF link dalo (https:// se shuru ho)");
      c.lessons.push({t,notes,chapter,demo,kind:"pdf-url",pdfUrl:u});
    }else{
      if(t.length<2)return toast("Lesson ka naam likho");
      c.lessons.push({t,notes,chapter,demo,kind:"text"});
    }
  }catch(e){return toast("⚠️ Lesson save nahi ho paya — dobara try karo");}
  if(c.type==="info")c.type="video";
  saveDB();pushCourse(c);closeModal();toast("💾 Lesson add ho gaya — sab students ko dikhega");renderAdmin();
}
// ---------- Lessons / Mocks manager (admin) ----------
function lessonsManager(cid){
  const c=courseById(cid);
  openModal(`<h3>📑 Lessons — ${esc(c.title)}</h3>
  <p class="meta">Demo lesson bina enroll kiye chalta hai — student ko course ka swad milta hai.</p>
  ${c.lessons.length?c.lessons.map((l,i)=>`<div class="mini-row">
    <span class="grow"><b>${i+1}. ${esc(l.t)}</b><small>${l.chapter?"📂 "+esc(l.chapter)+" • ":""}${lessonKindLabel(l)}${l.demo?" • 🎬 DEMO":""}</small></span>
    ${i>0?`<button class="btn btn-ghost btn-sm" onclick="moveLesson('${cid}',${i},-1)" title="Upar karo">⬆️</button>`:""}
    ${i<c.lessons.length-1?`<button class="btn btn-ghost btn-sm" onclick="moveLesson('${cid}',${i},1)" title="Neeche karo">⬇️</button>`:""}
    <button class="btn btn-ghost btn-sm" onclick="toggleLessonDemo('${cid}',${i})">${l.demo?"Demo Hatao":"🎬 Demo"}</button>
    <button class="btn btn-danger btn-sm" onclick="delLesson('${cid}',${i})">🗑️</button></div>`).join("")
  :'<p class="meta">Abhi koi lesson nahi hai.</p>'}
  <button class="btn btn-mint mt" onclick="lessonForm('${cid}')">➕ Naya Lesson</button>`);
}
function moveLesson(cid,i,dir){
  const c=courseById(cid),j=i+dir;
  if(j<0||j>=c.lessons.length)return;
  [c.lessons[i],c.lessons[j]]=[c.lessons[j],c.lessons[i]];
  saveDB();pushCourse(c);lessonsManager(cid);
}
function toggleLessonDemo(cid,i){
  const c=courseById(cid);c.lessons[i].demo=!c.lessons[i].demo;
  saveDB();pushCourse(c);lessonsManager(cid);
}
function delLesson(cid,i){
  const c=courseById(cid);
  if(!confirm(`"${c.lessons[i].t}" lesson delete kar dein?`))return;
  const l=c.lessons[i];
  if(l.fileId)idbDel(l.fileId);
  deleteFromStorage([l.fileUrl]);
  c.lessons.splice(i,1);saveDB();pushCourse(c);
  toast("🗑️ Lesson delete ho gaya");lessonsManager(cid);
}
function mockForm(cid){
  openModal(`<h3>➕ Mock Test Banao</h3>
  <label>Mock Test ka Naam</label><input id="mfTitle" placeholder="Jaise: Mock Test 1 — Poora Syllabus">
  <div class="flex"><div><label>⏱️ Samay (minute)</label><input id="mfTime" type="number" value="30" min="1" max="300"></div>
  <div><label>Negative Marking</label><select id="mfNeg">
    <option value="0">Nahi hai</option><option value="0.25">-0.25 har galat par</option>
    <option value="0.5">-0.5 har galat par</option><option value="1">-1 har galat par</option>
  </select></div></div>
  <label class="check-row" style="margin-top:12px"><input type="checkbox" id="mfDemo"> 🎬 Ye DEMO mock hai (bina enroll kiye chalega)</label>
  <button class="btn btn-primary mt" onclick="saveMock('${cid}')">💾 Mock Test Banao — Phir Sawal Jodo</button>`);
}
function saveMock(cid){
  const t=$("#mfTitle").value.trim();if(t.length<2)return toast("Mock test ka naam likho");
  const c=courseById(cid);
  c.lessons.push({t,kind:"mock",timeMin:Math.max(1,+$("#mfTime").value||30),
    negative:+$("#mfNeg").value||0,demo:$("#mfDemo").checked,questions:[]});
  saveDB();pushCourse(c);
  toast("💾 Mock test ban gaya — ab sawal jodo");
  mockQForm(cid,c.lessons.length-1);
}
function mocksManager(cid){
  const c=courseById(cid);
  openModal(`<h3>📝 Mock Tests — ${esc(c.title)}</h3>
  ${c.lessons.length?c.lessons.map((m,i)=>`<div class="mini-row">
    <span class="grow"><b>${i+1}. ${esc(m.t)}</b><small>${(m.questions||[]).length} sawal • ⏱️ ${m.timeMin||30} min${m.negative?` • Negative -${m.negative}`:""}${m.demo?" • 🎬 DEMO":""}</small></span>
    <button class="btn btn-ghost btn-sm" onclick="mockQForm('${cid}',${i})">➕ Sawal</button>
    <button class="btn btn-ghost btn-sm" onclick="toggleMockDemo('${cid}',${i})">${m.demo?"Demo Hatao":"🎬 Demo"}</button>
    <button class="btn btn-danger btn-sm" onclick="delMock('${cid}',${i})">🗑️</button></div>`).join("")
  :'<p class="meta">Abhi koi mock test nahi hai.</p>'}
  <button class="btn btn-mint mt" onclick="mockForm('${cid}')">➕ Naya Mock Test</button>`);
}
function toggleMockDemo(cid,i){
  const c=courseById(cid);c.lessons[i].demo=!c.lessons[i].demo;
  saveDB();pushCourse(c);mocksManager(cid);
}
function delMock(cid,i){
  const c=courseById(cid);
  if(!confirm(`"${c.lessons[i].t}" mock test delete kar dein?`))return;
  c.lessons.splice(i,1);saveDB();pushCourse(c);
  toast("🗑️ Mock test delete ho gaya");mocksManager(cid);
}
function questionFieldsHtml(prefix){
  return `<label>Sawal</label><input id="${prefix}Q" placeholder="Sawal likho">
  ${[0,1,2,3].map(i=>`<label>Option ${"ABCD"[i]}</label><input id="${prefix}O${i}" placeholder="Option ${"ABCD"[i]}">`).join("")}
  <label>Sahi Jawab</label><select id="${prefix}A">${[0,1,2,3].map(i=>`<option value="${i}">Option ${"ABCD"[i]}</option>`).join("")}</select>
  <label>Jawab ki Samjhaish / Explanation (chaaho to)</label>
  <textarea id="${prefix}Exp" rows="2" placeholder="Jaise: Kyunki..."></textarea>`;
}
function readQuestion(prefix){
  const q=$("#"+prefix+"Q").value.trim(),opts=[0,1,2,3].map(i=>$("#"+prefix+"O"+i).value.trim());
  if(q.length<3||opts.some(o=>!o))return null;
  return{q,options:opts,answer:+$("#"+prefix+"A").value,exp:$("#"+prefix+"Exp").value.trim()};
}
function mockQForm(cid,idx){
  const c=courseById(cid),m=c.lessons[idx];
  openModal(`<h3>📝 Sawal Jodo — ${esc(m.t)}</h3>
  <p class="meta">Abhi ${(m.questions||[]).length} sawal hain. Naya sawal jodo:</p>
  ${questionFieldsHtml("mq")}
  <button class="btn btn-primary mt" onclick="saveMockQ('${cid}',${idx})">💾 Sawal Add Karo</button>
  <button class="btn btn-ghost mt" onclick="mocksManager('${cid}')">✔️ Ho Gaya — Mocks List</button>`);
}
function saveMockQ(cid,idx){
  const q=readQuestion("mq");
  if(!q)return toast("Sawal aur chaaro option likho");
  const c=courseById(cid);
  c.lessons[idx].questions=c.lessons[idx].questions||[];
  c.lessons[idx].questions.push(q);
  saveDB();pushCourse(c);
  toast("💾 Sawal add ho gaya ("+c.lessons[idx].questions.length+" sawal)");
  mockQForm(cid,idx);
}
// ---------- Daily practice (admin) ----------
function dailyQForm(key){
  openModal(`<h3>🔥 Daily Sawal — ${key}</h3>
  <p class="meta">Is date par abhi ${dailyQuestions(key).length} sawal hain.</p>
  ${questionFieldsHtml("dq")}
  <button class="btn btn-primary mt" onclick="saveDailyQ('${key}')">💾 Sawal Add Karo</button>
  <button class="btn btn-ghost mt" onclick="closeModal();adminDailyDate='${key}';renderAdmin()">✔️ Ho Gaya</button>`);
}
function saveDailyQ(key){
  const q=readQuestion("dq");
  if(!q)return toast("Sawal aur chaaro option likho");
  DB.settings.daily=DB.settings.daily||{};
  DB.settings.daily[key]=DB.settings.daily[key]||[];
  DB.settings.daily[key].push(q);
  saveDB();pushSettingKey("daily",JSON.stringify(DB.settings.daily));
  toast("💾 Daily sawal add ho gaya ("+DB.settings.daily[key].length+" sawal)");
  dailyQForm(key);
}
function delDailyQ(key,i){
  if(!confirm("Ye daily sawal delete kar dein?"))return;
  DB.settings.daily[key].splice(i,1);
  if(!DB.settings.daily[key].length)delete DB.settings.daily[key];
  saveDB();pushSettingKey("daily",JSON.stringify(DB.settings.daily));
  toast("🗑️ Sawal delete ho gaya");renderAdmin();
}
// ---------- Banners / Categories manager (admin) ----------
function bannersManager(){
  const list=effectiveBanners();
  openModal(`<h3>🎨 Home Banners (${list.length})</h3>
  <p class="meta">Home screen par ye banner ek ke baad ek ghumte rahenge (carousel).</p>
  ${list.map((b,i)=>`<div class="mt">${bannerHtml(b)}
    <div class="flex mt"><button class="btn btn-ghost btn-sm" onclick="bannerForm(${i})">✏️ Edit</button>
    ${list.length>1?`<button class="btn btn-danger btn-sm" onclick="delBanner(${i})">🗑️ Hatao</button>`:""}</div></div>`).join("")}
  <button class="btn btn-mint mt" onclick="bannerForm(-1)">➕ Naya Banner Jodo</button>`);
}
function delBanner(i){
  const list=effectiveBanners();
  if(list.length<=1)return toast("Kam se kam ek banner rehna chahiye");
  list.splice(i,1);
  DB.settings.banners=list;DB.settings.banner=list[0];
  saveDB();pushSettings();pushSettingKey("banners",JSON.stringify(list));
  toast("🗑️ Banner hat gaya");bannersManager();
}
function categoriesManager(){
  const cats=categories().slice(1);
  openModal(`<h3>🗂️ Categories</h3>
  <p class="meta">Home par gol ghare me ye categories dikhengi. Course inhi me se chuna jata hai.</p>
  ${cats.map((c,i)=>`<div class="mini-row"><span style="font-size:22px">${c.emoji}</span>
    <span class="grow"><b>${esc(c.name)}</b></span>
    <button class="btn btn-danger btn-sm" onclick="delCategory(${i})">🗑️</button></div>`).join("")}
  <label>Nayi Category ka Naam</label><input id="catName" placeholder="Jaise: BPSC TRE">
  <label>Emoji</label><input id="catEmoji" maxlength="4" placeholder="👨‍🏫">
  <button class="btn btn-primary mt" onclick="saveCategory()">💾 Category Jodo</button>`);
}
function saveCategory(){
  const name=$("#catName").value.trim(),emoji=$("#catEmoji").value.trim()||"📚";
  if(name.length<2)return toast("Category ka naam likho");
  const cats=categories().slice(1);
  if(cats.some(c=>c.name.toLowerCase()===name.toLowerCase()))return toast("Ye category pehle se hai");
  cats.push({name,emoji});
  DB.settings.categories=cats;
  saveDB();pushSettingKey("categories",JSON.stringify(cats));
  toast("🗂️ Category jud gayi: "+name);categoriesManager();
}
function delCategory(i){
  const cats=categories().slice(1);
  if(!confirm(`"${cats[i].name}" category hata dein? Us category ke course phir bhi rahenge.`))return;
  cats.splice(i,1);
  DB.settings.categories=cats;
  saveDB();pushSettingKey("categories",JSON.stringify(cats));
  toast("🗑️ Category hat gayi");categoriesManager();
}
function quizForm(cid){
  const c=courseById(cid);c.quiz=c.quiz||[];
  openModal(`<h3>📝 Quiz — ${esc(c.title)}</h3>
  <p class="meta">Abhi ${c.quiz.length} sawal hain. Naya sawal jodo:</p>
  ${c.quiz.map((q,i)=>`<div class="mini-row"><span class="grow"><b>${i+1}. ${esc(q.q)}</b><small>Sahi: ${"ABCD"[q.answer]}. ${esc(q.options[q.answer])}</small></span>
    <button class="btn btn-danger btn-sm" onclick="delQuizQ('${cid}',${i})">🗑️</button></div>`).join("")}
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
function delQuizQ(cid,i){
  const c=courseById(cid);
  if(!confirm("Ye sawal delete kar dein?"))return;
  c.quiz.splice(i,1);saveDB();pushCourse(c);
  toast("🗑️ Sawal delete ho gaya");quizForm(cid);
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
  ${DB.announcements.length?`<p class="meta">Abhi ke announcements:</p>
  ${DB.announcements.map(a=>`<div class="mini-row"><span class="grow"><b>${esc(a.title)}</b><small>${esc(a.body)}</small></span>
    <button class="btn btn-danger btn-sm" onclick="delAnnounce('${a.id}')">🗑️</button></div>`).join("")}`:""}
  <label>Title</label><input id="anTitle" placeholder="Jaise: Naya course aa gaya!">
  <label>Message</label><textarea id="anBody" rows="3" placeholder="Students ke liye sandesh..."></textarea>
  <button class="btn btn-primary mt" onclick="saveAnnounce()">📢 Bhejo</button>`);
}
function delAnnounce(id){
  if(!confirm("Ye announcement hata dein?"))return;
  DB.announcements=DB.announcements.filter(a=>a.id!==id);saveDB();
  sbWrite("DELETE","/rest/v1/tc_announcements?id=eq."+encodeURIComponent(id));
  toast("🗑️ Announcement hat gaya");announceForm();
}
function saveAnnounce(){
  const t=$("#anTitle").value.trim(),b=$("#anBody").value.trim();
  if(t.length<2)return toast("Title likho");
  const ann={id:uid(),title:t,body:b,at:Date.now()};
  DB.announcements.unshift(ann);
  saveDB();pushAnnouncement(ann);closeModal();toast("📢 Announcement bhej diya — sab students ko dikhega");renderAdmin();
}
let bannerDraft=null, bannerEditIdx=0;
function bannerForm(idx){
  const list=effectiveBanners();
  bannerEditIdx=(idx===undefined?0:idx);
  bannerDraft=bannerEditIdx>=0?{...list[bannerEditIdx]}:{...BANNER_DEFAULT,
    title:"🎉 Naya Batch Shuru!",subtitle:"Apna course chuno aur aaj se padhai shuru karo.",button:"Courses Dekho ›"};
  openModal(`<h3>🎨 ${bannerEditIdx>=0?"Banner Edit Karo":"Naya Banner Jodo"}</h3>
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
  <label>📷 Banner Photo Phone se Upload Karo (chaaho to)</label>
  <input type="file" id="bnFile" accept="image/*">
  <p class="meta" id="bnFileNote">Photo banner ke peeche lagegi — gallery se chuno ya camera se lo.</p>
  <label>Ya Banner Photo ka Link (URL) Dalo</label>
  <input id="bnImg" value="${esc(bannerDraft.image&&!bannerDraft.image.startsWith("data:")?bannerDraft.image:"")}" placeholder="https://... photo ka link (khaali chhodo to sirf rang rahega)">
  ${bannerDraft.image?`<button type="button" class="btn btn-ghost btn-sm mt" id="bnClearImg">🗑️ Photo Hatao (sirf rang rakho)</button>`:""}
  <button class="btn btn-primary mt" onclick="saveBanner()">💾 Banner Save Karo</button>
  <button class="btn btn-ghost mt" onclick="bannersManager()">↩️ Banners List par Wapas</button>`);
  const upd=()=>{
    bannerDraft.title=$("#bnTitle").value;
    bannerDraft.subtitle=$("#bnSub").value;
    bannerDraft.button=$("#bnBtn").value;
    $("#bannerPreview").innerHTML=bannerHtml(bannerDraft);
  };
  ["bnTitle","bnSub","bnBtn"].forEach(id=>$("#"+id).addEventListener("input",upd));
  $("#bnImg").addEventListener("input",e=>{bannerDraft.image=e.target.value.trim();upd();});
  const bnClear=$("#bnClearImg");
  if(bnClear)bnClear.onclick=()=>{bannerDraft.image="";$("#bnImg").value="";$("#bnFile").value="";upd();toast("🗑️ Banner photo hat gayi");};
  $("#bnFile").addEventListener("change",e=>{
    const f=e.target.files&&e.target.files[0];if(!f)return;
    const note=$("#bnFileNote");note.textContent="⏳ Photo taiyaar ho rahi hai...";
    compressImage(f,async dataUrl=>{
      if(!dataUrl){note.textContent="⚠️ Photo padh nahi paya — doosri photo try karo";return;}
      bannerDraft.image=dataUrl;$("#bnImg").value="";upd();
      if(SB_ON){
        note.textContent="⏳ Photo server par ja rahi hai...";
        try{
          const blob=dataUrlToBlob(dataUrl);
          bannerDraft.image=await uploadToStorage(
            new File([blob],"banner.jpg",{type:blob.type||"image/jpeg"}),"banners",
            pct=>{note.textContent="⏳ Photo upload ho rahi hai... "+pct+"%";});
          note.textContent="✅ Photo lag gayi — Save dabate hi sab students ko dikhegi.";
        }catch(err){
          note.textContent="✅ Photo lag gayi (server upload nahi hua, photo banner ke saath hi save hogi).";
        }
      }else note.textContent="✅ Photo lag gayi.";
      upd();
    });
  });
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
  const b={title:bannerDraft.title.trim()||BANNER_DEFAULT.title,
    subtitle:bannerDraft.subtitle.trim(),button:bannerDraft.button.trim(),
    preset:bannerDraft.preset||"indigo",color:bannerDraft.color||"",image:bannerDraft.image||""};
  const list=effectiveBanners();
  if(bannerEditIdx>=0)list[bannerEditIdx]=b;else list.push(b);
  DB.settings.banners=list;
  DB.settings.banner=list[0]; // purane version ke liye pehla banner wahi rakho
  saveDB();pushSettings();pushSettingKey("banners",JSON.stringify(list));
  closeModal();toast("🎨 Banner save ho gaya — sab students ko dikhega!");showScreen("home");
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
(async()=>{
  // Google login / password reset se wapas aaye hon to token hash me hoga
  const fromRedirect=await handleAuthRedirect();
  // Saved session hai to login yaad rakho; token purana ho to refresh karo
  if(authSession&&authSession.expires_at&&Date.now()>authSession.expires_at-60000)
    await refreshSession();
  if(authSession)applySession(authSession);
  else{me=null;localStorage.removeItem("tc_me");} // purana naam+mobile login ab account login se badla
  if(me||fromRedirect||localStorage.getItem("tc_guest"))showScreen("home",false);
  else showScreen("login",false);
  if(me&&!me.mobile)setTimeout(()=>completeProfileModal(),900);
})();
// App khulte hi server se taaza data; online wapas aane par aur
// app dobara saamne aane par bhi. Har 90 second me halki check.
syncFromServer();
window.addEventListener("online",()=>syncFromServer());
document.addEventListener("visibilitychange",()=>{if(!document.hidden)syncFromServer();});
setInterval(()=>{if(!document.hidden)syncFromServer();},90000);
setTimeout(()=>{$("#splash").classList.add("gone");$("#app").classList.remove("hidden");},1400);
