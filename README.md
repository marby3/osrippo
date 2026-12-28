# オープンソース立法府（なれる！国会議員！）

参加者が課題と解決策を出し合い、いまの法律を起点にした「もう一つの日本の法律（IF法律）」を育てていく、ブラウザで遊べる無料の立法ゲームです。法律がいつ変わったか、いつから変わっていないかも見られます。

**国会・政府とは関係のない、非公式のサービスです。** IF法律は架空のもので、現実の法律ではありません。

## 手元で動かす

[Node.js](https://nodejs.org/) 22（22.19 以上）と [pnpm](https://pnpm.io/ja/) が要ります。pnpm の版は [package.json](package.json) の `packageManager` に書いてあります。

```sh
git clone https://github.com/marby3/osrippo.git
cd osrippo
pnpm install
cp .dev.vars.example .dev.vars
pnpm db:reset
pnpm dev
```

- `pnpm db:reset` は、手元のデータベースを消して作り直し、このリポジトリに入っている法令のデータを入れます。e-Gov にはつなぎません
- `pnpm dev` のあと、`http://localhost:5173/` を開くと、法律や課題のページを見られます
- ページを見るだけなら、ここまでで足ります。ログインと投稿には、`.dev.vars` に次の値も要ります
  - `BETTER_AUTH_SECRET`、`ACCOUNT_ID_SECRET`（32文字以上）、`IP_HASH_SECRET`：それぞれ別のでたらめな値。`openssl rand -hex 32` を3回流して作れます
  - `GOOGLE_CLIENT_ID` と `GOOGLE_CLIENT_SECRET`、`LINE_CLIENT_ID` と `LINE_CLIENT_SECRET`、`GITHUB_CLIENT_ID` と `GITHUB_CLIENT_SECRET`、`YAHOO_CLIENT_ID` と `YAHOO_CLIENT_SECRET` のどれか：自分で取ったログイン用の鍵
- `.dev.vars` はコミットしないでください

### 法律の全文（約2,100本）を取り込む

`pnpm db:reset` で入るのは、テスト用の一部の法律だけです。ほかの法律も読みたいときは、`pnpm dev` を止めてから、次を流します。

```sh
pnpm sync:readable
```

- [e-Gov法令検索](https://laws.e-gov.go.jp/)につなぎ、いまの版の法律を1本ずつ読んで、手元のデータベースに入れます
- 相手に負担をかけないよう、1件ごとに1秒あけるので、時間がかかります。2026年12月に全部を取り込んだときは、2,106本で約41分、データベースは約270MBでした
- 途中で止めても、もう一度流せば続きから進みます。2回目からは、変わった法律だけを読みます
- 「取り込みが終わりました」と出れば終わりです。出ないときや、「取り込みに失敗した法令」が出たときは、時間をおいてもう一度流してください
- `pnpm db:reset` と、画面のテスト（`pnpm test:e2e`、`pnpm test:phase`）を流すと、取り込んだ法律も消えます

くわしい数字は [docs/readable-laws.md](docs/readable-laws.md) にあります。

ほかのコマンドとフォルダの役割は [CLAUDE.md](CLAUDE.md)、仕様は [docs/spec.md](docs/spec.md)、進め方は [ROADMAP.md](ROADMAP.md) にあります。

## 不具合の報告・提案・PR

送り先と受け付け方は [CONTRIBUTING.md](CONTRIBUTING.md) にあります。

## ライセンス

| 対象 | ライセンス |
| --- | --- |
| プログラム（下の行のものを除く、このリポジトリのファイル） | [GNU Affero General Public License v3.0](LICENSE)（AGPL-3.0） |
| 文書（この README、`docs/` の説明文・仕様書・画面の案など） | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) |
| サービスに投稿された課題・解決策・法案など | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) |
| IF法律 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.ja) |
| 現実の法令の本文（`tests/fixtures/egov/` のデータを含む） | 著作権の対象外（著作権法13条） |
| このサービスのロゴ（`src/lib/assets/logo.svg`・`static/apple-touch-icon.png`・`static/share.png`） | AGPL-3.0 と CC BY 4.0 の対象外。改造版を公開するときは、自分のロゴに差し替えてください。このサービスの紹介・説明のためなら、そのままの形で自由に使えます |
| 第三者のロゴと商標（`src/lib/assets/` の Google・LINE・GitHub のロゴ。Yahoo! JAPAN のアイコンは、このリポジトリに含まない） | このリポジトリのライセンスの対象外。それぞれの権利者の条件に従ってください |
| 第三者のプログラム（`worker-configuration.d.ts` に入っている Cloudflare などの型の定義） | そのファイルに書かれたライセンス（Apache License 2.0） |

- CC BY 4.0 のものを使うときのクレジットは、投稿と IF法律が「オープンソース立法府 投稿者一同」、文書が「オープンソース立法府」です
- プログラムを改造して、ネットワーク越しに人に使ってもらうときは、その改造版のソースコードを、使う人が受け取れるようにしてください（AGPL-3.0 の13条）

## 出典

現実の法令のデータは、[e-Gov法令検索](https://laws.e-gov.go.jp/)（デジタル庁）のものを基にしています。

画面のデザインの決まりは、[デジタル庁デザインシステム](https://design.digital.go.jp/dads/)を基に、このサービス向けに編集したものです。

## 連絡先

contact@os-rippo.jp

個人情報が書かれた投稿の削除の依頼や、安全に関わる問題の知らせも、公開の Issue ではなく、こちらへお願いします。
