// Issue #364：ヘッダーの検索とメニュー、メニューの画面（/menu）
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { newUser, ORIGIN } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});

const LAW = '412AC0000000061';
const TABS = ['/', '/kadai', '/houan', '/saiketsu', '/hourei'];
/** メニューの画面の組（ログインした人） */
const YOU = ['あなた', [['わたしの記録', '/watashi'], ['通知（未読 0件）', '/tsuchi']]] as const;
const GROUPS = [
	['見る', [['データ', '/toukei'], ['委員会', '/iinkai'], ['検索', '/kensaku']]],
	['使い方', [['遊び方（5分）', '/asobikata'], ['法案の書き方', '/houan/kakikata']]],
	['きまり', [['β版のお約束', '/yakusoku'], ['利用規約', '/kiyaku'], ['プライバシーポリシー', '/privacy']]],
	['このサイト', [['お問い合わせ・削除依頼', '/toiawase'], ['更新履歴', '/koushin'], ['このサイトのプログラム（GitHub）', 'https://github.com/marby3/osrippo'], ['運営の記録', '/unei']]]
] as const;

let serial = 0;
/** 選挙の始まりのお知らせが届かない、月の初めに置く */
const NOW = '2478-05-04T09:00:00+09:00';
async function user(browser: Browser, w: string, role?: 'operator') {
	const ip = `10.${w === 'sp' ? 64 : 65}.36.${++serial}`;
	const name = `mg${w}${Date.now() % 1e8}${serial}`;
	const u = await newUser(browser, { name, ip, days: 8, role, now: NOW });
	contexts.push(u.context);
	return { ...u, name, ip };
}
const actions = (page: Page) => page.getByRole('banner').locator('.actions').getByRole('link');
const group = (page: Page, name: string) => page.getByRole('main').getByRole('region', { name, exact: true });
const rows = (page: Page, name: string) => group(page, name).getByRole('link').evaluateAll((els) => els.map((el) => [el.textContent!.trim(), el.getAttribute('href')]));

test('#364 基準1：スマホのヘッダーの右は、検索・通知・メニューの3つ。幅360px でもサイト名が切れない', async ({ browser }, info) => {
	test.skip(info.project.name !== 'sp', 'スマホのヘッダー');
	const { page } = await user(browser, 'sp');
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto('/');
	await expect(actions(page)).toHaveCount(3);
	for (const [i, [name, href]] of [['検索', '/kensaku'], ['通知（未読 0件）', '/tsuchi'], ['メニュー', '/menu']].entries()) {
		const link = actions(page).nth(i);
		await expect(link).toHaveAccessibleName(name);
		await expect(link).toHaveAttribute('href', href);
		await expect(link.locator('svg')).toHaveCount(1);
		const box = (await link.boundingBox())!;
		expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
	}
	const title = page.locator('[data-menu-title]');
	await expect(title).toHaveText('オープンソース立法府');
	expect(await title.evaluate((el) => [el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - innerWidth])).toEqual([0, 0]);
});

