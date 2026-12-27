// Issue #231 基準5：応答のヘッダー（設計書 docs/spec/231-b.md の S〜V）。Worker の応答と、Worker を通らない静的なファイルの両方。
// 500 と、ログインの戻りの Set-Cookie は src/worker/headers.test.ts
import { expect, test, type APIResponse } from '@playwright/test';

const EXPECTED = {
	'x-frame-options': 'DENY',
	'content-security-policy': "frame-src https://challenges.cloudflare.com; object-src 'none'; script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com; base-uri 'self'; frame-ancestors 'none'",
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	'strict-transport-security': 'max-age=31536000; includeSubDomains',
	'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
	'cross-origin-opener-policy': 'same-origin'
};
const NONCE = / 'nonce-([A-Za-z0-9+/=]+)'/;
/** ページの CSP には nonce が入る。ほかの値は同じなので、nonce を抜いて比べる */
const securityOf = (res: APIResponse) => Object.fromEntries(Object.keys(EXPECTED).map((name) => [name, res.headers()[name]?.replace(NONCE, '')]));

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

test('#329 基準1：ページの nonce は開くたびに変わり、ページのスクリプトに付く。ページ以外には nonce がない', async ({ request }) => {
	const nonceOf = (res: APIResponse) => NONCE.exec(res.headers()['content-security-policy'])?.[1];
	const nonces = [];
	for (const path of ['/', '/', '/nai-page']) {
		const res = await request.get(path);
		const nonce = nonceOf(res);
		expect(nonce, path).toBeTruthy();
		const scripts = (await res.text()).match(/<script\b[^>]*>/gi) ?? [];
		expect(scripts.length, path).toBeGreaterThan(0);
		for (const tag of scripts) expect(tag, path).toContain(`nonce="${nonce}"`);
		nonces.push(nonce);
	}
	expect(new Set(nonces).size).toBe(3);
	for (const path of ['/__data.json', '/robots.txt', '/mirror']) expect(nonceOf(await request.get(path)), path).toBeUndefined();
});

test('#329 基準3：nonce のないインラインのスクリプト、よそのスクリプト、よその枠は動かず、画面はふつうに動く', async ({ page }) => {
	await page.route('https://example.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: 'window.yoso = true' }));
	await page.goto('/');
	await expect(page.locator('body[data-hydrated]')).toBeAttached();
	const blocked = await page.evaluate(async () => {
		const seen: string[] = [];
		document.addEventListener('securitypolicyviolation', (e) => seen.push(`${e.disposition} ${e.effectiveDirective}`));
		const add = (tag: 'script' | 'iframe', set: (el: HTMLScriptElement & HTMLIFrameElement) => void) => {
			const el = document.createElement(tag) as HTMLScriptElement & HTMLIFrameElement;
			set(el);
			document.body.appendChild(el);
		};
		add('script', (el) => (el.textContent = 'window.uchi = true'));
		add('script', (el) => (el.src = 'https://example.com/x.js'));
		add('iframe', (el) => (el.src = 'https://example.com/waku'));
		const div = document.createElement('div');
		div.innerHTML = '<button onclick="window.botan = true"></button>';
		document.body.appendChild(div);
		div.querySelector('button')!.click();
		await new Promise((resolve) => setTimeout(resolve, 500));
		const w = window as unknown as Record<string, unknown>;
		return { ran: [w.uchi, w.yoso, w.botan].filter(Boolean), seen: [...new Set(seen)].sort() };
	});
	expect(blocked).toEqual({ ran: [], seen: ['enforce frame-src', 'enforce script-src-attr', 'enforce script-src-elem'] });
});
