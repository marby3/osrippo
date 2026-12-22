// Issue #231：法案の通報、自動の非表示、運営の操作、記録、知らせ（設計書 docs/spec/231.md の A〜E、Q、T、U）。画面は e2e/houan-tsuho.spec.ts
import { beforeEach, expect, test } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { billAutoHideOpen } from '../domain/bills';
import { HIDEABLE, RESTORABLE, type SolutionReportReason } from '../domain/reports';
import { sessionAt } from '../domain/session';
import { billStaffAccess, billStaffHere, canModerateBills, changeBillModeration, hasReportedBill, reportBill, reportedBills } from '../server/bill-moderation';
import type { Actor } from '../server/issues';
import { notificationPage } from '../server/notification-page';
import { billModerationLogPage } from '../server/post-moderation';
import { reportsInDay } from '../server/reports';
import { openMemoryDb, type MemoryDb } from './memory';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const S = sessionAt(Date.parse('2050-05-10T00:00:00+09:00'), null);
/** 発議の締切（15日 0:00）の24時間前 */
const CLOSES = S.deliberationAt - DAY;
const NOW = S.startsAt + HOUR;
const TITLE = '荒らしの法案';
const OP = { userId: 'op', role: 'operator' as const };

let sqlite: DatabaseSync;
let db: MemoryDb;
const run = (sql: string, ...p: (string | number | null)[]) => Number(sqlite.prepare(sql).run(...p).lastInsertRowid);
const rows = (sql: string, ...p: (string | number)[]) => JSON.parse(JSON.stringify(sqlite.prepare(sql).all(...p)));
let people = 0;
const addUser = (id = `p${++people}`, role: string | null = null) => {
	run('INSERT INTO user (id, name, email, role, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)', id, id, `${id}@test.invalid`, role);
	return id;
};
const actor = (userId: string, registeredAt = 0): Actor => ({ userId, registeredAt, ipHash: `ip-${userId}` });
function bill(o: { status?: 'draft' | 'proposed' | 'withdrawn'; author?: string; title?: string } = {}) {
	const status = o.status ?? 'draft';
	const at = status === 'proposed' ? S.startsAt + 1 : null;
	return run("INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, proposed_rev, title, affected, side_effects, summary, created_at, updated_at, proposed_at) VALUES (?, 1, 'amend', ?, 1, 2, ?, ?, 'a', 's', '要約', 0, 0, ?)", o.author ?? 'author', status, at === null ? null : 1, o.title ?? TITLE, at);
}
const statusOf = (id: number) => rows('SELECT moderation_status AS s FROM bills WHERE id = ?', id)[0].s;
const report = (id: number, userId = addUser(), now = NOW, o: { registeredAt?: number; reason?: SolutionReportReason; note?: string | null } = {}) => reportBill(db, actor(userId, o.registeredAt ?? 0), id, { reason: o.reason ?? 'attack', note: o.note ?? null }, now, null);
const reportBy = async (id: number, n: number, now = NOW) => {
	for (let i = 0; i < n; i++) expect(await report(id, addUser(), now)).toEqual({ ok: true, already: false });
};
const logs = () => rows('SELECT bill_id, subject, action, actor, actor_user_id, reason, note, created_at, post_id, amendment_id, commentary_id FROM bill_moderation_logs ORDER BY id');
const notices = () => rows("SELECT user_id, kind, target_id, ref_id FROM notifications WHERE kind IN ('bill_hidden', 'bill_restored') ORDER BY id");
const log = (o: object) => ({ subject: 'bill', actor_user_id: null, reason: null, note: null, post_id: null, amendment_id: null, commentary_id: null, ...o });

beforeEach(() => {
	({ sqlite, db } = openMemoryDb());
	people = 0;
	for (const id of ['author', 'co', 'left', 'supporter']) addUser(id);
	addUser('op', 'operator');
	addUser('mod', 'moderator');
});

