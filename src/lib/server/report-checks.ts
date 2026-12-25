// 通報を確かめて「問題なし」にする（Issue #297。設計書 docs/spec/297.md）。役職、国、自分のものと関わりは、呼ぶ側が確かめる
// 止める画面を開ける投稿の条件（Issue #320）も、同じ表を使うのでここに置く
import { sql, type SQL } from 'drizzle-orm';
import { billModerationLogs, moderationLogs, reportChecks, tobenModerationLogs } from '../db/schema';
import type { SuspensionSource } from '../domain/suspensions';
import type { StaffRole } from './chairs';
import type { BatchDb, Db } from './law';
import { POST_HIDDEN_SQL } from './post-status';

type Staff = { userId: string; role: StaffRole };

/** 種類ごとの、投稿の表と、状態とその時刻の列、通報の表と条件（名前の通報は別に確かめる。name-staff.ts の dismissNameReports）。どれも決まった文字だけ（受け取った値を入れない） */
const TARGETS: Record<SuspensionSource, { table: string; status: string; changed: string; reports: string; of: string }> = {
	issue: { table: 'issues', status: 'status', changed: 'status_changed_at', reports: 'reports', of: 'r.issue_id = t.id' },
	solution: { table: 'solutions', status: 'status', changed: 'status_changed_at', reports: 'solution_reports', of: 'r.solution_id = t.id' },
	post: { table: 'posts', status: 'status', changed: 'status_changed_at', reports: 'post_reports', of: 'r.post_id = t.id' },
	bill: { table: 'bills', status: 'moderation_status', changed: 'moderation_changed_at', reports: 'bill_reports', of: "r.bill_id = t.id AND r.reason <> 'name'" },
	amendment: { table: 'amendments', status: 'moderation_status', changed: 'moderation_changed_at', reports: 'amendment_reports', of: 'r.amendment_id = t.id' },
	commentary: { table: 'expert_commentaries', status: 'moderation_status', changed: 'moderation_changed_at', reports: 'commentary_reports', of: "r.commentary_id = t.id AND r.reason <> 'name'" },
	toben_question: { table: 'toben_questions', status: 'moderation_status', changed: 'moderation_changed_at', reports: 'toben_reports', of: "r.target_kind = 'question' AND r.target_id = t.id AND r.reason <> 'name'" },
	toben_answer: { table: 'toben_answers', status: 'moderation_status', changed: 'moderation_changed_at', reports: 'toben_reports', of: "r.target_kind = 'answer' AND r.target_id = t.id AND r.reason <> 'name'" }
};

/** ほかの人の通報があるか、非表示になっているか。止める画面を開ける投稿の条件（Issue #320）。見ている運営（staffId）自身の通報と、名前だけの通報は数えない */
export async function reportedOrHidden(db: Db, kind: SuspensionSource, id: number, staffId: string): Promise<boolean> {
	const t = TARGETS[kind];
	const rows = await db
		.select({ id: sql<number>`t.id` })
		.from(sql`${sql.raw(t.table)} t`)
		.where(sql`t.id = ${id} AND (t.${sql.raw(t.status)} IN (${POST_HIDDEN_SQL}) OR EXISTS (SELECT 1 FROM ${sql.raw(t.reports)} r WHERE ${sql.raw(t.of)} AND r.user_id <> ${staffId}))`);
	return rows.length > 0;
}

/** 見えている投稿のうち、通報が自分のものだけのもの（種類-番号）。運営の画面で、開けないリンクを出さないために使う。reportedOrHidden と同じ数え方 */
export async function onlyOwnReports(db: Db, staffId: string): Promise<string[]> {
	const found = await Promise.all(
		(Object.entries(TARGETS) as [SuspensionSource, (typeof TARGETS)[SuspensionSource]][]).map(async ([kind, t]) => {
			const of = sql.raw(t.of);
			const rows = await db
				.selectDistinct({ id: sql<number>`t.id` })
				.from(sql`${sql.raw(t.reports)} r JOIN ${sql.raw(t.table)} t ON ${of}`)
				.where(sql`r.user_id = ${staffId} AND t.${sql.raw(t.status)} NOT IN (${POST_HIDDEN_SQL}) AND NOT EXISTS (SELECT 1 FROM ${sql.raw(t.reports)} r WHERE ${of} AND r.user_id <> ${staffId})`);
			return rows.map((r) => `${kind}-${r.id}`);
		})
	);
	return found.flat();
}

