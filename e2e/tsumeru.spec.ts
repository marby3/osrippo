// Issue #367：ホーム・課題・法案の画面を詰める（SpHome・PcHome・SpIssues・SpBills・PcBills・SpBillSummary・PcBillSummary・SpIssue・PcIssue・SpBillQA・PcBillQA）
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { billRequest, billSupportRequest, createAmendBill, issueWithSolutions, newUser, postIssue, proposeRequest } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
test.beforeEach(() => test.setTimeout(180_000));

/** スマホの1画面目の下の端。画面の高さ 844px から、下のタブの 60px を引く */
const FOLD = 784;
const sp = (w: string) => w === 'sp';
type Box = { x: number; y: number; width: number; height: number };
const box = async (target: Locator): Promise<Box> => (await target.boundingBox())!;
const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const middle = (b: Box) => b.y + b.height / 2;
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });

/** 基準ごと・幅ごとに別の年を使う（2979年まではほかのテストが使っている） */
const at = (w: string, n: number, day: number) => `${2980 + n * 2 + (sp(w) ? 0 : 1)}-05-${String(day).padStart(2, '0')}T09:00:00+09:00`;

/** 回線の番号を分けて人を作る */
function people(browser: Browser, w: string, n: number) {
	let seq = 0;
	const label = `${w}${n}-${Date.now() % 1e7}`;
	const person = async (day: number) => {
		const ip = `10.167.${n * 2 + (sp(w) ? 0 : 1)}.${++seq}`;
		const u = await newUser(browser, { name: `tm${seq}${label}`, ip, days: 8 });
		contexts.push(u.context);
		const setDay = (d: number) => u.context.setExtraHTTPHeaders({ 'x-test-ip': ip, 'x-test-now': at(w, n, d) });
		await setDay(day);
		return { page: u.page, setDay };
	};
	return { label, person };
}

/** 5月5日に発議した法案 */
async function proposed(browser: Browser, w: string, n: number) {
	const { label, person } = people(browser, w, n);
	const author = await person(5);
	const { ids } = await issueWithSolutions(author.page, label, [`解決策 ${label}`]);
	const path = await createAmendBill(author.page, `画面を詰める法案 ${label}`, ids[0]);
	for (let i = 0; i < 3; i++) expect((await billSupportRequest((await person(5)).page, path, { op: 'add', rev: '1' })).status()).toBe(200);
	expect((await proposeRequest(author.page, path)).status()).toBe(200);
	return { label, person, author, path };
}

const assignment = (page: Page) => page.getByRole('region', { name: /^あなたの割り当て法案/ });

/** 割り当て法案のカードの中の「ほかにいまできること」：閉じていて、開くとリンク3つと会期の説明が出る */
async function moreInCard(page: Page) {
	const more = page.getByRole('main').locator('details').filter({ hasText: 'ほかにいまできること' });
	await expect(more).toHaveCount(1);
	await expect(more.and(assignment(page).locator('details'))).toHaveCount(1);
	await expect(more).toHaveJSProperty('open', false);
	await more.getByText('ほかにいまできること').click();
	await expect(more.getByRole('link')).toHaveText(['課題を書く', '課題に「わかる」を押す・解決策を書く', '法案の下書きに賛同する']);
	await expect(more.getByText('いま発議した法案は、次の会期で審議します。')).toBeVisible();
}

test('基準1：スマホのホームは、割り当て法案のカードに主ボタンと閉じた「ほかにいまできること」が入り、1画面目に主ボタンと注目の課題の見出しが入る', async ({ browser }, info) => {
	const w = info.project.name;
	test.skip(!sp(w), 'スマホの案（SpHome）');
	const { person } = await proposed(browser, w, 1);
	const { page } = await person(22);
	await page.goto('/');
	await hydrated(page);
	expect(bottom(await box(assignment(page).getByRole('link', { name: '割り当て法案を見る', exact: true })))).toBeLessThanOrEqual(FOLD);
	expect(bottom(await box(page.getByRole('heading', { name: '注目の課題', exact: true })))).toBeLessThanOrEqual(FOLD);
	// 会期とカードの間、カードの中の余白は案のとおり
	await expect(assignment(page)).toHaveCSS('row-gap', '8px');
	await moreInCard(page);
});

