// Issue #131・#294：はじめての方へ：遊び方（5画面）と、ホームの入口
import { expect, test, type Page } from '@playwright/test';
import { newUser, ORIGIN } from './helpers';
import { sessionDays } from '../src/lib/domain/session';

const ENTRY = 'はじめての方へ：遊び方（5分）';
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
const box = async (l: ReturnType<Page['locator']>) => {
	await expect(l).toBeVisible();
	return (await l.boundingBox())!;
};

// ログインしていない人には、はじめの案内のボタンが代わりに出る（Issue #398。e2e/hajimemashite.spec.ts）
test('基準1：ログインしている人のホームに入口の行があり、スマホはいちばん上、PC は右の列のいちばん下。うすい灰色の地で押しやすい大きさ', async ({ browser }, info) => {
	const { page, context } = await newUser(browser, { name: `asobi${info.project.name}${Date.now() % 1e7}`, ip: `10.131.0.${info.project.name === 'sp' ? 1 : 2}` });
	await page.goto('/');
	await hydrated(page);
	const entry = page.getByRole('link', { name: ENTRY });
	await expect(entry).toHaveAttribute('href', '/asobikata');
	const e = await box(entry);
	const session = await box(page.getByRole('region', { name: /^いまは/ }));
	if (info.project.name === 'sp') {
		expect(e.y + e.height).toBeLessThanOrEqual(session.y);
	} else {
		const today = await box(page.getByRole('region', { name: /^今日の条文/ }));
		expect(e.y).toBeGreaterThanOrEqual(today.y + today.height);
		expect(Math.abs(e.x - today.x)).toBeLessThan(2);
	}
	// 押しやすい大きさ（いちばん押しやすい大きさの決まり）と、うすい灰色（地の色の決まり）
	const token = (name: string) =>
		page.evaluate((n) => {
			const probe = document.createElement('div');
			probe.style.cssText = `position:absolute;height:var(${n});background:var(${n})`;
			document.body.appendChild(probe);
			const s = getComputedStyle(probe);
			const v = { height: s.height, background: s.backgroundColor };
			probe.remove();
			return v;
		}, name);
	expect(e.height).toBeGreaterThanOrEqual(parseFloat((await token('--tap-primary')).height));
	expect(await entry.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe((await token('--color-surface')).background);
	// 右の「›」
	await expect(entry.locator('svg')).toHaveCount(1);
	await context.close();
});

const PATHS = ['/asobikata', '/asobikata/2', '/asobikata/3', '/asobikata/4', '/asobikata/5'];
/** 1月の特例のない月と、2027年1月 */
const at = (day: string) => ({ 'x-test-now': `${day}T09:00:00+09:00` });

test('#294 基準5：5つの画面を「前へ」「次へ」で行き来でき、最後は「ホームへ」。スクリプトがなくても動く', async ({ browser }) => {
	for (const javaScriptEnabled of [true, false]) {
		const context = await browser.newContext({ javaScriptEnabled, baseURL: ORIGIN });
		const page = await context.newPage();
		await page.goto('/asobikata');
		const steps = page.getByRole('list', { name: '遊び方のステップ' }).getByRole('listitem');
		for (const [i, path] of PATHS.entries()) {
			await expect(page).toHaveURL(new RegExp(`${path}$`));
			await expect(page.getByText(`ステップ ${i + 1} / 5`, { exact: true })).toBeVisible();
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
			await expect(steps).toHaveCount(5);
			await expect(steps.nth(i)).toHaveAttribute('aria-current', 'step');
			if (i > 0) await expect(page.getByRole('link', { name: '前へ', exact: true })).toHaveAttribute('href', PATHS[i - 1]);
			if (i < 4) await page.getByRole('link', { name: '次へ', exact: true }).click();
		}
		await expect(page.getByRole('link', { name: '次へ', exact: true })).toHaveCount(0);
		await page.getByRole('link', { name: 'ホームへ', exact: true }).click();
		await expect(page).toHaveURL(`${ORIGIN}/`);
		// 1つめの画面の URL は1つだけ。ないステップは 404
		for (const path of ['/asobikata/1', '/asobikata/6', '/asobikata/x']) expect((await page.request.get(path)).status(), path).toBe(404);
		await context.close();
	}
});

test('#294 基準1：5つのステップに、何をするか・いつできるか・条件が出る。日付と数は決まりの値で、1月の特例も出し分ける', async ({ page }) => {
	const d = sessionDays();
	expect([d.proposeUntil, d.deliberation, d.discussUntil, d.vote]).toEqual([14, 15, 21, 22]);
	const expected: [string, string[]][] = [
		['どんなゲーム？', ['架空の法律を変えていくゲーム', '現実の法律は変わりません', '読むだけなら登録はいりません']],
		['困りごとを出す', ['「課題」として書きます', '例：', '「わかる」を押します', '「解決策」を書きます']],
		['法案を書いて、賛同を集める', [`毎月${d.proposeUntil}日まで`, '登録から7日たってから', '今月の参加者の5%（最低3人）', '「発議」']],
		['質問して、法案をよくする', [`毎月${d.deliberation}日〜${d.discussUntil}日`, '「質疑」', '修正案を出せます']],
		['投票して決める', [`毎月${d.vote}日〜月末`, '3本まで', '前の月までに登録して', '賛成が反対より多ければ可決', '20%、最低10人', 'IF法律になります']]
	];
	await page.setExtraHTTPHeaders(at('2030-05-10'));
	for (const [i, [title, words]] of expected.entries()) {
		await page.goto(PATHS[i]);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
		for (const w of words) await expect(page.locator('main'), PATHS[i]).toContainText(w);
	}
	await page.goto(PATHS[1]);
	await expect(page.getByRole('link', { name: '課題を見る' })).toHaveAttribute('href', '/kadai');
	await page.goto(PATHS[4]);
	await expect(page.getByRole('link', { name: '採決を見る' })).toHaveAttribute('href', '/saiketsu');
	await page.setExtraHTTPHeaders(at('2027-01-10'));
	await page.goto(PATHS[2]);
	await expect(page.locator('main')).toContainText('1月は、登録から1日たつと');
	await page.goto(PATHS[4]);
	await expect(page.locator('main')).toContainText('1月21日までに登録して');
});

test('#294 基準2：「この段」のような言い回しを、画面にも読み上げにも使わない', async ({ page }) => {
	for (const path of [...PATHS, '/houan/kakikata']) {
		await page.goto(path);
		const text = await page.locator('main').evaluate((el) => (el as HTMLElement).innerText + [...el.querySelectorAll('[aria-label]')].map((x) => x.getAttribute('aria-label')).join());
		expect(text, path).not.toMatch(/この段|の段|段へ/);
	}
	await page.goto('/asobikata/3');
	await expect(page.locator('main figure')).toContainText('ステップ3でやること');
});

test('#294 基準3・4：図の中で横に並ぶ箱は、幅も高さも上の端も同じ。文字を大きくしてもそろい、はみ出さない', async ({ page }) => {
	for (const path of [...PATHS, '/houan/kakikata', '/yakusoku']) {
		for (const size of ['', 'xl']) {
			await page.goto(path);
			const problems = await page.evaluate((size) => {
				if (size) document.documentElement.dataset.textSize = size;
				const out: string[] = [];
				if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('横にはみ出す');
				const groups = document.querySelectorAll('main figure [data-boxes]');
				for (const group of groups) {
					const boxes = [...group.querySelectorAll('[data-box]')].map((el) => el.getBoundingClientRect());
					if (boxes.length < 2) out.push('箱がない');
					// 縦に並べたとき（スマホ）も、幅と高さをそろえる
					const row = boxes[1].left >= boxes[0].right;
					for (const b of boxes) {
						if (Math.abs(b.width - boxes[0].width) > 1) out.push(`幅 ${b.width} と ${boxes[0].width}`);
						if (Math.abs(b.height - boxes[0].height) > 1 || (row && Math.abs(b.top - boxes[0].top) > 1)) out.push(`高さ ${b.height} と ${boxes[0].height}、上の端 ${b.top} と ${boxes[0].top}`);
					}
				}
				if (!groups.length) out.push('図がない');
				return out;
			}, size);
			expect(problems, `${path} ${size}`).toEqual([]);
		}
	}
	// 矢印と×は、同じ大きさで同じ高さ
	await page.goto(PATHS[4]);
	const marks = await page.locator('main figure [data-lane-mark]').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => [r.top, r.width, r.height]));
	expect(marks).toHaveLength(2);
	expect(marks[0]).toEqual(marks[1]);
});

test('基準4：画面に実装用語を出さない', async ({ page }) => {
	const words = ['diff', '差分', 'マージ', '反映', 'ブランチ', 'リベース', '衝突', 'アクティブ', '橋渡し', '評価スコア', '有効票', '参考票', '確認中', 'OGP', '内部ID'];
	for (const path of PATHS) {
		await page.goto(path);
		const text = await page.locator('main').innerText();
		for (const w of words) expect(text, `${path}: ${w}`).not.toContain(w);
	}
});

test('基準5：法案の画面から法案の書き方へ、法案の書き方の冒頭から遊び方へ', async ({ page }) => {
	await page.goto('/asobikata/3');
	await page.getByRole('link', { name: '法案の書き方を見る' }).click();
	await expect(page).toHaveURL(/\/houan\/kakikata$/);
	const back = page.getByRole('link', { name: /はじめての方へ：遊び方/ });
	await expect(back).toHaveAttribute('href', '/asobikata');
	// 冒頭（最初の節より前）
	const b = await box(back);
	const first = await box(page.locator('#nagare'));
	expect(b.y).toBeLessThan(first.y);
});
