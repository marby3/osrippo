// Issue #297：通報を確かめて「問題なし」にする（設計書 docs/spec/297.md）。受け付けの確かめは e2e/kanri.spec.ts
import { expect, test } from 'vitest';
import { HIDEABLE, needsWork, RESTORABLE } from '../domain/reports';
import type { SuspensionSource } from '../domain/suspensions';
import { reportAmendment, changeAmendmentModeration } from '../server/amendment-moderation';
import { changeBillModeration, reportBill } from '../server/bill-moderation';
import { lastChairAction } from '../server/chairs';
import { changeCommentaryModeration, reportCommentary } from '../server/commentaries';
import { billModerationLogPage, changePostStatus, reportPost } from '../server/post-moderation';
import { dismissReports } from '../server/report-checks';
import { changeStatus, moderationLogPage, reportIssue } from '../server/reports';
import { changeSolutionStatus, reportSolution } from '../server/solutions';
import { staffWorkCount } from '../server/staff-work';
import { changeTobenModeration, reportToben, tobenModerationLogPage } from '../server/toben-questions';
import { NOW, S, world } from './staff-world';

const op = { userId: 'op', role: 'operator' as const };
const KINDS = ['issue', 'solution', 'post', 'bill', 'amendment', 'commentary', 'toben'] as const;
type Kind = (typeof KINDS)[number];
const sourceOf = (kind: Kind): SuspensionSource => (kind === 'toben' ? 'toben_question' : kind);
type World = ReturnType<typeof world>;

/** 種類ごとの、通報する・隠す・戻す（実際の操作を通す） */
function ops(w: World, kind: Kind, id: number) {
	const billId = () => (w.sqlite.prepare(`SELECT bill_id AS b FROM ${{ post: 'posts', amendment: 'amendments', commentary: 'expert_commentaries' }[kind as 'post']} WHERE id = ?`).get(id) as { b: number }).b;
	const eventId = () => (w.sqlite.prepare('SELECT event_id AS e FROM toben_questions WHERE id = ?').get(id) as { e: number }).e;
	const report = async (by: string, now: number) => {
		w.sqlite.prepare("INSERT OR IGNORE INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)").run(by, by, `${by}@test.invalid`);
		const actor = { userId: by, registeredAt: 0, ipHash: `ip-${by}` };
		const value = { reason: 'spam' as const, note: null };
		const r = await {
			issue: () => reportIssue(w.db, actor, id, value, now),
			solution: () => reportSolution(w.db, actor, id, value, now),
			post: () => reportPost(w.db, actor, { id, billId: billId() }, value, now),
			bill: () => reportBill(w.db, actor, id, value, now, null),
			amendment: () => reportAmendment(w.db, actor, { id, billId: billId(), closesAt: Infinity }, value, now),
			commentary: () => reportCommentary(w.db, actor, { id, billId: billId() }, value, now),
			toben: () => reportToben(w.db, actor, { kind: 'question', id, eventId: eventId() }, value, now)
		}[kind]();
		expect(r).toMatchObject({ ok: true, already: false });
	};
	const change = (to: 'hidden' | 'restored', now: number) => {
		const rest = [to === 'hidden' ? HIDEABLE : RESTORABLE, to, op, to === 'hidden' ? ('spam' as const) : null, 'メモ', now] as const;
		return {
			issue: () => changeStatus(w.db, id, ...rest),
			solution: () => changeSolutionStatus(w.db, id, ...rest),
			post: () => changePostStatus(w.db, id, ...rest),
			bill: () => changeBillModeration(w.db, id, ...rest),
			amendment: () => changeAmendmentModeration(w.db, id, ...rest),
			commentary: () => changeCommentaryModeration(w.db, id, ...rest),
			toben: () => changeTobenModeration(w.db, 'question', id, ...rest)
		}[kind]();
	};
	const row = async () => (await w.rowsOf(op)).find((r) => r.kind === sourceOf(kind) && r.id === id)!;
	const dismiss = (seen: number, now = NOW, note: string | null = null) => dismissReports(w.db, sourceOf(kind), id, seen, op, note, now);
	const logs = () => ['moderation_logs', 'bill_moderation_logs', 'toben_moderation_logs'].flatMap((t) => w.sqlite.prepare(`SELECT action, actor, actor_user_id AS who, note, created_at AS at FROM ${t} WHERE action = 'dismiss'`).all().map((r) => ({ ...r })));
	return { report, change, row, dismiss, logs };
}
/** 発議の前の法案は、通報で自動で見えなくなる。ほかの種類と同じ条件で見るため */
const make = (w: World, kind: Kind) => {
	const id = w.make[kind]('visible', null);
	if (kind === 'bill') w.sqlite.prepare("UPDATE bills SET status = 'draft', proposed_at = NULL WHERE id = ?").run(id);
	return id;
};

