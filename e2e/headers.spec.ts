// Issue #231 基準5：応答のヘッダー（設計書 docs/spec/231-b.md の S〜V）。Worker の応答と、Worker を通らない静的なファイルの両方。
// 500 と、ログインの戻りの Set-Cookie は src/worker/headers.test.ts
import { expect, test, type APIResponse } from '@playwright/test';

const EXPECTED = {
	'x-frame-options': 'DENY',
	'content-security-policy': "frame-ancestors 'none'",
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	'strict-transport-security': 'max-age=31536000'
};
const securityOf = (res: APIResponse) => Object.fromEntries(Object.keys(EXPECTED).map((name) => [name, res.headers()[name]]));

test('基準5：ページ、ページのデータ、JSON、リダイレクト、404、断った応答、ログインの戻りにヘッダーが付く', async ({ request }) => {
	const cases: [path: string, status: number][] = [
		['/', 200],
		['/__data.json', 200],
		['/houan/kaku/joubun?law=337AC0000000134', 200],
		// 末尾のスラッシュ（hooks を通らない）
		['/kadai/', 308],
		['/nai-page', 404],
		['/api/auth/session', 404],
		['/mirror', 401],
		// 提供元から戻る経路。state がないので、エラーの画面へ送られる
		['/api/auth/callback/google?code=x&state=y', 302]
	];
	for (const [path, status] of cases) {
		const res = await request.get(path, { maxRedirects: 0 });
		expect(res.status(), path).toBe(status);
		expect(securityOf(res), path).toEqual(EXPECTED);
	}
});

test('基準5：静的なファイルにもヘッダーが付き、長く覚える設定は変わらない', async ({ page, request }) => {
	const script = page.waitForResponse((res) => res.url().includes('/_app/immutable/'));
	await page.goto('/');
	const asset = await request.get(new URL((await script).url()).pathname);
	expect(asset.status()).toBe(200);
	expect(securityOf(asset)).toEqual(EXPECTED);
	expect(asset.headers()['cache-control']).toBe('public, immutable, max-age=31536000');
	expect(asset.headers()['x-robots-tag']).toBe('noindex');

	const robots = await request.get('/robots.txt');
	expect(robots.status()).toBe(200);
	expect(securityOf(robots)).toEqual(EXPECTED);
	expect(robots.headers()['x-robots-tag']).toBeUndefined();
});

test('基準5：枠には入らない。HSTS を付けても、手元の http の画面とフォームは動く', async ({ page, baseURL }) => {
	// 枠を持つページと、ヘッダーのないページは、テストが返す。DENY と 'none' は同じサイトの枠も断るので、同じサイトで見る
	// （別のサイトから手元のアドレスを開くと、ヘッダーと関係なくブラウザが止める）
	await page.route('**/waku-soto', (route) => route.fulfill({ contentType: 'text/html', body: '<iframe name="nashi" src="/waku-naka"></iframe><iframe name="ari" src="/yakusoku"></iframe>' }));
	await page.route('**/waku-naka', (route) => route.fulfill({ contentType: 'text/html', body: '<p>waku no naka</p>' }));
	await page.goto('/waku-soto');
	await expect(page.frameLocator('[name="nashi"]').getByText('waku no naka')).toBeVisible();
	await expect.poll(() => page.frame({ name: 'ari' })?.url()).toMatch(/^chrome-error:/);

	await page.goto('/hourei');
	await page.goto('/');
	expect(new URL(page.url()).protocol).toBe('http:');
	// 送信元の確かめを通る（Referrer-Policy で Origin が消えない）
	const [post] = await Promise.all([
		page.waitForResponse((res) => res.request().method() === 'POST'),
		page.evaluate(() => {
			const form = document.createElement('form');
			form.method = 'post';
			form.action = '/login?/google';
			document.body.appendChild(form);
			form.submit();
		})
	]);
	expect(await post.request().headerValue('origin')).toBe(baseURL);
	expect(await post.text()).not.toContain('Cross-site POST form submissions are forbidden');
});
