// Issue #231：非表示の法案を見えなくする処理（設計書 docs/spec/231.md の F〜L）。隠す操作はまだないので、状態は SQL で直接変える。
// IF世界の条文と公開ミラー（M〜S）は対象外
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { openMemoryDb, type MemoryDb } from './memory';
import { sessionAt, type Session } from '../domain/session';
import { acceptAmendment, amendmentOf, castAmendmentVote, createAmendment, setAmendmentSupport, updateAmendment } from '../server/amendments';
import { reportedAmendments } from '../server/amendment-moderation';
import { canViewBill } from '../server/bill-access';
import { addSupportRow, billById, billTabCounts, listBills, proposeBill, relatedBills, saveDraft, setBillSupport, draftInputOf } from '../server/bills';
import { commentariesOf, reportedCommentaries, writeCommentary } from '../server/commentaries';
import { cancelCosponsorRequest, decideCosponsor, leaveCosponsor, requestCosponsor } from '../server/cosponsors';
import { recordViews, setEvaluation } from '../server/evaluations';
import { passedBills, passedCount } from '../server/giin';
import { saveAdjustedBill } from '../server/if-world';
import { billCounts, issueBillCount, issueBills } from '../server/issue-bills';
import { listIssues, type Actor } from '../server/issues';
import { articleBacklinks } from '../server/law-backlinks';
import { saveLawRefs } from '../server/law-refs';
import { replayOf } from '../server/kaiki';
import { canStartMerge, cancelMerge, consentMerge, createMerge, mergeLinksOf, revokeMerge } from '../server/merge';
import { notificationPage, timedNotices } from '../server/notification-page';
import { billModerationLogPage, reportedPosts } from '../server/post-moderation';
import { createPost, setStance } from '../server/posts';
import { pendingReviews, reviewLogPage, settleSession } from '../server/results';
import { resubmitBill, resubmitStateOf } from '../server/resubmit';
import { createToben, tobenList, tobenTarget } from '../server/toben';
import { bridgeRanking, changedRanking, sessionResults } from '../server/toukei';
import { assignmentRows, castVote, otherBillsInVote, tallyVotes } from '../server/votes';
import { adoptedAmendments, draftedBills } from '../server/watashi';
import { cancelWithdraw, consentWithdraw } from '../server/withdraw';
import { closePoint, openPoint } from '../server/points';

const SECRET = 'ひみつの題名';
const SHOWN = '運営が非表示にした法案';
const HOUR = 3_600_000;
const jst = (s: string) => Date.parse(`${s}+09:00`);
const S = sessionAt(jst('2050-05-10T00:00:00'), null);
const P = sessionAt(S.startsAt - 1, null);
const PROPOSED = S.startsAt + HOUR;
const DELIBERATION = S.deliberationAt + HOUR;
const VOTE = S.voteAt + HOUR;
const AFTER = S.endsAt + 2 * HOUR;
const LAW = 'L1';
const para = (text: string) => JSON.stringify([{ num: '1', text, items: [] }]);

let sqlite: DatabaseSync;
let db: MemoryDb;
const run = (sql: string, ...p: (string | number | null)[]) => Number(sqlite.prepare(sql).run(...p).lastInsertRowid);
const n = (sql: string, ...p: (string | number)[]) => (sqlite.prepare(sql).get(...p) as { n: number }).n;
const actor = (userId: string): Actor => ({ userId, registeredAt: 0, ipHash: `ip-${userId}` });
const addUser = (id: string, role: string | null = null) => {
	run('INSERT INTO user (id, name, email, role, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0)', id, id, `${id}@test.invalid`, role);
	// 投票資格（会期の前の行動）
	run("INSERT INTO actions (kind, user_id, ip_hash, created_at) VALUES ('issue_post', ?, 'x', 0)", id);
};
/** 試験法の条と、その第1項 */
const article = (id: number, num: string) => {
	run("INSERT INTO provisions (id, law_id, kind) VALUES (?, 'L1', 'article')", id);
	run("INSERT INTO provisions (id, law_id, kind, parent_id) VALUES (?, 'L1', 'paragraph', ?)", id + 100, id);
	run("INSERT INTO provision_versions (provision_id, from_revision_id, num, caption, change) VALUES (?, 'R1', ?, '', 'baseline')", id, num);
	run("INSERT INTO provision_versions (provision_id, from_revision_id, num, text, change) VALUES (?, 'R1', '1', 'いまの本文', 'baseline')", id + 100);
};
type BillOpts = { status?: 'draft' | 'proposed' | 'withdrawn'; author?: string; title?: string; proposedAt?: number };
/** 改正の法案（第1条を変える）。課題1の解決策1を引く */
function bill(o: BillOpts = {}) {
	const status = o.status ?? 'proposed';
	const at = status === 'draft' ? null : (o.proposedAt ?? PROPOSED);
	const id = run(
		"INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, proposed_rev, title, affected, side_effects, summary, created_at, updated_at, proposed_at) VALUES (?, 1, 'amend', ?, 1, 2, ?, ?, 'a', 's', 'y', ?, 0, ?)",
		o.author ?? 'author',
		status,
		at === null ? null : 1,
		o.title ?? SECRET,
		PROPOSED - HOUR,
		at
	);
	run("INSERT INTO bill_laws (bill_id, rev, seq, action, law_id, base_revision_id) VALUES (?, 1, 0, 'amend', 'L1', 'R1')", id);
	run("INSERT INTO bill_changes (bill_id, rev, law_seq, num, op, provision_id, body) VALUES (?, 1, 0, '1', 'amend', 1, ?)", id, para('変えた本文'));
	run('INSERT INTO bill_solutions (bill_id, rev, seq, solution_id) VALUES (?, 1, 0, 1)', id);
	return id;
}
const hide = (id: number, status = 'hidden') => run("UPDATE bills SET moderation_status = ?, moderation_actor = 'operator', moderation_changed_at = 0 WHERE id = ?", status, id);
const load = async (id: number) => (await billById(db, id))!;
const post = (billId: number, body: string, kind = 'question', parent: number | null = null) =>
	run("INSERT INTO posts (bill_id, session_key, kind, parent_id, user_id, body, created_at) VALUES (?, ?, ?, ?, 'other', ?, ?)", billId, S.key, kind, parent, body, DELIBERATION);