test.each(KINDS)('基準1〜3：「問題なし」にすると見えたまま件数から外れ、新しい通報だけで戻る（%s）', async (kind) => {
	const w = world();
	const o = ops(w, kind, make(w, kind));
	await o.report('t1', NOW);
	const before = await o.row();
	expect([needsWork(before), before.fresh, before.checkedAt]).toEqual([true, 1, null]);
	expect(await staffWorkCount(w.db, op)).toBe(1);

	expect(await o.dismiss(before.lastSeen!, NOW + 1, '確かめた')).toBe('ok');
	const after = await o.row();
	expect([after.status, needsWork(after), after.fresh, after.checkedAt, after.total]).toEqual(['visible', false, 0, NOW + 1, 1]);
	expect(await staffWorkCount(w.db, op)).toBe(0);
	expect(o.logs()).toEqual([{ action: 'dismiss', actor: 'operator', who: 'op', note: '確かめた', at: NOW + 1 }]);
	// 押し直しても、記録は増えない
	expect(await o.dismiss(before.lastSeen!, NOW + 2)).toBe('stale');
	expect(o.logs()).toHaveLength(1);

	await o.report('t2', NOW + 3);
	const again = await o.row();
	expect([needsWork(again), again.fresh, again.total]).toEqual([true, 1, 2]);
	expect(await staffWorkCount(w.db, op)).toBe(1);
	expect(await w.listed(op)).toBe(1);
	expect(await o.dismiss(again.lastSeen!, NOW + 4)).toBe('ok');
	expect(await staffWorkCount(w.db, op)).toBe(0);
	// 書いた人に知らせない（通報があったことが伝わるため）
	expect(w.sqlite.prepare('SELECT * FROM notifications').all()).toEqual([]);
});

test.each(KINDS)('画面を開いたあとに来た通報は、確かめたことにならない。時刻が同じか、前でも同じ（%s）', async (kind) => {
	const w = world();
	const o = ops(w, kind, make(w, kind));
	await o.report('t1', NOW);
	const { lastSeen: lastReport } = await o.row();
	// 受け付けの時刻は早いのに、書かれるのが遅れた通報
	await o.report('t2', NOW - 5);
	expect(await o.dismiss(lastReport!, NOW)).toBe('ok');
	const row = await o.row();
	expect([needsWork(row), row.fresh]).toEqual([true, 1]);
	// その投稿の通報でない番号では、確かめたことにできない
	expect(await o.dismiss(lastReport! + 1000, NOW + 1)).toBe('stale');
	expect(needsWork(await o.row())).toBe(true);
});

test.each(KINDS)('基準6・7：自動で隠れたもの、隠したものは「問題なし」にできない。先に隠されていたら、何も書かない（%s）', async (kind) => {
	const w = world();
	const o = ops(w, kind, make(w, kind));
	for (const by of ['t1', 't2', 't3']) await o.report(by, NOW);
	const auto = await o.row();
	expect(auto.status).toBe('auto_hidden');
	expect(await o.dismiss(auto.lastSeen!)).toBe('stale');
	expect(await o.change('hidden', NOW + 1)).toBe(true);
	expect(await o.dismiss(auto.lastSeen!)).toBe('stale');
	expect([o.logs(), w.sqlite.prepare('SELECT * FROM report_checks').all()]).toEqual([[], []]);

	// 表示に戻すと、前の通報は確かめたもの。そのあとの通報は「問題なし」にできる
	expect(await o.change('restored', NOW + 2)).toBe(true);
	expect(needsWork(await o.row())).toBe(false);
	await o.report('t4', NOW + 3);
	const row = await o.row();
	expect([row.status, needsWork(row), row.fresh]).toEqual(['restored', true, 1]);
	expect(await o.dismiss(row.lastSeen!, NOW + 4)).toBe('ok');
	expect([(await o.row()).status, needsWork(await o.row())]).toEqual(['restored', false]);
	expect(await staffWorkCount(w.db, op)).toBe(0);
});

test.each(KINDS)('「問題なし」にした投稿は、そのあとの通報では自動で見えなくならない（公開の基準のとおり）。隠すことはできる（%s）', async (kind) => {
	const w = world();
	const o = ops(w, kind, make(w, kind));
	await o.report('t1', NOW);
	expect(await o.dismiss((await o.row()).lastSeen!)).toBe('ok');
	for (const by of ['t2', 't3', 't4']) await o.report(by, NOW + 1);
	const row = await o.row();
	expect([row.status, needsWork(row), row.fresh]).toEqual(['visible', true, 3]);
	expect(await o.change('hidden', NOW + 2)).toBe(true);
	expect(await o.row()).toMatchObject({ status: 'hidden' });
});

