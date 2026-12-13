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
  indigo:{name:"Navy + Sunehra",css:"linear-gradient(120deg,#0a1a3f,#12275a 55%,#d98e06)"},
  maroon:{name:"Maroon + Gold",css:"linear-gradient(120deg,#4a0e18,#7f1d2d 55%,#b45309)"},
  teal:{name:"Teal Green",css:"linear-gradient(120deg,#042f2e,#0f766e 55%,#14b8a6)"},
  sunset:{name:"Orange + Pink",css:"linear-gradient(120deg,#9a3412,#ea580c 50%,#db2777)"},
  royal:{name:"Royal Blue",css:"linear-gradient(120deg,#172554,#1d4ed8 55%,#38bdf8)"},
  dark:{name:"Dark Premium",css:"linear-gradient(120deg,#111827,#1f2937 55%,#92600a)"}
};
function defaultDB(){return{
  dataVersion:2,
  settings:{appName:"Taleem Classes",upiId:"",support:"",adminPinHash:"",banner:{...BANNER_DEFAULT},
    banners:null,categories:null,daily:{},studentAccounts:{},blockedStudents:{},
    liveClasses:[],teachers:[],currentAffairs:[],ebooks:[],jobAlerts:[],doubts:[]},
  courses:[],students:[],enrollments:[],coupons:[],announcements:[],
  progress:{},quizAttempts:[],bookmarks:[],downloads:[]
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
  ["liveClasses","teachers","currentAffairs","ebooks","jobAlerts","doubts"].forEach(k=>{
    if(!Array.isArray(DB.settings[k]))DB.settings[k]=[];});
  if(!Array.isArray(DB.bookmarks))DB.bookmarks=[];
  if(!Array.isArray(DB.downloads))DB.downloads=[];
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
  const hasMeta=!!(meta.validity||meta.validityDays||(meta.features&&meta.features.length)||meta.studentsBase||(meta.folders&&meta.folders.length)||meta.teacherId);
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
  ["liveClasses","teachers","currentAffairs","ebooks","jobAlerts"].forEach(k=>{
    if(Array.isArray(s[k])&&s[k].length)rows.push({key:k,value:JSON.stringify(s[k])});});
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
    // v1.7 ke naye hisse (live class, teachers, current affairs, e-books,
    // job alerts): server par na hon aur is phone par data ho to chadha do.
    const lmsRows=[];
    ["liveClasses","teachers","currentAffairs","ebooks","jobAlerts"].forEach(k=>{
      if(!serverKeys.has(k)&&Array.isArray(s[k])&&s[k].length)
        lmsRows.push({key:k,value:JSON.stringify(s[k])});});
    if(lmsRows.length){await sbWriteNow("POST","/rest/v1/tc_settings",lmsRows,UPSERT);migrated=true;}
    // Doubts dono taraf se judte hain (student poochhta hai, admin jawab
    // deta hai) — id se merge karo, jawab wala / naya wala version rakho.
    let serverDoubts=[];
    try{const row=data.settings.find(x=>x.key==="doubts");
      if(row)serverDoubts=JSON.parse(row.value)||[];}catch(e){}
    const doubtMap=new Map();
    [...serverDoubts,...(s.doubts||[])].forEach(d=>{
      if(!d||!d.id)return;
      const old=doubtMap.get(d.id);
      if(!old){doubtMap.set(d.id,d);return;}
      const score=x=>(x.deleted?4:0)+(x.answer?2:0)+((x.answeredAt||0)>0?1:0);
      if(score(d)>score(old)||(score(d)===score(old)&&(d.answeredAt||0)>(old.answeredAt||0)))
        doubtMap.set(d.id,d);
    });
    const mergedDoubts=[...doubtMap.values()].sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,300);
    if(JSON.stringify(mergedDoubts)!==JSON.stringify(serverDoubts)&&mergedDoubts.length){
      await sbWriteNow("POST","/rest/v1/tc_settings",
        [{key:"doubts",value:JSON.stringify(mergedDoubts)}],UPSERT);
      migrated=true;
    }
    s.doubts=mergedDoubts;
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
    const before=JSON.stringify([DB.courses,DB.announcements,DB.coupons,DB.enrollments,DB.settings.banner,DB.settings.banners,DB.settings.categories,DB.settings.daily,DB.settings.upiId,DB.settings.liveClasses,DB.settings.teachers,DB.settings.currentAffairs,DB.settings.ebooks,DB.settings.jobAlerts,DB.settings.doubts]);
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
      ["liveClasses","teachers","currentAffairs","ebooks","jobAlerts"].forEach(k=>{
        try{if(setMap[k]!==undefined)DB.settings[k]=JSON.parse(setMap[k])||[];}catch(e){}});
      DB.settings.doubts=s.doubts||[];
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
    updateBell();
    const after=JSON.stringify([DB.courses,DB.announcements,DB.coupons,DB.enrollments,DB.settings.banner,DB.settings.banners,DB.settings.categories,DB.settings.daily,DB.settings.upiId,DB.settings.liveClasses,DB.settings.teachers,DB.settings.currentAffairs,DB.settings.ebooks,DB.settings.jobAlerts,DB.settings.doubts]);
    // Chalti hui video/quiz/mock test/form ko disturb mat karo — sirf safe screen refresh
    const typing=document.activeElement&&/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if(before!==after&&!typing&&$("#modal").classList.contains("hidden")&&
       ["home","courses","tests","leaderboard","mycourses","profile","announce","admin","live","doubts","affairs","library","teachers","jobs"].includes(curScreen)){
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
let curScreen="home", navStack=[], curCourse=null, curLesson=0, curFolder=null;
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
  if((curScreen==="learn"||curScreen==="livewatch")&&name!==curScreen)teardownPlayer();
  if(curScreen==="home"&&name!=="home")stopBannerAuto();
  // Neeche wale tab (Home/Courses/Tests/My Courses/Profile) par jaane se
  // purani andar-wali history saaf ho jati hai — back dabane par student
  // tabon ke beech nahi ghumega, seedha Home par aayega.
  if(NAV_SCREENS.includes(name)||(name==="login"&&!push))navStack=[];
  else if(push&&curScreen!==name)navStack.push(curScreen);
  curScreen=name;
  $$(".screen").forEach(s=>s.classList.add("hidden"));
  $("#screen-"+name).classList.remove("hidden");
  $$(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.nav===name));
  $("#backBtn").classList.toggle("hidden",NAV_SCREENS.includes(name)||name==="login");
  $("#bottomnav").classList.toggle("hidden",name==="login");
  $("#topbar").classList.toggle("hidden",name==="login");
  $("#screens").scrollTop=0;
  ({login:renderLogin,home:renderHome,courses:renderCourses,tests:renderTests,detail:renderDetail,folder:renderFolder,learn:renderLearn,
    daily:renderDaily,leaderboard:renderLeaderboard,quiz:()=>{if(quizState)renderQuiz();},mock:()=>{if(mockState&&!mockState.submitted)renderMock();},live:renderLive,livewatch:renderLiveWatch,
    doubts:renderDoubts,affairs:renderAffairs,library:renderLibrary,downloads:renderDownloads,
    bookmarks:renderBookmarks,teachers:renderTeachers,jobs:renderJobs,
    mycourses:renderMy,profile:renderProfile,announce:renderAnnounce,admin:renderAdmin}[name]||(()=>{}))();
}
function goBack(){
  if(window.pdfViewerOpen&&pdfViewerOpen())return closePdfViewer();
  if(!$("#modal").classList.contains("hidden"))return closeModal();
  if(navStack.length)return showScreen(navStack.pop(),false);
  if(curScreen!=="home"&&curScreen!=="login")return showScreen("home",false);
}
// Phone ka BACK button: pehle app ke ANDAR peeche jao — modal band,
// admin tab se Dash par, video → folder → course → home.
// Sirf Home/Login par false lautao; wahan Android shell
// "Dobara dabao to app band hoga" dikhakar doosri baar me band karega.
function tcHandleBack(){
  if(window.pdfViewerOpen&&pdfViewerOpen()){closePdfViewer();return true;}
  if(!$("#modal").classList.contains("hidden")){closeModal();return true;}
  if(document.fullscreenElement){try{document.exitFullscreen();}catch(e){}return true;}
  if(curScreen==="admin"&&typeof adminTab!=="undefined"&&adminTab!=="dash"){
    adminTab="dash";renderAdmin();return true;}
  if(navStack.length){showScreen(navStack.pop(),false);return true;}
  if(curScreen!=="home"&&curScreen!=="login"){showScreen("home",false);return true;}
  return false;
}
window.tcHandleBack=tcHandleBack;
// Browser me bhi back sahi chale: ek history entry ka jaal rakho,
// andar ka back sambhal jaye to entry dobara daal do; Home par
// natural back (page se bahar) hone do.
try{history.pushState({tc:1},"");}catch(e){}
window.addEventListener("popstate",()=>{
  if(tcHandleBack()){try{history.pushState({tc:1},"");}catch(e){}}
});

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
  // Points farming band: har test ke sirf sabse achhe attempt ke points
  const best={};
  DB.quizAttempts.filter(a=>a.mobile===mobile).forEach(a=>{
    const k=a.courseId+"|"+(a.mock===undefined||a.mock===null?"":a.mock);
    best[k]=Math.max(best[k]||0,attemptPoints(a));
  });
  return Object.values(best).reduce((s,v)=>s+v,0);
}
function leaderboardData(){
  const byMobile={};
  DB.students.forEach(s=>byMobile[s.mobile]={name:s.name,mobile:s.mobile,points:0,tests:0});
  const bestBy={};
  DB.quizAttempts.forEach(a=>{
    if(!byMobile[a.mobile])byMobile[a.mobile]={name:"Student",mobile:a.mobile,points:0,tests:0};
    byMobile[a.mobile].tests++;
    const k=a.mobile+"|"+a.courseId+"|"+(a.mock===undefined||a.mock===null?"":a.mock);
    bestBy[k]=Math.max(bestBy[k]||0,attemptPoints(a));
  });
  Object.entries(bestBy).forEach(([k,v])=>{byMobile[k.split("|")[0]].points+=v;});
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
  indigo:"linear-gradient(135deg,#12275a,#f0a81c)",maroon:"linear-gradient(135deg,#7f1d2d,#b45309)",
  teal:"linear-gradient(135deg,#0f766e,#14b8a6)",sunset:"linear-gradient(135deg,#ea580c,#db2777)",
  royal:"linear-gradient(135deg,#1d4ed8,#38bdf8)",violet:"linear-gradient(135deg,#6d28d9,#a855f7)",
  green:"linear-gradient(135deg,#15803d,#4ade80)",dark:"linear-gradient(135deg,#111827,#92600a)"
};
function thumbStyle(c){
  if(c.thumb)return `background-image:linear-gradient(180deg,rgba(10,14,40,.05),rgba(10,14,40,.35)),url('${esc(c.thumb)}');background-size:cover;background-position:center`;
  const col=c.color==="linear-gradient(135deg,#1e2a78,#12c2a0)"?COURSE_THEMES.indigo:(c.color||COURSE_THEMES.indigo);
  return `background:${col}`;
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

// ---------- Chhote helpers (v1.8 fixes) ----------
function sortedJobs(){
  const today=dateKey();
  return [...lmsArr("jobAlerts")].sort((x,y)=>{
    const xd=x.lastDate||"9999-12-31",yd=y.lastDate||"9999-12-31";
    const xe=xd<today,ye=yd<today;
    if(xe!==ye)return xe?1:-1; // expired sabse neeche
    return xe?yd.localeCompare(xd):xd.localeCompare(yd);
  });
}
function bellCount(){return DB.announcements.length+lmsArr("jobAlerts").length;}
function updateBell(){
  const seen=parseInt(localStorage.getItem("tc_bell_seen")||"0",10)||0;
  const el=$("#bellDot");if(el)el.classList.toggle("hidden",bellCount()<=seen);
}
function validHttpUrl(u){return /^https?:\/\/[^\s]+$/i.test(String(u||"").trim());}
function lastWatched(){try{return JSON.parse(localStorage.getItem("tc_last_watched")||"null");}catch(e){return null;}}
function saveLastWatched(cid,idx){try{localStorage.setItem("tc_last_watched",JSON.stringify({cid,idx,at:Date.now()}));}catch(e){}}

// ---------- HOME ----------
function bannerStyle(b){
  if(b.image)return `background-image:linear-gradient(120deg,rgba(10,26,63,.82),rgba(138,90,6,.5)),url('${esc(b.image)}');background-size:cover;background-position:center`;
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
    ${b.button?`<button class="cta" onclick="closeModal();tabFilter='all';showScreen('courses')">${esc(b.button)}</button>`:""}
  </div>`;
}
let bannerAutoTimer=null;
function stopBannerAuto(){if(bannerAutoTimer){clearInterval(bannerAutoTimer);bannerAutoTimer=null;}}
function greetingText(){
  const h=new Date().getHours();
  const g=h<12?"Suprabhat ☀️":h<17?"Namaste 🙏":"Shubh Sandhya 🌆";
  return me?`${g}, ${esc(me.name.split(" ")[0])}!`:`${g}!`;
}
function renderGlobalSearch(){
  const box=$("#globalResults");if(!box)return;
  const q=searchQ.trim().toLowerCase();
  if(q.length<2){box.innerHTML="";return;}
  const hit=s=>String(s||"").toLowerCase().includes(q);
  const courses=DB.courses.filter(c=>hit(c.title)||hit(c.cat)||hit(c.src)).slice(0,4);
  const books=lmsArr("ebooks").filter(b=>hit(b.title)||hit(b.cat)).slice(0,4);
  const teachers=lmsArr("teachers").filter(t=>hit(t.name)||hit(t.subject)).slice(0,3);
  const jobs=sortedJobs().filter(j=>hit(j.title)).slice(0,3);
  const live=sortedLive().filter(l=>hit(l.title)).slice(0,3);
  if(!courses.length&&!books.length&&!teachers.length&&!jobs.length&&!live.length){
    box.innerHTML=`<div class="empty" style="padding:18px"><span class="big">🔍</span>"${esc(searchQ)}" ke liye kuch nahi mila.</div>`;return;
  }
  box.innerHTML=`<div class="sec-head"><h3>🔍 Search Result</h3><button onclick="searchQ='';renderHome()">Saaf karo ✕</button></div>`+
  courses.map(courseCard).join("")+books.map(ebookCard).join("")+
  teachers.map(teacherCard).join("")+jobs.map(jobCard).join("")+live.map(liveCard).join("");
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
    .sort((a,b)=>{const lw=lastWatched();
      if(lw&&lw.cid===a.id)return -1;if(lw&&lw.cid===b.id)return 1;
      return progressPct(b.id)-progressPct(a.id);}).slice(0,3):[];
  $("#screen-home").innerHTML=`
  <div class="greet">
    <div class="avatar">${me?"🧑‍🎓":"🎓"}</div>
    <div><h2>${greetingText()}</h2><p>${me?"Aaj ki padhai shuru karein?":"Padhai sabke liye — course chuno aur shuru karo"}</p></div>
    ${me?`<button class="pts" onclick="showScreen('profile')">⭐ ${pointsOf(me.mobile)} pts</button>`:""}
  </div>
  <div class="bn-carousel" id="bnCarousel">
    ${banners.map(b=>`<div class="bn-slide">${bannerHtml(b)}</div>`).join("")}
  </div>
  ${banners.length>1?`<div class="bn-dots-row" id="bnDots">${banners.map((_,i)=>`<span class="${i===0?'on':''}"></span>`).join("")}</div>`:""}
  <div class="searchbar"><input id="homeSearch" placeholder="🔍 Search karo — course, book, teacher, job..." value="${esc(searchQ)}"></div>
  <div id="globalResults"></div>
  <div class="cat-row">${categories().map(c=>`<button class="cat-item ${catFilter===c.name?'on':''}" onclick="setCat(decodeURIComponent('${encodeURIComponent(c.name)}'));setTab('all');showScreen('courses')"><span class="cat-ico">${c.emoji}</span>${esc(c.name)}</button>`).join("")}</div>
  <div class="quick-grid">
    ${[["🔴","Live Class","showScreen('live')"],["❓","Doubts","showScreen('doubts')"],
       ["📰","Current Affairs","showScreen('affairs')"],["📖","E-Books","libCat='Sab';showScreen('library')"],
       ["📄","PYQ Papers","libCat='Previous Year Papers';showScreen('library')"],["💼","Job Alerts","showScreen('jobs')"],
       ["👨‍🏫","Teachers","showScreen('teachers')"],["⬇️","Downloads","showScreen('downloads')"],
       ["🔖","Bookmarks","showScreen('bookmarks')"]]
      .map(([ico,label,fn])=>`<button class="quick-item" onclick="${fn}"><span>${ico}</span>${label}</button>`).join("")}
  </div>
  ${(()=>{const lv=sortedLive().filter(x=>liveStatus(x)!=="recorded").slice(0,4);
    return lv.length?`<div class="sec-head"><h3>🔴 Live Classes</h3><button onclick="showScreen('live')">Sab dekho ›</button></div>${lv.map(liveCard).join("")}`:"";})()}
  ${cont.length?`<div class="sec-head"><h3>▶️ Padhai Jaari Rakho</h3><button onclick="showScreen('mycourses')">Sab dekho ›</button></div>
  ${cont.map(c=>continueCard(c)).join("")}`:""}
  <div class="sec-head"><h3>🔥 Daily Practice</h3></div>
  <button class="daily-card" onclick="showScreen('daily')">
    <h3>Roz ke Sawal${streak?`<span class="streak-pill">🔥 ${streak} din streak</span>`:""}</h3>
    <p>${todayQ.length?`Aaj ke ${todayQ.length} sawal taiyaar hain — jawab do aur points kamao!`:"Aaj ke sawal jald aayenge. Roz practice karne se exam me number pakke hote hain."}</p>
    <span class="cta">${todayDone?"✅ Aaj ka ho gaya — Result dekho":todayQ.length?"Abhi Practice Karo ›":"Dekho ›"}</span>
  </button>
  ${DB.announcements.length?`<div class="info-box">📢 <b>${esc(DB.announcements[0].title)}</b><br>${esc(DB.announcements[0].body)}</div>`:""}
  ${(()=>{const ca=[...lmsArr("currentAffairs")].sort((a,b)=>b.at-a.at).slice(0,3);
    return ca.length?`<div class="sec-head"><h3>📰 Current Affairs</h3><button onclick="showScreen('affairs')">Sab dekho ›</button></div>
    ${ca.map(a=>`<button class="affair-card" onclick="openAffair('${a.id}')">
      ${a.photo?`<img src="${esc(a.photo)}" alt="">`:`<span class="affair-ico">📰</span>`}
      <span class="grow"><b>${esc(a.title)}</b><span class="meta">${fmtDT(a.at)}${a.quiz&&a.quiz.length?` • 📝 ${a.quiz.length} sawal quiz`:""}</span></span>
      <span class="arr">›</span></button>`).join("")}`:"";})()}
  ${!DB.courses.length?`<div class="empty"><span class="big">📚</span><b style="color:var(--ink)">Abhi koi course nahi hai</b><br>Admin Panel se course add karein —<br>Profile › Admin Panel › Course › Naya Course.</div>`:""}
  ${trending.length?`<div class="sec-head"><h3>🔥 Trending Courses</h3><button onclick="setTab('all');setCat('Sab');showScreen('courses')">Sab dekho ›</button></div>
  <div class="hscroll">${trending.map(courseCard).join("")}</div>`:""}
  ${free.length?`<div class="sec-head"><h3>🌱 Muft Courses</h3><button onclick="setTab('free');showScreen('courses')">Sab dekho ›</button></div>
  <div class="grid">${free.slice(0,6).map(courseCard).join("")}</div>`:""}
  ${tests.length?`<div class="sec-head"><h3>📝 Test Series</h3><button onclick="showScreen('tests')">Sab dekho ›</button></div>
  <div class="hscroll">${tests.slice(0,8).map(courseCard).join("")}</div>`:""}
  ${lmsArr("ebooks").length?`<div class="sec-head"><h3>📖 E-Books / Study Material</h3><button onclick="libCat='Sab';showScreen('library')">Sab dekho ›</button></div>
  ${lmsArr("ebooks").slice(0,3).map(ebookCard).join("")}`:""}
  ${lmsArr("teachers").length?`<div class="sec-head"><h3>👨‍🏫 Hamare Teachers</h3><button onclick="showScreen('teachers')">Sab dekho ›</button></div>
  <div class="teacher-grid">${lmsArr("teachers").slice(0,4).map(teacherCard).join("")}</div>`:""}
  ${lmsArr("jobAlerts").length?`<div class="sec-head"><h3>💼 Job Alerts</h3><button onclick="showScreen('jobs')">Sab dekho ›</button></div>
  ${sortedJobs().slice(0,3).map(jobCard).join("")}`:""}
  ${prem.length?`<div class="sec-head"><h3>⭐ Premium Courses</h3><button onclick="setTab('premium');showScreen('courses')">Sab dekho ›</button></div>
  <div class="grid">${prem.slice(0,4).map(courseCard).join("")}</div>`:""}
  ${DB.courses.some(c=>c.type==="info")?`<div class="info-box" style="margin-top:20px">ℹ️ <b>Jankari</b> label wale course sirf jankari page hain — unka video app ke andar nahi chalta, official portal ka rasta diya gaya hai. Baaki sab video app ke andar hi chalte hain.</div>`:""}`;
  $("#homeSearch").addEventListener("input",e=>{searchQ=e.target.value;renderGlobalSearch();});
  $("#homeSearch").addEventListener("change",()=>{if(searchQ.trim().length<2)showScreen("courses");});
  if(searchQ.trim().length>=2)renderGlobalSearch();
  updateBell();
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
  const lw=lastWatched();
  let nextIdx=(lw&&lw.cid===c.id&&c.lessons[lw.idx]&&!done.includes(lw.idx))?lw.idx:-1;
  if(nextIdx<0)nextIdx=c.lessons.findIndex((_,i)=>!done.includes(i));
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
function openCourse(id){closeModal();curCourse=courseById(id);showScreen("detail");}
function lessonRow(c,l,i){
  const open=isEnrolled(c.id)||l.demo;
  const done=me?(DB.progress[me.mobile+":"+c.id]||[]):[];
  const isPdf=l.kind==="text"||l.kind==="upload-pdf"||l.kind==="pdf-url";
  const thumb=l.video?`<span class="lesson-thumb"><img src="https://i.ytimg.com/vi/${esc(l.video)}/mqdefault.jpg" alt="" loading="lazy"><span class="lt-play">▶</span></span>`
    :`<span class="play">${done.includes(i)?"✓":isPdf?"📄":"▶"}</span>`;
  return `<button class="lesson ${done.includes(i)?'done':''}" onclick="${open?`startLearn('${c.id}',${i})`:`toast('🔒 Pehle enroll karo, phir ye lesson khulega')`}">
    ${thumb}
    <span class="lesson-main"><b>${esc(l.t)}</b><small>${i===curLesson&&curScreen==="learn"?"▶️ Abhi chal raha hai":lessonKindLabel(l)}${l.classPdfUrl?" • 📄 PDF notes bhi hai":""}</small></span>
    ${l.classPdfUrl?'<span class="pdf-tag">📄 PDF</span>':""}
    ${l.demo&&!isEnrolled(c.id)?'<span class="demo-tag">🎬 DEMO</span>':open?"":'<span class="lock">🔒</span>'}</button>`;
}
// ---------- FOLDER SYSTEM (v1.5) ----------
// Course ke andar content folder me rehta hai (Subject/Chapter ke folder).
// Folder ki list course.meta.folders me save hoti hai (kram ke saath);
// har lesson ka "chapter" uske folder ka naam hai (purana data bhi chalta hai).
// Bina folder wala lesson "General" folder me dikhta hai — kuch khoyega nahi.
const GENERAL_FOLDER="General";
const folderOfLesson=l=>((l&&l.chapter)||"").trim()||GENERAL_FOLDER;
function courseFolders(c){
  const names=[],seen=new Set();
  const add=n=>{n=(n||"").trim();if(n&&!seen.has(n)){seen.add(n);names.push(n);}};
  ((c.meta&&c.meta.folders)||[]).forEach(f=>add(typeof f==="string"?f:f&&f.name));
  (c.lessons||[]).forEach(l=>add((l.chapter||"").trim()));
  if((c.lessons||[]).some(l=>!((l.chapter||"").trim())))add(GENERAL_FOLDER);
  return names.map(name=>{
    const items=[];
    (c.lessons||[]).forEach((l,i)=>{if(folderOfLesson(l)===name)items.push([l,i]);});
    const videos=items.filter(([l])=>!(l.kind==="text"||l.kind==="upload-pdf"||l.kind==="pdf-url")).length;
    const pdfs=items.filter(([l])=>l.kind==="upload-pdf"||l.kind==="pdf-url"||l.classPdfUrl).length;
    const demos=items.filter(([l])=>l.demo).length;
    return{name,items,videos,pdfs,demos};
  });
}
function ensureFolder(c,name){
  name=(name||"").trim();if(!name||name===GENERAL_FOLDER)return;
  c.meta=c.meta||{};c.meta.folders=c.meta.folders||[];
  const names=c.meta.folders.map(f=>typeof f==="string"?f:f.name);
  if(!names.includes(name))c.meta.folders.push({id:uid(),name});
}
const FOLDER_COLORS=[["#12275a","#f0a81c"],["#6d28d9","#db2777"],["#0f766e","#38bdf8"],
  ["#b45309","#f59e0b"],["#1d4ed8","#7c3aed"],["#be123c","#f97316"],["#0369a1","#f0a81c"],["#4d7c0f","#d98e06"]];
function folderCard(c,f,fi){
  const done=me?(DB.progress[me.mobile+":"+c.id]||[]):[];
  const doneHere=f.items.filter(([,i])=>done.includes(i)).length;
  const pct=f.items.length?Math.round(doneHere/f.items.length*100):0;
  const col=FOLDER_COLORS[fi%FOLDER_COLORS.length];
  const counts=[f.videos?`🎬 ${f.videos} video`:"",f.pdfs?`📄 ${f.pdfs} PDF`:"",
    (!f.videos&&!f.pdfs)?"Abhi khaali hai":""].filter(Boolean).join(" • ");
  return `<button class="folder-card" onclick="openFolder('${c.id}',${fi})">
    <span class="folder-ico" style="background:linear-gradient(145deg,${col[0]},${col[1]})"><span class="folder-tab"></span>📁</span>
    <span class="folder-main"><b>${esc(f.name)}</b><small>${counts}${f.demos&&!isEnrolled(c.id)?` • 🎬 ${f.demos} demo`:""}</small>
    ${isEnrolled(c.id)&&f.items.length?`<span class="folder-prog"><span style="width:${pct}%"></span></span><small>${doneHere}/${f.items.length} pura (${pct}%)</small>`:""}</span>
    <span class="folder-arr">›</span></button>`;
}
function foldersHtml(c){
  const folders=courseFolders(c);
  if(!folders.length)return `<div class="empty"><span class="big">📁</span>Abhi is course me koi folder/lesson nahi hai.</div>`;
  return folders.map((f,fi)=>folderCard(c,f,fi)).join("");
}
function openFolder(cid,fi){
  const c=courseById(cid);if(!c)return;
  curCourse=c;curFolder=courseFolders(c)[fi]?courseFolders(c)[fi].name:GENERAL_FOLDER;
  showScreen("folder");
}
function renderFolder(){
  if(curCourse)curCourse=courseById(curCourse.id)||curCourse;
  const c=curCourse;if(!c)return showScreen("home",false);
  const folders=courseFolders(c);
  const f=folders.find(x=>x.name===curFolder)||folders[0];
  if(!f)return showScreen("detail",false);
  curFolder=f.name;
  const fi=folders.indexOf(f),col=FOLDER_COLORS[fi%FOLDER_COLORS.length];
  const done=me?(DB.progress[me.mobile+":"+c.id]||[]):[];
  const doneHere=f.items.filter(([,i])=>done.includes(i)).length;
  $("#screen-folder").innerHTML=`
  <div class="folder-hero" style="background:linear-gradient(125deg,${col[0]},${col[1]})">
    <div class="fh-ico">📁</div>
    <div><h1>${esc(f.name)}</h1>
    <p>${esc(c.title)}<br>${f.videos?`🎬 ${f.videos} video`:""}${f.pdfs?` • 📄 ${f.pdfs} PDF`:""}${isEnrolled(c.id)&&f.items.length?` • ✅ ${doneHere}/${f.items.length} pura`:""}</p></div>
  </div>
  ${!isEnrolled(c.id)?`<div class="info-box">🔒 Poora folder kholne ke liye enroll karo${f.demos?` — 🎬 DEMO wale lesson bina enroll kiye chalenge`:""}.
    <button style="color:var(--mint2);font-weight:800" onclick="showScreen('detail')">Course dekho ›</button></div>`:""}
  <div class="sec-head"><h3>📑 Is Folder ke Lessons (${f.items.length})</h3></div>
  ${f.items.length?f.items.map(([l,i])=>lessonRow(c,l,i)).join("")
    :`<div class="empty"><span class="big">📁</span>Ye folder abhi khaali hai — jald hi lessons aayenge.</div>`}`;
}
function mockBest(cid,idx){
  if(!me)return null;
  const atts=DB.quizAttempts.filter(a=>a.mobile===me.mobile&&a.courseId===cid&&a.mock===idx);
  return atts.length?atts.sort((x,y)=>y.score-x.score)[0]:null;
}
function renderDetail(){
  if(curCourse)curCourse=courseById(curCourse.id)||curCourse;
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
  <div class="sec-head"><h3>📁 Course ke Folders (${courseFolders(c).length})</h3></div>
  <p class="meta" style="margin:-4px 2px 12px">Folder par tap karo — andar uske saare video aur PDF milenge.</p>
  ${foldersHtml(c)}
  ${c.quiz&&c.quiz.length?`<button class="btn btn-ghost mt" onclick="${enrolled?`startQuiz('${c.id}')`:`toast('🔒 Pehle enroll karo, phir test khulega')`}">📝 Test Do (${c.quiz.length} sawal)</button>`:""}`}
  ${(()=>{const t=teacherById(meta.teacherId);
    return t?`<div class="sec-head"><h3>👨‍🏫 Course Teacher</h3></div>
    <button class="live-card" onclick="openTeacher('${t.id}')">
      <span class="teacher-ava">${t.photo?`<img src="${esc(t.photo)}" alt="">`:"👨‍🏫"}</span>
      <span class="grow"><b>${esc(t.name)}</b><span class="meta">${esc(t.subject||"")}</span></span>
      <span class="arr">›</span></button>`:"";})()}
  ${(()=>{const lv=sortedLive().filter(x=>x.courseId===c.id).slice(0,4);
    return lv.length?`<div class="sec-head"><h3>🔴 Is Course ki Live Classes</h3></div>${lv.map(liveCard).join("")}`:"";})()}
  <div class="flex mt">
    <button class="btn btn-ghost" onclick="toggleWishlist('${c.id}',this)">${typeof wishlist==="function"&&wishlist().includes(c.id)?"❤️ Wishlist me hai":"🤍 Wishlist me Dalo"}</button>
    <button class="btn btn-ghost" onclick="shareCourse('${c.id}')">📤 Share Karo</button>
  </div>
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
    const err=new Error(authErrText(msg));err.status=r.status;throw err;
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
  }catch(e){
    // Internet band ho to logout mat karo — cached login chalta rahega.
    // Sirf server ke mana karne (4xx) par hi session saaf karo.
    if(!(e.status>=400&&e.status<500))return true;
  }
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
    await authFetch("/recover?redirect_to="+encodeURIComponent(location.origin+location.pathname),{body:{email}});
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
  appliedCoupon=null;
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
  if(isEnrolled(curCourse.id))return toast("✅ Tum pehle se is course me enroll ho");
  if(DB.enrollments.some(e=>e.utr&&e.utr===utr&&e.mobile!==me.mobile))
    return toast("⚠️ Ye UTR pehle kisi aur ke payment me use ho chuka hai — sahi UTR likho");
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
  const en=myEnroll(cid);
  if(en&&en.status==="approved"&&c.meta&&c.meta.validityDays&&en.at&&
     Date.now()>en.at+c.meta.validityDays*86400000){
    curCourse=c;showScreen("detail");
    return toast("⏰ Is course ki validity khatm ho gayi hai — dobara enroll karke padhai jaari rakho");
  }
  curCourse=c;curLesson=idx;saveLastWatched(cid,idx);showScreen("learn");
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
// ---------- APNA VIDEO PLAYER (v1.5) ----------
// Upload kiye video ke liye poora apna player; YouTube video ke liye
// YouTube IFrame API par apne controls ka overlay (controls=0), taaki
// look apne app jaisa rahe. (YouTube ka chhota logo poori tarah hatana
// mumkin nahi — jitna saaf ho sakta hai utna kiya hai.)
let tcp={kind:null,yt:null,el:null,timer:null,hideTimer:null,ready:false,playing:false,seeking:false};
let tcpSpeed=parseFloat(localStorage.getItem("tc_speed")||"1")||1;
let ytApiState=0, ytApiQueue=[];
function loadYtApi(cb){
  if(window.YT&&window.YT.Player)return cb();
  ytApiQueue.push(cb);
  if(ytApiState)return;
  ytApiState=1;
  const prev=window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady=()=>{
    if(prev)try{prev();}catch(e){}
    const q=ytApiQueue;ytApiQueue=[];q.forEach(f=>{try{f();}catch(e){}});
  };
  const tag=document.createElement("script");
  tag.src="https://www.youtube.com/iframe_api";
  document.head.appendChild(tag);
}
function fmtDur(sec){
  sec=Math.max(0,Math.floor(sec||0));
  const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),x=sec%60;
  const mm=h?String(m).padStart(2,"0"):String(m),ss=String(x).padStart(2,"0");
  return h?`${h}:${mm}:${ss}`:`${mm}:${ss}`;
}
function playerShellHtml(l){
  return `<div class="tc-player" id="tcPlayer">
    <div class="tcp-stage" id="tcpStage"></div>
    <div class="tcp-shield" id="tcpShield" onclick="tcpTap()"></div>
    <div class="tcp-top" id="tcpTop"><span class="tcp-title">${esc(l.t)}</span>
      <span class="tcp-brand">🎓 Taleem Classes</span></div>
    <div class="tcp-spinner" id="tcpSpinner"><span></span></div>
    <button class="tcp-bigplay" id="tcpBigPlay" onclick="tcpToggle()" aria-label="Play">▶</button>
    <div class="tcp-ended hidden" id="tcpEnded">
      <b>✅ Video pura ho gaya</b>
      <div class="flex" style="width:100%;max-width:340px">
        <button class="btn btn-ghost btn-sm" onclick="tcpReplay()">↩️ Dobara Dekho</button>
        <button class="btn btn-mint btn-sm" id="tcpNextBtn" onclick="tcpNext()">⏭️ Agla Video</button>
      </div>
    </div>
    <div class="tcp-controls" id="tcpControls">
      <div class="tcp-seekrow">
        <span id="tcpCur">0:00</span>
        <input type="range" id="tcpSeek" min="0" max="1000" value="0" step="1"
          oninput="tcpSeekInput(this.value)" onchange="tcpSeekCommit(this.value)">
        <span id="tcpDur">0:00</span>
      </div>
      <div class="tcp-btnrow">
        <button class="tcp-btn" onclick="tcpSkip(-10)" title="10 second peeche">⏪<small>10</small></button>
        <button class="tcp-btn main" id="tcpPlayBtn" onclick="tcpToggle()" title="Play/Pause">▶</button>
        <button class="tcp-btn" onclick="tcpSkip(10)" title="10 second aage">⏩<small>10</small></button>
        <button class="tcp-btn" id="tcpNextBtn2" onclick="tcpNext()" title="Agla video">⏭️</button>
        <span class="tcp-spacer"></span>
        <span class="tcp-speedwrap">
          <button class="tcp-btn speed" id="tcpSpeedBtn" onclick="tcpSpeedMenu(event)">${tcpSpeed}x</button>
          <span class="tcp-speedmenu hidden" id="tcpSpeedMenu">
            ${[0.5,0.75,1,1.25,1.5,2].map(v=>`<button class="${v===tcpSpeed?'on':''}" onclick="tcpSetSpeed(${v})">${v}x${v===1?" (Normal)":""}</button>`).join("")}
          </span>
        </span>
        <button class="tcp-btn" onclick="tcpFullscreen()" title="Fullscreen">⛶</button>
      </div>
    </div>
  </div>`;
}
function tcpSetPlayingUI(playing){
  tcp.playing=playing;
  const bp=$("#tcpBigPlay"),pb=$("#tcpPlayBtn");
  if(bp)bp.classList.toggle("hidden",playing);
  if(pb)pb.textContent=playing?"⏸":"▶";
  if(playing)tcpShowControls(true);else tcpShowControls(false);
}
function tcpShowControls(autoHide){
  const p=$("#tcPlayer");if(!p)return;
  p.classList.remove("controls-hidden");
  clearTimeout(tcp.hideTimer);
  if(autoHide)tcp.hideTimer=setTimeout(()=>{
    const pp=$("#tcPlayer");
    if(pp&&tcp.playing)pp.classList.add("controls-hidden");
  },3000);
}
function tcpTap(){
  const p=$("#tcPlayer");if(!p)return;
  if(p.classList.contains("controls-hidden")){tcpShowControls(true);return;}
  tcpToggle();
}
function tcpToggle(){
  if(tcp.kind==="yt"&&tcp.yt&&tcp.ready){
    if(tcp.playing)tcp.yt.pauseVideo();else tcp.yt.playVideo();
  }else if(tcp.kind==="html5"&&tcp.el){
    if(tcp.el.paused){const pr=tcp.el.play();if(pr&&pr.catch)pr.catch(()=>{});}else tcp.el.pause();
  }
  tcpShowControls(true);
}
function tcpCurTime(){
  try{
    if(tcp.kind==="yt"&&tcp.yt&&tcp.ready)return tcp.yt.getCurrentTime()||0;
    if(tcp.kind==="html5"&&tcp.el)return tcp.el.currentTime||0;
  }catch(e){}
  return 0;
}
function tcpDuration(){
  try{
    if(tcp.kind==="yt"&&tcp.yt&&tcp.ready)return tcp.yt.getDuration()||0;
    if(tcp.kind==="html5"&&tcp.el)return tcp.el.duration||0;
  }catch(e){}
  return 0;
}
function tcpSeekTo(sec){
  sec=Math.max(0,sec);
  try{
    if(tcp.kind==="yt"&&tcp.yt&&tcp.ready)tcp.yt.seekTo(sec,true);
    else if(tcp.kind==="html5"&&tcp.el)tcp.el.currentTime=sec;
  }catch(e){}
  tcpPaintTime(sec);
}
function tcpSkip(d){tcpSeekTo(tcpCurTime()+d);tcpShowControls(true);}
function tcpSeekInput(v){
  tcp.seeking=true;
  const d=tcpDuration();if(d)tcpPaintTime(d*v/1000,true);
}
function tcpSeekCommit(v){
  const d=tcpDuration();tcp.seeking=false;
  if(d)tcpSeekTo(d*v/1000);
  tcpShowControls(true);
}
let tcpLastSave=0;
function tcpPaintTime(cur,fromSeek){
  const d=tcpDuration();
  // Video kahan chhoda tha, yaad rakho (sirf lesson video, live nahi)
  if(curScreen==="learn"&&curCourse&&cur>5&&d&&cur<d-10&&Date.now()-tcpLastSave>5000){
    tcpLastSave=Date.now();
    try{localStorage.setItem("tc_vpos_"+curCourse.id+"_"+curLesson,String(Math.floor(cur)));}catch(e){}
  }
  const curEl=$("#tcpCur"),durEl=$("#tcpDur"),seek=$("#tcpSeek");
  if(curEl)curEl.textContent=fmtDur(cur);
  if(durEl)durEl.textContent=fmtDur(d);
  if(seek&&d&&!tcp.seeking){
    seek.value=Math.round(cur/d*1000);
    seek.style.background=`linear-gradient(90deg,var(--mint) ${cur/d*100}%,rgba(255,255,255,.35) ${cur/d*100}%)`;
  }else if(seek&&d&&fromSeek){
    seek.style.background=`linear-gradient(90deg,var(--mint) ${cur/d*100}%,rgba(255,255,255,.35) ${cur/d*100}%)`;
  }
}
function tcpSpeedMenu(e){
  if(e)e.stopPropagation();
  const m=$("#tcpSpeedMenu");if(m)m.classList.toggle("hidden");
  tcpShowControls(false);
}
function tcpSetSpeed(v){
  tcpSpeed=v;localStorage.setItem("tc_speed",String(v));
  try{
    if(tcp.kind==="yt"&&tcp.yt&&tcp.ready)tcp.yt.setPlaybackRate(v);
    if(tcp.kind==="html5"&&tcp.el)tcp.el.playbackRate=v;
  }catch(e){}
  const b=$("#tcpSpeedBtn");if(b)b.textContent=v+"x";
  const m=$("#tcpSpeedMenu");
  if(m){m.classList.add("hidden");
    [...m.querySelectorAll("button")].forEach((x,i)=>x.classList.toggle("on",[0.5,0.75,1,1.25,1.5,2][i]===v));}
  toast("⏩ Speed: "+v+"x");
  tcpShowControls(true);
}
function tcpFullscreen(){
  const p=$("#tcPlayer");if(!p)return;
  try{
    if(document.fullscreenElement)document.exitFullscreen();
    else if(p.requestFullscreen)p.requestFullscreen();
    else if(p.webkitRequestFullscreen)p.webkitRequestFullscreen();
    else if(tcp.el&&tcp.el.webkitEnterFullscreen)tcp.el.webkitEnterFullscreen();
  }catch(e){}
  tcpShowControls(true);
}
function folderItemsOf(c,l){
  const name=folderOfLesson(l);
  const f=courseFolders(c).find(x=>x.name===name);
  return f?f.items:(c.lessons||[]).map((x,i)=>[x,i]);
}
function nextLessonIdx(c){
  const l=c.lessons[curLesson];if(!l)return -1;
  const items=folderItemsOf(c,l);
  const pos=items.findIndex(([,i])=>i===curLesson);
  if(pos>=0&&pos<items.length-1)return items[pos+1][1];
  return -1;
}
function tcpNext(){
  if(curScreen==="livewatch")return;
  const c=curCourse;if(!c)return;
  const n=nextLessonIdx(c);
  if(n<0)return toast("📁 Is folder ka ye aakhri video hai");
  const nl=c.lessons[n];
  if(!(isEnrolled(c.id)||nl.demo))return toast("🔒 Agla lesson band hai — pehle enroll karo");
  curLesson=n;renderLearn();
  $("#screens").scrollTop=0;
}
function tcpReplay(){
  const e=$("#tcpEnded");if(e)e.classList.add("hidden");
  tcpSeekTo(0);
  if(tcp.kind==="yt"&&tcp.yt)tcp.yt.playVideo();
  if(tcp.kind==="html5"&&tcp.el){const pr=tcp.el.play();if(pr&&pr.catch)pr.catch(()=>{});}
}
function tcpEnded(){
  tcpSetPlayingUI(false);
  const e=$("#tcpEnded");if(e)e.classList.remove("hidden");
  const nb=$("#tcpNextBtn");
  if(nb&&curCourse)nb.style.display=nextLessonIdx(curCourse)>=0?"":"none";
  tcpShowControls(false);
}
function teardownPlayer(){
  clearInterval(tcp.timer);clearTimeout(tcp.hideTimer);
  try{if(tcp.yt&&tcp.yt.destroy)tcp.yt.destroy();}catch(e){}
  try{if(tcp.el){tcp.el.pause();tcp.el.removeAttribute("src");tcp.el.load();}}catch(e){}
  tcp={kind:null,yt:null,el:null,timer:null,hideTimer:null,ready:false,playing:false,seeking:false};
}
function initHtml5Player(src){
  const stage=$("#tcpStage");if(!stage)return;
  tcp.kind="html5";tcp.ready=false;
  stage.innerHTML=`<video id="tcpVideo" src="${esc(src)}" playsinline preload="auto"></video>`;
  const v=$("#tcpVideo");tcp.el=v;
  v.playbackRate=tcpSpeed;
  const spin=$("#tcpSpinner");
  v.addEventListener("loadedmetadata",()=>{tcp.ready=true;if(spin)spin.classList.add("hidden");
    const saved=curScreen==="learn"&&curCourse?parseFloat(localStorage.getItem("tc_vpos_"+curCourse.id+"_"+curLesson)||"0"):0;
    if(saved>10&&saved<v.duration-10){v.currentTime=saved;toast("▶️ Video wahi se jaari hai jahan chhoda tha");}
    tcpPaintTime(v.currentTime||0);});
  v.addEventListener("waiting",()=>{if(spin)spin.classList.remove("hidden");});
  v.addEventListener("playing",()=>{if(spin)spin.classList.add("hidden");tcpSetPlayingUI(true);});
  v.addEventListener("pause",()=>{if(!v.ended)tcpSetPlayingUI(false);});
  v.addEventListener("ended",tcpEnded);
  v.addEventListener("timeupdate",()=>tcpPaintTime(v.currentTime));
  const pr=v.play();if(pr&&pr.catch)pr.catch(()=>{if(spin)spin.classList.add("hidden");tcpSetPlayingUI(false);});
}
function initYtPlayer(l){
  const stage=$("#tcpStage");if(!stage)return;
  tcp.kind="yt";tcp.ready=false;
  stage.innerHTML=`<div id="tcpYt"></div>`;
  loadYtApi(()=>{
    if((curScreen!=="learn"&&curScreen!=="livewatch")||!$("#tcpYt"))return;
    const vars={controls:0,modestbranding:1,rel:0,playsinline:1,fs:0,disablekb:1,
      iv_load_policy:3,autoplay:1,origin:location.origin};
    if(l.playlist&&!l.video){vars.listType="playlist";vars.list=l.playlist;}
    tcp.yt=new YT.Player("tcpYt",{
      videoId:l.video||undefined,
      playerVars:vars,
      events:{
        onReady:e=>{
          tcp.ready=true;
          const spin=$("#tcpSpinner");if(spin)spin.classList.add("hidden");
          try{e.target.setPlaybackRate(tcpSpeed);}catch(err){}
          const saved=curScreen==="learn"&&curCourse?parseFloat(localStorage.getItem("tc_vpos_"+curCourse.id+"_"+curLesson)||"0"):0;
          if(saved>10){try{e.target.seekTo(saved,true);toast("▶️ Video wahi se jaari hai jahan chhoda tha");}catch(err){}}
          tcpPaintTime(saved>10?saved:0);
          e.target.playVideo();
        },
        onStateChange:e=>{
          const spin=$("#tcpSpinner");
          if(e.data===YT.PlayerState.PLAYING){if(spin)spin.classList.add("hidden");tcpSetPlayingUI(true);}
          else if(e.data===YT.PlayerState.PAUSED)tcpSetPlayingUI(false);
          else if(e.data===YT.PlayerState.BUFFERING){if(spin)spin.classList.remove("hidden");}
          else if(e.data===YT.PlayerState.ENDED)tcpEnded();
          else if(e.data===YT.PlayerState.CUED){if(spin)spin.classList.add("hidden");tcpSetPlayingUI(false);}
        },
        onError:()=>{
          const spin=$("#tcpSpinner");if(spin)spin.classList.add("hidden");
          toast("⚠️ Video chal nahi paya — internet check karke dobara kholo");
        }
      }});
    clearInterval(tcp.timer);
    tcp.timer=setInterval(()=>{if(tcp.kind==="yt"&&tcp.ready&&!tcp.seeking)tcpPaintTime(tcpCurTime());},400);
  });
}
function classPdfHtml(l){
  if(!l||!l.classPdfUrl)return "";
  return `<div class="class-pdf">
    <div class="sec-head" style="margin-top:18px"><h3>📄 Is Class ka PDF Notes</h3></div>
    ${pdfPreviewHtml(l.classPdfName||((l.t||"Class")+" — PDF Notes"),l.classPdfUrl,curCourse?curCourse.title:"Course")}
    <button class="btn btn-ghost mt" onclick="downloadAndRecord('${esc((l.t||"Class PDF").replace(/'/g,""))}','${esc(l.classPdfUrl)}','${esc(curCourse?curCourse.title:"Course")}','pdf')">⬇️ PDF Download Karo</button>
  </div>`;
}
function renderLearn(){
  if(curCourse)curCourse=courseById(curCourse.id)||curCourse;
  const c=curCourse;if(!c)return showScreen("home",false);
  if(curLesson>=c.lessons.length)curLesson=0;
  const l=c.lessons[curLesson]||c.lessons[0];
  const doneKey=me?me.mobile+":"+c.id:"";
  const done=DB.progress[doneKey]||[];
  teardownPlayer();
  clearObjUrls();
  const isVideo=l&&(l.video||l.playlist||l.kind==="upload-video");
  let player="";
  if(isVideo)player=playerShellHtml(l);
  else if(l&&l.kind==="upload-pdf"&&l.fileUrl)player=pdfPreviewHtml(l.t,l.fileUrl,c.title)+
    `<button class="btn btn-ghost mt mb" onclick="downloadAndRecord('${esc((l.t||"PDF").replace(/'/g,""))}','${esc(l.fileUrl)}','${esc(c.title)}','pdf')">⬇️ PDF Download Karo</button>`;
  else if(l&&l.kind==="upload-pdf")player=`<div id="upPdfBox"><div class="empty">⏳ PDF load ho raha hai...</div></div>`;
  else if(l&&l.kind==="pdf-url")player=pdfPreviewHtml(l.t,l.pdfUrl,c.title)+
    `<button class="btn btn-ghost mt mb" onclick="downloadAndRecord('${esc((l.t||"PDF").replace(/'/g,""))}','${esc(l.pdfUrl)}','${esc(c.title)}','pdf')">⬇️ PDF Download Karo</button>`;
  else if(l&&l.kind==="text")player=`<div class="row-card"><b>📝 ${esc(l.t)}</b><p class="meta mt" style="white-space:pre-line;font-size:15px;color:var(--ink);line-height:1.6">${esc(l.notes||"Is lesson ke notes jald aayenge.")}</p></div>`;
  else if(!l)player=`<div class="empty"><span class="big">📚</span>Is course me abhi koi lesson nahi hai.</div>`;
  else if(c.type==="info")player=`<div class="info-box">ℹ️ <b>Jankari course:</b> is source ka video app ke andar embed nahi hota. Neeche button se official portal app ke andar hi khulega — bahar browser me nahi jayega.</div>
    ${c.url?`<button class="btn btn-primary mb" onclick="location.href='${esc(c.url)}'">🌐 Official Portal Kholo (app ke andar)</button>`:""}`;
  const folderName=l?folderOfLesson(l):GENERAL_FOLDER;
  const items=l?folderItemsOf(c,l):[];
  const pos=items.findIndex(([,i])=>i===curLesson);
  $("#screen-learn").innerHTML=`
  ${!isEnrolled(c.id)&&l&&l.demo?`<div class="info-box" style="margin-top:0">🎬 Ye <b>Demo lesson</b> hai — poora course lene ke liye enroll karo. <button style="color:var(--mint2);font-weight:800" onclick="showScreen('detail')">Course dekho ›</button></div>`:""}
  ${player}
  <h1 class="title" style="font-size:18px">${esc(l?l.t:"")}</h1>
  <div class="meta">📁 ${esc(folderName)} • ${esc(c.title)} • ${esc(c.src||"Taleem Classes")}${pos>=0?` • Video ${pos+1}/${items.length}`:""}</div>
  <div class="progress"><span style="width:${progressPct(c.id)}%"></span></div>
  <div class="meta">${progressPct(c.id)}% course pura • ${done.length}/${c.lessons.length} lesson ho gaye</div>
  <div class="flex mt">
    <button class="btn btn-ghost btn-sm" onclick="toggleBookmarkLesson(this)">${isBookmarked("lesson",c.id,curLesson)?"🔖 Saved hai":"🔖 Bookmark Karo"}</button>
    ${l&&l.kind==="upload-video"&&l.fileUrl?`<button class="btn btn-ghost btn-sm" onclick="downloadAndRecord('${esc((l.t||"Video").replace(/'/g,""))}','${esc(l.fileUrl)}','${esc(c.title)}','video')">⬇️ Video Download</button>`:""}
    <button class="btn btn-ghost btn-sm" onclick="doubtContext={courseId:'${c.id}',lessonTitle:'${esc((l?l.t:"").replace(/'/g,""))}'};showScreen('doubts')">❓ Doubt Poochho</button>
  </div>
  ${classPdfHtml(l)}
  ${l&&l.notes?`<div class="row-card mt"><b>📝 Notes</b><p class="meta mt" style="white-space:pre-line;font-size:14px;color:var(--ink)">${esc(l.notes)}</p></div>`:""}
  ${c.quiz&&c.quiz.length?`<button class="btn btn-ghost mt" onclick="startQuiz('${c.id}')">📝 Is Course ka Test Do</button>`:""}
  <div class="sec-head"><h3>📁 ${esc(folderName)} — ${pos>=0&&pos<items.length-1?"Agle Video":"Saare Video"}</h3></div>
  ${items.map(([x,i])=>lessonRow(c,x,i)).join("")}`;
  if(isVideo){
    if(l.video||l.playlist)initYtPlayer(l);
    else if(l.fileUrl)initHtml5Player(l.fileUrl);
    else fillUpload(l);
    const nb2=$("#tcpNextBtn2");
    if(nb2)nb2.style.opacity=nextLessonIdx(c)>=0?"1":".35";
  }
  // Progress apne aap gina jata hai — lesson khulte hi pura mark ho jata hai,
  // alag se "Pura ho gaya" button dabane ki zaroorat nahi.
  autoMarkDone(c);
}
function autoMarkDone(c){
  if(!me||!me.mobile||!isEnrolled(c.id)||!c.lessons[curLesson])return;
  const k=me.mobile+":"+c.id;
  DB.progress[k]=DB.progress[k]||[];
  if(DB.progress[k].includes(curLesson))return;
  DB.progress[k].push(curLesson);
  saveDB();pushProgress(me.mobile,c.id);
  if(progressPct(c.id)===100)setTimeout(()=>toast("🏆 Badhai ho! Poora course pura ho gaya!"),400);
}
function lessonKindLabel(l){
  return {"upload-video":"🎬 Upload ki hui Video","upload-pdf":"📄 PDF Notes","pdf-url":"📄 PDF Notes (link)","text":"Notes / Jankari"}[l.kind]||"🎬 Video";
}
async function fillUpload(l){
  try{
    const rec=await idbGet(l.fileId);
    if(l.kind==="upload-video"){
      if(rec)initHtml5Player(blobUrl(rec.blob));
      else{const stage=$("#tcpStage");
        if(stage)stage.innerHTML=`<div class="empty" style="color:#fff">⚠️ Video file is phone me nahi mili.</div>`;
        const spin=$("#tcpSpinner");if(spin)spin.classList.add("hidden");}
    }else{
      const box=$("#upPdfBox");if(!box)return;
      if(!rec){box.innerHTML=`<div class="empty">⚠️ PDF file is phone me nahi mili.</div>`;return;}
      const u=blobUrl(rec.blob);
      box.innerHTML=pdfPreviewHtml(l.t,u,curCourse?curCourse.title:"Course")+
      `<a class="btn btn-ghost mt mb" href="${u}" download="${esc(l.fileName||"notes.pdf")}">⬇️ PDF Download Karo</a>`;
    }
  }catch(e){toast("⚠️ File khul nahi payi");}
}

