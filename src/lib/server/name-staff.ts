// 運営が名前を「参加者」＋6桁に戻す（Issue #290 基準7。設計書 docs/spec/290.md の L・P〜R）。運営（operator）だけで、呼ぶ側が確かめる。
// 公開で名前が出ている所からだけ開く。名前の出ない投稿からは開けない（だれが書いたかが分かってしまうため）
import { and, asc, count, countDistinct, desc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { billReports, bills, commentaryReports, expertCommentaries, nameResets, notifications, tobenAnswers, tobenEvents, tobenQuestions, tobenReports, user, userVerifications } from '../db/schema';
import { pickDisplayName } from '../domain/auth';
import { candidacyOpen, electionOf, electionOpen } from '../domain/chairs';
import { chairStartsAt } from '../domain/launch-chair';
import type { NameResetReason, NameSource } from '../domain/names';
import { sessionAt } from '../domain/session';
import type { BatchDb, Db } from './law';
import { keepOldName, nameTaken, notWithdrawnUser, oldNamesOf, verifiedKeyOf } from './names';
import { billIdShown, shownBillTitle } from './bill-visibility';
import { savedBill } from './bills';
import { POST_SHOWN_SQL } from './post-status';
import type { Operator } from './suspension-staff';
import { activeVerification, personOf, verifiedColumns, verifiedJoin } from './verifications';

const postShown = (t: SQL) => sql`${t}.moderation_status IN (${POST_SHOWN_SQL})`;

/** その所に公開で名前が出ている人の番号。非表示の投稿と、非表示の法案の解説・非表示の質問の答弁は、公開の画面に出ないので除く */
function shownIn(kind: Exclude<NameSource, 'verification'>, id: number | SQL, now: number): SQL {
	switch (kind) {
		case 'bill':
			// 提出者、共同提出者、共同起草者
			return sql`SELECT user_id FROM (SELECT user_id FROM bills WHERE id = ${id} UNION SELECT user_id FROM bill_cosponsors WHERE bill_id = ${id} AND status = 'accepted' UNION SELECT user_id FROM amendments WHERE bill_id = ${id} AND status IN ('accepted', 'passed')) WHERE ${billIdShown(id)}`;
		case 'commentary':
			return sql`SELECT c.user_id FROM expert_commentaries c WHERE c.id = ${id} AND ${postShown(sql`c`)} AND ${billIdShown(sql`c.bill_id`)}`;
		case 'toben_question':
			return sql`SELECT q.user_id FROM toben_questions q WHERE q.id = ${id} AND ${postShown(sql`q`)}`;
		case 'toben_answer':
			return sql`SELECT a.user_id FROM toben_answers a JOIN toben_questions q ON q.id = a.question_id WHERE a.id = ${id} AND ${postShown(sql`a`)} AND ${postShown(sql`q`)}`;
		case 'committee': {
			// 委員会のページに出ているあいだだけ：1月の役は15日から、候補は立候補か投票の期間だけ
			const session = sessionAt(now, null);
			const term = now >= chairStartsAt(session) ? session.key : '';
			const election = candidacyOpen(session, now) || electionOpen(session, now) ? electionOf(session, now).key : '';
			return sql`SELECT user_id FROM chair_terms WHERE committee_id = ${id} AND session_key = ${term} UNION SELECT user_id FROM chair_candidates WHERE committee_id = ${id} AND session_key = ${election}`;
		}
	}
}

/** 運営が開いた所の人。認証の一覧からのときは、認証した名前と同じ形の名前の人 */
async function targetsOf(db: Db, kind: NameSource, id: number, now: number): Promise<SQL> {
	return kind === 'verification' ? sql`SELECT id FROM user WHERE name_key = ${await verifiedKeyOf(db, id, now)}` : shownIn(kind, id, now);
}

/** 名前が出ている人。自分、退会した人、認証した名前で出ている人は除く */
const peopleAt = async (db: Db, kind: NameSource, id: number, staff: Operator, now: number) =>
	db
		.select({ id: user.id, name: user.name, key: user.nameKey })
		.from(user)
		.leftJoin(userVerifications, and(eq(userVerifications.userId, user.id), activeVerification(now)))
		.where(and(sql`${user.id} IN (${await targetsOf(db, kind, id, now)})`, ne(user.id, staff.userId), isNull(userVerifications.userId), notWithdrawnUser))
		.orderBy(asc(user.name));

/** 認証した名前で出ている人の、表示する名前。戻すのではなく、認証の画面で扱う（選挙期間中は、公開の画面と同じく名前を出さない） */
export async function verifiedAt(db: Db, kind: NameSource, id: number, staff: Operator, now: number): Promise<string[]> {
	const rows = await db
		.select({ name: user.name, ...verifiedColumns(now) })
		.from(user)
		.innerJoin(userVerifications, verifiedJoin(now))
		.where(and(sql`${user.id} IN (${await targetsOf(db, kind, id, now)})`, ne(user.id, staff.userId), notWithdrawnUser))
		.orderBy(asc(userVerifications.displayName));
	return rows.map(personOf).map((p) => p.verified?.name ?? p.name);
}

export type NameReport = { kind: Exclude<NameSource, 'committee' | 'verification'>; id: number; href: string; title: string; count: number; work: boolean };

/**
 * 通報された名前が、まだそのまま出ているか：通報の前に付けた、自分で決めた名前の人が残っている。
 * 運営が戻すか、本人が変えるか戻すか、認証した名前になれば、済んだことになる。
 * 名前が何人も出る所では、どの名前への通報か分からないので、通報のあとにその所で1人でも戻していれば、済みとみなす（docs/spec/290.md の Q）。
 * （通報の行ごとに見る。id は通報の表の列で渡す）
 */
const stillShown = (kind: NameReport['kind'], id: SQLiteColumn, reportedAt: SQLiteColumn, staff: Operator, now: number) =>
	sql`EXISTS (SELECT 1 FROM user WHERE user.id IN (${shownIn(kind, sql`${id}`, now)}) AND user.id <> ${staff.userId} AND ${notWithdrawnUser}
		AND user.name_key IS NOT NULL AND user.name_changed_at <= ${reportedAt}
		AND NOT EXISTS (SELECT 1 FROM ${userVerifications} WHERE ${userVerifications.userId} = user.id AND ${activeVerification(now)}))
		AND NOT EXISTS (SELECT 1 FROM name_resets r WHERE r.source_kind = ${kind} AND r.source_id = ${id} AND r.created_at >= ${reportedAt})`;

const tobenKind = (kind: 'question' | 'answer') => and(eq(tobenReports.reason, 'name'), eq(tobenReports.targetKind, kind));

/** 名前の通報で、対応が要るものの件数（ヘッダー。src/lib/server/staff-work.ts）。決まりは nameReports の work と同じ */
export async function nameWorkCount(db: Db, staff: Operator, now: number): Promise<number> {
	const rows = await Promise.all([
		db.select({ n: countDistinct(billReports.billId) }).from(billReports).innerJoin(bills, eq(bills.id, billReports.billId)).where(and(eq(billReports.reason, 'name'), savedBill, stillShown('bill', billReports.billId, billReports.createdAt, staff, now))),
		db.select({ n: countDistinct(commentaryReports.commentaryId) }).from(commentaryReports).innerJoin(expertCommentaries, eq(expertCommentaries.id, commentaryReports.commentaryId)).where(and(eq(commentaryReports.reason, 'name'), stillShown('commentary', commentaryReports.commentaryId, commentaryReports.createdAt, staff, now))),
		...(['question', 'answer'] as const).map((kind) =>
			db.select({ n: countDistinct(tobenReports.targetId) }).from(tobenReports).where(and(tobenKind(kind), stillShown(`toben_${kind}`, tobenReports.targetId, tobenReports.createdAt, staff, now)))
		)
	]);
	return rows.reduce((sum, [row]) => sum + row.n, 0);
}

/**
 * 「名前に問題がある」の通報の一覧（docs/spec/290.md の Q）。投稿の通報とは分け、件数と「名前を戻す」だけを出す。
 * 名前を戻すことは法案の中身に関わらないので、運営が関わった法案の分も出す。種類ごとに、対応が要るものを先に100件
 */
export async function nameReports(db: Db, staff: Operator, now: number): Promise<NameReport[]> {
	const workOf = (kind: NameReport['kind'], id: SQLiteColumn, at: SQLiteColumn) => sql<number>`max(CASE WHEN ${stillShown(kind, id, at, staff, now)} THEN 1 ELSE 0 END)`;
	const billWork = workOf('bill', billReports.billId, billReports.createdAt);
	const commentaryWork = workOf('commentary', commentaryReports.commentaryId, commentaryReports.createdAt);
	const questionWork = workOf('toben_question', tobenReports.targetId, tobenReports.createdAt);
	const answerWork = workOf('toben_answer', tobenReports.targetId, tobenReports.createdAt);
	const [onBills, onCommentaries, onQuestions, onAnswers] = await Promise.all([
		db
			.select({ id: bills.id, page: bills.id, title: shownBillTitle, count: count(billReports.id), work: billWork })
			.from(billReports)
			.innerJoin(bills, eq(bills.id, billReports.billId))
			.where(and(eq(billReports.reason, 'name'), savedBill))
			.groupBy(bills.id)
			.orderBy(desc(billWork), desc(bills.id))
			.limit(100),
		db
			.select({ id: expertCommentaries.id, page: bills.id, title: shownBillTitle, count: count(commentaryReports.id), work: commentaryWork })
			.from(commentaryReports)
			.innerJoin(expertCommentaries, eq(expertCommentaries.id, commentaryReports.commentaryId))
			.innerJoin(bills, eq(bills.id, expertCommentaries.billId))
			.where(and(eq(commentaryReports.reason, 'name'), ne(expertCommentaries.userId, staff.userId)))
			.groupBy(expertCommentaries.id)
			.orderBy(desc(commentaryWork), desc(expertCommentaries.id))
			.limit(100),
		db
			.select({ id: tobenQuestions.id, page: tobenEvents.id, title: tobenEvents.title, count: count(tobenReports.id), work: questionWork })
			.from(tobenReports)
			.innerJoin(tobenQuestions, eq(tobenQuestions.id, tobenReports.targetId))
			.innerJoin(tobenEvents, eq(tobenEvents.id, tobenQuestions.eventId))
			.where(and(tobenKind('question'), ne(tobenQuestions.userId, staff.userId)))
			.groupBy(tobenQuestions.id)
			.orderBy(desc(questionWork), desc(tobenQuestions.id))
			.limit(100),
		db
			.select({ id: tobenAnswers.id, page: tobenEvents.id, title: tobenEvents.title, count: count(tobenReports.id), work: answerWork })
			.from(tobenReports)
			.innerJoin(tobenAnswers, eq(tobenAnswers.id, tobenReports.targetId))
			.innerJoin(tobenQuestions, eq(tobenQuestions.id, tobenAnswers.questionId))
			.innerJoin(tobenEvents, eq(tobenEvents.id, tobenQuestions.eventId))
			.where(and(tobenKind('answer'), ne(tobenAnswers.userId, staff.userId)))
			.groupBy(tobenAnswers.id)
			.orderBy(desc(answerWork), desc(tobenAnswers.id))
			.limit(100)
	]);
	const view = (kind: NameReport['kind'], path: string, rows: { id: number; page: number; title: string; count: number; work: number }[]) =>
		rows.map(({ page, work, ...r }): NameReport => ({ kind, ...r, href: `${path}/${page}`, work: Boolean(work) }));
	return [...view('bill', '/houan', onBills), ...view('commentary', '/houan', onCommentaries), ...view('toben_question', '/toben', onQuestions), ...view('toben_answer', '/toben', onAnswers)];
}

export type NamedPerson = { name: string; custom: boolean; past: { name: string; at: number; reset: boolean }[] };

/** 画面に出すもの：自分で決めた名前の人と、前の名前が残っている人。内部の番号は渡さない */
export async function namesAt(db: Db, kind: NameSource, id: number, staff: Operator, now: number): Promise<NamedPerson[]> {
	const people = await peopleAt(db, kind, id, staff, now);
	const all = await Promise.all(people.map(async (p) => ({ name: p.name, custom: p.key !== null, past: await oldNamesOf(db, p.id, now) })));
	return all.filter((p) => p.custom || p.past.length > 0);
}

/** 戻す。画面に出ていた名前（name）のままのときだけ。本人に知らせる。戻したら true */
export async function resetName(db: BatchDb, staff: Operator, kind: NameSource, id: number, name: string, reason: NameResetReason, now: number): Promise<boolean> {
	const target = (await peopleAt(db, kind, id, staff, now)).find((p) => p.name === name && p.key !== null);
	if (!target) return false;
	const next = await pickDisplayName((n) => nameTaken(db, n));
	const condition = sql`user.id = ${target.id} AND user.name = ${name} AND user.name_key IS NOT NULL AND ${notWithdrawnUser}`;
	const results = (await db.batch([
		keepOldName(db, condition, true, now),
		db.insert(nameResets).select(sql`SELECT NULL, user.id, ${reason}, ${kind}, ${id}, ${staff.userId}, ${now} FROM user WHERE ${condition}`).returning({ id: nameResets.id }),
		// 本人への知らせ。戻したのに届かないことがないよう、同じ batch に入れる（番号は、いま入れた記録のもの）
		db.insert(notifications).select(sql`SELECT NULL, user.id, 'account_name_reset', (SELECT max(r.id) FROM name_resets r WHERE r.user_id = user.id), ${now}, ${now} FROM user WHERE ${condition}`),
		// 名前を変えた時刻も入れる（本人は、ここから30日、付け直せない）
		db.update(user).set({ name: next, nameKey: null, nameChangedAt: now }).where(condition).returning({ id: user.id })
	] as never)) as { id: number }[][];
	return (results[1] ?? []).length > 0;
}

/** 公開の記録（/unei）：終わった会期ごとの件数だけ。新しい順。件数のない会期は出さない */
export async function nameResetCounts(db: Db, now: number, minutes: number | null): Promise<{ session: string; count: number }[]> {
	const counts = new Map<string, number>();
	for (const { at } of await db.select({ at: nameResets.createdAt }).from(nameResets).orderBy(sql`${nameResets.createdAt} DESC`)) {
		const session = sessionAt(at, minutes);
		if (session.endsAt <= now) counts.set(session.key, (counts.get(session.key) ?? 0) + 1);
	}
	return [...counts].map(([session, count]) => ({ session, count }));
}
