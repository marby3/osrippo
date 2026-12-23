// Issue #251：委員会が3つの形。D1 が別の3つ目のサーバー（4175番。scripts/preview-test.ts --committees）で見る。
// ほかの画面のテストは、本番の始まりと同じ、委員会が1つのサーバーのまま（1つの形は iinkai-hitotsu.spec.ts）
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { billPath, billRequest, billSupportRequest, issueWithSolutions, newUser, postIssue, proposeRequest, THREE_ORIGIN } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
test.use({ actionTimeout: 15_000, baseURL: THREE_ORIGIN });
test.beforeEach(() => test.setTimeout(300_000));

const RODO = '322AC0000000049';
const SEIJI = '323AC1000000194';
const stamp = () => Date.now() % 1e8;
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
const at = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}T09:00:00+09:00`;

function setup(browser: Browser, w: string, group: number) {
	let seq = 0;
	return async (now?: string) => {
		seq += 1;
		const ip = `10.${w === 'sp' ? 118 : 119}.${group}.${seq}`;
		const u = await newUser(browser, { name: `m${group}${w}${seq}-${stamp()}`, ip, days: 8, origin: THREE_ORIGIN });
		contexts.push(u.context);
		const setNow = (t: string) => u.context.setExtraHTTPHeaders({ 'x-test-ip': ip, 'x-test-now': t });
		if (now) await setNow(now);
		return { page: u.page, setNow };
	};
}

test('委員会のページと法律の一覧に、3つの委員会と対象の法律が出る。横にはみ出さない', async ({ page }) => {
	await page.goto('/iinkai');
	const list = page.getByRole('region', { name: '委員会と対象の法律' });
	for (const name of ['消費者保護委員会', 'はたらく・つくる委員会', '政治とお金委員会']) await expect(list.getByText(name, { exact: true })).toBeVisible();
	await expect(list.getByRole('link')).toHaveText(['不当景品類及び不当表示防止法', '特定商取引に関する法律', '消費者契約法', '労働基準法', '著作権法', '政治資金規正法']);
	await expect(list).toContainText('委員長と理事は、すべての委員会で共通です。');

	await page.goto('/hourei');
	await expect(page.getByRole('region', { name: /いま遊べる法律/ })).toContainText('政治とお金委員会');
	for (const path of ['/iinkai', '/hourei', '/houan', `/hourei/${RODO}`]) {
		await page.goto(path);
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
	}
	// 条の中の表と、まとめて削除された条
	await expect(page.getByRole('article', { name: '第39条', exact: true })).toContainText('｜六年以上｜十労働日');
	await expect(page.getByRole('article', { name: '第29条から第31条まで', exact: true })).toContainText('削除');
	await page.goto(`/if/hourei/${SEIJI}`);
	await expect(page.locator('[data-if-band]').first()).toBeVisible();
});

test('書く画面：法律が委員会で区切られ、新しい法律では委員会を選ぶ。一覧を委員会で絞り込める', async ({ browser }, info) => {
	const w = info.project.name;
	const person = setup(browser, w, 1);
	const { page } = await person();
	const label = `${w}${stamp()}`;
	const { ids } = await issueWithSolutions(page, `3つの委員会 ${label}`, [`解決策 ${label}`]);
	await page.goto(`/houan/kaku?kaiketsu=${ids[0]}`);
	await hydrated(page);
	await expect(page.getByText('制定（新しい法律）なら、どんなテーマでも出せます。')).toBeVisible();
	const law = page.getByLabel('対象の法令');
	expect(await law.locator('optgroup').evaluateAll((gs) => gs.map((g) => (g as HTMLOptGroupElement).label))).toEqual(['消費者保護委員会', 'はたらく・つくる委員会', '政治とお金委員会']);
	await law.selectOption({ label: '労働基準法' });
	await expect(page.getByText('この法案は、はたらく・つくる委員会で審議します。')).toBeVisible();
	// まとめて削除された条は選べない
	await expect(page.getByLabel('変える条', { exact: true }).locator('option')).toHaveText([/選んでください/, /第28条/, /第32条/, /第39条/, /第56条/]);

	await page.getByRole('radio', { name: '制定' }).check();
	const committee = page.getByLabel('審議する委員会');
	await expect(committee).toHaveValue('');
	const title = `お昼寝推進法 ${label}`;
	const enact = (picked: Record<string, string>) =>
		billRequest(page, '/houan/kaku', {
			kind: 'enact', title, newTitle: `昼寝${label}推進法`, 'op.0': 'add', 'num.0': '1', 'caption.0': '（目的）', 'body.0': 'この法律は、昼寝を広めることを目的とする。',
			affected: '眠い人', sideEffects: '仕事が遅れる', solution: ids[0], 'cf-turnstile-response': 'test-pass', ...picked
		});
	const refused = await enact({});
	expect(refused.status()).toBe(400);
	expect(await refused.text()).toContain('審議する委員会を選んでください。');
	const path = billPath(await enact({ committee: '3' }));
	await page.goto(path);
	await expect(page.getByRole('main').getByText('政治とお金委員会', { exact: true })).toBeVisible();

	await page.goto('/houan?tab=shitagaki');
	const nav = page.getByRole('navigation', { name: '委員会で絞り込む' });
	const row = page.getByRole('link', { name: title });
	await nav.getByRole('link', { name: 'はたらく・つくる委員会' }).click();
	await expect(page).toHaveURL(/tab=shitagaki&iinkai=2/);
	await expect(row).toHaveCount(0);
	await nav.getByRole('link', { name: '政治とお金委員会' }).click();
	await expect(row).toBeVisible();
	await expect(nav.getByRole('link', { name: '政治とお金委員会' })).toHaveAttribute('aria-current', 'page');
	expect((await page.request.get('/houan?iinkai=9')).status()).toBe(404);
});

test('労働基準法の改正：発議から採決まで通り、全体の定足数（10票）で可決すると、IF世界の法律が変わる', async ({ browser }, info) => {
	const w = info.project.name;
	const person = setup(browser, w, 2);
	// D1 が別なので、ほかのテストと年が重なってもよい。幅で分ける
	const year = w === 'sp' ? 2031 : 2032;
	const [before, month, after] = [`${year}-04`, `${year}-05`, `${year}-06`];
	const label = `${w}${stamp()}`;
	const a = await person(at(month, 5));
	const { ids } = await issueWithSolutions(a.page, `有休の課題 ${label}`, [`有休の解決策 ${label}`]);
	const num = w === 'sp' ? '28' : '56';
	const { revisionId } = (await (await a.page.request.get(`/houan/kaku/joubun?law=${RODO}`)).json()) as { revisionId: string };
	const body = `IF世界で書きかえた労働の条文 ${label}`;
	const path = billPath(
		await billRequest(a.page, '/houan/kaku', {
			kind: 'amend', title: `労働の法案 ${label}`, law: RODO, base: revisionId, 'op.0': 'amend', 'target.0': num, 'caption.0': '（見出し）', 'body.0': body,
			affected: '働く人', sideEffects: '会社の負担', solution: ids[0], 'cf-turnstile-response': 'test-pass'
		})
	);
	for (let i = 0; i < 3; i++) {
		const b = await person(at(month, 5));
		expect((await billSupportRequest(b.page, path, { op: 'add', rev: '1' })).status()).toBe(200);
	}
	const proposed = await proposeRequest(a.page, path);
	expect(proposed.status(), await proposed.text()).toBe(200);
	const id = path.replace('/houan/', '');
	for (let i = 0; i < 10; i++) {
		const v = await person(at(before, 10));
		await postIssue(v.page, { title: `前の月の課題 ${label} ${i}` });
		await v.setNow(at(month, 22));
		const res = await billRequest(v.page, `/saiketsu/${id}?/vote`, { choice: 'yes', 'cf-turnstile-response': 'test-pass' });
		expect(res.status(), await res.text()).toBe(200);
	}
	await a.setNow(at(after, 2));
	await a.page.goto(`/saiketsu/${id}/kekka`);
	await expect(a.page.getByRole('main')).toContainText('可決');
	await a.page.goto(`/if/hourei/${RODO}`);
	await expect(a.page.getByRole('article', { name: `第${num}条`, exact: true })).toContainText(body);
	await a.page.goto(`/hourei/${RODO}`);
	await expect(a.page.getByRole('main')).not.toContainText(body);
});