test('基準2：PC のホームは、左の列に期間の枠がなく、右のカードに閉じた「ほかにいまできること」が入る', async ({ browser }, info) => {
	const w = info.project.name;
	test.skip(sp(w), 'PC の案（PcHome）');
	const { person } = await proposed(browser, w, 2);
	const { page } = await person(22);
	await page.goto('/');
	await hydrated(page);
	await expect(page.getByRole('region', { name: 'いまの時期' })).toHaveCount(0);
	await expect(page.getByRole('main')).not.toContainText(/いまは.+の期間です/);
	const session = await box(page.getByRole('region', { name: /^いまは/ }));
	expect((await box(assignment(page))).x).toBeGreaterThanOrEqual(right(session));
	await moreInCard(page);
});

test('基準3：スマホの課題の一覧は、絞り込みが横に送れる1行、並び順がその下の1行の小さい選択。1画面目に課題が4件以上入る', async ({ browser }, info) => {
	const w = info.project.name;
	test.skip(!sp(w), 'スマホの案（SpIssues）');
	const { label, person } = people(browser, w, 3);
	for (let i = 0; i < 2; i++) {
		const u = await person(5);
		for (let j = 0; j < 3; j++) await postIssue(u.page, { title: `契約書の字が小さい ${label}-${i}${j}` });
	}
	const { page } = await person(22);
	await page.goto(`/kadai?q=${encodeURIComponent(label)}`);
	await hydrated(page);
	const filters = page.getByRole('navigation', { name: '表示する課題', exact: true });
	const chips = await Promise.all((await filters.getByRole('link').all()).map(box));
	expect(chips).toHaveLength(4);
	for (const c of chips) expect(c.y).toBe(chips[0].y);
	// 入りきらない分は横に送って見る。ページそのものは横に動かない
	expect(right(chips[3])).toBeGreaterThan(page.viewportSize()!.width);
	await filters.getByRole('link', { name: '法案あり', exact: true }).scrollIntoViewIfNeeded();
	expect(right(await box(filters.getByRole('link', { name: '法案あり', exact: true })))).toBeLessThanOrEqual(page.viewportSize()!.width);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
	const sort = page.getByRole('combobox', { name: /並び/ });
	await expect(sort).toHaveCSS('font-size', '14px');
	expect((await box(sort)).y).toBeGreaterThanOrEqual(bottom(chips[0]));
	expect((await box(sort)).height).toBeGreaterThanOrEqual(44);
	const rows = page.getByRole('main').locator('tbody tr');
	await expect(rows).toHaveCount(6);
	expect(bottom(await box(rows.nth(3)))).toBeLessThanOrEqual(FOLD);
});

test('基準4：法案の一覧の「法案の書き方を見る」は、タブのすぐ下の右にある', async ({ page }, info) => {
	await page.goto('/houan');
	const link = await box(page.getByRole('link', { name: '法案の書き方を見る' }));
	const tabs = await box(page.getByRole('navigation', { name: '法案のタブ' }));
	expect(link.y).toBeGreaterThanOrEqual(bottom(tabs));
	expect(link.y - bottom(tabs)).toBeLessThanOrEqual(8);
	const edge = sp(info.project.name) ? page.viewportSize()!.width - 16 : right(tabs);
	expect(Math.abs(right(link) - edge)).toBeLessThanOrEqual(1);
	expect(bottom(link)).toBeLessThanOrEqual((await box(page.getByRole('region', { name: 'いまの時期' }))).y);
});

