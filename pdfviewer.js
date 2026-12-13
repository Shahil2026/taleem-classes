// ================= In-App PDF Viewer (PDF.js) =================
// E-Book / Notes / PYQ / class PDF — sab app ke ANDAR khulta hai,
// direct download nahi hota. Download sirf alag Download button se.
"use strict";
const PDFJS_SOURCES=[
  {lib:"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
   worker:"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"},
  {lib:"https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
   worker:"https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js"}
];
let pdfJsPromise=null;
function loadPdfJs(){
  if(window.pdfjsLib)return Promise.resolve(window.pdfjsLib);
  if(pdfJsPromise)return pdfJsPromise;
  pdfJsPromise=(async()=>{
    let lastErr=null;
    for(const src of PDFJS_SOURCES){
      try{
        await new Promise((res,rej)=>{
          const s=document.createElement("script");
          s.src=src.lib;s.onload=res;s.onerror=()=>rej(new Error("load fail"));
          document.head.appendChild(s);
        });
        if(window.pdfjsLib){
          window.pdfjsLib.GlobalWorkerOptions.workerSrc=src.worker;
          return window.pdfjsLib;
        }
      }catch(e){lastErr=e;}
    }
    pdfJsPromise=null;
    throw lastErr||new Error("PDF reader load nahi hua");
  })();
  return pdfJsPromise;
}

let pdfState=null; // {title,url,folder,doc,page,zoom,rendered:Set,observer,loadingTask}
function pdfViewerOpen(){return !!pdfState;}
window.pdfViewerOpen=pdfViewerOpen;

