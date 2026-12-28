// Issue #313：更新履歴とこれからの予定（/koushin）。文は src/lib/copy/koushin.ts
import { expect, test } from '@playwright/test';
import { CURRENT_VERSION, PLANS, UPDATES } from '../src/lib/copy/koushin';

test('基準1・3：いまのバージョン、これからの予定、これまでの更新が、この順に出る。更新は新しい順', async ({ page }) => {
	await page.goto('/koushin');
	const main = page.getByRole('main');
	await expect(main.getByRole('heading', { level: 1 })).toHaveText('更新履歴');
	await expect(main.getByRole('heading', { level: 2 })).toHaveText(['いまのバージョン', 'これからの予定', 'これまでの更新']);
	await expect(main.getByRole('region', { name: 'いまのバージョン' })).toContainText(CURRENT_VERSION);
	await expect(main.getByRole('region', { name: 'これまでの更新' }).getByRole('heading', { level: 3 })).toContainText(UPDATES.map((u) => u.version));
	expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('基準2：フッターの「更新履歴」から開ける。スマホは、フッターの「きまり」で開くメニューの画面にある', async ({ page }, info) => {
	const sp = info.project.name === 'sp';
	await page.goto('/');
	if (sp) await page.getByRole('contentinfo').getByRole('link', { name: 'きまり', exact: true }).click();
	await page.getByRole(sp ? 'main' : 'contentinfo').getByRole('link', { name: '更新履歴', exact: true }).click();
	await expect(page).toHaveURL('/koushin');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('更新履歴');
});

test('基準4：「作っているもの」と「考えているもの」が見出しで分かれ、変わることがあると書いてある', async ({ page }) => {
	await page.goto('/koushin');
	const plans = page.getByRole('region', { name: 'これからの予定' });
	await expect(plans.getByRole('heading', { level: 3 })).toHaveText(['作っているもの', '考えているもの']);
	await expect(plans.getByText('変わったり、やめたりすることがあります')).toBeVisible();
	await expect(plans.getByRole('listitem')).toHaveText([...PLANS.making, ...PLANS.thinking]);
});

test('基準5：「新しくできること」「変わったこと」「直したこと」が文字で出る', async ({ page }) => {
	await page.goto('/koushin');
	const updates = page.getByRole('region', { name: 'これまでの更新' });
	const kinds = UPDATES.flatMap((u) => [u.added && '新しくできること', u.changed && '変わったこと', u.fixed && '直したこと'].filter((k) => k !== undefined));
	expect(new Set(kinds).size).toBe(3);
	await expect(updates.getByRole('heading', { level: 4 })).toHaveText(kinds);
});