test('基準5：採決中の法案の「投票する」は主ボタン。スマホは全幅でいちばん上、PC は右の列の上', async ({ browser }, info) => {
	const w = info.project.name;
	const { person, path } = await proposed(browser, w, 5);
	const { page } = await person(22);
	await page.goto(path);
	await hydrated(page);
	const link = page.getByRole('main').getByRole('link', { name: '投票する', exact: true });
	await expect(link).toHaveCount(1);
	await expect(link).toHaveAttribute('href', path.replace('/houan/', '/saiketsu/'));
	const primary = await page.evaluate(() => {
		const probe = document.createElement('i');
		probe.style.background = 'var(--color-base)';
		document.body.append(probe);
		const color = getComputedStyle(probe).backgroundColor;
		probe.remove();
		return color;
	});
	await expect(link).toHaveCSS('background-color', primary);
	const b = await box(link);
	expect(b.height).toBe(52);
	const summary = await box(page.getByText('誰が困っているか', { exact: true }));
	if (sp(w)) {
		expect(b.width).toBe(page.viewportSize()!.width - 32);
		expect(bottom(b)).toBeLessThanOrEqual(summary.y);
	} else {
		const stages = await box(page.getByRole('heading', { name: 'いまの段階', exact: true }));
		expect(b.x).toBe(stages.x);
		expect(bottom(b)).toBeLessThanOrEqual(stages.y);
		// 左の列は、ボタンの高さから始まる
		expect(b.y).toBeLessThanOrEqual(summary.y);
	}
});

/** 左のリンクかボタンと、右の端の「通報する」が1行に並び、押すと、その行のすぐ下に欄が開く */
async function reportRow(card: Locator, left: Locator, name: string) {
	const report = card.getByLabel(name, { exact: true });
	await expect(report).toHaveText('通報する');
	const [l, r, c] = [await box(left), await box(report), await box(card)];
	expect(Math.abs(middle(l) - middle(r))).toBeLessThanOrEqual(2);
	expect(l.x).toBeLessThan(r.x);
	expect(right(c) - right(r)).toBeLessThanOrEqual(18);
	expect(r.height).toBeGreaterThanOrEqual(44);
	await report.click();
	const form = await box(card.getByRole('group').filter({ has: card.page().getByRole('radio') }).last());
	expect(form.y).toBeGreaterThanOrEqual(bottom(l));
	expect(form.y - bottom(l)).toBeLessThanOrEqual(24);
	return l;
}

test('基準6：解決策の「この解決策から法案を書く」と「通報する」が1行に並ぶ。読み上げの名前は「この解決策を通報する」', async ({ browser }, info) => {
	const w = info.project.name;
	const { label, person } = people(browser, w, 6);
	const writer = await person(5);
	const { issueId } = await issueWithSolutions(writer.page, label, [`解決策 ${label}`]);
	const { page } = await person(5);
	await page.goto(`/kadai/${issueId}`);
	await hydrated(page);
	const card = page.getByRole('article').filter({ hasText: `解決策 ${label}` });
	const support = await box(card.getByRole('button', { name: /わかる/ }));
	const row = await reportRow(card, card.getByRole('link', { name: 'この解決策から法案を書く', exact: true }), 'この解決策を通報する');
	expect(row.y).toBeGreaterThanOrEqual(bottom(support));
});

test('基準7：質疑のカードは「筋が通っている」「考えが変わった」が1行、その下の1行に「補足する」と「通報する」。読み上げの名前は「この質疑を通報する」', async ({ browser }, info) => {
	const w = info.project.name;
	const { label, person, author, path } = await proposed(browser, w, 7);
	const asker = await person(15);
	const passed = { 'cf-turnstile-response': 'test-pass' };
	const body = `詰めたカードの質疑 ${label}`;
	expect((await billRequest(asker.page, `${path}/shitsugi/kaku`, { body, ...passed })).status()).toBe(303);
	const { page } = await person(15);
	await page.goto(`${path}/shitsugi`);
	const card = page.getByRole('article').filter({ hasText: body });
	const question = (await card.getAttribute('id'))!.replace('shitsugi-', '');
	await author.setDay(15);
	expect((await billRequest(author.page, `${path}/shitsugi?/answer`, { question, body: `答弁 ${label}`, ...passed })).status()).toBe(200);
	expect((await billRequest(asker.page, `${path}/shitsugi?/supplement`, { question, body: `補足 ${label}`, ...passed })).status()).toBe(200);
	await page.reload();
	await hydrated(page);
	const [sound, changed] = [await box(card.getByRole('button', { name: '筋が通っている' })), await box(card.getByRole('button', { name: '考えが変わった' }))];
	expect(changed.y).toBe(sound.y);
	const row = await reportRow(card, card.getByRole('button', { name: '補足する', exact: true }), 'この質疑を通報する');
	expect(row.y).toBeGreaterThanOrEqual(bottom(sound));
	expect(row.y - bottom(sound)).toBeLessThanOrEqual(16);
});
