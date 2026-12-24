// はじめての方へ：遊び方（Issue #131・#294）。5画面（/asobikata・/asobikata/2〜5）。ログインも DB も要らない。
// 日付と数は決まりの値から作る（法案の書き方と同じ。決まりを変えても食い違わない）
import { error } from '@sveltejs/kit';
import { PROPOSAL_MIN, PROPOSAL_PERCENT } from '#lib/domain/bills.ts';
import { DAY, LIMITS } from '#lib/domain/limits.ts';
import { sessionDays } from '#lib/domain/session.ts';
import { ASSIGNMENT_COUNT, QUORUM_MIN, QUORUM_PERCENT } from '#lib/domain/votes.ts';
import type { PageLoad } from './$types';

type Step = 1 | 2 | 3 | 4 | 5;
/** URL のステップ → 何番目か（画面の href の逆） */
const STEP_OF: Record<string, Step> = { '': 1, '2': 2, '3': 3, '4': 4, '5': 5 };

export const load: PageLoad = ({ params }) => {
	// 1つめの画面の URL は /asobikata だけ（/asobikata/1 は 404）
	const step = STEP_OF[params.step ?? ''];
	if (step === undefined) error(404);
	return {
		step,
		waitDays: LIMITS.billAccountAge / DAY,
		launchWaitDays: LIMITS.billAccountAgeAtLaunch / DAY,
		percent: PROPOSAL_PERCENT,
		min: PROPOSAL_MIN,
		assignments: ASSIGNMENT_COUNT,
		quorumPercent: QUORUM_PERCENT,
		quorumMin: QUORUM_MIN,
		...sessionDays()
	};
};
