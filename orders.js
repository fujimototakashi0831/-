// 案件・進捗 と 資材・外注（旧「紙袋 業務アプリ」をメインアプリに統合したもの）
// 1案件 = 同じスプレッドシートの1行（id が "ord:" で始まる。MISC に入り、Cloud.save で全員に共有される）
// 工程（materials）: 紙仕入れ → 印刷外注 → 紐仕入れ → ラミネート加工 → 製袋加工 → 内職加工 → 引き上げ状況 → 梱包作業 → 発送
// このファイルはメインのスクリプトより前に読み込む。メインの変数（MISC・DB・save など）は関数の中でだけ使う。
const ORD=(()=>{
const pad=n=>String(n).padStart(2,"0");
const isoD=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const TODAY=()=>isoD(new Date());
const md=s=>s?(+s.slice(5,7))+"/"+(+s.slice(8,10)):"";
const WDS="日月火水木金土";
const daysLeft=s=>Math.round((new Date(s+"T00:00:00")-new Date(TODAY()+"T00:00:00"))/864e5);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const numOf=v=>{let s=String(v??"").replace(/[０-９．]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/,/g,"");let m=s.match(/(\d+(?:\.\d+)?)\s*万/);if(m)return Math.round(+m[1]*10000);m=s.match(/\d+/);return m?+m[0]:0};
const fmt=n=>Number(n||0).toLocaleString("ja-JP");
const E=s=>esc(s);
const q=s=>document.querySelector(s);

/* ---------- 工程の定義 ---------- */
const FLOW=["紙仕入れ","印刷外注","紐仕入れ","ケース仕入れ","底ボール仕入れ","口紙仕入れ","ラミネート加工","製袋加工","内職加工","引き上げ状況","梱包作業","発送"];
const PROC=["製袋加工","内職加工","引き上げ状況","梱包作業","発送"];          // 日付・枚数を分けて記録する作業
const RECV=["紐仕入れ"];                                                     // 入荷を日付・数量・確認者で記録する（印刷外注は確認者ボタンだけ）
const PAPER=["豊田紙販売","東洋紙商事","広島洋紙"];
const SUPOPTS={"紙仕入れ":PAPER,"底ボール仕入れ":PAPER,"口紙仕入れ":PAPER};                     // 発注先が決まっている資材（ボタンで選ぶ）
const SUPDEF={"底ボール仕入れ":"豊田紙販売","口紙仕入れ":"豊田紙販売"};                                // 発注先の初期値（底紙・口紙は豊田紙販売）             // 発注先が決まっている資材（ボタンで選ぶ）
const STOCK=["紐仕入れ"];
const BATCH_BY=["引き上げ状況","梱包作業"];                                  // 記録の行ごとに作業者を選ぶ工程
const WORKERS=["中國","藤本","広実"],WORKER_ITEMS=["ラミネート加工","製袋加工"];        // 作業者の担当（ボタンで選ぶ・複数可）
const workerCtl=m=>{const sel=String(m.worker||"").split("・");return `<label>作業者の担当</label><div class="seg o-wrap">${WORKERS.map(x=>`<button type="button" data-wopt="${x}" aria-pressed="${sel.includes(x)}">${x}</button>`).join("")}</div><input type="hidden" data-k="worker" value="${E(m.worker||"")}">`};                                                    // 「自社在庫」を選べる資材
const RENAME={"内職作業":"内職加工","検品・梱包":"梱包作業"};
const BST=["未発注","発注済み","入荷済み"],PST=["未着手","作業中","完了"],LST=["未加工","加工済み"];
const MEMBERS=["T","N","H","O","F"];
const BAG=["45型OFT","45型OFJ","45型半自動（穴なし）","45型半自動（穴あり）","45型生袋","35型生袋","35型宅配袋"];
const NAI=["底入れ","口・穴・紐","口・底・穴・紐","手貼り1枚","手貼り2枚（A・Bなし）","手貼り2枚（A・Bあり）"];
const PICK=["刑務所","拘置所","一般内職","外注"];
const SPECOPTS={"製袋加工":BAG,"内職加工":NAI};
const SHORT={"製袋加工":"製袋","内職加工":"内職","引き上げ状況":"引き上げ","梱包作業":"梱包","発送":"発送"};
const bagKey=x=>String(x||"").normalize("NFKC").replace(/[\s()（）]/g,"").toUpperCase();
const bagMatch=x=>BAG.find(b=>bagKey(b)===bagKey(x))||String(x||"").trim();
const isProc=m=>PROC.includes(m.item),isRecv=m=>RECV.includes(m.item),isLami=m=>m.item==="ラミネート加工";
const isOut=m=>m.item==="印刷外注";
const rank=m=>{const i=FLOW.indexOf(m.item);return i>=0?i:(isProc(m)?9.5:4.5)};
function rows(o){(o.materials||[]).forEach(m=>{if(RENAME[m.item])m.item=RENAME[m.item];if(isLami(m)&&!LST.includes(m.status))m.status=m.status==="入荷済み"?"加工済み":"未加工";
    if(isProc(m)&&(m.batches||[]).length>1){const t=target(m,o);if(t)m.batches=m.batches.filter(b=>b.date||b.done||(b.sls&&b.sls.length)||numOf(b.qty)!==t)}});
  return (o.materials||[]).slice().sort((a,b)=>rank(a)-rank(b))}
const rowDone=m=>isProc(m)?m.status==="完了":isLami(m)?m.status==="加工済み":m.status==="入荷済み";
const target=(m,o)=>numOf(m.qty)||numOf(o.qty);
const doneSum=m=>(m.batches||[]).filter(b=>b.done).reduce((a,b)=>a+numOf(b.qty),0);
const recvTarget=(m,o)=>{const p=String(m.qty||"").split(/[×xX*]/);return numOf(p[p.length-1])||(isOut(m)?numOf(o.qty):0)};
const recvSum=m=>(m.recv||[]).reduce((a,r)=>a+numOf(r.qty),0);
const unitOf=m=>{const p=String(m.qty||"").split(/[×xX*]/);const u=(p[p.length-1]||"").replace(/[\d,０-９\s.]/g,"").replace("前後","");return u||"枚"};
function stage(o){const r=rows(o);if(!r.length)return "受付";const c=r.find(m=>!rowDone(m));if(!c)return "完納";return isProc(c)||isOut(c)||isLami(c)?c.item:"資材手配"}
const curRow=o=>rows(o).find(m=>!rowDone(m));
const isDone=o=>stage(o)==="完納";
function nextShip(o){const sh=rows(o).find(m=>m.item==="発送");if(!sh)return null;return (sh.batches||[]).filter(b=>!b.done&&b.date).sort((a,b)=>a.date.localeCompare(b.date))[0]||null}
const isOrd=x=>String(x&&x.id).startsWith("ord:");
const all=()=>MISC.filter(isOrd);
const supNames=()=>DB.filter(p=>["仕入先","外注先","資材先"].includes(p.type)||(p.also||[]).some(t=>["仕入先","外注先"].includes(t))).map(p=>p.name).sort((a,b)=>a.localeCompare(b,"ja"));
const who=()=>(window.Cloud&&Cloud.enabled&&Cloud.user)||"";

/* ---------- 発送が完了したら全員にお知らせ ---------- */
// 案件の行に shipDoneAt / shipDoneBy（完了にした人のメール）/ shipDoneName を入れる。
// 見たかどうかは本人の行 "shs:<email>"（seen = 確認した時刻）。14日より前の完了は数えない。
function shipDone(o){const sh=rows(o).find(m=>m.item==="発送");if(!sh)return false;const t=target(sh,o);return !!t&&doneSum(sh)>=t}
const shipSeen=em=>(MISC.find(y=>y.id==="shs:"+em)||{}).seen||0;
function shipNew(em){if(!em)return [];const sn=shipSeen(em),now=Date.now();return all().filter(o=>o.shipDoneAt&&o.shipDoneBy!==em&&o.shipDoneAt>sn&&now-o.shipDoneAt<14*864e5).sort((a,b)=>b.shipDoneAt-a.shipDoneAt)}
function shipHtml(){if(!(window.Cloud&&Cloud.enabled))return "";const l=shipNew(myEmail());if(!l.length)return "";
  return `<div class="card now"><span class="eyebrow">発送が完了しました（${l.length}件）</span>${l.map(o=>`<button type="button" class="o-ev" data-go="order" data-arg="${E(o.id)}"><span class="o-tag o-s">完了</span><span class="grow"><b>${E(o.name||"（物件名なし）")}</b><br><span class="note">${E([o.customer,o.qty?fmt(numOf(o.qty))+"枚":"",o.shipDoneName?o.shipDoneName+"さん":"",new Date(o.shipDoneAt).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"numeric",minute:"2-digit"})].filter(Boolean).join(" / "))}</span></span></button>`).join("")}<button class="btn" data-shipok>確認した（消す）</button></div>`}
function shipOk(){const em=myEmail();if(!em)return;let r=MISC.find(y=>y.id==="shs:"+em);if(!r){r={id:"shs:"+em,name:"発送完了の確認："+(Cloud.user||em)};MISC.push(r)}r.seen=Date.now();save();setBadge();render()}
document.addEventListener("click",e=>{if(e.target.closest("[data-shipok]"))shipOk()});
async function notifyShip(o){if(!(window.Cloud&&Cloud.enabled))return;try{await Cloud.flushNow()}catch(e){}
  const me=myEmail(),ems=MISC.filter(x=>String(x.id).startsWith("sub:")&&x.email&&x.email!==me).map(x=>x.email);
  const sh=rows(o).find(m=>m.item==="発送"),t=sh?target(sh,o):0;
  const r=await Promise.all(ems.map(em=>pushTo(em,{title:"発送が完了しました",body:`${o.name||""}${o.customer?"（"+o.customer+"）":""}${t?" "+fmt(t)+"枚":""}`,tag:"ship:"+o.id}).catch(()=>"")));
  toast(r.some(x=>String(x).startsWith("お知らせも"))?"発送完了をみんなに知らせました":"発送完了はみんなのメイン画面に出ます")}

/* ---------- 新しい作業伝票が入ったら全員にお知らせ（紙のお知らせの代わり） ---------- */
// 案件の行に slipAt / slipBy（入れた人のメール）/ slipByName を入れる。施設の方（内職だけの画面）は sub: の行も案件も持たないので対象外。
// 見たかどうかは本人の行 "shs:<email>" の slipSeen（まとめて確認した時刻）と slips（案件を開いて見たもの {案件ID: 時刻}）。14日より前の伝票は数えない。
const SLIP_DAYS=14*864e5;
// 新しい伝票か：伝票のなかった案件に入った／完納した案件に入った（リピート）／伝票のシート名（発行日）が変わった。同じ伝票の直しは数えない
const slipIsNew=(v,old)=>!!v.slipGrid&&(!old||!old.slipGrid||isDone(old)||old.slipGrid.name!==v.slipGrid.name);
function slipMark(v){v.slipAt=Date.now();v.slipBy=myEmail();v.slipByName=who()}
function slipNew(em){if(!em)return [];const r=MISC.find(y=>y.id==="shs:"+em)||{},one=r.slips||{},now=Date.now();
  return all().filter(o=>o.slipAt&&o.slipBy!==em&&o.slipAt>(r.slipSeen||0)&&o.slipAt>(one[o.id]||0)&&now-o.slipAt<SLIP_DAYS).sort((a,b)=>b.slipAt-a.slipAt)}
function slipNewHtml(){if(!(window.Cloud&&Cloud.enabled))return "";const l=slipNew(myEmail());if(!l.length)return "";
  return `<div class="card now"><span class="eyebrow">新しい作業伝票（${l.length}件）</span>${l.map(o=>`<button type="button" class="o-ev" data-go="order" data-arg="${E(o.id)}"><span class="o-tag o-p">伝票</span><span class="grow"><b>${E(o.name||"（物件名なし）")}</b><br><span class="note">${E([o.customer,o.qty?fmt(numOf(o.qty))+"枚":"",o.due?"納期 "+md(o.due):"",o.slipByName?o.slipByName+"さん":"",new Date(o.slipAt).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"numeric",minute:"2-digit"})].filter(Boolean).join(" / "))}</span></span></button>`).join("")}<button class="btn" data-slipok>全部確認した（消す）</button></div>`}
function slipSeen(id){const em=myEmail();if(!em||!slipNew(em).some(o=>!id||o.id===id))return false;
  let r=MISC.find(y=>y.id==="shs:"+em);if(!r){r={id:"shs:"+em,name:"お知らせの確認："+(Cloud.user||em)};MISC.push(r)}
  const now=Date.now();if(id){const keep={};for(const k in r.slips||{})if(now-r.slips[k]<SLIP_DAYS)keep[k]=r.slips[k];keep[id]=now;r.slips=keep}else{r.slipSeen=now;delete r.slips}
  save();setBadge();return true}
document.addEventListener("click",e=>{if(e.target.closest("[data-slipok]")&&slipSeen())render()});
async function notifySlip(o){if(!(window.Cloud&&Cloud.enabled))return;try{await Cloud.flushNow()}catch(e){}
  const l=members();if(!l.length)return;
  const body=`${o.name||""}${o.customer?"（"+o.customer+"）":""}${o.qty?" "+fmt(numOf(o.qty))+"枚":""}${o.due?" 納期"+md(o.due):""}`;
  const st=await Promise.all(l.map(m=>pushRaw(m.email,{title:"新しい作業伝票が入りました",body,tag:"slip:"+o.id}).catch(()=>"fail")));
  const ok=st.filter(x=>x==="ok").length,off=l.filter((m,i)=>st[i]!=="ok").map(m=>m.name);
  toast(ok?`新しい作業伝票を${ok}人にお知らせしました。${off.length?`お知らせが届かない人（${off.join("・")}）は、アプリを開くとメイン画面に出ます`:""}`:"新しい作業伝票は、みんながアプリを開くとメイン画面に出ます")}

/* ---------- カレンダーに出す予定 ---------- */
function evOn(d){const ev=[];
  all().forEach(o=>{
    if(o.due===d)ev.push({k:"d",o,label:"納期",title:o.name,sub:o.customer||""});
    rows(o).forEach(m=>{
      if(isProc(m))(m.batches||[]).forEach(b=>{if(b.date===d&&!b.done)ev.push({k:m.item==="発送"?"s":"p",o,label:SHORT[m.item]||m.item,title:o.name,sub:(b.qty?fmt(numOf(b.qty))+"枚 ":"")+(m.item==="発送"&&o.dest&&o.dest!=="後報"?"→ "+o.dest.slice(0,30):"")})});
      else if(m.eta===d&&!rowDone(m))ev.push({k:isLami(m)?"p":"m",o,label:isLami(m)?"ラミネート":isOut(m)?"印刷納品":"入荷",title:m.item+(m.spec?" "+m.spec:""),sub:[m.supplier,m.qty,"（"+(o.name||"")+"）"].filter(Boolean).join(" ")})})});
  return ev}
function calHtml(d){const ev=evOn(d);if(!ev.length)return "";
  return `<h2>案件の予定（${ev.length}件）</h2>`+ev.map(e=>`<button type="button" class="o-ev" data-go="order" data-arg="${E(e.o.id)}"><span class="o-tag o-${e.k}">${E(e.label)}</span><span class="grow"><b>${E(e.title||"（名称なし）")}</b><br><span class="note">${E(e.sub)}</span></span></button>`).join("")}

/* ---------- メイン画面のボタン ---------- */
function tiles(tile){const act=all().filter(o=>!isDone(o));const late=act.filter(o=>o.due&&daysLeft(o.due)<0).length;
  return tile("orders","📦","案件・進捗",act.length?`進行中 ${act.length}件${late?`・超過 ${late}`:""}`:"作業伝票を読み込む",late?"hasnew":"")}

/* ---------- 案件の一覧 ---------- */
const LS={q:"",f:"進行中",open:new Set()}; // open: 作業項目を開いている案件
const CHIPS=["進行中","すべて","受付","資材手配","印刷外注","ラミネート加工","製袋加工","内職加工","引き上げ状況","梱包作業","発送","完納"];
function card(o){const r=rows(o);const st=stage(o);const c=curRow(o);
  let dueTxt="納期未定",cls="";if(o.due){const n=daysLeft(o.due);dueTxt="納期 "+md(o.due)+(isDone(o)?"":n<0?`（${-n}日超過）`:n===0?"（今日）":`（あと${n}日）`);if(!isDone(o)&&n<=3)cls="late"}
  const pl=r.map(m=>{const proc=isProc(m),dn=rowDone(m),now=m===c,s=m.status||(proc?"未着手":isLami(m)?"未加工":"未発注");let det="";
    if(proc){const t=target(m,o),d=doneSum(m);const pc=t?Math.min(100,Math.round(d/t*100)):(dn?100:0);const nx=(m.batches||[]).filter(b=>!b.done&&b.date).sort((a,b)=>a.date.localeCompare(b.date))[0];
      const pre={"梱包作業":"梱包済 ","引き上げ状況":"引き上げ済 ","発送":"発送済 "}[m.item]||"";
      det=`<div class="o-pg"><i><b style="width:${pc}%"></b></i><em>${pre}${t?fmt(d)+" / "+fmt(t)+"枚":fmt(d)+"枚"}</em></div>${nx?`<div class="note">次の予定 ${md(nx.date)}${nx.qty?" "+fmt(numOf(nx.qty))+"枚":""}</div>`:""}${m.spec||m.supplier||m.worker?`<div class="note">${E([m.spec,m.supplier,m.worker?"担当 "+m.worker:""].filter(Boolean).join(" / "))}</div>`:""}${m.item==="内職加工"?njBox(o,false):""}${BATCH_BY.includes(m.item)?(m.batches||[]).filter(b=>b.done&&(b.qty||b.by)).map(b=>`<div class="note">✓ ${b.date?md(b.date)+" ":""}${b.qty?fmt(numOf(b.qty))+"枚":""}${b.by?"（"+E(b.by)+"）":"（作業者未入力）"}</div>`).join(""):""}${m.item==="発送"?WB.listHtml(m):""}`}
    else if(isLami(m)){const late=m.eta&&!dn&&m.eta<TODAY();det=`<div class="note">${E([m.spec,m.qty?"加工枚数 "+fmt(numOf(m.qty))+"枚":"",m.worker?"担当 "+m.worker:""].filter(Boolean).join(" / "))}</div>${m.eta?`<div class="note${late?" o-late":""}">加工予定 ${md(m.eta)}${late?"（遅れ）":""}</div>`:""}`}
    else{const late=m.eta&&!dn&&m.eta<TODAY();const rv=m.recv||[];const rt=recvTarget(m,o),rs=recvSum(m),u=unitOf(m);
      det=`<div class="note">${E([m.spec,m.qty,m.supplier].filter(Boolean).join(" / "))}</div>${isRecv(m)&&rv.length?`<div class="o-pg"><i><b style="width:${rt?Math.min(100,Math.round(rs/rt*100)):100}%"></b></i><em>入荷 ${fmt(rs)}${rt?" / "+fmt(rt):""}${E(u)}</em></div>${rv.map(x=>`<div class="note">✓ ${md(x.date)} ${x.qty?fmt(numOf(x.qty))+E(u):""}${x.by?`（確認 ${E(x.by)}）`:"（確認者未入力）"}</div>`).join("")}`:""}${m.eta?`<div class="note${late?" o-late":""}">${isOut(m)?"納品":"入荷"}予定 ${md(m.eta)}${late?"（遅れ）":""}</div>`:""}`}
    const lab=m.stock?"自社在庫":isRecv(m)&&!dn&&recvSum(m)>0?"一部入荷":s;
    return `<li class="${dn?"o-pd":now?"o-pn":""}"><span class="o-mk">${dn?"✓":now?"●":""}</span><div><div class="o-ph"><b>${E(m.item)}</b><span class="chip o-st${dn?" ok":s==="未発注"?" ng":""}">${E(lab)}${!proc&&!isLami(m)?(dn&&m.by?" "+E(m.by):s==="発注済み"&&m.orderBy?" "+E(m.orderBy):""):""}</span></div>${det}</div></li>`}).join("");
  const ns=nextShip(o);const op=LS.open.has(o.id);const nd=r.filter(rowDone).length;
  const sum=r.length?`<div class="o-sumline"><span class="o-now">${c?`今：<b>${E(c.item)}</b>（${E(c.stock?"自社在庫":c.status||(isProc(c)?"未着手":isLami(c)?"未加工":"未発注"))}）`:"すべての作業 完了"}</span><span class="o-cnt">${nd}/${r.length} 完了</span></div>`:"";
  return `<div class="o-card${op?" open":""}"><button type="button" class="o-head" data-otog="${E(o.id)}" aria-expanded="${op}"><div class="o-top"><span class="chip o-st${st==="完納"?" ok":""}">${E(st)}</span><span class="o-due ${cls}">${dueTxt}</span></div>
    <div class="o-name">${E(o.name||"（物件名なし）")}</div><div class="note">${E(o.customer||"")}${o.qty?" / "+fmt(numOf(o.qty))+"枚":""}${o.staff?" / 担当 "+E(o.staff):""}</div>
    ${sum}<span class="o-tg">${op?"▲ 作業項目を閉じる":"▼ 作業項目を見る"}</span></button>
    ${op?`${pl?`<ol class="o-plist">${pl}</ol>`:""}
    <div class="o-ship"><span>荷主</span><b>${E(o.shipper||"後報")}</b><span>送り先</span><b>${E(o.dest||"後報")}</b>${ns?`<span>次の発送</span><b>${md(ns.date)}${ns.qty?" "+fmt(numOf(ns.qty))+"枚":""}</b>`:""}</div>
    <button type="button" class="btn o-openb" data-oopen="${E(o.id)}">案件を開く（記録・変更）</button>${o.slipGrid?`<button type="button" class="btn o-openb" data-oslip="${E(o.id)}">📄 作業伝票を見る</button>`:""}`:""}</div>`}