const result = (billId: number, outcome = 'passed') =>
	run('INSERT INTO bill_results (session_key, bill_id, outcome, yes, no, abstain, ref_yes, ref_no, ref_abstain, participants, quorum, rev, settled_at) VALUES (?, ?, ?, 12, 8, 0, 0, 0, 0, 20, 10, 1, ?)', S.key, billId, outcome, S.endsAt);
const amendment = async (billId: number, userId = 'other') => {
	const r = await createAmendment(db, actor(userId), { billId, sessionKey: S.key, baseRev: 1, lawSeq: 0, num: '1', provisionId: 1, paragraphs: [{ num: '1', text: '修正案', items: [] }], reason: null }, DELIBERATION);
	if (!r.ok) throw new Error('修正案を出せなかった');
	return r.id;
};

beforeEach(() => {
	({ sqlite, db } = openMemoryDb());
	for (const id of ['author', 'co', 'other', 'viewer']) addUser(id);
	addUser('op', 'operator');
	addUser('mod', 'moderator');
	sqlite.exec(`
		INSERT INTO laws (id, title, law_num) VALUES ('L1', '試験法', 'x');
		INSERT INTO law_revisions (id, law_id, branch, seq, enforcement_date, status) VALUES ('R1', 'L1', 'real', 1, '2000-01-01', 'enforced');
		INSERT INTO issues (id, user_id, title, affected, example, created_at) VALUES (1, 'author', '課題', 'a', 'e', 0);
		INSERT INTO solutions (id, issue_id, user_id, body, created_at) VALUES (1, 1, 'author', '解決策', 0);
	`);
	article(1, '1');
});

