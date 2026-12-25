// 法案の下書きを作る・直すフォームの受け付け（Issue #46）。確かめる順は課題を書くときと同じ：
// ログイン → 日本から → 締め出し → 登録から7日 → Turnstile → 欄 → 基にした版 → 上限 → 書く
import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import { ja } from '../copy/ja';
import { proposalRequirement } from '../domain/bills';
import { adjustableWhileSuspended } from '../domain/suspensions';
import { billWaitUntil } from '../domain/limits';
import { isHidden, validateNamedReport } from '../domain/reports';
import { parseIssueId } from '../domain/issues';
import { hiddenBillRefusal } from './bill-access';
import { checkBillForm, readBillForm, type BillFormErrors, type BillFormValues } from './bill-form';
import { reportBill } from './bill-moderation';
import { billById, createDraftLimited, lawTitlesOf, proposeBill, saveDraftLimited, sessionParticipants, setBillSupport, type Bill } from './bills';
import { checkTurnstile, nowOf, refusalMessage, sessionsAt, writeGuard, type WriteUse } from './client';
import { proposeBlock, saveAdjustedBill, staleArticlesOfBill } from './if-world';
import type { BatchDb, Db } from './law';
import { cancelCosponsorRequest, decideCosponsor, leaveCosponsor, requestCosponsor, type CosponsorRefused } from './cosponsors';
import { cancelMerge, consentMerge, createMerge, mergeBlock, mergeHidden, revokeMerge } from './merge';
import { WHOLE_COMMITTEE } from './committees';
import { requireUser } from './require-user';
import { cancelWithdraw, consentWithdraw, withdrawStateOf } from './withdraw';
import { billStageNow } from './results';
import { resubmitBill, resubmitStateOf } from './resubmit';

export type BillFormFailure = { values: BillFormValues; errors?: BillFormErrors; message?: string; conflicts?: Awaited<ReturnType<typeof staleArticlesOfBill>> };

/** edit は直す法案（呼ぶ側が、提出者で下書きか要調整であることを確かめたもの）。null なら新しく作る */
export async function submitBill(event: RequestEvent, user: { id: string; createdAt: Date }, edit: (NonNullable<Bill> & { adjusting: boolean }) | null) {
	const db = drizzle(env.DB);
	// 締切の判定に使う時刻は、中身を受け取り終えてから取る（下の受け付けも同じ）
	const form = await event.request.formData();
	const now = nowOf(event);
	const values = readBillForm(form);
	const refuse = (status: number, data: Omit<BillFormFailure, 'values'>) => fail(status, { values, ...data } satisfies BillFormFailure);

	const guard = await writeGuard(event, db, user, now, 'participate', adjustableWhileSuspended(edit, user.id));
	if (!guard.ok) return refuse(guard.failure.status, guard.failure.data);
	const wait = billWaitUntil(guard.actor.registeredAt, now);
	if (wait !== null) return refuse(403, { message: ja.bill.tooNew(wait) });
	// 要調整を直すことだけは、非表示でも提出者ができる（止めると期限切れで法案の進みが変わる。docs/spec/231.md の G）
	if (edit && !edit.adjusting && isHidden(edit.moderationStatus)) return refuse(403, { message: ja.bill.hidden.op });
	if (!(await checkTurnstile(event, String(form.get('cf-turnstile-response') ?? ''), guard.ip, 'houan'))) {
		return refuse(400, { message: ja.guard.turnstileFailed });
	}
	// 種類は作ったあとは変えない（docs/spec/45.md 決めたこと1）
	if (edit && values.kind !== edit.kind) return refuse(400, { message: ja.bill.formInvalid });
	const checked = await checkBillForm(db, values, edit?.adjusting);
	if (!checked.ok) return refuse(checked.status, { errors: checked.errors, message: checked.errors.message });

	if (!edit) {
		const result = await createDraftLimited(db, guard.actor, checked.input, now);
		if (!result.ok) return refuse(429, { message: refusalMessage(result.refusal) });
		redirect(303, `/houan/${result.id}`);
	}
	const rev = parseIssueId(String(form.get('rev') ?? ''));
	if (rev === null) return refuse(400, { message: ja.bill.formInvalid });
	// 基にしたあとで変わった条に触れるなら、いまの条文を確かめてもらう（docs/spec/72.md の B2）
	// 法令ごとに、保存済みの同じ法令と比べる（足したばかりの法令は基にした版が最新なので比べない。docs/spec/53.md 決めたこと5）
	const pairs = checked.input.laws.flatMap((next) => {
		const saved = next.lawId === null ? undefined : edit.laws.find((l) => l.lawId === next.lawId);
		return saved ? [{ ...saved, changes: next.changes }] : [];
	});
	const conflicts = await staleArticlesOfBill(db, pairs, checked.input.laws.length > 1 ? await lawTitlesOf(db, checked.input) : null);
	if (conflicts.length && form.get('confirmConflicts') !== 'on') return refuse(400, { conflicts, message: ja.ifLaw.confirmRequired });
	if (edit.adjusting) {
		const result = await saveAdjustedBill(db as unknown as BatchDb, guard.actor, edit, rev, checked.input, now);
		if (!result.ok) return 'refusal' in result ? refuse(429, { message: refusalMessage(result.refusal) }) : refuse(400, { message: ja.ifLaw.locked });
		if (!result.saved) return refuse(409, { message: ja.bill.stale });
		redirect(303, `/houan/${edit.id}`);
	}
	const result = await saveDraftLimited(db, guard.actor, edit.id, rev, checked.input, now);
	if (!result.ok) return refuse(429, { message: refusalMessage(result.refusal) });
	if (!result.saved) return refuse(409, { message: ja.bill.stale });
	redirect(303, `/houan/${edit.id}`);
}

