// Issue #231 基準6：退会の SQL（設計書 docs/spec/231-b.md の W〜FF、手順は docs/taikai.md）。
// 全部の表に行を持つ人を作って流し、消えるもの・残るもの・変わらないものを見る
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { sessionAt } from '../domain/session';
import { billSupportState, sessionParticipants } from '../server/bills';
import { chairPowerOf, settleElection } from '../server/chairs';
import { sessionPostScores } from '../server/evaluations';
import { listIssues } from '../server/issues';
import { replayOf } from '../server/kaiki';
import { mirrorSession } from '../server/mirror';
import { notificationPage } from '../server/notification-page';
import { reportedIssues } from '../server/reports';
import { settleSession } from '../server/results';
import { stanceStatsOf } from '../server/stance-stats';
import { suspensionCounts } from '../server/suspension-staff';
import { sessionResults } from '../server/toukei';
import { activeVerificationList, changeVerification, grantVerification, verificationLogPage } from '../server/verifications';
import { openMemoryDb, type MemoryDb } from './memory';
import { rirekiSql, shirabeSql, TAIKAI_COLUMNS, taikaiSql, type TaikaiInput } from './taikai';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const W = sessionAt(Date.parse('2050-05-10T00:00:00+09:00'), null);
const P = sessionAt(W.startsAt - 1, null);
const N = sessionAt(W.endsAt, null);
/** 1回目：採決の週。2回目：次の会期の2日 */
const FIRST = W.voteAt + 2 * DAY;
const SECOND = N.startsAt + DAY + HOUR;
const U = 'target-user-0001';
const ROW2 = 'row2-0000-0000-0001';
const input = (step: 1 | 2, madeAt = step === 1 ? FIRST - HOUR : SECOND): TaikaiInput => ({ step, user: U, madeAt, withdrawnAt: FIRST, retry: false, identity: 'login', number: 482913, token: 'abc123', row2: ROW2 });
type Kind = 'legislator' | 'expert' | null;
type World = { sqlite: DatabaseSync; db: MemoryDb };
const all = (w: World, sql: string, ...p: (string | number)[]) => JSON.parse(JSON.stringify(w.sqlite.prepare(sql).all(...p)));

