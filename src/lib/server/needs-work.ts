// needsWork（src/lib/domain/reports.ts）と同じ決まりを、SQL で書いたもの（Issue #289・#297。設計書 docs/spec/297.md）。
// ヘッダーの件数（staff-work.ts）と、通報の一覧の並びと列で使う。ほかの server の関数に頼らない（どこからでも読めるように）
import { and, desc, or, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { SuspensionSource } from '../domain/suspensions';

/** 見る列。どの問い合わせも表をつないでいるので、列には表の名前が付く（docs/lessons.md の、副問い合わせの列の取り違え） */
export type ReportedColumns = {
	kind: SuspensionSource;
	id: SQLiteColumn;
	status: SQLiteColumn;
	changedAt: SQLiteColumn;
	/** 通報の行の番号と時刻。番号は書かれた順に増え、行は消さない */
	reportId: SQLiteColumn;
	reportedAt: SQLiteColumn;
};

/** 「問題なし」と確かめた最後の通報の番号。確かめていなければ 0 */
const checkedUpTo = (c: ReportedColumns) => sql`coalesce((SELECT k.last_report_id FROM report_checks k WHERE k.kind = ${c.kind} AND k.target_id = ${c.id}), 0)`;

/** まだ確かめていない通報の行か：「問題なし」にしたあと、表示に戻したあと */
const isFresh = (c: ReportedColumns) => sql`(${c.reportId} > ${checkedUpTo(c)} AND (${c.status} <> 'restored' OR ${c.reportedAt} > ${c.changedAt}))`;

/** 通報の行ごとに見る：自動で非表示か、見えていて、まだ確かめていない通報 */
export const reportNeedsWork = (c: ReportedColumns): SQL => or(sql`${c.status} = 'auto_hidden'`, and(sql`${c.status} IN ('visible', 'restored')`, isFresh(c))) as SQL;

/** 一覧の並び：対応が要るものを先にする。上限（100件）で落ちるのは、済んだものからになる。通報の表とつないで、ものごとにまとめた問い合わせで使う */
export const needsWorkFirst = (c: ReportedColumns): SQL => desc(sql`max(CASE WHEN ${reportNeedsWork(c)} THEN 1 ELSE 0 END)`);

/** 一覧の列：まだ確かめていない通報の数、見えている最後の通報の番号、「問題なし」にした時刻 */
export const checkColumns = (c: ReportedColumns) => ({
	fresh: sql<number>`coalesce(sum(CASE WHEN ${isFresh(c)} THEN 1 ELSE 0 END), 0)`,
	lastSeen: sql<number | null>`max(${c.reportId})`,
	checkedAt: sql<number | null>`(SELECT k.checked_at FROM report_checks k WHERE k.kind = ${c.kind} AND k.target_id = ${c.id})`
});

/** 「問題なし」にしたことがない。通報での自動の非表示は、ないものだけにする（表示に戻したものと同じ。公開の基準 ja.unei.criteria） */
export const neverChecked = (kind: SuspensionSource, id: number): SQL => sql`NOT EXISTS (SELECT 1 FROM report_checks k WHERE k.kind = ${kind} AND k.target_id = ${id})`;
