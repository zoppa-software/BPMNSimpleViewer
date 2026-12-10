# ソース一覧

## ブラウザー画面

- [index.html](./index.html) — BPMN の読み込み・作成・編集・保存を行うエディター。
- [help.html](./help.html) — エディターの操作ヘルプ。
- [README.md](./README.md) — 使い方、ローカル起動、テストの実行手順。

## MVVM 構成

| 層 | ファイル | 担当 |
| --- | --- | --- |
| Model | [src/catalog.js](./src/catalog.js) | BPMN の要素種別、表示名、イベントトリガーの定義 |
| Model | [src/diagram.js](./src/diagram.js) | モデルの公開 API、要素の追加・削除、編集結果の BPMN DI への反映 |
| Model | [src/diagram-xml.js](./src/diagram-xml.js) | BPMN XML と配置情報の読み取り、XML 要素と ID の生成 |
| Model | [src/diagram-geometry.js](./src/diagram-geometry.js) | 図形移動、接続点・経路、ラベル座標の計算 |
| ViewModel | [src/view-model.js](./src/view-model.js) | 編集中の BPMN、選択状態、配置設定の保持と編集結果の確定 |
| View | [src/render.js](./src/render.js) | BPMN 図、内部マーカー、ラベル、パレットアイコンの SVG 描画 |
| View | [src/viewer-svg.js](./src/viewer-svg.js) | 編集用 SVG の選択枠・操作ハンドル、接続線のプレビュー |
| View | [src/viewer-export.js](./src/viewer-export.js) | 書き出し用 SVG の生成とファイルのダウンロード |
| View | [src/viewer.js](./src/viewer.js) | 画面の更新、ドラッグ＆ドロップ、ダイアログ、ファイルの読み込み・ダウンロード |
| View | [src/editor.css](./src/editor.css) | エディターと操作ヘルプのスタイル |

エディターでは `catalog.js` → `diagram-xml.js` → `diagram-geometry.js` → `diagram.js` → `render.js` → `view-model.js` → `viewer-svg.js` → `viewer-export.js` → `viewer.js` の順に読み込みます。

## ヘルプ画像

- [images/help-overview.svg](./images/help-overview.svg) — エディター全体の画面構成。
- [images/help-add.svg](./images/help-add.svg) — パレットの設定から要素の配置までの手順。

## テスト

- [tests/catalog.test.cjs](./tests/catalog.test.cjs) — イベントトリガーの候補と条件。
- [tests/connection-routing.test.cjs](./tests/connection-routing.test.cjs) — 図形移動に伴う接続線の追従、折れ線編集、複数移動時のラベル位置。
- [tests/render-markers.test.cjs](./tests/render-markers.test.cjs) — パレットと図中の内部マーカーの SVG 出力。
- [tests/view-model.test.cjs](./tests/view-model.test.cjs) — 複数選択と、読み込み・編集確定時の状態遷移。
- [tests/diagram-integration.html](./tests/diagram-integration.html)・[tests/diagram-integration.js](./tests/diagram-integration.js) — ブラウザーでの BPMN XML の読み込み、編集、再読み込み、SVG 描画の統合テスト。
