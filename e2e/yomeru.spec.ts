// Issue #162 基準3：読める法律の法令のページ（設計書 docs/spec/162.md 決めたこと4）。民法は db:reset でテストデータの一覧から入る
import { expect, test, type Page } from '@playwright/test';

test('基準3：読める法律のページに、題名、「読める法律（最新の版だけ）」、第1条の本文が出て、比較へのリンクは出ない', async ({ page }) => {
	await page.goto('/hourei/129AC0000000089');
	await expect(page.getByRole('heading', { level: 1, name: '民法' })).toBeVisible();
	await expect(page.getByText('読める法律（最新の版だけ）')).toBeVisible();
	const art1 = page.getByRole('article', { name: '第1条', exact: true });
	await expect(art1).toContainText('私権は、公共の福祉に適合しなければならない。');
	await expect(page.getByRole('link', { name: '改正で変わったところ' })).toHaveCount(0);
});

const MINPO = '/hourei/129AC0000000089';
const NOTE = 'このページに載せているのは本則だけです。附則や別表があるときは、省いています。条文の中の図も、省いていることがあります。';

test('#229：法令のページに、本則だけであることと、e-Gov の原文へのリンクが出る。IF世界は現実の法律への切り替えを案内する', async ({ page }) => {
	for (const [path, id] of [[MINPO, '129AC0000000089'], ['/hourei/412AC0000000061', '412AC0000000061']]) {
		await page.goto(path);
		await expect(page.getByText(NOTE)).toBeVisible();
		await expect(page.getByRole('link', { name: '全文をe-Gov法令検索で読む' })).toHaveAttribute('href', `https://laws.e-gov.go.jp/law/${id}`);
	}
	await page.goto('/if/hourei/412AC0000000061');
	await expect(page.getByRole('main').getByRole('link', { name: '全文をe-Gov法令検索で読む' })).toHaveCount(0);
	await expect(page.getByText('原文は、「現実の法律」に切り替えると、e-Gov法令検索へのリンクから読めます。')).toBeVisible();
	// 案内が指す切り替え。名前で1つに決まる
	await page.getByRole('main').getByRole('link', { name: '現実の法律' }).click();
	await expect(page).toHaveURL('/hourei/412AC0000000061');
});

test('#229：長い法律は残りをあとから描く。条へのリンクの位置はずれず、描き終えると、読み上げの木に全部の条の名前と本文がある', async ({ page }) => {
	test.setTimeout(120_000);
	await page.goto(`${MINPO}#jo-709`);
	const target = page.locator('#jo-709');
	const top = () => target.evaluate((el) => el.getBoundingClientRect().top);
	await expect(target).toBeInViewport();
	const before = await top();
	await expect(page.locator('.lazy:not([data-drawn])')).toHaveCount(0, { timeout: 30_000 });
	expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(2);

	const client = await page.context().newCDPSession(page);
	await client.send('Accessibility.enable');
	const articles = async () => {
		const { nodes } = await client.send('Accessibility.getFullAXTree');
		return nodes.filter((n) => n.role?.value === 'article');
	};
	// 1,000条を超える木を取り出すので、混んだ PC では1回に数秒かかる
	await expect.poll(async () => (await articles()).filter((n) => !n.name?.value).length, { timeout: 60_000 }).toBe(0);
	expect(await articles()).toHaveLength(await page.locator('article').count());
});

/** 読んでいる所：画面の上端の条と、その上端の位置。最初の条より上なら、送った量（設計書 docs/spec/229.md の場面の表） */
type Place = { id: string | null; top: number };
const reading = (page: Page): Promise<Place> =>
	page.evaluate(() => {
		const article = [...document.querySelectorAll('article')].filter((a) => a.getBoundingClientRect().top <= 17).at(-1);
		return article ? { id: article.id, top: article.getBoundingClientRect().top } : { id: null, top: scrollY };
	});
const TOP: Place = { id: null, top: 0 };
const head = (num: number): Place => ({ id: `jo-${num}`, top: 16 });

