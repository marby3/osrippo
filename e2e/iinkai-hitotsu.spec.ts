// Issue #251：委員会が1つのあいだは、委員会を選ぶ欄、絞り込み、法案ごとの委員会の名前を出さない（12/27 の本番の形）。
// 分かれた形は、画面のテストの D1 にないので src/routes/houan/committees.test.ts で見る
import { expect, test } from '@playwright/test';
import { issueWithSolutions, newUser } from './helpers';

test('委員会が1つのとき：一覧に絞り込みがなく、絞り込みの値を付けた URL も同じ一覧。委員会のページは名前だけ', async ({ page }) => {
	await page.goto('/houan');
	await expect(page.getByRole('navigation', { name: '委員会で絞り込む' })).toHaveCount(0);
	const res = await page.goto('/houan?iinkai=2');
	expect(res?.status()).toBe(200);
	await expect(page.getByRole('navigation', { name: '委員会で絞り込む' })).toHaveCount(0);

	await page.goto('/iinkai');
	await expect(page.getByRole('main').getByText('消費者保護', { exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: '委員会と対象の法律' })).toHaveCount(0);
});

test('委員会が1つのとき：書く画面に、委員会を選ぶ欄も区切りもない', async ({ browser }, info) => {
	const w = info.project.name;
	const { page, context } = await newUser(browser, { name: `hitotsu${w}${Date.now() % 1e8}`, ip: `10.${w === 'sp' ? 118 : 119}.251.1`, days: 8 });
	const { ids } = await issueWithSolutions(page, `委員会が1つ ${w}`, ['委員会が1つのときの解決策']);
	await page.goto(`/houan/kaku?kaiketsu=${ids[0]}`);
	await expect(page.getByLabel('対象の法令')).toBeVisible();
	await expect(page.locator('#bill-law optgroup')).toHaveCount(0);
	await page.getByLabel('対象の法令').selectOption({ label: '消費者契約法' });
	await expect(page.getByRole('main')).not.toContainText('委員会で審議します');
	await page.getByRole('radio', { name: '制定' }).check();
	await expect(page.getByLabel('審議する委員会')).toHaveCount(0);
	await context.close();
});
