// Issue #230：Google と LINE のログイン（設計書 docs/spec/230.md）。提供元には接続せず、トークンの応答だけを差し替えて、最後まで通す
import { createHmac } from 'node:crypto';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { AGREEMENT_VERSION } from '../domain/agreement';
import type { Provider } from '../domain/auth';
import { ja } from '../copy/ja';
import { openMemoryDb } from '../db/memory';
import { setInviteRequired } from './invites';
import { guardConsole, logFailure, showOriginals } from './log';

const held = vi.hoisted(() => {
	const env: Record<string, unknown> = {};
	// cloudflare:workers の env は、手元ではアダプターがここから読む
	(globalThis as Record<string, unknown>).__sveltekit_cloudflare_platform = { env };
	return { env, event: null as unknown };
});
vi.mock('$app/server', () => ({
	getRequestEvent: () => {
		if (!held.event) throw new Error('要求の外');
		return held.event;
	}
}));

const { createAuth } = await import('./auth');
const { handle } = await import('../../hooks.server');
// 入口は、手元ではもとの失敗も出す。ここでは本番と同じく出さない
showOriginals(false);
const { actions, load } = await import('../../routes/login/+page.server');
const touroku = await import('../../routes/touroku/+page.server');
const yakusoku = await import('../../routes/yakusoku/+page.server');
const watashi = await import('../../routes/watashi/+page.server');
const hajimete = await import('../../routes/hajimete/+page.server');

const ORIGIN = 'http://localhost:4173';
const CODE = 'ABCDEFGHJKLM';
const ACCOUNT_SECRET = 'test-account-id-secret-0123456789abcdef';
/** 提供元の番号の代わりに保存する値（Issue #254）。実装とは別に計算する */
const keyOf = (provider: string, sub: string, secret = ACCOUNT_SECRET) => `h1-${createHmac('sha256', secret).update(`${provider}:${sub}`).digest('hex')}`;
/** 一般公開の前とあと。招待コードが要るかは、時刻では変わらない（Issue #274） */
const BEFORE = '2026-12-20T12:00:00+09:00';
const OPEN = '2027-01-10T12:00:00+09:00';

/** 手元の SQLite を D1 の形で見せる（drizzle-orm/d1 が使う分だけ） */
function d1Of(sqlite: DatabaseSync) {
	const prepare = (sql: string) => {
		const make = (params: unknown[]) => {
			const rows = (arrays: boolean) => {
				const s = sqlite.prepare(sql);
				s.setReturnArrays(arrays);
				return s.all(...(params as []));
			};
			return {
				bind: (...p: unknown[]) => make(p),
				all: async () => ({ results: rows(false) }),
				raw: async () => rows(true),
				run: async () => ({ results: rows(false), success: true, meta: {} })
			};
		};
		return make([]);
	};
	return { prepare, batch: async (list: { all: () => Promise<unknown> }[]) => Promise.all(list.map((s) => s.all())) };
}

let sqlite: DatabaseSync;
let db: ReturnType<typeof openMemoryDb>['db'];
let jar: Map<string, string>;
/** 提供元から戻ったときに返った Set-Cookie */
let sent: string[] = [];
beforeEach(() => {
	({ sqlite, db } = openMemoryDb());
	sqlite.exec(`INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('op', '運営1', 'o@test.invalid', 0, 0); INSERT INTO invites (code, created_by, created_at) VALUES ('${CODE}', 'op', 0)`);
	jar = new Map();
	for (const k of Object.keys(held.env)) delete held.env[k];
	Object.assign(held.env, {
		DB: d1Of(sqlite),
		BETTER_AUTH_URL: ORIGIN,
		BETTER_AUTH_SECRET: 'test-secret-not-for-production-0123456789',
		ACCOUNT_ID_SECRET: ACCOUNT_SECRET,
		GOOGLE_CLIENT_ID: 'g-client',
		GOOGLE_CLIENT_SECRET: 'g-secret',
		LINE_CLIENT_ID: 'l-client',
		LINE_CLIENT_SECRET: 'l-secret',
		TURNSTILE_SITE_KEY: 'site',
		TEST_LOGIN: '1',
		LINE_LOGIN: '1',
		GITHUB_LOGIN: '1',
		GITHUB_CLIENT_ID: 'h-client',
		GITHUB_CLIENT_SECRET: 'h-secret',
		YAHOO_LOGIN: '1',
		YAHOO_CLIENT_ID: 'y-client',
		YAHOO_CLIENT_SECRET: 'y-secret'
	});
});

/** 運営が、招待コードを要らなくする・要るようにする */
const requireInvite = (required: boolean) => setInviteRequired(db, required, 'op', 1);
const usedCount = (code = CODE) => rows(`SELECT used_count AS n FROM invites WHERE code = '${code}'`)[0].n as number;