test('基準2・K：法案の一覧と件数、課題のページ、関連法案、議員の画面、統計の並び、条のリンク元から行ごと外れ、戻すと出る', async () => {
	const seen = bill({ title: '見える法案' });
	const id = bill();
	const draft = bill({ status: 'draft' });
	result(id);
	// 立場を超えた支持の並びに入る票と、「考えが変わった」の並びに入る質疑
	for (let i = 0; i < 20; i++) {
		const v = `v${i}`;
		addUser(v);
		run('INSERT INTO stances (session_key, bill_id, user_id, stance, changes, updated_at) VALUES (?, ?, ?, ?, 0, ?)', S.key, id, v, i < 10 ? 'for' : 'against', S.startsAt + 1);
		run("INSERT INTO votes (session_key, bill_id, user_id, choice, created_at, updated_at) VALUES (?, ?, ?, 'yes', 0, 0)", S.key, id, v);
	}
	const question = post(id, `${SECRET}の質疑 試験法第1条`);
	for (let i = 0; i < 20; i++) run("INSERT INTO evaluations (post_id, user_id, kind, stance, created_at) VALUES (?, ?, 'changed', ?, 0)", question, `v${i}`, i < 10 ? 'for' : 'against');
	await saveLawRefs(db, 'post', question, [{ lawId: LAW, num: '1' }] as never);

	const read = async () => {
		const rows = await sessionResults(db, S);
		return {
			lists: [(await listBills(db, 'shingi', 1, 0)).rows.map((r) => r.id), (await listBills(db, 'shitagaki', 1, 0)).rows.map((r) => r.id)],
			tabs: { ...(await billTabCounts(db, 0)) },
			issue: [(await issueBills(db, 1, 0)).map((b) => b.id).sort(), await issueBillCount(db, 1), (await billCounts(db, [1])).get(1) ?? 0],
			related: (await relatedBills(db, await load(seen), null)).map((b) => b.id),
			passed: [(await passedBills(db, 1)).rows.map((b) => b.id), await passedCount(db)],
			bridge: (await bridgeRanking(db, S, rows, AFTER)).map((b) => b.billId),
			changed: (await changedRanking(db, S)).map((c) => c.postId),
			backlinks: await articleBacklinks(db, { lawId: LAW, num: '1', playable: true }, AFTER, null)
		};
	};
	const before = await read();
	expect(before.lists).toEqual([[id, seen], [draft]]);
	expect(before.tabs).toEqual({ shingi: 2, shitagaki: 1 });
	expect(before.issue).toEqual([[seen, id, draft], 3, 3]);
	expect(before.related).toEqual([id]);
	expect(before.passed).toEqual([[id], 1]);
	expect(before.bridge).toEqual([id]);
	expect(before.changed).toEqual([question]);
	expect(before.backlinks.bills?.map((b) => b.id)).toEqual([id, seen]);
	expect(before.backlinks.discussions).toHaveLength(1);

	for (const status of ['hidden', 'auto_hidden']) {
		hide(id, status);
		hide(draft, status);
		const after = await read();
		expect(after.lists, status).toEqual([[seen], []]);
		expect(after.tabs, status).toEqual({ shingi: 1, shitagaki: 0 });
		expect(after.issue, status).toEqual([[seen], 1, 1]);
		expect(after.related, status).toEqual([]);
		expect(after.passed, status).toEqual([[], 0]);
		expect(after.bridge, status).toEqual([]);
		expect(after.changed, status).toEqual([]);
		expect(after.backlinks.bills?.map((b) => b.id), status).toEqual([seen]);
		expect(after.backlinks.discussions, status).toEqual([]);
		expect(JSON.stringify(after), status).not.toContain(SECRET);
	}
	// 課題の一覧の「法案あり」
	const query = { sort: 'new', topic: 'all', solutions: false, bills: true, q: '', page: 1 } as const;
	expect((await listIssues(db, query, null, AFTER)).rows).toHaveLength(1);
	hide(seen);
	expect((await listIssues(db, query, null, AFTER)).rows).toHaveLength(0);

	for (const b of [id, draft, seen]) hide(b, 'restored');
	expect(await read()).toEqual(before);
});

