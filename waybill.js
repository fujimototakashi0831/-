// 発送の記録に付ける送り状（PDF・写真）。案件の「発送」の1行（batch）の sls に入る：
//   sls:[{k:目印, no:"送り状No（複数は・区切り）", img:"写真タブのID", pdf:["写真タブのID",…], pg:ページ数, name:ファイル名, chk:番号に自信がないとき1, co:運送会社（CO のどれか）}]
// 画像（1ページ目）と元のPDFはシートの「写真」タブに工程名＝「送り状」で入れる。送り終わるまで img は "tmp:<k>"。
// PDFを読む部品（lib/）は大きいので、送り状を入れたとき・開いたときだけ読み込む。
const WB=(()=>{
const ITEM="送り状",PIECE=880000,MAXPDF=6*1024*1024; // 1行は26列（Zまで）に収める：45,000字×20マス以内
const E=s=>esc(s),q=s=>document.querySelector(s);
const on=()=>!!(window.Cloud&&Cloud.enabled&&Cloud.photoAdd);
const IMG={},TMP={},DONE={},REG={}; // IMG: 画像ID→data URL, TMP: 送る前の中身, DONE: 送り終わったID, REG: 表示中の送り状
const isPdf=f=>/pdf$/i.test(f.type)||/\.pdf$/i.test(f.name);
const all=b=>(b&&b.sls)||[];
const each=(o,fn)=>(o&&o.materials||[]).forEach(m=>(m.batches||[]).forEach(b=>all(b).forEach(s=>fn(s,b,m))));
const idsOf=o=>{const r=[];each(o,s=>r.push(s.img,...(s.pdf||[])));return r.filter(x=>x&&!x.startsWith("tmp:"))};

/* ---------- PDFを読む ---------- */
let PJ=null;const base=()=>new URL("lib/",document.baseURI).href;
const pdfjs=()=>PJ=PJ||import(base()+"pdf.min.mjs").then(m=>{m.GlobalWorkerOptions.workerSrc=base()+"pdf.worker.min.mjs";return m}).catch(e=>{PJ=null;throw e});
const openPdf=async buf=>(await pdfjs()).getDocument({data:new Uint8Array(buf),cMapUrl:base()+"cmaps/",cMapPacked:true,isEvalSupported:false}).promise;
async function draw(page,long){const v0=page.getViewport({scale:1}),v=page.getViewport({scale:long/Math.max(v0.width,v0.height)});
  const c=document.createElement("canvas");c.width=Math.round(v.width);c.height=Math.round(v.height);const x=c.getContext("2d",{willReadFrequently:true});x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);
  await page.render({canvasContext:x,viewport:v}).promise;return c}
let ZX=null;const zxing=()=>ZX=ZX||new Promise((ok,ng)=>{const s=document.createElement("script");s.src=base()+"zxing-reader.js";s.onload=ok;s.onerror=()=>ng(new Error("zxing"));document.head.appendChild(s)})
  .then(()=>{ZXingWASM.prepareZXingModule({overrides:{locateFile:p=>base()+p}});return ZXingWASM}).catch(e=>{ZX=null;throw e});
async function bars(c){try{const z=await zxing();const r=await z.readBarcodes(c.getContext("2d").getImageData(0,0,c.width,c.height),{formats:["Codabar","ITF","Code128","Code39"],tryHarder:true,tryRotate:true,maxNumberOfSymbols:30});
  return r.filter(x=>x.isValid!==false).map(x=>({f:x.format,t:x.text}))}catch(e){console.error(e);return []}}

/* ---------- 送り状Noを探す ---------- */
// 文字の部品を、向きごとに1行ずつつなぐ（離れているところは縦棒で区切る）
function linesOf(items){const g=[];
  for(const i of items){const s=(i.str||"").normalize("NFKC").replace(/[‐‑‒–—―−ー](?=\d)/g,"-");if(!s.trim())continue;const [a,b,,,e,f]=i.transform,h=Math.hypot(a,b)||i.height||8,an=((Math.round(Math.atan2(b,a)/(Math.PI/2))%4)+4)%4;
    const [u,v]=an===0?[e,f]:an===1?[f,-e]:an===2?[-e,-f]:[-f,e];
    let l=g.find(l=>l.an===an&&Math.abs(l.v-v)<Math.min(l.h,h)*.45);if(!l)g.push(l={an,v,h,p:[]});l.p.push({s,u,w:i.width||0,h})}
  for(const l of g){l.p.sort((a,b)=>a.u-b.u);l.t="";l.at=[];let end=null;for(const p of l.p){if(end!==null){const gap=p.u-end;if(gap>p.h*2)l.t+="|";else if(gap>p.h*.3)l.t+=" "}for(let k=0;k<p.s.length;k++)l.at[l.t.length+k]=p.u+p.w*k/p.s.length;l.t+=p.s;end=p.u+p.w}}
  return g}
const LABEL=/(送り?状|伝票|原票|お?問い?合わ?せ?)\s*(伝票|送り?状)?\s*(番号|No\.?|NO\.?|№|ナンバー|コード)?/i;
const OTHER=/(TEL|FAX|電話|℡|携帯|〒|郵便|お客様|顧客|得意先|荷主|荷送人|請求|口座|登録番号|管理番号|注文|受注)[^|\d]{0,8}$/i;
const mod7=d=>Number(BigInt(d.slice(0,-1))%7n)===+d.slice(-1);
const isTel=(d,raw)=>/^0/.test(d)&&(d.length===10||d.length===11)&&(/[- ()]/.test(raw)||/^0[1-9]0/.test(d));
function pick(lines,codes){const c={};const add=(d,n,src)=>{const x=c[d]=c[d]||{d,n:0,src:{}};if(!(x.src[src]>=n)){x.n+=n-(x.src[src]||0);x.src[src]=n}};
  const labs=[];for(const l of lines){const m=l.t.match(LABEL);if(m)labs.push({l,u:l.at[m.index]??0})}
  for(const l of lines)for(const m of l.t.matchAll(/(?<![\d-])\d(?:[- ]?\d){9,13}(?![\d]|-\d)/g)){const raw=m[0],d=raw.replace(/\D/g,"");if(d.length>12||/^(\d)\1+$/.test(d))continue;
    const before=l.t.slice(0,m.index);let n=10;if(LABEL.test(before.slice(-24)))n+=55;
    else if(labs.some(b=>b.l.an===l.an&&b.l!==l&&Math.abs(b.l.v-l.v)<Math.max(l.h,b.l.h)*3&&Math.abs(b.u-(l.at[m.index]??0))<l.h*14))n+=35;
    if(OTHER.test(before))n-=40;if(isTel(d,raw))n-=40;
    if(d.length===12){if(/^\d{4}([- ])\d{4}\1\d{4}$/.test(raw))n+=20;if(mod7(d))n+=20}else if(d.length===10&&mod7(d))n+=15;else if(d.length===11)n-=10;
    add(d,n,"text")}
  for(const b of codes){const t=b.t.replace(/^[A-D*]|[A-D*]$/gi,"");if(!/^\d{10,24}$/.test(t))continue;
    if(t.length<=12)add(t,c[t]?60:(b.f==="Codabar"?45:30)+(mod7(t)?20:0),"bar");
    else for(const d of Object.keys(c))if(t.includes(d))add(d,40,"bar")}
  const l=Object.values(c).sort((a,b)=>b.n-a.n);if(!l.length||l[0].n<25)return {no:[],n:0};
  return {no:l.filter(x=>x.n===l[0].n).map(x=>x.d),n:l[0].n}}
const show=d=>d.length===12?d.replace(/(\d{4})(\d{4})(\d{4})/,"$1-$2-$3"):d.length===10?d.replace(/(\d{3})(\d{3})(\d{4})/,"$1-$2-$3"):d; // 西濃は10桁（3-3-4）、ヤマトなどは12桁（4-4-4）
const durl=b=>new Promise((ok,ng)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>ng(r.error);r.readAsDataURL(b)});
async function photoCanvas(file){const url=URL.createObjectURL(file);try{const i=await new Promise((ok,ng)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=ng;i.src=url});
  const k=Math.min(1,3000/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement("canvas");c.width=Math.round(i.naturalWidth*k);c.height=Math.round(i.naturalHeight*k);const x=c.getContext("2d",{willReadFrequently:true});x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(i,0,0,c.width,c.height);return c}finally{URL.revokeObjectURL(url)}}
