// Issue #289 基準2・3・6・7：運営の画面で対応が要るものの数と、ヘッダーに出すかの判断（設計書 docs/spec/289.md）
import { expect, test } from 'vitest';
import { needsWork } from '../domain/reports';
import { sessionAt } from '../domain/session';
import { reportedAmendments } from '../server/amendment-moderation';
import { reportedBills } from '../server/bill-moderation';
import { reportedCommentaries } from '../server/commentaries';
import { menuState, unreadCount } from '../server/notification-page';
import { reportedPosts } from '../server/post-moderation';
import { reportedIssues, staffRows } from '../server/reports';
import { pendingReviews } from '../server/results';
import { reportedSolutions } from '../server/solutions';
import { staffMenuOf, staffWorkCount } from '../server/staff-work';
import { reportedToben } from '../server/toben-questions';
import type { StaffRole } from '../server/chairs';
import { openMemoryDb, type MemoryDb } from './memory';

const NOW = Date.parse('2050-05-10T00:00:00+09:00');
const S = sessionAt(NOW, null);

function world() {
	const { sqlite, db: raw } = openMemoryDb();
	const db = raw as MemoryDb;
	const insert = (table: string, row: Record<string, string | number | null>) =>
		Number(sqlite.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row)).lastInsertRowid);
	const person = (id: string, role: string | null = null) => insert('user', { id, name: id, email: `${id}@test.invalid`, role, created_at: 0, updated_at: 0 });
	for (const id of ['writer', 'r1', 'r2']) person(id);
	person('op', 'operator');
	person('chair');
	sqlite.exec("INSERT OR IGNORE INTO committees (id, name) VALUES (1, '第1')");
	let n = 0;
	const bill = (over: Record<string, string | number | null> = {}) =>
		insert('bills', { user_id: 'writer', committee_id: 1, kind: 'amend', status: 'proposed', rev: 1, next_rev: 2, proposed_rev: 1, title: `法案${++n}`, affected: '人', side_effects: '副', created_at: 0, updated_at: 0, proposed_at: 0, ...over });
	const issue = (userId = 'writer', over = {}) => insert('issues', { user_id: userId, title: `課題${++n}`, affected: '人', example: '例', created_at: 0, ...over });
	const report = (table: string, target: Record<string, string | number>, at: number, by = 'r1') => insert(table, { ...target, user_id: by, reason: 'spam', counted: 1, created_at: at });

	/** 種類ごとに、状態と通報の時刻から1件作る。返すのは番号 */
	const make = {
		issue: (status: string, at: number | null, by = 'writer') => {
			const id = issue(by, { status, status_changed_at: 100 });
			if (at !== null) report('reports', { issue_id: id }, at);
			return id;
		},
		solution: (status: string, at: number | null, by = 'writer') => {
			const id = insert('solutions', { issue_id: issue(), user_id: by, body: '解決策', status, status_changed_at: 100, created_at: 0 });
			if (at !== null) report('solution_reports', { solution_id: id }, at);
			return id;
		},
		post: (status: string, at: number | null, by = 'writer') => {
			const id = insert('posts', { bill_id: bill(), session_key: S.key, kind: 'question', user_id: by, body: '質疑', status, status_changed_at: 100, created_at: 0 });
			if (at !== null) report('post_reports', { post_id: id }, at);
			return id;
		},
		bill: (status: string, at: number | null, by = 'writer') => {
			const id = bill({ user_id: by, moderation_status: status, moderation_changed_at: 100 });
			if (at !== null) report('bill_reports', { bill_id: id, rev: 1 }, at);
			return id;
		},
		amendment: (status: string, at: number | null, by = 'writer') => {
			const id = insert('amendments', { bill_id: bill(), user_id: by, base_rev: 1, law_seq: 0, num: '1', caption: '', body: '[]', reason: '', status: 'open', revision: 1, moderation_status: status, moderation_changed_at: 100, session_key: S.key, created_at: 0, updated_at: 0 });
			if (at !== null) report('amendment_reports', { amendment_id: id, revision: 1 }, at);
			return id;
		},
		commentary: (status: string, at: number | null, by = 'writer') => {
			const id = insert('expert_commentaries', { bill_id: bill(), user_id: by, body: '解説', moderation_status: status, moderation_changed_at: 100, created_at: 0 });
			if (at !== null) report('commentary_reports', { commentary_id: id }, at);
			return id;
		},
		toben: (status: string, at: number | null, by = 'writer') => {
			const event = insert('toben_events', { user_id: 'writer', target_kind: 'issue', target_id: 1, title: `イベント${++n}`, starts_at: 0, ends_at: 1, created_at: 0 });
			const id = insert('toben_questions', { event_id: event, user_id: by, body: '質問', moderation_status: status, moderation_changed_at: 100, created_at: 0 });
			if (at !== null) report('toben_reports', { target_kind: 'question', target_id: id }, at);
			return id;
		},
		review: (by = 'writer') => {
			const id = bill({ user_id: by });
			insert('bill_results', { session_key: S.key, bill_id: id, outcome: 'passed', yes: 5, no: 1, abstain: 0, ref_yes: 0, ref_no: 0, ref_abstain: 0, participants: 10, quorum: 1, rev: 1, settled_at: 0 });
			insert('vote_reviews', { session_key: S.key, bill_id: id, signals: '[]', detail: '{}', status: 'open', created_at: 0 });
			return id;
		}
	};
	/** 運営の画面の一覧から数えた、対応が要るものの数 */
	const listed = async (staff: { userId: string; role: StaffRole }) => {
		const issues = staffRows(await reportedIssues(db, null), staff.userId);
		const solutions = staffRows(await reportedSolutions(db, null), staff.userId);
		const others = [...(await reportedPosts(db, staff, null)), ...(await reportedBills(db, staff, null)), ...(await reportedCommentaries(db, staff)), ...(await reportedToben(db, staff))];
		const amendments = (await reportedAmendments(db, staff, null)).map((r) => ({ ...r, status: r.moderationStatus }));
		return [...issues.filter((r) => !r.mine), ...solutions.filter((r) => !r.mine), ...others, ...amendments].filter(needsWork).length + (await pendingReviews(db, staff.userId, staff.role)).filter((r) => !r.involved).length;
	};
	/** 流した文の数 */
	const statements = async (run: () => Promise<unknown>) => {
		const prepare = sqlite.prepare.bind(sqlite);
		const seen: string[] = [];
		sqlite.prepare = ((sql: string) => (seen.push(sql), prepare(sql))) as never;
		try {
			await run();
		} finally {
			sqlite.prepare = prepare as never;
		}
		return seen;
	};
	const term = (userId: string, role: 'chair' | 'director', rank: number) => insert('chair_terms', { committee_id: 1, session_key: S.key, user_id: userId, role, rank, votes: 1, created_at: 0 });
	return { sqlite, db, make, listed, statements, term };
}
const op = { userId: 'op', role: 'operator' as const };

