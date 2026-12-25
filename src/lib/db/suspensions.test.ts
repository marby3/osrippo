// Issue #231 基準3：アカウントの停止（設計書 docs/spec/231-b.md の I〜R、事例と長さは docs/teishi-kijun.md）。画面は e2e/teishi.spec.ts
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { ja } from '../copy/ja';
import { appealable } from '../domain/notifications';
import { sessionAt } from '../domain/session';
import { adjustableWhileSuspended, SUSPENSION_CASES, SUSPENSION_DAYS, suggestedDays, SUSPENSION_SOURCES, validateSuspension, type SuspensionCase, type SuspensionSource } from '../domain/suspensions';
import { chairPowerOf } from '../server/chairs';
import { activeBan, refuse, type Actor } from '../server/issues';
import { notificationPage } from '../server/notification-page';
import { activeSuspension, lockedOut } from '../server/suspensions';
import { activeSuspensionList, liftSuspension, suspend, suspensionAccess, suspensionCounts, suspensionSubject } from '../server/suspension-staff';
import { onlyOwnReports } from '../server/report-checks';
import { assignedBills, castVote, tallyVotes } from '../server/votes';
import { openMemoryDb, type MemoryDb } from './memory';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const S = sessionAt(Date.parse('2050-05-10T00:00:00+09:00'), null);
const P = sessionAt(S.startsAt - 1, null);
const VOTE = S.voteAt + HOUR;
const NOW = S.startsAt + HOUR;
const OP = { userId: 'op', role: 'operator' as const };

let sqlite: DatabaseSync;
let db: MemoryDb;
const run = (sql: string, ...p: (string | number | null)[]) => Number(sqlite.prepare(sql).run(...p).lastInsertRowid);
const rows = (sql: string, ...p: (string | number)[]) => JSON.parse(JSON.stringify(sqlite.prepare(sql).all(...p)));
const addUser = (id: string, role: string | null = null) => (run('INSERT INTO user (id, name, email, role, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)', id, `名前-${id}`, `${id}@test.invalid`, role), id);
const actor = (userId: string): Actor => ({ userId, registeredAt: 0, ipHash: `ip-${userId}` });
/** 通報を1件付ける（止める画面は、通報があるか、非表示の投稿からだけ開ける。Issue #320） */
const REPORTS: Record<SuspensionSource, [table: string, columns: string]> = {
	issue: ['reports', 'issue_id'],
	solution: ['solution_reports', 'solution_id'],
	bill: ['bill_reports', 'rev, bill_id'],
	post: ['post_reports', 'post_id'],
	amendment: ['amendment_reports', 'revision, amendment_id'],
	commentary: ['commentary_reports', 'commentary_id'],
	toben_question: ['toben_reports', 'target_kind, target_id'],
	toben_answer: ['toben_reports', 'target_kind, target_id']
};
const reported = (kind: SuspensionSource, id: number, reason = 'spam', by = 'other') => {
	const [table, columns] = REPORTS[kind];
	const first = kind.startsWith('toben_') ? `'${kind.slice(6)}', ` : columns.includes(',') ? '1, ' : '';
	run(`INSERT INTO ${table} (${columns}, user_id, reason, counted, created_at) VALUES (${first}?, ?, ?, 0, 0)`, id, by, reason);
	return id;
};
const plainIssue = (author = 'bad') => run("INSERT INTO issues (user_id, title, affected, example, created_at) VALUES (?, '荒らしの課題', 'a', 'e', 0)", author);
const issue = (author = 'bad') => reported('issue', plainIssue(author));
const bill = (author = 'author') => reported('bill', plainBill(author));
const plainBill = (author: string) =>
	run("INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, proposed_rev, title, affected, side_effects, created_at, updated_at, proposed_at) VALUES (?, 1, 'amend', 'proposed', 1, 2, 1, '荒らしの法案', 'a', 's', 0, 0, ?)", author, S.startsAt + 1);