function jpeg(c,long){const k=Math.min(1,long/Math.max(c.width,c.height)),o=document.createElement("canvas");o.width=Math.round(c.width*k);o.height=Math.round(c.height*k);const x=o.getContext("2d");x.imageSmoothingQuality="high";x.drawImage(c,0,0,o.width,o.height);
  for(const ql of [.8,.65,.5]){const d=o.toDataURL("image/jpeg",ql);if(d.length<=PIECE)return d}return jpeg(o,long*.7)}
// 小さくても見やすいように、まわりの白い余白を切り取る（元のPDFはそのまま残る）
function trim(c){const k=Math.min(1,500/Math.max(c.width,c.height)),w=Math.round(c.width*k),h=Math.round(c.height*k),o=document.createElement("canvas");o.width=w;o.height=h;const x=o.getContext("2d");x.drawImage(c,0,0,w,h);const d=x.getImageData(0,0,w,h).data;
  let a=w,b=h,e=-1,f=-1;for(let i=0;i<w*h;i++)if(d[i*4]+d[i*4+1]+d[i*4+2]<690){const X=i%w,Y=(i/w)|0;if(X<a)a=X;if(X>e)e=X;if(Y<b)b=Y;if(Y>f)f=Y}
  if(e<0)return c;a=Math.max(0,a-8);b=Math.max(0,b-8);e=Math.min(w,e+9);f=Math.min(h,f+9);const t=document.createElement("canvas");t.width=Math.round((e-a)/k);t.height=Math.round((f-b)/k);t.getContext("2d").drawImage(c,-Math.round(a/k),-Math.round(b/k));return t}
