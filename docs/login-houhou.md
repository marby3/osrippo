# ログイン方法を外す（運営の手順）

自分で足したログイン方法を外す画面は、まだありません（[spec/269.md](spec/269.md) の1）。**覚えのないログイン方法が足された**と問い合わせがあったときだけ、運営者がデータベースで外します。

**本番に流すのは、毎回、運営者（このサイトの責任者）の確認を取ってからです。**

「使わなくなったから外したい」には、公開のあとで画面を作るまで待ってもらいます。外したサービスで新しいアカウントを作ると、同じ採決にもう一度投票できるためです。

## 1. 本人を確かめる

[taikai.md](taikai.md) の「2. 本人を確かめる」と同じ。ただし、**ログイン中に送られただけでは足りません**。乗っ取った人も、ログイン中だからです。登録した月、使っているサービス、投稿や票も、ログインしていれば画面で見えるので、聞いても確かめになりません。

画面のどこにも出ない、**登録に使った招待コード**を答えてもらい、記録と比べます。

```sh
npx wrangler d1 execute DB --env <環境> --remote --command="SELECT code FROM invite_uses WHERE user_id = '<内部の番号>'"
```

答えられないか、招待コードなしで登録した人のときは、外しません。乗っ取りが疑わしければ、アカウントを止めて（`docs/teishi-kijun.md`）、被害が広がらないようにしてから相談します。コードは、返信にも記録にも書きません。

## 2. 付いているログイン方法を見る

```sh
npx wrangler d1 execute DB --env <環境> --remote --command="SELECT id, provider_id, datetime(created_at / 1000, 'unixepoch', '+9 hours') AS added FROM account WHERE user_id = '<内部の番号>' ORDER BY created_at"
```

いちばん古い行が、登録したときのものです。足した日時が、本人に覚えのない時刻と合うかを見ます。合わなければ、外しません。

## 3. 外して、全部の端末からログアウトさせる

行の番号は、2 で見た `id` です。いちばん古い行と、最後の1つは外さない形にしてあります。

```sh
npx wrangler d1 execute DB --env <環境> --remote --command="DELETE FROM account WHERE id = '<行の番号>' AND user_id = '<内部の番号>' AND created_at > (SELECT min(a.created_at) FROM account a WHERE a.user_id = '<内部の番号>'); DELETE FROM session WHERE user_id = '<内部の番号>'"
```

2 をもう一度流し、その行だけが消えたことを見ます。

## 4. 本人に伝える

- 登録に使ったサービスで、もう一度ログインすること
- そのサービス（Google など）のパスワードを変え、二段階認証を使うこと
- 乗っ取られていたあいだの投稿と票：投稿は非表示にできること。票は、締切の前なら本人が入れ直せること
