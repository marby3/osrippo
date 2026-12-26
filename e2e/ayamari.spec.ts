// Issue #287：見つからないページと、失敗したときの画面（設計書 docs/spec/287.md）。文の決まりと最後の1枚（src/error.html）は src/routes/error.test.ts
import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { loginAs, postIssue, stubTurnstile, supportRequest } from './helpers';

const ENGLISH = /Error|Not Found|Internal|himitsu|\b[45]\d\d\b/;
/** 道の段の数だけで変わる所（../ の数）と、開くたびに変わる nonce（Issue #329）をそろえる。道の名前は、中身のどこにも出ないので、そろえない */
const same = (text: string) => text.replace(/nonce(-|=")[A-Za-z0-9+/=]+/g, 'nonce$1').replace(/(?:\.\.?\/)+(?=_app\/)/g, './').replace(/(new URL\(")[./]+(", location\))/g, '$1.$2');
const headersOf = (res: APIResponse) => Object.fromEntries(Object.entries(res.headers()).filter(([name]) => !['date', 'content-length', 'etag'].includes(name)).map(([name, value]) => [name, same(value)]));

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
	/**
	 * 見る権限がないか、もとの記録がない道と、道そのものがない所の組。全体の枠は、道の名前（書く画面と投票でタブを隠す）、
	 * URL（いまのタブ）、ページのデータ（IF世界の帯、下の帯）で変わるので、変わりうる所を選ぶ。どれも、同じタブの下どうしで比べる。
	 * /tsuchi は入れない：全体の枠が ?page= を読んだことがデータに残るが、ログインした人はだれでも開けるページなので、隠すものがない
	 */
	const pairs = [
		['/kanri', '/nai-page'],
		['/kanri/teishi', '/kanri/nai/nai'],
		['/giin', '/nai-page'],
		['/toben/kaku', '/toben/nai/nai'],
		['/houan/999999999', '/houan/nai/nai/nai/nai'],
		['/houan/999999999/kaku', '/houan/nai/nai/nai/nai'],
		['/houan/999999999/hihyoji', '/houan/nai/nai/nai/nai'],
		['/houan/999999999/shitsugi/kaku', '/houan/nai/nai/nai/nai'],
		['/houan/999999999/shusei/kaku', '/houan/nai/nai/nai/nai'],
		['/kadai/999999999/kaiketsu/kaku', '/kadai/nai/nai/nai/nai'],
		['/kadai?page=999999', '/kadai/nai/nai/nai/nai'],
		['/saiketsu/999999999', '/saiketsu/nai/nai/nai/nai'],
		['/saiketsu/999999999/kekka', '/saiketsu/nai/nai/nai/nai'],
		['/if/hourei/999AC0000000999', '/if/hourei/nai/nai/nai/nai'],
		['/if/hourei/999AC0000000999/torikomi', '/if/hourei/nai/nai/nai/nai'],
		['/kaiki/2099-01', '/kaiki/nai/nai/nai']
	];
	const compare = async (loggedIn: boolean) => {
		for (const [refused, missing] of pairs) {
			const [a, b] = [await page.request.get(refused, { maxRedirects: 0 }), await page.request.get(missing, { maxRedirects: 0 })];
			expect(b.status(), missing).toBe(404);
			// ログインの要るページは、ログインしていなければログインへ送る
			if (!loggedIn && a.status() === 303) continue;
			expect(a.status(), refused).toBe(404);
			expect(headersOf(a), refused).toEqual(headersOf(b));
			expect(same(await a.text()), refused).toBe(same(await b.text()));
			expect(await a.text(), refused).not.toMatch(/Not Found|Error: 404/);
		}
	};
	await compare(false);
	await loginAs(page, `ayamari-${info.project.name}`);
	await compare(true);
	// 役職のない人の画面には、運営の画面への入口が出ない（Issue #289）
	await page.goto('/kanri');
	await expect(page.getByRole('banner').getByRole('link', { name: /^運営の画面/ })).toHaveCount(0);

	for (const path of ['/nai-page', '/kanri', '/toben/kaku', '/saiketsu/999999999', '/kadai/999999999', '/api/auth/error?error=state_mismatch']) {
		const res = await page.goto(path);
		expect(res?.status(), path).toBe(404);
		await expectScreen(page, 'ページが見つかりません');
		// スマホの下のタブも、いつも出る（スクリプトが動いたあとも）
		await page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
		await expect(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: '法律', exact: true })).toBeVisible();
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

test('Issue #289：運営では、ないページでも見る権限のないページでも、同じ入口がヘッダーに出る', async ({ page }, info) => {
	await loginAs(page, `ayamari-un-${info.project.name}`, 2, 'operator');
	// スマホのヘッダーには印を出さない（メニューの画面に出す。Issue #364）。中身は同じかを比べる
	const link = page.getByRole('banner').getByRole('link', { name: /^運営の画面/, includeHidden: true });
	const seen: string[] = [];
	for (const path of ['/nai-page', '/giin']) {
		expect((await page.goto(path))?.status(), path).toBe(404);
		await expect(link, path).toHaveAttribute('href', '/kanri');
		// 件数は、ほかのテストの通報で変わるので、そろえて比べる
		seen.push((await page.getByRole('banner').innerHTML()).replace(/\d+件|>\d+</g, 'N'));
	}
	expect(seen[0]).toBe(seen[1]);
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