const setCookie = (name: string, value: string, options?: { maxAge?: number }) => void (options?.maxAge === 0 ? jar.delete(name) : jar.set(name, value));
/** 要求1つ。Cookie はブラウザのように持ち越す */
function eventOf(path: string, now: string, form?: Record<string, string>) {
	const url = new URL(path, ORIGIN);
	const headers = new Headers({ 'user-agent': 'UA-himitsu', 'x-test-now': now, origin: ORIGIN, cookie: [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ') });
	const event = {
		url,
		route: { id: url.pathname },
		request: new Request(url, { headers: form ? new Headers([...headers, ['content-length', String(new URLSearchParams(form).toString().length)]]) : headers, ...(form ? { method: 'POST', body: new URLSearchParams(form) } : {}) }),
		locals: { user: null, auth: () => createAuth(held.env as never) } as Record<string, unknown>,
		cookies: { get: (n: string) => jar.get(n), set: setCookie, delete: (n: string) => void jar.delete(n) },
		setHeaders: () => {},
		getClientAddress: () => '203.0.113.1',
		platform: { cf: { country: 'JP' } }
	};
	held.event = event;
	return event;
}
type Refused = { status: number; data: { message: string } };
/** ボタンを押す。招待コードか同意を入れたときは、はじめての方の登録の画面（/touroku）から。行き先の URL か、断られた理由を返す */
async function press(provider: Provider, now: string, form: Record<string, string> = {}): Promise<URL | Refused> {
	const registering = 'agree' in form || 'invite' in form;
	const values = { 'cf-turnstile-response': 'test-pass', ...form };
	try {
		if (registering) return (await touroku.actions.default(eventOf(`/touroku?p=${provider}&next=%2Fwatashi`, now, values) as never)) as unknown as Refused;
		return (await actions[provider](eventOf(`/login?/${provider}&next=%2Fwatashi`, now, { next: '/watashi', ...values }) as never)) as unknown as Refused;
	} catch (e) {
		const to = (e as { location?: string }).location;
		if (!to) throw e;
		return new URL(to, ORIGIN);
	}
}
/** /login から入った人は、お約束の画面を通る（Issue #291）。いまの版に同意していれば、その先へ送られる */
async function throughConsent(to: string, now: string): Promise<string> {
	if (!to.startsWith('/yakusoku?')) return to;
	const event = eventOf(to, now);
	event.locals.user = { id: rows('SELECT user_id AS id FROM session ORDER BY rowid DESC LIMIT 1')[0].id };
	try {
		await yakusoku.load(event as never);
		return to;
	} catch (e) {
		const next = (e as { location?: string }).location;
		if (!next) throw e;
		return next;
	}
}
/** Yahoo! のトークンの窓口へ送ったもの */
let tokenRequest: Request | undefined;
/** 提供元から戻って、実際に着いた所 */
let landed = '';
/** 提供元から戻る。トークンの応答には、頼んだ権限で返るもの（sub だけ）を入れる。戻り先を返す */
async function comeBack(provider: Provider, authorize: URL, now: string, sub: string, github?: () => Response | Promise<Response>, claims: object = provider === 'yahoo' ? { iss: 'https://auth.login.yahoo.co.jp/yconnect/v2', aud: ['y-client'] } : {}): Promise<string> {
	const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
	const idToken = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub, aud: 'client', exp: 9_999_999_999, ...claims })}.x`;
	const asked: string[] = [];
	const before = people().length;
	vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input instanceof Request ? input.url : input);
		asked.push(url);
		if (provider === 'yahoo') tokenRequest = new Request(input as string, init);
		if (url.startsWith('https://api.github.com/')) return github ? github() : Response.json(githubUser(Number(sub)));
		if (provider === 'github') return Response.json({ access_token: 'secret-access', token_type: 'bearer', scope: '' });
		return Response.json({ access_token: 'secret-access', refresh_token: 'secret-refresh', id_token: idToken, token_type: 'Bearer', expires_in: 3600 });
	});
	try {
		const event = eventOf(`/api/auth/callback/${provider}?code=c&state=${authorize.searchParams.get('state')}`, now);
		// 本物と同じ入口（src/hooks.server.ts）を通す
		const res = await handle({ event: event as never, resolve: async () => new Response('ほかの経路', { status: 500 }) });
		sent = res.headers.getSetCookie();
		for (const line of sent) {
			const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
			setCookie(name, decodeURIComponent(value), /max-age=0/i.test(line) ? { maxAge: 0 } : {});
		}
		// トークンを受け取るほかに、提供元へ聞きに行かない（GitHub は、番号を GET /user の1回だけで読む。メールは聞かない）
		expect(asked.length).toBeLessThanOrEqual(provider === 'github' ? 2 : 1);
		if (asked[1]) expect(asked[1]).toBe('https://api.github.com/user');
		landed = await throughConsent(res.headers.get('location') ?? `status ${res.status}`, now);
		// 登録した直後（人が増えたとき）だけ、「はじめの設定」（Issue #349）を通る。「次へ」を押したことにして、その先を返す
		if (people().length > before) expect(landed).toMatch(/^\/hajimete/);
		return people().length > before ? (new URL(landed, ORIGIN).searchParams.get('next') ?? '/watashi') : landed;
	} finally {
		vi.unstubAllGlobals();
	}
}
/** GET /user の応答。頼まなくても、公開のプロフィールは返る */
const githubUser = (id: unknown) => ({ id, login: 'himitsu-login', node_id: 'himitsu-node', name: 'himitsu-name', email: 'himitsu@example.test', avatar_url: 'https://avatars.example.test/himitsu' });
const rows = (sql: string) => JSON.parse(JSON.stringify(sqlite.prepare(sql).all()));
const people = () => rows("SELECT email FROM user WHERE id <> 'op' ORDER BY email").map((r: { email: string }) => r.email);
const agree = { agree: AGREEMENT_VERSION, records: AGREEMENT_VERSION };
const registerPage = async (search: string) => (await touroku.load(eventOf(`/touroku${search}`, OPEN) as never)) as Record<string, unknown>;
/** 画面を開いて送られる先（送られなければ null） */
const sentTo = async (path: string) => {
	const open = path.startsWith('/touroku') ? touroku.load : load;
	try {
		await open(eventOf(path, OPEN) as never);
		return null;
	} catch (e) {
		const to = (e as { location?: string }).location;
		if (!to) throw e;
		return to;
	}
};
const page = async (now: string, search = '') => (await load(eventOf(`/login${search}`, now) as never)) as Record<string, unknown>;

test('基準1：提供元に頼む権限は、使うものだけ（LINE は openid、Google は openid と profile。メールは頼まない）', async () => {
	const scope = async (p: 'google' | 'line') => ((await press(p, OPEN)) as URL).searchParams.get('scope')?.split(' ').sort();
	expect(await scope('line')).toEqual(['openid']);
	expect(await scope('google')).toEqual(['openid', 'profile']);
});

test.each(['google', 'line'] as const)('メールも名前も返らなくても、登録、2回目のログインが通り、トークン類は残らない（%s）', async (p) => {
	await requireInvite(false);
	const go = async (form = {}) => comeBack(p, (await press(p, OPEN, form)) as URL, OPEN, 'abc123');
	expect(await go(agree)).toBe('/watashi');
	expect(await go()).toBe('/watashi');
	expect(people()).toEqual([`${p}-${keyOf(p, 'abc123')}@users.invalid`]);
	expect(rows("SELECT name FROM user WHERE id <> 'op'")[0].name).toMatch(/^参加者\d{6}$/);
	expect(rows('SELECT provider_id, account_id, access_token, refresh_token, id_token FROM account')).toEqual([{ provider_id: p, account_id: keyOf(p, 'abc123'), access_token: null, refresh_token: null, id_token: null }]);
	expect(rows('SELECT count(*) AS n FROM session WHERE ip_address IS NULL OR ip_address = \'\'')).toEqual([{ n: 2 }]);
});

test('基準3：LINE_LOGIN が "1" のときだけ LINE で入れる。ほかの値と書き忘れでは、ボタンを出さず、送信も、戻ってきた人も断る', async () => {
	await requireInvite(false);
	expect((await page(OPEN)).providers).toEqual(['google', 'line', 'yahoo', 'github']);
	const started = (await press('line', OPEN, agree)) as URL;
	expect(started.host).toBe('access.line.me');
	for (const value of [undefined, '', '0', 'true', ' 1']) {
		held.env.LINE_LOGIN = value;
		expect((await page(OPEN)).providers, String(value)).toEqual(['google', 'yahoo', 'github']);
		expect(await press('line', OPEN), String(value)).toMatchObject({ status: 403, data: { message: ja.login.closed('LINE') } });
		// 登録の画面は、ログインの画面へ戻す
		expect(((await press('line', OPEN, agree)) as URL).pathname, String(value)).toBe('/login');
		expect(await sentTo('/touroku?p=line&next=%2Fwatashi'), String(value)).toBe('/login?next=%2Fwatashi');
		expect(((await press('google', OPEN)) as URL).host).toBe('accounts.google.com');
	}
	// 隠す前に押した人が戻ってきても、登録しない
	held.env.LINE_LOGIN = '1';
	const before = (await press('line', OPEN, agree)) as URL;
	held.env.LINE_LOGIN = undefined;
	expect(await comeBack('line', before, OPEN, 'abc123')).toMatch(/^\/touroku\?p=line&next=%2Fwatashi&error=/);
	expect(people()).toEqual([]);
});

test('SIGNUP_CLOSED が "1" なら新しい登録だけを断る。招待コードは使われずに残り、登録した人は入れる', async () => {
	const go = async (sub: string, form = {}, close = false) => {
		const to = (await press('google', BEFORE, form)) as URL;
		// 押したあとで止めても効く
		if (close) held.env.SIGNUP_CLOSED = '1';
		return comeBack('google', to, BEFORE, sub);
	};
	sqlite.exec("INSERT INTO invites (code, created_by, created_at) VALUES ('MNPQRSTUVWXY', 'op', 0)");
	expect(await go('old', { ...agree, invite: 'MNPQRSTUVWXY' })).toBe('/watashi');
	expect(await go('new', { ...agree, invite: CODE }, true)).toMatch(/^\/touroku\?p=google&next=%2Fwatashi&error=signup_closed/);
	// 同意もコードもなくても、理由は「止めている」
	expect(await go('new')).toMatch(/^\/login\?p=google&next=%2Fwatashi&error=signup_closed/);
	expect(usedCount()).toBe(0);
	expect(await go('old')).toBe('/watashi');
	expect(people()).toEqual([`google-${keyOf('google', 'old')}@users.invalid`]);
	// 戻すと、残ったコードで登録できる
	delete held.env.SIGNUP_CLOSED;
	expect(await go('new', { ...agree, invite: CODE })).toBe('/watashi');
});

test('登録を止めているあいだは、ログインの画面に前もって出す。止めていないときに、止めたときの URL を開いても出さない', async () => {
	for (const value of [undefined, '', '0']) {
		held.env.SIGNUP_CLOSED = value;
		expect(await page(BEFORE)).toMatchObject({ signupClosed: false });
		expect(await registerPage('?p=google')).toMatchObject({ signupClosed: false, inviteRequired: true });
		expect((await page(BEFORE, '?error=signup_closed')).failed).toBe('other');
	}
	held.env.SIGNUP_CLOSED = '1';
	expect(await page(BEFORE)).toMatchObject({ signupClosed: true, inviteRequired: false, failed: null });
	expect(await registerPage('?p=google')).toMatchObject({ signupClosed: true, inviteRequired: false });
	expect(await press('google', OPEN, { ...agree, invite: CODE })).toMatchObject({ status: 403, data: { message: ja.login.signupClosed } });
	expect((await page(BEFORE, '?error=signup_closed')).failed).toBe('closed');
});

// Issue #274：1つのコードを決めた人数まで（設計書 docs/spec/274.md）
describe('Issue #274：招待コードの人数と、要る・要らないの切り替え', () => {
	const go = async (sub: string, form: Record<string, string> = {}, before?: () => void) => {
		const to = (await press('google', OPEN, form)) as URL;
		before?.();
		return comeBack('google', to, OPEN, sub);
	};
	const withCode = { ...agree, invite: CODE };

	test('基準2・4：1月1日を過ぎてもコードが要る。上限の人数まで登録でき、次の人は断る。登録した人はコードなしで入れる', async () => {
		sqlite.exec('UPDATE invites SET max_uses = 2');
		expect(await press('google', OPEN, agree)).toMatchObject({ status: 400, data: { inviteError: ja.touroku.inviteMissing } });
		// コードの Cookie がないまま戻っても、hook が断る
		expect(await go('a', withCode, () => jar.delete('invite'))).toMatch(/^\/touroku\?.*\berror=invite_required/);
		expect(await go('a', withCode)).toBe('/watashi');
		expect(await go('b', withCode)).toBe('/watashi');
		expect(await go('c', withCode)).toMatch(/^\/touroku\?p=google&next=%2Fwatashi&error=invite_required/);
		expect(await go('a')).toBe('/watashi');
		expect(usedCount()).toBe(2);
		expect(rows('SELECT count(*) AS n, count(DISTINCT user_id) AS u FROM invite_uses')).toEqual([{ n: 2, u: 2 }]);
		expect(people()).toHaveLength(2);
	});

	test('基準3：同意がない、コードが止まった、利用者の行を作れないときは、使った人数が増えない', async () => {
		expect(await go('a', withCode, () => jar.delete('agree'))).toMatch(/^\/touroku\?p=google&next=%2Fwatashi&error=agreement_required/);
		expect(usedCount()).toBe(0);
		const real = held.env.DB;
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = () => {
			const d1 = d1Of(sqlite);
			const no = async () => Promise.reject(new Error('D1_ERROR: UNIQUE constraint failed: user.email'));
			const s = { bind: () => s, all: no, raw: no, run: no };
			held.env.DB = { ...d1, prepare: (sql: string) => (/insert into "user"/i.test(sql) ? s : d1.prepare(sql)) };
		};
		expect(await go('a', withCode, broken)).toMatch(/^\/touroku\?p=google&next=%2Fwatashi&error=/);
		quiet.mockRestore();
		held.env.DB = real;
		expect(usedCount()).toBe(0);
		expect(await go('a', withCode, () => sqlite.exec('UPDATE invites SET revoked_at = 1'))).toMatch(/^\/touroku\?p=google&next=%2Fwatashi&error=invite_required/);
		sqlite.exec('UPDATE invites SET revoked_at = NULL');
		expect(await go('a', withCode)).toBe('/watashi');
		expect(usedCount()).toBe(1);
	});

	test('基準2：登録したあとの記録に失敗しても、人数は戻さない（登録した人がいるのに減ると、上限を超える）', async () => {
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
		sqlite.exec("CREATE TRIGGER kowasu BEFORE INSERT ON agreements BEGIN SELECT RAISE(ABORT, 'x'); END");
		await go('a', withCode).then(() => {}, () => {});
		quiet.mockRestore();
		expect(people()).toHaveLength(1);
		expect(usedCount()).toBe(1);
		// どのコードで登録したかは、同意の記録より先に書く（最初の運営を決める SQL が使う）
		expect(rows('SELECT code FROM invite_uses')).toEqual([{ code: CODE }]);
	});

	test('基準5：要らなくすると同意だけで登録でき、送られたコードは見ない。また要るようにすると断る', async () => {
		expect(await registerPage('?p=google')).toMatchObject({ inviteRequired: true });
		// ログインの画面にも、招待コードが要ることを前もって出す（Issue #275）
		expect(await page(OPEN)).toMatchObject({ inviteRequired: true });
		await requireInvite(false);
		expect(await registerPage('?p=google')).toMatchObject({ inviteRequired: false });
		expect(await page(OPEN)).toMatchObject({ inviteRequired: false });
		expect(await go('a', { ...agree, invite: CODE })).toBe('/watashi');
		expect(usedCount()).toBe(0);
		// お約束への同意は、要らないあいだも要る
		expect(await go('b')).toMatch(/^\/login\?p=google&next=%2Fwatashi&error=agreement_required/);
		// 要らないあいだに始めた人も、戻ったときの設定で決まる
		expect(await go('b', agree, () => sqlite.exec("INSERT INTO invite_requirement_logs (required, actor_user_id, created_at) VALUES (1, 'op', 2)"))).toMatch(/^\/touroku\?p=google&next=%2Fwatashi&error=invite_required/);
		expect(people()).toHaveLength(1);
	});
});

// Issue #275：ログインと、はじめての方の登録を分ける（設計書 docs/spec/275.md）
describe('Issue #275：ログインと、はじめての方の登録', () => {
	const full = { ...agree, invite: CODE };
	const count = () => rows("SELECT (SELECT count(*) FROM user WHERE id <> 'op') AS users, (SELECT count(*) FROM account) AS accounts, (SELECT count(*) FROM session) AS sessions, (SELECT used_count FROM invites) AS used")[0];
	const NOTHING = { users: 0, accounts: 0, sessions: 0, used: 0 };

	test.each(['google', 'line'] as const)('基準1〜3・5：登録のない人は、戻ると同じ提供元の登録の画面に着き、登録すると行き先へ着く。それまで何も残らない（%s）', async (p) => {
		const back = await comeBack(p, (await press(p, OPEN)) as URL, OPEN, 'SUB777');
		expect(back).toMatch(/^\/login\?/);
		const to = await sentTo(back);
		expect(to).toBe(`/touroku?p=${p}&next=%2Fwatashi`);
		expect(await registerPage(to!.slice('/touroku'.length))).toMatchObject({ provider: p, next: '/watashi', failed: null, invite: '', agreed: false });
		expect(count()).toEqual(NOTHING);
		expect(rows('SELECT count(*) AS n FROM verification')).toEqual([{ n: 0 }]);
		expect([...jar.values()].join('\n')).not.toMatch(/SUB777|h1-/);

		expect(await comeBack(p, (await press(p, OPEN, full)) as URL, OPEN, 'SUB777')).toBe('/watashi');
		expect(count()).toEqual({ users: 1, accounts: 1, sessions: 1, used: 1 });
		for (const name of ['invite', 'agree']) expect(jar.has(name), name).toBe(false);
		// 次からは、最初の画面のボタンだけで入れる
		expect(await comeBack(p, (await press(p, OPEN)) as URL, OPEN, 'SUB777')).toBe('/watashi');
		expect(count()).toMatchObject({ users: 1, sessions: 2 });
	});

	test('基準3：コードの形、同意の抜け、確認の失敗は、提供元へ送らずに断り、入れたものを返す', async () => {
		expect(await press('google', OPEN, { invite: 'abc' })).toMatchObject({ status: 400, data: { inviteError: ja.touroku.inviteInvalid, agreeError: ja.agreement.agreeRequired, invite: 'abc', agreed: false } });
		expect(await press('google', OPEN, { ...agree, invite: ' ' })).toMatchObject({ status: 400, data: { inviteError: ja.touroku.inviteMissing, agreeError: null, agreed: true } });
		expect(await press('google', OPEN, { invite: CODE, agree: 'on' })).toMatchObject({ status: 400, data: { inviteError: null, agreeError: ja.agreement.agreeRequired, invite: CODE } });
		expect(await press('google', OPEN, { ...full, 'cf-turnstile-response': 'x' })).toMatchObject({ status: 400, data: { message: ja.guard.turnstileFailed, invite: CODE, agreed: true } });
		const long = (await press('google', OPEN, { invite: 'A'.repeat(5000) })) as unknown as { data: { invite: string } };
		expect(long.data.invite.length).toBeLessThanOrEqual(100);
		expect([...jar.keys()]).toEqual([]);
		expect(rows('SELECT count(*) AS n FROM verification')).toEqual([{ n: 0 }]);
	});

	test('基準3：コードが使えずに戻ると、登録の画面で理由が出て、入れたものが1回だけ欄に戻る', async () => {
		sqlite.exec('UPDATE invites SET revoked_at = 1');
		const back = await comeBack('google', (await press('google', OPEN, full)) as URL, OPEN, 'a');
		expect(back).toMatch(/^\/touroku\?p=google&next=%2Fwatashi&error=invite_required/);
		const search = back.slice('/touroku'.length);
		expect(await registerPage(search)).toMatchObject({ failed: 'invite', invite: CODE, agreed: true, next: '/watashi' });
		expect(jar.has('invite') || jar.has('agree')).toBe(false);
		expect(await registerPage(search)).toMatchObject({ invite: '', agreed: false });
		// 提供元でやめて戻ったとき、同意の期限が切れたとき、登録と関係のない理由
		expect(await registerPage('?p=google&error=access_denied')).toMatchObject({ failed: 'other' });
		expect(await registerPage('?p=google&error=agreement_required')).toMatchObject({ failed: 'agreement' });
	});

	test('基準5：前の人が入れたコードと同意は、次の人に使われず、見えない', async () => {
		// 前の人が、登録の画面で送ったあと、提供元の画面で離れた
		await press('google', OPEN, full);
		expect(jar.has('invite') && jar.has('agree')).toBe(true);
		const left = new Map(jar);
		// 次の人が、最初の画面から始める
		const back = await comeBack('google', (await press('google', OPEN)) as URL, OPEN, 'b');
		expect(await sentTo(back)).toMatch(/^\/touroku\?/);
		expect(count()).toEqual(NOTHING);
		// 登録の画面を直に開いても、欄には出ず、Cookie も消える
		jar = new Map(left);
		expect(await registerPage('?p=google')).toMatchObject({ invite: '', agreed: false });
		expect(jar.has('invite') || jar.has('agree')).toBe(false);
		// 登録のある人が、登録の画面から入ったときも残さない
		await comeBack('google', (await press('google', OPEN, full)) as URL, OPEN, 'c');
		expect(await comeBack('google', (await press('google', OPEN, full)) as URL, OPEN, 'c')).toBe('/watashi');
		expect(jar.has('invite') || jar.has('agree')).toBe(false);
		expect(count()).toMatchObject({ users: 1, used: 1 });
	});

	test('基準5：前の人が離れた提供元の画面で、次の人がやめて戻っても、前の人のコードと同意は出ず、消える', async () => {
		const to = (await press('google', OPEN, full)) as URL;
		const left = new Map(jar);
		// 提供元の画面の「キャンセル」。提供元は、code の代わりに error を付けて戻す
		const event = eventOf(`/api/auth/callback/google?error=access_denied&state=${to.searchParams.get('state')}`, OPEN);
		const back = (await handle({ event: event as never, resolve: async () => new Response('ほかの経路', { status: 500 }) })).headers.get('location')!;
		expect(back).toMatch(/^\/touroku\?p=google&next=%2Fwatashi&error=access_denied/);
		// ほかの理由、知らない理由でも同じ
		for (const search of [back.slice('/touroku'.length), '?p=google&error=signup_closed', '?p=google&error=unable_to_create_user', '?p=google&error=', '?p=google&error=x']) {
			jar = new Map(left);
			expect(await registerPage(search), search).toMatchObject({ failed: 'other', invite: '', agreed: false });
			expect(jar.has('invite') || jar.has('agree'), search).toBe(false);
		}
	});

	// Issue #287：途中の状態が分からなくなると、Better Auth は errorCallbackURL を読めず、既定の /api/auth/error（ない道）へ送っていた
	describe('ログインの途中の状態がなくなって戻ったとき', () => {
		const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
		/** 途中の状態の記録が残っていれば、行き先（next）も分かる */
		const lost: [string, (to: URL) => string, boolean][] = [
			['期限が切れた', (to) => (sqlite.exec('UPDATE verification SET expires_at = 0'), `?code=c&state=${to.searchParams.get('state')}`), true],
			['記録が消えた', (to) => (sqlite.exec('DELETE FROM verification'), `?code=c&state=${to.searchParams.get('state')}`), false],
			['別のブラウザで戻った', (to) => ([...jar.keys()].filter((k) => /state/.test(k)).forEach((k) => jar.delete(k)), `?code=c&state=${to.searchParams.get('state')}`), true],
			['state がない', () => '?error=%3Cb%3Ewarui&error_description=warui', false]
		];
		const back = async (p: string, search: string) => {
			const event = eventOf(`/api/auth/callback/${p}${search}`, OPEN);
			return (await handle({ event: event as never, resolve: async () => new Response('ほかの経路', { status: 404 }) })).headers.get('location')!;
		};

		test.each(lost)('%s：ログインの画面で、もう一度試すように出す。登録の途中なら、登録の画面で出す。往復せず、コードと同意は残らない', async (_, lose, known) => {
			const log = quiet();
			const next = known ? '&next=%2Fwatashi' : '';
			for (const p of ['google', 'line'] as const) {
				const to = await back(p, lose((await press(p, OPEN)) as URL));
				expect(to).toMatch(new RegExp(`^/login\\?p=${p}${next}&error=[a-z_]+$`));
				expect(await sentTo(to)).toBeNull();
				const shown = await page(OPEN, to.slice('/login'.length));
				expect(shown.failed).toBe('other');
				expect(JSON.stringify(shown)).not.toMatch(/state|warui|restart/);

				const search = lose((await press(p, OPEN, full)) as URL);
				expect(jar.has('invite') && jar.has('agree')).toBe(true);
				const register = await back(p, search);
				expect(register).toMatch(new RegExp(`^/touroku\\?p=${p}${next}&error=[a-z_]+$`));
				expect(await registerPage(register.slice('/touroku'.length))).toMatchObject({ provider: p, failed: 'other', invite: '', agreed: false });
				expect(jar.has('invite') || jar.has('agree')).toBe(false);
			}
			log.mockRestore();
			expect(count()).toEqual(NOTHING);
		});

		test('登録の途中で LINE を隠しても、ログインの画面で止まり、コードと同意は残らない', async () => {
			const log = quiet();
			const search = lost[1][1]((await press('line', OPEN, full)) as URL);
			held.env.LINE_LOGIN = '0';
			let at: string | null = await back('line', search);
			let last = '';
			for (let i = 0; at !== null; i++) {
				expect(i, at).toBeLessThan(3);
				last = at;
				at = await sentTo(at);
			}
			log.mockRestore();
			// 理由も失わない
			expect(last).toBe(`/login?error=failed`);
			expect((await page(OPEN, last.slice('/login'.length))).failed).toBe('other');
			expect(jar.has('invite') || jar.has('agree')).toBe(false);
		});

		test('理由の付いたログインの画面を開くと、前に入れたコードと同意を消す', async () => {
			await press('google', OPEN, full);
			await page(OPEN, '?p=google&error=access_denied');
			expect(jar.has('invite') || jar.has('agree')).toBe(false);
		});
	});

	test('信頼の境界：知らない提供元はログインの画面へ戻し、行き先は外へ出さず、理由の値は画面のデータに入れない', async () => {
		for (const p of ['', 'GOOGLE', 'Yahoo', 'google ', '__proto__', '<b>x</b>']) {
			expect(await sentTo(`/touroku?p=${encodeURIComponent(p)}&next=%2Fkadai`), p).toBe('/login?next=%2Fkadai');
			expect(await sentTo(`/login?p=${encodeURIComponent(p)}&error=agreement_required`), p).toBeNull();
			// 送り直すときの理由は決まった語にし、届いた値を引き継がない
			expect(await sentTo(`/touroku?p=${encodeURIComponent(p)}&error=%3Cb%3Exx&next=%2Fkadai`), p).toBe('/login?next=%2Fkadai&error=failed');
		}
		for (const next of ['https://evil.example/', '//evil.example', '/\\evil.example', '/.//evil.example', 'javascript:alert(1)']) {
			expect(await sentTo(`/login?p=google&error=agreement_required&next=${encodeURIComponent(next)}`), next).toBe('/touroku?p=google');
			expect((await registerPage(`?p=google&next=${encodeURIComponent(next)}`)).next, next).toBe('/');
		}
		const odd = JSON.stringify([await registerPage('?p=google&error=%3Cb%3Exx&error_description=yy'), await page(OPEN, '?p=google&error=%3Cb%3Exx&error_description=yy')]);
		expect(odd).not.toMatch(/xx|yy/);
		// 記号や日本語の入った行き先でも、ログインを始められ、戻っても同じ
		const next = "/kensaku?q=法律 (1)!*'~&x=1#a";
		const start = await (actions.google(eventOf('/login?/google', OPEN, { next, 'cf-turnstile-response': 'test-pass' }) as never) as Promise<unknown>).then(() => null, (e: { location: string }) => new URL(e.location));
		const back = await comeBack('google', start!, OPEN, 'n');
		const to = (await sentTo(back))!;
		expect(decodeURIComponent(((await registerPage(to.slice('/touroku'.length))).next as string))).toBe(next);
	});
});

// Issue #203：DB が失敗したときの記録（設計書 docs/spec/203.md の4）。Better Auth は、失敗をそのまま console に渡す
describe('DB が失敗しても、記録に値を残さない', () => {
	const METHODS = ['error', 'warn', 'log', 'info', 'debug'] as const;
	const original = Object.fromEntries(METHODS.map((m) => [m, console[m]]));
	let shown: string[];
	beforeEach(async () => {
		await requireInvite(false);
		shown = [];
		for (const m of METHODS) console[m] = (...a: unknown[]) => void shown.push(a.map((x) => (x instanceof Error ? `${x.stack} ${JSON.stringify(x)}` : inspect(x, { depth: 6 }))).join(' '));
	});
	afterEach(() => void Object.assign(console, original));

	/** この形の SQL だけを失敗させる */
	const failOn = (pattern: RegExp) => {
		const real = d1Of(sqlite);
		held.env.DB = {
			...real,
			prepare: (sql: string) => {
				if (!pattern.test(sql)) return real.prepare(sql);
				const no = async () => Promise.reject(new Error('D1_ERROR: no such table: kowareta: SQLITE_ERROR'));
				const s = { bind: () => s, all: no, raw: no, run: no };
				return s;
			}
		};
	};
	/** 登録を済ませて、値を集める */
	async function member() {
		expect(await comeBack('google', (await press('google', OPEN, agree)) as URL, OPEN, 'SUB777')).toBe('/watashi');
		const [{ token }] = rows('SELECT token FROM session');
		return { token, headers: new Headers({ cookie: [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '), 'user-agent': 'UA-himitsu' }) };
	}
	const check = (token = 'なし') => {
		const all = shown.join('\n');
		expect(all, '何かは記録する').not.toBe('');
		for (const secret of ['SUB777', keyOf('google', 'SUB777'), 'users.invalid', 'UA-himitsu', token, 'secret-access', 'params:']) expect(all.includes(secret), `${secret}：${all.slice(0, 600)}`).toBe(false);
		expect(all).toContain('no such table: kowareta');
	};

	test('セッションの読み出し', async () => {
		const { token, headers } = await member();
		shown = [];
		failOn(/from "session"/i);
		await createAuth(held.env as never).api.getSession({ headers }).then(() => {}, () => {});
		check(token);
	});

	test('セッションの人の読み出し（Better Auth が console に直に書く所。Worker の入口でかぶせる）', async () => {
		const { token, headers } = await member();
		shown = [];
		guardConsole(console);
		failOn(/from "user"/i);
		await createAuth(held.env as never).api.getSession({ headers }).then(() => {}, () => {});
		check(token);
	});

	test.each([
		['提供元とのつながりの読み出し', /select.* from "account"/i],
		['利用者の作成', /insert into "user"/i],
		['提供元とのつながりの作成', /insert into "account"/i],
		['セッションの作成', /insert into "session"/i],
		['途中の状態の読み出し', /from "verification"/i]
	])('提供元から戻ったとき：%s', async (_, pattern) => {
		const to = (await press('google', OPEN, agree)) as URL;
		failOn(pattern);
		// 失敗が外へ投げられたら、SvelteKit の handleError が記録する（log.test.ts）
		await comeBack('google', to, OPEN, 'SUB777').then(() => {}, (e) => logFailure('handleError の代わり', e));
		check();
	});

	test('ログインを始めるとき', async () => {
		failOn(/insert into "verification"/i);
		await press('google', OPEN, agree).then(() => {}, (e) => logFailure('handleError の代わり', e));
		check();
	});
});

describe('Issue #254：DB が流出しても、ログインや本人の特定に使えない', () => {
	beforeEach(async () => void (await requireInvite(false)));
	/** DB の全部の表の、全部の文字の値 */
	const everyText = () => {
		const tables = rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((t: { name: string }) => t.name) as string[];
		return tables.flatMap((t) => (rows(`SELECT * FROM "${t}"`) as Record<string, unknown>[]).flatMap((r) => Object.values(r).filter((v): v is string => typeof v === 'string' && v !== '')));
	};
	const whoIs = async (cookie: string) => (await createAuth(held.env as never).api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? null;
	const NAME = 'better-auth.session_token';

	test('DB の中の値だけでは、だれのアカウントにもログインできない。本人の Cookie では入れる', async () => {
		expect(await comeBack('google', (await press('google', OPEN, agree)) as URL, OPEN, 'SUB777')).toBe('/watashi');
		const real = jar.get(NAME)!;
		expect(await whoIs(`${NAME}=${encodeURIComponent(real)}`)).not.toBeNull();

		const values = [...new Set(everyText())];
		const [{ token }] = rows('SELECT token FROM session');
		expect(values).toContain(token);
		// Cookie は「トークン.署名」。署名には BETTER_AUTH_SECRET が要り、DB にはない
		expect(real.startsWith(`${token}.`)).toBe(true);
		const sign = (secret: string) => createHmac('sha256', secret).update(token).digest('base64');
		const forged = [...values, `${token}.`, ...values.map((v) => `${token}.${v}`), ...values.filter((v) => v.length > 8).map((v) => `${token}.${sign(v)}`)];
		for (const value of forged) for (const name of [NAME, `__Secure-${NAME}`]) expect(await whoIs(`${name}=${encodeURIComponent(value)}`), value.slice(0, 80)).toBeNull();
		// 署名の作り方が合っていること（秘密の値があれば作れてしまう。DB と同時に漏らさない）
		expect(await whoIs(`${NAME}=${encodeURIComponent(`${token}.${sign(String(held.env.BETTER_AUTH_SECRET))}`)}`)).not.toBeNull();
	});

	test('Issue #289：役職はセッションと一緒に読めるが、本人は書けない', async () => {
		expect(await comeBack('google', (await press('google', OPEN, agree)) as URL, OPEN, 'SUB777')).toBe('/watashi');
		const cookie = `${NAME}=${encodeURIComponent(jar.get(NAME)!)}`;
		const auth = createAuth(held.env as never);
		const roleNow = async () => (await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.role ?? null;
		expect(await roleNow()).toBeNull();
		await expect(auth.api.updateUser({ body: { role: 'operator' } as never, headers: new Headers({ cookie }) })).rejects.toThrow();
		expect(rows("SELECT role FROM user WHERE id <> 'op'")).toEqual([{ role: null }]);
		// 付け外しは、次の要求からすぐ効く
		sqlite.exec("UPDATE user SET role = 'moderator' WHERE id <> 'op'");
		expect(await roleNow()).toBe('moderator');
	});

	test.each(['google', 'line'] as const)('提供元の番号、ブラウザの情報、IP アドレスは、どの表にも残らない（%s）', async (p) => {
		for (let i = 0; i < 2; i++) expect(await comeBack(p, (await press(p, OPEN, agree)) as URL, OPEN, 'SUB777')).toBe('/watashi');
		const all = everyText().join('\n').toLowerCase();
		for (const secret of ['sub777', 'ua-himitsu', '203.0.113.1', '127.0.0.1']) expect(all.includes(secret), secret).toBe(false);
		expect(rows('SELECT DISTINCT user_agent AS a FROM session')).toEqual([{ a: null }]);
	});

	test('同じ番号でも、提供元が違えば、別の値になる。秘密の値がなければ、登録もログインもしない', async () => {
		for (const p of ['google', 'line'] as const) await comeBack(p, (await press(p, OPEN, agree)) as URL, OPEN, 'SUB777');
		expect(new Set(rows('SELECT account_id AS a FROM account').map((r: { a: string }) => r.a)).size).toBe(2);
		const before = rows('SELECT count(*) AS n FROM user');
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
		for (const missing of [undefined, '', 'short']) {
			held.env.ACCOUNT_ID_SECRET = missing;
			const to = (await press('google', OPEN, agree)) as URL;
			await expect(comeBack('google', to, OPEN, 'NEW888'), String(missing)).rejects.toThrow(/ACCOUNT_ID_SECRET/);
		}
		quiet.mockRestore();
		expect(rows('SELECT count(*) AS n FROM user')).toEqual(before);
	});

	test('番号の形が違う応答では、登録しない（信頼の境界）', async () => {
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
		for (const sub of ['', 5, null, undefined, { a: 1 }]) {
			expect(await comeBack('google', (await press('google', OPEN, agree)) as URL, OPEN, sub as string), String(sub)).toMatch(/^\/touroku\?p=google&next=%2Fwatashi&error=/);
		}
		quiet.mockRestore();
		expect(people()).toEqual([]);
	});
});

// Issue #291：お約束・利用規約・プライバシーポリシーへの同意（設計書 docs/spec/291.md）
describe('Issue #291：3つの文書と、票と立場の記録への同意', () => {
	test('基準4：2つのチェックがそろわないと、登録へ進めない。足りないほうに理由を出し、招待コードは使わない', async () => {
		const all = { ...agree, invite: CODE };
		const cases: [Record<string, string>, object][] = [
			[{ agree: AGREEMENT_VERSION, invite: CODE }, { agreeError: null, recordsError: ja.agreement.recordsRequired, agreed: true, records: false }],
			[{ records: AGREEMENT_VERSION, invite: CODE }, { agreeError: ja.agreement.agreeRequired, recordsError: null, agreed: false, records: true }],
			[{ ...all, records: 'on' }, { recordsError: ja.agreement.recordsRequired }],
			[{ ...all, records: 'beta-5' }, { recordsError: ja.agreement.recordsRequired }]
		];
		for (const [form, data] of cases) {
			expect(await press('google', OPEN, form)).toMatchObject({ status: 400, data });
			expect(jar.has('agree')).toBe(false);
		}
		expect(usedCount()).toBe(0);
		expect(await comeBack('google', (await press('google', OPEN, all)) as URL, OPEN, 'a')).toBe('/watashi');
		expect(usedCount()).toBe(1);
		expect(rows("SELECT version FROM agreements WHERE user_id <> 'op'")).toEqual([{ version: AGREEMENT_VERSION }]);
	});

	test('基準5：前の版に同意した人は、ログインのあとに同意の画面へ。いまの版に同意した人は、行き先へ直に', async () => {
		await comeBack('google', (await press('google', OPEN, { ...agree, invite: CODE })) as URL, OPEN, 'a');
		const login = async () => comeBack('google', (await press('google', OPEN)) as URL, OPEN, 'a');
		expect(await login()).toBe('/watashi');
		sqlite.exec("UPDATE agreements SET version = 'beta-5'");
		expect(await login()).toBe('/yakusoku?next=%2Fwatashi&login=1');
		// 登録の画面から入ったときも同じ（登録の hook が動かないので、ここで記録する）
		expect(await comeBack('google', (await press('google', OPEN, { ...agree, invite: CODE })) as URL, OPEN, 'a')).toBe('/yakusoku?next=%2Fwatashi&login=1');
		expect(usedCount()).toBe(1);
	});
});

// Issue #266：GitHub のログイン（設計書 docs/spec/266.md）
describe('Issue #266：GitHub', () => {
	const everything = () =>
		rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
			.filter((t: { name: string }) => !/^(?:search_trigram|search_bigram|readable_search)(?:_|$)/.test(t.name)) // 全文検索の索引（本文だけ）
			.flatMap((t: { name: string }) => rows(`SELECT * FROM "${t.name}"`))
			.map((r: object) => JSON.stringify(r)).join('\n');
	const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
	const go = async (form: Record<string, string> = {}, github?: () => Response | Promise<Response>, now = OPEN) => comeBack('github', (await press('github', now, form)) as URL, now, '42424242', github);

	test('基準1・2：登録、ログアウト、2回目で同じアカウントに戻る。権限を求めず、番号のほかは何も残らない', async () => {
		await requireInvite(false);
		const to = (await press('github', OPEN, agree)) as URL;
		expect(to.origin + to.pathname).toBe('https://github.com/login/oauth/authorize');
		expect(to.searchParams.get('scope') ?? '').toBe('');
		expect(to.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/callback/github`);
		expect(to.searchParams.get('code_challenge_method')).toBe('S256');
		expect(await comeBack('github', to, OPEN, '42424242')).toBe('/watashi');
		jar.clear();
		expect(await go()).toBe('/watashi');
		expect(people()).toEqual([`github-${keyOf('github', '42424242')}@users.invalid`]);
		expect(rows('SELECT provider_id, account_id, access_token, refresh_token, id_token, scope FROM account')).toEqual([{ provider_id: 'github', account_id: keyOf('github', '42424242'), access_token: null, refresh_token: null, id_token: null, scope: expect.toSatisfy((v) => !v) }]);
		const all = everything();
		expect(all).toContain(keyOf('github', '42424242'));
		expect(all).not.toMatch(/himitsu|secret-access|42424242\b(?<!h1-[0-9a-f]*)/);
	});

	test('基準3：GET /user が失敗したときと、id の形が違うときは、登録もログインもせず、始めた画面へ戻る', async () => {
		await requireInvite(false);
		const log = quiet();
		const bad: [string, () => Response | Promise<Response>][] = [
			['500', () => Response.json(githubUser(42424242), { status: 500 })],
			['401', () => Response.json({ message: 'himitsu' }, { status: 401 })],
			['JSON でない', () => new Response('<html>himitsu')],
			['null', () => Response.json(null)],
			['つながらない', () => Promise.reject(new TypeError('fetch failed himitsu'))],
			...['42424242', 0, -1, 1.5, 2 ** 53, null, undefined, true, { a: 1 }, [42424242]].map((id): [string, () => Response] => [`id：${JSON.stringify(id)}`, () => Response.json(githubUser(id))])
		];
		for (const [why, answer] of bad) {
			expect(await go(agree, answer), why).toMatch(/^\/touroku\?p=github&next=%2Fwatashi&error=/);
			expect(await go({}, answer), why).toMatch(/^\/login\?p=github&next=%2Fwatashi&error=/);
		}
		// 記録に、応答の中身もトークンも書かない
		expect(inspect(log.mock.calls, { depth: 9 })).not.toMatch(/himitsu|secret-access/);
		log.mockRestore();
		expect(people()).toEqual([]);
		expect(rows('SELECT count(*) AS n FROM session')).toEqual([{ n: 0 }]);
	});

	test('基準4：GITHUB_LOGIN が "1" で、鍵がそろったときだけ使える。隠しているあいだは、始めることも、戻ることも断る', async () => {
		await requireInvite(false);
		const hide: [string, unknown][] = [...[undefined, '', '0', 'true', ' 1'].map((v): [string, unknown] => ['GITHUB_LOGIN', v]), ['GITHUB_CLIENT_ID', undefined], ['GITHUB_CLIENT_ID', ''], ['GITHUB_CLIENT_SECRET', undefined], ['GITHUB_CLIENT_SECRET', '']];
		for (const [key, value] of hide) {
			const why = `${key}=${String(value)}`;
			const kept = held.env[key];
			const started = (await press('github', OPEN, agree)) as URL;
			held.env[key] = value;
			expect((await page(OPEN)).providers, why).toEqual(['google', 'line', 'yahoo']);
			expect(await press('github', OPEN), why).toMatchObject({ status: 403, data: { message: ja.login.closed('GitHub') } });
			expect(await sentTo('/touroku?p=github&next=%2Fwatashi'), why).toBe('/login?next=%2Fwatashi');
			// 隠す前に押した人が戻ってきても、登録しない
			const log = quiet();
			expect(await comeBack('github', started, OPEN, '42424242'), why).toMatch(/error=/);
			log.mockRestore();
			held.env[key] = kept;
		}
		expect(people()).toEqual([]);
		expect((await page(OPEN)).providers).toEqual(['google', 'line', 'yahoo', 'github']);
	});

	test('基準5：招待コード、同意、登録の停止、確認、国外からの制限が、ほかの経路と同じに働く', async () => {
		// 登録のない人がログインから入ると、登録の画面へ
		expect(await sentTo((await go()).replace(ORIGIN, ''))).toBe('/touroku?p=github&next=%2Fwatashi');
		expect(await registerPage('?p=github')).toMatchObject({ provider: 'github', inviteRequired: true });
		expect(await press('github', OPEN, { ...agree, invite: '' })).toMatchObject({ status: 400 });
		expect(await press('github', OPEN, { invite: CODE })).toMatchObject({ status: 400 });
		expect(await go({ ...agree, invite: 'ZZZZZZZZZZZZ' })).toMatch(/^\/touroku\?p=github.*error=invite_required/);
		expect(await press('github', OPEN, { 'cf-turnstile-response': 'warui' })).toMatchObject({ status: 400, data: { message: ja.guard.turnstileFailed } });
		for (const page of ['/login?/github', '/touroku?p=github']) {
			const abroad = eventOf(page, OPEN, { ...agree, invite: CODE, 'cf-turnstile-response': 'test-pass' });
			abroad.request.headers.set('x-test-country', 'US');
			const refused = page.startsWith('/login') ? await actions.github(abroad as never) : await touroku.actions.default(abroad as never);
			expect(refused, page).toMatchObject({ status: 403, data: { message: ja.guard.outsideJapan } });
		}
		held.env.SIGNUP_CLOSED = '1';
		expect(await go()).toMatch(/^\/login\?p=github.*error=signup_closed/);
		expect(usedCount()).toBe(0);
		delete held.env.SIGNUP_CLOSED;
		expect(people()).toEqual([]);
		expect(await go({ ...agree, invite: CODE })).toBe('/watashi');
		expect(usedCount()).toBe(1);
		// 登録した人は、登録を止めていても入れる
		held.env.SIGNUP_CLOSED = '1';
		expect(await go()).toBe('/watashi');
		// 同じ番号でも、ほかの提供元とは別の人
		expect(keyOf('github', '42424242')).not.toBe(keyOf('google', '42424242'));
	});

	test('途中の状態がなくなって戻っても、GitHub のログインの画面に着く', async () => {
		const log = quiet();
		await press('github', OPEN);
		const at = await comeBack('github', new URL('https://github.com/?state=shiranai'), OPEN, '42424242');
		log.mockRestore();
		expect(at).toMatch(/^\/login\?p=github&error=/);
	});
});