test('基準3：下書きは3人目の通報で隠れ、記録が1行、提出者に知らせが1件入る。発議・撤回のあとの法案は隠れない', async () => {
	const id = bill();
	await reportBy(id, 2);
	expect(statusOf(id)).toBe('visible');
	expect(logs()).toEqual([]);
	await reportBy(id, 1);
	expect(statusOf(id)).toBe('auto_hidden');
	expect(logs()).toEqual([log({ bill_id: id, action: 'auto_hide', actor: 'auto', reason: 'reports', created_at: NOW })]);
	expect(notices()).toEqual([{ user_id: 'author', kind: 'bill_hidden', target_id: id, ref_id: NOW }]);
	// 隠れたあとは通報できない
	expect(await report(id)).toMatchObject({ ok: false, reason: 'hidden' });

	for (const status of ['proposed', 'withdrawn'] as const) {
		const other = bill({ status });
		await reportBy(other, 4);
		expect(statusOf(other), status).toBe('visible');
	}
	expect(logs()).toHaveLength(1);
});

test('基準3：登録から24時間たっていない人と、関わった人の通報は数えない。関わりは数えるときに見る', async () => {
	const id = bill();
	run("INSERT INTO bill_supports (bill_id, rev, user_id, created_at) VALUES (?, 1, 'supporter', 0)", id);
	run("INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (?, 'co', 'accepted', 0, 0), (?, 'left', 'left', 0, 0)", id, id);
	for (const who of ['supporter', 'co', 'left']) expect(await report(id, who)).toMatchObject({ ok: true });
	for (let i = 0; i < 3; i++) expect(await report(id, addUser(), NOW, { registeredAt: NOW - DAY + 1 })).toMatchObject({ ok: true });
	// 通報したあとで賛同した人も数えない
	const later = addUser();
	await report(id, later);
	run('INSERT INTO bill_supports (bill_id, rev, user_id, created_at) VALUES (?, 1, ?, 0)', id, later);
	await reportBy(id, 2);
	expect(statusOf(id)).toBe('visible');
	// ちょうど24時間たった人は数える
	expect(await report(id, addUser(), NOW, { registeredAt: NOW - DAY })).toMatchObject({ ok: true });
	expect(statusOf(id)).toBe('auto_hidden');
});

test('基準3：発議の締切の24時間前から締切までは隠さず、たまった通報は次の新しい通報で判定する。書き直しても通報は数え続ける', async () => {
	expect([CLOSES - 1, CLOSES, S.deliberationAt - 1, S.deliberationAt].map((at) => billAutoHideOpen(at, S))).toEqual([true, false, false, true]);
	const id = bill();
	await reportBy(id, 3, CLOSES);
	expect(statusOf(id)).toBe('visible');
	await reportBy(id, 1, S.deliberationAt - 1);
	expect(statusOf(id)).toBe('visible');
	await reportBy(id, 1, S.deliberationAt);
	expect(statusOf(id)).toBe('auto_hidden');
	// 書き直しても数え続ける：前の版の2件がないと3件にならない
	const rewritten = bill();
	await reportBy(rewritten, 2);
	run('UPDATE bills SET rev = 2 WHERE id = ?', rewritten);
	await reportBy(rewritten, 1);
	expect(rows('SELECT rev, count(*) AS n FROM bill_reports WHERE bill_id = ? GROUP BY rev ORDER BY rev', rewritten)).toEqual([{ rev: 1, n: 2 }, { rev: 2, n: 1 }]);
	expect(statusOf(rewritten)).toBe('auto_hidden');
	// 締切の直前にそろえば隠れる
	const other = bill();
	await reportBy(other, 3, CLOSES - 1);
	expect(statusOf(other)).toBe('auto_hidden');
});

