import { building, dev } from '$app/env';
import { env } from 'cloudflare:workers';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { ja } from '#lib/copy/ja.ts';
import { displayAttributes, parseDisplay } from '#lib/domain/display.ts';
import { PROVIDERS } from '#lib/domain/auth.ts';
import { callbackPath, createAuth, hasSessionCookie, withInviteRelease, withLoginNotAdded } from '#lib/server/auth.ts';
import { refuseBody } from '#lib/server/body-limit.ts';
import { withShareTitle } from '#lib/share.ts';
import { logFailure, showOriginals } from '#lib/server/log.ts';
import { withBeacon } from '#lib/server/web-analytics.ts';

// 手元で直すときは、もとの失敗の文も見る
showOriginals(dev);

/**
 * 思わぬ失敗の記録。SvelteKit の既定は失敗の文をそのまま書くので、種類と場所だけにする（docs/spec/203.md の4）。
 * 画面に渡す文は、番号ごとの日本語にそろえる。SvelteKit の文（Not Found、Error: 404）のままだと、道がないのか権限がないのかが、
 * ページのデータで分かる。コードが日本語で付けた文だけは detail に残す（docs/spec/287.md）
 */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	if (kind === 'unknown') logFailure(`${event.request.method} ${event.route.id ?? '（ないページ）'} で失敗しました`, error);
	const status = kind === 'unknown' ? 500 : error.status;
	const own = kind === 'app' && /[ぁ-んァ-ヶ一-龠]/.test(error.message) ? error.message : null;
	return { message: ja.errors.of(status).heading, ...(own !== null && { detail: own }) };
};

/**
 * Better Auth の経路のうち、外から呼べるのは提供元から戻るところだけ。
 * ほかの操作（ログイン・ログアウト）はサーバーから auth.api で呼ぶ。
 * Better Auth に渡すのは下の道だけで、ほかは道がないので 404 の画面になる。
 * 標準で開いている /update-user（表示名や画像を書き換えられる）や /sign-in/social（safeNext を通らない）を塞ぐ
 */
const PUBLIC_AUTH_PATHS = new Set(PROVIDERS.map(callbackPath));

export const handle: Handle = async ({ event, resolve }) => {
	const refused = refuseBody(event.request, event.route.id);
	if (refused) return refused;
	// auth は使うときに初めて作る。ログインに関係のない閲覧（法令ページなど）は、ログインの設定がなくても動く
	let auth: ReturnType<typeof createAuth> | undefined;
	const getAuth = () => (auth ??= createAuth(env));
	event.locals.auth = getAuth;
	event.locals.user = null;
	// セッションの Cookie がないときは D1 も auth も使わない
	if (hasSessionCookie(event.request.headers.get('cookie'))) {
		const session = await getAuth().api.getSession({ headers: event.request.headers });
		event.locals.user = session?.user ?? null;
	}
	// 表示の設定（Issue #129）。html に属性で入れるので、開いた直後から設定の大きさとふりがなで描く
	const display = parseDisplay((name) => event.cookies.get(name));
	event.locals.display = display;
	if (PUBLIC_AUTH_PATHS.has(event.url.pathname)) {
		return withLoginNotAdded(() => withInviteRelease(env, event.locals, () => svelteKitHandler({ event, resolve, auth: getAuth(), building })));
	}
	// 訪問者の数の計測のスクリプトも、ここで足す（Issue #385。トークンのない環境では足さない）
	return resolve(event, { transformPageChunk: ({ html }) => withBeacon(withShareTitle(html).replace(/<html\b([^>]*)>/, `<html$1 ${displayAttributes(display)}>`), env.WEB_ANALYTICS_TOKEN) });
};
