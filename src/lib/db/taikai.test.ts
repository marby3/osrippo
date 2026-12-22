// Issue #231 基準6：退会の SQL（設計書 docs/spec/231-b.md の W〜FF、手順は docs/taikai.md）。
// 全部の表に行を持つ人を作って流し、消えるもの・残るもの・変わらないものを見る
import { readdirSync, readFileSync, statSync } from 'node:fs';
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
import { verificationLogPage } from '../server/verifications';
import { openMemoryDb, type MemoryDb } from './memory';
import { rirekiSql, TAIKAI_COLUMNS, taikaiSql, type TaikaiInput } from './taikai';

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
const input = (step: 1 | 2, at = step === 1 ? FIRST : SECOND): TaikaiInput => ({ step, user: U, at, withdrawnAt: FIRST, identity: 'login', number: 482913, token: 'abc123', row2: ROW2 });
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
	const user = (id: string, role: string | null = null) => insert('user', { id, name: id === U ? '参加者123456' : id, email: id === U ? 'google-12345@users.invalid' : `${id}@x`, role, created_at: early - 100 * DAY, updated_at: early });
	user(U);
	user('author-0001');
	user('op-000001', 'operator');
	const voters = Array.from({ length: 10 }, (_, i) => (user(`voter-${i}`), `voter-${i}`));
	insert('session', { id: 's1', expires_at: 1, token: 't1', user_agent: 'UA', user_id: U });
	insert('account', { id: 'a1', account_id: 'google-12345', provider_id: 'google', user_id: U });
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
	insert('invites', { code: 'AAAABBBBCCCC', created_by: U, created_at: 1, used_by: U, used_at: 1 });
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
		expect(all(w, 'SELECT name, email, email_verified, image, role, created_at, updated_at FROM user WHERE id = ?', U)).toEqual([{ name: '退会したユーザー482913', email: 'taikai2-abc123@users.invalid', email_verified: 0, image: null, role: null, created_at: 0, updated_at: 0 }]);
		// 控えのほかには、氏名、提供元の番号、表示名、書いた説明、回線のどれも残らない
		const rest = JSON.stringify(dump(w, tablesOf(w).filter((t) => t !== 'verified_speakers')));
		for (const secret of ['本名', '前の肩書', 'google-12345', '参加者123456', '私の書いた文', '本人への文', '運営の文', '解除の文', `ip-${U}`]) expect(rest, secret).not.toContain(secret);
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

