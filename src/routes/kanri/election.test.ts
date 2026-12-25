// Issue #318：選挙の操作も、運営の画面のほかの操作と同じく、国を確かめてから受ける
import { beforeEach, expect, test, vi } from 'vitest';
import { d1Of } from '#lib/db/memory.ts';
import { NOW, world } from '#lib/db/staff-world.ts';

const held = vi.hoisted(() => {
	const env: Record<string, unknown> = {};
	// cloudflare:workers の env は、手元ではアダプターがここから読む
	(globalThis as Record<string, unknown>).__sveltekit_cloudflare_platform = { env };
	return { env };
});
const { actions } = await import('./+page.server');

let w: ReturnType<typeof world>;
beforeEach(() => {
	w = world();
	Object.assign(held.env, { DB: d1Of(w.sqlite), TEST_LOGIN: '1' });
});

const send = (action: 'electionAdd' | 'electionRemove' | 'electionCandidate', form: Record<string, string>, country: string) => {
	const url = new URL(`http://localhost/kanri?/${action}`);
	const request = new Request(url, { method: 'POST', body: new URLSearchParams(form), headers: { 'x-test-now': new Date(NOW).toISOString(), 'x-test-country': country } });
	return actions[action]({ url, request, locals: { user: { id: 'op' } } } as never);
};
const elections = () => w.sqlite.prepare('SELECT count(*) AS n FROM elections').get()!.n;

test('日本の外からは、選挙の登録も取り消しも立候補の印も断り、何も書かない', async () => {
	const form = { name: '選挙', notice: '2050-06-01', vote: '2050-06-10' };
	expect(await send('electionAdd', form, 'US')).toMatchObject({ status: 403, data: { election: true } });
	expect(elections()).toBe(0);
	expect(await send('electionAdd', form, 'JP')).toEqual({ election: true, done: true });
	const election = String(w.sqlite.prepare('SELECT id FROM elections').get()!.id);
	expect(await send('electionCandidate', { election, target: 'writer' }, 'US')).toMatchObject({ status: 403, data: { election: true } });
	expect(await send('electionRemove', { election }, 'US')).toMatchObject({ status: 403, data: { election: true } });
	expect(elections()).toBe(1);
	expect(await send('electionRemove', { election }, 'JP')).toEqual({ election: true, done: true });
	expect(elections()).toBe(0);
});