// ---- 賛同と発議（Issue #49。設計書 docs/spec/49.md） ----

/** 送り先の法案。形が違う番号、ない番号、作りかけは 404（ログインより先に） */
async function billOf(event: RequestEvent) {
	const id = parseIssueId(event.params.id ?? '');
	const db = drizzle(env.DB);
	const bill = id === null ? undefined : await billById(db, id);
	if (!bill) error(404);
	return { db, bill };
}

/** 確かめる順：ログイン → 日本から → 締め出し → 登録から7日 → 法案が非表示でない（docs/spec/231.md の G） */
async function billGuard(event: RequestEvent, db: Db, bill: NonNullable<Bill>, now: number, checkAge: boolean, use: WriteUse) {
	const user = requireUser(event);
	const guard = await writeGuard(event, db, user, now, use);
	if (!guard.ok) return { failure: fail(guard.failure.status, guard.failure.data) };
	const wait = checkAge ? billWaitUntil(guard.actor.registeredAt, now) : null;
	if (wait !== null) return { failure: fail(403, { message: ja.bill.support.tooNew(wait) }) };
	const hidden = hiddenBillRefusal(bill);
	if (hidden) return { failure: hidden };
	return { actor: guard.actor };
}

export async function supportAction(event: RequestEvent) {
	const { db, bill } = await billOf(event);
	const form = await event.request.formData();
	const now = nowOf(event);
	const op = form.get('op');
	const checked = await billGuard(event, db, bill, now, op !== 'remove', op === 'remove' ? 'settle' : 'participate');
	if (checked.failure) return checked.failure;
	const rev = parseIssueId(String(form.get('rev') ?? ''));
	if ((op !== 'add' && op !== 'remove') || rev === null) return fail(400, { message: ja.bill.formInvalid });
	const result = await setBillSupport(db, checked.actor, bill.id, rev, op, now);
	if (result.ok) return { supported: op === 'add' };
	if ('refusal' in result) return fail(429, { message: refusalMessage(result.refusal) });
	if (result.reason === 'cosponsor' || result.reason === 'formerCosponsor') return fail(403, { message: ja.bill.cosponsor[result.reason] });
	return result.reason === 'author'
		? fail(403, { message: ja.bill.support.author })
		: fail(409, { message: result.reason === 'stale' ? (op === 'add' ? ja.bill.support.stale : ja.bill.support.staleRemove) : ja.bill.support.closed });
}

const COSPONSOR_OPS = ['request', 'cancel', 'accept', 'decline', 'leave', 'remove'] as const;
type CosponsorOp = (typeof COSPONSOR_OPS)[number];

