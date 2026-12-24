// 法案の通報と非表示（設計書 docs/spec/231.md の A〜E・Q）。受け取る値の形は呼ぶ側が確かめる。記録はトリガー（bills_moderation_log）が書く
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { billRelations, billReports, bills } from '../db/schema';
import { billAutoHideOpen } from '../domain/bills';
import { LIMITS } from '../domain/limits';
import { countsTowardHide, HIDE_THRESHOLD, isHidden, type HideReason, type IssueStatus, type NamedReportReason } from '../domain/reports';
import { sessionAt } from '../domain/session';
import { shownBillTitle } from './bill-visibility';
import { savedBill } from './bills';
import type { StaffRole } from './chairs';
import { refuse, type Actor } from './issues';
import type { Db } from './law';
import { notify } from './notifications';
import { reportsInDay, roleOf } from './reports';
import { involvedInBill, involvedSql } from './results';
import { checkColumns, needsWorkFirst, neverChecked, type ReportedColumns } from './needs-work';

/** 通報の一覧で見る列（needs-work.ts） */
const REPORTED: ReportedColumns = { kind: 'bill', id: bills.id, status: bills.moderationStatus, changedAt: bills.moderationChangedAt, reportId: billReports.id, reportedAt: billReports.createdAt };

type Staff = { userId: string; role: StaffRole };
type ModerationStatus = (typeof bills.moderationStatus.enumValues)[number];

/** 法案を扱える役職：運営と運営協力者だけ（決定B。法案は IF世界の法律になるので、委員長と理事には扱わせない） */
export const canModerateBills = (role: StaffRole) => role === 'operator' || role === 'moderator';

/** 数に入る通報の数。関わりは数えるときに判定する（通報してから賛同しても抜けられないように） */
const countedReports = (billId: number | SQL) =>
	sql<number>`(SELECT count(*) FROM bill_reports r JOIN ${bills} ON ${bills}.id = r.bill_id WHERE r.bill_id = ${billId} AND r.counted = 1 AND NOT ${involvedSql(sql`r.user_id`, 'operator')})`;

const billAuthor = (id: number) => sql`SELECT user_id FROM bills WHERE id = ${id}`;

async function meta(db: Db, id: number) {
	const [row] = await db
		.select({ userId: bills.userId, rev: bills.rev, moderationStatus: bills.moderationStatus })
		.from(bills)
		.where(and(eq(bills.id, id), savedBill));
	return row ?? null;
}

/** その人がその法案を通報したか（通報済みの表示に使う） */
export async function hasReportedBill(db: Db, billId: number, userId: string | null) {
	if (userId === null) return false;
	const rows = await db
		.select({ id: billReports.id })
		.from(billReports)
		.where(and(eq(billReports.billId, billId), eq(billReports.userId, userId)));
	return rows.length > 0;
}

/**
 * 通報する（決定D・E）。存在 → 自分のもの → 状態 → 2回目 → 上限 → 保存。
 * 自動で隠すのは、発議の前の下書きだけで、発議の締切の直前は隠さない。隠す文に状態と数を入れる（発議と重なっても、発議された法案を隠さない）。
 * 時期は、now が1回の要求の中で変わらないので、文の前に確かめる
 */