const value = (o: Partial<{ reason: SuspensionCase; days: 1 | 7 | 30 | 90; note: string; staffNote: string | null }> = {}) => ({ reason: 'spam' as SuspensionCase, days: 1 as 1 | 7 | 30 | 90, note: '宣伝が続いたため', staffNote: null, ...o });
const stop = async (o: Parameters<typeof value>[0] = {}, now = NOW, who = 'bad') => suspend(db, OP, 'issue', issue(who), value(o), now);
const idOf = async (result: ReturnType<typeof stop>) => {
	const r = await result;
	if (!r.ok) throw new Error(r.reason);
	return r.id;
};

beforeEach(() => {
	({ sqlite, db } = openMemoryDb());
	for (const id of ['bad', 'author', 'other']) addUser(id);
	addUser('op', 'operator');
	addUser('op2', 'operator');
	addUser('mod', 'moderator');
});

describe('事例と長さ', () => {
	test('目安は docs/teishi-kijun.md の表と同じ。長さは4つだけ', () => {
		expect(SUSPENSION_DAYS).toEqual([1, 7, 30, 90]);
		const table = Object.fromEntries([...readFileSync('docs/teishi-kijun.md', 'utf8').matchAll(/^\| (\d+)日 \| (.+) \|$/gm)].map((m) => [m[1], m[2]]));
		const listed = Object.fromEntries(SUSPENSION_DAYS.map((d) => [d, Object.entries(SUSPENSION_CASES).filter(([, days]) => days === d).map(([k]) => ja.suspension.cases[k as SuspensionCase]).join('、')]));
		expect(listed).toEqual(table);
	});

	test('前の停止が終わってから180日以内なら、1つ上の長さ（90日が上限）。解除した停止と、180日を過ぎた停止は数えない', () => {
		const ended = (at: number, liftedAt: number | null = null) => [{ until: at, liftedAt }];
		expect(suggestedDays('spam', [], NOW)).toBe(1);
		expect(suggestedDays('spam', ended(NOW - 180 * DAY), NOW)).toBe(7);
		expect(suggestedDays('spam', ended(NOW - 180 * DAY - 1), NOW)).toBe(1);
		expect(suggestedDays('attack', ended(NOW - DAY), NOW)).toBe(30);
		expect(suggestedDays('threat', ended(NOW - DAY), NOW)).toBe(90);
		expect(suggestedDays('spam', ended(NOW - DAY, NOW - 2 * DAY), NOW)).toBe(1);
		// まだ終わっていない停止は、繰り返しではない
		expect(suggestedDays('spam', ended(NOW + 1), NOW)).toBe(1);
		expect(suggestedDays('spam', ended(NOW), NOW)).toBe(7);
	});

	test('目安と違う長さには、運営用のメモが要る。形の違う値は断る', () => {
		const raw = { reason: 'spam', days: '1', note: '本人へ', staffNote: '' };
		expect(validateSuspension(raw, [], NOW)).toEqual({ ok: true, value: { reason: 'spam', days: 1, note: '本人へ', staffNote: null } });
		expect(validateSuspension({ ...raw, days: '7' }, [], NOW)).toEqual({ ok: false, error: 'staffNote' });
		expect(validateSuspension({ ...raw, days: '7', staffNote: '3回続いた' }, [], NOW)).toMatchObject({ ok: true, value: { days: 7, staffNote: '3回続いた' } });
		// 繰り返しなら、目安が7日になる
		expect(validateSuspension(raw, [{ until: NOW - DAY, liftedAt: null }], NOW)).toEqual({ ok: false, error: 'staffNote' });
		for (const bad of [{ reason: 'other' }, { reason: 'toString' }, { reason: null }, { days: '2' }, { days: '01' }, { days: '' }, { days: null }, { note: ' ' }, { note: 'あ'.repeat(201) }, { note: 'a\u0000' }, { staffNote: 'あ'.repeat(201) }]) {
			expect(validateSuspension({ ...raw, ...bad }, [], NOW), JSON.stringify(bad)).toEqual({ ok: false, error: 'invalid' });
		}
	});
});

