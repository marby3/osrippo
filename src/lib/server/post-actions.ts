// 質疑・答弁・補足・立場の受け付け（Issue #66。設計書 docs/spec/66.md 決めたこと4・6）
import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '../copy/ja';
import { billProgress, referralSession } from '../domain/bills';
import { evaluationOpen, parseEvaluationKind, parseEvaluationOp, READ_BATCH } from '../domain/evaluations';
import { parseIssueId } from '../domain/issues';
import { billWaitUntil } from '../domain/limits';
import { isHidden, validateSolutionReport } from '../domain/reports';
import { parseStance, postRoleOf, postWindowOpen, stanceOpen, validatePost, type PostKind } from '../domain/posts';
import type { TurnstileAction } from '../domain/turnstile';
import { isBillHidden } from './bill-visibility';
import { billById, type Bill } from './bills';
import { checkTurnstile, nowOf, refusalMessage, sessionsAt, writeGuard } from './client';
import { evaluationTarget, recordViews, setEvaluation } from './evaluations';
import { billRoleOf } from './cosponsors';
import { reportPost } from './post-moderation';
import { createPost, questionOf, setStance } from './posts';

/** 送り先の法案。ない番号と下書きは 404（ログインより先に。下書きの有無が他人に分からないように） */
export async function postableBill(event: Pick<RequestEvent, 'params'>) {
	const id = parseIssueId(event.params.id ?? '');
	const db = drizzle(env.DB);
	const bill = id === null ? undefined : await billById(db, id);
	// 発議していないまま撤回された法案（統合案の元の下書き）も下書きと同じ
	if (!bill || bill.status === 'draft' || bill.proposedAt === null) error(404);
	return { db, bill };
}

/** 質疑のタブの URL。ログインへ送るときの戻り先（?/answer を含めない） */
export const questionsPath = (billId: number) => `/houan/${billId}/shitsugi`;

/** 法案の進みと付託先の会期 */
export function progressOf(bill: { status: 'draft' | 'proposed' | 'withdrawn'; proposedAt: number | null }, now: number) {
	const { minutes } = sessionsAt(now);
	return { progress: billProgress(bill, now, minutes), session: referralSession(bill.proposedAt ?? now, minutes) };
}

/** 書く人の確かめ：ログイン → 国 → 締め出し → 登録から7日 → 法案が非表示でない（docs/spec/231.md の G） → Turnstile */
async function writer(event: RequestEvent, db: Parameters<typeof writeGuard>[1], bill: NonNullable<Bill>, now: number, form: FormData, action: TurnstileAction, keep: Record<string, unknown>) {
	const user = event.locals.user;
	if (!user) redirect(303, `/login?next=${encodeURIComponent(questionsPath(bill.id))}`);
	const guard = await writeGuard(event, db, user, now, 'speak');
	if (!guard.ok) return { failure: fail(guard.failure.status, { ...guard.failure.data, ...keep }) };
	const wait = billWaitUntil(guard.actor.registeredAt, now);
	if (wait !== null) return { failure: fail(403, { message: ja.post.tooNew(wait), ...keep }) };
	if (isHidden(bill.moderationStatus)) return { failure: fail(403, { message: ja.bill.hidden.op, ...keep }) };
	if (!(await checkTurnstile(event, String(form.get('cf-turnstile-response') ?? ''), guard.ip, action))) {
		return { failure: fail(400, { message: ja.guard.turnstileFailed, ...keep }) };
	}
	return { actor: guard.actor };
}

/** 質疑を書く。書けたら質疑のタブへ */
export async function questionAction(event: RequestEvent) {
	const { db, bill } = await postableBill(event);
	const now = nowOf(event);
	const form = await event.request.formData();
	const body = String(form.get('body') ?? '');
	const checked = await writer(event, db, bill, now, form, 'shitsugi', { body });
	if (checked.failure) return checked.failure;
	const input = validatePost('question', body);
	if (!input.ok) return fail(400, { error: input.error, body });
	const { progress, session } = progressOf(bill, now);
	if (!postWindowOpen('question', progress)) return fail(409, { message: ja.post.closed, body });
	const { userId } = checked.actor;
	const writerRole = await billRoleOf(db, bill, userId);
	const result = await createPost(db, checked.actor, { billId: bill.id, sessionKey: session.key, kind: 'question', parentId: null, role: null, body: input.body }, now, writerRole);
	if (!result.ok) return fail(429, { message: refusalMessage(result.refusal), body });
	// 確かめたあとに法案が隠れた
	if (result.id === null) return fail(403, { message: ja.bill.hidden.op, body });
	redirect(303, questionsPath(bill.id));
}

