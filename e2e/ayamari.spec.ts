// Issue #287：見つからないページと、失敗したときの画面（設計書 docs/spec/287.md）。文の決まりと最後の1枚（src/error.html）は src/routes/error.test.ts
import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { loginAs, postIssue, stubTurnstile, supportRequest } from './helpers';

const ENGLISH = /Error|Not Found|Internal|himitsu|\b[45]\d\d\b/;
/** 応答ごと・道ごとに変わる所を除いた中身 */
const same = (html: string, path: string) => html.replaceAll(path, '〔道〕').replaceAll(encodeURIComponent(path), '〔道〕');
const headersOf = (res: APIResponse) => Object.fromEntries(Object.entries(res.headers()).filter(([name]) => !['date', 'content-length', 'cf-ray'].includes(name)));

/** 見出しと行き先が、ほかの画面と同じ枠の中に出る */
async function expectScreen(page: Page, heading: string) {
	const main = page.getByRole('main');
	await expect(main.getByRole('heading', { level: 1 })).toHaveText(heading);
	await expect(page).toHaveTitle(`${heading}｜オープンソース立法府`);
	await expect(page.getByRole('banner')).toBeVisible();
	for (const [name, href] of [['ホームへ戻る', '/'], ['法律を探す', '/hourei'], ['課題を見る', '/kadai'], ['お問い合わせ', '/toiawase']]) {
		await expect(main.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
	}
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
	expect(await main.innerText()).not.toMatch(ENGLISH);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test('基準5：ないページと、見る権限のないページは、同じ画面で、応答も見分けられない', async ({ page }, info) => {
	const compare = async () => {
		const [none, kanri] = [await page.request.get('/nai-page'), await page.request.get('/kanri')];
		expect([none.status(), kanri.status()]).toEqual([404, 404]);
		expect(headersOf(kanri)).toEqual(headersOf(none));
		expect(same(await kanri.text(), '/kanri')).toBe(same(await none.text(), '/nai-page'));
		expect(await kanri.text()).not.toMatch(/Not Found|Error: 404/);
	};
	await compare();
	await loginAs(page, `ayamari-${info.project.name}`);
	await compare();

	for (const path of ['/nai-page', '/kanri', '/kadai/999999999', '/api/auth/error?error=state_mismatch']) {
		const res = await page.goto(path);
		expect(res?.status(), path).toBe(404);
		await expectScreen(page, 'ページが見つかりません');
		await expect(page.getByRole('main')).toContainText('アドレスが違うか、ページがなくなったか、見る権限がないページです。');
	}
	// ログインの画面と、文の左の端と幅がそろう
	const box = async () => (await page.getByRole('heading', { level: 1 }).boundingBox())!;
	const error = await box();
	await page.context().clearCookies();
	await stubTurnstile(page);
	await page.goto('/login');
	const login = await box();
	expect([error.x, error.y, error.width].map(Math.round)).toEqual([login.x, login.y, login.width].map(Math.round));
});

test('基準6：断られた操作とサーバーの失敗でも、同じ形の画面で、何をすればよいかが出る。中身は出ない', async ({ page }, info) => {
	for (const [query, status, heading, next] of [
		['403', 403, 'この操作はできません', '前の画面からやり直してください。'],
		['500', 500, 'ページを表示できませんでした', '少し待ってから、読み直してください。']
	] as const) {
		const res = await page.goto(`/test-login?shippai=${query}`);
		expect(res?.status()).toBe(status);
		expect(await res!.text()).not.toMatch(/himitsu|Internal Error|Error: \d/);
		await expectScreen(page, heading);
		await expect(page.getByRole('main')).toContainText(next);
	}
	// 形の違う送信（action の error）
	await loginAs(page, `ayamari-op-${info.project.name}`);
	const id = await postIssue(page, { title: `失敗の画面 ${info.project.name}-${Date.now()}` });
	const bad = await supportRequest(page, id, 'x');
	expect(bad.status()).toBe(400);
	const html = await bad.text();
	expect(html).toContain('送られた内容を受け付けられませんでした');
	expect(html).not.toMatch(/Error: \d/);
	// テスト用の入口は、フラグのないサーバーにはない
	expect((await page.request.get('http://localhost:4174/test-login?shippai=500')).status()).toBe(404);
});
