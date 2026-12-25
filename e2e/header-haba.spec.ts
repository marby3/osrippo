// Issue #332：ページの長さ（スクロールバーの有無）でヘッダーが左右にずれない
import { expect, test } from '@playwright/test';
import { ja } from '../src/lib/copy/ja';

// ヘッドレスの Chromium は既定でスクロールバーを隠し、ずれが起きないので、出して見る
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('#332：短いページと長いページで、ヘッダーの「ホーム」の左端が同じ', async ({ page }, info) => {
	test.skip(info.project.name !== 'pc', 'ずれるのは PC の幅だけ');
	// 高さを足して、ログインの画面にはスクロールバーが出ないようにする
	await page.setViewportSize({ width: 1280, height: 1200 });
	const home = page.locator('[data-site-header] nav').getByRole('link', { name: ja.menu.tabs.home });
	const look = async (path: string) => {
		await page.goto(path);
		await expect(page.locator('body[data-hydrated]')).toBeAttached();
		const long = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight);
		return { long, x: (await home.boundingBox())!.x };
	};

	const short = await look('/login');
	const long = await look('/kiyaku');

	expect([short.long, long.long]).toEqual([false, true]);
	expect(long.x).toBe(short.x);
});