test('基準2・J・K：採決の一覧、通知、わたしの記録、結果、リプレイ、出し直し、統合案、答弁イベント、運営の記録は、題名を置き換える', async () => {
	const id = bill();
	run("INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (?, 'co', 'accepted', 0, 0)", id);
	const accepted = await amendment(id);
	run("UPDATE amendments SET status = 'accepted' WHERE id = ?", accepted);
	run("INSERT INTO vote_assignments (session_key, user_id, seq, bill_id, created_at) VALUES (?, 'viewer', 0, ?, 0)", S.key, id);
	const question = post(id, `${SECRET}の質疑`);
	const commentary = (await writeCommentary(db, { billId: id, userId: 'other', body: '解説' }, DELIBERATION))!;
	for (const [kind, target, user] of [['bill_proposed', id, 'co'], ['mind_changed_post', question, 'co'], ['amendment_hidden', accepted, 'co']] as const) run('INSERT INTO notifications (user_id, kind, target_id, ref_id, created_at) VALUES (?, ?, ?, 0, ?)', user, kind, target, VOTE);
	run("INSERT INTO bill_adjustments (bill_id, session_key, reason, due_at, proposed_at, created_at) VALUES (?, ?, 'article', ?, 0, 0)", id, P.key, VOTE - 1);
	run("INSERT INTO post_reports (post_id, user_id, reason, counted, created_at) VALUES (?, 'viewer', 'none', 1, 0)", question);
	run("INSERT INTO amendment_reports (amendment_id, user_id, reason, counted, revision, created_at) VALUES (?, 'viewer', 'none', 1, 1, 0)", accepted);
	run("INSERT INTO commentary_reports (commentary_id, user_id, reason, counted, created_at) VALUES (?, 'viewer', 'none', 1, 0)", commentary);
	run("INSERT INTO bill_moderation_logs (bill_id, post_id, action, actor, reason, note, created_at) VALUES (?, ?, 'hide', 'operator', 'other', 'メモ', 0)", id, question);
	run("INSERT INTO bill_moderation_logs (bill_id, action, actor, note, created_at) VALUES (?, 'point_open', 'operator', ?, 0)", id, `${SECRET}の論点`);
	await createToben(db, { userId: 'other', kind: 'bill', targetId: id, title: 'イベント', startsAt: AFTER, endsAt: AFTER + HOUR }, VOTE);
	// 出し直した法案と、統合案（元は id ともう1本）
	const next = bill({ status: 'draft', title: `${SECRET}の出し直し` });
	run('UPDATE bills SET resubmitted_from = ? WHERE id = ?', id, next);
	const origin = bill({ author: 'other', title: '元の法案', status: 'draft' });
	const merged = bill({ title: `${SECRET}の統合案` });
	for (const o of [id, origin]) run('INSERT INTO bill_relations (merged_bill_id, origin_bill_id, created_at) VALUES (?, ?, 0)', merged, o);

	const read = async () => ({
		assigned: await assignmentRows(db, 'viewer', S, P, VOTE, () => 0),
		others: await otherBillsInVote(db, 'other', S, P, 1),
		timed: await timedNotices(db, 'co', VOTE, null),
		notices: (await notificationPage(db, 'co', VOTE, null, 1)).items.map((i) => i.title),
		cosponsored: (await draftedBills(db, 'co', VOTE, null)).rows,
		adopted: (await adoptedAmendments(db, 'other')).rows,
		resubmitted: await resubmitStateOf(db, await load(id), 'lapsed'),
		links: await mergeLinksOf(db, await load(merged), null),
		linked: await mergeLinksOf(db, await load(origin), 'other'),
		toben: await tobenList(db, VOTE),
		kanri: [await reportedPosts(db, { userId: 'op', role: 'operator' }, null), await reportedAmendments(db, { userId: 'op', role: 'operator' }, null), await reportedCommentaries(db, { userId: 'op', role: 'operator' })]
	});
	const before = await read();
	for (const [name, value] of Object.entries(before)) expect(JSON.stringify(value), name).toContain(SECRET);
	expect(before.timed.filter((t) => t.billId === id)).toHaveLength(3);
	for (const b of [id, next, merged]) hide(b);
	const after = await read();
	// 運営の記録：投稿への対応の行は、題名を置き換えてメモはそのまま。論点の見出し（note）は法案の中身なので出さない（L）
	// 法案そのものへの対応の行（トリガーが書く）は、題名を渡さない（T）
	expect((await billModerationLogPage(db, 1)).rows).toEqual([
		...[merged, next, id].map((billId) => expect.objectContaining({ billId, kind: 'bill', title: null, action: 'hide' })),
		expect.objectContaining({ billId: id, kind: 'point', title: SHOWN, action: 'point_open', note: null }),
		expect.objectContaining({ billId: id, kind: 'question', title: SHOWN, action: 'hide', actor: 'operator', reason: 'other', note: 'メモ' })
	]);
	const { kanri, ...open } = after;
	for (const [name, value] of Object.entries(open)) {
		expect(JSON.stringify(value), name).not.toContain(SECRET);
		expect(JSON.stringify(value), name).toContain(SHOWN);
	}
	// 運営の画面の一覧は委員長も見るので、法案の題名は置き換える（本文は、扱う投稿そのものなので出す）
	expect(JSON.stringify(kanri)).toContain(SHOWN);
	expect(kanri.flat().every((r) => !('billTitle' in (r as object)) || (r as { billTitle: string }).billTitle === SHOWN)).toBe(true);

	// 結果と確認の記録とリプレイ
	result(id);
	run("INSERT INTO vote_reviews (session_key, bill_id, signals, detail, status, created_at) VALUES (?, ?, '[]', '{}', 'noted', 0)", S.key, id);
	run("INSERT INTO if_branches (law_id, revision_id, created_at) VALUES ('L1', 'R1', 0)");
	run("INSERT INTO if_revisions (law_id, seq, bill_id, bill_rev, law_seq, session_key, created_at) VALUES ('L1', 1, ?, 1, 0, ?, 0)", id, S.key);
	const replay = await replayOf(db, S);
	expect(replay.ifBills).toEqual([expect.objectContaining({ billId: id, changes: [] })]);
	for (const value of [await sessionResults(db, S), await reviewLogPage(db, 1), replay]) {
		expect(JSON.stringify(value)).not.toContain(SECRET);
		expect(JSON.stringify(value)).not.toContain('変えた本文');
		expect(JSON.stringify(value)).toContain(SHOWN);
	}
	run("UPDATE vote_reviews SET status = 'open'");
	expect((await pendingReviews(db, 'op', 'operator')).map((r) => r.title)).toEqual([SHOWN]);
});

test('基準2・F：中身を見られるのは提出者と、関わっていない運営・運営協力者だけ。わたしの記録では提出者に題名と理由を出す', async () => {
	const id = bill();
	run("INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (?, 'co', 'accepted', 0, 0)", id);
	addUser('op2', 'operator');
	run("INSERT INTO bill_supports (bill_id, rev, user_id, created_at) VALUES (?, 1, 'op2', 0)", id);
	const views = async () => Object.fromEntries(await Promise.all([null, 'author', 'co', 'viewer', 'op', 'mod', 'op2'].map(async (u) => [String(u), await canViewBill(db, await load(id), u)])));
	expect(Object.values(await views()).every(Boolean)).toBe(true);
	run("UPDATE bills SET moderation_status = 'hidden', moderation_actor = 'operator', moderation_reason = 'attack', moderation_changed_at = 0 WHERE id = ?", id);
	expect(await views()).toEqual({ null: false, author: true, co: false, viewer: false, op: true, mod: true, op2: false });
	const [mine] = (await draftedBills(db, 'author', VOTE, null)).rows;
	expect(mine).toMatchObject({ title: SECRET, hidden: { status: 'hidden', reason: 'attack' } });
	hide(id, 'restored');
	expect((await draftedBills(db, 'author', VOTE, null)).rows[0].hidden).toBeNull();
});

