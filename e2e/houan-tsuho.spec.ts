// Issue #231 の A：法案の通報と非表示（設計書 docs/spec/231.md）。委員長と理事が扱えないことは ronten.spec.ts の基準2。決まりの中身は src/lib/server/bill-moderation.test.ts と hidden-*.test.ts
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { billRequest, billSupportRequest, createAmendBill, ifTarget, IF_LAW, issueWithSolutions, newUser, ORIGIN, postIssue, proposeRequest, type IfTarget } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
test.use({ actionTimeout: 15_000 });
// 漏れのテストは、投票する人を10人作り、たくさんのページを開くので重い
test.beforeEach(() => test.setTimeout(420_000));

const stamp = () => Date.now() % 1e8;
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
/**
 * 基準ごと・幅ごとに別の年を使う（2901年まではほかのテストが使っている）。
 * 基準2（group 1）は、Cron の試験用の入口が2189年までしか受け付けないので、空いている2152年と2153年
 */
const monthOf = (w: string, group: number) => `${(group === 1 ? 2152 : 2950 + group * 2) + (w === 'sp' ? 0 : 1)}-05`;
const shift = (month: string, n: number) => month.replace(/-05$/, `-${String(5 + n).padStart(2, '0')}`);
const at = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}T09:00:00+09:00`;
/** IF_LAW の条の位置（if-sekai.spec.ts が空けている所） */
const slot = (w: string) => (w === 'sp' ? 11 : 13);

type User = { page: Page; setNow: (now: string) => Promise<void> };

function setup(browser: Browser, w: string, group: number) {
	const month = monthOf(w, group);
	const label = `h${group}${w}${stamp()}`;
	let seq = 0;
	const nextIp = () => `10.${w === 'sp' ? 180 : 181}.${group}.${++seq}`;
	const person = async (now: string, opts: { days?: number; role?: 'moderator' | 'operator' } = {}): Promise<User> => {
		const address = nextIp();
		const u = await newUser(browser, { name: `u${seq}-${label}`, ip: address, days: opts.days ?? 8, role: opts.role });
		contexts.push(u.context);
		const setNow = (t: string) => u.context.setExtraHTTPHeaders({ 'x-test-ip': address, 'x-test-now': t });
		await setNow(now);
		return { page: u.page, setNow };
	};
	const guest = async (now: string): Promise<User> => {
		const address = nextIp();
		const context = await browser.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { 'x-test-ip': address, 'x-test-now': now } });
		contexts.push(context);
		return { page: await context.newPage(), setNow: (t) => context.setExtraHTTPHeaders({ 'x-test-ip': address, 'x-test-now': t }) };
	};
	/** 下書きの法案。課題と解決策の文には題名を入れない（漏れのテストで、法案の題名だけを探すため） */
	async function draft(title: string, now: string, body?: string, target?: IfTarget) {
		const a = await person(now);
		const { ids, issueId } = await issueWithSolutions(a.page, `${label} ${seq}`, [`解決策 ${label} ${seq}`]);
		const path = await createAmendBill(a.page, title, ids[0], body === undefined ? {} : { 'body.0': body, affected: `${title} の影響`, sideEffects: `${title} の副作用` }, target);
		return { a, path, issueId, id: path.replace('/houan/', '') };
	}
	async function propose(a: User, path: string, backers: User[]) {
		for (const u of backers) {
			const res = await billSupportRequest(u.page, path, { op: 'add', rev: '1' });
			expect(res.status(), await res.text()).toBe(200);
		}
		const res = await proposeRequest(a.page, path);
		expect(res.status(), await res.text()).toBe(200);
	}
	return { month, label, person, guest, draft, propose };
}

const report = (u: User, path: string, form: Record<string, string> = {}) => billRequest(u.page, `${path}?/reportBill`, form);
/** 画面（JS あり）から送ったときの返事 */
const actionResult = async (u: User, url: string, form: Record<string, string>) =>
	(await (await u.page.request.post(url, { form, headers: { origin: ORIGIN, accept: 'application/json', 'x-sveltekit-action': 'true' } })).json()) as { type: string; status: number };
const staffRequest = (u: User, action: 'hideBill' | 'restoreBill', form: Record<string, string>) =>
	u.page.request.post(`/kanri?/${action}`, { form, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
const HIDDEN = '運営が非表示にした法案';

test('基準1・3：法案のページから通報でき、3人で下書きが隠れる。運営が戻し、手でも隠せて、/unei と提出者の通知につながる。扱えない人は開けない', async ({ browser }, info) => {
	const s = setup(browser, info.project.name, 0);
	const now = at(s.month, 5);
	const title = `通報される法案 ${s.label}`;
	const { a, path, id } = await s.draft(title, now);
	const involved = await s.person(now, { role: 'moderator' });
	expect((await billSupportRequest(involved.page, path, { op: 'add', rev: '1' })).status()).toBe(200);

	// 画面から通報できる。自分の法案には出ない。ログインしていなければログインへ
	const r1 = await s.person(now);
	await r1.page.goto(path);
	await hydrated(r1.page);
	await r1.page.getByText('この法案を通報する', { exact: true }).click();
	await r1.page.getByRole('radio', { name: '人への攻撃・差別' }).check();
	await r1.page.getByRole('button', { name: '通報する', exact: true }).click();
	await expect(r1.page.getByText('通報を受け付けました')).toBeVisible();
	await r1.page.reload();
	await expect(r1.page.getByText('通報済みです')).toBeVisible();
	await a.page.goto(path);
	await expect(a.page.getByRole('heading', { level: 1, name: title })).toBeVisible();
	await expect(a.page.getByText('この法案を通報する')).toHaveCount(0);
	const guest = await s.guest(now);
	await guest.page.goto(path);
	await guest.page.getByRole('button', { name: 'この法案を通報する' }).click();
	await expect(guest.page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path)}`));

	// 登録から24時間たっていない人の通報は数えない。別々の3人目で隠れる
	// （登録した日は本物の時計で決まるので、この人だけ本物の時刻で送る）
	expect((await report(await s.person(new Date().toISOString(), { days: 0 }), path, { reason: 'spam' })).status()).toBe(200);
	expect((await report(await s.person(now), path, { reason: 'attack' })).status()).toBe(200);
	const viewer = await s.person(now);
	await viewer.page.goto(path);
	await expect(viewer.page.getByRole('heading', { level: 1, name: title })).toBeVisible();
	// 3人目：通報したことで隠れるので、JS がないときは、代わりのページへ送られる。そこでも受け付けたことが分かる
	const third = await s.person(now);
	const sent = await report(third, path, { reason: 'attack' });
	expect(sent.status()).toBe(303);
	expect(sent.headers()['location']).toBe(`${path}/hihyoji`);
	await third.page.goto(path);
	await expect(third.page.getByRole('heading', { level: 1, name: HIDDEN })).toBeVisible();
	await expect(third.page.getByText('通報済みです')).toBeVisible();
	await viewer.page.goto(path);
	await expect(viewer.page.getByRole('heading', { level: 1, name: HIDDEN })).toBeVisible();
	await expect(viewer.page.getByText('通報済みです')).toHaveCount(0);
	await expect(viewer.page.getByText('この法案は通報により非表示になっています')).toBeVisible();
	await expect(viewer.page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
	// 隠れたあとの操作は断る（画面から送ったときの返事。JS がないときは、代わりのページへ送られる）
	for (const [action, form] of [['support', { op: 'add', rev: '1' }], ['reportBill', { reason: 'attack' }]] as const) {
		expect(await actionResult(viewer, `${path}?/${action}`, form), action).toMatchObject({ type: 'failure', status: 403 });
		const plain = await billRequest(viewer.page, `${path}?/${action}`, form);
		expect([plain.status(), plain.headers()['location']], action).toEqual([303, `${path}/hihyoji`]);
	}

	// 提出者：通知から法案のページへ。中身と理由を読める
	await a.page.goto('/tsuchi');
	await a.page.getByRole('link', { name: /法案が非表示になりました/ }).first().click();
	await expect(a.page).toHaveURL(new RegExp(`${path}$`));
	await expect(a.page.getByRole('heading', { level: 1, name: title })).toBeVisible();
	await expect(a.page.getByText('この法案は通報により非表示になっています')).toBeVisible();

	// 運営：一覧から戻す
	const staff = await s.person(now, { role: 'operator' });
	await staff.page.goto('/kanri');
	const row = staff.page.getByRole('region', { name: '通報を受けた法案' }).locator('article').filter({ hasText: title });
	await expect(row.getByText('通報 4件（数えたもの 3件）')).toBeVisible();
	await row.getByLabel('表示に戻すメモ').fill(`問題がなかった ${s.label}`);
	await row.getByRole('button', { name: '表示に戻す' }).click();
	await expect(row.getByText('表示に戻した', { exact: true })).toBeVisible();
	await viewer.page.goto(path);
	await expect(viewer.page.getByRole('heading', { level: 1, name: title })).toBeVisible();

	// 法案のページのリンクから、理由とメモを付けて隠す
	await staff.page.goto(path);
	await staff.page.getByRole('link', { name: '運営として対応する' }).click();
	await expect(staff.page).toHaveURL(new RegExp(`/kanri\\?bill=${id}$`));
	const focus = staff.page.getByRole('region', { name: '通報を受けた法案' }).locator('article').first();
	await expect(focus).toContainText(title);
	await focus.getByLabel('非表示にする理由').selectOption('spam');
	await focus.getByLabel('非表示にするメモ').fill(`宣伝だった ${s.label}`);
	await focus.getByRole('button', { name: '非表示にする' }).click();
	await expect(focus.getByRole('button', { name: '表示に戻す' })).toBeVisible();
	await viewer.page.goto(path);
	await expect(viewer.page.getByText('この法案は運営の確認により非表示になっています（理由：宣伝・荒らし）')).toBeVisible();

	// 記録：題名は出さず、番号とページへのリンク
	await viewer.page.goto('/unei');
	const log = viewer.page.getByRole('region', { name: '法案と、その質疑・修正案・専門家の解説への対応' });
	for (const memo of [`問題がなかった ${s.label}`, `宣伝だった ${s.label}`]) {
		const logRow = log.locator('tr').filter({ hasText: memo });
		await expect(logRow.getByRole('link', { name: `法案 #${id}`, exact: true })).toHaveAttribute('href', path);
		await expect(logRow.getByText('法案', { exact: true })).toBeVisible();
	}
	await expect(viewer.page.getByRole('main')).not.toContainText(title);

	// 扱えない人：関わった運営（賛同した）と、参加者
	await involved.page.goto('/kanri');
	await expect(involved.page.getByRole('region', { name: 'いま対応が要るもの' })).toBeVisible();
	await expect(involved.page.getByText(title)).toHaveCount(0);
	expect((await involved.page.request.get(`/kanri?bill=${id}`)).status()).toBe(404);
	const refused = await staffRequest(involved, 'restoreBill', { bill: id, note: 'x' });
	expect(refused.status()).toBe(403);
	expect(await refused.text()).toContain('関わった法案には対応できません');
	await involved.page.goto(path);
	await expect(involved.page.getByRole('heading', { level: 1, name: HIDDEN })).toBeVisible();
	expect((await viewer.page.request.get(`/kanri?bill=${id}`)).status()).toBe(404);
	expect((await staffRequest(viewer, 'restoreBill', { bill: id, note: 'x' })).status()).toBe(404);

	// 戻すと、提出者に題名つきで知らせる
	expect((await staffRequest(staff, 'restoreBill', { bill: id, note: '戻す' })).status()).toBe(200);
	await a.page.goto('/tsuchi');
	await expect(a.page.getByRole('link', { name: new RegExp(`${title}.*表示に戻りました`) }).first()).toBeVisible();
});

