// Issue #290：名前を変える・戻す・消す（設計書 docs/spec/290.md の H〜R）。名前の決まりは src/lib/domain/names.test.ts、画面は e2e/namae.spec.ts
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { appealable } from '../domain/notifications';
import { countsTowardHide, validateNamedReport, validateSolutionReport } from '../domain/reports';
import { electionOf } from '../domain/chairs';
import { sessionAt } from '../domain/session';
import { WITHDRAWN_EMAIL } from '../domain/auth';
import { reportBill, reportedBills } from '../server/bill-moderation';
import { electionPage } from '../server/chairs';
import { changeName, nameStateOf, nameTaken, purgeOldNames } from '../server/names';
import { nameResetCounts, namesAt, resetName } from '../server/name-staff';
import { notificationPage } from '../server/notification-page';
import { grantVerification } from '../server/verifications';
import { openMemoryDb, type MemoryDb } from './memory';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const S = sessionAt(Date.parse('2050-05-10T00:00:00+09:00'), null);
const NOW = S.voteAt + HOUR;
const OP = { userId: 'op', role: 'operator' as const };

let sqlite: DatabaseSync;
let db: MemoryDb;
const run = (sql: string, ...p: (string | number | null)[]) => Number(sqlite.prepare(sql).run(...p).lastInsertRowid);
const all = (sql: string, ...p: (string | number)[]) => JSON.parse(JSON.stringify(sqlite.prepare(sql).all(...p)));
const nameOf = (id: string) => all('SELECT name FROM user WHERE id = ?', id)[0].name;
const logs = () => all('SELECT user_id AS u, name, reset FROM user_name_logs ORDER BY id');
const addUser = (id: string, name: string, role: string | null = null) => run('INSERT INTO user (id, name, email, role, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)', id, name, `google-${id}@users.invalid`, role);
const addBill = (userId: string) => run("INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, title, affected, side_effects, proposed_rev, proposed_at, created_at, updated_at) VALUES (?, 1, 'amend', 'proposed', 1, 2, '法案', 'a', 's', 1, ?, 1, 1)", userId, S.startsAt);

beforeEach(() => {
	({ sqlite, db } = openMemoryDb());
	addUser('a', '参加者100001');
	addUser('b', '参加者100002');
	addUser('op', '参加者900000', 'operator');
});

describe('変える（基準1・5・6）', () => {
	test('最初の1回はいつでも変えられ、次は30日あと。前の名前だけが記録に残る', async () => {
		expect(await changeName(db, 'a', 'さくら', NOW)).toEqual({ ok: true });
		expect(nameOf('a')).toBe('さくら');
		expect(await nameStateOf(db, 'a', NOW)).toEqual({ custom: true, nextAt: NOW + 30 * DAY, reset: null });
		expect(await changeName(db, 'a', 'もみじ', NOW + 30 * DAY - 1)).toEqual({ ok: false, reason: 'wait', nextAt: NOW + 30 * DAY });
		expect(nameOf('a')).toBe('さくら');
		expect(await changeName(db, 'a', 'もみじ', NOW + 30 * DAY)).toEqual({ ok: true });
		expect(logs()).toEqual([{ u: 'a', name: '参加者100001', reset: 0 }, { u: 'a', name: 'さくら', reset: 0 }]);
		// ほかの人は変わらない
		expect(nameOf('b')).toBe('参加者100002');
	});

	test('同時に2つ送っても、1回しか変わらず、記録も1つ', async () => {
		const results = await Promise.all([changeName(db, 'a', 'さくら', NOW), changeName(db, 'a', 'もみじ', NOW)]);
		expect(results.map((r) => r.ok)).toEqual([true, false]);
		expect(nameOf('a')).toBe('さくら');
		expect(logs()).toHaveLength(1);
	});

	test('同時に2人が同じ名前を送っても、1人だけ', async () => {
		const results = await Promise.all([changeName(db, 'a', 'Taro', NOW), changeName(db, 'b', 'tARO', NOW)]);
		expect(results).toEqual([{ ok: true }, { ok: false, reason: 'taken' }]);
		expect(logs()).toHaveLength(1);
	});

	test('いまと同じ名前は断り、30日を使わない。大文字と小文字だけの違いには変えられる', async () => {
		await changeName(db, 'a', 'Taro', NOW);
		const later = NOW + 40 * DAY;
		expect(await changeName(db, 'a', 'Taro', later)).toEqual({ ok: false, reason: 'same' });
		expect(await nameStateOf(db, 'a', later)).toMatchObject({ nextAt: null });
		expect(await changeName(db, 'a', 'TARO', later)).toEqual({ ok: true });
	});

	test('前の名前は、90日のあいだ、ほかの人は使えず、本人は使える。登録で振る番号にも使わない', async () => {
		await changeName(db, 'a', 'さくら', NOW);
		await changeName(db, 'a', 'もみじ', NOW + 30 * DAY);
		expect(await changeName(db, 'b', 'さくら', NOW + 31 * DAY)).toEqual({ ok: false, reason: 'taken' });
		expect(await nameTaken(db, '参加者100001')).toBe(true);
		expect(await nameTaken(db, '参加者100002')).toBe(true);
		expect(await nameTaken(db, '参加者100003')).toBe(false);
		expect(await changeName(db, 'a', 'さくら', NOW + 60 * DAY)).toEqual({ ok: true });
	});

	test('退会した人の名前は変わらない', async () => {
		run('UPDATE user SET email = ? WHERE id = ?', `${WITHDRAWN_EMAIL}a-x@users.invalid`, 'a');
		expect((await changeName(db, 'a', 'さくら', NOW)).ok).toBe(false);
		expect(nameOf('a')).toBe('参加者100001');
	});

	test('90日たった前の名前を消し、そのあとはほかの人が使える。変えて間もないものは残す', async () => {
		await changeName(db, 'a', 'さくら', NOW);
		await changeName(db, 'a', 'もみじ', NOW + 30 * DAY);
		await purgeOldNames(db, NOW + 90 * DAY - 1);
		expect(logs()).toHaveLength(2);
		await purgeOldNames(db, NOW + 90 * DAY);
		expect(logs()).toEqual([{ u: 'a', name: 'さくら', reset: 0 }]);
		await purgeOldNames(db, NOW + 120 * DAY);
		expect(logs()).toEqual([]);
		expect(await changeName(db, 'b', 'さくら', NOW + 121 * DAY)).toEqual({ ok: true });
	});
});

