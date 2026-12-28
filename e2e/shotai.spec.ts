// Issue #199・#274 招待コード（設計書 docs/spec/199.md・274.md）。同時に使っても上限を超えないことの DB の確かめは src/lib/server/invites.test.ts
import { expect, test, type APIResponse, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { ORIGIN, THREE_ORIGIN, loginAs, newUser } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});

let serial = 0;
/** 幅ごと・人ごとに別の回線（IP）と名前にする */
async function person(browser: Browser, p: string, who: string, role?: 'moderator' | 'operator', { now, origin = ORIGIN }: { now?: string; origin?: string } = {}) {
	const n = ++serial;
	const name = `inv-${who}-${p}-${Date.now() % 1e7}${n}`;
	const u = await newUser(browser, { ip: `10.199.${p === 'sp' ? 1 : 2}.${n % 250}`, now, origin });
	contexts.push(u.context);
	if (role) await loginAs(u.page, name, 2, role);
	return { ...u, name };
}

const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
const section = (page: Page) => page.getByRole('region', { name: '招待コード' });
/** 一覧のそのコードの行 */
const row = (page: Page, code: string) => section(page).getByRole('listitem').filter({ hasText: code });

/** 運営の画面で招待コードを作り、作ったコードを返す。max は1つのコードで登録できる人数（省くと、はじめの値の1） */
async function createInvites(op: Page, count: number, max?: number): Promise<string[]> {
	await op.goto('/kanri');
	await hydrated(op);
	const s = section(op);
	await s.getByLabel('作る数（1〜20）').fill(String(count));
	const people = s.getByLabel('1つのコードで登録できる人数（1〜1000）');
	await expect(people).toHaveValue('1');
	if (max) await people.fill(String(max));
	await s.getByRole('button', { name: '招待コードを作る' }).click();
	const done = s.getByRole('status');
	await expect(done).toContainText('作りました');
	const codes = (await done.innerText()).match(/[A-HJ-NP-Z2-9]{12}/g) ?? [];
	expect(codes).toHaveLength(count);
	return codes;
}

/** はじめての方の登録の画面を開いた形（/login から始めて、登録のないアカウントで戻ったところ。Issue #275） */
const REGISTER = '/touroku?p=google';
const FIELD = '招待コード';

/** 登録のフォームと同じ POST（提供元へは行かない。リダイレクトを追わない）。β版のお約束には同意する（Issue #200。同意のないときは e2e/yakusoku.spec.ts） */
async function loginPost(page: Page, invite?: string, origin = ORIGIN): Promise<APIResponse> {
	await page.goto(REGISTER);
	return page.request.post(REGISTER, {
		form: { 'cf-turnstile-response': 'test-pass', agree: 'beta-7', records: 'beta-7', ...(invite === undefined ? {} : { invite }) },
		headers: { origin, accept: 'text/html' },
		maxRedirects: 0
	});
}

const setCookies = (res: APIResponse) =>
	res
		.headersArray()
		.filter((h) => h.name.toLowerCase() === 'set-cookie')
		.map((h) => h.value);

/** 招待コードの Cookie（いまブラウザにあるもの） */
const inviteCookie = async (context: BrowserContext) => (await context.cookies(ORIGIN)).find((c) => c.name === 'invite');

