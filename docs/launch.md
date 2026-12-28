# 本番の公開の手順（下書き）

Issue #203。設計は [spec/203.md](spec/203.md)。**2026-12-27 に本番を上げ、2027-01-01 0:00 に一般公開します。**

- 「だれが」の **ユーザー** は運営者（サイトの責任者）、**Claude** は Claude Code
- **本番とステージングのデプロイ、リモートの D1、秘密の値は、毎回ユーザーの確認のあとで行います**。Claude は、先に「何をするか」の書き出しを見せます
- 秘密の値（鍵、トークン、パスワード）は、チャットに貼りません。失敗したときに画面を見せるときも、隠します
- まだないスクリプトは、#203 の PR で作ります。`launch:seed`・`launch:secrets`・`launch:operator` を先に、`deploy:production` を最後に作ります
- **最初のデプロイは、最後の「手で流すとき」の命令で行います**。`deploy:production` は、12/26 までにステージングで最初から最後まで1回通ったときだけ使います

## 日程

| 日 | Claude | ユーザー |
| --- | --- | --- |
| 12/23（水） | 設計の直し。#231 の退会の PR。#230 のコードの PR。`launch:seed` などの道具の PR | 質問への答え。**A1〜A4 を始める**（A4 で、弁護士へ書類を渡す） |
| 12/24（木） | 本番の設定の PR。wrangler を上げる PR。取り込みの引数の PR。**手元で読める法律を取り込んでおく**（「手で流すとき」の備え） | A5（ステージングの値を入れる） |
| 12/25（金） | **B1〜B3**：ステージングの更新、remote bindings の試し、読める法律の取り込み | **A6：有料プランに切り替える（取り込みの前）** |
| 12/26（土） | B4〜B7：本物の D1 の確かめ、復元。公開後の確かめの PR。余裕があればデプロイのスクリプト | B4・B5 で、ステージングに本物の Google と LINE でログインする。B8（iPhone で長い法律を開く） |
| 12/27（日） | **C1〜C6：本番を上げる** | C1〜C4 の手作業、デプロイの確認、C6 の転送 |
| 12/28（月） | C7〜C10：最初の運営、確かめ | 本番で登録（C7）、LINE と窓口のメール（C8） |
| 12/29（火） | 負荷試験、見つかったものの直し。**E0・E1（ステージング）** | 招待コードを配り始める（**規約が載ってから**） |
| 12/30（水） | **予備の日**。E1（本番） | 規約とプライバシーポリシーの最後の確認 |
| 12/31（木） | D1〜D3：最後の確かめ。**18時からは出さない** | 公開するかを決める（18時まで） |
| 1/1（金） | D4：切り替わりの確かめ | 告知。1月も、登録には招待コードが要る（#274） |
| 1/2（土） | **E2：「政治とお金」を足す** | 流してよいかの確認 |

**危ない所**

1. **弁護士の確認**。年末で、いちばん読めない。12/31 の 18時に規約がなければ、登録を止めて（`SIGNUP_CLOSED`。デプロイは要らない）、閲覧だけで公開する。**1月22日を越えて止めると、1月の法案は廃案になる**ので、その前に特例を2月に移すかを決める
2. **読める法律の取り込み**。手元で約41分（2026-12-23 に測った。2,106本、失敗0本）。本物の D1 では延びる見込みで、B3 で測る。有料プランの前に流すと、その日は D1 が止まる
3. **最初のデプロイには戻る先がない**。だから 12/27 に上げ、直す日を3日取る
4. **本物のログイン**。一度も試していない。12/26 にステージングで通らなければ、本番の前に直す

---

## A. 先に始められること（ユーザー。12/23〜25）

### A1. 2段階認証

1. **目的**：アカウントを乗っ取られて、サイトやドメインを取られるのを防ぐ
2. **すること**：Cloudflare、GitHub、ドメイン会社、運営用の Gmail で、2段階認証を有効にする。できればパスキー。予備のコードは、紙か、パスワード管理ソフトに置く
3. **成功**：それぞれの設定の画面で「有効」と出る
4. **失敗したとき**：サービスの名前と、出た文

### A2. Google のログインのクライアントを作る（2つ）

