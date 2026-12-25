// ヘッダーの「運営の画面」（Issue #289。設計書 docs/spec/289.md）。だれに出すかと、対応が要るものの件数。
// 件数の決まりは needsWork（src/lib/domain/reports.ts）と同じ。画面の一覧と合うことは src/lib/db/staff-work.test.ts で確かめる
import { and, countDistinct, eq, ne, sql } from 'drizzle-orm';
import { amendmentReports, amendments, billReports, billResults, bills, commentaryReports, expertCommentaries, issues, postReports, posts, reports, solutionReports, solutions, tobenAnswers, tobenQuestions, tobenReports, voteReviews, type ROLES } from '../db/schema';
import { amendmentPartySql } from './amendment-moderation';
import { canModerateBills } from './bill-moderation';
import { savedBill } from './bills';
import { chairPowerOf, type StaffRole } from './chairs';
import type { Db } from './law';
import { nameWorkCount } from './name-staff';
import { reportNeedsWork } from './needs-work';
import { involvedSql } from './results';

type Staff = { userId: string; role: StaffRole };

/** 対応が要るものの件数。通報の表から始めるので、通報された数だけ読む。役職のある人だけに使う（ふつうの参加者では呼ばない） */
export async function staffWorkCount(db: Db, staff: Staff, now: number = Date.now()): Promise<number> {
	const notInvolved = sql`NOT ${involvedSql(staff.userId, staff.role)}`;
	const rows = await Promise.all([
		db.select({ n: countDistinct(issues.id) }).from(reports).innerJoin(issues, eq(issues.id, reports.issueId)).where(and(ne(issues.userId, staff.userId), reportNeedsWork({ kind: 'issue', id: issues.id, status: issues.status, changedAt: issues.statusChangedAt, reportId: reports.id, reportedAt: reports.createdAt }))),
		db.select({ n: countDistinct(solutions.id) }).from(solutionReports).innerJoin(solutions, eq(solutions.id, solutionReports.solutionId)).where(and(ne(solutions.userId, staff.userId), reportNeedsWork({ kind: 'solution', id: solutions.id, status: solutions.status, changedAt: solutions.statusChangedAt, reportId: solutionReports.id, reportedAt: solutionReports.createdAt }))),
		db
			.select({ n: countDistinct(posts.id) })
			.from(postReports)
			.innerJoin(posts, eq(posts.id, postReports.postId))
			.innerJoin(bills, eq(bills.id, posts.billId))
			.where(and(ne(posts.userId, staff.userId), reportNeedsWork({ kind: 'post', id: posts.id, status: posts.status, changedAt: posts.statusChangedAt, reportId: postReports.id, reportedAt: postReports.createdAt }), notInvolved)),
		canModerateBills(staff.role)
			? db.select({ n: countDistinct(bills.id) }).from(billReports).innerJoin(bills, eq(bills.id, billReports.billId)).where(and(savedBill, ne(billReports.reason, 'name'), reportNeedsWork({ kind: 'bill', id: bills.id, status: bills.moderationStatus, changedAt: bills.moderationChangedAt, reportId: billReports.id, reportedAt: billReports.createdAt }), notInvolved))
			: [],
		db
			.select({ n: countDistinct(amendments.id) })
			.from(amendmentReports)
			.innerJoin(amendments, eq(amendments.id, amendmentReports.amendmentId))
			.innerJoin(bills, eq(bills.id, amendments.billId))
			.where(and(reportNeedsWork({ kind: 'amendment', id: amendments.id, status: amendments.moderationStatus, changedAt: amendments.moderationChangedAt, reportId: amendmentReports.id, reportedAt: amendmentReports.createdAt }), sql`NOT ${amendmentPartySql(staff.userId, staff.role)}`)),
		db
			.select({ n: countDistinct(expertCommentaries.id) })
			.from(commentaryReports)
			.innerJoin(expertCommentaries, eq(expertCommentaries.id, commentaryReports.commentaryId))
			.innerJoin(bills, eq(bills.id, expertCommentaries.billId))
			.where(and(ne(expertCommentaries.userId, staff.userId), ne(commentaryReports.reason, 'name'), reportNeedsWork({ kind: 'commentary', id: expertCommentaries.id, status: expertCommentaries.moderationStatus, changedAt: expertCommentaries.moderationChangedAt, reportId: commentaryReports.id, reportedAt: commentaryReports.createdAt }), notInvolved)),
		db
			.select({ n: countDistinct(tobenQuestions.id) })
			.from(tobenReports)
			.innerJoin(tobenQuestions, and(eq(tobenReports.targetKind, 'question'), eq(tobenQuestions.id, tobenReports.targetId)))
			.where(and(ne(tobenQuestions.userId, staff.userId), ne(tobenReports.reason, 'name'), reportNeedsWork({ kind: 'toben_question', id: tobenQuestions.id, status: tobenQuestions.moderationStatus, changedAt: tobenQuestions.moderationChangedAt, reportId: tobenReports.id, reportedAt: tobenReports.createdAt }))),
		db
			.select({ n: countDistinct(tobenAnswers.id) })
			.from(tobenReports)
			.innerJoin(tobenAnswers, and(eq(tobenReports.targetKind, 'answer'), eq(tobenAnswers.id, tobenReports.targetId)))
			.innerJoin(tobenQuestions, eq(tobenQuestions.id, tobenAnswers.questionId))
			.where(and(ne(tobenAnswers.userId, staff.userId), ne(tobenQuestions.userId, staff.userId), ne(tobenReports.reason, 'name'), reportNeedsWork({ kind: 'toben_answer', id: tobenAnswers.id, status: tobenAnswers.moderationStatus, changedAt: tobenAnswers.moderationChangedAt, reportId: tobenReports.id, reportedAt: tobenReports.createdAt }))),
		db
			.select({ n: countDistinct(bills.id) })
			.from(voteReviews)
			.innerJoin(bills, eq(bills.id, voteReviews.billId))
			.innerJoin(billResults, and(eq(billResults.sessionKey, voteReviews.sessionKey), eq(billResults.billId, voteReviews.billId)))
			.where(and(eq(voteReviews.status, 'open'), notInvolved)),
		// 名前の通報（docs/spec/290.md の Q）。名前を戻せる運営だけ
		staff.role === 'operator' ? nameWorkCount(db, { userId: staff.userId, role: 'operator' }, now).then((n) => [{ n }]) : []
	]);
	return rows.reduce((sum, [row]) => sum + (row?.n ?? 0), 0);
}

/**
 * ヘッダーに「運営の画面」を出すなら、その件数。出さない人には null。
 * 役職（user.role）はセッションと一緒に読んだ値、委員長と理事の行があるか（term）は通知の数と一緒に読んだ値で判断するので、
 * ふつうの参加者では D1 を読まない。画面を開けるかは、いままでどおり /kanri が確かめる
 */
export async function staffMenuOf(db: Db, user: { id: string; role: (typeof ROLES)[number] | null }, term: boolean, now: number, minutes: number | null): Promise<{ count: number } | null> {
	const role = user.role ?? (term ? await chairPowerOf(db, user.id, now, minutes) : null);
	return role === null ? null : { count: await staffWorkCount(db, { userId: user.id, role }, now) };
}
