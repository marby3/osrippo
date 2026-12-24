// 運営が名前を「参加者」＋6桁に戻す（Issue #290 基準7。設計書 docs/spec/290.md の L・P〜R）。運営（operator）だけで、呼ぶ側が確かめる。
// 公開で名前が出ている所からだけ開く。名前の出ない投稿からは開けない（だれが書いたかが分かってしまうため）
import { and, asc, count, desc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { billReports, bills, commentaryReports, expertCommentaries, nameResets, notifications, user, userVerifications } from '../db/schema';
import { pickDisplayName } from '../domain/auth';
import { candidacyOpen, electionOf, electionOpen } from '../domain/chairs';
import { chairStartsAt } from '../domain/launch-chair';
import type { NameResetReason, NameSource } from '../domain/names';
import { sessionAt } from '../domain/session';
import type { BatchDb, Db } from './law';
import { keepOldName, nameTaken, notWithdrawnUser, oldNamesOf } from './names';
import { shownBillTitle } from './bill-visibility';
import { savedBill } from './bills';
import { involvedSql } from './results';
import type { Operator } from './suspension-staff';
import { activeVerification, personOf, verifiedColumns, verifiedJoin } from './verifications';

/** その所に公開で名前が出ている人の番号 */
function shownIn(kind: NameSource, id: number, now: number): SQL {
	switch (kind) {
		case 'bill':
			// 提出者、共同提出者、共同起草者
			return sql`SELECT user_id FROM bills WHERE id = ${id} UNION SELECT user_id FROM bill_cosponsors WHERE bill_id = ${id} AND status = 'accepted' UNION SELECT user_id FROM amendments WHERE bill_id = ${id} AND status IN ('accepted', 'passed')`;
		case 'commentary':
			return sql`SELECT user_id FROM expert_commentaries WHERE id = ${id}`;
		case 'toben_question':
			return sql`SELECT user_id FROM toben_questions WHERE id = ${id}`;
		case 'toben_answer':
			return sql`SELECT user_id FROM toben_answers WHERE id = ${id}`;
		case 'committee': {
			// 委員会のページに出ているあいだだけ：1月の役は15日から、候補は立候補か投票の期間だけ
			const session = sessionAt(now, null);
			const term = now >= chairStartsAt(session) ? session.key : '';
			const election = candidacyOpen(session, now) || electionOpen(session, now) ? electionOf(session, now).key : '';
			return sql`SELECT user_id FROM chair_terms WHERE committee_id = ${id} AND session_key = ${term} UNION SELECT user_id FROM chair_candidates WHERE committee_id = ${id} AND session_key = ${election}`;
		}
	}
}

/** 名前が出ている人。自分、退会した人、認証した名前で出ている人は除く */
const peopleAt = (db: Db, kind: NameSource, id: number, staff: Operator, now: number) =>
	db
		.select({ id: user.id, name: user.name, key: user.nameKey })
		.from(user)
		.leftJoin(userVerifications, and(eq(userVerifications.userId, user.id), activeVerification(now)))
		.where(and(sql`${user.id} IN (${shownIn(kind, id, now)})`, ne(user.id, staff.userId), isNull(userVerifications.userId), notWithdrawnUser))
		.orderBy(asc(user.name));

/** 認証した名前で出ている人の、表示する名前。戻すのではなく、認証の画面で扱う（選挙期間中は、公開の画面と同じく名前を出さない） */
export async function verifiedAt(db: Db, kind: NameSource, id: number, staff: Operator, now: number): Promise<string[]> {
	const rows = await db
		.select({ name: user.name, ...verifiedColumns(now) })
		.from(user)
		.innerJoin(userVerifications, verifiedJoin(now))
		.where(and(sql`${user.id} IN (${shownIn(kind, id, now)})`, ne(user.id, staff.userId), notWithdrawnUser))
		.orderBy(asc(userVerifications.displayName));
	return rows.map(personOf).map((p) => p.verified?.name ?? p.name);
}

export type NameReport = { kind: 'bill' | 'commentary'; id: number; billId: number; title: string; count: number };

/**
 * 「名前に問題がある」の通報のうち、運営が関わった法案とその解説の分（通報の一覧からは除かれる。reportedBills・reportedCommentaries）。
 * 名前を戻すことは法案の中身に関わらないので、行と件数だけを出す（docs/spec/290.md の Q）
 */
export async function nameReportsAside(db: Db, staff: Operator): Promise<NameReport[]> {
	const involved = sql`${involvedSql(staff.userId, staff.role)}`;
	const [onBills, onCommentaries] = await Promise.all([
		db
			.select({ id: bills.id, billId: bills.id, title: shownBillTitle, count: count(billReports.id) })
			.from(bills)
			.innerJoin(billReports, and(eq(billReports.billId, bills.id), eq(billReports.reason, 'name')))
			.where(and(savedBill, involved))
			.groupBy(bills.id)
			.orderBy(desc(bills.id))
			.limit(100),
		db
			.select({ id: expertCommentaries.id, billId: bills.id, title: shownBillTitle, count: count(commentaryReports.id) })
			.from(expertCommentaries)
			.innerJoin(bills, eq(bills.id, expertCommentaries.billId))
			.innerJoin(commentaryReports, and(eq(commentaryReports.commentaryId, expertCommentaries.id), eq(commentaryReports.reason, 'name')))
			.where(and(ne(expertCommentaries.userId, staff.userId), involved))
			.groupBy(expertCommentaries.id)
			.orderBy(desc(expertCommentaries.id))
			.limit(100)
	]);
	return [...onBills.map((r) => ({ kind: 'bill' as const, ...r })), ...onCommentaries.map((r) => ({ kind: 'commentary' as const, ...r }))];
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