export async function reportBill(db: Db, actor: Actor, billId: number, value: { reason: NamedReportReason; note: string | null }, now: number, minutes: number | null) {
	const row = await meta(db, billId);
	if (!row) return { ok: false as const, reason: 'missing' as const };
	if (row.userId === actor.userId) return { ok: false as const, reason: 'own' as const };
	if (isHidden(row.moderationStatus)) return { ok: false as const, reason: 'hidden' as const };
	if (await hasReportedBill(db, billId, actor.userId)) return { ok: true as const, already: true };
	if ((await reportsInDay(db, actor.userId, now)) >= LIMITS.reportPerDay) return { ...(await refuse(db, actor, { kind: 'report-day' }, now)), reason: 'limit' as const };

	const inserted = await db
		.insert(billReports)
		.values({ billId, userId: actor.userId, reason: value.reason, note: value.note, counted: countsTowardHide(value.reason, actor.registeredAt, now), rev: row.rev, createdAt: now })
		.onConflictDoNothing()
		.returning({ id: billReports.id });
	if (inserted.length === 0) return { ok: true as const, already: true };

	if (billAutoHideOpen(now, sessionAt(now, minutes))) {
		const hidden = await db
			.update(bills)
			.set({ moderationStatus: 'auto_hidden', moderationActor: 'auto', moderationActorUserId: null, moderationReason: 'reports', moderationNote: null, moderationChangedAt: now })
			.where(and(eq(bills.id, billId), eq(bills.moderationStatus, 'visible'), neverChecked('bill', billId), eq(bills.status, 'draft'), isNull(bills.proposedAt), sql`${countedReports(billId)} >= ${HIDE_THRESHOLD}`))
			.returning({ id: bills.id });
		if (hidden.length) await notify(db, billAuthor(billId), 'bill_hidden', billId, now, now);
	}
	return { ok: true as const, already: false };
}

/** 運営の操作。from のどれかの状態のときだけ to に変え、変わったら true */
export async function changeBillModeration(db: Db, billId: number, from: IssueStatus[], to: 'hidden' | 'restored', staff: Staff, reason: HideReason | null, note: string, now: number) {
	const changed = await db
		.update(bills)
		.set({ moderationStatus: to, moderationActor: staff.role, moderationActorUserId: staff.userId, moderationReason: reason, moderationNote: note, moderationChangedAt: now })
		.where(and(eq(bills.id, billId), savedBill, inArray(bills.moderationStatus, from as ModerationStatus[])))
		.returning({ id: bills.id });
	if (!changed.length) return false;
	await notify(db, billAuthor(billId), to === 'hidden' ? 'bill_hidden' : 'bill_restored', billId, now, now);
	return true;
}

/** その法案を扱えるか。扱えない役職には、あるかどうかも漏らさない（missing） */
export async function billStaffAccess(db: Db, billId: number, staff: Staff): Promise<'missing' | 'own' | 'involved' | 'ok'> {
	const row = canModerateBills(staff.role) ? await meta(db, billId) : null;
	if (!row) return 'missing';
	if (row.userId === staff.userId) return 'own';
	return (await involvedInBill(db, billId, staff.userId, staff.role)) ? 'involved' : 'ok';
}

/** 法案のページに「運営として対応する」を出すか */
export async function billStaffHere(db: Db, billId: number, userId: string | null) {
	if (userId === null) return false;
	const role = await roleOf(db, userId);
	return role !== null && (await billStaffAccess(db, billId, { userId, role })) === 'ok';
}

type LinkedBill = { id: number; title: string };

/** それぞれの法案のあとで、IF世界の同じ条を変えた法案（決定Q。隠した文言が、あとの法案の本文に残っていないかを運営が見る）。内部IDか番号が同じ条で見る */
async function laterBills(db: Db, ids: string) {
	return db
		.selectDistinct({ from: sql<number>`mine.bill_id`.as('from_id'), id: bills.id, title: shownBillTitle })
		.from(bills)
		.innerJoin(sql`if_revisions later`, sql`later.bill_id = ${bills}.id`)
		.innerJoin(sql`if_revisions mine`, sql`mine.law_id = later.law_id AND mine.seq < later.seq AND mine.bill_id <> later.bill_id`)
		.where(
			sql`mine.bill_id IN (SELECT value FROM json_each(${ids})) AND EXISTS (
				SELECT 1 FROM bill_changes a JOIN bill_changes b ON a.num = b.num OR a.provision_id = b.provision_id
				WHERE a.bill_id = mine.bill_id AND a.rev = mine.bill_rev AND a.law_seq = mine.law_seq AND b.bill_id = later.bill_id AND b.rev = later.bill_rev AND b.law_seq = later.law_seq
			)`
		)
		.orderBy(asc(bills.id));
}

