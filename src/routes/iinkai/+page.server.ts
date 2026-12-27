// 委員会のページ（Issue #77。設計書 docs/spec/77.md 決めたこと7・8）。ログインなしで読める。確かめの順：ログイン → 国 → 締め出し → 登録から7日 → Turnstile → 入力 → 期間 → 資格。
// 取り下げと署名の取り消しは、ログイン → 国だけ（締め出された人も取り下げられる）
import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '#lib/copy/ja.ts';
import { candidacyOpen, electionOf, electionOpen } from '#lib/domain/chairs.ts';
import { parseIssueId } from '#lib/domain/issues.ts';
import { isLaunchAt } from '#lib/domain/launch.ts';
import { electionSkipped } from '#lib/domain/launch-chair.ts';
import { billWaitUntil } from '#lib/domain/limits.ts';
import { dividedCommittees, WHOLE_COMMITTEE } from '#lib/server/committees.ts';
import {
	cancelRecallSignature,
	castChairVote,
	chairPanelOf,
	committeeNameOf,
	electionPage,
	recallBlock,
	recallStateOf,
	settleElection,
	settleLaunchElection,
	signRecall,
	staffRoleOf,
	standBlock,
	standForChair,
	voteBlock,
	withdrawCandidacy
} from '#lib/server/chairs.ts';
import { allowedCountry, checkTurnstile, clientOf, ipHashOf, nowOf, refusalMessage, sessionsAt, suspendedFail, writeGuard } from '#lib/server/client.ts';
import { activeSuspension } from '#lib/server/suspensions.ts';
import type { BatchDb } from '#lib/server/law.ts';
import { secureRandom } from '#lib/server/random.ts';
import type { Actions, PageServerLoad } from './$types';
import { logFailure } from '#lib/server/log.ts';

export const load: PageServerLoad = async (event) => {
	const db = drizzle(env.DB);
	const now = nowOf(event);
	const { session, previous, minutes } = sessionsAt(now);
	// 前の会期の選挙を確定する。失敗してもページは出し、次に読まれたときか次の Cron でやり直す
	try {
		await settleElection(db as unknown as BatchDb, WHOLE_COMMITTEE, previous, now, secureRandom, minutes);
	} catch (e) {
		logFailure('委員長選挙を確定できませんでした', e);
	}
	// 1月の選挙（docs/spec/278.md）。前の会期の確定が失敗しても走らせる
	try {
		await settleLaunchElection(db as unknown as BatchDb, WHOLE_COMMITTEE, session, now, secureRandom);
	} catch (e) {
		logFailure('1月の委員長選挙を確定できませんでした', e);
	}
	const userId = event.locals.user?.id ?? null;
	const panel = await chairPanelOf(db, WHOLE_COMMITTEE, session, now);
	const [name, election, recall] = await Promise.all([
		committeeNameOf(db, WHOLE_COMMITTEE),
		electionPage(db, WHOLE_COMMITTEE, session, userId, secureRandom, now),
		panel.chair ? recallStateOf(db, WHOLE_COMMITTEE, session, previous, userId, now) : null
	]);
	const blocks =
		userId === null
			? null
			: {
					stand: candidacyOpen(session, now) ? await standBlock(db, userId, WHOLE_COMMITTEE, session, previous, now) : null,
					vote: electionOpen(session, now) ? await voteBlock(db, userId, session, now) : null,
					recall: recall?.open ? await recallBlock(db, userId, WHOLE_COMMITTEE, session, now) : null
				};
	const staffRole = userId === null ? null : await staffRoleOf(db, userId, now, minutes);
	const { launch, candidacyFrom, candidacyEnd, votingFrom, endsAt } = electionOf(session, now);
	return {
		name,
		committees: await dividedCommittees(db),
		panel,
		election: {
			...election,
			// 1月の委員長を決める選挙か（docs/spec/278.md）
			launch,
			// 選挙をしない12月か
			skipped: electionSkipped(session),
			candidacyFrom,
			candidacyEnd,
			votingFrom,
			endsAt,
			candidacyOpen: candidacyOpen(session, now),
			open: electionOpen(session, now)
		},
		recall,
		blocks,
		manage: staffRole !== null,
		// 運営にだけ「名前を戻す」を出す（Issue #290）
		nameStaff: staffRole === 'operator' ? WHOLE_COMMITTEE : null,
		loggedIn: userId !== null,
		siteKey: env.TURNSTILE_SITE_KEY
	};
};

const LOGIN = `/login?next=${encodeURIComponent('/iinkai')}`;

