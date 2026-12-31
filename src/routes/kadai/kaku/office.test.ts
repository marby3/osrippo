// Issue #403：課題を「事務局として出す」。欄の出し分けと、受け付けの確かめ
import { render } from 'svelte/server';
import { beforeEach, expect, test, vi } from 'vitest';
import { d1Of } from '#lib/db/memory.ts';
import { NOW, world } from '#lib/db/staff-world.ts';
import { OFFICE_ID } from '#lib/domain/office.ts';
import { PARTICIPANT_KINDS } from '#lib/domain/bills.ts';

const held = vi.hoisted(() => {
	const env: Record<string, unknown> = {};
	// cloudflare:workers の env は、手元ではアダプターがここから読む
	(globalThis as Record<string, unknown>).__sveltekit_cloudflare_platform = { env };
	return { env };
});
vi.mock('$app/state', () => ({ page: { url: new URL('https://example.com/kadai/kaku'), params: {}, data: {}, state: {} } }));
vi.mock('#lib/server/client.ts', async (original) => ({ ...(await original<object>()), checkTurnstile: async () => true }));
vi.mock('#lib/server/agreements.ts', async (original) => ({ ...(await original<object>()), requireAgreement: async () => {}, hasAgreed: async () => true }));
const { actions, load } = await import('./+page.server');
const { getIssue, listIssues } = await import('#lib/server/issues.ts');
const { drizzle } = await import('drizzle-orm/d1');
const { default: Page } = await import('./+page.svelte');

let w: ReturnType<typeof world>;
beforeEach(() => {
	w = world();
	w.sqlite.exec("INSERT INTO user (id, name, email, role, created_at, updated_at) VALUES ('mod', 'm', 'm@test.invalid', 'moderator', 0, 0)");
	w.sqlite.exec(`INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('${OFFICE_ID}', '事務局', 'jimukyoku@users.invalid', 0, 0)`);
	Object.assign(held.env, { DB: d1Of(w.sqlite), TEST_LOGIN: '1', IP_HASH_SECRET: 'test' });
});

const LABEL = '事務局として出す';
const event = (who: string, body?: Record<string, string>) => {
	const url = new URL('http://localhost/kadai/kaku');
	const request = new Request(url, { ...(body ? { method: 'POST', body: new URLSearchParams(body) } : {}), headers: { 'x-test-now': new Date(NOW).toISOString(), 'x-test-country': 'JP', 'x-test-ip': '192.0.2.1' } });
	return { url, request, getClientAddress: () => '192.0.2.1', locals: { user: { id: who, name: who, createdAt: new Date(0) } } } as never;
};
/** 送った結果：書けたら課題の番号、断られたら番号 */
async function send(who: string, office: boolean, title = '題名') {
	const body = { title, affected: '人', example: '例', topic: 'none', ...(office ? { office: '1' } : {}) };
	try {
		const result = (await actions.default(event(who, body))) as { status: number };
		return { status: result.status };
	} catch (e) {
		const { status, location } = e as { status?: number; location?: string };
		if (status !== 303) throw e;
		return { status, id: Number(location!.split('/').pop()) };
	}
}
const n = (sql: string, ...p: string[]) => (w.sqlite.prepare(sql).get(...p) as { n: number }).n;
const rowOf = (id: number) => w.sqlite.prepare('SELECT user_id, office_by FROM issues WHERE id = ?').get(id);

test('基準1：欄は運営にだけ出る', async () => {
	for (const [who, shown] of [['op', true], ['mod', false], ['writer', false]] as const) {
		const data = await load(event(who));
		const html = render(Page, { props: { data, form: null, params: {} } as never }).body;
		expect(html.includes(LABEL), who).toBe(shown);
	}
});

test('基準1：運営でない人が送っても断り、課題は増えない', async () => {
	for (const who of ['mod', 'writer']) expect((await send(who, true)).status, who).toBe(403);
	expect(n('SELECT count(*) AS n FROM issues')).toBe(0);
});

test('基準2・5：事務局の課題になる。出した人は内部にだけ残り、公開の読み取りには出ない', async () => {
	const { id } = await send('op', true);
	expect(rowOf(id!)).toEqual({ user_id: OFFICE_ID, office_by: 'op' });
	const db = drizzle(held.env.DB as never) as never;
	const issue = await getIssue(db, id!, null);
	const { rows } = await listIssues(db, { sort: 'new', topic: 'all', solutions: false, bills: false, q: '', page: 1 }, null, NOW);
	expect(issue).toMatchObject({ office: true, userId: OFFICE_ID });
	expect(rows).toMatchObject([{ id, office: true }]);
	for (const read of [issue, rows[0]]) expect(Object.values(read!)).not.toContain('op');
});

test('基準3：チェックを入れなければ、個人の投稿になる', async () => {
	const { id } = await send('op', false);
	expect(rowOf(id!)).toEqual({ user_id: 'op', office_by: null });
	expect(n("SELECT count(*) AS n FROM actions WHERE user_id = 'op' AND kind = 'issue_post'")).toBe(1);
});

test('基準4：事務局として出しても、今月の参加者に数える記録は付かない', async () => {
	await send('op', true);
	expect(n(`SELECT count(*) AS n FROM actions WHERE kind IN (${PARTICIPANT_KINDS.map(() => '?').join(',')})`, ...PARTICIPANT_KINDS)).toBe(0);
});