describe('運営が戻す（基準7）', () => {
	test('番号の名前に戻し、本人に理由を知らせる。30日は付け直せず、戻された名前は本人も使えない', async () => {
		const bill = addBill('a');
		await changeName(db, 'a', 'わるい名前', NOW);
		const [person] = await namesAt(db, 'bill', bill, OP, NOW);
		expect(person).toEqual({ name: 'わるい名前', custom: true, past: [{ name: '参加者100001', at: NOW, reset: false }] });
		expect(await resetName(db, OP, 'bill', bill, 'わるい名前', 'attack', NOW + DAY)).toBe(true);
		expect(nameOf('a')).toMatch(/^参加者\d{6}$/);
		expect(nameOf('a')).not.toBe('参加者100001');
		expect(all('SELECT name_key AS k FROM user WHERE id = ?', 'a')).toEqual([{ k: null }]);
		expect(await nameStateOf(db, 'a', NOW + DAY)).toEqual({ custom: false, nextAt: NOW + 31 * DAY, reset: 'attack' });
		expect((await changeName(db, 'a', 'さくら', NOW + 31 * DAY - 1)).ok).toBe(false);
		expect(await changeName(db, 'a', 'わるい名前', NOW + 31 * DAY)).toEqual({ ok: false, reason: 'taken' });
		expect(await changeName(db, 'a', 'さくら', NOW + 31 * DAY)).toEqual({ ok: true });
		// 付け直したあとは、戻された理由を出さない
		expect(await nameStateOf(db, 'a', NOW + 31 * DAY)).toMatchObject({ reset: null });

		const { items } = await notificationPage(db, 'a', NOW + 31 * DAY, null, 1);
		const notice = items.find((i) => i.kind === 'account_name_reset');
		expect(notice).toMatchObject({ href: '/watashi', title: null });
		expect(appealable('account_name_reset')).toBe(true);
	});

	test('同時に2回戻しても1回だけ。画面を開いたあとで本人が変えた名前は戻さない', async () => {
		const bill = addBill('a');
		await changeName(db, 'a', 'わるい名前', NOW);
		const results = await Promise.all([1, 2].map(() => resetName(db, OP, 'bill', bill, 'わるい名前', 'ad', NOW + DAY)));
		expect(results.filter(Boolean)).toHaveLength(1);
		expect(all('SELECT count(*) AS n FROM name_resets')).toEqual([{ n: 1 }]);
		await changeName(db, 'a', 'よい名前', NOW + 40 * DAY);
		expect(await resetName(db, OP, 'bill', bill, 'わるい名前', 'ad', NOW + 41 * DAY)).toBe(false);
		expect(nameOf('a')).toBe('よい名前');
	});

	test('公開で名前が出ている人だけを出す。自分、認証した名前の人、番号のままの人、ほかの投稿の人は出さず、戻せない', async () => {
		for (const [i, id] of ['c', 'd', 'e', 'f'].entries()) addUser(id, `参加者20000${i}`);
		const bill = addBill('a');
		const cosponsor = (id: string, status: string) => run('INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (?, ?, ?, 1, ?)', bill, id, status, status === 'accepted' ? 1 : null);
		for (const [id, name] of [['a', 'なまえエー'], ['b', 'なまえビー'], ['c', 'なまえシー'], ['e', 'なまえイー'], ['op', 'なまえオー']]) await changeName(db, id, name, NOW);
		cosponsor('b', 'accepted');
		cosponsor('d', 'accepted');
		cosponsor('op', 'accepted');
		cosponsor('c', 'requested');
		run("INSERT INTO amendments (bill_id, session_key, user_id, base_rev, law_seq, num, body, status, created_at, updated_at) VALUES (?, ?, 'e', 1, 0, '1', '[]', 'accepted', 1, 1)", bill, S.key);
		const names = async () => (await namesAt(db, 'bill', bill, OP, NOW)).map((p) => p.name).sort();
		expect(await names()).toEqual(['なまえイー', 'なまえエー', 'なまえビー']);
		expect((await grantVerification(db, { target: 'なまえエー', kind: 'expert', name: '本名', field: '民法' }, 'op', NOW)).ok).toBe(true);
		expect(await names()).toEqual(['なまえイー', 'なまえビー']);
		for (const name of ['なまえエー', 'なまえオー', 'なまえシー', '参加者200001', 'いない名前']) expect(await resetName(db, OP, 'bill', bill, name, 'role', NOW + DAY), name).toBe(false);
		expect(await namesAt(db, 'bill', 999, OP, NOW)).toEqual([]);
	});

	test('解説、答弁イベントの質問と答弁、委員会（委員長・理事・候補）から開ける', async () => {
		const bill = addBill('op');
		await changeName(db, 'a', 'さくら', NOW);
		await changeName(db, 'b', 'もみじ', NOW);
		const commentary = run("INSERT INTO expert_commentaries (bill_id, user_id, body, created_at) VALUES (?, 'a', 'x', 1)", bill);
		const event = run("INSERT INTO toben_events (user_id, target_kind, target_id, title, starts_at, ends_at, created_at) VALUES ('op', 'bill', ?, 't', 1, 2, 1)", bill);
		const question = run("INSERT INTO toben_questions (event_id, user_id, body, created_at) VALUES (?, 'b', 'q', 1)", event);
		const answer = run("INSERT INTO toben_answers (question_id, user_id, body, created_at) VALUES (?, 'a', 'x', 1)", question);
		run("INSERT INTO chair_terms (committee_id, session_key, user_id, role, rank, votes, created_at) VALUES (1, ?, 'a', 'chair', 0, 1, 1)", S.key);
		run("INSERT INTO chair_candidates (committee_id, session_key, user_id, created_at) VALUES (1, ?, 'b', 1)", electionOf(S, NOW).key);
		const names = async (kind: Parameters<typeof namesAt>[1], id: number) => (await namesAt(db, kind, id, OP, NOW)).map((p) => p.name).sort();
		expect(await names('commentary', commentary)).toEqual(['さくら']);
		expect(await names('toben_question', question)).toEqual(['もみじ']);
		expect(await names('toben_answer', answer)).toEqual(['さくら']);
		expect(await names('committee', 1)).toEqual(['さくら', 'もみじ']);
		// 候補の一覧に、新しい名前が出る
		expect((await electionPage(db, 1, S, null, Math.random, NOW)).candidates.map((c) => c.person)).toEqual([{ name: 'もみじ', verified: null }]);
	});

	test('90日を過ぎた前の名前は、消し忘れがあっても運営に出さない', async () => {
		const bill = addBill('a');
		await changeName(db, 'a', 'さくら', NOW);
		expect((await namesAt(db, 'bill', bill, OP, NOW + 90 * DAY))[0].past).toEqual([]);
	});

	test('運営の記録は、終わった会期の件数だけ', async () => {
		const bill = addBill('a');
		await changeName(db, 'a', 'わるい名前', NOW);
		await resetName(db, OP, 'bill', bill, 'わるい名前', 'role', NOW + 1);
		expect(await nameResetCounts(db, NOW + 2, null)).toEqual([]);
		expect(await nameResetCounts(db, S.endsAt, null)).toEqual([{ session: S.key, count: 1 }]);
	});
});

