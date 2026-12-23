// Issue #231：可決して IF世界に入った法案を隠したときの条文と、公開ミラー（設計書 docs/spec/231.md の M〜S）。隠す操作はまだないので、状態は SQL で直接変える。
// 会期の処理（結果、反映、現実の改正の取り込み）は実物を通す。現実の改正はテストの法令を実際の同期で入れる（e-Gov は呼ばない）
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { sessionAt, type Session } from '../domain/session';
import type { FetchJson } from '../egov/client';
import { mirrorFiles, PROGRESS_FILE } from '../domain/mirror';
import { runMirror } from '../mirror/batch';
import { hiddenAmendmentsFor, reportedAmendments } from '../server/amendment-moderation';
import { amendableArticles, createAmendment, listAmendments } from '../server/amendments';
import { checkBillForm, type BillFormValues } from '../server/bill-form';
import { billById, billChangeViews, billFullText, draftArticles } from '../server/bills';
import { ifArticles, ifHeadOf, ifLawPage, ifPlacesOf, importPage, importReal, proposeBlock, staleArticles } from '../server/if-world';
import { replayOf } from '../server/kaiki';
import { syncLaw } from '../server/law-sync';
import { mirrorSession, mirrorSessions } from '../server/mirror';
import { priorAmendmentResults, settleSession } from '../server/results';
import { adoptedAmendments } from '../server/watashi';
import { openMemoryDb, type MemoryDb } from './memory';
import { seedStatements } from './seed';

// 法律の取り込みを通すので、負荷の高い機械でも時間切れにしない（Issue #231 基準12）
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const SECRET = 'ひみつの文字列';
const MASK = '運営が非表示にしました';
const TITLE = '運営が非表示にした法案';
const LAW_TITLE = '運営が非表示にした法律';
const jst = (s: string) => Date.parse(`${s}+09:00`);
const S = sessionAt(jst('2030-05-10T00:00:00'), null);
const NEXT = sessionAt(S.endsAt, null);
const LAST = sessionAt(NEXT.endsAt, null);
const previousOf = (s: Session) => sessionAt(s.startsAt - 1, null);
const after = (s: Session) => s.endsAt + 60_000;
const LAW = 'L1';
const BASE = 'L1_base';
/** 条ごとに別の漢字を並べた本文（条どうしが似ない） */
const textOf = (n: number, tail = '') => String.fromCodePoint(0x4e00 + n * 97).repeat(40) + tail;
const lawNode = (rows: { num: string; text: string }[]) => ({
	tag: 'Law',
	children: [{ tag: 'LawBody', children: [{ tag: 'MainProvision', children: rows.map((a) => ({ tag: 'Article', attr: { Num: a.num }, children: [{ tag: 'ArticleCaption', children: ['（見出し）'] }, { tag: 'Paragraph', attr: { Num: '1' }, children: [{ tag: 'ParagraphSentence', children: [a.text] }] }] })) }] }]
});
const BASE_ROWS = [1, 2, 3, 4, 5].map((n) => ({ num: String(n), text: textOf(n) }));

let sqlite: DatabaseSync;
let db: MemoryDb;
const run = (sql: string, ...p: (string | number | null)[]) => Number(sqlite.prepare(sql).run(...p).lastInsertRowid);
const all = (sql: string) => JSON.parse(JSON.stringify(sqlite.prepare(sql).all()));
const load = async (id: number) => (await billById(db, id))!;
const hide = (id: number, status = 'hidden') => run("UPDATE bills SET moderation_status = ?, moderation_actor = 'operator', moderation_changed_at = 0 WHERE id = ?", status, id);
let users = 0;
const addUser = (id = `f${++users}`) => {
	run('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)', id, id, `${id}@test.invalid`);
	return id;
};
const para = (text: string) => [{ num: '1', text, items: [] }];
type Change = { num: string; op: 'amend' | 'add' | 'delete'; text?: string; caption?: string };
type Law = { action: 'amend' | 'enact' | 'repeal'; newTitle?: string; baseIfSeq?: number; changes: Change[] };
const provisionOf = (num: string) => (sqlite.prepare("SELECT v.provision_id AS id FROM provision_versions v JOIN provisions p ON p.id = v.provision_id WHERE p.law_id = 'L1' AND p.kind = 'article' AND v.num = ? AND v.from_revision_id = ?").get(num, BASE) as { id: number }).id;

