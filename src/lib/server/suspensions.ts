// アカウントの停止を見る（Issue #231 基準3。設計書 docs/spec/231-b.md の I・L）。止める・解除するのは suspension-staff.ts。
// 自動の締め出し（bans）とは別の表にする：bans は上限を超えるたびに「いまから24時間」に上書きされ、長い停止が縮むため
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { suspensions } from '../db/schema';
import type { SuspensionCase } from '../domain/suspensions';
import { activeBan } from './issues';
import type { Db } from './law';

/** 止まっている条件：解除されておらず、期限が来ていない */
export const suspensionActive = (now: number) => and(isNull(suspensions.liftedAt), gt(suspensions.until, now));

/** 本人に見せてよいものだけ（運営用のメモと、止めた人は入れない） */
export type Suspension = { id: number; reason: SuspensionCase; note: string; createdAt: number; until: number };

/** いま止まっているか。止まっていなければ null */
export async function activeSuspension(db: Db, userId: string, now: number): Promise<Suspension | null> {
	const [row] = await db
		.select({ id: suspensions.id, reason: suspensions.reason, note: suspensions.note, createdAt: suspensions.createdAt, until: suspensions.until })
		.from(suspensions)
		.where(and(eq(suspensions.userId, userId), suspensionActive(now)))
		.orderBy(desc(suspensions.id))
		.limit(1);
	return row ?? null;
}

/** 停止か自動の締め出しで、役職の権限を使えないか */
export const lockedOut = async (db: Db, userId: string, now: number) => (await activeBan(db, userId, now)) !== null || (await activeSuspension(db, userId, now)) !== null;