/* ---------- 運送会社と、荷物の問い合わせページ ---------- */
// 西濃・福山通運は番号入りのアドレスで結果まで開く。ヤマトは番号入りで結果を出す公式の方法が確かめられないので、入力ページを開く（番号はコピー済み）
const CO={"西濃":d=>"https://track.seino.co.jp/cgi-bin/gnpquery.pgm"+(d?"?GNPNO1="+d:""),"ヤマト":()=>"https://toi.kuronekoyamato.co.jp/cgi-bin/tneko","福山通運":d=>d?"https://corp.fukutsu.co.jp/situation/tracking_no_hunt/"+d:"https://corp.fukutsu.co.jp/situation/tracking_no"};
// 送り状の文字から見分ける。文字に会社名がなければ番号の桁数（12桁＝ヤマト、11桁＝福山通運。10桁は西濃も福山通運もあるので決めない）
function carrier(t,no){t=t.replace(/[ |]/g,"");if(/西濃|カンガルー/.test(t))return "西濃";if(/福山通運|フクツー|fukutsu/i.test(t))return "福山通運";if(/ヤマト運輸|宅急便|クロネコ|発店コード/.test(t))return "ヤマト";
  const n=String(no||"").replace(/\D/g,"").length;return n===12?"ヤマト":n===11?"福山通運":""}
const coOf=s=>s.co===undefined?carrier("",String(s.no||"").split("・")[0]):s.co;
const track=(co,no)=>{const l=String(no||"").split(/[・,、]/).map(x=>x.replace(/\D/g,"")).filter(Boolean);
  return l.map((d,i)=>`<span class="wb-pr"><button type="button" class="btn wb-tr" data-wbcp="${d}">📋 コピー${l.length>1?" "+(i+1):""}</button>`+(CO[co]?`<a class="btn wb-tr" target="_blank" rel="noopener" data-wbt="${d}" href="${CO[co](d)}">🚚 ${co}で追跡${l.length>1?" "+(i+1):""}</a>`:"")+"</span>").join("")};
