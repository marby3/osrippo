// Issue #200 β版のお約束と同意（受入基準と決めたことは Issue #198 の「β版のお約束と同意」の節）
import { expect, test, type APIResponse, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { ORIGIN, loginAs, newUser, postIssue, postIssueRequest, supportRequest, holdScripts } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});

const VERSION = 'beta-7';
const REGISTER = '/touroku?p=google';

let serial = 0;
/** 幅ごと・人ごとに別の回線（IP）と名前にする。agreed: false はお約束に同意していない人 */
async function person(browser: Browser, p: string, who: string, opts: { role?: 'operator'; agreed?: boolean; login?: boolean } = {}) {
	const n = ++serial;
	const name = `yk-${who}-${p}-${Date.now() % 1e7}${n}`;
	const u = await newUser(browser, { ip: `10.200.${p === 'sp' ? 1 : 2}.${n % 250}` });
	contexts.push(u.context);
	if (opts.agreed === false) {
		await u.page.goto(`/test-login?name=${encodeURIComponent(name)}&days=2&agreed=0`);
		await expect(u.page.getByText(`テスト用のログイン：${name}`)).toBeVisible();
	} else if (opts.login !== false) {
		await loginAs(u.page, name, 2, opts.role);
	}
	return { ...u, name };
}

const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
const post = (page: Page, path: string, form: Record<string, string>) =>
	page.request.post(path, { form, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });

/** 運営の画面で招待コードを作り、作ったコードを返す */
async function createInvites(op: Page, count: number): Promise<string[]> {
	await op.goto('/kanri');
	await hydrated(op);
	const s = op.getByRole('region', { name: '招待コード' });
	await s.getByLabel('作る数（1〜20）').fill(String(count));
	await s.getByRole('button', { name: '招待コードを作る' }).click();
	const done = s.getByRole('status');
	await expect(done).toContainText('作りました');
	const codes = (await done.innerText()).match(/[A-HJ-NP-Z2-9]{12}/g) ?? [];
	expect(codes).toHaveLength(count);
	return codes;
}

/** はじめての方の登録のフォーム（Issue #275）と同じ POST（提供元へは行かない。リダイレクトを追わない） */
async function loginPost(page: Page, form: { invite?: string; agree?: string; records?: string }): Promise<APIResponse> {
	await page.goto(REGISTER);
	return post(page, REGISTER, { 'cf-turnstile-response': 'test-pass', ...form });
}

const setCookies = (res: APIResponse) =>
	res
		.headersArray()
		.filter((h) => h.name.toLowerCase() === 'set-cookie')
		.map((h) => h.value);
const cookieOf = async (context: BrowserContext, name: string) => (await context.cookies(ORIGIN)).find((c) => c.name === name);

/** テスト用のログインで新しく登録する（Better Auth の hook を通る） */
const signup = (page: Page, name: string) => page.goto(`/test-login?signup=1&from=touroku&name=${encodeURIComponent(name)}`);

const today = () => {
	const d = new Date(Date.now() + 9 * 60 * 60 * 1000);
	return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
};

const AGREE_LABEL = 'β版のお約束と利用規約、プライバシーポリシーに同意します';
const RECORDS_LABEL = '票と立場の記録を集め、プライバシーポリシーの目的に使うことに同意します';
const AGREE_REQUIRED = '3つの文書を読んで、チェックを入れてください。';
const AGREE_REFUSED = '同意を確かめられませんでした。2つのチェックを入れて、もう一度お試しください。';
/** 2つのチェックを入れて同意する */
async function agreeOn(page: Page) {
	await page.getByLabel(AGREE_LABEL).check();
	await page.getByLabel(RECORDS_LABEL).check();
	await page.getByRole('button', { name: '同意する' }).click();
}
const UNKNOWN_VERSION = 'お約束が新しくなりました。読み直してから、もう一度同意してください。';

