// 通知の一覧と未読の数（Issue #78。設計書 docs/spec/78.md 決めたこと7〜9）
import { and, count, desc, eq, gt, gte, inArray, isNull, lte, max, ne, sql } from 'drizzle-orm';
import { amendments, billAdjustments, bills, chairTerms, issues, notificationReads, notifications, posts, solutions, tobenEvents } from '../db/schema';
import { ja } from '../copy/ja';
import { PROVIDERS } from '../domain/auth';
import { ACTING_AFTER } from '../domain/chairs';
import { PAGE_SIZE } from '../domain/issues';
import { isHidden } from '../domain/reports';
import { chairStartsAt, electionSkipped, LAUNCH_ELECTION, launchElectionOn } from '../domain/launch-chair';
import { hrefOf, targetOf, type NoticeKind, type NotificationKind, type TimedKind } from '../domain/notifications';
import { sessionAt } from '../domain/session';
import { shownBillTitle } from './bill-visibility';
import { lastChairAction, staffRoleOf } from './chairs';
import type { Db } from './law';
import { roleOf } from './reports';
import { lockedOut } from './suspensions';
import { inVote } from './votes';

export type TimedNotice = { kind: TimedKind; at: number; billId?: number; title?: string };

/** 時刻から求める項目。いまの会期の分だけ。全員向け、法案の番号の順、代行の順に返す */
export const timedNotices = async (db: Db, userId: string, now: number, minutes: number | null): Promise<TimedNotice[]> => (await timedState(db, userId, now, minutes)).items;

/** 時刻から求める項目と、いまの会期の委員長か理事の行があるか（ヘッダーの「運営の画面」。docs/spec/289.md） */
async function timedState(db: Db, userId: string, now: number, minutes: number | null): Promise<{ items: TimedNotice[]; term: boolean }> {
	const session = sessionAt(now, minutes);
	const previous = sessionAt(session.startsAt - 1, minutes);
	const items: TimedNotice[] = [];
	// 1月の選挙（docs/spec/278.md）。立候補と投票の期間が分かれているので、それぞれの期間だけ出す
	if (launchElectionOn(session, now) && (await roleOf(db, userId)) === null) {
		items.push(now < LAUNCH_ELECTION.votingFrom ? { kind: 'launch_candidacy_open', at: LAUNCH_ELECTION.candidacyFrom } : { kind: 'launch_voting_open', at: LAUNCH_ELECTION.votingFrom });
	}
	if (now >= session.voteAt) {
		const anyBill = await db.select({ id: bills.id }).from(bills).where(inVote(session, previous)).limit(1);
		if (anyBill.length) items.push({ kind: 'vote_open', at: session.voteAt });
		if (!electionSkipped(session) && (await roleOf(db, userId)) === null) items.push({ kind: 'election_open', at: session.voteAt });
	}
	if (now >= session.deliberationAt) {
		const mine = await db
			.select({ id: bills.id, title: shownBillTitle })
			.from(bills)
			.where(and(inVote(session, previous), sql`(${bills}.user_id = ${userId} OR EXISTS (SELECT 1 FROM bill_cosponsors c WHERE c.bill_id = ${bills}.id AND c.user_id = ${userId} AND c.status = 'accepted'))`))
			.orderBy(bills.id);
		for (const bill of mine) {
			items.push({ kind: 'my_bill_deliberation', at: session.deliberationAt, billId: bill.id, title: bill.title });
			if (now >= session.voteAt) items.push({ kind: 'my_bill_vote', at: session.voteAt, billId: bill.id, title: bill.title });
		}
	}
	// 期限までに直されなかった要調整の法案（いまの会期に期限が来たもの）。法令が廃止された法案は直せないので入らない
	const expired = await db
		.select({ id: bills.id, title: shownBillTitle, dueAt: billAdjustments.dueAt })
		.from(billAdjustments)
		.innerJoin(bills, eq(bills.id, billAdjustments.billId))
		.where(
			and(
				isNull(billAdjustments.resolvedAt),
				ne(billAdjustments.reason, 'repealed'),
				gte(billAdjustments.dueAt, session.startsAt),
				lte(billAdjustments.dueAt, now),
				sql`(${bills}.user_id = ${userId} OR EXISTS (SELECT 1 FROM bill_cosponsors c WHERE c.bill_id = ${bills}.id AND c.user_id = ${userId} AND c.status = 'accepted'))`
			)
		)
		.orderBy(bills.id);
	for (const bill of expired) items.push({ kind: 'my_bill_expired', at: bill.dueAt, billId: bill.id, title: bill.title });
	// 代行：委員長の7日の不在だけ。締め出しと停止による代行は知らせない（推測させないため）。解任は行で届く
	const terms = await db
		.select({ committeeId: chairTerms.committeeId, role: chairTerms.role })
		.from(chairTerms)
		.where(and(eq(chairTerms.userId, userId), eq(chairTerms.sessionKey, session.key)));
	const directing = terms.filter((t) => t.role === 'director');
	if (directing.length && !(await lockedOut(db, userId, now))) {
		const [chair] = await db
			.select({ userId: chairTerms.userId, recalledAt: chairTerms.recalledAt })
			.from(chairTerms)
			.where(and(eq(chairTerms.committeeId, directing[0].committeeId), eq(chairTerms.sessionKey, session.key), eq(chairTerms.role, 'chair')));
		if (chair && chair.recalledAt === null) {
			const at = ((await lastChairAction(db, chair.userId, session)) ?? chairStartsAt(session)) + ACTING_AFTER;
			if (at <= now) items.push({ kind: 'acting', at });
		}
	}
	return { items, term: terms.length > 0 };
}

