// needsWork（src/lib/domain/reports.ts）と同じ決まりを、SQL で書いたもの（Issue #289。設計書 docs/spec/289.md）。
// ヘッダーの件数（staff-work.ts）と、通報の一覧の並びで使う。ほかの server の関数に頼らない（どこからでも読めるように）
import { and, desc, or, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

/** 通報の行ごとに見る：自動で非表示、通報があって見えている、表示に戻したあとの通報 */
export const reportNeedsWork = (status: SQLiteColumn, changedAt: SQLiteColumn, reportedAt: SQLiteColumn): SQL =>
	or(sql`${status} IN ('visible', 'auto_hidden')`, and(sql`${status} = 'restored'`, sql`${reportedAt} > ${changedAt}`)) as SQL;

/** 一覧の並び：対応が要るものを先にする。上限（100件）で落ちるのは、済んだものからになる。通報の表とつないで、ものごとにまとめた問い合わせで使う */
export const needsWorkFirst = (status: SQLiteColumn, changedAt: SQLiteColumn, reportedAt: SQLiteColumn): SQL =>
	desc(sql`max(CASE WHEN ${reportNeedsWork(status, changedAt, reportedAt)} THEN 1 ELSE 0 END)`);