function listHtml(){const qq=LS.q.trim();
  let a=all().filter(o=>LS.f==="すべて"||(LS.f==="進行中"?!isDone(o):stage(o)===LS.f));
  if(qq)a=a.filter(o=>[o.customer,o.name,o.dest,o.shipper,o.memo,...(()=>{const n=[];WB.each(o,s=>n.push(s.no,String(s.no).replace(/-/g,"")));return n})()].join(" ").includes(qq));
  a.sort((x,y)=>(x.due||"9999").localeCompare(y.due||"9999"));
  return a.length?a.map(card).join(""):`<div class="empty">該当する案件はありません。<br>作業伝票を読み込むか、「＋ 案件を登録」から入れてください。</div>`}
function chipsHtml(){const cnt={};all().forEach(o=>{const s=stage(o);cnt[s]=(cnt[s]||0)+1});
  return CHIPS.filter(f=>f==="進行中"||f==="すべて"||cnt[f]).map(f=>`<button type="button" aria-pressed="${f===LS.f}" data-of="${f}">${f}${cnt[f]?" "+cnt[f]:""}</button>`).join("")}
let IMP=null; // 伝票から読み込んだ下書き
async function impSlip(file){if(!file)return;
  if(!/\.xlsx$/i.test(file.name)){toast("Excelの作業伝票（.xlsx）を入れてください");return}
  try{const o=parseSlip(await readBook(await file.arrayBuffer()));o.id="ord:"+uid();await slipPrep(o.slipGrid);
    const ex=sameOrd(o);IMP=ex?mergeSlip(ex,o):o;go("order","imp");
    toast(ex?`同じ商品の案件「${ex.name||ex.customer}」を、変更した伝票の内容で上書きします。確認して保存してください`:o.slipSheet?`「${o.slipSheet}」（伝票発行日がいちばん新しいシート）を読み込みました。確認して保存してください`:"伝票を読み込みました。確認して保存してください")}
  catch(err){console.error(err);toast("読み込めませんでした（.xlsx の作業伝票か確認してください）")}}
/* 変更が入った作業伝票：得意先と製品名が同じ案件があれば、その案件を上書きする（進行中の案件を優先、なければ最後に更新したもの） */
const okey=s=>String(s||"").normalize("NFKC").replace(/[\s　・()（）「」『』【】]/g,"").toLowerCase();
function sameOrd(n){if(!okey(n.name))return null;
  const c=all().filter(o=>okey(o.name)===okey(n.name)&&(!okey(n.customer)||!okey(o.customer)||okey(o.customer)===okey(n.customer)));
  c.sort((a,b)=>(isDone(a)-isDone(b))||((b.updated||0)-(a.updated||0)));return c[0]||null}
// 伝票の項目は新しい伝票で置きかえ、工程の進み具合（発注・入荷・作業・発送の記録、担当、自社在庫）は残す
function mergeSlip(old,n){const o=JSON.parse(JSON.stringify(old)),ch=[];
  const lab={customer:"得意先",name:"物件名",qty:"注文枚数",due:"納期（完納）",staff:"担当",shipper:"荷主",dest:"送り先"};
  for(const k in lab){const a=String(o[k]||"").trim(),b=String(n[k]||"").trim();if(b&&a!==b){ch.push(k==="due"?`${lab[k]} ${md(a)||"なし"} → ${md(b)}`:k==="shipper"||k==="dest"?`${lab[k]}`:`${lab[k]} ${a||"なし"} → ${b}`);o[k]=b}}
  // メモ：伝票の行は新しいものに。手で足した行（伝票にない見出しの行）は残す
  const nm=String(n.memo||"").split("\n").filter(Boolean),heads=new Set(nm.map(l=>l.split("：")[0]).concat(["納品条件","サイズ","紙質","連量","色数","指定色","印刷場所","紐","紐長さ","底紙","ケース","サンプル","受注条件","単価","単価備考","担当者（先方）"]));
  const keep=String(o.memo||"").split("\n").filter(l=>l.trim()&&!nm.includes(l)&&!heads.has(l.split("：")[0]));
  const memo=nm.concat(keep).join("\n");if(memo!==String(o.memo||""))ch.push("メモ（伝票の内容）");o.memo=memo;
  const om=rows(o).slice(),used=new Set(),out=[];
  const prog=m=>m.stock||m.orderBy||m.by||(m.recv&&m.recv.length)||(m.batches&&m.batches.some(b=>b.done||b.nj))||!["未発注","未着手","未加工",undefined,""].includes(m.status);
  for(const nm2 of rows(n)){let i=om.findIndex((m,j)=>!used.has(j)&&m.item===nm2.item&&(m.supplier||"")===(nm2.supplier||""));if(i<0)i=om.findIndex((m,j)=>!used.has(j)&&m.item===nm2.item);
    if(i<0){out.push(nm2);ch.push(`＋ ${nm2.item}`);continue}used.add(i);const m=om[i];const d=[];
    for(const k of ["spec","qty","supplier","eta"]){if(nm2[k]&&String(nm2[k])!==String(m[k]||"")){d.push(k==="eta"?`予定 ${md(m.eta)||"なし"}→${md(nm2.eta)}`:k==="qty"?`数量 ${m.qty||"なし"}→${nm2.qty}`:k==="supplier"?`発注先 ${m.supplier||"なし"}→${nm2.supplier}`:"仕様");m[k]=nm2[k]}}
    if(nm2.batches&&nm2.batches.length){const keepB=(m.batches||[]).filter(b=>b.done||b.nj||(b.sls&&b.sls.length));const nb=nm2.batches.filter(b=>!keepB.some(k=>k.date===b.date&&String(k.qty)===String(b.qty)));
      const sig=x=>(x||[]).filter(b=>!b.done&&!b.nj).map(b=>b.date+"/"+b.qty).join(",");if(sig(m.batches)!==sig(nb))d.push("予定");m.batches=keepB.concat(nb)}
    if(d.length)ch.push(`${m.item}：${d.join("、")}`);out.push(m)}
  om.forEach((m,j)=>{if(used.has(j))return;if(prog(m)||m.item==="内職加工")out.push(m);else ch.push(`− ${m.item}（新しい伝票にないので外しました）`)});
  o.materials=out;o.slipGrid=n.slipGrid;o.slipSheet=n.slipSheet;o.slipCount=n.slipCount;
  ch.push(...slipToNj(old,o,true));
  if(!njLinked(o).length)njLike(o).forEach(x=>ch.push(`内職進捗の「${x.item}」（${NJ_SHORT[x.place]||x.place}）は、この案件とつながっていないので変わりません。先に案件の画面で「この案件とつなぐ」を押してから、伝票を入れ直してください`));
  o._over={old:old.slipGrid||null,ch,fresh:n};return o}
/* PC：作業伝票ファイルをドラッグ＆ドロップで読み込む（案件一覧の画面のどこに落としてもよい） */
let dropOn=false;
function dropInit(){if(dropOn)return;dropOn=true;let n=0;
  const box=()=>q(".o-imp");const hasFile=e=>[...(e.dataTransfer?.types||[])].includes("Files");
  const off=()=>{n=0;box()?.classList.remove("o-over")};
  addEventListener("dragenter",e=>{if(!box()||!hasFile(e))return;e.preventDefault();n++;box().classList.add("o-over")});
  addEventListener("dragover",e=>{if(!box()||!hasFile(e))return;e.preventDefault();e.dataTransfer.dropEffect="copy"});
  addEventListener("dragleave",e=>{if(!box()||!hasFile(e))return;if(--n<=0)off()});
  addEventListener("drop",e=>{if(!box()||!hasFile(e))return;e.preventDefault();off();impSlip(e.dataTransfer.files[0])})}
function vOrders(){
  const act=all().filter(o=>!isDone(o));const late=act.filter(o=>o.due&&daysLeft(o.due)<0).length;const wk=act.filter(o=>o.due&&daysLeft(o.due)>=0&&daysLeft(o.due)<=7).length;
  return {title:"案件・進捗",html:`
    <div class="o-sum"><div><b>${act.length}</b><span>進行中</span></div><div><b class="${wk?"o-red":""}">${wk}</b><span>7日以内の納期</span></div><div><b class="${late?"o-red":""}">${late}</b><span>納期超過</span></div></div>
    <label class="o-imp"><input type="file" id="oFile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden><span>📄 作業伝票（Excel）を読み込む</span><small class="o-dnd">またはファイルをここにドラッグ</small></label>
    <button class="btn" data-go="order" data-arg="new">＋ 案件を登録（手で入力）</button>
    <button class="btn" data-go="gantt">📊 ガントチャートで見る</button>
    <input type="search" id="oQ" placeholder="得意先・物件名・送り先で検索" value="${E(LS.q)}">
    ${phOn()?'<div class="o-photos card" id="oPhotos"></div>':""}
    <div class="seg" id="oChips">${chipsHtml()}</div>
    <div class="list" id="oList">${listHtml()}</div>`,
    after(){
      const paint=()=>{q("#oList").innerHTML=listHtml();WB.hydrate(q("#oList"))};WB.hydrate(q("#oList"));
      q("#oQ").oninput=e=>{LS.q=e.target.value;paint()};
      q("#oChips").onclick=e=>{const b=e.target.closest("[data-of]");if(!b)return;LS.f=b.dataset.of;q("#oChips").innerHTML=chipsHtml();paint()};
      q("#oList").onclick=e=>{const t=e.target.closest("[data-otog]");if(t){const id=t.dataset.otog;LS.open.has(id)?LS.open.delete(id):LS.open.add(id);const y=t.getBoundingClientRect().top;paint();const n=[...document.querySelectorAll("[data-otog]")].find(x=>x.dataset.otog===id);if(n)scrollBy(0,n.getBoundingClientRect().top-y);return}
        const b=e.target.closest("[data-oopen]");if(b)go("order",b.dataset.oopen);const sl=e.target.closest("[data-oslip]");if(sl){const o=all().find(x=>x.id===sl.dataset.oslip);if(o)showSlip(o.slipGrid)}};
      q("#oFile").onchange=e=>{const file=e.target.files[0];e.target.value="";impSlip(file)};
      dropInit();
      if(phOn()){const b=q("#oPhotos");b.onchange=e=>{if(e.target.matches("[data-phin]"))phAdd(e.target)};b.onclick=e=>{const x=e.target.closest("[data-phv]");if(x)phView(x.dataset.phv)};phPaint();phLoad()}
    }}}

/* ---------- 案件の入力画面 ---------- */
const segB=(list,cur,attr)=>`<div class="seg o-wrap">${list.map(s=>`<button type="button" ${attr}="${E(s)}" aria-pressed="${cur===s}">${E(s)}</button>`).join("")}</div>`;
const iniB=(cur,attr)=>`<div class="o-ini">${MEMBERS.map(x=>`<button type="button" ${attr}="${x}" aria-pressed="${cur===x}" aria-label="確認者 ${x}">${x}</button>`).join("")}</div>`;
const dateIn=(attr,val,label)=>`<input type="hidden" ${attr} value="${E(val||"")}"><button type="button" class="o-date${val?"":" ph"}" data-odate data-title="${E(label)}">${val?md(val):"月/日"}</button>`;
function specCtl(m){
  if(SPECOPTS[m.item]){const v=m.item==="製袋加工"?bagMatch(m.spec):String(m.spec||"");
    return `<div class="seg o-wrap">${SPECOPTS[m.item].map(x=>`<button type="button" data-opt="${E(x)}" aria-pressed="${v===x}">${E(x)}</button>`).join("")}</div><input data-k="spec" value="${E(v)}" placeholder="上から選ぶか、ほかの内容を入力">`}
  if(isLami(m))return `<select data-k="spec">${["グロスPP","マットPP"].map(x=>`<option ${m.spec===x?"selected":""}>${x}</option>`).join("")}</select>`;
  const ph=m.item==="発送"?"例：チャーター便":m.item==="梱包作業"?"例：任意ケース 指定200枚入り":m.item==="引き上げ状況"?"例：内職さん3軒":isProc(m)?"":"例：晒竜王Wハトロン 129.5kg";
  return `<input data-k="spec" value="${E(m.spec)}" placeholder="${ph}">`}
function matRow(m,i,o){const proc=isProc(m),lami=isLami(m);const sts=proc?PST:lami?LST:BST;const st=m.status||sts[0];
  let body;
  if(proc){const t=target(m,o),d=doneSum(m),plan=(m.batches||[]).filter(b=>!b.done).reduce((a,b)=>a+numOf(b.qty),0),ship=m.item==="発送",pick=m.item==="引き上げ状況";
    const doneW=ship?"発送済み":pick?"引き上げ済み":m.item==="梱包作業"?"梱包済み":"完了";
    const big=m.item==="梱包作業"?`<div class="o-pack"><span>梱包済枚数</span><b>${fmt(d)}<small>枚</small></b><em>${t?`/ ${fmt(t)}枚　残り ${fmt(Math.max(0,t-d))}枚`:""}</em>${t?`<i><b style="width:${Math.min(100,Math.round(d/t*100))}%"></b></i>`:""}</div>`:"";
    const sel=String(m.supplier||"").split("・").map(x=>x.trim());
    body=big+`<div class="o-g2"><label>${ship?"発送する枚数":pick?"引き上げる枚数":"作業する枚数"}<input data-k="qty" inputmode="numeric" value="${E(m.qty)}" placeholder="${o.qty?fmt(numOf(o.qty))+"（注文枚数）":"枚数"}"></label>${pick?"<span></span>":`<label>${ship?"運送会社など":"作業先・担当"}<input data-k="supplier" value="${E(m.supplier)}"></label>`}</div>
      ${pick?`<label>引き上げ先（複数選べます）</label><div class="seg o-wrap">${PICK.map(x=>`<button type="button" data-sopt="${x}" aria-pressed="${sel.includes(x)}">${x}</button>`).join("")}</div><input data-k="supplier" value="${E(m.supplier)}" placeholder="上から選ぶか、ほかの引き上げ先を入力">`:""}
      <label>内容</label>${specCtl(m)}${WORKER_ITEMS.includes(m.item)?workerCtl(m):""}
      <label>${ship?"発送の予定と実績（分納）":pick?"引き上げの予定と実績（分けて記録できます）":m.item==="梱包作業"?"梱包の途中経過（分けて記録できます）":"戻り・完了の記録（分けて記録できます）"}</label>
      <div class="o-bt">${(m.batches||[]).map((b,j)=>`<div class="o-bl" data-j="${j}"${b.nj?` data-nj="${E(b.nj)}"`:""}>${dateIn('data-b="date"',b.date,m.item+"の日付")}<input data-b="qty" inputmode="numeric" value="${E(b.qty)}" placeholder="${!b.done&&!b.qty&&t>d+plan?"残り "+fmt(t-d-plan):"枚数"}" aria-label="枚数"><label class="o-ck"><input type="checkbox" data-b="done" ${b.done?"checked":""}>済</label><button type="button" class="mini" data-brm aria-label="この行を削除">×</button>${b.nj?'<span class="o-bnj">🧰 内職進捗から</span>':""}${BATCH_BY.includes(m.item)?`<div class="o-bby"><span>作業者</span>${MEMBERS.map(x=>`<button type="button" data-bby="${x}" aria-pressed="${String(b.by||"").split("・").includes(x)}">${x}</button>`).join("")}</div>`:""}${ship?WB.box(b):""}</div>`).join("")}</div>
      <div class="o-bsum">${t?`<b>${doneW} ${fmt(d)}</b> / ${fmt(t)}枚${t-d>0?`（残り ${fmt(t-d)}枚）`:""}${plan?` <span class="note${d+plan>t?" o-late":""}">これからの予定 ${fmt(plan)}枚${d+plan>t?`（注文枚数より ${fmt(d+plan-t)}枚多い）`:""}</span>`:""}`:`<b>${doneW} ${fmt(d)}枚</b>`}</div>
      <button type="button" class="btn" data-badd>＋ ${ship?"発送予定を追加":"記録を追加"}</button>${m.item==="内職加工"?njBox(o,true):""}`}
  else if(lami)body=`<div class="o-g2"><label>加工枚数<input data-k="qty" inputmode="numeric" value="${E(m.qty)}" placeholder="${o.qty?fmt(numOf(o.qty)):"枚数"}"></label><label>加工の種類${specCtl(m)}</label></div>
    <div class="o-g2"><label>加工予定日${dateIn('data-k="eta"',m.eta,"加工予定日")}</label><span></span></div>${workerCtl(m)}`;
  else{const t=recvTarget(m,o),d=recvSum(m),u=unitOf(m);
    const fixed=SUPOPTS[m.item];const sv=String(m.supplier||"").trim();
    body=(fixed?`<label>発注先</label><div class="seg o-wrap">${fixed.concat(["その他"]).map(x=>`<button type="button" data-supopt="${E(x)}" aria-pressed="${x==="その他"?!!sv&&!fixed.includes(sv):sv===x}">${E(x)}</button>`).join("")}</div>
      <input data-k="supplier" value="${E(sv)}" list="oSup" placeholder="その他のときは発注先を入力" aria-label="発注先"${!sv||fixed.includes(sv)?" hidden":""}>
      <div class="o-g2"><label>数量<input data-k="qty" value="${E(m.qty)}" placeholder="例：10750枚"></label><span></span></div>`
    :`<div class="o-g2"><label>数量<input data-k="qty" value="${E(m.qty)}" placeholder="例：10750枚"></label><label>${isOut(m)?"外注先":"発注先"}<input data-k="supplier" value="${E(m.supplier)}" list="oSup" placeholder="取引先から選べます"></label></div>`)+`
    <label>内容</label>${specCtl(m)}
    <div class="o-g2"><label>${isOut(m)?"納品予定日":"入荷予定日"}${dateIn('data-k="eta"',m.eta,isOut(m)?"納品予定日":"入荷予定日")}</label>${STOCK.includes(m.item)?`<div class="o-stk"><span>${m.stock?"在庫品を使う":"在庫品のときだけ"}</span><button type="button" data-stock aria-pressed="${!!m.stock}">${m.stock?"✓ 自社在庫":"自社在庫にする"}</button></div>`:"<span></span>"}</div>
    ${m.stock?'<span class="note">自社の在庫を使います（発注・入荷の記録はいりません）</span>':isRecv(m)?`<label>入荷の記録（届いたら入力）</label>
      <div class="o-bt">${(m.recv||[]).map((r,j)=>`<div class="o-rl" data-j="${j}">${dateIn('data-r="date"',r.date,m.item+"の入荷日")}<input data-r="qty" inputmode="numeric" value="${E(r.qty)}" placeholder="数量" aria-label="数量"><select data-r="by" aria-label="確認者"><option value="">確認者</option>${MEMBERS.map(x=>`<option ${r.by===x?"selected":""}>${x}</option>`).join("")}</select><button type="button" class="mini" data-rrm aria-label="この行を削除">×</button></div>`).join("")}</div>
      <div class="o-bsum"><b>入荷 ${fmt(d)}${E(u)}</b>${t?` / ${fmt(t)}${E(u)}${t-d>0?`（残り ${fmt(t-d)}${E(u)}）`:""}`:""}</div>
      <button type="button" class="btn" data-radd>＋ 入荷を記録</button>`:""}`}
  return `<div class="o-mrow${rowDone(m)?" o-rd":""}" data-i="${i}"><div class="o-mh"><input data-k="item" value="${E(m.item)}" list="oNames" aria-label="工程名" class="o-mname"><button type="button" class="mini" data-rm style="color:var(--warn)">削除</button></div>
    ${body}<div class="o-segst">${segB(sts,st,"data-ms")}</div>${!proc&&!isRecv(m)&&!lami&&!m.stock?whoRow(m,st):""}</div>`}
