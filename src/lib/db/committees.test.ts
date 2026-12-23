// 委員会を分類と表示だけで分ける（Issue #251、設計書 docs/spec/251.md「委員会を分ける」）。画面は src/routes/houan/committees.test.ts と e2e/iinkai-hitotsu.spec.ts
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { ja } from '../copy/ja';
import { pickCommittee } from '../domain/bills';
import { sessionAt, type Session } from '../domain/session';
import { checkBillForm, type BillFormValues } from '../server/bill-form';
import { billById, billTabCounts, committeeLawList, createDraft, draftArticles, listBills, saveDraft } from '../server/bills';
import { dividedCommittees, openCommittees } from '../server/committees';
import { pointStaffOf } from '../server/points';
import { chairTagsOf } from '../server/post-tags';
import { runSessionEnd, settleSession } from '../server/results';
import { openMemoryDb } from './memory';
import { seedStatements, TARGET_LAWS } from './seed';

// 法律の取り込みを通すので、負荷の高い機械でも時間切れにしない（Issue #231 基準12）
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const [SHOHIN, TOKUSHO, SHOHISHA] = TARGET_LAWS;
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../tests/fixtures/egov/${name}.json`, import.meta.url), 'utf8'));
const seed = seedStatements(TARGET_LAWS, fixture);
const NOW = Date.parse('2047-05-16T09:00:00+09:00');
const session = sessionAt(NOW, null);
const previous = sessionAt(session.startsAt - 1, null);

/** 対象3法の DB。divided なら、景品表示法を2つ目、特定商取引法を3つ目の委員会に移す */
function world(divided: boolean) {
	const { sqlite, db } = openMemoryDb();
	for (const s of seed) sqlite.exec(s);
	// 行だけで、法律のない委員会
	sqlite.exec("INSERT INTO committees (id, name) VALUES (2, 'はたらく・つくる'), (3, '政治とお金')");
	if (divided) sqlite.exec(`UPDATE committee_laws SET committee_id = 2 WHERE law_id = '${SHOHIN}'; UPDATE committee_laws SET committee_id = 3 WHERE law_id = '${TOKUSHO}'`);
	const run = (sql: string, ...p: (string | number | null)[]) => Number(sqlite.prepare(sql).run(...p).lastInsertRowid);
	const all = (sql: string) => sqlite.prepare(sql).all() as Record<string, unknown>[];
	const addUser = (id: string) => (run('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)', id, id, `${id}@test.invalid`), id);
	addUser('author');
	run("INSERT INTO issues (id, user_id, title, affected, example, topic_id, created_at) VALUES (1, 'author', '課題', '人', '例', NULL, 0)");
	run("INSERT INTO solutions (id, issue_id, user_id, body, created_at) VALUES (1, 1, 'author', '解決策', 0)");
	/** 発議した法案（廃止。条の変更なし） */
	const addBill = (committee: number, s: Session, lawId = SHOHIN) => {
		const id = run("INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, proposed_rev, title, affected, side_effects, created_at, updated_at, proposed_at) VALUES ('author', ?, 'repeal', 'proposed', 1, 2, 1, '法案', 'a', 's', 0, 0, ?)", committee, s.startsAt + 1);
		run("INSERT INTO bill_laws (bill_id, rev, seq, action, law_id, base_revision_id, new_title, base_if_seq) SELECT ?, 1, 0, 'repeal', law_id, id, NULL, 0 FROM law_revisions WHERE law_id = ? AND status = 'enforced' ORDER BY seq DESC LIMIT 1", id, lawId);
		return id;
	};
	const addTerm = (s: Session, userId: string, role: string, rank: number) => run('INSERT INTO chair_terms (committee_id, session_key, user_id, role, rank, votes, recalled_at, created_at) VALUES (1, ?, ?, ?, ?, 1, NULL, 0)', s.key, userId, role, rank);
	return { sqlite, db, run, all, addUser, addBill, addTerm };
}

const NUMS = { amend: '1' };
async function values(w: ReturnType<typeof world>, over: Partial<BillFormValues>): Promise<BillFormValues> {
	const base = { kind: 'repeal', title: '法案', newTitle: '', law: '', base: '', extras: [], affected: '人', sideEffects: '副作用', summary: '', supplementary: '', solutions: ['1'], rows: [], ...over };
	const token = async (law: string) => (law ? ((await draftArticles(w.db, law))?.revisionId ?? '') : '');
	return { ...base, base: await token(base.law), extras: await Promise.all(base.extras.map(async (x) => ({ ...x, base: await token(x.law) }))) };
}
const enact = { kind: 'enact', newTitle: 'お昼寝推進法', rows: [{ op: 'add', target: '', num: NUMS.amend, caption: '（目的）', body: 'この法律は、昼寝を広めることを目的とする。' }] };

test('開いている委員会：法律のない委員会は出さない。2つ以上あるときだけ「分かれている」', async () => {
	const one = world(false);
	expect((await openCommittees(one.db)).map((c) => [c.id, c.name, c.laws.length])).toEqual([[1, '消費者保護', 3]]);
	expect(await dividedCommittees(one.db)).toEqual([]);
	const three = world(true);
	expect((await dividedCommittees(three.db)).map((c) => [c.id, c.name, c.laws.map((l) => l.id)])).toEqual([
		[1, '消費者保護', [SHOHISHA]],
		[2, 'はたらく・つくる', [SHOHIN]],
		[3, '政治とお金', [TOKUSHO]]
	]);
	expect((await committeeLawList(three.db)).map((l) => [l.committeeId, l.id])).toEqual([[1, SHOHISHA], [2, SHOHIN], [3, TOKUSHO]]);
	for (const id of TARGET_LAWS) expect((await draftArticles(three.db, id))?.articles.length).toBeGreaterThan(10);
});

test('法案の委員会：改正と廃止は主の法令で決まり、ほかの委員会の法律もまとめて変えられる', async () => {
	const w = world(true);
	const committeeOf = async (over: Partial<BillFormValues>) => {
		const checked = await checkBillForm(w.db, await values(w, over));
		return checked.ok ? checked.input.committeeId : checked.errors;
	};
	expect(await committeeOf({ law: SHOHISHA })).toBe(1);
	expect(await committeeOf({ law: SHOHIN })).toBe(2);
	expect(await committeeOf({ law: TOKUSHO, extras: [{ law: SHOHISHA, base: '', action: 'repeal' }] })).toBe(3);
	// 改正と廃止では、送られた番号を使わない
	expect(await committeeOf({ law: SHOHIN, committee: '3' })).toBe(2);
});

test('新しい法律の委員会：分かれているときは書く人が選ぶ。1つのときは選ばない', async () => {
	const w = world(true);
	const check = async (committee?: string) => checkBillForm(w.db, await values(w, { ...enact, committee }));
	expect(await check('3')).toMatchObject({ ok: true, input: { committeeId: 3 } });
	for (const bad of [undefined, '', '4', '1.0', 'x']) expect(await check(bad), String(bad)).toEqual({ ok: false, status: 400, errors: { fields: { committee: ja.bill.committeeRequired }, rows: {} } });
	const one = world(false);
	expect(await checkBillForm(one.db, await values(one, enact))).toMatchObject({ ok: true, input: { committeeId: 1 } });
	// 法律のない委員会は選べない（1つのあいだは、送られても見ない）
	expect(await checkBillForm(one.db, await values(one, { ...enact, committee: '2' }))).toMatchObject({ ok: true, input: { committeeId: 1 } });
});

test('下書きで主の法令を変えると、委員会も変わる。一覧は委員会で絞り込める', async () => {
	const w = world(true);
	const input = async (law: string) => {
		const checked = await checkBillForm(w.db, await values(w, { law }));
		if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
		return checked.input;
	};
	const id = await createDraft(w.db, 'author', await input(SHOHISHA), 1);
	const other = await createDraft(w.db, 'author', await input(TOKUSHO), 2);
	const ids = async (committee: number | null) => (await listBills(w.db, 'shitagaki', 1, 0, 20, committee)).rows.map((r) => r.id);
	expect(await ids(1)).toEqual([id]);
	expect(await saveDraft(w.db, id, 'author', 1, await input(SHOHIN), 3)).toBe(true);
	expect((await billById(w.db, id))?.committeeId).toBe(2);
	expect(await ids(1)).toEqual([]);
	expect(await ids(2)).toEqual([id]);
	expect(await ids(null)).toEqual([id, other]);
	expect(await billTabCounts(w.db, 0, 2)).toEqual({ shingi: 0, shitagaki: 1 });
});

test('委員会が分かれているとき、IF世界で廃止された法律は、委員会の一覧と選ぶ欄に出ない。委員会は残る', async () => {
	const w = world(true);
	const bill = w.addBill(3, session, TOKUSHO);
	w.run("INSERT INTO if_revisions (law_id, seq, bill_id, bill_rev, law_seq, session_key, created_at) VALUES (?, 1, ?, 1, 0, '2047-04', 0)", TOKUSHO, bill);
	expect((await dividedCommittees(w.db)).map((c) => [c.name, c.laws.length])).toEqual([['消費者保護', 1], ['はたらく・つくる', 1], ['政治とお金', 0]]);
	expect((await committeeLawList(w.db)).map((l) => l.id)).toEqual([SHOHISHA, SHOHIN]);
	expect(ja.bill.write.committeeOption('政治とお金', [])).toBe('政治とお金委員会');
	// 新しい法律は、まだ出せる
	expect(await checkBillForm(w.db, await values(w, { ...enact, committee: '3' }))).toMatchObject({ ok: true, input: { committeeId: 3 } });
});

test('絞り込みの値（URL から入る）：分かれていなければ見ない。分かれていれば、ある番号だけを通す', () => {
	const ids = [1, 2, 3];
	for (const raw of [null, '2', 'x', '']) expect(pickCommittee(raw, []), String(raw)).toBeNull();
	expect(pickCommittee(null, ids)).toBeNull();
	expect(pickCommittee('2', ids)).toBe(2);
	for (const bad of ['', '0', '4', '02', '2.0', ' 2', '-1', '2 OR 1=1', '２']) expect(pickCommittee(bad, ids), bad).toBeUndefined();
});

test('会期の終わりの処理：委員長選挙は、全体の委員会だけを確定する', async () => {
	const w = world(true);
	await runSessionEnd(w.db, session.endsAt + 120_000);
	expect(w.all('SELECT committee_id FROM chair_elections')).toEqual([{ committee_id: 1 }]);
});

test('論点の権限：委員長は、どの委員会の法案でも論点を扱える', async () => {
	const w = world(true);
	w.addTerm(session, w.addUser('chair'), 'chair', 0);
	for (const committee of [1, 2, 3]) {
		const bill = { id: w.addBill(committee, session), committeeId: committee };
		expect(await pointStaffOf(w.db, bill, 'chair', NOW, null), String(committee)).toBe('chair');
	}
});

test('役のタグ：どの委員会の法案の発言にも付く。委員会が分かれているときは、委員会の名前を付けない', async () => {
	for (const divided of [true, false]) {
		const w = world(divided);
		w.addTerm(session, w.addUser('chair'), 'chair', 0);
		const post = (committee: number) => w.run("INSERT INTO posts (bill_id, user_id, session_key, kind, body, created_at) VALUES (?, 'chair', ?, 'question', '質疑', ?)", w.addBill(committee, session), session.key, NOW);
		const posts = divided ? [post(1), post(2), post(3)] : [post(1)];
		const tag = { kind: 'chair', role: 'chair', committee: divided ? null : '消費者保護', sessionKey: session.key };
		expect([...(await chairTagsOf(w.db, posts))]).toEqual(posts.map((id) => [id, tag]));
	}
	expect(ja.post.tags.chair('消費者保護', 'chair')).toBe('消費者保護委員会 委員長');
	expect(ja.post.tags.chair(null, 'director')).toBe('理事');
});

test('今月の参加者：2つ目の委員会の法案も、全体の人数で定足数を決め、ほかの行を作らない', async () => {
	const w = world(true);
	// 前の会期に行動した人が60人（全体の定足数は12票）
	for (let i = 0; i < 60; i++) w.run("INSERT INTO actions (kind, user_id, ip_hash, created_at) VALUES ('issue_post', ?, 'x', ?)", w.addUser(`p${i}`), previous.startsAt + i);
	const bills = [w.addBill(1, session, SHOHISHA), w.addBill(2, session, SHOHIN)];
	// 固定したあとで増えた行動は数えない
	w.run('INSERT INTO session_participants (committee_id, session_key, active_count, fixed_at) VALUES (1, ?, 100, 0)', session.key);
	await settleSession(w.db, session, previous, session.endsAt + 120_000, null);
	expect(w.all('SELECT committee_id, active_count FROM session_participants')).toEqual([{ committee_id: 1, active_count: 100 }]);
	expect(w.all('SELECT bill_id, quorum FROM bill_results ORDER BY bill_id')).toEqual(bills.map((bill_id) => ({ bill_id, quorum: 20 })));
});
