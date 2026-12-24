// Issue #251：動いている D1 に、あとから委員会と法律を足す SQL（設計書 docs/spec/251.md「動いている本番に委員会を足す手順」）
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test, vi } from 'vitest';
import { SqlSplitter } from '../backup/plan';
import { addedFixture } from '../db/added-fixture';
import { ADDED_COMMITTEES } from '../db/added-laws';
import { openMemoryDb } from '../db/memory';
import { seedStatements, TARGET_LAWS } from '../db/seed';
import type { FetchJson } from '../egov/client';
import { openCommittees } from '../server/committees';
import { sessionAt } from '../domain/session';
import { ifArticles, ifHeadOf, importReal } from '../server/if-world';
import { articlesOfRevision, currentRevision, lawPage, readableLawPage } from '../server/law';
import { sessionParticipants } from '../server/bills';
import { syncAll, syncLaw } from '../server/law-sync';
import { runSessionEnd } from '../server/results';
import { stanceStatsOf } from '../server/stance-stats';
import { taikaiSql, type TaikaiInput } from '../db/taikai';
import { searchLaws } from '../server/search';
import { mirrorFiles } from '../domain/mirror';
import { mirrorSession } from '../server/mirror';
import { addCommitteeSql, asOfList, fetchCommittee } from './add-law';

// 法律の取り込みを通すので、負荷の高い機械でも時間切れにしない（Issue #231 基準12）
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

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
const fill = () => {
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
};
beforeEach(fill);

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

test('もう一度流すと、1文目で止まって何も変わらない。引っ込めるのと、もう一度出すのは、committee_laws の行だけで行う', async () => {
	const { sql, checks, hide, show } = two();
	const tables = () => JSON.stringify(['laws', 'law_revisions', 'provisions', 'provision_versions', 'search_trigram', 'readable_laws', 'readable_articles', 'committees', 'committee_laws'].map((t) => all(`SELECT * FROM ${t} ORDER BY 1, 2`)));
	const open = async () => (await openCommittees(db)).map((c) => c.id);
	apply(sql);
	const want = tables();
	expect(() => sqlite.exec(split(sql)[0])).toThrow(/constraint failed/);
	expect(tables()).toBe(want);

	apply(hide);
	expect(await open()).toEqual([1]);
	// 引っ込めたあいだに足す SQL を流しても、止まる（そのあとの同期や取り込みの行を消さない）
	expect(all(checks.before)[0]).toMatchObject({ already_added: 1 });
	expect(() => sqlite.exec(split(sql)[0])).toThrow(/constraint failed/);
	apply(show);
	apply(show);
	expect(await open()).toEqual([1, 2]);
	expect(tables()).toBe(want);

	// 法案がもうあれば、引っ込めない
	sqlite.exec(`INSERT INTO bill_laws (bill_id, rev, seq, action, law_id, base_revision_id, base_if_seq) SELECT 1, 2, 0, 'repeal', '${RODO}', id, 0 FROM law_revisions WHERE law_id = '${RODO}'`);
	apply(hide);
	expect(await open()).toEqual([1, 2]);

	// 足していない委員会は、「出す」だけでは出ない
	apply(three().show);
	expect(await open()).toEqual([1, 2]);
});

