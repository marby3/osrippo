// 法案の質疑のタブ（SpBillQA・PcBillQA。Issue #66）。下書きには質疑がないので 404
import { billRoleOf } from '#lib/server/cosponsors.ts';
import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { parsePage } from '#lib/domain/issues.ts';
import { billWaitUntil } from '#lib/domain/limits.ts';
import { evaluationOpen } from '#lib/domain/evaluations.ts';
import { postRoleOf, postWindowOpen, stanceOpen } from '#lib/domain/posts.ts';
import { isHidden } from '#lib/domain/reports.ts';
import { requireViewableBill } from '#lib/server/bill-access.ts';
import { nowOf, sessionsAt } from '#lib/server/client.ts';
import { answerAction, evaluationAction, postableBill, progressOf, readAction, reportPostAction, stanceAction, supplementAction } from '#lib/server/post-actions.ts';
import { hiddenPostsFor, mergedPostsFor, reportedPostIds, staffOnBill } from '#lib/server/post-moderation.ts';
import { listQuestions, questionTotal, stanceOf, waitingQuestions } from '#lib/server/posts.ts';
import { lawRefsFor } from '#lib/server/law-refs.ts';
import { pointWindowOpen, sceneOf } from '#lib/domain/points.ts';
import { closePointAction, openPointAction } from '#lib/server/point-actions.ts';
import { pointsOf, pointStaffOf } from '#lib/server/points.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { db, bill } = await postableBill(event);
	await requireViewableBill(db, bill, event.locals.user?.id ?? null);
	// 提出者と運営が見るときも、書く欄は出さない（docs/spec/231.md の G）
	const hidden = isHidden(bill.moderationStatus);
	const mati = event.url.searchParams.get('mati');
	const kanren = event.url.searchParams.get('kanren');
	const page = parsePage(event.url.searchParams.get('page'));
	// 同じ内容の URL を2つ作らない
	if (page === null || (mati !== null && mati !== '1') || (kanren !== null && kanren !== '1') || (mati !== null && kanren !== null)) error(404);
	const onlyWaiting = mati === '1';
	const withRelated = kanren === '1';
	// 関連法案を使うときだけレイアウトの値を読む（ほかの絞り込みやページ送りでレイアウトの問い合わせを走らせない）
	const relatedShown = withRelated ? (await event.parent()).related : [];
	if (withRelated && relatedShown.length === 0) error(404);
	const relatedIds = relatedShown.map((r) => r.id);
	const user = event.locals.user;
	const now = nowOf(event);
	const { progress, session } = progressOf(bill, now);
	const { rows, hasNext } = await listQuestions(db, bill.id, user?.id ?? null, onlyWaiting, page, relatedIds, session.key, now);
	if (page > 1 && rows.length === 0) error(404);

	const userId = user?.id ?? null;
	const writerRole = await billRoleOf(db, bill, userId);
	// 抜けた共同提出者は答弁できず、補足を書ける（docs/spec/76.md の決定G）
	const role = postRoleOf(writerRole);
	const waiting = await waitingQuestions(db, bill.id, session.key);
	const waitUntil = user ? billWaitUntil(user.createdAt.getTime(), now) : null;
	// 運営として見られるか（権限があり、関わっていない）。関連法案のカードには通報もリンクも出さないので、今の法案だけを見る（docs/spec/80.md の決定H）
	const { session: current, minutes } = sessionsAt(now);
	const staffHere = userId !== null && (await staffOnBill(db, bill.id, userId, now, minutes));
	// いまの場面と論点（Issue #168）。論点を立てる欄は、委員長・代行中の理事・運営・運営協力者で、関わっていない人にだけ、時期の中で出す
	const points = await pointsOf(db, bill.id);
	const canPoint = !hidden && userId !== null && pointWindowOpen(progress) && (await pointStaffOf(db, bill, userId, now, minutes)) !== null;
	return {
		scene: sceneOf(progress, session, current),
		// 行の番号は渡さない（閉じるときは法案の中の番号で送る）
		points: points.map(({ no, title, closed }) => ({ no, title, closed })),
		canPoint,
		// 書けない時期の案内（Issue #295）。撤回と非表示の法案には出さない
		closedWindow: hidden || progress === 'deliberation' || progress === 'withdrawn' ? null : { session, current, ended: progress !== 'proposed' },
		questions: rows,
		// 質疑・答弁・補足の本文の「特商法9条」を条へのリンクにする（Issue #165）
		lawRefs: await lawRefsFor(
			db,
			rows.flatMap((q) => [q.body, ...q.answers.map((a) => a.body), ...q.supplements.map((s) => s.body)])
		),
		// 前の会期の質疑は読むだけ（要調整を直した法案。docs/spec/72.md の C）
		sessionKey: session.key,
		waitingCount: waiting,
		totalCount: onlyWaiting ? waiting : await questionTotal(db, bill.id, relatedIds),
		hasNext,
		page,
		onlyWaiting,
		withRelated,
		relatedShown,
		role,
		loggedIn: user !== undefined && user !== null,
		waitUntil,
		// 評価のボタン。登録から7日未満の人と時期の外には出さない（docs/spec/67.md 決めたこと1）
		evaluationShown: !hidden && evaluationOpen(progress) && waitUntil === null,
		canQuestion: !hidden && postWindowOpen('question', progress),
		canAnswer: !hidden && postWindowOpen('answer', progress),
		canSupplement: !hidden && postWindowOpen('supplement', progress),
		stanceShown: !hidden && stanceOpen(progress),
		// 立場は本人の行だけを読む（docs/spec/66.md 決めたこと7）
		stance: user && stanceOpen(progress) ? await stanceOf(db, session.key, bill.id, user.id) : null,
		staffHere,
		reportedIds: await reportedPostIds(db, userId, bill.id),
		// 本人と運営に見せる非表示の投稿は、「すべて」の1ページ目の最後に出す
		hiddenPosts: page === 1 && !onlyWaiting && !withRelated ? await hiddenPostsFor(db, bill.id, userId, staffHere) : [],
		// まとめられた質疑は書いた本人にだけ（docs/spec/104.md）
		mergedPosts: page === 1 && !onlyWaiting && !withRelated ? await mergedPostsFor(db, bill.id, userId) : [],
		siteKey: env.TURNSTILE_SITE_KEY
	};
};

export const actions: Actions = {
	answer: answerAction,
	supplement: supplementAction,
	stance: stanceAction,
	evaluate: evaluationAction,
	read: readAction,
	reportPost: reportPostAction,
	openPoint: openPointAction,
	closePoint: closePointAction
};
