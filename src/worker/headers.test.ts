// Issue #231 基準5：応答のヘッダー（設計書 docs/spec/231-b.md の S〜V）。本物のサーバーでの確かめは e2e/headers.spec.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { SECURITY_HEADERS } from '../lib/server/security-headers';
import { withResponseHeaders } from './fetch';

const EXPECTED = {
	'x-frame-options': 'DENY',
	'content-security-policy': "frame-ancestors 'none'",
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	'strict-transport-security': 'max-age=31536000'
};
const env = (NOINDEX?: string) => ({ NOINDEX }) as unknown as Cloudflare.Env;
const send = (response: Response, noindex?: string) => withResponseHeaders(async () => response)(new Request('https://example.com/'), env(noindex), {} as ExecutionContext);
const securityOf = (headers: Headers) => Object.fromEntries(Object.keys(EXPECTED).map((name) => [name, headers.get(name)]));

describe('基準5：Worker の入口で、すべての応答にヘッダーを付ける', () => {
	test.each([
		['ページ', () => new Response('<p>x</p>', { headers: { 'content-type': 'text/html' } })],
		['JSON', () => Response.json({ a: 1 })],
		['404', () => new Response('Not Found', { status: 404 })],
		['500', () => new Response('Internal Error', { status: 500 })],
		['変えられない応答（リダイレクト）', () => Response.redirect('https://example.com/kadai', 308)]
	])('%s：ヘッダーが付き、状態・中身・ほかのヘッダーは変わらない', async (_, make) => {
		const before = make();
		const res = await send(make());
		expect(securityOf(res.headers)).toEqual(EXPECTED);
		expect(res.status).toBe(before.status);
		expect(res.headers.get('content-type')).toBe(before.headers.get('content-type'));
		expect(res.headers.get('location')).toBe(before.headers.get('location'));
		expect(await res.text()).toBe(await before.text());
	});

	test('ログインの戻り：いくつもある Set-Cookie と行き先が残る', async () => {
		const headers = new Headers({ location: '/kadai' });
		headers.append('set-cookie', 'session=a; Path=/; HttpOnly');
		headers.append('set-cookie', 'state=; Path=/; Max-Age=0');
		const res = await send(new Response(null, { status: 302, headers }));
		expect(res.headers.getSetCookie()).toEqual(['session=a; Path=/; HttpOnly', 'state=; Path=/; Max-Age=0']);
		expect(res.headers.get('location')).toBe('/kadai');
		expect(securityOf(res.headers)).toEqual(EXPECTED);
	});

	test('ステージングの X-Robots-Tag は残り、本番には付かない', async () => {
		for (const make of [() => new Response('x'), () => Response.redirect('https://example.com/', 308)]) {
			const staging = await send(make(), '1');
			expect(staging.headers.get('x-robots-tag')).toBe('noindex, nofollow');
			expect(securityOf(staging.headers)).toEqual(EXPECTED);
			expect((await send(make())).headers.has('x-robots-tag')).toBe(false);
		}
	});
});

test('基準5：静的なファイルの _headers は、Worker と同じ値を全部のパスに付ける', () => {
	const lines = readFileSync(join(import.meta.dirname, '../../_headers'), 'utf8').split('\n').filter((line) => line.trim() && !line.startsWith('#'));
	expect(lines[0]).toBe('/*');
	const values = Object.fromEntries(lines.slice(1).map((line) => /^ {2}([^:]+): (.+)$/.exec(line)!.slice(1)));
	expect(values).toEqual(SECURITY_HEADERS);
	expect(Object.fromEntries(Object.entries(SECURITY_HEADERS).map(([name, value]) => [name.toLowerCase(), value]))).toEqual(EXPECTED);
});
