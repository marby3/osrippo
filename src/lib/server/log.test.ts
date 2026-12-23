// Issue #203：記録に、利用者の書いた文、内部の番号、票を残さない（設計書 docs/spec/203.md の4）
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { failureOf, logFailure } from './log';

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

test('Worker で動くコードは、失敗をそのまま console に渡さない', () => {
	const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
	// 自宅サーバーで流す取り込みと、手元で流す道具は、Cloudflare の記録に残らない
	const outside = ['src/lib/server/log.ts', 'src/lib/server/law-sync.ts', 'src/lib/server/readable-sync.ts', 'src/lib/deploy/out.ts'];
	const raw = walk('src').filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !outside.includes(f) && /console\.(error|warn|log|info)\([^)\n]*\b(e|err|error)\)/.test(readFileSync(f, 'utf8')));
	expect(raw).toEqual([]);
	expect(readFileSync('src/hooks.server.ts', 'utf8')).toMatch(/export const handleError/);
});