test('基準1：/yakusoku でお約束が読め、フッターからリンクがある', async ({ browser }, info) => {
	const p = info.project.name;
	const guest = await person(browser, p, 'guest', { login: false });

	// ログインしていなくても、どの画面のフッターからも行ける
	for (const path of ['/', '/kadai']) {
		await guest.page.goto(path);
		// スマホは「きまり」からメニューの画面の組へ（Issue #365）
		if (p === 'sp') await guest.page.getByRole('contentinfo').getByRole('link', { name: 'きまり', exact: true }).click();
		const link = guest.page.getByRole(p === 'sp' ? 'main' : 'contentinfo').getByRole('link', { name: 'β版のお約束' });
		await expect(link, path).toHaveAttribute('href', '/yakusoku');
	}
	await guest.page.getByRole(p === 'sp' ? 'main' : 'contentinfo').getByRole('link', { name: 'β版のお約束' }).click();
	await expect(guest.page).toHaveURL('/yakusoku');
	await expect(guest.page.getByRole('heading', { name: 'β版のお約束', level: 1 })).toBeVisible();

	// 7項目（文は Issue #291 で確かめたもの）
	const items = guest.page.getByRole('main').getByRole('listitem');
	await expect(items).toHaveCount(7);
	await expect(items.nth(0)).toContainText('国会・政府とは関係のない非公式のゲームです');
	await expect(items.nth(0)).toContainText('IF法律は架空のものです');
	await expect(items.nth(1)).toContainText('期間は、2027年1月31日までを目標にしています。延びることがあります。予告なく仕様を変えたり、データを消したりすることがあります');
	await expect(items.nth(2)).toContainText('CC BY 4.0');
	await expect(items.nth(2)).toContainText('オープンソース立法府 投稿者一同');
	await expect(items.nth(2)).toContainText('公開した投稿は、あとで消しても、すでにコピーされたものは取り消せません');
	await expect(items.nth(3)).toContainText('運営は投稿を非表示にできます');
	await expect(items.nth(4)).toHaveText('1人1アカウントです。招待コードを使って、1人で複数のアカウントを作らないでください。');
	await expect(items.nth(5)).toContainText('法律の助言ではありません');
	await expect(items.nth(6)).toContainText('β版を終えるときに、正式な利用規約とプライバシーポリシーに切り替え');

	// ログインしていない人には、同意のボタンを出さない
	await expect(guest.page.getByRole('button', { name: '同意する' })).toHaveCount(0);
	// 版の内部の名前は出さない
	await expect(guest.page.getByRole('main')).not.toContainText(VERSION);
});

