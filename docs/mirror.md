# 公開ミラーの設定の手順

会期が確定するたびに、IF世界の法令を GitHub の公開リポジトリへ書き出す仕組み（Issue #155）の、最初に一度だけする設定です。決めたことは [docs/spec/155.md](spec/155.md) にあります。

流れは次のとおりです。

0. 公開リポジトリが空なら、はじめに**最初の会期の前の現行法**を1つ目のコミットにする（Issue #232。会期がまだ1つも終わっていなくても書く）。次の会期のコミットとの差分に、その会期で変わった条だけが出る
1. 会期の処理が終わると、Worker の書き出しの入口（`/mirror`）が、確定した会期の IF世界の法令を返すようになる
2. 自宅サーバー（MS-R1）のバッチが、毎日その入口を読み、まだ書き出していない会期を古い順に、会期ごとに1コミットする
3. バッチがコミットを GitHub の公開リポジトリへ押す

## 1. 公開リポジトリを作る

**サービスの運営者の手作業です**（Issue #232 基準4）。1〜3 の設定と、4 の「押さずに流す」までは、いつ済ませても構いません。**初めて押すのは、公開のときに足す法律を全部足したあと**（2027年1月は、1月2日に政治資金規正法を足したあと。[docs/launch.md](launch.md)）にします。1つ目のコミットに入るのは、そのときに対象になっている法律だけで、あとから足した法律は、次の会期のコミットに丸ごと「増えたファイル」として出るためです。足す前に試しで流したときは、`~/osrippo-if-laws` を消して、取り直してから流します（押していなければ、公開されたものはありません）。

1. GitHub で、空の公開リポジトリを作る（名前の案：`osrippo-if-laws`）。README・ライセンス・.gitignore は付けない（バッチが書く）
2. 説明の欄に「オープンソース立法府の IF世界の法令（架空の法令。CC BY 4.0）」と書く

## 2. 押すための鍵を作る

自宅サーバーで、このリポジトリにだけ押せる鍵（デプロイキー）を作ります。

1. 自宅サーバーで鍵を作る

   ```sh
   ssh-keygen -t ed25519 -N '' -C osrippo-mirror -f ~/.ssh/osrippo-mirror
   ```

2. GitHub の公開リポジトリの Settings → Deploy keys → Add deploy key で、`~/.ssh/osrippo-mirror.pub` の中身を貼り、**Allow write access に印を付けて**保存する
3. 自宅サーバーの `~/.ssh/config` に、この鍵を使う名前を足す

   ```
   Host github-osrippo-mirror
     HostName github.com
     User git
     IdentityFile ~/.ssh/osrippo-mirror
     IdentitiesOnly yes
   ```

4. 公開リポジトリを自宅サーバーに置く（`<アカウント>` は GitHub のアカウント名）

   ```sh
   git clone github-osrippo-mirror:<アカウント>/osrippo-if-laws.git ~/osrippo-if-laws
   ```

   空のリポジトリなので「empty repository」と出ますが、そのままで構いません。

## 3. MIRROR_TOKEN を入れる

書き出しの入口のトークンです。Worker と自宅サーバーに同じ値を入れます。

1. 長いランダムな値を作る

   ```sh
   openssl rand -hex 32
   ```

2. Worker に入れる（本番は `--env staging` を外す）

   ```sh
   npx wrangler secret put MIRROR_TOKEN --env staging
   ```

3. 自宅サーバーでは、本人だけが読めるファイルに置く。値はシェルの履歴に残らないよう、画面に出さずに入力する（`read` のあとで値を貼り、Enter を押す）

   ```sh
   install -m 600 /dev/null ~/.osrippo-mirror.env
   read -rs token && printf 'MIRROR_TOKEN=%s\n' "$token" > ~/.osrippo-mirror.env && unset token
   ```

`MIRROR_TOKEN` を入れていない Worker では、入口はいつも 401 を返します（書き出しを使わない環境では入れなくて構いません）。

## 4. 一度、押さずに流す

このリポジトリ（osrippo）を置いた場所で、押さない指定を付けて流し、中身を確かめます。

```sh
set -a; . ~/.osrippo-mirror.env; set +a
pnpm mirror --repo ~/osrippo-if-laws --url https://<Worker の URL> --no-push
git -C ~/osrippo-if-laws log --oneline
```

- 初めて流すと「書き出したもの：最初の会期の前の現行法」と出て、コミットが1つできます。確定した会期があれば、続けてその会期のコミットもできます
- 2回目からは、新しく確定した会期がなければ「新しく確定した会期はありません」と出て、何もしません
- `/mirror/start：404` で止まるときは、つないだ先に対象の法律が入っていません
- コミットができていれば、`--no-push` を外してもう一度流すと押します（続きの会期がなくても、押していないコミットは押します）

## 5. 毎日流す

会期の処理（Cron）は日本時間の 0時1分に走ります。そのあと、たとえば 3時に流します。`crontab -e` に次の2行を足します（パスは自宅サーバーの置き場所に合わせる）。cron の PATH にはふつう `node` と `pnpm` がないので、1行目で足します（`which node pnpm` で出たフォルダを書く）。

