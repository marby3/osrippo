// Issue #156：ステージングを検索に載せない（基準2・4）。画面のテストのサーバーは NOINDEX を渡さないので、本番と同じくヘッダーがない
import { expect, test } from '@playwright/test';

test('基準2：NOINDEX のないサーバーの応答には X-Robots-Tag がない（本番は今のまま）', async ({ request }) => {
	for (const path of ['/', '/kadai', '/no-such-page']) {
		const res = await request.get(path);
		expect(res.headers()['x-robots-tag'], path).toBeUndefined();
	}
});

test('#203：NOINDEX に先の日時を入れたサーバーでは、ページ、データ、404、転送に付く。robots.txt では止めない', async ({ playwright }) => {
	// 2つ目のサーバー（scripts/preview-test.ts）。時刻の境目は src/worker/fetch.test.ts
	const request = await playwright.request.newContext({ baseURL: 'http://localhost:4174' });
	for (const [path, status] of [['/', 200], ['/kadai/__data.json', 200], ['/no-such-page', 404], ['/kadai/', 308]] as const) {
		const res = await request.get(path, { maxRedirects: 0 });
		expect(res.status(), path).toBe(status);
		expect(res.headers()['x-robots-tag'], path).toBe('noindex, nofollow');
	}
	const robots = await request.get('/robots.txt');
	expect(robots.status()).toBe(200);
	expect(await robots.text()).not.toMatch(/^Disallow:[ \t]*\S/m);
	await request.dispose();
});
