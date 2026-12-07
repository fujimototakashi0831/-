// 東洋ビジネスメインアプリ：お知らせの送信役（Google Apps Script）
// アプリが暗号化・署名したお知らせを、Apple / Google の通知サーバーへそのまま渡すだけの小さなプログラムです。
// 中身（会社名など）は暗号化されているので、ここでは読めません。
function doPost(e) {
  var req = JSON.parse(e.postData.contents || "{}");
  var codes = (req.msgs || []).slice(0, 20).map(function (m) {
    // 通知サーバー以外へは送らない
    if (!/^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//.test(m.endpoint || "")) return 0;
    var opt = {
      method: "post",
      muteHttpExceptions: true,
      headers: { Authorization: m.auth, TTL: "86400", Urgency: "high" }
    };
    if (m.body) {
      opt.payload = Utilities.base64Decode(m.body);
      opt.contentType = "application/octet-stream";
      opt.headers["Content-Encoding"] = "aes128gcm";
    }
    try { return UrlFetchApp.fetch(m.endpoint, opt).getResponseCode(); } catch (err) { return -1; }
  });
  return ContentService.createTextOutput(JSON.stringify({ codes: codes })).setMimeType(ContentService.MimeType.JSON);
}
function doGet() {
  return ContentService.createTextOutput("東洋ビジネスメインアプリのお知らせ送信役です。動いています。");
}
