// Issue #280：法案の書き方「法案ができるまで」の図と手順に、発議の操作と、可決しなかったときを足す
import { expect, test, type Page } from '@playwright/test';
import { sessionDays } from '../src/lib/domain/session';

const open = async (page: Page) => {
	await page.goto('/houan/kakikata');
	return { figure: page.locator('#nagare figure[data-figure]'), steps: page.locator('#nagare ol.steps') };
};

test('基準1：図と手順の両方に、提出者が「発議する」を押すことと、自動では発議されないことが出る', async ({ page }) => {
	const { figure, steps } = await open(page);
	for (const l of [figure, steps]) {
		await expect(l).toContainText('提出者が「発議する」を押');
		await expect(l).toContainText('自動では発議されません');
		await expect(l).toContainText(`毎月${sessionDays().proposeUntil}日まで`);
	}
});

test('基準2：図と手順の両方に、発議のあとは日付で自動で進むことが出る', async ({ page }) => {
	const { figure, steps } = await open(page);
	await expect(figure).toContainText('日付で自動で進みます');
	await expect(steps).toContainText('日付が来ると自動で進みます');
});

test('基準3：図に賛同集めと修正案が出る。遊び方の図の帯は変えない', async ({ page }) => {
	const { figure } = await open(page);
	await expect(figure).toContainText('賛同集め');
	await expect(figure.locator('[data-segment]').nth(1)).toContainText('修正案');
	await page.goto('/asobikata/2');
	await expect(page.locator('main figure[data-figure]')).not.toContainText('修正案');
});

test('基準4：図の出口は、可決と「否決・廃案」の2つ。後者は提出者が出し直せる', async ({ page }) => {
	const { figure, steps } = await open(page);
	const exits = figure.locator('[data-exit]');
	await expect(exits).toHaveCount(2);
	await expect(figure).toContainText('採決の結果');
	await expect(exits.nth(0)).toContainText('可決すると');
	await expect(exits.nth(0)).toContainText('IF世界の法律');
	await expect(exits.nth(1)).toContainText('否決・廃案になると');
	await expect(exits.nth(1)).toContainText('提出者が「出し直す」を押');
	await expect(steps).toContainText('提出者が「出し直す」を押');
});

test('基準5：読み上げの説明にも、発議の操作、自動で進むこと、賛同、修正案、2つの出口が入る', async ({ page }) => {
	const { figure } = await open(page);
	const label = (await figure.getAttribute('aria-label'))!;
	for (const w of ['賛同', '提出者が「発議する」を押', '自動では発議されません', '日付で自動で進みます', '修正案', '可決すると', '否決・廃案になると', '提出者が「出し直す」を押']) expect(label).toContain(w);
});

test('基準6：横にはみ出さず、図の文字どうしが重ならない', async ({ page }) => {
	const { figure } = await open(page);
	// 新しい部分が出ている図で測る
	await expect(figure.locator('[data-exit]')).toHaveCount(2);
	const problems = await figure.evaluate((fig) => {
		const out: string[] = [];
		const width = document.documentElement.clientWidth;
		if (document.documentElement.scrollWidth > width) out.push('横にはみ出す');
		const f = fig.getBoundingClientRect();
		const texts: { t: string; r: DOMRect }[] = [];
		const walker = document.createTreeWalker(fig, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const n = walker.currentNode;
			if (!n.textContent!.trim()) continue;
			const range = document.createRange();
			range.selectNodeContents(n);
			texts.push({ t: n.textContent!.trim(), r: range.getBoundingClientRect() });
		}
		for (const [i, a] of texts.entries()) {
			if (a.r.left < f.left || a.r.right > f.right) out.push(`「${a.t}」が図の外`);
			for (const b of texts.slice(i + 1)) {
				const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
				const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
				if (x > 1 && y > 1) out.push(`「${a.t}」と「${b.t}」が重なる`);
			}
		}
		return out;
	});
	expect(problems).toEqual([]);
});