test('基準2・G：下書きへの操作（賛同、発議、編集、共同提出、統合）は、隠れているあいだ何も書かない', async () => {
	const id = bill({ status: 'draft' });
	const other = bill({ status: 'draft', author: 'other', title: 'もう1本' });
	run("INSERT INTO bill_supports (bill_id, rev, user_id, created_at) VALUES (?, 1, 'viewer', 0)", id);
	const requested = run("INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at) VALUES (?, 'co', 'requested', 0)", id);
	const fresh = await load(id);
	const input = { ...draftInputOf(fresh), title: '直した題名' };
	hide(id);
	const loaded = await load(id);
	const table = () => ({ bill: sqlite.prepare('SELECT * FROM bills WHERE id = ?').get(id), supports: sqlite.prepare('SELECT * FROM bill_supports').all(), seats: sqlite.prepare('SELECT user_id, status FROM bill_cosponsors').all(), bills: n('SELECT count(*) AS n FROM bills WHERE rev > 0') });
	const before = table();
	expect(await setBillSupport(db, actor('other'), id, 1, 'add', PROPOSED)).toMatchObject({ ok: false });
	expect(await setBillSupport(db, actor('viewer'), id, 1, 'remove', PROPOSED)).toMatchObject({ ok: false });
	expect(await addSupportRow(db, id, 1, 'other', PROPOSED)).toEqual([]);
	expect(await proposeBill(db, actor('author'), id, 1, 1, PROPOSED)).toMatchObject({ ok: false });
	expect(await saveDraft(db, id, 'author', 1, input, PROPOSED)).toBe(false);
	expect(await requestCosponsor(db, actor('other'), loaded, PROPOSED)).toMatchObject({ ok: false });
	expect(await decideCosponsor(db, actor('author'), loaded, requested, 'accept', PROPOSED)).toMatchObject({ ok: false });
	expect(await decideCosponsor(db, actor('author'), loaded, requested, 'decline', PROPOSED)).toMatchObject({ ok: false });
	expect(await cancelCosponsorRequest(db, actor('co'), loaded)).toBe(false);
	expect(await canStartMerge(db, loaded, PROPOSED, null)).toBe(false);
	expect(await createMerge(db, actor('author'), loaded, other, PROPOSED, null)).toMatchObject({ ok: false });
	expect(await createMerge(db, actor('other'), await load(other), id, PROPOSED, null)).toMatchObject({ ok: false });
	expect(table()).toEqual(before);

	// 承認された共同提出者も抜けられない
	run("UPDATE bill_cosponsors SET status = 'accepted' WHERE id = ?", requested);
	expect(await leaveCosponsor(db, actor('co'), loaded, null, PROPOSED)).toMatchObject({ ok: false });

	// 確かめたあとに隠れても書かない（隠れる前に読んだ法案を渡す）
	expect(await requestCosponsor(db, actor('other'), fresh, PROPOSED)).toMatchObject({ ok: false });

	// 戻すとできる
	hide(id, 'restored');
	expect(await setBillSupport(db, actor('other'), id, 1, 'add', PROPOSED)).toMatchObject({ ok: true, changed: true });
	expect(await proposeBill(db, actor('author'), id, 1, 1, PROPOSED)).toEqual({ ok: true });
});

test('基準2・G：統合案の同意・取り消し・やめる・発議は、統合案か元の法案が隠れているあいだできない', async () => {
	const origins = [bill({ status: 'draft' }), bill({ status: 'draft', author: 'other', title: 'もう1本' })];
	const made = await createMerge(db, actor('author'), await load(origins[0]), origins[1], PROPOSED, null);
	if (!('id' in made)) throw new Error('統合案を作れなかった');
	const id = made.id;
	run("INSERT INTO bill_supports (bill_id, rev, user_id, created_at) VALUES (?, 1, 'viewer', 0), (?, 1, 'other', 0)", id, id);
	const table = () => Object.fromEntries(['bill_merge_consents', 'bill_relations', 'bill_cosponsors', 'bill_supports'].map((t) => [t, sqlite.prepare(`SELECT * FROM ${t}`).all()]));

	// 統合案が隠れても、どちらの元の法案が隠れても、同意できない
	const fresh = await load(id);
	const empty = table();
	for (const b of [id, ...origins]) {
		hide(b);
		for (const loaded of [await load(id), fresh]) expect(await consentMerge(db, actor('other'), loaded, 1, PROPOSED), `${b}`).toMatchObject({ ok: false });
		expect(table(), `${b}`).toEqual(empty);
		// 元の法案が隠れているあいだは、同意の欄も出さない
		if (b !== id) expect((await mergeLinksOf(db, fresh, 'other')).consent).toBeNull();
		hide(b, 'restored');
	}
	for (const who of ['author', 'other']) expect(await consentMerge(db, actor(who), await load(id), 1, PROPOSED)).toEqual({ ok: true });
	const agreed = table();
	expect(agreed).not.toEqual(empty);

	for (const b of [id, ...origins]) {
		hide(b);
		for (const loaded of [await load(id), fresh]) {
			expect(await revokeMerge(db, actor('author'), loaded), `${b}`).toBe(false);
			expect(await cancelMerge(db, actor('author'), loaded), `${b}`).toBe(false);
			expect(await proposeBill(db, actor('author'), id, 1, 1, PROPOSED), `${b}`).toMatchObject({ ok: false });
		}
		expect(table(), `${b}`).toEqual(agreed);
		hide(b, 'restored');
	}
	expect(await revokeMerge(db, actor('author'), await load(id))).toBe(true);
	expect(await consentMerge(db, actor('author'), await load(id), 1, PROPOSED)).toEqual({ ok: true });
	expect(await proposeBill(db, actor('author'), id, 1, 1, PROPOSED)).toEqual({ ok: true });
});

