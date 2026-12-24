// 自分で決める名前（Issue #290。設計書 docs/spec/290.md の H〜K）。運営が戻すのは name-staff.ts。
// Cron の入口からも読むので、cloudflare:workers と import.meta.env に頼らない
import { and, desc, eq, gt, lte, sql } from 'drizzle-orm';
import { nameResets, user, userNameLogs } from '../db/schema';
import { WITHDRAWN_EMAIL } from '../domain/auth';
import { NAME_CHANGE_INTERVAL, NAME_LOG_KEEP, nameKey, nextNameChangeAt, type NameResetReason } from '../domain/names';
import type { BatchDb, Db } from './law';

/** 退会していない（退会の1回目のあとに届いた要求で、名前を付け直させない） */
export const notWithdrawnUser = sql`user.email NOT LIKE ${`${WITHDRAWN_EMAIL}%`}`;

/** 前の名前を記録に写す文。名前を変える文と同じ条件で、同じ batch の前に置く */
export const keepOldName = (db: Db, condition: ReturnType<typeof sql>, reset: boolean, now: number) =>
	db.insert(userNameLogs).select(sql`SELECT NULL, user.id, user.name, coalesce(user.name_key, user.name), ${reset ? 1 : 0}, ${now} FROM user WHERE ${condition}`);

/** 登録か、運営が戻すときに振る番号の名前が、使われているか。だれかの前の番号（90日残る）も使わない */
export async function nameTaken(db: Db, name: string): Promise<boolean> {
	const [row] = await db.select({ taken: sql<number>`EXISTS (SELECT 1 FROM user u WHERE u.name = ${name}) OR EXISTS (SELECT 1 FROM user_name_logs l WHERE l.name = ${name})` }).from(sql`(SELECT 1)`);
	return Boolean(row.taken);
}

export type ChangeNameResult = { ok: true } | { ok: false; reason: 'same' | 'taken' } | { ok: false; reason: 'wait'; nextAt: number };

/** 本人が名前を変える。name は checkName を通した形。同時に送られても、変わるのは1回だけ */
export async function changeName(db: BatchDb, userId: string, name: string, now: number): Promise<ChangeNameResult> {
	const key = nameKey(name);
	const condition = sql`user.id = ${userId} AND ${notWithdrawnUser} AND user.name <> ${name}
		AND (user.name_changed_at IS NULL OR user.name_changed_at <= ${now - NAME_CHANGE_INTERVAL})
		AND NOT EXISTS (SELECT 1 FROM user o WHERE o.id <> user.id AND (o.name_key = ${key} OR o.name = ${name}))
		AND NOT EXISTS (SELECT 1 FROM user_name_logs l WHERE l.name_key = ${key} AND l.created_at > ${now - NAME_LOG_KEEP} AND (l.user_id <> user.id OR l.reset = 1))`;
	const results = (await db.batch([
		keepOldName(db, condition, false, now),
		db.update(user).set({ name, nameKey: key, nameChangedAt: now }).where(condition).returning({ id: user.id })
	] as never)) as unknown[][];
	if ((results[1] ?? []).length) return { ok: true };
	const [row] = await db.select({ name: user.name, changedAt: user.nameChangedAt }).from(user).where(eq(user.id, userId));
	const nextAt = nextNameChangeAt(row?.changedAt ?? null, now);
	// 待っているあいだは、その名前が使われているかを答えない
	if (nextAt !== null) return { ok: false, reason: 'wait', nextAt };
	return { ok: false, reason: row?.name === name ? 'same' : 'taken' };
}

/** 「わたしの記録」に出すもの：自分で決めた名前か、次に変えられる時刻、運営に戻されて待っているときの理由 */
export async function nameStateOf(db: Db, userId: string, now: number): Promise<{ custom: boolean; nextAt: number | null; reset: NameResetReason | null }> {
	const [row] = await db.select({ key: user.nameKey, changedAt: user.nameChangedAt }).from(user).where(eq(user.id, userId));
	if (!row) return { custom: false, nextAt: null, reset: null };
	const nextAt = nextNameChangeAt(row.changedAt, now);
	const custom = row.key !== null;
	if (custom || nextAt === null) return { custom, nextAt, reset: null };
	const [reset] = await db.select({ reason: nameResets.reason }).from(nameResets).where(eq(nameResets.userId, userId)).orderBy(desc(nameResets.id)).limit(1);
	return { custom, nextAt, reset: reset?.reason ?? null };
}

/** 90日たった前の名前を消す（毎日の処理） */
export async function purgeOldNames(db: Db, now: number): Promise<void> {
	await db.delete(userNameLogs).where(lte(userNameLogs.createdAt, now - NAME_LOG_KEEP));
}

/** その人の、残っている前の名前（新しい順）。運営の画面だけが使う */
export const oldNamesOf = (db: Db, userId: string, now: number) =>
	db
		.select({ name: userNameLogs.name, at: userNameLogs.createdAt, reset: userNameLogs.reset })
		.from(userNameLogs)
		.where(and(eq(userNameLogs.userId, userId), gt(userNameLogs.createdAt, now - NAME_LOG_KEEP)))
		.orderBy(desc(userNameLogs.id));