/** 答弁か補足を書く。失敗したら、どの質疑の欄かと入力を返す（そのカードの欄に出す） */
async function replyAction(event: RequestEvent, kind: Extract<PostKind, 'answer' | 'supplement'>) {
	const { db, bill } = await postableBill(event);
	const now = nowOf(event);
	const form = await event.request.formData();
	const body = String(form.get('body') ?? '');
	const questionId = parseIssueId(String(form.get('question') ?? ''));
	const keep = { question: questionId, body };
	const checked = await writer(event, db, bill, now, form, 'toben-hosoku', keep);
	if (checked.failure) return checked.failure;
	if (questionId === null) error(400);
	const input = validatePost(kind, body);
	if (!input.ok) return fail(400, { error: input.error, ...keep });
	const { progress, session } = progressOf(bill, now);
	if (!postWindowOpen(kind, progress)) return fail(409, { message: ja.post.closed, ...keep });
	const question = await questionOf(db, questionId, bill.id, session.key);
	if (!question) error(404);
	// 開いたあとで非表示になることもある。カードが出ないので、理由は一覧の上に出る
	if (question.status === 'merged') return fail(403, { message: ja.post.mergedOp, ...keep });
	if (isHidden(question.status)) return fail(403, { message: ja.post.hiddenOp, ...keep });
	const { userId } = checked.actor;
	const writerRole = await billRoleOf(db, bill, userId);
	const role = postRoleOf(writerRole);
	if (kind === 'answer' && role === null) return fail(403, { message: ja.post.notAnswerer, ...keep });
	if (kind === 'answer' && question.userId === userId) return fail(403, { message: ja.post.ownQuestion, ...keep });
	if (kind === 'supplement' && role !== null) return fail(403, { message: ja.post.answererSupplement, ...keep });
	const result = await createPost(db, checked.actor, { billId: bill.id, sessionKey: session.key, kind, parentId: questionId, role: kind === 'answer' ? role : null, body: input.body }, now, writerRole);
	if (!result.ok) return fail(429, { message: refusalMessage(result.refusal), ...keep });
	// 確かめたあとに法案か親の質疑が隠れたか、まとめられた
	if (result.id === null && (await isBillHidden(db, bill.id))) return fail(403, { message: ja.bill.hidden.op, ...keep });
	if (result.id === null) return fail(403, { message: (await questionOf(db, questionId, bill.id, session.key))?.status === 'merged' ? ja.post.mergedOp : ja.post.hiddenOp, ...keep });
	return { posted: questionId };
}

export const answerAction = (event: RequestEvent) => replyAction(event, 'answer');
export const supplementAction = (event: RequestEvent) => replyAction(event, 'supplement');

/** 立場を変える。登録から7日と Turnstile は要らない（非公開で、回数の上限がある。決めたこと6） */
export async function stanceAction(event: RequestEvent) {
	const { db, bill } = await postableBill(event);
	const user = event.locals.user;
	if (!user) redirect(303, `/login?next=${encodeURIComponent(questionsPath(bill.id))}`);
	const now = nowOf(event);
	const form = await event.request.formData();
	const guard = await writeGuard(event, db, user, now, 'participate');
	if (!guard.ok) return fail(guard.failure.status, { stanceMessage: guard.failure.data.message });
	if (isHidden(bill.moderationStatus)) return fail(403, { stanceMessage: ja.bill.hidden.op });
	const stance = parseStance(form.has('stance') ? String(form.get('stance')) : null);
	if (!stance) error(400);
	const { progress, session } = progressOf(bill, now);
	if (!stanceOpen(progress)) return fail(409, { stanceMessage: ja.post.closed });
	const result = await setStance(db, guard.actor, bill, session, stance, now);
	return result.ok ? { stanceSet: true } : fail(409, { stanceMessage: ja.post.stanceLimit });
}

