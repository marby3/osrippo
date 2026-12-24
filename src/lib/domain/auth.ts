// ログインの決まり（設計書 docs/spec/23.md）。DB にも画面にも触れない
import { hmacHex } from './hmac';

/**
 * ログインのあとに戻るパス。自サイトの中だけを許し、それ以外は "/"（決めたこと6）。
 * next を使う場所では、どこでもサーバー側でこれを通す
 */
export function safeNext(next: string | null | undefined, origin: string): string {
	if (!next || !next.startsWith('/') || /[\u0000-\u001f\u007f]/.test(next)) return '/';
	const url = new URL(next, origin);
	if (url.origin !== new URL(origin).origin) return '/';
	// 解決で . や .. が消えて // や /\ が現れたもの（/.//evil.example）は、返すと外への URL になる
	if (/^[/\\]{2}/.test(url.pathname)) return '/';
	return url.pathname + url.search + url.hash;
}

export type Provider = 'google' | 'line';

/**
 * LINE のログインを使えるか（wrangler.jsonc の vars の LINE_LOGIN。設計書 docs/spec/230.md の2）。"1" のときだけ。
 * 書き忘れたら使えない側に倒す（使えない鍵のまま出すと、押した人が LINE のエラーの画面で止まる）
 */
export const lineLoginOpen = (value: string | undefined): boolean => value === '1';

/** いま使える提供元。ログインのボタンは、この順に、この数で形を決めて出す（Issue #287） */
export const openProviders = (line: boolean): Provider[] => ['google', ...(line ? (['line'] as const) : [])];

/** URL の値から提供元を決める（Issue #275）。使える提供元の名前そのものだけを通し、ほかは null */
export const parseProvider = (value: string | null, line: boolean): Provider | null => (value === 'google' || (value === 'line' && line) ? value : null);

/** 新しい登録を止めているか（wrangler secret put で入れる SIGNUP_CLOSED。設計書 docs/spec/230.md の4）。"1" のときだけ */
export const signupClosed = (value: string | undefined): boolean => value === '1';

/** ID トークンの sub（提供元の利用者の番号）。形が違えば null。署名は確かめない（提供元から TLS で直に受け取るため。Better Auth と同じ） */
export function subjectOf(idToken: string | undefined): string | null {
	try {
		const payload = (idToken ?? '').split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
		const { sub } = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), (c) => c.charCodeAt(0)))) as { sub?: unknown };
		return typeof sub === 'string' && sub.trim() ? sub : null;
	} catch {
		return null;
	}
}

/**
 * 提供元の番号の代わりに保存する値（Issue #254。設計書 docs/spec/254.md）。DB が流出しても、ほかのサービスの利用者と結び付けられない。
 * 提供元も混ぜるので、同じ番号でも提供元ごとに違う。頭の h1 は作り方の番号（変えるときに見分けるため）。
 * 秘密の値をなくすか替えると、だれも元のアカウントに入れなくなる
 */
export async function accountKey(secret: string | undefined, provider: Provider, sub: string): Promise<string> {
	if (!secret || secret.length < 32) throw new Error('ACCOUNT_ID_SECRET がないか、短すぎます');
	return `h1-${await hmacHex(secret, `${provider}:${sub}`)}`;
}

/**
 * 提供元のプロフィールから利用者を作る（決めたこと1・2・4）。
 * sub には、提供元の番号そのものではなく accountKey の値を渡す。名前・メール・画像は使わない。メールは提供元ごとに分ける。表示名は作るときに pickDisplayName で振る
 */
export function profileToUser<P extends { sub: string }>(provider: Provider, profile: P) {
	// 提供元から届く値なので、型を信じず確かめる。sub がないと別の人とメールが重なる
	if (typeof profile.sub !== 'string' || !profile.sub) throw new Error(`${provider} のプロフィールに sub がありません`);
	// Better Auth は提供元の値のあとにこれを重ねるので、image を undefined にすれば提供元の画像は残らない
	// メールは架空なので、提供元の「確認済み」は引き継がない
	return { name: '参加者', email: `${provider}-${profile.sub}@users.invalid`, image: undefined, emailVerified: false };
}

/** 退会した人の架空のメールの頭（書くのは退会の SQL。src/lib/db/taikai.ts）。提供元のメールは「google-」「line-」で始まるので、重ならない */
export const WITHDRAWN_EMAIL = 'taikai-';

/** 「参加者」＋6桁（100000〜999999）の表示名。既にあれば5回まで振り直す */
export async function pickDisplayName(
	taken: (name: string) => Promise<boolean>,
	random: () => number = Math.random
): Promise<string> {
	let name = '';
	for (let i = 0; i < 5; i++) {
		name = `参加者${100000 + Math.floor(random() * 900000)}`;
		if (!(await taken(name))) return name;
	}
	// 5回とも重なったら最後の名前のまま。user.name の一意の索引が止める
	return name;
}

/** 提供元のトークン類を保存しない（決めたこと4） */
export function withoutTokens<T extends object>(account: T): T {
	return {
		...account,
		accessToken: null,
		refreshToken: null,
		idToken: null,
		accessTokenExpiresAt: null,
		refreshTokenExpiresAt: null
	};
}