describe('議員・有識者の控え', () => {
	test.each(['legislator', 'expert'] as const)('退会のあとも、控えの内部の番号から、だれの発言かをたどれる（%s）', async (kind) => {
		const w = await finish(kind);
		const early = P.startsAt + DAY;
		expect(all(w, 'SELECT user_id, kind, display_name, field, granted_at, expires_at, revoked_at, withdrawn_at FROM verified_speakers ORDER BY granted_at')).toEqual([
			{ user_id: U, kind: 'expert', display_name: '前の肩書', field: '民法', granted_at: early - 50 * DAY, expires_at: null, revoked_at: early - 40 * DAY, withdrawn_at: FIRST },
			{ user_id: U, kind, display_name: '本名 太郎', field: kind === 'expert' ? '消費者法' : null, granted_at: early, expires_at: N.endsAt, revoked_at: null, withdrawn_at: FIRST }
		]);
		const said = (table: string, column: string) => all(w, `SELECT DISTINCT s.user_id AS u FROM verified_speakers s JOIN ${table} t ON t.user_id = s.user_id WHERE s.display_name = '本名 太郎' AND t.${column} IS NOT NULL`);
		for (const [table, column] of [['posts', 'body'], ['expert_commentaries', 'body'], ['toben_answers', 'body'], ['issues', 'title'], ['bills', 'title']]) expect(said(table, column), table).toEqual([{ u: U }]);
		// 票と評価はたどれない
		for (const table of ['votes', 'evaluations', 'issue_supports', 'stances']) expect(all(w, `SELECT count(*) AS n FROM ${table} t JOIN verified_speakers s ON s.user_id = t.user_id`)[0].n, table).toBe(0);
		// 公開の記録には、氏名が出ない
		expect(JSON.stringify(await verificationLogPage(w.db, 1, SECOND))).not.toMatch(/本名|前の肩書/);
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
		for (const sql of [`DELETE FROM session_participants WHERE session_key = '${N.key}'`, `INSERT INTO vote_reviews (session_key, bill_id, signals, detail, status, created_at) VALUES ('${W.key}', 1, '[]', '{}', 'open', 1)`, `DELETE FROM stance_stats WHERE session_key = '${W.key}'`, `DELETE FROM chair_elections WHERE session_key = '${W.key}'`]) {
			expect(await unchanged(async (w) => (await until(w), void w.sqlite.exec(sql))), sql.slice(0, 50)).toBe(true);
		}
		expect(await unchanged(until)).toBe(false);
	});

	test('確かめの SELECT は、済んでいなければ行を返し、済めば0件になる。D1 で動く形（UNION は5つまで、値は埋め込み）', async () => {
		const w = world('legislator');
		const hits = (made: { sql: string }[]) => made.map((c) => all(w, c.sql).length > 0);
		const [one, two] = [taikaiSql(input(1)), taikaiSql(input(2))];
		const history = rirekiSql({ user: U, at: SECOND, identity: 'login' });
		for (const { sql } of [one, two, history].flatMap((m) => [...m.before, ...m.after, ...m.statements.map((sql) => ({ sql }))])) {
			expect((sql.match(/\bUNION\b/g) ?? []).length, sql.slice(0, 60)).toBeLessThan(5);
			// D1 の1文の長さの上限は 100KB
			expect(sql.length).toBeLessThan(50_000);
		}
		expect(hits(one.after)).toEqual([true, true, true]);
		expect(hits(one.before)).toEqual([true, false, false, false, true, true]);
		expect(hits(two.before)).toEqual([true, true, false, false, false, true, true]);
		apply(w, 1);
		expect(hits(one.after)).toEqual([false, false, false]);
		await settle(w);
		expect(hits(two.before)).toEqual([false, false, false, false, false, false, false]);
		expect(hits(two.after)).toEqual([true, true]);
		expect(all(w, two.after[1].sql)[0].nokori).toContain('votes');
		apply(w, 2);
		expect(hits(two.after)).toEqual([false, false]);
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
		expect(first.header).toMatch(/2050-06-01 00:00/);
		expect(taikaiSql(input(2)).header).toMatch(/2回目[\s\S]*2050-07-01 00:00/);
		expect(first.header + first.statements.join()).not.toMatch(/本名|参加者123456/);
		// 2回目に作る行と元の人の対応を、1回目のファイルに残さない
		expect(first.statements.join() + first.header).not.toContain(ROW2);
	});

	test('形の違う値と、時期の違う2回目を断る', () => {
		for (const user of ['', 'short', "x' OR '1'='1", 'a b c d e f g h', '参加者123456', 'x'.repeat(65), 'target-user\n0001']) expect(() => taikaiSql({ ...input(1), user }), user).toThrow();
		for (const bad of [{ step: 3 }, { at: NaN }, { identity: 'mail' }, { number: 1 }, { number: 1.5 }, { token: "a'b" }, { row2: "x'" }]) expect(() => taikaiSql({ ...input(2), ...bad } as TaikaiInput), JSON.stringify(bad)).toThrow();
		expect(() => taikaiSql({ ...input(2), row2: U })).toThrow();
		expect(() => taikaiSql(input(2, N.startsAt + DAY - 1))).toThrow(/2日/);
		expect(() => taikaiSql(input(2, FIRST))).toThrow();
		// 遅れても流せる（消すべきものが残り続けないように）。期限は、作った時刻の会期の終わりになる
		expect(taikaiSql(input(2, N.endsAt)).header).toMatch(/2050-08-01 00:00/);
	});
});

describe('票の履歴だけを消す（設計書の EE）', () => {
	const rireki = (w: World, at: number) => {
		for (const s of rirekiSql({ user: U, at, identity: 'login' }).statements) w.sqlite.exec(s);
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

	test('会期の結果と分布が決まったあとなら全部消え、結果も分布も変わらない。流し直しても同じ', async () => {
		const stay = world(null);
		await settle(stay);
		const w = world(null);
		await settle(w);
		rireki(w, SECOND);
		rireki(w, SECOND);
		expect(left(w)).toEqual([0, 0, 0, 0]);
		const same = tablesOf(w).filter((t) => !['votes', 'amendment_votes', 'stances', 'stance_log'].includes(t));
		expect(dump(w, same)).toEqual(dump(stay, same));
		const [bill] = all(w, 'SELECT id, proposed_at AS proposedAt FROM bills WHERE id = 1');
		expect(await stanceStatsOf(w.db, bill, null, SECOND)).toEqual(await stanceStatsOf(stay.db, bill, null, SECOND));
		expect(() => rirekiSql({ user: '参加者123456', at: SECOND, identity: 'login' })).toThrow();
	});
});
