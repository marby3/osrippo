// Issue #207・#229：条のない法律と、附則・別表をページで読む（設計書 docs/spec/207.md）
import { expect, test, type Page } from '@playwright/test';

const ONKYU = '/hourei/328AC0000000157';
const ONKYU_NAME = /^昭和二十七年十月三十一日以前に給与事由の生じた恩給等の年額の改定に関する法律/;
const MINPO = '/hourei/129AC0000000089';
const SHOHISHA = '/hourei/412AC0000000061';

const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
/** ページが横にはみ出さない */
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('#207 基準1：条のない法律を、一覧の検索と全体の検索から開いて、本則を全部読める', async ({ page }) => {
	await page.goto('/hourei?q=' + encodeURIComponent('恩給等の年額の改定'));
	await page.getByRole('table', { name: /読める法律/ }).getByRole('link', { name: ONKYU_NAME }).click();
	await page.waitForURL((u) => u.pathname === ONKYU);
	const body = page.getByRole('article', { name: '本則' });
	await expect(body.getByText('恩給法（大正十二年法律第四十八号）に基く普通恩給')).toBeVisible();
	await expect(body.getByText('その改定された年額の普通恩給')).toBeVisible();
	expect(await noOverflow(page)).toBe(true);

	await page.goto('/kensaku?q=' + encodeURIComponent('昭和二十七年十月三十一日以前'));
	const hits = page.getByRole('main').getByRole('link').filter({ hasText: /恩給等|本則/ });
	expect(await hits.count()).toBeGreaterThan(0);
	for (const link of await hits.all()) expect(await link.getAttribute('href')).toBe(ONKYU);
	// 条だけのページはなく、法律のページへ送る
	await page.goto(`${ONKYU}/0`);
	expect(new URL(page.url()).pathname).toBe(ONKYU);
});

test('#229 基準2・3：別表と附則を別のページで開き、表をスマホの幅でも読める', async ({ page }) => {
	await page.goto(ONKYU);
	await hydrated(page);
	await page.getByRole('link', { name: '附則と別表を読む（附則1・別表3）' }).click();
	await page.waitForURL((u) => u.pathname === `${ONKYU}/fusoku`);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('附則と別表');
	const headings = await page.getByRole('main').getByRole('heading', { level: 2 }).allInnerTexts();
	expect(headings).toEqual(['別表第一', '別表第二', '別表第三', '附則（抄）　制定時']);

	const scroll = page.getByRole('region', { name: '別表第一', exact: true }).getByRole('region', { name: '表' }).first();
	await expect(scroll.getByRole('cell', { name: '仮定俸給年額', exact: true })).toBeVisible();
	await expect(scroll.getByRole('cell', { name: '五五、二〇〇', exact: true })).toBeVisible();
	// ページは横にはみ出さず、広い表は、表の中だけを送れば最後の欄まで読める
	expect(await noOverflow(page)).toBe(true);
	const right = await scroll.evaluate((el) => {
		el.scrollLeft = el.scrollWidth;
		const cells = [...el.querySelectorAll('td')];
		return Math.max(...cells.map((c) => c.getBoundingClientRect().right)) <= el.getBoundingClientRect().right + 1;
	});
	expect(right).toBe(true);
	await page.getByRole('link', { name: '本則を読む' }).click();
	await page.waitForURL((u) => u.pathname === ONKYU);
});

test('#229 基準2：改正のたびの附則が、新しい順に全部並び、目次からほかのページの附則へ移れる', async ({ page }) => {
	await page.goto(`${MINPO}/fusoku`);
	await hydrated(page);
	await page.getByText('目次（56件）').click();
	const toc = page.locator('details').getByRole('link');
	await expect(toc).toHaveCount(56);
	expect(await toc.last().innerText()).toContain('大正一五年四月二四日法律第六九号');
	await toc.last().click();
	await page.waitForURL((u) => u.searchParams.has('page') && u.hash !== '');
	const last = page.getByRole('heading', { level: 2, name: /大正一五年四月二四日法律第六九号/ });
	await expect(last).toBeInViewport();
	await expect(page.getByRole('link', { name: '次のページ' })).toHaveCount(0);
	await page.getByRole('link', { name: '前のページ' }).first().click();
	await expect(last).toHaveCount(0);

	expect((await page.goto(`${MINPO}/fusoku?page=99`))!.status()).toBe(404);
	expect((await page.goto('/hourei/321CONSTITUTION/fusoku'))!.status()).toBe(404);
});

test('#229 基準4・5：省いた図の断りと e-Gov へのリンクが出る。検索には当たらず、IF法律には出ない', async ({ page }) => {
	await page.goto(`${SHOHISHA}/fusoku`);
	await expect(page.getByText('図や様式は、省いています。')).toBeVisible();
	await expect(page.getByRole('link', { name: '全文をe-Gov法令検索で読む' })).toHaveAttribute('href', 'https://laws.e-gov.go.jp/law/412AC0000000061');

	await page.goto(`/if${SHOHISHA}`);
	await expect(page.getByRole('main').getByText('本則だけです')).toBeVisible();
	await expect(page.getByRole('main').getByRole('link', { name: /附則|別表/ })).toHaveCount(0);
	expect((await page.goto(`/if${SHOHISHA}/fusoku`))!.status()).toBe(404);

	await page.goto('/kensaku?q=' + encodeURIComponent('恩給年額計算の基礎'));
	await expect(page.getByRole('main').locator('a[href*="328AC0000000157"]')).toHaveCount(0);
});

test('#207：憲法のページに、前文が、第1条より前に出る', async ({ page }) => {
	await page.goto('/hourei/321CONSTITUTION');
	const preamble = page.getByRole('region', { name: '前文' });
	await expect(preamble.getByText('日本国民は、正当に選挙された国会における代表者を通じて行動し')).toBeVisible();
	expect((await preamble.boundingBox())!.y).toBeLessThan((await page.getByRole('article', { name: '第1条', exact: true }).boundingBox())!.y);
});
