// Issue #297：「問題なし」の受け付けの確かめ（設計書 docs/spec/297.md）。書き方と同時の操作は src/lib/db/report-checks.test.ts
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test, vi } from 'vitest';
import { SUSPENSION_SOURCES, type SuspensionSource } from '#lib/domain/suspensions.ts';
import { NOW, S, world } from '#lib/db/staff-world.ts';

const held = vi.hoisted(() => {
	const env: Record<string, unknown> = {};
	// cloudflare:workers の env は、手元ではアダプターがここから読む
	(globalThis as Record<string, unknown>).__sveltekit_cloudflare_platform = { env };
	return { env };
});
const { actions } = await import('./+page.server');
const { staffWorkCount } = await import('#lib/server/staff-work.ts');

/** 手元の SQLite を D1 の形で見せる（drizzle-orm/d1 が使う分だけ） */
function d1Of(sqlite: DatabaseSync) {
	const statement = (sql: string, params: unknown[]) => {
		const rows = (arrays: boolean) => {
			const s = sqlite.prepare(sql);
			s.setReturnArrays(arrays);
			return s.all(...(params as []));
		};
		return { bind: (...p: unknown[]) => statement(sql, p), all: async () => ({ results: rows(false) }), raw: async () => rows(true), run: async () => ({ results: rows(false), success: true, meta: {} }) };
	};
	return { prepare: (sql: string) => statement(sql, []), batch: async (list: { all: () => Promise<unknown> }[]) => Promise.all(list.map((s) => s.all())) };
}

let w: ReturnType<typeof world>;
beforeEach(() => {
	w = world();
	w.sqlite.exec("INSERT INTO user (id, name, email, role, created_at, updated_at) VALUES ('mod', 'm', 'm@test.invalid', 'moderator', 0, 0)");
	Object.assign(held.env, { DB: d1Of(w.sqlite), TEST_LOGIN: '1' });
});

/** 種類ごとに、通報が1件ある投稿を作る。番号と、その通報の番号を返す */
function reported(kind: SuspensionSource, by = 'writer') {
	if (kind === 'toben_answer') {
		const question = w.make.toben('visible', null);
		const id = w.insert('toben_answers', { question_id: question, user_id: by, body: '答弁', created_at: 0 });
		return { id, seen: w.insert('toben_reports', { target_kind: 'answer', target_id: id, user_id: 'r1', reason: 'spam', counted: 1, created_at: 50 }) };
	}
	const id = w.make[kind === 'toben_question' ? 'toben' : kind]('visible', 50, by);
	const table = { issue: 'reports', solution: 'solution_reports', post: 'post_reports', bill: 'bill_reports', amendment: 'amendment_reports', commentary: 'commentary_reports', toben_question: 'toben_reports' }[kind];
	return { id, seen: (w.sqlite.prepare(`SELECT max(id) AS n FROM ${table}`).get() as { n: number }).n };
}
/** 送った結果：成功は値、断りは番号、404 の画面は 'not-found' */
async function send(who: string | null, form: Record<string, string>, country = 'JP', action: 'dismiss' | 'dismissName' | 'hideToben' | 'restoreToben' = 'dismiss') {
	const url = new URL(`http://localhost/kanri?/${action}`);
	const request = new Request(url, { method: 'POST', body: new URLSearchParams(form), headers: { 'x-test-now': new Date(NOW).toISOString(), 'x-test-country': country } });
	try {
		const result = (await actions[action]({ url, request, locals: { user: who === null ? null : { id: who } } } as never)) as { status?: number; data?: { message: string } };
		return result.status ? [result.status, result.data] : result;
	} catch (e) {
		if ((e as { status?: number }).status === 404) return 'not-found';
		throw e;
	}
}
const form = (kind: string, t: { id: number; seen: number }) => ({ kind, target: String(t.id), seen: String(t.seen), note: '' });
const checks = () => w.sqlite.prepare('SELECT count(*) AS n FROM report_checks').get()!.n;

test.each(SUSPENSION_SOURCES)('基準1・4：運営は「問題なし」にできる。ふつうの人とログインしていない人は 404。自分のものは断る（%s）', async (kind) => {
	const t = reported(kind);
	for (const who of [null, 'r2', 'writer']) expect(await send(who, form(kind, t)), String(who)).toBe('not-found');
	expect(await send('op', form(kind, t), 'US')).toMatchObject([403, {}]);
	expect(checks()).toBe(0);
	expect(Object.keys((await send('op', form(kind, t))) as object)[0]).toMatch(/^done/);
	expect(checks()).toBe(1);
	expect(await send('op', form(kind, t))).toMatchObject([409, {}]);

	expect(await send('op', form(kind, reported(kind, 'op')))).toMatchObject([403, {}]);
	expect(checks()).toBe(1);
});