function bill(title: string, laws: Law[], at: number | null) {
	const id = run(
		"INSERT INTO bills (user_id, committee_id, kind, status, rev, next_rev, proposed_rev, title, affected, side_effects, created_at, updated_at, proposed_at) VALUES ('author', 1, ?, ?, 1, 2, ?, ?, 'a', 's', 0, 0, ?)",
		laws[0].action,
		at === null ? 'draft' : 'proposed',
		at === null ? null : 1,
		title,
		at
	);
	run('INSERT INTO bill_solutions (bill_id, rev, seq, solution_id) VALUES (?, 1, 0, 1)', id);
	for (const [seq, l] of laws.entries()) {
		const enact = l.action === 'enact';
		run('INSERT INTO bill_laws (bill_id, rev, seq, action, law_id, base_revision_id, new_title, base_if_seq) VALUES (?, 1, ?, ?, ?, ?, ?, ?)', id, seq, l.action, enact ? null : LAW, enact ? null : BASE, l.newTitle ?? null, l.baseIfSeq ?? 0);
		for (const c of l.changes)
			run('INSERT INTO bill_changes (bill_id, rev, law_seq, num, op, provision_id, caption, body) VALUES (?, 1, ?, ?, ?, ?, ?, ?)', id, seq, c.num, c.op, c.op === 'add' ? null : provisionOf(c.num), c.op === 'delete' ? null : (c.caption ?? '（見出し）'), c.op === 'delete' ? null : JSON.stringify(para(c.text ?? '本文')));
	}
	return id;
}
const vote = (s: Session, id: number) => {
	for (let i = 0; i < 10; i++) {
		const v = addUser();
		run("INSERT INTO actions (kind, user_id, ip_hash, created_at) VALUES ('issue_post', ?, 'x', 0)", v);
		run("INSERT INTO votes (session_key, bill_id, user_id, choice, created_at, updated_at) VALUES (?, ?, ?, 'yes', 0, 0)", s.key, id, v);
	}
};
/** Cron と同じ順：結果と反映のあと、現実の改正の取り込み */
const close = async (s: Session) => {
	run('INSERT OR IGNORE INTO session_participants (committee_id, session_key, active_count, fixed_at) VALUES (1, ?, 0, 0)', s.key);
	expect(await settleSession(db, s, previousOf(s), after(s), null)).toBe(true);
	await importReal(db, s, after(s));
};
let revise: (id: string, date: string, rows: { num: string; text: string }[]) => Promise<void>;

/** 可決して反映された2本：改正（第1条の書きかえ、第3条の2の追加、第4条の削除）と、関連法のある制定（新法＋第2条の書きかえ） */
let amend: number;
let enact: number;
const HIDDEN = () => [amend, enact];
/** 現実の改正で、IF世界で変えた第1条がぶつかり、変えていない第5条が変わる */
const reviseReal = () => revise('L1_r1', '2030-05-20', BASE_ROWS.map((r) => (r.num === '1' || r.num === '5' ? { ...r, text: `${r.text}を改める` } : r)));

/** 毎回同じ番号になるよう、DB から作り直す */
async function setup() {
	({ sqlite, db } = openMemoryDb());
	users = 0;
	addUser('author');
	addUser('helper');
	run("INSERT INTO issues (id, user_id, title, affected, example, created_at) VALUES (1, 'author', '課題', 'a', 'e', 0)");
	run("INSERT INTO solutions (id, issue_id, user_id, body, created_at) VALUES (1, 1, 'author', '解決策', 0)");
	const row = (id: string, date: string) => ({ law_revision_id: id, law_title: '試験法', law_title_kana: null, amendment_enforcement_date: date, amendment_law_title: `${id}の改正法`, amendment_law_num: null, amendment_promulgate_date: date, current_revision_status: 'PreviousEnforced', repeal_status: 'None' });
	const list = [row(BASE, '2017-01-01')];
	const texts = new Map([[BASE, BASE_ROWS]]);
	const fetchJson: FetchJson = async (url) => {
		if (url.includes('/law_revisions/')) return { law_info: { law_num: '番号' }, revisions: [...list].reverse() };
		const id = decodeURIComponent(url.split('/').at(-1) as string);
		return { revision_info: { law_revision_id: id }, law_full_text: lawNode(texts.get(id)!) };
	};
	for (const statement of seedStatements([LAW], (name: string) => (name.startsWith('law_revisions_') ? { law_info: { law_num: '番号' }, revisions: [...list].reverse() } : { law_full_text: lawNode(BASE_ROWS) }), { provisionId: 1, versionId: 1 })) sqlite.exec(statement);
	await syncLaw(db, LAW, fetchJson);
	run("INSERT OR IGNORE INTO committee_laws (committee_id, law_id) VALUES (1, 'L1')");
	revise = async (id, date, rows) => {
		list.push(row(id, date));
		texts.set(id, rows);
		await syncLaw(db, LAW, fetchJson);
	};
	amend = bill(`${SECRET}の改正案`, [{ action: 'amend', changes: [{ num: '1', op: 'amend', text: `${SECRET}の第1条`, caption: `（${SECRET}）` }, { num: '3_2', op: 'add', text: `${SECRET}の第3条の2`, caption: `（${SECRET}）` }, { num: '4', op: 'delete' }] }], S.startsAt + 1);
	enact = bill(`${SECRET}の制定案`, [{ action: 'enact', newTitle: `${SECRET}法`, changes: [{ num: '1', op: 'add', text: `${SECRET}の目的`, caption: `（${SECRET}）` }] }, { action: 'amend', changes: [{ num: '2', op: 'amend', text: `${SECRET}の第2条`, caption: `（${SECRET}）` }] }], S.startsAt + 2);
	vote(S, amend);
	vote(S, enact);
}
beforeEach(setup);

