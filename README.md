# pjsekai-skill-checker

プロセカ スキル実効値チェッカー。メンバー詳細スクリーンショットからスキル効果値を読み取り、みんなでライブのスコアUP実効値を計算する静的Webページ。

## 開発状況

- [x] 計算ロジック・スキル文パーサ（`src/calc.js`, `src/skill-parser.js`）とユニットテスト
- [x] 条件分岐型（判定／PERFECT）のパーサ対応
- [x] OCR・キャラ/ユニット判定（`src/ocr.js`, `src/characters.js`, `src/unit-detect.js`。判定ロジックはテスト済み、ブラウザOCR本体は実画像での検証が未了）
- [x] UI（静的ページ: `index.html`, `style.css`, `src/app.js`, `src/state.js`）

## テスト

外部依存はありません。Node.js 20 以降で以下を実行します。

```sh
node --test
```

## ローカルでの開き方

ビルド不要です。ES modules を使うため `file://` ではなく簡易サーバー経由で開いてください。

```sh
python3 -m http.server 8000   # http://localhost:8000/
```

## 公開

GitHub Pages（ブランチ直下を公開）を想定しています。有効化はリポジトリ所有者が行ってください。
