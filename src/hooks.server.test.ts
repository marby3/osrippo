// Issue #329 基準4：送られた本文の大きさの上限（設計書 docs/spec/329.md の6〜8）。上限いっぱいの法案は e2e/ookisa.spec.ts
import { describe, expect, test, vi } from 'vitest';
import { ja } from '#lib/copy/ja.ts';

vi.hoisted(() => {
	(globalThis as Record<string, unknown>).__sveltekit_cloudflare_platform = { env: {} };
});
const { handle } = await import('./hooks.server');

const MIB = 1024 * 1024;
const WRITE = '/houan/kaku';
const EDIT = '/houan/[id]/kaku';

/** 送った結果：通ったら 'ok'。本文を読んだら落ちる */
async function send(route: string | null, headers: Record<string, string>, { method = 'POST', body = true } = {}) {
	const untouched = new ReadableStream({ pull: () => Promise.reject(new Error('本文を読んだ')) }, { highWaterMark: 0 });
	const request = new Request('http://localhost/x', { method, headers, ...(body && { body: untouched, duplex: 'half' }) } as RequestInit);
	const event = { request, url: new URL(request.url), route: { id: route }, locals: {}, cookies: { get: () => undefined } };
	try {
		const res = await handle({ event, resolve: async () => new Response('ok') } as never);
		return res.status === 200 ? await res.text() : res;
	} catch (e) {
		return e as { status: number; body: { message: string } };
	}
}
const length = (n: number | string) => ({ 'content-length': String(n) });

describe('基準4：上限', () => {
	test.each([
		['法案を書く', WRITE, 8 * MIB],
		['法案を直す', EDIT, 8 * MIB],
		['修正案を書く', '/houan/[id]/(page)/shusei/kaku', MIB],
		['お問い合わせ', '/toiawase', MIB],
		['道のない所', null, MIB]
	])('%s：上限ちょうどは通し、1バイトでも超えたら本文を読まずに 413', async (_, route, max) => {
		expect(await send(route, length(max))).toBe('ok');
		expect(await send(route, length(max + 1))).toMatchObject({ status: 413, body: { message: ja.guard.tooLarge } });
	});

	test('本文があるのに content-length がないか、数でなければ 411', async () => {
		expect(await send(WRITE, {})).toMatchObject({ status: 411, body: { message: ja.guard.lengthRequired } });
		for (const bad of ['', '-1', '1e3', '12, 12']) expect(await send(WRITE, length(bad)), bad).toMatchObject({ status: 411 });
	});

	test('本文のない要求は、content-length がなくても通す', async () => {
		expect(await send('/', {}, { method: 'GET', body: false })).toBe('ok');
		expect(await send('/logout', {}, { body: false })).toBe('ok');
	});

	test('use:enhance の送信には、書いた文が消えないように、アクションの失敗の形で返す', async () => {
		const res = (await send('/toiawase', { ...length(MIB + 1), 'x-sveltekit-action': 'true' })) as Response;
		expect(res.status).toBe(413);
		expect(await res.json()).toEqual({ type: 'failure', status: 413, data: JSON.stringify([{ refused: 1 }, ja.guard.tooLarge]) });
	});
});
