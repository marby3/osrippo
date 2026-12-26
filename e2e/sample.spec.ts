// Issue #295：サンプルの課題・法案・採決と、いまの期間にすること
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { billSupportRequest, createAmendBill, issueWithSolutions, newUser, postIssue, proposeRequest } from './helpers';

/** 課題も法案もないサーバー（e2e/chumoku.spec.ts と同じ） */
const EMPTY = 'http://localhost:4174';
const SAMPLES = ['/kadai/sample', '/houan/sample', '/saiketsu/sample'];
const NOTICE = '書き方と見え方の例です。実際の投稿ではありません。';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
const open = async (browser: Browser, options: Parameters<Browser['newContext']>[0]) => {
	const context = await browser.newContext(options);
	contexts.push(context);
	return context.newPage();
};
const at = (day: string) => ({ extraHTTPHeaders: { 'x-test-now': `${day}T09:00:00+09:00` } });
const guide = (page: Page) => page.getByRole('region', { name: 'いまできること' });

test('基準1〜4・8：ログインなし・スクリプトなしで、3つのサンプルを順にたどれる。どれもサンプルと分かり、検索に載せない', async ({ browser }) => {
	const page = await open(browser, { javaScriptEnabled: false });
	await page.goto(SAMPLES[0]);
	for (const [i, path] of SAMPLES.entries()) {
		await expect(page).toHaveURL(new RegExp(`${path}$`));
		await expect(page).toHaveTitle(/サンプル/);
		await expect(page.getByRole('heading', { level: 1 })).toContainText('サンプル');
		await expect(page.getByRole('note')).toContainText(NOTICE);
		await expect(page.locator('meta[name="robots"][content="noindex"]')).toHaveCount(1);
		for (const name of ['わかる', '賛同する', '通報する']) await expect(page.getByRole('button', { name })).toHaveCount(0);
		if (path === '/houan/sample') {
			await expect(page.getByText('サンプル定期購入法').first()).toBeVisible();
			await expect(page.locator('del').first()).toContainText('−');
			await expect(page.locator('ins').first()).toContainText('＋');
		}
		if (i < 2) await page.getByRole('navigation', { name: 'サンプルの順番' }).getByRole('link').nth(i === 0 ? 0 : 1).click();
	}
});

test('基準7：採決のサンプルで投票を試せる。票は数えないと出て、書き込みの通信をしない。スクリプトなしでも試せる', async ({ browser }) => {
	for (const javaScriptEnabled of [true, false]) {
		const page = await open(browser, { javaScriptEnabled });
		const writes: string[] = [];
		page.on('request', (r) => r.method() !== 'GET' && writes.push(r.url()));
		await page.goto('/saiketsu/sample');
		if (javaScriptEnabled) await page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
		await page.getByRole('radio', { name: '賛成', exact: true }).check();
		await page.getByRole('button', { name: '投票を試す' }).click();
		await expect(page.getByRole('status')).toContainText('「賛成」を選びました。サンプルなので、票は数えません。');
		expect(writes).toEqual([]);
	}
});

test('基準5・6：中身がない一覧に入口がある。絞り込んだとき、探したときには出ない', async ({ browser }) => {
	const page = await open(browser, { baseURL: EMPTY });
	await page.goto('/kadai');
	await expect(page.locator('[data-sample-entry]')).toContainText('サンプル');
	await expect(page.locator('[data-sample-entry] a')).toHaveAttribute('href', '/kadai/sample');
	for (const path of ['/kadai?kaiketsu=ari', '/kadai?topic=current', `/kadai?q=${encodeURIComponent('定期購入')}`]) {
		await page.goto(path);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(page.locator('[data-sample-entry]')).toHaveCount(0);
	}
	await page.goto('/houan');
	await expect(page.locator('[data-sample-entry] a')).toHaveAttribute('href', '/houan/sample');
});

