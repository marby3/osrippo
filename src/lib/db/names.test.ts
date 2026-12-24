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
import { reportCommentary } from '../server/commentaries';
import { staffWorkCount } from '../server/staff-work';
import { reportToben } from '../server/toben-questions';
import { LAUNCH_ELECTION } from '../domain/launch-chair';
import { electionPage } from '../server/chairs';
import { changeName, clashesWithVerified, dropName, nameStateOf, nameTaken, purgeOldNames } from '../server/names';
import { dismissNameReports, nameReports, nameResetCounts, namesAt, resetName, verifiedAt } from '../server/name-staff';
import type { NameSource } from '../domain/names';
import { notificationPage } from '../server/notification-page';
import { activeVerificationList, changeVerification, grantVerification } from '../server/verifications';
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

	test('有効な認証の表示する名前とも重ならない。書き方と空白の違いも見る。取り消したあとと、本人は使える', async () => {
		addUser('v', '参加者100009');
		expect((await grantVerification(db, { target: '参加者100009', kind: 'legislator', name: '力石 Ｔａｒｏ', field: null }, 'op', NOW)).ok).toBe(true);
		for (const name of ['力石Taro', 'カ石taro']) expect(await changeName(db, 'a', name, NOW), name).toEqual({ ok: false, reason: 'taken' });
		expect(nameOf('a')).toBe('参加者100001');
		expect(await changeName(db, 'v', '力石Taro', NOW)).toEqual({ ok: true });
		await changeVerification(db, 'revoke', 'v', 'op', NOW + 1);
		expect(await changeName(db, 'v', 'べつの名前', NOW + 30 * DAY)).toEqual({ ok: true });
		expect(await changeName(db, 'a', 'カ石taro', NOW + 130 * DAY)).toEqual({ ok: true });
	});

	test('先に付けた名前と同じ名前でも、認証は付けられる。名前は変えず、運営の一覧で分かる', async () => {
		addUser('v', '参加者100009');
		addUser('x', '参加者100010');
		await changeName(db, 'a', '山田太郎', NOW);
		for (const [target, name] of [['参加者100009', '山田 太郎'], ['参加者100010', '佐藤花子']]) expect((await grantVerification(db, { target, kind: 'legislator', name, field: null }, 'op', NOW)).ok).toBe(true);
		expect(nameOf('a')).toBe('山田太郎');
		const clashes = await clashesWithVerified(db, await activeVerificationList(db, NOW));
		expect([...clashes.keys()]).toEqual(['v']);
		// 投稿も役もない人でも、認証の一覧の行から戻せる。記録も知らせも、いつもの道と同じ
		const id = clashes.get('v')!;
		expect(await namesAt(db, 'verification', id, OP, NOW)).toMatchObject([{ name: '山田太郎', custom: true }]);
		expect(await resetName(db, OP, 'verification', id, '参加者100002', 'impersonation', NOW)).toBe(false);
		expect(await resetName(db, OP, 'verification', id, '山田太郎', 'impersonation', NOW)).toBe(true);
		expect(nameOf('a')).toMatch(/^参加者/);
		expect(all('SELECT user_id AS u, source_kind AS k, source_id AS i FROM name_resets')).toEqual([{ u: 'a', k: 'verification', i: id }]);
		expect(all("SELECT user_id AS u FROM notifications WHERE kind = 'account_name_reset'")).toEqual([{ u: 'a' }]);
		expect((await clashesWithVerified(db, await activeVerificationList(db, NOW))).size).toBe(0);
		// 取り消した認証の番号と、ない番号からは、だれも出ない
		await changeName(db, 'b', '山田太郎山', NOW);
		await changeVerification(db, 'revoke', 'v', 'op', NOW + 1);
		for (const bad of [id, 999]) expect(await namesAt(db, 'verification', bad, OP, NOW + 2)).toEqual([]);
		// 本人が自分の認証した名前を付けていても、ぶつかりとしない
		await changeName(db, 'x', '佐藤花子', NOW);
		expect((await clashesWithVerified(db, await activeVerificationList(db, NOW))).size).toBe(0);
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

describe('本人が番号の名前に戻す（ユーザーの決定、2026-12-24）', () => {
	test('いつでも戻せて、新しい番号になる。次に付けられる時刻は変わらず、前の名前は記録に残る', async () => {
		await changeName(db, 'a', 'さくら', NOW);
		expect(await dropName(db, 'a', NOW + 5 * DAY)).toBe(true);
		expect(nameOf('a')).toMatch(/^参加者\d{6}$/);
		expect(nameOf('a')).not.toBe('参加者100001');
		expect(all('SELECT name_key AS k, name_changed_at AS t FROM user WHERE id = ?', 'a')).toEqual([{ k: null, t: NOW }]);
		expect(logs()).toEqual([{ u: 'a', name: '参加者100001', reset: 0 }, { u: 'a', name: 'さくら', reset: 0 }]);
		expect(await nameStateOf(db, 'a', NOW + 5 * DAY)).toEqual({ custom: false, nextAt: NOW + 30 * DAY, reset: null });
		expect((await changeName(db, 'a', 'もみじ', NOW + 30 * DAY - 1)).ok).toBe(false);
		expect(await changeName(db, 'a', 'もみじ', NOW + 30 * DAY)).toEqual({ ok: true });
		expect(all('SELECT count(*) AS n FROM name_resets')).toEqual([{ n: 0 }]);
	});

	test('同時に2つ送っても1回だけ。名前を変えるのと重なっても、記録は抜けも重なりもしない', async () => {
		await changeName(db, 'a', 'さくら', NOW);
		expect((await Promise.all([dropName(db, 'a', NOW + 1), dropName(db, 'a', NOW + 1)])).filter(Boolean)).toHaveLength(1);
		expect(logs()).toHaveLength(2);
		await changeName(db, 'b', 'もみじ', NOW);
		await Promise.all([changeName(db, 'b', 'かえで', NOW + 30 * DAY), dropName(db, 'b', NOW + 30 * DAY)]);
		const kept = logs().filter((l: { u: string }) => l.u === 'b').map((l: { name: string }) => l.name);
		expect(new Set(kept).size).toBe(kept.length);
		expect([...kept, nameOf('b')]).toEqual(expect.arrayContaining(['参加者100002', 'もみじ']));
	});

	test('番号のままの人、運営に戻された人、退会した人では、何も変わらない', async () => {
		expect(await dropName(db, 'a', NOW)).toBe(false);
		expect(nameOf('a')).toBe('参加者100001');
		const bill = addBill('a');
		await changeName(db, 'a', 'さくら', NOW);
		await resetName(db, OP, 'bill', bill, 'さくら', 'role', NOW + 1);
		const number = nameOf('a');
		expect(await dropName(db, 'a', NOW + 2)).toBe(false);
		expect(nameOf('a')).toBe(number);
		await changeName(db, 'b', 'もみじ', NOW);
		run('UPDATE user SET email = ? WHERE id = ?', `${WITHDRAWN_EMAIL}a-x@users.invalid`, 'b');
		expect(await dropName(db, 'b', NOW + 1)).toBe(false);
	});

	test('前に運営に戻された人が、付け直した名前を自分で戻しても、「運営が戻しました」と出さない', async () => {
		const bill = addBill('a');
		await changeName(db, 'a', 'わるい名前', NOW);
		await resetName(db, OP, 'bill', bill, 'わるい名前', 'role', NOW);
		await changeName(db, 'a', 'さくら', NOW + 30 * DAY);
		await dropName(db, 'a', NOW + 31 * DAY);
		expect(await nameStateOf(db, 'a', NOW + 31 * DAY)).toEqual({ custom: false, nextAt: NOW + 60 * DAY, reset: null });
	});

	test('戻したあとも、運営は90日のあいだ前の名前を見られる', async () => {
		const bill = addBill('a');
		await changeName(db, 'a', 'わるい名前', NOW);
		await dropName(db, 'a', NOW + 1);
		expect((await namesAt(db, 'bill', bill, OP, NOW + 2))[0]).toMatchObject({ custom: false, past: [{ name: 'わるい名前' }, { name: '参加者100001' }] });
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

	test('非表示の投稿からは、名前も前の名前も出さず、戻せない。通報は対応が要るものから外れ、表示に戻ればまた出る', async () => {
		addUser('c', '参加者100003');
		const bill = addBill('b');
		const commentary = run("INSERT INTO expert_commentaries (bill_id, user_id, body, created_at) VALUES (?, 'a', 'x', 1)", bill);
		const event = run("INSERT INTO toben_events (user_id, target_kind, target_id, title, starts_at, ends_at, created_at) VALUES ('b', 'bill', ?, '回', 1, 2, 1)", bill);
		const question = run("INSERT INTO toben_questions (event_id, user_id, body, created_at) VALUES (?, 'a', 'q', 1)", event);
		const answer = run("INSERT INTO toben_answers (question_id, user_id, body, created_at) VALUES (?, 'a', 'x', 1)", question);
		const own = addBill('a');
		await changeName(db, 'a', 'わるい名前', NOW);
		const actor = { userId: 'c', registeredAt: 0, ipHash: 'x' };
		const report = { reason: 'name' as const, note: null };
		await reportBill(db, actor, own, report, NOW + 1, null);
		await reportCommentary(db, actor, { id: commentary, billId: bill }, report, NOW + 1);
		await reportToben(db, actor, { kind: 'question', id: question, eventId: event }, report, NOW + 1);
		await reportToben(db, actor, { kind: 'answer', id: answer, eventId: event }, report, NOW + 1);
		const setStatus = (table: string, id: number, status: string) => run(`UPDATE ${table} SET moderation_status = ?, moderation_changed_at = 1 WHERE id = ?`, status, id);
		const setBill = (id: number, status: string) => run("UPDATE bills SET moderation_status = ?, moderation_actor = 'operator', moderation_actor_user_id = 'op', moderation_reason = 'other', moderation_note = 'x', moderation_changed_at = 1 WHERE id = ?", status, id);
		const work = async () => (await nameReports(db, OP, NOW + 2)).filter((r) => r.work).map((r) => r.kind).sort();
		const all4 = ['bill', 'commentary', 'toben_answer', 'toben_question'];
		expect(await work()).toEqual(all4);
		// 法案が非表示なら解説も、質問が非表示なら答弁も、公開の画面に出ない
		for (const [hide, show, places] of [
			[() => setStatus('expert_commentaries', commentary, 'hidden'), () => setStatus('expert_commentaries', commentary, 'restored'), [['commentary', commentary]]],
			[() => setBill(bill, 'hidden'), () => setBill(bill, 'restored'), [['commentary', commentary]]],
			[() => setBill(own, 'auto_hidden'), () => setBill(own, 'restored'), [['bill', own]]],
			[() => setStatus('toben_answers', answer, 'auto_hidden'), () => setStatus('toben_answers', answer, 'restored'), [['toben_answer', answer]]],
			[() => setStatus('toben_questions', question, 'hidden'), () => setStatus('toben_questions', question, 'restored'), [['toben_question', question], ['toben_answer', answer]]]
		] as [() => void, () => void, [NameSource, number][]][]) {
			hide();
			for (const [kind, id] of places) {
				expect(await namesAt(db, kind, id, OP, NOW + 2), kind).toEqual([]);
				expect(await resetName(db, OP, kind, id, 'わるい名前', 'role', NOW + 2), kind).toBe(false);
			}
			const left = all4.filter((k) => !places.some(([kind]) => kind === k));
			expect(await work()).toEqual(left);
			expect(await staffWorkCount(db, OP, NOW + 2)).toBe(left.length);
			show();
			expect(await work()).toEqual(all4);
		}
	});

	test('委員会で出すのは、公開の画面に出ているものだけ：1月15日より前の役と、選挙の期間の外の候補は出さない', async () => {
		const jan = LAUNCH_ELECTION.endsAt;
		await changeName(db, 'a', 'さくら', jan - 20 * DAY);
		await changeName(db, 'b', 'もみじ', NOW - 40 * DAY);
		run("INSERT INTO chair_terms (committee_id, session_key, user_id, role, rank, votes, created_at) VALUES (1, '2027-01', 'a', 'chair', 0, 1, 1)");
		run("INSERT INTO chair_candidates (committee_id, session_key, user_id, created_at) VALUES (1, ?, 'b', 1)", S.key);
		const names = async (now: number) => (await namesAt(db, 'committee', 1, OP, now)).map((p) => p.name);
		expect(await names(jan - 1)).toEqual([]);
		expect(await names(jan)).toEqual(['さくら']);
		expect(await names(S.startsAt + DAY)).toEqual([]);
		expect(await names(NOW)).toEqual(['もみじ']);
	});

	test('知らせを入れられなければ、名前も戻さない（戻ったのに理由が届かないことがないように）', async () => {
		const bill = addBill('a');
		await changeName(db, 'a', 'わるい名前', NOW);
		sqlite.exec("CREATE TRIGGER stop BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT, 'x'); END");
		await expect(resetName(db, OP, 'bill', bill, 'わるい名前', 'ad', NOW + DAY)).rejects.toThrow();
		expect(nameOf('a')).toBe('わるい名前');
		expect(all('SELECT count(*) AS n FROM name_resets')).toEqual([{ n: 0 }]);
	});

	test('認証した名前で出ている人は、戻す一覧とは別に、認証した名前だけを出す', async () => {
		const bill = addBill('a');
		await changeName(db, 'a', 'さくら', NOW);
		expect(await verifiedAt(db, 'bill', bill, OP, NOW)).toEqual([]);
		await grantVerification(db, { target: 'さくら', kind: 'expert', name: '本名 太郎', field: '民法' }, 'op', NOW);
		expect(await verifiedAt(db, 'bill', bill, OP, NOW)).toEqual(['本名 太郎']);
		expect(await namesAt(db, 'bill', bill, OP, NOW)).toEqual([]);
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
		// 投稿の通報の一覧には混ぜない（名前を戻しても、投稿を隠すまで残ってしまうため）
		expect(await reportedBills(db, OP, null)).toEqual([]);
		await reportBill(db, { userId: 'op', registeredAt: 0, ipHash: 'x' }, bill, { reason: 'spam', note: null }, NOW, null);
		expect((await reportedBills(db, OP, null))[0]).toMatchObject({ id: bill, total: 1, spam: 1 });
	});

	test('名前の通報：関わった法案とその解説、答弁イベントでも出る。ほかの理由だけなら出ない。件数はヘッダーと一致する', async () => {
		const actor = (userId: string) => ({ userId, registeredAt: 0, ipHash: 'x' });
		for (const [id, name] of [['c', '参加者100003'], ['d', '参加者100004']]) addUser(id, name);
		for (const [id, name] of [['a', 'なまえエー'], ['c', 'なまえシー'], ['d', 'なまえディー']]) await changeName(db, id, name, NOW);
		const [named, other, own] = [addBill('a'), addBill('a'), addBill('op')];
		for (const id of [named, other]) run("INSERT INTO bill_supports (bill_id, rev, user_id, created_at) VALUES (?, 1, 'op', 1)", id);
		const commentary = run("INSERT INTO expert_commentaries (bill_id, user_id, body, created_at) VALUES (?, 'c', 'x', 1)", named);
		const mine = run("INSERT INTO expert_commentaries (bill_id, user_id, body, created_at) VALUES (?, 'op', 'x', 1)", named);
		const event = run("INSERT INTO toben_events (user_id, target_kind, target_id, title, starts_at, ends_at, created_at) VALUES ('b', 'bill', ?, '回', 1, 2, 1)", named);
		const question = run("INSERT INTO toben_questions (event_id, user_id, body, created_at) VALUES (?, 'd', 'q', 1)", event);
		const at = NOW + 1;
		await reportBill(db, actor('b'), named, { reason: 'name', note: null }, at, null);
		await reportBill(db, actor('c'), named, { reason: 'name', note: null }, at, null);
		await reportBill(db, actor('b'), other, { reason: 'spam', note: null }, at, null);
		await reportBill(db, actor('b'), own, { reason: 'name', note: null }, at, null);
		for (const id of [commentary, mine]) await reportCommentary(db, actor('b'), { id, billId: named }, { reason: 'name', note: null }, at);
		await reportToben(db, actor('b'), { kind: 'question', id: question, eventId: event }, { reason: 'name', note: null }, at);
		const list = await nameReports(db, OP, at);
		expect(list).toHaveLength(4);
		expect(list).toEqual(expect.arrayContaining([
			{ kind: 'bill', id: named, href: `/houan/${named}`, title: '法案', count: 2, work: true, mine: false, lastSeen: expect.any(Number), checkedAt: null },
			{ kind: 'commentary', id: commentary, href: `/houan/${named}`, title: '法案', count: 1, work: true, mine: false, lastSeen: expect.any(Number), checkedAt: null },
			{ kind: 'toben_question', id: question, href: `/toben/${event}`, title: '回', count: 1, work: true, mine: false, lastSeen: expect.any(Number), checkedAt: null },
			// 自分の名前は戻せないので、対応が要るものに数えない
			{ kind: 'bill', id: own, href: `/houan/${own}`, title: '法案', count: 1, work: false, mine: false, lastSeen: expect.any(Number), checkedAt: null }
		]));
		expect(await staffWorkCount(db, OP, at)).toBe(3);
		// 名前を戻せない役職には数えない
		expect(await staffWorkCount(db, { userId: 'x', role: 'moderator' }, at)).toBe(1);
	});

	test('名前が何人も出る法案では、そこで1人を戻せば済む。ほかの所で戻しても済まない。戻したあとの通報でまた出る', async () => {
		for (const [id, name] of [['c', '参加者100003'], ['d', '参加者100004']]) addUser(id, name);
		const [bill, elsewhere] = [addBill('a'), addBill('a')];
		run("INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (?, 'b', 'accepted', 1, 1)", bill);
		await changeName(db, 'a', 'わるい名前', NOW);
		await changeName(db, 'b', 'ふつうの名前', NOW);
		const report = (userId: string, at: number) => reportBill(db, { userId, registeredAt: 0, ipHash: 'x' }, bill, { reason: 'name', note: null }, at, null);
		const work = async (at: number) => [(await nameReports(db, OP, at)).filter((r) => r.work).length, await staffWorkCount(db, OP, at)];
		await report('c', NOW + 1);
		expect(await resetName(db, OP, 'bill', elsewhere, 'わるい名前', 'role', NOW + 2)).toBe(true);
		expect(await work(NOW + 3)).toEqual([1, 1]);
		expect(await resetName(db, OP, 'bill', bill, 'ふつうの名前', 'role', NOW + 4)).toBe(true);
		await changeName(db, 'a', 'よい名前', NOW + 31 * DAY);
		expect(await work(NOW + 31 * DAY)).toEqual([0, 0]);
		await report('d', NOW + 32 * DAY);
		expect(await work(NOW + 32 * DAY)).toEqual([1, 1]);
	});

	test('問題の名前を戻せば、同じ法案のほかの人の名前が残っていても、済む', async () => {
		addUser('c', '参加者100003');
		const bill = addBill('a');
		run("INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (?, 'b', 'accepted', 1, 1)", bill);
		await changeName(db, 'a', 'わるい名前', NOW);
		await changeName(db, 'b', 'ふつうの名前', NOW);
		await reportBill(db, { userId: 'c', registeredAt: 0, ipHash: 'x' }, bill, { reason: 'name', note: null }, NOW + 1, null);
		await resetName(db, OP, 'bill', bill, 'わるい名前', 'role', NOW + 2);
		expect((await nameReports(db, OP, NOW + 3)).map((r) => r.work)).toEqual([false]);
		expect(await staffWorkCount(db, OP, NOW + 3)).toBe(0);
	});

	test.each(['bill', 'commentary', 'toben_question', 'toben_answer'] as const)('Issue #297：名前は見えたまま「問題なし」にでき、あとの通報でまた出る。だれがいつ確かめたかが残る（%s）', async (kind) => {
		for (const [id, name] of [['c', '参加者100003'], ['d', '参加者100004']]) addUser(id, name);
		const bill = addBill('a');
		const event = run("INSERT INTO toben_events (user_id, target_kind, target_id, title, starts_at, ends_at, created_at) VALUES ('b', 'bill', ?, '回', 1, 2, 1)", bill);
		const question = run("INSERT INTO toben_questions (event_id, user_id, body, created_at) VALUES (?, 'a', 'q', 1)", event);
		const id = {
			bill,
			commentary: run("INSERT INTO expert_commentaries (bill_id, user_id, body, created_at) VALUES (?, 'a', 'x', 1)", bill),
			toben_question: question,
			toben_answer: run("INSERT INTO toben_answers (question_id, user_id, body, created_at) VALUES (?, 'a', 'x', 1)", question)
		}[kind];
		await changeName(db, 'a', 'ふつうの名前', NOW);
		const report = (userId: string, reason: 'name' | 'spam', at: number) => {
			const actor = { userId, registeredAt: 0, ipHash: 'x' };
			if (kind === 'bill') return reportBill(db, actor, id, { reason, note: null }, at, null);
			if (kind === 'commentary') return reportCommentary(db, actor, { id, billId: bill }, { reason, note: null }, at);
			return reportToben(db, actor, { kind: kind === 'toben_question' ? 'question' : 'answer', id, eventId: event }, { reason, note: null }, at);
		};
		const row = async (at: number) => (await nameReports(db, OP, at)).find((r) => r.kind === kind)!;
		await report('b', 'name', NOW + 1);
		const first = await row(NOW + 2);
		expect(first).toMatchObject({ work: true, checkedAt: null });
		// 投稿の中身の通報の番号や、ない番号では、確かめたことにならない
		await report('c', 'spam', NOW + 2);
		for (const seen of [first.lastSeen + 1, 999]) expect(await dismissNameReports(db, OP, kind, id, seen, NOW + 3)).toBe('stale');
		expect(await staffWorkCount(db, OP, NOW + 3)).toBe(2);
		// 同時に2回押しても、記録は1つ
		expect((await Promise.all([1, 2].map(() => dismissNameReports(db, OP, kind, id, first.lastSeen, NOW + 3)))).sort()).toEqual(['ok', 'stale']);
		expect(all('SELECT source_kind AS k, source_id AS i, last_report_id AS seen, actor_user_id AS who, created_at AS at FROM name_report_checks')).toEqual([{ k: kind, i: id, seen: first.lastSeen, who: 'op', at: NOW + 3 }]);
		expect(await row(NOW + 4)).toMatchObject({ work: false, checkedAt: NOW + 3 });
		// 名前は変わらず、投稿の中身の通報は残る。公開の記録には書かない
		expect(nameOf('a')).toBe('ふつうの名前');
		expect(await staffWorkCount(db, OP, NOW + 4)).toBe(1);
		expect(all("SELECT (SELECT count(*) FROM bill_moderation_logs) + (SELECT count(*) FROM toben_moderation_logs) AS n")).toEqual([{ n: 0 }]);
		// 確かめた時刻より前の時刻でも、あとに書かれた通報なら、また出る
		await report('d', 'name', NOW + 2);
		expect(await row(NOW + 5)).toMatchObject({ work: true, count: 2 });
	});

	test('Issue #297：開いたあとで名前が戻されていたら、古い画面からは確かめた記録を書かない', async () => {
		const bill = addBill('a');
		await changeName(db, 'a', 'わるい名前', NOW);
		await reportBill(db, { userId: 'b', registeredAt: 0, ipHash: 'x' }, bill, { reason: 'name', note: null }, NOW + 1, null);
		const [{ lastSeen }] = await nameReports(db, OP, NOW + 2);
		await resetName(db, OP, 'bill', bill, 'わるい名前', 'role', NOW + 2);
		expect(await dismissNameReports(db, OP, 'bill', bill, lastSeen, NOW + 3)).toBe('stale');
		expect(all('SELECT * FROM name_report_checks')).toEqual([]);
	});

	test('Issue #297：自分で決めた名前が自分にも出ている所は、「問題なし」にできない。ほかの運営はできる', async () => {
		addUser('op2', '参加者900001', 'operator');
		const bill = addBill('op');
		run("INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (?, 'a', 'accepted', 1, 1)", bill);
		await changeName(db, 'op', '自分の名前', NOW);
		await changeName(db, 'a', 'ふつうの名前', NOW);
		await reportBill(db, { userId: 'b', registeredAt: 0, ipHash: 'x' }, bill, { reason: 'name', note: null }, NOW + 1, null);
		const [mine] = await nameReports(db, OP, NOW + 2);
		expect(mine).toMatchObject({ work: true, mine: true });
		expect(await dismissNameReports(db, OP, 'bill', bill, mine.lastSeen, NOW + 2)).toBe('own');
		const other = { userId: 'op2', role: 'operator' as const };
		expect((await nameReports(db, other, NOW + 2))[0]).toMatchObject({ work: true, mine: false });
		expect(await dismissNameReports(db, other, 'bill', bill, mine.lastSeen, NOW + 2)).toBe('ok');
	});

	test('名前の通報は、戻すか、本人が変えるか、認証した名前になれば、済む。変えたあとの名前がまた通報されれば、また出る', async () => {
		const bill = addBill('a');
		const report = (userId: string, at: number) => reportBill(db, { userId, registeredAt: 0, ipHash: 'x' }, bill, { reason: 'name', note: null }, at, null);
		const work = async (at: number) => [(await nameReports(db, OP, at)).filter((r) => r.work).length, await staffWorkCount(db, OP, at)];
		await changeName(db, 'a', 'わるい名前', NOW);
		await report('b', NOW + 1);
		expect(await work(NOW + 2)).toEqual([1, 1]);
		await resetName(db, OP, 'bill', bill, 'わるい名前', 'role', NOW + 3);
		expect(await work(NOW + 4)).toEqual([0, 0]);
		expect(await nameReports(db, OP, NOW + 4)).toHaveLength(1);
		const next = NOW + 31 * DAY;
		await changeName(db, 'a', 'ほかの名前', next);
		expect(await work(next + 1)).toEqual([0, 0]);
		addUser('c', '参加者100003');
		await report('c', next + 1);
		expect(await work(next + 2)).toEqual([1, 1]);
		await grantVerification(db, { target: 'ほかの名前', kind: 'expert', name: '本名', field: '民法' }, 'op', next + 2);
		expect(await work(next + 3)).toEqual([0, 0]);
	});
});

test('基準6：前の名前の表を読むファイルは、決めたものだけ', () => {
	const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
	const readers = [...walk('src'), ...walk('scripts')].filter((f) => /\.(ts|svelte|mjs)$/.test(f) && !f.endsWith('.test.ts') && /user_name_logs|userNameLogs/.test(readFileSync(f, 'utf8')));
	expect(readers.sort()).toEqual(['src/lib/db/schema.ts', 'src/lib/db/taikai.ts', 'src/lib/server/names.ts']);
});