/* ---------- 届いた品の写真（名前の書いていない品が届いたとき、案件・進捗の画面上部の枠にまとめて入れる。確認したら削除）。画像はシートの「写真」タブに1枚1行 ---------- */
const phDate=a=>a?md(isoD(new Date(a))):"";
const phOn=()=>!!(window.Cloud&&Cloud.enabled&&Cloud.photoAdd);
let PH=null;const PHD={}; // PH: 写真の一覧（中身なし）, PHD: 読んだ画像
// 届いた品の写真は入れてから3か月（90日）たったら自動で消す（藤本さん指定）。作業伝票の写真は消さない
const PH_DAYS=90;const phOld=p=>p.item!==SLIP_PH&&p.item!==WB.ITEM&&p.at&&Date.now()-new Date(p.at).getTime()>PH_DAYS*864e5;
let phPurged=false;async function phPurge(old){if(phPurged||!old.length)return;phPurged=true;for(const p of old){try{await Cloud.photoDel(p.id)}catch(e){console.error(e);break}}}
function phLoad(){if(!phOn())return;Cloud.photoList().then(l=>{const old=l.filter(phOld);PH=l.filter(p=>p.item!==SLIP_PH&&p.item!==WB.ITEM&&p.item!=="連絡"&&!phOld(p));phPaint();phPurge(old)}).catch(e=>{console.error(e);PH=PH||[];phPaint()})}
function phPaint(){document.querySelectorAll("#oPhotos").forEach(el=>{
  const l=PH||[];
  el.innerHTML=`<div class="o-phh"><b>📷 届いた品の写真</b><span class="note">何の品か分からない時に。確認したら削除（3か月たつと自動で消えます）</span></div><div class="o-phl">${l.map(p=>`<button type="button" class="o-pht" data-phv="${E(p.id)}" aria-label="写真を大きく見る">${PHD[p.id]?`<img src="${PHD[p.id]}" alt="">`:"<span>📷</span>"}<small>${phDate(p.at)} ${E(p.by||"")}</small></button>`).join("")}
    <label class="o-phadd"><input type="file" accept="image/*" capture="environment" hidden data-phin>📷<small>撮って保存</small></label></div><label class="o-phalb"><input type="file" accept="image/*" hidden data-phin>アルバムから選ぶ</label>${PH===null?'<span class="note">写真を読み込み中…</span>':""}`;
  l.forEach(p=>{if(PHD[p.id]===undefined){PHD[p.id]="";Cloud.photoGet(p).then(d=>{PHD[p.id]=d;const b=document.querySelector(`[data-phv="${p.id}"]`);if(b&&d)b.firstElementChild.replaceWith(Object.assign(new Image(),{src:d,alt:""}))}).catch(e=>{console.error(e);delete PHD[p.id]})}})})}
async function phShrink(file){const url=URL.createObjectURL(file);try{const img=await new Promise((ok,ng)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=ng;i.src=url});
  const k=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement("canvas");c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
  c.getContext("2d").drawImage(img,0,0,c.width,c.height);return c.toDataURL("image/jpeg",0.7)}finally{URL.revokeObjectURL(url)}}
async function phAdd(input){const f=input.files[0];input.value="";if(!f)return;const item="";
  toast("写真を入れています…");try{const d=await phShrink(f);const id=await Cloud.photoAdd("",item,d);PHD[id]=d;(PH=PH||[]).push({id,ord:"",item,at:new Date().toISOString(),by:Cloud.user||"",row:0});phPaint();toast("写真を入れました（全員が見られます）")}
  catch(e){console.error(e);toast("写真を入れられませんでした。電波のよい所でもう一度お試しください")}}
function phView(id){const p=(PH||[]).find(x=>x.id===id);if(!p)return;let d=document.getElementById("oPh");
  if(!d){d=document.createElement("dialog");d.id="oPh";d.className="o-slip o-phdlg";document.body.appendChild(d);
    d.addEventListener("click",async e=>{if(e.target===d||e.target.closest("[data-pclose]")){d.close();return}const del=e.target.closest("[data-pdel]");if(!del)return;
      if(!del.dataset.sure){del.dataset.sure="1";del.textContent="もう一度押すと削除";return}
      try{await Cloud.photoDel(d._id);PH=PH.filter(x=>x.id!==d._id);delete PHD[d._id];d.close();phPaint();toast("写真を削除しました")}catch(err){console.error(err);toast("削除できませんでした")}})}
  d._id=id;d.innerHTML=`<div class="o-sh"><b>届いた品の写真　${phDate(p.at)} ${E(p.by||"")}</b><span><button type="button" class="btn" data-pdel>確認したので削除</button> <button type="button" class="btn" data-pclose>閉じる</button></span></div><div class="o-phbig">${PHD[id]?`<img src="${PHD[id]}" alt="届いた品の写真">`:"読み込み中…"}</div>`;
  d.showModal();if(!PHD[id])Cloud.photoGet(p).then(x=>{PHD[id]=x;if(d._id===id&&d.open)d.querySelector(".o-phbig").innerHTML=x?`<img src="${x}" alt="">`:"写真が見つかりません"})}
// 人のボタンは1組：発注済みで1回押す＝発注した人、入荷を確認したらその人がもう一度押す＝入荷済み
function whoTxt(m,st){const io=isOut(m)?"納品":"入荷";
  return st==="入荷済み"?`${io}を確認した人${m.orderBy?`<span class="note">（発注 ${E(m.orderBy)}）</span>`:""}`:st==="発注済み"&&m.orderBy?`発注 ${E(m.orderBy)}<span class="note">　${io}を確認したらその人が押す</span>`:`発注した人<span class="note">　押すと発注済みになります</span>`}
function whoRow(m,st){const cur=st==="入荷済み"?m.by:"";
  return `<input type="hidden" data-k="orderBy" value="${E(st==="未発注"?"":m.orderBy||"")}"><input type="hidden" data-k="by" value="${E(st==="入荷済み"?m.by||"":"")}"><label class="o-whol">${whoTxt(m,st)}</label>${iniB(cur,"data-by")}`}
/* ---------- 内職進捗スケジュール（index.html の nj: 行）とのつながり。nj 行の ord に案件IDを入れる ---------- */
const njLinked=o=>o.id&&typeof njList==="function"?njList().filter(x=>x.ord===o.id):[];
const njLike=o=>o.id&&typeof njList==="function"&&!isDone(o)?njList().filter(x=>!x.ord&&x.st!==NJ_ST[2]&&njScore(x.item,o.name)>=4):[];
function njBox(o,edit){const l=njLinked(o),lk=edit&&all().some(x=>x.id===o.id)?njLike(o):[];
  const line=x=>`<div class="o-nj"><span class="chip njst s${Math.max(0,NJ_ST.indexOf(x.st))}">${E(x.st)}</span><b>${E(NJ_SHORT[x.place]||x.place)}</b> ${E(x.item)}${x.qty?" "+E(x.qty):""}${x.due1?` <span class="note">納期 ${E(x.due1)}</span>`:""}${edit?` <button type="button" class="mini" data-gonj="${E(x.id)}">開く</button>`:""}</div>`;
  if(!edit)return l.map(line).join("");
  return `<div class="o-njbox"><label>🧰 内職進捗スケジュール</label>${l.length?l.map(line).join(""):'<span class="note">この案件の内職はまだ依頼されていません。</span>'}
    ${lk.map(x=>`<div class="o-nj o-njlike"><span class="note">品名が近い内職：</span><b>${E(NJ_SHORT[x.place]||x.place)}</b> ${E(x.item)}${x.qty?" "+E(x.qty):""} <button type="button" class="mini" data-linknj="${E(x.id)}">この案件とつなぐ</button></div>`).join("")}
    ${all().some(x=>x.id===o.id)?`<button type="button" class="btn" data-newnj>🧰 内職を依頼する（内職進捗スケジュールに入れる）</button><span class="note">入力中の内容は先に「保存」してから押してください。</span>`:""}</div>`}
// 内職の状態を案件の「内職加工」に入れる：作業先（刑務所・拘置所）、作業中、完了したら「戻り・完了の記録」に1行（nj印つき）
function njSync(x,oldOrd){
  const strip=o=>{const m=o&&(o.materials||[]).find(m=>m.item==="内職加工");if(m&&m.batches&&m.batches.some(b=>b.nj===x.id)){m.batches=m.batches.filter(b=>b.nj!==x.id);fixSt(m,o);o.updated=Date.now();o.updatedBy=who()}};
  const fixSt=(m,o)=>{const t=target(m,o),d=doneSum(m);if(t&&d>=t)m.status="完了";else if(m.status==="完了"&&t&&d<t)m.status="作業中"};
  if(oldOrd&&oldOrd!==x.ord)strip(all().find(o=>o.id===oldOrd));
  const o=x.ord&&all().find(o=>o.id===x.ord);if(!o)return;
  if(x.gone){strip(o);return}
  o.materials=o.materials||[];let m=o.materials.find(m=>m.item==="内職加工"||m.item==="内職作業");
  if(!m){m={item:"内職加工",status:"未着手",batches:[]};o.materials.push(m)}m.item="内職加工";
  const pl=NJ_SHORT[x.place]||x.place,sup=String(m.supplier||"").split("・").map(s=>s.trim()).filter(Boolean);if(pl&&!sup.includes(pl)&&!sup.includes(NJ_ALIAS[x.place])&&!sup.includes(x.place)){sup.push(pl);m.supplier=sup.join("・")}
  if(!m.spec&&x.work)m.spec=x.work;
  const old=(m.batches||[]).find(b=>b.nj===x.id);m.batches=(m.batches||[]).filter(b=>b.nj!==x.id);
  // 内職進捗に記録した「引き取り・納品」（戻り）を、そのまま「戻り・完了の記録」に入れる（二度入力しないため。藤本さん 12/26）。
  // 同じ日付・枚数を案件のほうに手で入れてあれば、それと置きかえる（二重に数えない）
  const inn=njMv(x,"in");
  inn.forEach(v=>{const i=m.batches.findIndex(b=>!b.nj&&b.done&&b.date===v.d&&numOf(b.qty)===numOf(v.q));if(i>=0)m.batches.splice(i,1);m.batches.push({nj:x.id,date:v.d,qty:String(v.q),done:true})});
  if(x.st===NJ_ST[2]&&!inn.length)m.batches.push({nj:x.id,date:old&&old.date||TODAY(),qty:x.qty?String(numOf(x.qty)||x.qty):"",done:true});
  if(m.status==="未着手"||!m.status)m.status="作業中";fixSt(m,o);
  // 少し足りずに終わったとき（不良など）：この案件の内職がすべて「完了」で、依頼した枚数が足りていれば工程も完了
  const l=njLinked(o);if(l.length&&l.every(y=>y.st===NJ_ST[2])&&l.reduce((n,y)=>n+numOf(y.qty),0)>=target(m,o))m.status="完了";
  o.updated=Date.now();o.updatedBy=who()}
