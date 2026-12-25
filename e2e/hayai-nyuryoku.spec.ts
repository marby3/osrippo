// Issue #308：画面の準備（ハイドレーション）が終わる前に入れたものが消えない。断られたときも、書いたものが残る。
// 登録と同意の画面は e2e/yakusoku.spec.ts、ニックネームは e2e/namae.spec.ts
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { billSupportRequest, createAmendBill, holdScripts, issueWithSolutions, newUser, ORIGIN, postIssue, proposeRequest, reportRequest } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
test.use({ actionTimeout: 15_000 });
test.beforeEach(() => test.setTimeout(120_000));

const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
type User = { page: Page; send: (headers: Record<string, string>) => Promise<void> };

/** 基準ごと・幅ごとに別の年を使う（2970年台と3100年台はほかのテストが使っている） */
function setup(browser: Browser, w: string, group: number) {
	const month = `${3050 + group * 2 + (w === 'sp' ? 0 : 1)}-05`;
	const label = `h${group}${w}${Date.now() % 1e8}`;
	let seq = 0;
	/** 5月の day 日の人。null は本当の時刻（問い合わせは、送るたびに1日より前の記録を消すので、先の年で送るとほかのテストの上限の数えが消える） */
	const person = async (day: number | null, role?: 'operator'): Promise<User> => {
		const ip = `10.${w === 'sp' ? 194 : 195}.${group}.${++seq}`;
		const now: Record<string, string> = day === null ? {} : { 'x-test-now': `${month}-${String(day).padStart(2, '0')}T09:00:00+09:00` };
		const u = await newUser(browser, { name: `u${seq}-${label}`, ip, days: 40, role });
		contexts.push(u.context);
		const send = (headers: Record<string, string>) => u.context.setExtraHTTPHeaders({ 'x-test-ip': ip, ...now, ...headers });
		await send({});
		return { page: u.page, send };
	};
	/** 発議した法案の質疑のページ。運営は論点を立てられる */
	const shitsugi = async () => {
		const a = await person(5);
		const { ids } = await issueWithSolutions(a.page, label, [`解決策 ${label}`]);
		const bill = await createAmendBill(a.page, `法案 ${label}`, ids[0]);
		for (let i = 0; i < 3; i++) expect((await billSupportRequest((await person(5)).page, bill, { op: 'add', rev: '1' })).status()).toBe(200);
		expect((await proposeRequest(a.page, bill)).status()).toBe(200);
		return `${bill}/shitsugi`;
	};
	/** 課題を書いた人のアカウントを止める画面 */
	const teishi = async () => {
		const id = await postIssue((await person(5)).page, { title: `課題 ${label}` });
		// 止める画面は、通報のある投稿から開ける（Issue #320）
		expect((await reportRequest((await person(5)).page, id, { reason: 'spam' })).status()).toBe(200);
		return `/kanri/teishi?kind=issue&id=${id}`;
	};
	return { person, shitsugi, teishi };
}

type Fields = Record<string, string>;
const TOIAWASE: Fields = { email: 'hito@example.com', target: '/kadai/1', body: '1行目\n2行目 <b>' };
const RONTEN: Fields = { 'point-title': '論点の見出し "1"' };
const TEISHI: Fields = { note: '1行目\n2行目', staffNote: '運営だけのメモ' };
const fill = async (page: Page, fields: Fields) => {
	for (const [id, text] of Object.entries(fields)) await page.locator(`#${id}`).fill(text);
};
const expectKept = async (page: Page, fields: Fields) => {
	for (const [id, text] of Object.entries(fields)) await expect(page.locator(`#${id}`), id).toHaveValue(text);
};

/** 準備の前に入れて、準備のあとに残っているか */
async function keptThroughHydration(page: Page, url: string, fields: Fields) {
	const release = await holdScripts(page);
	await page.goto(url, { waitUntil: 'domcontentloaded' });
	await fill(page, fields);
	await expect(page.locator('body[data-hydrated]')).toHaveCount(0);
	release();
	await hydrated(page);
	await expectKept(page, fields);
}