function pdfPreviewHtml(title,url,folder){
  const t=String(title||"PDF Notes").replace(/'/g,"");
  const f=String(folder||"PDF").replace(/'/g,"");
  return `<div class="pdf-preview-card">
    <div class="pdf-preview-ico">📄</div>
    <div class="grow"><b>${esc(title||"PDF Notes")}</b>
    <span class="meta">App ke andar padho — page palto, zoom karo</span></div>
    <button class="btn btn-primary btn-sm" onclick="openPdfViewer('${esc(t)}','${esc(url)}','${esc(f)}')">📖 PDF Padho</button>
  </div>`;
}
window.pdfPreviewHtml=pdfPreviewHtml;

function ensurePdfViewerDom(){
  if(document.getElementById("pdfViewer"))return;
  const el=document.createElement("div");
  el.id="pdfViewer";el.className="hidden";
  el.innerHTML=`
  <div class="pdfv-head">
    <button class="pdfv-icon" onclick="closePdfViewer()" title="Band karo">✕</button>
    <div class="pdfv-title" id="pdfvTitle">PDF</div>
    <button class="pdfv-icon" onclick="pdfDownloadCurrent()" title="Download">⬇️</button>
  </div>
  <div class="pdfv-tools">
    <button class="pdfv-btn" onclick="pdfGoPage(pdfState.page-1)">‹ Pichla</button>
    <span class="pdfv-pagebox"><input id="pdfvPageInput" type="number" min="1" inputmode="numeric"
      onchange="pdfGoPage(parseInt(this.value,10))"> / <span id="pdfvTotal">–</span></span>
    <button class="pdfv-btn" onclick="pdfGoPage(pdfState.page+1)">Agla ›</button>
    <span class="pdfv-sep"></span>
    <button class="pdfv-btn" onclick="pdfZoom(-0.25)" title="Chhota karo">−</button>
    <span id="pdfvZoomLabel" class="pdfv-zoom">100%</span>
    <button class="pdfv-btn" onclick="pdfZoom(0.25)" title="Bada karo">+</button>
    <button class="pdfv-btn" onclick="pdfZoomFit()" title="Screen par fit">⛶ Fit</button>
  </div>
  <div class="pdfv-progress"><span id="pdfvProgressBar"></span></div>
  <div id="pdfvBody" class="pdfv-body"></div>`;
  document.body.appendChild(el);
  const body=el.querySelector("#pdfvBody");
  body.addEventListener("scroll",()=>{
    if(!pdfState||!pdfState.doc)return;
    const pages=[...body.querySelectorAll(".pdfv-page")];
    let best=pdfState.page,bestDist=1e9;
    const top=body.scrollTop+80;
    pages.forEach(p=>{
      const d=Math.abs(p.offsetTop-top);
      if(d<bestDist){bestDist=d;best=parseInt(p.dataset.page,10);}
    });
    if(best!==pdfState.page){pdfState.page=best;pdfSyncToolbar();pdfSavePlace();}
  },{passive:true});
}

function pdfSavePlace(){
  if(!pdfState)return;
  try{localStorage.setItem("tc_pdf_place_"+pdfState.url,String(pdfState.page));}catch(e){}
}
function pdfSyncToolbar(){
  if(!pdfState)return;
  const inp=document.getElementById("pdfvPageInput");
  if(inp&&document.activeElement!==inp)inp.value=pdfState.page;
  const tot=document.getElementById("pdfvTotal");
  if(tot)tot.textContent=pdfState.doc?pdfState.doc.numPages:"–";
  const zl=document.getElementById("pdfvZoomLabel");
  if(zl)zl.textContent=Math.round(pdfState.zoom*100)+"%";
  const bar=document.getElementById("pdfvProgressBar");
  if(bar&&pdfState.doc)bar.style.width=(pdfState.page/pdfState.doc.numPages*100)+"%";
}

async function openPdfViewer(title,url,folder){
  if(!url){toast("⚠️ Is PDF ka link nahi hai");return;}
  ensurePdfViewerDom();
  closePdfViewer(true);
  const saved=parseInt(localStorage.getItem("tc_pdf_place_"+url)||"1",10);
  pdfState={title:title||"PDF",url,folder:folder||"PDF",doc:null,page:isNaN(saved)?1:saved,
    zoom:1,rendered:new Set(),rendering:new Set(),observer:null,loadingTask:null,gen:Date.now()};
  const gen=pdfState.gen;
  document.getElementById("pdfvTitle").textContent=pdfState.title;
  const body=document.getElementById("pdfvBody");
  body.innerHTML=`<div class="pdfv-loading"><div class="pdfv-spinner"></div>
    <p>📄 PDF khul raha hai...</p><small>App ke andar hi padhoge, download nahi hoga</small></div>`;
  document.getElementById("pdfViewer").classList.remove("hidden");
  pdfSyncToolbar();
  try{
    const lib=await loadPdfJs();
    if(!pdfState||pdfState.gen!==gen)return;
    pdfState.loadingTask=lib.getDocument({url,rangeChunkSize:262144,disableAutoFetch:false});
    pdfState.loadingTask.onProgress=p=>{
      if(!pdfState||pdfState.gen!==gen)return;
      const el=body.querySelector(".pdfv-loading small");
      if(el&&p&&p.total)el.textContent="Load ho raha hai... "+Math.round(p.loaded/p.total*100)+"%";
    };
    const doc=await pdfState.loadingTask.promise;
    if(!pdfState||pdfState.gen!==gen){try{doc.destroy();}catch(e){}return;}
    pdfState.doc=doc;
    if(pdfState.page>doc.numPages)pdfState.page=1;
    body.innerHTML="";
    for(let i=1;i<=doc.numPages;i++){
      const wrap=document.createElement("div");
      wrap.className="pdfv-page";wrap.dataset.page=i;
      wrap.innerHTML=`<div class="pdfv-page-num">Page ${i} / ${doc.numPages}</div>
        <div class="pdfv-canvas-box"><div class="pdfv-page-loading">⏳ Page ${i} load ho raha hai...</div></div>`;
      body.appendChild(wrap);
    }
    pdfState.observer=new IntersectionObserver(entries=>{
      entries.forEach(en=>{if(en.isIntersecting)pdfRenderPage(parseInt(en.target.dataset.page,10));});
    },{root:body,rootMargin:"600px 0px"});
    body.querySelectorAll(".pdfv-page").forEach(p=>pdfState.observer.observe(p));
    pdfSyncToolbar();
    if(pdfState.page>1)setTimeout(()=>pdfGoPage(pdfState.page,true),60);
    else pdfRenderPage(1);
  }catch(e){
    if(!pdfState||pdfState.gen!==gen)return;
    body.innerHTML=`<div class="pdfv-error">
      <div style="font-size:44px">📄</div>
      <h3>PDF yahan nahi khul paya</h3>
      <p>Internet check karke dobara try karo. Chaaho to doosre viewer me kholo ya download karke padho.</p>
      <button class="btn btn-primary mt" onclick="openPdfViewer(pdfState.title,pdfState.url,pdfState.folder)">🔄 Dobara Try Karo</button>
      <button class="btn btn-ghost mt" onclick="pdfGoogleFallback()">🌐 Doosre Viewer me Kholo</button>
      <button class="btn btn-mint mt" onclick="pdfDownloadCurrent()">⬇️ PDF Download Karo</button>
    </div>`;
  }
}
window.openPdfViewer=openPdfViewer;

async function pdfRenderPage(num){
  if(!pdfState||!pdfState.doc||num<1||num>pdfState.doc.numPages)return;
  const key=num+"@"+pdfState.zoom;
  if(pdfState.rendered.has(key)||pdfState.rendering.has(key))return;
  pdfState.rendering.add(key);
  const gen=pdfState.gen,zoom=pdfState.zoom;
  try{
    const page=await pdfState.doc.getPage(num);
    if(!pdfState||pdfState.gen!==gen)return;
    const body=document.getElementById("pdfvBody");
    const wrap=body.querySelector(`.pdfv-page[data-page="${num}"] .pdfv-canvas-box`);
    if(!wrap)return;
    const base=page.getViewport({scale:1});
    const avail=Math.max(280,Math.min(body.clientWidth-20,900));
    const fit=avail/base.width;
    const dpr=Math.min(window.devicePixelRatio||1,2);
    const viewport=page.getViewport({scale:fit*zoom*dpr});
    const canvas=document.createElement("canvas");
    canvas.width=Math.floor(viewport.width);canvas.height=Math.floor(viewport.height);
    canvas.style.width=Math.floor(viewport.width/dpr)+"px";
    canvas.style.height=Math.floor(viewport.height/dpr)+"px";
    canvas.className="pdfv-canvas";
    await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
    if(!pdfState||pdfState.gen!==gen||pdfState.zoom!==zoom)return;
    wrap.innerHTML="";wrap.appendChild(canvas);
    pdfState.rendered.add(key);
  }catch(e){/* page dobara scroll par try hoga */}
  finally{if(pdfState)pdfState.rendering.delete(key);}
}

function pdfGoPage(num,instant){
  if(!pdfState||!pdfState.doc)return;
  num=Math.max(1,Math.min(pdfState.doc.numPages,num||1));
  pdfState.page=num;pdfSyncToolbar();pdfSavePlace();
  const body=document.getElementById("pdfvBody");
  const target=body.querySelector(`.pdfv-page[data-page="${num}"]`);
  if(target)body.scrollTo({top:target.offsetTop-8,behavior:instant?"auto":"smooth"});
  pdfRenderPage(num);
}
window.pdfGoPage=pdfGoPage;

function pdfZoom(delta){
  if(!pdfState)return;
  pdfState.zoom=Math.max(0.5,Math.min(3,Math.round((pdfState.zoom+delta)*100)/100));
  pdfState.rendered.clear();
  document.querySelectorAll("#pdfvBody .pdfv-canvas-box").forEach((box,i)=>{
    box.innerHTML=`<div class="pdfv-page-loading">⏳ Page ${i+1} load ho raha hai...</div>`;
  });
  pdfSyncToolbar();
  setTimeout(()=>pdfGoPage(pdfState.page,true),30);
}
window.pdfZoom=pdfZoom;
function pdfZoomFit(){if(pdfState){pdfState.zoom=1;pdfZoom(0);}}
window.pdfZoomFit=pdfZoomFit;

function pdfDownloadCurrent(){
  if(!pdfState)return;
  if(typeof downloadAndRecord==="function")
    downloadAndRecord(pdfState.title,pdfState.url,pdfState.folder,"pdf");
  else location.href=pdfState.url;
}
window.pdfDownloadCurrent=pdfDownloadCurrent;

function pdfGoogleFallback(){
  if(!pdfState)return;
  const body=document.getElementById("pdfvBody");
  body.innerHTML=`<iframe class="pdfv-gframe" src="https://docs.google.com/viewer?embedded=true&url=${encodeURIComponent(pdfState.url)}"></iframe>`;
}
window.pdfGoogleFallback=pdfGoogleFallback;

function closePdfViewer(silent){
  const el=document.getElementById("pdfViewer");
  if(el)el.classList.add("hidden");
  if(pdfState){
    if(pdfState.observer)try{pdfState.observer.disconnect();}catch(e){}
    if(pdfState.loadingTask)try{pdfState.loadingTask.destroy();}catch(e){}
    else if(pdfState.doc)try{pdfState.doc.destroy();}catch(e){}
    pdfState=null;
  }
}
window.closePdfViewer=closePdfViewer;