test('止めると期限まで効き、期限が来れば何もしなくても戻る。重ねては止められず、解除できる。本人に知らせる', async () => {
	const id = await idOf(stop({ days: 7, staffNote: 'x' }));
	expect(await activeSuspension(db, 'bad', NOW)).toEqual({ id, reason: 'spam', note: '宣伝が続いたため', createdAt: NOW, until: NOW + 7 * DAY });
	expect(await activeSuspension(db, 'bad', NOW + 7 * DAY - 1)).not.toBeNull();
	expect(await activeSuspension(db, 'bad', NOW + 7 * DAY)).toBeNull();
	expect(await activeSuspension(db, 'other', NOW)).toBeNull();
	expect(await stop({}, NOW + 1)).toEqual({ ok: false, reason: 'active' });

	expect(await liftSuspension(db, id, OP, '確かめたら別の人だった', NOW + DAY)).toBe(true);
	expect(await activeSuspension(db, 'bad', NOW + DAY)).toBeNull();
	expect(await liftSuspension(db, id, OP, '2回目', NOW + DAY + 1)).toBe(false);
	const items = (await notificationPage(db, 'bad', NOW + 2 * DAY, null, 1)).items.map((i) => [i.kind, i.href, i.title]);
	expect(items).toEqual([['account_restored', '/watashi', null], ['account_suspended', '/watashi', null]]);
	expect([appealable('account_suspended'), appealable('account_restored')]).toEqual([true, false]);
	// 期限が過ぎた停止は解除できない
	const next = await idOf(stop({}, NOW + 3 * DAY));
	expect(await liftSuspension(db, next, OP, 'x', NOW + 4 * DAY)).toBe(false);
});

test('自動の締め出しが重なっても、停止の期限は縮まない。締め出しの期限も変わらない', async () => {
	await stop({ reason: 'multi', days: 30 });
	for (let i = 0; i < 3; i++) await refuse(db, actor('bad'), { kind: 'post-account' }, NOW + i);
	expect(await activeBan(db, 'bad', NOW + 5)).toBe(NOW + 2 + DAY);
	expect((await activeSuspension(db, 'bad', NOW + 5))?.until).toBe(NOW + 30 * DAY);
	expect(await lockedOut(db, 'bad', NOW + 2 * DAY)).toBe(true);
	expect(await lockedOut(db, 'bad', NOW + 30 * DAY)).toBe(false);
});

