// Issue #230：Google と LINE のログイン（設計書 docs/spec/230.md）。提供元には接続せず、トークンの応答だけを差し替えて、最後まで通す
import { createHmac } from 'node:crypto';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { AGREEMENT_VERSION } from '../domain/agreement';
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
		LINE_LOGIN: '1'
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
		request: new Request(url, { headers, ...(form ? { method: 'POST', body: new URLSearchParams(form) } : {}) }),
		locals: { user: null, auth: () => createAuth(held.env as never) } as Record<string, unknown>,
		cookies: { get: (n: string) => jar.get(n), set: setCookie, delete: (n: string) => void jar.delete(n) },
		getClientAddress: () => '203.0.113.1',
		platform: { cf: { country: 'JP' } }
	};
	held.event = event;
	return event;
}
type Refused = { status: number; data: { message: string } };
/** ログインの画面のボタンを押す。行き先の URL か、断られた理由を返す */
async function press(provider: 'google' | 'line', now: string, form: Record<string, string> = {}): Promise<URL | Refused> {
	try {
		return (await actions[provider](eventOf(`/login?/${provider}`, now, { next: '/watashi', 'cf-turnstile-response': 'test-pass', ...form }) as never)) as unknown as Refused;
	} catch (e) {
		const to = (e as { location?: string }).location;
		if (!to) throw e;
		return new URL(to);
	}
}
/** 提供元から戻る。トークンの応答には、頼んだ権限で返るもの（sub だけ）を入れる。戻り先を返す */
async function comeBack(provider: 'google' | 'line', authorize: URL, now: string, sub: string): Promise<string> {
	const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
	const idToken = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub, aud: 'client', exp: 9_999_999_999 })}.x`;
	const asked: string[] = [];
	vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
		asked.push(String(input instanceof Request ? input.url : input));
		return Response.json({ access_token: 'secret-access', refresh_token: 'secret-refresh', id_token: idToken, token_type: 'Bearer', expires_in: 3600 });
	});
	try {
		const event = eventOf(`/api/auth/callback/${provider}?code=c&state=${authorize.searchParams.get('state')}`, now);
		// 本物と同じ入口（src/hooks.server.ts）を通す
		const res = await handle({ event: event as never, resolve: async () => new Response('ほかの経路', { status: 500 }) });
		for (const line of res.headers.getSetCookie()) {
			const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
			setCookie(name, decodeURIComponent(value), /max-age=0/i.test(line) ? { maxAge: 0 } : {});
		}
		// トークンを受け取るほかに、提供元へ聞きに行かない
		expect(asked.length).toBeLessThanOrEqual(1);
		return res.headers.get('location') ?? `status ${res.status}`;
	} finally {
		vi.unstubAllGlobals();
	}
}
const rows = (sql: string) => JSON.parse(JSON.stringify(sqlite.prepare(sql).all()));
const people = () => rows("SELECT email FROM user WHERE id <> 'op' ORDER BY email").map((r: { email: string }) => r.email);
const agree = { agree: AGREEMENT_VERSION };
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
	expect((await page(OPEN)).line).toBe(true);
	const started = (await press('line', OPEN, agree)) as URL;
	expect(started.host).toBe('access.line.me');
	for (const value of [undefined, '', '0', 'true', ' 1']) {
		held.env.LINE_LOGIN = value;
		expect((await page(OPEN)).line, String(value)).toBe(false);
		expect(await press('line', OPEN, agree), String(value)).toMatchObject({ status: 403, data: { message: ja.login.lineClosed } });
		expect(((await press('google', OPEN)) as URL).host).toBe('accounts.google.com');
	}
	// 隠す前に押した人が戻ってきても、登録しない
	held.env.LINE_LOGIN = '1';
	const before = (await press('line', OPEN, agree)) as URL;
	held.env.LINE_LOGIN = undefined;
	expect(await comeBack('line', before, OPEN, 'abc123')).toMatch(/^\/login\?error=/);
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
	expect(await go('new', { ...agree, invite: CODE }, true)).toMatch(/^\/login\?error=signup_closed/);
	// 同意もコードもなくても、理由は「止めている」
	expect(await go('new')).toMatch(/^\/login\?error=signup_closed/);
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
		expect(await page(BEFORE)).toMatchObject({ signupClosed: false, inviteRequired: true });
		expect((await page(BEFORE, '?error=signup_closed')).failed).toBe('other');
	}
	held.env.SIGNUP_CLOSED = '1';
	expect(await page(BEFORE)).toMatchObject({ signupClosed: true, inviteRequired: false, failed: null });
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
		expect(await go('a', agree)).toMatch(/^\/login\?error=invite_required/);
		expect(await go('a', withCode)).toBe('/watashi');
		expect(await go('b', withCode)).toBe('/watashi');
		expect(await go('c', withCode)).toMatch(/^\/login\?error=invite_required/);
		expect(await go('a')).toBe('/watashi');
		expect(usedCount()).toBe(2);
		expect(rows('SELECT count(*) AS n, count(DISTINCT user_id) AS u FROM invite_uses')).toEqual([{ n: 2, u: 2 }]);
		expect(people()).toHaveLength(2);
	});

	test('基準3：同意がない、コードが止まった、利用者の行を作れないときは、使った人数が増えない', async () => {
		expect(await go('a', withCode, () => jar.delete('agree'))).toMatch(/^\/login\?error=agreement_required/);
		expect(usedCount()).toBe(0);
		const real = held.env.DB;
		const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = () => {
			const d1 = d1Of(sqlite);
			const no = async () => Promise.reject(new Error('D1_ERROR: UNIQUE constraint failed: user.email'));
			const s = { bind: () => s, all: no, raw: no, run: no };
			held.env.DB = { ...d1, prepare: (sql: string) => (/insert into "user"/i.test(sql) ? s : d1.prepare(sql)) };
		};
		expect(await go('a', withCode, broken)).toMatch(/^\/login\?error=/);
		quiet.mockRestore();
		held.env.DB = real;
		expect(usedCount()).toBe(0);
		expect(await go('a', withCode, () => sqlite.exec('UPDATE invites SET revoked_at = 1'))).toMatch(/^\/login\?error=invite_required/);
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
		expect(await page(OPEN)).toMatchObject({ inviteRequired: true });
		await requireInvite(false);
		expect(await page(OPEN)).toMatchObject({ inviteRequired: false });
		expect(await go('a', { ...agree, invite: CODE })).toBe('/watashi');
		expect(usedCount()).toBe(0);
		// お約束への同意は、要らないあいだも要る
		expect(await go('b')).toMatch(/^\/login\?error=agreement_required/);
		// 要らないあいだに始めた人も、戻ったときの設定で決まる
		expect(await go('b', agree, () => sqlite.exec("INSERT INTO invite_requirement_logs (required, actor_user_id, created_at) VALUES (1, 'op', 2)"))).toMatch(/^\/login\?error=invite_required/);
		expect(people()).toHaveLength(1);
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
			expect(await comeBack('google', (await press('google', OPEN, agree)) as URL, OPEN, sub as string), String(sub)).toMatch(/^\/login\?error=/);
		}
		quiet.mockRestore();
		expect(people()).toEqual([]);
	});
});
