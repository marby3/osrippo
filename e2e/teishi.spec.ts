// Issue #231 基準3：アカウントの停止（設計書 docs/spec/231-b.md の I〜R）。長さの決まり、票の数、役職、件数は src/lib/server/suspensions.test.ts
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { billRequest, billSupportRequest, createAmendBill, issueWithSolutions, newUser, ORIGIN, postIssue, postIssueRequest, proposeRequest, reportRequest } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
test.use({ actionTimeout: 15_000 });
test.beforeEach(() => test.setTimeout(240_000));

const stamp = () => Date.now() % 1e8;
const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });
/** 基準ごと・幅ごとに別の年を使う（2957年まではほかのテストが使っている） */
const monthOf = (w: string, group: number) => `${2970 + group * 2 + (w === 'sp' ? 0 : 1)}-05`;
const at = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}T09:00:00+09:00`;
type User = { page: Page; name: string; setNow: (now: string) => Promise<void> };

function setup(browser: Browser, w: string, group: number) {
	const month = monthOf(w, group);
	const label = `t${group}${w}${stamp()}`;
	let seq = 0;
	const person = async (now: string, role?: 'moderator' | 'operator'): Promise<User> => {
		const address = `10.${w === 'sp' ? 184 : 185}.${group}.${++seq}`;
		const name = `u${seq}-${label}`;
		const u = await newUser(browser, { name, ip: address, days: 40, role });
		contexts.push(u.context);
		const setNow = (t: string) => u.context.setExtraHTTPHeaders({ 'x-test-ip': address, 'x-test-now': t });
		await setNow(now);
		return { page: u.page, name, setNow };
	};
	return { month, label, person };
}
const post = (page: Page, url: string, form: Record<string, string>) => page.request.post(url, { form, headers: { origin: ORIGIN, accept: 'text/html' }, maxRedirects: 0 });
const teishi = (issue: number | string) => `/kanri/teishi?kind=issue&id=${issue}`;
/** その課題から止めている停止の番号（運営の画面の、解除の欄から） */
async function activeId(op: Page, issue: number | string) {
	await op.goto('/kanri');
	const row = op.getByRole('region', { name: '止めているアカウント' }).locator('article').filter({ has: op.locator(`a[href="${teishi(issue)}"]`) });
	return row.locator('input[name="suspension"]').inputValue();
}
const good = { reason: 'spam', days: '1', note: '宣伝が続いたため', staffNote: '' };

test('基準3：運営が課題から書いた人を止め、本人は理由と期限を読める。書き込みは断られ、解除か期限で戻る。だれを止めたかは出ない', async ({ browser }, info) => {
	const s = setup(browser, info.project.name, 0);
	const bad = await s.person(at(s.month, 5));
	const title = `宣伝の課題 ${s.label}`;
	const id = await postIssue(bad.page, { title });
	const op = await s.person(at(s.month, 5), 'operator');

	// 通報がなく、非表示でもない投稿からは開けない（Issue #320）
	await op.page.goto(`/kanri?issue=${id}`);
	const plain = op.page.locator('article').filter({ hasText: title });
	await expect(plain).toContainText('アカウントを止める画面は、ほかの人からの通報があるか、非表示になっている投稿から開けます');
	await expect(plain.getByRole('link', { name: '書いた人のアカウントを止める' })).toHaveCount(0);
	expect((await op.page.request.get(teishi(id))).status()).toBe(404);
	expect((await post(op.page, teishi(id), good)).status()).toBe(404);
	// 運営が自分で通報しただけでも開けない。ほかの人の通報があれば開ける
	expect((await reportRequest(op.page, id, { reason: 'spam' })).status()).toBe(200);
	expect((await op.page.request.get(teishi(id))).status()).toBe(404);
	expect((await post(op.page, teishi(id), good)).status()).toBe(404);
	await op.page.goto(`/kanri?issue=${id}`);
	await expect(plain.getByRole('link', { name: '書いた人のアカウントを止める' })).toHaveCount(0);
	const other = await s.person(at(s.month, 5));
	expect((await reportRequest(other.page, id, { reason: 'spam' })).status()).toBe(200);

	await op.page.goto(`/kanri?issue=${id}`);
	await op.page.locator('article').filter({ hasText: title }).getByRole('link', { name: '書いた人のアカウントを止める' }).click();
	await hydrated(op.page);
	await expect(op.page.getByText(title)).toBeVisible();
	await expect(op.page.getByRole('main')).not.toContainText(bad.name);
	// 事例を選ぶと目安の長さが選ばれる。変えると、運営用のメモが要る
	await op.page.getByLabel('事例').selectOption('attack');
	await expect(op.page.getByLabel('長さ')).toHaveValue('7');
	await op.page.getByLabel('事例').selectOption('spam');
	await expect(op.page.getByLabel('長さ')).toHaveValue('1');
	await op.page.getByLabel('長さ').selectOption('7');
	await expect(op.page.getByLabel(/^運営用のメモ/)).toHaveAttribute('required', '');
	const memo = `運営だけのメモ ${s.label}`;
	await op.page.getByLabel(/^本人に見せるメモ/).fill(`宣伝が続いたため ${s.label}`);
	await op.page.getByLabel(/^運営用のメモ/).fill(memo);
	await op.page.getByRole('button', { name: 'アカウントを止める' }).click();
	await expect(op.page).toHaveURL(/\/kanri#suspensions-heading$/);
	const row = op.page.getByRole('region', { name: '止めているアカウント' }).locator('article').filter({ hasText: memo });
	await expect(row).toContainText('5月12日');
	await expect(row).not.toContainText(bad.name);

	// 本人：知らせ → わたしの記録。運営用のメモは、ページのデータにも出ない
	await bad.page.goto('/tsuchi');
	const notice = bad.page.getByRole('listitem').filter({ hasText: 'アカウントを止めました' });
	await expect(notice.getByRole('link', { name: '異議を送る' })).toHaveAttribute('href', '/toiawase?shurui=igi');
	await notice.getByRole('link', { name: /アカウントを止めました/ }).click();
	await expect(bad.page).toHaveURL(/\/watashi$/);
	const mine = bad.page.getByRole('region', { name: 'アカウントの停止' });
	for (const text of ['宣伝や無関係な投稿の繰り返し', `宣伝が続いたため ${s.label}`, '5月12日']) await expect(mine).toContainText(text);
	for (const url of ['/watashi', '/watashi/__data.json', '/tsuchi/__data.json']) expect(await (await bad.page.request.get(url)).text(), url).not.toContain(memo);
	// 書き込みと、writeGuard を通らない取り下げと取り消しを断る。窓口は使える
	const refused = await postIssueRequest(bad.page, { title: `止まっているあいだの課題 ${s.label}` });
	expect(refused.status()).toBe(403);
	const refusal = '運営があなたのアカウントを止めています（理由：宣伝や無関係な投稿の繰り返し）。5月12日 9時00分まで書き込めません';
	expect(await refused.text()).toContain(refusal);
	for (const action of ['withdraw', 'cancelRecall', 'stand']) {
		const res = await post(bad.page, `/iinkai?/${action}`, { 'cf-turnstile-response': 'test-pass' });
		expect(res.status(), action).toBe(403);
		expect(await res.text(), action).toContain(refusal);
	}
	expect((await post(bad.page, '/toiawase', { kind: 'igi', email: 'hito@example.com', target: '', body: '異議です', 'cf-turnstile-response': 'test-pass' })).status()).toBe(200);

	// 公開の記録：会期のあいだは出ず、終わると件数だけ
	const viewer = await s.person(at(s.month, 6));
	const countRow = viewer.page.locator('tr').filter({ hasText: s.month });
	await viewer.page.goto('/unei');
	await expect(viewer.page.getByRole('heading', { name: 'アカウントの停止' })).toBeVisible();
	await expect(countRow.filter({ hasText: '1件' })).toHaveCount(0);
	await viewer.setNow(at(s.month.replace('-05', '-06'), 2));
	await viewer.page.goto('/unei');
	await expect(countRow.filter({ hasText: '1件' })).toHaveCount(1);
	for (const url of ['/unei', '/unei/__data.json']) {
		const text = await (await viewer.page.request.get(url)).text();
		for (const secret of [bad.name, memo, `宣伝が続いたため ${s.label}`, title]) expect(text, url).not.toContain(secret);
	}

	// 期限が来れば何もしなくても戻る
	await bad.setNow(at(s.month, 13));
	await postIssue(bad.page, { title: `戻ったあとの課題 ${s.label}` });
	// 6日に解除すると、すぐに戻る
	await op.setNow(at(s.month, 6));
	await op.page.goto('/kanri');
	await row.getByLabel(/^解除するメモ/).fill('確かめたら違った');
	await row.getByRole('button', { name: '解除する' }).click();
	await expect(row).toHaveCount(0);
	await bad.setNow(at(s.month, 7));
	await postIssue(bad.page, { title: `解除のあとの課題 ${s.label}` });
	await bad.page.goto('/tsuchi');
	await expect(bad.page.getByRole('link', { name: 'アカウントの停止が解除されました' }).first()).toBeVisible();
});

test('基準3：採決の途中で止められても、割り当てられた法案の票は入れられ、ほかの書き込みはできない', async ({ browser }, info) => {
	const s = setup(browser, info.project.name, 1);
	const day5 = at(s.month, 5);
	const author = await s.person(day5);
	const title = `停止と採決 ${s.label}`;
	const { ids } = await issueWithSolutions(author.page, title, [`解決策 ${title}`]);
	const path = await createAmendBill(author.page, title, ids[0]);
	for (let i = 0; i < 3; i++) expect((await billSupportRequest((await s.person(day5)).page, path, { op: 'add', rev: '1' })).status()).toBe(200);
	expect((await proposeRequest(author.page, path)).status()).toBe(200);
	const bill = path.replace('/houan/', '');

	const voter = await s.person(at(s.month.replace('-05', '-04'), 10));
	const issue = await postIssue(voter.page, { title: `投票する人の課題 ${s.label}` });
	await voter.setNow(at(s.month, 22));
	await voter.page.goto('/saiketsu');
	const late = await s.person(at(s.month.replace('-05', '-04'), 10));
	const lateIssue = await postIssue(late.page, { title: `あとで開く人の課題 ${s.label}` });
	const op = await s.person(at(s.month, 23), 'operator');
	for (const target of [issue, lateIssue]) expect((await reportRequest(author.page, target, { reason: 'spam' })).status()).toBe(200);
	for (const target of [issue, lateIssue]) expect((await post(op.page, teishi(target), { ...good, reason: 'attack', days: '7' })).status()).toBe(303);

	await voter.setNow(at(s.month, 24));
	const vote = (page: Page) => billRequest(page, `/saiketsu/${bill}?/vote`, { choice: 'yes', 'cf-turnstile-response': 'test-pass' });
	expect((await vote(voter.page)).status()).toBe(200);
	expect((await postIssueRequest(voter.page, { title: `断られる課題 ${s.label}` })).status()).toBe(403);
	// 止まる前に割り当てを作っていない人は、投票できない
	await late.setNow(at(s.month, 24));
	await late.page.goto('/saiketsu');
	const refused = await vote(late.page);
	expect(refused.status()).toBe(403);
	expect(await refused.text()).toContain('運営があなたのアカウントを止めています');
	// 止まっているあいだに開いても、割り当ては作られていない：解除して止め直すと、「止める前の割り当て」になって投票できてしまうはず
	await op.setNow(at(s.month, 25));
	const active = await activeId(op.page, lateIssue);
	expect((await post(op.page, '/kanri?/liftSuspension', { suspension: active, note: '確かめのため' })).status()).toBe(200);
	await op.setNow(at(s.month, 26));
	expect((await post(op.page, teishi(lateIssue), { ...good, reason: 'attack', days: '7' })).status()).toBe(303);
	await late.setNow(at(s.month, 27));
	expect((await vote(late.page)).status()).toBe(403);
});

test('信頼の境界：運営のほかは開けず、送っても 404。形の違う値、自分と役職のある人、二重の停止を断る', async ({ browser }, info) => {
	const s = setup(browser, info.project.name, 2);
	const now = at(s.month, 5);
	const bad = await s.person(now);
	const id = await postIssue(bad.page, { title: `境界の課題 ${s.label}` });
	const op = await s.person(now, 'operator');
	const mod = await s.person(now, 'moderator');
	expect((await reportRequest(mod.page, id, { reason: 'spam' })).status()).toBe(200);

	for (const u of [bad, mod]) {
		expect((await u.page.request.get(teishi(id))).status()).toBe(404);
		expect((await post(u.page, teishi(id), good)).status()).toBe(404);
		expect((await post(u.page, '/kanri?/liftSuspension', { suspension: '1', note: 'x' })).status()).toBe(404);
	}
	await mod.page.goto(`/kanri?issue=${id}`);
	await expect(mod.page.getByRole('link', { name: '書いた人のアカウントを止める' })).toHaveCount(0);
	await expect(mod.page.getByRole('region', { name: '止めているアカウント' })).toHaveCount(0);

	for (const q of ['', '?kind=issue', `?kind=x&id=${id}`, '?kind=issue&id=abc', '?kind=issue&id=0', '?kind=issue&id=99999999', `?kind=toString&id=${id}`]) expect((await op.page.request.get(`/kanri/teishi${q}`)).status(), q).toBe(404);
	const wrong: Record<string, string>[] = [{ reason: '' }, { reason: 'other' }, { days: '2' }, { days: '' }, { note: '' }, { note: 'あ'.repeat(201) }, { staffNote: 'あ'.repeat(201) }, { days: '30' }];
	for (const form of wrong) expect((await post(op.page, teishi(id), { ...good, ...form })).status(), JSON.stringify(form).slice(0, 40)).toBe(400);

	const own = await postIssue(op.page, { title: `運営の課題 ${s.label}` });
	expect((await reportRequest(bad.page, own, { reason: 'spam' })).status()).toBe(200);
	expect((await post(op.page, teishi(own), good)).status()).toBe(404);
	const mods = await postIssue(mod.page, { title: `運営協力者の課題 ${s.label}` });
	expect((await reportRequest(bad.page, mods, { reason: 'spam' })).status()).toBe(200);
	const staff = await post(op.page, teishi(mods), good);
	expect(staff.status()).toBe(403);
	expect(await staff.text()).toContain('先に役職を外してください');
	const op2 = await s.person(now, 'operator');
	const others = await postIssue(op2.page, { title: `ほかの運営の課題 ${s.label}` });
	expect((await reportRequest(bad.page, others, { reason: 'spam' })).status()).toBe(200);
	expect((await post(op.page, teishi(others), good)).status()).toBe(403);

	expect((await post(op.page, teishi(id), good)).status()).toBe(303);
	expect((await post(op.page, teishi(id), good)).status()).toBe(409);
	// 解除のメモの確かめは、いま続いている停止で見る
	const active = await activeId(op.page, id);
	for (const form of [{}, { suspension: 'abc', note: 'x' }, { suspension: '99999999', note: 'x' }, { suspension: active, note: '' }, { suspension: active, note: 'あ'.repeat(201) }] as Record<string, string>[]) expect((await post(op.page, '/kanri?/liftSuspension', form)).status(), JSON.stringify(form)).toBe(400);
	// どれも通っていない
	expect(await activeId(op.page, id)).toBe(active);
});
