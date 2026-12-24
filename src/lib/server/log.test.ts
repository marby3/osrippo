// Issue #203：記録に、利用者の書いた文、内部の番号、票を残さない（設計書 docs/spec/203.md の4）
import { afterEach, expect, test, vi } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { failureOf, guardConsole, logFailure, logLibrary, showOriginals } from './log';

afterEach(() => void vi.restoreAllMocks());
const failed = (cause: string) => new DrizzleQueryError('insert into "votes" ("user_id", "choice") values (?, ?)', ['himitsu-user', 'himitsu-yes'], new Error(cause));

test('DB の失敗は、どの表の何の操作で、どの決まりに当たったかだけを残し、値を残さない', () => {
	const text = failureOf(failed('D1_ERROR: UNIQUE constraint failed: votes.user_id, votes.bill_id: SQLITE_CONSTRAINT'));
	expect(text).toContain('insert into votes');
	expect(text).toContain('UNIQUE constraint failed: votes.user_id, votes.bill_id');
	expect(failureOf(failed('D1_ERROR: fts5: syntax error near "himitsu": SQLITE_ERROR'))).toContain('SQLITE_ERROR');
	for (const e of [failed('fts5: syntax error near "himitsu"'), new TypeError('himitsu'), new AggregateError([failed('himitsu'), new Error('himitsu')], 'himitsu'), 'himitsu', { message: 'himitsu' }, null, undefined]) {
		expect(failureOf(e)).not.toContain('himitsu');
		expect(failureOf(e)).not.toBe('');
	}
	expect(failureOf(new AggregateError([new RangeError('x'), failed('x')]))).toMatch(/RangeError.*insert into votes/);
	const loop = new Error('himitsu');
	loop.cause = loop;
	expect(failureOf(loop)).toContain('Error');
});

test('記録には、書いた場所（スタック）を足すが、文は入れない', () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	logFailure('試し', new Error('himitsu\n    at himitsu (himitsu.ts:1:1)'));
	logFailure('試し', failed('himitsu'));
	const shown = log.mock.calls.flat().map(String).join('\n');
	expect(shown).toContain('試し');
	expect(shown).toContain('log.test.ts');
	expect(shown).not.toContain('himitsu');
});

test('値を含まない、決まった形の失敗の文は残す', () => {
	const cases: [string, string][] = [
		['D1_ERROR: no such table: verified_speakers: SQLITE_ERROR', 'no such table: verified_speakers'],
		['D1_ERROR: no such column: votes.himo: SQLITE_ERROR', 'no such column: votes.himo'],
		['D1_ERROR: too many SQL variables at offset 12: SQLITE_ERROR', 'too many SQL variables'],
		['D1_ERROR: D1 DB is overloaded. Requests queued for too long.', 'D1 DB is overloaded'],
		['D1_ERROR: Network connection lost.', 'Network connection lost']
	];
	for (const [message, kept] of cases) expect(failureOf(failed(message))).toContain(kept);
	expect(failureOf(failed('no such column: "himitsu"'))).not.toContain('himitsu');
});

test('手元の pnpm dev だけ、もとの失敗も出す', () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const e = failed('himitsu');
	logFailure('試し', e);
	expect(log.mock.calls.flat()).not.toContain(e);
	showOriginals(true);
	try {
		logFailure('試し', e);
	} finally {
		showOriginals(false);
	}
	expect(log.mock.calls.flat()).toContain(e);
});

test('手元の pnpm dev では、失敗の物がない Better Auth の記録も、もとのまま出す', () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const detail = { providerId: 'himitsu' };
	logLibrary('error', 'OAuth provider not found: himitsu', detail);
	expect(JSON.stringify(log.mock.calls)).not.toContain('himitsu');
	showOriginals(true);
	try {
		logLibrary('error', 'OAuth provider not found: himitsu', detail);
	} finally {
		showOriginals(false);
	}
	expect(log.mock.calls.at(-1)).toEqual(['OAuth provider not found: himitsu', detail]);
});

test('ライブラリが自分で console に書く失敗も、値を落とす。2回かぶせても同じ', () => {
	const shown: unknown[][] = [];
	const target = Object.fromEntries(['error', 'warn', 'log', 'info', 'debug'].map((k) => [k, (...a: unknown[]) => void shown.push(a)])) as unknown as Console;
	guardConsole(target);
	guardConsole(target);
	target.error('# SERVER_ERROR: ', failed('himitsu'));
	target.warn(String(failed('himitsu')), { token: 'himitsu' }, ['himitsu']);
	target.log('ふつうの文', 3);
	expect(shown).toHaveLength(3);
	expect(shown.flat().map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join('\n')).not.toContain('himitsu');
	expect(String(shown[0])).toContain('insert into votes');
	expect(shown[2]).toEqual(['ふつうの文', 3]);
});

test('SvelteKit の思わぬ失敗の記録も、値を落とす', async () => {
	const { handleError } = await import('../../hooks.server');
	// テストは開発の設定で動くので、hooks がもとの失敗も出す形にしている。本番と同じ形に戻す
	showOriginals(false);
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const event = { request: new Request('https://example.com/houan/1?himitsu=1', { method: 'POST' }), route: { id: '/houan/[id]' }, url: new URL('https://example.com/houan/1?himitsu=1') };
	expect(JSON.stringify(handleError({ kind: 'unknown', error: failed('himitsu'), event } as never))).not.toContain('himitsu');
	expect(log).toHaveBeenCalledTimes(1);
	const shown = log.mock.calls.flat().map(String).join('\n');
	expect(shown).toContain('POST /houan/[id]');
	expect(shown).not.toContain('himitsu');
	// 404 などは記録しない
	handleError({ kind: 'app', error: { status: 404, message: 'x' }, event } as never);
	expect(log).toHaveBeenCalledTimes(1);
}, 30_000);
