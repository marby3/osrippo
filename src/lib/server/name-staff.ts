// 運営が名前を「参加者」＋6桁に戻す（Issue #290 基準7。設計書 docs/spec/290.md の L・P〜R）。運営（operator）だけで、呼ぶ側が確かめる。
// 公開で名前が出ている所からだけ開く。名前の出ない投稿からは開けない（だれが書いたかが分かってしまうため）
import { and, asc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { nameResets, user, userVerifications } from '../db/schema';
import { pickDisplayName } from '../domain/auth';
import { electionOf } from '../domain/chairs';
import type { NameResetReason, NameSource } from '../domain/names';
import { sessionAt } from '../domain/session';
import type { BatchDb, Db } from './law';
import { keepOldName, nameTaken, notWithdrawnUser, oldNamesOf } from './names';
import { notify, oneUser } from './notifications';
import type { Operator } from './suspension-staff';
import { activeVerification } from './verifications';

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
			const session = sessionAt(now, null);
			return sql`SELECT user_id FROM chair_terms WHERE committee_id = ${id} AND session_key = ${session.key} UNION SELECT user_id FROM chair_candidates WHERE committee_id = ${id} AND session_key = ${electionOf(session, now).key}`;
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
		// 名前を変えた時刻も入れる（本人は、ここから30日、付け直せない）
		db.update(user).set({ name: next, nameKey: null, nameChangedAt: now }).where(condition).returning({ id: user.id })
	] as never)) as { id: number }[][];
	const reset = (results[1] ?? [])[0];
	if (!reset) return false;
	await notify(db, oneUser(target.id), 'account_name_reset', reset.id, now, now);
	return true;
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
