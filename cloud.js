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
  const API = "https://sheets.googleapis.com/v4/spreadsheets/" + encodeURIComponent(C.spreadsheetId || "");
  const TAB = C.sheetName || "取引先";
  const TOK = "torihiki-gtoken-v1", STATE = "torihiki-gstate-v1", PEND = "torihiki-gpending-v1";
  const REDIRECT = location.origin + location.pathname;
  let tok = null, user = { name: "", email: "" }, authError = "";
  let lastJson = {};    // id -> JSON as last read from / written to the sheet (to know what this device changed)
  let timer = null, pending = null, handlers = {};
  // Unsent edits are kept on the device until the sheet has them, so closing the app, an app update
  // or a run-out login right after deleting something does not lose the change.
  function keepPending() { try { if (pending) localStorage.setItem(PEND, JSON.stringify({ job: pending, last: lastJson })); else localStorage.removeItem(PEND); } catch (e) {} }

  function loadTok() { try { const t = JSON.parse(localStorage.getItem(TOK) || "null"); if (t && t.exp > Date.now() + 60000) return t; } catch (e) {} return null; }
  function storeTok(t) { tok = t; try { localStorage.setItem(TOK, JSON.stringify(t)); } catch (e) {} }
  function clearTok() { tok = null; try { localStorage.removeItem(TOK); } catch (e) {} }
  const valid = () => tok && tok.exp > Date.now() + 60000;

  // Leaves the page for Google's sign-in screen; Google sends the browser back here with
  // #access_token=... in the address, which takeRedirect() reads when the app starts again.
  function login() {
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { localStorage.setItem(STATE, state); } catch (e) {}
    const hint = (tok && tok.hint) || (loadTok() || {}).hint || "";
    const q = new URLSearchParams({ client_id: C.clientId, redirect_uri: REDIRECT, response_type: "token", scope: SCOPE, include_granted_scopes: "true", state });
    if (hint) q.set("login_hint", hint); else q.set("prompt", "select_account");
    if (C.allowedDomain) q.set("hd", C.allowedDomain);
    location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + q.toString());
    return new Promise(() => {}); // the page is leaving
  }
  function takeRedirect() {
    if (!location.hash || !/access_token=|error=/.test(location.hash)) return;
    const h = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname + location.search);
    let want = ""; try { want = localStorage.getItem(STATE) || ""; localStorage.removeItem(STATE); } catch (e) {}
    if (h.get("error")) { authError = "ログインできませんでした（" + h.get("error") + "）"; return; }
    if (!want || h.get("state") !== want) { authError = "ログインをやり直してください"; return; }
    storeTok({ access: h.get("access_token"), exp: Date.now() + (Number(h.get("expires_in")) || 3600) * 1000, hint: (loadTok() || {}).hint || "" });
  }

  async function call(url, opt = {}) {
    if (!valid()) { const e = new Error("login"); e.needLogin = true; throw e; }
    const r = await fetch(url, { ...opt, headers: { Authorization: "Bearer " + tok.access, "Content-Type": "application/json", ...(opt.headers || {}) } });
    if (r.status === 401) { clearTok(); const e = new Error("login"); e.needLogin = true; throw e; }
    if (!r.ok) throw new Error("Google " + r.status + " " + (await r.text()).slice(0, 300));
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

  async function ensureTab() {
    const meta = await call(API + "?fields=sheets.properties.title");
    if ((meta.sheets || []).some(s => s.properties.title === TAB)) return;
    await call(API + ":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: TAB } } }] }) });
  }
  const range = r => API + "/values/" + encodeURIComponent("'" + TAB + "'!" + r);

  async function readRows() {
    const v = await call(range("A2:C"));
    const map = {}; let deleted = [];
    for (const row of v.values || []) {
      const id = row[0], d = row[2]; if (!id || !d) continue;
      try { if (id === "meta:deleted") deleted = JSON.parse(d) || []; else map[id] = d; } catch (e) { /* skip a broken row */ }
    }
    return { map, deleted };
  }

  // Merge with what is on the sheet now, so one device does not wipe out another device's edits:
  // companies this device changed win; everything else is taken from the sheet.
  async function flush() {
    const job = pending; pending = null; if (!job) return;
    handlers.onStatus && handlers.onStatus("saving");
    try {
      const remote = await readRows();
      const deleted = [...new Set([...remote.deleted, ...job.deleted])];
      const out = { ...remote.map };
      for (const p of job.companies) { const j = JSON.stringify(p); if (lastJson[p.id] !== j) out[p.id] = j; }
      for (const id of deleted) delete out[id];
      const rows = [["ID", "会社名", "データ（アプリが使います。直接編集しないでください）"]];
      for (const [id, j] of Object.entries(out)) { let n = ""; try { n = JSON.parse(j).name || ""; } catch (e) {} rows.push([id, n, j]); }
      rows.push(["meta:deleted", "（削除した会社）", JSON.stringify(deleted)]);
      await call(range("A:C") + ":clear", { method: "POST", body: "{}" });
      await call(range("A1") + "?valueInputOption=RAW", { method: "PUT", body: JSON.stringify({ values: rows }) });
      lastJson = out;
      keepPending();
      handlers.onStatus && handlers.onStatus("saved");
      // a newer edit is waiting: do not put the older sheet state back on screen over it
      if (!pending) handlers.onSynced && handlers.onSynced(Object.values(out).map(j => JSON.parse(j)), deleted);
    } catch (e) {
      if (e.needLogin) { pending = pending || job; keepPending(); handlers.onNeedLogin && handlers.onNeedLogin(); return; }
      pending = pending || job; keepPending(); handlers.onStatus && handlers.onStatus("error"); handlers.onError && handlers.onError(e);
    }
  }

  async function load() {
    await whoami();
    await ensureTab();
    const { map, deleted } = await readRows();
    lastJson = { ...map };
    const companies = Object.values(map).map(j => JSON.parse(j));
    return { companies: companies.length ? companies : null, deleted };
  }

  window.Cloud = {
    enabled,
    get user() { return user.name || user.email; },
    get email() { return user.email; },
    // Re-read the sheet (when the app comes back to the front), unless an edit of ours is still waiting.
    async pull() {
      if (!enabled || !valid() || pending) return false;
      const { map, deleted } = await readRows();
      if (pending) return false;
      lastJson = { ...map };
      handlers.onSynced && handlers.onSynced(Object.values(map).map(j => JSON.parse(j)), deleted);
      return true;
    },
    get signedIn() { return valid(); },
    // Returns {companies, deleted} when a saved login is still valid, or null when a tap on
    // "Googleでログイン" is needed first (then call loginAndLoad from that tap).
    async start(h = {}) {
      handlers = h; takeRedirect(); tok = loadTok();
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
      return login();
    },
    // Send waiting edits now (before telling someone to look at them).
    async flushNow() { clearTimeout(timer); await flush(); },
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
