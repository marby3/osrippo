// アカウントを止める・解除する（Issue #231 基準3。設計書 docs/spec/231-b.md の J・K・Q）。運営だけ。
// 投稿から書いた人へたどるが、名前と内部の番号は、運営の画面にも渡さない
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { amendments, bills, expertCommentaries, issues, posts, solutions, suspensions, tobenAnswers, tobenQuestions, user } from '../db/schema';
import { DAY } from '../domain/limits';
import { sessionAt } from '../domain/session';
import type { SuspensionInput, SuspensionSource } from '../domain/suspensions';
import { amendmentStaffAccess } from './amendment-moderation';
import { billStaffAccess } from './bill-moderation';
import { savedBill } from './bills';
import { commentaryStaffAccess } from './commentaries';
import type { Db } from './law';
import { notify, oneUser } from './notifications';
import { postStaffAccess } from './post-moderation';
import { reportedOrHidden } from './report-checks';
import { suspensionActive } from './suspensions';
import { tobenStaffAccess } from './toben-questions';

/** 運営（user.role が operator の人）。呼ぶ側が確かめる */
export type Operator = { userId: string; role: 'operator' };
export type SuspensionAccess = 'missing' | 'own' | 'involved' | 'staff' | 'ok';

/** もとの投稿：書いた人（外へ渡さない）、文、開くページ */
async function sourceOf(db: Db, kind: SuspensionSource, id: number): Promise<{ userId: string; text: string; href: string } | null> {
	const one = async (query: Promise<{ userId: string; text: string | null; at: number }[]>, href: (at: number) => string) => {
		const [row] = await query;
		return row ? { userId: row.userId, text: row.text ?? '', href: href(row.at) } : null;
	};
	switch (kind) {
		case 'issue':
			return one(db.select({ userId: issues.userId, text: issues.title, at: issues.id }).from(issues).where(eq(issues.id, id)), (at) => `/kadai/${at}`);
		case 'solution':
			return one(db.select({ userId: solutions.userId, text: solutions.body, at: solutions.issueId }).from(solutions).where(eq(solutions.id, id)), (at) => `/kadai/${at}/kaiketsu`);
		case 'bill':
			return one(db.select({ userId: bills.userId, text: bills.title, at: bills.id }).from(bills).where(and(eq(bills.id, id), savedBill)), (at) => `/houan/${at}`);
		case 'post':
			return one(db.select({ userId: posts.userId, text: posts.body, at: posts.billId }).from(posts).where(eq(posts.id, id)), (at) => `/houan/${at}/shitsugi`);
		case 'amendment':
			return one(db.select({ userId: amendments.userId, text: amendments.reason, at: amendments.billId }).from(amendments).where(eq(amendments.id, id)), (at) => `/houan/${at}/shusei`);
		case 'commentary':
			return one(db.select({ userId: expertCommentaries.userId, text: expertCommentaries.body, at: expertCommentaries.billId }).from(expertCommentaries).where(eq(expertCommentaries.id, id)), (at) => `/houan/${at}`);
		case 'toben_question':
			return one(db.select({ userId: tobenQuestions.userId, text: tobenQuestions.body, at: tobenQuestions.eventId }).from(tobenQuestions).where(eq(tobenQuestions.id, id)), (at) => `/toben/${at}`);
		case 'toben_answer':
			return one(
				db.select({ userId: tobenAnswers.userId, text: tobenAnswers.body, at: tobenQuestions.eventId }).from(tobenAnswers).innerJoin(tobenQuestions, eq(tobenQuestions.id, tobenAnswers.questionId)).where(eq(tobenAnswers.id, id)),
				(at) => `/toben/${at}`
			);
	}
}

/** その投稿から、書いた人を止められるか。ほかの人の通報がなく、非表示でもない投稿は missing（番号を順に開いて、書いた人を突き合わせられないように。Issue #320）。投稿を扱えない運営（自分のもの、関わった法案のもの）は止められない。役職のある人は、先に役職を外す */
export async function suspensionAccess(db: Db, kind: SuspensionSource, id: number, staff: Operator): Promise<SuspensionAccess> {
	const source = await sourceOf(db, kind, id);
	if (!source || !(await reportedOrHidden(db, kind, id, staff.userId))) return 'missing';
	if (source.userId === staff.userId) return 'own';
	const access = {
		issue: () => 'ok' as const,
		solution: () => 'ok' as const,
		bill: () => billStaffAccess(db, id, staff),
		post: () => postStaffAccess(db, id, staff),
		amendment: () => amendmentStaffAccess(db, id, staff),
		commentary: () => commentaryStaffAccess(db, id, staff),
		toben_question: () => tobenStaffAccess(db, 'question', id, staff),
		toben_answer: () => tobenStaffAccess(db, 'answer', id, staff)
	}[kind];
	const result = await access();
	if (result !== 'ok') return result;
	const [author] = await db.select({ role: user.role }).from(user).where(eq(user.id, source.userId));
	return author?.role ? 'staff' : 'ok';
}

const HIDDEN = sql`('auto_hidden', 'hidden')`;