test('対応が要るもの：自動で非表示、通報があって見えているもの、表示に戻したあとで通報されたもの', () => {
	const row = (status: string, total: number, afterRestore = 0) => needsWork({ status: status as 'visible', total, afterRestore });
	expect([row('auto_hidden', 3), row('visible', 1), row('restored', 3, 1)]).toEqual([true, true, true]);
	expect([row('visible', 0), row('restored', 3, 0), row('hidden', 3), row('merged', 3)]).toEqual([false, false, false, false]);
});

test.each(['issue', 'solution', 'post', 'bill', 'amendment', 'commentary', 'toben'] as const)('基準2・3：ヘッダーの件数は、運営の画面の一覧から数えた数と同じ（%s）', async (kind) => {
	const w = world();
	expect(await staffWorkCount(w.db, op)).toBe(0);
	const make = w.make[kind];
	make('visible', null);
	make('visible', 50);
	const auto = make('auto_hidden', 50);
	make('hidden', 50);
	make('restored', 50);
	make('restored', 150);
	// 自分のものは対応できないので、数えない
	make('auto_hidden', 50, 'op');
	expect(await w.listed(op)).toBe(3);
	expect(await staffWorkCount(w.db, op)).toBe(3);
	// 同じものへの2つ目の通報で、数は増えない
	const [table, column] = { issue: ['reports', 'issue_id'], solution: ['solution_reports', 'solution_id'], post: ['post_reports', 'post_id'], bill: ['bill_reports', 'bill_id'], amendment: ['amendment_reports', 'amendment_id'], commentary: ['commentary_reports', 'commentary_id'], toben: ['toben_reports', 'target_id'] }[kind];
	const cols = w.sqlite.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name as string).filter((c) => c !== 'id');
	w.sqlite.prepare(`INSERT INTO ${table} (${cols.join(', ')}) SELECT ${cols.map((c) => (c === 'user_id' ? "'r2'" : c)).join(', ')} FROM ${table} WHERE ${column} = ?`).run(auto);
	expect(await staffWorkCount(w.db, op)).toBe(3);
});

