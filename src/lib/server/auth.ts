// ログイン（設計書 docs/spec/23.md）。Workers では D1 が要求ごとに渡されるので、auth も要求ごとに作る
import { getRequestEvent } from '$app/server';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { GithubProfile, GoogleProfile, LineIdTokenPayload as LineProfile } from 'better-auth/social-providers';
import { genericOAuth } from 'better-auth/plugins';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../db/schema';
import { accountKey, githubSubject, openProviders, pickDisplayName, profileToUser, PROVIDERS, signupClosed, subjectOf, withoutTokens, YAHOO_ISSUER, yahooSubject, type Provider } from '../domain/auth';
import { AGREEMENT_VERSION, isCurrentAgreement } from '../domain/agreement';
import { normalizeInviteCode } from '../domain/invites';
import { recordAgreement } from './agreements';
import { inviteRequired, recordInviteUser, releaseInvite, useInvite } from './invites';
import { logFailure, logLibrary } from './log';
import { hasLoginMethod, notifyLoginAdded } from './login-methods';
import { nameTaken } from './names';

/** ログインに要る環境変数（秘密の値は wrangler secret、手元は .dev.vars、画面のテストは --var） */
export type AuthEnv = {
	DB: D1Database;
	BETTER_AUTH_URL: string;
	BETTER_AUTH_SECRET: string;
	/** 提供元の番号をハッシュにする秘密の値（docs/spec/254.md）。なくすと、だれも入れなくなる */
	ACCOUNT_ID_SECRET: string;
	GOOGLE_CLIENT_ID: string;
	GOOGLE_CLIENT_SECRET: string;
	LINE_CLIENT_ID: string;
	LINE_CLIENT_SECRET: string;
	/** "1" のときだけ LINE で入れる */
	LINE_LOGIN?: string;
	/** "1" で、下の2つがあるときだけ GitHub で入れる（docs/spec/266.md の2） */
	GITHUB_LOGIN?: string;
	GITHUB_CLIENT_ID?: string;
	GITHUB_CLIENT_SECRET?: string;
	/** "1" で、下の2つがあるときだけ Yahoo! JAPAN ID で入れる（docs/spec/253.md） */
	YAHOO_LOGIN?: string;
	YAHOO_CLIENT_ID?: string;
	YAHOO_CLIENT_SECRET?: string;
	/** "1" のとき、新しい登録を断る */
	SIGNUP_CLOSED?: string;
};

/** 前回使ったログイン方法の Cookie の名前（docs/spec/339.md）。値は提供元の名前だけ。画面に印を付けるためで、認証には使わない */
export const LAST_LOGIN_COOKIE = 'last_login';

/** 招待コードの Cookie の名前（ログインの画面で入れ、登録の hook で読む。設計書 docs/spec/199.md 決めたこと2・3） */
export const INVITE_COOKIE = 'invite';

/** β版のお約束への同意の Cookie の名前（ログインの画面で入れ、登録の hook で読む。Issue #200）。値は同意した版 */
export const AGREEMENT_COOKIE = 'agree';

/** 新規登録を断る（ログインの画面は error=invite_required で理由を出し分ける） */
const inviteRefused = () => new APIError('FORBIDDEN', { code: 'invite_required', message: 'invite required' });
/** お約束に同意していない新規登録を断る（error=agreement_required） */
const agreementRequired = () => new APIError('FORBIDDEN', { code: 'agreement_required', message: 'agreement required' });

/** ログイン方法を足せなかった（同じ提供元がもう付いている） */
export const LOGIN_NOT_ADDED = 'login_not_added';

/** 登録を止めている（error=signup_closed） */
const signupRefused = () => new APIError('FORBIDDEN', { code: 'signup_closed', message: 'signup closed' });

/** 使い終わった Cookie を消す。提供元から戻る経路の応答は Better Auth が作るので、そちらにも載せる */
function clearCookie(
	event: NonNullable<ReturnType<typeof currentEvent>>,
	ctx: { setCookie: (name: string, value: string, options: Record<string, unknown>) => unknown } | null | undefined,
	name: string
) {
	event.cookies.delete(name, { path: '/' });
	ctx?.setCookie(name, '', { path: '/', maxAge: 0, httpOnly: true, secure: true, sameSite: 'lax' });
}

/** 要求の外（getRequestEvent が投げる）なら null */
function currentEvent() {
	try {
		return getRequestEvent();
	} catch {
		return null;
	}
}

/** 提供元から戻ってくる道（Better Auth の決まり）。外から呼べるのはこれだけ（src/hooks.server.ts） */
export const callbackPath = (provider: Provider) => `/api/auth/callback/${provider}`;

