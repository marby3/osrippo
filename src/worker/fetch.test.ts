// Issue #156：ステージングを検索に載せない（基準1）。SvelteKit が hooks より前に返す応答（末尾のスラッシュの 308 など）も、Worker の入口で包む
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { withResponseHeaders } from './fetch';

const env = (NOINDEX?: string) => ({ NOINDEX }) as unknown as Cloudflare.Env;
const ctx = {} as ExecutionContext;

describe('基準1：Worker の入口で、すべての応答に X-Robots-Tag を付ける', () => {
	test('アプリが返したリダイレクト（hooks を通らない 308）にも付く', async () => {
		const fetch = withResponseHeaders(async () => Response.redirect('https://example.com/kadai', 308));
		const res = await fetch(new Request('https://example.com/kadai/'), env('1'), ctx);
		expect(res.status).toBe(308);
		expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
	});

	test('NOINDEX がなければ付けず、アプリの応答をそのまま使う（作り直さない）', async () => {
		const original = new Response('x');
		const res = await withResponseHeaders(async () => original)(new Request('https://example.com/'), env(), ctx);
		expect(res).toBe(original);
		expect(res.headers.has('x-robots-tag')).toBe(false);
	});
});

describe('Issue #203：NOINDEX に日時を書くと、その時刻に外れる（本番）', () => {
	afterEach(() => void vi.useRealTimers());
	const OPEN = '2027-01-01T00:00:00+09:00';
	const at = async (iso: string, make: () => Response, value = OPEN) => {
		vi.useFakeTimers({ now: Date.parse(iso) });
		return (await withResponseHeaders(async () => make())(new Request('https://example.com/'), env(value), ctx)).headers.get('x-robots-tag');
	};
	const responses: [string, () => Response][] = [
		['ページ', () => new Response('<p>x</p>', { headers: { 'content-type': 'text/html' } })],
		['JSON', () => Response.json({ a: 1 })],
		['404', () => new Response('x', { status: 404 })],
		['500', () => new Response('x', { status: 500 })],
		['308', () => Response.redirect('https://example.com/kadai', 308)]
	];

	test.each(responses)('%s：1月1日 0:00 の1ミリ秒前まで付き、ちょうどから付かない', async (_, make) => {
		expect(await at('2026-12-27T12:00:00+09:00', make)).toBe('noindex, nofollow');
		expect(await at('2026-12-31T23:59:59.999+09:00', make)).toBe('noindex, nofollow');
		expect(await at('2027-01-01T00:00:00.000+09:00', make)).toBeNull();
		expect(await at('2026-12-31T15:00:00.000Z', make)).toBeNull();
	});

	test('アプリが自分で付けた noindex（IF世界の JSON など）は、公開のあとも残る', async () => {
		expect(await at('2027-01-02T00:00:00+09:00', () => Response.json({}, { headers: { 'X-Robots-Tag': 'noindex' } }))).toBe('noindex');
	});

	test('形の違う値は、載せない側に倒す', async () => {
		for (const bad of ['2027-01-01', '2027-01-01T00:00:00', '2027/01/01 0:00', '2027-13-01T00:00:00+09:00', 'true', '', ' 1']) {
			expect(await at('2030-01-01T00:00:00+09:00', () => new Response('x'), bad), bad).toBe('noindex, nofollow');
		}
	});

	test('robots.txt では止めない（止めると、noindex を読んでもらえない）', () => {
		const lines = readFileSync(join(import.meta.dirname, '../../static/robots.txt'), 'utf8').split('\n').map((l) => l.trim());
		expect(lines.filter((l) => /^disallow:/i.test(l))).toEqual(['Disallow:']);
	});
});

test('Issue #203：アプリが受け止めなかった失敗は、値を落とした失敗に替えて投げる（Cloudflare が文ごと記録するため）', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const cause = Object.assign(new Error('Failed query: himitsu'), { query: 'select 1 from "session"', params: ['himitsu'] });
	const thrown = await withResponseHeaders(() => Promise.reject(cause))(new Request('https://example.com/'), env(), ctx).then(() => null, (e: Error) => e);
	expect(`${thrown?.stack} ${thrown?.cause} ${log.mock.calls.flat()}`).not.toContain('himitsu');
	expect(thrown?.message).toContain('from session');
	log.mockRestore();
});