describe('だれを止められるか', () => {
	test('自分、役職のある人、関わった法案の投稿、ない番号からは止められない', async () => {
		const mine = issue('op');
		const mods = issue('mod');
		const supported = bill('bad');
		run("INSERT INTO bill_supports (bill_id, rev, user_id, created_at) VALUES (?, 1, 'op', 0)", supported);
		const access = (kind: SuspensionSource, id: number) => suspensionAccess(db, kind, id, OP);
		expect(await Promise.all([access('issue', mine), access('issue', mods), access('bill', supported), access('issue', 9999), access('issue', issue()), access('bill', bill('bad'))])).toEqual(['own', 'staff', 'involved', 'missing', 'ok', 'ok']);
		for (const [kind, id] of [['issue', mine], ['issue', mods], ['bill', supported], ['issue', 9999]] as const) expect((await suspend(db, OP, kind, id, value(), NOW)).ok).toBe(false);
		expect(rows('SELECT * FROM suspensions')).toEqual([]);
	});

	test('ほかの運営が書いたものからも、自分が書いたどの種類のものからも止められない', async () => {
		const b = bill();
		const question = (who: string) => reported('post', run("INSERT INTO posts (bill_id, session_key, kind, user_id, body, created_at) VALUES (?, 's', 'question', ?, 'x', 0)", b, who));
		const solution = (who: string) => reported('solution', run("INSERT INTO solutions (issue_id, user_id, body, created_at) VALUES (?, ?, 'x', 0)", issue('other'), who));
		for (const [who, reason] of [['op2', 'staff'], ['op', 'own']] as const) {
			for (const [kind, id] of [['issue', issue(who)], ['post', question(who)], ['solution', solution(who)], ['bill', bill(who)]] as const) {
				expect(await suspend(db, OP, kind, id, value(), NOW), `${who} ${kind}`).toEqual({ ok: false, reason });
			}
		}
		expect(rows('SELECT * FROM suspensions')).toEqual([]);
	});

	test('どの種類の投稿からも、書いた人にたどれる。画面に渡すものに、名前と内部の番号を入れない', async () => {
		const b = bill();
		const i = plainIssue();
		const ids: Record<SuspensionSource, number> = {
			issue: i,
			solution: run("INSERT INTO solutions (issue_id, user_id, body, created_at) VALUES (?, 'bad', '荒らしの解決策', 0)", i),
			bill: plainBill('bad'),
			post: run("INSERT INTO posts (bill_id, session_key, kind, user_id, body, created_at) VALUES (?, 's', 'question', 'bad', '荒らしの質疑', 0)", b),
			amendment: run("INSERT INTO amendments (bill_id, session_key, user_id, base_rev, revision, law_seq, num, body, reason, status, created_at, updated_at) VALUES (?, 's', 'bad', 1, 1, 0, '1', '[]', '荒らしの修正案', 'open', 0, 0)", b),
			commentary: run("INSERT INTO expert_commentaries (bill_id, user_id, body, created_at) VALUES (?, 'bad', '荒らしの解説', 0)", b),
			toben_question: 0,
			toben_answer: 0
		};
		const event = run("INSERT INTO toben_events (user_id, target_kind, target_id, title, starts_at, ends_at, created_at) VALUES ('other', 'bill', ?, '回', 1, 2, 0)", b);
		ids.toben_question = run("INSERT INTO toben_questions (event_id, user_id, body, created_at) VALUES (?, 'bad', '荒らしの質問', 0)", event);
		ids.toben_answer = run("INSERT INTO toben_answers (question_id, user_id, body, created_at) VALUES (?, 'bad', '荒らしの答弁', 0)", ids.toben_question);
		expect(Object.keys(ids)).toEqual([...SUSPENSION_SOURCES]);
		run("UPDATE posts SET status = 'hidden', status_actor = 'operator', status_changed_at = 1 WHERE id = ?", ids.post);
		await idOf(stop({}, NOW - 3 * DAY));
		for (const kind of SUSPENSION_SOURCES) {
			// Issue #320：通報がなく、非表示でもない投稿からは、書いた人をたどれない。名前だけの通報も、投稿の通報に数えない
			if (kind !== 'post') {
				expect(await suspensionAccess(db, kind, ids[kind], OP), kind).toBe('missing');
				expect(await suspend(db, OP, kind, ids[kind], value(), NOW), kind).toEqual({ ok: false, reason: 'missing' });
			}
			if (['bill', 'commentary', 'toben_question', 'toben_answer'].includes(kind)) {
				reported(kind, ids[kind], 'name');
				expect(await suspensionAccess(db, kind, ids[kind], OP), kind).toBe('missing');
				run(`DELETE FROM ${REPORTS[kind][0]} WHERE reason = 'name'`);
			}
			// 見ている運営自身の通報だけでは開けない。一覧でもリンクを出さない
			if (kind !== 'post') {
				reported(kind, ids[kind], 'spam', 'op');
				expect(await suspensionAccess(db, kind, ids[kind], OP), kind).toBe('missing');
				expect(await suspend(db, OP, kind, ids[kind], value(), NOW), kind).toEqual({ ok: false, reason: 'missing' });
				expect(await onlyOwnReports(db, 'op'), kind).toEqual([`${kind}-${ids[kind]}`]);
				// ほかの運営から見れば、ほかの人の通報
				expect(await suspensionAccess(db, kind, ids[kind], { userId: 'op2', role: 'operator' }), kind).toBe('ok');
				reported(kind, ids[kind]);
				expect(await onlyOwnReports(db, 'op'), kind).toEqual([]);
			}
			expect(await suspensionAccess(db, kind, ids[kind], OP), kind).toBe('ok');
			const subject = await suspensionSubject(db, kind, ids[kind]);
			expect(subject, kind).toMatchObject({ text: expect.stringContaining('荒らしの'), hidden: 1 });
			// 過去の停止は、件数と期間だけ（理由、メモ、解除のことは渡さない）
			expect(subject!.past.at(-1), kind).toEqual({ createdAt: NOW - 3 * DAY, until: NOW - 2 * DAY, days: 1 });
			expect(JSON.stringify(subject)).not.toMatch(/bad|名前|"op"|spam|宣伝が|lifted|reason|note/i);
			const id = await suspend(db, OP, kind, ids[kind], value(), NOW);
			expect(id, kind).toMatchObject({ ok: true });
			if (id.ok) await liftSuspension(db, id.id, OP, 'x', NOW);
		}
		expect(rows('SELECT DISTINCT user_id AS u FROM suspensions')).toEqual([{ u: 'bad' }]);
	});

	test('止めているアカウントの一覧に、名前と内部の番号を入れない。期限の来たものと解除したものは出さない', async () => {
		await idOf(stop({ staffNote: '運営用' }));
		const lifted = await idOf(stop({}, NOW, 'other'));
		await liftSuspension(db, lifted, OP, 'x', NOW);
		const list = await activeSuspensionList(db, NOW + 1, 'op');
		expect(list).toEqual([expect.objectContaining({ reason: 'spam', until: NOW + DAY, note: '宣伝が続いたため', staffNote: '運営用', sourceKind: 'issue' })]);
		expect(JSON.stringify(list)).not.toMatch(/bad|名前|"op"/);
		expect(await activeSuspensionList(db, NOW + DAY, 'op')).toEqual([]);
	});
});

