// Issue #383：ステージングを、ロゴの色と札で本番と見分けられるようにする。
// 印（STAGING）のあるサーバーは3つ目（4175番。scripts/preview-test.ts --staging）、ないサーバーは1つ目
import { expect, test, type Page } from '@playwright/test';
import { ja } from '../src/lib/copy/ja';
import { THREE_ORIGIN } from './helpers';

const RED = '#c0182b';
const BASE = '#26324a';
/** IF法律のページ（消費者契約法。1つ目と3つ目のどちらのサーバーにもある） */
const IF_PAGE = '/if/hourei/412AC0000000061';

async function open(page: Page, origin: string, path: string) {
	await page.goto(origin + path);
	await page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
}

/** ヘッダーのロゴとファビコンの絵の中身（ページに埋め込まれると引用符の形が変わるので、色の値だけを見る） */
const logos = (page: Page) =>
	page.evaluate(async () => {
		const read = async (url: string) => (await (await fetch(url)).text()).toLowerCase();
		return { mark: await read(document.querySelector<HTMLImageElement>('[data-site-header] img.mark')!.src), icon: await read(document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href) };
	});

const badge = (page: Page) => page.locator('[data-site-header] [data-staging]');

test('基準1：印があるとき、ヘッダーのロゴとファビコンの地の色が赤になる', async ({ page }) => {
	await open(page, THREE_ORIGIN, '/');
	const { mark, icon } = await logos(page);
	for (const svg of [mark, icon]) {
		expect(svg).toContain(RED);
		expect(svg).not.toContain(BASE);
	}
});

test('基準2：印があるとき、ヘッダーに「確認用」の赤い札が出る。IF法律のページでも紫の札は残る', async ({ page }) => {
	await open(page, THREE_ORIGIN, '/');
	await expect(badge(page)).toBeVisible();
	await expect(badge(page)).toHaveText(ja.siteNote.staging);
	await expect(badge(page)).toHaveCSS('background-color', 'rgb(192, 24, 43)');
	await expect(page.locator('[data-site-header] [data-site-note]')).toHaveText(ja.siteNote.game);

	await open(page, THREE_ORIGIN, IF_PAGE);
	await expect(badge(page)).toBeVisible();
	const band = page.locator('[data-site-header] [data-if-band]');
	await expect(band).toBeVisible();
	await expect(band).toHaveText(ja.siteNote.fictional);
});

test('基準3：印がないとき、ロゴ、ファビコン、ヘッダーは今と変わらず、札は出ない', async ({ page, baseURL }) => {
	for (const path of ['/', IF_PAGE]) {
		await open(page, baseURL!, path);
		await expect(badge(page)).toHaveCount(0);
		const { mark, icon } = await logos(page);
		for (const svg of [mark, icon]) {
			expect(svg).toContain(BASE);
			expect(svg).not.toContain(RED);
		}
	}
	// サイト名の下の1行は、もとのまま、文だけを直に持つ
	expect(await page.locator('[data-site-header] .words').evaluate((el) => [...el.children].map((c) => c.className.split(' ')[0]))).toEqual(['title', 'note']);
});

test('基準5：札を足しても、ヘッダーの高さは変わらず、文が切れない（IF法律のページを含む）', async ({ page, baseURL }, info) => {
	const widths = info.project.name === 'sp' ? [390] : [1280];
	const measure = async (origin: string, path: string) => {
		await open(page, origin, path);
		return page.evaluate(() => {
			const header = document.querySelector('[data-site-header]')!.getBoundingClientRect();
			const cut = [...document.querySelectorAll<HTMLElement>('[data-site-header] [data-site-note], [data-site-header] [data-staging]')].filter((el) => el.scrollWidth > el.clientWidth || el.getBoundingClientRect().bottom > header.bottom).length;
			return { height: header.height, cut, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
		});
	};
	for (const width of widths) {
		await page.setViewportSize({ width, height: 800 });
		for (const path of ['/', IF_PAGE]) {
			const plain = await measure(baseURL!, path);
			const staging = await measure(THREE_ORIGIN, path);
			await expect(badge(page)).toBeVisible();
			expect(staging.height, `${width} ${path}`).toBe(plain.height);
			expect(staging.cut, `${width} ${path}`).toBe(0);
			expect(staging.overflow, `${width} ${path}`).toBeLessThanOrEqual(0);
		}
	}
});