const mirrored = async (s: Session) => [...mirrorFiles((await mirrorSession(db, s.key, after(s)))!)];

test('基準2・M・N・R・S：隠した法案の条文、見出し、題名、新法の法令名が、IF世界のページ、書く画面の条文、取り込みの一覧、ぶつかった条文、リプレイ、公開ミラーに出ず、戻すと出る', async () => {
	// 新法の条への、可決した修正案（法令名が場所に付く）
	const made = await createAmendment(db, { userId: 'helper', registeredAt: 0, ipHash: 'x' }, { billId: enact, sessionKey: S.key, baseRev: 1, lawSeq: 0, num: '1', provisionId: null, paragraphs: para('直した'), reason: null }, S.deliberationAt);
	if (!made.ok) throw new Error('修正案を出せなかった');
	await reviseReal();
	await close(S);
	run("UPDATE amendments SET status = 'passed' WHERE id = ?", made.id);
	// 第1条と第2条を、分岐した版（反映の前）を基に変える下書き
	const draft = bill('下書き', [{ action: 'amend', changes: [{ num: '1', op: 'amend' }, { num: '2', op: 'amend' }] }], null);
	const law = (await load(draft)).laws[0];

	const read = async () => ({
		page: await ifLawPage(db, LAW),
		enacted: await ifLawPage(db, `if-${enact}`),
		// 条文の JSON（/houan/kaku/joubun）は、この戻り値をそのまま返す
		form: await draftArticles(db, LAW),
		imports: await importPage(db, LAW, 1),
		stale: await staleArticles(db, law),
		places: await ifPlacesOf(db, enact, 1),
		prior: await priorAmendmentResults(db, enact, S.key),
		adopted: (await adoptedAmendments(db, 'helper')).rows,
		replay: await replayOf(db, S),
		mirror: await mirrored(S)
	});
	const before = await read();
	for (const [name, value] of Object.entries(before)) expect(JSON.stringify(value), name).toContain(SECRET);
	for (const status of ['hidden', 'auto_hidden']) {
		for (const id of HIDDEN()) hide(id, status);
		const now = await read();
		for (const [name, value] of Object.entries(now)) expect(JSON.stringify(value), `${status} ${name}`).not.toContain(SECRET);

		const page = now.page!;
		const at = (num: string) => page.articles.find((a) => a.num === num)!;
		// 条の番号は残し、前の条文には戻さない（O）
		expect(page.articles.map((a) => a.num)).toEqual(before.page!.articles.map((a) => a.num));
		for (const num of ['1', '2', '3_2', '4']) expect(at(num), num).toMatchObject({ caption: '', paragraphs: para(MASK), changedBy: { title: TITLE } });
		expect(at('3')).toEqual(before.page!.articles.find((a) => a.num === '3'));
		expect(now.enacted).toMatchObject({ law: { id: `if-${enact}`, title: LAW_TITLE }, enactedBy: { id: enact, title: TITLE }, articles: [{ num: '1', caption: '', paragraphs: para(MASK) }] });
		// 書く画面では選べない印が付く（P）
		expect(now.form!.articles.filter((a) => a.hidden).map((a) => a.num)).toEqual(['1', '2', '3_2', '4']);
		expect(now.imports!.imports[0].conflicts).toEqual([expect.objectContaining({ num: '1', ifCaption: '', ifBody: MASK, bill: { id: amend, title: TITLE } })]);
		expect(now.stale.map((a) => [a.num, a.caption, a.body])).toEqual([['1', '', MASK], ['2', '', MASK]]);
		expect(now.places[0]).toEqual({ lawId: `if-${enact}`, title: LAW_TITLE });
		expect(now.adopted[0]).toMatchObject({ billTitle: TITLE, lawTitle: LAW_TITLE });
		// ミラーは、隠した条もファイルを残す
		expect(now.mirror).toHaveLength(before.mirror.length);
		expect(JSON.stringify(now.mirror)).toContain(MASK);
		expect(JSON.stringify(now.mirror)).toContain(LAW_TITLE);
	}
	for (const id of HIDDEN()) hide(id, 'restored');
	expect(await read()).toEqual(before);
});

