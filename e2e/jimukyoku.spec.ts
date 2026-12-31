// Issue #403：課題を「事務局として出す」。運営が画面から出し、ほかの人には運営の課題として見える
import { expect, test } from '@playwright/test';
import { newUser } from './helpers';

const LABEL = /^事務局として出す/;
const MARK = '運営が用意した課題';

test('基準1・2：運営にだけ欄が出て、出した課題に札が付き、名前は出ない', async ({ browser }, info) => {
	const ip = (n: number) => `10.${info.project.name === 'sp' ? 1 : 2}.203.${n}`;
	const name = `office-op-${info.project.name}`;
	const op = await newUser(browser, { name, ip: ip(1), role: 'operator' });
	const reader = await newUser(browser, { name: `office-reader-${info.project.name}`, ip: ip(2) });
	const title = `事務局の課題 ${info.project.name}`;

	const fill = async (page: typeof op.page) => {
		await page.goto('/kadai/kaku');
		await page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
		await page.locator('#title').fill(title);
		await page.locator('section:not([hidden]) .buttons .primary, section:not([hidden]) .buttons button').first().click();
		await page.locator('#affected').fill('困っている人');
		await page.locator('#example').fill('具体例');
		await page.locator('input[name="topic"][value="none"]').check();
		await page.locator('section:not([hidden]) .buttons .primary').click();
		await expect(page.getByRole('button', { name: '投稿する' })).toBeVisible();
	};
	await fill(reader.page);
	await expect(reader.page.getByLabel(LABEL)).toHaveCount(0);

	await fill(op.page);
	await op.page.getByLabel(LABEL).check();
	expect(await op.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await op.page.getByRole('button', { name: '投稿する' }).click();
	await expect(op.page).toHaveURL(/\/kadai\/\d+$/);

	await reader.page.goto(op.page.url());
	await expect(reader.page.getByRole('heading', { name: title })).toBeVisible();
	await expect(reader.page.locator('main').getByText(MARK)).toBeVisible();
	expect(await reader.page.content()).not.toContain(name);
	await Promise.all([op.context.close(), reader.context.close()]);
});