1. **目的**：本物の Google でログインできるようにする。ステージング用と本番用を分け、片方の鍵が漏れても、もう片方が止まらないようにする
2. **すること**：[Google Cloud Console](https://console.cloud.google.com/) で
   1. プロジェクトを作る（名前は `osrippo`）
   2. OAuth の同意の画面：対象は「外部」。アプリの名前「オープンソース立法府」、サポートのメールは運営用。**権限は `openid` と `profile` だけ**（メールは使わない。#230）。ロゴは入れない（入れると審査が要る）
   3. 認証情報 → OAuth クライアント ID → ウェブアプリケーションを、2つ作る

      | 名前 | リダイレクト URI |
      | --- | --- |
      | `osrippo-staging` | `https://osrippo-staging.marbyxmax10.workers.dev/api/auth/callback/google` |
      | `osrippo-production` | `https://os-rippo.jp/api/auth/callback/google` |

   4. 公開のステータスを「本番環境」にする
3. **成功**：クライアントが2つ並び、ステータスが「本番環境」。ID と秘密の値は、パスワード管理ソフトに置く
4. **失敗したとき**：止まった画面の画像（秘密の値は隠す）

基本の権限だけなら、審査は必須ではない（[Google の説明](https://support.google.com/cloud/answer/15549945?hl=en)）。同意の画面にサイトの名前を出すには、別の軽い確認（ブランドの確認）が要ることがある。名前が出なくても、ログインはできる。

### A3. LINE のログインのチャネルを作る（2つ）

1. **目的**：本物の LINE でログインできるようにする
2. **すること**：[LINE Developers](https://developers.line.biz/console/) で、プロバイダーを1つ作り、「LINEログイン」のチャネルを2つ作る。アプリの種類は「ウェブアプリ」。**メールアドレスの取得の申請はしない**

   | 名前 | コールバック URL |
   | --- | --- |
   | `osrippo-staging` | `https://osrippo-staging.marbyxmax10.workers.dev/api/auth/callback/line` |
   | オープンソース立法府 | `https://os-rippo.jp/api/auth/callback/line` |

   - **公開（「開発中」から「公開済み」へ）は、まだしない**。公開すると元に戻せない（[LINE の説明](https://developers.line.biz/ja/docs/line-login/getting-started/)）。開発中でも、管理者の LINE アカウントでは試せる
3. **成功**：チャネルが2つ並ぶ。チャネル ID とチャネルシークレットは、パスワード管理ソフトに置く
4. **失敗したとき**：止まった画面の画像（シークレットは隠す）

プロバイダーの名前は、利用者の同意の画面に出る。個人の名前にしない。

### A3b. GitHub のログインのアプリを作る（2つ。12/25 に済み）

GitHub の Settings → Developer settings → OAuth Apps で、2つ作る。ワイルドカードは使わない。

| 名前 | Authorization callback URL |
| --- | --- |
| ステージング用 | `https://osrippo-staging.marbyxmax10.workers.dev/api/auth/callback/github` |
| 本番用 | `https://os-rippo.jp/api/auth/callback/github` |

Client ID と Client secret は、パスワード管理ソフトに置く。

### A3c. Yahoo! JAPAN のログインのアプリを作る（2つ。12/25 に済み）

Yahoo!デベロッパーネットワークの「アプリケーションの管理」で2つ作る。コールバックURLは、ステージング用が `https://osrippo-staging.marbyxmax10.workers.dev/api/auth/callback/yahoo`、本番用が `https://os-rippo.jp/api/auth/callback/yahoo`。

### A4. 弁護士に書類を渡す

1. **目的**：12月中に、規約とプライバシーポリシーを載せられるようにする（#236）
2. **すること**：確認用の書類を渡し、「公開の前に必ず直す点を、12月28日までに先に」と頼む。退会のあとに約1か月残るものと、議員・有識者の控えの説明は、Claude が書き足してから渡す
3. **成功**：いつ返事をもらえるかが分かる
4. **失敗したとき**：頼めなかった理由か、返事の見込みの日（書類の中身は貼らない）。12月28日に間に合わないと分かったら、早めに教える。登録を止めて公開する準備をする

### A5. ステージングの値を入れる

1. **目的**：ステージングで、本物のログインと窓口を試す
2. **すること**：このリポジトリの場所で、1つずつ流す。値を聞かれたら貼る（画面には出ない）

   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID --env staging
   npx wrangler secret put GOOGLE_CLIENT_SECRET --env staging
   npx wrangler secret put LINE_CLIENT_ID --env staging
   npx wrangler secret put LINE_CLIENT_SECRET --env staging
   npx wrangler secret put CONTACT_TO --env staging
   openssl rand -base64 32 | npx wrangler secret put ACCOUNT_ID_SECRET --env staging
   ```

   - `ACCOUNT_ID_SECRET` は、でたらめな値を作って、そのまま入れる（聞かれない）。**B1 のデプロイの前に要る**。ないと、デプロイが止まる。あとで替えると、ステージングで登録した人は入れなくなる
   - `CONTACT_TO` は、Cloudflare の Email Routing で「確認済み」の宛先
3. **成功**：1つごとに `Success! Uploaded secret …`
4. **失敗したとき**：出た文（値は貼らない）

### A6. Workers を有料プランに切り替える（12/25。B3 の前に）

1. **目的**：読める法律の取り込みと、長いページを動かす。無料では、1日10万行までしか書けず、約25万行の取り込みの途中で D1 が止まる
2. **すること**：Cloudflare の画面 → Workers & Pages → Plans → **Workers Paid**（月5ドル）
3. **成功**：プランの欄が「Paid」になる。「切り替えた」と伝える（CPU の上限を効かせるために、Claude がもう一度デプロイする）
4. **失敗したとき**：出た文（カードの情報は隠す）

---

## B. ステージングで確かめる（12/25〜26）

### B1. ステージングを最新にする（Claude。ユーザーの確認のあと）

1. **目的**：本番と同じコードと表にする
2. **すること**：戻り先を控え、マイグレーションを当て、デプロイする（12/27 の「手で流すとき」の練習を兼ねる。かかった時間を控える）

   ```sh
   npx wrangler d1 time-travel info DB --env staging
   npx wrangler d1 migrations list DB --env staging --remote
   npx wrangler d1 migrations apply DB --env staging --remote
   npx wrangler d1 execute DB --env staging --remote --command="SELECT name FROM sqlite_schema WHERE type = 'trigger' ORDER BY name"
   pnpm build && npx wrangler deploy --env staging
   ```

   - **順番は、マイグレーション → デプロイ。あいだをあけずに、続けて流す**。前の Worker は新しい招待コードの表を読めないので、あいだの新しい登録は失敗する（ログインと閲覧は変わらない。#274）。利用者が入ったあとの本番でも同じ
   - 招待コードの使った記録が残ったことを見る：`migrations apply` の前に `SELECT count(used_at) AS tsukatta, count(used_by) AS hito FROM invites`、あとに `SELECT (SELECT sum(used_count) FROM invites) AS tsukatta, (SELECT count(*) FROM invite_uses) AS hito` を `--command` で流し、2つの数が同じこと
3. **成功**：全部に ✅。トリガーが7つ。ステージングの `/toiawase` が開く
4. **失敗したとき**：当たらなかったファイルの名前と、出た文

### B2. 空の D1 に、マイグレーションを全部当てる（Claude。ユーザーの確認のあと）

1. **目的**：本番と同じ「空から全部」が通ることを、先に見る
2. **すること**：`npx wrangler d1 create osrippo-try --location apac` で作り、`docs/backup.md` の B の4・5と同じ形で当てる。B7 の復元にそのまま使い（B3 で法律を入れたときは、B7 の前に空のものを作り直す）、終わったら消す（消す前に、もう一度ユーザーに確かめる）
3. **成功**：当てた件数が `drizzle/` の SQL のファイルの数と同じで、全部 ✅。トリガーが7つ
4. **失敗したとき**：止まったファイルの名前と、出た文。**本番に進まない**

### B3. 読める法律を取り込む（Claude。A6 のあと）

1. **目的**：対象3法の SQL が本物の D1 に入ることと、本番の D1 につなぐ道（remote bindings）が使えるかを見る
2. **すること**

   ```sh
   npx wrangler d1 execute DB --env staging --remote --command="SELECT count(*) AS n FROM laws"
   pnpm launch:seed -- --out ~/.osrippo/staging                                # SQL のファイルを書くだけ
   npx wrangler d1 execute DB --env staging --remote --file ~/.osrippo/staging/seed.sql   # laws が0行のときだけ
   pnpm sync:readable --env staging --remote --limit 5                         # 試し。5本だけ。通るかと、1本の秒数を見る
   pnpm sync:readable --env staging --remote                                   # 残り。済んだ5本は読み直さない
   pnpm sync:laws --env staging --remote
   ```

   - ステージングにもう3法があれば、`seed.sql` は B2 の空の D1 に流して試す。`osrippo-try` は `wrangler.jsonc` にないので、B2 で作った一時の設定（`docs/backup.md` の B の4の形。ここでは `~/try.jsonc`）を渡す

     ```sh
     npx wrangler d1 execute DB --remote -c ~/try.jsonc --file ~/.osrippo/staging/seed.sql
     npx wrangler d1 execute DB --remote -c ~/try.jsonc --command="SELECT count(*) AS n FROM laws"
     ```

   - **読める法律がもう入っているとき**（条の中の表や「第38条から第84条まで」の直し〔Issue #251〕の前に取り込んだもの）は、`updated` が同じ法律を読み直さないので、表が欠けたまま残る。先に数を見て、0でなければ、全部を「古い」にしてから流す。読み直すまでは、前の条文が画面に出る。流す前に、運営者の確認を取る

     ```sh
     npx wrangler d1 execute DB --env staging --remote --command="SELECT count(*) AS n FROM readable_articles"
     npx wrangler d1 execute DB --env staging --remote --command="UPDATE readable_laws SET synced_updated = '' WHERE synced_updated IS NOT NULL AND article_count IS NOT NULL"
     ```

   - **本物の D1 につなぐのは、`--limit 5` の1回が初めて**（手元の D1 でしか確かめていない）。次を見て、控える
     - つながるか。権限が足りないと出たら、`npx wrangler whoami` の権限の一覧と、出た文。自宅サーバーで API トークンを使うときに要る権限（D1 の編集のほかに、Workers の権限が要るかもしれない）も、このとき決めて、ここに書く
     - 5本目のあとに出る「残りの見込み：約○分」。C5 の始める時刻は、これで決める（一覧を読む時間は除いてある）。`db.batch` が通らなければ、本文を読む前の、法律の行を書く所で「失敗しました」と出て止まる。e-Gov か D1 につながらなければ、5本で止まる
     - **`1 / N本` が出ずに終わったら**、もう取り込みが済んでいて、試しになっていない。次で5本だけを「まだ読んでいない」に戻してから流す（戻した法律は、読み直すまで画面で開けない）。このとき読むのは5本だけなので、「残りの見込み」は出ない。`1 / 5本` と `5 / 5本` の秒数の差を4で割って、1本あたりの秒数を出し、本番の本数（約2,100）をかける

       ```sh
       npx wrangler d1 execute DB --env staging --remote --command="UPDATE readable_laws SET article_count = NULL WHERE id IN (SELECT id FROM readable_laws WHERE article_count IS NOT NULL ORDER BY id LIMIT 5)"
       ```

     - 途中で `Ctrl+C` で止めて、もう一度流し、続きから進むこと
     - 「書いた行」の数と、Cloudflare の画面の D1 の Metrics の「Rows written」が、大きく違わないこと
   - 本番の確認の言葉は、ステージングでは試せない（求められない）。手元のテストだけで見ている。12/27 に、言葉なしで1回流して、何も変わらず言葉だけが出ることを、最初に見る
   - `sync:readable` を先に流す。`sync:laws` は、改正がないと何も書かず、試しにならない
3. **成功**：`laws` が3行。「取り込みが終わりました」「同期が終わりました」。**かかった時間を控え、C5 の始める時刻を決める**
4. **失敗したとき**：出た文。最後の「手で流すとき」の **道2**（手元で取り込んで入れる）に替え、`zenbu.sql` を B2 の空の D1 に流して試す

### B4. ステージングの運営を作る（ユーザーと Claude。C7 の練習）

1. **目的**：登録には招待コードが要る。コードを作れる人（運営）を、ステージングにも作る。本番の C7 と同じ流れを、先に1回通す
2. **すること**

   1. 事務局の行と、招待コードを1つ作る（流す前に、ユーザーの確認）

      ```sh
      pnpm launch:operator -- --step code --out ~/.osrippo/staging
      npx wrangler d1 execute DB --env staging --remote --file ~/.osrippo/staging/operator-code-nagasu.sql
      npx wrangler d1 execute DB --env staging --remote --command="$(cat ~/.osrippo/staging/operator-code-ato.sql)"
      ```

      最後の命令で `n` が **1**。`--file` は件数の要約しか出さないので、確かめは `--command` で流す
   2. ユーザーが `https://osrippo-staging.marbyxmax10.workers.dev/login` で「Googleでログイン」を押す。登録がないので、戻ると「はじめての方の登録」の画面が出る。招待コードを入れ、お約束に同意して、「Googleで登録する」を押す。コードは `operator-code-nagasu.sql` の先頭に書いてある（画面には出ない。**チャットに貼らない**）。登録したら、`/watashi` の表示名（「参加者」と6桁。名前を付けたなら、その名前）を Claude に伝える
   3. その人を運営にする

      ```sh
      pnpm launch:operator -- --step role --name <表示名> --out ~/.osrippo/staging
      npx wrangler d1 execute DB --env staging --remote --command="$(cat ~/.osrippo/staging/operator-role-mae.sql)"
      ```

      `n` が **1** で、`registered` が、いま登録した時刻と同じことを見る。違えば、ここで止める。合っていれば、ユーザーの確認のあとで流す

      ```sh
      npx wrangler d1 execute DB --env staging --remote --file ~/.osrippo/staging/operator-role-nagasu.sql
      npx wrangler d1 execute DB --env staging --remote --command="$(cat ~/.osrippo/staging/operator-role-ato.sql)"
      ```

      `operators` と `honnin` が、どちらも **1**
   4. `~/.osrippo/staging` の `operator-` で始まるファイルを消す

3. **成功**：ステージングの `/kanri` が開く。**2人目からのコードは、`/kanri` の「招待コード」で作る**（B5 の LINE、B6 の試しのアカウントに使う）
4. **失敗したとき**：止まった手順の番号と、出た文（コードは隠す）。1 の `n` が 0 なら、運営がもういるか、前に作ったコードが残っている

### B5. 本物の D1 とログインの確かめ（ユーザーと Claude）

1. **目的**：手元では見られないものを見る
2. **すること**：ユーザーがステージングで
   - **Google**：B4 で登録した同じ Google で、ログアウト → もう一度ログイン（招待コードは要らない）
   - **LINE**：`/kanri` で招待コードを1つ（1人用）作り、ログアウトしてから、「LINEでログイン」→「はじめての方の登録」の画面でそのコードを入れて登録 → ログアウト → もう一度ログイン。Google とは別のアカウントになる

   そのあと、課題を書く、「わかる」を押す、窓口から1通送る。Claude が D1 を読み、設計書の10の表を埋める
3. **成功**
   - 2回目のログインで、同じ表示名になる
   - `account` のトークンの列、`session.ip_address`、`session.user_agent` が空。`account.account_id` が `h1-` で始まる（提供元の番号が残っていない）
   - 窓口のメールが Gmail に届き、返信先が、入れたアドレスになっている
4. **失敗したとき**：止まった画面の画像と、そのときの URL の `?` より前

あわせて、登録を止めるスイッチを試す（ユーザーの確認のあと）。

1. `npx wrangler secret put SIGNUP_CLOSED --env staging` で `1` を入れる → ログインの画面に「いま、新しい登録を止めています。」と出て、新しい登録が断られ、登録した人は入れる
2. もう一度 `npx wrangler deploy --env staging` → **まだ止まっている**
3. `npx wrangler secret delete SIGNUP_CLOSED --env staging` → `/kanri` で作った新しい招待コードで、登録できる

新しい登録を試すには、まだ使っていない Google か LINE のアカウントが要る。なければ、断られることだけを見る（`/login` の知らせと、`/touroku?p=google` に登録の操作が出ないこと）

すぐ効かないか、2 で消えたら、Claude が設計を直す（設計書の3）。

### B6. 停止、解除、退会の SQL（Claude。ユーザーの確認のあと）

1. **目的**：消す操作を、本番で初めて流さない
2. **すること**：試しのアカウント（B5 で登録した LINE のもの）を止めて、解除する。`docs/taikai.md` の1回目を流す。2回目は、早すぎるときに何も変わらないことを見る
3. **成功**：1回目のあとの SELECT が0件。2回目は、残っているものの名前が出る
4. **失敗したとき**：流したファイルの名前と、出た文

### B7. バックアップと復元（Claude。[backup.md](backup.md)）

1. **目的**：壊れても戻せることを、公開の前に見る
2. **すること**：R2 のバケットを作り（ユーザー）、ステージングを書き出し、B2 の空の D1 に戻す
3. **成功**：行の数が同じで、検索が当たる
4. **失敗したとき**：止まった手順の番号と、出た文。間に合わないときも、**書き出しが1回できること**だけは済ませる。戻す試しは 12/29 に回す

### B8. iPhone で、長い法律を開く（ユーザー。B3 のあと。10分）

1. **目的**：手元には Chrome しかなく、iPhone（Safari）では一度も見ていない。日本では iPhone で読む人が多いので、公開の前に見る
2. **すること**：iPhone の Safari で（設定 → 一般 → 情報 の iOS の番号も控える）
   1. ステージングの `/hourei` を開き、一覧から「民法」を押す。押してから第1条が読めるまでを、時計で数える。あと2回くり返す
   2. 開いてすぐ、指で大きく送ってみる。白いまま止まる、送った向きと逆に飛ぶ、がないかを見る
   3. 「目次から探す」→「第三編　債権」の中の章を1つ押す。押した章の、最初の条が画面の上に出るかを見る。**そのまま20秒待ち**、位置が動かないかを見る
   4. 少し下へ送って、読んでいる条の番号を覚える。下のメニューの「課題」を押してから、戻る。同じ条が出るかを見る。画面を読み直しても同じかを見る
   5. ステージングの `/hourei/325AC1000000100`（公職選挙法）で、1 をもう一度
3. **成功**：3秒くらいまでに第1条が読める。目次の行き先と、戻ったときの条が合っている。待っても動かない
4. **失敗したとき**：iOS の番号、かかった秒数、どの手順か、画面の録画か画像。軽くならないだけなら、公開は止めない。**違う条に出る、読んでいる所が動く、なら、Claude がこの仕組みを外す**（前と同じ重さに戻る）

---

## C. 本番を上げる（12/27〜28）

### C1. 本番の D1 を作る（ユーザーの確認のあと）

1. **目的**：本番のデータの置き場所を作る。場所はあとから変えられない
2. **すること**：`npx wrangler d1 create osrippo-production --location apac`
3. **成功**：`database_id` が出る（秘密ではない。Claude に渡してよい）
4. **失敗したとき**：出た文

### C2. Turnstile の本番のウィジェット（ユーザー）

1. **目的**：機械による登録や投稿を防ぐ。テスト用の鍵のままだと、だれでも通る
2. **すること**：Cloudflare の画面 → Turnstile → Add widget。名前 `osrippo-production`、ホスト名は `os-rippo.jp` だけ、モードは Managed
3. **成功**：サイトキー（秘密ではない。Claude に渡す）と、秘密の鍵（パスワード管理ソフトへ）が出る
4. **失敗したとき**：画面の画像（秘密の鍵は隠す）

そのあと、Claude が D1 の ID とサイトキーを入れる PR を作る。

### C3. 回数の制限を作る（ユーザー。デプロイの前）

1. **目的**：同じ回線からの連打で、サイトが重くなるのを防ぐ
2. **すること**：Cloudflare の画面 → `os-rippo.jp` → Security → Security rules → Rate limiting rules。式（Edit expression）に次を貼る。同じ IP から **10秒に20回**を超えたら **Block**、10秒

   ```
   (http.request.uri.path in {"/login" "/touroku" "/toiawase" "/kadai" "/kadai/nita" "/hourei" "/kensaku" "/houan/kaku/kaiketsu" "/login/__data.json" "/touroku/__data.json" "/toiawase/__data.json" "/kadai/__data.json" "/hourei/__data.json" "/kensaku/__data.json"})
   ```

   - `in` は完全一致。`/kadai` と書いても `/kadai/123` は数えない（意図どおり）
   - ボット対策（Bot Fight Mode）は、オンにしない
3. **成功**：規則が1つ、「Active」で並ぶ
4. **失敗したとき**：画面の画像

### C4. 秘密の値のファイルを作る（ユーザー）

1. **目的**：最初のデプロイで、コードと一緒に入れる
2. **すること**

   ```sh
   pnpm launch:secrets -- --out ~/.osrippo/production.json
   ```

   できたファイルを開き、空の値を埋める：`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`LINE_CLIENT_ID`、`LINE_CLIENT_SECRET`、`TURNSTILE_SECRET_KEY`、`CONTACT_TO`。`BETTER_AUTH_URL`（`https://os-rippo.jp`）、`BETTER_AUTH_SECRET`、`ACCOUNT_ID_SECRET`、`IP_HASH_SECRET`、`MIRROR_TOKEN` の5つは埋まっている。**中身をチャットに貼らない**

   **`ACCOUNT_ID_SECRET` の値を、パスワード管理ソフトに控える**（ほかの値も、一緒に控えておくとよい）。Cloudflare に入れたあとは読み出せず、なくすと、Worker を作り直したときに、**登録した人が全員、元のアカウントに入れなくなる**
3. **成功**：`pnpm launch:secrets -- --check ~/.osrippo/production.json` で「空の名前：なし」と出る（値は出ない）
4. **失敗したとき**：出た**名前**だけ

### C5. 出す（Claude。ユーザーの確認のあと。**昼のうちに始める。遅くとも 20時**）

1. **目的**：本番の表を作り、法律を入れ、サイトを出す
2. **すること**：最後の「手で流すとき」を、上から1つずつ流す。Claude が命令を見せ、ユーザーが「よい」と言ってから流す（この命令には、確認の言葉の守りがない）

   ステージングで `deploy:production` と同じスクリプトが最初から最後まで通っていれば、代わりに次を使える。1回目は、することと確認の言葉が出るだけ

   ```sh
   pnpm deploy:production -- --secrets-file ~/.osrippo/production.json
   pnpm deploy:production -- --secrets-file ~/.osrippo/production.json --confirm <出た言葉>
   ```

3. **成功**：当てた件数が `drizzle/` の SQL のファイルの数と同じで、`laws` が3行、取り込みとデプロイが終わり、`https://os-rippo.jp` が開く
4. **失敗したとき**：止まった命令と、出た文。**何も消さずに**、Claude と相談する。D1 を消して作り直すと決めたら、ID が変わるので、C1 と、ID を入れる PR からやり直す

終わったら、`MIRROR_TOKEN` を自宅サーバーの設定に写し、**`ACCOUNT_ID_SECRET` がパスワード管理ソフトにあることを見てから**、`~/.osrippo/production.json` を消す。

**出した直後に「サーバーの IP アドレスが見つかりません」と出るとき**：出す前にその住所を開いていると、DNS の「住所なし」という答えが最長30分残る（自宅の DNS サーバーにも残る）。待つか、DNS のキャッシュを消す。

### C6. 転送を作る（ユーザー）

1. **目的**：`www.` と日本語のドメインから、本体に来られるようにする
2. **すること**：Cloudflare の画面で
   1. `os-rippo.jp` の DNS に、`A`・名前 `www`・`192.0.2.1`・プロキシ **オン** を足す
   2. `オープンソース立法府.jp` の DNS に、`A`・`@`・`192.0.2.1` と、`A`・`www`・`192.0.2.1` を足す（どちらもプロキシ **オン**）
   3. それぞれのドメインの Rules → Redirect Rules で、規則を1つずつ作る

      | ドメイン | 式 | 転送先（Dynamic） |
      | --- | --- | --- |
      | `os-rippo.jp` | `(http.host eq "www.os-rippo.jp")` | `concat("https://os-rippo.jp", http.request.uri.path)` |
      | `オープンソース立法府.jp` | `true` | 同じ |

      301、「Preserve query string」をオン。タイプは「**動的**（Dynamic）」にする（「静的」だと、式がただの文字として転送先になる）。`os-rippo.jp` の規則の条件を「すべての受信リクエスト」にすると、本体が開かなくなる
3. **成功**：`https://www.os-rippo.jp/kadai?x=1` が `https://os-rippo.jp/kadai?x=1` に変わる。日本語のドメインでも同じ
4. **失敗したとき**：打った URL と、開いたページの画像

### C7. 最初の運営を作る（ユーザーと Claude）

1. **目的**：`/kanri` を開ける人を作る。配る招待コードは `/kanri` で作るので、**配り始める（12/29）までに済ませる**
2. **すること**：B4 と同じ流れを、本番で行う。**本番のアカウントは、普段使う Google と分けるのがおすすめ**

   1. 事務局の行と、招待コードを1つ作る（流す前に、ユーザーの確認）

      ```sh
      pnpm launch:operator -- --step code --out ~/.osrippo/production
      npx wrangler d1 execute DB --env production --remote --file ~/.osrippo/production/operator-code-nagasu.sql
      npx wrangler d1 execute DB --env production --remote --command="$(cat ~/.osrippo/production/operator-code-ato.sql)"
      ```

      最後の命令で `n` が **1**。`--file` は件数の要約しか出さないので、確かめは `--command` で流す
   2. ユーザーが `https://os-rippo.jp/login` で「Googleでログイン」を押す。登録がないので、戻ると「はじめての方の登録」の画面が出る。招待コードを入れ、お約束に同意して、「Googleで登録する」を押す。コードは `operator-code-nagasu.sql` の先頭に書いてある（画面には出ない。**チャットに貼らない**）。登録したら、`/watashi` の表示名（「参加者」と6桁。名前を付けたなら、その名前）を Claude に伝える
   3. その人を運営にする

      ```sh
      pnpm launch:operator -- --step role --name <表示名> --out ~/.osrippo/production
      npx wrangler d1 execute DB --env production --remote --command="$(cat ~/.osrippo/production/operator-role-mae.sql)"
      ```

      `n` が **1** で、`registered` が、いま登録した時刻と同じことを見る。違えば、ここで止める。合っていれば、ユーザーの確認のあとで流す

      ```sh
      npx wrangler d1 execute DB --env production --remote --file ~/.osrippo/production/operator-role-nagasu.sql
      npx wrangler d1 execute DB --env production --remote --command="$(cat ~/.osrippo/production/operator-role-ato.sql)"
      ```

      `operators` と `honnin` が、どちらも **1**
   4. `~/.osrippo/production` の `operator-` で始まるファイルを消す

3. **成功**：`https://os-rippo.jp/kanri` が開く
4. **失敗したとき**：止まった手順の番号と、出た文（コードは隠す）

### C8. 本番のログインと窓口（ユーザー）

1. **目的**：本番の鍵で、ログインと問い合わせのメールが通ることを見る。**課題や「わかる」は書かない**（試しの投稿が公開されるため）
2. **すること**
   1. **Google**：C7 と同じ Google で、ログアウト → もう一度ログイン。すでに登録した人なので、**招待コードは要らない**
   2. **LINE**：先に `/kanri` で招待コードを1つ作る（C7 のコードは1人用で、使い切っている）。ログアウトしてから、「LINEでログイン」→「はじめての方の登録」の画面でそのコードを入れて登録 → ログアウト → もう一度ログイン。Google とは**別のアカウント**になる
   3. `/toiawase` から1通送る
   4. LINE が通ったら、LINE Developers でチャネルを「公開済み」にする（**戻せない**ので、通ったあとで）
3. **成功**：2回目のログインで、それぞれ同じ表示名になる。窓口のメールが Gmail に届く
4. **失敗したとき**：止まった画面の画像と、そのときの URL の `?` より前（コードは隠す）。LINE だけが通らないときは、「LINE は隠す」と伝える（`LINE_LOGIN` を `"0"` にして出し直す。**ほかの人が LINE で登録する前に**決める）

### C8b. GitHub と Yahoo! JAPAN ID のログインを出す（ユーザーと Claude。12/27 の夜〜30。[266.md](spec/266.md)）

最初のデプロイでは、GitHub を隠したまま出す（`GITHUB_LOGIN` は `"0"`）。先に**ステージングで同じことを通してから**、本番で行う（ステージングは `GITHUB_LOGIN` が `"1"` なので、鍵を入れればボタンが出る。命令は `--env staging`）。

Yahoo! JAPAN ID も同じ手順で行う（[253.md](spec/253.md)）。アイコンはリポジトリにないので、**`pnpm build` の前に** `~/.osrippo/yahoo-icon/` の `yahoo_japan_icon_64.svg` を `src/lib/assets/yahoo.svg` へ写す（ビルドのときに入る）。Yahoo! の画面では、氏名やメールアドレスの提供を求められなければ成功。下の `GITHUB_` を `YAHOO_` に読み替える。

1. **目的**：本物の GitHub でログインできることを確かめてから、ボタンを出す
2. **すること**
   1. ユーザーが、鍵を1つずつ入れる。値を聞かれたら貼る（画面には出ない。**チャットに貼らない**）

      ```sh
      npx wrangler secret put GITHUB_CLIENT_ID --env production
      npx wrangler secret put GITHUB_CLIENT_SECRET --env production
      ```

      **1行ずつ流す**。まとめて貼ると、次の行の命令が、値として入ってしまう（`Success!` と出るので気づきにくい）。先に、提供元の画面で、本番用のアプリにコールバック URL が入っているかを見る（なければ、LINE は「400 Bad Request」で止まる）

   2. Claude が、`wrangler.jsonc` の本番の `GITHUB_LOGIN` を `"1"` にする PR を出し、ユーザーの確認のあとデプロイする（まだ一般公開の前なので、ボタンを出してから試してよい）
   3. ユーザーが、`/kanri` で招待コードを1つ作り、ログアウトしてから、「GitHub」→「はじめての方の登録」の画面でコードを入れて登録 → ログアウト → もう一度ログイン
3. **成功**：アカウントを選ぶ画面が出る（[269.md](spec/269.md) の7）。何も権限を求められない（公開の情報だけ、と出る）。登録のあとに「はじめの設定」が出る。2回目のログインで、同じ表示名になる
4. **失敗したとき**：止まった画面の画像と、そのときの URL の `?` より前。直せなければ `GITHUB_LOGIN` を `"0"` に戻して出し直す（**ほかの人が GitHub で登録する前に**決める）

### C9. 確かめ（Claude）

1. **目的**：公開する画面が、本番の URL で決まりどおりに出ることを、まとめて見る
2. **すること**：`pnpm test:launch -- --base https://os-rippo.jp --redirects`（まだなければ、設計書の9の項目を手で開いて見る）
3. **成功**：全部 ✅。1月1日より前なので、`X-Robots-Tag: noindex` が**付いている**のが正しい
4. **失敗したとき**：落ちた項目の名前と、開いた URL

### C10. 自宅サーバーのタイマー（Claude。ユーザーの確認のあと）

1. **目的**：バックアップを毎晩、法律の同期を毎日（読める法律は週1回）、人の手なしで流す
2. **すること**
   1. **動かす場所を分ける**。開発の作業ツリーは、ブランチや書きかけの変更で中身が変わるので使わない。`main` だけを置く場所を作る（コードを上げるときは、ここで `git fetch && git switch --detach origin/main && pnpm install --frozen-lockfile`）

      ```sh
      git -C ~/osrippo worktree add --detach ~/osrippo-batch origin/main
      cd ~/osrippo-batch && pnpm install --frozen-lockfile
      ```

   2. **同期の設定ファイルを作る**（ユーザー）。API トークンの権限は、アカウントの「D1：編集」と「Workers スクリプト：編集」の2つ（2026-12-27 に、これで両方の同期が通った）。値は画面に出ない

      ```sh
      install -m 600 /dev/null ~/.osrippo-sync.env
      read -rs token && printf 'CLOUDFLARE_API_TOKEN=%s\n' "$token" > ~/.osrippo-sync.env && unset token
      printf 'CLOUDFLARE_ACCOUNT_ID=%s\nOSRIPPO_PRODUCTION_BATCH=1\n' '<アカウント ID>' >> ~/.osrippo-sync.env
      ```

      - **`OSRIPPO_PRODUCTION_BATCH=1` は、このファイルだけに書く**。`.bashrc` やバックアップの設定には書かない（手で流すときまで、確認の言葉がいらなくなるため）。効くのは `sync:laws` と `sync:readable` だけ
      - バックアップの設定（`~/.osrippo-backup.env`）は、[backup.md](backup.md) の1で作る
      - **サイトを出し直したら、`~/osrippo-batch` も、1 の命令で上げる**
   3. **先に、手で1回ずつ流す**（ユーザーの確認のあと。タイマーと同じ命令。かっこの中だけに設定が効く）

      ```sh
      cd ~/osrippo-batch
      (set -a; . ~/.osrippo-sync.env; set +a; pnpm sync:laws --env production --remote); echo "終了コード $?"
      (set -a; . ~/.osrippo-sync.env; set +a; pnpm sync:readable --env production --remote); echo "終了コード $?"
      ```

   4. `crontab -e` に足す。1行目の PATH は、`dirname "$(command -v pnpm)"` で出たフォルダを先頭に書く（Node も同じ所にある。すでに PATH の行があれば、そこに足す）

      ```
      PATH=<pnpm のあるフォルダ>:/usr/local/bin:/usr/bin:/bin
      0 2 * * * cd ~/osrippo-batch && set -a && . ~/.osrippo-sync.env && set +a && pnpm sync:laws --env production --remote >> ~/osrippo-sync.log 2>&1 || echo "失敗 $(date)" >> ~/osrippo-sync.log
      30 5 * * 0 cd ~/osrippo-batch && set -a && . ~/.osrippo-sync.env && set +a && pnpm sync:readable --env production --remote >> ~/osrippo-sync.log 2>&1 || echo "失敗 $(date)" >> ~/osrippo-sync.log
      30 4 * * * cd ~/osrippo-batch && set -a && . ~/.osrippo-backup.env && set +a && pnpm backup --env production --bucket osrippo-backup >> ~/osrippo-backup.log 2>&1 || echo "失敗 $(date)" >> ~/osrippo-backup.log
      ```

3. **成功**
   - 3 で、`つなぐ先：本番の D1` のあとに `同期が終わりました`（読める法律は `取り込みが終わりました`）、`書いた行 ○行、○秒`、`終了コード 0`。変わった法律がなければ、0行でも正しい
   - 翌朝、`tail -n 20 ~/osrippo-sync.log` に同じ表示があり、「失敗」の行がない。R2 に、日付のファイルがある
4. **失敗したとき**：`tail -n 40 ~/osrippo-sync.log`（バックアップは `~/osrippo-backup.log`）の中身（トークンが出ていれば隠す）。間に合わないときは、毎日1回、手でバックアップを流す

   | 記録に出た文 | 意味と、すること |
   | --- | --- |
   | `--confirm production-…` | 印が効いていない。`~/.osrippo-sync.env` に `OSRIPPO_PRODUCTION_BATCH=1` があるかを見る |
   | `pnpm: not found`、`node: not found` | crontab の PATH が違う |
   | `D1 の ID が、まだ仮の値です` | `~/osrippo-batch` の `main` が古い。1 の命令で上げる |
   | `つながらなかったので、止まりました` | e-Gov か D1 が止まっている。次の回を待つ。続くなら相談する |
   | `同期に失敗した法令`、`取り込みに失敗した法令` | その法律だけの失敗。ほかは済んでいる。2回続けて同じ法律が出たら相談する |
   | 認証や権限の失敗（`Authentication`、`10000` など） | トークンの期限か権限。B3 で控えた権限と比べる |

   1月のあいだは、週に1回、この2つの記録を見る（自動の知らせは、まだない）

### C11. 運営が用意した課題を入れる（Claude。#399）

1. **目的**：課題が0件に見えないよう、運営が用意した課題を3つ置く。文は `src/lib/deploy/office-issues.ts`
2. **すること**：札を出すコードを上げたあとに、次を流す（`nagasu` の前に、ユーザーの確認）。ステージングでは `--env staging` にする

   ```sh
   pnpm launch:issues -- --out ~/.osrippo/production
   npx wrangler d1 execute DB --env production --remote --command="$(cat ~/.osrippo/production/issues-mae.sql)"
   npx wrangler d1 execute DB --env production --remote --file ~/.osrippo/production/issues-nagasu.sql
   npx wrangler d1 execute DB --env production --remote --command="$(cat ~/.osrippo/production/issues-ato.sql)"
   ```
3. **成功**：前の `n` が **1**、あとの `n` が **3** と **9**。`/kadai` に、「運営が用意した課題」の札の付いた課題が3つ並ぶ
4. **失敗したとき**：出た文。流し直しても、同じ課題は増えない。引っ込めるときは、その課題のページの「運営の画面」へのリンク（`/kanri?issue=<番号>`）から非表示にする

---

## D. 公開の日（12/31〜1/1）

### D1. 公開するかを決める（ユーザー。12/31 18時まで）

1. **目的**：足りないまま公開しない
2. **すること**：次が全部そろっているかを見て、「公開する」と伝える
   - [ ] 規約とプライバシーポリシーが載っている
   - [ ] 本番で Google のログインが通った
   - [ ] 窓口のメールが届いた
   - [ ] 非表示、停止、解除が使える
   - [ ] バックアップが1回取れた
   - [ ] C9 が全部 ✅
   - [ ] #278（1月の委員長を1月のはじめに選ぶ）が本番に出ている。**1月1日 0:01 の毎日の処理より前**に要る（遅れると、12月の選挙の結果で1月の委員長が決まりうる）
3. **成功**：全部に印が付く。何もしなくても、0:00 に切り替わる
4. **失敗したとき（そろわないとき）**：足りない項目を伝える
   - **規約だけがないとき**：次を流して `1` を入れ、閲覧だけで公開する（出し直さない。18時を過ぎてもできる）。ログインの画面に「いま、新しい登録を止めています。」と出ることを見る

     ```sh
     npx wrangler secret put SIGNUP_CLOSED --env production
     ```

     規約が載ったら `npx wrangler secret delete SIGNUP_CLOSED --env production` で戻す。1月21日までに戻せそうになければ、1月の特例を2月に移すかを決める
   - **ほかがないとき**：Claude と相談する

### D2. デプロイを止める（ユーザーと Claude。18時から）

1. **目的**：公開の直前に、新しい失敗を入れない
2. **すること**：ここからはデプロイしない。直すのは、個人情報が漏れる、データが壊れる、サイトが開かない、のときだけ
3. **成功**：`npx wrangler deployments list --env production` のいちばん新しい時刻が、18時より前
4. **失敗したとき**：見つけた問題と、開いた URL。直すかどうかは、ユーザーが決める

### D3. 戻り先を控える（Claude）

1. **目的**：公開のあとで壊れたときに、公開の前の状態へ戻せるようにする
2. **すること**

   ```sh
   npx wrangler d1 time-travel info DB --env production
   npx wrangler deployments list --env production
   ```

3. **成功**：ブックマークの値と、いまの版の番号を、時刻と一緒に控えた
4. **失敗したとき**：出た文。控えられなければ、バックアップを1回流しておく

### D4. 切り替わりを見る（Claude。1/1 0:10 か、朝）

**夜中に起きている必要はない**。どれも時刻で変わる。

1. **目的**：検索に載る状態に切り替わり、招待コードは要るままなことを見る（要る・要らないは、時刻では変わらない。#274）
2. **すること**：`pnpm test:launch -- --base https://os-rippo.jp`。まだなければ、次を手で見る

   ```sh
   curl -sI https://os-rippo.jp/ | grep -i x-robots-tag      # 何も出なければ、外れている
   ```

   ブラウザで `https://os-rippo.jp/touroku?p=google` を開き、招待コードの欄が**ある**ことを見る。Cloudflare の画面の Workers → `osrippo-production` → Settings → Trigger Events で、0:01 の Cron を見る
3. **成功**：`X-Robots-Tag` が**ない**。招待コードの欄がある。0:01 の Cron が Success
4. **失敗したとき**：出た文と、開いた画面の画像。招待コードの欄がないなら、`/unei` の「招待コードの切り替え」に出ている日時も

そのあとで告知する。

### D5. 招待コードを要らなくするとき（ユーザー。1月の途中か2月。決めたとき）

1. **目的**：だれでも登録できるようにする。日時では変わらないので、決めた人が切り替える
2. **すること**：`/kanri` の「招待コード」で、確かめのチェックを入れて「招待コードを要らなくする」を押す。出し直しは要らない
3. **成功**：`/touroku?p=google` から招待コードの欄が消え、`/unei` の「招待コードの切り替え」に日時が載る。戻すときも、同じ所で「招待コードを要るようにする」を押す
4. **失敗したとき**：出た文と、開いた画面の画像。登録を急いで全部止めるなら、上の「D1. 公開するかを決める」の `SIGNUP_CLOSED` の命令を使う

---

## E. 委員会と法律を足す（12/29〜30 と 1/2）

設計は [spec/251.md](spec/251.md) の「委員会を分ける」。**SQL を流すだけで、出し直しは要らない**（委員会を分けるコードが、C5 までに上がっている前提。上がっていなければ、先に出す）。

- どれも、**ステージングで先に流し、時間を測ってから、本番に流す**。流す前に、毎回ユーザーの確認を取る
- 流しているあいだ、D1 がほかの要求に応えないことがある。手元では6秒（3.8MB）。**0:01 の会期の処理と、毎日の同期、バックアップの時間を避け、人の少ない朝に流す**
- 道具は D1 につながない。フォルダは、リポジトリの外（ここでは `~/.osrippo`）

### E0. 予行（Claude。12/31 まで）

1. **目的**：1月2日の作業を、1月1日の改正が「現行」になった形のデータで、手元で通しておく
2. **すること**：手元の D1 の写しに、委員会2、委員会3（予行）の順に流す

   ```sh
   pnpm launch:add-law -- --committee 2 --fetch --data ~/.osrippo/e-gov-tasu      # e-Gov を読む。約1分
   pnpm launch:add-law -- --committee 3 --fetch --data ~/.osrippo/e-gov-tasu      # 約20秒
   pnpm launch:add-law -- --committee 2 --data ~/.osrippo/e-gov-tasu --out ~/.osrippo/yoko-2
   pnpm launch:add-law -- --committee 3 --data ~/.osrippo/e-gov-tasu --out ~/.osrippo/yoko-3 --as-of 2027-01-01
   rm -rf ~/.osrippo/yoko-d1                                                      # 前の写しが残っていると、その中に写ってしまう
   cp -r ~/.osrippo/torikomi ~/.osrippo/yoko-d1
   npx wrangler d1 execute DB --local --persist-to ~/.osrippo/yoko-d1 --file ~/.osrippo/yoko-2/tasu.sql
   npx wrangler d1 execute DB --local --persist-to ~/.osrippo/yoko-d1 --file ~/.osrippo/yoko-3/yoko-tasu.sql
   npx wrangler d1 execute DB --local --persist-to ~/.osrippo/yoko-d1 --command "$(cat ~/.osrippo/yoko-3/yoko-ato.sql)"
   ```

3. **成功**：「いまの版は 2027-01-01 施行」と出る。最後の数字が `yoko-ato.kitai.json` と同じ
4. **失敗したとき**：出た文
5. **戻し方**：手元の写し（`~/.osrippo/yoko-d1`）を消すだけ
6. **注意**：`yoko-` で始まるファイルは、本番とステージングに流さない。予行した D1 で `sync:laws` を流すと、政治資金規正法は「固定の版が施行済みではありません」で失敗する見込み（本物の e-Gov では、まだ施行前のため）

### E1. 「はたらく・つくる」を足す（Claude。12/29〜30。ユーザーの確認のあと）

1. **目的**：労働基準法と著作権法を、改正できる法律にする
2. **すること**：リポジトリで流す。`<env>` は、先に `staging`、次に `production`

   ```sh
   T=~/.osrippo/tasu-2-<日付>
   pnpm launch:add-law -- --committee 2 --fetch --data ~/.osrippo/e-gov-tasu     # 流すその日に取る。2日を過ぎると、次で断られる
   pnpm launch:add-law -- --committee 2 --data ~/.osrippo/e-gov-tasu --out $T
   npx wrangler d1 time-travel info DB --env <env>                               # 戻り先を控える
   npx wrangler d1 execute DB --env <env> --remote --command "$(cat $T/mae.sql)"     # 前の確かめ。全部 0
   npx wrangler d1 execute DB --env <env> --remote --command "$(cat $T/kurabe.sql)"  # 控える
   npx wrangler d1 execute DB --env <env> --remote --file $T/tasu.sql
   npx wrangler d1 execute DB --env <env> --remote --command "$(cat $T/kurabe.sql)"  # 控えたものと同じ
   npx wrangler d1 execute DB --env <env> --remote --command "$(cat $T/ato.sql)"     # ato.kitai.json と同じ
   pnpm sync:laws --env <env> --remote
   ```

   - **作った `tasu.sql` を、日をあけて流さない**。期限を見るのは作るときだけなので、流す日が変わったら `--fetch` から作り直す
   - 本番の `sync:laws` は、1回目は確認の言葉を出すだけで、何も変えない。出た `--confirm production-…` を付けて、もう一度流す

   そのあと画面で、`/iinkai`、`/hourei`、`/hourei/rodokijun`、`/if/hourei/322AC0000000049` を見る。ステージングでは、労働基準法の下書きも1つ作る（**本番では作らない**。下書きは、だれでも読めるため）
3. **成功**：上の右に書いたとおり。`sync:laws` が「同期が終わりました」で終わる。`/iinkai` に、2つの委員会と対象の法律が出る
4. **失敗したとき**：出た文と、`mae.sql` の結果

   | `mae.sql` で 0 でない欄 | 意味と、すること |
   | --- | --- |
   | `base_missing` | 対象3法がそろっていない。最初の `seed.sql` か `zenbu.sql` が途中 |
   | `already_added` | もう足してある（引っ込めてあるときも）。`ato.sql` を見て、合っていれば終わり。`laws` だけが足りなければ、`dasu.sql` を流す |
   | `ids_used` | 使う番号に、ほかの法律の行がある。流さずに相談する |
   | `name_differs` | 同じ番号の委員会が、ほかの名前である。流さずに相談する |
   | `bills_exist` | この法律の法案がもうある。流さずに相談する |

   - `NOT NULL constraint failed: laws.…` は、上のどれかで1文目が止まった印。何も変わっていない
   - **途中で止まったとき**：本物の D1 では、`--file` が失敗すると、流す前の状態に戻る（[公式](https://developers.cloudflare.com/d1/get-started/)）。もし途中の行が残っていても、同じ `tasu.sql` をもう一度流せば、前の回の行を消してから入れ直す（翌日でも通る）。途中の行が残っているあいだは、書く画面と委員会の一覧には出ないが、検索と法令のページには出ることがある
   - `kurabe.sql` は、流しているあいだに入った票や投稿のぶんだけ増えることがある。`revisions`、`provisions`、`versions` は、必ず同じ
5. **戻し方**：法案がまだなければ、`kakusu.sql` で引っ込める（書く画面と委員会の一覧から消える。法律のページと毎日の同期は残る。法案があるときは、何も起きない）。もう一度出すのは `dasu.sql`。**`tasu.sql` は流し直さない**（流しても1文目で止まる）

   ```sh
   npx wrangler d1 execute DB --env <env> --remote --command "$(cat $T/kakusu.sql)"
   npx wrangler d1 execute DB --env <env> --remote --command "$(cat $T/dasu.sql)"
   ```

   データが壊れたときは、控えた戻り先へタイムトラベル（`docs/backup.md` の A）。**そのあとの全部の書き込みが消える**ので、公開のあとは、先に相談する

### E2. 「政治とお金」を足す（Claude。1/2 の朝。ユーザーの確認のあと）

1. **目的**：政治資金規正法を、1月1日の改正のあとの条文から始まる形で足す
2. **すること**：E1 と同じ。`--committee 3`、フォルダは `tasu-3-<日付>`。**`--as-of` は付けない**。画面は `/hourei/seijishikin`、`/if/hourei/323AC1000000194` を見る
3. **成功**：道具が「いまの版は 2027-01-01 施行」と出す。あとは E1 と同じ
4. **失敗したとき**：E1 と同じ。「e-Gov の「現行」が、まだ 2026-01-01 施行の版です」と出たら、e-Gov の切り替わりがまだ。何も作っていない。昼と夜に `--fetch` からやり直す。**1月の発議の締切は14日**なので、数日遅れてもよい
5. **戻し方**：E1 と同じ（`tasu-3-<日付>` の `kakusu.sql` と `dasu.sql`）

間に合わないときは、E1 も 1/2 に回す。E1 と E2 は、どちらを先に流してもよい。

---

## 困ったとき

| 起きたこと | すること |
| --- | --- |
| 出したあとで壊れた（2回目から） | `npx wrangler rollback --env production`。表は戻さなくてよい |
| 最初のデプロイで壊れた | 直して出し直す。すぐ隠すなら、Cloudflare の画面で Worker のカスタムドメインを外す |
| データが壊れた | `docs/backup.md` の A（タイムトラベル）。戻すと、そのあとの書き込みは消える |
| 登録が荒れた | `npx wrangler secret put SIGNUP_CLOSED --env production` で `1` を入れる（出し直さない）。ひどい人は止める（`docs/teishi-kijun.md`） |
| 「Error 1102」が出る | 有料プランに切り替えたあとで、出し直したかを見る |
| D1 が「daily row write limit」で止まった | 無料プランのまま取り込んだ。有料に切り替えれば、数分で戻る |

## 手で流すとき（最初のデプロイは、これで行う）

1つずつ流し、出た文を見てから次へ進む。どれも、ユーザーの確認のあと。`main` の最新で、変更がない状態から始める。

**1. 表を作り、空であることを見る**

```sh
npx wrangler d1 migrations apply DB --env production --remote
npx wrangler d1 execute DB --env production --remote --command="SELECT name FROM sqlite_schema WHERE type = 'trigger'"   # 7つ
npx wrangler d1 execute DB --env production --remote --command="SELECT count(*) AS n FROM laws"                          # 0 のときだけ次へ
```

**2. 法律を入れる。道1か道2の、どちらか一方だけ**

**本番では道2を使う**（2026-12-24 に決定）。ステージングの日の夕方、e-Gov の API が30分以上ほとんど応えず、道1は一覧を読む所で止まった。道2は e-Gov が止まっていても流せ、空の D1（`osrippo-try`）に 228MB を**40秒**で入れられた。

**12/27 に流すのは `~/.osrippo/production-1226/zenbu.sql`**（2026-12-26 の e-Gov の版。附則・別表が入り、320MB。マイグレーションは 0049 まで）。空の手元の D1 に52秒で入り、元と行数が同じだった：`laws` 3、`readable_laws` 2,106、`readable_articles` 98,317、`readable_extras` 43,290、`hits` 9,984。

| | 道1：本番の D1 につないで取り込む | 道2：手元で取り込んで、まとめて入れる |
| --- | --- | --- |
| 使うとき | B3 で `--env --remote` の取り込みが通った | 取り込みの引数の PR が間に合わない、B3 で通らなかった |
| 流す SQL | `seed.sql`（対象3法だけ） | `zenbu.sql`（対象3法、読める法律、検索の索引の全部） |
| 時間 | B3 で測った値 | 手元で約41分（前の日までに済ませる）と、流す時間（`zenbu.sql` は320MB。空の手元の D1 で52秒。本物では、228MB のときに40秒） |

**両方は流さない**。どちらの SQL も空の D1 が前提で、2つ目は1文目で止まる（何も変わらない）。

道1：

```sh
pnpm launch:seed -- --out ~/.osrippo/production
npx wrangler d1 execute DB --env production --remote --file ~/.osrippo/production/seed.sql
pnpm sync:laws --env production --remote
pnpm sync:readable --env production --remote
```

`pnpm sync:…` は、1回目は、することと確認の言葉を出すだけ（D1 は読むだけ）。ユーザーが見て「よい」と言ったら、その言葉を `--confirm` で付けて、もう一度流す。`--limit` も言葉に入るので、同じ引数で流す。途中で止まったら、もう一度言葉なしで流して、出た言葉を使う（D1 の行の数が変わっていれば、前の言葉は使えない）。コミットしていない変更があると、本番には流せない。済んだ分は飛ばして、続きから進む。

道2。上の5つは手元だけで動き、本番には触れない（12月24日に始めておく）：

```sh
npx wrangler d1 migrations apply DB --local --persist-to ~/.osrippo/torikomi
pnpm launch:seed -- --out ~/.osrippo/local
npx wrangler d1 execute DB --local --persist-to ~/.osrippo/torikomi --file ~/.osrippo/local/seed.sql
pnpm sync:laws --persist-to ~/.osrippo/torikomi
pnpm sync:readable --persist-to ~/.osrippo/torikomi                                # 約41分。失敗した法律があれば、もう一度流す
pnpm launch:seed -- --from ~/.osrippo/torikomi --out ~/.osrippo/production          # zenbu.sql ができる
npx wrangler d1 execute DB --env production --remote --file ~/.osrippo/production/zenbu.sql      # 12/27 は ~/.osrippo/production-1226/zenbu.sql
```

- **日をあけて流し直すとき**：取り込みは 2026-12-23 に `~/.osrippo/torikomi` で済んでいる。`pnpm sync:laws` と `pnpm sync:readable` を同じ `--persist-to` でもう一度流せば、変わった法律だけを読む（ほかは一覧を読むだけ）。そのあと `launch:seed --from` で作り直す
- `launch:seed` は、前のファイルを上書きしない。前の `zenbu.sql` を消すか、別の `--out` にする
- 途中で止まると、一時の表 `osrippo_large_value` が残ることがある（100KB を超える条を分けて入れるための表）。残っても、次に流すときに作り直し、バックアップにも入らない

**3. 入ったことを見る**

```sh
npx wrangler d1 execute DB --env production --remote --command="SELECT (SELECT count(*) FROM laws) AS laws, (SELECT count(*) FROM readable_laws) AS readable, (SELECT count(*) FROM readable_articles) AS articles, (SELECT count(*) FROM readable_extras) AS extras, (SELECT count(*) FROM readable_search WHERE readable_search MATCH '\"次の各号\"') AS hits"
```

`laws` が3、`readable` が約2,100、`articles` が約98,000、`extras` が約43,000、`hits` が0でない。

**4. 出す**

```sh
pnpm build
npx wrangler deploy --env production --secrets-file ~/.osrippo/production.json   # 2回目からは --secrets-file なし
```

SQL が「NOT NULL constraint failed: laws.…」で止まったら、空の D1 ではない。消したり流し直したりせずに、中を見る。