test('基準2・N・R：IF世界で法令を廃止した法案を隠すと、廃止されたことは残り、題名だけを置き換える', async () => {
	run('DELETE FROM votes');
	const repeal = bill(`${SECRET}の廃止案`, [{ action: 'repeal', changes: [] }], S.startsAt + 3);
	vote(S, repeal);
	await close(S);
	expect((await ifLawPage(db, LAW))!.repealedBy).toEqual({ id: repeal, title: `${SECRET}の廃止案` });
	hide(repeal);
	expect(await ifLawPage(db, LAW)).toMatchObject({ repealed: true, repealedBy: { id: repeal, title: TITLE } });
	expect(JSON.stringify(await ifLawPage(db, LAW))).not.toContain(SECRET);
});

test('基準2・N・Q：あとの法案が同じ条を変えていれば、いまの条文はその法案のものを出す。その法案の「いま」の側、変えない条、修正案の見出しには、隠した文を出さない', async () => {
	await close(S);
	const seq = (await ifHeadOf(db, LAW)).seq;
	const later = bill('あとの法案', [{ action: 'amend', baseIfSeq: seq, changes: [{ num: '1', op: 'amend', text: 'あとの第1条', caption: '（あと）' }] }], NEXT.startsAt + 1);
	// 本番（amendment-actions.ts）と同じく、選べる条の見出しを写して修正案を出す。第1条は本案が変えた条、第2条は隠す法案が変えた条、第3条はどちらでもない条
	const choices = await amendableArticles(db, await load(later));
	const proposals: number[] = [];
	for (const num of ['1', '2', '3']) {
		const a = choices.find((x) => x.num === num)!;
		const made = await createAmendment(db, { userId: 'helper', registeredAt: 0, ipHash: 'x' }, { billId: later, sessionKey: NEXT.key, baseRev: 1, lawSeq: a.lawSeq, num, provisionId: a.provisionId, caption: a.caption, paragraphs: para(`修正案の第${num}条`), reason: null }, NEXT.deliberationAt);
		if (!made.ok) throw new Error('修正案を出せなかった');
		proposals.push(made.id);
		run("INSERT INTO amendment_reports (amendment_id, user_id, reason, counted, revision, created_at) VALUES (?, 'author', 'none', 1, 1, 0)", made.id);
	}
	addUser('op');
	vote(NEXT, later);
	await close(NEXT);
	const b = await load(later);
	const read = async () => ({ changes: await billChangeViews(db, b), full: await billFullText(db, b, 0), amendments: (await listAmendments(db, b, null, NEXT.key, null, 1)).rows, reported: await reportedAmendments(db, { userId: 'op', role: 'operator' }, null), amendable: await amendableArticles(db, b) });
	const before = await read();
	for (const [name, value] of Object.entries(before)) expect(JSON.stringify(value), name).toContain(SECRET);

	for (const id of HIDDEN()) hide(id);
	expect((await ifLawPage(db, LAW))!.articles.find((a) => a.num === '1')).toMatchObject({ caption: '（あと）', paragraphs: para('あとの第1条'), changedBy: { id: later, title: 'あとの法案' } });
	const now = await read();
	for (const [name, value] of Object.entries(now)) expect(JSON.stringify(value), name).not.toContain(SECRET);
	expect(JSON.stringify(now.changes)).toContain(MASK);
	expect(JSON.stringify(now.changes)).toContain('あとの第1条');
	expect(now.full!.articles.map((a) => a.num)).toEqual(before.full!.articles.map((a) => a.num));
	// 修正案の見出しは、書いた人の文でなく基にした条から写したものなので、変えたあとの側でも出さない。本案の見出しと、隠れていない条の見出しは出す
	const text = (parts: { value: string; removed?: boolean }[] | null) => (parts ?? []).filter((x) => !x.removed).map((x) => x.value).join('');
	const old = (parts: { value: string; added?: boolean }[] | null) => (parts ?? []).filter((x) => !x.added).map((x) => x.value).join('');
	expect(now.amendments.map((a) => a.location)).toEqual(['第1条', '第2条', '第3条']);
	expect(now.amendments.map((a) => text(a.after))).toEqual(['（あと）\n修正案の第1条', '修正案の第2条', '（見出し）\n修正案の第3条']);
	expect(now.amendments.map((a) => old(a.before))).toEqual(['（あと）\nあとの第1条', MASK, `（見出し）\n${textOf(3)}`]);
	expect(now.reported.find((a) => a.location === '第2条')?.body).toBe('修正案の第2条');
	expect(now.reported.find((a) => a.location === '第1条')?.body).toBe('（あと）\n修正案の第1条');
	// 修正案で選べるのは、本案が変えた条と、隠れていない条だけ
	expect(now.amendable.map((a) => a.num)).toEqual(['1', '3', '5']);
	expect(JSON.stringify(await mirrored(NEXT))).not.toContain(SECRET);

	for (const id of HIDDEN()) hide(id, 'restored');
	expect(await read()).toEqual(before);

	// 修正案そのものも非表示のとき、書いた本人に出す欄
	run("UPDATE amendments SET moderation_status = 'hidden', moderation_actor = 'operator', moderation_changed_at = 0 WHERE id = ?", proposals[1]);
	const mine = async () => (await hiddenAmendmentsFor(db, later, 'helper', false)).map((a) => a.body);
	expect(await mine()).toEqual([`（${SECRET}）\n修正案の第2条`]);
	for (const id of HIDDEN()) hide(id);
	expect(await mine()).toEqual(['修正案の第2条']);
});