describe('通報（基準8）', () => {
	test('「名前に問題がある」は、名前が出る投稿だけで選べ、投稿を隠す数に入れない', async () => {
		expect(validateNamedReport({ reason: 'name', note: null })).toEqual({ ok: true, value: { reason: 'name', note: null } });
		expect(validateSolutionReport({ reason: 'name', note: null })).toEqual({ ok: false });
		expect(countsTowardHide('name', 0, 100 * DAY)).toBe(false);
		const bill = addBill('a');
		const reported = await reportBill(db, { userId: 'b', registeredAt: 0, ipHash: 'x' }, bill, { reason: 'name', note: null }, NOW, null);
		expect(reported).toEqual({ ok: true, already: false });
		expect((await reportedBills(db, OP, null))[0]).toMatchObject({ id: bill, name: 1, total: 1, counted: 0 });
	});
});

test('基準6：前の名前の表を読むファイルは、決めたものだけ', () => {
	const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
	const readers = [...walk('src'), ...walk('scripts')].filter((f) => /\.(ts|svelte|mjs)$/.test(f) && !f.endsWith('.test.ts') && /user_name_logs|userNameLogs/.test(readFileSync(f, 'utf8')));
	expect(readers.sort()).toEqual(['src/lib/db/schema.ts', 'src/lib/db/taikai.ts', 'src/lib/server/names.ts']);
});