test('基準2：新規登録は、お約束に同意しないと進めない。同意した版と日時が記録される', async ({ browser }, info) => {
	const p = info.project.name;
	const op = await person(browser, p, 'op', { role: 'operator' });
	const [code, code2] = await createInvites(op.page, 2);

	// 同意の欄は、招待コードの欄の下、ボタンの上。お約束のページへのリンクがある
	const guest = await person(browser, p, 'a', { login: false });
	await guest.page.goto(REGISTER);
	await hydrated(guest.page);
	const invite = await guest.page.getByLabel('招待コード', { exact: true }).boundingBox();
	const agree = guest.page.getByLabel(AGREE_LABEL);
	for (const box of [agree, guest.page.getByLabel(RECORDS_LABEL)]) {
		await expect(box).toHaveAttribute('type', 'checkbox');
		await expect(box).not.toBeChecked();
	}
	const agreeBox = await agree.boundingBox();
	const google = await guest.page.getByRole('button', { name: 'Googleで登録する' }).boundingBox();
	expect(invite && agreeBox && invite.y + invite.height <= agreeBox.y).toBe(true);
	expect(agreeBox && google && agreeBox.y + agreeBox.height <= google.y).toBe(true);
	for (const [name, href] of [['β版のお約束', '/yakusoku'], ['利用規約', '/kiyaku'], ['プライバシーポリシー', '/privacy']]) {
		const link = guest.page.getByRole('main').getByRole('link', { name, exact: true });
		await expect(link).toHaveAttribute('href', href);
		await expect(link).toHaveAttribute('target', '_blank');
	}

	// 招待コードを入れても、同意がなければ断る（提供元へ送らず、Cookie も入れない）
	const refused = await loginPost(guest.page, { invite: code });
	expect(refused.status()).toBe(400);
	expect(refused.headers()['location']).toBeUndefined();
	expect(await refused.text()).toContain(AGREE_REQUIRED);
	expect(await cookieOf(guest.context, 'invite')).toBeUndefined();
	expect(await cookieOf(guest.context, 'agree')).toBeUndefined();

	// 画面から送っても、理由が出る
	await guest.page.goto(REGISTER);
	await hydrated(guest.page);
	await guest.page.getByLabel('招待コード', { exact: true }).fill(code);
	await guest.page.getByRole('button', { name: 'Googleで登録する' }).click();
	await expect(guest.page.getByRole('alert').filter({ hasText: AGREE_REQUIRED })).toBeVisible();

	// 同意して登録すると通る。同意は短い期限の Cookie で運ぶ
	const res = await loginPost(guest.page, { invite: code, agree: VERSION, records: VERSION });
	expect(res.status()).toBe(303);
	const cookie = setCookies(res).find((c) => c.startsWith('agree='));
	expect(cookie).toContain(`agree=${VERSION};`);
	expect(cookie).toMatch(/;\s*HttpOnly/i);
	expect(cookie).toMatch(/;\s*Secure/i);
	expect(cookie).toMatch(/;\s*SameSite=Lax/i);
	expect(cookie).toMatch(/;\s*Max-Age=600/i);
	await signup(guest.page, guest.name);
	await expect(guest.page.getByText(`テスト用のログイン：${guest.name}`)).toBeVisible();
	// 登録したら Cookie は消える
	expect(await cookieOf(guest.context, 'agree')).toBeUndefined();
	// 同意の記録：お約束のページに同意した日が出て、書き込みはお約束のページへ送られない
	await guest.page.goto('/yakusoku');
	await expect(guest.page.getByRole('main')).toContainText(`${today()}に、お約束と利用規約、プライバシーポリシーに同意しました。`);
	await expect(guest.page.getByRole('button', { name: '同意する' })).toHaveCount(0);
	await postIssue(guest.page, { title: `同意して登録した人の課題 ${p}-${Date.now()}` });

	// 同意の Cookie がないまま提供元から戻っても、登録しない（招待コードは使わない）
	const other = await person(browser, p, 'b', { login: false });
	expect((await loginPost(other.page, { invite: code2, agree: VERSION, records: VERSION })).status()).toBe(303);
	await other.context.clearCookies({ name: 'agree' });
	await signup(other.page, other.name);
	await expect(other.page).toHaveURL('/touroku?p=google&error=agreement_required');
	await expect(other.page.getByRole('alert')).toHaveText(AGREE_REFUSED);
	// コードは残っているので、同意すれば同じコードで登録できる
	expect((await loginPost(other.page, { invite: code2, agree: VERSION, records: VERSION })).status()).toBe(303);
	await signup(other.page, other.name);
	await expect(other.page.getByText(`テスト用のログイン：${other.name}`)).toBeVisible();

	// すでにアカウントのある人は、チェックなしで入れる
	const again = await person(browser, p, 'c', { login: false });
	expect((await post(again.page, '/login?/google', { next: '/', 'cf-turnstile-response': 'test-pass' })).status()).toBe(303);
	await again.page.goto(`/test-login?signup=1&name=${encodeURIComponent(guest.name)}`);
	await expect(again.page.getByText(`テスト用のログイン：${guest.name}`)).toBeVisible();
});