/** テスト用のログインで新しく登録する（hook を通る） */
const signup = (page: Page, name: string) => page.goto(`/test-login?signup=1&from=touroku&name=${encodeURIComponent(name)}`);
/** ログインの画面のボタンから入る（招待コードも同意も入れない） */
async function loginOnly(page: Page, name: string) {
	const res = await page.request.post('/login?/google', { form: { next: '/', 'cf-turnstile-response': 'test-pass' }, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
	expect(res.status()).toBe(303);
	await page.goto(`/test-login?signup=1&name=${encodeURIComponent(name)}`);
}

const REFUSED = '招待コードが使えませんでした。コードを確かめてください。';

test('#274 基準1・2・8：運営は使える人数を決めてコードを作り、止められる。使った人数と上限が一覧に出て、使った人は出ない', async ({ browser }, info) => {
	const p = info.project.name;
	const op = await person(browser, p, 'op', 'operator');
	const [stopped, shared, unused] = await createInvites(op.page, 3, 2);
	const [single] = await createInvites(op.page, 1);

	// 1つを止める
	await row(op.page, stopped).getByRole('button', { name: 'このコードを止める' }).click();
	await expect(row(op.page, stopped)).toContainText('止めた日');

	// 2人まで使えるコードを、2人が使う。3人目は断る
	const guests = [await person(browser, p, 'new1'), await person(browser, p, 'new2'), await person(browser, p, 'new3')];
	for (const g of guests) {
		expect((await loginPost(g.page, shared)).status()).toBe(303);
		await signup(g.page, g.name);
		if (g !== guests[2]) await expect(g.page.getByText(`テスト用のログイン：${g.name}`)).toBeVisible();
	}
	await expect(guests[2].page.getByRole('alert')).toHaveText(REFUSED);
	// 止めたコードでも断る
	expect((await loginPost(guests[2].page, stopped)).status()).toBe(303);
	await signup(guests[2].page, guests[2].name);
	await expect(guests[2].page.getByRole('alert')).toHaveText(REFUSED);

	await op.page.goto('/kanri');
	await expect(row(op.page, stopped)).toContainText(/使った人数：0人／2人.*止めた日：\d+年\d+月\d+日/);
	await expect(row(op.page, shared)).toContainText('使った人数：2人／2人 ・ 上限の人数に達しました');
	await expect(row(op.page, unused)).toContainText('使った人数：0人／2人 ・ 使えます');
	await expect(row(op.page, single)).toContainText('使った人数：0人／1人 ・ 使えます');
	for (const code of [stopped, shared, unused]) await expect(row(op.page, code)).toContainText(/作った日：\d+年\d+月\d+日/);
	// 使った人の名前は、どこにも出さない。止めた・上限に達したコードには、止めるボタンを出さない
	expect(await section(op.page).innerHTML()).not.toContain('参加者');
	for (const [code, n] of [[stopped, 0], [shared, 0], [unused, 1]] as const) await expect(row(op.page, code).getByRole('button', { name: 'このコードを止める' })).toHaveCount(n);

	// 上限に達したコードを止めようとしても断る。人数の形の違う値も断る
	const send = (action: string, form: Record<string, string>) =>
		op.page.request.post(`/kanri?/${action}`, { form, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
	const again = await send('inviteRevoke', { code: shared });
	expect(again.status()).toBe(400);
	expect(await again.text()).toContain('上限の人数に達したか、もう止めてあります');
	for (const maxUses of ['0', '1001', '-1', '1.5', 'abc']) {
		const res = await send('inviteCreate', { count: '1', maxUses });
		expect(res.status(), maxUses).toBe(400);
		expect(await res.text(), maxUses).toContain('登録できる人数は1から1000までの数で入れてください');
	}

	// 運営協力者には区画が出ず、操作も 404
	const mod = await person(browser, p, 'mod', 'moderator');
	await mod.page.goto('/kanri');
	await expect(mod.page.getByRole('heading', { name: '運営の画面', level: 1 })).toBeVisible();
	await expect(section(mod.page)).toHaveCount(0);
	await expect(mod.page.getByText(unused)).toHaveCount(0);
	for (const [action, form] of [
		['inviteCreate', { count: '1' }],
		['inviteRevoke', { code: unused }],
		['inviteSwitch', { required: '0', confirm: '1' }]
	] as const) {
		const res = await mod.page.request.post(`/kanri?/${action}`, { form, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
		expect(res.status(), action).toBe(404);
	}
	await op.page.goto('/kanri');
	await expect(row(op.page, unused)).toContainText('使えます');
	await expect(section(op.page)).toContainText('いまは、招待コードを持っている人だけが新しく登録できます。');
});

test('基準2：使えるコードがあるときだけ登録できる。使用済み・コードなしは断り、理由が出る', async ({ browser }, info) => {
	const p = info.project.name;
	const op = await person(browser, p, 'op', 'operator');
	const [code] = await createInvites(op.page, 1);

	// 全角・小文字・前後の空白はそろえてから入れる
	const typed = ` ${[...code.toLowerCase()].map((c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).join('')}　`;
	const first = await person(browser, p, 'a');
	const res = await loginPost(first.page, typed);
	expect(res.status()).toBe(303);
	const cookie = setCookies(res).find((c) => c.startsWith('invite='));
	expect(cookie).toBeDefined();
	expect(cookie).toContain(`invite=${code};`);
	expect(cookie).toMatch(/;\s*HttpOnly/i);
	expect(cookie).toMatch(/;\s*Secure/i);
	expect(cookie).toMatch(/;\s*SameSite=Lax/i);
	expect(cookie).toMatch(/;\s*Path=\/(;|$)/i);
	expect(cookie).toMatch(/;\s*Max-Age=600/i);
	await signup(first.page, first.name);
	await expect(first.page.getByText(`テスト用のログイン：${first.name}`)).toBeVisible();
	// 登録したら Cookie は消える
	expect(await inviteCookie(first.context)).toBeUndefined();

	// 同じコードで別の人が登録しようとすると断る
	const second = await person(browser, p, 'b');
	expect((await loginPost(second.page, code)).status()).toBe(303);
	await signup(second.page, second.name);
	await expect(second.page).toHaveURL('/touroku?p=google&error=invite_required');
	await expect(second.page.getByRole('alert')).toHaveText(REFUSED);
	// 入れたものが残り、その欄から直せる。読み直すと消える（共用のブラウザで、次の人に見せない）
	await expect(second.page.getByLabel(FIELD, { exact: true })).toHaveValue(code);
	await expect(second.page.getByLabel(FIELD, { exact: true })).toBeFocused();
	for (const box of await second.page.getByRole('checkbox').all()) await expect(box).toBeChecked();
	expect(await inviteCookie(second.context)).toBeUndefined();
	await second.page.reload();
	await expect(second.page.getByLabel(FIELD, { exact: true })).toHaveValue('');
	// 断られた人は作られていない（もう一度でも断られる）
	await signup(second.page, second.name);
	await expect(second.page).toHaveURL('/touroku?p=google&error=agreement_required');

	// コードなしでも断る
	const third = await person(browser, p, 'c');
	const missing = await loginPost(third.page);
	expect(missing.status()).toBe(400);
	expect(await missing.text()).toContain('招待コードを入れてください。');
	// ログインの画面から始めた人は、登録の画面に着く。断られた理由は出ない
	await loginOnly(third.page, third.name);
	await expect(third.page).toHaveURL(REGISTER);
	await expect(third.page.getByRole('heading', { level: 1 })).toHaveText('はじめての方の登録');
	await expect(third.page.getByRole('main')).toContainText('このGoogleアカウントは、まだ登録されていません。招待コードを入れると、参加できます。');
	await expect(third.page.getByRole('alert')).toHaveCount(0);

	// ほかの理由で戻ったときは、いままでの文
	await third.page.goto('/login?error=access_denied');
	await expect(third.page.getByRole('alert')).toHaveText('ログインできませんでした。もう一度お試しください。');
	await third.page.goto('/touroku?p=google&error=access_denied');
	await expect(third.page.getByRole('alert')).toHaveText('登録できませんでした。もう一度お試しください。');
	await expect(third.page.getByRole('alert')).toBeFocused();
});

test('基準4：アカウントのある人はコードなしで入れる。ログインしていない人も読める', async ({ browser }, info) => {
	const p = info.project.name;
	// アカウントを作っておく（テスト用のログインは hook を通らない）
	const before = await person(browser, p, 'old');
	await loginAs(before.page, before.name);

	// 別のブラウザで、コードなしで入る
	const again = await person(browser, p, 'old2');
	await loginOnly(again.page, before.name);
	await expect(again.page.getByText(`テスト用のログイン：${before.name}`)).toBeVisible();
	await again.page.goto('/watashi');
	await expect(again.page.getByText(before.name, { exact: true })).toBeVisible();

	// ログインしていない人
	const guest = await person(browser, p, 'guest');
	for (const path of ['/', '/kadai']) {
		const res = await guest.page.goto(path);
		expect(res?.status(), path).toBe(200);
		expect(new URL(guest.page.url()).pathname, path).toBe(path);
	}
});

test('信頼の境界：形の違うコードは Cookie に入れず、400 で欄の下に理由を出す', async ({ browser }, info) => {
	const p = info.project.name;
	const guest = await person(browser, p, 'bad');
	const REASON = '招待コードの形が違います';

	// 形の合うコードを入れておく（使えるかは見ない）
	expect((await loginPost(guest.page, 'ABCDEFGHJKLM')).status()).toBe(303);
	expect((await inviteCookie(guest.context))?.value).toBe('ABCDEFGHJKLM');

	for (const bad of ['ABCDEFGHJKLMN', 'ABCD-EFGH-JK', 'ABCDEF GHJKL', 'ABCDEFGHJKL0', 'ABCDEFGHJKLO', 'ABCDEFGHJKL1', 'ABCDEFGHJKLI', 'ABCDEFGHJK', '<script>x</sc']) {
		const res = await loginPost(guest.page, bad);
		expect(res.status(), bad).toBe(400);
		expect(res.headers()['location'], bad).toBeUndefined();
		expect(setCookies(res).some((c) => c.startsWith('invite=') && !/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c)), bad).toBe(false);
		expect(await res.text(), bad).toContain(REASON);
		// 前に入れた Cookie も消える
		expect(await inviteCookie(guest.context), bad).toBeUndefined();
	}

	// 画面から送ると、欄の下に理由が出る
	await guest.page.goto(`${REGISTER}&next=%2Fkadai`);
	await hydrated(guest.page);
	await guest.page.getByLabel(FIELD, { exact: true }).fill('ABCDEFGHJKLMN');
	for (const box of await guest.page.getByRole('checkbox').all()) await box.check();
	await guest.page.getByRole('button', { name: 'Googleで登録する' }).click();
	const reason = guest.page.getByRole('alert').filter({ hasText: REASON });
	await expect(reason).toBeVisible();
	const after = guest.page.getByLabel(FIELD, { exact: true });
	await expect(after).toHaveAttribute('aria-invalid', 'true');
	// 入れたものと行き先が残り、その欄から直せる
	await expect(after).toHaveValue('ABCDEFGHJKLMN');
	await expect(after).toBeFocused();
	for (const box of await guest.page.getByRole('checkbox').all()) await expect(box).toBeChecked();
	await expect(guest.page.getByRole('link', { name: '別の方法でログインする' })).toHaveAttribute('href', '/login?next=%2Fkadai');
	// 2つの位置は同じ瞬間に測る（別々に測ると、間に文字の読み込みで画面がずれることがある）
	const gap = await after.evaluate((el) => document.getElementById('invite-error')!.getBoundingClientRect().top - el.getBoundingClientRect().bottom);
	expect(gap).toBeGreaterThanOrEqual(0);
	expect(await inviteCookie(guest.context)).toBeUndefined();
});

// Issue #274：招待コードは、時刻では要らなくならない。運営が切り替える
const NEW_YEAR = '2027-01-01T00:00:00+09:00';

test('#274 基準4：1月1日 0:00 を過ぎても、招待コードがなければ登録できない。登録した人は入れる', async ({ browser }, info) => {
	const p = info.project.name;
	const fresh = await person(browser, p, 'jan', undefined, { now: NEW_YEAR });
	expect((await loginPost(fresh.page)).status()).toBe(400);
	expect((await loginPost(fresh.page, 'ABCDEFGHJKLM')).status()).toBe(303);
	await signup(fresh.page, fresh.name);
	await expect(fresh.page).toHaveURL('/touroku?p=google&error=invite_required');
	await expect(fresh.page.getByRole('alert')).toHaveText(REFUSED);
	await fresh.page.goto('/yakusoku');
	await expect(fresh.page.getByRole('main')).toContainText('招待コードを使って、1人で複数のアカウントを作らないでください。');

	const before = await person(browser, p, 'janold');
	await loginAs(before.page, before.name);
	const again = await person(browser, p, 'janold2', undefined, { now: NEW_YEAR });
	await signup(again.page, before.name);
	await expect(again.page.getByText(`テスト用のログイン：${before.name}`)).toBeVisible();
});

test('#274 基準5・6：運営は、確かめてから招待コードを要らなくし、また要るようにできる。記録に残り、画面の説明が合う', async ({ browser }, info) => {
	// 設定はサーバーに1つなので、ほかのテストが使わないサーバー（4175番）で、1回だけ流す。2つの幅は中で見る
	test.skip(info.project.name !== 'pc', '設定が1つなので、片方の幅だけで流す');
	const op = await person(browser, 'pc', 'sw', 'operator', { origin: THREE_ORIGIN });
	const guest = await person(browser, 'pc', 'swguest', undefined, { origin: THREE_ORIGIN });
	const send = (form: Record<string, string>) =>
		op.page.request.post('/kanri?/inviteSwitch', { form, headers: { origin: THREE_ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
	const s = section(op.page);

	/** 招待コードの文が、ログインの画面、登録の画面、お約束と図に、出るか出ないか */
	const expectCopy = async (shown: boolean) => {
		const main = guest.page.getByRole('main');
		for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
			await guest.page.setViewportSize(viewport);
			for (const [path, there] of [['/login', 'ログイン'], ['/yakusoku', '1人1アカウントです。'], [REGISTER, 'β版のお約束と利用規約、プライバシーポリシーに同意します'], [`${REGISTER}&error=invite_required`, 'はじめての方の登録']]) {
				await guest.page.goto(path);
				await expect(main.getByText(there).first()).toBeVisible();
				expect((await main.innerHTML()).includes('招待'), `${path} ${viewport.width}`).toBe(shown);
			}
			await expect(main.getByRole('alert')).toHaveText(shown ? REFUSED : '登録できませんでした。もう一度お試しください。');
		}
	};
	const switchTo = async (button: string) => {
		await op.page.goto('/kanri');
		await hydrated(op.page);
		// 確かめのチェックがないと送れない
		await s.getByRole('button', { name: button }).click();
		await expect(s.getByRole('status')).toHaveCount(0);
		await s.getByRole('checkbox', { name: /ことを確かめました$/ }).check();
		await s.getByRole('button', { name: button }).click();
		await expect(s.getByRole('status')).toHaveText('切り替えました。');
	};

	await expectCopy(true);
	// サーバーでも、確かめと値を見る
	for (const form of [{ required: '0' }, { required: '0', confirm: 'on' }, { required: '2', confirm: '1' }, { confirm: '1' }] as Record<string, string>[]) expect((await send(form)).status()).toBe(400);
	// 同じ状態への切り替えは断り、記録しない
	expect((await send({ required: '1', confirm: '1' })).status()).toBe(409);
	const log = guest.page.getByRole('region', { name: '招待コードの切り替え' });
	await guest.page.goto('/unei');
	await expect(log).toHaveCount(0);
	await expect(guest.page.getByRole('region', { name: 'まだ記録のないもの' })).toContainText('「招待コードの切り替え」');

	try {
		await switchTo('招待コードを要らなくする');
		await expect(s).toContainText('いまは、だれでも招待コードなしで新しく登録できます。');
		await expectCopy(false);
		// お約束への同意だけで登録できる。古い画面から送られたコードは、使えない形でも見ない（Cookie にも入れない）
		await signup(guest.page, guest.name);
		await expect(guest.page).toHaveURL('/touroku?p=google&error=agreement_required');
		expect((await loginPost(guest.page, 'ABC', THREE_ORIGIN)).status()).toBe(303);
		expect((await guest.context.cookies(THREE_ORIGIN)).some((c) => c.name === 'invite')).toBe(false);
		await signup(guest.page, guest.name);
		await expect(guest.page.getByText(`テスト用のログイン：${guest.name}`)).toBeVisible();
	} finally {
		await send({ required: '1', confirm: '1' });
	}
	await op.page.goto('/kanri');
	await expect(s).toContainText('いまは、招待コードを持っている人だけが新しく登録できます。');
	await guest.page.goto('/unei');
	const rows = log.getByRole('row').filter({ hasText: '新しい登録に' });
	await expect(rows).toHaveCount(2);
	await expect(rows.nth(0)).toContainText('招待コードを要るようにした');
	await expect(rows.nth(1)).toContainText('招待コードを要らなくした');
	await expect(rows.nth(0)).toContainText('運営');
	await expect(log).not.toContainText(op.name);
	const other = await person(browser, 'pc', 'swafter', undefined, { origin: THREE_ORIGIN });
	expect((await loginPost(other.page, undefined, THREE_ORIGIN)).status()).toBe(400);
});
