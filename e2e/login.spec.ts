// Issue #23 ログイン
import { expect, test, type Page } from '@playwright/test';
import { stubTurnstile } from './helpers';

// ログインの画面には Turnstile がある（Issue #25）。外部の api.js は読まず、通るトークンを入れる
test.beforeEach(({ page }) => stubTurnstile(page));

/**
 * 提供元までは行かない：ログインのフォームと同じ POST を、リダイレクトを追わずに送り、行き先を返す
 * （ブラウザで押すと 303 の先を追いかけて本物の提供元へ通信してしまい、page.route でも止められない）
 */
async function authorizeUrl(page: Page, button: string, action: string): Promise<URL> {
	await page.goto('/login');
	await expect(page.getByRole('button', { name: button })).toBeVisible();
	const res = await page.request.post(`/login?/${action}`, {
		form: { next: '/', 'cf-turnstile-response': 'test-pass' },
		// ブラウザのフォームと同じく HTML を求める（そうでないと SvelteKit は JSON で返す）
		headers: { origin: new URL(page.url()).origin, accept: 'text/html' },
		maxRedirects: 0
	});
	expect(res.status()).toBe(303);
	// 提供元から戻ったときに確かめる state の Cookie が、ブラウザに届く
	const cookies = res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie');
	expect(cookies.map((c) => c.value).join('\n')).toMatch(/better-auth\.state=/);
	return new URL(res.headers()['location']);
}

test('基準1：Google・LINE・GitHub・Yahoo! の認可の URL へ、client_id と戻り先付きで送られる', async ({ page }) => {
	const google = await authorizeUrl(page, 'Googleでログイン', 'google');
	expect(google.host).toBe('accounts.google.com');
	expect(google.searchParams.get('client_id')).toBe('test-google-client');
	expect(google.searchParams.get('redirect_uri')).toBe('http://localhost:4173/api/auth/callback/google');
	// 使わない権限（メール）は頼まない（Issue #230）
	expect(google.searchParams.get('scope')).toBe('openid profile');
	// 提供元の画面を毎回出す（Issue #346）
	expect(google.searchParams.get('prompt')).toBe('select_account');

	const line = await authorizeUrl(page, 'LINEでログイン', 'line');
	expect(line.host).toBe('access.line.me');
	expect(line.searchParams.get('client_id')).toBe('test-line-client');
	expect(line.searchParams.get('redirect_uri')).toBe('http://localhost:4173/api/auth/callback/line');
	expect(line.searchParams.get('scope')).toBe('openid');
	expect(line.searchParams.get('prompt')).toBe('consent');

	// GitHub には、何も頼まない（Issue #266）
	const github = await authorizeUrl(page, 'GitHubでログイン', 'github');
	expect(github.host).toBe('github.com');
	expect(github.searchParams.get('client_id')).toBe('test-github-client');
	expect(github.searchParams.get('redirect_uri')).toBe('http://localhost:4173/api/auth/callback/github');
	expect(github.searchParams.get('scope') ?? '').toBe('');
	expect(github.searchParams.get('prompt')).toBe('select_account');

	const yahoo = await authorizeUrl(page, 'Yahoo! JAPAN IDでログイン', 'yahoo');
	expect(yahoo.host).toBe('auth.login.yahoo.co.jp');
	expect(yahoo.searchParams.get('client_id')).toBe('test-yahoo-client');
	expect(yahoo.searchParams.get('redirect_uri')).toBe('http://localhost:4173/api/auth/callback/yahoo');
	expect(yahoo.searchParams.get('scope')).toBe('openid');
	expect(yahoo.searchParams.get('prompt')).toBe('select_account');
});

test('基準2：テスト用のログインで入ると表示名が出て、ログアウトするとログインに送られる', async ({ page }, info) => {
	const name = `watashi-${info.project.name}`;
	await page.goto(`/test-login?name=${name}`);
	await expect(page.getByText(`テスト用のログイン：${name}`)).toBeVisible();
	await page.goto('/watashi');
	await expect(page.getByText(name, { exact: true })).toBeVisible();

	// GET ではログアウトしない
	await page.request.get('/logout');
	await page.goto('/watashi');
	await expect(page.getByText(name, { exact: true })).toBeVisible();

	await page.getByRole('button', { name: 'ログアウト' }).click();
	await page.waitForURL('/');
	await page.goto('/watashi');
	await expect(page).toHaveURL('/login?next=%2Fwatashi');
});

test('基準3：TEST_LOGIN のないサーバーでは 404、name が不正なら 400', async ({ browser, request }) => {
	// TEST_LOGIN を渡していない2つ目のサーバー（Cookie のない新しいコンテキスト）
	const context = await browser.newContext({ baseURL: 'http://localhost:4174' });
	expect((await context.request.get('/test-login?name=a')).status()).toBe(404);
	await context.close();

	for (const name of ['', 'a b', 'a@b', '../x', 'x'.repeat(33)]) {
		expect((await request.get(`/test-login?name=${encodeURIComponent(name)}`)).status(), name).toBe(400);
	}
});