/**
 * ログインの途中の状態がなくなり、どこから始めたか（errorCallbackURL）が分からないときに戻る所（Issue #287、docs/spec/275.md）。
 * 既定の /api/auth/error は、ない道になる。提供元は戻ってきた道から分かる。同意の Cookie があれば、登録の途中だった
 */
function lostStateURL(): string {
	const event = currentEvent();
	const provider = PROVIDERS.find((p) => event?.url.pathname === callbackPath(p));
	if (!event || !provider) return '/login';
	return `${event.cookies.get(AGREEMENT_COOKIE) === undefined ? '/login' : '/touroku'}?p=${provider}`;
}

/** 提供元から戻った人。Better Auth には、提供元の番号の代わりに accountKey の値だけを渡す。番号がなければ null（ログインの画面に戻る） */
async function identityOf<Profile>(env: AuthEnv, provider: Provider, sub: string | null) {
	if (sub === null) return null;
	const key = await accountKey(env.ACCOUNT_ID_SECRET, provider, sub);
	const { image: _, ...person } = profileToUser(provider, { sub: key });
	// data は、Better Auth が account_id にする欄だけを読む（Google と LINE は sub、GitHub と Yahoo! は id）
	return { user: person, data: { sub: key, id: key } as Profile };
}

/**
 * GitHub の利用者の番号（docs/spec/266.md の1）。ID トークンがないので、アクセストークンで GET /user を1回だけ呼ぶ。
 * 失敗したら null。応答の中身とトークンは、記録にも書かない
 */