function vOrder(arg){
  const src=arg==="imp"?IMP:arg==="new"?null:all().find(x=>x.id===arg);
  if(arg!=="new"&&arg!=="imp"&&!src)return {title:"案件",html:'<div class="empty">この案件は見つかりません（消された可能性があります）</div>'};
  const imported=arg==="imp";const isNew=!src||imported;
  const o=src?JSON.parse(JSON.stringify(src)):{id:"ord:"+uid(),materials:FLOW.filter(x=>!["ケース仕入れ","底ボール仕入れ","口紙仕入れ","ラミネート加工","内職加工"].includes(x)).map(n=>({item:n,status:PROC.includes(n)?"未着手":"未発注",batches:PROC.includes(n)?[]:undefined}))};
  o.materials=rows(o);
  return {title:imported?(o._over?"変更した伝票で上書き":"伝票から読み込んだ案件"):isNew?"案件を登録":"案件を編集",side:!!o.slipGrid,html:`<div class="o-split"><div class="o-main">
    ${o.slipGrid?'<button type="button" class="btn" id="fSlip">📄 作業伝票を見る</button>':isNew?"":'<span class="note o-noslip">📄 この案件には作業伝票が保存されていません。下の「伝票Excelを入れ直す」で入れられます</span>'}
    ${isNew?"":`<label class="o-reslip"><input type="file" accept=".xlsx" hidden id="fSlipFile">📥 伝票Excelを入れ直す<span class="note">（作業伝票の表と製品の写真だけを新しくします。入力中の内容は保存してから）</span></label>`}
    ${imported&&o._over?`<div class="card now o-over1"><span class="eyebrow">同じ商品の案件を上書き</span><b>「${E(o.name||o.customer)}」の案件を、変更した伝票の内容に置きかえます</b><span class="note">発注・入荷・作業・発送の記録、担当、自社在庫はそのまま残します。「保存」を押すまでは変わりません。</span>${o._over.ch.length?`<ul class="o-chg">${o._over.ch.map(x=>`<li>${E(x)}</li>`).join("")}</ul>`:'<span class="note">伝票の内容に変わったところはありませんでした（作業伝票の表だけ新しくします）。</span>'}<button type="button" class="btn" id="fNoOver">上書きしないで、別の新しい案件として入れる</button></div>`:""}
    ${imported&&o.slipSheet?`<div class="card now"><span class="eyebrow">読み込んだシート</span><b>「${E(o.slipSheet)}」</b><span class="note">作業伝票のシートが${o.slipCount}枚あったので、伝票発行日がいちばん新しいシートを読みました。</span></div>`:""}
    <div class="card">
      <div class="o-g2"><label>得意先<input id="fC" value="${E(o.customer)}"></label><label>注文枚数<input id="fQ" inputmode="numeric" value="${E(o.qty)}"></label></div>
      <label>物件名<input id="fN" value="${E(o.name)}"></label>
      <div class="o-g2"><label>納期（完納）${dateIn('id="fD"',o.due,"納期（完納）")}</label><label>担当<input id="fT" value="${E(o.staff)}"></label></div>
      <label>荷主<textarea id="fSh" rows="4" placeholder="後報">${E(o.shipper)}</textarea></label>
      <label>送り先<textarea id="fDe" rows="4" placeholder="後報">${E(o.dest)}</textarea></label>
    </div>
    <h2>工程（資材・作業）</h2><span class="note">上から順に進みます。ない工程は「削除」してください。</span>
    <div id="fMats" class="list"></div><div id="fNj"></div>
    <div class="seg o-wrap" id="fAdd"></div>
    <label>メモ<textarea id="fM" rows="5">${E(o.memo)}</textarea></label>
    ${imported&&!o._over?'<span class="note">資材と外注は「未発注」、ラミネート加工は「未加工」で入れています。進んでいるものは切り替えてください。</span>':""}
    ${!isNew&&o.updatedBy?`<span class="note">最後に保存：${E(o.updatedBy)}さん ${o.updated?new Date(o.updated).toLocaleString("ja-JP",{month:"numeric",day:"numeric",hour:"numeric",minute:"2-digit"}):""}</span>`:""}
    <datalist id="oSup">${supNames().map(n=>`<option value="${E(n)}">`).join("")}</datalist>
    <datalist id="oNames">${FLOW.map(n=>`<option value="${n}">`).join("")}</datalist>
    <div class="o-foot">${o.slipGrid?'<button type="button" class="btn o-slipb" id="fSlip2">📄 伝票</button>':""}<button class="btn primary" id="fSave">保存</button>${isNew?"":'<button class="btn" id="fDel" style="color:var(--warn);border-color:var(--warn)">削除</button>'}</div></div>
    ${o.slipGrid?`<aside class="o-side" aria-label="作業伝票"><div class="o-sh"><b>作業伝票「${E(o.slipGrid.name)}」</b><span><button type="button" class="btn" id="fSlipPrint">印刷・PDF</button></span></div><div class="o-sw" id="fSideW">${slipTable(o.slipGrid)}</div></aside>`:""}</div>`,
    after(){
      const cur=()=>({id:o.id,name:q("#fN").value,qty:q("#fQ").value});
      if(!isNew)slipSeen(o.id); // 案件を開いたら「新しい作業伝票」は見たことにする
      if(q("#fSlip"))q("#fSlip").onclick=()=>showSlip(o.slipGrid);if(q("#fSlip2"))q("#fSlip2").onclick=()=>showSlip(o.slipGrid);
      if(q("#fSlipPrint"))q("#fSlipPrint").onclick=()=>printSlip(o.slipGrid);
      if(q("#fNoOver"))q("#fNoOver").onclick=()=>{IMP=o._over.fresh;render();scrollTo(0,0);toast("新しい案件として入れます。確認して保存してください")};
      if(q("#fSlipFile"))q("#fSlipFile").onchange=e=>{const f=e.target.files[0];e.target.value="";reSlip(o.id,f)};
      if(q("#fSideW")){fitSide();slipPlace(q("#fSideW"));slipImgs(q("#fSideW"))}if(!isNew){slipUpload(o.id);WB.upload(o.id)}
      const pressed=(root,attr)=>root.querySelector(`[${attr}][aria-pressed="true"]`);
      const setSt=(r,st)=>{r.querySelectorAll("[data-ms]").forEach(x=>x.setAttribute("aria-pressed",x.dataset.ms===st));r.classList.toggle("o-rd",st==="入荷済み");
        const ob=r.querySelector("[data-k=orderBy]").value,bb=r.querySelector("[data-k=by]").value;
        r.querySelector(".o-whol").innerHTML=whoTxt({item:r.querySelector("[data-k=item]").value,orderBy:ob},st);
        r.querySelectorAll("[data-by]").forEach(x=>x.setAttribute("aria-pressed",st==="入荷済み"&&x.dataset.by===bb))};
      const readMats=()=>[...document.querySelectorAll("#fMats .o-mrow")].map(r=>{const m={};r.querySelectorAll("[data-k]").forEach(i=>m[i.dataset.k]=i.value.trim());
        m.status=pressed(r,"data-ms")?.dataset.ms;
        if(isProc(m)){m.batches=[...r.querySelectorAll(".o-bl")].map(l=>({...(l.dataset.nj?{nj:l.dataset.nj}:{}),date:l.querySelector("[data-b=date]").value,qty:l.querySelector("[data-b=qty]").value.trim(),done:l.querySelector("[data-b=done]").checked,...(l.querySelector("[data-bby]")?{by:[...l.querySelectorAll('[data-bby][aria-pressed="true"]')].map(x=>x.dataset.bby).join("・")}:{}),...(sl=>sl.length?{sls:sl}:{})(WB.fromRow(l))}));
          if(!PST.includes(m.status))m.status="未着手";const t=target(m,cur()),d=doneSum(m);if(t&&d>=t)m.status="完了";else if(d>0&&m.status==="未着手")m.status="作業中"}
        else if(isLami(m)){if(!LST.includes(m.status))m.status="未加工"}
        else{if(!BST.includes(m.status))m.status="未発注";
          if(STOCK.includes(m.item)){m.stock=r.querySelector('[data-stock][aria-pressed="true"]')?true:undefined;if(m.stock){m.status="入荷済み";return m}}
          if(isRecv(m)){m.recv=[...r.querySelectorAll(".o-rl")].map(l=>({date:l.querySelector("[data-r=date]").value,qty:l.querySelector("[data-r=qty]").value.trim(),by:l.querySelector("[data-r=by]").value}));const t=recvTarget(m,cur()),d=recvSum(m);if(t&&d>=t)m.status="入荷済み";else if(d>0&&m.status==="未発注")m.status="発注済み"}
          else{if(m.status!=="入荷済み")m.by="";if(m.status==="未発注"||!m.orderBy)m.orderBy=undefined}}
        return m});
      const redraw=ms=>{ms.sort((a,b)=>rank(a)-rank(b));q("#fMats").innerHTML=ms.map((m,i)=>matRow(m,i,cur())).join("");q("#fNj").innerHTML=!ms.some(m=>m.item==="内職加工")&&(njLinked(o).length||njLike(o).length)?`<div class="card">${njBox(o,true)}</div>`:"";
        const have=ms.map(m=>m.item);q("#fAdd").innerHTML=FLOW.filter(x=>!have.includes(x)).concat(["その他"]).map(x=>`<button type="button" data-oadd="${x}">＋ ${x}</button>`).join("");WB.hydrate(q("#fMats"))};
      WB.newRow=c=>{const ms=readMats(),i=+c.dataset.i;ms[i].batches.push({date:TODAY(),qty:"",done:false});redraw(ms)};
      const refresh=el=>{const i=+el.dataset.i;const ms=readMats();const tmp=document.createElement("div");tmp.innerHTML=matRow(ms[i],i,cur());
        for(const c of [".o-bsum",".o-pack"]){const n=tmp.querySelector(c),x=el.querySelector(c);if(n&&x)x.innerHTML=n.innerHTML}
        const st=ms[i].status;el.querySelectorAll("[data-ms]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.ms===st));el.classList.toggle("o-rd",["入荷済み","完了","加工済み"].includes(st))};
      redraw(o.materials);
      q("#fAdd").onclick=e=>{const b=e.target.closest("[data-oadd]");if(!b)return;const ms=readMats();const n=b.dataset.oadd==="その他"?"":b.dataset.oadd;
        const m={item:n,status:PROC.includes(n)?"未着手":n==="ラミネート加工"?"未加工":"未発注"};if(SUPDEF[n])m.supplier=SUPDEF[n];if(n==="ラミネート加工")m.spec="グロスPP";if(PROC.includes(n))m.batches=[];ms.push(m);redraw(ms);
        if(!n)[...document.querySelectorAll("#fMats .o-mname")].find(x=>!x.value)?.focus()};
      const view=q("#view");
      view.onclick=e=>{
        const dt=e.target.closest("[data-odate]");if(dt){openPicker(dt);return}
        const gn=e.target.closest("[data-gonj]");if(gn){go("naiedit",gn.dataset.gonj);return}
        if(e.target.closest("[data-newnj]")){go("naiedit",o.id);return}
        const ln=e.target.closest("[data-linknj]");if(ln){const x=MISC.find(y=>y.id===ln.dataset.linknj);if(!x)return;x.ord=o.id;x.upd=Date.now();x.updBy=Cloud.user||"";njSync(x);save();render();toast("つなぎました");return}
        const r=e.target.closest(".o-mrow");if(!r)return;const i=+r.dataset.i;
        const bb=e.target.closest("[data-bby]");if(bb){bb.setAttribute("aria-pressed",bb.getAttribute("aria-pressed")!=="true");return}
        const wb=e.target.closest("[data-wopt]");if(wb){wb.setAttribute("aria-pressed",wb.getAttribute("aria-pressed")!=="true");r.querySelector("[data-k=worker]").value=[...r.querySelectorAll('[data-wopt][aria-pressed="true"]')].map(x=>x.dataset.wopt).join("・");return}
        const sb=e.target.closest("[data-sopt]");if(sb){sb.setAttribute("aria-pressed",sb.getAttribute("aria-pressed")!=="true");const inp=r.querySelector("[data-k=supplier]");const others=inp.value.split("・").map(x=>x.trim()).filter(x=>x&&!PICK.includes(x));
          inp.value=[...[...r.querySelectorAll('[data-sopt][aria-pressed="true"]')].map(x=>x.dataset.sopt),...others].join("・");return}
        const so=e.target.closest("[data-supopt]");if(so){const inp=r.querySelector("[data-k=supplier]");const other=so.dataset.supopt==="その他";
          r.querySelectorAll("[data-supopt]").forEach(x=>x.setAttribute("aria-pressed",x===so));inp.hidden=!other;inp.value=other?(SUPOPTS[r.querySelector("[data-k=item]").value]||[]).includes(inp.value)?"":inp.value:so.dataset.supopt;if(other)inp.focus();return}
        const ob=e.target.closest("[data-opt]");if(ob){const on=ob.getAttribute("aria-pressed")!=="true";r.querySelector("[data-k=spec]").value=on?ob.dataset.opt:"";r.querySelectorAll("[data-opt]").forEach(x=>x.setAttribute("aria-pressed",on&&x===ob));return}
        const ib=e.target.closest("[data-by]");if(ib){const who=ib.dataset.by,ob=r.querySelector("[data-k=orderBy]"),bb=r.querySelector("[data-k=by]");let st=pressed(r,"data-ms")?.dataset.ms||"未発注";
          if(st==="入荷済み"){if(bb.value===who){bb.value="";st="発注済み"}else bb.value=who}   // 同じ人をもう一度＝入荷済みを取り消し
          else if(st==="発注済み"&&ob.value){bb.value=who;st="入荷済み"}
          else{ob.value=who;st="発注済み"}
          setSt(r,st);return}
        if(e.target.closest("[data-stock]")){const sb2=e.target.closest("[data-stock]");sb2.setAttribute("aria-pressed",sb2.getAttribute("aria-pressed")!=="true");const ms=readMats();
          if(!ms[i].stock&&ms[i].status==="入荷済み")ms[i].status="未発注";redraw(ms);return}
        const sm=e.target.closest("[data-ms]");if(sm){if(r.querySelector("[data-k=orderBy]")){const ob=r.querySelector("[data-k=orderBy]"),bb=r.querySelector("[data-k=by]");if(sm.dataset.ms!=="入荷済み")bb.value="";if(sm.dataset.ms==="未発注")ob.value="";setSt(r,sm.dataset.ms);return}
          r.querySelectorAll("[data-ms]").forEach(x=>x.setAttribute("aria-pressed",x===sm));r.classList.toggle("o-rd",["入荷済み","完了","加工済み"].includes(sm.dataset.ms));return}
        if(e.target.closest("[data-rm]")){const ms=readMats();ms.splice(i,1);redraw(ms);return}
        if(e.target.closest("[data-badd]")){const ms=readMats();const m=ms[i];
          m.batches.push({date:"",qty:"",done:false});redraw(ms);
          [...document.querySelectorAll(`#fMats .o-mrow[data-i="${i}"] .o-bl [data-odate]`)].pop()?.click();return}
        if(e.target.closest("[data-brm]")){const ms=readMats();ms[i].batches.splice(+e.target.closest(".o-bl").dataset.j,1);redraw(ms);return}
        if(e.target.closest("[data-radd]")){const ms=readMats();const m=ms[i];const t=recvTarget(m,cur()),d=recvSum(m);(m.recv=m.recv||[]).push({date:TODAY(),qty:t>d?String(t-d):"",by:""});redraw(ms);return}
        if(e.target.closest("[data-rrm]")){const ms=readMats();ms[i].recv.splice(+e.target.closest(".o-rl").dataset.j,1);redraw(ms);return}
      };
      view.oninput=e=>{const r=e.target.closest(".o-mrow");if(!r)return;
        if(e.target.dataset.k==="supplier"){const sel=e.target.value.split("・").map(x=>x.trim());r.querySelectorAll("[data-sopt]").forEach(x=>x.setAttribute("aria-pressed",sel.includes(x.dataset.sopt)))}
        if(e.target.dataset.k==="spec")r.querySelectorAll("[data-opt]").forEach(x=>x.setAttribute("aria-pressed",x.dataset.opt===e.target.value.trim()))};
      view.onchange=e=>{const r=e.target.closest(".o-mrow");if(!r)return;const d=e.target.dataset;
        if(d.k==="item"){redraw(readMats());return}
        if(d.k==="qty"||d.b||d.r==="qty"||d.r==="date")refresh(r)};
      q("#fQ").onchange=()=>redraw(readMats());
      q("#fSave").onclick=()=>{
        if(WB.busy()){toast("送り状を読み取っています。終わってからもう一度「保存」を押してください");return}
        const v={...o,customer:q("#fC").value.trim(),qty:q("#fQ").value.trim(),name:q("#fN").value.trim(),due:q("#fD").value,staff:q("#fT").value.trim(),
          shipper:q("#fSh").value.trim()||"後報",dest:q("#fDe").value.trim()||"後報",materials:readMats().filter(m=>m.item),memo:q("#fM").value,updated:Date.now(),updatedBy:who()};
        if(!v.name&&!v.customer){toast("得意先か物件名を入れてください");return}
        v.name=v.name||"";v.id=o.id;const row=v;
        const over=imported&&o._over?all().find(x=>x.id===o.id):null;delete v._over;WB.settle(v);
        const was=!imported&&src?shipDone(src):over?shipDone(over):false,now=shipDone(v),newly=now&&!was;
        if(over&&now&&!newly){v.shipDoneAt=over.shipDoneAt;v.shipDoneBy=over.shipDoneBy;v.shipDoneName=over.shipDoneName}
        if(newly){v.shipDoneAt=Date.now();v.shipDoneBy=myEmail();v.shipDoneName=who()}else if(!now){delete v.shipDoneAt;delete v.shipDoneBy;delete v.shipDoneName}
        const fresh=imported&&slipIsNew(v,over);if(fresh)slipMark(v);
        DELETED=DELETED.filter(x=>x!==v.id);
        const i=MISC.findIndex(x=>x.id===v.id),prev=i<0?null:MISC[i];if(i<0)MISC.push(row);else MISC[i]=row;const nc=slipToNj(prev,v);
        if(imported)IMP=null;save();back();toast((over?"変更した伝票の内容で上書きしました":"保存しました")+(nc.length?`（内職進捗 ${nc.length}件にも変更を出しました）`:""));if(newly)notifyShip(v);if(fresh)notifySlip(v);if(prev)WB.cleanup(prev,v);WB.upload(v.id);slipUpload(v.id).then(()=>{if(over&&o._over.old&&o._over.old!==v.slipGrid)slipPhDel(o._over.old)})};
      if(q("#fDel"))q("#fDel").onclick=e=>{const b=e.currentTarget;if(!b.dataset.ok){b.dataset.ok="1";b.textContent="もう一度押すと消します（元に戻せません）";return}
        MISC=MISC.filter(x=>x.id!==o.id);markDeleted(o.id);save();back();toast("案件を消しました");if(!imported){slipPhDel(src&&src.slipGrid);if(src)WB.cleanup(src)}};
    }}}

function slipTable(g){if(!g.v){return `<table class="o-st1">${g.rows.map(r=>`<tr>${r.map(c=>`<td>${E(c).replace(/\n/g,"<br>")}</td>`).join("")}</tr>`).join("")}</table>`}
  const tw=g.w.reduce((a,b)=>a+b,0),skip=new Set(),span={};
  g.m.forEach(([r1,c1,r2,c2])=>{span[r1+","+c1]=[r2-r1+1,c2-c1+1];for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++)if(r!==r1||c!==c1)skip.add(r+","+c)});
  const bd=n=>["left","right","top","bottom"].map((s,i)=>n>>i&1?`border-${s}:${n>>(i+4)&1?2:1}px solid #333;`:"").join("");
  const th=g.h.reduce((a,b)=>a+b,0);
  let html=`<div class="o-stw" style="width:${tw}px"><table class="o-st2"><colgroup>${g.w.map(x=>`<col style="width:${(x/tw*100).toFixed(2)}%">`).join("")}</colgroup>`;
  for(let r=1;r<=g.nr;r++){html+=`<tr style="height:${g.h[r-1]}px">`;for(let c=1;c<=g.nc;c++){const k=r+","+c;if(skip.has(k))continue;const x=g.c[k]||[""];const sp=span[k];
    // 結合セルの罫線は、右端・下端のセルの罫線も合わせる
    let b=x[1]||0;if(sp){for(let rr=r;rr<r+sp[0];rr++){const e=g.c[rr+","+(c+sp[1]-1)];if(e&&e[1])b|=e[1]&0x22}for(let cc=c;cc<c+sp[1];cc++){const e=g.c[(r+sp[0]-1)+","+cc];if(e&&e[1])b|=e[1]&0x88}}
    html+=`<td data-rc="${k}"${sp?` rowspan="${sp[0]}" colspan="${sp[1]}"`:""} style="${bd(b)}${x[2]==="c"?"text-align:center;":x[2]==="r"?"text-align:right;":""}${x[3]?"font-weight:700;":""}${x[4]?`font-size:${(x[4]/11).toFixed(2)}em;`:""}">${E(x[0]).replace(/\n/g,"<br>")}</td>`}html+="</tr>"}
  const pct=(a,b)=>(a/b*100).toFixed(2)+"%";
  html+="</table>"+(g.img||[]).map(i=>{const st=`left:${pct(i.x,tw)};top:${pct(i.y,th)};width:${pct(i.w,tw)};height:${pct(i.h,th)}`;
    const yy=`data-y="${i.y}" data-h="${i.h}"`;
    return SLI[i.s]?`<img class="o-sim" alt="製品の写真" ${yy} src="${SLI[i.s]}" style="${st}">`:`<span class="o-sim o-simph" ${yy} data-sid="${E(i.s)}" style="${st}">${i.s.startsWith("tmp:")?"📷 写真を送っています。少し待って開き直してください":"📷 写真を読み込み中…"}</span>`}).join("");
  return html+"</div>"}
// 登録済みの案件に作業伝票（表と写真）だけ入れ直す。ほかの項目は変えない
async function reSlip(id,file){if(!file)return;if(!/\.xlsx$/i.test(file.name)){toast("Excelの作業伝票（.xlsx）を入れてください");return}
  try{const n=parseSlip(await readBook(await file.arrayBuffer()));if(!n.slipGrid){toast("作業伝票のシートが見つかりませんでした");return}await slipPrep(n.slipGrid);
    const cur=all().find(x=>x.id===id);if(!cur){toast("この案件が見つかりません");return}const old=cur.slipGrid,fresh=!old,prev={...cur,materials:JSON.parse(JSON.stringify(cur.materials||[]))};cur.slipGrid=n.slipGrid;if(old)slipToNj(prev,cur);if(fresh)slipMark(cur);cur.updated=Date.now();cur.updatedBy=who();save();render();
    toast(n.slipGrid.img?`作業伝票を入れ直しました（写真${n.slipGrid.img.length}枚）`:"作業伝票を入れ直しました");if(fresh)notifySlip(cur);await slipUpload(id);slipPhDel(old)}
  catch(err){console.error(err);toast("読み込めませんでした（.xlsx の作業伝票か確認してください）")}}
// 写真の縦の位置は、表示された行の位置に合わせる（文字が折り返して行が高くなっても枠からずれないように）
function slipPlace(root){if(!root)return;root.querySelectorAll(".o-stw").forEach(w=>{const t=w.querySelector("table.o-st2");if(!t)return;const trs=[...t.rows];if(!trs.length)return;
  const hs=[...t.querySelectorAll("tr")].map(tr=>parseFloat(tr.style.height)||0);
  const at=y=>{let c=0;for(let k=0;k<trs.length;k++){const h=hs[k];if(y<=c+h||k===trs.length-1){const f=h?Math.min(1,Math.max(0,(y-c)/h)):0;return t.offsetTop+trs[k].offsetTop+f*trs[k].offsetHeight}c+=h}return t.offsetTop+t.offsetHeight};
  w.querySelectorAll(".o-sim[data-y]").forEach(el=>{const y=+el.dataset.y,h=+el.dataset.h;const a=at(y),b=at(y+h);el.style.top=a+"px";el.style.height=Math.max(8,b-a)+"px"})})}
/* ---------- 作業伝票に貼ってある写真。画像はシートの「写真」タブに1枚1行（工程名＝「作業伝票」、案件ID つき）。届いた品の写真の枠には出さない ---------- */
const SLIP_PH="作業伝票";const SLI={},SLP={}; // SLI: 写真ID→画像(data URL), SLP: 読み込んだばかりの画像(Blob)
async function slipShrink(blob){const url=URL.createObjectURL(blob);try{const img=await new Promise((ok,ng)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=ng;i.src=url});
  const k=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement("canvas");c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
  const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);return c.toDataURL("image/jpeg",0.8)}finally{URL.revokeObjectURL(url)}}
// 読み込んだ伝票の写真を縮めて data URL にしておく（保存するまでは tmp:）
async function slipPrep(g){if(!g||!g.img)return;for(const i of g.img){const b=SLP[i.s];if(!b||SLI[i.s])continue;try{SLI[i.s]=await slipShrink(b)}catch(e){console.error(e)}delete SLP[i.s]}
  g.img=g.img.filter(i=>SLI[i.s]||!i.s.startsWith("tmp:"));if(!g.img.length)delete g.img}
// 保存した案件の伝票写真をシートの「写真」タブへ送る。送れたら写真IDに入れ替えて保存し直す
const SLU=new Set();
async function slipUpload(id){const o=all().find(x=>x.id===id),g=o&&o.slipGrid;if(!g||!g.img||!g.img.some(i=>i.s.startsWith("tmp:")&&SLI[i.s])||!phOn()||SLU.has(id))return;
  SLU.add(id);try{for(const i of g.img){if(!i.s.startsWith("tmp:")||!SLI[i.s])continue;const pid=await Cloud.photoAdd(id,SLIP_PH,SLI[i.s]);SLI[pid]=SLI[i.s];i.s=pid}
    const cur=all().find(x=>x.id===id);if(cur&&cur.slipGrid){cur.slipGrid.img=g.img.filter(i=>!i.s.startsWith("tmp:"));save()}}
  catch(e){console.error(e);toast("伝票の写真を送れませんでした。電波のよい所で案件をもう一度開いてください")}finally{SLU.delete(id);SLL=null}}
