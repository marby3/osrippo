// 自分で決める名前（Issue #290。設計書 docs/spec/290.md の H〜K）。運営が戻すのは name-staff.ts。
// Cron の入口からも読むので、cloudflare:workers と import.meta.env に頼らない
import { and, desc, eq, gt, lte, max, ne, sql } from 'drizzle-orm';
import { nameResets, user, userNameLogs, userVerificationLogs, userVerifications } from '../db/schema';
import { pickDisplayName, WITHDRAWN_EMAIL } from '../domain/auth';
import { NAME_CHANGE_INTERVAL, NAME_LOG_KEEP, nameKey, nextNameChangeAt, type NameResetReason } from '../domain/names';
import type { BatchDb, Db } from './law';
import { activeVerification } from './verifications';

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

/** 認証の表示する名前の、比べるための形。空白を入れて書くことがある（自分で決める名前では使えない） */
const verifiedKey = (displayName: string) => nameKey(displayName.replace(/\s/g, ''));

/** ほかの人の、いま有効な認証の表示する名前と重なるか。認証は人数が少ないので、読んで比べる */
async function usedByVerified(db: Db, userId: string, key: string, now: number): Promise<boolean> {
	const rows = await db.select({ name: userVerifications.displayName }).from(userVerifications).where(and(ne(userVerifications.userId, userId), activeVerification(now)));
	return rows.some((r) => verifiedKey(r.name) === key);
}

/**
 * 運営の認証の一覧のうち、ほかの人が先に同じ名前を付けていたもの（認証は断らず、名前も自動では変えない。docs/spec/290.md の K2）。
 * 認証のある人 → 「名前を戻す」を開く番号（認証の記録の番号。内部の番号を URL に出さない）
 */
export async function clashesWithVerified(db: Db, verified: { userId: string; name: string }[]): Promise<Map<string, number>> {
	if (!verified.length) return new Map();
	const keys = verified.map((v) => ({ userId: v.userId, key: verifiedKey(v.name) }));
	const named = await db
		.select({ id: user.id, key: user.nameKey })
		.from(user)
		.where(sql`${user.nameKey} IN (SELECT value FROM json_each(${JSON.stringify(keys.map((k) => k.key))}))`);
	const clashed = keys.filter((k) => named.some((n) => n.key === k.key && n.id !== k.userId)).map((k) => k.userId);
	if (!clashed.length) return new Map();
	const logs = await db
		.select({ userId: userVerificationLogs.userId, id: max(userVerificationLogs.id) })
		.from(userVerificationLogs)
		.where(sql`${userVerificationLogs.userId} IN (SELECT value FROM json_each(${JSON.stringify(clashed)}))`)
		.groupBy(userVerificationLogs.userId);
	return new Map(logs.flatMap((l) => (l.id === null ? [] : [[l.userId, l.id] as const])));
}

/** その認証の記録の人の、いま有効な認証の表示する名前の、比べるための形。取り消したか切れていれば null */
export async function verifiedKeyOf(db: Db, logId: number, now: number): Promise<string | null> {
	const [row] = await db
		.select({ name: userVerifications.displayName })
		.from(userVerificationLogs)
		.innerJoin(userVerifications, eq(userVerifications.userId, userVerificationLogs.userId))
		.where(and(eq(userVerificationLogs.id, logId), activeVerification(now)));
	return row ? verifiedKey(row.name) : null;
}

export type ChangeNameResult = { ok: true } | { ok: false; reason: 'same' | 'taken' } | { ok: false; reason: 'wait'; nextAt: number };

/** 本人が名前を変える。name は checkName を通した形。同時に送られても、変わるのは1回だけ */
export async function changeName(db: BatchDb, userId: string, name: string, now: number): Promise<ChangeNameResult> {
	const key = nameKey(name);
	const condition = sql`user.id = ${userId} AND ${notWithdrawnUser} AND user.name <> ${name}
		AND (user.name_changed_at IS NULL OR user.name_changed_at <= ${now - NAME_CHANGE_INTERVAL})
		AND NOT EXISTS (SELECT 1 FROM user o WHERE o.id <> user.id AND (o.name_key = ${key} OR o.name = ${name}))
		AND NOT EXISTS (SELECT 1 FROM user_name_logs l WHERE l.name_key = ${key} AND l.created_at > ${now - NAME_LOG_KEEP} AND (l.user_id <> user.id OR l.reset = 1))`;
	const clash = await usedByVerified(db, userId, key, now);
	const results = clash ? [] : ((await db.batch([
		keepOldName(db, condition, false, now),
		db.update(user).set({ name, nameKey: key, nameChangedAt: now }).where(condition).returning({ id: user.id })
	] as never)) as unknown[][]);
	if ((results[1] ?? []).length) return { ok: true };
	const [row] = await db.select({ name: user.name, changedAt: user.nameChangedAt }).from(user).where(eq(user.id, userId));
	const nextAt = nextNameChangeAt(row?.changedAt ?? null, now);
	// 待っているあいだは、その名前が使われているかを答えない
	if (nextAt !== null) return { ok: false, reason: 'wait', nextAt };
	return { ok: false, reason: row?.name === name ? 'same' : 'taken' };
}

/**
 * 本人が「参加者」＋新しい6桁に戻す。いつでもできる（まちがえて本名を付けたとき、すぐ消せるように）。
 * 名前を変えた時刻は変えないので、次に付けられる日は、短くも長くもならない。同時に送られても1回だけ。戻したら true
 */
export async function dropName(db: BatchDb, userId: string, now: number): Promise<boolean> {
	const next = await pickDisplayName((name) => nameTaken(db, name));
	const condition = sql`user.id = ${userId} AND ${notWithdrawnUser} AND user.name_key IS NOT NULL`;
	const results = (await db.batch([keepOldName(db, condition, false, now), db.update(user).set({ name: next, nameKey: null }).where(condition).returning({ id: user.id })] as never)) as unknown[][];
	return (results[1] ?? []).length > 0;
}

/** 「わたしの記録」に出すもの：自分で決めた名前か、次に変えられる時刻、運営に戻されて待っているときの理由 */
export async function nameStateOf(db: Db, userId: string, now: number): Promise<{ custom: boolean; nextAt: number | null; reset: NameResetReason | null }> {
	const [row] = await db.select({ key: user.nameKey, changedAt: user.nameChangedAt }).from(user).where(eq(user.id, userId));
	if (!row) return { custom: false, nextAt: null, reset: null };
	const nextAt = nextNameChangeAt(row.changedAt, now);
	const custom = row.key !== null;
	if (custom || nextAt === null) return { custom, nextAt, reset: null };
	// 待っているのが運営に戻されたためのときだけ（付け直した名前を本人が戻したときは出さない）
	const [reset] = await db.select({ reason: nameResets.reason }).from(nameResets).where(and(eq(nameResets.userId, userId), eq(nameResets.createdAt, row.changedAt!))).orderBy(desc(nameResets.id)).limit(1);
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
