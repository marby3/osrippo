// Issue #303：PC で、目次のない法律の条文が、目次の細い欄に入らず、本文の幅いっぱいに広がる。
// テストデータの法律にはどれも目次があるので、画面を移るときに届くデータの目次を空にして、目次のない法律と同じ形で描かせる
import { expect, test, type Page } from '@playwright/test';

const KENPO = '/hourei/321CONSTITUTION';
const SHOHISHA = '/hourei/412AC0000000061';

test.beforeEach(({}, info) => {
	test.skip(info.project.name === 'sp', 'スマホは欄を分けない');
});

const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
const toc = (page: Page) => page.getByRole('navigation', { name: '目次', exact: true });
const box = async (page: Page, name: 'main' | 'article' | 'toc') => {
	const target = name === 'main' ? page.getByRole('main') : name === 'toc' ? toc(page) : page.getByRole('article', { name: '第1条', exact: true });
	return (await target.boundingBox())!;
};

/** path のページのデータ（SvelteKit の __data.json。値は番号で指し合う）の toc を、空の並びにする */
async function withoutToc(page: Page, path: string) {
	let emptied = 0;
	await page.route(
		(url) => url.pathname === `${path}/__data.json`,
		async (route) => {
			const response = await route.fetch();
			const body = JSON.parse(await response.text());
			for (const node of body.nodes) {
				for (const value of node?.data ?? []) {
					if (value && typeof value === 'object' && !Array.isArray(value) && 'toc' in value) {
						node.data[value.toc] = [];
						emptied += 1;
					}
				}
			}
			await route.fulfill({ response, json: body });
		}
	);
	return () => emptied;
}

async function expectFullWidth(page: Page, emptied: () => number) {
	await expect(page.getByRole('article', { name: '第1条', exact: true })).toBeVisible();
	expect(emptied()).toBeGreaterThan(0);
	await expect(toc(page)).toHaveCount(0);
	expect((await box(page, 'article')).width).toBeGreaterThan((await box(page, 'main')).width * 0.9);
}

test('#303 基準1：読める法律は、目次がなければ、条文が本文の幅いっぱいに広がる', async ({ page }) => {
	const emptied = await withoutToc(page, KENPO);
	await page.goto('/hourei');
	await hydrated(page);
	await page.getByRole('table', { name: /読める法律/ }).getByRole('link', { name: /^日本国憲法/ }).click();
	await expect(page).toHaveURL(KENPO);
	await expectFullWidth(page, emptied);
});

test('#303 基準2：IF法律は、目次がなければ、条文が本文の幅いっぱいに広がる', async ({ page }) => {
	const emptied = await withoutToc(page, `/if${SHOHISHA}`);
	await page.goto(SHOHISHA);
	await hydrated(page);
	await page.getByRole('main').getByRole('link', { name: 'IF法律', exact: true }).click();
	await expect(page).toHaveURL(`/if${SHOHISHA}`);
	await expectFullWidth(page, emptied);
});

test('#303 基準3：目次がある法律は、読める法律もIF法律も、目次が左の欄、条文が右の欄に出る', async ({ page }) => {
	for (const [path, width] of [[KENPO, 13], [`/if${SHOHISHA}`, 13]] as const) {
		await page.goto(path);
		await hydrated(page);
		const left = await box(page, 'toc');
		const right = await box(page, 'article');
		expect(left.width, path).toBeCloseTo(width * 16, 0);
		expect(right.x, path).toBeGreaterThan(left.x + left.width);
		expect(Math.abs(right.y - left.y), path).toBeLessThan(100);
	}
});