async function githubSubjectOf(accessToken: string | undefined): Promise<string | null> {
	if (!accessToken) return null;
	try {
		const res = await fetch('https://api.github.com/user', {
			headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${accessToken}`, 'user-agent': 'osrippo', 'x-github-api-version': '2022-11-28' },
			// Workers の fetch は redirect: 'error' を受け付けない。manual なら、送られた応答は ok にならない
			redirect: 'manual',
			signal: AbortSignal.timeout(5_000)
		});
		if (!res.ok) {
			logFailure(`GitHub の利用者の番号を読めませんでした（${res.status}）`, new Error('応答が 200 ではありません'));
			return null;
		}
		return githubSubject(await res.json());
	} catch (e) {
		logFailure('GitHub の利用者の番号を読めませんでした', e);
		return null;
	}
}

export function authOptions(env: AuthEnv) {
	const db = drizzle(env.DB, { schema });
	// 招待コードの読み書き（server/invites.ts は schema なしの Db を受け取る）
	const plain = drizzle(env.DB);
	const open = openProviders(env);
	return {
		baseURL: env.BETTER_AUTH_URL,
		secret: env.BETTER_AUTH_SECRET,
		trustedOrigins: [env.BETTER_AUTH_URL],
		database: drizzleAdapter(db, {
			provider: 'sqlite',
			schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification }
		}),
		// 頼む権限は、使うものだけにする（docs/spec/230.md の1）。使うのは ID トークンの sub だけで、名前・メール・画像は読まない。
		// sub もそのまま渡さず、ハッシュにしてから Better Auth に渡す（identityOf）。Better Auth はこの値で account を探し、保存する
		socialProviders: {
			google: {
				clientId: env.GOOGLE_CLIENT_ID,
				clientSecret: env.GOOGLE_CLIENT_SECRET,
				// Google の説明では、openid のほかに profile か email のどちらかを入れる決まり
				disableDefaultScope: true,
				scope: ['openid', 'profile'],
				getUserInfo: ({ idToken }) => identityOf<GoogleProfile>(env, 'google', subjectOf(idToken))
			},
			// 隠しているあいだは提供元ごと外す（始めることも、提供元から戻ることもできない）
			...(open.includes('line') && {
				line: {
					clientId: env.LINE_CLIENT_ID,
					clientSecret: env.LINE_CLIENT_SECRET,
					// email は、チャネルごとに LINE への申請が要る
					disableDefaultScope: true,
					scope: ['openid'],
					getUserInfo: ({ idToken }: { idToken?: string }) => identityOf<LineProfile>(env, 'line', subjectOf(idToken))
				}
			}),
			...(open.includes('github') && {
				github: {
					clientId: env.GITHUB_CLIENT_ID as string,
					clientSecret: env.GITHUB_CLIENT_SECRET as string,
					// 何も求めなくても、公開のプロフィールは読める。使うのは番号だけ
					disableDefaultScope: true,
					scope: [],
					getUserInfo: async ({ accessToken }: { accessToken?: string }) => identityOf<GithubProfile>(env, 'github', await githubSubjectOf(accessToken))
				}
			})
		},
		// 失敗の文と物には、セッションのトークンや提供元の番号が入るので、そのまま記録しない（docs/spec/203.md の4）
		logger: { log: logLibrary },
		// 思わぬ失敗は投げ直して、SvelteKit の handleError に記録させる（既定では、better-call が console に直に書く）
		onAPIError: { throw: true, errorURL: lostStateURL() },
		// form action などサーバーから auth.api を呼んだときも、Better Auth の Cookie（OAuth の state、セッション）を応答に載せる
		plugins: [
			// Yahoo! JAPAN は Better Auth に組み込みがない。行き先は固定で書く（discoveryUrl を使うと、auth を作るたびに聞きに行く）
			...(open.includes('yahoo')
				? [
						genericOAuth({
							config: [
								{
									providerId: 'yahoo',
									clientId: env.YAHOO_CLIENT_ID as string,
									clientSecret: env.YAHOO_CLIENT_SECRET as string,
									authorizationUrl: `${YAHOO_ISSUER}/authorization`,
									tokenUrl: `${YAHOO_ISSUER}/token`,
									tokenEndpointAuth: { method: 'client_secret_basic' },
									scopes: ['openid'],
									pkce: true,
									// 同意しなかった人も、このサイトに戻す（付けないと Yahoo! のトップへ行く）
									authorizationUrlParams: { bail: '1' },
									getUserInfo: async ({ idToken }) => {
										const found = await identityOf<{ sub: string; id: string }>(env, 'yahoo', yahooSubject(idToken, env.YAHOO_CLIENT_ID as string));
										return found && { ...found.user, ...found.data };
									}
								}
							]
						})
					]
				: []),
			sveltekitCookies(getRequestEvent)
		],
		// 提供元どうしを自動では結び付けない（docs/spec/23.md 決めたこと3）。足せるのは、ログイン中の本人が「わたしの記録」から始めたときだけ（docs/spec/269.md の2）。
		// メールは架空で必ず違うので、メールの一致は求めない。本人かは、いまのセッションと、提供元でのログインで確かめる
		account: { accountLinking: { enabled: true, disableImplicitLinking: true, allowDifferentEmails: true, trustedProviders: open } },
		// 役職は、ヘッダーに「運営の画面」を出すかの判断にだけ使う（Issue #289）。セッションと一緒に読んだ行の値なので、D1 の読みは増えない。
		// input: false なので、参加者は書けない（/update-user は外から呼べる道もない。src/hooks.server.ts）。操作の権限は、いままでどおり DB を読み直して確かめる
		user: { additionalFields: { role: { type: 'string', required: false, input: false } } },
		// セッションに生の IP を保存しない（docs/spec/25.md 基準9。荒らし対策の数えはハッシュで別に持つ）
		advanced: { ipAddress: { disableIpTracking: true } },
		databaseHooks: {
			user: {
				create: {
					before: async (data) => {
						// この hook は新規登録のときだけ動く。登録を止めているかを最初に見る（断ったときに、招待コードを使い切らないように）
						if (signupClosed(env.SIGNUP_CLOSED)) throw signupRefused();
						// 要求の外では登録しない
						const event = currentEvent();
						if (!event) throw agreementRequired();
						// β版のお約束への同意（Issue #200）。招待コードより先に確かめる（断ったときにコードを使い切らないように）
						if (!isCurrentAgreement(event.cookies.get(AGREEMENT_COOKIE))) throw agreementRequired();
						event.locals.agreement = AGREEMENT_VERSION;
						// 招待コードが要るか（運営が切り替える。docs/spec/274.md 決めたこと3）。Cookie がない・空なら、ほかの文を流さずに断る
						const code = (await inviteRequired(plain)) ? normalizeInviteCode(event.cookies.get(INVITE_COOKIE) ?? '') : null;
						if (code === '') throw inviteRefused();
						// 表示名は「参加者」＋6桁。重なったら振り直す（docs/spec/23.md 決めたこと1）。だれかの前の番号も使わない（docs/spec/290.md の K）
						const name = await pickDisplayName((name) => nameTaken(plain, name));
						// 1人分を使うのは最後（このあと失敗したときだけ、withInviteRelease が戻す）
						if (code !== null) {
							if (!(await useInvite(plain, code))) throw inviteRefused();
							// after は Cookie を読み直さず、ここで使ったコードに書く
							event.locals.invite = code;
						}
						return {
							data: {
								...data,
								// 提供元の画像は保存しない（identityOf でも外しているが、念のためここでも）
								image: null,
								name
							}
						};
					},
					after: async (created, ctx) => {
						const event = currentEvent();
						if (!event) return;
						// 利用者の行ができたので、このあと失敗しても人数は戻さない（登録した人がいるのに減ると、上限を超える）
						const code = event.locals.invite;
						event.locals.invite = undefined;
						// どのコードで登録したかを、先に書く（最初の運営を決める SQL が使う。同意の記録に失敗しても残るように）
						if (code) {
							await recordInviteUser(plain, code, created.id, Date.now());
							// 使ったコードの Cookie を消す
							clearCookie(event, ctx, INVITE_COOKIE);
						}
						// 同意した版と日時を記録する（Issue #200）。after は Cookie を読み直さず、before で確かめた版を書く
						const version = event.locals.agreement;
						if (version) {
							await recordAgreement(plain, created.id, version, Date.now());
							event.locals.agreement = undefined;
							clearCookie(event, ctx, AGREEMENT_COOKIE);
						}
					}
				}
			},
			// ブラウザの情報は使わないので、保存しない（docs/spec/254.md）
			session: {
				create: {
					before: async (data) => ({ data: { ...data, userAgent: null } }),
					// 登録のある人が /touroku から入ったときも、入れたコードと同意を残さない（docs/spec/275.md 決めたこと4）
					after: async (_, ctx) => {
						const event = currentEvent();
						if (!event) return;
						for (const name of [INVITE_COOKIE, AGREEMENT_COOKIE]) if (event.cookies.get(name) !== undefined) clearCookie(event, ctx, name);
						const provider = PROVIDERS.find((p) => event.url.pathname === callbackPath(p));
						if (provider) ctx?.setCookie(LAST_LOGIN_COOKIE, provider, { path: '/', maxAge: 31_536_000, httpOnly: true, secure: true, sameSite: 'lax' });
					}
				}
			},
			account: {
				create: {
					before: async (data) => {
						// 1人に同じ提供元は1つ。画面を2つ開いて、別々のアカウントを足したとき
						if (await hasLoginMethod(plain, data.userId, data.providerId)) throw new APIError('CONFLICT', { code: LOGIN_NOT_ADDED, message: 'login method exists' });
						return { data: withoutTokens(data) };
					},
					after: async (created) => notifyLoginAdded(plain, created.userId, created.providerId, Date.now())
				},
				update: { before: async (data) => ({ data: withoutTokens(data) }) }
			}
		}
	} satisfies BetterAuthOptions;
}

export function createAuth(env: AuthEnv) {
	return betterAuth(authOptions(env));
}

/**
 * 新しい登録が起こりうる処理を包む。招待コードを1人分使ったあとで利用者の行を作れなかったら、戻す（docs/spec/274.md 決めたこと2）。
 * Better Auth には「失敗したとき」の hook がない。戻すのにも失敗したら、使ったままにする（上限は超えない）
 */
export async function withInviteRelease<T>(env: AuthEnv, locals: App.Locals, run: () => T | Promise<T>): Promise<T> {
	try {
		return await run();
	} finally {
		const code = locals.invite;
		if (code) {
			locals.invite = undefined;
			await releaseInvite(drizzle(env.DB), code).catch((e) => logFailure('招待コードの人数を戻せませんでした', e));
		}
	}
}

/** 失敗のもとが、account の一意の索引（docs/spec/269.md の4）か。drizzle は元の失敗を cause に入れる */
function isTakenLogin(e: unknown): boolean {
	for (let i = 0; i < 5 && e instanceof Error; i++, e = e.cause) if (/UNIQUE constraint failed: account\./.test(e.message)) return true;
	return false;
}

/**
 * 提供元から戻る処理を包む。ログイン方法を足すときに、同時に進んだもう1つに先を越されたら（409 か、索引で失敗）、「わたしの記録」に戻して知らせる。
 * Better Auth は、ここをエラーの応答のまま返す
 */
export async function withLoginNotAdded(run: () => Promise<Response>): Promise<Response> {
	const back = () => new Response(null, { status: 302, headers: { location: `/watashi?error=${LOGIN_NOT_ADDED}` } });
	try {
		const res = await run();
		return res.status === 409 ? back() : res;
	} catch (e) {
		if (isTakenLogin(e)) return back();
		throw e;
	}
}

/** セッションの Cookie があるか（ないときは D1 を引かない） */
export const hasSessionCookie = (cookieHeader: string | null) =>
	/(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(cookieHeader ?? '');
