// ホーム（Issue #44：今の会期。Issue #127：あなたの割り当て法案。Issue #128：今日の条文。Issue #130：注目の課題）
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { nowOf, sessionsAt } from '#lib/server/client.ts';
import { LAUNCH_START } from '#lib/domain/launch.ts';
import { tokyoDate } from '#lib/domain/law/index.ts';
import { homeInvite, inviteRequired } from '#lib/server/invites.ts';
import { listIssues } from '#lib/server/issues.ts';
import type { Db } from '#lib/server/law.ts';
import { cachedTodayArticle } from '#lib/server/today.ts';
import { assignmentRows, isEligibleVoter } from '#lib/server/votes.ts';
import { secureRandom } from '#lib/server/random.ts';
import type { PageServerLoad } from './$types';

/** 注目の課題の件数（PC。スマホは画面で3件にする） */
const FEATURED_COUNT = 4;

/** はじめの案内に要るもの：招待コードが要るか、載せるコード、公開の前か */
async function guestOf(db: Db, now: number) {
	const [required, code] = await Promise.all([inviteRequired(db), homeInvite(db)]);
	return { inviteRequired: required, code: required ? code : null, beforeLaunch: now < LAUNCH_START };
}

export const load: PageServerLoad = async (event) => {
	const now = nowOf(event);
	const { session, previous } = sessionsAt(now);
	const db = drizzle(env.DB);
	const today = tokyoDate(now);
	// 注目の課題：課題の一覧の「最近『わかる』が増えている順」の上から（スマホは3件、PC は4件。決めることA）
	// 一覧と同じ問い合わせで、読むのは4件だけ（決めることB）
	const [{ rows: listed }, todayArticle] = await Promise.all([
		listIssues(db, { sort: 'rising', topic: 'all', solutions: false, bills: false, q: '', page: 1 }, null, now, [], null, FEATURED_COUNT),
		cachedTodayArticle(db, today)
	]);
	const featured = listed.map(({ id, title, supports, office }) => ({ id, title, supports, office }));
	const user = event.locals.user;
	// ログインしていない人だけに、はじめの案内を出す（Issue #398）
	const guest = user ? null : await guestOf(db, now);
	const base = { session, today, todayArticle, featured, guest };
	if (!user) return { ...base, assignment: null };
	if (now < session.voteAt) return { ...base, assignment: { open: false as const } };
	// 採決の期間は、採決の一覧と同じくじで割り当てを決める（docs/spec/65.md 決めたこと8）
	const rows = await assignmentRows(db, user.id, session, previous, now, secureRandom);
	return {
		...base,
		assignment: { open: true as const, total: rows.length, done: rows.filter((r) => r.choice !== null).length, eligible: await isEligibleVoter(db, user.id, session) }
	};
};