/** 立候補、投票、署名の確かめ */
async function writer(event: RequestEvent, form: FormData, now: number) {
	const user = event.locals.user;
	if (!user) redirect(303, LOGIN);
	const db = drizzle(env.DB);
	const guard = await writeGuard(event, db, user, now, 'participate');
	if (!guard.ok) return { failure: guard.failure };
	const wait = billWaitUntil(guard.actor.registeredAt, now);
	if (wait !== null) return { failure: fail(403, { message: ja.chair.tooNew(wait) }) };
	if (!(await checkTurnstile(event, String(form.get('cf-turnstile-response') ?? ''), guard.ip, 'iinkai'))) return { failure: fail(400, { message: ja.guard.turnstileFailed }) };
	return { db, actor: guard.actor };
}

/** 取り下げと署名の取り消しの確かめ：ログイン、国、運営による停止だけ */
async function undoer(event: RequestEvent, now: number) {
	const user = event.locals.user;
	if (!user) redirect(303, LOGIN);
	const { country, ip } = clientOf(event);
	if (!allowedCountry(country) || !ip) return { failure: fail(403, { message: ja.guard.outsideJapan }) };
	// 運営に止められている人は、取り下げと取り消しもできない（Issue #231）。24時間の締め出しでは断らない
	const db = drizzle(env.DB);
	const suspension = await activeSuspension(db, user.id, now);
	if (suspension) return { failure: suspendedFail(suspension) };
	return { db, actor: { userId: user.id, registeredAt: user.createdAt.getTime(), ipHash: await ipHashOf(ip) } };
}

const STATUS = { closed: 409, noCandidate: 409, staff: 403, consecutive: 403, noPost: 403, noJoin: 403, ineligible: 403, lateJoin: 403, forbidden: 403 } as const;

/** 断る理由から画面の失敗を作る */
const refused = (reason: keyof typeof STATUS) => fail(STATUS[reason], { message: ja.chair.blocks[reason] });

// 締切の判定に使う時刻は、送られた中身を受け取り終えてから取る（src/lib/server/action-time.test.ts。Issue #321）
export const actions: Actions = {
	stand: async (event) => {
		const form = await event.request.formData();
		const now = nowOf(event);
		const checked = await writer(event, form, now);
		if (checked.failure) return checked.failure;
		const { session, previous } = sessionsAt(now);
		const result = await standForChair(checked.db, checked.actor, WHOLE_COMMITTEE, session, previous, now);
		return result.ok ? { stood: true } : refused(result.reason);
	},
	withdraw: async (event) => {
		await event.request.formData();
		const now = nowOf(event);
		const checked = await undoer(event, now);
		if (checked.failure) return checked.failure;
		const done = await withdrawCandidacy(checked.db as unknown as BatchDb, checked.actor, WHOLE_COMMITTEE, sessionsAt(now).session, now);
		return done ? { withdrawn: true } : refused('closed');
	},
	vote: async (event) => {
		const form = await event.request.formData();
		const now = nowOf(event);
		const checked = await writer(event, form, now);
		if (checked.failure) return checked.failure;
		const candidate = parseIssueId(String(form.get('candidate') ?? ''));
		if (candidate === null) return fail(400, { message: ja.chair.invalid });
		const result = await castChairVote(checked.db, checked.actor, WHOLE_COMMITTEE, sessionsAt(now).session, candidate, now);
		if (result.ok) return { voted: true };
		if ('refusal' in result) return fail(429, { message: refusalMessage(result.refusal) });
		return result.reason === 'ineligible' && isLaunchAt(now) ? fail(403, { message: ja.chair.blocks.launchIneligible }) : refused(result.reason);
	},
	recall: async (event) => {
		const form = await event.request.formData();
		const now = nowOf(event);
		const checked = await writer(event, form, now);
		if (checked.failure) return checked.failure;
		const { session, previous } = sessionsAt(now);
		const result = await signRecall(checked.db as unknown as BatchDb, checked.actor, WHOLE_COMMITTEE, session, previous, now);
		if (result.ok) return { signed: true };
		if ('refusal' in result) return fail(429, { message: refusalMessage(result.refusal) });
		return result.reason === 'ineligible' ? fail(403, { message: isLaunchAt(now) ? ja.chair.blocks.launchRecallIneligible : ja.chair.blocks.recallIneligible }) : refused(result.reason);
	},
	cancelRecall: async (event) => {
		await event.request.formData();
		const now = nowOf(event);
		const checked = await undoer(event, now);
		if (checked.failure) return checked.failure;
		const done = await cancelRecallSignature(checked.db, checked.actor, WHOLE_COMMITTEE, sessionsAt(now).session);
		return done ? { canceled: true } : refused('closed');
	}
};