const readStateOf = async (db: Db, userId: string) => {
	const [row] = await db.select({ readAt: notificationReads.readAt, readId: notificationReads.readId }).from(notificationReads).where(eq(notificationReads.userId, userId));
	return { readAt: row?.readAt ?? -Infinity, readId: row?.readId ?? 0 };
};

/** 未読の数：行は read_id、時刻から求める項目は read_at より後のもの */
export const unreadCount = async (db: Db, userId: string, now: number, minutes: number | null): Promise<number> => (await menuState(db, userId, now, minutes)).unread;

/** ヘッダーに要るもの：未読の数と、委員長か理事の行があるか */
export async function menuState(db: Db, userId: string, now: number, minutes: number | null): Promise<{ unread: number; term: boolean }> {
	const { readAt, readId } = await readStateOf(db, userId);
	const [[rows], timed] = await Promise.all([
		db
			.select({ n: count() })
			.from(notifications)
			.where(and(eq(notifications.userId, userId), gt(notifications.id, readId))),
		timedState(db, userId, now, minutes)
	]);
	return { unread: rows.n + timed.items.filter((t) => t.at > readAt).length, term: timed.term };
}

export type NoticeItem = { kind: NoticeKind; at: number; title: string | null; href: string; unread: boolean };

type Row = { id: number; kind: NotificationKind; targetId: number; createdAt: number };

/** 行の対象の題名とリンク先の番号を引く。対象の行がない項目は null。非表示の課題の題名は、課題のページと同じく、書いた本人と運営・委員長・理事（代行を含む）にだけ渡す */
async function resolveTargets(db: Db, rows: Row[], userId: string, now: number, minutes: number | null) {
	const idsOf = (target: ReturnType<typeof targetOf>) => [...new Set(rows.filter((r) => targetOf(r.kind) === target).map((r) => r.targetId))];
	const billIds = idsOf('bill');
	const issueIds = idsOf('issue');
	const solutionIds = idsOf('solution');
	const postIds = idsOf('post');
	const amendmentIds = idsOf('amendment');
	const tobenIds = idsOf('toben');
	const issueTitle = { title: issues.title, author: issues.userId, status: issues.status };
	const [billRows, issueRows, solutionRows, postRows, amendmentRows, tobenRows] = await Promise.all([
		billIds.length ? db.select({ id: bills.id, title: shownBillTitle }).from(bills).where(inArray(bills.id, billIds)) : [],
		issueIds.length ? db.select({ id: issues.id, ...issueTitle }).from(issues).where(inArray(issues.id, issueIds)) : [],
		solutionIds.length
			? db.select({ id: solutions.id, issueId: solutions.issueId, ...issueTitle }).from(solutions).innerJoin(issues, eq(issues.id, solutions.issueId)).where(inArray(solutions.id, solutionIds))
			: [],
		postIds.length ? db.select({ id: posts.id, billId: posts.billId, title: shownBillTitle }).from(posts).innerJoin(bills, eq(bills.id, posts.billId)).where(inArray(posts.id, postIds)) : [],
		amendmentIds.length ? db.select({ id: amendments.id, billId: amendments.billId, title: shownBillTitle }).from(amendments).innerJoin(bills, eq(bills.id, amendments.billId)).where(inArray(amendments.id, amendmentIds)) : [],
		// 答弁イベント（Issue #181）
		tobenIds.length ? db.select({ id: tobenEvents.id, title: tobenEvents.title }).from(tobenEvents).where(inArray(tobenEvents.id, tobenIds)) : []
	]);
	const masked = (i: { author: string; status: (typeof issueRows)[number]['status'] }) => isHidden(i.status) && i.author !== userId;
	// 役職は、伏せる題名があるときだけ引く
	const staff = [...issueRows, ...solutionRows].some(masked) && (await staffRoleOf(db, userId, now, minutes)) !== null;
	const issueTitleOf = (i: Parameters<typeof masked>[0] & { title: string }) => (masked(i) && !staff ? ja.hidden.title : i.title);
	return (row: Row): { title: string | null; ids: { billId?: number; issueId?: number; tobenId?: number } } | null => {
		const target = targetOf(row.kind);
		if (row.kind === 'account_login_added') return { title: ja.login.providers[PROVIDERS[row.targetId - 1]] ?? null, ids: {} };
		if (target === 'committee' || target === 'account') return { title: null, ids: {} };
		if (target === 'bill') {
			const bill = billRows.find((b) => b.id === row.targetId);
			return bill ? { title: bill.title, ids: { billId: bill.id } } : null;
		}
		if (target === 'issue') {
			const issue = issueRows.find((i) => i.id === row.targetId);
			return issue ? { title: issueTitleOf(issue), ids: { issueId: issue.id } } : null;
		}
		if (target === 'solution') {
			const solution = solutionRows.find((s) => s.id === row.targetId);
			return solution ? { title: issueTitleOf(solution), ids: { issueId: solution.issueId } } : null;
		}
		if (target === 'toben') {
			const event = tobenRows.find((e) => e.id === row.targetId);
			return event ? { title: event.title, ids: { tobenId: event.id } } : null;
		}
		if (target === 'amendment') {
			const amendment = amendmentRows.find((a) => a.id === row.targetId);
			return amendment ? { title: amendment.title, ids: { billId: amendment.billId } } : null;
		}
		const post = postRows.find((p) => p.id === row.targetId);
		return post ? { title: post.title, ids: { billId: post.billId } } : null;
	};
}