/** 止める画面のデータ：もとの投稿、その人の非表示になっている投稿の数、過去の停止の期間。だれか、理由、メモ、解除のことは渡さない（決めたことK） */
export async function suspensionSubject(db: Db, kind: SuspensionSource, id: number) {
	const source = await sourceOf(db, kind, id);
	if (!source) return null;
	const u = source.userId;
	const hiddenIn = (table: SQL, status: SQL) => sql`(SELECT count(*) FROM ${table} t WHERE t.user_id = ${u} AND t.${status} IN ${HIDDEN})`;
	const status = sql`status`;
	const moderation = sql`moderation_status`;
	const [[{ hidden }], past] = await Promise.all([
		db
			.select({
				hidden: sql<number>`${hiddenIn(sql`issues`, status)} + ${hiddenIn(sql`solutions`, status)} + ${hiddenIn(sql`posts`, status)} + ${hiddenIn(sql`bills`, moderation)} + ${hiddenIn(sql`amendments`, moderation)} + ${hiddenIn(sql`expert_commentaries`, moderation)} + ${hiddenIn(sql`toben_questions`, moderation)} + ${hiddenIn(sql`toben_answers`, moderation)}`
			})
			.from(user)
			.where(eq(user.id, u)),
		db.select({ createdAt: suspensions.createdAt, until: suspensions.until, days: suspensions.days }).from(suspensions).where(eq(suspensions.userId, u)).orderBy(desc(suspensions.id))
	]);
	return { text: source.text, href: source.href, hidden, past };
}

/** 繰り返しといまの停止の判定に使う期限と解除。サーバーの中だけで使い、画面に渡さない */
export async function suspensionHistory(db: Db, kind: SuspensionSource, id: number): Promise<{ until: number; liftedAt: number | null }[]> {
	const source = await sourceOf(db, kind, id);
	if (!source) return [];
	return db.select({ until: suspensions.until, liftedAt: suspensions.liftedAt }).from(suspensions).where(eq(suspensions.userId, source.userId));
}

/** 止める。止まっている人と役職のある人を重ねて止めないことは、同じ文で確かめる。本人に知らせる */
export async function suspend(
	db: Db,
	staff: Operator,
	kind: SuspensionSource,
	id: number,
	value: SuspensionInput,
	now: number
): Promise<{ ok: true; id: number } | { ok: false; reason: Exclude<SuspensionAccess, 'ok'> | 'active' }> {
	const access = await suspensionAccess(db, kind, id, staff);
	if (access !== 'ok') return { ok: false, reason: access };
	const source = await sourceOf(db, kind, id);
	if (!source) return { ok: false, reason: 'missing' };
	const [row] = await db
		.insert(suspensions)
		.select(
			sql`SELECT NULL, u.id, ${value.reason}, ${value.days}, ${value.note}, ${value.staffNote}, ${kind}, ${id}, ${now}, ${now + value.days * DAY}, ${staff.userId}, NULL, NULL, NULL FROM user u
				WHERE u.id = ${source.userId} AND u.role IS NULL
				AND NOT EXISTS (SELECT 1 FROM suspensions s WHERE s.user_id = u.id AND s.lifted_at IS NULL AND s.until > ${now})`
		)
		.returning({ id: suspensions.id });
	if (!row) return { ok: false, reason: 'active' };
	await notify(db, oneUser(source.userId), 'account_suspended', row.id, now, now);
	return { ok: true, id: row.id };
}

/** 期限の前に解除する。止まっているときだけ true */
export async function liftSuspension(db: Db, id: number, staff: Operator, note: string, now: number): Promise<boolean> {
	const [row] = await db
		.update(suspensions)
		.set({ liftedAt: now, liftedBy: staff.userId, liftNote: note })
		.where(and(eq(suspensions.id, id), suspensionActive(now)))
		.returning({ userId: suspensions.userId });
	if (!row) return false;
	await notify(db, oneUser(row.userId), 'account_restored', id, now, now);
	return true;
}

/** 止めているアカウントの一覧。人の名前の一覧にはしない（もとの投稿から見る）。open は、もとの投稿からいまも開けるか */
export async function activeSuspensionList(db: Db, now: number, staffId: string) {
	const rows = await db
		.select({
			id: suspensions.id,
			reason: suspensions.reason,
			days: suspensions.days,
			note: suspensions.note,
			staffNote: suspensions.staffNote,
			sourceKind: suspensions.sourceKind,
			sourceId: suspensions.sourceId,
			createdAt: suspensions.createdAt,
			until: suspensions.until
		})
		.from(suspensions)
		.where(suspensionActive(now))
		.orderBy(desc(suspensions.id));
	return Promise.all(rows.map(async (r) => ({ ...r, open: await reportedOrHidden(db, r.sourceKind, r.sourceId, staffId) })));
}

/** 公開の記録（/unei）：終わった会期ごとの、止めた件数と解除した件数だけ。新しい順。件数のない会期は出さない */
export async function suspensionCounts(db: Db, now: number, minutes: number | null): Promise<{ session: string; suspended: number; lifted: number }[]> {
	const rows = await db.select({ createdAt: suspensions.createdAt, liftedAt: suspensions.liftedAt }).from(suspensions);
	const counts = new Map<string, { startsAt: number; suspended: number; lifted: number }>();
	const add = (at: number | null, field: 'suspended' | 'lifted') => {
		if (at === null) return;
		const session = sessionAt(at, minutes);
		if (now < session.endsAt) return;
		const count = counts.get(session.key) ?? { startsAt: session.startsAt, suspended: 0, lifted: 0 };
		count[field] += 1;
		counts.set(session.key, count);
	};
	for (const r of rows) {
		add(r.createdAt, 'suspended');
		add(r.liftedAt, 'lifted');
	}
	return [...counts].sort(([, a], [, b]) => b.startsAt - a.startsAt).map(([session, { suspended, lifted }]) => ({ session, suspended, lifted }));
}
