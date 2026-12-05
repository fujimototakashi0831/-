// 会社のGoogleアカウントにつなぐ設定。Google Workspace管理者がGoogle Cloudで準備したあとに値を入れる。
// clientId が空のあいだは「端末だけに保存」する試作モードで動く（ログインなし）。
window.TORIHIKI_CONFIG = {
  // Google Cloud「認証情報」で作った OAuth クライアント ID（〜.apps.googleusercontent.com）
  clientId: "960262043246-c74uc8j9ncmmkfa8bsme0fjqr5eoi6ke.apps.googleusercontent.com",
  // データを置くGoogleスプレッドシートのID（URLの /d/ と /edit の間の文字列）
  spreadsheetId: "1Kq1gSTFimDtMUHh38z7IHWwqgIot-FWgfvbZWxL352I",
  // 会社独自ドメインのGoogle Workspaceを使う場合だけ、そのドメイン（例: "example.co.jp"）。
  // 個人のGmailで運用する場合は空のまま（ログインできる人はGoogle Cloudの「テストユーザー」と、シートの共有で決まる）
  allowedDomain: "",
  // アプリが使うシート（タブ）の名前（変えなくてよい。無ければ自動で作る）
  sheetName: "取引先"
};