test('基準2・G：撤回の同意と取り消しは、隠れているあいだできず、知らせも出さない', async () => {
	const id = bill();
	run("INSERT INTO bill_cosponsors (bill_id, user_id, status, created_at, accepted_at) VALUES (?, 'co', 'accepted', 0, 0)", id);
	expect(await consentWithdraw(db, actor('co'), await load(id), PROPOSED, null)).toEqual({ ok: true, withdrawn: false });
	sqlite.exec('DELETE FROM notifications');
	const fresh = await load(id);
	const table = () => ['bill_withdraw_consents', 'notifications', 'bills'].map((t) => sqlite.prepare(`SELECT * FROM ${t}`).all());
	hide(id);
	const before = table();
	// fresh は、確かめたあとに隠れたとき
	for (const loaded of [await load(id), fresh]) {
		expect(await consentWithdraw(db, actor('author'), loaded, PROPOSED, null)).toEqual({ ok: false, reason: 'hidden' });
		expect(await cancelWithdraw(db, actor('co'), loaded)).toBe(false);
	}
	expect(table()).toEqual(before);
	hide(id, 'restored');
	expect(await cancelWithdraw(db, actor('co'), await load(id))).toBe(true);
	expect(await consentWithdraw(db, actor('author'), await load(id), PROPOSED, null)).toEqual({ ok: true, withdrawn: false });
	expect(n("SELECT count(*) AS n FROM notifications WHERE kind = 'withdraw_requested'")).toBe(1);
	expect(await consentWithdraw(db, actor('co'), await load(id), PROPOSED, null)).toEqual({ ok: true, withdrawn: true });
});