test('基準2・M：衝突の判定、取り込み、if_body の記録、反映、法令名の重なりの判定は、隠していても変わらない', async () => {
	const play = async (hidden: boolean) => {
		await close(S);
		if (hidden) for (const id of HIDDEN()) hide(id);
		const seq = (await ifHeadOf(db, LAW)).seq;
		// 反映の前を基にした法案（ぶつかる）、最新を基にした法案（反映される）、同じ名前の新法
		const conflicting = bill('ぶつかる', [{ action: 'amend', changes: [{ num: '1', op: 'amend' }] }], NEXT.startsAt + 1);
		const passing = bill('反映される', [{ action: 'amend', baseIfSeq: seq, changes: [{ num: '1', op: 'amend', text: '新しい第1条' }, { num: '3', op: 'amend' }] }], NEXT.startsAt + 2);
		const same = bill('同じ名前', [{ action: 'enact', newTitle: `${SECRET}法`, changes: [{ num: '1', op: 'add' }] }], NEXT.startsAt + 3);
		for (const id of [conflicting, passing, same]) vote(NEXT, id);
		await revise('L1_r1', '2030-06-20', BASE_ROWS.map((r) => (r.num === '2' || r.num === '5' ? { ...r, text: `${r.text}を改める` } : r)));
		await close(NEXT);
		const head = await ifHeadOf(db, LAW);
		const articles = await ifArticles(db, LAW, head.branchRevisionId as string, head.seq);
		return {
			tables: ['bill_results', 'bill_adjustments', 'if_revisions', 'if_added_articles', 'if_laws', 'if_imports', 'if_import_articles'].map((t) => all(`SELECT * FROM ${t}`)),
			articles: articles.map((a) => [a.num, a.caption, a.paragraphs, a.changedBy?.id ?? null]),
			title: await proposeBlock(db, await load(same))
		};
	};
	const shown = await play(false);
	expect(JSON.stringify(shown.tables[1])).toContain('article');
	expect(JSON.stringify(shown.tables[1])).toContain('title');
	expect(shown.tables[6].filter((r: { conflict: number }) => r.conflict).map((r: { num: string; if_body: string }) => [r.num, r.if_body])).toEqual([['2', `${SECRET}の第2条`]]);
	expect(shown.title).toBe('title');
	await setup();
	expect(await play(true)).toEqual(shown);
});

