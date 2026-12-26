// Issue #349：登録した直後の、はじめの設定（設計書 docs/spec/349.md）。登録のあとだけ通ることは src/lib/server/auth.test.ts
import { expect, test, type BrowserContext } from '@playwright/test';
import { newUser } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});

test('基準2〜5：名前もログイン方法も、しなくても進める。名前を付けても、行き先は残る。横にはみ出さない', async ({ browser }, info) => {
	const w = info.project.name;
	const u = await newUser(browser, { name: `hajime-${w}-${Date.now() % 1e8}`, ip: `10.${w === 'sp' ? 198 : 199}.1.1` });
	contexts.push(u.context);
	const page = u.page;
	await page.goto('/hajimete');
	await expect(page.getByRole('heading', { level: 1, name: 'はじめの設定' })).toBeVisible();
	await expect(page.getByRole('main').getByRole('link', { name: '次へ', exact: true })).toHaveAttribute('href', '/watashi');

	await page.goto('/hajimete?next=%2Fkadai');
	const next = page.getByRole('main').getByRole('link', { name: '次へ', exact: true });
	await expect(next).toHaveAttribute('href', '/kadai');
	expect((await next.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
	await expect(page.getByRole('region', { name: 'ログイン方法' }).getByRole('button', { name: /を足す$/ })).toHaveCount(4);

	// 足せなかったときは、見出しのすぐ下に出て、読み上げもそこから始まる。行き先は残る
	await page.goto('/hajimete?next=%2Fkadai&error=account_already_linked_to_different_user');
	await expect(page.getByRole('main').getByRole('alert')).toBeFocused();
	await expect(next).toHaveAttribute('href', '/kadai');

	// 名前の欄は開いていて、入れる前に注意が見える
	const name = page.getByRole('region', { name: '名前' });
	await expect(name.getByText('本名や連絡先は書かないでください。だれでも見られます。')).toBeVisible();
	await expect(name.getByText(/30日間は変えられません/)).toBeVisible();
	await name.getByRole('textbox').fill('運営');
	await name.getByRole('button', { name: 'この名前にする' }).click();
	await expect(name.getByRole('alert')).toBeVisible();
	const mine = `はじめ${w === 'sp' ? 'さ' : 'ぴ'}${Date.now() % 1e6}`;
	await name.getByRole('textbox').fill(mine);
	await name.getByRole('button', { name: 'この名前にする' }).click();
	await expect(name.getByText(`いまの名前は「${mine}」です。`)).toBeVisible();
	await next.click();
	await expect(page).toHaveURL(/\/kadai$/);
});

test('基準4：スクリプトが動かなくても、名前を断られたあとに行き先が残る', async ({ browser }, info) => {
	const w = info.project.name;
	const u = await newUser(browser, { name: `hajimens-${w}-${Date.now() % 1e8}`, ip: `10.${w === 'sp' ? 198 : 199}.1.2` });
	contexts.push(u.context);
	const plain = await browser.newContext({ baseURL: 'http://localhost:4173', javaScriptEnabled: false, storageState: await u.context.storageState(), viewport: info.project.use.viewport });
	contexts.push(plain);
	const page = await plain.newPage();
	await page.goto('/hajimete?next=%2Fkadai');
	await page.getByRole('textbox').fill('運営');
	await page.getByRole('button', { name: 'この名前にする' }).click();
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(page.getByRole('main').getByRole('link', { name: '次へ', exact: true })).toHaveAttribute('href', '/kadai');
});