test('基準4：委員長は、隠せる投稿だけ「問題なし」にできる（法案は 404）。関わった法案の投稿は扱えない', async () => {
	w.sqlite.prepare("INSERT INTO chair_terms (committee_id, session_key, user_id, role, rank, votes, created_at) VALUES (1, ?, 'chair', 'chair', 0, 1, 0)").run(S.key);
	expect(await send('chair', form('bill', reported('bill')))).toBe('not-found');
	const post = reported('post');
	w.sqlite.prepare("INSERT INTO bill_supports (bill_id, rev, user_id, created_at) SELECT bill_id, 1, 'mod', 0 FROM posts WHERE id = ?").run(post.id);
	expect(await send('mod', form('post', post))).toMatchObject([403, { postId: post.id }]);
	expect(await send('chair', form('post', post))).toEqual({ donePost: post.id });
	expect(await send('mod', form('bill', reported('bill')))).toMatchObject({ doneBill: expect.any(Number) });
});

test('信頼の境界：種類、番号、見えていた通報、メモの形が違えば 400、ない投稿は 404', async () => {
	const good = form('issue', reported('issue'));
	const bad: Record<string, string>[] = [{ kind: '' }, { kind: 'user' }, { kind: 'toString' }, { target: '' }, { target: '01' }, { target: '-1' }, { seen: '' }, { seen: 'abc' }, { seen: '0' }, { note: 'あ'.repeat(201) }, { note: 'a\u0007' }];
	for (const over of bad) expect(await send('op', { ...good, ...over }), JSON.stringify(over)).toMatchObject([400, {}]);
	expect(await send('op', { ...good, target: '999999' })).toMatchObject([404, {}]);
	// ほかの投稿の通報の番号では、確かめたことにならない
	expect(await send('op', { ...good, seen: String(reported('issue').seen) })).toMatchObject([409, {}]);
	expect(checks()).toBe(0);
	expect(await send('op', { ...good, note: '確かめた' })).toEqual({ done: Number(good.target) });
});

test('名前の通報の「問題なし」は、運営だけ。国、種類、番号を確かめ、2回目は 409', async () => {
	const id = w.make.bill('visible', null, 'writer');
	w.sqlite.exec("UPDATE user SET name = 'ふつうの名前', name_key = 'ふつうの名前', name_changed_at = 1 WHERE id = 'writer'");
	const seen = w.insert('bill_reports', { bill_id: id, rev: 1, user_id: 'r1', reason: 'name', counted: 0, created_at: 50 });
	const good = { kind: 'bill', target: String(id), seen: String(seen) };
	const dismissName = (who: string | null, over: Record<string, string> = {}, country = 'JP') => send(who, { ...good, ...over }, country, 'dismissName');
	for (const who of [null, 'r2', 'writer', 'mod']) expect(await dismissName(who), String(who)).toBe('not-found');
	expect(await dismissName('op', {}, 'US')).toMatchObject([403, {}]);
	const bad: Record<string, string>[] = [{ kind: 'committee' }, { kind: 'issue' }, { kind: '' }, { target: '01' }, { seen: '0' }];
	for (const over of bad) expect(await dismissName('op', over), JSON.stringify(over)).toMatchObject([400, {}]);
	// 投稿の「問題なし」では、名前の通報は確かめられない
	expect(await send('op', good)).toMatchObject([409, {}]);
	expect(await dismissName('op')).toEqual({ doneName: `bill-${id}` });
	expect(await dismissName('op')).toMatchObject([409, { nameId: `bill-${id}` }]);
	expect(checks()).toBe(0);
});

test('Issue #320：質問した人は、その質問への答弁を運営として扱えない（問題なし、非表示、戻す）。一覧と件数にも出ない', async () => {
	const question = w.make.toben('visible', null, 'op');
	const id = w.insert('toben_answers', { question_id: question, user_id: 'writer', body: '答弁', created_at: 0 });
	const seen = w.insert('toben_reports', { target_kind: 'answer', target_id: id, user_id: 'r1', reason: 'spam', counted: 1, created_at: 50 });
	const status = () => w.sqlite.prepare('SELECT moderation_status AS s FROM toben_answers WHERE id = ?').get(id)!.s;
	const action = { kind: 'answer', target: String(id), reason: 'spam', note: 'メモ' };
	const [op, mod] = [{ userId: 'op', role: 'operator' }, { userId: 'mod', role: 'moderator' }] as const;

	expect(await send('op', form('toben_answer', { id, seen }))).toMatchObject([403, { tobenId: `answer-${id}` }]);
	expect(await send('op', action, 'JP', 'hideToben')).toMatchObject([403, {}]);
	expect([status(), checks()]).toEqual(['visible', 0]);
	expect((await w.rowsOf(op)).filter((r) => r.kind === 'toben_answer')).toEqual([]);
	expect(await staffWorkCount(w.db, op, NOW)).toBe(0);

	// 質問していない人は、これまでどおり扱える
	expect((await w.rowsOf(mod)).filter((r) => r.kind === 'toben_answer').map((r) => r.id)).toEqual([id]);
	expect(await staffWorkCount(w.db, mod, NOW)).toBe(1);
	expect(await send('mod', action, 'JP', 'hideToben')).toEqual({ doneToben: `answer-${id}` });
	expect(await send('op', action, 'JP', 'restoreToben')).toMatchObject([403, {}]);
	expect(status()).toBe('hidden');
});
