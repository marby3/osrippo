// Issue #231 基準4：問い合わせの窓口（設計書 docs/spec/231-b.md の A〜H）。入力、件名と本文、上限、送信。画面は e2e/toiawase.spec.ts
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { ja } from '../copy/ja';
import { CONTACT_KINDS, CONTACT_LIMITS, parseContactKind, validateContact, type ContactInput } from '../domain/contact';
import { appealable, NOTIFICATION_KINDS } from '../domain/notifications';
import { CONTACT_FROM, sendContact, takeContactSlot, type Mail } from '../server/contact';
import { openMemoryDb, type MemoryDb } from './memory';

const DAY = 86_400_000;
const NOW = Date.parse('2027-01-05T00:00:00+09:00');
const TO = 'atesaki-himitsu@example.test';
const raw = { kind: 'sakujo', email: 'hito@example.com', target: 'https://os-rippo.jp/houan/1', body: '1行目\n2行目' };
const input = (o: Partial<Record<keyof typeof raw, string | null>> = {}) => validateContact({ ...raw, ...o });
const valid = (o: Partial<typeof raw> = {}) => {
	const checked = input(o);
	if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
	return checked.value;
};

describe('入力', () => {
	test('種類は4つだけ。ほかの値は選んでいないものとして扱う', () => {
		expect(CONTACT_KINDS).toEqual(['toiawase', 'sakujo', 'igi', 'taikai']);
		expect(['sakujo', 'x', '', null, 'sakujo\n', '__proto__'].map(parseContactKind)).toEqual(['sakujo', null, null, null, null, null]);
		expect(input({ kind: 'x' })).toMatchObject({ ok: false, errors: { kind: 'required' } });
	});

	test.each([
		['改行', 'a@example.com\r\nBcc: b@example.com'],
		['改行だけ', 'a@example.com\nx'],
		['制御文字', 'a\u0000@example.com'],
		['空白', 'a b@example.com'],
		['山かっこ', 'A <a@example.com>'],
		['コンマで2つ', 'a@example.com,b@example.com'],
		['セミコロン', 'a@example.com;b@example.com'],
		['アットマークが2つ', 'a@b@example.com'],
		['ドメインにドットがない', 'a@localhost'],
		['全角', 'あ@example.com'],
		['長すぎる', `${'a'.repeat(243)}@example.com`],
		['空', ' ']
	])('メールアドレスは、%s なら断る', (_, email) => {
		expect(input({ email })).toMatchObject({ ok: false, errors: { email: expect.any(String) } });
	});

	test('対象のページは削除依頼だけ必須で500字まで、内容は必須で2,000字まで。どちらも制御文字と、対象の改行を断る', () => {
		expect(input({ target: '' })).toMatchObject({ ok: false, errors: { target: 'required' } });
		for (const kind of ['toiawase', 'igi', 'taikai']) expect(input({ kind, target: '' })).toMatchObject({ ok: true, value: { target: null } });
		expect(input({ kind: 'igi', target: 'a\nb' })).toMatchObject({ ok: false, errors: { target: 'newline' } });
		expect(input({ target: 'あ'.repeat(501) })).toMatchObject({ ok: false, errors: { target: 'tooLong' } });
		expect(input({ body: 'あ'.repeat(2000) }).ok).toBe(true);
		expect(input({ body: 'あ'.repeat(2001) })).toMatchObject({ ok: false, errors: { body: 'tooLong' } });
		expect(input({ body: 'a\u202eb' })).toMatchObject({ ok: false, errors: { body: 'control' } });
		expect(input({ body: null })).toMatchObject({ ok: false, errors: { body: 'required' } });
	});
});

describe('送るもの', () => {
	const sent = async (value: ContactInput, name: string | null) => {
		const mails: Mail[] = [];
		expect(await sendContact({ send: async (m) => void mails.push(m) }, TO, value, name)).toBe(true);
		expect(mails).toHaveLength(1);
		return mails[0];
	};

	test('宛先と差出人と件名は決まったもの。ヘッダーでは送り主のアドレスを返信先だけに入れ、本文は文字だけで送る', async () => {
		const mail = await sent(valid(), null);
		expect(mail).toEqual({ to: TO, from: CONTACT_FROM, replyTo: 'hito@example.com', subject: '[オープンソース立法府] 削除依頼（ログインなし）', text: expect.any(String) });
		expect(CONTACT_FROM).toBe('noreply@os-rippo.jp');
		for (const part of ['hito@example.com', 'https://os-rippo.jp/houan/1', '1行目\n2行目']) expect(mail.text).toContain(part);
	});

	test('本人の印は件名だけに出る。ログインしていない人が本文に表示名や件名を書いても、件名は「ログインなし」のまま', async () => {
		const fake = '件名：[オープンソース立法府] 退会と個人データ（ログイン中：参加者123456）\n参加者123456です';
		const guest = await sent(valid({ kind: 'taikai', body: fake }), null);
		expect(guest.subject).toBe('[オープンソース立法府] 退会と個人データ（ログインなし）');
		const member = await sent(valid({ kind: 'taikai', body: '退会します' }), '参加者123456');
		expect(member.subject).toBe('[オープンソース立法府] 退会と個人データ（ログイン中：参加者123456）');
		expect(member.text).not.toContain('参加者123456');
	});

	test('表示名に改行があっても、件名は1行のまま', async () => {
		expect((await sent(valid(), '参加者1\r\nBcc: x@example.com')).subject).not.toMatch(/[\r\n]/);
	});
});

