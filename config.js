// 会社のGoogleアカウントにつなぐ設定。Google Workspace管理者がGoogle Cloudで準備したあとに値を入れる。
// clientId が空のあいだは「端末だけに保存」する試作モードで動く（ログインなし）。
window.TORIHIKI_CONFIG = {
  // Google Cloud「認証情報」で作った OAuth クライアント ID（〜.apps.googleusercontent.com）
  clientId: "",
  // データを置くGoogleスプレッドシートのID（URLの /d/ と /edit の間の文字列）
  spreadsheetId: "",
  // 会社のメールのドメイン（例: "example.co.jp"）。これ以外のGoogleアカウントは入れない。空なら制限なし
  allowedDomain: "",
  // アプリが使うシート（タブ）の名前（変えなくてよい。無ければ自動で作る）
  sheetName: "取引先"
};
