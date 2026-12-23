// Issue #162 基準3：読める法律の法令のページ（設計書 docs/spec/162.md 決めたこと4）。民法は db:reset でテストデータの一覧から入る
import { expect, test } from '@playwright/test';

test('基準3：読める法律のページに、題名、「読める法律（最新の版だけ）」、第1条の本文が出て、比較へのリンクは出ない', async ({ page }) => {
	await page.goto('/hourei/129AC0000000089');
	await expect(page.getByRole('heading', { level: 1, name: '民法' })).toBeVisible();
	await expect(page.getByText('読める法律（最新の版だけ）')).toBeVisible();
	const art1 = page.getByRole('article', { name: '第1条', exact: true });
	await expect(art1).toContainText('私権は、公共の福祉に適合しなければならない。');
	await expect(page.getByRole('link', { name: '改正で変わったところ' })).toHaveCount(0);
});

const MINPO = '/hourei/129AC0000000089';
const NOTE = 'このページに載せているのは本則だけです。附則や別表があるときは、省いています。条文の中の図も、省いていることがあります。';

test('#229：法令のページに、本則だけであることと、e-Gov の原文へのリンクが出る。IF世界は現実の法律への切り替えを案内する', async ({ page }) => {
	for (const [path, id] of [[MINPO, '129AC0000000089'], ['/hourei/412AC0000000061', '412AC0000000061']]) {
		await page.goto(path);
		await expect(page.getByText(NOTE)).toBeVisible();
		await expect(page.getByRole('link', { name: '全文をe-Gov法令検索で読む' })).toHaveAttribute('href', `https://laws.e-gov.go.jp/law/${id}`);
	}
	await page.goto('/if/hourei/412AC0000000061');
	await expect(page.getByRole('main').getByRole('link', { name: '全文をe-Gov法令検索で読む' })).toHaveCount(0);
	await expect(page.getByText('原文は、「現実の法律」に切り替えると、e-Gov法令検索へのリンクから読めます。')).toBeVisible();
	// 案内が指す切り替え。名前で1つに決まる
	await page.getByRole('main').getByRole('link', { name: '現実の法律' }).click();
	await expect(page).toHaveURL('/hourei/412AC0000000061');
});