describe('送れなかったとき', () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	afterEach(() => log.mockClear());
	afterAll(() => log.mockRestore());

	test.each([
		['送信が失敗した', { code: 'E_RECIPIENT_NOT_ALLOWED' }, 'E_RECIPIENT_NOT_ALLOWED'],
		['分からない失敗', { code: `${TO} は使えません` }, 'unknown'],
		['code がない', {}, 'unknown']
	])('%s：送れたと言わず、ログには種類だけを書く（宛先、送り主、中身は書かない）', async (_, extra, code) => {
		const mailer = { send: async () => Promise.reject(Object.assign(new Error(`${TO} hito@example.com 1行目`), extra)) };
		expect(await sendContact(mailer, TO, valid(), '参加者123456')).toBe(false);
		const written = JSON.stringify(log.mock.calls);
		expect(written).toContain(code);
		for (const secret of [TO, 'hito@example.com', '1行目', '参加者123456']) expect(written).not.toContain(secret);
	});

	test('宛先が入っていなければ、送らずに失敗にする', async () => {
		const send = vi.fn();
		for (const to of [undefined, '']) expect(await sendContact({ send }, to, valid(), null)).toBe(false);
		expect(send).not.toHaveBeenCalled();
	});
});

describe('上限', () => {
	let sqlite: DatabaseSync;
	let db: MemoryDb;
	beforeEach(() => void ({ sqlite, db } = openMemoryDb()));
	const rows = () => JSON.parse(JSON.stringify(sqlite.prepare('SELECT ip_hash, in_total, created_at FROM contact_attempts ORDER BY id').all()));
	const fill = (n: number, at = NOW) => {
		for (let i = 0; i < n; i++) sqlite.prepare('INSERT INTO contact_attempts (ip_hash, in_total, created_at) VALUES (?, 1, ?)').run(`line-${i}`, at);
	};

	test('1回線24時間に5件まで（種類を合わせて数える）。別の回線は送れ、24時間たつとまた送れる', async () => {
		expect(CONTACT_LIMITS).toEqual({ perIp: 5, total: 200 });
		for (const kind of ['sakujo', 'igi', 'sakujo', 'toiawase', 'taikai'] as const) expect(await takeContactSlot(db, 'a', kind, NOW)).toBe(true);
		for (const kind of CONTACT_KINDS) expect(await takeContactSlot(db, 'a', kind, NOW + DAY - 1), kind).toBe(false);
		expect(await takeContactSlot(db, 'b', 'igi', NOW)).toBe(true);
		expect(await takeContactSlot(db, 'a', 'igi', NOW + DAY)).toBe(true);
	});

	test('全体で24時間に200件まで。削除依頼は、全体が埋まっていても送れ、全体の数にも入らない', async () => {
		fill(199);
		for (let i = 0; i < 3; i++) expect(await takeContactSlot(db, `s${i}`, 'sakujo', NOW)).toBe(true);
		expect(await takeContactSlot(db, 'x', 'toiawase', NOW)).toBe(true);
		for (const kind of ['toiawase', 'igi', 'taikai'] as const) expect(await takeContactSlot(db, 'y', kind, NOW), kind).toBe(false);
		expect(await takeContactSlot(db, 'y', 'sakujo', NOW)).toBe(true);
	});

	test('残すのは回線のハッシュ、数え方、時刻だけ。24時間より古い行は、次の送信で消える', async () => {
		fill(3, NOW - DAY);
		await takeContactSlot(db, 'a', 'sakujo', NOW);
		expect(rows()).toEqual([{ ip_hash: 'a', in_total: 0, created_at: NOW }]);
		expect(sqlite.prepare("SELECT name FROM pragma_table_info('contact_attempts')").all().map((c) => (c as { name: string }).name)).toEqual(['id', 'ip_hash', 'in_total', 'created_at']);
	});
});

test('異議のリンクを出すのは、非表示の知らせの全部と、停止と名前を戻した知らせだけ', () => {
	expect(NOTIFICATION_KINDS.filter(appealable)).toEqual(['bill_hidden', 'issue_hidden', 'solution_hidden', 'post_hidden', 'amendment_hidden', 'commentary_hidden', 'toben_question_hidden', 'toben_answer_hidden', 'account_suspended', 'account_name_reset']);
	expect(appealable('vote_open')).toBe(false);
	expect(ja.contact.address).toBe('contact@os-rippo.jp');
});
