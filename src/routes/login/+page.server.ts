// ログイン（設計書 docs/spec/275.md）。招待コードと同意の欄は出さない。登録のない人は、提供元から戻ったあと /touroku へ送る
import { fail, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { openProviders, parseProvider, PROVIDERS, safeNext, signupClosed, type Provider } from '#lib/domain/auth.ts';
import { LAST_LOGIN_COOKIE } from '#lib/server/auth.ts';
import { inviteRequired } from '#lib/server/invites.ts';
import { forgetSignup, goToProvider, refuseSender, signInPath } from '#lib/server/sign-in.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, cookies }) => {
	const next = safeNext(url.searchParams.get('next'), url.origin);
	// すでにログインしていれば、戻り先へ送る
	if (locals.user) redirect(303, next);
	const open = openProviders(env);
	const closed = signupClosed(env.SIGNUP_CLOSED);
	// 提供元から戻ったときの理由（docs/spec/199.md 決めたこと3）。値はそのまま画面に出さない
	const reason = url.searchParams.get('error');
	// 断られて戻ったら、/touroku で入れたものを残さない（登録の画面から、ここへ送り直されることもある）
	if (reason !== null) forgetSignup(cookies);
	const provider = parseProvider(url.searchParams.get('p'), open);
	// 登録のない人。使った提供元だけを渡して、登録の画面へ
	if (provider && !closed && (reason === 'agreement_required' || reason === 'invite_required')) redirect(303, signInPath('/touroku', next, provider));
	return {
		next,
		failed: reason === null ? null : reason === 'signup_closed' && closed ? ('closed' as const) : ('other' as const),
		/** 新しい登録を止めているか（docs/spec/230.md の4） */
		signupClosed: closed,
		/** 登録に招待コードが要ることを、前もって出すか（運営が切り替える。Issue #274）。止めているあいだは、止めている知らせだけ */
		inviteRequired: !closed && (await inviteRequired(drizzle(env.DB))),
		/** ボタンを出す提供元（Google のほかは隠すことがある。docs/spec/230.md の2、266.md の2、253.md） */
		providers: open,
		/** このブラウザで前回使った提供元。分からないか、いま使えなければ null（docs/spec/339.md） */
		last: parseProvider(cookies.get(LAST_LOGIN_COOKIE) ?? null, open),
		siteKey: env.TURNSTILE_SITE_KEY
	};
};

const signIn =
	(provider: Provider) =>
	async (event: Parameters<Actions[string]>[0]) => {
		// 隠しているあいだは、前に開いた画面から送られても始めない
		if (!openProviders(env).includes(provider)) return fail(403, { message: ja.login.closed(ja.login.providers[provider]) });
		const form = await event.request.formData();
		const refused = await refuseSender(event, form, 'login');
		if (refused) return fail(refused.status, { message: refused.message });
		// 前に /touroku で入れた招待コードと同意を残さない。登録のない人は、同意がないので必ず /touroku へ送られる
		forgetSignup(event.cookies);
		const next = safeNext(String(form.get('next') ?? ''), event.url.origin);
		return goToProvider(event, provider, next, signInPath('/login', next, provider));
	};

export const actions = Object.fromEntries(PROVIDERS.map((p) => [p, signIn(p)])) as Record<Provider, ReturnType<typeof signIn>> satisfies Actions;