/** 対象の人（U）が、user を参照する全部の列に行を持つ。U の票で可決が決まる（賛成6・反対5） */
function world(kind: Kind): World {
	const { sqlite, db } = openMemoryDb();
	const run = (sql: string, ...p: (string | number | null)[]) => Number(sqlite.prepare(sql).run(...p).lastInsertRowid);
	const insert = (table: string, row: Record<string, string | number | null>) => run(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row));
	// マイグレーションが入れる行の時刻は、流した時刻になる。比べられるようにそろえる
	run('UPDATE committees SET created_at = 0');
	run('UPDATE topics SET created_at = 0');
	const early = P.startsAt + DAY;
	const user = (id: string, role: string | null = null) => insert('user', { id, name: id === U ? 'さくらもち' : id, email: id === U ? 'google-12345@users.invalid' : `${id}@x`, name_key: id === U ? 'さくらもち' : null, name_changed_at: id === U ? early : null, role, created_at: early - 100 * DAY, updated_at: early });
	user(U);
	user('author-0001');
	user('op-000001', 'operator');
	const voters = Array.from({ length: 10 }, (_, i) => (user(`voter-${i}`), `voter-${i}`));
	// 前の名前と、運営が戻した記録（Issue #290）
	insert('user_name_logs', { user_id: U, name: '参加者123456', name_key: '参加者123456', reset: 0, created_at: early });
	insert('user_name_logs', { user_id: U, name: 'まえのなまえ', name_key: 'まえのなまえ', reset: 1, created_at: early });
	insert('name_resets', { user_id: U, reason: 'role', source_kind: 'bill', source_id: 1, actor_user_id: U, created_at: early });
	insert('name_report_checks', { source_kind: 'bill', source_id: 1, last_report_id: 1, actor_user_id: U, created_at: early });
	insert('session', { id: 's1', expires_at: 1, token: 't1', user_agent: 'UA', user_id: U, created_at: 1, updated_at: 1 });
	insert('account', { id: 'a1', account_id: 'google-12345', provider_id: 'google', user_id: U, created_at: 1, updated_at: 1 });
	// 足したログイン方法も、一緒に消える（Issue #269 基準7）
	insert('account', { id: 'a2', account_id: 'line-67890', provider_id: 'line', user_id: U, created_at: 1, updated_at: 1 });
	// 課題と解決策
	const issue = (who: string) => insert('issues', { user_id: who, title: `課題 ${who}`, affected: 'a', example: 'e', created_at: early });
	const mine = issue(U);
	const other = issue('author-0001');
	run("UPDATE issues SET status = 'restored', status_actor = 'operator', status_actor_user_id = ?, status_changed_at = ? WHERE id = ?", U, early + 1, other);
	const solution = insert('solutions', { issue_id: mine, user_id: U, body: '解決策', created_at: early });
	run("UPDATE solutions SET status = 'restored', status_actor = 'operator', status_actor_user_id = ?, status_changed_at = ? WHERE id = ?", U, early + 1, solution);
	insert('issue_supports', { issue_id: other, user_id: U, created_at: W.endsAt - HOUR });
	insert('issue_supports', { issue_id: mine, user_id: 'voter-0', created_at: early });
	insert('solution_reactions', { solution_id: solution, user_id: U, kind: 'support', created_at: early });
	// 法案：1本は採決中の新法（author）、1本は U の下書き、1本は前の会期に終わった法案
	const bill = (who: string, row: Record<string, string | number | null>) => insert('bills', { user_id: who, committee_id: 1, kind: 'amend', status: 'draft', rev: 1, next_rev: 2, title: `法案 ${who}`, affected: 'a', side_effects: 's', created_at: early, updated_at: early, ...row });
	const voting = bill('author-0001', { kind: 'enact', status: 'proposed', proposed_rev: 1, proposed_at: W.startsAt + 1, title: '新法の法案' });
	insert('bill_laws', { bill_id: voting, rev: 1, seq: 0, action: 'enact', new_title: '試験法' });
	insert('bill_changes', { bill_id: voting, rev: 1, law_seq: 0, num: '1', op: 'add', caption: '（目的）', body: JSON.stringify([{ num: 1, text: '目的', items: [] }]) });
	const draft = bill(U, {});
	run("UPDATE bills SET moderation_status = 'restored', moderation_actor = 'operator', moderation_actor_user_id = ?, moderation_changed_at = ? WHERE id = ?", U, early, draft);
	const done = bill('author-0001', { status: 'proposed', proposed_rev: 1, proposed_at: P.startsAt + 1, title: '終わった法案' });
	insert('bill_results', { session_key: P.key, bill_id: done, outcome: 'lapsed', yes: 1, no: 0, abstain: 0, ref_yes: 0, ref_no: 0, ref_abstain: 0, participants: 1, quorum: 10, rev: 1, settled_at: W.startsAt });
	insert('stance_stats', { session_key: P.key, bill_id: done, data: '{}', created_at: W.startsAt });
	insert('vote_reviews', { session_key: P.key, bill_id: done, signals: '[]', detail: '{}', status: 'noted', decided_role: 'operator', decided_by: U, decided_at: 1, created_at: 1 });
	insert('bill_reports', { bill_id: voting, user_id: U, reason: 'other', note: '私の書いた文', counted: 1, rev: 1, created_at: early });
	insert('bill_cosponsors', { bill_id: voting, user_id: U, status: 'accepted', created_at: 1, accepted_at: 1 });
	insert('bill_cosponsors', { bill_id: done, user_id: U, status: 'accepted', created_at: 1, accepted_at: 1 });
	insert('bill_cosponsors', { bill_id: draft, user_id: U, status: 'requested', created_at: 1 });
	insert('bill_withdraw_consents', { bill_id: voting, proposed_rev: 1, user_id: U, created_at: 1 });
	insert('bill_withdraw_consents', { bill_id: done, proposed_rev: 1, user_id: U, created_at: 1 });
	insert('bill_relations', { merged_bill_id: draft, origin_bill_id: done, created_at: 1 });
	insert('bill_merge_consents', { merged_bill_id: draft, origin_bill_id: done, user_id: U, rev: 1, created_at: 1 });
	insert('bill_supports', { bill_id: done, rev: 1, user_id: U, created_at: early });
	// 質疑、評価、立場
	const post = (who: string, session: string, billId: number) => insert('posts', { bill_id: billId, session_key: session, kind: 'question', user_id: who, body: `質疑 ${who}`, stance: 'for', created_at: early });
	const own = post(U, W.key, voting);
	run("UPDATE posts SET status = 'restored', status_actor = 'operator', status_actor_user_id = ?, status_changed_at = ? WHERE id = ?", U, early + 1, own);
	const asked = [post('author-0001', P.key, done), post('author-0001', P.key, done), post('author-0001', W.key, voting)];
	for (const [i, id] of asked.entries()) {
		for (const who of [U, 'voter-0', 'voter-9']) insert('post_views', { post_id: id, user_id: who, stance: who === 'voter-0' ? 'for' : 'against', created_at: early });
		insert('evaluations', { post_id: id, user_id: U, kind: 'changed', stance: 'against', created_at: early + 10 - i });
	}
	insert('post_reports', { post_id: asked[0], user_id: U, reason: 'other', note: '私の書いた文', counted: 1, created_at: early });
	insert('reports', { issue_id: other, user_id: U, reason: 'other', note: '私の書いた文', counted: 1, created_at: early + 5 });
	insert('solution_reports', { solution_id: solution, user_id: U, reason: 'other', note: '私の書いた文', counted: 1, created_at: early });
	const amendment = (who: string, billId: number, session: string) => insert('amendments', { bill_id: billId, session_key: session, user_id: who, base_rev: 1, law_seq: 0, num: '1', body: '[]', status: 'failed', created_at: 1, updated_at: 1 });
	const amended = amendment(U, done, P.key);
	run("UPDATE amendments SET moderation_status = 'restored', moderation_actor = 'operator', moderation_actor_user_id = ?, moderation_changed_at = 1 WHERE id = ?", U, amended);
	insert('amendment_reports', { amendment_id: amended, user_id: U, reason: 'other', note: '私の書いた文', counted: 1, revision: 1, created_at: 1 });
	insert('amendment_supports', { amendment_id: amended, revision: 1, user_id: U, created_at: 1 });
	insert('amendment_votes', { session_key: P.key, amendment_id: amended, user_id: U, choice: 'yes', created_at: 1, updated_at: 1 });
	const vote = (session: string, billId: number, who: string, choice: string) => insert('votes', { session_key: session, bill_id: billId, user_id: who, choice, created_at: 1, updated_at: 1 });
	vote(P.key, done, U, 'yes');
	for (const [i, who] of [...voters, U].entries()) {
		insert('actions', { kind: 'issue_post', user_id: who, ip_hash: `ip-${who}`, target_id: 1, created_at: early });
		// 今月の行動もある（次の会期の「今月の参加者」に数える）
		insert('actions', { kind: 'vote_cast', user_id: who, ip_hash: `ip-${who}`, target_id: voting, created_at: W.voteAt + 1 });
		insert('vote_assignments', { session_key: W.key, user_id: who, seq: 0, bill_id: voting, created_at: W.voteAt });
		vote(W.key, voting, who, i % 2 === 0 ? 'yes' : 'no');
		insert('stances', { session_key: W.key, bill_id: voting, user_id: who, stance: i % 2 === 0 ? 'for' : 'against', changes: 1, updated_at: W.startsAt + DAY });
	}
	// 委員会：前の会期の委員長（確定済み）で、いまの会期の候補
	insert('chair_elections', { committee_id: 1, session_key: P.key, total_votes: 1, settled_at: W.startsAt });
	const candidate = (session: string, who: string) => insert('chair_candidates', { committee_id: 1, session_key: session, user_id: who, created_at: 1 });
	const chairVote = (session: string, who: string, to: number) => insert('chair_votes', { committee_id: 1, session_key: session, user_id: who, candidate_id: to, ip_hash: `ip-${who}`, created_at: 1, updated_at: 1 });
	chairVote(P.key, U, candidate(P.key, U));
	const running = candidate(W.key, U);
	const rival = candidate(W.key, 'voter-1');
	for (const who of ['voter-2', 'voter-3']) chairVote(W.key, who, running);
	chairVote(W.key, 'voter-4', rival);
	chairVote(W.key, U, rival);
	insert('chair_terms', { committee_id: 1, session_key: W.key, user_id: U, role: 'chair', rank: 0, votes: 1, created_at: 1 });
	insert('chair_terms', { committee_id: 1, session_key: W.key, user_id: 'voter-5', role: 'director', rank: 1, votes: 1, created_at: 1 });
	insert('recall_signatures', { committee_id: 1, session_key: P.key, user_id: U, ip_hash: `ip-${U}`, created_at: 1 });
	insert('notifications', { user_id: U, kind: 'bill_passed', target_id: voting, ref_id: 0, created_at: 1 });
	insert('notification_reads', { user_id: U, read_at: 1, read_id: 1 });
	insert('bans', { user_id: U, until: 1, created_at: 1 });
	insert('suspensions', { user_id: U, reason: 'spam', days: 1, note: '本人への文', staff_note: '運営の文', source_kind: 'issue', source_id: mine, created_at: early, until: early + DAY, actor_user_id: U, lifted_at: early + 1, lifted_by: U, lift_note: '解除の文' });
	// 認証
	const log = (row: Record<string, string | number | null>) => insert('user_verification_logs', { user_id: U, actor_user_id: U, ...row });
	if (kind) {
		// 前に別の肩書で有識者の認証を受け、取り消されている
		log({ action: 'grant', kind: 'expert', display_name: '前の肩書', field: '民法', created_at: early - 50 * DAY });
		log({ action: 'revoke', kind: 'expert', display_name: '前の肩書', field: '民法', created_at: early - 40 * DAY });
		// その次に受けた認証は、期限が来て終わった（取り消されていない）
		log({ action: 'grant', kind: 'expert', display_name: '次の肩書', field: '商法', created_at: early - 30 * DAY });
		log({ action: 'grant', kind: 'expert', display_name: 'その次の肩書', field: '商法', created_at: early - 20 * DAY });
		log({ action: 'revoke', kind: 'expert', display_name: 'その次の肩書', field: '商法', created_at: early - 10 * DAY });
		log({ action: 'grant', kind, display_name: '本名 太郎', field: kind === 'expert' ? '消費者法' : null, created_at: early });
		insert('user_verifications', { user_id: U, kind, display_name: '本名 太郎', field: kind === 'expert' ? '消費者法' : null, granted_at: early, expires_at: N.endsAt, updated_at: early, op: 'x' });
		insert('issue_hirotta', { issue_id: other, user_id: U, kind: 'considering', created_at: 1 });
		insert('issue_hirotta_logs', { issue_id: other, user_id: U, kind: 'considering', action: 'add', display_name: '本名 太郎', created_at: 1 });
	} else {
		log({ action: 'grant', kind: 'legislator', display_name: 'ほかの人', created_at: 1 });
		run("UPDATE user_verification_logs SET user_id = 'voter-9'");
	}
	const election = insert('elections', { name: '選挙', notice_date: '2050-01-01', vote_date: '2050-01-02', starts_at: 1, ends_at: 2, created_by: U, created_at: 1 });
	insert('election_candidates', { election_id: election, user_id: U, created_at: 1 });
	const commentary = insert('expert_commentaries', { bill_id: done, user_id: U, body: '解説', created_at: 1 });
	insert('commentary_reports', { commentary_id: commentary, user_id: U, reason: 'other', note: '私の書いた文', counted: 1, created_at: 1 });
	const toben = (who: string, startsAt: number) => insert('toben_events', { user_id: who, target_kind: 'bill', target_id: done, title: `回 ${who}`, starts_at: startsAt, ends_at: startsAt + HOUR, created_at: 1 });
	const past = toben(U, 1);
	toben(U, N.startsAt);
	const question = insert('toben_questions', { event_id: past, user_id: U, body: '質問', created_at: 1 });
	insert('toben_answers', { question_id: question, user_id: U, body: '答弁', created_at: 1 });
	insert('toben_wants', { question_id: question, user_id: U, created_at: 1 });
	insert('toben_want_logs', { question_id: question, user_id: U, ip_hash: `ip-${U}`, op: 'add', created_at: 1 });
	insert('toben_reports', { target_kind: 'question', target_id: question, user_id: U, reason: 'other', note: '私の書いた文', counted: 1, created_at: 1 });
	insert('toben_moderation_logs', { event_id: past, target_kind: 'question', target_id: question, action: 'hide', actor: 'operator', actor_user_id: U, created_at: 1 });
	insert('invites', { code: 'AAAABBBBCCCC', created_by: U, created_at: 1, used_count: 1 });
	insert('invite_uses', { user_id: U, code: 'AAAABBBBCCCC', used_at: 1 });
	insert('invite_requirement_logs', { required: 0, actor_user_id: U, created_at: 1 });
	insert('agreements', { user_id: U, version: 'v1', agreed_at: 1 });
	return { sqlite, db };
}