test('基準2・P：隠した条は、戻すまで新しい法案で変えられない。要調整を直すときと、ほかの条はできる', async () => {
	await close(S);
	const seq = (await ifHeadOf(db, LAW)).seq;
	const form = (rows: { op: string; target: string; num?: string }[]): BillFormValues => ({ kind: 'amend', title: '新しい法案', newTitle: '', law: LAW, base: `${BASE}@${seq}`, extras: [], affected: '困っている人', sideEffects: '副作用', summary: '', supplementary: '', solutions: ['1'], rows: rows.map((r) => ({ num: '', caption: '（見出し）', body: '新しい本文', ...r })) });
	const draftOn = async (num: string, provisionId = provisionOf(num)) => {
		const id = bill('下書き', [{ action: 'amend', baseIfSeq: seq, changes: [] }], null);
		run("INSERT INTO bill_changes (bill_id, rev, law_seq, num, op, provision_id, caption, body) VALUES (?, 1, 0, ?, 'amend', ?, '（見出し）', ?)", id, num, provisionId, JSON.stringify(para('x')));
		return load(id);
	};
	const added = (sqlite.prepare("SELECT provision_id AS id FROM if_added_articles WHERE num = '3_2'").get() as { id: number }).id;
	expect((await checkBillForm(db, form([{ op: 'amend', target: '1' }]))).ok).toBe(true);

	for (const id of HIDDEN()) hide(id);
	for (const [i, row] of [{ op: 'amend', target: '1' }, { op: 'delete', target: '2' }, { op: 'amend', target: '3_2' }].entries()) {
		const checked = await checkBillForm(db, form([{ op: 'amend', target: '3' }, row]));
		expect(checked, `${i}`).toMatchObject({ ok: false, errors: { rows: { 1: { field: 'target', message: 'この条は運営が非表示にしているので、変えられません' } } } });
		expect(JSON.stringify(checked)).not.toContain(SECRET);
	}
	expect((await checkBillForm(db, form([{ op: 'amend', target: '3' }]))).ok).toBe(true);
	// 要調整を直すときは止めない
	expect((await checkBillForm(db, form([{ op: 'amend', target: '1' }]), true)).ok).toBe(true);

	for (const bill of [await draftOn('1'), await draftOn('2'), await draftOn('3_2', added)]) expect(await proposeBlock(db, bill)).toBe('hidden');
	expect(await proposeBlock(db, await draftOn('3'))).toBeNull();
	for (const id of HIDDEN()) hide(id, 'restored');
	expect(await proposeBlock(db, await draftOn('1'))).toBeNull();
	expect((await checkBillForm(db, form([{ op: 'amend', target: '1' }]))).ok).toBe(true);
});

test('基準2・S：書き出したあとで隠すと、次の会期の書き出しで最新の中身から消える。docs/mirror.md の手順（進みを1つ前に戻す）で、待たずに消せる', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'osrippo-hidden-'));
	try {
		const git = (...args: string[]) => execFileSync('git', ['-c', 'core.quotePath=false', '-c', 'user.name=t', '-c', 'user.email=t@test.invalid', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
		git('init', '-q');
		const fetchJson = async (path: string) => {
			const url = new URL(path, 'http://mirror.test');
			if (url.pathname === '/mirror') return { sessions: await mirrorSessions(db, after(LAST), url.searchParams.get('after')) };
			return mirrorSession(db, url.pathname.slice('/mirror/'.length), after(LAST));
		};
		const push = false;
		const left = () => git('ls-files').split('\n').filter(Boolean).some((f) => readFileSync(join(dir, f), 'utf8').includes(SECRET));
		await close(S);
		await close(NEXT);
		expect(await runMirror({ dir, fetchJson, push })).toEqual(['start', S.key, NEXT.key]);
		expect(left()).toBe(true);
		for (const id of HIDDEN()) hide(id);

		// 手順：進みを1つ前の会期に戻してコミットし、流し直す
		writeFileSync(join(dir, PROGRESS_FILE), `${S.key}\n`);
		git('commit', '-qam', '書き出し直しの準備');
		expect(await runMirror({ dir, fetchJson, push })).toEqual([NEXT.key]);
		expect(left()).toBe(false);

		await close(LAST);
		expect(await runMirror({ dir, fetchJson, push })).toEqual([LAST.key]);
		expect(left()).toBe(false);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