test('基準2・G：発議のあとの操作（質疑、論点、評価、立場、修正案、解説、答弁イベント、出し直し）は、隠れているあいだ何も書かず、戻すとできる', async () => {
	const id = bill();
	const question = post(id, '前からある質疑');
	const open = await amendment(id);
	const staff = { userId: 'op', role: 'operator' as const };
	expect(await openPoint(db, id, '前からある論点', staff, DELIBERATION)).toBe(true);
	run("INSERT INTO amendment_supports (amendment_id, revision, user_id, created_at) VALUES (?, 1, 'co', 0)", open);
	run("INSERT INTO evaluations (post_id, user_id, kind, stance, created_at) VALUES (?, 'co', 'reasonable', 'undecided', 0)", question);
	// 版が進んで、更新できる修正案
	const moved = bill({ title: '版が進んだ法案' });
	const old = await amendment(moved);
	run('INSERT INTO bill_laws (bill_id, rev, seq, action, law_id, base_revision_id) SELECT bill_id, 2, seq, action, law_id, base_revision_id FROM bill_laws WHERE bill_id = ?', moved);
	run('UPDATE bills SET rev = 2 WHERE id = ?', moved);

	const tables = ['posts', 'evaluations', 'post_views', 'stances', 'amendments', 'amendment_supports', 'amendment_votes', 'expert_commentaries', 'bill_points', 'bill_moderation_logs', 'toben_events', 'actions'];
	const rows = () => Object.fromEntries(tables.map((t) => [t, sqlite.prepare(`SELECT * FROM ${t}`).all()]));
	const here = { id, sessionKey: S.key };
	const target = (await amendmentOf(db, open, id))!;
	const stale = (await amendmentOf(db, old, moved))!;
	const event = { userId: 'other', kind: 'bill' as const, targetId: id, title: 'イベント', startsAt: AFTER, endsAt: AFTER + HOUR };
	const write = {
		question: () => createPost(db, actor('viewer'), { billId: id, sessionKey: S.key, role: null, body: 'x', kind: 'question', parentId: null }, DELIBERATION, null),
		supplement: () => createPost(db, actor('viewer'), { billId: id, sessionKey: S.key, role: null, body: 'x', kind: 'supplement', parentId: question }, DELIBERATION, null),
		openPoint: () => openPoint(db, id, '新しい論点', staff, DELIBERATION),
		closePoint: () => closePoint(db, id, 1, staff, DELIBERATION),
		stance: () => setStance(db, actor('viewer'), { id }, S, 'for', DELIBERATION),
		views: () => recordViews(db, 'viewer', here, [question], null, DELIBERATION),
		evaluate: () => setEvaluation(db, actor('viewer'), { id: question, billId: id, sessionKey: S.key }, 'reasonable', 'add', null, DELIBERATION),
		unevaluate: () => setEvaluation(db, actor('co'), { id: question, billId: id, sessionKey: S.key }, 'reasonable', 'remove', null, DELIBERATION),
		amend: () => createAmendment(db, actor('viewer'), { billId: id, sessionKey: S.key, baseRev: 1, lawSeq: 0, num: '1', provisionId: 1, paragraphs: [], reason: null }, DELIBERATION),
		update: () => updateAmendment(db, actor('other'), { id: moved, rev: 2 }, stale, [{ num: '1', text: '別', items: [] }], null, DELIBERATION),
		support: () => setAmendmentSupport(db, actor('viewer'), target, 1, 1, 'add', DELIBERATION),
		unsupport: () => setAmendmentSupport(db, actor('co'), target, 1, 1, 'remove', DELIBERATION),
		vote: () => castAmendmentVote(db, actor('viewer'), S, P, open, 1, 'yes', VOTE, () => 0),
		accept: () => acceptAmendment(db, actor('author'), id, open, 1, DELIBERATION),
		commentary: () => writeCommentary(db, { billId: id, userId: 'other', body: '解説' }, DELIBERATION),
		toben: () => createToben(db, event, VOTE)
	};
	const refused: Partial<Record<keyof typeof write, unknown>> = { question: { ok: true, id: null }, supplement: { ok: true, id: null }, openPoint: false, closePoint: 'hidden', amend: { ok: false, reason: 'closed' }, update: { ok: false, reason: 'closed' }, vote: false, accept: false, commentary: null, toben: null };
	expect(await tobenTarget(db, 'bill', id)).toBe('ok');
	for (const b of [id, moved]) hide(b);
	const before = rows();
	expect(await tobenTarget(db, 'bill', id)).toBe('hidden');
	for (const [name, act] of Object.entries(write)) {
		const answer = await act();
		if (name in refused) expect(answer, name).toEqual(refused[name as keyof typeof write]);
		expect(rows(), name).toEqual(before);
	}
	expect(await resubmitBill(db, actor('author'), await load(id), AFTER)).toEqual({ ok: false, reason: 'hidden' });
	expect(n('SELECT count(*) AS n FROM bills')).toBe(2);

	// 同じ操作が、戻すとどれも行を変える
	for (const b of [id, moved]) hide(b, 'restored');
	expect(await tobenTarget(db, 'bill', id)).toBe('ok');
	for (const [name, act] of Object.entries(write)) {
		const now = rows();
		await act();
		expect(rows(), name).not.toEqual(now);
	}
	expect((await commentariesOf(db, id, null, DELIBERATION)).map((c) => c.body)).toEqual(['解説']);
	expect(await resubmitBill(db, actor('author'), await load(id), AFTER)).toMatchObject({ ok: true, created: true });
});

test('基準2・G：要調整を直すことだけは、隠れているあいだも提出者ができる', async () => {
	const id = bill();
	result(id);
	run("INSERT INTO if_branches (law_id, revision_id, created_at) VALUES ('L1', 'R1', 0)");
	run("INSERT INTO bill_adjustments (bill_id, session_key, reason, due_at, proposed_at, created_at) VALUES (?, ?, 'article', ?, ?, 0)", id, S.key, AFTER + 24 * HOUR, PROPOSED);
	hide(id);
	const loaded = await load(id);
	const r = await saveAdjustedBill(db, actor('author'), loaded, 1, { ...draftInputOf(loaded), affected: '直した' }, AFTER);
	expect(r).toEqual({ ok: true, saved: true });
	expect({ ...sqlite.prepare('SELECT affected, moderation_status FROM bills WHERE id = ?').get(id) }).toEqual({ affected: '直した', moderation_status: 'hidden' });
});

