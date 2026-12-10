# ソース一覧

## ブラウザー画面

- `index.html` — BPMN の読み込み・作成・編集・保存を行うメイン画面。
- `help.html` — メイン画面の操作ヘルプ。

## JavaScript とスタイル

- `src/catalog.js` — BPMN 要素名、イベントトリガー、要素種別の共通カタログ。
- `src/diagram.js` — BPMN XML の解析・生成、図形と接続線の編集、配置計算。
- `src/render.js` — SVG 図形、ラベル、パレット用アイコンの描画。
- `src/view-model.js` — 編集中の BPMN、選択、配置設定の状態と編集の確定。
- `src/viewer.js` — メイン画面の DOM 操作、ドラッグ、各種ダイアログ。
- `src/editor.css` — エディターとヘルプページのスタイル。

## サンプルと確認

- `samples/` — BPMN サンプル。`expense-reimbursement_2.bpmn` は追加サンプル。
- `images/` — ヘルプ用の図。
- `tests/connection-routing.test.cjs` — 接続線の追従と折れ線編集の回帰テスト。

ブラウザーでは `catalog.js` を `diagram.js` より先に読み込みます。
