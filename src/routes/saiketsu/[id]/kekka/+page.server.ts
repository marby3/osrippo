// 採決の結果（Issue #71。SpResult・PcResult）。ログインは要らない。締切の前は結果も票も読まない（設計書 docs/spec/71.md 決めたこと8）
import { referenceComparison } from '#lib/domain/votes.ts';
import { isHidden } from '#lib/domain/reports.ts';
import { ja } from '#lib/copy/ja.ts';
import { canViewBill } from '#lib/server/bill-access.ts';
import { nowOf, sessionsAt } from '#lib/server/client.ts';
import { adjustmentOf, ifPlacesOf } from '#lib/server/if-world.ts';
import type { BatchDb } from '#lib/server/law.ts';
import { postableBill, progressOf } from '#lib/server/post-actions.ts';
import { billStageNow, priorAmendmentResults, resultOnRead } from '#lib/server/results.ts';
import { resubmitStateOf } from '#lib/server/resubmit.ts';
import { stanceStatsOf } from '#lib/server/stance-stats.ts';
import { distributionView } from '#lib/domain/stance-stats.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { db, bill } = await postableBill(event);
	const now = nowOf(event);
	const { progress, session } = progressOf(bill, now);
	const shell = { bill: { id: bill.id, title: (await canViewBill(db, bill, event.locals.user?.id ?? null)) ? bill.title : ja.bill.hidden.title }, session, ifBand: true as const };
	if (progress === 'withdrawn') return { ...shell, phase: 'withdrawn' as const };
	if (progress !== 'lapsed') return { ...shell, phase: 'before' as const };
	const result = await resultOnRead(db as unknown as BatchDb, bill, sessionsAt(now).minutes, now);
	if (!result) return { ...shell, phase: 'counting' as const };
	// 確認中は可否も票の数も返さない（docs/spec/73.md の C）
	if (result.review?.status === 'open') return { ...shell, phase: 'reviewing' as const };
	const voided = result.review?.status === 'voided';
	// 出し直しのリンクは提出者にだけ。outcome は要調整の期限切れで可決のまま残るので、段階で判定する（docs/spec/75.md）
	let resubmittable = false;
	if (event.locals.user?.id === bill.userId && !isHidden(bill.moderationStatus)) {
		const view = await billStageNow(db as unknown as BatchDb, bill, now, sessionsAt(now).minutes);
		const state = await resubmitStateOf(db, view.bill, view.stage);
		resubmittable = state.can && state.next === null;
	}
	const reference = { yes: result.refYes, no: result.refNo, abstain: result.refAbstain };
	// 立場別の分布は丸めた割合だけを渡す。人数と出さない区分は渡さない（設計書 docs/spec/87.md）
	const stats = voided ? null : await stanceStatsOf(db, bill, sessionsAt(now).minutes, now);
	return {
		...shell,
		phase: 'done' as const,
		resubmittable,
		// 無効の行の outcome は可決のまま残っているので、そのまま使わない（廃案として返す）
		outcome: voided ? ('lapsed' as const) : result.outcome,
		voidedNote: voided ? (result.review?.note ?? '') : null,
		quorum: result.quorum,
		counted: { yes: result.yes, no: result.no, abstain: result.abstain },
		reference,
		comparison: voided ? null : referenceComparison(result.outcome, reference, result.quorum),
		stance: stats ? distributionView(stats.votes) : null,
		places: !voided && result.outcome === 'passed' ? await ifPlacesOf(db, bill.id, result.rev) : [],
		adjustment: !voided && result.outcome === 'passed' ? await adjustmentOf(db, result.sessionKey, bill.id) : null,
		now,
		// 無効は本案ごと廃案なので、修正案の可否も出さない
		amendments: (voided ? [] : await priorAmendmentResults(db, bill.id, session.key)).map((a) => ({ id: a.id, location: a.location, status: a.status as 'passed' | 'failed' | 'superseded' | 'lapsed' }))
	};
};