// ファイル1つ → {no,img,pdf,pg,chk,co}
async function read(file){
  if(!isPdf(file)){const c=await photoCanvas(file),r=pick([],await bars(c));return {co:carrier("",r.no[0]),no:r.no.map(show).join("・"),chk:r.no.length&&r.n<60?1:0,img:jpeg(c,1500),pg:1}}
  const buf=await file.arrayBuffer(),pdf=await durl(new Blob([buf],{type:"application/pdf"})),doc=await openPdf(buf);let img="",low=false,text="";const no=[];
  try{for(let i=1;i<=Math.min(doc.numPages,20);i++){const pg=await doc.getPage(i),lines=linesOf((await pg.getTextContent()).items);let c=null;text+=lines.map(l=>l.t).join("\n")+"\n";
      if(i<=8||!lines.length)c=await draw(pg,3300);if(i===1)img=jpeg(trim(c||await draw(pg,1500)),1500);
      const r=pick(lines,c?await bars(c):[]);if(r.no.length&&r.n<60)low=true;r.no.forEach(d=>{if(!no.includes(d))no.push(d)})}
    return {co:carrier(text,no[0]),no:no.map(show).join("・"),chk:low?1:0,img,pdf,pg:doc.numPages}}
  finally{doc.destroy()}}

/* ---------- 画面 ---------- */
const thumb=s=>{REG[s.img]=s;return `<button type="button" class="wb-th" data-wbv="${E(s.img)}" aria-label="送り状を大きく見る">${IMG[s.img]?`<img src="${IMG[s.img]}" alt="送り状">`:`<span data-wbi="${E(s.img)}">🧾</span>`}</button>`};
function one(s){if(s.busy)return `<div class="wb" data-wbk="${E(s.k)}" data-busy="1"><span class="wb-th"><span>⏳</span></span><span class="note">送り状を読み取っています…</span></div>`;
  return `<div class="wb" data-wbk="${E(s.k)}" data-sl="${E(JSON.stringify(s))}">${thumb(s)}<label class="wb-no">送り状No<input data-wbno inputmode="numeric" value="${E(s.no)}" placeholder="番号を入力"></label><button type="button" class="mini" data-wbrm aria-label="この送り状をはずす">×</button><div class="wb-co"><select data-wbco aria-label="運送会社"><option value="">運送会社を選ぶ</option>${Object.keys(CO).map(x=>`<option ${coOf(s)===x?"selected":""}>${x}</option>`).join("")}</select><span class="wb-trs">${track(coOf(s),s.no)}</span></div>${!s.no?'<span class="note wb-n">番号を読み取れませんでした。画像を見て入れてください</span>':s.chk?'<span class="note wb-n o-late">番号が合っているか、画像で確かめてください</span>':""}</div>`}
const box=b=>`<div class="wbs">${all(b).map(one).join("")}<label class="wb-dz"><input type="file" accept="application/pdf,.pdf,image/*" multiple hidden data-wbf>🧾 送り状PDFを${matchMedia("(hover:hover) and (pointer:fine)").matches?"ここにドラッグ（押して選ぶ）":"入れる"}</label></div>`;
// 画面の1行から送り状を読み取る（保存用）
const fromRow=l=>[...l.querySelectorAll(".wb[data-sl]")].map(x=>{const s=JSON.parse(x.dataset.sl),no=x.querySelector("[data-wbno]").value.trim();if(no!==s.no)delete s.chk;s.no=no;s.co=x.querySelector("[data-wbco]").value;return s});
const busy=()=>!!q("#fMats .wb[data-busy]");
// 一覧の「発送」に出す行
const listHtml=m=>(m.batches||[]).filter(b=>all(b).length).map(b=>`<div class="wb-l"><span class="note">${b.done?"✓ ":"予定 "}${b.date?(+b.date.slice(5,7))+"/"+(+b.date.slice(8,10))+" ":""}${b.qty?E(b.qty)+"枚":""}</span>${all(b).map(s=>`<span class="wb-li">${thumb(s)}<b>${E(s.no||"番号なし")}</b>${track(coOf(s),s.no)}</span>`).join("")}</div>`).join("");