test('#364 基準2：PC のヘッダーは6つのタブと「わたしの記録」のままで、通知の左に検索が足される', async ({ browser }, info) => {
	test.skip(info.project.name !== 'pc', 'PC のヘッダー');
	const { page } = await user(browser, 'pc');
	await page.goto('/kadai');
	await expect(page.getByRole('navigation', { name: 'メニュー', exact: true }).getByRole('link')).toHaveText(['ホーム', '課題', '法案', '採決', '法律', 'データ']);
	expect(await actions(page).evaluateAll((els) => els.map((el) => el.getAttribute('href')))).toEqual(['/kensaku', '/tsuchi', '/watashi']);
	await expect(actions(page).first()).toHaveAccessibleName('検索');
	for (const width of [1024, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}`).toBeLessThanOrEqual(0);
	}
});

test('#364 基準3：/menu は組ごとのリンクの一覧とログアウト。JavaScript なしで動く', async ({ browser }, info) => {
	const u = await user(browser, info.project.name);
	const context = await browser.newContext({
		baseURL: ORIGIN,
		javaScriptEnabled: false,
		viewport: info.project.use.viewport,
		storageState: await u.context.storageState(),
		extraHTTPHeaders: { 'x-test-ip': u.ip, 'x-test-now': NOW }
	});
	contexts.push(context);
	const page = await context.newPage();
	await page.goto('/menu');
	await expect(page.getByRole('heading', { level: 1, name: 'メニュー', exact: true })).toHaveCount(1);
	await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([YOU, ...GROUPS].map(([name]) => name));
	for (const [name, links] of [YOU, ...GROUPS]) expect(await rows(page, name), name).toEqual(links);
	await page.getByRole('main').getByRole('button', { name: 'ログアウト', exact: true }).click();
	await expect(page).toHaveURL(`${ORIGIN}/`);
	await page.goto('/menu');
	await expect(group(page, 'あなた').getByRole('link')).toHaveText(['ログイン']);
});

test('#364 基準4：ログインしていない人の /menu は、「あなた」が「ログイン」1行で、ログアウトがない。ログインすると、もとのページに戻れる', async ({ page }, info) => {
	await page.goto('/menu');
	expect(await rows(page, 'あなた')).toEqual([['ログイン', '/login']]);
	for (const [name, links] of GROUPS) expect(await rows(page, name), name).toEqual(links);
	await expect(page.getByRole('button', { name: 'ログアウト' })).toHaveCount(0);
	if (info.project.name !== 'sp') return;
	// ヘッダーの「ログイン」がメニューの中へ移っても、開いていたページに戻る（Issue #348）
	await page.goto('/kensaku?q=契約');
	await page.getByRole('banner').getByRole('link', { name: 'メニュー', exact: true }).click();
	await group(page, 'あなた').getByRole('link', { name: 'ログイン' }).click();
	await expect(page.locator('input[name="next"]')).toHaveValue(`/kensaku?q=${encodeURIComponent('契約')}`);
});

test('#364 基準5：運営・議員の人は、スマホでは「運営の画面」「議員用」が /menu の「あなた」に出る。ヘッダーの印は PC だけ', async ({ browser }, info) => {
	const pc = info.project.name === 'pc';
	const { page: staff } = await user(browser, info.project.name, 'operator');
	const { page: legislator, name } = await user(browser, info.project.name);
	await staff.goto('/kanri');
	await staff.locator('body[data-hydrated]').waitFor({ state: 'attached' });
	const s = staff.getByRole('region', { name: '議員・有識者の認証' });
	await s.getByLabel('表示名').fill(name);
	await s.getByRole('group', { name: '種類' }).getByRole('radio', { name: '議員', exact: true }).check();
	await s.getByLabel('表示する名前').fill('試験 議員');
	await Promise.all([staff.waitForResponse((r) => r.request().method() === 'POST'), s.getByRole('button', { name: '認証を付ける' }).click()]);
	for (const [page, link, href] of [
		[staff, /^運営の画面/, '/kanri'],
		[legislator, '議員用', '/giin']
	] as const) {
		await page.goto(`/if/hourei/${LAW}`);
		const banner = page.getByRole('banner');
		await expect(banner.getByRole('link', { name: link, includeHidden: true })).toBeVisible({ visible: pc });
		await expect(banner.getByText('架空の法律です', { exact: true })).toBeVisible();
		if (pc) continue;
		await banner.getByRole('link', { name: 'メニュー', exact: true }).click();
		await group(page, 'あなた').getByRole('link', { name: link }).click();
		await expect(page).toHaveURL(ORIGIN + href);
	}
});

test('#364 基準6：ホームの検索の欄と「データを見る」、法律のページの「法令や課題を探す」がない。課題の一覧の「課題を探す」は残る', async ({ page }) => {
	await page.goto('/');
	const main = page.getByRole('main');
	await expect(main).toBeVisible();
	await expect(main.getByRole('searchbox')).toHaveCount(0);
	await expect(main.getByText('データを見る')).toHaveCount(0);
	await page.goto(`/hourei/${LAW}`);
	await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
	await expect(main.getByText('法令や課題を探す')).toHaveCount(0);
	await page.goto('/kadai');
	await expect(page.getByLabel('課題を探す')).toBeVisible();
});

test('#364 基準7：スマホの下のタブは5つのまま。/menu は noindex', async ({ page }, info) => {
	// ないページも noindex なので、開けることから確かめる
	expect((await page.goto('/menu'))?.status()).toBe(200);
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
	const tabs = page.getByRole('navigation', { name: 'メニュー', exact: true });
	await expect(tabs.getByRole('link')).toHaveCount(info.project.name === 'sp' ? 5 : 6);
	await expect(tabs.locator('[aria-current]')).toHaveCount(0);
});

test('#364 基準8：採決の一覧の下に「委員会」「データを見る」のリンクがない', async ({ browser }, info) => {
	const { page } = await user(browser, info.project.name);
	await page.goto('/saiketsu');
	const main = page.getByRole('main');
	await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
	await expect(main.locator('a[href="/iinkai"], a[href="/toukei"]')).toHaveCount(0);
});

test('#364 基準9：スマホで、どのタブの画面からでも、2回押せば（送らずに）データ・委員会・検索・遊び方・法案の書き方・お問い合わせに着く', async ({ browser }, info) => {
	test.skip(info.project.name !== 'sp', 'スマホの道');
	test.setTimeout(120_000);
	const { page } = await user(browser, 'sp');
	// 運営の人は「あなた」の行が増える。それでも、いちばん下の「お問い合わせ」まで見える
	const { page: staff } = await user(browser, 'sp', 'operator');
	await staff.goto('/menu');
	await expect(group(staff, 'あなた').getByRole('link')).toHaveCount(3);
	const last = (await staff.getByRole('main').getByRole('link', { name: 'お問い合わせ・削除依頼', exact: true }).boundingBox())!;
	expect(last.y + last.height).toBeLessThanOrEqual((await staff.getByRole('navigation', { name: 'メニュー', exact: true }).boundingBox())!.y);
	for (const from of TABS) {
		for (const [name, href] of [['データ', '/toukei'], ['委員会', '/iinkai'], ['検索', '/kensaku'], ['遊び方（5分）', '/asobikata'], ['法案の書き方', '/houan/kakikata'], ['お問い合わせ・削除依頼', '/toiawase']]) {
			await page.goto(from);
			await page.getByRole('banner').getByRole('link', { name: 'メニュー', exact: true }).click();
			await expect(page).toHaveURL(`${ORIGIN}/menu`);
			// スクリプトが動く前に押すとページごと読み直すので、CSS が当たってから測る
			await page.waitForLoadState();
			const row = page.getByRole('main').getByRole('link', { name, exact: true });
			const box = (await row.boundingBox())!;
			const tabs = (await page.getByRole('navigation', { name: 'メニュー', exact: true }).boundingBox())!;
			expect(await page.evaluate(() => scrollY)).toBe(0);
			expect(box.y + box.height, `${name}：下のタブに隠れない`).toBeLessThanOrEqual(tabs.y);
			await row.click();
			await expect(page, `${from} → ${name}`).toHaveURL(ORIGIN + href);
		}
	}
});

test('#364 信頼の境界：/menu の next がほかのサイトなら、「ログイン」の行き先に入れない', async ({ page }) => {
	await page.goto('/menu?next=https%3A%2F%2Fevil.example');
	expect(await rows(page, 'あなた')).toEqual([['ログイン', '/login']]);
});