test('D：自分の法案は通報できず、2回目は何もしない。ほかの通報と合わせて24時間に10件まで', async () => {
	const id = bill({ status: 'proposed' });
	expect(await report(id, 'author')).toMatchObject({ ok: false, reason: 'own' });
	expect(await report(9999)).toMatchObject({ ok: false, reason: 'missing' });
	expect(await hasReportedBill(db, id, 'co')).toBe(false);
	expect(await report(id, 'co', NOW, { reason: 'other', note: '説明' })).toEqual({ ok: true, already: false });
	expect(await report(id, 'co')).toEqual({ ok: true, already: true });
	expect(await hasReportedBill(db, id, 'co')).toBe(true);
	expect(await hasReportedBill(db, id, null)).toBe(false);
	expect(rows('SELECT reason, note FROM bill_reports')).toEqual([{ reason: 'other', note: '説明' }]);
	// ほかの種類の通報（課題2件、質疑1件）と合わせて10件
	for (let i = 0; i < 2; i++) {
		const issue = run("INSERT INTO issues (user_id, title, affected, example, created_at) VALUES ('author', '課題', 'a', 'e', 0)");
		run("INSERT INTO reports (issue_id, user_id, reason, counted, created_at) VALUES (?, 'co', 'attack', 1, ?)", issue, NOW);
	}
	const post = run("INSERT INTO posts (bill_id, session_key, kind, user_id, body, created_at) VALUES (?, 's', 'question', 'author', 'x', 0)", id);
	run("INSERT INTO post_reports (post_id, user_id, reason, counted, created_at) VALUES (?, 'co', 'attack', 1, ?)", post, NOW);
	for (let i = 0; i < 6; i++) expect(await report(bill(), 'co')).toEqual({ ok: true, already: false });
	expect(await reportsInDay(db, 'co', NOW)).toBe(10);
	expect(await report(bill(), 'co')).toMatchObject({ ok: false, reason: 'limit' });
	expect(await report(id, 'co')).toEqual({ ok: true, already: true });
	expect(await report(bill(), 'co', NOW + DAY + 1)).toEqual({ ok: true, already: false });
});

test('基準1：運営が理由とメモを付けて隠し、戻せる。1回ごとに記録が1行と知らせが1件。戻した法案は、通報が集まっても自動では隠れない', async () => {
	const id = bill();
	expect(await changeBillModeration(db, id, RESTORABLE, 'restored', OP, null, 'x', NOW)).toBe(false);
	expect(await changeBillModeration(db, id, HIDEABLE, 'hidden', OP, 'spam', '宣伝だった', NOW)).toBe(true);
	expect(statusOf(id)).toBe('hidden');
	expect(await changeBillModeration(db, id, HIDEABLE, 'hidden', OP, 'spam', '2回目', NOW)).toBe(false);
	expect(await changeBillModeration(db, id, RESTORABLE, 'restored', { userId: 'mod', role: 'moderator' }, null, '問題がなかった', NOW + 1)).toBe(true);
	expect(statusOf(id)).toBe('restored');
	expect(logs()).toEqual([
		log({ bill_id: id, action: 'hide', actor: 'operator', actor_user_id: 'op', reason: 'spam', note: '宣伝だった', created_at: NOW }),
		log({ bill_id: id, action: 'restore', actor: 'moderator', actor_user_id: 'mod', note: '問題がなかった', created_at: NOW + 1 })
	]);
	expect(notices().map((n: { user_id: string; kind: string }) => [n.user_id, n.kind])).toEqual([['author', 'bill_hidden'], ['author', 'bill_restored']]);
	await reportBy(id, 4);
	expect(statusOf(id)).toBe('restored');
	// 進み（status）を変えても記録は増えない
	run("UPDATE bills SET status = 'proposed', proposed_at = 1, proposed_rev = 1 WHERE id = ?", id);
	expect(logs()).toHaveLength(2);
	expect(statusOf(id)).toBe('restored');
});