async function addTo(row,files){if(!on()){toast("送り状を入れるにはログインが必要です");return}
  for(const f of files){if(!isPdf(f)&&!/^image\//.test(f.type)){toast("送り状はPDF（または写真）を入れてください");continue}
    if(f.size>MAXPDF&&isPdf(f)){toast("PDFが大きすぎます（6MBまで）");continue}
    const k=Date.now().toString(36)+Math.random().toString(36).slice(2,6);row.querySelector(".wb-dz").insertAdjacentHTML("beforebegin",one({k,busy:1}));
    const el=()=>q(`#fMats .wb[data-wbk="${k}"]`);
    try{const r=await read(f),id="tmp:"+k;IMG[id]=r.img;TMP[k]={img:r.img,pdf:r.pdf||""};
      const s={k,no:r.no,co:r.co,img:id,pg:r.pg,name:f.name};if(r.chk)s.chk=1;const x=el();if(x){x.outerHTML=one(s);toast(r.no?`送り状No ${r.no} を読み取りました。「保存」で全員に共有します`:"送り状を入れました。「保存」で全員に共有します")}}
    catch(e){console.error(e);const x=el();if(x)x.remove();toast(e&&e.name==="PasswordException"?"パスワード付きのPDFは入れられません":"この送り状を読み込めませんでした")}}}

/* ---------- 保存したあと、画像とPDFをシートの「写真」タブへ送る ---------- */
const settle=o=>each(o,s=>{const d=DONE[s.k];if(d&&String(s.img).startsWith("tmp:"))Object.assign(s,d)});
const UP=new Set();
async function upload(id){const find=()=>MISC.find(x=>x.id===id);if(!on()||UP.has(id))return;const jobs=[];each(find(),s=>{if(String(s.img).startsWith("tmp:")&&TMP[s.k])jobs.push(s.k)});if(!jobs.length)return;
  UP.add(id);try{for(const k of jobs){const t=TMP[k];t.ids=t.ids||[]; // 途中で失敗したら、続きから送り直す
      if(!t.iid){t.iid=await Cloud.photoAdd(id,ITEM,t.img);IMG[t.iid]=t.img}
      for(let i=t.ids.length;i*PIECE<t.pdf.length;i++)t.ids.push(await Cloud.photoAdd(id,ITEM,t.pdf.slice(i*PIECE,(i+1)*PIECE)));
      DONE[k]={img:t.iid,...(t.ids.length?{pdf:t.ids}:{})};delete TMP[k];LIST=null;
      let hit=false;const o=find();each(o,s=>{if(s.k===k){Object.assign(s,DONE[k]);hit=true}});if(hit)save();else drop([DONE[k].img,...(DONE[k].pdf||[])])}
    toast("送り状を保存しました（全員が見られます）")}
  catch(e){console.error(e);toast("送り状を送れませんでした。アプリを閉じずに、電波のよい所でこの案件をもう一度開いてください")}finally{UP.delete(id)}}
// 使わなくなった画像・PDFをシートから消す
async function drop(ids){if(!on())return;for(const i of ids){try{await Cloud.photoDel(i)}catch(e){console.error(e)}}LIST=null}
const cleanup=(old,now)=>{const keep=new Set(now?idsOf(now):[]);const g=idsOf(old).filter(x=>!keep.has(x));if(g.length)drop(g)};

/* ---------- 読み出し ---------- */
let LIST=null;
const list=async fresh=>{if(fresh||!LIST||Date.now()-LIST.t>30000)LIST={t:Date.now(),p:Cloud.photoList()};try{return await LIST.p}catch(e){LIST=null;throw e}};
async function get(id){let p=(await list()).find(x=>x.id===id);if(!p)p=(await list(true)).find(x=>x.id===id);return p?Cloud.photoGet(p):""}
async function loadImg(id){if(IMG[id])return IMG[id];const d=await get(id);if(/^data:image\//.test(d||""))IMG[id]=d;return IMG[id]||""}
async function hydrate(root){if(!root||!on())return;for(const el of [...root.querySelectorAll("[data-wbi]")]){const id=el.dataset.wbi;if(!id||id.startsWith("tmp:")||el.dataset.b)continue;el.dataset.b="1";
  try{const d=await loadImg(id);if(d)document.querySelectorAll(`[data-wbi="${id}"]`).forEach(x=>x.replaceWith(Object.assign(new Image(),{src:d,alt:"送り状"})))}catch(e){console.error(e);delete el.dataset.b}}}
async function view(s){let d=document.getElementById("oWb");if(!d){d=document.createElement("dialog");d.id="oWb";d.className="o-slip";document.body.appendChild(d);d.addEventListener("click",e=>{if(e.target===d||e.target.closest("[data-wbc]"))d.close()});d.addEventListener("close",()=>{if(d._u)URL.revokeObjectURL(d._u);d._u=null;d._s=null})}
  const el=q(`#fMats .wb[data-wbk="${s.k}"] [data-wbno]`),no=el?el.value:s.no;d._s=s;const here=()=>d._s===s&&d.open;
  d.innerHTML=`<div class="o-sh"><b>送り状 ${E(no||"（番号なし）")}</b><span><a class="btn wb-open" target="_blank" rel="noopener" hidden>PDFを開く・印刷</a> <button type="button" class="btn" data-wbc>閉じる</button></span></div><div class="o-sw wb-big">${IMG[s.img]?`<img src="${IMG[s.img]}" alt="送り状">`:'<p class="note">読み込み中…</p>'}</div>`;d.showModal();
  if(!IMG[s.img]){let x="";if(!s.img.startsWith("tmp:"))try{x=await loadImg(s.img)}catch(e){console.error(e)}if(!here())return;d.querySelector(".wb-big").innerHTML=x?`<img src="${x}" alt="送り状">`:`<p class="note">${s.img.startsWith("tmp:")?"まだ送られていません。入れた端末でこの案件を開くと送り直します（だめなときは×ではずして入れ直してください）":"送り状を読み込めませんでした。電波のよい所で開き直してください"}</p>`}
  try{let u=TMP[s.k]?TMP[s.k].pdf:"";const ids=(DONE[s.k]||s).pdf||[];if(!u&&ids.length){const p=[];for(const i of ids)p.push(await get(i));if(p.every(Boolean))u=p.join("")}
    if(!u||!here())return;const bin=atob(u.slice(u.indexOf(",")+1)),a=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);
    d._u=URL.createObjectURL(new Blob([a],{type:"application/pdf"}));const l=d.querySelector(".wb-open");l.href=d._u;l.hidden=false;
    if(s.pg>1){const doc=await openPdf(a.buffer);try{for(let i=2;i<=Math.min(doc.numPages,20)&&here();i++){const c=await draw(await doc.getPage(i),1500);if(here())d.querySelector(".wb-big").appendChild(c)}}finally{doc.destroy()}}}
  catch(e){console.error(e)}}
document.addEventListener("click",e=>{const v=e.target.closest("[data-wbv]");if(v){const s=REG[v.dataset.wbv];if(s)view(s);return}
  const r=e.target.closest("[data-wbrm]");if(r){const w=r.closest(".wb");w.remove();toast("送り状をはずしました。「保存」で決まります")}});
// 追跡：番号をコピーしてから、運送会社の問い合わせページを新しい画面で開く
async function copy(t){try{await navigator.clipboard.writeText(t);return true}catch(e){} // 使えない端末では昔からの方法で
  const x=document.createElement("textarea");x.value=t;x.style.cssText="position:fixed;opacity:0";document.body.appendChild(x);x.select();let ok=false;try{ok=document.execCommand("copy")}catch(e){}x.remove();return ok}
document.addEventListener("click",e=>{const a=e.target.closest("a[data-wbt]"),c=e.target.closest("[data-wbcp]");
  if(a)copy(a.dataset.wbt).then(ok=>{if(ok)toast(`送り状No ${show(a.dataset.wbt)} をコピーしました。番号の欄が空なら貼り付けてください`)});
  if(c)copy(c.dataset.wbcp).then(ok=>toast(ok?`送り状No ${show(c.dataset.wbcp)} をコピーしました`:"コピーできませんでした。番号を長押しして選んでください"))});
const retrack=e=>{const w=e.target.closest&&e.target.closest(".wb");if(w&&e.target.matches("[data-wbno],[data-wbco]"))w.querySelector(".wb-trs").innerHTML=track(w.querySelector("[data-wbco]").value,w.querySelector("[data-wbno]").value)};
document.addEventListener("input",retrack);document.addEventListener("change",retrack);
document.addEventListener("change",e=>{if(!e.target.matches||!e.target.matches("[data-wbf]"))return;const f=[...e.target.files];e.target.value="";addTo(e.target.closest(".o-bl"),f)});

/* ---------- PC：発送の行へドラッグ。案件の画面のほかの所に落としても、画面がPDFに変わらないようにする ---------- */
let n=0;const hasF=e=>!!q("#fMats")&&[...(e.dataTransfer?.types||[])].includes("Files");
const card=()=>[...document.querySelectorAll("#fMats .o-mrow")].find(r=>r.querySelector("[data-k=item]")?.value==="発送");
const rowAt=t=>{const l=t.closest&&t.closest(".o-bl");if(l&&l.querySelector(".wbs"))return l;const c=card();if(!c||!c.contains(t))return null;const ls=c.querySelectorAll(".o-bl");return ls.length===1?ls[0]:null};
const mark=l=>{document.querySelectorAll(".wb-over").forEach(x=>{if(x!==l)x.classList.remove("wb-over")});if(l)l.classList.add("wb-over")};
const end=()=>{n=0;mark(null);document.body.classList.remove("wb-drag")};
addEventListener("dragenter",e=>{if(!hasF(e))return;e.preventDefault();n++;document.body.classList.add("wb-drag")});
addEventListener("dragover",e=>{if(!hasF(e))return;e.preventDefault();e.dataTransfer.dropEffect="copy";mark(rowAt(e.target))});
addEventListener("dragleave",e=>{if(!hasF(e))return;if(--n<=0)end()});
addEventListener("drop",e=>{if(!hasF(e))return;e.preventDefault();const f=[...e.dataTransfer.files];end();let l=rowAt(e.target);const c=card();
  if(!l&&c&&c.contains(e.target)&&!c.querySelector(".o-bl")){WB.newRow&&WB.newRow(c);l=card().querySelector(".o-bl")}
  if(l){addTo(l,f);return}
  toast(c?"送り状は「発送」の日付の行の上で離してください":"この案件には「発送」の工程がありません。下の「＋ 発送」で足してください");if(c)c.scrollIntoView({block:"center",behavior:"smooth"})});

const css=document.createElement("style");css.textContent=`
.wbs{grid-column:1/-1;display:flex;flex-direction:column;gap:6px;margin:-1px 0 8px}
.wb{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px;align-items:center;border:1px solid var(--line);border-radius:8px;padding:6px}
.wb-th{font:inherit;width:58px;height:58px;padding:0;border:1px solid var(--line);border-radius:6px;background:#fff;overflow:hidden;display:grid;place-items:center;font-size:22px;cursor:pointer;flex:none}
.wb-th img{width:100%;height:100%;object-fit:contain;display:block}
.wb-no input{font-weight:800;font-variant-numeric:tabular-nums}.wb-n{grid-column:1/-1}.wb-co{grid-column:1/-1;display:flex;gap:6px;align-items:center;flex-wrap:wrap}.wb-co select{width:auto;flex:1 1 130px;min-height:40px}.wb-pr{display:inline-flex;gap:6px}.wb-trs{display:flex;gap:6px;flex-wrap:wrap}.btn.wb-tr{width:auto;margin:0;padding:6px 12px;min-height:40px;display:inline-flex;align-items:center;box-sizing:border-box;color:var(--navy);border-color:var(--navy);white-space:nowrap}
.wb-dz{display:flex;align-items:center;justify-content:center;flex-direction:row;min-height:38px;border:1.5px dashed var(--line);border-radius:8px;color:var(--navy);font-size:13px;font-weight:700;cursor:pointer}
.wb-drag .wb-dz{border-color:var(--navy);min-height:54px}.wb-over .wb-dz{border-style:solid;background:var(--kraft-soft)}
.wb-l{display:flex;flex-direction:column;gap:4px;margin-top:4px}.wb-li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:14px;font-variant-numeric:tabular-nums}.wb-li .wb-th{width:44px;height:44px}
.wb-big{text-align:center}.wb-big img,.wb-big canvas{max-width:100%;height:auto;display:block;margin:0 auto 10px}
a.wb-open.btn{display:inline-flex;box-sizing:border-box;padding:4px 14px;vertical-align:middle;align-items:center;text-decoration:none}a.wb-open.btn[hidden]{display:none}`;
document.head.appendChild(css);
return {ITEM,box,fromRow,busy,listHtml,settle,upload,cleanup,hydrate,read,pick,linesOf,each};
})();