/** 評価を押す・取り消す。登録から7日は要るが、Turnstile は要らない（docs/spec/67.md 決めたこと2）。失敗したら、どの投稿のボタンかを返す */
export async function evaluationAction(event: RequestEvent) {
	const { db, bill } = await postableBill(event);
	const user = event.locals.user;
	if (!user) redirect(303, `/login?next=${encodeURIComponent(questionsPath(bill.id))}`);
	const now = nowOf(event);
	const form = await event.request.formData();
	const postId = parseIssueId(String(form.get('post') ?? ''));
	const keep = { evaluationPost: postId };
	const guard = await writeGuard(event, db, user, now, form.get('op') === 'remove' ? 'settle' : 'participate');
	if (!guard.ok) return fail(guard.failure.status, { ...guard.failure.data, ...keep });
	const wait = billWaitUntil(guard.actor.registeredAt, now);
	if (wait !== null) return fail(403, { message: ja.post.tooNew(wait), ...keep });
	if (isHidden(bill.moderationStatus)) return fail(403, { message: ja.bill.hidden.op, ...keep });
	const kind = parseEvaluationKind(form.has('kind') ? String(form.get('kind')) : null);
	const op = parseEvaluationOp(form.has('op') ? String(form.get('op')) : null);
	if (postId === null || kind === null || op === null) error(400);
	const { progress, session } = progressOf(bill, now);
	if (!evaluationOpen(progress)) return fail(409, { message: ja.post.evaluationClosed, ...keep });
	const target = await evaluationTarget(db, postId, { id: bill.id, sessionKey: session.key });
	// 開いたあとで非表示になることもあるので、画面全体をエラーにせず、ボタンの下に理由を出す
	if (!target) return fail(404, { message: ja.post.evaluationGone, ...keep });
	if (target.userId === user.id) return fail(403, { message: ja.post.ownPost, ...keep });
	const role = await billRoleOf(db, bill, user.id);
	const result = await setEvaluation(db, guard.actor, { id: postId, billId: bill.id, sessionKey: session.key }, kind, op, role, now);
	if (!result.ok) return fail(429, { message: refusalMessage(result.refusal), ...keep });
	return { evaluated: postId };
}

/**
 * 投稿の通報（設計書 docs/spec/80.md の決定D）。法案の番号と存在 → ログイン → 国 → 締め出し → 入力 → 投稿がその法案のものか → 自分のもの → 状態 → 2回目 → 上限 → 保存。
 * 登録から7日と Turnstile は使わない（課題と解決策と同じ）
 */
export async function reportPostAction(event: RequestEvent) {
	const { db, bill } = await postableBill(event);
	const user = event.locals.user;
	if (!user) redirect(303, `/login?next=${encodeURIComponent(questionsPath(bill.id))}`);
	const now = nowOf(event);
	const form = await event.request.formData();
	const field = (name: string) => (form.has(name) ? String(form.get(name)) : null);
	const postId = parseIssueId(field('post') ?? '');
	const guard = await writeGuard(event, db, user, now, 'report');
	if (!guard.ok) return fail(guard.failure.status, { ...guard.failure.data, reportPost: postId });
	const checked = validateSolutionReport({ reason: field('reason'), note: field('note') });
	if (postId === null || !checked.ok) error(400);
	const result = await reportPost(db, guard.actor, { id: postId, billId: bill.id }, checked.value, now);
	if (!result.ok) {
		if (result.reason === 'missing') error(404);
		if (result.reason === 'own') error(400);
		if (result.reason === 'hidden') return fail(403, { message: ja.post.hiddenOp, reportPost: postId });
		return fail(429, { message: refusalMessage(result.refusal), reportPost: postId });
	}
	return { reportMessage: result.already ? ja.post.reportAlready : ja.post.reportDone, reportPost: postId };
}

/** 読んだ記録。応答は画面に出さず、失敗しても画面は黙って捨てる（docs/spec/67.md 決めたこと4）。記録にもレート制限にも数えない */
export async function readAction(event: RequestEvent) {
	const { db, bill } = await postableBill(event);
	const user = event.locals.user;
	if (!user) return fail(401);
	const now = nowOf(event);
	const form = await event.request.formData();
	const guard = await writeGuard(event, db, user, now, 'read');
	if (!guard.ok) return fail(guard.failure.status);
	if (billWaitUntil(guard.actor.registeredAt, now) !== null || isHidden(bill.moderationStatus)) return fail(403);
	const raw = form.getAll('post');
	if (raw.length === 0 || raw.length > READ_BATCH) error(400);
	const ids = raw.map((v) => parseIssueId(String(v)));
	if (ids.some((id) => id === null)) error(400);
	const { progress, session } = progressOf(bill, now);
	if (!evaluationOpen(progress)) return fail(409);
	const role = await billRoleOf(db, bill, user.id);
	await recordViews(db, user.id, { id: bill.id, sessionKey: session.key }, ids as number[], role, now);
	return { read: true };
}