test.each(KINDS)('基準7：開いたあとで、ほかの人が隠して表示に戻していたら、古い画面からは何も書かない（%s）', async (kind) => {
	const w = world();
	const o = ops(w, kind, make(w, kind));
	await o.report('t1', NOW);
	const old = (await o.row()).lastSeen!;
	expect(await o.change('hidden', NOW + 1)).toBe(true);
	expect(await o.change('restored', NOW + 2)).toBe(true);
	expect(await o.dismiss(old, NOW + 3)).toBe('stale');
	// 戻したあとに新しい通報が来ていても、見ていない分は確かめたことにならない
	await o.report('t2', NOW + 4);
	expect(await o.dismiss(old, NOW + 5)).toBe('stale');
	expect([o.logs(), w.sqlite.prepare('SELECT * FROM report_checks').all()]).toEqual([[], []]);
	expect(await o.dismiss((await o.row()).lastSeen!, NOW + 6)).toBe('ok');
});

test('同時に2人が押しても、記録は1つ。片方が古い画面でも、進んだ所は戻らない', async () => {
	const w = world();
	const o = ops(w, 'issue', make(w, 'issue'));
	await o.report('t1', NOW);
	const old = (await o.row()).lastSeen!;
	await o.report('t2', NOW + 1);
	const latest = (await o.row()).lastSeen!;
	const results = await Promise.all([o.dismiss(latest, NOW + 2), o.dismiss(latest, NOW + 2)]);
	expect(results.sort()).toEqual(['ok', 'stale']);
	expect(o.logs()).toHaveLength(1);
	expect(await o.dismiss(old, NOW + 3)).toBe('stale');
	expect(needsWork(await o.row())).toBe(false);
});

test('番号が同じでも、種類が違えば別に扱う（答弁イベントの質問と答弁も）', async () => {
	const w = world();
	const q = w.make.toben('visible', 50);
	const a = w.insert('toben_answers', { question_id: q, user_id: 'writer', body: '答弁', created_at: 0 });
	const seen = w.insert('toben_reports', { target_kind: 'answer', target_id: a, user_id: 'r1', reason: 'spam', counted: 1, created_at: 60 });
	w.make.issue('visible', 50);
	expect([q, a]).toEqual([1, 1]);
	expect(await dismissReports(w.db, 'toben_answer', a, seen, op, null, NOW)).toBe('ok');
	const left = (await w.rowsOf(op)).filter(needsWork).map((r) => r.kind);
	expect(left).toEqual(['issue', 'toben_question']);
	expect(await staffWorkCount(w.db, op)).toBe(2);
	// 質問の通報の番号で、答弁は確かめられない
	const other = (w.sqlite.prepare("SELECT id FROM toben_reports WHERE target_kind = 'question'").get() as { id: number }).id;
	expect(await dismissReports(w.db, 'toben_answer', a, other, op, null, NOW)).toBe('stale');
});

test('基準5：公開の記録に、いつ・だれの役で確かめたかが出る。人の番号と、通報した人は出ない。委員長の操作は「最後の操作」に数える', async () => {
	const w = world();
	const chair = { userId: 'chair', role: 'chair' as const };
	for (const kind of KINDS) {
		const o = ops(w, kind, make(w, kind));
		await o.report('tsuhosha', NOW);
		const row = await o.row();
		expect(await dismissReports(w.db, sourceOf(kind), row.id, row.lastSeen!, kind === 'issue' ? chair : op, kind === 'post' ? '確かめた' : null, NOW), kind).toBe('ok');
	}
	const [issues, bills, toben] = [(await moderationLogPage(w.db, 1)).rows, (await billModerationLogPage(w.db, 1)).rows, (await tobenModerationLogPage(w.db, 1)).rows];
	expect(issues.map((r) => [r.action, r.actor, r.solutionId === null, r.reason])).toEqual([['dismiss', 'operator', false, null], ['dismiss', 'chair', true, null]]);
	expect(bills.map((r) => [r.action, r.kind, r.note])).toEqual([['dismiss', 'commentary', null], ['dismiss', 'amendment', null], ['dismiss', 'bill', null], ['dismiss', 'question', '確かめた']]);
	expect(toben.map((r) => [r.action, r.kind])).toEqual([['dismiss', 'question']]);
	expect(JSON.stringify([issues, bills, toben])).not.toMatch(/tsuhosha|"op"|actorUserId/);
	expect(await lastChairAction(w.db, 'chair', S)).toBe(NOW);
});
