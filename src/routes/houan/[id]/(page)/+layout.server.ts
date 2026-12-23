// 法案のページ（概要と変更点のタブ）。下書きもだれでも見られる（Issue #46）
import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { bills } from '#lib/db/schema.ts';
import { hasAmendableLaw } from '#lib/domain/amendments.ts';
import { nextStage, proposalRequirement } from '#lib/domain/bills.ts';
import { parseIssueId } from '#lib/domain/issues.ts';
import { billWaitUntil } from '#lib/domain/limits.ts';
import { isHidden } from '#lib/domain/reports.ts';
import { requireViewableBill } from '#lib/server/bill-access.ts';
import { dividedCommittees, WHOLE_COMMITTEE } from '#lib/server/committees.ts';
import { amendmentCount, coDrafters } from '#lib/server/amendments.ts';
import { shownBillTitle } from '#lib/server/bill-visibility.ts';
import { billById, billSupportState, billView, relatedBills, sessionParticipants, supportRev } from '#lib/server/bills.ts';
import { nowOf, sessionsAt } from '#lib/server/client.ts';
import type { BatchDb } from '#lib/server/law.ts';
import { questionTotal } from '#lib/server/posts.ts';
import { cosponsorPanel, cosponsorsOf, cosponsorStatus } from '#lib/server/cosponsors.ts';
import { canStartMerge, mergeLinksOf } from '#lib/server/merge.ts';
import { billStageNow } from '#lib/server/results.ts';
import { withdrawStateOf } from '#lib/server/withdraw.ts';
import { resubmitStateOf } from '#lib/server/resubmit.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	const { params, locals } = event;
	const id = parseIssueId(params.id);
	const db = drizzle(env.DB);
	// 作りかけ（rev = 0）は billById が返さない
	const loaded = id === null ? undefined : await billById(db, id);
	if (!loaded) error(404);
	const now = nowOf(event);
	const user = locals.user;
	await requireViewableBill(db, loaded, user?.id ?? null);
	const { session, previous, minutes } = sessionsAt(now);
	const { bill, progress, adjustment, stage } = await billStageNow(db as unknown as BatchDb, loaded, now, minutes);
	const isAuthor = user?.id === bill.userId;
	const myCosponsor = user ? await cosponsorStatus(db, bill.id, user.id) : null;
	// 提出者の側（docs/spec/76.md の決定G）。賛同と申し出のボタンを出さない
	const onSide = isAuthor || myCosponsor === 'accepted' || myCosponsor === 'left';
	const draft = bill.status === 'draft';
	// 非表示のあいだは、要調整を直すことのほかは操作を出さない（docs/spec/231.md の G）
	const hidden = isHidden(bill.moderationStatus);
	const { supports, mine } = await billSupportState(db, bill.id, supportRev(bill), user?.id ?? null);
	// 発議要件を読むのは提出者が下書きを見るときだけ（その会期で最初に読まれたときに固定する。docs/spec/49.md 決めたこと3）
	let required: number | null = null;
	if (draft && isAuthor && !hidden) {
		required = proposalRequirement(await sessionParticipants(db, WHOLE_COMMITTEE, session, previous, now));
	}
	const withdrawState = !hidden && (progress === 'proposed' || progress === 'deliberation') && user ? await withdrawStateOf(db, bill, user.id, now) : null;
	const links = await mergeLinksOf(db, bill, user?.id ?? null);
	const merge = hidden ? { ...links, consent: null } : links;
	return {
		isAuthor,
		// 提出者と運営に、非表示になっていることと理由を出す
		hidden: hidden ? { status: bill.moderationStatus, reason: bill.moderationReason } : null,
		bill: await billView(db, bill, now),
		// 委員会が2つ以上あるときだけ、名前を出す（docs/spec/251.md）
		committee: (await dividedCommittees(db)).find((c) => c.id === bill.committeeId)?.name ?? null,
		// 共同提出者（docs/spec/76.md）。申し出の名前は提出者にだけ渡す
		cosponsors: await cosponsorsOf(db, bill.id, now),
		cosponsor: {
			mine: myCosponsor,
			canAsk: !hidden && draft && Boolean(user) && !isAuthor && billWaitUntil(user?.createdAt.getTime() ?? 0, now) === null,
			panel: !hidden && draft && isAuthor ? await cosponsorPanel(db, bill.id, now) : null
		},
		// 同意の状況は提出者と共同提出者にだけ渡す
		withdraw: withdrawState?.member ? withdrawState : null,
		merge,
		canStartMerge: isAuthor && (await canStartMerge(db, bill, now, minutes)),
		progress,
		stage,
		// 要調整：期限を出し、提出者には直すリンクを出す
		adjustment: stage === 'adjusting' ? adjustment : null,
		next: nextStage(bill, now, minutes),
		// 下書きには質疑がないのでタブを出さない
		// 発議していないまま撤回された法案（統合案の元の下書き）も同じ
		questionCount: draft || bill.proposedAt === null ? null : await questionTotal(db, bill.id),
		// 変えられる条のない法案（廃止だけの法案）には修正案のタブを出さない
		amendmentTotal: draft || bill.proposedAt === null || !hasAmendableLaw(bill.laws) ? null : await amendmentCount(db, bill.id),
		coDrafters: draft ? [] : await coDrafters(db, bill.id, now),
		related: draft ? [] : await relatedBills(db, bill, minutes),
		canEdit: (!hidden && draft && (isAuthor || myCosponsor === 'accepted')) || (isAuthor && stage === 'adjusting'),
		// 出し直し（docs/spec/75.md）。提出者にだけ渡す
		resubmit: !hidden && isAuthor && progress === 'lapsed' ? await resubmitStateOf(db, bill, stage) : null,
		origin: bill.resubmittedFrom === null ? null : ((await db.select({ id: bills.id, title: shownBillTitle }).from(bills).where(eq(bills.id, bill.resubmittedFrom)))[0] ?? null),
		support: {
			rev: bill.rev,
			count: supports,
			mine,
			open: !hidden && draft && !onSide,
			loggedIn: Boolean(user),
			waitUntil: !hidden && user && draft && !onSide ? billWaitUntil(user.createdAt.getTime(), now) : null,
			required
		}
	};
};
