// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { createAuth } from '#lib/server/auth.ts';

type Auth = ReturnType<typeof createAuth>;

declare global {
	namespace App {
		interface Error {
			/** コードが error() に日本語で付けた文。番号ごとの説明の代わりに出す（src/hooks.server.ts の handleError が入れる。Issue #287） */
			detail?: string;
		}
		interface Locals {
			/** 使うときに初めて作る（ログインの設定がなくても閲覧は動く） */
			auth: () => Auth;
			/** ログインしていなければ null */
			user: Auth['$Infer']['Session']['user'] | null;
			/** 表示の設定（Cookie から。Issue #129） */
			display: import('#lib/domain/display.ts').Display;
			/** この要求の登録で1人分を使った招待コード（user.create の before が入れ、after が消す。残っていれば、登録に失敗したので戻す。docs/spec/274.md 決めたこと2） */
			invite?: string;
			/** この要求の登録で同意を確かめたお約束の版（user.create の before が入れ、after が記録する。Issue #200） */
			agreement?: string;
		}
		interface PageData {
			/** ヘッダーの「運営の画面」と、対応が要るものの件数（Issue #289）。役職のない人のデータには、この名前も入れない */
			kanri?: { count: number };
			/** IF法律を扱うページ。ヘッダーの中に「架空の法律です」の印を出す。ページの load が返し、全体の枠が渡す（Issue #85・#293） */
			ifBand?: true;
			/** スマホで画面の下に留める帯があるページ（タブの上の「＋課題を書く」#120、タブを隠した書く画面の段のボタン #121）。全体の枠がその分を空ける */
			spBottomBar?: true;
			/** 本文の「特商法9条」を条へのリンクにする表（Issue #165）。課題・解決策・質疑などの本文を出すページの load が返し、LawRefText が使う */
			lawRefs?: import('#lib/domain/law/refs.ts').LawRefIndex;
		}
		// interface PageState {}
		// interface Platform {}
	}

	// 秘密の値の型は wrangler.jsonc の secrets.required から wrangler types が作る。
	// 本番の vars にない値（TEST_LOGIN は画面のテストのサーバーが --var で、NOINDEX はステージングの vars で渡す）は、ここで足す
	namespace Cloudflare {
		interface Env {
			/** 画面のテストのサーバーだけで "1"。テスト用のログインを有効にする（設計書 docs/spec/23.md） */
			TEST_LOGIN?: string;
			/** pnpm dev のときだけ使う、開発用の短い会期の分数（1〜1440。Issue #44）。ビルドしたサーバーでは使わない */
			SESSION_MINUTES?: string;
			/** "1" のとき、新しい登録を断る。デプロイなしで切り替えるため wrangler secret put で入れる。ふだんは入れないので secrets.required に入れない（docs/spec/230.md の4） */
			SIGNUP_CLOSED?: string;
			/** GitHub のログインの鍵。隠したまま先にデプロイできるように、secrets.required に入れない（docs/spec/266.md の2） */
			GITHUB_CLIENT_ID?: string;
			GITHUB_CLIENT_SECRET?: string;
			/** ステージングは "1"、本番は一般公開の日時。そのあいだ、Worker の入口で、すべての応答に X-Robots-Tag: noindex, nofollow を付ける（Issue #156。src/worker/fetch.ts） */
			NOINDEX?: string;
			/**
			 * 公開ミラーの書き出しの入口（/mirror）のトークン（Issue #155。docs/mirror.md）。wrangler secret put で入れる。
			 * secrets.required に入れるのは本番だけ。書き出しを使わない環境では入れなくてよい（ないときは入口が 401 だけを返す）
			 */
			MIRROR_TOKEN?: string;
		}
	}
}

export {};
