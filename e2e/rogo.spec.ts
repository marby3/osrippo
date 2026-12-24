// Issue #282：ロゴを決めた形（「立」が国会議事堂に見える形。ロゴ案の 4-1）に差し替える
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/** 4-1 の屋根（斜面と頂の出っぱり）。ロゴの形はここで見分ける */
const ROOF = 'M29.5 6H34.5V10H36.5L43 19H50V24.5H14V19H21L27.5 10H29.5Z';
const svgOf = (src: string) => decodeURIComponent(src.startsWith('data:image/svg+xml;base64,') ? Buffer.from(src.split(',')[1], 'base64').toString() : src);
const readme = readFileSync('README.md', 'utf8');

test('基準1：タブのアイコンが決めた形になり、Svelte のロゴは README の第三者のロゴの行からも消える', async ({ page }) => {
	await page.goto('/');
	const href = (await page.locator('link[rel="icon"]').getAttribute('href'))!;
	const svg = href.startsWith('data:') ? svgOf(href) : await (await page.request.get(href)).text();
	expect(svg).toContain(ROOF);
	expect(svg).not.toContain('svelte');
	expect(readme.split('\n').find((line) => line.startsWith('| 第三者のロゴと商標'))).not.toContain('Svelte');
});

test('基準2：ヘッダーの印が決めた形になり、大きさ・行き先・読み上げの名前は変わらない', async ({ page }) => {
	await page.goto('/kadai');
	const link = page.getByRole('banner').getByRole('link', { name: 'オープンソース立法府', exact: true });
	await expect(link).toHaveAttribute('href', '/');
	const mark = link.locator('img');
	await expect(mark).toBeVisible();
	await expect(mark).toHaveAttribute('alt', '');
	expect(await mark.boundingBox()).toMatchObject({ width: 36, height: 36 });
	const drawn = await mark.evaluate(async (img: HTMLImageElement) => ({ src: img.src, loaded: img.complete && img.naturalWidth > 0 }));
	expect(drawn.loaded).toBe(true);
	expect(drawn.src.startsWith('data:') ? svgOf(drawn.src) : await (await page.request.get(drawn.src)).text()).toContain(ROOF);
});

test('基準3：ホーム画面に追加したときのアイコンが、180px の PNG で出る', async ({ page }) => {
	await page.goto('/');
	const href = (await page.locator('link[rel="apple-touch-icon"]').getAttribute('href', { timeout: 5000 }))!;
	const res = await page.request.get(href);
	expect(res.headers()['content-type']).toBe('image/png');
	const png = await res.body();
	expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([180, 180]);
	// 紺の地（#26324a）に白い形。角は端末が丸めるので、隅まで塗る
	const colors = await page.evaluate(async (src) => {
		const img = new Image();
		img.src = src;
		await img.decode();
		const c = new OffscreenCanvas(180, 180).getContext('2d')!;
		c.drawImage(img, 0, 0);
		return [[0, 0], [90, 60], [90, 145], [90, 100]].map(([x, y]) => [...c.getImageData(x, y, 1, 1).data]);
	}, href);
	const [navy, white] = [[38, 50, 74, 255], [255, 255, 255, 255]];
	expect(colors).toEqual([navy, white, white, navy]);
});

test('基準4：README のライセンスの表に、ロゴの扱いの行がある', () => {
	const row = readme.split('\n').find((line) => line.startsWith('| このサービスのロゴ'));
	for (const word of ['AGPL-3.0 と CC BY 4.0 の対象外', '自分のロゴに差し替えて', '紹介・説明', 'そのままの形で自由に']) expect(row).toContain(word);
});
