// Issue #269：1つのアカウントに、ログイン方法を足す（設計書 docs/spec/269.md）。つながることと断ることは src/lib/server/auth.test.ts
import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { newUser, ORIGIN } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
let seq = 0;
async function person(browser: Browser, w: string) {
	const u = await newUser(browser, { name: `hoho-${w}-${Date.now() % 1e8}-${++seq}`, ip: `10.${w === 'sp' ? 196 : 197}.0.${seq}` });
	contexts.push(u.context);
	return u.page;
}

test('基準1：「わたしの記録」にログイン方法が並び、「足す」を押すと提供元の画面へ送られる。横にはみ出さない', async ({ browser }, info) => {
	const page = await person(browser, info.project.name);
	await page.goto('/watashi');
	const section = page.getByRole('region', { name: 'ログイン方法' });
	await expect(section.getByRole('listitem')).toHaveCount(4);
	for (const name of ['Google', 'LINE', 'GitHub', 'Yahoo! JAPAN ID']) {
		const button = section.getByRole('button', { name: `${name}を足す`, exact: true });
		await expect(button).toBeVisible();
		expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	}
	// ロゴ（Yahoo! JAPAN のアイコンはリポジトリにないので、置いてあるときだけ出る）。名前の頭はそろう
	for (const name of ['Google', 'LINE', 'GitHub']) {
		const logo = section.getByRole('listitem').filter({ hasText: name }).locator('img');
		await expect(logo).toBeVisible();
		expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
	}
	// 名前の頭：ロゴの枠の右端がそろう
	const edges = await section.locator('.logo').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().right)));
	expect(edges).toHaveLength(4);
	expect(new Set(edges).size).toBe(1);
	await expect(section.getByText('足した方法を外す機能は、まだありません。')).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

	const res = await page.request.post('/watashi?/tasu', { form: { provider: 'github' }, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
	expect(res.status()).toBe(303);
	const to = new URL(res.headers().location);
	expect(to.origin + to.pathname).toBe('https://github.com/login/oauth/authorize');
	expect(to.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/callback/github`);

	// ボタンを本当に押す。提供元には接続せず、リダイレクトの応答だけを見る
	await page.route('**/watashi?/tasu', async (route) => {
		const response = await route.fetch({ maxRedirects: 0 });
		await route.fulfill({ status: 200, contentType: 'text/plain', body: `${response.status()} ${new URL(response.headers().location).host}` });
	});
	await section.getByRole('button', { name: 'GitHubを足す', exact: true }).click();
	await expect(page.locator('body')).toHaveText('303 github.com');
});

test('信頼の境界：知らない提供元と、ログインしていない人は断る。URL を作っても「足しました」とは出ない。理由の値は画面に出ない', async ({ browser, request }, info) => {
	const page = await person(browser, info.project.name);
	const refused = await page.request.post('/watashi?/tasu', { form: { provider: 'evil' }, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
	expect(refused.status()).toBe(400);
	const guest = await request.post('/watashi?/tasu', { form: { provider: 'github' }, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
	expect(guest.status()).toBe(303);
	expect(guest.headers().location).toMatch(/^\/login\?next=/);

	await page.goto('/watashi?tashita=github');
	await expect(page.getByText('足しました')).toHaveCount(0);
	await page.goto('/watashi?error=himitsu-no-riyu');
	await expect(page.getByRole('alert')).toHaveText('ログイン方法を足せませんでした。もう一度お試しください。');
	await expect(page.getByText('himitsu-no-riyu')).toHaveCount(0);
	await page.goto('/watashi?error=account_already_linked_to_different_user');
	const alert = page.getByRole('alert');
	await expect(alert).toContainText('別のアカウントで使われています');
	// 開いてすぐ見える：見出しのすぐ下で、カードより上。読み上げもそこから始まる
	await expect(alert).toBeFocused();
	await expect(alert).toBeInViewport({ ratio: 1 });
	const y = async (l: typeof alert) => (await l.boundingBox())!.y;
	expect(await y(page.getByRole('heading', { level: 1 }))).toBeLessThan(await y(alert));
	expect(await y(alert)).toBeLessThan(await y(page.locator('[data-profile]')));
	expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
	// 名前を変えたら、URL に残っている前の結果は消える
	await page.locator('summary', { hasText: '名前を付ける' }).click();
	await expect(page.getByRole('textbox', { name: '名前を付ける' })).toBeVisible();
	await page.locator('form[action="?/name"]').evaluate((f: HTMLFormElement) => { f.noValidate = true; f.requestSubmit(); });
	await expect(page.getByText('別のアカウントで使われています')).toHaveCount(0);
	// Better Auth の「つなぐ」の道は、外から呼べない
	expect((await page.request.post('/api/auth/link-social', { data: { provider: 'github' }, headers: { origin: ORIGIN } })).status()).toBe(404);
	expect((await page.request.post('/api/auth/unlink-account', { data: { providerId: 'github' }, headers: { origin: ORIGIN } })).status()).toBe(404);
});
