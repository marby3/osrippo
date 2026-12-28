// Issue #398：はじめて来た人のホーム。文と出し分けは src/routes/home.test.ts、載せるコードの選び方は src/lib/server/home-invite.test.ts
import { expect, test, type Page } from '@playwright/test';
import { newUser } from './helpers';

const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });

test('基準1・2・4・5：案内がいちばん上、会期はその下。最初の画面に名前と2つのボタンが入り、横にはみ出さない', async ({ page }) => {
	await page.goto('/');
	await hydrated(page);
	const welcome = page.locator('[data-welcome]');
	await expect(welcome.getByRole('heading', { level: 1, name: 'なれる！国会議員！' })).toBeInViewport();
	for (const [name, href] of [['遊び方を見る（5分）', '/asobikata'], ['法律を読んでみる', '/hourei']]) {
		const link = welcome.getByRole('link', { name, exact: true });
		await expect(link).toBeInViewport({ ratio: 1 });
		await expect(link).toHaveAttribute('href', href);
	}
	await expect(welcome.getByRole('img', { name: /^図：困りごとを出し/ })).toBeVisible();
	const [w, s] = [(await welcome.boundingBox())!, (await page.getByRole('region', { name: /^いまは/ }).boundingBox())!];
	expect(s.y).toBeGreaterThanOrEqual(w.y + w.height);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('基準3：運営が「ホームに載せる」で作ったコードが出て、止めると消える', async ({ browser, page }, info) => {
	// 載るのは全体で1つなので、2つの幅で同時に流さない
	test.skip(info.project.name !== 'pc', '幅で変わらない');
	const op = await newUser(browser, { name: `welcome-op${Date.now() % 1e7}`, ip: '10.132.0.1', role: 'operator' });
	await op.page.goto('/kanri');
	await hydrated(op.page);
	const section = op.page.getByRole('region', { name: '招待コード' });
	await section.getByLabel('1つのコードで登録できる人数（1〜1000）').fill('30');
	await section.getByLabel(/^ホームに載せる/).check();
	await section.getByRole('button', { name: '招待コードを作る' }).click();
	const done = section.getByRole('status');
	await expect(done).toContainText('作りました');
	const [code] = (await done.innerText()).match(/[A-HJ-NP-Z2-9]{12}/)!;
	await page.goto('/');
	await expect(page.locator('[data-welcome]').getByText(code, { exact: true })).toBeVisible();
	const row = section.getByRole('listitem').filter({ hasText: code });
	await expect(row).toContainText('ホームに載せるコード');
	await row.getByRole('button', { name: 'このコードを止める' }).click();
	await expect(row).toContainText('止めた日');
	await page.goto('/');
	await expect(page.locator('[data-welcome]').getByText(code, { exact: true })).toHaveCount(0);
	await op.context.close();
});