test('基準2・H：割り当てのあとに隠しても、投票、有効票、可否、反映は、隠さないときと同じになる', async () => {
	const play = async (hidden: boolean) => {
		({ sqlite, db } = openMemoryDb());
		for (const id of ['author', 'other']) addUser(id);
		sqlite.exec(`
			INSERT INTO laws (id, title, law_num) VALUES ('L1', '試験法', 'x');
			INSERT INTO law_revisions (id, law_id, branch, seq, enforcement_date, status) VALUES ('R1', 'L1', 'real', 1, '2000-01-01', 'enforced');
		`);
		sqlite.exec(`
			INSERT INTO issues (id, user_id, title, affected, example, created_at) VALUES (1, 'author', '課題', 'a', 'e', 0);
			INSERT INTO solutions (id, issue_id, user_id, body, created_at) VALUES (1, 1, 'author', '解決策', 0);
		`);
		article(1, '1');
		article(2, '2');
		const target = bill();
		const second = bill({ title: 'もう1本', author: 'other' });
		run("UPDATE bill_changes SET num = '2', provision_id = 2 WHERE bill_id = ?", second);
		const voters = Array.from({ length: 12 }, (_, i) => `v${i}`);
		voters.forEach((v) => addUser(v));
		// 6人は隠す前に割り当てだけを固定する
		for (const v of voters.slice(0, 6)) await assignmentRows(db, v, S, P, VOTE, () => 0);
		if (hidden) hide(target);
		const cast: boolean[] = [];
		for (const v of voters) for (const b of [target, second]) cast.push(await castVote(db, actor(v), S, P, b, 'yes', VOTE + 1, () => 0));
		const assigned = sqlite.prepare('SELECT user_id, seq, bill_id FROM vote_assignments ORDER BY user_id, seq').all();
		const tally = [await tallyVotes(db, S, target), await tallyVotes(db, S, second)];
		const settled = await settleSession(db, S, P, AFTER);
		const results = sqlite.prepare('SELECT bill_id, outcome, yes, no, abstain, ref_yes, quorum, participants FROM bill_results ORDER BY bill_id').all();
		const applied = sqlite.prepare('SELECT law_id, seq, bill_id, bill_rev FROM if_revisions ORDER BY seq').all();
		return JSON.parse(JSON.stringify({ cast, assigned, tally, settled, results, applied }));
	};
	const shown = await play(false);
	expect(shown.cast.every(Boolean)).toBe(true);
	expect(shown.tally[0].counted.yes).toBe(12);
	expect(shown.results.map((r: { outcome: string }) => r.outcome)).toEqual(['passed', 'passed']);
	expect(shown.applied).toHaveLength(2);
	expect(await play(true)).toEqual(shown);
});

/**
 * 法案の題名をそのまま読んでいるか。コメントは除く。見つけるのは、列（bills.title）、行を丸ごと読む select()、別名（alias(bills)）、
 * 生の SQL の「SELECT title FROM bills」と、別名を付けた「b.title … FROM bills b」
 */
function readsRawTitle(source: string): boolean {
	const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
	const table = String.raw`(?:bills|\$\{bills\})`;
	if (/\bbills\.title\b|\$\{bills\}\.title\b|\balias\(bills\b/.test(code)) return true;
	if (/\.select\(\)\s*\.from\(bills\)/.test(code)) return true;
	if (new RegExp(String.raw`\bSELECT\b(?:(?!\bFROM\b)[^\x60])*(?<![\w.}(])(?:title|\*)(?!\w)(?:(?!\bFROM\b)[^\x60])*\bFROM\s+${table}(?!\w)`).test(code)) return true;
	const aliases = [...code.matchAll(new RegExp(String.raw`\b(?:FROM|JOIN)\s+${table}\s+(?:AS\s+)?([a-z]\w*)`, 'g'))].map((m) => m[1]);
	return aliases.some((a) => new RegExp(String.raw`\b${a}\.title\b`).test(code));
}

test('基準2：法案の題名を直接読むファイルは、決めたものだけ', () => {
	for (const raw of ['x.select({ t: bills.title })', 'db.select().from(bills)', 'sql`${bills}.title`', 'sql`SELECT title FROM bills WHERE id = 1`', 'sql`SELECT id, title FROM ${bills}`', 'sql`SELECT * FROM bills`', 'sql`SELECT b.title FROM bills b`', 'sql`SELECT x.id, b.title FROM posts x JOIN ${bills} b ON 1`'])
		expect(readsRawTitle(raw), raw).toBe(true);
	for (const fine of ['// bills.title を直接読まない', '/** bills.title */', 'x.select({ t: shownBillTitle })', 'sql`SELECT i.title FROM issues i`', 'sql`SELECT count(*) FROM bills`', 'sql`SELECT user_id FROM bills b`'])
		expect(readsRawTitle(fine), fine).toBe(false);
	const ALLOWED: Record<string, string> = {
		'src/lib/server/bill-moderation.ts': '扱える運営に、通報を受けた法案そのものを出す',
		'src/lib/server/suspension-staff.ts': '扱える運営が、書いた人を止める画面で、もとの法案を確かめる（Issue #231 基準3）',
		'src/lib/server/bills.ts': 'billById が法案の中身を丸ごと読む。出す画面は bill-access.ts を通す',
		'src/lib/server/watashi.ts': '提出者本人に出す'
	};
	const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
	const reads = [...files('src/lib/server'), ...files('src/routes')].filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && readsRawTitle(readFileSync(f, 'utf8')));
	expect(reads.sort()).toEqual(Object.keys(ALLOWED).sort());
});
