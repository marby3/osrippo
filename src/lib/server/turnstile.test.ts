// Issue #25 信頼の境界：Turnstile のトークン（設計書 docs/spec/25.md 決めたこと8）
import { expect, test } from 'vitest';
import { TURNSTILE_ACTIONS } from '../domain/turnstile';
import { verifyTurnstile } from './turnstile';

const respond = (body: object) => async () => new Response(JSON.stringify(body));

test('success が真で、hostname が自分のホストのときだけ通す。返らない・壊れた応答・空のトークンは通さない', async () => {
	const sent: FormData[] = [];
	const ok = async (_url: RequestInfo | URL, init?: RequestInit) => {
		sent.push(init?.body as FormData);
		return new Response(JSON.stringify({ success: true, hostname: 'osrippo.jp', action: 'kadai' }));
	};
	expect(await verifyTurnstile('token', 'secret', '203.0.113.7', { hostname: 'osrippo.jp', action: 'kadai' }, ok)).toBe(true);
	expect(sent[0].get('secret')).toBe('secret');
	expect(sent[0].get('response')).toBe('token');
	expect(sent[0].get('remoteip')).toBe('203.0.113.7');

	expect(await verifyTurnstile('token', 'secret', 'ip', { hostname: 'osrippo.jp', action: 'kadai' }, respond({ success: false }))).toBe(false);
	expect(await verifyTurnstile('token', 'secret', 'ip', { hostname: 'osrippo.jp', action: 'kadai' }, respond({ success: true, hostname: 'evil.example', action: 'kadai' }))).toBe(false);
	expect(await verifyTurnstile('token', 'secret', 'ip', { hostname: 'osrippo.jp', action: 'kadai' }, async () => new Response('not json'))).toBe(false);
	expect(await verifyTurnstile('token', 'secret', 'ip', { hostname: 'osrippo.jp', action: 'kadai' }, async () => new Response('', { status: 500 }))).toBe(false);
	expect(await verifyTurnstile('token', 'secret', 'ip', { hostname: 'osrippo.jp', action: 'kadai' }, () => Promise.reject(new Error('timeout')))).toBe(false);
	// 空・長すぎるトークンは問い合わせずに断る
	let called = false;
	const spy = async () => ((called = true), new Response('{"success":true,"hostname":"osrippo.jp"}'));
	expect(await verifyTurnstile('', 'secret', 'ip', { hostname: 'osrippo.jp', action: 'kadai' }, spy)).toBe(false);
	expect(await verifyTurnstile('x'.repeat(2049), 'secret', 'ip', { hostname: 'osrippo.jp', action: 'kadai' }, spy)).toBe(false);
	expect(called).toBe(false);
});

test('#329 基準5：action が入口の名前と違うか、返ってこなければ通さない。手元（比べる相手が null）では比べない', async () => {
	const expected = { hostname: 'osrippo.jp', action: 'kadai' } as const;
	const check = (body: object, against: typeof expected | null = expected) => verifyTurnstile('token', 'secret', 'ip', against, respond({ success: true, hostname: 'osrippo.jp', ...body }));
	expect(await check({ action: 'kadai' })).toBe(true);
	expect(await check({ action: 'login' })).toBe(false);
	expect(await check({})).toBe(false);
	expect(await check({ hostname: 'example.com' }, null)).toBe(true);
});

test('#329 基準5：名前は重ならず、Cloudflare の決まり（英数字と _ と -、32字まで）に合う', () => {
	expect(new Set(TURNSTILE_ACTIONS).size).toBe(TURNSTILE_ACTIONS.length);
	for (const name of TURNSTILE_ACTIONS) expect(name).toMatch(/^[\w-]{1,32}$/);
});
