// Issue #383：ステージングを、ロゴの色と札で本番と見分けられるようにする。
// 印（STAGING）のあるサーバーは3つ目（4175番。scripts/preview-test.ts --staging）、ないサーバーは1つ目
import { expect, test, type Page } from '@playwright/test';
import { newUser, THREE_ORIGIN } from './helpers';

/** 赤（--color-staging）と、もとの地の色（--color-base） */
const RED = [192, 24, 43];
const BASE = [38, 50, 74];
/** IF法律のページ（消費者契約法。1つ目と3つ目のどちらのサーバーにもある） */
const IF_PAGE = '/if/hourei/412AC0000000061';

async function open(page: Page, origin: string, path: string) {
	await page.goto(origin + path);
	await page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
}

/** ヘッダーのロゴとファビコンを描いて、地の色（字の形のない、下の端の近くの点）を読む */
const grounds = (page: Page) =>
	page.evaluate(async () => {
		const ground = async (url: string) => {
			const img = new Image();
			img.src = url;
			await img.decode();
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = 64;
			const ctx = canvas.getContext('2d')!;
			ctx.drawImage(img, 0, 0, 64, 64);
			return [...ctx.getImageData(32, 59, 1, 1).data].slice(0, 3);
		};
		return [await ground(document.querySelector<HTMLImageElement>('[data-site-header] img.mark')!.src), await ground(document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href)];
	});

const header = (page: Page) => page.locator('[data-site-header]');
/** 「確認用」の札 */
const badge = (page: Page) => header(page).getByText('確認用', { exact: true });

test('基準1：印があるとき、ヘッダーのロゴとファビコンの地の色が赤になる', async ({ page }) => {
	await open(page, THREE_ORIGIN, '/');
	expect(await grounds(page)).toEqual([RED, RED]);
});

test('基準2：印があるとき、ヘッダーに「確認用」の赤い札が出る。IF法律のページでも紫の札は残る', async ({ page }) => {
	await open(page, THREE_ORIGIN, '/');
	await expect(badge(page)).toBeVisible();
	await expect(badge(page)).toHaveCSS('background-color', `rgb(${RED.join(', ')})`);
	await expect(header(page).getByText('非公式の立法ゲーム', { exact: true })).toBeVisible();

	await open(page, THREE_ORIGIN, IF_PAGE);
	await expect(badge(page)).toBeVisible();
	await expect(badge(page)).toHaveCSS('background-color', `rgb(${RED.join(', ')})`);
	const band = header(page).getByText('架空の法律です', { exact: true });
	await expect(band).toBeVisible();
	// 紫の斜線（--pattern-if）のまま
	await expect(band).toHaveCSS('background-image', /rgb\(90, 60, 158\)/);
});

test('基準3：印がないとき、ロゴ、ファビコン、ヘッダーは今と変わらず、札は出ない', async ({ page, baseURL }) => {
	for (const [path, note] of [['/', '非公式の立法ゲーム'], [IF_PAGE, '架空の法律です']]) {
		await open(page, baseURL!, path);
		await expect(badge(page)).toHaveCount(0);
		await expect(header(page).getByText(note, { exact: true })).toBeVisible();
		expect(await grounds(page)).toEqual([BASE, BASE]);
	}
});

test('基準5：札を足しても、ヘッダーの高さは変わらず、文が切れない（IF法律のページを含む）', async ({ page, baseURL, browser }, info) => {
	const widths = info.project.name === 'sp' ? [390] : [1280];
	const measure = async (origin: string, path: string, on: Page = page, size = '') => {
		await open(on, origin, path);
		return on.evaluate((size) => {
			if (size) document.documentElement.dataset.textSize = size;
			const header = document.querySelector('[data-site-header]')!.getBoundingClientRect();
			// サイト名の下の1行（IF法律のページでは紫の札）と、その前の「確認用」の札
			const note = document.querySelector<HTMLElement>('[data-site-header] [data-site-note]')!;
			const cut = [note, note.previousElementSibling as HTMLElement | null].filter((el) => el && (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight || el.getBoundingClientRect().bottom > header.bottom)).length;
			return { height: header.height, cut, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
		}, size);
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
	// ログインした人のヘッダーは、右の印が増えて1行の幅がいちばん狭い。文字をとても大きくしても切れない（#293 と同じ）
	const user = await newUser(browser, { name: `st${info.project.name}-${Date.now() % 1e8}`, ip: `10.83.${info.project.name === 'sp' ? 1 : 2}.${(Date.now() % 250) + 1}`, origin: THREE_ORIGIN });
	try {
		await user.page.setViewportSize({ width: widths[0], height: 800 });
		for (const path of ['/', IF_PAGE]) {
			for (const size of ['', 'xl']) {
				const staging = await measure(THREE_ORIGIN, path, user.page, size);
				expect.soft(staging.cut, `ログイン ${path} ${size}`).toBe(0);
				expect.soft(staging.overflow, `ログイン ${path} ${size}`).toBeLessThanOrEqual(0);
			}
		}
	} finally {
		await user.context.close();
	}
});
