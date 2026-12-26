// 提供元へ送り出す（設計書 docs/spec/275.md）。ログイン（/login）と、はじめての方の登録（/touroku）で同じ確かめをする
import { error, redirect, type Cookies, type RequestEvent } from '@sveltejs/kit';
import { ja } from '../copy/ja';
import { PROVIDER_PROMPTS, type Provider } from '../domain/auth';
import { afterLoginUrl } from './agreements';
import { AGREEMENT_COOKIE, INVITE_COOKIE } from './auth';
import { allowedCountry, checkTurnstile, clientOf } from './client';

/** 画面のパスに、提供元と行き先を付ける。next には safeNext を通した値を渡す。failed は、断られて戻った人を送り直すとき（届いた理由は引き継がず、決まった語にする） */
export function signInPath(page: '/login' | '/touroku', next: string, provider?: Provider, failed = false): string {
	const query = new URLSearchParams({ ...(provider && { p: provider }), ...(next !== '/' && { next }), ...(failed && { error: 'failed' }) }).toString();
	return query ? `${page}?${query}` : page;
}

/** 「はじめの設定」のあとに進む所。その画面自身なら、行き先なしとみなす（「次へ」で同じ画面を出さない）。safeNext を通した値を渡す */
export const afterHajimete = (next: string): string => (/^\/hajimete(?:[/?#]|$)/.test(next) ? '/' : next);

/** 登録した直後の「はじめの設定」（Issue #349）。next は、そのあとに進む所。safeNext を通した値を渡す */
export function hajimetePath(next: string): string {
	const after = afterHajimete(next);
	return after === '/' ? '/hajimete' : `/hajimete?next=${encodeURIComponent(after)}`;
}

/** 日本からのアクセスだけ、Turnstile が通ったときだけ（設計書 docs/spec/25.md 決めたこと7・8）。通れば null */
export async function refuseSender(event: Pick<RequestEvent, 'url' | 'request'>, form: FormData, page: 'login' | 'touroku'): Promise<{ status: number; message: string } | null> {
	const { country, ip } = clientOf(event);
	if (!allowedCountry(country) || !ip) return { status: 403, message: ja.guard.outsideJapan };
	if (!(await checkTurnstile(event, String(form.get('cf-turnstile-response') ?? ''), ip, page))) return { status: 400, message: ja.guard.turnstileFailed };
	return null;
}

/** 登録のために入れた招待コードと同意を消す（共用のブラウザで、ほかの人が入れたもので登録しないように） */
export function forgetSignup(cookies: Cookies): void {
	for (const name of [INVITE_COOKIE, AGREEMENT_COOKIE]) if (cookies.get(name) !== undefined) cookies.delete(name, { path: '/' });
}

/**
 * 提供元の画面へ送る。戻ったら同意の画面を通る。いまの版に同意した人はそのまま next へ進み、前の版にしか同意していない人には画面が出る（docs/spec/291.md の3）。
 * next はログインのあとに戻る所（signupNext は、新しく登録した人だけの行き先）、errorPath は、登録を断ったときや、提供元の画面でやめたときに戻る所（Better Auth が error を付ける）
 */
export async function goToProvider({ locals, request }: Pick<RequestEvent, 'locals' | 'request'>, provider: Provider, next: string, errorPath: string, signupNext = next): Promise<never> {
	const { url } = await locals.auth().api.signInSocial({
		body: { provider, callbackURL: afterLoginUrl(next), newUserCallbackURL: afterLoginUrl(signupNext), errorCallbackURL: errorPath, disableRedirect: true, additionalParams: { prompt: PROVIDER_PROMPTS[provider] } },
		headers: request.headers
	});
	leaveFor(url);
}

/** 提供元の画面へ。外へのリダイレクトは、提供元の認可のサイトだけを許す */
function leaveFor(url: string | undefined): never {
	if (!url) error(500, ja.login.failed);
	redirect(303, url, { external: ['https://accounts.google.com', 'https://access.line.me', 'https://github.com', 'https://auth.login.yahoo.co.jp'] });
}

/** ログイン中の本人に、ログイン方法を足す（docs/spec/269.md）。確かめは呼ぶ側（account-settings.ts）がする。back は戻る画面 */
export async function addProvider({ locals, request }: Pick<RequestEvent, 'locals' | 'request'>, provider: Provider, back: string): Promise<never> {
	const { url } = await locals.auth().api.linkSocialAccount({
		body: { provider, callbackURL: `${back}${back.includes('?') ? '&' : '?'}tashita=${provider}`, errorCallbackURL: back, disableRedirect: true, additionalParams: { prompt: PROVIDER_PROMPTS[provider] } },
		headers: request.headers
	});
	return leaveFor(url);
}