test.each(['issue', 'solution', 'post', 'bill', 'amendment', 'commentary', 'toben'] as const)('一覧の上限（100件）を超えても、対応が要る古いものは、新しく通報されて済んだものに押し出されない（%s）', async (kind) => {
	const w = world();
	const make = w.make[kind];
	make('visible', 50);
	make('restored', 150);
	for (let i = 0; i < 101; i++) make('hidden', 1000 + i);
	// 済んだもの：表示に戻したあとの通報はない
	const at = { issue: 'issues.status_changed_at', solution: 'solutions.status_changed_at', post: 'posts.status_changed_at', bill: 'bills.moderation_changed_at', amendment: 'amendments.moderation_changed_at', commentary: 'expert_commentaries.moderation_changed_at', toben: 'toben_questions.moderation_changed_at' }[kind].split('.');
	const done = make('restored', 2000);
	w.sqlite.prepare(`UPDATE ${at[0]} SET ${at[1]} = 3000 WHERE id = ?`).run(done);
	expect(await staffWorkCount(w.db, op)).toBe(2);
	expect(await w.listed(op)).toBe(2);
});

test('基準2・6：確認中の法案は、関わっていないものだけを数える。法案の通報は、委員長には数えない', async () => {
	const w = world();
	w.make.review();
	w.make.review('op');
	w.make.bill('auto_hidden', 50);
	const chair = { userId: 'chair', role: 'chair' as const };
	expect([await staffWorkCount(w.db, op), await w.listed(op)]).toEqual([2, 2]);
	expect([await staffWorkCount(w.db, chair), await w.listed(chair)]).toEqual([2, 2]);
});

test('基準2・7：ふつうの参加者には何も返さず、文も増えない。役職と、いまの会期の委員長と代行中の理事にだけ返す', async () => {
	const w = world();
	w.make.issue('auto_hidden', 50);
	const menu = async (id: string, role: 'operator' | 'moderator' | null = null, now = NOW) => staffMenuOf(w.db, { id, role }, (await menuState(w.db, id, now, null)).term, now, null);
	expect(await menu('op', 'operator')).toEqual({ count: 1 });
	expect(await menu('op', 'moderator')).toEqual({ count: 1 });
	expect(await menu('r2')).toBeNull();
	const before = await w.statements(() => unreadCount(w.db, 'r2', NOW, null));
	const after = await w.statements(() => menu('r2'));
	expect(after).toEqual(before);
	// chair_terms を読む文は、もとからある1つだけ
	expect(after.filter((sql) => /chair_terms/.test(sql))).toHaveLength(1);
	expect(after.filter((sql) => /from "user"/i.test(sql))).toEqual([]);

	w.term('chair', 'chair', 0);
	w.term('r1', 'director', 1);
	// 期限の7日を過ぎていれば、理事が代行できる
	expect(await menu('chair')).toEqual({ count: 1 });
	expect(await menu('r1', null, S.startsAt + 1)).toBeNull();
	expect(await menu('r1')).toEqual({ count: 1 });
	// 任期が終わると出ない。締め出されているあいだも出ない
	expect(await menu('chair', null, S.endsAt)).toBeNull();
	w.sqlite.prepare("INSERT INTO bans (user_id, until, created_at) VALUES ('chair', ?, 0)").run(NOW + 1000);
	expect(await menu('chair')).toBeNull();
});
