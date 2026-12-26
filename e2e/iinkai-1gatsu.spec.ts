// Issue #278：2027年1月だけ、委員長を1月のはじめに選ぶ。中身の決まりは src/lib/server/launch-chair.test.ts。
// 1月の選挙は DB に1つしかないので、票を入れる流れは、ほかのテストが1月を使わない3つ目のサーバー（4175番）で、pc のときだけ流して、2つの幅を見る。
// 特例を消すときは、このファイルも消す
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { billRequest, newUser, postIssue, THREE_ORIGIN } from './helpers';

const contexts: BrowserContext[] = [];
test.afterEach(async () => {
	await Promise.all(contexts.splice(0).map((c) => c.close()));
});
test.use({ actionTimeout: 15_000 });
test.beforeEach(() => test.setTimeout(240_000));

const at = (day: number, time = '09:00:00') => `2027-01-${String(day).padStart(2, '0')}T${time}+09:00`;
const passed = { 'cf-turnstile-response': 'test-pass' };
const stamp = Date.now() % 1e8;

async function person(browser: Browser, name: string, ip: string, now: string, origin?: string) {
	// 登録の日は本当の時刻から数えるので、1月8日より前になるように、十分前にする
	const u = await newUser(browser, { name, ip, days: 60, ...(origin ? { origin } : {}) });
	contexts.push(u.context);
	const setNow = (t: string) => u.context.setExtraHTTPHeaders({ 'x-test-ip': ip, 'x-test-now': t });
	await setNow(now);
	return { page: u.page, name, setNow };
}