/** 共同提出者の操作（docs/spec/76.md 決めたこと7）。相手は行の番号で指し、他人の内部IDをページに載せない */
export async function cosponsorAction(event: RequestEvent) {
	const { db, bill } = await billOf(event);
	const form = await event.request.formData();
	const now = nowOf(event);
	const op = String(form.get('op') ?? '');
	// 申し出だけが新しい参加。取り消し・承認・辞退・離脱・外すは、すでにある関係の後始末
	const checked = await billGuard(event, db, bill, now, op === 'request', op === 'request' ? 'participate' : 'settle');
	if (checked.failure) return checked.failure;
	if (!(COSPONSOR_OPS as readonly string[]).includes(op)) return fail(400, { message: ja.bill.formInvalid });
	const id = parseIssueId(String(form.get('id') ?? ''));
	const needsId = op === 'accept' || op === 'decline' || op === 'remove';
	const needsConfirm = op === 'leave' || op === 'remove';
	if ((needsId && id === null) || (needsConfirm && form.get('confirm') !== 'on')) return fail(400, { message: ja.bill.formInvalid });
	const refused = (reason: CosponsorRefused) =>
		fail(reason === 'forbidden' || reason === 'author' ? 403 : 409, { message: ja.bill.cosponsor.refused[reason] });
	const actor = checked.actor;
	switch (op as CosponsorOp) {
		case 'request': {
			const result = await requestCosponsor(db, actor, bill, now);
			if (result.ok) return { cosponsor: true };
			return 'refusal' in result ? fail(429, { message: refusalMessage(result.refusal) }) : refused(result.reason);
		}
		case 'cancel':
			return (await cancelCosponsorRequest(db, actor, bill)) ? { cosponsor: true } : refused('closed');
		case 'accept':
		case 'decline': {
			const result = await decideCosponsor(db as unknown as BatchDb, actor, bill, id as number, op as 'accept' | 'decline', now);
			return result.ok ? { cosponsor: true } : refused(result.reason);
		}
		case 'leave':
		case 'remove': {
			const result = await leaveCosponsor(db, actor, bill, op === 'remove' ? id : null, now);
			return result.ok ? { cosponsor: true } : refused(result.reason);
		}
	}
}

/** 撤回の同意と取り消し（docs/spec/76.md 決めたこと12） */
export async function withdrawAction(event: RequestEvent) {
	const { db, bill } = await billOf(event);
	const form = await event.request.formData();
	const now = nowOf(event);
	// 撤回の同意は、提出者と共同提出者の務め（議員になっても果たせるように）
	const checked = await billGuard(event, db, bill, now, false, 'settle');
	if (checked.failure) return checked.failure;
	const op = form.get('op');
	if ((op !== 'consent' && op !== 'cancel') || (op === 'consent' && form.get('confirm') !== 'on')) return fail(400, { message: ja.bill.formInvalid });
	if (op === 'cancel') {
		if (await cancelWithdraw(db, checked.actor, bill)) return { withdraw: true };
		return (await withdrawStateOf(db, bill, checked.actor.userId, now)).member ? fail(409, { message: ja.bill.withdraw.closed }) : fail(403, { message: ja.bill.withdraw.forbidden });
	}
	const result = await consentWithdraw(db as unknown as BatchDb, checked.actor, bill, now, sessionsAt(now).minutes);
	if (result.ok) return { withdraw: true };
	if (result.reason === 'hidden') return fail(403, { message: ja.bill.hidden.op });
	return result.reason === 'forbidden' ? fail(403, { message: ja.bill.withdraw.forbidden }) : fail(409, { message: ja.bill.withdraw.closed });
}

/** 統合案の操作（docs/spec/76.md 決めたこと13）。どの法案かは URL の番号で決まる */
export async function mergeAction(event: RequestEvent) {
	const { db, bill } = await billOf(event);
	const form = await event.request.formData();
	const now = nowOf(event);
	const op = form.get('op');
	const checked = await billGuard(event, db, bill, now, op === 'create', op === 'create' ? 'participate' : 'settle');
	if (checked.failure) return checked.failure;
	const refused = (reason: 'forbidden' | 'closed' | 'stale' | 'full') => fail(reason === 'forbidden' ? 403 : 409, { message: ja.bill.merge.refused[reason] });
	if (op === 'create') {
		const withId = parseIssueId(String(form.get('with') ?? ''));
		if (withId === null) return fail(400, { message: ja.bill.formInvalid });
		const result = await createMerge(db, checked.actor, bill, withId, now, sessionsAt(now).minutes);
		if (!result.ok) return 'refusal' in result ? fail(429, { message: refusalMessage(result.refusal) }) : refused(result.reason);
		redirect(303, `/houan/${result.id}`);
	}
	// 元の法案のどれかが隠れているあいだも断る（docs/spec/231.md の G）
	if ((op === 'consent' || op === 'revoke' || op === 'cancel') && (await mergeHidden(db, bill.id))) return fail(403, { message: ja.bill.hidden.op });
	if (op === 'consent') {
		const rev = parseIssueId(String(form.get('rev') ?? ''));
		if (rev === null || form.get('confirm') !== 'on') return fail(400, { message: ja.bill.formInvalid });
		const result = await consentMerge(db as unknown as BatchDb, checked.actor, bill, rev, now);
		return result.ok ? { merge: true } : refused(result.reason);
	}
	if (op === 'revoke') return (await revokeMerge(db, checked.actor, bill)) ? { merge: true } : refused('closed');
	if (op === 'cancel') return (await cancelMerge(db as unknown as BatchDb, checked.actor, bill)) ? { merge: true } : bill.userId !== checked.actor.userId ? refused('forbidden') : refused('closed');
	return fail(400, { message: ja.bill.formInvalid });
}

