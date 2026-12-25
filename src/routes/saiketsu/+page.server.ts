// 採決の一覧（Issue #70。SpVoteList・PcVoteList）。採決の期間に初めて開いたときに割り当てを固定する
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { nowOf, sessionsAt } from '#lib/server/client.ts';
import { requireUser } from '#lib/server/require-user.ts';
import { assignmentRows, isEligibleVoter } from '#lib/server/votes.ts';
import { billSampleShown } from '#lib/server/samples.ts';
import { secureRandom } from '#lib/server/random.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const now = nowOf(event);
	const { session, previous } = sessionsAt(now);
	const db = drizzle(env.DB);
	// 採決の期間の外は、だれのものでもない案内だけなので、ログインは要らない（Issue #295）
	if (now < session.voteAt) return { session, open: false as const, sample: await billSampleShown(db) };
	const user = requireUser(event);
	const rows = await assignmentRows(db, user.id, session, previous, now, secureRandom);
	return {
		session,
		open: true as const,
		sample: await billSampleShown(db),
		rows: rows.map((r) => ({ id: r.id, title: r.title, voted: r.choice !== null })),
		eligible: await isEligibleVoter(db, user.id, session)
	};
};