test('基準5：課題が5件以上になると、入口は自動で消える', async ({ browser }, info) => {
	const w = info.project.name === 'sp' ? 1 : 2;
	const u = await newUser(browser, { name: `sample-${w}-${Date.now()}`, ip: `10.95.${w}.1`, days: 30 });
	contexts.push(u.context);
	const v = await newUser(browser, { name: `sample2-${w}-${Date.now()}`, ip: `10.95.${w}.2`, days: 30 });
	contexts.push(v.context);
	for (const [i, p] of [u, u, u, v, v].entries()) await postIssue(p.page, { title: `入口が消える課題 ${w}-${i}-${Date.now()}` });
	await u.page.goto('/kadai');
	await expect(u.page.getByRole('table')).toBeVisible();
	await expect(u.page.locator('[data-sample-entry]')).toHaveCount(0);
	// サンプルのページは残る
	expect((await u.page.goto('/kadai/sample'))?.status()).toBe(200);
});

/** 前の形の灰色の枠 */
const OLD = /いまは.+の期間です/;

test('#365 基準4：ホームの「ほかにいまできること」は閉じた折りたたみ。割り当て法案のカードがあれば、その中に出る', async ({ browser }, info) => {
	const w = info.project.name === 'sp' ? 5 : 6;
	const more = (page: Page) => page.getByRole('main').locator('details').filter({ hasText: 'ほかにいまできること' });
	const now = at('2061-05-25').extraHTTPHeaders;
	const u = await newUser(browser, { name: `more-${w}-${Date.now()}`, ip: `10.95.${w}.1`, days: 30, now: now['x-test-now'] });
	contexts.push(u.context);
	const guest = await open(browser, at('2061-05-25'));
	for (const page of [guest, u.page]) {
		await page.goto('/');
		await expect(more(page)).toHaveCount(1);
		await expect(page.getByRole('main')).not.toContainText(OLD);
		await expect(more(page)).toHaveJSProperty('open', false);
		await more(page).getByText('ほかにいまできること').click();
		for (const [name, href] of [['課題を書く', '/kadai/kaku'], ['課題に「わかる」を押す・解決策を書く', '/kadai'], ['法案の下書きに賛同する', '/houan?tab=shitagaki']])
			await expect(more(page).getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
		await expect(more(page).getByText('いま発議した法案は、次の会期で審議します。')).toBeVisible();
	}
	const card = u.page.getByRole('region', { name: /^あなたの割り当て法案/ });
	await expect(more(u.page).and(card.locator('details'))).toHaveCount(1);
});

test('#365 基準5：課題と法案の一覧は、いまの時期を1行の帯で出す。法案の一覧の帯には、できること1つのリンクが付く', async ({ browser }, info) => {
	for (const [day, line, tab, link, href] of [
		['2061-05-03', 'いまは発議（5月14日まで）', '', '法案を書く', '/houan/kaku'],
		['2061-05-16', 'いまは質疑と修正（5月21日まで）', '', '下書きに賛同する', '/houan?tab=shitagaki'],
		['2061-05-16', 'いまは質疑と修正（5月21日まで）', '?tab=shitagaki', '法案に質問する', '/houan'],
		['2061-05-25', 'いまは採決（5月31日まで）', '', '法案の下書きに賛同する', '/houan?tab=shitagaki'],
		['2061-05-25', 'いまは採決（5月31日まで）', '?tab=shitagaki', '割り当て法案に投票する', '/saiketsu']
	]) {
		const page = await open(browser, { ...at(day), viewport: info.project.use.viewport });
		for (const path of ['/kadai', `/houan${tab}`]) {
			await page.goto(path);
			await expect(guide(page), `${day} ${path}`).toContainText(line);
			await expect(page.getByRole('main')).not.toContainText(OLD);
			// リンクは押せる高さ（44px）で、折り返さない
			expect((await guide(page).boundingBox())!.height, `${day} ${path}`).toBeLessThanOrEqual(48);
		}
		await expect(guide(page).getByRole('link')).toHaveCount(1);
		await expect(guide(page).getByRole('link', { name: link, exact: true })).toHaveAttribute('href', href);
		await page.goto('/kadai');
		await expect(guide(page).getByRole('link')).toHaveCount(0);
	}
});

test('基準10：採決のタブは、期間外ならログインなしで見られる。採決の期間はログインが要る', async ({ browser }) => {
	const before = await open(browser, at('2061-05-03'));
	await before.goto('/saiketsu');
	await expect(before).toHaveURL(/\/saiketsu$/);
	await expect(before.getByText('採決は5月22日（日）から始まります。')).toBeVisible();
	const during = await open(browser, at('2061-05-25'));
	await during.goto('/saiketsu');
	await expect(during).toHaveURL(/\/login\?next=/);
});

test('#365 基準6：採決の一覧と、質疑・修正案のタブには、いまの時期の枠も帯も出ない。質疑と修正案は、いつできるかだけを出す', async ({ browser }, info) => {
	test.setTimeout(120_000);
	const w = info.project.name === 'sp' ? 3 : 4;
	const month = w === 3 ? 3 : 7;
	const day = (d: number) => `2062-0${month}-${String(d).padStart(2, '0')}T09:00:00+09:00`;
	const label = `sample-${w}-${Date.now() % 1e8}`;
	const person = async (n: number) => {
		const u = await newUser(browser, { name: `p${n}-${label}`, ip: `10.95.${w}.${n}`, days: 8, now: day(3) });
		contexts.push(u.context);
		return u.page;
	};
	const author = await person(1);
	const { ids } = await issueWithSolutions(author, label, [`解決策 ${label}`]);
	const bill = await createAmendBill(author, `期間の法案 ${label}`, ids[0]);
	for (const n of [2, 3, 4]) expect((await billSupportRequest(await person(n), bill, { op: 'add', rev: '1' })).status()).toBe(200);
	expect((await proposeRequest(author, bill)).status()).toBe(200);

	const reader = await open(browser, {});
	const visit = async (d: number, tab: string) => {
		await reader.context().setExtraHTTPHeaders({ 'x-test-now': day(d) });
		await reader.goto(`${bill}/${tab}`);
		await expect(reader.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(guide(reader)).toHaveCount(0);
		await expect(reader.getByRole('main')).not.toContainText(OLD);
	};
	await visit(5, 'shitsugi');
	await expect(reader.getByText(`この法案に質疑を書けるのは、${month}月15日から${month}月21日までです。`)).toBeVisible();
	await visit(5, 'shusei');
	await expect(reader.getByText(`この法案に修正案を出せるのは、${month}月15日から${month}月21日までです。`)).toBeVisible();
	await visit(16, 'shitsugi');
	await visit(25, 'shitsugi');
	await expect(reader.getByText(`この法案の質疑の受け付けは、${month}月21日で終わりました。`)).toBeVisible();
	await visit(25, 'shusei');
	await expect(reader.getByText(`この法案の修正案の受け付けは、${month}月21日で終わりました。`)).toBeVisible();
	// 採決の一覧：期間外と、採決の期間（ログインした人）
	for (const [page, d] of [[reader, 5], [author, 25]] as const) {
		await page.context().setExtraHTTPHeaders({ 'x-test-now': day(d) });
		await page.goto('/saiketsu');
		await expect(page).toHaveURL(/\/saiketsu$/);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(guide(page)).toHaveCount(0);
		await expect(page.getByRole('main')).not.toContainText(OLD);
	}
});

test('基準13：文字の大きさ「特大」でも横にはみ出さない', async ({ browser }, info) => {
	const page = await open(browser, { baseURL: EMPTY, viewport: info.project.use.viewport });
	for (const path of [...SAMPLES, '/', '/kadai', '/houan']) {
		await page.goto(path);
		await page.addStyleTag({ content: ':root { font-size: 125% !important; }' });
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
	}
});
