# CLAUDE.md

## 言語
- 報告・コミットメッセージ・PR説明は**日本語**で書く。

## 構成
- 静的ページ（素のHTML/CSS/JS、ES modules、ビルドなし）。外部依存を増やさない。
- ロジック（`src/calc.js`, `src/skill-parser.js`, `src/unit-detect.js`, `src/characters.js`, `src/state.js`）はDOM非依存に保ち、`node --test` でテストする。
- DOMを触るのは `src/app.js` と `src/ocr.js` のみ。
- 仕様の正は Issue #2。不明点は推測で進めず Issue で質問する。
- 非公式DB（Sekaipedia等）は使わない。画像は送信・保存しない。

## ブランチ運用
- PRをマージするときは、マージ後に元ブランチも削除する。