test('基準2：非表示の法案の題名と中身は、採決の間も、IF世界の法律になったあとも、どのページとページのデータと公開ミラーにも出ない。戻すと出る', async ({ browser }, info) => {
	const w = info.project.name;
	const s = setup(browser, w, 1);
	const day5 = at(s.month, 5);
	const day22 = at(s.month, 22);
	const next = shift(s.month, 1);
	const later = at(next, 3);
	/** 題名、条文、影響、新法の法令名に入れる、ほかに出ない文字列 */
	const secret = `himitsu${s.label}`;

	const backers = [await s.person(day5), await s.person(day5), await s.person(day5)];
	const target = await ifTarget(backers[0].page, slot(w));
	const amend = await s.draft(`${secret} の法案`, day5, `${secret} の条文`, target);
	await s.propose(amend.a, amend.path, backers);
	// 新法
	const author = await s.person(day5);
	const base = await issueWithSolutions(author.page, `${s.label} 新法`, [`解決策 ${s.label} 新法`]);
	const enacted = await billRequest(author.page, '/houan/kaku', {
		kind: 'enact',
		title: `${secret} の新法の法案`,
		newTitle: `${secret}保護法`,
		'op.0': 'add',
		'num.0': '1',
		// 第1条の見出しは「（目的）」と決まっているので、見出しの漏れは第2条で見る
		'caption.0': '（目的）',
		'body.0': `この法律は、${secret}を守ることを目的とする。`,
		'op.1': 'add',
		'num.1': '2',
		'caption.1': `（${secret}）`,
		'body.1': `${secret}は、大切にする。`,
		affected: `${secret} の影響`,
		sideEffects: `${secret} の副作用`,
		solution: base.ids[0],
		'cf-turnstile-response': 'test-pass'
	});
	expect(enacted.status(), await enacted.text()).toBe(303);
	const enactPath = enacted.headers()['location'];
	const enactId = enactPath.replace('/houan/', '');
	await s.propose(author, enactPath, backers);
	const bills = [amend.id, enactId];

	const staff = await s.person(day22, { role: 'operator' });
	const setHidden = async (hidden: boolean, now: string) => {
		await staff.setNow(now);
		for (const bill of bills) {
			const res = hidden ? await staffRequest(staff, 'hideBill', { bill, reason: 'other', note: 'テスト' }) : await staffRequest(staff, 'restoreBill', { bill, note: 'テスト' });
			expect(res.status(), await res.text()).toBe(200);
		}
	};

	const billPages = bills.flatMap((id) => ['', '/henkou', '/zenbun', '/shitsugi', '/shitsugi/kaku', '/shusei', '/shusei/kaku', '/kaku'].map((p) => `/houan/${id}${p}`));
	const votePages = bills.flatMap((id) => ['', '/kekka', '/kekka/ugoki'].map((p) => `/saiketsu/${id}${p}`));
	const issuePages = [amend.issueId, base.issueId].flatMap((id) => [`/kadai/${id}`, `/kadai/${id}/houan`, `/kadai/${id}/kaiketsu`]);
	const lists = ['/', '/houan', '/houan?tab=owari', '/saiketsu', '/saiketsu/hoka', '/iinkai', '/giin', '/toben', '/toukei', `/toukei?kaiki=${s.month}`, `/kaiki/${s.month}`, '/unei', '/tsuchi', '/watashi', '/hourei'];
	const lawPages = [`/if/hourei/${IF_LAW}`, `/if/hourei/${IF_LAW}/${target.num}`, `/if/hourei/${IF_LAW}/torikomi`, `/if/hourei/if-${enactId}`, `/if/hourei/if-${enactId}/1`, `/hourei/${IF_LAW}`, `/hourei/${IF_LAW}/${target.num}`, `/houan/kaku/joubun?law=${IF_LAW}`, `/houan/kaku/joubun?law=if-${enactId}`];
	const pages = [...billPages, ...votePages, ...issuePages, ...lists, ...lawPages];
	/** ページのデータの URL。JSON を返す入口にはない */
	const dataOf = (url: string) => {
		const [path, query] = url.split('?');
		return `${path === '/' ? '' : path}/__data.json${query ? `?${query}` : ''}`;
	};
	/** 開いたうち、中身が出ていた URL */
	async function leaks(u: User) {
		const urls = pages.flatMap((url) => (url.startsWith('/houan/kaku/joubun') ? [url] : [url, dataOf(url)]));
		const found: string[] = [];
		for (const url of urls) {
			const res = await u.page.request.get(url);
			expect(res.status(), url).toBeLessThan(500);
			if ((await res.text()).includes(secret)) found.push(url);
		}
		return found;
	}

	/** 検索：入れた語のくり返し（入力欄とページのデータの q）とは分けて、結果の並びを見る */
	async function expectNoSearchHit(u: User) {
		for (const q of [secret, s.label]) {
			await u.page.goto(`/kensaku?q=${encodeURIComponent(q)}`);
			const hits = u.page.locator('main section li');
			// 法案の課題は当たる（結果の並びを正しく見ていることの確かめ）
			if (q === s.label) await expect(hits.filter({ hasText: s.label }).first()).toBeVisible();
			await expect(hits.filter({ hasText: secret })).toHaveCount(0);
			const data = await (await u.page.request.get(`/kensaku/__data.json?q=${encodeURIComponent(q)}`)).text();
			const strings = [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
			expect(strings.filter((text) => text.includes(secret) && text !== secret)).toEqual([]);
		}
	}
	/** 子のページも、中身の代わりに同じ知らせを 200 で出す（入口ごとに確かめているので、全部を開く） */
	async function expectNotice(u: User, children: string[]) {
		for (const child of children) {
			const res = await u.page.goto(`${amend.path}${child}`);
			expect(res?.status(), child).toBe(200);
			await expect(u.page.getByRole('heading', { level: 1, name: HIDDEN }), child).toBeVisible();
			await expect(u.page.locator('meta[name="robots"]').first(), child).toHaveAttribute('content', /noindex/);
		}
	}

	// 採決の間に隠す。割り当てられた人にも題名と中身を出さず、投票は続けられる
	const guest = await s.guest(day22);
	expect(await leaks(guest)).toEqual(expect.arrayContaining([amend.path, enactPath, dataOf(amend.path), `/kadai/${amend.issueId}/houan`]));
	await setHidden(true, day22);
	expect(await leaks(guest)).toEqual([]);
	await expectNoSearchHit(guest);
	await expectNotice(guest, ['', '/henkou', '/zenbun', '/shitsugi', '/shusei']);
	for (let i = 0; i < 10; i++) {
		const u = await s.person(at(shift(s.month, -1), 10));
		await postIssue(u.page, { title: `前の月の課題 ${s.label} ${i}` });
		await u.setNow(day22);
		if (i === 0) {
			expect(await leaks(u)).toEqual([]);
			// ログインが要る書く画面
			await expectNotice(u, ['/shitsugi/kaku', '/shusei/kaku']);
			await u.page.goto(`/saiketsu/${amend.id}`);
			await expect(u.page.getByText('中身を見て決められないので、棄権も選べます')).toBeVisible();
		}
		for (const id of bills) {
			const res = await billRequest(u.page, `/saiketsu/${id}?/vote`, { choice: 'yes', 'cf-turnstile-response': 'test-pass' });
			expect(res.status(), await res.text()).toBe(200);
		}
	}

	// 隠したまま可決して、IF世界の法律になる
	await guest.setNow(later);
	const cron = await guest.page.request.get(`/cdn-cgi/handler/scheduled?cron=1+15+*+*+*&time=${Date.parse(`${next}-01T00:01:00+09:00`)}`);
	expect(cron.status(), await cron.text()).toBe(200);
	await guest.page.goto(`/saiketsu/${amend.id}/kekka`);
	await expect(guest.page.getByText('可決', { exact: true })).toBeVisible();
	await expect(guest.page.getByText('IF法律になりました')).toBeVisible();
	// 入れた10票が、1票も欠けずに数えた票になっている
	await expect(guest.page.getByRole('main')).toContainText(/数えた票\s*10(?!\d)/);
	await expect(guest.page.getByRole('main')).toContainText(/賛成\s*10(?!\d)/);
	expect(await leaks(guest)).toEqual([]);
	await expectNoSearchHit(guest);
	// 賛同した人の通知とわたしの記録も
	await backers[0].setNow(later);
	expect(await leaks(backers[0])).toEqual([]);
	await guest.page.goto(`/if/hourei/${IF_LAW}`);
	await expect(guest.page.getByRole('article', { name: target.label, exact: true })).toContainText('運営が非表示にしました');
	await guest.page.goto(`/if/hourei/if-${enactId}`);
	await expect(guest.page.getByRole('heading', { level: 1, name: '運営が非表示にした法律' })).toBeVisible();

	// 公開ミラー。DB をほかのテストと共有していて、前の会期に確かめている途中の法案が残ると、この会期も確定にならず 404 になる。
	// そのときも、隠した中身が出ないことは src/lib/server/hidden-if-world.test.ts の「基準2・M・N・R・S」と「基準2・S」が必ず見ている
	const mirror = () => guest.page.request.get(`/mirror/${s.month}`, { headers: { authorization: 'Bearer test-mirror-token' } });
	const hiddenMirror = await mirror();
	if (hiddenMirror.status() === 404) info.annotations.push({ type: 'skipped-part', description: '確定していない前の会期があり、公開ミラーは見ていない（中身は hidden-if-world.test.ts）' });
	else {
		expect(hiddenMirror.status()).toBe(200);
		const text = await hiddenMirror.text();
		expect(text).not.toContain(secret);
		expect(text).toContain('運営が非表示にしました');
	}

	// 戻すと出る（探し方が正しいことの確かめも兼ねる）
	await setHidden(false, later);
	expect(await leaks(guest)).toEqual(
		expect.arrayContaining([amend.path, enactPath, `/saiketsu/${amend.id}/kekka`, `/kadai/${amend.issueId}/houan`, `/kaiki/${s.month}`, `/if/hourei/${IF_LAW}`, `/if/hourei/${IF_LAW}/${target.num}`, `/if/hourei/if-${enactId}`, `/houan/kaku/joubun?law=${IF_LAW}`])
	);
	if (hiddenMirror.status() === 200) expect(await (await mirror()).text()).toContain(secret);
});

test('基準3：画面から送った3人目の通報で隠れても、送った人には受け付けたことがその場で出る', async ({ browser }, info) => {
	const s = setup(browser, info.project.name, 3);
	const now = at(s.month, 5);
	const { path } = await s.draft(`3人目の法案 ${s.label}`, now);
	for (let i = 0; i < 2; i++) expect((await report(await s.person(now), path, { reason: 'attack' })).status()).toBe(200);
	const { page } = await s.person(now);
	await page.goto(path);
	await hydrated(page);
	await page.getByText('この法案を通報する', { exact: true }).click();
	await page.getByRole('radio', { name: '宣伝・荒らし' }).check();
	await page.getByRole('button', { name: '通報する', exact: true }).click();
	await expect(page.getByText('通報を受け付けました')).toBeVisible();
	await page.reload();
	await expect(page.getByRole('heading', { level: 1, name: HIDDEN })).toBeVisible();
	await expect(page.getByText('通報済みです')).toBeVisible();
});

test('信頼の境界：法案の通報と運営の操作の入力、/kanri の ?bill=', async ({ browser }, info) => {
	const s = setup(browser, info.project.name, 2);
	const now = at(s.month, 5);
	const { a, path, id } = await s.draft(`境界の法案 ${s.label}`, now);
	const reporter = await s.person(now);
	const staff = await s.person(now, { role: 'operator' });

	const badReports: Record<string, string>[] = [{ reason: 'duplicate' }, { reason: 'bad' }, { reason: 'other', note: 'あ'.repeat(201) }];
	for (const form of badReports) expect((await report(reporter, path, form)).status(), JSON.stringify(form)).toBe(400);
	for (const bad of ['/houan/abc', '/houan/0', '/houan/-1', '/houan/99999999']) expect((await report(reporter, bad, { reason: 'attack' })).status(), bad).toBe(404);
	expect((await report(a, path, { reason: 'attack' })).status()).toBe(400);
	const unsigned = await report(await s.guest(now), path, { reason: 'attack' });
	expect(unsigned.status()).toBe(303);
	expect(unsigned.headers()['location']).toContain('/login?next=');

	for (const q of ['', 'abc', '0', '-1', '99999999', `${id}'`]) expect((await staff.page.request.get(`/kanri?bill=${encodeURIComponent(q)}`)).status(), q).toBe(404);

	const badActions: Record<string, string>[] = [{}, { bill: 'abc', reason: 'attack', note: 'x' }, { bill: id, reason: 'bad', note: 'x' }, { bill: id, reason: 'reports', note: 'x' }, { bill: id, note: 'x' }, { bill: id, reason: 'attack' }, { bill: id, reason: 'attack', note: 'あ'.repeat(201) }];
	for (const form of badActions) expect((await staffRequest(staff, 'hideBill', form)).status(), JSON.stringify(form)).toBe(400);
	expect((await staffRequest(staff, 'hideBill', { bill: '99999999', reason: 'attack', note: 'x' })).status()).toBe(404);
	const badRestores: Record<string, string>[] = [{}, { bill: 'abc', note: 'x' }, { bill: '0', note: 'x' }, { bill: '-1', note: 'x' }, { bill: id }, { bill: id, note: '' }, { bill: id, note: 'あ'.repeat(201) }];
	for (const form of badRestores) expect((await staffRequest(staff, 'restoreBill', form)).status(), JSON.stringify(form)).toBe(400);
	expect((await staffRequest(staff, 'restoreBill', { bill: '99999999', note: 'x' })).status()).toBe(404);
	// 表示されている法案は戻せない。権限のない人とログインしていない人には、操作の入口もない
	expect((await staffRequest(staff, 'restoreBill', { bill: id, note: 'x' })).status()).toBe(400);
	expect((await staffRequest(reporter, 'hideBill', { bill: id, reason: 'attack', note: 'x' })).status()).toBe(404);
	expect((await staffRequest(await s.guest(now), 'hideBill', { bill: id, reason: 'attack', note: 'x' })).status()).toBe(404);
	// 運営でも、自分の法案は扱えない。一覧に出ない法案なので、断った理由は上に出る
	const own = await s.person(now, { role: 'operator' });
	const { ids } = await issueWithSolutions(own.page, `${s.label} 運営`, [`解決策 ${s.label} 運営`]);
	const ownBill = (await createAmendBill(own.page, `運営の法案 ${s.label}`, ids[0])).replace('/houan/', '');
	const refused = await staffRequest(own, 'hideBill', { bill: ownBill, reason: 'attack', note: 'x' });
	expect(refused.status()).toBe(403);
	expect(await refused.text()).toContain('自分の法案には対応できません');
	expect((await staffRequest(own, 'restoreBill', { bill: ownBill, note: 'x' })).status()).toBe(403);
	expect((await own.page.request.get(`/kanri?bill=${ownBill}`)).status()).toBe(404);
	await reporter.page.goto(path);
	await expect(reporter.page.getByRole('heading', { level: 1, name: `境界の法案 ${s.label}` })).toBeVisible();
});