```
PATH=/home/<ユーザー>/.local/share/pnpm:/usr/local/bin:/usr/bin:/bin
0 3 * * * cd ~/osrippo && set -a && . ~/.osrippo-mirror.env && set +a && pnpm mirror --repo ~/osrippo-if-laws --url https://<Worker の URL> >> ~/osrippo-mirror.log 2>&1
```

Docker Compose で動かす場合も、中身は同じです（`MIRROR_TOKEN` を環境変数で渡し、鍵とリポジトリを読めるようにする）。

## 困ったとき

- **401 で止まる**：Worker と自宅サーバーの `MIRROR_TOKEN` が違う
- **会期が進まない**：確認中の法案がある会期で止まります。運営の画面で確定か無効にすると、次の日に進みます。現実の改正の取り込みに失敗した法令がある会期でも止まります（次の日の Cron でやり直します）
- **「ミラーのリポジトリではありません（コミットがなく、中身があります）」で止まる**：初めて流したときに、コミットの前で落ちています。`~/osrippo-if-laws` を消し、公開リポジトリから取り直して（2 の4）、もう一度流す
- **押せない**：デプロイキーに Allow write access の印があるか、`ssh -T github-osrippo-mirror` で確かめる。押せなかったコミットは、次に流したときに押します
- **やり直したい**：`~/osrippo-if-laws/.osrippo-mirror` に最後に書き出した会期が入っています（現行法だけなら `start`）。公開したコミットは消さず、続きから進めてください（履歴から消すのは、下の「非表示にした法案の条文を消す」のときだけ）

## 非表示にした法案の条文を消す

運営が法案を非表示にすると、次の会期の書き出しから、その法案の条文は「運営が非表示にしました」に、新法の法令名は「運営が非表示にした法律」に置き換わります（[docs/spec/231.md](spec/231.md) の S）。条のファイルは残ります。それまでは、書き出し済みの最新の中身に本文が残ります。

### すぐ消す（最新の中身だけ）

次の会期を待たずに、最後に書き出した会期を、伏せた中身で書き出し直します。人が中身を確かめてから押します。

1. 毎日のバッチ（5. の crontab の行）を止める
2. 最後に書き出した会期の、1つ前の会期を調べる

   ```sh
   git -C ~/osrippo-if-laws log --format='%h %s' -2
   cat ~/osrippo-if-laws/.osrippo-mirror
   ```

3. `.osrippo-mirror` を1つ前の会期（例：`2027-03`）に書きかえてコミットする。1つ目の会期しか書き出していなければ、会期の代わりに `start`（最初の会期の前の現行法）と書く

   ```sh
   echo 2027-03 > ~/osrippo-if-laws/.osrippo-mirror
   git -C ~/osrippo-if-laws commit -am '書き出し直しの準備'
   ```

4. 押さずに流し、消したい文が残っていないことを確かめる

   ```sh
   set -a; . ~/.osrippo-mirror.env; set +a
   pnpm mirror --repo ~/osrippo-if-laws --url https://<Worker の URL> --no-push
   git -C ~/osrippo-if-laws grep -n '<消したい文の一部>'
   ```

   何も出なければ消えています
5. `--no-push` を外してもう一度流して押し、バッチを戻す

前のコミットには本文が残ります。

### git の履歴からも消す

公開済みの履歴を書きかえて、強制的に押す作業です。**自動では行わず、人が手作業で行います。始める前に、消す範囲（どの会期の、どのファイルか）と、強制的に押すことを、サービスの運営者に確かめてください。元には戻せません。**

1. 先に「すぐ消す」を済ませ、毎日のバッチを止めておく
2. 公開リポジトリの写しを、控え（`git clone --mirror`）と、作業用（ふつうの `git clone`）に1つずつ取る。`~/osrippo-if-laws` では作業しない
3. [git-filter-repo](https://github.com/newren/git-filter-repo) で、作業用の写しの中の消したい文を置き換える。`replace.txt` には、消したい文を1行に1つ書く（`消したい文==>運営が非表示にしました`）

   ```sh
   git -C <作業用の写し> filter-repo --replace-text replace.txt
   ```

4. すべてのコミットに残っていないことを確かめる

   ```sh
   git -C <作業用の写し> log --all --oneline -S'<消したい文の一部>'
   ```

5. filter-repo は押す先の設定を消すので、付け直してから、すべてのブランチとタグを強制的に押す（`git push --force` だけだと、いまのブランチしか書きかわらない）

   ```sh
   git -C <作業用の写し> remote add origin <公開リポジトリ>
   git -C <作業用の写し> push --force --all origin
   git -C <作業用の写し> push --force --tags origin
   ```

   取り直した写しに残っていないことを確かめる。残っていれば、作業用の写しに取っていないブランチがあるので、控えは消さずに止める

   ```sh
   git clone --mirror <公開リポジトリ> <確かめ用の写し>
   git -C <確かめ用の写し> log --all --oneline -S'<消したい文の一部>'
   ```

6. `~/osrippo-if-laws` を消して公開リポジトリから取り直す（古い履歴が残っていると、次に流したときに押せないか、本文が戻るため）
7. `replace.txt` と3つの写しを消し、バッチを戻す

すでに複製（fork や clone）されたもの、GitHub に残る古いコミットの表示、検索サイトの写しは、この手順では消えません。GitHub に残る分は、GitHub のサポートに消去を頼みます。