test('Issue #320：非表示になっている投稿は、通報がなくても開ける。表示に戻すと開けない', async () => {
	const id = plainIssue();
	const set = (status: string) => run("UPDATE issues SET status = ?, status_actor = 'operator', status_changed_at = 1 WHERE id = ?", status, id);
	for (const [status, access] of [['auto_hidden', 'ok'], ['hidden', 'ok'], ['restored', 'missing']]) {
		set(status);
		expect(await suspensionAccess(db, 'issue', id, OP), status).toBe(access);
	}
});

test('Issue #320：止めているアカウントの一覧は、もとの投稿から開けるかを渡す（戻した投稿は開けないので、リンクにしない）', async () => {
	const id = plainIssue();
	const set = (status: string) => run("UPDATE issues SET status = ?, status_actor = 'operator', status_changed_at = 1 WHERE id = ?", status, id);
	set('hidden');
	expect(await suspend(db, OP, 'issue', id, value(), NOW)).toMatchObject({ ok: true });
	expect((await activeSuspensionList(db, NOW, 'op')).map((s) => s.open)).toEqual([true]);
	set('restored');
	reported('issue', id, 'spam', 'op');
	expect((await activeSuspensionList(db, NOW, 'op')).map((s) => s.open)).toEqual([false]);
});

