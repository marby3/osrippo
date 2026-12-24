// Issue #289 基準2〜4・6：運営の画面への道と、対応が要るもののまとめ。件数の数え方は src/lib/db/staff-work.test.ts、並びは src/routes/kanri/page.test.ts
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { expectNoOverlap, newUser, ORIGIN, postIssue, reportRequest } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
test.use({ actionTimeout: 15_000 });

const stamp = () => Date.now() % 1e8;
const menuLink = (page: Page) => page.getByRole('banner').getByRole('link', { name: /^運営の画面/ });
/** ヘッダーの件数（なければ 0） */
const countOf = async (page: Page) => Number(/(\d+)件/.exec((await menuLink(page).getAttribute('aria-label')) ?? '')?.[1] ?? 0);

function people(browser: Browser, w: string, group: number) {
	const tag = `${w}${stamp()}`;
	let n = 0;
	return {
		tag,
		person: async (name: string, role?: 'moderator' | 'operator') => {
			const u = await newUser(browser, { name: `${name}-${tag}`, ip: `10.${w === 'sp' ? 186 : 187}.${group}.${++n}`, days: 8, role });
			contexts.push(u.context);
			return u.page;
		}
	};
}

test('基準2・6・7：運営と運営協力者には、どのページのヘッダーからも行ける。ほかの人には、リンクも、データの中の名前も出ない', async ({ browser }, info) => {
	const { person } = people(browser, info.project.name, 1);
	const [op, mod, plain] = [await person('un', 'operator'), await person('ky', 'moderator'), await person('fu')];
	const guest = await browser.newContext({ baseURL: ORIGIN });
	contexts.push(guest);
	const stranger = await guest.newPage();
	for (const path of ['/', '/kadai', '/hourei', '/tsuchi', '/watashi', '/iinkai']) {
		for (const page of [op, mod]) {
			await page.goto(path);
			await expect(menuLink(page), path).toHaveAttribute('href', '/kanri');
		}
		for (const page of [plain, stranger]) {
			await page.goto(path);
			await expect(menuLink(page), path).toHaveCount(0);
			expect(await page.content(), path).not.toMatch(/kanri|運営の画面/);
		}
		expect(await (await plain.request.get(`${path === '/' ? '' : path}/__data.json`)).text(), path).not.toContain('kanri');
	}
	await op.goto('/kadai');
	// 上の帯は1行に収まり、横にはみ出さない
	for (const width of [390, 1024, 1200, 1280]) {
		await op.setViewportSize({ width, height: 800 });
		expect(await op.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), String(width)).toBeLessThanOrEqual(0);
		const box = (await menuLink(op).boundingBox())!;
		expect([box.width >= 44, box.height >= 44, box.y + box.height <= 66], String(width)).toEqual([true, true, true]);
	}
	await menuLink(op).click();
	await expect(op).toHaveURL(/\/kanri$/);
	await expect(op.getByRole('heading', { level: 1, name: '運営の画面' })).toBeVisible();
	expect((await plain.request.get('/kanri')).status()).toBe(404);
});

test('基準2〜4：対応が要るものの種類と件数が出て、押すとその場所へ移る。対応すると件数が減り、開き直すと折りたたみに移る', async ({ browser }, info) => {
	const { person, tag } = people(browser, info.project.name, 2);
	const author = await person('kaku');
	const title = `運営の画面の課題 ${tag}`;
	const id = await postIssue(author, { title });
	for (const n of [1, 2, 3]) expect((await reportRequest(await person(`ts${n}`), id, { reason: 'other', note: `https://example.com/${'a'.repeat(80)}` })).status()).toBe(200);
	const op = await person('un', 'operator');
	await op.setViewportSize({ width: 1280, height: 800 });
	await op.goto('/kanri');
	const [label, pill] = [await menuLink(op).locator('.kanri-label').boundingBox(), await menuLink(op).locator('.count').boundingBox()];
	expect(label!.x + label!.width).toBeLessThanOrEqual(pill!.x);
	await op.locator('body[data-hydrated]').waitFor({ state: 'attached' });
	expect(await countOf(op)).toBeGreaterThan(0);
	const summary = op.getByRole('region', { name: 'いま対応が要るもの' });
	await summary.getByRole('link', { name: /^通報を受けた課題 \d+件$/ }).click();
	await expect(op).toHaveURL(/#issues-heading$/);
	await expect(op.getByRole('heading', { name: '通報を受けた課題', exact: true })).toBeInViewport();
	// ふだんの作業へのリンクと、止めているアカウントの場所
	for (const [name, hash] of [['招待コード', 'invite-heading'], ['止めているアカウント', 'suspensions-heading']] as const) {
		await op.getByRole('navigation', { name: 'ふだんの作業' }).getByRole('link', { name: new RegExp(`^${name}`) }).click();
		await expect(op).toHaveURL(new RegExp(`#${hash}$`));
	}
	await expectNoOverlap(op, '運営の画面');

	const card = op.locator('article').filter({ hasText: title });
	await card.getByLabel('非表示にする理由').selectOption('spam');
	await card.getByLabel('非表示にするメモ').fill('宣伝のため');
	await card.getByRole('button', { name: '非表示にする' }).click();
	await expect(card.getByText('非表示', { exact: true })).toBeVisible();
	await op.goto('/kanri');
	await expect(op.locator('article').filter({ hasText: title })).toBeHidden();
	await op.getByText(/^対応が済んだもの、自分では対応できないもの/).click();
	await expect(op.locator('details article').filter({ hasText: title })).toBeVisible();
});