test('T・U：公開の記録には、題名を出さず、したこと・役職・理由・メモを出す。提出者の知らせは法案のページへつながる', async () => {
	const id = bill();
	await changeBillModeration(db, id, HIDEABLE, 'hidden', OP, 'attack', 'メモ', NOW);
	const [row] = (await billModerationLogPage(db, 1)).rows;
	expect(row).toMatchObject({ billId: id, kind: 'bill', title: null, action: 'hide', actor: 'operator', reason: 'attack', note: 'メモ' });
	expect(JSON.stringify(row)).not.toContain(TITLE);
	expect(JSON.stringify(row)).not.toContain('"op"');
	const page = async () => (await notificationPage(db, 'author', NOW + 5, null, 1)).items.map((i) => [i.kind, i.href, i.title]);
	expect(await page()).toEqual([['bill_hidden', `/houan/${id}`, '運営が非表示にした法案']]);
	await changeBillModeration(db, id, RESTORABLE, 'restored', OP, null, 'メモ', NOW + 1);
	expect(await page()).toEqual([['bill_restored', `/houan/${id}`, TITLE], ['bill_hidden', `/houan/${id}`, TITLE]]);
});

test('基準1・B：扱えるのは運営と運営協力者だけ。委員長と理事、自分の法案、関わった法案は扱えず、一覧にも出ない', async () => {
	expect(['operator', 'moderator', 'chair', 'director'].map((r) => canModerateBills(r as 'operator'))).toEqual([true, true, false, false]);
	const other = bill({ status: 'proposed' });
	const mine = bill({ status: 'proposed', author: 'op' });
	const supported = bill({ status: 'proposed' });
	const joined = bill({ status: 'proposed' });
	run("INSERT INTO bill_supports (bill_id, rev, user_id, created_at) VALUES (?, 1, 'op', 0)", supported);
	run("INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (?, 'op', 'left', 0, 0)", joined);
	expect(await Promise.all([other, mine, supported, joined, 9999].map((id) => billStaffAccess(db, id, OP)))).toEqual(['ok', 'own', 'involved', 'involved', 'missing']);
	for (const role of ['chair', 'director'] as const) expect(await billStaffAccess(db, other, { userId: 'co', role }), role).toBe('missing');
	expect(await Promise.all(['op', 'mod', 'co', null].map((u) => billStaffHere(db, other, u)))).toEqual([true, true, false, false]);
	expect(await billStaffHere(db, supported, 'op')).toBe(false);
	for (const id of [other, mine, supported, joined]) await reportBy(id, 1);
	expect((await reportedBills(db, OP, null)).map((r) => r.id)).toEqual([other]);
	expect(await reportedBills(db, { userId: 'co', role: 'chair' }, null)).toEqual([]);
});

