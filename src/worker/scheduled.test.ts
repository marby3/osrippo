// Issue #203：会期の終わりの処理（Cron）が失敗したら、運営へメールで知らせる（設計書 docs/spec/203.md の14）
import { afterEach, describe, expect, test, vi } from 'vitest';
import { scheduled } from './scheduled';

afterEach(() => void vi.restoreAllMocks());
const at = { scheduledTime: Date.parse('2027-02-01T00:01:00+09:00') } as ScheduledController;
type Mail = { to: string; from: string; subject: string; text: string };
const envOf = (sent: Mail[], send = async (m: Mail) => void sent.push(m)) =>
	({
		// 文にも、渡した値にも、秘密が入った失敗
		DB: { prepare: () => ({ bind: () => ({ raw: () => Promise.reject(new Error('himitsu')), all: () => Promise.reject(new Error('himitsu')) }) }) },
		CONTACT_EMAIL: { send },
		CONTACT_TO: 'atesaki@example.test'
	}) as unknown as Env;

test('失敗したら1通送り、Cron も失敗として残す。メールにも記録にも、日付と会期と失敗の種類だけを書く', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const sent: Mail[] = [];
	const thrown = await scheduled(at, envOf(sent)).then(() => null, (e: Error) => e);
	expect(thrown).toBeInstanceOf(Error);
	expect(sent).toHaveLength(1);
	expect(sent[0]).toMatchObject({ to: 'atesaki@example.test', from: 'noreply@os-rippo.jp' });
	expect(sent[0].text).toMatch(/実行した時点の1つ前の会期：2027-01/);
	expect(sent[0].text).toContain('2027年2月1日');
	expect(sent[0].text).toContain('DrizzleQueryError');
	const all = [JSON.stringify(sent), String(thrown!.stack), String(thrown!.cause), ...log.mock.calls.flat().map(String)].join('\n');
	expect(all).not.toContain('himitsu');
	expect(log.mock.calls.flat().map(String).join('\n')).not.toContain('atesaki');
});

test('メールも送れないとき、宛先がないときも、Cron は元の失敗で終わる', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const refuse = envOf([], async () => Promise.reject(new Error('atesaki')));
	const nowhere = { ...envOf([]), CONTACT_TO: undefined } as unknown as Env;
	for (const env of [refuse, nowhere]) await expect(scheduled(at, env)).rejects.toThrow(/会期の終わりの処理/);
	// 問い合わせの失敗と見分けられる
	const shown = log.mock.calls.flat().map(String);
	expect(shown.filter((l) => l.startsWith('cron:'))).toHaveLength(2);
	expect(shown.filter((l) => l.startsWith('contact:'))).toEqual([]);
});

// Issue #290：90日たった前の名前を、毎日の処理で消す（設計書 docs/spec/290.md の J）
describe('前の名前を消す処理と、会期の終わりの処理は、どちらが失敗しても、もう一方が動く', () => {
	/** 1つの文だけを失敗させる D1 */
	const failing = (bad: RegExp, seen: string[]) => {
		const statement = (sql: string) => {
			const answer = async () => {
				seen.push(sql);
				if (bad.test(sql)) throw new Error('himitsu');
				return { results: [], success: true, meta: {} };
			};
			const s = { bind: () => s, run: answer, all: answer, raw: async () => (await answer()).results, first: async () => null };
			return s;
		};
		return { DB: { prepare: statement, batch: async (list: { all: () => Promise<unknown> }[]) => Promise.all(list.map((s) => s.all())) }, CONTACT_EMAIL: { send: async () => {} }, CONTACT_TO: 'atesaki@example.com' } as unknown as Env;
	};
	const PURGE = /delete from "user_name_logs"/i;

	test('消す処理が失敗しても、会期の終わりの処理は動き、記録には種類だけを書く', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const seen: string[] = [];
		await scheduled(at, failing(PURGE, seen)).catch(() => null);
		expect(seen.some((s) => PURGE.test(s))).toBe(true);
		expect(seen.some((s) => !PURGE.test(s))).toBe(true);
		expect(log.mock.calls.flat().map(String).join('\n')).toContain('前の名前を消せませんでした');
		expect(log.mock.calls.flat().map(String).join('\n')).not.toContain('himitsu');
	});

	test('会期の終わりの処理が失敗しても、前の名前は消す', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const seen: string[] = [];
		await expect(scheduled(at, failing(/^select/i, seen))).rejects.toThrow(/会期の終わりの処理/);
		expect(seen.some((s) => PURGE.test(s))).toBe(true);
	});
});
