// 一般内職の方（社外の個人）：アプリに参加してもらい、内職の募集を連絡で送って「できます」の返事をもらう
// 1人に1つ専用のスプレッドシート（cloud.js の ext:）。その方に見えるのは、そのシートにある「ご自分あての連絡・募集・内職」だけ。
//   ext:h<乱数> = {kind:"home", place:<お名前>, email, sid, url, pk:<お知らせの公開鍵>}   … 本体＋その方のシート
//   bo:<id>     = 募集のまとめ {item,qty,work,inDate,due,note,ord,to:[ext の id],st:"募集中"/"締切"}  … 本体だけ（ほかの方の名前は本人に見えない）
//   hm:<id>     = 連絡1件 {place,from:"co"/"hw",by,text,at}。募集なら job（bo の id）・jd（内容）・js（open/ask/end）も入る
//   ha:<hm の id> = 募集への返事 {place,hm,job,a:"yes"/"no",at}（書くのは本人だけ）
//   hr:<ext>    = 本人が見た時刻 {at:連絡, jobAt:トップ画面}　　hs:<ext> = 本人のスマホのお知らせ登録 {subs}
// 会社側の既読は dmr:<email> の seen["hw:<ext>"]・seen["hwj:<bo>"]。担当は、刑務所・拘置所＝藤本・広実、一般内職＝西（藤本さん指定）。
// メインの変数（MISC・save など）は関数の中でだけ使う。index.html のスクリプトより前に読み込む。
const HW=(()=>{
const BOSS="西",GROUP="一般内職";
const E=s=>esc(s),q=s=>document.querySelector(s);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const pre=(p,x)=>String(x.id).startsWith(p);
const people=()=>MISC.filter(x=>pre("ext:",x)&&x.kind==="home"&&x.place).sort((a,b)=>String(a.place).localeCompare(String(b.place),"ja"));
const isHome=place=>people().some(x=>x.place===place);
const person=id=>people().find(x=>x.id===id);
const me=()=>people().find(x=>x.place===Cloud.extPlace); // 本人の画面のとき、その方の行
const isWorker=()=>EXTV()&&!!me();
const row=(p,x)=>MISC.find(y=>y.id===p+x.id.slice(4));
const msgs=x=>MISC.filter(y=>pre("hm:",y)&&y.place===x.place).sort((a,b)=>a.at-b.at);
const ansOf=m=>MISC.find(y=>y.id==="ha:"+m.id.slice(3));
const jobs=()=>MISC.filter(x=>pre("bo:",x)).sort((a,b)=>b.at-a.at);
const jobMsgs=id=>MISC.filter(y=>pre("hm:",y)&&y.job===id);
const when=t=>{const d=new Date(t);return ymd(d)===ymd(new Date())?hhmm(t):`${d.getMonth()+1}/${d.getDate()} ${hhmm(t)}`};
const day=s=>/^\d{4}-\d\d-\d\d$/.test(s||"")?`${+s.slice(5,7)}/${+s.slice(8,10)}`:s||"";
const jdHtml=d=>`<div class="njname">${E(d.item)}${d.qty?`<span class="njqty">${E(d.qty)}</span>`:""}</div>${d.work?`<div class="njwork">${E(d.work)}</div>`:""}
  <div class="njmeta">${d.inDate?`<span>材料の引取日 <b>${E(day(d.inDate))}</b></span>`:""}${d.due?`<span>納期 <b>${E(d.due)}</b></span>`:""}</div>${d.note?`<div class="note">${E(d.note)}</div>`:""}`;

/* ---------- 未読の数 ---------- */
// 会社側：一般内職の担当（西さん）と、その方に連絡を送ったことがある人にだけ数字を出す
function news(em,x){if(!em)return [];const nm=memberName(em),l=msgs(x);if(nm!==BOSS&&!l.some(m=>m.from==="co"&&m.by===nm))return [];
  const sn=dmSeenRow(em).seen||{},t=sn["hw:"+x.id]||0;
  return [...l.filter(m=>m.from==="hw"&&m.at>t),...MISC.filter(a=>pre("ha:",a)&&a.place===x.place&&a.at>Math.max(t,sn["hwj:"+a.job]||0))].sort((a,b)=>b.at-a.at)}
const unread=em=>people().reduce((n,x)=>n+news(em,x).length,0);
const openJob=m=>m.job&&m.js==="open"&&!ansOf(m);
// 本人側：まだ返事をしていない募集＋読んでいない連絡
const wUnread=x=>{const r=row("hr:",x)||{};return msgs(x).filter(m=>m.from==="co"&&(m.job?openJob(m):m.at>(r.at||0))).length};
const badge=()=>isWorker()?wUnread(me()):unread(myEmail());
function seen(key){const em=myEmail();if(!em)return;let r=MISC.find(y=>y.id==="dmr:"+em);if(!r){r={id:"dmr:"+em,name:"連絡の既読："+(Cloud.user||em),seen:{}};MISC.push(r)}
  r.seen=Object.assign({},r.seen,{[key]:Date.now()});save();setBadge()}
function wSeen(k){const x=me();let r=row("hr:",x);const last=msgs(x).filter(m=>m.from==="co").reduce((n,m)=>Math.max(n,m.at),1);if(r&&(r[k]||0)>=last)return;
  if(!r){r={id:"hr:"+x.id.slice(4),place:x.place,name:"見た時刻"};MISC.push(r)}r[k]=Date.now();save();setBadge()}

/* ---------- 送る ---------- */
function pkSync(){const k=pushKey();let c=false;if(k&&k.pub)people().forEach(x=>{if(x.pk!==k.pub){x.pk=k.pub;c=true}});return c}
async function pushPerson(x,payload){return pushRow(row("hs:",x),payload,()=>wUnread(x))}
const newMsg=(x,o)=>{const m=Object.assign({id:"hm:"+uid(),name:"内職の連絡："+x.place,place:x.place,at:Date.now(),by:Cloud.user||""},o);MISC.push(m);return m};
async function toPerson(x,text){pkSync();const old=Date.now()-180*864e5;msgs(x).filter(m=>m.at<old&&!(m.job&&m.js==="open")).forEach(m=>{const a=ansOf(m);MISC=MISC.filter(y=>y!==m&&y!==a);markDeleted(m.id);if(a)markDeleted(a.id)}); // 180日で消える
  newMsg(x,{from:"co",text});save();try{await Cloud.flushNow()}catch(e){}
  return pushPerson(x,{title:"東洋ビジネスから連絡",body:text.slice(0,80),tag:"hw"})}
const pushTxt=st=>st==="ok"?"お知らせも届けました。":"相手がアプリを開くと表示されます。";

/* ---------- 会社側の画面 ---------- */
const JST=b=>b.st==="締切"?'<span class="chip njst s3">締切</span>':'<span class="chip njst s1">募集中</span>';
function counts(b){const l=jobMsgs(b.id),y=l.filter(m=>(ansOf(m)||{}).a==="yes").length,n=l.filter(m=>(ansOf(m)||{}).a==="no").length;return {all:l.length,y,n,w:l.length-y-n,ask:l.filter(m=>m.js==="ask").length}}
const lastLine=x=>{const l=[...msgs(x),...MISC.filter(a=>pre("ha:",a)&&a.place===x.place)].sort((a,b)=>b.at-a.at)[0];if(!l)return null;
  return {at:l.at,t:pre("ha:",l)?(l.a==="yes"?"🙋 できます":"今回はむずかしい"):l.job?"募集："+((l.jd||{}).item||""):(l.from==="co"?"会社：":"")+String(l.text||"").split("\n")[0]}};
const rowsHtml=()=>people().map(x=>{const n=news(myEmail(),x).length,l=lastLine(x);
  return `<button type="button" class="dmrow" data-go="hchat" data-arg="${E(x.id)}"><span class="av">${E(x.place.slice(0,1))}</span><span class="grow"><strong>${E(x.place)}さん</strong> ${row("hr:",x)?"":'<span class="chip njst s3">まだ開いていません</span>'}<div class="sub">${l?E(l.t):"まだ連絡はありません"}</div></span>${l?`<span class="note" style="flex:0 0 auto">${when(l.at)}</span>`:""}${n?`<span class="dmn">${n}</span>`:""}</button>`}).join("");
const talkHtml=()=>`<h2>一般内職の方（担当：${BOSS}さん）</h2><button class="btn" data-go="hw">🙋 内職の募集・参加の登録</button><div class="pick">${rowsHtml()}</div>`;
function inboxHtml(){const em=myEmail(),l=people().map(x=>({x,n:news(em,x)})).filter(z=>z.n.length);if(!l.length)return "";
  return `<div class="card now"><span class="eyebrow">一般内職の方から（${l.reduce((n,z)=>n+z.n.length,0)}件）</span>${l.map(({x,n})=>{const a=n[0],ans=pre("ha:",a);
    return `<button type="button" class="dmrow" data-go="${ans?"hwjob":"hchat"}" data-arg="${E(ans?a.job:x.id)}"><span class="av">${E(x.place.slice(0,1))}</span><span class="grow"><strong>${E(x.place)}さん</strong><div class="sub">${ans?(a.a==="yes"?"🙋 できます：":"今回はむずかしい：")+E((MISC.find(b=>b.id===a.job)||{}).item||""):E(String(a.text||"").split("\n")[0])}</div></span><span class="dmn">${n.length}</span></button>`}).join("")}</div>`}
const invite=x=>`${x.place}様\n\n株式会社東洋ビジネスです。内職のご連絡用アプリのご案内です。\n\n1. 下のリンクを開いてください（iPhoneはSafari、AndroidはChrome）\n${extLink(x)}\n\n2. Googleアカウント（${x.email}）でログインし、確認画面ではチェックをすべて入れて「続行」を押してください\n\n3. ホーム画面に追加し、追加したアプリを開いて「お知らせを受け取る」を押してください\n\n内職の募集が届いたら「できます」か「今回はむずかしい」を押してお返事をお願いします。`;
// シートを一緒に見られるようにする社内の人（内職の担当：西・広実・藤本）
const bossMails=()=>members().filter(m=>[BOSS,"広実","CEO"].includes(NAME_BY_EMAIL[m.email])).map(m=>m.email);

function vHw(){const l=people(),js=jobs(),op=js.filter(b=>b.st!=="締切"),fin=js.filter(b=>b.st==="締切");
  const job=b=>{const c=counts(b);return `<button type="button" class="njitem hwbtn" data-go="hwjob" data-arg="${E(b.id)}"><span class="row">${JST(b)}<span class="note">${when(b.at)}　${E(b.by)}</span></span><span class="njname">${E(b.item)}${b.qty?`<span class="njqty">${E(b.qty)}</span>`:""}</span>
    <span class="njmeta"><span>🙋 できます <b>${c.y}人</b></span><span>むずかしい <b>${c.n}人</b></span><span>返事待ち <b>${c.w}人</b></span>${c.ask?`<span>お願いした方 <b>${c.ask}人</b></span>`:""}</span></button>`};
  return {title:"一般内職の募集",html:`
    <div class="note">一般内職の方へ「この内職ができますか？」と連絡し、手を挙げてくれた方にお願いします。担当は${BOSS}さんです（刑務所・拘置所は藤本さん・広実さん）。</div>
    ${l.length?`<button class="btn primary xl" data-go="hwnew">🙋 内職の募集を送る</button>`:`<div class="card"><strong>最初に、一般内職の方を登録してください</strong><span class="note">下の「参加する方を追加」にお名前とGmailを入れます。</span></div>`}
    ${op.map(job).join("")}${fin.length?`<details class="card"><summary><strong>締め切った募集（${fin.length}件）</strong></summary>${fin.map(job).join("")}</details>`:""}
    <h2>参加している方（${l.length}人）</h2><div class="pick">${rowsHtml()}</div>
    ${l.map(x=>`<details class="card"><summary><strong>${E(x.place)}さんの登録・招待</strong></summary>
      <span class="note">Gmail：${E(x.email)}</span>
      <span class="note"><b>① シートを共有する</b>　「シートを開く」→右上の「共有」→コピーしたアドレスを貼り、「編集者」で送信。</span>
      <div class="btns"><button class="btn" data-copy="${E([x.email,...bossMails()].join(", "))}" data-label="共有するアドレスを">共有するアドレスをコピー</button><a class="btn" href="${/^https:\/\/docs\.google\.com\//.test(x.url||"")?E(x.url):"#"}" target="_blank" rel="noopener">シートを開く</a></div>
      <span class="note"><b>② Google Cloud のテストユーザーに追加する</b>（藤本さん）</span>
      <div class="btns"><button class="btn" data-copy="${E(x.email)}" data-label="Gmailを">Gmailをコピー</button><a class="btn" href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noopener">テストユーザーを開く</a></div>
      <span class="note"><b>③ 招待文を送る</b>（メールやLINEに貼り付け）</span>
      <button class="btn" data-copy="${E(invite(x))}" data-label="招待文を">招待文をコピー</button>
      <button class="link" type="button" data-hwdel="${E(x.id)}">この方の登録をやめる</button></details>`).join("")}
    <details class="card" ${l.length?"":"open"}><summary><strong>参加する方を追加</strong></summary>
      <form id="hwf" class="pick"><label>お名前<input id="hwN" autocomplete="off" placeholder="例：山田 花子"></label><label>Gmail<input id="hwE" type="email" autocomplete="off" placeholder="例：hanako@gmail.com"></label>
      <span class="note">その方専用のシートを1つ作ります。その方に見えるのは、ご自分あての連絡・募集・内職だけです。取引先・案件・ほかの内職の方は見えません。</span>
      <button class="btn primary" type="submit">追加する</button></form></details>`,
  after(){
    q("#hwf").onsubmit=async e=>{e.preventDefault();const nm=q("#hwN").value.trim(),em=q("#hwE").value.trim().toLowerCase(),b=e.target.querySelector('[type="submit"]');
      if(!nm){toast("お名前を入れてください");return}if(!/^[^@\s,]+@[^@\s,]+\.[^@\s,]+$/.test(em)){toast("Gmailのアドレスを確かめてください");return}
      if(NJ_PLACES.includes(nm)&&!njSlotOf(nm)||nm===GROUP||nm==="すべて"){toast("同じ名前の依頼先があります。名前を少し変えてください");return}
      if(people().some(x=>x.email===em)){toast("このGmailは登録済みです");return}
      b.disabled=true;b.textContent="作っています…";
      try{const r=await Cloud.createExt(nm,`東洋ビジネス 内職のご連絡（${nm}）`);MISC.push({id:"ext:h"+uid(),kind:"home",name:"一般内職："+nm,place:nm,email:em,sid:r.sid,url:r.url,at:Date.now(),by:Cloud.user||""});pkSync();njPlacesNow();save();render();toast(`${nm}さんを追加しました。次は「登録・招待」の①〜③です`)}
      catch(err){console.error(err);b.disabled=false;b.textContent="追加する";toast("追加できませんでした："+String(err.message||err).slice(0,80))}};
    q("#view").onclick=e=>{const d=e.target.closest("[data-hwdel]");if(!d)return;const x=person(d.dataset.hwdel);if(!x)return;
      if(!d.dataset.ok){d.dataset.ok="1";d.textContent="連絡の記録も消えます。もう一度押すとやめます";return}
      [x,...MISC.filter(y=>/^(hm|ha|hr|hs):/.test(y.id)&&y.place===x.place)].forEach(y=>{markDeleted(y.id);MISC=MISC.filter(z=>z!==y)});
      njPlacesNow();save();render();toast(`${x.place}さんの登録をやめました。シートの共有とテストユーザーからも外してください`)}}}}

function vNew(){const l=people(),D="torihiki-hwnew-v1";let s={to:l.map(x=>x.id)};try{s=Object.assign(s,JSON.parse(localStorage.getItem(D))||{})}catch(e){}
  const ords=MISC.filter(o=>pre("ord:",o)&&!ORD.isDone(o)).sort((a,b)=>(a.due||"9").localeCompare(b.due||"9"));
  const f=(k,lab,ph="",type="text")=>`<label>${lab}<input data-f="${k}" type="${type}" value="${E(s[k]||"")}" placeholder="${ph}"></label>`;
  return {title:"内職の募集を送る",html:`<form class="card" id="hwn">
    <label>作業伝票（案件）から選ぶ（任意）<select data-f="ord"><option value="">選ばない</option>${ords.map(o=>`<option value="${E(o.id)}" ${s.ord===o.id?"selected":""}>${E((o.name||"（物件名なし）")+(o.customer?"（"+o.customer+"）":""))}</option>`).join("")}</select></label>
    <span class="note">選ぶと、空いている品名・数量・加工内容が入ります。得意先の名前は送られません。</span>
    ${f("item","品名","例：手提げ袋 A4")}<span class="note">品名は内職の方に見えます。知られたくない名前は書きかえてください。</span>
    <div class="row"><div class="grow">${f("qty","数量","例：500枚")}</div><div class="grow"><label>材料の引取日${pkIn('data-f="inDate"',s.inDate,"date","材料の引取日")}</label></div></div>
    <div class="wkw">${f("work","作業の内容","ボタンで選ぶ／特殊な加工はここに入力")}${wkChips()}</div><label>納期${pkIn('data-f="due"',s.due,"due","納期")}</label>${f("note","ひとこと（任意）","例：半分の数量でも大丈夫です")}
    <span class="note">材料は内職の方が会社へ引取に来て、終わったら納品してくれる流れです。</span>
    <strong>送る相手</strong><div class="pick" id="hwto">${l.map(x=>`<label class="chk2"><input type="checkbox" value="${E(x.id)}" ${s.to.includes(x.id)?"checked":""}><span>${E(x.place)}さん</span></label>`).join("")}</div>
    <button class="btn primary xl" type="submit">「できますか？」と送る</button></form>`,
  after(){const F=q("#hwn"),val=()=>{const v={to:[...F.querySelectorAll("#hwto input:checked")].map(c=>c.value)};F.querySelectorAll("[data-f]").forEach(i=>v[i.dataset.f]=i.value.trim());return v};
    F.oninput=()=>{try{localStorage.setItem(D,JSON.stringify(val()))}catch(e){}};
    F.querySelector('[data-f="ord"]').onchange=e=>{const o=ords.find(o=>o.id===e.target.value);if(o){const m=(o.materials||[]).find(m=>m.item==="内職加工")||{},n=String(m.qty||o.qty||"").replace(/[^\d０-９,]/g,"");
      for(const [k,v] of [["item",o.name],["qty",n?n+"枚":""],["work",m.spec||ORD.slipWork(o)]]){const i=F.querySelector(`[data-f="${k}"]`);if(v&&!i.value.trim())i.value=v}}wkSync();F.oninput()};wkSync();
    F.onsubmit=async e=>{e.preventDefault();const v=val(),to=v.to.map(person).filter(Boolean);if(!v.item){toast("品名を入れてください");return}if(!to.length){toast("送る相手を選んでください");return}
      const b=F.querySelector('[type="submit"]');b.disabled=true;b.textContent="送っています…";
      const id="bo:"+uid(),{ord,...jd}=v;delete jd.to;pkSync();
      MISC.push(Object.assign({id,name:"内職の募集："+v.item,at:Date.now(),by:Cloud.user||"",to:to.map(x=>x.id),st:"募集中"},jd,ord?{ord}:{}));
      to.forEach(x=>newMsg(x,{from:"co",text:"",job:id,jd,js:"open"}));
      try{localStorage.removeItem(D)}catch(e){}save();try{await Cloud.flushNow()}catch(e){}
      const st=await Promise.all(to.map(x=>pushPerson(x,{title:"内職の募集が届きました",body:[jd.item,jd.qty].filter(Boolean).join(" "),tag:"hw"}))),ok=st.filter(z=>z==="ok").length;
      stack.pop();go("hwjob",id);toast(`${to.length}人に募集を送りました。${ok===to.length?"お知らせも届けました。":"お知らせがオフの方は、アプリを開くと表示されます。"}`)}}}}

function vJob(id){const b=MISC.find(x=>x.id===id);if(!b)return {title:"内職の募集",html:'<div class="empty">この募集は見つかりません</div>'};
  const o={yes:0,none:1,no:2},l=jobMsgs(id).map(m=>({m,x:people().find(p=>p.place===m.place),a:ansOf(m)})).filter(z=>z.x).sort((p,r)=>o[(p.a||{}).a||"none"]-o[(r.a||{}).a||"none"]||((p.a||{}).at||0)-((r.a||{}).at||0));
  const line=({m,x,a})=>{const k=(a||{}).a,rd=((row("hr:",x)||{}).jobAt||0)>=m.at;
    return `<div class="mini-row" style="flex-wrap:wrap"><div class="grow"><strong>${E(x.place)}さん</strong><div class="sub">${k==="yes"?`🙋 <b>できます</b>　${when(a.at)}`:k==="no"?`今回はむずかしい　${when(a.at)}`:rd?"見ました（返事待ち）":"まだ見ていません"}${m.js==="ask"?"　✅ お願いしました":""}</div></div>
      <div class="tools">${m.js!=="ask"&&k==="yes"?`<button class="btn primary" data-go="naiedit" data-arg="${E(m.id)}">お願いする</button>`:""}<button class="mini" data-go="hchat" data-arg="${E(x.id)}">連絡</button></div></div>`};
  return {title:"内職の募集",html:`<div class="njitem"><div class="row">${JST(b)}<span class="note">${when(b.at)}　${E(b.by)}さんが送信</span></div>${jdHtml(b)}</div>
    <div class="card"><strong>みなさんの返事</strong>${l.map(line).join("")}<span class="note">「お願いする」を押すと、内職進捗スケジュールに入れる画面が開きます。数量を変えて何人かに分けることもできます。</span></div>
    <button class="btn" id="hwend">${b.st==="締切"?"募集を再開する":"この募集を締め切る"}</button>`,
  after(){if(MISC.some(a=>pre("ha:",a)&&a.job===id&&a.at>((dmSeenRow(myEmail()).seen||{})["hwj:"+id]||0)))seen("hwj:"+id);
    q("#hwend").onclick=()=>{const c=MISC.find(x=>x.id===id);if(!c)return;const end=c.st!=="締切";c.st=end?"締切":"募集中";jobMsgs(id).forEach(m=>{if(m.js!=="ask")m.js=end?"end":"open"});save();render();toast(end?"締め切りました":"募集を再開しました")}}}}

/* ---------- 「お願いする」→ 内職進捗（index.html の naiedit） ---------- */
function prefill(id){const m=MISC.find(y=>y.id===id);if(!m||!m.jd)return null;const b=MISC.find(x=>x.id===m.job)||{},d=m.jd;
  return {place:m.place,item:d.item,qty:d.qty,work:d.work,inDate:d.inDate,due1:d.due,note:d.note,ord:b.ord}}
function asked(id,nj){const m=MISC.find(y=>y.id===id),x=m&&people().find(p=>p.place===nj.place);if(!m||!x)return;if(m.place===nj.place)m.js="ask";
  toPerson(x,`「${nj.item}」${nj.qty?" "+nj.qty:""}をお願いします。${nj.inDate?`\n材料の引取日：${day(nj.inDate)}`:""}${nj.due1?`\n納期：${nj.due1}`:""}\n内容は最初の画面の「お願いしている内職」で見られます。材料を引取に来ていただき、終わりましたら納品をお願いします。`).then(st=>toast(`${x.place}さんにお願いの連絡を送りました。${pushTxt(st)}`))}

/* ---------- 1対1の連絡（会社側・本人側で共通） ---------- */
function jobCard(m,worker){const a=(ansOf(m)||{}).a,st=m.js==="ask"?"✅ お願いすることになりました":m.js==="end"?"この募集は終わりました":"";
  return `<div class="njitem"><div class="row"><span class="chip njst s1">🙋 内職の募集</span>${a?`<span class="chip njpl">${a==="yes"?"できます":"今回はむずかしい"}</span>`:""}</div>${worker&&m.js==="open"&&!a?"<strong>この内職ができますか？</strong>":""}${jdHtml(m.jd||{})}
    ${st?`<strong>${st}</strong>`:worker?`<div class="btns"><button class="btn ${a==="no"?"":"primary"}" data-hwa="yes" data-m="${E(m.id)}" aria-pressed="${a==="yes"}">🙋 できます</button><button class="btn" data-hwa="no" data-m="${E(m.id)}" aria-pressed="${a==="no"}">今回はむずかしい</button></div>${a?'<span class="note">お返事を送りました。変えるときはもう一度押してください。</span>':""}`:a?"":'<span class="note">返事待ち</span>'}</div>`}
function answer(e){const b=e.target.closest("[data-hwa]");if(!b)return;const m=MISC.find(y=>y.id===b.dataset.m);if(!m||m.js!=="open")return;
  let a=ansOf(m);if(!a){a={id:"ha:"+m.id.slice(3),place:m.place,hm:m.id,job:m.job,name:"募集への返事"};MISC.push(a)}a.a=b.dataset.hwa;a.at=Date.now();save();setBadge();render();toast(a.a==="yes"?"「できます」と送りました。決まりましたら連絡します":"お返事を送りました")}
function vChat(id){const w=isWorker(),x=w?me():person(id);if(!x)return {title:"連絡",html:'<div class="empty">この方は登録されていません</div>'};
  const mine=w?"hw":"co",r=row("hr:",x)||{},DKEY="torihiki-dmdraft-hw-"+x.id;let ld="";
  const items=msgs(x).map(m=>{const d=new Date(m.at),dd=`${d.getMonth()+1}月${d.getDate()}日（${WD[d.getDay()]}）`,h=dd!==ld?`<div class="day">${dd}</div>`:"";ld=dd;const my=m.from===mine;
    return h+`<div class="bub ${my?"me":"you"}">${m.job?jobCard(m,w):`<div class="t">${E(m.text)}</div>`}<div class="m">${!w&&my&&Math.max(r.at||0,m.job?r.jobAt||0:0)>=m.at?"既読　":""}${!w&&my||w&&!my?E(m.by)+"　":""}${hhmm(m.at)}</div></div>`}).join("");
  return {title:w?"東洋ビジネスへの連絡":`${x.place}さん`,html:`${!w&&!(row("hs:",x)||{subs:[]}).subs.length?`<div class="note">${E(x.place)}さんはお知らせを受け取る設定がまだです。アプリを開いたときに表示されます。</div>`:""}
    <div class="chat" id="chat">${items||'<div class="note" style="text-align:center">まだ連絡はありません</div>'}</div>
    <form class="chatin" id="chatf"><textarea id="chatt" rows="1" placeholder="メッセージ">${E(localStorage.getItem(DKEY)||"")}</textarea><button class="btn primary" type="submit">送る</button></form>`,
  after(){if(w)wSeen("at");else if(news(myEmail(),x).length)seen("hw:"+x.id);
    const ta=q("#chatt"),fit=()=>{ta.style.height="auto";ta.style.height=Math.min(ta.scrollHeight,140)+"px"};fit();ta.oninput=()=>{fit();try{localStorage.setItem(DKEY,ta.value)}catch(e){}};
    window.scrollTo(0,document.body.scrollHeight);q("#chat").onclick=answer;
    q("#chatf").onsubmit=async e=>{e.preventDefault();const t=ta.value.trim();if(!t)return;try{localStorage.removeItem(DKEY)}catch(e){}ta.value="";
      if(w){newMsg(x,{from:"hw",text:t});save();render();return}
      const p=toPerson(x,t);render();const st=await p;if(st!=="ok")toast(pushTxt(st))}}}}

/* ---------- 本人の最初の画面 ---------- */
function vHome(){const x=me(),l=msgs(x),r=row("hr:",x)||{},op=l.filter(m=>m.job&&m.js==="open"),nj=njOpen().filter(y=>y.place===x.place),n=l.filter(m=>m.from==="co"&&!m.job&&m.at>(r.at||0)).length;
  const can="Notification" in window&&"serviceWorker" in navigator,on=pushReady();
  return {title:"東洋ビジネス 内職",html:`<div class="hello"><div class="hd">${E(x.place)}さま</div><div class="note">株式会社東洋ビジネスからの、内職の募集とご連絡です。</div></div>
    ${on?"":`<div class="card" style="border:2px solid var(--navy)"><strong>🔔 お知らせがオフです</strong><span class="note">${can?"オンにすると、募集や連絡が届いたときにスマホに出ます。押したあと「許可」を選んでください。":"iPhoneは、Safariの共有ボタン →「ホーム画面に追加」で入れたアプリから開くと、お知らせを受け取れます。"}</span>${can?'<button class="btn primary xl" data-pushon="1">お知らせを受け取る</button>':""}</div>`}
    ${op.length?op.slice().reverse().map(m=>jobCard(m,true)).join(""):'<div class="card"><span class="note">今、募集中の内職はありません。</span></div>'}
    <button type="button" class="dmrow" data-go="hchat"><span class="av">✉</span><span class="grow"><strong>東洋ビジネスへの連絡</strong><div class="sub">質問や相談はこちらから</div></span>${n?`<span class="dmn">${n}</span>`:""}</button>
    <h2>お願いしている内職（${nj.length}件）</h2>
    ${nj.length?nj.map(y=>`<div class="njitem"><div class="row"><span class="chip njst s${NJ_ST.indexOf(y.st)}">${y.st===NJ_ST[1]?"できあがり・納品待ち":"作業中"}</span></div>${jdHtml({item:y.item,qty:y.qty,work:y.work,inDate:y.inDate,due:[y.due1,y.due2,y.due3].filter(Boolean).join("、"),note:y.note})}${y.st===NJ_ST[0]?`<button class="btn primary" data-hwdone="${E(y.id)}">できあがりました（これから納品します）</button>`:""}</div>`).join(""):'<div class="card"><span class="note">今、お願いしている内職はありません。</span></div>'}
    <div class="foot"><span>アプリの版：${APP_VER}</span></div>`,
  after(){wSeen("jobAt");q("#view").onclick=e=>{answer(e);const d=e.target.closest("[data-hwdone]");if(!d)return;if(!d.dataset.ok){d.dataset.ok="1";d.textContent="もう一度押すと、できあがりを知らせます";return}
    const y=MISC.find(z=>z.id===d.dataset.hwdone);if(!y)return;y.st=NJ_ST[1];y.upd=Date.now();y.updBy=x.place;newMsg(x,{from:"hw",text:`「${y.item}」${y.qty?" "+y.qty:""}ができあがりました。これから納品します。`});save();render();toast("できあがりを知らせました")}}}}

return {views:{hw:vHw,hwnew:vNew,hwjob:vJob,hchat:vChat,hhome:vHome},WVIEWS:["hhome","hchat"],GROUP,BOSS,people,isHome,isWorker,me,unread,badge,talkHtml,inboxHtml,prefill,asked,
  chatSid:()=>{const c=stack[stack.length-1]||{};const x=c.view==="hchat"&&!EXTV()&&person(c.arg);return x?x.sid:""}};
})();
