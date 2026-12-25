// Issue #159・#275 ログインと、はじめての方の登録の画面の並び、ロゴ、確認の枠の幅、2つの幅での見え方。いまの動きは e2e/login.spec.ts と e2e/shotai.spec.ts
import { expect, test, type Page } from '@playwright/test';
import { stubTurnstile } from './helpers';

const NEWCOMER = 'はじめての方も、このボタンから始めてください。登録には招待コードが要ります。';
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
const google = (page: Page) => page.getByRole('button', { name: 'Googleでログイン', exact: true });
const line = (page: Page) => page.getByRole('button', { name: 'LINEでログイン', exact: true });
const github = (page: Page) => page.getByRole('button', { name: 'GitHubでログイン', exact: true });
const yahoo = (page: Page) => page.getByRole('button', { name: 'Yahoo! JAPAN IDでログイン', exact: true });
/** 確認の枠を置く場所（フォームの中の最後の div。ボタンのあと） */
const widget = (page: Page) => page.locator('main form > div').last();

async function open(page: Page) {
	await page.goto('/login');
	await hydrated(page);
	await expect(google(page)).toBeEnabled();
}

test('#287 基準1：説明 → Google → LINE → Yahoo! → GitHub → 確認の枠 → 補足の順。見た目と読み上げの順がそろう', async ({ page }, info) => {
	await stubTurnstile(page);
	await open(page);
	const main = page.getByRole('main');
	const parts = [main.getByText(/読むだけなら、ログインもいりません/), google(page), line(page), yahoo(page), github(page), widget(page), main.getByText(NEWCOMER)];

	// 読み上げの順（文書の順）
	const handles = await Promise.all(parts.map((p) => p.elementHandle()));
	const positions = await main.evaluate((root, elements) => {
		const all = [...root.querySelectorAll('*')];
		return elements.map((e) => all.indexOf(e as Element));
	}, handles);
	expect(positions.every((p) => p >= 0)).toBe(true);
	expect([...positions].sort((a, b) => a - b)).toEqual(positions);

	// 見た目の順（上から）
	const tops = await Promise.all(parts.map(async (p) => (await p.boundingBox())?.y ?? -1));
	expect(tops.every((y) => y >= 0)).toBe(true);
	expect([...tops].sort((a, b) => a - b)).toEqual(tops);
	// ボタンは4つなので、PC は2列、スマホは1列（docs/spec/275.md）。ボタンの枠は、文と同じ幅
	const boxes = await Promise.all([main.getByRole('heading', { level: 1 }), main.locator('.providers'), main.locator('.notes')].map(async (l) => (await l.boundingBox())!));
	for (const b of boxes) expect([Math.round(b.x), Math.round(b.width)]).toEqual([Math.round(boxes[0].x), Math.round(boxes[0].width)]);
	// PC は、前の2列（1列 25rem ほど）より1行が長い
	if (info.project.name === 'pc') expect(boxes[0].width).toBeGreaterThan(600);
	// 説明は、文の切れ目で改行する（どの文も、行の頭から始まるか、前の文に続く。途中で折れない）
	const sentences = main.locator('h1 + p > span');
	await expect(sentences).toHaveText(['お使いのアカウントで入れます。', 'パスワードはいりません。', '読むだけなら、ログインもいりません。']);
	const one = (await sentences.first().boundingBox())!.height;
	for (const s of await sentences.all()) expect((await s.boundingBox())!.height).toBe(one);
});