test('C・Q：運営の一覧に、通報の数と理由、説明、あとで同じ条を変えた法案、出し直した法案、統合案を出す', async () => {
	run("INSERT INTO laws (id, title, law_num) VALUES ('L1', '試験法', 'x')");
	run("INSERT INTO law_revisions (id, law_id, branch, seq, enforcement_date, status) VALUES ('R1', 'L1', 'real', 1, '2000-01-01', 'enforced')");
	for (const p of [1, 2]) run("INSERT INTO provisions (id, law_id, kind) VALUES (?, 'L1', 'article')", p);
	/** IF世界に入った法案 */
	const applied = (title: string, seq: number, changes: [num: string, op: string, provision: number | null][]) => {
		const id = bill({ status: 'proposed', title });
		run("INSERT INTO bill_laws (bill_id, rev, seq, action, law_id, base_revision_id) VALUES (?, 1, 0, 'amend', 'L1', 'R1')", id);
		for (const [num, op, provision] of changes) run("INSERT INTO bill_changes (bill_id, rev, law_seq, num, op, provision_id, body) VALUES (?, 1, 0, ?, ?, ?, ?)", id, num, op, provision, op === 'delete' ? null : '[]');
		run("INSERT INTO if_revisions (law_id, seq, bill_id, bill_rev, law_seq, session_key, created_at) VALUES ('L1', ?, ?, 1, 0, 's', 0)", seq, id);
		return id;
	};
	applied('前の法案', 1, [['1', 'amend', 1]]);
	const target = applied(TITLE, 2, [['1', 'amend', 1], ['3_2', 'add', null]]);
	const later = applied('あとで第1条を変えた法案', 3, [['1', 'delete', 1]]);
	const branch = applied('あとで第3条の2を変えた法案', 4, [['3_2', 'amend', 2]]);
	applied('ほかの条の法案', 5, [['2', 'amend', 2]]);
	const again = bill({ title: '出し直した法案' });
	run('UPDATE bills SET resubmitted_from = ? WHERE id = ?', target, again);
	const merged = bill({ title: '統合案' });
	run('INSERT INTO bill_relations (merged_bill_id, origin_bill_id, created_at) VALUES (?, ?, 0)', merged, target);
	const quiet = bill({ title: '通報のない法案' });

	await report(target, addUser(), NOW, { reason: 'other', note: '1つ目の説明' });
	await report(target, addUser(), NOW + 1, { registeredAt: NOW, reason: 'spam' });
	const [row, ...rest] = await reportedBills(db, OP, null);
	expect(rest).toEqual([]);
	expect(row).toMatchObject({ id: target, title: TITLE, status: 'visible', total: 2, counted: 1, other: 1, spam: 1, attack: 0, none: 0, notes: ['1つ目の説明'], afterRestore: 0 });
	expect(row.later.map((b) => [b.id, b.title])).toEqual([[later, 'あとで第1条を変えた法案'], [branch, 'あとで第3条の2を変えた法案']]);
	expect(row.copies.map((b) => [b.id, b.title])).toEqual([[again, '出し直した法案'], [merged, '統合案']]);
	// ?bill= で指した法案は、通報がなくても上に出る
	expect((await reportedBills(db, OP, quiet)).map((r) => r.id)).toEqual([quiet, target]);
	// 自動で隠れたものが先。戻したあとの通報を数える
	const auto = bill();
	await reportBy(auto, 3);
	expect((await reportedBills(db, OP, null)).map((r) => r.id)).toEqual([auto, target]);
	await changeBillModeration(db, target, HIDEABLE, 'hidden', OP, 'attack', 'x', NOW + 2);
	await changeBillModeration(db, target, RESTORABLE, 'restored', OP, null, 'x', NOW + 3);
	await report(target, addUser(), NOW + 4);
	expect((await reportedBills(db, OP, target))[0]).toMatchObject({ id: target, status: 'restored', afterRestore: 1 });
});

test('A：トリガーは、質疑・修正案の記録を変えない。法案の状態を変える文は moderation_* を全部書く', async () => {
	const id = bill({ status: 'proposed' });
	await changeBillModeration(db, id, HIDEABLE, 'hidden', OP, 'attack', '1回目', NOW);
	await changeBillModeration(db, id, RESTORABLE, 'restored', OP, null, '戻す', NOW + 1);
	// 前の理由が残らない
	expect(rows('SELECT moderation_reason AS r, moderation_note AS n, moderation_actor_user_id AS u, moderation_changed_at AS at FROM bills WHERE id = ?', id)).toEqual([{ r: null, n: '戻す', u: 'op', at: NOW + 1 }]);
	const post = run("INSERT INTO posts (bill_id, session_key, kind, user_id, body, created_at) VALUES (?, 's', 'question', 'co', 'x', 0)", id);
	run("UPDATE posts SET status = 'hidden', status_actor = 'operator', status_reason = 'spam', status_changed_at = 5 WHERE id = ?", post);
	expect(logs().at(-1)).toMatchObject({ post_id: post, subject: null, action: 'hide' });
	expect((await billModerationLogPage(db, 1)).rows.map((r) => r.kind)).toEqual(['question', 'bill', 'bill']);
});
