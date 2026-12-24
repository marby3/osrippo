// テスト用：通報と確認の行を、種類ごとに作る（Issue #289・#297）。staff-work.test.ts と report-checks.test.ts が使う
import { needsWork } from '../domain/reports';
import { sessionAt } from '../domain/session';
import { reportedAmendments } from '../server/amendment-moderation';
import { reportedBills } from '../server/bill-moderation';
import type { StaffRole } from '../server/chairs';
import { reportedCommentaries } from '../server/commentaries';
import { reportedPosts } from '../server/post-moderation';
import { reportedIssues, staffRows } from '../server/reports';
import { pendingReviews } from '../server/results';
import { reportedSolutions } from '../server/solutions';
import { reportedToben } from '../server/toben-questions';
import { openMemoryDb, type MemoryDb } from './memory';

export const NOW = Date.parse('2050-05-10T00:00:00+09:00');
export const S = sessionAt(NOW, null);

export function world() {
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
	/** 運営の画面の一覧の行。自分の課題と解決策は入れない。key は種類と番号 */
	const rowsOf = async (staff: { userId: string; role: StaffRole }) => {
		const mine = <T extends { mine: boolean }>(rows: T[]) => rows.filter((r) => !r.mine);
		return [
			...mine(staffRows(await reportedIssues(db, null), staff.userId)).map((r) => ({ ...r, kind: 'issue' })),
			...mine(staffRows(await reportedSolutions(db, null), staff.userId)).map((r) => ({ ...r, kind: 'solution' })),
			...(await reportedPosts(db, staff, null)).map((r) => ({ ...r, kind: 'post' })),
			...(await reportedBills(db, staff, null)).map((r) => ({ ...r, kind: 'bill' })),
			...(await reportedAmendments(db, staff, null)).map((r) => ({ ...r, status: r.moderationStatus, kind: 'amendment' })),
			...(await reportedCommentaries(db, staff)).map((r) => ({ ...r, kind: 'commentary' })),
			...(await reportedToben(db, staff)).map((r) => ({ ...r, kind: `toben_${r.kind}` }))
		];
	};
	/** 運営の画面の一覧から数えた、対応が要るものの数 */
	const listed = async (staff: { userId: string; role: StaffRole }) =>
		(await rowsOf(staff)).filter(needsWork).length + (await pendingReviews(db, staff.userId, staff.role)).filter((r) => !r.involved).length;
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
	return { sqlite, db, insert, make, rowsOf, listed, statements, term };
}
