// Cloud mode: sign in with a Google account (OAuth 2.0 redirect, no popup: popups never come back
// in an iPhone home-screen app)
// and keep the shared company list in one Google Spreadsheet through the Sheets API.
// One row per company: A = company id, B = name (for people looking at the sheet), C = JSON.
// A row with id "meta:deleted" holds the ids that were deleted, so other devices do not bring them back.
// A person whose Google account is suspended, or who is removed from the sheet's sharing,
// can no longer read or write the data.
(function () {
  const C = window.TORIHIKI_CONFIG || {};
  const enabled = !!(C.clientId && C.spreadsheetId);
  const SCOPE = "https://www.googleapis.com/auth/spreadsheets openid email profile";
  const SAPI = sid => "https://sheets.googleapis.com/v4/spreadsheets/" + encodeURIComponent(sid || "");
  const API = SAPI(C.spreadsheetId);
  // 外部の施設（B型など）用：内職の行だけを入れる別のスプレッドシート。本体のシートは施設の方には共有しない。
  // 本体のシートの行 "ext:<依頼先>" = {place, sid}。その依頼先の内職 nj:… と FAXの備考 njn:<依頼先> はそのシートに入れる。
  // 施設の方は ?ext=<シートID> のリンクで開く（本体のシートが読めないとき「内職だけの画面」になる）。
  const EXTK = "torihiki-ext-v1";
  try { const q = new URLSearchParams(location.search).get("ext"); if (q && /^[\w-]{20,}$/.test(q)) { localStorage.setItem(EXTK, q); history.replaceState(null, "", location.pathname + location.hash); } } catch (e) {}
  let mode = "main", extSid = "", extPlace = "", extOk = {}; // extOk: sid -> 読めた（読めないシートの行は本体に入れる）
  const TAB = C.sheetName || "取引先";
  const TOK = "torihiki-gtoken-v1", STATE = "torihiki-gstate-v1", PEND = "torihiki-gpending-v1";
  // HINT = the account used last time (kept after the 1-hour token runs out), SILENT = when a no-tap sign-in was last tried
  const HINT = "torihiki-ghint-v1", SILENT = "torihiki-gsilent-v1";
  const getHint = () => { try { return localStorage.getItem(HINT) || (JSON.parse(localStorage.getItem(TOK) || "null") || {}).hint || ""; } catch (e) { return ""; } };
  const REDIRECT = location.origin + location.pathname;
  let tok = null, user = { name: "", email: "" }, authError = "";
  let lastJson = {};    // id -> JSON as last read from / written to the sheet (to know what this device changed)
  let timer = null, pending = null, handlers = {};
  // Unsent edits are kept on the device until the sheet has them, so closing the app, an app update
  // or a run-out login right after deleting something does not lose the change.
  function keepPending() { try { if (pending) localStorage.setItem(PEND, JSON.stringify({ job: pending, last: lastJson })); else localStorage.removeItem(PEND); } catch (e) {} }

  function loadTok() { try { const t = JSON.parse(localStorage.getItem(TOK) || "null"); if (t && t.exp > Date.now() + 60000) return t; } catch (e) {} return null; }
  function storeTok(t) { tok = t; try { localStorage.setItem(TOK, JSON.stringify(t)); if (t.hint) localStorage.setItem(HINT, t.hint); } catch (e) {} }
  function clearTok() { tok = null; try { localStorage.removeItem(TOK); } catch (e) {} }
  const valid = () => tok && tok.exp > Date.now() + 60000;

  // Leaves the page for Google's sign-in screen; Google sends the browser back here with
  // #access_token=... in the address, which takeRedirect() reads when the app starts again.
  // silent = prompt=none: Google sends the browser straight back with a new token, with no screen and no tap,
  // as long as the person is still signed in to Google on this phone and the app is still allowed.
  function login(silent) {
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { localStorage.setItem(STATE, state); if (silent) localStorage.setItem(SILENT, String(Date.now())); } catch (e) {}
    const hint = (tok && tok.hint) || getHint();
    const q = new URLSearchParams({ client_id: C.clientId, redirect_uri: REDIRECT, response_type: "token", scope: SCOPE, include_granted_scopes: "true", state });
    if (hint) q.set("login_hint", hint);
    if (silent) q.set("prompt", "none"); else if (!hint) q.set("prompt", "select_account");
    if (C.allowedDomain) q.set("hd", C.allowedDomain);
    location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + q.toString());
    return new Promise(() => {}); // the page is leaving
  }
  function takeRedirect() {
    if (!location.hash || !/access_token=|error=/.test(location.hash)) return;
    const h = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname + location.search);
    let want = ""; try { want = localStorage.getItem(STATE) || ""; localStorage.removeItem(STATE); } catch (e) {}
    if (h.get("error")) {
      // a no-tap try that Google could not answer silently: just show the sign-in button, no error message
      if (/login_required|interaction_required|consent_required|account_selection_required/.test(h.get("error"))) return;
      authError = "ログインできませんでした（" + h.get("error") + "）"; return;
    }
    if (!want || h.get("state") !== want) { authError = "ログインをやり直してください"; return; }
    storeTok({ access: h.get("access_token"), exp: Date.now() + (Number(h.get("expires_in")) || 3600) * 1000, hint: getHint() });
    try { localStorage.removeItem(SILENT); } catch (e) {}
  }

  // try the no-tap sign-in at most once a minute (if Google says no, the button is shown instead of looping)
  function canSilent() { let last = 0; try { last = Number(localStorage.getItem(SILENT) || 0); } catch (e) {} return !!getHint() && Date.now() - last > 60000; }
  const fresh = (ms) => tok && tok.exp > Date.now() + ms;

  async function call(url, opt = {}) {
    if (!valid()) { const e = new Error("login"); e.needLogin = true; throw e; }
    const r = await fetch(url, { ...opt, headers: { Authorization: "Bearer " + tok.access, "Content-Type": "application/json", ...(opt.headers || {}) } });
    // 読み書きが続いてGoogleの1分あたりの上限に当たったら、少し待ってやり直す（シートが人数分あるため）
    if (r.status === 429 && (opt.tries || 0) < 3) { await new Promise(ok => setTimeout(ok, [4000, 12000, 30000][opt.tries || 0])); return call(url, { ...opt, tries: (opt.tries || 0) + 1 }); }
    if (r.status === 401) { clearTok(); const e = new Error("login"); e.needLogin = true; throw e; }
    if (!r.ok) { const e = new Error("Google " + r.status + " " + (await r.text()).slice(0, 300)); e.status = r.status; throw e; }
    return r.json();
  }

  async function whoami() {
    const u = await call("https://www.googleapis.com/oauth2/v3/userinfo");
    user = { name: u.name || u.email, email: u.email || "" };
    if (C.allowedDomain && !(u.email || "").toLowerCase().endsWith("@" + C.allowedDomain.toLowerCase())) {
      clearTok(); throw new Error("会社のGoogleアカウント（@" + C.allowedDomain + "）でログインしてください");
    }
    if (tok) storeTok({ ...tok, hint: user.email });
  }

  async function ensureTab(sid) {
    const A = SAPI(sid || C.spreadsheetId);
    const meta = await call(A + "?fields=sheets.properties.title");
    if ((meta.sheets || []).some(s => s.properties.title === TAB)) return;
    await call(A + ":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: TAB } } }] }) });
  }
  const rangeIn = (sid, r) => SAPI(sid) + "/values/" + encodeURIComponent("'" + TAB + "'!" + r);
  const range = r => rangeIn(C.spreadsheetId, r);
  const PTAB = "写真"; let ptabOk = false;
  const prange = r => API + "/values/" + encodeURIComponent("'" + PTAB + "'!" + r);
  async function ensurePTab() { if (ptabOk) return;
    const meta = await call(API + "?fields=sheets.properties.title");
    if (!(meta.sheets || []).some(s => s.properties.title === PTAB))
      await call(API + ":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: PTAB } } }] }) });
    ptabOk = true; }

  // 1マスは5万字まで：長いデータ（作業伝票の表など）は45,000字ずつC列から右（Zまで）に分けて入れる
  const LASTCOL = "Z", CHUNK = 45000, WIDTH = 26;
  const cells = j => { const c = []; for (let i = 0; i < j.length; i += CHUNK) c.push(j.slice(i, i + CHUNK)); return c; };
  async function readRows(sid) {
    const v = await call(rangeIn(sid || C.spreadsheetId, "A2:" + LASTCOL));
    const map = {}; let deleted = [];
    for (const row of v.values || []) {
      const id = row[0]; let d = row.slice(2).join(""); if (!id || !d) continue; // 長いデータはC列から右へ分けて入れてある
      try { JSON.parse(d); } catch (e) { d = row[2] || ""; try { JSON.parse(d); } catch (e2) { continue; } } // 右の列に別の書き込みがあってもC列だけで読む
      try { if (id === "meta:deleted") deleted = JSON.parse(d) || []; else map[id] = d; } catch (e) { /* skip a broken row */ }
    }
    return { map, deleted, rows: (v.values || []).length + 1 };
  }

  // どのシートに入れる行か：外部の施設あての内職（とその施設のFAX備考）は施設のシート、ほかは本体
  const MAIN = () => C.spreadsheetId;
  // 取引先（会社）の行＝IDに「:」が無い行（c001・g04 など）。予定・案件・連絡などは「sch:」「ord:」…で始まる
  const isCo = id => !String(id).includes(":");
  const coCount = map => Object.keys(map).filter(isCo).length;
  // bo:（募集のまとめ）は本体だけ。hm: 連絡・募集／ha: 返事／hr: 既読／hs: お知らせの端末 は、その人のシートに入れる
  const extOf = id => /^(nj|njn|ext|hm|ha|hr|hs):/.test(String(id));
  function extMapOf(rows) { const m = {}; if (mode === "ext") { if (extPlace) m[extPlace] = extSid; return m; }
    for (const p of rows) if (String(p.id).startsWith("ext:") && p.place && p.sid && extOk[p.sid] !== false) m[p.place] = p.sid; return m; }
  function sidOf(p, m) { const id = String(p.id);
    if (mode === "ext") return extOf(id) ? extSid : null; // 施設の端末からは内職の行だけ（ほかの行はどこにも書かない）
    if (/^(nj|hm|ha|hr|hs):/.test(id) && m[p.place]) return m[p.place];
    if (id.startsWith("njn:") && m[id.slice(4)]) return m[id.slice(4)];
    return MAIN(); }
  // 施設・一般内職のシートは人数分あるので、読んだ内容を少しの間とっておく（Googleの読み取り回数の上限対策）
  const extCache = {}, EXT_TTL = 60000;
  async function readExt(sid, need) {
    const c = extCache[sid]; if (c && !need && Date.now() - c.t < EXT_TTL) return c.r;
    try { const r = await readRows(sid); extOk[sid] = true; extCache[sid] = { r, t: Date.now() }; return r; }
    catch (e) {
      if (e.needLogin) throw e;
      if (e.status === 403 || e.status === 404) { extOk[sid] = false; delete extCache[sid]; console.error(e); return null; } // 共有されていない
      if (need) throw e; // 一時的に読めない：書くのはやめて、あとでやり直す
      console.error(e); return c ? c.r : null; }
  }
  // 本体＋施設のシートを読んで1つにまとめる（施設のシートが読めないときは本体の分だけ）
  // need(sid, とってある内容) が true のシートは必ず読み直す
  async function readAll(need) {
    if (mode === "ext") { const r = await readRows(extSid); for (const j of Object.values(r.map)) { try { const p = JSON.parse(j); if (String(p.id).startsWith("ext:")) extPlace = p.place || extPlace; } catch (e) {} } return { map: r.map, deleted: r.deleted, parts: { [extSid]: r } }; }
    const main = await readRows(MAIN()); const map = { ...main.map }; let deleted = [...main.deleted]; const parts = { [MAIN()]: main };
    const ex = [], placeOf = {}; for (const j of Object.values(main.map)) { let p; try { p = JSON.parse(j); } catch (e) { continue; } if (String(p.id).startsWith("ext:") && p.sid) { ex.push(p.sid); placeOf[p.sid] = p.place; } }
    const got = await Promise.all(ex.map(sid => readExt(sid, need && need(sid, (extCache[sid] || {}).r))));
    ex.forEach((sid, i) => { const r = got[i]; if (!r) return; parts[sid] = r;
      // 社外の人も書けるシートなので、その依頼先の内職・連絡の行だけを受け取る（会社のほかのデータは上書きさせない）
      for (const [id, j] of Object.entries(r.map)) { if (!/^(nj|njn|hm|ha|hr|hs):[^<>"'&]*$/.test(id)) continue;
        try { const p = JSON.parse(j); if (p.id !== id || (id.startsWith("njn:") ? id.slice(4) : p.place) !== placeOf[sid]) continue; } catch (e) { continue; }
        map[id] = j; }
      deleted = deleted.concat(r.deleted.filter(id => /^(nj|njn|hm|ha|hr|hs):/.test(id))); });
    return { map, deleted: [...new Set(deleted)], parts };
  }
  async function writeRows(sid, out, deleted, had) {
    const pad = r => { while (r.length < WIDTH) r.push(""); return r; }; // 前に長かった行の右の残りも消す
    const rows = [pad(["ID", "会社名", "データ（アプリが使います。直接編集しないでください）"])];
    for (const [id, j] of Object.entries(out)) { let n = ""; try { n = JSON.parse(j).name || ""; } catch (e) {} rows.push(pad([id, n, ...cells(j)])); }
    rows.push(pad(["meta:deleted", "（削除した会社）", ...cells(JSON.stringify(deleted))]));
    // 先に上から書き、成功してから下の余った行だけ消す（途中で失敗してもシートが空にならない）
    await call(rangeIn(sid, "A1") + "?valueInputOption=RAW", { method: "PUT", body: JSON.stringify({ values: rows }) });
    if (had && rows.length >= had) return; // 前より行が減っていなければ、消す行は無い
    await call(rangeIn(sid, "A" + (rows.length + 1) + ":" + LASTCOL) + ":clear", { method: "POST", body: "{}" });
  }

  // Merge with what is on the sheet now, so one device does not wipe out another device's edits:
  // companies this device changed win; everything else is taken from the sheet.
  async function flush() {
    const job = pending; pending = null; if (!job) return;
    handlers.onStatus && handlers.onStatus("saving");
    try {
      const byId = {}; for (const p of job.companies) byId[p.id] = p;
      // この端末の変更が関係する施設・一般内職のシートだけ読み直す
      const need = (sid, c) => { if (!c) return false; const m0 = extMapOf(job.companies);
        return Object.keys(c.map).some(id => job.deleted.includes(id) || (byId[id] && sidOf(byId[id], m0) !== sid)) || job.companies.some(p => (sidOf(p, m0) === sid || (p.sid === sid && String(p.id).startsWith("ext:"))) && (!(p.id in c.map) || lastJson[p.id] !== JSON.stringify(p))); };
      const all = await readAll(need);
      const deleted = [...new Set([...all.deleted, ...job.deleted])];
      const m = extMapOf(mode === "ext" ? [] : job.companies);
      const inOther = (id, sid) => Object.entries(all.parts).some(([k, x]) => k !== MAIN() && k !== sid && sids.includes(k) && id in x.map);
      // 施設のシートを先に、本体を最後に書く
      const sids = [...new Set(Object.values(m))]; if (mode !== "ext") sids.push(MAIN());
      const allOut = {}; let big = 0;
      for (const sid of sids) {
        const isMain = sid === MAIN();
        if (!all.parts[sid] && !isMain && extOk[sid] !== true) { // まだ読めていないシートには書かない（変更があるときはあとでやり直す）
          const mine = job.companies.filter(p => sidOf(p, m) === sid);
          if (mine.some(p => lastJson[p.id] !== JSON.stringify(p))) throw new Error("ext sheet not read");
          for (const p of mine) allOut[p.id] = JSON.stringify(p); continue; }
        const remote = all.parts[sid] || { map: {}, deleted: [] };
        let out = {};
        for (const [id, j] of Object.entries(remote.map)) { const p = byId[id]; if (p && sidOf(p, m) !== sid) continue; out[id] = j; } // 別のシートへ移った行
        if (isMain) { // シートが空（ほぼ空）に見えるときは、この端末が前に読んだ内容を土台にする（消えた行を書き戻す）
          const lastMain = {}; for (const [id, j] of Object.entries(lastJson)) { const p = byId[id]; if (!p || sidOf(p, m) === sid) lastMain[id] = j; }
          if (Object.keys(remote.map).length < 5 && Object.keys(lastMain).length >= 5) out = { ...lastMain, ...out }; }
        // シートの取引先が（ほぼ）消えているとき：この端末が持っている取引先を書き戻す（予定や案件の行が残っていても）
        if (isMain && coCount(remote.map) < 5) { const back = {};
          for (const [id, j] of Object.entries(lastJson)) if (isCo(id)) back[id] = j;
          for (const p of job.companies) if (isCo(p.id)) back[p.id] = JSON.stringify(p);
          if (Object.keys(back).length >= 5) for (const [id, j] of Object.entries(back)) if (!(id in out)) out[id] = j; }
        for (const p of job.companies) { if (sidOf(p, m) !== sid) continue; const j = JSON.stringify(p);
          // 変えた行／このシートにまだ無い内職の行（依頼先を変えた・施設のシートを作った直後）
          if (lastJson[p.id] !== j || (mode !== "ext" && !(p.id in remote.map) && extOf(p.id) && !inOther(p.id, sid))) out[p.id] = j; }
        if (!isMain) for (const p of job.companies) if (String(p.id).startsWith("ext:") && p.sid === sid) out[p.id] = JSON.stringify(p); // 施設のシートにも自分の依頼先を書いておく
        for (const id of deleted) delete out[id];
        // 長すぎる行（Zまでに入りきらない）は書かない（シートにある前の内容を残す）
        for (const id of Object.keys(out)) if (out[id].length > CHUNK * (WIDTH - 2)) { big++; if (remote.map[id]) out[id] = remote.map[id]; else delete out[id]; }
        // 施設・一般内職のシート：消した行の記録はそのシートにあった分だけ（ほかの人の名前が混ざらないように）。変わっていなければ書かない
        if (isMain) await writeRows(sid, out, deleted);
        else { const del = [...new Set([...remote.deleted, ...deleted.filter(id => id in remote.map)])], ids = Object.keys(out);
          if (del.length !== remote.deleted.length || ids.length !== Object.keys(remote.map).length || ids.some(id => out[id] !== remote.map[id])) {
            await writeRows(sid, out, del, remote.rows);
            extCache[sid] = { r: { map: { ...out }, deleted: del, rows: ids.length + 2 }, t: Date.now() }; } }
        Object.assign(allOut, out);
      }
      if (big) handlers.onError && handlers.onError(new Error("大きすぎて保存できない案件がありました（作業伝票の表が大きすぎます）"));
      lastJson = allOut;
      keepPending();
      handlers.onStatus && handlers.onStatus("saved");
      // a newer edit is waiting: do not put the older sheet state back on screen over it
      if (!pending) handlers.onSynced && handlers.onSynced(Object.values(allOut).map(j => JSON.parse(j)), deleted);
    } catch (e) {
      if (e.needLogin) { pending = pending || job; keepPending(); handlers.onNeedLogin && handlers.onNeedLogin(); return; }
      pending = pending || job; keepPending(); handlers.onStatus && handlers.onStatus("error"); handlers.onError && handlers.onError(e);
    }
  }

  async function load() {
    await whoami();
    let sid = ""; try { sid = localStorage.getItem(EXTK) || ""; } catch (e) {}
    try { await ensureTab(); mode = "main"; }
    catch (e) {
      // 本体のシートが読めない：施設のリンクで開いた人なら、内職のシートだけを使う
      if (e.needLogin || !sid || !(e.status === 403 || e.status === 404)) { if (!e.needLogin && (e.status === 403 || e.status === 404)) throw new Error("このGoogleアカウント（" + user.email + "）には見る権限がありません。管理者に連絡してください"); throw e; }
      mode = "ext"; extSid = sid;
      try { await ensureTab(sid); } catch (e2) { if (e2.status === 403 || e2.status === 404) throw new Error("このGoogleアカウント（" + user.email + "）には見る権限がありません。東洋ビジネスに連絡してください"); throw e2; }
    }
    const { map, deleted } = await readAll();
    lastJson = { ...map };
    const companies = Object.values(map).map(j => JSON.parse(j));
    return { companies: companies.length ? companies : null, deleted };
  }

  window.Cloud = {
    enabled,
    get user() { return window.TORIHIKI_NAME || user.name || user.email; }, // 呼び名があればそちら
    get email() { return user.email; },
    // Re-read the sheet (when the app comes back to the front), unless an edit of ours is still waiting.
    // fresh = 今見ている一般内職の方のシートID（それだけは必ず読み直す）
    async pull(fresh) {
      if (!enabled || !valid() || pending) return false;
      const { map, deleted } = await readAll(sid => sid === fresh);
      if (pending) return false;
      if (mode === "ext") { lastJson = { ...map }; handlers.onSynced && handlers.onSynced(Object.values(map).map(j => JSON.parse(j)), deleted); return true; }
      if (Object.keys(map).length < 5 && Object.keys(lastJson).length >= 5) return false; // シートが空に見えるときは画面を消さない
      if (coCount(map) < 5 && coCount(lastJson) >= 5) return false; // 取引先だけ消えて見えるときも画面を消さない
      lastJson = { ...map };
      handlers.onSynced && handlers.onSynced(Object.values(map).map(j => JSON.parse(j)), deleted);
      return true;
    },
    get signedIn() { return valid(); },
    // 施設の方の「内職だけ」の画面のとき、その依頼先の名前（社内の人は ""）
    get extPlace() { return mode === "ext" ? (extPlace || "（施設）") : ""; },
    get extSid() { return mode === "ext" ? extSid : ""; },
    get extAsk() { try { return !!localStorage.getItem(EXTK); } catch (e) { return false; } }, // 専用リンクで開いた端末
    setExt(sid) { try { localStorage.setItem(EXTK, sid); } catch (e) {} },
    // 施設用のスプレッドシートを作る（共有は作った人がGoogleスプレッドシートの「共有」で施設の方のGmailに）
    async createExt(place, title) {
      const r = await call("https://sheets.googleapis.com/v4/spreadsheets", { method: "POST", body: JSON.stringify({ properties: { title: title || "東洋ビジネス 内職進捗（" + place + "）" }, sheets: [{ properties: { title: TAB } }] }) });
      extOk[r.spreadsheetId] = true; return { sid: r.spreadsheetId, url: r.spreadsheetUrl };
    },
    // Returns {companies, deleted} when a saved login is still valid, or null when a tap on
    // "Googleでログイン" is needed first (then call loginAndLoad from that tap).
    async start(h = {}) {
      handlers = h; takeRedirect(); tok = loadTok();
      // token gone or about to run out: get a new one without a tap (the page goes to Google and straight back)
      if (!fresh(10 * 60000) && !authError && canSilent()) return login(true);
      if (!tok) { if (authError) throw new Error(authError); return null; }
      let r;
      try { r = await load(); } catch (e) { if (e.needLogin) return null; throw e; }
      // edits made before the hourly login ran out: send them now, against what this device had read then
      let p = null; try { p = JSON.parse(localStorage.getItem(PEND) || "null"); } catch (e) {}
      if (p && p.job) {
        // show the unsent changes right away (deleted ones stay deleted), then send them
        const del = new Set([...(r.deleted || []), ...(p.job.deleted || [])]);
        const mine = {}; for (const c of p.job.companies || []) if ((p.last || {})[c.id] !== JSON.stringify(c)) mine[c.id] = c;
        const byId = {}; for (const c of r.companies || []) byId[c.id] = c;
        Object.assign(byId, mine); for (const id of del) delete byId[id];
        r = { companies: Object.values(byId), deleted: [...del] };
        lastJson = { ...lastJson, ...p.last }; pending = p.job; setTimeout(flush, 0);
      }
      return r;
    },
    async loginAndLoad() { await login(); return load(); },
    // After the hourly login expired during use: call from a tap, then pending edits are sent.
    async relogin() {
      keepPending();
      return login(canSilent());
    },
    // Called when the app comes back to the front: if the 1-hour token is (nearly) used up, renew it now,
    // without a tap, before the person starts working. Returns true when the page is leaving for that.
    renewIfNeeded() {
      try { const t = JSON.parse(localStorage.getItem(TOK) || "null"); if (t && t.access) tok = t; } catch (e) {} // another tab may have renewed it
      if (!enabled || fresh(10 * 60000) || !canSilent()) return false;
      keepPending(); login(true); return true;
    },
    // Send waiting edits now (before telling someone to look at them).
    async flushNow() { clearTimeout(timer); await flush(); },
    // 写真（届いた品など）。画像は大きいので会社データとは別のタブ「写真」に1枚1行で置く：
    // A=写真ID, B=案件ID, C=工程名, D=日時, E=入れた人, F以降=画像(JPEGのdata URL)を45,000文字ずつ
    async photoList() { await ensurePTab(); const v = await call(prange("A2:E"));
      return (v.values || []).map((r, i) => ({ id: r[0], ord: r[1], item: r[2], at: r[3], by: r[4], row: i + 2 })).filter(x => x.id); },
    async photoAdd(ord, item, data) { await ensurePTab();
      const id = "ph:" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ch = [];
      for (let i = 0; i < data.length; i += 45000) ch.push(data.slice(i, i + 45000));
      await call(prange("A1") + ":append?valueInputOption=RAW&insertDataOption=INSERT_ROWS", { method: "POST", body: JSON.stringify({ values: [[id, ord, item, new Date().toISOString(), this.user || "", ...ch]] }) });
      return id; },
    async photoGet(p) { // p = photoList() の1件（row で直接読む。行がずれていたら探し直す）
      let r = ((await call(prange("A" + p.row + ":AZ" + p.row))).values || [])[0] || [];
      if (r[0] !== p.id) { const x = (await this.photoList()).find(y => y.id === p.id); if (!x) return ""; r = ((await call(prange("A" + x.row + ":AZ" + x.row))).values || [])[0] || []; }
      return r.slice(5).join(""); },
    async photoDel(id) { const x = (await this.photoList()).find(p => p.id === id); if (!x) return;
      await call(prange("A" + x.row + ":AZ" + x.row) + ":clear", { method: "POST", body: "{}" }); },
    // Debounced: several edits in a row are sent once.
    save(companies, deleted) {
      if (!enabled) return;
      pending = { companies: JSON.parse(JSON.stringify(companies)), deleted: [...deleted] };
      keepPending();
      clearTimeout(timer); timer = setTimeout(flush, 800);
    },
    logout() {
      const t = tok && tok.access; clearTok();
      const done = () => location.reload();
      if (t) fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(t), { method: "POST" }).then(done, done); else done();
    }
  };
})();
