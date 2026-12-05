// Cloud mode: sign in with the company Google account (Google Identity Services)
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
  const TOK = "torihiki-gtoken-v1";
  let client = null, tok = null, user = { name: "", email: "" };
  let lastJson = {};    // id -> JSON as last read from / written to the sheet (to know what this device changed)
  let timer = null, pending = null, handlers = {};

  function loadTok() { try { const t = JSON.parse(localStorage.getItem(TOK) || "null"); if (t && t.exp > Date.now() + 60000) return t; } catch (e) {} return null; }
  function storeTok(t) { tok = t; try { localStorage.setItem(TOK, JSON.stringify(t)); } catch (e) {} }
  function clearTok() { tok = null; try { localStorage.removeItem(TOK); } catch (e) {} }
  const valid = () => tok && tok.exp > Date.now() + 60000;

  function initClient() {
    if (client) return;
    if (!(window.google && google.accounts && google.accounts.oauth2)) throw new Error("Googleのログイン部品を読み込めませんでした（電波を確認してください）");
    client = google.accounts.oauth2.initTokenClient({ client_id: C.clientId, scope: SCOPE, callback: () => {} });
  }
  // Must be called from a tap (the browser only allows the Google window after a user action).
  function login() {
    initClient();
    return new Promise((resolve, reject) => {
      client.callback = r => {
        if (r.error) return reject(new Error("ログインできませんでした: " + r.error));
        storeTok({ access: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000, hint: user.email || (tok && tok.hint) || "" });
        resolve();
      };
      client.error_callback = e => reject(new Error("ログインが中断されました" + (e && e.type ? " (" + e.type + ")" : "")));
      const hint = (tok && tok.hint) || (loadTok() || {}).hint || "";
      client.requestAccessToken({ prompt: hint ? "" : "select_account", login_hint: hint || undefined, hd: C.allowedDomain || undefined });
    });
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
      handlers.onStatus && handlers.onStatus("saved");
      handlers.onSynced && handlers.onSynced(Object.values(out).map(j => JSON.parse(j)), deleted);
    } catch (e) {
      if (e.needLogin) { pending = pending || job; handlers.onNeedLogin && handlers.onNeedLogin(); return; }
      pending = pending || job; handlers.onStatus && handlers.onStatus("error"); handlers.onError && handlers.onError(e);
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
    get signedIn() { return valid(); },
    // Returns {companies, deleted} when a saved login is still valid, or null when a tap on
    // "Googleでログイン" is needed first (then call loginAndLoad from that tap).
    async start(h = {}) {
      handlers = h; tok = loadTok();
      if (!tok) return null;
      try { return await load(); } catch (e) { if (e.needLogin) return null; throw e; }
    },
    async loginAndLoad() { await login(); return load(); },
    // After the hourly login expired during use: call from a tap, then pending edits are sent.
    async relogin() { await login(); if (pending) await flush(); },
    // Debounced: several edits in a row are sent once.
    save(companies, deleted) {
      if (!enabled) return;
      pending = { companies: JSON.parse(JSON.stringify(companies)), deleted: [...deleted] };
      clearTimeout(timer); timer = setTimeout(flush, 800);
    },
    logout() {
      if (tok && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(tok.access, () => {});
      clearTok(); location.reload();
    }
  };
})();
