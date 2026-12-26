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

/** ログインに使う提供元。ボタンを出す順でもある。お知らせ（account_login_added）がこの順の番号を保存しているので、公開したあとは並べ替えない（足すなら最後に） */
export const PROVIDERS = ['google', 'line', 'yahoo', 'github'] as const;
export type Provider = (typeof PROVIDERS)[number];

/**
 * 提供元の画面を毎回出すための指定（Issue #346、設計書 docs/spec/269.md の7）。ないと、ログイン済み・許可済みのとき、何も聞かれずに戻ってくる。
 * アカウントを選ぶ画面。LINE にはその値がないので、許可を確かめる画面
 */
export const PROVIDER_PROMPTS: Record<Provider, string> = { google: 'select_account', line: 'consent', yahoo: 'select_account', github: 'select_account' };

/**
 * LINE のログインを使えるか（wrangler.jsonc の vars の LINE_LOGIN。設計書 docs/spec/230.md の2）。"1" のときだけ。
 * 書き忘れたら使えない側に倒す（使えない鍵のまま出すと、押した人が LINE のエラーの画面で止まる）
 */
export const lineLoginOpen = (value: string | undefined): boolean => value === '1';

/** 提供元を使えるかを決める設定（wrangler.jsonc の vars と、秘密の値） */
export type ProviderSettings = { LINE_LOGIN?: string; GITHUB_LOGIN?: string; GITHUB_CLIENT_ID?: string; GITHUB_CLIENT_SECRET?: string; YAHOO_LOGIN?: string; YAHOO_CLIENT_ID?: string; YAHOO_CLIENT_SECRET?: string };

/**
 * GitHub のログインを使えるか（設計書 docs/spec/266.md の2）。"1" で、鍵がそろっているときだけ。
 * 鍵は secrets.required に入れていない（隠したまま先にデプロイできるように）ので、ここで確かめる
 */
export const githubLoginOpen = (s: ProviderSettings): boolean => s.GITHUB_LOGIN === '1' && Boolean(s.GITHUB_CLIENT_ID && s.GITHUB_CLIENT_SECRET);

/** Yahoo! JAPAN ID のログインを使えるか（設計書 docs/spec/253.md）。GitHub と同じ */
export const yahooLoginOpen = (s: ProviderSettings): boolean => s.YAHOO_LOGIN === '1' && Boolean(s.YAHOO_CLIENT_ID && s.YAHOO_CLIENT_SECRET);

/** いま使える提供元。始めること、戻ること、ボタンのどれも、これで決める。ボタンは、この順に、この数で形を決めて出す（Issue #287） */
export function openProviders(s: ProviderSettings): Provider[] {
	const open: Record<Provider, boolean> = { google: true, line: lineLoginOpen(s.LINE_LOGIN), github: githubLoginOpen(s), yahoo: yahooLoginOpen(s) };
	return PROVIDERS.filter((p) => open[p]);
}

/** URL の値から提供元を決める（Issue #275）。使える提供元の名前そのものだけを通し、ほかは null */
export const parseProvider = (value: string | null, open: Provider[]): Provider | null => open.find((p) => p === value) ?? null;

/** 新しい登録を止めているか（wrangler secret put で入れる SIGNUP_CLOSED。設計書 docs/spec/230.md の4）。"1" のときだけ */
export const signupClosed = (value: string | undefined): boolean => value === '1';

/** ID トークンの中身。署名は確かめない（提供元から TLS で直に受け取るため。Better Auth と同じ） */
function claimsOf(idToken: string | undefined): { sub?: unknown; iss?: unknown; aud?: unknown } | null {
	try {
		const payload = (idToken ?? '').split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
		return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), (c) => c.charCodeAt(0))));
	} catch {
		return null;
	}
}

/** ID トークンの sub（提供元の利用者の番号）。形が違えば null */
export function subjectOf(idToken: string | undefined): string | null {
	const sub = claimsOf(idToken)?.sub;
	return typeof sub === 'string' && sub.trim() ? sub : null;
}

export const YAHOO_ISSUER = 'https://auth.login.yahoo.co.jp/yconnect/v2';

/** Yahoo! JAPAN の ID トークンの sub。発行元と宛先（自分の Client ID）も合うときだけ（docs/spec/253.md） */
export function yahooSubject(idToken: string | undefined, clientId: string): string | null {
	const claims = claimsOf(idToken);
	return claims?.iss === YAHOO_ISSUER && [claims.aud].flat().includes(clientId) ? subjectOf(idToken) : null;
}

/** GitHub の GET /user の応答から、利用者の番号だけを読む。正の整数でなければ null（ユーザー名は変えられるので使わない。Issue #266） */
export function githubSubject(body: unknown): string | null {
	const id = typeof body === 'object' && body !== null ? (body as { id?: unknown }).id : undefined;
	return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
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

/** 退会した人の架空のメールの頭（書くのは退会の SQL。src/lib/db/taikai.ts）。提供元のメールは「google-」「line-」「github-」「yahoo-」で始まるので、重ならない */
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