test('基準3：同意していない人が書き込もうとすると、お約束のページへ案内され、同意すると元の画面に戻る', async ({ browser }, info) => {
	const p = info.project.name;
	const author = await person(browser, p, 'author');
	const id = await postIssue(author.page, { title: `お約束のテストの課題 ${p}-${Date.now()}` });

	const u = await person(browser, p, 'new', { agreed: false });
	// 読むだけの画面は、同意していなくても開ける
	for (const path of ['/', `/kadai/${id}`, '/kadai']) {
		const res = await u.page.goto(path);
		expect(res?.status(), path).toBe(200);
		expect(new URL(u.page.url()).pathname, path).toBe(path);
	}
	// 書く画面は、開く前にお約束のページへ（書いた文が消えないように）
	await u.page.goto('/kadai/kaku');
	await expect(u.page).toHaveURL('/yakusoku?next=%2Fkadai%2Fkaku');

	// フォームの送信も断り、お約束のページへ送る
	const sent = await supportRequest(u.page, id, undefined);
	expect(sent.status()).toBe(303);
	expect(sent.headers()['location']).toBe(`/yakusoku?next=%2Fkadai%2F${id}`);
	const issue = await postIssueRequest(u.page, { title: `同意していない人の課題 ${p}` });
	expect(issue.status()).toBe(303);
	expect(issue.headers()['location']).toBe('/yakusoku?next=%2Fkadai%2Fkaku');

	// 画面で「わかる」を押すと、お約束のページへ
	await u.page.goto(`/kadai/${id}`);
	await hydrated(u.page);
	const wakaru = u.page.getByRole('button', { name: /^わかる/ });
	await expect(wakaru).toHaveText(/わかる\s*0$/);
	await wakaru.click();
	await expect(u.page).toHaveURL(`/yakusoku?next=%2Fkadai%2F${id}`);
	await expect(u.page.getByRole('heading', { name: 'β版のお約束', level: 1 })).toBeVisible();
	await expect(u.page.getByText('書き込む前に、次の2つへの同意をお願いします。')).toBeVisible();

	// 同意すると元の画面に戻り、書き込める
	await agreeOn(u.page);
	await expect(u.page).toHaveURL(`/kadai/${id}`);
	await expect(wakaru).toHaveText(/わかる\s*0$/);
	await wakaru.click();
	await expect(wakaru).toHaveText(/わかる\s*1$/);
	await expect(wakaru).toHaveAttribute('aria-pressed', 'true');
	await u.page.goto('/kadai/kaku');
	await expect(u.page).toHaveURL('/kadai/kaku');
	await u.page.goto('/yakusoku');
	await expect(u.page.getByRole('main')).toContainText(`${today()}に、お約束と利用規約、プライバシーポリシーに同意しました。`);
});

test('信頼の境界：戻り先は外へ出さず、知らない版の同意は断る', async ({ browser }, info) => {
	const p = info.project.name;
	const u = await person(browser, p, 'edge', { agreed: false });

	// 知らない版・形の違う版は断り、記録しない
	for (const version of ['beta-0', 'beta-6', 'BETA-7', ` ${VERSION}`, '', '<script>x</script>']) {
		const res = await post(u.page, '/yakusoku', { agree: version, records: VERSION, next: '/kadai' });
		expect(res.status(), version).toBe(400);
		expect(res.headers()['location'], version).toBeUndefined();
		expect(await res.text(), version).toContain(UNKNOWN_VERSION);
	}
	const still = await postIssueRequest(u.page, { title: `版を断られた人の課題 ${p}` });
	expect(still.status()).toBe(303);
	expect(still.headers()['location']).toBe('/yakusoku?next=%2Fkadai%2Fkaku');

	// 外へ向けた戻り先は、ページにも入れず、同意したあとはホームへ
	await u.page.goto(`/yakusoku?next=${encodeURIComponent('https://evil.example/')}`);
	await hydrated(u.page);
	await expect(u.page.locator('input[name="next"]')).toHaveValue('/');
	await agreeOn(u.page);
	await expect(u.page).toHaveURL(`${ORIGIN}/`);

	for (const next of ['https://evil.example/', '//evil.example', '/\\evil.example', '/.//evil.example', 'javascript:alert(1)', 'evil.example']) {
		const res = await post(u.page, '/yakusoku', { agree: VERSION, records: VERSION, next });
		expect(res.status(), next).toBe(303);
		expect(res.headers()['location'], next).toBe('/');
	}

	// ログインしていない人の同意は、ログインへ送る
	const guest = await person(browser, p, 'edge-guest', { login: false });
	await guest.page.goto('/yakusoku');
	const res = await post(guest.page, '/yakusoku', { agree: VERSION, records: VERSION, next: '/kadai' });
	expect(res.status()).toBe(303);
	expect(res.headers()['location']).toBe('/login?next=%2Fyakusoku');

	// 登録の画面：同意の欄に版でない値を送っても、同意としない
	for (const agree of ['on', 'beta-6', '1']) {
		const r = await loginPost(guest.page, { invite: 'ABCDEFGHJKLM', agree, records: VERSION });
		expect(r.status(), agree).toBe(400);
		expect(await r.text(), agree).toContain(AGREE_REQUIRED);
		expect(await cookieOf(guest.context, 'agree'), agree).toBeUndefined();
	}

	// テスト用のログインの agreed は 0 か 1 だけ
	const bad = await guest.page.goto(`/test-login?name=${encodeURIComponent(`${u.name}-x`)}&agreed=yes`);
	expect(bad?.status()).toBe(400);
});