// Issue #339：前回使ったログイン方法（設計書 docs/spec/339.md）
describe('Issue #339：前回使ったログイン方法', () => {
	const LAST = 'last_login';
	const enter = async (p: Provider, form: Record<string, string> = {}) => comeBack(p, (await press(p, OPEN, form)) as URL, OPEN, '42424242');

	test('基準1・3：登録とログインで、提供元の名前だけを1年残す。断られたときは書かない', async () => {
		expect(await enter('line')).toMatch(/error=/);
		expect(jar.has(LAST)).toBe(false);
		await requireInvite(false);
		expect(await enter('google', agree)).toBe('/watashi');
		expect(jar.get(LAST)).toBe('google');
		const [line, ...more] = sent.filter((c) => c.startsWith(`${LAST}=`));
		expect(more).toEqual([]);
		for (const part of [/^last_login=google;/, /Max-Age=31536000/i, /HttpOnly/i, /Secure/i, /SameSite=Lax/i, /Path=\//i]) expect(line).toMatch(part);
		expect((await page(OPEN)).last).toBe('google');
		// 2回目のログインと、ほかの方法での登録で書き直す
		jar.delete(LAST);
		expect(await enter('google')).toBe('/watashi');
		expect(jar.get(LAST)).toBe('google');
		expect(await enter('github', agree)).toBe('/watashi');
		expect(jar.get(LAST)).toBe('github');
	});

	test('基準2：前回と違う方法で登録の画面に来たときだけ、前回の方法を渡す。登録は止めない', async () => {
		await requireInvite(false);
		expect((await registerPage('?p=google')).last).toBeNull();
		jar.set(LAST, 'google');
		expect((await registerPage('?p=google')).last).toBeNull();
		expect((await registerPage('?p=github&next=%2Fkadai')).last).toBe('google');
		expect(await enter('github', agree)).toBe('/watashi');
	});

	test('基準4・5：隠している方法、書き換えられた値、値のないときは、何も出さない', async () => {
		expect((await page(OPEN)).last).toBeNull();
		for (const value of ['', 'GOOGLE', 'facebook', '__proto__', '<b>x</b>', 'google ']) {
			jar.set(LAST, value);
			expect((await page(OPEN)).last, value).toBeNull();
			expect((await registerPage('?p=github')).last, value).toBeNull();
		}
		jar.set(LAST, 'line');
		held.env.LINE_LOGIN = '0';
		expect((await page(OPEN)).last).toBeNull();
		expect((await registerPage('?p=github')).last).toBeNull();
	});
});

// Issue #253：Yahoo! JAPAN ID のログイン（設計書 docs/spec/253.md）
describe('Issue #253：Yahoo! JAPAN ID', () => {
	const SUB = 'KVNE5DZLWIYHIMITSUURJOOEU';
	const go = async (form: Record<string, string> = {}, sub: unknown = SUB, claims?: object) => comeBack('yahoo', (await press('yahoo', OPEN, form)) as URL, OPEN, sub as string, undefined, claims);
	const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

	test('基準1：登録、ログアウト、2回目で同じアカウントに戻る。求めるのは openid だけで、番号もトークンも残らない', async () => {
		await requireInvite(false);
		const to = (await press('yahoo', OPEN, agree)) as URL;
		expect(to.origin + to.pathname).toBe('https://auth.login.yahoo.co.jp/yconnect/v2/authorization');
		expect(Object.fromEntries(['scope', 'client_id', 'redirect_uri', 'code_challenge_method', 'bail', 'response_type'].map((k) => [k, to.searchParams.get(k)]))).toEqual({ scope: 'openid', client_id: 'y-client', redirect_uri: `${ORIGIN}/api/auth/callback/yahoo`, code_challenge_method: 'S256', bail: '1', response_type: 'code' });
		expect(await comeBack('yahoo', to, OPEN, SUB)).toBe('/watashi');
		// 鍵は Basic 認証で送り、本文には入れない
		expect(tokenRequest!.url).toBe('https://auth.login.yahoo.co.jp/yconnect/v2/token');
		expect(tokenRequest!.headers.get('authorization')).toBe(`Basic ${Buffer.from('y-client:y-secret').toString('base64')}`);
		expect(await tokenRequest!.text()).not.toContain('y-secret');
		const last = jar.get('last_login');
		expect(last).toBe('yahoo');
		jar.clear();
		expect(await go()).toBe('/watashi');
		expect(people()).toEqual([`yahoo-${keyOf('yahoo', SUB)}@users.invalid`]);
		expect(rows('SELECT provider_id, account_id, access_token, refresh_token, id_token FROM account')).toEqual([{ provider_id: 'yahoo', account_id: keyOf('yahoo', SUB), access_token: null, refresh_token: null, id_token: null }]);
		for (const table of ['user', 'account', 'session', 'verification']) expect(JSON.stringify(rows(`SELECT * FROM ${table}`))).not.toMatch(/HIMITSU|secret-access|secret-refresh/);
	});

	test('番号の形、発行元、宛先が違う応答では、登録もログインもしない（信頼の境界）', async () => {
		await requireInvite(false);
		const log = quiet();
		const iss = 'https://auth.login.yahoo.co.jp/yconnect/v2';
		for (const [sub, claims] of [['', undefined], [5, undefined], [null, undefined], [SUB, { iss: 'https://evil.example', aud: ['y-client'] }], [SUB, { iss: `${iss}/`, aud: ['y-client'] }], [SUB, { iss, aud: ['hoka'] }], [SUB, { iss, aud: undefined }], [SUB, {}]] as const) {
			expect(await go(agree, sub, claims), JSON.stringify([sub, claims])).toMatch(/^\/touroku\?p=yahoo&next=%2Fwatashi&error=/);
		}
		// aud が配列でなくても、自分の番号なら通す
		expect(await go(agree, SUB, { iss, aud: 'y-client' })).toBe('/watashi');
		log.mockRestore();
		expect(people()).toHaveLength(1);
	});

	test('基準2：YAHOO_LOGIN が "1" で、鍵がそろったときだけ。隠しているあいだは、始めることも戻ることも断る', async () => {
		await requireInvite(false);
		for (const [key, value] of [['YAHOO_LOGIN', undefined], ['YAHOO_LOGIN', '0'], ['YAHOO_LOGIN', 'true'], ['YAHOO_CLIENT_ID', ''], ['YAHOO_CLIENT_SECRET', undefined]] as const) {
			const kept = held.env[key];
			const started = (await press('yahoo', OPEN, agree)) as URL;
			held.env[key] = value;
			expect((await page(OPEN)).providers).toEqual(['google', 'line', 'github']);
			expect(await press('yahoo', OPEN)).toMatchObject({ status: 403, data: { message: 'いま、Yahoo! JAPAN IDではログインできません。' } });
			expect(await sentTo('/touroku?p=yahoo&next=%2Fwatashi')).toBe('/login?next=%2Fwatashi');
			const log = quiet();
			expect(await comeBack('yahoo', started, OPEN, SUB)).toMatch(/error=/);
			log.mockRestore();
			held.env[key] = kept;
		}
		expect(people()).toEqual([]);
	});

	test('基準3：登録のない人は登録の画面へ。招待コード、同意、登録の停止が、ほかと同じに働く。Yahoo! の画面で同意しなければ、始めた画面に戻る', async () => {
		expect(await sentTo((await go()).replace(ORIGIN, ''))).toBe('/touroku?p=yahoo&next=%2Fwatashi');
		const declined = (await press('yahoo', OPEN)) as URL;
		const res = await handle({ event: eventOf(`/api/auth/callback/yahoo?error=access_denied&state=${declined.searchParams.get('state')}`, OPEN) as never, resolve: async () => new Response('', { status: 500 }) });
		expect(res.headers.get('location')).toMatch(/^\/login\?p=yahoo&next=%2Fwatashi&error=access_denied/);
		expect(await go({ ...agree, invite: 'ZZZZZZZZZZZZ' })).toMatch(/^\/touroku\?p=yahoo.*error=invite_required/);
		held.env.SIGNUP_CLOSED = '1';
		expect(await go()).toMatch(/^\/login\?p=yahoo.*error=signup_closed/);
		delete held.env.SIGNUP_CLOSED;
		expect(usedCount()).toBe(0);
		expect(await go({ ...agree, invite: CODE })).toBe('/watashi');
		expect(usedCount()).toBe(1);
	});
});

// Issue #269：1つのアカウントに、ログイン方法を足す（設計書 docs/spec/269.md）
describe('Issue #269：ログイン方法を足す', () => {
	const SUBS: Record<Provider, string> = { google: 'g-111', line: 'l-222', github: '333', yahoo: 'Y444' };
	const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
	const enter = async (p: Provider, form: Record<string, string> = {}, sub = SUBS[p]) => comeBack(p, (await press(p, OPEN, form)) as URL, OPEN, sub);
	const me = () => rows('SELECT user_id AS id FROM session ORDER BY rowid DESC LIMIT 1')[0].id as string;
	/** ログイン中の人の要求 */
	async function signedIn(path: string, form?: Record<string, string>) {
		const event = eventOf(path, OPEN, form);
		event.locals.user = (await createAuth(held.env as never).api.getSession({ headers: event.request.headers }))?.user ?? null;
		return event;
	}
	/** 「足す」を押す。行き先か、断られた理由 */
	async function add(p: string): Promise<URL | Refused> {
		try {
			return (await watashi.actions.tasu((await signedIn('/watashi?/tasu', { provider: p })) as never)) as unknown as Refused;
		} catch (e) {
			const to = (e as { location?: string }).location;
			if (!to) throw e;
			return new URL(to, ORIGIN);
		}
	}
	const link = async (p: Provider, sub = SUBS[p]) => comeBack(p, (await add(p)) as URL, OPEN, sub);
	const methods = async (path = '/watashi') => ((await watashi.load((await signedIn(path)) as never)) as { login: Record<string, unknown> }).login;
	const accounts = () => rows('SELECT user_id AS u, provider_id AS p FROM account ORDER BY rowid');
	const LINKED = (p: Provider) => `/watashi?tashita=${p}`;

	beforeEach(async () => {
		held.env.IP_HASH_SECRET = 'test-ip-hash-secret';
		await requireInvite(false);
	});

	test.each([['google', 'select_account'], ['line', 'consent'], ['yahoo', 'select_account'], ['github', 'select_account']] as const)('#346 基準1・2：ログイン・登録・足すのどれでも、提供元の画面を毎回出す。そこでやめると、何も作らず、何も足さない（%s）', async (p, prompt) => {
		const prompts = (to: URL | Refused) => (to as URL).searchParams.getAll('prompt');
		/** 提供元の画面でやめて戻る */
		const cancel = async (to: URL | Refused) => (await handle({ event: eventOf(`/api/auth/callback/${p}?error=access_denied&state=${(to as URL).searchParams.get('state')}`, OPEN) as never, resolve: async () => new Response('', { status: 500 }) })).headers.get('location')!;
		const login = await press(p, OPEN);
		expect(prompts(login)).toEqual([prompt]);
		expect(await cancel(login)).toMatch(new RegExp(`^/login\\?p=${p}&.*error=access_denied`));
		const register = await press(p, OPEN, agree);
		expect(prompts(register)).toEqual([prompt]);
		expect(await cancel(register)).toMatch(new RegExp(`^/touroku\\?p=${p}&.*error=access_denied`));
		expect(people()).toEqual([]);

		jar.clear();
		expect(await enter(p === 'google' ? 'line' : 'google', agree)).toBe('/watashi');
		const adding = await add(p);
		expect(prompts(adding)).toEqual([prompt]);
		const back = await cancel(adding);
		expect(back).toMatch(/^\/watashi\?error=access_denied/);
		expect(await methods(back)).toMatchObject({ failed: 'other', added: null });
		expect(accounts()).toHaveLength(1);
	});

	describe('Issue #349：はじめの設定', () => {
		const setup = async (path: string) => (await hajimete.load((await signedIn(path)) as never)) as { name: string; next: string; query: string; login: Record<string, unknown> };
		/** はじめの設定で「足す」を押す */
		const addHere = async (path: string, p: string) => {
			try {
				return (await hajimete.actions.tasu((await signedIn(path.replace('?', '?/tasu&'), { provider: p })) as never)) as unknown as Refused;
			} catch (e) {
				return new URL((e as { location: string }).location, ORIGIN);
			}
		};

		test('基準1・4：登録した直後だけ通り、行き先を失わない。2回目からのログインでは通らない', async () => {
			for (const p of ['google', 'line', 'yahoo', 'github'] as const) {
				jar.clear();
				await enter(p, agree);
				expect(landed, p).toBe('/hajimete?next=%2Fwatashi');
				jar.clear();
				await enter(p);
				expect(landed, p).toBe('/watashi');
				// 登録のある人が、登録の画面から入ったときも通らない
				jar.clear();
				await enter(p, agree);
				expect(landed, p).toBe('/watashi');
			}
			expect(people()).toHaveLength(4);
			// 検索文字列の付いた行き先と、行き先がないときと、この画面自身のとき
			const start = async (next: string) => {
				sqlite.exec('DELETE FROM account');
				jar.clear();
				const to = await (touroku.actions.default(eventOf(`/touroku?p=google${next}`, OPEN, { 'cf-turnstile-response': 'test-pass', ...agree }) as never) as Promise<never>).catch((e: { location: string }) => new URL(e.location));
				sqlite.exec("UPDATE user SET email = 'mae-' || id || '@users.invalid' WHERE id <> 'op'");
				await comeBack('google', to, OPEN, SUBS.google);
				return landed;
			};
			expect(await start('&next=%2Fkadai%3Fpage%3D2')).toBe('/hajimete?next=%2Fkadai%3Fpage%3D2');
			expect(await start('')).toBe('/hajimete');
			expect(await start('&next=%2Fhajimete%3Fnext%3D%252Fkadai')).toBe('/hajimete');
		});

		test('基準4：「次へ」は、見ていたページへ。なければ、わたしの記録へ。外へは送らない', async () => {
			await enter('google', agree);
			for (const self of ['/hajimete', '/hajimete?next=%2Fhajimete']) expect(await setup(self), self).toMatchObject({ next: '/watashi', query: '' });
			expect(await setup('/hajimete?next=%2Fkadai%3Fpage%3D2')).toMatchObject({ next: '/kadai?page=2', query: '&next=%2Fkadai%3Fpage%3D2' });
			for (const evil of ['https://evil.example/', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) expect((await setup(`/hajimete?next=${encodeURIComponent(evil)}`)).next, evil).toBe('/watashi');
			await expect(hajimete.load(eventOf('/hajimete?next=%2Fkadai', OPEN) as never)).rejects.toMatchObject({ location: '/login?next=%2Fhajimete%3Fnext%3D%252Fkadai' });
		});

		test('基準3・6：足すと、この画面に戻って結果が出て、行き先も残る。やめたときと、10分を過ぎたときの決まりは同じ', async () => {
			await enter('google', agree);
			const path = '/hajimete?next=%2Fkadai';
			const cancelled = (await addHere(path, 'line')) as URL;
			const back = (await handle({ event: eventOf(`/api/auth/callback/line?error=access_denied&state=${cancelled.searchParams.get('state')}`, OPEN) as never, resolve: async () => new Response('', { status: 500 }) })).headers.get('location')!;
			expect(back).toMatch(/^\/hajimete\?next=%2Fkadai&error=access_denied/);
			expect(await setup(back)).toMatchObject({ next: '/kadai', login: { failed: 'other', added: null } });
			const done = await comeBack('line', (await addHere(path, 'line')) as URL, OPEN, SUBS.line);
			expect(done).toBe('/hajimete?next=%2Fkadai&tashita=line');
			expect(await setup(done)).toMatchObject({ next: '/kadai', login: { added: 'line', using: ['google', 'line'] } });
			sqlite.exec('UPDATE session SET created_at = created_at - 601000');
			expect(await addHere(path, 'github')).toMatchObject({ status: 403, data: { tasuError: ja.watashi.login.stale } });
		});

		test('基準2・6：名前の決まりは「わたしの記録」と同じ', async () => {
			await enter('google', agree);
			expect((await setup('/hajimete')).name).toMatch(/^参加者\d{6}$/);
			expect(await hajimete.actions.name((await signedIn('/hajimete?/name', { name: '運営' })) as never)).toMatchObject({ status: 400, data: { nameError: ja.names.errors.reserved } });
			expect(await hajimete.actions.name((await signedIn('/hajimete?/name', { name: 'あおぞら' })) as never)).toEqual({ nameDone: true });
			expect((await setup('/hajimete')).name).toBe('あおぞら');
			expect(await hajimete.actions.name((await signedIn('/hajimete?/name', { name: 'べつのなまえ' })) as never)).toMatchObject({ status: 400, data: { nameError: expect.stringMatching(/^次に変えられるのは、/) } });
		});
	});

	test.each(['line', 'github', 'yahoo'] as const)('基準1：足すと、どちらで入っても同じアカウントになる。番号もトークンも残らない（%s）', async (p) => {
		expect(await enter('google', agree)).toBe('/watashi');
		const id = me();
		expect(await methods()).toMatchObject({ using: ['google'], addable: ['line', 'yahoo', 'github'], fresh: true, added: null, failed: null });
		expect(await link(p)).toBe(LINKED(p));
		expect(await methods(LINKED(p))).toMatchObject({ using: expect.arrayContaining(['google', p]), added: p });
		expect(people()).toHaveLength(1);
		for (const by of [p, 'google'] as const) {
			jar.clear();
			expect(await enter(by)).toBe('/watashi');
			expect(me(), by).toBe(id);
		}
		expect(rows('SELECT DISTINCT access_token AS a, refresh_token AS r, id_token AS i FROM account')).toEqual([{ a: null, r: null, i: null }]);
		expect(rows('SELECT account_id AS a FROM account').map((r: { a: string }) => r.a).sort()).toEqual([keyOf('google', SUBS.google), keyOf(p, SUBS[p])].sort());
		// 名前もメールも変わらない
		expect(people()).toEqual([`google-${keyOf('google', SUBS.google)}@users.invalid`]);
	});

	test('基準2：別のアカウントで使われている方法は足せず、理由が出る。どちらのアカウントも変わらない', async () => {
		expect(await enter('github', agree)).toBe('/watashi');
		jar.clear();
		expect(await enter('google', agree)).toBe('/watashi');
		const before = accounts();
		const log = quiet();
		const back = await link('github');
		log.mockRestore();
		expect(await methods(back)).toMatchObject({ using: ['google'], added: null, failed: 'used' });
		expect(accounts()).toEqual(before);
		expect(people()).toHaveLength(2);
	});

	test('基準4：ログインから10分を過ぎると足せない。足すと通知が1つ届く。登録やログインでは届かない', async () => {
		expect(await enter('google', agree)).toBe('/watashi');
		expect(rows('SELECT count(*) AS n FROM notifications')).toEqual([{ n: 0 }]);
		sqlite.exec('UPDATE session SET created_at = created_at - 601000');
		expect((await methods()).fresh).toBe(false);
		expect(await add('github')).toMatchObject({ status: 403, data: { tasuError: ja.watashi.login.stale } });
		sqlite.exec('UPDATE session SET created_at = created_at + 60000');
		expect(await link('github')).toBe(LINKED('github'));
		expect(rows('SELECT user_id AS u, kind AS k, target_id AS t FROM notifications')).toEqual([{ u: me(), k: 'account_login_added', t: 4 }]);
		jar.clear();
		await enter('github');
		expect(rows('SELECT count(*) AS n FROM notifications')).toEqual([{ n: 1 }]);
	});

	test('基準4：足す途中でログアウトすると、つながらない', async () => {
		expect(await enter('google', agree)).toBe('/watashi');
		const to = (await add('github')) as URL;
		sqlite.exec('DELETE FROM session');
		const log = quiet();
		expect(await comeBack('github', to, OPEN, SUBS.github)).toMatch(/error=/);
		log.mockRestore();
		expect(accounts()).toHaveLength(1);
	});

	test('基準5：足していない方法で入った人は、自動では結び付かず、登録の画面へ送られる', async () => {
		expect(await enter('google', agree)).toBe('/watashi');
		jar.clear();
		expect(await enter('github')).toMatch(/^\/login\?p=github.*error=agreement_required/);
		expect(accounts()).toHaveLength(1);
	});

	test('基準6：同じサービスの2つ目は足せない。2つのブラウザで別々のアカウントを足しても1つだけ。同じ方法は1人だけ', async () => {
		expect(await enter('google', agree)).toBe('/watashi');
		expect(await add('google')).toMatchObject({ status: 400 });
		// 2つのブラウザで、同時に進める（途中の状態の Cookie は、ブラウザごとに別）
		const first = (await add('github')) as URL;
		const other = new Map(jar);
		const second = (await add('github')) as URL;
		expect(await comeBack('github', second, OPEN, '333')).toBe(LINKED('github'));
		for (const [k, v] of other) jar.set(k, v);
		const log = quiet();
		expect(await methods(await comeBack('github', first, OPEN, '999'))).toMatchObject({ failed: 'other', added: null });
		log.mockRestore();
		expect(accounts().map((r: { p: string }) => r.p)).toEqual(['google', 'github']);
		// 確かめと書き込みのあいだに、ほかの人が同じ方法を足した（索引で止まる）
		jar.clear();
		expect(await enter('line', agree)).toBe('/watashi');
		const race = (await add('yahoo')) as URL;
		const real = held.env.DB as { prepare: (sql: string) => object };
		held.env.DB = { ...real, prepare: (sql: string) => { if (/insert into "account"/i.test(sql)) sqlite.exec(`INSERT OR IGNORE INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES ('saki', '${keyOf('yahoo', SUBS.yahoo)}', 'yahoo', 'op', 0, 0)`); return real.prepare(sql); } };
		const log2 = quiet();
		expect(await comeBack('yahoo', race, OPEN, SUBS.yahoo)).toBe('/watashi?error=login_not_added');
		log2.mockRestore();
		held.env.DB = real;
		expect(rows("SELECT user_id AS u FROM account WHERE provider_id = 'yahoo'")).toEqual([{ u: 'op' }]);
		// データベースの側でも止まる
		const insert = (id: string, user: string, provider: string, key: string) => sqlite.exec(`INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES ('${id}', '${key}', '${provider}', '${user}', 0, 0)`);
		expect(() => insert('x1', 'op', 'github', keyOf('github', '333'))).toThrow(/UNIQUE/);
		expect(() => insert('x2', me(), 'line', 'hoka')).toThrow(/UNIQUE/);
	});

	test('基準3：足した方法で入り直しても、同じ1人として扱う。停止も、投稿の数えも、どの方法で入っても同じ', async () => {
		expect(await enter('google', agree)).toBe('/watashi');
		const id = me();
		expect(await link('github')).toBe(LINKED('github'));
		sqlite.exec(`INSERT INTO suspensions (user_id, reason, days, note, source_kind, source_id, created_at, until, actor_user_id) VALUES ('${id}', 'spam', 7, 'x', 'issue', 1, 0, 9999999999999, 'op')`);
		for (const by of ['github', 'google'] as const) {
			jar.clear();
			expect(await enter(by)).toBe('/watashi');
			// 書き込みの前の確かめ（writeGuard）は、どの投稿と票でも、この人の番号で見る
			const event = await signedIn('/watashi?/name', { name: 'あたらしい名前' });
			expect((event.locals.user as { id: string }).id, by).toBe(id);
			expect(await watashi.actions.name(event as never), by).toMatchObject({ status: 403 });
		}
		expect(people()).toHaveLength(1);
	});

	test('信頼の境界：ログインしていない、知らない・隠している提供元、止められている人は断る。URL を作っても「足しました」とは出ない', async () => {
		await expect(watashi.actions.tasu(eventOf('/watashi?/tasu', OPEN, { provider: 'github' }) as never)).rejects.toMatchObject({ location: '/login?next=%2Fwatashi%3F%2Ftasu' });
		expect(await enter('google', agree)).toBe('/watashi');
		held.env.LINE_LOGIN = '0';
		for (const p of ['', 'line', 'GitHub', '__proto__', 'facebook']) expect(await add(p), p).toMatchObject({ status: 400 });
		expect((await methods()).addable).toEqual(['yahoo', 'github']);
		for (const q of ['tashita=github', 'tashita=__proto__', 'tashita=%3Cb%3E']) expect((await methods(`/watashi?${q}`)).added, q).toBeNull();
		expect((await methods('/watashi?error=%3Cb%3Ewarui')).failed).toBe('other');
		sqlite.exec(`INSERT INTO suspensions (user_id, reason, days, note, source_kind, source_id, created_at, until, actor_user_id) VALUES ('${me()}', 'spam', 7, 'x', 'issue', 1, 0, 9999999999999, 'op')`);
		expect((await add('github')) as Refused).toMatchObject({ status: 403 });
	});
});
