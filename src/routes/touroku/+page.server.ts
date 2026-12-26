// はじめての方の登録（Issue #275。設計書 docs/spec/275.md）。登録のないアカウントで提供元から戻った人が着く
import { fail, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { AGREEMENT_VERSION, isCurrentAgreement, readAgreement } from '#lib/domain/agreement.ts';
import { openProviders, parseProvider, safeNext, signupClosed } from '#lib/domain/auth.ts';
import { isInviteCode, normalizeInviteCode } from '#lib/domain/invites.ts';
import { AGREEMENT_COOKIE, INVITE_COOKIE, LAST_LOGIN_COOKIE } from '#lib/server/auth.ts';
import { inviteRequired } from '#lib/server/invites.ts';
import { forgetSignup, goToProvider, hajimetePath, refuseSender, signInPath } from '#lib/server/sign-in.ts';
import type { Actions, PageServerLoad } from './$types';

/** URL の提供元と行き先。提供元が分からなければ（その提供元を隠したときも）、ログインの画面へ。失敗して戻ったことは伝える */
function startOf(url: URL) {
	const next = safeNext(url.searchParams.get('next'), url.origin);
	const provider = parseProvider(url.searchParams.get('p'), openProviders(env));
	if (!provider) redirect(303, signInPath('/login', next, undefined, url.searchParams.has('error')));
	return { next, provider };
}

export const load: PageServerLoad = async ({ locals, url, cookies, setHeaders }) => {
	if (locals.user) redirect(303, safeNext(url.searchParams.get('next'), url.origin));
	const reason = url.searchParams.get('error');
	// 登録の hook がコードか同意で断ったときだけ、入れたものを欄に戻す。提供元の画面でやめたときなどは、次の人が戻ったのかもしれないので戻さない。
	// Cookie は、ログインの画面へ送り直すときも含めて、どの場合も消す（決めたこと4）
	const restore = reason === 'invite_required' || reason === 'agreement_required';
	const code = restore ? (cookies.get(INVITE_COOKIE) ?? '') : '';
	const agreed = restore && isCurrentAgreement(cookies.get(AGREEMENT_COOKIE));
	forgetSignup(cookies);
	const { next, provider } = startOf(url);
	const closed = signupClosed(env.SIGNUP_CLOSED);
	const last = parseProvider(cookies.get(LAST_LOGIN_COOKIE) ?? null, openProviders(env));
	const needsInvite = !closed && (await inviteRequired(drizzle(env.DB)));
	setHeaders({ 'cache-control': 'private, no-store' });
	return {
		next,
		provider,
		failed: reason === null ? null : reason === 'signup_closed' && closed ? ('closed' as const) : reason === 'invite_required' && needsInvite ? ('invite' as const) : reason === 'agreement_required' ? ('agreement' as const) : ('other' as const),
		invite: needsInvite && isInviteCode(code) ? code : '',
		agreed,
		agreementVersion: AGREEMENT_VERSION,
		/** 招待コードの欄を出すか（運営が切り替える。Issue #274） */
		inviteRequired: needsInvite,
		/** 新しい登録を止めているか。登録の操作を出さない（docs/spec/230.md の4） */
		signupClosed: closed,
		/** このブラウザで前回使った提供元が、いまの提供元と違うとき（docs/spec/339.md） */
		last: last === provider ? null : last,
		siteKey: env.TURNSTILE_SITE_KEY
	};
};

/** 招待コードと同意を、登録の hook まで運ぶ Cookie */
const CARRY = { path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600 } as const;

export const actions: Actions = {
	default: async (event) => {
		const { cookies, request, url } = event;
		const { next, provider } = startOf(url);
		const form = await request.formData();
		const raw = String(form.get('invite') ?? '');
		// 2つのチェックの値は、いまの版そのものだけを同意とする（docs/spec/291.md の2）
		const { agreed, records } = readAgreement(form);
		/** 断るときは、入れたものを画面に返し、前に入れた Cookie を残さない */
		const refuse = (status: number, why: { message?: string; inviteError?: string | null; agreeError?: string | null; recordsError?: string | null }) => {
			forgetSignup(cookies);
			return fail(status, { message: null, inviteError: null, agreeError: null, recordsError: null, ...why, invite: raw.slice(0, 100), agreed, records });
		};
		if (signupClosed(env.SIGNUP_CLOSED)) return refuse(403, { message: ja.login.signupClosed });
		const refused = await refuseSender(event, form, 'touroku');
		if (refused) return refuse(refused.status, { message: refused.message });
		// 招待コードは形だけを確かめる（使えるかを外から試せないように。docs/spec/199.md 決めたこと2）。要らないあいだは、送られても見ない
		const needsInvite = await inviteRequired(drizzle(env.DB));
		const invite = normalizeInviteCode(raw);
		const inviteError = !needsInvite || isInviteCode(invite) ? null : invite ? ja.touroku.inviteInvalid : ja.touroku.inviteMissing;
		const agreeError = agreed ? null : ja.agreement.agreeRequired;
		const recordsError = records ? null : ja.agreement.recordsRequired;
		if (inviteError || agreeError || recordsError) return refuse(400, { inviteError, agreeError, recordsError });
		forgetSignup(cookies);
		if (needsInvite) cookies.set(INVITE_COOKIE, invite, CARRY);
		cookies.set(AGREEMENT_COOKIE, AGREEMENT_VERSION, CARRY);
		return goToProvider(event, provider, next, signInPath('/touroku', next, provider), hajimetePath(next));
	}
};