test('基準2：ボタンの文字の左に、そのサービスのロゴ。ロゴは読み上げず、ボタンの名前は変わらない', async ({ page }) => {
	await stubTurnstile(page);
	await open(page);
	for (const button of [google(page), line(page), github(page)]) {
		const logo = button.locator('img');
		await expect(logo).toHaveCount(1);
		await expect(logo).toHaveAttribute('aria-hidden', 'true');
		await expect(logo).toHaveAttribute('alt', '');
		// 画像が読めている
		expect(await logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
		// 文字の左
		const logoBox = await logo.boundingBox();
		const textBox = await button.locator('span').boundingBox();
		expect(logoBox && textBox && logoBox.x + logoBox.width <= textBox.x).toBe(true);
	}
	// どちらのロゴか（画像は小さいので data URI に埋め込まれる。公式の色で見分ける）
	await expect(google(page).locator('img')).toHaveAttribute('src', /4285F4/i);
	await expect(line(page).locator('img')).toHaveAttribute('src', /06C755/i);
});

test('#287 基準2：3つ以上の形は、PC は2列、スマホは1列', async ({ page }, info) => {
	await stubTurnstile(page);
	await open(page);
	const list = page.locator('.providers');
	const boxes = await Promise.all((await list.locator('button').all()).map(async (b) => (await b.boundingBox())!));
	expect(boxes).toHaveLength(4);
	expect(new Set(boxes.map((b) => Math.round(b.x))).size).toBe(info.project.name === 'pc' ? 2 : 1);
	expect(new Set(boxes.map((b) => Math.round(b.y))).size).toBe(info.project.name === 'pc' ? 2 : 4);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('基準5：確認の枠は flexible で描き、枠とボタンの左右の端がそろう', async ({ page }) => {
	// 描くときの指定を記録する差し替え（本物の flexible と同じく、枠は置いた場所の幅いっぱいに広がる）
	await page.route(/^https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/, (route) =>
		route.fulfill({
			contentType: 'text/javascript',
			body: `window.turnstile = {
				render(el, opts) {
					window.__turnstileOptions = { size: opts.size };
					const frame = document.createElement('div');
					frame.style.width = '100%';
					frame.style.height = '65px';
					el.appendChild(frame);
					setTimeout(() => opts.callback && opts.callback('test-pass'));
					return 'stub';
				},
				reset() {},
				remove() {}
			};`
		})
	);
	await open(page);
	expect(await page.evaluate(() => (window as unknown as { __turnstileOptions?: { size?: string } }).__turnstileOptions)).toEqual({ size: 'flexible' });
	// 置き場所ではなく、描いた枠そのものを測る
	const frame = await widget(page).locator('div').first().boundingBox();
	// ボタンが3つ以上だと、PC は2列なので、ボタンの並び全体の端と比べる
	const box = await page.locator('.providers').boundingBox();
	expect(frame && box).toBeTruthy();
	expect(Math.abs((frame?.x ?? 0) - (box?.x ?? 0))).toBeLessThanOrEqual(1);
	expect(Math.abs((frame?.x ?? 0) + (frame?.width ?? 0) - ((box?.x ?? 0) + (box?.width ?? 0)))).toBeLessThanOrEqual(1);
});

test('#275 基準1・6・7：最初の画面にコードと同意の欄がなく、招待コードが要ることだけが書いてあり、操作が送らずに見える。QRコードの案内は PC だけ', async ({ page }, info) => {
	await stubTurnstile(page);
	await open(page);
	const main = page.getByRole('main');
	await expect(main.getByRole('textbox')).toHaveCount(0);
	await expect(main.getByRole('checkbox')).toHaveCount(0);
	await expect(main.getByText(NEWCOMER, { exact: true })).toBeVisible();
	expect(await main.innerHTML()).not.toContain('お約束');
	const { height, width } = page.viewportSize()!;
	for (const button of [google(page), line(page), yahoo(page), github(page)]) {
		const b = (await button.boundingBox())!;
		// スマホの下のタブにも隠れない
		expect(b.y + b.height).toBeLessThanOrEqual(height - 64);
		expect(b.height).toBeGreaterThanOrEqual(44);
	}
	await expect(main.getByText('パソコンのLINEは、QRコードログインが簡単です。')).toBeVisible({ visible: info.project.name === 'pc' });
	// スマホでは、出さない案内の分のすき間も残さない
	const notes = main.locator('.notes');
	const rest = await notes.evaluate((el) => el.getBoundingClientRect().bottom - Math.max(...[...el.querySelectorAll('span')].filter((s) => s.getClientRects().length).map((s) => s.closest('p')!.getBoundingClientRect().bottom)));
	expect(rest).toBeLessThanOrEqual(1);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
	// キーボードだけで、順に着く
	await google(page).focus();
	await page.keyboard.press('Tab');
	await expect(line(page)).toBeFocused();
});

test('#275 基準2・3・6：登録の画面は、使った提供元のボタンだけが出て、説明 → コード → 同意 → ボタンの順に着く', async ({ page }) => {
	await stubTurnstile(page);
	for (const [p, name] of [['google', 'Google'], ['line', 'LINE']]) {
		await page.goto(`/touroku?p=${p}&next=%2Fkadai`);
		await hydrated(page);
		const main = page.getByRole('main');
		const submit = main.getByRole('button', { name: `${name}で登録する`, exact: true });
		await expect(submit).toBeEnabled();
		await expect(main.getByRole('button')).toHaveCount(1);
		await expect(main).toContainText(`この${name}アカウントは、まだ登録されていません。`);
		const field = main.getByLabel('招待コード', { exact: true });
		await expect(field).toHaveValue('');
		await field.focus();
		// 3つの文書を読むリンク → 2つのチェック（Issue #291）
		for (const name of ['β版のお約束', '利用規約', 'プライバシーポリシー']) {
			await page.keyboard.press('Tab');
			await expect(main.getByRole('link', { name, exact: true })).toBeFocused();
		}
		for (const name of ['β版のお約束と利用規約、プライバシーポリシーに同意します', '票と立場の記録を集め、プライバシーポリシーの目的に使うことに同意します']) {
			await page.keyboard.press('Tab');
			await expect(main.getByRole('checkbox', { name })).toBeFocused();
			await expect(main.getByRole('checkbox', { name })).not.toBeChecked();
		}
		await page.keyboard.press('Tab');
		await expect(submit).toBeFocused();
		const [heading, input, button] = await Promise.all([main.getByRole('heading', { level: 1 }), field, submit].map(async (l) => (await l.boundingBox())!));
		// ログインの画面と同じ1列で、同じ幅（Issue #287）
		expect(heading.y + heading.height).toBeLessThanOrEqual(input.y);
		for (const b of [input, button]) expect([Math.round(b.x), Math.round(b.width)]).toEqual([Math.round(heading.x), Math.round(heading.width)]);
		expect(button.y + button.height).toBeLessThanOrEqual(page.viewportSize()!.height - 64);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
		await expect(main.getByRole('link', { name: '登録せずに読む' })).toHaveAttribute('href', '/');
		await expect(main.getByRole('link', { name: '別の方法でログインする' })).toHaveAttribute('href', '/login?next=%2Fkadai');
	}
});

test('#339 基準1・2：前回使ったボタンに「前回使用」が出る。違う方法で登録の画面に来ると、前回の方法を知らせる。どちらも、はみ出さない', async ({ page, context }) => {
	await stubTurnstile(page);
	await context.addCookies([{ name: 'last_login', value: 'google', url: 'http://localhost:4173', httpOnly: true, sameSite: 'Lax' }]);
	await open(page);
	await expect(google(page).getByText('前回使用', { exact: true })).toBeVisible();
	await expect(google(page)).toHaveAccessibleDescription(/^前回使用 次回も同じボタン/);
	await expect(page.getByText('前回使用', { exact: true })).toHaveCount(1);
	const [button, other] = [(await google(page).boundingBox())!, (await line(page).boundingBox())!];
	expect(Math.abs(button.height - other.height)).toBeLessThanOrEqual(1);
	const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
	expect(await fits()).toBe(true);

	await page.goto('/touroku?p=github&next=%2Fkadai');
	const main = page.getByRole('main');
	await expect(main.getByText('このブラウザでは、前回Googleでログインしています。')).toBeVisible();
	await expect(main.getByRole('button', { name: 'GitHubで登録する' })).toBeVisible();
	expect(await fits()).toBe(true);
	await main.getByRole('link', { name: 'Googleでログインする' }).click();
	await page.waitForURL((u) => u.pathname + u.search === '/login?next=%2Fkadai');
	await expect(google(page).getByText('前回使用', { exact: true })).toBeVisible();
});