/** スクリプトなしの送信と同じ POST の応答（サーバーが描いた画面）で、欄に残っている値 */
async function keptOnServer(page: Page, url: string, form: Fields, fields: Fields) {
	const res = await page.request.post(url, { form, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
	expect(res.status()).toBeGreaterThanOrEqual(400);
	const got = await page.evaluate(
		([html, ids]) => {
			const doc = new DOMParser().parseFromString(html as string, 'text/html');
			return Object.fromEntries((ids as string[]).map((id) => [id, (doc.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null)?.value]));
		},
		[await res.text(), Object.keys(fields)] as const
	);
	expect(got).toEqual(fields);
}

test('#308 基準1：お問い合わせで、準備の前に入れたメールアドレス・対象・本文が、準備のあとも残る', async ({ browser }, info) => {
	const u = await setup(browser, info.project.name, 0).person(null);
	await keptThroughHydration(u.page, '/toiawase', TOIAWASE);
});

test('#308 基準2：質疑の論点の見出しと、アカウントを止める画面の2つのメモも、準備のあとに残る', async ({ browser }, info) => {
	const s = setup(browser, info.project.name, 1);
	const op = await s.person(16, 'operator');
	await test.step('論点の見出し', async () => keptThroughHydration(op.page, await s.shitsugi(), RONTEN));
	await test.step('停止のメモ', async () => keptThroughHydration((await s.person(16, 'operator')).page, await s.teishi(), TEISHI));
});

test('#308 基準3：3つの画面とも、送信を断られても書いたものが残る（スクリプトのあるとき・ないとき）', async ({ browser }, info) => {
	const s = setup(browser, info.project.name, 2);
	const open = async ({ page, send }: User, url: string, headers: Record<string, string>, fields: Fields) => {
		await send({});
		await page.goto(url);
		await hydrated(page);
		await fill(page, fields);
		// ここから先の送信は断られる
		await send(headers);
	};
	const abroad = { 'x-test-country': 'US' };

	await test.step('お問い合わせ', async () => {
		const guest = await s.person(null);
		const { page } = guest;
		await open(guest, '/toiawase', { 'x-test-mail': 'fail' }, TOIAWASE);
		await page.getByRole('radio', { name: '削除依頼' }).check();
		await page.getByRole('button', { name: '送る' }).click();
		await expect(page.getByRole('alert')).toBeVisible();
		await expectKept(page, TOIAWASE);
		await keptOnServer(page, '/toiawase', { kind: 'sakujo', ...TOIAWASE, 'cf-turnstile-response': 'test-pass' }, TOIAWASE);
	});
	const op = await s.person(16, 'operator');
	const { page, send } = op;
	await test.step('論点の見出し', async () => {
		const url = await s.shitsugi();
		await open(op, url, abroad, RONTEN);
		await page.getByRole('button', { name: '論点を立てる' }).click();
		await expect(page.getByRole('alert')).toBeVisible();
		await expectKept(page, RONTEN);
		await keptOnServer(page, `${url}?/openPoint`, { title: RONTEN['point-title'] }, RONTEN);
		// 続けて立てられたら、欄は空に戻る
		await send({});
		await page.getByRole('button', { name: '論点を立てる' }).click();
		await expect(page.getByRole('region', { name: 'いまの場面' }).getByText(RONTEN['point-title'])).toBeVisible();
		await expectKept(page, { 'point-title': '' });
	});
	await test.step('停止のメモ', async () => {
		const url = await s.teishi();
		await open(op, url, abroad, TEISHI);
		await page.getByLabel('事例').selectOption('spam');
		await page.getByRole('button', { name: 'アカウントを止める' }).click();
		await expect(page.getByRole('alert')).toBeVisible();
		await expectKept(page, TEISHI);
		await keptOnServer(page, url, { reason: 'spam', days: '1', ...TEISHI }, TEISHI);
	});
});

test('#308：お問い合わせを送ったあと、同じ画面をもう一度開くと、前に書いたものは残っていない', async ({ browser }, info) => {
	const { page } = await setup(browser, info.project.name, 3).person(null);
	await page.goto('/toiawase');
	await hydrated(page);
	await fill(page, TOIAWASE);
	await page.getByRole('radio', { name: '削除依頼' }).check();
	await page.getByRole('button', { name: '送る' }).click();
	await expect(page.getByRole('status')).toContainText('受け付けました');
	await page.getByRole('contentinfo').getByRole('link', { name: 'お問い合わせ・削除依頼' }).click();
	await expect(page.locator('#email')).toBeVisible();
	await expectKept(page, { email: '', target: '', body: '' });
});
