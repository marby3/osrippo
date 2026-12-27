// Issue #385：訪問者の数を見る（Cloudflare Web Analytics。設計書 docs/spec/385.md）。
// 計測のトークンは、3つ目のサーバー（4175番。scripts/preview-test.ts --committees）にだけ入れてある。ほかのサーバーは空
// 基準6は、本物の計測のスクリプトを Cloudflare から読む（Cookie を書かないのを見るため）。回線がないと落ちる
import { expect, test, type APIRequestContext } from '@playwright/test';
import { THREE_ORIGIN } from './helpers';

const SRC = 'https://static.cloudflareinsights.com/beacon.min.js';
const TOKEN = 'test0web0analytics0token';
const PATHS = ['/', '/kiyaku', '/privacy', '/nai-page'];
/** HTML の中の、計測のスクリプトのタグ */
const beacons = async (request: APIRequestContext, url: string) => (await (await request.get(url)).text()).match(/<script\b[^>]*cloudflareinsights[^>]*>/g) ?? [];

test('基準1：トークンがあるとき、どのページにも計測のスクリプトが1つだけ出る', async ({ request }) => {
	for (const path of PATHS) {
		expect(await beacons(request, THREE_ORIGIN + path), path).toEqual([`<script defer src="${SRC}" data-cf-beacon='{"token": "${TOKEN}"}'>`]);
	}
});

test('基準2：トークンが空のとき、計測のスクリプトは出ない', async ({ request }) => {
	for (const path of PATHS) expect(await beacons(request, path), path).toEqual([]);
});

test('基準6：計測のスクリプトを読んでも、Cookie が増えない', async ({ browser, baseURL }) => {
	const names = async (origin: string, loaded: boolean) => {
		const context = await browser.newContext();
		const page = await context.newPage();
		// 2ページ見る（ページを離れるときに、計測の送信が走る）
		for (const path of ['/', '/kiyaku']) {
			const script = loaded ? page.waitForResponse((res) => res.url() === SRC && res.ok()) : null;
			await page.goto(origin + path);
			await script;
		}
		const cookies = (await context.cookies()).map((c) => c.name).sort();
		await context.close();
		return cookies;
	};
	expect(await names(THREE_ORIGIN, true)).toEqual(await names(baseURL as string, false));
});
