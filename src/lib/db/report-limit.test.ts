// Issue #318：通報の1日の上限は、同時に送られても、どの種類の通報でも、合わせて10件
import { beforeEach, expect, test } from 'vitest';
import { LIMITS } from '../domain/limits';
import { reportAmendment } from '../server/amendment-moderation';
import { reportBill } from '../server/bill-moderation';
import { reportCommentary } from '../server/commentaries';
import { reportPost } from '../server/post-moderation';
import { reportIssue, reportsInDay } from '../server/reports';
import { reportSolution } from '../server/solutions';
import { reportToben } from '../server/toben-questions';
import { NOW, world } from './staff-world';

let w: ReturnType<typeof world>;
beforeEach(() => {
	w = world();
});

const actor = { userId: 'r2', registeredAt: 0, ipHash: 'ip' };
const value = { reason: 'spam' as const, note: 'メモ' };
const of = (table: string, column: string, id: number) => Number(w.sqlite.prepare(`SELECT ${column} AS n FROM ${table} WHERE id = ?`).get(id)!.n);

/** 種類ごとに、新しい投稿を1件作って、それを通報する関数を返す */
const KINDS: Record<string, () => () => Promise<{ ok: boolean }>> = {
	issue: () => {
		const id = w.make.issue('visible', null);
		return () => reportIssue(w.db, actor, id, value, NOW);
	},
	solution: () => {
		const id = w.make.solution('visible', null);
		return () => reportSolution(w.db, actor, id, value, NOW);
	},
	post: () => {
		const id = w.make.post('visible', null);
		return () => reportPost(w.db, actor, { id, billId: of('posts', 'bill_id', id) }, value, NOW);
	},
	bill: () => {
		const id = w.make.bill('visible', null);
		return () => reportBill(w.db, actor, id, value, NOW, null);
	},
	amendment: () => {
		const id = w.make.amendment('visible', null);
		return () => reportAmendment(w.db, actor, { id, billId: of('amendments', 'bill_id', id), closesAt: NOW + 1 }, value, NOW);
	},
	commentary: () => {
		const id = w.make.commentary('visible', null);
		return () => reportCommentary(w.db, actor, { id, billId: of('expert_commentaries', 'bill_id', id) }, value, NOW);
	},
	toben: () => {
		const id = w.make.toben('visible', null);
		return () => reportToben(w.db, actor, { kind: 'question', id, eventId: of('toben_questions', 'event_id', id) }, value, NOW);
	}
};

test.each(Object.keys(KINDS))('同時に送っても10件で止まり、止まった分は上限として断る（%s）', async (kind) => {
	const sends = Array.from({ length: LIMITS.reportPerDay + 3 }, KINDS[kind]);
	const results = await Promise.all(sends.map((send) => send()));
	expect(await reportsInDay(w.db, 'r2', NOW)).toBe(LIMITS.reportPerDay);
	expect(results.filter((r) => r.ok)).toHaveLength(LIMITS.reportPerDay);
	for (const r of results.filter((r) => !r.ok)) expect(r).toMatchObject({ refusal: { kind: 'report-day' } });
});

test('種類をまたいで同時に送っても、合わせて10件で止まる', async () => {
	const sends = Object.values(KINDS).flatMap((make) => [make(), make()]);
	await Promise.all(sends.map((send) => send()));
	expect(await reportsInDay(w.db, 'r2', NOW)).toBe(LIMITS.reportPerDay);
});

test.each(Object.keys(KINDS))('同じ投稿への同時の通報は1件になり、上限の違反に数えない（%s）', async (kind) => {
	for (let i = 0; i < LIMITS.reportPerDay - 1; i++) await KINDS.issue()();
	const send = KINDS[kind]();
	const results = await Promise.all([send(), send()]);
	expect(results.map((r) => ({ ...r })).sort((a, b) => Number((a as { already?: boolean }).already) - Number((b as { already?: boolean }).already))).toEqual([{ ok: true, already: false }, { ok: true, already: true }]);
	expect(await reportsInDay(w.db, 'r2', NOW)).toBe(LIMITS.reportPerDay);
	expect(w.sqlite.prepare("SELECT count(*) AS n FROM actions WHERE kind = 'violation'").get()).toEqual({ n: 0 });
});