// 使わなくなった伝票写真をシートから消す（案件を消したとき・伝票を入れ直したとき）
async function slipPhDel(g){if(!g||!g.img||!phOn())return;for(const i of g.img){if(i.s.startsWith("tmp:"))continue;try{await Cloud.photoDel(i.s)}catch(e){console.error(e)}}}
let SLL=null;
const slipList=async fresh=>{if(fresh||!SLL||Date.now()-SLL.t>30000)SLL={t:Date.now(),p:Cloud.photoList()};try{return await SLL.p}catch(e){SLL=null;throw e}};
// 伝票の写真を読み出して、読み込み中の枠を画像に入れ替える
async function slipImgs(root){if(!root)return;const els=[...root.querySelectorAll(".o-simph[data-sid]")].filter(x=>!x.dataset.busy);if(!els.length)return;
  const put=(id,html)=>document.querySelectorAll(`.o-simph[data-sid="${id}"]`).forEach(x=>{if(SLI[id]){const im=new Image();im.className="o-sim";im.alt="製品の写真";im.src=SLI[id];im.style.cssText=x.style.cssText;im.dataset.y=x.dataset.y;im.dataset.h=x.dataset.h;x.replaceWith(im)}else if(html)x.textContent=html});
  if(!phOn()){els.forEach(x=>{if(!x.dataset.sid.startsWith("tmp:"))x.textContent="📷 ログインすると写真が見られます"});return}
  els.forEach(x=>x.dataset.busy="1");let l;try{l=await slipList(false)}catch(e){console.error(e);els.forEach(x=>{x.textContent="📷 写真を読み込めませんでした（電波のよい所で開き直してください）";delete x.dataset.busy});return}
  for(const el of els){const id=el.dataset.sid;if(id.startsWith("tmp:"))continue;
    if(!SLI[id]){let p=l.find(x=>x.id===id);if(!p){try{l=await slipList(true);p=l.find(x=>x.id===id)}catch(e){console.error(e)}}
      if(!p){put(id,"📷 写真が見つかりません（案件画面の「伝票Excelを入れ直す」で入れ直してください）");continue}
      try{const d=await Cloud.photoGet(p);if(/^data:image\//.test(d||""))SLI[id]=d;else{console.error("slip photo bad",id,(d||"").length);put(id,"📷 写真を読み込めませんでした（伝票Excelを入れ直してください）");continue}}
      catch(e){console.error(e);put(id,"📷 写真を読み込めませんでした（電波のよい所で開き直してください）");delete el.dataset.busy;continue}}
    put(id)}}
// 印刷・PDF：伝票の表だけを入れた見えない枠（iframe）を印刷する（A4縦。PDFは印刷画面の「PDFに保存」で）
function slipFrame(g,title,css){let f=document.getElementById("oSlipPrint");if(f)f.remove();f=document.createElement("iframe");f.id="oSlipPrint";f.style.cssText="position:fixed;border:0;"+css;document.body.appendChild(f);
  const w=f.contentWindow;w.document.open();w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${E(title)}</title><style>@page{size:A4 portrait;margin:8mm}body{margin:0;color:#111;font-family:"Hiragino Sans","Yu Gothic","Meiryo",sans-serif}
  .o-st2{border-collapse:collapse;table-layout:fixed;font-size:12px}.o-st2 td{padding:1px 3px;vertical-align:middle;overflow:hidden;word-break:break-all;line-height:1.2}.o-st1{border-collapse:collapse;font-size:10px}.o-st1 td{border:1px solid #999;padding:2px 4px}.o-stw{position:relative}.o-stw .o-st2{width:100%}.o-sim{position:absolute;object-fit:contain}</style></head><body>${slipTable(g)}</body></html>`);return w}
function printSlip(g,title){const w=slipFrame(g,title||"作業伝票 "+g.name,"right:0;bottom:0;width:0;height:0");
  // 1枚に収まるように縮める（A4縦の印刷できる幅 約730px・高さ 約1050px）
  slipPlace(w.document.body);const t=w.document.querySelector(".o-stw")||w.document.querySelector("table");if(t){const z=Math.min(1,730/t.offsetWidth,1050/t.offsetHeight);t.style.zoom=z}w.document.close();
  setTimeout(()=>{w.focus();w.print()},300)}
// PC（横幅が広い画面）では案件画面の右に作業伝票を並べて出す。表は右の枠の幅に合わせて縮める
function fitSide(){const w=document.getElementById("fSideW");if(!w)return;const t=w.querySelector(".o-stw")||w.querySelector("table");if(!t)return;t.style.zoom="";
  if(!w.clientWidth)return;const z=Math.min(1,(w.clientWidth-16)/t.offsetWidth);t.style.zoom=z<1?z:"";slipPlace(w)}
window.addEventListener("resize",()=>{clearTimeout(fitSide._t);fitSide._t=setTimeout(()=>{fitSide();const d=document.getElementById("oSlip");if(d&&d.open)slipPlace(d)},150)});
function showSlip(g){if(!g)return;let d=document.getElementById("oSlip");if(!d){d=document.createElement("dialog");d.id="oSlip";d.className="o-slip";document.body.appendChild(d);
    d.addEventListener("click",e=>{if(e.target===d||e.target.closest("[data-sclose]"))d.close();if(e.target.closest("[data-sprint]"))printSlip(d._g);if(e.target.closest("[data-szoom]")){d._big=!d._big;fitSlip(d);slipPlace(d)}})}
  d._g=g;
  d.innerHTML=`<div class="o-sh"><b>作業伝票「${E(g.name)}」</b><span><button type="button" class="btn o-szoom" data-szoom>拡大</button> <button type="button" class="btn" data-sprint>印刷・PDF</button> <button type="button" class="btn" data-sclose>閉じる</button></span></div><div class="o-sw">${slipTable(g)}</div>`;d._big=false;d.showModal();fitSlip(d);slipPlace(d);slipImgs(d)}
// スマホでは最初は横幅に合わせて全体を見せ、「拡大」で実際の大きさ（横にずらして読む）、「全体」で戻す
function fitSlip(d){const t=d.querySelector(".o-sw .o-stw"),zb=d.querySelector("[data-szoom]");const small=matchMedia("(max-width:700px)").matches;
  if(zb){zb.style.display=t&&small?"":"none";zb.textContent=d._big?"全体":"拡大"}if(!t)return;
  if(!t.dataset.w)t.dataset.w=t.style.width;const tb=t.querySelector("table");if(d._big&&small){t.style.setProperty("width",t.dataset.w,"important");tb.style.setProperty("font-size","12px","important")}else{tb.style.removeProperty("font-size");t.style.width=t.dataset.w}}

/* ---------- 内職先に送る作業伝票：見せない欄を空白にして、印刷・FAX・PDF にする ----------
   空白にする欄は藤本さんのサンプル（作業伝票 naishoku.xlsx の赤いセル）と同じ：伝票発行日・得意先名・担当者・自社担当者・受注条件・サンプル枚数・
   送り先〜荷主・単価・単価備考・前回作成日・印刷前段階の内容（データ種類〜備考/連絡事項）・製袋必要枚数とその下・総合連絡事項（上の右側と下の左側）。欄は見出しの文字で探し、見つからない見出しは miss で知らせる。
   印刷・PDF・画面の表には、消したあとの写し（redact の g）だけを渡す */
const HIDE_BELOW=["伝票発行日","得意先名","担当者","自社担当者","受注条件","サンプル枚数","単価","単価備考","前回作成日"];
function redact(g,extra){
  const pos=k=>k.split(",").map(Number),keys=Object.keys(g.c).sort((a,b)=>{const x=pos(a),y=pos(b);return x[0]-y[0]||x[1]-y[1]});
  const box=(r,c)=>g.m.find(m=>r>=m[0]&&r<=m[2]&&c>=m[1]&&c<=m[3])||[r,c,r,c]; // セル（結合していればその範囲）[上,左,下,右]
  const at=f=>{const k=keys.find(k=>f(nrm(g.c[k][0])));return k?box(...pos(k)):null};
  const miss=[],zones=[];
  for(const l of HIDE_BELOW){const b=at(t=>t===l);if(!b){miss.push(l);continue}zones.push(box(b[2]+1,b[1]))}
  const s=at(t=>t.startsWith("送り先")),n=at(t=>t.startsWith("荷主"));
  if(s&&n)zones.push([Math.min(s[0],n[0]),Math.min(s[1],n[1]),Math.max(s[2],n[2]),g.nc]);else miss.push("送り先・荷主");
  const all2=keys.filter(k=>nrm(g.c[k][0])==="総合連絡事項"),low=all2.length>1?box(...pos(all2[all2.length-1])):null;
  const bk=at(t=>t==="備考・連絡事項"),fr=at(t=>t==="製袋必要枚数"),dk=at(t=>t==="データ種類"),up=low?box(...pos(all2[0])):null,gap=low&&!keys.some(k=>pos(k)[0]===low[0]-1&&nrm(g.c[k][0])),end=low?low[0]-(gap?2:1):g.nr; // 上下の枠のあいだの空の行は除く
  // 左の列（印刷前段階）：見出しは残し、データ種類〜備考・連絡事項の内容と、その下の枠を消す
  if(bk&&fr)zones.push([bk[2]+1,bk[1],end,fr[1]-1]);else miss.push("備考・連絡事項");
  if(dk&&bk&&fr)zones.push([dk[0],dk[3]+1,bk[2],fr[1]-1]);else miss.push("印刷前段階の内容");
  // 製袋必要枚数（見出しも）とその下の枠、右の総合連絡事項の下の枠
  if(fr&&up&&up[1]>fr[1])zones.push([fr[0],fr[1],end,up[1]-1],[up[2]+1,up[1],end,g.nc]);else miss.push("製袋必要枚数・総合連絡事項（上）");
  // 下の総合連絡事項：「西さん →」の欄より左。欄が見つからなければ下は全部消す
  if(low){const w=at(t=>t.startsWith("西さん"));zones.push([low[2]+1,1,g.nr,w&&w[0]>low[0]?w[1]-1:g.nc])}else miss.push("総合連絡事項（下）");
  const hit=(b,z)=>b[0]<=z[2]&&b[2]>=z[0]&&b[1]<=z[3]&&b[3]>=z[1];
  const c={},hid=[];for(let r=1;r<=g.nr;r++)for(let i=1;i<=g.nc;i++){const k=r+","+i,x=g.c[k],b=box(r,i);
    const h=zones.some(z=>hit(b,z))||(extra&&extra.has(b[0]+","+b[1]));if(h)hid.push(k);if(x)c[k]=h?["",...x.slice(1)]:x}
  // 写真：見せない欄に少しでも大きくかかっていたら出さない（はみ出しが2割まではそのまま）
  const X=i=>g.w.slice(0,i).reduce((a,b)=>a+b,0),Y=i=>g.h.slice(0,i).reduce((a,b)=>a+b,0);
  const over=(p,z)=>Math.max(0,Math.min(p.x+p.w,X(z[3]))-Math.max(p.x,X(z[1]-1)))*Math.max(0,Math.min(p.y+p.h,Y(z[2]))-Math.max(p.y,Y(z[0]-1)));
  const img=(g.img||[]).filter(p=>zones.reduce((a,z)=>a+over(p,z),0)<=p.w*p.h*.2);
  return {g:Object.assign({},g,{c,img}),hid,miss,cut:(g.img||[]).length-img.length}}
// 表をそのまま1枚のPDFにする（表を画面の外に描いて文字と線を写し取り、画像1枚のPDFにする。元の文字は入らない）
async function slipPdf(g,title){
  const w=slipFrame(g,title,"left:-3000px;top:0;width:1400px;height:2000px");const d=w.document;d.close();
  try{slipPlace(d.body);const t=d.querySelector(".o-stw"),im=[...d.querySelectorAll("img")];await Promise.all(im.map(i=>i.decode().catch(()=>{})));
    const o=t.getBoundingClientRect(),W=o.width,H=Math.max(o.height,t.querySelector("table").offsetHeight)+2,S=Math.min(2.6,4000/H);
    const cv=document.createElement("canvas");cv.width=Math.round((W+2)*S);cv.height=Math.round(H*S);const x=cv.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,cv.width,cv.height);x.scale(S,S);x.translate(1-o.left,1-o.top);
    for(const td of d.querySelectorAll("td")){const b=td.getBoundingClientRect(),cs=w.getComputedStyle(td);x.fillStyle="#222";
      for(const [sd,X1,Y1,h] of [["Left",b.left,b.top,0],["Right",b.right,b.top,0],["Top",b.left,b.top,1],["Bottom",b.left,b.bottom,1]]){if(cs["border"+sd+"Style"]==="none")continue;const n=parseFloat(cs["border"+sd+"Width"])||0;if(!n)continue;
        if(h)x.fillRect(X1-n/2,Y1-n/2,b.width+n,n);else x.fillRect(X1-n/2,Y1-n/2,n,b.height+n)}
      x.save();x.beginPath();x.rect(b.left,b.top,b.width,b.height);x.clip();x.fillStyle="#000";x.font=`${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;x.textBaseline="middle";
      for(const nd of td.childNodes){if(nd.nodeType!==3)continue;const s=nd.data,rg=d.createRange();let line=null;const put=()=>{if(line)x.fillText(line.s,line.x,line.y)};
        for(let i=0;i<s.length;){const n=s.codePointAt(i)>0xffff?2:1;rg.setStart(nd,i);rg.setEnd(nd,i+n);const r=rg.getClientRects()[0];const ch=s.slice(i,i+n);i+=n;if(!r||!r.width)continue;const y=r.top+r.height/2;
          if(line&&Math.abs(line.y-y)<2)line.s+=ch;else{put();line={s:ch,x:r.left,y}}}put()}
      x.restore()}
    for(const i of im){if(!i.naturalWidth)continue;const b=i.getBoundingClientRect(),k=Math.min(b.width/i.naturalWidth,b.height/i.naturalHeight),iw=i.naturalWidth*k,ih=i.naturalHeight*k;x.drawImage(i,b.left+(b.width-iw)/2,b.top+(b.height-ih)/2,iw,ih)}
    const jpg=Uint8Array.from(atob(cv.toDataURL("image/jpeg",.9).split(",")[1]),c=>c.charCodeAt(0));
    const PW=595,PH=842,z=Math.min((PW-46)/cv.width,(PH-46)/cv.height),iw=cv.width*z,ih=cv.height*z;const cs=`q ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${((PW-iw)/2).toFixed(2)} ${(PH-23-ih).toFixed(2)} cm /I Do Q`;
    const en=new TextEncoder(),parts=[],off=[];let len=0;const add=v=>{const b=typeof v==="string"?en.encode(v):v;parts.push(b);len+=b.length},obj=(n,...v)=>{off[n]=len;add(n+" 0 obj\n");v.forEach(add);add("\nendobj\n")};
    add("%PDF-1.4\n");obj(1,"<</Type/Catalog/Pages 2 0 R>>");obj(2,"<</Type/Pages/Kids[3 0 R]/Count 1>>");obj(3,`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PW} ${PH}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`);
    obj(4,`<</Type/XObject/Subtype/Image/Width ${cv.width}/Height ${cv.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n`,jpg,"\nendstream");obj(5,`<</Length ${cs.length}>>stream\n${cs}\nendstream`);
    const xr=len;add(`xref\n0 6\n0000000000 65535 f \n${off.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`);
    return new File(parts,title.replace(/[\\/:*?"<>|\r\n]+/g,"_")+".pdf",{type:"application/pdf"})}
  finally{const f=document.getElementById("oSlipPrint");if(f)f.remove()}}
// 保存した作業伝票の「加工内容」の欄（見出しのすぐ下）。内職の入力に使う
function slipWork(o){const g=o&&o.slipGrid;if(!g||!g.v)return "";const k=Object.keys(g.c).find(k=>nrm(g.c[k][0])==="加工内容");if(!k)return "";const [r,c]=k.split(",").map(Number),m=g.m.find(m=>r+1>=m[0]&&r+1<=m[2]&&c>=m[1]&&c<=m[3]);
  return String((g.c[m?m[0]+","+m[1]:(r+1)+","+c]||[""])[0]).trim()}
/* 変更した作業伝票（案件）を、つながっている進行中の内職へ反映する。前の案件と同じ値だった 品名・枚数・加工内容 だけを新しい値にし、
   内職のほうで直してある値（数を分けて依頼した、特殊な加工を足した など）は変えずに「確認してください」と知らせる。nj 行の chg に残し、「確認した」を押すまで内職進捗に出す */
function slipToNj(old,v,dry){if(!old||typeof njList!=="function")return [];
  const nk=t=>String(t||"").normalize("NFKC").replace(/\s/g,""),nj=o=>(o.materials||[]).find(m=>m.item==="内職加工")||{},qn=t=>numOf(nk(t)),mo=nj(old),mv=nj(v),out=[];
  if(!dry&&mv.item&&qn(mv.qty)&&qn(mv.qty)===qn(mo.qty)&&qn(mv.qty)===qn(old.qty)&&qn(v.qty))mv.qty=v.qty;
  const oq=qn(mo.qty)||qn(old.qty),nq=qn(mv.qty)&&!(qn(mv.qty)===qn(mo.qty)&&qn(mv.qty)===qn(old.qty))?qn(mv.qty):qn(v.qty),ow=slipWork(old),nw=slipWork(v);
  if(!dry&&nw&&mv.item&&nk(mv.spec)&&nk(mv.spec)===nk(ow))mv.spec=nw;
  for(const x of njLinked(v)){if(x.st===NJ_ST[2])continue;const ok=[],ask=[];
    const put=(f,a,b,lab,unit)=>{if(!dry)x[f]=b;ok.push(`${lab} ${a||"なし"} → ${b}`)};
    if(v.name&&nk(old.name)!==nk(v.name)){if(nk(x.item)===nk(old.name))put("item",x.item,v.name,"品名");else ask.push(`品名（伝票は「${v.name}」）`)}
    if(nq&&oq!==nq&&qn(x.qty)!==nq){if(!qn(x.qty)||qn(x.qty)===oq)put("qty",x.qty,nq+"枚","枚数");else ask.push(`枚数（伝票は ${fmt(oq)||"なし"} → ${fmt(nq)}枚、内職は ${x.qty}）`)}
    if(nw&&nk(ow)!==nk(nw)&&nk(x.work)!==nk(nw)){if(!nk(x.work)||nk(x.work)===nk(ow))put("work",x.work,nw,"加工内容");else ask.push(`加工内容（伝票は「${nw}」）`)}
    if(v.due&&old.due!==v.due)ask.push(`納期（案件の納期が ${md(old.due)||"なし"} → ${md(v.due)}）`);
    if(!ok.length&&!ask.length)continue;
    if(!dry){if(ok.some(t=>t.startsWith("品名")))x.name="内職："+x.item;x.chg={at:Date.now(),by:who(),ok:[...(x.chg&&x.chg.ok||[]),...ok],ask:[...(x.chg&&x.chg.ask||[]).filter(t=>![...ok.map(z=>z.split(" ")[0]),...ask.map(z=>z.split("（")[0])].includes(t.split("（")[0])),...ask]};x.upd=Date.now();x.updBy=who()}
    out.push(`内職進捗（${NJ_SHORT[x.place]||x.place}）：${[...ok,...ask.map(t=>"要確認 "+t)].join("、")}`)}
  return out}
const SENDX={}; // 案件ID → 追加で空白にした欄（この端末でアプリを開いている間だけ）
function slipSend(id){const o=all().find(x=>x.id===id),g=o&&o.slipGrid;if(!g){toast("この案件には作業伝票が保存されていません");return}
  if(!g.v){toast("古い形の伝票です。案件画面の「伝票Excelを入れ直す」のあとで使えます");return}
  let d=document.getElementById("oSend");if(d)d.remove();d=document.createElement("dialog");d.id="oSend";d.className="o-slip";document.body.appendChild(d);
  const extra=SENDX[id]=SENDX[id]||new Set(),title="作業伝票 "+(o.name||"");let R,ok=false,file=null,ready=Promise.resolve();
  const share=matchMedia("(pointer:coarse)").matches&&navigator.canShare&&navigator.canShare({files:[new File(["x"],"x.pdf",{type:"application/pdf"})]});
  const draw=()=>{const sw=d.querySelector(".o-sw"),top=sw?sw.scrollTop:0,big=d._big;R=redact(g,extra);file=null;const lock=R.miss.length&&!ok;
    d.innerHTML=`<div class="o-sh"><b>内職用の作業伝票</b><span><button type="button" class="btn o-szoom" data-szoom>拡大</button> <button type="button" class="btn" data-sclose>閉じる</button></span></div>
      <div class="o-sw"><div class="o-sendtop"><div class="btns"><button type="button" class="btn primary" data-xprint ${lock?"disabled":""}>🖨 印刷・FAX</button><button type="button" class="btn" data-xpdf ${lock?"disabled":""}>📄 PDFを保存（メールに添付）</button>${share?`<button type="button" class="btn kraft" data-xshare ${lock?"disabled":""}>📤 メール・LINEで送る</button>`:""}</div>
      <span class="note"><b class="o-hk"></b> の欄は空白で出ます。ほかにも消したい欄は、押すと空白になります（もう一度押すと戻ります）。</span>
      ${R.miss.length?`<div class="o-sendng">⚠ いつもの伝票と形が違うため、自動で消せない欄があります：${E(R.miss.join("、"))}<label class="chk2"><input type="checkbox" data-xok ${ok?"checked":""}><span>下の伝票を見て、見せてはいけない内容がないことを確認しました</span></label></div>`:""}
      ${R.cut?`<span class="note">見せない欄にある写真（${R.cut}枚）は出しません。</span>`:""}<div class="o-say" role="status" hidden></div></div>${slipTable(R.g)}</div>`;
    const hid=new Set(R.hid);d.querySelectorAll("td[data-rc]").forEach(t=>{const k=t.dataset.rc;if(hid.has(k))t.classList.add("o-hk")});
    d._big=big;if(d.open){fitSlip(d);slipPlace(d);d.querySelector(".o-sw").scrollTop=top}ready=slipImgs(d)||Promise.resolve()};
  const say=t=>{const x=d.querySelector(".o-say");if(x){x.textContent=t;x.hidden=false}}; // 下のお知らせ（toast）はこの画面の裏に隠れるので、画面の中に出す
  // 写真を読み込んでから、読めた写真だけを入れて出す
  const out=async()=>{await ready;const img=R.g.img.filter(i=>SLI[i.s]);if(img.length<R.g.img.length)say("読み込めなかった写真は入れずに出します");return Object.assign({},R.g,{img})};
  const pdf=async()=>file||(file=await slipPdf(await out(),title));
  const save=f=>{const u=URL.createObjectURL(f),a=document.createElement("a");a.href=u;a.download=f.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)};
  d.onchange=e=>{if(e.target.matches("[data-xok]")){ok=e.target.checked;draw()}};
  d.onclick=async e=>{const t=e.target;if(t===d||t.closest("[data-sclose]")){d.close();return}
    if(t.closest("[data-szoom]")){d._big=!d._big;fitSlip(d);slipPlace(d);return}
    const td=t.closest("td[data-rc]");if(td){const k=td.dataset.rc;if(extra.has(k))extra.delete(k);else if(!td.classList.contains("o-hk")&&td.textContent.trim())extra.add(k);else return;draw();return}
    const b=t.closest("[data-xprint],[data-xpdf],[data-xshare]");if(!b||b.disabled)return;b.disabled=true;
    try{if(b.matches("[data-xprint]"))printSlip(await out(),title);
      else if(b.matches("[data-xpdf]")){save(await pdf());say("PDFを保存しました。メールに添付して送れます")}
      else{const f=await pdf();try{await navigator.share({files:[f],title})}catch(err){if(err.name==="NotAllowedError")say("準備ができました。もう一度押してください");else if(err.name!=="AbortError")throw err}}}
    catch(err){console.error(err);say("作れませんでした。もう一度お試しください")}finally{b.disabled=false}};
  draw();d.showModal();fitSlip(d);slipPlace(d)}

/* ---------- 資材・外注の発注と入荷 ---------- */
let MF="未発注";
function matList(){const items=[];all().filter(o=>!isDone(o)).forEach(o=>(o.materials||[]).forEach((m,i)=>{if(!isProc(m)&&!isLami(m))items.push({o,m,i})}));return items}
function matsBody(){const items=matList();const c=s=>items.filter(x=>(x.m.status||"未発注")===s).length;
  let a=items.filter(x=>MF==="すべて"||(x.m.status||"未発注")===MF);a.sort((x,y)=>(x.m.eta||x.o.due||"9999").localeCompare(y.m.eta||y.o.due||"9999"));
  return `<div class="o-sum">${BST.map(s=>`<div><b class="${s==="未発注"&&c(s)?"o-red":""}">${c(s)}</b><span>${s}</span></div>`).join("")}</div>
    <div class="seg" id="mChips">${[...BST,"すべて"].map(f=>`<button type="button" data-mf="${f}" aria-pressed="${f===MF}">${f}</button>`).join("")}</div>
    <div class="list">${a.length?a.map(({o,m,i})=>{const st=m.status||"未発注";const nx=BST[BST.indexOf(st)+1];const lateEta=m.eta&&st!=="入荷済み"&&m.eta<TODAY();const u=unitOf(m);
      const btn=m.stock?"":nx?(isRecv(m)&&nx==="入荷済み"?`<button class="btn" data-orecv="${E(o.id)}|${i}">入荷を記録</button>`:`<button class="btn" data-oadv="${E(o.id)}|${i}">${nx==="発注済み"?"発注した":isOut(m)?"納品された":"入荷した"}</button>`):"";
      return `<div class="card o-mat"><div class="row"><span class="chip o-st${st==="入荷済み"?" ok":st==="未発注"?" ng":""}">${m.stock?"自社在庫":st+(st==="入荷済み"&&m.by?" "+E(m.by):"")}</span><strong class="grow">${E(m.item)}</strong>${m.qty?`<span class="note">${E(m.qty)}</span>`:""}</div>
        ${m.spec?`<div>${E(m.spec)}</div>`:""}<button type="button" class="link" data-go="order" data-arg="${E(o.id)}" style="text-align:left">${E(o.name||o.customer||"")}${o.due?" / 納期 "+md(o.due):""}</button>
        <div class="note">${m.supplier?(isOut(m)?"外注先 ":"発注先 ")+E(m.supplier)+" / ":""}${m.eta?`<span class="${lateEta?"o-late":""}">${isOut(m)?"納品":"入荷"}予定 ${md(m.eta)}${lateEta?"（遅れ）":""}</span>`:"予定日 未定"}</div>
        ${isRecv(m)&&(m.recv||[]).length?`<div class="note">${m.recv.map(r=>`✓ ${md(r.date)} ${r.qty?fmt(numOf(r.qty))+E(u):""}${r.by?`（確認 ${E(r.by)}）`:""}`).join("<br>")}</div>`:""}
        ${btn}<div class="o-panel" data-panel="${E(o.id)}|${i}"></div></div>`}).join(""):`<div class="empty">${MF==="未発注"?"未発注のものはありません":"該当するものはありません"}<br><span class="note">資材や外注は案件の画面で追加します</span></div>`}</div>`}
function saveOrder(o){o.updated=Date.now();o.updatedBy=who();save();q("#view").innerHTML=matsBody()}
function vMats(){return {title:"資材・外注",html:`<div id="mBody">${matsBody()}</div>`,
  after(){const view=q("#view");
    view.onclick=e=>{
      const f=e.target.closest("[data-mf]");if(f){MF=f.dataset.mf;view.innerHTML=matsBody();return}
      const dt=e.target.closest("[data-odate]");if(dt){openPicker(dt);return}
      const key=s=>{const [id,i]=s.split("|");const o=all().find(x=>x.id===id);return o?{o,m:o.materials[+i]}:null};
      const ad=e.target.closest("[data-oadv]");if(ad){const k=key(ad.dataset.oadv);if(!k)return;const nx=BST[BST.indexOf(k.m.status||"未発注")+1];
        if(nx==="入荷済み"){const p=view.querySelector(`[data-panel="${ad.dataset.oadv}"]`);p.innerHTML=`<label>確認者を押すと入荷済みになります</label>${iniB("","data-oini")}`;p.dataset.k=ad.dataset.oadv;ad.hidden=true;return}
        k.m.status=nx;saveOrder(k.o);toast(k.m.item+"："+nx);return}
      const ini=e.target.closest("[data-oini]");if(ini){const p=ini.closest(".o-panel");const k=key(p.dataset.k);if(!k)return;k.m.status="入荷済み";k.m.by=ini.dataset.oini;saveOrder(k.o);toast(`${k.m.item}：入荷済み（${k.m.by}）`);return}
      const rc=e.target.closest("[data-orecv]");if(rc){const k=key(rc.dataset.orecv);if(!k)return;const t=recvTarget(k.m,k.o),d=recvSum(k.m),u=unitOf(k.m);const p=view.querySelector(`[data-panel="${rc.dataset.orecv}"]`);
        p.dataset.k=rc.dataset.orecv;rc.hidden=true;
        p.innerHTML=`${t?`<span class="note">入荷済み ${fmt(d)} / ${fmt(t)}${E(u)}</span>`:""}<div class="o-g2"><label>入荷日${dateIn('id="rD"',TODAY(),"入荷日")}</label><label>数量（${E(u)}）<input id="rQ" inputmode="numeric" value="${t>d?t-d:""}"></label></div>
          <label>確認者</label>${iniB("","data-rb")}<button class="btn primary" data-rsave>記録する</button>`;return}
      const rb=e.target.closest("[data-rb]");if(rb){rb.parentNode.querySelectorAll("[data-rb]").forEach(x=>x.setAttribute("aria-pressed",x===rb));return}
      const rs=e.target.closest("[data-rsave]");if(rs){const p=rs.closest(".o-panel");const k=key(p.dataset.k);if(!k)return;const by=p.querySelector('[data-rb][aria-pressed="true"]')?.dataset.rb;
        if(!by){toast("確認者を選んでください");return}const t=recvTarget(k.m,k.o);(k.m.recv=k.m.recv||[]).push({date:p.querySelector("#rD").value,qty:p.querySelector("#rQ").value.trim(),by});
        const s2=recvSum(k.m);if(t&&s2>=t)k.m.status="入荷済み";else if(k.m.status==="未発注")k.m.status="発注済み";saveOrder(k.o);toast("入荷を記録しました");return}
    }}}}

/* ---------- 日付：アプリ内のカレンダーで選ぶ（表示は月/日） ---------- */
let pk=null;
function openPicker(btn){const inp=btn.previousElementSibling;if(!inp)return;
  let dlg=document.getElementById("oPick");
  if(!dlg){dlg=document.createElement("dialog");dlg.id="oPick";dlg.className="o-pick";document.body.appendChild(dlg);
    dlg.addEventListener("click",e=>{if(e.target===dlg){dlg.close();return}
      const b=e.target.closest("button");if(!b)return;
      if(b.dataset.pm){pk.cur.setMonth(pk.cur.getMonth()+(+b.dataset.pm));drawPick();return}
      if(b.dataset.pick!==undefined){setPick(b.dataset.pick);return}
      if(b.dataset.px){dlg.close()}})}
  const v=inp.value;const c=v?new Date(v+"T00:00:00"):new Date();c.setDate(1);pk={inp,btn,cur:c,title:btn.dataset.title||"日付を選ぶ"};drawPick();dlg.showModal()}
function drawPick(){const dlg=document.getElementById("oPick");const y=pk.cur.getFullYear(),m=pk.cur.getMonth();const start=new Date(y,m,1-new Date(y,m,1).getDay());const t=TODAY();
  let cells="";for(let i=0;i<42;i++){const d=new Date(start);d.setDate(start.getDate()+i);if(i===35&&d.getMonth()!==m)break;const s=isoD(d),wd=d.getDay();
    cells+=`<button type="button" data-pick="${s}" class="${d.getMonth()!==m?"out ":""}${wd===0?"sun ":wd===6?"sat ":""}${s===t?"today ":""}${s===pk.inp.value?"sel":""}"><span>${d.getDate()}</span></button>`}
  dlg.innerHTML=`<div class="row" style="align-items:center"><strong class="grow">${E(pk.title)}</strong><button type="button" class="mini" data-px="1">閉じる</button></div>
    <div class="row" style="align-items:center"><button type="button" class="mini" data-pm="-1">‹ 前の月</button><strong class="grow" style="text-align:center;font-size:17px">${m+1}月</strong><button type="button" class="mini" data-pm="1">次の月 ›</button></div>
    <div class="calg wd">${[...WDS].map(w=>`<span>${w}</span>`).join("")}</div><div class="calg">${cells}</div>
    <div class="btns"><button type="button" class="btn" data-pick="${t}">今日</button><button type="button" class="btn" data-pick="">日付を消す</button></div>`}
function setPick(v){pk.inp.value=v;pk.btn.textContent=v?md(v):"月/日";pk.btn.classList.toggle("ph",!v);pk.inp.dispatchEvent(new Event("change",{bubbles:true}));document.getElementById("oPick").close()}

/* ---------- 作業伝票Excelの読み込み（旧アプリと同じ） ---------- */
/* ---------- 作業伝票Excelの読み込み ---------- */
async function unzip(buf){const u=new Uint8Array(buf),dv=new DataView(buf);let e=u.length-22;while(e>=0&&dv.getUint32(e,true)!==0x06054b50)e--;if(e<0)throw new Error('zip');
 const n=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const files={};const td=new TextDecoder();
 for(let i=0;i<n;i++){const m=dv.getUint16(p+10,true),cs=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),off=dv.getUint32(p+42,true);
  const name=td.decode(u.subarray(p+46,p+46+nl));files[name]={m,cs,off};p+=46+nl+xl+cl}
 const read=async name=>{const f=files[name];if(!f)return null;const ln=dv.getUint16(f.off+26,true),lx=dv.getUint16(f.off+28,true);const data=u.subarray(f.off+30+ln+lx,f.off+30+ln+lx+f.cs);
  if(f.m===0)return td.decode(data);const st=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));return await new Response(st).text()};
 read.bin=async name=>{const f=files[name];if(!f)return null;const ln=dv.getUint16(f.off+26,true),lx=dv.getUint16(f.off+28,true);const data=u.subarray(f.off+30+ln+lx,f.off+30+ln+lx+f.cs);
  if(f.m===0)return new Blob([data]);return await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob()};
 return read}
// シートに貼ってある写真（製品の写真など）：位置（セル＋ずれ）と画像を読む。EMFなど表示できない形式は飛ばす
const relsOf=async(read,path)=>{const i=path.lastIndexOf('/');const t=await read(path.slice(0,i)+'/_rels/'+path.slice(i+1)+'.rels');const o={};if(!t)return o;
  for(const x of xml(t).getElementsByTagName('Relationship'))o[x.getAttribute('Id')]={t:x.getAttribute('Target')||'',ty:x.getAttribute('Type')||'',mode:x.getAttribute('TargetMode')||''};return o};
const relPath=(base,t)=>{if(t.startsWith('/'))return t.slice(1);const a=base.split('/');a.pop();for(const x of t.split('/')){if(x==='..')a.pop();else if(x!=='.')a.push(x)}return a.join('/')};
async function picsOf(read,shPath){const out=[];try{const rs=await relsOf(read,shPath);
  for(const k in rs){if(!/\/drawing$/.test(rs[k].ty)||rs[k].mode==='External')continue;const dp=relPath(shPath,rs[k].t);const dt=await read(dp);if(!dt)continue;const drs=await relsOf(read,dp);const d=xml(dt);
   for(const an of d.getElementsByTagName('*')){if(!/^(twoCellAnchor|oneCellAnchor)$/.test(an.localName))continue;
    const blip=[...an.getElementsByTagName('*')].find(x=>x.localName==='blip');if(!blip)continue;const emb=[...blip.attributes].find(a=>a.localName==='embed')?.value;const rel=drs[emb];if(!rel)continue;
    const mp=relPath(dp,rel.t);if(!/\.(jpe?g|png|gif|bmp|webp)$/i.test(mp))continue;
    const kid=n=>[...an.children].find(x=>x.localName===n);const pos=n=>{const e=kid(n);if(!e)return null;const g=t=>+([...e.children].find(x=>x.localName===t)?.textContent||0);return [g('row'),g('col'),g('rowOff'),g('colOff')]};
    const ext=[...an.getElementsByTagName('*')].find(x=>x.localName==='ext'&&x.getAttribute('cx'));
    const blob=await read.bin(mp);if(blob)out.push({from:pos('from'),to:an.localName==='twoCellAnchor'?pos('to'):null,ext:ext?[+ext.getAttribute('cx'),+ext.getAttribute('cy')]:null,blob,type:/png$/i.test(mp)?'image/png':/gif$/i.test(mp)?'image/gif':/bmp$/i.test(mp)?'image/bmp':/webp$/i.test(mp)?'image/webp':'image/jpeg'})}}}
  catch(e){console.error(e)}return out}
const xml=t=>new DOMParser().parseFromString(t,'application/xml');
const nrm=v=>String(v??'').replace(/[\s　]/g,'');
async function readBook(buf){const read=await unzip(buf);
 const ss=[];const sst=await read('xl/sharedStrings.xml');
 if(sst)for(const si of xml(sst).getElementsByTagName('si')){let t='';for(const x of si.getElementsByTagName('t')){if(x.parentNode.localName!=='rPh')t+=x.textContent}ss.push(t)}
 // 日付の書式のセルは「2026/12/12」の文字にする（作業伝票を見るときにそのまま読めるように）
 const dateXf=[],xfLook=[];const sty=await read('xl/styles.xml');if(sty){const sd=xml(sty);const cf={};for(const n of sd.getElementsByTagName('numFmt'))cf[n.getAttribute('numFmtId')]=n.getAttribute('formatCode')||'';
  const bds=[...(sd.getElementsByTagName('borders')[0]?.getElementsByTagName('border')||[])].map(b=>['left','right','top','bottom'].reduce((n,side,i)=>{const e=[...b.children].find(c=>c.localName===side);return n|(e&&e.getAttribute('style')?(/thick|medium|double/.test(e.getAttribute('style'))?17:1)<<i:0)},0));
  const fonts=[...(sd.getElementsByTagName('fonts')[0]?.getElementsByTagName('font')||[])].map(f=>({b:!!f.getElementsByTagName('b').length,sz:+(f.getElementsByTagName('sz')[0]?.getAttribute('val')||11)}));
  const xfs=sd.getElementsByTagName('cellXfs')[0];if(xfs)for(const x of xfs.getElementsByTagName('xf')){const al=x.getElementsByTagName('alignment')[0];const fo=fonts[+x.getAttribute('fontId')||0]||{};
   xfLook.push({bd:bds[+x.getAttribute('borderId')||0]||0,h:al?.getAttribute('horizontal')||'',v:al?.getAttribute('vertical')||'',b:fo.b,sz:fo.sz});const id=+x.getAttribute('numFmtId');const code=(cf[id]||'').replace(/"[^"]*"|\[[^\]]*\]/g,'');dateXf.push((id>=14&&id<=22)||(id>=27&&id<=36)||(id>=45&&id<=47)||(id>=50&&id<=58)||(!!cf[id]&&/[yd]/i.test(code)))}}
 const rels={};for(const r of xml(await read('xl/_rels/workbook.xml.rels')).getElementsByTagName('Relationship'))rels[r.getAttribute('Id')]=r.getAttribute('Target');
 const book=[];
 for(const sh of xml(await read('xl/workbook.xml')).getElementsByTagName('sheet')){
  const rid=sh.getAttribute('r:id')||[...sh.attributes].find(a=>a.localName==='id')?.value;let tg=rels[rid]||'';tg=tg.startsWith('/')?tg.slice(1):'xl/'+tg;
  const txt=await read(tg);if(!txt)continue;const cells={},sty={};const doc=xml(txt);
  const look={merges:[...doc.getElementsByTagName('mergeCell')].map(m=>m.getAttribute('ref')),cols:[...doc.getElementsByTagName('col')].map(c=>[+c.getAttribute('min'),+c.getAttribute('max'),+c.getAttribute('width')]),
   dw:+(doc.getElementsByTagName('sheetFormatPr')[0]?.getAttribute('defaultColWidth')||0)||8.43,rh:Object.fromEntries([...doc.getElementsByTagName('row')].filter(r=>r.getAttribute('ht')).map(r=>[+r.getAttribute('r'),+r.getAttribute('ht')])),xf:xfLook,sty};
  for(const c of doc.getElementsByTagName('c')){const r=c.getAttribute('r'),t=c.getAttribute('t');if(c.getAttribute('s'))sty[r]=+c.getAttribute('s');const v=c.getElementsByTagName('v')[0];let val;
   if(t==='s')val=ss[+v?.textContent];else if(t==='inlineStr')val=[...c.getElementsByTagName('t')].map(x=>x.textContent).join('');else if(v)val=t==='str'||t==='e'?v.textContent:(isNaN(+v.textContent)?v.textContent:+v.textContent);
   if(typeof val==='number'&&val>20000&&val<80000&&dateXf[+c.getAttribute('s')||0]){const d=serial(Math.floor(val));val=`${+d.slice(0,4)}/${+d.slice(5,7)}/${+d.slice(8,10)}`}
   if(val!==undefined&&val!=='')cells[r]=val}
  look.pics=await picsOf(read,tg);
  book.push({name:sh.getAttribute('name'),cells,look})}
 return book}
const col=a=>a.replace(/\d+/g,''),rown=a=>+a.replace(/\D+/g,'');
const colN=c=>[...c].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0),colS=n=>{let s='';while(n){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=(n-m-1)/26}return s};
function finder(sh){const C=sh.cells;const find=lab=>Object.keys(C).find(k=>nrm(C[k])===nrm(lab));
 const below=lab=>{const a=find(lab);if(!a)return '';for(let i=1;i<=2;i++){const v=C[col(a)+(rown(a)+i)];if(v!==undefined)return v}return ''};
 const right=lab=>{const a=find(lab);if(!a)return '';for(let i=1;i<=3;i++){const v=C[colS(colN(col(a))+i)+rown(a)];if(v!==undefined)return v}return ''};
 const starts=pre=>{const k=Object.keys(C).find(k=>typeof C[k]==='string'&&nrm(C[k]).startsWith(pre));return k?C[k]:''};
 return{C,find,below,right,starts}}
const serial=n=>{const d=new Date(Date.UTC(1899,11,30)+n*864e5);return d.toISOString().slice(0,10)};
function toDate(v,base){if(typeof v==='number'&&v>30000&&v<80000)return serial(v);
 const s=String(v||'');let m=s.match(/(20\d\d)[.\/年-](\d{1,2})[.\/月-](\d{1,2})/);if(m)return m[1]+'-'+pad(m[2])+'-'+pad(m[3]);
 m=s.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})/);if(!m)return '';const b=base?new Date(base):new Date();let y=b.getFullYear();if(+m[1]<b.getMonth()+1-5)y++;return y+'-'+pad(m[1])+'-'+pad(m[2])}
const after=(s,lab)=>String(s||'').replace(new RegExp('^[\\s\\u3000]*'+lab+'[\\s\\u3000]*(→|->|:|：)?'),'').replace(/^[\s　]+|[\s　]+$/g,'');

// 作業伝票シートの見た目（セル結合・列の幅・行の高さ・罫線・寄せ）を保存して、Excelに近い形で見られるようにする
function gridOf(sh){const C=sh.cells,L=sh.look;if(!L||!Object.keys(C).length)return null;
  const ci=a=>[...col(a)].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0);const rc=a=>[rown(a),ci(a)];
  const ms=L.merges.map(m=>{const [a,b]=m.split(':');return [...rc(a),...rc(b||a)]});
  let nr=0,nc=0;Object.keys(C).forEach(k=>{const [r,c]=rc(k);nr=Math.max(nr,r);nc=Math.max(nc,c)});ms.forEach(m=>{if(m[0]<=nr+2){nr=Math.max(nr,m[2]);nc=Math.max(nc,m[3])}});
  Object.keys(L.sty).forEach(k=>{const [r,c]=rc(k);if(r<=nr&&(L.xf[L.sty[k]]||{}).bd)nc=Math.max(nc,c)});
  const pics=(L.pics||[]).filter(p=>p.from);pics.forEach(p=>{const e=p.to||p.from;nr=Math.max(nr,e[0]+1);nc=Math.max(nc,e[1]+1)});
  const w=[];for(let c=1;c<=nc;c++){const d=L.cols.find(x=>c>=x[0]&&c<=x[1]);w.push(Math.round(((d?d[2]:L.dw)||8.43)*7))}
  const h=[];for(let r=1;r<=nr;r++)h.push(Math.round((L.rh[r]||15)*4/3));
  const cell={};const keys=new Set([...Object.keys(C),...Object.keys(L.sty)]);
  keys.forEach(k=>{const [r,c]=rc(k);if(r>nr||c>nc)return;const x=L.xf[L.sty[k]||0]||{};const v=C[k]===undefined?"":String(C[k]);
    if(!v&&!x.bd)return;const a=[v,x.bd||0,(x.h||"")[0]||"",x.b?1:0,x.sz&&x.sz!==11?x.sz:0];while(a.length>1&&!a[a.length-1])a.pop();cell[r+","+c]=a});
  const out={v:2,name:sh.name,nr,nc,w,h,m:ms.filter(m=>m[0]<=nr),c:cell};
  // 写真：左上からの位置と大きさ（px）。画像そのものは保存時にシートの「写真」タブへ（s＝写真ID、読み込み直後は tmp:）
  const X=(c,off)=>w.slice(0,c).reduce((a,b)=>a+b,0)+off/9525,Y=(r,off)=>h.slice(0,r).reduce((a,b)=>a+b,0)+off/9525;
  const img=pics.map(p=>{const x=X(p.from[1],p.from[3]),y=Y(p.from[0],p.from[2]);let x2,y2;if(p.to){x2=X(p.to[1],p.to[3]);y2=Y(p.to[0],p.to[2])}else if(p.ext){x2=x+p.ext[0]/9525;y2=y+p.ext[1]/9525}else return null;
    const s="tmp:"+uid();SLP[s]=p.blob;return {x:Math.round(x),y:Math.round(y),w:Math.max(8,Math.round(x2-x)),h:Math.max(8,Math.round(y2-y)),s}}).filter(Boolean);if(img.length)out.img=img;
  return JSON.stringify(out).length<45000?out:null}
function parseSlip(book){
 // リピート商品は作業伝票のシートが並ぶ：伝票発行日がいちばん新しいシートを使う（日付がなければ左から先のもの）
 const slips=book.filter(s=>Object.values(s.cells).some(v=>nrm(v).startsWith('作業伝票')));
 const slipDate=s=>toDate(finder(s).below('伝票発行日'))||'';
 const slip=slips.reduce((a,s)=>a&&slipDate(a)>=slipDate(s)?a:s,null)||book[0];const f=finder(slip);
 const issued=toDate(f.below('伝票発行日'));
 const v=x=>String(x??'').trim();
 const o={slipGrid:gridOf(slip),slipSheet:slips.length>1?slip.name:'',slipCount:slips.length,id:uid(),customer:v(f.below('得意先名')),name:v(f.below('製品名')),qty:v(f.below('注文枚数')),staff:v(f.below('自社担当者')||f.below('担当者'))};
 const comp=f.right('完納'),h1=f.right('頭１')||f.right('頭1');
 o.due=toDate(comp,issued);
 o.dest=after(f.starts('送り先'),'送り先')||'後報';o.shipper=after(f.starts('荷主'),'荷主')||'後報';
 const W=f.below('幅（W)')||f.below('幅'),G=f.below('マチ（D)')||f.below('マチ'),H=f.below('高さ（H）')||f.below('高さ');
 const lines=[];const add=(l,x)=>{if(v(x))lines.push(l+'：'+v(x))};
 const dl=['頭１','頭２','完納'].map(k=>{const a=f.find(k);if(!a)return '';const r=rown(a);const t=['C','E'].map(c=>v(f.C[c+r])).filter(Boolean).join(' ');return t?k+' '+t:''}).filter(Boolean);
 if(dl.length)lines.push('納品条件：'+dl.join(' / '));
 if(W)lines.push(`サイズ：${W}×${G}×${H}`);add('紙質',f.right('紙質'));add('連量',f.right('連量'));add('色数',f.right('色数'));add('指定色',f.right('指定色'));add('印刷場所',f.right('印刷場所'));
 add('紐',f.below('紐種類'));add('紐長さ',f.right('紐長さ'));add('底紙',f.right('底紙'));add('ケース',[f.below('梱包形態ケース種類入り数'),f.below('任意ケース')].filter(Boolean).join(' '));
 add('サンプル',f.below('サンプル枚数'));add('受注条件',f.below('受注条件'));add('単価',f.below('単価'));add('単価備考',f.below('単価備考'));add('担当者（先方）',f.below('担当者'));
 Object.keys(f.C).forEach(k=>{const t=v(f.C[k]);const m=t.match(/^(.+?)[\s　]*→[\s　]*(.+)$/);if(m&&!/送り先|荷主/.test(m[1])&&m[2].trim())lines.push(m[1].trim()+'：'+m[2].trim())});
 o.memo=lines.join('\n');
 // 資材：発注書シート
 o.materials=[];
 book.filter(s=>!slips.includes(s)&&s!==slip).forEach(s=>{const g=finder(s);const names=Object.values(s.cells).map(nrm);
  const sup=(s.name.split(/[（(]/)[1]||s.name).replace(/[）)]/g,'').trim();
  // 底紙発注シート（豊田紙販売あての底紙のFAX）→ 底ボール仕入れ
  if(Object.values(s.cells).some(x=>String(x).includes('底紙発注'))){const C=s.cells;
   if(/なし|無/.test(v(C['J2'])))return;const fax=v(C['A5']),sheets=v(C['J15']);if(!fax&&!sheets)return;
   const cut=[C['A3']&&C['B3']?v(C['A3'])+' '+v(C['B3']):'',C['A4']&&C['B4']?v(C['A4'])+' '+v(C['B4']):''].filter(Boolean).join(' / ');
   const spec=[(v(C['G2'])||'底紙')+(C['J7']&&C['J8']?` ${v(C['J7'])}×${v(C['J8'])}mm`:''),cut?'（'+cut+'）':''].join('');
   const sup=SUPOPTS['底ボール仕入れ'].find(x=>v(C['A1']).includes(x))||'豊田紙販売';
   o.materials.push({item:'底ボール仕入れ',spec,qty:fax||sheets+'枚',supplier:sup,eta:toDate(v(C['A7']),issued),status:'未発注'});return}
  if(names.includes('品名')&&names.some(x=>x.includes('注文ＦＡＸ')||x.includes('注文FAX'))){
   const kindA=Object.keys(s.cells).find(k=>col(k)==='A'&&rown(k)>4&&!/品名|枚数|本数|長さ|納品先|備考|数量/.test(nrm(s.cells[k])));
   const kind=kindA?nrm(s.cells[kindA]):'資材';const r=kindA?rown(kindA):0;
   const item=kind+'仕入れ';const spec=[v(s.cells['B'+r]),v(s.cells['F'+r])].filter(Boolean).join(' ');
   const cnt=g.right('本数')?[g.right('本数'),'本']:g.right('枚数')?[g.right('枚数'),'枚']:[g.right('数量'),''];
   const cq=v(cnt[0]);const ln=v(g.right('長さ'));const qty=[/^[0０\s　]*$/.test(ln)?'':ln,cq&&/^[\d,，０-９]+$/.test(cq)?cq+cnt[1]:cq].filter(Boolean).join(' × ');
   const ra=g.find('備考');let eta='';if(ra){const rr=rown(ra);for(const c of ['B','C','D']){eta=toDate(s.cells[c+rr],issued);if(eta)break}}
   // 紙：入ってくる枚数＝発注枚数×切り数（半切・半裁・半才＝2倍、3切＝3倍、全紙＝そのまま）。発注書を先に見て、なければ作業伝票
   let qty2=qty;if(item==='紙仕入れ'){const n=numOf(qty);
    const cutOf=cells=>{for(const x of Object.values(cells)){const t=String(x).normalize('NFKC');if(/半切|半裁|半才/.test(t))return [2,'半切'];if(/(3|三)切/.test(t))return [3,'3切'];if(/全紙/.test(t))return [1,'全紙']}return null};
    const c=cutOf(s.cells)||cutOf(f.C);if(n&&c)qty2=c[0]>1?`${qty}（${c[1]} ${fmt(n*c[0])}枚）`:`${qty}（全紙）`}
   const fx=SUPOPTS[item];const sup2=fx?(fx.find(x=>Object.values(s.cells).some(c=>String(c).includes(x))||sup.includes(x))||''):sup;
   if(spec||qty)o.materials.push({item,spec,qty:qty2,supplier:sup2,eta,status:'未発注'})}  // 何も書いていないひな形のシートは入れない
  else if(names.includes('納期')&&names.includes('品名')){
   o.materials.push({item:'印刷外注',spec:v(g.right('品名')||''),qty:v(g.right('数量')?[g.right('数量'),g.right('実数')].filter(x=>x&&x!=='実数').join(' '):''),supplier:s.name,eta:toDate(g.right('納期'),issued),status:'未発注'})}
 });
 o.materials.forEach(m=>{if(m.item==='印刷外注'&&book.some(s=>s.name===m.supplier)){const sh=book.find(s=>s.name===m.supplier);const q=Object.values(sh.cells).find(x=>/前後|枚/.test(String(x))&&String(x).match(/\d/));m.qty=v(q)}});
 // 印刷外注のシートは印刷会社ごとに並んでいる：数量も納期も書いていない会社のシートは入れない
 o.materials=o.materials.filter(m=>m.item!=='印刷外注'||m.qty||m.eta);
 const outs=o.materials.filter(m=>m.item==='印刷外注'),pl=v(f.right('印刷場所'));if(pl&&outs.length===1)outs[0].supplier=pl;
 // 印刷会社のシートが空欄のひな形だけでも、作業伝票に「印刷場所」が外の会社なら印刷外注を入れる
 if(pl&&!outs.length&&!/^(なし|無し?|自社|東洋ビジネス|社内|-|ー)$/.test(nrm(pl))){const a=f.find('指定色');const cols=[];
  if(a){for(let r=rown(a)+1;r<=rown(a)+6;r++){const b=f.C['B'+r];if(b===undefined||isNaN(+b))break;const d=v(f.C['D'+r]);if(d)cols.push(d)}}
  const cn=v(f.right('色数'));const spec=cn+(cols.length?`（${cols.join('・')}）`:'');
  const pi0=o.materials.findIndex(m=>m.item==='紙仕入れ');o.materials.splice(pi0+1,0,{item:'印刷外注',spec,qty:'',supplier:pl,eta:'',status:'未発注'})}
 // OFJ・OFT（機械貼り）の紐は2000m巻きで買う：1巻きで2100袋分 → 必要巻数＝注文枚数÷2100 の切り上げ（藤本さん指定）
 const mt=String(f.right('機械タイプ')||f.below('機械タイプ')||'').normalize('NFKC').toUpperCase();const oq=numOf(o.qty);
 if(/OF[JT]/.test(mt)&&oq)o.materials.filter(m=>m.item==='紐仕入れ').forEach(m=>{m.qty=`2000m × ${Math.ceil(oq/2100)}巻`;m.spec=[m.spec,'（2000m巻・1巻で2100袋）'].join('')});
 const lr=v(f.right('ラミネート加工'));const lt=/マット|MPP/i.test(lr)?'マットPP':/グロス|PP/i.test(lr)?'グロスPP':'';
 const extra=[];if(lt)extra.push({item:'ラミネート加工',spec:lt,qty:v(f.right('ラミネート加工枚数')),supplier:'',eta:'',status:'未加工'});
 extra.push({item:'製袋加工',spec:bagMatch(v(f.right('機械タイプ')||f.below('機械タイプ'))),qty:'',supplier:'',status:'未着手',batches:[]});
 extra.push({item:'引き上げ状況',spec:'',qty:'',supplier:'',status:'未着手',batches:[]});
 extra.push({item:'梱包作業',spec:[f.below('梱包形態ケース種類入り数'),f.below('任意ケース')].filter(Boolean).map(v).join(' '),qty:'',supplier:'',status:'未着手',batches:[]});
 // 発送：納品条件（頭１・頭２・完納）を分納の予定にする
 const total=numOf(o.qty);let known=0;const sb=[];
 ['頭１','頭２','完納'].forEach(k=>{const a=f.find(k);if(!a)return;const r=rown(a);const d=toDate(f.C['C'+r],issued);const qv=v(f.C['E'+r]);if(!d&&!qv)return;
  let q=numOf(qv);if(!q&&/完/.test(qv)&&total)q=Math.max(0,total-known);known+=q;if(!d&&(!q||q===total))return;sb.push({date:d,qty:q?String(q):'',done:false})});
 extra.push({item:'発送',spec:'',qty:'',supplier:'',status:'未着手',batches:sb});
 const pi=o.materials.findIndex(m=>m.item==='印刷外注');o.materials.splice(pi<0?o.materials.length:pi+1,0,...extra);
 return o}

/* ---------- ガントチャート（案件ごとに工程の日付を横の線で見る。PCは大きく、スマホは横向きで） ---------- */
const GS={all:false,steps:true,w:0};            // all: 完納も出す, steps: 工程の行も出す, w: 1日の幅（0＝画面に合わせる）
const GW=[14,22,32,44];
const gW=()=>GS.w||(matchMedia("(min-width:1000px)").matches?32:22);
const addD=(s,n)=>{const d=new Date(s+"T00:00:00");d.setDate(d.getDate()+n);return isoD(d)};
const dDiff=(a,b)=>Math.round((new Date(b+"T00:00:00")-new Date(a+"T00:00:00"))/864e5);
// 工程の日付：作業は分けた記録の日付、資材は入荷（納品・加工）予定日と入荷の記録
function gPts(m){const pts=[];
  if(isProc(m))(m.batches||[]).forEach(b=>{if(b.date)pts.push({d:b.date,done:!!b.done,q:b.qty})});
  else{if(m.eta)pts.push({d:m.eta,done:rowDone(m),plan:true});(m.recv||[]).forEach(r=>{if(r.date)pts.push({d:r.date,done:true,q:r.qty})})}
  return pts.sort((a,b)=>a.d.localeCompare(b.d))}
function gState(m,o){if(rowDone(m))return "done";const t=TODAY();if(gPts(m).some(p=>!p.done&&p.d<t))return "late";return m===curRow(o)?"now":"todo"}
const GST={done:"完了",now:"いまの工程",todo:"これから",late:"遅れ"};
function gLabel(m,p){const u=isProc(m)?"枚":unitOf(m);const q=p.q?" "+fmt(numOf(p.q))+u:"";
  if(isProc(m))return (SHORT[m.item]||m.item)+(p.done?"済":"予定")+" "+md(p.d)+q;
  if(p.plan)return (isLami(m)?"加工":isOut(m)?"納品":"入荷")+"予定 "+md(p.d);
  return "入荷 "+md(p.d)+q}
function gList(){return all().filter(o=>GS.all||!isDone(o)).sort((x,y)=>(x.due||"9999").localeCompare(y.due||"9999"))}
function ganttBody(){const list=gList(),t=TODAY(),W=gW();
  if(!list.length)return `<div class="empty">表示する案件がありません。</div>`;
  let lo=t,hi=addD(t,14);
  list.forEach(o=>{const ds=[o.due,...rows(o).flatMap(m=>gPts(m).map(p=>p.d))].filter(Boolean);ds.forEach(d=>{if(d<lo)lo=d;if(d>hi)hi=d})});
  if(dDiff(lo,t)>60)lo=addD(t,-60);lo=addD(lo,-3);hi=addD(hi,4);const n=dDiff(lo,hi)+1;
  const x=d=>dDiff(lo,d)*W;
  // 見出し（月・日・曜日）と休日の色
  let mon="",days="",bg="";
  for(let i=0;i<n;i++){const d=addD(lo,i),dd=+d.slice(8,10),wd=new Date(d+"T00:00:00").getDay(),k=typeof dayKind==="function"?dayKind(d):(wd===0||wd===6?"red":"");
    if(dd===1||i===0)mon+=`<span style="left:${i*W}px">${d.slice(0,4)!==t.slice(0,4)?d.slice(0,4)+"年":""}${+d.slice(5,7)}月</span>`;
    days+=`<span class="${k?"g-off":""}${d===t?" g-td":""}${dd===1?" g-m1":""}" style="left:${i*W}px;width:${W}px">${dd}${W>=22?`<i>${WDS[wd]}</i>`:""}</span>`;
    if(k)bg+=`<i class="g-hol" style="left:${i*W}px;width:${W}px"></i>`;
    if(dd===1)bg+=`<i class="g-mline" style="left:${i*W}px"></i>`}
  bg+=`<i class="g-today" style="left:${x(t)+W/2}px"><b>今日</b></i>`;
  const bar=(s,e,cls,tip,txt)=>`<b class="g-bar ${cls}" style="left:${x(s)}px;width:${(dDiff(s,e)+1)*W}px" title="${E(tip)}"></b>${txt?`<em class="g-txt" style="left:${x(e)+W+3}px">${E(txt)}</em>`:""}`;
  const body=list.map(o=>{const r=rows(o);const st=stage(o);
    const ds=r.flatMap(m=>gPts(m).map(p=>p.d)).concat(o.due?[o.due]:[]).sort();
    const late=o.due&&!isDone(o)&&o.due<t;
    let ob="";if(ds.length){const s=ds[0],e=o.due&&o.due>=ds[ds.length-1]?o.due:ds[ds.length-1];ob=`<b class="g-span${isDone(o)?" done":late?" late":""}" style="left:${x(s)}px;width:${(dDiff(s,e)+1)*W}px"></b>`}
    if(o.due)ob+=`<b class="g-due${late?" late":""}" style="left:${x(o.due)+W/2}px" title="納期 ${md(o.due)}">◆</b><em class="g-txt g-duet" style="left:${x(o.due)+W/2+10}px">納期 ${md(o.due)}${late?`（${-daysLeft(o.due)}日超過）`:""}</em>`;
    const head=`<div class="g-row g-ord" data-gopen="${E(o.id)}"><div class="g-lab"><b>${E(o.name||"（物件名なし）")}</b><small>${E([o.customer,o.qty?fmt(numOf(o.qty))+"枚":"",st].filter(Boolean).join(" / "))}</small></div><div class="g-tl">${ob}</div></div>`;
    if(!GS.steps)return head;
    return head+r.map(m=>{const ps=gPts(m),gs=gState(m,o);let tl="";
      if(ps.length){const s=ps[0].d,e=ps[ps.length-1].d;
        tl=bar(s,e,"g-"+gs,m.item+"："+ps.map(p=>gLabel(m,p)).join("、"),ps.length===1?gLabel(m,ps[0]):gLabel(m,ps[ps.length-1])+`（ほか${ps.length-1}件）`)
          +(ps.length>1||isProc(m)?ps.map(p=>`<b class="g-pt${p.done?" done":""}" style="left:${x(p.d)+W/2}px" title="${E(gLabel(m,p))}"></b>`).join(""):"")}
      else tl=`<em class="g-txt g-none" style="left:${Math.max(0,x(t))+W+3}px">日付なし</em>`;
      const pc=isProc(m)?(()=>{const tg=target(m,o),d=doneSum(m);return tg?` ${Math.min(100,Math.round(d/tg*100))}%`:""})():"";
      return `<div class="g-row g-step" data-gopen="${E(o.id)}"><div class="g-lab"><span class="g-dot g-${gs}"></span><span class="g-nm">${E(m.item)}</span><small>${E(m.stock?"自社在庫":GST[gs])}${pc}</small></div><div class="g-tl">${tl}</div></div>`}).join("")}).join("");
  return `<div class="g-in" style="--gw:${W}px;width:calc(var(--gl) + ${n*W}px)">
    <div class="g-row g-hd"><div class="g-lab">案件 / 工程</div><div class="g-tl"><div class="g-mon">${mon}</div><div class="g-days">${days}</div></div></div>
    <div class="g-bg" style="width:${n*W}px">${bg}</div>${body}</div>`}
function ganttFit(){const w=q("#gWrap");if(!w)return;const top=w.getBoundingClientRect().top+scrollY;w.style.maxHeight=Math.max(260,innerHeight-top-10)+"px"}
function ganttToday(){const w=q("#gWrap"),td=w&&w.querySelector(".g-today");if(!td)return;w.scrollLeft=Math.max(0,parseFloat(td.style.left)-gW()*4)}
function ganttDraw(keep){const w=q("#gWrap");const sl=w.scrollLeft,st=w.scrollTop;w.innerHTML=ganttBody();ganttFit();if(keep){w.scrollLeft=sl;w.scrollTop=st}else ganttToday();
  q("#gCtl").innerHTML=gCtl()}
const gCtl=()=>`<div class="seg"><button type="button" data-gs="0" aria-pressed="${!GS.steps}">案件だけ</button><button type="button" data-gs="1" aria-pressed="${GS.steps}">工程も</button></div>
  <div class="seg"><button type="button" data-ga="0" aria-pressed="${!GS.all}">進行中</button><button type="button" data-ga="1" aria-pressed="${GS.all}">完納も</button></div>
  <div class="seg"><button type="button" data-gz="-1" aria-label="縮小">－</button><button type="button" data-gz="1" aria-label="拡大">＋</button><button type="button" data-gt>今日へ</button></div>`;
let gOn=false;
function vGantt(){return {title:"ガントチャート",wide:"gantt",html:`
  <div class="g-rot">📱 スマホを横に向けると広く見られます</div>
  <div class="g-ctl" id="gCtl">${gCtl()}</div>
  <div class="g-leg"><span><i class="g-dot g-done"></i>完了</span><span><i class="g-dot g-now"></i>いまの工程</span><span><i class="g-dot g-todo"></i>これから</span><span><i class="g-dot g-late"></i>遅れ</span><span><b class="g-k">◆</b>納期</span><span><b class="g-k">●</b>済 <b class="g-k">○</b>予定</span><span class="note">行を押すと案件を開きます</span></div>
  <div class="g-wrap" id="gWrap"></div>`,
  after(){ganttDraw(false);
    q("#gCtl").onclick=e=>{const b=e.target.closest("button");if(!b)return;const d=b.dataset;
      if(d.gs)GS.steps=d.gs==="1";else if(d.ga)GS.all=d.ga==="1";else if(d.gz){const i=GW.indexOf(gW());GS.w=GW[Math.max(0,Math.min(GW.length-1,(i<0?1:i)+ +d.gz))]}else if(d.gt!==undefined){ganttToday();return}
      const w=q("#gWrap");const c=d.gz?(w.scrollLeft+w.clientWidth/2)/w.scrollWidth:0;ganttDraw(true);if(d.gz)w.scrollLeft=c*w.scrollWidth-w.clientWidth/2};
    q("#gWrap").onclick=e=>{const r=e.target.closest("[data-gopen]");if(r)go("order",r.dataset.gopen)};
    if(!gOn){gOn=true;const f=()=>{if(q("#gWrap"))setTimeout(ganttFit,150)};addEventListener("resize",f);addEventListener("orientationchange",f)}}}}

/* ---------- 見た目 ---------- */
const css=document.createElement("style");css.textContent=`
.o-sum{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.o-sum div{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:8px;text-align:center}
.o-sum b{display:block;font-size:24px;line-height:1.2;font-variant-numeric:tabular-nums}.o-sum span{font-size:12px;color:var(--muted)}
.o-red,.o-late{color:var(--warn)!important;font-weight:700}
.o-imp{flex-direction:row;flex-wrap:wrap;gap:2px 10px;transition:background .15s,border-color .15s;align-items:center;justify-content:center;min-height:50px;border:2px dashed var(--kraft);border-radius:12px;background:var(--kraft-soft);color:var(--ink);font-weight:700;font-size:15px;cursor:pointer}
.o-dnd{display:none;font-weight:400;font-size:12px;color:var(--muted)}
@media (hover:hover) and (pointer:fine){.o-dnd{display:inline}}
.o-imp.o-over{border-color:var(--navy);border-style:solid;background:var(--surface)}
.o-imp.o-over>*{display:none!important}.o-imp.o-over::after{content:"ここで離すと読み込みます";font-weight:700;color:var(--navy)}
.o-photos{display:flex;flex-direction:column;gap:6px}.o-phh{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px}.o-phl{display:flex;flex-wrap:wrap;gap:8px;align-items:stretch}
.o-pht{font:inherit;display:flex;flex-direction:column;align-items:center;gap:1px;width:20mm;padding:0;border:0;background:none;color:var(--ink);cursor:pointer;font-size:20px}
.o-pht img,.o-pht>span{width:20mm;height:20mm;object-fit:cover;border-radius:6px;border:1px solid var(--line);display:flex;align-items:center;justify-content:center;background:var(--surface)}.o-pht small{font-size:10px;color:var(--muted);white-space:nowrap}
.o-phadd{display:flex;flex-direction:column;align-items:center;justify-content:center;width:20mm;height:20mm;border:2px dashed var(--line);border-radius:6px;color:var(--navy);font-weight:700;font-size:22px;line-height:1;cursor:pointer}.o-phadd small{font-size:9px;margin-top:3px}.o-phalb{font-size:12px;color:var(--navy);text-decoration:underline;cursor:pointer;align-self:flex-start}
.o-phbig{text-align:center}.o-phbig img{max-width:100%;max-height:75vh;border-radius:8px}
.seg.o-wrap{flex-wrap:wrap;overflow:visible}
.seg button{min-height:38px}
.o-card{font:inherit;color:inherit;text-align:left;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:4px;cursor:pointer;width:100%}
.o-card{cursor:default}.o-head{font:inherit;color:inherit;text-align:left;background:none;border:0;padding:0;margin:0;display:flex;flex-direction:column;gap:4px;width:100%;cursor:pointer}
.o-sumline{display:flex;justify-content:space-between;gap:8px;font-size:13px}.o-now{min-width:0}.o-cnt{color:var(--muted);white-space:nowrap}
.o-tg{align-self:center;font-size:13px;color:var(--navy);font-weight:700;padding:4px 0 0}
.o-card.open{border-color:var(--navy)}.o-openb{margin-top:8px}
.o-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.o-due{font-weight:700;font-size:14px;white-space:nowrap}.o-due.late{color:var(--warn)}
.o-name{font-weight:800;font-size:17px;line-height:1.35}
.chip.o-st{background:var(--kraft-soft);color:var(--ink)}.chip.o-st.ok{background:var(--c-shi-bg);color:var(--c-shi)}.chip.o-st.ng{background:var(--c-gai-bg);color:var(--c-gai)}
.o-plist{list-style:none;margin:6px 0 2px;padding:0;border-top:1px solid var(--line)}
.o-plist li{display:grid;grid-template-columns:22px minmax(0,1fr);gap:6px;padding:7px 0;border-bottom:1px solid var(--line)}
.o-mk{width:20px;height:20px;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;font-size:12px;font-weight:900;margin-top:2px}
.o-pd .o-mk{background:var(--c-shi);border-color:var(--c-shi);color:#fff}.o-pn .o-mk{border-color:var(--navy);color:var(--navy)}
.o-plist li.o-pn{background:var(--c-shz-bg);margin:0 -14px;padding:7px 14px}
.o-pd .o-ph b{opacity:.65}.o-ph{display:flex;justify-content:space-between;gap:8px;align-items:center}
.o-pg{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;font-size:13px;margin-top:3px}
.o-pg i{height:8px;border-radius:4px;background:var(--line);overflow:hidden;display:block}.o-pg i b{display:block;height:100%;background:var(--c-shi)}.o-pg em{font-style:normal;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}
.o-ship{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 8px;font-size:13px;margin-top:6px}.o-ship span{color:var(--muted)}.o-ship b{font-weight:500;word-break:break-all}
.o-stk{display:flex;flex-direction:column;gap:4px;font-size:14px;color:var(--muted)}.o-stk button{font:inherit;font-weight:800;font-size:16px;min-height:42px;border-radius:8px;border:1px solid var(--line);background:var(--surface);color:var(--ink);cursor:pointer}.o-stk button[aria-pressed="true"]{background:var(--c-shi);border-color:var(--c-shi);color:#fff}
.o-slip{width:min(96vw,1100px);max-height:90vh;padding:0;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink)}.o-slip::backdrop{background:rgba(0,0,0,.4)}
.o-sh{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--surface)}.o-sh .btn{width:auto;margin:0;min-height:36px;padding:4px 14px}
.o-sw{overflow:auto;max-height:calc(90vh - 60px);background:#fff;color:#111;padding:8px}.o-st1{border-collapse:collapse;font-size:13px}.o-st1 td{border:1px solid #ccc;padding:4px 6px;vertical-align:top}
.o-st2{border-collapse:collapse;table-layout:fixed;max-width:none;font-size:12px;font-family:"Hiragino Sans","Yu Gothic","Meiryo",sans-serif}.o-st2 td{padding:1px 3px;vertical-align:middle;overflow:hidden;word-break:break-all;line-height:1.25}
.o-stw{position:relative;margin:0 auto}.o-stw .o-st2{width:100%}.o-sim{position:absolute;object-fit:contain;pointer-events:none}.o-simph{display:flex;align-items:center;justify-content:center;text-align:center;font-size:12px;color:#555;background:#f3f3f3;border:1px dashed #aaa;padding:4px;box-sizing:border-box;overflow:hidden}
@media (max-width:700px){.o-stw{width:100%!important}.o-st2{font-size:2.1vw}}
.o-sendtop{display:grid;gap:8px;margin-bottom:10px}.o-say{font-weight:700;color:var(--navy)}.o-sendng{border:1px solid #d97706;background:#fff4e0;color:#7a3d00;border-radius:8px;padding:8px 10px;font-size:14px}
.o-hk{background:repeating-linear-gradient(45deg,#e3e3e8 0 4px,#f6f6f9 4px 8px)}b.o-hk{display:inline-block;width:26px;height:14px;border:1px solid #999;vertical-align:-2px}#oSend td[data-rc]{cursor:pointer}
.o-sh b{font-size:15px}.o-sh span{white-space:nowrap}.o-st2{margin:0 auto}
.o-split,.o-main{display:flex;flex-direction:column;gap:14px}.o-side{display:none}
@media (min-width:1000px){.app.slipside{max-width:1600px}.app.slipside .o-split{display:grid;grid-template-columns:480px minmax(0,1fr);gap:20px;align-items:start}
  .app.slipside #fSlip,.app.slipside .o-slipb{display:none}.app.slipside .o-side{display:block;position:sticky;top:64px;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface)}
  .app.slipside .o-side .o-sw{max-height:calc(100vh - 140px)}}
.o-g2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.o-mrow{background:var(--surface);border:1.5px solid var(--line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}.o-mrow.o-rd{opacity:.75}
.o-mh{display:flex;gap:8px;align-items:center}.o-mname{font-weight:800;font-size:16px}.o-mh .mini{flex:none;min-height:40px}
.o-bt{display:flex;flex-direction:column;gap:6px}
.o-bnj{grid-column:1/-1;font-size:12px;color:var(--muted);margin-top:-4px}
.o-njbox{border:1px dashed var(--line);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:6px;margin-top:4px}
.o-nj{font-size:13px;display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center}.o-njlike{background:var(--bg);border-radius:6px;padding:4px 6px}
.o-bl{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) auto auto;gap:6px;align-items:center}
.o-bby{grid-column:1/-1;display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:-2px 0 6px}.o-bby span{font-size:13px;color:var(--muted)}.o-bby button{font:inherit;font-size:16px;font-weight:800;min-width:40px;min-height:40px;padding:0;border-radius:50%;border:1px solid var(--line);background:var(--surface);color:var(--ink);cursor:pointer}.o-bby button[aria-pressed="true"]{background:var(--c-shi);border-color:var(--c-shi);color:#fff}
.o-rl{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr) minmax(0,1fr) auto;gap:6px;align-items:center}
.o-bl .mini,.o-rl .mini{min-height:42px;min-width:42px}
.o-ck{flex-direction:row;align-items:center;gap:4px;color:var(--ink);font-size:14px}.o-ck input{width:22px;height:22px}
.o-bsum{font-size:14px}
.o-pack{background:var(--c-shi-bg);border:1.5px solid var(--c-shi);border-radius:10px;padding:10px 12px}.o-pack span{display:block;font-size:12px;font-weight:700;color:var(--muted)}
.o-pack>b{font-size:32px;line-height:1.1;color:var(--c-shi);font-variant-numeric:tabular-nums}.o-pack small{font-size:14px;margin-left:2px}.o-pack em{display:block;font-style:normal;font-size:14px}
.o-pack i{display:block;height:8px;border-radius:4px;background:var(--line);margin-top:6px;overflow:hidden}.o-pack i b{display:block;height:100%;background:var(--c-shi)}
.o-ini{display:flex;gap:6px;flex-wrap:wrap}.o-ini button{min-width:48px;min-height:46px;border-radius:50%;border:1px solid var(--line);background:var(--surface);color:var(--ink);font:inherit;font-weight:800;font-size:17px;cursor:pointer}
.o-ini button[aria-pressed="true"]{background:var(--c-shi);border-color:var(--c-shi);color:#fff}
.o-date{font:inherit;font-weight:700;font-size:16px;text-align:left;width:100%;min-height:42px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);padding:8px 11px;cursor:pointer}.o-date.ph{color:var(--muted);font-weight:400}
.o-chg{margin:2px 0 4px;padding-left:1.3em;font-size:14px;line-height:1.6}.o-chg li{margin:0}
.o-reslip{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;font-size:14px;font-weight:700;color:var(--navy);cursor:pointer}.o-reslip .note{font-weight:400}
.o-foot .o-slipb{flex:0 0 auto;padding:10px 14px}.o-noslip{display:block}
@media (max-width:999px){#oSlip{width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;margin:0;border-radius:0;border:0}#oSlip .o-sw{max-height:none;height:calc(100dvh - 110px)}#oSlip .o-sh{flex-wrap:wrap}#oSlip .o-sh .btn{padding:4px 10px}}
.o-foot{position:sticky;bottom:0;display:flex;gap:8px;background:var(--bg);padding:10px 0 calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--line);margin-bottom:-32px;z-index:4}.o-foot .btn{flex:1;min-height:48px}
.o-ev{font:inherit;color:inherit;text-align:left;display:flex;gap:10px;align-items:flex-start;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:10px 12px;cursor:pointer;width:100%}
.o-tag{flex:none;font-size:12px;font-weight:700;padding:2px 8px;border-radius:6px;color:#fff;background:var(--warn)}.o-tag.o-s{background:var(--c-shi)}.o-tag.o-p{background:var(--c-tok)}.o-tag.o-m{background:var(--kraft)}
.calg button b.o-cd{display:block;width:6px;height:6px;border-radius:50%;background:var(--kraft)}
.o-mat .btn{min-height:44px}
.o-pick{border:0;border-radius:16px;padding:14px;width:min(380px,94vw);background:var(--surface);color:var(--ink);display:none;flex-direction:column;gap:8px}.o-pick[open]{display:flex}.o-pick::backdrop{background:rgba(20,15,30,.5)}
.o-pick .calg button.out span{opacity:.35}
.app.gantt{max-width:1600px}.app.gantt main{padding-bottom:8px;gap:8px}
.g-rot{display:none;background:var(--c-shz-bg);color:var(--c-shz);border-radius:8px;padding:6px 10px;font-weight:700;font-size:13px;text-align:center}
@media (orientation:portrait) and (max-width:700px){.g-rot{display:block}}
.g-ctl{display:flex;flex-wrap:wrap;gap:6px 10px}.g-ctl .seg{flex:none}.g-ctl .seg button{min-height:36px;padding:4px 12px}
.g-leg{display:flex;flex-wrap:wrap;gap:2px 12px;font-size:12px;color:var(--muted);align-items:center}.g-leg span{display:inline-flex;align-items:center;gap:4px}
.g-k{color:var(--warn);font-weight:900}.g-leg .g-k{color:var(--ink)}.g-leg span:nth-child(5) .g-k{color:var(--c-gai)}
.g-wrap{--gl:140px;overflow:auto;border:1px solid var(--line);border-radius:10px;background:var(--surface);-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
@media (max-width:699px){.g-step .g-lab small{display:none}}@media (min-width:700px){.g-wrap{--gl:200px}}@media (min-width:1000px){.g-wrap{--gl:280px}}
.g-in{position:relative;min-width:100%}
.g-row{display:flex;min-height:30px;border-bottom:1px solid var(--line);position:relative}
.g-lab{box-sizing:border-box;position:sticky;left:0;z-index:3;flex:0 0 var(--gl);width:var(--gl);background:var(--surface);border-right:1px solid var(--line);padding:3px 8px;font-size:12px;line-height:1.3;display:flex;flex-direction:column;justify-content:center;min-width:0;overflow:hidden}
.g-lab b,.g-lab small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.g-lab small{color:var(--muted);font-size:11px}
.g-tl{position:relative;flex:1}
.g-hd{position:sticky;top:0;z-index:5;background:var(--surface);min-height:0}.g-hd .g-lab{z-index:6;font-weight:700;color:var(--muted);justify-content:flex-end}
.g-mon,.g-days{position:relative;height:18px}.g-days{height:30px}
.g-mon span{position:absolute;top:1px;padding-left:3px;font-size:11px;font-weight:700;white-space:nowrap;border-left:1px solid var(--line)}
.g-days span{position:absolute;top:0;text-align:center;font-size:11px;line-height:1.15;font-variant-numeric:tabular-nums;padding-top:2px}.g-days i{display:block;font-style:normal;font-size:10px;color:var(--muted)}
.g-days .g-off,.g-days .g-off i{color:var(--c-gai)}.g-days .g-td{background:var(--navy);color:var(--on-accent);border-radius:4px}.g-days .g-td i{color:inherit}
.g-bg{position:absolute;top:0;bottom:0;left:var(--gl);pointer-events:none;z-index:0}
.g-hol{position:absolute;top:0;bottom:0;background:var(--c-gai-bg);opacity:.55}.g-mline{position:absolute;top:0;bottom:0;border-left:1px solid var(--line)}
.g-today{position:absolute;top:0;bottom:0;border-left:2px solid var(--navy);z-index:2}.g-today b{display:none}
.g-ord{background:color-mix(in srgb,var(--c-shz-bg) 55%,transparent);cursor:pointer;min-height:38px}.g-ord .g-lab{background:var(--c-shz-bg);font-size:13px}.g-ord .g-lab b{font-size:13px}
.g-step{cursor:pointer}.g-nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}.g-step .g-lab{flex-direction:row;align-items:center;gap:5px;justify-content:flex-start;padding-left:14px}.g-step .g-lab small{margin-left:auto;flex:none}
.g-row:hover .g-lab{color:var(--navy)}
.g-bar,.g-span{position:absolute;top:50%;height:14px;margin-top:-7px;border-radius:4px;z-index:1}
.g-span{height:8px;margin-top:-4px;background:var(--navy);opacity:.45}.g-span.done{background:var(--c-shi)}.g-span.late{background:var(--warn);opacity:.7}
.g-bar.g-done{background:var(--c-shi)}.g-bar.g-now{background:var(--navy)}.g-bar.g-todo{background:var(--surface);border:2px solid var(--navy);box-sizing:border-box}.g-bar.g-late{background:var(--warn)}
.g-pt{position:absolute;top:50%;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:var(--surface);border:2px solid var(--ink);z-index:2;box-sizing:border-box}.g-pt.done{background:var(--ink)}
.g-due{position:absolute;top:50%;transform:translate(-50%,-52%);font-size:16px;line-height:1;color:var(--c-gai);z-index:2;font-style:normal}.g-due.late{color:var(--warn)}
.g-txt{position:absolute;top:50%;transform:translateY(-50%);font-style:normal;font-size:11px;white-space:nowrap;color:var(--ink);z-index:2;pointer-events:none;text-shadow:0 0 3px var(--surface),0 0 3px var(--surface)}
.g-duet{font-weight:700;color:var(--c-gai)}.g-none{color:var(--muted)}
.g-dot{display:inline-block;flex:none;width:10px;height:10px;border-radius:50%;box-sizing:border-box}.g-dot.g-done{background:var(--c-shi)}.g-dot.g-now{background:var(--navy)}.g-dot.g-todo{border:2px solid var(--navy)}.g-dot.g-late{background:var(--warn)}
@media (min-width:1000px){.g-row{min-height:34px}.g-ord{min-height:44px}.g-lab{font-size:13px}.g-ord .g-lab b{font-size:15px}.g-txt{font-size:12px}}
@media (orientation:landscape) and (max-height:500px){.app.gantt header.top{padding-block:4px}.app.gantt main{padding-top:6px;gap:6px}.app.gantt .g-leg{display:none}.app.gantt header.top h1{font-size:15px}.g-ctl .seg button{min-height:30px;padding:2px 10px;font-size:13px}.g-row{min-height:26px}.g-ord{min-height:32px}}
@media print{.g-wrap{max-height:none!important;overflow:visible}}`;
document.head.appendChild(css);

return {views:{orders:vOrders,order:vOrder,gantt:vGantt},tiles,evOn,calHtml,isOrd,shipNew,shipHtml,slipNew,slipNewHtml,fitSide,isDone,all,njSync,phShrink,slipSend,slipWork,numOf};
})();