/** 出し直し（docs/spec/75.md 決めたこと4）。作れたら新しい下書きへ、すでに出し直した法案があればそこへ移る */
export async function resubmitAction(event: RequestEvent) {
	const { db, bill } = await billOf(event);
	const now = nowOf(event);
	const checked = await billGuard(event, db, bill, now, true, 'participate');
	if (checked.failure) return checked.failure;
	if (bill.userId !== checked.actor.userId) return fail(403, { message: ja.bill.resubmit.notAuthor });
	// 受け付けが最初の読み手でも、結果を確定して修正案を当てたあとの中身を複製する
	const view = await billStageNow(db as unknown as BatchDb, bill, now, sessionsAt(now).minutes);
	const { can } = await resubmitStateOf(db, view.bill, view.stage);
	if (!can) return fail(409, { message: ja.bill.resubmit.closed });
	const result = await resubmitBill(db, checked.actor, view.bill, now);
	if (!result.ok && 'reason' in result) return fail(403, { message: ja.bill.hidden.op });
	if (!result.ok) return fail(429, { message: refusalMessage(result.refusal) });
	redirect(303, `/houan/${result.id}`);
}

/**
 * 法案の通報（docs/spec/231.md の D）。法案の番号と存在 → ログイン → 国 → 締め出し → 入力 → 自分のもの → 状態 → 2回目 → 上限 → 保存。
 * 登録からの日数と Turnstile は使わない（ほかの通報と同じ）
 */
export async function reportBillAction(event: RequestEvent) {
	const { db, bill } = await billOf(event);
	const user = event.locals.user;
	if (!user) redirect(303, `/login?next=${encodeURIComponent(`/houan/${bill.id}`)}`);
	const form = await event.request.formData();
	const now = nowOf(event);
	const field = (name: string) => (form.has(name) ? String(form.get(name)) : null);
	const guard = await writeGuard(event, db, user, now, 'report');
	if (!guard.ok) return fail(guard.failure.status, { ...guard.failure.data, reportBill: true as const });
	const checked = validateNamedReport({ reason: field('reason'), note: field('note') });
	if (!checked.ok) error(400);
	const result = await reportBill(db, guard.actor, bill.id, checked.value, now, sessionsAt(now).minutes);
	if (!result.ok) {
		if (result.reason === 'missing') error(404);
		if (result.reason === 'own') error(400);
		if (result.reason === 'hidden') return fail(403, { message: ja.bill.hidden.op, reportBill: true as const });
		return fail(429, { message: refusalMessage(result.refusal), reportBill: true as const });
	}
	return { reportMessage: result.already ? ja.post.reportAlready : ja.post.reportDone, reportBill: true as const };
}

export async function proposeAction(event: RequestEvent) {
	const { db, bill } = await billOf(event);
	const form = await event.request.formData();
	const now = nowOf(event);
	const checked = await billGuard(event, db, bill, now, true, 'participate');
	if (checked.failure) return checked.failure;
	// 読んだ版（docs/spec/76.md 決めたこと9）。編集する人が複数なので、提出者が読んでいない版を発議しない
	const rev = parseIssueId(String(form.get('rev') ?? ''));
	if (rev === null) return fail(400, { message: ja.bill.formInvalid });
	const { session, previous, minutes } = sessionsAt(now);
	// 可決しても必ず要調整か廃案になる下書きは断る（docs/spec/72.md の E と B4）
	if (bill.status === 'draft' && bill.userId === checked.actor.userId) {
		if (bill.rev !== rev) return fail(409, { message: ja.bill.staleRead });
		const block = await proposeBlock(db, bill);
		if (block) return fail(409, { message: ja.ifLaw.proposeBlocked[block] });
		const mergeRefused = await mergeBlock(db, bill, now, minutes);
		if (mergeRefused) return fail(409, { message: ja.bill.merge[mergeRefused] });
	}
	const required = proposalRequirement(await sessionParticipants(db, WHOLE_COMMITTEE, session, previous, now));
	const result = await proposeBill(db, checked.actor, bill.id, rev, required, now, minutes);
	if (result.ok) return { proposed: true };
	if (result.reason === 'stale') return fail(409, { message: ja.bill.staleRead });
	if (result.reason === 'merge' || result.reason === 'mergeClosed') return fail(409, { message: ja.bill.merge[result.reason] });
	return result.reason === 'notAuthor'
		? fail(403, { message: ja.bill.support.notAuthor })
		: fail(409, { message: result.reason === 'short' ? ja.bill.support.short : ja.bill.support.closed });
}
