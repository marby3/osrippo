// Issue #251：動いている D1 に、あとから委員会と法律を足す SQL（設計書 docs/spec/251.md「動いている本番に委員会を足す手順」）
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test } from 'vitest';
import { SqlSplitter } from '../backup/plan';
import { addedFixture } from '../db/added-fixture';
import { ADDED_COMMITTEES } from '../db/added-laws';
import { openMemoryDb } from '../db/memory';
import { seedStatements, TARGET_LAWS } from '../db/seed';
import type { FetchJson } from '../egov/client';
import { openCommittees } from '../server/committees';
import { ifArticles, ifHeadOf } from '../server/if-world';
import { articlesOfRevision, currentRevision, lawPage, readableLawPage } from '../server/law';
import { syncLaw } from '../server/law-sync';
import { searchLaws } from '../server/search';
import { mirrorFiles } from '../domain/mirror';
import { mirrorSession } from '../server/mirror';
import { addCommitteeSql, asOfList, fetchCommittee } from './add-law';

const RODO = '322AC0000000049';
const CHOSAKU = '345AC0000000048';
const SEIJI = '323AC1000000194';
const [SHOHIN, , SHOHISHA] = TARGET_LAWS;
const NEW_YEAR = '2027-01-01';
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../tests/fixtures/egov/${name}.json`, import.meta.url), 'utf8'));
const base = seedStatements(TARGET_LAWS, fixture);
const load = addedFixture();

let sqlite: DatabaseSync;
let db: ReturnType<typeof openMemoryDb>['db'];
const all = (sql: string) => sqlite.prepare(sql).all().map((r) => ({ ...r })) as Record<string, unknown>[];
const one = (sql: string) => Object.values(all(sql)[0])[0];
const split = (sql: string) => {
	const s = new SqlSplitter();
	return [...s.push(sql), ...s.end()];
};
/** 1文ずつ流す。until 文目で止める */
const apply = (sql: string, until = Infinity) => split(sql).slice(0, until).forEach((s) => sqlite.exec(s));

/** 対象3法と、読める法律としての労働基準法、利用者、法案、票、IF世界の版のある D1 */
beforeEach(() => {
	({ sqlite, db } = openMemoryDb());
	for (const s of base) sqlite.exec(s);
	sqlite.exec(`
		INSERT INTO readable_laws (id, title, law_num, law_type, promulgation_date, revision_id, updated, headings, article_count, synced_updated) VALUES ('${RODO}', '労働基準法', 'x', 'Act', '1947-04-07', 'r', 'u2', '[]', 1, 'u1'), ('X', 'ほかの法律', 'y', 'Act', '1947-04-07', 'r', 'u', '[]', 1, 'u');
		INSERT INTO readable_law_names (name, law_id) VALUES ('労働基準法', '${RODO}');
		INSERT INTO readable_articles (id, law_id, seq, num, label, caption, paragraphs) VALUES (1, '${RODO}', 0, '1', '第1条', '', '[{"num":"1","text":"労働条件の古い条文","items":[]}]'), (2, 'X', 0, '1', '第1条', '', '[{"num":"1","text":"労働条件のほかの法律","items":[]}]');
		INSERT INTO readable_search (rowid, text) VALUES (1, '労働条件の古い条文'), (2, '労働条件のほかの法律');
		INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u', 'u', 'u@test.invalid', 0, 0);
		INSERT INTO bills (id, user_id, committee_id, kind, status, rev, next_rev, proposed_rev, title, affected, side_effects, created_at, updated_at, proposed_at) VALUES (1, 'u', 1, 'repeal', 'proposed', 1, 2, 1, '法案', 'a', 's', 0, 0, 1);
		INSERT INTO bill_laws (bill_id, rev, seq, action, law_id, base_revision_id, new_title, base_if_seq) SELECT 1, 1, 0, 'repeal', '${SHOHIN}', id, NULL, 0 FROM law_revisions WHERE law_id = '${SHOHIN}' AND status = 'enforced' ORDER BY seq DESC LIMIT 1;
		INSERT INTO votes (session_key, bill_id, user_id, choice, created_at, updated_at) VALUES ('2027-01', 1, 'u', 'yes', 0, 0);
		INSERT INTO session_participants (committee_id, session_key, active_count, fixed_at) VALUES (1, '2027-01', 7, 0);
	`);
});

const two = () => addCommitteeSql(2, load);
const three = () => addCommitteeSql(3, load, { asOf: NEW_YEAR });

test('委員会2：労働基準法と著作権法が、改正できる法律になり、読める法律の行と索引は消える', async () => {
	const { sql, checks } = two();
	expect(all(checks.before)).toEqual([Object.fromEntries(Object.keys(all(checks.before)[0]).map((k) => [k, 0]))]);
	apply(sql);
	expect((await openCommittees(db)).map((c) => [c.name, c.laws.map((l) => l.title)])).toEqual([
		['消費者保護', ['不当景品類及び不当表示防止法', '特定商取引に関する法律', '消費者契約法']],
		['はたらく・つくる', ['労働基準法', '著作権法']]
	]);
	const page = await lawPage(db, RODO);
	expect(page?.articles.map((a) => a.label)).toContain('第29条から第31条まで');
	const head = await ifHeadOf(db, RODO);
	expect((await ifArticles(db, RODO, head.branchRevisionId as string, head.seq)).find((a) => a.num === '39')?.paragraphs[1].text).toContain('｜一年｜一労働日');

	// 読める法律の本文は消え、一覧に使う行と名前は残る。ほかの法律には触れない
	expect(await readableLawPage(db, RODO)).toBeUndefined();
	expect(all('SELECT id, article_count, headings, synced_updated FROM readable_laws ORDER BY id')).toEqual([
		{ id: RODO, article_count: null, headings: null, synced_updated: 'u2' },
		{ id: 'X', article_count: 1, headings: '[]', synced_updated: 'u' }
	]);
	expect(all('SELECT id FROM readable_articles')).toEqual([{ id: 2 }]);
	expect(all(`SELECT rowid AS id FROM readable_search WHERE readable_search MATCH '"労働条件"'`)).toEqual([{ id: 2 }]);
	expect(one('SELECT count(*) FROM readable_law_names')).toBe(1);
	expect(Number(one(`SELECT count(*) FROM search_trigram t JOIN provision_versions v ON v.id = t.ref_id JOIN provisions p ON p.id = v.provision_id WHERE p.law_id = '${RODO}' AND search_trigram MATCH '"労働日"'`))).toBeGreaterThan(0);

	// 検索の並びは、対象3法のあと
	expect((await searchLaws(db, [], TARGET_LAWS)).map((l) => l.id)).toEqual([...TARGET_LAWS, RODO, CHOSAKU]);
	// あとの確かめは、期待の値と同じになる
	expect(all(checks.after)).toEqual([checks.expected]);
	expect(Object.values(checks.expected).length).toBeGreaterThan(5);
});

test('いまの3本の版、IF世界、法案、票、参加者は変わらない（比べる SELECT も、前とあとで同じ）', async () => {
	await ifHeadOf(db, SHOHISHA);
	const tables = all("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_%' AND name NOT LIKE 'readable_%' AND name NOT IN ('committees', 'committee_laws')").map((r) => String(r.name));
	const ours = ADDED_COMMITTEES.flatMap((c) => c.laws.map((l) => l.id));
	const dump = () =>
		Object.fromEntries(tables.map((t) => [t, all(`SELECT * FROM "${t}"`).filter((r) => !ours.some((id) => r.law_id === id || r.id === id) && !(Number(r.provision_id ?? r.id) >= 1_000_000 && t.startsWith('provision')))]));
	const before = dump();
	const compare = two().checks.compare;
	const numbers = all(compare);
	expect(numbers[0]).toMatchObject({ bills: 1, votes: 1, users: 1, participants: 7 });
	apply(two().sql);
	apply(three().sql);
	expect(dump()).toEqual(before);
	expect(all(compare)).toEqual(numbers);
	expect(all(three().checks.compare)).toEqual(numbers);
	// 本当に見ているか：いまの法律の条文が1つ変われば、違う値になる
	sqlite.exec("UPDATE provision_versions SET text = text || 'x' WHERE id = (SELECT min(id) FROM provision_versions WHERE text IS NOT NULL)");
	expect(all(compare)).not.toEqual(numbers);
});

test('もう一度流すと、1文目で止まって何も変わらない。途中で止まっても、流し直すと同じ形になる', async () => {
	const { sql } = two();
	const total = split(sql).length;
	const dump = () => JSON.stringify(['laws', 'law_revisions', 'provisions', 'provision_versions', 'search_trigram', 'search_bigram', 'readable_laws', 'readable_articles', 'committee_laws', 'if_branches'].map((t) => all(`SELECT * FROM ${t} ORDER BY 1, 2`)));
	apply(sql);
	const want = dump();
	expect(() => sqlite.exec(split(sql)[0])).toThrow(/constraint failed/);
	expect(dump()).toBe(want);

	for (const at of [2, Math.floor(total / 2), total - 1]) {
		({ sqlite, db } = openMemoryDb());
		for (const s of base) sqlite.exec(s);
		sqlite.exec(`INSERT INTO readable_laws (id, title, law_num, law_type, promulgation_date, revision_id, updated, headings, article_count, synced_updated) VALUES ('${RODO}', '労働基準法', 'x', 'Act', '1947-04-07', 'r', 'u2', '[]', 1, 'u1'), ('X', 'ほかの法律', 'y', 'Act', '1947-04-07', 'r', 'u', '[]', 1, 'u'); INSERT INTO readable_articles (id, law_id, seq, num, label, caption, paragraphs) VALUES (1, '${RODO}', 0, '1', '第1条', '', '[]'), (2, 'X', 0, '1', '第1条', '', '[{"num":"1","text":"労働条件のほかの法律","items":[]}]')`);
		apply(sql, at);
		// 途中では、どの画面からも選べない
		expect((await openCommittees(db)).map((c) => c.id), String(at)).toEqual([1]);
		// 途中のあいだに、だれかが法律のページを開いて、IF世界の分かれた所が決まった
		if (await currentRevision(db, RODO)) await ifHeadOf(db, RODO);
		apply(sql);
		expect(dump(), String(at)).toBe(want);
	}
});

test('前の確かめ：流せない理由が、欄の名前で分かり、SQL も1文目で止まる', () => {
	const { sql, checks } = two();
	const blocked = (prepare: string) => {
		sqlite.exec('SAVEPOINT s');
		sqlite.exec(prepare);
		const row = all(checks.before)[0];
		expect(() => sqlite.exec(split(sql)[0]), prepare).toThrow(/constraint failed/);
		sqlite.exec('ROLLBACK TO s');
		return Object.keys(row).filter((k) => row[k] !== 0);
	};
	expect(blocked(`DELETE FROM committee_laws WHERE law_id = '${SHOHIN}'`)).toEqual(['base_missing']);
	expect(blocked(`INSERT INTO provisions (id, law_id, kind) VALUES (1500000, '${SHOHIN}', 'article')`)).toEqual(['ids_used']);
	expect(blocked("INSERT INTO committees (id, name) VALUES (2, 'べつの名前')")).toEqual(['name_differs']);
	apply(sql);
	const row = all(checks.before)[0];
	expect(Object.keys(row).filter((k) => row[k] !== 0)).toEqual(['already_added']);
});

test('委員会3：1月1日の改正が「現行」になるまでは作らない。予行（asOf）では、その日の版が「いま」になる', async () => {
	expect(() => addCommitteeSql(3, load)).toThrow('2027-01-01');
	const { sql, rehearsal } = three();
	expect(rehearsal).toBe(true);
	expect(sql.slice(0, 200)).toContain('予行');
	apply(two().sql);
	apply(sql);
	const current = await currentRevision(db, SEIJI);
	expect(current?.enforcementDate).toBe(NEW_YEAR);
	expect((await ifHeadOf(db, SEIJI)).branchRevisionId).toBe(current?.id);
	expect(all(`SELECT status, count(*) AS n FROM law_revisions WHERE law_id = '${SEIJI}' GROUP BY status`)).toEqual([{ status: 'enforced', n: 7 }]);

	// 2026-01-01 の4つの版は、12月に「現行」だった版を最後に並べる（「現行」が移ったあとでも、履歴で22条の7が1月1日に変わったように見せない）
	const order = all(`SELECT id FROM law_revisions WHERE law_id = '${SEIJI}' AND enforcement_date = '2026-01-01' ORDER BY seq`).map((r) => r.id);
	expect(order.at(-1)).toBe(`${SEIJI}_20260101_507AC0000000041`);
	const text = async (id: string) => (await articlesOfRevision(db, id))[0].paragraphs[0].text;
	expect(await text(order.at(-1) as string)).toBe(await text(current?.id as string));
	expect((await openCommittees(db)).map((c) => c.name)).toEqual(['消費者保護', 'はたらく・つくる', '政治とお金']);
});

test('予行の日付の差し替え：その日までの施行予定が施行済みになり、いちばん新しい版だけが「現行」', () => {
	const rows = (load(`law_revisions_${SEIJI}`) as { revisions: { law_revision_id: string; current_revision_status: string; amendment_enforcement_date: string }[] }).revisions;
	const statuses = (date: string) => asOfList(rows, date).map((r) => r.current_revision_status);
	expect(statuses('2026-12-31')).toEqual(rows.map((r) => r.current_revision_status));
	expect(statuses(NEW_YEAR)).toEqual(['CurrentEnforced', ...Array(6).fill('PreviousEnforced')]);
	expect(rows[0].current_revision_status).toBe('UnEnforced');
});

test('足したあとの毎日の同期：変化なしで終わる', async () => {
	const egov: FetchJson = async (url) => load(new URL(url).pathname.split('/').slice(-2).join('_'));
	apply(two().sql);
	for (const id of [RODO, CHOSAKU]) expect(await syncLaw(db, id, egov), id).toEqual({ changed: false, skipped: [] });
});

test('公開ミラー：足した法律も、条ごとのファイルになる', async () => {
	apply(two().sql);
	apply(three().sql);
	// 取り込みまで終えた会期
	sqlite.exec("DELETE FROM votes; DELETE FROM bill_laws; DELETE FROM bills; INSERT INTO if_import_runs (session_key, law_id, created_at) SELECT '2026-05', id, 0 FROM laws");
	const snapshot = await mirrorSession(db, '2026-05', Date.parse('2027-02-02T00:00:00+09:00'));
	const files = [...mirrorFiles(snapshot as NonNullable<typeof snapshot>).keys()];
	expect(files).toEqual(expect.arrayContaining([`${RODO}/第29条から第31条まで.md`, `${RODO}/第39条.md`, `${CHOSAKU}/第104条の21.md`, `${SEIJI}/第22条の7.md`]));
});

test('e-Gov から取る：1件ずつ間をあけ、要る版だけを読み、形が違えば書かない。取ってあるものは、変わりうる版だけを読み直す', async () => {
	const calls: string[] = [];
	const waits: number[] = [];
	const files = new Map<string, unknown>();
	const store = { has: (n: string) => files.has(n), write: (n: string, v: unknown) => void files.set(n, v) };
	const egov: FetchJson = async (url) => (calls.push(url), load(new URL(url).pathname.split('/').slice(-2).join('_')));
	const wait = async (ms: number) => void waits.push(ms);
	await fetchCommittee(3, egov, wait, store);
	expect(calls).toHaveLength(8);
	expect(waits).toEqual(Array(7).fill(1000));
	expect([...files.keys()].filter((k) => k.startsWith('law_data_'))).toHaveLength(7);
	// 2回目：施行済みで「現行」でない版は、もう変わらない
	calls.length = 0;
	await fetchCommittee(3, egov, wait, store);
	expect(calls.map((c) => c.split('/').at(-1))).toEqual([SEIJI, `${SEIJI}_20260101_507AC0000000041`, `${SEIJI}_20270101_506AC1000000064`, `${SEIJI}_20270101_507AC1000000002`]);

	files.clear();
	await expect(fetchCommittee(3, async (url) => (url.includes('law_data') ? { revision_info: {}, law_full_text: {} } : egov(url)), wait, store)).rejects.toThrow('別の版');
	expect([...files.keys()].filter((k) => k.startsWith('law_data_'))).toEqual([]);
});
