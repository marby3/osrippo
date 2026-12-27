// Issue #318・#321：締切の判定に使う時刻は、送られた中身を受け取り終えてから取る
import { beforeEach, expect, test, vi } from 'vitest';
import { d1Of } from '#lib/db/memory.ts';
import { NOW, world } from '#lib/db/staff-world.ts';

const held = vi.hoisted(() => {
	const env: Record<string, unknown> = {};
	// cloudflare:workers の env は、手元ではアダプターがここから読む
	(globalThis as Record<string, unknown>).__sveltekit_cloudflare_platform = { env };
	return { env };
});
const amendment = await import('./amendment-actions');
const bill = await import('./bill-actions');
const { actions: saiketsu } = await import('../../routes/saiketsu/[id]/+page.server');
const { actions: iinkai } = await import('../../routes/iinkai/+page.server');

let w: ReturnType<typeof world>;
beforeEach(() => {
	w = world();
	Object.assign(held.env, { DB: d1Of(w.sqlite), TEST_LOGIN: '1' });
});

const user = { id: 'writer', createdAt: new Date(0) };
const ACTIONS: Record<string, (event: never) => unknown> = {
	amendmentPostAction: amendment.amendmentPostAction,
	acceptAction: amendment.acceptAction,
	amendmentSupportAction: amendment.amendmentSupportAction,
	reportAmendmentAction: amendment.reportAmendmentAction,
	amendmentVoteAction: amendment.amendmentVoteAction,
	vote: saiketsu.vote as never,
	submitBill: (event) => bill.submitBill(event, user, null),
	supportAction: bill.supportAction,
	cosponsorAction: bill.cosponsorAction,
	withdrawAction: bill.withdrawAction,
	mergeAction: bill.mergeAction,
	reportBillAction: bill.reportBillAction,
	proposeAction: bill.proposeAction,
	stand: iinkai.stand as never,
	withdrawCandidacy: iinkai.withdraw as never,
	voteChair: iinkai.vote as never,
	recall: iinkai.recall as never,
	cancelRecall: iinkai.cancelRecall as never
};

test.each(Object.keys(ACTIONS))('%s', async (name) => {
	const id = w.make.bill('visible', null);
	w.insert('bill_laws', { bill_id: id, rev: 1, seq: 0, action: 'enact', new_title: '新しい法律' });
	w.insert('bill_changes', { bill_id: id, rev: 1, law_seq: 0, num: '1', op: 'add', caption: '', body: '[{"num":"1","text":"本文","items":[]}]' });
	const steps: string[] = [];
	const headers = { get: (key: string) => (key === 'x-test-now' ? (steps.push('時刻'), new Date(NOW).toISOString()) : null) };
	// 中身を読む所まで来たら止める。それより前に時刻を取っていれば steps に残る
	const formData = async () => {
		steps.push('中身');
		throw new Error('ここまで');
	};
	const event = { url: new URL(`http://localhost/houan/${id}`), params: { id: String(id) }, locals: { user }, request: { headers, formData } };
	await expect((async () => ACTIONS[name](event as never))()).rejects.toThrow('ここまで');
	expect(steps).toEqual(['中身']);
});