test('途中で止まったら、翌日でも流し直せる：毎日の処理が取り込みの記録を書き、ほかの法律の番号が進んでいても、同じ形になる', async () => {
	const { sql, checks, show } = two();
	const statements = split(sql);
	const ours = `('${RODO}', '${CHOSAKU}')`;
	const added = () =>
		JSON.stringify([
			all(`SELECT * FROM laws WHERE id IN ${ours} ORDER BY id`),
			all(`SELECT * FROM law_revisions WHERE law_id IN ${ours} ORDER BY id`),
			all(`SELECT * FROM provisions WHERE law_id IN ${ours} ORDER BY id`),
			all(`SELECT v.* FROM provision_versions v JOIN provisions p ON p.id = v.provision_id WHERE p.law_id IN ${ours} ORDER BY v.id`),
			all('SELECT ref_id, text FROM search_trigram WHERE ref_id >= 1000000 ORDER BY ref_id'),
			all('SELECT ref_id, text FROM search_bigram WHERE ref_id >= 1000000 ORDER BY ref_id'),
			all('SELECT id FROM readable_articles')
		]);
	apply(sql);
	const want = added();
	const first = (word: string, n = 0) => statements.findIndex((s, i) => i > n && s.startsWith(word));
	const provisions = first('INSERT INTO provisions');
	// 行だけ、番号を使い始めた所、版の途中、2本目の途中、入れ終わった印の前
	const points = [2, provisions, provisions + 1, provisions + 2, first('INSERT INTO provision_versions') + 1, first('INSERT INTO provisions', first('INSERT INTO search_bigram')) + 1, first('INSERT INTO committees')];
	for (const at of points) {
		fill();
		apply(sql, at);
		expect((await openCommittees(db)).map((c) => c.id), String(at)).toEqual([1]);
		// 0:01 の会期の処理（取り込みと、その記録）
		const last = sessionAt(Date.parse('2026-12-15T00:00:00+09:00'), null);
		await importReal(db, last, last.endsAt + 60_000);
		// ほかの法律の行が、いまの最大の番号の次に入る（同期と、可決した法案で足した条。law-sync.ts、if-world.ts）
		const other = Number(sqlite.prepare(`INSERT INTO provisions (law_id, kind) VALUES ('${SHOHISHA}', 'article')`).run().lastInsertRowid);
		const version = Number(sqlite.prepare(`INSERT INTO provision_versions (id, provision_id, from_revision_id, num, caption, change) SELECT (SELECT max(id) + 1 FROM provision_versions), ?, id, '99_9', '', 'added' FROM law_revisions WHERE law_id = '${SHOHISHA}' ORDER BY seq DESC LIMIT 1`).run(other).lastInsertRowid);
		sqlite.prepare("INSERT INTO search_trigram (kind, ref_id, text) VALUES ('provision', ?, 'ほかの法律の行')").run(version);

		expect(Object.values(all(checks.before)[0]), String(at)).toEqual([0, 0, 0, 0, 0]);
		apply(sql);
		expect(all(checks.after), String(at)).toEqual([checks.expected]);
		sqlite.prepare("DELETE FROM search_trigram WHERE text = 'ほかの法律の行'").run();
		expect(added(), String(at)).toBe(want);
		expect(all(`SELECT p.law_id FROM provision_versions v JOIN provisions p ON p.id = v.provision_id WHERE v.id = ${version}`)).toEqual([{ law_id: SHOHISHA }]);
	}
	// 印のあとで止まったら、足す SQL は止まる。「出す」で終わる
	for (const at of [first('INSERT INTO committees') + 1, statements.length - 1]) {
		fill();
		apply(sql, at);
		expect(all(checks.before)[0], String(at)).toMatchObject({ already_added: 1 });
		apply(show);
		expect(all(checks.after), String(at)).toEqual([checks.expected]);
		expect(added(), String(at)).toBe(want);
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

/** 予行の日付にした一覧を返す e-Gov。extra は、あとから施行された版 */
const egovOf =
	(asOf: string, extra: { lawId: string; row: Record<string, unknown>; body: unknown }[] = []): FetchJson =>
	async (url) => {
		const name = new URL(url).pathname.split('/').slice(-2).join('_');
		const added = extra.find((e) => name === `law_data_${e.row.law_revision_id}`);
		if (added) return added.body;
		const from = TARGET_LAWS.some((id) => name.includes(id)) ? fixture : load;
		if (!name.startsWith('law_revisions_')) {
			const body = from(name) as Record<string, unknown>;
			return { ...body, revision_info: { law_revision_id: name.slice('law_data_'.length) } };
		}
		const list = from(name) as { revisions: { amendment_enforcement_date: string; current_revision_status: string }[] };
		const rows = extra.filter((e) => name.endsWith(e.lawId)).map((e) => e.row);
		const revisions = asOfList(list.revisions, asOf).map((r) => (rows.length && r.current_revision_status === 'CurrentEnforced' ? { ...r, current_revision_status: 'PreviousEnforced' } : r));
		const at = revisions.findIndex((r) => r.current_revision_status !== 'UnEnforced');
		return { ...list, revisions: [...revisions.slice(0, at), ...rows, ...revisions.slice(at)] };
	};

test('足したあとの毎日の同期：政治資金規正法を含む6本とも、変化なしで終わる', async () => {
	apply(two().sql);
	apply(three().sql);
	for (const { id } of all('SELECT id FROM laws ORDER BY id') as { id: string }[]) expect(await syncLaw(db, id, egovOf(NEW_YEAR)), id).toEqual({ changed: false, skipped: [] });
	expect(all('SELECT count(*) AS n FROM laws')).toEqual([{ n: 6 }]);
});

/** 本文の文字を置きかえた、新しい版（現実の改正） */
function amended(lawId: string, date: string, from: (name: string) => unknown, baseId: string, replace: [string, string][]) {
	const base = (from(`law_revisions_${lawId}`) as { revisions: Record<string, unknown>[] }).revisions.find((x) => x.law_revision_id === baseId);
	const id = `${lawId}_${date.replaceAll('-', '')}_509AC0000000001`;
	let text = JSON.stringify((from(`law_data_${baseId}`) as { law_full_text: unknown }).law_full_text);
	for (const [a, b] of replace) {
		if (!text.includes(a)) throw new Error(`本文にない：${a}`);
		text = text.replace(a, b);
	}
	return { lawId, row: { ...base, law_revision_id: id, amendment_enforcement_date: date, amendment_promulgate_date: date, amendment_law_title: 'あとの改正法', current_revision_status: 'CurrentEnforced' }, body: { revision_info: { law_revision_id: id }, law_full_text: JSON.parse(text) } };
}

test('足したあとの2日：同期、会期の終わり（可決の反映と現実の改正の取り込み）、ミラー、退会が、足した法律といまの法律の両方で動く', async () => {
	const at = (t: string) => Date.parse(`${t}+09:00`);
	const S = sessionAt(at('2027-02-10T00:00:00'), null);
	const P = sessionAt(S.startsAt - 1, null);
	const NEXT = sessionAt(S.endsAt, null);
	sqlite.exec('DELETE FROM votes; DELETE FROM bill_laws; DELETE FROM bills');
	apply(two().sql);
	apply(three().sql);
	const run = (sql: string, ...v: (string | number | null)[]) => Number(sqlite.prepare(sql).run(...v).lastInsertRowid);
	const syncDay = async (egov: FetchJson) => {
		const result = await syncAll(db, egov);
		expect(result.failed).toEqual([]);
	};

	// 2月に発議して採決：足した3本と、いまの法律。条を足すもの（番号を新しく振る）と、廃止も
	const para = (text: string) => JSON.stringify([{ num: '1', text, items: [] }]);
	const voters = Array.from({ length: 12 }, (_, i) => `voter-00000${String(i).padStart(2, '0')}`);
	for (const v of voters) {
		run('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)', v, v, `${v}@test.invalid`);
		run("INSERT INTO actions (kind, user_id, ip_hash, created_at) VALUES ('issue_post', ?, 'x', ?)", v, P.startsAt + 1);
	}
	const idOf = async (lawId: string, num: string) => {
		const head = await ifHeadOf(db, lawId);
		return (await ifArticles(db, lawId, head.branchRevisionId as string, head.seq)).find((a) => a.num === num)?.id as number;
	};
	let order = 0;
	const bill = async (lawId: string, committee: number, action: 'amend' | 'repeal', changes: { num: string; op: 'amend' | 'add'; text: string }[]) => {
		const head = await ifHeadOf(db, lawId);
		const id = run("INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, proposed_rev, title, affected, side_effects, created_at, updated_at, proposed_at) VALUES ('u', ?, ?, 'proposed', 1, 2, 1, ?, 'a', 's', 0, 0, ?)", committee, action, `法案 ${lawId}`, S.startsAt + ++order);
		run("INSERT INTO bill_laws (bill_id, rev, seq, action, law_id, base_revision_id, base_if_seq) VALUES (?, 1, 0, ?, ?, ?, 0)", id, action, lawId, head.branchRevisionId as string);
		for (const c of changes) run("INSERT INTO bill_changes (bill_id, rev, law_seq, num, op, provision_id, caption, body) VALUES (?, 1, 0, ?, ?, ?, '（見出し）', ?)", id, c.num, c.op, c.op === 'add' ? null : await idOf(lawId, c.num), para(c.text));
		for (const v of voters) run("INSERT INTO votes (session_key, bill_id, user_id, choice, created_at, updated_at) VALUES (?, ?, ?, 'yes', 0, 0)", S.key, id, v);
		return id;
	};
	const bills = [
		await bill(RODO, 2, 'amend', [{ num: '28', op: 'amend', text: 'IF法律の28条' }, { num: '28_2', op: 'add', text: 'IF法律で足した28条の2' }]),
		await bill(SHOHISHA, 1, 'amend', [{ num: '1', op: 'amend', text: 'IF法律の1条' }, { num: '2_2', op: 'add', text: 'IF法律で足した2条の2' }]),
		await bill(SEIJI, 3, 'amend', [{ num: '22_7', op: 'amend', text: 'IF法律の22条の7' }]),
		await bill(CHOSAKU, 2, 'repeal', [])
	];

	// 2月20日に、労働基準法（可決した28条と、触れていない56条）と消費者契約法の、現実の改正が施行される
	const current = (lawId: string) => one(`SELECT id FROM law_revisions WHERE law_id = '${lawId}' AND status = 'enforced' ORDER BY seq DESC LIMIT 1`) as string;
	const later = [
		amended(RODO, '2027-02-20', load, current(RODO), [['賃金の最低基準', '賃金の新しい最低基準'], ['児童が満十五歳', '児童が満十六歳']]),
		amended(SHOHISHA, '2027-02-20', fixture, current(SHOHISHA), [['消費者と事業者との間の情報の質', '消費者と事業者の間の情報の質']])
	];
	await syncDay(egovOf(NEW_YEAR, later));
	for (const l of later) expect(current(l.lawId)).toBe(l.row.law_revision_id);

	// 退会の1回目（採決の週）
	const U = voters[0];
	const input = (step: 1 | 2, madeAt: number): TaikaiInput => ({ step, user: U, madeAt, withdrawnAt: S.voteAt + 3_600_000, retry: false, identity: 'login', number: 482913, token: 'abc123', row2: 'row2-0000-0000-0001' });
	for (const x of taikaiSql(input(1, S.voteAt)).statements) sqlite.exec(x);

	// 1日目：3月1日 0:01
	const day1 = S.endsAt + 60_000;
	await runSessionEnd(db, day1);
	expect(all('SELECT bill_id, outcome, quorum FROM bill_results ORDER BY bill_id')).toEqual(bills.map((bill_id) => ({ bill_id, outcome: 'passed', quorum: 10 })));
	expect(all('SELECT law_id FROM if_revisions ORDER BY law_id').map((x) => x.law_id)).toEqual([RODO, SEIJI, CHOSAKU, SHOHISHA].sort());
	expect(all('SELECT * FROM bill_adjustments')).toEqual([]);
	const text = async (lawId: string, num: string) => {
		const head = await ifHeadOf(db, lawId);
		return (await ifArticles(db, lawId, head.branchRevisionId as string, head.seq)).find((a) => a.num === num)?.paragraphs[0].text;
	};
	expect(await text(RODO, '28')).toBe('IF法律の28条');
	expect(await text(RODO, '28_2')).toBe('IF法律で足した28条の2');
	expect(await text(RODO, '56')).toContain('満十六歳');
	expect(await text(SHOHISHA, '1')).toBe('IF法律の1条');
	expect(await text(SHOHISHA, '2_2')).toBe('IF法律で足した2条の2');
	expect(await text(SEIJI, '22_7')).toBe('IF法律の22条の7');
	expect((await ifHeadOf(db, CHOSAKU)).repealed).toBe(true);
	// 可決した条とぶつかった、現実の改正
	expect(all('SELECT law_id, num FROM if_import_articles WHERE conflict = 1 ORDER BY law_id')).toEqual([{ law_id: RODO, num: '28' }, { law_id: SHOHISHA, num: '1' }]);
	expect(Number(one(`SELECT count(*) FROM if_import_runs WHERE session_key = '${S.key}'`))).toBe(6);

	// 2日目：もう一度、同期と会期の処理。何も増えない。政治資金規正法に、3月1日の改正が来る
	const counts = () => all("SELECT (SELECT count(*) FROM if_revisions) AS a, (SELECT count(*) FROM if_imports) AS b, (SELECT count(*) FROM if_import_articles) AS c, (SELECT count(*) FROM bill_results) AS d, (SELECT count(*) FROM chair_elections) AS e, (SELECT count(*) FROM if_added_articles) AS f");
	const before = counts();
	const third = amended(SEIJI, '2027-03-01', load, current(SEIJI), [['寄附をしようとする者の意思', '寄附をする者の意思']]);
	await syncDay(egovOf(NEW_YEAR, [...later, third]));
	await runSessionEnd(db, day1 + 86_400_000);
	expect(counts()).toEqual(before);
	expect(current(SEIJI)).toBe(third.row.law_revision_id);
	expect(await text(SEIJI, '22_7')).toBe('IF法律の22条の7');

	// ミラー
	const snapshot = await mirrorSession(db, S.key, day1 + 86_400_000);
	const files = mirrorFiles(snapshot as NonNullable<typeof snapshot>);
	expect(files.get(`${RODO}/第28条の2.md`)).toContain('IF法律で足した28条の2');
	expect(files.get(`${SHOHISHA}/第2条の2.md`)).toContain('IF法律で足した2条の2');
	expect(files.get(`${SEIJI}/第22条の7.md`)).toContain('IF法律の22条の7');
	expect([...files.keys()].some((k) => k.startsWith(CHOSAKU))).toBe(false);

	// 退会の2回目
	await sessionParticipants(db, 1, NEXT, S, day1);
	for (const id of bills) await stanceStatsOf(db, { id, proposedAt: S.startsAt + 1 }, null, day1);
	for (const x of taikaiSql(input(2, day1 + 86_400_000)).statements) sqlite.exec(x);
	expect(one(`SELECT count(*) FROM votes WHERE user_id = '${U}'`)).toBe(0);
	// 本人の票だけが消え、公開した結果の数は変わらない
	expect(one('SELECT count(*) FROM votes')).toBe((voters.length - 1) * bills.length);
	expect(all('SELECT DISTINCT yes FROM bill_results')).toEqual([{ yes: voters.length }]);
	expect(all('PRAGMA foreign_key_check')).toEqual([]);
	// 引っ込める命令は、法案があるので効かない
	apply(two().hide);
	expect((await openCommittees(db)).map((c) => c.id)).toEqual([1, 2, 3]);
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