/** それぞれの法案の中身を写した別の法案：出し直した法案と統合案。元を隠しても隠れない */
async function copiedBills(db: Db, ids: string) {
	const listed = (column: SQL) => sql`${column} IN (SELECT value FROM json_each(${ids}))`;
	const [again, merged] = await Promise.all([
		db
			.select({ from: sql<number>`${bills}.resubmitted_from`, id: bills.id, title: shownBillTitle })
			.from(bills)
			.where(and(savedBill, listed(sql`${bills}.resubmitted_from`))),
		db
			.select({ from: billRelations.originBillId, id: bills.id, title: shownBillTitle })
			.from(billRelations)
			.innerJoin(bills, eq(bills.id, billRelations.mergedBillId))
			.where(and(savedBill, listed(sql`${billRelations}.origin_bill_id`)))
	]);
	return [...again, ...merged].sort((a, b) => a.id - b.id);
}

/**
 * 運営の画面の一覧：通報を受けた法案（と focus の法案）。自動で非表示が先、その中は最後の通報が新しい順に100件。
 * 扱えないもの（自分のもの、関わったもの）は100件に絞る前に SQL で除く。題名は、扱う法案そのものなので本物を出す。書いた人は渡さない
 */
export async function reportedBills(db: Db, staff: Staff, focus: number | null) {
	if (!canModerateBills(staff.role)) return [];
	const reasonCount = (r: NamedReportReason) => sql<number>`coalesce(sum(case when ${billReports.reason} = ${r} then 1 else 0 end), 0)`;
	const rows = await db
		.select({
			id: bills.id,
			title: bills.title,
			summary: bills.summary,
			status: bills.moderationStatus,
			proposed: sql<number>`${bills}.proposed_at IS NOT NULL`,
			total: count(billReports.id),
			counted: countedReports(sql`${billReports}.bill_id`),
			attack: reasonCount('attack'),
			spam: reasonCount('spam'),
			other: reasonCount('other'),
			none: reasonCount('none'),
			...checkColumns(REPORTED),
			afterRestore: sql<number>`coalesce(sum(case when ${bills.moderationStatus} = 'restored' and ${billReports.createdAt} > ${bills.moderationChangedAt} then 1 else 0 end), 0)`
		})
		.from(bills)
		// 名前の通報は、投稿の通報と分けて出す（name-staff.ts の nameReports）
		.leftJoin(billReports, and(eq(billReports.billId, bills.id), ne(billReports.reason, 'name')))
		.where(and(savedBill, or(sql`${bills}.id IN (SELECT bill_id FROM bill_reports WHERE reason <> 'name')`, focus === null ? undefined : eq(bills.id, focus)), sql`NOT ${involvedSql(staff.userId, staff.role)}`))
		.groupBy(bills.id)
		.orderBy(desc(sql`${bills.id} = ${focus ?? -1}`), desc(sql`${bills.moderationStatus} = 'auto_hidden'`), needsWorkFirst(REPORTED), desc(sql`max(${billReports.createdAt})`), desc(bills.id))
		.limit(100);
	if (!rows.length) return [];
	// 番号は JSON の1つの値で渡す（D1 は1文に100個までしか値を結び付けられない）
	const ids = JSON.stringify(rows.map((r) => r.id));
	const [notes, later, copies] = await Promise.all([
		db
			.select({ billId: billReports.billId, note: billReports.note })
			.from(billReports)
			.where(and(sql`bill_id IN (SELECT value FROM json_each(${ids}))`, isNotNull(billReports.note)))
			.orderBy(desc(billReports.createdAt), desc(billReports.id)),
		laterBills(db, ids),
		copiedBills(db, ids)
	]);
	const linked = (all: (LinkedBill & { from: number })[], id: number): LinkedBill[] => all.filter((b) => b.from === id).map(({ from: _, ...b }) => b);
	return rows.map(({ proposed, ...r }) => ({
		...r,
		proposed: Boolean(proposed),
		notes: notes.filter((n) => n.billId === r.id).map((n) => n.note as string),
		later: linked(later, r.id),
		copies: linked(copies, r.id)
	}));
}
