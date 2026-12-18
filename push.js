// お知らせ（Web Push）。
// The sender's browser encrypts the message (RFC 8291) and signs the VAPID token (RFC 8292) itself.
// Browsers are not allowed to post to Apple's / Google's push servers directly, so a small
// Google Apps Script web app (the "relay", in the company's own Google account) forwards it.
// The key pair lives in the company spreadsheet (row "key:push"), never in this public code.
(function () {
  const S = crypto.subtle, te = new TextEncoder();
  const enc = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const dec = s => { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
  const b64 = b => { const u = new Uint8Array(b); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
  async function hmac(key, data) { const k = await S.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return new Uint8Array(await S.sign("HMAC", k, data)); }

  async function newKeys() {
    const k = await S.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    return { pub: enc(await S.exportKey("raw", k.publicKey)), jwk: await S.exportKey("jwk", k.privateKey) };
  }
  async function vapid(endpoint, keys) {
    const h = enc(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
    const c = enc(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: location.origin + "/" })));
    const k = await S.importKey("jwk", { ...keys.jwk, key_ops: ["sign"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const sig = await S.sign({ name: "ECDSA", hash: "SHA-256" }, k, te.encode(h + "." + c));
    return `vapid t=${h}.${c}.${enc(sig)}, k=${keys.pub}`;
  }
  async function encrypt(sub, text) {
    const ua = dec(sub.keys.p256dh), auth = dec(sub.keys.auth);
    const as = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const asPub = new Uint8Array(await S.exportKey("raw", as.publicKey));
    const uaKey = await S.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const secret = new Uint8Array(await S.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
    const ikm = await hmac(await hmac(auth, secret), cat(te.encode("WebPush: info\0"), ua, asPub, new Uint8Array([1])));
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const prk = await hmac(salt, ikm);
    const cek = (await hmac(prk, cat(te.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
    const nonce = (await hmac(prk, cat(te.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
    const k = await S.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
    const ct = new Uint8Array(await S.encrypt({ name: "AES-GCM", iv: nonce }, k, cat(te.encode(text), new Uint8Array([2]))));
    const hdr = new Uint8Array(21); hdr.set(salt); new DataView(hdr.buffer).setUint32(16, 4096); hdr[20] = 65;
    return cat(hdr, asPub, ct);
  }
  // returns one HTTP status per subscription (201 = delivered to the push service, 404/410 = that phone unsubscribed)
  async function send(relay, keys, subs, payload) {
    const msgs = await Promise.all(subs.map(async s => ({ endpoint: s.endpoint, auth: await vapid(s.endpoint, keys), body: b64(await encrypt(s, JSON.stringify(payload))) })));
    const r = await fetch(relay, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ msgs }) });
    const j = await r.json();
    return j.codes || [];
  }
  const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  // Must be called from a tap. On iPhone it only works in the app added to the home screen (iOS 16.4 or later).
  async function subscribe(pub) {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
      throw new Error(isIOS() && !standalone() ? "iPhoneでは、ホーム画面に追加したアプリから開いて押してください（iOS 16.4以降）" : "この端末・ブラウザはお知らせに対応していません");
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw new Error("通知が許可されませんでした。設定アプリの通知で「東洋ビジネス」を許可してください");
    const reg = await navigator.serviceWorker.ready;
    let s = await reg.pushManager.getSubscription();
    if (s && s.options && s.options.applicationServerKey && enc(s.options.applicationServerKey) !== pub) { await s.unsubscribe(); s = null; }
    if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: dec(pub) });
    return s.toJSON();
  }
  async function current() { try { const reg = await navigator.serviceWorker.getRegistration(); const s = reg && await reg.pushManager.getSubscription(); if (!s) return null; const j = s.toJSON(); if (s.options && s.options.applicationServerKey) j.pub = enc(s.options.applicationServerKey); return j; } catch (e) { return null; } }
  window.Push = { newKeys, vapid, encrypt, send, subscribe, current };
})();
