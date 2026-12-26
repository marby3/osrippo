// Issue #290：自分で決める名前（設計書 docs/spec/290.md）。名前の決まりは src/lib/domain/names.test.ts、
// 30日に1回、前の名前、戻す人の範囲は src/lib/server/names.test.ts、退会は src/lib/db/taikai.test.ts
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { billRequest, billSupportRequest, createAmendBill, issueWithSolutions, newUser, ORIGIN, postIssueRequest, proposeRequest, reportRequest } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
test.use({ actionTimeout: 15_000 });
test.beforeEach(() => test.setTimeout(240_000));

const stamp = () => String(Date.now() % 1e6).padStart(6, '0');
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
/** 基準ごと・幅ごと・ワーカーごとに別の年（8000年から。ほかのテストは使っていない） */
const monthOf = (w: string, group: number) => `${8000 + test.info().workerIndex * 12 + group * 2 + (w === 'sp' ? 0 : 1)}-05`;
const at = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}T09:00:00+09:00`;
const passed = { 'cf-turnstile-response': 'test-pass' };
/** 画面の画像を残すとき（NAMAE_SHOTS にフォルダ） */
const shot = async (page: Page, w: string, name: string) => {
	if (!process.env.NAMAE_SHOTS) return;
	await page.evaluate(() => scrollTo(0, 0));
	await page.screenshot({ path: `${process.env.NAMAE_SHOTS}/${name}-${w === 'sp' ? 390 : 1280}.png`, fullPage: true });
};
/** 横にはみ出していない（基準11） */
const fits = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

type User = { page: Page; name: string; setNow: (now: string) => Promise<void> };
function setup(browser: Browser, w: string, group: number) {
	const month = monthOf(w, group);
	const label = `n${group}${w}${stamp()}`;
	let seq = 0;
	const person = async (now: string, role?: 'moderator' | 'operator'): Promise<User> => {
		const address = `10.${w === 'sp' ? 190 : 191}.${group}.${++seq}`;
		const name = `u${seq}-${label}`;
		const u = await newUser(browser, { name, ip: address, days: 40, role });
		contexts.push(u.context);
		const setNow = (t: string) => u.context.setExtraHTTPHeaders({ 'x-test-ip': address, 'x-test-now': t });
		await setNow(now);
		return { page: u.page, name, setNow };
	};
	/** 発議した法案。書いた人とパス */
	const proposed = async () => {
		const author = await person(at(month, 5));
		const title = `名前の法案 ${label}`;
		const { ids } = await issueWithSolutions(author.page, title, [`解決策 ${title}`]);
		const path = await createAmendBill(author.page, title, ids[0]);
		for (let i = 0; i < 3; i++) expect((await billSupportRequest((await person(at(month, 5))).page, path, { op: 'add', rev: '1' })).status()).toBe(200);
		expect((await proposeRequest(author.page, path)).status()).toBe(200);
		return { author, path };
	};
	return { month, label, person, proposed };
}
const nameRequest = (page: Page, name: string) => billRequest(page, '/watashi?/name', { name });

test('基準1〜5・9：「わたしの記録」から名前を付けられ、断る理由が欄の下に出る。30日は変えられず、停止中は変えられない', async ({ browser }, info) => {
	const w = info.project.name;
	const s = setup(browser, w, 0);
	const u = await s.person(at(s.month, 5));
	const { page } = u;
	await page.goto('/watashi');
	await hydrated(page);
	await expect(page.locator('[data-profile] .name')).toHaveText(u.name);
	await page.getByText('名前を付ける', { exact: true }).first().click();
	const field = page.getByRole('textbox', { name: '名前を付ける' });
	await expect(page.getByText('本名や連絡先は書かないでください。だれでも見られます。')).toBeVisible();
	await shot(page, w, 'watashi-ran');

	const button = page.getByRole('button', { name: 'この名前にする' });
	for (const [value, reason] of [['事務局です', 'まぎらわしい名前は使えません'], ['a.example.com', 'URL やドメインは使えません'], ['さく\u200bら', '見えない文字'], ['<b>さくら', 'だけが使えます'], ['あ', '2文字以上']]) {
		await field.fill(value);
		await button.click();
		await expect(page.locator('#name-error')).toContainText(reason);
		await expect(field).toHaveAttribute('aria-invalid', 'true');
	}
	await field.fill('事務局です');
	await button.click();
	await expect(page.locator('#name-error')).toContainText('まぎらわしい');
	await expect(field).toHaveValue('事務局です');
	await fits(page);
	await shot(page, w, 'watashi-kotowari');

	const name = `Sakura${stamp()}`;
	await field.fill(name);
	await button.click();
	await expect(page.getByRole('status')).toHaveText('名前を変えました');
	await expect(page.locator('[data-profile] .name')).toHaveText(name);
	await expect(page.getByText(/次に変えられるのは、.*6月4日/)).toBeVisible();
	await shot(page, w, 'watashi-tsuketa');
	await fits(page);
	// 前の名前は、本人のページのデータにも出ない
	expect(await (await page.request.get('/watashi/__data.json')).text()).not.toContain(u.name);
	// 30日たつ前は断り、ほかの人は、書き方を変えても同じ名前を使えない
	expect(await (await nameRequest(page, 'もみじ')).text()).toContain('次に変えられるのは');
	const other = await s.person(at(s.month, 5));
	const taken = await nameRequest(other.page, name.toUpperCase());
	expect(taken.status()).toBe(409);
	expect(await taken.text()).toContain('この名前は使えません');

	// 番号の名前には、いつでも戻せる。確かめの印がなければ断る
	expect((await billRequest(page, '/watashi?/dropName', {})).status()).toBe(400);
	await page.goto('/watashi');
	await hydrated(page);
	await page.locator('summary', { hasText: '番号の名前に戻す' }).click();
	await page.getByRole('checkbox').check();
	await shot(page, w, 'watashi-bangou');
	await fits(page);
	await page.getByRole('button', { name: '番号の名前に戻す' }).click();
	await expect(page.getByRole('status')).toHaveText('番号の名前に戻しました');
	await expect(page.locator('[data-profile] .name')).toHaveText(/^参加者\d{6}$/);
	await expect(page.getByText(/6月4日.*から、また付けられます/)).toBeVisible();
	await expect(page.locator('summary', { hasText: '番号の名前に戻す' })).toHaveCount(0);

	// 停止中は変えられない
	const issue = await postIssueRequest(other.page, { title: `止める課題 ${s.label}` });
	const id = /\/kadai\/(\d+)/.exec(issue.headers().location ?? '')?.[1];
	const before = `かえで${stamp()}`;
	expect((await nameRequest(other.page, before)).status()).toBe(200);
	const op = await s.person(at(s.month, 5), 'operator');
	expect((await reportRequest((await s.person(at(s.month, 5))).page, id as string, { reason: 'spam' })).status()).toBe(200);
	const stop = await op.page.request.post(`/kanri/teishi?kind=issue&id=${id}`, { form: { reason: 'spam', days: '1', note: '宣伝', staffNote: '' }, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
	expect(stop.status()).toBe(303);
	expect((await nameRequest(other.page, `もみじ${stamp()}`)).status()).toBe(403);
	await other.page.goto('/watashi');
	await expect(other.page.locator('[data-profile] .name')).toHaveText(before);
	await expect(other.page.locator('summary', { hasText: '名前を変える' })).toHaveCount(0);
	// 停止中でも、番号の名前には戻せる。停止は続く
	expect((await billRequest(other.page, '/watashi?/dropName', { confirm: '1' })).status()).toBe(200);
	await other.page.goto('/watashi');
	await expect(other.page.locator('[data-profile] .name')).toHaveText(/^参加者\d{6}$/);
	await expect(other.page.getByRole('heading', { name: 'アカウントの停止' })).toBeVisible();
});

test('基準5〜8・11：法案の名前が新しくなり、通報でき、運営が番号の名前に戻す。本人に理由が届き、ほかの人には前の名前が出ない', async ({ browser }, info) => {
	const w = info.project.name;
	const s = setup(browser, w, 1);
	const { author, path } = await s.proposed();
	// いちばん幅を取る12文字
	const name = `漢字名前漢字${stamp()}`;
	expect((await nameRequest(author.page, name)).status()).toBe(200);

	const reader = await s.person(at(s.month, 6));
	await reader.page.goto(path);
	await hydrated(reader.page);
	await expect(reader.page.locator('.author')).toContainText(name);
	await fits(reader.page);
	for (const url of [path, `${path}/__data.json`]) expect(await (await reader.page.request.get(url)).text(), url).not.toContain(author.name);
	await reader.page.getByText('この法案を通報する').click();
	await reader.page.getByRole('radio', { name: '名前に問題がある' }).check();
	await shot(reader.page, w, 'houan-tsuho');
	await reader.page.locator('.post-report').getByRole('button').click();
	await expect(reader.page.locator('.post-report').getByRole('status')).toBeVisible();

	// 運営だけが開ける
	const id = path.split('/').pop();
	const url = `/kanri/namae?kind=bill&id=${id}`;
	const moderator = await s.person(at(s.month, 7), 'moderator');
	for (const page of [reader.page, author.page, moderator.page]) {
		expect((await page.request.get(url)).status()).toBe(404);
		expect((await billRequest(page, url, { name, reason: 'role' })).status()).toBe(404);
	}
	const op = await s.person(at(s.month, 7), 'operator');
	for (const bad of ['/kanri/namae', '/kanri/namae?kind=issue&id=1', '/kanri/namae?kind=bill&id=x']) expect((await op.page.request.get(bad)).status(), bad).toBe(404);
	await op.page.goto('/kanri');
	const row = op.page.getByRole('region', { name: '名前の通報', exact: true }).locator('article').filter({ has: op.page.locator(`a[href="/houan/${id}"]`) });
	await expect(row).toContainText('名前に問題がある 1件');
	await shot(op.page, w, 'kanri-tsuho');
	// Issue #297：「問題なし」にすると、名前は見えたまま外れ、新しい通報でまた出る
	await hydrated(op.page);
	await row.getByRole('button', { name: '問題なしにする' }).click();
	await expect(row).toContainText('「問題なし」と確かめました');
	await expect(row.getByRole('button', { name: '問題なしにする' })).toHaveCount(0);
	await op.page.goto('/kanri');
	await expect(row).toHaveCount(0);
	await reader.page.goto(path);
	await expect(reader.page.locator('.author')).toContainText(name);
	expect((await billRequest((await s.person(at(s.month, 7))).page, `${path}?/reportBill`, { reason: 'name' })).status()).toBe(200);
	await op.page.goto('/kanri');
	await expect(row).toContainText('そのあと、また通報がありました');
	await row.getByRole('link', { name: '名前を戻す' }).click();
	await hydrated(op.page);
	const person = op.page.getByRole('article', { name });
	await expect(person).toContainText(author.name);
	await person.getByRole('combobox').selectOption('privacy');
	await fits(op.page);
	await shot(op.page, w, 'kanri-modosu');
	await person.getByRole('button', { name: '番号の名前に戻す' }).click();
	await expect(op.page.getByRole('status')).toHaveText('名前を戻しました');
	// 済んだものは、対応が要るものから外れる
	await op.page.goto('/kanri');
	await expect(op.page.locator('details.rest').getByRole('region', { name: /^名前の通報/, includeHidden: true }).locator(`a[href="/houan/${id}"]`)).toHaveCount(1);

	// 本人：知らせ → わたしの記録。ほかの人には、番号の名前だけが出る
	await author.setNow(at(s.month, 8));
	await author.page.goto('/tsuchi');
	const notice = author.page.getByRole('listitem').filter({ hasText: '番号に戻しました' });
	await expect(notice.getByRole('link', { name: '異議を送る' })).toBeVisible();
	await notice.getByRole('link', { name: /番号に戻しました/ }).click();
	await expect(author.page.locator('[data-profile] .name')).toHaveText(/^参加者\d{6}$/);
	await expect(author.page.locator('[data-profile]')).toContainText('本名や連絡先など、個人の情報が入っている');
	await shot(author.page, w, 'watashi-modosareta');
	expect(await (await nameRequest(author.page, 'もみじ')).text()).toContain('次に変えられるのは');
	await reader.page.goto(path);
	await expect(reader.page.locator('.author')).toContainText(/参加者\d{6}/);
	for (const u of [path, `${path}/__data.json`, '/unei', '/unei/__data.json']) expect(await (await reader.page.request.get(u)).text(), u).not.toContain(name);
});

test('基準7・11：委員長選挙の候補の一覧に、付けた名前が出る。運営には「名前を戻す」が出る', async ({ browser }, info) => {
	const w = info.project.name;
	const s = setup(browser, w, 2);
	const { path } = await s.proposed();
	const names = [`さくらもち${stamp()}`, `漢字名前漢字${stamp()}`];
	for (const name of names) {
		const u = await s.person(at(s.month, 16));
		expect((await billRequest(u.page, `${path}/shitsugi/kaku`, { body: `質疑 ${name}`, ...passed })).status()).toBeLessThan(400);
		await u.setNow(at(s.month, 22));
		expect((await billRequest(u.page, '/iinkai?/stand', passed)).status()).toBe(200);
		expect((await nameRequest(u.page, name)).status()).toBe(200);
	}
	const reader = await s.person(at(s.month, 23));
	await reader.page.goto('/iinkai');
	const election = reader.page.locator('section[aria-labelledby="election-heading"]');
	for (const name of names) await expect(election).toContainText(name);
	await expect(election.getByRole('link', { name: /名前に問題があるとき/ })).toHaveAttribute('href', '/toiawase?shurui=sakujo');
	await expect(reader.page.getByRole('link', { name: '名前を戻す' })).toHaveCount(0);
	await fits(reader.page);
	await shot(reader.page, w, 'iinkai-kouho');

	const op = await s.person(at(s.month, 23), 'operator');
	await op.page.goto('/iinkai');
	await op.page.getByRole('link', { name: '名前を戻す' }).click();
	for (const name of names) await expect(op.page.getByRole('article', { name })).toBeVisible();
});
