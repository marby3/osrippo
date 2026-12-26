// Issue #310：同じ法律の3つの見方（現実の法律、改正で変わったところ、IF法律）で、上の部分の並びと位置をそろえる
import { expect, test, type Locator, type Page } from '@playwright/test';

const LAW = '337AC0000000134';
const TITLE = '不当景品類及び不当表示防止法';
const PAGES = { real: `/hourei/${LAW}`, kaisei: `/hourei/${LAW}/hikaku`, if: `/if/hourei/${LAW}` };
const KEYS = ['real', 'kaisei', 'if'] as const;
/** タブの名前。スマホは幅が足りないので、真ん中だけ短い */
const NAMES = { real: '現実の法律', kaisei: /^改正(で変わったところ|の変更点)$/, if: 'IF法律' };
const tabs = (page: Page) => page.getByRole('navigation', { name: 'この法律の見方' });
const tab = (page: Page, key: (typeof KEYS)[number]) => tabs(page).getByRole('link', { name: NAMES[key], exact: true });
const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const box = async (target: Locator) => {
	const b = (await target.boundingBox())!;
	return [b.x, b.y, b.width, b.height].map((n) => Math.round(n));
};

test('#310 基準1：3つのページで、法律名、表示の設定、タブの位置と大きさが同じ。いまのページは色のほか、線と aria-current で分かる', async ({ page }) => {
	const places: Record<string, unknown> = {};
	for (const key of KEYS) {
		await page.goto(PAGES[key]);
		places[key] = {
			h1: await box(h1(page)),
			settings: await box(page.getByText('表示の設定', { exact: true })),
			tabs: await box(tabs(page)),
			each: [await box(tab(page, 'real')), await box(tab(page, 'kaisei')), await box(tab(page, 'if'))]
		};
		for (const other of KEYS) {
			if (other === key) await expect(tab(page, other)).toHaveAttribute('aria-current', 'page');
			else await expect(tab(page, other)).not.toHaveAttribute('aria-current');
			await expect(tab(page, other)).toHaveCSS('border-bottom-width', '4px');
			const line = await tab(page, other).evaluate((el) => getComputedStyle(el).borderBottomColor);
			expect(line === 'rgba(0, 0, 0, 0)', `${key} のページの ${other}`).toBe(other !== key);
		}
		// 横にはみ出さない
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		for (const b of (places[key] as { each: number[][] }).each) expect(b[3]).toBeGreaterThanOrEqual(44);
	}
	expect(places.kaisei).toEqual(places.real);
	expect(places.if).toEqual(places.real);
});

test('#310 基準1：狭い画面で文字をいちばん大きくしても、3つのページの位置がそろい、横にはみ出さない', async ({ page }, info) => {
	await page.setViewportSize({ width: info.project.name === 'sp' ? 320 : 1024, height: 800 });
	const places = [];
	for (const key of KEYS) {
		await page.goto(PAGES[key]);
		await page.evaluate(() => (document.documentElement.dataset.textSize = 'xl'));
		places.push([await box(h1(page)), await box(tabs(page)), await box(tab(page, 'if'))]);
		const over = await page.evaluate(() => {
			const nav = document.querySelector('nav[aria-label="この法律の見方"]')!;
			return [document.documentElement.scrollWidth - innerWidth, nav.scrollWidth - nav.clientWidth];
		});
		expect(Math.max(...over), key).toBeLessThanOrEqual(0);
	}
	expect(places[1]).toEqual(places[0]);
	expect(places[2]).toEqual(places[0]);
});

test('#310 基準2：どこからでも、ほかの2つへ1回で移れる。どのページも、一番上の題名は法律名', async ({ page }) => {
	for (const from of KEYS) {
		for (const to of KEYS.filter((k) => k !== from)) {
			await page.goto(PAGES[from]);
			await expect(h1(page)).toHaveText(TITLE);
			await tab(page, to).click();
			await expect(page).toHaveURL(PAGES[to]);
			await expect(h1(page)).toHaveText(TITLE);
		}
	}
	await expect(page).toHaveTitle(/改正で変わったところ/);
});

test('#310 基準3：PC で、目次の幅と条文の左の端が、現実の法律とIF法律で同じ', async ({ page }, info) => {
	test.skip(info.project.name === 'sp', 'スマホは欄を分けない');
	const columns = [];
	for (const key of ['real', 'if'] as const) {
		await page.goto(PAGES[key]);
		const [x, , width] = await box(page.getByRole('navigation', { name: '目次', exact: true }));
		const [article] = await box(page.getByRole('article', { name: '第1条', exact: true }));
		columns.push({ x, width, article });
	}
	expect(columns[1]).toEqual(columns[0]);
});

test('#310 基準4：IF法律の印、紫のタブ、断りとリンクが残る', async ({ page }) => {
	const main = page.getByRole('main');
	const purple = () =>
		page.evaluate(() => {
			const probe = document.body.appendChild(document.createElement('span'));
			probe.style.color = 'var(--color-if)';
			const value = getComputedStyle(probe).color;
			probe.remove();
			return value;
		});
	await page.goto(PAGES.if);
	await expect(page.getByRole('banner').getByText('架空の法律です')).toBeVisible();
	await expect(main.getByText('架空の法令', { exact: true })).toBeVisible();
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
	await expect(tab(page, 'if')).toHaveCSS('color', await purple());
	await expect(tab(page, 'if')).toHaveCSS('border-bottom-color', await purple());
	await expect(main.getByRole('link', { name: '現実の改正の取り込み' })).toBeVisible();
	await expect(main.getByText('このページに載せているのは本則だけです。')).toBeVisible();

	await page.goto(PAGES.real);
	await expect(tab(page, 'if')).toHaveCSS('color', await purple());
	await expect(main.getByText('架空の法令')).toHaveCount(0);
	await main.getByText('このページについて').click();
	await expect(main.getByText('このページに載せているのは本則です。附則は、別のページで読めます。')).toBeVisible();
	await expect(main.getByRole('link', { name: '全文をe-Gov法令検索で読む' })).toBeVisible();
	await expect(main.getByRole('link', { name: '法令や課題を探す' })).toBeVisible();

	await page.goto(PAGES.kaisei);
	await expect(main.getByText('架空の法令')).toHaveCount(0);
	await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
});

// 新しくできたIF法律にタブがないことは e2e/if-sekai.spec.ts の基準4で見る（可決までの準備が要るため）
test('#310 基準5：読める法律のページには、行き先のないタブを出さない', async ({ page }) => {
	await page.goto('/hourei/129AC0000000089');
	await expect(h1(page)).toBeVisible();
	await expect(tabs(page)).toHaveCount(0);
});

test('#368 基準4：タブの下の注意書きは、閉じた「このページについて」の1行。押すと、本則だけの断り、e-Gov と附則へのリンクが出る', async ({ page }) => {
	await page.goto(PAGES.real);
	const main = page.getByRole('main');
	const about = main.getByRole('group').filter({ hasText: 'このページについて' });
	await expect(about).toHaveCount(1);
	expect((await about.boundingBox())!.height).toBeLessThanOrEqual(48);
	const notes = [main.getByText(/このページに載せているのは本則です/), main.getByRole('link', { name: '全文をe-Gov法令検索で読む' }), main.getByRole('link', { name: /^附則を読む/ }), main.getByText(/読み上げで一部の条が抜けることがあります/)];
	for (const note of notes) await expect(note).toBeHidden();
	await about.getByText('このページについて').click();
	for (const note of notes) await expect(note).toBeVisible();
});