/** 2つの幅で、横にはみ出さないことを見る */
async function look(page: Page, name: string) {
	for (const [width, height] of [[390, 844], [1280, 800]]) {
		await page.setViewportSize({ width, height });
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} ${width}`).toBeLessThanOrEqual(0);
	}
}

const hydrated = (page: Page) => page.locator('body[data-hydrated]').waitFor({ state: 'attached' });

test('1月の選挙：立候補 → 投票 → 15日に委員長が決まる。いつもの選挙の文と混ざらない', async ({ browser }, info) => {
	test.skip(info.project.name !== 'pc', '1月の選挙は DB に1つなので、pc のときに両方の幅を見る');
	let seq = 0;
	const join = async (now: string) => {
		seq += 1;
		const u = await person(browser, `j${seq}-${stamp}`, `10.178.0.${seq}`, now, THREE_ORIGIN);
		return u;
	};
	const [a, b, idle] = [await join(at(2)), await join(at(2)), await join(at(2))];
	const main = a.page.getByRole('main');

	// 参加する前は、立候補できない理由が出る
	await a.page.goto('/iinkai');
	await expect(main.getByRole('heading', { name: '1月の委員長選挙' })).toBeVisible();
	await expect(main.getByText('いまは立候補できません。1月に入ってから', { exact: false })).toBeVisible();
	await expect(main.getByText('それまでは運営が事務局を務めます', { exact: false })).toBeVisible();
	await expect(main.getByText('質疑か答弁', { exact: false })).toHaveCount(0);
	await expect(main.getByText('次の会期の委員長選挙')).toHaveCount(0);

	// お知らせと、わたしの記録
	await a.page.goto('/tsuchi');
	await expect(main.getByText('1月の委員長の立候補を受け付けています。1月7日までです。')).toBeVisible();
	await a.page.goto('/watashi');
	await expect(main.getByText('1月の委員長選挙 ・ 立候補は1月1日から1月8日 0時00分まで')).toBeVisible();
	await expect(main.getByText('質疑か答弁を書く', { exact: false })).toHaveCount(0);

	// 参加すると、立候補できる
	for (const u of [a, b]) {
		await postIssue(u.page, { title: `1月の課題 ${u.name}` });
		await u.page.goto('/iinkai');
		await hydrated(u.page);
		await u.page.getByRole('button', { name: '立候補する', exact: true }).click();
		await expect(u.page.getByRole('button', { name: '立候補を取り下げる' })).toBeVisible();
	}
	await expect(b.page.getByText(a.name, { exact: true })).toBeVisible();
	await expect(b.page.getByRole('radio')).toHaveCount(0);
	await look(b.page, '1-rikkouho');
	expect((await billRequest(b.page, '/iinkai?/vote', { candidate: '1', ...passed })).status()).toBe(409);

	// 投票の期間：立候補も取り下げもできず、10票が入る
	const voters = [a, b];
	for (let i = 0; i < 8; i++) {
		const v = await join(at(3));
		await postIssue(v.page, { title: `1月の課題 ${v.name}` });
		voters.push(v);
	}
	for (const v of [...voters, idle]) await v.setNow(at(8, '00:00:00'));
	for (const action of ['stand', 'withdraw']) expect((await billRequest(b.page, `/iinkai?/${action}`, passed)).status(), action).toBe(409);
	for (const [i, v] of voters.entries()) {
		await v.page.goto('/iinkai');
		await hydrated(v.page);
		await v.page.getByRole('radio', { name: i < 7 ? a.name : b.name }).check();
		await v.page.getByRole('button', { name: '投票する', exact: true }).click();
		await expect(v.page.getByText('票を入れました。締切まで変えられます。')).toBeVisible();
	}
	await look(voters[9].page, '2-touhyou');
	const data = await (await voters[9].page.request.get('/iinkai/__data.json')).text();
	for (const word of ['"votes"', '"rank"', 'totalVotes', 'ipHash', 'userId', voters[5].name]) expect(data, word).not.toContain(word);
	await idle.page.goto('/iinkai');
	await expect(idle.page.getByText('投票できるのは、1月7日までに登録し', { exact: false })).toBeVisible();
	await expect(idle.page.getByText('1月7日までに登録し、それまでに投稿や「わかる」などをした人が投票できます', { exact: false })).toBeVisible();

	// 15日より前は、いちばん票の多い人にも運営の画面が開かない
	await a.setNow(at(14, '23:59:59'));
	expect((await a.page.goto('/kanri'))?.status()).toBe(404);
	await a.setNow(at(15, '00:00:30'));
	await a.page.goto('/iinkai');
	await expect(main.getByText('選挙の結果を集計しています')).toBeVisible();

	// 1分たつと確定し、いつもの委員長と同じ表示と権限になる
	await a.setNow(at(15, '00:01:00'));
	await a.page.goto('/iinkai');
	const panel = a.page.getByRole('region', { name: '委員長と理事' });
	await expect(panel.getByText(a.name)).toBeVisible();
	await expect(panel.getByText(b.name)).toBeVisible();
	await expect(main.getByRole('heading', { name: '次の会期の委員長選挙' })).toBeVisible();
	await expect(main.getByText('1月22日 0時00分から立候補と投票ができます。')).toBeVisible();
	await expect(main.getByText('1月の委員長選挙')).toHaveCount(0);
	await look(a.page, '3-kakutei');
	expect((await a.page.goto('/kanri'))?.status()).toBe(200);
	await b.setNow(at(15, '00:01:00'));
	expect((await b.page.goto('/kanri'))?.status()).toBe(404);
});

test('1月の選挙：票が足りないときは、運営が事務局を続けることを出す', async ({ browser }, info) => {
	const u = await person(browser, `tarinai-${info.project.name}-${stamp}`, `10.${info.project.name === 'sp' ? 179 : 180}.0.1`, at(15));
	await u.page.goto('/iinkai');
	await expect(u.page.getByText('入った票の合計が10票に届かなかったので、1月は委員長と理事を置きません。運営が事務局を続けます。')).toBeVisible();
	await look(u.page, '4-tarinai');
});

test('12月は選挙をしない：1月に選ぶことを出し、操作を出さず、送られても断る', async ({ browser }, info) => {
	const now = '2026-12-23T09:00:00+09:00';
	const u = await person(browser, `juuni-${info.project.name}-${stamp}`, `10.${info.project.name === 'sp' ? 181 : 182}.0.1`, now);
	const main = u.page.getByRole('main');
	for (const path of ['/iinkai', '/watashi']) {
		await u.page.goto(path);
		await expect(main.getByText('1月の委員長は、1月1日から立候補を受け付けて選びます。', { exact: false }), path).toBeVisible();
		await expect(main.getByText('質疑か答弁', { exact: false }), path).toHaveCount(0);
		await look(u.page, `5-juunigatsu${path.replace('/', '-')}`);
	}
	await u.page.goto('/iinkai');
	for (const name of ['立候補する', '立候補を取り下げる', '投票する']) await expect(u.page.getByRole('button', { name, exact: true })).toHaveCount(0);
	for (const action of ['stand', 'withdraw', 'vote']) expect((await billRequest(u.page, `/iinkai?/${action}`, { candidate: '1', ...passed })).status(), action).toBe(409);
	await u.page.goto('/tsuchi');
	await expect(main.getByText('委員長選挙が始まりました', { exact: false })).toHaveCount(0);
});