test('#291 基準3：β版の利用規約とプライバシーポリシーを、だれでも読める。横にはみ出さない', async ({ browser }, info) => {
	const guest = await person(browser, info.project.name, 'yomu', { login: false });
	const docs = [
		['/kiyaku', 'β版 利用規約', ['2027年1月31日までを目標', 'CC BY 4.0', '保護者の同意', '求めがあれば遅滞なくお知らせします']],
		['/privacy', 'β版 プライバシーポリシー', ['票と、賛成寄り', 'Cloudflare', '7日（使っているあいだは延びます）', '最長30日', 'もっと早く消す仕組みは、まだありません']]
	] as const;
	for (const [path, heading, words] of docs) {
		expect((await guest.page.goto(path))?.status()).toBe(200);
		await expect(guest.page.getByRole('heading', { level: 1 })).toHaveText(heading);
		for (const w of words) await expect(guest.page.getByRole('main')).toContainText(w);
		await expect(guest.page.getByRole('main')).not.toContainText('【');
		expect(await guest.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
	}
});

test('#291 基準5：ログインの直後の同意の画面は、同意していなければ出て、同意すると行き先へ。同意済みなら出さない。しなくても読める', async ({ browser }, info) => {
	const u = await person(browser, info.project.name, 'login', { agreed: false });
	const gate = '/yakusoku?next=%2Fhourei&login=1';
	await u.page.goto(gate);
	await expect(u.page).toHaveURL(gate);
	await expect(u.page.getByRole('main')).toContainText('同意しなくても、読むことはできます。');
	// 片方だけでは進めない。入れたほうは残る
	await hydrated(u.page);
	await u.page.getByLabel(AGREE_LABEL).check();
	await u.page.getByRole('button', { name: '同意する' }).click();
	await expect(u.page.getByRole('alert')).toHaveText('この同意も要ります。チェックを入れてください。');
	await expect(u.page.getByLabel(AGREE_LABEL)).toBeChecked();
	await u.page.goto('/kadai');
	await expect(u.page).toHaveURL('/kadai');
	await u.page.goto(gate);
	await agreeOn(u.page);
	await expect(u.page).toHaveURL('/hourei');
	await u.page.goto(gate);
	await expect(u.page).toHaveURL('/hourei');
	await u.page.goto(`/yakusoku?login=1&next=${encodeURIComponent('https://evil.example/')}`);
	await expect(u.page).toHaveURL(`${ORIGIN}/`);
});

/** PC のフッターのリンク */
const FOOTER = {
	きまり: ['β版のお約束', '利用規約', 'プライバシーポリシー'],
	このサイト: ['お問い合わせ・削除依頼', '更新履歴', 'このサイトのプログラム（GitHub）'],
	ほかの画面: ['委員会', '遊び方', '法案の書き方', '運営の記録']
};

test('#365 基準1：スマホのフッターは、見出しなしで、非公式の1行とリンクが2行以内に収まる', async ({ page }, info) => {
	test.skip(info.project.name !== 'sp', 'スマホの案（SpFooter）');
	await page.goto('/');
	const footer = page.getByRole('contentinfo');
	await expect(footer.getByText('国会・政府とは無関係の非公式サービスです')).toBeVisible();
	await expect(footer.getByRole('heading')).toHaveCount(0);
	const rows = new Set<number>();
	await expect(footer.getByRole('link')).toHaveText(['きまり', 'お問い合わせ']);
	await expect(footer.getByRole('link', { name: 'きまり' })).toHaveAttribute('href', '/menu#menu-rules');
	for (const name of ['きまり', 'お問い合わせ・削除依頼']) {
		const box = (await footer.getByRole('link', { name, exact: true }).boundingBox())!;
		expect(box.height, name).toBeGreaterThanOrEqual(44);
		rows.add(Math.round(box.y));
	}
	expect(rows.size).toBeLessThanOrEqual(2);
	expect((await footer.boundingBox())!.height).toBeLessThanOrEqual(140);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('#365 基準2：PC のフッターは「きまり」「このサイト」「ほかの画面」の3組が横に並ぶ', async ({ page }, info) => {
	test.skip(info.project.name !== 'pc', 'PC の案（PcFooter）');
	await page.goto('/');
	const footer = page.getByRole('contentinfo');
	const boxes = [];
	for (const [name, links] of Object.entries(FOOTER)) {
		const nav = footer.getByRole('navigation', { name, exact: true });
		await expect(nav.getByRole('link')).toHaveText(links);
		boxes.push((await nav.boundingBox())!);
	}
	for (const i of [1, 2]) {
		expect(boxes[i].x).toBeGreaterThan(boxes[i - 1].x + boxes[i - 1].width);
		expect(Math.abs(boxes[i].y - boxes[0].y)).toBeLessThan(1);
	}
	const hrefs = await footer.getByRole('navigation', { name: 'ほかの画面', exact: true }).getByRole('link').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
	expect(hrefs).toEqual(['/iinkai', '/asobikata', '/houan/kakikata', '/unei']);
	await expect(footer).toContainText('国会・政府とは無関係の非公式サービスです');
});

test('#290：画面の準備が終わる前に入れた同意のチェックと招待コードが、準備のあとも残る', async ({ browser }, info) => {
	const u = await person(browser, info.project.name, 'hayai', { agreed: false });
	const releaseAgree = await holdScripts(u.page);
	await u.page.goto('/yakusoku', { waitUntil: 'domcontentloaded' });
	await u.page.getByLabel(AGREE_LABEL).check();
	await u.page.getByLabel(RECORDS_LABEL).check();
	await expect(u.page.locator('body[data-hydrated]')).toHaveCount(0);
	releaseAgree();
	await hydrated(u.page);
	await expect(u.page.getByLabel(AGREE_LABEL)).toBeChecked();
	await expect(u.page.getByLabel(RECORDS_LABEL)).toBeChecked();

	const guest = await person(browser, info.project.name, 'hayai2', { login: false });
	const releaseSignup = await holdScripts(guest.page);
	await guest.page.goto(REGISTER, { waitUntil: 'domcontentloaded' });
	await guest.page.getByRole('textbox', { name: '招待コード' }).fill('ABCDEFGHJKLM');
	await guest.page.getByLabel(AGREE_LABEL).check();
	await guest.page.getByLabel(RECORDS_LABEL).check();
	await expect(guest.page.locator('body[data-hydrated]')).toHaveCount(0);
	releaseSignup();
	await hydrated(guest.page);
	await expect(guest.page.getByRole('textbox', { name: '招待コード' })).toHaveValue('ABCDEFGHJKLM');
	await expect(guest.page.getByLabel(AGREE_LABEL)).toBeChecked();
	await expect(guest.page.getByLabel(RECORDS_LABEL)).toBeChecked();
});