/** 記録の行。全列を schema.ts の順に並べる（列を足すとここも直す）。from は投稿の表 t */
function logStatement(db: Db, kind: SuspensionSource, staff: Staff, note: string | null, now: number, from: SQL) {
	const who = sql`'dismiss', ${staff.role}, ${staff.userId}, NULL, ${note}`;
	if (kind === 'issue') return db.insert(moderationLogs).select(sql`SELECT NULL, t.id, ${who}, NULL, NULL, ${now} ${from}`);
	if (kind === 'solution') return db.insert(moderationLogs).select(sql`SELECT NULL, t.issue_id, ${who}, NULL, t.id, ${now} ${from}`);
	if (kind === 'toben_question') return db.insert(tobenModerationLogs).select(sql`SELECT NULL, t.event_id, 'question', t.id, ${who}, ${now} ${from}`);
	if (kind === 'toben_answer') return db.insert(tobenModerationLogs).select(sql`SELECT NULL, (SELECT q.event_id FROM toben_questions q WHERE q.id = t.question_id), 'answer', t.id, ${who}, ${now} ${from}`);
	const id = (is: SuspensionSource) => (kind === is ? sql`t.id` : sql`NULL`);
	return db
		.insert(billModerationLogs)
		.select(sql`SELECT NULL, ${kind === 'bill' ? sql`t.id` : sql`t.bill_id`}, ${id('post')}, ${who}, ${now}, ${id('amendment')}, NULL, ${id('commentary')}, ${kind === 'bill' ? sql`'bill'` : sql`NULL`} ${from}`);
}

/**
 * seen（画面に出ていた最後の通報の番号）までを確かめたことにする。時刻でなく番号で比べるので、押すまでに書かれた通報は、
 * 受け付けの時刻が同じか前でも、確かめたことにならない。
 * 見えている投稿（表示中、表示に戻した）で、seen がその投稿の通報で、まだそこまで確かめていないときだけ書く。条件は書く文の中で
 * 見るので、同時に隠されたり、2人が押したりしても食い違わない。表示に戻したものは、戻したあとの通報を見ているときだけ（前の通報は、戻したときに確かめてある）。
 * 書けなければ stale
 */
export async function dismissReports(db: BatchDb, kind: SuspensionSource, id: number, seen: number, staff: Staff, note: string | null, now: number): Promise<'ok' | 'stale'> {
	const t = TARGETS[kind];
	const from = sql`FROM ${sql.raw(t.table)} t WHERE t.id = ${id} AND t.${sql.raw(t.status)} IN ('visible', 'restored')
		AND EXISTS (SELECT 1 FROM ${sql.raw(t.reports)} r WHERE r.id = ${seen} AND ${sql.raw(t.of)})
		AND NOT EXISTS (SELECT 1 FROM report_checks k WHERE k.kind = ${kind} AND k.target_id = t.id AND k.last_report_id >= ${seen})
		AND (t.${sql.raw(t.status)} = 'visible' OR EXISTS (SELECT 1 FROM ${sql.raw(t.reports)} r WHERE r.id <= ${seen} AND ${sql.raw(t.of)} AND r.created_at > t.${sql.raw(t.changed)}))`;
	const results = (await db.batch([
		// 記録が先。条件は、確かめた所が進む前に見る
		logStatement(db, kind, staff, note, now, from),
		db
			.insert(reportChecks)
			.select(sql`SELECT ${kind}, t.id, ${seen}, ${now} ${from}`)
			.onConflictDoUpdate({ target: [reportChecks.kind, reportChecks.targetId], set: { lastReportId: sql`excluded.last_report_id`, checkedAt: sql`excluded.checked_at` } })
			.returning({ targetId: reportChecks.targetId })
	] as never)) as unknown as unknown[][];
	return (results[1] ?? []).length ? 'ok' : 'stale';
}