// ---------- QUIZ ----------
let quizState=null;
function startQuiz(cid){
  const c=courseById(cid);
  if(!c.quiz||!c.quiz.length)return toast("Is course me abhi test nahi hai");
  if(!isEnrolled(cid)&&!c.free){curCourse=c;showScreen("detail");return toast("🔒 Pehle enroll karo, phir is course ka test khulega");}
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
    let saved=null;
    try{saved=JSON.parse(localStorage.getItem("tc_mock_resume")||"null");}catch(e){}
    if(saved&&saved.cid===cid&&saved.idx===idx&&saved.answers&&saved.answers.length===m.questions.length&&saved.left>0){
      mockState={...saved,submitted:false};
      toast("▶️ Adhoora mock test wahi se jaari hai jahan chhoda tha");
    }else{
      mockState={cid,idx,i:0,answers:new Array(m.questions.length).fill(-1),
        marked:new Array(m.questions.length).fill(false),visited:[0],
        left:(m.timeMin||30)*60,submitted:false};
    }
    saveMockResume();
    showScreen("mock");
    renderMock();
    stopMockTimer();
    mockTimer=setInterval(()=>{
      if(!mockState||mockState.submitted)return stopMockTimer();
      mockState.left--;
      if(mockState.left%10===0)saveMockResume();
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
    <button class="btn btn-ghost" onclick="mockClear()">🧹 Jawab Saaf</button>
    <button class="btn btn-ghost" onclick="mockNav(1)" ${mockState.i+1>=m.questions.length?"disabled style='opacity:.45'":""}>Agla ›</button>
  </div>
  <div class="sec-head"><h3>🗂️ Sawal Palette</h3></div>
  <div class="palette">${m.questions.map((_,i)=>`<button class="pal-btn ${mockState.marked[i]?'mark':mockState.answers[i]!==-1?'ans':(mockState.visited||[]).includes(i)?'visited':''} ${i===mockState.i?'cur':''}" onclick="mockState.i=${i};mockState.visited=mockState.visited||[];if(!mockState.visited.includes(${i}))mockState.visited.push(${i});saveMockResume();renderMock()">${i+1}</button>`).join("")}</div>
  <div class="pal-legend">
    <span><i style="background:var(--green)"></i>Jawab diya</span>
    <span><i style="background:#7c3aed"></i>Mark kiya</span>
    <span><i style="background:#fff;border:2px solid var(--line)"></i>Chhoda hua</span>
  </div>
  <button class="btn btn-primary mt" onclick="submitMock(false)">✅ Test Submit Karo</button>`;
}
function saveMockResume(){
  try{
    if(mockState&&!mockState.submitted)
      localStorage.setItem("tc_mock_resume",JSON.stringify({cid:mockState.cid,idx:mockState.idx,
        i:mockState.i,answers:mockState.answers,marked:mockState.marked,
        visited:mockState.visited||[],left:mockState.left}));
  }catch(e){}
}
function mockPick(i){mockState.answers[mockState.i]=i;saveMockResume();renderMock();}
function mockClear(){mockState.answers[mockState.i]=-1;saveMockResume();renderMock();}
function mockMark(){mockState.marked[mockState.i]=!mockState.marked[mockState.i];saveMockResume();renderMock();}
function mockNav(d){
  const m=courseById(mockState.cid).lessons[mockState.idx];
  mockState.i=Math.max(0,Math.min(m.questions.length-1,mockState.i+d));
  mockState.visited=mockState.visited||[];
  if(!mockState.visited.includes(mockState.i))mockState.visited.push(mockState.i);
  saveMockResume();renderMock();
}
function submitMock(auto){
  if(!mockState||mockState.submitted)return;
  const c=courseById(mockState.cid),m=c.lessons[mockState.idx];
  const skipped=mockState.answers.filter(a=>a===-1).length;
  if(!auto&&skipped&&!confirm(`${skipped} sawal chhode hue hain. Phir bhi submit kar dein?`))return;
  mockState.submitted=true;stopMockTimer();
  try{localStorage.removeItem("tc_mock_resume");}catch(e){}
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
    <div class="dstat"><b style="color:var(--green2)">✅ ${r.correct}</b><span>Sahi</span></div>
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
  if(!me){
    $("#screen-daily").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>🔥 Daily Practice</h3></div>
    <div class="empty"><span class="big">🔥</span><b style="color:var(--ink)">Roz ke sawal, roz ke points!</b><br>Daily practice ke liye pehle login karo — tumhara score aur streak save rahega.</div>
    <button class="btn btn-primary" onclick="ensureLogin(()=>renderDaily())">🔐 Login karke Practice Karo</button>`;
    return;
  }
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
  <button class="menu-item" onclick="showScreen('live')"><span class="mi">🔴</span>Live Classes<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('doubts')"><span class="mi">❓</span>Mere Doubts<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('affairs')"><span class="mi">📰</span>Current Affairs<span class="arr">›</span></button>
  <button class="menu-item" onclick="libCat='Sab';showScreen('library')"><span class="mi">📖</span>E-Books / Study Material<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('downloads')"><span class="mi">⬇️</span>Mere Downloads<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('bookmarks')"><span class="mi">🔖</span>Mere Bookmarks<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('teachers')"><span class="mi">👨‍🏫</span>Hamare Teachers<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('jobs')"><span class="mi">💼</span>Job Alerts<span class="arr">›</span></button>
  <button class="menu-item" onclick="showScreen('announce')"><span class="mi">📢</span>Announcements<span class="arr">›</span></button>
  ${me?`<button class="menu-item" onclick="showTestHistory()"><span class="mi">📊</span>Meri Test History aur Analysis<span class="arr">›</span></button>
  <button class="menu-item" onclick="editProfile()"><span class="mi">✏️</span>Profile Edit Karo<span class="arr">›</span></button>
  <button class="menu-item" onclick="downloadCertificate()"><span class="mi">🏆</span>Course Certificate<span class="arr">›</span></button>`:""}
  <button class="menu-item" onclick="toggleDarkMode()"><span class="mi">🌙</span>Dark Mode<span class="arr">${localStorage.getItem("tc_dark")==="1"?"ON ›":"OFF ›"}</span></button>
  ${DB.settings.support?`<button class="menu-item" onclick="location.href='https://wa.me/91${esc(DB.settings.support.replace(/\D/g,'').slice(-10))}'"><span class="mi">💬</span>Madad (WhatsApp)<span class="arr">›</span></button>`:""}
  <button class="menu-item" onclick="adminGate()"><span class="mi">👨‍💼</span>Admin Panel<span class="arr">🔒 ›</span></button>
  ${me?`<button class="menu-item" onclick="authLogout()"><span class="mi">🚪</span>Logout<span class="arr">›</span></button>`:""}
  <p class="meta" style="text-align:center;margin-top:18px">Taleem Classes v1.8</p>`;
}
let announceTab="announce";
function renderAnnounce(){
  try{localStorage.setItem("tc_bell_seen",String(bellCount()));}catch(e){}
  updateBell();
  const jobs=sortedJobs();
  $("#screen-announce").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>🔔 Suchna</h3></div>
  <div class="tabs">
    <button class="${announceTab==='announce'?'on':''}" onclick="announceTab='announce';renderAnnounce()">📢 Announcements</button>
    <button class="${announceTab==='jobs'?'on':''}" onclick="announceTab='jobs';renderAnnounce()">💼 Job Alerts${jobs.length?" ("+jobs.length+")":""}</button>
  </div>`+
  (announceTab==="jobs"
    ?(jobs.length?jobs.map(jobCard).join("")
      :`<div class="empty"><span class="big">💼</span>Abhi koi job alert nahi hai.</div>`)
    :(DB.announcements.length?DB.announcements.map(a=>`<div class="row-card"><b>${esc(a.title)}</b>
      <p class="meta mt" style="color:var(--ink)">${esc(a.body)}</p>
      <div class="meta mt">${new Date(a.at).toLocaleDateString("hi-IN")}</div></div>`).join("")
      :`<div class="empty"><span class="big">📢</span>Abhi koi announcement nahi hai.</div>`));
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
    ${pendingDoubts().length?`<div class="info-box mt">❓ <b>${pendingDoubts().length} student doubt</b> ke jawab baki hain. "Doubts" tab me jawab do.</div>`:""}
    ${(()=>{const lv=sortedLive().filter(x=>liveStatus(x)==="live");
      return lv.length?`<div class="info-box mt">🔴 <b>${lv.length} class abhi LIVE hai</b> — ${esc(lv[0].title)}</div>`:"";})()}
    <div class="info-box">${SB_ON?(sbLastOk?"☁️ <b>Server se juda hai</b> — jo upload/add karoge wo sab students tak pahunchega.":"☁️ Server se judne ki koshish ho rahi hai — internet check karo. Abhi phone me saved data dikh raha hai."):"⚠️ Server juda nahi hai — data isi phone me hai."}</div>
    ${!DB.settings.upiId?`<div class="info-box">⚠️ <b>UPI ID abhi bhari nahi hai</b> — paid course ka payment nahi chalega. Settings me jaakar UPI ID aur support number bharo.</div>`:""}`;
  else if(adminTab==="courses")body=`
    <button class="btn btn-mint mb" onclick="courseForm()">➕ Naya Course Add Karo</button>
    ${!DB.courses.some(c=>!isTestSeries(c))?`<div class="empty"><span class="big">📚</span>Abhi koi course nahi hai.<br>Upar wale button se apna pehla course add karo.</div>`:""}
    ${DB.courses.filter(c=>!isTestSeries(c)).map(c=>`<div class="row-card"><b>${c.emoji||"📚"} ${esc(c.title)}</b>
      <div class="meta">${esc(c.cat)} • ${c.free?"FREE":inr(finalPrice(c))} • ${c.lessons.length} lesson ${c.type==="info"?"• ℹ️ Jankari":""} • 👥 ${studentsCount(c)} students</div>
      <div class="flex mt"><button class="btn btn-ghost btn-sm" onclick="courseForm('${c.id}')">✏️ Edit</button>
      <button class="btn btn-ghost btn-sm" onclick="lessonForm('${c.id}')">➕ Lesson</button>
      <button class="btn btn-ghost btn-sm" onclick="foldersManager('${c.id}')">📁 Folders (${courseFolders(c).length})</button>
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
      <button class="btn btn-ghost btn-sm" onclick="dailyQForm('${key}',${i})" title="Sawal edit karo">✏️</button>
      <button class="btn btn-danger btn-sm" onclick="delDailyQ('${key}',${i})">🗑️</button></div>`).join("")||'<p class="meta">Is date par abhi koi sawal nahi hai.</p>'}
    <button class="btn btn-mint mt" onclick="dailyQForm('${key}')">➕ Is Date par Sawal Jodo</button>
    ${dates.length?`<div class="sec-head"><h3>📅 Pichhli Dates</h3></div>
    ${dates.map(d=>`<button class="menu-item" onclick="adminDailyDate='${d}';renderAdmin()"><span class="mi">📅</span>${d} — ${dailyQuestions(d).length} sawal<span class="arr">›</span></button>`).join("")}`:""}`;
  }
  else if(adminTab==="live")body=`
    <button class="btn btn-mint mb" onclick="liveForm()">➕ Live Class Schedule Karo</button>
    ${!lmsArr("liveClasses").length?`<div class="empty"><span class="big">🔴</span>Abhi koi live class nahi hai.<br>Upar wale button se pehli live class schedule karo.</div>`:""}
    ${sortedLive().map(lc=>`<div class="row-card"><b>${esc(lc.title)}</b> ${liveBadge(lc)}
      <div class="meta">🗓️ ${fmtDT(lc.startAt)} • ⏱️ ${lc.durationMin||60} minute${lc.courseId&&courseById(lc.courseId)?` • 📚 ${esc(courseById(lc.courseId).title)}`:""}</div>
      <div class="flex mt"><button class="btn btn-ghost btn-sm" onclick="liveForm('${lc.id}')">✏️ Edit</button>
      <button class="btn btn-danger btn-sm" onclick="delLive('${lc.id}')">🗑️</button></div></div>`).join("")}`;
  else if(adminTab==="doubts"){
    const all=lmsArr("doubts").filter(d=>!d.deleted).sort((a,b)=>b.at-a.at);
    const pend=all.filter(d=>!d.answer), done=all.filter(d=>d.answer);
    body=`
    <div class="info-box" style="margin-top:0">❓ <b>Students ke Doubts</b> — ${pend.length} jawab baki hai, ${done.length} ke jawab ja chuke hain.</div>
    ${pend.length?`<div class="sec-head"><h3>⏳ Jawab Baki Hai (${pend.length})</h3></div>${pend.map(d=>doubtCard(d,true)).join("")}`:""}
    ${done.length?`<div class="sec-head"><h3>✅ Jawab Ja Chuka Hai (${done.length})</h3></div>${done.map(d=>doubtCard(d,true)).join("")}`:""}
    ${!all.length?`<div class="empty"><span class="big">❓</span>Abhi kisi student ne doubt nahi poochha hai.</div>`:""}`;
  }
  else if(adminTab==="library")body=`
    <button class="btn btn-mint mb" onclick="ebookForm()">➕ E-Book / PDF Jodo</button>
    <div class="info-box" style="margin-top:0">📖 <b>Library</b> — E-Book, Notes aur Previous Year Papers yahan dalo. Student Library section me padhega aur download karega.</div>
    ${!lmsArr("ebooks").length?`<div class="empty"><span class="big">📖</span>Abhi library khaali hai.</div>`:""}
    ${lmsArr("ebooks").map(b=>`<div class="row-card"><b>📖 ${esc(b.title)}</b>
      <div class="meta">📂 ${esc(b.cat||"Study Material")}${b.fileName?` • ${esc(b.fileName)}`:""}</div>
      <div class="flex mt"><button class="btn btn-ghost btn-sm" onclick="ebookForm('${b.id}')">✏️ Edit</button>
      <button class="btn btn-danger btn-sm" onclick="delEbook('${b.id}')">🗑️</button></div></div>`).join("")}`;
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
    <button class="menu-item" onclick="affairForm()"><span class="mi">📰</span>Current Affairs Posts (${lmsArr("currentAffairs").length})<span class="arr">›</span></button>
    <button class="menu-item" onclick="jobForm()"><span class="mi">💼</span>Job Alerts (${lmsArr("jobAlerts").length})<span class="arr">›</span></button>
    <button class="menu-item" onclick="teacherForm()"><span class="mi">👨‍🏫</span>Teachers (${lmsArr("teachers").length})<span class="arr">›</span></button>
    <button class="menu-item" onclick="settingsForm()"><span class="mi">⚙️</span>Settings — UPI ID, Support, PIN<span class="arr">›</span></button>
    <button class="menu-item" onclick="adminUnlocked=false;toast('Admin panel band ho gaya 🔒');showScreen('profile')"><span class="mi">🔒</span>Admin Panel Band Karo<span class="arr">›</span></button>`;
  $("#screen-admin").innerHTML=`
  <div class="sec-head" style="margin-top:2px"><h3>👨‍💼 Admin Panel</h3><span class="pill ok">PIN se surakshit 🔒</span></div>
  <div class="tabs scroll">${[["dash","📊 Dash"],["courses","📚 Course"],["tests","📝 Tests"],["daily","🔥 Daily"],["live","🔴 Live"],["doubts","❓ Doubts"+(pendingDoubts().length?" ("+pendingDoubts().length+")":"")],["library","📖 Library"],["payments","💳 Payment"+(pending.length?" ("+pending.length+")":"")],["students","👥 Students ("+allStudents().length+")"],["more","⚙️ Aur"]].map(([k,l])=>`<button class="${adminTab===k?'on':''}" onclick="adminTab='${k}';renderAdmin()">${l}</button>`).join("")}</div>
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
    deleteFromStorage([c.thumb,...(c.lessons||[]).flatMap(l=>[l.fileUrl,l.classPdfUrl])]);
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
  <div><label>📅 Validity Kitne Din (0 = hamesha)</label>
  <input id="cfValidityDays" type="number" min="0" value="${meta.validityDays||0}"></div></div>
  <div class="flex"><div><label>👥 Students Count (shuruaati)</label>
  <input id="cfStudents" type="number" min="0" value="${meta.studentsBase||0}"></div></div>
  <label>👨‍🏫 Course Teacher (optional)</label>
  <select id="cfTeacher"><option value="">— Teacher nahi chuna —</option>
  ${lmsArr("teachers").map(t=>`<option value="${t.id}" ${meta.teacherId===t.id?"selected":""}>${esc(t.name)} (${esc(t.subject||"")})</option>`).join("")}</select>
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
    price:Math.max(0,+$("#cfPrice").value||0),discount:Math.max(0,Math.min(100,+$("#cfDisc").value||0)),
    free:$("#cfFree").checked,desc:$("#cfDesc").value.trim(),src:"Taleem Classes",
    type:courseDraft.type||"video",rating:(id&&courseById(id).rating)||4.8,
    meta:{...((id&&courseById(id).meta)||{}),validity:$("#cfValidity").value.trim(),validityDays:Math.max(0,parseInt($("#cfValidityDays").value,10)||0),features,
      teacherId:$("#cfTeacher").value||"",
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
  const folderNames=courseFolders(c).map(f=>f.name).filter(n=>n!==GENERAL_FOLDER);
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
  <label>📁 Folder Chuno (lesson is folder ke andar dikhega)</label>
  <select id="lfFolder">
    <option value="">📁 General (bina folder)</option>
    ${folderNames.map(n=>`<option value="${esc(n)}">📁 ${esc(n)}</option>`).join("")}
  </select>
  <label>Ya Naya Folder Banao (naam likho)</label>
  <input id="lfNewFolder" placeholder="Jaise: Chapter 1 — Buniyadi Baatein">
  <div id="lfClassPdf">
    <label>📄 Is Class ka PDF Notes (video ke neeche dikhega — chaaho to)</label>
    <input type="file" id="lfClassPdfFile" accept="application/pdf,.pdf">
    <label>Ya Class PDF ka Link (URL)</label>
    <input id="lfClassPdfUrl" placeholder="https://.../class-notes.pdf">
    <p class="meta">ℹ️ Student video kholega to video ke bilkul neeche ye PDF milega — wahi padh sakega aur download bhi kar sakega.</p>
  </div>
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
    $("#lfClassPdf").classList.toggle("hidden",t==="yt-playlist"||t==="upload-pdf"||t==="pdf-url");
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
    if(res.title&&!$("#lfFolder").value&&!$("#lfNewFolder").value.trim())$("#lfNewFolder").value=res.title;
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
function chosenFolder(){
  const nf=$("#lfNewFolder")?$("#lfNewFolder").value.trim():"";
  if(nf)return nf;
  return $("#lfFolder")?$("#lfFolder").value.trim():"";
}
async function readClassPdf(btn){
  // Lesson ke saath judne wala class PDF: file upload ya link. Kuch na ho to null.
  const fileEl=$("#lfClassPdfFile"),urlEl=$("#lfClassPdfUrl");
  const f=fileEl&&fileEl.files?fileEl.files[0]:null;
  const u=urlEl?urlEl.value.trim():"";
  if(f){
    if(f.size>SB_MAX_FILE)throw new Error("Class PDF 50 MB se badi hai — chhoti PDF upload karo");
    const url=await uploadToStorage(f,"pdfs",pct=>{
      if(btn)btn.textContent="⏳ Class PDF upload ho raha hai... "+pct+"%";});
    return{url,name:f.name};
  }
  if(u){
    if(!/^https?:\/\//.test(u))throw new Error("Class PDF ka sahi link dalo (https:// se shuru ho)");
    return{url:u,name:"Class Notes.pdf"};
  }
  return null;
}
async function saveLesson(cid){
  const type=$("#lfType").value, notes=$("#lfNotes").value.trim();
  const chapter=chosenFolder(), demo=$("#lfDemo").checked;
  const c=courseById(cid);
  const btn=$("#lfSave");
  try{
    if(type==="yt-playlist"){
      if(!lessonDraft||!lessonDraft.playlistVideos||!lessonDraft.playlistVideos.length)
        return toast("Pehle \"🔍 Playlist ke Video Lao\" dabao");
      const folder=chapter||lessonDraft.playlistTitle||"";
      ensureFolder(c,folder);
      const existing=new Set((c.lessons||[]).map(l=>l.video).filter(Boolean));
      let added=0;
      lessonDraft.playlistVideos.forEach(v=>{
        if(existing.has(v.videoId))return;
        c.lessons.push({t:v.title,notes:"",chapter:folder,
          demo,kind:"video",video:v.videoId});
        added++;
      });
      if(!added)return toast("Saare video pehle se course me hain — kuch naya nahi juda");
      if(c.type==="info")c.type="video";
      saveDB();pushCourse(c);closeModal();
      toast(`🎉 ${added} video lesson ban gaye${folder?` — 📁 "${folder}" folder me`:""} — sab students ko dikhenge!`);
      renderAdmin();return;
    }
    const t=$("#lfTitle").value.trim();
    let lesson=null;
    if(type==="yt-single"){
      const yt=parseYt($("#lfSingleUrl").value);
      if(!yt.video)return toast(yt.playlist
        ?"Ye playlist ka link hai — type me \"📃 YouTube Playlist\" chuno"
        :"Sahi single video link dalo");
      let title=t;
      if(!title){title=await fetchYtTitle(yt.video)||"YouTube Video";}
      lesson={t:title,notes,chapter,demo,kind:"video",video:yt.video};
    }else if(type==="upload-video"||type==="upload-pdf"){
      if(t.length<2)return toast("Lesson ka naam likho");
      const f=(type==="upload-video"?$("#lfVFile"):$("#lfPFile")).files[0];
      if(!f)return toast("Pehle file chuno");
      if(f.size>SB_MAX_FILE)return toast("⚠️ File 50 MB se badi hai ("+Math.round(f.size/1048576)+" MB) — free server par ek file zyada se zyada 50 MB ja sakti hai. Video ko chhota/compress karke upload karo, ya YouTube link use karo");
      btn.disabled=true;btn.textContent="⏳ Server par upload ho raha hai... 0%";
      const fileUrl=await uploadToStorage(f,type==="upload-video"?"videos":"pdfs",
        pct=>{btn.textContent="⏳ Server par upload ho raha hai... "+pct+"%";});
      lesson={t,notes,chapter,demo,kind:type,fileUrl,fileName:f.name,fileSize:f.size};
    }else if(type==="pdf-url"){
      if(t.length<2)return toast("Lesson ka naam likho");
      const u=$("#lfPUrl").value.trim();
      if(!/^https?:\/\//.test(u))return toast("Sahi PDF link dalo (https:// se shuru ho)");
      lesson={t,notes,chapter,demo,kind:"pdf-url",pdfUrl:u};
    }else{
      if(t.length<2)return toast("Lesson ka naam likho");
      lesson={t,notes,chapter,demo,kind:"text"};
    }
    // Video ke neeche dikhne wala class PDF (agar diya ho)
    if(type!=="upload-pdf"&&type!=="pdf-url"){
      btn.disabled=true;
      const cp=await readClassPdf(btn);
      if(cp){lesson.classPdfUrl=cp.url;lesson.classPdfName=cp.name;}
    }
    ensureFolder(c,chapter);
    c.lessons.push(lesson);
  }catch(e){
    btn.disabled=false;btn.textContent="💾 Lesson Save Karo";
    return toast("⚠️ "+(e.message||"Lesson save nahi ho paya — dobara try karo"));
  }
  if(c.type==="info")c.type="video";
  saveDB();pushCourse(c);closeModal();
  toast(`💾 Lesson add ho gaya${chapter?` — 📁 "${chapter}" folder me`:""} — sab students ko dikhega`);
  renderAdmin();
}
// ---------- Lessons / Mocks manager (admin) ----------
function lessonsManager(cid){
  const c=courseById(cid);
  const folders=courseFolders(c);
  openModal(`<h3>📑 Lessons — ${esc(c.title)}</h3>
  <p class="meta">Lessons folder ke hisaab se dikh rahe hain. ✏️ Edit se naam, folder, demo, notes aur class PDF badal sakte ho.</p>
  <div class="flex">
    <button class="btn btn-mint btn-sm" onclick="lessonForm('${cid}')">➕ Naya Lesson</button>
    <button class="btn btn-ghost btn-sm" onclick="foldersManager('${cid}')">📁 Folders Manage Karo</button>
  </div>
  ${folders.length?folders.map(f=>`
    <div class="chapter-head">📁 ${esc(f.name)} <small style="color:var(--mut);font-weight:600">(${f.items.length} lesson)</small></div>
    ${f.items.length?f.items.map(([l,i])=>`<div class="mini-row">
      <span class="grow"><b>${i+1}. ${esc(l.t)}</b><small>${lessonKindLabel(l)}${l.classPdfUrl?" • 📄 Class PDF hai":""}${l.demo?" • 🎬 DEMO":""}</small></span>
      ${i>0?`<button class="btn btn-ghost btn-sm" onclick="moveLesson('${cid}',${i},-1)" title="Upar karo">⬆️</button>`:""}
      ${i<c.lessons.length-1?`<button class="btn btn-ghost btn-sm" onclick="moveLesson('${cid}',${i},1)" title="Neeche karo">⬇️</button>`:""}
      <button class="btn btn-ghost btn-sm" onclick="lessonEditForm('${cid}',${i})" title="Edit karo">✏️</button>
      <button class="btn btn-ghost btn-sm" onclick="toggleLessonDemo('${cid}',${i})">${l.demo?"Demo Hatao":"🎬 Demo"}</button>
      <button class="btn btn-danger btn-sm" onclick="delLesson('${cid}',${i})">🗑️</button></div>`).join("")
      :'<p class="meta">Ye folder khaali hai.</p>'}`).join("")
  :'<p class="meta">Abhi koi lesson nahi hai.</p>'}`);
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
  deleteFromStorage([l.fileUrl,l.classPdfUrl]);
  c.lessons.splice(i,1);saveDB();pushCourse(c);
  toast("🗑️ Lesson delete ho gaya");lessonsManager(cid);
}
// ---------- FOLDERS MANAGE (admin) ----------
function foldersManager(cid){
  const c=courseById(cid);
  const folders=courseFolders(c);
  openModal(`<h3>📁 Folders — ${esc(c.title)}</h3>
  <p class="meta">Student ko course kholte hi ye folder dikhenge. Folder par tap karne par andar ke video/PDF aayenge. Folder delete karne par uske lesson "General" folder me chale jayenge — lesson delete nahi honge.</p>
  ${folders.length?folders.map((f,fi)=>`<div class="mini-row">
    <span style="font-size:22px">📁</span>
    <span class="grow"><b>${esc(f.name)}</b><small>${f.videos} video • ${f.pdfs} PDF • kul ${f.items.length} lesson</small></span>
    ${fi>0?`<button class="btn btn-ghost btn-sm" onclick="moveFolder('${cid}',${fi},-1)" title="Upar karo">⬆️</button>`:""}
    ${fi<folders.length-1?`<button class="btn btn-ghost btn-sm" onclick="moveFolder('${cid}',${fi},1)" title="Neeche karo">⬇️</button>`:""}
    ${f.name!==GENERAL_FOLDER?`<button class="btn btn-ghost btn-sm" onclick="folderNameForm('${cid}','${esc(f.name).replace(/'/g,"\\'")}')" title="Naam badlo">✏️</button>
    <button class="btn btn-danger btn-sm" onclick="delFolder('${cid}','${esc(f.name).replace(/'/g,"\\'")}')" title="Folder hatao">🗑️</button>`:""}
  </div>`).join(""):'<p class="meta">Abhi koi folder nahi hai.</p>'}
  <button class="btn btn-mint mt" onclick="folderNameForm('${cid}')">➕ Naya Folder Banao</button>
  <button class="btn btn-ghost mt" onclick="lessonsManager('${cid}')">📑 Lessons Dekho</button>`);
}
function folderNameForm(cid,oldName){
  openModal(`<h3>${oldName?"✏️ Folder ka Naam Badlo":"➕ Naya Folder Banao"}</h3>
  <label>📁 Folder ka Naam</label>
  <input id="fdName" value="${esc(oldName||"")}" placeholder="Jaise: Urdu — Chapter 1">
  <button class="btn btn-primary mt" onclick="saveFolderName('${cid}','${oldName?esc(oldName).replace(/'/g,"\\'"):""}')">💾 ${oldName?"Naam Badal Do":"Folder Banao"}</button>
  <button class="btn btn-ghost mt" onclick="foldersManager('${cid}')">↩️ Folders List par Wapas</button>`);
  setTimeout(()=>{const el=$("#fdName");if(el)el.focus();},60);
}
function saveFolderName(cid,oldName){
  const c=courseById(cid);
  const name=$("#fdName").value.trim();
  if(name.length<2)return toast("Folder ka naam likho");
  if(name===GENERAL_FOLDER)return toast('"General" naam pehle se hai — doosra naam rakho');
  const existing=courseFolders(c).map(f=>f.name);
  if(existing.includes(name)&&name!==oldName)return toast("Is naam ka folder pehle se hai");
  c.meta=c.meta||{};c.meta.folders=c.meta.folders||[];
  if(oldName){
    c.meta.folders=c.meta.folders.map(f=>{
      const n=typeof f==="string"?f:f.name;
      return n===oldName?{id:(f&&f.id)||uid(),name}:f;});
    if(!c.meta.folders.some(f=>(typeof f==="string"?f:f.name)===name))
      c.meta.folders.push({id:uid(),name});
    (c.lessons||[]).forEach(l=>{if(((l.chapter||"").trim())===oldName)l.chapter=name;});
    toast(`📁 Folder ka naam badal gaya: "${name}"`);
  }else{
    ensureFolder(c,name);
    toast(`📁 Naya folder ban gaya: "${name}" — ab isme lesson dalo`);
  }
  saveDB();pushCourse(c);foldersManager(cid);
}
function delFolder(cid,name){
  const c=courseById(cid);
  const count=(c.lessons||[]).filter(l=>((l.chapter||"").trim())===name).length;
  if(!confirm(`"${name}" folder hata dein?${count?` Uske ${count} lesson "General" folder me chale jayenge — delete nahi honge.`:""}`))return;
  c.meta=c.meta||{};
  c.meta.folders=(c.meta.folders||[]).filter(f=>(typeof f==="string"?f:f.name)!==name);
  (c.lessons||[]).forEach(l=>{if(((l.chapter||"").trim())===name)l.chapter="";});
  saveDB();pushCourse(c);
  toast("🗑️ Folder hat gaya — lesson General me chale gaye");foldersManager(cid);
}
function moveFolder(cid,fi,dir){
  const c=courseById(cid);
  const names=courseFolders(c).map(f=>f.name);
  const j=fi+dir;
  if(j<0||j>=names.length)return;
  [names[fi],names[j]]=[names[j],names[fi]];
  c.meta=c.meta||{};
  c.meta.folders=names.filter(n=>n!==GENERAL_FOLDER).map(n=>{
    const old=(c.meta.folders||[]).find(f=>(typeof f==="string"?f:f.name)===n);
    return old&&typeof old==="object"?old:{id:uid(),name:n};});
  saveDB();pushCourse(c);foldersManager(cid);
}
// ---------- LESSON EDIT (admin) ----------
function lessonEditForm(cid,i){
  const c=courseById(cid),l=c.lessons[i];
  const folderNames=courseFolders(c).map(f=>f.name).filter(n=>n!==GENERAL_FOLDER);
  const cur=(l.chapter||"").trim();
  openModal(`<h3>✏️ Lesson Edit Karo</h3>
  <label>Lesson ka Naam</label><input id="leTitle" value="${esc(l.t)}">
  <label>📁 Folder (lesson ko doosre folder me bhej sakte ho)</label>
  <select id="leFolder">
    <option value="" ${!cur?"selected":""}>📁 General (bina folder)</option>
    ${folderNames.map(n=>`<option value="${esc(n)}" ${cur===n?"selected":""}>📁 ${esc(n)}</option>`).join("")}
  </select>
  <label>Ya Naya Folder Banao (naam likho)</label>
  <input id="leNewFolder" placeholder="Jaise: Chapter 2 — Agla Hissa">
  ${l.kind==="video"||l.video?`<label>▶️ YouTube Video Link (badalna ho to)</label>
  <input id="leYtUrl" value="${l.video?`https://youtube.com/watch?v=${esc(l.video)}`:""}" placeholder="https://youtube.com/watch?v=...">`:""}
  ${l.kind==="pdf-url"?`<label>🔗 PDF ka Link</label><input id="lePdfUrl" value="${esc(l.pdfUrl||"")}">`:""}
  <div id="leClassPdf">
    <label>📄 Is Class ka PDF Notes (video ke neeche dikhega)</label>
    ${l.classPdfUrl?`<p class="meta">✅ Abhi PDF laga hai: <b>${esc(l.classPdfName||"Class Notes.pdf")}</b></p>
    <label class="check-row"><input type="checkbox" id="leRemovePdf"> 🗑️ Ye PDF hata do</label>`:'<p class="meta">Abhi is class ka PDF nahi laga hai.</p>'}
    <input type="file" id="leClassPdfFile" accept="application/pdf,.pdf">
    <label>Ya Class PDF ka Link (URL)</label>
    <input id="leClassPdfUrl" placeholder="https://.../class-notes.pdf">
  </div>
  <label class="check-row" style="margin-top:12px"><input type="checkbox" id="leDemo" ${l.demo?"checked":""}> 🎬 Ye DEMO lesson hai (bina enroll kiye chalega)</label>
  <label>Notes (chaaho to)</label><textarea id="leNotes" rows="3">${esc(l.notes||"")}</textarea>
  <button class="btn btn-primary mt" id="leSave">💾 Badlav Save Karo</button>
  <button class="btn btn-ghost mt" onclick="lessonsManager('${cid}')">↩️ Lessons List par Wapas</button>`);
  $("#leSave").onclick=()=>saveLessonEdit(cid,i);
}
async function saveLessonEdit(cid,i){
  const c=courseById(cid),l=c.lessons[i];
  const btn=$("#leSave");
  const title=$("#leTitle").value.trim();
  if(title.length<2)return toast("Lesson ka naam likho");
  const folder=$("#leNewFolder").value.trim()||$("#leFolder").value.trim();
  try{
    if($("#leYtUrl")){
      const u=$("#leYtUrl").value.trim();
      if(u){
        const yt=parseYt(u);
        if(!yt.video)return toast("Sahi single video link dalo");
        l.video=yt.video;l.kind="video";delete l.playlist;
      }
    }
    if($("#lePdfUrl")){
      const u=$("#lePdfUrl").value.trim();
      if(!/^https?:\/\//.test(u))return toast("Sahi PDF link dalo (https:// se shuru ho)");
      l.pdfUrl=u;
    }
    // Class PDF: hatana / naya upload / link
    const removeEl=$("#leRemovePdf");
    if(removeEl&&removeEl.checked&&l.classPdfUrl){
      deleteFromStorage([l.classPdfUrl]);
      delete l.classPdfUrl;delete l.classPdfName;
    }
    btn.disabled=true;
    const fileEl=$("#leClassPdfFile"),urlEl=$("#leClassPdfUrl");
    const f=fileEl&&fileEl.files?fileEl.files[0]:null;
    const u=urlEl?urlEl.value.trim():"";
    if(f){
      if(f.size>SB_MAX_FILE)throw new Error("Class PDF 50 MB se badi hai — chhoti PDF upload karo");
      const url=await uploadToStorage(f,"pdfs",pct=>{
        btn.textContent="⏳ Class PDF upload ho raha hai... "+pct+"%";});
      if(l.classPdfUrl)deleteFromStorage([l.classPdfUrl]);
      l.classPdfUrl=url;l.classPdfName=f.name;
    }else if(u){
      if(!/^https?:\/\//.test(u))throw new Error("Class PDF ka sahi link dalo (https:// se shuru ho)");
      l.classPdfUrl=u;l.classPdfName="Class Notes.pdf";
    }
  }catch(e){
    btn.disabled=false;btn.textContent="💾 Badlav Save Karo";
    return toast("⚠️ "+(e.message||"Save nahi ho paya — dobara try karo"));
  }
  l.t=title;l.chapter=folder;l.demo=$("#leDemo").checked;l.notes=$("#leNotes").value.trim();
  ensureFolder(c,folder);
  saveDB();pushCourse(c);
  toast("💾 Lesson update ho gaya — sab students ko dikhega");
  lessonsManager(cid);
}
function mockForm(cid,idx){
  const c=courseById(cid);
  const m=(idx!==undefined&&idx!==null&&idx!=="")?c.lessons[idx]:null;
  openModal(`<h3>${m?"✏️ Mock Test Edit Karo":"➕ Mock Test Banao"}</h3>
  <label>Mock Test ka Naam</label><input id="mfTitle" value="${esc(m?m.t:"")}" placeholder="Jaise: Mock Test 1 — Poora Syllabus">
  <div class="flex"><div><label>⏱️ Samay (minute)</label><input id="mfTime" type="number" value="${m?(m.timeMin||30):30}" min="1" max="300"></div>
  <div><label>Negative Marking</label><select id="mfNeg">
    ${[0,0.25,0.5,1].map(v=>`<option value="${v}" ${m&&(m.negative||0)===v?"selected":""}>${v?"-"+v+" har galat par":"Nahi hai"}</option>`).join("")}
  </select></div></div>
  <label class="check-row" style="margin-top:12px"><input type="checkbox" id="mfDemo" ${m&&m.demo?"checked":""}> 🎬 Ye DEMO mock hai (bina enroll kiye chalega)</label>
  <button class="btn btn-primary mt" onclick="saveMock('${cid}','${m?idx:""}')">💾 ${m?"Badlav Save Karo":"Mock Test Banao — Phir Sawal Jodo"}</button>
  ${m?`<button class="btn btn-ghost mt" onclick="mocksManager('${cid}')">↩️ Mocks List par Wapas</button>`:""}`);
}
function saveMock(cid,idx){
  const t=$("#mfTitle").value.trim();if(t.length<2)return toast("Mock test ka naam likho");
  const c=courseById(cid);
  const data={t,kind:"mock",timeMin:Math.max(1,+$("#mfTime").value||30),
    negative:+$("#mfNeg").value||0,demo:$("#mfDemo").checked};
  if(idx!==""&&idx!==undefined&&idx!==null){
    Object.assign(c.lessons[idx],data);
    saveDB();pushCourse(c);toast("💾 Mock test update ho gaya");mocksManager(cid);return;
  }
  c.lessons.push({...data,questions:[]});
  saveDB();pushCourse(c);
  toast("💾 Mock test ban gaya — ab sawal jodo");
  mockQForm(cid,c.lessons.length-1);
}
function mocksManager(cid){
  const c=courseById(cid);
  openModal(`<h3>📝 Mock Tests — ${esc(c.title)}</h3>
  ${c.lessons.length?c.lessons.map((m,i)=>`<div class="mini-row">
    <span class="grow"><b>${i+1}. ${esc(m.t)}</b><small>${(m.questions||[]).length} sawal • ⏱️ ${m.timeMin||30} min${m.negative?` • Negative -${m.negative}`:""}${m.demo?" • 🎬 DEMO":""}</small></span>
    ${i>0?`<button class="btn btn-ghost btn-sm" onclick="moveMock('${cid}',${i},-1)">⬆️</button>`:""}
    ${i<c.lessons.length-1?`<button class="btn btn-ghost btn-sm" onclick="moveMock('${cid}',${i},1)">⬇️</button>`:""}
    <button class="btn btn-ghost btn-sm" onclick="mockForm('${cid}',${i})" title="Edit karo">✏️</button>
    <button class="btn btn-ghost btn-sm" onclick="mockQForm('${cid}',${i})">📝 Sawal (${(m.questions||[]).length})</button>
    <button class="btn btn-ghost btn-sm" onclick="toggleMockDemo('${cid}',${i})">${m.demo?"Demo Hatao":"🎬 Demo"}</button>
    <button class="btn btn-danger btn-sm" onclick="delMock('${cid}',${i})">🗑️</button></div>`).join("")
  :'<p class="meta">Abhi koi mock test nahi hai.</p>'}
  <button class="btn btn-mint mt" onclick="mockForm('${cid}')">➕ Naya Mock Test</button>`);
}
function moveMock(cid,i,dir){
  const c=courseById(cid),j=i+dir;
  if(j<0||j>=c.lessons.length)return;
  [c.lessons[i],c.lessons[j]]=[c.lessons[j],c.lessons[i]];
  saveDB();pushCourse(c);mocksManager(cid);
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
function fillQuestion(prefix,q){
  if(!q)return;
  $("#"+prefix+"Q").value=q.q||"";
  [0,1,2,3].forEach(i=>{$("#"+prefix+"O"+i).value=(q.options||[])[i]||"";});
  $("#"+prefix+"A").value=q.answer||0;
  $("#"+prefix+"Exp").value=q.exp||"";
}
function readQuestion(prefix){
  const q=$("#"+prefix+"Q").value.trim(),opts=[0,1,2,3].map(i=>$("#"+prefix+"O"+i).value.trim());
  if(q.length<3||opts.some(o=>!o))return null;
  return{q,options:opts,answer:+$("#"+prefix+"A").value,exp:$("#"+prefix+"Exp").value.trim()};
}
function mockQForm(cid,idx,editQi){
  const c=courseById(cid),m=c.lessons[idx];
  m.questions=m.questions||[];
  const editing=(editQi!==undefined&&editQi!==null&&editQi!=="")?m.questions[editQi]:null;
  openModal(`<h3>📝 Sawal — ${esc(m.t)}</h3>
  <p class="meta">Kul ${m.questions.length} sawal hain. ✏️ se sawal badlo, 🗑️ se hatao.</p>
  ${m.questions.map((q,i)=>`<div class="mini-row"><span class="grow"><b>${i+1}. ${esc(q.q)}</b><small>Sahi: ${"ABCD"[q.answer]}. ${esc(q.options[q.answer])}</small></span>
    <button class="btn btn-ghost btn-sm" onclick="mockQForm('${cid}',${idx},${i})" title="Sawal edit karo">✏️</button>
    <button class="btn btn-danger btn-sm" onclick="delMockQ('${cid}',${idx},${i})">🗑️</button></div>`).join("")}
  <div class="sec-head"><h3>${editing?"✏️ Sawal Edit Karo":"➕ Naya Sawal Jodo"}</h3></div>
  ${questionFieldsHtml("mq")}
  <button class="btn btn-primary mt" onclick="saveMockQ('${cid}',${idx},'${editing?editQi:""}')">💾 ${editing?"Badlav Save Karo":"Sawal Add Karo"}</button>
  ${editing?`<button class="btn btn-ghost mt" onclick="mockQForm('${cid}',${idx})">↩️ Naya Sawal Jodne par Wapas</button>`:""}
  <button class="btn btn-ghost mt" onclick="mocksManager('${cid}')">✔️ Ho Gaya — Mocks List</button>`);
  if(editing)fillQuestion("mq",editing);
}
function saveMockQ(cid,idx,editQi){
  const q=readQuestion("mq");
  if(!q)return toast("Sawal aur chaaro option likho");
  const c=courseById(cid);
  c.lessons[idx].questions=c.lessons[idx].questions||[];
  if(editQi!==""&&editQi!==undefined&&editQi!==null){
    c.lessons[idx].questions[editQi]=q;
    saveDB();pushCourse(c);toast("💾 Sawal update ho gaya");mockQForm(cid,idx);return;
  }
  c.lessons[idx].questions.push(q);
  saveDB();pushCourse(c);
  toast("💾 Sawal add ho gaya ("+c.lessons[idx].questions.length+" sawal)");
  mockQForm(cid,idx);
}
function delMockQ(cid,idx,qi){
  const c=courseById(cid);
  if(!confirm("Ye sawal delete kar dein?"))return;
  c.lessons[idx].questions.splice(qi,1);
  saveDB();pushCourse(c);toast("🗑️ Sawal delete ho gaya");mockQForm(cid,idx);
}
// ---------- Daily practice (admin) ----------
function dailyQForm(key,editI){
  const qs=dailyQuestions(key);
  const editing=(editI!==undefined&&editI!==null&&editI!=="")?qs[editI]:null;
  openModal(`<h3>🔥 Daily Sawal — ${key}</h3>
  <p class="meta">${editing?"Sawal edit karo:":`Is date par abhi ${qs.length} sawal hain. Naya sawal jodo:`}</p>
  ${questionFieldsHtml("dq")}
  <button class="btn btn-primary mt" onclick="saveDailyQ('${key}','${editing?editI:""}')">💾 ${editing?"Badlav Save Karo":"Sawal Add Karo"}</button>
  <button class="btn btn-ghost mt" onclick="closeModal();adminDailyDate='${key}';renderAdmin()">✔️ Ho Gaya</button>`);
  if(editing)fillQuestion("dq",editing);
}
function saveDailyQ(key,editI){
  const q=readQuestion("dq");
  if(!q)return toast("Sawal aur chaaro option likho");
  DB.settings.daily=DB.settings.daily||{};
  DB.settings.daily[key]=DB.settings.daily[key]||[];
  if(editI!==""&&editI!==undefined&&editI!==null){
    DB.settings.daily[key][editI]=q;
    saveDB();pushSettingKey("daily",JSON.stringify(DB.settings.daily));
    toast("💾 Daily sawal update ho gaya");
    closeModal();adminDailyDate=key;renderAdmin();return;
  }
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
function categoriesManager(editI){
  const cats=categories().slice(1);
  const editing=(editI!==undefined&&editI!==null&&editI!=="")?cats[editI]:null;
  openModal(`<h3>🗂️ Categories</h3>
  <p class="meta">Home par gol ghare me ye categories dikhengi. Course inhi me se chuna jata hai. ✏️ se naam/emoji badlo, ⬆️⬇️ se kram badlo.</p>
  ${cats.map((c,i)=>`<div class="mini-row"><span style="font-size:22px">${c.emoji}</span>
    <span class="grow"><b>${esc(c.name)}</b><small>${DB.courses.filter(x=>x.cat===c.name).length} course</small></span>
    ${i>0?`<button class="btn btn-ghost btn-sm" onclick="moveCategory(${i},-1)">⬆️</button>`:""}
    ${i<cats.length-1?`<button class="btn btn-ghost btn-sm" onclick="moveCategory(${i},1)">⬇️</button>`:""}
    <button class="btn btn-ghost btn-sm" onclick="categoriesManager(${i})" title="Edit karo">✏️</button>
    <button class="btn btn-danger btn-sm" onclick="delCategory(${i})">🗑️</button></div>`).join("")}
  <label>${editing?"Category ka Naya Naam":"Nayi Category ka Naam"}</label>
  <input id="catName" value="${esc(editing?editing.name:"")}" placeholder="Jaise: BPSC TRE">
  <label>Emoji</label><input id="catEmoji" maxlength="4" value="${esc(editing?editing.emoji:"")}" placeholder="👨‍🏫">
  <button class="btn btn-primary mt" onclick="saveCategory('${editing?editI:""}')">💾 ${editing?"Badlav Save Karo":"Category Jodo"}</button>
  ${editing?`<button class="btn btn-ghost mt" onclick="categoriesManager()">↩️ Nayi Category Jodne par Wapas</button>`:""}`);
}
function saveCategory(editI){
  const name=$("#catName").value.trim(),emoji=$("#catEmoji").value.trim()||"📚";
  if(name.length<2)return toast("Category ka naam likho");
  const cats=categories().slice(1);
  const dup=cats.some((c,i)=>c.name.toLowerCase()===name.toLowerCase()&&String(i)!==String(editI));
  if(dup)return toast("Ye category pehle se hai");
  if(editI!==""&&editI!==undefined&&editI!==null){
    const old=cats[editI].name;
    cats[editI]={name,emoji};
    if(old!==name)DB.courses.forEach(c=>{if(c.cat===old){c.cat=name;pushCourse(c);}});
    toast("🗂️ Category update ho gayi: "+name);
  }else{
    cats.push({name,emoji});
    toast("🗂️ Category jud gayi: "+name);
  }
  DB.settings.categories=cats;
  saveDB();pushSettingKey("categories",JSON.stringify(cats));
  categoriesManager();
}
function moveCategory(i,dir){
  const cats=categories().slice(1),j=i+dir;
  if(j<0||j>=cats.length)return;
  [cats[i],cats[j]]=[cats[j],cats[i]];
  DB.settings.categories=cats;
  saveDB();pushSettingKey("categories",JSON.stringify(cats));
  categoriesManager();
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
    <button class="btn btn-ghost btn-sm" onclick="quizQEditForm('${cid}',${i})" title="Sawal edit karo">✏️</button>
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
function quizQEditForm(cid,i){
  const c=courseById(cid),q=c.quiz[i];
  openModal(`<h3>✏️ Quiz Sawal Edit Karo</h3>
  ${questionFieldsHtml("qe")}
  <button class="btn btn-primary mt" onclick="saveQuizQEdit('${cid}',${i})">💾 Badlav Save Karo</button>
  <button class="btn btn-ghost mt" onclick="quizForm('${cid}')">↩️ Quiz List par Wapas</button>`);
  fillQuestion("qe",q);
}
function saveQuizQEdit(cid,i){
  const q=readQuestion("qe");
  if(!q)return toast("Sawal aur chaaro option likho");
  const c=courseById(cid);c.quiz[i]=q;
  saveDB();pushCourse(c);toast("💾 Sawal update ho gaya");quizForm(cid);
}
function delQuizQ(cid,i){
  const c=courseById(cid);
  if(!confirm("Ye sawal delete kar dein?"))return;
  c.quiz.splice(i,1);saveDB();pushCourse(c);
  toast("🗑️ Sawal delete ho gaya");quizForm(cid);
}
function delCoupon(code){
  if(!confirm(`"${code}" coupon delete kar dein?`))return;
  DB.coupons=DB.coupons.filter(x=>x.code!==code);saveDB();
  sbWrite("DELETE","/rest/v1/tc_coupons?code=eq."+encodeURIComponent(code));
  toast("🗑️ Coupon delete ho gaya");couponForm();
}
function toggleCoupon(code){
  const cp=DB.coupons.find(x=>x.code===code);if(!cp)return;
  cp.active=cp.active===false?true:false;
  saveDB();pushCoupon(cp);
  toast(cp.active?"✅ Coupon chalu ho gaya: "+code:"⏸️ Coupon band ho gaya: "+code);
  couponForm();
}
function couponForm(editCode){
  const editing=editCode?DB.coupons.find(x=>x.code===editCode):null;
  openModal(`<h3>🎟️ Coupon Codes</h3>
  ${DB.coupons.map(c=>`<div class="row-card"><b>${esc(c.code)}</b> — ${c.off}% chhoot
    ${c.active===false?'<span class="pill no">Band hai</span>':'<span class="pill ok">Chalu hai</span>'}
    <div class="flex mt">
      <button class="btn btn-ghost btn-sm" onclick="couponForm('${esc(c.code)}')">✏️ Edit</button>
      <button class="btn btn-ghost btn-sm" onclick="toggleCoupon('${esc(c.code)}')">${c.active===false?"▶️ Chalu Karo":"⏸️ Band Karo"}</button>
      <button class="btn btn-danger btn-sm" onclick="delCoupon('${esc(c.code)}')">🗑️</button>
    </div></div>`).join("")||'<p class="meta">Abhi koi coupon nahi hai.</p>'}
  <label>${editing?"Coupon Code (badla nahi jayega)":"Naya Coupon Code"}</label>
  <input id="cpNew" value="${esc(editing?editing.code:"")}" ${editing?"disabled":""} placeholder="Jaise: TALEEM50" style="text-transform:uppercase">
  <label>Chhoot %</label><input id="cpOff" type="number" value="${editing?editing.off:50}" min="1" max="100">
  <button class="btn btn-primary mt" onclick="saveCoupon('${editing?esc(editing.code):""}')">💾 ${editing?"Badlav Save Karo":"Coupon Banao"}</button>
  ${editing?`<button class="btn btn-ghost mt" onclick="couponForm()">↩️ Naya Coupon Banane par Wapas</button>`:""}`);
}
function saveCoupon(editCode){
  const off=Math.min(100,+$("#cpOff").value||0);
  if(editCode){
    const cp=DB.coupons.find(x=>x.code===editCode);
    if(!cp||!off)return toast("Chhoot sahi likho");
    cp.off=off;saveDB();pushCoupon(cp);
    toast("🎟️ Coupon update ho gaya: "+editCode+" ("+off+"% chhoot)");couponForm();return;
  }
  const code=$("#cpNew").value.trim().toUpperCase();
  if(code.length<3||!off)return toast("Code aur chhoot sahi likho");
  if(DB.coupons.find(c=>c.code===code))return toast("Ye code pehle se hai");
  const cp={code,off,active:true};DB.coupons.push(cp);saveDB();pushCoupon(cp);toast("🎟️ Coupon ban gaya: "+code);couponForm();
}
function announceForm(editId){
  const editing=editId?DB.announcements.find(a=>a.id===editId):null;
  openModal(`<h3>📢 ${editing?"Announcement Edit Karo":"Announcement Bhejo"}</h3>
  ${DB.announcements.length?`<p class="meta">Abhi ke announcements:</p>
  ${DB.announcements.map(a=>`<div class="mini-row"><span class="grow"><b>${esc(a.title)}</b><small>${esc(a.body)}</small></span>
    <button class="btn btn-ghost btn-sm" onclick="announceForm('${a.id}')" title="Edit karo">✏️</button>
    <button class="btn btn-danger btn-sm" onclick="delAnnounce('${a.id}')">🗑️</button></div>`).join("")}`:""}
  <label>Title</label><input id="anTitle" value="${esc(editing?editing.title:"")}" placeholder="Jaise: Naya course aa gaya!">
  <label>Message</label><textarea id="anBody" rows="3" placeholder="Students ke liye sandesh...">${esc(editing?editing.body:"")}</textarea>
  <button class="btn btn-primary mt" onclick="saveAnnounce('${editing?editing.id:""}')">${editing?"💾 Badlav Save Karo":"📢 Bhejo"}</button>
  ${editing?`<button class="btn btn-ghost mt" onclick="announceForm()">↩️ Naya Announcement par Wapas</button>`:""}`);
}
function delAnnounce(id){
  if(!confirm("Ye announcement hata dein?"))return;
  DB.announcements=DB.announcements.filter(a=>a.id!==id);saveDB();
  sbWrite("DELETE","/rest/v1/tc_announcements?id=eq."+encodeURIComponent(id));
  toast("🗑️ Announcement hat gaya");announceForm();
}
function saveAnnounce(editId){
  const t=$("#anTitle").value.trim(),b=$("#anBody").value.trim();
  if(t.length<2)return toast("Title likho");
  if(editId){
    const ann=DB.announcements.find(a=>a.id===editId);
    if(ann){ann.title=t;ann.body=b;saveDB();pushAnnouncement(ann);}
    toast("💾 Announcement update ho gaya");announceForm();return;
  }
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


// ---------- Bade LMS wale features (v1.7) ----------
// Live Classes, Doubts, Current Affairs, E-Books Library, Downloads,
// Bookmarks, Teachers, Job Alerts. Sab data tc_settings ke JSON keys me
// server par sync hota hai — nayi table ki zaroorat nahi.
// Downloads aur Bookmarks isi phone par rehte hain (har student ke apne).
const LMS_KEYS=["liveClasses","teachers","currentAffairs","ebooks","jobAlerts","doubts"];
const lmsArr=k=>Array.isArray(DB.settings[k])?DB.settings[k]:[];
function pushLms(k){saveDB();pushSettingKey(k,JSON.stringify(lmsArr(k)));}
const teacherById=id=>lmsArr("teachers").find(t=>t.id===id);
function fmtDT(ts){
  const d=new Date(ts);
  return d.toLocaleDateString("hi-IN",{day:"numeric",month:"short"})+" • "+
    d.toLocaleTimeString("hi-IN",{hour:"numeric",minute:"2-digit"});
}
function liveStatus(lc,now){
  now=now||Date.now();
  const start=lc.startAt||0, end=start+(lc.durationMin||60)*60000;
  if(now>=start&&now<end)return "live";
  if(now<start)return "upcoming";
  return "recorded";
}
function sortedLive(){
  const rank={live:0,upcoming:1,recorded:2};
  return [...lmsArr("liveClasses")].sort((a,b)=>{
    const ra=rank[liveStatus(a)],rb=rank[liveStatus(b)];
    if(ra!==rb)return ra-rb;
    return liveStatus(a)==="recorded"?(b.startAt-a.startAt):(a.startAt-b.startAt);
  });
}
function liveBadge(lc){
  const st=liveStatus(lc);
  if(st==="live")return `<span class="live-badge">🔴 LIVE</span>`;
  if(st==="upcoming")return `<span class="pill wait">⏰ ${fmtDT(lc.startAt)}</span>`;
  return `<span class="pill ok">▶️ Recorded</span>`;
}
function liveCard(lc){
  const t=teacherById(lc.teacherId);
  const c=lc.courseId?courseById(lc.courseId):null;
  return `<button class="live-card" onclick="openLive('${lc.id}')">
    <span class="live-thumb">${lc.thumb?`<img src="${esc(lc.thumb)}" alt="">`:"🔴"}${liveStatus(lc)==="live"?'<span class="live-dot"></span>':""}</span>
    <span class="grow"><b>${esc(lc.title)}</b>
    <span class="meta">👨‍🏫 ${esc(t?t.name:(lc.teacherName||"Taleem Classes"))}${c?` • 📚 ${esc(c.title)}`:""}<br>🗓️ ${fmtDT(lc.startAt)} • ⏱️ ${lc.durationMin||60} minute</span>
    ${liveBadge(lc)}</span><span class="cont-play">▶</span></button>`;
}
function renderLive(){
  const list=sortedLive();
  const live=list.filter(x=>liveStatus(x)==="live");
  const up=list.filter(x=>liveStatus(x)==="upcoming");
  const rec=list.filter(x=>liveStatus(x)==="recorded");
  $("#screen-live").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>🔴 Live Classes</h3></div>`+
  (!list.length?`<div class="empty"><span class="big">🔴</span><b style="color:var(--ink)">Abhi koi live class schedule nahi hai</b><br>Admin Panel › Live se live class schedule karein.</div>`:
  `${live.length?`<div class="sec-head"><h3>🔴 Abhi Live Hai</h3></div>${live.map(liveCard).join("")}`:""}
   ${up.length?`<div class="sec-head"><h3>⏰ Aane Wali Classes</h3></div>${up.map(liveCard).join("")}`:""}
   ${rec.length?`<div class="sec-head"><h3>▶️ Recorded Classes</h3></div>${rec.map(liveCard).join("")}`:""}`);
}
let curLive=null;
function openLive(id){
  const lc=lmsArr("liveClasses").find(x=>x.id===id);if(!lc)return;
  const c=lc.courseId?courseById(lc.courseId):null;
  if(c&&!c.free&&!isEnrolled(c.id)){openCourse(c.id);return toast("🔒 Ye live class is course ke students ke liye hai — pehle enroll karo");}
  if(liveStatus(lc)==="upcoming"){
    const key="tc_live_remind_"+lc.id;
    const on=localStorage.getItem(key)==="1";
    openModal(`<h3>⏰ ${esc(lc.title)}</h3>
    <p class="meta">Class <b>${fmtDT(lc.startAt)}</b> par shuru hogi.</p>
    <button class="btn ${on?"btn-ghost":"btn-primary"} mt" onclick="toggleLiveReminder('${lc.id}')">${on?"🔕 Reminder Band Karo":"🔔 Reminder Lagao"}</button>
    <button class="btn btn-ghost mt" onclick="closeModal()">Band Karo</button>`);
    return;
  }
  teardownPlayer();
  curLive=lc;showScreen("livewatch");
}
function toggleLiveReminder(id){
  const key="tc_live_remind_"+id;
  if(localStorage.getItem(key)==="1"){localStorage.removeItem(key);toast("🔕 Reminder band ho gaya");}
  else{localStorage.setItem(key,"1");toast("🔔 Reminder lag gaya — class ke samay app kholna");}
  closeModal();
}
function renderLiveWatch(){
  const lc=curLive;if(!lc)return showScreen("live",false);
  const t=teacherById(lc.teacherId);
  const c=lc.courseId?courseById(lc.courseId):null;
  const fake={t:lc.title,video:lc.videoId||"",playlist:lc.playlistId||""};
  $("#screen-livewatch").innerHTML=`
  ${playerShellHtml(fake)}
  <h1 class="title" style="font-size:18px">${esc(lc.title)} ${liveBadge(lc)}</h1>
  <div class="meta">👨‍🏫 ${esc(t?t.name:(lc.teacherName||"Taleem Classes"))}${c?` • 📚 ${esc(c.title)}`:""}<br>🗓️ ${fmtDT(lc.startAt)} • ⏱️ ${lc.durationMin||60} minute</div>
  ${lc.desc?`<div class="row-card mt"><b>📝 Class ke baare me</b><p class="meta mt" style="white-space:pre-line;font-size:14px;color:var(--ink)">${esc(lc.desc)}</p></div>`:""}
  <button class="btn btn-ghost mt" onclick="showScreen('doubts')">❓ Is class me doubt hai? Poochho</button>
  <div class="sec-head"><h3>🔴 Aur Live / Recorded Classes</h3></div>
  ${sortedLive().filter(x=>x.id!==lc.id).slice(0,6).map(liveCard).join("")||'<p class="meta">Abhi aur koi class nahi hai.</p>'}`;
  const nb=$("#tcpNextBtn2");if(nb)nb.style.display="none";
  if(lc.videoId||lc.playlistId)initYtPlayer(fake);
  else if(lc.link)initHtml5Player(lc.link);
  else{const st=$("#tcpStage");if(st)st.innerHTML=`<div class="empty" style="color:#fff">⚠️ Is class ka video link nahi hai.</div>`;
    const spin=$("#tcpSpinner");if(spin)spin.classList.add("hidden");}
}

// ---------- DOUBTS ----------
function myDoubts(){return me?lmsArr("doubts").filter(d=>!d.deleted&&d.mobile===me.mobile):[];}
function pendingDoubts(){return lmsArr("doubts").filter(d=>!d.deleted&&!d.answer);}
function doubtCard(d,admin){
  const c=d.courseId?courseById(d.courseId):null;
  return `<div class="row-card">
    <div class="flex" style="justify-content:space-between;align-items:flex-start">
      <b>${admin?esc(d.name||"Student"):"Mera Doubt"}</b>
      ${d.answer?'<span class="pill ok">✅ Jawab mil gaya</span>':'<span class="pill wait">⏳ Jawab baki hai</span>'}
    </div>
    <div class="meta">${admin?`📱 ${esc(d.mobile||"")} • `:""}${c?`📚 ${esc(c.title)} • `:""}${d.lessonTitle?`🎬 ${esc(d.lessonTitle)} • `:""}${fmtDT(d.at)}</div>
    <p class="meta mt" style="white-space:pre-line;font-size:14px;color:var(--ink)">${esc(d.q)}</p>
    ${d.photo?`<img src="${esc(d.photo)}" class="doubt-photo" alt="">`:""}
    ${d.answer?`<div class="answer-box"><b>👨‍🏫 Teacher ka Jawab</b><p style="white-space:pre-line">${esc(d.answer)}</p>
      <div class="meta">${fmtDT(d.answeredAt||d.at)}</div></div>`:""}
    ${admin?`<div class="flex mt">
      <button class="btn btn-mint btn-sm" onclick="doubtAnswerForm('${d.id}')">${d.answer?"✏️ Jawab Badlo":"💬 Jawab Do"}</button>
      <button class="btn btn-danger btn-sm" onclick="delDoubt('${d.id}')">🗑️</button></div>`:""}
  </div>`;
}
function renderDoubts(){
  const mine=[...myDoubts()].sort((a,b)=>b.at-a.at);
  $("#screen-doubts").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>❓ Mere Doubts</h3></div>
  <button class="btn btn-primary mb" onclick="doubtForm()">➕ Naya Doubt Poochho</button>
  ${mine.length?mine.map(d=>doubtCard(d,false)).join("")
    :`<div class="empty"><span class="big">❓</span>Abhi koi doubt nahi poochha hai.<br>Padhai me kahin atko to yahan sawal bhejo — teacher jawab dega.</div>`}`;
}
let doubtPhotoDraft="";
let doubtContext=null;
function doubtForm(){
  if(!me)return ensureLogin(()=>doubtForm());
  doubtPhotoDraft="";
  const courses=DB.courses.filter(c=>!isTestSeries(c));
  openModal(`<h3>❓ Doubt Poochho</h3>
  <label>Course Chuno</label>
  <select id="dbCourse"><option value="">— Koi course nahi / aam sawal —</option>
  ${courses.map(c=>`<option value="${c.id}" ${curCourse&&curCourse.id===c.id?"selected":""}>${esc(c.title)}</option>`).join("")}</select>
  <label>Apna Sawal Likho</label>
  <textarea id="dbQ" rows="4" placeholder="Jaise: Sir, is chapter ka ye sawal samajh nahi aaya...">${doubtContext&&doubtContext.lessonTitle?esc("Lesson: "+doubtContext.lessonTitle+"\nMera sawal: "):""}</textarea>
  <label>Photo Bhejni Hai? (sawal ki photo — optional)</label>
  <input type="file" id="dbFile" accept="image/*">
  <div id="dbPhotoPrev"></div>
  <button class="btn btn-primary mt" id="dbSend" onclick="submitDoubt()">📩 Doubt Bhejo</button>`);
  $("#dbFile").addEventListener("change",e=>{
    const f=e.target.files&&e.target.files[0];if(!f)return;
    compressImage(f,dataUrl=>{
      if(!dataUrl)return toast("Photo padh nahi paya — doosri photo try karo");
      doubtPhotoDraft=dataUrl;
      $("#dbPhotoPrev").innerHTML=`<img src="${dataUrl}" class="doubt-photo">`;
      toast("🖼️ Photo lag gayi");
    });
  });
}
async function submitDoubt(){
  const q=$("#dbQ").value.trim();
  if(q.length<5)return toast("Apna sawal thoda saaf likho");
  const btn=$("#dbSend");btn.disabled=true;btn.textContent="⏳ Bhej raha hai...";
  let photo=doubtPhotoDraft;
  if(photo&&photo.startsWith("data:")&&SB_ON){
    try{const blob=dataUrlToBlob(photo);
      photo=await uploadToStorage(new File([blob],"doubt.jpg",{type:blob.type||"image/jpeg"}),"doubts",
        pct=>{btn.textContent="⏳ Photo ja rahi hai... "+pct+"%";});
    }catch(e){console.warn("Doubt photo upload:",e.message);}
  }
  const d={id:uid(),mobile:me.mobile,name:me.name,courseId:$("#dbCourse").value||"",
    lessonTitle:(doubtContext&&doubtContext.lessonTitle)||"",
    q,photo:photo||"",at:Date.now(),answer:"",answeredAt:0};
  DB.settings.doubts=[d,...lmsArr("doubts")];
  pushLms("doubts");closeModal();
  toast("✅ Doubt bhej diya — jawab yahi milega");
  if(curScreen==="doubts")renderDoubts();else showScreen("doubts");
}
function doubtAnswerForm(id){
  const d=lmsArr("doubts").find(x=>x.id===id);if(!d)return;
  openModal(`<h3>💬 Doubt ka Jawab Do</h3>
  ${doubtCard(d,false)}
  <label>Jawab Likho</label>
  <textarea id="daAns" rows="4" placeholder="Student ko samjhakar jawab likho...">${esc(d.answer||"")}</textarea>
  <button class="btn btn-primary mt" onclick="saveDoubtAnswer('${id}')">💾 Jawab Bhejo</button>`);
}
function saveDoubtAnswer(id){
  const ans=$("#daAns").value.trim();if(ans.length<2)return toast("Jawab likho");
  const d=lmsArr("doubts").find(x=>x.id===id);if(!d)return;
  d.answer=ans;d.answeredAt=Date.now();
  pushLms("doubts");closeModal();toast("✅ Jawab bhej diya — student ko dikhega");renderAdmin();
}
function delDoubt(id){
  if(!confirm("Ye doubt hata dein?"))return;
  const d=lmsArr("doubts").find(x=>x.id===id);if(!d)return;
  d.deleted=true;d.answer=d.answer||"";d.answeredAt=Date.now();
  pushLms("doubts");toast("🗑️ Doubt hat gaya");renderAdmin();
}

// ---------- CURRENT AFFAIRS ----------
let affairQuizState=null;
function renderAffairs(){
  const list=[...lmsArr("currentAffairs")].sort((a,b)=>b.at-a.at);
  $("#screen-affairs").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>📰 Current Affairs — Roz ki Jankari</h3></div>`+
  (list.length?list.map(a=>`<button class="affair-card" onclick="openAffair('${a.id}')">
    ${a.photo?`<img src="${esc(a.photo)}" alt="">`:`<span class="affair-ico">📰</span>`}
    <span class="grow"><b>${esc(a.title)}</b>
    <span class="meta">${fmtDT(a.at)}${a.quiz&&a.quiz.length?` • 📝 ${a.quiz.length} sawal ka chhota quiz`:""}</span>
    <span class="meta affair-snip">${esc((a.body||"").slice(0,90))}${(a.body||"").length>90?"...":""}</span></span>
    <span class="arr">›</span></button>`).join("")
  :`<div class="empty"><span class="big">📰</span>Abhi koi current affairs post nahi hai.<br>Admin Panel › Aur › Current Affairs se roz ki jankari dalo.</div>`);
}
function openAffair(id){
  const a=lmsArr("currentAffairs").find(x=>x.id===id);if(!a)return;
  affairQuizState={id,answers:{},done:false};
  openModal(`<h3>📰 ${esc(a.title)}</h3>
  <p class="meta">${fmtDT(a.at)}</p>
  ${a.photo?`<img src="${esc(a.photo)}" class="affair-photo">`:""}
  <p class="meta mt" style="white-space:pre-line;font-size:14.5px;color:var(--ink);line-height:1.55">${esc(a.body||"")}</p>
  ${a.quiz&&a.quiz.length?`<div class="sec-head"><h3>📝 Chhota Quiz (${a.quiz.length} sawal)</h3></div>
  <div id="affairQuiz">${affairQuizHtml(a)}</div>`:""}
  <button class="btn btn-ghost mt" onclick="closeModal()">Band Karo</button>`);
}
function affairQuizHtml(a){
  const st=affairQuizState;
  return a.quiz.map((q,qi)=>`<div class="row-card" style="margin-bottom:10px">
    <b>${qi+1}. ${esc(q.q)}</b>
    ${q.options.map((o,oi)=>{
      let cls="q-opt";
      if(st.done){if(oi===q.answer)cls+=" right";else if(st.answers[qi]===oi)cls+=" wrong";}
      else if(st.answers[qi]===oi)cls+=" sel";
      return `<button class="${cls}" ${st.done?"disabled":""} onclick="affairPick(${qi},${oi})">${"ABCD"[oi]}. ${esc(o)}</button>`;
    }).join("")}
    ${st.done&&q.exp?`<p class="meta mt">💡 ${esc(q.exp)}</p>`:""}
  </div>`).join("")+
  (st.done?`<div class="info-box">🏆 Tumhara score: <b>${a.quiz.filter((q,qi)=>st.answers[qi]===q.answer).length}/${a.quiz.length}</b></div>`
    :`<button class="btn btn-primary" onclick="affairSubmit()">✅ Jawab Check Karo</button>`);
}
function affairPick(qi,oi){
  affairQuizState.answers[qi]=oi;
  const a=lmsArr("currentAffairs").find(x=>x.id===affairQuizState.id);
  if(a)$("#affairQuiz").innerHTML=affairQuizHtml(a);
}
function affairSubmit(){
  const a=lmsArr("currentAffairs").find(x=>x.id===affairQuizState.id);if(!a)return;
  if(Object.keys(affairQuizState.answers).length<a.quiz.length)return toast("Pehle saare sawalon ke jawab chuno");
  affairQuizState.done=true;
  if(me&&me.mobile){
    const score=a.quiz.filter((q,qi)=>affairQuizState.answers[qi]===q.answer).length;
    const cid="affairs:"+a.id;
    DB.quizAttempts=DB.quizAttempts.filter(x=>!(x.mobile===me.mobile&&x.courseId===cid));
    DB.quizAttempts.push({courseId:cid,mobile:me.mobile,score,total:a.quiz.length,at:Date.now()});
    saveDB();pushProgress(me.mobile,cid);
  }
  $("#affairQuiz").innerHTML=affairQuizHtml(a);
}

// ---------- E-BOOKS / STUDY MATERIAL LIBRARY ----------
const LIB_CATS=["E-Book","Notes","Previous Year Papers","Study Material"];
let libCat="Sab",libSearch="";
function libCats(){
  const extra=[...new Set(lmsArr("ebooks").map(b=>b.cat).filter(c=>c&&!LIB_CATS.includes(c)))];
  return ["Sab",...LIB_CATS,...extra];
}
function ebookCard(b){
  return `<button class="ebook-card" onclick="openEbook('${b.id}')">
    <span class="ebook-thumb">${b.thumb?`<img src="${esc(b.thumb)}" alt="">`:"📖"}</span>
    <span class="grow"><b>${esc(b.title)}</b>
    <span class="meta">📂 ${esc(b.cat||"Study Material")}${b.desc?`<br>${esc(b.desc.slice(0,70))}`:""}</span></span>
    <span class="arr">›</span></button>`;
}
function renderLibrary(){
  const list=lmsArr("ebooks").filter(b=>(libCat==="Sab"||b.cat===libCat)&&
    (!libSearch||(b.title+" "+(b.cat||"")+" "+(b.desc||"")).toLowerCase().includes(libSearch.toLowerCase())));
  $("#screen-library").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>📖 E-Books / Study Material</h3></div>
  <div class="searchbar" style="margin:0 0 6px"><input id="libSearch" placeholder="🔍 Book / Notes / Paper search karo" value="${esc(libSearch)}"></div>
  <div class="tabs scroll">${libCats().map(c=>`<button class="${libCat===c?'on':''}" onclick="libCat=decodeURIComponent('${encodeURIComponent(c)}');renderLibrary()">${c==="Previous Year Papers"?"📄 PYQ Papers":esc(c)}</button>`).join("")}</div>
  ${list.length?list.map(ebookCard).join("")
    :`<div class="empty"><span class="big">📖</span>${libSearch?"Is naam ki koi book nahi mili.":"Is section me abhi kuch nahi hai.<br>Admin Panel › Library se PDF/book dalo."}</div>`}`;
  const ls=$("#libSearch");
  if(ls)ls.addEventListener("input",e=>{libSearch=e.target.value;const v=e.target.value;renderLibrary();
    const i=$("#libSearch");i.focus();i.setSelectionRange(v.length,v.length);});
}
function openEbook(id){
  const b=lmsArr("ebooks").find(x=>x.id===id);if(!b)return;
  const bm=isBookmarked("ebook",b.id);
  openModal(`<h3>📖 ${esc(b.title)}</h3>
  <p class="meta">📂 ${esc(b.cat||"Study Material")}</p>
  ${b.desc?`<p class="meta mt" style="white-space:pre-line;font-size:14px;color:var(--ink)">${esc(b.desc)}</p>`:""}
  ${b.url?`${pdfPreviewHtml(b.title,b.url,"📖 Library")}
  <div class="flex mt">
    <button class="btn btn-ghost" onclick="downloadAndRecord('${esc(b.title.replace(/'/g,""))}','${esc(b.url)}','📖 Library','pdf')">⬇️ Download Karo</button>
    <button class="btn btn-ghost" onclick="toggleBookmarkEbook('${b.id}',this)">${bm?"🔖 Saved hai":"🔖 Bookmark"}</button>
  </div>`:`<div class="empty">⚠️ Is book ki file/link nahi hai.</div>`}
  <button class="btn btn-ghost mt" onclick="closeModal()">Band Karo</button>`);
}

// ---------- DOWNLOADS (isi phone par) ----------
function recordDownload(title,url,folder,kind){
  DB.downloads=Array.isArray(DB.downloads)?DB.downloads:[];
  DB.downloads=DB.downloads.filter(d=>d.url!==url);
  DB.downloads.unshift({id:uid(),title:title||"File",url,folder:folder||"Downloads",kind:kind||"pdf",at:Date.now()});
  DB.downloads=DB.downloads.slice(0,200);
  saveDB();
}
function downloadAndRecord(title,url,folder,kind){
  recordDownload(title,url,folder,kind);
  toast("⬇️ Download shuru — Downloads section me bhi milega");
  location.href=url;
}
function renderDownloads(){
  const list=Array.isArray(DB.downloads)?DB.downloads:[];
  const folders={};
  list.forEach(d=>{(folders[d.folder]=folders[d.folder]||[]).push(d);});
  $("#screen-downloads").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>⬇️ Mere Downloads</h3></div>`+
  (list.length?Object.entries(folders).map(([f,items])=>`
    <div class="sec-head"><h3>📁 ${esc(f)} (${items.length})</h3></div>
    ${items.map(d=>`<div class="mini-row">
      <span class="grow"><b>${d.kind==="video"?"🎬":"📄"} ${esc(d.title)}</b><small>${fmtDT(d.at)}</small></span>
      <button class="btn btn-ghost btn-sm" onclick="${d.kind==="pdf"?`openPdfViewer('${esc(d.title.replace(/'/g,""))}','${esc(d.url)}','${esc(d.folder.replace(/'/g,""))}')`:`location.href='${esc(d.url)}'`}">${d.kind==="pdf"?"📖 Padho":"Kholo"}</button>
      <button class="btn btn-danger btn-sm" onclick="delDownload('${d.id}')">🗑️</button></div>`).join("")}`).join("")
  :`<div class="empty"><span class="big">⬇️</span>Abhi kuch download nahi kiya hai.<br>Course ke PDF ya E-Book download karoge to yahan folder ke hisaab se dikhega.</div>`);
}
function delDownload(id){
  DB.downloads=(DB.downloads||[]).filter(d=>d.id!==id);saveDB();renderDownloads();
}

// ---------- BOOKMARKS (isi phone par) ----------
function isBookmarked(type,refId,lessonIdx){
  return (DB.bookmarks||[]).some(b=>b.type===type&&b.refId===refId&&(lessonIdx===undefined||b.lessonIdx===lessonIdx));
}
function toggleBookmarkLesson(btn){
  const c=curCourse;if(!c)return;
  const l=c.lessons[curLesson];if(!l)return;
  DB.bookmarks=Array.isArray(DB.bookmarks)?DB.bookmarks:[];
  const i=DB.bookmarks.findIndex(b=>b.type==="lesson"&&b.refId===c.id&&b.lessonIdx===curLesson);
  if(i>=0){DB.bookmarks.splice(i,1);toast("🔖 Bookmark hat gaya");}
  else{DB.bookmarks.unshift({id:uid(),type:"lesson",refId:c.id,lessonIdx:curLesson,
    title:l.t,courseTitle:c.title,at:Date.now()});toast("🔖 Bookmark save ho gaya");}
  saveDB();
  if(btn)btn.textContent=isBookmarked("lesson",c.id,curLesson)?"🔖 Saved hai":"🔖 Bookmark Karo";
}
function toggleBookmarkEbook(id,btn){
  const b=lmsArr("ebooks").find(x=>x.id===id);if(!b)return;
  DB.bookmarks=Array.isArray(DB.bookmarks)?DB.bookmarks:[];
  const i=DB.bookmarks.findIndex(x=>x.type==="ebook"&&x.refId===id);
  if(i>=0){DB.bookmarks.splice(i,1);toast("🔖 Bookmark hat gaya");}
  else{DB.bookmarks.unshift({id:uid(),type:"ebook",refId:id,title:b.title,courseTitle:b.cat||"Library",at:Date.now()});
    toast("🔖 Bookmark save ho gaya");}
  saveDB();
  if(btn)btn.textContent=isBookmarked("ebook",id)?"🔖 Saved hai":"🔖 Bookmark";
}
function renderBookmarks(){
  const wish=(typeof wishlist==="function"?wishlist():[]).map(courseById).filter(Boolean);
  const list=DB.bookmarks||[];
  $("#screen-bookmarks").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>🔖 Mere Bookmarks</h3></div>`+
  (wish.length?`<div class="sec-head"><h3>❤️ Wishlist Courses</h3></div><div class="grid">${wish.map(courseCard).join("")}</div>
   <div class="sec-head"><h3>🔖 Saved Lessons aur Books</h3></div>`:"")+
  (list.length?list.map(b=>`<div class="mini-row">
    <span class="grow"><b>${b.type==="ebook"?"📖":"🎬"} ${esc(b.title)}</b><small>${esc(b.courseTitle||"")} • ${fmtDT(b.at)}</small></span>
    <button class="btn btn-ghost btn-sm" onclick="openBookmark('${b.id}')">Kholo</button>
    <button class="btn btn-danger btn-sm" onclick="delBookmark('${b.id}')">🗑️</button></div>`).join("")
  :`<div class="empty"><span class="big">🔖</span>Abhi koi bookmark nahi hai.<br>Video dekhte waqt 🔖 Bookmark dabao, wo yahan save ho jayega.</div>`);
}
function openBookmark(id){
  const b=(DB.bookmarks||[]).find(x=>x.id===id);if(!b)return;
  if(b.type==="ebook")return openEbook(b.refId);
  const c=courseById(b.refId);
  if(!c)return toast("⚠️ Ye course ab nahi hai");
  if(!isEnrolled(c.id)&&!(c.lessons[b.lessonIdx]&&c.lessons[b.lessonIdx].demo)){
    openCourse(c.id);return toast("🔒 Pehle enroll karo, phir ye video khulega");
  }
  startLearn(c.id,b.lessonIdx||0);
}
function delBookmark(id){
  DB.bookmarks=(DB.bookmarks||[]).filter(b=>b.id!==id);saveDB();renderBookmarks();
}

// ---------- TEACHERS ----------
function teacherCard(t){
  const n=DB.courses.filter(c=>(c.meta||{}).teacherId===t.id).length;
  return `<button class="teacher-card" onclick="openTeacher('${t.id}')">
    <span class="teacher-ava">${t.photo?`<img src="${esc(t.photo)}" alt="">`:"👨‍🏫"}</span>
    <b>${esc(t.name)}</b><span class="meta">${esc(t.subject||"")}${n?`<br>📚 ${n} course`:""}</span></button>`;
}
function renderTeachers(){
  const list=lmsArr("teachers");
  $("#screen-teachers").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>👨‍🏫 Hamare Teachers</h3></div>`+
  (list.length?`<div class="teacher-grid">${list.map(teacherCard).join("")}</div>`
  :`<div class="empty"><span class="big">👨‍🏫</span>Abhi koi teacher nahi joda gaya hai.<br>Admin Panel › Aur › Teachers se teacher jodo.</div>`);
}
function openTeacher(id){
  const t=teacherById(id);if(!t)return;
  const courses=DB.courses.filter(c=>(c.meta||{}).teacherId===id);
  openModal(`<div style="text-align:center">
    <div class="teacher-ava big">${t.photo?`<img src="${esc(t.photo)}" alt="">`:"👨‍🏫"}</div>
    <h3 style="margin:8px 0 2px">${esc(t.name)}</h3>
    <p class="meta">${esc(t.subject||"")}</p></div>
  ${t.bio?`<p class="meta mt" style="white-space:pre-line;font-size:14px;color:var(--ink);line-height:1.55">${esc(t.bio)}</p>`:""}
  ${courses.length?`<div class="sec-head"><h3>📚 Inke Courses (${courses.length})</h3></div>
  <div class="grid">${courses.map(courseCard).join("")}</div>`:""}
  <button class="btn btn-ghost mt" onclick="closeModal()">Band Karo</button>`);
}

// ---------- JOB ALERTS ----------
function jobCard(j){
  const days=j.lastDate?Math.ceil((new Date(j.lastDate+"T23:59:59")-Date.now())/86400000):null;
  return `<button class="affair-card" onclick="openJob('${j.id}')">
    <span class="affair-ico">💼</span>
    <span class="grow"><b>${esc(j.title)}</b>
    <span class="meta">${j.lastDate?`📅 Aakhri tareekh: ${new Date(j.lastDate).toLocaleDateString("hi-IN",{day:"numeric",month:"long",year:"numeric"})}`:""}
    ${days!==null?(days<0?' • <span class="pill no">Samay khatm</span>':days<=7?` • <span class="pill wait">Sirf ${days} din bache</span>`:` • ${days} din bache`):""}</span></span>
    <span class="arr">›</span></button>`;
}
function renderJobs(){
  const list=sortedJobs();
  $("#screen-jobs").innerHTML=`<div class="sec-head" style="margin-top:2px"><h3>💼 Job Alerts — Naukri / Exam Suchna</h3></div>`+
  (list.length?list.map(jobCard).join("")
  :`<div class="empty"><span class="big">💼</span>Abhi koi job alert nahi hai.<br>Admin Panel › Aur › Job Alerts se suchna dalo.</div>`);
}
function openJob(id){
  const j=lmsArr("jobAlerts").find(x=>x.id===id);if(!j)return;
  openModal(`<h3>💼 ${esc(j.title)}</h3>
  ${j.lastDate?`<p class="meta">📅 Aakhri tareekh: <b>${new Date(j.lastDate).toLocaleDateString("hi-IN",{day:"numeric",month:"long",year:"numeric"})}</b></p>`:""}
  ${j.body?`<p class="meta mt" style="white-space:pre-line;font-size:14.5px;color:var(--ink);line-height:1.55">${esc(j.body)}</p>`:""}
  ${j.link?`<button class="btn btn-primary mt" onclick="location.href='${esc(j.link)}'">🌐 Apply / Jankari Kholo</button>`:""}
  <button class="btn btn-ghost mt" onclick="closeModal()">Band Karo</button>`);
}

// ---------- ADMIN: naye managers ----------
function photoFieldHtml(prefix,label){
  return `<label>${label}</label>
  <input type="file" id="${prefix}File" accept="image/*">
  <label>Ya Photo ka Link (URL)</label>
  <input id="${prefix}Url" placeholder="https://... photo ka link">
  <div id="${prefix}Prev"></div>`;
}
function wirePhotoField(prefix,draft){
  const fileEl=$("#"+prefix+"File"),urlEl=$("#"+prefix+"Url"),prev=$("#"+prefix+"Prev");
  const show=()=>{if(prev)prev.innerHTML=draft.photo?`<img src="${esc(draft.photo)}" class="doubt-photo">`:"";};
  if(urlEl){urlEl.value=draft.photo&&!draft.photo.startsWith("data:")?draft.photo:"";
    urlEl.addEventListener("input",e=>{draft.photo=e.target.value.trim();show();});}
  if(fileEl)fileEl.addEventListener("change",e=>{
    const f=e.target.files&&e.target.files[0];if(!f)return;
    compressImage(f,dataUrl=>{
      if(!dataUrl)return toast("Photo padh nahi paya — doosri photo try karo");
      draft.photo=dataUrl;if(urlEl)urlEl.value="";show();toast("🖼️ Photo lag gayi");
    });
  });
  show();
}
async function uploadPhotoDraft(draft,folder,btn){
  if(draft.photo&&draft.photo.startsWith("data:")&&SB_ON){
    try{const blob=dataUrlToBlob(draft.photo);
      draft.photo=await uploadToStorage(new File([blob],"photo.jpg",{type:blob.type||"image/jpeg"}),folder,
        pct=>{if(btn)btn.textContent="⏳ Photo upload ho rahi hai... "+pct+"%";});
    }catch(e){console.warn("Photo upload:",e.message);}
  }
  return draft.photo||"";
}
// --- Live class admin ---
let liveDraft=null;
function liveForm(id){
  const lc=id?lmsArr("liveClasses").find(x=>x.id===id):null;
  liveDraft={thumb:lc?lc.thumb||"":""};
  const dt=lc?new Date(lc.startAt):new Date(Date.now()+3600000);
  const pad=n=>String(n).padStart(2,"0");
  const dtVal=`${dt.getFullYear()}-${pad(dt.getMonth()+1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  openModal(`<h3>${lc?"✏️ Live Class Edit Karo":"🔴 Live Class Schedule Karo"}</h3>
  <label>Class ka Naam</label><input id="lvTitle" value="${esc(lc?lc.title:"")}" placeholder="Jaise: Urdu Grammar — Live Doubt Class">
  <label>Teacher Chuno</label>
  <select id="lvTeacher"><option value="">— Teacher nahi / baad me —</option>
  ${lmsArr("teachers").map(t=>`<option value="${t.id}" ${lc&&lc.teacherId===t.id?"selected":""}>${esc(t.name)} (${esc(t.subject||"")})</option>`).join("")}</select>
  <label>Course se Jodo (optional)</label>
  <select id="lvCourse"><option value="">— Koi course nahi —</option>
  ${DB.courses.filter(c=>!isTestSeries(c)).map(c=>`<option value="${c.id}" ${lc&&lc.courseId===c.id?"selected":""}>${esc(c.title)}</option>`).join("")}</select>
  <div class="flex"><div><label>📅 Date aur Samay</label><input type="datetime-local" id="lvWhen" value="${dtVal}"></div>
  <div><label>⏱️ Kitni Der (minute)</label><input type="number" id="lvDur" value="${lc?lc.durationMin||60:60}" min="5"></div></div>
  <label>▶️ Video Link (YouTube Live / YouTube video / MP4 link)</label>
  <input id="lvLink" value="${esc(lc?lc.link||"":"")}" placeholder="https://youtube.com/live/... ya video ka link">
  <p class="meta">ℹ️ Samay aane par class par 🔴 LIVE badge lagega; samay ke baad wahi class Recorded me dikhegi.</p>
  ${photoFieldHtml("lv","🖼️ Class ki Photo (optional)")}
  <label>Class ke baare me</label><textarea id="lvDesc" rows="2" placeholder="Is class me kya padhaya jayega...">${esc(lc?lc.desc||"":"")}</textarea>
  <button class="btn btn-primary mt" id="lvSave" onclick="saveLive('${id||""}')">💾 Save Karo</button>`);
  liveDraft.photo=liveDraft.thumb;
  wirePhotoField("lv",liveDraft);
}
async function saveLive(id){
  const title=$("#lvTitle").value.trim();if(title.length<3)return toast("Class ka naam likho");
  const when=$("#lvWhen").value;if(!when)return toast("Date aur samay chuno");
  const link=$("#lvLink").value.trim();
  if(link&&!validHttpUrl(link))return toast("Sahi video link dalo (https:// se shuru ho)");
  const yt=link?parseYt(link):null;
  const btn=$("#lvSave");btn.disabled=true;
  const thumb=await uploadPhotoDraft(liveDraft,"live",btn);
  const t=teacherById($("#lvTeacher").value);
  const data={title,teacherId:$("#lvTeacher").value||"",teacherName:t?t.name:"",
    courseId:$("#lvCourse").value||"",startAt:new Date(when).getTime(),
    durationMin:Math.max(5,+$("#lvDur").value||60),link,
    videoId:yt&&yt.video?yt.video:"",playlistId:yt&&yt.playlist&&!yt.video?yt.playlist:"",
    thumb,desc:$("#lvDesc").value.trim()};
  let list=lmsArr("liveClasses");
  if(id){const lc=list.find(x=>x.id===id);if(lc)Object.assign(lc,data);}
  else list=[{id:uid(),...data},...list];
  DB.settings.liveClasses=list;
  pushLms("liveClasses");closeModal();toast("🔴 Live class save ho gayi — sab students ko dikhegi");renderAdmin();
}
function delLive(id){
  if(!confirm("Ye live class hata dein?"))return;
  DB.settings.liveClasses=lmsArr("liveClasses").filter(x=>x.id!==id);
  pushLms("liveClasses");toast("🗑️ Live class hat gayi");renderAdmin();
}
// --- E-book admin ---
let ebookDraft=null;
function ebookForm(id){
  const b=id?lmsArr("ebooks").find(x=>x.id===id):null;
  ebookDraft={photo:b?b.thumb||"":"",fileUrl:"",fileName:b?b.fileName||"":""};
  openModal(`<h3>${b?"✏️ Book Edit Karo":"📖 E-Book / PDF Jodo"}</h3>
  <label>Book / PDF ka Naam</label><input id="ebTitle" value="${esc(b?b.title:"")}" placeholder="Jaise: BPSC TRE Urdu Notes PDF">
  <label>Category</label>
  <select id="ebCat">${LIB_CATS.map(c=>`<option ${b&&b.cat===c?"selected":""}>${esc(c)}</option>`).join("")}</select>
  <label>📄 PDF File Upload Karo (phone se)</label>
  <input type="file" id="ebFile" accept="application/pdf,.pdf">
  <div id="ebFileInfo" class="meta">${b&&b.url?`Abhi ki file: ${esc(b.fileName||b.url)}`:""}</div>
  <label>Ya PDF ka Link (URL) Dalo</label>
  <input id="ebUrl" value="${esc(b&&b.url&&!b.url.includes("/storage/v1/")?b.url:"")}" placeholder="https://... PDF ka link">
  ${photoFieldHtml("eb","🖼️ Cover Photo (optional)")}
  <label>Book ke baare me</label><textarea id="ebDesc" rows="2" placeholder="Isme kya hai...">${esc(b?b.desc||"":"")}</textarea>
  <button class="btn btn-primary mt" id="ebSave" onclick="saveEbook('${id||""}')">💾 Save Karo</button>`);
  wirePhotoField("eb",ebookDraft);
  $("#ebFile").addEventListener("change",e=>{
    const f=e.target.files&&e.target.files[0];if(!f)return;
    ebookDraft.file=f;ebookDraft.fileName=f.name;
    $("#ebFileInfo").textContent="📄 "+f.name+" ("+(f.size/1048576).toFixed(1)+" MB) — Save dabane par server par jayegi";
  });
}
async function saveEbook(id){
  const title=$("#ebTitle").value.trim();if(title.length<3)return toast("Book ka naam likho");
  const btn=$("#ebSave");btn.disabled=true;
  let url=$("#ebUrl").value.trim();
  const old=id?lmsArr("ebooks").find(x=>x.id===id):null;
  if(ebookDraft.file){
    try{btn.textContent="⏳ PDF server par ja rahi hai...";
      url=await uploadToStorage(ebookDraft.file,"ebooks",
        pct=>{btn.textContent="⏳ PDF upload ho rahi hai... "+pct+"%";});
    }catch(e){btn.disabled=false;btn.textContent="💾 Save Karo";return toast("⚠️ "+e.message);}
  }else if(!url&&old)url=old.url||"";
  if(!url){btn.disabled=false;btn.textContent="💾 Save Karo";return toast("PDF file chuno ya PDF ka link dalo");}
  if(!validHttpUrl(url)){btn.disabled=false;btn.textContent="💾 Save Karo";return toast("Sahi PDF link dalo (https:// se shuru ho)");}
  const thumb=await uploadPhotoDraft(ebookDraft,"ebooks",btn);
  const data={title,cat:$("#ebCat").value,url,fileName:ebookDraft.fileName||(old?old.fileName||"":""),
    thumb,desc:$("#ebDesc").value.trim()};
  let list=lmsArr("ebooks");
  if(id){const b=list.find(x=>x.id===id);if(b)Object.assign(b,data);}
  else list=[{id:uid(),at:Date.now(),...data},...list];
  DB.settings.ebooks=list;
  pushLms("ebooks");closeModal();toast("📖 Book save ho gayi — Library me sabko dikhegi");renderAdmin();
}
function delEbook(id){
  if(!confirm("Ye book/PDF hata dein?"))return;
  const b=lmsArr("ebooks").find(x=>x.id===id);
  DB.settings.ebooks=lmsArr("ebooks").filter(x=>x.id!==id);
  pushLms("ebooks");
  if(b)deleteFromStorage([b.url,b.thumb]);
  toast("🗑️ Book hat gayi");renderAdmin();
}
// --- Teacher admin ---
let teacherDraft=null;
function teacherForm(id){
  const t=id?teacherById(id):null;
  teacherDraft={photo:t?t.photo||"":""};
  openModal(`<h3>${t?"✏️ Teacher Edit Karo":"👨‍🏫 Teacher Jodo"}</h3>
  ${lmsArr("teachers").length&&!t?`<p class="meta">Abhi ke teachers:</p>
  ${lmsArr("teachers").map(x=>`<div class="mini-row"><span class="grow"><b>${esc(x.name)}</b><small>${esc(x.subject||"")}</small></span>
    <button class="btn btn-ghost btn-sm" onclick="teacherForm('${x.id}')">✏️</button>
    <button class="btn btn-danger btn-sm" onclick="delTeacher('${x.id}')">🗑️</button></div>`).join("")}`:""}
  <label>Teacher ka Naam</label><input id="tcName" value="${esc(t?t.name:"")}" placeholder="Jaise: Salman Sir">
  <label>Subject</label><input id="tcSubject" value="${esc(t?t.subject||"":"")}" placeholder="Jaise: Urdu, GS">
  ${photoFieldHtml("tc","🖼️ Teacher ki Photo")}
  <label>Teacher ke baare me</label><textarea id="tcBio" rows="3" placeholder="Tajurba, padhai, khaasiyat...">${esc(t?t.bio||"":"")}</textarea>
  <button class="btn btn-primary mt" id="tcSave" onclick="saveTeacher('${id||""}')">💾 Save Karo</button>
  ${t?`<button class="btn btn-ghost mt" onclick="teacherForm()">↩️ Naya Teacher par Wapas</button>`:""}`);
  wirePhotoField("tc",teacherDraft);
}
async function saveTeacher(id){
  const name=$("#tcName").value.trim();if(name.length<2)return toast("Teacher ka naam likho");
  const btn=$("#tcSave");btn.disabled=true;
  const photo=await uploadPhotoDraft(teacherDraft,"teachers",btn);
  const data={name,subject:$("#tcSubject").value.trim(),photo,bio:$("#tcBio").value.trim()};
  let list=lmsArr("teachers");
  if(id){const t=list.find(x=>x.id===id);if(t)Object.assign(t,data);}
  else list=[...list,{id:uid(),...data}];
  DB.settings.teachers=list;
  pushLms("teachers");closeModal();toast("👨‍🏫 Teacher save ho gaya");renderAdmin();
}
function delTeacher(id){
  if(!confirm("Ye teacher hata dein?"))return;
  DB.settings.teachers=lmsArr("teachers").filter(x=>x.id!==id);
  pushLms("teachers");toast("🗑️ Teacher hat gaya");teacherForm();
}
// --- Current affairs admin ---
let affairDraft=null;
function affairForm(id){
  const a=id?lmsArr("currentAffairs").find(x=>x.id===id):null;
  affairDraft={photo:a?a.photo||"":""};
  const quiz=a&&a.quiz?a.quiz:[];
  openModal(`<h3>${a?"✏️ Post Edit Karo":"📰 Current Affairs Post Dalo"}</h3>
  ${lmsArr("currentAffairs").length&&!a?`<p class="meta">Abhi ki posts:</p>
  ${[...lmsArr("currentAffairs")].sort((x,y)=>y.at-x.at).slice(0,10).map(x=>`<div class="mini-row"><span class="grow"><b>${esc(x.title)}</b><small>${fmtDT(x.at)}</small></span>
    <button class="btn btn-ghost btn-sm" onclick="affairForm('${x.id}')">✏️</button>
    <button class="btn btn-danger btn-sm" onclick="delAffair('${x.id}')">🗑️</button></div>`).join("")}`:""}
  <label>Title</label><input id="caTitle" value="${esc(a?a.title:"")}" placeholder="Jaise: Aaj ki badi khabrein — 13 December">
  <label>Jankari Likho</label><textarea id="caBody" rows="5" placeholder="Roz ki khabar / current affairs yahan likho...">${esc(a?a.body||"":"")}</textarea>
  ${photoFieldHtml("ca","🖼️ Photo (optional)")}
  <div class="sec-head"><h3>📝 Chhota Quiz (optional — 3 sawal tak)</h3></div>
  ${[0,1,2].map(i=>{const q=quiz[i]||{q:"",options:["","","",""],answer:0,exp:""};return `
  <div class="row-card" style="margin-bottom:10px"><b>Sawal ${i+1}</b>
    <input id="caQ${i}" value="${esc(q.q)}" placeholder="Sawal likho (khaali chhoda to ye sawal nahi jayega)">
    ${[0,1,2,3].map(oi=>`<input id="caQ${i}O${oi}" value="${esc(q.options[oi]||"")}" placeholder="Option ${"ABCD"[oi]}">`).join("")}
    <label>Sahi Jawab</label>
    <select id="caQ${i}A">${[0,1,2,3].map(oi=>`<option value="${oi}" ${q.answer===oi?"selected":""}>${"ABCD"[oi]}</option>`).join("")}</select>
    <input id="caQ${i}E" value="${esc(q.exp||"")}" placeholder="Jawab ki wajah (optional)">
  </div>`;}).join("")}
  <button class="btn btn-primary mt" id="caSave" onclick="saveAffair('${id||""}')">💾 Post Karo</button>
  ${a?`<button class="btn btn-ghost mt" onclick="affairForm()">↩️ Nayi Post par Wapas</button>`:""}`);
  wirePhotoField("ca",affairDraft);
}
async function saveAffair(id){
  const title=$("#caTitle").value.trim();if(title.length<3)return toast("Title likho");
  const quiz=[];
  for(let i=0;i<3;i++){
    const q=$("#caQ"+i).value.trim();if(!q)continue;
    const options=[0,1,2,3].map(oi=>$("#caQ"+i+"O"+oi).value.trim());
    if(options.some(o=>!o))return toast("Sawal "+(i+1)+" ke chaaro option bharo");
    quiz.push({q,options,answer:+$("#caQ"+i+"A").value,exp:$("#caQ"+i+"E").value.trim()});
  }
  const btn=$("#caSave");btn.disabled=true;
  const photo=await uploadPhotoDraft(affairDraft,"affairs",btn);
  const data={title,body:$("#caBody").value.trim(),photo,quiz};
  let list=lmsArr("currentAffairs");
  if(id){const a=list.find(x=>x.id===id);if(a)Object.assign(a,data);}
  else list=[{id:uid(),at:Date.now(),...data},...list];
  DB.settings.currentAffairs=list;
  pushLms("currentAffairs");closeModal();toast("📰 Post ho gaya — sab students ko dikhega");renderAdmin();
}
function delAffair(id){
  if(!confirm("Ye post hata dein?"))return;
  DB.settings.currentAffairs=lmsArr("currentAffairs").filter(x=>x.id!==id);
  pushLms("currentAffairs");toast("🗑️ Post hat gaya");affairForm();
}
// --- Job alert admin ---
function jobForm(id){
  const j=id?lmsArr("jobAlerts").find(x=>x.id===id):null;
  openModal(`<h3>${j?"✏️ Job Alert Edit Karo":"💼 Job Alert Dalo"}</h3>
  ${lmsArr("jobAlerts").length&&!j?`<p class="meta">Abhi ke alerts:</p>
  ${lmsArr("jobAlerts").map(x=>`<div class="mini-row"><span class="grow"><b>${esc(x.title)}</b><small>${x.lastDate?"Aakhri tareekh: "+esc(x.lastDate):""}</small></span>
    <button class="btn btn-ghost btn-sm" onclick="jobForm('${x.id}')">✏️</button>
    <button class="btn btn-danger btn-sm" onclick="delJob('${x.id}')">🗑️</button></div>`).join("")}`:""}
  <label>Title</label><input id="jbTitle" value="${esc(j?j.title:"")}" placeholder="Jaise: BPSC TRE 4.0 — Form bharna shuru">
  <label>📅 Aakhri Tareekh (Last Date)</label><input type="date" id="jbDate" value="${esc(j?j.lastDate||"":"")}">
  <label>Jankari Likho</label><textarea id="jbBody" rows="4" placeholder="Pad, yogayata, fees, khaas baatein...">${esc(j?j.body||"":"")}</textarea>
  <label>Apply / Jankari ka Link</label><input id="jbLink" value="${esc(j?j.link||"":"")}" placeholder="https://...">
  <button class="btn btn-primary mt" onclick="saveJob('${id||""}')">💾 Save Karo</button>
  ${j?`<button class="btn btn-ghost mt" onclick="jobForm()">↩️ Naya Alert par Wapas</button>`:""}`);
}
function saveJob(id){
  const title=$("#jbTitle").value.trim();if(title.length<3)return toast("Title likho");
  const link=$("#jbLink").value.trim();
  if(link&&!validHttpUrl(link))return toast("Sahi link dalo (https:// se shuru ho) ya khaali chhodo");
  const data={title,lastDate:$("#jbDate").value||"",body:$("#jbBody").value.trim(),link};
  let list=lmsArr("jobAlerts");
  if(id){const j=list.find(x=>x.id===id);if(j)Object.assign(j,data);}
  else list=[{id:uid(),at:Date.now(),...data},...list];
  DB.settings.jobAlerts=list;
  pushLms("jobAlerts");closeModal();toast("💼 Job alert save ho gaya");renderAdmin();
}
function delJob(id){
  if(!confirm("Ye job alert hata dein?"))return;
  DB.settings.jobAlerts=lmsArr("jobAlerts").filter(x=>x.id!==id);
  pushLms("jobAlerts");toast("🗑️ Job alert hat gaya");jobForm();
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