describe('採決', () => {
	const setup = () => {
		const bills = [bill(), bill(), bill(), bill()];
		run("INSERT INTO actions (kind, user_id, ip_hash, created_at) VALUES ('issue_post', 'bad', 'h', ?)", P.startsAt);
		return bills;
	};
	const cast = (id: number, now: number) => castVote(db, actor('bad'), S, P, id, 'yes', now, () => 0);

	test('停止より前の割り当てにある法案だけ、票を入れて変えられる。数えられ方は、止めないときと同じ', async () => {
		const bills = setup();
		const assigned = await assignedBills(db, 'bad', S, P, VOTE, () => 0);
		expect(assigned).toHaveLength(3);
		const outside = bills.find((b) => !assigned.includes(b))!;
		expect(await cast(assigned[0], VOTE)).toBe(true);
		await stop({ reason: 'threat', days: 90 }, VOTE + 1);
		expect(await cast(outside, VOTE + 2)).toBe(false);
		// 前からの割り当ては、停止中も読める
		expect(await assignedBills(db, 'bad', S, P, VOTE + 2, () => 0)).toEqual(assigned);
		// 割り当ての残りに入れると、前に入れた票も数えた票のまま
		expect(await cast(assigned[1], VOTE + 2)).toBe(true);
		expect((await tallyVotes(db, S, assigned[0])).counted.yes).toBe(0);
		expect(await cast(assigned[2], VOTE + 2)).toBe(true);
		expect((await tallyVotes(db, S, assigned[0])).counted.yes).toBe(1);
		expect(await castVote(db, actor('bad'), S, P, assigned[0], 'no', VOTE + 3, () => 0)).toBe(true);
		expect(rows('SELECT count(*) AS n FROM votes')).toEqual([{ n: 3 }]);
	});

	test('停止中は新しい割り当てを作らず、票も入らない。期限が来ると作られる', async () => {
		const bills = setup();
		await stop({}, VOTE);
		expect(await assignedBills(db, 'bad', S, P, VOTE + 1, () => 0)).toEqual([]);
		for (const id of bills) expect(await cast(id, VOTE + 1)).toBe(false);
		expect(rows('SELECT (SELECT count(*) FROM votes) + (SELECT count(*) FROM vote_assignments) AS n')).toEqual([{ n: 0 }]);
		expect(await assignedBills(db, 'bad', S, P, VOTE + DAY, () => 0)).toHaveLength(3);
	});

	test('停止と同じ時刻に作られた割り当ては、前とみなさない', async () => {
		setup();
		const [first] = await assignedBills(db, 'bad', S, P, VOTE, () => 0);
		await stop({}, VOTE);
		expect(await cast(first, VOTE + 1)).toBe(false);
	});
});

test('止まっていても直せるのは、要調整の法案の提出者だけ', () => {
	const edit = { adjusting: true, userId: 'bad' };
	expect(adjustableWhileSuspended(edit, 'bad')).toBe(true);
	expect(adjustableWhileSuspended(edit, 'other')).toBe(false);
	// 下書きの編集と、新しい法案は通さない
	expect(adjustableWhileSuspended({ ...edit, adjusting: false }, 'bad')).toBe(false);
	expect(adjustableWhileSuspended(null, 'bad')).toBe(false);
});

test('委員長が止まると権限がなくなり、理事が代行できる。止まった理事は代行できない', async () => {
	run("INSERT INTO chair_terms (committee_id, session_key, user_id, role, rank, votes, created_at) VALUES (1, ?, 'bad', 'chair', 0, 3, 0), (1, ?, 'other', 'director', 1, 2, 0)", S.key, S.key);
	expect([await chairPowerOf(db, 'bad', NOW, null), await chairPowerOf(db, 'other', NOW, null)]).toEqual(['chair', null]);
	const id = await idOf(stop());
	expect([await chairPowerOf(db, 'bad', NOW, null), await chairPowerOf(db, 'other', NOW, null)]).toEqual([null, 'director']);
	await stop({}, NOW, 'other');
	expect(await chairPowerOf(db, 'other', NOW, null)).toBeNull();
	await liftSuspension(db, id, OP, 'x', NOW);
	expect(await chairPowerOf(db, 'bad', NOW, null)).toBe('chair');
	// 停止による代行は、理事への知らせに出さない（停止を推測させないため）
	expect((await notificationPage(db, 'other', NOW + 1, null, 1)).items.map((i) => i.kind)).not.toContain('acting');
});

test('公開の記録は、終わった会期ごとの件数だけ。始めた会期に1件、解除した会期に1件。期限が来たものは解除に数えない', async () => {
	const inP = P.startsAt + DAY;
	const across = await idOf(stop({ reason: 'multi', days: 30 }, P.endsAt - 1));
	await stop({}, inP, 'other');
	await liftSuspension(db, across, OP, 'x', NOW);
	expect(await suspensionCounts(db, S.endsAt - 1, null)).toEqual([{ session: P.key, suspended: 2, lifted: 0 }]);
	const counts = await suspensionCounts(db, S.endsAt, null);
	expect(counts).toEqual([{ session: S.key, suspended: 0, lifted: 1 }, { session: P.key, suspended: 2, lifted: 0 }]);
	expect(Object.keys(counts[0])).toEqual(['session', 'suspended', 'lifted']);
});