/**
 * 一覧の1ページ。行と時刻から求める項目を合わせて新しい順に並べてから分ける。同じ時刻は時刻から求める項目が先、行は id の大きい順。
 * 1ページ目に項目があれば既読にする。未読の印は1ページ目に、開く前の状態で出す。read_id は読む前に求める（読んでいるあいだに入った行を未読に残す）
 */
export async function notificationPage(db: Db, userId: string, now: number, minutes: number | null, page: number, markRead = true) {
	const { readAt, readId } = await readStateOf(db, userId);
	const [{ latest }] = await db.select({ latest: max(notifications.id) }).from(notifications).where(eq(notifications.userId, userId));
	const end = page * PAGE_SIZE;
	const [{ items: timed, term }, rows] = await Promise.all([
		timedState(db, userId, now, minutes),
		db
			.select({ id: notifications.id, kind: notifications.kind, targetId: notifications.targetId, createdAt: notifications.createdAt })
			.from(notifications)
			.where(eq(notifications.userId, userId))
			.orderBy(desc(notifications.createdAt), desc(notifications.id))
			.limit(end + 1)
	]);
	const merged: ({ source: 'timed'; at: number; notice: TimedNotice } | { source: 'row'; at: number; row: Row })[] = [
		...timed.map((notice) => ({ source: 'timed' as const, at: notice.at, notice })),
		...rows.map((row) => ({ source: 'row' as const, at: row.createdAt, row }))
	];
	// 配列の sort は安定なので、同じ時刻は上の順のまま
	merged.sort((a, b) => b.at - a.at);
	const shown = merged.slice(end - PAGE_SIZE, end);
	const resolve = await resolveTargets(db, shown.flatMap((m) => (m.source === 'row' ? [m.row] : [])), userId, now, minutes);
	const items = shown.flatMap((m): NoticeItem[] => {
		if (m.source === 'timed') {
			const { kind, at, billId, title } = m.notice;
			return [{ kind, at, title: title ?? null, href: hrefOf(kind, { billId }), unread: page === 1 && at > readAt }];
		}
		const found = resolve(m.row);
		return found ? [{ kind: m.row.kind, at: m.at, title: found.title, href: hrefOf(m.row.kind, found.ids), unread: page === 1 && m.row.id > readId }] : [];
	});
	if (markRead && page === 1 && shown.length) {
		await db
			.insert(notificationReads)
			.values({ userId, readAt: now, readId: latest ?? 0 })
			.onConflictDoUpdate({ target: notificationReads.userId, set: { readAt: sql`max(read_at, excluded.read_at)`, readId: sql`max(read_id, excluded.read_id)` } });
	}
	return { items, hasNext: merged.length > end, term };
}
