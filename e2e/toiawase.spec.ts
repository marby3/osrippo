// Issue #231 基準4：問い合わせの窓口（設計書 docs/spec/231-b.md の A〜H）。件名・本文・上限の数は src/lib/server/contact.test.ts。
// 送信は、手元の wrangler のまねの送り先に入る（外へは送らない）。x-test-mail: fail で、送れなかったときにする
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { loginAs, ORIGIN, stubTurnstile } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
test.use({ actionTimeout: 15_000 });

const ADDRESS = 'contact@os-rippo.jp';
/** 画面のテストのサーバーの CONTACT_TO（scripts/preview-test.ts） */
const TO = 'test-atesaki@example.test';
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
async function visitor(browser: Browser, w: string, headers: Record<string, string> = {}): Promise<Page> {
	// 回線ごとの上限に当たらないよう、流すたび、ワーカーごとに別の回線にする
	const octet = () => 1 + Math.floor(Math.random() * 250);
	const ip = `10.${w === 'sp' ? 190 : 191}.${octet()}.${octet()}`;
	const context = await browser.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { 'x-test-ip': ip, ...headers } });
	contexts.push(context);
	const page = await context.newPage();
	await stubTurnstile(page);
	return page;
}
const good = { kind: 'toiawase', email: 'hito@example.com', target: '', body: '窓口の画面のテストです', 'cf-turnstile-response': 'test-pass' };
const send = (page: Page, form: Record<string, string>) => page.request.post('/toiawase', { form: { ...good, ...form }, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });

test('基準4：ログインなし・国外から、フッターのリンクで開いて削除依頼を送れる。宛先は画面にもページのデータにも出ない', async ({ browser }, info) => {
	const page = await visitor(browser, info.project.name, { 'x-test-country': 'US' });
	await page.goto('/');
	await page.getByRole('contentinfo').getByRole('link', { name: 'お問い合わせ・削除依頼' }).click();
	await expect(page).toHaveURL(/\/toiawase$/);
	await hydrated(page);
	await page.getByRole('radio', { name: '削除依頼' }).check();
	await page.getByLabel('メールアドレス').fill('hito@example.com');
	await page.getByLabel('対象のページ').fill('https://os-rippo.jp/kadai/1');
	await page.getByLabel('内容').fill('わたしの名前が書かれています。\n消してください。');
	await page.getByRole('button', { name: '送る' }).click();
	await expect(page.getByRole('status')).toContainText('受け付けました');
	await expect(page.getByRole('button', { name: '送る' })).toHaveCount(0);
	for (const url of ['/toiawase', '/toiawase/__data.json', '/']) expect(await (await page.request.get(url)).text(), url).not.toContain(TO);
	expect(await (await send(page, {})).text()).not.toContain(TO);
});

test('基準4：送れなかったときは受け付けたと言わず、メールの宛先を案内する。入力は残る', async ({ browser }, info) => {
	const page = await visitor(browser, info.project.name, { 'x-test-mail': 'fail' });
	await page.goto('/toiawase?shurui=igi');
	await hydrated(page);
	await expect(page.getByRole('radio', { name: '運営の対応への異議' })).toBeChecked();
	await page.getByLabel('メールアドレス').fill('hito@example.com');
	await page.getByLabel('内容').fill('残ってほしい文');
	await page.getByRole('button', { name: '送る' }).click();
	await expect(page.getByRole('alert')).toContainText('送れませんでした');
	await expect(page.getByRole('alert')).toContainText(ADDRESS);
	await expect(page.getByText('受け付けました')).toHaveCount(0);
	await expect(page.getByLabel('内容')).toHaveValue('残ってほしい文');
	const res = await send(page, {});
	expect(res.status()).toBe(503);
	const html = await res.text();
	expect(html).not.toContain('受け付けました');
	expect(html).not.toContain(TO);
});

test('基準4：ログインしていると、表示名を添えることを先に知らせる。「退会と個人データ」では、ログインしていない人にログインをすすめる', async ({ browser }, info) => {
	const page = await visitor(browser, info.project.name);
	await page.goto('/toiawase?shurui=taikai');
	await hydrated(page);
	await expect(page.getByText('ログインしてから送ると')).toBeVisible();
	const name = `mado${info.project.name}${Date.now() % 1e7}`;
	await loginAs(page, name);
	await page.goto('/toiawase?shurui=taikai');
	await expect(page.getByText(`あなたの表示名（${name}）を添えて送ります`)).toBeVisible();
	await expect(page.getByText('ログインしてから送ると')).toHaveCount(0);
});

test('基準4：運営の記録から、異議と削除依頼の窓口へ行ける', async ({ browser }, info) => {
	const page = await visitor(browser, info.project.name);
	await page.goto('/unei');
	await expect(page.getByRole('main').getByRole('link', { name: '異議を送る' })).toHaveAttribute('href', '/toiawase?shurui=igi');
	await page.getByRole('main').getByRole('link', { name: '削除を依頼する' }).click();
	await expect(page.getByRole('radio', { name: '削除依頼' })).toBeChecked();
});

test('信頼の境界：形の違う入力、Turnstile、回線ごとの上限、よそのサイトからの送信', async ({ browser }, info) => {
	const page = await visitor(browser, info.project.name);
	const bad: Record<string, string>[] = [{ kind: '' }, { kind: 'x' }, { email: '' }, { email: 'a@example.com\r\nBcc: b@example.com' }, { email: 'a@example.com,b@example.com' }, { kind: 'sakujo', target: '' }, { target: 'あ'.repeat(501) }, { body: '' }, { body: 'あ'.repeat(2001) }, { body: 'a\u0000b' }, { 'cf-turnstile-response': '' }, { 'cf-turnstile-response': 'ng' }];
	for (const form of bad) {
		const res = await send(page, form);
		expect(res.status(), JSON.stringify(form).slice(0, 80)).toBe(400);
		expect(await res.text()).not.toContain('受け付けました');
	}
	expect((await page.request.post('/toiawase', { form: good, headers: { origin: 'https://evil.example' }, maxRedirects: 0 })).status()).toBe(403);
	// 断った送信は数えない。5件まで通り、6件目から断る
	for (let i = 0; i < 5; i++) expect((await send(page, {})).status(), `${i + 1}件目`).toBe(200);
	const over = await send(page, { kind: 'sakujo', target: '/kadai/1' });
	expect(over.status()).toBe(429);
	expect(await over.text()).toContain(ADDRESS);

	const open = await page.goto('/toiawase?shurui=%3Cscript%3E');
	expect(open?.status()).toBe(200);
	await expect(page.locator('input[name="kind"]:checked')).toHaveCount(0);
});
