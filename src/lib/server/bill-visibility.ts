// 非表示の法案の題名と、読む・書く文の条件（設計書 docs/spec/231.md の G・J・K）。Cron の入口からも読むので、cloudflare:workers に頼らない。
// 採決と会期の処理（割り当て、票、集計、結果、反映）の条件には使わない（同 H）
import { eq, sql, type SQL } from 'drizzle-orm';
import { ja } from '../copy/ja';
import { bills } from '../db/schema';
import { isHidden } from '../domain/reports';
import type { Db } from './law';
import { POST_HIDDEN_SQL, POST_SHOWN_SQL } from './post-status';

/** 見せてよい題名：非表示なら決まった文言。列に表の名前を付けて書くので、副問い合わせの中でも使える。t は表か別名 */
export const billTitleOf = (t: SQL) => sql<string>`CASE WHEN ${t}.moderation_status IN (${POST_HIDDEN_SQL}) THEN ${ja.bill.hidden.title} ELSE ${t}.title END`;
/** 題名を読む問い合わせはこれを使う（bills.title を直接読まない） */
export const shownBillTitle = billTitleOf(sql`${bills}`);

/** 法案が表示中。t は表か別名 */
export const billShownIn = (t: SQL) => sql`${t}.moderation_status IN (${POST_SHOWN_SQL})`;
export const billShown = billShownIn(sql`${bills}`);
/** その番号の法案が表示中（ほかの表に書く文の条件に入れる） */
export const billIdShown = (billId: number | SQL) => sql`EXISTS (SELECT 1 FROM bills shown WHERE shown.id = ${billId} AND ${billShownIn(sql`shown`)})`;

/** いま非表示か。書く文が当たらなかったとき、確かめたあとに隠れたのかを見分ける */
export async function isBillHidden(db: Db, billId: number): Promise<boolean> {
	const [row] = await db.select({ status: bills.moderationStatus }).from(bills).where(eq(bills.id, billId));
	return row !== undefined && isHidden(row.status);
}
