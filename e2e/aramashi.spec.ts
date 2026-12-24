// Issue #256：法律のあらましと疑問（設計書 docs/spec/256.md）。文の中身と、古くなったときの決まりは単体のテスト
import { expect, test, type Page } from '@playwright/test';
import { THREE_ORIGIN } from './helpers';

const TOKUSHO = '/hourei/351AC0000000057';
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
const guide = (page: Page) => page.getByRole('region', { name: 'あらまし', exact: true });
/** 疑問の一覧はたたんであるので、先に開く */
const openList = (page: Page) => guide(page).getByText(/^疑問から探す（\d+つ）$/).click();
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const top = (page: Page, id: string) => page.locator(`[id="${id}"]`).evaluate((e) => Math.round(e.getBoundingClientRect().top));

test('あらましは初めから見え、疑問を押すと答えと条へのリンクが開く。リンクで条へ移り、戻れる。横にはみ出さない', async ({ page }) => {
	await page.goto(TOKUSHO);
	await hydrated(page);
	await expect(guide(page)).toContainText('取引を公正にし');
	await expect(guide(page)).toContainText('ここに書いていない例外もあります。');
	const link = guide(page).getByRole('link', { name: /^第3条（訪問販売における氏名等の明示）$/ });
	await expect(link).toBeHidden();
	await openList(page);
	await guide(page).getByText('訪問販売で、売る側は何をする？').click();
	await expect(link).toBeVisible();
	expect(await overflow(page)).toBeLessThanOrEqual(0);

	// 下に固定したタブに隠れない所へ置いてから測る（押すときに画面が動かないように）
	await link.evaluate((e) => e.scrollIntoView({ block: 'center' }));
	const linkTop = () => link.evaluate((e) => Math.round(e.getBoundingClientRect().top));
	const before = await linkTop();
	await link.click();
	await expect(page).toHaveURL(/#jo-3$/);
	await expect.poll(() => top(page, 'jo-3')).toBeLessThan(120);
	await page.goBack();
	await expect(page).not.toHaveURL(/#/);
	// 開いた形のまま、押したリンクが元の高さに戻る
	await expect(link).toBeInViewport();
	await expect.poll(async () => Math.abs((await linkTop()) - before)).toBeLessThanOrEqual(2);
});

test('別のページへ移って「戻る」と、開いた形のまま、同じ位置に戻る', async ({ page }) => {
	await page.goto(TOKUSHO);
	await hydrated(page);
	await openList(page);
	await guide(page).getByText('訪問販売で、売る側は何をする？').click();
	const link = guide(page).getByRole('link', { name: /^第3条/ });
	await link.evaluate((e) => e.scrollIntoView({ block: 'center' }));
	const top = () => link.evaluate((e) => Math.round(e.getBoundingClientRect().top));
	const before = await top();
	// 画面が動かないように、いま見えていないリンクは押さずに移る
	await page.evaluate(() => document.querySelector<HTMLAnchorElement>('header a[href="/kadai"]')!.click());
	await expect(page).toHaveURL(/\/kadai$/);
	await page.goBack();
	await expect(link).toBeVisible();
	await expect(guide(page).getByRole('link', { name: '第三章　連鎖販売取引' })).toBeHidden();
	await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(2);
});

test('閉じた形は、スマホの画面1つに十分おさまる。疑問の数が見出しに出る', async ({ page }) => {
	await page.goto(TOKUSHO);
	await expect(guide(page).getByText('疑問から探す（8つ）')).toBeVisible();
	await expect(guide(page).getByText('訪問販売で、売る側は何をする？')).toBeHidden();
	// 6本でいちばん長い法律。スマホの画面は高さ844px
	expect((await guide(page).boundingBox())!.height).toBeLessThanOrEqual(720);
});

test('置き場所：スマホは目次と条の上、PC は目次の右で条と同じ列。印刷には出ない', async ({ page }, info) => {
	await page.goto(TOKUSHO);
	const box = async (l: ReturnType<Page['locator']>) => (await l.boundingBox())!;
	const [g, article] = [await box(guide(page)), await box(page.locator('[id="jo-1"]'))];
	expect(g.y + g.height).toBeLessThanOrEqual(article.y);
	if (info.project.name === 'pc') {
		const toc = await box(page.getByRole('navigation', { name: '目次' }));
		expect(toc.x + toc.width).toBeLessThanOrEqual(g.x);
		expect(Math.abs(g.x - article.x)).toBeLessThanOrEqual(1);
		expect(Math.abs(toc.y - g.y)).toBeLessThan(100);
	} else expect(g.y + g.height).toBeLessThanOrEqual((await box(page.getByRole('button', { name: '目次から探す' }))).y);
	await page.emulateMedia({ media: 'print' });
	await expect(guide(page)).toBeHidden();
});

test('章ごとのあらましから章へ移れる。キーボードで開け閉めできる', async ({ page }) => {
	await page.goto(TOKUSHO);
	await hydrated(page);
	const chapter = guide(page).getByRole('link', { name: '第三章　連鎖販売取引' });
	await expect(chapter).toBeHidden();
	const summary = guide(page).getByText('章ごとのあらまし');
	await summary.focus();
	await page.keyboard.press('Enter');
	await expect(chapter).toBeVisible();
	expect(await overflow(page)).toBeLessThanOrEqual(0);
	await page.keyboard.press('Enter');
	await expect(chapter).toBeHidden();
	await page.keyboard.press('Enter');
	await chapter.click();
	await expect(page).toHaveURL(/#jo-33$/);
	await expect.poll(() => top(page, 'jo-33')).toBeLessThan(120);
});

test('ページを開いてすぐ（条を描いている途中）に疑問を開いても、押した所が動かない', async ({ page }) => {
	await page.goto(TOKUSHO);
	const summary = guide(page).getByText('断った人を、もう一度誘える？');
	await openList(page);
	await summary.scrollIntoViewIfNeeded();
	await summary.click();
	const at = () => summary.evaluate((e) => Math.round(e.getBoundingClientRect().top));
	const before = await at();
	await page.waitForTimeout(3000);
	expect(Math.abs((await at()) - before)).toBeLessThanOrEqual(1);
});

test('スクリプトがなくても、疑問が開く', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	try {
		const page = await context.newPage();
		await page.goto(TOKUSHO);
		await openList(page);
		await guide(page).getByText('通信販売で買ったものは、返せる？').click();
		await expect(guide(page).getByText(/返す費用は、買う人が払います。/)).toBeVisible();
	} finally {
		await context.close();
	}
});

test('読める法律、条だけのページ、IF世界のページには出ない。IF世界のページは切り替えを案内する', async ({ page }) => {
	for (const path of ['/hourei/129AC0000000089', `${TOKUSHO}/9`]) {
		await page.goto(path);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(guide(page), path).toHaveCount(0);
	}
	await page.goto(`/if${TOKUSHO}`);
	await expect(page.getByText('この法律のあらましと疑問は、「現実の法律」に切り替えると読めます。')).toBeVisible();
	await expect(guide(page)).toHaveCount(0);
});

test('足した法律にも出る。いまの版にない条を指す疑問は出ない', async ({ page }) => {
	await page.goto(`${THREE_ORIGIN}/hourei/322AC0000000049`);
	// テストデータの労働基準法には、第39条など一部の条しか入っていない
	await openList(page);
	await expect(guide(page).getByText('有給休暇は、何日で、いつ取る？')).toBeVisible();
	await expect(guide(page).getByText('就業規則は、どんなときに作る？')).toHaveCount(0);
});