const apply = (w: World, step: 1 | 2, at?: number) => {
	for (const s of taikaiSql(input(step, at)).statements) w.sqlite.exec(s);
};
/** 会期の終わりの処理。結果、反映、選挙、次の会期の「今月の参加者」 */
async function settle(w: World) {
	const now = N.startsAt + 2 * 60_000;
	await settleSession(w.db, W, P, now, null);
	await settleElection(w.db, 1, W, now, () => 0, null);
	await sessionParticipants(w.db, 1, N, W, now);
	for (const b of all(w, 'SELECT bill_id AS id FROM bill_results WHERE session_key = ?', W.key)) {
		const [bill] = all(w, 'SELECT id, proposed_at AS proposedAt FROM bills WHERE id = ?', b.id);
		await stanceStatsOf(w.db, bill, null, now);
	}
}
/** 最後まで流す */
async function finish(kind: Kind) {
	const w = world(kind);
	apply(w, 1);
	await settle(w);
	apply(w, 2);
	return w;
}
const tablesOf = (w: World): string[] => all(w, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%search%' AND name NOT LIKE '%gram%'").map((t: { name: string }) => t.name);
const dump = (w: World, tables = tablesOf(w)) => Object.fromEntries(tables.map((t) => [t, all(w, `SELECT * FROM ${t}`)]));
const handled = new Set(Object.keys(TAIKAI_COLUMNS).map((c) => c.split('.')[0]));

test('確かめ用のデータに、流した時刻で変わる値がない（あると、比べるテストがときどき落ちる）', async () => {
	const w = world('legislator');
	await settle(w);
	const recent = Date.now() - DAY;
	for (const [t, list] of Object.entries(dump(w)) as [string, Record<string, unknown>[]][]) {
		for (const row of list) for (const [c, value] of Object.entries(row)) if (typeof value === 'number') expect(value > recent && value < recent + 2 * DAY, `${t}.${c}`).toBe(false);
	}
});

describe('扱いの一覧', () => {
	test('user を参照する列は、全部に扱いが決まっている（列か表を足したら、TAIKAI_COLUMNS と docs/taikai.md を直す）', () => {
		const w = world('legislator');
		const found = tablesOf(w).flatMap((t) => {
			const foreign = all(w, `PRAGMA foreign_key_list(${t})`).filter((f: { table: string }) => f.table === 'user').map((f: { from: string }) => f.from);
			const named = all(w, `PRAGMA table_info(${t})`).map((c: { name: string }) => c.name).filter((c: string) => /(^|_)user_id$|^(created|used|decided|lifted)_by$/.test(c));
			return [...new Set([...foreign, ...named])].map((c) => `${t}.${c}`);
		});
		expect(found.sort()).toEqual(Object.keys(TAIKAI_COLUMNS).sort());
		// どの列にも、対象の人の行がある（下のテストが空の表を見ていないこと）。控えは流して初めてできる
		for (const column of found.filter((c) => c !== 'verified_speakers.user_id')) {
			const [t, c] = column.split('.');
			expect(all(w, `SELECT count(*) AS n FROM ${t} WHERE ${c} = ?`, U)[0].n, column).toBeGreaterThan(0);
		}
	});

	test.each(['legislator', 'expert'] as const)('流し終えると、消す列には行がなく、数だけ残す列は別の行に移り、残す列はそのまま（%s）', async (kind) => {
		const before = world(kind);
		const w = await finish(kind);
		const n = (x: World, column: string, id: string) => all(x, `SELECT count(*) AS n FROM ${column.split('.')[0]} WHERE ${column.split('.')[1]} = ?`, id)[0].n;
		for (const [column, how] of Object.entries(TAIKAI_COLUMNS)) {
			if (how === 'record') continue;
			if (how === 'count') expect([n(w, column, U), n(w, column, ROW2)], column).toEqual([0, n(before, column, U)]);
			else if (how === 'keep') expect(n(w, column, U), column).toBe(n(before, column, U));
			else if (how === 'erase') expect(n(w, column, U), column).toBe(0);
		}
		expect(n(w, 'chair_candidates.user_id', U)).toBe(1);
		expect(all(w, 'SELECT name, name_key, name_changed_at, email, email_verified, image, role, created_at, updated_at FROM user WHERE id = ?', U)).toEqual([{ name: '退会したユーザー482913', name_key: null, name_changed_at: null, email: 'taikai-d-abc123@users.invalid', email_verified: 0, image: null, role: null, created_at: 0, updated_at: 0 }]);
		// 控えのほかには、氏名、提供元の番号、表示名、書いた説明、回線のどれも残らない
		const rest = JSON.stringify(dump(w, tablesOf(w).filter((t) => t !== 'verified_speakers')));
		for (const secret of ['本名', '前の肩書', '次の肩書', 'google-12345', '参加者123456', 'さくらもち', 'まえのなまえ', '私の書いた文', '本人への文', '運営の文', '解除の文', `ip-${U}`]) expect(rest, secret).not.toContain(secret);
	});
});

describe('変わらないもの', () => {
	test('途中で退会しても、結果、反映、分布、今月の参加者、公開の数と並びは、退会しなかったときと同じ', async () => {
		const stay = world(null);
		await settle(stay);
		const gone = await finish(null);
		// 退会で触る表のほかは、1行も変わらない（結果、IF世界、分布、定足数など）
		const untouched = tablesOf(stay).filter((t) => !handled.has(t) && t !== 'user' && t !== 'chair_elections');
		expect(untouched).toEqual(expect.arrayContaining(['bill_results', 'if_laws', 'stance_stats', 'session_participants', 'bill_laws', 'bill_changes']));
		expect(dump(gone, untouched)).toEqual(dump(stay, untouched));
		expect(all(gone, 'SELECT outcome, yes, no FROM bill_results WHERE session_key = ?', W.key)).toEqual([{ outcome: 'passed', yes: 6, no: 5 }]);
		expect(all(gone, 'SELECT count(*) AS n FROM if_laws')).toEqual([{ n: 1 }]);

		const views = async (w: World) => ({
			results: [await sessionResults(w.db, P), await sessionResults(w.db, W)],
			scores: [[...(await sessionPostScores(w.db, P.key))], [...(await sessionPostScores(w.db, W.key))]],
			replay: [await replayOf(w.db, P), await replayOf(w.db, W)],
			mirror: (await mirrorSession(w.db, W.key, SECOND)) ?? null,
			rising: (await listIssues(w.db, { filter: 'all', sort: 'rising', page: 1 } as never, null, SECOND)).rows,
			afterRestore: (await reportedIssues(w.db, null)).map((r) => [r.id, r.total, r.counted, r.afterRestore]),
			supports: await billSupportState(w.db, 3, 1, null),
			suspensions: await suspensionCounts(w.db, SECOND, null)
		});
		expect(await views(gone)).toEqual(await views(stay));
		expect((await views(gone)).afterRestore).toEqual([[2, 1, 1, 1]]);
		expect((await views(gone)).rising.find((r: { id: number }) => r.id === 2)).toMatchObject({ supports: 1 });
	});

	test('議員が退会しても、次の会期の「今月の参加者」に入らない', async () => {
		const stay = world('legislator');
		const gone = world('legislator');
		apply(gone, 1);
		const count = (w: World) => sessionParticipants(w.db, 1, N, W, N.startsAt + HOUR);
		expect(await count(gone)).toBe(await count(stay));
		expect(await count(gone)).toBe(10);
	});
});

describe('会期の途中の退会', () => {
	test('委員長の権限はすぐなくなって理事が代行でき、解任とは記録しない。候補は消えて、票を入れた人に知らせる', async () => {
		const w = world(null);
		expect(await chairPowerOf(w.db, U, FIRST, null)).toBe('chair');
		apply(w, 1);
		expect([await chairPowerOf(w.db, U, FIRST + 1, null), await chairPowerOf(w.db, 'voter-5', FIRST + 1, null)]).toEqual([null, 'director']);
		expect(all(w, "SELECT recalled_at AS r FROM chair_terms WHERE user_id = ?", U)).toEqual([{ r: null }]);
		expect((await notificationPage(w.db, 'voter-2', FIRST + 1, null, 1)).items.map((i) => i.kind)).toContain('chair_vote_removed');
		await settle(w);
		expect(all(w, "SELECT user_id AS u FROM chair_terms WHERE session_key = ? AND role = 'chair'", N.key)).toEqual([{ u: 'voter-1' }]);
	});

	test('結果の出ていない法案の共同提出者から抜け、終わった法案の記録は残る。これからの答弁イベントだけを取り消す', () => {
		const w = world('legislator');
		apply(w, 1);
		expect(all(w, 'SELECT bill_id AS b, status AS s FROM bill_cosponsors WHERE user_id = ? ORDER BY bill_id', U)).toEqual([{ b: 1, s: 'left' }, { b: 3, s: 'accepted' }]);
		expect(all(w, 'SELECT bill_id AS b FROM bill_withdraw_consents WHERE user_id = ?', U)).toEqual([{ b: 3 }]);
		expect(all(w, 'SELECT id, cancelled_at AS c FROM toben_events ORDER BY id')).toEqual([{ id: 1, c: null }, { id: 2, c: FIRST }]);
	});
});

describe('会期の途中の退会：確定の遅れた選挙と、提出者の同意', () => {
	test('前の会期の選挙がまだ確定していなければ、その立候補と入った票も消す', () => {
		const w = world(null);
		w.sqlite.exec(`DELETE FROM chair_elections WHERE session_key = '${P.key}'; UPDATE chair_votes SET user_id = 'voter-6' WHERE session_key = '${P.key}'`);
		const made = taikaiSql(input(1));
		apply(w, 1);
		expect(all(w, 'SELECT session_key AS s FROM chair_candidates WHERE user_id = ?', U)).toEqual([]);
		expect(all(w, 'SELECT count(*) AS n FROM chair_votes WHERE session_key = ?', P.key)).toEqual([{ n: 0 }]);
		expect(all(w, "SELECT count(*) AS n FROM notifications WHERE user_id = 'voter-6' AND kind = 'chair_vote_removed'")).toEqual([{ n: 1 }]);
		expect(made.after.some((c) => all(w, c.sql).length > 0)).toBe(false);
	});

	test('提出者本人の撤回と統合の同意、統合案の共同提出者の席は残す（残りの人だけで、撤回と統合ができるように）', () => {
		const w = world(null);
		// U が提出して審議中の法案（4）と、それをまとめる、ほかの人の統合案（5）
		w.sqlite.exec(`INSERT INTO bills (id, user_id, committee_id, kind, status, rev, next_rev, title, affected, side_effects, proposed_rev, proposed_at, created_at, updated_at) VALUES (4, '${U}', 1, 'amend', 'proposed', 1, 2, 'U の法案', 'a', 's', 1, ${W.startsAt + 1}, 1, 1), (5, 'author-0001', 1, 'amend', 'draft', 1, 2, '統合案', 'a', 's', NULL, NULL, 1, 1);
			INSERT INTO bill_withdraw_consents (bill_id, proposed_rev, user_id, created_at) VALUES (4, 1, '${U}', 1);
			INSERT INTO bill_relations (merged_bill_id, origin_bill_id, created_at) VALUES (5, 4, 1), (5, 1, 1);
			INSERT INTO bill_merge_consents (merged_bill_id, origin_bill_id, user_id, rev, created_at) VALUES (5, 4, '${U}', 1, 1), (5, 1, '${U}', 1, 1);
			INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (5, '${U}', 'accepted', 1, 1)`);
		const made = taikaiSql(input(1));
		apply(w, 1);
		expect(all(w, 'SELECT bill_id AS b FROM bill_withdraw_consents WHERE user_id = ? ORDER BY bill_id', U)).toEqual([{ b: 3 }, { b: 4 }]);
		// 共同提出者としての同意（元の法案 1）は消える
		expect(all(w, 'SELECT origin_bill_id AS o FROM bill_merge_consents WHERE user_id = ? AND merged_bill_id = 5', U)).toEqual([{ o: 4 }]);
		expect(all(w, 'SELECT status AS s FROM bill_cosponsors WHERE user_id = ? AND bill_id = 5', U)).toEqual([{ s: 'accepted' }]);
		expect(made.after.some((c) => all(w, c.sql).length > 0)).toBe(false);
	});
});

describe('会期の途中の退会：発議し直した法案', () => {
	test('要調整で発議し直した審議中の法案は、前の会期の結果があっても、共同提出者から抜ける', () => {
		const w = world(null);
		// 前の会期に結果が出て、直していまの会期に発議し直した法案（saveAdjustedBill の形）
		w.sqlite.exec(`UPDATE bills SET proposed_at = ${W.startsAt + 1} WHERE id = 3; UPDATE bill_results SET settled_at = ${P.endsAt} WHERE bill_id = 3`);
		const made = taikaiSql(input(1));
		apply(w, 1);
		expect(all(w, 'SELECT status AS s FROM bill_cosponsors WHERE user_id = ? AND bill_id = 3', U)).toEqual([{ s: 'left' }]);
		expect(all(w, 'SELECT count(*) AS n FROM bill_withdraw_consents WHERE user_id = ? AND bill_id = 3', U)).toEqual([{ n: 0 }]);
		expect(made.after.some((c) => all(w, c.sql).length > 0)).toBe(false);
	});
});

describe('議員・有識者の控え', () => {
	test('1回目の途中で認証が延びても、流し直せば進み、控えは新しい期限になる', async () => {
		const w = world('legislator');
		const { statements } = taikaiSql(input(1));
		w.sqlite.exec(statements[0]);
		expect(await changeVerification(w.db, 'renew', U, 'op-000001', FIRST)).toBe(true);
		const [{ e }] = all(w, 'SELECT expires_at AS e FROM user_verifications WHERE user_id = ?', U);
		expect(e).not.toBe(N.endsAt);
		apply(w, 1);
		expect(all(w, 'SELECT display_name AS d FROM user_verifications WHERE user_id = ?', U)).toEqual([{ d: '退会したユーザー' }]);
		expect(all(w, "SELECT expires_at AS e FROM verified_speakers WHERE display_name = '本名 太郎'")).toEqual([{ e }]);
	});

	test('1回目の途中で認証が取り消されたら、流し直しで控えに取り消しの日が入る', async () => {
		const w = world('legislator');
		w.sqlite.exec(taikaiSql(input(1)).statements[0]);
		expect(await changeVerification(w.db, 'revoke', U, 'op-000001', FIRST)).toBe(true);
		apply(w, 1);
		expect(all(w, "SELECT revoked_at AS r FROM verified_speakers WHERE display_name = '本名 太郎'")).toEqual([{ r: FIRST }]);
	});

	test('1回目のあとで認証の期限が変わっていても、2回目は進む', async () => {
		const w = world('legislator');
		apply(w, 1);
		w.sqlite.exec(`UPDATE user_verifications SET expires_at = expires_at + ${DAY} WHERE user_id = '${U}'`);
		await settle(w);
		apply(w, 2);
		expect(all(w, 'SELECT email AS e FROM user WHERE id = ?', U)).toEqual([{ e: 'taikai-d-abc123@users.invalid' }]);
	});

	test('退会した人には、認証が切れていても、新しく付けられない', async () => {
		const w = world(null);
		apply(w, 1);
		const [{ name }] = all(w, 'SELECT name FROM user WHERE id = ?', U) as { name: string }[];
		const before = JSON.stringify(dump(w));
		expect(await grantVerification(w.db, { target: name, kind: 'legislator', name: '別の氏名', field: null }, 'op-000001', FIRST)).toEqual({ ok: false, error: 'noUser' });
		expect(JSON.stringify(dump(w))).toBe(before);
	});

	test('退会した人は、運営の認証の一覧に出ず、延長も取り消しもできない', async () => {
		const w = world('legislator');
		expect((await activeVerificationList(w.db, FIRST)).map((v) => v.userId)).toEqual([U]);
		apply(w, 1);
		expect(await activeVerificationList(w.db, FIRST)).toEqual([]);
		const before = JSON.stringify(dump(w));
		for (const action of ['renew', 'revoke'] as const) expect(await changeVerification(w.db, action, U, 'op-000001', FIRST), action).toBe(false);
		expect(JSON.stringify(dump(w))).toBe(before);
	});

	test.each(['legislator', 'expert'] as const)('退会のあとも、控えの内部の番号から、だれの発言かをたどれる（%s）', async (kind) => {
		const w = await finish(kind);
		const early = P.startsAt + DAY;
		expect(all(w, 'SELECT user_id, kind, display_name, field, granted_at, expires_at, revoked_at, withdrawn_at FROM verified_speakers ORDER BY granted_at')).toEqual([
			{ user_id: U, kind: 'expert', display_name: '前の肩書', field: '民法', granted_at: early - 50 * DAY, expires_at: null, revoked_at: early - 40 * DAY, withdrawn_at: FIRST },
			// 取り消しは、次の付与より前のものだけを結び付ける
			{ user_id: U, kind: 'expert', display_name: '次の肩書', field: '商法', granted_at: early - 30 * DAY, expires_at: null, revoked_at: null, withdrawn_at: FIRST },
			{ user_id: U, kind: 'expert', display_name: 'その次の肩書', field: '商法', granted_at: early - 20 * DAY, expires_at: null, revoked_at: early - 10 * DAY, withdrawn_at: FIRST },
			{ user_id: U, kind, display_name: '本名 太郎', field: kind === 'expert' ? '消費者法' : null, granted_at: early, expires_at: N.endsAt, revoked_at: null, withdrawn_at: FIRST }
		]);
		const said = (table: string, column: string) => all(w, `SELECT DISTINCT s.user_id AS u FROM verified_speakers s JOIN ${table} t ON t.user_id = s.user_id WHERE s.display_name = '本名 太郎' AND t.${column} IS NOT NULL`);
		for (const [table, column] of [['posts', 'body'], ['expert_commentaries', 'body'], ['toben_answers', 'body'], ['issues', 'title'], ['bills', 'title']]) expect(said(table, column), table).toEqual([{ u: U }]);
		// 票と評価はたどれない
		for (const table of ['votes', 'evaluations', 'issue_supports', 'stances']) expect(all(w, `SELECT count(*) AS n FROM ${table} t JOIN verified_speakers s ON s.user_id = t.user_id`)[0].n, table).toBe(0);
		// 公開の記録には、氏名が出ない
		expect(JSON.stringify(await verificationLogPage(w.db, 1, SECOND))).not.toMatch(/本名|の肩書/);
	});

	test('一般の参加者の控えは作られない', async () => {
		expect(all(await finish(null), 'SELECT count(*) AS n FROM verified_speakers')).toEqual([{ n: 0 }]);
	});

	test('控えの列は決めたものだけ。読むファイルは、表の定義と退会の SQL だけ（画面から読まない）', () => {
		expect(all(world(null), "SELECT name FROM pragma_table_info('verified_speakers')").map((c: { name: string }) => c.name)).toEqual(['id', 'user_id', 'kind', 'display_name', 'field', 'granted_at', 'expires_at', 'revoked_at', 'withdrawn_at']);
		const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
		const readers = [...walk('src'), ...walk('scripts')].filter((f) => /\.(ts|svelte|mjs)$/.test(f) && !f.endsWith('.test.ts') && /verified_speakers|verifiedSpeakers/.test(readFileSync(f, 'utf8')));
		expect(readers.sort()).toEqual(['src/lib/db/schema.ts', 'src/lib/db/taikai.ts']);
	});
});

describe('流し方', () => {
	test.each([1, 2] as const)('%i回目は、どの文のあとで止めて流し直しても、同じ結果になる', async (step) => {
		const ready = async () => {
			const w = world('legislator');
			if (step === 2) {
				apply(w, 1);
				await settle(w);
			}
			return w;
		};
		const { statements } = taikaiSql(input(step));
		const once = await ready();
		apply(once, step);
		const want = JSON.stringify(dump(once));
		for (let stop = 1; stop <= statements.length; stop++) {
			const w = await ready();
			for (const s of statements.slice(0, stop)) w.sqlite.exec(s);
			apply(w, step);
			expect(JSON.stringify(dump(w)), statements[stop - 1].slice(0, 80)).toBe(want);
		}
	}, 120_000);

	test('準備ができていなければ、2回目を流しても何も変わらない：1回目の前、結果の前、参加者を数える前、確認中、分布の前', async () => {
		const unchanged = async (prepare: (w: World) => Promise<void> | void) => {
			const w = world(null);
			await prepare(w);
			const before = JSON.stringify(dump(w));
			apply(w, 2);
			return JSON.stringify(dump(w)) === before;
		};
		const until = async (w: World) => (apply(w, 1), await settle(w));
		expect(await unchanged(settle), '1回目の前').toBe(true);
		expect(await unchanged((w) => apply(w, 1)), '結果の前').toBe(true);
		for (const sql of [`DELETE FROM session_participants WHERE session_key = '${N.key}'`, `INSERT INTO vote_reviews (session_key, bill_id, signals, detail, status, created_at) VALUES ('${W.key}', 1, '[]', '{}', 'open', 1)`, `INSERT INTO vote_reviews (session_key, bill_id, signals, detail, status, created_at) VALUES ('${W.key}', 2, '[]', '{}', 'open', 1)`, `DELETE FROM stance_stats WHERE session_key = '${W.key}'`, `DELETE FROM chair_elections WHERE session_key = '${W.key}'`]) {
			expect(await unchanged(async (w) => (await until(w), void w.sqlite.exec(sql))), sql.slice(0, 50)).toBe(true);
		}
		expect(await unchanged(until)).toBe(false);
	});

	test('次の会期が終わるまで「今月の参加者」が数えられなかったときは、その会期の結果を待つ法案がなければ、2回目が動く', async () => {
		const late = sessionAt(N.endsAt, null).startsAt + DAY;
		const run = async (waiting: boolean) => {
			const w = world(null);
			apply(w, 1);
			await settle(w);
			w.sqlite.exec(`DELETE FROM session_participants WHERE session_key = '${N.key}'`);
			if (waiting) w.sqlite.exec(`INSERT INTO bills (id, user_id, committee_id, kind, status, rev, next_rev, title, affected, side_effects, proposed_rev, proposed_at, created_at, updated_at) VALUES (9, 'author-0001', 1, 'amend', 'proposed', 1, 2, '次の会期の法案', 'a', 's', 1, ${N.startsAt + 1}, 1, 1)`);
			for (const s of taikaiSql({ ...input(2), madeAt: late }).statements) w.sqlite.exec(s);
			return all(w, 'SELECT count(*) AS n FROM actions WHERE user_id = ?', U)[0].n;
		};
		expect(await run(true)).not.toBe(0);
		expect(await run(false)).toBe(0);
	});

	test('委員会が増えても、全体の「今月の参加者」（委員会1の行）だけを待つ。次の会期も終わっていれば、どの委員会の法案でも結果を待つ（docs/spec/251.md）', async () => {
		const actionsOf = (w: World) => all(w, 'SELECT count(*) AS n FROM actions WHERE user_id = ?', U)[0].n;
		const divided = () => {
			const w = world(null);
			apply(w, 1);
			w.sqlite.exec("INSERT INTO committees (id, name, created_at) VALUES (2, '2つ目', 0)");
			return w;
		};
		const w = divided();
		await settle(w);
		apply(w, 2);
		expect(actionsOf(w)).toBe(0);

		// 委員会1の行がなく、集計を待つのが2つ目の委員会の法案だけ
		const late = divided();
		await settle(late);
		late.sqlite.exec(`DELETE FROM session_participants WHERE session_key = '${N.key}'`);
		late.sqlite.exec(`INSERT INTO bills (id, user_id, committee_id, kind, status, rev, next_rev, title, affected, side_effects, proposed_rev, proposed_at, created_at, updated_at) VALUES (9, 'author-0001', 2, 'amend', 'proposed', 1, 2, '次の会期の法案', 'a', 's', 1, ${N.startsAt + 1}, 1, 1)`);
		for (const s of taikaiSql({ ...input(2), madeAt: sessionAt(N.endsAt, null).startsAt + DAY }).statements) late.sqlite.exec(s);
		expect(actionsOf(late)).not.toBe(0);
	});

	test('分布がまだない法案は、会期も出す（発議し直した法案は、/toukei のその会期で作る）', async () => {
		const w = world(null);
		apply(w, 1);
		await settle(w);
		w.sqlite.exec(`DELETE FROM stance_stats WHERE session_key = '${W.key}'`);
		const [check] = taikaiSql(input(2)).before.filter((c) => c.what.includes('分布'));
		expect(check.what).toContain('/toukei?kaiki=');
		expect(all(w, check.sql)).toEqual([{ session_key: W.key, bill_id: 1 }]);
	});

	test.each(['verified_speakers', 'user_name_logs'])('控えか、前の名前の表がまだない DB では、流す前の確かめに出る（%s）', (table) => {
		const w = world(null);
		const missing = (made: { before: { what: string; sql: string }[] }) => made.before.filter((c) => c.what.includes('マイグレーション')).flatMap((c) => all(w, c.sql));
		const makes = [() => taikaiSql(input(1)), () => shirabeSql({ user: U, madeAt: FIRST, identity: 'login' })];
		for (const make of makes) expect(missing(make())).toEqual([]);
		w.sqlite.exec(`DROP TABLE ${table}`);
		for (const make of makes) expect(missing(make())).toHaveLength(1);
	});

	test('流し直し用のファイルには、過ぎた期限を書かない', () => {
		const { header } = taikaiSql({ ...input(1, FIRST + 3 * DAY), retry: true });
		expect(header).not.toMatch(/流す期限|作り直す/);
		expect(header).toMatch(/流し直し用/);
	});

	test('作った時刻は、引数で変えられない（時期の確かめを外せないように）', () => {
		const out = mkdtempSync(join(tmpdir(), 'taikai-'));
		try {
			const run = (...more: string[]) => spawnSync('node_modules/.bin/tsx', ['scripts/taikai-sql.ts', '--shirabe', '--user', U, '--honnin', 'login', '--out', join(out, 'x'), ...more], { encoding: 'utf8' });
			expect(run('--made-at', '2050-01-01T00:00:00+09:00').status).toBe(2);
			expect(existsSync(join(out, 'x'))).toBe(false);
			expect(run().status).toBe(0);
		} finally {
			rmSync(out, { recursive: true });
		}
	}, 60_000);

	test('バックアップから戻す2つの手順の両方に、退会のやり直しへの案内がある', () => {
		const [, a, b] = readFileSync('docs/backup.md', 'utf8').split(/^## [AB]\. /m);
		for (const part of [a, b]) expect(part).toContain('taikai.md#バックアップから戻したとき');
	});

	/** 「流したあと」の確かめが、1つでも行を返すか */
	const remains = (w: World, made: { after: { sql: string }[] }) => made.after.some((c) => all(w, c.sql).length > 0);
	const ready = async (step: 1 | 2, kind: Kind) => {
		const w = world(kind);
		if (step === 2) {
			apply(w, 1);
			await settle(w);
			// 1回目のあとで、また届いた知らせ（2回目の条件にはせず、2回目で消す）
			w.sqlite.exec(`INSERT INTO notifications (user_id, kind, target_id, ref_id, created_at) VALUES ('${U}', 'bill_passed', 1, 9, 1); INSERT INTO notification_reads (user_id, read_at, read_id) VALUES ('${U}', 1, 1)`);
		}
		return w;
	};

	test.each([1, 2] as const)('%i回目は、どの1文が抜けても、どの文の前で止めても、あとの確かめが0件にならない', async (step) => {
		const made = taikaiSql(input(step));
		const missed: string[] = [];
		for (const [i, statement] of made.statements.entries()) {
			let caught = false;
			for (const kind of ['legislator', 'expert'] as const) {
				const skipped = await ready(step, kind);
				const run = () => made.statements.filter((_, at) => at !== i).forEach((s) => skipped.sqlite.exec(s));
				try {
					run();
				} catch {
					// 行2がないと、移す文が外部キーで失敗する。そこで止まったものとして見る
				}
				caught ||= remains(skipped, made);
				const stopped = await ready(step, kind);
				for (const s of made.statements.slice(0, i)) stopped.sqlite.exec(s);
				expect(remains(stopped, made), `${i}文目の前で止めた：${statement.slice(0, 90)}`).toBe(true);
			}
			if (!caught) missed.push(statement.slice(0, 120));
		}
		expect(missed).toEqual([]);
		for (const kind of ['legislator', 'expert', null] as const) {
			const w = await ready(step, kind);
			apply(w, step);
			expect(remains(w, made), String(kind)).toBe(false);
		}
	}, 170_000);

	test('1回目のどの1文が抜けても、2回目は何も変えない', async () => {
		const { statements } = taikaiSql(input(1));
		const passed: string[] = [];
		for (const [i, statement] of statements.entries()) {
			let blocked = false;
			for (const kind of ['legislator', 'expert'] as const) {
				const w = world(kind);
				for (const s of statements.filter((_, at) => at !== i)) w.sqlite.exec(s);
				await settle(w);
				const before = JSON.stringify(dump(w));
				apply(w, 2);
				blocked ||= JSON.stringify(dump(w)) === before;
			}
			if (!blocked) passed.push(statement.slice(0, 120));
		}
		expect(passed).toEqual([]);
	}, 170_000);

	test('済んだ人に1回目をもう一度流しても、作り直したファイルでも、何も変わらない', async () => {
		const w = await finish('legislator');
		const before = JSON.stringify(dump(w));
		apply(w, 1);
		for (const s of taikaiSql({ ...input(1, SECOND + DAY), withdrawnAt: SECOND + DAY, number: 111111, token: 'zzz999' }).statements) w.sqlite.exec(s);
		expect(JSON.stringify(dump(w))).toBe(before);
	});

	test('1回目では、登録の日時と、メールの確かめの印を変えない', () => {
		const w = world(null);
		w.sqlite.exec(`UPDATE user SET email_verified = 1 WHERE id = '${U}'`);
		const of = () => all(w, 'SELECT email_verified, created_at, updated_at FROM user WHERE id = ?', U);
		const before = of();
		apply(w, 1);
		expect(of()).toEqual(before);
	});

	test('D1 で動く形（UNION は5つまで）。前の確かめは、伝えることと、待つことを返す', async () => {
		const [one, two] = [taikaiSql(input(1)), taikaiSql(input(2))];
		const who = { user: U, madeAt: FIRST, identity: 'login' } as const;
		for (const sql of [one, two, rirekiSql(who), shirabeSql(who)].flatMap((m) => [...m.before.map((c) => c.sql), ...m.after.map((c) => c.sql), ...m.statements])) {
			expect((sql.match(/\bUNION\b/g) ?? []).length, sql.slice(0, 60)).toBeLessThan(5);
			// D1 の1文の長さの上限は 100KB
			expect(sql.length).toBeLessThan(50_000);
		}
		const w = world('legislator');
		const found = (made: { before: { what: string; sql: string }[] }) => made.before.filter((c) => all(w, c.sql).length > 0).map((c) => c.what);
		expect(shirabeSql(who).statements).toEqual([]);
		const told = found(shirabeSql(who)).join();
		for (const word of ['対象の人', '委員長・理事', '立候補', '認証']) expect(told).toContain(word);
		expect(found(two).length).toBeGreaterThan(0);
		apply(w, 1);
		await settle(w);
		expect(found(two)).toEqual([]);
	});

	test('本人の確かめ方で、流す前に見ることの文が変わる', () => {
		for (const make of [(identity: 'login' | 'records') => taikaiSql({ ...input(1), identity }), (identity: 'login' | 'records') => rirekiSql({ user: U, madeAt: FIRST, identity }), (identity: 'login' | 'records') => shirabeSql({ user: U, madeAt: FIRST, identity })]) {
			expect(make('login').before[0].what).toContain('件名の「ログイン中：」');
			expect(make('records').before[0].what).not.toContain('件名の「ログイン中：」');
			expect(make('records').before[0].what).toContain('照らし合わせ');
		}
	});

	test('ほかの人の行は変わらない', async () => {
		const stay = world(null);
		await settle(stay);
		const gone = await finish(null);
		for (const t of ['votes', 'stances', 'evaluations', 'post_views', 'issue_supports', 'actions', 'vote_assignments', 'posts', 'issues', 'user']) {
			const others = (w: World) => all(w, `SELECT * FROM ${t} WHERE ${t === 'user' ? 'id' : 'user_id'} NOT IN (?, ?)`, U, ROW2);
			expect(others(gone), t).toEqual(others(stay));
		}
	});

	test('先頭のコメントに、内部の番号、何回目、いつまでに流すかを書く。氏名と表示名は書かない', () => {
		const first = taikaiSql(input(1));
		expect(first.header).toContain(U);
		expect(first.header).toMatch(/1回目/);
		// 作った時刻と、退会の時刻を分ける。1回目は、退会の時刻から24時間のうちに流す
		expect(first.header).toMatch(/作った時刻：2050-05-23 23:00/);
		expect(first.header).toMatch(/退会の時刻：2050-05-24 00:00/);
		expect(first.header).toMatch(/流す期限：2050-05-25 00:00/);
		expect(taikaiSql(input(2)).header).toMatch(/2回目[\s\S]*流す期限：2050-07-01 00:00/);
		expect(first.header + first.statements.join()).not.toMatch(/本名|参加者123456|さくらもち|まえのなまえ/);
		// 2回目に作る行と元の人の対応を、1回目のファイルに残さない
		expect(first.statements.join() + first.header).not.toContain(ROW2);
	});

	test('形の違う値と、時期の違う2回目を断る', () => {
		for (const user of ['', 'short', "x' OR '1'='1", 'a b c d e f g h', '参加者123456', 'x'.repeat(65), 'target-user\n0001']) expect(() => taikaiSql({ ...input(1), user }), user).toThrow();
		for (const bad of [{ step: 3 }, { madeAt: NaN }, { withdrawnAt: NaN }, { withdrawnAt: undefined }, { identity: 'mail' }, { number: 1 }, { number: 1.5 }, { token: "a'b" }, { row2: "x'" }]) expect(() => taikaiSql({ ...input(2), ...bad } as TaikaiInput), JSON.stringify(bad)).toThrow();
		expect(() => taikaiSql({ ...input(2), row2: U })).toThrow();
		expect(() => taikaiSql(input(2, N.startsAt + DAY - 1))).toThrow(/2日/);
		expect(() => taikaiSql(input(2, FIRST))).toThrow();
		// 遅れても流せる（消すべきものが残り続けないように）。期限は、作った時刻の会期の終わりになる
		expect(taikaiSql(input(2, N.endsAt)).header).toMatch(/2050-08-01 00:00/);
		// 1回目：退会の時刻は、作った時刻の前後24時間。前の時刻を使うのは、流し直しのときだけ
		expect(() => taikaiSql(input(1, FIRST - DAY - 1))).toThrow(/24時間/);
		expect(() => taikaiSql(input(1, FIRST + DAY + 1))).toThrow(/流し直し/);
		const again = taikaiSql({ ...input(1, FIRST + 3 * DAY), retry: true });
		expect(again.header).toMatch(/退会の時刻：2050-05-24 00:00/);
		expect(again.statements).toEqual(taikaiSql(input(1)).statements);
	});

	test('会期の終わりをまたぐ1回目は、会期の終わりまでに流す', () => {
		const late = W.endsAt - HOUR;
		expect(taikaiSql({ ...input(1, late), withdrawnAt: late }).header).toMatch(/流す期限：2050-06-01 00:00/);
	});

	// 決まりそのもの（isOutside と作業ツリー）は src/lib/deploy/launch.test.ts
	test('書き出す先は、リポジトリの外だけ。ほかの作業ツリーの中も、中を指すリンクも断る', () => {
		const out = mkdtempSync(join(tmpdir(), 'taikai-'));
		try {
			mkdirSync(join(out, 'tree'));
			writeFileSync(join(out, 'tree/.git'), 'gitdir: x');
			symlinkSync(process.cwd(), join(out, 'link'), 'junction');
			for (const inside of [join(process.cwd(), '..taikai-x'), join(out, 'tree/x'), join(out, 'link/taikai-x')]) {
				const r = spawnSync('node_modules/.bin/tsx', ['scripts/taikai-sql.ts', '--shirabe', '--user', U, '--honnin', 'login', '--out', inside], { encoding: 'utf8' });
				expect([r.status, existsSync(inside)], inside).toEqual([2, false]);
				expect(r.stderr).toContain('リポジトリの外');
			}
		} finally {
			rmSync(out, { recursive: true });
		}
	}, 60_000);

});

describe('票の履歴だけを消す（設計書の EE）', () => {
	const rireki = (w: World, at: number) => {
		for (const s of rirekiSql({ user: U, madeAt: at, identity: 'login' }).statements) w.sqlite.exec(s);
	};
	const left = (w: World) => ['votes', 'amendment_votes', 'stances', 'stance_log'].map((t) => all(w, `SELECT count(*) AS n FROM ${t} WHERE user_id = ?`, U)[0].n);

	test('結果の出た会期の票と立場だけを消す。採決中の分、割り当て、行動の記録、アカウントは残る', async () => {
		const w = world(null);
		const before = dump(w);
		rireki(w, FIRST);
		expect(left(w)).toEqual([1, 0, 1, 1]);
		expect(all(w, 'SELECT session_key AS s FROM votes WHERE user_id = ?', U)).toEqual([{ s: W.key }]);
		const same = tablesOf(w).filter((t) => !['votes', 'amendment_votes', 'stances', 'stance_log'].includes(t));
		expect(dump(w, same)).toEqual(Object.fromEntries(same.map((t) => [t, before[t]])));
	});

	// 決まった分だけを消すと「割り当ての全部に投票」を満たさなくなり、残した票が参考の票に変わる
	test.each([
		['票', `INSERT INTO votes (session_key, bill_id, user_id, choice, created_at, updated_at) VALUES ('${W.key}', 2, '${U}', 'yes', 1, 1)`],
		['立場', `INSERT INTO stances (session_key, bill_id, user_id, stance, changes, updated_at) VALUES ('${W.key}', 2, '${U}', 'for', 1, 1)`],
		['修正案の票', `INSERT INTO amendments (id, bill_id, session_key, user_id, base_rev, law_seq, num, body, status, created_at, updated_at) VALUES (90, 2, '${W.key}', 'author-0001', 1, 0, '1', '[]', 'failed', 1, 1); INSERT INTO amendment_votes (session_key, amendment_id, user_id, choice, created_at, updated_at) VALUES ('${W.key}', 90, '${U}', 'yes', 1, 1)`],
		['割り当て', `INSERT INTO vote_assignments (session_key, user_id, seq, bill_id, created_at) VALUES ('${W.key}', '${U}', 1, 2, 1)`]
	])('同じ会期に、まだ決まっていない法案（%s）があれば、その会期の分は1つも消さず、流す前の確かめに出る', async (_, sql) => {
		const w = world(null);
		await settle(w);
		w.sqlite.exec(sql);
		const mine = () => ['votes', 'amendment_votes', 'stances', 'stance_log'].map((t) => all(w, `SELECT * FROM ${t} WHERE user_id = ? AND session_key = ?`, U, W.key));
		const before = mine();
		const waiting = () => rirekiSql({ user: U, madeAt: SECOND, identity: 'login' }).before.slice(1).flatMap((c) => all(w, c.sql));
		expect(waiting()).toEqual([{ session_key: W.key, bill_id: 2 }]);
		rireki(w, SECOND);
		expect(mine()).toEqual(before);
		// 前の会期の分は、決まっているので消える
		expect(all(w, 'SELECT count(*) AS n FROM votes WHERE user_id = ? AND session_key = ?', U, P.key)).toEqual([{ n: 0 }]);
		// 決まれば、全部消える
		w.sqlite.exec(`INSERT INTO bill_results (session_key, bill_id, outcome, yes, no, abstain, ref_yes, ref_no, ref_abstain, participants, quorum, rev, settled_at) VALUES ('${W.key}', 2, 'lapsed', 1, 0, 0, 0, 0, 0, 1, 10, 1, 1); INSERT INTO stance_stats (session_key, bill_id, data, created_at) VALUES ('${W.key}', 2, '{}', 1)`);
		expect(waiting()).toEqual([]);
		rireki(w, SECOND);
		expect(left(w)).toEqual([0, 0, 0, 0]);
	});

	test('会期の結果と分布が決まったあとなら全部消え、結果も分布も変わらない。流し直しても同じ', async () => {
		const stay = world(null);
		await settle(stay);
		const w = world(null);
		await settle(w);
		rireki(w, SECOND);
		rireki(w, SECOND);
		expect(left(w)).toEqual([0, 0, 0, 0]);
		// どの1文が抜けても、あとの確かめに出る（修正案の票も）
		const made = rirekiSql({ user: U, madeAt: SECOND, identity: 'login' });
		for (const [i] of made.statements.entries()) {
			const partial = world(null);
			await settle(partial);
			for (const s of made.statements.filter((_, at) => at !== i)) partial.sqlite.exec(s);
			expect(made.after.some((c) => all(partial, c.sql).length > 0), made.statements[i].slice(0, 60)).toBe(true);
		}
		expect(made.after.some((c) => all(w, c.sql).length > 0)).toBe(false);
		const same = tablesOf(w).filter((t) => !['votes', 'amendment_votes', 'stances', 'stance_log'].includes(t));
		expect(dump(w, same)).toEqual(dump(stay, same));
		const [bill] = all(w, 'SELECT id, proposed_at AS proposedAt FROM bills WHERE id = 1');
		expect(await stanceStatsOf(w.db, bill, null, SECOND)).toEqual(await stanceStatsOf(stay.db, bill, null, SECOND));
		expect(() => rirekiSql({ user: '参加者123456', madeAt: SECOND, identity: 'login' })).toThrow();
	});
});
