// 招待コード（設計書 docs/spec/199.md・274.md）
import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { inviteRequirementLogs, invites, inviteUses } from '../db/schema';
import { generateInviteCode } from '../domain/invites';
import type { Db } from './law';
import { logFailure } from './log';

/** 運営がコードを作る。maxUses は、1つのコードで登録できる人数。onHome は、ホームに載せるか（Issue #398）。作ったコードを返す */
export async function createInvites(db: Db, createdBy: string, count: number, maxUses: number, now: number, onHome = false): Promise<string[]> {
	const codes = Array.from({ length: count }, generateInviteCode);
	// usedCount と onHome は値にせず書く（D1 は、1つの文に入れられる値が100まで。20個で80）
	await db.insert(invites).values(codes.map((code) => ({ code, createdBy, createdAt: now, maxUses, usedCount: sql`0`, onHome: onHome ? sql`1` : sql`0` })));
	return codes;
}

/** 止めていなくて、人数が残っている */
const open = and(isNull(invites.revokedAt), lt(invites.usedCount, invites.maxUses));
const usable = (code: string) => and(eq(invites.code, code), open);

/** ホームに載せるコード（Issue #398）：載せると決めて作った、まだ使えるもののうち、いちばん新しい1つ。なければ null。読めないときも null（ホームは止めない） */
export async function homeInvite(db: Db): Promise<string | null> {
	try {
		const [row] = await db.select({ code: invites.code }).from(invites).where(and(eq(invites.onHome, true), open)).orderBy(desc(invites.createdAt), invites.code).limit(1);
		return row?.code ?? null;
	} catch (e) {
		logFailure('ホームに載せる招待コードを読めませんでした', e);
		return null;
	}
}

/** コードを1人分使う。確かめと数えは1つの文で行うので、同時に使っても上限を超えない。使えたら true */
export async function useInvite(db: Db, code: string): Promise<boolean> {
	const changed = await db
		.update(invites)
		.set({ usedCount: sql`${invites.usedCount} + 1` })
		.where(usable(code))
		.returning({ code: invites.code });
	return changed.length === 1;
}

/** 使ったあとで登録に失敗したときに、1人分を戻す */
export async function releaseInvite(db: Db, code: string): Promise<void> {
	await db
		.update(invites)
		.set({ usedCount: sql`${invites.usedCount} - 1` })
		.where(and(eq(invites.code, code), gt(invites.usedCount, 0)));
}

/** どのコードで登録したかを残す。どの画面にも出さない */
export async function recordInviteUser(db: Db, code: string, userId: string, now: number): Promise<void> {
	await db.insert(inviteUses).values({ userId, code, usedAt: now }).onConflictDoNothing();
}

/** 人数が残っているコードを止める。すでに止めたか、上限に達していれば false */
export async function revokeInvite(db: Db, code: string, now: number): Promise<boolean> {
	const changed = await db.update(invites).set({ revokedAt: now }).where(usable(code)).returning({ code: invites.code });
	return changed.length === 1;
}

/** 運営の画面の一覧（新しい順）。使った人は返さない */
export async function inviteList(db: Db) {
	return db
		.select({ code: invites.code, createdAt: invites.createdAt, maxUses: invites.maxUses, usedCount: invites.usedCount, revokedAt: invites.revokedAt, onHome: invites.onHome })
		.from(invites)
		.orderBy(desc(invites.createdAt), invites.code);
}

/** 新規登録に招待コードが要るか（docs/spec/274.md 決めたこと3）。切り替えの記録がなければ要る。読めないときも、要るほうに倒す */
export async function inviteRequired(db: Db): Promise<boolean> {
	try {
		const [last] = await db.select({ required: inviteRequirementLogs.required }).from(inviteRequirementLogs).orderBy(desc(inviteRequirementLogs.id)).limit(1);
		return last?.required ?? true;
	} catch (e) {
		logFailure('招待コードが要るかの設定を読めませんでした', e);
		return true;
	}
}

/** 要る・要らないを切り替える。いまと同じなら何も書かずに false（2人が同時に押しても、記録は1つ） */
export async function setInviteRequired(db: Db, required: boolean, actorUserId: string, now: number): Promise<boolean> {
	const value = required ? 1 : 0;
	const added = await db
		.insert(inviteRequirementLogs)
		.select(sql`SELECT NULL, ${value}, ${actorUserId}, ${now} WHERE coalesce((SELECT l.required FROM invite_requirement_logs l ORDER BY l.id DESC LIMIT 1), 1) <> ${value}`)
		.returning({ id: inviteRequirementLogs.id });
	return added.length === 1;
}

/** 公開の「運営の記録」に出す切り替え（新しい順に100件）。切り替えた人は返さない */
export async function inviteRequirementLog(db: Db) {
	return db
		.select({ id: inviteRequirementLogs.id, required: inviteRequirementLogs.required, createdAt: inviteRequirementLogs.createdAt })
		.from(inviteRequirementLogs)
		.orderBy(desc(inviteRequirementLogs.id))
		.limit(100);
}
