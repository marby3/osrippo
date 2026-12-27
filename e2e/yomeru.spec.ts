// Issue #162 基準3：読める法律の法令のページ（設計書 docs/spec/162.md 決めたこと4）。民法は db:reset でテストデータの一覧から入る
import { expect, test, type Page } from '@playwright/test';

test('基準3：読める法律のページに、題名、「読める法律（最新の版だけ）」、第1条の本文が出て、比較へのリンクは出ない', async ({ page }) => {
	await page.goto('/hourei/129AC0000000089');
	await expect(page.getByRole('heading', { level: 1, name: '民法' })).toBeVisible();
	await expect(page.getByText('読める法律（最新の版だけ）')).toBeVisible();
	const art1 = page.getByRole('article', { name: '第1条', exact: true });
	await expect(art1).toContainText('私権は、公共の福祉に適合しなければならない。');
	await expect(page.locator('a[href$="/hikaku"]')).toHaveCount(0);
});

const MINPO = '/hourei/129AC0000000089';
const NOTE = 'このページに載せているのは本則です。附則は、別のページで読めます。条文の中の図は、省いています。';

test('#229：法令のページに、本則だけであることと、e-Gov の原文へのリンクが出る。IF世界は現実の法律への切り替えを案内する', async ({ page }) => {
	for (const [path, id] of [[MINPO, '129AC0000000089'], ['/hourei/412AC0000000061', '412AC0000000061']]) {
		await page.goto(path);
		// 遊べる法律では、「このページについて」にたたんである（Issue #368）
		if (path !== MINPO) await page.getByText('このページについて').click();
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
	await allDrawn(page);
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

/** 読み上げの木の条：名前と、中の文（空白は除く） */
async function spoken(page: Page) {
	const client = await page.context().newCDPSession(page);
	const { nodes } = await client.send('Accessibility.getFullAXTree');
	await client.detach();
	const byId = new Map(nodes.map((n) => [n.nodeId, n]));
	const textOf = (n: (typeof nodes)[number]): string =>
		n.role?.value === 'StaticText' ? String(n.name?.value ?? '') : (n.childIds ?? []).flatMap((id) => byId.get(id) ?? []).map(textOf).join('');
	return nodes.filter((n) => n.role?.value === 'article').map((n) => ({ name: n.name?.value as string, text: textOf(n).replace(/\s/g, '') }));
}

test('#272：まだ描いていない条も、読み上げの木に名前と本文がある。ページ内検索にも、コピーにも重ねて出ない', async ({ page }) => {
	test.setTimeout(120_000);
	// 画面を動かすスクリプトを止め、残りの条が描かれないままにする（開いた直後と同じ形）
	await page.route(/\/_app\/.*\.js/, (route) => route.abort());
	await page.goto(MINPO);
	expect(await page.locator('.lazy[data-drawn]').count()).toBe(0);
	// 目で読む条文（用語の説明の吹き出しと、読み仮名は除く）
	const expected = await page.locator('article.lazy').evaluateAll((all) =>
		all.map((a) => {
			const jo = a.querySelector('.jo')!.cloneNode(true) as HTMLElement;
			for (const extra of jo.querySelectorAll('[popover], rt, rp')) extra.remove();
			return { name: a.querySelector('h3 span')!.textContent, text: jo.textContent!.replace(/\s/g, '') };
		})
	);
	const articles = await spoken(page);
	expect(articles.map((a) => a.name)).toEqual(expected.map((e) => e.name));
	expect(articles.filter((a, i) => !a.text.includes(expected[i].text)).map((a) => a.name)).toEqual([]);

	// 目で読む条文にある数だけ当たる
	const [found, inText, copied] = await page.evaluate(() => {
		const WORD = '成年被後見人の法律行為';
		let count = 0;
		getSelection()!.removeAllRanges();
		while ((window as unknown as { find(s: string): boolean }).find(WORD) && count < 50) count++;
		const seen = [...document.querySelectorAll('main .jo')].reduce((n, jo) => n + jo.textContent!.split(WORD).length - 1, 0);
		getSelection()!.selectAllChildren(document.querySelector('#jo-900')!);
		return [count, seen, getSelection()!.toString().split('第900条').length - 1];
	});
	expect(found).toBeGreaterThan(0);
	expect(found).toBe(inText);
	expect(copied).toBe(1);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('#272：残りを描いている途中でも、画面に出ている条は、読み上げの木に1回だけ出る。条へのリンクで開いたときも、送った先でも', async ({ page }) => {
	test.setTimeout(120_000);
	// 触っているあいだは描くのを休むので、押し続けて、描いている途中のままにする
	await page.addInitScript(() => setInterval(() => dispatchEvent(new Event('pointerdown')), 100));
	await page.goto(`${MINPO}#jo-709`);
	const once = async (num: number) => {
		await page.waitForFunction((id) => document.getElementById(id)!.matches('[data-shown], [data-drawn]'), `jo-${num}`, { timeout: 15_000 });
		const article = (await spoken(page)).find((a) => a.name === `第${num}条`)!;
		expect(article.text.split(`第${num}条`).length - 1, `第${num}条`).toBe(1);
	};
	await once(709);
	await page.evaluate(() => document.getElementById('jo-300')!.scrollIntoView());
	await once(300);
	// 画面から離れた条は、また代替の文だけになる
	await page.waitForFunction(() => !document.getElementById('jo-709')!.matches('[data-shown]'), null, { timeout: 15_000 });
	expect((await spoken(page)).find((a) => a.name === '第709条')!.text).toContain('故意又は過失によって他人の権利又は法律上保護される利益を侵害した者は');
	expect(await page.locator('.lazy:not([data-drawn])').count()).toBeGreaterThan(0);
});

/** 読んでいる所：画面の上端の条と、その上端の位置。最初の条より上なら、送った量（設計書 docs/spec/229.md の場面の表） */
type Place = { id: string | null; top: number };
const reading = (page: Page): Promise<Place> =>
	page.evaluate(() => {
		const article = [...document.querySelectorAll('article')].filter((a) => a.getBoundingClientRect().top <= parseFloat(getComputedStyle(document.documentElement).scrollMarginTop) + 17).at(-1);
		return article ? { id: article.id, top: article.getBoundingClientRect().top } : { id: null, top: scrollY };
	});
const TOP: Place = { id: null, top: 0 };
/** 上に残るヘッダー（下の線 1px を含む）の下に、余白 16px。スマホは 56px、PC は 64px */
const landing = (page: Page) => (page.viewportSize()!.width < 1024 ? 57 : 65) + 16;
const head = (page: Page, num: number): Place => ({ id: `jo-${num}`, top: landing(page) });

/**
 * 描いている途中のページで待つときは、expect の toHaveURL や toHaveCount を使わない。合わないあいだ、失敗の報告のために、調べるたびに
 * ページ全体の読み上げ用の写しを作り、まだ描いていない条の中まで計算させるので、ページが7〜14秒固まる（設計書 docs/spec/229.md のテスト）
 */
const someDrawn = (page: Page, timeout = 5_000) => page.waitForFunction(() => document.querySelector('.lazy[data-drawn]') !== null, null, { timeout });
const allDrawn = (page: Page) => page.waitForFunction(() => document.querySelector('.lazy:not([data-drawn])') === null, null, { timeout: 30_000 });
/** 5秒のうちに移る */
const moved = (page: Page, path: string) => page.waitForURL(path, { timeout: 5_000, waitUntil: 'commit' });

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

		const open = async (page: Page, path: string) => {
			await page.goto(path);
			await someDrawn(page);
			if (when === '描き終えたあと') await allDrawn(page);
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
			await someDrawn(page, 15_000);
			const same = async () => {
				const now = await reading(page);
				return now.id === want.id && Math.abs(now.top - want.top) <= 3 ? 'same' : JSON.stringify({ now, want });
			};
			await expect.poll(same).toBe('same');
			if (when === '描き終えたあと') await allDrawn(page);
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
			await moved(page, path);
		};

		test('#で着くとその条に出る。一番上へ戻ってから離れると、戻っても読み直しても一番上', async ({ page }) => {
			await open(page, `${MINPO}#jo-709`);
			await stays(page, head(page, 709));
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
			await moved(page, '/');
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
			await stays(page, head(page, 90));
			await page.goBack();
			await stays(page, before);
			await page.goForward();
			await stays(page, head(page, 90));
		});

		test('別の法律へ移ると一番上（# があればその条）に出て、戻ると読んでいた所', async ({ page }) => {
			await open(page, `${MINPO}#jo-400`);
			const before = await wheel(page, 3333);
			await leave(page, '/hourei/412AC0000000061');
			await stays(page, TOP);
			await leave(page, `${MINPO}#jo-600`);
			await stays(page, head(page, 600));
			await page.goBack();
			await stays(page, TOP);
			await page.goBack();
			await stays(page, before);
		});
	});
}

test('#229：描いている途中に、入力なしで移っても（ページ内検索や読み上げソフト）、前の所へ戻さない', async ({ page }) => {
	await page.goto(`${MINPO}#jo-709`);
	await someDrawn(page);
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
		await someDrawn(page);
		await page.waitForTimeout(i * 17);
		await page.mouse.move(page.viewportSize()!.width - 100, 400);
		await page.mouse.wheel(0, -9_000_000);
		await page.waitForTimeout(700);
		expect(await page.evaluate(() => scrollY), `${i}回目`).toBe(0);
	}
});

test('#229：描いている途中に「変わった記録」を開いても、押した所は動かない', async ({ page }) => {
	await page.goto('/hourei/412AC0000000061');
	await someDrawn(page);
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
	await allDrawn(page);
	expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(3);
});

test('#229：壊れた # で開いても、エラーにならず、最後まで描く', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.goto(`${MINPO}#%`);
	await someDrawn(page);
	await allDrawn(page);
	expect(errors).toEqual([]);
});

