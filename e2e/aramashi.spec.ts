// Issue #256：法律のあらましと疑問（設計書 docs/spec/256.md）。文の中身と、古くなったときの決まりは単体のテスト
import { expect, test, type Page } from '@playwright/test';
import { THREE_ORIGIN } from './helpers';

const TOKUSHO = '/hourei/351AC0000000057';
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
const guide = (page: Page) => page.getByRole('region', { name: 'あらまし', exact: true });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const top = (page: Page, id: string) => page.locator(`[id="${id}"]`).evaluate((e) => Math.round(e.getBoundingClientRect().top));

test('あらましは初めから見え、疑問を押すと答えと条へのリンクが開く。リンクで条へ移り、戻れる。横にはみ出さない', async ({ page }) => {
	await page.goto(TOKUSHO);
	await hydrated(page);
	await expect(guide(page)).toContainText('取引を公正にし');
	await expect(guide(page)).toContainText('ここに書いていない例外もあります。');
	const link = guide(page).getByRole('link', { name: /^第3条（訪問販売における氏名等の明示）$/ });
	await expect(link).toBeHidden();
	await guide(page).getByText('訪問販売で、売る側は何をする？').click();
	await expect(link).toBeVisible();
	expect(await overflow(page)).toBeLessThanOrEqual(0);

	await link.click();
	await expect(page).toHaveURL(/#jo-3$/);
	await expect.poll(() => top(page, 'jo-3')).toBeLessThan(120);
	await page.goBack();
	await expect(page).not.toHaveURL(/#/);
	await expect(guide(page)).toBeInViewport();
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
	await expect(guide(page).getByText('有給休暇は、何日で、いつ取る？')).toBeVisible();
	await expect(guide(page).getByText('就業規則は、どんなときに作る？')).toHaveCount(0);
});
