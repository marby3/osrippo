# CLAUDE.md

オープンソース立法府（なれる！国会議員！）。仕様の中身はここに書かず、次を読む。

- 仕様：[docs/spec.md](docs/spec.md)（仕様書ドキュメントの書き出し。仕様の正はドキュメント側で、このリポジトリでは書き換えない）
- 設計書：[docs/spec/README.md](docs/spec/README.md)（Issue ごとの設計書の一覧。番号は Issue 番号）
- 画面：[docs/ui/](docs/ui/)（UI案キャンバスのアートボード。`SpLaw.png` がスマホ、`PcLaw.png` がPC。デザインの決まりは `Tokens.png`。メニューは `SpMenu`、データは `SpData`・`PcData`、フッターは `SpFooter`・`PcFooter`、考えの動きは `SpOpinion`、運営の記録は `SpUnei`）
- 進め方：[ROADMAP.md](ROADMAP.md)
- 外の人の Issue と PR を受けるとき：[docs/gaibu-pr.md](docs/gaibu-pr.md)（差分を読み終えるまで、手元で動かさない）

実装中に仕様の穴が見つかったら、コードで解釈を決めず、止めて確認する。

## コマンド

PowerShellとLinuxで同じ `pnpm` スクリプトを使う。

| コマンド | 中身 |
| --- | --- |
| `pnpm dev` | 開発サーバー |
| `pnpm check` | 型チェック（svelte-check） |
| `pnpm test` | ルールとDBのテスト（Vitest） |
| `pnpm test:e2e` | 画面のテスト（Playwright、幅390pxと1280px） |
| `pnpm test:phase` | フェーズの締めのテスト（`e2e/phase*.spec.ts`。フェーズの途中は落ちたままでよい） |
| `pnpm test:load -- --base <URL>` | 負荷試験（Docker の k6。手順は [docs/load-test.md](docs/load-test.md)） |
| `pnpm beta:data -- --out <file.sql>` | 負荷試験のための β の規模のデータの SQL |

テストの流し方（`ai-dev-workflow` の手順より優先する）：

- 実装中は、触った箇所のテストだけを流す
- 画面のテストの全部は、レビューの指摘を直したあと、PR の前に1回だけ流す。落ちたら、直して落ちたテストだけを流し直す
- `pnpm test:phase` を流すのは、締めのテストを書く Issue と、フェーズの最後の PR だけ

Careful の範囲と設計レビューの回数は、[ROADMAP.md](ROADMAP.md) の「モード」に書いてある。

- ブランチ名に `#` を入れない（`feat/12`）。Issue番号はコミット本文の `Refs: #12` に書く
- 法令の生データは `tests/fixtures/egov/` にある。テストからe-Gov法令APIを呼ばない
- 画面の画像はキャンバスから `node scripts/ui-images.mjs <フォルダ>` で作り直す

## フォルダの役割

- `src/lib/domain/`：ゲームのルール。DBにも画面にも触れない純粋な関数にする
- `src/lib/egov/`：e-Gov法令APIに触るのはここだけ
- `src/lib/copy/ja.ts`：画面の文言はすべてここに置く
- `src/lib/copy/kiyaku.ts`・`src/lib/copy/privacy.ts`：β版の利用規約とプライバシーポリシーの文。変えたら `src/lib/domain/agreement.ts` の版を上げる（[docs/spec/291.md](docs/spec/291.md)）
- `src/lib/copy/koushin.ts`：更新履歴とこれからの予定（`/koushin`）の文。本番に出す前の PR で、いちばん上に版を1つ足す。ゲームの決まりが変わるときは、変わる前に予定に載せる
- `src/lib/copy/laws/`：法律ごとのあらましと疑問だけはここ（長いのでサーバーだけで読む。文の決まりは [docs/spec/256.md](docs/spec/256.md)）
- `src/lib/server/`：DBを読み書きする関数と、ログインや送信の確かめ。おもに `src/routes/` のサーバー側（`+page.server.ts`・`+server.ts`）から呼び、取り込みは `scripts/` からも呼ぶ。テストは、試すファイルの隣に置く
- `src/lib/db/`：表の形（`schema.ts`）、テスト用のメモリ上のDB（`memory.ts`）、最初に入れるデータなどのSQLを作るもの（`seed.ts` など）と、それら自身のテスト
- `src/lib/components/`：画面の部品（Svelte）。説明の図は `figures/` にある
- `src/lib/deploy/`：本番を上げる道具の中身（最初に入れる法律・最初の運営・あとから足す法律のSQL、設定と秘密の値の確かめ、取り込みをつなぐ先のD1の切り替え）。おもに `scripts/` の `launch-*.ts`・`check-production.ts`・`task.ts` から呼ぶ
- `src/lib/backup/`：D1のバックアップのバッチ（書き出しを、戻せるSQLに変えてR2に置く）と、手元のSQLiteに戻すもの。`scripts/backup.ts`・`scripts/restore-index.ts` から呼ぶ
- `src/lib/simulate/`：会期のシミュレーション（画面のフォームと同じ送信先をHTTPで呼ぶ。DBには触れない）。`scripts/simulate.ts` から呼ぶ
- `src/lib/mirror/`：公開ミラーのバッチ（会期ごとにコミットする）。`scripts/mirror.ts` から呼ぶ
- `e2e/`：画面のテスト（Playwright）。共通の手順は `helpers.ts`、フェーズの締めのテストは `phase*.spec.ts`
- `scripts/`：`pnpm` のスクリプトの入口（DBの作り直し、取り込み、バックアップ、本番を上げる道具など）と、`node` で直に流す道具（`*.mjs`）。中身の多くは `src/lib/` にある

## 画面で使う言葉

画面には実装用語を出さない。

| 仕様書での用語 | 画面での表現 |
| --- | --- |
| diff、差分 | 変更点、改正前／改正後 |
| マージ、反映 | 「IF法律になりました」 |
| ブランチ（現実／IF世界） | 現実の法律／IF法律 |
| リベース、衝突 | 現実の改正の取り込み、ぶつかった条文 |
| アクティブ参加者 | 今月の参加者 |
| 橋渡しスコア | 立場を超えた支持 |
| 評価スコア | 相手側からの評価 |
| 有効票／参考票 | 数えた票／参考の票 |
| 確認中 | 結果を確認しています |
| OGP画像 | 共有用の画像 |
| 内部ID | 表示しない |

## 必ず守ること

- 仕様書の「IF世界」は、画面では「IF法律」と書く
- IF法律の画面には、ヘッダーの中の「架空の法律です」の紫の札と、「架空の法令」の表示、`noindex` を必ず付ける（ヘッダーの上に帯は出さない）
- 変更点は色だけで示さない。削除は取り消し線と「−」、追加は下線と「＋」
- 個人を特定できる統計を作らない。10人未満の区分は出さない
- 色とサイズは、Tokens 由来のCSS変数だけを使う
