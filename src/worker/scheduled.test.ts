// Issue #203：会期の終わりの処理（Cron）が失敗したら、運営へメールで知らせる（設計書 docs/spec/203.md の14）
import { afterEach, expect, test, vi } from 'vitest';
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