test('#277：目次から章へ移ると、ヘッダーのすぐ下に、章の見出しと最初の条が見える。IF世界でも同じ', async ({ page }) => {
	for (const [path, chapter, num] of [[MINPO, /^第一章\s総則$/, '175'], ['/if/hourei/412AC0000000061', /^第二節\s/, null]] as const) {
		await page.goto(path);
		await page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
		if (page.viewportSize()!.width < 1024) await page.getByRole('button', { name: '目次から探す' }).click();
		const links = page.getByRole('navigation', { name: '目次' }).getByRole('link', { name: chapter });
		const link = num ? links.and(page.locator(`[href="#jo-${num}"]`)) : links.first();
		const article = page.locator(`article${(await link.getAttribute('href'))!.replace('#', '[id="')}"]`);
		await link.click();
		const box = async (selector: string) => {
			const { top, bottom } = await article.locator(selector).first().evaluate((el) => el.getBoundingClientRect().toJSON());
			return { top, bottom };
		};
		await expect.poll(async () => Math.abs((await box('h2')).top - landing(page))).toBeLessThanOrEqual(3);
		expect((await box('h3')).bottom).toBeLessThan(page.viewportSize()!.height);
		const header = (await page.getByRole('banner').boundingBox())!;
		expect((await box('h2')).top).toBeGreaterThan(header.y + header.height);
	}
});