for (const { when, anchoring } of [
	{ when: '描いている途中', anchoring: true },
	{ when: '描いている途中', anchoring: false },
	{ when: '描き終えたあと', anchoring: true },
	{ when: '描き終えたあと', anchoring: false }
]) {
	test.describe(`#229：読んでいる所（${when}、ずれを自分で直すブラウザ：${anchoring}）`, () => {
		test.describe.configure({ timeout: 120_000 });
		// Safari には overflow-anchor がない。Chrome で切って、同じ動きにする
		test.beforeEach(async ({ page }) => {
			if (!anchoring) await page.addInitScript(() => addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>* { overflow-anchor: none !important }</style>')));
		});

		const drawn = (page: Page) => expect(page.locator('.lazy:not([data-drawn])')).toHaveCount(0, { timeout: 30_000 });
		const open = async (page: Page, path: string) => {
			await page.goto(path);
			await expect(page.locator('.lazy[data-drawn]')).not.toHaveCount(0);
			if (when === '描き終えたあと') await drawn(page);
		};
		const wheel = async (page: Page, y: number) => {
			await page.mouse.move(page.viewportSize()!.width - 100, 400);
			let last = JSON.stringify(await reading(page));
			const before = last;
			await page.mouse.wheel(0, y);
			// 送り終えて、見えている条が描かれ、位置が落ち着くまで待つ
			let still = 0;
			await expect
				.poll(async () => {
					const now = JSON.stringify(await reading(page));
					still = now === last && now !== before ? still + 1 : 0;
					last = now;
					return still;
				}, { intervals: [200], timeout: 15_000 })
				.toBeGreaterThanOrEqual(3);
			return reading(page);
		};
		/** その所に出て、残りを描いても動かない */
		const stays = async (page: Page, want: Place) => {
			// 法令のページが出てから比べる（移る前のページにも条はなく、一番上にいるので、見分けが付かない）
			await expect(page.locator('.lazy[data-drawn]')).not.toHaveCount(0, { timeout: 15_000 });
			const same = async () => {
				const now = await reading(page);
				return now.id === want.id && Math.abs(now.top - want.top) <= 3 ? 'same' : JSON.stringify({ now, want });
			};
			await expect.poll(same).toBe('same');
			if (when === '描き終えたあと') await drawn(page);
			else await page.waitForTimeout(400);
			expect(await same()).toBe('same');
		};
		/** ページの中のリンクを押す（目次はスマホでは閉じているので、同じ形のリンクを足して押す） */
		const follow = (page: Page, href: string) =>
			page.evaluate((to) => {
				document.body.insertAdjacentHTML('beforeend', `<a href="${to}">${to}</a>`);
				const link = document.body.lastElementChild as HTMLElement;
				link.click();
				link.remove();
			}, href);
		const leave = async (page: Page, path: string) => {
			await follow(page, path);
			await expect(page).toHaveURL(path);
		};

		test('#で着くとその条に出る。一番上へ戻ってから離れると、戻っても読み直しても一番上', async ({ page }) => {
			await open(page, `${MINPO}#jo-709`);
			await stays(page, head(709));
			await wheel(page, -9_000_000);
			await stays(page, TOP);
			await leave(page, '/');
			await page.goBack();
			await stays(page, TOP);
			await page.reload();
			await stays(page, TOP);
			// 戻っている途中に読み直すと、SvelteKit は覚えた所を消す。それでも # の条へ飛ばさない
			await leave(page, '/');
			await page.goBack();
			await page.reload();
			await stays(page, TOP);
		});

		test('途中を読んでいて離れると、戻っても、進んでまた戻っても、読み直しても同じ所', async ({ page }) => {
			await open(page, `${MINPO}#jo-400`);
			const before = await wheel(page, 3333);
			await leave(page, '/');
			await page.goBack();
			await stays(page, before);
			await page.goForward();
			await expect(page).toHaveURL('/');
			await page.goBack();
			await stays(page, before);
			await page.reload();
			await stays(page, before);
		});

		test('目次を押すとその条に出て、戻ると押す前の所。アプリを切り替えたあとに読み進めていても同じ', async ({ page }) => {
			await open(page, `${MINPO}#jo-400`);
			// アプリの切り替え：SvelteKit は、このときの所を覚える
			await page.evaluate(() => {
				Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
				document.dispatchEvent(new Event('visibilitychange'));
				Reflect.deleteProperty(document, 'visibilityState');
			});
			const before = await wheel(page, 5000);
			await follow(page, '#jo-90');
			await stays(page, head(90));
			await page.goBack();
			await stays(page, before);
			await page.goForward();
			await stays(page, head(90));
		});

		test('別の法律へ移ると一番上（# があればその条）に出て、戻ると読んでいた所', async ({ page }) => {
			await open(page, `${MINPO}#jo-400`);
			const before = await wheel(page, 3333);
			await leave(page, '/hourei/412AC0000000061');
			await stays(page, TOP);
			await leave(page, `${MINPO}#jo-600`);
			await stays(page, head(600));
			await page.goBack();
			await stays(page, TOP);
			await page.goBack();
			await stays(page, before);
		});
	});
}

test('#229：描いている途中に、入力なしで移っても（ページ内検索や読み上げソフト）、前の所へ戻さない', async ({ page }) => {
	await page.goto(`${MINPO}#jo-709`);
	await expect(page.locator('.lazy[data-drawn]')).not.toHaveCount(0);
	for (const num of [100, 400, 900, 200]) {
		const target = page.locator(`#jo-${num}`);
		// 移ってすぐ、画面が固まっているあいだに、次に描く番が来る形にする
		await target.evaluate((el) => {
			el.scrollIntoView({ block: 'center' });
			const until = performance.now() + 80;
			while (performance.now() < until);
		});
		await page.waitForTimeout(700);
		await expect(target).toBeInViewport();
	}
});

test('#229：条を描くのと同じ瞬間に一番上へ送っても、一番上に着く', async ({ page }) => {
	for (let i = 0; i < 8; i++) {
		await page.goto(`${MINPO}?${i}#jo-709`);
		await expect(page.locator('.lazy[data-drawn]')).not.toHaveCount(0);
		await page.waitForTimeout(i * 17);
		await page.mouse.move(page.viewportSize()!.width - 100, 400);
		await page.mouse.wheel(0, -9_000_000);
		await page.waitForTimeout(700);
		expect(await page.evaluate(() => scrollY), `${i}回目`).toBe(0);
	}
});

test('#229：描いている途中に「変わった記録」を開いても、押した所は動かない', async ({ page }) => {
	await page.goto('/hourei/412AC0000000061');
	await expect(page.locator('.lazy[data-drawn]')).not.toHaveCount(0);
	const button = page.getByRole('button', { name: '変わった記録を見る' }).nth(1);
	// ボタンを画面の上のほうに出す。次の条が真ん中より上から始まり、そちらが留められる形
	await button.evaluate((el) => scrollBy(0, el.getBoundingClientRect().top - 150));
	await page.waitForTimeout(200);
	// PC では、押した条に枠と余白が付いて、条の中の並びが変わる（描き終えたあとも同じ）ので、条の上端で見る。スマホは、押したボタンも動かない
	const moved = page.viewportSize()!.width < 1024 ? button : button.locator('xpath=ancestor::article');
	const top = () => moved.evaluate((el) => el.getBoundingClientRect().top);
	const before = await top();
	await button.click();
	await expect(page.locator('#record')).toBeVisible();
	expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(3);
	await expect(page.locator('.lazy:not([data-drawn])')).toHaveCount(0, { timeout: 30_000 });
	expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(3);
});

test('#229：壊れた # で開いても、エラーにならず、最後まで描く', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.goto(`${MINPO}#%`);
	await expect(page.locator('.lazy[data-drawn]')).not.toHaveCount(0);
	await expect(page.locator('.lazy:not([data-drawn])')).toHaveCount(0, { timeout: 30_000 });
	expect(errors).toEqual([]);
});