test('基準4：ログインしたあとの戻り先に外のサイトを渡しても、外へは送らない', async ({ page }, info) => {
	await page.goto(`/test-login?name=next-${info.project.name}`);
	for (const next of ['//evil.example', '/\\evil.example', 'https://evil.example', '/\n/evil.example', '/.//evil.example']) {
		await page.goto(`/login?next=${encodeURIComponent(next)}`);
		expect(new URL(page.url()).origin, next).toBe('http://localhost:4173');
		expect(new URL(page.url()).pathname, next).toBe('/');
	}
	await page.goto(`/login?next=${encodeURIComponent('/watashi')}`);
	await expect(page).toHaveURL('/watashi');
});

test('Better Auth の経路は、提供元から戻るところ以外は外から呼べない（表示名を勝手に変えられない）', async ({ page }, info) => {
	const name = `guard-${info.project.name}`;
	await page.goto(`/test-login?name=${name}`);
	const origin = new URL(page.url()).origin;
	const post = (path: string, data: object) =>
		page.request.post(path, { data, headers: { origin }, maxRedirects: 0 });

	expect((await post('/api/auth/update-user', { name: '運営', image: 'https://evil.example/a.png' })).status()).toBe(404);
	expect((await post('/api/auth/sign-in/social', { provider: 'google', callbackURL: 'https://evil.example' })).status()).toBe(404);
	await page.goto('/watashi');
	await expect(page.getByText(name, { exact: true })).toBeVisible();
});

test('信頼の境界（Issue #25）：テスト用のログインの days が 0〜365 の整数でなければ 400', async ({ request }) => {
	for (const days of ['-1', '366', '1.5', 'abc', '01', '']) {
		expect((await request.get(`/test-login?name=days-check&days=${days}`)).status(), days).toBe(400);
	}
	expect((await request.get('/test-login?name=days-check&days=365')).status()).toBe(200);
});

test('#230 基準2：ログインの画面に、次回も同じボタンで入るよう書いてある', async ({ page }, info) => {
	await page.goto('/login');
	// ボタンの下に置き（Issue #275 の下書き）、読み上げではボタンの説明として読む
	await expect(page.getByText(/^次回も同じボタンを使ってください。ほかのボタンは、「わたしの記録」で足すまで、別のアカウントになります。/)).toBeVisible();
	const same = '次回も同じボタンを使ってください。ほかのボタンは、「わたしの記録」で足すまで、別のアカウントになります。';
	await expect(page.getByRole('button', { name: 'Googleでログイン' })).toHaveAccessibleDescription(same);
	// QRコードの案内は、PC の LINE のボタンの説明だけに入る
	await expect(page.getByRole('button', { name: 'LINEでログイン' })).toHaveAccessibleDescription(info.project.name === 'pc' ? /^次回も.*QRコードログインが簡単です。$/ : same);
	await expect(page.getByText('新しい登録を止めています')).toHaveCount(0);
});

test('#230 基準3：LINE を隠し、登録を止めたサーバーでは、LINE の文字もボタンも登録の欄も出ず、LINE の送信は断る', async ({ browser }) => {
	// 2つ目のサーバー（scripts/preview-test.ts が LINE_LOGIN=0、SIGNUP_CLOSED=1 で起動する）
	const origin = 'http://localhost:4174';
	const context = await browser.newContext({ baseURL: origin });
	const page = await context.newPage();
	await stubTurnstile(page);
	await page.goto('/login');
	const main = page.getByRole('main');
	await expect(page.getByText('いま、新しい登録を止めています。すでにアカウントのある方は、いままでどおりログインできます。')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Googleでログイン' })).toBeVisible();
	const html = await main.innerHTML();
	for (const word of ['LINE', 'GitHub', 'Yahoo', '招待コード', '同意します', '次回も同じボタン']) expect(html.includes(word), word).toBe(false);

	const post = (action: string) =>
		page.request.post(`/login?/${action}`, { form: { next: '/', 'cf-turnstile-response': 'test-pass' }, headers: { origin, accept: 'text/html' }, maxRedirects: 0 });
	const refused = await post('line');
	expect(refused.status()).toBe(403);
	expect(await refused.text()).toContain('いま、LINEではログインできません。');
	const github = await post('github');
	expect(github.status()).toBe(403);
	expect(await github.text()).toContain('いま、GitHubではログインできません。');

	// 登録を断られて戻ったときの理由
	await page.goto('/login?p=google&error=signup_closed');
	await expect(page.getByRole('alert')).toHaveText('新しい登録を止めているため、登録できませんでした。');

	// 登録の画面にも、登録の操作を出さない。送っても断る（Issue #275 基準4）
	await page.goto('/touroku?p=google');
	await expect(main).toContainText('いま、新しい登録を止めています。');
	await expect(main.getByRole('button')).toHaveCount(0);
	await expect(main.getByRole('textbox')).toHaveCount(0);
	const sent = await page.request.post('/touroku?p=google', { form: { agree: 'beta-6', records: 'beta-6', invite: 'ABCDEFGHJKLM', 'cf-turnstile-response': 'test-pass' }, headers: { origin, accept: 'text/html' }, maxRedirects: 0 });
	expect(sent.status()).toBe(403);
	// LINE を隠しているので、LINE の登録の画面はない
	await page.goto('/touroku?p=line');
	await expect(page).toHaveURL('/login');
	await context.close();
});
